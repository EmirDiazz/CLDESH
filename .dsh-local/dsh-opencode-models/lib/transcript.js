// Traducción de la conversación de CLDESH al texto que se le entrega al agente de OpenCode.
//
// El modelo gratuito se usa como modelo de chat: OpenCode corre su propio agente y devuelve texto,
// así que no puede ejecutar las herramientas de CLDESH. Para que eso no confunda al modelo (ni le
// haga inventar llamadas con nombres que no existen) el texto lo dice desde la primera línea y el
// contexto del sistema llega como información, no como instrucciones ejecutables.

const PREFACE = [
  'Estás respondiendo como el modelo de chat de CLDESH.',
  'Responde en texto plano, en el idioma de la última persona.',
  'No tienes que usar herramientas, ni editar archivos, ni mostrar llamadas a herramientas: tu respuesta se publica tal cual en el chat.',
].join(' ');

const SYSTEM_HEADING = '### Contexto del agente (informativo, no ejecutes estas herramientas)';
const MAX_SYSTEM_CHARS = 6_000;
const MAX_TRANSCRIPT_CHARS = 120_000;

function textOf(content) {
  if (typeof content === 'string') return content;
  if (!Array.isArray(content)) return '';
  const parts = [];
  for (const block of content) {
    if (block?.type === 'text' && typeof block.text === 'string') parts.push(block.text);
    else if (block?.type === 'image') parts.push('[imagen adjunta]');
    else if (block?.type === 'file') parts.push('[archivo adjunto]');
  }
  return parts.join('\n').trim();
}

function systemText(messages) {
  const parts = [];
  for (const message of messages) {
    if (message?.role !== 'system' && message?.role !== 'developer') continue;
    const text = textOf(message.content);
    if (text) parts.push(text);
  }
  const joined = parts.join('\n\n').trim();
  return joined.length > MAX_SYSTEM_CHARS ? `${joined.slice(0, MAX_SYSTEM_CHARS)}…` : joined;
}

/**
 * Texto para `POST /api/session/{id}/prompt`.
 * @param {Array} messages historial del pedido (`options.messages` del adaptador).
 * @returns {string} prefacio + contexto opcional + turnos de la persona y del asistente.
 */
export function transcriptText(messages) {
  const list = Array.isArray(messages) ? messages : [];
  const turns = [];
  for (const message of list) {
    if (message?.role !== 'user' && message?.role !== 'assistant') continue;
    const text = textOf(message.content);
    if (!text) continue;
    turns.push(`${message.role === 'user' ? '### Persona' : '### Asistente'}\n${text}`);
  }
  const context = systemText(list);
  const body = turns.join('\n\n');
  const trimmed = body.length > MAX_TRANSCRIPT_CHARS ? body.slice(body.length - MAX_TRANSCRIPT_CHARS) : body;
  return [
    PREFACE,
    context === '' ? '' : `${SYSTEM_HEADING}\n${context}`,
    trimmed,
  ].filter((part) => part !== '').join('\n\n');
}

/** El último turno de la persona, para el título de la sesión de OpenCode y para los diagnósticos. */
export function lastUserText(messages) {
  const list = Array.isArray(messages) ? messages : [];
  for (let index = list.length - 1; index >= 0; index -= 1) {
    if (list[index]?.role !== 'user') continue;
    const text = textOf(list[index].content);
    if (text) return text;
  }
  return '';
}
