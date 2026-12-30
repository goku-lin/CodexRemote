import { escapeHtml } from './project-badge.js';
import { HAMMER_ICON_SVG, CHEVRON_DOWN_SVG, groupT3ItemsIntoTurns } from './t3-timeline.js';

export const QUOTE_ICON_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/><path d="M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"/></svg>';
export const PENCIL_ICON_SVG = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
export const SIDECHAT_ICON_SVG = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';

const SIDECHAT_WIDTH_KEY = 'codex-relay-sidechat-width';
const HIGHLIGHT_NAME = 'codex-cite-active';
const SAVED_HIGHLIGHT_NAME = 'codex-cite-saved';
const FLASH_HIGHLIGHT_NAME = 'codex-cite-flash';
let flashHighlightTimer = null;
const MAX_SC_ATTACHMENTS = 4;
const MAX_SC_IMAGE_BYTES = 10 * 1024 * 1024;

function randomId() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `cite-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function truncateCitationLabel(text, max = 38) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max - 1)}…`;
}

export function serializeCitationsIntoPrompt(citations, userText = '') {
  const list = Array.isArray(citations) ? citations : [];
  const blocks = [];
  for (const item of list) {
    if (!item) continue;
    if (item.kind === 'sidechat') {
      const title = String(item.title || 'Side chat').replace(/\r?\n/g, ' ').trim();
      const summaryLines = String(item.summary || '').trim().split(/\r?\n/);
      const quoted = summaryLines.filter(Boolean).map(l => `> ${l}`).join('\n');
      blocks.push(`> 💬 侧聊「${title}」上下文：${quoted ? `\n${quoted}` : ''}`);
    } else {
      const raw = String(item.text || '').trim();
      if (!raw) continue;
      const lines = raw.split(/\r?\n/);
      const quoted = lines.map((line, i) => (i === 0 ? `> ❞ ${line}` : `> ${line}`)).join('\n');
      const note = String(item.comment || '').trim();
      blocks.push(note ? `${quoted}\n批注：${note}` : quoted);
    }
  }
  const body = String(userText ?? '').trim();
  if (!blocks.length) return body;
  return body ? `${blocks.join('\n\n')}\n\n${body}` : blocks.join('\n\n');
}

export function parseSentCitations(rawText) {
  const text = String(rawText ?? '').replace(/\r\n?/g, '\n');
  const citations = [];
  let rest = text.replace(/^\n+/, '').replace(/^\[侧聊上下文：[^\]]*\]\s*\n*/, '');

  while (rest.length) {
    // 1. Leading quote citation: "> ❞ ..." optionally followed by "\n批注：..."
    if (rest.startsWith('> ❞ ')) {
      const lines = rest.split('\n');
      const quotedLines = [lines[0].slice(4)];
      let idx = 1;
      while (idx < lines.length && lines[idx].startsWith('> ')) {
        quotedLines.push(lines[idx].slice(2));
        idx++;
      }
      let comment = '';
      if (idx < lines.length && lines[idx].startsWith('批注：')) {
        comment = lines[idx].slice(3).trim();
        idx++;
      }
      while (idx < lines.length && lines[idx].trim() === '') idx++;
      citations.push({
        kind: 'quote',
        text: quotedLines.join('\n').trim(),
        comment
      });
      rest = lines.slice(idx).join('\n');
      continue;
    }

    // 2. Leading side chat reference: "> 💬 侧聊「...」上下文："
    const sideMatch = rest.match(/^> 💬 侧聊「([^」\n]+)」上下文：(?:\n|$)/);
    if (sideMatch) {
      const lines = rest.split('\n');
      const summaryLines = [];
      let idx = 1;
      while (idx < lines.length && lines[idx].startsWith('> ')) {
        summaryLines.push(lines[idx].slice(2));
        idx++;
      }
      while (idx < lines.length && lines[idx].trim() === '') idx++;
      citations.push({
        kind: 'sidechat',
        title: sideMatch[1].trim(),
        summary: summaryLines.join('\n').trim()
      });
      rest = lines.slice(idx).join('\n');
      continue;
    }
    break;
  }

  return { citations, body: rest };
}

export function renderCitationChipsHtml(citations, { editable = true } = {}) {
  const list = Array.isArray(citations) ? citations : [];
  if (!list.length) return '';
  return list.map(item => {
    const id = escapeHtml(item.id || '');
    if (item.kind === 'sidechat') {
      const title = truncateCitationLabel(item.title || 'Side chat', 30);
      return `<span class="t3-cite-chip is-sidechat-ref" data-cite-id="${id}">`
        + `<span class="t3-cite-icon" aria-hidden="true">${SIDECHAT_ICON_SVG}</span>`
        + `<span class="t3-cite-text" title="${escapeHtml(item.title || 'Side chat')}">${escapeHtml(title)}</span>`
        + `${editable ? `<button type="button" class="t3-cite-rm" data-cite-rm="${id}" aria-label="移除侧聊引用" title="移除">×</button>` : ''}`
        + `</span>`;
    }
    const label = truncateCitationLabel(item.text || '', 36);
    const note = String(item.comment || '').trim();
    const noteHtml = note ? `<span class="t3-cite-note-tag" title="${escapeHtml(note)}">${escapeHtml(truncateCitationLabel(note, 18))}</span>` : '';
    const fullTip = note ? `${item.text}\n批注：${note}` : String(item.text || '');
    return `<span class="t3-cite-chip" data-cite-id="${id}">`
      + `<span class="t3-cite-icon" aria-hidden="true">${QUOTE_ICON_SVG}</span>`
      + `<button type="button" class="t3-cite-text" data-cite-jump="${id}" title="${escapeHtml(fullTip)}">${escapeHtml(label)}</button>`
      + noteHtml
      + `${editable ? `<button type="button" class="t3-cite-edit" data-cite-edit="${id}" aria-label="编辑批注" title="编辑批注">${PENCIL_ICON_SVG}</button>` : ''}`
      + `${editable ? `<button type="button" class="t3-cite-rm" data-cite-rm="${id}" aria-label="移除引用" title="移除">×</button>` : ''}`
      + `</span>`;
  }).join('');
}

export function renderSentCitationsHtml(rawText, renderBodyFn = s => escapeHtml(s)) {
  const { citations, body } = parseSentCitations(rawText);
  if (!citations.length) return renderBodyFn(rawText);
  const chipsHtml = citations.map(cite => {
    if (cite.kind === 'sidechat') {
      const label = truncateCitationLabel(cite.title || 'Side chat', 32);
      const detail = cite.summary ? `<div class="t3-sent-cite-body">${escapeHtml(cite.summary)}</div>` : '';
      return `<details class="t3-sent-cite is-sidechat-ref"><summary><span class="t3-cite-icon" aria-hidden="true">${SIDECHAT_ICON_SVG}</span><span class="t3-sent-cite-label">${escapeHtml(label)}</span></summary>${detail}</details>`;
    }
    const label = truncateCitationLabel(cite.text || '', 40);
    const noteHtml = cite.comment ? `<div class="t3-sent-cite-note">批注：${escapeHtml(cite.comment)}</div>` : '';
    return `<details class="t3-sent-cite"><summary><span class="t3-cite-icon" aria-hidden="true">${QUOTE_ICON_SVG}</span><span class="t3-sent-cite-label">${escapeHtml(label)}</span>${cite.comment ? `<span class="t3-cite-note-tag">${escapeHtml(truncateCitationLabel(cite.comment, 16))}</span>` : ''}</summary><div class="t3-sent-cite-body">${escapeHtml(cite.text || '')}${noteHtml}</div></details>`;
  }).join('');
  const bodyHtml = body ? `<div class="t3-sent-body">${renderBodyFn(body)}</div>` : '';
  return `<div class="t3-sent-cites">${chipsHtml}</div>${bodyHtml}`;
}

function findTextRangeInRoot(rootEl, needle, scopeNodeKey = '') {
  const raw = String(needle || '').trim();
  if (!rootEl || !raw) return null;
  const scopes = [];
  if (scopeNodeKey && typeof CSS?.escape === 'function') {
    const scoped = rootEl.querySelector(`[data-node-key="${CSS.escape(scopeNodeKey)}"]`);
    if (scoped) scopes.push(scoped);
  }
  scopes.push(rootEl);

  const normalizeWithMap = str => {
    let norm = '';
    const map = [];
    let prevSpace = false;
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (/\s/.test(ch)) {
        if (!prevSpace && norm.length) {
          norm += ' ';
          map.push(i);
          prevSpace = true;
        }
      } else {
        norm += ch;
        map.push(i);
        prevSpace = false;
      }
    }
    return { norm, map };
  };

  const normNeedle = raw.replace(/\s+/g, ' ').trim();
  const candidates = [raw];
  if (normNeedle && normNeedle !== raw) candidates.push(normNeedle);
  if (normNeedle.length > 80) candidates.push(normNeedle.slice(0, 80).trim());

  for (const scope of scopes) {
    const nodes = [];
    let combined = '';
    const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        const parent = node.parentElement;
        if (!parent || !node.nodeValue) return NodeFilter.FILTER_REJECT;
        if (parent.closest('.composer, button, .t3-sent-cites, .history-divider, summary, .file-ext-pill')) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    let current;
    while ((current = walker.nextNode())) {
      const start = combined.length;
      combined += current.nodeValue;
      nodes.push({ node: current, start, end: combined.length });
    }
    if (!nodes.length) continue;

    const toDomPos = offset => {
      for (const entry of nodes) {
        if (offset <= entry.end) return { node: entry.node, offset: Math.max(0, offset - entry.start) };
      }
      const last = nodes[nodes.length - 1];
      return { node: last.node, offset: last.node.nodeValue.length };
    };

    const makeRange = (startIdx, endIdx) => {
      const a = toDomPos(startIdx);
      const b = toDomPos(endIdx);
      const r = document.createRange();
      r.setStart(a.node, a.offset);
      r.setEnd(b.node, b.offset);
      return r;
    };

    // 1. Exact match
    const exactIdx = combined.indexOf(raw);
    if (exactIdx >= 0) return makeRange(exactIdx, exactIdx + raw.length);

    // 2. Whitespace-normalized match (full, then first 80 chars)
    const { norm, map } = normalizeWithMap(combined);
    for (const c of candidates) {
      const n = c.replace(/\s+/g, ' ').trim();
      if (!n) continue;
      const idx = norm.indexOf(n);
      if (idx >= 0) {
        const startIdx = map[idx];
        const lastIdx = map[Math.min(map.length - 1, idx + n.length - 1)];
        return makeRange(startIdx, lastIdx + 1);
      }
    }
  }
  return null;
}

const PROSE_SKIP_SELECTOR = 'summary, .process-icon, .process-item-icon, .file-ext-pill, button, .t3-sent-cites, .turn-live, .turn-timing, .history-divider, .user-message-actions, .message-copy-action, .composer';

export function splitRangeToProseRanges(range) {
  if (!range || range.collapsed) return [];
  const doc = range.startContainer?.ownerDocument || globalThis.document;
  if (!doc) return [range];
  if (range.commonAncestorContainer?.nodeType === 3) {
    const parent = range.commonAncestorContainer.parentElement;
    if (parent?.closest?.(PROSE_SKIP_SELECTOR)) return [];
    const sub = doc.createRange();
    sub.setStart(range.startContainer, range.startOffset);
    sub.setEnd(range.endContainer, range.endOffset);
    return sub.collapsed ? [] : [sub];
  }
  const root = range.commonAncestorContainer;
  if (!root || !doc.createTreeWalker) return [range];
  const out = [];
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || !node.nodeValue) return NodeFilter.FILTER_REJECT;
      if (parent.closest?.(PROSE_SKIP_SELECTOR)) return NodeFilter.FILTER_REJECT;
      try {
        if (typeof range.intersectsNode === 'function' && !range.intersectsNode(node)) {
          return NodeFilter.FILTER_REJECT;
        }
      } catch { /* ignore */ }
      return NodeFilter.FILTER_ACCEPT;
    }
  });
  let node;
  while ((node = walker.nextNode())) {
    const len = node.nodeValue.length;
    const startOffset = node === range.startContainer ? Math.max(0, Math.min(len, range.startOffset)) : 0;
    const endOffset = node === range.endContainer ? Math.max(0, Math.min(len, range.endOffset)) : len;
    if (endOffset > startOffset) {
      const sub = doc.createRange();
      sub.setStart(node, startOffset);
      sub.setEnd(node, endOffset);
      out.push(sub);
    }
  }
  return out;
}

export function syncCitationHighlights(rootEl, citations, { flashText = '', flashNodeKey = '', flashMs = 1600 } = {}) {
  const highlights = globalThis.CSS?.highlights;
  if (!highlights || typeof globalThis.Highlight !== 'function') return false;
  if (!rootEl) {
    try { highlights.delete(SAVED_HIGHLIGHT_NAME); } catch { /* ignore */ }
    return false;
  }
  const list = Array.isArray(citations) ? citations : [];
  const savedRanges = [];
  for (const cite of list) {
    if (!cite || cite.kind === 'sidechat' || !cite.text) continue;
    const range = findTextRangeInRoot(rootEl, cite.text, cite.nodeKey || '');
    if (range) savedRanges.push(...splitRangeToProseRanges(range));
  }
  try {
    if (savedRanges.length) {
      const hl = new globalThis.Highlight(...savedRanges);
      hl.priority = 1;
      highlights.set(SAVED_HIGHLIGHT_NAME, hl);
    } else {
      highlights.delete(SAVED_HIGHLIGHT_NAME);
    }
  } catch { /* ignore */ }

  if (!flashText) return savedRanges.length > 0;
  const targetRange = findTextRangeInRoot(rootEl, flashText, flashNodeKey);
  if (!targetRange) return false;
  const flashRanges = splitRangeToProseRanges(targetRange);
  if (!flashRanges.length) return false;
  try {
    const first = flashRanges[0];
    const el = first.startContainer?.nodeType === 1
      ? first.startContainer
      : first.startContainer?.parentElement;
    el?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    if (flashHighlightTimer) clearTimeout(flashHighlightTimer);
    const fhl = new globalThis.Highlight(...flashRanges);
    fhl.priority = 3;
    highlights.set(FLASH_HIGHLIGHT_NAME, fhl);
    flashHighlightTimer = setTimeout(() => {
      try { highlights.delete(FLASH_HIGHLIGHT_NAME); } catch { /* ignore */ }
      flashHighlightTimer = null;
    }, flashMs);
    return true;
  } catch {
    return false;
  }
}

export function createCitationNotePopover() {
  const popover = document.getElementById('citationNotePopover');
  const input = document.getElementById('citationNoteInput');
  const cancelBtn = document.getElementById('citationNoteCancelBtn');
  const saveBtn = document.getElementById('citationNoteSaveBtn');
  const sendBtn = document.getElementById('citationNoteSendBtn');
  if (!popover || !input) {
    return {
      open({ onSave } = {}) { onSave?.(''); },
      close() {}
    };
  }

  let current = null;

  const clearHighlight = () => {
    try {
      if (globalThis.CSS?.highlights) globalThis.CSS.highlights.delete(HIGHLIGHT_NAME);
    } catch { /* unsupported */ }
  };

  const setHighlight = range => {
    clearHighlight();
    if (!range) return;
    const proseRanges = splitRangeToProseRanges(range);
    if (!proseRanges.length) return;
    try {
      if (globalThis.CSS?.highlights && typeof globalThis.Highlight === 'function') {
        const hl = new globalThis.Highlight(...proseRanges);
        hl.priority = 2;
        globalThis.CSS.highlights.set(HIGHLIGHT_NAME, hl);
      }
    } catch { /* unsupported */ }
  };

  const positionAt = rect => {
    const popRect = popover.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const base = rect || { left: vw / 2 - 120, top: vh / 2 - 80, width: 240, bottom: vh / 2 - 50 };
    let left = base.left;
    left = Math.max(12, Math.min(vw - popRect.width - 12, left));
    let top = base.top - popRect.height - 10;
    if (top < 54) top = Math.min(vh - popRect.height - 12, (base.bottom || base.top + 20) + 10);
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  };

  const close = () => {
    popover.classList.add('hidden');
    clearHighlight();
    current = null;
  };

  const triggerSave = () => {
    if (!current) return;
    const fn = current.onSave;
    const comment = input.value.trim();
    close();
    fn?.(comment);
  };

  const triggerCancel = () => {
    if (!current) return;
    const fn = current.onCancel;
    close();
    fn?.();
  };

  const triggerDismiss = () => {
    if (!current) return;
    const comment = input.value.trim();
    const fn = current.onDismiss || current.onSave;
    close();
    fn?.(comment);
  };

  const triggerSend = () => {
    if (!current || !current.allowSend) return;
    const fn = current.onSend;
    const comment = input.value.trim();
    close();
    fn?.(comment);
  };

  cancelBtn?.addEventListener('click', triggerCancel);
  saveBtn?.addEventListener('click', triggerSave);
  sendBtn?.addEventListener('click', triggerSend);

  input.addEventListener('input', () => {
    current?.onDraftChange?.(input.value.trim());
  });

  input.addEventListener('keydown', event => {
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      triggerCancel();
      return;
    }
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      triggerSend();
      return;
    }
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      triggerSave();
    }
  });

  document.addEventListener('pointerdown', event => {
    if (!current || popover.classList.contains('hidden')) return;
    if (popover.contains(event.target)) return;
    if (event.target.closest?.('#selectionPopover')) return;
    // Never preventDefault here so clicking directly into #promptInput focuses it while keeping the citation.
    triggerDismiss();
  });

  return {
    open({ rect, range, initialComment = '', allowSend = true, onSave, onSend, onCancel, onDismiss, onDraftChange } = {}) {
      current = { onSave, onSend, onCancel, onDismiss, onDraftChange, allowSend: Boolean(allowSend && onSend) };
      if (sendBtn) sendBtn.hidden = !current.allowSend;
      input.value = String(initialComment || '');
      popover.classList.remove('hidden');
      setHighlight(range || null);
      requestAnimationFrame(() => {
        positionAt(rect);
        input.focus();
        input.selectionStart = input.selectionEnd = input.value.length;
      });
    },
    close
  };
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

function buildSideChatSummary(messages) {
  const parts = [];
  for (const m of messages || []) {
    if (!m?.text) continue;
    const prefix = m.role === 'user' ? 'Q' : 'A';
    const text = String(m.text).replace(/\s+/g, ' ').trim();
    if (!text) continue;
    parts.push(`${prefix}: ${text.slice(0, 360)}`);
  }
  const joined = parts.slice(-6).join('\n');
  return joined.length > 1200 ? `${joined.slice(0, 1199)}…` : joined;
}

export function createSideChatController({
  api,
  renderT3Markdown,
  renderCodexMarkdown,
  renderCodexTimeline,
  getParentContext,
  loadCodexSideChat,
  createCodexSideChat,
  sendCodexSideChatTurn,
  stopCodexSideChat,
  deleteCodexSideChat,
  addSideChatToMainComposer,
  openThreadInMain,
  openSessionInMain,
  onRelationsChanged,
  onBeforeOpen,
  openCitationNote,
  storage = globalThis.localStorage
} = {}) {
  const get = id => document.getElementById(id);
  const appEl = get('app');
  const paneEl = get('sideChatPane');
  const resizeEl = get('sideChatResize');
  const toggleBtn = get('toggleSideChatBtn');
  const countBadge = get('sideChatCountBadge');
  const tabsEl = get('sideChatTabs');
  const addTabBtn = get('sideChatAddTabBtn');
  const popoutBtn = get('sideChatPopoutBtn');
  const closeTopBtn = get('sideChatCloseTopBtn');
  const titleEl = get('sideChatTitle');
  const addToMainBtn = get('sideChatAddToMainBtn');
  const deleteBtn = get('sideChatDeleteBtn');
  const closeBtn = get('sideChatCloseBtn');
  const messagesEl = get('sideChatMessages');
  const citeTrayEl = get('sideChatCitationTray');
  const attTrayEl = get('sideChatAttachmentTray');
  const inputEl = get('sideChatInput');
  const attachBtn = get('sideChatAttachBtn');
  const fileInputEl = get('sideChatImageInput');
  const modelLabelEl = get('sideChatModelLabel');
  const stopBtn = get('sideChatStopBtn');
  const sendBtn = get('sideChatSendBtn');
  const errorEl = get('sideChatError');

  const state = {
    open: false,
    mode: 'codex',
    parentId: null,
    parentTitle: '',
    parentSnippet: '',
    groups: new Map(), // `${mode}:${parentId}` -> { tabs: [], activeTabId: null }
    sending: false,
    eventSource: null,
    eventThreadId: null,
    deltaRaf: null,
    dirtyDeltaIds: new Set(),
    openWorkKeys: new Set(),
    closedWorkKeys: new Set(),
    openGroupKeys: new Set()
  };

  // Restore persisted width
  try {
    const w = Number(storage?.getItem(SIDECHAT_WIDTH_KEY));
    if (Number.isFinite(w) && w >= 300 && w <= 720) {
      document.documentElement.style.setProperty('--sidechat-width', `${w}px`);
    }
  } catch { /* ignore */ }

  // Resizable splitter
  if (resizeEl && paneEl) {
    resizeEl.addEventListener('pointerdown', ev => {
      if (ev.button !== 0 || !state.open) return;
      ev.preventDefault();
      const startX = ev.clientX;
      const startWidth = paneEl.getBoundingClientRect().width || 420;
      resizeEl.setPointerCapture?.(ev.pointerId);
      resizeEl.classList.add('dragging');
      document.body.classList.add('is-resizing');
      const onMove = mv => {
        const next = Math.max(300, Math.min(720, Math.round(startWidth + (startX - mv.clientX))));
        document.documentElement.style.setProperty('--sidechat-width', `${next}px`);
      };
      const onUp = () => {
        resizeEl.classList.remove('dragging');
        document.body.classList.remove('is-resizing');
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        try {
          const finalW = Math.round(paneEl.getBoundingClientRect().width);
          if (finalW >= 300) storage?.setItem(SIDECHAT_WIDTH_KEY, String(finalW));
        } catch { /* ignore */ }
      };
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
    });
  }

  function groupKey(mode = state.mode, parentId = state.parentId) {
    return parentId ? `${mode}:${parentId}` : null;
  }

  function getGroup(create = false) {
    const key = groupKey();
    if (!key) return null;
    let g = state.groups.get(key);
    if (!g && create) {
      g = { tabs: [], activeTabId: null };
      state.groups.set(key, g);
    }
    return g || null;
  }

  function getActiveTab() {
    const g = getGroup();
    if (!g) return null;
    return g.tabs.find(t => t.id === g.activeTabId) || g.tabs[0] || null;
  }

  function mergeRemoteSideChats(remoteList) {
    const g = getGroup(true);
    if (!g) return;
    const list = Array.isArray(remoteList) ? remoteList : [];
    const byId = new Map(list.map(it => [it.id, it]));
    const nextTabs = [];
    const seen = new Set();
    for (const tab of g.tabs) {
      if (tab.isDraft) {
        nextTabs.push(tab);
        seen.add(tab.id);
      } else if (byId.has(tab.id)) {
        const remote = byId.get(tab.id);
        tab.title = remote.title || tab.title || 'Side chat';
        tab.status = remote.status || tab.status || 'completed';
        nextTabs.push(tab);
        seen.add(tab.id);
      }
    }
    for (const remote of list) {
      if (seen.has(remote.id)) continue;
      nextTabs.push({
        id: remote.id,
        isDraft: false,
        title: remote.title || 'Side chat',
        status: remote.status || 'completed',
        citations: [],
        attachments: [],
        draftText: '',
        projection: null,
        codexItems: null
      });
    }
    g.tabs = nextTabs;
    if (g.activeTabId && !g.tabs.some(t => t.id === g.activeTabId)) {
      g.activeTabId = g.tabs[0]?.id || null;
    }
  }

  function updateBadge() {
    if (!countBadge) return;
    const g = getGroup();
    const n = g ? g.tabs.filter(t => !t.isDraft).length : 0;
    countBadge.textContent = String(n);
    countBadge.classList.toggle('hidden', n === 0);
  }

  function setPaneVisible(visible) {
    const nextOpen = Boolean(visible && state.parentId);
    if (nextOpen && !state.open) onBeforeOpen?.();
    state.open = nextOpen;
    appEl?.classList.toggle('sidechat-open', state.open);
    paneEl?.classList.toggle('hidden', !state.open);
    resizeEl?.classList.toggle('hidden', !state.open);
    toggleBtn?.setAttribute('aria-expanded', String(state.open));
    toggleBtn?.classList.toggle('is-open', state.open);
    if (!state.open) disconnectEventStream();
  }

  function disconnectEventStream() {
    if (state.eventSource) {
      state.eventSource.close();
      state.eventSource = null;
      state.eventThreadId = null;
    }
  }

  function scheduleDeltaFlush() {
    if (state.deltaRaf) return;
    state.deltaRaf = requestAnimationFrame(() => {
      state.deltaRaf = null;
      const tab = getActiveTab();
      if (!messagesEl || !tab?.projection) return;
      const nearBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 100;
      for (const id of state.dirtyDeltaIds) {
        const item = (tab.projection.items || []).find(it => it.id === id || it.messageId === id);
        if (!item) continue;
        const bubble = messagesEl.querySelector(`[data-sc-bubble="${CSS.escape(item.id)}"]`);
        if (bubble) bubble.innerHTML = renderT3Markdown(item.text, tab.id);
      }
      state.dirtyDeltaIds.clear();
      if (nearBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
    });
  }

  function connectT3SideStream(threadId) {
    if (!state.open || state.mode !== 't3' || !threadId) {
      disconnectEventStream();
      return;
    }
    if (state.eventSource && state.eventThreadId === threadId) return;
    disconnectEventStream();
    const tab = getActiveTab();
    const qs = new URLSearchParams({ threadId, skipShell: '1' });
    if (tab?.id === threadId && tab?.projection) {
      qs.set('skipProjection', '1');
      if (tab.projection.projectionSig) qs.set('projSig', tab.projection.projectionSig);
    }
    const es = new EventSource(`/api/t3/events?${qs.toString()}`);
    state.eventSource = es;
    state.eventThreadId = threadId;
    es.addEventListener('t3_projection', event => {
      try {
        const proj = JSON.parse(event.data);
        const tab = getActiveTab();
        if (!tab || tab.id !== proj?.thread?.id) return;
        tab.projection = proj;
        tab.title = proj.thread.title || tab.title;
        tab.status = proj.thread.status || tab.status;
        renderTabsAndHeader();
        renderMessages();
        updateComposerControls();
      } catch { /* ignore */ }
    });
    es.addEventListener('t3_delta', event => {
      try {
        const delta = JSON.parse(event.data);
        const tab = getActiveTab();
        if (!tab || tab.id !== delta.threadId || !tab.projection) return;
        const items = tab.projection.items || (tab.projection.items = []);
        let target = items.find(it => it.id === delta.id || (delta.mirrorItemId && it.id === delta.mirrorItemId) || (delta.target === 'message' && it.messageId === delta.id));
        if (!target && delta.target === 'message') {
          target = { id: delta.mirrorItemId || delta.id, messageId: delta.id, type: 'assistant_message', text: '', streaming: !delta.done, status: delta.done ? 'completed' : 'running' };
          items.push(target);
          renderMessages();
        }
        if (!target) return;
        const base = target.text || '';
        target.text = delta.offset <= base.length ? base.slice(0, delta.offset) + delta.chunk : base + delta.chunk;
        target.streaming = !delta.done;
        state.dirtyDeltaIds.add(target.id);
        scheduleDeltaFlush();
      } catch { /* ignore */ }
    });
  }

  function autoResizeInput() {
    if (!inputEl) return;
    inputEl.style.height = 'auto';
    inputEl.style.height = `${Math.min(inputEl.scrollHeight, 140)}px`;
  }

  function tabIsRunning(tab) {
    if (!tab || tab.isDraft) return false;
    if (state.mode === 't3') {
      const th = tab.projection?.thread;
      return Boolean(th?.status === 'running' || th?.activeRunId || tab.status === 'running');
    }
    return ['running', 'starting', 'interrupting'].includes(tab.status);
  }

  function tabMessageSummaryList(tab) {
    if (!tab || tab.isDraft) return [];
    if (state.mode === 't3') {
      return (tab.projection?.items || [])
        .filter(it => it.type === 'user_message' || it.type === 'assistant_message')
        .map(it => ({ role: it.type === 'user_message' ? 'user' : 'assistant', text: it.text || '' }));
    }
    return (tab.codexItems || [])
      .filter(it => it.type === 'userMessage' || it.type === 'agentMessage')
      .map(it => ({ role: it.type === 'userMessage' ? 'user' : 'assistant', text: it.text || '' }));
  }

  function renderTabsAndHeader() {
    const g = getGroup();
    const tab = getActiveTab();
    updateBadge();
    if (tabsEl) {
      tabsEl.innerHTML = (g?.tabs || []).map(t => {
        const active = tab && t.id === tab.id;
        const running = tabIsRunning(t);
        return `<button type="button" class="sc-tab${active ? ' active' : ''}${running ? ' is-running' : ''}" data-sc-tab="${escapeHtml(t.id)}" title="${escapeHtml(t.title || 'Side chat')}"><span class="sc-tab-icon" aria-hidden="true">${SIDECHAT_ICON_SVG}</span><span>${escapeHtml(truncateCitationLabel(t.title || 'Side chat', 20))}</span></button>`;
      }).join('');
    }
    if (titleEl) titleEl.textContent = tab?.title || 'Side chat';
    const hasMessages = tabMessageSummaryList(tab).length > 0;
    if (addToMainBtn) {
      addToMainBtn.disabled = !hasMessages;
      addToMainBtn.title = hasMessages ? '将这条侧聊的要点添加到主对话输入框' : '发送第一条消息后可添加到主对话';
    }
    if (popoutBtn) popoutBtn.disabled = !tab || tab.isDraft;
    if (deleteBtn) deleteBtn.disabled = !tab;
  }

  function renderTrays() {
    const tab = getActiveTab();
    if (citeTrayEl) {
      const cites = tab?.citations || [];
      citeTrayEl.classList.toggle('hidden', !cites.length);
      citeTrayEl.innerHTML = cites.length ? renderCitationChipsHtml(cites) : '';
    }
    if (attTrayEl) {
      const atts = tab?.attachments || [];
      attTrayEl.classList.toggle('hidden', !atts.length);
      attTrayEl.innerHTML = atts.map((a, i) => `<div class="t3-att-chip"><img src="${escapeHtml(a.dataUrl)}" alt="${escapeHtml(a.name)}" /><span>${escapeHtml(a.name)}</span><button type="button" data-sc-rm-att="${i}" aria-label="移除图片">×</button></div>`).join('');
    }
  }

  function updateComposerControls() {
    const tab = getActiveTab();
    const ctx = getParentContext?.();
    if (modelLabelEl) modelLabelEl.textContent = ctx?.modelLabel || (state.mode === 't3' ? 'T3' : 'Codex');
    const running = tabIsRunning(tab);
    const hasContent = Boolean((inputEl?.value || '').trim() || tab?.citations?.length || tab?.attachments?.length);
    if (stopBtn) stopBtn.hidden = !running;
    if (sendBtn) {
      sendBtn.hidden = running && !hasContent;
      sendBtn.disabled = !hasContent || state.sending || !state.parentId;
    }
  }

  function renderMessages() {
    if (!messagesEl) return;
    const tab = getActiveTab();
    const ctxAnchor = `<div class="sc-context-anchor"><span class="sc-ctx-icon" aria-hidden="true">${SIDECHAT_ICON_SVG}</span><span>上下文来自 <strong>${escapeHtml(state.parentTitle || '主对话')}</strong></span></div>`;
    if (!tab) {
      messagesEl.innerHTML = `${ctxAnchor}<div class="sc-empty muted">点击上方 ＋ 或划词选择「在侧聊中提问」，在右侧独立讨论旁支问题。</div>`;
      return;
    }
    if (tab.isDraft) {
      messagesEl.innerHTML = `${ctxAnchor}<div class="sc-empty muted">不会打断左侧主对话，发送后将保留为一条独立侧聊。</div>`;
      return;
    }

    const nearBottom = messagesEl.scrollHeight - messagesEl.scrollTop - messagesEl.clientHeight < 100;
    if (state.mode === 't3') {
      const items = tab.projection?.items || [];
      if (!items.length) {
        messagesEl.innerHTML = `${ctxAnchor}<div class="sc-empty muted">${tab.loading ? '正在加载侧聊…' : '暂无消息'}</div>`;
        return;
      }
      const turns = groupT3ItemsIntoTurns(items, tab.projection?.runs || [], tab.projection?.thread);
      const html = turns.map(turn => {
        const parts = [];
        if (turn.user) {
          const u = turn.user;
          parts.push(`<div class="message you t3-user-msg sc-msg"><div class="message-body"><div class="bubble">${renderSentCitationsHtml(u.text || '', s => escapeHtml(s))}</div></div></div>`);
        }
        if (turn.workRows.length) {
          const wKey = `sc:${tab.id}:w:${turn.id}`;
          const open = state.openWorkKeys.has(wKey) ? true : state.closedWorkKeys.has(wKey) ? false : turn.running;
          const rows = turn.workRows.map(row => {
            if (row.type === 'work_group') {
              return `<div class="sc-work-line"><span class="process-icon" aria-hidden="true">${HAMMER_ICON_SVG}</span><span>${escapeHtml(row.summary)}</span></div>`;
            }
            if (row.type === 'assistant_note') {
              return `<div class="t3-interleaved-note markdown" data-sc-bubble="${escapeHtml(row.item.id)}">${renderT3Markdown(row.item.text, tab.id)}</div>`;
            }
            return '';
          }).filter(Boolean).join('');
          if (rows) {
            parts.push(`<details class="t3-work-toggle" data-sc-wkey="${escapeHtml(wKey)}"${open ? ' open' : ''}><summary><span class="t3-work-label">${escapeHtml(turn.workHeaderLabel)}</span><span class="t3-work-chevron" aria-hidden="true">${CHEVRON_DOWN_SVG}</span></summary><div class="t3-work-body">${rows}</div></details>`);
          }
        }
        if (turn.finalAssistant) {
          const a = turn.finalAssistant;
          parts.push(`<div class="message assistant t3-asst-msg sc-msg"><div class="message-body"><div class="bubble markdown" data-sc-bubble="${escapeHtml(a.id)}">${renderT3Markdown(a.text, tab.id)}</div></div></div>`);
        }
        return `<section class="sc-turn">${parts.join('')}</section>`;
      }).join('');
      messagesEl.innerHTML = ctxAnchor + html;
    } else {
      const allItems = tab.codexItems || [];
      if (!allItems.length) {
        messagesEl.innerHTML = `${ctxAnchor}<div class="sc-empty muted">${tab.loading ? '正在加载侧聊…' : '暂无消息'}</div>`;
        return;
      }
      if (typeof renderCodexTimeline === 'function') {
        const rendered = renderCodexTimeline(allItems, tab.status, tab.id, { openWorkKeys: state.openWorkKeys, closedWorkKeys: state.closedWorkKeys });
        messagesEl.innerHTML = rendered ? ctxAnchor + rendered : `${ctxAnchor}<div class="sc-empty muted">暂无消息</div>`;
      } else {
        const items = allItems.filter(it => it.type === 'userMessage' || it.type === 'agentMessage');
        if (!items.length) {
          messagesEl.innerHTML = `${ctxAnchor}<div class="sc-empty muted">${tab.loading ? '正在加载侧聊…' : '暂无消息'}</div>`;
          return;
        }
        const html = items.map(it => {
          if (it.type === 'userMessage') {
            return `<div class="message you t3-user-msg sc-msg"><div class="message-body"><div class="bubble markdown">${renderSentCitationsHtml(it.text || '', s => renderCodexMarkdown(s))}</div></div></div>`;
          }
          return `<div class="message assistant t3-asst-msg sc-msg"><div class="message-body"><div class="bubble markdown">${renderCodexMarkdown(it.text || '正在生成输出…')}</div></div></div>`;
        }).join('');
        messagesEl.innerHTML = ctxAnchor + html;
      }
    }
    if (nearBottom) messagesEl.scrollTop = messagesEl.scrollHeight;
  }

  function renderAll() {
    renderTabsAndHeader();
    renderTrays();
    renderMessages();
    const tab = getActiveTab();
    if (inputEl && inputEl.value !== (tab?.draftText || '')) {
      inputEl.value = tab?.draftText || '';
      autoResizeInput();
    }
    updateComposerControls();
  }

  async function ensureTabLoaded(tab) {
    if (!tab || tab.isDraft) {
      disconnectEventStream();
      return;
    }
    tab.loading = true;
    renderMessages();
    try {
      if (state.mode === 't3') {
        const proj = await api(`/api/t3/threads/${encodeURIComponent(tab.id)}`);
        tab.projection = proj;
        tab.title = proj?.thread?.title || tab.title;
        tab.status = proj?.thread?.status || tab.status;
        connectT3SideStream(tab.id);
      } else {
        const data = await loadCodexSideChat?.(tab.id);
        if (data) {
          tab.codexItems = data.items || [];
          tab.status = data.status || tab.status;
          if (data.title) tab.title = data.title;
        }
      }
    } catch (err) {
      if (errorEl) errorEl.textContent = err?.message || '加载侧聊失败';
    } finally {
      tab.loading = false;
      if (getActiveTab()?.id === tab.id) {
        renderTabsAndHeader();
        renderMessages();
        updateComposerControls();
      }
    }
  }

  function createOrReuseDraftTab(citationItem = null) {
    const g = getGroup(true);
    if (!g) return null;
    let draft = g.tabs.find(t => t.isDraft);
    if (!draft) {
      draft = {
        id: `draft:${randomId()}`,
        isDraft: true,
        title: 'Side chat',
        status: 'idle',
        citations: [],
        attachments: [],
        draftText: '',
        projection: null,
        codexItems: null
      };
      g.tabs.push(draft);
    }
    if (citationItem) {
      draft.citations.push({
        id: randomId(),
        kind: citationItem.kind || 'quote',
        text: citationItem.text || '',
        comment: citationItem.comment || '',
        nodeKey: citationItem.nodeKey || ''
      });
    }
    g.activeTabId = draft.id;
    return draft;
  }

  async function send() {
    const tab = getActiveTab();
    if (!tab || !state.parentId || state.sending) return;
    const rawText = (inputEl?.value || '').trim();
    const cites = [...(tab.citations || [])];
    const atts = [...(tab.attachments || [])];
    const promptText = serializeCitationsIntoPrompt(cites, rawText);
    if (!promptText && !atts.length) return;

    state.sending = true;
    if (errorEl) errorEl.textContent = '';
    updateComposerControls();
    const shortTitle = truncateCitationLabel(rawText || cites[0]?.text || 'Side chat', 40);
    try {
      if (state.mode === 't3') {
        const ctx = getParentContext?.() || {};
        let targetId = tab.id;
        if (tab.isDraft) {
          const forked = await api(`/api/t3/threads/${encodeURIComponent(state.parentId)}/fork`, {
            method: 'POST',
            body: JSON.stringify({ sideChat: true, title: shortTitle || undefined })
          });
          targetId = forked.threadId;
          tab.id = targetId;
          tab.isDraft = false;
          tab.title = shortTitle || 'Side chat';
          const g = getGroup(true);
          if (g) g.activeTabId = targetId;
          onRelationsChanged?.();
        }
        await api(`/api/t3/threads/${encodeURIComponent(targetId)}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            text: promptText,
            attachments: atts,
            modelSelection: ctx.modelSelection || undefined,
            runtimeMode: ctx.runtimeMode || undefined,
            dispatchMode: 'auto'
          })
        });
        tab.citations = [];
        tab.attachments = [];
        tab.draftText = '';
        if (inputEl) { inputEl.value = ''; autoResizeInput(); }
        renderAll();
        await ensureTabLoaded(tab);
      } else {
        let targetId = tab.id;
        let finalPrompt = promptText;
        if (tab.isDraft) {
          const created = await createCodexSideChat?.(state.parentId, shortTitle);
          if (!created?.id) throw new Error('创建 Codex 侧聊失败');
          targetId = created.id;
          tab.id = targetId;
          tab.isDraft = false;
          tab.title = created.title || shortTitle || 'Side chat';
          tab.codexItems = [];
          const g = getGroup(true);
          if (g) g.activeTabId = targetId;
          const ctxLine = state.parentSnippet ? ` — ${truncateCitationLabel(state.parentSnippet, 140)}` : '';
          finalPrompt = `[侧聊上下文：来自主对话「${state.parentTitle || '主对话'}」${ctxLine}]\n\n${promptText}`;
          onRelationsChanged?.();
        }
        await sendCodexSideChatTurn?.(targetId, finalPrompt, atts);
        tab.citations = [];
        tab.attachments = [];
        tab.draftText = '';
        if (inputEl) { inputEl.value = ''; autoResizeInput(); }
        renderAll();
        await ensureTabLoaded(tab);
      }
    } catch (err) {
      if (errorEl) errorEl.textContent = err?.message || '发送失败';
    } finally {
      state.sending = false;
      updateComposerControls();
    }
  }

  async function addFiles(fileList) {
    const tab = getActiveTab();
    if (!tab) return;
    for (const file of fileList) {
      if (!/^image\/(png|jpeg|webp|gif)$/i.test(file.type)) continue;
      if (file.size > MAX_SC_IMAGE_BYTES || tab.attachments.length >= MAX_SC_ATTACHMENTS) continue;
      const dataUrl = await readFileAsDataUrl(file);
      tab.attachments.push({ name: file.name || 'image.png', mimeType: file.type, sizeBytes: file.size, dataUrl });
    }
    renderTrays();
    updateComposerControls();
  }

  // Event bindings
  toggleBtn?.addEventListener('click', () => {
    if (state.open) {
      setPaneVisible(false);
      return;
    }
    if (!state.parentId) return;
    const g = getGroup(true);
    if (!g.tabs.length) createOrReuseDraftTab(null);
    else if (!g.activeTabId) g.activeTabId = g.tabs[0].id;
    setPaneVisible(true);
    renderAll();
    void ensureTabLoaded(getActiveTab());
    inputEl?.focus();
  });

  addTabBtn?.addEventListener('click', () => {
    if (!state.parentId) return;
    createOrReuseDraftTab(null);
    disconnectEventStream();
    renderAll();
    inputEl?.focus();
  });

  tabsEl?.addEventListener('click', ev => {
    const btn = ev.target.closest('[data-sc-tab]');
    if (!btn) return;
    const g = getGroup();
    if (!g) return;
    const prev = getActiveTab();
    if (prev && inputEl) prev.draftText = inputEl.value;
    g.activeTabId = btn.dataset.scTab;
    if (errorEl) errorEl.textContent = '';
    renderAll();
    void ensureTabLoaded(getActiveTab());
  });

  closeBtn?.addEventListener('click', () => setPaneVisible(false));
  closeTopBtn?.addEventListener('click', () => setPaneVisible(false));

  popoutBtn?.addEventListener('click', () => {
    const tab = getActiveTab();
    if (!tab || tab.isDraft) return;
    const id = tab.id;
    setPaneVisible(false);
    if (state.mode === 't3') openThreadInMain?.(id);
    else openSessionInMain?.(id);
  });

  addToMainBtn?.addEventListener('click', () => {
    const tab = getActiveTab();
    const list = tabMessageSummaryList(tab);
    if (!tab || !list.length) return;
    const summary = buildSideChatSummary(list);
    addSideChatToMainComposer?.({
      kind: 'sidechat',
      sideChatId: tab.id,
      title: tab.title || 'Side chat',
      summary
    });
    const orig = addToMainBtn.textContent;
    addToMainBtn.textContent = '已添加 ✓';
    setTimeout(() => { addToMainBtn.textContent = orig; }, 1200);
  });

  deleteBtn?.addEventListener('click', async () => {
    const g = getGroup();
    const tab = getActiveTab();
    if (!g || !tab) return;
    if (!tab.isDraft) {
      if (!window.confirm(`删除侧聊「${tab.title || 'Side chat'}」？\n这会永久清空这条侧聊记录。`)) return;
      deleteBtn.disabled = true;
      try {
        if (state.mode === 't3') await api(`/api/t3/threads/${encodeURIComponent(tab.id)}`, { method: 'DELETE' });
        else await deleteCodexSideChat?.(tab.id);
      } catch (err) {
        if (errorEl) errorEl.textContent = err?.message || '删除侧聊失败';
        deleteBtn.disabled = false;
        return;
      }
    }
    g.tabs = g.tabs.filter(t => t.id !== tab.id);
    g.activeTabId = g.tabs[0]?.id || null;
    disconnectEventStream();
    onRelationsChanged?.();
    if (!g.tabs.length) {
      setPaneVisible(false);
      updateBadge();
    } else {
      renderAll();
      void ensureTabLoaded(getActiveTab());
    }
  });

  citeTrayEl?.addEventListener('click', ev => {
    const tab = getActiveTab();
    if (!tab) return;
    const rmBtn = ev.target.closest('[data-cite-rm]');
    if (rmBtn) {
      tab.citations = tab.citations.filter(c => c.id !== rmBtn.dataset.citeRm);
      renderTrays();
      updateComposerControls();
      return;
    }
    const editBtn = ev.target.closest('[data-cite-edit]');
    if (editBtn) {
      const cite = tab.citations.find(c => c.id === editBtn.dataset.citeEdit);
      if (!cite) return;
      openCitationNote?.({
        rect: editBtn.getBoundingClientRect(),
        initialComment: cite.comment || '',
        allowSend: false,
        onSave: comment => { cite.comment = comment; renderTrays(); }
      });
    }
  });

  attTrayEl?.addEventListener('click', ev => {
    const rm = ev.target.closest('[data-sc-rm-att]');
    const tab = getActiveTab();
    if (!rm || !tab) return;
    tab.attachments.splice(Number(rm.dataset.scRmAtt), 1);
    renderTrays();
    updateComposerControls();
  });

  attachBtn?.addEventListener('click', () => fileInputEl?.click());
  fileInputEl?.addEventListener('change', async ev => {
    await addFiles([...ev.target.files || []]);
    ev.target.value = '';
  });

  inputEl?.addEventListener('input', () => {
    const tab = getActiveTab();
    if (tab) tab.draftText = inputEl.value;
    autoResizeInput();
    updateComposerControls();
  });
  inputEl?.addEventListener('paste', async ev => {
    const files = [...ev.clipboardData?.files || []].filter(f => f.type.startsWith('image/'));
    if (!files.length) return;
    ev.preventDefault();
    await addFiles(files);
  });
  inputEl?.addEventListener('keydown', ev => {
    if (ev.key === 'Enter' && !ev.shiftKey && !ev.isComposing && !window.matchMedia('(max-width: 650px)').matches) {
      ev.preventDefault();
      void send();
    }
  });

  stopBtn?.addEventListener('click', async () => {
    const tab = getActiveTab();
    if (!tab || tab.isDraft) return;
    try {
      if (state.mode === 't3') await api(`/api/t3/threads/${encodeURIComponent(tab.id)}/stop`, { method: 'POST' });
      else await stopCodexSideChat?.(tab.id);
    } catch (err) {
      if (errorEl) errorEl.textContent = err?.message || '停止失败';
    }
  });

  sendBtn?.addEventListener('click', () => void send());

  messagesEl?.addEventListener('toggle', ev => {
    const det = ev.target;
    if (det?.tagName !== 'DETAILS' || !det.dataset.scWkey) return;
    if (det.open) { state.openWorkKeys.add(det.dataset.scWkey); state.closedWorkKeys.delete(det.dataset.scWkey); }
    else { state.closedWorkKeys.add(det.dataset.scWkey); state.openWorkKeys.delete(det.dataset.scWkey); }
  }, true);

  return {
    syncParentContext({ mode, parentId, parentTitle = '', parentSnippet = '', sideChats = null } = {}) {
      const prevKey = groupKey();
      state.mode = mode === 't3' ? 't3' : 'codex';
      state.parentId = parentId || null;
      state.parentTitle = parentTitle || '';
      state.parentSnippet = parentSnippet || '';
      if (sideChats !== null && state.parentId) mergeRemoteSideChats(sideChats);
      updateBadge();
      if (toggleBtn) toggleBtn.hidden = !state.parentId;
      const nextKey = groupKey();
      if (prevKey !== nextKey) {
        disconnectEventStream();
        if (state.open) {
          const g = getGroup();
          if (g && g.tabs.length) {
            renderAll();
            void ensureTabLoaded(getActiveTab());
          } else {
            setPaneVisible(false);
          }
        }
      } else if (state.open) {
        renderTabsAndHeader();
      }
    },
    askInSideChat({ mode, parentId, parentTitle = '', parentSnippet = '', selectedText = '' } = {}) {
      if (mode) state.mode = mode === 't3' ? 't3' : 'codex';
      if (parentId) state.parentId = parentId;
      if (parentTitle) state.parentTitle = parentTitle;
      if (parentSnippet) state.parentSnippet = parentSnippet;
      if (!state.parentId) return;
      createOrReuseDraftTab(selectedText ? { kind: 'quote', text: selectedText, comment: '' } : null);
      if (errorEl) errorEl.textContent = '';
      setPaneVisible(true);
      renderAll();
      inputEl?.focus();
    },
    openSideChat({ mode, parentId, parentTitle = '', sideChatId = null, createNew = false, sideChats = null } = {}) {
      if (mode) state.mode = mode === 't3' ? 't3' : 'codex';
      if (parentId) state.parentId = parentId;
      if (parentTitle) state.parentTitle = parentTitle;
      if (sideChats !== null && state.parentId) mergeRemoteSideChats(sideChats);
      if (!state.parentId) return;
      const g = getGroup(true);
      if (createNew) {
        createOrReuseDraftTab(null);
      } else if (sideChatId) {
        let tab = g.tabs.find(t => t.id === sideChatId);
        if (!tab) {
          tab = { id: sideChatId, isDraft: false, title: 'Side chat', status: 'idle', citations: [], attachments: [], draftText: '', projection: null, codexItems: null };
          g.tabs.push(tab);
        }
        g.activeTabId = sideChatId;
      } else if (!g.tabs.length) {
        createOrReuseDraftTab(null);
      }
      if (errorEl) errorEl.textContent = '';
      setPaneVisible(true);
      renderAll();
      void ensureTabLoaded(getActiveTab());
      inputEl?.focus();
    },
    onT3SideChatUpdated(summary) {
      if (state.mode !== 't3' || !summary?.id) return;
      const g = getGroup();
      if (!g || summary.lineage?.parentThreadId !== state.parentId) return;
      let tab = g.tabs.find(t => t.id === summary.id);
      if (!tab) {
        tab = { id: summary.id, isDraft: false, title: summary.title || 'Side chat', status: summary.status || 'completed', citations: [], attachments: [], draftText: '', projection: null, codexItems: null };
        g.tabs.push(tab);
      } else {
        tab.title = summary.title || tab.title;
        tab.status = summary.status || tab.status;
      }
      updateBadge();
      if (state.open) renderTabsAndHeader();
    },
    onT3SideChatRemoved(threadId) {
      for (const g of state.groups.values()) {
        g.tabs = g.tabs.filter(t => t.id !== threadId);
        if (g.activeTabId === threadId) g.activeTabId = g.tabs[0]?.id || null;
      }
      updateBadge();
      if (state.open) {
        if (!getGroup()?.tabs.length) setPaneVisible(false);
        else renderAll();
      }
    },
    onCodexViewUpdated(sessionId, data) {
      if (!state.open || state.mode !== 'codex') return;
      const tab = getActiveTab();
      if (!tab || tab.isDraft || tab.id !== sessionId) return;
      tab.codexItems = data.items || tab.codexItems;
      tab.status = data.status || tab.status;
      if (data.title) tab.title = data.title;
      renderTabsAndHeader();
      renderMessages();
      updateComposerControls();
    },
    isOpen: () => state.open,
    close: () => setPaneVisible(false)
  };
}
