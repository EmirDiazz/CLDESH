// Guardia del preset: las filas de workflow, ralph y del trabajador de subagentes tienen que seguir
// montadas con su configuración. `scripts/audit-composition.mjs --preset` las ve, pero nada impedía que
// una reconstrucción las perdiera en silencio (es justo lo que `build-multi-agent.mjs` puede hacer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const preset = readFileSync(path.join(root, '.dsh-local', 'agent-presets', 'multi-agent', 'agent.cordis.yml'), 'utf8');

/** Bloque YAML de una fila (`- id: <id>` … hasta la siguiente fila del mismo nivel). */
function rowBlock(id) {
  const lines = preset.split(/\r?\n/u);
  const start = lines.findIndex((line) => line.trim() === `- id: ${id}`);
  if (start === -1) return undefined;
  const indent = lines[start].search(/\S/u);
  const block = [lines[start]];
  for (const line of lines.slice(start + 1)) {
    const isRow = /^\s*- id: /u.test(line);
    if (isRow && line.search(/\S/u) === indent) break;
    block.push(line);
  }
  return block.join('\n');
}

test('command-goal conserva el envoltorio local en el nivel del agente', () => {
  const block = rowBlock('command-goal');
  assert.ok(block, 'falta command-goal');
  assert.match(block, /name: dsh-cldesh-ui\/goal/u);
  assert.match(preset, /^- id: command-goal$/mu);
});

test('los subagentes ACP de Cline, OpenCode, Kiro y Devin siguen montados con su conexión', () => {
  for (const [id, provider, tool] of [['tool-subagent-cline', 'cline', 'acp_cline'], ['tool-subagent-cline-free', 'cline-free', 'acp_cline_free'], ['tool-subagent-opencode', 'opencode', 'acp_opencode'], ['tool-subagent-opencode-free', 'opencode-free', 'acp_opencode_free'], ['tool-subagent-kiro', 'kiro', 'acp_kiro'], ['tool-subagent-devin', 'devin', 'acp_devin']]) {
    const block = rowBlock(id);
    assert.ok(block, `falta la fila ${id}`);
    assert.match(block, /name: dsh-extra-tools\/subagent/u);
    assert.match(block, new RegExp(`provider: ${provider}`, 'u'));
    assert.match(block, new RegExp(`toolName: ${tool}`, 'u'));
  }
});

test('tool-workflow sigue en el preset', () => {
  assert.ok(rowBlock('tool-workflow'), 'falta la fila tool-workflow');
  assert.match(rowBlock('tool-workflow'), /@deepseek-ai\/dsh-tool-workflow/u);
});

test('workflow-worker-thread sigue montado con su trabajador de subagentes', () => {
  const block = rowBlock('workflow-worker-thread');
  assert.ok(block, 'falta la fila workflow-worker-thread');
  assert.match(block, /@deepseek-ai\/dsh-workflow-worker-thread/u);
  // El perfil usa el trabajador de subagentes por proceso (`spawn`): el plugin `-worker-thread`
  // monta el **runtime**, no el trabajador; así está hoy en el preset vivo.
  assert.match(block, /provider: spawn/u);
});

test('tool-ralph conserva su tope de rondas y el trabajador de subagentes', () => {
  const block = rowBlock('tool-ralph');
  assert.ok(block, 'falta la fila tool-ralph');
  assert.match(block, /maxRounds: 64/u, 'el tope de rondas del ralph');
  assert.match(block, /subagentProvider: spawn/u);
});

// Catálogo gratuito de OpenCode: una fila por modelo fijado. Las tres piezas tienen que coincidir o el
// subagente no arma: el `provider` de la fila, el `providerName` de su fila del parche (de donde sale el
// `toolName`, `acp_` + el proveedor con guiones bajos) y el `--model` que recibe el relay.
const freeOpencodeModels = [
  ['', 'opencode/big-pickle'],
  ['-beam', 'opencode/beam-free'],
  ['-crouton-alpha', 'opencode/crouton-alpha-free'],
  ['-deepseek-v4-1-flash', 'opencode/deepseek-v4.1-flash-free'],
  ['-flint-40b', 'opencode/flint-40b-free'],
  ['-glm-5-3-flash', 'opencode/glm-5.3-flash-free'],
  ['-iceman', 'opencode/iceman-free'],
  ['-inkling-2-small', 'opencode/inkling-2-small-free'],
  ['-longcat-2-5', 'opencode/longcat-2.5-free'],
  ['-mimo-v2-6-flash', 'opencode/mimo-v2.6-flash-free'],
  ['-nemotron-3-5-lightning', 'opencode/nemotron-3.5-lightning-free'],
  ['-nemotron-3-5-super-vl', 'opencode/nemotron-3.5-super-vl-free'],
];

test('cada modelo gratuito de OpenCode tiene su fila con el modelo fijado', () => {
  const patch = readFileSync(path.join(root, 'cordis.patch.yml'), 'utf8');
  for (const [suffix, model] of freeOpencodeModels) {
    const provider = `opencode-free${suffix}`;
    const toolName = `acp_${provider.replace(/-/gu, '_')}`;
    const block = rowBlock(`tool-subagent-opencode-free${suffix}`);
    assert.ok(block, `falta la fila tool-subagent-opencode-free${suffix}`);
    assert.match(block, /name: dsh-extra-tools\/subagent/u);
    assert.ok(block.includes(`provider: ${provider}`), `la fila ${provider} no declara su proveedor`);
    assert.ok(block.includes(`toolName: ${toolName}`), `la fila ${provider} no usa ${toolName}`);
    // El bloque del parche es corto: proveedor y modelo caen dentro de la misma ventana.
    const row = new RegExp(`- id: subagent-opencode-free${suffix}\\r?\\n[\\s\\S]{0,500}?- '${model.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}'`, 'u');
    assert.match(patch, row, `el parche no fija ${model} en subagent-opencode-free${suffix}`);
  }
});

test('la compactación local permite 32768 tokens con umbral 0.65', () => {
  const block = rowBlock('compaction-basic');
  assert.ok(block, 'falta la fila compaction-basic (dsh-extra-tools/compaction)');
  assert.match(block, /name: dsh-extra-tools\/compaction/u);
  assert.match(block, /maxTokens: 32768/u);
  assert.match(block, /thresholdRatio: 0\.65/u);
});
