// Inventario legible (sin ejecutar agentes) y comparación de catálogos con motivo por fila.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Context } from '@deepseek-ai/cordis';
import pin from '../cline.json' with { type: 'json' };
import { ExternalAgents, formatInventory, inspectInventory } from '../lib/index.js';
import { COMPARISON_REASONS, formatSourceComparison, mapSourceModels, resolveDevinCommand, resolveKiroCommand, summarizeSourceModels } from '../lib/sources.js';
import { main } from '../../../scripts/external-agents-inventory.mjs';

async function withCline(fn) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-inventory-test-'));
  try {
    await mkdir(join(root, `cline-${pin.version}`, 'bin'), { recursive: true });
    await writeFile(join(root, `cline-${pin.version}`, 'bin', 'cline.exe'), 'mock');
    await writeFile(join(root, 'installed.json'), JSON.stringify({ ...pin }));
    return await fn(root);
  } finally { await rm(root, { recursive: true, force: true }); }
}

test('inventario sin Cline ni OpenCode: estado por agente y nada se ejecuta', async () => {
  const { rows } = await inspectInventory({ root: join(tmpdir(), 'no-existe-cline'), env: {}, hash: async () => { throw new Error('no debe leer'); } });
  assert.deepEqual(rows.map((row) => [row.id, row.installed, row.state, row.hash]), [
    ['cline', false, 'not_installed', 'n/a'], ['opencode', false, 'not_installed', 'n/a'], ['kiro', false, 'not_installed', 'n/a'], ['devin', false, 'not_installed', 'n/a'], ['zed', false, 'unsupported', 'n/a'],
  ]);
  const table = formatInventory({ rows });
  assert.match(table, /^Agente\s+Instalado\s+Versión\s+Hash\s+Estado\s+Nota/u);
  assert.match(table, /Cline\s+no\s+—\s+—\s+no instalado/u);
  assert.match(table, /Zed\s+no\s+—\s+—\s+sin integración/u);
});

test('inventario con Kiro CLI: se encuentra por su carpeta de instalación y pide su propia sesión', async () => {
  const localAppData = await mkdtemp(join(tmpdir(), 'dsh-kiro-test-'));
  try {
    await mkdir(join(localAppData, 'Kiro-Cli'), { recursive: true });
    await writeFile(join(localAppData, 'Kiro-Cli', 'kiro-cli.exe'), 'mock');
    const env = { LOCALAPPDATA: localAppData };
    const { rows } = await inspectInventory({ root: join(tmpdir(), 'no-existe-cline'), env });
    const kiro = rows.find((row) => row.id === 'kiro');
    assert.deepEqual([kiro.installed, kiro.hash, kiro.state], [true, 'unpinned', 'needs_setup']);
    assert.match(kiro.note, /kiro-cli login/u);
    // `.cmd` nunca vale como comando: necesitaría shell, y este transporte jamás lo enciende.
    assert.equal(resolveKiroCommand({ env: { PATH: 'C:\\x', DSH_KIRO_BIN: 'C:\\x\\kiro-cli.cmd' }, exists: (p) => p.endsWith('kiro-cli.cmd') }), undefined);
    assert.equal(resolveKiroCommand({ env: { DSH_KIRO_BIN: join(localAppData, 'Kiro-Cli', 'kiro-cli.exe') } }), join(localAppData, 'Kiro-Cli', 'kiro-cli.exe'));
  } finally { await rm(localAppData, { recursive: true, force: true }); }
});

test('inventario con Devin CLI: se encuentra en %LOCALAPPDATA%\\devin\\cli\\bin y pide su propia sesión', async () => {
  const localAppData = await mkdtemp(join(tmpdir(), 'dsh-devin-test-'));
  try {
    const dir = join(localAppData, 'devin', 'cli', 'bin');
    await mkdir(dir, { recursive: true });
    const exe = join(dir, 'devin.exe');
    await writeFile(exe, 'mock');
    const env = { LOCALAPPDATA: localAppData };
    const { rows } = await inspectInventory({ root: join(tmpdir(), 'no-existe-cline'), env });
    const devin = rows.find((row) => row.id === 'devin');
    assert.deepEqual([devin.installed, devin.hash, devin.state], [true, 'unpinned', 'needs_setup']);
    assert.match(devin.note, /devin auth login/u);
    assert.equal(resolveDevinCommand({ env: { DSH_DEVIN_BIN: exe } }), exe);
    // `.cmd` nunca vale como comando: necesitaría shell, y este transporte jamás lo enciende.
    assert.equal(resolveDevinCommand({ env: { DSH_DEVIN_BIN: join(dir, 'devin.cmd') }, exists: (p) => p.endsWith('devin.cmd') }), undefined);
    assert.equal(resolveDevinCommand({ env: {} }), undefined);
  } finally { await rm(localAppData, { recursive: true, force: true }); }
});

test('inventario con Cline: versión, hash verificado o no, y bloqueo por sandbox del último sondeo', async () => {
  await withCline(async (root) => {
    const plain = await inspectInventory({ root, env: {}, opencodeCommand: 'C:/oc/opencode.exe' });
    assert.equal(plain.rows[0].version, pin.version);
    assert.equal(plain.rows[0].hash, 'unchecked');
    assert.equal(plain.rows[1].state, 'catalog_only');
    const ok = await inspectInventory({ root, env: {}, verifyHash: true, hash: async () => pin.binarySha256 });
    assert.equal(ok.rows[0].hash, 'ok');
    const bad = await inspectInventory({ root, env: {}, verifyHash: true, hash: async () => 'otro' });
    assert.equal(bad.rows[0].hash, 'mismatch');
    assert.equal(bad.rows[0].state, 'unavailable');
    assert.match(formatInventory(bad), /NO coincide/u);

    const service = new ExternalAgents(new Context(), { root, env: {}, hash: async () => pin.binarySha256, probe: async () => ({ state: 'unavailable', reason: 'spawn_blocked' }) });
    const catalog = await service.refresh();
    assert.equal(catalog.entries[0].blocked, true);
    assert.equal(catalog.entries[0].hashOk, true);
    assert.equal(catalog.entries[0].version, pin.version);
    const inventory = await service.inventory();
    assert.equal(inventory.rows[0].state, 'blocked');
    assert.equal(inventory.rows[0].hash, 'ok', 'el sondeo ya verificó el hash');
    assert.match(formatInventory(inventory), /bloqueado por sandbox/u);
  });
});

test('el script de inventario imprime la tabla y rechaza opciones desconocidas', async () => {
  let out = '';
  assert.equal(await main([], { env: {}, root: join(tmpdir(), 'no-existe-cline'), write: (text) => { out += text; } }), 0);
  assert.match(out, /Agente\s+Instalado/u);
  assert.match(out, /prueba cuenta, modelo ni cuota/u);
  out = '';
  assert.equal(await main(['--json'], { env: {}, root: join(tmpdir(), 'no-existe-cline'), write: (text) => { out += text; } }), 0);
  assert.equal(JSON.parse(out).rows.length, 5);
  assert.equal(await main(['--rm'], { write: () => {} }), 2);
});

test('cada fila de la comparación lleva un motivo estable y el resumen los cuenta', () => {
  const catalog = new Map([['anthropic', new Set(['sonnet'])], ['google', null]]);
  const unreadable = new Set(['openai']);
  const models = mapSourceModels({ source: 'opencode', entries: [
    { id: 'anthropic/sonnet' }, { id: 'anthropic/opus' }, { id: 'google/gemini' }, { id: 'openai/gpt' }, { id: 'zz/top' },
  ], catalog, unreadable });
  assert.deepEqual(models.map((model) => model.reason), ['exact', 'model_not_listed', 'provider_unverified', 'provider_unreadable', 'provider_absent']);
  for (const model of models) assert.ok(model.reason in COMPARISON_REASONS);
  const cline = mapSourceModels({ source: 'cline', entries: [{ id: 'cline-model' }] });
  assert.equal(cline[0].reason, 'upstream_undeclared');
  const summary = summarizeSourceModels(models);
  assert.equal(summary.total, 5);
  assert.equal(summary.matched, 1);
  assert.equal(summary.unmapped, 4);
  assert.equal(summary.reasons.model_not_listed, 1);
  assert.deepEqual(summary.providers[0], { provider: 'anthropic', total: 2, matched: 1 });
  const text = formatSourceComparison({ source: 'opencode', models, summary });
  assert.match(text, /^OpenCode: 5 modelos, 1 coinciden con el perfil, 4 no\./u);
  assert.match(text, /El proveedor existe, pero no lista ese modelo\s+1/u);
  assert.match(text, /anthropic\s+2\s+1/u);
  assert.match(text, /no prueba conexión, sesión ni cuota/u);
});
