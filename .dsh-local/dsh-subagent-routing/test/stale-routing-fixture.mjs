// Fila de routing «vieja» para bridge-model-policy.test.mjs: publica el servicio real de routing sin la
// versión de la política estricta (-1: routing anterior a la política) o con una incompatible. Se
// construye el servicio directamente porque `ctx.get` no lo entrega dentro del mismo `apply`.
import * as routing from '../lib/index.js';

export const name = routing.name;
export const inject = routing.inject;

export function apply(ctx, { version }) {
  const service = new routing.SubagentRouting(ctx, { native: [], aliases: [] }, () => []);
  service.bridgeModelPolicyVersion = version === -1 ? undefined : version;
}
