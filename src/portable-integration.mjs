import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { desktopRuntimePath, installedDesktopRoot } from './native-desktop-runtime.mjs';

const exec = promisify(execFile);
const RUN_KEY_PATH = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
const RUN_VALUE_NAME = 'CodexRemote';
const ENTRY_SCRIPT = [
  "import fs from 'node:fs/promises';",
  "import path from 'node:path';",
  "import { fileURLToPath, pathToFileURL } from 'node:url';",
  "const home = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');",
  "const current = JSON.parse((await fs.readFile(path.join(home, 'current.json'), 'utf8')).replace(/^\\ufeff/, ''));",
  "if (!/^[a-f0-9]{20}$/.test(current?.version || '')) throw new Error('CodexRemote current.json 版本无效');",
  "await import(pathToFileURL(path.join(home, 'versions', current.version, 'app', 'native-cli-proxy.mjs')).href);",
  ''
].join('\n');

function normalizeWinPath(value) {
  return path.win32.normalize(String(value || '').trim().replace(/^"(.*)"$/, '$1'));
}

function isInsideHome(candidate, home) {
  const cleaned = normalizeWinPath(candidate);
  const resolvedHome = normalizeWinPath(path.resolve(home)).replace(/[\\]+$/, '') + '\\';
  return cleaned.toLowerCase().startsWith(resolvedHome.toLowerCase());
}

export function parseAutoStartExe(command) {
  const raw = String(command || '').trim();
  if (!raw) return '';
  if (raw.startsWith('"')) {
    const end = raw.indexOf('"', 1);
    return end > 1 ? raw.slice(1, end) : raw.slice(1);
  }
  return raw.split(/\s+/)[0] || '';
}

export function stableProxyPaths(home) {
  const resolvedHome = path.resolve(home);
  const stateDir = path.join(resolvedHome, 'state');
  return {
    home: resolvedHome,
    stateDir,
    shimPath: path.join(stateDir, 'codex-native-proxy.exe'),
    shimSourcePath: path.join(stateDir, 'codex-native-proxy.cs'),
    entryPath: path.join(stateDir, 'native-cli-proxy-entry.mjs'),
    configPath: path.join(stateDir, 'native-desktop-launch.json'),
    endpointFile: path.join(stateDir, 'native-desktop.json'),
    stableNode: path.join(resolvedHome, 'runtime', 'node.exe')
  };
}

export function systemIntegrationSuppressed(env = process.env) {
  return env.CODEX_RELAY_NO_DESKTOP_SHORTCUT === '1' || env.CODEX_RELAY_NO_AUTOSTART === '1';
}

export function shouldUpdateCodexCliPath(currentValue, home, { exists = existsSync, force = false } = {}) {
  if (force) return true;
  const cleaned = String(currentValue || '').trim().replace(/^"(.*)"$/, '$1').trim();
  if (!cleaned) return true;
  if (isInsideHome(cleaned, home)) return true;
  if (/[\\/]codex-native-proxy[^\\/]*\.exe$/i.test(cleaned) && !exists(cleaned)) return true;
  return false;
}

export function shouldUpdateAutoStart(currentValue, home, { exists = existsSync, force = false } = {}) {
  if (force) return true;
  const exePath = parseAutoStartExe(currentValue);
  if (!exePath) return true;
  if (isInsideHome(exePath, home)) return true;
  if (!exists(exePath)) return true;
  return false;
}

async function runPowerShell(command, { env = process.env, timeout = 10000 } = {}) {
  return exec(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', '[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false); ' + command],
    { windowsHide: true, timeout, encoding: 'utf8', env }
  );
}

async function writeAtomic(file, content, options = {}) {
  const temporary = file + '.' + process.pid + '.tmp';
  try {
    await fs.writeFile(temporary, content, options);
    await fs.rename(temporary, file);
  } finally {
    await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

export async function ensureStableNativeProxy(home, {
  appDir = path.dirname(fileURLToPath(import.meta.url)),
  nodePath,
  forceEnv = false,
  allowSystemChanges = !systemIntegrationSuppressed()
} = {}) {
  if (process.platform !== 'win32') return { proxyReady: false, reason: 'non-win32' };
  const paths = stableProxyPaths(home);
  await fs.mkdir(paths.stateDir, { recursive: true });

  const previousEntry = await fs.readFile(paths.entryPath, 'utf8').catch(() => null);
  if (previousEntry !== ENTRY_SCRIPT) {
    await writeAtomic(paths.entryPath, ENTRY_SCRIPT, 'utf8');
  }

  let desktopRoot, cliPath;
  try {
    desktopRoot = await installedDesktopRoot();
    cliPath = await desktopRuntimePath(desktopRoot);
  } catch {
    return { proxyReady: false, reason: 'codex-not-installed' };
  }

  const existingConfig = await fs.readFile(paths.configPath, 'utf8')
    .then(text => JSON.parse(text.replace(/^\ufeff/, '')))
    .catch(() => ({}));
  const nextConfig = {
    ...(existingConfig && typeof existingConfig === 'object' ? existingConfig : {}),
    cliPath,
    desktopRoot,
    endpointFile: paths.endpointFile
  };
  await writeAtomic(paths.configPath, JSON.stringify(nextConfig, null, 2), { mode: 0o600 });

  const shimNode = existsSync(paths.stableNode) ? paths.stableNode : (nodePath || process.execPath);
  const csharpString = value => '@"' + String(value).replaceAll('"', '""') + '"';
  const template = await fs.readFile(path.join(appDir, 'native-cli-shim.cs'), 'utf8');
  const source = template
    .replace('__NODE_PATH__', csharpString(shimNode))
    .replace('__PROXY_PATH__', csharpString(paths.entryPath))
    .replace('__CONFIG_PATH__', csharpString(paths.configPath));

  const unchanged = await fs.readFile(paths.shimSourcePath, 'utf8').then(prev => prev === source, () => false);
  const compiled = existsSync(paths.shimPath);
  if (!unchanged || !compiled) {
    const compiler = path.join(process.env.WINDIR || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
    const tempSource = path.join(paths.stateDir, 'codex-native-proxy.' + process.pid + '.cs');
    const tempExe = path.join(paths.stateDir, 'codex-native-proxy.' + process.pid + '.exe');
    let replaced = false;
    try {
      await fs.writeFile(tempSource, source, 'utf8');
      await exec(compiler, ['/nologo', '/codepage:65001', '/target:exe', '/optimize+', '/out:' + tempExe, tempSource], { windowsHide: true, timeout: 30000 });
      try {
        await fs.rename(tempExe, paths.shimPath);
        replaced = true;
      } catch (error) {
        if (existsSync(paths.shimPath) && ['EPERM', 'EBUSY', 'EACCES'].includes(error.code)) {
          replaced = false;
        } else {
          throw error;
        }
      }
      if (replaced) {
        await writeAtomic(paths.shimSourcePath, source, 'utf8');
      }
    } finally {
      for (const file of [tempSource, tempExe]) {
        await fs.unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
      }
    }
  }

  const checked = await exec(paths.shimPath, ['--version'], { windowsHide: true, timeout: 15000 });
  if (!/^codex(?:-cli)? /m.test(checked.stdout)) {
    throw new Error('固定路径原生 CLI 启动器验证失败。');
  }

  let envUpdated = false;
  let currentEnv = null;
  if (allowSystemChanges) {
    const { stdout } = await runPowerShell("$v=[Environment]::GetEnvironmentVariable('CODEX_CLI_PATH','User'); if($v){[Console]::Out.Write($v)}");
    currentEnv = stdout || '';
    if (shouldUpdateCodexCliPath(currentEnv, paths.home, { force: forceEnv })) {
      if (normalizeWinPath(currentEnv).toLowerCase() !== normalizeWinPath(paths.shimPath).toLowerCase()) {
        await runPowerShell("[Environment]::SetEnvironmentVariable('CODEX_CLI_PATH',$env:CODEX_REMOTE_SHIM_PATH,'User')", {
          env: { ...process.env, CODEX_REMOTE_SHIM_PATH: paths.shimPath }
        });
        envUpdated = true;
        currentEnv = paths.shimPath;
      }
    }
  }

  return { proxyReady: true, shimPath: paths.shimPath, envUpdated, currentEnv };
}

export async function ensureLoginAutoStart(home, {
  force = false,
  allowSystemChanges = !systemIntegrationSuppressed()
} = {}) {
  if (process.platform !== 'win32' || !allowSystemChanges) {
    return { autoStartReady: false, skipped: true };
  }
  const resolvedHome = path.resolve(home);
  const exePath = path.join(resolvedHome, 'CodexRemote.exe');
  if (!existsSync(exePath)) {
    return { autoStartReady: false, reason: 'launcher-missing' };
  }
  const command = `"${exePath}" --start-service`;
  const { stdout } = await runPowerShell(`$v=(Get-ItemProperty -Path '${RUN_KEY_PATH}' -Name '${RUN_VALUE_NAME}' -ErrorAction SilentlyContinue).${RUN_VALUE_NAME}; if($v){[Console]::Out.Write($v)}`);
  const current = stdout || '';
  let updated = false;
  if (shouldUpdateAutoStart(current, resolvedHome, { force }) && current.trim() !== command) {
    await runPowerShell(
      `$p='${RUN_KEY_PATH}'; if(-not (Test-Path -LiteralPath $p)){New-Item -Path $p -Force | Out-Null}; Set-ItemProperty -Path $p -Name '${RUN_VALUE_NAME}' -Value $env:CODEX_REMOTE_AUTOSTART_CMD`,
      { env: { ...process.env, CODEX_REMOTE_AUTOSTART_CMD: command } }
    );
    updated = true;
  }
  return { autoStartReady: true, updated, command };
}

export async function readPortableIntegrationStatus(home) {
  if (process.platform !== 'win32' || !home) return null;
  const paths = stableProxyPaths(home);
  const shimExists = existsSync(paths.shimPath);
  const script = `$cli=[Environment]::GetEnvironmentVariable('CODEX_CLI_PATH','User'); $run=(Get-ItemProperty -Path '${RUN_KEY_PATH}' -Name '${RUN_VALUE_NAME}' -ErrorAction SilentlyContinue).${RUN_VALUE_NAME}; @{cli=$cli;run=$run} | ConvertTo-Json -Compress`;
  const { stdout } = await runPowerShell(script, { timeout: 5000 });
  const parsed = JSON.parse((stdout || '{}').replace(/^\ufeff/, '').trim() || '{}');
  const cli = String(parsed.cli || '').trim();
  const run = String(parsed.run || '').trim();
  const directCodexReady = Boolean(
    shimExists && cli && normalizeWinPath(cli).toLowerCase() === normalizeWinPath(paths.shimPath).toLowerCase()
  );
  const runExe = parseAutoStartExe(run);
  const autoStartReady = Boolean(
    run && run.includes('--start-service') && runExe && isInsideHome(runExe, paths.home)
  );
  return { directCodexReady, autoStartReady, shimExists };
}

export async function ensurePortableIntegration(home, options = {}) {
  if (systemIntegrationSuppressed()) return { skipped: true };
  let proxy;
  try {
    proxy = await ensureStableNativeProxy(home, options);
  } catch (error) {
    proxy = { proxyReady: false, error: error.message };
  }
  let autoStart;
  try {
    autoStart = await ensureLoginAutoStart(home, {
      force: options.forceAutoStart === true,
      allowSystemChanges: options.allowSystemChanges
    });
  } catch (error) {
    autoStart = { autoStartReady: false, error: error.message };
  }
  return { proxy, autoStart };
}
