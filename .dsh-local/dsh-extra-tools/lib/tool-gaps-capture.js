// Captura automática de carencias: registra lo que no puede saber la parte declarativa. Mira el fallo
// (`tools/post-execute` con `isError`) y la denegación de permisos (`tools/pre-execute` con `deny`) sin
// tocar ninguno de los dos: el resultado y la decisión se devuelven tal cual llegan.
import { cleanLine, MAX_SUMMARY_CHARS } from './tool-gaps.js';

/** Herramientas que no se capturan: registrar el fallo del propio canal sería un bucle. */
export const SKIPPED_TOOLS = Object.freeze(['report_tool_gap']);
// Cada ejecución se cuenta una sola vez. Hace falta por dos motivos: una denegación también termina en
// post-execute (como isError) y `dsh-extra-tools` se monta dos veces (raíz y preset), así que dos
// instalaciones de la captura ven la misma llamada.
const COUNTED = new WeakSet();

function firstTime(exec) {
  if (exec === null || typeof exec !== 'object') return true;
  if (COUNTED.has(exec)) return false;
  COUNTED.add(exec);
  return true;
}

function errorText(result) {
  const message = result?.error?.message;
  if (typeof message === 'string' && message.trim() !== '') return message;
  const blocks = Array.isArray(result?.content) ? result.content : [];
  const text = blocks.find((block) => block?.type === 'text' && typeof block.text === 'string');
  return text === undefined ? '' : text.text;
}

/** El agente cancelado o el turno interrumpido no son una carencia de la herramienta. */
export function isCancellation(result) {
  const info = result?.error?.info;
  return info?.name === 'AbortError' || info?.code === 'ABORTED' || info?.code === 'ABORTED_BEFORE_DISPATCH';
}

/** Chat, agente y modelo de la llamada, sin inventar nada si el host no los da. */
export function executionMeta(exec) {
  const agent = exec?.agent;
  const session = agent?.session;
  const meta = {};
  const sessionId = typeof session?.id === 'string' ? session.id : session?.header?.id;
  if (typeof sessionId === 'string' && sessionId !== '') meta.sessionId = sessionId;
  if (typeof agent?.id === 'string' && agent.id !== '') meta.agentId = agent.id;
  if (typeof session?.header?.agentPreset === 'string' && session.header.agentPreset !== '') meta.agentName = session.header.agentPreset;
  const provider = agent?.options?.provider;
  const model = agent?.options?.model;
  if (typeof provider === 'string' && typeof model === 'string' && provider !== '' && model !== '') meta.model = `${provider}/${model}`;
  return meta;
}

/**
 * @param {any} ctx contexto de Cordis con `on`.
 * @param {{ record: (fields: object) => Promise<any> }} store almacén de carencias.
 * @param {{ logger?: any }} [options]
 * @returns {() => void} desinstala los dos listeners.
 */
export function installGapCapture(ctx, store, options = {}) {
  const logger = options.logger;
  const warned = new Set();
  if (typeof ctx?.on !== 'function' || typeof store?.record !== 'function') return () => {};

  const warn = (message) => {
    if (warned.has(message)) return;
    warned.add(message);
    try { logger?.warn?.(`tool-gaps-capture: ${message}`); } catch { /* sin logger */ }
  };
  // El almacén es diagnóstico: si falla, se avisa una vez y la herramienta sigue como si nada.
  const capture = (fields) => {
    try {
      Promise.resolve(store.record(fields)).catch((error) => warn(error?.message ?? String(error)));
    } catch (error) {
      warn(error?.message ?? String(error));
    }
  };

  const skip = (exec) => SKIPPED_TOOLS.includes(exec?.name);

  const disposePre = ctx.on('tools/pre-execute', async (exec, next) => {
    const decision = await next();
    try {
      // `ask` no es un fallo: es una pregunta contestada y no se registra.
      if (decision?.kind === 'deny' && !skip(exec) && firstTime(exec)) {
        const reason = cleanLine(decision.reason ?? decision.info?.message ?? 'permiso denegado', MAX_SUMMARY_CHARS);
        capture({
          source: 'auto',
          kind: 'denied',
          severity: 'medium',
          summary: reason,
          detail: reason,
          ...(typeof exec?.name === 'string' && exec.name !== '' ? { tool: exec.name } : {}),
          ...executionMeta(exec),
        });
      }
    } catch (error) {
      warn(error?.message ?? String(error));
    }
    return decision;
  });

  const disposePost = ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next();
    try {
      if (result?.isError === true && !skip(exec) && !isCancellation(result) && firstTime(exec)) {
        const message = cleanLine(errorText(result).replace(/^\s*error:\s*/iu, ''), MAX_SUMMARY_CHARS)
          || 'la herramienta falló sin mensaje';
        capture({
          source: 'auto',
          kind: 'failure',
          severity: 'medium',
          summary: message,
          detail: message,
          ...(typeof exec?.name === 'string' && exec.name !== '' ? { tool: exec.name } : {}),
          ...executionMeta(exec),
        });
      }
    } catch (error) {
      warn(error?.message ?? String(error));
    }
    return decision;
  });

  return () => {
    for (const dispose of [disposePre, disposePost]) { try { dispose?.(); } catch { /* ya retirado */ } }
  };
}
