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

// El log admite primero la tarea. Solo al enviar adelantamos la base, el catálogo y el snapshot iniciales,
// sin elevarlos a system ni mover actualizaciones, políticas de sesión o recordatorios finales.
function sharedPrefix(messages) {
  const [system, task, base] = messages;
  if (system?.role !== 'system' || system.source?.kind !== 'system-prompt' || task?.role !== 'user') return messages;
  const source = task.source;
  if (source?.kind !== 'user' && !(source?.kind === 'agent-message' && source.form === 'relay')) return messages;

  const meta = base?.source;
  const hasBase = base?.role === 'user' && meta?.kind === 'agent-instructions' && meta.form === 'instructions'
    && meta.baseline === true && typeof meta.baselineIdentity === 'string' && meta.baselineIdentity.length > 0 && Array.isArray(meta.changes);
  const contextIndex = hasBase ? 3 : 2;
  const context = messages[contextIndex];
  const catalog = messages[contextIndex + 1];
  const skills = catalog?.source;
  if (context?.role === 'user' && context.source?.kind === 'runtime-context' && context.source.form === 'snapshot'
      && catalog?.role === 'user' && skills?.kind === 'skill-catalog' && skills.form === 'catalog'
      && !skills.update && !skills.incomplete && Array.isArray(skills.entries)) {
    const prefix = hasBase ? [base, catalog, context] : [catalog, context];
    return messages.toSpliced(1, contextIndex + 1, ...prefix, task);
  }
  return hasBase ? messages.toSpliced(1, 2, base, task) : messages;
}

// Marca que lee `dsh-extra-tools/deferred`: solo las rutas de este adaptador recortan la lista de herramientas.
const PROJECTS_DEFERRED = Symbol.for('cldesh.projects-deferred-tools');

export function uniqueIdAdapter(adapter, getDeferredTools) {
  const wrapStream = (stream) => (options) => {
    let request = options;
    if (options && options.purpose === undefined && options.sessionId && Array.isArray(options.messages)) {
      // El reordenamiento de la base solo está medido con este modelo; la lista diferida vale para todos.
      const messages = options.model === 'deepseek-v4.1-flash-1214' ? sharedPrefix(options.messages) : options.messages;
      const tools = options.tools?.length ? getDeferredTools?.()?.project(options) ?? options.tools : options.tools;
      if (messages !== options.messages || tools !== options.tools) request = { ...options, messages, tools };
    }
    return withUniqueToolCallIds(stream(request), options?.messages);
  };
  return new Proxy(adapter, {
    get(target, key) {
      if (key === PROJECTS_DEFERRED) return getDeferredTools !== undefined;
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
function wrapLlm(llm, getDeferredTools) {
  return new Proxy(llm, {
    get(target, key) {
      if (key === 'registerAdapter') return (providers, adapter) => target.registerAdapter(providers, uniqueIdAdapter(adapter, getDeferredTools));
      const value = Reflect.get(target, key, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function apply(ctx, config) {
  const llm = wrapLlm(ctx.llm, () => ctx.get('cldeshDeferredTools'));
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
