import { renderUnifiedDiffHtml } from './t3-timeline.js';

const NUM_FMT = new Intl.NumberFormat('en-US');

const BREAKDOWN_LABELS = [
  ['code', '代码'],
  ['tests', '测试'],
  ['mocks', '模拟数据'],
  ['generated', '生成文件'],
  ['docs', '文档']
];

function escapeHtmlSafe(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderDiffBreakdownHtml(breakdown, insertions = 0, deletions = 0) {
  const rows = [];
  let sumAdd = 0;
  let sumDel = 0;
  if (breakdown && typeof breakdown === 'object') {
    for (const [key, label] of BREAKDOWN_LABELS) {
      const bucket = breakdown[key];
      const add = Number(bucket?.additions) || 0;
      const del = Number(bucket?.deletions) || 0;
      if (add === 0 && del === 0) continue;
      sumAdd += add;
      sumDel += del;
      rows.push(
        `<span class="bd-label">${label}</span>`
        + `<span class="bd-add">+${NUM_FMT.format(add)}</span>`
        + `<span class="bd-del">-${NUM_FMT.format(del)}</span>`
      );
    }
  }
  const totalAdd = Number(insertions) || sumAdd;
  const totalDel = Number(deletions) || sumDel;
  if (!rows.length && totalAdd === 0 && totalDel === 0) return '';
  const totalRow = (rows.length ? '<div class="bd-divider"></div>' : '')
    + `<span class="bd-label bd-total">总计</span>`
    + `<span class="bd-add bd-total">+${NUM_FMT.format(totalAdd)}</span>`
    + `<span class="bd-del bd-total">-${NUM_FMT.format(totalDel)}</span>`;
  return `<div class="bd-grid">${rows.join('')}${totalRow}</div>`;
}

let diffPopoverBound = false;
export function bindInspectorDiffPopover() {
  if (diffPopoverBound) return;
  const summary = document.querySelector('#inspectorChangesDetails > summary');
  const popover = document.getElementById('inspectorDiffPopover');
  if (!summary || !popover) return;
  diffPopoverBound = true;
  let hideTimer = null;

  const positionPopover = () => {
    const rect = summary.getBoundingClientRect();
    const popRect = popover.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = rect.left + Math.max(0, (rect.width - popRect.width) / 2);
    left = Math.max(10, Math.min(vw - popRect.width - 10, left));
    let top = rect.bottom + 8;
    if (top + popRect.height > vh - 12 && rect.top - popRect.height - 8 > 12) {
      top = rect.top - popRect.height - 8;
    }
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  };

  const show = () => {
    if (!popover.dataset.hasBreakdown || popover.dataset.hasBreakdown !== 'true') return;
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    popover.classList.remove('hidden');
    requestAnimationFrame(positionPopover);
  };
  const hideSoon = () => {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      popover.classList.add('hidden');
      hideTimer = null;
    }, 120);
  };

  summary.addEventListener('pointerenter', show);
  summary.addEventListener('pointerleave', hideSoon);
  summary.addEventListener('focus', show);
  summary.addEventListener('blur', hideSoon);
  popover.addEventListener('pointerenter', () => {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
  });
  popover.addEventListener('pointerleave', hideSoon);
  summary.addEventListener('click', () => popover.classList.add('hidden'));
  window.addEventListener('scroll', () => popover.classList.add('hidden'), true);
}

export function updateInspectorDiffPopover(breakdown, insertions = 0, deletions = 0) {
  const popover = document.getElementById('inspectorDiffPopover');
  if (!popover) return;
  const html = renderDiffBreakdownHtml(breakdown, insertions, deletions);
  popover.innerHTML = html;
  popover.dataset.hasBreakdown = html ? 'true' : 'false';
  if (!html) popover.classList.add('hidden');
}

let diffModalBound = false;
let diffModalState = { fetchDiff: null, currentDiff: '', wrap: false };

function syncDiffModalWrapUI() {
  const wrapBtn = document.getElementById('diffModalWrapBtn');
  const body = document.getElementById('diffModalBody');
  const wrapped = Boolean(diffModalState.wrap);
  body?.classList?.toggle?.('is-wrapped', wrapped);
  if (wrapBtn) {
    wrapBtn.classList.toggle('is-active', wrapped);
    wrapBtn.setAttribute('aria-pressed', String(wrapped));
  }
}

function ensureDiffModalBindings() {
  if (diffModalBound) return;
  const modal = document.getElementById('diffModal');
  if (!modal) return;
  diffModalBound = true;
  const close = () => modal.classList.add('hidden');
  document.getElementById('closeDiffModalBtn')?.addEventListener('click', close);
  modal.addEventListener('click', event => {
    if (event.target === modal) close();
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !modal.classList.contains('hidden')) close();
  });
  document.getElementById('diffModalFileSelect')?.addEventListener('change', async event => {
    if (diffModalState.fetchDiff) {
      await loadDiffModalContent(event.target.value || null);
    }
  });
  document.getElementById('diffModalWrapBtn')?.addEventListener('click', () => {
    diffModalState.wrap = !diffModalState.wrap;
    syncDiffModalWrapUI();
  });
  document.getElementById('diffModalCopyBtn')?.addEventListener('click', async event => {
    const btn = event.currentTarget;
    if (!diffModalState.currentDiff) return;
    try {
      await navigator.clipboard.writeText(diffModalState.currentDiff);
      const orig = btn.textContent;
      btn.textContent = '已复制';
      setTimeout(() => { btn.textContent = orig; }, 1400);
    } catch { /* ignore */ }
  });
}

async function loadDiffModalContent(filePath) {
  const body = document.getElementById('diffModalBody');
  const meta = document.getElementById('diffModalMeta');
  if (!body) return;
  body.innerHTML = '<div class="muted diff-empty">正在加载差异…</div>';
  try {
    const result = await diffModalState.fetchDiff(filePath);
    const diffText = String(result?.diff || '');
    diffModalState.currentDiff = diffText;
    const pieces = [];
    if (result?.branch) pieces.push(`分支 ${result.branch}`);
    if (filePath) pieces.push(filePath);
    if (result?.truncated) pieces.push('内容过长已截断');
    if (meta) meta.textContent = pieces.join(' · ');
    body.innerHTML = renderUnifiedDiffHtml(diffText, escapeHtmlSafe);
  } catch (error) {
    diffModalState.currentDiff = '';
    body.innerHTML = `<div class="compose-error diff-empty">${escapeHtmlSafe(error?.message || '读取差异失败')}</div>`;
  }
}

export async function openDiffModal({ title = '工作区更改', files = [], initialPath = null, fetchDiff } = {}) {
  ensureDiffModalBindings();
  document.getElementById('inspectorDiffPopover')?.classList.add('hidden');
  const modal = document.getElementById('diffModal');
  const titleEl = document.getElementById('diffModalTitle');
  const selectEl = document.getElementById('diffModalFileSelect');
  if (!modal || !fetchDiff) return;
  diffModalState.fetchDiff = fetchDiff;
  diffModalState.wrap = Boolean(document.body?.classList?.contains?.('codex-code-wrap'));
  syncDiffModalWrapUI();
  if (titleEl) titleEl.textContent = title;
  if (selectEl) {
    const options = [`<option value="">全部更改 (${files.length})</option>`];
    for (const file of files) {
      const add = Number(file.additions) || 0;
      const del = Number(file.deletions) || 0;
      const stats = (add || del) ? ` (+${add} -${del})` : '';
      options.push(`<option value="${escapeHtmlSafe(file.path)}">${escapeHtmlSafe(file.path)}${escapeHtmlSafe(stats)}</option>`);
    }
    selectEl.innerHTML = options.join('');
    selectEl.value = initialPath || '';
    selectEl.hidden = files.length === 0;
  }
  modal.classList.remove('hidden');
  await loadDiffModalContent(initialPath || null);
}

export function formatQuotedSelection(text) {
  const clean = String(text || '').trim().slice(0, 2000);
  if (!clean) return '';
  return clean.split(/\r?\n/).map(line => `> ${line}`).join('\n') + '\n\n';
}

const SELECTION_SKIP_SELECTOR = 'summary, .process-icon, .process-item-icon, .file-ext-pill, button, .t3-sent-cites, .turn-live, .turn-timing, .history-divider, .user-message-actions, .message-copy-action';

export function extractCleanSelectionText(range, fallbackText = '') {
  if (!range) return String(fallbackText || '').trim().slice(0, 2000);
  try {
    const startEl = range.startContainer?.nodeType === 1 ? range.startContainer : range.startContainer?.parentElement;
    const endEl = range.endContainer?.nodeType === 1 ? range.endContainer : range.endContainer?.parentElement;
    if (startEl && endEl && startEl === endEl && startEl.closest(SELECTION_SKIP_SELECTOR)) {
      return '';
    }
    const frag = range.cloneContents();
    const wrap = document.createElement('div');
    wrap.appendChild(frag);
    wrap.querySelectorAll(SELECTION_SKIP_SELECTOR).forEach(el => el.remove());
    const cleaned = (wrap.innerText || wrap.textContent || '')
      .replace(/\r\n?/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return cleaned.slice(0, 2000);
  } catch {
    return String(fallbackText || '').trim().slice(0, 2000);
  }
}

export function setupSelectionToolbar({ getActiveMode, onQuote, onAskInSideChat, canAskInSideChat } = {}) {
  const popover = document.getElementById('selectionPopover');
  const quoteBtn = document.getElementById('selQuoteBtn');
  const sideChatBtn = document.getElementById('selSideChatBtn');
  if (!popover || !quoteBtn) return null;

  let activeText = '';
  let activeRect = null;
  let activeRange = null;
  let activeMeta = null;
  let interacting = false;
  let lastScrollTop = null;
  let timer = null;

  const hide = () => {
    popover.classList.add('hidden');
    activeText = '';
    activeRect = null;
    activeRange = null;
    activeMeta = null;
    interacting = false;
    lastScrollTop = null;
  };

  const evaluate = () => {
    if (interacting) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.rangeCount) { hide(); return; }
    const range = sel.getRangeAt(0);
    const common = range.commonAncestorContainer?.nodeType === 1
      ? range.commonAncestorContainer
      : range.commonAncestorContainer?.parentElement;
    if (!common) { hide(); return; }
    const messagesRoot = common.closest('#messages, #t3Messages');
    if (!messagesRoot || common.closest('.composer, .modal, input, textarea, button, .media-card, #sideChatPane')) { hide(); return; }
    const mode = getActiveMode?.() === 't3' ? 't3' : 'codex';
    if ((mode === 't3' && messagesRoot.id !== 't3Messages') || (mode !== 't3' && messagesRoot.id !== 'messages')) {
      hide();
      return;
    }
    const text = extractCleanSelectionText(range, sel.toString());
    if (!text) { hide(); return; }
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) { hide(); return; }

    activeText = text;
    activeRect = { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
    const nodeEl = common.closest('[data-node-key]');
    const turnEl = common.closest('[data-turn-id]');
    activeMeta = {
      nodeKey: nodeEl?.dataset?.nodeKey || '',
      turnId: turnEl?.dataset?.turnId || ''
    };
    lastScrollTop = messagesRoot.scrollTop;
    try { activeRange = range.cloneRange(); } catch { activeRange = null; }
    const showSide = Boolean(sideChatBtn && canAskInSideChat?.());
    if (sideChatBtn) sideChatBtn.hidden = !showSide;
    popover.classList.remove('hidden');
    const popRect = popover.getBoundingClientRect();
    const vw = window.innerWidth;
    let left = rect.left + (rect.width - popRect.width) / 2;
    left = Math.max(10, Math.min(vw - popRect.width - 10, left));
    let top = rect.top - popRect.height - 10;
    if (top < 54) top = Math.min(window.innerHeight - popRect.height - 12, rect.bottom + 10);
    popover.style.left = `${Math.round(left)}px`;
    popover.style.top = `${Math.round(top)}px`;
  };

  const schedule = () => {
    if (interacting) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(evaluate, 40);
  };

  const onMessagesScroll = event => {
    if (interacting || popover.classList.contains('hidden')) return;
    const scroller = event.currentTarget;
    if (lastScrollTop !== null && Math.abs(scroller.scrollTop - lastScrollTop) < 4) return;
    hide();
  };

  document.addEventListener('mouseup', schedule);
  document.addEventListener('keyup', schedule);
  document.addEventListener('selectionchange', schedule);
  document.getElementById('messages')?.addEventListener('scroll', onMessagesScroll, { passive: true });
  document.getElementById('t3Messages')?.addEventListener('scroll', onMessagesScroll, { passive: true });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') hide();
  });

  // Prevent clearing browser selection before click handler fires
  popover.addEventListener('pointerdown', event => {
    interacting = true;
    event.preventDefault();
  });
  document.addEventListener('pointerup', () => {
    if (interacting) setTimeout(() => { interacting = false; }, 0);
  });

  quoteBtn.addEventListener('click', () => {
    const sel = window.getSelection();
    const text = activeText || (sel?.rangeCount ? extractCleanSelectionText(sel.getRangeAt(0), sel.toString()) : '');
    if (!text) return;
    const meta = { rect: activeRect, range: activeRange, ...(activeMeta || {}) };
    hide();
    window.getSelection()?.removeAllRanges();
    onQuote?.(text, meta);
  });

  sideChatBtn?.addEventListener('click', () => {
    const sel = window.getSelection();
    const text = activeText || (sel?.rangeCount ? extractCleanSelectionText(sel.getRangeAt(0), sel.toString()) : '');
    if (!text) return;
    const meta = { rect: activeRect, range: activeRange, ...(activeMeta || {}) };
    hide();
    window.getSelection()?.removeAllRanges();
    onAskInSideChat?.(text, meta);
  });

  return { hide, refresh: evaluate };
}

export function createMinimapController(scrollEl, railEl, { turnSelector = '.turn', getTurnLabel = null } = {}) {
  if (!scrollEl || !railEl) return { update() {}, destroy() {} };
  let rafId = 0;
  let turns = [];
  let previewEl = null;

  const ensurePreview = () => {
    if (previewEl && previewEl.isConnected) return previewEl;
    previewEl = document.createElement('div');
    previewEl.className = 'minimap-preview hidden';
    previewEl.setAttribute('role', 'tooltip');
    document.body.appendChild(previewEl);
    return previewEl;
  };
  const hidePreview = () => { previewEl?.classList.add('hidden'); };

  const updateActive = () => {
    rafId = 0;
    if (!turns.length || railEl.classList.contains('hidden')) return;
    const containerRect = scrollEl.getBoundingClientRect();
    const anchorY = containerRect.top + Math.min(120, containerRect.height * 0.28);
    let activeIdx = 0;
    for (let i = 0; i < turns.length; i++) {
      const r = turns[i].getBoundingClientRect();
      if (r.top <= anchorY) activeIdx = i;
      else break;
    }
    const ticks = railEl.querySelectorAll('.minimap-tick');
    ticks.forEach((tick, i) => tick.classList.toggle('active', i === activeIdx));
  };

  const onScroll = () => {
    hidePreview();
    if (rafId) return;
    rafId = requestAnimationFrame(updateActive);
  };
  scrollEl.addEventListener('scroll', onScroll, { passive: true });

  railEl.addEventListener('pointerover', event => {
    const tick = event.target.closest?.('[data-minimap-idx]');
    if (!tick) return;
    const label = tick.getAttribute('aria-label') || tick.getAttribute('title') || '';
    if (!label) return;
    const tip = ensurePreview();
    tip.textContent = label;
    const r = tick.getBoundingClientRect();
    tip.classList.remove('hidden');
    const tipH = tip.getBoundingClientRect().height || 26;
    tip.style.left = `${Math.round(r.right + 10)}px`;
    tip.style.top = `${Math.round(Math.max(12, Math.min(window.innerHeight - tipH - 12, r.top + r.height / 2 - tipH / 2)))}px`;
  });
  railEl.addEventListener('pointerleave', hidePreview);

  railEl.addEventListener('click', event => {
    const tick = event.target.closest('[data-minimap-idx]');
    if (!tick) return;
    hidePreview();
    const idx = Number(tick.dataset.minimapIdx);
    const target = turns[idx];
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  const update = () => {
    turns = [...scrollEl.querySelectorAll(turnSelector)];
    if (turns.length < 2) {
      hidePreview();
      railEl.classList.add('hidden');
      railEl.innerHTML = '';
      return;
    }
    const visibleTurns = turns.slice(-40);
    const offset = turns.length - visibleTurns.length;
    railEl.classList.remove('hidden');
    railEl.innerHTML = visibleTurns.map((el, i) => {
      const rawLabel = getTurnLabel ? getTurnLabel(el, i + offset) : '';
      const label = String(rawLabel || `第 ${i + offset + 1} 回合`).replace(/\s+/g, ' ').trim().slice(0, 48);
      return `<button type="button" class="minimap-tick" data-minimap-idx="${i + offset}" aria-label="${escapeHtmlSafe(label)}"></button>`;
    }).join('');
    if (offset > 0) turns = [...scrollEl.querySelectorAll(turnSelector)];
    updateActive();
  };

  return {
    update,
    destroy() {
      hidePreview();
      previewEl?.remove();
      previewEl = null;
      scrollEl.removeEventListener('scroll', onScroll);
      if (rafId) cancelAnimationFrame(rafId);
    }
  };
}
