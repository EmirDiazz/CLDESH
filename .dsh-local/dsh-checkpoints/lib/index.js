import nodeFs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomUUID, createHash } from 'node:crypto';
import { isOfficeTool, officeTargets } from '../../dsh-office/lib/targets.js';
import { projectedCwd } from '../../dsh-extra-tools/lib/session-cwd.js';
import { isPatchTool, patchPaths } from '../../dsh-extra-tools/lib/patch-targets.js';

export const name = 'checkpoints';
export const inject = ['commands'];
export const MAX_BYTES = 10 * 1024 * 1024;
export const MAX_SNAPSHOT_EVENTS = 2000;
const MUTATORS = new Set(['write', 'edit', 'multi_edit', 'str_replace_editor', 'notebook_edit']);
const digest = data => createHash('sha256').update(data).digest('hex');
const recordFile = value => /^\d+-[a-f0-9]{32}\.json$/.test(value);
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value);
const warn = (logger, error) => { try { logger?.warn?.('checkpoints: %s', error.message); } catch { /* non-blocking */ } };

/**
 * @typedef {object} CheckpointRecord
 * @property {string} callId
 * @property {string} toolName
 * @property {string} path
 * @property {boolean} existed
 * @property {number} size
 * @property {number} createdAt
 * @property {string} groupId
 * @property {number} [groupNumber] Assigned when the captured record joins its manifest group.
 * @property {boolean} [tooLarge]
 * @property {boolean} [absent]
 * @property {string} [contentBase64]
 */

/**
 * Directorio contra el que se resuelve una ruta relativa: el vigente (lo que cambia
 * `working_directory`) si se conoce, si no el de apertura del chat.
 */
function cwdOf(exec, projected) {
  if (typeof projected === 'string' && path.isAbsolute(projected)) return projected;
  return exec?.agent?.session?.header?.cwd;
}

export function resolveTarget(exec, projected) {
  if (!MUTATORS.has(exec?.name)) return undefined;
  const args = exec.arguments ?? {};
  if (exec.name === 'str_replace_editor' && !['create', 'str_replace', 'insert'].includes(args.command)) return undefined;
  const requested = exec.name === 'str_replace_editor' || exec.name === 'notebook_edit' ? args.path : args.file_path;
  if (typeof requested !== 'string' || !requested || requested.includes('\0')) throw new Error('Ruta de archivo no válida.');
  if (path.isAbsolute(requested)) return path.normalize(requested);
  const cwd = cwdOf(exec, projected);
  if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new Error('No se pudo resolver el directorio del archivo.');
  return path.resolve(cwd, requested);
}

// Reject links/junctions at every existing component: a recorded lexical path
// must not become a restore/delete operation on a different physical tree.
async function noLinks(target, fs) {
  const absolute = path.resolve(target);
  const root = path.parse(absolute).root;
  const parts = [];
  let current = root;
  for (const part of absolute.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    parts.push(current);
  }
  // lstat en paralelo, pero se evalúa en orden de ruta: el primer componente que
  // decide gana (symlink o error distinto de ENOENT lanzan; ENOENT es ausente y
  // corta, como en la versión secuencial).
  const results = await Promise.allSettled(parts.map((component) => fs.lstat(component)));
  for (let i = 0; i < results.length; i++) {
    const result = results[i];
    if (result.status === 'fulfilled') {
      if (result.value.isSymbolicLink()) throw new Error(`Ruta enlazada no permitida: ${parts[i]}`);
    } else {
      const error = result.reason;
      if (error?.code === 'ENOENT') return;
      throw error;
    }
  }
}
async function image(target, fs) {
  await noLinks(target, fs);
  try {
    const stat = await fs.stat(target);
    if (!stat.isFile()) throw new Error(`No es un archivo regular: ${target}`);
    if (stat.size > MAX_BYTES) return { existed: true, size: stat.size, tooLarge: true };
    const bytes = await fs.readFile(target);
    if (bytes.length > MAX_BYTES) return { existed: true, size: bytes.length, tooLarge: true };
    return { existed: true, contentBase64: bytes.toString('base64'), size: bytes.length };
  } catch (error) {
    if (error.code === 'ENOENT') return { existed: false, absent: true, size: 0 };
    throw error;
  }
}

/**
 * Todos los archivos que una llamada va a sobrescribir. `word`/`excel`/`powerpoint` (dsh-office) los
 * escriben por su cuenta, en binario, y pueden escribir más de uno (guardar + exportar en un lote);
 * `apply_patch` crea, cambia, borra y mueve varios en un parche.
 */
export function resolveTargets(exec, projected) {
  if (MUTATORS.has(exec?.name)) {
    const target = resolveTarget(exec, projected);
    return target === undefined ? [] : [target];
  }
  let requestedPaths;
  if (isOfficeTool(exec?.name)) requestedPaths = officeTargets(exec).writes;
  else if (isPatchTool(exec?.name)) requestedPaths = patchPaths(exec.arguments?.input);
  else return [];
  const cwd = cwdOf(exec, projected);
  return requestedPaths.map((requested) => {
    if (!requested || requested.includes('\0')) throw new Error('Ruta de archivo no válida.');
    if (path.isAbsolute(requested)) return path.normalize(requested);
    if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) throw new Error('No se pudo resolver el directorio del archivo.');
    return path.resolve(cwd, requested);
  });
}

/**
 * @param {Pick<import('@deepseek-ai/dsh-tools').ToolExecutionInput, 'name' | 'callId'> & Partial<Pick<import('@deepseek-ai/dsh-tools').ToolExecutionInput, 'arguments' | 'agent'>>} exec
 * @param {{fs?: typeof nodeFs.promises, now?: () => number, groupId?: string, target?: string}} [options]
 * @returns {Promise<CheckpointRecord | undefined>}
 */
export async function captureRecord(exec, { fs = nodeFs.promises, now = Date.now, groupId, target = resolveTarget(exec) } = {}) {
  if (target === undefined) return undefined;
  if (typeof exec.callId !== 'string' || !exec.callId) throw new Error('Identidad de llamada no válida.');
  return { callId: exec.callId, toolName: exec.name, path: target, ...await image(target, fs), createdAt: now(), groupId: groupId ?? `call:${exec.callId}` };
}

export function groupRecords(records) {
  const groups = new Map();
  for (const record of records) {
    if (!groups.has(record.groupId)) groups.set(record.groupId, { groupId: record.groupId, number: record.groupNumber, createdAt: record.createdAt, records: [] });
    groups.get(record.groupId).records.push(record);
  }
  return [...groups.values()].sort((a, b) => Number.isSafeInteger(a.number) && Number.isSafeInteger(b.number) ? b.number - a.number : b.createdAt - a.createdAt);
}
/** Concordancia mínima: 1 archivo / N archivos, 1 registro / N registros. */
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;

export function formatList(groups, now = Date.now(), cwd) {
  if (!groups.length) return 'Sin checkpoints.';
  return groups.map(group => {
    const age = Math.max(0, Math.floor((now - group.createdAt) / 1000));
    const time = age < 60 ? `${age}s` : age < 3600 ? `${Math.floor(age / 60)}min` : `${Math.floor(age / 3600)}h`;
    const paths = [...new Set(group.records.map(r => cwd ? path.relative(cwd, r.path) || path.basename(r.path) : r.path))];
    const text = paths.join(', ');
    const warnings = group.records.filter(r => r.tooLarge || r.missing).map(r => r.missing ? 'registro ausente/dañado' : '>10 MiB; no restaurable');
    return `#${group.number} · hace ${time} · ${plural(paths.length, 'archivo', 'archivos')} · ${text.length > 180 ? text.slice(0, 177) + '…' : text}${warnings.length ? ` [${[...new Set(warnings)].join('; ')}]` : ''}`;
  }).join('\n');
}

export const LIST_HINT = 'Ver qué cambia antes de restaurar: /rewind ver <n> · restaurar: /rewind <n> o /rewind last (pide confirmación con vista previa) · deshacer la última restauración: /rewind redo';
export const USAGE = 'Uso: /rewind · /rewind ver <n|last> · /rewind last · /rewind <n> · /rewind <n> confirmo · /rewind redo';

/** Id de la pregunta de confirmación de /rewind (fallo cerrado, como en /restart). */
export const REWIND_CONFIRM_ID = 'rewind-restore';
export const REWIND_OPTION_YES = 'Restaurar';
export const REWIND_OPTION_CANCEL = 'Cancelar';

/**
 * Texto de la confirmación de restauración. `detail` es la vista previa obligatoria (formatPreview):
 * qué vuelve, qué se borra y qué cambios posteriores se pierden. Se arma aparte de
 * {@link askRewindConfirmation} para auditarlo sin pedir una pregunta.
 */
export function rewindPromptText(preview) {
  return { header: 'Restaurar cambios de archivos', question: '¿Restaurar este checkpoint?', detail: String(preview ?? '') };
}

/**
 * Confirmación de /rewind con el servicio `userQuestions` (patrón /restart): solo una opción exacta
 * de ESTA pregunta confirma; texto libre, cerrar la pregunta, abortar o error nunca restauran.
 * @param {{ signal?: AbortSignal }} [options]
 * @returns {Promise<{confirmed: boolean, outcome: string, detail: string}>} outcome:
 *   confirmed | cancelled | aborted | error | malformed | no-service.
 */
export async function askRewindConfirmation(questions, agent, preview, options = {}) {
  const { signal } = options;
  if (signal?.aborted) return { confirmed: false, outcome: 'aborted', detail: 'la petición ya estaba cancelada' };
  if (!questions || typeof questions.ask !== 'function') {
    return { confirmed: false, outcome: 'no-service', detail: 'el servicio de preguntas al usuario no está disponible en este perfil' };
  }
  const prompt = rewindPromptText(preview);
  let answer;
  try {
    answer = await questions.ask({
      questions: [{
        id: REWIND_CONFIRM_ID,
        header: prompt.header,
        question: prompt.question,
        detail: prompt.detail,
        options: [
          { label: REWIND_OPTION_CANCEL, description: 'Cierra la pregunta sin restaurar: los archivos quedan como están.' },
          { label: REWIND_OPTION_YES, description: 'Vuelve los archivos al contenido de este checkpoint. Se puede deshacer después con /rewind redo.' },
        ],
        multiSelect: false,
      }],
      agent,
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const aborted = signal?.aborted === true || error?.code === 'ASK_ABORTED';
    return { confirmed: false, outcome: aborted ? 'aborted' : 'error', detail };
  }
  if (signal?.aborted) return { confirmed: false, outcome: 'aborted', detail: 'la petición se canceló mientras esperaba la respuesta' };
  const item = Array.isArray(answer?.answers) ? answer.answers.find((entry) => entry?.id === REWIND_CONFIRM_ID) : undefined;
  if (item === undefined) return { confirmed: false, outcome: 'cancelled', detail: 'cerraste la pregunta sin elegir' };
  if (item.custom !== undefined && String(item.custom).trim() !== '') {
    return { confirmed: false, outcome: 'malformed', detail: 'contestaste con texto libre, no con una de las opciones' };
  }
  const selected = Array.isArray(item.selected) ? item.selected : [];
  if (selected.length === 0) return { confirmed: false, outcome: 'cancelled', detail: 'no elegiste ninguna opción' };
  if (selected.length !== 1) return { confirmed: false, outcome: 'malformed', detail: 'la respuesta no eligió exactamente una opción' };
  const [label] = selected;
  if (label === REWIND_OPTION_YES) return { confirmed: true, outcome: 'confirmed', detail: 'confirmado' };
  if (label === REWIND_OPTION_CANCEL) return { confirmed: false, outcome: 'cancelled', detail: 'cancelaste' };
  return { confirmed: false, outcome: 'malformed', detail: `la opción «${label}» no es una de las ofrecidas` };
}

const shown = (target, cwd) => {
  if (typeof cwd !== 'string' || !cwd) return target;
  const relative = path.relative(cwd, target);
  return relative && !relative.startsWith('..') && !path.isAbsolute(relative) ? relative : target;
};

/** Grupos más nuevos que `group` que tocaron alguno de sus archivos: restaurarlo también pisa esos cambios. */
export function laterChanges(groups, group) {
  const paths = new Set(group.records.map((record) => record.path));
  const later = new Map();
  for (const other of groups) {
    if (other === group || !(Number.isSafeInteger(other.number) && Number.isSafeInteger(group.number) ? other.number > group.number : other.createdAt > group.createdAt)) continue;
    for (const record of other.records) {
      if (!paths.has(record.path)) continue;
      if (!later.has(record.path)) later.set(record.path, new Set());
      later.get(record.path).add(other.number);
    }
  }
  return later;
}

/**
 * Qué haría `/rewind <n>` sin hacerlo: por archivo, si vuelve a su contenido previo, si se borra (lo creó
 * ese turno) o si no se puede restaurar; y qué turnos posteriores se pierden por tocar los mismos archivos.
 */
export function formatPreview(group, groups, cwd) {
  const first = new Map();
  for (const record of group.records) if (!first.has(record.path)) first.set(record.path, record);
  const later = laterChanges(groups, group);
  const lines = [...first.values()].map((record) => {
    const name = shown(record.path, cwd);
    if (record.missing) return `· ${name}: no se puede restaurar (registro ausente o dañado)`;
    if (record.tooLarge) return `· ${name}: no se puede restaurar (más de 10 MiB)`;
    const action = record.absent ? 'se borra (lo creó ese turno)' : `vuelve a como estaba antes (${plural(record.size, 'byte', 'bytes')})`;
    const after = later.get(record.path);
    return `· ${name}: ${action}${after ? `; se pierden también los cambios de ${[...after].sort((a, b) => a - b).map((n) => `#${n}`).join(', ')}` : ''}`;
  });
  return `/rewind ${group.number} restauraría ${plural(first.size, 'archivo', 'archivos')}:\n${lines.join('\n')}\nPara hacerlo: /rewind ${group.number}. La restauración pide confirmación en una pestaña con esta vista previa; sin pestaña, responde de nuevo /rewind ${group.number} confirmo. Después se puede deshacer con /rewind redo.`;
}

function validImage(record) {
  if (!record || !path.isAbsolute(record.path) || record.path !== path.normalize(record.path) || record.path.includes('\0')) throw new Error('Ruta registrada no válida.');
  if (record.tooLarge === true) { if (record.existed !== true || !(record.size > MAX_BYTES)) throw new Error('Checkpoint grande no válido.'); return; }
  if (record.absent === true) { if (record.existed !== false || record.size !== 0 || record.contentBase64 !== undefined) throw new Error('Checkpoint ausente no válido.'); return; }
  if (record.existed !== true || typeof record.contentBase64 !== 'string' || !Number.isSafeInteger(record.size) || record.size < 0 || record.size > MAX_BYTES) throw new Error('Checkpoint no válido.');
  const bytes = Buffer.from(record.contentBase64, 'base64');
  if (bytes.toString('base64') !== record.contentBase64 || bytes.length !== record.size) throw new Error('Contenido de checkpoint dañado.');
}

/**
 * Directorios donde puede vivir un archivo checkpoint: el workspace de la sesión y un prefijo de
 * temporal. Nada más se restaura, aunque el índice y el registro digan lo contrario: los dos están en
 * disco, se pueden editar a mano y juntos son autoconsistentes (el sha del índice no autentica nada,
 * sólo detecta corrupción accidental). Sin este tope, un registro fabricado hacía que `/rewind`
 * escribiera el contenido capturado de un archivo A sobre cualquier archivo B del disco.
 */
function permittedRoots(...directories) {
  return [...new Set([...directories, os.tmpdir()]
    .filter(dir => typeof dir === 'string' && !dir.includes('\0') && path.isAbsolute(dir))
    .map(dir => path.resolve(dir)))];
}

const withinRoot = (target, root) => {
  const normalized = path.resolve(target);
  const base = path.resolve(root);
  const cmpTarget = process.platform === 'win32' ? normalized.toLowerCase() : normalized;
  const cmpBase = process.platform === 'win32' ? base.toLowerCase() : base;
  if (cmpTarget === cmpBase) return true;
  const prefix = cmpBase.endsWith(path.sep) ? cmpBase : cmpBase + path.sep;
  return cmpTarget.startsWith(prefix);
};

/**
 * @param {{home?: string, now?: () => number, fs?: typeof nodeFs.promises, logger?: {warn?: (message: string, ...values: unknown[]) => void}, ask?: (agent: unknown, preview: string, options?: {signal?: AbortSignal}) => Promise<{confirmed: boolean, outcome: string, detail: string}>}} [options]
 * `ask` es {@link askRewindConfirmation} ya cableada al `userQuestions` del host (la monta `apply`).
 * Sin `ask`, o si devuelve `no-service`, el comando frena en la vista previa y pide la confirmación
 * textual (`/rewind <n> confirmo`): un Enter seco nunca restaura.
 */
export function createCheckpoints({ home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), now = Date.now, fs = nodeFs.promises, logger, ask } = {}) {
  if (!path.isAbsolute(home)) throw new Error('El home de checkpoints debe ser absoluto.');
  const base = path.join(home, 'checkpoints');
  /** Devuelve el cwd de la sesión, si quien monta el servicio lo conoce. */
  let sessionCwd;
  /** Proyector `workingDirectory` del host, si está: es el directorio vigente de la sesión. */
  let workingDirectory;
  /**
   * Raíces permitidas para esta restauración: el workspace de la sesión, el directorio vigente (lo que
   * cambia `working_directory`) y el temporal. Sin el segundo, restaurar `src/app.js` después de un `cd`
   * se rechazaba como «Ruta fuera del workspace».
   */
  const allows = (sessionId, record, agent) => {
    let cwd;
    try { cwd = sessionCwd?.(sessionId); } catch { cwd = undefined; }
    if (!cwd && typeof agent?.session?.header?.cwd === 'string') cwd = agent.session.header.cwd;
    const roots = permittedRoots(cwd, projectedCwdOf(agent));
    return typeof record.path === 'string' && !record.path.includes('\0') && path.isAbsolute(record.path)
      && roots.some(root => withinRoot(record.path, root));
  };
  const queues = new Map();
  const lastWindows = new Map();
  function directory(sessionId) {
    if (!identifier(sessionId)) throw new Error('Identidad de sesión no válida.');
    return path.join(base, sessionId);
  }
  function serial(sessionId, fn) {
    directory(sessionId);
    const previous = queues.get(sessionId) ?? Promise.resolve();
    const work = previous.catch(() => {}).then(fn);
    const tail = work.then(() => {}, () => {});
    queues.set(sessionId, tail);
    tail.then(() => { if (queues.get(sessionId) === tail) queues.delete(sessionId); });
    return work;
  }
  async function assertNotLink(targetPath, { allowMissing = false } = {}) {
    try {
      const stat = await fs.lstat(targetPath);
      if (stat.isSymbolicLink()) throw new Error(`Ruta enlazada no permitida: ${targetPath}`);
    } catch (error) {
      if (allowMissing && error?.code === 'ENOENT') return;
      throw error;
    }
  }
  async function atomic(target, bytes) {
    const dir = path.dirname(target);
    await noLinks(target, fs);
    const created = await fs.mkdir(dir, { recursive: true });
    if (created !== undefined) await noLinks(target, fs);
    else await assertNotLink(dir);
    const temp = path.join(dir, `.${path.basename(target)}.${randomUUID()}.tmp`);
    try {
      await fs.writeFile(temp, bytes, { flag: 'wx', mode: 0o600 });
      await assertNotLink(dir);
      await assertNotLink(target, { allowMissing: true });
      await fs.rename(temp, target);
    } finally {
      try { await fs.unlink(temp); } catch (e) { if (e.code !== 'ENOENT') warn(logger, e); }
    }
  }
  async function manifest(sessionId) {
    const target = path.join(directory(sessionId), 'index.json');
    await noLinks(target, fs);
    try {
      const doc = JSON.parse(await fs.readFile(target, 'utf8'));
      if (doc.version !== 1 || !Array.isArray(doc.entries) || !Number.isSafeInteger(doc.nextIndex) || doc.nextIndex < 1 || !Number.isSafeInteger(doc.nextGroup) || doc.nextGroup < 1) throw new Error('Índice de checkpoints dañado.');
      for (const entry of doc.entries) {
        if (!recordFile(entry.file) || !path.isAbsolute(entry.path) || typeof entry.groupId !== 'string' || !Number.isSafeInteger(entry.groupNumber) || typeof entry.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(entry.sha256)) throw new Error('Entrada de checkpoint no válida.');
      }
      return doc;
    } catch (error) { if (error.code === 'ENOENT') return { version: 1, entries: [], nextIndex: 1, nextGroup: 1 }; throw error; }
  }
  const saveManifest = (sessionId, doc) => atomic(path.join(directory(sessionId), 'index.json'), JSON.stringify(doc));
  const LOAD_CONCURRENCY = 6;
  async function load(sessionId, doc) {
    const entries = doc.entries;
    const settled = new Array(entries.length);
    let next = 0;
    const worker = async () => {
      for (;;) {
        const index = next++;
        if (index >= entries.length) return;
        const entry = entries[index];
        try {
          const file = path.join(directory(sessionId), entry.file);
          await noLinks(file, fs);
          const text = await fs.readFile(file, 'utf8');
          if (digest(text) !== entry.sha256) throw new Error('Contenido de checkpoint alterado.');
          const record = JSON.parse(text);
          if (record.path !== entry.path || record.groupId !== entry.groupId || record.groupNumber !== entry.groupNumber) throw new Error('Ruta fuera del conjunto registrado.');
          validImage(record);
          settled[index] = record;
        } catch (reason) {
          warn(logger, reason);
          settled[index] = { ...entry, missing: true };
        }
      }
    };
    const count = Math.min(LOAD_CONCURRENCY, entries.length);
    await Promise.all(Array.from({ length: count }, worker));
    return settled;
  }
  function ownerSessionId(exec) {
    let current = exec?.agent?.session;
    let id = exec?.agent?.id;
    const sessions = exec?.agent?.ctx?.get?.('sessions');
    const seen = new Set();
    while (current?.header?.parentSession && identifier(current.header.parentSession) && !seen.has(current.header.parentSession)) {
      seen.add(current.header.parentSession);
      id = current.header.parentSession;
      const parentSession = sessions?.get?.(id);
      if (!parentSession) break;
      current = parentSession;
    }
    return id;
  }
  function boundary(exec) {
    const ownerId = ownerSessionId(exec);
    const sessions = exec?.agent?.ctx?.get?.('sessions');
    const session = (ownerId && sessions?.get?.(ownerId)) || exec.agent?.session;
    // turn/start manda: un mensaje sintético en medio del turno no parte el grupo.
    // eventAt camina hacia atrás y se detiene en ese evento. El snapshot con
    // ventana acotada (MAX_SNAPSHOT_EVENTS) queda para sesiones sin eventAt.
    if (typeof session?.eventAt === 'function' && Number.isSafeInteger(session.seq)) {
      try {
        for (let seq = session.seq - 1; seq >= 0; seq--) {
          const event = session.eventAt(seq);
          if (!event) break;
          if (event.type === 'turn/start' && Number.isSafeInteger(event.seq)) return `turn:${event.seq}`;
        }
      } catch (error) { warn(logger, error); }
    } else if (typeof session?.snapshotEvents === 'function') {
      try {
        // Tope MAX_SNAPSHOT_EVENTS: solo se pide la ventana final del log y, si
        // el host devuelve más, se recorta a los últimos 2000 eventos con aviso
        // en español. Un turno más viejo que la ventana no se encuentra por esta
        // vía y cae a la agrupación por ventanas de 30s.
        const end = session.seq;
        const start = Number.isSafeInteger(end) ? Math.max(0, end - MAX_SNAPSHOT_EVENTS) : 0;
        const raw = session.snapshotEvents(start, end);
        const events = raw.length > MAX_SNAPSHOT_EVENTS ? raw.slice(raw.length - MAX_SNAPSHOT_EVENTS) : raw;
        if (events.length !== raw.length) warn(logger, new Error(`snapshotEvents devolvió ${raw.length} eventos; se usan solo los últimos ${MAX_SNAPSHOT_EVENTS} (tope MAX_SNAPSHOT_EVENTS).`));
        for (let i = events.length - 1; i >= 0; i--) {
          const event = events[i];
          if (event.type === 'turn/start' && Number.isSafeInteger(event.seq)) return `turn:${event.seq}`;
        }
      } catch (error) { warn(logger, error); }
    }
    const id = ownerId;
    const time = now();
    const previous = lastWindows.get(id);
    if (!previous || time - previous.at >= 30000 || time < previous.at) {
      lastWindows.set(id, { at: time, groupId: `window:${time}:${randomUUID()}` });
      warn(logger, new Error('Sin frontera de turno fiable; agrupación por ventanas de 30s.'));
    }
    return lastWindows.get(id).groupId;
  }
  // Directorio vigente de la sesión, según el proyector del host (mismo contrato que read/write).
  const projectedCwdOf = (agent) => {
    try {
      const value = workingDirectory?.(agent);
      return typeof value === 'string' && value !== '' ? value : undefined;
    } catch { return undefined; }
  };
  async function capture(exec) {
    const id = ownerSessionId(exec);
    return serial(id, async () => {
      const targets = resolveTargets(exec, projectedCwdOf(exec?.agent));
      if (!targets.length) return undefined;
      const doc = await manifest(id);
      const groupId = boundary(exec);
      const records = [];
      const written = [];
      try {
        // Una llamada office puede escribir varios archivos: un registro por archivo, mismo grupo.
        for (const fileTarget of targets) {
          const record = await captureRecord(exec, { fs, now, groupId, target: fileTarget });
          const previous = doc.entries.find(e => e.groupId === groupId);
          record.groupNumber = previous?.groupNumber ?? doc.nextGroup++;
          const file = `${doc.nextIndex++}-${digest(record.callId).slice(0, 32)}.json`;
          const text = JSON.stringify(record);
          const target = path.join(directory(id), file);
          await atomic(target, text);
          written.push(target);
          doc.entries.push({ file, sha256: digest(text), path: record.path, groupId, groupNumber: record.groupNumber, createdAt: record.createdAt, tooLarge: record.tooLarge === true });
          records.push(record);
        }
      } catch (error) {
        for (const target of written) { try { await fs.unlink(target); } catch (cleanupError) { if (cleanupError.code !== 'ENOENT') warn(logger, cleanupError); } }
        throw error;
      }
      const numbers = [...new Set(doc.entries.map(e => e.groupNumber))].sort((a, b) => b - a);
      const keep = new Set(numbers.slice(0, 100));
      const old = doc.entries.filter(e => !keep.has(e.groupNumber));
      doc.entries = doc.entries.filter(e => keep.has(e.groupNumber));
      try {
        await saveManifest(id, doc);
      } catch (error) {
        // El índice no se guardó: los registros recién escritos quedarían huérfanos y el manifiesto en
        // disco seguiría sin apuntar a ellos. Se deshacen para no acumular basura invisible.
        for (const target of written) { try { await fs.unlink(target); } catch (cleanupError) { if (cleanupError.code !== 'ENOENT') warn(logger, cleanupError); } }
        throw error;
      }
      for (const entry of old) {
        const target = path.join(directory(id), entry.file);
        await noLinks(target, fs);
        try { await fs.unlink(target); } catch (e) { if (e.code !== 'ENOENT') warn(logger, e); }
      }
      for (const record of records) if (record.tooLarge) warn(logger, new Error(`Archivo >10 MiB: ${record.path}`));
      return records[0];
    });
  }
  async function list(sessionId) {
    return serial(sessionId, async () => groupRecords(await load(sessionId, await manifest(sessionId))));
  }
  async function put(record, allowed, sessionId, agent) {
    if (!allowed.has(record.path)) throw new Error('Ruta fuera del conjunto registrado.');
    if (!allows(sessionId, record, agent)) throw new Error(`Ruta fuera del workspace: ${record.path}`);
    validImage(record);
    if (record.tooLarge || record.missing) throw new Error('Checkpoint no restaurable.');
    await noLinks(record.path, fs);
    if (record.absent) { try { await fs.unlink(record.path); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
    else await atomic(record.path, Buffer.from(record.contentBase64, 'base64'));
  }
  /**
   * Pila de redo: cada restauración apila el estado previo; `/rewind redo` desapila el último.
   * Formato en disco v2 `{ version: 2, stack: [...] }`; el archivo v1 viejo
   * `{ version: 1, records, groupNumber }` se lee como una pila de una sola entrada.
   */
  async function readRedoStack(sessionId, doc) {
    if (!doc.redoSha256) return [];
    const file = path.join(directory(sessionId), 'redo.json');
    await noLinks(file, fs);
    const text = await fs.readFile(file, 'utf8');
    if (digest(text) !== doc.redoSha256) throw new Error('Redo alterado; no se restauró ningún archivo.');
    const parsed = JSON.parse(text);
    if (parsed?.version === 1 && Array.isArray(parsed.records)) return [{ version: 1, records: parsed.records, groupNumber: parsed.groupNumber }];
    if (parsed?.version === 2 && Array.isArray(parsed.stack) && parsed.stack.every((entry) => entry && Array.isArray(entry.records))) return parsed.stack;
    throw new Error('Redo no válido.');
  }
  async function writeRedoStack(sessionId, doc, stack) {
    const file = path.join(directory(sessionId), 'redo.json');
    if (stack.length === 0) {
      delete doc.redoSha256;
      await saveManifest(sessionId, doc);
      try { await fs.unlink(file); } catch (error) { if (error.code !== 'ENOENT') warn(logger, error); }
      return;
    }
    const text = JSON.stringify({ version: 2, stack });
    await atomic(file, text);
    doc.redoSha256 = digest(text);
    await saveManifest(sessionId, doc);
  }
  const idle = agent => { if (agent?.status !== 'idle') throw new Error('Espera a que termine la respuesta actual.'); };
  async function restore(sessionId, selector, agent) {
    idle(agent);
    return serial(sessionId, async () => {
      idle(agent);
      const doc = await manifest(sessionId);
      const groups = groupRecords(await load(sessionId, doc));
      const group = selector === 'last' ? groups[0] : Number.isSafeInteger(selector) && selector > 0 ? groups.find(g => g.number === selector) : undefined;
      if (!group) throw new Error('Grupo de checkpoints no válido o fuera del conjunto registrado.');
      const allowed = new Set(doc.entries.map(e => e.path));
      // Fase 1 (antes): imagen previa de cada ruta distinta, en paralelo.
      const beforeTargets = [...new Set(group.records.map(r => r.path))];
      const beforeSettled = await Promise.allSettled(beforeTargets.map(async (target) => {
        if (!allows(sessionId, { path: target }, agent)) throw new Error(`Ruta fuera del workspace: ${target}`);
        const record = { path: target, ...await image(target, fs) };
        if (record.tooLarge) throw new Error('No se puede guardar redo de un archivo >10 MiB.');
        return record;
      }));
      const before = [], excluded = new Set(), notes = [];
      beforeSettled.forEach((result, index) => {
        if (result.status === 'fulfilled') before.push(result.value);
        else { excluded.add(beforeTargets[index]); notes.push(`${beforeTargets[index]}: no restaurado (${result.reason?.message ?? result.reason})`); }
      });
      idle(agent);
      // La pila conserva todas las restauraciones para que cada una se pueda deshacer. Un redo alterado
      // no frena restaurar: se avisa y se empieza una pila nueva.
      let stack;
      let pushedRedo = false;
      try { stack = await readRedoStack(sessionId, doc); } catch (error) { warn(logger, error); stack = []; }
      if (before.length > 0) {
        stack.push({ version: 2, records: before, groupNumber: group.number });
        await writeRedoStack(sessionId, doc, stack);
        pushedRedo = true;
      }
      // Fase 2 (restaurar): una tarea por ruta distinta en paralelo (allSettled);
      // dentro de cada ruta, orden inverso secuencial (el primero capturado queda
      // último y manda). idle() va entre fases, no entre archivos.
      idle(agent);
      const restored = new Set();
      const removed = new Set();
      const byPath = new Map();
      for (const record of group.records) {
        if (!byPath.has(record.path)) byPath.set(record.path, []);
        byPath.get(record.path).push(record);
      }
      const pathEntries = [...byPath.entries()];
      const settled = await Promise.allSettled(pathEntries.map(async ([target, records]) => {
        const pathNotes = [];
        let pathRestored = false;
        let lastAbsent;
        for (const record of records.toReversed()) {
          if (excluded.has(target)) continue;
          if (record.tooLarge || record.missing) { pathNotes.push(`${target}: no restaurado (${record.tooLarge ? '>10 MiB' : 'registro ausente/dañado'})`); continue; }
          try {
            await put(record, allowed, sessionId, agent);
            pathRestored = true;
            lastAbsent = record.absent === true;
          } catch (error) { pathNotes.push(`${target}: no restaurado (${error.message})`); }
        }
        return { target, pathNotes, pathRestored, lastAbsent };
      }));
      settled.forEach((result, index) => {
        const [target] = pathEntries[index];
        if (result.status === 'rejected') { notes.push(`${target}: no restaurado (${result.reason?.message ?? result.reason})`); return; }
        const { pathNotes, pathRestored, lastAbsent } = result.value;
        notes.push(...pathNotes);
        if (pathRestored) {
          restored.add(target);
          if (lastAbsent) removed.add(target); else removed.delete(target);
        }
      });
      if (pushedRedo && restored.size === 0) {
        stack.pop();
        await writeRedoStack(sessionId, doc, stack);
      }
      // Qué se tocó, con rutas relativas a la carpeta del chat y marcando los archivos que se borraron
      // (los había creado ese turno); y qué cambios posteriores sobre esos archivos se perdieron.
      const cwd = agent?.session?.header?.cwd;
      const names = [...restored].map((target) => `${shown(target, cwd)}${removed.has(target) ? ' (borrado: lo creó ese turno)' : ''}`);
      const later = laterChanges(groups, group);
      const overwritten = [...restored].filter((target) => later.has(target)).map((target) => `${shown(target, cwd)} (${[...later.get(target)].sort((a, b) => a - b).map((n) => `#${n}`).join(', ')})`);
      if (overwritten.length) notes.push(`También se perdieron cambios posteriores en: ${overwritten.join(', ')}.`);
      if (restored.size) notes.push('Para deshacerlo: /rewind redo.');
      return { kind: 'success', text: `Rewind #${group.number}: ${plural(restored.size, 'archivo restaurado', 'archivos restaurados')}${restored.size ? ': ' + names.join(', ') : ''}.${notes.length ? '\n' + notes.join('\n') : ''}` };
    });
  }
  async function redo(sessionId, agent) {
    idle(agent);
    return serial(sessionId, async () => {
      idle(agent);
      const doc = await manifest(sessionId);
      const stack = await readRedoStack(sessionId, doc);
      if (stack.length === 0) throw new Error('No hay rewind para rehacer.');
      const entry = stack.pop();
      const allowed = new Set(doc.entries.map(e => e.path));
      // Todo se valida antes de tocar un archivo; si algo no pasa, la entrada vuelve a la pila.
      try {
        for (const record of entry.records) { if (!allowed.has(record.path)) throw new Error('Ruta fuera del conjunto registrado.'); validImage(record); }
      } catch (error) { stack.push(entry); await writeRedoStack(sessionId, doc, stack); throw error; }
      // Una tarea por ruta distinta en paralelo (allSettled); dentro de cada
      // ruta, orden inverso secuencial. idle() va entre fases, no entre archivos.
      idle(agent);
      const failures = [], restored = [];
      const byPath = new Map();
      for (const record of entry.records) {
        if (!byPath.has(record.path)) byPath.set(record.path, []);
        byPath.get(record.path).push(record);
      }
      const pathEntries = [...byPath.entries()];
      const settled = await Promise.allSettled(pathEntries.map(async ([target, records]) => {
        const pathFailures = [], pathRestored = [];
        for (const record of records.toReversed()) {
          try { await put(record, allowed, sessionId, agent); pathRestored.push(target); }
          catch (error) { pathFailures.push(`${target}: no restaurado (${error.message})`); }
        }
        return { pathFailures, pathRestored };
      }));
      settled.forEach((result, index) => {
        const [target] = pathEntries[index];
        if (result.status === 'rejected') { failures.push(`${target}: no restaurado (${result.reason?.message ?? result.reason})`); return; }
        failures.push(...result.value.pathFailures);
        restored.push(...result.value.pathRestored);
      });
      // Si algo falló, la entrada vuelve a la pila para poder reintentarla; si todo anduvo, se
      // guarda el resto (o se borra el archivo cuando la pila queda vacía).
      if (failures.length) stack.push(entry);
      await writeRedoStack(sessionId, doc, stack);
      const left = stack.length ? ` Quedan ${plural(stack.length, 'restauración', 'restauraciones')} más para deshacer con /rewind redo.` : '';
      return { kind: 'success', text: `Redo: ${plural(restored.length, 'archivo restaurado', 'archivos restaurados')}${restored.length ? ': ' + restored.map((target) => shown(target, agent?.session?.header?.cwd)).join(', ') : ''}.${failures.length ? '\n' + failures.join('\n') : ''}${left}` };
    });
  }
  async function command({ agent, rawInput = '', signal }) {
    try {
      const input = String(rawInput ?? '').trim();
      if (!input) {
        const groups = await list(agent.id);
        const text = formatList(groups, now(), agent.session?.header?.cwd);
        return { kind: 'success', text: groups.length ? `${text}\n${LIST_HINT}` : text };
      }
      if (input === 'redo') return await redo(agent.id, agent);
      // Confirmación textual (sin pestaña): `/rewind <n> confirmo` es la única vía sin userQuestions;
      // un `/rewind <n>` o `/rewind last` seco ya no restaura, solo muestra la vista previa.
      const textual = /^(last|[1-9]\d*)\s+confirmo$/iu.exec(input);
      let selector;
      if (textual) selector = textual[1].toLowerCase() === 'last' ? 'last' : Number(textual[1]);
      else if (input === 'last') selector = 'last';
      else if (/^[1-9]\d*$/.test(input)) selector = Number(input);
      if (selector !== undefined) {
        idle(agent);
        if (textual) return await restore(agent.id, selector, agent);
        const groups = await list(agent.id);
        const group = selector === 'last' ? groups[0] : groups.find((g) => g.number === selector);
        if (!group) throw new Error(groups.length ? `No hay un checkpoint #${selector}. Mira la lista con /rewind.` : 'Sin checkpoints.');
        const preview = formatPreview(group, groups, agent.session?.header?.cwd);
        let confirmation = null;
        if (typeof ask === 'function') {
          try { confirmation = await ask(agent, preview, { signal }); }
          catch (error) { confirmation = { confirmed: false, outcome: 'error', detail: error?.message ?? String(error) }; }
        }
        if (confirmation?.confirmed === true) return await restore(agent.id, selector, agent);
        if (!confirmation || confirmation.outcome === 'no-service') {
          return { kind: 'success', text: `${preview}\n\nNo restauré nada: no hay pestaña de confirmación en este perfil. Si igual quieres restaurar, escribe de nuevo /rewind ${group.number} confirmo (o /rewind last confirmo para el más reciente).` };
        }
        const reason = confirmation.outcome === 'cancelled' ? 'Cancelaste la restauración; no se tocó nada.' : `No restauré nada: ${confirmation.detail}.`;
        return { kind: 'success', text: `${preview}\n\n${reason}` };
      }
      const preview = /^(?:ver|preview|mostrar)\s+(last|[1-9]\d*)$/u.exec(input);
      if (preview) {
        const groups = await list(agent.id);
        const group = preview[1] === 'last' ? groups[0] : groups.find((g) => g.number === Number(preview[1]));
        if (!group) throw new Error(groups.length ? `No hay un checkpoint #${preview[1]}. Mira la lista con /rewind.` : 'Sin checkpoints.');
        return { kind: 'success', text: formatPreview(group, groups, agent.session?.header?.cwd) };
      }
      throw new Error(USAGE);
    } catch (error) { return { kind: 'error', text: error.message }; }
  }
  async function preExecute(exec, next) {
    if (MUTATORS.has(exec?.name) || isOfficeTool(exec?.name) || isPatchTool(exec?.name)) {
      try { await capture(exec); } catch (error) { warn(logger, error); }
    }
    return next();
  }
  return { capture, list, restoreGroup: restore, redoLast: redo, command, preExecute, setSessionCwd: (fn) => { sessionCwd = fn; }, setWorkingDirectory: (fn) => { workingDirectory = fn; } };
}

export const restoreGroup = (store, sessionId, selector, agent) => store.restoreGroup(sessionId, selector, agent);
export const redoLast = (store, sessionId, agent) => store.redoLast(sessionId, agent);
export function apply(ctx) {
  const getUserQuestions = () => { try { return ctx.get('userQuestions'); } catch { return undefined; } };
  const checkpoints = createCheckpoints({
    logger: ctx.logger,
    // Patrón /restart: la pregunta sale por el servicio del host con la vista previa como detalle.
    // Si el host no lo expone, el comando usa la vía textual (`confirmo`) y nunca restaura en seco.
    ask: (agent, preview, options) => askRewindConfirmation(getUserQuestions(), agent, preview, options),
  });
  // El cwd de la sesión acota dónde puede escribir una restauración. Sin el servicio de sesiones sólo
  // queda el temporal como raíz permitida: se restaura menos, nunca más.
  checkpoints.setSessionCwd((sessionId) => {
    try { return ctx.get('sessions')?.get?.(sessionId)?.header?.cwd; } catch { return undefined; }
  });
  // El directorio vigente lo publica el host en el servicio `workingDirectory`: es el mismo que usan
  // read/write, así que una edición hecha después de `working_directory cd` queda en el checkpoint.
  checkpoints.setWorkingDirectory((agent) => projectedCwd(ctx, { agent }));
  ctx.on('tools/pre-execute', checkpoints.preExecute);
  ctx.effect(() => {
    // El host guarda un comando por nombre: si otro plugin ya registró `/rewind`, `register` lanza y el
    // efecto se pierde sin decir por qué. Se consulta antes y el fallo se avisa por el log.
    let taken = false;
    try { taken = ctx.commands?.find?.(undefined, 'rewind') !== undefined; } catch { taken = false; }
    if (taken) {
      try { ctx.logger?.warn?.('checkpoints: ya hay un comando /rewind registrado; no se reemplaza'); } catch { /* sin logger */ }
      return () => {};
    }
    try {
      const dispose = ctx.commands.register({
        name: 'rewind',
        description: 'Listar o restaurar cambios de archivos por turno (restaurar pide confirmación)',
        input: { hint: '[ver <n>|last|<n>|<n> confirmo|redo]' },
        handler: checkpoints.command,
      });
      // Los efectos exigen un disposer: si `register` devolviera otra cosa, el desmontaje del plugin
      // dejaría el comando registrado.
      return typeof dispose === 'function' ? dispose : () => {};
    } catch (error) {
      try { ctx.logger?.warn?.(`checkpoints: no se pudo registrar el comando /rewind (${error?.message ?? error})`); } catch { /* sin logger */ }
      return () => {};
    }
  });
  return checkpoints;
}
