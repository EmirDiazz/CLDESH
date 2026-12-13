// Adaptador pi-ai del host con ids de llamada únicos dentro de la conversación.
//
// Ids repetidos (river/DeepSeek, 24/10/2026): algunas pasarelas compatibles con OpenAI arman el id con el
// contenido de la llamada (`call_0_<hash>`), así que una llamada idéntica en otro paso vuelve con el MISMO
// id. El ensamblador de la conversación del host no admite dos `tool/call` con el mismo id y el chat queda
// en blanco al recargar. El host 0.2.1 sigue sin corregirlo en `dsh-llm-pi-ai`.
//
// En 0.1.x esto era un parche pnpm sobre `node_modules`; aquí es un paquete propio que monta el plugin del
// host con un `ctx.llm` envuelto: el adaptador que se registra reescribe los ids de los fragmentos de
// llamada (`tool-call-delta` y `block-end` de tipo `tool-call`) a `<id>_<n>` cuando ya se usó, mirando el
// historial del pedido y lo ya emitido en la misma respuesta. `block-start` no lleva id.
import * as host from '@deepseek-ai/dsh-llm-pi-ai';

export const name = host.name;
export const inject = host.inject;
export const Config = host.Config;

/** Ids de llamada ya usados por mensajes del asistente en el historial del pedido. */
export function historyToolCallIds(messages) {
  const ids = new Set();
  for (const message of messages ?? []) {
    if (message?.role !== 'assistant' || !Array.isArray(message.content)) continue;
    for (const block of message.content) {
      if (block?.type === 'tool-call' && typeof block.id === 'string' && block.id !== '') ids.add(String(block.id));
    }
  }
  return ids;
}

/** `<id>` si está libre, si no `<id>_<n>`; el resultado queda marcado como usado. */
export function uniqueToolCallId(id, used) {
  if (id === '') return id;
  let candidate = id;
  for (let n = 2; used.has(candidate); n++) candidate = `${id}_${n}`;
  used.add(candidate);
  return candidate;
}

/** Reescribe los ids de un flujo de fragmentos para un pedido (`messages` = su historial). */
export async function* withUniqueToolCallIds(chunks, messages) {
  const used = historyToolCallIds(messages);
  // índice de bloque → { raw, id }: el id que se eligió al ver por primera vez la llamada de ese índice.
  const byIndex = new Map();
  const idFor = (index, raw) => {
    const known = byIndex.get(index);
    if (known !== undefined && known.raw === raw) return known.id;
    const id = uniqueToolCallId(raw, used);
    byIndex.set(index, { raw, id });
    return id;
  };
  for await (const chunk of chunks) {
    if (chunk?.type === 'tool-call-delta' && typeof chunk.id === 'string') {
      yield { ...chunk, id: idFor(chunk.index, chunk.id) };
    } else if (chunk?.type === 'block-end' && chunk.block?.type === 'tool-call' && typeof chunk.block.id === 'string') {
      yield { ...chunk, block: { ...chunk.block, id: idFor(chunk.index, chunk.block.id) } };
    } else {
      yield chunk;
    }
  }
}

/** Adaptador del host con `stream` y `prepareCall().stream` pasando por `withUniqueToolCallIds`. */
export function uniqueIdAdapter(adapter) {
  const wrapStream = (stream) => (options) => withUniqueToolCallIds(stream(options), options?.messages);
  return new Proxy(adapter, {
    get(target, key) {
      if (key === 'stream') return wrapStream((options) => target.stream(options));
      if (key === 'prepareCall') {
        return async (...args) => {
          const prepared = await target.prepareCall(...args);
          return { ...prepared, stream: wrapStream(prepared.stream) };
        };
      }
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

/** `ctx.llm` cuyo `registerAdapter` registra el adaptador con ids únicos. */
function wrapLlm(llm) {
  return new Proxy(llm, {
    get(target, key) {
      if (key === 'registerAdapter') return (providers, adapter) => target.registerAdapter(providers, uniqueIdAdapter(adapter));
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function apply(ctx, config) {
  const llm = wrapLlm(ctx.llm);
  const wrapped = new Proxy(ctx, {
    get(target, key) {
      if (key === 'llm') return llm;
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' && typeof key === 'string' && CONTEXT_METHODS.has(key) ? value.bind(target) : value;
    },
  });
  return host.apply(wrapped, config);
}

// Métodos de cordis que se llaman con `this` = contexto real (los servicios son callables y no se enlazan).
const CONTEXT_METHODS = new Set([
  'on', 'off', 'once', 'emit', 'parallel', 'serial', 'bail', 'waterfall', 'effect',
  'get', 'set', 'provide', 'inject', 'plugin', 'extend', 'isolate', 'intercept', 'accessor', 'mixin', 'alias',
]);
