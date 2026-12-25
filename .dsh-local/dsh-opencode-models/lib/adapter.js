// Adaptador LLM de los modelos gratuitos de OpenCode.
//
// Qué es: un adaptador de MODELO DE CHAT. OpenCode corre su propio agente y devuelve texto, así que
// estos modelos responden en el chat pero no ejecutan las herramientas de CLDESH. Para trabajo real
// (leer, editar, correr comandos) están las rutas ACP `acp_opencode_free_*`, que sí delegan a un
// agente completo. La descripción de cada modelo lo dice en el selector para que nadie se confunda.
//
// De dónde salen: se habla con el servidor local del CLI (`opencode serve`), porque el endpoint
// público de los modelos gratuitos rechaza las llamadas directas con `FreeUsageLimitError`.
import { LlmAdapter, LlmError } from '@deepseek-ai/dsh-llm';
import { lastUserText, transcriptText } from './transcript.js';

export const PROVIDER_ID = 'opencode-free';
export const PROVIDER_NAME = 'OpenCode gratis';

const DESCRIPTION = 'Modelo gratuito de OpenCode como chat: no ejecuta las herramientas de CLDESH. Para delegar trabajo usa la ruta acp_opencode_free correspondiente.';
const EFFORT_NAMES = { low: 'Bajo', medium: 'Medio', high: 'Alto', xhigh: 'Muy alto', max: 'Máximo' };
const DEFAULT_TIMEOUT_MS = 180_000;
const DEFAULT_CLEANUP_MS = 5_000;
export const CATALOG_TTL_MS = 30_000;

/** Variantes del modelo (esfuerzos de razonamiento) a partir de la entrada del catálogo vivo. */
export function effortsOf(entry) {
  const variants = Array.isArray(entry?.variants) ? entry.variants : [];
  const efforts = [];
  for (const variant of variants) {
    const id = typeof variant?.id === 'string' ? variant.id : '';
    if (id === '' || id === 'default') continue;
    if (!(id in EFFORT_NAMES)) continue;
    efforts.push({ id, name: EFFORT_NAMES[id] });
  }
  return efforts;
}

/** Un nombre estable aunque el catálogo vivo no lo traiga. */
function nameOf(entry) {
  if (typeof entry?.name === 'string' && entry.name.trim() !== '') return entry.name.trim();
  return String(entry?.id ?? '').replace(/-free$/u, '').replace(/-/gu, ' ');
}

export class OpencodeFreeAdapter extends LlmAdapter {
  #live;
  #liveAt = 0;
  #reading;
  #options;

  /**
   * @param {object} deps
   * @param {(signal?:AbortSignal)=>Promise<import('./server.js').OpencodeServer>} deps.ensureServer
   * @param {(message: string)=>void} [deps.log]
   * @param {object} [deps.options] `{ timeoutMs, cleanupTimeoutMs, catalogTtlMs, now }`
   */
  constructor({ ensureServer, log, options = {} }) {
    super();
    this.ensureServer = ensureServer;
    this.log = log;
    this.#options = options;
  }

  providerInfo(provider) {
    return { id: provider, name: PROVIDER_NAME };
  }

  async listModels(provider) {
    let live;
    try {
      live = await this.refreshCatalog();
    } catch (error) {
      this.log?.(`opencode-models: no se pudo leer el catálogo vivo: ${error?.message ?? error}`);
      return [];
    }
    return live.map((entry) => ({
      provider,
      id: entry.id,
      name: nameOf(entry),
      description: DESCRIPTION,
    }));
  }

  async resolveModel(provider, model, signal) {
    const entry = await this.#entryFor(model, signal);
    const contextWindow = Number.isInteger(entry.limit?.context) ? entry.limit.context : 0;
    const maxTokens = Number.isInteger(entry.limit?.output) ? entry.limit.output : 0;
    const efforts = effortsOf(entry);
    return {
      provider,
      id: model,
      name: nameOf(entry),
      description: DESCRIPTION,
      ...contextWindow > 0 ? { context: { contextWindow } } : {},
      ...maxTokens > 0 ? { defaultMaxTokens: maxTokens } : {},
      ...efforts.length === 0 ? {} : {
        reasoning: {
          efforts,
          defaultEffort: efforts.some((effort) => effort.id === 'max') ? 'max' : efforts[0].id,
        },
      },
    };
  }

  async #entryFor(model, signal) {
    const live = await this.refreshCatalog(signal);
    const entry = live.find((candidate) => candidate.id === model);
    if (entry === undefined) throw unavailableModel(model);
    return entry;
  }

  async refreshCatalog(signal, { force = false } = {}) {
    signal?.throwIfAborted();
    const ttlMs = Number.isFinite(this.#options.catalogTtlMs) ? this.#options.catalogTtlMs : CATALOG_TTL_MS;
    const now = typeof this.#options.now === 'function' ? this.#options.now : Date.now;
    if (!force && this.#live !== undefined && ttlMs > 0 && now() - this.#liveAt < ttlMs) {
      return this.#live;
    }
    // Una cancelación del selector no debe cancelar las otras consultas al mismo catálogo.
    this.#reading ??= (async () => {
      const server = await this.ensureServer();
      const live = await server.models(AbortSignal.timeout(5_000));
      this.#live = live;
      this.#liveAt = now();
      return live;
    })().finally(() => { this.#reading = undefined; });
    const live = await this.#reading;
    signal?.throwIfAborted();
    return live;
  }

  async liveModelIds(signal) {
    return (await this.refreshCatalog(signal)).map((entry) => entry.id);
  }

  get liveCatalog() {
    return this.#live;
  }

  stream(options) {
    return this.#run(options);
  }

  /** Una llamada = una sesión de OpenCode nueva, con su flujo SSE y su limpieza. */
  async *#run(options) {
    const model = String(options?.model ?? '');
    if (model === '') throw new LlmError('opencode-models: falta el modelo', 'INVALID_MODEL');
    const text = transcriptText(options.messages);
    if (text.trim() === '') throw new LlmError('opencode-models: la conversación llegó vacía', 'INVALID_REQUEST');

    const signal = options.signal;
    if (signal?.aborted) {
      yield { type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED', message: 'la persona detuvo la respuesta' } } };
      return;
    }
    const server = await this.ensureServer(signal);
    // El arranque en frío puede tardar hasta `startTimeoutMs`: una cancelación que cae durante esos
    // segundos tiene que cortar aquí: `addEventListener` no dispara para una señal ya abortada.
    if (signal?.aborted) {
      yield { type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED', message: 'la persona detuvo la respuesta' } } };
      return;
    }
    const effort = typeof options.reasoningEffort === 'string' ? options.reasoningEffort : undefined;

    const timeoutMs = Number.isFinite(this.#options.timeoutMs) ? this.#options.timeoutMs : DEFAULT_TIMEOUT_MS;
    const controller = new AbortController();
    const onAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener?.('abort', onAbort, { once: true });
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; controller.abort(new Error('tiempo de espera agotado')); }, timeoutMs);
    let sessionId;
    let usage;
    let finishKind = 'stop';
    let failure;
    let sawText = false;
    // Sin el final explícito, un SSE que se cierra a mitad de respuesta se tomaba como fin normal:
    // media respuesta quedaba persistida como mensaje completo.
    let sawTerminal = false;
    try {
      const entry = this.#live?.find((candidate) => candidate.id === model) ?? await this.#entryFor(model, controller.signal);
      const variant = effortsOf(entry).some((item) => item.id === effort) ? effort : undefined;
      sessionId = await server.createSession({ model, variant, title: firstLine(lastUserText(options.messages)) }, controller.signal);
      const iterator = server.events(controller.signal)[Symbol.asyncIterator]();
      try {
        // La primera línea (`server.connected`) confirma que el flujo está abierto antes del pedido.
        await iterator.next();
        await server.prompt(sessionId, text, controller.signal);
        for (;;) {
          const next = await iterator.next();
          if (next.done) break;
          const event = next.value;
          const session = event?.data?.sessionID;
          if (session !== undefined && session !== sessionId) continue;
          switch (event.type) {
            case 'session.reasoning.delta': {
              const delta = String(event.data?.delta ?? '');
              if (delta !== '') yield { type: 'reasoning-delta', index: 0, text: delta };
              break;
            }
            case 'session.text.delta': {
              const delta = String(event.data?.delta ?? '');
              if (delta !== '') {
                sawText = true;
                yield { type: 'text-delta', index: 1, text: delta };
              }
              break;
            }
            case 'session.usage.updated':
              usage = normalizeUsage(event.data?.tokens);
              break;
            case 'session.step.ended':
              finishKind = finishReason(event.data?.finish);
              sawTerminal = true;
              break;
            case 'session.execution.succeeded':
              return yield* finish();
            case 'session.execution.failed':
              failure = event.data?.error ?? event.data?.reason ?? 'la ejecución falló en OpenCode';
              sawTerminal = true;
              break;
            default:
              break;
          }
          if (failure !== undefined) break;
        }
      } finally {
        await iterator.return?.().catch(() => {});
      }
      if (failure?.type === 'provider.no-route' && /^Model unavailable:/u.test(failure.message)) throw unavailableModel(model);
      if (failure !== undefined) throw new LlmError(`opencode-models: ${typeof failure === 'string' ? failure : JSON.stringify(failure).slice(0, 300)}`, 'PROVIDER_FAILED');
      if (!sawTerminal) throw new LlmError('opencode-models: el flujo de OpenCode se cerró antes de que el modelo terminara la respuesta', 'PROVIDER_FAILED');
      yield* finish();
    } catch (error) {
      if (signal?.aborted) {
        yield { type: 'finish', reason: { kind: 'aborted', failure: { code: 'ABORTED', message: 'la persona detuvo la respuesta' } } };
        return;
      }
      if (timedOut) throw new LlmError(`opencode-models: tiempo de espera agotado (${error?.message ?? error})`, 'TIMEOUT');
      throw error instanceof LlmError ? error : new LlmError(`opencode-models: ${error?.message ?? error}`, 'PROVIDER_FAILED');
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener?.('abort', onAbort);
      if (sessionId !== undefined) {
        // Interrumpir y borrar comparten un plazo y corren juntas: en serie, un servidor que no responde
        // sumaba los dos plazos al final de una respuesta que el chat ya tenía.
        const cleanupMs = Number.isFinite(this.#options.cleanupTimeoutMs) ? this.#options.cleanupTimeoutMs : DEFAULT_CLEANUP_MS;
        const cleanupSignal = AbortSignal.timeout(cleanupMs);
        await Promise.allSettled([
          server.interrupt(sessionId, cleanupSignal).catch(() => {}),
          server.removeSession(sessionId, cleanupSignal),
        ]);
      }
    }

    async function* finish() {
      if (!sawText && finishKind === 'stop') throw new LlmError('opencode-models: el modelo no devolvió texto', 'EMPTY_RESPONSE');
      if (usage !== undefined) yield { type: 'usage', usage };
      // El tipo del host exige `failure` para `error` y para `aborted`: sin él, el bucle del agente
      // hacía `finish.failure.message` sobre undefined y tiraba TypeError en vez del error del proveedor.
      const reason = finishKind === 'error'
        ? { kind: 'error', failure: { code: 'PROVIDER_FAILED', message: 'OpenCode cerró el paso con error' } }
        : { kind: finishKind };
      yield { type: 'finish', reason };
    }
  }
}

function unavailableModel(model) {
  return new LlmError(`OpenCode no ofrece el modelo «${model}». Actualiza el catálogo y elige un modelo disponible.`, 'INVALID_MODEL');
}

/** Primera línea del pedido, para el título de la sesión de OpenCode. */
export function firstLine(text) {
  const value = typeof text === 'string' ? text.trim() : '';
  return value.split('\n')[0].slice(0, 80);
}

/** `{input, output, cache:{read,write}}` de OpenCode → uso del host. */
export function normalizeUsage(tokens) {
  const input = Number.isInteger(tokens?.input) ? tokens.input : 0;
  const output = Number.isInteger(tokens?.output) ? tokens.output : 0;
  const cacheRead = Number.isInteger(tokens?.cache?.read) ? tokens.cache.read : 0;
  const cacheWrite = Number.isInteger(tokens?.cache?.write) ? tokens.cache.write : 0;
  return {
    inputTokens: input,
    outputTokens: output,
    ...cacheRead > 0 ? { cacheReadTokens: cacheRead } : {},
    ...cacheWrite > 0 ? { cacheWriteTokens: cacheWrite } : {},
    totalTokens: input + output + cacheRead + cacheWrite,
  };
}

/** Motivo de fin de OpenCode → motivo de fin del host. */
export function finishReason(raw) {
  const value = typeof raw === 'string' ? raw : '';
  if (value === 'length' || value === 'max-tokens' || value === 'max_tokens') return 'max-tokens';
  if (value === 'error') return 'error';
  return 'stop';
}
