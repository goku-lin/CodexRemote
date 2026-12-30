const WORKING_STATUSES = new Set(['running', 'starting', 'interrupting']);

export function isCodexWorkingSession(session) {
  return Boolean(
    session
    && WORKING_STATUSES.has(session.status)
    && !session.pendingAttention?.length
  );
}

export function uuidV7TimestampMs(id, now = Date.now()) {
  if (typeof id !== 'string') return 0;
  const hex = id.replace(/-/g, '');
  if (hex.length !== 32 || hex[12] !== '7' || !/^[0-9a-f]{32}$/i.test(hex)) return 0;
  const ms = parseInt(hex.slice(0, 12), 16);
  if (!Number.isFinite(ms) || ms <= 1_500_000_000_000 || ms >= now + 86_400_000) return 0;
  return ms;
}

export function resolveWorkingSince(session, { view = null, tracker = null, now = Date.now() } = {}) {
  const serverWorkingSince = Number(session?.workingSince) || 0;
  const viewTurn = view?.turns?.at(-1) || null;
  const viewTurnStart = viewTurn && ['inProgress', 'running', 'waiting_input'].includes(viewTurn.status)
    ? (Number(viewTurn.startedAt) || 0)
    : 0;
  const authoritative = serverWorkingSince || viewTurnStart || 0;
  if (authoritative > 0) {
    if (tracker && session?.id) {
      tracker.set(session.id, { turnId: session.activeTurnId || null, at: authoritative, authoritative: true });
    }
    return authoritative;
  }

  const prev = tracker && session?.id ? tracker.get(session.id) : null;
  if (prev && (!session?.activeTurnId || !prev.turnId || prev.turnId === session.activeTurnId)) {
    return prev.at;
  }

  const latched = Number(session?.lastUserMessageAt)
    || uuidV7TimestampMs(session?.activeTurnId, now)
    || Number(session?.updatedAt)
    || Number(session?.createdAt)
    || now;
  if (tracker && session?.id) {
    tracker.set(session.id, { turnId: session.activeTurnId || null, at: latched, authoritative: false });
  }
  return latched;
}

export function pruneWorkingTracker(sessions, tracker) {
  if (!tracker) return;
  const activeIds = new Set();
  for (const s of sessions || []) {
    if (isCodexWorkingSession(s) && s?.id) activeIds.add(s.id);
  }
  for (const key of tracker.keys()) {
    if (!activeIds.has(key)) tracker.delete(key);
  }
}

function comparePinned(a, b) {
  const pinDiff = (b.pinned ? 1 : 0) - (a.pinned ? 1 : 0);
  if (pinDiff) return pinDiff;
  if (a.pinned && b.pinned) {
    const orderDiff = (a.pinOrder ?? Infinity) - (b.pinOrder ?? Infinity);
    if (orderDiff) return orderDiff;
  }
  return 0;
}

function activeSortTimestamp(session) {
  return Math.max(
    Number(session?.completedAt) || 0,
    Number(session?.lastUserMessageAt) || 0,
    Number(session?.updatedAt) || 0,
    Number(session?.createdAt) || 0
  );
}

export function partitionAndSortCodexFeed(sessions, { views = null, workingTracker = null, now = Date.now() } = {}) {
  const list = Array.isArray(sessions) ? sessions : [];
  pruneWorkingTracker(list, workingTracker);

  const working = [];
  const active = [];
  const snoozed = [];
  const settled = [];
  for (const s of list) {
    if (isCodexWorkingSession(s)) working.push(s);
    else if (Array.isArray(s?.pendingAttention) && s.pendingAttention.length > 0) active.push(s);
    else if (s?.snooze && (s.snooze.until == null || Number(s.snooze.until) > now)) snoozed.push(s);
    else if (s?.settled) settled.push(s);
    else active.push(s);
  }

  const workingSinceById = new Map();
  for (const s of working) {
    const since = resolveWorkingSince(s, {
      view: views?.get?.(s.id) || null,
      tracker: workingTracker,
      now
    });
    workingSinceById.set(s.id, since);
  }

  working.sort((a, b) => {
    const pin = comparePinned(a, b);
    if (pin) return pin;
    const scoreA = Math.max(Number(a.createdAt) || 0, workingSinceById.get(a.id) || 0);
    const scoreB = Math.max(Number(b.createdAt) || 0, workingSinceById.get(b.id) || 0);
    return (scoreB - scoreA) || String(a.id || '').localeCompare(String(b.id || ''));
  });

  active.sort((a, b) => {
    const pin = comparePinned(a, b);
    if (pin) return pin;
    return (activeSortTimestamp(b) - activeSortTimestamp(a)) || String(a.id || '').localeCompare(String(b.id || ''));
  });

  snoozed.sort((a, b) => {
    const ua = a?.snooze?.until == null ? Infinity : Number(a.snooze.until);
    const ub = b?.snooze?.until == null ? Infinity : Number(b.snooze.until);
    return (ua - ub) || String(a.id || '').localeCompare(String(b.id || ''));
  });

  settled.sort((a, b) => (
    (Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0))
    || String(a.id || '').localeCompare(String(b.id || ''))
  ));

  return { working, active, snoozed, settled, workingSinceById };
}
