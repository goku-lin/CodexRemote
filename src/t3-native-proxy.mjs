import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const HOP_HEADERS = [
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade'
];

const T3_API_PREFIXES = [
  '/.well-known/t3/',
  '/.well-known/oauth-',
  '/api/auth/',
  '/api/orchestration/',
  '/api/attachments/',
  '/api/assets/',
  '/api/projects/mutate',
  '/api/event-log/',
  '/api/voice/',
  '/api/pull-requests/',
  '/api/preview/',
  '/api/preview-stream',
  '/api/accessibility',
  '/api/connect/',
  '/api/device-hub',
  '/api/guest',
  '/api/peer-link/',
  '/api/t3-connect/',
  '/api/observability/',
  '/api/hooks/'
];

const T3_EMBED_SHIM = `<script>(()=>{try{const u=new URL(location.href);if(u.searchParams.get('t3embed')==='1'){u.searchParams.delete('t3embed');history.replaceState(null,'',u.pathname+u.search+u.hash);}}catch{}const origFetch=window.fetch;if(typeof origFetch==='function'){window.fetch=function(input,init){try{const raw=typeof input==='string'?input:input&&typeof input.url==='string'?input.url:'';const parsed=new URL(raw,location.origin);if(parsed.origin===location.origin&&parsed.pathname==='/api/projects'){const nextInit={...(init||{})};const headers=new Headers(nextInit.headers||(input instanceof Request?input.headers:undefined));headers.set('x-t3-embed','1');nextInit.headers=headers;return origFetch.call(this,input,nextInit);}}catch{}return origFetch.call(this,input,init);};}})();</script>`;

function dropHopHeaders(source) {
  const headers = { ...source };
  const connValues = String(headers.connection || '')
    .toLowerCase()
    .split(',')
    .map(p => p.trim())
    .filter(Boolean);
  for (const name of [...HOP_HEADERS, ...connValues]) {
    delete headers[name];
  }
  return headers;
}

function sanitizeCookieHeader(cookieHeader) {
  const kept = String(cookieHeader || '')
    .split(';')
    .map(part => part.trim())
    .filter(part => part && !/^codex_relay_(?:browser|session)=/i.test(part));
  return kept.join('; ');
}

function buildUpstreamHeaders(req, { port, token, secure, forceIdentity = false }) {
  const headers = dropHopHeaders(req.headers);
  for (const key of Object.keys(headers)) {
    if (/^(?:forwarded$|x-forwarded-|tailscale-)/i.test(key)) delete headers[key];
  }
  const cleanCookie = sanitizeCookieHeader(headers.cookie);
  if (cleanCookie) headers.cookie = cleanCookie;
  else delete headers.cookie;
  headers.authorization = `Bearer ${token}`;
  headers.host = `127.0.0.1:${port}`;
  headers['x-forwarded-proto'] = secure ? 'https' : 'http';
  headers.origin = `http://127.0.0.1:${port}`;
  if (forceIdentity) {
    headers['accept-encoding'] = 'identity';
  }
  return headers;
}

function rewriteResponseHeaders(incomingHeaders, reqPath) {
  const headers = dropHopHeaders(incomingHeaders);
  delete headers['x-frame-options'];
  const csp = headers['content-security-policy'];
  if (typeof csp === 'string') {
    headers['content-security-policy'] = csp.replace(/frame-ancestors\s+'none'/gi, "frame-ancestors 'self'");
  }
  const isImmutableAsset = /^\/assets\/[A-Za-z0-9._-]+-[A-Za-z0-9_-]{8,}\.(?:js|css|woff2?)(?:\?|$)/.test(reqPath);
  const cc = typeof headers['cache-control'] === 'string' ? headers['cache-control'] : '';
  if (isImmutableAsset && /\bimmutable\b/i.test(cc) && !/\bno-store\b/i.test(cc)) {
    const maxAge = cc.match(/(?:^|,\s*)max-age=(\d+)(?:,|$)/i)?.[1];
    headers['cache-control'] = maxAge ? `private, max-age=${maxAge}, immutable` : 'private, max-age=3600';
  } else {
    headers['cache-control'] = 'private, no-store';
  }
  return headers;
}

function offlineHtml(message) {
  const safe = String(message || '本机 T3 Code 未启动或无法连接').replace(/[&<>"']/g, ch => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[ch]);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>T3 Code</title><style>html,body{margin:0;height:100%;background:#000;color:#e4e4e7;font:14px/1.6 system-ui,sans-serif;display:grid;place-items:center}main{max-width:340px;padding:24px;text-align:center}h1{font-size:16px;margin:0 0 8px}p{color:#8a8f98;margin:0 0 18px;font-size:13px}button{border:1px solid rgba(255,255,255,.16);background:#18181b;color:#f4f4f5;border-radius:9px;padding:8px 16px;font:inherit;font-size:13px;cursor:pointer}button:hover{background:#27272a}</style></head><body><main><h1>T3 Code 暂未连接</h1><p>${safe}</p><button onclick="location.reload()">重新连接</button></main></body></html>`;
}

function injectEmbedShim(html) {
  if (/<head[^>]*>/i.test(html)) {
    return html.replace(/<head[^>]*>/i, match => `${match}${T3_EMBED_SHIM}`);
  }
  return `${T3_EMBED_SHIM}${html}`;
}

export function createT3NativeProxy({ t3Bridge, browserAccess, isLocalBrowser, publicDir }) {
  const hasPublicFile = pathname => {
    if (!publicDir || !pathname || pathname === '/') return false;
    const safePath = path.normalize(pathname).replace(/^([.][.][\\/])+/, '');
    const full = path.join(publicDir, safePath);
    if (!full.startsWith(publicDir)) return false;
    try {
      return fs.existsSync(full) && fs.statSync(full).isFile();
    } catch {
      return false;
    }
  };

  function isT3ProxyWsPath(pathname) {
    return pathname === '/ws' || pathname.startsWith('/ws/');
  }

  function isT3ProxyHttpPath(req, pathname, url) {
    if (pathname === '/' && req.method === 'GET' && url?.searchParams?.get('t3embed') === '1') {
      return true;
    }
    if (pathname.startsWith('/assets/')) return true;
    if ((pathname === '/favicon.ico' || pathname === '/apple-touch-icon.png') && !hasPublicFile(pathname)) {
      return true;
    }
    if (T3_API_PREFIXES.some(prefix => pathname === prefix || pathname.startsWith(prefix))) {
      return true;
    }
    if (pathname === '/api/projects' && String(req.headers['x-t3-embed'] || '') === '1') {
      return true;
    }
    if (
      req.method === 'GET'
      && String(req.headers['sec-fetch-dest'] || '').toLowerCase() === 'iframe'
      && !pathname.startsWith('/api/')
      && !hasPublicFile(pathname)
    ) {
      return true;
    }
    return false;
  }

  function isSecure(req) {
    const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    return Boolean(req.socket?.encrypted || proto === 'https');
  }

  async function handleHttp(req, res, pathname, url) {
    const isHtmlEntry = req.method === 'GET'
      && (pathname === '/' || (!pathname.startsWith('/api/') && !pathname.startsWith('/assets/') && !pathname.startsWith('/.well-known/')));

    const allowNav = req.method === 'GET' && !pathname.startsWith('/api/');
    if (browserAccess && !browserAccess.sameOrigin(req, { allowEntryNavigation: allowNav })) {
      res.writeHead(403, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ error: '访问来源不匹配。' }));
      return;
    }
    const local = typeof isLocalBrowser === 'function' ? isLocalBrowser(req) : false;
    if (browserAccess && !local && !browserAccess.authorized(req)) {
      if (isHtmlEntry) {
        res.writeHead(401, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(offlineHtml('请先在主页面完成浏览器配对。'));
      } else {
        res.writeHead(401, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ error: '请先使用电脑上的配对码连接。' }));
      }
      return;
    }

    let token;
    try {
      token = await t3Bridge.ensureToken();
    } catch (err) {
      if (isHtmlEntry) {
        res.writeHead(503, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(offlineHtml(err?.message || '请先启动本机 T3 Code，再点击重新连接。'));
      } else {
        res.writeHead(503, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ error: err?.message || '本机 T3 Code 未启动或无法连接。' }));
      }
      return;
    }

    // Strip internal t3embed query marker before forwarding upstream.
    let upstreamPath = req.url || pathname;
    if (pathname === '/' && url?.searchParams?.get('t3embed') === '1') {
      const clean = new URL(url.toString());
      clean.searchParams.delete('t3embed');
      upstreamPath = `${clean.pathname}${clean.search}`;
    }

    const upstreamHeaders = buildUpstreamHeaders(req, {
      port: t3Bridge.port,
      token,
      secure: isSecure(req),
      forceIdentity: isHtmlEntry
    });

    const upstream = http.request({
      hostname: '127.0.0.1',
      port: t3Bridge.port,
      path: upstreamPath,
      method: req.method,
      headers: upstreamHeaders
    }, incoming => {
      if (incoming.statusCode === 401 && t3Bridge.session) {
        t3Bridge.session = null;
      }
      const resHeaders = rewriteResponseHeaders(incoming.headers, upstreamPath);
      const contentType = String(resHeaders['content-type'] || '').toLowerCase();
      if (isHtmlEntry && contentType.includes('text/html') && incoming.statusCode >= 200 && incoming.statusCode < 300) {
        const chunks = [];
        incoming.on('data', c => chunks.push(c));
        incoming.on('error', () => res.destroy());
        incoming.on('end', () => {
          const html = Buffer.concat(chunks).toString('utf8');
          const rewritten = Buffer.from(injectEmbedShim(html), 'utf8');
          delete resHeaders['content-encoding'];
          resHeaders['content-length'] = String(rewritten.length);
          res.writeHead(incoming.statusCode, resHeaders);
          res.end(rewritten);
        });
        return;
      }
      res.writeHead(incoming.statusCode, resHeaders);
      incoming.on('error', () => res.destroy());
      incoming.pipe(res);
    });

    upstream.on('error', err => {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (isHtmlEntry) {
        res.writeHead(502, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(offlineHtml(err?.message || '本机 T3 服务暂时无法连接。'));
      } else {
        res.writeHead(502, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
        res.end(JSON.stringify({ error: '本机 T3 服务暂时无法连接。' }));
      }
    });
    res.on('close', () => {
      if (!res.writableEnded) upstream.destroy();
    });
    req.on('error', () => upstream.destroy());
    req.pipe(upstream);
  }

  async function handleUpgrade(req, socket, head) {
    let pathname = '';
    try {
      pathname = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname;
    } catch {
      socket.destroy();
      return;
    }
    if (!isT3ProxyWsPath(pathname)) {
      socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }
    socket.on('error', () => socket.destroy());
    const local = typeof isLocalBrowser === 'function' ? isLocalBrowser(req) : false;
    const sameOriginOk = !browserAccess || browserAccess.sameOrigin(req);
    const authOk = !browserAccess || local || browserAccess.authorized(req);
    if (req.method !== 'GET' || req.headers.upgrade?.toLowerCase() !== 'websocket' || !sameOriginOk || !authOk) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }

    let token;
    try {
      token = await t3Bridge.ensureToken();
    } catch {
      socket.end('HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
      return;
    }

    const headers = {
      ...buildUpstreamHeaders(req, { port: t3Bridge.port, token, secure: isSecure(req) }),
      connection: 'Upgrade',
      upgrade: 'websocket'
    };
    const upstream = http.request({
      hostname: '127.0.0.1',
      port: t3Bridge.port,
      path: req.url,
      method: 'GET',
      headers
    });
    upstream.setTimeout(10000, () => upstream.destroy());
    upstream.on('response', incoming => {
      incoming.resume();
      if (incoming.statusCode === 401 && t3Bridge.session) t3Bridge.session = null;
      socket.end(`HTTP/1.1 ${incoming.statusCode} ${incoming.statusMessage || 'Unavailable'}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
    });
    upstream.on('error', () => socket.destroy());
    upstream.on('upgrade', (incoming, target, targetHead) => {
      if (socket.destroyed) { target.destroy(); return; }
      target.on('error', () => socket.destroy());
      target.on('close', () => socket.destroy());
      socket.on('close', () => target.destroy());
      target.setTimeout(0);
      let raw = 'HTTP/1.1 101 Switching Protocols\r\n';
      for (let i = 0; i < incoming.rawHeaders.length; i += 2) {
        raw += `${incoming.rawHeaders[i]}: ${incoming.rawHeaders[i + 1]}\r\n`;
      }
      raw += '\r\n';
      socket.write(raw);
      if (head?.length) target.write(head);
      if (targetHead?.length) socket.write(targetHead);
      socket.pipe(target);
      target.pipe(socket);
    });
    socket.on('close', () => upstream.destroy());
    upstream.end();
  }

  return { isT3ProxyHttpPath, isT3ProxyWsPath, handleHttp, handleUpgrade };
}
