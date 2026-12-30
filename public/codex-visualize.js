import { htmlPreviewUrl } from './html-links.js';

const DEFAULT_VIZ_HEIGHT = 320;
const MIN_VIZ_HEIGHT = 80;
const MAX_VIZ_HEIGHT = 4000;
const MAX_CACHED_HEIGHT = 1200;
const MIN_CACHED_HEIGHT = 120;
const HEIGHT_STORAGE_PREFIX = 'codex-relay-viz-h:';
const STATE_STORAGE_PREFIX = 'codex-relay-viz-state:';

const WIDE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="m21 3-7 7"/><path d="m3 21 7-7"/></svg>';
const RELOAD_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>';
const OPEN_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/></svg>';

function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  }[ch]));
}

export function stableVizId(sessionId = '', ref = '', occurrence = 0) {
  const input = `${sessionId}\n${ref}\n${occurrence}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `v${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}`;
}

function readCachedHeight(vizId) {
  try {
    if (typeof sessionStorage === 'undefined') return DEFAULT_VIZ_HEIGHT;
    const raw = Number(sessionStorage.getItem(HEIGHT_STORAGE_PREFIX + vizId));
    if (Number.isFinite(raw) && raw >= MIN_CACHED_HEIGHT && raw <= MAX_CACHED_HEIGHT) {
      return Math.ceil(raw);
    }
  } catch { /* ignore storage errors */ }
  return DEFAULT_VIZ_HEIGHT;
}

function writeCachedHeight(vizId, height) {
  try {
    if ((typeof window !== 'undefined' && window.__codexPrivacyMode) || typeof sessionStorage === 'undefined' || !vizId) return;
    const clamped = Math.max(MIN_VIZ_HEIGHT, Math.min(MAX_CACHED_HEIGHT, Math.ceil(height)));
    sessionStorage.setItem(HEIGHT_STORAGE_PREFIX + vizId, String(clamped));
  } catch { /* ignore storage errors */ }
}

function widgetStateKey(sessionId, ref) {
  return `${STATE_STORAGE_PREFIX}${sessionId}:${ref}`;
}

function readWidgetState(sessionId, ref) {
  try {
    if (typeof localStorage === 'undefined' || !sessionId || !ref) return null;
    const raw = localStorage.getItem(widgetStateKey(sessionId, ref));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeWidgetState(sessionId, ref, serialized) {
  try {
    if ((typeof window !== 'undefined' && window.__codexPrivacyMode) || typeof localStorage === 'undefined' || !sessionId || !ref || typeof serialized !== 'string') return false;
    if (new TextEncoder().encode(serialized).length > 16 * 1024) return false;
    const parsed = JSON.parse(serialized);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    localStorage.setItem(widgetStateKey(sessionId, ref), JSON.stringify(parsed));
    return true;
  } catch {
    return false;
  }
}

export function renderVisualizeCardHtml({
  sessionId = '',
  ref = '',
  title = '',
  mode = 'regular',
  occurrence = 0,
  cachedPreview = false
} = {}) {
  const safeMode = mode === 'wide' ? 'wide' : 'regular';
  const safeTitle = String(title || '').trim() || '交互可视化视图';
  const vizId = stableVizId(sessionId, ref, occurrence);

  if (!sessionId || cachedPreview) {
    return `<figure class="codex-viz-card is-placeholder${safeMode === 'wide' ? ' is-wide' : ''}" data-node-key="viz:${vizId}" data-viz-id="${vizId}" data-viz-mode="${safeMode}"><div class="codex-viz-placeholder"><span>${esc(safeTitle)}</span><small>${cachedPreview ? '连接电脑后自动加载交互视图' : '打开对话后加载交互视图'}</small></div></figure>`;
  }

  const embedUrl = htmlPreviewUrl(sessionId, ref, {
    visualize: true,
    embed: true,
    theme: 'dark',
    vizId,
    title: String(title || '').trim()
  }) || '#';
  const openUrl = htmlPreviewUrl(sessionId, ref, {
    visualize: true,
    theme: 'dark',
    title: String(title || '').trim()
  }) || '#';
  const initialHeight = readCachedHeight(vizId);
  const wideLabel = safeMode === 'wide' ? '恢复标准宽度' : '宽屏展开';

  return `<figure class="codex-viz-card${safeMode === 'wide' ? ' is-wide' : ''}" data-node-key="viz:${vizId}" data-viz-id="${vizId}" data-viz-ref="${esc(ref)}" data-viz-mode="${safeMode}" data-viz-session="${esc(sessionId)}"><div class="codex-viz-chrome" role="toolbar" aria-label="视图操作"><button type="button" class="codex-viz-btn codex-viz-wide-btn" data-viz-action="toggle-wide" title="${wideLabel}" aria-label="${wideLabel}" aria-pressed="${safeMode === 'wide'}">${WIDE_SVG}</button><button type="button" class="codex-viz-btn" data-viz-action="reload" title="重新加载视图" aria-label="重新加载视图">${RELOAD_SVG}</button><a class="codex-viz-btn" href="${esc(openUrl)}" target="_blank" rel="noopener noreferrer" title="在新标签页打开" aria-label="在新标签页打开">${OPEN_SVG}</a></div><div class="codex-viz-stage"><div class="codex-viz-loading" aria-hidden="true">正在加载交互视图…</div><iframe class="codex-viz-frame" data-node-key="viz-frame:${vizId}" data-viz-id="${vizId}" title="${esc(safeTitle)}" loading="lazy" scrolling="no" sandbox="allow-scripts" referrerpolicy="no-referrer" style="height:${initialHeight}px" src="${esc(embedUrl)}"></iframe></div></figure>`;
}

export function mountVisualizeHost({ container, onFollowUp } = {}) {
  if (!container || typeof window === 'undefined') return { destroy() {} };

  const connections = new WeakMap();
  const activeFrames = new Set();
  let resizeTimer = null;

  const applyHeight = (iframe, height) => {
    if (!iframe || typeof height !== 'number' || !Number.isFinite(height) || height < 40) return;
    const clamped = Math.max(MIN_VIZ_HEIGHT, Math.min(MAX_VIZ_HEIGHT, Math.ceil(height)));
    iframe.style.height = `${clamped}px`;
    iframe.setAttribute('scrolling', height > MAX_VIZ_HEIGHT ? 'auto' : 'no');
    const card = iframe.closest('.codex-viz-card');
    if (card) card.classList.add('is-loaded');
    writeCachedHeight(iframe.dataset.vizId || '', clamped);
  };

  const cleanupFrame = iframe => {
    const entry = connections.get(iframe);
    if (entry) {
      try { entry.port.close(); } catch {}
      connections.delete(iframe);
    }
    activeFrames.delete(iframe);
  };

  const connectFrame = iframe => {
    if (!iframe || !iframe.classList?.contains('codex-viz-frame')) return;
    cleanupFrame(iframe);
    const card = iframe.closest('.codex-viz-card');
    const sessionId = card?.dataset.vizSession || '';
    const ref = card?.dataset.vizRef || '';
    const vizId = iframe.dataset.vizId || '';
    if (typeof MessageChannel === 'function' && iframe.contentWindow) {
      const channel = new MessageChannel();
      channel.port1.addEventListener('message', event => {
        const data = event.data;
        if (!data || typeof data !== 'object') return;
        if (data.type === 'height') {
          applyHeight(iframe, data.height);
        } else if (data.type === 'widget-state-write' && typeof data.id === 'number') {
          const ok = writeWidgetState(sessionId, ref, data.state);
          try { channel.port1.postMessage({ type: 'widget-state-result', id: data.id, ok }); } catch {}
        } else if (data.type === 'open-external' && typeof data.href === 'string') {
          try {
            const parsed = new URL(data.href);
            if (parsed.protocol === 'https:' && navigator.userActivation?.isActive) {
              const anchor = document.createElement('a');
              anchor.href = parsed.href;
              anchor.rel = 'noopener noreferrer';
              anchor.target = '_blank';
              document.body.appendChild(anchor);
              anchor.click();
              anchor.remove();
            }
          } catch {}
        } else if (data.type === 'follow-up' && typeof data.prompt === 'string' && data.prompt.trim()) {
          if (typeof onFollowUp === 'function' && (!navigator.userActivation || navigator.userActivation.isActive)) {
            onFollowUp({ prompt: data.prompt, title: typeof data.title === 'string' ? data.title : '' });
          }
        } else if (data.type === 'scroll-to' && typeof data.top === 'number' && Number.isFinite(data.top)) {
          const rect = iframe.getBoundingClientRect();
          if (container.scrollTo) {
            container.scrollTo({ top: Math.max(0, container.scrollTop + rect.top - container.getBoundingClientRect().top + data.top), behavior: 'smooth' });
          }
        }
      });
      channel.port1.start();
      connections.set(iframe, { port: channel.port1, vizId });
      activeFrames.add(iframe);
      try {
        iframe.contentWindow.postMessage(
          { type: 'codex-visualization-initialize', widgetState: readWidgetState(sessionId, ref) },
          '*',
          [channel.port2]
        );
      } catch {}
    }
    if (card) card.classList.add('is-loaded');
  };

  const handleLoad = event => {
    const target = event.target;
    if (target && target.tagName === 'IFRAME' && target.classList?.contains('codex-viz-frame')) {
      connectFrame(target);
    }
  };

  const handleWindowMessage = event => {
    if (event.origin !== 'null') return;
    const data = event.data;
    if (!data || typeof data !== 'object' || data.type !== 'codex-viz-height') return;
    const frames = container.querySelectorAll('iframe.codex-viz-frame');
    for (const iframe of frames) {
      if (iframe.contentWindow === event.source && (!data.vizId || iframe.dataset.vizId === data.vizId)) {
        applyHeight(iframe, data.height);
        break;
      }
    }
  };

  const requestMeasure = iframe => {
    const entry = connections.get(iframe);
    if (!entry) return;
    try { entry.port.postMessage({ type: 'measure' }); } catch {}
  };

  const handleClick = event => {
    const btn = event.target?.closest?.('[data-viz-action]');
    if (!btn || !container.contains(btn)) return;
    const card = btn.closest('.codex-viz-card');
    if (!card) return;
    const action = btn.dataset.vizAction;
    if (action === 'toggle-wide') {
      const wide = card.classList.toggle('is-wide');
      btn.setAttribute('aria-pressed', String(wide));
      const label = wide ? '恢复标准宽度' : '宽屏展开';
      btn.title = label;
      btn.setAttribute('aria-label', label);
      const iframe = card.querySelector('iframe.codex-viz-frame');
      if (iframe) {
        window.setTimeout(() => requestMeasure(iframe), 60);
        window.setTimeout(() => requestMeasure(iframe), 220);
      }
    } else if (action === 'reload') {
      const iframe = card.querySelector('iframe.codex-viz-frame');
      if (!iframe) return;
      card.classList.remove('is-loaded');
      cleanupFrame(iframe);
      const currentSrc = iframe.getAttribute('src') || '';
      const cleaned = currentSrc.replace(/([?&])_r=\d+&?/, (_, sep) => (sep === '?' ? '?' : '')).replace(/[?&]$/, '');
      const nextSrc = cleaned + (cleaned.includes('?') ? '&' : '?') + '_r=' + Date.now();
      iframe.setAttribute('src', nextSrc);
    }
  };

  const observer = typeof ResizeObserver === 'function'
    ? new ResizeObserver(() => {
      if (resizeTimer) window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resizeTimer = null;
        for (const iframe of [...activeFrames]) {
          if (!iframe.isConnected) {
            cleanupFrame(iframe);
            continue;
          }
          requestMeasure(iframe);
        }
      }, 80);
    })
    : null;

  container.addEventListener('load', handleLoad, true);
  container.addEventListener('click', handleClick);
  window.addEventListener('message', handleWindowMessage);
  observer?.observe(container);

  return {
    destroy() {
      container.removeEventListener('load', handleLoad, true);
      container.removeEventListener('click', handleClick);
      window.removeEventListener('message', handleWindowMessage);
      observer?.disconnect();
      if (resizeTimer) window.clearTimeout(resizeTimer);
      for (const iframe of [...activeFrames]) cleanupFrame(iframe);
    }
  };
}
