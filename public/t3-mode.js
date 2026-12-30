import { renderChatgptMarkdown } from './chatgpt-markdown.js';
import { syncHtml } from './dom-sync.js';
import { projectBadgeHtml, relativeTimeZh, workingElapsedZh, escapeHtml } from './project-badge.js';
import { buildEffortFxHtml } from './effort-fx.js';
import { HAMMER_ICON_SVG, CHEVRON_DOWN_SVG, groupT3ItemsIntoTurns, enhanceFileLinkHtml } from './t3-timeline.js';
import { updateInspectorDiffPopover, bindInspectorDiffPopover, openDiffModal, createMinimapController, formatQuotedSelection } from './t3-chrome.js';
import { serializeCitationsIntoPrompt, renderCitationChipsHtml, renderSentCitationsHtml } from './t3-sidechat.js';

const STORAGE_THREAD = 'codex-relay-t3-active-thread';
const STORAGE_PROJECT_FILTER = 'codex-relay-t3-project-filter';
const STORAGE_SIDEBAR_LIMIT = 'codex-relay-sidebar-limit';
const COPY_ICON_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const CHECK_ICON_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
function parseSidebarLimit(raw) {
  if (raw === 'all') return 'all';
  const n = Number(raw);
  return [5, 10, 20].includes(n) ? n : 10;
}
const MAX_ATTACHMENTS = 4;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const STATUS_LABELS = {
  idle: '空闲',
  running: '运行中',
  waiting: '待审批',
  pending: '待审批',
  failed: '失败',
  error: '出错',
  stopped: '已停止',
  completed: '已完成'
};
const RUNTIME_MODES = [
  { id: 'approval-required', label: '需要审批', short: '需审批', desc: '执行命令和修改文件前先确认。' },
  { id: 'auto', label: '自动执行', short: '自动', desc: '自动接受常规编辑，风险操作前确认。' },
  { id: 'full-access', label: '完全访问', short: '完全访问', desc: '允许执行命令和编辑，无需确认。' }
];
const REQUEST_KIND_LABELS = {
  command: '命令审批',
  'file-change': '文件修改审批',
  'file-read': '文件读取审批',
  'mcp-elicitation': 'MCP 请求',
  permission: '权限请求',
  dynamic_tool_call: '工具调用审批',
  user_input: '等待回答',
  auth_refresh: '认证刷新'
};
const ACTIVITY_LABELS = {
  command: '执行命令',
  file_change: '修改文件',
  tool: '工具调用',
  reasoning: '思考',
  todo_list: '更新计划',
  checkpoint: '保存快照',
  activity: '活动'
};

function providerShortLabel(instanceId, catalog) {
  const found = catalog?.providers?.find(p => p.instanceId === instanceId);
  if (found?.name) return found.name;
  if (/antigravity/i.test(instanceId)) return 'Antigravity';
  if (/claude/i.test(instanceId)) return 'Claude Code';
  if (/deepseek|dsh/i.test(instanceId)) return 'DeepSeek Harness';
  if (/codex/i.test(instanceId)) return 'Codex';
  if (/^pi$/i.test(instanceId)) return 'Pi';
  return instanceId || '未知';
}

function providerTinyTag(instanceId) {
  if (/antigravity/i.test(instanceId)) return 'AGY';
  if (/claude/i.test(instanceId)) return 'Claude';
  if (/deepseek|dsh/i.test(instanceId)) return 'DSH';
  if (/codex/i.test(instanceId)) return 'Codex';
  if (/^pi$/i.test(instanceId)) return 'Pi';
  return (instanceId || '').slice(0, 6);
}

function providerBadgeClass(instanceId) {
  if (/antigravity/i.test(instanceId)) return 'antigravity';
  if (/claude/i.test(instanceId)) return 'claude';
  if (/deepseek|dsh/i.test(instanceId)) return 'dsh';
  if (/codex/i.test(instanceId)) return 'codex';
  if (/^pi$/i.test(instanceId)) return 'pi';
  return 'default';
}

function providerIconSvg(instanceId) {
  if (instanceId === 'all') {
    return '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="m12 2.5 2.9 5.88 6.5.94-4.7 4.58 1.11 6.47L12 17.3l-5.81 3.07 1.11-6.47-4.7-4.58 6.5-.94L12 2.5Z"/></svg>';
  }
  if (/codex/i.test(instanceId)) {
    return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a4.5 4.5 0 0 1 3.9 2.25A4.5 4.5 0 0 1 20.4 10a4.5 4.5 0 0 1-1.9 5.85A4.5 4.5 0 0 1 12 21a4.5 4.5 0 0 1-3.9-2.25A4.5 4.5 0 0 1 3.6 14a4.5 4.5 0 0 1 1.9-5.85A4.5 4.5 0 0 1 12 3Z"/><circle cx="12" cy="12" r="2.2"/></svg>';
  }
  if (/claude/i.test(instanceId)) {
    return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#e07a5f" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 3v18M4.2 7.5l15.6 9M19.8 7.5l-15.6 9M7.5 4.2l9 15.6M16.5 4.2l-9 15.6"/></svg>';
  }
  if (/antigravity/i.test(instanceId)) {
    return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5.5 19.5c2.2-6 4.4-13.5 6.5-13.5s4.3 7.5 6.5 13.5" stroke="#4f8ff7" stroke-width="2.4" stroke-linecap="round"/><path d="M8.5 19.5c1.3-3.5 2.4-7 3.5-7s2.2 3.5 3.5 7" stroke="#22d3ee" stroke-width="1.8" stroke-linecap="round"/></svg>';
  }
  if (/deepseek|dsh|acp/i.test(instanceId)) {
    return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14"/></svg>';
  }
  return '<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="4"/></svg>';
}

function runtimeModeIconSvg(modeId) {
  if (modeId === 'approval-required') {
    return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="9" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';
  }
  if (modeId === 'auto') {
    return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  }
  return '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5 19.5 5.5V11c0 4.8-3.2 8.7-7.5 10.5C7.7 19.7 4.5 15.8 4.5 11V5.5L12 2.5Z"/><path d="m4.5 4.5 15 15"/></svg>';
}

function effortTierKey(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9_-]/g, '');
}

const t3MarkdownCache = new Map();
const MAX_T3_MARKDOWN_CACHE = 400;

export function renderT3Markdown(text, threadId) {
  const tokens = [];
  const raw = String(text ?? '');
  const cacheKey = `${threadId || ''}\0${raw}`;
  const cached = t3MarkdownCache.get(cacheKey);
  if (cached !== undefined) {
    t3MarkdownCache.delete(cacheKey);
    t3MarkdownCache.set(cacheKey, cached);
    return cached;
  }
  const replaced = raw.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (full, alt, target) => {
    let clean = target;
    try { clean = decodeURIComponent(target); } catch { /* keep raw */ }
    if (/^file:\/\//i.test(clean)) clean = clean.replace(/^file:\/\/\/?/i, '');
    if (/^\/[A-Za-z]:[\\/]/.test(clean)) clean = clean.slice(1);
    const isLocal = /^[A-Za-z]:[\\/]/.test(clean) || (clean.startsWith('/') && !clean.startsWith('//'));
    const isImg = /\.(png|jpe?g|webp|gif)$/i.test(clean);
    if (!isLocal || !isImg || !threadId) return full;
    const src = `/api/t3/threads/${encodeURIComponent(threadId)}/local-image?path=${encodeURIComponent(clean)}`;
    const id = `\u0000T3IMG${tokens.length}\u0000`;
    tokens.push(`<figure class="t3-inline-image"><img loading="lazy" src="${escapeHtml(src)}" alt="${escapeHtml(alt || '图片')}" /><figcaption>${escapeHtml(alt || clean.split(/[\\/]/).pop() || '')}</figcaption></figure>`);
    return id;
  });
  let html = renderChatgptMarkdown(replaced);
  html = html.replace(/<p>\s*\u0000T3IMG(\d+)\u0000\s*<\/p>/g, (_, idx) => tokens[Number(idx)] || '');
  html = html.replace(/\u0000T3IMG(\d+)\u0000/g, (_, idx) => tokens[Number(idx)] || '');
  html = html.replace(/<pre><code>/g, '<div class="t3-code-wrap"><button type="button" class="t3-code-copy" data-copy-code="true">复制</button><pre><code>');
  html = html.replace(/<\/code><\/pre>/g, '</code></pre></div>');
  html = enhanceFileLinkHtml(html);
  t3MarkdownCache.set(cacheKey, html);
  if (t3MarkdownCache.size > MAX_T3_MARKDOWN_CACHE) {
    const oldest = t3MarkdownCache.keys().next().value;
    if (oldest !== undefined) t3MarkdownCache.delete(oldest);
  }
  return html;
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

async function copyText(text, button) {
  try {
    await navigator.clipboard.writeText(text);
    if (!button) return;
    const originalHtml = button.innerHTML;
    button.textContent = '已复制';
    button.classList.add('copied');
    setTimeout(() => { button.innerHTML = originalHtml; button.classList.remove('copied'); }, 1400);
  } catch { /* clipboard unavailable */ }
}

function isRunningStatus(thread) {
  return Boolean(thread && (thread.status === 'running' || thread.activeRunId));
}

function clientProjectionSig(projection) {
  if (!projection) return '';
  if (projection.projectionSig) return String(projection.projectionSig);
  const t = projection.thread || {};
  const items = Array.isArray(projection.items) ? projection.items : [];
  let textLen = 0;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (!it) continue;
    textLen += String(it.text || '').length + String(it.output || '').length;
  }
  const last = items.length ? items[items.length - 1] : null;
  const lastLen = last ? (String(last.text || '').length + String(last.output || '').length) : 0;
  const reqIds = Array.isArray(projection.pendingRequests)
    ? projection.pendingRequests.map(r => r?.id || '').join(',')
    : '';
  const lr = t.limitRecovery || {};
  const ul = projection.usageLimit || {};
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

export function setupT3Mode({ api, closeMobileNavigation = () => {}, inspector = {}, onOpenSideChat = null, onSideChatEvent = null, onEditCitationNote = null, onActiveThreadChange = null, storage = globalThis.localStorage } = {}) {
  const get = id => document.getElementById(id);
  const relationsCache = new Map();
  const relationsLoads = new Set();
  const projectionCache = new Map();
  const MAX_PROJECTION_CACHE = 15;
  const getCachedProjection = id => {
    if (!id || !projectionCache.has(id)) return null;
    const hit = projectionCache.get(id);
    projectionCache.delete(id);
    projectionCache.set(id, hit);
    return hit;
  };
  const setCachedProjection = (id, proj) => {
    if (!id || !proj) return;
    projectionCache.delete(id);
    projectionCache.set(id, proj);
    if (projectionCache.size > MAX_PROJECTION_CACHE) {
      const oldest = projectionCache.keys().next().value;
      if (oldest !== undefined) projectionCache.delete(oldest);
    }
  };
  const state = {
    active: false,
    bootstrapped: false,
    bootstrapSeq: 0,
    loadingBootstrap: false,
    loadingThreadId: null,
    available: false,
    reason: '',
    fullUiUrl: 'http://127.0.0.1:4327/',
    catalog: { providers: [], runtimeModes: RUNTIME_MODES, interactionModes: [] },
    projects: new Map(),
    threads: new Map(),
    shellSnapshotSequence: null,
    activeThreadId: null,
    draftNewProjectId: null,
    projection: null,
    search: '',
    statusFilter: 'all',
    providerFilter: 'all',
    projectFilter: '',
    projectSearch: '',
    defaultLimit: 10,
    feedLimit: 10,
    workingCollapsed: false,
    settledCollapsed: true,
    settledLimit: 30,
    filterOpen: false,
    drafts: new Map(),
    citationsByKey: new Map(),
    questionDrafts: new Map(),
    attachments: [],
    composer: { instanceId: '', model: '', options: {}, runtimeMode: 'full-access', interactionMode: 'default' },
    popoverProviderId: 'all',
    modelSearch: '',
    lastNonPersistentEffort: '',
    pendingSettingsThreadId: null,
    pendingSettingsUntil: 0,
    settingsSaveTimer: null,
    slashState: { open: false, items: [], activeIndex: 0 },
    sending: false,
    eventSource: null,
    eventThreadId: null,
    deltaRaf: null,
    sidebarRaf: null,
    timelineRaf: null,
    lastRenderedTimelineKey: null,
    relationsTimer: null,
    dirtyDeltaIds: new Set(),
    stickToBottom: true,
    openWorkKeys: new Set(),
    closedWorkKeys: new Set(),
    openGroupKeys: new Set()
  };
  const t3Minimap = createMinimapController(get('t3Messages'), get('t3Minimap'), {
    turnSelector: '.t3-turn',
    getTurnLabel: el => el.querySelector('.t3-user-msg .bubble')?.textContent?.trim() || '对话回合'
  });
  bindInspectorDiffPopover();

  try {
    state.activeThreadId = storage?.getItem(STORAGE_THREAD) || null;
    state.projectFilter = storage?.getItem(STORAGE_PROJECT_FILTER) || '';
    const savedLim = parseSidebarLimit(storage?.getItem(STORAGE_SIDEBAR_LIMIT));
    state.defaultLimit = savedLim;
    state.feedLimit = savedLim;
  } catch { /* optional storage */ }

  function syncSidebarLimitButtons() {
    document.querySelectorAll('#t3FilterDrawer [data-sidebar-limit]').forEach(btn => {
      btn.setAttribute('aria-pressed', String(btn.dataset.sidebarLimit === String(state.defaultLimit)));
    });
  }
  syncSidebarLimitButtons();

  function saveProjectFilter() {
    try {
      if (state.projectFilter) storage?.setItem(STORAGE_PROJECT_FILTER, state.projectFilter);
      else storage?.removeItem(STORAGE_PROJECT_FILTER);
    } catch {}
  }

  function saveActiveThread() {
    try {
      if (state.activeThreadId) storage?.setItem(STORAGE_THREAD, state.activeThreadId);
      else storage?.removeItem(STORAGE_THREAD);
    } catch {}
  }

  function draftKey() {
    return state.activeThreadId || (state.draftNewProjectId ? `__new__:${state.draftNewProjectId}` : '__new__');
  }

  function autoResizeInput() {
    const el = get('t3PromptInput');
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
  }

  function getT3Citations(key = draftKey()) {
    return state.citationsByKey.get(key) || [];
  }

  function renderT3CitationTray() {
    const tray = get('t3CitationTray');
    if (!tray) return;
    const list = getT3Citations();
    tray.classList.toggle('hidden', !list.length);
    tray.innerHTML = list.length ? renderCitationChipsHtml(list) : '';
  }

  function updateSendButtonState() {
    const sendBtn = get('t3SendBtn'), steerBtn = get('t3SteerBtn'), stopBtn = get('t3StopBtn');
    const thread = state.projection?.thread || state.threads.get(state.activeThreadId) || null;
    const running = isRunningStatus(thread);
    const hasContent = Boolean((get('t3PromptInput')?.value || '').trim() || state.attachments.length || getT3Citations().length);
    const canSend = hasContent && !state.sending && Boolean(state.activeThreadId || state.draftNewProjectId);
    if (sendBtn) {
      sendBtn.disabled = !canSend;
      sendBtn.classList.toggle('hidden-for-stop', running && !hasContent);
    }
    if (stopBtn) {
      stopBtn.disabled = !running;
      stopBtn.classList.toggle('hidden-for-send', running && hasContent);
    }
    if (steerBtn) steerBtn.disabled = !canSend;
  }

  function updateFullUiLinks() {
    const link = get('t3FullUiLink'), convLink = get('t3ConvFullLink');
    if (link) link.href = state.fullUiUrl;
    if (convLink) {
      convLink.href = state.activeThreadId
        ? `${state.fullUiUrl.replace(/\/$/, '')}/?thread=${encodeURIComponent(state.activeThreadId)}`
        : state.fullUiUrl;
    }
  }

  function updateStatusUi() {
    const dot = get('t3StatusDot'), label = get('t3StatusLabel'), banner = get('t3Banner');
    if (dot) dot.classList.toggle('offline', !state.available);
    if (label) label.textContent = state.available ? '已连接' : '未连接';
    if (banner) {
      if (state.available) {
        banner.classList.add('hidden');
        banner.textContent = '';
      } else {
        banner.classList.remove('hidden');
        banner.textContent = state.reason || '本机 T3 Code 未启动或无法连接';
      }
    }
    const threads = [...state.threads.values()];
    const activeCount = threads.filter(t => isRunningStatus(t) || t.pendingRequest).length;
    const badge = get('t3TabBadge');
    if (badge) {
      if (activeCount > 0) {
        badge.textContent = String(activeCount);
        badge.classList.remove('hidden');
      } else {
        badge.classList.add('hidden');
      }
    }
    const filterDot = get('t3FilterDot');
    if (filterDot) {
      filterDot.classList.toggle('hidden', !(state.projectFilter || state.statusFilter !== 'all' || state.providerFilter !== 'all'));
    }
    updateFullUiLinks();
  }

  function closePopovers() {
    get('t3ModelPopover')?.classList.add('hidden');
    get('t3ModelBtn')?.setAttribute('aria-expanded', 'false');
    get('t3ModePopover')?.classList.add('hidden');
    get('t3ModeBtn')?.setAttribute('aria-expanded', 'false');
  }

  function selectedProviderObj(id = state.composer.instanceId) {
    const providers = state.catalog.providers || [];
    return providers.find(p => p.instanceId === id) || providers[0] || null;
  }

  function selectedModelObj(provider = selectedProviderObj(), slug = state.composer.model) {
    const models = provider?.models || [];
    return models.find(m => m.slug === slug) || models.find(m => m.isDefault) || models[0] || null;
  }

  function getModelOptionDescriptors(model) {
    const opts = Array.isArray(model?.options) ? model.options : [];
    const effortDesc = opts.find(o => /effort|thought/i.test(o.id)) || opts.find(o => o.id !== 'serviceTier' && o.id !== 'cyberAccessProgram' && o.options?.length) || null;
    const tierDesc = opts.find(o => o.id === 'serviceTier' && o.options?.some(x => ['priority', 'fast', 'ultrafast'].includes(x.id))) || null;
    return { effortDesc, tierDesc };
  }

  function ensureValidComposerSelection() {
    const provider = selectedProviderObj(state.composer.instanceId);
    if (!provider) return;
    state.composer.instanceId = provider.instanceId;
    const model = selectedModelObj(provider, state.composer.model);
    if (!model) return;
    state.composer.model = model.slug;
    const { effortDesc, tierDesc } = getModelOptionDescriptors(model);
    const next = {};
    if (effortDesc && effortDesc.options?.length) {
      const wanted = state.composer.options?.[effortDesc.id];
      const opt = effortDesc.options.find(o => o.id === wanted) || effortDesc.options.find(o => o.isDefault) || effortDesc.options[0];
      next[effortDesc.id] = opt.id;
    }
    if (tierDesc && tierDesc.options?.length) {
      const wantedTier = state.composer.options?.[tierDesc.id];
      if (wantedTier && tierDesc.options.some(o => o.id === wantedTier)) {
        next[tierDesc.id] = wantedTier;
      }
    }
    state.composer.options = next;
  }

  function currentModelSummary() {
    const provider = selectedProviderObj(state.composer.instanceId);
    if (!provider) return '选择模型';
    const model = selectedModelObj(provider, state.composer.model);
    const parts = [model?.name || provider.name];
    const { effortDesc } = getModelOptionDescriptors(model);
    if (effortDesc && state.composer.options?.[effortDesc.id]) {
      const opt = effortDesc.options.find(o => o.id === state.composer.options[effortDesc.id]);
      if (opt?.label) parts.push(opt.label);
    }
    return parts.join(' ');
  }

  function renderEffortPanel() {
    const effortWrap = get('t3PopoverEffort');
    const effortLabel = get('t3PopoverEffortLabel');
    const effortModel = get('t3PopoverEffortModel');
    const effortBody = get('t3PopoverEffortOptions');
    if (!effortWrap || !effortBody) return;
    const activeProvider = selectedProviderObj(state.composer.instanceId);
    const activeModel = selectedModelObj(activeProvider, state.composer.model);
    if (effortModel) effortModel.textContent = activeModel?.name || '';
    const { effortDesc, tierDesc } = getModelOptionDescriptors(activeModel);
    if (effortLabel) effortLabel.textContent = (!effortDesc?.label || /^reasoning(?:\s*effort)?$/i.test(effortDesc.label)) ? '推理强度' : effortDesc.label;
    if (!effortDesc || !effortDesc.options?.length) {
      effortBody.innerHTML = '<div class="t3-mp-no-effort">没有可选的推理强度</div>';
      return;
    }
    const allOpts = effortDesc.options.filter(o => o.id !== '_t3/empty');
    if (!allOpts.length) {
      effortBody.innerHTML = '<div class="t3-mp-no-effort">没有可选的推理强度</div>';
      return;
    }
    const sliderOpts = allOpts.filter(o => String(o.id).toLowerCase() !== 'persistent');
    const hasPersistent = allOpts.some(o => String(o.id).toLowerCase() === 'persistent');
    const curVal = state.composer.options?.[effortDesc.id] ?? allOpts[0].id;
    const curOpt = allOpts.find(o => o.id === curVal) || allOpts[0];
    const isPersistent = String(curOpt.id).toLowerCase() === 'persistent';
    if (!isPersistent) state.lastNonPersistentEffort = curOpt.id;
    const sliderIdx = isPersistent
      ? Math.max(0, sliderOpts.length - 1)
      : Math.max(0, sliderOpts.findIndex(o => o.id === curOpt.id));
    const fillPct = isPersistent ? 100 : (sliderOpts.length > 1 ? (sliderIdx / (sliderOpts.length - 1)) * 100 : 100);
    const tierKey = isPersistent ? 'persistent' : effortTierKey(curOpt.id);
    const curTierVal = tierDesc ? (state.composer.options?.[tierDesc.id] || 'default') : 'default';
    const isFast = Boolean(tierDesc && ['priority', 'fast', 'ultrafast'].includes(curTierVal));
    const speedAttr = isFast ? (curTierVal === 'ultrafast' ? 'ultrafast' : 'priority') : '';
    const isHighlighted = ['ultra', 'ultrathink'].includes(tierKey);
    const highQuota = isPersistent || isHighlighted || isFast;
    const fxSig = `${isPersistent ? 1 : 0}:${isHighlighted ? 1 : 0}:${speedAttr}`;
    const fastBtn = tierDesc
      ? `<button type="button" class="fast-toggle t3-mp-fast-btn" data-t3-fast-toggle="${escapeHtml(tierDesc.id)}" aria-pressed="${isFast}" title="Fast 加速模式"><svg width="15" height="16" viewBox="0 0 20 22" fill="none" aria-hidden="true"><path d="m11.5 1-9 12h7L8.5 21l9-12h-7l1-8Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg></button>`
      : '';
    const dots = sliderOpts.map((_, i) => `<i${i <= sliderIdx || isPersistent ? ' class="passed"' : ''}></i>`).join('');
    const persistentBtn = hasPersistent
      ? `<button type="button" class="persistent-toggle" data-t3-persistent-toggle="${escapeHtml(effortDesc.id)}" aria-pressed="${isPersistent}" aria-label="Persistent 持久模式" title="Persistent（深度持续思考）">∞</button>`
      : '';
    const stops = allOpts.length <= 8
      ? `<div class="t3-effort-stops">${allOpts.map(o => `<button type="button" class="t3-effort-stop${o.id === curOpt.id ? ' active' : ''}" data-pick-option-id="${escapeHtml(effortDesc.id)}" data-pick-option-val="${escapeHtml(o.id)}">${escapeHtml(o.label)}</button>`).join('')}</div>`
      : '';
    effortBody.innerHTML = `<div class="t3-mp-effort-card" data-effort="${escapeHtml(tierKey)}">`
      + `<div class="t3-mp-effort-title-row">${fastBtn}<strong class="strength-title" data-effort="${escapeHtml(tierKey)}">${escapeHtml(curOpt.label)}</strong></div>`
      + (highQuota ? '<p class="effort-quota-hint">使用额度消耗更快</p>' : '')
      + `<div class="effort-bar-row${isPersistent ? ' is-persistent' : ''}" data-effort="${escapeHtml(tierKey)}" data-highlighted="${isHighlighted}" data-speed="${escapeHtml(speedAttr)}" data-fx-sig="${escapeHtml(fxSig)}">`
      + `<div class="effort-slider"><div class="effort-track-fill" style="--effort-fill:${fillPct}%"><div class="effort-fx-host" aria-hidden="true">${buildEffortFxHtml({ rotating: isPersistent, highlighted: isHighlighted, speed: speedAttr })}</div></div><div class="effort-dots" aria-hidden="true">${dots}</div>`
      + `<input type="range" min="0" max="${Math.max(0, sliderOpts.length - 1)}" step="1" value="${sliderIdx}" data-t3-effort-slider="${escapeHtml(effortDesc.id)}" style="--effort-fill:${fillPct}%" aria-label="${escapeHtml(effortDesc.label || '推理强度')}" aria-valuetext="${escapeHtml(curOpt.label)}"${sliderOpts.length < 2 && !hasPersistent ? ' disabled' : ''}></div>`
      + `${persistentBtn}</div>`
      + `${stops}</div>`;
  }

  function renderModelPopover() {
    const providers = state.catalog.providers || [];
    const provContainer = get('t3PopoverProviders');
    const modContainer = get('t3PopoverModels');
    if (!provContainer || !modContainer) return;
    if (!providers.length) {
      provContainer.replaceChildren();
      modContainer.innerHTML = '<div class="muted t3-popover-empty">暂无可用模型</div>';
      renderEffortPanel();
      return;
    }
    const viewingId = state.popoverProviderId === 'all' || providers.some(p => p.instanceId === state.popoverProviderId)
      ? state.popoverProviderId
      : 'all';
    state.popoverProviderId = viewingId;

    const railItems = [{ id: 'all', title: '全部模型' }, ...providers.map(p => ({ id: p.instanceId, title: p.name }))];
    provContainer.innerHTML = railItems.map(item =>
      `<button type="button" role="tab" class="t3-mp-rail-btn${item.id === viewingId ? ' active' : ''}" data-pick-provider="${escapeHtml(item.id)}" aria-selected="${item.id === viewingId}" title="${escapeHtml(item.title)}" aria-label="${escapeHtml(item.title)}">${providerIconSvg(item.id)}</button>`
    ).join('');

    const q = state.modelSearch.trim().toLowerCase();
    const listModels = (provList) => provList.flatMap(p => (p.models || []).map(m => ({ provider: p, model: m })));
    const scopedProviders = viewingId === 'all' ? providers : providers.filter(p => p.instanceId === viewingId);
    let entries = listModels(scopedProviders);
    if (q) {
      entries = entries.filter(e => `${e.model.name || ''} ${e.model.slug || ''} ${e.provider.name || ''}`.toLowerCase().includes(q));
      if (!entries.length && viewingId !== 'all') {
        entries = listModels(providers).filter(e => `${e.model.name || ''} ${e.model.slug || ''} ${e.provider.name || ''}`.toLowerCase().includes(q));
      }
    }
    if (!entries.length) {
      modContainer.innerHTML = '<div class="muted t3-popover-empty">没有匹配的模型</div>';
    } else {
      modContainer.innerHTML = entries.map(({ provider, model }) => {
        const isSelected = provider.instanceId === state.composer.instanceId && model.slug === state.composer.model;
        return `<button type="button" class="t3-popover-model-row${isSelected ? ' selected' : ''}" data-pick-provider="${escapeHtml(provider.instanceId)}" data-pick-model="${escapeHtml(model.slug)}">`
          + `<span class="t3-model-row-main"><span class="t3-model-row-icon">${providerIconSvg(provider.instanceId)}</span><span class="t3-model-row-name">${escapeHtml(model.name)}</span></span>`
          + `${isSelected ? '<i aria-hidden="true">✓</i>' : ''}</button>`;
      }).join('');
    }
    renderEffortPanel();
  }

  function renderModePopover() {
    const container = get('t3ModeRuntimeOptions');
    if (!container) return;
    const modes = RUNTIME_MODES.map(meta => {
      const cat = state.catalog.runtimeModes?.find(x => x.id === meta.id);
      return { id: meta.id, label: cat?.label || meta.label, desc: meta.desc };
    });
    container.innerHTML = modes.map(m => {
      const active = state.composer.runtimeMode === m.id;
      return `<button type="button" role="radio" aria-checked="${active}" class="t3-perm-seg-btn${active ? ' selected' : ''}" data-pick-runtime="${escapeHtml(m.id)}" title="${escapeHtml(m.label)}" aria-label="${escapeHtml(m.label)}">${runtimeModeIconSvg(m.id)}</button>`;
    }).join('');
    const current = modes.find(m => m.id === state.composer.runtimeMode) || modes[modes.length - 1];
    const titleEl = get('t3ModeActiveTitle'), descEl = get('t3ModeActiveDesc');
    if (titleEl) titleEl.textContent = current.label;
    if (descEl) descEl.textContent = current.desc;
    const planBtn = get('t3PlanModeBtn');
    if (planBtn) {
      const isPlan = state.composer.interactionMode === 'plan';
      planBtn.setAttribute('aria-pressed', String(isPlan));
      planBtn.classList.toggle('active', isPlan);
    }
  }

  function syncComposerControls(thread = state.projection?.thread) {
    const protectPending = thread && state.pendingSettingsThreadId === thread.id && Date.now() < state.pendingSettingsUntil;
    if (thread?.modelSelection && !protectPending) {
      state.composer.instanceId = thread.modelSelection.instanceId || thread.providerInstanceId || '';
      state.composer.model = thread.modelSelection.model || '';
      state.composer.options = thread.modelSelection.options ? { ...thread.modelSelection.options } : {};
      state.composer.runtimeMode = thread.runtimeMode || 'full-access';
      state.composer.interactionMode = thread.interactionMode || 'default';
    }
    ensureValidComposerSelection();
    const provider = selectedProviderObj(state.composer.instanceId);
    const model = selectedModelObj(provider, state.composer.model);
    const { effortDesc, tierDesc } = getModelOptionDescriptors(model);
    const modelLabel = get('t3ModelBtnLabel'), modelIcon = get('t3ModelBtnIcon'), fastIcon = get('t3FastIndicator');
    if (modelIcon) modelIcon.innerHTML = provider ? providerIconSvg(provider.instanceId) : '';
    if (modelLabel) {
      if (!provider || !model) {
        modelLabel.textContent = '选择模型';
      } else {
        const effVal = effortDesc ? state.composer.options?.[effortDesc.id] : null;
        const effOpt = effortDesc?.options?.find(o => o.id === effVal && o.id !== '_t3/empty');
        const tierKey = effortTierKey(effOpt?.id);
        modelLabel.innerHTML = `<span class="model-trigger-name">${escapeHtml(model.name)}</span>${effOpt?.label ? ` <span class="model-trigger-effort" data-effort="${escapeHtml(tierKey)}">${escapeHtml(effOpt.label)}</span>` : ''}`;
      }
    }
    if (fastIcon) {
      const tierVal = tierDesc ? state.composer.options?.[tierDesc.id] : '';
      fastIcon.classList.toggle('hidden', !['priority', 'fast', 'ultrafast'].includes(tierVal));
    }
    const modeLabel = get('t3ModeBtnLabel'), modeIcon = get('t3ModeBtnIcon'), planBadge = get('t3PlanBadge');
    const meta = RUNTIME_MODES.find(m => m.id === state.composer.runtimeMode) || RUNTIME_MODES[2];
    if (modeIcon) modeIcon.innerHTML = runtimeModeIconSvg(meta.id);
    if (modeLabel) modeLabel.textContent = meta.short;
    if (planBadge) planBadge.classList.toggle('hidden', state.composer.interactionMode !== 'plan');
    const newBar = get('t3NewProjectBar');
    const newSel = get('t3NewProjectSelect');
    const isDraftNew = !state.activeThreadId && Boolean(state.draftNewProjectId);
    if (newBar) newBar.classList.toggle('hidden', !isDraftNew);
    if (newSel && isDraftNew) {
      const projects = [...state.projects.values()];
      newSel.replaceChildren(...projects.map(p => {
        const opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.title;
        return opt;
      }));
      if (state.projects.has(state.draftNewProjectId)) newSel.value = state.draftNewProjectId;
    }
    const running = isRunningStatus(thread);
    const stopBtn = get('t3StopBtn'), steerBtn = get('t3SteerBtn'), sendBtn = get('t3SendBtn');
    if (stopBtn) stopBtn.disabled = !running;
    if (steerBtn) steerBtn.hidden = !running;
    if (sendBtn) {
      sendBtn.title = running ? '排队发送' : '发送';
      sendBtn.setAttribute('aria-label', running ? '排队发送' : '发送消息');
    }
    updateSendButtonState();
    const modelPop = get('t3ModelPopover');
    if (modelPop && !modelPop.classList.contains('hidden')) renderModelPopover();
    const modePop = get('t3ModePopover');
    if (modePop && !modePop.classList.contains('hidden')) renderModePopover();
  }

  function renderProviderFilters() {
    const container = get('t3ProviderFilters');
    if (!container) return;
    const providers = state.catalog.providers || [];
    if (!providers.length) { container.replaceChildren(); return; }
    const chips = [{ id: 'all', name: '全部来源' }, ...providers.map(p => ({ id: p.instanceId, name: providerTinyTag(p.instanceId) }))];
    container.replaceChildren(...chips.map(chip => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 't3-provider-chip';
      btn.dataset.t3Provider = chip.id;
      btn.setAttribute('aria-pressed', String(state.providerFilter === chip.id));
      btn.textContent = chip.name;
      return btn;
    }));
  }

  function matchesFilters(thread) {
    if (state.projectFilter && thread.projectId !== state.projectFilter) return false;
    if (state.statusFilter === 'running' && !isRunningStatus(thread)) return false;
    if (state.statusFilter === 'pending' && !thread.pendingRequest) return false;
    if (state.providerFilter !== 'all' && thread.providerInstanceId !== state.providerFilter) return false;
    const q = state.search.trim().toLowerCase();
    if (q) {
      const project = state.projects.get(thread.projectId);
      const hay = `${thread.title || ''} ${project?.title || ''} ${providerShortLabel(thread.providerInstanceId, state.catalog)}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function renderActiveFilterChip() {
    const chip = get('t3ActiveFilterChip');
    if (!chip) return;
    if (state.projectFilter && !state.projects.has(state.projectFilter)) {
      state.projectFilter = '';
    }
    const chosen = state.projectFilter ? state.projects.get(state.projectFilter) : null;
    chip.classList.toggle('hidden', !chosen);
    if (chosen) {
      chip.innerHTML = `${projectBadgeHtml(chosen.title)}<span>${escapeHtml(chosen.title)}</span><button type="button" id="clearT3ProjectFilter" aria-label="清除项目筛选" title="清除项目筛选">×</button>`;
      get('clearT3ProjectFilter')?.addEventListener('click', () => {
        state.projectFilter = '';
        state.feedLimit = state.defaultLimit;
        saveProjectFilter();
        updateStatusUi();
        if (state.filterOpen) renderProjectPopover();
        renderSidebar();
      });
    } else {
      chip.innerHTML = '';
    }
  }

  function renderProjectPopover() {
    const list = get('t3ProjectPopoverList');
    if (!list) return;
    if (state.projectFilter && !state.projects.has(state.projectFilter)) {
      state.projectFilter = '';
    }
    const counts = new Map();
    let activeTotal = 0;
    for (const thread of state.threads.values()) {
      const isSettled = Boolean(thread.settled || thread.settledAt || thread.settledOverride === 'settled') && !isRunningStatus(thread);
      if (!isSettled) {
        activeTotal++;
        counts.set(thread.projectId, (counts.get(thread.projectId) || 0) + 1);
      }
    }
    const projects = [...state.projects.values()].sort((a, b) => {
      const ap = a.pinnedAt ? 1 : 0, bp = b.pinnedAt ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return (Date.parse(b.updatedAt || '') || 0) - (Date.parse(a.updatedAt || '') || 0);
    });
    const q = state.projectSearch.trim().toLowerCase();
    const matching = q ? projects.filter(p => (p.title || '').toLowerCase().includes(q) || (p.workspaceRoot || '').toLowerCase().includes(q)) : projects;
    const allSel = !state.projectFilter;
    const html = [
      `<button type="button" class="pfp-row${allSel ? ' selected' : ''}" data-t3-filter-project=""><span class="pfp-all-icon" aria-hidden="true">▤</span><span class="pfp-name">所有项目</span><small>${activeTotal}</small>${allSel ? '<i class="pfp-check" aria-hidden="true">✓</i>' : ''}</button>`,
      ...matching.map(p => {
        const sel = state.projectFilter === p.id;
        return `<button type="button" class="pfp-row${sel ? ' selected' : ''}" data-t3-filter-project="${escapeHtml(p.id)}">${projectBadgeHtml(p.title)}<span class="pfp-name">${escapeHtml(p.title)}</span><small>${counts.get(p.id) || 0}</small>${sel ? '<i class="pfp-check" aria-hidden="true">✓</i>' : ''}</button>`;
      })
    ];
    if (!matching.length && q) html.push('<div class="pfp-empty muted">没有匹配的项目</div>');
    list.innerHTML = html.join('');
    renderActiveFilterChip();
  }

  function renderT3Card(thread, { working = false, settled = false } = {}) {
    const project = state.projects.get(thread.projectId);
    const pName = project?.title || '其他项目';
    const dotClass = thread.pendingRequest ? 'waiting' : working ? 'running' : thread.lastError ? 'failed' : 'idle';
    const dotTitle = thread.pendingRequest ? '待审批' : working ? '工作中' : thread.lastError ? '出错' : '';
    const when = relativeTimeZh(thread.updatedAt || thread.createdAt);
    const elapsed = working ? workingElapsedZh(thread.workingSince || thread.updatedAt) : '';
    const tag = providerTinyTag(thread.providerInstanceId);
    const statusText = thread.pendingRequest ? '待审批' : '';
    const topRight = working
      ? `<span class="t3-working-pill"><i class="t3-spinner" aria-hidden="true"></i><span>工作中${elapsed ? ' ' + escapeHtml(elapsed) : ''}</span></span>`
      : `<time class="t3-card-time">${escapeHtml(when)}</time>`;
    const actionBtn = working
      ? ''
      : `<div class="t3-card-actions"><button type="button" class="t3-settle-pill" data-t3-settle="${escapeHtml(thread.id)}" data-settle-value="${settled ? 'false' : 'true'}" title="${settled ? '恢复' : '搞定'}" aria-label="${settled ? '移回活跃' : '标记已搞定'}">${CHECK_ICON_SVG}<span>${settled ? '恢复' : '搞定'}</span></button></div>`;
    return `<div class="t3-card-wrap" data-node-key="t3-card:${escapeHtml(thread.id)}"><button type="button" class="t3-thread-card${thread.id === state.activeThreadId ? ' active' : ''}${working ? ' is-working' : ''}${settled ? ' is-settled' : ''}" data-t3-thread="${escapeHtml(thread.id)}">`
      + `<div class="t3-card-top"><span class="t3-card-proj">${projectBadgeHtml(pName)}<span>${escapeHtml(pName)}</span></span>${topRight}</div>`
      + `<div class="t3-card-title"><i class="t3-dot ${dotClass}" title="${escapeHtml(dotTitle)}"></i><span>${escapeHtml(thread.title || '未命名对话')}</span></div>`
      + `<div class="t3-card-foot"><span class="t3-card-sub">${escapeHtml(statusText)}</span><em class="t3-mini-tag ${providerBadgeClass(thread.providerInstanceId)}">${escapeHtml(tag)}</em></div>`
      + `</button>${actionBtn}</div>`;
  }

  function renderT3SettledRow(thread) {
    const project = state.projects.get(thread.projectId);
    const pName = project?.title || '其他项目';
    const when = relativeTimeZh(thread.updatedAt || thread.createdAt);
    return `<div class="settled-row-wrap${thread.id === state.activeThreadId ? ' is-active' : ''}" data-node-key="t3-settled:${escapeHtml(thread.id)}"><button type="button" class="settled-row-btn" data-t3-thread="${escapeHtml(thread.id)}" title="${escapeHtml(pName)} · ${escapeHtml(thread.title || '未命名对话')}"><span class="settled-row-badge">${projectBadgeHtml(pName)}</span><span class="settled-row-title">${escapeHtml(thread.title || '未命名对话')}</span><time class="settled-row-time">${escapeHtml(when)}</time></button><button type="button" class="settled-row-restore" data-t3-settle="${escapeHtml(thread.id)}" data-settle-value="false" aria-label="移回活跃">↩ 恢复</button></div>`;
  }

  function scheduleRenderSidebar() {
    if (typeof requestAnimationFrame !== 'function') { renderSidebar(); return; }
    if (state.sidebarRaf) return;
    state.sidebarRaf = requestAnimationFrame(() => {
      state.sidebarRaf = null;
      renderSidebar();
    });
  }

  function renderSidebar() {
    if (state.filterOpen) renderProjectPopover();
    else renderActiveFilterChip();
    const list = get('t3ThreadList');
    if (!list) return;
    const filtered = [...state.threads.values()].filter(matchesFilters);
    filtered.sort((a, b) => {
      const ap = a.pinnedAt ? 1 : 0, bp = b.pinnedAt ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return (Date.parse(b.updatedAt || b.createdAt || '') || 0) - (Date.parse(a.updatedAt || a.createdAt || '') || 0);
    });
    if (!filtered.length) {
      const msg = state.loadingBootstrap ? '正在加载 T3 对话列表…' : (state.available ? '没有符合条件的对话。' : '等待本机 T3 Code 启动…');
      syncHtml(list, `<div class="session-empty" data-node-key="t3-empty">${msg}</div>`);
      return;
    }
    const working = [], settled = [], active = [];
    for (const thread of filtered) {
      const isWorking = isRunningStatus(thread) && !thread.pendingRequest;
      const isSettled = !isWorking && Boolean(thread.settled || thread.settledAt || thread.settledOverride === 'settled');
      if (isWorking) working.push(thread);
      else if (isSettled) settled.push(thread);
      else active.push(thread);
    }
    const parts = [];
    // 1. Always show 工作中 first at top (matching T3)
    if (working.length) {
      parts.push(`<button type="button" class="feed-section-head" data-node-key="t3-sec-working" data-t3-toggle-section="working" aria-expanded="${!state.workingCollapsed}"><span>工作中</span><span class="feed-section-meta"><b>${working.length}</b><i aria-hidden="true">${state.workingCollapsed ? '›' : '⌄'}</i></span></button>`);
      if (!state.workingCollapsed) {
        for (const thread of working) parts.push(renderT3Card(thread, { working: true }));
      }
    }
    // 2. Active un-settled cards capped at configured default limit (default 10)
    const activeLimit = state.feedLimit === 'all' ? active.length : Math.min(Number(state.feedLimit) || 10, active.length);
    const activeVisible = active.slice(0, activeLimit);
    if (working.length && activeVisible.length) {
      parts.push(`<div class="feed-section-divider" data-node-key="t3-sec-active-divider" role="separator" aria-label="已完成与最近对话"><span>已完成 / 最近</span><b>${active.length}</b></div>`);
    }
    for (const thread of activeVisible) parts.push(renderT3Card(thread));
    if (active.length > activeVisible.length) {
      parts.push(`<button type="button" class="feed-more-btn" data-node-key="t3-more-active" data-t3-more="true">显示更多（剩 ${active.length - activeVisible.length} 条）</button>`);
    }
    // 3. Compact 1-line 已搞定 rows
    if (settled.length) {
      const autoExpand = Boolean(state.search.trim()) && !active.length && !working.length;
      const collapsed = autoExpand ? false : state.settledCollapsed;
      parts.push(`<button type="button" class="feed-section-head" data-node-key="t3-sec-settled" data-t3-toggle-section="settled" aria-expanded="${!collapsed}"><span>已搞定</span><span class="feed-section-meta"><b>${settled.length}</b><i aria-hidden="true">${collapsed ? '›' : '⌄'}</i></span></button>`);
      if (!collapsed) {
        const settledVisible = settled.slice(0, state.settledLimit);
        for (const thread of settledVisible) parts.push(renderT3SettledRow(thread));
        if (settled.length > settledVisible.length) {
          parts.push(`<button type="button" class="feed-more-btn" data-node-key="t3-more-settled" data-t3-settled-more="true">显示更多已搞定（剩 ${settled.length - settledVisible.length} 条）</button>`);
        }
      }
    }
    syncHtml(list, parts.join(''));
  }

  function renderHeader() {
    const thread = state.projection?.thread || state.threads.get(state.activeThreadId) || null;
    const badgeEl = get('t3ConvBadge'), projectEl = get('t3ConvProject'), titleEl = get('t3ConvTitle'), modelEl = get('t3ConvModel'), statusEl = get('t3ConvStatus');
    if (!thread) {
      const draftProj = state.draftNewProjectId ? state.projects.get(state.draftNewProjectId) : null;
      if (badgeEl) badgeEl.innerHTML = draftProj?.title ? projectBadgeHtml(draftProj.title, 'topbar-badge') : '';
      if (projectEl) projectEl.textContent = draftProj?.title || 'T3';
      if (titleEl) titleEl.textContent = draftProj ? '新对话' : '选择或新建对话';
      if (modelEl) modelEl.classList.add('hidden');
      if (statusEl) statusEl.classList.add('hidden');
      syncComposerControls(null);
      updateFullUiLinks();
      return;
    }
    const project = state.projects.get(thread.projectId);
    if (badgeEl) badgeEl.innerHTML = project?.title ? projectBadgeHtml(project.title, 'topbar-badge') : '';
    if (projectEl) projectEl.textContent = project?.title || 'T3';
    if (titleEl) titleEl.textContent = thread.title || '未命名对话';
    if (modelEl) {
      const tag = providerTinyTag(thread.providerInstanceId || thread.modelSelection?.instanceId);
      modelEl.textContent = tag;
      modelEl.className = `t3-topbar-model t3-mini-tag ${providerBadgeClass(thread.providerInstanceId)}`;
    }
    if (statusEl) {
      const status = thread.pendingRequest ? 'waiting' : isRunningStatus(thread) ? 'running' : (thread.status || 'idle');
      if (status === 'idle' || status === 'completed') {
        statusEl.classList.add('hidden');
      } else {
        statusEl.textContent = STATUS_LABELS[status] || status;
        statusEl.className = `status-pill t3-only ${status === 'waiting' ? 'waiting' : status === 'failed' || status === 'error' ? 'failed' : ''}`;
      }
    }
    syncComposerControls(thread);
    renderT3LimitBanner(thread);
    updateFullUiLinks();
  }

  function formatT3ResetTime(iso) {
    const ms = Date.parse(String(iso || ''));
    if (!Number.isFinite(ms)) return '等待获取重置时间…';
    const dt = new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));
    const diff = ms - Date.now();
    if (diff <= 0) return `${dt}（即将重置）`;
    const mins = Math.ceil(diff / 60_000);
    const left = mins < 60 ? `约 ${mins} 分钟后` : `约 ${Math.floor(mins / 60)} 小时${mins % 60 ? ` ${mins % 60} 分钟` : ''}后`;
    return `${dt}（${left}）`;
  }

  function renderT3LimitBanner(thread = state.projection?.thread || state.threads.get(state.activeThreadId)) {
    const el = get('t3LimitBanner');
    if (!el) return;
    const running = isRunningStatus(thread);
    const limit = state.projection?.thread?.id === thread?.id ? state.projection?.usageLimit : null;
    const rec = thread?.limitRecovery || null;
    const show = Boolean(thread && !running && (limit?.runId && limit?.resetAt || rec?.autoResume));
    if (!show) { el.classList.add('hidden'); return; }
    const runId = limit?.runId || rec?.runId || '';
    const resetAt = limit?.resetAt || rec?.resetAt || '';
    const armed = Boolean(rec?.autoResume && (!runId || rec.runId === runId) && (!resetAt || rec.resetAt === resetAt));
    const title = armed ? '已预约额度重置后自动继续' : '已达额度上限';
    el.className = `limit-recovery-banner${armed ? ' is-armed' : ''}`;
    el.dataset.runId = runId;
    el.dataset.resetAt = resetAt;
    el.innerHTML = `<div class="lr-main"><span class="lr-icon" aria-hidden="true">${armed ? '⏱' : '!'}</span><div class="lr-text"><strong>${escapeHtml(title)}</strong><small>重置时间：${escapeHtml(formatT3ResetTime(resetAt))}</small></div></div>`
      + `<div class="lr-actions">${runId && resetAt ? `<button type="button" class="lr-btn${armed ? '' : ' primary'}" data-t3-lr-toggle="${armed ? 'false' : 'true'}">${armed ? '取消自动继续' : '重置后自动继续'}</button>` : ''}<button type="button" class="lr-btn" data-t3-lr-continue="true">立即继续</button></div>`;
  }

  async function sendQuickContinueT3() {
    const input = get('t3PromptInput');
    if (!state.activeThreadId || !input) return;
    input.value = 'Continue where you left off.';
    autoResizeInput();
    updateSendButtonState();
    await sendMessage('auto');
  }

  function renderActivityItemHtml(item) {
    if (item.type === 'command') {
      const status = item.exitCode === 0 ? '成功' : item.exitCode != null ? `退出 ${item.exitCode}` : (item.status === 'running' ? '执行中' : '');
      return `<details class="process-item"><summary><span class="process-item-icon">$</span><span>${escapeHtml(item.command || item.title || '命令')}</span><small>${escapeHtml(status)}</small></summary>`
        + `${item.output ? `<pre>${escapeHtml(item.output)}</pre>` : ''}</details>`;
    }
    if (item.type === 'file_change') {
      return `<div class="file-entry"><b>改</b> ${escapeHtml(item.fileName || item.title || '文件')}</div>`;
    }
    if (item.type === 'tool') {
      return `<details class="process-item"><summary><span class="process-item-icon">⚙</span><span>${escapeHtml(item.title || item.toolName || '工具调用')}</span></summary>`
        + `${item.input ? `<pre>${escapeHtml(item.input)}</pre>` : ''}</details>`;
    }
    if (item.type === 'reasoning') {
      return `<details class="process-item"><summary><span class="process-item-icon">∴</span><span>思考过程</span></summary>`
        + `<div class="t3-reasoning-text" data-t3-item-id="${escapeHtml(item.id)}">${escapeHtml(item.text || '')}</div></details>`;
    }
    if (item.type === 'todo_list') {
      const allSteps = Array.isArray(item.steps) ? item.steps : [];
      const doneCount = allSteps.filter(s => s.status === 'completed').length;
      const steps = allSteps.map(step => `<li class="${escapeHtml(step.status || '')}">${escapeHtml(step.text || step.title || '')}</li>`).join('');
      return `<details class="t3-plan-inline"><summary><span aria-hidden="true">☑</span><span>计划</span><span class="t3-plan-inline-count">${doneCount}/${allSteps.length} 已完成</span></summary><ol>${steps}</ol></details>`;
    }
    if (item.type === 'checkpoint') {
      const files = (item.files || []).map(f => `<div class="file-entry"><b>${escapeHtml(f.kind || '变更')}</b> ${escapeHtml(f.path || '')}</div>`).join('');
      return files ? `<div class="t3-checkpoint">${files}</div>` : '';
    }
    return `<div class="process-note">${escapeHtml(item.title || '')} ${escapeHtml(item.text || '')}</div>`;
  }

  function scheduleRenderTimeline() {
    if (typeof requestAnimationFrame !== 'function') { renderTimeline(); return; }
    if (state.timelineRaf) return;
    state.timelineRaf = requestAnimationFrame(() => {
      state.timelineRaf = null;
      renderTimeline();
    });
  }

  function renderTimeline() {
    const container = get('t3Messages');
    if (!container) return;
    if (!state.activeThreadId && state.draftNewProjectId) {
      const timelineKey = `draft:${state.draftNewProjectId}:${currentModelSummary()}`;
      if (state.lastRenderedTimelineKey === timelineKey) return;
      state.lastRenderedTimelineKey = timelineKey;
      const proj = state.projects.get(state.draftNewProjectId);
      syncHtml(container, `<div class="t3-welcome" data-node-key="t3-welcome"><strong>在「${escapeHtml(proj?.title || '项目')}」开始新对话</strong><p class="muted">当前模型：${escapeHtml(currentModelSummary())} · 在下方输入首条消息即可创建。</p></div>`);
      t3Minimap.update();
      return;
    }
    if (state.loadingThreadId && state.loadingThreadId === state.activeThreadId && !state.projection) {
      const timelineKey = `loading:${state.loadingThreadId}`;
      if (state.lastRenderedTimelineKey === timelineKey) return;
      state.lastRenderedTimelineKey = timelineKey;
      syncHtml(container, '<div class="t3-welcome t3-loading" data-node-key="t3-loading"><strong>正在加载对话…</strong><p class="muted">正在同步 T3 历史记录</p></div>');
      t3Minimap.update();
      return;
    }
    if (!state.projection) {
      const timelineKey = 'empty:welcome';
      if (state.lastRenderedTimelineKey === timelineKey) return;
      state.lastRenderedTimelineKey = timelineKey;
      syncHtml(container, '<div class="t3-welcome" data-node-key="t3-welcome"><strong>选择或新建 T3 对话</strong><p class="muted">点击左侧任意项目旁的 ＋，直接在当前窗口开始聊天。</p></div>');
      t3Minimap.update();
      return;
    }
    const items = state.projection.items || [];
    const draftVal = !items.length ? String(state.drafts.get(state.activeThreadId) || get('t3PromptInput')?.value || '').trim() : '';
    const isHandoffDraft = !items.length && draftVal.startsWith('[来自 Codex 对话的单向交接]');
    const timelineKey = `${state.activeThreadId || ''}|${clientProjectionSig(state.projection)}${!items.length ? `|handoff:${isHandoffDraft ? 1 : 0}` : ''}`;
    if (state.lastRenderedTimelineKey === timelineKey) return;
    state.lastRenderedTimelineKey = timelineKey;

    const prevScrollBottom = container.scrollHeight - container.scrollTop - container.clientHeight;
    const shouldStick = state.stickToBottom || prevScrollBottom < 90;
    if (!items.length) {
      const emptyHtml = isHandoffDraft
        ? '<div class="t3-welcome" data-node-key="t3-welcome"><strong>已将 Codex 对话移入 T3（待发送）</strong><p class="muted">上下文已填入下方输入框，你可以先修改内容、调整模型或规划模式，确认后再点击发送。</p></div>'
        : '<div class="t3-welcome" data-node-key="t3-welcome"><strong>空对话</strong><p class="muted">在下方输入消息开始协作。</p></div>';
      syncHtml(container, emptyHtml);
      t3Minimap.update();
      return;
    }

    const t3Thread = state.projection.thread;
    const turns = groupT3ItemsIntoTurns(items, state.projection.runs || [], t3Thread);
    const blocks = turns.map(turn => {
      const parts = [];
      if (turn.user) {
        const u = turn.user;
        const atts = (u.attachments || []).filter(a => String(a.mimeType || '').startsWith('image/') || a.type === 'image')
          .map(a => `<img loading="lazy" class="t3-user-img" src="/api/t3/threads/${encodeURIComponent(state.activeThreadId)}/attachments/${encodeURIComponent(a.id)}" alt="${escapeHtml(a.name || '附图')}" />`).join('');
        parts.push(`<div class="message you t3-user-msg"><div class="message-body">`
          + `<div class="bubble">${renderSentCitationsHtml(u.text || '', s => escapeHtml(s))}${atts ? `<div class="t3-user-images">${atts}</div>` : ''}</div>`
          + `<div class="t3-msg-actions"><button type="button" class="t3-quiet-action" data-copy-id="${escapeHtml(u.id)}" aria-label="复制" title="复制">${COPY_ICON_SVG}</button></div>`
          + `</div></div>`);
      }

      if (turn.workRows.length) {
        const workKey = `${state.activeThreadId || 't3'}:work:${turn.id}`;
        const defaultOpen = turn.running || (turn.isLastTurn && turn.hasInterleavedCommentary);
        const isOpen = state.openWorkKeys.has(workKey) ? true : state.closedWorkKeys.has(workKey) ? false : defaultOpen;
        const rowsHtml = turn.workRows.map(row => {
          if (row.type === 'work_group') {
            const gKey = `${state.activeThreadId || 't3'}:grp:${row.key}`;
            const gOpen = state.openGroupKeys.has(gKey);
            const inner = row.items.map(renderActivityItemHtml).filter(Boolean).join('');
            if (!inner) return '';
            return `<details class="process-group t3-work-group" data-t3-group-key="${escapeHtml(gKey)}"${gOpen ? ' open' : ''}>`
              + `<summary><span class="process-icon" aria-hidden="true">${HAMMER_ICON_SVG}</span><span>${escapeHtml(row.summary)}</span></summary>`
              + `<div class="process-group-body">${inner}</div></details>`;
          }
          if (row.type === 'assistant_note') {
            const note = row.item;
            return `<div class="t3-interleaved-note markdown" data-t3-msg-id="${escapeHtml(note.id)}" data-t3-bubble="${escapeHtml(note.id)}">${renderT3Markdown(note.text, state.activeThreadId)}</div>`;
          }
          if (row.type === 'todo_list') {
            return renderActivityItemHtml(row.item);
          }
          return '';
        }).filter(Boolean).join('');
        if (rowsHtml) {
          parts.push(`<details class="t3-work-toggle" data-t3-work-key="${escapeHtml(workKey)}"${isOpen ? ' open' : ''}>`
            + `<summary><span class="t3-work-label">${escapeHtml(turn.workHeaderLabel)}</span><span class="t3-work-chevron" aria-hidden="true">${CHEVRON_DOWN_SVG}</span></summary>`
            + `<div class="t3-work-body">${rowsHtml}</div></details>`);
        }
      }

      if (turn.finalAssistant) {
        const item = turn.finalAssistant;
        const streamingBadge = item.streaming ? '<span class="t3-streaming-dot" aria-label="生成中"></span>' : '';
        parts.push(`<div class="message assistant t3-asst-msg" data-t3-msg-id="${escapeHtml(item.id)}" data-t3-message-id="${escapeHtml(item.messageId || '')}">`
          + `<div class="message-body"><div class="bubble markdown" data-t3-bubble="${escapeHtml(item.id)}">${renderT3Markdown(item.text, state.activeThreadId)}</div>`
          + `<div class="t3-msg-actions">${streamingBadge}<button type="button" class="t3-quiet-action" data-copy-id="${escapeHtml(item.id)}" aria-label="复制" title="复制">${COPY_ICON_SVG}</button></div>`
          + `</div></div>`);
      }

      return `<section class="turn t3-turn" data-node-key="t3-turn:${escapeHtml(turn.id)}" data-t3-turn-id="${escapeHtml(turn.id)}">${parts.join('')}</section>`;
    });

    const t3CanContinue = t3Thread && !isRunningStatus(t3Thread) && ['failed', 'error', 'stopped', 'interrupted'].includes(t3Thread.status);
    if (t3Thread?.lastError) {
      blocks.push(`<div class="turn-alert t3-thread-error" data-node-key="t3-alert" role="alert"><strong>执行中断或出错</strong><span>${escapeHtml(t3Thread.lastError)}</span>${t3CanContinue ? '<div class="turn-alert-actions"><button type="button" class="turn-continue-btn" data-t3-continue-turn="true">继续</button></div>' : ''}</div>`);
    } else if (t3CanContinue) {
      blocks.push(`<div class="turn-alert t3-thread-error" data-node-key="t3-alert" role="status"><strong>${escapeHtml(t3Thread.status === 'stopped' || t3Thread.status === 'interrupted' ? '已停止' : '执行失败')}</strong><span>可以点击继续从上次中断处恢复。</span><div class="turn-alert-actions"><button type="button" class="turn-continue-btn" data-t3-continue-turn="true">继续</button></div></div>`);
    }
    syncHtml(container, blocks.join(''));
    t3Minimap.update();
    if (shouldStick) {
      container.scrollTop = container.scrollHeight;
      const jump = get('t3JumpLatestBtn');
      if (jump) jump.hidden = true;
    } else {
      const jump = get('t3JumpLatestBtn');
      if (jump) jump.hidden = false;
    }
  }

  function getQuestionDraft(reqId) {
    let draft = state.questionDrafts.get(reqId);
    if (!draft) {
      draft = { activeIdx: 0, selections: {}, texts: {}, attachments: {} };
      state.questionDrafts.set(reqId, draft);
    }
    return draft;
  }

  function renderRequests() {
    const slot = get('t3RequestsSlot');
    if (!slot) return;
    const reqs = state.projection?.pendingRequests || [];
    if (!reqs.length) { slot.replaceChildren(); return; }
    slot.replaceChildren(...reqs.map(req => {
      const card = document.createElement('div');
      card.dataset.requestId = req.id;
      const label = REQUEST_KIND_LABELS[req.kind] || '需要确认';
      if (req.kind === 'user_input') {
        card.className = 't3-question-deck';
        const questions = Array.isArray(req.questions) && req.questions.length
          ? req.questions
          : [{ id: 'answer', question: req.title || '请输入回答', options: [], multiSelect: false }];
        const draft = getQuestionDraft(req.id);
        const activeIdx = Math.max(0, Math.min(questions.length - 1, draft.activeIdx || 0));
        draft.activeIdx = activeIdx;
        const q = questions[activeIdx];
        const qId = String(q.id || String(activeIdx));
        const selected = Array.isArray(draft.selections[qId]) ? draft.selections[qId] : [];
        const freeText = String(draft.texts[qId] || '');
        const atts = Array.isArray(draft.attachments[qId]) ? draft.attachments[qId] : [];
        const tabsHtml = questions.length > 1
          ? `<div class="t3-q-tabs" role="tablist">${questions.map((it, idx) => {
              const itId = String(it.id || String(idx));
              const hasAns = Boolean((draft.texts[itId] || '').trim() || draft.selections[itId]?.length || draft.attachments[itId]?.length);
              return `<button type="button" class="t3-q-tab${idx === activeIdx ? ' active' : ''}${hasAns ? ' answered' : ''}" data-q-tab="${idx}">${idx + 1}</button>`;
            }).join('')}</div>`
          : '';
        const optionsHtml = Array.isArray(q.options) && q.options.length
          ? `<div class="t3-q-options">${q.options.map((opt, idx) => {
              const isSel = selected.includes(opt.label);
              return `<button type="button" class="t3-q-option${isSel ? ' selected' : ''}" data-q-opt-id="${escapeHtml(qId)}" data-q-opt-val="${escapeHtml(opt.label)}" data-q-multi="${q.multiSelect ? 'true' : 'false'}" aria-pressed="${isSel}"><span class="q-opt-num">${idx + 1}</span><span class="q-opt-body"><span>${escapeHtml(opt.label)}</span>${opt.description ? `<small>${escapeHtml(opt.description)}</small>` : ''}</span></button>`;
            }).join('')}</div>`
          : '';
        const attTray = atts.length
          ? `<div class="q-att-tray">${atts.map((a, idx) => `<div class="q-att-chip"><img src="${escapeHtml(a.dataUrl)}" alt="${escapeHtml(a.name)}" /><span>${escapeHtml(a.name)}</span><button type="button" data-q-remove-att="${idx}" data-q-id="${escapeHtml(qId)}" aria-label="移除图片">×</button></div>`).join('')}</div>`
          : '';
        const placeholder = q.options?.length
          ? '输入自己的回答或补充说明，支持 Ctrl+V 粘贴图片…'
          : '输入你的回答，支持 Ctrl+V 粘贴图片…';
        card.innerHTML = `<div class="t3-q-head"><span class="t3-q-kicker">${escapeHtml(q.header || label)}${questions.length > 1 ? ` · ${activeIdx + 1}/${questions.length}` : ''}</span>${tabsHtml}</div>`
          + `<p class="t3-q-prompt">${escapeHtml(q.question || q.text || req.title || '请回答')}</p>`
          + optionsHtml
          + `<div class="q-free-box">${attTray}<textarea data-q-id="${escapeHtml(qId)}" rows="2" placeholder="${placeholder}">${escapeHtml(freeText)}</textarea></div>`
          + `<div class="t3-q-foot">`
          + `<button type="button" class="q-attach-btn" data-q-attach="${escapeHtml(qId)}">📎 添加图片</button><input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden data-q-file="${escapeHtml(qId)}" />`
          + `<div class="t3-q-actions">`
          + `${activeIdx > 0 ? `<button type="button" class="btn" data-q-nav="${activeIdx - 1}">上一步</button>` : ''}`
          + `<button type="button" class="btn" data-req-action="cancel">取消</button>`
          + `${activeIdx < questions.length - 1 ? `<button type="button" class="btn t3-q-submit" data-q-nav="${activeIdx + 1}">下一步</button>` : `<button type="button" class="btn t3-q-submit" data-req-action="answer">提交回答</button>`}`
          + `</div></div>`;
      } else {
        card.className = 'approval t3-request-card';
        card.innerHTML = `<strong>${escapeHtml(label)}</strong>${req.title ? `<p>${escapeHtml(req.title)}</p>` : ''}`
          + `${req.detail ? `<code>${escapeHtml(req.detail)}</code>` : ''}`
          + `<input type="text" class="t3-req-feedback" placeholder="可选：拒绝或补充说明…" />`
          + `<div class="action-row">`
          + `<button type="button" class="btn primary" data-req-action="accept">允许一次</button>`
          + `<button type="button" class="btn" data-req-action="acceptForSession">本次会话允许</button>`
          + `<button type="button" class="btn danger" data-req-action="decline">拒绝</button>`
          + `</div>`;
      }
      return card;
    }));
  }

  function renderAttachmentTray() {
    const tray = get('t3AttachmentTray');
    if (!tray) return;
    tray.replaceChildren(...state.attachments.map((att, idx) => {
      const chip = document.createElement('div');
      chip.className = 't3-att-chip';
      chip.innerHTML = `<img src="${escapeHtml(att.dataUrl)}" alt="${escapeHtml(att.name)}" /><span>${escapeHtml(att.name)}</span>`
        + `<button type="button" data-remove-att="${idx}" aria-label="移除图片">×</button>`;
      return chip;
    }));
    updateSendButtonState();
  }

  function scheduleDeltaFlush() {
    if (state.deltaRaf) return;
    state.deltaRaf = requestAnimationFrame(() => {
      state.deltaRaf = null;
      const container = get('t3Messages');
      if (!container || !state.projection) return;
      const nearBottom = container.scrollHeight - container.scrollTop - container.clientHeight < 100;
      for (const id of state.dirtyDeltaIds) {
        const item = (state.projection.items || []).find(it => it.id === id || it.messageId === id);
        if (!item) continue;
        const bubble = container.querySelector(`[data-t3-bubble="${CSS.escape(item.id)}"]`);
        if (bubble) bubble.innerHTML = renderT3Markdown(item.text, state.activeThreadId);
        const reasoning = container.querySelector(`[data-t3-item-id="${CSS.escape(item.id)}"]`);
        if (reasoning) reasoning.textContent = item.text;
      }
      state.dirtyDeltaIds.clear();
      if (nearBottom) container.scrollTop = container.scrollHeight;
    });
  }

  function applyDelta(delta) {
    if (!state.projection || delta.threadId !== state.activeThreadId) return;
    const items = state.projection.items || (state.projection.items = []);
    let target = items.find(it =>
      it.id === delta.id
      || (delta.mirrorItemId && it.id === delta.mirrorItemId)
      || (delta.target === 'message' && it.messageId === delta.id)
    );
    if (!target && delta.target === 'message') {
      target = {
        id: delta.mirrorItemId || delta.id,
        messageId: delta.id,
        type: 'assistant_message',
        text: '',
        streaming: !delta.done,
        status: delta.done ? 'completed' : 'running'
      };
      items.push(target);
      renderTimeline();
    }
    if (!target) return;
    const base = target.text || '';
    target.text = delta.offset <= base.length ? base.slice(0, delta.offset) + delta.chunk : base + delta.chunk;
    target.streaming = !delta.done;
    state.lastRenderedTimelineKey = null;
    state.dirtyDeltaIds.add(target.id);
    scheduleDeltaFlush();
  }

  function connectEvents() {
    if (!state.active) return;
    if (state.eventSource && state.eventThreadId === state.activeThreadId) return;
    disconnectEvents();
    const params = new URLSearchParams();
    if (state.activeThreadId) params.set('threadId', state.activeThreadId);
    if (state.bootstrapped && (state.threads.size > 0 || state.projects.size > 0)) {
      params.set('skipShell', '1');
    } else if (state.shellSnapshotSequence != null) {
      params.set('shellSeq', String(state.shellSnapshotSequence));
    }
    if (state.activeThreadId && state.projection?.thread?.id === state.activeThreadId) {
      params.set('skipProjection', '1');
      const sig = clientProjectionSig(state.projection);
      if (sig) params.set('projSig', sig);
    }
    const qs = params.toString() ? `?${params.toString()}` : '';
    const es = new EventSource(`/api/t3/events${qs}`);
    let hadDisconnect = false;
    state.eventSource = es;
    state.eventThreadId = state.activeThreadId;
    es.addEventListener('error', () => {
      hadDisconnect = true;
    });
    es.addEventListener('t3_status', event => {
      try {
        const data = JSON.parse(event.data);
        const wasUnavailable = !state.available;
        state.available = Boolean(data.available);
        state.reason = data.reason || '';
        updateStatusUi();
        if (state.available && (hadDisconnect || wasUnavailable) && state.bootstrapped) {
          hadDisconnect = false;
          void loadBootstrap({ preserveDraftNew: Boolean(state.draftNewProjectId), force: true, syncOnly: true });
          const tid = state.activeThreadId;
          if (tid) {
            const prevSig = clientProjectionSig(state.projection);
            void api(`/api/t3/threads/${encodeURIComponent(tid)}`)
              .then(proj => {
                setCachedProjection(tid, proj);
                if (state.activeThreadId !== tid) return;
                if (proj.fullUiUrl) state.fullUiUrl = proj.fullUiUrl;
                if (clientProjectionSig(proj) !== prevSig) {
                  state.projection = proj;
                  renderHeader();
                  scheduleRenderTimeline();
                  renderRequests();
                }
              })
              .catch(() => { /* ignore reconnect revalidation error */ });
          }
        }
      } catch {}
    });
    es.addEventListener('t3_shell', event => {
      try {
        const data = JSON.parse(event.data);
        if (data.snapshotSequence != null) state.shellSnapshotSequence = data.snapshotSequence;
        state.projects = new Map((data.projects || []).map(p => [p.id, p]));
        state.threads = new Map((data.threads || []).map(t => [t.id, t]));
        state.available = true;
        updateStatusUi();
        scheduleRenderSidebar();
        renderHeader();
      } catch {}
    });
    es.addEventListener('t3_thread_updated', event => {
      try {
        const summary = JSON.parse(event.data);
        state.threads.set(summary.id, summary);
        updateStatusUi();
        scheduleRenderSidebar();
        if (summary.id === state.activeThreadId) renderHeader();
      } catch {}
    });
    es.addEventListener('t3_thread_removed', event => {
      try {
        const { threadId } = JSON.parse(event.data);
        state.threads.delete(threadId);
        projectionCache.delete(threadId);
        updateStatusUi();
        scheduleRenderSidebar();
      } catch {}
    });
    es.addEventListener('t3_sidechat_updated', event => {
      try {
        const summary = JSON.parse(event.data);
        const pid = summary?.lineage?.parentThreadId;
        if (pid) relationsCache.delete(pid);
        onSideChatEvent?.('updated', summary);
        if (pid && pid === state.activeThreadId) void loadRelations(pid, { force: true });
      } catch {}
    });
    es.addEventListener('t3_sidechat_removed', event => {
      try {
        const { threadId } = JSON.parse(event.data);
        relationsCache.delete(state.activeThreadId);
        onSideChatEvent?.('removed', threadId);
        if (state.activeThreadId) void loadRelations(state.activeThreadId, { force: true });
      } catch {}
    });
    es.addEventListener('t3_project_updated', event => {
      try {
        const project = JSON.parse(event.data);
        state.projects.set(project.id, project);
        scheduleRenderSidebar();
      } catch {}
    });
    es.addEventListener('t3_project_removed', event => {
      try {
        const { projectId } = JSON.parse(event.data);
        state.projects.delete(projectId);
        scheduleRenderSidebar();
      } catch {}
    });
    es.addEventListener('t3_projection', event => {
      try {
        const projection = JSON.parse(event.data);
        if (projection?.thread?.id !== state.activeThreadId) return;
        const nextSig = clientProjectionSig(projection);
        const prevSig = clientProjectionSig(state.projection);
        setCachedProjection(projection.thread.id, projection);
        state.loadingThreadId = null;
        if (prevSig && nextSig && prevSig === nextSig && state.projection?.thread?.id === projection.thread.id) {
          state.threads.set(projection.thread.id, projection.thread);
          return;
        }
        state.projection = projection;
        state.threads.set(projection.thread.id, projection.thread);
        updateStatusUi();
        renderHeader();
        scheduleRenderTimeline();
        renderRequests();
      } catch {}
    });
    es.addEventListener('t3_delta', event => {
      try { applyDelta(JSON.parse(event.data)); } catch {}
    });
    es.addEventListener('access_revoked', () => disconnectEvents());
  }

  function disconnectEvents() {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
      state.eventThreadId = null;
    }
  }

  function cancelRelationsTimer() {
    if (state.relationsTimer) {
      clearTimeout(state.relationsTimer);
      state.relationsTimer = null;
    }
  }

  function scheduleLoadRelations(threadId) {
    cancelRelationsTimer();
    if (!state.active || !threadId) return;
    if (relationsCache.has(threadId)) {
      renderInspectorPanel();
      return;
    }
    state.relationsTimer = setTimeout(() => {
      state.relationsTimer = null;
      if (state.active && state.activeThreadId === threadId) {
        void loadRelations(threadId);
      }
    }, 350);
  }

  function startNewThread(projectId = null) {
    const promptEl = get('t3PromptInput');
    if (promptEl) state.drafts.set(draftKey(), promptEl.value);
    cancelRelationsTimer();
    const fallbackProject = state.projectFilter
      || state.projection?.thread?.projectId
      || state.draftNewProjectId
      || [...state.projects.keys()][0]
      || null;
    const chosen = projectId && state.projects.has(projectId) ? projectId : fallbackProject;
    state.activeThreadId = null;
    state.loadingThreadId = null;
    state.draftNewProjectId = chosen;
    state.pendingSettingsThreadId = null;
    state.pendingSettingsUntil = 0;
    state.projection = null;
    state.attachments = [];
    saveActiveThread();
    closePopovers();
    renderAttachmentTray();
    if (promptEl) {
      promptEl.value = state.drafts.get(draftKey()) || '';
      autoResizeInput();
    }
    const errEl = get('t3ComposerError');
    if (errEl) errEl.textContent = '';
    renderSidebar();
    renderHeader();
    renderTimeline();
    renderRequests();
    closeMobileNavigation();
    connectEvents();
    promptEl?.focus();
  }

  async function openT3Subagent(sub) {
    const childId = sub.childThreadId || sub.id;
    const t3Url = childId ? `${state.fullUiUrl.replace(/\/$/, '')}/?thread=${encodeURIComponent(childId)}` : null;
    inspector.openSubagentModal?.({ title: sub.title || '子代理详情', meta: '正在读取…', items: [], t3Url });
    if (!childId) {
      inspector.openSubagentModal?.({ title: sub.title || '子代理详情', meta: sub.model || '子代理', items: [], t3Url });
      return;
    }
    try {
      const proj = await api(`/api/t3/threads/${encodeURIComponent(childId)}`);
      const meta = [sub.model || proj.thread?.modelSelection?.model, STATUS_LABELS[sub.status] || sub.status || ''].filter(Boolean).join(' · ') || 'T3 子代理';
      inspector.openSubagentModal?.({
        title: sub.title || proj.thread?.title || '子代理详情',
        meta,
        items: proj.items || [],
        formatText: text => renderT3Markdown(text, childId),
        t3Url
      });
    } catch (error) {
      inspector.openSubagentModal?.({
        title: sub.title || '子代理详情',
        meta: '读取失败',
        items: [{ type: 'assistant_message', text: error.message || '无法读取子代理记录' }],
        t3Url
      });
    }
  }

  function renderInspectorPanel() {
    if (!state.active) return;
    const thread = state.projection?.thread || state.threads.get(state.activeThreadId) || null;
    const rel = thread ? relationsCache.get(thread.id) : null;
    const subagents = rel?.subagents || [];
    const sideChats = rel?.sideChats || [];
    inspector.updateBadge?.(subagents.length + sideChats.length);

    const project = thread ? state.projects.get(thread.projectId) : null;
    const wsRoot = rel?.workspaceRoot || project?.workspaceRoot || '';
    if (get('contextDevice')) get('contextDevice').textContent = rel?.hostName || '本机 T3';
    const cwdEl = get('contextCwd');
    if (cwdEl) {
      cwdEl.textContent = wsRoot ? '本地工作副本' : (project?.title || '—');
      if (cwdEl.parentElement) cwdEl.parentElement.title = wsRoot || '工作目录';
    }
    if (get('inspectorModelRow')) get('inspectorModelRow').hidden = false;
    if (get('contextModel')) get('contextModel').textContent = thread?.modelSelection?.model || providerShortLabel(thread?.providerInstanceId, state.catalog) || '—';
    if (get('inspectorBranch')) get('inspectorBranch').textContent = rel?.branch || thread?.branch || '—';
    const changedFiles = rel?.changedFiles || [];
    const totalFiles = Number(rel?.totalFiles ?? changedFiles.length) || changedFiles.length;
    const insertions = Number(rel?.insertions) || 0;
    const deletions = Number(rel?.deletions) || 0;
    const numFmt = new Intl.NumberFormat('en-US');
    const chBadge = get('inspectorChangesBadge');
    if (chBadge) { chBadge.hidden = true; chBadge.textContent = ''; }
    if (get('inspectorChangesCount')) {
      get('inspectorChangesCount').textContent = totalFiles ? '未提交的更改' : (rel?.gitLoaded ? '无改动' : '');
    }
    const diffStatsEl = get('inspectorDiffStats');
    if (diffStatsEl) {
      diffStatsEl.innerHTML = (insertions || deletions)
        ? `<span class="diff-add">+${numFmt.format(insertions)}</span><span class="diff-del">-${numFmt.format(deletions)}</span>`
        : '';
    }
    updateInspectorDiffPopover(rel?.breakdown || null, insertions, deletions);
    const openT3Diff = (filePath = null) => {
      if (!thread) return;
      void openDiffModal({
        title: `${project?.title || 'T3'} · 更改`,
        files: changedFiles,
        initialPath: filePath,
        fetchDiff: p => api(`/api/t3/threads/${encodeURIComponent(thread.id)}/git-diff${p ? `?path=${encodeURIComponent(p)}` : ''}`)
      });
    };
    const fileListEl = get('fileList');
    if (fileListEl) {
      if (!changedFiles.length) {
        fileListEl.innerHTML = '<div class="muted">工作区无未提交改动</div>';
      } else {
        fileListEl.innerHTML = changedFiles.map(f => {
          const st = String(f.status || 'M');
          const stCls = st === '??' || st === 'A' ? ' is-new' : st === 'D' ? ' is-del' : '';
          const add = Number(f.additions) || 0;
          const del = Number(f.deletions) || 0;
          const statsHtml = (add || del) ? `<span class="file-entry-stats">${add ? `<span class="diff-add">+${numFmt.format(add)}</span>` : ''}${del ? `<span class="diff-del">-${numFmt.format(del)}</span>` : ''}</span>` : '';
          return `<button type="button" class="file-entry-btn" data-t3-diff-file="${escapeHtml(f.path)}"><span class="file-entry-status${stCls}">${escapeHtml(st)}</span><span class="file-entry-path"><bdi>${escapeHtml(f.path)}</bdi></span>${statsHtml}</button>`;
        }).join('');
        fileListEl.querySelectorAll('[data-t3-diff-file]').forEach(btn => {
          btn.onclick = () => openT3Diff(btn.dataset.t3DiffFile);
        });
      }
    }
    const diffBtn = get('diffBtn');
    if (diffBtn) {
      diffBtn.disabled = !thread || changedFiles.length === 0;
      diffBtn.onclick = () => openT3Diff(null);
    }
    if (get('inspectorPlanDetails')) get('inspectorPlanDetails').hidden = true;

    const parentRow = get('inspectorParentRow');
    if (parentRow) {
      parentRow.hidden = !rel?.parentThread;
      if (rel?.parentThread) {
        if (get('inspectorParentTitle')) get('inspectorParentTitle').textContent = rel.parentThread.title || '返回主对话';
        parentRow.onclick = () => {
          inspector.closeInspector?.();
          void selectThread(rel.parentThread.id);
        };
      }
    }

    if (get('inspectorSubagentsCount')) get('inspectorSubagentsCount').textContent = String(subagents.length);
    const subList = get('inspectorSubagentsList');
    if (subList) {
      if (!subagents.length) {
        subList.innerHTML = '<div class="muted rel-empty">暂无子代理记录</div>';
      } else {
        subList.innerHTML = subagents.map((sub, idx) => {
          const running = sub.status === 'running' || sub.status === 'inProgress';
          const statusText = running ? '运行中' : (STATUS_LABELS[sub.status] || '完成');
          return `<button type="button" class="rel-subagent-row" data-t3-subagent-idx="${idx}"><span class="rel-row-main"><i class="t3-dot ${running ? 'running' : 'idle'}"></i><span class="rel-row-text"><span class="rel-row-title">${escapeHtml(sub.title || '子代理')}</span><small class="rel-row-sub">${escapeHtml(sub.model || providerTinyTag(sub.providerInstanceId) || '子代理')}</small></span></span><span class="rel-status${running ? ' running' : ''}">${escapeHtml(statusText)}</span></button>`;
        }).join('');
        subList.querySelectorAll('[data-t3-subagent-idx]').forEach(btn => {
          btn.onclick = () => {
            const sub = subagents[Number(btn.dataset.t3SubagentIdx)];
            if (sub) void openT3Subagent(sub);
          };
        });
      }
    }

    const newSideBtn = get('inspectorNewSidechatBtn');
    if (newSideBtn) {
      newSideBtn.hidden = !thread;
      newSideBtn.onclick = () => {
        if (!thread) return;
        inspector.closeInspector?.();
        onOpenSideChat?.({ createNew: true, threadId: thread.id, threadTitle: thread.title || '主对话', sideChats });
      };
    }

    if (get('inspectorSidechatsSection')) get('inspectorSidechatsSection').hidden = false;
    const sideList = get('inspectorSidechatsList');
    if (sideList) {
      if (!sideChats.length) {
        sideList.innerHTML = '<div class="muted rel-empty">暂无侧聊</div>';
      } else {
        sideList.innerHTML = sideChats.map(chat => {
          const running = chat.status === 'running';
          return `<button type="button" class="rel-sidechat-row" data-t3-sidechat="${escapeHtml(chat.id)}"><span class="rel-row-main"><span class="inspector-icon" aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2Z"/></svg></span><span class="rel-row-text"><span class="rel-row-title">${escapeHtml(chat.title || 'Side chat')}</span></span></span><span class="rel-status${running ? ' running' : ''}">${running ? '运行中' : '完成'}</span></button>`;
        }).join('');
        sideList.querySelectorAll('[data-t3-sidechat]').forEach(btn => {
          btn.onclick = () => {
            inspector.closeInspector?.();
            onOpenSideChat?.({ sideChatId: btn.dataset.t3Sidechat, threadId: thread?.id, threadTitle: thread?.title || '主对话', sideChats });
          };
        });
      }
    }
  }

  async function loadRelations(threadId = state.activeThreadId, { force = false, includeGit = false } = {}) {
    if (!state.active) return;
    if (!threadId) {
      inspector.updateBadge?.(0);
      renderInspectorPanel();
      return;
    }
    const cached = relationsCache.get(threadId);
    if (!force && cached && (!includeGit || cached.gitLoaded)) {
      renderInspectorPanel();
      return;
    }
    const loadKey = `${threadId}:${includeGit ? 'git' : 'meta'}`;
    if (relationsLoads.has(loadKey)) return;
    relationsLoads.add(loadKey);
    renderInspectorPanel();
    try {
      const data = await api(`/api/t3/threads/${encodeURIComponent(threadId)}/relations${includeGit ? '?git=1' : '?git=0'}`);
      relationsCache.set(threadId, { ...data, gitLoaded: includeGit || Boolean(data?.gitLoaded) });
      if (state.active && state.activeThreadId === threadId) {
        renderInspectorPanel();
        onActiveThreadChange?.();
      }
    } catch { /* keep previous UI */ }
    finally { relationsLoads.delete(loadKey); }
  }

  async function selectThread(threadId, { closeDrawer = false, draftText = undefined, focusComposer = false } = {}) {
    const promptEl = get('t3PromptInput');
    if (promptEl && state.activeThreadId !== threadId) state.drafts.set(draftKey(), promptEl.value);
    cancelRelationsTimer();
    state.activeThreadId = threadId;
    state.draftNewProjectId = null;
    if (threadId && typeof draftText === 'string' && draftText.length > 0) {
      state.drafts.set(threadId, draftText);
    }
    state.pendingSettingsThreadId = null;
    state.pendingSettingsUntil = 0;
    saveActiveThread();
    state.stickToBottom = true;
    closePopovers();
    if (promptEl) {
      promptEl.value = state.drafts.get(draftKey()) || '';
      autoResizeInput();
      updateSendButtonState();
      if (focusComposer) {
        promptEl.focus();
        promptEl.scrollTop = promptEl.scrollHeight;
        promptEl.setSelectionRange?.(promptEl.value.length, promptEl.value.length);
      }
    }
    const errEl = get('t3ComposerError');
    if (errEl) errEl.textContent = '';
    if (closeDrawer) closeMobileNavigation();
    if (!threadId) {
      state.loadingThreadId = null;
      state.projection = null;
      renderSidebar();
      renderHeader();
      renderT3CitationTray();
      onActiveThreadChange?.();
      renderTimeline();
      renderRequests();
      connectEvents();
      return;
    }

    const cached = getCachedProjection(threadId);
    if (cached) {
      state.loadingThreadId = null;
      state.projection = cached;
      renderSidebar();
      renderHeader();
      renderT3CitationTray();
      onActiveThreadChange?.();
      renderTimeline();
      renderRequests();
      connectEvents();
      scheduleLoadRelations(threadId);
      const cachedSig = clientProjectionSig(cached);
      void api(`/api/t3/threads/${encodeURIComponent(threadId)}`)
        .then(data => {
          setCachedProjection(threadId, data);
          if (state.activeThreadId !== threadId) return;
          if (data.fullUiUrl) state.fullUiUrl = data.fullUiUrl;
          if (clientProjectionSig(data) !== cachedSig) {
            state.projection = data;
            renderHeader();
            scheduleRenderTimeline();
            renderRequests();
          }
        })
        .catch(() => { /* keep warm cache */ });
      return;
    }

    state.projection = null;
    state.loadingThreadId = threadId;
    renderSidebar();
    renderHeader();
    renderT3CitationTray();
    onActiveThreadChange?.();
    renderTimeline();
    renderRequests();
    try {
      const data = await api(`/api/t3/threads/${encodeURIComponent(threadId)}`);
      setCachedProjection(threadId, data);
      if (state.activeThreadId !== threadId) return;
      state.loadingThreadId = null;
      state.projection = data;
      if (data.fullUiUrl) state.fullUiUrl = data.fullUiUrl;
      renderHeader();
      renderTimeline();
      renderRequests();
      scheduleLoadRelations(threadId);
    } catch (error) {
      if (state.activeThreadId === threadId) {
        state.loadingThreadId = null;
        renderTimeline();
      }
      if (errEl) errEl.textContent = error.message || '加载 T3 对话失败';
    }
    connectEvents();
  }

  async function loadBootstrap({ preserveDraftNew = false, force = false, syncOnly = false, targetThreadId = null, draftText = undefined, focusComposer = false } = {}) {
    const seq = ++state.bootstrapSeq;
    state.loadingBootstrap = true;
    try {
      const data = await api(`/api/t3/bootstrap${force ? '?force=1' : ''}`);
      if (seq !== state.bootstrapSeq) return;
      state.loadingBootstrap = false;
      state.bootstrapped = true;
      state.available = Boolean(data.available);
      state.reason = data.reason || '';
      if (data.fullUiUrl) state.fullUiUrl = data.fullUiUrl;
      if (data.snapshotSequence != null) state.shellSnapshotSequence = data.snapshotSequence;
      state.catalog = data.catalog || state.catalog;
      state.projects = new Map((data.projects || []).map(p => [p.id, p]));
      state.threads = new Map((data.threads || []).map(t => [t.id, t]));
      ensureValidComposerSelection();
      updateStatusUi();
      renderProviderFilters();
      if (syncOnly) {
        scheduleRenderSidebar();
        renderHeader();
        return;
      }
      renderSidebar();
      if (preserveDraftNew && state.draftNewProjectId) {
        renderHeader();
        renderTimeline();
        connectEvents();
        return;
      }
      if (targetThreadId && state.available) {
        await selectThread(targetThreadId, { draftText, focusComposer });
        return;
      }
      if (!state.activeThreadId || !state.threads.has(state.activeThreadId)) {
        const latest = [...state.threads.values()][0];
        state.activeThreadId = latest?.id || null;
      }
      if (state.activeThreadId && state.available) await selectThread(state.activeThreadId);
      else { renderHeader(); renderTimeline(); connectEvents(); }
    } catch (error) {
      if (seq !== state.bootstrapSeq) return;
      state.loadingBootstrap = false;
      state.available = false;
      state.reason = error.message || '加载 T3 失败';
      updateStatusUi();
      renderSidebar();
    }
  }

  async function probeStatus() {
    try {
      const data = await api('/api/t3/status');
      state.available = Boolean(data.available);
      state.reason = data.reason || '';
      if (data.fullUiUrl) state.fullUiUrl = data.fullUiUrl;
      updateStatusUi();
    } catch { /* ignore background probe failure */ }
  }

  async function addFiles(fileList) {
    const errEl = get('t3ComposerError');
    for (const file of fileList) {
      if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) {
        if (errEl) errEl.textContent = '仅支持 PNG、JPEG、WebP、GIF 图片。';
        continue;
      }
      if (state.attachments.length >= MAX_ATTACHMENTS) {
        if (errEl) errEl.textContent = `一次最多附加 ${MAX_ATTACHMENTS} 张图片。`;
        break;
      }
      if (file.size > MAX_IMAGE_BYTES) {
        if (errEl) errEl.textContent = '单张图片不能超过 10 MB。';
        continue;
      }
      const dataUrl = await readFileAsDataUrl(file);
      state.attachments.push({ name: file.name || 'image.png', mimeType: file.type, sizeBytes: file.size, dataUrl });
    }
    renderAttachmentTray();
  }

  function currentModelSelection() {
    ensureValidComposerSelection();
    const hasOptions = state.composer.options && Object.keys(state.composer.options).length > 0;
    return hasOptions
      ? { instanceId: state.composer.instanceId, model: state.composer.model, options: { ...state.composer.options } }
      : { instanceId: state.composer.instanceId, model: state.composer.model };
  }

  function persistActiveThreadSettings(patch, { debounceMs = 0 } = {}) {
    const threadId = state.activeThreadId;
    if (!threadId) return;
    state.pendingSettingsThreadId = threadId;
    state.pendingSettingsUntil = Date.now() + 2500;
    const existing = state.threads.get(threadId);
    if (existing) {
      if (patch.runtimeMode) existing.runtimeMode = patch.runtimeMode;
      if (patch.interactionMode) existing.interactionMode = patch.interactionMode;
      if (patch.modelSelection) {
        existing.modelSelection = { ...patch.modelSelection };
        existing.providerInstanceId = patch.modelSelection.instanceId;
      }
    }
    if (state.projection?.thread?.id === threadId) {
      if (patch.runtimeMode) state.projection.thread.runtimeMode = patch.runtimeMode;
      if (patch.interactionMode) state.projection.thread.interactionMode = patch.interactionMode;
      if (patch.modelSelection) {
        state.projection.thread.modelSelection = { ...patch.modelSelection };
        state.projection.thread.providerInstanceId = patch.modelSelection.instanceId;
      }
    }
    const payload = {
      ...(patch.modelSelection ? { modelSelection: patch.modelSelection } : {}),
      ...(patch.runtimeMode ? { runtimeMode: patch.runtimeMode } : {}),
      ...(patch.interactionMode ? { interactionMode: patch.interactionMode } : {})
    };
    if (!Object.keys(payload).length) return;
    const run = async () => {
      try {
        await api(`/api/t3/threads/${encodeURIComponent(threadId)}/settings`, {
          method: 'PATCH',
          body: JSON.stringify(payload)
        });
      } catch (error) {
        if (state.activeThreadId === threadId) {
          const errEl = get('t3ComposerError');
          if (errEl) errEl.textContent = error.message || '保存对话设置失败';
        }
      }
    };
    if (state.settingsSaveTimer) {
      clearTimeout(state.settingsSaveTimer);
      state.settingsSaveTimer = null;
    }
    if (debounceMs > 0) {
      state.settingsSaveTimer = setTimeout(() => {
        state.settingsSaveTimer = null;
        void run();
      }, debounceMs);
    } else {
      void run();
    }
  }

  async function sendMessage(dispatchMode = 'auto') {
    if (state.sending) return;
    const promptEl = get('t3PromptInput'), errEl = get('t3ComposerError');
    const rawText = promptEl?.value || '';
    const cites = [...getT3Citations()];
    const text = serializeCitationsIntoPrompt(cites, rawText);
    if (!text.trim() && !state.attachments.length) return;
    const creatingNew = !state.activeThreadId;
    if (creatingNew && !state.draftNewProjectId) {
      if (errEl) errEl.textContent = '请先选择一个项目。';
      return;
    }
    state.sending = true;
    updateSendButtonState();
    if (errEl) errEl.textContent = '';
    try {
      const payload = {
        text,
        modelSelection: currentModelSelection(),
        runtimeMode: state.composer.runtimeMode,
        interactionMode: state.composer.interactionMode,
        attachments: state.attachments.map(({ name, dataUrl }) => ({ name, dataUrl }))
      };
      if (creatingNew) {
        const created = await api('/api/t3/threads', {
          method: 'POST',
          body: JSON.stringify({ ...payload, projectId: state.draftNewProjectId })
        });
        state.drafts.delete(draftKey());
        state.citationsByKey.delete(draftKey());
        if (promptEl) { promptEl.value = ''; autoResizeInput(); }
        state.attachments = [];
        renderAttachmentTray();
        renderT3CitationTray();
        await loadBootstrap({ preserveDraftNew: true });
        if (created?.threadId) await selectThread(created.threadId);
      } else {
        await api(`/api/t3/threads/${encodeURIComponent(state.activeThreadId)}/messages`, {
          method: 'POST',
          body: JSON.stringify({ ...payload, dispatchMode })
        });
        state.drafts.delete(draftKey());
        state.citationsByKey.delete(draftKey());
        if (promptEl) { promptEl.value = ''; autoResizeInput(); }
        state.attachments = [];
        state.stickToBottom = true;
        renderAttachmentTray();
        renderT3CitationTray();
      }
    } catch (error) {
      if (errEl) errEl.textContent = error.message || '发送失败';
    } finally {
      state.sending = false;
      updateSendButtonState();
    }
  }

  // Sidebar & filters
  const closeFilterDrawer = () => {
    state.filterOpen = false;
    get('t3FilterDrawer')?.classList.add('hidden');
    get('t3FilterToggleBtn')?.setAttribute('aria-expanded', 'false');
  };
  document.querySelector('.t3-status-row')?.addEventListener('click', () => loadBootstrap({ preserveDraftNew: Boolean(state.draftNewProjectId), force: true }));
  get('t3NewThreadBtn')?.addEventListener('click', () => startNewThread(null));
  document.querySelectorAll('#t3FilterDrawer [data-sidebar-limit]').forEach(btn => {
    btn.addEventListener('click', () => {
      const next = parseSidebarLimit(btn.dataset.sidebarLimit);
      state.defaultLimit = next;
      state.feedLimit = next;
      try { storage?.setItem(STORAGE_SIDEBAR_LIMIT, String(next)); } catch {}
      syncSidebarLimitButtons();
      renderSidebar();
      window.dispatchEvent(new CustomEvent('codex-sidebar-limit-change', { detail: next }));
    });
  });
  window.addEventListener('codex-sidebar-limit-change', event => {
    const next = parseSidebarLimit(event.detail);
    state.defaultLimit = next;
    state.feedLimit = next;
    syncSidebarLimitButtons();
    renderSidebar();
  });
  get('t3FilterToggleBtn')?.addEventListener('click', () => {
    state.filterOpen = !state.filterOpen;
    get('t3FilterDrawer')?.classList.toggle('hidden', !state.filterOpen);
    get('t3FilterToggleBtn')?.setAttribute('aria-expanded', String(state.filterOpen));
    if (state.filterOpen) {
      renderProjectPopover();
      get('t3ProjectSearch')?.focus();
    }
  });
  get('t3ProjectSearch')?.addEventListener('input', event => {
    state.projectSearch = event.target.value;
    renderProjectPopover();
  });
  get('t3ProjectPopoverList')?.addEventListener('click', event => {
    const row = event.target.closest('[data-t3-filter-project]');
    if (!row) return;
    state.projectFilter = row.dataset.t3FilterProject || '';
    state.feedLimit = state.defaultLimit;
    saveProjectFilter();
    closeFilterDrawer();
    updateStatusUi();
    renderSidebar();
  });
  get('t3SearchInput')?.addEventListener('input', event => {
    state.search = event.target.value;
    state.feedLimit = state.defaultLimit;
    renderSidebar();
  });
  document.querySelector('.t3-filters')?.addEventListener('click', event => {
    const btn = event.target.closest('[data-t3-filter]');
    if (!btn) return;
    state.statusFilter = btn.dataset.t3Filter;
    document.querySelectorAll('[data-t3-filter]').forEach(el => {
      el.setAttribute('aria-pressed', String(el.dataset.t3Filter === state.statusFilter));
    });
    updateStatusUi();
    renderSidebar();
  });
  get('t3ProviderFilters')?.addEventListener('click', event => {
    const btn = event.target.closest('[data-t3-provider]');
    if (!btn) return;
    state.providerFilter = btn.dataset.t3Provider;
    renderProviderFilters();
    updateStatusUi();
    renderSidebar();
  });
  get('t3ThreadList')?.addEventListener('click', async event => {
    const toggleBtn = event.target.closest('[data-t3-toggle-section]');
    if (toggleBtn) {
      if (toggleBtn.dataset.t3ToggleSection === 'working') state.workingCollapsed = !state.workingCollapsed;
      else state.settledCollapsed = !state.settledCollapsed;
      renderSidebar();
      return;
    }
    if (event.target.closest('[data-t3-settled-more]')) {
      state.settledLimit += 30;
      renderSidebar();
      return;
    }
    const settleBtn = event.target.closest('[data-t3-settle]');
    if (settleBtn) {
      event.stopPropagation();
      const threadId = settleBtn.dataset.t3Settle;
      const markDone = settleBtn.dataset.settleValue === 'true';
      settleBtn.disabled = true;
      try {
        await api(`/api/t3/threads/${encodeURIComponent(threadId)}/settle`, {
          method: 'POST',
          body: JSON.stringify({ settled: markDone })
        });
        const existing = state.threads.get(threadId);
        if (existing) {
          existing.settled = markDone;
          existing.settledAt = markDone ? new Date().toISOString() : null;
          existing.settledOverride = markDone ? 'settled' : null;
        }
        renderSidebar();
      } catch (error) {
        settleBtn.disabled = false;
        const errEl = get('t3ComposerError');
        if (errEl) errEl.textContent = error.message || '更新状态失败';
      }
      return;
    }
    if (event.target.closest('[data-t3-more]')) {
      const base = state.feedLimit === 'all' ? 10 : Number(state.feedLimit) || 10;
      state.feedLimit = base + 20;
      renderSidebar();
      return;
    }
    const item = event.target.closest('[data-t3-thread]');
    if (item) selectThread(item.dataset.t3Thread, { closeDrawer: true });
  });
  document.addEventListener('pointerdown', event => {
    if (state.filterOpen && !event.target.closest('#t3FilterDrawer') && !event.target.closest('#t3FilterToggleBtn')) {
      closeFilterDrawer();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && state.filterOpen) closeFilterDrawer();
  });

  // Inline new-thread project selector
  get('t3NewProjectSelect')?.addEventListener('change', event => {
    state.draftNewProjectId = event.target.value;
    renderHeader();
    renderTimeline();
  });

  // Messages & copy
  get('t3Messages')?.addEventListener('scroll', event => {
    const el = event.currentTarget;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
    state.stickToBottom = nearBottom;
    const jump = get('t3JumpLatestBtn');
    if (jump) jump.hidden = nearBottom;
  });
  get('t3Messages')?.addEventListener('toggle', event => {
    const det = event.target;
    if (!det || det.tagName !== 'DETAILS') return;
    if (det.dataset.t3WorkKey) {
      if (det.open) { state.openWorkKeys.add(det.dataset.t3WorkKey); state.closedWorkKeys.delete(det.dataset.t3WorkKey); }
      else { state.closedWorkKeys.add(det.dataset.t3WorkKey); state.openWorkKeys.delete(det.dataset.t3WorkKey); }
    } else if (det.dataset.t3GroupKey) {
      if (det.open) state.openGroupKeys.add(det.dataset.t3GroupKey);
      else state.openGroupKeys.delete(det.dataset.t3GroupKey);
    }
  }, true);
  get('t3Messages')?.addEventListener('click', event => {
    if (event.target.closest('[data-t3-continue-turn]')) { void sendQuickContinueT3(); return; }
    const codeBtn = event.target.closest('[data-copy-code]');
    if (codeBtn) {
      const code = codeBtn.parentElement?.querySelector('code')?.textContent || '';
      if (code) copyText(code, codeBtn);
      return;
    }
    const copyBtn = event.target.closest('[data-copy-id]');
    if (!copyBtn) return;
    const item = (state.projection?.items || []).find(it => it.id === copyBtn.dataset.copyId);
    if (item?.text) copyText(item.text, copyBtn);
  });
  get('t3JumpLatestBtn')?.addEventListener('click', () => {
    const el = get('t3Messages');
    if (el) { el.scrollTop = el.scrollHeight; state.stickToBottom = true; }
    get('t3JumpLatestBtn').hidden = true;
  });

  // Stop & approvals
  get('t3StopBtn')?.addEventListener('click', async () => {
    if (!state.activeThreadId) return;
    try { await api(`/api/t3/threads/${encodeURIComponent(state.activeThreadId)}/stop`, { method: 'POST' }); }
    catch (error) { const errEl = get('t3ComposerError'); if (errEl) errEl.textContent = error.message; }
  });
  get('t3LimitBanner')?.addEventListener('click', async event => {
    if (event.target.closest('[data-t3-lr-continue]')) { void sendQuickContinueT3(); return; }
    const toggle = event.target.closest('[data-t3-lr-toggle]');
    if (!toggle || !state.activeThreadId) return;
    const banner = get('t3LimitBanner');
    const runId = banner?.dataset.runId || '';
    const resetAt = banner?.dataset.resetAt || '';
    if (!runId || !resetAt) return;
    toggle.disabled = true;
    const errEl = get('t3ComposerError');
    if (errEl) errEl.textContent = '';
    try {
      const autoResume = toggle.dataset.t3LrToggle === 'true';
      const res = await api(`/api/t3/threads/${encodeURIComponent(state.activeThreadId)}/limit-recovery`, {
        method: 'POST',
        body: JSON.stringify({ runId, resetAt, autoResume })
      });
      const existing = state.threads.get(state.activeThreadId);
      if (existing && res?.limitRecovery) existing.limitRecovery = res.limitRecovery;
      if (state.projection?.thread?.id === state.activeThreadId && res?.limitRecovery) {
        state.projection.thread.limitRecovery = res.limitRecovery;
      }
      renderT3LimitBanner();
    } catch (error) {
      if (errEl) errEl.textContent = error.message || '更新自动继续设置失败';
      toggle.disabled = false;
    }
  });
  async function attachFilesToQuestionDraft(requestId, qId, files) {
    const draft = getQuestionDraft(requestId);
    const list = Array.isArray(draft.attachments[qId]) ? draft.attachments[qId] : [];
    for (const file of files) {
      if (!file || !String(file.type || '').startsWith('image/')) continue;
      if (file.size > MAX_IMAGE_BYTES || list.length >= MAX_ATTACHMENTS) continue;
      const dataUrl = await readFileAsDataUrl(file);
      list.push({ name: file.name || 'image.png', mimeType: file.type, sizeBytes: file.size, dataUrl });
    }
    draft.attachments[qId] = list;
    renderRequests();
  }

  get('t3RequestsSlot')?.addEventListener('input', event => {
    const ta = event.target.closest('textarea[data-q-id]');
    const card = event.target.closest('[data-request-id]');
    if (!ta || !card) return;
    getQuestionDraft(card.dataset.requestId).texts[ta.dataset.qId] = ta.value;
  });

  get('t3RequestsSlot')?.addEventListener('paste', async event => {
    const ta = event.target.closest('textarea[data-q-id]');
    const card = event.target.closest('[data-request-id]');
    if (!ta || !card) return;
    const files = [...event.clipboardData?.files || []].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    event.preventDefault();
    await attachFilesToQuestionDraft(card.dataset.requestId, ta.dataset.qId, files);
  });

  get('t3RequestsSlot')?.addEventListener('change', async event => {
    const fileInput = event.target.closest('input[data-q-file]');
    const card = event.target.closest('[data-request-id]');
    if (!fileInput || !card) return;
    await attachFilesToQuestionDraft(card.dataset.requestId, fileInput.dataset.qFile, [...fileInput.files || []]);
    fileInput.value = '';
  });

  get('t3RequestsSlot')?.addEventListener('click', async event => {
    const card = event.target.closest('[data-request-id]');
    if (!card || !state.activeThreadId) return;
    const requestId = card.dataset.requestId;

    const tabBtn = event.target.closest('[data-q-tab]');
    if (tabBtn) { getQuestionDraft(requestId).activeIdx = Number(tabBtn.dataset.qTab); renderRequests(); return; }
    const navBtn = event.target.closest('[data-q-nav]');
    if (navBtn) { getQuestionDraft(requestId).activeIdx = Number(navBtn.dataset.qNav); renderRequests(); return; }
    const attachTrigger = event.target.closest('[data-q-attach]');
    if (attachTrigger) { card.querySelector(`input[data-q-file="${CSS.escape(attachTrigger.dataset.qAttach)}"]`)?.click(); return; }
    const rmAtt = event.target.closest('[data-q-remove-att]');
    if (rmAtt) {
      const d = getQuestionDraft(requestId);
      const list = d.attachments[rmAtt.dataset.qId];
      if (Array.isArray(list)) { list.splice(Number(rmAtt.dataset.qRemoveAtt), 1); renderRequests(); }
      return;
    }
    const optBtn = event.target.closest('[data-q-opt-id]');
    if (optBtn) {
      const d = getQuestionDraft(requestId);
      const qId = optBtn.dataset.qOptId;
      const val = optBtn.dataset.qOptVal;
      const multi = optBtn.dataset.qMulti === 'true';
      const prev = Array.isArray(d.selections[qId]) ? [...d.selections[qId]] : [];
      if (multi) {
        const idx = prev.indexOf(val);
        if (idx >= 0) prev.splice(idx, 1); else prev.push(val);
        d.selections[qId] = prev;
      } else {
        d.selections[qId] = prev[0] === val ? [] : [val];
      }
      renderRequests();
      return;
    }

    const btn = event.target.closest('[data-req-action]');
    if (!btn) return;
    const action = btn.dataset.reqAction;
    const feedback = card.querySelector('.t3-req-feedback')?.value?.trim() || undefined;
    let body;
    if (action === 'answer') {
      const reqObj = (state.projection?.pendingRequests || []).find(r => r.id === requestId);
      const questions = Array.isArray(reqObj?.questions) && reqObj.questions.length ? reqObj.questions : [{ id: 'answer' }];
      const d = getQuestionDraft(requestId);
      const answers = {};
      const attachmentsByQuestionId = {};
      for (const [idx, q] of questions.entries()) {
        const qId = String(q.id || String(idx));
        const custom = String(d.texts[qId] || '').trim();
        const picked = Array.isArray(d.selections[qId]) ? d.selections[qId].filter(Boolean).join(', ') : '';
        const atts = Array.isArray(d.attachments[qId]) ? d.attachments[qId] : [];
        if (atts.length) attachmentsByQuestionId[qId] = atts;
        if (picked && custom) answers[qId] = `${picked} — ${custom}`;
        else if (custom) answers[qId] = custom;
        else if (picked) answers[qId] = picked;
        else if (atts.length) answers[qId] = '（已附图片）';
      }
      body = { answers, ...(Object.keys(attachmentsByQuestionId).length ? { attachmentsByQuestionId } : {}) };
    } else {
      body = { decision: action, ...(feedback ? { feedback } : {}) };
    }
    btn.disabled = true;
    try {
      await api(`/api/t3/threads/${encodeURIComponent(state.activeThreadId)}/requests/${encodeURIComponent(requestId)}`, {
        method: 'POST', body: JSON.stringify(body)
      });
      if (action === 'answer' || action === 'cancel') state.questionDrafts.delete(requestId);
    } catch (error) {
      btn.disabled = false;
      const errEl = get('t3ComposerError');
      if (errEl) errEl.textContent = error.message || '提交审批失败';
    }
  });

  // Popover pickers
  get('t3ModelBtn')?.addEventListener('click', () => {
    const pop = get('t3ModelPopover');
    const willOpen = pop?.classList.contains('hidden');
    closePopovers();
    if (willOpen) {
      state.popoverProviderId = state.composer.instanceId || 'all';
      state.modelSearch = '';
      const searchEl = get('t3ModelSearch');
      if (searchEl) searchEl.value = '';
      renderModelPopover();
      pop.classList.remove('hidden');
      get('t3ModelBtn')?.setAttribute('aria-expanded', 'true');
      searchEl?.focus();
    }
  });
  get('t3ModelSearch')?.addEventListener('input', event => {
    state.modelSearch = event.target.value;
    renderModelPopover();
  });
  get('t3ModeBtn')?.addEventListener('click', () => {
    const pop = get('t3ModePopover');
    const willOpen = pop?.classList.contains('hidden');
    closePopovers();
    if (willOpen) {
      renderModePopover();
      pop.classList.remove('hidden');
      get('t3ModeBtn')?.setAttribute('aria-expanded', 'true');
    }
  });
  function syncComposerTriggerOnly() {
    ensureValidComposerSelection();
    const provider = selectedProviderObj(state.composer.instanceId);
    const model = selectedModelObj(provider, state.composer.model);
    const { effortDesc, tierDesc } = getModelOptionDescriptors(model);
    const modelLabel = get('t3ModelBtnLabel'), modelIcon = get('t3ModelBtnIcon'), fastIcon = get('t3FastIndicator');
    if (modelIcon) modelIcon.innerHTML = provider ? providerIconSvg(provider.instanceId) : '';
    if (modelLabel) {
      if (!provider || !model) {
        modelLabel.textContent = '选择模型';
      } else {
        const effVal = effortDesc ? state.composer.options?.[effortDesc.id] : null;
        const effOpt = effortDesc?.options?.find(o => o.id === effVal && o.id !== '_t3/empty');
        const tierKey = effortTierKey(effOpt?.id);
        modelLabel.innerHTML = `<span class="model-trigger-name">${escapeHtml(model.name)}</span>${effOpt?.label ? ` <span class="model-trigger-effort" data-effort="${escapeHtml(tierKey)}">${escapeHtml(effOpt.label)}</span>` : ''}`;
      }
    }
    if (fastIcon) {
      const tierVal = tierDesc ? state.composer.options?.[tierDesc.id] : '';
      fastIcon.classList.toggle('hidden', !['priority', 'fast', 'ultrafast'].includes(tierVal));
    }
    const modeLabel = get('t3ModeBtnLabel'), modeIcon = get('t3ModeBtnIcon'), planBadge = get('t3PlanBadge');
    const meta = RUNTIME_MODES.find(m => m.id === state.composer.runtimeMode) || RUNTIME_MODES[2];
    if (modeIcon) modeIcon.innerHTML = runtimeModeIconSvg(meta.id);
    if (modeLabel) modeLabel.textContent = meta.short;
    if (planBadge) planBadge.classList.toggle('hidden', state.composer.interactionMode !== 'plan');
  }

  get('t3ModelPopover')?.addEventListener('input', event => {
    const slider = event.target.closest('[data-t3-effort-slider]');
    if (!slider) return;
    const optionId = slider.dataset.t3EffortSlider;
    const activeModel = selectedModelObj(selectedProviderObj(state.composer.instanceId), state.composer.model);
    const { effortDesc, tierDesc } = getModelOptionDescriptors(activeModel);
    if (!effortDesc || effortDesc.id !== optionId) return;
    const sliderOpts = effortDesc.options.filter(o => o.id !== '_t3/empty' && String(o.id).toLowerCase() !== 'persistent');
    const idx = Number(slider.value);
    const picked = sliderOpts[idx];
    if (!picked) return;
    state.lastNonPersistentEffort = picked.id;
    state.composer.options = { ...state.composer.options, [optionId]: picked.id };
    const fillPct = sliderOpts.length > 1 ? (idx / (sliderOpts.length - 1)) * 100 : 100;
    const tierKey = effortTierKey(picked.id);
    slider.style.setProperty('--effort-fill', `${fillPct}%`);
    slider.setAttribute('aria-valuetext', picked.label);
    const curTierVal = tierDesc ? (state.composer.options?.[tierDesc.id] || 'default') : 'default';
    const isFast = Boolean(tierDesc && ['priority', 'fast', 'ultrafast'].includes(curTierVal));
    const speedAttr = isFast ? (curTierVal === 'ultrafast' ? 'ultrafast' : 'priority') : '';
    const isHighlighted = ['ultra', 'ultrathink'].includes(tierKey);
    const fxSig = `0:${isHighlighted ? 1 : 0}:${speedAttr}`;
    const card = slider.closest('.t3-mp-effort-card');
    if (card) {
      card.setAttribute('data-effort', tierKey);
      const title = card.querySelector('.strength-title');
      if (title) { title.textContent = picked.label; title.setAttribute('data-effort', tierKey); }
      const row = card.querySelector('.effort-bar-row');
      if (row) {
        row.classList.remove('is-persistent');
        row.setAttribute('data-effort', tierKey);
        row.setAttribute('data-highlighted', String(isHighlighted));
        row.setAttribute('data-speed', speedAttr);
        if (row.getAttribute('data-fx-sig') !== fxSig) {
          row.setAttribute('data-fx-sig', fxSig);
          const host = row.querySelector('.effort-fx-host');
          if (host) host.innerHTML = buildEffortFxHtml({ rotating: false, highlighted: isHighlighted, speed: speedAttr });
        }
      }
      const fill = card.querySelector('.effort-track-fill');
      if (fill) fill.style.setProperty('--effort-fill', `${fillPct}%`);
      card.querySelectorAll('.effort-dots i').forEach((dot, i) => dot.classList.toggle('passed', i <= idx));
      card.querySelectorAll('.t3-effort-stop').forEach(btn => btn.classList.toggle('active', btn.dataset.pickOptionVal === picked.id));
      const persist = card.querySelector('[data-t3-persistent-toggle]');
      if (persist) persist.setAttribute('aria-pressed', 'false');
      const highQuota = isHighlighted || isFast;
      let hint = card.querySelector('.effort-quota-hint');
      if (highQuota && !hint) {
        hint = document.createElement('p');
        hint.className = 'effort-quota-hint';
        hint.textContent = '使用额度消耗更快';
        card.querySelector('.t3-mp-effort-title-row')?.after(hint);
      } else if (!highQuota && hint) {
        hint.remove();
      }
    }
    syncComposerTriggerOnly();
    persistActiveThreadSettings({ modelSelection: currentModelSelection() }, { debounceMs: 180 });
  });
  get('t3ModelPopover')?.addEventListener('click', event => {
    const slider = event.target.closest('[data-t3-effort-slider]');
    if (slider) {
      const optionId = slider.dataset.t3EffortSlider;
      const curVal = state.composer.options?.[optionId];
      if (String(curVal || '').toLowerCase() === 'persistent') {
        const activeModel = selectedModelObj(selectedProviderObj(state.composer.instanceId), state.composer.model);
        const { effortDesc } = getModelOptionDescriptors(activeModel);
        const sliderOpts = (effortDesc?.options || []).filter(o => o.id !== '_t3/empty' && String(o.id).toLowerCase() !== 'persistent');
        const picked = sliderOpts[Number(slider.value)] || sliderOpts.at(-1);
        if (picked) {
          state.lastNonPersistentEffort = picked.id;
          state.composer.options = { ...state.composer.options, [optionId]: picked.id };
          syncComposerControls(null);
          persistActiveThreadSettings({ modelSelection: currentModelSelection() });
        }
      }
      return;
    }
    const persistBtn = event.target.closest('[data-t3-persistent-toggle]');
    if (persistBtn) {
      const optionId = persistBtn.dataset.t3PersistentToggle;
      const activeModel = selectedModelObj(selectedProviderObj(state.composer.instanceId), state.composer.model);
      const { effortDesc } = getModelOptionDescriptors(activeModel);
      const allOpts = (effortDesc?.options || []).filter(o => o.id !== '_t3/empty');
      const persistOpt = allOpts.find(o => String(o.id).toLowerCase() === 'persistent');
      if (!persistOpt) return;
      const curVal = state.composer.options?.[optionId];
      if (String(curVal || '').toLowerCase() === 'persistent') {
        const sliderOpts = allOpts.filter(o => String(o.id).toLowerCase() !== 'persistent');
        const fallback = sliderOpts.find(o => o.id === state.lastNonPersistentEffort) || sliderOpts.find(o => o.isDefault) || sliderOpts.at(-1);
        if (fallback) state.composer.options = { ...state.composer.options, [optionId]: fallback.id };
      } else {
        state.composer.options = { ...state.composer.options, [optionId]: persistOpt.id };
      }
      syncComposerControls(null);
      persistActiveThreadSettings({ modelSelection: currentModelSelection() });
      return;
    }
    const fastBtn = event.target.closest('[data-t3-fast-toggle]');
    if (fastBtn) {
      const tierId = fastBtn.dataset.t3FastToggle;
      const activeModel = selectedModelObj(selectedProviderObj(state.composer.instanceId), state.composer.model);
      const { tierDesc } = getModelOptionDescriptors(activeModel);
      const fastOpt = tierDesc?.options?.find(o => ['priority', 'fast', 'ultrafast'].includes(o.id));
      if (!fastOpt) return;
      const nextOpts = { ...state.composer.options };
      if (['priority', 'fast', 'ultrafast'].includes(nextOpts[tierId])) delete nextOpts[tierId];
      else nextOpts[tierId] = fastOpt.id;
      state.composer.options = nextOpts;
      syncComposerControls(null);
      persistActiveThreadSettings({ modelSelection: currentModelSelection() });
      return;
    }
    const effBtn = event.target.closest('[data-pick-option-id]');
    if (effBtn) {
      const val = effBtn.dataset.pickOptionVal;
      if (String(val).toLowerCase() !== 'persistent') state.lastNonPersistentEffort = val;
      state.composer.options = { ...state.composer.options, [effBtn.dataset.pickOptionId]: val };
      syncComposerControls(null);
      persistActiveThreadSettings({ modelSelection: currentModelSelection() });
      return;
    }
    const modelBtn = event.target.closest('[data-pick-model]');
    if (modelBtn) {
      state.composer.instanceId = modelBtn.dataset.pickProvider;
      state.composer.model = modelBtn.dataset.pickModel;
      state.composer.options = {};
      ensureValidComposerSelection();
      syncComposerControls(null);
      persistActiveThreadSettings({ modelSelection: currentModelSelection() });
      if (!state.activeThreadId) renderTimeline();
      const model = selectedModelObj(selectedProviderObj(state.composer.instanceId), state.composer.model);
      const { effortDesc } = getModelOptionDescriptors(model);
      if (!effortDesc?.options?.some(o => o.id !== '_t3/empty')) closePopovers();
      return;
    }
    const provBtn = event.target.closest('[data-pick-provider]');
    if (provBtn) {
      state.popoverProviderId = provBtn.dataset.pickProvider;
      renderModelPopover();
    }
  });
  get('t3ModePopover')?.addEventListener('click', event => {
    const rtBtn = event.target.closest('[data-pick-runtime]');
    if (rtBtn) {
      state.composer.runtimeMode = rtBtn.dataset.pickRuntime;
      syncComposerControls(null);
      persistActiveThreadSettings({ runtimeMode: state.composer.runtimeMode });
      return;
    }
    if (event.target.closest('#t3PlanModeBtn')) {
      state.composer.interactionMode = state.composer.interactionMode === 'plan' ? 'default' : 'plan';
      syncComposerControls(null);
      persistActiveThreadSettings({ interactionMode: state.composer.interactionMode });
    }
  });
  function closeSlashMenu() {
    state.slashState = { open: false, items: [], activeIndex: 0 };
    get('t3SlashMenu')?.classList.add('hidden');
  }

  function buildT3SlashCommands() {
    const prov = selectedProviderObj(state.composer.instanceId);
    const provTag = providerTinyTag(prov?.instanceId || '');
    const builtins = [
      { id: 'model', label: '/model', desc: '切换当前对话模型与推理强度', tag: '内置', run: () => get('t3ModelBtn')?.click() },
      { id: 'plan', label: '/plan', desc: '切换规划模式 (Plan)', tag: '内置', run: () => { state.composer.interactionMode = state.composer.interactionMode === 'plan' ? 'default' : 'plan'; syncComposerControls(null); persistActiveThreadSettings({ interactionMode: state.composer.interactionMode }); } },
      { id: 'side', label: '/side', desc: '新建侧聊，问一个旁支问题', tag: '内置', run: async () => {
        if (!state.activeThreadId) return;
        try {
          const res = await api(`/api/t3/threads/${encodeURIComponent(state.activeThreadId)}/fork`, { method: 'POST', body: JSON.stringify({ sideChat: true }) });
          await loadBootstrap();
          if (res.threadId) await selectThread(res.threadId);
        } catch (err) { const el = get('t3ComposerError'); if (el) el.textContent = err.message || '创建侧聊失败'; }
      } },
      { id: 'btw', label: '/btw', desc: '同 /side，开一条侧聊', tag: '内置', run: async () => {
        if (!state.activeThreadId) return;
        try {
          const res = await api(`/api/t3/threads/${encodeURIComponent(state.activeThreadId)}/fork`, { method: 'POST', body: JSON.stringify({ sideChat: true }) });
          await loadBootstrap();
          if (res.threadId) await selectThread(res.threadId);
        } catch (err) { const el = get('t3ComposerError'); if (el) el.textContent = err.message || '创建侧聊失败'; }
      } },
      { id: 'fork', label: '/fork', desc: '从当前回复分叉出新对话', tag: '内置', run: async () => {
        if (!state.activeThreadId) return;
        try {
          const res = await api(`/api/t3/threads/${encodeURIComponent(state.activeThreadId)}/fork`, { method: 'POST', body: JSON.stringify({ sideChat: false }) });
          await loadBootstrap();
          if (res.threadId) await selectThread(res.threadId);
        } catch (err) { const el = get('t3ComposerError'); if (el) el.textContent = err.message || '分叉对话失败'; }
      } },
      { id: 'clear', label: '/clear', desc: '在当前项目新建空白对话', tag: '内置', run: () => startNewThread() },
      { id: 'settle', label: '/settle', desc: '将当前对话标为已搞定', tag: '内置', run: async () => {
        if (!state.activeThreadId) return;
        try {
          await api(`/api/t3/threads/${encodeURIComponent(state.activeThreadId)}/settle`, { method: 'POST', body: JSON.stringify({ settled: true }) });
          const ex = state.threads.get(state.activeThreadId);
          if (ex) { ex.settled = true; ex.settledOverride = 'settled'; }
          renderSidebar();
        } catch (err) { const el = get('t3ComposerError'); if (el) el.textContent = err.message || '更新状态失败'; }
      } }
    ];
    const seen = new Set(builtins.map(b => b.id));
    const provCmds = (prov?.slashCommands || [])
      .filter(c => c?.name && !seen.has(c.name) && (seen.add(c.name), true))
      .map(c => ({ id: c.name, label: `/${c.name}`, desc: c.description || `${provTag} 快捷指令`, tag: provTag || '指令', insert: `/${c.name} ` }));
    const skills = (prov?.skills || [])
      .filter(s => s?.name && !seen.has(`skill:${s.name}`) && (seen.add(`skill:${s.name}`), true))
      .map(s => ({ id: s.name, label: `$${s.name}`, desc: s.description || '技能', tag: 'Skill', insert: `$${s.name} ` }));
    return [...builtins, ...provCmds, ...skills];
  }

  function renderSlashMenu() {
    const menu = get('t3SlashMenu');
    if (!menu) return;
    if (!state.slashState.open || !state.slashState.items.length) {
      menu.classList.add('hidden');
      return;
    }
    menu.classList.remove('hidden');
    menu.innerHTML = state.slashState.items.map((cmd, idx) =>
      `<button type="button" role="option" class="slash-item${idx === state.slashState.activeIndex ? ' active' : ''}" aria-selected="${idx === state.slashState.activeIndex}" data-t3-slash-idx="${idx}"><span class="slash-item-main"><strong>${escapeHtml(cmd.label)}</strong><small>${escapeHtml(cmd.desc)}</small></span><span class="slash-item-tag">${escapeHtml(cmd.tag)}</span></button>`
    ).join('');
  }

  function updateSlashMenu() {
    const input = get('t3PromptInput');
    if (!input) { closeSlashMenu(); return; }
    const match = input.value.match(/^\/([^\s\r\n]*)$/);
    if (!match) { closeSlashMenu(); return; }
    const q = match[1].toLowerCase();
    const items = buildT3SlashCommands()
      .filter(cmd => !q || cmd.id.toLowerCase().includes(q) || cmd.desc.toLowerCase().includes(q))
      .slice(0, 14);
    if (!items.length) { closeSlashMenu(); return; }
    state.slashState = { open: true, items, activeIndex: Math.min(state.slashState.activeIndex, items.length - 1) };
    renderSlashMenu();
  }

  function executeSlashItem(item) {
    const input = get('t3PromptInput');
    closeSlashMenu();
    if (!item) return;
    if (item.insert) {
      if (input) { input.value = item.insert; autoResizeInput(); updateSendButtonState(); input.focus(); }
      return;
    }
    if (input) { input.value = ''; autoResizeInput(); updateSendButtonState(); }
    void item.run?.();
  }

  document.addEventListener('pointerdown', event => {
    if (!event.target.closest('.t3-picker-wrap')) closePopovers();
    if (!event.target.closest('#t3SlashMenu') && !event.target.closest('#t3PromptInput')) closeSlashMenu();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') { closePopovers(); closeSlashMenu(); }
  });
  get('t3SlashMenu')?.addEventListener('click', event => {
    const btn = event.target.closest('[data-t3-slash-idx]');
    if (btn) executeSlashItem(state.slashState.items[Number(btn.dataset.t3SlashIdx)]);
  });

  get('t3CitationTray')?.addEventListener('click', event => {
    const key = draftKey();
    const list = [...getT3Citations(key)];
    const rmBtn = event.target.closest('[data-cite-rm]');
    if (rmBtn) {
      state.citationsByKey.set(key, list.filter(c => c.id !== rmBtn.dataset.citeRm));
      renderT3CitationTray();
      updateSendButtonState();
      return;
    }
    const editBtn = event.target.closest('[data-cite-edit]');
    if (editBtn) {
      const cite = list.find(c => c.id === editBtn.dataset.citeEdit);
      if (!cite) return;
      onEditCitationNote?.({
        rect: editBtn.getBoundingClientRect(),
        initialComment: cite.comment || '',
        allowSend: Boolean(state.activeThreadId || state.draftNewProjectId),
        onSave: comment => {
          cite.comment = comment;
          state.citationsByKey.set(key, list);
          renderT3CitationTray();
          updateSendButtonState();
        },
        onSend: comment => {
          cite.comment = comment;
          state.citationsByKey.set(key, list);
          renderT3CitationTray();
          void sendMessage('auto');
        }
      });
    }
  });

  // Attachments & prompt input
  get('t3AttachBtn')?.addEventListener('click', () => get('t3ImageInput')?.click());
  get('t3ImageInput')?.addEventListener('change', async event => {
    await addFiles([...event.target.files || []]);
    event.target.value = '';
  });
  get('t3AttachmentTray')?.addEventListener('click', event => {
    const btn = event.target.closest('[data-remove-att]');
    if (!btn) return;
    state.attachments.splice(Number(btn.dataset.removeAtt), 1);
    renderAttachmentTray();
  });
  get('t3PromptInput')?.addEventListener('input', () => {
    autoResizeInput();
    updateSendButtonState();
    updateSlashMenu();
  });
  get('t3PromptInput')?.addEventListener('paste', async event => {
    const files = [...event.clipboardData?.files || []].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    event.preventDefault();
    await addFiles(files);
  });
  get('t3PromptInput')?.addEventListener('keydown', event => {
    if (state.slashState.open && !event.isComposing) {
      if (event.key === 'ArrowDown') { event.preventDefault(); state.slashState.activeIndex = (state.slashState.activeIndex + 1) % state.slashState.items.length; renderSlashMenu(); return; }
      if (event.key === 'ArrowUp') { event.preventDefault(); state.slashState.activeIndex = (state.slashState.activeIndex - 1 + state.slashState.items.length) % state.slashState.items.length; renderSlashMenu(); return; }
      if (event.key === 'Escape') { event.preventDefault(); closeSlashMenu(); return; }
      if (event.key === 'Enter' || event.key === 'Tab') { event.preventDefault(); executeSlashItem(state.slashState.items[state.slashState.activeIndex]); return; }
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && !window.matchMedia('(max-width: 650px)').matches) {
      event.preventDefault();
      void sendMessage('auto');
    }
  });
  get('t3SteerBtn')?.addEventListener('click', () => void sendMessage('steer'));
  get('t3Composer')?.addEventListener('submit', event => {
    event.preventDefault();
    void sendMessage('auto');
  });

  setInterval(() => {
    if (!state.active || document.hidden) return;
    if ([...state.threads.values()].some(isRunningStatus)) scheduleRenderSidebar();
  }, 30_000);

  queueMicrotask(() => {
    if (!state.active && !state.bootstrapped) void probeStatus();
  });

  return {
    setActive(active) {
      state.active = Boolean(active);
      if (state.active) {
        if (!state.bootstrapped) void loadBootstrap();
        else { connectEvents(); scheduleLoadRelations(state.activeThreadId); }
      } else {
        cancelRelationsTimer();
        closePopovers();
        disconnectEvents();
      }
    },
    refreshInspector: () => void loadRelations(state.activeThreadId, { force: true, includeGit: true }),
    refreshRelations: () => {
      if (state.activeThreadId) {
        relationsCache.delete(state.activeThreadId);
        void loadRelations(state.activeThreadId, { force: true });
      }
    },
    refresh: loadBootstrap,
    hasActiveThread: () => Boolean(state.activeThreadId),
    getActiveThreadInfo: () => {
      const thread = state.projection?.thread || state.threads.get(state.activeThreadId) || null;
      const rel = thread ? relationsCache.get(thread.id) : null;
      return {
        id: thread?.id || null,
        title: thread?.title || '',
        modelLabel: currentModelSummary(),
        modelSelection: currentModelSelection(),
        runtimeMode: state.composer.runtimeMode,
        sideChats: rel?.sideChats || []
      };
    },
    openThreadInMain: async (threadId, { draftText = undefined, refresh = false, focusComposer = false } = {}) => {
      if (!threadId) return;
      const shouldFocus = Boolean(focusComposer || (typeof draftText === 'string' && draftText.length > 0));
      if (refresh || !state.bootstrapped || !state.threads.has(threadId)) {
        await loadBootstrap({ force: true, targetThreadId: threadId, draftText, focusComposer: shouldFocus });
      } else {
        await selectThread(threadId, { draftText, focusComposer: shouldFocus });
      }
    },
    addCitation(item, { sendNow = false } = {}) {
      const key = draftKey();
      const list = [...getT3Citations(key)];
      list.push({
        id: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `cite-${Date.now()}-${Math.random().toString(16).slice(2)}`,
        kind: item.kind || 'quote',
        text: item.text || '',
        comment: item.comment || '',
        title: item.title || '',
        summary: item.summary || '',
        sideChatId: item.sideChatId || ''
      });
      state.citationsByKey.set(key, list);
      renderT3CitationTray();
      updateSendButtonState();
      if (sendNow) void sendMessage('auto');
      else get('t3PromptInput')?.focus();
    },
    insertQuote(text) {
      const key = draftKey();
      const list = [...getT3Citations(key)];
      list.push({
        id: globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `cite-${Date.now()}`,
        kind: 'quote',
        text: String(text || '').trim(),
        comment: ''
      });
      state.citationsByKey.set(key, list);
      renderT3CitationTray();
      updateSendButtonState();
      get('t3PromptInput')?.focus();
    }
  };
}
