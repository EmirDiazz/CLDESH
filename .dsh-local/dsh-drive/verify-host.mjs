// Sonda de dsh-drive con el host real de DSH (sin modelo, sin cuentas, sin tocar G:\ ni I:\):
//   node .dsh-local/dsh-drive/verify-host.mjs
// DSH_HOME, perfil y "unidad de Drive" temporales. Como `dsh-drive` todavÃ­a no estÃ¡ en node_modules del
// perfil (falta `pnpm install`), el perfil temporal tiene su propio node_modules: una junction por cada
// paquete del perfil mÃ¡s `dsh-drive`. Comprueba: que el bundle compone y monta, las herramientas en el chat
// raÃ­z del preset multi-agent, listar/leer/buscar/info sobre la unidad simulada, el aviso de .gdoc, el
// confinamiento (fuera de la raÃ­z, junction de escape, flujo NTFS), /deny read y /drive, y que una escritura
// sin persona que confirme no escribe nada.
import { executeTool } from '../dsh-subagent-routing/test/tool-execute-compat.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const profileDir = resolve(here, '..', '..');
const dshHost = await import(pathToFileURL(join(profileDir, 'scripts', 'dsh-runtime.mjs')).href);
const { addPresetRows, hostBoundaryIndex, provideProfileContext, removeVerificationProfile } = await import(pathToFileURL(join(profileDir, 'scripts', 'verification-profile.mjs')).href);

const tempHome = realpathSync(mkdtempSync(join(tmpdir(), 'dsh-drive-probe-')));
const tempRoot = realpathSync(tmpdir());
if (!tempHome.startsWith(`${tempRoot}${sep}`)) throw new Error(`Unsafe temp path: ${tempHome}`);
const fixtureDir = join(tempHome, 'profile');
const modules = join(fixtureDir, 'node_modules');
const projectDir = join(tempHome, 'project');
const workspace = join(tempHome, 'workspace');
const fakeDrive = join(tempHome, 'GoogleDrive');
const outside = join(tempHome, 'fuera');
const junctions = [];
const link = (target, at) => { symlinkSync(target, at, 'junction'); junctions.push(at); };

for (const dir of [modules, projectDir, workspace, join(fakeDrive, 'Mi unidad', 'Proyectos'), outside]) mkdirSync(dir, { recursive: true });
for (const file of ['package.json', 'cordis.yml', 'cordis.patch.yml']) copyFileSync(join(profileDir, file), join(fixtureDir, file));
for (const name of readdirSync(join(profileDir, 'node_modules'))) {
  if (name === 'dsh-drive' || name.startsWith('.')) continue;
  link(join(profileDir, 'node_modules', name), join(modules, name));
}
link(here, join(modules, 'dsh-drive'));
link(join(profileDir, '.dsh-local'), join(fixtureDir, '.dsh-local'));
link(modules, join(projectDir, 'node_modules'));
link(modules, join(tempHome, 'node_modules'));
writeFileSync(join(fakeDrive, 'Mi unidad', 'leeme.txt'), 'Proyecto de prueba\nPresupuesto 2026\n');
writeFileSync(join(fakeDrive, 'Mi unidad', 'Proyectos', 'plan.md'), '# Plan\nEntregar el informe.\n');
writeFileSync(join(fakeDrive, 'Mi unidad', 'Hoja.gsheet'), JSON.stringify({ doc_id: 'abcdefghijklmnopqrstuvwxyz012345', email: 'persona@ejemplo.com' }));
writeFileSync(join(outside, 'secreto.txt'), 'NO DEBE SALIR');
link(outside, join(fakeDrive, 'Mi unidad', 'escape'));
const rulesPath = join(tempHome, 'permission-rules.json');
writeFileSync(rulesPath, '{"version":1,"rules":[]}\n', { flag: 'wx' });

const cleanup = () => {
  removeVerificationProfile(tempHome);
  let safe = true;
  for (const at of junctions.reverse()) {
    try { if (lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink()) rmdirSync(at); } catch (error) { safe = false; process.stderr.write(`could not remove junction ${at}: ${error.message}\n`); }
  }
  if (safe && existsSync(tempHome)) rmSync(tempHome, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
};
process.once('exit', cleanup);
process.env.DSH_HOME = tempHome;

const installAnchor = dshHost.hostAnchor;
const fromDsh = createRequire(installAnchor);
const loadDsh = (name) => import(pathToFileURL(fromDsh.resolve(name)).href);
const [{ boot, composeEntries, loadProfileDirectory }, { LlmAdapter }, { scopeOf }] = await Promise.all([
  loadDsh('@deepseek-ai/dsh-app-boot'), loadDsh('@deepseek-ai/dsh-llm'), loadDsh('@deepseek-ai/dsh-scope'),
]);

class QuietAdapter extends LlmAdapter {
  async *stream() {
    yield { type: 'block-start', index: 0, blockType: 'text' };
    yield { type: 'text-delta', index: 0, text: 'ok' };
    yield { type: 'block-end', index: 0, block: { type: 'text', text: 'ok' } };
    yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } };
    yield { type: 'finish', reason: { kind: 'stop' } };
  }
}

const evidence = [];
let ctx;
let handle;
let releaseAdapter;
let failure;
let currentStage = 'initialize';
const stage = (message) => { currentStage = message; process.stdout.write(`[probe] ${message}\n`); };
const textOf = (result) => (result?.content ?? []).filter((b) => b?.type === 'text').map((b) => b.text ?? '').join('');
const said = (result) => `${textOf(result)} ${result?.error?.message ?? ''}`;
const call = (name, args, ms = 30000) => executeTool(ctx.tools, { callId: randomUUID(), name, arguments: args, agent: handle.agent, signal: AbortSignal.timeout(ms) });
async function ok(name, args) {
  const result = await call(name, args);
  if (result.isError) throw new Error(`${name} failed: ${said(result)}`);
  return textOf(result);
}
async function command(text) {
  const out = await ctx.commands.execute(handle.agent, text, [], new AbortController().signal);
  assert.equal(out?.result?.kind, 'success', `${text}: ${JSON.stringify(out?.result)}`);
  return out.result.text ?? '';
}

try {
  stage('compose the profile with the dsh-drive bundle');
  const profile = loadProfileDirectory('drive-verification', fixtureDir, installAnchor);
  assert.ok(profile.layers.some((layer) => layer.packageName === 'dsh-drive'), 'dsh-drive bundle layer loads');
  assert.ok(!(profile.skippedBundles ?? []).some((s) => JSON.stringify(s).includes('dsh-drive')), 'dsh-drive is not skipped');
  const effective = composeEntries([...profile.layers.map((layer) => layer.patches), profile.patches]);
  const driveRow = effective.find((entry) => entry.id === 'dsh-drive');
  assert.ok(driveRow, 'composition has the dsh-drive row');
  evidence.push(`El bundle dsh-drive compone con el perfil (fila Â«${driveRow.id}Â», ${profile.layers.length} capas, sin saltearse).`);
  const surfaceIndex = hostBoundaryIndex(effective);
  assert.ok(surfaceIndex > 0, 'host composition boundary exists');
  const omitted = new Set(['session-telemetry-otel', 'credentials', 'session-log-download', 'authorization', 'deepseek-account', 'session-title-llm', 'llm-retry', 'hmr']);
  const hostRows = effective.slice(0, surfaceIndex).filter((entry) => {
    if (omitted.has(entry.id)) return false;
    const id = `${entry.id ?? ''} ${entry.name ?? ''}`.toLowerCase();
    return !/(?:^|[-/ ])(?:browser|skill|skills|mcp)(?:$|[-/ ])/u.test(id);
  });
  for (const id of ['workspace', 'llm-pi-ai-local', 'dsh-subagent-routing']) {
    if (hostRows.some((entry) => entry.id === id)) continue;
    const row = effective.find((entry) => entry.id === id);
    assert.ok(row, `profile composition has ${id}`);
    hostRows.push(row);
  }
  addPresetRows(effective, hostRows);
  const preset = hostRows.find((entry) => entry.id === 'preset-multi-agent');
  const excluded = new Set(['skill-filesystem', 'tool-skill', 'tool-subagent-routing']);
  const filterPresetRows = (entries) => (entries ?? []).flatMap((entry) => {
    if (excluded.has(entry?.id) || String(entry?.id ?? '').startsWith('tool-subagent')) return [];
    if (Array.isArray(entry?.insert)) return [{ ...entry, insert: filterPresetRows(entry.insert) }];
    if (Array.isArray(entry?.config?.plugins)) return [{ ...entry, config: { ...entry.config, plugins: filterPresetRows(entry.config.plugins) } }];
    return [entry];
  });
  preset.config = { ...preset.config, plugins: filterPresetRows(preset.config.plugins) };
  const permissionRow = effective.find((entry) => entry.id === 'permission-rules');
  const rows = hostRows.filter((entry) => entry.id !== 'permission-rules' && entry.id !== 'dsh-drive');
  rows.push({ ...permissionRow, config: { ...permissionRow.config, rulesPath } });
  rows.push({ ...driveRow, config: { ...(driveRow.config ?? {}), autoDetect: false, roots: [fakeDrive], writes: true, rulesPath } });

  const configPath = join(projectDir, 'cordis.yml');
  writeFileSync(configPath, '[]\n');
  ctx = await boot('drive-verification', configPath, [{ insert: rows }], (hostCtx) => provideProfileContext(hostCtx, { profile, profileDir, installAnchor, projectDir, home: tempHome, name: 'drive-verification' }), pathToFileURL(join(fixtureDir, 'package.json')).href);
  releaseAdapter = ctx.llm.registerAdapter(['drive-probe-fake'], new QuietAdapter());
  handle = await ctx.agents.create({
    sessionId: randomUUID(),
    meta: { cwd: workspace, agentPreset: 'multi-agent' },
    agentOptions: { provider: 'drive-probe-fake', model: 'local-only' },
    setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'multi-agent'); },
  });

  stage('tool surface of the root chat');
  const schemas = ctx.tools.getAll(scopeOf(handle.agent.ctx));
  const names = schemas.map((tool) => tool.name);
  for (const name of ['drive_list', 'drive_search', 'drive_read', 'drive_info', 'drive_write', 'drive_copy', 'read']) assert.ok(names.includes(name), `root chat exposes ${name}`);
  const chars = schemas.filter((tool) => tool.name.startsWith('drive_')).reduce((n, tool) => n + JSON.stringify(tool).length, 0);
  evidence.push(`El chat raÃ­z del preset multi-agent expone las 6 herramientas drive_* (${chars} caracteres de esquema) junto a read.`);

  stage('read-only tools on the simulated Drive');
  const listedRoots = await ok('drive_list', {});
  assert.ok(listedRoots.includes(fakeDrive), listedRoots);
  const listed = await ok('drive_list', { path: join(fakeDrive, 'Mi unidad') });
  assert.match(listed, /\[dir\] Proyectos/u);
  assert.match(listed, /\[google\] Hoja\.gsheet/u);
  const read = await ok('drive_read', { path: join(fakeDrive, 'Mi unidad', 'leeme.txt') });
  assert.match(read, /^1: Proyecto de prueba\n2: Presupuesto 2026/u);
  const found = await ok('drive_search', { pattern: '*.md', content: 'informe' });
  assert.ok(found.includes(join(fakeDrive, 'Mi unidad', 'Proyectos', 'plan.md')), found);
  const sheet = await ok('drive_read', { path: join(fakeDrive, 'Mi unidad', 'Hoja.gsheet') });
  assert.match(sheet, /shortcut/u);
  assert.match(sheet, /https:\/\/docs\.google\.com\/spreadsheets\/d\/abcdefghijklmnopqrstuvwxyz012345\/edit/u);
  assert.doesNotMatch(sheet, /persona@ejemplo\.com/u);
  const info = await ok('drive_info', { path: join(fakeDrive, 'Mi unidad', 'leeme.txt') });
  assert.match(info, /kind: file/u);
  evidence.push('drive_list (raÃ­ces y carpeta), drive_read con nÃºmeros de lÃ­nea, drive_search por nombre y contenido y drive_info funcionan por ctx.tools.execute; el .gsheet devuelve el enlace sin contenido ni correo.');

  stage('confinement through the real tool pipeline');
  for (const [args, pattern] of [
    [{ path: join(outside, 'secreto.txt') }, /outside the Google Drive roots/u],
    [{ path: join(fakeDrive, 'Mi unidad', 'escape', 'secreto.txt') }, /link or junction/u],
    [{ path: `${join(fakeDrive, 'Mi unidad', 'leeme.txt')}:oculto` }, /alternate data stream/u],
    [{ path: `${join(fakeDrive, 'Mi unidad')}\\..\\..\\fuera\\secreto.txt` }, /"\.\." is not allowed/u],
  ]) {
    const result = await call('drive_read', args);
    assert.ok(result.isError, `rejected: ${args.path}`);
    assert.match(said(result), pattern);
    assert.doesNotMatch(said(result), /NO DEBE SALIR/u);
  }
  evidence.push('Fuera de la raÃ­z, junction de escape, flujo NTFS y Â«..Â» se rechazan en la tuberÃ­a real sin mostrar el contenido.');

  stage('permission rules and /drive');
  await command('/deny read **/Proyectos/**');
  const denied = await call('drive_read', { path: join(fakeDrive, 'Mi unidad', 'Proyectos', 'plan.md') });
  assert.ok(denied.isError, 'deny read blocks drive_read');
  assert.match(said(denied), /regla: \*\*\/Proyectos\/\*\*/u);
  assert.doesNotMatch(said(denied), /Entregar el informe/u);
  await command('/unrule 1');
  assert.match(await ok('drive_read', { path: join(fakeDrive, 'Mi unidad', 'Proyectos', 'plan.md') }), /Entregar el informe/u);
  const drive = await command('/drive');
  assert.ok(drive.includes(fakeDrive), drive);
  assert.match(drive, /Escritura: activada/u);
  evidence.push('/deny read **/Proyectos/** frenÃ³ drive_read sin filtrar el texto; al quitarla volviÃ³ a leerse. /drive lista la raÃ­z y dice que la escritura estÃ¡ activada.');

  stage('a write without a person to confirm writes nothing');
  const target = join(fakeDrive, 'Mi unidad', 'nuevo.txt');
  const write = await call('drive_write', { path: target, content: 'hola' }, 10000);
  assert.ok(write.isError, `drive_write without confirmation is refused: ${said(write)}`);
  assert.equal(existsSync(target), false, 'nothing was written');
  await command('/deny write **/Mi unidad/**');
  const deniedWrite = await call('drive_write', { path: target, content: 'hola' }, 10000);
  assert.match(said(deniedWrite), /regla: \*\*\/Mi unidad\/\*\*/u);
  assert.equal(existsSync(target), false);
  await command('/unrule 1');
  evidence.push(`drive_write sin una persona que confirme se rechazÃ³ (Â«${said(write).trim().slice(0, 90)}Â») y no creÃ³ el archivo; con /deny write la regla lo frena antes de preguntar.`);
} catch (error) {
  failure = error;
} finally {
  try {
    await handle?.dispose();
    await ctx?.fiber.dispose();
    releaseAdapter?.();
  } finally {
    cleanup();
    process.off('exit', cleanup);
  }
}

process.stdout.write(`${evidence.map((line, index) => `${index + 1}. ${line}`).join('\n')}\n`);
if (failure) {
  process.stderr.write(`FAIL at ${currentStage}: ${failure.stack ?? failure.message}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write('PASS: dsh-drive con el host real (sin modelo y sobre una unidad simulada; la confirmaciÃ³n humana y la interfaz no se prueban acÃ¡).\n');
}
