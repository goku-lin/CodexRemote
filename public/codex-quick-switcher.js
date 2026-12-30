const DEFAULT_RECENT_KEY = 'codex-relay-recent-searches';
const WORKING_STATUSES = new Set(['running', 'starting', 'waiting_approval', 'waiting_input', 'interrupting']);

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function defaultBadgeHtml(name) {
  const ch = String(name || '?').trim().slice(0, 2).toUpperCase() || '?';
  return `<span class="proj-badge tone-blue">${escapeHtml(ch)}</span>`;
}

export function createRecentSearches({ storage = null, key = DEFAULT_RECENT_KEY, maxItems = 8 } = {}) {
  const limit = Math.max(1, Number(maxItems) || 8);

  const load = () => {
    try {
      const raw = storage?.getItem?.(key);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const out = [];
      const seen = new Set();
      for (const entry of parsed) {
        if (typeof entry !== 'string') continue;
        const clean = entry.trim();
        if (!clean || seen.has(clean.toLowerCase())) continue;
        seen.add(clean.toLowerCase());
        out.push(clean);
        if (out.length >= limit) break;
      }
      return out;
    } catch {
      return [];
    }
  };

  let items = load();

  const persist = () => {
    try {
      storage?.setItem?.(key, JSON.stringify(items));
    } catch {
      // Ignore storage failures.
    }
  };

  return {
    list() {
      return items.slice();
    },
    push(query) {
      const clean = String(query ?? '').trim();
      if (!clean) return false;
      const lower = clean.toLowerCase();
      items = [clean, ...items.filter(entry => entry.toLowerCase() !== lower)].slice(0, limit);
      persist();
      return true;
    },
    remove(query) {
      const lower = String(query ?? '').trim().toLowerCase();
      items = items.filter(entry => entry.toLowerCase() !== lower);
      persist();
    },
    clear() {
      items = [];
      persist();
    }
  };
}

export function scoreQuickMatch(text, query) {
  const haystack = String(text ?? '').toLowerCase();
  const needle = String(query ?? '').trim().toLowerCase();
  if (!haystack || !needle) return 0;
  if (haystack === needle) return 100;
  if (haystack.startsWith(needle)) return 80;
  const idx = haystack.indexOf(needle);
  if (idx === -1) return 0;
  const prev = haystack[idx - 1];
  if (!prev || /[\s\-_/.:()[\]{}]/.test(prev)) return 65;
  return 45;
}

export function highlightMatchHtml(text, query, escapeFn = escapeHtml) {
  const source = String(text ?? '');
  const needle = String(query ?? '').trim();
  if (!needle) return escapeFn(source);
  const lowerSource = source.toLowerCase();
  const lowerNeedle = needle.toLowerCase();
  const len = lowerNeedle.length;
  let cursor = 0;
  let pos = lowerSource.indexOf(lowerNeedle, 0);
  if (pos === -1) return escapeFn(source);
  const parts = [];
  while (pos !== -1) {
    if (pos > cursor) parts.push(escapeFn(source.slice(cursor, pos)));
    parts.push(`<mark class="qs-mark">${escapeFn(source.slice(pos, pos + len))}</mark>`);
    cursor = pos + len;
    pos = lowerSource.indexOf(lowerNeedle, cursor);
  }
  if (cursor < source.length) parts.push(escapeFn(source.slice(cursor)));
  return parts.join('');
}

function statusPillHtml(session) {
  if (WORKING_STATUSES.has(session?.status)) {
    return '<span class="qs-status-pill is-working">工作中</span>';
  }
  if (session?.pendingAttention?.length) {
    return '<span class="qs-status-pill is-pending">待处理</span>';
  }
  if (session?.snooze && (session.snooze.until == null || Number(session.snooze.until) > Date.now())) {
    return '<span class="qs-status-pill is-snoozed">已延后</span>';
  }
  if (session?.settled) {
    return '<span class="qs-status-pill is-settled">已搞定</span>';
  }
  return '';
}

export function createQuickSwitcher({
  modalEl,
  inputEl,
  listEl,
  metaEl,
  clearBtn,
  getSessions,
  getActiveSessionId,
  getProjectName,
  renderBadgeHtml,
  renderDeviceBadgeHtml = () => '',
  getQuickActions,
  searchBodyApi,
  recentSearches,
  onSelectSession,
  onRunAction
} = {}) {
  let query = '';
  let activeIndex = 0;
  let selectableItems = [];
  let bodyMatches = [];
  let bodyLoading = false;
  let bodyError = '';
  let debounceTimer = null;
  let activeAbort = null;
  let reqSeq = 0;

  const isOpen = () => Boolean(modalEl && modalEl.classList && !modalEl.classList.contains('hidden'));

  const cancelPendingSearch = () => {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (activeAbort) {
      try { activeAbort.abort(); } catch {}
      activeAbort = null;
    }
    reqSeq += 1;
    bodyLoading = false;
  };

  const syncActiveHighlight = ({ scroll = false } = {}) => {
    if (!listEl || typeof listEl.querySelectorAll !== 'function') return;
    const rows = listEl.querySelectorAll('[data-qs-idx]');
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      const active = i === activeIndex;
      row.classList?.toggle('is-active', active);
      row.setAttribute?.('aria-selected', String(active));
      if (active && scroll) row.scrollIntoView?.({ block: 'nearest' });
    }
  };

  const render = () => {
    if (clearBtn) clearBtn.classList?.toggle('hidden', !query);
    if (!listEl) return;
    const badgeFn = typeof renderBadgeHtml === 'function' ? renderBadgeHtml : defaultBadgeHtml;
    const projectOf = s => (typeof getProjectName === 'function' ? getProjectName(s) : s?.projectName || '');
    const activeId = typeof getActiveSessionId === 'function' ? getActiveSessionId() : '';
    const allSessions = (typeof getSessions === 'function' ? (getSessions() || []) : [])
      .filter(s => s && !s.hidden && !s.archived && !s.parentSessionId);
    const allActions = typeof getQuickActions === 'function' ? (getQuickActions() || []) : [];

    const trimmed = query.trim();
    const parts = [];
    selectableItems = [];

    const pushRow = (item, html) => {
      const idx = selectableItems.length;
      selectableItems.push(item);
      const isAct = idx === activeIndex;
      parts.push(html.replace('__QS_IDX__', String(idx)).replace('__QS_ACTIVE__', isAct ? ' is-active' : '').replace('__QS_SEL__', String(isAct)));
    };

    if (!trimmed) {
      const recents = recentSearches?.list?.() || [];
      if (recents.length) {
        parts.push(
          `<div class="qs-section-head"><span>最近搜索</span><button type="button" class="qs-section-action" data-qs-recent-clear="1">清空</button></div>` +
          `<div class="qs-recent-wrap">${recents.map(term =>
            `<span class="qs-recent-chip"><button type="button" class="qs-recent-btn" data-qs-recent="${escapeHtml(term)}">${escapeHtml(term)}</button><button type="button" class="qs-recent-del" data-qs-recent-del="${escapeHtml(term)}" aria-label="移除最近搜索 ${escapeHtml(term)}">×</button></span>`
          ).join('')}</div>`
        );
      }
      if (allActions.length) {
        parts.push('<div class="qs-section-head"><span>快捷操作</span></div>');
        for (const action of allActions) {
          pushRow(
            { kind: 'action', actionId: action.id },
            `<button type="button" role="option" class="qs-row qs-action-row__QS_ACTIVE__" aria-selected="__QS_SEL__" data-qs-idx="__QS_IDX__">
              <span class="qs-action-icon" aria-hidden="true">${action.icon || '›'}</span>
              <span class="qs-row-body"><span class="qs-row-title">${escapeHtml(action.label)}</span></span>
              ${action.shortcut ? `<kbd class="qs-row-kbd">${escapeHtml(action.shortcut)}</kbd>` : '<span class="qs-row-tail">↵</span>'}
            </button>`
          );
        }
      }
      const recentThreads = allSessions
        .slice()
        .sort((a, b) => {
          const prio = s => (WORKING_STATUSES.has(s.status) ? 2 : (s.pendingAttention?.length ? 1 : 0));
          const diff = prio(b) - prio(a);
          if (diff) return diff;
          return Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0);
        })
        .slice(0, 8);
      if (recentThreads.length) {
        parts.push('<div class="qs-section-head"><span>最近对话</span></div>');
        for (const s of recentThreads) {
          const pName = projectOf(s);
          pushRow(
            { kind: 'session', sessionId: s.id },
            `<button type="button" role="option" class="qs-row__QS_ACTIVE__" aria-selected="__QS_SEL__" data-qs-idx="__QS_IDX__">
              ${badgeFn(pName)}
              <span class="qs-row-body">
                <span class="qs-row-title"><span class="qs-row-name">${escapeHtml(s.title || '未命名对话')}</span>${s.id === activeId ? '<span class="ntp-current-tag">当前</span>' : ''}${renderDeviceBadgeHtml(s)}${statusPillHtml(s)}</span>
                ${pName ? `<span class="qs-row-sub">${escapeHtml(pName)}</span>` : ''}
              </span>
              <span class="qs-row-tail">↵</span>
            </button>`
          );
        }
      }
    } else {
      const scoredSessions = [];
      for (const s of allSessions) {
        const pName = projectOf(s);
        const score = Math.max(
          scoreQuickMatch(s.title, trimmed) * 1.3,
          scoreQuickMatch(pName, trimmed) * 0.9,
          scoreQuickMatch(s.cwd, trimmed) * 0.6
        );
        if (score > 0) scoredSessions.push({ session: s, pName, score });
      }
      scoredSessions.sort((a, b) => (b.score - a.score) || (Number(b.session.updatedAt || 0) - Number(a.session.updatedAt || 0)));
      const topSessions = scoredSessions.slice(0, 12);
      const localHitIds = new Set(topSessions.map(x => x.session.id));

      if (topSessions.length) {
        parts.push(`<div class="qs-section-head"><span>对话与项目</span><small>${scoredSessions.length}</small></div>`);
        for (const { session: s, pName } of topSessions) {
          pushRow(
            { kind: 'session', sessionId: s.id, highlightQuery: trimmed },
            `<button type="button" role="option" class="qs-row__QS_ACTIVE__" aria-selected="__QS_SEL__" data-qs-idx="__QS_IDX__">
              ${badgeFn(pName)}
              <span class="qs-row-body">
                <span class="qs-row-title"><span class="qs-row-name">${highlightMatchHtml(s.title || '未命名对话', trimmed)}</span>${renderDeviceBadgeHtml(s)}${statusPillHtml(s)}</span>
                ${pName ? `<span class="qs-row-sub">${highlightMatchHtml(pName, trimmed)}</span>` : ''}
              </span>
              <span class="qs-row-tail">↵</span>
            </button>`
          );
        }
      }

      const matchingActions = allActions.filter(a => scoreQuickMatch(a.label, trimmed) > 0);
      if (matchingActions.length) {
        parts.push('<div class="qs-section-head"><span>快捷操作</span></div>');
        for (const action of matchingActions) {
          pushRow(
            { kind: 'action', actionId: action.id },
            `<button type="button" role="option" class="qs-row qs-action-row__QS_ACTIVE__" aria-selected="__QS_SEL__" data-qs-idx="__QS_IDX__">
              <span class="qs-action-icon" aria-hidden="true">${action.icon || '›'}</span>
              <span class="qs-row-body"><span class="qs-row-title">${highlightMatchHtml(action.label, trimmed)}</span></span>
              ${action.shortcut ? `<kbd class="qs-row-kbd">${escapeHtml(action.shortcut)}</kbd>` : '<span class="qs-row-tail">↵</span>'}
            </button>`
          );
        }
      }

      if (trimmed.length >= 2) {
        parts.push(`<div class="qs-section-head"><span>对话正文匹配</span>${bodyLoading ? '<small>搜索中…</small>' : bodyMatches.length ? `<small>${bodyMatches.length}</small>` : ''}</div>`);
        if (bodyLoading) {
          parts.push('<div class="qs-loading"><i class="t3-spinner" aria-hidden="true"></i><span>正在搜索对话正文…</span></div>');
        } else if (bodyError) {
          parts.push(`<div class="qs-empty">${escapeHtml(bodyError)}</div>`);
        } else if (bodyMatches.length) {
          for (const hit of bodyMatches) {
            const session = allSessions.find(s => s.id === hit.sessionId);
            const pName = session ? projectOf(session) : (hit.projectName || '');
            const roleLabel = hit.role === 'user' ? '我' : 'Codex';
            const duplicateBadge = localHitIds.has(hit.sessionId) ? '<span class="qs-status-pill">正文命中</span>' : '';
            pushRow(
              { kind: 'body', sessionId: hit.sessionId, highlightQuery: trimmed },
              `<button type="button" role="option" class="qs-row qs-body-row__QS_ACTIVE__" aria-selected="__QS_SEL__" data-qs-idx="__QS_IDX__">
                ${badgeFn(pName)}
                <span class="qs-row-body">
                  <span class="qs-row-title"><span class="qs-row-name">${escapeHtml(hit.title || session?.title || '未命名对话')}</span>${renderDeviceBadgeHtml(session || (hit.deviceId ? { deviceId: hit.deviceId } : null))}${duplicateBadge}</span>
                  <span class="qs-snippet"><span class="qs-role-tag">${roleLabel}</span>${highlightMatchHtml(hit.snippet, trimmed)}</span>
                </span>
                <span class="qs-row-tail">↵</span>
              </button>`
            );
          }
        } else if (!topSessions.length && !matchingActions.length) {
          parts.push('<div class="qs-empty">没有找到匹配的对话或正文</div>');
        } else {
          parts.push('<div class="qs-empty qs-empty-subtle">正文无更多匹配</div>');
        }
      } else if (!topSessions.length && !matchingActions.length) {
        parts.push('<div class="qs-empty">没有匹配项（输入 ≥ 2 字可搜索正文）</div>');
      }
    }

    if (!selectableItems.length) {
      activeIndex = 0;
    } else {
      activeIndex = Math.max(0, Math.min(activeIndex, selectableItems.length - 1));
    }
    listEl.innerHTML = parts.join('');
    syncActiveHighlight({ scroll: false });

    if (metaEl) {
      metaEl.textContent = bodyLoading ? '正在检索对话正文…' : '↑↓ 选择 · ↵ 打开 · Esc 关闭';
    }
  };

  const scheduleBodySearch = () => {
    cancelPendingSearch();
    const trimmed = query.trim();
    if (trimmed.length < 2 || typeof searchBodyApi !== 'function') {
      bodyMatches = [];
      bodyError = '';
      bodyLoading = false;
      render();
      return;
    }
    bodyLoading = true;
    bodyError = '';
    const mySeq = reqSeq;
    render();
    debounceTimer = setTimeout(async () => {
      debounceTimer = null;
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      activeAbort = controller;
      try {
        const res = await searchBodyApi(trimmed, controller?.signal);
        if (mySeq !== reqSeq || !isOpen()) return;
        bodyMatches = Array.isArray(res?.bodyMatches) ? res.bodyMatches : [];
        bodyError = '';
      } catch (err) {
        if (err?.name === 'AbortError' || mySeq !== reqSeq || !isOpen()) return;
        bodyMatches = [];
        bodyError = '正文搜索暂不可用';
      } finally {
        if (mySeq === reqSeq) {
          activeAbort = null;
          bodyLoading = false;
          if (isOpen()) render();
        }
      }
    }, 180);
  };

  const close = () => {
    cancelPendingSearch();
    query = '';
    activeIndex = 0;
    bodyMatches = [];
    bodyError = '';
    if (inputEl) inputEl.value = '';
    modalEl?.classList?.add('hidden');
  };

  const open = (initialQuery = '') => {
    if (!modalEl) return;
    cancelPendingSearch();
    query = String(initialQuery || '');
    activeIndex = 0;
    bodyMatches = [];
    bodyError = '';
    if (inputEl) inputEl.value = query;
    modalEl.classList?.remove('hidden');
    if (query.trim().length >= 2) scheduleBodySearch();
    else render();
    const focusInput = () => {
      inputEl?.focus?.();
      inputEl?.select?.();
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(focusInput);
    else focusInput();
  };

  const toggle = () => {
    if (isOpen()) close();
    else open();
  };

  const activateItem = async (item) => {
    if (!item) return;
    const currentQuery = query.trim();
    if (currentQuery) recentSearches?.push?.(currentQuery);
    close();
    if (item.kind === 'action') {
      await onRunAction?.(item.actionId);
    } else if (item.kind === 'session' || item.kind === 'body') {
      await onSelectSession?.(item.sessionId, { highlightQuery: item.highlightQuery || '' });
    }
  };

  const moveSelection = (delta) => {
    if (!selectableItems.length) return;
    const len = selectableItems.length;
    activeIndex = (activeIndex + delta + len) % len;
    syncActiveHighlight({ scroll: true });
  };

  inputEl?.addEventListener?.('input', () => {
    query = inputEl.value || '';
    activeIndex = 0;
    scheduleBodySearch();
  });

  inputEl?.addEventListener?.('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      moveSelection(1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      moveSelection(-1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      void activateItem(selectableItems[activeIndex]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation?.();
      close();
    }
  });

  clearBtn?.addEventListener?.('click', () => {
    query = '';
    activeIndex = 0;
    if (inputEl) {
      inputEl.value = '';
      inputEl.focus?.();
    }
    scheduleBodySearch();
  });

  listEl?.addEventListener?.('click', (event) => {
    const clearRecent = event.target?.closest?.('[data-qs-recent-clear]');
    if (clearRecent) {
      recentSearches?.clear?.();
      render();
      return;
    }
    const delRecent = event.target?.closest?.('[data-qs-recent-del]');
    if (delRecent) {
      event.stopPropagation?.();
      recentSearches?.remove?.(delRecent.dataset.qsRecentDel);
      render();
      return;
    }
    const recentBtn = event.target?.closest?.('[data-qs-recent]');
    if (recentBtn) {
      query = recentBtn.dataset.qsRecent || '';
      activeIndex = 0;
      if (inputEl) {
        inputEl.value = query;
        inputEl.focus?.();
      }
      scheduleBodySearch();
      return;
    }
    const row = event.target?.closest?.('[data-qs-idx]');
    if (!row) return;
    const idx = Number(row.dataset.qsIdx);
    if (Number.isInteger(idx) && selectableItems[idx]) {
      void activateItem(selectableItems[idx]);
    }
  });

  listEl?.addEventListener?.('mousemove', (event) => {
    const row = event.target?.closest?.('[data-qs-idx]');
    if (!row) return;
    const idx = Number(row.dataset.qsIdx);
    if (!Number.isInteger(idx) || idx === activeIndex || idx < 0 || idx >= selectableItems.length) return;
    activeIndex = idx;
    syncActiveHighlight({ scroll: false });
  });

  modalEl?.addEventListener?.('click', (event) => {
    if (event.target === modalEl) close();
  });

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && isOpen()) {
        event.preventDefault();
        close();
      }
    });
  }

  return { open, close, toggle, isOpen, render };
}
