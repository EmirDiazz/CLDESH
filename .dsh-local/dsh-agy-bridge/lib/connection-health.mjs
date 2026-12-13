import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_BASE } from './dsh-client.mjs';
import { inspectProjectWatcher } from './watcher-service.mjs';
import { redactSecrets } from './mcp-result.mjs';

const defaultStateDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.state');
const normalize = (value) => path.resolve(value).replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase();
const localHost = (host) => ['127.0.0.1', 'localhost', '[::1]'].includes(host);

/** @typedef {{ status: 'unknown', reason?: string }} UnknownStatus */
/** @typedef {{ status: 'missing' } | { status: 'present', sessionId: string } | UnknownStatus} AffinityRead */
/** @typedef {{ consumerId: string, deliveries: number, acknowledged: number, unacknowledged: number }} ConsumerAggregate */
/** @typedef {{ status: 'missing' } | UnknownStatus | { status: 'available', notices: number, consumerCount: number, consumers: [], consumer: ConsumerAggregate } | { status: 'available', notices: number, consumerCount: number, truncated: boolean, consumers: ConsumerAggregate[] }} DeliverySummary */
/** @typedef {{ client: { listSessions: (options?: { signal?: AbortSignal }) => Promise<unknown> }, cwd: string, base?: string, stateDir?: string, consumerId?: string, signal?: AbortSignal, timeoutMs?: number }} ReadConnectionHealthOptions */

function projectIdentity(cwd, base) {
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new TypeError('cwd debe ser una ruta absoluta.');
  const url = new URL(base);
  if (!['http:', 'https:'].includes(url.protocol) || !localHost(url.hostname) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new TypeError('base debe ser un origen DSH local sin credenciales.');
  }
  const project = normalize(cwd);
  const origin = url.origin;
  const key = createHash('sha256').update(`${origin}\n${project}`).digest('hex');
  return { origin, project, key };
}

/** @param {unknown} error @returns {UnknownStatus} */
function unavailable(error) {
  const reason = error instanceof Error ? error.message : error === undefined ? undefined : String(error);
  // El motivo viene de un error ajeno (transporte, SQLite): nunca debe llevar un token.
  return { status: 'unknown', ...(reason ? { reason: redactSecrets(reason).slice(0, 240) } : {}) };
}

/** @returns {AffinityRead} */
/**
 * Registro de afinidad del proyecto. La clave ya no lleva el origen: un chat fijado bajo otro puerto
 * sigue siendo el mismo chat, y el diagnóstico lo dice con `originChanged` en vez de responder «missing».
 * @returns {{ status: 'present', sessionId: string, originChanged?: boolean, boundOrigin?: string } | { status: 'missing' } | { status: 'unknown', reason?: string }}
 */
function readAffinity(stateDir, origin, project) {
  const read = (file) => {
    try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) { if (error?.code === 'ENOENT') return undefined; throw error; }
  };
  try {
    const keyNow = createHash('sha256').update(project).digest('hex');
    const keyLegacy = createHash('sha256').update(`${origin}\n${project}`).digest('hex');
    const value = read(path.join(stateDir, `${keyNow}.json`)) ?? read(path.join(stateDir, `${keyLegacy}.json`));
    if (value === undefined) return { status: 'missing' };
    if (value?.version !== 1 || value.cwd !== project || typeof value.sessionId !== 'string') return unavailable('El registro de afinidad no se pudo verificar.');
    const originChanged = value.origin !== origin;
    return { status: 'present', sessionId: value.sessionId, ...(originChanged ? { originChanged: true, boundOrigin: value.origin } : {}) };
  } catch (error) { return unavailable(error); }
}

/** @returns {DeliverySummary} */
function readDeliverySummary(stateDir, key, consumerId) {
  const file = path.join(stateDir, `notices-${key}.sqlite`);
  if (!existsSync(file)) return { status: 'missing' };
  let db;
  try {
    db = new DatabaseSync(file, { readOnly: true });
    const notices = db.prepare('SELECT COUNT(*) AS count FROM notices').get().count;
    const consumerCount = Number(db.prepare('SELECT COUNT(DISTINCT consumer) AS count FROM deliveries').get().count);
    /** @param {Record<string, unknown>} row @returns {ConsumerAggregate} */
    const aggregate = (row) => ({ consumerId: typeof row.consumer === 'string' ? row.consumer : '', deliveries: Number(row.deliveries), acknowledged: Number(row.acknowledged ?? 0), unacknowledged: Number(row.unacknowledged ?? 0) });
    if (consumerId) {
      const selected = db.prepare('SELECT consumer, COUNT(*) AS deliveries, SUM(CASE WHEN acknowledged=1 THEN 1 ELSE 0 END) AS acknowledged, SUM(CASE WHEN acknowledged=0 THEN 1 ELSE 0 END) AS unacknowledged FROM deliveries WHERE consumer=? GROUP BY consumer').get(consumerId);
      return { status: 'available', notices: Number(notices), consumerCount, consumers: [], consumer: selected ? aggregate(selected) : { consumerId, deliveries: 0, acknowledged: 0, unacknowledged: 0 } };
    }
    const consumers = db.prepare('SELECT consumer, COUNT(*) AS deliveries, SUM(CASE WHEN acknowledged=1 THEN 1 ELSE 0 END) AS acknowledged, SUM(CASE WHEN acknowledged=0 THEN 1 ELSE 0 END) AS unacknowledged FROM deliveries GROUP BY consumer ORDER BY consumer LIMIT 20').all();
    return { status: 'available', notices: Number(notices), consumerCount, truncated: consumerCount > consumers.length, consumers: consumers.map(aggregate) };
  } catch (error) { return unavailable(error); }
  finally { db?.close(); }
}

/** Read-only diagnostic snapshot. Missing or failed observations remain unknown. */
/** @param {ReadConnectionHealthOptions} options */
export async function readConnectionHealth({ client, cwd, base = DEFAULT_BASE, stateDir = defaultStateDir, consumerId, signal, timeoutMs = 4000 }) {
  if (!client || typeof client.listSessions !== 'function') throw new TypeError('client.listSessions es obligatorio.');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 30_000) throw new TypeError('timeoutMs debe estar entre 1 y 30000.');
  const { origin, project, key } = projectIdentity(cwd, base);
  const controller = new AbortController();
  const abortFromCaller = () => controller.abort(signal.reason);
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener('abort', abortFromCaller, { once: true });
  const timer = setTimeout(() => controller.abort(new Error('Se agotó el tiempo de consulta de sesiones.')), timeoutMs);
  let sessions;
  let sessionsStatus;
  let sessionsReason;
  try {
    if (controller.signal.aborted) throw controller.signal.reason ?? new Error('Consulta cancelada.');
    const abortPromise = new Promise((_, reject) => {
      const rejectAbort = () => reject(controller.signal.reason ?? new Error('Consulta cancelada.'));
      if (controller.signal.aborted) rejectAbort();
      else controller.signal.addEventListener('abort', rejectAbort, { once: true });
    });
    const response = await Promise.race([
      client.listSessions({ signal: controller.signal }),
      abortPromise,
    ]);
    sessions = Array.isArray(response?.items) ? response.items.filter((item) => typeof item?.sessionId === 'string' && typeof item?.cwd === 'string') : [];
    sessionsStatus = sessions.length > 0 ? 'available' : 'unknown';
    if (sessionsStatus === 'unknown') sessionsReason = 'La respuesta no incluyó sesiones válidas.';
  } catch (error) { sessionsStatus = 'unknown'; sessionsReason = redactSecrets(error instanceof Error ? error.message : String(error)).slice(0, 240); sessions = []; }
  finally { clearTimeout(timer); signal?.removeEventListener('abort', abortFromCaller); }
  const projectSessions = sessions.filter((item) => normalize(item.cwd) === project);
  const isChild = (item) => item.origin === 'subagent' || item.header?.origin === 'subagent' || item.delegationDepth > 0 || item.header?.delegationDepth > 0;
  const allRoots = projectSessions.filter((item) => !isChild(item));
  const allChildren = projectSessions.filter(isChild);
  const runningRoots = allRoots.filter((item) => item.running === true);
  const runningChildren = allChildren.filter((item) => item.running === true);
  const affinity = readAffinity(stateDir, origin, project);
  const bound = affinity.status === 'present' ? allRoots.find((item) => item.sessionId === affinity.sessionId) : undefined;
  let watcher;
  try {
    watcher = inspectProjectWatcher({ cwd, base, stateDir });
    // The lifecycle helper intentionally compresses absent lock and dead owner
    // into "stopped"; this diagnostic cannot distinguish those cases safely.
    if (watcher.status === 'stopped') watcher = { status: 'unknown', reason: 'La inspección no distingue entre ausencia de registro y detención.' };
  } catch (error) { watcher = unavailable(error); }
  const deliveries = readDeliverySummary(stateDir, key, consumerId);
  const activeRootIds = new Set(runningRoots.map((item) => item.sessionId));
  const bindingDiffersFromActiveRoot = affinity.status === 'present' && activeRootIds.size > 0 && !activeRootIds.has(affinity.sessionId);
  const boundedRows = (rows, limit, pinnedId) => {
    const selected = rows.slice(0, limit);
    const pinned = pinnedId && rows.find((item) => item.sessionId === pinnedId);
    if (pinned && !selected.some((item) => item.sessionId === pinnedId)) selected.splice(Math.max(0, limit - 1), selected.length >= limit ? 1 : 0, pinned);
    return selected;
  };
  const selectedRoots = boundedRows(runningRoots, 20, undefined);
  if (bound && bound.running !== true && !selectedRoots.some((item) => item.sessionId === bound.sessionId)) selectedRoots.splice(Math.min(selectedRoots.length, 19), selectedRoots.length >= 20 ? 1 : 0, bound);
  const selectedChildren = boundedRows(runningChildren, 20, undefined);
  const guidance = [];
  if (bindingDiffersFromActiveRoot) guidance.push('La afinidad guardada difiere de las sesiones activas del proyecto; revisa el vínculo antes de dirigir nuevos avisos. No se cambia automáticamente.');
  if (deliveries.status === 'available' && 'consumer' in deliveries && consumerId && deliveries.consumer.deliveries === 0) guidance.push('No hay entregas registradas para este consumidor; esto no demuestra que los avisos no se hayan leído ni certifica la ausencia de preguntas.');
  guidance.push('El resumen de entregas solo refleja recibos; no prueba que un aviso se haya leído, que falte una pregunta ni que no haya preguntas pendientes.');
  if (sessionsStatus !== 'available') guidance.push('No se pudieron consultar las sesiones; su estado es desconocido.');
  return {
    project: { cwd: project, origin },
    sessions: { status: sessionsStatus, ...(sessionsReason ? { reason: sessionsReason } : {}), counts: { project: projectSessions.length, roots: allRoots.length, children: allChildren.length, runningRoots: runningRoots.length, runningChildren: runningChildren.length }, truncated: { roots: selectedRoots.length < (runningRoots.length + (bound && bound.running !== true ? 1 : 0)), children: selectedChildren.length < runningChildren.length }, roots: selectedRoots.map((item) => ({ sessionId: item.sessionId, cwd: item.cwd, origin: item.origin ?? item.header?.origin ?? 'unknown', title: item.title, updatedAt: item.updatedAt, running: item.running, status: item.status })), children: selectedChildren.map((item) => ({ sessionId: item.sessionId, parentSessionId: item.parentSessionId ?? item.header?.parentSessionId, cwd: item.cwd, origin: item.origin ?? item.header?.origin ?? 'unknown', running: item.running, status: item.status })) },
    affinity: { status: affinity.status, ...(affinity.status === 'present' ? { sessionId: affinity.sessionId, activeRoot: bound ? (bound.running === true ? true : bound.running === false ? false : undefined) : undefined } : {}), bindingDiffersFromActiveRoot },
    watcher,
    deliveries,
    guidance,
  };
}
