/** Declared external-agent metadata carried by the native prompt rpcId. */
const LIMITS = Object.freeze({ client: 80, app: 80, agent: 80, provider: 80, model: 120 });
const FIELDS = Object.keys(LIMITS);
const CONTROL = /\p{C}/u;
const SECRET_LIKE = /(?:api[-_ ]?key|access[-_ ]?token|refresh[-_ ]?token|password|secret)\s*[:=]|\bsk-[A-Za-z0-9_-]{20,}\b|\bya29\.[A-Za-z0-9_-]{20,}/iu;
const PREFIX = 'dsh-ext:v2:';

export function normalizeAgentIdentity(value) {
  if (value === undefined || value === null) return {};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('La identidad declarada debe ser un objeto.');
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new TypeError('La identidad declarada debe ser un objeto simple.');
  for (const key of Object.keys(value)) if (!FIELDS.includes(key)) throw new TypeError('La identidad contiene un campo no admitido.');
  const result = Object.create(null);
  for (const key of FIELDS) {
    if (!Object.hasOwn(value, key) || value[key] === undefined || value[key] === null || value[key] === '') continue;
    if (typeof value[key] !== 'string') throw new TypeError(`${key} debe ser texto.`);
    const clean = value[key].trim();
    if (!clean) continue;
    if (clean.length > LIMITS[key]) throw new TypeError(`${key} supera ${LIMITS[key]} caracteres.`);
    if (CONTROL.test(clean)) throw new TypeError(`${key} contiene caracteres de control.`);
    if (SECRET_LIKE.test(clean)) throw new TypeError(`${key} parece contener un secreto; proporciona solo el nombre declarado.`);
    result[key] = clean;
  }
  return result;
}

export function externalRequestIdV2(requestId, identity = {}, mode = 'task') {
  if (typeof requestId !== 'string' || !requestId) throw new TypeError('Falta el id de solicitud.');
  if (!['task', 'context'].includes(mode)) throw new TypeError('Modo de identidad externa inválido.');
  const meta = normalizeAgentIdentity(identity);
  meta.mode = mode;
  const json = JSON.stringify(meta);
  if (json.length > 512) throw new TypeError('La metadata de identidad supera 512 caracteres.');
  const encoded = encodeURIComponent(json);
  if (encoded.length > 1536 || requestId.length + PREFIX.length + encoded.length + 1 > 2048) throw new TypeError('El rpcId supera el máximo de 2048 caracteres.');
  return `${PREFIX}${encoded}:${requestId}`;
}

export function parseExternalRequestId(value) {
  if (typeof value !== 'string') return undefined;
  if (value.startsWith(PREFIX)) {
    const split = value.indexOf(':', PREFIX.length);
    if (split < 0) return undefined;
    try {
      const encoded = value.slice(PREFIX.length, split);
      if (value.length > 2048 || encoded.length > 1536 || decodeURIComponent(encoded).length > 512) return undefined;
      const raw = JSON.parse(decodeURIComponent(encoded));
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
      for (const key of Object.keys(raw)) if (![...FIELDS, 'mode'].includes(key)) return undefined;
      const mode = raw.mode;
      if (!['task', 'context'].includes(mode)) return undefined;
      const identity = normalizeAgentIdentity(Object.fromEntries(FIELDS.filter((key) => Object.hasOwn(raw, key)).map((key) => [key, raw[key]])));
      return { kind: 'external-agent', version: 2, ...identity, mode, requestId: value.slice(split + 1) };
    } catch { return undefined; }
  }

  const legacyPrefix = 'dsh-ext:v1:';
  if (!value.startsWith(legacyPrefix)) return undefined;
  const separator = value.indexOf(':', legacyPrefix.length);
  const modeSeparator = separator < 0 ? -1 : value.indexOf(':', separator + 1);
  if (separator < 0 || modeSeparator < 0) return undefined;
  try {
    const name = decodeURIComponent(value.slice(legacyPrefix.length, separator));
    if (name.length > LIMITS.agent || CONTROL.test(name)) return undefined;
    const mode = value.slice(separator + 1, modeSeparator);
    if (!['task', 'context'].includes(mode)) return undefined;
    return { kind: 'external-agent', version: 1, ...(name ? { agent: name } : {}), mode, requestId: value.slice(modeSeparator + 1) };
  } catch { return undefined; }
}

export const AGENT_IDENTITY_LIMITS = LIMITS;
