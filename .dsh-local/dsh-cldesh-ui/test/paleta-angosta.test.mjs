// Paleta (Ctrl+P) a 390×844: con margen superior de 6vh y altura 100dvh - 32px, el panel terminaba en
// 863 px y el pie («Enter ejecutar · Esc cerrar») quedaba fuera de la pantalla.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../lib/client.css', import.meta.url), 'utf8');

test('en pantalla angosta el margen superior más la altura de la paleta caben en la ventana', () => {
  const top = /\[data-cldesh-ui-palette\]\{padding-top:max\((\d+)px, (\d+)dvh\)\}/u.exec(css);
  const height = /\[data-cldesh-ui-palette-panel\]\{width:calc\(100vw - 16px\);max-height:calc\(100dvh - max\((\d+)px, (\d+)dvh\) - (\d+)px\)\}/u.exec(css);
  assert.ok(top && height, 'faltan las reglas angostas de la paleta');
  const [, minTop, shareTop] = top.map(Number);
  const [, minCut, shareCut, bottom] = height.map(Number);
  for (const viewport of [480, 640, 844, 1000]) {
    const offset = Math.max(minTop, (viewport * shareTop) / 100);
    const panel = viewport - Math.max(minCut, (viewport * shareCut) / 100) - bottom;
    assert.ok(offset + panel <= viewport, `a ${viewport} px la paleta llega a ${offset + panel}`);
  }
});
