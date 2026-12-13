// Superficie de las herramientas bsk_* para el navegador interno de CLDESH.
// BrowserSkill 0.4.x está pensado para un Chrome con sesiones iniciadas, una extensión y un daemon que
// coopera con la persona (`sync`, `contextId`, `expect`, `step`, video, diálogos nativos, pestañas
// prestadas). El navegador interno (`headless-runner.js`) no implementa ese protocolo: si el esquema lo
// ofreciera, el modelo vería acciones que siempre fallan, o parámetros (`expect`, `contextId`) que se
// aceptan y no se cumplen. Acá se recortan del esquema que ve el modelo y se rechazan al ejecutar; el
// panel (sin `exec.agent`) sigue llamando a las definiciones completas, por ejemplo `tabs borrow`.
import { TOOL } from './tool-names.js';

/** Acciones que el navegador interno no tiene (o que por diseño no se le dan al modelo). */
export const REMOVED_ACTIONS = Object.freeze({
  [TOOL.session]: Object.freeze(['share', 'sync', 'wait-user', 'cooperation-status']),
  [TOOL.page]: Object.freeze([]),
  // `extract` sí está: lo cumple el runner propio (tool-extras.js + extract.js). `video` necesita el grabador
  // del daemon y `view` lee archivos guardados por el CLI en otra máquina: quedan afuera.
  [TOOL.inspect]: Object.freeze(['video', 'view']),
  // `evaluate` queda como `bsk_inspect eval` (una sola vía); `download` está bloqueado por diseño.
  // `step` (acción + espera + verificación en una sola llamada) depende de `expect`/`untilVisible` del protocolo
  // de cooperación; acá se arma igual con una acción, `bsk_page wait-for-element` y `observe`.
  [TOOL.interact]: Object.freeze(['step', 'evaluate', 'download']),
  // Las pestañas personales no se toman: el navegador interno solo ve las suyas.
  [TOOL.tabs]: Object.freeze(['borrow', 'return']),
  // Los diálogos (dialog-status/accept/dismiss) los cumple el runner; `operation-await`/`operation-cancel` no, porque
  // acá ninguna operación queda suspendida: el clic que abre un diálogo vuelve cuando el diálogo se resuelve.
  [TOOL.assist]: Object.freeze(['operation-await', 'operation-cancel']),
});

/** Parámetros del protocolo de cooperación y de la sincronización: no se cumplen en este navegador. */
const PROTOCOL_PARAMS = Object.freeze(['dependsOn', 'contextId', 'observationId', 'expect']);

/** Parámetros que solo existen para las acciones recortadas, por herramienta. */
const REMOVED_PARAMS = Object.freeze({
  // `noFocus`, `incognito`, `device` y `browser` viajan al CLI pero `session start` acá solo lee
  // `--request-id`, `--width`, `--height` y `--url`: si el esquema los ofreciera, el modelo creería que
  // abrió una ventana al frente, una sesión incógnita o un tamaño de móvil que este navegador no aplica.
  [TOOL.session]: Object.freeze(['tabId', 'timeoutMs', 'policy', 'saveFull', 'baseline', 'matchText', 'contextLines', 'settle', 'maxTokens', 'noFocus', 'incognito', 'browser', 'device']),
  [TOOL.page]: Object.freeze([]),
  // `selector` no va acá: `extract` (tabla o lista) y `html` lo usan en este navegador (tool-extras.js lo declara).
  // `maxDepth` va acá porque el runner interno lo acepta y NO lo aplica: ofrecerlo hacía que el agente
  // creyera haber acotado el árbol y recibiera el árbol entero. `maxTextChars` sí se cumple (console y network).
  [TOOL.inspect]: Object.freeze(['videoAction', 'recordingId', 'durationMs', 'quality', 'requestId', 'overwrite', 'extractKind', 'extractTarget', 'itemSelector', 'extractFields', 'maxRows', 'maxColumns', 'extractTimeoutMs', 'extractFormat', 'csvSafe', 'file', 'find', 'startLine', 'lineCount', 'maxDepth']),
  [TOOL.interact]: Object.freeze(['policy', 'stepAction', 'params', 'untilVisible', 'waitTimeoutMs', 'saveFull', 'baseline', 'matchText', 'contextLines', 'expression', 'awaitPromise', 'returnByValue', 'mode', 'output', 'overwrite']),
  [TOOL.tabs]: Object.freeze([]),
  [TOOL.assist]: Object.freeze(['dialogId', 'operationId', 'text', 'waitMs', 'output', 'overwrite']),
});

/** Descripciones propias: las del plugin hablan de `sync`, `contextId`, extensión y logins. */
export const DESCRIPTIONS = Object.freeze({
  [TOOL.session]: `Manage browser sessions in CLDESH's isolated internal Chromium (it has no personal logins). Actions: start (optional url, width+height; the new session becomes the current one), stop (specify session or requestId, or omit both to stop the current session), list (the sessions of this chat). Device presets, color scheme and reduced motion are applied with bsk_assist emulate, not at start. Keep the returned session id; the other bsk_* tools take it as "session" or use the current one when it is omitted.`,
  [TOOL.page]: 'Navigate and wait on the active tab of your internal browser. Actions: navigate (requires a full http(s) url; a bare search phrase is rejected and the error says to open a search URL), back, forward, reload (optional hard), stop-loading (cuts the active tab load, like the panel Stop button; the page may be incomplete; it does not close the browser), wait (page lifecycle), wait-for-element (requires target, state visible|hidden|attached|detached, pollMs, timeoutMs default 10000). back and forward fail with history_empty when that direction has no entry: do not claim the page changed. satisfied: false means the wait timed out. Observe again after a meaningful page change before reusing refs.',
  [TOOL.inspect]: 'Inspect page state. Actions: observe (semantic view with @eN refs, cursor continues a long page), snapshot, html (an @eN ref, a CSS selector, or the whole document), screenshot (optionally of one ref), console and network (since, limit, maxTextChars), debug (debugAction: capabilities, start, stop, status, requests, request, console, performance). frames lista los marcos; storage muestra metadatos de almacenamiento sin valores; element mide visibilidad, estilos y recortes de un nodo. Prefer observe, then snapshot, then bounded html; use screenshot for visual evidence.',
  [TOOL.interact]: 'Interact with the active tab. Actions: click, hover, wheel, drag, scroll-to, focus, blur, fill, select, press. click, hover, scroll-to, focus, blur, fill, select and drag require target (an @eN ref from the latest observe, or a CSS selector); fill also requires value; select requires values; press requires key and may focus target first; wheel requires a nonzero deltaX or deltaY; drag requires to, or a nonzero deltaX/deltaY. click with button "middle", or modifiers including "ctrl", on a link opens that link in a new tab (add "shift" to focus it) and does not activate the current page; then list tabs. Observe afterwards to check the result.',
  [TOOL.tabs]: 'Manage the tabs of an owned session. Actions: list, create (optional url, active, index), select, close. select and close require tabId from list or create.',
  [TOOL.assist]: 'Display and human-assistance operations. Actions: resize (width+height), emulate (device, or width+height with optional mobile, or off alone), request-help (pide un paso a la persona; requiere prompt). Si devuelve disabled, abre el panel con show_pane({ pane: "browser" }) y activa la vista en vivo. Tras la respuesta, observa antes de reutilizar refs.',
});

function withoutKeys(object, keys) {
  const next = { ...object };
  for (const key of keys) delete next[key];
  return next;
}

/** Quita acciones y parámetros del esquema (JSON Schema `properties` o mapa plano del host). */
function prunedParameters(parameters, removedActions, removedParams) {
  const nested = Boolean(parameters?.properties);
  const fields = nested ? parameters.properties : parameters ?? {};
  const next = withoutKeys(fields, removedParams);
  if (next.action) {
    const action = { ...next.action };
    if (Array.isArray(action.enum)) action.enum = action.enum.filter((name) => !removedActions.includes(name));
    next.action = action;
  }
  // El arrastre de dos clics necesita un modo del daemon que el navegador interno no tiene.
  if (next.dragMode) next.dragMode = { ...next.dragMode, enum: ['press-move-release'] };
  return nested ? { ...parameters, properties: next } : next;
}

/** Definición con el esquema recortado (acciones, parámetros y descripción del navegador interno). */
export function pruneSurface(def) {
  const removedActions = REMOVED_ACTIONS[def?.name];
  if (!removedActions) return def;
  return {
    ...def,
    description: DESCRIPTIONS[def.name],
    parameters: prunedParameters(def.parameters, removedActions, [...PROTOCOL_PARAMS, ...REMOVED_PARAMS[def.name]]),
  };
}

/**
 * Rechaza lo recortado cuando lo pide un agente (`exec.agent`). Va por FUERA de todo, incluso del aislamiento:
 * una acción que no existe se rechaza como tal y no como «falta una sesión». El panel (sin agente) no pasa por acá.
 */
export function guardSurface(def) {
  const removedActions = REMOVED_ACTIONS[def?.name];
  if (!removedActions || typeof def.execute !== 'function') return def;
  const originalExecute = def.execute;
  return {
    ...def,
    async execute(args, exec) {
      if (exec?.agent === undefined) return originalExecute(args, exec);
      if (removedActions.includes(args?.action)) throw new Error(`${def.name}: action "${args.action}" is not available in CLDESH's internal browser${REMOVED_HINTS[args.action] ? `; ${REMOVED_HINTS[args.action]}` : ''}`);
      const protocol = PROTOCOL_PARAMS.filter((key) => args?.[key] !== undefined);
      if (protocol.length) throw new Error(`${def.name}: ${protocol.map((key) => `"${key}"`).join(', ')} ${protocol.length > 1 ? 'are' : 'is'} not supported by CLDESH's internal browser`);
      if (def.name === TOOL.interact && args?.dragMode === 'click-move-click') throw new Error(`${def.name}: dragMode "click-move-click" is not available in CLDESH's internal browser; use the default press-move-release`);
      try {
        if (def.name === TOOL.inspect && args?.frame !== undefined && !['observe', 'extract', 'eval'].includes(args.action)) throw new Error('frame solo se admite en observe, extract y eval');
        if (def.name === TOOL.inspect && args?.fullPage !== undefined && args.action !== 'screenshot') throw new Error('fullPage solo se admite en screenshot');
        return await originalExecute(args, exec);
      } catch (error) {
        throw explainError(error, args);
      }
    },
  };
}

/** Qué usar en lugar de una acción recortada (para que el rechazo diga cómo seguir). */
const REMOVED_HINTS = Object.freeze({
  step: `do the action, then ${TOOL.page}({ action: "wait-for-element", target, state }) and ${TOOL.inspect}({ action: "observe" })`,
  evaluate: `use ${TOOL.inspect}({ action: "eval", expression })`,
  download: `downloads are blocked in the internal browser. If the person wants the file, open that http(s) URL with ${TOOL.session}({ action: "start", target: "user", url }) and do not inspect that window`,
  video: `take ${TOOL.inspect}({ action: "screenshot" }) at the moments that matter`,
  view: 'read files with the read tool',
  borrow: `the personal browser cannot be controlled; open the URL in a new session with ${TOOL.session}({ action: "start", url })`,
  return: 'there are no borrowed tabs in the internal browser',
  'operation-await': 'nothing is suspended here: the action that opened a dialog already returned',
  'operation-cancel': 'nothing is suspended here: the action that opened a dialog already returned',
});

/** Pistas por tipo de falla del navegador interno: el error dice qué hacer, no solo qué pasó. */
const ERROR_HINTS = Object.freeze([
  [/missing_target|Falta el target/u, `la acción exige un target y no llegó: pasa un @eN de un observe reciente o un selector CSS (no es que el elemento falte en la página)`],
  [/session "[^"]*" not found|session_not_found|needs a session but none is active|no active .*session|no current session/iu, `the session is gone (closed, or CLDESH restarted): start another with ${TOOL.session}({ action: "start" })`],
  [/Elemento no encontrado|no element matches|is not on the page anymore|stale ref/iu, `observe again with ${TOOL.inspect}({ action: "observe" }) and use a fresh @eN ref, or wait for it with ${TOOL.page}({ action: "wait-for-element", target })`],
  [/net::ERR_NAME_NOT_RESOLVED/u, 'the domain does not exist or there is no network: check the address'],
  [/net::ERR_FAILED|navigation_failed|navigation_error/iu, 'the page did not open: check that the address exists and that the local server is running on that port'],
  [/net::ERR_CONNECTION_REFUSED/u, 'nothing is listening on that host and port: start the local server first'],
  [/net::ERR_(?:CERT|SSL)/u, `certificate problem: inspect it with ${TOOL.inspect}({ action: "security" }); the internal browser rejects invalid certificates`],
  [/net::ERR_(?:TIMED_OUT|CONNECTION_TIMED_OUT)|CDP timeout|se agotó el tiempo|timed out/iu, `the page did not answer in time: retry with a larger timeoutMs, or check ${TOOL.inspect}({ action: "network" })`],
  [/solo abre direcciones http o https|url_blocked/iu, 'only http:// and https:// addresses can be opened'],
]);

const HINT_MARK = '\nNext step: ';

/**
 * Captura que no responde ni tras el reintento del runner: qué probar, en orden de lo que suele servir.
 * Carencia del 06/11/2026: «CDP timeout en Page.captureScreenshot» sin decir nada más.
 */
const SCREENSHOT_TIMEOUT_HINT = `the screenshot did not come back even after a longer retry: ask for less to capture (an @eN ref, or a narrower viewport with ${TOOL.assist}({ action: "resize" })), repeat with animations: "disabled" so a moving page stops repainting, and check ${TOOL.inspect}({ action: "network" }) for requests that never finish`;

/** El mismo error con una línea «Next step: …» si se reconoce la falla (una sola vez; AbortError pasa igual). */
export function explainError(error, args = undefined) {
  if (!(error instanceof Error) || error.name === 'AbortError' || error.message.includes(HINT_MARK)) return error;
  // La captura tiene su propia pista: el reintento del runner ya subió el tiempo y «más timeoutMs» no aplica.
  const screenshot = args?.action === 'screenshot' && /CDP timeout|captureScreenshot/iu.test(`${error.message} ${error.code ?? ''}`);
  const match = screenshot ? [null, SCREENSHOT_TIMEOUT_HINT] : ERROR_HINTS.find(([pattern]) => pattern.test(`${error.message} ${error.code ?? ''}`));
  if (!match) return error;
  const explained = new Error(`${error.message}${HINT_MARK}${match[1]}`, { cause: error });
  for (const key of ['code', 'name', 'net_error']) if (error[key] !== undefined) explained[key] = error[key];
  return explained;
}
