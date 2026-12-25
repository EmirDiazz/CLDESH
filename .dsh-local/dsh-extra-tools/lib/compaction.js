import { BasicCompactionEngine } from '@deepseek-ai/dsh-compaction-basic';
import { CONTEXT_WINDOW_EXCEEDED_CODE } from '@deepseek-ai/dsh-llm';

export const name = 'extra-tools-compaction';
export const inject = BasicCompactionEngine.inject;
export const Config = BasicCompactionEngine.Config;

/** Heuristic density shared with the host meter (fixed by dsh-token-meter). */
export const CHUNK_CHARS_PER_TOKEN = 4;
/** Fraction of the routed model's window a plain summarization may occupy. */
export const CHUNK_WINDOW_RATIO = 0.6;
/** Slack subtracted alongside the summary cap before chunking decides against it. */
export const CHUNK_SAFETY_TOKENS = 4096;

/** Precio heurístico de un mensaje, con la densidad fija del medidor del host. */
export function estimateMessageTokens(message) {
  let chars = 0;
  const seen = new Set();
  const pending = [message ?? null];
  while (pending.length) {
    const value = pending.pop();
    if (typeof value === 'string') { chars += value.length + 2; continue; }
    if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'bigint') { chars += String(value).length; continue; }
    if (value === null || value === undefined) { chars += 4; continue; }
    if (typeof value !== 'object') continue;
    // Un objeto con toJSON se serializa por ahí en JSON.stringify: se respeta sin crear el string entero.
    if (typeof value.toJSON === 'function') {
      try { pending.push(value.toJSON()); continue; } catch { chars += 2; continue; }
    }
    if (seen.has(value)) continue;
    seen.add(value);
    if (Array.isArray(value)) {
      chars += 2 + Math.max(0, value.length - 1);
      for (let i = value.length - 1; i >= 0; i--) pending.push(value[i]);
      continue;
    }
    const keys = Object.keys(value);
    chars += 2 + Math.max(0, keys.length - 1);
    for (let i = keys.length - 1; i >= 0; i--) {
      chars += keys[i].length + 3;
      pending.push(value[keys[i]]);
    }
  }
  return Math.ceil(chars / CHUNK_CHARS_PER_TOKEN) + 4;
}

/**
 * Partición greedy en orden bajo un presupuesto de tokens, a granularidad de bloque: un bloque de texto mayor que el presupuesto se trocea por rangos y el resto viaja entero.
 */
export function chunkMessages(messages, budgetTokens) {
  const units = [];
  for (const message of messages ?? []) {
    const blocks = Array.isArray(message?.content) ? message.content : [];
    if (blocks.length === 0) {
      units.push(message);
      continue;
    }
    // El mensaje pierde su sobre (role + source + replayState) al trocearlo: el
    // adaptador del proveedor lee `source.replayState` y un sobre ausente tumba
    // la petición con «Cannot read properties of undefined».
    for (const block of blocks) units.push({ ...message, content: [block] });
  }
  const sized = [];

  for (const unit of units) {
    const blocks = Array.isArray(unit?.content) ? unit.content : [];
    const block = blocks.length === 1 ? blocks[0] : null;
    if (block?.type === 'text' && typeof block.text === 'string' && estimateMessageTokens(unit) > budgetTokens) {
      const overhead = estimateMessageTokens({ ...unit, content: [{ ...block, text: '' }] });
      const charBudget = (budgetTokens - overhead) * CHUNK_CHARS_PER_TOKEN;
      if (charBudget <= 0) { sized.push(unit); continue; }
      for (let at = 0; at < block.text.length;) {
        let end = Math.min(at + charBudget, block.text.length);
        if (end < block.text.length && /[\uD800-\uDBFF]/.test(block.text[end - 1])) end--;
        sized.push({ ...unit, content: [{ ...block, text: block.text.slice(at, end) }] });
        at = end;
      }
      continue;
    }
    sized.push(unit);
  }
  const chunks = [];
  let current = [];
  let used = 0;
  for (const unit of sized) {
    const size = estimateMessageTokens(unit);
    if (current.length > 0 && used + size > budgetTokens) {
      chunks.push(current);
      current = [];
      used = 0;
    }
    current.push(unit);
    used += size;
  }
  if (current.length > 0) chunks.push(current);
  return chunks;
}

function summaryChunks(messages, budget) {
  // Una llamada y su resultado pueden caer en peticiones distintas. Solo para
  // resumir por tramos, representarlos como historial, nunca como operaciones.
  const history = messages.map(message => {
    if (message.role !== 'tool' && !message.content?.some?.(b => b.type === 'tool-call')) return message;
    const content = message.content.map(block => {
      if (block.type === 'tool-call') return { type: 'text', text: `Llamada histórica (datos): ${JSON.stringify(block)}` };
      if (message.role === 'tool' && block.type === 'text') return { type: 'text', text: `Resultado histórico ${message.toolCallId} (datos): ${block.text}` };
      return block;
    });
    return { role: 'user', source: { kind: 'user' }, content };
  });
  return chunkMessages(history, budget);
}

/** The host catches a failed automatic compaction and continues the turn. Prevent
 * repeated cap/overflow failures on the same unchanged surface and routed model. */
export class GuardedCompactionEngine extends BasicCompactionEngine {
  failedAutomatic = new WeakMap();

  async compactIfNeeded(agent, trigger, signal) {
    const session = agent.session;
    const config = session.requestHeader()?.config;
    const generation = session.surface.replaceGeneration;
    const signature = config?.provider && config?.model
      ? JSON.stringify([generation, config.provider, config.model])
      : null;
    const failed = this.failedAutomatic.get(session);
    if (failed !== undefined && failed !== signature) this.failedAutomatic.delete(session);
    // La recuperación por desborde es la última esperanza: si el proveedor ya
    // rechazó el pedido, bloquear este intento convierte un fallo recuperable en un
    // turno perdido. El host acota ese camino (máx. 1 reintento por incidente), así
    // que el overflow siempre se intenta y solo la presión entre pasos queda fijada.
    if (trigger !== 'context-overflow' && signature !== null && failed === signature) return null;

    try {
      const result = await super.compactIfNeeded(agent, trigger, signal);
      if (result !== null || session.surface.replaceGeneration !== generation) this.failedAutomatic.delete(session);
      return result;
    } catch (error) {
      // A durable replacement, model switch or cancellation must remain retryable.
      if (signature !== null && (error?.code === 'MAX_TOKENS' || error?.code === CONTEXT_WINDOW_EXCEEDED_CODE)
        && !signal?.aborted && session.surface.replaceGeneration === generation
        && session.requestHeader()?.config?.provider === config.provider
        && session.requestHeader()?.config?.model === config.model) {
        this.failedAutomatic.set(session, signature);
      }
      throw error;
    }
  }

  /**
   * Resume en tramos acotados cuando la región sola desbordaría la ventana; si cabe en una llamada, se conserva esa ruta por la caché KV del proveedor.
   */
  async summarize(input, agent, signal) {
    const messages = Array.isArray(input?.messages) ? input.messages : [];
    signal?.throwIfAborted();
    let budget = await this.chunkBudgetTokens(agent, signal) ?? Infinity;
    let retries = 4;
    const reduce = async (batch, depth) => {
      signal?.throwIfAborted();
      const total = batch.reduce((sum, m) => sum + estimateMessageTokens(m), 0);
      let chunks = total > budget ? summaryChunks(batch, budget) : [batch];
      if (chunks.length <= 1) {
        const request = chunks[0] ?? batch;
        try {
          return await super.summarize({ ...input, messages: request }, agent, signal);
        } catch (error) {
          signal?.throwIfAborted();
          if (error?.code !== CONTEXT_WINDOW_EXCEEDED_CODE || retries <= 0 || total < 128) throw error;
          const smaller = Math.floor(total / 2);
          chunks = summaryChunks(batch, smaller);
          if (chunks.length <= 1) throw error;
          retries--;
          budget = Math.min(budget, smaller);
        }
      }
      const stalled = () => Object.assign(new Error('La compactación no logra reducir el contexto.'), { code: CONTEXT_WINDOW_EXCEEDED_CODE });
      if (depth >= 12) throw stalled();
      const parts = [];
      for (const chunk of chunks) {
        const result = await reduce(chunk, depth + 1);
        parts.push(result.summary.filter(b => b.type === 'text').map(b => b.text).join('\n'));
      }
      const merged = { role: 'system', content: [{ type: 'text', text: parts.join('\n\n---\n\n') }] };
      if (estimateMessageTokens(merged) >= total) throw stalled();
      return reduce([merged], depth + 1);
    };
    return reduce(messages, 0);
  }

  /**
   * Presupuesto de entrada por llamada según la ventana de la ruta, o null si la ventana es desconocida (se conserva la llamada única sin adivinar).
   */
  async chunkBudgetTokens(agent, signal) {
    const header = agent?.session?.requestHeader?.()?.config;
    const target = header?.provider && header?.model
      ? { provider: header.provider, model: header.model }
      : (agent?.options?.provider && agent?.options?.model
        ? { provider: agent.options.provider, model: agent.options.model }
        : undefined);
    if (!target) return null;
    let info;
    try {
      info = await this.ctx.llm.resolveModelInfo(target.provider, target.model, signal);
    } catch {
      return null;
    }
    const contextWindow = info?.context?.contextWindow;
    if (!Number.isFinite(contextWindow) || contextWindow <= 0) return null;
    const summaryCap = Math.min(this.config?.maxTokens ?? 32768, Math.floor(contextWindow * 0.25));
    const budget = Math.floor(contextWindow * CHUNK_WINDOW_RATIO) - summaryCap - CHUNK_SAFETY_TOKENS;
    return budget > 0 ? budget : null;
  }
}

export default GuardedCompactionEngine;
