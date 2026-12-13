// Directorio vigente de una sesión. En 0.2.x la herramienta `working_directory` lo cambia en el proyector
// `workingDirectory` del host; `session.header.cwd` es solo el directorio con el que se abrió el chat.
// Misma resolución que `dsh-extra-tools/lib/session-cwd.js` (allí la usan `read`/`write`/`multi_edit`).

/**
 * @param {any} ctx contexto Cordis (puede traer `workingDirectory` inyectado).
 * @param {any} exec ejecución de la herramienta (`exec.agent.session`).
 * @returns {string | undefined} ruta absoluta, o undefined si no se conoce.
 */
export function sessionCwd(ctx, exec) {
  const session = exec?.agent?.session;
  let service;
  try { service = ctx?.workingDirectory ?? ctx?.get?.('workingDirectory'); } catch { service = undefined; }
  if (session && typeof service?.get === 'function') {
    try {
      const value = service.get(session);
      if (typeof value === 'string' && value !== '') return value;
    } catch { /* se cae a la cabecera */ }
  }
  const header = session?.header?.cwd;
  return typeof header === 'string' && header !== '' ? header : undefined;
}
