// Carencias de herramientas: lo que un agente no pudo usar o le faltó, en un JSONL por home
// (`<DSH_HOME>/tool-gaps/entries.jsonl`). Lo llenan la captura automática (fallos y denegaciones) y la
// herramienta report_tool_gap. Nunca guarda parámetros completos: solo texto de una línea, redactado.
// Cada alta es una línea nueva; una línea posterior con el mismo `id` es una actualización (el contador
// de un duplicado, una resolución) y la compactación deja una sola por entrada.
import { appendFile, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';

export const HOME_DIR_NAME = 'tool-gaps';
export const FILE_NAME = 'entries.jsonl';

export const KINDS = Object.freeze(['failure', 'denied', 'missing', 'unclear', 'slow', 'blocked', 'custom']);
export const SEVERITIES = Object.freeze(['low', 'medium', 'high']);
/** Vocabulario de report_tool_gap → el del almacén: el modelo de datos tiene siete tipos y no cambia. */
export const REPORT_KIND_ALIASES = Object.freeze({ broken: 'failure', wanted: 'custom' });
export const normalizeGapKind = kind => Object.hasOwn(REPORT_KIND_ALIASES, kind) ? REPORT_KIND_ALIASES[kind] : kind;
export const DEDUPE_WINDOW_MS = 30 * 60 * 1000;
export const MAX_ENTRIES = 2000;
export const KEEP_OPEN_ENTRIES = 500;
export const KEEP_RESOLVED_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_SUMMARY_CHARS = 300;
export const MAX_DETAIL_CHARS = 2000;
export const MAX_WANTED_CHARS = 500;

const ANSI = /\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)|\u001B\[[0-?]*[ -/]*[@-~]|\u001B[@-Z\\-_]/gu;
// Mismo criterio que el redactor de subagentes del perfil (SECRET_PATTERNS de lib/lifecycle.js): claves
// con forma conocida y claves genéricas `token=…` / `"api_key": "…"` con valor de 8 caracteres o más.
const SECRET_PATTERNS = [
  /\bsk-ant-[A-Za-z0-9_-]{8,}\b/gu,
  /\bsk-[A-Za-z0-9_-]{16,}\b/gu,
  /\bAIza[0-9A-Za-z_-]{20,}\b/gu,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/gu,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/gu,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}\b/gu,
  /\bAKIA[0-9A-Z]{16}\b/gu,
  /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}\b/giu,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/gu,
  /((?:access_token|refresh_token|api_key|apikey|client_secret)\s*[=:]\s*)([^\s&"']+)/giu,
  /(\b(?:[A-Za-z0-9]+[_-])*(?:token|secret|password|passwd|api[_-]?key)["']?\s*[=:]\s*["']?)([^\s&"',;]{8,})/giu,
];

/** Quita escapes de terminal y tapa claves con forma conocida. Texto vacío si no es un string. */
export function redactSecrets(value) {
  if (typeof value !== 'string' || value === '') return '';
  let text = value.replace(ANSI, '');
  for (const pattern of SECRET_PATTERNS) {
    text = text.replace(pattern, (_match, prefix) => (typeof prefix === 'string' ? `${prefix}[oculto]` : '[oculto]'));
  }
  return text;
}

/** Texto de una línea, redactado y recortado: lo que se guarda en `summary` y en el detalle de la captura. */
export function cleanLine(value, max = MAX_SUMMARY_CHARS) {
  const first = redactSecrets(typeof value === 'string' ? value : String(value ?? ''))
    .replace(/\s+/gu, ' ')
    .trim();
  return first.length > max ? `${first.slice(0, Math.max(1, max - 1))}…` : first;
}

/** Texto de varias líneas, redactado, sin líneas en blanco de más y con tope. */
export function cleanText(value, max = MAX_DETAIL_CHARS) {
  const text = redactSecrets(typeof value === 'string' ? value : String(value ?? ''))
    .replace(/\r\n?/gu, '\n')
    .replace(/[ \t]+$/gmu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .trim();
  return text.length > max ? `${text.slice(0, Math.max(1, max - 1))}…` : text;
}

/** Clave de agrupación de los duplicados: minúsculas, sin espacios de más y sin puntuación final. */
export function normalizeSummary(summary) {
  return cleanLine(summary, 160).toLowerCase().replace(/[\s.;,:¡!¿?]+$/u, '');
}

/** `<DSH_HOME>`: el que se pase, el del proceso o el del host por defecto (`~/.dsh`). */
export function resolveHome(home = undefined, env = process.env) {
  if (typeof home === 'string' && home.trim() !== '') return path.resolve(home);
  if (typeof env?.DSH_HOME === 'string' && env.DSH_HOME.trim() !== '') return path.resolve(env.DSH_HOME);
  return path.join(homedir(), '.dsh');
}

export function gapFilePath(home = resolveHome()) {
  return path.join(home, HOME_DIR_NAME, FILE_NAME);
}

/** dd/mm/aaaa hh:mm en hora local. */
export function stamp(ms) {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) return '';
  const pad = (value) => String(value).padStart(2, '0');
  return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

const KEEP_FIELDS = ['id', 'at', 'lastAt', 'source', 'kind', 'tool', 'severity', 'summary', 'detail', 'wanted',
  'sessionId', 'agentId', 'agentName', 'model', 'count', 'resolvedAt', 'resolution'];

/** Cuerpo de una entrada sin campos vacíos ni desconocidos. */
function tidy(record) {
  const out = {};
  for (const field of KEEP_FIELDS) {
    const value = record[field];
    if (value === undefined || value === null || value === '') continue;
    out[field] = value;
  }
  return out;
}

/**
 * Entradas de un JSONL, tolerando líneas dañadas: la que no es JSON o no trae `id` se ignora y el resto
 * sigue. Una línea posterior con el mismo `id` actualiza la anterior, y `deletedAt` la da de baja.
 */
export function parseEntries(text) {
  const byId = new Map();
  for (const line of String(text ?? '').split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '') continue;
    let raw;
    try { raw = JSON.parse(trimmed); } catch { continue; }
    if (raw === null || typeof raw !== 'object' || typeof raw.id !== 'string' || raw.id === '') continue;
    if (typeof raw.deletedAt === 'string') { byId.delete(raw.id); continue; }
    const previous = byId.get(raw.id);
    byId.set(raw.id, tidy(previous === undefined ? raw : { ...previous, ...raw, id: raw.id }));
  }
  return [...byId.values()];
}

/** Momento de la última aparición de una entrada. */
export function lastSeen(entry) {
  const at = Date.parse(entry.lastAt ?? entry.at ?? '');
  return Number.isFinite(at) ? at : 0;
}

function sortRecent(entries) {
  // Mismo milisegundo: desempata la posición (la última registrada primero); el sufijo del id es aleatorio.
  const indexed = entries.map((entry, index) => ({ entry, index }));
  indexed.sort((a, b) => lastSeen(b.entry) - lastSeen(a.entry) || b.index - a.index);
  return indexed.map((item) => item.entry);
}

function newId(ms) {
  const random = Math.random().toString(36).slice(2, 10);
  return `gap-${Math.max(0, ms).toString(36)}-${random}`;
}

/**
 * @param {{ home?: string, now?: () => number, logger?: any, env?: NodeJS.ProcessEnv, readText?: (file: string) => Promise<string> }} [options]
 *   `home` es el `<DSH_HOME>` inyectable; sin él se usa el del proceso y después el del host.
 */
export function createToolGapStore(options = {}) {
  const home = resolveHome(options.home, options.env);
  const file = gapFilePath(home);
  const now = typeof options.now === 'function' ? options.now : Date.now;
  const logger = options.logger;
  const readText = options.readText ?? (file => readFile(file, 'utf8'));
  let cache = { key: '', entries: [] };
  // Si el archivo quedó sin salto final (un corte a mitad de línea), el próximo alta lo cierra primero:
  // si no, la línea nueva se pegaría a la última y las dos se perderían al leer.
  let tail = '';
  // Un solo turno de escritura por proceso: el candado evita dos compactaciones a la vez.
  let queue = Promise.resolve();

  const warn = (message) => { try { logger?.warn?.(`tool-gaps: ${message}`); } catch { /* sin logger */ } };

  function withLock(task) {
    const run = queue.then(task, task);
    queue = run.then(() => undefined, () => undefined);
    return run;
  }

  async function sizeOf() {
    try { return (await stat(file)).size; } catch { return 0; }
  }

  let loading;
  function load() {
    loading ??= loadFromDisk().finally(() => { loading = undefined; });
    return loading;
  }

  async function loadFromDisk() {
    let info;
    try {
      info = await stat(file);
    } catch (error) {
      if (error?.code !== 'ENOENT') warn(`no se pudo leer ${file}: ${error?.message ?? error}`);
      cache = { key: '', entries: [] };
      tail = '';
      return [];
    }
    const key = `${info.size}:${info.mtimeMs}`;
    if (cache.key === key) return cache.entries;
    let text = '';
    try { text = await readText(file); } catch (error) {
      warn(`no se pudo leer ${file}: ${error?.message ?? error}`);
      return cache.entries;
    }
    const entries = parseEntries(text);
    tail = text.slice(-1);
    cache = { key, entries };
    return entries;
  }

  /** Deja el archivo con una línea por entrada (y con las bajas fuera) sin perder lo recién escrito. */
  async function rewrite(entries) {
    await mkdir(path.dirname(file), { recursive: true });
    const text = entries.map((entry) => `${JSON.stringify(entry)}\n`).join('');
    const temporary = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    await writeFile(temporary, text, 'utf8');
    await rename(temporary, file);
    tail = text.slice(-1);
    cache = { key: '', entries };
    return text.length;
  }

  /** Qué se conserva al compactar: las no resueltas más recientes y lo resuelto de los últimos 7 días. */
  function keptByPolicy(entries) {
    const reference = now();
    const open = sortRecent(entries.filter((entry) => entry.resolvedAt === undefined || entry.resolvedAt === null));
    const kept = open.slice(0, KEEP_OPEN_ENTRIES);
    for (const entry of entries) {
      if (entry.resolvedAt === undefined || entry.resolvedAt === null) continue;
      const resolvedAt = Date.parse(entry.resolvedAt);
      if (Number.isFinite(resolvedAt) && reference - resolvedAt <= KEEP_RESOLVED_MS) kept.push(entry);
    }
    return sortRecent(kept);
  }

  /** Compacta y, si todavía no cabe en el tope duro, suelta las no resueltas más viejas. */
  async function compactNow() {
    const entries = await load();
    let kept = keptByPolicy(entries);
    let bytes = kept.reduce((sum, entry) => sum + Buffer.byteLength(`${JSON.stringify(entry)}\n`, 'utf8'), 0);
    while (bytes > MAX_FILE_BYTES && kept.length > 0) {
      const oldest = kept[kept.length - 1];
      kept = kept.slice(0, -1);
      bytes -= Buffer.byteLength(`${JSON.stringify(oldest)}\n`, 'utf8');
    }
    const dropped = entries.length - kept.length;
    await rewrite(kept);
    return { kept: kept.length, dropped };
  }

  async function append(records) {
    await mkdir(path.dirname(file), { recursive: true });
    const text = records.map((record) => `${JSON.stringify(record)}\n`).join('');
    const bytes = Buffer.byteLength(text, 'utf8');
    const entries = await load();
    if (entries.length >= MAX_ENTRIES || (await sizeOf()) + bytes > MAX_FILE_BYTES) await compactNow();
    const prefix = tail !== '' && tail !== '\n' ? '\n' : '';
    await appendFile(file, `${prefix}${text}`, 'utf8');
    // La caché se invalida sin adivinar tamaños: la próxima lectura ve lo recién escrito y las bajas.
    tail = '\n';
    cache = { key: '', entries: [] };
  }

  function build(fields) {
    const at = new Date(now()).toISOString();
    const requested = typeof fields.kind === 'string' ? fields.kind.trim().toLowerCase() : '';
    const kind = REPORT_KIND_ALIASES[requested] ?? (KINDS.includes(requested) ? requested : '');
    if (kind === '') throw new Error(`kind debe ser uno de: ${Object.keys(REPORT_KIND_ALIASES).join(', ')}, ${KINDS.join(', ')}.`);
    const summary = cleanLine(fields.summary, MAX_SUMMARY_CHARS);
    if (summary === '') throw new Error('summary es obligatorio: una línea con lo que no se pudo hacer.');
    const severity = SEVERITIES.includes(fields.severity) ? fields.severity : 'medium';
    const entry = {
      id: newId(now()),
      at,
      lastAt: at,
      source: fields.source === 'auto' ? 'auto' : 'agent',
      kind,
      severity,
      summary,
      count: 1,
    };
    const tool = cleanLine(fields.tool, 60);
    if (tool !== '') entry.tool = tool;
    const detail = cleanText(fields.detail);
    if (detail !== '') entry.detail = detail;
    const wanted = cleanText(fields.wanted, MAX_WANTED_CHARS);
    if (wanted !== '') entry.wanted = wanted;
    for (const field of ['sessionId', 'agentId', 'agentName', 'model']) {
      const value = fields[field];
      if (typeof value === 'string' && value.trim() !== '') entry[field] = cleanLine(value, 120);
    }
    return entry;
  }

  function twinOf(entries, entry) {
    const key = normalizeSummary(entry.summary);
    const tool = entry.tool ?? '';
    const reference = now();
    // La procedencia forma parte del duplicado: una carencia igual en otra sesión, agente o
    // modelo no es la misma entrada y no debe perder su alcance al fusionarse.
    const provenance = [entry.sessionId ?? '', entry.agentId ?? '', entry.model ?? ''].join('\u0000');
    return entries.find((candidate) => candidate.id !== entry.id
      && candidate.kind === entry.kind
      && (candidate.tool ?? '') === tool
      && [candidate.sessionId ?? '', candidate.agentId ?? '', candidate.model ?? ''].join('\u0000') === provenance
      && normalizeSummary(candidate.summary) === key
      && reference - lastSeen(candidate) <= DEDUPE_WINDOW_MS);
  }

  /** Alta con deduplicación: misma herramienta, tipo y resumen dentro de 30 min suma en vez de duplicar. */
  async function record(fields = {}) {
    return withLock(async () => {
      const entry = build(fields);
      const twin = twinOf(await load(), entry);
      if (twin === undefined) {
        await append([entry]);
        return { ok: true, entry, duplicate: false };
      }
      // Una carencia que vuelve después de marcarla resuelta se reabre: el problema sigue ahí.
      const updated = { ...twin, lastAt: entry.at, count: (Number(twin.count) || 1) + 1, resolvedAt: null, resolution: null };
      await append([updated]);
      return { ok: true, entry: tidy(updated), duplicate: true };
    });
  }

  async function list(filter = {}) {
    const entries = await load();
    const query = typeof filter.query === 'string' ? filter.query.trim().toLowerCase() : '';
    const kind = typeof filter.kind === 'string' ? normalizeGapKind(filter.kind) : '';
    const filtered = entries.filter((entry) => {
      if (filter.open === true && entry.resolvedAt) return false;
      if (filter.resolved === true && !entry.resolvedAt) return false;
      if (typeof filter.tool === 'string' && filter.tool !== '' && (entry.tool ?? '') !== filter.tool) return false;
      if (kind !== '' && entry.kind !== kind) return false;
      if (query !== '') {
        const haystack = [entry.summary, entry.detail, entry.wanted, entry.tool, entry.kind, entry.model].join(' ').toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });
    const sorted = sortRecent(filtered);
    const limit = Number.isInteger(filter.limit) && filter.limit > 0 ? filter.limit : sorted.length;
    return sorted.slice(0, limit);
  }

  async function resolve(id, note = undefined) {
    return withLock(async () => {
      const entries = await load();
      const entry = entries.find((candidate) => candidate.id === id);
      if (entry === undefined) return undefined;
      const resolution = cleanText(typeof note === 'string' ? note : '', 400);
      const updated = tidy({ ...entry, resolvedAt: new Date(now()).toISOString(), ...(resolution === '' ? {} : { resolution }) });
      await append([updated]);
      return updated;
    });
  }

  async function remove(id) {
    return withLock(async () => {
      const entries = await load();
      if (!entries.some((entry) => entry.id === id)) return false;
      await append([{ id, deletedAt: new Date(now()).toISOString() }]);
      return true;
    });
  }

  /** Borra las resueltas de una vez (compactando el archivo, no acumulando bajas). */
  async function clearResolved() {
    return withLock(async () => {
      const entries = await load();
      const open = entries.filter((entry) => !entry.resolvedAt);
      const removed = entries.length - open.length;
      if (removed > 0) await rewrite(sortRecent(open));
      return removed;
    });
  }

  async function stats() {
    const entries = await load();
    const bySeverity = { low: 0, medium: 0, high: 0 };
    const byKind = {};
    const byTool = new Map();
    let open = 0;
    for (const entry of entries) {
      if (entry.resolvedAt) continue;
      open++;
      bySeverity[entry.severity] = (bySeverity[entry.severity] ?? 0) + 1;
      byKind[entry.kind] = (byKind[entry.kind] ?? 0) + 1;
      const tool = entry.tool ?? '';
      const current = byTool.get(tool) ?? { tool, total: 0, lastAt: '' };
      current.total++;
      if (lastSeen(entry) > Date.parse(current.lastAt || '') || current.lastAt === '') current.lastAt = entry.lastAt ?? entry.at ?? '';
      byTool.set(tool, current);
    }
    return {
      total: entries.length,
      open,
      resolved: entries.length - open,
      bySeverity,
      byKind,
      byTool: [...byTool.values()].sort((a, b) => b.total - a.total || a.tool.localeCompare(b.tool)),
    };
  }

  /** Markdown listo para un pedido de mejora: una sección por herramienta con los resúmenes y el pedido. */
  async function report(filter = { open: true }) {
    const entries = await list(filter);
    const openCount = entries.filter((entry) => !entry.resolvedAt).length;
    const header = [
      '# Carencias de herramientas',
      '',
      `${openCount} ${openCount === 1 ? 'carencia abierta' : 'carencias abiertas'} · ${entries.length} ${entries.length === 1 ? 'entrada' : 'entradas'} · ${stamp(now())}`,
      '',
      'Lo registraron los agentes de CLDESH: fallos y permisos denegados de forma automática, y lo que',
      'contaron con report_tool_gap. Los textos están redactados; no hay parámetros ni claves.',
      '',
    ];
    if (entries.length === 0) return [...header, 'Todavía no hay carencias registradas.', ''].join('\n');
    const groups = new Map();
    for (const entry of entries) {
      const tool = entry.tool ?? '';
      const group = groups.get(tool) ?? [];
      group.push(entry);
      groups.set(tool, group);
    }
    const sections = [...groups.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .map(([tool, group]) => {
        const lines = [`## ${tool === '' ? 'Sin herramienta concreta' : tool}`, ''];
        for (const entry of group) {
          const times = (Number(entry.count) || 1) > 1 ? ` (${entry.count} veces)` : '';
          const state = entry.resolvedAt ? ` · resuelta el ${stamp(Date.parse(entry.resolvedAt))}` : '';
          lines.push(`- **${LABELS[entry.kind] ?? entry.kind}**${times} · ${stamp(lastSeen(entry))}${state}: ${entry.summary}`);
          if (entry.detail) lines.push(`  ${entry.detail.replace(/\n+/gu, ' ').slice(0, 400)}`);
          if (entry.wanted) lines.push(`  - Habría servido: ${entry.wanted.replace(/\n+/gu, ' ')}`);
        }
        const wanted = group.filter((entry) => entry.wanted);
        if (wanted.length > 0) {
          const counts = new Map();
          for (const entry of wanted) counts.set(entry.wanted, (counts.get(entry.wanted) ?? 0) + (Number(entry.count) || 1));
          const top = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
          lines.push('', `Pedido más repetido: «${top[0].replace(/\n+/gu, ' ')}» (${top[1]}).`);
        }
        lines.push('');
        return lines.join('\n');
      });
    return [...header, ...sections].join('\n');
  }

  return { home, file, record, list, resolve, remove, clearResolved, compact: compactNow, stats, report };
}

/** Etiquetas en español del tipo de carencia (las usan el informe, el comando y el panel). */
export const LABELS = Object.freeze({
  failure: 'Fallo',
  denied: 'Denegada',
  missing: 'Falta la herramienta',
  unclear: 'Poco clara',
  slow: 'Lenta',
  blocked: 'Bloqueada',
  custom: 'Pedido',
});

const SHARED = new Map();

/**
 * Una instancia por home y proceso, para que la captura, report_tool_gap y el panel compartan el candado
 * de escritura. No se publica como servicio: `dsh-extra-tools` se monta dentro del preset y el registro de
 * presets rechaza un `provide()` nuevo que no declare su realm aislado.
 */
export function sharedToolGapStore(options = {}) {
  const home = resolveHome(options.home, options.env);
  const key = process.platform === 'win32' ? home.toLowerCase() : home;
  const existing = SHARED.get(key);
  if (existing !== undefined) return existing;
  const store = createToolGapStore({ ...options, home });
  SHARED.set(key, store);
  return store;
}
