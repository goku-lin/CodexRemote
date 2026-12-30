import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { DatabaseSync } from 'node:sqlite';
import {
  T3Bridge,
  normalizeCatalog,
  normalizeShell,
  normalizeProjection,
  normalizeThreadSummary,
  projectionSignature,
  extractLocalImagePaths,
  readT3ProjectTitles
} from '../src/t3-bridge.mjs';
import { sessionSettled, setSessionSettled } from '../src/session-pins.mjs';
import { readCodexThreadRelations, readCodexSubagentTranscript } from '../src/codex-relations.mjs';
import { buildEffortFxHtml } from '../public/effort-fx.js';

function encodeWsFrame(payload, opcode = 0x1) {
  const data = Buffer.isBuffer(payload) ? payload : Buffer.from(payload, 'utf8');
  const header = data.length < 126
    ? Buffer.from([0x80 | opcode, data.length])
    : data.length < 65536
      ? Buffer.from([0x80 | opcode, 126, (data.length >> 8) & 0xff, data.length & 0xff])
      : Buffer.from([0x80 | opcode, 127, 0, 0, 0, 0, (data.length >> 24) & 0xff, (data.length >> 16) & 0xff, (data.length >> 8) & 0xff, data.length & 0xff]);
  return Buffer.concat([header, data]);
}

function createWsReader(onMessage) {
  let buf = Buffer.alloc(0);
  return chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const b0 = buf[0], b1 = buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let offset = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        offset = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        offset = 10;
      }
      const total = offset + (masked ? 4 : 0) + len;
      if (buf.length < total) return;
      let payload = buf.subarray(offset + (masked ? 4 : 0), total);
      if (masked) {
        const mask = buf.subarray(offset, offset + 4);
        const unmasked = Buffer.alloc(len);
        for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i % 4];
        payload = unmasked;
      }
      buf = buf.subarray(total);
      if (opcode === 0x1) onMessage(payload.toString('utf8'));
    }
  };
}

async function createMockT3Server(t, handlers = {}) {
  const received = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/.well-known/t3/environment') {
      return res.end(JSON.stringify({ environmentId: 'env-test', orchestrationProtocolVersion: 2 }));
    }
    if (req.url === '/api/auth/session') {
      if (req.headers.authorization !== 'Bearer test-token') {
        res.statusCode = 401;
        return res.end(JSON.stringify({ authenticated: false }));
      }
      return res.end(JSON.stringify({ authenticated: true, sessionId: 'sid-1' }));
    }
    if (req.url === '/api/orchestration/shell') {
      return res.end(JSON.stringify(handlers.shell ? handlers.shell() : { snapshotSequence: 1, projects: [], threads: [] }));
    }
    res.statusCode = 404;
    res.end('{}');
  });

  server.on('upgrade', (req, socket) => {
    if (req.headers.authorization !== 'Bearer test-token') {
      socket.end('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return;
    }
    const accept = crypto.createHash('sha1')
      .update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    sockets.add(socket);
    const sendJson = obj => socket.write(encodeWsFrame(JSON.stringify(obj)));
    const read = createWsReader(text => {
      const msg = JSON.parse(text);
      received.push(msg);
      handlers.onMessage?.(msg, sendJson);
    });
    socket.on('data', read);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => sockets.delete(socket));
  });

  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  t.after(async () => {
    for (const s of sockets) s.destroy();
    await new Promise(resolve => server.close(resolve));
  });
  return { port, received };
}

test('normalizeCatalog filters disabled providers and preserves DSH JSON-array model slugs and options', () => {
  const catalog = normalizeCatalog({
    providers: [
      { instanceId: 'cursor', status: 'disabled', models: [{ slug: 'x', name: 'X' }] },
      { instanceId: 'opencode', status: 'ready', models: [] },
      {
        instanceId: 'acpRegistry_deepseek_harness',
        status: 'ready',
        slashCommands: [
          { name: 'compact', description: 'Compact history' },
          { name: '__internal', description: 'Hidden' },
          { name: 'compact', description: 'Duplicate' }
        ],
        skills: [
          { name: 'verify', description: 'Verify changes' },
          { name: 'verify', description: 'Duplicate' }
        ],
        models: [{
          slug: '["opencode-go","deepseek-v4.1-flash"]',
          name: 'DeepSeek V4.1 Flash',
          isDefault: true,
          capabilities: {
            optionDescriptors: [{
              id: 'reasoning_effort',
              label: 'Reasoning',
              type: 'select',
              options: [{ id: 'low', label: 'Low' }, { id: 'high', label: 'High', isDefault: true }]
            }]
          }
        }]
      }
    ],
    settings: {
      providerInstances: {
        acpRegistry_deepseek_harness: { driver: 'acpRegistry', displayName: 'DeepSeek Harness' }
      }
    }
  });
  assert.equal(catalog.providers.length, 1);
  assert.equal(catalog.providers[0].name, 'DeepSeek Harness');
  assert.equal(catalog.providers[0].models[0].slug, '["opencode-go","deepseek-v4.1-flash"]');
  assert.deepEqual(catalog.providers[0].models[0].options[0].options.map(o => o.id), ['low', 'high']);
  assert.deepEqual(catalog.providers[0].slashCommands.map(c => c.name), ['compact']);
  assert.deepEqual(catalog.providers[0].skills.map(s => s.name), ['verify']);
});

test('normalizeShell excludes deleted, archived, and subagent threads and sorts pinned then recency', () => {
  const shell = normalizeShell({
    snapshotSequence: 9,
    projects: [
      { id: 'p2', title: 'Old', workspaceRoot: 'D:/Old', updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'p1', title: 'Pinned', workspaceRoot: 'D:/Pin', pinnedAt: '2026-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z' }
    ],
    threads: [
      { id: 'del', projectId: 'p1', deletedAt: '2026-01-01T00:00:00Z' },
      { id: 'arch', projectId: 'p1', archivedAt: '2026-01-01T00:00:00Z' },
      { id: 'sub', projectId: 'p1', lineage: { relationshipToParent: 'subagent' } },
      { id: 'old', projectId: 'p2', title: 'Old', updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'new', projectId: 'p2', title: 'New', updatedAt: '2026-02-01T00:00:00Z' },
      { id: 'pin', projectId: 'p1', title: 'Pin', pinnedAt: '2026-01-01T00:00:00Z', updatedAt: '2025-01-01T00:00:00Z' }
    ]
  });
  assert.deepEqual(shell.projects.map(p => p.id), ['p1', 'p2']);
  assert.deepEqual(shell.threads.map(t => t.id), ['pin', 'new', 'old']);
});

test('normalizeProjection normalizes visibleTurnItems, pendingRequests, and local image refs', () => {
  const proj = normalizeProjection({
    thread: { id: 't1', projectId: 'p1', title: 'Demo', providerInstanceId: 'antigravity', status: 'waiting' },
    visibleTurnItems: [
      { position: 0, item: { id: 'u1', type: 'user_message', messageId: 'm1', text: '看看图', attachments: [{ id: 'a1', type: 'image', name: 'shot.png', mimeType: 'image/png', sizeBytes: 12 }] } },
      { position: 1, item: { id: 'c1', type: 'command_execution', input: 'ls', output: 'ok', exitCode: 0 } },
      { position: 2, item: { id: 'f1', type: 'file_change', fileName: 'D:/a.js' } },
      { position: 3, item: { id: 'd1', type: 'dynamic_tool', toolName: 'Read', input: { path: 'x' } } },
      { position: 4, item: { id: 'r1', type: 'reasoning', text: 'thinking' } },
      { position: 5, item: { id: 'td1', type: 'todo_list', steps: '[{"text":"s1","status":"completed"}]' } },
      { position: 6, item: { id: 'cp1', type: 'checkpoint', files: '[{"path":"a.js","kind":"modified"}]' } },
      { position: 7, item: { id: 'a1', type: 'assistant_message', messageId: 'm2', text: '结果：![shot](D:\\shots\\out.png)' } }
    ],
    nodes: [{ id: 'n-req', title: '执行 npm test', payload: { command: 'npm test' } }],
    runtimeRequests: [{ id: 'req-1', nodeId: 'n-req', kind: 'command', status: 'pending', responseCapability: { type: 'live' } }]
  });
  assert.deepEqual(proj.items.map(i => i.type), ['user_message', 'command', 'file_change', 'tool', 'reasoning', 'todo_list', 'checkpoint', 'assistant_message']);
  assert.equal(proj.pendingRequests.length, 1);
  assert.equal(proj.pendingRequests[0].title, '执行 npm test');
  assert.equal(proj.pendingRequests[0].detail, 'npm test');
  const refs = extractLocalImagePaths(proj.items);
  assert.ok(refs.has(process.platform === 'win32' ? 'd:\\shots\\out.png' : 'd:/shots/out.png'));
});

test('T3Bridge handles Ping/Pong, RPC commands, SSE streaming deltas, and Interrupt on unsubscribe', async t => {
  const dispatched = [];
  const events = [];
  let interrupted = null;
  let threadChunkSender = null;

  const mock = await createMockT3Server(t, {
    shell: () => ({
      snapshotSequence: 3,
      projects: [{ id: 'proj-1', title: 'Demo', workspaceRoot: 'D:/Demo', updatedAt: '2026-12-01T00:00:00Z' }],
      threads: [{ id: 'th-1', projectId: 'proj-1', title: 'Active', providerInstanceId: 'claudeAgent', activeRunId: 'run-9', status: 'running', updatedAt: '2026-12-01T00:00:00Z' }]
    }),
    onMessage: (msg, send) => {
      if (msg._tag === 'Interrupt') { interrupted = msg.requestId; return; }
      if (msg._tag !== 'Request') return;
      if (msg.tag === 'server.getConfig') {
        send({ _tag: 'Ping' });
        send({ _tag: 'Exit', requestId: msg.id, exit: { _tag: 'Success', value: { providers: [{ instanceId: 'claudeAgent', status: 'ready', models: [{ slug: 'claude-sonnet', name: 'Claude Sonnet', isDefault: true }] }], settings: { providerInstances: {} } } } });
      } else if (msg.tag === 'orchestration.getThreadProjection') {
        send({ _tag: 'Exit', requestId: msg.id, exit: { _tag: 'Success', value: { thread: { id: msg.payload.threadId, projectId: 'proj-1', title: 'Active', providerInstanceId: 'claudeAgent', activeRunId: 'run-9', status: 'running' }, visibleTurnItems: [], runtimeRequests: [] } } });
      } else if (msg.tag === 'orchestration.dispatchCommand') {
        dispatched.push(msg.payload);
        send({ _tag: 'Exit', requestId: msg.id, exit: { _tag: 'Success', value: { sequence: 10 } } });
      } else if (msg.tag === 'orchestration.subscribeShell') {
        send({ _tag: 'Chunk', requestId: msg.id, values: [{ kind: 'snapshot', snapshotSequence: 3, projects: [], threads: [] }] });
      } else if (msg.tag === 'orchestration.subscribeThread') {
        threadChunkSender = values => send({ _tag: 'Chunk', requestId: msg.id, values });
        threadChunkSender([{ kind: 'snapshot', snapshotSequence: 4, projection: { thread: { id: msg.payload.threadId, projectId: 'proj-1', title: 'Active', status: 'running' }, visibleTurnItems: [], runtimeRequests: [] } }]);
      }
    }
  });

  const bridge = new T3Bridge({
    port: mock.port,
    runT3: async () => ({ stdout: JSON.stringify({ token: 'test-token', sessionId: 'sid-1', expiresAt: new Date(Date.now() + 30 * 864e5).toISOString() }) })
  });
  t.after(() => bridge.close());

  const boot = await bridge.bootstrap();
  assert.equal(boot.available, true);
  assert.equal(boot.catalog.providers[0].instanceId, 'claudeAgent');

  await bridge.createThread({ projectId: 'proj-1', modelSelection: { instanceId: 'claudeAgent', model: 'claude-sonnet' }, text: '你好' });
  assert.ok(mock.received.some(m => m._tag === 'Pong'), 'should reply Pong to server Ping');
  await bridge.sendMessage('th-1', { text: '排队一条' });
  await bridge.sendMessage('th-1', { text: '插话一条', dispatchMode: 'steer' });
  await bridge.stopThread('th-1');
  await bridge.respondRequest('th-1', 'req-1', { decision: 'accept' });

  assert.equal(dispatched[0].type, 'thread.create');
  assert.equal(dispatched[0].createdBy, 'user');
  assert.equal(dispatched[0].creationSource, 'web');
  assert.equal(dispatched[0].initialMessage.text, '你好');
  assert.equal(dispatched[1].type, 'message.dispatch');
  assert.deepEqual(dispatched[1].dispatchMode, { type: 'queue_after_active' });
  assert.deepEqual(dispatched[2].dispatchMode, { type: 'steer_active', targetRunId: 'run-9' });
  assert.equal(dispatched[3].type, 'thread.stop');
  assert.equal(dispatched[4].type, 'runtime-request.respond');
  assert.equal(dispatched[4].decision, 'accept');

  const unsub = bridge.subscribeClient({ threadId: 'th-1', send: (event, data) => events.push({ event, data }) });
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.ok(events.some(e => e.event === 't3_shell'));
  assert.ok(events.some(e => e.event === 't3_projection'));
  threadChunkSender([{ kind: 'text-delta', target: 'message', id: 'm1', offset: 0, chunk: 'hi', done: false }]);
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(events.some(e => e.event === 't3_delta' && e.data.chunk === 'hi'));
  unsub();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(interrupted, 'should send Interrupt when last thread subscriber leaves');
});

test('T3Bridge reports offline cleanly when T3 server is unreachable', async () => {
  const reservation = http.createServer();
  await new Promise(resolve => reservation.listen(0, '127.0.0.1', resolve));
  const deadPort = reservation.address().port;
  await new Promise(resolve => reservation.close(resolve));
  const bridge = new T3Bridge({ port: deadPort, runT3: async () => { throw new Error('should not be called'); } });
  const status = await bridge.getStatus();
  assert.equal(status.available, false);
  const boot = await bridge.bootstrap();
  assert.equal(boot.available, false);
  assert.deepEqual(boot.threads, []);
});

test('readT3ProjectTitles maps normalized workspace paths to T3 custom project titles', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-t3-titles-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const userData = path.join(dir, 'userdata');
  fs.mkdirSync(userData, { recursive: true });
  const db = new DatabaseSync(path.join(userData, 'statev2.sqlite'));
  db.exec(`CREATE TABLE projection_projects (
    project_id TEXT PRIMARY KEY,
    title TEXT,
    workspace_root TEXT,
    deleted_at TEXT,
    archived_at TEXT
  )`);
  db.prepare('INSERT INTO projection_projects VALUES (?, ?, ?, NULL, NULL)').run('p1', 'SampleGame', 'C:\\Projects\\SampleGame\\Game');
  db.prepare('INSERT INTO projection_projects VALUES (?, ?, ?, NULL, NULL)').run('p2', 'CodexRemote', 'C:\\Projects\\CodexRemote\\');
  db.prepare('INSERT INTO projection_projects VALUES (?, ?, ?, ?, NULL)').run('p3', 'Deleted', 'E:\\Old', '2026-01-01');
  db.close();

  const titles = readT3ProjectTitles(dir);
  assert.equal(titles.get('c:/projects/samplegame/game'), 'SampleGame');
  assert.equal(titles.get('c:/projects/codexremote'), 'CodexRemote');
  assert.equal(titles.has('e:/old'), false);

  const bridge = new T3Bridge({ port: 1, t3Home: dir, loadProjectTitles: true });
  assert.equal(bridge.projectTitleForPath('C:\\Projects\\SampleGame\\Game\\'), 'SampleGame');
  assert.equal(bridge.projectTitleForPath('c:/projects/codexremote'), 'CodexRemote');
  assert.equal(bridge.projectTitleForPath('E:\\Unknown'), null);
});

test('normalizeThreadSummary exposes settled and workingSince fields and setThreadSettled dispatches T3 commands', async t => {
  const s1 = normalizeThreadSummary({
    id: 't1',
    projectId: 'p1',
    title: 'Done thread',
    settledAt: '2026-12-28T10:00:00Z',
    settledOverride: 'settled',
    activityRunStartedAt: '2026-12-28T09:50:00Z'
  });
  assert.equal(s1.settled, true);
  assert.equal(s1.settledAt, '2026-12-28T10:00:00Z');
  assert.equal(s1.settledOverride, 'settled');
  assert.equal(s1.workingSince, '2026-12-28T09:50:00Z');

  const s2 = normalizeThreadSummary({ id: 't2', projectId: 'p1', title: 'Active', latestRunStartedAt: '2026-12-28T09:00:00Z' });
  assert.equal(s2.settled, false);
  assert.equal(s2.workingSince, '2026-12-28T09:00:00Z');

  const commands = [];
  const { port } = await createMockT3Server(t, {
    onMessage(msg, sendJson) {
      if (msg._tag === 'Ping') return sendJson({ _tag: 'Pong' });
      if (msg.tag === 'orchestration.dispatchCommand') {
        commands.push(msg.payload);
        return sendJson({ _tag: 'Exit', requestId: msg.id, exit: { _tag: 'Success', value: { sequence: 1 } } });
      }
    }
  });
  const bridge = new T3Bridge({
    port,
    runT3: async () => ({ stdout: JSON.stringify({ token: 'test-token', sessionId: 'sid-1', expiresAt: new Date(Date.now() + 30 * 864e5).toISOString() }) })
  });
  t.after(() => bridge.close());
  bridge.shellCache.threads.set('t2', s2);

  await bridge.setThreadSettled('t2', true);
  assert.equal(commands[0].type, 'thread.settle');
  assert.equal(commands[0].threadId, 't2');
  assert.equal(bridge.shellCache.threads.get('t2').settled, true);

  await bridge.setThreadSettled('t2', false);
  assert.equal(commands[1].type, 'thread.unsettle');
  assert.equal(commands[1].threadId, 't2');
  assert.equal(commands[1].reason, 'user');
  assert.equal(bridge.shellCache.threads.get('t2').settled, false);

  const prefs = {};
  assert.equal(sessionSettled(prefs, 's1'), false);
  assert.equal(setSessionSettled(prefs, 's1', true), true);
  assert.equal(sessionSettled(prefs, 's1'), true);
  assert.equal(setSessionSettled(prefs, 's1', false), false);
  assert.equal(sessionSettled(prefs, 's1'), false);
});

test('normalizeShell separates subagents with lineage and T3Bridge.forkThread dispatches thread.fork', async t => {
  const shell = normalizeShell({
    snapshotSequence: 5,
    projects: [{ id: 'p1', title: 'Proj', workspaceRoot: 'D:/Proj' }],
    threads: [
      { id: 'parent', projectId: 'p1', title: 'Parent', updatedAt: '2026-12-28T10:00:00Z' },
      {
        id: 'fork-1',
        projectId: 'p1',
        title: 'Side chat',
        lineage: { parentThreadId: 'parent', relationshipToParent: 'fork', rootThreadId: 'parent' },
        updatedAt: '2026-12-28T10:05:00Z'
      },
      {
        id: 'sub-1',
        projectId: 'p1',
        title: '/root/worker',
        lineage: { parentThreadId: 'parent', relationshipToParent: 'subagent', rootThreadId: 'parent' },
        updatedAt: '2026-12-28T10:06:00Z'
      }
    ]
  });
  assert.deepEqual(shell.threads.map(x => x.id), ['fork-1', 'parent']);
  assert.deepEqual(shell.subagents.map(x => x.id), ['sub-1']);
  assert.equal(shell.threads[0].lineage.relationshipToParent, 'fork');
  assert.equal(shell.subagents[0].lineage.parentThreadId, 'parent');

  const commands = [];
  const { port } = await createMockT3Server(t, {
    onMessage(msg, sendJson) {
      if (msg._tag === 'Ping') return sendJson({ _tag: 'Pong' });
      if (msg.tag === 'orchestration.dispatchCommand') {
        commands.push(msg.payload);
        return sendJson({ _tag: 'Exit', requestId: msg.id, exit: { _tag: 'Success', value: { sequence: 2 } } });
      }
    }
  });
  const bridge = new T3Bridge({
    port,
    runT3: async () => ({ stdout: JSON.stringify({ token: 'test-token', sessionId: 'sid-1', expiresAt: new Date(Date.now() + 30 * 864e5).toISOString() }) })
  });
  t.after(() => bridge.close());
  const res = await bridge.forkThread('parent', { title: '测量侧聊', sideChat: true });
  assert.ok(res.threadId);
  assert.equal(commands[0].type, 'thread.fork');
  assert.equal(commands[0].sourceThreadId, 'parent');
  assert.equal(commands[0].targetThreadId, res.threadId);
  assert.deepEqual(commands[0].sourcePoint, { type: 'latest_stable' });
  assert.equal(commands[0].sideChat, true);
  assert.equal(commands[0].title, '测量侧聊');
});

test('readCodexThreadRelations and readCodexSubagentTranscript read state_5.sqlite and enforce codexHome confinement', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'relay-codex-rel-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const sessionsDir = path.join(dir, 'sessions');
  fs.mkdirSync(sessionsDir, { recursive: true });
  const rolloutFile = path.join(sessionsDir, 'sub-1.jsonl');
  fs.writeFileSync(rolloutFile, [
    JSON.stringify({ timestamp: '2026-12-28T10:00:00Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Check performance' }] } }),
    JSON.stringify({ timestamp: '2026-12-28T10:00:05Z', type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'All good!' }] } })
  ].join('\n') + '\n');

  const outsideFile = path.join(os.tmpdir(), `outside-${crypto.randomUUID()}.jsonl`);
  fs.writeFileSync(outsideFile, '{"type":"response_item"}\n');
  t.after(() => { try { fs.unlinkSync(outsideFile); } catch {} });

  const db = new DatabaseSync(path.join(dir, 'state_5.sqlite'));
  db.exec(`CREATE TABLE threads (
    id TEXT PRIMARY KEY,
    title TEXT,
    first_user_message TEXT,
    source TEXT,
    agent_nickname TEXT,
    agent_role TEXT,
    agent_path TEXT,
    model TEXT,
    cwd TEXT,
    git_branch TEXT,
    reasoning_effort TEXT,
    attached_thread_parent_id TEXT,
    created_at INTEGER,
    updated_at INTEGER,
    archived INTEGER,
    rollout_path TEXT
  )`);
  db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('parent-1', 'Parent', '', 'desktop', null, null, null, 'gpt-6.3', dir, 'main', 'high', null, 1700000000, 1700000100, 0, '');
  db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('sub-1', '', 'Check performance', JSON.stringify({ subagent: { thread_spawn: { parent_thread_id: 'parent-1', depth: 1 } } }), 'Beauvoir', null, '/root/perf_check', 'gpt-6.3', dir, 'main', 'low', null, 1700000010, 1700000090, 0, rolloutFile);
  db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('sub-evil', '', 'Outside', JSON.stringify({ subagent: { thread_spawn: { parent_thread_id: 'parent-1', depth: 1 } } }), 'Evil', null, '/root/evil', 'gpt-6.3', dir, 'main', 'low', null, 1700000010, 1700000080, 0, outsideFile);
  db.prepare('INSERT INTO threads VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run('side-1', 'Side chat', '', 'desktop', null, null, null, 'gpt-6.3', dir, 'main', 'low', 'parent-1', 1700000020, 1700000095, 0, '');
  db.close();

  const rel = await readCodexThreadRelations('parent-1', { codexHome: dir, cwd: '' });
  assert.equal(rel.branch, 'main');
  assert.equal(rel.subagents.length, 2);
  const good = rel.subagents.find(s => s.id === 'sub-1');
  const evil = rel.subagents.find(s => s.id === 'sub-evil');
  assert.equal(good.title, 'Beauvoir · perf_check');
  assert.equal(good.hasTranscript, true);
  assert.equal(evil.hasTranscript, false);
  assert.equal(rel.sideChats.length, 1);
  assert.equal(rel.sideChats[0].title, 'Side chat');

  const tr = await readCodexSubagentTranscript('sub-1', { parentThreadId: 'parent-1', codexHome: dir });
  assert.equal(tr.items.length, 2);
  assert.equal(tr.items[0].text, 'Check performance');
  assert.equal(tr.items[1].text, 'All good!');

  const evilTr = await readCodexSubagentTranscript('sub-evil', { parentThreadId: 'parent-1', codexHome: dir });
  assert.deepEqual(evilTr.items, []);
  const wrongParent = await readCodexSubagentTranscript('sub-1', { parentThreadId: 'other', codexHome: dir });
  assert.equal(wrongParent, null);

  const relNoGit = await readCodexThreadRelations('parent-1', { codexHome: dir, cwd: '', includeGit: false });
  assert.equal(relNoGit.branch, 'main');
  assert.deepEqual(relNoGit.changedFiles, []);
  assert.equal(relNoGit.gitLoaded, false);
  assert.equal(relNoGit.subagents.length, 2);
  assert.equal(relNoGit.sideChats.length, 1);
});

test('public/app.js handles running Codex summary turns without items safely', () => {
  const appSource = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const cardMatch = appSource.match(/function renderCodexCardHtml[\s\S]*?\n\}/);
  assert.ok(cardMatch, 'renderCodexCardHtml should exist');
  assert.doesNotMatch(cardMatch[0], /turnIsProcessing\s*\(/, 'renderCodexCardHtml must not call turnIsProcessing on summary turns');
  assert.doesNotMatch(cardMatch[0], /turnStartedAt\s*\(/, 'renderCodexCardHtml must not call turnStartedAt on summary turns');

  const turnResultMatch = appSource.match(/function turnResult\(turn\)\s*\{[\s\S]*?\n\}/);
  const turnStartedAtMatch = appSource.match(/function turnStartedAt\(turn\)\s*\{[\s\S]*?\n\}/);
  const turnIsProcessingMatch = appSource.match(/function turnIsProcessing\(turn\)\s*\{[\s\S]*?\n\}/);
  assert.ok(turnResultMatch && turnStartedAtMatch && turnIsProcessingMatch);

  const context = vm.createContext({});
  vm.runInContext(`${turnResultMatch[0]}\n${turnStartedAtMatch[0]}\n${turnIsProcessingMatch[0]}`, context);
  const summaryTurn = { id: 't1', status: 'inProgress', startedAt: 1700000000000 };
  assert.equal(context.turnResult(summaryTurn), null);
  assert.equal(context.turnStartedAt(summaryTurn), 1700000000000);
  assert.equal(context.turnIsProcessing(summaryTurn), true);
  assert.equal(context.turnResult(null), null);
  assert.equal(context.turnStartedAt(null), 0);
  assert.equal(context.turnIsProcessing(null), false);
});

test('composer overhaul markup has required Codex and T3 picker controls with unique IDs', () => {
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  for (const id of [
    'persistentEffortBtn',
    'effortQuotaHint',
    'effortTrackFill',
    'codexModelSearch',
    't3ModelSearch',
    't3ModeActiveTitle',
    't3ModeActiveDesc',
    't3PlanBadge',
    't3ModelBtnIcon',
    't3ModeBtnIcon'
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html should contain #${id}`);
  }
  const ids = [...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]);
  assert.equal(new Set(ids).size, ids.length, 'index.html IDs must remain unique');
  for (const id of ['codexPlusBtn', 'codexPlusMenu', 'codexSlashMenu', 't3SlashMenu', 'effortFxHost']) {
    assert.match(html, new RegExp(`id="${id}"`), `index.html should contain #${id}`);
  }
  assert.match(html, /id="sendBtn"[^>]*><svg/);
  assert.match(html, /id="t3SendBtn"[^>]*><svg/);
});

test('buildEffortFxHtml mirrors native Codex motion states precisely', () => {
  const plain = buildEffortFxHtml({ rotating: false, highlighted: false, speed: '' });
  assert.doesNotMatch(plain, /codex-fx-dots|codex-fx-orbit|is-visible/, 'low-max without Fast has zero stars/motion');

  const fastOnly = buildEffortFxHtml({ rotating: false, highlighted: false, speed: 'priority' });
  assert.match(fastOnly, /codex-fx-dots/);
  assert.match(fastOnly, /data-speed="priority"/);
  assert.doesNotMatch(fastOnly, /codex-fx-highlight is-visible/);

  const ultra = buildEffortFxHtml({ rotating: false, highlighted: true, speed: '' });
  assert.match(ultra, /codex-fx-highlight is-visible/);
  assert.match(ultra, /codex-fx-dots/);
  assert.doesNotMatch(ultra, /data-speed=/);

  const persistent = buildEffortFxHtml({ rotating: true, highlighted: false, speed: 'priority' });
  assert.match(persistent, /is-persistent/);
  assert.match(persistent, /codex-fx-orbit" data-speed="priority"/);
  assert.equal((persistent.match(/<span /g) || []).length, 42, 'persistent renders 42 orbiting stars');
});

test('T3Bridge.updateThreadSettings dispatches immediate RPC updates and switches provider when needed', async t => {
  const dispatched = [];
  const mock = await createMockT3Server(t, {
    shell: () => ({
      snapshotSequence: 1,
      projects: [{ id: 'p1', title: 'P', workspaceRoot: 'D:/P' }],
      threads: [{
        id: 'th-set',
        projectId: 'p1',
        title: 'Settings test',
        providerInstanceId: 'codex',
        modelSelection: { instanceId: 'codex', model: 'gpt-6', options: { reasoningEffort: 'medium' } },
        runtimeMode: 'full-access',
        interactionMode: 'default',
        status: 'idle'
      }]
    }),
    onMessage: (msg, send) => {
      if (msg._tag !== 'Request') return;
      if (msg.tag === 'orchestration.dispatchCommand') {
        dispatched.push(msg.payload);
        send({ _tag: 'Exit', requestId: msg.id, exit: { _tag: 'Success', value: { sequence: dispatched.length } } });
      }
    }
  });
  const bridge = new T3Bridge({
    port: mock.port,
    runT3: async () => ({ stdout: JSON.stringify({ token: 'test-token', sessionId: 'sid-1', expiresAt: new Date(Date.now() + 30 * 864e5).toISOString() }) })
  });
  t.after(() => bridge.close());
  await bridge.fetchShell();

  const res1 = await bridge.updateThreadSettings('th-set', {
    runtimeMode: 'auto',
    interactionMode: 'plan',
    modelSelection: { instanceId: 'codex', model: 'gpt-6', options: { reasoningEffort: 'high', serviceTier: 'priority' } }
  });
  assert.equal(res1.ok, true);
  assert.deepEqual(dispatched.map(d => d.type), [
    'thread.runtime-mode.set',
    'thread.interaction-mode.set',
    'thread.model-selection.set'
  ]);
  assert.equal(bridge.shellCache.threads.get('th-set').runtimeMode, 'auto');
  assert.equal(bridge.shellCache.threads.get('th-set').interactionMode, 'plan');
  assert.equal(bridge.shellCache.threads.get('th-set').modelSelection.options.serviceTier, 'priority');

  await bridge.updateThreadSettings('th-set', {
    modelSelection: { instanceId: 'claudeAgent', model: 'claude-sonnet' }
  });
  assert.equal(dispatched.at(-1).type, 'provider.switch');
  assert.equal(bridge.shellCache.threads.get('th-set').providerInstanceId, 'claudeAgent');
});

test('normalizeProjection extracts usageLimit and T3Bridge.setLimitRecovery dispatches thread.metadata.update', async t => {
  const proj = normalizeProjection({
    thread: { id: 'th-lim', projectId: 'p1', title: 'Limited', status: 'failed', lastErrorClass: 'usage_limit' },
    runs: [{ id: 'run-lim', status: 'failed' }],
    visibleTurnItems: [
      { position: 0, item: { id: 'err-1', runId: 'run-lim', type: 'error', text: 'Usage limit reached', failure: { class: 'usage_limit', resetAt: '2026-12-29T00:00:00.000Z', message: 'Quota exhausted' } } }
    ],
    runtimeRequests: []
  });
  assert.deepEqual(proj.usageLimit, {
    runId: 'run-lim',
    resetAt: '2026-12-29T00:00:00.000Z',
    message: 'Quota exhausted'
  });

  const dispatched = [];
  const mock = await createMockT3Server(t, {
    shell: () => ({
      snapshotSequence: 1,
      projects: [{ id: 'p1', title: 'P', workspaceRoot: 'D:/P' }],
      threads: [{ id: 'th-lim', projectId: 'p1', title: 'Limited', status: 'failed' }]
    }),
    onMessage: (msg, send) => {
      if (msg._tag === 'Request' && msg.tag === 'orchestration.dispatchCommand') {
        dispatched.push(msg.payload);
        send({ _tag: 'Exit', requestId: msg.id, exit: { _tag: 'Success', value: { sequence: 1 } } });
      }
    }
  });
  const bridge = new T3Bridge({
    port: mock.port,
    runT3: async () => ({ stdout: JSON.stringify({ token: 'test-token', sessionId: 'sid-1', expiresAt: new Date(Date.now() + 30 * 864e5).toISOString() }) })
  });
  t.after(() => bridge.close());
  await bridge.fetchShell();

  const res = await bridge.setLimitRecovery('th-lim', {
    runId: 'run-lim',
    resetAt: '2026-12-29T00:00:00.000Z',
    autoResume: true
  });
  assert.equal(res.ok, true);
  assert.equal(dispatched[0].type, 'thread.metadata.update');
  assert.deepEqual(dispatched[0].limitRecovery, {
    runId: 'run-lim',
    resetAt: '2026-12-29T00:00:00.000Z',
    autoResume: true
  });
  assert.equal(bridge.shellCache.threads.get('th-lim').limitRecovery.autoResume, true);
});

test('T3Bridge._handleShellItem unwraps nested subscribeShell snapshot and removes archived thread updates', () => {
  const bridge = new T3Bridge({ port: 1 });
  const events = [];
  bridge.sseClients.add({ threadId: null, send: (event, data) => events.push({ event, data }) });

  bridge._handleShellItem({
    kind: 'snapshot',
    snapshot: {
      snapshotSequence: 42,
      projects: [{ id: 'p1', title: 'SampleGame', workspaceRoot: 'C:/SampleGame' }],
      threads: [
        { id: 't1', projectId: 'p1', title: 'Active Thread', status: 'idle', updatedAt: '2026-12-28T10:00:00Z' },
        { id: 't2', projectId: 'p1', title: 'Second Thread', status: 'running', updatedAt: '2026-12-28T11:00:00Z' }
      ]
    }
  });

  assert.equal(bridge.shellCache.projects.size, 1);
  assert.equal(bridge.shellCache.threads.size, 2);
  const shellEvt = events.find(e => e.event === 't3_shell');
  assert.ok(shellEvt, 'should broadcast t3_shell');
  assert.equal(shellEvt.data.snapshotSequence, 42);
  assert.equal(shellEvt.data.projects.length, 1);
  assert.equal(shellEvt.data.threads.length, 2);

  bridge._handleShellItem({
    kind: 'snapshot',
    resolvedRepositoryIdentityRoots: ['C:/SampleGame'],
    snapshot: {
      snapshotSequence: 42,
      projects: [{ id: 'p1', title: 'SampleGame Renamed', workspaceRoot: 'C:/SampleGame' }],
      threads: [],
      archivedThreads: []
    }
  });
  assert.equal(bridge.shellCache.threads.size, 2);
  assert.equal(bridge.shellCache.projects.get('p1')?.title, 'SampleGame Renamed');
  assert.equal(events.filter(e => e.event === 't3_shell').length, 1);
  assert.ok(events.some(e => e.event === 't3_project_updated' && e.data.id === 'p1' && e.data.title === 'SampleGame Renamed'));

  bridge._handleShellItem({
    kind: 'thread.updated',
    location: 'archive',
    thread: { id: 't1', projectId: 'p1', title: 'Active Thread', status: 'idle' }
  });
  assert.equal(bridge.shellCache.threads.has('t1'), false);
  assert.equal(bridge.shellCache.threads.size, 1);
  assert.ok(events.some(e => e.event === 't3_thread_removed' && e.data.threadId === 't1'));

  bridge._handleShellItem({
    kind: 'thread.updated',
    location: 'archive',
    thread: { id: 't-never-active', projectId: 'p1', title: 'Archived Only', status: 'idle' }
  });
  assert.equal(bridge.shellCache.threads.has('t-never-active'), false);
  assert.equal(events.filter(e => e.event === 't3_thread_removed').length, 1);

  bridge.close();
});

test('Round 40: T3Bridge deduplicates shell/projection SSE, reuses warm bootstrap cache, keeps shellSub warm on quick switch, and skips unchanged project broadcasts', async t => {
  let shellFetches = 0;
  let shellStreamOpens = 0;
  let shellStreamInterrupts = 0;
  let shellStreamReqId = -1;
  let threadStreamOpens = 0;
  const threadSubPayloads = [];
  let threadStreamSender = null;

  const mock = await createMockT3Server(t, {
    shell: () => {
      shellFetches++;
      return {
        snapshotSequence: 10,
        projects: [{ id: 'p1', title: 'Demo', workspaceRoot: 'D:/Demo', updatedAt: '2026-12-01T00:00:00Z' }],
        threads: [
          { id: 't1', projectId: 'p1', title: 'One', status: 'idle', updatedAt: '2026-12-01T00:00:00Z' },
          { id: 's1', projectId: 'p1', title: 'Side', status: 'idle', lineage: { parentThreadId: 't1', sideChat: true }, updatedAt: '2026-12-01T00:00:01Z' }
        ]
      };
    },
    onMessage: (msg, send) => {
      if (msg._tag === 'Interrupt') {
        if (msg.requestId === String(shellStreamReqId)) shellStreamInterrupts++;
        return;
      }
      if (msg._tag !== 'Request') return;
      if (msg.tag === 'server.getConfig') {
        send({ _tag: 'Exit', requestId: msg.id, exit: { _tag: 'Success', value: { providers: [], settings: { providerInstances: {} } } } });
      } else if (msg.tag === 'orchestration.subscribeShell') {
        shellStreamOpens++;
        shellStreamReqId = msg.id;
        send({
          _tag: 'Chunk',
          requestId: msg.id,
          values: [{
            kind: 'snapshot',
            snapshot: {
              snapshotSequence: 10,
              projects: [{ id: 'p1', title: 'Demo', workspaceRoot: 'D:/Demo', updatedAt: '2026-12-01T00:00:00Z' }],
              threads: [{ id: 't1', projectId: 'p1', title: 'One', status: 'idle', updatedAt: '2026-12-01T00:00:00Z' }]
            }
          }]
        });
      } else if (msg.tag === 'orchestration.subscribeThread') {
        threadStreamOpens++;
        threadSubPayloads.push(msg.payload);
        threadStreamSender = values => send({ _tag: 'Chunk', requestId: msg.id, values });
        threadStreamSender([{
          kind: 'snapshot',
          projection: {
            thread: { id: msg.payload.threadId, projectId: 'p1', title: 'One', status: 'idle', updatedAt: '2026-12-01T00:00:00Z' },
            visibleTurnItems: [{ position: 0, item: { id: 'm1', type: 'assistant_message', text: 'hello' } }],
            runtimeRequests: []
          }
        }]);
      }
    }
  });

  const bridge = new T3Bridge({
    port: mock.port,
    shellIdleMs: 400,
    runT3: async () => ({ stdout: JSON.stringify({ token: 'test-token', sessionId: 'sid-1', expiresAt: new Date(Date.now() + 30 * 864e5).toISOString() }) })
  });
  t.after(() => bridge.close());

  const boot1 = await bridge.bootstrap();
  assert.equal(boot1.available, true);
  assert.equal(boot1.snapshotSequence, 10);
  assert.equal(shellFetches, 1);

  const p1 = normalizeProjection({
    thread: { id: 't1', projectId: 'p1', title: 'One', status: 'idle', updatedAt: '2026-12-01T00:00:00Z' },
    visibleTurnItems: [{ position: 0, item: { id: 'm1', type: 'assistant_message', text: 'hello' } }],
    runtimeRequests: []
  });
  const p2 = normalizeProjection({
    thread: { id: 't1', projectId: 'p1', title: 'One', status: 'idle', updatedAt: '2026-12-01T00:00:00Z' },
    visibleTurnItems: [{ position: 0, item: { id: 'm1', type: 'assistant_message', text: 'hello!' } }],
    runtimeRequests: []
  });
  assert.ok(p1.projectionSig);
  assert.equal(p1.projectionSig, projectionSignature(p1));
  assert.notEqual(p1.projectionSig, p2.projectionSig);

  // _shellPayload omits sideChats while keeping internal sideChats cache intact.
  assert.equal('sideChats' in bridge._shellPayload(), false);
  assert.equal(bridge.shellCache.sideChats.size, 1);

  // Subscribe with matching shellSeq & projSig: 0 redundant t3_shell and 0 redundant t3_projection.
  const events1 = [];
  const unsub1 = bridge.subscribeClient({
    threadId: 't1',
    shellSeq: 10,
    projSig: p1.projectionSig,
    send: (event, data) => events1.push({ event, data })
  });
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(events1.filter(e => e.event === 't3_shell').length, 0);
  assert.equal(events1.filter(e => e.event === 't3_projection').length, 0);
  assert.equal(threadStreamOpens, 1);
  assert.equal(threadSubPayloads[0].acceptBoundedSnapshot, true);
  assert.equal(threadSubPayloads[0].acceptPrunedOffWindowMessages, true);
  assert.equal(threadSubPayloads[0].acceptTextDeltas, true);

  // Unchanged enrichment refresh broadcasts 0 t3_project_updated events.
  bridge._handleShellItem({
    kind: 'snapshot',
    resolvedRepositoryIdentityRoots: ['D:/Demo'],
    snapshot: {
      snapshotSequence: 10,
      projects: [{ id: 'p1', title: 'Demo', workspaceRoot: 'D:/Demo', updatedAt: '2026-12-01T00:00:00Z' }],
      threads: [],
      archivedThreads: []
    }
  });
  assert.equal(events1.filter(e => e.event === 't3_project_updated').length, 0);

  // Warm bootstrap reuses shellCache while shellSub is active; force:true re-fetches.
  const bootWarm = await bridge.bootstrap();
  assert.equal(bootWarm.snapshotSequence, 10);
  assert.equal(shellFetches, 1);
  await bridge.bootstrap({ force: true });
  assert.equal(shellFetches, 2);

  // Quick thread switch within shellIdleMs keeps shellSub alive without re-subscribing.
  unsub1();
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(shellStreamInterrupts, 0);

  // Idle thread with skipProjection:true skips upstream subscribeThread until activity wakes it.
  const events2 = [];
  const unsub2 = bridge.subscribeClient({
    threadId: 't1',
    skipShell: true,
    skipProjection: true,
    send: (event, data) => events2.push({ event, data })
  });
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(shellStreamOpens, 1);
  assert.equal(threadStreamOpens, 1, 'idle thread with skipProjection must not open subscribeThread eagerly');
  assert.equal(events2.filter(e => e.event === 't3_shell').length, 0);
  assert.equal(events2.filter(e => e.event === 't3_projection').length, 0);

  // thread.patched marking t1 running wakes subscribeThread automatically and delivers delta + snapshot.
  bridge._handleShellItem({
    kind: 'thread.patched',
    threadId: 't1',
    patch: { status: 'running' }
  });
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(threadStreamOpens, 2, 'activity on idle thread must wake lazy subscribeThread');

  // text-delta resets lastProjSig so a follow-up snapshot with same sig is delivered.
  threadStreamSender([{ kind: 'text-delta', target: 'message', id: 'm1', offset: 5, chunk: '!', done: true }]);
  threadStreamSender([{
    kind: 'snapshot',
    projection: {
      thread: { id: 't1', projectId: 'p1', title: 'One', status: 'idle', updatedAt: '2026-12-01T00:00:00Z' },
      visibleTurnItems: [{ position: 0, item: { id: 'm1', type: 'assistant_message', text: 'hello' } }],
      runtimeRequests: []
    }
  }]);
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.equal(events2.filter(e => e.event === 't3_delta').length, 1);
  assert.ok(events2.filter(e => e.event === 't3_projection').length >= 1);

  unsub2();
  await new Promise(resolve => setTimeout(resolve, 480));
  assert.equal(shellStreamInterrupts, 1);
});
