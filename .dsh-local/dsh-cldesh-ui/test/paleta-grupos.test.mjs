// Paleta Ctrl+P: al buscar, los resultados van por relevancia y las habilidades quedan intercaladas. Los
// encabezados «Habilidades» se repetían con la misma clave de React y quedaban pegados en la lista, vacíos.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
let helpers;
const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat() }),
  useState: (value) => [value, () => {}],
  useEffect: () => {},
};
vm.runInNewContext(source, {
  window: { __ModuleLoader__: { load({ factory }) { helpers = factory(() => React).__test; } } },
  console, URL, URLSearchParams,
});

const COMMANDS = [
  ['/status', 'Estado de la sesión'],
  ['/restart', 'Reiniciar CLDESH: aplica el estado nuevo'],
  ['/statusline', 'Elegir qué se muestra'],
  ['/state-machine', 'Diseñar estados', 'skill'],
  ['/usage', 'Uso acumulado'],
  ['/stale-check', 'Revisar estado viejo', 'skill'],
];

function headers(query) {
  const controller = helpers.createPaletteController({ commands: () => COMMANDS, recent: () => ['usage'] });
  controller.open();
  controller.setQuery(query);
  const tree = helpers.makeCommandPalette(controller)();
  const found = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (node.props?.['data-cldesh-ui-palette-group']) found.push(node);
    for (const child of node.children || []) walk(child);
  };
  walk(tree);
  return found;
}

test('al buscar no hay encabezados de grupo entre los resultados', () => {
  assert.equal(headers('sta').length, 0);
});

test('sin búsqueda cada grupo aparece una vez y con clave propia', () => {
  const list = headers('');
  assert.deepEqual(list.map((node) => node.children.join('')), ['Recientes', 'Todos los comandos', 'Habilidades']);
  assert.equal(new Set(list.map((node) => node.props.key)).size, list.length);
});
