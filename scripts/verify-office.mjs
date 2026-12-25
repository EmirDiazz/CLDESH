import { executeTool } from './lib/execute-compat.mjs';
import * as dshHost from './dsh-runtime.mjs';
// Sonda de punta a punta de dsh-office con el host real de DSH (sin modelo, sin cuentas):
// DSH_HOME y workspace temporales, la composición del perfil (filas de host + dsh-office +
// permission-rules + checkpoints) y el preset multi-agent copiado sin skills locales.
// Comprueba: las herramientas word/excel/powerpoint en el chat raíz, que los motores reales crean y
// guardan archivos en el workspace, que `read` los lee como texto, que /deny write frena un guardado,
// que /rewind restaura el archivo binario y que no quedan procesos de motor al cerrar el chat.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID, createHash } from 'node:crypto';
import { createSaveHandler } from '../.dsh-local/dsh-office/lib/routes.js';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import YAML from 'yaml';
import { addUserQuestionsRelayRow, addPresetRows, hostBoundaryIndex, ensureVerificationProfile, provideProfileContext, removeVerificationProfile } from './verification-profile.mjs';
import { officeTmpDir } from '../.dsh-local/dsh-office/test/tmp-root.mjs';

const profileDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tempHome = mkdtempSync(join(tmpdir(), 'dsh-office-probe-'));
const tempRoot = realpathSync(tmpdir());
const cleanupTarget = realpathSync(tempHome);
if (!cleanupTarget.startsWith(`${tempRoot}${sep}`) || cleanupTarget === tempRoot) throw new Error(`Unsafe temp cleanup path: ${cleanupTarget}`);
const projectDir = join(tempHome, 'project');
// Los motores Craft reciben «Acceso denegado (os error 5)» al escribir en %TEMP% en este equipo.
const workspace = officeTmpDir('dsh-office-probe-ws-');
mkdirSync(projectDir, { recursive: true });
mkdirSync(workspace, { recursive: true });
const links = [
  [join(tempHome, 'node_modules'), join(profileDir, 'node_modules')],
  [join(projectDir, 'node_modules'), join(profileDir, 'node_modules')],
];
for (const [link, target] of links) symlinkSync(target, link, 'junction');
const cleanup = () => {
  let safe = true;
  for (const [link] of links) {
    try { if (existsSync(link)) rmdirSync(link); } catch (error) { safe = false; process.stderr.write(`could not remove junction ${link}: ${error.message}\n`); }
  }
  if (safe && existsSync(cleanupTarget)) rmSync(cleanupTarget, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (existsSync(workspace)) rmSync(workspace, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
};
process.once('exit', cleanup);
process.env.DSH_HOME = tempHome;

const installAnchor = dshHost.hostAnchor;
const fromDsh = createRequire(installAnchor);
const loadDsh = name => import(pathToFileURL(fromDsh.resolve(name)).href);
const [{ boot, composeEntries, loadProfileDirectory }, { LlmAdapter }, { scopeOf }] = await Promise.all([
  loadDsh('@deepseek-ai/dsh-app-boot'),
  loadDsh('@deepseek-ai/dsh-llm'),
  loadDsh('@deepseek-ai/dsh-scope'),
]);

const MODEL_PROVIDER = 'office-probe-fake';
const MODEL_ID = 'local-only';
const evidence = [];
let ctx;
let handle;
let releaseAdapter;
let failure;
let currentStage = 'initialize';
const stage = (message) => { currentStage = message; process.stdout.write(`[probe] ${message}\n`); };

class QuietAdapter extends LlmAdapter {
  async *stream() {
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text: 'ok' };
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'ok' } };
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  }
}

const textOf = result => (result?.content ?? []).filter(block => block?.type === 'text').map(block => block.text ?? '').join('');
async function call(name, args) {
  return executeTool(ctx.tools, { callId: randomUUID(), name, arguments: args, agent: handle.agent, signal: AbortSignal.timeout(120000) });
}
async function ok(name, args) {
  const result = await call(name, args);
  if (result.isError) throw new Error(`${name} ${JSON.stringify(args).slice(0, 120)} failed: ${textOf(result) || JSON.stringify(result.error)}`);
  return textOf(result);
}
async function command(text) {
  const out = await ctx.commands.execute(handle.agent, text, [], new AbortController().signal);
  assert.equal(out?.result?.kind, 'success', `${text}: ${JSON.stringify(out?.result)}`);
  return out.result.text ?? '';
}
function installedCli(id) {
  const installed = JSON.parse(readFileSync(join(profileDir, '.dsh-local', 'vendor', 'craft', 'installed.json'), 'utf8'));
  return installed.apps[id].cli;
}
function engineProcesses() {
  const script = `Get-CimInstance Win32_Process | Where-Object { $_.ParentProcessId -eq ${process.pid} -and $_.Name -match 'craft-cli' } | Measure-Object | Select-Object -ExpandProperty Count`;
  return Number(execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8', windowsHide: true }).trim());
}

try {
  stage('compose host rows with dsh-office');
  const profile = loadProfileDirectory('office-verification', profileDir, installAnchor);
  const effective = composeEntries([...profile.layers.map(layer => layer.patches), profile.patches]);
  const surfaceIndex = hostBoundaryIndex(effective);
  assert.ok(surfaceIndex > 0, 'host composition boundary exists');
  const omitted = new Set(['session-telemetry-otel', 'credentials', 'session-log-download', 'authorization', 'deepseek-account', 'session-title-llm', 'llm-retry', 'hmr']);
  const hostRows = effective.slice(0, surfaceIndex).filter(entry => {
    if (omitted.has(entry.id)) return false;
    const id = `${entry.id ?? ''} ${entry.name ?? ''}`.toLowerCase();
    return !/(?:^|[-/ ])(?:browser|skill|skills|mcp)(?:$|[-/ ])/u.test(id);
  });
  addUserQuestionsRelayRow(effective, hostRows);
  // Las mismas filas que agrega verify-agent-tools.mjs para montar el preset, más dsh-office y checkpoints.
  for (const id of ['workspace', 'llm-pi-ai-local', 'dsh-subagent-routing', 'dsh-office', 'checkpoints']) {
    if (hostRows.some(entry => entry.id === id)) continue;
    const row = effective.find(entry => entry.id === id);
    assert.ok(row, `profile composition has ${id}`);
    hostRows.push(row);
  }
  addPresetRows(effective, hostRows);
  const testPreset = hostRows.find(entry => entry.id === 'preset-multi-agent');
  const excludedPresetIds = new Set(['skill-filesystem', 'tool-skill', 'tool-subagent-routing']);
  const filterPresetRows = entries => (entries ?? []).flatMap(entry => {
    if (excludedPresetIds.has(entry?.id) || String(entry?.id ?? '').startsWith('tool-subagent')) return [];
    if (Array.isArray(entry?.insert)) return [{ ...entry, insert: filterPresetRows(entry.insert) }];
    if (Array.isArray(entry?.config?.plugins)) return [{ ...entry, config: { ...entry.config, plugins: filterPresetRows(entry.config.plugins) } }];
    return [entry];
  });
  testPreset.config = { ...testPreset.config, plugins: filterPresetRows(testPreset.config.plugins) };
  const permissionRow = effective.find(entry => entry.id === 'permission-rules');
  assert.ok(permissionRow, 'profile has permission-rules');
  const filtered = hostRows.filter(entry => entry.id !== 'permission-rules');
  filtered.push({ ...permissionRow, config: { ...permissionRow.config, rulesPath: join(tempHome, 'permission-rules.json') } });
  writeFileSync(join(tempHome, 'permission-rules.json'), '{"version":1,"rules":[]}\n', { flag: 'wx' });

  const configPath = join(projectDir, 'cordis.yml');
  writeFileSync(configPath, '[]\n');
  const fixtureProfile = ensureVerificationProfile(profileDir, tempHome);
  ctx = await boot('office-verification', configPath, [{ insert: filtered }], hostCtx => provideProfileContext(hostCtx, { profile, profileDir, installAnchor, projectDir, home: tempHome, name: 'office-verification' }), fixtureProfile.packageUrl);
  releaseAdapter = ctx.llm.registerAdapter([MODEL_PROVIDER], new QuietAdapter());
  handle = await ctx.agents.create({
    sessionId: randomUUID(),
    meta: { cwd: workspace, agentPreset: 'multi-agent' },
    agentOptions: { provider: MODEL_PROVIDER, model: MODEL_ID },
    setup: async agentCtx => { await ctx.agentPresets.mount(agentCtx, 'multi-agent'); },
  });

  stage('tool surface of the root chat');
  const schemas = ctx.tools.getAll(scopeOf(handle.agent.ctx));
  const names = schemas.map(tool => tool.name);
  for (const name of ['word', 'excel', 'powerpoint', 'read']) assert.ok(names.includes(name), `root chat exposes ${name}`);
  const office = schemas.filter(tool => ['word', 'excel', 'powerpoint'].includes(tool.name));
  const chars = office.reduce((n, tool) => n + JSON.stringify(tool).length, 0);
  evidence.push(`El chat raíz expone word, excel y powerpoint (${chars} caracteres de esquema entre las tres) junto a read.`);
  const readSchema = schemas.find(tool => tool.name === 'read');
  assert.match(readSchema.description, /Office files/u, 'read anuncia los documentos de Office');

  stage('excel: build, calculate and save a workbook');
  await ok('excel', { tool: 'new_workbook', args: {} });
  await ok('excel', { tool: 'write_range', args: { range: 'A1', values: [['Mes', 'Ventas'], ['Enero', 1200], ['Febrero', 1850], ['Total', '=SUM(B2:B3)']] } });
  const total = JSON.parse(await ok('excel', { tool: 'evaluate_formula', args: { formula: '=B4*2' } }));
  assert.equal(JSON.stringify(total).includes('6100'), true, `evaluate_formula: ${JSON.stringify(total)}`);
  await ok('excel', { tool: 'save_workbook', args: { path: 'ventas.xlsx' } });
  await ok('excel', { tool: 'save_workbook', args: { path: 'ventas.csv' } });
  assert.match(readFileSync(join(workspace, 'ventas.csv'), 'utf8'), /Enero/);
  const xlsx = join(workspace, 'ventas.xlsx');
  assert.ok(existsSync(xlsx), 'ventas.xlsx exists in the workspace');
  evidence.push(`excel creó ventas.xlsx (${readFileSync(xlsx).length} bytes) con =SUM(B2:B3); evaluate_formula =B4*2 dio 6100.`);

  stage('read: the saved workbook as text');
  const asText = await ok('read', { file_path: 'ventas.xlsx' });
  assert.match(asText, /=== sheet "Sheet1"|=== sheet "/u);
  assert.match(asText, /Total\s+3,?050/u, asText);
  evidence.push(`read devolvió la hoja como tabla: ${JSON.stringify(asText.split('\n').find(line => /Total/.test(line))?.trim())}.`);

  stage('word and powerpoint');
  await ok('word', { tool: 'new_document', args: { template: 'blank' } });
  await ok('word', { tool: 'type_text', args: { text: 'Informe trimestral\nVentas en alza', paragraphs: true } });
  await ok('word', { tool: 'save_document', args: { path: 'informe.docx' } });
  assert.match(await ok('read', { file_path: 'informe.docx' }), /Informe trimestral/u);
  await ok('word', { tool: 'save_document', args: { path: 'informe.pdf' } });
  assert.equal(readFileSync(join(workspace, 'informe.pdf')).subarray(0, 5).toString(), '%PDF-');
  await ok('powerpoint', { tool: 'new_presentation', args: {} });
  await ok('powerpoint', { tool: 'add_slide', args: { layout: 'titleAndContent', title: 'Resultados', body: 'Ventas +12%' } });
  await ok('powerpoint', { tool: 'save_presentation', args: { path: 'deck.pptx' } });
  assert.match(await ok('read', { file_path: 'deck.pptx' }), /Resultados/u);
  await ok('powerpoint', { tool: 'export', args: { path: 'deck.pdf', format: 'pdf' } });
  assert.equal(readFileSync(join(workspace, 'deck.pdf')).subarray(0, 5).toString(), '%PDF-');
  evidence.push('word guardó informe.docx y powerpoint guardó deck.pptx; read mostró su texto (Markdown y esquema).');

  stage('browser save endpoint with real Office documents');
  const saveView = createSaveHandler({ get: name => name === 'sessions' ? { get: id => id === 'view-fixture' ? { header: { cwd: workspace } } : undefined } : undefined }, { apps: {} });
  for (const [app, file, exported] of [['gridcraft', 'ventas.xlsx', 'ventas.csv'], ['wordcraft', 'informe.docx', 'informe.pdf'], ['deckcraft', 'deck.pptx', 'deck.pdf']]) {
    const originalBytes = readFileSync(join(workspace, file));
    const post = (extra, bytes = originalBytes) => saveView(new Request(`http://127.0.0.1/api/dsh-office/save?${new URLSearchParams({ session: 'view-fixture', path: file, app, name: file, base: '0'.repeat(64), ...extra })}`, { method: 'POST', body: bytes }));
    const stale = await post({});
    assert.equal(stale.status, 409, `${app}: stale view rejected`);
    assert.equal((await stale.json()).code, 'changed');
    assert.deepEqual(readFileSync(join(workspace, file)), originalBytes);
    const copied = await post({ copy: '1' });
    assert.equal(copied.status, 200, `${app}: save copy`);
    const copyPath = join(workspace, (await copied.json()).path);
    assert.deepEqual(readFileSync(copyPath), originalBytes);
    assert.deepEqual(readFileSync(join(workspace, file)), originalBytes);
    rmSync(copyPath);
    const saved = await post({ base: createHash('sha256').update(originalBytes).digest('hex') });
    assert.equal(saved.status, 200, `${app}: save matching version`);
    const exportedBytes = readFileSync(join(workspace, exported));
    const exportName = `vista-${exported}`;
    const exportedView = await post({ name: exportName }, exportedBytes);
    assert.equal(exportedView.status, 200, `${app}: export from view`);
    assert.deepEqual(readFileSync(join(workspace, exportName)), exportedBytes);
    assert.deepEqual(readFileSync(join(workspace, file)), originalBytes);
    rmSync(join(workspace, exportName));
  }
  evidence.push('El endpoint del visor rechazó hashes vencidos (409), guardó copias y exportaciones reales de Excel/Word/PowerPoint sin pisar el original, y aceptó la versión vigente.');

  stage('confinement and permission rules');
  const outside = await call('excel', { tool: 'save_workbook', args: { path: join(tempHome, 'fuera.xlsx') } });
  assert.ok(outside.isError, 'saving outside the workspace is rejected');
  assert.match(textOf(outside) || String(outside.error?.message), /fuera del espacio de trabajo/u);
  assert.equal(existsSync(join(tempHome, 'fuera.xlsx')), false);
  await command('/deny write ventas.xlsx');
  const before = readFileSync(xlsx);
  const denied = await call('excel', { tool: 'save_workbook', args: { path: 'ventas.xlsx' } });
  assert.ok(denied.isError, 'deny write blocks the excel save');
  assert.match(`${textOf(denied)} ${denied.error?.message ?? ''}`, /regla: ventas\.xlsx/u);
  assert.deepEqual(readFileSync(xlsx), before, 'denied save leaves the bytes unchanged');
  await command('/unrule 1');
  evidence.push('Guardar fuera del workspace se rechazó; /deny write ventas.xlsx frenó excel save_workbook sin tocar el archivo.');
  // Una regla de lectura vale para read y para abrir el archivo con la app, sin filtrar su texto.
  await command('/deny read informe.docx');
  for (const [tool, input] of [['read', { file_path: 'informe.docx' }], ['word', { tool: 'open_document', args: { path: 'informe.docx' } }]]) {
    const blocked = await call(tool, input);
    const said = `${textOf(blocked)} ${blocked.error?.message ?? ''}`;
    assert.ok(blocked.isError, `deny read blocks ${tool}`);
    assert.match(said, /regla: informe\.docx/u);
    assert.doesNotMatch(said, /Informe trimestral/u, `${tool} does not leak the document`);
  }
  await command('/unrule 1');
  assert.match(await ok('read', { file_path: 'informe.docx' }), /Informe trimestral/u, 'without the rule it reads again');
  evidence.push('/deny read informe.docx frenó read y word open_document sin mostrar el texto; al quitar la regla volvió a leerse.');

  stage('checkpoint and rewind of a binary save');
  // Sin turnos, checkpoints agrupa por ventanas de 30 s: todo lo de esta sonda cae en un grupo y
  // /rewind last lo deshace entero. Un libro que ya existía vuelve a sus bytes; lo creado se borra.
  const original = join(workspace, 'presupuesto.xlsx');
  execFileSync(installedCli('gridcraft'), ['run', '--sample', 'budget', '--out', original, '--quiet'], { windowsHide: true });
  const originalBytes = readFileSync(original);
  await ok('excel', { tool: 'open_workbook', args: { path: 'presupuesto.xlsx' } });
  await ok('excel', { tool: 'set_cell', args: { cell: 'C5', input: 9999 } });
  await ok('excel', { tool: 'save_workbook', args: { path: 'presupuesto.xlsx' } });
  assert.notDeepEqual(readFileSync(original), originalBytes, 'the save changed the workbook');
  const listing = await command('/rewind');
  for (const file of ['presupuesto.xlsx', 'ventas.xlsx', 'ventas.csv', 'informe.docx', 'informe.pdf', 'deck.pptx', 'deck.pdf']) assert.match(listing, new RegExp(file.replace('.', '\\.'), 'u'), listing);
  await command('/rewind last confirmo');
  assert.deepEqual(readFileSync(original), originalBytes, '/rewind last restored the workbook bytes');
  for (const file of ['ventas.xlsx', 'ventas.csv', 'informe.docx', 'informe.pdf', 'deck.pptx', 'deck.pdf']) assert.equal(existsSync(join(workspace, file)), false, `${file} was created in the rewound group`);
  evidence.push('/rewind listó los siete archivos de Office; /rewind last devolvió presupuesto.xlsx a sus bytes originales y borró los seis creados en ese grupo.');

  stage('engine processes end with the chat');
  assert.ok(engineProcesses() >= 3, 'three engines were running for this chat');
  await handle.dispose();
  handle = undefined;
  let left = engineProcesses();
  for (let i = 0; i < 20 && left > 0; i++) { await new Promise(r => setTimeout(r, 250)); left = engineProcesses(); }
  assert.equal(left, 0, 'no engine process survives the chat');
  evidence.push('Al cerrar el chat se cerraron sus tres procesos de motor (0 restantes).');
} catch (error) {
  failure = error;
} finally {
  try {
    await handle?.dispose();
    await ctx?.fiber.dispose();
    releaseAdapter?.();
  } finally {
    removeVerificationProfile(tempHome);
    cleanup();
    process.off('exit', cleanup);
  }
}

process.stdout.write(`${evidence.map((line, index) => `${index + 1}. ${line}`).join('\n')}\n`);
if (failure) {
  process.stderr.write(`FAIL at ${currentStage}: ${failure.stack ?? failure.message}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write('PASS: dsh-office con el host real y los motores ArtCraft reales (sin modelo; el panel del navegador no se prueba aquí).\n');
}
