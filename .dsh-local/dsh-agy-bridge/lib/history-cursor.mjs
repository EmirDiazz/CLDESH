// El host no expone el último seq de un registro: al pedir `throughSeq` más allá del final, rechaza
// con «… past cursor N» (0.2) o «session history cut X exceeds N» (0.3). Esa es la única fuente del corte inmutable que usan el puente y los scripts
// de auditoría. Este módulo es el ÚNICO sitio que interpreta ese texto: si el host lo cambia, se
// arregla aquí y en `test/history-cursor.test.mjs`.

const PAST_CURSOR = /(?:past cursor|history cut \d+ exceeds) (-?\d+)\b/u;

/**
 * Cursor informado por un rechazo del host, o `undefined` si el error no lo trae o no es un seq
 * válido (`-1` significa registro vacío).
 * @param {unknown} error
 * @returns {number | undefined}
 */
export function pastCursorOf(error) {
  const message = typeof error === 'string' ? error : typeof /** @type {any} */ (error)?.message === 'string' ? /** @type {any} */ (error).message : '';
  const match = PAST_CURSOR.exec(message);
  if (!match) return undefined;
  const value = Number(match[1]);
  return Number.isSafeInteger(value) && value >= -1 ? value : undefined;
}

/** Sonda canónica: una página de un mensaje con el corte más alto posible. */
export const probeRequest = (address) => ({ request: { address, throughSeq: Number.MAX_SAFE_INTEGER, maxMessages: 1 } });

/**
 * Corte actual del registro de `address`.
 * - `openEnd: 'accept'`: si el host acepta la sonda (registro sin límite), devuelve MAX_SAFE_INTEGER.
 * - `openEnd: 'reject'` (por defecto): una sonda aceptada no prueba un corte, así que es un error.
 * Cualquier rechazo sin cursor reconocible se relanza tal cual.
 * @param {(method: string, args: object) => Promise<unknown>} call
 * @param {object} address
 * @param {{ openEnd?: 'accept' | 'reject', unavailable?: () => Error }} [options]
 * @returns {Promise<number>}
 */
export async function readHistoryCursor(call, address, { openEnd = 'reject', unavailable = () => new Error('DSH no informó un cursor verificable.') } = {}) {
  let accepted = false;
  try {
    await call('session/page', probeRequest(address));
    accepted = true;
  } catch (error) {
    const cursor = pastCursorOf(error);
    if (cursor === undefined) throw error;
    return cursor;
  }
  if (accepted && openEnd === 'accept') return Number.MAX_SAFE_INTEGER;
  throw unavailable();
}
