// Rutas HTTP de dsh-office (todas bajo /api, con la cookie y el control de Host/Origin de DSH):
// - GET  /api/dsh-office/web/<app>/<archivo>: la versión web (WASM) de cada app, para el iframe del panel.
// - GET  /api/dsh-office/status: qué apps hay instaladas.
// - POST /api/dsh-office/save: lo que la app del panel guarda, escrito en el archivo del workspace.
// - POST /api/dsh-office/open-app: abre el archivo en la app de escritorio.
// - GET /api/dsh-office/stat y POST /api/dsh-office/diff: panel en vivo (live.js).
import { execFile as nodeExecFile, spawn as nodeSpawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import nodeFs from 'node:fs';
import { officeTempDir, removeTemp } from './tmp.js';
import path from 'node:path';
import { APPS } from './catalog.js';
import { craftEnv, accessDeniedHint } from './install.js';
import { confine } from './paths.js';
import { withFileWrites } from './write-coordinator.js';
import { liveRoutes } from './live.js';
import { readBoundedBody, RequestBodyTooLarge } from '../../dsh-rpc-shared/bounded-body.js';

export const BASE = '/api/dsh-office';
export const MAX_SAVE_BODY_BYTES = 25 * 1024 * 1024;
const SESSION_ID = /^[A-Za-z0-9_.:-]{1,200}$/u;
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.wasm': 'application/wasm', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.ico': 'image/x-icon',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};
/** Formato en que cada app entrega «Guardar» desde su versión web. */
const NATIVE_SAVE = { wordcraft: 'docx', gridcraft: 'xlsx', deckcraft: 'deckcraft' };
/** Formatos que cada CLI sabe escribir con `convert` (lo demás se rechaza en vez de perder el archivo). */
const WRITABLE = {
  wordcraft: ['docx', 'dotx', 'odt', 'rtf', 'html', 'md', 'txt', 'pdf'],
  gridcraft: ['xlsx', 'csv', 'tsv', 'json', 'html', 'pdf'],
  deckcraft: ['pptx', 'deckcraft', 'pdf'],
};

export const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const extOf = name => path.extname(String(name ?? '')).slice(1).toLowerCase();
const stemOf = name => path.basename(String(name ?? ''), path.extname(String(name ?? ''))).toLowerCase();

/** Lo que acepta el host en cada tramo de una ruta exacta (dsh-client-connection, ENDPOINT_SEGMENT_PATTERN). */
const ROUTE_SEGMENT = /^[A-Za-z0-9_$.-]+$/;

/**
 * Rutas GET de la versión web de cada app instalada: solo los archivos que carga la página (sin
 * README, licencias ni reglas de hosting). Sin ruta de carpeta: el host rechaza las que terminan en «/»,
 * y el iframe pide index.html por nombre.
 */
export function webRoutes(install, { fs = nodeFs, onError } = {}) {
  const routes = [];
  for (const [id, entry] of Object.entries(install.apps)) {
    if (!entry.web || !APPS[id]) continue;
    try {
      for (const name of fs.readdirSync(entry.web)) {
        const file = path.join(entry.web, name);
        if (!Object.hasOwn(TYPES, path.extname(name).toLowerCase()) || !ROUTE_SEGMENT.test(name) || name.startsWith('.')) continue;
        if (!fs.statSync(file).isFile()) continue;
        const index = name === 'index.html';
        const headers = {
          'content-type': TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream',
          'x-content-type-options': 'nosniff',
          // Los nombres llevan hash de contenido; solo index.html se revalida.
          'cache-control': index ? 'no-cache' : 'public, max-age=31536000, immutable',
        };
        const fetch = async () => new Response(await fs.promises.readFile(file), { status: 200, headers });
        routes.push({ path: `${BASE}/web/${id}/${name}`, methods: ['GET'], requestBody: 'buffered', fetch });
      }
    } catch (error) {
      // Una carpeta web desinstalada o ilegible deja sin vista web a esa app; las demás rutas siguen.
      onError?.(id, error);
    }
  }
  return routes;
}

/**
 * Dónde guardar lo que entregó la app. Mismo nombre → el archivo abierto (convertido si la app entregó
 * su formato propio); otro nombre (Guardar como, Exportar) → un archivo nuevo en la misma carpeta.
 * @returns {{ path: string, convertFrom?: string, created: boolean }}
 */
export function saveTarget(appId, openPath, incomingName) {
  // Un nombre, no una ruta: lo que traiga separadores se rechaza en lugar de recortarse en silencio.
  const incoming = String(incomingName ?? '');
  if (!incoming || incoming === '.' || incoming === '..' || /[\\/:*?"<>|\0]/.test(incoming)) throw Object.assign(new Error(`invalid file name: ${incomingName}`), { status: 400, code: 'invalid-name' });
  const inExt = extOf(incoming);
  const openExt = extOf(openPath);
  if (stemOf(incoming) === stemOf(openPath)) {
    if (inExt === openExt) return { path: openPath, created: false };
    if (inExt === NATIVE_SAVE[appId]) {
      if (!WRITABLE[appId].includes(openExt)) throw Object.assign(new Error(`${APPS[appId].label} cannot write .${openExt}; use Save As with a .${NATIVE_SAVE[appId]} name`), { status: 422, code: 'cannot-write' });
      return { path: openPath, convertFrom: inExt, created: false };
    }
  }
  return { path: path.join(path.dirname(openPath), incoming), created: true };
}

/**
 * «Guardar copia» después de un conflicto: un archivo hermano libre (`informe (copia).docx`,
 * `informe (copia 2).docx`…) con el formato del abierto, convertido si la app entregó el suyo propio.
 * @returns {{ path: string, convertFrom?: string, created: true }}
 */
export function copyTarget(appId, openPath, incomingName, exists) {
  const same = saveTarget(appId, openPath, incomingName);
  const ext = same.created ? path.extname(String(incomingName)) : path.extname(openPath);
  const dir = path.dirname(openPath);
  const stem = path.basename(openPath, path.extname(openPath));
  for (let n = 1; n <= 99; n++) {
    const candidate = path.join(dir, `${stem} (copia${n === 1 ? '' : ` ${n}`})${ext}`);
    if (!exists(candidate)) return { path: candidate, ...(same.convertFrom ? { convertFrom: same.convertFrom } : {}), created: true };
  }
  throw Object.assign(new Error(`too many copies of ${path.basename(openPath)}`), { status: 409, code: 'exists', fileName: `${stem} (copia)${ext}` });
}

function run(execFile, file, args) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { env: craftEnv(), windowsHide: true, timeout: 120000, encoding: 'utf8' }, (error, _stdout, stderr) => {
      if (!error) return resolve();
      const detail = String(stderr || error.message).trim().split(/\r?\n/).slice(-2).join(' | ');
      accessDeniedHint(file, detail).then((hint) => reject(new Error(`${detail}${hint}`)));
    });
  });
}

async function writeAtomic(fs, target, bytes, { exclusive = false, beforePublish } = {}) {
  const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
  try {
    await fs.promises.writeFile(temp, bytes, { flag: 'wx' });
    // El guard síncrono corre después del staging y justo antes del publish, sin otro await.
    beforePublish?.();
    // Guardar como/copias deben reclamar el nombre sin reemplazar un archivo que apareció
    // después de existsSync. El enlace es atómico y falla con EEXIST si otra escritura ganó.
    if (exclusive) fs.linkSync(temp, target);
    else fs.renameSync(temp, target);
  } finally {
    await removeTemp(temp, { fs });
  }
}

/**
 * Carpeta del chat dueño del archivo. Solo direcciones de sesión: una ruta absoluta suelta no dice
 * qué workspace la acota, así que no se escribe.
 */
function sessionRoot(ctx, sessionId) {
  if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) throw Object.assign(new Error('invalid session id'), { status: 400, code: 'invalid-session' });
  let session;
  try { session = ctx.get?.('sessions')?.get?.(sessionId); } catch { session = undefined; }
  const cwd = session?.header?.cwd;
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw Object.assign(new Error('the chat that owns this file is not open'), { status: 404, code: 'not-open' });
  return cwd;
}

/** Ruta absoluta del archivo abierto en el panel, dentro del workspace de su chat. */
export function openFile(ctx, url, fs) {
  const root = sessionRoot(ctx, url.searchParams.get('session'));
  const requested = url.searchParams.get('path');
  let absolute;
  try { absolute = confine(root, requested ?? '', { fs }); } catch (error) { throw Object.assign(error, { status: 403, code: 'outside' }); }
  const stat = fs.statSync(absolute, { throwIfNoEntry: false });
  if (!stat?.isFile()) throw Object.assign(new Error(`not a file: ${requested}`), { status: 404, code: 'not-file' });
  return { root, absolute };
}

export function createSaveHandler(ctx, install, { fs = nodeFs, execFile = nodeExecFile } = {}) {
  return async (request) => {
    try {
      const url = new URL(request.url);
      const appId = url.searchParams.get('app');
      if (!APPS[appId]) return json(400, { error: 'unknown app', code: 'unknown-app' });
      const { root, absolute } = openFile(ctx, url, fs);
      const bytes = await readBoundedBody(request, MAX_SAVE_BODY_BYTES);
      if (!bytes.length) return json(400, { error: 'empty file', code: 'empty' });
      // Después de un conflicto la persona elige: `copy=1` («Guardar copia») o `force=1` («Sobrescribir»).
      const copy = url.searchParams.get('copy') === '1';
      const target = copy
        ? copyTarget(appId, absolute, url.searchParams.get('name'), file => fs.existsSync(file))
        : saveTarget(appId, absolute, url.searchParams.get('name'));
      confine(root, target.path, { fs });
      return await withFileWrites([absolute, target.path], async () => {
        // La ruta puede haber cambiado mientras esta solicitud esperaba su turno.
        const current = openFile(ctx, url, fs);
        if (current.root !== root || current.absolute !== absolute) return json(409, { error: 'the workspace path changed while this view was saving', code: 'changed' });
        confine(root, target.path, { fs });
        const base = url.searchParams.get('force') === '1' ? null : url.searchParams.get('base');
        const checkBase = (message) => {
          if (!target.created && base && sha256(fs.readFileSync(target.path)) !== base) {
            throw Object.assign(new Error(message), { status: 409, code: 'changed' });
          }
        };
        if (target.created && fs.existsSync(target.path)) {
          return json(409, { error: `${path.basename(target.path)} already exists; choose another name`, code: 'exists', name: path.basename(target.path) });
        }
        checkBase('the file changed on disk since this view loaded it (the agent may have saved it)');
        let output = bytes;
        if (target.convertFrom) {
          const cli = install.apps[appId]?.cli;
          if (!cli) return json(503, { error: `${APPS[appId].label} is not installed`, code: 'not-installed' });
          const dir = await officeTempDir('dsh-office-save-');
          try {
            const source = path.join(dir, `in.${target.convertFrom}`);
            const converted = path.join(dir, `out${path.extname(target.path)}`);
            await fs.promises.writeFile(source, bytes);
            try { await run(execFile, cli, ['convert', source, converted]); } catch (error) { throw Object.assign(error, { status: 500, code: 'convert-failed' }); }
            output = await fs.promises.readFile(converted);
          } finally {
            await removeTemp(dir, { fs });
          }
        }
        try {
          await writeAtomic(fs, target.path, output, {
            exclusive: target.created,
            // Cubre escritores externos durante conversión/staging. No hay await entre esta
            // lectura y renameSync/linkSync; escrituras coordinadas esperan el lock anterior.
            beforePublish: () => checkBase('the file changed on disk while this view was saving it'),
          });
        } catch (error) {
          if (target.created && error.code === 'EEXIST') {
            return json(409, { error: `${path.basename(target.path)} already exists; choose another name`, code: 'exists', name: path.basename(target.path) });
          }
          throw error;
        }
        return json(200, { ok: true, path: path.relative(root, target.path).replace(/\\/g, '/'), created: target.created, bytes: output.length, sha256: sha256(output) });
      });
    } catch (error) {
      if (error instanceof RequestBodyTooLarge) return json(413, { error: error.message, code: 'body-too-large' });
      const code = typeof error.code === 'string' && !error.code.startsWith('E') ? error.code : undefined;
      return json(error.status ?? 500, { error: error.message, ...(code ? { code } : {}), ...(code && error.fileName ? { name: error.fileName } : {}) });
    }
  };
}

export function createOpenAppHandler(ctx, install, { fs = nodeFs, spawn = nodeSpawn, spawnTimeoutMs = 5000 } = {}) {
  return async (request) => {
    try {
      const url = new URL(request.url);
      const appId = url.searchParams.get('app');
      const exe = install.apps[appId]?.app;
      if (!APPS[appId] || !exe) return json(404, { error: `${APPS[appId]?.label ?? 'the app'} desktop build is not installed` });
      const { absolute } = openFile(ctx, url, fs);
      const child = spawn(exe, [absolute], { detached: true, stdio: 'ignore', windowsHide: false, cwd: path.dirname(absolute) });
      // `spawn` sólo encola el proceso: sin esperar `spawn`/`error` la ruta respondía ok aunque el
      // ejecutable no existiera y el panel dijera que la app se abrió.
      const failure = await new Promise((resolve) => {
        const done = (error) => { clearTimeout(timer); resolve(error); };
        const timer = setTimeout(() => done(new Error('no confirmó que arrancó')), spawnTimeoutMs);
        child.once?.('spawn', () => done(undefined));
        child.once?.('error', (error) => done(error ?? new Error('no arrancó')));
      });
      if (failure) return json(500, { error: `No se pudo abrir ${APPS[appId].label} de escritorio: ${failure.message}` });
      child.unref();
      return json(200, { ok: true, pid: child.pid ?? null });
    } catch (error) {
      return json(error.status ?? 500, { error: error.message });
    }
  };
}

export function statusBody(install) {
  return {
    apps: Object.fromEntries(Object.values(APPS).map(app => {
      const entry = install.apps[app.id];
      return [app.id, {
        installed: Boolean(entry),
        version: entry?.version ?? null,
        web: Boolean(entry?.web),
        desktop: Boolean(entry?.app),
        tool: app.tool,
        label: app.label,
        office: app.office,
        extensions: app.previewExtensions,
        alternateExtensions: app.alternateExtensions ?? [],
      }];
    })),
    ...(install.error ? { error: install.error } : {}),
  };
}

export function officeRoutes(ctx, install, deps = {}) {
  return [
    ...webRoutes(install, deps),
    { path: `${BASE}/status`, methods: ['GET'], requestBody: 'buffered', fetch: async () => json(200, statusBody(install)) },
    { path: `${BASE}/save`, methods: ['POST'], requestBody: 'streaming', fetch: createSaveHandler(ctx, install, deps) },
    { path: `${BASE}/open-app`, methods: ['POST'], requestBody: 'buffered', fetch: createOpenAppHandler(ctx, install, deps) },
    ...liveRoutes(ctx, install, deps),
  ];
}
