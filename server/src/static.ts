import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.glb': 'model/gltf-binary',
  '.bin': 'application/octet-stream',
};

/** Text-like files worth compressing (JPG/PNG are already compressed). */
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.wasm', '.svg', '.glb', '.bin']);
/** Compressed bodies kept in memory, keyed by path + mtime + encoding (capped). */
const CACHE_LIMIT = 200 * 1024 * 1024;
const cache = new Map<string, Buffer>();
let cacheBytes = 0;

function compressed(file: string, mtime: number, enc: 'br' | 'gzip') {
  const key = `${file}|${mtime}|${enc}`;
  const hit = cache.get(key);
  if (hit) {
    // Refresh recency
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const raw = fs.readFileSync(file);
  const body = enc === 'br'
    ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 5, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: raw.length } })
    : zlib.gzipSync(raw, { level: 6 });
  cache.set(key, body);
  cacheBytes += body.length;
  while (cacheBytes > CACHE_LIMIT && cache.size) {
    const [k, v] = cache.entries().next().value as [string, Buffer];
    cache.delete(k);
    cacheBytes -= v.length;
  }
  return body;
}

/**
 * Serves the built client in production, brotli/gzip compressed (map JSON and models shrink 5–10×),
 * with long caching for hashed assets.
 */
export function serveStatic(root: string, urlPath: string, req: http.IncomingMessage, res: http.ServerResponse) {
  let file = path.normalize(path.join(root, urlPath));
  if (!file.startsWith(root)) {
    res.writeHead(403).end();
    return;
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(root, 'index.html');
  if (!fs.existsSync(file)) {
    res.writeHead(404).end('Client not built. In development open the Vite dev server instead.');
    return;
  }
  const ext = path.extname(file);
  const stat = fs.statSync(file);
  const headers: Record<string, string> = {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    // Vite's /assets are content-hashed; map and model data change only with a rebuild.
    'Cache-Control': urlPath.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : ext === '.html' ? 'no-cache' : 'public, max-age=86400',
    Vary: 'Accept-Encoding',
  };
  const accept = String(req.headers['accept-encoding'] ?? '');
  const enc = !COMPRESSIBLE.has(ext) || stat.size < 1024 ? null : /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
  if (!enc) {
    res.writeHead(200, headers);
    fs.createReadStream(file).pipe(res);
    return;
  }
  const body = compressed(file, stat.mtimeMs, enc);
  res.writeHead(200, { ...headers, 'Content-Encoding': enc, 'Content-Length': String(body.length) });
  res.end(body);
}
