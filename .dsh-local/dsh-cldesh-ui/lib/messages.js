import { randomUUID } from 'node:crypto';

// Construcción de mensajes (id nuevo; forma de dsh-llm createUserMessage).

/**
 * Atribución de un mensaje que inyecta este paquete. El formato de sesión v4 (host 0.2.x) rechaza
 * `kind: 'plugin'` («requires a producer-owned source kind»): el productor es el `kind`. `plugin` queda
 * como metadato propio para los detectores de este paquete.
 */
export function pluginSource(plugin) {
  return { kind: plugin, plugin };
}

function deepFreeze(value) {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

/**
 * Build one frozen user message, identical in shape to dsh-llm `createUserMessage`.
 * @param {string} text
 * @param {{kind:'user'}|{kind:'plugin', plugin:string}} [source]
 */
export function createUserMessage(text, source = { kind: 'user' }) {
  return deepFreeze(structuredClone({
    content: [{ type: 'text', text }],
    source,
    id: randomUUID(),
    role: 'user',
  }));
}
