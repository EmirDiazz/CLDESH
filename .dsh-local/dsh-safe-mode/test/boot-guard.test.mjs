import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { STORAGE_KEY, bootGuard, bootGuardScript } from '../lib/boot-guard.js';
import { apply } from '../lib/index.js';

const OPTS = { storageKey: STORAGE_KEY, failureText: 'Failed to load plugins', maxRounds: 2, settleMs: 0, watchMs: 1000 };
const BSK = '@wxg-prc-cpg/browser-skill-dsh-plugin';
// El error real del 30/10/2026, tal como lo dibuja la pantalla de carga.
const REAL_ERROR = `HARNESS\nFailed to load plugins\n${BSK}\nfailed to apply loader entry 85a76c87 (${BSK}): keyed slot "tool.call.toolview" already has an entry for key "browser_inspect" at priority 0 (registered by Ba) — register at a different priority to shadow it (lowest renders)`;

function node() {
  const n = { children: [], attrs: {}, listeners: {}, textContent: '' };
  n.setAttribute = (k, v) => { n.attrs[k] = v; };
  n.append = (...kids) => { n.children.push(...kids); };
  n.addEventListener = (type, fn) => { n.listeners[type] = fn; };
  n.remove = () => { n.removed = true; };
  return n;
}

function fakeWindow({ stored, card } = {}) {
  const items = new Map(stored ? [[STORAGE_KEY, JSON.stringify(stored)]] : []);
  const body = node();
  const win = {
    reloads: 0,
    timers: [],
    warnings: [],
    localStorage: {
      getItem: (k) => (items.has(k) ? items.get(k) : null),
      setItem: (k, v) => { items.set(k, v); },
      removeItem: (k) => { items.delete(k); },
    },
    location: { reload() { win.reloads += 1; } },
    console: { warn: (m) => win.warnings.push(m), error() {} },
    setTimeout: (fn) => { win.timers.push(fn); return win.timers.length; },
    clearedTimers: [],
    clearTimeout(id) { win.clearedTimers.push(id); },
    MutationObserver: class { observe() {} disconnect() {} },
    card,
    document: {
      documentElement: {},
      body,
      querySelector(selector) {
        if (selector === '[data-dsh-boot]') return win.card ?? null;
        if (selector === '[data-dsh-safe-mode]') return body.children.find((c) => c.attrs && 'data-dsh-safe-mode' in c.attrs && !c.removed) ?? null;
        return null;
      },
      createElement: () => node(),
      createTextNode: (text) => ({ text }),
    },
  };
  win.stored = () => (items.has(STORAGE_KEY) ? JSON.parse(items.get(STORAGE_KEY)) : null);
  return win;
}

function loaderFor(ids, rev = 'r1') {
  return {
    mode: 'queue',
    create() {
      return { manifest: { rev, modules: [], plugins: ids.map((id) => ({ id, inject: [], immediately: false })) } };
    },
  };
}

const runTimers = (win) => { const t = win.timers.splice(0); for (const fn of t) fn(); };

test('el error real señala solo al plugin que falló al aplicarse, no a quien ya tenía la clave', () => {
  const guard = bootGuard(fakeWindow(), OPTS);
  assert.deepEqual(guard.findCulprits(REAL_ERROR, ['dsh-browser', BSK, 'dsh-cldesh-ui']), [BSK]);
});

test('sin el paréntesis del loader, nombra a los que aparecen como id completo', () => {
  const guard = bootGuard(fakeWindow(), OPTS);
  const text = 'Failed to load plugins\nweb boot: 1 entry did not activate\ndsh-widgets: pending (waiting for service: tools)';
  assert.deepEqual(guard.findCulprits(text, ['dsh-widgets', 'dsh-widgets-extra', 'dsh-browser']), [], 'una fila pending no demuestra cuál plugin falló');
  assert.deepEqual(guard.findCulprits('Failed to load plugins\ndsh-widgets: failed to activate', ['dsh-widgets']), ['dsh-widgets']);
  // `dsh-browser` dentro de una ruta o de otro id no cuenta.
  assert.deepEqual(guard.findCulprits('x/dsh-browser/lib y dsh-browser-x', ['dsh-browser']), []);
  assert.deepEqual(guard.findCulprits('falló dsh-browser.', ['dsh-browser']), ['dsh-browser']);
});

test('pending por dependencia no desactiva un complemento vecino sano', () => {
  const win = fakeWindow({ card: { textContent: 'Failed to load plugins\nweb boot: 1 entry did not activate\ndsh-browser: failed to apply\ndsh-cldesh-ui: pending (waiting for service: dsh-browser)' } });
  const guard = bootGuard(win, OPTS);
  assert.deepEqual(guard.findCulprits(win.card.textContent, ['dsh-browser', 'dsh-cldesh-ui']), ['dsh-browser']);
});
test('ante un fallo anota el plugin, recarga y en el próximo arranque lo saca del manifiesto', () => {
  const win = fakeWindow({ card: { textContent: REAL_ERROR } });
  bootGuard(win, OPTS);
  win.__ModuleLoader__ = loaderFor(['dsh-browser', BSK]);
  win.__ModuleLoader__.create({});
  win.document.querySelector('[data-dsh-boot]');
  // check() corre al empezar; con la tarjeta de error programa la decisión.
  runTimers(win);
  assert.equal(win.reloads, 1);
  const saved = win.stored();
  assert.equal(saved.rev, 'r1');
  assert.equal(saved.rounds, 1);
  assert.deepEqual(saved.disabled.map((d) => d.id), [BSK]);
  assert.match(saved.disabled[0].reason, /browser_inspect/u);

  // Recarga: mismo grafo, el plugin no se aplica y, al montar, aparece el aviso.
  const next = fakeWindow({ stored: saved, card: { textContent: 'HARNESS\nLoading plugins…' } });
  const g = bootGuard(next, OPTS);
  next.__ModuleLoader__ = loaderFor(['dsh-browser', BSK]);
  const system = next.__ModuleLoader__.create({});
  assert.deepEqual(system.manifest.plugins.map((p) => p.id), ['dsh-browser']);
  assert.equal(next.timers.length, 1, 'sin error en la pantalla de carga solo queda el corte del vigía');
  // La app monta: la pantalla de carga desaparece y queda el aviso con el botón para volver a lo normal.
  next.card = null;
  g.check();
  const notice = next.document.body.children.find((c) => 'data-dsh-safe-mode' in c.attrs);
  assert.ok(notice, 'hay aviso');
  assert.ok(notice.children.some((c) => c.textContent === BSK || c.children?.some((k) => k.textContent === BSK)), 'el aviso nombra el plugin');
  const retry = notice.children.find((c) => 'data-actions' in (c.attrs ?? {})).children[0];
  assert.equal(retry.textContent, 'Probar el arranque normal');
  retry.listeners.click();
  assert.equal(next.stored(), null);
  assert.equal(next.reloads, 1);
});

test('si el grafo cambió (reinicio, parche, código nuevo) vuelve a probar el arranque normal', () => {
  const win = fakeWindow({ stored: { rev: 'viejo', rounds: 1, disabled: [{ id: BSK }] } });
  bootGuard(win, OPTS);
  win.__ModuleLoader__ = loaderFor(['dsh-browser', BSK], 'nuevo');
  const system = win.__ModuleLoader__.create({});
  assert.deepEqual(system.manifest.plugins.map((p) => p.id), ['dsh-browser', BSK]);
  assert.equal(win.stored(), null);
});

test('un plugin desactivado que ya no está en el manifiesto limpia el modo seguro', () => {
  const win = fakeWindow({ stored: { rev: 'r1', rounds: 1, disabled: [{ id: BSK }] } });
  bootGuard(win, OPTS);
  win.__ModuleLoader__ = loaderFor(['dsh-browser'], 'r1');
  win.__ModuleLoader__.create({});
  assert.equal(win.stored(), null);
});

test('se detiene al llegar al tope de rondas y cuando no sabe a quién culpar', () => {
  const capped = fakeWindow({ stored: { rev: 'r1', rounds: 2, disabled: [{ id: 'a' }, { id: 'b' }] }, card: { textContent: 'Failed to load plugins\nc: failed' } });
  bootGuard(capped, OPTS);
  capped.__ModuleLoader__ = loaderFor(['a', 'b', 'c']);
  capped.__ModuleLoader__.create({});
  runTimers(capped);
  assert.equal(capped.reloads, 0);
  assert.equal(capped.stored().rounds, 2);
  assert.ok(capped.document.body.children.some((c) => 'data-dsh-safe-mode' in c.attrs));

  const unknown = fakeWindow({ card: { textContent: 'Failed to load plugins\nweb boot: algo raro' } });
  bootGuard(unknown, OPTS);
  unknown.__ModuleLoader__ = loaderFor(['a']);
  unknown.__ModuleLoader__.create({});
  runTimers(unknown);
  assert.equal(unknown.reloads, 0);
  assert.equal(unknown.stored(), null);
});

test('el texto «Failed to load plugins» fuera de la pantalla de carga no dispara nada', () => {
  const win = fakeWindow();
  win.document.body.textContent = 'Failed to load plugins';
  const guard = bootGuard(win, OPTS);
  win.__ModuleLoader__ = loaderFor(['a']);
  win.__ModuleLoader__.create({});
  guard.check();
  runTimers(win);
  assert.equal(win.reloads, 0);
});

test('envuelve un __ModuleLoader__ que ya existía y no lo envuelve dos veces', () => {
  const win = fakeWindow({ stored: { rev: 'r1', rounds: 1, disabled: [{ id: 'b' }] } });
  win.__ModuleLoader__ = loaderFor(['a', 'b']);
  const guard = bootGuard(win, OPTS);
  guard.wrapLoader(win.__ModuleLoader__);
  assert.deepEqual(win.__ModuleLoader__.create({}).manifest.plugins.map((p) => p.id), ['a']);
});

test('el script inyectado corre solo, sin imports, y no cierra la etiqueta <script>', () => {
  const text = bootGuardScript();
  assert.ok(!/<\/script/iu.test(text));
  const win = fakeWindow({ stored: { rev: 'r1', rounds: 1, disabled: [{ id: 'b' }] } });
  vm.runInNewContext(text, { window: win, Object, JSON, Array, Set, Date });
  win.__ModuleLoader__ = loaderFor(['a', 'b']);
  assert.deepEqual(win.__ModuleLoader__.create({}).manifest.plugins.map((p) => p.id), ['a']);
});

test('el plugin del servidor agrega el script al <head> del arranque', () => {
  const listeners = {};
  apply({ on: (event, fn) => { listeners[event] = fn; } });
  const table = [];
  listeners['webserver/index-inject'](table);
  assert.equal(table.length, 1);
  assert.equal(table[0].kind, 'script');
  assert.equal(table[0].placement, 'head');
  assert.match(table[0].text, /__ModuleLoader__/u);
});

test('el aviso de fallo dice qué hacer, se anuncia como alerta y copia el detalle', async () => {
  const win = fakeWindow({ card: { textContent: 'Failed to load plugins\nweb boot: algo raro' } });
  let copied = null;
  win.navigator = { clipboard: { writeText: async (text) => { copied = text; } } };
  win.location.href = 'http://127.0.0.1:3080/?token=secreto';
  bootGuard(win, { ...OPTS, logFolder: 'dsh-web-next' });
  win.__ModuleLoader__ = loaderFor(['a']);
  win.__ModuleLoader__.create({});
  runTimers(win);
  const notice = win.document.body.children.find((c) => 'data-dsh-safe-mode' in c.attrs);
  assert.match(notice.children.map((c) => c.textContent).join('\n'), /%LOCALAPPDATA%\\dsh-web-next\\dsh\.err\.log/u);
  assert.equal(notice.attrs.role, 'alert', 'un arranque roto se anuncia como alerta');
  const texts = notice.children.map((c) => c.textContent).join('\n');
  assert.match(texts, /CLDESH no pudo arrancar la interfaz/u);
  assert.match(texts, /Qué hacer: cierra CLDESH desde la bandeja/u, 'dice qué hacer');
  const actions = notice.children.find((c) => 'data-actions' in (c.attrs ?? {})).children;
  assert.deepEqual(actions.map((b) => b.textContent), ['Probar el arranque normal', 'Copiar el detalle']);
  actions[1].listeners.click();
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(copied, /No pude saber qué complemento falló/u);
  assert.match(copied, /token=…/u, 'el detalle copiado no lleva el token');
  assert.doesNotMatch(copied, /secreto/u);
  assert.equal(actions[1].textContent, 'Detalle copiado');
});

test('el aviso de arranque sin un complemento es un estado, nombra el motivo sin raya y se puede ocultar', () => {
  const win = fakeWindow({ stored: { rev: 'r1', rounds: 1, disabled: [{ id: BSK, reason: 'falló al aplicarse' }] }, card: { textContent: 'HARNESS' } });
  const guard = bootGuard(win, OPTS);
  win.__ModuleLoader__ = loaderFor(['dsh-browser', BSK]);
  win.__ModuleLoader__.create({});
  guard.check();
  win.card = null;
  guard.check();
  const notice = win.document.body.children.find((c) => 'data-dsh-safe-mode' in c.attrs);
  assert.equal(notice.attrs.role, 'status');
  assert.match(notice.children[1].textContent, /CLDESH arrancó sin un complemento/u);
  const reason = notice.children.find((c) => c.children?.some((k) => k.textContent === BSK));
  assert.ok(reason.children.some((k) => k.text === ': falló al aplicarse'), 'motivo con dos puntos, sin raya');
  const actions = notice.children.find((c) => 'data-actions' in (c.attrs ?? {})).children;
  assert.deepEqual(actions.map((b) => b.textContent), ['Probar el arranque normal', 'Copiar el detalle', 'Ocultar']);
  actions[2].listeners.click();
  assert.equal(win.stored().hidden, true, 'Ocultar persiste en el mismo grafo');
  const reloaded = fakeWindow({ stored: win.stored(), card: { textContent: 'HARNESS' } });
  const again = bootGuard(reloaded, OPTS);
  reloaded.__ModuleLoader__ = loaderFor(['dsh-browser', BSK]);
  reloaded.__ModuleLoader__.create({});
  reloaded.card = null;
  again.check();
  assert.equal(reloaded.document.querySelector('[data-dsh-safe-mode]'), null, 'no reaparece tras recargar el mismo fallo');
});

test('Escape oculta el aviso de modo seguro y no el de arranque roto', () => {
  const keys = [];
  const win = fakeWindow({ stored: { rev: 'r1', rounds: 1, disabled: [{ id: BSK, reason: 'falló al aplicarse' }] }, card: { textContent: 'HARNESS' } });
  win.addEventListener = (type, fn) => { keys.push(fn); };
  win.removeEventListener = () => { keys.length = 0; };
  const guard = bootGuard(win, OPTS);
  win.__ModuleLoader__ = loaderFor(['dsh-browser', BSK]);
  win.__ModuleLoader__.create({});
  guard.check();
  win.card = null;
  guard.check();
  assert.equal(keys.length, 1);
  keys[0]({ key: 'Enter', preventDefault() { throw new Error('Enter no oculta'); } });
  keys[0]({ key: 'Escape', preventDefault() {} });
  assert.equal(win.stored().hidden, true);
  assert.equal(win.document.querySelector('[data-dsh-safe-mode]'), null);
});

test('estilos: botones de 44 px, foco visible y tema oscuro de la app', () => {
  const text = bootGuardScript();
  assert.match(text, /min-height:44px/u);
  assert.match(text, /focus-visible/u);
  assert.match(text, /\[data-ds-dark-theme\] \[data-dsh-safe-mode\]/u, 'sigue el tema oscuro de la app, no solo el del sistema');
  assert.match(text, /html:has\(\[data-dsh-boot\]\) \[data-dsh-safe-mode\]/u, 'en la pantalla de carga sigue al sistema, como ella');
  assert.doesNotMatch(text, /—/u, 'sin raya larga en los textos');
});

test('repara dsh.workspace.view.v5 sin sessionUpdatedAtByAccount y limpia JSON corrupto', () => {
  const win = fakeWindow();
  win.localStorage.setItem('dsh.workspace.view.v5', JSON.stringify({
    groupBy: 'workspace',
    orderBy: 'updated',
    groupExpansion: { a: true },
    sessionOrderByAccount: null,
    archivedFilter: 'default',
  }));
  bootGuard(win, OPTS);
  const repaired = JSON.parse(win.localStorage.getItem('dsh.workspace.view.v5'));
  assert.deepEqual(repaired, {
    groupBy: 'workspace',
    orderBy: 'updated',
    groupExpansion: { a: true },
    sessionOrderByAccount: {},
    sessionUpdatedAtByAccount: {},
    archivedFilter: 'default',
  });

  const corrupt = fakeWindow();
  corrupt.localStorage.setItem('dsh.workspace.view.v5', '{broken');
  bootGuard(corrupt, OPTS);
  assert.equal(corrupt.localStorage.getItem('dsh.workspace.view.v5'), null);
});

test('si no puede guardar la exclusión, avisa sin entrar en un bucle de recargas', () => {
  const win = fakeWindow({ card: { textContent: 'Failed to load plugins\na: failed' } });
  win.localStorage.setItem = () => { throw new Error('almacenamiento bloqueado'); };
  bootGuard(win, OPTS);
  win.__ModuleLoader__ = loaderFor(['a']);
  win.__ModuleLoader__.create({});
  runTimers(win);
  assert.equal(win.reloads, 0);
  const notice = win.document.querySelector('[data-dsh-safe-mode]');
  assert.equal(notice.attrs.role, 'alert');
  assert.match(notice.children.map((child) => child.textContent).join('\n'), /No se pudo guardar la exclusión/u);
});

test('el arranque sano no consulta innerText y cancela el vigía', () => {
  const win = fakeWindow({ card: {
    textContent: 'Loading plugins…',
    get innerText() { assert.fail('el arranque sano no necesita leer el layout'); },
  } });
  const guard = bootGuard(win, OPTS);
  win.card = null;
  guard.check();
  assert.deepEqual(win.clearedTimers, [1]);
});

test('si el fallo desaparece antes de estabilizarse, mantiene el vigía sin excluir nada', () => {
  const win = fakeWindow({ card: { textContent: 'Failed to load plugins\na: failed' } });
  const guard = bootGuard(win, OPTS);
  win.__ModuleLoader__ = loaderFor(['a']);
  win.__ModuleLoader__.create({});
  win.card = { textContent: 'Loading plugins…' };
  win.timers[0]();
  assert.equal(win.stored(), null);
  assert.equal(win.document.querySelector('[data-dsh-safe-mode]'), null);
  win.card = { textContent: 'Failed to load plugins\na: failed' };
  guard.check();
  win.timers.at(-1)();
  assert.equal(win.reloads, 1);
});

test('0.3: un complemento que falla se salta sin romper el arranque, y se avisa cuál', () => {
  const win = fakeWindow({ card: { textContent: 'HARNESS\nLoading plugins…' } });
  const shown = [];
  win.console.warn = (m) => shown.push(m);
  const original = win.console.warn;
  const guard = bootGuard(win, OPTS);
  win.__ModuleLoader__ = loaderFor(['dsh-widgets', 'dsh-browser']);
  win.__ModuleLoader__.create({});
  // Texto real del host (lib de la web, 0.3.0-rc.2).
  win.console.warn('web boot: warning: 2 entries did not activate\ndsh-widgets: failed: Error: boom\ndsh-browser: pending (waiting for service: tools)');
  assert.equal(shown.length, 1, 'el aviso de consola sigue saliendo');
  win.card = null;
  guard.check();
  const notice = win.document.querySelector('[data-dsh-safe-mode]');
  assert.ok(notice, 'hay aviso');
  const text = JSON.stringify(notice.children.map((c) => [c.textContent, c.children.map((x) => x.textContent ?? x.text)]));
  assert.match(text, /arrancó sin un complemento que falló/u);
  assert.match(text, /dsh-widgets/u);
  assert.doesNotMatch(text, /dsh-browser/u, 'lo que solo espera un servicio no es un fallo');
  assert.equal(win.reloads, 0);
  assert.equal(win.console.warn, original, 'al terminar el arranque devuelve console.warn');
});
