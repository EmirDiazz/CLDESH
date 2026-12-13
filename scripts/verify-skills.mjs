// Verifica el catálogo completo de skills del perfil en un Host DSH 0.2.x temporal, sin modelo ni cambios al perfil activo.
import * as dshHost from './dsh-runtime.mjs';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { addUserQuestionsRelayRow } from './verification-profile.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const profileDir = resolve(here, '..');
const installAnchor = dshHost.hostAnchor;
const skillRoot = join(profileDir, '.dsh-local', 'skills');

const EXPECTED_MODEL_INVOCABLE = [
  'antislop',
  'antislop-code',
  'antislop-copywriting',
  'antislop-human',
  'antislop-layoutmobile',
  'antislop-ui',
  'loop-mejoras',
  'systematic-debugging',
  'vercel-react-best-practices',
  'cldesh-office-craft',
  'browser-skill',
];
const EXPECTED_USER_ONLY = [
  'thermos',
  'thermo-nuclear-review',
  'thermo-nuclear-code-quality-review',
  'sharp-edges',
  'fp-check',
  'skill-creator-cldesh',
];
const PROJECT_ONLY_SKILLS = ['agent-experience', 'cordis-composition-reference'];
const NO_EM_DASH_FILES = [
  join(skillRoot, 'loop-mejoras', 'SKILL.md'),
  join(skillRoot, 'loop-mejoras', 'references', 'cldesh-profile.md'),
  join(skillRoot, 'thermos', 'SKILL.md'),
  join(skillRoot, 'skill-creator-cldesh', 'SKILL.md'),
  join(skillRoot, 'cldesh-office-craft', 'SKILL.md'),
  join(skillRoot, 'systematic-debugging', 'SKILL.md'),
  join(skillRoot, 'vercel-react-best-practices', 'SKILL.md'),
  join(skillRoot, 'sharp-edges', 'SKILL.md'),
  join(skillRoot, 'fp-check', 'SKILL.md'),
  join(profileDir, '.dsh-local', 'dsh-browser', 'skill', 'SKILL.md'),
];

// 1. Verificaciones estáticas de discos, contrato frontmatter y ejecutores locales offline.
assert.ok(existsSync(join(skillRoot, 'loop-mejoras', 'references', 'cldesh-profile.md')), 'falta loop-mejoras/references/cldesh-profile.md');
const diskSkills = readdirSync(skillRoot, { withFileTypes: true })
  .filter((d) => d.isDirectory() && existsSync(join(skillRoot, d.name, 'SKILL.md')))
  .map((d) => d.name)
  .sort();
const expectedDiskSkills = [...EXPECTED_MODEL_INVOCABLE.filter((n) => n !== 'browser-skill'), ...EXPECTED_USER_ONLY].sort();
assert.deepEqual(diskSkills, expectedDiskSkills, `skills en .dsh-local/skills no coinciden con el inventario esperado`);

for (const name of diskSkills) {
  const raw = readFileSync(join(skillRoot, name, 'SKILL.md'), 'utf8');
  assert.match(raw, new RegExp(`^name:\\s*${name}\\s*$`, 'mu'), `${name}: frontmatter name debe coincidir con la carpeta`);
  const descMatch = /^description:\s*(?:'|")?([^\r\n]+?)(?:'|")?\s*$/mu.exec(raw);
  assert.ok(descMatch && descMatch[1].trim().length > 0, `${name}: falta description de una sola línea`);
  assert.ok(descMatch[1].trim().length <= 480, `${name}: description supera 480 caracteres (${descMatch[1].trim().length})`);
}
for (const file of NO_EM_DASH_FILES) {
  const txt = readFileSync(file, 'utf8');
  assert.ok(!txt.includes('\u2014'), `raya larga prohibida en ${file}`);
}

// La guía web moderna es opcional: la build pública de GitHub no la incluye.
const mwgRunner = join(skillRoot, 'modern-web-guidance', 'modern-web.mjs');
if (existsSync(mwgRunner)) {
  const mwgOut = execFileSync(
    process.execPath,
    [mwgRunner, 'search', 'popover'],
    { encoding: 'utf8', env: { ...process.env, DISABLE_TELEMETRY: '1' } },
  );
  assert.match(mwgOut, /popover/iu, 'modern-web.mjs offline no devolvió resultados para popover');
}

const pythonCandidates = [process.env.PYTHON, 'C:\\Python314\\python.exe', 'python'].filter(Boolean);
let contrastChecked = false;
for (const py of pythonCandidates) {
  try {
    const out = execFileSync(py, [join(skillRoot, 'antislop-human', 'contrast-check.py'), '--selftest'], { encoding: 'utf8' });
    assert.match(out, /selftest:.*OK/u);
    contrastChecked = true;
    break;
  } catch { /* intenta siguiente intérprete */ }
}
assert.ok(contrastChecked, 'no se pudo ejecutar antislop-human/contrast-check.py --selftest');

// 2. Verificación en Host DSH 0.2.x temporal (aislado en %TEMP%, sin modelo).
const verificationHome = mkdtempSync(join(tmpdir(), 'dsh-skills-verify-'));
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
const profile = loadProfileDirectory('skills-verification', profileDir, installAnchor);
const effective = composeEntries([...profile.layers.map((layer) => layer.patches), profile.patches]);

const presetPath = join(profileDir, '.dsh-local', 'agent-presets', 'multi-agent', 'agent.cordis.yml');
const presetText = readFileSync(presetPath, 'utf8');
assert.doesNotMatch(presetText, /\.claude[\\/]skills/u, 'el preset no debe incluir ~/.claude/skills en customSkillDirs');
assert.doesNotMatch(presetText, /\.codex[\\/]skills/u, 'el preset no debe incluir ~/.codex/skills en customSkillDirs');

const surfaceIndex = effective.findIndex((entry) => entry.id === 'open-in-app' || entry.id === 'host-open-in-app');
assert.ok(surfaceIndex > 0, 'no encontré la frontera del Host (open-in-app)');
const omittedHostRows = new Set(['session-telemetry-otel', 'credentials', 'session-log-download']);
const hostRows = effective.slice(0, surfaceIndex).filter((entry) => !omittedHostRows.has(entry.id)).map((entry) => structuredClone(entry));
addUserQuestionsRelayRow(effective, hostRows);
for (const id of ['agent-presets', 'agent-preset-registry', 'preset-multi-agent', 'preset-explore', 'preset-plan', 'dsh-extra-tools', 'dsh-subagent-routing', 'dsh-browser', 'skill-filesystem', 'tool-skill']) {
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
    'skills-verification',
    join(projectDir, 'cordis.yml'),
    [{ insert: hostRows }],
    async (hostCtx) => {
      hostCtx.provide('profileContext', {
        name: 'skills-verification',
        dir: profileDir,
        patchPath: join(profileDir, 'cordis.patch.yml'),
        installAnchor,
        startedBundles: profile.layers.map((layer) => layer.packageName),
        cwd: workspace,
        home: verificationHome,
        overlays: [],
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

  const externalScope = { scope: handle.agent, cwd: workspace, signal: new AbortController().signal };
  const listed = await ctx.skills.list(externalScope);
  const byName = new Map(listed.map((s) => [s.name, s]));

  for (const name of EXPECTED_MODEL_INVOCABLE) {
    assert.ok(byName.has(name), `falta skill modelInvocable en el catálogo real: ${name}`);
    const loaded = await ctx.skills.get(name, externalScope);
    assert.equal(loaded.invocation.modelInvocable, true, `${name} debe permitir invocación del modelo`);
    assert.ok(loaded.description.length > 0 && loaded.description.length <= 500, `${name}: descripción fuera de rango (${loaded.description.length})`);
  }
  for (const name of EXPECTED_USER_ONLY) {
    assert.ok(byName.has(name), `falta skill solo-usuario en el catálogo real: ${name}`);
    const loaded = await ctx.skills.get(name, externalScope);
    assert.equal(loaded.invocation.modelInvocable, false, `${name} debe exigir disable-model-invocation`);
    assert.equal(loaded.invocation.userInvocable, true, `${name} debe seguir siendo invocable por la persona`);
    assert.ok(loaded.description.length > 0 && loaded.description.length <= 500, `${name}: descripción fuera de rango (${loaded.description.length})`);
  }
  for (const leaked of ['graphify', 'openai-docs', 'skill-creator', ...PROJECT_ONLY_SKILLS]) {
    assert.ok(!byName.has(leaked), `fuga de skill no permitida en un workspace externo: ${leaked}`);
  }

  // En el directorio del perfil web-next sí deben aparecer las skills de proyecto (.dsh/skills).
  const profileScope = { scope: handle.agent, cwd: profileDir, signal: new AbortController().signal };
  const profileListed = new Map((await ctx.skills.list(profileScope)).map((s) => [s.name, s]));
  for (const name of PROJECT_ONLY_SKILLS) {
    assert.ok(profileListed.has(name), `falta skill de proyecto ${name} en web-next/.dsh/skills`);
  }
  const cordisRef = await ctx.skills.get('cordis-composition-reference', profileScope);
  assert.equal(cordisRef.invocation.modelInvocable, false, 'cordis-composition-reference debe exigir invocación explícita');

  evidence = `perfil=${diskSkills.length} + browser-skill (${EXPECTED_MODEL_INVOCABLE.length} auto, ${EXPECTED_USER_ONLY.length} solo-usuario), proyecto=${PROJECT_ONLY_SKILLS.length} aisladas a web-next, 0 fugas externas, modern-web offline y contrast-check OK`;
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
  process.stdout.write(`${evidence}\nPASS: catálogo de skills verificado en Host DSH temporal sin invocar modelo.\n`);
}
