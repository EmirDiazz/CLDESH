// Monta el control de subagentes del host 0.3 (list_agents, send_message, interrupt_agent) sin su
// `wait_agent`: CLDESH tiene su propio wait_agent por ids de subagente/trabajo (wait-agent.js) y dos
// registros del mismo nombre en un ámbito tiran el preset («tool "wait_agent" is already registered
// in this scope»). La definición registrada es la del host, tal cual; sólo se descarta esa fila.
import * as controlHost from '@deepseek-ai/dsh-tool-subagent-control';
import { wrapContext } from '../../dsh-extra-tools/lib/wrap.js';

export const name = 'extra-tools-subagent-control';
export const inject = controlHost.inject;
export const Config = controlHost.Config;

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export function apply(ctx, config) {
  return controlHost.apply(wrapContext(ctx, {
    register: (def, register) => (def.name === 'wait_agent' ? () => {} : register(def)),
  }), controlHost.Config(config));
}
