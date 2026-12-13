// Agente (preset) del Chat lateral: lectura del preset en uso y cambio antes del primer mensaje.
//
// El Chat lateral crea su hilo hijo con el preset de la sesión padre y el panel no ofrece cambiarlo.
// El registro de presets del host (`ctx.get('agentPresets')`) sí sabe recomponer un agente sin turnos
// (`select(agent, id)`), pero la ruta remota `agentPresets/select` se niega con `session/agent-busy`
// cuando el chat es hijo de otro (lo posee el enrutador de subagentes). Esta ruta local llama al
// registro con el agente vivo, que es el mismo camino que usa el propio panel para el modelo.
/** Ruta HTTP del agente del chat lateral. */
export const SIDECHAT_AGENT_PATH = '/api/dsh-claude-ui/sidechat/agent';
export const SIDECHAT_AGENT_METHOD = 'dsh-claude-ui/sidechat/agent';

const MAX_ID = 200;
const maxBodyBytes = 256 * 1024;

async function readBody(request) {
  if (Number(request.headers.get('content-length')) > maxBodyBytes) return undefined;
  if (!request.body) throw new SyntaxError('Expected JSON body');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      // El transporte del host cierra la conexión después de responder si queda cuerpo sin leer.
      if (bytes > maxBodyBytes) return undefined;
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally { reader.releaseLock(); }
}

/** Preset efectivo de un hilo: el último `agent-preset/selected` del registro, o la cabecera. */
export function currentSidechatPreset(session) {
  const header = session?.header?.agentPreset;
  let found;
  try {
    for (const event of session.snapshotEvents() ?? []) {
      if (event?.type !== 'agent-preset/selected') continue;
      const id = event.data?.agentPreset;
      if (typeof id === 'string' && id !== '') found = id;
    }
  } catch { /* un registro ilegible no invalida la cabecera */ }
  return found ?? (typeof header === 'string' && header !== '' ? header : undefined);
}

/** ¿El hilo ya empezó un turno? El registro se niega a recomponer uno que sí (`agent-preset/locked`). */
export function sidechatPresetLocked(session, sessionProjections) {
  try {
    const boundary = sessionProjections?.stateOf?.(session, 'turnBoundary');
    if (boundary === undefined || boundary === null) return false;
    return boundary.openTurnStartSeq !== null || (boundary.lastTurn ?? 0) > 0;
  } catch {
    return false;
  }
}

/** Mensaje en español para un fallo del registro, con el código como respaldo. */
function describeFailure(error) {
  const code = typeof error?.code === 'string' ? error.code : '';
  const name = typeof error?.name === 'string' ? error.name : '';
  if (code === 'agent-preset/locked' || name === 'agent-preset/locked') {
    return { code: 'SIDECHAT_PRESET_LOCKED', message: 'Este hilo ya empezó: abrí uno nuevo para cambiar de agente.' };
  }
  if (code === 'agent-preset/not-found' || name === 'agent-preset/not-found') {
    return { code: 'SIDECHAT_PRESET_UNKNOWN', message: 'Ese agente ya no existe en este perfil.' };
  }
  const detail = typeof error?.message === 'string' && error.message !== '' ? error.message : String(error);
  return { code: 'SIDECHAT_PRESET_FAILED', message: `No pude cambiar el agente: ${detail.slice(0, 300)}` };
}

/**
 * `fetch` de la ruta: sobre RPC del perfil (`{type:'client-request', rpcId, method, payload}`).
 * Sin `agentPreset` responde el estado; con `agentPreset` cambia el preset del hilo.
 * @param deps - `{ agents, agentPresets, sessionProjections }`, todos funciones que leen el contexto.
 */
export function createSidechatAgentFetch(deps) {
  const read = async (childId) => {
    const agents = deps.agents();
    const agent = typeof agents?.get === 'function' ? agents.get(childId) : undefined;
    if (agent === undefined) {
      return { ok: false, error: { code: 'SIDECHAT_AGENT_UNKNOWN', message: 'Ese hilo del chat lateral no está abierto.' } };
    }
    const registry = deps.agentPresets();
    let presets = [];
    if (typeof registry?.list === 'function') {
      try { presets = await registry.list(); } catch { presets = []; }
    }
    const current = currentSidechatPreset(agent.session);
    return {
      ok: true,
      value: {
        current: current ?? null,
        presets,
        locked: sidechatPresetLocked(agent.session, deps.sessionProjections()),
      },
    };
  };

  const write = async (childId, agentPreset) => {
    const agents = deps.agents();
    const agent = typeof agents?.get === 'function' ? agents.get(childId) : undefined;
    if (agent === undefined) {
      return { ok: false, error: { code: 'SIDECHAT_AGENT_UNKNOWN', message: 'Ese hilo del chat lateral no está abierto.' } };
    }
    const registry = deps.agentPresets();
    if (typeof registry?.select !== 'function') {
      return { ok: false, error: { code: 'SIDECHAT_PRESET_UNAVAILABLE', message: 'Este perfil no puede recomponer agentes en marcha.' } };
    }
    try {
      await registry.select(agent, agentPreset);
    } catch (error) {
      return { ok: false, error: describeFailure(error) };
    }
    return { ok: true, value: { current: agentPreset, presets: [], locked: false } };
  };

  return async (request) => {
    const contentType = String(request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') return new Response('Expected JSON', { status: 415 });
    let body;
    try { body = await readBody(request); } catch { return new Response('Invalid JSON', { status: 400 }); }
    if (body === undefined) return new Response('Cuerpo de la solicitud demasiado grande.', { status: 413 });
    if (body?.type !== 'client-request' || typeof body.rpcId !== 'string' || body.rpcId.length > 256 || body.method !== SIDECHAT_AGENT_METHOD) {
      return new Response('Invalid RPC envelope', { status: 400 });
    }
    const childId = typeof body.payload?.childId === 'string' ? body.payload.childId.trim() : '';
    const raw = typeof body.payload?.agentPreset === 'string' ? body.payload.agentPreset.trim() : '';
    let result;
    if (childId === '' || childId.length > MAX_ID) {
      result = { ok: false, error: { code: 'SIDECHAT_AGENT_BAD_REQUEST', message: 'Falta el id del hilo del chat lateral.' } };
    } else if (raw.length > MAX_ID) {
      result = { ok: false, error: { code: 'SIDECHAT_PRESET_BAD_REQUEST', message: 'Ese identificador de agente no es válido.' } };
    } else {
      try {
        result = raw === '' ? await read(childId) : await write(childId, raw);
      } catch (error) {
        result = { ok: false, error: describeFailure(error) };
      }
    }
    return Response.json({ type: 'server-response', rpcId: body.rpcId, result });
  };
}
