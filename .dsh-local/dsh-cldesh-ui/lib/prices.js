// Tabla de precios editable: USD por millón de tokens (entrada / salida).
//
// Se busca por id de modelo exacto o por el prefijo más largo (p. ej. "claude-sonnet" cubre
// "claude-sonnet-4-5"). Solo hay entradas para modelos con precio público conocido; los demás
// (gpt-5.6-luna, gemini-4-argon, DeepSeek, ...) se muestran solo con tokens hasta que añadas su precio.
// Dos formas de editarla sin tocar el código:
//   1. Aquí (y copiar el mismo valor en DEFAULT_PRICES de lib/client.js; una prueba las compara).
//   2. En el ajuste `prices` del namespace `claude-ui`:  { "<modelo>": { input: 1.25, output: 10 } }
//      (se superpone a esta tabla; no requiere reiniciar el código, solo el ajuste).
export const PRICES = {
  // Vacía a propósito: solo precios verificados. La búsqueda por prefijo aplicaría un precio de un
  // modelo a sus versiones posteriores (p. ej. Opus 5 a Opus 5.5), así que no se incluyen supuestos.
};

export function priceFor(model, custom) {
  if (typeof model !== 'string' || model === '') return undefined;
  const table = new Map();
  for (const source of [PRICES, custom && typeof custom === 'object' ? custom : {}]) {
    // La clave se normaliza igual que al guardarla: sin espacios ni mayúsculas. Antes, una clave
    // escrita a mano con espacios se guardaba pero nunca coincidía con ningún modelo.
    for (const [key, value] of Object.entries(source)) {
      const id = key.trim().toLowerCase();
      if (id) table.set(id, value);
    }
  }
  const id = model.trim().toLowerCase();
  let best;
  for (const key of table.keys()) {
    if ((id === key || id.startsWith(key)) && (best === undefined || key.length > best.length)) best = key;
  }
  const entry = best === undefined ? undefined : table.get(best);
  const validRate = (value) => typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (!entry || !validRate(entry.input) || !validRate(entry.output)) return undefined;
  // Las tarifas de caché son opcionales; si están presentes pero no son un número ≥ 0 (ajuste editado a
  // mano, `NaN` tras una edición), se descartan para que el consumidor aplique su fallback a entrada
  // en vez de recibir un valor inválido. `undefined` es «no configurada», no «inválida».
  const clean = { input: entry.input, output: entry.output };
  if (validRate(entry.cacheRead)) clean.cacheRead = entry.cacheRead;
  if (validRate(entry.cacheWrite)) clean.cacheWrite = entry.cacheWrite;
  return clean;
}
