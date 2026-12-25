// Panel «Shells y trabajos»: las shells persistentes (PTY) y los trabajos en segundo plano de un chat en
// una sola vista, con su estado, su salida y cómo detenerlos. Es la misma información que `/jobs` y
// `/jobs shells`, servida por RPC para la pestaña del panel derecho (lib/client.js).
// Leer la salida no consume nada: los trabajos se leen con `readAt` (no mueve el cursor del modelo) y las
// shells con `terminals.read`, que pagina el scrollback retenido.
import path from 'node:path';
import { createHash } from 'node:crypto';
import { jobAliases, KILL_REASON, readTail } from './jobs-shared.js';
import { findTerminals, hasPublishedTerminals } from './terminal-registry.js';
import { cleanLine } from './tool-gaps.js';
import { createRouteFetch as createSharedRouteFetch, registerRoutes as registerSharedRoutes } from '../../dsh-rpc-shared/transport.js';

export const ROUTE_PREFIX = '/api/dsh-extra-tools/jobs/';
export const RPC_METHOD_PREFIX = 'dsh-extra-tools/jobs/';
export const ENDPOINTS = Object.freeze(['overview', 'output', 'stop']);
export const SHELL_CLOSE_REASON = 'cerrada por la persona desde el panel de shells';
/** Caracteres de salida que devuelve `output` (el final, donde suelen estar los errores). */
export const PANEL_OUTPUT_CHARS = 12000;
/** Líneas de scrollback que se piden a una shell. */
export const SHELL_OUTPUT_LINES = 400;
export const MAX_ITEMS = 50;

const LIVE_JOB = new Set(['running', 'stopping']);
const SESSION_ID = /^[A-Za-z0-9_.:-]{1,200}$/u;
const ITEM_ID = /^[A-Za-z0-9_.:-]{1,200}$/u;

// La PTY de pwsh trae en su historial el preámbulo que le inyecta el host (UTF-8 y el prompt con marcas de
// integración `ESC ] 133`), repetido en cada reinicio, y secuencias de escape de terminal. Para la persona
// es ruido: se quitan esas líneas y los escapes; la salida de los comandos queda igual.
const ESCAPES = /\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)|\u001B\[[0-?]*[ -/]*[@-~]|\u001B[@-Z\\-_]/gu;
const PREAMBLE = [
  /^\s*(?:PS [^>]*>\s*)?\$PSDefaultParameterValues\[/u,
  /\[Console\]::OutputEncoding\s*=/u,
  /^\s*'?\$OutputEncoding\s*=/u,
  /function prompt\s*\{/u,
  /\[char\]27\s*\+\s*'\]133;/u,
  /^\s*\[int\]\$LASTEXITCODE\s*\+/u,
  /^\s*\}\s*$/u,
];
// Solo se descarta un bloque reconocible del preámbulo del host, no una línea suelta:
// `function prompt {` o `}` pueden ser salida legítima de un script.
// Los tres primeros (UTF-8 del host) son inequívocos y se descartan siempre, aunque el bloque esté
// cortado. `function prompt {` y el cierre sí pueden ser salida legítima: sólo se quitan si forman
// el bloque reconocible del prompt del host.
const PREAMBLE_ALWAYS = PREAMBLE.slice(0, 3);
const PREAMBLE_BLOCK = PREAMBLE[3];
const PREAMBLE_CLOSE = PREAMBLE[6];
const PREAMBLE_PROOF = /\[char\]27|\[int\]\$LASTEXITCODE|\[Console\]::Write/u;

// Cada `pwsh` del agente viaja envuelto (dsh-tool-pwsh-persistent `wrapCommand`): eco de
// `Write-Output '<START>'; … Invoke-Expression "<comando escapado>" … Write-Output ('<END>' + $__s)`, la
// salida y una línea `<END>:<código>`. Del eco se recupera el comando original para mostrar `> comando`.
const ECHO_START = "Write-Output '__DSH_PERSISTENT_PWSH_START_";
const ECHO_END = "Write-Output ('__DSH_PERSISTENT_PWSH_END_";
const START_LINE = /^__DSH_PERSISTENT_PWSH_START_[0-9a-f-]+__\s*$/u;
const END_LINE = /^__DSH_PERSISTENT_PWSH_END_[0-9a-f-]+:(\d+)\s*$/u;
// Lo que `dsh-extra-tools/pwsh` antepone y agrega a cada comando (UTF-8 y la pista `[cwd: …]`).
const OWN_PREFIX = /^\$PSDefaultParameterValues\['Get-Content:Encoding'\][\s\S]*?Remove-Item Env:FORCE_COLOR -ErrorAction SilentlyContinue; /u;
const OWN_SUFFIX = /\nif \(\$PWD\.ProviderPath\.TrimEnd\('\\{1,2}'\) -ne '[^']*'\) \{ "\[cwd: \$\(\$PWD\.ProviderPath\)\]" \}\s*$/u;

/** Deshace el escape de `quoteForPwsh` del host (backtick + n, e, $, comillas, backtick). */
function unquotePwsh(body) {
  const map = { n: '\n', e: '\u001B', $: '$', '"': '"', '`': '`' };
  let out = '';
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '`' && i + 1 < body.length) { out += map[body[i + 1]] ?? body[i + 1]; i++; } else out += body[i];
  }
  return out;
}

/** Comando que escribió el agente, a partir del eco del envoltorio (o `undefined`). */
export function commandFromEcho(echo) {
  const from = echo.lastIndexOf(ECHO_START);
  const match = /Invoke-Expression "((?:`[\s\S]|[^"`])*)"/u.exec(from < 0 ? echo : echo.slice(from));
  if (!match) return undefined;
  return unquotePwsh(match[1]).replace(OWN_PREFIX, '').replace(OWN_SUFFIX, '').trim();
}

/** Historial de una shell sin escapes de terminal, sin el preámbulo del host y con cada comando legible. */
export function cleanShellText(text) {
  const lines = String(text ?? '').replace(ESCAPES, '').replace(/\r(?!\n)/gu, '').split(/\r?\n/u);
  const kept = [];
  let echo;
  let preamble = [];
  const flushPreamble = () => {
    if (preamble.length) { kept.push(...preamble); preamble = []; }
  };
  for (const line of lines) {
    if (echo !== undefined || line.includes(ECHO_START)) {
      flushPreamble();
      // El eco puede venir partido en varias líneas por el ancho de la terminal: se junta hasta su cierre.
      echo = (echo ?? '') + line;
      if (!line.includes(ECHO_END) && !echo.includes(ECHO_END)) continue;
      const command = commandFromEcho(echo);
      echo = undefined;
      if (command) kept.push(...command.split('\n').map((part, index) => `${index === 0 ? '>' : ' '} ${part}`));
      continue;
    }
    if (START_LINE.test(line)) { flushPreamble(); continue; }
    const end = END_LINE.exec(line);
    if (end) { flushPreamble(); if (end[1] !== '0') kept.push(`[código ${end[1]}]`); continue; }
    if (PREAMBLE_ALWAYS.some((pattern) => pattern.test(line))) continue;
    if (preamble.length) {
      if (PREAMBLE.some((pattern) => pattern.test(line))) {
        preamble.push(line);
        if (PREAMBLE_CLOSE.test(line) && preamble.length >= 3 && preamble.some((part) => PREAMBLE_PROOF.test(part))) preamble = [];
        continue;
      }
      flushPreamble();
    }
    if (PREAMBLE_BLOCK.test(line)) { preamble.push(line); continue; }
    kept.push(line);
  }
  flushPreamble();
  // Un prompt solo (`PS C:\carpeta>`) repetido por cada línea quitada se colapsa en uno.
  const out = [];
  for (const line of kept) {
    if (/^PS [^>]*>\s*$/u.test(line) && out.length && /^PS [^>]*>\s*$/u.test(out[out.length - 1])) continue;
    out.push(line);
  }
  return out.join('\n').replace(/^\s+/u, '');
}

class PanelError extends Error {}
const fail = (message) => new PanelError(message);

/** Rutas absolutas de Windows y UNC: el panel no las manda al chat (el log conserva el mensaje original). */
const ABSOLUTE_PATH = /(["'])(?:[A-Za-z]:[\\/]|\\\\|\/)[^\r\n]*?\1|(?:[A-Za-z]:[\\/]|\\\\)[^\s"'<>|]*|(?<![\w:\/])\/(?!\/)[^\s"'<>|)]+/gu;
export function safePanelErrorText(value, limit) {
  return cleanLine(value, Number.MAX_SAFE_INTEGER).replace(ABSOLUTE_PATH, '<ruta>').slice(0, limit);
}

/**
 * Un fallo que no es del panel no se borra: la persona ve el motivo saneado (una línea, sin claves ni rutas)
 * y su código, y el detalle queda en el log.
 */
function errorResult(error) {
  if (error instanceof PanelError) return { ok: false, error: { message: error.message } };
  const message = safePanelErrorText(error?.message ?? '', 200) || 'No se pudo completar la operación.';
  const code = typeof error?.code === 'string' ? safePanelErrorText(error.code, 60) : '';
  return { ok: false, error: { message, ...(code ? { code } : {}) } };
}

function firstLine(value, max = 160) {
  const line = String(value ?? '').split(/\r?\n/u)[0].trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
}

/** Forma pública de una shell: nada de rutas internas ni del objeto del backend. */
export function shellView(session, outputRev = session?.outputRev) {
  const status = session?.status ?? {};
  const running = status.kind === 'running';
  return {
    id: String(session.sessionId),
    ...(typeof session.name === 'string' && session.name.trim() ? { name: session.name.trim() } : {}),
    type: String(session.type ?? 'shell'),
    live: running,
    ...(typeof outputRev === 'string' || Number.isSafeInteger(outputRev) ? { outputRev } : {}),
    ...(Number.isInteger(session.pid) ? { pid: session.pid } : {}),
    ...(Number.isInteger(status.exitCode) ? { exitCode: status.exitCode } : {}),
    ...(typeof status.signal === 'string' && status.signal ? { signal: status.signal } : {}),
  };
}

/** Forma pública de un trabajo: etiqueta en una línea, tiempos, tamaño de salida y su número corto del chat. */
export function jobView(job, alias = undefined) {
  return {
    id: String(job.id),
    ...(Number.isInteger(alias) ? { alias } : {}),
    kind: String(job.kind ?? 'job'),
    status: String(job.status ?? 'running'),
    live: LIVE_JOB.has(job.status),
    label: firstLine(job.label),
    ...(job.progress ?? job.detail ? { detail: firstLine(job.progress ?? job.detail, 120) } : {}),
    ...(Number.isFinite(job.startedAt) ? { startedAt: job.startedAt } : {}),
    ...(Number.isFinite(job.finishedAt) ? { finishedAt: job.finishedAt } : {}),
    bytes: Number.isFinite(job.output?.total) ? job.output.total : 0,
  };
}

/**
 * @param {{ get: (name: string) => any, now?: () => number, logger?: any }} deps
 *   `get` lee servicios del host (`agents`, `jobs`, `terminals`); se vuelve a leer en cada llamada.
 */
export function createJobsPanel({ get, now = Date.now, logger }) {
  const service = (name, from) => {
    try { return (from ?? get)(name); } catch { return undefined; }
  };

  /** El agente dueño del chat. Las shells viven en el ámbito del preset del agente: se miran ahí primero. */
  function resolve(payload) {
    const sessionId = payload?.sessionId;
    if (typeof sessionId !== 'string' || !SESSION_ID.test(sessionId)) throw fail('Falta el chat (sessionId inválido).');
    let owner;
    try { owner = service('agents')?.get?.(sessionId); } catch { owner = undefined; }
    const fromOwner = (name) => (owner?.ctx && typeof owner.ctx.get === 'function' ? service(name, (n) => owner.ctx.get(n)) : undefined);
    // El `terminals` del preset es aislado: lo publica el envoltorio pwsh (lib/terminal-registry.js).
    const terminals = fromOwner('terminals') ?? service('terminals') ?? findTerminals(owner);
    const jobs = fromOwner('jobs') ?? service('jobs');
    return { sessionId, caller: owner?.id ?? sessionId, owner, terminals, jobs };
  }

  function listJobs(scope) {
    const { jobs, caller } = scope;
    if (!jobs || typeof jobs.list !== 'function') return { available: false, items: [] };
    const items = jobs.list(caller).filter((job) => job.owner === undefined || job.owner === caller);
    return { available: true, items };
  }

  function listShells(scope) {
    const { terminals, owner } = scope;
    // Sin agente vivo (chat cerrado) no hay shells: el registro las cierra junto con su dueño.
    if (!owner) return { available: true, items: [] };
    // Sin servicio para este dueño: si la composición tiene shells persistentes, este chat no abrió ninguna.
    if (!terminals || typeof terminals.list !== 'function') return { available: hasPublishedTerminals(), items: [] };
    return { available: true, items: terminals.list(owner) };
  }

  function overview(payload) {
    const scope = resolve(payload);
    const shells = listShells(scope);
    const jobs = listJobs(scope);
    // Los mismos números que muestra `/jobs` (lib/jobs-shared.js): se asignan sobre la lista completa.
    const aliases = jobAliases(scope.caller, jobs.items);
    const jobItems = jobs.items
      .toSorted((a, b) => (Number(LIVE_JOB.has(b.status)) - Number(LIVE_JOB.has(a.status))) || ((b.startedAt ?? 0) - (a.startedAt ?? 0)))
      .slice(0, MAX_ITEMS)
      .map((job) => jobView(job, aliases.get(String(job.id))));
    const watched = new Set(Array.isArray(payload?.openShells) ? payload.openShells.slice(0, MAX_ITEMS) : []);
    const shellItems = shells.items.slice(0, MAX_ITEMS).map((session) => {
      if (session.outputRev !== undefined || !watched.has(String(session.sessionId))) return shellView(session);
      try {
        const sample = scope.terminals.read(scope.owner, session.sessionId, { offset: 0, count: 4 });
        if (typeof sample?.text !== 'string') return shellView(session);
        const hash = createHash('sha256').update(sample.text).digest('hex').slice(0, 16);
        // Tras rotar el scrollback, la cantidad de líneas deja de crecer. Refresca también periódicamente.
        return shellView(session, `${sample.totalLines ?? ''}:${hash}:${sample.truncated ? Math.floor(now() / 30_000) : ''}`);
      } catch { return shellView(session); }
    });
    return {
      ok: true,
      value: {
        now: now(),
        chatOpen: Boolean(scope.owner),
        shells: { available: shells.available, total: shells.items.length, live: shells.items.filter((s) => s.status?.kind === 'running').length, items: shellItems },
        jobs: { available: jobs.available, total: jobs.items.length, live: jobs.items.filter((j) => LIVE_JOB.has(j.status)).length, items: jobItems },
      },
    };
  }

  function output(payload) {
    const scope = resolve(payload);
    const id = payload?.id;
    if (typeof id !== 'string' || !ITEM_ID.test(id)) throw fail('Falta el id de la shell o del trabajo.');
    if (payload?.kind === 'shell') {
      const { terminals, owner } = scope;
      if (!owner || !terminals || typeof terminals.read !== 'function') throw fail('Esta shell ya no está disponible.');
      if (!terminals.list(owner).some((session) => String(session.sessionId) === id)) throw fail('Esa shell no es de este chat o ya se cerró.');
      const read = terminals.read(owner, id, { offset: 0, count: SHELL_OUTPUT_LINES });
      const text = cleanShellText(read?.text);
      const clipped = text.length > PANEL_OUTPUT_CHARS;
      return { ok: true, value: { kind: 'shell', id, text: clipped ? text.slice(-PANEL_OUTPUT_CHARS) : text, clipped: clipped || read?.hasMore === true || read?.truncated === true } };
    }
    if (payload?.kind === 'job') {
      const { items } = listJobs(scope);
      const job = items.find((item) => String(item.id) === id);
      if (!job) throw fail('Ese trabajo no es de este chat o ya no se conserva.');
      const tail = readTail(scope.jobs, job, scope.caller, PANEL_OUTPUT_CHARS);
      const spill = Array.isArray(job.output?.spillPaths) ? job.output.spillPaths.map((file) => path.normalize(String(file))) : [];
      return { ok: true, value: { kind: 'job', id, text: tail.text, clipped: tail.clipped, total: job.output?.total ?? 0, spill } };
    }
    throw fail('Tipo desconocido: se espera «shell» o «job».');
  }

  async function stop(payload) {
    const scope = resolve(payload);
    const kind = payload?.kind;
    if (kind === 'jobs-all') {
      const live = listJobs(scope).items.filter((job) => LIVE_JOB.has(job.status));
      for (const job of live) scope.jobs.kill(job.id, scope.caller, KILL_REASON);
      return { ok: true, value: { stopped: live.length } };
    }
    const id = payload?.id;
    if (typeof id !== 'string' || !ITEM_ID.test(id)) throw fail('Falta el id de la shell o del trabajo.');
    if (kind === 'job') {
      const job = listJobs(scope).items.find((item) => String(item.id) === id);
      if (!job) throw fail('Ese trabajo no es de este chat o ya no se conserva.');
      const outcome = scope.jobs.kill(job.id, scope.caller, KILL_REASON);
      return { ok: true, value: { id, outcome } };
    }
    if (kind === 'shell') {
      const { terminals, owner } = scope;
      if (!owner || !terminals || typeof terminals.kill !== 'function') throw fail('Esta shell ya no está disponible.');
      if (!terminals.list(owner).some((session) => String(session.sessionId) === id)) throw fail('Esa shell no es de este chat o ya se cerró.');
      const closed = await terminals.kill(owner, id, SHELL_CLOSE_REASON);
      return { ok: true, value: { id, outcome: closed ? 'requested' : 'already-closing' } };
    }
    throw fail('Tipo desconocido: se espera «shell», «job» o «jobs-all».');
  }

  async function handle(endpoint, payload) {
    try {
      if (endpoint === 'overview') return overview(payload);
      if (endpoint === 'output') return output(payload);
      if (endpoint === 'stop') return await stop(payload);
      throw fail('Operación desconocida.');
    } catch (error) {
      if (!(error instanceof PanelError)) { try { logger?.warn?.(`jobs-panel: ${error?.message ?? String(error)}`); } catch { /* nada */ } }
      return errorResult(error);
    }
  }

  return { overview, output, stop, handle };
}

/**
 * @param {string} endpoint
 * @param {(endpoint: string, payload: any) => any} handle
 * @param {{ methodPrefix?: string, maxBodyBytes?: number, logger?: any, prefix?: string, endpoints?: readonly string[] }} [options]
 */
export function createRouteFetch(endpoint, handle, options = {}) {
  return createSharedRouteFetch(endpoint, handle, {
    ...options,
    methodPrefix: options.methodPrefix ?? RPC_METHOD_PREFIX,
    name: 'jobs-panel',
    // El motivo real viaja a la persona (saneado, sin rutas ni claves) y al registro.
    internalError: (error) => errorResult(error),
  });
}

export function registerRoutes(connection, handle, options = {}) {
  return registerSharedRoutes(connection, {
    ...options,
    endpoints: options.endpoints ?? ENDPOINTS,
    routePrefix: options.prefix ?? ROUTE_PREFIX,
    methodPrefix: options.methodPrefix ?? RPC_METHOD_PREFIX,
    handle,
    name: 'jobs-panel',
    internalError: (error) => errorResult(error),
  });
}
