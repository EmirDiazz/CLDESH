// Título de las sesiones que el host nunca titula.
//
// El título del host sale solo de un `user/message` con `source.kind === 'user'` (y solo si la
// sesión no es hija de otra): `sessionTitleUserMessageOf` en @deepseek-ai/dsh-session-title. Una
// sesión que arranca con `/goal` recibe su pedido como `source: 'goal'`, y las que abre otro chat
// (`start_session`) o un subagente reciben `agent-message`/`subagent-settled`; esas sesiones se
// quedan con «Sin título» hasta que la persona escribe un mensaje normal (visto en la instancia
// viva: una sesión con `/goal` quedó sin título 4 h y lo recibió recién cuando la persona tipeó).
//
// Acá se genera el título que falta: en el primer `request/header` de la sesión, con el pedido
// real (el objetivo de `/goal`, el mensaje de otro chat, la tarea recibida) y el modelo de la
// sesión. Si el modelo no responde o devuelve algo inservible, quedan las primeras palabras del
// pedido. Las sesiones que empiezan con un mensaje de la persona quedan para el host tal cual.
//
// No se usa `executeSessionTitleLlm`: ese helper registra un `session/title-llm-request` con los
// `messageSeqs` que recibe, y el validador del formato v4 exige que cada seq cite un
// `user/message` humano previo (`source.kind === 'user'`). El pedido tardío (`goal`,
// `agent-message`, …) nunca es humano, así que registrarlo corrompe el log y la sesión deja de
// cargar al recargar (`SessionFormatError: … messageSeqs must cite distinct earlier human
// user/message events`, visto tras un `/restart`, 10/11/2026). Acá la llamada al modelo va por
// `ctx.llm` directo, sin registrar nada en el log, y el título se guarda con `rename`, que sí es
// válido para un título de usuario (`session/title` con `messageSeqs: []`).
import { resolveSessionTitleLlmConfig } from '@deepseek-ai/dsh-session-title-llm';
import { SessionTitleProviderId, fallbackSessionTitle } from '@deepseek-ai/dsh-session-title';
import { BlockAssembler, createUserMessage } from '@deepseek-ai/dsh-llm';
import { cleanModelTitle, looksEnglishTitle, looksSpanish, SPANISH_TITLE_HINT } from './title-text.js';

/**
 * Identidad histórica del pedido auxiliar. Ya no se registra nada en el log de la sesión con
 * ella (la llamada va por `ctx.llm` directo); se exporta solo para no romper a quien la importaba.
 */
export const LATE_PROVIDER_ID = SessionTitleProviderId('extra-tools-title-late');

/** Fuentes que no son el pedido: la persona (`user`), el andamiaje y los avisos de la maquinaria. */
const NOT_THE_TASK = new Set([
  'user',
  'agent-instructions',
  'runtime-context',
  'skill-catalog',
  'learnings',
  'system',
  'system-reminder',
  'user-approval',
  'subagent-settled',
  'tool-result',
]);

export const LATE_SYSTEM_PROMPT = [
  'Escribe el título de una sesión de un asistente de programación a partir del pedido que recibió.',
  'Devuelve solo el título en una línea, en texto plano, sin comillas, sin prefijo, sin explicación, sin Markdown y sin código.',
  'Resume la tarea en 3 a 6 palabras; no copies el comienzo del pedido ni nombres de herramientas.',
  'Usa el idioma del pedido: si el pedido está en inglés, el título va en inglés.',
].join('\n');

/** Texto de los bloques de un `user/message`; `''` cuando no hay texto (solo adjuntos). */
export function messageText(event) {
  const content = event?.data?.content;
  if (!Array.isArray(content)) return '';
  return content.filter((block) => block?.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('\n').trim();
}

/**
 * Pedido que el host no va a titular, mirando el log de la sesión.
 * @returns `{ kind, text, seq }` con el pedido; `{ host: true }` si la persona ya escribió y el
 *   host se encarga; `undefined` mientras no haya nada que titular.
 */
export function taskTextOf(events) {
  let goal;
  let other;
  for (const event of events ?? []) {
    if (event?.type !== 'user/message') continue;
    const kind = event.data?.source?.kind ?? 'user';
    const text = messageText(event);
    if (!text) continue;
    if (kind === 'user') return { host: true };
    if (NOT_THE_TASK.has(kind)) continue;
    const candidate = { kind, text, seq: event.seq };
    if (kind === 'goal') goal = goal ?? candidate;
    else other = other ?? candidate;
  }
  return goal ?? other;
}

/**
 * Igual que `taskTextOf`, pero sin copiar el log: lee evento por evento y se detiene
 * cuando la persona ya escribió (titula el host) o al terminar los que hay.
 */
export function taskTextFromSession(session) {
  if (typeof session?.eventAt === 'function' && Number.isSafeInteger(session.seq)) {
    const slice = [];
    for (let seq = 0; seq < session.seq; seq++) {
      const event = session.eventAt(seq);
      if (!event) break;
      if (event.type !== 'user/message') continue;
      slice.push(event);
      if (taskTextOf(slice)?.host === true) return { host: true };
    }
    return taskTextOf(slice);
  }
  const events = typeof session?.snapshotEvents === 'function' ? session.snapshotEvents() : [];
  return taskTextOf(events);
}

/** Recorta un texto a un máximo de bytes sin partir un carácter. */
export function cutToBytes(text, maxBytes) {
  const value = String(text ?? '');
  if (Buffer.byteLength(value, 'utf8') <= maxBytes) return value;
  let out = '';
  let bytes = 0;
  for (const character of value) {
    const size = Buffer.byteLength(character, 'utf8');
    if (bytes + size > maxBytes) break;
    out += character;
    bytes += size;
  }
  return out;
}

/** Texto que ve el modelo: el pedido rotulado (y la nota de idioma cuando corresponde). */
export function frameTask(task, maxInputBytes = 4096) {
  const label = task.kind === 'goal' ? 'Objetivo que la persona marcó con /goal' : `Pedido recibido por esta sesión (${task.kind})`;
  const room = Math.max(200, maxInputBytes - 400);
  const note = looksSpanish(task.text) ? SPANISH_TITLE_HINT : '';
  return `Título para esta sesión, a partir de este pedido.\n${label}:\n${cutToBytes(task.text, room)}${note}`;
}

/** Primeras palabras del pedido, limpias de etiquetas: el título cuando el modelo no sirve. */
export function firstWordsTitle(text, maxWords = 8, maxBytes = 96) {
  const clean = String(text ?? '').replace(/<[^<>\n]{1,120}>/gu, ' ').replace(/\s+/gu, ' ').trim();
  if (!clean) return '';
  return fallbackSessionTitle(clean, maxWords, maxBytes);
}

/** Título a partir de los bloques de la respuesta del modelo, o `''`. */
export function titleFromBlocks(blocks) {
  const text = (blocks ?? []).filter((block) => block?.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('\n');
  const line = text.split(/\r?\n/u).map((part) => part.trim()).find((part) => part.length > 0) ?? '';
  return cleanModelTitle(line);
}

/** Controles de ejecución del título a partir de la configuración de la fila. */
export function lateTitleConfig(config) {
  const source = config ?? {};
  return resolveSessionTitleLlmConfig({
    maxInputBytes: source.maxInputBytes,
    maxOutputTokens: source.maxOutputTokens,
    timeoutMs: source.timeoutMs,
    ...source.provider !== undefined && source.model !== undefined ? { provider: source.provider, model: source.model } : {},
  });
}

const selectReasoningEffort = (model) => model?.reasoning?.efforts?.[0]?.id;

/**
 * Llama al modelo para el título tardío por `ctx.llm`, sin registrar ningún evento en la sesión.
 * El pedido no es un mensaje humano, así que `executeSessionTitleLlm` no puede usarse (registraría
 * un `session/title-llm-request` inválido y corrompería el log).
 */
async function callTitleModel(ctx, resolved, route, session, system, input) {
  const inputBytes = Buffer.byteLength(input, 'utf8');
  if (inputBytes > resolved.maxInputBytes) throw new Error(`extra-tools-title: el pedido es ${inputBytes} bytes, supera maxInputBytes ${resolved.maxInputBytes}`);
  if (route?.provider === undefined || route?.model === undefined) throw new Error('extra-tools-title: no hay ruta para titular');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error('extra-tools-title: tiempo agotado')), resolved.timeoutMs);
  try {
    const call = await ctx.llm.prepareCall(
      { provider: route.provider, model: route.model, maxTokens: resolved.maxOutputTokens },
      controller.signal,
      (controls, model) => {
        const effort = selectReasoningEffort(model);
        return { ...controls, ...(effort === undefined ? {} : { reasoningEffort: effort }) };
      },
    );
    const messages = [createUserMessage({ content: [{ type: 'text', text: input }], source: { kind: 'dsh-session-title-llm' } })];
    const options = { ...call.config, messages, system, sessionId: session?.id, purpose: 'session-title', signal: controller.signal };
    const assembler = new BlockAssembler();
    for await (const chunk of call.stream(options)) {
      controller.signal.throwIfAborted();
      assembler.push(chunk);
    }
    controller.signal.throwIfAborted();
    const finish = assembler.finish;
    if (finish?.kind === 'error' || finish?.kind === 'aborted') throw new Error(finish.failure?.message ?? 'extra-tools-title: el modelo no terminó');
    return { blocks: assembler.blocks(), finish };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Genera y guarda el título que el host no genera.
 * @param ctx - contexto con `sessionTitle`, `llm` y el registro de eventos de sesión.
 * @param config - configuración de la fila (`maxInputBytes`, `maxOutputTokens`, `timeoutMs`, ruta opcional).
 * @returns el disposer de la escucha.
 */
export function registerLateTitles(ctx, config) {
  const resolved = lateTitleConfig(config);
  const tried = new WeakSet();
  const warn = (message) => ctx.logger?.warn?.(message);

  const save = async (session, task, route) => {
    let title = '';
    const effectiveRoute = resolved.provider !== undefined && resolved.model !== undefined
      ? { provider: resolved.provider, model: resolved.model }
      : route;
    if (effectiveRoute?.provider !== undefined && effectiveRoute?.model !== undefined) {
      try {
        const response = await callTitleModel(ctx, resolved, effectiveRoute, session, LATE_SYSTEM_PROMPT, frameTask(task, resolved.maxInputBytes));
        if (response?.finish?.kind === 'stop') title = titleFromBlocks(response.blocks);
      } catch (error) {
        warn(`extra-tools-title: no se pudo titular la sesión "${session.id}": ${String(error)}`);
      }
    }
    if (title && looksSpanish(task.text) && looksEnglishTitle(title)) title = '';
    if (!title) title = firstWordsTitle(task.text);
    if (!title) return;
    try {
      ctx.sessionTitle.rename(session, title);
    } catch (error) {
      warn(`extra-tools-title: no se pudo guardar el título de la sesión "${session.id}": ${String(error)}`);
    }
  };

  const consider = (session, header) => {
    if (session === undefined || tried.has(session)) return;
    // Los hijos de subagente no se listan en la barra: no gastan una llamada.
    if (session.header?.parentSession !== undefined) {
      tried.add(session);
      return;
    }
    if (ctx.sessionTitle.get(session) !== undefined) {
      tried.add(session);
      return;
    }
    const task = taskTextFromSession(session);
    if (task === undefined) return;
    tried.add(session);
    if (task.host === true) return;
    void save(session, task, header?.config);
  };

  return ctx.on('session/event', (session, event) => {
    if (event?.type !== 'request/header') return;
    try {
      consider(session, event.data?.header);
    } catch (error) {
      warn(`extra-tools-title: no se pudo revisar el título de la sesión: ${String(error)}`);
    }
  });
}
