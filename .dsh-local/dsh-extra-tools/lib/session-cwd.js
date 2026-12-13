// Directorio vigente de una sesión. En 0.2.x la herramienta `working_directory` lo cambia en el
// proyector `workingDirectory` del host, y `read`/`write`/`edit` del host resuelven contra ese valor.
// `session.header.cwd` es solo el directorio con el que se abrió el chat: usarlo hacía que `multi_edit`
// planificara sobre otro archivo después de un `working_directory cd sub`.

/**
 * @param {any} ctx contexto Cordis (puede traer `workingDirectory` inyectado).
 * @param {any} exec ejecución de la herramienta (`exec.agent.session`).
 * @returns {string | undefined} ruta absoluta, o undefined si no se conoce.
 */
export function sessionCwd(ctx, exec) {
  const projected = projectedCwd(ctx, exec);
  if (projected !== undefined) return projected;
  const header = exec?.agent?.session?.header?.cwd;
  return typeof header === 'string' && header !== '' ? header : undefined;
}

/** Solo el valor del proyector `workingDirectory` (sin caer a la cabecera), o undefined. */
export function projectedCwd(ctx, exec) {
  const session = exec?.agent?.session;
  let service;
  try { service = ctx?.workingDirectory ?? ctx?.get?.('workingDirectory'); } catch { service = undefined; }
  if (!session || typeof service?.get !== 'function') return undefined;
  try {
    const value = service.get(session);
    return typeof value === 'string' && value !== '' ? value : undefined;
  } catch { return undefined; }
}
