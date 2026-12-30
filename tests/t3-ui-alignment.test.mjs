import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  classifyChangedFileKind,
  summarizeDiffBreakdown,
  readGitSummary,
  readGitDiff
} from '../src/codex-relations.mjs';
import {
  classifyT3Activity,
  formatWorkGroupSummary,
  formatWorkedDurationZh,
  groupT3ItemsIntoTurns,
  enhanceFileLinkHtml,
  renderUnifiedDiffHtml
} from '../public/t3-timeline.js';
import { renderDiffBreakdownHtml, formatQuotedSelection } from '../public/t3-chrome.js';
import http from 'node:http';
import { T3Bridge, normalizeShell } from '../src/t3-bridge.mjs';
import { createT3NativeProxy } from '../src/t3-native-proxy.mjs';
import { setSessionSideChatParent, removeSessionSideChatParent, sessionParentId, sideChatChildren } from '../src/session-pins.mjs';
import { DesktopBridge } from '../src/desktop-bridge.mjs';
import { prepareMessageRewind } from '../src/message-edit.mjs';
import { NativeDesktopHost, isSafePolicyMethod } from '../src/native-desktop-channel.mjs';
import { SessionReadState } from '../src/session-read-state.mjs';
import { serializeCitationsIntoPrompt, parseSentCitations, renderSentCitationsHtml, renderCitationChipsHtml } from '../public/t3-sidechat.js';
import { partitionAndSortCodexFeed, resolveWorkingSince, uuidV7TimestampMs, isCodexWorkingSession } from '../public/codex-feed-sort.js';
import { workingElapsedZh } from '../public/project-badge.js';
import { createAssetBundler, rewriteIndexHtml } from '../src/asset-bundle.mjs';
import { HistorySync, summarizeHistoryEvents } from '../src/history-sync.mjs';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';

test('classifyChangedFileKind ports T3 precedence accurately across code, tests, mocks, generated, and docs', () => {
  assert.equal(classifyChangedFileKind('src/app.mjs'), 'code');
  assert.equal(classifyChangedFileKind('public/styles.css'), 'code');
  assert.equal(classifyChangedFileKind('tests/t3-ui-alignment.test.mjs'), 'tests');
  assert.equal(classifyChangedFileKind('src/__tests__/foo.js'), 'tests');
  assert.equal(classifyChangedFileKind('src/foo.spec.ts'), 'tests');
  assert.equal(classifyChangedFileKind('tests/__mocks__/api.js'), 'mocks');
  assert.equal(classifyChangedFileKind('__snapshots__/view.snap'), 'mocks');
  assert.equal(classifyChangedFileKind('package-lock.json'), 'generated');
  assert.equal(classifyChangedFileKind('dist/app.min.js'), 'generated');
  assert.equal(classifyChangedFileKind('proto/api.pb.go'), 'generated');
  assert.equal(classifyChangedFileKind('README.md'), 'docs');
  assert.equal(classifyChangedFileKind('docs/guide.mdx'), 'docs');
  assert.equal(classifyChangedFileKind('requirements.txt'), 'code');
  assert.equal(classifyChangedFileKind('CMakeLists.txt'), 'code');

  const bd = summarizeDiffBreakdown([
    { path: 'src/index.js', additions: 100, deletions: 20 },
    { path: 'tests/index.test.js', additions: 40, deletions: 5 },
    { path: 'package-lock.json', additions: 300, deletions: 0 },
    { path: 'README.md', additions: 12, deletions: 3 },
    { path: '__fixtures__/sample.json', additions: 8, deletions: 1 }
  ]);
  assert.deepEqual(bd.code, { additions: 100, deletions: 20 });
  assert.deepEqual(bd.tests, { additions: 40, deletions: 5 });
  assert.deepEqual(bd.generated, { additions: 300, deletions: 0 });
  assert.deepEqual(bd.docs, { additions: 12, deletions: 3 });
  assert.deepEqual(bd.mocks, { additions: 8, deletions: 1 });
});

test('readGitSummary and readGitDiff classify tracked and untracked files and block traversal', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codexremote-git-test-'));
  try {
    const git = (...args) => execFileSync('git', ['-C', dir, ...args], { stdio: 'pipe' });
    git('init');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test User');
    fs.writeFileSync(path.join(dir, 'app.js'), 'const a = 1;\nconst b = 2;\n');
    fs.writeFileSync(path.join(dir, 'README.md'), '# Hello\n');
    git('add', '.');
    git('commit', '-m', 'init');

    fs.writeFileSync(path.join(dir, 'app.js'), 'const a = 10;\nconst b = 2;\nconst c = 3;\n');
    fs.writeFileSync(path.join(dir, 'README.md'), '# Hello\nMore docs\n');
    fs.writeFileSync(path.join(dir, 'app.test.js'), 'test(1);\ntest(2);\ntest(3);\n');

    const summary = await readGitSummary(dir);
    assert.equal(summary.totalFiles, 3);
    assert.equal(summary.insertions, 6);
    assert.equal(summary.deletions, 1);
    assert.deepEqual(summary.breakdown.code, { additions: 2, deletions: 1 });
    assert.deepEqual(summary.breakdown.docs, { additions: 1, deletions: 0 });
    assert.deepEqual(summary.breakdown.tests, { additions: 3, deletions: 0 });
    assert.ok(summary.hostName);

    const fileDiff = await readGitDiff(dir, { filePath: 'app.js' });
    assert.match(fileDiff.diff, /-const a = 1;/);
    assert.match(fileDiff.diff, /\+const a = 10;/);

    const untrackedDiff = await readGitDiff(dir, { filePath: 'app.test.js' });
    assert.match(untrackedDiff.diff, /new file mode 100644/);
    assert.match(untrackedDiff.diff, /\+test\(1\);/);

    await assert.rejects(() => readGitDiff(dir, { filePath: '../secret.txt' }), /超出工作目录/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('T3 work group summary and turn grouping match native T3 Chinese format', () => {
  assert.equal(classifyT3Activity({ type: 'command', command: 'ls' }), 'command');
  assert.equal(classifyT3Activity({ type: 'file_change', fileName: 'a.js' }), 'edit');
  assert.equal(classifyT3Activity({ type: 'tool', toolName: 'read_file' }), 'read');
  assert.equal(classifyT3Activity({ type: 'tool', toolName: 'grep_search' }), 'search');
  assert.equal(classifyT3Activity({ type: 'reasoning', text: 'think' }), 'other');

  const mixed1 = [
    ...Array.from({ length: 7 }, () => ({ type: 'command' })),
    { type: 'file_change' }, { type: 'file_change' },
    { type: 'reasoning' }, { type: 'tool', toolName: 'custom_tool' }
  ];
  assert.equal(formatWorkGroupSummary(mixed1), '已运行 7 条命令、已更改 2 个文件和已执行 2 项其他操作');

  const mixed2 = [
    ...Array.from({ length: 7 }, () => ({ type: 'tool', toolName: 'read_file' })),
    { type: 'command' }
  ];
  assert.equal(formatWorkGroupSummary(mixed2), '已读取 7 个文件 和 已运行 1 条命令');

  assert.equal(formatWorkedDurationZh(140_000), '2 分 20 秒');
  assert.equal(formatWorkedDurationZh(120_000), '2 分');
  assert.equal(formatWorkedDurationZh(45_000), '45 秒');
  assert.equal(formatWorkedDurationZh(400), '');

  const turns = groupT3ItemsIntoTurns([
    { id: 'u1', type: 'user_message', runId: 'r1', text: '修一下', startedAt: '2026-01-01T00:00:00Z' },
    { id: 'c1', type: 'command', runId: 'r1', command: 'npm test' },
    { id: 'e1', type: 'file_change', runId: 'r1', fileName: 'a.js' },
    { id: 'm1', type: 'assistant_message', runId: 'r1', text: '中间说明' },
    { id: 'rd1', type: 'tool', runId: 'r1', toolName: 'read_file' },
    { id: 'm2', type: 'assistant_message', runId: 'r1', text: '最终回复' }
  ], [
    { id: 'r1', status: 'completed', startedAt: '2026-01-01T00:00:00Z', completedAt: '2026-01-01T00:02:20Z' }
  ], { status: 'completed' });

  assert.equal(turns.length, 1);
  assert.equal(turns[0].workHeaderLabel, '工作了 2 分 20 秒');
  assert.equal(turns[0].workRows.length, 3);
  assert.equal(turns[0].workRows[0].type, 'work_group');
  assert.equal(turns[0].workRows[0].summary, '已运行 1 条命令 和 已更改 1 个文件');
  assert.equal(turns[0].workRows[1].type, 'assistant_note');
  assert.equal(turns[0].workRows[1].item.text, '中间说明');
  assert.equal(turns[0].workRows[2].type, 'work_group');
  assert.equal(turns[0].workRows[2].summary, '已读取 1 个文件');
  assert.equal(turns[0].finalAssistant.text, '最终回复');
});

test('file link enhancement, unified diff HTML, breakdown tooltip, and quote formatter work safely', () => {
  const linked = enhanceFileLinkHtml('<a href="file:///D:/a/app.mjs">app.mjs</a>');
  assert.match(linked, /file-ext-pill ext-js/);
  assert.match(linked, />JS</);

  const diffHtml = renderUnifiedDiffHtml('diff --git a/x b/x\n@@ -1 +1 @@\n-old\n+new <script>');
  assert.match(diffHtml, /diff-line-file/);
  assert.match(diffHtml, /diff-line-hunk/);
  assert.match(diffHtml, /diff-line-del/);
  assert.match(diffHtml, /diff-line-add/);
  assert.doesNotMatch(diffHtml, /<script>/);

  const tip = renderDiffBreakdownHtml({
    code: { additions: 21858, deletions: 3260 },
    tests: { additions: 7853, deletions: 176 },
    mocks: { additions: 0, deletions: 0 },
    generated: { additions: 2441, deletions: 0 },
    docs: { additions: 426, deletions: 233 }
  }, 32578, 3669);
  assert.match(tip, /代码/);
  assert.match(tip, /\+21,858/);
  assert.match(tip, /测试/);
  assert.match(tip, /生成文件/);
  assert.match(tip, /文档/);
  assert.match(tip, /总计/);
  assert.match(tip, /\+32,578/);
  assert.doesNotMatch(tip, /模拟数据/);

  assert.equal(formatQuotedSelection('第一行\n第二行'), '> 第一行\n> 第二行\n\n');
});

test('T3Bridge.respondRequest persists and forwards attachmentsByQuestionId', async () => {
  const bridge = new T3Bridge({ t3Home: os.tmpdir(), port: 3773 });
  const rpcCalls = [];
  bridge.rpc = async (method, params) => {
    rpcCalls.push({ method, params });
    if (method === 'assets.persistChatAttachments') {
      return { attachments: params.attachments.map((a, i) => ({ id: `att-${i}`, name: a.name, mimeType: a.mimeType, sizeBytes: a.sizeBytes })) };
    }
    return { ok: true };
  };
  await bridge.respondRequest('thread-1', 'req-1', {
    answers: { q1: '用方案 A' },
    attachmentsByQuestionId: {
      q1: [{ name: 'shot.png', mimeType: 'image/png', sizeBytes: 12, dataUrl: 'data:image/png;base64,iVBORw0KGgo=' }]
    }
  });
  assert.equal(rpcCalls.length, 2);
  assert.equal(rpcCalls[0].method, 'assets.persistChatAttachments');
  assert.equal(rpcCalls[0].params.threadId, 'thread-1');
  assert.equal(rpcCalls[1].method, 'orchestration.dispatchCommand');
  assert.equal(rpcCalls[1].params.type, 'runtime-request.respond');
  assert.equal(rpcCalls[1].params.answers.q1, '用方案 A');
  assert.equal(rpcCalls[1].params.attachmentsByQuestionId.q1[0].id, 'att-0');
});

test('session-pins side-chat parent links and desktopBridge.answer localImage input work', async () => {
  const prefs = {};
  setSessionSideChatParent(prefs, 'child-1', 'parent-a');
  setSessionSideChatParent(prefs, 'child-2', 'parent-a');
  assert.equal(sessionParentId(prefs, 'child-1'), 'parent-a');
  assert.equal(sessionParentId(prefs, 'parent-a'), null);
  assert.deepEqual(sideChatChildren(prefs, 'parent-a'), ['child-1', 'child-2']);
  assert.throws(() => setSessionSideChatParent(prefs, 'same', 'same'), /无效/);

  const captured = [];
  const bridge = new DesktopBridge({ env: {}, native: null });
  bridge.native = {
    configured: true,
    async send(payload) { captured.push(payload); return { ok: true }; },
    close() {}
  };
  await bridge.answer({
    threadId: 't-1',
    questions: [{ id: 'q1', title: '选哪张图？' }],
    answers: { q1: '看附图' },
    attachments: [{ id: 'u1', name: 'a.png', path: 'D:/tmp/a.png' }]
  });
  assert.equal(captured.length, 1);
  assert.equal(captured[0].input[0].type, 'text');
  assert.deepEqual(captured[0].input[1], { type: 'localImage', path: 'D:/tmp/a.png' });
});

test('index.html moves syncBtn into settings popover and adds sidebar limit controls with unique IDs', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  const footerIcons = [...html.matchAll(/<div class="footer-icons">([\s\S]*?)<\/div>/g)].map(m => m[1]).join('\n');
  assert.doesNotMatch(footerIcons, /id="syncBtn"|id="t3RefreshBtn"/);
  const settingsPopover = html.slice(html.indexOf('id="codexSettingsPopover"'), html.indexOf('</aside>'));
  assert.match(settingsPopover, /id="syncBtn"/);
  const limitRows = html.match(/class="pfp-limit-row"/g) || [];
  assert.equal(limitRows.length, 2, 'both Codex and T3 filter popovers must expose default display limit controls');
  for (const id of ['sideChatPane', 'sideChatResize', 'toggleSideChatBtn', 'citationNotePopover', 'codexCitationTray', 't3CitationTray', 'sideChatCitationTray']) {
    assert.ok(ids.includes(id), `missing required id: ${id}`);
  }
});

test('citation serialization, parsing, and blue chip rendering work across quotes and side-chat refs', () => {
  const prompt = serializeCitationsIntoPrompt([
    { id: 'c1', kind: 'quote', text: '第一行内容\n第二行内容', comment: '这里需要改成侧边栏' },
    { id: 'c2', kind: 'quote', text: '单纯引用', comment: '' },
    { id: 'c3', kind: 'sidechat', title: '侧聊总结标题', summary: 'Q: 怎么实现？\nA: 分屏弹出。' }
  ], '请按上面处理');
  const parsed = parseSentCitations(prompt);
  assert.equal(parsed.citations.length, 3);
  assert.deepEqual(parsed.citations[0], { kind: 'quote', text: '第一行内容\n第二行内容', comment: '这里需要改成侧边栏' });
  assert.deepEqual(parsed.citations[1], { kind: 'quote', text: '单纯引用', comment: '' });
  assert.deepEqual(parsed.citations[2], { kind: 'sidechat', title: '侧聊总结标题', summary: 'Q: 怎么实现？\nA: 分屏弹出。' });
  assert.equal(parsed.body, '请按上面处理');

  const sentHtml = renderSentCitationsHtml(prompt, s => `<p>${s}</p>`);
  assert.match(sentHtml, /class="t3-sent-cite"/);
  assert.match(sentHtml, /这里需要改成侧边栏/);
  assert.match(sentHtml, /is-sidechat-ref/);
  assert.match(sentHtml, /<p>请按上面处理<\/p>/);

  assert.equal(renderSentCitationsHtml('普通消息', s => `<p>${s}</p>`), '<p>普通消息</p>');

  const chipsHtml = renderCitationChipsHtml([{ id: 'c1', kind: 'quote', text: 'api/sessions/:id/sidechat', comment: '改一下' }]);
  assert.match(chipsHtml, /class="t3-cite-chip"/);
  assert.match(chipsHtml, /data-cite-edit="c1"/);
  assert.match(chipsHtml, /data-cite-rm="c1"/);
  assert.match(chipsHtml, /改一下/);
});

test('normalizeShell isolates lineage.sideChat into shell.sideChats and deleteThread dispatches thread.delete', async () => {
  const shell = normalizeShell({
    snapshotSequence: 7,
    projects: [{ id: 'p1', title: 'App', workspaceRoot: 'D:/App' }],
    threads: [
      { id: 'main-1', projectId: 'p1', title: 'Main' },
      { id: 'side-1', projectId: 'p1', title: 'Side chat', lineage: { parentThreadId: 'main-1', relationshipToParent: 'fork', sideChat: true } },
      { id: 'fork-1', projectId: 'p1', title: 'Regular Fork', lineage: { parentThreadId: 'main-1', relationshipToParent: 'fork', sideChat: false } }
    ]
  });
  assert.deepEqual(shell.threads.map(t => t.id).sort(), ['fork-1', 'main-1']);
  assert.deepEqual(shell.sideChats.map(t => t.id), ['side-1']);
  assert.equal(shell.sideChats[0].lineage.sideChat, true);

  const prefs = {};
  setSessionSideChatParent(prefs, 'child-x', 'parent-1');
  assert.equal(removeSessionSideChatParent(prefs, 'child-x'), true);
  assert.equal(removeSessionSideChatParent(prefs, 'child-x'), false);
  assert.equal(sessionParentId(prefs, 'child-x'), null);

  const bridge = new T3Bridge({ port: 1 });
  bridge._replaceShellCache(shell);
  const rpcCalls = [];
  const events = [];
  bridge.sseClients.add({ threadId: null, send: (e, d) => events.push({ e, d }) });
  bridge.rpc = async (tag, payload) => { rpcCalls.push({ tag, payload }); return { ok: true }; };

  const res = await bridge.deleteThread('side-1');
  assert.deepEqual(res, { ok: true, threadId: 'side-1' });
  assert.equal(rpcCalls[0].tag, 'orchestration.dispatchCommand');
  assert.equal(rpcCalls[0].payload.type, 'thread.delete');
  assert.equal(rpcCalls[0].payload.threadId, 'side-1');
  assert.equal(bridge.shellCache.sideChats.has('side-1'), false);
  assert.ok(events.some(x => x.e === 't3_sidechat_removed' && x.d.threadId === 'side-1'));
  bridge.close();
});

test('createT3NativeProxy routes T3 paths safely, rewrites framing headers, injects shim, and gates unauthorized requests', async t => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  for (const removedId of ['t3NativeShell', 't3NativeFrame']) {
    assert.ok(!ids.includes(removedId), `native iframe shell id should be removed: ${removedId}`);
  }
  for (const id of ['t3Sidebar', 't3View', 't3FullUiLink', 't3ConvFullLink', 'modeTabs']) {
    assert.ok(ids.includes(id), `missing required unified UI id: ${id}`);
  }

  let seenAuth = '';
  let seenCookie = '';
  const upstream = http.createServer((req, res) => {
    seenAuth = req.headers.authorization || '';
    seenCookie = req.headers.cookie || '';
    if (req.url === '/') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'x-frame-options': 'DENY',
        'content-security-policy': "frame-ancestors 'none'"
      });
      res.end('<!doctype html><html><head><title>T3</title></head><body>ok</body></html>');
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ ok: true, path: req.url }));
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const upPort = upstream.address().port;
  t.after(() => new Promise(resolve => upstream.close(resolve)));

  let authed = true;
  const proxy = createT3NativeProxy({
    t3Bridge: { port: upPort, session: { token: 'abc' }, async ensureToken() { return 'secret-t3-token'; } },
    browserAccess: { sameOrigin: () => true, authorized: () => authed },
    isLocalBrowser: () => false,
    publicDir: path.resolve('public')
  });

  assert.equal(proxy.isT3ProxyHttpPath({ method: 'GET', headers: {} }, '/', new URL('http://x/?t3embed=1')), true);
  assert.equal(proxy.isT3ProxyHttpPath({ method: 'GET', headers: {} }, '/', new URL('http://x/')), false);
  assert.equal(proxy.isT3ProxyHttpPath({ method: 'GET', headers: {} }, '/assets/index-abc.js', new URL('http://x/assets/index-abc.js')), true);
  assert.equal(proxy.isT3ProxyHttpPath({ method: 'GET', headers: {} }, '/api/auth/session', new URL('http://x/api/auth/session')), true);
  assert.equal(proxy.isT3ProxyHttpPath({ method: 'GET', headers: {} }, '/api/orchestration/shell', new URL('http://x/api/orchestration/shell')), true);
  assert.equal(proxy.isT3ProxyHttpPath({ method: 'GET', headers: { 'x-t3-embed': '1' } }, '/api/projects', new URL('http://x/api/projects')), true);
  assert.equal(proxy.isT3ProxyHttpPath({ method: 'GET', headers: {} }, '/api/projects', new URL('http://x/api/projects')), false);
  assert.equal(proxy.isT3ProxyHttpPath({ method: 'GET', headers: {} }, '/api/bootstrap', new URL('http://x/api/bootstrap')), false);
  assert.equal(proxy.isT3ProxyHttpPath({ method: 'GET', headers: {} }, '/api/sessions', new URL('http://x/api/sessions')), false);
  assert.equal(proxy.isT3ProxyWsPath('/ws'), true);
  assert.equal(proxy.isT3ProxyWsPath('/ws/voice'), true);
  assert.equal(proxy.isT3ProxyWsPath('/api/events'), false);

  const front = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (proxy.isT3ProxyHttpPath(req, u.pathname, u)) return void proxy.handleHttp(req, res, u.pathname, u);
    res.writeHead(404); res.end('no');
  });
  await new Promise(resolve => front.listen(0, '127.0.0.1', resolve));
  const fPort = front.address().port;
  t.after(() => new Promise(resolve => front.close(resolve)));

  const htmlRes = await fetch(`http://127.0.0.1:${fPort}/?t3embed=1`, {
    headers: { cookie: 'codex_relay_browser=secret123; theme=dark' }
  });
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers.get('x-frame-options'), null);
  assert.match(htmlRes.headers.get('content-security-policy') || '', /frame-ancestors 'self'/);
  const body = await htmlRes.text();
  assert.match(body, /t3embed/);
  assert.match(body, /x-t3-embed/);
  assert.equal(seenAuth, 'Bearer secret-t3-token');
  assert.equal(seenCookie, 'theme=dark');

  authed = false;
  const unauthRes = await fetch(`http://127.0.0.1:${fPort}/api/auth/session`);
  assert.equal(unauthRes.status, 401);
});

test('Round 12 Codex T3-alignment: side-chat banner citation parsing, inline file pills, jump chips, latest pill, and blue sendBtn CSS', async () => {
  const { LatestNavigation } = await import('../public/latest-navigation.js');

  const rawSidePrompt = '[侧聊上下文：来自主对话「MOD管理」 — 武器握持]\n\n> ❞ 突刺时后手跟随身体前送\n批注：改成可配置\n\n帮我解释这句';
  const parsed = parseSentCitations(rawSidePrompt);
  assert.equal(parsed.citations.length, 1);
  assert.deepEqual(parsed.citations[0], { kind: 'quote', text: '突刺时后手跟随身体前送', comment: '改成可配置' });
  assert.equal(parsed.body, '帮我解释这句');

  const chips = renderCitationChipsHtml([{ id: 'c1', kind: 'quote', text: '测试引用文本', comment: '' }]);
  assert.match(chips, /data-cite-jump="c1"/);
  assert.match(chips, /data-cite-edit="c1"/);
  assert.match(chips, /data-cite-rm="c1"/);

  const enhanced = enhanceFileLinkHtml('<p>请检查 <code>src/server.mjs</code> 和 <code>styles.css</code></p><pre><code>app.js</code></pre>');
  assert.match(enhanced, /file-code-enhanced"><span class="file-ext-pill ext-js"/);
  assert.match(enhanced, /file-code-enhanced"><span class="file-ext-pill ext-css"/);
  assert.match(enhanced, /<pre><code>app\.js<\/code><\/pre>/);

  const msgs = { scrollHeight: 1000, clientHeight: 400, scrollTop: 0, addEventListener: () => {} };
  const btn = {};
  const oldRaf = globalThis.requestAnimationFrame, oldCancel = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = () => 1; globalThis.cancelAnimationFrame = () => {};
  try {
    const nav = new LatestNavigation(msgs, btn);
    nav.before('s1', 'sig1'); nav.after();
    assert.equal(btn.textContent, '⌄ 滚动到底部');
    nav.before('s1', 'sig2'); nav.after();
    assert.equal(btn.textContent, '⌄ 有新内容 · 滚动到底部');
  } finally { globalThis.requestAnimationFrame = oldRaf; globalThis.cancelAnimationFrame = oldCancel; }

  const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.conversation #composer \.send-btn:not\(:disabled\)\s*\{[^}]*#3b82f6/);
  assert.match(css, /::highlight\(codex-cite-saved\)/);
  assert.match(css, /::highlight\(codex-cite-flash\)/);
  assert.match(css, /::highlight\(codex-cite-active\)/);
});

test('Round 13 exact T3 citation flow: immediate insert on Quote, keep on dismiss, remove only on Cancel, prose-only helpers', async () => {
  const appJs = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const chromeJs = fs.readFileSync(new URL('../public/t3-chrome.js', import.meta.url), 'utf8');
  const sideJs = fs.readFileSync(new URL('../public/t3-sidechat.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

  // app.js must call addCodexCitation BEFORE opening citationNotePopover inside the Codex branch of onQuote
  const onQuoteBlock = appJs.slice(appJs.indexOf('onQuote: (text, meta) =>'), appJs.indexOf('onAskInSideChat:'));
  const codexBranch = onQuoteBlock.slice(onQuoteBlock.indexOf('const session = activeSession()'));
  const addIdx = codexBranch.indexOf('addCodexCitation(');
  const openIdx = codexBranch.indexOf('citationNotePopover.open(');
  assert.ok(addIdx > 0 && openIdx > addIdx, 'addCodexCitation must run immediately before citationNotePopover.open');
  assert.match(onQuoteBlock, /onDismiss:\s*comment\s*=>/);
  assert.match(onQuoteBlock, /onCancel:\s*\(\)\s*=>\s*\{\s*removeCodexCitation/);
  assert.match(onQuoteBlock, /onDraftChange:\s*comment\s*=>\s*updateCodexCitationComment/);

  // t3-chrome.js extracts clean selection text skipping summary / process icons / pills
  assert.match(chromeJs, /export function extractCleanSelectionText/);
  assert.match(chromeJs, /summary, \.process-icon/);

  // t3-sidechat.js splits cross-element ranges to prose-only ranges & dismisses without removing
  assert.match(sideJs, /export function splitRangeToProseRanges/);
  assert.match(sideJs, /cancelBtn\?\.addEventListener\('click', triggerCancel\)/);
  assert.match(sideJs, /triggerDismiss\(\);/);

  // CSS makes hammer summaries non-selectable
  assert.match(css, /\.conversation \.process-group > summary[\s\S]{0,300}user-select:\s*none/);
});

test('Round 14 Codex main viewport: shell unwrap, local file links, code copy card, T3 tasks checklist, question deck, centered minimap', async () => {
  const vm = (await import('node:vm')).default;
  const timelineMod = await import('../public/t3-timeline.js');
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').replace(/^import[^\n]+\n/gm, '').split("$('newTaskBtn').onclick")[0];
  const { normalizeQuestions } = await import('../public/questions.js');
  const { htmlLinkMatches, isLocalDocument, isLocalHtml, htmlPreviewUrl } = await import('../public/html-links.js');
  const { mediaKind } = await import('../public/media-types.js');
  const { TextRenderCache } = await import('../public/render-cache.js');
  const { Drafts, LiveConnection } = await import('../public/reliability.js');
  const { ProjectOrder } = await import('../public/project-order.js');
  const { ProjectManagement } = await import('../public/project-management.js');
  const { ProjectSorter } = await import('../public/project-sort.js');
  const { TimelineViewport } = await import('../public/timeline-scroll.js');
  const { ImageUploads } = await import('../public/uploads.js');
  const { LocalImages } = await import('../public/local-images.js');
  const { TokenRateTracker } = await import('../public/usage.js');
  const { TaskNotices } = await import('../public/session-attention.js');
  const { MediaCards } = await import('../public/media-cards.js');
  const { DirectConnections } = await import('../public/direct-connection.js');
  const { HistoryPreloader } = await import('../public/history-preload.js');
  const { ResumeCache } = await import('../public/resume-cache.js');
  const { buildEffortFxHtml, codexPermIconSvg } = await import('../public/effort-fx.js');
  const { usagePeriod, usageRangeKey } = await import('../public/usage-range.js');
  const sidebarUxMod = await import('../public/codex-sidebar-ux.js');
  const chimeMod = await import('../public/codex-chime.js');
  const inputReadingMod = await import('../public/codex-input-reading.js');
  const snoozeMod = await import('../public/codex-snooze.js');
  const quickSwitcherMod = await import('../public/codex-quick-switcher.js');
  const usageViewMod = await import('../public/codex-usage-view.js');
  const multiDevMod = await import('../public/codex-multi-device.js');
  const vizMod = await import('../public/codex-visualize.js');

  const ctx = vm.createContext({
    localStorage: { getItem: () => null },
    console, normalizeQuestions, htmlLinkMatches, isLocalDocument, isLocalHtml, htmlPreviewUrl,
    mediaKind, TextRenderCache, Drafts, LiveConnection, ProjectOrder, ProjectManagement, ProjectSorter,
    TimelineViewport, ImageUploads, LocalImages, TokenRateTracker, TaskNotices, MediaCards, DirectConnections,
    HistoryPreloader, ResumeCache, buildEffortFxHtml, codexPermIconSvg, usagePeriod, usageRangeKey,
    ...timelineMod,
    ...sidebarUxMod,
    ...chimeMod,
    ...inputReadingMod,
    ...snoozeMod,
    ...quickSwitcherMod,
    ...usageViewMod,
    ...multiDevMod,
    ...vizMod
  });
  vm.runInContext(appSrc, ctx);

  // 1. Shell unwrapping strips Windows codex-runtimes powershell path
  const rawWinCmd = '"C:\\Users\\Administrator\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\native\\powershell\\powershell.exe" -NoProfile -ExecutionPolicy Bypass -Command "node --test tests/t3-ui-alignment.test.mjs"';
  assert.equal(ctx.unwrapShellCommand(rawWinCmd), 'node --test tests/t3-ui-alignment.test.mjs');
  assert.equal(ctx.shortCommand(rawWinCmd), 'node --test tests/t3-ui-alignment.test.mjs');
  assert.doesNotMatch(ctx.shortCommand(rawWinCmd), /codex-runtimes/i);

  // 2. Local Windows file markdown link becomes cyan button with ZIP pill (no raw brackets)
  const fileHtml = ctx.inlineMarkdown('[管理器压缩包](C:/Projects/SampleApp/Test/artifacts/mod-core-20261228/示例应用-Mod管理器.zip)');
  assert.match(fileHtml, /class="chat-file-ref file-link-enhanced"/);
  assert.match(fileHtml, /class="file-ext-pill ext-json"[^>]*>ZIP</);
  assert.match(fileHtml, /data-copy-path="C:\/Projects\/SampleApp\/Test\/artifacts\/mod-core-20261228\/示例应用-Mod管理器\.zip"/);
  assert.doesNotMatch(fileHtml, /\[管理器压缩包\]/);

  // 3. Fenced code block wraps in T3 card with copy button
  const codeHtml = ctx.renderMarkdownText('```js\nconst ok = true;\n```');
  assert.match(codeHtml, /class="chat-markdown-codeblock"/);
  assert.match(codeHtml, /data-copy-code="true"/);

  // 4. Inline T3 task checklist ("任务 2/3")
  const planHtml = ctx.renderT3PlanChecklist([
    { step: '第一步', status: 'completed' },
    { step: '第二步', status: 'completed' },
    { step: '第三步', status: 'inProgress' }
  ], 's1:live-plan');
  assert.match(planHtml, /任务 2\/3/);
  assert.match(planHtml, /is-completed/);
  assert.match(planHtml, /is-active/);

  // 5. Multi-question interactive T3 Question Deck
  const qHtml = ctx.renderQuestion({
    id: 'q-deck-1',
    delivery: 'rpc',
    questions: [
      { id: 'a', header: '方案', question: '选哪个方案？', options: [{ label: '方案一', description: '快' }, { label: '方案二', description: '稳' }] },
      { id: 'b', header: '确认', question: '补充说明？', options: [] }
    ]
  }, 't1:q', false);
  assert.match(qHtml, /t3-question-deck/);
  assert.match(qHtml, /1\/2/);
  assert.match(qHtml, /下一题/);
  assert.match(qHtml, /按 1–9 快选/);
  assert.match(qHtml, /支持 Ctrl\+V 粘贴图片/);

  // 6. CSS minimap centered vertically (top: 50%, bottom: auto)
  const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.conversation \.timeline-minimap\s*\{[^}]*top:\s*50%;[^}]*bottom:\s*auto;/);
  assert.match(css, /\.minimap-preview\s*\{/);
  assert.equal((css.match(/Round 14: 1:1 Native T3 Main Conversation Viewport/g) || []).length, 1);
});

test('Round 15 Codex live row, direct image gallery, lightbox, and toggle setting', async () => {
  const vm = (await import('node:vm')).default;
  const timelineMod = await import('../public/t3-timeline.js');
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').replace(/^import[^\n]+\n/gm, '').split("$('newTaskBtn').onclick")[0];
  const { normalizeQuestions } = await import('../public/questions.js');
  const { htmlLinkMatches, isLocalDocument, isLocalHtml, htmlPreviewUrl } = await import('../public/html-links.js');
  const { mediaKind } = await import('../public/media-types.js');
  const { TextRenderCache } = await import('../public/render-cache.js');
  const { Drafts, LiveConnection } = await import('../public/reliability.js');
  const { ProjectOrder } = await import('../public/project-order.js');
  const { ProjectManagement } = await import('../public/project-management.js');
  const { ProjectSorter } = await import('../public/project-sort.js');
  const { TimelineViewport } = await import('../public/timeline-scroll.js');
  const { ImageUploads } = await import('../public/uploads.js');
  const { LocalImages } = await import('../public/local-images.js');
  const { TokenRateTracker } = await import('../public/usage.js');
  const { TaskNotices } = await import('../public/session-attention.js');
  const { MediaCards } = await import('../public/media-cards.js');
  const { DirectConnections } = await import('../public/direct-connection.js');
  const { HistoryPreloader } = await import('../public/history-preload.js');
  const { ResumeCache } = await import('../public/resume-cache.js');
  const { buildEffortFxHtml, codexPermIconSvg } = await import('../public/effort-fx.js');
  const { usagePeriod, usageRangeKey } = await import('../public/usage-range.js');
  const sidebarUxMod = await import('../public/codex-sidebar-ux.js');
  const chimeMod = await import('../public/codex-chime.js');
  const inputReadingMod = await import('../public/codex-input-reading.js');
  const snoozeMod = await import('../public/codex-snooze.js');
  const quickSwitcherMod = await import('../public/codex-quick-switcher.js');
  const usageViewMod = await import('../public/codex-usage-view.js');
  const multiDevMod = await import('../public/codex-multi-device.js');
  const vizMod = await import('../public/codex-visualize.js');

  const ctx = vm.createContext({
    localStorage: { getItem: () => null },
    console, normalizeQuestions, htmlLinkMatches, isLocalDocument, isLocalHtml, htmlPreviewUrl,
    mediaKind, TextRenderCache, Drafts, LiveConnection, ProjectOrder, ProjectManagement, ProjectSorter,
    TimelineViewport, ImageUploads, LocalImages, TokenRateTracker, TaskNotices, MediaCards, DirectConnections,
    HistoryPreloader, ResumeCache, buildEffortFxHtml, codexPermIconSvg, usagePeriod, usageRangeKey,
    ...timelineMod,
    ...sidebarUxMod,
    ...chimeMod,
    ...inputReadingMod,
    ...snoozeMod,
    ...quickSwitcherMod,
    ...usageViewMod,
    ...multiDevMod,
    ...vizMod
  });
  vm.runInContext(appSrc, ctx);

  // 1. liveCommandLabel summarizes real noisy Windows commands cleanly
  const psScript = `"C:\\Users\\Administrator\\.cache\\codex-runtimes\\powershell\\pwsh.exe" -Command "$ErrorActionPreference='"'Stop' '"$root=(Get-Location).Path $cacheRoot=Join-Path $root 'out'"`;
  assert.equal(ctx.liveCommandLabel(psScript), '正在运行 PowerShell');
  const pyHeredoc = `"C:\\pwsh.exe" -Command "@'\nfrom pathlib import Path\nimport os,sys,subprocess\n'@ | python -"`;
  assert.equal(ctx.liveCommandLabel(pyHeredoc), '正在运行 python');
  assert.equal(ctx.liveCommandLabel('node --test tests/foo.test.mjs'), '正在运行 node');
  assert.equal(ctx.liveCommandLabel('git status -s'), '正在运行 git');
  assert.equal(ctx.liveCommandLabel('Get-Content public/app.js -TotalCount 20'), '正在读取文件');
  assert.equal(ctx.liveCommandLabel('rg foo public/'), '正在搜索');

  // 2. renderTurn active turn shows shimmer label, NO right-side command clock, NO raw $ErrorActionPreference dump
  const activeTurn = {
    id: 'rt-1',
    status: 'inProgress',
    items: [{ id: 'u1', type: 'userMessage', text: '检查', at: 1000 }],
    activity: { id: 'c1', type: 'commandExecution', status: 'inProgress', command: psScript, startedAt: 2000 }
  };
  const liveHtml = ctx.renderTurn(activeTurn);
  assert.match(liveHtml, /t3-shimmer-text/);
  assert.match(liveHtml, /正在运行 PowerShell/);
  assert.doesNotMatch(liveHtml, /ErrorActionPreference|命令已执行|本轮已执行|disclosure-arrow/);

  const betweenTurn = {
    id: 'rt-2',
    status: 'inProgress',
    items: [{ id: 'u1', type: 'userMessage', text: '检查', at: 1000 }],
    activity: { id: 'c1', type: 'commandExecution', status: 'completed', command: psScript, durationMs: 4000 }
  };
  const betweenHtml = ctx.renderTurn(betweenTurn);
  assert.match(betweenHtml, /思考中…/);
  assert.doesNotMatch(betweenHtml, /上一条命令已结束|本轮已执行/);

  // 3. renderImages defaults to direct T3 gallery, collapses cleanly when autoLoadImages=false
  vm.runInContext("state.activeSessionId='s-img'", ctx);
  const imgs = [{ ref: 'D:/a.png', name: 'a.png' }, { ref: 'D:/b.png', name: 'b.png' }];
  const directHtml = ctx.renderImages(imgs, 'g1');
  assert.match(directHtml, /data-image-gallery="true"/);
  assert.match(directHtml, /t3-img-grid/);
  assert.match(directHtml, /data-lightbox-open="true"/);
  assert.doesNotMatch(directHtml, /image-disclosure-toggle/);
  vm.runInContext('state.autoLoadImages=false', ctx);
  const collapsedHtml = ctx.renderImages(imgs, 'g1');
  assert.match(collapsedHtml, /image-disclosure-toggle/);
  assert.doesNotMatch(collapsedHtml, /<img\b/);

  // 4. HTML unique IDs & required Round 15 controls
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  for (const id of ['autoLoadImagesToggle', 'perfAutoLoadImages', 'imageLightboxModal', 'lightboxImg']) {
    assert.ok(ids.includes(id), `missing required id: ${id}`);
  }

  // 5. CSS has Round 15 styles exactly once
  const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.equal((css.match(/Round 15: Native T3 Live Running Row/g) || []).length, 1);
  assert.match(css, /\.t3-shimmer-text\s*\{/);
  assert.match(css, /\.conversation \.t3-img-grid\s*\{/);
  assert.match(css, /\.image-lightbox-modal\s*\{/);
});

test('Round 16 Codex right inspector panel & top-right bar T3 polish', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  assert.match(html, /class="rel-chevron"[\s\S]{0,200}<svg\b/);

  const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.equal((css.match(/Round 16: 1:1 Native T3 Right Inspector Panel/g) || []).length, 1);
  assert.match(css, /#inspector\.inspector\s*\{[^}]*padding:\s*0;[^}]*border-radius:\s*14px;/);
  assert.match(css, /#inspector \.inspector-sub-details > summary\s*\{[^}]*background:\s*transparent;[^}]*border:\s*0;/);
  assert.match(css, /#showInspectorBtn:focus:not\(:focus-visible\)/);
  assert.match(css, /\.topbar \.top-usage\s*\{/);
});

test('readGitSummary and readGitDiff discover direct nested child git repo (e.g. SampleApp/Game)', async () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'codexremote-nested-git-'));
  const gameDir = path.join(parent, 'Game');
  fs.mkdirSync(gameDir, { recursive: true });
  try {
    const git = (...args) => execFileSync('git', ['-C', gameDir, ...args], { stdio: 'pipe' });
    git('init');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test User');
    fs.writeFileSync(path.join(gameDir, 'hero.cs'), 'class Hero {}\n');
    git('add', '.');
    git('commit', '-m', 'init');
    fs.writeFileSync(path.join(gameDir, 'hero.cs'), 'class Hero {\n  int Hp = 100;\n}\n');

    const summary = await readGitSummary(parent);
    assert.ok(summary.branch, 'branch should be detected from nested Game repo');
    assert.equal(summary.totalFiles, 1);
    assert.equal(summary.insertions, 3);
    assert.equal(summary.deletions, 1);
    assert.equal(summary.changedFiles[0].path, 'hero.cs');

    const diffRes = await readGitDiff(parent, { filePath: 'hero.cs' });
    assert.match(diffRes.diff, /\+  int Hp = 100;/);
    await assert.rejects(() => readGitDiff(parent, { filePath: '../secret.txt' }), /超出工作目录/);
  } finally {
    fs.rmSync(parent, { recursive: true, force: true });
  }
});

test('Round 17 zero truncation, infinite scroll-back, T3 user actions, and docked question composer', async () => {
  const { compactHistoryItems } = await import('../src/rollout.mjs');
  const { TimelineViewport } = await import('../public/timeline-scroll.js');

  // 1. compactHistoryItems never truncates user/assistant prose even with huge command payloads
  const items = [
    { id: 'u1', role: 'user', text: '用户长输入_' + 'u'.repeat(3000) },
    { id: 'a1', role: 'assistant', text: '助手长回复_' + 'a'.repeat(3000) },
    ...Array.from({ length: 400 }, (_, i) => ({
      id: `cmd-${i}`,
      role: 'process',
      kind: 'commandExecution',
      command: 'powershell -Command "' + 'z'.repeat(4000) + '"',
      output: 'out_' + 'o'.repeat(12000)
    }))
  ];
  const compacted = compactHistoryItems(items, 200_000);
  assert.equal(compacted.length, items.length);
  assert.equal(compacted[0].text, items[0].text);
  assert.equal(compacted[1].text, items[1].text);
  assert.ok(Buffer.byteLength(JSON.stringify(compacted)) < 200_000);

  // 2. TimelineViewport falls back to scrollHeight delta when DOM nodes are rebuilt on prepend
  const vp = new TimelineViewport();
  const fakeMessages = {
    scrollTop: 120,
    scrollHeight: 1000,
    clientHeight: 600,
    style: { setProperty() {} },
    getBoundingClientRect: () => ({ top: 0, bottom: 600 }),
    querySelectorAll: () => [],
    querySelector: () => null
  };
  // Establish session 's1' first, then simulate scrolling near top before prepending older turns.
  vp.restore(fakeMessages, vp.capture(fakeMessages, 's1', null));
  fakeMessages.scrollTop = 120;
  const snap = vp.capture(fakeMessages, 's1', null);
  fakeMessages.scrollHeight = 2500;
  vp.restore(fakeMessages, snap);
  assert.equal(fakeMessages.scrollTop, 1620);

  // 3. HTML/CSS/JS invariants for user actions, prompt link, and docked question composer
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  for (const id of ['composerQuestionTray', 'composerQuestionPrevBtn', 'composerQuestionSubmitBtn']) {
    assert.ok(ids.includes(id), `missing id: ${id}`);
  }
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /data-copy-prompt-link/);
  assert.match(app, /复制提示链接/);
  assert.match(app, /从这里编辑/);
  assert.match(app, /flashButtonCopied/);
  assert.match(app, /if\(isTyping&&!event\.altKey\)return;/);
  assert.match(app, /appendStreamText\(item,'text',params\.delta,Infinity\)/);
  assert.match(app, /maybeLoadEarlierHistory/);
});

test('Round 18: prepareMessageRewind, NativeDesktopHost fork capability, and exact T3 modal/action bar parity', async () => {
  // 1. prepareMessageRewind: single user message & steered follow-up preserving earlier prompt
  const thread = {
    id: 'th-1',
    status: { type: 'idle' },
    turns: [
      {
        id: 'turn-1',
        status: 'completed',
        items: [
          { type: 'userMessage', id: 'u1', text: '第一条消息', content: [{ type: 'image', url: 'https://example.com/a.png' }] },
          { type: 'agentMessage', id: 'a1', text: '第一条回答' }
        ]
      },
      {
        id: 'turn-2',
        status: 'completed',
        items: [
          { type: 'userMessage', id: 'u2', text: '主提问', images: [{ path: 'C:/tmp/b.png' }] },
          { type: 'userMessage', id: 'u2-steer', text: '补充条件', images: [{ ref: 'inline:c' }] },
          { type: 'agentMessage', id: 'a2', text: '最终回答' }
        ]
      }
    ]
  };
  const r1 = prepareMessageRewind(thread, {
    threadId: 'th-1',
    messageId: 'u1',
    editTurnId: 'turn-1',
    originalText: '第一条消息',
    expectedLastTurnId: 'turn-2'
  });
  assert.equal(r1.beforeTurnId, 'turn-1');
  assert.equal(r1.numTurns, 2);
  assert.equal(r1.restoredText, '第一条消息');
  assert.deepEqual(r1.restoredImages, [{ type: 'image', url: 'https://example.com/a.png' }]);

  const r2 = prepareMessageRewind(thread, {
    threadId: 'th-1',
    messageId: 'u2-steer',
    editTurnId: 'turn-2',
    originalText: '补充条件',
    expectedLastTurnId: 'turn-2'
  });
  assert.equal(r2.beforeTurnId, 'turn-2');
  assert.equal(r2.numTurns, 1);
  assert.equal(r2.restoredText, '主提问\n\n补充条件');
  assert.deepEqual(r2.restoredImages, [{ type: 'localImage', path: 'C:/tmp/b.png' }, { ref: 'inline:c' }]);

  assert.throws(() => prepareMessageRewind({ ...thread, status: { type: 'active' } }, {
    threadId: 'th-1', messageId: 'u1', editTurnId: 'turn-1', originalText: '第一条消息', expectedLastTurnId: 'turn-2'
  }), /仍在运行/);
  assert.throws(() => prepareMessageRewind(thread, {
    threadId: 'th-1', messageId: 'u1', editTurnId: 'turn-1', originalText: '第一条消息', expectedLastTurnId: 'stale'
  }), /新消息/);
  assert.throws(() => prepareMessageRewind(thread, {
    threadId: 'th-1', messageId: 'u1', editTurnId: 'turn-1', originalText: '已改', expectedLastTurnId: 'turn-2'
  }), /已改变/);

  // 2. NativeDesktopHost allows thread/fork, advertises fork: true, and auto-subscribes forked thread
  const writtenToCore = [];
  const tmpEndpoint = path.join(os.tmpdir(), `codex-fork-host-${Date.now()}.json`);
  const host = new NativeDesktopHost({
    endpointFile: tmpEndpoint,
    writeCore: msg => writtenToCore.push(msg),
    writeDesktop: () => {}
  });
  host.initialized = true;
  const netMod = await import('node:net');
  await host.listen();
  const rec = JSON.parse(fs.readFileSync(tmpEndpoint, 'utf8'));
  const clientSock = netMod.default.createConnection(rec.pipe);
  const frames = [];
  let buf = '';
  const waitFrame = predicate => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout waiting frame')), 3000);
    const check = () => {
      const idx = frames.findIndex(predicate);
      if (idx >= 0) { clearTimeout(t); resolve(frames.splice(idx, 1)[0]); }
      else setTimeout(check, 10);
    };
    check();
  });
  clientSock.setEncoding('utf8');
  clientSock.on('data', chunk => {
    buf += chunk;
    let end;
    while ((end = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, end); buf = buf.slice(end + 1);
      if (line.trim()) frames.push(JSON.parse(line));
    }
  });
  await new Promise(resolve => clientSock.once('connect', resolve));
  clientSock.write(JSON.stringify({ type: 'hello', token: rec.token }) + '\n');
  const emittedReady = await waitFrame(m => m.type === 'ready');
  assert.equal(emittedReady.capabilities.fork, true);
  clientSock.write(JSON.stringify({ id: 7, method: 'thread/fork', params: { threadId: 'th-src', excludeTurns: true, lastTurnId: 'turn-1' } }) + '\n');
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(writtenToCore.length, 1);
  assert.equal(writtenToCore[0].method, 'thread/fork');
  host.fromCore({ id: writtenToCore[0].id, result: { thread: { id: 'th-forked' } } });
  const forkReply = await waitFrame(m => m.id === 7);
  assert.equal(forkReply.result.thread.id, 'th-forked');
  const peerObj = [...host.peers][0];
  assert.ok(peerObj.threads.has('th-forked'));
  clientSock.destroy();
  await host.close();

  // 3. HTML/CSS/JS invariants for native T3 assistant bar, user bar, reply banner, and edit-from-here modal
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  for (const id of ['composerReplyBanner', 'editFromHereModal', 'editFromHereTitle', 'editFromHereDesc', 'editFromHereCancelBtn', 'editFromHereRevertFilesBtn', 'editFromHereKeepFilesBtn']) {
    assert.ok(ids.includes(id), `missing id: ${id}`);
  }
  assert.match(html, /从这里编辑？/);
  assert.match(html, /聊天将回到这条消息之前。你的提示词和附件会回到输入框。选择「同时还原文件」还会撤销你自己的修改。/);
  assert.match(html, />取消</);
  assert.match(html, />同时还原文件</);
  assert.match(html, />回退并保留更改</);
  assert.match(html, /id="editFromHereRevertFilesBtn"[^>]*disabled/);

  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /aria-label="从这里编辑"/);
  assert.match(app, /aria-label="复制消息"/);
  assert.match(app, /aria-label="复制提示链接"/);
  assert.match(app, /aria-label="从这条回复分叉"/);
  assert.match(app, /aria-label="回复这条回答"/);
  assert.match(app, /data-edit-message\]'\)\)button\.onclick=\(\)=>openEditFromHereModal/);
  assert.match(app, /\/messages\/\$\{encodeURIComponent\(req\.messageId\)\}\/rewind/);
  assert.match(app, /\/api\/sessions\/\$\{encodeURIComponent\(session\.id\)\}\/fork/);
  assert.match(app, /正在回复/);

  const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(css, /\.assistant-message-actions/);
  assert.doesNotMatch(css, /\.conversation \.message\.assistant > \.message-copy-action/);
  assert.match(css, /\.composer-reply-banner/);
  assert.match(css, /#editFromHereModal \.edit-from-here-card/);
});

test('Round 19: hot-reloadable proxy policy, SessionReadState unread toggle, single-writer threadAction, sidebar menu, slash commands, and Ctrl+F find', async () => {
  // 1. Policy validator allows safe RPC prefixes and rejects dangerous methods
  assert.equal(isSafePolicyMethod('thread/custom/ping'), true);
  assert.equal(isSafePolicyMethod('turn/extra'), true);
  assert.equal(isSafePolicyMethod('fs/writeFile'), false);
  assert.equal(isSafePolicyMethod('exec/run'), false);
  assert.equal(isSafePolicyMethod('../escape'), false);

  // 2. NativeDesktopHost hot-reloads policy file without restart
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-r19-'));
  const endpointFile = path.join(dir, 'native-desktop.json');
  const policyFile = path.join(dir, 'native-proxy-policy.json');
  const toCore = [];
  const host = new NativeDesktopHost({
    endpointFile,
    policyFile,
    writeCore: msg => toCore.push(msg),
    writeDesktop: () => {}
  });
  try {
    host.initialized = true;
    await host.listen();
    const rec = JSON.parse(fs.readFileSync(endpointFile, 'utf8'));
    const netMod = await import('node:net');
    const sock = netMod.default.createConnection(rec.pipe);
    const frames = [];
    let buf = '';
    sock.setEncoding('utf8');
    sock.on('data', chunk => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx); buf = buf.slice(idx + 1);
        if (line.trim()) frames.push(JSON.parse(line));
      }
    });
    const waitFrame = pred => new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('timeout')), 3000);
      const tick = () => {
        const i = frames.findIndex(pred);
        if (i >= 0) { clearTimeout(t); resolve(frames.splice(i, 1)[0]); }
        else setTimeout(tick, 10);
      };
      tick();
    });
    await new Promise(resolve => sock.once('connect', resolve));
    sock.write(JSON.stringify({ type: 'hello', token: rec.token }) + '\n');
    const ready = await waitFrame(m => m.type === 'ready');
    assert.equal(ready.capabilities.threadActions, true);
    assert.equal(ready.capabilities.compact, true);
    assert.equal(ready.capabilities.hotReloadPolicy, true);

    // Built-in archive/delete/compact/unarchive allowed
    for (const [id, method] of [[10, 'thread/archive'], [11, 'thread/unarchive'], [12, 'thread/delete'], [13, 'thread/compact/start']]) {
      sock.write(JSON.stringify({ id, method, params: { threadId: 't-1' } }) + '\n');
    }
    await new Promise(r => setTimeout(r, 40));
    for (const method of ['thread/archive', 'thread/unarchive', 'thread/delete', 'thread/compact/start']) {
      assert.ok(toCore.some(m => m.method === method), `missing forwarded ${method}`);
    }

    // Write dynamic policy file with 1 safe method + 1 unsafe method and reload via RPC
    fs.writeFileSync(policyFile, JSON.stringify({
      extraAllowed: ['thread/custom/ping', 'fs/writeFile'],
      extraCapabilities: { customPing: true }
    }));
    sock.write(JSON.stringify({ id: 20, method: 'relay/reloadPolicy', params: {} }) + '\n');
    const reloaded = await waitFrame(m => m.id === 20);
    assert.equal(reloaded.result.capabilities.customPing, true);
    assert.ok(reloaded.result.allowed.includes('thread/custom/ping'));
    assert.ok(!reloaded.result.allowed.includes('fs/writeFile'));

    sock.write(JSON.stringify({ id: 21, method: 'thread/custom/ping', params: { threadId: 't-1' } }) + '\n');
    sock.write(JSON.stringify({ id: 22, method: 'fs/writeFile', params: { threadId: 't-1' } }) + '\n');
    await new Promise(r => setTimeout(r, 40));
    assert.ok(toCore.some(m => m.method === 'thread/custom/ping'));
    assert.ok(!toCore.some(m => m.method === 'fs/writeFile'));
    const blocked = await waitFrame(m => m.id === 22);
    assert.ok(blocked.error);
    sock.destroy();
  } finally {
    await host.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  // 3. SessionReadState markUnread / markReadForce
  const rsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-rs-'));
  try {
    const rs = new SessionReadState(rsDir);
    assert.equal(rs.markUnread('s1', JSON.stringify(['turn', 't1'])).unread, true);
    assert.equal(rs.status('s1').unread, true);
    assert.equal(rs.markReadForce('s1').unread, false);
    assert.equal(rs.status('s1').unread, false);
    assert.equal(rs.markUnread('s1').unread, true);
    const rs2 = new SessionReadState(rsDir);
    assert.equal(rs2.status('s1').unread, true);
  } finally {
    fs.rmSync(rsDir, { recursive: true, force: true });
  }

  // 4. Single-writer guard + frontend invariants
  const runnerSrc = fs.readFileSync(new URL('../src/runner.mjs', import.meta.url), 'utf8');
  assert.match(runnerSrc, /command\.type === 'threadAction'/);
  assert.match(runnerSrc, /thread\/compact\/start/);
  assert.match(runnerSrc, /needsDesktopRestart:\s*true/);

  const serverSrc = fs.readFileSync(new URL('../src/server.mjs', import.meta.url), 'utf8');
  for (const route of ['unread', 'rename', 'archive', 'compact']) {
    assert.match(serverSrc, new RegExp(`\\\\/${route}\\$`));
  }

  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  for (const id of ['codexThreadFindBar', 'codexThreadFindInput', 'codexThreadFindCount', 'codexThreadMenu', 'renameThreadModal', 'renameThreadInput', 'deleteThreadModal', 'deleteThreadConfirmBtn']) {
    assert.ok(ids.includes(id), `missing id: ${id}`);
  }

  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /data-session-menu=/);
  assert.match(app, /id:'side'/);
  assert.match(app, /id:'btw'/);
  assert.match(app, /id:'fork'/);
  assert.match(app, /compactActiveSession/);
  assert.match(app, /createCodexThreadFind/);
  assert.match(app, /createCodexThreadMenu/);
});

test('Round 20: Codex sidebar Lucide SVGs, T3-style New Thread project palette, and quick-new project actions', async () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  for (const id of [
    'newThreadPaletteModal',
    'newThreadPaletteInput',
    'newThreadPaletteList',
    'newThreadPaletteError',
    'newThreadPaletteMeta',
    'newThreadPaletteAdvancedBtn'
  ]) {
    assert.ok(ids.includes(id), `missing palette id: ${id}`);
  }
  assert.match(html, /codex-new-thread-palette\.js/);
  assert.match(html, /id="codexFilterBtn"[^>]*><svg/);
  assert.match(html, /id="newTaskBtn"[^>]*><svg/);
  assert.doesNotMatch(html, /id="codexFilterBtn"[^>]*>[\s\S]{0,80}≡/);
  assert.doesNotMatch(html, /id="newTaskBtn"[^>]*>✎/);

  const sidebarStart = html.indexOf('id="codexSidebarBody"');
  const sidebarEnd = html.indexOf('id="codexSidebarScroll"');
  const codexTopHtml = html.slice(sidebarStart, sidebarEnd);
  assert.doesNotMatch(codexTopHtml, /⌕|≡|✎/);

  const { createNewThreadPalette } = await import('../public/codex-new-thread-palette.js');
  const listEl = { innerHTML: '', addEventListener() {}, querySelectorAll: () => [] };
  const modalClasses = new Set(['hidden']);
  const modalEl = {
    classList: {
      add: c => modalClasses.add(c),
      remove: c => modalClasses.delete(c),
      contains: c => modalClasses.has(c)
    },
    addEventListener() {}
  };
  const palette = createNewThreadPalette({
    modalEl,
    inputEl: { value: '', focus() {}, select() {}, addEventListener() {} },
    listEl,
    errorEl: { textContent: '' },
    metaEl: { textContent: '' },
    advancedBtn: { disabled: false, addEventListener() {} },
    getProjects: () => [
      { id: 'p-a', name: 'Alpha', cwd: 'D:/Alpha' },
      { id: 'p-b', name: 'SampleApp', cwd: 'C:/SampleApp' }
    ],
    getCurrentProjectId: () => 'p-b',
    getSummaryText: () => '与桌面共用 · GPT'
  });
  palette.open();
  assert.equal(palette.isOpen(), true);
  assert.match(listEl.innerHTML, /SampleApp[\s\S]*当前[\s\S]*Alpha/);
  assert.equal(palette.close(), true);
  assert.equal(palette.isOpen(), false);

  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /createNewThreadPalette/);
  assert.match(app, /function openNewThreadFlow/);
  assert.match(app, /async function createQuickThreadInProject/);
  assert.match(app, /data-codex-new-in-project=/);
  assert.match(app, /function openModal\(\)/);
  assert.match(app, /async function createTask\(\)/);
  assert.doesNotMatch(app, /pfp-all-icon" aria-hidden="true">▤/);
});

test('Round 21: unmaterialized thread delete/archive, JSON suggestion unwrapping, and lazy draft new thread UI', () => {
  const runnerSrc = fs.readFileSync(new URL('../src/runner.mjs', import.meta.url), 'utf8');
  assert.match(runnerSrc, /const isMissingRolloutError = err => \/no rollout found\|thread not found\|unknown thread\/i/);
  assert.match(runnerSrc, /postThreadActionReply\(command,\s*\{\s*ok:\s*true,\s*unmaterialized:\s*true\s*\}\)/);

  const serverSrc = fs.readFileSync(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(serverSrc, /function removeSessionLocally\(session/);
  assert.match(serverSrc, /const isEmptyLocal =/);
  assert.match(serverSrc, /initialContext/);
  assert.match(serverSrc, /turnCommand\(session,text,session\.initialAttachments,initialContext\)/);

  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(appSrc, /draftNewThread:\s*null/);
  assert.match(appSrc, /function enterDraftNewThread\(projectId\)/);
  assert.match(appSrc, /function exitDraftNewThread\(\)/);
  assert.match(appSrc, /class="draft-new-welcome"/);
  assert.match(appSrc, /onSelectProject:\s*project => enterDraftNewThread\(project\.id\)/);
  assert.match(appSrc, /if \(!session && state\.draftNewThread\)/);
  assert.match(appSrc, /const prompt = serializePastedTextsIntoPrompt\(pastedTexts, rawText\)/);
  assert.match(appSrc, /prompt,/);
  assert.doesNotMatch(appSrc, /if \(state\.codexProjectFilter \|\| \(event\?\.shiftKey && currentProjectId\)\)/);
});

test('Round 22: Codex to T3 handoff, pin button removal with touch long-press, and Lucide footer/chevron unification', async () => {
  const { buildCodexHandoffPrompt } = await import('../src/codex-relations.mjs');
  const { matchT3Project, flattenT3Models } = await import('../public/codex-t3-handoff.js');

  const fallbackEvents = [];
  for (let i = 1; i <= 15; i++) {
    fallbackEvents.push({ type: 'user_message', text: `用户第${i}轮需求` });
    fallbackEvents.push({
      type: 'codex',
      message: { method: 'item/completed', params: { item: { type: 'agentMessage', text: `助手第${i}轮回复` } } }
    });
  }
  const built = await buildCodexHandoffPrompt({
    threadId: null,
    title: '测试交接',
    cwd: 'C:/Projects/SampleApp',
    fallbackEvents,
    maxTurns: 4,
    extraInstruction: '接着完成第16轮',
    maxChars: 2000
  });
  assert.equal(built.totalTurns, 15);
  assert.match(built.prompt, /\[来自 Codex 对话的单向交接\]/);
  assert.match(built.prompt, /最初需求/);
  assert.match(built.prompt, /用户第1轮需求/);
  assert.match(built.prompt, /用户第15轮需求/);
  assert.match(built.prompt, /接着完成第16轮/);
  assert.ok(built.prompt.length <= 2000);

  const projects = [
    { id: 'p-1', title: 'CodexRemote', workspaceRoot: 'D:\\_Project\\CodexRemote' },
    { id: 'p-2', title: 'SampleApp', workspaceRoot: 'C:\\Projects\\SampleApp\\Game' }
  ];
  assert.equal(matchT3Project({ cwd: 'C:\\Projects\\SampleApp' }, projects)?.id, 'p-2');
  const models = flattenT3Models({
    providers: [
      { instanceId: 'codex', label: 'Codex', enabled: true, models: [{ id: 'gpt-6.3-astra', label: 'GPT' }] },
      { instanceId: 'antigravity', label: 'Antigravity', enabled: true, models: [{ id: 'gemini-4-neon', label: 'Gemini Neon' }, { id: 'gemini-pro-orchestrator-neon', label: 'Orchestrator (Neon)' }] }
    ]
  });
  assert.equal(models.defaultKey, 'antigravity::gemini-pro-orchestrator-neon');

  const serverSrc = fs.readFileSync(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(serverSrc, /handoff-t3/);
  assert.match(serverSrc, /buildCodexHandoffPrompt/);

  const menuSrc = fs.readFileSync(new URL('../public/codex-thread-menu.js', import.meta.url), 'utf8');
  assert.match(menuSrc, /data-ctm-action="handoff-t3"/);

  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  for (const id of ['handoffToT3Btn', 'handoffToT3Modal', 'handoffT3TitleInput', 'handoffT3ProjectSelect', 'handoffT3ModelSelect', 'handoffT3ScopeSelect', 'handoffT3NoteInput', 'handoffT3AutoSwitch', 'handoffT3SubmitBtn']) {
    assert.ok(ids.includes(id), `missing handoff id: ${id}`);
  }
  const footerStart = html.indexOf('id="codexSidebarBody"');
  const footerIconsStart = html.indexOf('<div class="footer-icons">', footerStart);
  const footerIconsEnd = html.indexOf('</div>', footerIconsStart);
  const footerIconsHtml = html.slice(footerIconsStart, footerIconsEnd);
  assert.doesNotMatch(footerIconsHtml, /⚙|📊|📱/);
  assert.match(footerIconsHtml, /<svg/);

  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const cardFnStart = appSrc.indexOf('function renderCodexCardHtml(');
  const cardFnEnd = appSrc.indexOf('function renderCodexSettledRowHtml(');
  const cardFnSrc = appSrc.slice(cardFnStart, cardFnEnd);
  assert.doesNotMatch(cardFnSrc, /t3-card-pin|📌/);
  assert.match(cardFnSrc, /t3-pin-badge/);
  assert.match(appSrc, /function bindLongPressMenu\(/);
  assert.match(appSrc, /createCodexT3Handoff/);
  assert.match(appSrc, /要在 \$\{escapeHtml\(d\.projectName\)\} 里做什么？/);
});

test('partitionAndSortCodexFeed keeps working threads in stable turn-start order when updatedAt jumps', () => {
  const base = 1_798_500_000_000;
  const tracker = new Map();
  const makeWorking = (id, createdAt, workingSince, updatedAt) => ({
    id,
    status: 'running',
    createdAt,
    workingSince,
    updatedAt,
    activeTurnId: `turn-${id}`
  });

  const sOld = makeWorking('a-ai', base - 500_000, base + 10_000, base + 20_000);
  const sMid = makeWorking('b-mod', base - 400_000, base + 50_000, base + 55_000);
  const sNew = makeWorking('c-review', base - 300_000, base + 90_000, base + 92_000);

  const pass1 = partitionAndSortCodexFeed([sOld, sMid, sNew], { workingTracker: tracker, now: base + 120_000 });
  assert.deepEqual(pass1.working.map(s => s.id), ['c-review', 'b-mod', 'a-ai']);
  assert.equal(pass1.workingSinceById.get('a-ai'), base + 10_000);
  assert.equal(pass1.workingSinceById.get('b-mod'), base + 50_000);
  assert.equal(pass1.workingSinceById.get('c-review'), base + 90_000);

  // Simulate heavy tool/rollout flushes bumping updatedAt on the oldest thread.
  const sOldFlushed = { ...sOld, updatedAt: base + 999_999 };
  const sMidFlushed = { ...sMid, updatedAt: base + 888_888 };
  const pass2 = partitionAndSortCodexFeed([sOldFlushed, sMidFlushed, sNew], { workingTracker: tracker, now: base + 1_000_000 });
  assert.deepEqual(pass2.working.map(s => s.id), ['c-review', 'b-mod', 'a-ai']);
  assert.equal(pass2.workingSinceById.get('a-ai'), base + 10_000);
  assert.equal(pass2.workingSinceById.get('b-mod'), base + 50_000);
  assert.equal(pass2.workingSinceById.get('c-review'), base + 90_000);
});

test('resolveWorkingSince latches fallback timestamp when server workingSince is absent and clears on completion', () => {
  const base = 1_798_500_000_000;
  const tracker = new Map();
  const sLegacy = {
    id: 'legacy-1',
    status: 'running',
    createdAt: base - 600_000,
    updatedAt: base + 5_000,
    activeTurnId: 'turn-1'
  };
  const sOther = {
    id: 'other-2',
    status: 'running',
    createdAt: base - 300_000,
    workingSince: base + 30_000,
    updatedAt: base + 31_000,
    activeTurnId: 'turn-2'
  };

  assert.equal(resolveWorkingSince(sLegacy, { tracker, now: base + 10_000 }), base + 5_000);
  const first = partitionAndSortCodexFeed([sLegacy, sOther], { workingTracker: tracker, now: base + 40_000 });
  assert.deepEqual(first.working.map(s => s.id), ['other-2', 'legacy-1']);

  // updatedAt keeps bumping while still in same turn: latched workingSince stays frozen.
  const sLegacyBumped = { ...sLegacy, updatedAt: base + 120_000 };
  const second = partitionAndSortCodexFeed([sLegacyBumped, sOther], { workingTracker: tracker, now: base + 125_000 });
  assert.equal(second.workingSinceById.get('legacy-1'), base + 5_000);
  assert.deepEqual(second.working.map(s => s.id), ['other-2', 'legacy-1']);

  // Turn completes -> pruned from tracker.
  partitionAndSortCodexFeed([{ ...sLegacyBumped, status: 'done' }, sOther], { workingTracker: tracker, now: base + 130_000 });
  assert.equal(tracker.has('legacy-1'), false);

  // New turn starts later -> now moves cleanly to top of working.
  const sLegacyRestarted = { ...sLegacyBumped, status: 'running', activeTurnId: 'turn-3', updatedAt: base + 200_000 };
  const third = partitionAndSortCodexFeed([sLegacyRestarted, sOther], { workingTracker: tracker, now: base + 201_000 });
  assert.equal(third.workingSinceById.get('legacy-1'), base + 200_000);
  assert.deepEqual(third.working.map(s => s.id), ['legacy-1', 'other-2']);

  // UUIDv7 helper parses valid v7 ids and rejects non-v7 / malformed ids.
  const ts = 1_798_504_317_893;
  const v7Hex = ts.toString(16).padStart(12, '0');
  const sampleV7 = `${v7Hex.slice(0, 8)}-${v7Hex.slice(8, 12)}-7032-a5d8-d72cbce665fd`;
  assert.equal(uuidV7TimestampMs(sampleV7, ts + 5_000), ts);
  assert.equal(uuidV7TimestampMs('01a2bf36-03c5-4032-a5d8-d72cbce665fd', ts + 5_000), 0);
  assert.equal(uuidV7TimestampMs('not-a-uuid', ts + 5_000), 0);
});

test('partitionAndSortCodexFeed respects pinned order, separates pendingAttention from working, and ties break deterministically', () => {
  const base = 1_798_500_000_000;
  const sessions = [
    { id: 'w-b', status: 'running', createdAt: base, workingSince: base + 1000, updatedAt: base + 1000 },
    { id: 'w-a', status: 'running', createdAt: base, workingSince: base + 1000, updatedAt: base + 9999 },
    { id: 'w-pin-2', status: 'running', pinned: true, pinOrder: 2, createdAt: base, workingSince: base + 50_000, updatedAt: base + 50_000 },
    { id: 'w-pin-1', status: 'running', pinned: true, pinOrder: 1, createdAt: base, workingSince: base + 1_000, updatedAt: base + 1_000 },
    { id: 'attn-1', status: 'running', pendingAttention: [{ id: 'q1', kind: 'question' }], createdAt: base, updatedAt: base + 60_000 },
    { id: 'wait-1', status: 'waiting_input', createdAt: base, updatedAt: base + 40_000 },
    { id: 'act-pin', status: 'done', pinned: true, pinOrder: 0, createdAt: base, updatedAt: base + 500 },
    { id: 'act-new', status: 'done', createdAt: base, completedAt: base + 70_000, updatedAt: base + 20_000 },
    { id: 'set-1', status: 'done', settled: true, createdAt: base, updatedAt: base + 10_000 },
    { id: 'set-2', status: 'done', settled: true, createdAt: base, updatedAt: base + 30_000 }
  ];
  assert.equal(isCodexWorkingSession(sessions[4]), false);
  assert.equal(isCodexWorkingSession(sessions[5]), false);

  const res = partitionAndSortCodexFeed(sessions, { now: base + 100_000 });
  assert.deepEqual(res.working.map(s => s.id), ['w-pin-1', 'w-pin-2', 'w-a', 'w-b']);
  assert.deepEqual(res.active.map(s => s.id), ['act-pin', 'act-new', 'attn-1', 'wait-1']);
  assert.deepEqual(res.settled.map(s => s.id), ['set-2', 'set-1']);
});

test('workingElapsedZh accepts explicit now and formats minutes and hours cleanly', () => {
  const base = 1_798_500_000_000;
  assert.equal(workingElapsedZh(base, base + 30_000), '刚刚');
  assert.equal(workingElapsedZh(base, base + 5 * 60_000), '5 分钟');
  assert.equal(workingElapsedZh(base, base + 60 * 60_000), '1 小时');
  assert.equal(workingElapsedZh(base, base + 95 * 60_000), '1 小时 35 分');
  assert.equal(workingElapsedZh(0, base), '');
});

test('asset-bundle builds minified hashed JS and CSS bundles, pre-compresses br/gzip, and rewrites index.html cleanly', async () => {
  const rootDir = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
  const publicDir = path.join(rootDir, 'public');
  const bundler = createAssetBundler({ rootDir, publicDir });
  const bundle = await bundler.get();
  assert.ok(bundle, 'esbuild bundle should succeed');
  assert.match(bundle.js.url, /^\/relay-assets\/app\.[^/]+\.js$/);
  assert.match(bundle.css.url, /^\/relay-assets\/styles\.[0-9a-f]{12}\.css$/);
  assert.ok(bundle.js.identity.length > 50_000);
  assert.ok(bundle.byUrl.size >= 3, `expected css + main app + lazy split chunk, got ${[...bundle.byUrl.keys()].join(', ')}`);
  assert.ok(bundle.js.br && bundle.js.br.length < bundle.js.identity.length);
  assert.ok(bundle.js.gzip && bundle.js.gzip.length < bundle.js.identity.length);
  assert.ok(bundle.css.br && bundle.css.br.length < bundle.css.identity.length);
  assert.equal(await bundler.get(), bundle, 'subsequent get() returns cached bundle');

  const html = fs.readFileSync(path.join(publicDir, 'index.html'), 'utf8');
  const rewritten = rewriteIndexHtml(html, bundle);
  assert.ok(rewritten.includes(`href="${bundle.css.url}"`));
  assert.ok(rewritten.includes(`src="${bundle.js.url}"`));
  assert.equal((rewritten.match(/rel="modulepreload"/g) || []).length, 1);
  assert.ok(!rewritten.includes('href="/dom-sync.js"'));
  assert.ok(!rewritten.includes('href="/styles.css"'));
});

test('HistorySync manifest cache preserves exact full/delta semantics and skips redundant hashing', () => {
  const sync = new HistorySync();
  const basePayload = {
    sessionId: 's1',
    historyLoaded: true,
    historyVersion: 'v1',
    turns: [{ id: 't1', status: 'completed' }],
    events: [
      { type: 'user_message', id: 'u1', turnId: 't1', text: 'hi', at: 1 },
      { type: 'codex', at: 2, message: { method: 'item/completed', params: { turnId: 't1', item: { id: 'a1', type: 'agentMessage', text: 'hello' } } } }
    ]
  };
  const first = sync.response(basePayload, '5', null, 's1:v1:5:summary');
  assert.equal(first.historySync.kind, 'full');
  assert.equal(sync.manifestCache.size, 1);
  const unchanged = sync.response(basePayload, '5', first.historySync.cursor, 's1:v1:5:summary');
  assert.equal(unchanged.historySync.kind, 'delta');
  assert.equal(unchanged.events.length, 0);
  assert.equal(unchanged.historySync.cursor, first.historySync.cursor);
});

test('summarizeHistoryEvents defers large completed commandExecution outputs without touching messages or running commands', () => {
  const bigOut = 'x'.repeat(2000);
  const events = [
    { type: 'user_message', id: 'u1', text: bigOut, at: 1 },
    { type: 'codex', at: 2, message: { method: 'item/completed', params: { turnId: 't1', item: { id: 'a1', type: 'agentMessage', text: bigOut } } } },
    { type: 'codex', at: 3, message: { method: 'item/started', params: { turnId: 't1', item: { id: 'c-run', type: 'commandExecution', status: 'inProgress', aggregatedOutput: bigOut } } } },
    { type: 'codex', at: 4, message: { method: 'item/completed', params: { turnId: 't1', item: { id: 'c-small', type: 'commandExecution', status: 'completed', aggregatedOutput: 'short' } } } },
    { type: 'codex', at: 5, message: { method: 'item/completed', params: { turnId: 't1', item: { id: 'c-big', type: 'commandExecution', status: 'completed', exitCode: 0, aggregatedOutput: bigOut, output: bigOut } } } }
  ];
  const out = summarizeHistoryEvents(events, 512);
  assert.equal(out[0].text, bigOut);
  assert.equal(out[1].message.params.item.text, bigOut);
  assert.equal(out[2].message.params.item.aggregatedOutput, bigOut);
  assert.equal(out[3].message.params.item.aggregatedOutput, 'short');
  assert.equal(out[4].message.params.item.outputDeferred, true);
  assert.equal(out[4].message.params.item.outputLength, 2000);
  assert.equal('aggregatedOutput' in out[4].message.params.item, false);
  assert.equal('output' in out[4].message.params.item, false);
  assert.equal(events[4].message.params.item.aggregatedOutput, bigOut, 'must not mutate source event');
});

test('server summary history header defers big command output and /items/:itemId serves full untruncated output', { timeout: 15_000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-summary-'));
  const resv = createServer();
  await new Promise(resolve => resv.listen(0, '127.0.0.1', resolve));
  const port = resv.address().port;
  await new Promise(resolve => resv.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    windowsHide: true,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), CODEX_RELAY_TOKEN: 'sum-tok', CODEX_RELAY_NO_EMBEDDED: '1', CODEX_RELAY_DATA_DIR: dir }
  });
  t.after(async () => {
    const stopped = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await stopped;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdout.on('data', chunk => { if (String(chunk).includes('listening')) resolve(); });
  });
  const base = `http://127.0.0.1:${port}`;
  const post = body => fetch(`${base}/api/runner/local/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-codex-relay-token': 'sum-tok' },
    body: JSON.stringify(body)
  });
  await post({ type: 'thread_list', threads: [{ id: 'sum-thread', name: 'Summary test', cwd: dir, createdAt: 1, updatedAt: 2, status: { type: 'idle' } }] });
  const session = (await (await fetch(`${base}/api/sessions`)).json()).sessions[0];
  const bigOut = 'LINE_DATA_'.repeat(300);
  await post({
    type: 'thread_history',
    sessionId: session.id,
    threadId: 'sum-thread',
    turns: [{ id: 't1', status: 'completed', itemCount: 3, startedAt: 1000, completedAt: 2000 }],
    items: [
      { id: 'u1', turnId: 't1', role: 'user', text: 'run check', at: 1000 },
      { id: 'cmd-big', turnId: 't1', role: 'process', kind: 'commandExecution', status: 'completed', exitCode: 0, command: 'check', aggregatedOutput: bigOut, at: 1200 },
      { id: 'a1', turnId: 't1', role: 'assistant', phase: 'final_answer', text: 'done', at: 2000 }
    ],
    turnCount: 1,
    messageCount: 3
  });

  const full = await (await fetch(`${base}/api/sessions/${session.id}/history?maxTurns=5&sync=1`)).json();
  assert.equal(full.events.find(e => e.message?.params?.item?.id === 'cmd-big').message.params.item.aggregatedOutput, bigOut);

  const summary = await (await fetch(`${base}/api/sessions/${session.id}/history?maxTurns=5&sync=1`, { headers: { 'x-codex-history-detail': 'summary' } })).json();
  const stub = summary.events.find(e => e.message?.params?.item?.type === 'turnWorkSummary');
  assert.ok(stub, 'completed turn command collapses into turnWorkSummary');
  assert.equal(stub.message.params.item.deferredWorkCount, 1);

  const turnRes = await (await fetch(`${base}/api/sessions/${session.id}/turns/t1/events`)).json();
  const deferred = turnRes.events.find(e => e.message?.params?.item?.id === 'cmd-big').message.params.item;
  assert.equal(deferred.outputDeferred, true);
  assert.equal(deferred.outputLength, bigOut.length);
  assert.equal('aggregatedOutput' in deferred, false);

  const itemRes = await (await fetch(`${base}/api/sessions/${session.id}/items/cmd-big`)).json();
  assert.equal(itemRes.ok, true);
  assert.equal(itemRes.aggregatedOutput, bigOut);
  assert.equal(itemRes.exitCode, 0);

  const missing = await fetch(`${base}/api/sessions/${session.id}/items/does-not-exist`);
  assert.equal(missing.status, 404);
});

test('Round 25: collapseCompletedTurns produces turnWorkSummary, /turns/:turnId/events expands cleanly, and skipInitialSnapshot omits duplicate SSE snapshot', { timeout: 15_000 }, async t => {
  const bigOut = 'Z'.repeat(1200);
  const turns = [
    { id: 't-done', status: 'completed' },
    { id: 't-run', status: 'inProgress' }
  ];
  const events = [
    { type: 'user_message', id: 'u1', turnId: 't-done', text: 'do work', at: 100 },
    { type: 'codex', turnId: 't-done', at: 110, message: { method: 'item/completed', params: { turnId: 't-done', item: { id: 'c1', type: 'commandExecution', status: 'completed', command: 'echo 1', aggregatedOutput: bigOut } } } },
    { type: 'codex', turnId: 't-done', at: 120, message: { method: 'item/completed', params: { turnId: 't-done', item: { id: 'f1', type: 'fileChange', status: 'completed', changes: [] } } } },
    { type: 'codex', turnId: 't-done', at: 130, message: { method: 'item/completed', params: { turnId: 't-done', item: { id: 'img1', type: 'imageView', status: 'completed', images: [{ ref: 'a.png' }] } } } },
    { type: 'codex', turnId: 't-done', at: 140, message: { method: 'item/completed', params: { turnId: 't-done', item: { id: 'a1', type: 'agentMessage', text: 'all done' } } } },
    { type: 'codex', turnId: 't-run', at: 200, message: { method: 'item/completed', params: { turnId: 't-run', item: { id: 'c-live', type: 'commandExecution', status: 'completed', command: 'echo 2', aggregatedOutput: bigOut } } } }
  ];
  const collapsed = summarizeHistoryEvents(events, { turns, maxOutputChars: 512, collapseCompletedTurns: true });
  assert.equal(collapsed.length, 5);
  assert.equal(collapsed[0].type, 'user_message');
  assert.equal(collapsed[1].message.params.item.type, 'turnWorkSummary');
  assert.equal(collapsed[1].message.params.item.id, 'work-summary:t-done');
  assert.equal(collapsed[1].message.params.item.deferredWorkCount, 2);
  assert.equal(collapsed[2].message.params.item.type, 'imageView');
  assert.equal(collapsed[3].message.params.item.type, 'agentMessage');
  assert.equal(collapsed[4].message.params.item.type, 'commandExecution');
  assert.equal(collapsed[4].message.params.item.outputDeferred, true);

  // Live server verification
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-r25-'));
  const resv = createServer();
  await new Promise(resolve => resv.listen(0, '127.0.0.1', resolve));
  const port = resv.address().port;
  await new Promise(resolve => resv.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    windowsHide: true,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), CODEX_RELAY_TOKEN: 'r25-tok', CODEX_RELAY_NO_EMBEDDED: '1', CODEX_RELAY_DATA_DIR: dir }
  });
  t.after(async () => {
    const stopped = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await stopped;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdout.on('data', chunk => { if (String(chunk).includes('listening')) resolve(); });
  });
  const base = `http://127.0.0.1:${port}`;
  const post = body => fetch(`${base}/api/runner/local/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-codex-relay-token': 'r25-tok' },
    body: JSON.stringify(body)
  });
  await post({ type: 'thread_list', threads: [{ id: 'r25-thread', name: 'R25', cwd: dir, createdAt: 1, updatedAt: 2, status: { type: 'idle' } }] });
  const session = (await (await fetch(`${base}/api/sessions`)).json()).sessions[0];
  await post({
    type: 'thread_history',
    sessionId: session.id,
    threadId: 'r25-thread',
    turns: [{ id: 't1', status: 'completed', itemCount: 4, startedAt: 1000, completedAt: 2000 }],
    items: [
      { id: 'u1', turnId: 't1', role: 'user', text: 'run', at: 1000 },
      { id: 'cmd1', turnId: 't1', role: 'process', kind: 'commandExecution', status: 'completed', exitCode: 0, command: 'ls', aggregatedOutput: bigOut, at: 1100 },
      { id: 'cmd2', turnId: 't1', role: 'process', kind: 'commandExecution', status: 'completed', exitCode: 0, command: 'pwd', aggregatedOutput: 'ok', at: 1200 },
      { id: 'a1', turnId: 't1', role: 'assistant', phase: 'final_answer', text: 'done', at: 2000 }
    ],
    turnCount: 1,
    messageCount: 4
  });

  const sumRes = await (await fetch(`${base}/api/sessions/${session.id}/history?maxTurns=5&sync=1`, { headers: { 'x-codex-history-detail': 'summary' } })).json();
  const stub = sumRes.events.find(e => e.message?.params?.item?.type === 'turnWorkSummary');
  assert.ok(stub, 'expected turnWorkSummary stub');
  assert.equal(stub.message.params.item.deferredWorkCount, 2);

  const turnEvents = await (await fetch(`${base}/api/sessions/${session.id}/turns/t1/events`)).json();
  assert.equal(turnEvents.ok, true);
  assert.equal(turnEvents.events.find(e => e.message?.params?.item?.id === 'cmd1').message.params.item.outputDeferred, true);
  assert.equal(turnEvents.events.find(e => e.message?.params?.item?.id === 'cmd2').message.params.item.aggregatedOutput, 'ok');

  // skipInitialSnapshot=1 omits initial snapshot event
  const abort1 = new AbortController();
  t.after(() => abort1.abort());
  const sseSkip = await fetch(`${base}/api/events?skipInitialSnapshot=1`, { signal: abort1.signal });
  const reader1 = sseSkip.body.getReader();
  const chunk1 = new TextDecoder().decode((await reader1.read()).value);
  assert.match(chunk1, /: connected/);
  assert.doesNotMatch(chunk1, /event: snapshot/);
  await reader1.cancel();

  // Default /api/events still sends initial snapshot
  const abort2 = new AbortController();
  t.after(() => abort2.abort());
  const sseFull = await fetch(`${base}/api/events`, { signal: abort2.signal });
  const reader2 = sseFull.body.getReader();
  const chunk2 = new TextDecoder().decode((await reader2.read()).value);
  assert.match(chunk2, /event: snapshot/);
  await reader2.cancel();
});

test('Round 26: active running turn collapses earlier completed process items, trims command bloat, and SW caches only shell + bundle', async () => {
  const { applicationWorker } = await import('../src/app-shell.mjs');
  const turns = [{ id: 't-active', status: 'inProgress' }];
  const longCmd = 'powershell -Command "' + 'a'.repeat(1500) + '"';
  const bigActions = Array.from({ length: 20 }, (_, i) => ({ type: 'read', path: `/very/long/path/${i}/` + 'p'.repeat(40) }));
  const events = [
    { type: 'user_message', id: 'u-live', turnId: 't-active', text: '保持完整用户文本', at: 1 },
    ...Array.from({ length: 30 }, (_, i) => ({
      type: 'codex',
      turnId: 't-active',
      at: 10 + i,
      message: {
        method: 'item/completed',
        params: {
          turnId: 't-active',
          item: { id: `cmd-${i}`, type: 'commandExecution', status: 'completed', command: longCmd, commandActions: bigActions, aggregatedOutput: 'out'.repeat(300) }
        }
      }
    })),
    { type: 'codex', turnId: 't-active', at: 100, message: { method: 'item/completed', params: { turnId: 't-active', item: { id: 'cmd-running', type: 'commandExecution', status: 'inProgress', command: longCmd } } } },
    { type: 'codex', turnId: 't-active', at: 101, message: { method: 'item/completed', params: { turnId: 't-active', item: { id: 'a-live', type: 'agentMessage', text: '保持完整助手文本' } } } }
  ];
  const res = summarizeHistoryEvents(events, { turns, maxOutputChars: 512, collapseCompletedTurns: true });
  const stub = res.find(e => e.message?.params?.item?.type === 'turnWorkSummary');
  assert.ok(stub, 'expected earlierOnly turnWorkSummary stub');
  assert.equal(stub.message.params.item.id, 'work-summary:t-active:earlier');
  assert.equal(stub.message.params.item.earlierOnly, true);
  assert.equal(stub.message.params.item.deferredWorkCount, 14);
  const keptCompleted = res.filter(e => e.message?.params?.item?.type === 'commandExecution' && e.message.params.item.status === 'completed');
  assert.equal(keptCompleted.length, 16);
  assert.equal(keptCompleted[0].message.params.item.id, 'cmd-14');
  assert.equal(keptCompleted[0].message.params.item.commandDeferred, true);
  assert.equal(keptCompleted[0].message.params.item.commandActions, undefined);
  assert.equal(keptCompleted[0].message.params.item.outputDeferred, true);
  const liveCmd = res.find(e => e.message?.params?.item?.id === 'cmd-running');
  assert.equal(liveCmd.message.params.item.command, longCmd);
  assert.equal(res[0].text, '保持完整用户文本');
  assert.equal(res.at(-1).message.params.item.text, '保持完整助手文本');

  // applicationWorker with a bundle caches only the 6 shell + entry bundle assets
  const publicDir = path.resolve(new URL('../public', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1'));
  const workerSource = applicationWorker(publicDir, 'host:v1', '/app-icon-192.png', {
    css: { url: '/relay-assets/styles.abc123.css', hash: 'abc123' },
    js: { url: '/relay-assets/app.DEF456.js', hash: 'DEF456' },
    byUrl: new Map([
      ['/relay-assets/styles.abc123.css', { hash: 'abc123' }],
      ['/relay-assets/app.DEF456.js', { hash: 'DEF456' }],
      ['/relay-assets/chunk.XYZ789.js', { hash: 'XYZ789' }]
    ])
  });
  const assets = JSON.parse(workerSource.match(/const SHELL_ASSETS=(\[[^;]+\]);/)[1]);
  assert.deepEqual(assets, [
    '/index.html',
    '/app-icon.svg',
    '/app-icon-192.png',
    '/app-icon-512.png',
    '/relay-assets/styles.abc123.css',
    '/relay-assets/app.DEF456.js'
  ]);
  assert.match(workerSource, /key\.startsWith\('\/relay-assets\/'\)/);
});

test('Round 27: T3-smooth sidebar UX (Undo batching, pickNextActiveAfterSettle, FLIP+ghost, action sweep, CSS/HTML, server settle clears unread)', { timeout: 15_000 }, async t => {
  const {
    createSidebarFlipAnimator,
    createThreadUndoManager,
    createActionSweepController,
    pickNextActiveAfterSettle
  } = await import('../public/codex-sidebar-ux.js');

  // 1. createThreadUndoManager batches consecutive settles, resets on action change, undoes batch, and expires
  const notices = [];
  const undone = [];
  const undoMgr = createThreadUndoManager({
    timeoutMs: 60,
    onChange: n => notices.push(n ? { action: n.action, count: n.count, summary: n.summary } : null)
  });
  undoMgr.push({ action: 'settled', id: 's1', undo: () => undone.push('s1') });
  undoMgr.push({ action: 'settled', id: 's2', undo: () => undone.push('s2') });
  undoMgr.push({ action: 'settled', id: 's3', undo: () => undone.push('s3') });
  assert.deepEqual(undoMgr.current(), { action: 'settled', count: 3, summary: '已搞定 3 条' });
  undoMgr.push({ action: 'unpinned', id: 'p1', undo: () => undone.push('p1') });
  assert.deepEqual(undoMgr.current(), { action: 'unpinned', count: 1, summary: '已取消置顶' });
  assert.equal(undoMgr.undo(), true);
  await new Promise(r => setTimeout(r, 15));
  assert.deepEqual(undone, ['p1']);
  assert.deepEqual(undoMgr.current(), { action: 'settled', count: 3, summary: '已搞定 3 条' });
  assert.equal(undoMgr.undo(), true);
  await new Promise(r => setTimeout(r, 15));
  assert.deepEqual(undone.sort(), ['p1', 's1', 's2', 's3']);
  assert.equal(undoMgr.current(), null);
  undoMgr.push({ action: 'settled', id: 's4', undo: () => undone.push('s4') });
  await new Promise(r => setTimeout(r, 100));
  assert.equal(undoMgr.current(), null);
  undoMgr.dispose();

  // 2. pickNextActiveAfterSettle picks next active below, above when last, working fallback, null when non-active
  const list = [
    { id: 'w1', status: 'running', settled: false },
    { id: 'a1', status: 'done', settled: false },
    { id: 'a2', status: 'done', settled: false },
    { id: 'a3', status: 'done', settled: false },
    { id: 'done1', status: 'done', settled: true }
  ];
  assert.equal(pickNextActiveAfterSettle(list, ['a2'], { currentActiveId: 'a1' }), null);
  assert.equal(pickNextActiveAfterSettle(list, ['a2'], { currentActiveId: 'a2' }), 'a3');
  assert.equal(pickNextActiveAfterSettle(list, ['a3'], { currentActiveId: 'a3' }), 'a2');
  assert.equal(pickNextActiveAfterSettle(list, ['a1', 'a2', 'a3'], { currentActiveId: 'a1' }), 'w1');

  // 3. createSidebarFlipAnimator invokes WAAPI animate for exit ghost, move FLIP, and enter slide; respects reduced motion
  const animCalls = [];
  function makeEl(id, top, height, section = 'active') {
    const el = {
      id,
      nodeType: 1,
      offsetTop: top,
      offsetLeft: 0,
      offsetWidth: 240,
      offsetHeight: height,
      dataset: { sidebarSection: section },
      style: {},
      classList: { add() {}, remove() {}, contains: () => false },
      attributes: new Map([['id', id]]),
      getAttribute(k) { return this.attributes.get(k) ?? null; },
      removeAttribute(k) { this.attributes.delete(k); },
      setAttribute(k, v) { this.attributes.set(k, v); },
      querySelectorAll: () => [],
      removed: false,
      remove() { this.removed = true; const i = container.children.indexOf(this); if (i >= 0) container.children.splice(i, 1); },
      cloneNode() { return makeEl(`ghost-${id}`, this.offsetTop, this.offsetHeight, this.dataset.sidebarSection); },
      animate(keyframes, options) {
        const listeners = {};
        const anim = {
          playState: 'running',
          effect: { getComputedTiming: () => ({ progress: 0.5 }) },
          cancel() { this.playState = 'idle'; listeners.cancel?.(); },
          finish() { this.playState = 'finished'; listeners.finish?.(); },
          addEventListener(type, fn) { listeners[type] = fn; }
        };
        animCalls.push({ id: this.id, keyframes, options, anim });
        return anim;
      }
    };
    return el;
  }
  const elA = makeEl('a', 0, 56);
  const elB = makeEl('b', 60, 56);
  const elC = makeEl('c', 120, 56);
  const container = {
    children: [elA, elB, elC],
    ownerDocument: { defaultView: { matchMedia: () => ({ matches: false }) } },
    appendChild(child) { this.children.push(child); }
  };
  const animator = createSidebarFlipAnimator(container);
  animator.beforeUpdate();
  // Remove elA (exit ghost), move elB & elC up, add elD (enter)
  const elD = makeEl('d', 120, 33, 'settled');
  elB.offsetTop = 0;
  elC.offsetTop = 60;
  container.children = [elB, elC, elD];
  animator.afterUpdate({ animate: true });
  const ghostCall = animCalls.find(c => c.id === 'ghost-a');
  const moveBCall = animCalls.find(c => c.id === 'b');
  const enterDCall = animCalls.find(c => c.id === 'd');
  assert.ok(ghostCall, 'expected exit ghost WAAPI animation');
  assert.ok(moveBCall, 'expected FLIP move WAAPI animation on sibling b');
  assert.equal(moveBCall.keyframes[0].transform, 'translateY(60px)');
  assert.ok(enterDCall, 'expected enter WAAPI animation on new row d');
  ghostCall.anim.finish();
  assert.equal(container.children.some(ch => ch.id === 'ghost-a'), false, 'ghost must be removed on finish');

  // Reduced motion skips animations
  container.ownerDocument.defaultView.matchMedia = () => ({ matches: true });
  animCalls.length = 0;
  animator.beforeUpdate();
  animator.afterUpdate({ animate: true });
  assert.equal(animCalls.length, 0);
  animator.dispose();

  // 4. createActionSweepController distinguishes click (<6px) from drag-sweep (>=6px) and cancels on Escape
  const listeners = new Map();
  const fakeWin = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    removeEventListener(type) { listeners.delete(type); }
  };
  const docListeners = new Map();
  const fakeDoc = {
    defaultView: fakeWin,
    addEventListener(type, fn) { docListeners.set(type, fn); },
    removeEventListener(type) { docListeners.delete(type); }
  };
  const cardEls = ['c1', 'c2', 'c3'].map((id, i) => ({
    dataset: { sidebarSection: 'active', sessionCardId: id },
    getBoundingClientRect: () => ({ top: i * 50, bottom: i * 50 + 50 })
  }));
  const sweepContainer = {
    ownerDocument: fakeDoc,
    contains: () => true,
    querySelectorAll: () => cardEls
  };
  const previews = [];
  const commits = [];
  const sweep = createActionSweepController({
    containerEl: sweepContainer,
    thresholdPx: 6,
    onPreviewChange: p => previews.push(p ? { action: p.action, ids: [...p.ids] } : null),
    onCommit: c => commits.push(c)
  });
  const makeDown = (id, y) => ({
    button: 0, pointerType: 'mouse', clientY: y,
    target: {
      closest: sel => sel === '[data-session-settle]'
        ? { disabled: false, dataset: { sessionSettle: id, settleValue: 'true' }, closest: () => cardEls.find(c => c.dataset.sessionCardId === id) }
        : null
    }
  });
  // Small drag < 6px -> no preview, no commit
  assert.equal(sweep.handlePointerDown(makeDown('c1', 20)), true);
  listeners.get('pointermove')?.({ clientY: 23, preventDefault() {} });
  listeners.get('pointerup')?.();
  assert.equal(previews.length, 0);
  assert.equal(commits.length, 0);
  // Real drag c1 -> c3 -> preview + commit batch
  sweep.handlePointerDown(makeDown('c1', 20));
  listeners.get('pointermove')?.({ clientY: 120, preventDefault() {} });
  assert.deepEqual(previews.at(-1), { action: 'settle', ids: ['c1', 'c2', 'c3'] });
  listeners.get('pointerup')?.();
  assert.deepEqual(commits, [{ action: 'settle', ids: ['c1', 'c2', 'c3'] }]);
  // Escape cancels sweep without committing
  sweep.handlePointerDown(makeDown('c1', 20));
  listeners.get('pointermove')?.({ clientY: 80, preventDefault() {} });
  docListeners.get('keydown')?.({ key: 'Escape', preventDefault() {} });
  assert.equal(commits.length, 1);

  // 5. HTML & CSS invariants
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  for (const id of ['codexUndoBar', 'codexUndoText', 'codexUndoBtn']) assert.ok(ids.includes(id), `missing id ${id}`);
  const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /\.t3-card-wrap:not\(:hover\):not\(:focus-within\)\s+\.t3-settle-pill\s*\{\s*display:\s*none;/);
  assert.match(css, /@keyframes codex-check-draw/);
  assert.match(css, /\.codex-undo-bar\s*\{/);
  assert.match(css, /\.settled-row-actions\s*\{/);

  // 6. Server PATCH /api/sessions/:id/settle clears unread state when settling
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-r27-'));
  const resv = createServer();
  await new Promise(resolve => resv.listen(0, '127.0.0.1', resolve));
  const port = resv.address().port;
  await new Promise(resolve => resv.close(resolve));
  const child = spawn(process.execPath, ['server.mjs'], {
    cwd: new URL('..', import.meta.url),
    windowsHide: true,
    env: { ...process.env, HOST: '127.0.0.1', PORT: String(port), CODEX_RELAY_TOKEN: 'r27-tok', CODEX_RELAY_NO_EMBEDDED: '1', CODEX_RELAY_DATA_DIR: dir }
  });
  t.after(async () => {
    const stopped = new Promise(resolve => child.once('exit', resolve));
    child.kill();
    await stopped;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.stdout.on('data', chunk => { if (String(chunk).includes('listening')) resolve(); });
  });
  const base = `http://127.0.0.1:${port}`;
  await fetch(`${base}/api/runner/local/events`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-codex-relay-token': 'r27-tok' },
    body: JSON.stringify({ type: 'thread_list', threads: [{ id: 'r27-th', name: 'R27', cwd: dir, createdAt: 1, updatedAt: 2, status: { type: 'idle' } }] })
  });
  const session = (await (await fetch(`${base}/api/sessions`)).json()).sessions[0];
  const unreadRes = await (await fetch(`${base}/api/sessions/${session.id}/unread`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ unread: true })
  })).json();
  assert.equal(unreadRes.session.unread, true);
  const settleRes = await (await fetch(`${base}/api/sessions/${session.id}/settle`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ settled: true })
  })).json();
  assert.equal(settleRes.session.settled, true);
  assert.equal(settleRes.session.unread, false);
  const unsettleRes = await (await fetch(`${base}/api/sessions/${session.id}/settle`, {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ settled: false })
  })).json();
  assert.equal(unsettleRes.session.settled, false);
});

test('Round 28: Codex Desktop permission sync (managed/disabled/SQLite/imported) and 1:1 T3 approval card UI', async t => {
  const vm = await import('node:vm');
  const { createRequire } = await import('node:module');
  const { permissionModes, normalizePermissionFromPolicy, confirmedThreadSettings } = await import('../src/relay-options.mjs');
  const { RolloutReader } = await import('../src/rollout.mjs');
  const { attachDesktopThreadPermissions, readDesktopThreadPermission } = await import('../src/desktop-projects.mjs');
  const { sessionChoices, effectiveSettings } = await import('../public/composer-settings.js');
  const nativeRequests = await import('../public/native-requests.js');

  // 1. Permission mode labels match Desktop Codex
  assert.equal(permissionModes.find(m => m.id === 'read-only').label, '请求批准');
  assert.equal(permissionModes.find(m => m.id === 'workspace-write').label, '帮我批准');
  assert.equal(permissionModes.find(m => m.id === 'danger-full-access').label, '完全访问');

  // 2. normalizePermissionFromPolicy handles all Desktop policy formats
  const managedWrite = { type: 'managed', file_system: { type: 'restricted', entries: [{ path: { type: 'special', value: { kind: 'root' } }, access: 'read' }, { path: { type: 'path', path: 'E:\\Proj' }, access: 'write' }] }, network: 'restricted' };
  const managedReadOnly = { type: 'managed', file_system: { type: 'restricted', entries: [{ path: { type: 'special', value: { kind: 'root' } }, access: 'read' }] }, network: 'restricted' };
  assert.equal(normalizePermissionFromPolicy(managedWrite, 'on-request'), 'workspace-write');
  assert.equal(normalizePermissionFromPolicy(JSON.stringify(managedWrite), 'on-request'), 'workspace-write');
  assert.equal(normalizePermissionFromPolicy(managedReadOnly, 'never'), 'read-only');
  assert.equal(normalizePermissionFromPolicy({ type: 'managed', file_system: { type: 'full' } }), 'danger-full-access');
  assert.equal(normalizePermissionFromPolicy({ type: 'disabled' }, { granular: { sandbox_approval: false } }), 'danger-full-access');
  assert.equal(normalizePermissionFromPolicy({ type: 'workspaceWrite' }), 'workspace-write');
  assert.equal(normalizePermissionFromPolicy({ type: 'dangerFullAccess' }), 'danger-full-access');
  assert.equal(normalizePermissionFromPolicy({ type: 'readOnly' }), 'read-only');
  assert.equal(normalizePermissionFromPolicy({ type: 'externalSandbox', networkAccess: 'enabled' }), 'danger-full-access');
  assert.equal(normalizePermissionFromPolicy({ type: 'externalSandbox', networkAccess: 'restricted' }), 'workspace-write');
  assert.equal(normalizePermissionFromPolicy(null, null, { id: ':workspace' }), 'workspace-write');
  assert.equal(normalizePermissionFromPolicy(null, null, { id: ':danger-full-access' }), 'danger-full-access');
  assert.equal(confirmedThreadSettings({ permissionProfile: managedWrite }).nativePermission, 'workspace-write');
  assert.equal(confirmedThreadSettings({ sandbox: { type: 'disabled' } }).nativePermission, 'danger-full-access');

  // 3. RolloutReader parses thread_settings_applied + managed/disabled turn_context
  const reader = new RolloutReader();
  reader.consume({ type: 'turn_context', timestamp: '2026-12-29T01:00:00Z', payload: { model: 'gpt-6.3-astra', sandbox_policy: { type: 'disabled' } } });
  assert.equal(reader.settings.permission, 'danger-full-access');
  reader.consume({ type: 'event_msg', timestamp: '2026-12-29T01:01:00Z', payload: { type: 'thread_settings_applied', thread_settings: { model: 'gpt-6.3-astra', approval_policy: 'on-request', approvals_reviewer: 'auto_review', permission_profile: managedWrite, active_permission_profile: { id: ':workspace' } } } });
  assert.equal(reader.settings.permission, 'workspace-write');

  // 4. SQLite attachDesktopThreadPermissions reads state_5.sqlite strictly readOnly
  const require = createRequire(import.meta.url);
  const { DatabaseSync } = require('node:sqlite');
  const tmpHome = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-r28-db-'));
  t.after(() => fs.rmSync(tmpHome, { recursive: true, force: true }));
  const db = new DatabaseSync(path.join(tmpHome, 'state_5.sqlite'));
  db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, sandbox_policy TEXT, approval_mode TEXT)');
  const ins = db.prepare('INSERT INTO threads (id, sandbox_policy, approval_mode) VALUES (?, ?, ?)');
  ins.run('th-managed', JSON.stringify(managedWrite), 'on-request');
  ins.run('th-disabled', JSON.stringify({ type: 'disabled' }), 'never');
  ins.run('th-ro', JSON.stringify(managedReadOnly), 'never');
  db.close();
  const enriched = attachDesktopThreadPermissions([{ id: 'th-managed' }, { id: 'th-disabled' }, { id: 'th-ro' }, { id: 'th-missing' }], tmpHome);
  assert.equal(enriched[0].nativePermission, 'workspace-write');
  assert.equal(enriched[1].nativePermission, 'danger-full-access');
  assert.equal(enriched[2].nativePermission, 'read-only');
  assert.equal(enriched[3].nativePermission, undefined);
  assert.equal(readDesktopThreadPermission('th-managed', tmpHome), 'workspace-write');

  // 5. composer-settings treats imported external threads as desktop-owned
  const importedExt = { source: 'imported', executionOwner: 'external', nativePermission: 'workspace-write', permission: 'danger-full-access' };
  const catalog = { defaultPermission: 'danger-full-access', permissions: [{ id: 'read-only', label: '请求批准' }, { id: 'workspace-write', label: '帮我批准' }, { id: 'danger-full-access', label: '完全访问' }] };
  assert.equal(sessionChoices(importedExt).permission, '');
  assert.equal(effectiveSettings(catalog, importedExt).permission, 'workspace-write');
  assert.equal(effectiveSettings(catalog, importedExt).permissionLabel, '帮我批准');
  assert.equal(effectiveSettings(catalog, { ...importedExt, nativePermission: null }).permission, undefined);

  // 6. T3 approval card rendering & CSS verification
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.doesNotMatch(cssSrc, /^\.approval\s*\{/m, 'legacy yellow .approval box removed');
  assert.match(cssSrc, /\.t3-approval-card\s*\{/);
  assert.match(cssSrc, /\.t3-approval-more-menu\s*\{/);

  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const sliced = appSrc.slice(appSrc.indexOf('function extractCommand('), appSrc.indexOf('function liveCommandLabel('));
  const approvalFnStart = appSrc.indexOf('function approvalShortPath(');
  const approvalFnEnd = appSrc.indexOf('function showDiff(');
  const slot = {
    innerHTML: '',
    html: '',
    querySelector(sel) {
      if (sel === '.t3-approval-code' || sel === '[data-approval-clip-hint]' || sel === '[data-approval-content]' || sel === '[data-approval-more]' || sel === '.t3-approval-more-menu') return null;
      return null;
    },
    querySelectorAll() { return []; }
  };
  const ctx = vm.createContext({
    Map, Set, JSON, Object, Array, String, Number, Boolean, RegExp, Math,
    encodeURIComponent,
    T3_APPROVAL_ICON_SVG: '<svg></svg>',
    T3_APPROVAL_MORE_SVG: '<svg></svg>',
    approvalFormDrafts: new Map(),
    approvalOverflowOpenKey: null,
    escapeHtml: s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    syncHtml: (el, html) => { el.html = html; el.innerHTML = html; },
    $: id => id === 'approvalSlot' ? slot : null,
    approvalChoices: nativeRequests.approvalChoices,
    api: async () => ({})
  });
  vm.runInContext(sliced + '\n' + appSrc.slice(approvalFnStart, approvalFnEnd), ctx);

  // Command approval: unwrapped shell command + inline decline/accept + overflow menu
  ctx.renderApproval({
    id: 'r1', key: 'local:desktop:string:r1', sessionId: 's1', method: 'item/commandExecution/requestApproval',
    params: { command: 'pwsh.exe -NoProfile -Command "npm test"', cwd: 'D:\\_Project\\CodexRemote', reason: '需要运行测试命令', availableDecisions: ['accept', 'acceptForSession', 'decline', 'cancel'] }
  }, 2);
  assert.match(slot.html, /t3-approval-card/);
  assert.match(slot.html, /命令执行审批/);
  assert.match(slot.html, /…\/_Project\/CodexRemote/);
  assert.match(slot.html, />npm test<\/code>/);
  assert.match(slot.html, /待处理 1 \/ 2/);
  assert.match(slot.html, /data-approval="decline"[^>]*>拒绝</);
  assert.match(slot.html, /data-approval="accept"[^>]*>批准</);
  assert.match(slot.html, /data-approval-more/);
  assert.match(slot.html, /data-approval="acceptForSession"[^>]*>本次会话始终允许</);
  assert.match(slot.html, /data-approval="cancel"[^>]*>取消并中断</);

  // File change approval: structured list + collapsible diff, no raw JSON dump
  ctx.renderApproval({
    id: 'r2', key: 'local:desktop:string:r2', sessionId: 's1', method: 'item/fileChange/requestApproval',
    params: { changes: { 'src/a.mjs': { type: 'update', unified_diff: '@@ -1 +1 @@\n-old\n+new' }, 'src/b.mjs': { type: 'add', content: 'hi' } } }
  });
  assert.match(slot.html, /文件修改审批/);
  assert.match(slot.html, /t3-approval-file-badge is-mod">修改</);
  assert.match(slot.html, /t3-approval-file-badge is-add">新增</);
  assert.match(slot.html, /查看变更差异（2）/);
  assert.doesNotMatch(slot.html, /&quot;unified_diff&quot;/);

  // Permissions request approval: structured dl rows
  ctx.renderApproval({
    id: 'r3', key: 'local:desktop:string:r3', sessionId: 's1', method: 'item/permissions/requestApproval',
    params: { permissions: { fileSystem: { write: ['E:\\Out'] }, network: { enabled: true } } }
  });
  assert.match(slot.html, /权限请求审批/);
  assert.match(slot.html, /写入路径/);
  assert.match(slot.html, /E:\\Out/);
  assert.match(slot.html, /允许网络访问/);
});

test('Round 29: chimes, sidebar draft badge + discard menu, T3 queued/steer cards, full-pane drop overlay, and live shimmer preview', async () => {
  const vm = await import('node:vm');
  const { classifyNoticeChimeKind, createChimePlayer } = await import('../public/codex-chime.js');
  const { createCodexThreadMenu } = await import('../public/codex-thread-menu.js');

  // 1. Chimes classification, dual-tone synthesis, cooldown throttle, force preview
  assert.equal(classifyNoticeChimeKind([]), null);
  assert.equal(classifyNoticeChimeKind([{ kind: 'done' }]), 'completion');
  assert.equal(classifyNoticeChimeKind([{ kind: 'done' }, { kind: 'approval' }]), 'attention');
  assert.equal(classifyNoticeChimeKind([{ kind: 'question' }]), 'attention');
  assert.equal(classifyNoticeChimeKind([{ kind: 'failed' }]), 'attention');
  assert.equal(classifyNoticeChimeKind([{ kind: 'interrupted' }]), 'interrupted');

  const played = [];
  let clock = 1000;
  const mockAudio = {
    state: 'running',
    currentTime: 10,
    destination: {},
    createOscillator() {
      const osc = { frequency: { value: 0 }, type: 'sine', connect() {}, start(t) { played.push({ freq: osc.frequency.value, t }); }, stop() {} };
      return osc;
    },
    createGain() {
      return { connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } };
    }
  };
  const player = createChimePlayer({ getAudioContext: () => mockAudio, cooldownMs: 1200, now: () => clock });
  assert.equal(player.play('completion'), true);
  assert.equal(played.length, 2, 'dual-tone completion chime');
  assert.equal(player.play('completion'), false, 'throttled within cooldown');
  assert.equal(player.play('completion', { force: true }), true, 'preview bypasses cooldown');
  clock += 1500;
  assert.equal(player.play('attention'), true);
  assert.equal(played.length, 6);

  // 2. Thread menu shows discard-draft iff hasDraft is true
  const menuEl = {
    innerHTML: '',
    style: {},
    classList: { _s: new Set(['hidden']), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    getBoundingClientRect: () => ({ width: 180, height: 220 }),
    addEventListener() {}
  };
  const menu = createCodexThreadMenu({ menuEl });
  menu.openMenu({ id: 's1', title: 'Test', status: 'done' }, { x: 10, y: 10, hasDraft: false });
  assert.doesNotMatch(menuEl.innerHTML, /discard-draft/);
  menu.openMenu({ id: 's1', title: 'Test', status: 'done' }, { x: 10, y: 10, hasDraft: true });
  assert.match(menuEl.innerHTML, /data-ctm-action="discard-draft"[^>]*>放弃草稿</);

  // 3. T3 queued/steer cards render cleanly without native <details>
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const queueHost = {
    html: '',
    classList: { toggle() {} },
    querySelectorAll() { return []; }
  };
  const qCtx = vm.createContext({
    state: { restoringPreview: false, connection: 'connected' },
    drafts: { get: () => ({ queueAction: null, queueError: '' }) },
    queueSubmissions: new Set(),
    device: () => ({ online: true }),
    escapeHtml: s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    syncHtml: (el, html) => { el.html = html; },
    $: id => id === 'queuedInputs' ? queueHost : null,
    T3_QUEUE_STEER_SVG: '<svg></svg>',
    T3_QUEUE_WITHDRAW_SVG: '<svg></svg>',
    T3_QUEUE_DELETE_SVG: '<svg></svg>'
  });
  vm.runInContext(appSrc.slice(appSrc.indexOf('function renderQueuedInputs('), appSrc.indexOf('async function openModelManagement(')), qCtx);
  qCtx.renderQueuedInputs({
    id: 's1', deviceId: 'local', status: 'running', controls: { steer: true },
    queuedInputs: [{ id: 'q1', text: '先跑测试再打包', state: 'waiting', attachments: [{ id: 'img1' }] }]
  });
  assert.match(queueHost.html, /t3-queue-head/);
  assert.match(queueHost.html, /待发送队列 · 1/);
  assert.match(queueHost.html, /t3-queued-item/);
  assert.match(queueHost.html, /t3-queue-steer-btn/);
  assert.match(queueHost.html, /data-queue-action="steer"/);
  assert.match(queueHost.html, /data-queue-action="withdraw"/);
  assert.match(queueHost.html, /data-queue-action="delete"/);
  assert.match(queueHost.html, /1 张图片/);
  assert.doesNotMatch(queueHost.html, /<details/);

  // 4. HTML & CSS checks for noticeSoundToggle, drop overlay, draft badge, shimmer pause
  const htmlSrc = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(htmlSrc, /id="noticeSoundToggle"/);
  assert.match(htmlSrc, /id="codexDropOverlay"/);
  assert.match(cssSrc, /\.codex-drop-overlay\s*\{/);
  assert.match(cssSrc, /\.t3-draft-badge\s*\{/);
  assert.match(cssSrc, /\.t3-queued-item\s*\{/);
  assert.match(cssSrc, /\.t3-work-toggle\.is-running\.is-paused/);
  assert.match(cssSrc, /prefers-reduced-motion:\s*reduce/);

  // 5. liveActionPreviewText covers command unwrap, file edit, and assistant commentary
  const pCtx = vm.createContext({
    unwrapShellCommand: cmd => String(cmd).replace(/^pwsh\.exe -Command "/, '').replace(/"$/, '')
  });
  vm.runInContext(appSrc.slice(appSrc.indexOf('function liveActionPreviewText('), appSrc.indexOf('function renderTurn(')), pCtx);
  assert.equal(pCtx.liveActionPreviewText({ command: 'pwsh.exe -Command "npm test"' }, [], { running: true }), 'npm test');
  assert.equal(pCtx.liveActionPreviewText({ changes: { 'src/a.mjs': {}, 'src/b.mjs': {} } }, [], { editRunning: true }), 'a.mjs 等 2 个文件');
  assert.equal(pCtx.liveActionPreviewText(null, [{ type: 'agentMessage', text: '## 排查中\n- 正在比对状态' }], {}), '正在比对状态');
});

test('Round 30 prompt history, large paste folding, markdown export, and reading preferences', async () => {
  const vm = (await import('node:vm')).default;
  const ir = await import('../public/codex-input-reading.js');
  const makeStorage = () => {
    const map = new Map();
    return {
      getItem: k => map.has(k) ? map.get(k) : null,
      setItem: (k, v) => map.set(k, String(v))
    };
  };

  // 1. Prompt history persistence, dedupe, maxItems, navigator draft restore
  const histStorage = makeStorage();
  const hist = ir.createPromptHistory({ storage: histStorage, maxItems: 3 });
  assert.equal(hist.push('   '), false);
  hist.push('第一条');
  hist.push('第二条');
  hist.push('第三条');
  hist.push('第一条'); // dedupe moves to newest
  assert.deepEqual(hist.list(), ['第一条', '第三条', '第二条']);
  hist.push('第四条'); // evicts oldest
  assert.deepEqual(hist.list(), ['第四条', '第一条', '第三条']);
  const reloaded = ir.createPromptHistory({ storage: histStorage, maxItems: 3 });
  assert.deepEqual(reloaded.list(), ['第四条', '第一条', '第三条']);
  const nav = reloaded.createNavigator();
  assert.equal(nav.isActive(), false);
  assert.equal(nav.stepUp('当前草稿'), '第四条');
  assert.equal(nav.isActive(), true);
  assert.equal(nav.stepUp('ignored'), '第一条');
  assert.equal(nav.stepUp('ignored'), '第三条');
  assert.equal(nav.stepUp('ignored'), null);
  assert.equal(nav.stepDown(), '第一条');
  assert.equal(nav.stepDown(), '第四条');
  assert.equal(nav.stepDown(), '当前草稿');
  assert.equal(nav.isActive(), false);
  nav.stepUp('draft2');
  nav.reset();
  assert.equal(nav.isActive(), false);
  assert.equal(nav.stepDown(), null);

  // 2. Large paste folding, naming, stats, untruncated backtick serialization
  assert.equal(ir.shouldFoldLargePaste('短文本'), false);
  assert.equal(ir.shouldFoldLargePaste('a'.repeat(16384)), true);
  assert.equal(ir.shouldFoldLargePaste(Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n')), true);
  assert.equal(ir.shouldFoldLargePaste('中'.repeat(6000)), true); // 18000 UTF-8 bytes
  assert.equal(ir.nextPastedTextName([]), 'pasted-text.txt');
  assert.equal(ir.nextPastedTextName(['pasted-text.txt']), 'pasted-text-2.txt');
  assert.equal(ir.nextPastedTextName(['pasted-text.txt', 'pasted-text-2.txt']), 'pasted-text-3.txt');
  assert.match(ir.formatPastedTextStats('a'.repeat(2048) + '\nline2'), /2\.0 KB · 2 行/);
  const backtickText = '示例:\n```js\nconsole.log("hi");\n```\n' + 'x'.repeat(20000);
  const serialized = ir.serializePastedTextsIntoPrompt([{ name: 'pasted-text.txt', text: backtickText }], '请帮我检查');
  assert.match(serialized, /^<pasted_text name="pasted-text\.txt">\n/);
  assert.ok(serialized.includes(backtickText));
  assert.ok(serialized.endsWith('</pasted_text>\n\n请帮我检查'));
  assert.equal(ir.serializePastedTextsIntoPrompt([], '普通发送'), '普通发送');

  // 3. Markdown export filename sanitization & Windows reserved names
  const ts = new Date(2026, 11, 29, 9, 7).getTime();
  assert.equal(ir.buildMarkdownFilename('排查: A/B*C? <test>', ts), '排查-A-B-C-test-20261229-0907.md');
  assert.equal(ir.buildMarkdownFilename('CON', ts), '_CON-20261229-0907.md');
  assert.equal(ir.buildMarkdownFilename('   ', ts), 'codex-reply-20261229-0907.md');

  // 4. Reading preferences CSS variable updates, stepping, clamping, reset
  const prefStorage = makeStorage();
  const vars = new Map();
  const classes = new Set();
  const rootEl = { style: { setProperty: (k, v) => vars.set(k, v) } };
  const bodyEl = { classList: { toggle: (c, f) => f ? classes.add(c) : classes.delete(c) } };
  const prefs = ir.createReadingPreferences({ storage: prefStorage, rootEl, bodyEl });
  prefs.apply();
  assert.equal(vars.get('--codex-prose-size'), '14px');
  assert.equal(vars.get('--codex-code-size'), '12.5px');
  assert.equal(classes.has('codex-code-wrap'), false);
  prefs.setCodeWrap(true);
  assert.equal(classes.has('codex-code-wrap'), true);
  prefs.stepProseSize(1);
  prefs.stepProseSize(1);
  prefs.stepProseSize(1); // clamped at 17
  assert.equal(vars.get('--codex-prose-size'), '17px');
  prefs.resetProseSize();
  assert.equal(vars.get('--codex-prose-size'), '14px');
  prefs.stepCodeSize(-1);
  prefs.stepCodeSize(-1); // clamped at 11
  assert.equal(vars.get('--codex-code-size'), '11px');
  prefs.resetCodeSize();
  assert.equal(vars.get('--codex-code-size'), '12.5px');
  const prefs2 = ir.createReadingPreferences({ storage: prefStorage, rootEl, bodyEl });
  assert.equal(prefs2.get().codeWrap, true);

  // 5. Render markup assertions (codeblock wrap button + assistant export button)
  const timelineMod = await import('../public/t3-timeline.js');
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').replace(/^import[^\n]+\n/gm, '').split("$('newTaskBtn').onclick")[0];
  const { normalizeQuestions } = await import('../public/questions.js');
  const { htmlLinkMatches, isLocalDocument, isLocalHtml, htmlPreviewUrl } = await import('../public/html-links.js');
  const { mediaKind } = await import('../public/media-types.js');
  const { TextRenderCache } = await import('../public/render-cache.js');
  const { Drafts, LiveConnection } = await import('../public/reliability.js');
  const { ProjectOrder } = await import('../public/project-order.js');
  const { ProjectManagement } = await import('../public/project-management.js');
  const { ProjectSorter } = await import('../public/project-sort.js');
  const { TimelineViewport } = await import('../public/timeline-scroll.js');
  const { ImageUploads } = await import('../public/uploads.js');
  const { LocalImages } = await import('../public/local-images.js');
  const { TokenRateTracker } = await import('../public/usage.js');
  const { TaskNotices } = await import('../public/session-attention.js');
  const { MediaCards } = await import('../public/media-cards.js');
  const { DirectConnections } = await import('../public/direct-connection.js');
  const { HistoryPreloader } = await import('../public/history-preload.js');
  const { ResumeCache } = await import('../public/resume-cache.js');
  const { buildEffortFxHtml, codexPermIconSvg } = await import('../public/effort-fx.js');
  const { usagePeriod, usageRangeKey } = await import('../public/usage-range.js');
  const sidebarUxMod = await import('../public/codex-sidebar-ux.js');
  const chimeMod = await import('../public/codex-chime.js');
  const snoozeMod = await import('../public/codex-snooze.js');
  const quickSwitcherMod = await import('../public/codex-quick-switcher.js');
  const usageViewMod = await import('../public/codex-usage-view.js');
  const multiDevMod = await import('../public/codex-multi-device.js');
  const vizMod = await import('../public/codex-visualize.js');
  const ctx = vm.createContext({
    localStorage: { getItem: () => null },
    console, normalizeQuestions, htmlLinkMatches, isLocalDocument, isLocalHtml, htmlPreviewUrl,
    mediaKind, TextRenderCache, Drafts, LiveConnection, ProjectOrder, ProjectManagement, ProjectSorter,
    TimelineViewport, ImageUploads, LocalImages, TokenRateTracker, TaskNotices, MediaCards, DirectConnections,
    HistoryPreloader, ResumeCache, buildEffortFxHtml, codexPermIconSvg, usagePeriod, usageRangeKey,
    ...timelineMod, ...sidebarUxMod, ...chimeMod, ...ir, ...snoozeMod, ...quickSwitcherMod, ...usageViewMod, ...multiDevMod, ...vizMod
  });
  vm.runInContext(appSrc, ctx);
  const codeHtml = ctx.renderMarkdownText('```ts\nconst longLine = 1;\n```');
  assert.match(codeHtml, /class="codeblock-actions"/);
  assert.match(codeHtml, /data-toggle-code-wrap="true"/);
  assert.match(codeHtml, /data-copy-code="true"/);
  const turnHtml = ctx.renderTurn({
    id: 't30', status: 'completed',
    items: [{ id: 'a30', type: 'agentMessage', text: '完成的回复', at: ts }]
  });
  assert.match(turnHtml, /data-export-markdown="a30"/);

  // 6. HTML & CSS assertions
  const htmlSrc = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const id of ['codeWrapToggle', 'proseSizeDecBtn', 'proseSizeValue', 'proseSizeIncBtn', 'proseSizeResetBtn', 'codeSizeDecBtn', 'codeSizeValue', 'codeSizeIncBtn', 'codeSizeResetBtn', 'diffModalWrapBtn', 'pastedTextModal', 'pastedTextExpandBtn', 'pastedTextRemoveBtn']) {
    assert.match(htmlSrc, new RegExp(`id="${id}"`), `Missing #${id} in index.html`);
  }
  assert.match(cssSrc, /--codex-prose-size:\s*14px/);
  assert.match(cssSrc, /--codex-code-size:\s*12\.5px/);
  assert.match(cssSrc, /body\.codex-code-wrap/);
  assert.match(cssSrc, /\.pasted-text-chip\s*\{/);
  assert.match(cssSrc, /\.diff-modal-body\.is-wrapped/);
});

test('Round 31: cross-thread body search, quick switcher, snooze persistence/wakeup, and feed/menu UX', async () => {
  const os = await import('node:os');
  const path = await import('node:path');
  const { DatabaseSync } = await import('node:sqlite');
  const { extractMessageSnippet, extractRolloutMessages, createThreadSearcher } = await import('../src/thread-search.mjs');
  const {
    sessionSnooze, setSessionSnooze, resolveSnoozeTarget, backfillQuotaSnoozes, findDueSnoozes
  } = await import('../src/session-pins.mjs');
  const { isSessionSnoozed, formatSnoozeCountdownZh, computeSnoozeOptions } = await import('../public/codex-snooze.js');
  const { partitionAndSortCodexFeed } = await import('../public/codex-feed-sort.js');
  const { createRecentSearches, scoreQuickMatch, highlightMatchHtml } = await import('../public/codex-quick-switcher.js');
  const { createCodexThreadMenu } = await import('../public/codex-thread-menu.js');

  // 1. Snippet extraction
  const snip = extractMessageSnippet('前面的上下文很长   这里包含了关键关键字   以及后面的补充说明', '关键关键字', { radius: 8 });
  assert.ok(snip);
  assert.match(snip.snippet, /….*关键关键字.*…/);
  assert.equal(extractMessageSnippet('没有匹配项', '不存在'), null);

  // 2. Rollout extraction & thread searcher with sqlite + LRU cache
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-search-r31-'));
  try {
    const rolloutFile = path.join(tmpDir, 'rollout-1.jsonl');
    const lines = [
      JSON.stringify({ type: 'event_msg', timestamp: '2026-12-29T01:00:00Z', payload: { type: 'Reasoning', text: '不应该被搜到的思考过程secret' } }),
      JSON.stringify({ type: 'response_item', timestamp: '2026-12-29T01:01:00Z', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>skip me</environment_context>' }] } }),
      JSON.stringify({ type: 'event_msg', timestamp: '2026-12-29T01:02:00Z', payload: { type: 'item_completed', item: { type: 'userMessage', text: '帮我排查示例应用存档加载失败问题' } } }),
      JSON.stringify({ type: 'event_msg', timestamp: '2026-12-29T01:03:00Z', payload: { type: 'item_completed', item: { type: 'agentMessage', text: '已定位到序列化字段缺失导致的存档错误。' } } }),
      JSON.stringify({ type: 'event_msg', timestamp: '2026-12-29T01:04:00Z', payload: { type: 'item_completed', item: { type: 'commandExecution', output: 'tool-secret-ignore' } } })
    ];
    fs.writeFileSync(rolloutFile, lines.join('\n'), 'utf8');
    const extracted = await extractRolloutMessages(rolloutFile);
    assert.equal(extracted.length, 2);
    assert.equal(extracted[0].role, 'user');
    assert.equal(extracted[1].role, 'assistant');

    const dbPath = path.join(tmpDir, 'state_5.sqlite');
    const db = new DatabaseSync(dbPath);
    db.exec('CREATE TABLE threads (id TEXT PRIMARY KEY, rollout_path TEXT, archived INTEGER DEFAULT 0, updated_at INTEGER)');
    db.prepare('INSERT INTO threads (id, rollout_path, archived, updated_at) VALUES (?, ?, 0, ?)').run('thr-1', rolloutFile, Date.now());
    db.close();

    const searcher = createThreadSearcher({ codexHome: tmpDir });
    const res1 = await searcher.search({
      query: '序列化字段',
      sessions: [{ id: 's-1', threadId: 'thr-1', title: '存档排查', projectName: 'SampleApp', updatedAt: Date.now() }]
    });
    assert.equal(res1.bodyMatches.length, 1);
    assert.equal(res1.bodyMatches[0].role, 'assistant');
    assert.match(res1.bodyMatches[0].snippet, /序列化字段/);
    assert.equal(searcher._cacheSize(), 1);
    const resHidden = await searcher.search({
      query: 'secret',
      sessions: [{ id: 's-1', threadId: 'thr-1', title: '存档排查', projectName: 'SampleApp', updatedAt: Date.now() }]
    });
    assert.equal(resHidden.bodyMatches.length, 0);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 3. Snooze persistence, settle clearing, quota backfill, and due detection
  const now = new Date(2026, 11, 29, 11, 0, 0, 0).getTime();
  const prefs = { settledSessions: ['s-a'] };
  const target1h = resolveSnoozeTarget({ mode: '1h', now });
  assert.equal(target1h.until, now + 3_600_000);
  const targetTom = resolveSnoozeTarget({ mode: 'tomorrow', now });
  assert.equal(new Date(targetTom.until).getHours(), 9);
  assert.equal(new Date(targetTom.until).getDate(), 30);
  const usage = {
    buckets: [{
      id: 'codex',
      windows: [
        { minutes: 300, remainingPercent: 1, resetsAt: Math.floor((now + 7_200_000) / 1000) },
        { minutes: 10080, remainingPercent: 50, resetsAt: Math.floor((now + 86_400_000 * 3) / 1000) }
      ]
    }]
  };
  const targetQuota = resolveSnoozeTarget({ mode: 'quota_reset', usage, now });
  assert.equal(targetQuota.windowMinutes, 300);
  assert.equal(targetQuota.until, Math.floor((now + 7_200_000) / 1000) * 1000);

  setSessionSnooze(prefs, 's-a', target1h);
  assert.ok(!prefs.settledSessions.includes('s-a')); // snooze clears settled
  assert.ok(sessionSnooze(prefs, 's-a'));

  // Backfill null quota snooze
  setSessionSnooze(prefs, 's-q', { mode: 'quota_reset', until: null, windowMinutes: 300, createdAt: now });
  const filled = backfillQuotaSnoozes(prefs, { deviceId: 'local', usage, getDeviceId: () => 'local', now });
  assert.deepEqual(filled, ['s-q']);
  assert.equal(sessionSnooze(prefs, 's-q').until, targetQuota.until);

  // Due detection (time & quota rollover)
  const dueNow = findDueSnoozes(prefs, { now: now + 3_600_000, usageByDevice: new Map([['local', usage]]), getDeviceId: () => 'local' });
  assert.deepEqual(dueNow.map(x => [x.sessionId, x.reason]), [['s-a', 'time']]);
  const rolledUsage = {
    buckets: [{
      id: 'codex',
      windows: [{ minutes: 300, remainingPercent: 99, resetsAt: Math.floor((now + 18_000_000) / 1000) }]
    }]
  };
  const dueQuota = findDueSnoozes(prefs, { now: now + 180_000, usageByDevice: new Map([['local', rolledUsage]]), getDeviceId: () => 'local' });
  assert.ok(dueQuota.some(x => x.sessionId === 's-q' && x.reason === 'quota_reset'));

  // 4. Frontend snooze helpers & feed partitioning
  assert.equal(isSessionSnoozed({ status: 'done', snooze: target1h }, now), true);
  assert.equal(isSessionSnoozed({ status: 'running', snooze: target1h }, now), false);
  assert.equal(isSessionSnoozed({ status: 'done', pendingAttention: [{ kind: 'approval' }], snooze: target1h }, now), false);
  assert.match(formatSnoozeCountdownZh(target1h, now), /60 分钟后|12:00/);
  assert.equal(formatSnoozeCountdownZh({ mode: 'quota_reset', until: null }, now), '等待额度重置');
  const opts = computeSnoozeOptions({ usage, now });
  assert.equal(opts.length, 3);
  assert.match(opts[2].hint, /5h/);

  const part = partitionAndSortCodexFeed([
    { id: 'w1', status: 'running', updatedAt: now, snooze: target1h },
    { id: 'att1', status: 'waiting_approval', pendingAttention: [{ kind: 'approval' }], snooze: target1h },
    { id: 'sn-late', status: 'done', snooze: { mode: 'tomorrow', until: now + 7_200_000 } },
    { id: 'sn-early', status: 'done', snooze: { mode: '1h', until: now + 1_800_000 } },
    { id: 'st1', status: 'done', settled: true }
  ], { now });
  assert.deepEqual(part.working.map(x => x.id), ['w1']);
  assert.deepEqual(part.active.map(x => x.id), ['att1']);
  assert.deepEqual(part.snoozed.map(x => x.id), ['sn-early', 'sn-late']);
  assert.deepEqual(part.settled.map(x => x.id), ['st1']);

  // 5. Recent searches, scoring & highlighting
  const mem = new Map();
  const rs = createRecentSearches({
    storage: { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) },
    maxItems: 2
  });
  rs.push('Alpha');
  rs.push('Beta');
  rs.push('alpha');
  assert.deepEqual(rs.list(), ['alpha', 'Beta']);
  rs.push('Gamma');
  assert.deepEqual(rs.list(), ['Gamma', 'alpha']);
  rs.remove('alpha');
  assert.deepEqual(rs.list(), ['Gamma']);
  rs.clear();
  assert.deepEqual(rs.list(), []);
  assert.ok(scoreQuickMatch('SampleApp', 'SampleApp') > scoreQuickMatch('SampleApp Test', 'SampleApp'));
  assert.ok(scoreQuickMatch('SampleApp Test', 'SampleApp') > scoreQuickMatch('my-sampleapp-app', 'SampleApp'));
  assert.equal(highlightMatchHtml('Fix <SampleApp> bug', 'SampleApp'), 'Fix &lt;<mark class="qs-mark">SampleApp</mark>&gt; bug');

  // 6. Thread menu renders inline 延后提醒 & 取消延后提醒
  const menuEl = {
    innerHTML: '',
    style: {},
    classList: { _s: new Set(['hidden']), add(c) { this._s.add(c); }, remove(c) { this._s.delete(c); }, contains(c) { return this._s.has(c); } },
    addEventListener() {},
    getBoundingClientRect() { return { width: 180, height: 220 }; }
  };
  const menu = createCodexThreadMenu({ menuEl });
  menu.openMenu({ id: 's1', status: 'done', title: 'Test' }, { snoozeOptions: opts });
  assert.match(menuEl.innerHTML, /data-ctm-snooze-toggle="true"/);
  assert.match(menuEl.innerHTML, /1 小时后/);
  assert.match(menuEl.innerHTML, /等到额度重置/);
  menu.openMenu({ id: 's2', status: 'done', title: 'Test2', snooze: target1h });
  assert.match(menuEl.innerHTML, /data-ctm-action="unsnooze"/);
  assert.doesNotMatch(menuEl.innerHTML, /data-ctm-snooze-toggle="true"/);

  // 7. HTML & CSS checks
  const htmlSrc = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const id of ['quickSwitcherModal', 'quickSwitcherInput', 'quickSwitcherList', 'openQuickSwitcherBtn']) {
    assert.match(htmlSrc, new RegExp(`id="${id}"`), `Missing #${id} in index.html`);
  }
  for (const sel of ['.qs-card', '.t3-woke-badge', '.t3-snooze-pill', '.ctm-snooze-list']) {
    assert.ok(cssSrc.includes(sel), `Missing ${sel} in styles.css`);
  }
});

test('Round 32: native T3 sidebar card visual hierarchy (unread done vs approval/input vs read idle)', async () => {
  const vm = (await import('node:vm')).default;
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const start = appSrc.indexOf('function renderCodexCardHtml(');
  const end = appSrc.indexOf('function renderCodexSnoozedRowHtml(');
  assert.ok(start > 0 && end > start, 'renderCodexCardHtml boundaries found');
  const fnSrc = appSrc.slice(start, end);

  const ctx = vm.createContext({
    state: {
      activeSessionId: '',
      catalogs: new Map(),
      connection: 'connected',
      inlineRenameSessionId: null,
      inlineRenameValue: '',
      views: new Map()
    },
    codexSweepPreview: null,
    codexWorkingOrder: new Map(),
    sessionDraftBadgeState: new Map(),
    acknowledgedSnoozeWake: new Map(),
    projectName: () => 'SampleApp',
    projectBadgeHtml: () => '<span>MI</span>',
    relativeTimeZh: () => '12 分钟前',
    workingElapsedZh: () => '3 分钟',
    resolveWorkingSince: () => 0,
    codexSettingsLabel: () => 'GPT-6.3 Astra',
    device: () => ({ name: '本机' }),
    sessionHasUnsentDraft: () => false,
    sessionIndicator: s => {
      if (s.status === 'failed') return { kind: 'failed', label: '失败' };
      if ((s.pendingAttention || []).length) return { kind: 'waiting', label: '等待处理' };
      if (s.unread && s.status === 'done') return { kind: 'unread', label: '已完成 · 未读' };
      if (s.unread && s.status === 'interrupted') return { kind: 'unread', label: '已中断 · 未读' };
      return { kind: 'idle', label: '已完成' };
    },
    escapeHtml: v => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'),
    CODEX_CHECK_SVG: '<svg></svg>',
    CODEX_PIN_SVG: '<svg></svg>',
    CODEX_DRAFT_PENCIL_SVG: '<svg></svg>',
    CODEX_CLOCK_SVG: '<svg></svg>',
    CODEX_STATUS_DONE_SVG: '<svg class="ico-done"></svg>',
    CODEX_STATUS_APPROVAL_SVG: '<svg class="ico-approval"></svg>',
    CODEX_STATUS_INPUT_SVG: '<svg class="ico-input"></svg>',
    CODEX_STATUS_FAILED_SVG: '<svg class="ico-failed"></svg>'
  });
  vm.runInContext(fnSrc, ctx);

  // 1. Unread completed card -> emerald pill + is-unread-done + no redundant footer text
  const doneHtml = ctx.renderCodexCardHtml({ id: 's-done', status: 'done', unread: true, title: '刚完成任务', nativeModel: 'gpt-6.3' });
  assert.match(doneHtml, /t3-thread-card[^"]*is-unread-done/);
  assert.match(doneHtml, /t3-status-pill is-done[^>]*>.*已完成/);
  assert.match(doneHtml, /12 分钟前 · GPT-6\.3 Astra/);
  assert.doesNotMatch(doneHtml, /已完成 · 未读 ·/);

  // 2. Approval card -> amber pill + is-approval
  const approvalHtml = ctx.renderCodexCardHtml({ id: 's-app', status: 'waiting_approval', pendingAttention: [{ kind: 'approval' }], title: '待审批任务' });
  assert.match(approvalHtml, /t3-thread-card[^"]*is-approval/);
  assert.match(approvalHtml, /t3-status-pill is-approval[^>]*>.*待审批/);

  // 3. Question/Input card -> indigo pill + is-input
  const inputHtml = ctx.renderCodexCardHtml({ id: 's-in', status: 'waiting_input', pendingAttention: [{ kind: 'question' }], title: '待回答任务' });
  assert.match(inputHtml, /t3-thread-card[^"]*is-input/);
  assert.match(inputHtml, /t3-status-pill is-input[^>]*>.*待回答/);

  // 4. Unread failed card -> red pill + is-failed; read or auto-resume-armed failed card -> calm is-read-idle
  const failHtml = ctx.renderCodexCardHtml({ id: 's-fail', status: 'failed', unread: true, title: '失败任务' });
  assert.match(failHtml, /t3-thread-card[^"]*is-failed/);
  assert.match(failHtml, /t3-status-pill is-failed[^>]*>.*失败/);

  const readFailHtml = ctx.renderCodexCardHtml({ id: 's-fail-read', status: 'failed', unread: false, title: '已读失败任务' });
  assert.match(readFailHtml, /t3-thread-card[^"]*is-read-idle/);
  assert.doesNotMatch(readFailHtml, /is-failed/);
  assert.doesNotMatch(readFailHtml, /t3-status-pill/);
  assert.match(readFailHtml, /<time class="t3-card-time">12 分钟前<\/time>/);

  const armedFailHtml = ctx.renderCodexCardHtml({ id: 's-fail-armed', status: 'failed', unread: true, limitRecovery: { autoResume: true, status: 'armed' }, title: '已预约自动继续' });
  assert.match(armedFailHtml, /t3-thread-card[^"]*is-read-idle/);
  assert.doesNotMatch(armedFailHtml, /is-failed/);
  assert.doesNotMatch(armedFailHtml, /t3-status-pill/);

  // 5. Read idle card -> quiet is-read-idle + plain timestamp, no status pill
  const readHtml = ctx.renderCodexCardHtml({ id: 's-read', status: 'done', unread: false, title: '已读任务' });
  assert.match(readHtml, /t3-thread-card[^"]*is-read-idle/);
  assert.match(readHtml, /<time class="t3-card-time">12 分钟前<\/time>/);
  assert.doesNotMatch(readHtml, /t3-status-pill/);

  // 6. CSS hierarchy rules
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const sel of [
    '.t3-thread-card.is-unread-done',
    '.t3-thread-card.is-read-idle',
    '.t3-status-pill.is-done',
    '.t3-card-wrap:hover .t3-status-pill'
  ]) {
    assert.ok(cssSrc.includes(sel), `Missing ${sel} in styles.css`);
  }
});

test('Round 33: 30-min usage_buckets exactness, non-blocking WAL query, and direct new-thread in current project', async () => {
  const vm = (await import('node:vm')).default;
  const os = await import('node:os');
  const path = await import('node:path');
  const { HistoricalUsage } = await import('../src/historical-usage.mjs');

  // 1. Rollup bucket totals match exact usage_calls across aligned 30m & unaligned ms queries
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-r33-usage-'));
  const sessDir = path.join(tmpDir, 'sessions');
  const archDir = path.join(tmpDir, 'archived');
  fs.mkdirSync(sessDir);
  fs.mkdirSync(archDir);
  const rec = (type, payload, ms) => JSON.stringify({ timestamp: new Date(ms).toISOString(), type, payload }) + '\n';
  const base = Date.parse('2026-12-29T00:00:00.000Z'); // aligned to 30m
  const f1 = path.join(sessDir, 'a.jsonl');
  fs.writeFileSync(
    f1,
    rec('turn_context', { model: 'gpt-6.3-astra', turn_id: 't1' }, base) +
    rec('event_msg', { type: 'token_count', info: { last_token_usage: { total_tokens: 1000, output_tokens: 200, cached_input_tokens: 300, reasoning_output_tokens: 50 }, total_token_usage: { total_tokens: 1000 } } }, base + 1000) +
    rec('event_msg', { type: 'token_count', info: { last_token_usage: { total_tokens: 500, output_tokens: 100, cached_input_tokens: 100, reasoning_output_tokens: 20 }, total_token_usage: { total_tokens: 1500 } } }, base + 3000) +
    rec('event_msg', { type: 'token_count', info: { last_token_usage: { total_tokens: 700, output_tokens: 140, cached_input_tokens: 200, reasoning_output_tokens: 10 }, total_token_usage: { total_tokens: 2200 } } }, base + 1_800_000 + 5000),
    'utf8'
  );
  const reader = new HistoricalUsage({ roots: [sessDir, archDir], cacheFile: path.join(tmpDir, 'usage.sqlite') });
  try {
    const all = await reader.read();
    assert.equal(all.totalTokens, 2200);
    assert.equal(all.calls, 3);
    assert.equal(all.models[0].averageTokensPerSecond, 240_000 / 1_804_000); // (100+140) output / (2s+1802s)

    // 30-min aligned bucket query
    const b1 = await reader.query({ from: base, to: base + 1_800_000 });
    assert.equal(b1.totalTokens, 1500);
    assert.equal(b1.calls, 2);
    assert.equal(b1.firstAt, base + 1000);
    assert.equal(b1.lastAt, base + 3000);
    assert.equal(b1.models[0].averageTokensPerSecond, 50);

    // Unaligned millisecond fallback query
    const u1 = await reader.query({ from: base + 2000, to: base + 1_800_000 });
    assert.equal(u1.totalTokens, 500);
    assert.equal(u1.calls, 1);

    // Concurrent query while scan is triggered must resolve immediately with indexed data
    const [qRes, sRes] = await Promise.all([
      reader.query({ from: base, to: base + 3_600_000 }),
      reader.read()
    ]);
    assert.equal(qRes.totalTokens, 2200);
    assert.equal(sRes.totalTokens, 2200);
  } finally {
    await reader.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 2. openNewThreadFlow directly drafts in current project unless Shift+click or no project
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const start = appSrc.indexOf('function openNewThreadFlow(');
  const end = appSrc.indexOf("$('newTaskBtn').onclick");
  assert.ok(start > 0 && end > start);
  const calls = [];
  const ctx = vm.createContext({
    state: { codexProjectFilter: '', activeProjectId: 'p-sample', draftNewThread: null },
    closeMobileNavigation: () => {},
    closeComposerPopovers: () => {},
    activeSession: () => ({ id: 's1', projectId: 'p-sample' }),
    sessionProjectId: s => s?.projectId || '',
    newThreadPaletteProjects: () => [{ id: 'p-sample', name: 'SampleApp' }],
    enterDraftNewThread: pid => calls.push(['draft', pid]),
    showComposeNotice: msg => calls.push(['err', msg]),
    requestCatalog: () => {},
    newTaskDeviceId: () => 'local',
    codexNewThreadPalette: { open: () => calls.push(['palette']) },
    openModal: () => calls.push(['modal'])
  });
  vm.runInContext(appSrc.slice(start, end), ctx);

  ctx.openNewThreadFlow({ shiftKey: false });
  assert.deepEqual(calls, [['draft', 'p-sample']]);

  calls.length = 0;
  ctx.openNewThreadFlow({ shiftKey: true });
  assert.deepEqual(calls, [['palette']]);

  calls.length = 0;
  ctx.state.draftNewThread = { projectId: 'p-sample' };
  ctx.openNewThreadFlow({ shiftKey: false });
  assert.deepEqual(calls, [['palette']]);
});

test('Round 34 T3-style token usage dashboard geometry, renderer, and markup', async () => {
  const {
    formatCompactTokenCount,
    formatUsageModelLabel,
    buildUsageChartGeometry,
    renderT3HistoryUsageHtml,
  } = await import('../public/codex-usage-view.js');

  assert.equal(formatCompactTokenCount(0), '0');
  assert.equal(formatCompactTokenCount(950), '950');
  assert.equal(formatCompactTokenCount(12_400), '12.4K');
  assert.equal(formatCompactTokenCount(369_000_000), '369M');
  assert.equal(formatCompactTokenCount(33_000_000_000), '33.0B');
  assert.equal(formatUsageModelLabel('gpt-6.1-sol'), 'GPT-6.1 Sol');
  assert.equal(formatUsageModelLabel('gpt-6-astra'), 'GPT-6 Astra');
  assert.equal(formatUsageModelLabel('gpt-6.3-astra'), 'GPT-6.3 Astra');
  assert.equal(formatUsageModelLabel('codex-auto-review'), 'Codex Auto Review');

  const emptyGeo = buildUsageChartGeometry([]);
  assert.equal(emptyGeo.linePath, '');
  assert.equal(emptyGeo.max, 0);

  const singleGeo = buildUsageChartGeometry([{ at: 1000, totalTokens: 5000 }]);
  assert.match(singleGeo.linePath, /^M0,/);
  assert.equal(singleGeo.coords.length, 1);

  const flatGeo = buildUsageChartGeometry([
    { at: 1, totalTokens: 0 },
    { at: 2, totalTokens: 0 },
  ]);
  assert.equal(flatGeo.max, 0);
  assert.doesNotMatch(flatGeo.linePath, /NaN/);

  const multiGeo = buildUsageChartGeometry([
    { at: 1000, totalTokens: 100 },
    { at: 2000, totalTokens: 800 },
    { at: 3000, totalTokens: 0 },
    { at: 4000, totalTokens: 450 },
  ]);
  assert.match(multiGeo.linePath, /^M0\.00,/);
  assert.match(multiGeo.areaPath, /Z$/);
  assert.doesNotMatch(multiGeo.linePath, /NaN|Infinity/);
  assert.ok(multiGeo.max >= 800);

  const sampleHistory = {
    status: 'ready',
    totalTokens: 2_500_000,
    calls: 120,
    models: [
      { model: 'gpt-6.3-astra', totalTokens: 2_000_000, inputTokens: 1_900_000, cachedInputTokens: 1_710_000, outputTokens: 100_000, reasoningTokens: 25_000, calls: 100, averageTokensPerSecond: 42.5 },
      { model: 'gpt-6.1-sol', totalTokens: 500_000, inputTokens: 480_000, cachedInputTokens: 400_000, outputTokens: 20_000, reasoningTokens: 5_000, calls: 20, averageTokensPerSecond: 31.2 },
    ],
    series: {
      resolution: 'day',
      tzOffsetMinutes: -480,
      points: [
        { at: Date.parse('2026-10-14T16:00:00Z'), totalTokens: 1_500_000, inputTokens: 1_420_000, cachedInputTokens: 1_260_000, outputTokens: 80_000, reasoningTokens: 20_000, calls: 75 },
        { at: Date.parse('2026-10-15T16:00:00Z'), totalTokens: 1_000_000, inputTokens: 960_000, cachedInputTokens: 850_000, outputTokens: 40_000, reasoningTokens: 10_000, calls: 45 },
      ],
    },
  };

  const modelHtml = renderT3HistoryUsageHtml(sampleHistory, { deviceName: 'PC', periodLabel: '7 天', timeZone: 'Asia/Shanghai', breakdownTab: 'model' });
  assert.match(modelHtml, /2\.5M/);
  assert.match(modelHtml, /2,500,000 <small>token<\/small>/);
  assert.match(modelHtml, /每日处理 Token/);
  assert.match(modelHtml, /t3u-area-path/);
  assert.match(modelHtml, /缓存命中率/);
  assert.match(modelHtml, /按类型分布/);
  assert.match(modelHtml, /GPT-6\.3 Astra/);
  assert.match(modelHtml, /其中缓存 1,710,000/);

  const timeHtml = renderT3HistoryUsageHtml(sampleHistory, { deviceName: 'PC', periodLabel: '7 天', timeZone: 'Asia/Shanghai', breakdownTab: 'time' });
  assert.match(timeHtml, /2026-10-16/);
  assert.match(timeHtml, /2026-10-15/);
  assert.match(timeHtml, /role="tab" aria-selected="true" data-usage-breakdown="time"/);

  const htmlSrc = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const marker of ['data-usage-preset="today"', 'data-usage-preset="week"', 'data-usage-preset="month"', 'data-usage-preset="all"', 'data-usage-preset="custom"', 'id="historySwitchToQuotaBtn"', 'id="historyUsageDeviceName"', 'id="historyUsagePeriodSpan"']) {
    assert.ok(htmlSrc.includes(marker), `Missing ${marker} in index.html`);
  }
  assert.match(cssSrc, /Round 34: T3-Style Token Usage Dashboard/);
});

test('Round 35 mobile touch cards separate top-right status pills from bottom-right actions', () => {
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  const idx = cssSrc.indexOf('Round 35: Mobile Touch Card Action & Status Separation');
  assert.ok(idx !== -1, 'Missing Round 35 CSS block');
  const block = cssSrc.slice(idx);
  assert.match(block, /@media\s*\(hover:\s*none\),\s*\(pointer:\s*coarse\)/);
  assert.match(block, /\.t3-card-wrap\s+\.t3-card-actions\s*\{[^}]*top:\s*auto;[^}]*bottom:\s*6px;/s);
  assert.match(block, /\.t3-card-wrap\s+\.t3-card-foot\s*\{[^}]*padding-right:\s*84px;/s);
  assert.match(block, /\.t3-card-wrap\.is-working-wrap\s+\.t3-card-foot[\s\S]*?padding-right:\s*30px;/);
  assert.match(block, /\.t3-card-wrap:hover\s+\.t3-status-pill[\s\S]*?opacity:\s*1;/);
  assert.match(block, /\.settled-row-wrap\s+\.settled-row-btn\s*\{[^}]*padding-right:\s*76px;/s);
});

test('Round 36 multi-device unified sidebar helpers, device pills, and hybrid enroll command', async () => {
  const {
    resolveDeviceFilter,
    buildDeviceTabsHtml,
    formatRemoteDeviceBadgeHtml,
    buildHybridEnrollCommand,
  } = await import('../public/codex-multi-device.js');

  const single = [{ id: 'local', name: '主机电脑', kind: 'local', online: true }];
  assert.equal(resolveDeviceFilter(single, 'all'), 'local');
  assert.equal(buildDeviceTabsHtml(single, [], 'all'), '');
  assert.equal(formatRemoteDeviceBadgeHtml({ deviceId: 'local' }, single), '');

  const dual = [
    { id: 'local', name: '主机电脑', kind: 'local', online: true },
    { id: 'pc-lap', name: '笔记本', kind: 'remote', online: true, executionRelay: true },
  ];
  const sessions = [
    { id: 's1', deviceId: 'local', status: 'running' },
    { id: 's2', deviceId: 'pc-lap', status: 'completed', unread: true },
  ];
  assert.equal(resolveDeviceFilter(dual, 'all'), 'all');
  assert.equal(resolveDeviceFilter(dual, 'pc-lap'), 'pc-lap');
  assert.equal(resolveDeviceFilter(dual, 'gone'), 'all');

  const tabsHtml = buildDeviceTabsHtml(dual, sessions, 'all', { directReadyIds: new Set(['pc-lap']) });
  assert.match(tabsHtml, /data-device-filter="all"/);
  assert.match(tabsHtml, /data-device-filter="local"/);
  assert.match(tabsHtml, /data-device-filter="pc-lap"/);
  assert.match(tabsHtml, /笔记本 · 直连/);
  assert.match(tabsHtml, /dev-tab-badge is-pending/);

  assert.equal(formatRemoteDeviceBadgeHtml({ deviceId: 'local' }, dual), '');
  const badgeHtml = formatRemoteDeviceBadgeHtml({ deviceId: 'pc-lap' }, dual);
  assert.match(badgeHtml, /t3-device-pill/);
  assert.match(badgeHtml, /笔记本/);

  const cmd = buildHybridEnrollCommand({
    urls: ['http://100.64.0.2:4317/', 'http://192.168.1.10:4317'],
    code: '12345678',
    name: '笔记本',
  });
  assert.equal(
    cmd,
    'node src/hub-link.mjs enroll --server "http://100.64.0.2:4317" --server "http://192.168.1.10:4317" --code 12345678 --name "笔记本"'
  );

  const htmlSrc = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const id of ['codexDeviceTabs', 'openConnectorsMenuBtn', 'connectorHybridCmd', 'copyConnectorCmdBtn', 'connectorOpenEntriesBtn']) {
    assert.ok(htmlSrc.includes(`id="${id}"`), `Missing #${id} in index.html`);
  }
  assert.match(cssSrc, /Round 36: Hybrid Multi-PC Unified Sidebar & Device Pills/);
});

test('Round 37 floating composer dock keeps message viewport stable and locks parent during autoResizePrompt', async () => {
  const vm = (await import('node:vm')).default;
  const htmlSrc = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  const dockStart = htmlSrc.indexOf('id="codexComposerDock"');
  const dropIdx = htmlSrc.indexOf('id="codexDropOverlay"');
  assert.ok(dockStart !== -1 && dropIdx > dockStart, 'Missing #codexComposerDock before #codexDropOverlay');
  const dockSlice = htmlSrc.slice(dockStart, dropIdx);
  for (const id of ['approvalSlot', 'queuedInputs', 'goalStrip', 'codexLimitBanner', 'composer']) {
    assert.ok(dockSlice.includes(`id="${id}"`), `Expected #${id} inside #codexComposerDock`);
  }
  assert.match(cssSrc, /\.codex-composer-dock\s*\{[^}]*position:\s*absolute;[^}]*bottom:\s*0;[^}]*z-index:\s*6;[^}]*pointer-events:\s*none;/s);
  assert.match(cssSrc, /\.conversation\s+\.messages\s*\{[^}]*--composer-dock-height/s);

  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const fnStart = appSrc.indexOf('let appliedComposerDockHeight=');
  const fnEnd = appSrc.indexOf('function sessionHasUnsentDraft(');
  assert.ok(fnStart !== -1 && fnEnd > fnStart);
  const observedMinHeights = [];
  const parentStyle = {
    _minHeight: '',
    set minHeight(v) { this._minHeight = v; observedMinHeights.push(v); },
    get minHeight() { return this._minHeight; },
  };
  const cssVars = new Map();
  const promptEl = {
    value: '语音输入第一行\n第二行\n第三行',
    offsetHeight: 96,
    scrollTop: 18,
    parentElement: { style: parentStyle },
    style: { _height: '96px', set height(v) { this._height = v; }, get height() { return this._height; } },
    get scrollHeight() { return this.style._height === '0px' ? 128 : 96; },
  };
  const dockEl = { offsetHeight: 190 };
  const messagesEl = { style: { setProperty(k, v) { cssVars.set(k, v); } } };
  const ctx = vm.createContext({
    promptInputFocused: true,
    isMobileLayout: () => false,
    document: { documentElement: { classList: { contains: () => false } } },
    $: id => (id === 'promptInput' ? promptEl : id === 'codexComposerDock' ? dockEl : id === 'messages' ? messagesEl : null),
  });
  vm.runInContext(appSrc.slice(fnStart, fnEnd), ctx);

  ctx.autoResizePrompt();
  assert.equal(promptEl.style.height, '128px');
  assert.equal(promptEl.scrollTop, 18);
  assert.deepEqual(observedMinHeights, ['96px', '']);
  assert.equal(cssVars.get('--composer-dock-height'), '190px');

  // Monotonic height hold while focused (interim voice shrinkage does not shrink padding-bottom)
  dockEl.offsetHeight = 140;
  ctx.syncComposerDockHeight({ allowShrink: false });
  assert.equal(cssVars.get('--composer-dock-height'), '190px');

  // Settles cleanly once allowed to shrink (on blur / clear)
  ctx.syncComposerDockHeight({ allowShrink: true });
  assert.equal(cssVars.get('--composer-dock-height'), '140px');
});

test('Round 38: native visualize markers render inline sandboxed dark cards, support wide mode, bypass cache, and guard no-session/cached states', async () => {
  const vm = (await import('node:vm')).default;
  const { htmlLinkMatches, isLocalDocument, isLocalHtml, htmlPreviewUrl } = await import('../public/html-links.js');
  const { renderVisualizeCardHtml, mountVisualizeHost } = await import('../public/codex-visualize.js');
  const { TextRenderCache } = await import('../public/render-cache.js');
  const { mediaKind } = await import('../public/media-types.js');
  const { Drafts, LiveConnection } = await import('../public/reliability.js');
  const { ProjectOrder } = await import('../public/project-order.js');
  const { ProjectManagement } = await import('../public/project-management.js');
  const { ProjectSorter } = await import('../public/project-sort.js');
  const { TimelineViewport } = await import('../public/timeline-scroll.js');
  const { ImageUploads } = await import('../public/uploads.js');
  const { LocalImages } = await import('../public/local-images.js');
  const { TokenRateTracker } = await import('../public/usage.js');
  const { TaskNotices } = await import('../public/session-attention.js');
  const { MediaCards } = await import('../public/media-cards.js');
  const { DirectConnections } = await import('../public/direct-connection.js');
  const { HistoryPreloader } = await import('../public/history-preload.js');
  const { ResumeCache } = await import('../public/resume-cache.js');
  const { buildEffortFxHtml, codexPermIconSvg } = await import('../public/effort-fx.js');
  const { usagePeriod, usageRangeKey } = await import('../public/usage-range.js');
  const { normalizeQuestions } = await import('../public/questions.js');
  const timelineMod = await import('../public/t3-timeline.js');
  const sidebarUxMod = await import('../public/codex-sidebar-ux.js');
  const chimeMod = await import('../public/codex-chime.js');
  const inputReadingMod = await import('../public/codex-input-reading.js');
  const snoozeMod = await import('../public/codex-snooze.js');
  const quickSwitcherMod = await import('../public/codex-quick-switcher.js');
  const usageViewMod = await import('../public/codex-usage-view.js');
  const multiDevMod = await import('../public/codex-multi-device.js');

  const ref = 'C:/Users/demo/.codex/visualizations/2026/12/20/abc/demo-chart.html';
  const marker = 'visualize' + JSON.stringify({ path: ref, title: '示例图表', mode: 'wide' }) + '';

  const matches = htmlLinkMatches(marker);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].visualize, true);
  assert.equal(matches[0].title, '示例图表');
  assert.equal(matches[0].mode, 'wide');
  assert.equal(matches[0].ref, ref);

  const embedUrl = htmlPreviewUrl('s1', ref, { visualize: true, embed: true, theme: 'dark', vizId: 'v1', title: '示例图表' });
  assert.match(embedUrl, /demo-chart\.html\?visualize=1&embed=1&theme=dark&vizId=v1/);

  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8').replace(/^import[^\n]+\n/gm, '').split("$('newTaskBtn').onclick")[0];
  const ctx = vm.createContext({
    localStorage: { getItem: () => null },
    console, normalizeQuestions, htmlLinkMatches, isLocalDocument, isLocalHtml, htmlPreviewUrl,
    mediaKind, TextRenderCache, Drafts, LiveConnection, ProjectOrder, ProjectManagement, ProjectSorter,
    TimelineViewport, ImageUploads, LocalImages, TokenRateTracker, TaskNotices, MediaCards, DirectConnections,
    HistoryPreloader, ResumeCache, buildEffortFxHtml, codexPermIconSvg, usagePeriod, usageRangeKey,
    renderVisualizeCardHtml, mountVisualizeHost,
    ...timelineMod, ...sidebarUxMod, ...chimeMod, ...inputReadingMod, ...snoozeMod, ...quickSwitcherMod, ...usageViewMod, ...multiDevMod
  });
  vm.runInContext(appSrc, ctx);

  // No active session: never emits an iframe.
  const noSessionHtml = ctx.renderMarkdown(`说明\n\n${marker}`);
  assert.doesNotMatch(noSessionHtml, /<iframe/);

  // Active session: emits inline sandboxed figure + iframe with wide mode and cache bypass on switch.
  vm.runInContext("state.sessions=[{id:'viz-s1',cachedPreview:false},{id:'viz-s2',cachedPreview:true}];state.activeSessionId='viz-s1';", ctx);
  const s1Html = ctx.renderMarkdown(`前文\n\n${marker}\n\n后文`);
  assert.match(s1Html, /<figure class="codex-viz-card is-wide"/);
  assert.match(s1Html, /<iframe class="codex-viz-frame"[^>]*sandbox="allow-scripts"[^>]*referrerpolicy="no-referrer"/);
  assert.match(s1Html, /\/api\/sessions\/viz-s1\/preview\/[^"]+\?visualize=1&amp;embed=1&amp;theme=dark/);
  assert.match(s1Html, /data-viz-action="toggle-wide"[^>]*aria-pressed="true"/);
  assert.match(s1Html, /<p>前文<\/p>/);
  assert.match(s1Html, /<p>后文<\/p>/);

  // Switching to a cached session bypasses markdownCache and emits placeholder with no iframe.
  vm.runInContext("state.activeSessionId='viz-s2';", ctx);
  const s2Html = ctx.renderMarkdown(`前文\n\n${marker}\n\n后文`);
  assert.match(s2Html, /is-placeholder/);
  assert.doesNotMatch(s2Html, /<iframe/);
  assert.match(s2Html, /连接电脑后自动加载交互视图/);

  // dom-sync preserves live resized iframe style/scrolling/src(ignoring _r) and card class state.
  const domSyncSrc = fs.readFileSync(new URL('../public/dom-sync.js', import.meta.url), 'utf8');
  assert.match(domSyncSrc, /isVizFrame/);
  assert.match(domSyncSrc, /isVizCard/);
  assert.match(domSyncSrc, /stripReloadToken/);
});

test('Round 39: unified Codex + T3 single UI removes native iframe shell and keeps port-jump links', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const modeJs = fs.readFileSync(new URL('../public/chatgpt-mode.js', import.meta.url), 'utf8');
  const appJs = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

  assert.doesNotMatch(html, /id="t3NativeShell"|id="t3NativeFrame"/);
  assert.match(html, /id="t3FullUiLink"[^>]*href="http:\/\/127\.0\.0\.1:4327\/"/);
  assert.match(html, /id="t3ConvFullLink"[^>]*href="http:\/\/127\.0\.0\.1:4327\/"/);

  assert.match(modeJs, /t3View\.classList\.toggle\('hidden',\s*next !== 't3'\)/);
  assert.doesNotMatch(modeJs, /t3NativeShell|t3NativeFrame/);

  assert.match(appJs, /t3Mode\.setActive\(true\)/);
  assert.doesNotMatch(appJs, /t3NativeShell|t3NativeFrame|t3NativeBar|t3NativeReloadBtn|t3NativeUsageBtn|t3NativeQuotaSummary/);
  assert.match(appJs, /openThreadInMain\?\.\(result\.threadId,/);
  assert.match(appJs, /\$\('app'\)\?\.classList\.contains\('t3-mode'\)/);

  assert.doesNotMatch(css, /\.app\.t3-mode\s*>\s*\.sidebar/);
  assert.match(css, /Round 39: Unified Codex \+ T3 Single-UI Parity/);
  assert.match(css, /\.t3-search-row \.search-box input/);
  assert.match(css, /#t3SendBtn:not\(:disabled\)/);
  assert.match(css, /\.main\.t3-active #handoffToT3Btn/);
});

test('Round 40: T3 unified UI uses syncHtml, rAF coalescing, caches, hidden popover guards, and SSE dedup params', () => {
  const t3ModeSrc = fs.readFileSync(new URL('../public/t3-mode.js', import.meta.url), 'utf8');
  const sidechatSrc = fs.readFileSync(new URL('../public/t3-sidechat.js', import.meta.url), 'utf8');
  const serverSrc = fs.readFileSync(new URL('../src/server.mjs', import.meta.url), 'utf8');

  assert.match(t3ModeSrc, /import\s*\{\s*syncHtml\s*\}\s*from\s*'\.\/dom-sync\.js'/);
  assert.match(t3ModeSrc, /t3MarkdownCache/);
  assert.match(t3ModeSrc, /projectionCache/);
  assert.match(t3ModeSrc, /scheduleRenderSidebar/);
  assert.match(t3ModeSrc, /scheduleRenderTimeline/);
  assert.match(t3ModeSrc, /scheduleLoadRelations/);
  assert.match(t3ModeSrc, /data-node-key="t3-card:/);
  assert.match(t3ModeSrc, /data-node-key="t3-settled:/);
  assert.match(t3ModeSrc, /data-node-key="t3-turn:/);
  assert.match(t3ModeSrc, /syncHtml\(list,/);
  assert.match(t3ModeSrc, /syncHtml\(container,/);
  assert.match(t3ModeSrc, /!modelPop\.classList\.contains\('hidden'\)\)\s*renderModelPopover\(\)/);
  assert.match(t3ModeSrc, /!modePop\.classList\.contains\('hidden'\)\)\s*renderModePopover\(\)/);
  assert.match(t3ModeSrc, /params\.set\('skipShell',\s*'1'\)/);
  assert.match(t3ModeSrc, /params\.set\('skipProjection',\s*'1'\)/);
  assert.match(t3ModeSrc, /params\.set\('projSig'/);
  assert.match(t3ModeSrc, /hadDisconnect/);
  assert.match(t3ModeSrc, /syncOnly/);
  assert.match(t3ModeSrc, /正在加载对话…/);
  assert.match(t3ModeSrc, /queueMicrotask\(\(\) => \{\s*if \(!state\.active && !state\.bootstrapped\) void probeStatus\(\);/);

  assert.match(sidechatSrc, /skipShell:\s*'1'/);
  assert.match(sidechatSrc, /skipProjection/);
  assert.match(sidechatSrc, /projSig/);

  assert.match(serverSrc, /t3Bridge\.bootstrap\(\{\s*force\s*\}\)/);
  assert.match(serverSrc, /url\.searchParams\.get\('skipShell'\) === '1'/);
  assert.match(serverSrc, /url\.searchParams\.get\('shellSeq'\)/);
  assert.match(serverSrc, /url\.searchParams\.get\('skipProjection'\) === '1'/);
  assert.match(serverSrc, /url\.searchParams\.get\('projSig'\)/);
});

test('Round 41: handoff-t3 defaults to draft-first switch without auto-sending, with optional sendImmediately toggle', async () => {
  const { createCodexT3Handoff } = await import('../public/codex-t3-handoff.js');
  const makeEl = (tag = 'div') => {
    const classes = new Set(['hidden']);
    const listeners = new Map();
    return {
      tagName: tag.toUpperCase(),
      value: '',
      checked: false,
      disabled: false,
      textContent: '',
      innerHTML: '',
      classList: {
        add: (...names) => names.forEach(n => classes.add(n)),
        remove: (...names) => names.forEach(n => classes.delete(n)),
        contains: n => classes.has(n)
      },
      addEventListener: (name, fn) => {
        if (!listeners.has(name)) listeners.set(name, []);
        listeners.get(name).push(fn);
      },
      dispatch: name => {
        for (const fn of listeners.get(name) || []) fn({ target: null });
      },
      focus: () => {}
    };
  };

  const modalEl = makeEl('div');
  const titleInput = makeEl('input');
  const projectSelect = makeEl('select');
  const modelSelect = makeEl('select');
  const scopeSelect = makeEl('select');
  const noteInput = makeEl('textarea');
  const autoSwitchInput = makeEl('input');
  const sendNowInput = makeEl('input');
  const metaEl = makeEl('p');
  const errorEl = makeEl('p');
  const submitBtn = makeEl('button');
  const cancelBtn = makeEl('button');
  const closeBtn = makeEl('button');

  const apiCalls = [];
  const successes = [];
  const handoff = createCodexT3Handoff({
    modalEl, titleInput, projectSelect, modelSelect, scopeSelect, noteInput,
    autoSwitchInput, sendNowInput, metaEl, errorEl, submitBtn, cancelBtn, closeBtn,
    api: async (url, opts) => {
      apiCalls.push({ url, body: opts?.body ? JSON.parse(opts.body) : null });
      if (url === '/api/t3/bootstrap') {
        return {
          available: true,
          projects: [{ id: 'p-1', title: 'CodexRemote', workspaceRoot: 'C:/Projects/CodexRemote' }],
          catalog: { providers: [{ instanceId: 'antigravity', label: 'Antigravity', enabled: true, models: [{ id: 'gemini-4-neon', label: 'Gemini Neon' }] }] }
        };
      }
      return {
        ok: true,
        sent: Boolean(JSON.parse(opts.body).sendImmediately),
        prompt: '[来自 Codex 对话的单向交接]\n请继续',
        threadId: 'th-handoff-1'
      };
    },
    onSuccess: (result, meta) => successes.push({ result, meta })
  });

  // Default flow: sendNowInput unchecked, draft-first handoff.
  await handoff.open({ id: 'sess-1', title: 'Demo', projectName: 'CodexRemote', cwd: 'C:/Projects/CodexRemote' });
  assert.equal(sendNowInput.checked, false);
  assert.equal(submitBtn.textContent, '转到 T3（待发送）');
  submitBtn.dispatch('click');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(apiCalls.at(-1).url, '/api/sessions/sess-1/handoff-t3');
  assert.equal(apiCalls.at(-1).body.sendImmediately, false);
  assert.equal(successes[0].meta.autoSwitch, true);
  assert.equal(successes[0].meta.sendImmediately, false);
  assert.equal(successes[0].result.prompt, '[来自 Codex 对话的单向交接]\n请继续');

  // Optional immediate-send flow.
  await handoff.open({ id: 'sess-1', title: 'Demo', projectName: 'CodexRemote', cwd: 'C:/Projects/CodexRemote' });
  sendNowInput.checked = true;
  sendNowInput.dispatch('change');
  assert.equal(submitBtn.textContent, '创建并立即交给 T3');
  submitBtn.dispatch('click');
  await new Promise(r => setTimeout(r, 20));
  assert.equal(apiCalls.at(-1).body.sendImmediately, true);
  assert.equal(successes[1].meta.sendImmediately, true);

  const serverSrc = fs.readFileSync(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(serverSrc, /const sendImmediately = Boolean\(body\.sendImmediately\);/);
  assert.match(serverSrc, /text:\s*sendImmediately \? handoff\.prompt : ''/);
  assert.match(serverSrc, /sent:\s*sendImmediately,/);
  assert.match(serverSrc, /prompt:\s*handoff\.prompt,/);

  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(ids.includes('handoffT3SendNow'));
  assert.match(html, /id="handoffT3SubmitBtn"[^>]*>转到 T3（待发送）<\/button>/);

  const t3ModeSrc = fs.readFileSync(new URL('../public/t3-mode.js', import.meta.url), 'utf8');
  assert.match(t3ModeSrc, /bootstrapSeq:\s*0/);
  assert.match(t3ModeSrc, /已将 Codex 对话移入 T3（待发送）/);
  assert.match(t3ModeSrc, /draftText\s*=\s*undefined/);
  assert.match(t3ModeSrc, /targetThreadId\s*=\s*null/);

  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(appSrc, /sendNowInput:\s*\$\('handoffT3SendNow'\)/);
  assert.match(appSrc, /draftText:\s*result\.sent \? '' : \(result\.prompt \|\| ''\)/);
  assert.match(appSrc, /openThreadInMain:\s*\(\.\.\.args\)\s*=>\s*t3ModeImpl\?\.openThreadInMain\?\.\(\.\.\.args\)/);
});

test('Round 46 filters revoked duplicate devices, sanitizes direct WebRTC peer merges, and clears incompatible project filter', async () => {
  const {
    activeSidebarDevices,
    resolveDeviceFilter,
    buildDeviceTabsHtml,
    formatRemoteDeviceBadgeHtml,
    buildDirectPeerEvent,
  } = await import('../public/codex-multi-device.js');

  const localOnlyWithRevoked = [
    { id: 'local', name: '主机电脑', kind: 'local', online: true, runtime: 'ready' },
    { id: 'pc-revoked', name: 'LAPTOP-DEMO', kind: 'remote', online: false, runtime: 'revoked' },
  ];
  assert.deepEqual(activeSidebarDevices(localOnlyWithRevoked).map((d) => d.id), ['local']);
  assert.equal(resolveDeviceFilter(localOnlyWithRevoked, 'pc-revoked'), 'local');
  assert.equal(buildDeviceTabsHtml(localOnlyWithRevoked, [], 'all'), '');
  assert.equal(formatRemoteDeviceBadgeHtml({ deviceId: 'pc-revoked' }, localOnlyWithRevoked), '');

  const devicesWithRevokedDup = [
    { id: 'local', name: '主机电脑', kind: 'local', online: true, runtime: 'ready' },
    { id: 'pc-revoked', name: 'LAPTOP-DEMO', kind: 'remote', online: false, runtime: 'revoked' },
    { id: 'pc-live', name: 'LAPTOP-DEMO', kind: 'remote', online: true, runtime: 'ready', executionRelay: true },
  ];
  assert.deepEqual(activeSidebarDevices(devicesWithRevokedDup).map((d) => d.id), ['local', 'pc-live']);
  assert.equal(resolveDeviceFilter(devicesWithRevokedDup, 'pc-revoked'), 'all');
  assert.equal(resolveDeviceFilter(devicesWithRevokedDup, 'pc-live'), 'pc-live');
  const tabsHtml = buildDeviceTabsHtml(devicesWithRevokedDup, [
    { id: 's1', deviceId: 'pc-live', status: 'done' },
  ], 'all', { directReadyIds: new Set(['pc-live']) });
  assert.equal((tabsHtml.match(/data-device-filter="/g) || []).length, 3);
  assert.doesNotMatch(tabsHtml, /pc-revoked/);
  assert.match(tabsHtml, /data-device-filter="pc-live"/);
  assert.match(tabsHtml, /LAPTOP-DEMO · 直连/);
  assert.equal(formatRemoteDeviceBadgeHtml({ deviceId: 'pc-revoked' }, devicesWithRevokedDup), '');
  assert.match(formatRemoteDeviceBadgeHtml({ deviceId: 'pc-live' }, devicesWithRevokedDup), /t3-device-pill/);

  const state = {
    devices: devicesWithRevokedDup.map((d) => (d.id === 'pc-live' ? { ...d, name: '笔记本' } : d)),
    sessions: [
      { id: 'local-1', deviceId: 'local', title: 'Local task' },
      { id: 'lap-old', deviceId: 'pc-live', title: 'Old laptop task' },
    ],
    projects: [
      { id: 'proj-local', deviceId: 'local', name: 'LocalProj' },
      { id: 'proj-lap-old', deviceId: 'pc-live', name: 'OldLapProj' },
    ],
    usages: new Map([
      ['local', { deviceId: 'local', remaining: 80 }],
      ['pc-live', { deviceId: 'pc-live', remaining: 50 }],
    ]),
    historicalUsages: new Map([
      ['local', { deviceId: 'local', status: 'ready' }],
    ]),
  };

  // Revoked peer is ignored completely.
  assert.equal(buildDirectPeerEvent(state, 'pc-revoked', 'snapshot', { devices: [], sessions: [] }), null);

  // Remote peer snapshot keeps device order, forces kind: 'remote', and drops foreign stale entries.
  const snapEvt = buildDirectPeerEvent(state, 'pc-live', 'snapshot', {
    devices: [
      { id: 'pc-live', name: 'LAPTOP-DEMO', kind: 'local', online: true, runtime: 'ready' },
      { id: 'pc-stale', name: '笔记本电脑', kind: 'remote', online: false, runtime: 'offline' },
    ],
    sessions: [
      { id: 'lap-new', deviceId: 'pc-live', title: 'New laptop task' },
      { id: 'stale-1', deviceId: 'pc-stale', title: 'Phantom task' },
      { id: 'spoof-local', deviceId: 'local', title: 'Spoofed local task' },
    ],
    projects: [
      { id: 'proj-lap-new', deviceId: 'pc-live', name: 'NewLapProj' },
      { id: 'proj-stale', deviceId: 'pc-stale', name: 'PhantomProj' },
    ],
    usages: [
      { deviceId: 'pc-live', remaining: 60 },
      { deviceId: 'pc-stale', remaining: 10 },
    ],
    historicalUsages: [
      { deviceId: 'pc-live', status: 'ready' },
      { deviceId: 'pc-stale', status: 'ready' },
    ],
  });
  assert.equal(snapEvt.type, 'snapshot');
  assert.deepEqual(snapEvt.devices.map((d) => d.id), ['local', 'pc-revoked', 'pc-live']);
  assert.equal(snapEvt.devices[2].name, '笔记本');
  assert.equal(snapEvt.devices[2].kind, 'remote');
  assert.equal(snapEvt.devices[2].executionRelay, true);
  assert.deepEqual(snapEvt.sessions.map((s) => s.id), ['local-1', 'lap-new']);
  assert.deepEqual(snapEvt.projects.map((p) => p.id), ['proj-local', 'proj-lap-new']);
  assert.deepEqual(snapEvt.usages.map((u) => `${u.deviceId}:${u.remaining}`), ['local:80', 'pc-live:60']);
  assert.deepEqual(snapEvt.historicalUsages.map((u) => u.deviceId), ['local', 'pc-live']);

  // Foreign/spoofed granular events are dropped; matching remote device stays kind: 'remote'.
  assert.equal(buildDirectPeerEvent(state, 'pc-live', 'device', { id: 'pc-stale', kind: 'remote' }), null);
  assert.equal(buildDirectPeerEvent(state, 'pc-live', 'device', { id: 'pc-live', kind: 'local' }).kind, 'remote');
  assert.equal(buildDirectPeerEvent(state, 'pc-live', 'session', { id: 'x', deviceId: 'pc-stale' }), null);
  assert.equal(buildDirectPeerEvent(state, 'pc-live', 'session', { id: 'y' }).deviceId, 'pc-live');
  assert.equal(buildDirectPeerEvent(state, 'pc-live', 'session_removed', { id: 'local-1' }), null);
  assert.deepEqual(buildDirectPeerEvent(state, 'pc-live', 'session_removed', { id: 'lap-old' }), { type: 'session_removed', id: 'lap-old' });

  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(appSrc, /buildDirectPeerEvent\(state,id,type,data\)/);
  assert.match(appSrc, /!projectList\(next\)\.some\(p=>p\.id===state\.codexProjectFilter\)/);
  assert.match(appSrc, /const showRemoteCardBadge=/);
  assert.match(appSrc, /showRemoteCardBadge && typeof formatRemoteDeviceBadgeHtml==='function'/);
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  assert.match(cssSrc, /\.codex-dev-tab:not\(\[data-device-filter="all"\]\)\s*\{[^}]*flex:\s*1 1 0;/s);
  assert.match(cssSrc, /\.dev-tab-name\s*\{[^}]*min-width:\s*0;/s);
  assert.match(cssSrc, /\.t3-card-proj\s*\{[^}]*overflow:\s*hidden;/s);
  assert.match(cssSrc, /\.t3-card-proj\s*>\s*span:not\(\.proj-badge\):not\(\.t3-device-pill\)/);
  assert.match(cssSrc, /\.t3-device-pill\s*\{[^}]*max-width:\s*78px;/s);
  assert.match(cssSrc, /\.t3-device-pill\s*>\s*span\s*\{[^}]*text-overflow:\s*ellipsis;/s);
});

test('Round 47 composer stop and send buttons occupy a single mutually exclusive slot', async () => {
  const vm = (await import('node:vm')).default;
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const t3Src = fs.readFileSync(new URL('../public/t3-mode.js', import.meta.url), 'utf8');

  assert.match(cssSrc, /\.composer-stop-btn\.hidden-for-send\s*\{\s*display:\s*none\s*!important;\s*\}/s);
  assert.match(cssSrc, /\.send-btn\.hidden-for-stop\s*\{\s*display:\s*none\s*!important;\s*\}/s);
  assert.doesNotMatch(cssSrc, /\.composer-stop-btn\.is-secondary/);

  assert.match(appSrc, /stopBtn\?\.classList\?\.toggle\?\.\('hidden-for-send',\s*canInterrupt && hasInput\)/);
  assert.doesNotMatch(appSrc, /stopBtn\?\.classList\?\.toggle\?\.\('is-secondary'/);
  assert.match(t3Src, /stopBtn\.classList\.toggle\('hidden-for-send',\s*running && hasContent\)/);
  assert.doesNotMatch(t3Src, /stopBtn\.classList\.toggle\('is-secondary'/);

  // Execute syncCodexStopSendVisibility directly in a minimal VM.
  const fnMatch = appSrc.match(/function syncCodexStopSendVisibility\(\)\s*\{[\s\S]*?\n\}/);
  assert.ok(fnMatch, 'syncCodexStopSendVisibility function not found');
  const makeClassList = () => {
    const set = new Set();
    return {
      toggle(cls, force) {
        if (force === undefined) set.has(cls) ? set.delete(cls) : set.add(cls);
        else if (force) set.add(cls);
        else set.delete(cls);
      },
      contains(cls) { return set.has(cls); },
    };
  };
  const stopBtn = { disabled: false, classList: makeClassList() };
  const sendBtn = { disabled: false, classList: makeClassList() };
  const promptInput = { value: '' };
  const ctx = vm.createContext({
    $: (id) => ({ interruptBtn: stopBtn, sendBtn, promptInput })[id],
    activeSession: () => ({ id: 's1' }),
    composerSessionId: 's1',
    codexCitationsBySession: new Map(),
    state: { attachments: [], pastedTexts: [] },
    imageUploads: { list: () => [] },
  });
  vm.runInContext(fnMatch[0], ctx);

  // Running + empty input -> ONLY Stop visible
  ctx.syncCodexStopSendVisibility();
  assert.equal(sendBtn.classList.contains('hidden-for-stop'), true);
  assert.equal(stopBtn.classList.contains('hidden-for-send'), false);

  // Running + non-empty input -> ONLY Send visible
  promptInput.value = '继续';
  ctx.syncCodexStopSendVisibility();
  assert.equal(sendBtn.classList.contains('hidden-for-stop'), false);
  assert.equal(stopBtn.classList.contains('hidden-for-send'), true);

  // Idle -> Send visible (not hidden-for-stop), Stop disabled
  stopBtn.disabled = true;
  promptInput.value = '';
  ctx.syncCodexStopSendVisibility();
  assert.equal(sendBtn.classList.contains('hidden-for-stop'), false);
  assert.equal(stopBtn.classList.contains('hidden-for-send'), false);
});

test('Round 48: multi-PC status bar, notice deviceId, clear desktop wording, cross-PC search fan-out, and rename UI', async () => {
  const { formatSidebarStatus } = await import('../public/codex-multi-device.js');
  const { TaskNotices } = await import('../public/session-attention.js');

  const dualOnline = [
    { id: 'local', name: '主机电脑', kind: 'local', online: true, runtime: 'ready' },
    { id: 'pc-rev', name: 'OLD', kind: 'remote', online: false, runtime: 'revoked' },
    { id: 'pc-lap', name: '笔记本', kind: 'remote', online: true, runtime: 'ready', executionRelay: true },
  ];
  const stOnline = formatSidebarStatus({ devices: dualOnline, selectedDeviceId: 'pc-lap', directReadyIds: new Set(['pc-lap']) });
  assert.equal(stOnline.text, '2 台电脑在线');
  assert.equal(stOnline.offline, false);
  assert.match(stOnline.title, /主机电脑（本机）/);
  assert.match(stOnline.title, /笔记本（直连）/);

  const dualOneOff = [
    { id: 'local', name: '主机电脑', kind: 'local', online: true, runtime: 'ready' },
    { id: 'pc-lap', name: '笔记本', kind: 'remote', online: false, runtime: 'offline' },
  ];
  assert.equal(formatSidebarStatus({ devices: dualOneOff, selectedDeviceId: 'local' }).text, '1/2 台在线');

  const singleWithRevoked = [
    { id: 'local', name: '主机电脑', kind: 'local', online: true, runtime: 'ready' },
    { id: 'pc-rev', name: 'OLD', kind: 'remote', online: false, runtime: 'revoked' },
  ];
  const stSingle = formatSidebarStatus({ devices: singleWithRevoked, selectedDeviceId: 'local' });
  assert.equal(stSingle.text, '主机电脑 · 已连接');
  assert.equal(stSingle.title, '');

  const tracker = new TaskNotices();
  tracker.observe([{ id: 's1', deviceId: 'pc-lap', status: 'running', activeTurnId: 't1', pendingAttention: [] }], { baseline: true });
  const emitted = tracker.observe([{ id: 's1', deviceId: 'pc-lap', status: 'done', completionToken: 't1', title: 'T', projectName: 'P', pendingAttention: [] }]);
  assert.equal(emitted.length, 1);
  assert.equal(emitted[0].deviceId, 'pc-lap');

  const nativeSrc = fs.readFileSync(new URL('../src/native-desktop-channel.mjs', import.meta.url), 'utf8');
  const runnerSrc = fs.readFileSync(new URL('../src/runner.mjs', import.meta.url), 'utf8');
  const serverSrc = fs.readFileSync(new URL('../src/server.mjs', import.meta.url), 'utf8');
  const connectorsSrc = fs.readFileSync(new URL('../public/connectors.js', import.meta.url), 'utf8');
  const qsSrc = fs.readFileSync(new URL('../public/codex-quick-switcher.js', import.meta.url), 'utf8');
  assert.doesNotMatch(nativeSrc, /Relay 桌面入口/);
  assert.doesNotMatch(runnerSrc, /从桌面任务启动 Relay/);
  assert.doesNotMatch(serverSrc, /需要从原生入口打开/);
  assert.match(serverSrc, /preferences\.deviceNames\[item\.id\]/);
  assert.match(serverSrc, /gateway\.call\(remote\.id,\s*'http',\s*\{\s*request:\s*\{\s*path:\s*'\/api\/search\?'/);
  assert.match(connectorsSrc, /data-rename-connector/);
  assert.match(qsSrc, /renderDeviceBadgeHtml/);
});

test('Round 50: concurrent runner media dispatch, direct localMediaReader streaming, remote cache-control forwarding, and HD lightbox', () => {
  const runnerSrc = fs.readFileSync(new URL('../src/runner.mjs', import.meta.url), 'utf8');
  const serverSrc = fs.readFileSync(new URL('../src/server.mjs', import.meta.url), 'utf8');
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(runnerSrc, /'readMedia','readHtmlPreview'/);
  assert.match(runnerSrc, /new MediaReader\(\{maxConcurrentPreviews:4,cacheDir:/);
  assert.match(serverSrc, /const localMediaReader = new MediaReader\(\{ maxConcurrentPreviews: 4, cacheDir:/);
  assert.match(serverSrc, /'if-none-match':req\.headers\['if-none-match'\]/);
  assert.match(serverSrc, /'cache-control','content-disposition'/);
  assert.match(serverSrc, /localReader:\s*localMediaReader/);
  assert.match(appSrc, /function mediaPreviewVariantUrl\(/);
  assert.match(appSrc, /mediaPreviewVariantUrl\(item\.url,'lg'\)/);
  assert.match(appSrc, /lightboxPreloaded/);
});

test('Round 51: history detail=summary URL param, slim bootstrap/snapshot, privacy mode UI, and SSE privacy_mode listener', () => {
  const indexHtml = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const accessSrc = fs.readFileSync(new URL('../public/access.js', import.meta.url), 'utf8');
  const reliabilitySrc = fs.readFileSync(new URL('../public/reliability.js', import.meta.url), 'utf8');
  const serverSrc = fs.readFileSync(new URL('../src/server.mjs', import.meta.url), 'utf8');

  assert.match(indexHtml, /\/history\?maxTurns=5&sync=1&detail=summary/);
  assert.match(indexHtml, /id="pairingPrivacyMode"/);
  assert.match(indexHtml, /id="pairingDeviceName"/);
  assert.doesNotMatch(indexHtml, /id="pairingComputerName"/);
  assert.match(indexHtml, /id="phoneCodePrivacyMode"/);
  assert.match(indexHtml, /id="privacyWipeBtn"/);
  assert.match(indexHtml, /id="privacyModeBtn"/);
  assert.match(appSrc, /\/history\?maxTurns=\$\{limit\}&sync=1&detail=summary/);
  assert.match(appSrc, /function purgeBrowserLocalData\(/);
  assert.match(appSrc, /function applyPrivacyMode\(/);
  assert.match(appSrc, /function wipeAndLogoutPrivacyMode\(/);
  assert.match(appSrc, /type==='privacy_mode'/);
  assert.match(accessSrc, /phoneCodePrivacyMode/);
  assert.match(accessSrc, /browser-device-privacy/);
  assert.match(accessSrc, /pairingPrivacyMode/);
  assert.match(reliabilitySrc, /'privacy_mode'/);
  assert.match(serverSrc, /function compactBootstrapHistoricalUsage\(/);
  assert.match(serverSrc, /editableMessages:\s*\(!includeEvents && settled\) \? \[\] : editableMessages\(session\)/);
  assert.match(serverSrc, /'\/api\/access\/logout'/);
});

test('Round 52: sidebar clearly separates working vs done/recent and gives active selection exclusive left bar', () => {
  const appSrc = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const t3Src = fs.readFileSync(new URL('../public/t3-mode.js', import.meta.url), 'utf8');
  const cssSrc = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');

  assert.match(appSrc, /class="feed-section-divider"[^>]*sec-active-divider/);
  assert.match(t3Src, /class="feed-section-divider"[^>]*t3-sec-active-divider/);
  assert.match(cssSrc, /\.feed-section-divider\s*\{/);
  assert.match(cssSrc, /\.t3-thread-card\.is-working\.active[\s\S]*?inset 3px 0 0 #ffffff/);
  const unreadDoneBlock = cssSrc.match(/\.t3-thread-card\.is-unread-done\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(unreadDoneBlock, 'Missing .t3-thread-card.is-unread-done block');
  assert.doesNotMatch(unreadDoneBlock, /inset\s+2\.5px/);
});
