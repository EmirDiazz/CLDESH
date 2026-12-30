// Lista viva de modelos de un proveedor (`GET /models`), con la fecha de publicación y las capacidades
// que el descubrimiento del host descarta. El host además responde el catálogo del paquete sin tocar la
// red cuando conoce el proveedor, así que un modelo recién publicado no aparecía nunca.
import { isFreeModelId, isObject, ProvidersError } from './helpers.js';

export const LISTING_PROTOCOLS = new Set(['openai-completions', 'openai-responses', 'anthropic-messages', 'google-generative-ai']);
/** Proveedores del catálogo cuyo endpoint de lista no sale de la configuración de sus modelos. */
export const LISTING_OVERRIDES = Object.freeze({
  mistral: { baseURL: 'https://api.mistral.ai/v1', api: 'openai-completions' },
  openrouter: { baseURL: 'https://openrouter.ai/api/v1', api: 'openai-completions' },
  fireworks: { baseURL: 'https://api.fireworks.ai/inference/v1', api: 'openai-completions' },
  'vercel-ai-gateway': { baseURL: 'https://ai-gateway.vercel.sh/v1', api: 'openai-completions' },
});
/** Hosts cuya lista es pública: se consultan aunque no haya clave guardada. */
const PUBLIC_LISTING_HOSTS = new Set(['openrouter.ai']);
export const MAX_LISTED_MODELS = 5000;
const MAX_PAGE_BYTES = 8 * 1024 * 1024;
const MAX_PAGES = 10;
const MAX_MODEL_ID = 120;
const EARLIEST_RELEASE = Date.UTC(2019, 0, 1);
const NOT_CHAT = /(?:^|[/\-_.:])(?:embed|embedding|embeddings|whisper|tts|transcribe|transcription|moderation|rerank|reranker|guard|dall-e|stable-diffusion|sdxl|flux|imagen|veo|sora)(?:$|[/\-_.:0-9])/i;

const failure = (message) => new ProvidersError('discovery_failed', message);

export function isPublicListing(baseURL) {
  try {
    const url = new URL(baseURL);
    return url.protocol === 'https:' && PUBLIC_LISTING_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

function listingUrl(baseURL, api, cursor) {
  const base = String(baseURL).replace(/\/+$/, '');
  const url = api === 'anthropic-messages'
    ? new URL(`${base.endsWith('/v1') ? base.slice(0, -3) : base}/v1/models`)
    : new URL(`${base}/models`);
  if (api === 'anthropic-messages') {
    url.searchParams.set('limit', '1000');
    if (cursor) url.searchParams.set('after_id', cursor);
  } else if (api === 'google-generative-ai') {
    url.searchParams.set('pageSize', '1000');
    if (cursor) url.searchParams.set('pageToken', cursor);
  }
  return url;
}

function requestHeaders(api, apiKey, extra) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(isObject(extra) ? extra : {})) {
    if (typeof value === 'string') headers.set(name, value);
  }
  headers.set('accept', 'application/json');
  if (api === 'anthropic-messages') {
    headers.set('anthropic-version', '2023-06-01');
    if (apiKey) headers.set('x-api-key', apiKey);
  } else if (api === 'google-generative-ai') {
    if (apiKey) headers.set('x-goog-api-key', apiKey);
  } else if (apiKey) headers.set('authorization', `Bearer ${apiKey}`);
  return headers;
}

function statusMessage(status) {
  if (status === 401 || status === 403) return 'El proveedor rechazó la clave. Revísala en Proveedores.';
  if (status === 404) return 'El proveedor no publica su lista de modelos en esa dirección.';
  if (status === 429) return 'El proveedor pidió esperar por límite de uso. Vuelve a intentarlo en un momento.';
  if (status >= 300 && status < 400) return 'El proveedor redirige la consulta. Revisa la dirección base.';
  return `El proveedor respondió con el error ${status}.`;
}

/** Cuerpo como texto sin pasar del tope: la dirección la escribe la persona. */
async function readLimited(response) {
  const tooLarge = () => failure('La lista de modelos del proveedor es demasiado grande.');
  if (Number(response.headers?.get?.('content-length')) > MAX_PAGE_BYTES) throw tooLarge();
  const reader = response.body?.getReader?.();
  if (!reader) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_PAGE_BYTES) throw tooLarge();
    return text;
  }
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_PAGE_BYTES) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
}

const firstString = (...values) => values.find((value) => typeof value === 'string' && value !== '');
const firstCount = (...values) => values.find((value) => Number.isInteger(value) && value > 0);

/** Fecha de publicación en milisegundos, o `undefined` si no es creíble. */
function releaseDate(value, now) {
  let ms;
  if (typeof value === 'number' && Number.isFinite(value)) ms = value < 1e12 ? value * 1000 : value;
  else if (typeof value === 'string' && value !== '') ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value);
  return Number.isFinite(ms) && ms >= EARLIEST_RELEASE && ms <= now + 2 * 86_400_000 ? ms : undefined;
}

function modalities(raw, side) {
  const list = raw?.architecture?.[`${side}_modalities`] ?? raw?.[`${side}_modalities`] ?? raw?.modalities?.[side];
  return Array.isArray(list) && list.length > 0 ? list.filter((entry) => typeof entry === 'string') : undefined;
}

function parseEntry(raw, key, api, now) {
  const google = api === 'google-generative-ai';
  if (google && Array.isArray(raw.supportedGenerationMethods) && !raw.supportedGenerationMethods.includes('generateContent')) return undefined;
  const listedId = google ? firstString(raw.name, raw.id)?.replace(/^models\//, '') : firstString(key, raw.id, raw.name);
  const id = listedId?.trim();
  if (!id || id.length > MAX_MODEL_ID || /[\u0000-\u001f\u007f]/u.test(id)) return undefined;
  const name = firstString(raw.display_name, raw.displayName, google ? undefined : raw.name) ?? id;
  const contextWindow = firstCount(raw.context_length, raw.context_window, raw.contextWindow, raw.max_context_length, raw.max_input_tokens, raw.inputTokenLimit, raw.limit?.context);
  const maxTokens = firstCount(raw.max_output_tokens, raw.maxOutputTokens, raw.max_completion_tokens, raw.outputTokenLimit, raw.limit?.output, raw.top_provider?.max_completion_tokens, raw.maxTokens, raw.max_tokens);
  const created = releaseDate(raw.created ?? raw.created_at ?? raw.release_date, now);
  const input = modalities(raw, 'input') ?? (raw.capabilities?.vision === true ? ['text', 'image'] : undefined);
  const output = modalities(raw, 'output');
  const chat = output ? output.includes('text') : raw.capabilities?.completion_chat === false ? false : !NOT_CHAT.test(id);
  const free = isFreeModelId(id) || (raw.pricing?.prompt === '0' && raw.pricing?.completion === '0');
  return {
    id,
    name: name.slice(0, 200),
    ...(contextWindow ? { contextWindow } : {}),
    ...(maxTokens ? { maxTokens } : {}),
    ...(created ? { created } : {}),
    ...(input ? { input: input.filter((entry) => entry === 'text' || entry === 'image') } : {}),
    ...(free ? { free: true } : {}),
    chat,
  };
}

/** Una página de la lista. Acepta `data[]`, `models[]`, `models{}` y un array suelto. */
export function parseListingPage(body, api, now = Date.now()) {
  const list = Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : body?.models;
  let rows;
  if (Array.isArray(list)) rows = list.map((raw) => [undefined, raw]);
  else if (isObject(list)) rows = Object.entries(list);
  else throw failure('El proveedor no devolvió una lista de modelos.');
  const models = rows.filter(([, raw]) => isObject(raw)).map(([key, raw]) => parseEntry(raw, key, api, now)).filter(Boolean);
  let next;
  if (api === 'anthropic-messages' && body?.has_more === true && typeof body.last_id === 'string') next = body.last_id;
  else if (api === 'google-generative-ai' && typeof body?.nextPageToken === 'string') next = body.nextPageToken;
  return { models, ...(next ? { next } : {}) };
}

/** Muchas pasarelas ponen la misma fecha a todo: eso no dice qué es reciente. */
export function dropUniformDates(models) {
  const dated = models.filter((model) => model.created !== undefined);
  if (dated.length >= 3 && dated.every((model) => model.created === dated[0].created)) {
    for (const model of dated) delete model.created;
  }
  return models;
}

/**
 * Pide la lista completa al proveedor. La clave solo viaja a esa dirección: no se siguen
 * redirecciones, y ni la clave ni la respuesta cruda salen en los errores.
 */
export async function fetchListing({ baseURL, api, apiKey, headers, signal, fetchImpl = fetch, now = Date.now() }) {
  const byId = new Map();
  let cursor;
  for (let page = 0; page < MAX_PAGES && byId.size < MAX_LISTED_MODELS; page += 1) {
    let response;
    let text;
    try {
      response = await fetchImpl(listingUrl(baseURL, api, cursor), { method: 'GET', headers: requestHeaders(api, apiKey, headers), redirect: 'manual', signal });
      if (!response.ok) {
        await response.body?.cancel?.().catch(() => {});
        throw failure(statusMessage(response.status));
      }
      text = await readLimited(response);
    } catch (error) {
      if (error instanceof ProvidersError || signal?.aborted) throw error;
      throw failure('No se pudo conectar con el proveedor.');
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      throw failure('El proveedor no devolvió una lista de modelos.');
    }
    const parsed = parseListingPage(body, api, now);
    for (const model of parsed.models) if (!byId.has(model.id)) byId.set(model.id, model);
    if (!parsed.next || parsed.next === cursor) break;
    cursor = parsed.next;
  }
  return dropUniformDates([...byId.values()].slice(0, MAX_LISTED_MODELS));
}

/** Los más nuevos primero; sin fecha, al final y por nombre. */
export function newestFirst(a, b) {
  return (b.created ?? 0) - (a.created ?? 0) || a.name.localeCompare(b.name, 'es', { numeric: true, sensitivity: 'base' });
}
