// Captura de pantalla del navegador interno con un reintento.
// La captura es la orden más lenta de CDP (Chrome espera el cuadro mientras la página pinta): se
// reintenta UNA vez con más tiempo y el error final lo dice, para que el modelo no repita a ciegas.

/** Tiempo de cada intento, en orden: el normal del protocolo y el reintento largo. */
export const SCREENSHOT_TIMEOUTS_MS = Object.freeze([20000, 45000]);

/**
 * @param {(method: string, params: object, sessionId?: string, timeoutMs?: number) => Promise<any>} send
 *   el `sendCdp` del runner (inyectado para poder probarlo sin Chrome).
 * @param {object} params parámetros de `Page.captureScreenshot`.
 * @param {string|undefined} sessionId sesión CDP de la pestaña.
 */
export async function captureScreenshot(send, params, sessionId) {
  let last;
  for (const [attempt, timeoutMs] of SCREENSHOT_TIMEOUTS_MS.entries()) {
    try {
      return await send('Page.captureScreenshot', params, sessionId, timeoutMs);
    } catch (error) {
      last = error;
      // Solo se reintenta un timeout: un error de CDP o una página cerrada no mejoran esperando más.
      if (error?.code !== 'cdp_timeout') throw error;
      if (attempt === SCREENSHOT_TIMEOUTS_MS.length - 1) break;
    }
  }
  const tried = SCREENSHOT_TIMEOUTS_MS.length;
  const reason = tried > 1 ? ` tras ${tried} intentos (el último con ${Math.round(SCREENSHOT_TIMEOUTS_MS.at(-1) / 1000)} s)` : '';
  throw Object.assign(new Error(`CDP timeout en Page.captureScreenshot${reason}`, { cause: last }), { code: last?.code ?? 'cdp_timeout' });
}
