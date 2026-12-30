import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import {
  stableProxyPaths,
  systemIntegrationSuppressed,
  shouldUpdateCodexCliPath,
  shouldUpdateAutoStart,
  ensureStableNativeProxy
} from '../src/portable-integration.mjs';
import { managerContext, managerStatus, managerAction } from '../src/launcher-manager.mjs';
import { readHubLink, saveHubLink } from '../src/hub-link.mjs';

const exec = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('shouldUpdateCodexCliPath protects other valid installs and repairs missing/owned paths', () => {
  const home = 'C:\\Apps\\CodexRemote';
  assert.equal(shouldUpdateCodexCliPath('', home), true);
  assert.equal(shouldUpdateCodexCliPath(null, home), true);
  assert.equal(shouldUpdateCodexCliPath('c:/apps/codexremote/state/codex-native-proxy.exe', home, { exists: () => true }), true);
  assert.equal(shouldUpdateCodexCliPath('"C:\\Apps\\CodexRemote\\state\\codex-native-proxy-abc.exe"', home, { exists: () => true }), true);
  assert.equal(shouldUpdateCodexCliPath('D:\\Moved\\state\\codex-native-proxy-1234.exe', home, { exists: () => false }), true);
  assert.equal(shouldUpdateCodexCliPath('D:\\Work\\CodexRemote\\.relay-data\\codex-native-proxy.exe', home, { exists: () => true }), false);
  assert.equal(shouldUpdateCodexCliPath('C:\\Tools\\custom-codex.exe', home, { exists: () => false }), false);
  assert.equal(shouldUpdateCodexCliPath('D:\\Work\\CodexRemote\\.relay-data\\codex-native-proxy.exe', home, { exists: () => true, force: true }), true);
});

test('shouldUpdateAutoStart protects other valid installs and repairs missing/owned entries', () => {
  const home = 'C:\\Apps\\CodexRemote';
  assert.equal(shouldUpdateAutoStart('', home), true);
  assert.equal(shouldUpdateAutoStart('"c:/apps/codexremote/CodexRemote.exe" --start-service', home, { exists: () => true }), true);
  assert.equal(shouldUpdateAutoStart('"D:\\Moved\\CodexRemote.exe" --start-service', home, { exists: () => false }), true);
  assert.equal(shouldUpdateAutoStart('"D:\\Other\\CodexRemote.exe" --start-service', home, { exists: () => true }), false);
  assert.equal(shouldUpdateAutoStart('"D:\\Other\\CodexRemote.exe" --start-service', home, { exists: () => true, force: true }), true);
});

test('systemIntegrationSuppressed respects shortcut and autostart flags', () => {
  assert.equal(systemIntegrationSuppressed({}), false);
  assert.equal(systemIntegrationSuppressed({ CODEX_RELAY_NO_DESKTOP_SHORTCUT: '1' }), true);
  assert.equal(systemIntegrationSuppressed({ CODEX_RELAY_NO_AUTOSTART: '1' }), true);
});

test('ensureStableNativeProxy builds stable proxy entry, config, and executable without touching system env', { skip: process.platform !== 'win32' }, async t => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'portable-proxy-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const version = 'a'.repeat(20);
  const appDir = path.join(home, 'versions', version, 'app');
  const publicDir = path.join(home, 'versions', version, 'public');
  await fs.mkdir(appDir, { recursive: true });
  await fs.mkdir(publicDir, { recursive: true });
  await fs.writeFile(path.join(home, 'current.json'), JSON.stringify({ version }));

  for (const name of ['native-cli-proxy.mjs', 'native-desktop-channel.mjs', 'native-desktop-runtime.mjs', 'layout.mjs', 'relay-options.mjs', 'message-edit.mjs', 'native-cli-shim.cs']) {
    await fs.copyFile(path.join(root, 'src', name), path.join(appDir, name));
  }
  await fs.copyFile(path.join(root, 'public', 'native-requests.js'), path.join(publicDir, 'native-requests.js'));

  const result = await ensureStableNativeProxy(home, {
    appDir,
    nodePath: process.execPath,
    allowSystemChanges: false
  });
  if (result.reason === 'codex-not-installed') {
    return;
  }
  assert.equal(result.proxyReady, true);
  assert.equal(result.envUpdated, false);
  const paths = stableProxyPaths(home);
  assert.equal(result.shimPath, paths.shimPath);
  const entry = await fs.readFile(paths.entryPath, 'utf8');
  assert.match(entry, /current\.json/);
  assert.match(entry, /native-cli-proxy\.mjs/);
  const config = JSON.parse(await fs.readFile(paths.configPath, 'utf8'));
  assert.equal(config.endpointFile, paths.endpointFile);
  assert.ok(config.cliPath);
  const { stdout } = await exec(paths.shimPath, ['--version'], { windowsHide: true, timeout: 15000 });
  assert.match(stdout, /^codex(?:-cli)? /m);
});

test('launcher-manager exposes sanitized hubLink status and runs hub-link / hub-unlink', async t => {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), 'mgr-hub-'));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const version = 'b'.repeat(20);
  const stateDir = path.join(home, 'state');
  await fs.mkdir(stateDir, { recursive: true });
  await fs.writeFile(path.join(home, 'current.json'), JSON.stringify({ version }));
  await fs.writeFile(path.join(home, 'manager.json'), JSON.stringify({ version }));
  await fs.writeFile(path.join(stateDir, 'connector.json'), JSON.stringify({
    mode: 'independent',
    id: 'pc-00000000-0000-4000-8000-000000000010',
    name: '测试笔记本',
    token: 'local-token-value',
    port: 4399,
    cwd: home
  }));
  await fs.writeFile(path.join(stateDir, 'update-source.json'), JSON.stringify({
    schema: 1,
    publicKey: 'MCowBQYDK2VwAyEAuII9qiCgRy+VR59Et5hpcWp6mkAJa4bk6zKU0clWQIc=',
    urls: ['http://192.168.1.50:4317', 'http://127.0.0.1:4317'],
    sequence: 1
  }));

  const context = managerContext({ root: path.join(home, 'versions', version), home });
  const offlineFetch = async () => { throw new Error('offline'); };

  const initial = await managerStatus(context, { fetcher: offlineFetch });
  assert.equal(initial.hubLink.linked, false);
  assert.deepEqual(initial.hubLink.suggestedUrls, ['http://192.168.1.50:4317']);

  const order = [];
  const fakeSecret = 'secret-hub-token-should-not-leak';
  const enrolledId = 'pc-00000000-0000-4000-8000-000000000099';
  const linkRes = await managerAction(
    { action: 'hub-link', code: '12345678', server: 'http://192.168.1.50:4317', confirmNetwork: true },
    context,
    {
      fetcher: async (url, init) => {
        assert.equal(url, 'http://192.168.1.50:4317/api/connector/enroll');
        assert.equal(init.method, 'POST');
        return new Response(JSON.stringify({
          id: enrolledId,
          name: '测试笔记本',
          token: fakeSecret,
          urls: ['http://192.168.1.50:4317', 'https://hub.example.ts.net:8443']
        }), { status: 201, headers: { 'content-type': 'application/json' } });
      },
      stopRunning: async () => { order.push('stop'); },
      run: async () => { order.push('start'); return { stdout: 'started' }; },
      verify: async (vHome, vVer) => { assert.equal(vHome, home); assert.equal(vVer, version); order.push('verify'); }
    }
  );
  assert.match(linkRes.message, /已连回主电脑/);
  assert.deepEqual(order, ['stop', 'start', 'verify']);

  const saved = await readHubLink(stateDir);
  assert.equal(saved.id, enrolledId);
  assert.deepEqual(saved.servers, ['http://192.168.1.50:4317', 'https://hub.example.ts.net:8443']);

  const linkedStatus = await managerStatus(context, { fetcher: offlineFetch });
  assert.equal(linkedStatus.hubLink.linked, true);
  assert.equal(linkedStatus.hubLink.token, undefined);
  assert.equal(JSON.stringify(linkedStatus.hubLink).includes(fakeSecret), false);

  // Also ensure direct saveHubLink with a different token never leaks.
  await saveHubLink(stateDir, { ...saved, token: 'another-secret-token' });
  const reloadedStatus = await managerStatus(context, { fetcher: offlineFetch });
  assert.equal(JSON.stringify(reloadedStatus.hubLink).includes('another-secret-token'), false);

  order.length = 0;
  const unlinkRes = await managerAction(
    { action: 'hub-unlink', confirmNetwork: true },
    context,
    {
      stopRunning: async () => { order.push('stop'); },
      run: async () => { order.push('start'); return { stdout: 'started' }; },
      verify: async () => { order.push('verify'); }
    }
  );
  assert.match(unlinkRes.message, /已断开/);
  assert.deepEqual(order, ['stop', 'start', 'verify']);
  assert.equal(await readHubLink(stateDir), null);
});
