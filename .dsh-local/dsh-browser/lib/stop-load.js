/**
 * Corta la carga de una pestaña. Mientras Chrome cambia un documento por otro contesta por un instante
 * que no hay página activa; se reintenta para que «Detener» no falle justo en ese momento.
 * @param {() => Promise<unknown>} send envía `Page.stopLoading`
 */
export async function stopPageLoad(send, { attempts = 10, delayMs = 50 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await send();
    } catch (error) {
      if (attempt >= attempts || !/not attached to an active page/iu.test(String(error?.message))) throw error;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
    }
  }
}
