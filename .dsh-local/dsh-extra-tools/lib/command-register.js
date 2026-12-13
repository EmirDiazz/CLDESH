// Registro de comandos a prueba de colisiones: el host guarda un comando por nombre y `commands.register`
// lanza si otro plugin ya lo tomó; dentro de un `ctx.effect` eso deja el comando sin registrar y sin decir
// por qué. Acá se consulta antes con `commands.find` y el fallo se avisa por el log en vez de propagarse.

const warn = (logger, message) => { try { logger?.warn?.(message); } catch { /* sin logger */ } };

/** ¿Ya hay un comando con ese nombre en esta capa? Si no se puede consultar, se deja decidir a `register`. */
export function commandTaken(ctx, name) {
  try {
    return ctx?.commands?.find?.(undefined, name) !== undefined;
  } catch {
    return false;
  }
}

/**
 * Registra un comando y devuelve su disposer (siempre una función). Si el nombre ya estaba tomado o el
 * registro falla, avisa por el log y no registra nada.
 * @param {any} ctx
 * @param {any} definition
 * @param {{ logger?: any, label?: string }} [options]
 */
export function registerCommandSafely(ctx, definition, options = {}) {
  const logger = options.logger ?? ctx?.logger;
  const label = options.label ?? `/${definition?.name}`;
  if (commandTaken(ctx, definition?.name)) {
    warn(logger, `extra-tools: ya hay un comando ${label} registrado; no se reemplaza`);
    return () => {};
  }
  try {
    const dispose = ctx.commands.register(definition);
    return typeof dispose === 'function' ? dispose : () => {};
  } catch (error) {
    warn(logger, `extra-tools: no se pudo registrar el comando ${label} (${error?.message ?? error})`);
    return () => {};
  }
}
