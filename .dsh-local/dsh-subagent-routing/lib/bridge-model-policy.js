import { parentAgentOptionsForDelegation } from './model-selection-compat.js';
import { scopeOf, scopeChainOf } from '@deepseek-ai/dsh-scope';

import { BRIDGE_FLASH_PRESET, BRIDGE_FLASH_POLICY } from './bridge-model-contract.js';
export { BRIDGE_FLASH_PRESET, BRIDGE_FLASH_POLICY } from './bridge-model-contract.js';
const DENIAL = 'Este chat está restringido a river/deepseek-ai/DeepSeek-V4.1-Flash-1017 con razonamiento max. No se ejecutó otra ruta.';
const delegationTools = new Set(['subagent', 'subagent_fork', 'subagent_explore', 'subagent_plan', 'authorized_subagent']);
const policies = new Map();
/** Cordis 4.2 ya no expone `ctx.root`: la raíz es el símbolo de `Context.root`. */
const rootOf = (ctx) => { try { return ctx?.[Symbol.for('cordis.root')]; } catch { return undefined; } };

export function bridgePolicyForAgent(agent) {
  for (const scope of scopeChainOf(agent?.ctx ? scopeOf(agent.ctx) : undefined)) if (policies.has(scope)) return policies.get(scope);
  const policy = agent?.ctx?.get?.('bridgeModelPolicy');
  if (policy === BRIDGE_FLASH_POLICY) return policy;
  // A missing composition must fail closed after a cold restore, rather than
  // treating a durable strict-preset identity as an unrestricted conversation.
  if (agent?.session?.header?.agentPreset === BRIDGE_FLASH_PRESET) throw new Error('No se montó la política del preset bridge-flash-only; no se ejecutará el modelo.');
  return undefined;
}

export function assertBridgeRoute(route, { effort = true } = {}) {
  if (route?.provider !== BRIDGE_FLASH_POLICY.provider || route?.model !== BRIDGE_FLASH_POLICY.model
    || (effort && route.reasoningEffort !== BRIDGE_FLASH_POLICY.reasoningEffort)) throw new Error(DENIAL);
}

export function bridgeToolDenial(exec) {
  if (!bridgePolicyForAgent(exec.agent)) return undefined;
  if (exec.name === 'select_subagent_model') return DENIAL;
  if (exec.name?.startsWith('acp_')) return DENIAL;
  if (!exec.name?.startsWith('subagent_') && exec.name !== 'subagent' && exec.name !== 'authorized_subagent') return undefined;
  if (!delegationTools.has(exec.name)) return DENIAL;
  try {
    const inherited = parentAgentOptionsForDelegation(exec.agent);
    const args = exec.arguments ?? {};
    assertBridgeRoute({
      provider: args.provider ?? inherited.provider,
      model: args.model ?? inherited.model,
      reasoningEffort: args.reasoning_effort ?? inherited.reasoningEffort,
    });
  } catch { return DENIAL; }
  return undefined;
}

function assertStart(provider, request) {
  if (!['spawn', 'fork'].includes(provider) || !request?.parent) throw new Error(DENIAL);
  const inherited = parentAgentOptionsForDelegation(request.parent);
  assertBridgeRoute({ ...inherited, ...request.agentOptions });
}

/** Scope-local facade: workflow overrides and direct registered-tool API calls
 * are checked before a provider can create a child, not after its first call. */
export function createBridgeSubagents(source) {
  const providers = new WeakMap();
  // Do not proxy a Cordis Service itself: its identity symbols let Cordis
  // unwrap that proxy back to the unrestricted original during injection.
  return new Proxy({}, {
    get(_facade, key) {
      if (typeof key !== 'string') return undefined;
      const target = source;
      if (key === 'start' || key === 'prepareContinuable') return (provider, request) => {
        assertStart(provider, request);
        return target[key](provider, request);
      };
      // DSH 0.2.x: `startActivation` es la única vía de arranque del servicio (workflows, Ralph y las herramientas
      // de delegación pasan por ella); `start`/`startContinuable` quedaron sólo en fixtures y en el host 0.1.x.
      // 0.3.x: el spec de activación trae `parent` y `agentOptions` en el propio spec (SubagentStartRequest).
      if (key === 'startActivation') return (spec) => {
        assertStart(spec?.provider, spec?.request ?? spec);
        return target.startActivation(spec);
      };
      if (key === 'startContinuable') return (spec) => {
        assertStart(spec?.provider, spec?.request ?? spec);
        return target.startContinuable(spec);
      };
      if (key === 'getProvider') return (provider) => {
        const original = target.getProvider(provider);
        if (!original) return original;
        if (providers.has(original)) return providers.get(original);
        const guarded = new Proxy(original, { get(instance, method) {
          if (method === 'start' || method === 'prepareContinuable') return (request) => {
            assertStart(provider, request);
            return instance[method](request);
          };
          const value = Reflect.get(instance, method, instance);
          return typeof value === 'function' ? value.bind(instance) : value;
        } });
        providers.set(original, guarded);
        return guarded;
      };
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function createBridgeRequestGuard() {
  return async ({ agent, signal }, next) => {
    const strict = bridgePolicyForAgent(agent);
    const resolved = await next();
    signal?.throwIfAborted();
    if (strict) assertBridgeRoute(resolved);
    return resolved;
  };
}

/** Internal calls such as compaction also identify their owning session. Their
 * native API omits reasoning effort; this boundary guarantees provider/model. */
export function createBridgeStreamGuard(getAgent) {
  return (options, next) => {
    const agent = typeof options?.sessionId === 'string' ? getAgent(options.sessionId) : undefined;
    if (agent && bridgePolicyForAgent(agent)) assertBridgeRoute(options, { effort: false });
    return next();
  };
}

export const name = 'bridge-flash-model-policy';
// En 0.2.x el preset se monta una vez, al registrarse, y sus filas pueden activarse antes que el routing del host:
// sin esperar `subagentRouting`, `apply` fallaba por orden de carga (y un fallo de montaje es definitivo). Con él en
// `inject`, un routing ausente deja la fila pendiente (el preset se rechaza) y uno viejo sigue fallando cerrado.
// `subagents` NO va aquí: esta fila lo provee dentro de su realm aislado y esperarlo sería un interbloqueo.
export const inject = ['tools', 'systemPrompt', 'subagentRouting'];
export function apply(ctx) {
  if (rootOf(ctx)?.get?.('subagentRouting')?.bridgeModelPolicyVersion !== 1) throw new Error('bridge-flash-only requiere cargar el routing actualizado del host; no basta con descubrir el preset nuevo. No se ejecutó la tarea.');
  const subagents = rootOf(ctx)?.get?.('subagents');
  if (!subagents) throw new Error('bridge-flash-only requiere el runtime nativo de subagentes.');
  ctx.provide('bridgeModelPolicy', BRIDGE_FLASH_POLICY);
  const scope = scopeOf(ctx);
  if (!scope) throw new Error('bridge-flash-only requiere un scope de preset.');
  ctx.effect(() => {
    policies.set(scope, BRIDGE_FLASH_POLICY);
    return () => { policies.delete(scope); };
  });
  ctx.provide('subagents', createBridgeSubagents(subagents));
  ctx.tools.guard(bridgeToolDenial);
  ctx.systemPrompt.section({ name: 'bridge-flash-model-policy', order: 9999, text: 'Este chat y sus subagentes nativos solo pueden usar river/deepseek-ai/DeepSeek-V4.1-Flash-1017 con razonamiento max. Delega con subagent, subagent_fork, subagent_explore, subagent_plan o authorized_subagent (reasoning_effort:max). No cambies de ruta; ante fallo informa el error. Esta política no controla programas lanzados por shell ni servicios MCP externos.' });
}
