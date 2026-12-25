// Resultados MCP del puente: forma, errores en español con la acción sugerida, y redacción de
// secretos. Ningún texto que salga del puente lleva el token de arranque ni la cookie de sesión.

export const ok = (text, structured) => ({ content: [{ type: 'text', text }], ...(structured ? { structuredContent: structured } : {}) });
export const fail = (text, structured) => ({ ...ok(text, structured), isError: true });

/**
 * Qué hacer ante cada código de error conocido. Las claves son los `code` de DshError y de
 * SessionControlError; lo que no está aquí recibe la acción por defecto.
 */
export const ERROR_ACTIONS = Object.freeze({
  offline: 'Abre DSH con el acceso directo del escritorio y vuelve a intentarlo; dsh_connection_status muestra si responde.',
  'no-token': 'Abre DSH con el acceso directo del escritorio (deja el token donde el puente lo encuentra) o define DSH_WEB_TOKEN en la configuración MCP.',
  'bad-token': 'Reinicia DSH con el acceso directo del escritorio: un arranque desde otra consola cambia el token.',
  timeout: 'DSH no terminó de responder a tiempo: vuelve a intentarlo; si se repite, consulta dsh_connection_status o pide una lectura más corta.',
  'login-unexpected': 'Revisa DSH_WEB_URL en la configuración MCP: ese puerto no es un DSH compatible.',
  'http-401': 'Reinicia DSH con el acceso directo del escritorio: la sesión del puente ya no vale.',
  'http-403': 'Reinicia DSH con el acceso directo del escritorio: la sesión del puente ya no vale.',
  'http-404': 'Comprueba el id con dsh_project_sessions: esa sesión o ese método no existen en este DSH.',
  'bad-response': 'Comprueba que DSH_WEB_URL apunte a DSH; si se repite, reinicia DSH.',
  'history-timeout': 'Vuelve a intentarlo en un momento; para una delegación usa dsh_delegation_result con su request_id.',
  'history-page-limit': 'El historial es muy largo: usa dsh_delegation_result con el request_id para leer solo ese turno.',
  'history-stalled': 'Vuelve a intentarlo; si se repite, revisa la sesión en DSH.',
  CANCEL_TIMEOUT: 'Comprueba con dsh_project_sessions si la sesión sigue trabajando antes de volver a cancelar.',
  'not-own-delegation': 'Solo puedes cancelar tus propias delegaciones; para otra sesión usa dsh_cancel con autorización.',
  'turn-superseded': 'Otro mensaje ya tomó el turno; consulta la sesión con dsh_session_read antes de decidir.',
  'session-required': 'Indica session_id (lo devolvió dsh_delegate) o usa la misma conexión que delegó.',
  'foreign-session': 'Pasa cwd con la carpeta de ese chat, o elige uno de este proyecto con dsh_project_sessions; no se envió ni se ejecutó nada.',
  'invalid-argument': 'Revisa los parámetros de la herramienta en tools/list y vuelve a llamarla; no se ejecutó nada.',
  'account-not-found': 'Consulta dsh_codex_accounts con action "status" para ver los id válidos; no se cambió la cuenta.',
  'active-sessions': 'Espera a que cierren las sesiones activas o repite con allow_while_running:true solo si la persona autorizó cambiar la cuenta global en curso.',
  'switch-cooldown': 'Espera a que venza el enfriamiento antes de volver a alternar la cuenta de suscripción.',
  'switch-unverified': 'Consulta dsh_codex_accounts con action "status" para comprobar qué cuenta quedó activa antes de seguir.',
  'codex-subscription-unavailable': 'Comprueba en Ajustes → Suscripción que el plugin de suscripción Codex esté activo y con cuentas conectadas.',
});
export const DEFAULT_ACTION = 'Si se repite, consulta dsh_connection_status y avisa a la persona; no repitas la tarea a ciegas.';

/** Error con código y acción para devolver desde una herramienta. */
export class BridgeError extends Error {
  constructor(message, code) {
    super(message);
    this.name = 'BridgeError';
    this.code = code;
  }
}

// Formas genéricas de un secreto en texto: parámetro token de una URL, «token: …», cookie de
// sesión y cabecera Bearer. Lo demás (URLs, rutas) se deja: el agente las necesita.
/** @type {Array<[RegExp, string]>} */
const GENERIC_SECRETS = [
  [/([?&#]token=)[^&\s"'<>#]+/giu, '$1[oculto]'],
  [/\b(token\s*[:=]\s*)(?!\[oculto\])[^\s,;"'<>]+/giu, '$1[oculto]'],
  [/\b(cookie\s*[:=]\s*)[^\s;"'<>]+/giu, '$1[oculto]'],
  [/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gu, '$1[oculto]'],
];

/**
 * Quita secretos de un texto: los valores exactos conocidos (token de arranque, cookie) en
 * cualquier sitio, y las formas genéricas de arriba. Un secreto de menos de 8 caracteres no se
 * busca literal: daría falsos positivos y no es un token real de DSH.
 */
export function redactSecrets(text, secrets = []) {
  let value = String(text ?? '');
  for (const secret of secrets) {
    if (typeof secret === 'string' && secret.length >= 8) value = value.split(secret).join('[oculto]');
  }
  for (const [pattern, replacement] of GENERIC_SECRETS) value = value.replace(pattern, replacement);
  return value;
}

/** El mismo filtro aplicado a todo un resultado MCP (textos y contenido estructurado). */
export function redactResult(result, secrets = []) {
  if (!result) return result;
  const known = secrets.filter((secret) => typeof secret === 'string' && secret.length >= 8);
  return JSON.parse(JSON.stringify(result, (_key, value) => (typeof value === 'string' ? redactSecrets(value, known) : value)));
}

/** Resultado de error con el mensaje saneado, el código y la acción sugerida. */
export function errorResult(error, { secrets = [], context = '', structured = {} } = {}) {
  const raw = error instanceof Error ? error.message : String(error);
  const code = typeof error?.code === 'string' && error.code ? error.code : undefined;
  const action = (code && ERROR_ACTIONS[code]) ?? DEFAULT_ACTION;
  const message = redactSecrets(raw, secrets);
  return fail(`${message}${context ? `\n${context}` : ''}\nQué hacer: ${action}`, { ...structured, ...(code ? { errorCode: code } : {}), suggestedAction: action });
}
