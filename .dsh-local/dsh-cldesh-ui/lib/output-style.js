// Estilos de salida de /output-style: el elegido se inyecta al empezar cada turno.
// Estilos de salida, como el /output-style de CLDESH: cambian cómo responde el agente, no qué herramientas
// tiene. Se eligen con el menú del comando de cliente /output-style (lib/client.js, OUTPUT_STYLE_CHOICES) y el
// elegido se inyecta al empezar cada turno (antes del recordatorio de idioma).
export const OUTPUT_STYLE_PLUGIN = 'estilo';
export const OUTPUT_STYLES = {
  predeterminado: { label: 'Predeterminado', aliases: ['default', 'normal'], summary: 'responde y trabaja como siempre', text: '' },
  explicativo: {
    label: 'Explicativo',
    aliases: ['explanatory', 'explicar'],
    summary: 'además explica las decisiones y los patrones del código',
    text: 'Estilo de salida elegido por la persona: explicativo. Haz la tarea igual que siempre y, además, explica brevemente las decisiones de implementación y los patrones de ESTE código (no teoría general) en bloques cortos «★ Por qué» de 2 o 3 puntos, antes o después de escribir código. Sin relleno: si no hay nada que valga la pena explicar, no agregues el bloque.',
  },
  aprendizaje: {
    label: 'Aprendizaje',
    aliases: ['learning', 'aprender'],
    summary: 'te deja escribir piezas chicas para aprender haciendo',
    text: 'Estilo de salida elegido por la persona: aprendizaje. Quiere aprender haciendo. En tareas de código, déjale escribir piezas chicas y con sentido (5 a 10 líneas: una decisión de diseño, un caso borde, una regla de negocio): preparas el contexto, marcas el lugar con un comentario `TODO(persona)`, le explicas qué tiene que decidir y por qué importa, y terminas el turno esperando su parte; después la revisas. Lo trivial o repetitivo lo haces tú. Explica las decisiones en bloques cortos «★ Por qué».',
  },
};

/** Nombre canónico del estilo (`explicativo`, `learning`…), o undefined. */
export function resolveOutputStyle(input) {
  const id = String(input ?? '').trim().toLowerCase();
  if (!id) return undefined;
  for (const [key, style] of Object.entries(OUTPUT_STYLES)) if (key === id || style.aliases.includes(id)) return key;
  return undefined;
}

/** Estilo guardado en los ajustes (`predeterminado` si no hay o es desconocido). */
export function outputStyleOf(scope) {
  let saved;
  try { saved = scope?.get?.()?.outputStyle; } catch { saved = undefined; }
  return resolveOutputStyle(saved) ?? 'predeterminado';
}

/** Texto a inyectar al empezar el turno, o undefined con el predeterminado. */
export function outputStyleReminder(scope) {
  return OUTPUT_STYLES[outputStyleOf(scope)].text || undefined;
}

export function describeOutputStyles(current) {
  const rows = Object.entries(OUTPUT_STYLES).map(([key, style]) => `${key === current ? '●' : '○'} ${key}: ${style.summary}`);
  return [`Estilo de salida: ${current}.`, ...rows, 'Cámbialo con /output-style <nombre>; rige desde el próximo mensaje.'].join('\n');
}
