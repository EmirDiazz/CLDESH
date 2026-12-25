// Transporte RPC compartido por los paneles propios: una ruta POST por operación con el sobre
// `client-request` de DSH.
//
// Antes cada paquete tenía su copia y ya habían divergido: una no normalizaba el content-type, otra
// llamaba `request.signal.throwIfAborted()` sin encadenado opcional, dos se tragaban el fallo interno
// sin dejar rastro y las tres parseaban cualquier tamaño de cuerpo. Este módulo es la única copia.
//
// Se importa por ruta relativa (`../../dsh-rpc-shared/transport.js`), el mismo patrón que ya usan
// dsh-browser, dsh-office y dsh-opencode-models: sin dependencia nueva ni `pnpm install`.

import { readBoundedBody, RequestBodyTooLarge } from './bounded-body.js';

/** Tope del cuerpo: ningún panel legítimo manda más de un MB de texto. */
export const MAX_BODY_BYTES = 1024 * 1024;

/** Cuerpo JSON con tope; `{ error: Response }` si no sirve. */
export async function readJsonBody(request, maxBytes = MAX_BODY_BYTES) {
  const tooLarge = () => ({ error: new Response(`request body too large (max ${maxBytes} bytes)`, { status: 413 }) });
  const declared = Number(request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return tooLarge();
  let text;
  try {
    if (request.body && typeof request.body.getReader === 'function') {
      text = Buffer.from(await readBoundedBody(request, maxBytes)).toString('utf8');
    } else {
      // Solicitudes sintéticas sin stream (pruebas y adaptadores): se lee el texto y se mide después.
      if (typeof request.text !== 'function') return { error: new Response('invalid JSON', { status: 400 }) };
      text = await request.text();
      if (Buffer.byteLength(text, 'utf8') > maxBytes) return tooLarge();
    }
  } catch (error) {
    if (error instanceof RequestBodyTooLarge) return tooLarge();
    return { error: new Response('invalid JSON', { status: 400 }) };
  }
  try { return { body: JSON.parse(text) }; } catch { return { error: new Response('invalid JSON', { status: 400 }) }; }
}

/** Forma mínima del sobre, sin depender del esquema del host (que puede no estar). */
export function parseEnvelope(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) return undefined;
  if (body.type !== 'client-request' || typeof body.rpcId !== 'string' || typeof body.method !== 'string') return undefined;
  return { type: body.type, rpcId: body.rpcId, method: body.method, payload: body.payload };
}

let clientRequestSchema;
try { ({ clientRequestSchema } = await import('@deepseek-ai/dsh-client-connection')); } catch (error) {
  clientRequestSchema = undefined;
  if (error?.code !== 'ERR_MODULE_NOT_FOUND') {
    console.warn(`dsh-rpc-shared: no se pudo cargar @deepseek-ai/dsh-client-connection (${error?.code ?? error?.message ?? error})`);
  }
}

/** Sobre validado con el esquema del host cuando está disponible; si no, con la forma mínima. */
export function validateRequestEnvelope(body) {
  if (clientRequestSchema && typeof clientRequestSchema.safeParse === 'function') {
    const parsed = clientRequestSchema.safeParse(body);
    return parsed.success ? parsed.data : undefined;
  }
  return parseEnvelope(body);
}

const jsonType = (request) => request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() === 'application/json';

/**
 * Handler de una ruta.
 * @param {string} endpoint
 * @param {(endpoint: string, payload: any, context?: { signal?: AbortSignal }) => any} handle
 * @param {{
 *   logger?: { warn?: (...args: any[]) => void },
 *   methodPrefix?: string,
 *   maxBodyBytes?: number,
 *   internalError?: (error?: unknown) => any,
 *   mapError?: (error: unknown) => Response | undefined,
 *   validateEnvelope?: (body: any) => any,
 *   name?: string,
 * }} [options]
 */
export function createRouteFetch(endpoint, handle, options = {}) {
  const logger = options.logger;
  const maxBodyBytes = Number.isInteger(options.maxBodyBytes) ? options.maxBodyBytes : MAX_BODY_BYTES;
  const internalError = typeof options.internalError === 'function' ? options.internalError : () => ({ ok: false, error: { code: 'internal', message: 'No se pudo completar la operación.' } });
  const method = `${options.methodPrefix ?? ''}${endpoint}`;
  return async function fetch(request) {
    if (!jsonType(request)) return new Response('content type must be application/json', { status: 415 });
    const read = await readJsonBody(request, maxBodyBytes);
    if (read.error) return read.error;
    // Algunos paneles validan con su propio predicado porque su cliente no manda todos los campos del esquema del host.
    const validate = typeof options.validateEnvelope === 'function' ? options.validateEnvelope : validateRequestEnvelope;
    const envelope = validate(read.body);
    if (!envelope || envelope.method !== method) return new Response('invalid RPC envelope', { status: 400 });
    let result;
    try {
      request.signal?.throwIfAborted?.();
      // Tercer argumento con la señal: las rutas que cancelan trabajo largo (OAuth, catálogo) la usan.
      result = await handle(endpoint, envelope.payload, { signal: request.signal });
    } catch (error) {
      // Quien necesite una respuesta propia (por ejemplo 499 de cancelación) lo dice acá.
      const mapped = typeof options.mapError === 'function' ? options.mapError(error) : undefined;
      if (mapped !== undefined) return mapped;
      // La interfaz recibe el error genérico; la causa queda en el registro.
      const message = error instanceof Error ? error.message : String(error);
      try { logger?.warn?.(`${options.name ?? 'rpc'}: ${endpoint} falló: ${message}`); } catch { /* diagnóstico no bloqueante */ }
      result = internalError(error);
    }
    return Response.json({ type: 'server-response', rpcId: envelope.rpcId, result });
  };
}

/**
 * Registra una ruta por endpoint y devuelve el disposer. Si una falla, deshace las anteriores.
 * @param {any} connection servicio `connection` del host
 * @param {{ endpoints: readonly string[], routePrefix: string, methodPrefix: string, handle: (endpoint: string, payload: any, context?: { signal?: AbortSignal }) => any, logger?: any, name?: string, internalError?: (error?: unknown) => any, mapError?: (error: unknown) => Response | undefined, validateEnvelope?: (body: any) => any, maxBodyBytes?: number }} options
 */
export function registerRoutes(connection, options) {
  const disposers = [];
  try {
    for (const endpoint of options.endpoints) {
      disposers.push(connection.fetch.register({
        path: `${options.routePrefix}${endpoint}`,
        methods: ['POST'],
        requestBody: 'buffered',
        fetch: createRouteFetch(endpoint, options.handle, {
          methodPrefix: options.methodPrefix,
          ...(options.logger === undefined ? {} : { logger: options.logger }),
          ...(options.name === undefined ? {} : { name: options.name }),
          ...(options.internalError === undefined ? {} : { internalError: options.internalError }),
          ...(options.maxBodyBytes === undefined ? {} : { maxBodyBytes: options.maxBodyBytes }),
          // Las dos opciones que el registro masivo olvidaba: sin ellas, un panel migrado perdía su
          // respuesta propia (el 499 de cancelación) y su validador de sobre, sin ningún error visible.
          ...(options.mapError === undefined ? {} : { mapError: options.mapError }),
          ...(options.validateEnvelope === undefined ? {} : { validateEnvelope: options.validateEnvelope }),
        }),
      }));
    }
  } catch (error) {
    for (const dispose of disposers.reverse()) dispose();
    throw error;
  }
  // Idempotente: se vacía la lista, así llamar dos veces al disposer no vuelve a des-registrar rutas
  // que otra instancia ya había registrado.
  return () => {
    const pending = disposers.splice(0);
    for (const dispose of pending.reverse()) {
      try { dispose(); } catch { /* ya retirado */ }
    }
  };
}
