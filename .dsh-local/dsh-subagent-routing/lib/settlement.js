// Liquidación y presentación de resultados de subagentes (ronda 154): presupuesto de texto de
// `wait_agent`, cálculo único por evento `subagent/end`, largo del prompt por hijo y rutas alternativas
// ya autorizadas. Sin estado de plugin: wait-agent.js crea y usa cada pieza.
import { spillLargeSubagentOutput } from './lifecycle.js';
import { bridgePolicyForAgent } from './bridge-model-policy.js';
import { readModelSelection } from './model-selection-compat.js';

/** Caracteres de respuesta que un `wait_agent` devuelve en total, repartidos entre sus destinos. */
export const WAIT_OUTPUT_BUDGET = 16_384;

/**
 * Reparte el presupuesto de texto entre los destinos de un `wait_agent`. Con varios hijos de 12 000
 * caracteres cada uno, el padre recibía todo junto (48 000 con cuatro). Cada respuesta que pasa de su
 * parte se guarda entera en `<DSH_HOME>/subagent-outputs/` y queda principio + final + ruta; una ya
 * guardada no se vuelve a escribir. Muta los resultados y los devuelve.
 * @template {{id: string, outputText?: string, outputPath?: string}} T
 * @param {T[]} results
 * @param {{budget?: number, home?: string}} [options]
 * @returns {T[]}
 */
export function applyWaitOutputBudget(results, { budget = WAIT_OUTPUT_BUDGET, home } = {}) {
  const withText = results.filter((r) => typeof r.outputText === 'string' && r.outputText.length > 0);
  if (withText.length === 0) return results;
  const total = withText.reduce((acc, r) => acc + r.outputText.length, 0);
  if (total <= budget) return results;
  const share = Math.max(2048, Math.floor(budget / withText.length));
  for (const r of withText) {
    if (r.outputText.length <= share || r.outputPath) continue;
    try {
      const spill = spillLargeSubagentOutput(r.id, r.outputText, { maxInlineChars: share, ...(home ? { home } : {}) });
      if (spill.spilled) {
        r.outputText = spill.summary;
        r.outputPath = spill.outputPath;
      }
    } catch { /* sin disco: se conserva el texto completo antes que perderlo */ }
  }
  return results;
}

/** Tope de entradas del seguimiento de prompts (llamadas sin resultado o hijos sin fin se descartan). */
export const PROMPT_CHARS_LIMIT = 512;

/**
 * Largo del prompt de cada delegación, para estimar tokens cuando el proveedor no informa uso. Antes
 * se indexaba por PROVEEDOR: dos delegaciones paralelas a la misma ruta se pisaban, y `acp_*`,
 * `subagent_gemini` y `subagent_claude_api` caían en una clave que nunca coincidía con su fin (la
 * estimación salía en 0). Ahora: llamada → largo (`tools/pre-execute`), y con el resultado de la
 * herramienta, id del hijo → largo (`tools/result`).
 */
export function createPromptCharsTracker({ limit = PROMPT_CHARS_LIMIT } = {}) {
  const byCall = new Map();
  const byChild = new Map();
  const remember = (map, key, value) => {
    map.delete(key);
    map.set(key, value);
    while (map.size > limit) map.delete(map.keys().next().value);
  };
  const callIdOf = (exec) => exec?.callId ?? exec?.id;
  return {
    /** @param {{callId?: string, id?: string, arguments?: {prompt?: unknown}}} exec */
    onCall(exec) {
      const callId = callIdOf(exec);
      if (callId === undefined) return;
      remember(byCall, callId, typeof exec?.arguments?.prompt === 'string' ? exec.arguments.prompt.length : 0);
    },
    /** @param {{callId?: string, id?: string}} exec @param {{value?: {subagentId?: string, runId?: string, jobId?: string, kind?: string, name?: string}}} result */
    onResult(exec, result) {
      const callId = callIdOf(exec);
      if (callId === undefined) return;
      const chars = byCall.get(callId);
      byCall.delete(callId);
      const val = result?.value;
      const activationName = val?.kind === 'activation' && typeof val?.name === 'string' && val.name ? val.name : undefined;
      const childId = val?.subagentId ?? val?.runId ?? val?.jobId ?? activationName;
      if (typeof childId === 'string' && childId && chars !== undefined) remember(byChild, childId, chars);
    },
    /** Largo del prompt del hijo (0 si no se conoce); se consume. @param {string} childId */
    take(childId) {
      const chars = byChild.get(childId) ?? 0;
      byChild.delete(childId);
      return chars;
    },
    size: () => ({ calls: byCall.size, children: byChild.size }),
  };
}

/**
 * Liquidación compartida de un `subagent/end`. Este plugin se monta una vez por agente del preset y
 * cada copia escucha el mismo evento: antes cada una leía de nuevo la sesión del hijo (tokens y costo
 * por modelo recorren todos sus eventos). El objeto del evento es el mismo para todas las copias, así
 * que el cálculo se hace una vez por evento.
 * @type {WeakMap<object, any>}
 */
const settlementByEvent = new WeakMap();
export const settlementStats = { computed: 0, reused: 0 };

/**
 * @template T
 * @param {object} info @param {() => T} compute
 * @returns {T}
 */
export function settleOnce(info, compute) {
  if (info && typeof info === 'object' && settlementByEvent.has(info)) {
    settlementStats.reused += 1;
    return settlementByEvent.get(info);
  }
  const value = compute();
  settlementStats.computed += 1;
  if (info && typeof info === 'object') settlementByEvent.set(info, value);
  return value;
}

/** Consulta el panel vigente; la cadena de fallback del padre no autoriza subagentes. */
export function authorizedAlternatives(ctx, failed, agent = undefined) {
  try {
    if (bridgePolicyForAgent(agent)) return [];
    const pref = readModelSelection(ctx.get?.('subagentModelSelection'));
    if (!pref?.enabled || !Array.isArray(pref.allowedModels)) return [];
    const out = new Set();
    for (const route of pref.allowedModels) {
      if (typeof route?.provider !== 'string' || !route.provider || typeof route.model !== 'string' || !route.model) continue;
      if (route.provider === failed?.provider && route.model === failed?.model) continue;
      out.add(`${route.provider}/${route.model}`);
    }
    return [...out];
  } catch {
    return [];
  }
}

export function formatAuthorizedAlternatives(alternatives) {
  return alternatives?.length
    ? `Otras rutas ya autorizadas en Subagentes: ${alternatives.join(', ')}. No se lanzó otra ruta. Para cambiar, invoca authorized_subagent con el proveedor y el modelo exactos, según la instrucción de la persona.`
    : '';
}
