export function pinnedSessions(preferences){return Array.isArray(preferences.pinnedSessions)?[...new Set(preferences.pinnedSessions.filter(id=>typeof id==='string'))]:[];}
export function sessionPin(preferences,id){const index=pinnedSessions(preferences).indexOf(id);return {pinned:index>=0,pinOrder:index>=0?index:null};}
export function setSessionPinned(preferences,id,value){
  if(typeof value!=='boolean')throw new Error('请选择置顶或取消置顶。');
  const ids=pinnedSessions(preferences),previous=ids.includes(id);
  if(value&&!previous&&ids.length>=200)throw new Error('置顶对话已达到上限，请先取消部分置顶。');
  preferences.pinnedSessions=value?previous?ids:[...ids,id]:ids.filter(item=>item!==id);
  return sessionPin(preferences,id);
}
export function settledSessions(preferences){return Array.isArray(preferences.settledSessions)?[...new Set(preferences.settledSessions.filter(id=>typeof id==='string'))]:[];}
export function sessionSettled(preferences,id){return settledSessions(preferences).includes(id);}
export function setSessionSettled(preferences,id,value){
  if(typeof value!=='boolean')throw new Error('请选择标记已搞定或移回活跃。');
  let ids=settledSessions(preferences).filter(item=>item!==id);
  if(value){
    ids.push(id);
    if(ids.length>2000)ids=ids.slice(ids.length-2000);
  }
  preferences.settledSessions=ids;
  return value;
}
export function sideChatParents(preferences){
  const raw=preferences?.sideChatParents;
  if(!raw||typeof raw!=='object'||Array.isArray(raw))return {};
  const out={};
  for(const [child,parent] of Object.entries(raw)){
    if(typeof child==='string'&&child&&typeof parent==='string'&&parent&&child!==parent)out[child]=parent;
  }
  return out;
}
export function sessionParentId(preferences,id){return sideChatParents(preferences)[id]||null;}
export function sideChatChildren(preferences,parentId){
  if(!parentId)return [];
  const map=sideChatParents(preferences);
  return Object.entries(map).filter(([,parent])=>parent===parentId).map(([child])=>child);
}
export function setSessionSideChatParent(preferences,childId,parentId){
  if(typeof childId!=='string'||!childId||typeof parentId!=='string'||!parentId||childId===parentId){
    throw new Error('无效的侧聊关联参数。');
  }
  const map=sideChatParents(preferences);
  map[childId]=parentId;
  const entries=Object.entries(map);
  preferences.sideChatParents=Object.fromEntries(entries.length>1000?entries.slice(entries.length-1000):entries);
  return parentId;
}
export function removeSessionSideChatParent(preferences,childId){
  if(typeof childId!=='string'||!childId)return false;
  const map=sideChatParents(preferences);
  if(!Object.hasOwn(map,childId))return false;
  delete map[childId];
  preferences.sideChatParents=map;
  return true;
}

const VALID_SNOOZE_MODES = new Set(['1h', 'tomorrow', 'quota_reset', 'custom']);
const MAX_SNOOZED = 500;

function normalizeQuotaWindows(usage, now = Date.now()) {
  const buckets = Array.isArray(usage?.buckets) ? usage.buckets : [];
  const main = buckets.find(b => b?.id === 'codex') || buckets[0] || null;
  return (Array.isArray(main?.windows) ? main.windows : [])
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
    });
}

function pickQuotaWindow(usage, { windowMinutes = null, now = Date.now() } = {}) {
  const future = normalizeQuotaWindows(usage, now).filter(w => w.resetMs != null && w.resetMs > now);
  if (windowMinutes != null) {
    const exact = future.find(w => w.minutes === Number(windowMinutes));
    if (exact) return exact;
  }
  const exhausted = future.filter(w => w.remaining != null && w.remaining <= 2);
  if (exhausted.length) {
    exhausted.sort((a, b) => b.resetMs - a.resetMs);
    return exhausted[0];
  }
  const standard = future.filter(w => w.minutes === 300 || w.minutes === 10080);
  const pool = standard.length ? standard : future;
  if (pool.length) {
    pool.sort((a, b) => a.resetMs - b.resetMs);
    return pool[0];
  }
  return null;
}

export function snoozedSessionsMap(preferences) {
  const raw = preferences?.snoozedSessions;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [id, entry] of Object.entries(raw)) {
    if (!id || !entry || typeof entry !== 'object') continue;
    const mode = VALID_SNOOZE_MODES.has(entry.mode) ? entry.mode : 'custom';
    const rawUntil = entry.until == null ? null : Number(entry.until);
    const until = rawUntil != null && Number.isFinite(rawUntil) && rawUntil > 0 ? rawUntil : null;
    if (mode !== 'quota_reset' && until == null) continue;
    const windowMinutes = entry.windowMinutes == null ? null : (Number.isFinite(Number(entry.windowMinutes)) ? Number(entry.windowMinutes) : null);
    const createdAt = Number.isFinite(Number(entry.createdAt)) && Number(entry.createdAt) > 0 ? Number(entry.createdAt) : 0;
    const label = typeof entry.label === 'string' ? entry.label.slice(0, 40) : '';
    out[id] = { until, mode, windowMinutes, createdAt, label };
  }
  return out;
}

export function sessionSnooze(preferences, id) {
  if (!id) return null;
  const map = snoozedSessionsMap(preferences);
  return map[id] || null;
}

export function setSessionSnooze(preferences, id, entry) {
  if (!id || typeof id !== 'string') throw new Error('无效的对话 ID。');
  const map = snoozedSessionsMap(preferences);
  if (entry === null || entry === false) {
    if (Object.hasOwn(map, id)) {
      delete map[id];
      preferences.snoozedSessions = map;
    }
    return null;
  }
  if (!entry || typeof entry !== 'object') throw new Error('无效的延后参数。');
  const mode = String(entry.mode || '');
  if (!VALID_SNOOZE_MODES.has(mode)) throw new Error('不支持的延后提醒类型。');
  const rawUntil = entry.until == null ? null : Number(entry.until);
  if (mode !== 'quota_reset' && !(rawUntil != null && Number.isFinite(rawUntil) && rawUntil > 0)) {
    throw new Error('无效的延后提醒时间。');
  }
  const normalized = {
    until: rawUntil != null && Number.isFinite(rawUntil) && rawUntil > 0 ? rawUntil : null,
    mode,
    windowMinutes: entry.windowMinutes == null ? null : (Number.isFinite(Number(entry.windowMinutes)) ? Number(entry.windowMinutes) : null),
    createdAt: Number.isFinite(Number(entry.createdAt)) && Number(entry.createdAt) > 0 ? Number(entry.createdAt) : Date.now(),
    label: typeof entry.label === 'string' ? entry.label.slice(0, 40) : ''
  };
  setSessionSettled(preferences, id, false);
  delete map[id];
  map[id] = normalized;
  const entries = Object.entries(map);
  preferences.snoozedSessions = Object.fromEntries(entries.length > MAX_SNOOZED ? entries.slice(entries.length - MAX_SNOOZED) : entries);
  return normalized;
}

export function resolveSnoozeTarget({ mode, until = null, windowMinutes = null, usage = null, now = Date.now() } = {}) {
  if (mode === '1h') {
    return { mode: '1h', until: now + 3_600_000, windowMinutes: null, label: '1 小时后', createdAt: now };
  }
  if (mode === 'tomorrow') {
    const d = new Date(now);
    d.setDate(d.getDate() + 1);
    d.setHours(9, 0, 0, 0);
    return { mode: 'tomorrow', until: d.getTime(), windowMinutes: null, label: '明天 09:00', createdAt: now };
  }
  if (mode === 'quota_reset') {
    const match = pickQuotaWindow(usage, { windowMinutes, now });
    const resolvedMinutes = match?.minutes ?? (windowMinutes != null && Number.isFinite(Number(windowMinutes)) ? Number(windowMinutes) : 300);
    return {
      mode: 'quota_reset',
      until: match?.resetMs ?? null,
      windowMinutes: resolvedMinutes,
      label: resolvedMinutes === 10080 ? '周额度重置时' : '额度重置时',
      createdAt: now
    };
  }
  if (mode === 'custom') {
    const ts = Number(until);
    if (!Number.isFinite(ts) || ts <= now + 5_000) throw new Error('请选择未来的提醒时间。');
    return { mode: 'custom', until: ts, windowMinutes: null, label: '定时提醒', createdAt: now };
  }
  throw new Error('不支持的延后提醒类型。');
}

export function backfillQuotaSnoozes(preferences, { deviceId, usage, getDeviceId, now = Date.now() } = {}) {
  if (!deviceId || !usage || typeof getDeviceId !== 'function') return [];
  const map = snoozedSessionsMap(preferences);
  const updated = [];
  for (const [sessionId, entry] of Object.entries(map)) {
    if (entry.mode !== 'quota_reset' || entry.until != null) continue;
    if (getDeviceId(sessionId) !== deviceId) continue;
    const match = pickQuotaWindow(usage, { windowMinutes: entry.windowMinutes, now });
    if (match?.resetMs) {
      map[sessionId] = {
        ...entry,
        until: match.resetMs,
        windowMinutes: match.minutes ?? entry.windowMinutes,
        label: (match.minutes ?? entry.windowMinutes) === 10080 ? '周额度重置时' : '额度重置时'
      };
      updated.push(sessionId);
    }
  }
  if (updated.length) preferences.snoozedSessions = map;
  return updated;
}

export function findDueSnoozes(preferences, { now = Date.now(), usageByDevice = null, getDeviceId = null } = {}) {
  const map = snoozedSessionsMap(preferences);
  const due = [];
  for (const [sessionId, entry] of Object.entries(map)) {
    if (entry.until != null && now >= entry.until) {
      due.push({ sessionId, entry, reason: entry.mode === 'quota_reset' ? 'quota_reset' : 'time' });
      continue;
    }
    if (entry.mode === 'quota_reset' && usageByDevice && typeof getDeviceId === 'function') {
      const devId = getDeviceId(sessionId);
      const usage = devId ? usageByDevice.get(devId) : null;
      if (!usage) continue;
      const windows = normalizeQuotaWindows(usage, now);
      const match = entry.windowMinutes != null
        ? windows.find(w => w.minutes === entry.windowMinutes)
        : (windows.find(w => w.minutes === 300) || windows.find(w => w.minutes === 10080) || windows[0]);
      if (!match) continue;
      if (match.remaining != null && match.remaining >= 95 && entry.until != null && now >= entry.until - 60_000) {
        due.push({ sessionId, entry, reason: 'quota_reset' });
      } else if (entry.createdAt && (now - entry.createdAt) > 120_000 && entry.until != null && match.resetMs != null && match.resetMs > entry.until + 60_000) {
        due.push({ sessionId, entry, reason: 'quota_reset' });
      }
    }
  }
  return due;
}
