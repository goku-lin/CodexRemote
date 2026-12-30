import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DEFAULT_RESUME_PROMPT,
  LimitRecoveryManager,
  isUsageLimitError,
  parseResetAtFromText,
  resolveQuotaResetAt
} from '../src/limit-recovery.mjs';

test('isUsageLimitError identifies quota/rate limits and ignores ordinary errors', () => {
  assert.equal(isUsageLimitError('You have hit your usage limit. Try again in 2h.'), true);
  assert.equal(isUsageLimitError('HTTP 429 Too Many Requests: rate_limit_exceeded'), true);
  assert.equal(isUsageLimitError('已达到 5 小时额度上限'), true);
  assert.equal(isUsageLimitError('SyntaxError: Unexpected token }'), false);
  assert.equal(isUsageLimitError('ECONNREFUSED 127.0.0.1:4317'), false);
});

test('parseResetAtFromText handles ISO timestamps and English/Chinese relative waits', () => {
  const now = Date.parse('2026-12-28T12:00:00.000Z');
  assert.equal(
    parseResetAtFromText('Limit reached. Reset at 2026-12-28T15:30:00.000Z', now),
    Date.parse('2026-12-28T15:30:00.000Z')
  );
  assert.equal(
    parseResetAtFromText('Usage limit reached. Resets in 2h 15m.', now),
    now + (2 * 60 + 15) * 60_000
  );
  assert.equal(
    parseResetAtFromText('额度已用完，约 3 小时后重置', now),
    now + 3 * 3_600_000
  );
  assert.equal(parseResetAtFromText('Expired 2020-01-01T00:00:00Z', now), null);
});

test('resolveQuotaResetAt picks the latest exhausted window and honors explicit window preference', () => {
  const now = Date.parse('2026-12-28T12:00:00.000Z');
  const fiveHour = Math.floor((now + 2 * 3_600_000) / 1000);
  const weekly = Math.floor((now + 48 * 3_600_000) / 1000);
  const usage = {
    buckets: [{
      id: 'codex',
      windows: [
        { minutes: 300, remainingPercent: 0, resetsAt: fiveHour },
        { minutes: 10080, remainingPercent: 0, resetsAt: weekly }
      ]
    }]
  };
  assert.deepEqual(resolveQuotaResetAt({ errorText: 'usage limit', usage, nowMs: now }), {
    resetAt: weekly * 1000,
    windowMinutes: 10080
  });
  assert.deepEqual(resolveQuotaResetAt({ usage, preferredWindowMinutes: 300, nowMs: now }), {
    resetAt: fiveHour * 1000,
    windowMinutes: 300
  });
  const onlyFiveHour = {
    buckets: [{
      id: 'codex',
      windows: [
        { minutes: 300, remainingPercent: 0, resetsAt: fiveHour },
        { minutes: 10080, remainingPercent: 52, resetsAt: weekly }
      ]
    }]
  };
  assert.deepEqual(resolveQuotaResetAt({ errorText: 'usage limit', usage: onlyFiveHour, nowMs: now }), {
    resetAt: fiveHour * 1000,
    windowMinutes: 300
  });
});

test('LimitRecoveryManager persists state, refines resetAt, schedules after buffer, and caps retries at 3', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-lr-'));
  const file = path.join(dir, 'limit-recovery.json');
  let now = Date.parse('2026-12-28T12:00:00.000Z');
  const mgr = new LimitRecoveryManager({ file, now: () => now });
  const session = { id: 's1', deviceId: 'local', turns: [{ id: 'turn-1' }] };

  const detected = mgr.observeSessionFailure(session, 'You have hit your usage limit.', null);
  assert.equal(detected.detected, true);
  assert.equal(mgr.forSession('s1').autoResume, false);
  assert.equal(mgr.forSession('s1').status, 'detected');

  const futureSec = Math.floor((now + 60 * 60_000) / 1000);
  const refined = mgr.observeUsageUpdate('local', {
    buckets: [{ id: 'codex', windows: [{ minutes: 300, remainingPercent: 0, resetsAt: futureSec }] }]
  });
  assert.deepEqual(refined, ['s1']);
  assert.equal(mgr.forSession('s1').resetAt, futureSec * 1000);

  mgr.setSessionAutoResume(session, { enabled: true });
  assert.equal(mgr.forSession('s1').autoResume, true);
  assert.equal(mgr.forSession('s1').prompt, DEFAULT_RESUME_PROMPT);

  // Reload from disk verifies persistence
  const reloaded = new LimitRecoveryManager({ file, now: () => now });
  assert.equal(reloaded.forSession('s1').status, 'armed');
  assert.equal(reloaded.dueEntries(futureSec * 1000 + 5_000).length, 0, 'waits for 15s post-reset buffer');
  assert.equal(reloaded.dueEntries(futureSec * 1000 + 20_000).length, 1);

  // 3 failed auto-resumes cap at exhausted
  for (let i = 1; i <= 3; i++) {
    now = futureSec * 1000 + i * 300_000;
    reloaded.markResuming('s1');
    reloaded.observeSessionFailure(session, 'rate limit exceeded', null);
  }
  assert.equal(reloaded.forSession('s1').status, 'exhausted');
  assert.equal(reloaded.forSession('s1').autoResume, false);

  assert.equal(reloaded.clearSession('s1'), true);
  assert.equal(reloaded.forSession('s1'), null);
  fs.rmSync(dir, { recursive: true, force: true });
});
