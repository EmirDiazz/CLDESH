// Expone skills, comandos y agentes de `.claude/` del proyecto en el registro de DSH.
// El proyecto es la carpeta más cercana con `.git` (sin `.git`, la del chat).
import nodeFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
// Menor rank gana: después de .dsh (100) y .agents (200), antes de usuario (400).
export const RANKS = Object.freeze({ skills: 250, commands: 260, agents: 270 });
// Prefijo para que `.claude/agents` no choque con skills ni comandos.
export const AGENT_PREFIX = 'agente-';
const MAX_FILE_BYTES = 256 * 1024;
const MAX_COMMANDS = 200;
const DESCRIPTION_LIMIT = 90;

// Recorta en el último espacio antes del tope para que el menú «/» no corte palabras.
export function trimToWord(text, limit = DESCRIPTION_LIMIT) {
  const value = typeof text === 'string' ? text.replace(/\s+/gu, ' ').trim() : '';
  if (value.length <= limit) return value;
  if (limit <= 0) return '';
  const cut = value.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/u, '');
  const space = value[cut.length] === ' ' ? cut.length : cut.lastIndexOf(' ');
  return (space > 0 ? cut.slice(0, space) : cut).replace(/[,;:.\s]+$/u, '') + '…';
}

/**
 * Encabezado YAML mínimo: `clave: valor` de primer nivel, comillas y bloques `|`/`>`. Lo demás (listas,
 * mapas anidados) se ignora. Devuelve { data, body } o null si el archivo no empieza con `---`.
 */
export function parseFrontmatter(raw) {
  const text = String(raw ?? '').replace(/^﻿/u, '');
  const match = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/u.exec(text);
  if (!match) return null;
  const data = {};
  const lines = match[1].split(/\r?\n/u);
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const pair = /^([A-Za-z0-9_-]+):[ \t]*(.*)$/u.exec(line);
    if (!pair) continue;
    const [, key, rest] = pair;
    let value = rest.trim();
    if (/^[|>][+-]?$/u.test(value)) {
      const folded = value.startsWith('>');
      const block = [];
      while (i + 1 < lines.length && (/^[ \t]+/u.test(lines[i + 1]) || lines[i + 1].trim() === '')) block.push(lines[(i += 1)].trim());
      value = folded ? block.join(' ').replace(/\s+/gu, ' ').trim() : block.join('\n').trim();
    } else if ((value.startsWith('"') && value.endsWith('"') && value.length > 1) || (value.startsWith("'") && value.endsWith("'") && value.length > 1)) {
      value = value.startsWith('"') ? value.slice(1, -1).replace(/\\"/gu, '"').replace(/\\n/gu, '\n') : value.slice(1, -1).replace(/''/gu, "'");
    } else if (value === '' ) {
      continue;
    }
    if (/^(true|yes|on)$/iu.test(value)) data[key] = true;
    else if (/^(false|no|off)$/iu.test(value)) data[key] = false;
    else data[key] = value;
  }
  return { data, body: text.slice(match[0].length) };
}

// Evita leer el `.claude` personal del home si el proyecto vive allí o lo enlaza.
export function isPersonalClaude(projectRoot, homeDir = os.homedir(), fs = nodeFs) {
  const real = (value) => { try { return fs.realpathSync(value); } catch { return path.resolve(value); } };
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const personal = real(path.join(homeDir, '.claude'));
  const here = path.join(projectRoot, '.claude');
  return same(path.resolve(here), path.resolve(homeDir, '.claude')) || (fs.existsSync(here) && same(real(here), personal));
}

/** Carpeta del proyecto: la más cercana con `.git`, o la del chat. */
export function projectRootOf(cwd, fs = nodeFs) {
  let dir = path.resolve(cwd);
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return path.resolve(cwd);
    dir = up;
  }
}

export function isLocalDirectory(dir, fs = nodeFs) {
  try { return fs.lstatSync(dir).isDirectory(); } catch { return false; }
}

const readText = (file, fs) => {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return undefined;
    return fs.readFileSync(file, 'utf8');
  } catch {
    return undefined;
  }
};

const invocationOf = (data, { command }) => ({
  // Un comando de Claude Code lo invoca la persona; el modelo, solo si el archivo no lo prohíbe y no es comando.
  modelInvocable: command ? false : data['disable-model-invocation'] !== true,
  userInvocable: data['user-invocable'] !== false,
});

function commandSlug(value) {
  const normalized = value.toLowerCase().normalize('NFD').replace(/\p{M}/gu, '');
  const slug = normalized.replace(/[^a-z0-9]+/gu, '-').replace(/^-+|-+$/gu, '');
  return SKILL_NAME.test(slug) ? slug : null;
}

/** Con raíz de comandos, `frontend/Componente.md` se descubre como `frontend:componente`. */
export function commandName(file, commandsDir) {
  const name = commandSlug(path.basename(file, path.extname(file)));
  if (!commandsDir || !name) return name;
  const relative = path.relative(commandsDir, path.dirname(file));
  if (!relative) return name;
  if (path.isAbsolute(relative) || relative === '..' || relative.startsWith(`..${path.sep}`)) return null;
  const prefix = relative.split(path.sep).map(commandSlug);
  return prefix.every(Boolean) ? [...prefix, name].join(':') : null;
}

function listCommandFiles(dir, fs, depth = 0, out = []) {
  if (depth > 3 || out.length >= MAX_COMMANDS) return out;
  let entries = [];
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listCommandFiles(full, fs, depth + 1, out);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith('.md')) out.push(full);
    if (out.length >= MAX_COMMANDS) break;
  }
  return out;
}

/**
 * Skills y comandos de Claude Code de un proyecto → candidatos del registro de skills de DSH (misma forma
 * que los de dsh-skill-filesystem). `reserved` son nombres de comandos de DSH que un comando no tapa.
 */
export function discoverClaudeProject(projectRoot, { provider = 'claude-project', reserved = new Set(), warn = () => {}, fs = nodeFs, homeDir = os.homedir() } = {}) {
  // El `.claude` personal (el del home, también si se llega por un enlace) no es de un proyecto: no se lee.
  if (isPersonalClaude(projectRoot, homeDir, fs)) {
    warn(`claude-compat: ${path.join(projectRoot, '.claude')} es el .claude personal; no se lee como proyecto`);
    return [];
  }
  const claudeDir = path.join(projectRoot, '.claude');
  if (!isLocalDirectory(claudeDir, fs)) return [];
  const candidates = [];
  const seen = new Set();
  const skillsDir = path.join(projectRoot, '.claude', 'skills');
  let skillEntries = [];
  try { if (isLocalDirectory(skillsDir, fs)) skillEntries = fs.readdirSync(skillsDir, { withFileTypes: true }); } catch { skillEntries = []; }
  for (const entry of skillEntries.sort((a, b) => a.name.localeCompare(b.name))) {
    const file = entry.isDirectory() ? path.join(skillsDir, entry.name, 'SKILL.md') : entry.isFile() && entry.name.endsWith('.md') ? path.join(skillsDir, entry.name) : null;
    if (!file) continue;
    const parsed = parseFrontmatter(readText(file, fs));
    const name = typeof parsed?.data.name === 'string' ? parsed.data.name : undefined;
    const description = typeof parsed?.data.description === 'string' ? parsed.data.description : undefined;
    if (!name || !description) { warn(`claude-compat: ${file} sin name/description en el encabezado`); continue; }
    if (!SKILL_NAME.test(name)) { warn(`claude-compat: ${file}: nombre de skill inválido «${name}»`); continue; }
    if (seen.has(name)) continue;
    seen.add(name);
    candidates.push(candidate({ name, description, data: parsed.data, file, directory: path.dirname(file), source: 'project-claude', rank: RANKS.skills, provider, command: false }));
  }
  const commandsDir = path.join(projectRoot, '.claude', 'commands');
  for (const file of isLocalDirectory(commandsDir, fs) ? listCommandFiles(commandsDir, fs) : []) {
    const name = commandName(file, commandsDir);
    if (!name) { warn(`claude-compat: ${file}: no da un nombre de comando válido`); continue; }
    if (reserved.has(name)) { warn(`claude-compat: ${file}: /${name} ya es un comando de CLDESH, no se tapa`); continue; }
    if (seen.has(name)) { warn(`claude-compat: ${file}: /${name} ya está definido, no se tapa`); continue; }
    const raw = readText(file, fs);
    if (raw === undefined) continue;
    const parsed = parseFrontmatter(raw) ?? { data: {}, body: raw };
    const argumentHint = typeof parsed.data['argument-hint'] === 'string' ? parsed.data['argument-hint'].replace(/\s+/gu, ' ').trim() : '';
    const hint = argumentHint ? ` (argumentos: ${argumentHint})` : '';
    const firstLine = parsed.body.split(/\r?\n/u).map((line) => line.replace(/^#+\s*/u, '').trim()).find(Boolean) ?? '';
    const rawDescription = typeof parsed.data.description === 'string' ? parsed.data.description : firstLine;
    const menuHint = hint.length <= DESCRIPTION_LIMIT / 2 ? hint : '';
    const description = trimToWord(rawDescription.trim() || `Comando /${name} de .claude/commands`, DESCRIPTION_LIMIT - menuHint.length) + menuHint;
    seen.add(name);
    candidates.push(candidate({ name, description, data: parsed.data, file, directory: path.dirname(file), source: 'project-claude-command', rank: RANKS.commands, provider, command: true }));
  }
  // Subagentes (`.claude/agents/<x>.md`: name, description, tools, model + instrucciones). DSH no tiene
  // definiciones de subagente por proyecto: cada uno es una skill «agente-<x>» que, al cargarse, le dice
  // al modelo que delegue con `subagent` poniendo primero esas instrucciones.
  const agentsDir = path.join(projectRoot, '.claude', 'agents');
  let agentEntries = [];
  try { if (isLocalDirectory(agentsDir, fs)) agentEntries = fs.readdirSync(agentsDir, { withFileTypes: true }); } catch { agentEntries = []; }
  for (const entry of agentEntries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.md') || entry.name.startsWith('.')) continue;
    const file = path.join(agentsDir, entry.name);
    const parsed = parseFrontmatter(readText(file, fs));
    const agent = typeof parsed?.data.name === 'string' ? parsed.data.name : path.basename(entry.name, '.md');
    const slug = commandName(agent + '.md');
    const description = typeof parsed?.data.description === 'string' ? parsed.data.description : undefined;
    if (!parsed || !slug || !description) { warn(`claude-compat: ${file} necesita encabezado con name y description`); continue; }
    const name = AGENT_PREFIX + slug;
    if (!SKILL_NAME.test(name) || seen.has(name)) continue;
    seen.add(name);
    candidates.push({
      ...candidate({ name, description: `Subagente «${agent}» del proyecto (Claude Code): ${description}`, data: {}, file, directory: agentsDir, source: 'project-claude-agent', rank: RANKS.agents, provider, command: false }),
      locator: { path: file, directory: agentsDir, command: false, agent },
    });
  }
  for (const entry of candidates) entry.locator.claudeDir = claudeDir;
  return candidates;
}

function candidate({ name, description, data, file, directory, source, rank, provider, command }) {
  return {
    name,
    description,
    invocation: invocationOf(data, { command }),
    provider,
    source,
    rank,
    locator: { path: file, directory, command },
    resourceBase: { kind: 'directory', path: directory },
    path: file,
  };
}

/** Cuerpo completo de un candidato (se relee al cargar, como dsh-skill-filesystem). */
export function loadClaudeSkill(found, { fs = nodeFs } = {}) {
  const file = found?.locator?.path;
  const claudeDir = found?.locator?.claudeDir;
  if (typeof file !== 'string' || typeof claudeDir !== 'string' || !isLocalDirectory(claudeDir, fs)) return undefined;
  const parts = path.relative(claudeDir, file).split(path.sep);
  if (!['skills', 'commands', 'agents'].includes(parts[0]) || parts.length < 2) return undefined;
  let dir = claudeDir;
  for (const part of parts.slice(0, -1)) {
    dir = path.join(dir, part);
    if (!isLocalDirectory(dir, fs)) return undefined;
  }
  const raw = readText(file, fs);
  if (raw === undefined) return undefined;
  const parsed = parseFrontmatter(raw) ?? { data: {}, body: raw };
  const body = parsed.body.trim();
  if (found.locator.agent) {
    const tools = typeof parsed.data.tools === 'string' ? parsed.data.tools : undefined;
    const model = typeof parsed.data.model === 'string' ? parsed.data.model : undefined;
    return {
      ...loadedBase(found),
      content: [
        `Subagente «${found.locator.agent}» definido en .claude/agents/${path.basename(found.locator.path)} (proyecto hecho con Claude Code).`,
        'Para usarlo, delega con la herramienta `subagent` (o `subagent_explore` si la tarea solo lee). En `prompt` pon primero las instrucciones de abajo, tal cual, entre <agent_instructions> y </agent_instructions>, y después la tarea concreta.',
        ...(tools ? [`En Claude Code este agente solo usa estas herramientas: ${tools}. Díselo en el prompt («usa solo …»).`] : []),
        ...(model && model !== 'inherit' ? [`En Claude Code corre con el modelo «${model}»; en CLDESH usa el subagente de siempre salvo que la persona pida ese modelo.`] : []),
        '',
        '<agent_instructions>',
        neutralizeAgentEnvelope(body),
        '</agent_instructions>',
      ].join('\n'),
    };
  }
  const content = found.locator.command
    ? [
        `Comando /${found.name} de Claude Code (${path.basename(found.locator.path)}). Donde el texto dice $ARGUMENTS (o $1, $2…) van los argumentos que la persona escribió después de /${found.name} en su mensaje.`,
        ...(typeof parsed.data['argument-hint'] === 'string' ? [`Argumentos: ${parsed.data['argument-hint']}`] : []),
        '',
        body,
      ].join('\n')
    : body;
  return { ...loadedBase(found), content };
}

// Neutraliza `</agent_instructions>` en el cuerpo para impedir escapes del sobre.
export function neutralizeAgentEnvelope(text) {
  return String(text ?? '').replace(/<(\s*\/?\s*agent_instructions)/giu, '‹$1');
}

function loadedBase(found) {
  return {
    name: found.name,
    description: found.description,
    invocation: found.invocation,
    source: found.source,
    provider: found.provider,
    resourceBase: found.resourceBase,
    path: found.locator.path,
  };
}
