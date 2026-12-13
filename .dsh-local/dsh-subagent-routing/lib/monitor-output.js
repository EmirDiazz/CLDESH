// Lectura de la salida de un trabajo en segundo plano o de un subagente, con offset y filtro (`monitor_output`).
import { jobCaller, normalizeJobRead } from './jobs-compat.js';

/**
 * Monitor live streaming output from a background job or subagent with offset & regex filter (F4).
 */
export function monitorOutput(ctx, caller, { target_id, offset = 0, filter_regex = undefined }) {
  const safeOffset = Math.max(0, Math.trunc(offset || 0));
  let regex = null;
  try { regex = filter_regex ? new RegExp(filter_regex, 'i') : null; } catch (error) {
    throw new Error(`filter_regex is not a valid regular expression (filtro "${String(filter_regex ?? '').slice(0, 80)}", ${error.message}); escape special characters or drop it`, { cause: error });
  }

  // Check background jobs first
  const jobs = ctx?.get?.('jobs');
  const jobCallerId = jobCaller(caller);
  const jobMatch = jobs?.list?.(jobCallerId)?.find((j) => j.id === target_id);
  if (jobMatch) {
    // readAt no mueve el cursor del modelo: monitor_output «mira» sin robarle salida a job_output, y con
    // filter_regex las líneas descartadas siguen disponibles. `offset`/`nextOffset` son bytes del flujo.
    if (typeof jobs.readAt === 'function') {
      const at = jobs.readAt(target_id, safeOffset, jobCallerId);
      const text = normalizeJobRead({ chunks: at.chunks }).text;
      const filtered = regex ? text.split('\n').filter((l) => regex.test(l)).join('\n') : text;
      return {
        targetId: target_id,
        kind: 'job',
        status: String(jobs.list(jobCallerId)?.find((j) => j.id === target_id)?.status ?? jobMatch.status ?? 'unknown'),
        nextOffset: at.next,
        ...(at.lossy ? { lossy: true } : {}),
        output: clipMonitorOutput(filtered),
      };
    }
    const read = normalizeJobRead(jobs.read(target_id, jobCallerId));
    // JobRegistry.read() returns the next consuming delta, not complete output.
    // `offset` is the caller's cumulative text cursor; it must not slice this delta.
    const delta = read.text;
    const lines = delta.split('\n');
    const filtered = regex ? lines.filter((l) => regex.test(l)).join('\n') : delta;
    // El cursor del registro ya está en bytes: sumar `delta.length` mezclaba caracteres con bytes y el
    // siguiente offset caía dentro de un carácter acentuado (salida repetida o cortada).
    const registryCursor = read.snapshot?.output?.total;
    return {
      targetId: target_id,
      kind: 'job',
      status: read.snapshot?.status,
      nextOffset: Number.isFinite(registryCursor) ? registryCursor : safeOffset + Buffer.byteLength(delta, 'utf8'),
      output: clipMonitorOutput(filtered),
    };
  }

  // Otherwise check live or persisted subagent session events
  const live = ctx?.get?.('agents')?.get?.(target_id);
  if (!live) throw new Error(`No background job or live subagent "${target_id}". Use the id that the job or subagent call returned (job_list lists jobs).`);
  const { lines, length } = subagentLines(live.session, safeOffset);
  const filtered = regex ? lines.filter((l) => regex.test(l)) : lines;
  return {
    targetId: target_id,
    kind: 'subagent',
    status: live?.status ?? 'inactive',
    nextOffset: length,
    output: clipMonitorOutput(filtered.join('\n')),
  };
}

/** Líneas nuevas del subagente desde `from`. Con `eventAt` no copia el log ya leído. */
function subagentLines(session, from) {
  const push = (lines, ev) => {
    if (ev?.type === 'assistant/message') {
      const txt = (ev.data?.message?.content ?? [])
        .filter((b) => b.type === 'text')
        .map((b) => b.text)
        .join('');
      if (txt) lines.push(`[assistant] ${txt}`);
    } else if (ev?.type === 'tool/call') {
      lines.push(`[tool:${ev.data?.name ?? 'call'}]`);
    }
  };
  if (typeof session?.eventAt === 'function' && Number.isSafeInteger(session.seq)) {
    const lines = [];
    const start = Math.min(from, session.seq);
    let length = session.seq;
    for (let seq = start; seq < session.seq; seq++) {
      const ev = session.eventAt(seq);
      if (!ev) { length = seq; break; }
      push(lines, ev);
    }
    return { lines, length };
  }
  const events = session?.snapshotEvents?.() ?? [];
  const lines = [];
  for (const ev of events.slice(from)) push(lines, ev);
  return { lines, length: events.length };
}

/** Salida de un subagente acotada: el final es lo nuevo, el resto se lee con el offset siguiente. */
export const MONITOR_MAX_CHARS = 20000;
function clipMonitorOutput(text) {
  return text.length <= MONITOR_MAX_CHARS ? text : `[... ${text.length - MONITOR_MAX_CHARS} earlier chars omitted]\n${text.slice(-MONITOR_MAX_CHARS)}`;
}
