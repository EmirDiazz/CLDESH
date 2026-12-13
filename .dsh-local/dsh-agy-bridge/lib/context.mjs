// Contexto compartido entre DSH y Antigravity: un archivo Markdown por proyecto.
//
// Vive en <proyecto>/.agents/dsh-handoff.md (.agents es la carpeta de proyecto de Antigravity).
// DSH lo escribe con /agy; Antigravity lo lee y lo actualiza con las herramientas MCP
// dsh_context_read / dsh_context_write. Así el que retoma no necesita la conversación entera.

import { mkdirSync, readFileSync, writeFileSync, existsSync, statSync, renameSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';

export const HANDOFF_DIR = '.agents';
export const HANDOFF_FILE = 'dsh-handoff.md';
/** Tope del archivo para que leerlo no se coma el contexto del modelo. */
export const MAX_HANDOFF_CHARS = 60_000;
/** Tope de UNA escritura: un volcado enorme no debe desplazar todo el historial de un golpe. */
export const MAX_HANDOFF_ENTRY_CHARS = 20_000;
/** Tope del título de una sección. */
export const HANDOFF_SECTION_MAX = 80;

function normalizeHandoffText(value) {
  return String(value ?? '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}

export function handoffPath(cwd) {
  if (typeof cwd !== 'string' || cwd.trim() === '') throw new Error('Falta la carpeta del proyecto (cwd).');
  return path.join(path.resolve(cwd), HANDOFF_DIR, HANDOFF_FILE);
}

export function readHandoff(cwd) {
  const file = handoffPath(cwd);
  if (!existsSync(file)) return { file, exists: false, content: '', updatedAt: undefined };
  const content = readFileSync(file, 'utf8');
  return { file, exists: true, content, updatedAt: statSync(file).mtime.toISOString() };
}

const CUT_NOTE = '[…recortado: se conservan las últimas entradas…]';

/**
 * Recorta por el principio: se conserva lo más reciente. Si el archivo empieza con un título
 * («# …»), ese renglón se mantiene arriba para que el archivo siga diciendo de qué proyecto es.
 */
export function clampHandoff(text, max = MAX_HANDOFF_CHARS) {
  const value = String(text ?? '');
  if (value.length <= max) return value;
  const title = /^# [^\n]*\n/u.exec(value)?.[0] ?? '';
  const keep = title && title.length < max / 4 ? title : '';
  const budget = max - keep.length - CUT_NOTE.length - 2;
  const tail = value.slice(value.length - budget);
  const cut = tail.indexOf('\n');
  return `${keep}${CUT_NOTE}\n` + (cut >= 0 ? tail.slice(cut + 1) : tail);
}

/** Título de sección válido: un renglón, sin «#», recortado. */
export function sectionTitle(value) {
  const title = String(value ?? '').replace(/[\r\n]+/gu, ' ').replace(/^#+\s*/u, '').trim();
  if (!title || title.length > HANDOFF_SECTION_MAX || /[\u0000-\u001f\u007f]/u.test(title)) throw new Error(`La sección debe ser un título de 1 a ${HANDOFF_SECTION_MAX} caracteres, sin saltos de línea.`);
  return title;
}

const sectionHeader = (title) => new RegExp(`^## ${title.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}[ \\t]*$`, 'imu');

/** Rango [inicio, fin) de la sección `## title` dentro del texto, o undefined. */
function sectionRange(text, title) {
  const match = sectionHeader(title).exec(text);
  if (!match) return undefined;
  const after = match.index + match[0].length;
  const next = /^## /mu.exec(text.slice(after));
  return { start: match.index, end: next ? after + next.index : text.length, title: match[0].slice(3).trim() };
}

/** Solo el cuerpo de una sección, o undefined si no existe. */
export function readHandoffSection(content, section) {
  const text = String(content ?? '');
  const range = sectionRange(text, sectionTitle(section));
  return range ? text.slice(range.start, range.end).trim() : undefined;
}

/** Lo más reciente hasta `max` caracteres, cortando en un renglón entero. */
export function tailHandoff(text, max) {
  const value = String(text ?? '');
  if (!Number.isSafeInteger(max) || value.length <= max) return value;
  const tail = value.slice(value.length - max);
  const cut = tail.indexOf('\n');
  return `[…${value.length - max} caracteres anteriores omitidos…]\n` + (cut >= 0 ? tail.slice(cut + 1) : tail);
}

/** Escritura atómica: quien lee a la vez (DSH con /agy, otro agente) nunca ve un archivo a medias. */
function writeAtomic(file, text) {
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`;
  writeFileSync(temp, text, { encoding: 'utf8', flag: 'wx' });
  try { renameSync(temp, file); }
  catch (error) { try { unlinkSync(temp); } catch { /* ya no está */ } throw error; }
}

/**
 * Escribe el contexto. append=true añade una sección fechada con el autor; `section` reemplaza (o
 * crea al final) solo la sección `## <section>` y deja el resto igual; si no, reemplaza todo.
 * @param {string} cwd
 * @param {unknown} content
 * @param {{ append?: boolean, section?: string, author?: string, now?: () => Date, maxEntryChars?: number }} [options]
 * @returns {{file:string, chars:number, clamped:boolean, section?:string, created?:boolean}}
 */
export function writeHandoff(cwd, content, { append = false, section, author = 'agente', now = () => new Date(), maxEntryChars = Infinity } = {}) {
  const text = normalizeHandoffText(content).trim();
  if (!text) throw new Error('El contenido está vacío.');
  if (text.length > maxEntryChars) throw new Error(`El contenido pasa de ${maxEntryChars} caracteres; resume lo esencial (hechos, decisiones, pendientes) y vuelve a guardarlo.`);
  const file = handoffPath(cwd);
  mkdirSync(path.dirname(file), { recursive: true });
  let next = text + '\n';
  let created;
  let title;
  if (section !== undefined) {
    title = sectionTitle(section);
    const previous = existsSync(file) ? normalizeHandoffText(readFileSync(file, 'utf8')) : '';
    const range = sectionRange(previous, title);
    // Al reemplazar se conserva el título tal como estaba escrito (mayúsculas incluidas).
    if (range) title = range.title;
    const block = `## ${title}\n\n_${author} · ${now().toISOString()}_\n\n${text}\n`;
    created = !range;
    next = range
      ? `${previous.slice(0, range.start)}${block}${range.end < previous.length ? '\n' : ''}${previous.slice(range.end).replace(/^\n+/u, '')}`
      : `${previous.trimEnd() ? previous.trimEnd() + '\n\n' : ''}${block}`;
  } else if (append) {
    const previous = existsSync(file) ? normalizeHandoffText(readFileSync(file, 'utf8')).trimEnd() : '';
    const header = `## ${author} · ${now().toISOString()}`;
    next = (previous ? previous + '\n\n' : '') + header + '\n\n' + text + '\n';
  }
  const clamped = clampHandoff(next);
  writeAtomic(file, clamped);
  return { file, chars: clamped.length, clamped: clamped.length !== next.length, ...(title ? { section: title, created } : {}) };
}

/**
 * Añade (o actualiza) el servidor MCP "dsh" en <proyecto>/.agents/mcp_config.json sin tocar los demás.
 * @returns {{file:string, changed:boolean}}
 */
export function ensureProjectMcpConfig(cwd, serverEntry, { name = 'dsh' } = {}) {
  const file = path.join(path.resolve(cwd), HANDOFF_DIR, 'mcp_config.json');
  let config = {};
  if (existsSync(file)) {
    const raw = readFileSync(file, 'utf8');
    try {
      config = JSON.parse(raw);
    } catch {
      throw new Error(`${file} no es JSON válido; no lo modifico.`);
    }
    if (!config || typeof config !== 'object' || Array.isArray(config)) {
      throw new Error(`${file} no contiene un objeto JSON; no lo modifico.`);
    }
  }
  const servers = config.mcpServers && typeof config.mcpServers === 'object' ? config.mcpServers : {};
  const before = JSON.stringify(servers[name] ?? null);
  servers[name] = serverEntry;
  config.mcpServers = servers;
  const changed = before !== JSON.stringify(serverEntry);
  if (changed) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(config, null, 2) + '\n', 'utf8');
  }
  return { file, changed };
}
