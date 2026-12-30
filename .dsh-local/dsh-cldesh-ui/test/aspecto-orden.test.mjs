// Ajustes → Aspecto: «Carga» tiene 78 opciones. Con «Ícono» debajo de ellas había que desplazar varias
// pantallas para encontrarlo (unos 2.700 px a 390 de ancho). La lista larga va al final.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
let helpers;
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
  useState: (value) => [value, () => {}],
  useRef: () => ({ current: null }),
  useEffect: () => {},
  useMemo: (make) => make(),
};
vm.runInNewContext(source, {
  window: { __ModuleLoader__: { load({ factory }) { helpers = factory(() => React).__test; } } },
  console, URL, URLSearchParams, setTimeout, clearTimeout,
});

test('las secciones cortas quedan a la vista antes de la lista de cargas', () => {
  const appearance = helpers.createAppearance({ request: async () => ({}) });
  const Section = helpers.makeAppearanceSection(appearance);
  const tree = Section({});
  const legends = tree.children
    .filter((child) => child && child.type === 'fieldset')
    .map((fieldset) => fieldset.children.find((child) => child?.type === 'legend').children.join(''));
  assert.deepEqual(legends, ['Color', 'Ícono', 'Carga']);
});
