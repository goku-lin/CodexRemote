const WORKING_STATUSES = new Set(['running', 'starting', 'waiting_approval', 'waiting_input', 'interrupting']);

function pad2(value) {
  return String(value).padStart(2, '0');
}

function formatClock(ms) {
  const d = new Date(ms);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function sameLocalDay(aMs, bMs) {
  const a = new Date(aMs);
  const b = new Date(bMs);
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

function isTomorrowLocal(targetMs, nowMs) {
  const t = new Date(nowMs);
  t.setDate(t.getDate() + 1);
  return sameLocalDay(targetMs, t.getTime());
}

export function isSessionSnoozed(session, now = Date.now()) {
  const snooze = session?.snooze;
  if (!snooze || typeof snooze !== 'object') return false;
  if (WORKING_STATUSES.has(session?.status)) return false;
  if (Array.isArray(session?.pendingAttention) && session.pendingAttention.length > 0) return false;
  if (snooze.until == null) return true;
  const until = Number(snooze.until);
  return Number.isFinite(until) && until > now;
}

export function formatSnoozeCountdownZh(snooze, now = Date.now()) {
  if (!snooze || typeof snooze !== 'object') return '';
  if (snooze.until == null) return '等待额度重置';
  const until = Number(snooze.until);
  if (!Number.isFinite(until)) return '';
  const diff = until - now;
  const prefix = snooze.mode === 'quota_reset' ? '额度 · ' : '';
  if (diff <= 60_000) return `${prefix}即将唤醒`;
  if (diff < 3_600_000) return `${prefix}${Math.ceil(diff / 60_000)} 分钟后`;
  if (sameLocalDay(until, now)) return `${prefix}${formatClock(until)}`;
  if (isTomorrowLocal(until, now)) return `${prefix}明天 ${formatClock(until)}`;
  const d = new Date(until);
  return `${prefix}${d.getMonth() + 1}/${d.getDate()} ${formatClock(until)}`;
}

function resolveQuotaResetOption(usage, nowMs) {
  const buckets = Array.isArray(usage?.buckets) ? usage.buckets : [];
  const main = buckets.find(b => b?.id === 'codex') || buckets[0] || null;
  const windows = (Array.isArray(main?.windows) ? main.windows : [])
    .map(w => {
      const raw = Number(w?.resetsAt);
      const resetMs = Number.isFinite(raw) && raw > 0 ? (raw > 1e12 ? raw : raw * 1000) : null;
      const minutes = Number(w?.minutes);
      const remaining = w?.remainingPercent == null ? null : Number(w.remainingPercent);
      return {
        minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
        resetMs,
        remaining: Number.isFinite(remaining) ? remaining : null
      };
    })
    .filter(w => w.resetMs != null && w.resetMs > nowMs);

  let picked = null;
  const exhausted = windows.filter(w => w.remaining != null && w.remaining <= 2);
  if (exhausted.length) {
    exhausted.sort((a, b) => b.resetMs - a.resetMs);
    picked = exhausted[0];
  } else {
    const standard = windows.filter(w => w.minutes === 300 || w.minutes === 10080);
    const pool = standard.length ? standard : windows;
    if (pool.length) {
      pool.sort((a, b) => a.resetMs - b.resetMs);
      picked = pool[0];
    }
  }

  if (!picked) {
    return { mode: 'quota_reset', label: '等到额度重置', hint: '等待读取额度', windowMinutes: null };
  }
  const winTag = picked.minutes === 10080 ? '周额度 ' : picked.minutes === 300 ? '5h ' : '';
  const when = sameLocalDay(picked.resetMs, nowMs)
    ? formatClock(picked.resetMs)
    : isTomorrowLocal(picked.resetMs, nowMs)
      ? `明天 ${formatClock(picked.resetMs)}`
      : `${new Date(picked.resetMs).getMonth() + 1}/${new Date(picked.resetMs).getDate()} ${formatClock(picked.resetMs)}`;
  return {
    mode: 'quota_reset',
    label: '等到额度重置',
    hint: `${winTag}${when}`,
    windowMinutes: picked.minutes
  };
}

export function computeSnoozeOptions({ usage = null, now = Date.now() } = {}) {
  const oneHourMs = now + 3_600_000;
  return [
    { mode: '1h', label: '1 小时后', hint: formatClock(oneHourMs), windowMinutes: null },
    { mode: 'tomorrow', label: '明天上午 9 点', hint: '明天 09:00', windowMinutes: null },
    resolveQuotaResetOption(usage, now)
  ];
}
