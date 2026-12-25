// Bifurcación de una sesión raíz en un chat nuevo y reabrible (/fork y dsh-session-tools).
import { randomUUID } from 'node:crypto';
import { rootOf } from './delete-route.js';

/** Texto previo de /fork: se conserva cuando el host no expone el servicio `sessions`. */
function advisoryForkText(label, agent) {
  return `Fork${label ? ` "${label}"` : ''} disponible desde la sesión ${agent?.id ?? 'actual'} (evento #${agent?.session?.seq ?? 0}). Usa subagent_fork o el botón Fork del turno.`;
}

/** Copia profunda y congelada del log: el store rechaza semillas mutables. */
function freezeForkSeed(events) {
  const copy = JSON.parse(JSON.stringify(events));
  const freezeDeep = (value) => {
    if (value === null || typeof value !== 'object' || Object.isFrozen(value)) return value;
    Object.freeze(value);
    for (const child of Object.values(value)) freezeDeep(child);
    return value;
  };
  for (const event of copy) freezeDeep(event);
  return Object.freeze(copy);
}

/**
 * Prefijo heredable del log. Un fork que corta dentro de un turno abierto deja
 * una sesión irrecuperable al retomarla, así que ese turno se descarta (la
 * misma regla que aplica SessionStore.fork).
 */
function forkablePrefix(events) {
  const lastBoundary = events.findLast((event) => event?.type === 'turn/start' || event?.type === 'turn/end');
  return lastBoundary?.type === 'turn/start' ? events.slice(0, lastBoundary.seq) : events;
}

/** Ids con el mismo acuñado que usa el host: `session-<uuid>`. */
function mintSessionId() {
  return `session-${randomUUID()}`;
}

const FORK_VISIBLE_TEXT = /[^\s\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/;

/** Título del fork: el pedido si tiene texto visible, si no el título del padre + " (fork)". */
function forkTitleText(label, fallback) {
  const requested = typeof label === 'string' ? label.trim() : '';
  return requested && FORK_VISIBLE_TEXT.test(requested) ? requested : fallback;
}

/** Ruta que hereda el fork: la del padre, para que conteste con el mismo proveedor/modelo. */
export function inheritedAgentOptions(agent) {
  const config = agent?.session?.requestHeader?.()?.config;
  const options = agent?.options;
  const inherited = {};
  for (const field of ['provider', 'model', 'reasoningEffort', 'maxTokens']) {
    const value = config?.[field] ?? options?.[field];
    if (value !== undefined && value !== null) inherited[field] = value;
  }
  return inherited;
}

/**
 * Bifurca la sesión de `agent` en una sesión nueva del host.
 *
 * Se crea por el ciclo de vida del agente (`agents.create`), no por `sessions.create`:
 * solo ese camino publica un agente vivo y escribe el log durable, así que el fork se
 * puede abrir con `/resume <id>` en vez de quedar como una sesión de memoria.
 * La usan el comando /fork y `scripts/verify-fork.mjs`, para que la prueba de arranque
 * ejercite exactamente el mismo camino que la persona.
 */
/** @param {any} ctx @param {{agent?: {session?: any}, label?: string}} [options] */
export async function forkSessionFromAgent(ctx, { agent, label = '' } = {}) {
  const parent = agent?.session;
  // Servicios OPCIONALES: sólo `get` (la lectura por propiedad lanza fuera de inject).
  // El fork es un chat de primer nivel: se crea con el contexto raíz para que su dueño sea el
  // host y no el fiber de este plugin. Con el plugin como dueño, 0.2.x no terminaba nunca el
  // `fiber.dispose()` del host (el agente esperaba a su propio dueño) y una recarga del plugin
  // habría cerrado el chat bifurcado.
  const agentsService = rootOf(ctx)?.get?.('agents') ?? ctx?.get?.('agents');
  const agentPresets = ctx?.get?.('agentPresets');
  // Nunca se bifurca en silencio la sesión de un subagente: duplicaría trabajo delegado.
  const depth = Number(parent?.header?.delegationDepth ?? 0);
  if (depth > 0) {
    return {
      kind: 'error',
      text: `No se puede usar /fork dentro de un subagente (profundidad ${depth}). Abre la sesión raíz y bifurca desde ahí.`,
    };
  }
  // Sin ciclo de vida de agentes no hay sesión reabrible: se mantiene el aviso y no se crea nada.
  if (typeof agentsService?.create !== 'function' || typeof agentPresets?.mount !== 'function') {
    return { kind: 'success', text: advisoryForkText(label, agent), advised: true };
  }
  if (typeof parent?.snapshotEvents !== 'function' || !parent.id) {
    return { kind: 'error', text: 'Esta sesión no expone su log de eventos; no se puede bifurcar.' };
  }
  const presetId = parent.header?.agentPreset;
  let handle;
  try {
    const seed = freezeForkSeed(forkablePrefix(parent.snapshotEvents()));
    const sessionId = mintSessionId();
    handle = await agentsService.create({
      sessionId,
      seed,
      inheritedEventCount: seed.length,
      meta: {
        ...(parent.header?.cwd === undefined ? {} : { cwd: parent.header.cwd }),
        parentSession: parent.id,
        isSeeded: true,
        ...(presetId === undefined ? {} : { agentPreset: presetId }),
      },
      agentOptions: inheritedAgentOptions(agent),
      setup: async (agentCtx) => { await agentPresets.mount(agentCtx, presetId); },
    });
    const forked = handle?.agent?.session;
    if (!forked || forked.id !== sessionId) {
      throw new Error(`el host publicó la sesión ${forked?.id ?? '(ninguna)'} en lugar de ${sessionId}`);
    }
    if (forked.header?.isSeeded !== true) throw new Error('la sesión nueva no quedó marcada como semilla (isSeeded)');
    if (forked.header?.parentSession !== parent.id) {
      throw new Error(`el linaje del fork apunta a ${String(forked.header?.parentSession)} en lugar de ${parent.id}`);
    }
    // Mismo workspace que el padre (como el fork de la UI): si no, queda en "Sin grupo".
    try {
      const registry = ctx?.get?.('workspaceRegistry');
      const workspace = registry?.list?.().find((w) => Array.isArray(w?.sessionIds) && w.sessionIds.includes(parent.id));
      if (workspace && typeof workspace.attachSession === 'function' && !workspace.sessionIds.includes(forked.id)) await workspace.attachSession(forked.id);
    } catch { /* best-effort: el fork sigue siendo válido */ }
    // El título es best-effort: el fork ya está creado y vivo, así que un fallo del servicio no puede
    // tirar abajo la bifurcación (antes se descartaba el fork recién creado y se informaba un error).
    const sessionTitle = ctx?.get?.('sessionTitle');
    let title = null;
    if (typeof sessionTitle?.rename === 'function') {
      try {
        title = forkTitleText(label, `${sessionTitle.get?.(parent)?.title || forked.id} (fork)`);
        sessionTitle.rename(forked, title);
      } catch {
        title = null;
      }
    }
    return {
      kind: 'success',
      text: `Fork creado: sesión ${forked.id}${label ? ` ("${label}")` : ''} con ${seed.length} eventos heredados de ${parent.id}. Ya está viva y se reabre con /resume ${forked.id}.`,
      sessionId: forked.id,
      session: forked,
      agent: handle.agent,
      handle,
      title,
      inheritedEventCount: seed.length,
    };
  } catch (error) {
    if (handle) {
      try { await handle.dispose(); } catch { /* se informa el error original */ }
    }
    return {
      kind: 'error',
      text: `No se pudo bifurcar la sesión: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}
