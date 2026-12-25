// Monta un plugin del host con un contexto que intercepta sus registros de herramientas.
// La definición registrada es el mismo objeto que creó el host (se ajusta en el sitio), así que
// sus hooks que comparan identidad (`tools/post-execute`, spill) siguen funcionando.

// Métodos de cordis que se llaman con `this` = contexto real. Los servicios (tools, logger, ...)
// son callables con propiedades y no se deben enlazar.
/** @type {Set<string | symbol>} */
export const CONTEXT_METHODS = new Set([
  'on', 'off', 'once', 'emit', 'parallel', 'serial', 'bail', 'waterfall', 'effect',
  'get', 'set', 'provide', 'inject', 'plugin', 'extend', 'isolate', 'intercept', 'accessor', 'mixin', 'alias',
]);

/**
 * @template {object} C
 * @param {C & { tools: { register: Function, include?: Function }, get: (name: string) => unknown }} ctx contexto real del plugin local, o un fixture estructural de pruebas.
 * @param {object} [hooks]
 * @param {(def: any, realRegister: (def: any) => any) => any} [hooks.register] Devuelve el disposer o undefined. Sin hook, registra tal cual.
 * @param {(registry: any, realInclude: (registry: any) => any) => any} [hooks.include] 0.3.x: los plugins del host registran en un `AgentToolRegistry` y lo incluyen con `ctx.tools.include(registry)`. Devuelve el registro (o un proxy) que se incluye.
 * @param {(name: string, realGet: (name: string) => any) => any} [hooks.get] Devuelve el servicio. Permite envolver servicios leídos con ctx.get.
 * @param {Record<string, unknown>} [hooks.services] `{ nombre: valor }` que reemplazan a `ctx.<nombre>`.
 * @returns {C} proxy con la misma forma observable que el contexto recibido.
 */
export function wrapContext(ctx, hooks = {}) {
  const realTools = ctx.tools;
  const realRegister = (def) => realTools.register(def);
  const tools = new Proxy(realTools, {
    get(target, key) {
      if (key === 'register') return (def) => (hooks.register ? hooks.register(def, realRegister) : realRegister(def));
      if (key === 'include') return (registry) => (hooks.include ? realTools.include(hooks.include(registry, (r) => realTools.include(r))) : realTools.include(registry));
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  const realGet = (name) => ctx.get(name);
  return new Proxy(ctx, {
    get(target, key) {
      if (key === 'tools') return tools;
      if (key === 'get' && hooks.get) return (name) => hooks.get(name, realGet);
      // Host 0.2.x: los plugins piden sus servicios con `ctx.inject([...], (child) => child.<servicio>)`,
      // un contexto hijo que se saltaría el envoltorio de `hooks.get`. Se reencaminan por el mismo hook.
      if (key === 'inject' && hooks.get) {
        const inject = Reflect.get(target, key, target);
        if (typeof inject !== 'function') return inject;
        return (deps, callback, ...rest) => {
          if (!Array.isArray(deps) || typeof callback !== 'function') return inject.call(target, deps, callback, ...rest);
          return inject.call(target, deps, (child, ...args) => callback(new Proxy(child, {
            get(inner, name) {
              if (typeof name === 'string' && deps.includes(name)) return hooks.get(name, (service) => Reflect.get(inner, service, inner));
              const value = Reflect.get(inner, name, inner);
              return typeof value === 'function' && CONTEXT_METHODS.has(name) ? value.bind(inner) : value;
            },
          }), ...args), ...rest);
        };
      }
      if (hooks.services && typeof key === 'string' && Object.hasOwn(hooks.services, key)) return hooks.services[key];
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' && CONTEXT_METHODS.has(key) ? value.bind(target) : value;
    },
  });
}

/**
 * Aplica { description, parameters: { nombre: descripción } } sobre una definición ya creada con defineTool.
 * @template {object} D
 * @param {D & { description?: unknown, parameters?: { properties?: Record<string, { description?: unknown }> } }} def
 * @param {{ description?: unknown, parameters?: Record<string, unknown> } | undefined} [override]
 * @returns {D & { description?: unknown, parameters?: { properties?: Record<string, { description?: unknown }> } }}
 */
export function overrideDefinition(def, override) {
  if (!override) return def;
  if (typeof override.description === 'string') def.description = override.description;
  for (const [param, text] of Object.entries(override.parameters ?? {})) {
    const prop = def.parameters?.properties?.[param];
    if (prop && typeof text === 'string') prop.description = text;
  }
  return def;
}
