import { executeTool } from './lib/execute-compat.mjs';
import * as dshHost from './dsh-runtime.mjs';
// Verifica la integración real de las skills Antislop y del servidor MCP en un
// Host DSH temporal. No usa modelo, credenciales ni la instancia activa.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { addUserQuestionsRelayRow } from './verification-profile.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const profileDir = resolve(here, '..');
const installAnchor = dshHost.hostAnchor;
const skillRoot = join(profileDir, '.dsh-local', 'skills');
const expectedSkills = ['antislop', 'antislop-code', 'antislop-copywriting', 'antislop-human', 'antislop-layoutmobile', 'antislop-ui'];
const verificationHome = mkdtempSync(join(tmpdir(), 'dsh-antislop-verify-'));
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
const profile = loadProfileDirectory('antislop-verification', profileDir, installAnchor);
const effective = composeEntries([...profile.layers.map((layer) => layer.patches), profile.patches]);
const presetPath = join(profileDir, '.dsh-local', 'agent-presets', 'multi-agent', 'agent.cordis.yml');
const presetText = await (await import('node:fs/promises')).readFile(presetPath, 'utf8');
for (const skill of expectedSkills) {
  if (!existsSync(join(skillRoot, skill, 'SKILL.md'))) throw new Error(`falta el SKILL.md instalado: ${skill}`);
}
if (!presetText.includes('.dsh-local\\skills') && !presetText.includes('.dsh-local/skills')) {
  throw new Error('el preset real todavía no declara .dsh-local/skills en customSkillDirs');
}
const skillRow = effective.find((entry) => entry.id === 'skill-filesystem');
const toolSkillRow = effective.find((entry) => entry.id === 'tool-skill');
const mcpRow = effective.find((entry) => entry.id === 'mcp-antislop-contrast');
if (!skillRow || !toolSkillRow) throw new Error('el perfil efectivo no contiene las filas reales skill-filesystem y tool-skill');
if (!mcpRow) throw new Error('fila pendiente: falta mcp-antislop-contrast en la composición efectiva del perfil');
const customRootMatch = presetText.match(/^\s*-\s*(.+\.dsh-local[\\/]skills)\s*$/mu);
if (!customRootMatch) throw new Error('no pude leer .dsh-local/skills de customSkillDirs en el preset real');
const customSkillDir = resolve(customRootMatch[1]);
skillRow.config = { ...skillRow.config, customSkillDirs: [customSkillDir] };
const surfaceIndex = effective.findIndex((entry) => entry.id === 'open-in-app' || entry.id === 'host-open-in-app');
if (surfaceIndex <= 0) throw new Error('no encontré la frontera del Host (open-in-app)');
const omittedHostRows = new Set(['session-telemetry-otel', 'credentials', 'session-log-download']);
const hostRows = effective.slice(0, surfaceIndex).filter((entry) => !omittedHostRows.has(entry.id)).map((entry) => structuredClone(entry));
addUserQuestionsRelayRow(effective, hostRows);
for (const id of ['agent-presets', 'agent-preset-registry', 'preset-multi-agent', 'preset-explore', 'preset-plan', 'dsh-extra-tools', 'dsh-subagent-routing', 'skill-filesystem', 'tool-skill', 'mcp-antislop-contrast']) {
  const entry = effective.find((candidate) => candidate.id === id);
  if (entry && !hostRows.some((row) => row.id === id)) hostRows.push(structuredClone(entry));
}
if (!hostRows.some((row) => row.id === 'agent-presets' || row.id === 'preset-multi-agent')) {
  throw new Error('el perfil no tiene la fila de presets de agente');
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
const evidence = [];
const signal = new AbortController().signal;
const readText = (result) => (result.content ?? []).map((part) => part.text ?? '').join('');
const parseTool = async (foreground, background) => {
  const result = await executeTool(ctx.tools, {
    callId: randomUUID(), name: 'mcp__antislop-contrast__check_contrast',
    arguments: { foreground, background }, agent: handle.agent, signal,
  });
  return { result, text: readText(result), value: (() => { try { return JSON.parse(readText(result)); } catch { return undefined; } })() };
};

try {
  writeFileSync(join(projectDir, 'cordis.yml'), '[]\n');
  const workspace = join(verificationHome, 'workspace');
  mkdirSync(workspace, { recursive: true });
  ctx = await boot(
    'antislop-verification',
    join(projectDir, 'cordis.yml'),
    [{ insert: hostRows }],
    async (hostCtx) => {
      hostCtx.provide('profileContext', {
        name: 'antislop-verification',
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
    sessionId: randomUUID(), meta: { cwd: workspace, agentPreset: 'multi-agent' },
    agentOptions: { provider: 'google', model: 'gemini-4-argon' },
    setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'multi-agent'); },
  });

  const skills = await ctx.skills.list({ scope: handle.agent, cwd: workspace, signal });
  const names = new Set(skills.map((skill) => skill.name));
  const missingSkills = expectedSkills.filter((name) => !names.has(name));
  if (missingSkills.length) throw new Error(`el registro real no cargó desde customSkillDirs: ${missingSkills.join(', ')}`);
  evidence.push(`skills reales en ctx.skills.list: ${expectedSkills.join(', ')}`);

  const whiteBlack = await parseTool('#FFFFFF', '#000000');
  if (whiteBlack.result.isError || !whiteBlack.value || Math.abs(whiteBlack.value.ratio - 21) > 0.001 || !whiteBlack.value.normal_text?.pass || !whiteBlack.value.large_text?.pass) {
    throw new Error(`blanco/negro inesperado: ${whiteBlack.text}`);
  }
  evidence.push(`check_contrast blanco/negro: ${whiteBlack.value.ratio}:1, normal y grande pasan`);

  const grayWhite = await parseTool('#777777', '#FFFFFF');
  if (grayWhite.result.isError || !grayWhite.value || grayWhite.value.normal_text?.pass !== false) throw new Error(`gris/blanco debía fallar para texto normal: ${grayWhite.text}`);
  evidence.push(`gris/blanco: ${grayWhite.value.ratio}:1, texto normal falla`);

  // Este color produce 4.499888…:1: el valor mostrado redondea a 4.50, pero
  // el dictamen debe usar el valor sin redondear y fallar el umbral 4.5.
  const edge = await parseTool('#006FFB', '#FFFFFF');
  if (edge.result.isError || !edge.value || edge.value.ratio !== 4.5 || edge.value.normal_text?.pass !== false) throw new Error(`el límite 4.498…:1 debía mostrar 4.5 y fallar: ${edge.text}`);
  evidence.push(`límite (ratio real 4.499888…): muestra ${edge.value.ratio}, normal falla`);

  const invalid = await parseTool('#FFFFFF00', '#FFFFFF');
  if (!invalid.result.isError) throw new Error(`color inválido #FFFFFF00 fue aceptado por el MCP: ${invalid.text}`);
  const malformed = await parseTool('##FFFFFF', '#FFFFFF');
  if (!malformed.result.isError) throw new Error(`color inválido ##FFFFFF fue aceptado por el MCP: ${malformed.text}`);
  evidence.push('colores inválidos #FFFFFF00 y ##FFFFFF: isError=true');
} catch (error) {
  failure = error;
} finally {
  try {
    await handle?.dispose();
    await ctx?.fiber.dispose();
  } finally {
    cleanup();
    process.off('exit', cleanup);
  }
}
process.stdout.write(`${evidence.map((line) => `  ${line}`).join('\n')}\n`);
if (failure) {
  process.stderr.write(`FAIL: ${failure.message}\n`);
  process.exitCode = 1;
} else {
  process.stdout.write('PASS: skills Antislop y contraste MCP verificados en Host temporal real.\n');
}
