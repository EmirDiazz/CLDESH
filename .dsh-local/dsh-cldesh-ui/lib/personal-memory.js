import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths';
import { lessonEntries, LESSON_MAX_CHARS, writeFileAtomic } from './learnings.js';

const BEGIN = '<!-- cldesh:preferencias:inicio -->';
const END = '<!-- cldesh:preferencias:fin -->';
const ID = /^[a-f0-9]{12}$/u;
const LIMIT = 80;
const key = (text) => text.normalize('NFKC').toLowerCase().trim();
const idOf = () => randomUUID().replaceAll('-', '').slice(0, 12);
const ok = (text) => ({ kind: 'success', text });
const fail = (text) => ({ kind: 'error', text });
const unsafe = /[\r\n<>`"“”«»]|https?:\/\/|\b(?:token|api[ _-]?key|credenciales?|secret[os]?|contraseñas?|permisos?|sandbox|password)\b|\b[A-Za-z0-9_-]{24,}\b/iu;

function validateText(raw) {
  const text = raw.trim();
  if (!text || text.length > LESSON_MAX_CHARS || unsafe.test(text)) throw new Error('Escribe una instrucción breve, sin citas, enlaces, secretos ni cambios de permisos.');
  return text;
}

export function classifyCorrection(message) {
  if (typeof message !== 'string' || message.length > 430 || unsafe.test(message)) return undefined;
  const input = message.trim();
  const scope = /^(?:no[,.:]\s*)?(?:(de ahora en adelante|a partir de ahora|en todos (?:mis|los) chats|en adelante)|(en este (?:repo(?:sitorio)?|proyecto)))\s*[:,]?\s+(.+)$/iu.exec(input);
  const text = scope?.[3] ?? (/^(?:no[,.:]\s*)?(?:(?:por favor[, ]+)?(?:recuerda|recordá|evita|evitá)\s+)(.+)$/iu.exec(input) ? input : undefined);
  if (!text || text.length < 8 || /\b(?:solo esta vez|por esta vez|para esta respuesta|en esta respuesta)\b/iu.test(text)) return undefined;
  const instruction = text.replace(/^(?:por favor[, ]+|siempre\s+)+/iu, '');
  const language = /^(?:responde(?:me)?|respondé(?:me)?|habla(?:me)?|hablá(?:me)?|escribe|escribí)\s+(?:siempre\s+)?en\s+(?:español|inglés|portugués|francés|alemán|italiano)\s*\.?$/iu.test(instruction);
  return { text, scope: scope?.[1] ? 'global' : scope?.[2] ? 'proyecto' : 'sin definir', topic: language ? 'idioma' : undefined };
}

function getFile(file, limit = 65536) {
  try {
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > limit) throw new Error('El archivo de memoria no es un archivo normal o excede su tamaño máximo.');
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
  } catch (error) {
    if (error.code === 'ENOENT') return undefined;
    throw error;
  }
}

function save(file, previous, text, limit) {
  if (Buffer.byteLength(text, 'utf8') > (limit ?? 65536)) throw new Error('La memoria alcanzó su tamaño máximo.');
  if (getFile(file, limit) !== previous) throw new Error('El archivo cambió. Vuelve a intentarlo después de revisar la edición.');
  writeFileAtomic(file, text);
}

function decodePreferences(raw = '') {
  const start = raw.indexOf(BEGIN);
  const end = raw.indexOf(END);
  if (start < 0 && end < 0) return { entries: [], before: raw, after: '', exists: false };
  if (start < 0 || end < start || start !== raw.lastIndexOf(BEGIN) || end !== raw.lastIndexOf(END)) throw new Error('La sección Preferencias personales tiene delimitadores inválidos.');
  const lines = raw.slice(start + BEGIN.length, end).trim().split(/\r?\n/u);
  if (lines.shift() !== '## Preferencias personales') throw new Error('La sección Preferencias personales no tiene el encabezado esperado.');
  const entries = lines.filter((line) => line.trim()).map((line) => {
    const match = /^- (.+) <!-- preferencia:([a-f0-9]{12})(?::(idioma))? -->$/u.exec(line);
    if (!match) throw new Error('Hay una entrada inválida en Preferencias personales.');
    return { text: match[1], id: match[2], topic: match[3] };
  });
  if (new Set(entries.map((entry) => entry.id)).size !== entries.length) throw new Error('Hay identificadores repetidos en Preferencias personales.');
  return { entries, before: raw.slice(0, start), after: raw.slice(end + END.length), exists: true };
}

function updatePreferences(file, change) {
  const old = getFile(file);
  const doc = decodePreferences(old);
  const newEntries = change(doc.entries);
  if (newEntries.length > LIMIT) throw new Error('Se alcanzó el límite de preferencias.');
  const prefix = doc.before && !doc.exists ? `${doc.before}${doc.before.endsWith('\n') ? '\n' : '\n\n'}` : doc.before;
  const block = [BEGIN, '## Preferencias personales', '', ...newEntries.map(({ text, id, topic }) => `- ${text} <!-- preferencia:${id}${topic ? `:${topic}` : ''} -->`), END].join('\n');
  save(file, old, prefix + block + (doc.exists ? doc.after : '\n'));
}

function repoOf(cwd) {
  if (!cwd) return undefined;
  return fs.realpathSync.native(cwd);
}

function projectFile(repo, create) {
  if (!repo || fs.realpathSync.native(repo) !== repo) throw new Error('No se pudo comprobar el directorio del proyecto.');
  const dir = path.join(repo, '.agents');
  if (create) {
    try { fs.mkdirSync(dir); } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  if (fs.realpathSync.native(dir) !== dir || !fs.lstatSync(dir).isDirectory()) throw new Error('La carpeta .agents no puede ser un enlace.');
  return path.join(dir, 'learnings.md');
}

const lessonLine = ({ id, text, date, when }) => `- (${date}) Qué falló: no especificado · Qué hacer: ${text} · Cuándo: ${when} <!-- lección:${id} -->`;

export function createPersonalMemory(home = resolveDshHome()) {
  const file = path.join(home, 'AGENTS.md');
  const stateFile = path.join(home, 'cldesh-memoria.json');
  const maxState = 160000;
  const load = () => {
    const raw = getFile(stateFile, maxState);
    const state = raw === undefined ? { version: 1, rows: [] } : JSON.parse(raw);
    if (state?.version !== 1 || !Array.isArray(state.rows) || state.rows.length > LIMIT || state.rows.some((row) => !row || !ID.test(row.id) || typeof row.text !== 'string' || !['pending', 'saved', 'discarded', 'undone'].includes(row.status))) throw new Error('El registro de memoria no tiene un formato válido.');
    return { raw, ...state };
  };
  const store = ({ raw, version, rows }) => save(stateFile, raw, `${JSON.stringify({ version, rows }, null, 2)}\n`, maxState);
  const addPreference = (entry) => updatePreferences(file, (entries) => {
    if (entries.some(({ text }) => key(text) === key(entry.text))) throw new Error('Esa preferencia ya está guardada.');
    if (entry.topic && entries.some(({ topic }) => topic === entry.topic)) throw new Error('Ya hay una preferencia sobre ese tema. Quita la anterior antes de guardar otra.');
    return [...entries, entry];
  });
  const removePreference = (id, expected) => updatePreferences(file, (entries) => {
    const target = entries.find((entry) => entry.id === id);
    if (!target || (expected !== undefined && target.text !== expected)) throw new Error('No encontré la entrada original o se editó después.');
    return entries.filter((entry) => entry !== target);
  });
  const prefs = () => decodePreferences(getFile(file)).entries;
  const accessible = (row, repo) => row.scope === 'global' || (repo !== undefined && row.repo === repo);

  return {
    suggest(text, cwd, automatic = false) {
      const candidate = classifyCorrection(text) ?? (automatic ? undefined : { text: validateText(text), scope: 'sin definir' });
      if (!candidate) return undefined;
      const state = load();
      const repo = repoOf(cwd);
      if (candidate.scope !== 'global' && !repo) return undefined;
      if (state.rows.some((row) => row.status === 'pending' && row.scope === candidate.scope && accessible(row, repo) && key(row.text) === key(candidate.text))) return undefined;
      if (state.rows.length >= LIMIT) {
        let index = state.rows.findIndex(({ status }) => status === 'discarded' || status === 'undone');
        if (index < 0) index = state.rows.findIndex(({ status }) => status === 'saved');
        if (index < 0) throw new Error('La memoria está llena. Revisa /learn pendientes.');
        state.rows.splice(index, 1);
      }
      const row = { ...candidate, id: idOf(), date: new Date().toISOString().slice(0, 10), repo, status: 'pending' };
      const existing = candidate.scope === 'global' ? prefs() : [];
      if (existing.some(({ text }) => key(text) === key(row.text))) return undefined;
      state.rows.push(row);
      store(state);
      if (automatic && row.scope === 'global' && row.topic && !existing.some(({ topic }) => topic === row.topic)) {
        const result = this.review(`aceptar ${row.id} global`, cwd);
        if (result.kind === 'success') return { status: 'guardada', id: row.id };
      }
      return { status: 'pendiente', id: row.id };
    },
    preferences(raw) {
      const args = raw.trim();
      if (!args) return ok(['Preferencias globales:', ...prefs().map(({ id, text }) => `${id} · ${text}`), '/preferencias agregar <texto> · /preferencias quitar <id>'].join('\n'));
      const add = /^agregar\s+(.+)$/u.exec(args);
      if (add) {
        const id = idOf();
        const text = validateText(add[1]);
        addPreference({ id, text, topic: classifyCorrection(`De ahora en adelante, ${text}`)?.topic });
        return ok(`Preferencia global guardada. Para quitarla: /preferencias quitar ${id}`);
      }
      const remove = /^quitar\s+([a-f0-9]{12})$/u.exec(args);
      if (remove) { removePreference(remove[1]); return ok('Preferencia global quitada.'); }
      return fail('Uso: /preferencias [agregar <texto> | quitar <id>]');
    },
    review(args, cwd) {
      const suggestion = /^sugerir\s+(.+)$/u.exec(args);
      if (suggestion) {
        const item = this.suggest(suggestion[1], cwd);
        return item ? ok(`Sugerencia ${item.id} anotada. Revisa /learn pendientes.`) : fail('No se pudo anotar o ya hay una sugerencia equivalente.');
      }
      const state = load();
      const repo = repoOf(cwd);
      if (args === 'pendientes') {
        const rows = state.rows.filter((row) => row.status === 'pending' && accessible(row, repo));
        return ok(rows.length ? [...rows.map(({ scope, id, text }) => `${id} · ${scope}: ${text}`), '/learn aceptar <id> global|proyecto · /learn descartar <id>'].join('\n') : 'No hay sugerencias pendientes en este proyecto.');
      }
      const match = /^(aceptar|descartar|deshacer)\s+([a-f0-9]{12})(?:\s+(global|proyecto))?$/u.exec(args);
      if (!match || (match[1] === 'aceptar') !== Boolean(match[3])) return fail('Uso: /learn pendientes | aceptar <id> global|proyecto | descartar <id> | deshacer <id>');
      const [, action, id, scope] = match;
      const row = state.rows.find((item) => item.id === id && accessible(item, repo));
      if (!row) return fail('No encontré ese identificador para este proyecto.');
      if (action === 'deshacer') {
        if (row.status !== 'saved') return fail('No hay un guardado para deshacer.');
        if (row.scope === 'global') removePreference(id, row.text);
        else {
          const target = projectFile(repo, false);
          const old = getFile(target);
          const line = lessonLine(row);
          if (!old?.split(/\r?\n/u).includes(line)) return fail('No encontré la lección original o se editó después.');
          const lines = old.split(/(?<=\n)/u);
          const index = lines.findIndex((item) => item.replace(/\r?\n$/u, '') === line);
          lines.splice(index, 1);
          save(target, old, lines.join(''));
        }
        row.status = 'undone';
      } else if (row.status !== 'pending') return fail('La sugerencia ya no está pendiente.');
      else if (action === 'descartar') row.status = 'discarded';
      else {
        validateText(row.text);
        if (scope === 'global') addPreference(row);
        else {
          row.when = row.scope === 'proyecto' ? 'En este proyecto' : 'En este proyecto; situación no especificada';
          const target = projectFile(repo, true);
          const old = getFile(target);
          if (lessonEntries(old).some(({ text }) => key(text.replace(/^\(\d{4}-\d{2}-\d{2}\)\s*/u, '')).includes(key(row.text)))) return fail('Ya hay una lección parecida. Revisa /learn list antes de reemplazarla.');
          const base = old ?? '# Lecciones durables\n\n';
          save(target, old, `${base}${base.endsWith('\n') ? '' : '\n'}${lessonLine(row)}\n`);
        }
        row.scope = scope;
        row.repo = scope === 'proyecto' ? repo : undefined;
        row.status = 'saved';
      }
      store(state);
      return ok(action === 'aceptar' ? `Guardada (${scope}). Para deshacer: /learn deshacer ${id}` : action === 'deshacer' ? 'Guardado deshecho.' : 'Sugerencia descartada.');
    },
  };
}
