import { TOOL } from './tool-names.js';
import { parseReply } from './assist-extras.js';

// `bsk_session start { fresh: true }`: deja el origen como lo ve alguien que entra por primera vez.
// Se limpia desde la página porque el navegador por tubería no obedece `Storage.clearDataForOrigin`.
// El perfil no se toca para otros orígenes y la sesión es la que usan las otras herramientas.
const FRESH_PARAM = Object.freeze({
  type: 'boolean',
  description: 'start only: clear this origin (storage, service workers, cookies and HTTP cache) and reload, so the page looks like a first visit.',
});

/**
 * `fresh` sin `url` abría la página y no limpiaba nada, sin avisar: el agente creía estar en una primera
 * visita. Ahora se rechaza antes de abrir. La respuesta del ejecutor se lee con el mismo `parseReply` que
 * el resto de las acciones propias (antes una copia sin los casos de cancelación y tiempo agotado).
 */
export function extendSessionFresh(definition, { runner, tool } = {}) {
  if (!definition || definition.name !== TOOL.session) return definition;
  const parameters = definition.parameters?.properties
    ? { ...definition.parameters, properties: { ...definition.parameters.properties, fresh: FRESH_PARAM } }
    : { ...definition.parameters, fresh: FRESH_PARAM };
  const originalExecute = definition.execute;
  return {
    ...definition,
    description: `${definition.description ?? ''} start also takes fresh: true (with url) to clear the origin's storage, service workers, cookies and HTTP cache and reload it, which is how a first visit looks.`,
    parameters,
    async execute(args, exec) {
      if (args?.fresh === undefined) return originalExecute(args, exec);
      if (args.fresh !== true) throw new Error('fresh must be true when set');
      if (args.action !== 'start') throw new Error(`fresh is only valid for ${TOOL.session} action=start`);
      if (typeof args.url !== 'string' || args.url.trim() === '') throw new Error('fresh needs url: the origin to clear (for example https://example.com/)');
      if (typeof runner?.run !== 'function') throw new Error('fresh needs the internal CLDESH browser; start without fresh');
      const { fresh, ...rest } = args;
      const opened = await originalExecute(rest, exec);
      const session = opened?.session ?? opened?.sessionId;
      if (!session) throw new Error('fresh: the browser opened but did not report its session, so the origin was not cleared; call start again without fresh');
      const options = { signal: exec?.signal, tag: session };
      parseReply(await runner.run(['clean-origin', '--session', session, '--url', rest.url], options), 'clean-origin');
      parseReply(await runner.run(['reload', '--session', session, '--hard'], options), 'reload');
      // La sesión activa pasa a ser la nueva: se informa para que el siguiente paso no la busque.
      const tabs = tool?.(TOOL.tabs);
      if (tabs?.execute) {
        try { await tabs.execute({ action: 'list', scope: 'agent' }, exec); } catch { /* informativo */ }
      }
      return { ...opened, fresh: true };
    },
  };
}
