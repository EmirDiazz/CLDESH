// Nombres de las herramientas que registra BrowserSkill (0.4.x): un único lugar para todo el paquete.
// El plugin los fija en su `tool-names.json` interno; no se renombran (su aislamiento, sus avisos y su
// skill los nombran por estos mismos identificadores) y `test/real-plugin.test.mjs` comprueba que el
// plugin real registra exactamente estos seis.
export const TOOL = Object.freeze({
  session: 'bsk_session',
  page: 'bsk_page',
  inspect: 'bsk_inspect',
  interact: 'bsk_interact',
  tabs: 'bsk_tabs',
  assist: 'bsk_assist',
});

export const BROWSER_TOOLS = Object.freeze(Object.values(TOOL));
