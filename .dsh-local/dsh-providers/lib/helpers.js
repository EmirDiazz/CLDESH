import { parseEnvelope as parseSharedEnvelope } from '../../dsh-rpc-shared/transport.js';
// Constantes, errores y funciones puras de dsh-providers (sin servicios ni procesos).
export const ROUTE_PREFIX = '/api/dsh-providers/';
export const RPC_METHOD_PREFIX = 'dsh-providers/';
export const ENDPOINTS = Object.freeze([
  'accounts/status',
  'login/start',
  'login/status',
  'login/submit',
  'login/cancel',
  'logout',
  'test',
  'catalog',
  'agents/status',
  'agents/refresh',
  'agents/connect/start',
  'agents/connect/status',
  'agents/connect/submit',
  'agents/connect/cancel',
  'sources/models',
  'provider/connect-key',
  'provider/disconnect',
  'provider/refresh',
  'provider/models',
  'models/visible',
  'provider/create',
  'provider/create-account',
  'provider/delete',
  'models/meta',
  'models/targets',
  'models/discover',
  'models/add',
  'fallback/status',
  'fallback/reset-cooldowns',
]);

export const STATUS_CACHE_MS = 5_000;
export const TEST_COOLDOWN_MS = 10_000;
export const DEFAULT_TIMEOUTS = Object.freeze({
  claudeLogin: 10 * 60_000,
  codexLogin: 15 * 60_000,
  piLogin: 15 * 60_000,
  status: 20_000,
  logout: 30_000,
  test: 90_000,
});
export const MAX_META_ROUTES = 500;
export const MAX_SOURCE_MODELS = 2000;
/** Tope de modelos por proveedor que el panel lista para elegir cuáles se ven. */
export const MAX_VISIBLE_MODELS = 2000;
/** Modelos que se suman a un proveedor en una sola escritura de ajustes. */
export const MAX_ADDED_MODELS = 500;
/** Namespace de ajustes del selector de modelos (la fila `model-picker`). */
export const PICKER_SETTINGS_NS = 'model-picker';
export const MAX_OUTPUT = 256 * 1024;
export const MAX_MESSAGE = 300;

export const PI_SCOPE = 'llm-pi-ai';
export const PI_SETTINGS_NS = 'llm-pi-ai';
export const PI_OAUTH_IDS = Object.freeze(['openrouter', 'kimi-coding', 'xai', 'github-copilot']);
/**
 * pi-ai logins this panel never offers as an account card: Anthropic's subscription is blocked
 * (MESSAGES.anthropicBlocked), OpenAI's ChatGPT login is not served by the adapter and
 * `openai-codex` belongs to dsh-codex-subscription (the ChatGPT card).
 */
export const PI_OAUTH_EXCLUDED = Object.freeze(['anthropic', 'openai', 'openai-codex']);
export const ACCOUNT_IDS = Object.freeze([
  'claude-code',
  'codex',
  'chatgpt',
  ...PI_OAUTH_IDS.map((id) => `pi:${id}`),
  'anthropic-oauth',
]);
export const POPULAR = Object.freeze([
  'claude-code', 'codex', 'openai-codex', 'anthropic', 'openai', 'google', 'openrouter',
  'zenmux', 'deepseek', 'xai', 'groq', 'mistral',
]);

export const URL_ALLOWLISTS = Object.freeze({
  codex: Object.freeze(['https://auth.openai.com']),
});

export const CODEX_SUBSCRIPTION_REF = 'OPENAI_CODEX_SUBSCRIPTION_OAUTH';
export const CODEX_SUBSCRIPTION_RECORD = 'codex-subscription/accounts';

export const MESSAGES = Object.freeze({
  anthropicInfo: 'La suscripción Claude Pro/Max sólo se usa a través de Claude Code (tarjeta de arriba). Anthropic no permite usarla como modelo directo en otras herramientas.',
  anthropicStored: 'Hay una sesión de Claude Pro/Max guardada para Anthropic en Modelos. Anthropic no permite usarla fuera de Claude Code: quítala ahí y usa una clave API.',
  anthropicBlocked: 'Anthropic no permite usar Claude Pro/Max fuera de Claude Code; usa la tarjeta Claude Code o una clave API',
  orgDisabled: 'Tu organización tiene desactivado el acceso de la suscripción a Claude Code (error 403). Revisa claude.ai → Configuración, o vuelve a iniciar sesión.',
  claudeTerminal: 'Abre una terminal, ejecuta «claude auth login» e inicia sesión ahí. Después vuelve a abrir este panel.',
  claudeNotFinished: 'La ventana de Claude Code se cerró sin una sesión iniciada. Vuelve a intentarlo.',
  orgNotAllowed: 'Tu organización no permite iniciar sesión en Claude Code con esta cuenta.',
  codexModel: 'Ese modelo no está disponible para el runtime de Codex de CLDESH.',
  rateLimit: 'Límite de uso alcanzado',
  deviceDisabled: 'El inicio con código de dispositivo no está habilitado para esta cuenta; usa el inicio por navegador.',
  notLoggedIn: 'No hay sesión iniciada o la credencial no es válida.',
  notInstalled: 'No se encontró el ejecutable en este equipo.',
  timeout: 'El proveedor tardó demasiado en responder. Vuelve a intentarlo en un momento.',
  network: 'No se pudo conectar con el servicio. Revisa tu conexión.',
  generic: 'No se pudo completar. Vuelve a intentarlo; si se repite, mira el registro de CLDESH.',
  cooldown: 'Espera unos segundos antes de volver a probar.',
  busy: 'Ya hay una prueba en curso para esta cuenta.',
  piLogout: 'Desconecta este proveedor desde Modelos.',
  chatgptSettings: 'ChatGPT se conecta desde su sección de Ajustes (ChatGPT / Codex).',
});

export class ProvidersError extends Error {
  /** `extra`: campos fijos que van en `details` junto a `issues` (p. ej. `{ blocked: true }`). */
  constructor(code, message, issues = [], extra = undefined) {
    super(message);
    this.name = 'ProvidersError';
    this.code = code;
    this.issues = issues;
    if (extra !== undefined) this.extra = extra;
  }
}

export const invalid = (message, path = []) => new ProvidersError('invalid_payload', message, [{ path, message }]);

let failureRef = 0;

export function errorResult(error) {
  if (error instanceof ProvidersError) {
    return { ok: false, error: { code: error.code, message: error.message, details: { ...(error.extra ?? {}), issues: error.issues } } };
  }
  // Un fallo inesperado no dice nada útil por sí solo y el motivo real se perdía. La referencia corta
  // permite encontrar la causa completa en el registro del host sin exponer detalles internos acá.
  const ref = `f${(++failureRef).toString(36)}-${Date.now().toString(36).slice(-4)}`;
  return { ok: false, error: { code: 'internal', message: `${MESSAGES.generic} Referencia ${ref}.`, details: { issues: [], ref } } };
}

/**
 * Codes the external-agents service can raise, mapped to a fixed Spanish message. Raw CLI output
 * and provider errors never reach the browser through this table.
 */
export const SOURCE_FAILURES = Object.freeze({
  SOURCE_REQUIRED: ['invalid_payload', 'Origen no válido.'],
  CONNECTION_REQUIRED: ['invalid_payload', 'Indica la conexión de Cline.'],
  CONNECTION_NOT_ALLOWED: ['invalid_payload', '«connection» solo se acepta con Cline.'],
  PROFILE_CATALOG_UNAVAILABLE: ['unavailable', 'No se pudo leer la lista de proveedores del perfil.'],
  PROFILE_QUERY_TIMEOUT: ['timeout', 'El catálogo de proveedores del perfil no respondió a tiempo.'],
  NOT_INSTALLED: ['not_installed', 'No se encontró el CLI de este origen en este equipo.'],
  START_FAILED: ['spawn_failed', 'No se pudo iniciar el CLI de este origen.'],
  EXIT_FAILED: ['discovery_failed', 'El CLI terminó con error al listar sus modelos.'],
  CATALOG_EMPTY: ['discovery_failed', 'El CLI no devolvió ningún modelo.'],
  CATALOG_TOO_LARGE: ['discovery_failed', 'El CLI devolvió más modelos de los que se aceptan.'],
  OUTPUT_LIMIT: ['discovery_failed', 'La salida del CLI superó el límite permitido.'],
  TRANSPORT_FAILED: ['discovery_failed', 'No se pudo leer la salida del CLI.'],
  TEARDOWN_INCOMPLETE: ['discovery_failed', 'El proceso del CLI no terminó a tiempo.'],
  TEMP_OUTSIDE_ROOT: ['internal', 'No se pudo preparar un directorio temporal seguro.'],
  TIMEOUT: ['timeout', MESSAGES.timeout],
  ABORTED: ['cancelled', 'Se canceló la consulta del catálogo.'],
  INTEGRITY_UNAVAILABLE: ['discovery_failed', 'No se pudo verificar la integridad del binario de Cline.'],
  INTEGRITY_MISMATCH: ['discovery_failed', 'La integridad del binario de Cline no coincide con la versión fijada.'],
  AUTH_REQUIRED: ['needs_setup', 'Cline requiere iniciar sesión antes de enumerar sus modelos.'],
  PROVIDER_NOT_ADVERTISED: ['needs_setup', 'Cline no ofrece esta conexión en esta instalación.'],
  PROVIDER_MISMATCH: ['discovery_failed', 'Cline devolvió el catálogo de otra conexión.'],
  MODEL_CATALOG_INVALID: ['discovery_failed', 'El catálogo de Cline no es válido.'],
  MODEL_MISMATCH: ['discovery_failed', 'Cline no coincide con el modelo que declara el catálogo.'],
  PROTOCOL_INVALID: ['discovery_failed', 'Cline respondió algo que no es el protocolo esperado.'],
  REQUEST_FAILED: ['discovery_failed', 'Cline rechazó la consulta del catálogo.'],
  CLOSED: ['discovery_failed', 'Cline cerró la conexión antes de responder.'],
  REFRESH_BUSY: ['busy', 'Ya hay una comprobación de Cline en curso; espera a que termine.'],
  AGENT_REQUIRED: ['invalid_payload', 'Agente externo no válido para iniciar sesión.'],
  NO_LOGIN: ['invalid_state', 'No hay un inicio de sesión de agente esperando un código. Pulsa «Conectar» primero.'],
  NO_INPUT: ['invalid_state', 'Este inicio de sesión no espera un código: sigue las instrucciones de la página oficial.'],
  INVALID_CODE: ['invalid_payload', 'Pega el código que muestra la página de inicio de sesión.'],
  LOGIN_FAILED: ['login_failed', 'No se pudo enviar el código al CLI.'],
});

const KEY_SEGMENT = /^[a-z][a-z0-9-]*$/;
const REF_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Identical to `credentialKey` from @deepseek-ai/dsh-credentials (lib/index.js:56-59). */
export function credentialKey(scope, id) {
  for (const segment of [scope, id]) {
    if (typeof segment !== 'string' || !KEY_SEGMENT.test(segment)) {
      throw new TypeError(`credential key segment "${segment}" must match ${String(KEY_SEGMENT)}`);
    }
  }
  return `${scope}/${id}`;
}

export const isCredentialKeySegment = (value) => typeof value === 'string' && KEY_SEGMENT.test(value);
export const isCredentialRefName = (value) => typeof value === 'string' && REF_PATTERN.test(value);

/** Same derivation as dsh-client-ui-settings-models `deriveKeyRef` (client.js:920-922). */
export function deriveKeyRef(provider) {
  return `${provider.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}_API_KEY`;
}

// Alta de proveedor personalizado.

/**
 * Id de ruta válido para el ajuste y para `deriveKeyRef`: la misma regla que aplica la tarjeta de
 * Modelos (client.js:1544). La letra inicial no es cosmética: la referencia de credencial es un
 * identificador de shell y una ruta que empieza con dígito fallaría recién al guardar la clave.
 */
const ROUTE_ID_PATTERN = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

/** Protocolos que entiende el adaptador pi-ai del perfil (dsh-llm-pi-ai `api`). */
export const API_PROTOCOLS = Object.freeze(['openai-completions', 'openai-responses', 'anthropic-messages']);

export const MAX_CUSTOM_MODELS = 50;

export function validateRouteId(value) {
  if (typeof value !== 'string' || value.trim() === '') throw invalid('La ruta del proveedor es obligatoria.', ['route']);
  const route = value.trim();
  if (route.length > 64) throw invalid('La ruta no puede pasar de 64 caracteres.', ['route']);
  if (!ROUTE_ID_PATTERN.test(route)) {
    throw invalid('La ruta va en minúsculas, empieza con una letra y solo lleva letras, números y guiones (por ejemplo «acme-gateway»).', ['route']);
  }
  return route;
}

export function validateBaseUrl(value) {
  if (typeof value !== 'string' || value.trim() === '') throw invalid('La dirección base es obligatoria.', ['baseURL']);
  const raw = value.trim();
  if (raw.length > 2048) throw invalid('La dirección base es demasiado larga.', ['baseURL']);
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw invalid('La dirección base no es una URL válida (por ejemplo https://api.proveedor.com/v1).', ['baseURL']);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw invalid('La dirección base tiene que empezar con https:// o http://.', ['baseURL']);
  if (parsed.username || parsed.password) throw invalid('No pongas usuario ni contraseña en la dirección base.', ['baseURL']);
  return raw;
}

export function validateApiProtocol(value) {
  if (value === undefined || value === '') return API_PROTOCOLS[0];
  if (typeof value !== 'string' || !API_PROTOCOLS.includes(value)) {
    throw invalid(`El protocolo tiene que ser uno de: ${API_PROTOCOLS.join(', ')}.`, ['api']);
  }
  return value;
}

/** Modelos de la ruta: 1..50 identificadores de hasta 120 caracteres, sin repetir. */
export function validateModelIds(value) {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n,]/u) : [];
  const seen = new Set();
  const ids = [];
  for (const entry of raw) {
    const id = typeof entry === 'string' ? entry.trim() : typeof entry?.id === 'string' ? entry.id.trim() : '';
    if (id === '' || seen.has(id)) continue;
    if (id.length > 120 || /[\u0000-\u001f\u007f]/u.test(id)) throw invalid(`El modelo «${clip(id, 40)}» no es válido.`, ['models']);
    seen.add(id);
    ids.push(id);
  }
  if (ids.length === 0) throw invalid('Agrega al menos un modelo (el identificador que espera el proveedor).', ['models']);
  if (ids.length > MAX_CUSTOM_MODELS) throw invalid(`Como mucho ${MAX_CUSTOM_MODELS} modelos por proveedor.`, ['models']);
  return ids;
}

/**
 * Como `validateModelIds`, pero devuelve `[]` cuando no se indicó ninguno en vez de rechazar: el alta
 * de un proveedor con clave puede descubrir los modelos sola. Con algo indicado valida igual que antes.
 */
export function declaredModelIds(value) {
  const raw = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[\n,]/u) : [];
  const hasAny = raw.some((entry) => (typeof entry === 'string' ? entry.trim() : typeof entry?.id === 'string' ? entry.id.trim() : '') !== '');
  return hasAny ? validateModelIds(value) : [];
}

/** Nombre visible opcional: se recorta y no puede llevar saltos de línea. */
export function validateDisplayName(value) {
  if (value === undefined || value === null) return undefined;
  const text = String(value).trim();
  if (text === '') return undefined;
  if (text.length > 80 || /[\u0000-\u001f\u007f]/u.test(text)) throw invalid('El nombre visible no es válido (hasta 80 caracteres, sin saltos de línea).', ['displayName']);
  return text;
}

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[@-_]/g;
export function stripAnsi(text) {
  return String(text ?? '').replace(ANSI, '');
}

/** Redact secrets from any child output / error text before it can reach a log or the browser. */
export function redact(text) {
  return stripAnsi(text)
    .replace(/([?&#;](?:code|state|code_challenge|code_verifier|access_token|refresh_token|id_token|token|api_key|key)=)[^&\s#"'<>]*/gi, '$1[redactado]')
    .replace(/\bsk-[A-Za-z0-9_-]{6,}/g, 'sk-[redactado]')
    .replace(/\bey[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{2,}/g, '[redactado]')
    .replace(/\b(?:Bearer|token)\s+[A-Za-z0-9._~+/-]{12,}=*/gi, '[redactado]')
    .replace(/[A-Za-z0-9_-]{40,}/g, '[redactado]');
}

export const clip = (text, max = MAX_MESSAGE) => {
  const value = String(text ?? '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
};

/** All http(s) URLs in a block of text (ANSI stripped, trailing punctuation trimmed). */
export function extractUrls(text) {
  const out = [];
  for (const match of stripAnsi(text).matchAll(/https?:\/\/[^\s"'<>`]+/g)) {
    out.push(match[0].replace(/[).,;:!?\]]+$/u, ''));
  }
  return out;
}

/**
 * Validate one URL against an origin allowlist. `allowlist` = array of origins, or
 * 'https' to accept any https: URL (pi flows). Returns the normalized href or undefined.
 */
export function validateUrl(value, allowlist) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096) return undefined;
  let url;
  try {
    url = new URL(value);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'https:' || url.username !== '' || url.password !== '') return undefined;
  if (allowlist !== 'https' && !(Array.isArray(allowlist) && allowlist.includes(url.origin))) return undefined;
  return url.href;
}

export function firstAllowedUrl(text, allowlist) {
  for (const candidate of extractUrls(text)) {
    const ok = validateUrl(candidate, allowlist);
    if (ok !== undefined) return ok;
  }
  return undefined;
}

/** Map known failure texts to short Spanish messages. */
export function mapErrorText(text, fallback = MESSAGES.generic) {
  const value = String(text ?? '');
  if (/disabled Claude subscription access/i.test(value)) return MESSAGES.orgDisabled;
  if (/cli_auth_login_org_not_allowed/i.test(value)) return MESSAGES.orgNotAllowed;
  if (/not supported when using Codex with a ChatGPT account/i.test(value)) return MESSAGES.codexModel;
  if (/device code (?:login|auth\w*) is not enabled/i.test(value)) return MESSAGES.deviceDisabled;
  if (/rate[ _-]?limit|usage limit|too many requests|\b429\b|quota/i.test(value)) return MESSAGES.rateLimit;
  if (/ENOENT|not installed|cannot find the (?:file|path)/i.test(value)) return MESSAGES.notInstalled;
  if (/timed? ?out|ETIMEDOUT/i.test(value)) return MESSAGES.timeout;
  if (/not logged in|unauthori[sz]ed|\b401\b|invalid (?:api )?key|authentication/i.test(value)) return MESSAGES.notLoggedIn;
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ECONNRESET|network/i.test(value)) return MESSAGES.network;
  return fallback;
}

/** `claude auth status --json` → account fields (only the whitelisted keys). */
export function parseClaudeStatus(stdout, exitCode) {
  const text = stripAnsi(stdout).trim();
  let data;
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end > start) {
    try {
      data = JSON.parse(text.slice(start, end + 1));
    } catch {
      data = undefined;
    }
  }
  if (data !== undefined && typeof data === 'object' && data !== null) {
    if (data.loggedIn === true) {
      const identity = {};
      if (typeof data.email === 'string' && data.email) identity.email = data.email;
      if (typeof data.subscriptionType === 'string' && data.subscriptionType) identity.plan = data.subscriptionType;
      if (typeof data.orgName === 'string' && data.orgName) identity.org = data.orgName;
      if (typeof data.authMethod === 'string' && data.authMethod) identity.method = data.authMethod;
      return { state: 'connected', identity };
    }
    if (data.loggedIn === false) return { state: 'disconnected' };
  }
  if (/not logged in/i.test(text) || exitCode === 1) return { state: 'disconnected' };
  return { state: 'error', error: mapErrorText(text, 'No se pudo leer el estado de Claude Code.') };
}

/** `codex login status` text (stdout+stderr) → account fields. Never keeps the masked key. */
export function parseCodexStatus(text, exitCode) {
  const value = stripAnsi(text);
  if (/not logged in/i.test(value)) return { state: 'disconnected' };
  if (/logged in using chatgpt/i.test(value)) return { state: 'connected', identity: { method: 'ChatGPT' } };
  if (/logged in using an api key/i.test(value)) return { state: 'connected', identity: { method: 'Clave API' } };
  if (/logged in/i.test(value)) return { state: 'connected', identity: {} };
  if (exitCode === 1) return { state: 'disconnected' };
  return { state: 'error', error: mapErrorText(value, 'No se pudo leer el estado de Codex.') };
}

/** Parse `codex login --device-auth` output → { url?, code? }. */
export function parseCodexDevice(text) {
  const value = stripAnsi(text);
  const url = firstAllowedUrl(value, URL_ALLOWLISTS.codex);
  let code;
  const marker = value.search(/one[- ]time code|enter (?:this|the) code|user code/i);
  const tail = marker === -1 ? value : value.slice(marker);
  const withoutUrls = tail.replace(/https?:\/\/[^\s]+/g, ' ');
  const dashed = withoutUrls.match(/\b([A-Z0-9]{3,10}(?:-[A-Z0-9]{3,10})+)\b/);
  if (dashed) code = dashed[1];
  else if (marker !== -1) {
    const lines = withoutUrls.split(/\r?\n/).slice(0, 4);
    for (const line of lines) {
      const plain = line.match(/(?:^|\s)([A-Z0-9]{6,12})(?=\s|$)/);
      if (plain && /\d/.test(plain[1]) && /[A-Z]/.test(plain[1])) {
        code = plain[1];
        break;
      }
    }
  }
  return { ...(url ? { url } : {}), ...(code ? { code } : {}) };
}

/**
 * Validate a pasted login code: trimmed, 1..512 chars, `[A-Za-z0-9#._~-]`, plus `/:?=&%`
 * only when it is a pasted https redirect URL. Returns the trimmed code or throws.
 */
export function validateLoginCode(code) {
  if (typeof code !== 'string') throw invalid('El código es obligatorio.', ['code']);
  const value = code.trim();
  if (value.length < 1 || value.length > 512) throw invalid('El código debe tener entre 1 y 512 caracteres.', ['code']);
  const isUrl = /^https:\/\//i.test(value);
  const pattern = isUrl ? /^[A-Za-z0-9#._~\-/:?=&%]+$/ : /^[A-Za-z0-9#._~-]+$/;
  if (!pattern.test(value)) throw invalid('El código contiene caracteres no válidos.', ['code']);
  return value;
}

/** Answer to a pi-ai text prompt (may be blank, e.g. "GitHub Enterprise domain, blank for github.com"). */
export function validatePromptAnswer(value) {
  if (typeof value !== 'string') throw invalid('La respuesta es obligatoria.', ['code']);
  const answer = value.trim();
  // eslint-disable-next-line no-control-regex
  if (answer.length > 512 || /[\u0000-\u001f\u007f]/.test(answer)) throw invalid('La respuesta no es válida.', ['code']);
  return answer;
}

/** API key validation: 8..512 chars, no whitespace (surrounding whitespace is trimmed). */
export function validateApiKey(value) {
  if (typeof value !== 'string') throw invalid('La clave API es obligatoria.', ['apiKey']);
  const key = value.trim();
  if (key.length < 8 || key.length > 512) throw invalid('La clave API debe tener entre 8 y 512 caracteres.', ['apiKey']);
  if (/\s/.test(key)) throw invalid('La clave API no puede contener espacios.', ['apiKey']);
  return key;
}

/** `vendor/model:free`, `model-free`, `free/model`: the id itself says the route costs nothing. */
export function isFreeModelId(model) {
  return typeof model === 'string' && /(?:^|[:/_.-])free(?:$|[:/_.-])/i.test(model);
}

/** Auth-method policy table. */
export function authPolicy(provider, method) {
  if (method === 'api-key') return { policy: 'ok' };
  if (provider === 'anthropic' && method !== 'api-key') return { policy: 'blocked', note: MESSAGES.anthropicBlocked };
  if (provider === 'claude-code' || provider === 'codex') return { policy: 'ok' };
  if (provider === 'openai-codex') return { policy: 'review', note: 'OpenAI lo tolera públicamente, sin texto contractual' };
  if (provider === 'openrouter') return { policy: 'ok' };
  // El resto (github-copilot, kimi-coding, xai y cualquier otro) pide revisar sus términos.
  return { policy: 'review', note: 'Revisa los términos del proveedor' };
}

/** Child env: parent env minus /^(ANTHROPIC|CLAUDE)/ (case-insensitive on Windows). */
export function childEnv(env = process.env) {
  const out = {};
  for (const [key, value] of Object.entries(env)) {
    if (/^(ANTHROPIC|CLAUDE)/i.test(key)) continue;
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/** `claude -p … --output-format json` output → { ok, message }. */
export function parseClaudeTest(stdout, stderr, exitCode) {
  const text = stripAnsi(stdout).trim();
  let data;
  for (const line of text.split(/\r?\n/).reverse()) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('{')) continue;
    try {
      data = JSON.parse(trimmed);
      break;
    } catch { /* keep looking */ }
  }
  if (data === undefined) {
    const start = text.indexOf('{');
    if (start !== -1) {
      try { data = JSON.parse(text.slice(start)); } catch { data = undefined; }
    }
  }
  if (data && typeof data === 'object') {
    if (data.is_error === true || (data.api_error_status !== undefined && data.api_error_status !== null)) {
      const detail = `${typeof data.result === 'string' ? data.result : ''} ${String(data.api_error_status ?? '')}`;
      return { ok: false, message: mapErrorText(detail, 'Claude Code respondió con un error.') };
    }
    return { ok: true, message: 'Responde' };
  }
  if (exitCode === 0) return { ok: true, message: 'Responde' };
  return { ok: false, message: mapErrorText(`${stderr}\n${stdout}`, `Claude Code no respondió (código ${exitCode ?? '?'}).`) };
}

export function parseCodexTest(stdout, stderr, exitCode) {
  if (exitCode === 0) return { ok: true, message: 'Responde' };
  return { ok: false, message: mapErrorText(`${stderr}\n${stdout}`, `Codex no respondió (código ${exitCode ?? '?'}).`) };
}

/** Mismo sobre que el resto de los paneles: una sola implementación (). */
export const parseEnvelope = parseSharedEnvelope;

export const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
export const payloadObject = (payload) => {
  if (payload === undefined || payload === null) return {};
  if (!isObject(payload)) throw invalid('El cuerpo de la petición debe ser un objeto.');
  return payload;
};
export const requireString = (payload, key, max = 128) => {
  const value = payload[key];
  if (typeof value !== 'string' || value.length === 0 || value.length > max) throw invalid(`Falta "${key}".`, [key]);
  return value;
};

/** Resultado de `fn`, o undefined si lanza: para servicios opcionales del host. */
export async function safe(fn) {
  try {
    return await fn();
  } catch {
    return undefined;
  }
}

export function delay(ms) {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    if (ms > 0) timer.unref?.();
  });
}
