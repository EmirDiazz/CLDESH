// El servicio `terminals` del preset vive en un ámbito aislado (`isolate: terminals: true` en el grupo
// `persistent-shell`): el host y el contexto del agente no lo ven, solo los plugins de ese grupo. El
// envoltorio `pwsh` (que está adentro) lo publica acá mientras su ámbito vive, para que `/jobs shells` y
// el panel «Shells y trabajos» encuentren las shells de un chat. Solo se guardan referencias vivas: al
// cerrarse el ámbito se retiran.

const services = new Set();

/** Publica un servicio de terminals; devuelve cómo retirarlo. */
export function publishTerminals(service) {
  if (!service || typeof service.list !== 'function') return () => {};
  services.add(service);
  return () => { services.delete(service); };
}

/**
 * El servicio que tiene las shells de `owner`: primero el que reporta actividad de ese dueño, después el
 * que lista alguna sesión suya. Sin ninguno, `undefined` (el chat todavía no abrió shells).
 */
export function findTerminals(owner) {
  if (!owner) return undefined;
  let fallback;
  for (const service of services) {
    try {
      if (typeof service.hasOwnerActivity === 'function' && service.hasOwnerActivity(owner)) return service;
      if (!fallback && service.list(owner).length > 0) fallback = service;
    } catch {
      // un ámbito que se está cerrando no cuenta
    }
  }
  return fallback;
}

/** Hay al menos un ámbito con shells persistentes montado (para distinguir «no hay shells» de «no existen»). */
export function hasPublishedTerminals() {
  return services.size > 0;
}
