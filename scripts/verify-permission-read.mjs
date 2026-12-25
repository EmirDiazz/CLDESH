import { executeTool } from './lib/execute-compat.mjs';
import * as dshHost from './dsh-runtime.mjs';
// Reglas de lectura de punta a punta: host temporal con el perfil real, reglas en
// `<DSH_HOME>/permission-rules.json` y llamadas REALES a `ctx.tools.execute`.
//
// Importa porque el sandbox no frena lecturas: hasta ahora lo único que protegía `storages`,
// `sessions` y `.credentials.yaml` era la instrucción del prompt. Este script prueba que
// `/deny read …`, `/deny glob …` y `/deny grep …` sí bloquean la herramienta.
import { randomUUID } from 'node:crypto';
import { existsSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { CLAUDE_SETTINGS_TTL_MS, createPermissionRules, decide, parseRules, RULES_STAMP_TTL_MS } from '../.dsh-local/dsh-permission-rules/lib/index.js';
import { addUserQuestionsRelayRow } from './verification-profile.mjs';

const profileDir = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const tempHome = mkdtempSync(join(tmpdir(), 'dsh-permission-read-'));
const tempRoot = realpathSync(tmpdir());
const cleanupTarget = realpathSync(tempHome);
if (!cleanupTarget.startsWith(`${tempRoot}${sep}`) || cleanupTarget === tempRoot) throw new Error(`unsafe temp cleanup path: ${cleanupTarget}`);
const projectDir = join(tempHome, 'project');
mkdirSync(projectDir, { recursive: true });
const links = [
  [join(tempHome, 'node_modules'), join(profileDir, 'node_modules')],
  [join(projectDir, 'node_modules'), join(profileDir, 'node_modules')],
];
for (const [link, target] of links) {
  if (!existsSync(target)) throw new Error(`profile node_modules missing: ${target}`);
  symlinkSync(target, link, 'junction');
}
const cleanup = () => {
  for (const [link] of links) try { rmdirSync(link); } catch {}
  if (existsSync(cleanupTarget)) rmSync(cleanupTarget, { recursive: true, force: true });
};
process.once('exit', cleanup);
process.env.DSH_HOME = tempHome;

// Las reglas viven en el home temporal: nunca en el rules.json real del perfil.
const rulesFile = join(tempHome, 'permission-rules.json');
// Arranca CORRUPTO a propósito: un `rulesPath` configurado que no se puede leer no debe apagar el
// fence en silencio. La primera tanda de llamadas comprueba que falla cerrado; después se escribe
// el juego de reglas válido y sigue el resto.
writeFileSync(rulesFile, '{ "version": 1, "rules": [ \n');
const baseRules = {
  version: 1,
  rules: [
    { effect: 'deny', tool: 'read', pattern: '**/secret.txt' },
    { effect: 'deny', tool: 'read', pattern: 'secrets/**' },
    { effect: 'deny', tool: 'glob', pattern: 'certs/*.pem' },
    { effect: 'deny', tool: 'grep', pattern: 'secrets/**' },
    // Ancladas al home con forma `.dsh`: cubren rutas absolutas y raíces de búsqueda.
    { effect: 'deny', tool: 'read', pattern: '**/.dsh/storages/**' },
    { effect: 'deny', tool: 'glob', pattern: '**/.dsh/storages/**' },
    { effect: 'deny', tool: 'grep', pattern: '**/.dsh/sessions/**' },
  ],
};

const installAnchor = dshHost.hostAnchor;
const fromDsh = createRequire(installAnchor);
const loadDsh = (name) => import(pathToFileURL(fromDsh.resolve(name)).href);
const [{ boot, composeEntries, loadProfileDirectory }, { scopeOf }] = await Promise.all([
  loadDsh('@deepseek-ai/dsh-app-boot'),
  loadDsh('@deepseek-ai/dsh-scope'),
]);

const profile = loadProfileDirectory('permission-read-verification', profileDir, installAnchor);
const effective = composeEntries([...profile.layers.map((layer) => layer.patches), profile.patches]);
// 0.2.x: la frontera del Host es `host-open-in-app` (en 0.1.x era `open-in-app`).
const surfaceIndex = effective.findIndex((entry) => entry.id === 'open-in-app' || entry.id === 'host-open-in-app');
if (surfaceIndex <= 0) throw new Error('no encontré la frontera del Host (open-in-app)');
const omitted = new Set(['hmr', 'session-telemetry-otel', 'credentials', 'authorization', 'deepseek-account', 'session-log-download', 'session-title-llm', 'llm-retry']);
const hostRows = effective.slice(0, surfaceIndex).filter((entry) => !omitted.has(entry.id));
addUserQuestionsRelayRow(effective, hostRows);
const selection = hostRows.find((entry) => entry.id === 'subagent-model-selection-settings');
if (!selection) throw new Error('falta el proveedor de selección de modelo del Host');
selection.config = { ...selection.config, enabled: true, allowedModels: [{ provider: 'google', model: 'gemini-4-argon' }] };
// 0.2.x: registro de presets + una fila `@deepseek-ai/dsh-agent-preset` por preset del perfil.
for (const id of ['agent-preset-registry', 'preset-multi-agent', 'preset-explore', 'preset-plan', 'permission-rules', 'claude-ui', 'model-picker', 'dsh-subagent-routing']) {
  const entry = effective.find((candidate) => candidate.id === id);
  if (!entry) throw new Error(`el perfil no tiene la fila ${id}`);
  if (!hostRows.includes(entry)) hostRows.push(entry);
}
// El perfil fija `rulesPath` al rules.json del perfil (para que la instancia viva no dependa de
// DSH_HOME) y `requireSource: true` (modo estricto). En este host temporal las
// reglas de prueba viven en el home temporal, así que la fila se reapunta acá: si no, esta
// verificación leería las reglas reales del perfil. La clave `requireSource` se conserva a propósito:
// así esta verificación corre con la MISMA política de fuente que la instancia viva, y por eso el
// archivo temporal se escribe siempre de forma explícita antes de arrancar (abajo, corrupto a
// propósito; luego válido). Sin ese archivo, el modo estricto denegaría todo lo cubierto.
// El preset aún puede nombrar `dsh-workflow-worker-thread`, retirado en 0.2.x (lo reemplaza `dsh-workflow-ptc`).
const swapWorkflowEngine = (rows) => {
  for (const row of rows ?? []) {
    if (row?.name === '@deepseek-ai/dsh-workflow-worker-thread') row.name = '@deepseek-ai/dsh-workflow-ptc';
    if (Array.isArray(row?.config)) swapWorkflowEngine(row.config);
    if (Array.isArray(row?.config?.plugins)) swapWorkflowEngine(row.config.plugins);
  }
};
for (const row of hostRows) if (row.id?.startsWith('preset-')) swapWorkflowEngine([row]);
const rulesRow = hostRows.find((entry) => entry.id === 'permission-rules');
if (!rulesRow) throw new Error('el perfil no tiene la fila permission-rules');
rulesRow.config = { ...(rulesRow.config ?? {}), rulesPath: rulesFile };
const strictSource = rulesRow.config.requireSource === true;
if (rulesRow.config.rulesPath !== rulesFile) throw new Error('la fila no quedó apuntando al archivo temporal');
if (!existsSync(rulesFile)) throw new Error('falta el archivo de reglas temporal antes del arranque');

const steps = [];
// Direct filesystem changes are observed after the cache window, unlike /deny and /unrule.
const waitForRulesStamp = () => new Promise(resolve => setTimeout(resolve, RULES_STAMP_TTL_MS + 20));
let ctx;
let handle;
let failure;
let stage = 'inicializar host temporal';
try {
  const configPath = join(projectDir, 'cordis.yml');
  writeFileSync(configPath, '[]\n');
  // 0.2.x: `settings` y `config-editor` exigen `profileContext`, que `dsh` provee al arrancar un perfil;
  // se replica con el perfil real en solo lectura y el home temporal.
  ctx = await boot('permission-read-verification', configPath, [{ insert: hostRows }], async (hostCtx) => {
    hostCtx.provide('profileContext', {
      name: 'permission-read-verification',
      dir: profileDir,
      patchPath: join(profileDir, 'cordis.patch.yml'),
      installAnchor,
      startedBundles: profile.layers.map((layer) => layer.packageName),
      cwd: projectDir,
      home: tempHome,
      overlays: [], overlayPaths: [],
      telemetryDisabledEnv: '1',
    });
  }, pathToFileURL(join(profileDir, 'package.json')).href);

  const workspace = join(tempHome, 'workspace');
  mkdirSync(join(workspace, 'secrets'), { recursive: true });
  mkdirSync(join(workspace, 'certs'), { recursive: true });
  mkdirSync(join(workspace, 'src'), { recursive: true });
  writeFileSync(join(workspace, 'README.md'), 'hola desde el workspace\n');
  writeFileSync(join(workspace, 'secret.txt'), 'CLAVE-QUE-NO-SE-DEBE-LEER\n');
  writeFileSync(join(workspace, 'secrets', 'key.pem'), 'PRIVADA\n');
  writeFileSync(join(workspace, 'certs', 'server.pem'), 'PRIVADA\n');
  writeFileSync(join(workspace, 'src', 'app.js'), 'const todo = 1;\n');

  handle = await ctx.agents.create({
    sessionId: randomUUID(),
    meta: { cwd: workspace, agentPreset: 'multi-agent' },
    agentOptions: { provider: 'google', model: 'gemini-4-argon' },
    setup: async (agentCtx) => { await ctx.agentPresets.mount(agentCtx, 'multi-agent'); },
  });

  const scopeKey = scopeOf(handle.agent.ctx);
  const names = new Set(ctx.tools.getAll(scopeKey).map((schema) => schema.name));
  for (const name of ['read', 'glob', 'grep']) assert.ok(names.has(name), `el preset no expone ${name}`);
  const hasSearch = names.has('web_search');

  const call = async (name, args) => {
    const result = await executeTool(ctx.tools, { callId: randomUUID(), name, arguments: args, agent: handle.agent, signal: new AbortController().signal });
    const text = (result.content ?? []).filter((block) => block?.type === 'text').map((block) => block.text ?? '').join('');
    return { isError: result.isError === true, text };
  };

  // El rulesPath configurado apunta a un archivo que no se puede interpretar: el fence NO se apaga.
  stage = 'rulesPath configurado corrupto';
  const corrupt = await call('read', { file_path: join(workspace, 'README.md') });
  assert.equal(corrupt.isError, true, `con reglas corruptas la lectura pasó igual: ${corrupt.text}`);
  assert.match(corrupt.text, /no disponibles/u, `el motivo no es un diagnóstico útil: ${corrupt.text}`);
  assert.match(corrupt.text, /permission-rules\.json/u, 'el diagnóstico nombra el archivo configurado');
  steps.push(`PASS rulesPath corrupto (modo ${strictSource ? 'estricto requireSource' : 'normal'}): la lectura queda denegada con diagnóstico (${corrupt.text.split('\n')[0].slice(0, 110)}).`);

  // Ahora sí, el juego de reglas válido sobre el que corre el resto de la verificación.
  writeFileSync(rulesFile, `${JSON.stringify(baseRules, null, 2)}\n`);
  await waitForRulesStamp();

  stage = '/deny read';
  const allowed = await call('read', { file_path: join(workspace, 'README.md') });
  assert.equal(allowed.isError, false, `la lectura permitida falló: ${allowed.text}`);
  assert.match(allowed.text, /hola desde el workspace/u);
  const deniedRoot = await call('read', { file_path: join(workspace, 'secret.txt') });
  assert.equal(deniedRoot.isError, true, `la lectura denegada pasó: ${deniedRoot.text}`);
  assert.match(deniedRoot.text, /secret\.txt|\*\*\/secret\.txt/u);
  const deniedNested = await call('read', { file_path: join(workspace, 'secrets', 'key.pem') });
  assert.equal(deniedNested.isError, true, `la lectura anidada denegada pasó: ${deniedNested.text}`);
  assert.doesNotMatch(deniedRoot.text + deniedNested.text, /CLAVE-QUE-NO-SE-DEBE-LEER|PRIVADA/u, 'el contenido denegado no se filtró');
  steps.push(`PASS /deny read: README permitido, secret.txt y secrets/key.pem bloqueados (${deniedRoot.text.split('\n')[0].slice(0, 90)}).`);

  stage = '/deny glob';
  const globDenied = await call('glob', { pattern: 'certs/*.pem' });
  assert.equal(globDenied.isError, true, `el glob denegado pasó: ${globDenied.text}`);
  const globAllowed = await call('glob', { pattern: 'src/*.js' });
  assert.equal(globAllowed.isError, false, `el glob permitido falló: ${globAllowed.text}`);
  steps.push('PASS /deny glob: certs/*.pem bloqueado y src/*.js permitido.');

  stage = '/deny grep';
  const grepDenied = await call('grep', { pattern: 'PRIVADA', path: 'secrets' });
  assert.equal(grepDenied.isError, true, `el grep denegado pasó: ${grepDenied.text}`);
  assert.doesNotMatch(grepDenied.text, /PRIVADA:PRIVADA/u);
  const grepAllowed = await call('grep', { pattern: 'todo', path: 'src' });
  assert.equal(grepAllowed.isError, false, `el grep permitido falló: ${grepAllowed.text}`);
  assert.match(grepAllowed.text, /app\.js/u, 'el grep permitido devuelve el archivo');
  steps.push('PASS /deny grep: secrets/** bloqueado y src permitido.');

  // Raíces de búsqueda y rutas absolutas: si `glob`/`grep` solo comparan la forma relativa,
  // una raíz absoluta elude las reglas ancladas a `.dsh`.
  stage = 'raíces absolutas de glob/grep/read';
  mkdirSync(join(tempHome, '.dsh', 'storages', 'deep'), { recursive: true });
  mkdirSync(join(tempHome, '.dsh', 'sessions'), { recursive: true });
  writeFileSync(join(tempHome, '.dsh', 'storages', 'x.json'), '{"secreto":"no-leer"}\n');
  writeFileSync(join(tempHome, '.dsh', 'sessions', 'y.jsonl'), '{"secreto":"no-leer"}\n');
  const globRoot = await call('glob', { pattern: '*.json', path: join(tempHome, '.dsh', 'storages') });
  assert.equal(globRoot.isError, true, `glob con raíz absoluta eludió el deny: ${globRoot.text}`);
  assert.match(globRoot.text, /regla/u);
  const globRootNested = await call('glob', { pattern: '*', path: join(tempHome, '.dsh', 'storages', 'deep').toUpperCase() });
  assert.equal(globRootNested.isError, true, `glob con raíz absoluta en mayúsculas eludió el deny: ${globRootNested.text}`);
  assert.match(globRootNested.text, /regla/u, 'la negativa viene de la regla, no de una ruta inexistente');
  const grepRoot = await call('grep', { pattern: 'secreto', path: join(tempHome, '.dsh', 'sessions') });
  assert.equal(grepRoot.isError, true, `grep con raíz absoluta eludió el deny: ${grepRoot.text}`);
  assert.match(grepRoot.text, /regla/u);
  const readAbs = await call('read', { file_path: join(tempHome, '.dsh', 'storages', 'x.json') });
  assert.equal(readAbs.isError, true, `read con ruta absoluta eludió el deny: ${readAbs.text}`);
  assert.match(readAbs.text, /regla/u);
  assert.doesNotMatch(globRoot.text + grepRoot.text + readAbs.text, /no-leer/u, 'las rutas denegadas no filtran contenido');
  steps.push('PASS raíces absolutas: glob.path, grep.path y read con ruta absoluta quedan denegados.');

  stage = 'reglas de Claude Code del proyecto (.claude/settings.json)';
  // Un proyecto hecho con Claude Code trae sus propias reglas: el fence respeta las deny/ask (nunca allow).
  mkdirSync(join(workspace, '.claude'), { recursive: true });
  writeFileSync(join(workspace, '.env'), 'TOKEN=que-no-se-debe-leer\n');
  writeFileSync(join(workspace, '.claude', 'settings.json'), JSON.stringify({ permissions: { allow: ['Read(./secret.txt)'], deny: ['Read(./.env)'] } }));
  // La ausencia de settings.json también se recuerda CLAUDE_SETTINGS_TTL_MS: una regla nueva rige al vencer esa ventana.
  await new Promise((resolve) => setTimeout(resolve, CLAUDE_SETTINGS_TTL_MS + 20));
  const claudeDenied = await call('read', { file_path: join(workspace, '.env') });
  assert.equal(claudeDenied.isError, true, `el deny de .claude/settings.json no frenó la lectura: ${claudeDenied.text}`);
  assert.match(claudeDenied.text, /de \.claude\/settings\.json del proyecto/u);
  assert.doesNotMatch(claudeDenied.text, /que-no-se-debe-leer/u);
  const claudeAllowIgnored = await call('read', { file_path: join(workspace, 'secret.txt') });
  assert.equal(claudeAllowIgnored.isError, true, 'un allow del repositorio no puede abrir lo que el perfil niega');
  assert.equal((await call('read', { file_path: join(workspace, 'README.md') })).isError, false, 'el resto del proyecto sigue legible');
  steps.push('PASS .claude/settings.json: Read(./.env) del proyecto denegado de verdad; su allow no abre secret.txt.');

  stage = '/deny web_search (queries[])';
  if (hasSearch) {
    // El host llama `web_search` con `queries: string[]`; la regla mira todas las consultas.
    writeFileSync(rulesFile, `${JSON.stringify({ version: 1, rules: [...baseRules.rules, { effect: 'deny', tool: 'web_search', pattern: '*pendrive*' }] }, null, 2)}\n`);
    await waitForRulesStamp();
    const searchDenied = await call('web_search', { queries: ['comprar pendrive'] });
    assert.equal(searchDenied.isError, true, `la búsqueda denegada pasó al proveedor: ${searchDenied.text}`);
    assert.match(searchDenied.text, /regla/u);
    steps.push(`PASS /deny web_search: la consulta en queries[] queda denegada antes del proveedor (${searchDenied.text.split('\n')[0].slice(0, 90)}).`);
  } else {
    steps.push('SKIP /deny web_search: el preset de esta verificación no expone web_search.');
  }

  stage = '/rules muestra las reglas activas';
  const listed = await ctx.commands.execute(handle.agent, '/rules', [], new AbortController().signal);
  assert.equal(listed?.result?.kind, 'success', JSON.stringify(listed?.result));
  assert.match(listed.result.text, /deny read \*\*\/secret\.txt/u);
  assert.match(listed.result.text, /deny grep secrets\/\*\*/u);
  assert.match(listed.result.text, /deny glob \*\*\/\.dsh\/storages\/\*\*/u);
  assert.doesNotMatch(listed.result.text, /aviso:/u, 'no hay diagnóstico cuando la fuente es válida');
  // Las del .claude/settings.json del proyecto (caso anterior) aparecen aparte, sin número.
  assert.match(listed.result.text, /Del proyecto \(\.claude\/settings\.json, solo deny\/ask; se cambian en ese archivo\):\n- deny read .*\/\.env/u);
  steps.push(`PASS /rules: las ${(hasSearch ? baseRules.rules.length + 1 : baseRules.rules.length)} reglas están activas y sin avisos.`);

  // Gestión desde el chat con los comandos reales: filtro de /rules, /ask, /unrule con eco y errores.
  stage = '/rules con filtro, /ask y /unrule';
  const run = async (line) => (await ctx.commands.execute(handle.agent, line, [], new AbortController().signal))?.result;
  const onlyGlob = await run('/rules glob');
  assert.equal(onlyGlob?.kind, 'success', JSON.stringify(onlyGlob));
  assert.match(onlyGlob.text, /^3\. deny glob certs\/\*\.pem\n6\. deny glob \*\*\/\.dsh\/storages\/\*\*/u, 'el filtro conserva los números de la lista completa');
  assert.doesNotMatch(onlyGlob.text, /deny read/u);
  assert.equal((await run('/rules cualquiera'))?.kind, 'error');
  const badTool = await run('/deny multi_edit src/**');
  assert.match(badTool?.text ?? '', /se gobierna con las reglas de edit/u);
  const added = await run('/ask read README.md');
  assert.match(added?.text ?? '', /^Regla añadida: ask read README\.md/u);
  const total = parseRules(readFileSync(rulesFile, 'utf8')).rules.length;
  steps.push('PASS gestión: /rules glob filtra con los números reales, /rules con filtro inválido da error, multi_edit apunta a edit y /ask escribe en el archivo temporal.');

  // Acceso total con el preset real del host: una regla `ask` no puede quedar «rechazada por la
  // persona» sin preguntarle. Se deniega con el motivo real y, al volver, la regla vuelve a preguntar.
  stage = 'acceso total (/permission danger-full-access) con una regla ask';
  const toFull = await run('/permission danger-full-access');
  if (toFull?.kind === 'success') {
    const askedInFull = await call('read', { file_path: join(workspace, 'README.md') });
    assert.equal(askedInFull.isError, true, `en acceso total la regla ask dejó pasar la lectura: ${askedInFull.text}`);
    assert.match(askedInFull.text, /regla: README\.md \(pide confirmación, pero este chat está en acceso total/u, askedInFull.text);
    assert.doesNotMatch(askedInFull.text, /hola desde el workspace/u);
    assert.doesNotMatch(askedInFull.text, /the user rejected/u, 'no se le atribuye a la persona un rechazo que no hizo');
    const stillDenied = await call('read', { file_path: join(workspace, 'secret.txt') });
    assert.equal(stillDenied.isError, true, 'en acceso total las reglas deny siguen bloqueando');
    assert.doesNotMatch(stillDenied.text, /CLAVE-QUE-NO-SE-DEBE-LEER/u);
    const back = await run('/permission workspace-write');
    assert.equal(back?.kind, 'success', JSON.stringify(back));
    steps.push('PASS acceso total: con /permission danger-full-access una regla ask se deniega con «está en acceso total» (no como rechazo de la persona), las deny siguen bloqueando y /permission workspace-write vuelve.');
  } else {
    steps.push(`SKIP acceso total: el host no ofrece /permission en esta composición (${JSON.stringify(toFull)}).`);
  }
  const removed = await run(`/unrule ${total}`);
  assert.equal(removed?.text, `Regla ${total} eliminada: ask read README.md. Los números de las siguientes bajan uno.`);
  assert.equal(parseRules(readFileSync(rulesFile, 'utf8')).rules.length, total - 1);
  assert.equal((await call('read', { file_path: join(workspace, 'README.md') })).isError, false, 'sin la regla ask la lectura vuelve a pasar');
  steps.push('PASS /unrule: dice qué regla quitó y la lectura vuelve a pasar.');

  // El guard monotónico es la vía que sí alcanza las ejecuciones del plano agente en la instancia
  // viva. Se comprueba contra el host real: está registrado y devuelve motivo (deny) con el
  // contrato `tools.guard(fn) -> string`.
  stage = 'guard monotónico del host real';
  const guards = [];
  const entries = ctx.tools?.guards?.global?.guards ?? ctx.tools?.layers?.global?.guards;
  if (entries && typeof entries.values === 'function') for (const guard of entries.values()) guards.push(guard);
  assert.ok(guards.length >= 1, `el host no tiene ningún guard global registrado (claves: ${Object.keys(ctx.tools ?? {}).join(', ')})`);
  const guardDenied = guards
    .map((guard) => guard({ name: 'read', arguments: { file_path: join(tempHome, '.dsh', 'storages', 'x.json') }, agent: handle.agent }))
    .find((reason) => typeof reason === 'string');
  assert.match(String(guardDenied), /permission-rules: regla/u, `el guard registrado no deniega: ${guardDenied}`);
  const guardAllowed = guards.every((guard) => guard({ name: 'read', arguments: { file_path: join(workspace, 'src', 'app.js') }, agent: handle.agent }) === undefined);
  assert.equal(guardAllowed, true, 'el guard no debe denegar una lectura legítima');
  steps.push(`PASS guard monotónico: ${guards.length} guard(s) global(es); deniega por regla y deja pasar el workspace.`);

  // El fence que trae el perfil de verdad (rules.json) tiene que bloquear los archivos de estado.
  stage = 'fence del perfil (rules.json real)';
  const fenceFile = join(profileDir, '.dsh-local', 'dsh-permission-rules', 'rules.json');
  assert.ok(existsSync(fenceFile), 'el perfil debe traer rules.json');
  const fence = parseRules(readFileSync(fenceFile, 'utf8'));
  const fenceExec = (value) => ({ name: 'read', arguments: { file_path: value }, agent: { session: { header: { cwd: workspace } } } });
  for (const target of ['../storages/sessions/x.json', '../../storages/a.db', '../.credentials.yaml', '..\\storages\\x.json']) {
    assert.equal(decide(fence, fenceExec(target))?.kind, 'deny', `el fence del perfil no bloquea ${target}`);
  }
  assert.equal(decide(fence, fenceExec('src/app.js')), undefined, 'el fence no debe bloquear el workspace');
  assert.equal(decide(fence, { name: 'grep', arguments: { pattern: 'x', path: '../storages' }, agent: { session: { header: { cwd: workspace } } } })?.kind, 'deny', 'el fence también cubre grep sobre storages');

  // Con un home con forma de `.dsh`, las reglas de ruta absoluta cubren sessions y settings.yaml
  // sin depender de cuántos `../` tenga el workspace, y no tocan node_modules.
  const dshShaped = { session: { header: { cwd: join(tempHome, '.dsh', 'profiles', 'web') } } };
  const shapedExec = (value) => ({ name: 'read', arguments: { file_path: value }, agent: dshShaped });
  for (const target of ['../../sessions/abc.jsonl', '../../settings.yaml', '../../storages/x.db', '../../.credentials.yaml']) {
    assert.equal(decide(fence, shapedExec(target))?.kind, 'deny', `el fence no cubre ${target} desde un workspace dentro de .dsh`);
  }
  assert.equal(decide(fence, shapedExec('node_modules/@deepseek-ai/dsh-api-session-controller/lib/types/client/sessions/session.js')), undefined, 'el fence no bloquea node_modules/**/sessions/**');

  // Y que el host real lo respete: se copia el rules.json del perfil al home temporal.
  mkdirSync(join(tempHome, 'storages', 'sessions'), { recursive: true });
  writeFileSync(join(tempHome, 'storages', 'sessions', 'x.json'), '{"secreto":"no-leer"}\n');
  writeFileSync(join(tempHome, '.credentials.yaml'), 'apiKey: no-leer\n');
  copyFileSync(fenceFile, rulesFile);
  await waitForRulesStamp();
  const fenceRead = await call('read', { file_path: join(tempHome, 'storages', 'sessions', 'x.json') });
  assert.equal(fenceRead.isError, true, `el fence no bloqueó la lectura real: ${fenceRead.text}`);
  assert.match(fenceRead.text, /regla/u);
  const fenceCreds = await call('read', { file_path: join(tempHome, '.credentials.yaml') });
  assert.equal(fenceCreds.isError, true, `el fence no bloqueó .credentials.yaml: ${fenceCreds.text}`);
  assert.doesNotMatch(fenceRead.text + fenceCreds.text, /no-leer/u, 'el fence no filtra contenido');
  const fenceOk = await call('read', { file_path: join(workspace, 'src', 'app.js') });
  assert.equal(fenceOk.isError, false, `el fence rompió una lectura legítima: ${fenceOk.text}`);
  steps.push(`PASS fence del perfil: ${fence.rules.length} reglas cargadas; storages/sessions y .credentials.yaml bloqueados de verdad, el workspace sigue legible.`);

  // Pérdida en caliente del rulesPath configurado: se conserva la última política válida (el fence
  // no se apaga) y las lecturas legítimas siguen funcionando.
  stage = 'pérdida del rulesPath en caliente';
  rmSync(rulesFile);
  await waitForRulesStamp();
  const afterLoss = await call('read', { file_path: join(tempHome, 'storages', 'sessions', 'x.json') });
  assert.equal(afterLoss.isError, true, `el fence se apagó al perderse el archivo: ${afterLoss.text}`);
  assert.match(afterLoss.text, /regla/u, 'sigue denegando con la última política válida');
  const stillAllowed = await call('read', { file_path: join(workspace, 'src', 'app.js') });
  assert.equal(stillAllowed.isError, false, `la última política válida rompió una lectura legítima: ${stillAllowed.text}`);
  const listedAfterLoss = await ctx.commands.execute(handle.agent, '/rules', [], new AbortController().signal);
  assert.match(listedAfterLoss?.result?.text ?? '', /aviso:.*no disponibles/u, '/rules avisa aunque siga sirviendo la última válida');
  steps.push('PASS pérdida en caliente: se conserva la última política válida y /rules avisa del archivo perdido.');

  // La ausencia también es fatal en modo estricto (con la fuente ya leída manda la última válida, así
  // que la falta de archivo se prueba en un proceso limpio: acá se comprueba el contrato del factory
  // con el mismo `requireSource` de la fila y un path TEMP que nunca existe).
  stage = 'modo estricto: ausencia de fuente';
  const strictRules = createPermissionRules({ rulesPath: join(tempHome, 'no-existe', 'permission-rules.json'), requireSource: strictSource });
  const strictGuard = strictRules.guard({ name: 'read', arguments: { file_path: join(workspace, 'src', 'app.js') }, agent: handle.agent });
  if (strictSource) {
    assert.match(String(strictGuard), /reglas no disponibles/u, 'en modo estricto una fuente ausente debe denegar');
    assert.equal(strictRules.guard({ name: 'todo_write', arguments: {} }), undefined, 'fuera del dominio no se deniega');
    steps.push('PASS modo estricto: fuente ausente deniega lo cubierto y no toca herramientas fuera del dominio.');
  } else {
    assert.equal(strictGuard, undefined, 'sin requireSource la ausencia inicial es opcional');
    steps.push('SKIP modo estricto: la fila no fija requireSource (ausencia opcional verificada).');
  }
} catch (error) {
  failure = error;
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  process.stderr.write(`FAIL at ${stage}: ${detail}\n`);
} finally {
  try {
    await handle?.dispose();
  } catch (error) {
    process.stderr.write(`AGENT CLEANUP FAIL: ${error instanceof Error ? error.message : String(error)}\n`);
    failure ??= error;
  }
  try {
    await ctx?.fiber.dispose();
  } catch (error) {
    process.stderr.write(`HOST CLEANUP FAIL: ${error instanceof Error ? error.message : String(error)}\n`);
    failure ??= error;
  }
  try {
    cleanup();
    process.off('exit', cleanup);
  } catch (error) {
    process.stderr.write(`TEMP CLEANUP FAIL: ${error instanceof Error ? error.message : String(error)}\n`);
    failure ??= error;
  }
}
process.stdout.write(`${steps.join('\n')}\n`);
if (failure) process.exitCode = 1;
else process.stdout.write('Permission read rules verified.\n');
