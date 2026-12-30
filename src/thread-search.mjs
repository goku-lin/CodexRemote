import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import { createZstdDecompress } from 'node:zlib';
import { messageText, isContextOnlyUserMessage } from './rollout.mjs';

const DEFAULT_CODEX_HOME = () => process.env.CODEX_HOME || path.join(os.homedir(), '.codex');
const FAST_LINE_HINT_RE = /"userMessage"|"agentMessage"|"type"\s*:\s*"message"/;

export function extractMessageSnippet(text, query, { radius = 56 } = {}) {
  const cleanQuery = String(query ?? '').trim();
  if (!cleanQuery) return null;
  const normalized = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!normalized) return null;
  const lowerText = normalized.toLowerCase();
  const lowerQuery = cleanQuery.toLowerCase();
  const idx = lowerText.indexOf(lowerQuery);
  if (idx === -1) return null;
  const matchLength = lowerQuery.length;
  const start = Math.max(0, idx - radius);
  const end = Math.min(normalized.length, idx + matchLength + radius);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < normalized.length ? '…' : '';
  return {
    snippet: `${prefix}${normalized.slice(start, end)}${suffix}`,
    matchStart: prefix.length + (idx - start),
    matchLength
  };
}

export async function extractRolloutMessages(rolloutPath, {
  maxBytesPerFile = 20 * 1024 * 1024,
  maxTextChars = 80_000
} = {}) {
  if (!rolloutPath || typeof rolloutPath !== 'string') return [];
  let stat;
  try {
    stat = await fs.promises.stat(rolloutPath);
  } catch {
    return [];
  }
  if (!stat.isFile() || stat.size > maxBytesPerFile) return [];

  const fileStream = fs.createReadStream(rolloutPath);
  const inputStream = rolloutPath.toLowerCase().endsWith('.zst')
    ? fileStream.pipe(createZstdDecompress())
    : fileStream;

  const rl = readline.createInterface({ input: inputStream, crlfDelay: Infinity });
  const messages = [];
  let totalChars = 0;
  try {
    for await (const line of rl) {
      if (!line || line.length < 20 || !FAST_LINE_HINT_RE.test(line)) continue;
      let entry;
      try {
        entry = JSON.parse(line);
      } catch {
        continue;
      }
      const p = entry?.payload;
      if (!p || typeof p !== 'object') continue;
      const at = Number(p.completed_at_ms) || Number(p.started_at_ms) || Date.parse(entry.timestamp) || 0;

      let role = null;
      let text = '';
      if (entry.type === 'event_msg' && p.type === 'item_completed' && p.item) {
        const itemType = String(p.item.type || '').replace(/^./, ch => ch.toLowerCase());
        if (itemType === 'userMessage' || itemType === 'agentMessage') {
          text = String(p.item.text || messageText(p.item.content) || '').trim();
          if (itemType === 'userMessage' && isContextOnlyUserMessage(text)) continue;
          role = itemType === 'userMessage' ? 'user' : 'assistant';
        }
      } else if (entry.type === 'response_item' && p.type === 'message') {
        if (p.role === 'user' || p.role === 'assistant') {
          text = String(messageText(p.content) || '').trim();
          if (p.role === 'user' && isContextOnlyUserMessage(text)) continue;
          role = p.role;
        }
      }

      if (!role || !text) continue;
      const remaining = maxTextChars - totalChars;
      if (remaining <= 0) break;
      const kept = text.length > remaining ? text.slice(0, remaining) : text;
      messages.push({ role, text: kept, at });
      totalChars += kept.length;
      if (totalChars >= maxTextChars) break;
    }
  } catch {
    // Return messages extracted before stream error/truncation.
  } finally {
    rl.close();
    inputStream.destroy?.();
    fileStream.destroy?.();
  }
  return messages;
}

function extractMemorySessionMessages(session) {
  const events = Array.isArray(session?.events) ? session.events : [];
  if (!events.length) return [];
  const messages = [];
  for (const ev of events) {
    if (!ev || typeof ev !== 'object') continue;
    if (ev.type === 'user_message' && ev.text) {
      const text = String(ev.text).trim();
      if (text && !isContextOnlyUserMessage(text)) {
        messages.push({ role: 'user', text, at: Number(ev.at) || 0 });
      }
    } else if (ev.type === 'assistant_message' && ev.text) {
      const text = String(ev.text).trim();
      if (text) {
        messages.push({ role: 'assistant', text, at: Number(ev.at) || 0 });
      }
    } else if (ev.type === 'codex' && ev.message?.method === 'item/completed') {
      const item = ev.message.params?.item;
      if (!item) continue;
      const itemType = String(item.type || '').replace(/^./, ch => ch.toLowerCase());
      if (itemType === 'userMessage' || itemType === 'agentMessage') {
        const text = String(item.text || messageText(item.content) || '').trim();
        if (!text) continue;
        if (itemType === 'userMessage' && isContextOnlyUserMessage(text)) continue;
        messages.push({
          role: itemType === 'userMessage' ? 'user' : 'assistant',
          text,
          at: Number(ev.at) || Number(item.completedAt) || Number(item.at) || 0
        });
      }
    }
  }
  return messages;
}

function findLatestMatch(messages, query) {
  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    const hit = extractMessageSnippet(msg.text, query);
    if (hit) return { role: msg.role, snippet: hit.snippet, at: msg.at || 0 };
  }
  return null;
}

export function createThreadSearcher({
  codexHome = DEFAULT_CODEX_HOME(),
  maxCacheEntries = 160,
  pathCacheTtlMs = 15_000,
  now = Date.now
} = {}) {
  const fileCache = new Map(); // rolloutPath -> { mtimeMs, size, messages }
  let pathCache = { at: 0, map: new Map() };

  function loadRolloutPaths() {
    const ts = now();
    if (pathCache.at && ts - pathCache.at < pathCacheTtlMs) {
      return pathCache.map;
    }
    const map = new Map();
    const dbPath = path.join(codexHome, 'state_5.sqlite');
    if (fs.existsSync(dbPath)) {
      let db = null;
      try {
        db = new DatabaseSync(dbPath, { open: true, readOnly: true });
        const rows = db.prepare(
          'SELECT id, rollout_path FROM threads WHERE archived = 0 ORDER BY updated_at DESC LIMIT 300'
        ).all();
        for (const row of rows) {
          if (row?.id && row?.rollout_path) {
            map.set(String(row.id), String(row.rollout_path));
          }
        }
      } catch {
        // Ignore unavailable sqlite snapshot; memory fallback still runs.
      } finally {
        try { db?.close?.(); } catch {}
      }
    }
    pathCache = { at: ts, map };
    return map;
  }

  function getCachedMessages(rolloutPath, stat) {
    const entry = fileCache.get(rolloutPath);
    if (!entry) return null;
    if (entry.mtimeMs !== stat.mtimeMs || entry.size !== stat.size) {
      fileCache.delete(rolloutPath);
      return null;
    }
    // Refresh LRU position.
    fileCache.delete(rolloutPath);
    fileCache.set(rolloutPath, entry);
    return entry.messages;
  }

  function setCachedMessages(rolloutPath, stat, messages) {
    fileCache.delete(rolloutPath);
    fileCache.set(rolloutPath, { mtimeMs: stat.mtimeMs, size: stat.size, messages });
    while (fileCache.size > maxCacheEntries) {
      fileCache.delete(fileCache.keys().next().value);
    }
  }

  async function search({
    query,
    sessions = [],
    limit = 24,
    maxFiles = 120,
    budgetMs = 600,
    concurrency = 8
  } = {}) {
    const cleanQuery = String(query ?? '').trim();
    if (cleanQuery.length < 2) {
      return { query: cleanQuery, bodyMatches: [], scannedCount: 0, truncated: false, elapsedMs: 0 };
    }
    const start = now();
    const maxResults = Math.max(1, Math.min(100, Number(limit) || 24));
    const maxScanFiles = Math.max(1, Math.min(300, Number(maxFiles) || 120));
    const deadline = start + Math.max(50, Number(budgetMs) || 600);
    const workerCount = Math.max(1, Math.min(16, Number(concurrency) || 8));

    const candidates = (Array.isArray(sessions) ? sessions : [])
      .filter(s => s && !s.hidden && !s.archived && !s.parentSessionId)
      .slice()
      .sort((a, b) => (Number(b.updatedAt || b.createdAt || 0) - Number(a.updatedAt || a.createdAt || 0)));

    const bodyMatches = [];
    const matchedIds = new Set();
    const fileCandidates = [];
    let scannedCount = 0;
    let truncated = false;

    // Phase A: search already-loaded in-memory events first.
    for (const session of candidates) {
      if (bodyMatches.length >= maxResults) { truncated = true; break; }
      const memMsgs = extractMemorySessionMessages(session);
      if (memMsgs.length) {
        scannedCount += 1;
        const hit = findLatestMatch(memMsgs, cleanQuery);
        if (hit) {
          matchedIds.add(session.id);
          bodyMatches.push({
            sessionId: session.id,
            threadId: session.threadId || null,
            title: session.title || '未命名对话',
            projectName: session.projectName || '',
            role: hit.role,
            snippet: hit.snippet,
            at: hit.at || Number(session.updatedAt || session.createdAt || 0)
          });
          continue;
        }
      }
      if (session.threadId) fileCandidates.push(session);
    }

    // Phase B: scan rollout files lazily with bounded concurrency + LRU cache.
    if (bodyMatches.length < maxResults && fileCandidates.length) {
      const pathMap = loadRolloutPaths();
      const tasks = [];
      for (const session of fileCandidates) {
        if (matchedIds.has(session.id)) continue;
        const rolloutPath = pathMap.get(String(session.threadId));
        if (!rolloutPath) continue;
        tasks.push({ session, rolloutPath });
        if (tasks.length >= maxScanFiles) {
          truncated = true;
          break;
        }
      }

      let cursor = 0;
      const runWorker = async () => {
        while (cursor < tasks.length) {
          if (bodyMatches.length >= maxResults || now() >= deadline) {
            truncated = true;
            return;
          }
          const idx = cursor++;
          const { session, rolloutPath } = tasks[idx];
          let stat;
          try {
            stat = await fs.promises.stat(rolloutPath);
          } catch {
            continue;
          }
          let messages = getCachedMessages(rolloutPath, stat);
          if (!messages) {
            messages = await extractRolloutMessages(rolloutPath);
            setCachedMessages(rolloutPath, stat, messages);
          }
          scannedCount += 1;
          const hit = findLatestMatch(messages, cleanQuery);
          if (hit && bodyMatches.length < maxResults && !matchedIds.has(session.id)) {
            matchedIds.add(session.id);
            bodyMatches.push({
              sessionId: session.id,
              threadId: session.threadId || null,
              title: session.title || '未命名对话',
              projectName: session.projectName || '',
              role: hit.role,
              snippet: hit.snippet,
              at: hit.at || Number(session.updatedAt || session.createdAt || 0)
            });
          }
        }
      };

      await Promise.all(
        Array.from({ length: Math.min(workerCount, tasks.length) }, () => runWorker())
      );
    }

    return {
      query: cleanQuery,
      bodyMatches,
      scannedCount,
      truncated,
      elapsedMs: Math.max(0, now() - start)
    };
  }

  return { search, _cacheSize: () => fileCache.size };
}
