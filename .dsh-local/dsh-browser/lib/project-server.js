// «Vista del proyecto»: sirve el index.html del espacio de trabajo por HTTP local, con recarga en vivo,
// como Live Server o la vista previa de Antigravity. El «Abrir» de un servidor detectado abre la raíz de
// ese servidor; esto cubre lo otro: un proyecto web sin servidor propio (un index.html y sus archivos).
//
// Solo lectura y acotado:
// - escucha en 127.0.0.1, puerto elegido por el sistema, uno por carpeta;
// - solo GET y HEAD; el Host tiene que ser 127.0.0.1/localhost con ese puerto (contra DNS rebinding);
// - rechaza pedidos de otro sitio (`Sec-Fetch-Site: cross-site`): una página cualquiera no puede leer ni
//   incrustar los archivos del proyecto;
// - nunca sale de la carpeta (también por enlaces simbólicos) ni sirve archivos o carpetas que empiezan
//   con «.» (.env, .git) ni claves (.pem, .key…);
// - se cierra solo tras `idleMs` sin pedidos.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.avif': 'image/avif', '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.wasm': 'application/wasm',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.pdf': 'application/pdf',
};
const SECRET_FILE = /\.(pem|key|p12|pfx|crt|cer|keystore|jks)$|^id_(rsa|dsa|ecdsa|ed25519)/iu;
/** Carpetas que no se recorren buscando páginas (ni se vigilan para recargar). */
const SKIP_DIRS = new Set(['node_modules', 'bower_components', 'vendor', 'target', 'coverage', '__pycache__']);
/**
 * Carpetas de trabajo que no son el proyecto: una vista previa suelta en `tmp/visor/index.html`
 * ganaba al index real solo por estar menos profunda. No se ofrecen como página del proyecto.
 */
const JUNK_DIRS = new Set(['tmp', 'temp', 'test', 'tests', '__tests__', 'backups', 'backup', 'archive', 'old']);
/** Archivos que delatan la raíz de un proyecto: su página vale más que una suelta en cualquier lado. */
const PROJECT_MARKERS = ['package.json', 'pyproject.toml', 'Cargo.toml', 'go.mod', 'composer.json', 'pom.xml', 'build.gradle', 'deno.json', '.git', '.hg'];
/** Dónde suele estar la página principal de un proyecto web, en este orden. */
const ENTRY_DIRS = ['', 'public', 'src', 'dist', 'build', 'docs', 'www', 'site', 'app', 'static'];
const LIVE_PATH = '/__dsh_live';
const LIVE_SCRIPT = `<script>(()=>{try{const e=new EventSource('${LIVE_PATH}');e.onmessage=()=>location.reload();}catch(_){}})();</script>`;

const FIND_CACHE_TTL_MS = 30000;
const FIND_CACHE_MAX = 32;
const WATCH_TOP_DIRS_MAX = 64;
const findCache = new Map();

const hidden = (name) => name.startsWith('.') || SECRET_FILE.test(name);

function normalizeRootKey(root) {
  const resolved = path.resolve(root);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function dirMtimeToken(dirPath) {
  try {
    const stat = fs.statSync(dirPath, { bigint: true });
    return stat.isDirectory() ? String(stat.mtimeNs) : 'not-dir';
  } catch {
    return 'missing';
  }
}

function buildStamp(root, watchDirs) {
  const out = new Array(watchDirs.length);
  for (let i = 0; i < watchDirs.length; i += 1) {
    const rel = watchDirs[i];
    out[i] = rel === '' ? dirMtimeToken(root) : dirMtimeToken(path.join(root, rel));
  }
  return out;
}

function sameStamp(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) if (a[i] !== b[i]) return false;
  return true;
}

/** Si `dir` (o alguno de sus padres dentro de `root`) tiene un marcador de proyecto. */
function hasProjectMarker(root, dir, markerCache) {
  if (markerCache && markerCache.has(dir)) return markerCache.get(dir);
  let found = false;
  for (const marker of PROJECT_MARKERS) {
    try { if (fs.existsSync(path.join(root, dir, marker))) { found = true; break; } } catch { /* sin acceso */ }
  }
  if (!found && dir) {
    const at = dir.lastIndexOf('/');
    const parent = at === -1 ? '' : dir.slice(0, at);
    found = hasProjectMarker(root, parent, markerCache);
  }
  if (markerCache) markerCache.set(dir, found);
  return found;
}

/**
 * Cuánto se parece `rel` a la página principal: menos es mejor. El index de la raíz manda; después el
 * de las carpetas habituales (public, src, dist…), después otros index y al final las demás páginas.
 * Lo más profundo pesa más y una página dentro de un proyecto con marcador (package.json…) gana a una
 * suelta.
 */
function pageScore(root, rel, markerCache) {
  const parts = rel.split('/');
  const name = parts[parts.length - 1];
  const dir = parts.slice(0, -1).join('/');
  const depth = parts.length - 1;
  const isIndex = /^index\.html?$/iu.test(name);
  if (isIndex && dir === '') return 0;
  const known = ENTRY_DIRS.indexOf(dir);
  let score = isIndex ? (known > 0 ? 10 + known : 40) : 200;
  if (!isIndex && known > 0) score -= 20;
  score += depth * 5;
  if (hasProjectMarker(root, dir, markerCache)) score -= 15;
  return score;
}

/**
 * Páginas HTML del proyecto, la principal primero, hasta `depth` niveles: `index.html` de la raíz o de
 * las carpetas habituales (public, src, dist…), después los demás index y al final el resto. Rutas
 * relativas con «/». No entra en carpetas de trabajo (tmp, test, backups…): una vista previa suelta
 * no es el proyecto.
 */
export function findEntries(root, { depth = 3, limit = 20, maxDirs = 4000, cacheTtlMs = FIND_CACHE_TTL_MS } = {}) {
  const useCache = Number.isFinite(cacheTtlMs) && cacheTtlMs > 0;
  const resolvedRoot = path.resolve(root);
  const cacheKey = `${normalizeRootKey(resolvedRoot)}\0${depth}\0${limit}\0${maxDirs}`;
  if (useCache) {
    let rootStat;
    try { rootStat = fs.statSync(resolvedRoot); } catch { findCache.delete(cacheKey); return []; }
    if (!rootStat.isDirectory()) { findCache.delete(cacheKey); return []; }
    const cached = findCache.get(cacheKey);
    if (cached && Date.now() - cached.at < cacheTtlMs && sameStamp(cached.stamp, buildStamp(resolvedRoot, cached.watchDirs))) {
      return cached.entries.slice();
    }
  }
  const found = [];
  const seen = new Set();
  const topDirs = [];
  const add = (rel) => { if (!seen.has(rel)) { seen.add(rel); found.push(rel); } };
  for (const dir of ENTRY_DIRS) {
    const rel = dir ? `${dir}/index.html` : 'index.html';
    try { if (fs.statSync(path.join(resolvedRoot, rel)).isFile()) add(rel); } catch { /* no está */ }
  }
  let level = [''];
  let dirs = 0;
  for (let depthNow = 0; depthNow <= depth && level.length && dirs < maxDirs; depthNow += 1) {
    const next = [];
    for (const dir of level) {
      if (dirs >= maxDirs) break;
      dirs += 1;
      let names;
      try { names = fs.readdirSync(path.join(resolvedRoot, dir), { withFileTypes: true }); } catch { continue; }
      names.sort((a, b) => a.name.localeCompare(b.name));
      for (const entry of names) {
        if (hidden(entry.name)) continue;
        const rel = dir ? `${dir}/${entry.name}` : entry.name;
        if (entry.isFile() && /\.html?$/iu.test(entry.name)) add(rel);
        else if (entry.isDirectory() && !SKIP_DIRS.has(entry.name) && !JUNK_DIRS.has(entry.name.toLowerCase())) {
          next.push(rel);
          if (depthNow === 0 && topDirs.length < WATCH_TOP_DIRS_MAX) topDirs.push(rel);
        }
      }
    }
    level = next;
  }
  const markerCache = new Map();
  const entries = found
    .map((rel) => ({ rel, score: pageScore(resolvedRoot, rel, markerCache) }))
    .sort((a, b) => a.score - b.score || a.rel.localeCompare(b.rel))
    .slice(0, limit)
    .map(({ rel }) => rel);
  if (useCache) {
    const watchSet = new Set(ENTRY_DIRS);
    for (const rel of topDirs) watchSet.add(rel);
    for (const rel of entries) {
      let at = rel.lastIndexOf('/');
      while (at !== -1) {
        const parent = rel.slice(0, at);
        watchSet.add(parent);
        at = parent.lastIndexOf('/');
      }
    }
    const watchDirs = [...watchSet];
    if (findCache.size >= FIND_CACHE_MAX && !findCache.has(cacheKey)) {
      findCache.delete(findCache.keys().next().value);
    }
    findCache.set(cacheKey, { at: Date.now(), watchDirs, stamp: buildStamp(resolvedRoot, watchDirs), entries });
  }
  return entries.slice();
}

/** Ruta absoluta dentro de `realRoot` para un pathname pedido, o null si sale de la carpeta o está oculta. */
export function resolveInside(realRoot, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); } catch { return null; }
  if (decoded.includes('\0')) return null;
  const parts = decoded.split(/[\\/]+/u).filter(Boolean);
  if (parts.some((part) => part === '..' || hidden(part))) return null;
  const target = path.resolve(realRoot, ...parts);
  let real;
  try { real = fs.realpathSync(target); } catch { real = target; }
  const rel = path.relative(realRoot, real);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
  const realParts = rel ? rel.split(/[\\/]+/u).filter(Boolean) : [];
  if (realParts.some((part) => hidden(part))) return null;
  return real;
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Agrega el script de recarga en vivo antes de `</body>` (o al final). */
export function withLiveReload(html) {
  const index = html.search(/<\/body>/iu);
  return index >= 0 ? html.slice(0, index) + LIVE_SCRIPT + html.slice(index) : html + LIVE_SCRIPT;
}

/**
 * Un servidor para una carpeta. `start()` devuelve el puerto; `close()` lo apaga (y los avisos de recarga).
 * @param {{ root: string, idleMs?: number, watch?: boolean, onClose?: () => void }} options
 */
export function createProjectServer({ root, idleMs = 30 * 60 * 1000, watch = true, onClose = () => {} }) {
  const realRoot = fs.realpathSync(root);
  const listeners = new Set();
  let server;
  let watcher;
  let idleTimer;
  let reloadTimer;
  let port = 0;
  const touch = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => close(), idleMs);
    idleTimer.unref?.();
  };
  const reload = () => {
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => { for (const res of listeners) res.write('data: reload\n\n'); }, 120);
    reloadTimer.unref?.();
  };
  const deny = (res, status, text) => { res.writeHead(status, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' }); res.end(text); };
  const handle = (req, res) => {
    touch();
    const host = String(req.headers.host ?? '').toLowerCase();
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return deny(res, 421, 'host no permitido');
    if (req.headers['sec-fetch-site'] === 'cross-site') return deny(res, 403, 'pedido de otro sitio');
    if (req.method !== 'GET' && req.method !== 'HEAD') return deny(res, 405, 'solo lectura');
    let url;
    try { url = new URL(req.url ?? '/', `http://${host}`); } catch { return deny(res, 400, 'petición inválida'); }
    if (url.pathname === LIVE_PATH) {
      res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' });
      res.write(': dsh\n\n');
      listeners.add(res);
      req.on('close', () => listeners.delete(res));
      return undefined;
    }
    let file = resolveInside(realRoot, url.pathname);
    if (!file) return deny(res, 404, 'no encontrado');
    let stat;
    try { stat = fs.statSync(file); } catch { return deny(res, 404, 'no encontrado'); }
    if (stat.isDirectory()) {
      if (!url.pathname.endsWith('/')) {
        res.writeHead(301, { location: `${url.pathname}/${url.search}`, 'cache-control': 'no-store' });
        return res.end();
      }
      const index = resolveInside(realRoot, `${url.pathname}index.html`);
      if (index && fs.existsSync(index)) {
        file = index;
        stat = fs.statSync(file);
      } else {
        const names = fs.readdirSync(file, { withFileTypes: true }).filter((entry) => !hidden(entry.name))
          .map((entry) => entry.name + (entry.isDirectory() ? '/' : '')).sort((a, b) => a.localeCompare(b));
        const items = names.map((name) => `<li><a href="${encodeURI(name)}">${escapeHtml(name)}</a></li>`).join('');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        return res.end(req.method === 'HEAD' ? undefined : withLiveReload(`<!doctype html><meta charset="utf-8"><title>${escapeHtml(url.pathname)}</title><h1>${escapeHtml(url.pathname)}</h1><ul>${items}</ul>`));
      }
    }
    const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
    const headers = { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
    if (type.startsWith('text/html')) {
      const body = Buffer.from(withLiveReload(fs.readFileSync(file, 'utf8')), 'utf8');
      res.writeHead(200, { ...headers, 'content-length': body.length });
      return res.end(req.method === 'HEAD' ? undefined : body);
    }
    res.writeHead(200, { ...headers, 'content-length': stat.size });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  };
  function close() {
    clearTimeout(idleTimer);
    clearTimeout(reloadTimer);
    try { watcher?.close(); } catch { /* nada */ }
    for (const res of listeners) res.end();
    listeners.clear();
    server?.close();
    server?.closeAllConnections?.();
    server = undefined;
    onClose();
  }
  return {
    root: realRoot,
    get port() { return port; },
    async start() {
      server = http.createServer(handle);
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', () => { server.off('error', reject); resolve(); });
      });
      port = server.address().port;
      if (watch) {
        try {
          watcher = fs.watch(realRoot, { recursive: true }, (_event, name) => {
            const parts = String(name ?? '').split(/[\\/]+/u);
            if (parts.some((part) => hidden(part) || SKIP_DIRS.has(part))) return;
            reload();
          });
          watcher.on('error', () => {});
        } catch { /* sin vigilancia: la página se recarga a mano */ }
      }
      touch();
      return port;
    },
    close,
  };
}

/** Un servidor por carpeta, reusado mientras esté abierto. */
export function createProjectServers(options = {}) {
  const open = new Map();
  return {
    origin(root) {
      const port = open.get(path.resolve(root).toLowerCase())?.server.port;
      return port ? `http://127.0.0.1:${port}` : undefined;
    },
    /** Arranca (o reusa) el servidor de `root` y devuelve su origen. */
    async serve(root) {
      const key = path.resolve(root).toLowerCase();
      let entry = open.get(key);
      if (!entry) {
        const server = createProjectServer({ ...options, root, onClose: () => { if (open.get(key) === entry) open.delete(key); } });
        entry = { server, ready: server.start() };
        open.set(key, entry);
        try {
          await entry.ready;
        } catch (error) {
          open.delete(key);
          throw error;
        }
      }
      return `http://127.0.0.1:${await entry.ready}`;
    },
    closeAll() {
      for (const { server } of [...open.values()]) server.close();
      open.clear();
    },
  };
}
