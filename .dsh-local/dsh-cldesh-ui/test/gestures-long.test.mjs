// Mensajes largos: el lector de comandos corre en cada envío y dentro del pre-step, así que no puede
// volverse cuadrático. Antes, 50 000 espacios seguidos tardaban 5 s y 100 000 comillas sin cerrar, 22 s.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { composePlan } from '../lib/gestures.js';
import { messageControls } from '../lib/compose.js';

const options = { isCommand: () => false };
const timed = (text) => {
  const start = performance.now();
  const plan = composePlan(text, options);
  if (plan) messageControls(text, plan);
  return { plan, ms: performance.now() - start };
};

test('una tanda larga de espacios o de comillas sin cerrar no bloquea', () => {
  for (const [label, text, rest] of [
    ['espacios', `a${' '.repeat(100_000)}b /goal`, `a${' '.repeat(100_000)}b`],
    ['comillas', `${'“'.repeat(100_000)} /goal`, '“'.repeat(100_000)],
  ]) {
    const { plan, ms } = timed(text);
    assert.equal(plan?.text, rest, label);
    assert.ok(ms < 2000, `${label}: ${ms.toFixed(0)} ms`);
  }
});

test('el resultado no cambia: espacios al final de línea y comillas cerradas siguen igual', () => {
  assert.equal(composePlan('uno  /goal \ndos\t \n«/goal» tres', options).text, 'uno\ndos\n«/goal» tres');
});
