const DEFAULT_FLIP_DURATION = 150;
const DEFAULT_FLIP_EASING = 'ease-out';
const DEFAULT_MAX_CHANGED = 40;
const DEFAULT_UNDO_TIMEOUT = 5000;
const DEFAULT_SWEEP_THRESHOLD = 6;
const WORKING_STATUS_SET = new Set(['running', 'starting', 'waiting_approval', 'waiting_input', 'interrupting']);

function prefersReducedMotion(el) {
  const win = el?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  try {
    return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

function animProgress(animation) {
  if (!animation) return 1;
  if (animation.playState === 'finished') return 1;
  const p = animation.effect?.getComputedTiming?.()?.progress;
  return Number.isFinite(p) ? Math.max(0, Math.min(1, p)) : 0;
}

function crossSectionWorking(prevSection, nextSection) {
  return prevSection !== nextSection && (prevSection === 'working' || nextSection === 'working');
}

export function createSidebarFlipAnimator(containerEl, {
  scrollContainer = null,
  duration = DEFAULT_FLIP_DURATION,
  easing = DEFAULT_FLIP_EASING,
  maxChanged = DEFAULT_MAX_CHANGED
} = {}) {
  const timing = { duration, easing };
  const moveAnims = new Map();
  const enterAnims = new Map();
  const ghostAnims = new Map();
  let prevSnapshot = null;
  let prevScrollTop = 0;
  let prevMaxScroll = 0;
  let disposed = false;

  const cancelMove = el => {
    const entry = moveAnims.get(el);
    if (entry) {
      try { entry.animation.cancel(); } catch {}
      moveAnims.delete(el);
    }
  };

  const cancelEnter = el => {
    const entry = enterAnims.get(el);
    if (entry) {
      try { entry.animation.cancel(); } catch {}
      enterAnims.delete(el);
    }
  };

  const clearGhosts = () => {
    for (const [ghost, anim] of ghostAnims) {
      try { anim.cancel(); } catch {}
      try { ghost.remove(); } catch {}
    }
    ghostAnims.clear();
  };

  const currentVisualOffset = el => {
    const move = moveAnims.get(el);
    const moveRem = move ? move.offset * (1 - animProgress(move.animation)) : 0;
    const enter = enterAnims.get(el);
    const enterRem = enter ? enter.travel * (1 - animProgress(enter.animation)) : 0;
    return moveRem + enterRem;
  };

  const suspend = () => {
    for (const el of [...moveAnims.keys()]) cancelMove(el);
    for (const el of [...enterAnims.keys()]) cancelEnter(el);
    clearGhosts();
    prevSnapshot = null;
  };

  const beforeUpdate = () => {
    if (disposed || !containerEl) { prevSnapshot = null; return; }
    if (prefersReducedMotion(containerEl)) { suspend(); return; }
    const children = Array.from(containerEl.children || []).filter(el => el && el.nodeType === 1 && !ghostAnims.has(el));
    if (!children.length) { prevSnapshot = null; return; }
    prevScrollTop = scrollContainer ? Number(scrollContainer.scrollTop) || 0 : 0;
    prevMaxScroll = scrollContainer ? Math.max(0, (Number(scrollContainer.scrollHeight) || 0) - (Number(scrollContainer.clientHeight) || 0)) : 0;
    prevSnapshot = children.map(el => ({
      el,
      top: Number(el.offsetTop) || 0,
      left: Number(el.offsetLeft) || 0,
      width: Number(el.offsetWidth) || 0,
      height: Number(el.offsetHeight) || 0,
      section: el.dataset?.sidebarSection || el.getAttribute?.('data-sidebar-section') || '',
      visualOffset: currentVisualOffset(el),
      opacity: enterAnims.has(el) ? animProgress(enterAnims.get(el).animation) : 1
    }));
  };

  const spawnGhost = (snap, exitTravel, scrollComp) => {
    if (!snap.height || typeof snap.el.cloneNode !== 'function') return;
    const ghost = snap.el.cloneNode(true);
    const nodes = [ghost, ...(ghost.querySelectorAll ? Array.from(ghost.querySelectorAll('*')) : [])];
    for (const node of nodes) {
      if (!node.removeAttribute) continue;
      if (node.namespaceURI !== 'http://www.w3.org/2000/svg') node.removeAttribute('id');
      node.removeAttribute('data-node-key');
      node.removeAttribute('data-session');
      node.removeAttribute('data-session-card-id');
      node.removeAttribute('data-session-settle');
      node.removeAttribute('data-session-menu');
    }
    ghost.setAttribute?.('aria-hidden', 'true');
    if ('inert' in ghost) ghost.inert = true;
    ghost.classList?.add?.('t3-flip-ghost');
    Object.assign(ghost.style, {
      position: 'absolute',
      top: `${Math.round(snap.top + snap.visualOffset + scrollComp)}px`,
      left: `${Math.round(snap.left)}px`,
      width: `${Math.round(snap.width)}px`,
      height: `${Math.round(snap.height)}px`,
      margin: '0',
      boxSizing: 'border-box',
      pointerEvents: 'none',
      transform: 'none',
      transition: 'none',
      zIndex: '1'
    });
    containerEl.appendChild(ghost);
    if (typeof ghost.animate !== 'function') {
      ghost.remove();
      return;
    }
    const anim = ghost.animate(
      [
        { opacity: snap.opacity, transform: 'translateY(0px)' },
        { opacity: 0, transform: `translateY(${Math.round(exitTravel)}px)` }
      ],
      timing
    );
    ghostAnims.set(ghost, anim);
    const cleanup = () => {
      if (ghostAnims.get(ghost) === anim) ghostAnims.delete(ghost);
      try { ghost.remove(); } catch {}
    };
    anim.addEventListener?.('finish', cleanup, { once: true });
    anim.addEventListener?.('cancel', cleanup, { once: true });
  };

  const afterUpdate = ({ animate = true } = {}) => {
    if (disposed || !containerEl) { prevSnapshot = null; return; }
    const snapshot = prevSnapshot;
    prevSnapshot = null;
    if (!animate || !snapshot || prefersReducedMotion(containerEl)) {
      clearGhosts();
      return;
    }
    const currentChildren = Array.from(containerEl.children || []).filter(el => el && el.nodeType === 1 && !ghostAnims.has(el));
    const nextMap = new Map();
    for (const el of currentChildren) {
      nextMap.set(el, {
        el,
        top: Number(el.offsetTop) || 0,
        left: Number(el.offsetLeft) || 0,
        width: Number(el.offsetWidth) || 0,
        height: Number(el.offsetHeight) || 0,
        section: el.dataset?.sidebarSection || el.getAttribute?.('data-sidebar-section') || ''
      });
    }
    const prevMap = new Map(snapshot.map(s => [s.el, s]));
    const crossSet = new Set();
    let changedCount = 0;
    for (const snap of snapshot) {
      const next = nextMap.get(snap.el);
      if (next && crossSectionWorking(snap.section, next.section)) crossSet.add(snap.el);
      if ((!next || crossSet.has(snap.el)) && snap.height > 0) changedCount++;
    }
    for (const [el, next] of nextMap) {
      if ((!prevMap.has(el) || crossSet.has(el)) && next.height > 0) changedCount++;
    }
    if (changedCount === 0 || changedCount > maxChanged) {
      if (changedCount > maxChanged) suspend();
      return;
    }
    const newMaxScroll = scrollContainer ? Math.max(0, (Number(scrollContainer.scrollHeight) || 0) - (Number(scrollContainer.clientHeight) || 0)) : 0;
    const newScrollTop = scrollContainer ? Number(scrollContainer.scrollTop) || 0 : 0;
    const scrollComp = (scrollContainer && prevScrollTop > newMaxScroll && newScrollTop >= newMaxScroll - 1)
      ? (newScrollTop - prevScrollTop)
      : 0;

    const survives = el => nextMap.has(el) && !crossSet.has(el);
    const deltas = new Map();
    for (const [el, next] of nextMap) {
      if (crossSet.has(el)) continue;
      const prev = prevMap.get(el);
      if (!prev) continue;
      const delta = prev.top + prev.visualOffset - next.top + scrollComp;
      if (Math.abs(delta) >= 0.5) deltas.set(el, delta);
    }

    const neighborDelta = (list, idx, predicate) => {
      for (let i = idx - 1; i >= 0; i--) {
        const el = list[i];
        if (deltas.has(el)) return deltas.get(el);
        if (predicate(el)) {
          const prev = prevMap.get(el);
          return prev ? prev.visualOffset : 0;
        }
      }
      return undefined;
    };

    const prevKeys = snapshot.map(s => s.el);
    const nextKeys = currentChildren;

    // 1. Exit ghosts for removed or cross-working-section rows
    for (let i = 0; i < snapshot.length; i++) {
      const snap = snapshot[i];
      if (survives(snap.el)) continue;
      const near = neighborDelta(prevKeys, i, survives);
      const exitTravel = near === undefined ? Math.min(snap.height, 40) : -near;
      spawnGhost(snap, exitTravel, scrollComp);
    }

    for (const el of crossSet) {
      cancelMove(el);
      cancelEnter(el);
    }
    for (const el of [...enterAnims.keys()]) {
      if (!nextMap.has(el)) cancelEnter(el);
    }
    for (const el of [...moveAnims.keys()]) {
      if (!nextMap.has(el)) cancelMove(el);
    }

    // 2. Enter fade-slide for newly inserted or cross-working-section rows
    for (let i = 0; i < nextKeys.length; i++) {
      const el = nextKeys[i];
      const next = nextMap.get(el);
      const isEntering = !prevMap.has(el) || crossSet.has(el);
      if (isEntering) {
        if (next.height > 0 && typeof el.animate === 'function') {
          const near = neighborDelta(nextKeys, i, candidate => prevMap.has(candidate) && !crossSet.has(candidate));
          const travel = near === undefined ? -Math.min(next.height, 40) : near;
          cancelEnter(el);
          const anim = el.animate(
            [
              { opacity: 0, transform: `translateY(${Math.round(travel)}px)` },
              { opacity: 1, transform: 'translateY(0px)' }
            ],
            timing
          );
          enterAnims.set(el, { animation: anim, travel });
          const cleanup = () => { if (enterAnims.get(el)?.animation === anim) enterAnims.delete(el); };
          anim.addEventListener?.('finish', cleanup, { once: true });
          anim.addEventListener?.('cancel', cleanup, { once: true });
        }
        continue;
      }
      // 3. FLIP translateY slide for surviving moved rows
      const delta = deltas.get(el);
      if (delta !== undefined && typeof el.animate === 'function') {
        cancelMove(el);
        const enter = enterAnims.get(el);
        if (enter) enter.travel = 0;
        const anim = el.animate(
          [
            { transform: `translateY(${Math.round(delta)}px)` },
            { transform: 'translateY(0px)' }
          ],
          timing
        );
        moveAnims.set(el, { animation: anim, offset: delta });
        const cleanup = () => { if (moveAnims.get(el)?.animation === anim) moveAnims.delete(el); };
        anim.addEventListener?.('finish', cleanup, { once: true });
        anim.addEventListener?.('cancel', cleanup, { once: true });
      }
    }
  };

  const dispose = () => {
    disposed = true;
    suspend();
  };

  return { beforeUpdate, afterUpdate, suspend, dispose };
}

const UNDO_LABELS = {
  settled: count => (count === 1 ? '已搞定' : `已搞定 ${count} 条`),
  unsettled: count => (count === 1 ? '已移回活跃' : `已移回活跃 ${count} 条`),
  snoozed: count => (count === 1 ? '已延后提醒' : `已延后 ${count} 条`),
  unsnoozed: count => (count === 1 ? '已唤醒' : `已唤醒 ${count} 条`),
  unpinned: count => (count === 1 ? '已取消置顶' : `已取消置顶 ${count} 条`),
  archived: count => (count === 1 ? '已归档' : `已归档 ${count} 条`)
};

export function createThreadUndoManager({
  timeoutMs = DEFAULT_UNDO_TIMEOUT,
  onChange = () => {},
  onError = () => {}
} = {}) {
  let stack = [];
  let timer = null;
  let activeNotice = null;

  const formatSummary = (action, count) => {
    const fn = UNDO_LABELS[action];
    return fn ? fn(count) : `已完成 ${count} 项`;
  };

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const computeBatch = () => {
    const last = stack.at(-1);
    if (!last) return [];
    const batch = [];
    for (let i = stack.length - 1; i >= 0; i--) {
      if (stack[i].action !== last.action) break;
      batch.push(stack[i]);
    }
    return batch;
  };

  const emit = () => {
    const batch = computeBatch();
    if (!batch.length) {
      clearTimer();
      activeNotice = null;
      onChange(null);
      return;
    }
    const action = batch[0].action;
    activeNotice = {
      action,
      count: batch.length,
      summary: formatSummary(action, batch.length)
    };
    onChange(activeNotice);
  };

  const scheduleExpiry = () => {
    clearTimer();
    timer = setTimeout(() => {
      stack = [];
      emit();
    }, timeoutMs);
    timer?.unref?.();
  };

  const push = ({ action, id, undo }) => {
    if (!action || typeof undo !== 'function') return;
    stack.push({ action, id: id || null, undo });
    emit();
    scheduleExpiry();
  };

  const undo = () => {
    const batch = computeBatch();
    if (!batch.length) return false;
    const batchSet = new Set(batch);
    stack = stack.filter(entry => !batchSet.has(entry));
    emit();
    if (stack.length) scheduleExpiry();
    void Promise.allSettled(batch.map(entry => Promise.resolve().then(() => entry.undo()))).then(results => {
      for (const r of results) {
        if (r.status === 'rejected') onError(r.reason);
      }
    });
    return true;
  };

  const dismiss = () => {
    clearTimer();
    stack = [];
    if (activeNotice !== null) {
      activeNotice = null;
      onChange(null);
    }
  };

  const current = () => activeNotice;
  const dispose = () => {
    clearTimer();
    stack = [];
    activeNotice = null;
  };

  return { push, undo, dismiss, current, formatSummary, dispose };
}

export function createActionSweepController({
  containerEl,
  thresholdPx = DEFAULT_SWEEP_THRESHOLD,
  onPreviewChange = () => {},
  onCommit = () => {}
} = {}) {
  let state = null;
  let suppressClickUntil = 0;

  const win = () => containerEl?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
  const doc = () => containerEl?.ownerDocument || (typeof document !== 'undefined' ? document : null);

  const clickSuppressor = event => {
    if (Date.now() <= suppressClickUntil) {
      event.preventDefault?.();
      event.stopPropagation?.();
    }
  };

  const getSectionCards = section => {
    if (!containerEl?.querySelectorAll) return [];
    const selector = `[data-sidebar-section="${section}"][data-session-card-id]`;
    return Array.from(containerEl.querySelectorAll(selector));
  };

  const findCardAtY = (cards, clientY) => {
    for (const card of cards) {
      const rect = card.getBoundingClientRect?.();
      if (!rect) continue;
      if (clientY >= rect.top && clientY <= rect.bottom) return card;
    }
    if (!cards.length) return null;
    const first = cards[0].getBoundingClientRect?.();
    const last = cards.at(-1)?.getBoundingClientRect?.();
    if (first && clientY < first.top) return cards[0];
    if (last && clientY > last.bottom) return cards.at(-1);
    return null;
  };

  const detach = () => {
    const w = win();
    const d = doc();
    w?.removeEventListener?.('pointermove', onMove, true);
    w?.removeEventListener?.('pointerup', onUp, true);
    w?.removeEventListener?.('pointercancel', cancel, true);
    w?.removeEventListener?.('blur', cancel);
    d?.removeEventListener?.('keydown', onKeyDown, true);
  };

  const onMove = event => {
    if (!state) return;
    const dy = Math.abs((Number(event.clientY) || 0) - state.startY);
    if (!state.started && dy < thresholdPx) return;
    state.started = true;
    event.preventDefault?.();
    const cards = getSectionCards(state.section);
    const startIdx = cards.findIndex(el => (el.dataset?.sessionCardId || el.getAttribute?.('data-session-card-id')) === state.startId);
    const hoverCard = findCardAtY(cards, Number(event.clientY) || 0);
    const hoverIdx = hoverCard ? cards.indexOf(hoverCard) : startIdx;
    if (startIdx < 0 || hoverIdx < 0) return;
    const lo = Math.min(startIdx, hoverIdx);
    const hi = Math.max(startIdx, hoverIdx);
    const ids = new Set();
    for (let i = lo; i <= hi; i++) {
      const id = cards[i].dataset?.sessionCardId || cards[i].getAttribute?.('data-session-card-id');
      if (id) ids.add(id);
    }
    state.selectedIds = ids;
    onPreviewChange({ action: state.action, ids: new Set(ids) });
  };

  const onUp = () => {
    if (!state) return;
    const current = state;
    state = null;
    detach();
    if (!current.started) return;
    suppressClickUntil = Date.now() + 180;
    const d = doc();
    if (d?.addEventListener) {
      d.addEventListener('click', clickSuppressor, { capture: true, once: true });
      setTimeout(() => d.removeEventListener('click', clickSuppressor, true), 220);
    }
    const committed = [...current.selectedIds];
    onPreviewChange(null);
    if (committed.length) onCommit({ action: current.action, ids: committed });
  };

  const onKeyDown = event => {
    if (event?.key === 'Escape' && state) {
      event.preventDefault?.();
      cancel();
    }
  };

  const cancel = () => {
    if (!state) return;
    const wasStarted = state.started;
    state = null;
    detach();
    if (wasStarted) onPreviewChange(null);
  };

  const handlePointerDown = event => {
    if (!event || !containerEl) return false;
    if (event.button !== 0) return false;
    if (event.pointerType === 'touch') return false;
    const btn = event.target?.closest?.('[data-session-settle]');
    if (!btn || btn.disabled || (containerEl.contains && !containerEl.contains(btn))) return false;
    const id = btn.dataset?.sessionSettle || btn.getAttribute?.('data-session-settle');
    const card = btn.closest?.('[data-sidebar-section][data-session-card-id]');
    const section = card?.dataset?.sidebarSection || card?.getAttribute?.('data-sidebar-section');
    if (!id || (section !== 'active' && section !== 'settled')) return false;
    const markDone = (btn.dataset?.settleValue || btn.getAttribute?.('data-settle-value')) === 'true';
    cancel();
    state = {
      action: markDone ? 'settle' : 'unsettle',
      section,
      startId: id,
      startY: Number(event.clientY) || 0,
      started: false,
      selectedIds: new Set([id])
    };
    const w = win();
    const d = doc();
    w?.addEventListener?.('pointermove', onMove, true);
    w?.addEventListener?.('pointerup', onUp, true);
    w?.addEventListener?.('pointercancel', cancel, true);
    w?.addEventListener?.('blur', cancel);
    d?.addEventListener?.('keydown', onKeyDown, true);
    return true;
  };

  const isActive = () => Boolean(state?.started);

  return { handlePointerDown, cancel, isActive };
}

export function pickNextActiveAfterSettle(orderedItems, settledIds, { currentActiveId } = {}) {
  const excluded = settledIds instanceof Set ? settledIds : new Set(Array.isArray(settledIds) ? settledIds : [settledIds]);
  if (!currentActiveId || !excluded.has(currentActiveId)) return null;
  const list = Array.isArray(orderedItems) ? orderedItems : [];
  const activeList = list.filter(s => s && !s.settled && !WORKING_STATUS_SET.has(s.status));
  const idx = activeList.findIndex(s => s.id === currentActiveId);
  if (idx >= 0) {
    const candidates = [...activeList.slice(idx + 1), ...activeList.slice(0, idx).reverse()];
    const pick = candidates.find(s => !excluded.has(s.id));
    if (pick) return pick.id;
  } else {
    const fallbackActive = activeList.find(s => !excluded.has(s.id));
    if (fallbackActive) return fallbackActive.id;
  }
  const workingFallback = list.find(s => s && WORKING_STATUS_SET.has(s.status) && !excluded.has(s.id));
  return workingFallback ? workingFallback.id : null;
}
