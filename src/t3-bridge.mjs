import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { promisify } from 'node:util';
import { readGitSummary, readGitDiff } from './codex-relations.mjs';

const execFileAsync = promisify(execFile);
const DEFAULT_PORT = 3773;
const DAY_MS = 24 * 60 * 60 * 1000;
const TOKEN_RENEW_BUFFER_MS = 3 * DAY_MS;
const IMAGE_EXTENSIONS = new Map([
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.gif', 'image/gif']
]);
const PROVIDER_LABELS = {
  antigravity: 'Antigravity',
  claudeAgent: 'Claude Code',
  codex: 'Codex',
  pi: 'Pi',
  opencode: 'OpenCode',
  cursor: 'Cursor',
  githubCopilot: 'GitHub Copilot',
  fx: 'FX',
  kiro: 'Kiro',
  muse: 'Muse'
};
const VALID_DECISIONS = new Set(['accept', 'acceptForSession', 'acceptAlways', 'decline', 'cancel']);
const SAFE_ATTACHMENT_ID = /^[A-Za-z0-9._-]{4,160}$/;

function clip(value, max = 2000) {
  if (value == null) return '';
  const text = String(value);
  return text.length > max ? `${text.slice(0, max)}\n…（内容已截断）` : text;
}

function safeJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function deriveTitle(text) {
  const clean = String(text || '').trim().replace(/\s+/g, ' ');
  if (!clean) return '新对话';
  const chars = [...clean];
  return chars.length > 42 ? `${chars.slice(0, 42).join('')}…` : clean;
}

function extractRpcError(cause) {
  if (!cause) return 'T3 请求失败';
  if (typeof cause === 'string') return cause;
  const text = JSON.stringify(cause);
  try {
    const queue = [cause];
    while (queue.length) {
      const cur = queue.shift();
      if (!cur || typeof cur !== 'object') continue;
      if (typeof cur.message === 'string' && cur.message.trim()) return cur.message.trim();
      if (typeof cur.error === 'string' && cur.error.trim()) return cur.error.trim();
      if (typeof cur.defect === 'string' && cur.defect.trim()) return cur.defect.trim();
      for (const key of ['error', 'defect', 'cause', 'failure', 'reason', 'left', 'right']) {
        if (cur[key] && typeof cur[key] === 'object') queue.push(cur[key]);
      }
    }
  } catch { /* fall through */ }
  return clip(text, 280);
}

function parseTimestamp(value) {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return 0;
}

function normalizeAttachments(list) {
  if (!Array.isArray(list)) return [];
  return list.map(att => ({
    id: att?.id || '',
    type: att?.type || 'image',
    name: att?.name || '附件',
    mimeType: att?.mimeType || 'application/octet-stream',
    sizeBytes: Number(att?.sizeBytes) || 0
  })).filter(att => att.id);
}

export function defaultRunT3(command) {
  const options = { windowsHide: true, timeout: 15000, maxBuffer: 65536 };
  if (process.platform === 'win32') {
    return execFileAsync(
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-Command',
        '$a = @((ConvertFrom-Json -InputObject $env:T3_BRIDGE_ARGS)); & t3 @a; exit $LASTEXITCODE'
      ],
      { ...options, env: { ...process.env, T3_BRIDGE_ARGS: JSON.stringify(command) } }
    );
  }
  return execFileAsync('t3', command, options);
}

export function normalizeCatalog(config) {
  const instanceConfigs = config?.settings?.providerInstances || {};
  const providers = [];
  for (const provider of config?.providers || []) {
    if (!provider || provider.status === 'disabled') continue;
    const models = Array.isArray(provider.models) ? provider.models : [];
    if (!models.length) continue;
    const instanceId = provider.instanceId || provider.id || provider.provider || '';
    if (!instanceId) continue;
    const meta = instanceConfigs[instanceId] || {};
    const name = meta.displayName
      || provider.displayName
      || provider.label
      || provider.name
      || PROVIDER_LABELS[instanceId]
      || PROVIDER_LABELS[meta.driver]
      || instanceId;
    const seenSlash = new Set();
    const slashCommands = [];
    for (const cmd of Array.isArray(provider.slashCommands) ? provider.slashCommands : []) {
      const cmdName = String(cmd?.name || '').trim().replace(/^\/+/, '');
      if (!cmdName || cmdName.startsWith('__') || seenSlash.has(cmdName)) continue;
      seenSlash.add(cmdName);
      slashCommands.push({
        name: cmdName,
        description: String(cmd?.description || '').trim().slice(0, 140),
        ...(cmd?.argumentHint ? { argumentHint: String(cmd.argumentHint).trim().slice(0, 60) } : {})
      });
    }
    const seenSkills = new Set();
    const skills = [];
    for (const sk of Array.isArray(provider.skills) ? provider.skills : []) {
      const skName = String(sk?.name || '').trim();
      if (!skName || seenSkills.has(skName)) continue;
      seenSkills.add(skName);
      skills.push({
        name: skName,
        description: String(sk?.description || '').trim().slice(0, 140)
      });
    }
    providers.push({
      instanceId,
      name,
      status: provider.status || 'ready',
      slashCommands,
      skills,
      models: models.map(model => ({
        slug: String(model.slug || ''),
        name: String(model.name || model.slug || ''),
        isDefault: Boolean(model.isDefault),
        options: (model.capabilities?.optionDescriptors || [])
          .filter(desc => desc && desc.id && Array.isArray(desc.options) && desc.options.length > 0)
          .map(desc => ({
            id: desc.id,
            label: desc.label || desc.id,
            type: desc.type || 'select',
            options: desc.options.map(opt => ({
              id: String(opt.id),
              label: String(opt.label || opt.id),
              isDefault: Boolean(opt.isDefault)
            }))
          }))
      })).filter(model => model.slug)
    });
  }
  return {
    providers,
    runtimeModes: [
      { id: 'full-access', label: '完全权限' },
      { id: 'auto', label: '自动执行' },
      { id: 'approval-required', label: '需要审批' }
    ],
    interactionModes: [
      { id: 'default', label: '默认模式' },
      { id: 'plan', label: '规划模式' }
    ]
  };
}

export function normalizeProject(project) {
  if (!project || project.deletedAt != null || project.archivedAt != null) return null;
  const workspaceRoot = String(project.workspaceRoot || '');
  return {
    id: project.id,
    title: project.title || path.basename(workspaceRoot) || '未命名项目',
    workspaceRoot,
    pinnedAt: project.pinnedAt || null,
    updatedAt: project.updatedAt || project.createdAt || null,
    defaultModelSelection: project.defaultModelSelection || null
  };
}

export function normalizeThreadSummary(thread, { allowArchived = false, allowSubagent = false, allowSideChat = false } = {}) {
  if (!thread || !thread.id) return null;
  if (thread.deletedAt != null) return null;
  if (!allowArchived && thread.archivedAt != null) return null;
  if (!allowSubagent && thread.lineage?.relationshipToParent === 'subagent') return null;
  if (!allowSideChat && thread.lineage?.sideChat === true) return null;
  return {
    id: thread.id,
    projectId: thread.projectId || '',
    title: thread.title || '未命名对话',
    providerInstanceId: thread.providerInstanceId || thread.modelSelection?.instanceId || '',
    modelSelection: thread.modelSelection || null,
    runtimeMode: thread.runtimeMode || 'full-access',
    interactionMode: thread.interactionMode || 'default',
    status: thread.status || 'idle',
    activeRunId: thread.activeRunId || null,
    pendingRequest: Boolean(thread.pendingRuntimeRequest),
    lastError: thread.lastError || null,
    lastErrorClass: thread.lastErrorClass || null,
    limitRecovery: thread.limitRecovery || null,
    pinnedAt: thread.pinnedAt || null,
    settledAt: thread.settledAt || null,
    settledOverride: thread.settledOverride || null,
    settled: Boolean(thread.settledAt || thread.settledOverride === 'settled'),
    workingSince: thread.activityRunStartedAt || thread.latestRunStartedAt || null,
    lineage: thread.lineage ? {
      parentThreadId: thread.lineage.parentThreadId || null,
      relationshipToParent: thread.lineage.relationshipToParent || null,
      rootThreadId: thread.lineage.rootThreadId || null,
      sideChat: Boolean(thread.lineage.sideChat)
    } : null,
    branch: thread.branch || null,
    updatedAt: thread.updatedAt || thread.createdAt || null,
    latestUserMessageAt: thread.latestUserMessageAt || null,
    createdAt: thread.createdAt || null,
    itemCount: thread.visibleItemCount ?? thread.itemCount ?? 0
  };
}

function sortByPinnedAndTime(a, b) {
  const ap = a.pinnedAt ? 1 : 0;
  const bp = b.pinnedAt ? 1 : 0;
  if (ap !== bp) return bp - ap;
  return parseTimestamp(b.updatedAt || b.createdAt) - parseTimestamp(a.updatedAt || a.createdAt);
}

export function normalizeShell(shell) {
  const projects = (shell?.projects || []).map(normalizeProject).filter(Boolean).sort(sortByPinnedAndTime);
  const rawThreads = shell?.threads || [];
  const threads = rawThreads.map(t => normalizeThreadSummary(t)).filter(Boolean).sort(sortByPinnedAndTime);
  const sideChats = rawThreads
    .filter(t => t && t.deletedAt == null && t.archivedAt == null && t.lineage?.sideChat === true)
    .map(t => normalizeThreadSummary(t, { allowSideChat: true }))
    .filter(Boolean)
    .sort(sortByPinnedAndTime);
  const subagents = rawThreads
    .filter(t => t && t.deletedAt == null && t.lineage?.relationshipToParent === 'subagent')
    .map(t => normalizeThreadSummary(t, { allowArchived: true, allowSubagent: true }))
    .filter(Boolean)
    .sort(sortByPinnedAndTime);
  return {
    snapshotSequence: shell?.snapshotSequence ?? null,
    projects,
    threads,
    sideChats,
    subagents
  };
}

function normalizeTurnItem(item) {
  if (!item || typeof item !== 'object') return null;
  const type = item.type || item.kind || 'activity';
  const base = {
    id: item.id || '',
    runId: item.runId || null,
    status: item.status || 'completed',
    startedAt: item.startedAt || null,
    completedAt: item.completedAt || null,
    at: item.updatedAt || item.startedAt || item.completedAt || null
  };
  if (type === 'user_message') {
    return {
      ...base,
      messageId: item.messageId || item.id,
      type: 'user_message',
      text: String(item.text || ''),
      attachments: normalizeAttachments(item.attachments),
      at: item.startedAt || item.updatedAt || null
    };
  }
  if (type === 'assistant_message') {
    return {
      ...base,
      messageId: item.messageId || item.id,
      type: 'assistant_message',
      text: String(item.text || ''),
      streaming: Boolean(item.streaming),
      at: item.updatedAt || item.startedAt || null
    };
  }
  if (type === 'command_execution') {
    return {
      ...base,
      type: 'command',
      title: item.title || '执行命令',
      command: clip(item.input, 1000),
      output: clip(item.output, 4000),
      exitCode: item.exitCode ?? null,
      at: item.startedAt || item.updatedAt || null
    };
  }
  if (type === 'file_change') {
    return {
      ...base,
      type: 'file_change',
      title: item.title || '修改文件',
      fileName: String(item.fileName || ''),
      additions: item.additions ?? null,
      deletions: item.deletions ?? null,
      diff: item.diff ? clip(item.diff, 4000) : null,
      at: item.startedAt || item.updatedAt || null
    };
  }
  if (type === 'dynamic_tool') {
    const rawInput = typeof item.input === 'string' ? item.input : JSON.stringify(item.input ?? '');
    return {
      ...base,
      type: 'tool',
      toolName: String(item.toolName || 'Tool'),
      title: String(item.title || item.toolName || '工具调用'),
      input: clip(rawInput, 600),
      at: item.startedAt || item.updatedAt || null
    };
  }
  if (type === 'reasoning') {
    return {
      ...base,
      type: 'reasoning',
      text: clip(item.text || '', 2000),
      streaming: Boolean(item.streaming),
      at: item.startedAt || item.updatedAt || null
    };
  }
  if (type === 'todo_list') {
    return {
      ...base,
      type: 'todo_list',
      steps: safeJsonArray(item.steps),
      at: item.startedAt || item.updatedAt || null
    };
  }
  if (type === 'checkpoint') {
    return {
      ...base,
      type: 'checkpoint',
      files: safeJsonArray(item.files),
      at: item.completedAt || item.updatedAt || null
    };
  }
  if (item.text || item.title) {
    return {
      ...base,
      type: 'activity',
      title: String(item.title || type),
      text: clip(item.text || '', 1000)
    };
  }
  return null;
}

function normalizeMessageFallback(message) {
  if (!message || !['user', 'assistant'].includes(message.role)) return null;
  return {
    id: message.id,
    messageId: message.id,
    type: message.role === 'user' ? 'user_message' : 'assistant_message',
    runId: message.runId || null,
    text: String(message.text || ''),
    attachments: normalizeAttachments(message.attachments),
    streaming: Boolean(message.streaming),
    status: message.streaming ? 'running' : 'completed',
    at: message.updatedAt || message.createdAt || null
  };
}

export function projectionSignature(projection) {
  const t = projection?.thread || {};
  const items = Array.isArray(projection?.items) ? projection.items : [];
  let textLen = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it) continue;
    textLen += String(it.text || '').length + String(it.output || '').length;
  }
  const last = items.length ? items[items.length - 1] : null;
  const lastLen = last ? (String(last.text || '').length + String(last.output || '').length) : 0;
  const reqIds = Array.isArray(projection?.pendingRequests)
    ? projection.pendingRequests.map(r => r?.id || '').join(',')
    : '';
  const lr = t.limitRecovery || {};
  const ul = projection?.usageLimit || {};
  return [
    t.id || '',
    t.updatedAt || '',
    t.status || '',
    t.activeRunId || '',
    t.lastError || '',
    t.pendingRequest ? 1 : 0,
    lr.autoResume ? 1 : 0,
    lr.runId || '',
    items.length,
    textLen,
    last?.id || '',
    last?.status || '',
    last?.streaming ? 1 : 0,
    lastLen,
    reqIds,
    ul.runId || '',
    ul.resetAt || ''
  ].join('|');
}

export function normalizeProjection(projection) {
  const thread = normalizeThreadSummary(projection?.thread, { allowArchived: true, allowSubagent: true });
  let items = [];
  const rawVisible = Array.isArray(projection?.visibleTurnItems) && projection.visibleTurnItems.length
    ? projection.visibleTurnItems
    : null;
  if (rawVisible) {
    items = [...rawVisible]
      .sort((a, b) => (a.position ?? a.item?.ordinal ?? 0) - (b.position ?? b.item?.ordinal ?? 0))
      .map(entry => normalizeTurnItem(entry?.item || entry))
      .filter(Boolean);
  } else if (Array.isArray(projection?.turnItems) && projection.turnItems.length) {
    items = [...projection.turnItems]
      .sort((a, b) => (a.ordinal ?? 0) - (b.ordinal ?? 0))
      .map(normalizeTurnItem)
      .filter(Boolean);
  } else if (Array.isArray(projection?.messages) && projection.messages.length) {
    items = [...projection.messages]
      .sort((a, b) => parseTimestamp(a.createdAt) - parseTimestamp(b.createdAt))
      .map(normalizeMessageFallback)
      .filter(Boolean);
  }

  const nodesById = new Map((projection?.nodes || []).map(node => [node.id, node]));
  const itemsByNodeId = new Map();
  for (const entry of projection?.turnItems || []) {
    const it = entry?.item || entry;
    if (it?.nodeId && !itemsByNodeId.has(it.nodeId)) itemsByNodeId.set(it.nodeId, it);
  }

  const pendingRequests = (projection?.runtimeRequests || [])
    .filter(req => req && req.status === 'pending')
    .map(req => {
      const node = nodesById.get(req.nodeId);
      const item = itemsByNodeId.get(req.nodeId);
      const title = item?.title || node?.title || node?.payload?.title || '';
      const detail = item?.input || item?.text || node?.payload?.command || node?.payload?.detail || node?.payload?.prompt || '';
      const rawQuestions = Array.isArray(item?.questions)
        ? item.questions
        : Array.isArray(node?.payload?.questions) ? node.payload.questions : null;
      const questions = rawQuestions
        ? rawQuestions.map((q, idx) => ({
            id: String(q?.id || String(idx)),
            header: q?.header ? String(q.header) : '',
            question: String(q?.question || q?.title || q?.text || ''),
            multiSelect: Boolean(q?.multiSelect),
            isSecret: Boolean(q?.isSecret),
            options: Array.isArray(q?.options)
              ? q.options.map(opt => typeof opt === 'string'
                  ? { label: opt, description: '' }
                  : { label: String(opt?.label || opt?.value || ''), description: String(opt?.description || '') })
                .filter(opt => opt.label)
              : []
          }))
        : null;
      return {
        id: req.id,
        nodeId: req.nodeId || null,
        kind: req.kind || 'permission',
        status: req.status,
        responseCapability: req.responseCapability || null,
        createdAt: req.createdAt || null,
        title: title ? String(title) : '',
        detail: detail ? clip(typeof detail === 'string' ? detail : JSON.stringify(detail), 1200) : '',
        ...(questions ? { questions } : {})
      };
    });

  const rawRuns = Array.isArray(projection?.runs) ? projection.runs : [];
  const latestRun = rawRuns.at(-1) || null;
  let usageLimit = null;
  const errorSources = [
    ...(Array.isArray(projection?.visibleTurnItems) ? projection.visibleTurnItems.map(e => e?.item || e) : []),
    ...(Array.isArray(projection?.turnItems) ? projection.turnItems.map(e => e?.item || e) : [])
  ];
  const limitItem = [...errorSources].reverse().find(it =>
    it && it.type === 'error' && (it.failure?.class === 'usage_limit' || /usage.?limit|rate.?limit/i.test(String(it.text || it.failure?.message || '')))
  );
  if (limitItem && (!latestRun || latestRun.status === 'failed' || !limitItem.runId || limitItem.runId === latestRun.id)) {
    usageLimit = {
      runId: limitItem.runId || latestRun?.id || thread?.limitRecovery?.runId || null,
      resetAt: limitItem.failure?.resetAt || thread?.limitRecovery?.resetAt || null,
      message: clip(limitItem.failure?.message || limitItem.text || '已达到额度上限', 400)
    };
  } else if (thread?.limitRecovery?.runId && thread?.limitRecovery?.resetAt) {
    usageLimit = {
      runId: thread.limitRecovery.runId,
      resetAt: thread.limitRecovery.resetAt,
      message: clip(thread.lastError || '已达到额度上限', 400)
    };
  }

  const result = {
    thread,
    items,
    runs: rawRuns.map(r => ({
      id: r.id || '',
      status: r.status || 'completed',
      startedAt: r.startedAt || null,
      completedAt: r.completedAt || null
    })),
    pendingRequests,
    usageLimit,
    subagents: Array.isArray(projection?.subagents) ? projection.subagents.map(s => ({
      id: s.id || '',
      childThreadId: s.childThreadId || null,
      title: s.title || s.nativeTaskRef || '子代理',
      status: s.status || 'completed',
      model: s.model || s.modelSelection?.model || '',
      driver: s.driver || s.providerInstanceId || '',
      origin: s.origin || '',
      startedAt: s.startedAt || null,
      completedAt: s.completedAt || null,
      updatedAt: s.updatedAt || null
    })).filter(s => s.id || s.childThreadId) : [],
    plans: Array.isArray(projection?.plans) ? projection.plans.slice(-3) : [],
    updatedAt: projection?.updatedAt || thread?.updatedAt || null
  };
  result.projectionSig = projectionSignature(result);
  return result;
}

export function extractLocalImagePaths(items) {
  const paths = new Set();
  const mdImage = /!\[[^\]]*\]\(([^)\s]+)\)/g;
  const normalizeLocal = raw => {
    let candidate = raw;
    try { candidate = decodeURIComponent(raw); } catch { /* keep raw */ }
    if (/^file:\/\//i.test(candidate)) {
      candidate = candidate.replace(/^file:\/\/\/?/i, '');
    }
    if (/^\/[A-Za-z]:[\\/]/.test(candidate)) candidate = candidate.slice(1);
    const isAbs = /^[A-Za-z]:[\\/]/.test(candidate) || candidate.startsWith('/');
    if (!isAbs) return null;
    const ext = path.extname(candidate).toLowerCase();
    if (!IMAGE_EXTENSIONS.has(ext)) return null;
    return candidate.replace(/\//g, process.platform === 'win32' ? '\\' : '/').toLowerCase();
  };
  for (const item of items || []) {
    if (!item?.text) continue;
    let match;
    while ((match = mdImage.exec(item.text)) !== null) {
      const normalized = normalizeLocal(match[1]);
      if (normalized) paths.add(normalized);
    }
  }
  return paths;
}

export function normalizeLocalImagePath(raw) {
  let candidate = String(raw || '').trim();
  if (/^file:\/\//i.test(candidate)) candidate = candidate.replace(/^file:\/\/\/?/i, '');
  if (/^\/[A-Za-z]:[\\/]/.test(candidate)) candidate = candidate.slice(1);
  if (!(/^[A-Za-z]:[\\/]/.test(candidate) || candidate.startsWith('/'))) return null;
  const ext = path.extname(candidate).toLowerCase();
  const mime = IMAGE_EXTENSIONS.get(ext);
  if (!mime) return null;
  return {
    filePath: process.platform === 'win32' ? candidate.replace(/\//g, '\\') : candidate,
    key: candidate.replace(/\//g, process.platform === 'win32' ? '\\' : '/').toLowerCase(),
    mime
  };
}

export function normalizeWorkspaceKey(raw) {
  return String(raw || '').trim().replaceAll('\\', '/').replace(/\/+$/, '').toLowerCase();
}

export function readT3ProjectTitles(t3Home) {
  const map = new Map();
  const dbPath = path.join(t3Home || path.join(os.homedir(), '.t3'), 'userdata', 'statev2.sqlite');
  if (!fs.existsSync(dbPath)) return map;
  let db;
  try {
    db = new DatabaseSync(dbPath, { readOnly: true });
    db.exec('PRAGMA busy_timeout = 3000');
    const rows = db.prepare('SELECT title, workspace_root FROM projection_projects WHERE deleted_at IS NULL AND archived_at IS NULL').all();
    for (const row of rows) {
      const key = normalizeWorkspaceKey(row.workspace_root);
      const title = String(row.title || '').trim();
      if (key && title) map.set(key, title);
    }
  } catch {
    return new Map();
  } finally {
    try { db?.close(); } catch { /* ignore */ }
  }
  return map;
}

export class T3Bridge {
  constructor({
    port = DEFAULT_PORT,
    t3Home = undefined,
    dataDir = null,
    loadProjectTitles = false,
    runT3 = defaultRunT3,
    fetchImpl = globalThis.fetch,
    WebSocketImpl = globalThis.WebSocket,
    now = Date.now,
    shellIdleMs = 15_000
  } = {}) {
    this.port = Number(port) || DEFAULT_PORT;
    this.t3Home = t3Home || undefined;
    this.dataDir = dataDir || null;
    this.sessionFile = dataDir ? path.join(dataDir, 't3-bridge-session.json') : null;
    this.runT3 = runT3;
    this.fetch = fetchImpl;
    this.WebSocket = WebSocketImpl;
    this.now = now;
    this.shellIdleMs = Number.isFinite(shellIdleMs) ? Math.max(0, Number(shellIdleMs)) : 15_000;
    this.closed = false;

    this.session = this.loadSessionFile();
    this.tokenPromise = null;

    this.ws = null;
    this.wsPromise = null;
    this.nextId = 1;
    this.pending = new Map();
    this.streams = new Map();

    this.discoverCache = null;
    this.discoverCachedAt = 0;
    this.catalogCache = null;
    this.catalogCachedAt = 0;
    this.projectTitlesByPath = loadProjectTitles ? readT3ProjectTitles(this.t3Home) : new Map();
    this.shellCache = { projects: new Map(), threads: new Map(), sideChats: new Map(), subagents: new Map(), snapshotSequence: null };
    this.shellCachedAt = 0;
    this.shellSub = null;
    this.shellIdleTimer = null;
    this.threadSubs = new Map(); // threadId -> { clients: Set, unsub, refreshTimer, projection }
    this.localImagesByThread = new Map(); // threadId -> Set<normalizedLowerPath>
    this.sseClients = new Set();
    this.reconnectTimer = null;
    this.reconnectAttempt = 0;
  }

  projectTitleForPath(cwd) {
    const key = normalizeWorkspaceKey(cwd);
    return key ? (this.projectTitlesByPath.get(key) || null) : null;
  }

  get baseUrl() {
    return `http://127.0.0.1:${this.port}`;
  }

  get wsUrl() {
    return `ws://127.0.0.1:${this.port}/ws?orchestrationProtocol=2`;
  }

  loadSessionFile() {
    if (!this.sessionFile) return null;
    try {
      const data = JSON.parse(fs.readFileSync(this.sessionFile, 'utf8'));
      if (data?.token && typeof data.token === 'string' && Number.isFinite(data.expiresAt)) return data;
    } catch { /* no persisted session */ }
    return null;
  }

  saveSessionFile(session) {
    if (!this.sessionFile) return;
    try {
      fs.mkdirSync(path.dirname(this.sessionFile), { recursive: true });
      const tmp = `${this.sessionFile}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(session), { mode: 0o600 });
      fs.renameSync(tmp, this.sessionFile);
    } catch { /* best effort */ }
  }

  removeSessionFile() {
    if (!this.sessionFile) return;
    try { fs.unlinkSync(this.sessionFile); } catch { /* ignore */ }
  }

  async discover({ force = false } = {}) {
    if (!force && this.discoverCache?.available && (this.ws?.readyState === 1 || this.shellSub) && this.now() - this.discoverCachedAt < 10_000) {
      return this.discoverCache;
    }
    try {
      const res = await this.fetch(`${this.baseUrl}/.well-known/t3/environment`, {
        signal: AbortSignal.timeout(2500)
      });
      if (!res.ok) return { available: false, reason: `T3 Code 返回 HTTP ${res.status}` };
      const data = await res.json();
      const info = {
        available: true,
        environmentId: data.environmentId || null,
        protocolVersion: data.orchestrationProtocolVersion ?? null
      };
      this.discoverCache = info;
      this.discoverCachedAt = this.now();
      return info;
    } catch {
      return { available: false, reason: '本机 T3 Code 未启动或无法连接' };
    }
  }

  async ensureToken({ forceRefresh = false } = {}) {
    if (this.closed) throw new Error('T3 桥接已关闭');
    if (this.tokenPromise) return this.tokenPromise;
    this.tokenPromise = this._ensureToken(forceRefresh).finally(() => {
      this.tokenPromise = null;
    });
    return this.tokenPromise;
  }

  async _ensureToken(forceRefresh) {
    if (!forceRefresh && this.session?.token && this.session.expiresAt > this.now() + TOKEN_RENEW_BUFFER_MS) {
      try {
        const res = await this.fetch(`${this.baseUrl}/api/auth/session`, {
          headers: { Authorization: `Bearer ${this.session.token}` },
          signal: AbortSignal.timeout(3000)
        });
        if (res.ok) {
          const info = await res.json().catch(() => ({}));
          if (info.authenticated !== false) return this.session.token;
        }
      } catch { /* re-issue or fail below */ }
    }
    const baseArgs = this.t3Home ? ['--base-dir', this.t3Home] : [];
    const oldSessionId = this.session?.sessionId;
    if (oldSessionId) {
      void this.runT3(['auth', 'session', 'revoke', oldSessionId, ...baseArgs]).catch(() => {});
    }
    const issuedRaw = await this.runT3([
      'auth', 'session', 'issue', '--ttl', '30d', '--label', 'CodexRemote T3 Bridge', '--json', ...baseArgs
    ]);
    const issued = JSON.parse(issuedRaw.stdout);
    if (!issued?.token) throw new Error('未能获取 T3 访问令牌');
    const expiresAt = Date.parse(issued.expiresAt) || (this.now() + 30 * DAY_MS);
    this.session = {
      token: issued.token,
      sessionId: issued.sessionId || null,
      expiresAt
    };
    this.saveSessionFile(this.session);
    return this.session.token;
  }

  async ensureSocket({ retried = false } = {}) {
    if (this.closed) throw new Error('T3 桥接已关闭');
    if (this.ws && this.ws.readyState === 1) return this.ws;
    if (this.wsPromise) return this.wsPromise;
    this.wsPromise = this._connectSocket(retried).finally(() => {
      this.wsPromise = null;
    });
    return this.wsPromise;
  }

  async _connectSocket(retried) {
    const token = await this.ensureToken({ forceRefresh: retried });
    const ws = new this.WebSocket(this.wsUrl, {
      headers: { Authorization: `Bearer ${token}` }
    });
    await new Promise((resolve, reject) => {
      let settled = false;
      const done = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (err) reject(err);
        else resolve();
      };
      const timer = setTimeout(() => {
        try { ws.close(); } catch { /* ignore */ }
        done(new Error('连接本机 T3 Code 超时'));
      }, 6000);
      ws.addEventListener('open', () => done(), { once: true });
      ws.addEventListener('error', () => done(new Error('本机 T3 Code 未启动或无法连接')), { once: true });
      ws.addEventListener('close', () => done(new Error('T3 连接已关闭')), { once: true });
    }).catch(async err => {
      this.discoverCachedAt = 0;
      if (!retried && !this.closed) {
        const probe = await this.discover({ force: true });
        if (probe.available) return this._connectSocket(true);
      }
      throw err;
    });

    if (ws.readyState !== 1) return this.ws; // returned by recursive retry
    this.ws = ws;
    this.reconnectAttempt = 0;
    ws.addEventListener('message', event => this._handleMessage(event.data));
    const onDisconnect = () => {
      if (this.ws === ws) this.ws = null;
      this.discoverCachedAt = 0;
      this._failPending(new Error('T3 连接已断开'));
      this.streams.clear();
      this.shellSub = null;
      for (const sub of this.threadSubs.values()) sub.unsub = null;
      if (!this.closed && this.sseClients.size > 0) {
        this._broadcastAll('t3_status', { available: false, reason: '正在重连本机 T3 Code…' });
        this._scheduleReconnect();
      }
    };
    ws.addEventListener('close', onDisconnect, { once: true });
    ws.addEventListener('error', () => { /* close fires next */ });
    return ws;
  }

  _handleMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : String(raw));
    } catch {
      return;
    }
    if (msg._tag === 'Ping') {
      try { this.ws?.send(JSON.stringify({ _tag: 'Pong' })); } catch { /* ignore */ }
      return;
    }
    const id = msg.requestId;
    if (!id) return;
    if (msg._tag === 'Chunk') {
      const stream = this.streams.get(id);
      if (stream && Array.isArray(msg.values)) {
        for (const value of msg.values) {
          try { stream.onChunk(value); } catch { /* isolate subscriber error */ }
        }
      }
      return;
    }
    if (msg._tag === 'Exit') {
      const pending = this.pending.get(id);
      if (pending) {
        this.pending.delete(id);
        clearTimeout(pending.timer);
        if (msg.exit?._tag === 'Success') pending.resolve(msg.exit.value);
        else pending.reject(new Error(extractRpcError(msg.exit?.cause)));
        return;
      }
      const stream = this.streams.get(id);
      if (stream) {
        this.streams.delete(id);
        stream.onEnd?.(msg.exit?._tag === 'Failure' ? new Error(extractRpcError(msg.exit.cause)) : null);
      }
    }
  }

  _failPending(error) {
    for (const pending of this.pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(error);
    }
    this.pending.clear();
  }

  _scheduleReconnect() {
    if (this.reconnectTimer || this.closed || this.sseClients.size === 0) return;
    const delays = [1000, 2000, 5000, 10000];
    const delay = delays[Math.min(this.reconnectAttempt++, delays.length - 1)];
    this.reconnectTimer = setTimeout(async () => {
      this.reconnectTimer = null;
      if (this.closed || this.sseClients.size === 0) return;
      try {
        await this.ensureSocket();
        await this._ensureShellStream();
        for (const [threadId, sub] of this.threadSubs.entries()) {
          const needsImmediate = this._shouldAttachThreadStream(threadId)
            || [...sub.clients].some(client => !client.skipInitialProjection);
          if (needsImmediate) {
            await this._ensureThreadStream(threadId).catch(() => {});
          }
        }
        this._broadcastAll('t3_status', { available: true });
      } catch {
        this._scheduleReconnect();
      }
    }, delay);
    this.reconnectTimer.unref?.();
  }

  async rpc(tag, payload = {}, { timeoutMs = 15000 } = {}) {
    const ws = await this.ensureSocket();
    const id = String(this.nextId++);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`T3 请求超时（${tag}）`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      try {
        ws.send(JSON.stringify({ _tag: 'Request', id, tag, payload, headers: [] }));
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  async subscribeRpc(tag, payload, onChunk, onEnd) {
    const ws = await this.ensureSocket();
    const id = String(this.nextId++);
    this.streams.set(id, { onChunk, onEnd });
    ws.send(JSON.stringify({ _tag: 'Request', id, tag, payload, headers: [] }));
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      this.streams.delete(id);
      if (this.ws && this.ws.readyState === 1) {
        try {
          this.ws.send(JSON.stringify({ _tag: 'Interrupt', requestId: id, interruptors: [] }));
        } catch { /* ignore */ }
      }
    };
  }

  async getStatus() {
    const info = await this.discover();
    if (!info.available) return info;
    const threads = [...this.shellCache.threads.values()];
    return {
      ...info,
      runningCount: threads.filter(t => t.status === 'running' || Boolean(t.activeRunId)).length,
      pendingCount: threads.filter(t => t.pendingRequest).length
    };
  }

  async getCatalog({ force = false } = {}) {
    if (!force && this.catalogCache && this.now() - this.catalogCachedAt < 60_000) {
      return this.catalogCache;
    }
    const config = await this.rpc('server.getConfig', {});
    this.catalogCache = normalizeCatalog(config);
    this.catalogCachedAt = this.now();
    return this.catalogCache;
  }

  async fetchShell() {
    const token = await this.ensureToken();
    const doFetch = async bearer => this.fetch(`${this.baseUrl}/api/orchestration/shell`, {
      headers: {
        Authorization: `Bearer ${bearer}`,
        'x-t3-orchestration-protocol': '2'
      },
      signal: AbortSignal.timeout(8000)
    });
    let res = await doFetch(token);
    if (res.status === 401) {
      const fresh = await this.ensureToken({ forceRefresh: true });
      res = await doFetch(fresh);
    }
    if (!res.ok) throw new Error(`读取 T3 对话列表失败（HTTP ${res.status}）`);
    const normalized = normalizeShell(await res.json());
    this._replaceShellCache(normalized);
    return normalized;
  }

  _replaceShellCache(normalized) {
    this.shellCache = {
      snapshotSequence: normalized.snapshotSequence,
      projects: new Map(normalized.projects.map(p => [p.id, p])),
      threads: new Map(normalized.threads.map(t => [t.id, t])),
      sideChats: new Map((normalized.sideChats || []).map(t => [t.id, t])),
      subagents: new Map((normalized.subagents || []).map(t => [t.id, t]))
    };
    this.shellCachedAt = this.now();
    for (const p of normalized.projects) {
      const key = normalizeWorkspaceKey(p.workspaceRoot);
      if (key && p.title) this.projectTitlesByPath.set(key, p.title);
    }
  }

  _shellPayload() {
    return {
      snapshotSequence: this.shellCache.snapshotSequence,
      projects: [...this.shellCache.projects.values()].sort(sortByPinnedAndTime),
      threads: [...this.shellCache.threads.values()].sort(sortByPinnedAndTime)
    };
  }

  async bootstrap({ force = false } = {}) {
    const info = await this.discover({ force });
    if (!info.available) {
      return {
        available: false,
        reason: info.reason,
        catalog: { providers: [], runtimeModes: [], interactionModes: [] },
        projects: [],
        threads: []
      };
    }
    try {
      const hasWarmShell = !force
        && (this.shellCache.projects.size > 0 || this.shellCache.threads.size > 0)
        && (Boolean(this.shellSub) || this.now() - this.shellCachedAt < 5_000);
      const [catalog, shell] = await Promise.all([
        this.getCatalog({ force }),
        hasWarmShell ? Promise.resolve(this._shellPayload()) : this.fetchShell()
      ]);
      return {
        available: true,
        environmentId: info.environmentId,
        protocolVersion: info.protocolVersion,
        snapshotSequence: shell.snapshotSequence ?? null,
        catalog,
        projects: shell.projects,
        threads: shell.threads
      };
    } catch (error) {
      return {
        available: false,
        reason: error.message || '读取 T3 状态失败',
        catalog: { providers: [], runtimeModes: [], interactionModes: [] },
        projects: [],
        threads: []
      };
    }
  }

  async getThread(threadId) {
    const raw = await this.rpc('orchestration.getThreadProjection', { threadId });
    const projection = normalizeProjection(raw);
    this.localImagesByThread.set(threadId, extractLocalImagePaths(projection.items));
    return projection;
  }

  async persistAttachments(threadId, messageId, attachments) {
    if (!Array.isArray(attachments) || !attachments.length) return [];
    const payload = {
      threadId,
      messageId,
      attachments: attachments.map(att => ({
        type: 'image',
        name: String(att.name || 'image.png').slice(0, 200),
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        dataUrl: att.dataUrl
      }))
    };
    const result = await this.rpc('assets.persistChatAttachments', payload, { timeoutMs: 30000 });
    return Array.isArray(result?.attachments) ? result.attachments : [];
  }

  async createThread({ projectId, title, modelSelection, runtimeMode, interactionMode, text, attachments } = {}) {
    if (!projectId || typeof projectId !== 'string') throw new Error('请选择一个 T3 项目。');
    if (!modelSelection?.instanceId || !modelSelection?.model) throw new Error('请选择模型。');
    const threadId = crypto.randomUUID();
    const trimmedText = String(text || '');
    const hasInitial = Boolean(trimmedText.trim() || attachments?.length);
    let initialMessage;
    if (hasInitial) {
      const messageId = crypto.randomUUID();
      const persisted = await this.persistAttachments(threadId, messageId, attachments);
      initialMessage = { messageId, text: trimmedText, attachments: persisted };
    }
    const result = await this.rpc('orchestration.dispatchCommand', {
      type: 'thread.create',
      commandId: crypto.randomUUID(),
      createdBy: 'user',
      creationSource: 'web',
      threadId,
      projectId,
      title: String(title || '').trim() || deriveTitle(trimmedText),
      modelSelection,
      runtimeMode: runtimeMode || 'full-access',
      interactionMode: interactionMode || 'default',
      branch: null,
      worktreePath: null,
      ...(initialMessage ? { initialMessage } : {})
    });
    return { threadId, ...result };
  }

  async sendMessage(threadId, { text, modelSelection, runtimeMode, interactionMode, dispatchMode, attachments } = {}) {
    const trimmedText = String(text || '');
    if (!trimmedText.trim() && !attachments?.length) throw new Error('请输入消息或添加图片。');
    let current = this.shellCache.threads.get(threadId) || null;
    try {
      const fresh = await this.getThread(threadId);
      if (fresh?.thread) current = fresh.thread;
    } catch { /* fallback to cache */ }

    if (runtimeMode && current && current.runtimeMode !== runtimeMode) {
      await this.rpc('orchestration.dispatchCommand', {
        type: 'thread.runtime-mode.set',
        commandId: crypto.randomUUID(),
        threadId,
        runtimeMode
      });
    }
    if (interactionMode && current && current.interactionMode !== interactionMode) {
      await this.rpc('orchestration.dispatchCommand', {
        type: 'thread.interaction-mode.set',
        commandId: crypto.randomUUID(),
        threadId,
        interactionMode
      });
    }

    const messageId = crypto.randomUUID();
    const persisted = await this.persistAttachments(threadId, messageId, attachments);
    const activeRunId = current?.activeRunId || null;
    let resolvedDispatchMode;
    if (dispatchMode === 'steer' && activeRunId) {
      resolvedDispatchMode = { type: 'steer_active', targetRunId: activeRunId };
    } else if (activeRunId) {
      resolvedDispatchMode = { type: 'queue_after_active' };
    } else {
      resolvedDispatchMode = { type: 'start_immediately' };
    }
    this._wakeThreadStream(threadId, { attach: true });
    const result = await this.rpc('orchestration.dispatchCommand', {
      type: 'message.dispatch',
      commandId: crypto.randomUUID(),
      createdBy: 'user',
      creationSource: 'web',
      threadId,
      messageId,
      text: trimmedText,
      attachments: persisted,
      ...(modelSelection?.instanceId && modelSelection?.model ? { modelSelection } : {}),
      dispatchMode: resolvedDispatchMode
    });
    return { messageId, dispatchMode: resolvedDispatchMode.type, ...result };
  }

  async stopThread(threadId) {
    return this.rpc('orchestration.dispatchCommand', {
      type: 'thread.stop',
      commandId: crypto.randomUUID(),
      threadId
    });
  }

  async getThreadRelations(threadId, { includeGit = true } = {}) {
    if (!this.shellCache.threads.size) {
      await this.fetchShell().catch(() => {});
    }
    const thread = this.shellCache.threads.get(threadId) || this.shellCache.sideChats?.get(threadId) || this.shellCache.subagents.get(threadId) || null;
    const project = thread ? this.shellCache.projects.get(thread.projectId) || null : null;

    const byKey = new Map();
    for (const sub of (this.shellCache.subagents || new Map()).values()) {
      if (sub.lineage?.parentThreadId !== threadId) continue;
      byKey.set(sub.id, {
        id: sub.id,
        childThreadId: sub.id,
        title: sub.title || '子代理',
        status: sub.status || 'completed',
        model: sub.modelSelection?.model || '',
        providerInstanceId: sub.providerInstanceId || '',
        updatedAt: sub.updatedAt || sub.createdAt || null
      });
    }

    const dbPath = path.join(this.t3Home || path.join(os.homedir(), '.t3'), 'userdata', 'statev2.sqlite');
    if (fs.existsSync(dbPath)) {
      let db = null;
      try {
        db = new DatabaseSync(dbPath, { open: true, readOnly: true });
        const rows = db.prepare(
          'SELECT subagent_id, child_thread_id, status, driver, provider_instance_id, started_at, completed_at, updated_at, payload_json FROM orchestration_v2_projection_subagents WHERE thread_id = ? ORDER BY updated_at DESC LIMIT 80'
        ).all(threadId);
        for (const row of rows) {
          let payload = {};
          try { payload = JSON.parse(row.payload_json || '{}'); } catch {}
          const key = row.child_thread_id || row.subagent_id;
          if (!key) continue;
          const prev = byKey.get(key) || {};
          byKey.set(key, {
            id: row.subagent_id || prev.id || key,
            childThreadId: row.child_thread_id || prev.childThreadId || null,
            title: String(payload.title || prev.title || '子代理').replace(/^\/root\/+/i, ''),
            status: row.status || payload.status || prev.status || 'completed',
            model: payload.model || payload.modelSelection?.model || prev.model || '',
            providerInstanceId: row.provider_instance_id || payload.providerInstanceId || prev.providerInstanceId || '',
            updatedAt: row.updated_at || row.completed_at || row.started_at || prev.updatedAt || null
          });
        }
      } catch { /* fallback to shellCache only */ }
      finally { try { db?.close(); } catch {} }
    }

    const subagents = [...byKey.values()].sort((a, b) => parseTimestamp(b.updatedAt) - parseTimestamp(a.updatedAt));
    const sideMap = new Map();
    for (const t of [...(this.shellCache.sideChats?.values() || []), ...this.shellCache.threads.values()]) {
      if (t.lineage?.parentThreadId !== threadId) continue;
      if (!(t.lineage?.sideChat === true || t.lineage?.relationshipToParent === 'fork')) continue;
      sideMap.set(t.id, {
        id: t.id,
        title: t.title || 'Side chat',
        status: t.status || 'completed',
        model: t.modelSelection?.model || '',
        providerInstanceId: t.providerInstanceId || '',
        sideChat: Boolean(t.lineage?.sideChat),
        updatedAt: t.updatedAt || t.createdAt || null,
        createdAt: t.createdAt || null
      });
    }
    const sideChats = [...sideMap.values()]
      .sort((a, b) => parseTimestamp(b.updatedAt || b.createdAt) - parseTimestamp(a.updatedAt || a.createdAt));

    let parentThread = null;
    if (thread?.lineage?.parentThreadId) {
      const parent = this.shellCache.threads.get(thread.lineage.parentThreadId);
      parentThread = {
        id: thread.lineage.parentThreadId,
        title: parent?.title || '主对话'
      };
    }

    const workspaceRoot = project?.workspaceRoot || '';
    const git = includeGit
      ? await readGitSummary(workspaceRoot, thread?.branch || null)
      : { branch: thread?.branch || null, changedFiles: [], totalFiles: 0, insertions: 0, deletions: 0, breakdown: null, hostName: os.hostname() };
    return {
      threadId,
      workspaceRoot,
      projectTitle: project?.title || '',
      branch: git.branch,
      changedFiles: git.changedFiles,
      totalFiles: git.totalFiles ?? git.changedFiles.length,
      insertions: git.insertions || 0,
      deletions: git.deletions || 0,
      breakdown: git.breakdown || null,
      hostName: git.hostName || os.hostname(),
      gitLoaded: Boolean(includeGit),
      parentThread,
      subagents,
      sideChats
    };
  }

  async getThreadGitDiff(threadId, { filePath = null } = {}) {
    if (!this.shellCache.threads.size) {
      await this.fetchShell().catch(() => {});
    }
    const thread = this.shellCache.threads.get(threadId) || null;
    const project = thread ? this.shellCache.projects.get(thread.projectId) : null;
    let workspaceRoot = project?.workspaceRoot || '';
    if (!workspaceRoot) {
      const projection = await this.getThread(threadId).catch(() => null);
      const proj = projection?.thread ? this.shellCache.projects.get(projection.thread.projectId) : null;
      workspaceRoot = proj?.workspaceRoot || '';
    }
    return readGitDiff(workspaceRoot, { filePath });
  }

  async forkThread(sourceThreadId, { title, sideChat = true } = {}) {
    const targetThreadId = crypto.randomUUID();
    const trimmedTitle = String(title || '').trim();
    const result = await this.rpc('orchestration.dispatchCommand', {
      type: 'thread.fork',
      commandId: crypto.randomUUID(),
      createdBy: 'user',
      creationSource: 'web',
      sourceThreadId,
      targetThreadId,
      sourcePoint: { type: 'latest_stable' },
      sideChat: Boolean(sideChat),
      ...(trimmedTitle ? { title: trimmedTitle } : {})
    });
    await this.fetchShell().catch(() => {});
    return { threadId: targetThreadId, ...result };
  }

  async deleteThread(threadId) {
    const id = String(threadId || '').trim();
    if (!id) throw new Error('无效的对话 ID。');
    await this.rpc('orchestration.dispatchCommand', {
      type: 'thread.delete',
      commandId: crypto.randomUUID(),
      threadId: id
    });
    const removedSide = this.shellCache.sideChats?.delete(id) || false;
    const removedMain = this.shellCache.threads.delete(id);
    if (removedSide) this._broadcastAll('t3_sidechat_removed', { threadId: id });
    if (removedMain) this._broadcastAll('t3_thread_removed', { threadId: id });
    return { ok: true, threadId: id };
  }

  async setThreadSettled(threadId, settled) {
    const markDone = Boolean(settled);
    const command = markDone
      ? { type: 'thread.settle', commandId: crypto.randomUUID(), threadId }
      : { type: 'thread.unsettle', commandId: crypto.randomUUID(), threadId, reason: 'user' };
    const result = await this.rpc('orchestration.dispatchCommand', command);
    const existing = this.shellCache.threads.get(threadId);
    if (existing) {
      const nowIso = new Date().toISOString();
      const updated = {
        ...existing,
        settled: markDone,
        settledAt: markDone ? nowIso : null,
        settledOverride: markDone ? 'settled' : null
      };
      this.shellCache.threads.set(threadId, updated);
      this._broadcastAll('t3_thread_updated', updated);
    }
    return { ok: true, settled: markDone, ...result };
  }

  async setLimitRecovery(threadId, { runId, resetAt, autoResume } = {}) {
    const id = String(threadId || '').trim();
    if (!id) throw new Error('无效的对话 ID。');
    const safeRunId = String(runId || '').trim();
    const safeResetAt = String(resetAt || '').trim();
    if (!safeRunId || !safeResetAt || !Number.isFinite(Date.parse(safeResetAt))) {
      throw new Error('无效的额度恢复参数。');
    }
    const recovery = {
      runId: safeRunId,
      resetAt: safeResetAt,
      autoResume: Boolean(autoResume)
    };
    await this.rpc('orchestration.dispatchCommand', {
      type: 'thread.metadata.update',
      commandId: crypto.randomUUID(),
      threadId: id,
      limitRecovery: recovery
    });
    const existing = this.shellCache.threads.get(id);
    if (existing) {
      const updated = { ...existing, limitRecovery: recovery };
      this.shellCache.threads.set(id, updated);
      this._broadcastAll('t3_thread_updated', updated);
    }
    return { ok: true, limitRecovery: recovery };
  }

  async updateThreadSettings(threadId, { modelSelection, runtimeMode, interactionMode } = {}) {
    const id = String(threadId || '').trim();
    if (!id) throw new Error('无效的对话 ID。');
    const validRuntime = new Set(['full-access', 'auto', 'approval-required']);
    const validInteraction = new Set(['default', 'plan']);
    if (runtimeMode !== undefined && !validRuntime.has(runtimeMode)) {
      throw new Error('不支持的权限模式。');
    }
    if (interactionMode !== undefined && !validInteraction.has(interactionMode)) {
      throw new Error('不支持的对话模式。');
    }
    let current = this.shellCache.threads.get(id) || null;
    if (!current) {
      try {
        const fresh = await this.getThread(id);
        if (fresh?.thread) current = fresh.thread;
      } catch { /* continue without cache */ }
    }
    if (runtimeMode !== undefined && current?.runtimeMode !== runtimeMode) {
      await this.rpc('orchestration.dispatchCommand', {
        type: 'thread.runtime-mode.set',
        commandId: crypto.randomUUID(),
        threadId: id,
        runtimeMode
      });
    }
    if (interactionMode !== undefined && current?.interactionMode !== interactionMode) {
      await this.rpc('orchestration.dispatchCommand', {
        type: 'thread.interaction-mode.set',
        commandId: crypto.randomUUID(),
        threadId: id,
        interactionMode
      });
    }
    let nextModelSelection = null;
    if (modelSelection && typeof modelSelection === 'object') {
      if (!modelSelection.instanceId || !modelSelection.model) {
        throw new Error('无效的模型设置。');
      }
      nextModelSelection = {
        instanceId: String(modelSelection.instanceId),
        model: String(modelSelection.model),
        ...(modelSelection.options && typeof modelSelection.options === 'object' && Object.keys(modelSelection.options).length
          ? { options: { ...modelSelection.options } }
          : {})
      };
      const curProv = current?.modelSelection?.instanceId || current?.providerInstanceId || '';
      const cmdType = curProv && curProv === nextModelSelection.instanceId ? 'thread.model-selection.set' : 'provider.switch';
      await this.rpc('orchestration.dispatchCommand', {
        type: cmdType,
        commandId: crypto.randomUUID(),
        threadId: id,
        modelSelection: nextModelSelection
      });
    }
    let updated = current ? { ...current } : null;
    if (updated) {
      if (runtimeMode !== undefined) updated.runtimeMode = runtimeMode;
      if (interactionMode !== undefined) updated.interactionMode = interactionMode;
      if (nextModelSelection) {
        updated.modelSelection = nextModelSelection;
        updated.providerInstanceId = nextModelSelection.instanceId;
      }
      this.shellCache.threads.set(id, updated);
      this._broadcastAll('t3_thread_updated', updated);
    }
    return { ok: true, thread: updated || current || null };
  }

  async respondRequest(threadId, requestId, { decision, feedback, answers, attachmentsByQuestionId } = {}) {
    if (decision && !VALID_DECISIONS.has(decision)) throw new Error('不支持的审批选项。');
    const hasAnswers = Boolean(answers && typeof answers === 'object' && !Array.isArray(answers));
    const hasAttMap = Boolean(attachmentsByQuestionId && typeof attachmentsByQuestionId === 'object' && !Array.isArray(attachmentsByQuestionId));
    if (!decision && !hasAnswers && !hasAttMap) {
      throw new Error('请提供审批决定或回答内容。');
    }
    const persistedByQuestionId = {};
    if (hasAttMap) {
      for (const [qId, list] of Object.entries(attachmentsByQuestionId)) {
        if (!Array.isArray(list) || !list.length) continue;
        const persistMsgId = crypto.randomUUID();
        const persisted = await this.persistAttachments(threadId, persistMsgId, list);
        if (persisted.length) persistedByQuestionId[qId] = persisted;
      }
    }
    this._wakeThreadStream(threadId, { attach: true });
    return this.rpc('orchestration.dispatchCommand', {
      type: 'runtime-request.respond',
      commandId: crypto.randomUUID(),
      threadId,
      requestId,
      createdBy: 'user',
      creationSource: 'web',
      ...(decision ? { decision } : {}),
      ...(feedback ? { feedback: String(feedback) } : {}),
      ...(hasAnswers ? { answers } : {}),
      ...(Object.keys(persistedByQuestionId).length ? { attachmentsByQuestionId: persistedByQuestionId } : {})
    });
  }

  isReferencedLocalImage(threadId, rawPath) {
    const normalized = normalizeLocalImagePath(rawPath);
    if (!normalized) return null;
    const refs = this.localImagesByThread.get(threadId);
    if (!refs || !refs.has(normalized.key)) return null;
    return normalized;
  }

  async resolveAttachmentImage(threadId, attachmentId) {
    if (!SAFE_ATTACHMENT_ID.test(String(attachmentId || ''))) return null;
    const attachmentsDir = path.join(this.t3Home || path.join(os.homedir(), '.t3'), 'userdata', 'attachments');
    const resolvedDir = path.resolve(attachmentsDir);
    const directCandidates = [path.join(resolvedDir, attachmentId)];
    if (!path.extname(attachmentId)) {
      for (const ext of IMAGE_EXTENSIONS.keys()) directCandidates.push(path.join(resolvedDir, `${attachmentId}${ext}`));
    }
    for (const candidate of directCandidates) {
      const resolved = path.resolve(candidate);
      if (!resolved.startsWith(resolvedDir + path.sep)) continue;
      if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
        const mime = IMAGE_EXTENSIONS.get(path.extname(resolved).toLowerCase()) || 'application/octet-stream';
        if (mime.startsWith('image/')) {
          return { bytes: fs.readFileSync(resolved), mime, name: path.basename(resolved) };
        }
      }
    }
    try {
      const entries = fs.readdirSync(resolvedDir);
      const match = entries.find(name => name === attachmentId || name.startsWith(`${attachmentId}.`));
      if (match) {
        const full = path.join(resolvedDir, match);
        const mime = IMAGE_EXTENSIONS.get(path.extname(match).toLowerCase());
        if (mime && fs.statSync(full).isFile()) {
          return { bytes: fs.readFileSync(full), mime, name: match };
        }
      }
    } catch { /* directory missing; fall through */ }

    try {
      const result = await this.rpc('assets.createUrl', {
        resource: { _tag: 'attachment', threadId, attachmentId }
      });
      const relative = result?.relativeUrl || result?.url;
      if (relative) {
        const token = await this.ensureToken();
        const url = relative.startsWith('http') ? relative : `${this.baseUrl}${relative}`;
        const res = await this.fetch(url, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(8000)
        });
        if (res.ok) {
          const mime = (res.headers.get('content-type') || 'image/png').split(';')[0].trim();
          const bytes = Buffer.from(await res.arrayBuffer());
          return { bytes, mime, name: attachmentId };
        }
      }
    } catch { /* unavailable */ }
    return null;
  }

  _broadcastAll(event, data) {
    for (const client of this.sseClients) {
      try { client.send(event, data); } catch { /* ignore */ }
    }
  }

  _broadcastThread(threadId, event, data) {
    const sub = this.threadSubs.get(threadId);
    if (!sub) return;
    for (const client of sub.clients) {
      try { client.send(event, data); } catch { /* ignore */ }
    }
  }

  async _ensureShellStream() {
    if (this.shellSub || this.closed) return;
    this.shellSub = await this.subscribeRpc(
      'orchestration.subscribeShell',
      {},
      item => this._handleShellItem(item),
      () => {
        this.shellSub = null;
        if (!this.closed && this.sseClients.size > 0) this._scheduleReconnect();
      }
    );
  }

  _handleShellItem(item) {
    if (!item || typeof item !== 'object') return;
    if (item.kind === 'snapshot') {
      const payload = item.snapshot && typeof item.snapshot === 'object' ? item.snapshot : item;
      const isEnrichmentRefresh = Array.isArray(item.resolvedRepositoryIdentityRoots)
        && (!Array.isArray(payload.threads) || payload.threads.length === 0)
        && (!Array.isArray(payload.archivedThreads) || payload.archivedThreads.length === 0);
      if (isEnrichmentRefresh) {
        for (const rawProject of payload.projects || []) {
          const project = normalizeProject(rawProject);
          if (!project) continue;
          const prev = this.shellCache.projects.get(project.id);
          const changed = !prev || JSON.stringify(prev) !== JSON.stringify(project);
          this.shellCache.projects.set(project.id, project);
          this.shellCachedAt = this.now();
          const key = normalizeWorkspaceKey(project.workspaceRoot);
          if (key && project.title) this.projectTitlesByPath.set(key, project.title);
          if (changed) this._broadcastAll('t3_project_updated', project);
        }
        return;
      }
      const hadCache = this.shellCache.threads.size > 0 || this.shellCache.projects.size > 0;
      const normalized = normalizeShell(payload);
      this._replaceShellCache(normalized);
      const nextPayload = this._shellPayload();
      const nextSeq = nextPayload.snapshotSequence != null ? Number(nextPayload.snapshotSequence) : null;
      for (const client of this.sseClients) {
        if (client.skipShell) continue;
        if (hadCache && nextSeq != null && client.lastShellSeq === nextSeq) continue;
        try {
          client.send('t3_shell', nextPayload);
          client.lastShellSeq = nextSeq;
        } catch { /* ignore */ }
      }
      return;
    }
    if (item.sequence != null) this.shellCache.snapshotSequence = item.sequence;
    this.shellCachedAt = this.now();
    if (item.kind === 'thread.updated' && item.thread) {
      if (item.location === 'archive') {
        if (item.thread.id && this.shellCache.threads.delete(item.thread.id)) {
          this._broadcastAll('t3_thread_removed', { threadId: item.thread.id });
        }
        if (item.thread.id && this.shellCache.sideChats?.delete(item.thread.id)) {
          this._broadcastAll('t3_sidechat_removed', { threadId: item.thread.id });
        }
        return;
      }
      if (item.thread.lineage?.relationshipToParent === 'subagent') {
        const sub = normalizeThreadSummary(item.thread, { allowArchived: true, allowSubagent: true });
        if (sub) {
          this.shellCache.subagents ||= new Map();
          this.shellCache.subagents.set(sub.id, sub);
        }
        return;
      }
      if (item.thread.lineage?.sideChat === true) {
        const side = normalizeThreadSummary(item.thread, { allowSideChat: true });
        this.shellCache.sideChats ||= new Map();
        if (side) {
          this.shellCache.sideChats.set(side.id, side);
          if (this.shellCache.threads.delete(side.id)) {
            this._broadcastAll('t3_thread_removed', { threadId: side.id });
          }
          this._broadcastAll('t3_sidechat_updated', side);
          const isActive = Boolean(side.status === 'running' || side.activeRunId || side.pendingRequest);
          this._wakeThreadStream(side.id, { attach: isActive });
        } else if (item.thread.id) {
          this.shellCache.sideChats.delete(item.thread.id);
          this._broadcastAll('t3_sidechat_removed', { threadId: item.thread.id });
        }
        return;
      }
      const summary = normalizeThreadSummary(item.thread);
      if (summary) {
        this.shellCache.threads.set(summary.id, summary);
        this._broadcastAll('t3_thread_updated', summary);
        const isActive = Boolean(summary.status === 'running' || summary.activeRunId || summary.pendingRequest);
        this._wakeThreadStream(summary.id, { attach: isActive });
      } else if (item.thread.id) {
        this.shellCache.threads.delete(item.thread.id);
        this._broadcastAll('t3_thread_removed', { threadId: item.thread.id });
      }
      return;
    }
    if (item.kind === 'thread.patched' && item.threadId && item.patch) {
      const existing = this.shellCache.threads.get(item.threadId);
      if (existing) {
        const merged = { ...existing, ...item.patch };
        merged.settled = Boolean(merged.settledAt || merged.settledOverride === 'settled');
        if (item.patch.activityRunStartedAt || item.patch.latestRunStartedAt) {
          merged.workingSince = item.patch.activityRunStartedAt || item.patch.latestRunStartedAt;
        }
        this.shellCache.threads.set(item.threadId, merged);
        this._broadcastAll('t3_thread_updated', merged);
        const isActive = Boolean(merged.status === 'running' || merged.activeRunId || merged.pendingRequest);
        this._wakeThreadStream(item.threadId, { attach: isActive });
        return;
      }
      const side = this.shellCache.sideChats?.get(item.threadId);
      if (side) {
        const merged = { ...side, ...item.patch };
        this.shellCache.sideChats.set(item.threadId, merged);
        this._broadcastAll('t3_sidechat_updated', merged);
        const isActive = Boolean(merged.status === 'running' || merged.activeRunId || merged.pendingRequest);
        this._wakeThreadStream(item.threadId, { attach: isActive });
      }
      return;
    }
    if (item.kind === 'thread.removed' && item.threadId) {
      if (this.shellCache.threads.delete(item.threadId)) {
        this._broadcastAll('t3_thread_removed', { threadId: item.threadId });
      }
      if (this.shellCache.sideChats?.delete(item.threadId)) {
        this._broadcastAll('t3_sidechat_removed', { threadId: item.threadId });
      }
      return;
    }
    if (item.kind === 'project.updated' && item.project) {
      const project = normalizeProject(item.project);
      if (project) {
        const prev = this.shellCache.projects.get(project.id);
        const changed = !prev || JSON.stringify(prev) !== JSON.stringify(project);
        this.shellCache.projects.set(project.id, project);
        const key = normalizeWorkspaceKey(project.workspaceRoot);
        if (key && project.title) this.projectTitlesByPath.set(key, project.title);
        if (changed) this._broadcastAll('t3_project_updated', project);
      }
      return;
    }
    if (item.kind === 'project.removed' && item.projectId) {
      this.shellCache.projects.delete(item.projectId);
      this._broadcastAll('t3_project_removed', { projectId: item.projectId });
    }
  }

  _shouldAttachThreadStream(threadId) {
    const summary = this.shellCache.threads.get(threadId) || this.shellCache.sideChats?.get(threadId) || null;
    return Boolean(!summary || summary.status === 'running' || summary.activeRunId || summary.pendingRequest);
  }

  _scheduleThreadRefresh(threadId) {
    const sub = this.threadSubs.get(threadId);
    if (!sub || sub.refreshTimer) return;
    sub.refreshTimer = setTimeout(async () => {
      sub.refreshTimer = null;
      if (!this.threadSubs.has(threadId) || this.closed) return;
      try {
        const projection = await this.getThread(threadId);
        const sig = projection.projectionSig || projectionSignature(projection);
        sub.projection = projection;
        for (const client of sub.clients) {
          if (client.lastProjSig === sig) continue;
          client.skipInitialProjection = false;
          client.lastProjSig = sig;
          try { client.send('t3_projection', projection); } catch { /* ignore */ }
        }
      } catch { /* ignore transient error */ }
    }, 250);
    sub.refreshTimer.unref?.();
  }

  _wakeThreadStream(threadId, { attach = true } = {}) {
    const sub = this.threadSubs.get(threadId);
    if (!sub) return;
    if (!sub.unsub) {
      for (const client of sub.clients) client.skipInitialProjection = false;
      if (attach) {
        void this._ensureThreadStream(threadId).catch(() => {});
      } else {
        this._scheduleThreadRefresh(threadId);
      }
    }
  }

  async _ensureThreadStream(threadId) {
    const sub = this.threadSubs.get(threadId);
    if (!sub || sub.unsub || this.closed) return;
    sub.unsub = await this.subscribeRpc(
      'orchestration.subscribeThread',
      {
        threadId,
        acceptBoundedSnapshot: true,
        acceptPrunedOffWindowMessages: true,
        acceptTextDeltas: true
      },
      item => this._handleThreadItem(threadId, item),
      () => {
        if (sub.unsub) sub.unsub = null;
      }
    );
  }

  _handleThreadItem(threadId, item) {
    const sub = this.threadSubs.get(threadId);
    if (!sub || !item || typeof item !== 'object') return;
    if (item.kind === 'snapshot' && item.projection) {
      const projection = normalizeProjection(item.projection);
      const sig = projection.projectionSig || projectionSignature(projection);
      sub.projection = projection;
      this.localImagesByThread.set(threadId, extractLocalImagePaths(projection.items));
      for (const client of sub.clients) {
        if (client.skipInitialProjection) {
          client.skipInitialProjection = false;
          client.lastProjSig = sig;
          continue;
        }
        if (client.lastProjSig === sig) continue;
        client.lastProjSig = sig;
        try { client.send('t3_projection', projection); } catch { /* ignore */ }
      }
      return;
    }
    if (item.kind === 'text-delta') {
      for (const client of sub.clients) {
        client.lastProjSig = null;
        client.skipInitialProjection = false;
      }
      this._broadcastThread(threadId, 't3_delta', {
        threadId,
        target: item.target,
        id: item.id,
        mirrorItemId: item.mirrorItemId || null,
        offset: item.offset ?? 0,
        chunk: String(item.chunk || ''),
        done: Boolean(item.done)
      });
      return;
    }
    if (item.kind === 'event') {
      this._scheduleThreadRefresh(threadId);
    }
  }

  subscribeClient({ threadId = null, send, skipShell = false, shellSeq = null, skipProjection = false, projSig = null }) {
    if (this.shellIdleTimer) {
      clearTimeout(this.shellIdleTimer);
      this.shellIdleTimer = null;
    }
    const parsedShellSeq = shellSeq != null && shellSeq !== '' && Number.isFinite(Number(shellSeq)) ? Number(shellSeq) : null;
    const client = {
      threadId: threadId || null,
      send,
      lastShellSeq: parsedShellSeq,
      lastProjSig: projSig ? String(projSig) : null,
      skipShell: Boolean(skipShell),
      skipInitialProjection: Boolean(skipProjection)
    };
    this.sseClients.add(client);

    const cacheSeq = this.shellCache.snapshotSequence != null ? Number(this.shellCache.snapshotSequence) : null;
    if ((this.shellCache.threads.size || this.shellCache.projects.size)
      && !client.skipShell
      && !(client.lastShellSeq != null && cacheSeq != null && client.lastShellSeq === cacheSeq)) {
      try {
        send('t3_shell', this._shellPayload());
        client.lastShellSeq = cacheSeq;
      } catch { /* ignore */ }
    }

    let threadSub = null;
    if (client.threadId) {
      threadSub = this.threadSubs.get(client.threadId);
      if (!threadSub) {
        threadSub = { clients: new Set(), unsub: null, refreshTimer: null, projection: null };
        this.threadSubs.set(client.threadId, threadSub);
      }
      threadSub.clients.add(client);
      if (threadSub.projection) {
        const sig = threadSub.projection.projectionSig || projectionSignature(threadSub.projection);
        if (!client.skipInitialProjection && client.lastProjSig !== sig) {
          try {
            send('t3_projection', threadSub.projection);
            client.lastProjSig = sig;
          } catch { /* ignore */ }
        }
      }
    }

    void this.ensureSocket()
      .then(async () => {
        if (!this.sseClients.has(client)) return;
        send('t3_status', { available: true });
        await this._ensureShellStream();
        if (client.threadId && this.threadSubs.has(client.threadId)) {
          if (!client.skipInitialProjection || this._shouldAttachThreadStream(client.threadId)) {
            await this._ensureThreadStream(client.threadId);
          }
        }
      })
      .catch(error => {
        if (!this.sseClients.has(client)) return;
        try { send('t3_status', { available: false, reason: error.message || '本机 T3 Code 未启动或无法连接' }); } catch { /* ignore */ }
        this._scheduleReconnect();
      });

    let disposed = false;
    return () => {
      if (disposed) return;
      disposed = true;
      this.sseClients.delete(client);
      if (client.threadId) {
        const sub = this.threadSubs.get(client.threadId);
        if (sub) {
          sub.clients.delete(client);
          if (sub.clients.size === 0) {
            if (sub.refreshTimer) clearTimeout(sub.refreshTimer);
            sub.unsub?.();
            this.threadSubs.delete(client.threadId);
          }
        }
      }
      if (this.sseClients.size === 0) {
        if (this.shellIdleMs > 0 && this.shellSub && !this.closed) {
          if (!this.shellIdleTimer) {
            this.shellIdleTimer = setTimeout(() => {
              this.shellIdleTimer = null;
              if (this.sseClients.size === 0) {
                this.shellSub?.();
                this.shellSub = null;
              }
            }, this.shellIdleMs);
            this.shellIdleTimer.unref?.();
          }
        } else {
          this.shellSub?.();
          this.shellSub = null;
        }
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
      }
    };
  }

  async close() {
    this.closed = true;
    if (this.shellIdleTimer) {
      clearTimeout(this.shellIdleTimer);
      this.shellIdleTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.shellSub?.();
    this.shellSub = null;
    for (const sub of this.threadSubs.values()) {
      if (sub.refreshTimer) clearTimeout(sub.refreshTimer);
      sub.unsub?.();
    }
    this.threadSubs.clear();
    this.sseClients.clear();
    this._failPending(new Error('T3 桥接已关闭'));
    if (this.ws) {
      try { this.ws.close(); } catch { /* ignore */ }
      this.ws = null;
    }
    const sid = this.session?.sessionId;
    this.session = null;
    this.removeSessionFile();
    if (sid) {
      const baseArgs = this.t3Home ? ['--base-dir', this.t3Home] : [];
      await this.runT3(['auth', 'session', 'revoke', sid, ...baseArgs]).catch(() => {});
    }
  }
}
