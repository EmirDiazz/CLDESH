// dsh-opencode-models: los modelos gratuitos de OpenCode como modelos de chat de CLDESH.
//
// Antes, OpenCode solo existía como subagente ACP (`acp_opencode_free*`). Esto agrega el proveedor
// «OpenCode gratis» al catálogo de modelos, así que aparece en el selector de modelos junto a los
// demás y su catálogo se puede actualizar como cualquier otro.
//
// El servidor del CLI se arranca una vez, en una carpeta de trabajo privada, y se apaga con el
// host. No lee ni escribe credenciales de DSH: la autenticación es la que ya tiene el CLI.
import z from '@deepseek-ai/schemastery';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { resolveOpencodeCommand } from '../../dsh-external-agents/lib/sources.js';
import { OpencodeFreeAdapter, PROVIDER_ID } from './adapter.js';
import { defaultWorkDir, OpencodeServer } from './server.js';

export { OpencodeFreeAdapter, PROVIDER_ID, effortsOf, finishReason, normalizeUsage } from './adapter.js';
export { OpencodeServer, defaultWorkDir, parseServerBanner } from './server.js';
export { transcriptText, lastUserText } from './transcript.js';

export const name = 'dsh-opencode-models';
export const inject = ['llm'];
export const Config = z.object({
  command: z.string().description('Ruta a opencode.exe. Vacío: se busca en DSH_OPENCODE_BIN, la instalación global de npm y el PATH.'),
  timeoutMs: z.number().min(1000).default(180000).description('Tope de una respuesta completa.'),
  startTimeoutMs: z.number().min(1000).default(30000).description('Tope para que arranque el servidor del CLI.'),
});

export const DISPOSED_MESSAGE = 'opencode-models: el plugin ya se liberó';

/**
 * Un solo servidor compartido, con el arranque en vuelo reutilizado. Si el proceso murió o el
 * transporte se rompió, el pedido siguiente arranca otro en vez de dejar el proveedor inservible
 * hasta reiniciar CLDESH.
 */
export function createServerPool({ start, workDir, resolveCommand, startTimeoutMs = 30_000, log = () => {} }) {
  let server;
  let starting;
  let disposed = false;

  const retire = (value) => { try { value?.stop?.(); } catch { /* ya cerrado */ } };

  const ensure = () => {
    if (disposed) return Promise.reject(new Error(DISPOSED_MESSAGE));
    if (server !== undefined) {
      // Un doble sin `usable()` se acepta: el contrato lo cumple OpencodeServer.
      if (typeof server.usable !== 'function' || server.usable()) return Promise.resolve(server);
      retire(server);
      server = undefined;
    }
    if (starting !== undefined) return starting;
    starting = start({ command: resolveCommand(), workDir, timeoutMs: startTimeoutMs, log })
      .then((started) => {
        if (disposed) {
          retire(started);
          throw new Error(DISPOSED_MESSAGE);
        }
        server = started;
        started?.child?.once?.('exit', () => { if (server === started) server = undefined; });
        return started;
      })
      .finally(() => { starting = undefined; });
    return starting;
  };

  return {
    ensure,
    current: () => server,
    dispose: () => {
      disposed = true;
      retire(server);
      server = undefined;
      starting = undefined;
    },
  };
}

export function apply(ctx, config) {
  const options = config ?? {};
  const log = (message) => ctx.logger?.info?.(message);
  const home = process.env.DSH_HOME && process.env.DSH_HOME !== '' ? process.env.DSH_HOME : join(homedir(), '.dsh');
  const workDir = options.workDir ?? defaultWorkDir(home);

  const pool = createServerPool({
    start: OpencodeServer.start,
    workDir,
    log,
    resolveCommand: () => resolveCommand(options.command),
    startTimeoutMs: Number.isFinite(options.startTimeoutMs) ? options.startTimeoutMs : 30_000,
  });

  const adapter = new OpencodeFreeAdapter({
    ensureServer: pool.ensure,
    log,
    options: { timeoutMs: Number.isFinite(options.timeoutMs) ? options.timeoutMs : 180_000 },
  });

  const registration = ctx.llm.registerAdapter([PROVIDER_ID], adapter);
  ctx.effect(() => () => pool.dispose());

  // Superficie para el resto del perfil (y para las pruebas): refrescar el catálogo y consultar
  // qué modelos anunció el servidor la última vez.
  ctx.provide('opencodeModels', {
    provider: PROVIDER_ID,
    refresh: () => adapter.refreshCatalog(undefined),
    modelIds: () => adapter.liveModelIds(undefined),
    catalog: () => adapter.liveCatalog,
    server: () => pool.current(),
    registration,
  });

  // Ruta que usa «Actualizar catálogo» del selector: arranca el servidor si hace falta, lee el
  // catálogo vivo y lo devuelve. Sin esto el botón solo releía una lista que no había cambiado.
  ctx.inject(['connection'], (cctx) => {
    cctx.effect(() => cctx.connection.fetch.register({
      path: REFRESH_PATH,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: (request) => handleRefresh(request, adapter),
    }));
  });
}

export const REFRESH_PATH = '/api/dsh-opencode-models/refresh';

/**
 * Tope del cuerpo de la ruta de refresco. El sobre RPC es un JSON diminuto (`type`, `rpcId`,
 * `method`); 64 KiB deja sitio de sobra y evita que un POST gigante se bufferice entero en memoria
 * antes de mirar si el JSON era válido.
 */
export const MAX_REFRESH_BODY_BYTES = 64 * 1024;

/**
 * Lee el cuerpo como texto sin pasar del tope. `content-length` se mira primero porque es gratis; si
 * no viene (o miente), se lee por trozos y se corta en cuanto se pasa, sin esperar al final.
 * @param {Request} request
 * @param {number} [maxBytes]
 * @returns {Promise<{tooLarge: true} | {text: string}>}
 */
export async function readBoundedBody(request, maxBytes = MAX_REFRESH_BODY_BYTES) {
  const declared = Number(request?.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) return { tooLarge: true };
  const stream = request?.body;
  if (!stream || typeof stream.getReader !== 'function') {
    const text = await request.text();
    return Buffer.byteLength(text, 'utf8') > maxBytes ? { tooLarge: true } : { text };
  }
  const reader = stream.getReader();
  const chunks = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value?.byteLength ?? 0;
      if (total > maxBytes) {
        try { await reader.cancel(); } catch { /* el tope ya decidió */ }
        return { tooLarge: true };
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    try { reader.releaseLock?.(); } catch { /* ya liberado */ }
  }
  return { text: Buffer.concat(chunks).toString('utf8') };
}

/** Envoltura RPC del host: `{type:'client-request', rpcId, method, payload}` → `server-response`. */
export async function handleRefresh(request, adapter) {
  if (request?.headers?.get?.('content-type')?.split(';')[0] !== 'application/json') return new Response('Expected JSON', { status: 415 });
  let body;
  const read = await readBoundedBody(request);
  if (read.tooLarge === true) return new Response('Payload too large', { status: 413 });
  try { body = JSON.parse(read.text); } catch { return new Response('Invalid JSON', { status: 400 }); }
  if (body?.type !== 'client-request' || typeof body.rpcId !== 'string' || body.method !== REFRESH_PATH.slice('/api/'.length)) return new Response('Invalid RPC envelope', { status: 400 });
  let result;
  try {
    request.signal?.throwIfAborted?.();
    const models = await adapter.refreshCatalog(request.signal);
    // `undefined` es «no se pudo leer», no «no hay modelos»: anunciarlo como éxito con cero modelos
    // dejaba el selector diciendo «catálogo actualizado» sobre una lectura que nunca ocurrió.
    if (!Array.isArray(models)) {
      result = { ok: false, error: { code: 'OPENCODE_CATALOG_UNAVAILABLE', message: 'El servidor de OpenCode no devolvió un catálogo.' } };
    } else {
      result = { ok: true, value: { models: models.map((entry) => entry.id) } };
    }
  } catch (error) {
    result = { ok: false, error: { code: 'OPENCODE_CATALOG_UNAVAILABLE', message: String(error?.message ?? error).slice(0, 300) } };
  }
  return Response.json({ type: 'server-response', rpcId: body.rpcId, result });
}

/** La ruta explícita, o la búsqueda del catálogo de orígenes del perfil. */
function resolveCommand(configured) {
  const trimmed = typeof configured === 'string' ? configured.trim() : '';
  if (trimmed !== '') return trimmed;
  return resolveOpencodeCommand({ env: process.env });
}
