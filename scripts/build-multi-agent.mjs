// Creates a readable full preset from the installed standard composition.
// No credentials or model requests. Existing sessions are never rewritten.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { profileRoot, runtimePackage, yaml } from './dsh-runtime.mjs';

const cliArgs = process.argv.slice(2);
const helpText = 'Usage: node scripts/build-multi-agent.mjs [--check|--help]\n  --check  Compare generated outputs with disk without writing.\n  --help   Show this help.';
if (cliArgs.length === 1 && cliArgs[0] === '--help') {
  console.log(helpText);
  process.exit(0);
}
if (cliArgs.some((arg) => arg !== '--check') || cliArgs.filter((arg) => arg === '--check').length > 1) {
  console.error(`Unknown or invalid arguments: ${cliArgs.join(' ') || '(none)'}`);
  console.error(helpText);
  process.exit(2);
}
const checkOnly = cliArgs.length === 1;
const presetRoot = path.join(profileRoot, '.dsh-local', 'agent-presets', 'multi-agent');
// El preset estándar solo existe en hosts 0.1.x; en 0.2.x el paquete ya no está y el preset sale de otro generador.
let standardPreset = null;
try { standardPreset = path.join(runtimePackage('dsh-agent-presets'), 'presets', 'standard', 'agent.cordis.yml'); } catch { standardPreset = null; }
if (!standardPreset || !existsSync(standardPreset)) {
  console.error('Este host no trae el preset estándar de 0.1.x (dsh-agent-presets/presets/standard/agent.cordis.yml).');
  console.error('En 0.2.x el preset multi-agent se genera con: node scripts/build-preset-0.2.mjs. No se escribió nada.');
  process.exit(3);
}
let source = readFileSync(standardPreset, 'utf8');
for (const id of ['tool-subagent-codex', 'tool-subagent-claude-code']) {
  const pattern = new RegExp(`(    - id: ${id}\\r?\\n      name: '@deepseek-ai/dsh-tool-subagent'\\r?\\n)      disabled: true\\r?\\n`);
  if (!pattern.test(source)) throw new Error(`Installed standard preset no longer contains ${id}; inspect the new format before rebuilding.`);
  source = source.replace(pattern, '$1');
}
// Lower DSH-side recursion only; native backends enforce their own limits.
const continuationMode = '        backgroundMode: continuable';
if (!source.includes(continuationMode)) throw new Error('Installed standard preset no longer contains a continuable backgroundMode row.');
source = source.replace(continuationMode, '        backgroundMode: continuable\n        maxDepth: 3');
// The persona suffix (workspace rule + CLDESH orchestration guide) lives in its own file.
const suffix = readFileSync(path.join(profileRoot, '.dsh-local', 'dsh-api-agents', 'persona-suffix.md'), 'utf8').replace(/\r\n/g, '\n').trimEnd();
const suffixPattern = /    suffix: Your working directory is \{\{cwd\}\}\.\r?\n/;
if (!suffixPattern.test(source)) throw new Error('Installed standard persona suffix changed.');
source = source.replace(suffixPattern, () => '    suffix: |-\n' + suffix.split('\n').map((line) => (line ? '      ' + line : '')).join('\n') + '\n');
const skillRow = "- id: skill-filesystem\n  name: '@deepseek-ai/dsh-skill-filesystem'";
source = source.replace(/\r\n/g, '\n');
const standardCompaction = "    - id: compaction-basic\n      name: '@deepseek-ai/dsh-compaction-basic'\n";
if (!source.includes(standardCompaction)) throw new Error('Installed standard compaction row changed; inspect it before rebuilding.');
source = source.replace(standardCompaction, [
  '    - id: compaction-basic',
  '      name: dsh-extra-tools/compaction',
  '      # El host sigue usando el modelo de la sesión para resumir. Con ventanas de ~1M',
  '      # tokens (Muse Spark/Ember), 8192 se trunca en regiones grandes y 2048 ya lo',
  '      # hacía antes; 32768 da margen sin pagar de más en cada compactación. El umbral',
  '      # 0.65 (antes 0.8) compacta con margen frente a la subestimación del medidor:',
  '      # con salida reservada de 65536 (Meta), 0.8 dejaba el fallo a ~9% de error.',
  '      config:',
  '        maxTokens: 32768',
  '        thresholdRatio: 0.65',
  '',
].join('\n'));
const presentRow = "- id: present\n  name: '@deepseek-ai/dsh-tool-present'\n";
if (!source.includes(presentRow)) throw new Error('Installed standard present row changed.');
source = source.replace(presentRow, [
  '- id: present',
  "  name: '@deepseek-ai/dsh-tool-present'",
  '  # El host trae 8: un informe por área de nueve áreas ya no entraba en una sola entrega.',
  '  config:',
  '    maxFiles: 20',
  '',
].join('\n'));
const goalRow = "- id: command-goal\n  name: '@deepseek-ai/dsh-command-goal'";
if (!source.includes(goalRow)) throw new Error('Installed standard goal command row changed.');
source = source.replace(goalRow, '- id: command-goal\n  name: dsh-cldesh-ui/goal');
if (!source.includes(skillRow)) throw new Error('Installed standard skill row changed.');
source = source.replace(skillRow, yaml.dump([{
  id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem',
  config: { customSkillDirs: [path.join(profileRoot, '.dsh-local', 'skills')] },
}], { lineWidth: -1 }).trimEnd());

// 0.3.x: el envoltorio local reemplaza al control nativo de subagentes (`list-agents` ya no es un
// subpath) y la selección de modelo usa `modelSelection` + `modelDiscovery`.
const subagentControl = /    - id: tool-subagent-control\n      name: '@deepseek-ai\/dsh-tool-subagent-control'\n/;
if (!subagentControl.test(source)) throw new Error('The installed standard preset changed: tool-subagent-control row not found.');
source = source.replace(subagentControl, '    - id: tool-subagent-control\n      name: dsh-subagent-routing/subagent-control\n');
const listAgentsRow = /    - id: tool-subagent-list-agents\n      name: '@deepseek-ai\/dsh-tool-subagent-control\/list-agents'\n\n/;
if (!listAgentsRow.test(source)) throw new Error('The installed standard preset changed: tool-subagent-list-agents row not found.');
source = source.replace(listAgentsRow, '');
if (!source.includes('        modelSelectionSettings: true')) throw new Error('The installed standard preset changed: modelSelectionSettings row not found.');
source = source.replaceAll('        modelSelectionSettings: true', '        modelSelection: true\n        modelDiscovery: true');

// Shell persistente: el preset estándar trae tool-pwsh de un solo disparo con gate de plataforma y el
// grupo persistent-shell vivía SOLO en el preset vivo, así que cada reconstrucción perdía la PTY. Se
// reemplaza ese gate por "disabled: true" (como está en el preset vivo) y el grupo se agrega como
// TEXTO: yaml.dump no serializa tags !!js y los dejaría como strings.
const singlePwsh = /- id: tool-pwsh\n {2}name: '@deepseek-ai\/dsh-tool-pwsh'\n {2}disabled: !!js process\.platform !== 'win32'\n/u;
if (!singlePwsh.test(source)) throw new Error('The installed standard preset changed: tool-pwsh is no longer an enabled row with a platform gate. Inspect it before rebuilding.');
source = source.replace(singlePwsh, "- id: tool-pwsh\n  name: '@deepseek-ai/dsh-tool-pwsh'\n  disabled: true\n");
const persistentShell = [
  '',
  '# Shell persistente: reemplaza a tool-pwsh (un solo disparo). El gate !!js va literal porque',
  '# yaml.dump no serializa tags.',
  '- id: persistent-shell',
  '  name: cordis:group',
  '  group: true',
  '  isolate:',
  '    terminals: true',
  '  config:',
  '    - id: pty',
  "      name: '@deepseek-ai/dsh-terminal'",
  '',
  '    - id: terminal-pwsh',
  "      name: '@deepseek-ai/dsh-terminal-bash'",
  "      disabled: !!js process.platform !== 'win32'",
  '      config:',
  '        shellDialect: pwsh',
  '        timeoutMs: 300000',
  '',
  '    - id: persistent-pwsh',
  '      name: dsh-extra-tools/pwsh',
  "      disabled: !!js process.platform !== 'win32'",
  '      config:',
  '        timeoutMs: 300000',
  '        maxTimeoutMs: 600000',
  '',
].join('\n');

const gemini = yaml.load(readFileSync(path.join(profileRoot, '.dsh-local', 'dsh-api-agents', 'preset.fragment.yml'), 'utf8'));
if (!Array.isArray(gemini)) throw new Error('preset.fragment.yml must contain a YAML sequence.');
function validateEntries(entries, label) {
  if (!Array.isArray(entries)) throw new Error(`${label} must contain a YAML sequence.`);
  const ids = new Set();
  for (const entry of entries) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry) || typeof entry.id !== 'string' || !entry.id || typeof entry.name !== 'string' || !entry.name) throw new Error(`${label}: every entry requires non-empty id and name.`);
    if (ids.has(entry.id)) throw new Error(`${label}: duplicate id ${entry.id}.`);
    ids.add(entry.id);
    if (entry.group === true) validateEntries(entry.config, `${label}/${entry.id}`);
  }
}
validateEntries(gemini, 'preset.fragment.yml');
// Replacements belong at the original row, never appended as duplicate ids.
const overrideIds = new Set(['tool-fs', 'tool-fs-search', 'tool-web']);
function replaceEntry(text, id, replacement) {
  const start = new RegExp(`^([ ]*)- id: ${id}\\n`, 'm').exec(text);
  if (!start) throw new Error(`Installed standard preset no longer contains ${id}.`);
  const tail = text.slice(start.index + start[0].length);
  const next = new RegExp(`^ {0,${start[1].length}}- id: `, 'm').exec(tail);
  const end = next ? start.index + start[0].length + next.index : text.length;
  const rendered = yaml.dump([replacement], { lineWidth: -1 }).split('\n').map(line => line ? start[1] + line : '').join('\n');
  return text.slice(0, start.index) + rendered + '\n' + text.slice(end);
}
for (const id of overrideIds) {
  const override = gemini.find(row => row.id === id);
  if (!override) throw new Error(`preset.fragment.yml is missing required override ${id}.`);
  source = replaceEntry(source, id, override);
}
const planRow = "    - id: plan-mode\n      name: '@deepseek-ai/dsh-plan-mode'";
if (!source.includes(planRow)) throw new Error('Installed standard plan-mode row changed.');
source = source.replace(planRow, "    - id: extra-tools\n      name: dsh-extra-tools\n\n" + planRow);
const subagentRow = "    - id: tool-subagent\n      name: '@deepseek-ai/dsh-tool-subagent'";
if (!source.includes(subagentRow)) throw new Error('Installed standard subagent row changed.');
source = source.replace(subagentRow, "    - id: tool-subagent-wait-agent\n      name: dsh-subagent-routing/wait-agent\n\n" + subagentRow);
const aliasOverrides = [
  { id: 'tool-subagent-fork', name: 'dsh-extra-tools/subagent', config: { summary: 'Delegate to a child that inherits this conversation\'s completed turns (same model, so the shared prefix is reused): reviews, follow-up analysis or a continuation that builds on what you already read.', promptDescription: 'The task for the child. It already sees this conversation\'s completed turns, so state only what is new and what to return.', provider: 'fork', toolName: 'subagent_fork', backgroundMode: 'continuable' } },
  { id: 'tool-subagent-codex', name: 'dsh-extra-tools/subagent', config: { summary: 'Delegate to Codex (official CLI, model gpt-6-astra, ChatGPT subscription).', provider: 'codex', toolName: 'subagent_codex', backgroundMode: 'one-shot', maxDepth: 'provider-managed' } },
  { id: 'tool-subagent-claude-code', name: 'dsh-extra-tools/subagent', config: { summary: 'Delegate to Claude Code with Claude Sonnet 5.5 (official CLI, Claude subscription; same pinned model as subagent_claude_sonnet, which is a different route to it).', provider: 'claude-code', toolName: 'subagent_claude_code', backgroundMode: 'one-shot', maxDepth: 'provider-managed' } },
];
for (const row of aliasOverrides) source = replaceEntry(source, row.id, row);
// Resto del catálogo gratuito de OpenCode: una fila por modelo fijado. El `slug` va en el id y en el
// proveedor, y el `toolName` se deriva de él (`acp_` + guiones bajos); el `model` es el id real del CLI.
const freeOpencodeModels = [
  ['beam', 'beam-free'],
  ['crouton-alpha', 'crouton-alpha-free'],
  ['deepseek-v4-1-flash', 'deepseek-v4.1-flash-free'],
  ['flint-40b', 'flint-40b-free'],
  ['glm-5-3-flash', 'glm-5.3-flash-free'],
  ['iceman', 'iceman-free'],
  ['inkling-2-small', 'inkling-2-small-free'],
  ['longcat-2-5', 'longcat-2.5-free'],
  ['mimo-v2-6-flash', 'mimo-v2.6-flash-free'],
  ['nemotron-3-5-lightning', 'nemotron-3.5-lightning-free'],
  ['nemotron-3-5-super-vl', 'nemotron-3.5-super-vl-free'],
];
const freeOpencodeRows = freeOpencodeModels.map(([slug, model]) => ({
  id: `tool-subagent-opencode-free-${slug}`, name: 'dsh-extra-tools/subagent',
  config: { summary: `Delegate to OpenCode pinned to the free model \`opencode/${model}\` through the ACP relay.`, provider: `opencode-free-${slug}`, toolName: `acp_opencode_free_${slug.replace(/-/gu, '_')}`, backgroundMode: 'one-shot', maxDepth: 'provider-managed' },
}));
const extraRows = [...gemini.filter(row => !overrideIds.has(row.id)), {
  id: 'tool-subagent-routing', name: 'dsh-subagent-routing/tools',
}, {
  id: 'tool-subagent-cline', name: 'dsh-extra-tools/subagent',
  config: { summary: 'Delegate to Cline over ACP (official CLI with its own configured model).', provider: 'cline', toolName: 'acp_cline', backgroundMode: 'one-shot', maxDepth: 'provider-managed' },
}, {
  id: 'tool-subagent-opencode', name: 'dsh-extra-tools/subagent',
  config: { summary: 'Delegate to OpenCode over ACP (official CLI with its own login and model, including its free-tier models).', provider: 'opencode', toolName: 'acp_opencode', backgroundMode: 'one-shot', maxDepth: 'provider-managed' },
}, {
  id: 'tool-subagent-kiro', name: 'dsh-extra-tools/subagent',
  config: { summary: 'Delegate to Kiro over ACP (official CLI with its own login — `kiro-cli login` or KIRO_API_KEY on paid plans — and its plan\'s models; no public HTTP model API exists).', provider: 'kiro', toolName: 'acp_kiro', backgroundMode: 'one-shot', maxDepth: 'provider-managed' },
}, {
  id: 'tool-subagent-devin', name: 'dsh-extra-tools/subagent',
  config: { summary: 'Delegate to Devin over ACP (`devin acp`; official CLI with its own login — `devin auth login` or WINDSURF_API_KEY — and its configured model).', provider: 'devin', toolName: 'acp_devin', backgroundMode: 'one-shot', maxDepth: 'provider-managed' },
}, {
  id: 'tool-subagent-opencode-free', name: 'dsh-extra-tools/subagent',
  config: { summary: 'Delegate to OpenCode pinned to a free model (`opencode/big-pickle`) through the ACP relay.', provider: 'opencode-free', toolName: 'acp_opencode_free', backgroundMode: 'one-shot', maxDepth: 'provider-managed' },
}, {
  id: 'tool-subagent-cline-free', name: 'dsh-extra-tools/subagent',
  config: { summary: 'Delegate to Cline with the free promotion `nvidia/nemotron-3.5-lightning:free` requested through CLINE_MODEL (the profile does not verify which model the CLI ends up using: check it in Cline if the promotion rotates).', provider: 'cline-free', toolName: 'acp_cline_free', backgroundMode: 'one-shot', maxDepth: 'provider-managed' },
}, ...freeOpencodeRows];
source += persistentShell;
source += '\n# Additional model-facing tools for this preset only.\n' + yaml.dump(extraRows, { lineWidth: -1 });
const presetMetadata = yaml.dump({
  name: 'Multiagente',
  description: 'Agente completo con archivos, PowerShell, búsqueda, Skills, MCP, trabajos y subagentes. Delegación nativa a Claude Code (nativo/Opus/Sonnet/Haiku) y Codex (Astra/Sol/Luna), agentes API (Gemini y Claude vía Zenmux) y cualquier ruta permitida con `subagent`.',
  order: 0,
}, { lineWidth: -1 });

const patchFile = path.join(profileRoot, 'cordis.patch.yml');
let patch = readFileSync(patchFile, 'utf8');
// This old global tool is moved into the scoped preset above.
patch = patch.replace(/# Give DSH Web a separate tool for delegating work to Cline over ACP\.[\s\S]*?(?=# Browser panel)/, '');
const marker = '# BEGIN managed multi-agent configuration';
const markerEnd = '# END managed multi-agent configuration';
function managedBlockBounds(text) {
  const starts = [...text.matchAll(/^# BEGIN managed multi-agent configuration[ \t]*\r?$/gm)];
  const ends = [...text.matchAll(/^# END managed multi-agent configuration[ \t]*\r?$/gm)];
  if (starts.length !== ends.length || starts.length > 1) throw new Error('cordis.patch.yml must contain zero or one complete managed multi-agent marker pair.');
  if (!starts.length) return null;
  const start = starts[0].index;
  const end = ends[0].index;
  if (end <= start) throw new Error('cordis.patch.yml managed multi-agent markers are out of order.');
  return { start, end, endAfter: end + ends[0][0].length };
}
const existingManaged = managedBlockBounds(patch);
const rows = [{ id: 'llm-pi-ai', disabled: true }, { insert: [{
  id: 'llm-pi-ai-local',
  // El adaptador del host envuelto (ids de llamada únicos); importa la pi-ai parcheada del perfil.
  name: pathToFileURL(path.join(profileRoot, '.dsh-local', 'dsh-api-agents', 'lib', 'pi-adapter-ids.mjs')).href,
  config: { providers: { google: {
    displayName: 'Google Gemini (configuración manual)', apiKeyEnv: 'GEMINI_API_KEY',
    // Omit api: the installed Google catalog owns its native protocol and
    // preserves thought signatures across tool calls. No compatibility proxy.
    models: [{ id: 'gemini-4-argon', name: 'Gemini 4 Argon', contextWindow: 1048576,
      maxTokens: 65536, input: ['text', 'image'], reasoningEfforts: { low: 'low', medium: 'medium', high: 'high' } },
    // Nivel gratuito de AI Studio (Google puede usar los datos para entrenar). Argon no tiene nivel gratuito.
    { id: 'gemini-3.8-flash', name: 'Gemini 3.8 Flash', contextWindow: 1048576,
      maxTokens: 65536, input: ['text', 'image'], reasoningEfforts: { low: 'low', medium: 'medium', high: 'high' } },
    { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', contextWindow: 1048576,
      maxTokens: 65536, input: ['text', 'image'], reasoningEfforts: { low: 'low', medium: 'medium', high: 'high' } }],
  } } },
}] }, {
  id: 'agent-presets', config: { default: 'multi-agent', roots: [{ path: path.dirname(presetRoot), trust: 'user' }] },
}];
const managedOutput = marker + '\n' + yaml.dump(rows, { lineWidth: -1 }) + markerEnd;
const patchOutput = existingManaged
  ? patch.slice(0, existingManaged.start) + managedOutput + patch.slice(existingManaged.endAfter)
  : patch.trimEnd() + '\n\n' + managedOutput + '\n';
managedBlockBounds(patchOutput);
// Parse without evaluating Cordis expressions. All validation finishes before
// any mkdir/write; later filesystem failures are not multi-file atomic.
const inertJs = new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: value => ({ expression: value }) });
const cordisSchema = yaml.DEFAULT_SCHEMA.extend([inertJs]);
const parsedPreset = yaml.load(source, { schema: cordisSchema });
validateEntries(parsedPreset, 'generated preset');
const findGroup = (id, service) => {
  const group = parsedPreset.find(row => row.id === id);
  if (group?.group !== true || group.isolate?.[service] !== true) throw new Error(`Generated preset requires ${id} realm ${service}.`);
  return group.config;
};
if (!findGroup('planning', 'planMode').some(row => row.id === 'extra-tools' && row.name === 'dsh-extra-tools')) throw new Error('Generated preset lost scoped extra-tools.');
if (!findGroup('delegation', 'workflowEngine').some(row => row.id === 'tool-subagent-wait-agent' && row.name === 'dsh-subagent-routing/wait-agent')) throw new Error('Generated preset lost scoped wait-agent.');
if (!checkOnly) {
  let parsedPatch;
  try { parsedPatch = yaml.load(patchOutput, { schema: cordisSchema }); }
  catch { throw new Error('Generated host patch must contain a YAML sequence without syntax errors.'); }
  if (!Array.isArray(parsedPatch)) throw new Error('Generated host patch must contain a YAML sequence.');
}
if (typeof yaml.load(presetMetadata)?.name !== 'string') throw new Error('Generated preset metadata is invalid.');
const outputs = [
  { path: path.join(presetRoot, 'agent.cordis.yml'), content: source },
  { path: path.join(presetRoot, 'preset.yml'), content: presetMetadata },
  { path: patchFile, content: patchOutput },
];
if (outputs.some(({ content }) => typeof content !== 'string' || content.length === 0) || new Set(outputs.map(({ path: outputPath }) => outputPath)).size !== outputs.length) {
  throw new Error('Generated output set is incomplete or contains duplicate destinations.');
}
if (checkOnly) {
  const drift = [];
  for (const output of outputs) {
    let actual;
    try { actual = readFileSync(output.path, 'utf8'); }
    catch (error) { if (error.code === 'ENOENT') { drift.push({ ...output, actual: undefined }); continue; } throw error; }
    if (actual !== output.content) drift.push({ ...output, actual });
  }
  if (drift.length) {
    const lineCount = (text) => text.length === 0 ? 0 : text.split(/\r\n|\r|\n/).length - (/(?:\r\n|\r|\n)$/.test(text) ? 1 : 0);
    const normalizeEol = (text) => text.replace(/\r\n?/g, '\n');
    const details = drift.map(({ path: file, content: expected, actual }) => {
      if (actual === undefined) return `- ${file}: missing on disk (expected ${Buffer.byteLength(expected, 'utf8')} bytes, ${lineCount(expected)} lines)`;
      const onlyEol = normalizeEol(actual) === normalizeEol(expected);
      const actualLines = normalizeEol(actual).split('\n');
      const expectedLines = normalizeEol(expected).split('\n');
      if (actualLines.at(-1) === '') actualLines.pop();
      if (expectedLines.at(-1) === '') expectedLines.pop();
      const changed = [];
      for (let index = 0; index < Math.max(actualLines.length, expectedLines.length); index++) {
        if (actualLines[index] !== expectedLines[index]) changed.push(index + 1);
      }
      const positions = changed.length ? `; differing line positions: ${changed.slice(0, 8).join(', ')}${changed.length > 8 ? ', …' : ''} (${changed.length} total)` : '';
      return `- ${file}: ${Buffer.byteLength(actual, 'utf8')} bytes/${lineCount(actual)} lines on disk; ${Buffer.byteLength(expected, 'utf8')} bytes/${lineCount(expected)} lines expected; line-endings-only: ${onlyEol ? 'yes' : 'no'}${positions}`;
    });
    console.error(`DRIFT (${drift.length}/${outputs.length}):\n${details.join('\n')}`);
    process.exitCode = 1;
  } else console.log(`PASS: all ${outputs.length} generated outputs match disk.`);
} else {
  mkdirSync(presetRoot, { recursive: true });
  for (const output of outputs) writeFileSync(output.path, output.content);
  console.log('Built multi-agent preset and manual Gemini route. Existing user settings and credentials were not changed.');
}
