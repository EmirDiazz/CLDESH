// Recordatorio de idioma: si la persona escribe en español, se le recuerda al modelo en cada turno.
export const LANGUAGE_PLUGIN = 'idioma';

/** Puntaje de español y de inglés de un texto (tildes, ñ, ¿¡ y palabras frecuentes de cada uno). */
function languageScores(text) {
  const t = String(text ?? '').toLowerCase();
  const marks = (t.match(/[ñ¿¡áéíóú]/gu) ?? []).length;
  const words = (t.match(/(?<![\p{L}])(que|de|la|el|los|las|una|por|para|con|en|y|qué|cómo|también|pero|esto|eso|está|hacé|corré|probá|contame|después|si)(?![\p{L}])/gu) ?? []).length;
  const english = (t.match(/(?<![\p{L}])(the|and|to|of|is|are|with|for|this|that|please|you|it|on|what|how)(?![\p{L}])/gu) ?? []).length;
  return { spanish: marks * 2 + words, english };
}

/** Si un texto parece español. */
export function looksSpanish(text) {
  if (String(text ?? '').trim().length < 8) return false;
  const { spanish, english } = languageScores(text);
  return spanish >= 3 && spanish > english * 1.5;
}

/**
 * Los últimos mensajes de la persona, del más viejo al más nuevo, sin copiar el log.
 * `undefined` si la sesión no se puede leer evento por evento.
 */
export function recentHumanEvents(session, limit = 5) {
  if (typeof session?.eventAt !== 'function' || !Number.isSafeInteger(session.seq) || limit < 1) return undefined;
  const out = [];
  for (let seq = session.seq - 1; seq >= 0 && out.length < limit; seq--) {
    const event = session.eventAt(seq);
    if (!event) break;
    if (event.type === 'user/message' && event.data?.source?.kind === 'user') out.push(event);
  }
  return out.reverse();
}

/** Textos de los mensajes de la persona, del más nuevo al más viejo. */
export function humanTexts(events) {
  const out = [];
  for (let i = (events?.length ?? 0) - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (event?.type !== 'user/message' || event.data?.source?.kind !== 'user') continue;
    out.push((event.data.content ?? []).filter((item) => item?.type === 'text').map((item) => item.text).join('\n'));
  }
  return out;
}

/** Si la persona escribe en español: decide el último mensaje claro (uno corto, como «dale», no decide). */
export function humanWritesSpanish(events) {
  for (const text of humanTexts(events).slice(0, 5)) {
    const { spanish, english } = languageScores(text);
    if (looksSpanish(text)) return true;
    if (english >= 2 && english > spanish) return false;
  }
  return false;
}

/**
 * Recordatorio de idioma al empezar el turno, o undefined. La persona ya lo pide, pero queda en un
 * prompt largo en inglés y DeepSeek escribía en inglés las notas entre herramientas y las
 * `description` de los comandos, que se ven en la interfaz (en vivo, 3080). Va justo después del
 * mensaje de la persona, que es lo más cerca de la respuesta que se puede.
 */
export function languageReminder(events, pending = []) {
  // El mensaje nuevo de la persona todavía no está en el registro de la sesión: viaja en los mensajes
  // propuestos del paso (`claimed` del pre-step). Sin esto, en un chat nuevo no había con qué decidir.
  const proposed = (pending ?? []).filter((message) => message?.role === 'user').map((message) => ({ type: 'user/message', data: message }));
  if (!humanWritesSpanish([...(events ?? []), ...proposed])) return undefined;
  // Con la regla sola, DeepSeek igual abría en inglés la nota previa a la primera herramienta
  // («I'll search the previous chats for the port.», en vivo 24/10/2026): el ejemplo concreto ayuda.
  return 'Recordatorio: la persona escribe en español. Escribe en español todo lo que ve, desde la primera frase: la nota corta antes de cada herramienta (por ejemplo «Busco en los chats anteriores.», no «I\'ll search…»), la `description` de cada comando y el mensaje final.';
}
