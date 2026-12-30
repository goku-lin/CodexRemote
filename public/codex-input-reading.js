const DEFAULT_HISTORY_KEY = 'codex-relay-prompt-history';
const DEFAULT_PREF_KEYS = {
  codeWrap: 'codex-relay-code-wrap',
  proseSize: 'codex-relay-prose-size',
  codeSize: 'codex-relay-code-size'
};

export const PROSE_SIZE_STEPS = Object.freeze([13, 14, 15.5, 17]);
export const DEFAULT_PROSE_SIZE = 14;
export const CODE_SIZE_STEPS = Object.freeze([11, 12.5, 13.5, 15]);
export const DEFAULT_CODE_SIZE = 12.5;

const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;

function safeStorageGet(storage, key) {
  try {
    return storage?.getItem?.(key) ?? null;
  } catch {
    return null;
  }
}

function safeStorageSet(storage, key, value) {
  try {
    storage?.setItem?.(key, value);
  } catch {
    // Ignore storage quota/privacy failures.
  }
}

function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function utf8ByteLength(text) {
  const s = String(text ?? '');
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(s).length;
  }
  if (typeof Buffer !== 'undefined') {
    return Buffer.byteLength(s, 'utf8');
  }
  let bytes = 0;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code < 0x80) bytes += 1;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xd800 && code <= 0xdbff) { bytes += 4; i++; }
    else bytes += 3;
  }
  return bytes;
}

export function countTextLines(text) {
  const s = String(text ?? '');
  if (!s) return 0;
  let count = 1;
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) === 10) count++;
  }
  return count;
}

export function createPromptHistory({ storage = null, key = DEFAULT_HISTORY_KEY, maxItems = 50 } = {}) {
  const limit = Math.max(1, Number(maxItems) || 50);

  function load() {
    const raw = safeStorageGet(storage, key);
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      const out = [];
      const seen = new Set();
      for (const entry of parsed) {
        if (typeof entry !== 'string') continue;
        const clean = entry.trim();
        if (!clean || seen.has(clean)) continue;
        seen.add(clean);
        out.push(clean);
        if (out.length >= limit) break;
      }
      return out;
    } catch {
      return [];
    }
  }

  let items = load();

  function persist() {
    safeStorageSet(storage, key, JSON.stringify(items));
  }

  function push(text) {
    const clean = String(text ?? '').trim();
    if (!clean) return false;
    items = [clean, ...items.filter(entry => entry !== clean)].slice(0, limit);
    persist();
    return true;
  }

  function list() {
    return items.slice();
  }

  function createNavigator() {
    let index = -1;
    let savedDraft = '';

    return {
      isActive() {
        return index >= 0;
      },
      reset() {
        index = -1;
        savedDraft = '';
      },
      stepUp(currentText = '') {
        if (!items.length) return null;
        if (index === -1) {
          savedDraft = String(currentText ?? '');
          index = 0;
          return items[0];
        }
        if (index < items.length - 1) {
          index += 1;
          return items[index];
        }
        return null;
      },
      stepDown() {
        if (index === -1) return null;
        if (index > 0) {
          index -= 1;
          return items[index];
        }
        index = -1;
        const restored = savedDraft;
        savedDraft = '';
        return restored;
      }
    };
  }

  return { push, list, createNavigator };
}

export function shouldFoldLargePaste(text, { minChars = 16384, minBytes = 16384, minLines = 200 } = {}) {
  if (typeof text !== 'string' || !text.length) return false;
  if (text.length >= minChars) return true;
  if (countTextLines(text) >= minLines) return true;
  return utf8ByteLength(text) >= minBytes;
}

export function nextPastedTextName(existingNames = []) {
  const taken = new Set(Array.from(existingNames || [], name => String(name || '')));
  if (!taken.has('pasted-text.txt')) return 'pasted-text.txt';
  let seq = 2;
  while (taken.has(`pasted-text-${seq}.txt`)) seq++;
  return `pasted-text-${seq}.txt`;
}

export function formatPastedTextStats(text) {
  const bytes = utf8ByteLength(text);
  const lines = countTextLines(text);
  const sizeText = bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : bytes >= 1024
      ? `${(bytes / 1024).toFixed(1)} KB`
      : `${bytes} B`;
  return `${sizeText} · ${lines} 行`;
}

export function serializePastedTextsIntoPrompt(pastedItems, userText) {
  const items = Array.isArray(pastedItems)
    ? pastedItems.filter(item => item && typeof item.text === 'string' && item.text.length > 0)
    : [];
  const body = String(userText ?? '').trim();
  if (!items.length) return body;
  const blocks = items.map(item => {
    const safeName = escapeAttr(item.name || 'pasted-text.txt');
    const content = item.text;
    const trailingNl = content.endsWith('\n') ? '' : '\n';
    return `<pasted_text name="${safeName}">\n${content}${trailingNl}</pasted_text>`;
  });
  return body ? `${blocks.join('\n\n')}\n\n${body}` : blocks.join('\n\n');
}

export function buildMarkdownFilename(title, timestamp = Date.now()) {
  const raw = String(title ?? '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[.\s-]+|[.\s-]+$/g, '');
  let base = raw.slice(0, 48).replace(/[.\s-]+$/g, '') || 'codex-reply';
  if (WINDOWS_RESERVED_NAME.test(base)) base = `_${base}`;
  const date = new Date(Number.isFinite(Number(timestamp)) ? Number(timestamp) : Date.now());
  const pad = n => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `${base}-${stamp}.md`;
}

export function triggerMarkdownDownload(filename, content, { doc = globalThis.document, win = globalThis.window } = {}) {
  const URLApi = win?.URL || globalThis.URL;
  if (!doc?.createElement || !doc?.body || !URLApi?.createObjectURL) return false;
  const blob = new Blob([String(content ?? '')], { type: 'text/markdown;charset=utf-8' });
  const url = URLApi.createObjectURL(blob);
  const anchor = doc.createElement('a');
  anchor.href = url;
  anchor.download = String(filename || 'codex-reply.md');
  anchor.style.display = 'none';
  doc.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => {
    try { URLApi.revokeObjectURL?.(url); } catch { /* ignore */ }
  }, 1000);
  return true;
}

function snapStep(value, steps, fallback) {
  if (value === null || value === undefined || value === '') return fallback;
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  let best = fallback;
  let bestDiff = Infinity;
  for (const step of steps) {
    const diff = Math.abs(step - num);
    if (diff < bestDiff) {
      best = step;
      bestDiff = diff;
    }
  }
  return best;
}

export function createReadingPreferences({ storage = null, rootEl = null, bodyEl = null, keys = {} } = {}) {
  const storageKeys = { ...DEFAULT_PREF_KEYS, ...keys };
  const state = {
    codeWrap: safeStorageGet(storage, storageKeys.codeWrap) === 'true',
    proseSize: snapStep(safeStorageGet(storage, storageKeys.proseSize), PROSE_SIZE_STEPS, DEFAULT_PROSE_SIZE),
    codeSize: snapStep(safeStorageGet(storage, storageKeys.codeSize), CODE_SIZE_STEPS, DEFAULT_CODE_SIZE)
  };

  function get() {
    return { ...state };
  }

  function apply() {
    rootEl?.style?.setProperty?.('--codex-prose-size', `${state.proseSize}px`);
    rootEl?.style?.setProperty?.('--codex-code-size', `${state.codeSize}px`);
    bodyEl?.classList?.toggle?.('codex-code-wrap', state.codeWrap);
    return get();
  }

  function setCodeWrap(enabled) {
    state.codeWrap = Boolean(enabled);
    safeStorageSet(storage, storageKeys.codeWrap, String(state.codeWrap));
    return apply();
  }

  function stepSize(field, steps, delta) {
    const currentIndex = Math.max(0, steps.indexOf(state[field]));
    const nextIndex = Math.max(0, Math.min(steps.length - 1, currentIndex + (Number(delta) || 0)));
    state[field] = steps[nextIndex];
    safeStorageSet(storage, storageKeys[field], String(state[field]));
    return apply();
  }

  function stepProseSize(delta) {
    return stepSize('proseSize', PROSE_SIZE_STEPS, delta);
  }

  function resetProseSize() {
    state.proseSize = DEFAULT_PROSE_SIZE;
    safeStorageSet(storage, storageKeys.proseSize, String(state.proseSize));
    return apply();
  }

  function stepCodeSize(delta) {
    return stepSize('codeSize', CODE_SIZE_STEPS, delta);
  }

  function resetCodeSize() {
    state.codeSize = DEFAULT_CODE_SIZE;
    safeStorageSet(storage, storageKeys.codeSize, String(state.codeSize));
    return apply();
  }

  return {
    get,
    apply,
    setCodeWrap,
    stepProseSize,
    resetProseSize,
    stepCodeSize,
    resetCodeSize
  };
}
