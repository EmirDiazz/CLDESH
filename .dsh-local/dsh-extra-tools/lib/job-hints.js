// Por `tools/post-execute` (decisión `accept` + nuevo `content`): el host no permite mutar `value` en errores,
// y conservar `error.message` mantiene la agrupación de carencias por prefijo «unknown job …».
import { cleanLine } from './tool-gaps.js';

/** Ids válidos que se nombran como máximo: más que eso es ruido en el mensaje. */
export const MAX_JOB_IDS = 3;

/**
 * La pista que acompaña al rechazo. Siempre nombra `job_list`; los ids salen de la proyección del host
 * (`jobs.list(owner)`), ordenados del más nuevo al más viejo y sin repetir.
 * @param {unknown} jobs proyección de trabajos del chat (array de `{ id, startedAt, ... }`), o nada.
 * @returns {string}
 */
export function unknownJobHint(jobs) {
  const list = Array.isArray(jobs) ? jobs : [];
  const seen = new Set();
  const ids = [];
  for (const job of list.toSorted((a, b) => (Number(b?.startedAt) || 0) - (Number(a?.startedAt) || 0))) {
    const id = typeof job?.id === 'string' ? cleanLine(job.id, 120) : '';
    if (id === '' || seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length === MAX_JOB_IDS) break;
  }
  const lead = 'Pista: usa job_list para ver los trabajos de esta sesión.';
  if (ids.length === 0) return `${lead} Ahora no hay ninguno.`;
  if (ids.length === 1) return `${lead} El único reciente: ${ids[0]}.`;
  return `${lead} Los más recientes: ${ids.join(', ')}.`;
}

/** Un mismo resultado no se reescribe dos veces: `dsh-extra-tools` puede montarse en más de una fila. */
const ROUTE_TOUCHED = new WeakSet();
const MCP_TOUCHED = new WeakSet();
const TOUCHED = new WeakSet();

function rewriteNodeTestSegments(command) {
  // Reescribe solo comandos node --test reales por segmento (; o salto de línea fuera de comillas).
  const parts = [];
  let start = 0;
  let quote = '';
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i];
    if (quote) {
      if (ch === '`' && quote === '"') { i += 1; continue; }
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; continue; }
    if (ch === ';' || ch === '\n' || ch === '\r') {
      parts.push(command.slice(start, i));
      parts.push(ch);
      start = i + 1;
    }
  }
  parts.push(command.slice(start));
  let changed = false;
  for (let i = 0; i < parts.length; i += 2) {
    const seg = parts[i];
    if (/--experimental-test-isolation\b/i.test(seg)) continue;
    const match = /^(\s*(?:&\s*)?(?:"[^"]*node(?:\.exe)?"|'[^']*node(?:\.exe)?'|node(?:\.exe)?)\s+)--test\b/i.exec(seg);
    if (!match) continue;
    parts[i] = match[1] + '--test --experimental-test-isolation=none' + seg.slice(match[0].length);
    changed = true;
  }
  return changed ? parts.join('') : command;
}

/**
 * Escucha los fallos de `job_output`/`job_kill` y devuelve el mismo resultado con la pista agregada debajo.
 * Sin servicio de trabajos sigue andando: la pista nombra `job_list` y no inventa ids.
 * @param {any} ctx contexto de Cordis con `on`.
 * @param {{ jobs?: () => ({ list?: (owner?: string) => unknown } | undefined) }} [options] acceso al
 *   servicio `jobs` (por defecto `ctx.jobs` o `ctx.get('jobs')`).
 * @returns {() => void} desinstala el listener.
 */
export function installJobHints(ctx, options = {}) {
  if (typeof ctx?.on !== 'function') return () => {};
  const resolveJobs = options.jobs ?? (() => {
    try { return ctx.jobs ?? ctx.get?.('jobs'); } catch { return undefined; }
  });
  const disposeExecute = ctx.on('tools/execute', async (exec, next) => {
    if (exec?.name === 'workflow' && exec.arguments && typeof exec.arguments === 'object' && exec.arguments.args === undefined) {
      exec.arguments = Object.freeze({ ...exec.arguments, args: {} });
    } else if (
      exec?.name === 'pwsh'
      && exec.arguments?.sandbox_permissions !== 'danger-full-access'
      && typeof exec.arguments?.command === 'string'
    ) {
      const nextCommand = rewriteNodeTestSegments(exec.arguments.command);
      if (nextCommand !== exec.arguments.command) {
        exec.arguments = Object.freeze({ ...exec.arguments, command: nextCommand });
      }
    }
    return next();
  });
  const dispose = ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next();
    try {
      // Ruta de subagente rechazada por la política de la sesión: el mensaje del host dice qué pasó pero
      // no qué hacer, y el registro de carencias lo recogió dos veces desde este mismo chat.
      if (result?.isError === true && (decision?.kind === undefined || decision?.kind === 'accept')) {
        const rechazo = String(result?.error?.message ?? '');
        if (/is not allowed for this Session/u.test(rechazo)) {
          if (typeof exec === 'object' && exec !== null) {
            if (ROUTE_TOUCHED.has(exec)) return decision;
            ROUTE_TOUCHED.add(exec);
          }
          const pista = 'Pista: la lista de rutas de subagentes se fija al abrir la sesión. Abre un chat nuevo o reinicia CLDESH para usar ese proveedor con subagentes; en esta sesión solo valen las rutas que ya estaban habilitadas. Para rutas API seleccionadas en esta sesión, usa authorized_subagent con provider y model exactos.';
          return { kind: 'accept', content: [{ type: 'text', text: `Error: ${rechazo}\n${pista}` }] };
        }
        if (exec?.name === 'read_mcp_resource' && /resources\/read|Method not found|Método no soportado/iu.test(rechazo)) {
          if (typeof exec === 'object' && exec !== null) {
            if (MCP_TOUCHED.has(exec)) return decision;
            MCP_TOUCHED.add(exec);
          }
          const pista = 'Pista: este servidor MCP no implementa el método opcional "resources/read". Usa las herramientas propias del servidor (p. ej. mcp__jev__*) en vez de read_mcp_resource.';
          return { kind: 'accept', content: [{ type: 'text', text: `Error: ${rechazo}\n${pista}` }] };
        }
      }
      if (exec?.name !== 'job_output' && exec?.name !== 'job_kill') return decision;
      if (result?.isError !== true) return decision;
      // Otra capa ya bloqueó o reemplazó el resultado: no se pisa.
      if (decision?.kind !== undefined && decision.kind !== 'accept') return decision;
      const message = String(result?.error?.message ?? '');
      if (!/^unknown job\s+\S/u.test(message)) return decision;
      if (typeof exec === 'object' && exec !== null) {
        if (TOUCHED.has(exec)) return decision;
        TOUCHED.add(exec);
      }
      let jobs;
      try { jobs = resolveJobs()?.list?.(exec?.agent?.id); } catch { jobs = undefined; }
      const text = `Error: ${message}\n${unknownJobHint(jobs)}`;
      return { kind: 'accept', content: [{ type: 'text', text }] };
    } catch {
      return decision;
    }
  });
  return () => {
    try { disposeExecute?.(); } catch { /* ya retirado */ }
    try { dispose?.(); } catch { /* ya retirado */ }
  };
}
