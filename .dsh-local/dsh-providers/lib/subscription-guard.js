/**
 * El editor de Modelos del host ofrece entrar a Anthropic con Claude Pro/Max a través de pi-ai. Anthropic
 * reserva esa suscripción para su binario oficial, así que el método se retira y queda la clave API.
 *
 * Se filtra al registrar el flujo: el adaptador puede montarse o recargarse después que este plugin.
 *
 * @param {any} authorization - servicio `authorization` del host
 * @param {string} key - registro de credencial cuyo inicio con suscripción no se ofrece
 * @returns {(() => void) | undefined} deshace el filtro; `undefined` si el host cambió de forma
 */
export function withholdSubscriptionLogin(authorization, key) {
  const flows = authorization?.flows;
  if (!(flows instanceof Map)) return undefined;
  const strip = (flow) => {
    if (!Array.isArray(flow?.methods)) return flow;
    const methods = flow.methods.filter((method) => method?.id !== 'oauth');
    return methods.length === flow.methods.length ? flow : { ...flow, methods };
  };
  const original = flows.get(key);
  // Sin métodos no queda nada que ofrecer: el host espera al menos uno por flujo.
  const store = (id, flow) => {
    const next = id === key ? strip(flow) : flow;
    if (id === key && next?.methods?.length === 0) return flows;
    return Map.prototype.set.call(flows, id, next);
  };
  if (original !== undefined) {
    flows.delete(key);
    store(key, original);
  }
  flows.set = store;
  return () => {
    delete flows.set;
    if (original !== undefined && flows.has(key)) flows.set(key, original);
  };
}
