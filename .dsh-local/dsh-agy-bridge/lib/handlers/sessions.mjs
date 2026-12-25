// Sesiones: listar, leer, escribir y cancelar; y las delegaciones de ESTA conexión (resultado y
// cancelación propia). Ninguna crea un chat ni reenvía una tarea.
import { randomUUID } from 'node:crypto';
import { summarizeEvents, questionAtEnd, turnResult } from '../dsh-client.mjs';
import { REPOSITORY_WRITE_BOUNDARY, cancelAndConfirm, sendAddressedMessage } from '../session-controls.mjs';
import { externalRequestIdV2 } from '../agent-identity.mjs';
import { BridgeError, fail, ok } from '../mcp-result.mjs';
import { clipResult } from '../tools-schema.mjs';
import { parseSlash } from '../slash-commands.mjs';

const formatWhen = (v) => {
  const d = new Date(/^\d+$/.test(String(v)) ? Number(v) : v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleString('es');
};
export const samePath = (a, b) => String(a ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() === String(b ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const isChild = (item) => item?.origin === 'subagent' || item?.header?.origin === 'subagent' || item?.delegationDepth > 0 || item?.header?.delegationDepth > 0;
const updatedMs = (value) => { const n = /^\d+$/u.test(String(value)) ? Number(value) : Date.parse(value); return Number.isFinite(n) ? n : 0; };

/** Registro en memoria de las delegaciones enviadas por esta conexión MCP (las más recientes). */
export function createDelegationRegistry({ max = 200, now = Date.now } = {}) {
  const entries = new Map();
  return {
    remember(requestId, { sessionId, consumerId, cwd }) {
      entries.delete(requestId);
      entries.set(requestId, { requestId, sessionId, consumerId, cwd, at: now() });
      while (entries.size > max) entries.delete(entries.keys().next().value);
    },
    get: (requestId) => entries.get(requestId),
    sessionIds: () => new Set([...entries.values()].map((entry) => entry.sessionId)),
  };
}

/** Estado del turno de `requestId` dentro de un historial ya leído. */
export function delegationState(history, requestId) {
  const start = history.find((e) => e.type === 'user/message' && e.data?.source?.rpcId === requestId);
  if (!start) return { status: 'not-found' };
  const result = turnResult(history, requestId);
  const laterUser = history.some((e) => e.type === 'user/message' && e.seq > start.seq);
  if (!result) return { status: 'running', startSeq: start.seq, superseded: laterUser };
  return { status: result.isError ? 'error' : 'completed', startSeq: start.seq, result };
}

/** Envía texto a una sesión existente (raíz o hija) y devuelve su requestId. */
/** @param {import('./deps.mjs').BridgeDeps} deps */
export function createSender({ client, monitor, pickCwd, declaredIdentity }) {
  return async function send(args, sessionId, text) {
    const mode = args.mode ?? 'queue';
    const requestId = args.request_id ?? externalRequestIdV2(randomUUID(), declaredIdentity(args), mode === 'steer' ? 'context' : 'task');
    const address = await monitor(pickCwd(args))?.address?.(sessionId);
    await sendAddressedMessage({ client, sessionId, requestId, mode, address, content: [{ type: 'text', text: `${REPOSITORY_WRITE_BOUNDARY}\n\n${text}` }] });
    return { requestId };
  };
}

/** @param {import('./deps.mjs').BridgeDeps} deps */
export function sessionHandlers(deps) {
  const { client, sessions, pickCwd, requireConsumer, monitor, delegations, runCommand } = deps;
  const send = createSender(deps);
  async function readDelegation(args) {
    const own = delegations.get(args.request_id);
    const sessionId = typeof args.session_id === 'string' ? args.session_id : own?.sessionId;
    if (!sessionId) throw new BridgeError(`No conozco la sesión de la solicitud ${args.request_id} en esta conexión.`, 'session-required');
    const watcher = monitor(own?.cwd ?? pickCwd(args));
    const address = await watcher?.address?.(sessionId);
    const history = await client.events(sessionId, { requestId: args.request_id, ...(address ? { address } : {}) });
    return { own, sessionId, state: delegationState(history, args.request_id) };
  }

  return {
    async dsh_sessions(args) {
      const limit = Number.isInteger(args.limit) ? args.limit : 10;
      let items = (await client.listSessions()).items ?? [];
      if (typeof args.cwd === 'string' && args.cwd) items = items.filter((i) => samePath(i.cwd, args.cwd));
      items = items.filter((i) => !i.blank).sort((a, b) => (String(b.updatedAt) > String(a.updatedAt) ? 1 : -1)).slice(0, limit);
      if (!items.length) return ok('No hay sesiones.');
      return ok(items.map((i) => `- ${i.sessionId} · ${formatWhen(i.updatedAt)}${i.running ? ' · trabajando' : ''} · ${i.cwd ?? ''}`).join('\n'));
    },

    async dsh_project_sessions(args) {
      const project = pickCwd(args);
      const limit = Number.isInteger(args.limit) ? args.limit : 20;
      const items = ((await client.listSessions()).items ?? []).filter((i) => typeof i?.sessionId === 'string' && !i.blank && samePath(i.cwd, project));
      let bound;
      try { bound = typeof sessions.read === 'function' ? await sessions.read(project) : undefined; } catch { bound = undefined; }
      const mine = delegations.sessionIds();
      const rows = items
        .filter((i) => !args.running_only || i.running === true)
        .map((i) => ({
          sessionId: i.sessionId,
          role: isChild(i) ? 'child' : 'root',
          running: i.running === true,
          ...(i.sessionId === bound ? { bound: true } : {}),
          ...(mine.has(i.sessionId) ? { delegatedHere: true } : {}),
          ...(isChild(i) && (i.parentSessionId ?? i.header?.parentSessionId) ? { parentSessionId: i.parentSessionId ?? i.header?.parentSessionId } : {}),
          ...(typeof i.title === 'string' && i.title ? { title: i.title.slice(0, 80) } : {}),
          updatedAt: i.updatedAt,
        }))
        .sort((a, b) => Number(Boolean(b.bound)) - Number(Boolean(a.bound)) || Number(b.running) - Number(a.running) || updatedMs(b.updatedAt) - updatedMs(a.updatedAt));
      const shown = rows.slice(0, limit);
      const structured = { cwd: project, total: rows.length, truncated: rows.length > shown.length, boundSessionId: bound ?? null, sessions: shown };
      if (!shown.length) return ok(`No hay sesiones de DSH en ${project}${args.running_only ? ' trabajando' : ''}. dsh_delegate crea la raíz del proyecto.`, structured);
      const line = (r) => `- ${r.sessionId} · ${r.role === 'root' ? 'raíz' : 'hija'}${r.bound ? ' · fijada' : ''}${r.running ? ' · trabajando' : ''}${r.delegatedHere ? ' · delegada aquí' : ''}${r.title ? ` · ${r.title}` : ''} · ${formatWhen(r.updatedAt)}`;
      return ok([`${rows.length} sesiones en ${project}${structured.truncated ? ` (se muestran ${shown.length})` : ''}:`, ...shown.map(line)].join('\n'), structured);
    },

    async dsh_session_read(args) {
      const id = typeof args.session_id === 'string' ? args.session_id.trim() : '';
      if (!id) return fail('Falta "session_id".');
      const max = Number.isInteger(args.max_messages) ? args.max_messages : 10;
      const watcher = monitor(pickCwd(args));
      const address = await watcher?.address?.(id);
      const history = await client.events(id, address ? { address } : {});
      const text = summarizeEvents(history, { maxMessages: max });
      const lastAssistant = history.findLast((e) => e.type === 'assistant/message');
      const lastUser = history.findLast((e) => e.type === 'user/message');
      const lastText = (lastAssistant?.data?.message?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('');
      const attention = lastAssistant?.seq > (lastUser?.seq ?? -1) ? questionAtEnd(lastText) : undefined;
      if (watcher) { await watcher.start({ waitForHistory: false }); }
      const pending = watcher?.pending().filter((p) => p.sessionId === id) ?? [];
      return ok([text || 'La sesión no tiene mensajes de texto todavía.', pending.length ? `Pedidos pendientes (responder con dsh_respond):\n${JSON.stringify(pending)}` : '', attention ? 'Posible pregunta escrita pendiente: responde con dsh_session_send en esta misma sesión. No es un formulario nativo activo.' : ''].filter(Boolean).join('\n\n'), { sessionId: id, pending, ...(attention ? { attention } : {}) });
    },

    async dsh_session_send(args) {
      if (typeof args.session_id !== 'string' || typeof args.message !== 'string' || !args.message.trim() || !['queue', 'steer'].includes(args.mode ?? 'queue')) return fail('Indica sesión, mensaje y modo queue o steer.');
      if (Object.hasOwn(args, 'request_id') && (typeof args.request_id !== 'string' || !args.request_id)) return fail('request_id debe ser texto no vacío.');
      if (parseSlash(args.message)) return runCommand(args, args.session_id, args.message, { sendSkill: (line) => send(args, args.session_id, line) });
      const { requestId } = await send(args, args.session_id, args.message);
      return ok('Mensaje admitido en la misma sesión. Consulta sus avisos y el resultado; admitido no significa ejecutado.', { sessionId: args.session_id, requestId, status: 'accepted' });
    },

    async dsh_cancel(args) {
      const result = await cancelAndConfirm({ client, sessionId: args.session_id });
      return ok(JSON.stringify(result), result);
    },

    async dsh_delegation_result(args) {
      const { own, sessionId, state } = await readDelegation(args);
      const base = { requestId: args.request_id, sessionId, status: state.status, delegatedHere: Boolean(own) };
      if (state.status === 'not-found') return ok(`La sesión ${sessionId} no registra la solicitud ${args.request_id}. Comprueba el request_id que devolvió dsh_delegate; no reenvíes la tarea sin revisarlo.`, base);
      if (state.status === 'running') return ok(`La solicitud ${args.request_id} sigue en curso en ${sessionId}. Vuelve a consultar más tarde; no la reenvíes.`, { ...base, superseded: state.superseded });
      const r = state.result;
      const body = r.isError ? `${r.cause}${r.text ? `\n\nÚltimo texto publicado antes del cierre:\n${r.text}` : ''}` : r.text || '(DSH completó el turno sin texto final)';
      const structured = { ...base, turnStatus: r.status, steps: r.steps, usage: r.usage, ...(r.isError ? { cause: r.cause } : {}) };
      return (r.isError ? fail : ok)(`${clipResult(body)}\n\nCLDESH · sesión ${sessionId} · solicitud ${args.request_id} · ${r.steps} pasos`, structured);
    },

    async dsh_delegation_cancel(args) {
      const consumer = requireConsumer(args);
      const own = delegations.get(args.request_id);
      if (!own || own.consumerId !== consumer) throw new BridgeError(`La solicitud ${args.request_id} no la delegó este consumer_id en esta conexión; no se canceló nada.`, 'not-own-delegation');
      const { sessionId, state } = await readDelegation({ ...args, session_id: own.sessionId });
      const base = { requestId: args.request_id, sessionId };
      if (state.status === 'completed' || state.status === 'error') return ok(`La solicitud ${args.request_id} ya terminó (${state.result.status}); no hay nada que cancelar.`, { ...base, status: 'already-finished', cancelled: false });
      if (state.status === 'not-found') return ok(`La sesión ${sessionId} todavía no registra la solicitud ${args.request_id} (puede estar en cola); no se canceló nada para no cortar otro turno.`, { ...base, status: 'not-started', cancelled: false });
      if (state.superseded) throw new BridgeError(`Después de ${args.request_id} llegó otro mensaje a ${sessionId}; no se cancela para no cortar trabajo ajeno.`, 'turn-superseded');
      const result = await cancelAndConfirm({ client, sessionId });
      return ok(`Cancelación pedida para ${args.request_id} en ${sessionId}: ${result.status === 'confirmed' ? 'DSH confirmó la detención' : 'DSH no confirmó la detención todavía'}. No deshace lo ya ejecutado.`, { ...base, cancelled: true, ...result });
    },
  };
}
