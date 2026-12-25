import { DeleteFilterError, DELETE_STATUS_TOKENS } from './lifecycle.js';

/**
 * Ruta Fetch exacta del borrado de subagentes (`ClientConnection`).
 *
 * Contrato del host (`@deepseek-ai/dsh-client-connection`): `connection.fetch.register({ path,
 * methods, requestBody, fetch })`, con `methods` como LISTA (el registro guarda un `Set` y valida
 * `route.methods.length`) y `fetch(request) -> Promise<Response>`. La forma vieja
 * `{ method, path, handle }` rompía el montaje con `Cannot read properties of undefined (reading
 * 'length')` (`assertFetchRoute`) y abortaba el apply completo de la fila.
 *
 * El registro es POR PROCESO (una sola `fetchRoutes` por servicio) y rechaza la ruta repetida, pero
 * este plugin se aplica una vez por agente; además el efecto del registro lo posee el contexto que
 * lo pide (cordis liga `this.ctx` del servicio al contexto lector: `createShadowMethod`,
 * cordis/lib/index.js:117-122). Por eso:
 * - se registra desde la RAÍZ del despliegue (`ctx.root`), no desde el agente: cerrar el agente que
 *   registró no puede borrarle la ruta a los demás;
 * - el lease se indexa por una identidad ESTABLE DEL REGISTRO — el `Map` real `connection.fetchRoutes`
 *   (el mismo objeto en todos los proxies del servicio); si no expone uno, cae a `ctx.root`. Nunca un
 *   singleton por módulo: dos despliegues en el mismo proceso tienen registros distintos y no pueden
 *   compartir despachadores ni borrarse datos;
 * - antes de reutilizar el lease se comprueba que la ruta siga registrada; si desapareció (HMR,
 *   recarga del servicio, cierre del fiber dueño) se vuelve a montar.
 */
export const SUBAGENTS_DELETE_PATH = '/api/dsh-subagent-routing/subagents/delete';
/** Progreso de los hijos para las tarjetas del panel (herramienta en curso, tiempo, tokens, línea de tiempo). */
export const SUBAGENTS_PROGRESS_PATH = '/api/dsh-subagent-routing/subagents/progress';
/** Ids por consulta de progreso: el panel pide solo los hijos que muestra. */
export const PROGRESS_MAX_IDS = 64;
/** Registro de ruta → (ruta → lease). La clave es el `fetchRoutes` real (o `ctx.root` como respaldo). */
const deleteRouteLeases = new WeakMap();
/**
 * Espera de la unión a `connection` mientras el servicio se construye o todavía no existe: se reintenta
 * cada `retryMs` hasta `maxWaitMs` y después se avisa en el log. Es un objeto mutable a propósito, para
 * que una prueba pueda acortarlo sin esperar los 10 s reales.
 */
export const ROUTE_JOIN_LIMITS = { retryMs: 25, maxWaitMs: 10_000 };
/** Raíz del despliegue en Cordis 4.2: `ctx.root` ya no existe, se lee por el símbolo de `Context.root`. */
export const ROOT = Symbol.for('cordis.root');
/** @param {any} ctx */
export function rootOf(ctx) {
  // 0.3.x: símbolo real; los fixtures de prueba todavía pueden pasar `{ root }` a mano.
  try { const root = ctx?.[ROOT]; if (root !== undefined) return root; } catch { /* sigue con .root */ }
  try { return ctx?.root; } catch { return undefined; }
}

/** Une los resúmenes de varios `lifecycle` (ids únicos por subagente: la unión es exacta). */
function mergeDeletionSummaries(summaries) {
  const ids = new Set();
  const active = new Set();
  const failed = new Set();
  const completed = new Set();
  const pruned = new Set();
  const stoppedJobs = new Set();
  let normalizedStatuses = [];
  let parentId = null;
  let idSet = null;
  let remainingActive = 0;
  let remainingResults = 0;
  let freedSpillFiles = 0;
  let freedChars = 0;
  let historySummary = null;
  let dryRun = false;
  for (const summary of summaries) {
    if (!summary) continue;
    for (const id of summary.deletedIds ?? []) ids.add(id);
    for (const id of summary.deletedByStatus?.active ?? []) active.add(id);
    for (const id of summary.deletedByStatus?.failed ?? []) failed.add(id);
    for (const id of summary.deletedByStatus?.completed ?? []) completed.add(id);
    for (const id of summary.prunedIds ?? []) pruned.add(id);
    for (const job of summary.stoppedJobs ?? []) stoppedJobs.add(job);
    if (Array.isArray(summary.normalizedStatuses) && summary.normalizedStatuses.length > normalizedStatuses.length) normalizedStatuses = [...summary.normalizedStatuses];
    parentId = parentId ?? summary.parentId ?? null;
    idSet = idSet ?? (Array.isArray(summary.idSet) ? [...summary.idSet] : null);
    remainingActive += Number(summary.remainingActive) || 0;
    remainingResults += Number(summary.remainingResults) || 0;
    freedSpillFiles += Number(summary.freedSpillFiles) || 0;
    freedChars += Number(summary.freedChars) || 0;
    if (summary.dry_run === true) dryRun = true;
    if (summary.historySummary && typeof summary.historySummary === 'object') {
      historySummary = historySummary ?? { active: 0, completed: 0, failed: 0, verifiedCompleted: 0, unverifiedCompleted: 0, spillFiles: 0, estimatedOutputChars: 0 };
      for (const key of Object.keys(historySummary)) historySummary[key] += Number(summary.historySummary[key]) || 0;
    }
  }
  return {
    ...(dryRun ? { dry_run: true } : {}),
    deletedCount: ids.size,
    deletedIds: [...ids],
    deletedByStatus: { active: [...active], failed: [...failed], completed: [...completed] },
    prunedIds: [...pruned],
    stoppedJobs: [...stoppedJobs],
    normalizedStatuses,
    parentId,
    idSet,
    remainingActive,
    remainingResults,
    freedSpillFiles,
    freedChars,
    ...(historySummary ? { historySummary } : {}),
  };
}

const isPlainObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);

function readIdList(value, label) {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new DeleteFilterError(`${label} debe ser una lista de ids`);
  // Una lista PRESENTE y vacía no puede leerse como "sin filtro de ids": con `status` válido eso
  // borraría todos los del estado. Se rechaza.
  if (value.length === 0) throw new DeleteFilterError(`${label} está presente pero vacío; para «todos» hay que ser explícito con status ` + '"all"');
  return value.map(item => {
    if (typeof item !== 'string' || !item.trim()) throw new DeleteFilterError(`${label} sólo admite ids de texto no vacíos`);
    return item.trim();
  });
}

function readStatusFilter(value) {
  if (value === undefined) return undefined;
  const tokens = Array.isArray(value) ? value : [value];
  if (tokens.length === 0) throw new DeleteFilterError('status no puede ser una lista vacía');
  for (const token of tokens) {
    if (typeof token !== 'string' || !token.trim()) throw new DeleteFilterError('status sólo admite textos no vacíos');
    if (!DELETE_STATUS_TOKENS.has(token.trim().toLowerCase())) throw new DeleteFilterError(`status desconocido: ${JSON.stringify(token)}`);
  }
  return tokens.length === 1 ? tokens[0] : tokens;
}

function readOptionalId(value, label) {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || !value.trim()) throw new DeleteFilterError(`${label} debe ser un id de texto no vacío`);
  return value.trim();
}

const sameIdSet = (left, right) => {
  const a = new Set(left);
  const b = new Set(right);
  return a.size === b.size && [...a].every((id) => b.has(id));
};

/**
 * Valida TODOS los alias presentes (no se elige uno en silencio): si dos alias válidos contradicen,
 * se rechaza. Un alias válido nunca puede ocultar otro malformado, porque se validan los dos.
 */
function readAliasPair(payload, firstName, secondName, { list = false } = {}) {
  const read = (name) => (list ? readIdList(payload[name], name) : readOptionalId(payload[name], name));
  const first = read(firstName);
  const second = read(secondName);
  const contradictory = list ? !sameIdSet(first, second) : first !== second;
  if (first !== undefined && second !== undefined && contradictory) {
    throw new DeleteFilterError(`${firstName} y ${secondName} contradicen; no se elige uno de los dos`);
  }
  return first ?? second;
}

/**
 * Valida y normaliza el payload del endpoint (forma `client-request` o plana).
 * Falla cerrado: sin un filtro EXPLÍCITO válido —`status` del conjunto, o `ids`/`id` no vacíos— no hay
 * despacho, así que un cuerpo `{}` o desconocido no puede provocar un borrado ni una llamada vacía.
 * Una lista de ids presente y vacía se rechaza (nunca se interpreta como «todos»).
 */
export function readDeleteFilter(payload) {
  if (!isPlainObject(payload)) throw new DeleteFilterError('el cuerpo debe ser un objeto JSON (client-request o payload plano)');
  const status = readStatusFilter(payload.status);
  const ids = readAliasPair(payload, 'ids', 'agent_ids', { list: true });
  const id = readAliasPair(payload, 'id', 'agent_id');
  const parentId = readAliasPair(payload, 'parentId', 'sessionId');
  const dry_run = readOptionalBoolean(payload.dry_run, 'dry_run');
  const only_verified = readOptionalBoolean(payload.only_verified, 'only_verified');
  if (status === undefined && ids === undefined && id === undefined && dry_run !== true) {
    throw new DeleteFilterError('hace falta un filtro explícito: status (active|failed|completed|all) o ids/id no vacíos');
  }
  return { status, ids, id, parentId, ...(dry_run !== undefined ? { dry_run } : {}), ...(only_verified !== undefined ? { only_verified } : {}) };
}

function readOptionalBoolean(value, label) {
  if (value === undefined) return undefined;
  if (typeof value !== 'boolean') throw new DeleteFilterError(`${label} debe ser true o false`);
  return value;
}

/** Responde el endpoint con la forma exacta de antes: 200 `{ok:true,value}` / 400 `{ok:false,error}`. */
export async function handleSubagentsDeleteRequest(request, dispatchers) {
  // El rpcId del cliente se devuelve también en el error: antes la respuesta 400 decía siempre
  // `subagents-delete` y un cliente que correlaciona por rpcId no reconocía el rechazo.
  let rpcId = 'subagents-delete';
  try {
    const body = await request.json();
    if (typeof body?.rpcId === 'string' && body.rpcId) rpcId = body.rpcId;
    // `client-request` conserva su payload; la forma plana es el cuerpo. Validación ANTES de despachar.
    const payload = isPlainObject(body) && body.type === 'client-request' ? body.payload : body;
    const filter = readDeleteFilter(payload);
    const value = mergeDeletionSummaries([...dispatchers].map((dispatch) => dispatch(filter)));
    return Response.json({ type: 'server-response', rpcId, result: { ok: true, value } });
  } catch (err) {
    const message = err instanceof DeleteFilterError
      ? `filtro inválido: ${err.message}`
      : err instanceof Error ? err.message : String(err);
    return Response.json({
      type: 'server-response',
      rpcId,
      result: { ok: false, error: { code: 'DELETE_SUBAGENTS_FAILED', message } },
    }, { status: 400 });
  }
}

/**
 * Progreso de los hijos pedidos (`{ids: string[]}`), unido entre las copias del plugin: gana la vista
 * de la copia que todavía lo tiene activo; si ninguna, la del resultado más reciente.
 */
export async function handleSubagentsProgressRequest(request, dispatchers) {
  let rpcId = 'subagents-progress';
  try {
    const body = await request.json();
    if (typeof body?.rpcId === 'string' && body.rpcId) rpcId = body.rpcId;
    const payload = isPlainObject(body) && body.type === 'client-request' ? body.payload : body;
    const ids = readIdList(isPlainObject(payload) ? payload.ids : undefined, 'ids');
    if (ids === undefined) throw new DeleteFilterError('ids es obligatorio');
    if (ids.length > PROGRESS_MAX_IDS) throw new DeleteFilterError(`como mucho ${PROGRESS_MAX_IDS} ids por consulta`);
    /** @type {Map<string, any>} */
    const byId = new Map();
    const prunedSet = new Set();
    for (const dispatch of dispatchers) {
      const withResult = isPlainObject(payload) && payload.withResult === true;
      for (const view of dispatch([...new Set(ids)], { withResult }) ?? []) {
        if (!view?.id) continue;
        const previous = byId.get(view.id);
        if (!previous || (view.running && !previous.running) || (!previous.running && view.toolCount > previous.toolCount)) byId.set(view.id, view);
      }
      // `prunedIds`: subsesiones hijas podadas (completed/failed borrados) de cada lifecycle.
      // Se lee por propiedad opcional para no romper despachadores simples de pruebas.
      try {
        const extra = typeof dispatch?.getPrunedIds === 'function' ? dispatch.getPrunedIds() : undefined;
        if (Array.isArray(extra)) for (const id of extra) if (typeof id === 'string' && id) prunedSet.add(id);
      } catch { /* el progreso sigue sin la lista podada */ }
    }
    return Response.json({ type: 'server-response', rpcId, result: { ok: true, value: { children: [...byId.values()], prunedIds: [...prunedSet], at: Date.now() } } });
  } catch (err) {
    const message = err instanceof DeleteFilterError ? `consulta inválida: ${err.message}` : err instanceof Error ? err.message : String(err);
    return Response.json({ type: 'server-response', rpcId, result: { ok: false, error: { code: 'SUBAGENTS_PROGRESS_FAILED', message } } }, { status: 400 });
  }
}

/** ¿La ruta sigue montada? `fetchRoutes` es la única señal pública del registro real. */
function deleteRouteRegistered(connection, routePath = SUBAGENTS_DELETE_PATH) {
  try {
    const routes = connection?.fetchRoutes;
    return typeof routes?.has === 'function' ? routes.has(routePath) : true;
  } catch {
    return true; // sin acceso al registro interno no se puede verificar; se confía en el lease
  }
}

/**
 * Clave ESTABLE del lease: el `Map` real del registro (`connection.fetchRoutes`) es el mismo objeto
 * en todos los proxies del servicio; si el contrato no lo expone, se usa la raíz del despliegue.
 * Nunca un singleton por módulo: dos despliegues en el mismo proceso tienen registros distintos.
 */
function deleteRouteLeaseKey(connection, ctx) {
  try {
    const routes = connection?.fetchRoutes;
    if (routes instanceof Map) return routes;
  } catch { /* sigue con el respaldo */ }
  const root = rootOf(ctx);
  if (root) return root;
  return connection;
}

/**
 * Suma este agente a la ruta compartida de SU despliegue (o la monta si hace falta) y devuelve su
 * salida. Los errores del host al registrar NO se tragan: si el contrato no cuadra, el apply falla.
 */
export function joinSubagentsDeleteRoute(ctx, dispatch) {
  return joinSharedRoute(ctx, SUBAGENTS_DELETE_PATH, handleSubagentsDeleteRequest, dispatch);
}

/** Igual que el borrado, para la consulta de progreso: `dispatch(ids) → vistas`. */
export function joinSubagentsProgressRoute(ctx, dispatch) {
  return joinSharedRoute(ctx, SUBAGENTS_PROGRESS_PATH, handleSubagentsProgressRequest, dispatch);
}

/**
 * Espera a que la raíz publique `connection` (evento `internal/service` de Cordis) y entonces se une.
 * Sin raíz con eventos devuelve un disposer vacío, como antes. @param {any} ctx @param {string} routePath
 * @param {(request: Request, dispatchers: Set<Function>) => Promise<Response>} handle @param {Function} dispatch
 */
function joinWhenConnectionAppears(ctx, routePath, handle, dispatch) {
  const root = rootOf(ctx);
  if (typeof root?.on !== 'function') return () => {};
  let joined = null;
  let disposed = false;
  /** @type {any} */
  let off;
  let scheduled = false;
  let waitedMs = 0;
  const warn = (message) => {
    try { ctx.logger?.warn?.(message); } catch { /* sin logger disponible */ }
  };
  const waited = () => (ROUTE_JOIN_LIMITS.maxWaitMs >= 1000 ? `${Math.round(ROUTE_JOIN_LIMITS.maxWaitMs / 1000)} s` : `${ROUTE_JOIN_LIMITS.maxWaitMs} ms`);
  const failed = () => {
    warn(`subagent-routing: la ruta ${routePath} quedó sin registrar (el servicio «connection» no apareció en ${waited()}); «Borrar» y «Detener» responderán 404 hasta reiniciar.`);
  };
  const reschedule = () => {
    if (scheduled || joined || disposed) return;
    waitedMs += ROUTE_JOIN_LIMITS.retryMs;
    if (waitedMs >= ROUTE_JOIN_LIMITS.maxWaitMs) { failed(); return; }
    scheduled = true;
    setTimeout(attempt, ROUTE_JOIN_LIMITS.retryMs).unref?.();
  };
  // Cordis emite `internal/service` mientras el servicio todavía se construye (sus campos, como
  // `fetchRoutes`, aún no existen): unirse en ese mismo tick tiraba «reading 'has'» y rompía el
  // montaje. Se une en el tick siguiente y, si el servicio aún no está listo, reintenta con tope.
  const attempt = () => {
    scheduled = false;
    if (joined || disposed) return;
    let connection;
    try { connection = root.get?.('connection'); } catch { connection = undefined; }
    // Antes se abandonaba acá: sin el evento siguiente la ruta no se registraba nunca y las acciones
    // del panel daban 404 hasta reiniciar.
    if (typeof connection?.fetch?.register !== 'function') { reschedule(); return; }
    try {
      joined = joinSharedRoute(ctx, routePath, handle, dispatch);
    } catch {
      reschedule();
      return;
    }
    try { off?.(); } catch { /* ya retirado */ }
  };
  const tryJoin = (name) => {
    if (name !== 'connection' || joined || disposed) return;
    // Un evento nuevo del servicio es una oportunidad nueva, aunque la espera anterior se agotara.
    waitedMs = 0;
    scheduled = true;
    setImmediate(attempt);
  };
  try { off = root.on('internal/service', tryJoin); } catch { return () => {}; }
  // Intento inmediato: si el servicio ya está publicado (el preset se monta después del host web),
  // no va a emitirse otro `internal/service` y la ruta quedaba sin registrar para siempre.
  tryJoin('connection');
  return () => {
    disposed = true;
    try { off?.(); } catch { /* ya retirado */ }
    if (typeof joined === 'function') joined();
  };
}

/**
 * Ruta POST compartida por todas las copias del plugin de un despliegue (mismo lease para la misma
 * ruta y el mismo registro). @param {any} ctx @param {string} routePath
 * @param {(request: Request, dispatchers: Set<Function>) => Promise<Response>} handle @param {Function} dispatch
 */
function joinSharedRoute(ctx, routePath, handle, dispatch) {
  let connection;
  try { connection = ctx.get?.('connection'); } catch { connection = undefined; }
  // 0.2.x: este plugin se monta en el ámbito del preset de cada agente, donde `connection` (servicio
  // del host web) no siempre es visible. Sin buscarlo en la raíz, la ruta nunca se registraba y
  // «Detener»/«Borrar» del panel de subagentes daban 404.
  if (typeof connection?.fetch?.register !== 'function') {
    try { connection = rootOf(ctx)?.get?.('connection'); } catch { connection = undefined; }
  }
  // El preset se monta ANTES de que el host web publique `connection`: sin esperarla, «Borrar», «Detener» y el
  // progreso dan 404.
  if (typeof connection?.fetch?.register !== 'function') return joinWhenConnectionAppears(ctx, routePath, handle, dispatch);
  // El efecto del registro se posee desde el contexto que lo pide, así que se pide desde la raíz del
  // despliegue: si lo pidiera el primer agente, su `dispose` borraría la ruta de los demás.
  let owner = connection;
  try {
    const root = rootOf(ctx);
    const rootConnection = root?.get?.('connection') ?? root?.connection;
    if (typeof rootConnection?.fetch?.register === 'function') owner = rootConnection;
  } catch { /* sin raíz accesible: se registra con el contexto actual */ }
  const key = deleteRouteLeaseKey(connection, ctx);
  let leasesByPath = deleteRouteLeases.get(key);
  if (leasesByPath === undefined) {
    leasesByPath = new Map();
    deleteRouteLeases.set(key, leasesByPath);
  }
  let lease = leasesByPath.get(routePath);
  if (lease === undefined) {
    // El objeto lease es ESTABLE (los agentes montados lo referencian): una recuperación actualiza
    // `lease.dispose` en el sitio, o el último agente viejo dejaría viva la ruta nueva.
    lease = { dispatchers: new Set(), dispose: null };
    leasesByPath.set(routePath, lease);
  }
  if (lease.dispose === null || !deleteRouteRegistered(connection, routePath)) {
    const stale = lease.dispose;
    lease.dispose = null;
    if (typeof stale === 'function') {
      try { stale(); } catch { /* el fiber dueño ya pudo retirarla */ }
    }
    const dispose = owner.fetch.register({
      path: routePath,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => handle(request, lease.dispatchers),
    });
    lease.dispose = typeof dispose === 'function' ? dispose : null;
  }
  lease.dispatchers.add(dispatch);
  let live = true;
  return () => {
    if (!live) return;
    live = false;
    lease.dispatchers.delete(dispatch);
    if (lease.dispatchers.size > 0) return;
    const dispose = lease.dispose;
    lease.dispose = null;
    if (typeof dispose === 'function') dispose();
  };
}

