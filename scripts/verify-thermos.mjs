import * as dshHost from './dsh-runtime.mjs';
// Verifica la carga real de Thermos en un Host DSH 0.2.x temporal, sin modelo ni cambios al perfil activo.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { addUserQuestionsRelayRow } from './verification-profile.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const profileDir = resolve(here, '..');
const installAnchor = dshHost.hostAnchor;
const skillRoot = join(profileDir, '.dsh-local', 'skills');
const manifestPath = join(skillRoot, 'thermos', 'INSTALL-MANIFEST.json');
const expectedSkills = ['thermos', 'thermo-nuclear-review', 'thermo-nuclear-code-quality-review'];
const expectedResources = [
  'thermos/agents/thermo-nuclear-review-subagent.md',
  'thermos/agents/thermo-nuclear-code-quality-review-subagent.md',
  'thermos/LICENSE',
  'thermos/INSTALL-MANIFEST.json',
];

const verificationHome = mkdtempSync(join(tmpdir(), 'dsh-thermos-verify-'));
const tempRoot = realpathSync(tmpdir());
const cleanupTarget = realpathSync(verificationHome);
if (!cleanupTarget.startsWith(`${tempRoot}${sep}`) || cleanupTarget === tempRoot) throw new Error(`me niego a limpiar fuera de %TEMP%: ${cleanupTarget}`);
const projectDir = join(verificationHome, 'proj');
const links = [
  [join(verificationHome, 'node_modules'), join(dirname(profileDir), 'node_modules')],
  [join(projectDir, 'node_modules'), join(profileDir, 'node_modules')],
];
mkdirSync(projectDir, { recursive: true });
for (const [link, target] of links) {
  if (!existsSync(target)) throw new Error(`falta el node_modules del perfil: ${target}`);
  symlinkSync(target, link, 'junction');
}
const cleanup = () => {
  for (const [link] of links) try { rmdirSync(link); } catch {}
  if (existsSync(cleanupTarget)) rmSync(cleanupTarget, { recursive: true, force: true });
};
process.once('exit', cleanup);
process.env.DSH_HOME = verificationHome;

const fromDsh = createRequire(installAnchor);
const loadDsh = (name) => import(pathToFileURL(fromDsh.resolve(name)).href);
const { boot, composeEntries, loadProfileDirectory } = await loadDsh('@deepseek-ai/dsh-app-boot');
const profile = loadProfileDirectory('thermos-verification', profileDir, installAnchor);
const effective = composeEntries([...profile.layers.map((layer) => layer.patches), profile.patches]);
const presetPath = join(profileDir, '.dsh-local', 'agent-presets', 'multi-agent', 'agent.cordis.yml');
const presetText = readFileSync(presetPath, 'utf8');

for (const name of [...expectedSkills, ...expectedResources]) {
  const target = join(skillRoot, name.includes('/') ? name : `${name}/SKILL.md`);
  assert.ok(existsSync(target), `falta recurso Thermos instalado: ${target}`);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
assert.equal(manifest.commit, '99b609a72323b70204eab407c622f436e858e112');
assert.equal(manifest.version, '1.0.0');
// La licencia se conserva byte a byte frente al commit original; los archivos adaptados se validan con installedSha256.
const licenseHash = createHash('sha256').update(readFileSync(join(skillRoot, 'thermos', 'LICENSE'))).digest('hex');
assert.equal(licenseHash, manifest.upstreamSha256.LICENSE, 'hash inesperado en thermos/LICENSE');
assert.ok(manifest.installedSha256 && typeof manifest.installedSha256 === 'object', 'falta installedSha256 en thermos/INSTALL-MANIFEST.json');
for (const [installedRel, expectedHash] of Object.entries(manifest.installedSha256)) {
  const actualHash = createHash('sha256').update(readFileSync(join(skillRoot, installedRel))).digest('hex');
  assert.equal(actualHash, expectedHash, `hash instalado inesperado en ${installedRel}`);
}

assert.match(presetText, /customSkillDirs:/u, 'el preset real debe declarar customSkillDirs');
const customRootMatch = presetText.match(/^\s*-\s*(.+\.dsh-local[\\/]skills)\s*$/mu);
assert.ok(customRootMatch, 'no pude leer .dsh-local/skills de customSkillDirs');
const customSkillDir = resolve(customRootMatch[1]);
const skillRow = effective.find((entry) => entry.id === 'skill-filesystem');
assert.ok(skillRow, 'falta la fila real skill-filesystem');
skillRow.config = { ...skillRow.config, customSkillDirs: [customSkillDir] };

const surfaceIndex = effective.findIndex((entry) => entry.id === 'open-in-app' || entry.id === 'host-open-in-app');
assert.ok(surfaceIndex > 0, 'no encontré la frontera del Host (open-in-app)');
const omittedHostRows = new Set(['session-telemetry-otel', 'credentials', 'session-log-download']);
const hostRows = effective.slice(0, surfaceIndex).filter((entry) => !omittedHostRows.has(entry.id)).map((entry) => structuredClone(entry));
addUserQuestionsRelayRow(effective, hostRows);
for (const id of ['agent-presets', 'agent-preset-registry', 'preset-multi-agent', 'preset-explore', 'preset-plan', 'dsh-extra-tools', 'dsh-subagent-routing', 'skill-filesystem', 'tool-skill']) {
  const entry = effective.find((candidate) => candidate.id === id);
  if (entry && !hostRows.some((row) => row.id === id)) hostRows.push(structuredClone(entry));
}
const swapWorkflowEngine = (rows) => {
  for (const row of rows ?? []) {
    if (row?.name === '@deepseek-ai/dsh-workflow-worker-thread') row.name = '@deepseek-ai/dsh-workflow-ptc';
    if (Array.isArray(row?.config)) swapWorkflowEngine(row.config);
    if (Array.isArray(row?.config?.plugins)) swapWorkflowEngine(row.config.plugins);
  }
};
for (const row of hostRows) if (row.id?.startsWith('preset-')) swapWorkflowEngine([row]);

let ctx;
let handle;
let failure;
let evidence = '';
try {
  writeFileSync(join(projectDir, 'cordis.yml'), '[]\n');
  const workspace = join(verificationHome, 'workspace');
  mkdirSync(workspace, { recursive: true });
  ctx = await boot(
    'thermos-verification',
    join(projectDir, 'cordis.yml'),
    [{ insert: hostRows }],
    async (hostCtx) => {
      hostCtx.provide('profileContext', {
        name: 'thermos-verification',
        dir: profileDir,
        patchPath: join(profileDir, 'cordis.patch.yml'),
        installAnchor,
        startedBundles: profile.layers.map((layer) => layer.packageName),
        cwd: workspace,
        home: verificationHome,
        overlays: [], overlayPaths: [],
        telemetryDisabledEnv: '1',
      });
    },
    pathToFileURL(join(profileDir, 'package.json')).href,
  );
  handle = await ctx.agents.create({
    sessionId: randomUUID(),
    meta: { cwd: workspace, agentPreset: 'multi-agent' },
    agentOptions: { provider: 'test-only', model: 'no-model-is-called' },
    setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'multi-agent'); },
  });

  const scope = { scope: handle.agent, cwd: workspace, signal: new AbortController().signal };
  const listed = await ctx.skills.list(scope);
  const byName = new Map(listed.map((skill) => [skill.name, skill]));
  for (const name of expectedSkills) assert.ok(byName.has(name), `el registro real no cargó ${name} desde customSkillDirs`);

  // Las skills Thermos exigen invocación explícita del usuario; las leemos directo del registro sin relajar la política.
  for (const name of expectedSkills) {
    const skill = await ctx.skills.get(name, scope);
    assert.ok(skill, `ctx.skills.get no cargó ${name}`);
    assert.equal(skill.invocation.modelInvocable, false, `${name} debe conservar disable-model-invocation`);
    assert.equal(skill.invocation.userInvocable, true, `${name} debe seguir siendo invocable por la persona`);
    assert.ok(skill.content.length > 100, `${name} no devolvió el contenido completo`);
  }
  const thermosContent = (await ctx.skills.get('thermos', scope)).content;
  assert.match(thermosContent, /DSH integration/u);
  assert.doesNotMatch(thermosContent, /subagent_type:\s*"thermo-nuclear/u, 'thermos no debe pedir subagent_type inexistente en DSH');
  assert.match((await ctx.skills.get('thermo-nuclear-review', scope)).content, /ONLY report issues related to code/u);
  assert.match((await ctx.skills.get('thermo-nuclear-code-quality-review', scope)).content, /code judo/u);

  const toolSchema = ctx.tools.getAll(handle.agent);
  const skillTool = toolSchema.find((tool) => tool.name === 'skill');
  assert.ok(skillTool, 'no se registró el loader real de skills');
  const subagentTool = toolSchema.find((tool) => tool.name === 'subagent');
  assert.ok(subagentTool, 'no se registró la herramienta real subagent');
  const subagentParameters = Object.keys(subagentTool.parameters.properties);
  // El host 0.3 ya no expone `cwd` en `subagent` (el hijo hereda la carpeta) y las skills de thermos no lo usan.
  for (const key of ['description', 'prompt']) {
    assert.ok(subagentParameters.includes(key), `falta el parámetro DSH subagent.${key}; expuestos: ${subagentParameters.join(', ')}`);
  }
  assert.ok(!subagentParameters.includes('subagent_type'), 'la interfaz DSH no debe documentar el campo Cursor subagent_type');
  const authorizedTool = toolSchema.find((tool) => tool.name === 'authorized_subagent');
  assert.ok(authorizedTool, 'no se registró la herramienta real authorized_subagent');
  const authorizedParameters = Object.keys(authorizedTool.parameters.properties);
  for (const key of ['provider', 'model', 'description', 'prompt', 'run_in_background']) {
    assert.ok(authorizedParameters.includes(key), `falta el parámetro DSH authorized_subagent.${key}; expuestos: ${authorizedParameters.join(', ')}`);
  }
  evidence = `catálogo real: ${expectedSkills.join(', ')}; ${expectedResources.length} recursos presentes; política modelInvocable=false/userInvocable=true; subagent + authorized_subagent verificados sin subagent_type`;
} catch (error) {
  failure = error;
}
try {
  await handle?.dispose();
  await ctx?.fiber.dispose();
} finally {
  cleanup();
  process.off('exit', cleanup);
}
if (failure) {
  process.stderr.write(`FAIL: ${failure.stack ?? failure.message}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write(`${evidence}\nPASS: Thermos se carga en un Host DSH temporal sin invocar modelo.\n`);
}
