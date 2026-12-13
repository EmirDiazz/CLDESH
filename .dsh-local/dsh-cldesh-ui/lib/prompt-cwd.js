// Variable de prompt `{{cwd}}`: la persona del preset empieza con «Your working directory is {{cwd}}».
// DSH 0.1.x la resolvía solo; 0.2.x registra únicamente `provider` y `model` y cualquier otra referencia
// hace fallar el turno con «unknown prompt variable». Se resuelve por agente: cada chat ve su carpeta.

export const CWD_VARIABLE = 'cwd';
const FALLBACK = '(sin carpeta de trabajo conocida)';

/** Carpeta del chat que pide el prompt, con respaldo para no romper el turno si falta. */
export function resolvePromptCwd(context) {
  const agent = context?.agent;
  const cwd = agent?.session?.header?.cwd ?? agent?.options?.cwd ?? agent?.meta?.cwd;
  return typeof cwd === 'string' && cwd.trim() ? cwd : FALLBACK;
}

/**
 * Registra `cwd` si el host todavía no la trae. Devuelve el disposer o `undefined` cuando no hacía falta
 * (host 0.1.x sin `variable()`, o una versión futura que ya la registre).
 */
export function registerCwdVariable(systemPrompt) {
  if (typeof systemPrompt?.variable !== 'function') return undefined;
  try {
    return systemPrompt.variable(CWD_VARIABLE, resolvePromptCwd);
  } catch (error) {
    if (/already registered/u.test(String(error?.message))) return undefined;
    throw error;
  }
}
