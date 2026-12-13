// Captura de pantalla del navegador interno con un reintento.
// Carencia del 06/11/2026: `bsk_inspect` con `action: "screenshot"` falló con «CDP timeout en
// Page.captureScreenshot» y el turno se gastó en averiguar por qué. La captura es la orden más lenta del
// protocolo: la página sigue pintando (animaciones, video, fuentes) y Chrome espera el cuadro. Un único
// intento de 20 s no alcanza en páginas pesadas, así que se reintenta UNA vez con más tiempo antes de
// fallar y el error final lo dice, para que el modelo no repita la misma llamada a ciegas.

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
