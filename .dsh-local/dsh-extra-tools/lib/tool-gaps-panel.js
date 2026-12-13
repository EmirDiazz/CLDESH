// Panel «Carencias» y comando `/gaps`: la persona ve, marca y borra lo que los agentes registraron sobre
// herramientas que fallaron, denegaron o faltaron. Las rutas RPC usan el mismo envoltorio que el panel de
// trabajos (lib/jobs-panel.js) con su propio prefijo; el comando lee el servicio `commands` como `/jobs`.
import { createRouteFetch, registerRoutes, safePanelErrorText } from './jobs-panel.js';
import { registerCommandSafely } from './command-register.js';
import { KINDS, LABELS, sharedToolGapStore } from './tool-gaps.js';

export const ROUTE_PREFIX = '/api/dsh-extra-tools/gaps/';
export const RPC_METHOD_PREFIX = 'dsh-extra-tools/gaps/';
export const ENDPOINTS = Object.freeze(['overview', 'list', 'resolve', 'remove', 'clear', 'report']);
/** Tope de cuerpo: el panel solo manda texto (un id, una búsqueda, una nota corta). */
export const MAX_BODY_BYTES = 64 * 1024;
export const MAX_LIST = 300;

const GAP_ID = /^gap-[a-z0-9]{1,24}-[a-z0-9]{1,24}$/u;

class PanelError extends Error {}
const fail = (message) => new PanelError(message);

function errorResult(error) {
  if (error instanceof PanelError) return { ok: false, error: { message: error.message } };
  const raw = error instanceof Error ? error.message : String(error ?? '');
  const clean = safePanelErrorText(raw, 300);
  const code = typeof error?.code === 'string' ? safePanelErrorText(error.code, 60) : '';
  return {
    ok: false,
    error: {
      ...(code ? { code } : {}),
      message: clean === '' ? 'No se pudo completar la operación.' : `No se pudo completar la operación: ${clean}`,
    },
  };
}

/** Forma pública de una entrada: nada de objetos raros, texto ya acotado por el almacén. */
export function entryView(entry) {
  const view = {
    id: String(entry.id),
    at: String(entry.at ?? ''),
    kind: String(entry.kind ?? 'failure'),
    severity: String(entry.severity ?? 'medium'),
    summary: String(entry.summary ?? ''),
    count: Number(entry.count) || 1,
    open: !entry.resolvedAt,
  };
  for (const field of ['lastAt', 'tool', 'detail', 'wanted', 'model', 'agentName']) {
    if (typeof entry[field] === 'string' && entry[field] !== '') view[field] = entry[field];
  }
  if (typeof entry.sessionId === 'string' && entry.sessionId !== '') view.sessionId = entry.sessionId;
  if (typeof entry.resolvedAt === 'string' && entry.resolvedAt !== '') {
    view.resolvedAt = entry.resolvedAt;
    view.resolution = typeof entry.resolution === 'string' ? entry.resolution : '';
  }
  return view;
}

/**
 * @param {{ store: any | (() => any), now?: () => number, logger?: any }} deps `store` es el almacén o una
 *   función que lo resuelve en cada llamada (el servicio `toolGaps` puede aparecer después del montaje).
 */
export function createGapsPanel({ store, now = Date.now, logger }) {
  const current = () => (typeof store === 'function' ? store() : store);
  const need = (name) => {
    const resolved = current();
    if (!resolved || typeof resolved[name] !== 'function') throw fail('El registro de carencias no está disponible en esta composición.');
    return resolved;
  };

  async function overview() {
    const totals = await need('stats').stats();
    return { ok: true, value: { now: now(), totals, kinds: KINDS.map((kind) => ({ kind, label: LABELS[kind] ?? kind })) } };
  }

  async function list(payload = {}) {
    const resolved = need('list');
    // La página la decide quien pinta: antes eran 300 fijas aunque el total fuera mayor.
    const limit = Number.isInteger(payload.limit) && payload.limit > 0 ? Math.min(payload.limit, MAX_LIST) : MAX_LIST;
    const offset = Number.isInteger(payload.offset) && payload.offset > 0 ? Math.min(payload.offset, 100_000) : 0;
    const filter = {
      open: payload.open === true,
      resolved: payload.resolved === true,
      query: typeof payload.query === 'string' ? payload.query.slice(0, 120) : '',
      tool: typeof payload.tool === 'string' ? payload.tool.slice(0, 60) : '',
      kind: typeof payload.kind === 'string' && KINDS.includes(payload.kind) ? payload.kind : '',
      // Uno de más: es lo que dice si hay otra página sin traerlas todas.
      limit: limit + offset + 1,
    };
    const [entries, totals] = await Promise.all([resolved.list(filter), resolved.stats()]);
    const page = entries.slice(offset, offset + limit);
    return {
      ok: true,
      value: {
        now: now(), totals, entries: page.map(entryView), total: totals.total,
        shown: page.length, offset, hasMore: entries.length > offset + limit,
      },
    };
  }

  function idOf(payload) {
    const id = payload?.id;
    if (typeof id !== 'string' || !GAP_ID.test(id)) throw fail('Falta el id de la carencia.');
    return id;
  }

  async function resolve(payload) {
    const resolved = need('resolve');
    const id = idOf(payload);
    const note = typeof payload.note === 'string' ? payload.note.slice(0, 400) : undefined;
    const entry = await resolved.resolve(id, note);
    if (entry === undefined) throw fail('Esa carencia ya no está en el registro.');
    return { ok: true, value: { entry: entryView(entry) } };
  }

  async function remove(payload) {
    const resolved = need('remove');
    const removed = await resolved.remove(idOf(payload));
    if (!removed) throw fail('Esa carencia ya no está en el registro.');
    return { ok: true, value: { removed: true } };
  }

  async function clear() {
    const resolved = need('clearResolved');
    const removed = await resolved.clearResolved();
    return { ok: true, value: { removed } };
  }

  async function report(payload = {}) {
    const resolved = need('report');
    const markdown = await resolved.report(payload.open === false ? {} : { open: true });
    return { ok: true, value: { markdown } };
  }

  async function handle(endpoint, payload) {
    try {
      if (endpoint === 'overview') return await overview();
      if (endpoint === 'list') return await list(payload);
      if (endpoint === 'resolve') return await resolve(payload);
      if (endpoint === 'remove') return await remove(payload);
      if (endpoint === 'clear') return await clear();
      if (endpoint === 'report') return await report(payload);
      throw fail('Operación desconocida.');
    } catch (error) {
      if (!(error instanceof PanelError)) { try { logger?.warn?.(`gaps-panel: ${error?.message ?? String(error)}`); } catch { /* nada */ } }
      return errorResult(error);
    }
  }

  return { overview, list, resolve, remove, clear, report, handle };
}

/** Las rutas del panel, con el prefijo y el tope de cuerpo propios. */
export function registerGapRoutes(connection, handle) {
  return registerRoutes(connection, handle, { prefix: ROUTE_PREFIX, endpoints: ENDPOINTS, methodPrefix: RPC_METHOD_PREFIX, maxBodyBytes: MAX_BODY_BYTES });
}

export function createGapRouteFetch(endpoint, handle) {
  return createRouteFetch(endpoint, handle, { methodPrefix: RPC_METHOD_PREFIX, maxBodyBytes: MAX_BODY_BYTES });
}

export const USAGE = 'Uso: /gaps · /gaps todo · /gaps informe · /gaps resolver <n o id> [nota] · /gaps borrar <n o id> · /gaps limpiar';
export const EMPTY_GAPS = 'Todavía no hay carencias registradas. Aparecen solas cuando una herramienta falla o pide un permiso, y cuando el agente llama a report_tool_gap.';
export const MAX_TODO_LINES = 40;
export const SUMMARY_RECENT = 5;

/** «hace 2 min» desde el último registro de la entrada. */
export function formatAge(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `hace ${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `hace ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `hace ${hours} h`;
  return `hace ${Math.floor(hours / 24)} días`;
}

function gapSince(entry, now) {
  const at = Date.parse(entry.lastAt ?? entry.at ?? '');
  return Number.isFinite(at) ? formatAge(now - at) : '';
}

/** Una línea por carencia: número (el de /gaps todo), herramienta, tipo, resumen, chat y antigüedad. */
export function formatGapLine(entry, index, now = Date.now()) {
  const tool = entry.tool ? entry.tool : 'sin herramienta';
  const times = (Number(entry.count) || 1) > 1 ? ` ×${entry.count}` : '';
  const chat = entry.sessionId ? ` · chat ${entry.sessionId.slice(0, 12)}` : '';
  const since = gapSince(entry, now);
  const state = entry.resolvedAt ? ' · resuelta' : '';
  return `${index !== undefined ? `${index}. ` : ''}${tool} · ${LABELS[entry.kind] ?? entry.kind}${times} · ${entry.summary}${chat}${since ? ` · ${since}` : ''}${state}`;
}

/** Resumen de `/gaps`: abiertas, las 5 más recientes y las herramientas más señaladas. */
export async function formatGapSummary(store, now = Date.now()) {
  const totals = await store.stats();
  if (totals.total === 0) return EMPTY_GAPS;
  const open = await store.list({ open: true });
  const head = `${totals.open} ${totals.open === 1 ? 'carencia abierta' : 'carencias abiertas'} · ${totals.total} ${totals.total === 1 ? 'entrada' : 'entradas'} · ${totals.resolved} resueltas`;
  const severity = `Por gravedad: ${totals.bySeverity.high ?? 0} alta, ${totals.bySeverity.medium ?? 0} media, ${totals.bySeverity.low ?? 0} baja`;
  const tools = totals.byTool.filter((item) => item.tool !== '').slice(0, 5);
  const toolsLine = tools.length === 0
    ? 'Ninguna herramienta repetida.'
    : `Herramientas más señaladas: ${tools.map((item) => `${item.tool} (${item.total})`).join(', ')}`;
  const lines = open.slice(0, SUMMARY_RECENT).map((entry, index) => formatGapLine(entry, index + 1, now));
  const rest = open.length > SUMMARY_RECENT ? `\n… ${open.length - SUMMARY_RECENT} más con /gaps todo.` : '';
  const recent = lines.length === 0 ? 'No hay carencias abiertas: todas están resueltas.' : `Últimas abiertas:\n${lines.join('\n')}${rest}`;
  const hint = totals.open > 0
    ? '\nResolver: /gaps resolver 1 · Borrar: /gaps borrar 1 · Limpiar las resueltas: /gaps limpiar'
    : '\nLimpiar las resueltas: /gaps limpiar';
  return `${head}\n${severity}\n${toolsLine}\n\n${recent}${hint}\nInforme completo: /gaps informe`;
}

/** Lista numerada (los números son los de `/gaps resolver` y `/gaps borrar`). */
export function formatGapList(entries, now = Date.now()) {
  if (entries.length === 0) return 'No hay carencias abiertas: todas están resueltas o todavía no hay ninguna. Aparecen solas cuando una herramienta falla o pide un permiso, y cuando el agente llama a report_tool_gap.';
  const shown = entries.slice(0, MAX_TODO_LINES);
  const lines = shown.map((entry, index) => formatGapLine(entry, index + 1, now));
  const extra = entries.length > shown.length ? `\n… ${entries.length - shown.length} más; el panel «Carencias» las muestra todas.` : '';
  return `${entries.length} ${entries.length === 1 ? 'carencia abierta' : 'carencias abiertas'}\n${lines.join('\n')}${extra}`;
}

/** Número de la lista, id completo o un trozo único del id. */
export function findGap(entries, query) {
  const text = String(query ?? '').trim();
  if (text === '') throw new Error(USAGE);
  if (/^\d+$/u.test(text)) {
    const index = Number(text);
    if (index >= 1 && index <= entries.length) return entries[index - 1];
    throw new Error(`No hay una carencia ${index} en la lista. Mira las abiertas con /gaps todo.`);
  }
  const exact = entries.find((entry) => entry.id === text);
  if (exact) return exact;
  const matches = entries.filter((entry) => entry.id.startsWith(text) || entry.id.endsWith(text));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new Error(`«${text}» coincide con ${matches.length} carencias: usa el número de /gaps todo o más caracteres del id.`);
  throw new Error(`No hay una carencia con id «${text}».`);
}

/**
 * @param {() => any} getStore almacén de carencias (o undefined si no está montado).
 * @param {() => number} [now]
 */
export function createGapsCommand(getStore, now = Date.now) {
  return async function handler({ rawInput = '' } = {}) {
    try {
      const store = getStore();
      if (!store || typeof store.list !== 'function') throw new Error('Esta composición no tiene el registro de carencias.');
      const [verb = '', ...rest] = String(rawInput).trim().split(/\s+/u).filter(Boolean);
      const word = verb.toLowerCase();
      if (word === '') return { kind: 'success', text: await formatGapSummary(store, now()) };
      if (word === 'todo' || word === 'todos' || word === 'lista') {
        return { kind: 'success', text: formatGapList(await store.list({ open: true }), now()) };
      }
      if (word === 'informe' || word === 'reporte') {
        const markdown = await store.report({ open: true });
        return { kind: 'success', text: `${markdown}\nPara llevarlo al portapapeles, abre el panel «Carencias» y usa «Copiar informe».` };
      }
      if (word === 'resolver') {
        const [target, ...note] = rest;
        const open = await store.list({ open: true });
        const entry = findGap(open, target);
        const resolved = await store.resolve(entry.id, note.join(' '));
        if (resolved === undefined) throw new Error('Esa carencia ya no está en el registro.');
        return { kind: 'success', text: `Resuelta: ${formatGapLine(resolved, undefined, now())}` };
      }
      if (word === 'borrar' || word === 'eliminar') {
        const open = await store.list({ open: true });
        const entry = /^\d+$/u.test(String(rest[0] ?? ''))
          ? findGap(open, rest[0])
          : findGap([...open, ...(await store.list({ resolved: true }))], rest[0]);
        if (!(await store.remove(entry.id))) throw new Error('Esa carencia ya no está en el registro.');
        return { kind: 'success', text: `Borrada: ${entry.summary}` };
      }
      if (word === 'limpiar') {
        const removed = await store.clearResolved();
        return { kind: 'success', text: removed === 0 ? 'No había carencias resueltas para borrar.' : `${removed} ${removed === 1 ? 'carencia resuelta borrada' : 'carencias resueltas borradas'}.` };
      }
      throw new Error(USAGE);
    } catch (error) {
      return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
    }
  };
}

export const name = 'extra-tools-gaps';
export const inject = ['commands'];

/** @param {any} ctx contexto de Cordis con los servicios `commands` y, si están, `toolGaps` y `connection`. */
export function apply(ctx) {
  // Mismo almacén que la captura y report_tool_gap: si otra fila publica `toolGaps`, se usa ese.
  const getStore = () => {
    try {
      const shared = ctx.get?.('toolGaps');
      if (shared && typeof shared.list === 'function') return shared;
    } catch { /* sin servicio */ }
    return sharedToolGapStore({ logger: ctx.logger });
  };
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (connectionCtx) => {
      if (typeof connectionCtx.connection?.fetch?.register !== 'function') return;
      const panel = createGapsPanel({ store: getStore, logger: ctx.logger });
      connectionCtx.effect(() => registerGapRoutes(connectionCtx.connection, panel.handle), 'extra-tools-gaps: panel RPC');
    });
  }
  ctx.effect(() => registerCommandSafely(ctx, {
    name: 'gaps',
    description: 'Ver, marcar como resueltas o borrar las carencias de herramientas que registraron los agentes',
    input: { hint: '[todo|informe|resolver <n o id> [nota]|borrar <n o id>|limpiar]' },
    handler: createGapsCommand(getStore, Date.now),
  }));
}
