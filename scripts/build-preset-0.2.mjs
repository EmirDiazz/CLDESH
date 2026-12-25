// Convierte un preset de agente del formato 0.1.x (`agent.cordis.yml`, una lista de filas)
// al formato 0.2.x: una fila `@deepseek-ai/dsh-agent-preset` con `config.plugins`.
//
//   node scripts/build-preset-0.2.mjs --profile-dir <ruta> [--name multi-agent] [--order 2] [--check]
//
// Escribe `<perfil>/.dsh-local/agent-presets/<name>.patch.yml` y el bloque del preset en `cordis.patch.yml`.
// Con `--check` no escribe nada: compara lo que generaría con lo que hay en disco y sale con 1 si difiere.
import fs from 'node:fs';
import path from 'node:path';

const arg = (flag, fallback) => {
  const eq = process.argv.find((a) => a.startsWith(`${flag}=`));
  if (eq) return eq.slice(flag.length + 1);
  const i = process.argv.indexOf(flag);
  return i === -1 ? fallback : process.argv[i + 1];
};
const profileDir = path.resolve(arg('--profile-dir', '.'));
const presetName = arg('--name', 'multi-agent');
const order = arg('--order', '2');
// Nombre y descripción que muestra Ajustes → Presets de agente (sin ellos se veía el id y «Sin descripción»).
// Office (dsh-office) y Google Drive (dsh-drive) no son filas del preset: son bundles del plano host que
// registran sus herramientas en cada chat al crearse. La descripción solo los nombra.
const PRESET_TEXTS = {
  'multi-agent': {
    name: 'Multiagente',
    description: 'Coordinador con subagentes (Claude Code, Codex y modelos por API), shell persistente y herramientas de archivos, web, Office y Google Drive.',
  },
};
const displayName = arg('--display-name', PRESET_TEXTS[presetName]?.name ?? '');
const presetDescription = arg('--description', PRESET_TEXTS[presetName]?.description ?? '');
const yamlText = (value) => `'${String(value).replace(/'/gu, "''")}'`;

const source = path.join(profileDir, '.dsh-local', 'agent-presets', presetName, 'agent.cordis.yml');
if (!fs.existsSync(source)) {
  console.error(`no encuentro el preset de origen: ${source}`);
  process.exit(2);
}

const lines = fs.readFileSync(source, 'utf8').split(/\r?\n/);
// El preset arranca en la primera fila de la lista (`- id:` o `- insert:`).
const start = lines.findIndex((line) => /^-\s/.test(line));
if (start === -1) {
  console.error('el preset de origen no tiene filas de nivel superior');
  process.exit(2);
}
const rows = lines.slice(start).filter((line, index, all) => !(line === '' && index === all.length - 1));

// En 0.2.x un subagente con `persona` propia ya no se declara dentro del preset: el host
// aborta con «persona is no longer supported». Con `--drop-persona` se dejan fuera esas filas.
const dropPersona = !process.argv.includes('--keep-persona');
// Subagentes tipados: cada uno es un preset propio (`explore`, `plan`) en cordis.patch.yml. Una fila con
// persona cuya herramienta es `subagent_<id>` de esa lista no se descarta: se convierte en `agentPreset: <id>`.
const typedPresets = arg('--subagent-presets', presetName === 'multi-agent' ? 'explore,plan' : '')
  .split(',').map((s) => s.trim()).filter(Boolean);
let dropped = 0;
let converted = 0;
const filtered = [];

/** Fila 0.1.x con `persona` + `toolFilter` → fila 0.2.x que delega en el preset tipado, o `undefined`. */
function toTypedSubagent(buffer) {
  const toolLine = buffer.find((line) => /^\s+toolName: subagent_[a-z0-9-]+$/u.test(line));
  const id = toolLine?.match(/subagent_([a-z0-9-]+)$/u)?.[1];
  if (!id || !typedPresets.includes(id)) return undefined;
  const out = [];
  let skipIndent = -1;
  for (const line of buffer) {
    const indent = line.match(/^\s*/u)[0].length;
    if (skipIndent !== -1 && line !== '' && indent > skipIndent) continue;
    skipIndent = -1;
    if (/^\s+persona:/u.test(line)) continue;
    if (/^\s+toolFilter:\s*$/u.test(line)) { skipIndent = indent; continue; }
    out.push(line);
    // Las herramientas permitidas las fija ahora el preset (`write`/`edit` apagados), no un filtro.
    if (line === toolLine) out.push(`${line.match(/^\s*/u)[0]}agentPreset: ${id}`);
  }
  return out;
}

if (dropPersona) {
  let buffer = [];
  const flush = () => {
    const hasPersona = buffer.some((line) => /^\s+persona:/.test(line));
    const typed = hasPersona ? toTypedSubagent(buffer) : undefined;
    if (typed) { converted++; filtered.push(...typed); }
    else if (hasPersona) dropped++;
    else filtered.push(...buffer);
    buffer = [];
  };
  for (const line of rows) {
    if (/^-\s/.test(line) && buffer.length) flush();
    buffer.push(line);
  }
  if (buffer.length) flush();
} else {
  filtered.push(...rows);
}
// Diferencias propias de 0.2.x que la fuente 0.1.x no expresa. Van acá y no a mano en el generado,
// para que regenerar no las borre.
const adjusted = adjustFor02(filtered);
const indented = adjusted.map((line) => (line ? `          ${line}` : line));

function adjustFor02(input) {
  let out = [...input];
  // 1. La persona sale siempre de persona-suffix.md (la regla del perfil: deben coincidir exactamente).
  const suffixFile = path.join(profileDir, '.dsh-local', 'dsh-api-agents', 'persona-suffix.md');
  const personaAt = out.findIndex((line) => /^- id: persona$/.test(line));
  if (personaAt !== -1 && fs.existsSync(suffixFile)) {
    const suffixAt = out.findIndex((line, i) => i > personaAt && /^ {4}suffix: \|-$/.test(line));
    if (suffixAt !== -1) {
      let stop = suffixAt + 1;
      while (stop < out.length && (out[stop] === '' || /^ {6}/.test(out[stop]))) stop++;
      // Las líneas en blanco al final del bloque separan filas: se conservan.
      while (stop > suffixAt + 1 && out[stop - 1] === '') stop--;
      const text = fs.readFileSync(suffixFile, 'utf8').replace(/^﻿/u, '').replace(/\r\n/gu, '\n').trimEnd();
      out.splice(suffixAt + 1, stop - suffixAt - 1, ...text.split('\n').map((line) => (line ? `      ${line}` : '')));
    }
  }
  // 2. Las herramientas de recordatorios pasaron de un servicio global a una fila del preset.
  if (!out.some((line) => /^\s*- id: tool-schedule$/.test(line))) {
    const jobsAt = out.findIndex((line) => /^- id: tool-jobs$/.test(line));
    if (jobsAt !== -1 && /dsh-tool-jobs/.test(out[jobsAt + 1] ?? '')) {
      out.splice(jobsAt + 2, 0, '', "- id: tool-schedule", "  name: '@deepseek-ai/dsh-tool-schedule'");
    }
  }
  // 2b. 0.1.x despertaba al padre como mucho 3 veces seguidas por avisos de jobs; en 0.2.x el tope es
  // opt-in y sin él cada aviso abre otro turno (y gasta tokens) sin límite.
  const jobsRow = out.findIndex((line) => /^- id: tool-jobs$/.test(line));
  if (jobsRow !== -1 && /dsh-tool-jobs/.test(out[jobsRow + 1] ?? '') && !/^ {2}config:/.test(out[jobsRow + 2] ?? '')) {
    out.splice(jobsRow + 2, 0, '  config:', '    maxConsecutiveWakes: 3');
  }
  // 3. `dsh-workflow-worker-thread` no existe en 0.2.x: el motor de workflows es `dsh-workflow-ptc`.
  out = out.map((line) => line
    .replace(/^(\s*- id: )workflow-worker-thread$/u, '$1workflow-ptc')
    .replace(/'@deepseek-ai\/dsh-workflow-worker-thread'/u, "'@deepseek-ai/dsh-workflow-ptc'"));
  // 4. Subagentes tipados (presets propios) que `subagent` puede elegir.
  const list = typedPresets;
  if (list.length) {
    const subAt = out.findIndex((line) => /^\s*- id: tool-subagent$/.test(line));
    const toolNameAt = subAt === -1 ? -1 : out.findIndex((line, i) => i > subAt && /^\s+toolName: subagent$/.test(line));
    if (toolNameAt !== -1 && !/allowedAgentPresets/.test(out[toolNameAt + 1] ?? '')) {
      const indent = out[toolNameAt].match(/^\s*/u)[0];
      out.splice(toolNameAt + 1, 0, `${indent}allowedAgentPresets: [${list.join(', ')}]`);
    }
  }
  // 5. 0.3.x: el control nativo de subagentes ya registra wait_agent (el envoltorio local lo descarta),
  // `list-agents` desapareció y la selección de modelo usa `modelSelection` + `modelDiscovery`.
  const normalized = [];
  for (let i = 0; i < out.length; i++) {
    const line = out[i];
    if (/^\s*- id: tool-subagent-list-agents$/.test(line)) {
      let j = i + 1;
      while (j < out.length && !/^\s*- id: /.test(out[j]) && (out[j] === '' || /^\s+/.test(out[j]))) j++;
      i = j - 1;
      continue;
    }
    if (/^(\s*)modelSelectionSettings: true$/.test(line)) {
      const indent = line.match(/^\s*/)[0];
      normalized.push(`${indent}modelSelection: true`, `${indent}modelDiscovery: true`);
      continue;
    }
    normalized.push(line);
    if (/^\s*- id: tool-subagent-control$/.test(line) && out[i + 1] !== undefined) {
      normalized.push(out[i + 1]
        .replace("'@deepseek-ai/dsh-tool-subagent-control'", "'dsh-subagent-routing/subagent-control'")
        .replace(/^(\s*name: )@deepseek-ai\/dsh-tool-subagent-control$/u, "$1'dsh-subagent-routing/subagent-control'"));
      i++;
    }
  }
  return normalized;
}

const header = [
  `# Preset \`${presetName}\` en el formato de DSH 0.2.x: una fila \`@deepseek-ai/dsh-agent-preset\``,
  '# con la lista de plugins. Generado desde `.dsh-local/agent-presets/<nombre>/agent.cordis.yml`',
  '# por `scripts/build-preset-0.2.mjs`; no editar a mano.',
  '- insert:',
  `    - id: preset-${presetName}`,
  "      name: '@deepseek-ai/dsh-agent-preset'",
  '      config:',
  `        id: ${presetName}`,
  ...(displayName ? [`        name: ${yamlText(displayName)}`] : []),
  ...(presetDescription ? [`        description: ${yamlText(presetDescription)}`] : []),
  `        order: ${order}`,
  '        plugins:',
];

const out = path.join(profileDir, '.dsh-local', 'agent-presets', `${presetName}.patch.yml`);
const body = [...header, ...indented].join('\n') + '\n';

// El perfil monta el preset pegando el bloque en su patch, entre marcadores, para poder
// regenerarlo sin duplicarlo.
const patchFile = path.join(profileDir, 'cordis.patch.yml');
const begin = `# BEGIN preset-${presetName}`;
const end = `# END preset-${presetName}`;
const current = fs.existsSync(patchFile) ? fs.readFileSync(patchFile, 'utf8') : '';
const block = `${begin}\n${body.trimEnd()}\n${end}`;
// Un bloque duplicado dejaría dos filas `preset-*` en la composición y el reemplazo de abajo sólo
// tocaría el primero. Se rechaza antes de comparar o escribir, en ambos modos.
const markerLines = current.split(/\r?\n/u).map((line) => line.trim());
const beginCount = markerLines.filter((line) => line === begin).length;
const endCount = markerLines.filter((line) => line === end).length;
const firstBegin = markerLines.indexOf(begin);
const firstEnd = markerLines.indexOf(end);
if (beginCount !== endCount || beginCount > 1 || (beginCount === 1 && firstEnd < firstBegin)) {
  console.error(`marcadores del preset duplicados o desordenados en ${patchFile}: ${beginCount} inicio(s), ${endCount} fin(es); no se escribió nada`);
  process.exit(1);
}
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
const beginEscaped = escapeRegExp(begin);
const endEscaped = escapeRegExp(end);
const existing = new RegExp(`${beginEscaped}[\\s\\S]*?${endEscaped}`, 'u');
const next = existing.test(current)
  ? current.replace(existing, () => block)
  : `${current.trimEnd()}\n\n${block}\n`;

if (process.argv.includes('--check')) {
  const drift = [];
  const normalizeEol = (text) => text.replace(/\r\n/gu, '\n');
  if (!fs.existsSync(out) || normalizeEol(fs.readFileSync(out, 'utf8')) !== normalizeEol(body)) drift.push(out);
  if (current !== next) {
    // Otras herramientas reescriben cordis.patch.yml con su propio formato (líneas plegadas, otra sangría,
    // `[ a, b ]`): si el bloque dice lo mismo una vez leído, no es una diferencia.
    const { yaml } = await import('./dsh-runtime.mjs');
    // Los gates `!!js '<expresión>'` se comparan como texto: acá no se evalúa nada.
    const schema = yaml.DEFAULT_SCHEMA.extend([new yaml.Type('tag:yaml.org,2002:js', { kind: 'scalar', construct: (source) => ({ js: source }) })]);
    const load = (text) => yaml.load(text, { schema });
    const found = current.replace(/\r\n/gu, '\n').match(new RegExp(`${beginEscaped}\\n([\\s\\S]*?)${endEscaped}`, 'u'));
    let same = false;
    try { same = Boolean(found) && JSON.stringify(load(found[1])) === JSON.stringify(load(body)); } catch (error) { console.log(`no pude leer el bloque como YAML: ${error.message.split('\n')[0]}`); }
    if (same) console.log(`${patchFile}: el bloque dice lo mismo que el generado, con otro formato`);
    else drift.push(patchFile);
  }
  if (drift.length) {
    for (const file of drift) console.log(`DRIFT: ${file} no coincide con lo que se generaría`);
    process.exit(1);
  }
  console.log(`preset ${presetName} al día (${out} y su bloque en ${patchFile}); no se escribió nada`);
  process.exit(0);
}

fs.writeFileSync(out, body, 'utf8');
fs.writeFileSync(patchFile, next, 'utf8');

console.log(`preset escrito: ${out}`);
console.log(`bloque ${existing.test(current) ? 'reemplazado' : 'agregado'} en ${patchFile}`);
console.log(`filas: ${rows.filter((line) => /^\s*-\s+id:/.test(line)).length}`);
if (dropPersona) console.log(`con persona: ${converted} convertidas a subagente tipado, ${dropped} descartadas`);
