import fs from 'node:fs';
import path from 'node:path';

export const DEFAULT_RESUME_PROMPT = '额度已重置，请从上次中断处继续未完成的工作。';

const USAGE_LIMIT_RE = /usage.?limit|rate.?limit|limit reached|too many requests|\b429\b|quota.*(?:exceeded|reached|exhausted)|hit your.*limit|额度.*(?:上限|用完|不足|耗尽)|已达.*上限/i;
const ISO_TS_RE = /\b(20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2}))\b/;
const REL_EN_RE = /(?:resets?|try again|retry|available)\s+(?:in|after)\s+((?:\d+\s*(?:d|days?|h|hours?|hr|hrs|m|mins?|minutes?|s|secs?|seconds?)\s*)+)/i;
const REL_PART_RE = /(\d+)\s*(days?|d|hours?|hrs?|hr|h|minutes?|mins?|m|seconds?|secs?|s)/gi;
const REL_ZH_RE = /(?:约|在)?\s*(\d+)\s*(小时|分钟|秒).*?(?:后|重置)/;
const MAX_ATTEMPTS = 3;
const DEFAULT_BUFFER_MS = 15_000;

export function isUsageLimitError(text) {
  return USAGE_LIMIT_RE.test(String(text || ''));
}

export function parseResetAtFromText(text, nowMs = Date.now()) {
  const source = String(text || '');
  if (!source) return null;

  const isoMatch = source.match(ISO_TS_RE);
  if (isoMatch) {
    const parsed = Date.parse(isoMatch[1]);
    if (Number.isFinite(parsed) && parsed > nowMs) return parsed;
  }

  const enMatch = source.match(REL_EN_RE);
  if (enMatch) {
    let deltaMs = 0;
    REL_PART_RE.lastIndex = 0;
    let part;
    while ((part = REL_PART_RE.exec(enMatch[1])) !== null) {
      const value = Number(part[1]);
      if (!Number.isFinite(value) || value <= 0) continue;
      const unit = part[2].toLowerCase();
      if (unit.startsWith('d')) deltaMs += value * 24 * 60 * 60 * 1000;
      else if (unit.startsWith('h')) deltaMs += value * 60 * 60 * 1000;
      else if (unit.startsWith('m')) deltaMs += value * 60 * 1000;
      else if (unit.startsWith('s')) deltaMs += value * 1000;
    }
    if (deltaMs > 0) return nowMs + deltaMs;
  }

  const zhMatch = source.match(REL_ZH_RE);
  if (zhMatch) {
    const value = Number(zhMatch[1]);
    if (Number.isFinite(value) && value > 0) {
      const unit = zhMatch[2];
      const mult = unit === '小时' ? 3_600_000 : unit === '分钟' ? 60_000 : 1_000;
      return nowMs + value * mult;
    }
  }

  return null;
}

export function resolveQuotaResetAt({ errorText = '', usage = null, preferredWindowMinutes = null, nowMs = Date.now() } = {}) {
  if (preferredWindowMinutes == null) {
    const fromText = parseResetAtFromText(errorText, nowMs);
    if (fromText != null) return { resetAt: fromText, windowMinutes: null };
  }

  const buckets = Array.isArray(usage?.buckets) ? usage.buckets : [];
  const main = buckets.find(b => b?.id === 'codex') || buckets[0] || null;
  const windows = (Array.isArray(main?.windows) ? main.windows : [])
    .map(w => {
      const rawReset = Number(w?.resetsAt);
      const resetMs = Number.isFinite(rawReset) && rawReset > 0 ? (rawReset > 1e12 ? rawReset : rawReset * 1000) : null;
      const minutes = Number(w?.minutes);
      const remaining = w?.remainingPercent == null ? null : Number(w.remainingPercent);
      return {
        minutes: Number.isFinite(minutes) && minutes > 0 ? minutes : null,
        resetMs,
        remaining: Number.isFinite(remaining) ? remaining : null
      };
    })
    .filter(w => w.resetMs != null && w.resetMs > nowMs);

  if (preferredWindowMinutes != null) {
    const match = windows.find(w => w.minutes === Number(preferredWindowMinutes));
    if (match) return { resetAt: match.resetMs, windowMinutes: match.minutes };
    return { resetAt: null, windowMinutes: null };
  }

  const exhausted = windows.filter(w => w.remaining != null && w.remaining <= 2);
  if (exhausted.length) {
    exhausted.sort((a, b) => b.resetMs - a.resetMs);
    return { resetAt: exhausted[0].resetMs, windowMinutes: exhausted[0].minutes };
  }

  if (errorText) {
    const standard = windows.filter(w => w.minutes === 300 || w.minutes === 10080);
    const pool = standard.length ? standard : windows;
    if (pool.length) {
      pool.sort((a, b) => a.resetMs - b.resetMs);
      return { resetAt: pool[0].resetMs, windowMinutes: pool[0].minutes };
    }
  }

  return { resetAt: null, windowMinutes: null };
}

function publicEntry(entry) {
  if (!entry) return null;
  return {
    sessionId: entry.sessionId,
    resetAt: entry.resetAt ?? null,
    windowMinutes: entry.windowMinutes ?? null,
    autoResume: Boolean(entry.autoResume),
    status: entry.status || 'detected',
    sourceTurnId: entry.sourceTurnId || null,
    attempts: Number(entry.attempts) || 0,
    armedAt: entry.armedAt ?? null,
    lastAttemptAt: entry.lastAttemptAt ?? null,
    lastError: entry.lastError || '',
    prompt: entry.prompt || DEFAULT_RESUME_PROMPT
  };
}

export class LimitRecoveryManager {
  constructor({ file = null, now = Date.now } = {}) {
    this.file = file;
    this.now = now;
    this.data = { globalAutoResume: false, entries: {} };
    this._load();
  }

  _load() {
    if (!this.file || !fs.existsSync(this.file)) return;
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      if (parsed && typeof parsed === 'object') {
        this.data = {
          globalAutoResume: Boolean(parsed.globalAutoResume),
          entries: parsed.entries && typeof parsed.entries === 'object' && !Array.isArray(parsed.entries)
            ? parsed.entries
            : {}
        };
      }
    } catch {
      this.data = { globalAutoResume: false, entries: {} };
    }
  }

  _save() {
    if (!this.file) return;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
    fs.renameSync(tmp, this.file);
  }

  settings() {
    return { autoResume: Boolean(this.data.globalAutoResume) };
  }

  setGlobalAutoResume(enabled) {
    this.data.globalAutoResume = Boolean(enabled);
    this._save();
    return this.settings();
  }

  forSession(sessionId) {
    const entry = sessionId ? this.data.entries[sessionId] : null;
    return publicEntry(entry);
  }

  observeSessionFailure(session, errorText, usage) {
    if (!session?.id || !isUsageLimitError(errorText)) {
      return { detected: false, changed: false };
    }
    const nowMs = this.now();
    const existing = this.data.entries[session.id] || null;
    const { resetAt, windowMinutes } = resolveQuotaResetAt({ errorText, usage, nowMs });

    if (existing?.status === 'resuming') {
      const attempts = Number(existing.attempts) || 1;
      if (attempts >= MAX_ATTEMPTS) {
        this.data.entries[session.id] = {
          ...existing,
          autoResume: false,
          status: 'exhausted',
          resetAt: resetAt ?? existing.resetAt ?? null,
          windowMinutes: windowMinutes ?? existing.windowMinutes ?? null,
          lastError: String(errorText || '').slice(0, 300)
        };
      } else {
        const nextReset = resetAt && resetAt > nowMs ? resetAt : nowMs + 3 * 60_000;
        this.data.entries[session.id] = {
          ...existing,
          autoResume: true,
          status: 'armed',
          resetAt: nextReset,
          windowMinutes: windowMinutes ?? existing.windowMinutes ?? null,
          attempts,
          lastError: String(errorText || '').slice(0, 300)
        };
      }
      this._save();
      return { detected: true, changed: true, entry: this.forSession(session.id) };
    }

    const armed = Boolean(existing?.autoResume || this.data.globalAutoResume);
    const keepAttempts = existing?.status === 'armed' && existing.lastAttemptAt && (nowMs - existing.lastAttemptAt) < 10_000
      ? Number(existing.attempts) || 0
      : 0;
    this.data.entries[session.id] = {
      sessionId: session.id,
      deviceId: session.deviceId || '',
      resetAt: resetAt ?? (existing?.resetAt && existing.resetAt > nowMs ? existing.resetAt : null),
      windowMinutes: windowMinutes ?? existing?.windowMinutes ?? null,
      manualWindow: Boolean(existing?.manualWindow),
      autoResume: armed,
      status: armed ? 'armed' : 'detected',
      sourceTurnId: session.activeTurnId || session.turns?.at(-1)?.id || existing?.sourceTurnId || null,
      attempts: keepAttempts,
      armedAt: armed ? (existing?.armedAt || nowMs) : null,
      lastAttemptAt: keepAttempts ? existing.lastAttemptAt : null,
      lastError: String(errorText || '').slice(0, 300),
      prompt: existing?.prompt || DEFAULT_RESUME_PROMPT
    };
    this._save();
    return { detected: true, changed: true, entry: this.forSession(session.id) };
  }

  observeUsageUpdate(deviceId, usage) {
    const nowMs = this.now();
    const affected = [];
    let dirty = false;
    for (const [sessionId, entry] of Object.entries(this.data.entries)) {
      if (!entry || entry.deviceId !== deviceId) continue;
      if (!['detected', 'armed'].includes(entry.status)) continue;
      if (entry.manualWindow) continue;
      const { resetAt, windowMinutes } = resolveQuotaResetAt({
        errorText: entry.lastError,
        usage,
        nowMs
      });
      if (resetAt != null && (entry.resetAt !== resetAt || entry.windowMinutes !== windowMinutes)) {
        entry.resetAt = resetAt;
        entry.windowMinutes = windowMinutes;
        dirty = true;
        affected.push(sessionId);
      }
    }
    if (dirty) this._save();
    return affected;
  }

  setSessionAutoResume(session, { enabled, resetAt = null, windowMinutes = null, prompt = null, usage = null } = {}) {
    if (!session?.id) throw new Error('对话不存在。');
    const nowMs = this.now();
    const existing = this.data.entries[session.id] || null;
    if (!enabled) {
      if (!existing) return null;
      if (existing.lastError) {
        this.data.entries[session.id] = {
          ...existing,
          autoResume: false,
          status: 'detected',
          armedAt: null
        };
      } else {
        delete this.data.entries[session.id];
      }
      this._save();
      return this.forSession(session.id);
    }

    let resolvedResetAt = null;
    let resolvedWindow = windowMinutes != null ? Number(windowMinutes) : (existing?.windowMinutes ?? null);

    if (resetAt != null) {
      const n = Number(resetAt);
      const parsed = Number.isFinite(n) ? (n > 1e12 ? n : n * 1000) : Date.parse(String(resetAt));
      if (Number.isFinite(parsed) && parsed > nowMs) {
        resolvedResetAt = parsed;
      }
    }
    if (resolvedResetAt == null && windowMinutes == null && existing?.resetAt && existing.resetAt > nowMs) {
      resolvedResetAt = existing.resetAt;
    }
    if (resolvedResetAt == null) {
      const fromUsage = resolveQuotaResetAt({
        errorText: existing?.lastError || 'usage limit',
        usage,
        preferredWindowMinutes: windowMinutes,
        nowMs
      });
      resolvedResetAt = fromUsage.resetAt;
      if (fromUsage.windowMinutes != null) resolvedWindow = fromUsage.windowMinutes;
    }
    if (resolvedResetAt == null) {
      throw new Error('暂未获取到下次额度重置时间，请先刷新额度后再开启自动继续。');
    }

    this.data.entries[session.id] = {
      sessionId: session.id,
      deviceId: session.deviceId || '',
      resetAt: resolvedResetAt,
      windowMinutes: resolvedWindow ?? null,
      manualWindow: Boolean(windowMinutes),
      autoResume: true,
      status: 'armed',
      sourceTurnId: session.turns?.at(-1)?.id || existing?.sourceTurnId || null,
      attempts: 0,
      armedAt: nowMs,
      lastAttemptAt: null,
      lastError: existing?.lastError || '',
      prompt: (prompt && String(prompt).trim()) || existing?.prompt || DEFAULT_RESUME_PROMPT
    };
    this._save();
    return this.forSession(session.id);
  }

  clearSession(sessionId, { keepIfResuming = false } = {}) {
    const entry = this.data.entries[sessionId];
    if (!entry) return false;
    if (keepIfResuming && entry.status === 'resuming') return false;
    delete this.data.entries[sessionId];
    this._save();
    return true;
  }

  dueEntries(nowMs = this.now(), bufferMs = DEFAULT_BUFFER_MS) {
    const due = [];
    for (const entry of Object.values(this.data.entries)) {
      if (!entry) continue;
      if (entry.autoResume !== true || entry.status !== 'armed') continue;
      const resetAt = Number(entry.resetAt);
      if (!Number.isFinite(resetAt) || resetAt <= 0) continue;
      if ((Number(entry.attempts) || 0) >= MAX_ATTEMPTS) continue;
      if (nowMs >= resetAt + bufferMs) due.push(publicEntry(entry));
    }
    return due;
  }

  markResuming(sessionId) {
    const entry = this.data.entries[sessionId];
    if (!entry) return null;
    entry.status = 'resuming';
    entry.lastAttemptAt = this.now();
    entry.attempts = (Number(entry.attempts) || 0) + 1;
    this._save();
    return publicEntry(entry);
  }

  markRetryAfterError(sessionId, errorText, backoffMs = 60_000) {
    const entry = this.data.entries[sessionId];
    if (!entry) return null;
    const nowMs = this.now();
    if ((Number(entry.attempts) || 0) < MAX_ATTEMPTS) {
      entry.status = 'armed';
      entry.autoResume = true;
      entry.resetAt = Math.max(Number(entry.resetAt) || 0, nowMs + backoffMs);
      entry.lastError = String(errorText || '').slice(0, 300);
    } else {
      entry.status = 'exhausted';
      entry.autoResume = false;
      entry.lastError = String(errorText || '').slice(0, 300);
    }
    this._save();
    return publicEntry(entry);
  }
}
