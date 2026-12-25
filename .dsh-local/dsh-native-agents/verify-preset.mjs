import { executeTool } from '../dsh-subagent-routing/test/tool-execute-compat.mjs';
import * as dshHost from '../../scripts/dsh-runtime.mjs';
// Mount the real multi-agent preset against DSH's Host services, without a model turn.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const profileDir = resolve(here, '..', '..');
// El home va dentro del paquete a propósito: los plugins locales del preset (`dsh-extra-tools/…`) se
// resuelven subiendo desde acá; en el temporal del sistema el preset no arma. El exportador limpio salta
// estas carpetas (`verification-*`, igual que .gitignore).
const verificationHome = mkdtempSync(join(here, 'verification-'));
const ownedRoot = realpathSync(here);
const cleanupTarget = realpathSync(verificationHome);
assert.ok(cleanupTarget.startsWith(`${ownedRoot}${sep}`) && cleanupTarget !== ownedRoot, 'refusing cleanup outside owned bundle');
const cleanup = () => {
  if (existsSync(cleanupTarget)) rmSync(cleanupTarget, { recursive: true, force: true });
};
process.once('exit', cleanup);
process.env.DSH_HOME = verificationHome;

const installAnchor = dshHost.hostAnchor;
const fromDsh = createRequire(installAnchor);
const loadDsh = (name) => import(pathToFileURL(fromDsh.resolve(name)).href);
const [{ boot, composeEntries, loadProfileDirectory }, { scopeOf }, { applyChildComposition, childSessionMeta, resolveChildAgentOptions }] = await Promise.all([
  loadDsh('@deepseek-ai/dsh-app-boot'),
  loadDsh('@deepseek-ai/dsh-scope'),
  loadDsh('@deepseek-ai/dsh-subagent'),
]);

const profile = loadProfileDirectory('preset-verification', profileDir, installAnchor);
const effective = composeEntries([...profile.layers.map((layer) => layer.patches), profile.patches]);
// 0.2.x: la frontera del Host puede llamarse `host-open-in-app` (en 0.1.x era `open-in-app`).
const surfaceIndex = effective.findIndex((entry) => entry.id === 'open-in-app' || entry.id === 'host-open-in-app');
assert.ok(surfaceIndex > 0, 'expected the installed Web profile Host boundary');
// Keep the actual base Host seam and preset dependencies. Settings and
// credentials are outside this catalog check; the download row needs a Web
// connection, and telemetry is unrelated to agent composition. 0.2.x: el título
// por LLM y el reintento piden un modelo real, fuera de esta verificación.
// `hmr` exige una app web lista y `authorization`/`deepseek-account` esperan `credentials`.
const omittedHostRows = new Set(['session-telemetry-otel', 'credentials', 'session-log-download', 'session-title-llm', 'llm-retry', 'hmr', 'authorization', 'deepseek-account']);
const hostRows = effective.slice(0, surfaceIndex).filter((entry) => !omittedHostRows.has(entry.id));
// Catálogo gratuito de OpenCode: una ruta ACP por modelo fijado. Las filas `subagent-*` viven después de
// la superficie del Host y no entran en `hostRows` solas, así que se nombran acá; la herramienta de cada
// una se deriva del proveedor (`acp_` + guiones bajos), igual que en el preset.
const opencodeFreeSuffixes = ['', '-beam', '-crouton-alpha', '-deepseek-v4-1-flash', '-flint-40b', '-glm-5-3-flash', '-iceman', '-inkling-2-small', '-longcat-2-5', '-mimo-v2-6-flash', '-nemotron-3-5-lightning', '-nemotron-3-5-super-vl'];
const opencodeFreeRows = opencodeFreeSuffixes.map((suffix) => `subagent-opencode-free${suffix}`);
const opencodeFreeTools = opencodeFreeSuffixes.map((suffix) => `acp_opencode_free${suffix.replace(/-/gu, '_')}`);
const selection = hostRows.find((entry) => entry.id === 'subagent-model-selection-settings');
assert.ok(selection, 'Host model-selection settings provider is missing');
selection.config = {
  ...selection.config,
  enabled: true,
  allowedModels: [{ provider: 'google', model: 'gemini-4-argon' }],
};
// 0.2.x: el registro `agent-preset-registry` reemplaza a `agent-presets` y cada preset del perfil es
// una fila `@deepseek-ai/dsh-agent-preset` propia (`preset-multi-agent`, `preset-explore`, `preset-plan`).
for (const id of ['agent-preset-registry', 'preset-multi-agent', 'preset-explore', 'preset-plan', 'subagent-codex', 'subagent-codex-sol', 'subagent-codex-luna', 'subagent-claude-code', 'subagent-claude-opus', 'subagent-claude-sonnet', 'subagent-claude-haiku', 'subagent-claude-fable', 'subagent-cline', 'subagent-cline-free', 'subagent-opencode', 'subagent-kiro', 'subagent-devin', ...opencodeFreeRows, 'llm-pi-ai-local', 'claude-ui', 'model-picker', 'dsh-subagent-routing', 'user-questions-relay']) {
  const entry = effective.find((candidate) => candidate.id === id);
  assert.ok(entry, `profile is missing ${id}`);
  if (!hostRows.includes(entry)) hostRows.push(entry);
}
assert.equal(new Set(hostRows.map((entry) => entry.id)).size, hostRows.length, 'duplicate Host ids');
assert.equal(hostRows.find((entry) => entry.id === 'llm-pi-ai')?.disabled, true, 'unpatched pi-ai adapter must stay disabled');

const emptyConfig = join(verificationHome, 'cordis.yml');
writeFileSync(emptyConfig, '[]\n');
let ctx;
let handle;
let childHandle;
try {
  // 0.2.x: `settings` y `config-editor` exigen `profileContext`, que `dsh` provee al arrancar un
  // perfil; se replica con el perfil real en solo lectura y el home temporal (igual que
  // scripts/verify-permission-read.mjs).
  ctx = await boot('preset-verification', emptyConfig, [{ insert: hostRows }], async (hostCtx) => {
    hostCtx.provide('profileContext', {
      name: 'preset-verification',
      dir: profileDir,
      patchPath: join(profileDir, 'cordis.patch.yml'),
      installAnchor,
      startedBundles: profile.layers.map((layer) => layer.packageName),
      cwd: verificationHome,
      home: verificationHome,
      overlays: [], overlayPaths: [],
      telemetryDisabledEnv: '1',
    });
  }, pathToFileURL(join(profileDir, 'package.json')).href);
  // 0.2.x: el adaptador solo publica modelos de una ruta con credencial (`listModels` devuelve [] ante
  // MISSING_CREDENTIAL). Sin tocar credenciales se comprueba que la ruta `google` quedó registrada
  // por la fila local y, si la persona exportó GEMINI_API_KEY, también el catálogo.
  const googleRoute = ctx.llm.listProviders().find((provider) => provider.id === 'google');
  assert.ok(googleRoute, 'local pi-ai adapter did not register the google route');
  const googleEntry = ctx.llm.listConfigurableProviders().find((entry) => entry.provider === 'google');
  assert.equal(googleEntry?.settingsNs, 'llm-pi-ai-local', 'the google route is not owned by the local pi-ai row');
  if (process.env.GEMINI_API_KEY?.trim()) {
    const googleModels = await ctx.llm.listModels('google');
    assert.ok(googleModels.some((model) => model.id === 'gemini-4-argon'), 'local pi-ai adapter did not register Gemini');
  }
  // 0.2.x: `resolve` reemplaza a `resolveMountable` y devuelve `broken` con el motivo si no arma.
  for (const id of ['multi-agent', 'explore', 'plan']) {
    const resolved = await ctx.agentPresets.resolve(id);
    assert.equal(resolved.broken, undefined, `el preset ${id} no arma: ${resolved.broken}`);
  }
  const preset = await ctx.agentPresets.resolve('multi-agent');
  assert.equal(preset.id, 'multi-agent');
  const workspace = join(verificationHome, 'workspace');
  mkdirSync(workspace, { recursive: true });
  handle = await ctx.agents.create({
    sessionId: randomUUID(),
    meta: { cwd: workspace, agentPreset: 'multi-agent' },
    agentOptions: { provider: 'google', model: 'gemini-4-argon' },
    setup: async (agentCtx) => {
      await ctx.agentPresets.mount(agentCtx, 'multi-agent');
    },
  });
  assert.equal(handle.agent.session.header.cwd, workspace, 'Agent lost the workspace cwd');
  const scopeKey = scopeOf(handle.agent.ctx);
  assert.ok(scopeKey, 'created Agent has no scope');
  const schemas = ctx.tools.getAll(scopeKey);
  const names = schemas.map((schema) => schema.name).sort();
  assert.equal(new Set(names).size, names.length, 'duplicate model-facing tool name');
  const expected = [
    'read', 'write', 'edit', 'pwsh', 'grep', 'glob', 'skill',
    'job_list', 'job_output', 'job_kill',
    'subagent', 'subagent_fork', 'subagent_claude_code', 'subagent_codex', 'subagent_gemini', 'acp_cline', 'acp_cline_free', 'acp_opencode', 'acp_kiro', 'acp_devin', ...opencodeFreeTools,
    'subagent_claude_opus', 'subagent_claude_sonnet', 'subagent_claude_haiku', 'subagent_claude_fable', 'subagent_codex_sol', 'subagent_codex_luna',
    'subagent_claude_api',
    'list_subagent_models',
    'send_message', 'interrupt_agent', 'list_agents', 'wait_agent',
  ];
  for (const name of expected) assert.ok(names.includes(name), `mounted preset is missing ${name}`);
  // Herramientas de primer nivel (`turn_summary`, `mark_chapter`, `report_findings`,
  // `hand_off_to_session` y las tres de sesiones) las monta `dsh-session-tools` en el ámbito del agente
  // raíz, no en el plano del preset: `ctx.tools.getAll(scope)` de aquí no las ve, así que no se pueden
  // afirmar como las demás. Lo que sí se comprueba es el riesgo real de esa carencia: que el paquete
  // siga cargándose y que su lista incluya esos nombres. Si sale de `dsh.profile.bundles`, esto falla
  // en vez de dar verde mientras cada turno de primer nivel pide herramientas que ya no existen.
  const rootTools = ['turn_summary', 'mark_chapter', 'report_findings', 'hand_off_to_session', 'start_session', 'list_sessions', 'send_session_message'];
  // El `package.json` del perfil está dos niveles arriba (`.dsh-local/dsh-native-agents/`).
  const bundles = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))?.dsh?.profile?.bundles;
  assert.ok(Array.isArray(bundles) && bundles.includes('dsh-session-tools'), 'dsh-session-tools no está en dsh.profile.bundles: el chat raíz se queda sin sus herramientas');
  const sessionTools = await import(new URL('../dsh-session-tools/lib/index.js', import.meta.url).href);
  const sessionNames = sessionTools.buildSessionToolDefinitions({}, (definition) => definition).map((definition) => definition.name);
  for (const name of rootTools) assert.ok(sessionNames.includes(name), `dsh-session-tools no define ${name}`);
  assert.equal(names.filter((name) => name === 'list_subagent_models').length, 1, 'model route catalog must have one visible owner');
  const jobOutput = schemas.find((schema) => schema.name === 'job_output');
  assert.equal(jobOutput?.parameters?.properties?.wait?.type, 'boolean', 'job_output must support a blocking wait');
  childHandle = await handle.agent.ctx.agents.create({
    sessionId: randomUUID(),
    parentAgent: handle.agent,
    meta: childSessionMeta(handle.agent, 1),
    agentOptions: resolveChildAgentOptions(handle.agent, undefined, 1),
    setup: (agentCtx) => applyChildComposition(agentCtx, handle.agent, {}),
  });
  assert.equal(childHandle.agent.session.header.cwd, workspace, 'child lost parent workspace');
  assert.equal(childHandle.agent.session.header.delegationDepth, 1, 'child depth was not retained');
  assert.equal(ctx.agentPresets.composedPreset(childHandle.agent.ctx), 'multi-agent', 'child did not inherit preset');
  const childNames = ctx.tools.getAll(scopeOf(childHandle.agent.ctx)).map((schema) => schema.name);
  for (const name of expected) assert.ok(childNames.includes(name), `child did not inherit ${name}`);
  // Las de raíz son de raíz: que el hijo las tenga sería la fuga, no lo esperado.
  for (const name of rootTools) assert.ok(!childNames.includes(name), `root-only tool ${name} leaked into a child`);
  const globalNames = new Set(ctx.tools.getAll().map((schema) => schema.name));
  for (const name of ['subagent_claude_code', 'subagent_codex', 'subagent_gemini', 'subagent_claude_opus', 'subagent_codex_luna', 'subagent_claude_api']) {
    assert.ok(!globalNames.has(name), `${name} leaked into the global tool layer`);
  }
  const commandNames = ctx.commands.list(handle.agent).map((command) => command.name);
  for (const name of ['init', 'review', 'security-review', 'loop', 'goal', 'plan', 'compact']) {
    assert.ok(commandNames.includes(name), `slash command /${name} is missing`);
  }
  process.stdout.write(`slash commands: ${commandNames.sort().join(', ')}\n`);
  process.stdout.write(`preset ${preset.id}: mounted with ${names.length} tool schemas\n`);
  process.stdout.write(`required capabilities: ${expected.length} present and inherited by depth-1 child; native tools scoped to preset\n`);
  if (process.argv.includes('--list-tools')) process.stdout.write(`tools: ${names.join(', ')}\n`);
  // --call <herramienta> --prompt <texto>: ejecuta UNA delegación real contra el subagente ACP
  // montado (por ejemplo `subagent_cline_free`, que lleva un modelo gratuito fijado). Es la única
  // parte que consume cuota; sin estas banderas no se envía ningún prompt.
  const callAt = process.argv.indexOf('--call');
  if (callAt !== -1 && process.argv[callAt + 1]) {
    const toolName = process.argv[callAt + 1];
    const promptAt = process.argv.indexOf('--prompt');
    const prompt = promptAt !== -1 && process.argv[promptAt + 1] ? process.argv[promptAt + 1] : 'Responde únicamente: gratuito ok';
    assert.ok(names.includes(toolName), `${toolName} no está montada en el preset`);
    const started = Date.now();
    try {
      const result = await executeTool(ctx.tools, {
        callId: randomUUID(),
        name: toolName,
        arguments: { prompt, description: 'Prueba de modelo gratuito', run_in_background: false },
        agent: handle.agent,
        signal: AbortSignal.timeout(240_000),
      });
      const text = typeof result === 'string' ? result : JSON.stringify(result);
      process.stdout.write(`CALL_OK ${JSON.stringify({ tool: toolName, ms: Date.now() - started, text: text.slice(0, 1500) })}\n`);
    } catch (error) {
      process.stdout.write(`CALL_FAIL ${JSON.stringify({ tool: toolName, ms: Date.now() - started, name: error?.name, code: error?.code, message: String(error?.message ?? error).slice(0, 800) })}\n`);
      process.exitCode = 1;
    }
  }
  // --dump-schemas <archivo>: descripción y parámetros de cada herramienta montada (JSON).
  const dumpAt = process.argv.indexOf('--dump-schemas');
  if (dumpAt !== -1 && process.argv[dumpAt + 1]) {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(process.argv[dumpAt + 1], JSON.stringify(schemas, null, 2), 'utf8');
    process.stdout.write(`schemas: ${schemas.length} escritos en ${process.argv[dumpAt + 1]}\n`);
  }
} finally {
  try {
    await childHandle?.dispose();
    await handle?.dispose();
    await ctx?.fiber.dispose();
  } finally {
    cleanup();
    process.off('exit', cleanup);
  }
}
