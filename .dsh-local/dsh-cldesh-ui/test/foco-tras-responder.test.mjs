// Responder una aprobación, pregunta o plan con el teclado dejaba el foco en <body>: lo que se escribía
// a continuación se perdía. El foco vuelve al composer cuando la tarjeta se va y la tecla ya se soltó.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');

function mount() {
  const listeners = {};
  const body = { isConnected: true };
  const state = { card: true, focused: 0, timers: [], mutate: () => {} };
  const composer = { focus: () => { state.focused += 1; document.activeElement = composer; } };
  const document = {
    body, activeElement: body,
    querySelector: (s) => (s.includes('data-approval-key') ? (state.card ? {} : null) : s === '[data-composer-input]' ? composer : null),
    addEventListener: (type, fn) => { listeners[type] = fn; },
    removeEventListener: (type) => { delete listeners[type]; },
  };
  let helpers;
  const window = { __ModuleLoader__: { load({ factory }) { helpers = factory(() => ({ createElement() {}, useState() {}, useEffect() {} })).__test; } } };
  vm.runInNewContext(source, {
    window, document, console, URL, URLSearchParams,
    MutationObserver: class { constructor(fn) { state.mutate = () => fn([]); } observe() {} disconnect() {} },
    setTimeout: (fn) => { state.timers.push(fn); return state.timers.length; }, clearTimeout() {},
  });
  const dispose = helpers.installPromptFocusReturn();
  const run = () => { for (const fn of state.timers.splice(0)) fn(); };
  return { state, document, listeners, run, dispose };
}

const key = (name, extra = {}) => ({ key: name, repeat: false, ...extra });

test('Enter en la tarjeta: al irse, el foco vuelve al composer una vez soltada la tecla', () => {
  const app = mount();
  app.listeners.keydown(key('Enter'));
  app.state.card = false;
  app.state.mutate(); app.run();
  assert.equal(app.state.focused, 0, 'con la tecla apretada no se enfoca: su repetición enviaría el borrador');
  app.listeners.keyup(key('Enter')); app.run();
  assert.equal(app.state.focused, 1);
});

test('el atajo Ctrl+Shift+Backspace también devuelve el foco', () => {
  const app = mount();
  app.listeners.keydown(key('Backspace', { ctrlKey: true, shiftKey: true }));
  app.listeners.keyup(key('Backspace'));
  app.state.card = false;
  app.state.mutate(); app.run();
  assert.equal(app.state.focused, 1);
});

test('con el ratón o el dedo no se enfoca, ni si el foco ya está en otro lado', () => {
  const clicked = mount();
  clicked.listeners.keydown(key('Enter')); clicked.listeners.keyup(key('Enter'));
  clicked.listeners.pointerdown({});
  clicked.state.card = false; clicked.state.mutate(); clicked.run();
  assert.equal(clicked.state.focused, 0, 'en el celular abriría el teclado');
  const elsewhere = mount();
  elsewhere.listeners.keydown(key('Escape')); elsewhere.listeners.keyup(key('Escape'));
  elsewhere.document.activeElement = { isConnected: true };
  elsewhere.state.card = false; elsewhere.state.mutate(); elsewhere.run();
  assert.equal(elsewhere.state.focused, 0);
});

test('sin tarjeta a la vista las teclas no hacen nada, y al desmontar se quitan los oyentes', () => {
  const app = mount();
  app.state.card = false;
  app.listeners.keydown(key('Enter')); app.listeners.keyup(key('Enter'));
  app.state.mutate(); app.run();
  assert.equal(app.state.focused, 0);
  app.dispose();
  assert.deepEqual(Object.keys(app.listeners), []);
});
