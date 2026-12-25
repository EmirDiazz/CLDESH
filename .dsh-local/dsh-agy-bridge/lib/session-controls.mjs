import { readHistoryCursor } from './history-cursor.mjs';
import { readSubagentCatalog } from './subagent-catalog.mjs';
const DEFAULT_CANCEL_TIMEOUT_MS = 5_000;
const DEFAULT_CANCEL_POLL_MS = 100;

/** @typedef {{ kind: 'session', sessionId: string }} SessionAddress */
/** @typedef {{ kind: 'subagent', sessionId: string, parentSessionId: string, childSessionId: string, mode: string }} SubagentAddress */
/** @typedef {{ provider?: string, model?: string }} ExpectedModel */
/** @typedef {{ client: ReturnType<import('./dsh-client.mjs').createDshClient>, sessionId: string, expectedProvider: string, expectedModel: string }} InspectModelOptions */
/** @typedef {{ client: ReturnType<import('./dsh-client.mjs').createDshClient>, sessionId: string, requestId: string, mode?: 'queue' | 'steer', content: object[], address?: SessionAddress | SubagentAddress }} AddressedMessageOptions */

export class SessionControlError extends Error {
  constructor(message, code = 'SESSION_CONTROL_ERROR') {
    super(message);
    this.name = 'SessionControlError';
    this.code = code;
  }
}

const nonEmpty = (value) => typeof value === 'string' && value.trim() ? value.trim() : undefined;
const sessionIdOf = (item) => nonEmpty(item?.sessionId ?? item?.id);

function flattenCatalog(value, inheritedProvider, found = []) {
  if (Array.isArray(value)) {
    for (const item of value) flattenCatalog(item, inheritedProvider, found);
    return found;
  }
  if (!value || typeof value !== 'object') return found;
  const provider = nonEmpty(value.providerId ?? value.providerID ?? value.provider ?? inheritedProvider);
  const modelId = nonEmpty(value.modelId ?? value.modelID ?? value.id);
  const label = nonEmpty(value.name ?? value.label ?? value.displayName);
  const reasoningEfforts = Array.isArray(value.reasoning?.efforts)
    ? value.reasoning.efforts.map((effort) => nonEmpty(effort?.id)).filter(Boolean)
    : Array.isArray(value.reasoningEfforts) ? value.reasoningEfforts : undefined;
  if (provider && modelId && label) {
    found.push({ provider, model: modelId, name: label, reasoningEfforts });
  }
  for (const [key, child] of Object.entries(value)) {
    const childProvider = /provider|group|models/iu.test(key) ? nonEmpty(value.id ?? value.providerId) ?? provider : provider;
    flattenCatalog(child, childProvider, found);
  }
  return found;
}

/**
 * Resolve a human-readable hint or exact id against the live catalog, select it,
 * then require session/selectModel's native { selected } result to confirm
 * provider, model and reasoning.
 * This must run before prompt submission. No provider/model fallback is made.
 */
export async function selectAndVerifyModel({ client, sessionId, modelQuery, reasoningEffort, provider, route = 'explicit' }) {
  if (!client || typeof client.modelCatalog !== 'function' || typeof client.selectModel !== 'function') {
    throw new SessionControlError('El cliente no expone catálogo y selección de modelos.', 'MODEL_API_UNAVAILABLE');
  }
  if (!nonEmpty(sessionId)) throw new SessionControlError('Falta sessionId.', 'SESSION_ID_REQUIRED');
  if (route === 'auto') throw new SessionControlError('El enrutado automático no permite verificar un proveedor y modelo exactos; indica una selección explícita.', 'AUTO_ROUTE_FORBIDDEN');
  const query = nonEmpty(modelQuery);
  const effort = nonEmpty(reasoningEffort);
  if (!query || !effort) throw new SessionControlError('Indica el modelo y el nivel de razonamiento exactos.', 'MODEL_SELECTION_REQUIRED');

  const catalog = await client.modelCatalog();
  const candidates = flattenCatalog(catalog).filter((entry) => entry.model === query || entry.name === query);
  const matching = provider ? candidates.filter((entry) => entry.provider === provider) : candidates;
  if (matching.length !== 1) {
    throw new SessionControlError(matching.length ? 'La selección coincide con más de un modelo; especifica el proveedor exacto.' : `El catálogo actual no contiene una coincidencia exacta para «${query}».`, matching.length ? 'MODEL_AMBIGUOUS' : 'MODEL_NOT_IN_CATALOG');
  }
  const selected = matching[0];
  if (!Array.isArray(selected.reasoningEfforts) || !selected.reasoningEfforts.includes(effort)) {
    throw new SessionControlError('El catálogo no confirma ese nivel de razonamiento para el modelo seleccionado.', 'REASONING_NOT_SUPPORTED');
  }
  const expected = { provider: selected.provider, model: selected.model, reasoningEffort: effort };
  const response = await client.selectModel(sessionId, expected.provider, expected.model, expected.reasoningEffort);
  const actual = response?.selected;
  if (!actual || actual.provider !== expected.provider || actual.model !== expected.model || actual.reasoningEffort !== expected.reasoningEffort) {
    throw new SessionControlError('La respuesta nativa session/selectModel no confirma proveedor, modelo y razonamiento exactos.', 'MODEL_SELECTION_UNVERIFIED');
  }
  return { ...expected, verified: true };
}

function eventModel(event) {
  if (event?.type !== 'assistant/message') return undefined;
  // Native AssistantMessage.source extends AssistantProvenance and carries
  // provider/model. Other similarly named fields are not native evidence.
  const source = event.data?.message?.source;
  const provider = nonEmpty(source?.provider);
  const modelId = nonEmpty(source?.model);
  if (!provider && !modelId) return undefined;
  return { provider, model: modelId };
}

/** Synchronous per-session adapter for createNotificationMonitor.inspectModels. */
/** @param {object[]} events @param {string} sessionId @param {ExpectedModel} [expected] */
export function modelDriftNotices(events, sessionId, { provider, model } = {}) {
  const expected = { provider: nonEmpty(provider), model: nonEmpty(model) };
  if (!expected.provider || !expected.model) return [];
  return (events ?? []).flatMap((event) => {
    if (event?.type !== 'assistant/message') return [];
    const actual = eventModel(event);
    return actual?.provider && actual?.model && (actual.provider !== expected.provider || actual.model !== expected.model)
      ? [{ id: `${sessionId}:${event.seq}:model-drift`, kind: 'model-drift', sessionId, eventSeq: event.seq, expected, actual }]
      : [];
  });
}

/** @param {ReturnType<import('./dsh-client.mjs').createDshClient>} client @param {string} parentSessionId @param {string} childSessionId @param {string} mode */
async function readSubagentEvents(client, parentSessionId, childSessionId, mode) {
  const address = { kind: 'subagent', parentSessionId, childSessionId, mode };
  const call = (throughSeq, beforeSeq, maxMessages) => client.call('session/page', { request: {
    address, throughSeq, maxMessages, ...(beforeSeq === undefined ? {} : { beforeSeq }),
  } });
  const throughSeq = await readHistoryCursor((method, args) => client.call(method, args), address, {
    unavailable: () => new SessionControlError('DSH no informó un cursor verificable para la subsesión.', 'SUBAGENT_CURSOR_UNAVAILABLE'),
  });
  const found = new Map();
  let beforeSeq;
  for (;;) {
    const page = await call(throughSeq, beforeSeq, 200);
    const events = (page.records ?? []).filter((record) => record?.type === 'event').map((record) => record.event);
    for (const event of events) found.set(event.seq, event);
    if (!page.hasMore) break;
    const oldest = Math.min(...events.map((event) => event.seq));
    if (!Number.isSafeInteger(oldest) || oldest < 0 || (beforeSeq !== undefined && oldest >= beforeSeq)) {
      throw new SessionControlError('La paginación del historial de la subsesión no avanzó.', 'SUBAGENT_HISTORY_STALLED');
    }
    beforeSeq = oldest;
  }
  return [...found.values()].sort((a, b) => a.seq - b.seq);
}

/**
 * Compare recorded assistant event metadata with the required model across the
 * root session and its explicitly marked native subagent descendants. An event
 * without provider/model metadata remains unverified; it is never guessed.
 */
/** @param {InspectModelOptions} options */
export async function inspectModelDrift({ client, sessionId, expectedProvider, expectedModel }) {
  if (typeof client?.listSessions !== 'function' || typeof client?.events !== 'function') {
    throw new SessionControlError('El cliente no expone listado de sesiones y eventos.', 'MONITOR_API_UNAVAILABLE');
  }
  const listing = await client.listSessions();
  const items = listing?.items ?? [];
  const root = items.find((item) => sessionIdOf(item) === sessionId);
  if (!root) throw new SessionControlError('No existe la sesión solicitada.', 'SESSION_NOT_FOUND');
  /** @type {Map<string, { item: object, parentSessionId?: string, mode?: string }>} */
  const monitored = new Map([[sessionId, { item: root }]]);
  const unverified = [];
  if (typeof client.call === 'function') {
    const rows = new Map(items.map((item) => [sessionIdOf(item), item]));
    const queue = [sessionId];
    while (queue.length) {
      const parentId = queue.shift();
      let catalog;
      try { catalog = await readSubagentCatalog(client, parentId, rows); }
      catch (error) {
        unverified.push({ sessionId: parentId, reason: `native subagent catalog unavailable: ${error?.message ?? error}` });
        continue;
      }
      for (const entry of catalog?.entries ?? []) {
        if (entry?.kind === 'diagnostic') {
          unverified.push({ sessionId: entry.id, parentSessionId: parentId, reason: `native subagent catalog diagnostic: ${entry.reason}` });
          continue;
        }
        if (entry?.kind !== 'child' || !nonEmpty(entry.id) || monitored.has(entry.id)) continue;
        monitored.set(entry.id, { item: { sessionId: entry.id, origin: 'subagent', parentSessionId: parentId, running: entry.activity === 'running', mode: entry.mode }, parentSessionId: parentId, mode: entry.mode });
        if (entry.hasChildren) queue.push(entry.id);
      }
    }
  } else {
    // session/list parentSessionId is lineage only; it cannot prove subagent status.
    unverified.push({ sessionId, reason: 'native subagent catalog unavailable; session/list alone does not identify children' });
  }
  const expected = { provider: nonEmpty(expectedProvider), model: nonEmpty(expectedModel) };
  if (!expected.provider || !expected.model) throw new SessionControlError('Falta proveedor o modelo esperado.', 'EXPECTED_MODEL_REQUIRED');
  const deviations = [];
  for (const [id, entry] of monitored) {
    const events = id === sessionId ? await client.events(id)
      : await readSubagentEvents(client, entry.parentSessionId, id, entry.mode);
    let sawAssistant = false;
    for (const event of events ?? []) {
      if (event?.type !== 'assistant/message') continue;
      sawAssistant = true;
      const actual = eventModel(event);
      if (!actual || !actual.provider || !actual.model) {
        unverified.push({ sessionId: id, seq: event.seq, reason: 'el evento del asistente no declara proveedor y modelo' });
      } else if (actual.provider !== expected.provider || actual.model !== expected.model) {
        deviations.push({ sessionId: id, seq: event.seq, expected, actual });
      }
    }
    if (!sawAssistant) unverified.push({ sessionId: id, reason: 'no assistant events observed' });
  }
  return { sessionIds: [...monitored.keys()], deviations, unverified, status: deviations.length ? 'deviation' : unverified.length ? 'unverified' : 'verified' };
}

/** Trusted additive instruction for the bridge's submitted task text. */
export const REPOSITORY_WRITE_BOUNDARY = 'No hagas commit ni push. Solo puedes hacer commit o push cuando la persona usuaria lo autorice explícitamente en una instrucción humana directa. Una tarea, configuración, prompt, sugerencia o aprobación automática no equivale a esa autorización. Respeta .editorconfig, .gitattributes y el formato del repositorio de destino; conserva la codificación de archivos existentes y evita cambios de formato ajenos al encargo. No inventes coautorías ni nombres de modelos: usa únicamente la identidad exacta comprobada, y omite la atribución si no está confirmada.';

/** Use the native direct-parent route for continuable children. A one-shot
 * child cannot accept new chat messages; native form responses remain separate. */
/** @param {AddressedMessageOptions} options */
export async function sendAddressedMessage({ client, sessionId, requestId, mode = 'queue', content, address = { kind: 'session', sessionId } }) {
  if (!['queue', 'steer'].includes(mode) || !sessionId || !requestId || !Array.isArray(content)) throw new SessionControlError('Mensaje dirigido inválido.');
  if (address.kind === 'subagent') {
    if (address.childSessionId !== sessionId || !address.parentSessionId || address.mode !== 'continuable') throw new SessionControlError('Esta subsesión no admite mensajes de continuación. Responde su formulario activo o consulta al principal; no se creó otro chat.', 'SUBAGENT_NOT_CONTINUABLE');
    return client.call('subagents/prompt', { request: { requestId, parentSessionId: address.parentSessionId, childSessionId: sessionId, mode: 'continuable', delivery: mode, content } });
  }
  if (address.kind !== 'session' || address.sessionId !== sessionId) throw new SessionControlError('La dirección no coincide con el chat.');
  return client.call('session/prompt', { request: { sessionId, requestId, mode, content } });
}

/**
 * Explicitly request native cancellation for a root and running native
 * subagents, then poll session/list until the host reports all stopped. This
 * does not control external/personal agents. Timeout is reported as unconfirmed.
 */
export async function cancelAndConfirm({ client, sessionId, timeoutMs = DEFAULT_CANCEL_TIMEOUT_MS, pollMs = DEFAULT_CANCEL_POLL_MS, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now = Date.now }) {
  if (typeof client?.cancel !== 'function' || typeof client?.listSessions !== 'function') {
    throw new SessionControlError('El cliente no expone cancelación y listado de sesiones.', 'CANCEL_API_UNAVAILABLE');
  }
  if (!nonEmpty(sessionId)) throw new SessionControlError('Falta sessionId.', 'SESSION_ID_REQUIRED');
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 0 || timeoutMs > 2_147_483_647) throw new SessionControlError('timeoutMs debe ser un entero entre 0 y 2147483647.', 'CANCEL_TIMEOUT_INVALID');
  const deadline = now() + timeoutMs;
  const controller = new AbortController();
  const signal = controller.signal;
  const timeoutError = new SessionControlError('Se agotó el presupuesto total de cancelación; su efecto no quedó confirmado.', 'CANCEL_TIMEOUT');
  const expire = () => { if (!signal.aborted) controller.abort(timeoutError); };
  const timer = setTimeout(expire, timeoutMs);
  const checkBudget = () => {
    if (now() >= deadline) expire();
    signal.throwIfAborted();
  };
  const requestIds = [];
  const cancelUnconfirmed = new Set();
  const inFlight = new Set();
  let stage = 'discovery';
  // Bound the wait even for a non-cooperating adapter, and retain evidence of
  // an unfinished mutation. The real client also gates RPC dispatch on signal.
  const run = async (phase, id, action, mutating = false) => {
    stage = phase;
    checkBudget();
    const operation = { stage: phase, sessionId: id, mutating };
    inFlight.add(operation);
    if (mutating) { requestIds.push(id); cancelUnconfirmed.add(id); }
    const work = Promise.resolve().then(() => { checkBudget(); return action(); });
    work.then(() => { inFlight.delete(operation); if (mutating) cancelUnconfirmed.delete(id); }, () => { inFlight.delete(operation); });
    return new Promise((resolve, reject) => {
      const abort = () => { cleanup(); reject(signal.reason); };
      const cleanup = () => signal.removeEventListener('abort', abort);
      work.then((value) => {
        cleanup();
        try { checkBudget(); resolve(value); } catch (error) { reject(error); }
      }, (error) => { cleanup(); reject(error); });
      if (signal.aborted) abort();
      else signal.addEventListener('abort', abort, { once: true });
    });
  };
  const nativeChildren = new Map();
  const catalogDiagnostics = new Map();
  const recordDiagnostic = (parentSessionId, entry) => {
    if (entry?.kind !== 'diagnostic') return false;
    catalogDiagnostics.set(`${parentSessionId}:${entry.id}`, { parentSessionId, sessionId: entry.id, reason: entry.reason });
    return true;
  };
  const targets = new Set([sessionId]);
  const queue = [sessionId];
  let catalogUnavailable = false;
  let stillRunning = [];
  let unsupportedRunning = [];
  try {
  const initial = (await run('discovery', sessionId, () => client.listSessions({ signal }))).items ?? [];
  const rows = new Map(initial.map((item) => [sessionIdOf(item), item]));
  const root = initial.find((item) => sessionIdOf(item) === sessionId);
  if (!root) throw new SessionControlError('No existe la sesión solicitada.', 'SESSION_NOT_FOUND');
  if (root.running === true) stillRunning.push(sessionId);
  while (queue.length) {
    const parentId = queue.shift();
    if (typeof client.call !== 'function') { catalogUnavailable = true; break; }
    let catalog;
    try { catalog = await run('discovery', parentId, () => readSubagentCatalog(client, parentId, rows, { signal })); }
    catch (error) { if (signal.aborted) throw error; catalogUnavailable = true; continue; }
    for (const entry of catalog?.entries ?? []) {
      if (recordDiagnostic(parentId, entry)) { catalogUnavailable = true; continue; }
      if (entry?.kind !== 'child' || !nonEmpty(entry.id) || targets.has(entry.id)) continue;
      const child = { ...entry, parentSessionId: parentId };
      nativeChildren.set(entry.id, child);
      targets.add(entry.id);
      if (entry.activity === 'running') stillRunning.push(entry.id);
      if (entry.hasChildren) queue.push(entry.id);
    }
  }
  const rootRunning = root.running === true;
  const runningChildren = [...nativeChildren.values()].filter((child) => child.activity === 'running');
  unsupportedRunning = runningChildren.filter((child) => child.mode !== 'continuable');
  const attempts = [rootRunning ? run('cancel', sessionId, () => client.cancel(sessionId, { signal }), true) : Promise.resolve(), ...runningChildren.filter((child) => child.mode === 'continuable').map((child) => {
    if (typeof client.call !== 'function') return Promise.reject(new Error('native interrupt API unavailable'));
    // 0.3: el Remote público autoriza por la sesión destino (`interruptByUser`), no por el padre vivo.
    return run('cancel', child.id, () => client.call('subagents/interruptByUser', { childSessionId: child.id }, { signal }), true);
  })];
  // A root cancellation can settle its child before the explicit child request
  // arrives. Verify the resulting state even if that request reports stale ownership.
  await Promise.allSettled(attempts);
  signal.throwIfAborted();
  for (;;) {
    const latest = (await run('verification', sessionId, () => client.listSessions({ signal }))).items ?? [];
    const rows = new Map(latest.map((item) => [sessionIdOf(item), item]));
    const latestCatalogs = new Map();
    const pendingParents = [...targets];
    const inspectedParents = new Set();
    for (const parentId of pendingParents) {
      if (inspectedParents.has(parentId)) continue;
      inspectedParents.add(parentId);
      try {
        const catalog = await run('verification', parentId, () => readSubagentCatalog(client, parentId, rows, { signal }));
        latestCatalogs.set(parentId, catalog);
        for (const entry of catalog?.entries ?? []) {
          if (recordDiagnostic(parentId, entry)) { catalogUnavailable = true; continue; }
          if (entry?.kind !== 'child' || !nonEmpty(entry.id)) continue;
          targets.add(entry.id);
          if (entry.hasChildren && !inspectedParents.has(entry.id)) pendingParents.push(entry.id);
        }
      } catch (error) { if (signal.aborted) throw error; catalogUnavailable = true; }
    }
    const runningChildIds = [];
    for (const [parentId, catalog] of latestCatalogs) {
      for (const entry of catalog?.entries ?? []) if (entry?.kind === 'child' && (entry.activity === 'running' || entry.activity === 'unknown')) runningChildIds.push(entry.id);
    }
    stillRunning = [...new Set([...(rows.get(sessionId)?.running !== false ? [sessionId] : []), ...runningChildIds])];
    if (!stillRunning.length && !catalogUnavailable) return { status: 'confirmed', sessionIds: [...targets], cancelRequested: requestIds };
    await run('verification', sessionId, () => sleep(Math.min(Math.max(1, pollMs), Math.max(1, deadline - now()))));
  }
  } catch (error) {
    if (!signal.aborted) throw error;
    return { status: 'unconfirmed', timedOut: true, stage, sessionIds: [...targets], cancelRequested: [...requestIds], cancelUnconfirmed: [...cancelUnconfirmed], inFlightOperations: [...inFlight], unverifiedSessions: [...targets], stillRunning: [...new Set(stillRunning)], catalogUnavailable: catalogUnavailable || stage === 'discovery', ...(catalogDiagnostics.size ? { catalogDiagnostics: [...catalogDiagnostics.values()] } : {}), unsupportedRunning: unsupportedRunning.map((child) => child.id) };
  } finally { clearTimeout(timer); }
}
