import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, '..', 'lib', 'client.js'), 'utf8');
// Los valores creados dentro del contexto vm tienen otros prototipos: se comparan por JSON.
const plain = (value) => JSON.parse(JSON.stringify(value));

function load({ runEffects = false } = {}) {
  let exports = null;
  const timers = [];
  const ReactStub = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useEffect: (fn) => { if (runEffects) fn(); },
    useRef: (value) => ({ current: value }),
    useCallback: (fn) => fn,
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  };
  const sandbox = {
    window: { __ModuleLoader__: { load: ({ factory }) => { exports = factory((name) => { if (name === 'react') return ReactStub; throw new Error('require inesperado ' + name); }); } } },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
    setInterval: () => 0,
    clearInterval: () => {},
    URL, JSON, Math, Date, Promise, Set, Map, Error, Object, Array, String, Number, Boolean, encodeURIComponent, Uint8Array, console,
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: 'client.js' });
  return { t: exports.__test, exports, timers };
}

test('la barra nunca afirma conexión segura solo por ver https; requiere evidencia de la pestaña y URL activas', () => {
  const { t } = load();
  const url = 'https://accounts.google.com/signin';
  assert.equal(t.connectionInfo(url).kind, 'unknown');
  assert.equal(t.connectionInfo(url, { tabId: 1, security: { url, state: 'secure', scheme_is_cryptographic: true } }, 1).kind, 'secure');
  assert.equal(t.connectionInfo(url, { tabId: 1, security: { url, state: 'secure', scheme_is_cryptographic: true } }, 2).kind, 'unknown', 'cambiar de pestaña descarta el candado anterior');
  assert.equal(t.connectionInfo('https://accounts.google.com/other', { tabId: 1, security: { url, state: 'secure', scheme_is_cryptographic: true } }, 1).kind, 'unknown', 'navegar invalida la evidencia de la URL anterior');
  assert.equal(t.connectionInfo(url, { tabId: 1, security: { url, state: 'secure', scheme_is_cryptographic: true, certificate_error: true } }, 1).kind, 'insecure');
  assert.equal(t.connectionInfo('http://example.com', null, 1).kind, 'insecure');
  // El botón abre la página actual (no el texto a medio escribir de la barra), y nunca otra cosa que http(s) sin credenciales.
  assert.equal(t.personalBrowserTarget(url), url);
  for (const bad of ['', 'about:blank', 'file:///C:/x', 'javascript:alert(1)', 'https://u:p@example.com/', 'sin-esquema']) assert.equal(t.personalBrowserTarget(bad), '', bad);
});

test('acciones en español y quién está ocupado', () => {
  const { t } = load();
  assert.equal(t.actionText('navigating'), 'navegando');
  assert.equal(t.actionText('waiting for user'), 'esperando tu ayuda', '«El agente está esperando tu ayuda» (antes «está espera»)');
  assert.equal(t.actionText('algo-nuevo'), 'algo-nuevo');
  assert.equal(t.actionText(undefined), 'inactivo');
  assert.equal(t.isBusyAction('clicking'), true);
  assert.equal(t.isBusyAction('idle'), false);
  assert.equal(t.isBusyAction('awaiting cleanup'), false);
});

test('sesiones de la conversación (y sus subagentes), la más nueva primero', () => {
  const { t } = load();
  const snapshot = { sessions: [
    { sessionId: 'a', since: 1, dshSessionIds: ['conv'] },
    { sessionId: 'b', since: 5, dshSessionIds: ['hijo', 'conv'], url: 'https://www.ejemplo.com/x' },
    { sessionId: 'c', since: 9, dshSessionIds: ['otra'] },
    { sessionId: 'd', since: 7, dshSessionIds: ['conv'], dead: true },
  ] };
  const list = t.sessionsFor(snapshot, 'conv');
  assert.deepEqual(plain(list.map((s) => s.sessionId)), ['b', 'a']);
  assert.equal(t.pickSession(list, 'a').sessionId, 'a');
  assert.equal(t.pickSession(list, 'zz').sessionId, 'b', 'la elegida ya no existe: la más nueva');
  assert.equal(t.pickSession([], 'a'), null);
  assert.equal(t.sessionLabel(list[0], 2), 'ejemplo.com');
  assert.equal(t.sessionLabel({ sessionId: 'x' }, 3), 'Navegador 3');
});

test('punto del clic como fracción de la imagen', () => {
  const { t } = load();
  const rect = { left: 100, top: 50, width: 400, height: 200 };
  assert.deepEqual(plain(t.pointFraction(rect, 300, 150)), { x: 0.5, y: 0.5 });
  assert.equal(t.pointFraction(rect, 99, 150), null);
  assert.equal(t.pointFraction({ left: 0, top: 0, width: 0, height: 10 }, 0, 0), null);
});

test('teclas: texto acumulable, teclas con nombre, combinaciones; pegar y modificadores pasan', () => {
  const { t } = load();
  const ev = (key, mods = {}) => ({ key, ...mods });
  assert.deepEqual(plain(t.keyIntent(ev('a'))), { text: 'a' });
  assert.deepEqual(plain(t.keyIntent(ev('ñ'))), { text: 'ñ' });
  assert.deepEqual(plain(t.keyIntent(ev(' '))), { text: ' ' });
  assert.deepEqual(plain(t.keyIntent(ev('Enter'))), { key: 'Enter' });
  assert.deepEqual(plain(t.keyIntent(ev('Tab', { shiftKey: true }))), { key: 'Shift+Tab' });
  assert.deepEqual(plain(t.keyIntent(ev('A', { ctrlKey: true }))), { key: 'Ctrl+a' });
  assert.equal(t.keyIntent(ev('v', { ctrlKey: true })), null, 'Ctrl+V llega como paste');
  assert.equal(t.keyIntent(ev('Shift', { shiftKey: true })), null);
  assert.equal(t.keyIntent(ev('a', { isComposing: true })), null);
  assert.equal(t.keyIntent(ev('MediaPlayPause')), null);
});

test('rueda en píxeles CSS', () => {
  const { t } = load();
  assert.deepEqual(plain(t.wheelPixels({ deltaX: 0, deltaY: 3, deltaMode: 1 })), { dx: 0, dy: 48 });
  assert.deepEqual(plain(t.wheelPixels({ deltaX: 10, deltaY: -20, deltaMode: 0 })), { dx: 10, dy: -20 });
});

test('rpc: sobre, error con código y 404 explicado', async () => {
  const { t } = load();
  const calls = [];
  const ok = async (url, init) => { calls.push({ url, body: JSON.parse(init.body) }); return { ok: true, json: async () => ({ type: 'server-response', result: { ok: true, value: { tabs: [] } } }) }; };
  assert.deepEqual(plain(await t.rpc('tabs', { session: 'ab12' }, ok)), { tabs: [] });
  assert.equal(calls[0].url, '/api/dsh-browser/control');
  assert.equal(calls[0].body.type, 'client-request');
  assert.equal(calls[0].body.method, 'dsh-browser/tabs');
  assert.deepEqual(calls[0].body.payload, { session: 'ab12' });
  const failing = async () => ({ ok: true, json: async () => ({ type: 'server-response', result: { ok: false, error: { code: 'not-ready', message: 'el navegador todavía no está activo' } } }) });
  await assert.rejects(t.rpc('start', {}, failing), (error) => error.code === 'not-ready' && /todavía/u.test(error.message));
  await assert.rejects(t.rpc('start', {}, async () => ({ ok: false, status: 404 })), /reiniciar CLDESH/u);
});

test('observación: capturas solo con un panel a la vista, eventos y reconexión', () => {
  const { t, timers } = load();
  const sources = [];
  const store = t.createObservationStore({
    eventSourceFactory: (url) => { const s = { url, closed: false, close() { this.closed = true; } }; sources.push(s); return s; },
    setTimeout: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeout: () => {},
  });
  const background = store.acquire({ thumbnails: false });
  assert.equal(sources.at(-1).url, '/bsk-observation/events?thumbnails=0');
  const panel = store.acquire({ thumbnails: true });
  assert.equal(sources.at(-2).closed, true, 'cambia de modo: se reconecta');
  assert.equal(sources.at(-1).url, '/bsk-observation/events?thumbnails=1');
  const source = sources.at(-1);
  source.onmessage({ data: JSON.stringify({ type: 'snapshot', available: true, sessions: [{ sessionId: 'a' }] }) });
  source.onmessage({ data: JSON.stringify({ type: 'upsert', session: { sessionId: 'b', url: 'https://x' } }) });
  source.onmessage({ data: JSON.stringify({ type: 'upsert', session: { sessionId: 'a', action: 'clicking' } }) });
  assert.deepEqual(plain(store.getSnapshot().sessions.map((s) => s.sessionId)), ['b', 'a']);
  source.onmessage({ data: JSON.stringify({ type: 'remove', session: { sessionId: 'b' } }) });
  source.onmessage({ data: 'roto' });
  assert.deepEqual(plain(store.getSnapshot().sessions.map((s) => s.sessionId)), ['a']);
  source.onmessage({ data: JSON.stringify({ type: 'availability', available: false }) });
  assert.equal(store.getSnapshot().available, false);
  source.onerror();
  assert.equal(timers.at(-1).ms, 1000, 'reintenta con espera');
  timers.at(-1).fn();
  assert.equal(sources.at(-1).url, '/bsk-observation/events?thumbnails=1');
  panel();
  assert.equal(sources.at(-1).url, '/bsk-observation/events?thumbnails=0', 'sin panel vuelve a no pedir capturas');
  background();
  assert.equal(sources.at(-1).closed, true, 'nadie mira: se cierra');
});

test('tarjeta de browser_inspect: en curso, captura con imagen, texto y error', () => {
  const { t } = load();
  assert.equal(t.inspectModel({ callId: 'c', argsRaw: '{"action":"scre' }).state, 'running');
  const shot = t.inspectModel({ kind: 'result', call: { argsRaw: '{"action":"screenshot","session":"ab"}' }, isError: false, content: [
    { type: 'text', text: '[session ab] screenshot of tab 1 (948x854px)\nmás' },
    { type: 'image', attachment: { attachmentId: 'sha256:x', mediaType: 'image/png', width: 948, height: 854 } },
  ] });
  assert.equal(shot.title, 'Captura de la página');
  // El resumen va en español; la primera línea técnica queda en el detalle desplegable.
  assert.equal(shot.summary, 'Capturar la página');
  assert.equal(shot.detail, '[session ab] screenshot of tab 1 (948x854px)');
  assert.equal(shot.image.attachmentId, 'sha256:x');
  const text = t.inspectModel({ kind: 'result', call: { argsRaw: '{"action":"observe"}' }, isError: false, content: [{ type: 'text', text: 'árbol' }] });
  assert.equal(text.title, 'Lectura de la página');
  assert.equal(text.image, null);
  assert.equal(t.inspectModel({ kind: 'result', call: { argsRaw: '{}' }, isError: true, content: [] }).state, 'error');
  const View = t.makeInspectToolView({ binding: () => null });
  const tree = View({ block: { kind: 'result', call: { argsRaw: '{"action":"console"}' }, isError: false, content: [{ type: 'text', text: 'log' }] }, sessionId: 's' });
  assert.equal(tree.props['data-dsh-inspect'], 'ok');
});

test('pestaña: registro, guía y apertura automática con reintentos hasta que el panel se monta', () => {
  const { t, timers } = load({ runEffects: true });
  const registered = [];
  const slots = [];
  const opened = [];
  let current = 'conv';
  const sessionListeners = new Set();
  const host = {
    get: (name) => ({
      sidebarRight: { openTabIn: (conversation, kind) => opened.push([conversation, kind]) },
      sidebarRightTabs: { register: (def) => { registered.push(def); return () => {}; } },
      sessions: { list: { getSnapshot: () => ({ current }), subscribe: (fn) => { sessionListeners.add(fn); return () => sessionListeners.delete(fn); } } },
    })[name],
    slots: { register: (opts, component) => { slots.push({ opts, component }); return () => {}; } },
  };
  const listeners = new Set();
  let snapshot = { available: true, sessions: [] };
  const store = { getSnapshot: () => snapshot, subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, acquire: () => () => {} };
  const emit = () => { for (const fn of listeners) fn(); };
  t.registerTab(host, { store, rpc: async () => ({}) });
  assert.equal(registered[0].kind, 'dsh-browser');
  assert.equal(registered[0].title(), 'Navegador de CLDESH');
  assert.equal(registered[0].guide[0].order, 45);
  assert.deepEqual(plain(registered[1]), { id: 'dsh-browser/browser-skill', kind: 'browserskill-observation' }, 'tipo de respaldo sin guía para las pestañas Browser Skill guardadas');
  const bodies = plain(slots.filter((s) => s.opts.name === 'sidebar.right.pane.tab').map((s) => s.opts));
  assert.deepEqual(bodies, [
    { name: 'sidebar.right.pane.tab', key: 'dsh-browser/navegador' },
    { name: 'sidebar.right.pane.tab', key: 'dsh-better-sidebar:browser', priority: -100 },
    { name: 'sidebar.right.pane.tab', key: '@wxg-prc-cpg/browser-skill-dsh-plugin/observation', priority: -100 },
    { name: 'sidebar.right.pane.tab', key: 'dsh-browser/browser-skill', priority: -100 },
  ], 'el mismo panel reemplaza a las pestañas viejas');
  assert.equal(slots.filter((s) => s.opts.name === 'sidebar.right.pane.tab.title').length, 4);

  snapshot = { available: true, sessions: [{ sessionId: 'ab12', since: 1, dshSessionIds: ['conv'] }] };
  emit();
  assert.deepEqual(plain(opened), [['conv', 'dsh-browser']]);
  for (let i = 0; i < 6; i += 1) timers.shift()?.fn();
  assert.equal(opened.length, 4, 'hasta 4 intentos si el panel nunca confirma');
  emit();
  assert.equal(opened.length, 4, 'después queda atendido: no insiste');

  // Con el panel montado (el cuerpo lo confirma al montarse), un navegador nuevo no abre nada más.
  const Body = slots[0].component;
  Body({ sessionId: 'conv', useTabInfo: () => ({ tab: { visible: true } }) });
  snapshot = { available: true, sessions: [...snapshot.sessions, { sessionId: 'ef56', since: 3, dshSessionIds: ['conv'] }] };
  emit();
  assert.equal(opened.length, 4, 'el panel ya está a la vista');

  // Uno de otra conversación no abre esta; al pasar a esa conversación, sí.
  snapshot = { available: true, sessions: [...snapshot.sessions, { sessionId: 'cd34', since: 2, dshSessionIds: ['otra'] }] };
  emit();
  assert.equal(opened.length, 4);
  current = 'otra';
  for (const fn of sessionListeners) fn();
  assert.deepEqual(plain(opened.at(-1)), ['otra', 'dsh-browser']);
});

test('una pestaña abierta con URL (enlace del chat) le pasa esa URL al panel', () => {
  const { t } = load();
  const slots = [];
  const host = {
    get: (name) => ({ sidebarRight: { openTabIn() {} }, sidebarRightTabs: { register: () => () => {} } })[name],
    slots: { register: (opts, component) => { slots.push({ opts, component }); return () => {}; } },
  };
  t.registerTab(host, { store: { getSnapshot: () => ({ sessions: [] }), subscribe: () => () => {}, acquire: () => () => {} }, rpc: async () => ({}) });
  const body = slots.find((s) => s.opts.key === 'dsh-better-sidebar:browser').component;
  const tree = body({ sessionId: 'conv', useTabInfo: () => ({ tab: { id: 't9', visible: true, navigation: { params: { url: 'https://ejemplo.com/a' } } } }) });
  assert.deepEqual(plain(tree.props.request), { key: 't9\nhttps://ejemplo.com/a', url: 'https://ejemplo.com/a' });
  assert.equal(tree.props.conversationId, 'conv');
});

test('tamaño para ajustar la ventana: ancho del panel y alto sin sus barras', () => {
  const { t } = load();
  const bar = (h) => ({ offsetHeight: h });
  const root = (w, hgt, bars) => ({ clientWidth: w, clientHeight: hgt, querySelector: (sel) => bars[sel] ?? null });
  assert.deepEqual(plain(t.panelViewport(root(420.6, 900, { '[data-dsh-browser-bar]': bar(40), '[data-dsh-browser-tabs]': bar(32), '[data-dsh-browser-foot]': bar(30) }))), { width: 421, height: 790 });
  assert.deepEqual(plain(t.panelViewport(root(400, 900, { '[data-dsh-browser-bar]': bar(40) }))), { width: 400, height: 790 }, 'recién abierto reserva lugar para pestañas y pie');
  assert.equal(t.panelViewport(root(0, 900, {})), null);
  assert.equal(t.panelViewport(null), null);
});

test('segundo ajuste: se calibra con la primera captura (ancho mínimo de Chrome y barra real)', () => {
  const { t } = load();
  const pending = { width: 344, height: 620 };
  assert.deepEqual(plain(t.refitPlan(pending, 0, 0)), { done: false });
  assert.deepEqual(plain(t.refitPlan(pending, 1894, 900)), { done: false }, 'captura anterior al ajuste: se espera otra');
  // Medido en la 3080: panel 344 px, la página salió 566x530 → alto proporcional + los 90 px que faltaron.
  assert.deepEqual(plain(t.refitPlan(pending, 566, 530)), { done: true, height: 1110 });
  assert.deepEqual(plain(t.refitPlan({ width: 648, height: 700 }, 640, 692)), { done: true }, 'ya entra: nada más');
  assert.deepEqual(plain(t.refitPlan({ width: 648, height: 700 }, 640, 610)), { done: true, height: 790 }, 'solo faltaba alto');
});

test('pedidos de URL: solo http/https, y se recuerdan entre recargas', () => {
  const { t } = load();
  assert.equal(t.tabRequest({ id: 'a', navigation: { params: { url: 'javascript:alert(1)' } } }), null);
  assert.equal(t.tabRequest({ id: 'a', navigation: {} }), null);
  assert.equal(t.tabRequest(null), null);
  assert.equal(t.tabRequest({ id: 'a', navigation: { params: { url: ' https://x.org ' } } }).url, 'https://x.org');
  const data = {};
  const storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
  const memory = t.createRequestMemory(storage);
  assert.equal(memory.has('k1'), false);
  memory.add('k1');
  assert.equal(t.createRequestMemory(storage).has('k1'), true, 'otra carga de la página lo recuerda');
  const broken = t.createRequestMemory({ getItem: () => '{roto', setItem: () => { throw new Error('lleno'); } });
  broken.add('k2');
  assert.equal(broken.has('k2'), true, 'sin almacenamiento sigue en memoria');
});

test('el CSS oculta de la guía las dos pestañas viejas', () => {
  const { t } = load();
  for (const kind of t.HIDDEN_GUIDE_KINDS) assert.ok(t.CSS.includes(`[data-sidebar-right-guide-entry="${kind}"]`), kind);
  assert.match(t.CSS, /display:none !important/u);
});

test('createFolderStore: agrupa pesta\u00f1as por carpetas, filtra, cuenta, persiste y elimina carpetas', () => {
  const { t } = load();
  const data = {};
  const storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
  const store = t.createFolderStore(storage);
  const tabs = [
    { tabId: 1, title: 'Doc 1', url: 'https://docs.example.com/1', active: true },
    { tabId: 2, title: 'Doc 2', url: 'https://docs.example.com/2', active: false },
    { tabId: 3, title: 'Repo', url: 'https://github.com/org/repo', active: false },
  ];

  store.assignBatch('conv-1', [
    { tabId: 1, url: 'https://docs.example.com/1', folderName: 'Ventana 1' },
    { tabId: 2, url: 'https://docs.example.com/2', folderName: 'Ventana 1' },
    { tabId: 3, url: 'https://github.com/org/repo', folderName: 'Ventana 2' },
  ], 'Importadas');

  const state = store.forConversation('conv-1');
  assert.equal(state.folders.length, 2);
  assert.equal(state.activeFolder, 'all', 'al importar varias carpetas deja activa la vista Todas');
  assert.deepEqual(plain(store.countsFor('conv-1', tabs)), { all: 3, 'folder-ventana-1': 2, 'folder-ventana-2': 1 });

  store.setActive('conv-1', 'folder-ventana-1');
  assert.deepEqual(plain(store.filterTabs('conv-1', tabs).map((x) => x.tabId)), [1, 2]);
  assert.equal(store.folderOfTab('conv-1', tabs[2]).name, 'Ventana 2');

  const reloaded = t.createFolderStore(storage);
  assert.equal(reloaded.forConversation('conv-1').folders.length, 2, 'persiste en localStorage');

  store.removeFolder('conv-1', 'folder-ventana-1');
  assert.equal(store.forConversation('conv-1').activeFolder, 'all', 'al borrar la carpeta activa vuelve a Todas');
  assert.equal(store.forConversation('conv-1').folders.length, 1);
});

test('filterImportFolders, formatCitation y citeInComposer: filtrado por carpetas y citas en el chat', () => {
  const { t } = load();
  const folders = [
    { folderId: 'w1', name: 'Ventana 1', tabs: [{ tabId: 1, title: 'Gu\u00eda DSH', url: 'https://dsh.local/guia', host: 'dsh.local' }] },
    { folderId: 'w2', name: 'Ventana 2', tabs: [{ tabId: 2, title: 'GitHub PR', url: 'https://github.com/pr/1', host: 'github.com' }] },
  ];
  const filtered = t.filterImportFolders(folders, 'github', { w2: 'Trabajo' });
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].targetName, 'Trabajo');
  assert.equal(filtered[0].tabs.length, 1);

  assert.equal(t.formatCitation({ kind: 'tab', tab: { title: 'Gu\u00eda DSH', url: 'https://dsh.local/guia' } }), '[Gu\u00eda DSH](https://dsh.local/guia)');
  assert.equal(
    t.formatCitation({ kind: 'folder', name: 'Ventana 1', tabs: folders[0].tabs }),
    'Pesta\u00f1as de la carpeta \u00abVentana 1\u00bb:\n- [Gu\u00eda DSH](https://dsh.local/guia)'
  );

  const paragraph = { textContent: '' };
  const input = { textContent: 'Revis\u00e1 esto:', querySelector: () => paragraph, focus() {} };
  const doc = { querySelector: (sel) => (sel === '[data-composer-input]' ? input : null) };
  assert.equal(t.citeInComposer(doc, '[Gu\u00eda DSH](https://dsh.local/guia)'), true);
  assert.equal(paragraph.textContent, 'Revis\u00e1 esto:\n[Gu\u00eda DSH](https://dsh.local/guia)');
});

test('panel vac\u00edo: ofrece importar pesta\u00f1as por carpetas e iniciar el navegador interno', () => {
  const { t } = load();
  const store = { getSnapshot: () => ({ available: true, sessions: [] }), subscribe: () => () => {}, acquire: () => () => {} };
  const Panel = t.makeBrowserPanel({ store, rpc: async () => ({}) });
  const tree = Panel({ conversationId: 'conv-1', visible: true });
  const serialized = JSON.stringify(tree);
  assert.match(serialized, /Escribe una direcci\u00f3n arriba/u);
  assert.match(serialized, /Importar pesta\u00f1as por carpetas/u);
  assert.match(serialized, /Iniciar navegador interno/u);
});

test('el botón «Abrir en mi navegador» envía la URL activa por el control autenticado', async () => {
  const { t } = load();
  const store = { getSnapshot: () => ({ available: true, sessions: [{ sessionId: 'nav1', since: 1, dshSessionIds: ['conv-1'], url: 'https://accounts.google.com/signin' }] }), subscribe: () => () => {}, acquire: () => () => {} };
  const calls = [];
  const Panel = t.makeBrowserPanel({ store, rpc: async (method, payload) => { calls.push({ method, payload }); return {}; } });
  const tree = Panel({ conversationId: 'conv-1', visible: true });
  const find = (node) => {
    if (!node || typeof node !== 'object') return null;
    if (node.props?.['data-dsh-browser-open-user'] === '') return node;
    for (const child of node.children || []) { const match = find(child); if (match) return match; }
    return null;
  };
  const button = find(tree);
  assert.ok(button);
  assert.equal(button.props['aria-label'], 'Abrir en mi navegador');
  await button.props.onClick();
  // Con la sesión activa se la pasa, para registrar la actividad de la persona en ella.
  assert.deepEqual(plain(calls), [{ method: 'open-user', payload: { url: 'https://accounts.google.com/signin', session: 'nav1' } }]);
});

test('permisos: estados conocidos, sin suponer grants y sin mostrar nombres ni valores arbitrarios', () => {
  const { t } = load();
  const rows = plain(t.permissionRows({ permissions: [
    { name: 'camera', state: 'granted' }, { name: 'microphone', state: 'denied' },
    { name: 'geolocation', state: 'prompt' }, { name: 'display-capture', state: 'unsupported' },
    { name: 'clipboard-read', state: '__proto__' }, { name: '<script>', state: 'granted' },
  ] }));
  assert.equal(rows.length, 7);
  const state = (name) => rows.find((row) => row.name === name);
  assert.equal(state('camera').text, 'Permitido');
  assert.equal(state('microphone').text, 'Bloqueado');
  assert.equal(state('geolocation').text, 'Requiere autorización');
  assert.equal(state('display-capture').text, 'No compatible');
  assert.equal(state('clipboard-read').text, 'Sin comprobar');
  assert.equal(state('notifications').state, 'unknown');
  assert.ok(t.permissionRows(null).every((row) => row.state === 'unknown'));
});

test('diagnóstico consulta TLS y permisos independientemente y descarta otra pestaña o URL', async () => {
  const { t } = load();
  const url = 'https://example.com/';
  const calls = [];
  const details = await t.readSiteDiagnostics(async (method, args) => {
    calls.push({ method, args });
    if (method === 'permissions') throw new Error('sin soporte');
    return { tab_id: 8, url, state: 'secure' };
  }, 'owned', 8, url);
  assert.equal(details.security.state, 'secure');
  assert.equal(details.permissions.error, 'sin soporte');
  assert.deepEqual(plain(calls), ['security', 'permissions'].map((method) => ({ method, args: { session: 'owned', tabId: 8 } })));
  const stale = await t.readSiteDiagnostics(async (method) => ({ tab_id: method === 'security' ? 9 : 8, url: method === 'permissions' ? url + 'else' : url }), 'owned', 8, url);
  assert.match(stale.security.error, /cambió/);
  assert.match(stale.permissions.error, /cambió/);
});

test('mergeTabs y removeTab: combina la pestaña viva del navegador interno con las pestañas virtuales de las carpetas', () => {
  const { t } = load();
  const data = {};
  const storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; } };
  const store = t.createFolderStore(storage);
  store.assignBatch('conv-2', [
    { tabId: 'virt:1', url: 'https://docs.example.com/1', title: 'Doc 1', folderName: 'Ventana 1', virtual: false },
    { tabId: 'virt:2', url: 'https://docs.example.com/2', title: 'Doc 2', folderName: 'Ventana 1', virtual: true },
    { tabId: 'virt:3', url: 'https://www.alibaba.com/item/9', title: 'Alibaba 9', folderName: 'Ventana 2', virtual: true },
  ], 'Importadas');
  const merged = store.mergeTabs('conv-2', [{ tabId: 1, title: 'Doc 1', url: 'https://docs.example.com/1', active: true }], 'https://docs.example.com/1');
  assert.equal(merged.length, 3, 'combina la pestaña viva con las 2 pestañas virtuales sin duplicar la activa');
  assert.deepEqual(plain(store.countsFor('conv-2', merged)), { all: 3, 'folder-ventana-1': 2, 'folder-ventana-2': 1 });
  store.removeTab('conv-2', merged[2]);
  const afterRemove = store.mergeTabs('conv-2', [{ tabId: 1, title: 'Doc 1', url: 'https://docs.example.com/1', active: true }], 'https://docs.example.com/1');
  assert.equal(afterRemove.length, 2, 'removeTab quita la pestaña virtual de la carpeta');
  store.clearConversation('conv-2');
  assert.equal(store.forConversation('conv-2').folders.length, 0, 'clearConversation limpia todas las carpetas de la conversación');
});
