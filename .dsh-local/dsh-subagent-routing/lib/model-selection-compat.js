// Lectura compatible de la selección de modelos de subagentes.
// 0.2.x: el servicio `subagentModelSelection` tenía `current()` y devolvía `{ enabled, allowedModels }`.
// 0.3.x: expone `allowedRoutes()` (undefined si está desactivado) y `defaultRoute()`.
import { parentAgentOptionsForDelegation as hostParentAgentOptionsForDelegation } from '@deepseek-ai/dsh-subagent';

/**
 * Ruta y opciones heredadas del padre al delegar.
 * 0.3.x: el Agent expone `model.current()` y el host combina esa selección con las opciones de creación.
 * 0.2.x: la ruta vigente era la del `requestHeader().config`; los fixtures y los agentes viejos no traen `model`.
 * @param {any} parent
 */
export function parentAgentOptionsForDelegation(parent) {
  if (typeof parent?.model?.current === 'function') return hostParentAgentOptionsForDelegation(parent);
  const { provider, model, reasoningEffort, ...created } = parent?.options ?? {};
  let config;
  try { config = parent?.session?.requestHeader?.()?.config; } catch { config = undefined; }
  return {
    ...created,
    ...(provider === undefined ? {} : { provider }),
    ...(model === undefined ? {} : { model }),
    ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
    ...(config ?? {}),
  };
}

/** @param {any} service */
export function readModelSelection(service) {
  if (!service) return { enabled: false, allowedModels: [], defaultRoute: undefined };
  if (typeof service.current === 'function') {
    let cur;
    try { cur = service.current(); } catch { cur = undefined; }
    return {
      enabled: cur?.enabled === true,
      allowedModels: Array.isArray(cur?.allowedModels) ? cur.allowedModels : [],
      defaultRoute: cur?.defaultRoute,
    };
  }
  let allowed;
  try { allowed = typeof service.allowedRoutes === 'function' ? service.allowedRoutes() : undefined; } catch { allowed = undefined; }
  let defaultRoute;
  try { defaultRoute = typeof service.defaultRoute === 'function' ? service.defaultRoute() : undefined; } catch { defaultRoute = undefined; }
  return { enabled: allowed !== undefined, allowedModels: Array.isArray(allowed) ? allowed : [], defaultRoute };
}
