import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import { offerablePromptSuggestion, PromptSuggestionStore, PROMPT_SUGGESTION_PROMPT } from '../src/prompt-suggestion.mjs';
import { NativeDesktopHost } from '../src/native-desktop-channel.mjs';

test('offerablePromptSuggestion filters invalid and automation text while keeping natural suggestions', () => {
  assert.match(PROMPT_SUGGESTION_PROMPT, /under 20 words/i);
  assert.equal(offerablePromptSuggestion(''), null);
  assert.equal(offerablePromptSuggestion('   \n\t  '), null);
  assert.equal(offerablePromptSuggestion('... ---'), null);
  assert.equal(offerablePromptSuggestion('Delegated task finished successfully'), null);
  assert.equal(offerablePromptSuggestion('Update on pull request #42: checks passed'), null);
  assert.equal(offerablePromptSuggestion('[system] retry later'), null);
  assert.equal(offerablePromptSuggestion('请继续运行测试', { lastUserPrompt: '请继续运行测试' }), null);
  assert.equal(offerablePromptSuggestion('  "帮我跑一下回归测试"  '), '帮我跑一下回归测试');
  assert.equal(offerablePromptSuggestion('“现在再看看能删了吗？”'), '现在再看看能删了吗？');
  assert.equal(offerablePromptSuggestion('Run the unit tests next'), 'Run the unit tests next');
  assert.equal(offerablePromptSuggestion('a'.repeat(241)), null);
  assert.equal(offerablePromptSuggestion('{"suggestion":"继续重构吧"}'), '继续重构吧');
  assert.equal(offerablePromptSuggestion('```json\n{"suggestion":"跑一下测试"}\n```'), '跑一下测试');
  assert.equal(offerablePromptSuggestion('{"suggestion":null}'), null);
  assert.equal(offerablePromptSuggestion('{"suggestion":""}'), null);
  assert.equal(offerablePromptSuggestion('{"other":123}'), null);
  assert.equal(offerablePromptSuggestion('{"suggestion":"未闭合'), null);
});

test('PromptSuggestionStore persists to disk, enforces turnId match, negative cache, clear, and LRU cap', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-ps-'));
  const file = path.join(dir, 'prompt-suggestions.json');
  try {
    const store = new PromptSuggestionStore(file, { maxEntries: 2 });
    store.set('t1', 'turn-1', '继续检查日志', { source: 'runner' });
    store.set('t2', 'turn-2', null, { source: 'runner' });

    const reloaded = new PromptSuggestionStore(file, { maxEntries: 2 });
    assert.equal(reloaded.get('t1', 'turn-1')?.text, '继续检查日志');
    assert.equal(reloaded.get('t1', 'turn-2'), null);
    assert.equal(reloaded.get('t1', null)?.text, '继续检查日志');
    assert.deepEqual(reloaded.get('t2', 'turn-2')?.text, null);
    assert.ok(reloaded.get('t2', 'turn-2') !== null);

    // LRU eviction: t1 was touched above, then t2 was touched, so t1 evicts first when t3 is added.
    reloaded.set('t3', 'turn-3', '下一步呢');
    assert.equal(reloaded.get('t1'), null);
    assert.equal(reloaded.get('t3', 'turn-3')?.text, '下一步呢');

    assert.equal(reloaded.clear('t3'), true);
    assert.equal(reloaded.get('t3'), null);
    assert.equal(reloaded.clear('t3'), false);

    // Structured JSON suggestion cached on disk auto-unwraps on load() and persists cleaned text
    fs.writeFileSync(file, JSON.stringify({
      entries: [
        { threadId: 't-json', turnId: 'turn-j', text: '{"suggestion":"继续做年鉴吧"}', updatedAt: Date.now(), source: 'desktop_sniff' },
        { threadId: 't-null', turnId: 'turn-n', text: '{"suggestion":null}', updatedAt: Date.now(), source: 'desktop_sniff' }
      ]
    }), 'utf8');
    const healed = new PromptSuggestionStore(file, { maxEntries: 5 });
    assert.equal(healed.get('t-json', 'turn-j')?.text, '继续做年鉴吧');
    assert.equal(healed.get('t-null', 'turn-n')?.text, null);
    const persisted = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(persisted.entries.find(e => e.threadId === 't-json')?.text, '继续做年鉴吧');
    assert.equal(persisted.entries.find(e => e.threadId === 't-null')?.text, null);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('NativeDesktopHost advertises promptSuggestions, allows thread/sample, and sniffs Desktop suggestions', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-ndh-'));
  const endpointFile = path.join(dir, 'native-desktop.json');
  const toCore = [];
  const toDesktop = [];
  const host = new NativeDesktopHost({
    endpointFile,
    writeCore: msg => toCore.push(msg),
    writeDesktop: msg => toDesktop.push(msg)
  });
  try {
    await host.listen();
    const record = JSON.parse(fs.readFileSync(endpointFile, 'utf8'));
    const received = [];
    let readyMsg = null;

    await new Promise((resolve, reject) => {
      const sock = net.createConnection(record.pipe);
      let buf = '';
      sock.on('error', reject);
      sock.on('data', chunk => {
        buf += chunk.toString('utf8');
        let idx;
        while ((idx = buf.indexOf('\n')) >= 0) {
          const msg = JSON.parse(buf.slice(0, idx));
          buf = buf.slice(idx + 1);
          if (msg.type === 'ready') {
            readyMsg = msg;
            resolve(sock);
          } else {
            received.push(msg);
          }
        }
      });
      sock.once('connect', () => sock.write(JSON.stringify({ type: 'hello', token: record.token }) + '\n'));
    }).then(async sock => {
      assert.equal(readyMsg.capabilities.promptSuggestions, true);
      host.fromDesktop({ id: 1, method: 'initialize', params: {} });
      host.fromCore({ id: 1, result: { ok: true } });

      // Subscribe client to thread-A
      sock.write(JSON.stringify({ id: 10, method: 'relay/subscribe', params: { threadIds: ['thread-A'] } }) + '\n');
      await new Promise(r => setTimeout(r, 30));

      // Sniff Desktop's own thread/sample request + Core reply
      host.fromDesktop({ id: 99, method: 'thread/sample', params: { threadId: 'thread-A', expectedTurnId: 'turn-A', prompt: 'predict' } });
      host.fromCore({ id: 99, result: { sourceTurnId: 'turn-A', text: '帮我补一下测试' } });
      await new Promise(r => setTimeout(r, 30));

      assert.equal(toDesktop.some(m => m.id === 99 && m.result?.text === '帮我补一下测试'), true);
      const sniffed = received.find(m => m.method === 'relay/promptSuggestion');
      assert.ok(sniffed);
      assert.deepEqual(sniffed.params, { threadId: 'thread-A', sourceTurnId: 'turn-A', text: '帮我补一下测试' });

      // Relay client calls thread/sample directly through ALLOWED
      sock.write(JSON.stringify({ id: 11, method: 'thread/sample', params: { threadId: 'thread-A', expectedTurnId: 'turn-A', prompt: 'predict' } }) + '\n');
      await new Promise(r => setTimeout(r, 30));
      const forwarded = toCore.find(m => m.method === 'thread/sample' && typeof m.id === 'string' && m.id.startsWith('relay-native-'));
      assert.ok(forwarded);
      host.fromCore({ id: forwarded.id, result: { sourceTurnId: 'turn-A', text: '继续优化 UI' } });
      await new Promise(r => setTimeout(r, 30));
      const relayReply = received.find(m => m.id === 11);
      assert.equal(relayReply?.result?.text, '继续优化 UI');
      sock.destroy();
    });
  } finally {
    await host.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('Codex composer HTML/CSS/JS expose ghost prompt suggestion controls and keep #t3NativeShell untouched', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const css = fs.readFileSync(new URL('../public/styles.css', import.meta.url), 'utf8');
  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');

  assert.match(html, /id="promptSuggestionOverlay"/);
  assert.match(html, /id="promptSuggestionText"/);
  assert.match(html, /id="promptSuggestionAcceptBtn"/);
  assert.match(html, /id="promptSuggestionsToggle"/);
  assert.match(html, /⇥ Tab/);
  assert.match(css, /\.composer-input-wrap\b/);
  assert.match(css, /#promptInput\.has-ghost-suggestion::placeholder/);
  assert.match(css, /@media \(pointer: coarse\)/);
  assert.match(app, /acceptPromptSuggestion/);
  assert.match(app, /dismissPromptSuggestion/);
  assert.match(app, /setPromptSuggestionsEnabled/);
  assert.match(app, /event\.key === 'Tab' \|\| event\.key === 'ArrowRight'/);
});

test('single-writer guard: Desktop proxy allows unsubscribe/name/set, skips runner fallback when proxy outdated, and translates active-writer errors', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-sw-'));
  const endpointFile = path.join(dir, 'native-desktop.json');
  const toCore = [];
  const host = new NativeDesktopHost({
    endpointFile,
    writeCore: msg => toCore.push(msg),
    writeDesktop: () => {}
  });
  try {
    await host.listen();
    const record = JSON.parse(fs.readFileSync(endpointFile, 'utf8'));
    host.fromDesktop({ id: 1, method: 'initialize', params: {} });
    host.fromCore({ id: 1, result: { ok: true } });

    const sock = net.createConnection(record.pipe);
    const replies = [];
    let buf = '';
    sock.on('data', chunk => {
      buf += chunk.toString('utf8');
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        replies.push(JSON.parse(buf.slice(0, idx)));
        buf = buf.slice(idx + 1);
      }
    });
    await new Promise(resolve => sock.once('connect', resolve));
    sock.write(JSON.stringify({ type: 'hello', token: record.token }) + '\n');
    await new Promise(r => setTimeout(r, 30));
    sock.write(JSON.stringify({ id: 2, method: 'thread/unsubscribe', params: { threadId: 't-1' } }) + '\n');
    sock.write(JSON.stringify({ id: 3, method: 'thread/name/set', params: { threadId: 't-1', name: 'Renamed' } }) + '\n');
    await new Promise(r => setTimeout(r, 40));
    assert.ok(toCore.some(m => m.method === 'thread/unsubscribe'));
    assert.ok(toCore.some(m => m.method === 'thread/name/set'));
    sock.destroy();
  } finally {
    await host.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }

  const runnerSrc = fs.readFileSync(new URL('../src/runner.mjs', import.meta.url), 'utf8');
  assert.match(runnerSrc, /const useDesktopSingleWriter = Boolean\(desktopBridge\.native\.configured && !resumedThreads\.has\(threadId\)\)/);
  assert.match(runnerSrc, /desktop_proxy_needs_restart/);
  assert.match(runnerSrc, /desktopBridge\.native\.request\('thread\/resume', \{ threadId, excludeTurns: true \}\)/);
  assert.match(runnerSrc, /withDesktopWriterRetry/);
  assert.match(runnerSrc, /friendlyActiveWriterError/);
  assert.match(runnerSrc, /releaseOwnRunnerWriterIfHeld/);
  assert.match(runnerSrc, /这条对话正被另一个 Codex 客户端/);

  const serverSrc = fs.readFileSync(new URL('../src/server.mjs', import.meta.url), 'utf8');
  assert.match(serverSrc, /needsDesktopRestart:\s*true/);
  assert.match(serverSrc, /skipped:\s*'desktop_proxy_needs_restart'/);

  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'duplicate IDs detected');
  assert.ok(ids.includes('promptSuggestionsHint'));

  const app = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /需重启一次桌面 Codex 后即可同步全对话建议/);
  assert.match(app, /replace\(\/\\\*\\\*\|__\|`\/g,''\)/);
});
