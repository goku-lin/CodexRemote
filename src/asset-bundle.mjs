import crypto from 'node:crypto';
import path from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import { negotiateEncoding } from './http-response.mjs';

const brotli = promisify(brotliCompress);
const compressGzip = promisify(gzip);

async function packAsset(prefix, ext, type, rawBytes, { fixedUrl = null, hashSlice = 12 } = {}) {
  const identity = Buffer.from(rawBytes);
  const hash = crypto.createHash('sha256').update(identity).digest('hex').slice(0, hashSlice);
  const url = fixedUrl || `/relay-assets/${prefix}.${hash}.${ext}`;
  const etag = `W/"${hash}"`;
  const [brRaw, gzipRaw] = identity.length >= 1024
    ? await Promise.all([
      brotli(identity, { params: { [constants.BROTLI_PARAM_QUALITY]: 5 } }),
      compressGzip(identity)
    ])
    : [null, null];
  return {
    url,
    hash,
    etag,
    type,
    identity,
    br: brRaw && brRaw.length < identity.length ? brRaw : null,
    gzip: gzipRaw && gzipRaw.length < identity.length ? gzipRaw : null
  };
}

export function createAssetBundler({ rootDir, publicDir }) {
  let promise = null;
  let cached = null;
  let failed = false;

  async function build() {
    let esbuild;
    try {
      esbuild = await import('esbuild');
    } catch {
      failed = true;
      return null;
    }
    try {
      const [jsOut, cssOut] = await Promise.all([
        esbuild.build({
          entryPoints: [path.join(publicDir, 'app.js')],
          absWorkingDir: rootDir,
          bundle: true,
          splitting: true,
          format: 'esm',
          target: ['es2022'],
          minify: true,
          write: false,
          outdir: path.join(rootDir, 'relay-assets'),
          entryNames: '[name].[hash]',
          chunkNames: 'chunk.[hash]',
          logLevel: 'silent'
        }),
        esbuild.build({
          entryPoints: [path.join(publicDir, 'styles.css')],
          absWorkingDir: rootDir,
          bundle: true,
          target: ['es2022'],
          minify: true,
          write: false,
          logLevel: 'silent'
        })
      ]);
      const jsFiles = jsOut.outputFiles || [];
      const cssBytes = cssOut.outputFiles?.[0]?.contents;
      if (!jsFiles.length || !cssBytes) return null;
      const packedJsFiles = await Promise.all(
        jsFiles.map(file => {
          const base = path.basename(file.path);
          return packAsset('app', 'js', 'text/javascript; charset=utf-8', file.contents, {
            fixedUrl: `/relay-assets/${base}`
          });
        })
      );
      const js = packedJsFiles.find(asset => /^\/relay-assets\/app\.[^/]+\.js$/i.test(asset.url)) || packedJsFiles[0];
      const css = await packAsset('styles', 'css', 'text/css; charset=utf-8', cssBytes);
      const byUrl = new Map([[css.url, css]]);
      for (const asset of packedJsFiles) byUrl.set(asset.url, asset);
      cached = { js, css, byUrl };
      return cached;
    } catch {
      failed = true;
      return null;
    }
  }

  return {
    get() {
      if (cached) return Promise.resolve(cached);
      if (failed) return Promise.resolve(null);
      if (!promise) promise = build().finally(() => { if (!cached) promise = null; });
      return promise;
    },
    peek() {
      return cached;
    }
  };
}

export function rewriteIndexHtml(html, bundle) {
  if (!bundle?.js?.url || !bundle?.css?.url) return html;
  let out = String(html);
  out = out.replace(/<link\s+rel="stylesheet"\s+href="\/styles\.css"\s*\/?>/i, `<link rel="stylesheet" href="${bundle.css.url}" />`);
  out = out.replace(/[ \t]*<link\s+rel="modulepreload"\s+href="\/[^"]+\.js"\s*\/?>\r?\n?/gi, '');
  out = out.replace(
    `<link rel="stylesheet" href="${bundle.css.url}" />`,
    `<link rel="stylesheet" href="${bundle.css.url}" />\n  <link rel="modulepreload" href="${bundle.js.url}" />`
  );
  out = out.replace(/<script\s+type="module"\s+src="\/app\.js"><\/script>/i, `<script type="module" src="${bundle.js.url}"></script>`);
  return out;
}

export function sendCachedAsset(req, res, asset, { cacheControl = 'public, max-age=31536000, immutable' } = {}) {
  const headers = {
    'content-type': asset.type,
    vary: 'Accept-Encoding',
    'cache-control': cacheControl,
    etag: asset.etag
  };
  const tag = asset.etag.replace(/^W\//, '');
  const matches = String(req.headers['if-none-match'] || '').split(',')
    .some(value => value.trim() === '*' || value.trim().replace(/^W\//, '') === tag);
  if (matches && ['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(304, headers);
    res.end();
    return true;
  }
  const encoding = asset.identity.length >= 1024 ? negotiateEncoding(req.headers['accept-encoding']) : null;
  let body = asset.identity;
  if (encoding === 'br' && asset.br) {
    body = asset.br;
    headers['content-encoding'] = 'br';
  } else if (encoding === 'gzip' && asset.gzip) {
    body = asset.gzip;
    headers['content-encoding'] = 'gzip';
  }
  headers['content-length'] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
  return true;
}

export function serveBundledAsset(pathname, req, res, bundle) {
  const asset = bundle?.byUrl?.get(pathname);
  if (!asset) return false;
  return sendCachedAsset(req, res, asset, { cacheControl: 'public, max-age=31536000, immutable' });
}
