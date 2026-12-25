// Preset opt-in del puente en el formato de DSH 0.2.x. No reescribe multi-agent, los ajustes ni el patch del host.
//
//   node scripts/build-bridge-flash-preset.mjs [--check]
//
// Parte de `.dsh-local/agent-presets/multi-agent.patch.yml` (la fila `@deepseek-ai/dsh-agent-preset` que
// genera `scripts/build-preset-0.2.mjs`) y escribe `.dsh-local/agent-presets/bridge-flash-only.patch.yml`.
// En 0.1.x esto producía una carpeta con `agent.cordis.yml` + `preset.yml`; el registro de 0.2.x ya no lee
// carpetas, sólo filas, así que los metadatos (nombre, descripción, orden) viajan en `config`.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const presetsDir = path.join(root, '.dsh-local', 'agent-presets');
export const MULTI_AGENT_PATCH_FILE = path.join(presetsDir, 'multi-agent.patch.yml');
export const BRIDGE_FLASH_PATCH_FILE = path.join(presetsDir, 'bridge-flash-only.patch.yml');

/** Metadatos del preset. */
export const BRIDGE_FLASH_META = Object.freeze({
  name: 'Puente — solo Flash 1017 Max',
  description: 'Preset opt-in del puente. Coordinador y descendientes API limitados a river/DeepSeek-V4.1-Flash-1017 Max. No cambia las rutas globales ni controla shell o MCP externos.',
  order: 1,
});

const KEEP_TOOLS = new Set(['subagent', 'subagent_fork', 'subagent_explore', 'subagent_plan']);
const STRICT_SUFFIX = [
  "You are the CLDESH agent (CLDESH is the app, built on DeepSeek Harness). Your working directory is {{cwd}}. Never commit or push without the human's explicit request. Reply in the human's language, including progress notes and tool labels.",
  'This preset permits only river/deepseek-ai/DeepSeek-V4.1-Flash-1017 with reasoning max for the coordinator and native API descendants. Use subagent (agent_preset explore or plan for read-only work), subagent_fork or authorized_subagent with that exact route and reasoning_effort:max. Report quota, authentication or model errors without switching routes.',
  'Read before editing, preserve unrelated changes, verify with the relevant deterministic checks, and report unverified behavior. Include workspace, allowed files, constraints and the no-commit/no-push rule in every handoff. Retain normal shell and Office workflows. External shell programs and MCP services are outside this model restriction.',
];

/**
 * Lista de plugins del preset estricto, a partir de la lista del preset ordinario (texto YAML ya indentado
 * como en `multi-agent.patch.yml`: filas de primer nivel a 10 espacios).
 * @param {string} pluginsText líneas bajo `plugins:` del preset ordinario.
 */
function strictPlugins(pluginsText) {
  let result = pluginsText.replace(/\r\n/g, '\n');
  const selection = result.match(/^( *)modelSelection: true$/m);
  if (!selection) throw new Error('No se encontró el selector de subagentes del preset fuente.');
  result = result.replace(selection[0], `${selection[1]}modelSelection: false`);
  result = result.replace(/^( *)modelDiscovery: true$/m, '$1modelDiscovery: false');
  // Los alias fijos de subagente (API, Codex, Claude Code, ...) quedan deshabilitados; la política también
  // niega las llamadas directas aunque la herramienta esté diferida.
  result = result.split(/(?=^\s*- id:)/m).map((row) => {
    const tool = row.match(/^\s+toolName: (\S+)/m)?.[1];
    if ((!tool?.startsWith('subagent_') && !tool?.startsWith('acp_')) || KEEP_TOOLS.has(tool)) return row;
    if (/^\s+disabled:\s*true$/m.test(row)) return row;
    return row.replace(/^(\s+)name: [^\n]+\n/m, (line, indent) => `${line}${indent}disabled: true\n`);
  }).join('');
  // Persona estricta: reemplaza el bloque `suffix: |-` completo (hasta la siguiente clave de su nivel).
  const lines = result.split('\n');
  const start = lines.findIndex((line) => /^ *suffix: \|-$/.test(line));
  if (start < 0) throw new Error('No se encontró el bloque persona completo.');
  const keyIndent = lines[start].length - lines[start].trimStart().length;
  let end = start + 1;
  while (end < lines.length && (lines[end] === '' || lines[end].length - lines[end].trimStart().length > keyIndent)) end += 1;
  // Se conserva la línea en blanco que separa el bloque de la clave siguiente.
  while (end > start + 1 && lines[end - 1] === '') end -= 1;
  const body = STRICT_SUFFIX.map((line) => ' '.repeat(keyIndent + 2) + line);
  lines.splice(start + 1, end - start - 1, ...body);
  result = lines.join('\n');
  if (!/^ *prefix:/m.test(result)) throw new Error('El bloque persona perdió su prefix.');
  return result;
}

/**
 * Fila `@deepseek-ai/dsh-agent-preset` del preset estricto. Los plugins van dentro de un grupo con los
 * realms `subagents` y `bridgeModelPolicy` y la política se nombra por la exportación del paquete
 * (`dsh-subagent-routing/bridge-model-policy`), sin rutas relativas. Es opt-in: no se pega en `cordis.patch.yml`.
 * @param {string} source contenido de `multi-agent.patch.yml`.
 */
export function bridgeFlashPresetRow(source) {
  const text = source.replace(/\r\n/g, '\n');
  const marker = '        plugins:\n';
  const at = text.indexOf(marker);
  if (at < 0) throw new Error('multi-agent.patch.yml no tiene la lista `plugins` esperada.');
  const plugins = strictPlugins(text.slice(at + marker.length));
  // Las filas de primer nivel del preset ordinario están a 10 espacios; dentro del grupo van a 14.
  const nested = plugins.split('\n').map((line) => (line ? `    ${line}` : line)).join('\n').replace(/\n*$/, '\n');
  return [
    '# Preset `bridge-flash-only` en el formato de DSH 0.2.x (opt-in; no está en cordis.patch.yml).',
    '# Generado por `scripts/build-bridge-flash-preset.mjs` desde `multi-agent.patch.yml`; no editar a mano.',
    '# Para activarlo, agregar este bloque al patch del perfil y reiniciar DSH.',
    '- insert:',
    '    - id: preset-bridge-flash-only',
    "      name: '@deepseek-ai/dsh-agent-preset'",
    '      config:',
    '        id: bridge-flash-only',
    `        name: ${JSON.stringify(BRIDGE_FLASH_META.name)}`,
    `        description: ${JSON.stringify(BRIDGE_FLASH_META.description)}`,
    `        order: ${BRIDGE_FLASH_META.order}`,
    '        plugins:',
    '          - id: bridge-flash-composition',
    '            name: cordis:group',
    '            group: true',
    '            isolate:',
    '              subagents: true',
    '              bridgeModelPolicy: true',
    '            config:',
    '              - id: bridge-flash-policy',
    '                name: dsh-subagent-routing/bridge-model-policy',
    '',
  ].join('\n') + nested;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (args.some((arg) => arg !== '--check') || args.length > 1) throw new Error('Usage: node scripts/build-bridge-flash-preset.mjs [--check]');
  const content = bridgeFlashPresetRow(readFileSync(MULTI_AGENT_PATCH_FILE, 'utf8'));
  if (args.length) {
    if (readFileSync(BRIDGE_FLASH_PATCH_FILE, 'utf8') !== content) throw new Error(`DRIFT: ${BRIDGE_FLASH_PATCH_FILE}`);
  } else {
    mkdirSync(presetsDir, { recursive: true });
    writeFileSync(BRIDGE_FLASH_PATCH_FILE, content);
  }
  console.log(args.length ? 'bridge-flash-only: sin diferencias' : 'bridge-flash-only: generado (sin activación)');
}
