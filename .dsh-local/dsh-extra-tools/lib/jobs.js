// `/jobs`: los trabajos en segundo plano del chat (pwsh/bash con run_in_background, subagentes en
// segundo plano, flujos) vistos y controlados por la persona desde el composer, sin pasar por el modelo.
// Lee el registro del host (`ctx.jobs`) como observador: `readAt` no mueve el cursor del modelo, así que
// mirar la salida desde acá no le quita nada a su próximo job_output.
import path from 'node:path';
import { jobAliases, KILL_REASON, OUTPUT_TAIL_CHARS, parseAlias, readTail } from './jobs-shared.js';
import { cleanShellText, createJobsPanel, registerRoutes } from './jobs-panel.js';
import { registerCommandSafely } from './command-register.js';
import { findTerminals, hasPublishedTerminals } from './terminal-registry.js';

export { jobAliases, KILL_REASON, OUTPUT_TAIL_CHARS, parseAlias, readTail };

export const name = 'extra-tools-jobs';
export const inject = ['commands'];

const LIVE = new Set(['running', 'stopping']);
const STATUS_LABELS = Object.freeze({
  running: 'en curso',
  stopping: 'deteniéndose',
  completed: 'terminado',
  killed: 'detenido',
  failed: 'falló',
});

export const USAGE = 'Uso: /jobs · /jobs shells · /jobs salida <n o id> · /jobs detener <n o id> · /jobs detener todos';
export const EMPTY_JOBS = 'No hay trabajos en este chat. El agente los crea con pwsh run_in_background. También los verás en el panel «Shells y trabajos».';
export const SHELL_LIST_LIMIT = 12;
export const SHELL_PREVIEW_LINES = 6;
export const SHELL_PREVIEW_CHARS = 480;

/** «hace 5 s», «hace 3 min», «hace 2 h». */
export function formatAge(ms) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${minutes % 60} min`;
}

/** 0 B, 12,3 KB, 4,1 MB (coma decimal, como el resto de la interfaz). */
export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 1024) return `${Math.max(0, Math.round(bytes || 0))} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
  return `${value.toFixed(1).replace('.', ',')} ${units[unit]}`;
}

/** Recorta la etiqueta a una línea legible: los comandos de varias líneas muestran solo la primera. */
export function shortLabel(label, max = 90) {
  const first = String(label ?? '').split(/\r?\n/u)[0].trim();
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
}

/**
 * Una línea por trabajo: id, estado, edad, salida y etiqueta. Primero los vivos, después los terminados
 * (más recientes arriba).
 */
/** «3 · pwsh-1828…» cuando hay alias; solo el id largo si no. */
function jobRef(job, aliases) {
  const alias = aliases?.get(String(job.id));
  return alias ? `${alias} · ${job.id}` : job.id;
}

export function formatJobList(jobs, now = Date.now(), aliases = undefined) {
  if (!jobs.length) return EMPTY_JOBS;
  const sorted = jobs.toSorted((a, b) => (Number(LIVE.has(b.status)) - Number(LIVE.has(a.status))) || (b.startedAt - a.startedAt));
  const live = sorted.filter((job) => LIVE.has(job.status)).length;
  const head = `${jobs.length} ${jobs.length === 1 ? 'trabajo' : 'trabajos'}${live ? ` · ${live} en curso` : ''}`;
  const lines = sorted.map((job) => {
    const status = STATUS_LABELS[job.status] ?? job.status;
    const timing = LIVE.has(job.status)
      ? `desde hace ${formatAge(now - job.startedAt)}`
      : `duró ${formatAge((job.finishedAt ?? now) - job.startedAt)}, terminó hace ${formatAge(now - (job.finishedAt ?? now))}`;
    const detail = job.progress ?? job.detail;
    const size = job.output?.total ? ` · ${formatBytes(job.output.total)} de salida` : '';
    return `${jobRef(job, aliases)} · ${job.kind} · ${status}${detail ? ` (${detail})` : ''} · ${timing}${size}\n  ${shortLabel(job.label)}`;
  });
  const ref = aliases?.get(String(sorted[0].id)) ?? '<id>';
  const liveRef = aliases?.get(String(sorted.find((job) => LIVE.has(job.status))?.id)) ?? ref;
  const hint = live
    ? `\nVer la salida: /jobs salida ${ref} · detener: /jobs detener ${liveRef} o /jobs detener todos (sirve el número o el id largo)`
    : `\nVer la salida: /jobs salida ${ref} (sirve el número o el id largo)`;
  return `${head}\n${lines.join('\n')}${hint}`;
}

export function formatOutput(job, tail, aliases = undefined) {
  const status = STATUS_LABELS[job.status] ?? job.status;
  const detail = job.progress ?? job.detail;
  const header = `${jobRef(job, aliases)} · ${status}${detail ? ` (${detail})` : ''} · ${shortLabel(job.label)}`;
  const body = tail.text.trim() === '' ? '(todavía sin salida)' : tail.text.replace(/\s+$/u, '');
  const spill = job.output?.spillPaths?.length ? `\nSalida completa en: ${job.output.spillPaths.map((file) => path.normalize(file)).join(', ')}` : '';
  const clipped = tail.clipped ? `\n[se muestran los últimos ${OUTPUT_TAIL_CHARS} caracteres de ${formatBytes(job.output?.total ?? 0)}]` : '';
  return `${header}\n${body}${clipped}${spill}`;
}

/** Resumen owner-scoped de las PTY, con lectura de scrollback que no consume la salida. */
export function formatShellList(terminals, owner) {
  if (!terminals || typeof terminals.list !== 'function') return 'Esta composición no tiene sesiones de shell.';
  const sessions = terminals.list(owner);
  if (!sessions.length) return 'Este chat no tiene shells persistentes abiertos.';
  const shown = sessions.slice(0, SHELL_LIST_LIMIT);
  const lines = shown.map((session) => {
    const state = session.status?.kind === 'running'
      ? 'en curso'
      : `terminado${Number.isInteger(session.status?.exitCode) ? ` · código ${session.status.exitCode}` : ''}${session.status?.signal ? ` · ${session.status.signal}` : ''}`;
    const label = session.name || session.type;
    let preview = '';
    try {
      const read = terminals.read(owner, session.sessionId, { offset: 0, count: SHELL_PREVIEW_LINES });
      const value = cleanShellText(read?.text).trimEnd();
      if (value) {
        const clipped = value.length > SHELL_PREVIEW_CHARS ? `…${value.slice(-SHELL_PREVIEW_CHARS)}` : value;
        preview = `\n  ${clipped.split(/\r?\n/u).map((line) => line.trimEnd()).join('\n  ')}`;
      }
    } catch (error) {
      preview = `\n  [salida no disponible: ${error instanceof Error ? error.message : String(error)}]`;
    }
    return `${session.sessionId} · ${label} · ${state}${session.pid ? ` · PID ${session.pid}` : ''}${preview}`;
  });
  const extra = sessions.length > shown.length ? `\n… ${sessions.length - shown.length} ${sessions.length - shown.length === 1 ? 'shell' : 'shells'} más; míralas en el panel «Shells y trabajos».` : '';
  return `${sessions.length} ${sessions.length === 1 ? 'shell persistente' : 'shells persistentes'}\n${lines.join('\n')}${extra}`;
}

/**
 * Busca un trabajo por id completo, por su número corto del chat (`3` o `#3`) o por un prefijo o final
 * único del id. El número gana a la coincidencia parcial: `1` es el trabajo 1, no cualquier id que
 * empiece o termine en 1.
 */
export function findJob(jobs, query, aliases = undefined) {
  const exact = jobs.find((job) => job.id === query);
  if (exact) return exact;
  const alias = parseAlias(query);
  if (alias !== undefined && aliases) {
    const byAlias = jobs.find((job) => aliases.get(String(job.id)) === alias);
    if (byAlias) return byAlias;
    if (/^#/u.test(query)) throw new Error(`No hay un trabajo ${alias} en este chat. Mira la lista con /jobs.`);
  }
  const matches = jobs.filter((job) => job.id.startsWith(query) || job.id.endsWith(query));
  if (matches.length === 1) return matches[0];
  if (matches.length > 1) throw new Error(`«${query}» coincide con ${matches.length} trabajos: usa el número de la lista (/jobs) o escribe más caracteres del id.`);
  throw new Error(`No hay un trabajo «${query}» en este chat. Mira la lista con /jobs.`);
}

const OUTPUT_WORDS = new Set(['salida', 'ver', 'output', 'log']);
const STOP_WORDS = new Set(['detener', 'parar', 'stop', 'kill', 'matar']);
const ALL_WORDS = new Set(['todos', 'todo', 'all']);

/**
 * @param {() => any} getRegistry el registro de jobs (o undefined si la composición no lo monta).
 * @param {() => number} [now]
 */
export function createJobsCommand(getRegistry, now = Date.now, getTerminals = () => undefined) {
  return async function handler({ agent, rawInput = '' }) {
    try {
      const [verb = '', ...rest] = rawInput.trim().split(/\s+/u).filter(Boolean);
      const target = rest.join(' ');
      if (verb.toLowerCase() === 'shells') {
        // El `terminals` del preset es aislado: si el host no lo ve, se busca el que publicó pwsh.
        const terminals = getTerminals() ?? findTerminals(agent);
        if (!terminals && hasPublishedTerminals()) return { kind: 'success', text: 'Este chat no tiene shells persistentes abiertos.' };
        return { kind: 'success', text: formatShellList(terminals, agent) };
      }
      const registry = getRegistry();
      if (!registry || typeof registry.list !== 'function') throw new Error('Esta composición no tiene trabajos en segundo plano.');
      const caller = agent?.id;
      const jobs = registry.list(caller).filter((job) => job.owner === undefined || job.owner === caller);
      const aliases = jobAliases(caller, jobs);
      if (!verb) return { kind: 'success', text: formatJobList(jobs, now(), aliases) };
      if (OUTPUT_WORDS.has(verb.toLowerCase())) {
        if (!target) throw new Error(USAGE);
        const job = findJob(jobs, target, aliases);
        return { kind: 'success', text: formatOutput(job, readTail(registry, job, caller), aliases) };
      }
      if (STOP_WORDS.has(verb.toLowerCase())) {
        if (!target) throw new Error(USAGE);
        const chosen = ALL_WORDS.has(target.toLowerCase()) ? jobs.filter((job) => LIVE.has(job.status)) : [findJob(jobs, target, aliases)];
        if (!chosen.length) return { kind: 'success', text: jobs.length ? 'No hay trabajos en curso para detener.' : EMPTY_JOBS };
        const lines = chosen.map((job) => {
          const outcome = registry.kill(job.id, caller, KILL_REASON);
          return outcome === 'already-finished'
            ? `${jobRef(job, aliases)}: ya había terminado (${STATUS_LABELS[job.status] ?? job.status}).`
            : `${jobRef(job, aliases)}: pedido de detención enviado · ${shortLabel(job.label, 60)}`;
        });
        return { kind: 'success', text: `${lines.join('\n')}\nEl agente recibe el aviso de que lo detuviste.` };
      }
      throw new Error(USAGE);
    } catch (error) {
      return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
    }
  };
}

/** @param {any} ctx contexto de Cordis con el servicio commands (como dsh-checkpoints). */
export function apply(ctx) {
  const getRegistry = () => { try { return ctx.get('jobs'); } catch { return undefined; } };
  const getTerminals = () => { try { return ctx.get('terminals'); } catch { return undefined; } };
  const handler = createJobsCommand(getRegistry, Date.now, getTerminals);
  // Panel «Shells y trabajos» (lib/jobs-panel.js + lib/client.js): solo cuando hay conexión web.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (connectionCtx) => {
      if (typeof connectionCtx.connection?.fetch?.register !== 'function') return;
      const panel = createJobsPanel({
        // Servicios del host leídos en cada llamada: el que no está (o lanza) en un contexto se busca en el otro.
        get: (serviceName) => {
          for (const source of [connectionCtx, ctx]) {
            try { const value = source.get(serviceName); if (value !== undefined) return value; } catch { /* siguiente */ }
          }
          return undefined;
        },
        logger: ctx.logger,
      });
      // El panel solo transporta texto de estado: un cuerpo de más de 64 KB no es un pedido legítimo y
      // el puente del host bufferiza hasta 300 MB si nadie pone tope.
      connectionCtx.effect(() => registerRoutes(connectionCtx.connection, panel.handle, { logger: ctx.logger, maxBodyBytes: 64 * 1024 }), 'extra-tools-jobs: panel RPC');
    });
  }
  ctx.effect(() => registerCommandSafely(ctx, {
    name: 'jobs',
    description: 'Ver shells del chat y consultar o detener sus trabajos en segundo plano',
    input: { hint: '[shells|salida <n o id>|detener <n o id>|detener todos]' },
    handler,
  }));
}
