// Rutas fijas `subagent_<ruta>` con un esquema corto. Monta `@deepseek-ai/dsh-tool-subagent` tal cual
// (mismo nombre de herramienta, mismo proveedor, mismos hooks de dsh-subagent-routing) y solo cambia
// los textos: el contrato largo de delegación ya lo describe `subagent`, y la ruta debe decir qué
// modelo usa (el texto genérico del host no lo decía).
import * as subagentHost from '@deepseek-ai/dsh-tool-subagent';
import { scopeOf } from '@deepseek-ai/dsh-scope';
import { overrideDefinition, wrapContext } from './wrap.js';

export const name = 'extra-tools-subagent';
export const inject = subagentHost.inject;

// Textos compartidos por las 17 rutas: cada carácter se repite en cada petición al modelo.
export const PARAMS = {
  description: '3-5 word UI label.',
  prompt: 'Full task: files, limits, what to return.',
  // El host traía 157 caracteres («Initial child working directory. Relative paths use…»).
  cwd: 'Start dir, relative to yours (default: yours).',
};
// Host 0.2.x: la herramienta no tiene `run_in_background`; siempre devuelve el id al instante y un aviso
// trae el resultado. Lo único que cambia entre rutas es si admiten seguimiento con send_message.
const MODE = {
  continuable: 'Returns its id at once; a notice brings the result; send_message continues it.',
  'one-shot': 'Returns its id at once; a notice brings the answer; no follow-ups.',
};
// Un hijo `fork` SÍ ve los turnos completos de esta conversación: decirle al modelo que no los ve era
// falso (y lo empujaba a repetir todo el contexto en el prompt).
const TAIL = {
  fresh: "Can't see this chat; verify its result.",
  inherits: 'Verify its result.',
};

/** ¿La definición del host es de un proveedor que hereda la conversación (fork)? */
export function inheritsConversation(def) {
  return typeof def?.description === 'string' && /inherits this conversation/.test(def.description);
}

export function compactDescription(summary, backgroundMode, inherits = false) {
  const mode = backgroundMode === 'continuable' ? 'continuable' : 'one-shot';
  return `${summary.trim()} ${MODE[mode]} ${inherits ? TAIL.inherits : TAIL.fresh}`;
}

export function compactOverride(config, inherits = false) {
  const mode = config.backgroundMode === 'continuable' ? 'continuable' : 'one-shot';
  return {
    description: compactDescription(config.summary, mode, inherits),
    parameters: { ...PARAMS, ...(config.promptDescription ? { prompt: config.promptDescription } : {}) },
  };
}

/** Definiciones ya ajustadas: el ajuste es idempotente, pero así no se repite en cada `tools/change`. */
const compacted = new WeakSet();

function compact(def, config) {
  if (!def || compacted.has(def)) return def;
  overrideDefinition(def, compactOverride(config, inheritsConversation(def)));
  compacted.add(def);
  return def;
}

/**
 * Con `agentPreset` (explore, plan) el host instala la herramienta desde el contexto de CADA agente
 * (`candidate.ctx.inject(...)`), que no pasa por el `tools.register` envuelto: las dos rutas salían con
 * el texto largo del host (1169 caracteres) y sin el `summary` del preset. Se ajusta la misma definición
 * en cuanto aparece en el ámbito de un agente (mismo objeto: los hooks por identidad siguen valiendo).
 * @param {any} ctx @param {string} toolName @param {any} config
 */
export function compactScopedInstalls(ctx, toolName, config) {
  const scan = () => {
    let agents;
    try { agents = ctx.get('agents')?.list?.() ?? []; } catch { return; }
    for (const agent of agents) {
      let scope;
      try { scope = scopeOf(agent.ctx); } catch { continue; }
      if (scope === undefined) continue;
      let def;
      try { def = ctx.tools.get(toolName, scope); } catch { continue; }
      if (def?.name === toolName) compact(def, config);
    }
  };
  ctx.on('tools/change', scan);
  scan();
}

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export async function apply(ctx, config, session) {
  const { summary, promptDescription: _prompt, ...hostConfig } = config;
  if (typeof summary !== 'string' || summary.trim().length === 0) throw new Error(`extra-tools-subagent: \`summary\` is required for ${hostConfig.toolName ?? 'subagent'}`);
  if (hostConfig.modelSelectionSettings === true || hostConfig.modelSelection === true || hostConfig.modelDiscovery === true) throw new Error('extra-tools-subagent: use @deepseek-ai/dsh-tool-subagent directly for the model-selection `subagent` tool');
  const toolName = hostConfig.toolName ?? 'subagent';
  const result = await subagentHost.apply(wrapContext(ctx, {
    register: (def, register) => register(def.name === toolName ? compact(def, config) : def),
  }), subagentHost.Config(hostConfig));
  if (hostConfig.agentPreset !== undefined || hostConfig.allowedAgentPresets !== undefined) compactScopedInstalls(ctx, toolName, config);
  return result;
}
