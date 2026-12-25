// Host (servidor) de dsh-diff-review: rutas RPC /api/dsh-diff-review/list y /revert.
// Solo LEE los registros de dsh-checkpoints (no captura nada). Reutiliza createCheckpoints
// (dsh-checkpoints/lib/index.js) para leer con la misma verificacion de integridad (sha256).
//
// Servicios del host usados:
//   connection.fetch.register({path, methods, requestBody, fetch})  dsh-client-connection lib/index.js:546-550, 583-596
//   ctx.get('agents').get(id).status                                 patron de dsh-subagent-routing/lib/lifecycle.js:424
//   clientRequestSchema de @deepseek-ai/dsh-client-connection        patron de dsh-providers/lib/index.js:1473-1487
import nodeFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export const name = 'diff-review';
export const inject = ['connection'];
export const ROUTE_PREFIX = '/api/dsh-diff-review/';
export const RPC_METHOD_PREFIX = 'dsh-diff-review/';
export const ENDPOINTS = Object.freeze(['list', 'revert']);
export const MAX_GROUPS = 10;
export const MAX_TEXT_BYTES = 400 * 1024;
export const MAX_FILES_PER_GROUP = 200;

const MESSAGES = {
  generic: 'No se pudo completar la operación.',
  busy: 'Espera a que termine la respuesta actual antes de revertir.',
  noAgents: 'No se pudo comprobar si hay un turno en curso; no se revierte nada.',
  unknown: 'Ese archivo no está registrado en los checkpoints de esta sesión.',
  newer: 'El archivo se modificó en un turno posterior; revierte primero el turno más reciente.',
  unrestorable: 'El registro previo de este archivo no es restaurable (demasiado grande o dañado).',
  outside: 'Ese archivo queda fuera del espacio de trabajo de la sesión; no se revierte.',
  changed: 'El archivo cambió después de mostrarse; no se revirtió nada. Actualiza la lista y revisa el estado actual.',
  unseen: 'Falta la huella del estado mostrado; no se revirtió nada. Recarga la página y vuelve a intentarlo.',
};

class DiffReviewError extends Error {
  constructor(code, message, issues = []) { super(message); this.code = code; this.issues = issues; }
}
const invalid = (message, issues) => new DiffReviewError('invalid-request', message, issues);
export function errorResult(error) {
  if (error instanceof DiffReviewError) return { ok: false, error: { code: error.code, message: error.message, details: { issues: error.issues } } };
  return { ok: false, error: { code: 'internal', message: MESSAGES.generic, details: { issues: [] } } };
}

const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function describeBytes(bytes) {
  const hash = () => createHash('sha1').update(bytes).digest('hex');
  if (bytes.length > MAX_TEXT_BYTES) return { state: 'large', size: bytes.length, hash: hash() };
  if (bytes.includes(0)) return { state: 'binary', size: bytes.length, hash: hash() };
  try { return { state: 'text', text: new TextDecoder('utf-8', { fatal: true }).decode(bytes), size: bytes.length }; }
  catch { return { state: 'binary', size: bytes.length, hash: hash() }; }
}
/** Convierte un registro de checkpoints en {state, text?, size}. */
export function describeImage(record) {
  if (!record || record.missing) return { state: 'missing' };
  if (record.tooLarge) return { state: 'large', size: record.size };
  if (record.absent || record.existed === false) return { state: 'absent' };
  return describeBytes(Buffer.from(record.contentBase64 ?? '', 'base64'));
}
const sameImage = (a, b) => a.state === b.state && (a.state !== 'text' || a.text === b.text) && ((a.state !== 'binary' && a.state !== 'large') || (a.size === b.size && a.hash === b.hash));

export function statusOf(before, after) {
  if (before.state === 'absent' && after.state === 'absent') return 'unchanged';
  if (before.state === 'absent') return 'added';
  if (after.state === 'absent') return 'deleted';
  return sameImage(before, after) ? 'unchanged' : 'modified';
}

/** Primer registro (el mas antiguo) de cada ruta dentro de un grupo. */
export function firstByPath(group) {
  const map = new Map();
  for (const record of group.records) if (!map.has(record.path)) map.set(record.path, record);
  return map;
}

/**
 * Construye la vista a partir de los grupos de checkpoints. Para cada ruta de un grupo:
 * antes = imagen previa mas antigua del grupo; despues = imagen previa del siguiente grupo mas
 * nuevo que toque esa ruta (el estado al final de este turno) o, si no hay, el disco actual.
 * `readCurrent(path)` devuelve la imagen actual en disco.
 */
export async function buildChangeSet(groups, readCurrent, { maxGroups = MAX_GROUPS } = {}) {
  const ordered = groups.toSorted((a, b) => (b.number ?? 0) - (a.number ?? 0)).slice(0, maxGroups);
  const firsts = ordered.map(firstByPath);
  // Los grupos recortados por maxGroups tambien cuentan como "mas nuevos" solo si estan dentro; los mas viejos no afectan.
  const out = [];
  for (let i = 0; i < ordered.length; i++) {
    const group = ordered[i];
    const files = [];
    for (const [file, record] of firsts[i]) {
      if (files.length >= MAX_FILES_PER_GROUP) break;
      const before = describeImage(record);
      let newer;
      for (let j = i - 1; j >= 0; j--) if (firsts[j].has(file)) { newer = firsts[j].get(file); break; }
      const after = newer ? describeImage(newer) : await readCurrent(file);
      const status = before.state === 'missing' || after.state === 'missing' ? 'unknown' : statusOf(before, after);
      const restorable = !newer && !record.missing && !record.tooLarge;
      files.push({
        path: file,
        status,
        before,
        after,
        revertible: restorable && status !== 'unchanged' && status !== 'unknown',
        reason: newer ? 'newer' : record.missing ? 'damaged' : record.tooLarge ? 'large' : undefined,
      });
    }
    out.push({ id: group.groupId, number: group.number, createdAt: group.createdAt, files });
  }
  return out;
}

// Acceso a disco (sin seguir enlaces)
async function noLinks(target, fs) {
  const absolute = path.resolve(target);
  const root = path.parse(absolute).root;
  let current = root;
  for (const part of absolute.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    try { if ((await fs.lstat(current)).isSymbolicLink()) throw new DiffReviewError('forbidden', 'Ruta enlazada no permitida.'); }
    catch (error) { if (error.code === 'ENOENT') return; throw error; }
  }
}
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

// Por tramos: un archivo grande no se carga entero en memoria solo para saber si cambió.
async function hashFile(target, fs) {
  const handle = await fs.open(target, 'r');
  try {
    const hash = createHash('sha256');
    const chunk = Buffer.allocUnsafe(64 * 1024);
    for (;;) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (!bytesRead) return hash.digest('hex');
      hash.update(chunk.subarray(0, bytesRead));
    }
  } finally { await handle.close(); }
}

export function createDiskReader(fs = nodeFs.promises) {
  // El sondeo relee a menudo; `revert` usa un lector nuevo, así que nunca decide con esta caché.
  const large = new Map();
  return async function readCurrent(target) {
    try {
      await noLinks(target, fs);
      const stat = await fs.stat(target);
      if (!stat.isFile()) return { state: 'binary', size: 0 };
      // `sha` es la huella de lo que se muestra: sale de los mismos bytes y `revert` la exige.
      if (stat.size > MAX_TEXT_BYTES) {
        const key = `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}:${stat.ino}`;
        let known = large.get(target);
        if (known?.key !== key) large.set(target, known = { key, sha: await hashFile(target, fs) });
        return { state: 'large', size: stat.size, sha: known.sha };
      }
      const bytes = await fs.readFile(target);
      return { ...describeBytes(bytes), sha: sha256(bytes) };
    } catch (error) {
      if (error.code === 'ENOENT') return { state: 'absent' };
      return { state: 'missing' };
    }
  };
}

/**
 * @param {object} options
 * @param {object} [options.store] store de dsh-checkpoints (list(sessionId)); por defecto createCheckpoints({home}).
 * @param {() => object|undefined} [options.getAgents] servicio `agents` del host.
 */
export function createDiffReview({ store, getAgents = () => undefined, fs = nodeFs.promises, home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), logger, loadCheckpoints } = {}) {
  // Un home **relativo** resolvería el almacén de checkpoints contra el cwd del proceso, fuera del home
  // de la app. `createCheckpoints` ya lo rechaza, pero lo hace de forma perezosa (al primer revert) y
  // aquí el error aparecía como «no pude revertir» en vez de como configuración inválida.
  if (!path.isAbsolute(home)) throw new Error('El home de diff-review debe ser absoluto.');
  let checkpoints = store;
  async function getStore() {
    if (checkpoints) return checkpoints;
    const load = loadCheckpoints ?? (() => import('../../dsh-checkpoints/lib/index.js'));
    const module = await load();
    checkpoints = module.createCheckpoints({ home, logger });
    return checkpoints;
  }
  const readCurrent = createDiskReader(fs);
  /** true si `target` cae dentro del cwd de la sesión. Sin sesión conocida, no hay raíz: se niega. */
  function insideWorkspace(sessionId, target) {
    let cwd;
    try { cwd = getAgents()?.get?.(sessionId)?.session?.header?.cwd; } catch { cwd = undefined; }
    if (typeof cwd !== 'string' || !cwd) return false;
    const root = path.resolve(cwd);
    const normalized = path.resolve(target);
    const cmpRoot = process.platform === 'win32' ? root.toLowerCase() : root;
    const cmpTarget = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
    if (cmpTarget === cmpRoot) return true;
    const prefix = cmpRoot.endsWith(path.sep) ? cmpRoot : cmpRoot + path.sep;
    return cmpTarget.startsWith(prefix);
  }
  /** true/false, o undefined si el servicio `agents` no esta disponible. */
  function isBusy(sessionId) {
    const agents = getAgents();
    if (!agents || typeof agents.get !== 'function') return undefined;
    const agent = agents.get(sessionId);
    if (!agent) return false;
    return agent.status !== undefined && agent.status !== 'idle';
  }
  function sessionIdOf(payload) {
    if (!isObject(payload) || !identifier(payload.sessionId)) throw invalid('Falta "sessionId".', ['sessionId']);
    return payload.sessionId;
  }
  async function list(payload) {
    const sessionId = sessionIdOf(payload);
    const allGroups = await (await getStore()).list(sessionId);
    // El índice/registro está en disco y no se autentica: listar no debe convertirse en una lectura
    // arbitraria de archivos fuera del workspace. Se excluyen esas rutas antes de leer el estado actual.
    const groups = allGroups
      .map(group => ({ ...group, records: group.records.filter(record => insideWorkspace(sessionId, record.path)) }))
      .filter(group => group.records.length > 0);
    const safeRead = file => insideWorkspace(sessionId, file) ? readCurrent(file) : Promise.resolve({ state: 'missing' });
    return { ok: true, value: { sessionId, busy: isBusy(sessionId) === true, groups: await buildChangeSet(groups, safeRead) } };
  }
  async function revert(payload) {
    const sessionId = sessionIdOf(payload);
    if (typeof payload.groupId !== 'string' || !payload.groupId || payload.groupId.length > 256) throw invalid('Falta "groupId".', ['groupId']);
    if (typeof payload.path !== 'string' || !path.isAbsolute(payload.path) || payload.path.includes('\0')) throw invalid('Falta "path".', ['path']);
    const busy = isBusy(sessionId);
    if (busy === undefined) throw new DiffReviewError('unavailable', MESSAGES.noAgents);
    if (busy) throw new DiffReviewError('busy', MESSAGES.busy);
    const target = path.normalize(payload.path);
    // `revert` escribe en disco: sólo dentro del workspace de la sesión. El registro de checkpoints
    // está en disco y se valida contra un sha que él mismo guarda, así que sin este tope un índice
    // fabricado redirigía el revert a cualquier archivo del sistema (reproducido en tests).
    if (!insideWorkspace(sessionId, target)) throw new DiffReviewError('outside', MESSAGES.outside);
    const groups = (await (await getStore()).list(sessionId)).sort((a, b) => (b.number ?? 0) - (a.number ?? 0));
    const index = groups.findIndex(g => g.groupId === payload.groupId);
    const group = groups[index];
    const record = group && firstByPath(group).get(target);
    if (!record) throw new DiffReviewError('not-found', MESSAGES.unknown);
    for (let j = index - 1; j >= 0; j--) if (groups[j].records.some(r => r.path === target)) throw new DiffReviewError('conflict', MESSAGES.newer);
    if (record.missing || record.tooLarge) throw new DiffReviewError('unrestorable', MESSAGES.unrestorable);
    if (isBusy(sessionId)) throw new DiffReviewError('busy', MESSAGES.busy);
    // Sin huella no se sabe qué vio la persona (cliente viejo): se niega en vez de pisar a ciegas.
    if (typeof payload.expected !== 'string') throw new DiffReviewError('conflict', MESSAGES.unseen);
    const assertShown = async () => {
      const current = await createDiskReader(fs)(target);
      if ((current.state === 'absent' ? 'absent' : current.sha) !== payload.expected) throw new DiffReviewError('conflict', MESSAGES.changed);
    };
    if (record.absent || record.existed === false) {
      await noLinks(target, fs);
      await assertShown();
      // Segunda comprobación pegada a la mutación: entre la validación y aquí el agente pudo arrancar.
      if (isBusy(sessionId)) throw new DiffReviewError('busy', MESSAGES.busy);
      try { await fs.unlink(target); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      return { ok: true, value: { path: target, action: 'deleted' } };
    }
    // El contenido se escribe en un temporal y recién ahí se confirma que el agente sigue libre: si
    // arrancó mientras tanto, se borra el temporal y no se pisa su trabajo.
    const temp = path.join(path.dirname(target), `.${path.basename(target)}.${randomUUID()}.tmp`);
    await noLinks(target, fs);
    // Antes de crear carpetas, para que un rechazo no deje nada.
    await assertShown();
    await fs.mkdir(path.dirname(target), { recursive: true });
    await noLinks(target, fs);
    try {
      await fs.writeFile(temp, Buffer.from(record.contentBase64, 'base64'), { flag: 'wx', mode: 0o600 });
      if (isBusy(sessionId)) throw new DiffReviewError('busy', MESSAGES.busy);
      await noLinks(target, fs);
      // Pegada al rename: es la ventana más corta posible para un cambio ajeno.
      await assertShown();
      if (isBusy(sessionId)) throw new DiffReviewError('busy', MESSAGES.busy);
      await fs.rename(temp, target);
    } finally {
      try { await fs.unlink(temp); } catch { /* ya no existe */ }
    }
    return { ok: true, value: { path: target, action: 'restored' } };
  }
  async function handle(endpoint, payload) {
    try {
      if (endpoint === 'list') return await list(payload);
      if (endpoint === 'revert') return await revert(payload);
      throw invalid('Endpoint desconocido.');
    } catch (error) {
      if (!(error instanceof DiffReviewError)) { try { logger?.warn?.('diff-review: %s', error?.message); } catch { /* ignorar */ } }
      return errorResult(error);
    }
  }
  return { list, revert, handle };
}

// Transporte RPC: módulo compartido por los paneles (`../../dsh-rpc-shared/transport.js`).
import {
  MAX_BODY_BYTES as SHARED_MAX_BODY_BYTES,
  createRouteFetch as createSharedRouteFetch,
  parseEnvelope as parseSharedEnvelope,
  readJsonBody as readSharedJsonBody,
  registerRoutes as registerSharedRoutes,
  validateRequestEnvelope as validateSharedRequestEnvelope,
} from '../../dsh-rpc-shared/transport.js';

export const MAX_BODY_BYTES = SHARED_MAX_BODY_BYTES;
export const parseEnvelope = parseSharedEnvelope;
export const validateRequestEnvelope = validateSharedRequestEnvelope;
export const readJsonBody = readSharedJsonBody;

/** `createRouteFetch(endpoint, handle, { logger })`: mismo contrato, una sola implementación. */
export function createRouteFetch(endpoint, handle, options = {}) {
  return createSharedRouteFetch(endpoint, handle, {
    ...options,
    methodPrefix: RPC_METHOD_PREFIX,
    internalError: () => errorResult(new Error('internal')),
    name: 'diff-review',
  });
}

/** `registerRoutes(connection, handle, options)`: registra todos los endpoints del paquete. */
export function registerRoutes(connection, handle, options = {}) {
  return registerSharedRoutes(connection, {
    ...options,
    endpoints: ENDPOINTS,
    routePrefix: ROUTE_PREFIX,
    methodPrefix: RPC_METHOD_PREFIX,
    handle,
    name: 'diff-review',
    internalError: () => errorResult(new Error('internal')),
  });
}


export function apply(ctx, _config, overrides = {}) {
  const service = createDiffReview({
    getAgents: () => { try { return ctx.get?.('agents'); } catch { return undefined; } },
    logger: ctx.logger,
    ...overrides,
  });
  ctx.inject(['connection'], connectionContext => connectionContext.effect(
    () => registerRoutes(connectionContext.connection, service.handle, { logger: ctx.logger }),
    'dsh-diff-review: list and revert RPC',
  ));
  return service;
}
