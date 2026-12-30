import fs from 'node:fs';
import path from 'node:path';

export const PROMPT_SUGGESTION_PROMPT =
  "Predict the human user's next message in their own words, under 20 words. Never mimic automatic notifications. If there's no clear follow-up, reply with nothing. Output only the message. Do not use tools.";

const AUTOMATION_PATTERNS = [
  /^Delegated task\b/i,
  /^Update on pull request #\d+(?: \(|[,:])/i,
  /^\[(?:system|auto|notification)\b/i
];

function stripOuterQuotes(text) {
  if (text.length < 2) return text;
  if (text.startsWith('"') && text.endsWith('"')) {
    const inner = text.slice(1, -1);
    if (!inner.includes('"')) return inner.trim();
  }
  if (text.startsWith('“') && text.endsWith('”')) {
    const inner = text.slice(1, -1);
    if (!inner.includes('“') && !inner.includes('”')) return inner.trim();
  }
  return text;
}

const SUGGESTION_KEYS = ['suggestion', 'prompt', 'nextPrompt', 'text', 'message'];

function unwrapStructuredSuggestion(rawText) {
  let trimmed = String(rawText ?? '').trim();
  if (!trimmed) return '';
  const fenceMatch = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch) trimmed = fenceMatch[1].trim();
  if (trimmed.startsWith('{')) {
    if (/^\{\s*"(?:suggestion|prompt|nextPrompt|text|message)"\s*:/i.test(trimmed)) {
      if (!trimmed.endsWith('}')) return '';
    } else if (!trimmed.endsWith('}')) {
      return trimmed;
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        for (const key of SUGGESTION_KEYS) {
          if (Object.hasOwn(parsed, key)) {
            if (typeof parsed[key] === 'string') return parsed[key];
            if (parsed[key] == null) return '';
          }
        }
        return '';
      }
    } catch {
      if (/^\{\s*"(?:suggestion|prompt|nextPrompt|text|message)"\s*:/i.test(trimmed)) return '';
    }
  }
  return trimmed;
}

export function offerablePromptSuggestion(rawText, { lastUserPrompt } = {}) {
  if (typeof rawText !== 'string') return null;
  const unwrapped = unwrapStructuredSuggestion(rawText);
  let text = unwrapped.replace(/\s+/g, ' ').trim();
  if (!text) return null;
  text = stripOuterQuotes(text);
  if (!text || text.length > 240) return null;
  if (!/[\p{L}\p{N}]/u.test(text)) return null;
  for (const pattern of AUTOMATION_PATTERNS) {
    if (pattern.test(text)) return null;
  }
  if (typeof lastUserPrompt === 'string') {
    const prev = lastUserPrompt.replace(/\s+/g, ' ').trim().toLowerCase();
    if (prev && text.toLowerCase() === prev) return null;
  }
  return text;
}

export class PromptSuggestionStore {
  constructor(filePath, { maxEntries = 200 } = {}) {
    this.filePath = filePath || null;
    this.maxEntries = Math.max(1, Number(maxEntries) || 200);
    this.entries = new Map();
    this.load();
  }

  load() {
    if (!this.filePath) return;
    try {
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
      const list = Array.isArray(raw) ? raw : Array.isArray(raw?.entries) ? raw.entries : [];
      let dirty = false;
      for (const item of list) {
        if (!item || typeof item.threadId !== 'string' || !item.threadId) continue;
        let cleaned = null;
        if (typeof item.text === 'string' && item.text) {
          cleaned = offerablePromptSuggestion(item.text);
          if (cleaned !== item.text) dirty = true;
        }
        this.entries.set(item.threadId, {
          threadId: item.threadId,
          turnId: typeof item.turnId === 'string' && item.turnId ? item.turnId : null,
          text: cleaned,
          updatedAt: Number.isFinite(item.updatedAt) ? item.updatedAt : Date.now(),
          source: typeof item.source === 'string' && item.source ? item.source : 'runner'
        });
      }
      this.trim();
      if (dirty) this.save();
    } catch {
      /* missing or corrupt cache starts empty */
    }
  }

  trim() {
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next().value;
      this.entries.delete(oldest);
    }
  }

  save() {
    if (!this.filePath) return;
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify({ entries: [...this.entries.values()] }), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch {
      /* cache persistence is best-effort */
    }
  }

  get(threadId, turnId = null) {
    if (!threadId || !this.entries.has(threadId)) return null;
    const entry = this.entries.get(threadId);
    if (turnId && entry.turnId !== turnId) return null;
    this.entries.delete(threadId);
    this.entries.set(threadId, entry);
    return { ...entry };
  }

  set(threadId, turnId, text, { source = 'runner' } = {}) {
    if (!threadId || typeof threadId !== 'string') return null;
    const entry = {
      threadId,
      turnId: typeof turnId === 'string' && turnId ? turnId : null,
      text: typeof text === 'string' && text ? text : null,
      updatedAt: Date.now(),
      source: typeof source === 'string' && source ? source : 'runner'
    };
    this.entries.delete(threadId);
    this.entries.set(threadId, entry);
    this.trim();
    this.save();
    return { ...entry };
  }

  clear(threadId) {
    if (!threadId || !this.entries.delete(threadId)) return false;
    this.save();
    return true;
  }
}
