export const HAMMER_ICON_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 12-8.5 8.5c-.83.83-2.17.83-3 0 0 0 0 0 0 0a2.12 2.12 0 0 1 0-3L12 9"/><path d="M17.64 15 22 10.64"/><path d="m20.91 11.7-1.25-1.25c-.6-.6-.93-1.4-.93-2.25v-.86L16.01 4.6a5.56 5.56 0 0 0-3.94-1.64H9l.92.82A6.18 6.18 0 0 1 12 8.4v1.56l2 2h2.47l2.26 1.91"/></svg>';

export const CHEVRON_DOWN_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';

const READ_TOOL_RE = /^(?:read_file|view_file|view_file_outline|view_code_item|list_dir|list_resources|read_resource|cat|get-content|read)\b/i;
const SEARCH_TOOL_RE = /^(?:grep|grep_search|find_by_name|search|search_web|ripgrep|glob|tool_search|web_search)\b/i;
const EDIT_TOOL_RE = /^(?:edit_file|write_file|apply_patch|replace_file|multi_replace|create_file|patch|delete_file)\b/i;
const COMMAND_TOOL_RE = /^(?:exec_command|run_command|shell|shell_command|bash|terminal|powershell)\b/i;

export function classifyT3Activity(item) {
  if (!item || typeof item !== 'object') return 'other';
  const type = String(item.type || '');
  if (type === 'command') return 'command';
  if (type === 'file_change') return 'edit';
  if (type === 'tool') {
    const name = String(item.toolName || item.title || '').trim().split(/[:/]/).pop() || '';
    const title = String(item.title || '').trim();
    if (READ_TOOL_RE.test(name) || READ_TOOL_RE.test(title)) return 'read';
    if (SEARCH_TOOL_RE.test(name) || SEARCH_TOOL_RE.test(title)) return 'search';
    if (EDIT_TOOL_RE.test(name) || EDIT_TOOL_RE.test(title)) return 'edit';
    if (COMMAND_TOOL_RE.test(name) || COMMAND_TOOL_RE.test(title)) return 'command';
  }
  return 'other';
}

export function formatWorkGroupSummary(items = []) {
  const counts = { read: 0, search: 0, command: 0, edit: 0, other: 0 };
  for (const item of items) {
    const kind = classifyT3Activity(item);
    counts[kind] = (counts[kind] || 0) + 1;
  }
  const parts = [];
  if (counts.read > 0) parts.push(`已读取 ${counts.read} 个文件`);
  if (counts.search > 0) parts.push(`已搜索 ${counts.search} 次`);
  if (counts.command > 0) parts.push(`已运行 ${counts.command} 条命令`);
  if (counts.edit > 0) parts.push(`已更改 ${counts.edit} 个文件`);
  if (counts.other > 0) parts.push(`已执行 ${counts.other} 项其他操作`);
  if (!parts.length) return '已执行操作';
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} 和 ${parts[1]}`;
  return `${parts.slice(0, -1).join('、')}和${parts[parts.length - 1]}`;
}

export function formatWorkedDurationZh(ms) {
  const value = Number(ms);
  if (!Number.isFinite(value) || value < 1000) return '';
  const totalSec = Math.floor(value / 1000);
  if (totalSec < 60) return `${totalSec} 秒`;
  if (totalSec < 3600) {
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return s > 0 ? `${m} 分 ${s} 秒` : `${m} 分`;
  }
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${h} 小时 ${m} 分 ${s} 秒`;
}

function toMs(ts) {
  if (typeof ts === 'number' && Number.isFinite(ts) && ts > 0) return ts;
  if (!ts) return 0;
  const parsed = Date.parse(String(ts));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

export function groupT3ItemsIntoTurns(items = [], runs = [], thread = null) {
  const runById = new Map();
  for (const run of runs || []) {
    if (run?.id) runById.set(run.id, run);
  }
  const rawTurns = [];
  let current = null;
  for (const item of items || []) {
    if (!item) continue;
    if (item.type === 'user_message') {
      current = { id: item.id || item.messageId || `turn-${rawTurns.length}`, user: item, items: [], runIds: new Set() };
      if (item.runId) current.runIds.add(item.runId);
      rawTurns.push(current);
      continue;
    }
    if (!current) {
      current = { id: item.runId || item.id || `turn-${rawTurns.length}`, user: null, items: [], runIds: new Set() };
      rawTurns.push(current);
    }
    current.items.push(item);
    if (item.runId) current.runIds.add(item.runId);
  }

  const threadRunning = Boolean(thread && (thread.status === 'running' || thread.activeRunId));
  const threadStopped = Boolean(thread && (thread.status === 'stopped' || thread.status === 'interrupted'));

  return rawTurns.map((raw, idx) => {
    const isLastTurn = idx === rawTurns.length - 1;
    const running = isLastTurn && threadRunning;
    const stopped = isLastTurn && !running && threadStopped;

    // Identify finalAssistant: trailing assistant_message after all work items (unless still running with trailing activity)
    let finalAssistant = null;
    let bodyItems = raw.items;
    if (raw.items.length) {
      let lastNonEmptyIdx = raw.items.length - 1;
      while (lastNonEmptyIdx >= 0 && raw.items[lastNonEmptyIdx]?.type === 'checkpoint' && !(raw.items[lastNonEmptyIdx].files?.length)) {
        lastNonEmptyIdx--;
      }
      if (lastNonEmptyIdx >= 0 && raw.items[lastNonEmptyIdx]?.type === 'assistant_message') {
        const candidate = raw.items[lastNonEmptyIdx];
        if (!running || !candidate.streaming || lastNonEmptyIdx === raw.items.length - 1) {
          finalAssistant = candidate;
          bodyItems = raw.items.slice(0, lastNonEmptyIdx);
        }
      }
    }

    const workRows = [];
    let buf = [];
    const flushBuf = () => {
      if (!buf.length) return;
      const firstId = buf[0]?.id || `g-${workRows.length}`;
      workRows.push({
        type: 'work_group',
        key: `${raw.id}:g:${firstId}`,
        items: buf,
        summary: formatWorkGroupSummary(buf)
      });
      buf = [];
    };

    let hasInterleavedCommentary = false;
    for (const item of bodyItems) {
      if (item.type === 'assistant_message') {
        flushBuf();
        hasInterleavedCommentary = true;
        workRows.push({ type: 'assistant_note', key: `${raw.id}:n:${item.id}`, item });
      } else if (item.type === 'todo_list') {
        flushBuf();
        workRows.push({ type: 'todo_list', key: `${raw.id}:todo:${item.id}`, item });
      } else {
        buf.push(item);
      }
    }
    flushBuf();

    // Compute duration from matching runs (preferred) or item timestamps
    let startedAt = 0;
    let endedAt = 0;
    for (const runId of raw.runIds) {
      const run = runById.get(runId);
      if (!run) continue;
      const rs = toMs(run.startedAt);
      const re = toMs(run.completedAt);
      if (rs && (!startedAt || rs < startedAt)) startedAt = rs;
      if (re && re > endedAt) endedAt = re;
    }
    if (!startedAt || !endedAt) {
      const times = [];
      if (raw.user) {
        const ut = toMs(raw.user.startedAt) || toMs(raw.user.at);
        if (ut) times.push(ut);
      }
      for (const item of raw.items) {
        const s = toMs(item.startedAt) || toMs(item.at);
        const e = toMs(item.completedAt) || toMs(item.at);
        if (s) times.push(s);
        if (e) times.push(e);
      }
      if (times.length) {
        if (!startedAt) startedAt = Math.min(...times);
        if (!endedAt) endedAt = Math.max(...times);
      }
    }
    const durationMs = startedAt ? Math.max(0, (running ? Math.max(endedAt, Date.now()) : endedAt) - startedAt) : 0;
    const durationText = formatWorkedDurationZh(durationMs);
    const workHeaderLabel = running
      ? (durationText ? `工作中 · ${durationText}` : '工作中…')
      : stopped
        ? (durationText ? `已停止，用时 ${durationText}` : '已停止')
        : (durationText ? `工作了 ${durationText}` : '工作过程');

    return {
      id: raw.id,
      user: raw.user,
      workRows,
      finalAssistant,
      running,
      stopped,
      startedAt,
      endedAt,
      durationMs,
      workHeaderLabel,
      hasInterleavedCommentary,
      isLastTurn
    };
  });
}

const FILE_EXT_META = {
  js: { label: 'JS', cls: 'ext-js' },
  mjs: { label: 'JS', cls: 'ext-js' },
  cjs: { label: 'JS', cls: 'ext-js' },
  jsx: { label: 'JSX', cls: 'ext-js' },
  ts: { label: 'TS', cls: 'ext-ts' },
  tsx: { label: 'TSX', cls: 'ext-ts' },
  css: { label: 'CSS', cls: 'ext-css' },
  scss: { label: 'CSS', cls: 'ext-css' },
  html: { label: 'HTML', cls: 'ext-html' },
  htm: { label: 'HTML', cls: 'ext-html' },
  json: { label: 'JSON', cls: 'ext-json' },
  md: { label: 'MD', cls: 'ext-md' },
  mdx: { label: 'MD', cls: 'ext-md' },
  py: { label: 'PY', cls: 'ext-py' },
  ps1: { label: 'PS', cls: 'ext-ps' },
  sh: { label: 'SH', cls: 'ext-ps' },
  cs: { label: 'CS', cls: 'ext-ts' },
  rs: { label: 'RS', cls: 'ext-html' },
  go: { label: 'GO', cls: 'ext-css' },
  yml: { label: 'YML', cls: 'ext-md' },
  yaml: { label: 'YML', cls: 'ext-md' },
  zip: { label: 'ZIP', cls: 'ext-json' },
  '7z': { label: '7Z', cls: 'ext-json' },
  rar: { label: 'RAR', cls: 'ext-json' },
  tar: { label: 'TAR', cls: 'ext-json' },
  gz: { label: 'GZ', cls: 'ext-json' },
  exe: { label: 'EXE', cls: 'ext-html' },
  png: { label: 'PNG', cls: 'ext-css' },
  jpg: { label: 'JPG', cls: 'ext-css' },
  jpeg: { label: 'JPG', cls: 'ext-css' },
  webp: { label: 'IMG', cls: 'ext-css' },
  svg: { label: 'SVG', cls: 'ext-js' },
  txt: { label: 'TXT', cls: 'ext-md' },
  log: { label: 'LOG', cls: 'ext-md' },
  sql: { label: 'SQL', cls: 'ext-ts' },
  toml: { label: 'TOML', cls: 'ext-md' },
  xml: { label: 'XML', cls: 'ext-html' },
  gd: { label: 'GD', cls: 'ext-ts' },
  tscn: { label: 'TSCN', cls: 'ext-json' },
  tres: { label: 'TRES', cls: 'ext-json' },
  shader: { label: 'GLSL', cls: 'ext-ps' },
  gdshader: { label: 'GLSL', cls: 'ext-ps' }
};

export function fileExtPillHtml(refOrLabel) {
  const raw = String(refOrLabel || '').trim();
  const match = raw.match(/\.([a-z0-9]{1,8})(?:[#?:]\S*)?$/i);
  if (!match) return '';
  const meta = FILE_EXT_META[match[1].toLowerCase()];
  return meta ? `<span class="file-ext-pill ${meta.cls}" aria-hidden="true">${meta.label}</span>` : '';
}

export function enhanceFileLinkHtml(html) {
  if (!html || typeof html !== 'string') return '';
  const buildPill = ext => {
    const meta = FILE_EXT_META[String(ext || '').toLowerCase()];
    return meta ? `<span class="file-ext-pill ${meta.cls}" aria-hidden="true">${meta.label}</span>` : '';
  };
  const withLinks = html.replace(/<a\b([^>]*href="([^"]*)"[^>]*)>([^<]+)<\/a>/gi, (full, attrs, href, text) => {
    if (attrs.includes('file-link-enhanced') || text.includes('file-ext-pill')) return full;
    const isFileHref = /^file:\/\//i.test(href) || /\/api\/(?:sessions|t3\/threads)\/[^/]+\/(?:preview|local-image)/i.test(href);
    const trimmed = text.trim();
    const extMatch = trimmed.match(/\.([a-z0-9]{1,5})(?:#L\d+(?:-L?\d+)?)?$/i);
    if (!extMatch) return full;
    const pill = buildPill(extMatch[1]);
    if (!pill) return full;
    if (!isFileHref && !/^[A-Za-z0-9_.\-/\\]+\.[a-z0-9]{1,5}(?:#L\d+(?:-L?\d+)?)?$/i.test(trimmed)) return full;
    const nextAttrs = attrs.includes('class="')
      ? attrs.replace('class="', 'class="file-link-enhanced ')
      : `${attrs} class="file-link-enhanced"`;
    return `<a${nextAttrs}>${pill}${text}</a>`;
  });
  // Enhance standalone inline <code>filename.ext</code> outside <pre> blocks.
  const parts = withLinks.split(/(<pre\b[\s\S]*?<\/pre>)/gi);
  for (let i = 0; i < parts.length; i++) {
    if (i % 2 === 1) continue;
    parts[i] = parts[i].replace(/<code(?:\s+class="([^"]*)")?>([^<]+)<\/code>/gi, (full, cls = '', text) => {
      if (cls.includes('file-code-enhanced') || text.includes('file-ext-pill')) return full;
      const trimmed = text.trim();
      if (!/^[A-Za-z0-9_.\-/\\]+\.[a-z0-9]{1,5}(?:#L\d+(?:-L?\d+)?)?(?::\d+(?:-\d+)?)?$/i.test(trimmed)) return full;
      const extMatch = trimmed.match(/\.([a-z0-9]{1,5})(?:[#:]\S*)?$/i);
      if (!extMatch) return full;
      const pill = buildPill(extMatch[1]);
      if (!pill) return full;
      const nextCls = cls ? `${cls} file-code-enhanced` : 'file-code-enhanced';
      return `<code class="${nextCls}">${pill}${text}</code>`;
    });
  }
  return parts.join('');
}

export function renderUnifiedDiffHtml(diffText, escapeFn) {
  const esc = escapeFn || (s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
  const raw = String(diffText || '');
  if (!raw.trim()) return '<div class="muted diff-empty">当前没有可显示的文本差异。</div>';
  const lines = raw.split(/\r?\n/);
  const rows = [];
  for (const line of lines) {
    let cls = 'diff-line-ctx';
    if (line.startsWith('diff --git ') || line.startsWith('index ') || line.startsWith('new file mode ') || line.startsWith('deleted file mode ') || line.startsWith('--- ') || line.startsWith('+++ ')) {
      cls = 'diff-line-file';
    } else if (line.startsWith('@@')) {
      cls = 'diff-line-hunk';
    } else if (line.startsWith('+')) {
      cls = 'diff-line-add';
    } else if (line.startsWith('-')) {
      cls = 'diff-line-del';
    }
    rows.push(`<div class="diff-line ${cls}">${esc(line || ' ')}</div>`);
  }
  return `<div class="diff-code">${rows.join('')}</div>`;
}
