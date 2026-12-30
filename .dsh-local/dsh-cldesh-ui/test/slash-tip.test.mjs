// Globo del menú «/»: el host muestra «Objetivo» como nombre y esconde el alias «goal». El globo decía
// «/Objetivo», que no es un comando, y a 390 px caía encima de las filas del menú.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

/** Monta el globo sobre un menú mínimo y devuelve el elemento del globo tras pasar el puntero por la fila. */
function hoverRow({ viewport = [1280, 800], menu = [422, 722, 357, 693], name = 'Objetivo', alias = 'goal', tipSize = [300, 70], composer = null } = {}) {
  const [vw, vh] = viewport;
  const [left, right, top, bottom] = menu;
  const rect = (l, r, t, b) => () => ({ left: l, right: r, top: t, bottom: b, width: r - l, height: b - t });
  const made = [];
  const listeners = {};
  const element = () => {
    const el = {
      children: [], attrs: {}, style: {}, dataset: {}, hidden: false, textContent: '',
      setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; },
      appendChild(child) { this.children.push(child); return child; }, remove() {},
      getBoundingClientRect: rect(0, tipSize[0], 0, tipSize[1]),
    };
    made.push(el);
    return el;
  };
  const field = (value) => (value ? { textContent: value } : null);
  const row = {
    id: 'dsh-slash-option-command-0',
    querySelector: (s) => (s.includes('_itemName') ? field(name) : s.includes('_itemAlias') ? field(alias)
      : s.includes('_itemDescription') ? field('Definir o ver el objetivo') : null),
    closest: () => row, getAttribute: () => null, setAttribute() {}, removeAttribute() {},
    getBoundingClientRect: rect(left, right, top + 30, top + 54),
  };
  const listbox = { getAttribute: () => null, getBoundingClientRect: rect(left, right, top, bottom - 30) };
  const menuEl = {
    isConnected: true, getClientRects: () => [1], contains: () => true, querySelectorAll: () => [],
    querySelector: (s) => (s === '[role="listbox"]' ? listbox : row),
    getBoundingClientRect: rect(left, right, top, bottom),
  };
  const document = {
    body: element(), documentElement: { clientWidth: vw, clientHeight: vh },
    createElement: element, getElementById: () => row, querySelectorAll: () => [menuEl],
    querySelector: () => (composer ? { getBoundingClientRect: rect(16, 368, ...composer) } : null),
    addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener() {},
  };
  let helpers;
  const window = { innerWidth: vw, innerHeight: vh, addEventListener() {}, removeEventListener() {}, __ModuleLoader__: { load({ factory }) { helpers = factory(() => ({ createElement() {}, useState() {}, useEffect() {} })).__test; } } };
  vm.runInNewContext(source, {
    window, document, console, URL, URLSearchParams, setTimeout, clearTimeout,
    MutationObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame: (fn) => { fn(); return 0; },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible' }),
  });
  helpers.installSlashTip(new Map([['goal', '<objetivo>']]));
  listeners.mouseover({ target: row });
  const tip = made.find((el) => el.attrs['data-cldesh-ui-slash-tip'] !== undefined);
  const usage = tip.children.find((el) => el.attrs['data-tip-usage'] !== undefined);
  return { tip, usage: usage?.textContent };
}

test('el globo nombra el comando real aunque la fila muestre el rótulo en español', () => {
  assert.equal(hoverRow().usage, '/goal <objetivo>');
  assert.equal(hoverRow({ name: 'loop', alias: null }).usage, '/loop');
});

test('sin lugar al costado, el globo va debajo o arriba del menú y nunca encima de las filas', () => {
  const below = hoverRow({ viewport: [390, 844], menu: [17, 317, 329, 683] });
  assert.equal(below.tip.style.top, '689px');
  const above = hoverRow({ viewport: [390, 844], menu: [17, 317, 400, 800] });
  assert.equal(above.tip.style.top, '324px');
  const none = hoverRow({ viewport: [390, 450], menu: [17, 317, 40, 420] });
  assert.equal(none.tip.hidden, true);
  // En la pantalla de inicio arriba está el composer: antes que taparlo, no se muestra.
  const covering = hoverRow({ viewport: [390, 844], menu: [17, 317, 400, 800], composer: [260, 390] });
  assert.equal(covering.tip.hidden, true);
});

test('con lugar al costado sigue a la derecha, a la altura de la fila', () => {
  const side = hoverRow();
  assert.equal(side.tip.style.left, '728px');
  assert.equal(side.tip.style.top, '385px');
  assert.equal(side.tip.hidden, false);
});
