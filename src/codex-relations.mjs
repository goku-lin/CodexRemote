import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { RolloutReader, clipText } from './rollout.mjs';

const execFileAsync = promisify(execFile);

export function defaultCodexHome() {
  return process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
}

function safeParseJson(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  try { return JSON.parse(value); } catch { return null; }
}

function formatSubagentTitle(row) {
  const cleanPath = String(row.agent_path || '').replace(/^\/root\/+/i, '').trim();
  const nick = String(row.agent_nickname || '').trim();
  if (nick && cleanPath) return `${nick} · ${cleanPath}`;
  if (cleanPath) return cleanPath;
  if (nick) return nick;
  const rawTitle = String(row.title || '').trim();
  if (rawTitle) return clipText(rawTitle.split(/\r?\n/)[0], 60);
  const firstMsg = String(row.first_user_message || '').trim();
  if (firstMsg) return clipText(firstMsg.split(/\r?\n/)[0], 60);
  return String(row.id || '').slice(0, 8);
}

function toMs(ts) {
  const n = Number(ts);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return n > 1e12 ? n : n * 1000;
}

const GENERATED_LOCKFILES = new Set('.terraform.lock.hcl,bun.lock,bun.lockb,cargo.lock,composer.lock,deno.lock,flake.lock,gemfile.lock,go.sum,go.work.sum,gradle.lockfile,mix.lock,module.bazel.lock,npm-shrinkwrap.json,package-lock.json,package.resolved,packages.lock.json,pdm.lock,pipfile.lock,pixi.lock,pnpm-lock.yaml,podfile.lock,poetry.lock,pubspec.lock,uv.lock,yarn.lock'.split(','));
const GENERATED_FILE_RE = /(^zz_generated\.|\.generated\.|\.gen\.|\.(g|freezed)\.dart$|\.designer\.cs$|\.g(\.i)?\.cs$|\.pb\.((gw|validate)\.)?go$|\.connect\.go$|_easyjson\.go$|\.sql\.go$|_templ\.go$|\.twirp\.go$|_generated\.(go|h|rs|swift|dart)$|\.(pb|grpc)\.swift$|\.pb(grpc|enum|json|server)?\.dart$|_pb2(_grpc)?\.pyi?$|_pb\.(js|ts|d\.ts|rb)$|\.pb-c\.[ch]$|\.pb\.(cc|h)$|\.min\.(js|css)$|\.([cm]?js|jsx|d\.[cm]?ts|css)\.map$)/i;
const GENERATED_DIRS = new Set(['__generated__', '_generated', 'generated']);
const GENERATED_SNAPSHOT_RE = /ContextModelSnapshot\.cs$|(^|\/)meta\/(?:\d{4,}_snapshot|_journal)\.json$|(^|\/)\d{14}_[^/]+\/snapshot\.json$/;
const MOCK_FILE_RE = /(\.snap$|\.(mocks?|fixtures?|stubs?|fakes?)\.[^.]+$|_(mocks?|fakes?)\.go$)/i;
const MOCK_APPROVED_RE = /\.(approved|verified)\.(cs|csv|html|json|md|sql|txt|xml|ya?ml)$/;
const MOCK_PREFIX_RE = /^([Mm]ocks?|[Ff]ixtures?|[Ss]tubs?|[Ff]akes?)([-_.A-Z]|$)/;
const MOCK_TEST_FIXTURE_RE = /^test[-_]?fixtures?\.(?:[cm]?[jt]s|[jt]sx)$/i;
const MOCK_DIRS = new Set(['__fixtures__', '__mocks__', '__snapshots__', 'fakes', 'fixture', 'fixtures', 'mock', 'mocks', 'stubs', 'testdata', 'testfixtures']);
const TEST_FILE_RE = /(\.(test|spec|e2e|eval|stories)\.[^.]+$|\.(test|spec)-d\.[cm]?[jt]sx?$|\.(cy|story)\.[cm]?[jt]sx?$|_tests?\.[^.]+$|_spec\.(?!(mdx?|markdown|rst|adoc|txt)$)[^.]+$|^test_.+\.py$|^tests\.(py|rs)$|\.tftest\.(hcl|json)$|^conftest\.py$|^(vitest|jest)\.setup\.[^.]+$|\.bats$|\.feature$|\.robot$|\.tests\.ps1$)/i;
const TEST_JVM_CS_RE = /((Tests?|Spec)\.(java|kt|kts|scala|groovy|cs|php|swift|m)|Tests?\.mm)$/;
const TEST_CPP_EXT_RE = /\.(cc|cpp|cxx|mm|h|hpp)$/i;
const TEST_UNITTEST_RE = /_unittests?\.[^.]+$/i;
const TEST_CPP_NAME_RE = /Tests?\.(cc|cpp|cxx)$/;
const TEST_CPP_DIR_RE = /^(ut|ft|unittests|localtests)_/;
const TEST_BARE_JS_RE = /^(test|spec)\.([cm]?[jt]s|[jt]sx)$/i;
const TEST_SRC_DIR_RE = /(^|\/)src\/[a-z]\w*Test\/(?:(?:assets|groovy|java|kotlin|res|resources|scala)\/|AndroidManifest\.xml$)/;
const TEST_DIRS = new Set(['__tests__', '__test__', 'cypress', 'e2e', 'evals', 'spec', 'specs', 'test', 'tests']);
const TEST_DOTNET_DIR_RE = /\.(?:[A-Z][A-Za-z0-9]*)?Tests?$/;
const TEST_SWIFT_DIR_RE = /[^/]Tests\/.*\.(?:swift|mm?|h|plist)$/;
const DOCS_FILE_RE = /^(?:readme|changelog|contributing|authors|contributors|license|licence|copying|notice)$|\.(md|mdx|markdown|rst|adoc|txt)$/i;
const DOCS_LICENSE_RE = /^(?:LICEN[SC]E|Licen[sc]e|COPYING)[-_][\w-]+(?:\.\d+)*$/;
const DOCS_EXCLUDE_RE = /^(requirements.*|(dev|test)-requirements|constraints.*|CMakeLists|robots|llms)\.txt$/i;
const DOCS_EXCLUDE_PATH_RE = /(^|\/)requirements\/[^/]+\.txt$/i;

function isCppUnitTest(fileName, dirSegments) {
  return TEST_CPP_EXT_RE.test(fileName)
    ? (TEST_UNITTEST_RE.test(fileName) || dirSegments.includes('unittests') || (TEST_CPP_NAME_RE.test(fileName) && dirSegments.some(seg => TEST_CPP_DIR_RE.test(seg))))
    : false;
}

export function classifyChangedFileKind(filePath) {
  const normalized = String(filePath || '').replace(/\\/g, '/');
  const segments = normalized.split('/');
  const fileName = segments.pop() ?? '';
  const dirSegments = segments.map(seg => seg.toLowerCase());
  const hasDir = set => dirSegments.some(seg => set.has(seg));
  if (GENERATED_LOCKFILES.has(fileName.toLowerCase()) || GENERATED_FILE_RE.test(fileName) || fileName === 'wire_gen.go' || hasDir(GENERATED_DIRS)) return 'generated';
  if (MOCK_FILE_RE.test(fileName) || MOCK_APPROVED_RE.test(fileName) || MOCK_PREFIX_RE.test(fileName) || MOCK_TEST_FIXTURE_RE.test(fileName) || hasDir(MOCK_DIRS)) return 'mocks';
  if (TEST_FILE_RE.test(fileName) || TEST_JVM_CS_RE.test(fileName) || TEST_BARE_JS_RE.test(fileName) || hasDir(TEST_DIRS) || segments.some(seg => TEST_DOTNET_DIR_RE.test(seg)) || TEST_SRC_DIR_RE.test(normalized) || TEST_SWIFT_DIR_RE.test(normalized) || isCppUnitTest(fileName, dirSegments)) return 'tests';
  if (GENERATED_SNAPSHOT_RE.test(normalized)) return 'generated';
  if ((DOCS_FILE_RE.test(fileName) || DOCS_LICENSE_RE.test(fileName)) && !DOCS_EXCLUDE_RE.test(fileName) && !DOCS_EXCLUDE_PATH_RE.test(normalized)) return 'docs';
  return 'code';
}

export function summarizeDiffBreakdown(files = []) {
  const zero = () => ({ additions: 0, deletions: 0 });
  const breakdown = { code: zero(), tests: zero(), mocks: zero(), generated: zero(), docs: zero() };
  for (const file of files) {
    if (!file || !file.path) continue;
    const bucket = breakdown[classifyChangedFileKind(file.path)];
    bucket.additions += Number(file.additions) || 0;
    bucket.deletions += Number(file.deletions) || 0;
  }
  return breakdown;
}

function unquoteGitPath(raw) {
  let text = String(raw || '').trim();
  if (text.startsWith('"') && text.endsWith('"') && text.length >= 2) {
    text = text.slice(1, -1).replace(/\\(["\\tnr])/g, (_, ch) => ch === 't' ? '\t' : ch === 'n' ? '\n' : ch === 'r' ? '\r' : ch);
  }
  return text.replace(/^\.\//, '');
}

function parsePorcelainPath(raw) {
  const text = String(raw || '').trim();
  const renameIdx = text.indexOf(' -> ');
  if (renameIdx >= 0) return unquoteGitPath(text.slice(renameIdx + 4));
  return unquoteGitPath(text);
}

function countTextFileLines(fullPath, maxBytes = 200 * 1024) {
  try {
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    if (stat.size === 0) return 0;
    const buf = fs.readFileSync(fullPath);
    const probe = buf.subarray(0, Math.min(buf.length, 4096));
    if (probe.includes(0)) return null;
    const text = buf.toString('utf8');
    const lines = text.split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    return lines.length;
  } catch {
    return null;
  }
}

async function resolveGitTarget(cwd) {
  const target = String(cwd || '').trim();
  if (!target || !fs.existsSync(target)) return target;
  if (fs.existsSync(path.join(target, '.git'))) return target;
  try {
    const { stdout } = await execFileAsync('git', ['-C', target, 'rev-parse', '--is-inside-work-tree'], {
      windowsHide: true,
      timeout: 1000,
      maxBuffer: 16 * 1024
    });
    if (String(stdout || '').trim() === 'true') return target;
  } catch { /* check direct child repos */ }
  try {
    const children = fs.readdirSync(target, { withFileTypes: true })
      .filter(entry => entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules')
      .map(entry => entry.name)
      .filter(name => fs.existsSync(path.join(target, name, '.git')));
    if (children.length === 1) return path.join(target, children[0]);
    if (children.length > 1) {
      const preferred = ['game', 'app', 'src'];
      children.sort((a, b) => {
        const ia = preferred.indexOf(a.toLowerCase()), ib = preferred.indexOf(b.toLowerCase());
        if (ia !== -1 || ib !== -1) return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        return a.localeCompare(b);
      });
      return path.join(target, children[0]);
    }
  } catch { /* ignore unreadable dirs */ }
  return target;
}

export async function readGitSummary(cwd, fallbackBranch = null) {
  const rawTarget = String(cwd || '').trim();
  const hostName = os.hostname();
  const emptyBreakdown = summarizeDiffBreakdown([]);
  if (!rawTarget || !fs.existsSync(rawTarget)) {
    return { branch: fallbackBranch || null, changedFiles: [], totalFiles: 0, insertions: 0, deletions: 0, breakdown: emptyBreakdown, hostName };
  }
  const target = await resolveGitTarget(rawTarget);
  let branch = fallbackBranch || null;
  const statusEntries = [];
  const numstatByPath = new Map();
  let insertions = 0;
  let deletions = 0;
  try {
    const { stdout } = await execFileAsync('git', ['-C', target, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      windowsHide: true,
      timeout: 1500,
      maxBuffer: 64 * 1024
    });
    const name = String(stdout || '').trim();
    if (name) branch = name;
  } catch { /* not a git repo or git unavailable */ }
  try {
    const { stdout } = await execFileAsync('git', ['-C', target, 'status', '--porcelain'], {
      windowsHide: true,
      timeout: 1500,
      maxBuffer: 512 * 1024
    });
    for (const line of String(stdout || '').split(/\r?\n/)) {
      if (line.length < 4) continue;
      const status = line.slice(0, 2).trim() || 'M';
      const filePath = parsePorcelainPath(line.slice(3));
      if (!filePath) continue;
      statusEntries.push({ status, path: filePath });
      if (statusEntries.length >= 400) break;
    }
  } catch { /* ignore */ }
  try {
    let stdout = '';
    try {
      ({ stdout } = await execFileAsync('git', ['-C', target, 'diff', '--numstat', 'HEAD'], {
        windowsHide: true,
        timeout: 1500,
        maxBuffer: 512 * 1024
      }));
    } catch {
      ({ stdout } = await execFileAsync('git', ['-C', target, 'diff', '--numstat'], {
        windowsHide: true,
        timeout: 1500,
        maxBuffer: 512 * 1024
      }));
    }
    for (const line of String(stdout || '').split(/\r?\n/)) {
      const m = line.match(/^(\d+|-)\t(\d+|-)\t(.+)$/);
      if (!m) continue;
      const add = m[1] === '-' ? 0 : (Number(m[1]) || 0);
      const del = m[2] === '-' ? 0 : (Number(m[2]) || 0);
      let filePath = m[3].trim();
      if (filePath.includes(' => ')) {
        const braceMatch = filePath.match(/^(.*)\{[^}]* => ([^}]*)\}(.*)$/);
        filePath = braceMatch ? `${braceMatch[1]}${braceMatch[2]}${braceMatch[3]}`.replace(/\/+/g, '/') : filePath.split(' => ').pop();
      }
      filePath = unquoteGitPath(filePath);
      const prev = numstatByPath.get(filePath);
      numstatByPath.set(filePath, {
        additions: (prev?.additions || 0) + add,
        deletions: (prev?.deletions || 0) + del
      });
    }
  } catch { /* ignore */ }

  let untrackedCounted = 0;
  const allCountedFiles = [];
  const countedPaths = new Set();
  for (const [filePath, stat] of numstatByPath.entries()) {
    countedPaths.add(filePath);
    allCountedFiles.push({ path: filePath, additions: stat.additions, deletions: stat.deletions });
    insertions += stat.additions;
    deletions += stat.deletions;
  }

  const changedFiles = [];
  for (const entry of statusEntries) {
    const stat = numstatByPath.get(entry.path);
    let add = stat?.additions || 0;
    let del = stat?.deletions || 0;
    if (!stat && entry.status === '??' && untrackedCounted < 40) {
      untrackedCounted++;
      const fullPath = path.resolve(target, entry.path);
      if (isInsideDir(target, fullPath)) {
        const lines = countTextFileLines(fullPath);
        if (lines != null) {
          add = lines;
          if (!countedPaths.has(entry.path)) {
            countedPaths.add(entry.path);
            allCountedFiles.push({ path: entry.path, additions: add, deletions: 0 });
            insertions += add;
          }
        }
      }
    }
    changedFiles.push({
      status: entry.status,
      path: entry.path,
      additions: add,
      deletions: del,
      kind: classifyChangedFileKind(entry.path)
    });
  }

  // Ensure tracked files that appeared in numstat but were beyond statusEntries are still listed
  for (const [filePath, stat] of numstatByPath.entries()) {
    if (changedFiles.length >= 150) break;
    if (statusEntries.some(e => e.path === filePath)) continue;
    changedFiles.push({
      status: 'M',
      path: filePath,
      additions: stat.additions,
      deletions: stat.deletions,
      kind: classifyChangedFileKind(filePath)
    });
  }

  const breakdown = summarizeDiffBreakdown(allCountedFiles);
  return {
    branch,
    changedFiles: changedFiles.slice(0, 120),
    totalFiles: changedFiles.length,
    insertions,
    deletions,
    breakdown,
    hostName
  };
}

function normalizeRelativeGitPath(cwd, filePath) {
  if (!filePath) return null;
  const cleaned = String(filePath).replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleaned || cleaned.includes('\0')) throw new Error('无效的文件路径。');
  const resolved = path.resolve(cwd, cleaned);
  if (!isInsideDir(cwd, resolved)) throw new Error('文件路径超出工作目录范围。');
  return path.relative(path.resolve(cwd), resolved).replace(/\\/g, '/');
}

function buildUntrackedDiff(cwd, relPath, maxBytes) {
  const fullPath = path.resolve(cwd, relPath);
  if (!isInsideDir(cwd, fullPath)) return '';
  try {
    const stat = fs.statSync(fullPath);
    if (!stat.isFile() || stat.size > maxBytes) return '';
    const buf = fs.readFileSync(fullPath);
    if (buf.subarray(0, Math.min(buf.length, 4096)).includes(0)) return '';
    const text = buf.toString('utf8');
    const lines = text.split(/\r?\n/);
    if (lines.length && lines[lines.length - 1] === '') lines.pop();
    const header = `diff --git a/${relPath} b/${relPath}\nnew file mode 100644\n--- /dev/null\n+++ b/${relPath}\n@@ -0,0 +1,${lines.length} @@\n`;
    return header + lines.map(line => `+${line}`).join('\n');
  } catch {
    return '';
  }
}

function spawnBoundedGit(target, args, maxBytes, timeoutMs = 4500) {
  return new Promise((resolve, reject) => {
    const child = spawn('git', ['-C', target, ...args], {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore']
    });
    const chunks = [];
    let totalBytes = 0;
    let truncated = false;
    let settled = false;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (err) reject(err);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      truncated = true;
      try { child.kill(); } catch { /* ignore */ }
      finish(null, { output: Buffer.concat(chunks).toString('utf8').slice(0, maxBytes), truncated });
    }, timeoutMs);
    child.stdout.on('data', chunk => {
      if (truncated) return;
      if (totalBytes + chunk.length >= maxBytes) {
        const remain = Math.max(0, maxBytes - totalBytes);
        if (remain > 0) chunks.push(chunk.subarray(0, remain));
        totalBytes = maxBytes;
        truncated = true;
        try { child.stdout.destroy(); } catch { /* ignore */ }
        try { child.kill(); } catch { /* ignore */ }
        finish(null, { output: Buffer.concat(chunks).toString('utf8'), truncated: true });
        return;
      }
      chunks.push(chunk);
      totalBytes += chunk.length;
    });
    child.on('error', err => finish(err));
    child.on('close', code => {
      if (truncated || code === 0) {
        finish(null, { output: Buffer.concat(chunks).toString('utf8'), truncated });
      } else {
        finish(new Error(`git diff exited ${code}`));
      }
    });
  });
}

export async function readGitDiff(cwd, { filePath = null, maxBytes = 300_000 } = {}) {
  const rawTarget = String(cwd || '').trim();
  if (!rawTarget || !fs.existsSync(rawTarget)) {
    return { cwd: rawTarget, branch: null, filePath: filePath || null, diff: '', truncated: false };
  }
  const target = await resolveGitTarget(rawTarget);
  const safeRel = filePath ? normalizeRelativeGitPath(target, filePath) : null;
  let branch = null;
  try {
    const { stdout } = await execFileAsync('git', ['-C', target, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      windowsHide: true, timeout: 1500, maxBuffer: 64 * 1024
    });
    branch = String(stdout || '').trim() || null;
  } catch { /* ignore */ }
  let diff = '';
  let truncated = false;
  const tail = safeRel ? ['--', safeRel] : [];
  try {
    ({ output: diff, truncated } = await spawnBoundedGit(target, ['diff', 'HEAD', '--no-color', ...tail], maxBytes));
  } catch {
    try {
      ({ output: diff, truncated } = await spawnBoundedGit(target, ['diff', '--no-color', ...tail], maxBytes));
    } catch { diff = ''; truncated = false; }
  }
  if (!diff && safeRel) {
    diff = buildUntrackedDiff(target, safeRel, maxBytes);
    truncated = Buffer.byteLength(diff, 'utf8') > maxBytes;
    if (truncated) diff = diff.slice(0, maxBytes);
  }
  return { cwd: target, branch, filePath: safeRel, diff, truncated };
}

function isInsideDir(baseDir, candidatePath) {
  const resolvedBase = path.resolve(baseDir);
  const resolvedCandidate = path.resolve(candidatePath);
  const rel = path.relative(resolvedBase, resolvedCandidate);
  return Boolean(rel && !rel.startsWith('..') && !path.isAbsolute(rel));
}

export async function readCodexThreadRelations(threadId, { codexHome = defaultCodexHome(), cwd = '', includeGit = true } = {}) {
  const empty = {
    threadId: threadId || '',
    cwd: cwd || '',
    branch: null,
    changedFiles: [],
    totalFiles: 0,
    insertions: 0,
    deletions: 0,
    breakdown: summarizeDiffBreakdown([]),
    hostName: os.hostname(),
    gitLoaded: false,
    parentThreadId: null,
    subagents: [],
    sideChats: []
  };
  if (!codexHome) return empty;
  const dbPath = path.join(codexHome, 'state_5.sqlite');
  let parentRow = null;
  const subagents = [];
  const sideChats = [];

  if (threadId && fs.existsSync(dbPath)) {
    let db = null;
    try {
      db = new DatabaseSync(dbPath, { open: true, readOnly: true });
      parentRow = db.prepare(
        'SELECT id, cwd, git_branch, model, reasoning_effort, attached_thread_parent_id FROM threads WHERE id = ?'
      ).get(threadId) || null;

      const subRows = db.prepare(
        'SELECT id, title, first_user_message, source, agent_nickname, agent_role, agent_path, model, created_at, updated_at, archived, rollout_path FROM threads WHERE source LIKE ? ORDER BY updated_at DESC LIMIT 80'
      ).all(`%${threadId}%`);

      for (const row of subRows) {
        const parsed = safeParseJson(row.source);
        const spawn = parsed?.subagent?.thread_spawn;
        if (!spawn || spawn.parent_thread_id !== threadId) continue;
        const rolloutPath = row.rollout_path ? String(row.rollout_path) : '';
        const hasTranscript = Boolean(rolloutPath && isInsideDir(codexHome, rolloutPath) && fs.existsSync(rolloutPath));
        subagents.push({
          id: row.id,
          nickname: row.agent_nickname || '',
          role: row.agent_role || '',
          agentPath: row.agent_path || '',
          title: formatSubagentTitle(row),
          model: row.model || '',
          status: row.archived ? 'archived' : 'completed',
          createdAt: toMs(row.created_at),
          updatedAt: toMs(row.updated_at),
          archived: Boolean(row.archived),
          hasTranscript
        });
      }

      const attachedRows = db.prepare(
        'SELECT id, title, updated_at, archived FROM threads WHERE attached_thread_parent_id = ? ORDER BY updated_at DESC LIMIT 30'
      ).all(threadId);
      for (const row of attachedRows) {
        sideChats.push({
          id: row.id,
          title: String(row.title || '').trim() || String(row.id).slice(0, 8),
          status: row.archived ? 'archived' : 'completed',
          updatedAt: toMs(row.updated_at)
        });
      }
    } catch {
      /* ignore sqlite read failures cleanly */
    } finally {
      try { db?.close(); } catch { /* ignore */ }
    }
  }

  const resolvedCwd = cwd || parentRow?.cwd || '';
  const git = includeGit
    ? await readGitSummary(resolvedCwd, parentRow?.git_branch || null)
    : { branch: parentRow?.git_branch || null, changedFiles: [], totalFiles: 0, insertions: 0, deletions: 0, breakdown: null, hostName: os.hostname() };
  return {
    threadId: threadId || '',
    cwd: resolvedCwd,
    branch: git.branch,
    changedFiles: git.changedFiles,
    totalFiles: git.totalFiles ?? git.changedFiles.length,
    insertions: git.insertions || 0,
    deletions: git.deletions || 0,
    breakdown: git.breakdown || null,
    hostName: git.hostName || os.hostname(),
    gitLoaded: Boolean(includeGit),
    parentThreadId: parentRow?.attached_thread_parent_id || null,
    subagents,
    sideChats
  };
}

export async function readCodexSubagentTranscript(subagentId, { parentThreadId = null, codexHome = defaultCodexHome() } = {}) {
  if (!subagentId || !codexHome) return null;
  const dbPath = path.join(codexHome, 'state_5.sqlite');
  if (!fs.existsSync(dbPath)) return null;

  let row = null;
  let db = null;
  try {
    db = new DatabaseSync(dbPath, { open: true, readOnly: true });
    row = db.prepare(
      'SELECT id, title, first_user_message, source, agent_nickname, agent_role, agent_path, model, created_at, updated_at, archived, rollout_path FROM threads WHERE id = ?'
    ).get(subagentId) || null;
  } catch {
    return null;
  } finally {
    try { db?.close(); } catch { /* ignore */ }
  }
  if (!row) return null;

  const parsed = safeParseJson(row.source);
  const spawn = parsed?.subagent?.thread_spawn;
  if (!spawn) return null;
  if (parentThreadId && spawn.parent_thread_id !== parentThreadId) return null;

  const rolloutPath = row.rollout_path ? String(row.rollout_path) : '';
  if (!rolloutPath || !isInsideDir(codexHome, rolloutPath) || !fs.existsSync(rolloutPath)) {
    return {
      id: row.id,
      title: formatSubagentTitle(row),
      nickname: row.agent_nickname || '',
      role: row.agent_role || '',
      agentPath: row.agent_path || '',
      model: row.model || '',
      createdAt: toMs(row.created_at),
      updatedAt: toMs(row.updated_at),
      items: []
    };
  }

  const reader = new RolloutReader(20);
  const result = await reader.read([rolloutPath]);
  const items = (result.items || []).slice(-120).map(item => {
    if (item.role === 'user' || item.role === 'assistant') {
      return {
        id: item.id || '',
        type: item.role === 'user' ? 'user_message' : 'assistant_message',
        text: clipText(item.text || '', 12_000),
        at: item.at || 0
      };
    }
    if (item.role === 'process') {
      const label = item.kind === 'commandExecution'
        ? clipText(item.command || '命令执行', 220)
        : item.kind === 'fileChange'
          ? `修改 ${(item.changes || []).map(c => path.basename(String(c.path || ''))).filter(Boolean).join(', ') || '文件'}`
          : item.name || item.title || item.kind || '工具调用';
      return {
        id: item.id || '',
        type: item.kind === 'commandExecution' ? 'command' : item.kind === 'fileChange' ? 'file_change' : 'tool',
        title: String(label),
        output: clipText(item.output || item.text || '', 2000),
        at: item.at || 0
      };
    }
    return null;
  }).filter(Boolean);

  return {
    id: row.id,
    title: formatSubagentTitle(row),
    nickname: row.agent_nickname || '',
    role: row.agent_role || '',
    agentPath: row.agent_path || '',
    model: row.model || '',
    createdAt: toMs(row.created_at),
    updatedAt: toMs(row.updated_at),
    items
  };
}

function extractMessagesFromEvents(events = []) {
  const messages = [];
  const touched = new Set();
  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    if (event.type === 'user_message' && event.text) {
      messages.push({ role: 'user', text: String(event.text).trim() });
      continue;
    }
    if (event.type === 'codex' && event.message?.method === 'item/completed') {
      const item = event.message.params?.item;
      if (!item) continue;
      if (item.type === 'userMessage') {
        const text = String(item.text || (item.content || []).map(p => p?.text || '').join('')).trim();
        if (text) messages.push({ role: 'user', text });
      } else if (item.type === 'agentMessage') {
        const text = String(item.text || (item.content || []).map(p => p?.text || '').join('')).trim();
        if (text) messages.push({ role: 'assistant', text });
      } else if (item.type === 'fileChange' && Array.isArray(item.changes)) {
        for (const ch of item.changes) {
          if (ch?.path && touched.size < 40) touched.add(String(ch.path));
        }
      }
    }
  }
  return { messages, touchedFiles: [...touched] };
}

function groupMessagesIntoTurns(messages = []) {
  const turns = [];
  let current = null;
  for (const msg of messages) {
    if (!msg || !msg.text) continue;
    const clipped = clipText(msg.text, 6000);
    if (msg.role === 'user') {
      if (current) turns.push(current);
      current = { user: clipped, assistants: [] };
    } else if (msg.role === 'assistant') {
      if (!current) current = { user: '', assistants: [] };
      current.assistants.push(clipped);
    }
  }
  if (current) turns.push(current);
  return turns;
}

function formatTurnBlock(turn, { label = '' } = {}) {
  const lines = [];
  if (turn.user) {
    lines.push(label ? `### ${label}` : '### 用户', turn.user);
  }
  if (turn.assistants?.length) {
    lines.push('### 助手', turn.assistants.join('\n\n'));
  }
  return lines.join('\n\n');
}

export async function buildCodexHandoffPrompt({
  threadId = null,
  title = '',
  cwd = '',
  fallbackEvents = [],
  maxTurns = 12,
  extraInstruction = '',
  codexHome = defaultCodexHome(),
  maxChars = 60_000
} = {}) {
  let messages = [];
  let touchedFiles = [];

  if (threadId && codexHome) {
    const dbPath = path.join(codexHome, 'state_5.sqlite');
    if (fs.existsSync(dbPath)) {
      let rolloutPath = '';
      let db = null;
      try {
        db = new DatabaseSync(dbPath, { open: true, readOnly: true });
        const row = db.prepare('SELECT rollout_path FROM threads WHERE id = ?').get(threadId);
        rolloutPath = row?.rollout_path ? String(row.rollout_path) : '';
      } catch {
        rolloutPath = '';
      } finally {
        try { db?.close(); } catch { /* ignore */ }
      }
      if (rolloutPath && isInsideDir(codexHome, rolloutPath) && fs.existsSync(rolloutPath)) {
        try {
          const reader = new RolloutReader(200);
          const result = await reader.read([rolloutPath]);
          const touched = new Set();
          for (const item of result.items || []) {
            if (item.role === 'user' && item.text) {
              messages.push({ role: 'user', text: String(item.text).trim() });
            } else if (item.role === 'assistant' && item.text) {
              messages.push({ role: 'assistant', text: String(item.text).trim() });
            } else if (item.role === 'process' && item.kind === 'fileChange' && Array.isArray(item.changes)) {
              for (const ch of item.changes) {
                if (ch?.path && touched.size < 40) touched.add(String(ch.path));
              }
            }
          }
          touchedFiles = [...touched];
        } catch {
          messages = [];
          touchedFiles = [];
        }
      }
    }
  }

  if (!messages.length && Array.isArray(fallbackEvents) && fallbackEvents.length) {
    const fb = extractMessagesFromEvents(fallbackEvents);
    messages = fb.messages;
    if (!touchedFiles.length) touchedFiles = fb.touchedFiles;
  }

  const allTurns = groupMessagesIntoTurns(messages);
  const totalTurns = allTurns.length;
  const keepAll = maxTurns === 'all' || String(maxTurns).toLowerCase() === 'all';
  const limit = keepAll ? totalTurns : Math.max(1, Math.min(100, Number(maxTurns) || 12));

  let firstTurn = null;
  let recentTurns = [];
  if (totalTurns > 0) {
    if (keepAll || totalTurns <= limit) {
      recentTurns = allTurns.slice();
    } else {
      firstTurn = allTurns[0].user ? { user: allTurns[0].user, assistants: [] } : null;
      recentTurns = allTurns.slice(-limit);
    }
  }

  const defaultTask = '请基于以上 Codex 对话上下文和当前工作区文件现状，承接未完成的工作继续推进；动手前先简要核对工作区代码现状。';
  const instruction = String(extraInstruction || '').trim() || defaultTask;
  const footer = `[接手要求]\n${instruction}`;
  const filesSection = touchedFiles.length
    ? `## 已涉及改动文件\n${touchedFiles.map(f => `- \`${f}\``).join('\n')}`
    : '';
  const initialBlock = firstTurn ? formatTurnBlock(firstTurn, { label: '最初需求' }) : '';

  const buildText = (turnsToInclude) => {
    const includedTurns = turnsToInclude.length + (firstTurn ? 1 : 0);
    const scopeLine = totalTurns === 0
      ? '暂无历史轮次'
      : includedTurns >= totalTurns
        ? `共 ${totalTurns} 轮`
        : `共 ${totalTurns} 轮，已附最初需求及最近 ${turnsToInclude.length} 轮`;
    const headerLines = [
      '[来自 Codex 对话的单向交接]',
      title ? `- 原对话标题：${title}` : null,
      cwd ? `- 原工作目录：${cwd}` : null,
      `- 对话范围：${scopeLine}`
    ].filter(Boolean);
    const sections = [headerLines.join('\n')];
    if (filesSection) sections.push(filesSection);
    if (initialBlock) sections.push(initialBlock);
    if (turnsToInclude.length) {
      sections.push('## 对话上下文\n\n' + turnsToInclude.map(t => formatTurnBlock(t)).join('\n\n---\n\n'));
    }
    sections.push(footer);
    return { text: sections.join('\n\n'), includedTurns: Math.min(totalTurns, includedTurns) };
  };

  let activeTurns = recentTurns.slice();
  let built = buildText(activeTurns);
  while (built.text.length > maxChars && activeTurns.length > 1) {
    activeTurns.shift();
    built = buildText(activeTurns);
  }
  if (built.text.length > maxChars) {
    const fixedHeader = [
      '[来自 Codex 对话的单向交接]',
      title ? `- 原对话标题：${title}` : null,
      cwd ? `- 原工作目录：${cwd}` : null,
      `- 对话范围：共 ${totalTurns} 轮（内容已按预算裁剪）`
    ].filter(Boolean).join('\n');
    const tail = `\n\n${footer}`;
    const budget = Math.max(200, maxChars - fixedHeader.length - tail.length - 4);
    const mid = [filesSection, initialBlock, activeTurns.length ? formatTurnBlock(activeTurns[0]) : ''].filter(Boolean).join('\n\n');
    built = {
      text: `${fixedHeader}\n\n${clipText(mid, budget)}${tail}`,
      includedTurns: Math.min(totalTurns, activeTurns.length + (firstTurn ? 1 : 0))
    };
  }

  return {
    prompt: built.text,
    includedTurns: built.includedTurns,
    totalTurns,
    touchedFiles
  };
}
