import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  VISUALIZE_CSS,
  VISUALIZE_KIT_HTML,
  VISUALIZE_CALENDAR_JS,
  VISUALIZE_DASHBOARD_SOURCES_JS
} from './visualize-assets.mjs';

export const VISUALIZE_HOST_VERSION = 'v1';

const COMPONENT_SOURCE = 'https://persistent.oaistatic.com/plugins/visualize/';
const RESOURCE_SOURCES = [
  'blob:',
  'data:',
  'https://cdnjs.cloudflare.com',
  'https://cdn.jsdelivr.net',
  'https://esm.sh',
  'https://fonts.bunny.net',
  'https://fonts.googleapis.com',
  'https://fonts.gstatic.com',
  'https://unpkg.com'
].join(' ');

export const visualizePreviewHeaders = {
  'content-security-policy': [
    'sandbox allow-scripts',
    "default-src 'none'",
    `script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' ${RESOURCE_SOURCES} ${COMPONENT_SOURCE}`,
    `style-src 'unsafe-inline' ${RESOURCE_SOURCES} ${COMPONENT_SOURCE}charts/`,
    `img-src ${RESOURCE_SOURCES}`,
    `font-src ${RESOURCE_SOURCES}`,
    `media-src ${RESOURCE_SOURCES}`,
    'worker-src blob:',
    'connect-src blob: data:',
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'self'"
  ].join('; '),
  'referrer-policy': 'no-referrer'
};

const FRAGMENT_PLACEHOLDER = '<!--__INLINE_VISUALIZATION_FRAGMENT__-->';
const CALENDAR_IMPORT_RE = /https:\/\/persistent\.oaistatic\.com\/plugins\/visualize\/widgets\/[^/?#]+\/(?:calendar|element)\.js(?:[?#].*)?/i;

let cachedAssets = null;
let cachedPluginDirMtime = -1;
let cachedPluginRoot = '';

function compareSemver(a, b) {
  const pa = String(a).split('.').map(n => Number.parseInt(n, 10) || 0);
  const pb = String(b).split('.').map(n => Number.parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pb[i] || 0) - (pa[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function findPluginAssetsDir() {
  const roots = [
    path.join(os.homedir(), '.codex', 'plugins', 'cache', 'openai-curated-remote', 'visualize'),
    path.join(os.homedir(), '.codex', 'plugins', 'cache', 'openai-bundled', 'visualize')
  ];
  const candidates = [];
  for (const base of roots) {
    try {
      for (const entry of fs.readdirSync(base, { withFileTypes: true })) {
        if (!entry.isDirectory() || !/^\d+(?:\.\d+)*$/.test(entry.name)) continue;
        const assetsDir = path.join(base, entry.name, 'skills', 'visualize', 'assets');
        if (fs.existsSync(path.join(assetsDir, 'visualize.css')) && fs.existsSync(path.join(assetsDir, 'visualize.html'))) {
          candidates.push({ version: entry.name, assetsDir });
        }
      }
    } catch { /* root may not exist */ }
  }
  candidates.sort((a, b) => compareSemver(a.version, b.version));
  return candidates[0]?.assetsDir || null;
}

export function loadVisualizeAssets() {
  const pluginDir = findPluginAssetsDir();
  if (pluginDir) {
    try {
      const stat = fs.statSync(pluginDir);
      if (cachedAssets && cachedPluginRoot === pluginDir && cachedPluginDirMtime === stat.mtimeMs) {
        return cachedAssets;
      }
      const css = fs.readFileSync(path.join(pluginDir, 'visualize.css'), 'utf8');
      const kitHtml = fs.readFileSync(path.join(pluginDir, 'visualize.html'), 'utf8');
      const calendarJs = fs.existsSync(path.join(pluginDir, 'calendar.js'))
        ? fs.readFileSync(path.join(pluginDir, 'calendar.js'), 'utf8')
        : VISUALIZE_CALENDAR_JS;
      const dashboardSourcesJs = fs.existsSync(path.join(pluginDir, 'dashboard-sources.js'))
        ? fs.readFileSync(path.join(pluginDir, 'dashboard-sources.js'), 'utf8')
        : VISUALIZE_DASHBOARD_SOURCES_JS;
      cachedAssets = { css, kitHtml, calendarJs, dashboardSourcesJs };
      cachedPluginRoot = pluginDir;
      cachedPluginDirMtime = stat.mtimeMs;
      return cachedAssets;
    } catch { /* fall back to bundled assets */ }
  }
  return {
    css: VISUALIZE_CSS,
    kitHtml: VISUALIZE_KIT_HTML,
    calendarJs: VISUALIZE_CALENDAR_JS,
    dashboardSourcesJs: VISUALIZE_DASHBOARD_SOURCES_JS
  };
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, ch => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  }[ch]));
}

function escapeInlineScript(source) {
  return String(source ?? '').replace(/<\/script/gi, '<\\/script');
}

function sanitizeTheme(value) {
  return value === 'light' ? 'light' : 'dark';
}

function sanitizeVizId(value) {
  return String(value ?? '').replace(/[^a-zA-Z0-9_:-]/g, '').slice(0, 128);
}

export function isCompleteHtmlDocument(html) {
  const stripped = String(html ?? '').replace(/^(?:\s|<!--[\s\S]*?-->)*/, '');
  if (/^<!doctype\b/i.test(stripped)) return true;
  if (/^<html\b/i.test(stripped)) return true;
  return /<(?:html|body)(?=[\s/>])/i.test(stripped);
}

function buildHostBridgeScript({ theme, embed, vizId }) {
  const config = JSON.stringify({ theme, embed: Boolean(embed), vizId: sanitizeVizId(vizId) }).replace(/</g, '\\u003c');
  return escapeInlineScript(`(() => {
  const cfg = ${config};
  const root = document.documentElement;
  const apply = Reflect.apply;
  const isArray = Array.isArray;
  const hasOwn = Object.hasOwn;
  const parentWindow = globalThis.parent;
  const stringify = JSON.stringify;
  const parse = JSON.parse;
  const encode = TextEncoder.prototype.encode.bind(new TextEncoder());
  const statePersistence = cfg.embed ? 'host' : 'none';
  let state = null;
  let hostPort = null;
  let nextStateRequestId = 0;
  let lastReportedHeight = 0;
  const pendingStateWrites = new Map();

  const getPrototypeGetter = (proto, prop) => {
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    return desc && desc.get ? desc.get : null;
  };
  const getMessageData = getPrototypeGetter(MessageEvent.prototype, 'data');
  const getMessagePorts = getPrototypeGetter(MessageEvent.prototype, 'ports');
  const getMessageSource = getPrototypeGetter(MessageEvent.prototype, 'source');
  const addHostMessageListener = MessagePort.prototype.addEventListener;
  const postHostMessage = MessagePort.prototype.postMessage;
  const startHostPort = MessagePort.prototype.start;
  const stopMessagePropagation = Event.prototype.stopImmediatePropagation;

  const persistenceError = () => Object.assign(
    new Error('The host could not persist the widget state update'),
    { code: -32000, data: { code: 'widget_state_persistence_failed', retryable: false } }
  );

  const postToHost = (type, payload) => {
    if (hostPort != null) {
      apply(postHostMessage, hostPort, [{ type, ...payload }]);
    }
  };

  const emitGlobals = () => {
    root.dataset.theme = cfg.theme;
    globalThis.openai = {
      ...globalThis.openai,
      openExternal,
      sendFollowUpMessage,
      setWidgetState,
      theme: cfg.theme,
      visualizationStyleVariables: {},
      visualizationTheme: cfg.theme,
      widgetState: state,
      statePersistence,
      stateModelContext: 'none'
    };
    globalThis.dispatchEvent(new CustomEvent('openai:set_globals', {
      detail: { globals: globalThis.openai }
    }));
  };

  const openExternal = (opts) => {
    const href = opts && typeof opts === 'object' ? opts.href : opts;
    if (typeof href !== 'string') return;
    if (globalThis.navigator.userActivation && globalThis.navigator.userActivation.isActive !== true) return;
    if (hostPort != null) {
      postToHost('open-external', { href });
    }
  };

  const sendFollowUpMessage = (opts) => {
    if (!opts || typeof opts !== 'object') return Promise.resolve();
    if (globalThis.navigator.userActivation && globalThis.navigator.userActivation.isActive !== true) return Promise.resolve();
    postToHost('follow-up', { context: opts.context, prompt: opts.prompt, title: opts.title });
    return Promise.resolve();
  };

  const setWidgetState = async (next) => {
    const nextState = typeof next === 'function' ? next(state) : next;
    if (nextState == null || typeof nextState !== 'object' || isArray(nextState)) {
      throw new TypeError('Widget state must be a JSON object');
    }
    const serializedInput = stringify(nextState, (_key, value) => {
      if (typeof value === 'undefined' || typeof value === 'function' || typeof value === 'symbol' || (typeof value === 'number' && !Number.isFinite(value))) {
        throw new TypeError('Widget state must be a JSON object');
      }
      return value;
    });
    const parsedState = parse(serializedInput);
    if (parsedState == null || typeof parsedState !== 'object' || isArray(parsedState)) {
      throw new TypeError('Widget state must be a JSON object');
    }
    const storedState = { modelContent: null, privateContent: null, ...parsedState };
    const serializedState = stringify(storedState);
    if (encode(serializedState).length > 16 * 1024) {
      throw new TypeError('Widget state must be a JSON object of at most 16 KiB');
    }
    if (hasOwn(storedState, 'imageIds') && (!isArray(storedState.imageIds) || storedState.imageIds.some(id => typeof id !== 'string'))) {
      throw new TypeError('Widget state imageIds must be an array of strings');
    }
    if (storedState.imageIds && storedState.imageIds.length > 0) {
      throw Object.assign(new TypeError('Visualization state does not support image attachments'), { code: -32602 });
    }
    state = storedState;
    emitGlobals();
    if (statePersistence === 'none') return;
    const id = ++nextStateRequestId;
    return new Promise((resolve, reject) => {
      const timeout = globalThis.setTimeout(() => {
        pendingStateWrites.delete(id);
        reject(persistenceError());
      }, 30000);
      pendingStateWrites.set(id, { resolve, reject, timeout, serializedState });
      postToHost('widget-state-write', { id, state: serializedState });
    });
  };

  const measureHeight = () => {
    const body = document.body;
    if (!body) return 0;
    const rectH = body.getBoundingClientRect().height || 0;
    const scrollH = body.scrollHeight || 0;
    return Math.ceil(Math.max(rectH, scrollH));
  };

  const sendHeight = (force = false) => {
    if (!cfg.embed) return;
    const height = measureHeight();
    if (!height || (!force && height === lastReportedHeight)) return;
    lastReportedHeight = height;
    postToHost('height', { height });
    if (parentWindow && parentWindow !== globalThis) {
      try {
        parentWindow.postMessage({ type: 'codex-viz-height', vizId: cfg.vizId, height }, '*');
      } catch {}
    }
  };

  globalThis.addEventListener('message', (event) => {
    const data = getMessageData ? apply(getMessageData, event, []) : event.data;
    const ports = getMessagePorts ? apply(getMessagePorts, event, []) : event.ports;
    const source = getMessageSource ? apply(getMessageSource, event, []) : event.source;
    if (hostPort != null || source !== parentWindow || !data || typeof data !== 'object' || data.type !== 'codex-visualization-initialize' || !isArray(ports) || ports.length !== 1) {
      return;
    }
    apply(stopMessagePropagation, event, []);
    const nextPort = ports[0];
    try {
      apply(addHostMessageListener, nextPort, ['message', (msgEvent) => {
        const msg = getMessageData ? apply(getMessageData, msgEvent, []) : msgEvent.data;
        if (!msg || typeof msg !== 'object') return;
        if (msg.type === 'measure') {
          sendHeight(true);
        } else if (msg.type === 'widget-state-result' && typeof msg.id === 'number') {
          const pending = pendingStateWrites.get(msg.id);
          if (pending) {
            pendingStateWrites.delete(msg.id);
            globalThis.clearTimeout(pending.timeout);
            if (msg.ok === true) pending.resolve();
            else pending.reject(persistenceError());
          }
        }
      }]);
      apply(startHostPort, nextPort, []);
    } catch {
      return;
    }
    hostPort = nextPort;
    if (data.widgetState && typeof data.widgetState === 'object' && !isArray(data.widgetState)) {
      state = { modelContent: null, privateContent: null, ...data.widgetState };
      emitGlobals();
    }
    for (const [id, entry] of pendingStateWrites) {
      postToHost('widget-state-write', { id, state: entry.serializedState });
    }
    sendHeight(true);
  }, { capture: true });

  globalThis.addEventListener('click', (event) => {
    if (event.defaultPrevented) return;
    const targetEl = event.target instanceof globalThis.Element
      ? event.target
      : (event.target instanceof globalThis.Node ? event.target.parentElement : null);
    const link = targetEl && targetEl.closest ? targetEl.closest('a[href]') : null;
    const href = link ? link.getAttribute('href') : null;
    if (href == null) return;
    if (href.startsWith('#')) {
      let id;
      try { id = decodeURIComponent(href.slice(1)); } catch { return; }
      const target = id.length === 0 ? root : document.getElementById(id);
      if (!target || (globalThis.navigator.userActivation && globalThis.navigator.userActivation.isActive !== true)) return;
      event.preventDefault();
      postToHost('scroll-to', { top: target.getBoundingClientRect().top + globalThis.scrollY });
      return;
    }
    event.preventDefault();
    openExternal({ href });
  });

  if (cfg.embed) {
    const startObserve = () => {
      if (document.body && typeof ResizeObserver === 'function') {
        new ResizeObserver(() => sendHeight(false)).observe(document.body);
      }
      sendHeight(true);
    };
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startObserve, { once: true });
    } else {
      startObserve();
    }
    globalThis.addEventListener('load', () => {
      sendHeight(true);
      globalThis.setTimeout(() => sendHeight(true), 150);
    }, { once: true });
  }

  emitGlobals();
})();`);
}

function buildCompleteDocResizeScript(vizId) {
  const config = JSON.stringify({ vizId: sanitizeVizId(vizId) }).replace(/</g, '\\u003c');
  return `<script>${escapeInlineScript(`(() => {
  const cfg = ${config};
  let last = 0;
  const send = (force = false) => {
    const body = document.body;
    const doc = document.documentElement;
    const h = Math.ceil(Math.max(body ? body.scrollHeight : 0, body ? body.getBoundingClientRect().height : 0, doc ? doc.scrollHeight : 0));
    if (!h || (!force && h === last)) return;
    last = h;
    if (parent && parent !== window) {
      try { parent.postMessage({ type: 'codex-viz-height', vizId: cfg.vizId, height: h }, '*'); } catch {}
    }
  };
  if (document.body && typeof ResizeObserver === 'function') new ResizeObserver(() => send(false)).observe(document.body);
  window.addEventListener('DOMContentLoaded', () => send(true), { once: true });
  window.addEventListener('load', () => { send(true); setTimeout(() => send(true), 150); }, { once: true });
  send(true);
})();`)}</script>`;
}

export function renderVisualizeDocument(rawHtml, { title = '', embed = false, theme = 'dark', vizId = '' } = {}) {
  const html = String(rawHtml ?? '');
  const resolvedTheme = sanitizeTheme(theme);
  const safeVizId = sanitizeVizId(vizId);

  if (isCompleteHtmlDocument(html)) {
    if (!embed) return html;
    const snippet = buildCompleteDocResizeScript(safeVizId);
    if (/<\/body>/i.test(html)) {
      return html.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${snippet}\n</body>`);
    }
    return `${html}\n${snippet}`;
  }

  const assets = loadVisualizeAssets();
  let prefix = '';
  if (/\bviz-calendar(?![-\w])/i.test(html) && !CALENDAR_IMPORT_RE.test(html) && assets.calendarJs) {
    prefix += `<script>${escapeInlineScript(assets.calendarJs)}</script>\n`;
  }
  if (/<dash-sources\b/i.test(html) && assets.dashboardSourcesJs) {
    prefix += `<script>${escapeInlineScript(assets.dashboardSourcesJs)}</script>\n`;
  }

  const innerHtml = assets.kitHtml.includes(FRAGMENT_PLACEHOLDER)
    ? assets.kitHtml.replace(FRAGMENT_PLACEHOLDER, () => prefix + html)
    : prefix + html;

  const hostOverrides = `
:root[data-theme="dark"] {
  color-scheme: dark;
  --font-text-md-size: 14px;
  --control-spacing: 10px;
  --color-background-primary: rgb(20 20 22);
  --color-background-secondary: rgb(42 42 46);
  --color-text-primary: rgb(236 238 242);
  --color-text-secondary: rgba(255, 255, 255, 0.56);
  --color-text-info: rgb(131 195 255);
  --color-text-inverse: rgb(13 13 13);
  --color-background-info: rgb(13 39 63);
  --color-border-secondary: rgba(255, 255, 255, 0.09);
  --color-border-primary: rgba(255, 255, 255, 0.14);
  --color-ring-primary: rgba(131 195 255 / 76%);
}
:root[data-theme="light"] {
  color-scheme: light;
  --font-text-md-size: 14px;
  --control-spacing: 10px;
}
${embed ? `
html, body {
  height: auto;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: hidden;
  background: transparent !important;
}
html > body {
  padding: 2px 0;
}
` : `
html {
  background: ${resolvedTheme === 'dark' ? '#111113' : '#ffffff'} !important;
}
html > body {
  max-width: 1024px;
  margin: 0 auto;
  padding: 24px 20px 40px;
  min-height: 100vh;
}
`}`;

  const docTitle = escapeHtml(title || '交互可视化视图');
  const bridgeScript = buildHostBridgeScript({ theme: resolvedTheme, embed, vizId: safeVizId });
  const embedAttr = embed ? ' data-visualize-embed' : '';

  return `<!doctype html>
<html lang="zh-CN" data-theme="${resolvedTheme}" data-visualize-standalone${embedAttr}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${docTitle}</title>
<style>${assets.css}
${hostOverrides}</style>
</head>
<body>
<script>${bridgeScript}</script>
${innerHtml}
</body>
</html>
`;
}
