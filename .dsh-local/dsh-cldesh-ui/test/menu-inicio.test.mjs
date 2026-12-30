// Pantalla de inicio: los menús del composer abrían hacia arriba, donde quedaban 46 px a 1280×600
// (menú «/») y 121 px las listas de /resume o /statusline, con el buscador cortado.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../lib/client.css', import.meta.url), 'utf8');

test('en la pantalla de inicio los menús del composer abren debajo y con altura propia', () => {
  assert.match(css, /\[class\*="_composerHero"\] \[data-composer-card\] \[data-composer-overlay\]:has\(\[data-menu-material\]\)\{top:100%\}/u);
  const rule = /\[class\*="_composerHero"\] \[data-composer-card\] \[data-composer-overlay\] \[data-menu-material\]\{([^}]*)\}/u.exec(css)?.[1] || '';
  assert.match(rule, /top:4px !important/u);
  assert.match(rule, /bottom:auto !important/u);
  assert.match(rule, /max-height:min\(400px, 42dvh\) !important/u);
});
