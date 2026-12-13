// Herramientas de espacio de trabajo para el modelo (`task_board`, `enter_worktree`, `exit_worktree`,
// `monitor_output`, `delete_subagents`) y los comandos /stop, /ps y /tasks.
import { defineTool } from '@deepseek-ai/dsh-tools';
import { jobCaller } from './jobs-compat.js';
import { monitorOutput } from './monitor-output.js';
import { sessionCwd } from './session-cwd.js';
import { noArgs, registerCommandOnce } from './command-args.js';

/** Override del header por sesión que instala `enter_worktree`: se reutiliza en vez de envolver otro. */
const worktreeHeaders = new WeakMap();

/** Salida de exit_worktree: archivos y diff acotado (un diff grande llenaba el contexto del agente). */
export const WORKTREE_DIFF_MAX_CHARS = 20000;
export function renderWorktreeExit(value) {
  if (!value || typeof value !== 'object' || typeof value.diff !== 'string' || value.diff.length <= WORKTREE_DIFF_MAX_CHARS) return JSON.stringify(value);
  const omitted = value.diff.length - WORKTREE_DIFF_MAX_CHARS;
  return JSON.stringify({ ...value, diff: `${value.diff.slice(0, WORKTREE_DIFF_MAX_CHARS)}
[... ${omitted} more chars of diff; read the changed files directly]` });
}

/** Concordancia de singular y plural para los textos de los comandos. */
function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

/** Duración legible de un subagente en curso: «42 s», «3 min 20 s». */
function elapsedText(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds} s`;
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}

/**
 * Registra las herramientas del modelo (`task_board`, `enter_worktree`, `exit_worktree`, `monitor_output`,
 * `delete_subagents`) y los comandos /stop, /ps y /tasks. `resume_native_agent` no se ofrece: nadie
 * registra sesiones nativas en el gestor de reanudación, así que cada llamada fallaba con NOT_RESUMABLE.
 * `resolveRootSessionId` (opcional, del control-plane) ubica el tablero de la raíz también desde un nieto.
 * @param {any} ctx
 * @param {{taskBoard: any, worktrees: any, nativeResume: any, lifecycle: any, resolveRootSessionId?: (agent: any) => string | undefined}} deps
 */
export function registerWorkspaceTools(ctx, { taskBoard, worktrees, nativeResume, lifecycle, resolveRootSessionId }) {
  // Con solo `parentSession`, un nieto abría el tablero de su padre y no el de la raíz que lo comparte.
  const resolveRootId = (agent) => (typeof resolveRootSessionId === 'function' ? resolveRootSessionId(agent) : undefined)
    ?? agent?.session?.header?.parentSession ?? agent?.id ?? 'default';

  ctx.tools.register(defineTool({
    name: 'task_board',
    description: 'Shared, dependency-aware task board for this chat and its DSH, Claude Code and Codex subagents. create needs title (id optional, must be new); update and get need id; list shows every task; clear empties the board. A task cannot move to in_progress or completed while a depends_on task is unfinished.',
    parameters: {
      action: { type: 'string', required: true, enum: ['create', 'update', 'get', 'list', 'clear'] },
      id: { type: 'string', description: 'Task id (for create/update/get).' },
      title: { type: 'string', description: 'Task title (required for create).' },
      status: { type: 'string', enum: ['pending', 'in_progress', 'completed', 'blocked', 'failed'], description: 'Task state (create/update).' },
      owner: { type: 'string', description: 'Assigned subagent id or role.' },
      provider: { type: 'string', enum: ['dsh', 'claude-code', 'codex'], description: 'Which runtime does the task (default dsh).' },
      depends_on: { type: 'array', items: { type: 'string' }, description: 'Task IDs that must complete before this task can start.' },
      files: { type: 'array', items: { type: 'string' }, description: 'Files owned by this task.' },
      notes: { type: 'string', description: 'Free text: findings, blockers, links.' },
    },
    output: {
      schema: /** @type {const} */ ({ type: 'json' }),
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    execute: async (args, exec) => taskBoard.execute(resolveRootId(exec?.agent), args.action, args),
  }));

  ctx.tools.register(defineTool({
    name: 'enter_worktree',
    description: 'Create and enter an isolated workspace worktree for an agent or native subagent so concurrent edits do not collide. In a git repository the worktree starts from the last commit (HEAD): uncommitted changes in the main checkout are NOT copied. exit_worktree keep returns the diff (new files included) for the user to review; discard deletes the worktree and its branch.',
    parameters: {
      name: { type: 'string', description: 'Optional worktree identifier.' },
      branch: { type: 'string', description: 'Optional git branch name.' },
    },
    output: {
      schema: /** @type {const} */ ({ type: 'json' }),
      render: (_args, value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)
          || typeof value.worktreePath !== 'string' || typeof value.branch !== 'string') {
          throw new TypeError('enter_worktree returned an invalid worktree result.');
        }
        const id = typeof value.id === 'string' ? ` · id ${value.id} (pass it to exit_worktree)` : '';
        const mode = value.gitBacked === false ? ' · copy-isolated (no git repository in base directory)' : '';
        return [{ type: /** @type {const} */ ('text'), text: `Worktree ready at ${value.worktreePath} (${value.branch})${id}${mode}` }];
      },
    },
    execute: async (args, exec) => {
      const session = exec?.agent?.session;
      // El cwd vigente puede haberse movido con `working_directory`: la cabecera es solo el de apertura.
      const currentCwd = sessionCwd(ctx, exec) ?? process.cwd();
      const wt = worktrees.enterWorktree({
        agentId: exec?.agent?.id ?? 'agent',
        baseCwd: currentCwd,
        name: args.name,
        branch: args.branch,
      });
      // La sesión real del host tiene `append`: el parche de cabecera de abajo nunca corría y el
      // agente seguía editando el checkout principal creyendo estar aislado. El servicio del host
      // es la vía que además registra el cambio en el hilo.
      const workingDirectory = ctx.get?.('workingDirectory');
      if (exec?.agent && typeof workingDirectory?.set === 'function') {
        await workingDirectory.set(exec.agent, wt.worktreePath, exec.signal);
        return wt;
      }
      if (session && typeof session.append !== 'function') {
        const installed = worktreeHeaders.get(session);
        if (installed) {
          installed.current = wt.worktreePath;
        } else {
          const protoDesc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(session) ?? {}, 'header');
          const ownDesc = Object.getOwnPropertyDescriptor(session, 'header');
          const readBaseHeader = () => {
            if (protoDesc?.get) return protoDesc.get.call(session);
            if (ownDesc?.value) return ownDesc.value;
            return { cwd: currentCwd };
          };
          const state = { current: wt.worktreePath, readBaseHeader, ownDesc, hasOwn: ownDesc !== undefined };
          worktreeHeaders.set(session, state);
          Object.defineProperty(session, 'header', {
            configurable: true,
            enumerable: true,
            get() {
              return { ...state.readBaseHeader(), cwd: state.current };
            },
          });
        }
      }
      return wt;
    },
  }));

  ctx.tools.register(defineTool({
    name: 'exit_worktree',
    description: 'Exit an isolated worktree, returning its changed files and diff for review (`keep`) or removing it (`discard`).',
    parameters: {
      id: { type: 'string', required: true, description: 'Worktree id returned by enter_worktree.' },
      action: { type: 'string', enum: ['keep', 'discard'], description: 'keep (default, leaves changes for user review) or discard.' },
    },
    output: {
      schema: /** @type {const} */ ({ type: 'json' }),
      render: (_args, value) => [{ type: 'text', text: renderWorktreeExit(value) }],
    },
    execute: async (args, exec) => {
      const session = exec?.agent?.session;
      const installed = session ? worktreeHeaders.get(session) : undefined;
      let res;
      try {
        res = worktrees.exitWorktree(args.id, { action: args.action ?? 'keep' });
      } finally {
        if (session && installed) {
          if (res?.baseCwd) installed.current = res.baseCwd;
          if (installed.hasOwn) {
            if (!Reflect.defineProperty(session, 'header', installed.ownDesc)) {
              throw new TypeError('Cannot restore the subagent session header after leaving its worktree.');
            }
          } else if (!Reflect.deleteProperty(session, 'header')) {
            throw new TypeError('Cannot restore the subagent session header after leaving its worktree.');
          }
          worktreeHeaders.delete(session);
        }
      }
      // Volver al directorio de partida por el servicio del host: es donde de verdad vive el cwd.
      const workingDirectory = ctx.get?.('workingDirectory');
      if (exec?.agent && res?.baseCwd && typeof workingDirectory?.set === 'function') {
        await workingDirectory.set(exec.agent, res.baseCwd, exec.signal);
      }
      if (session && !installed && res?.baseCwd && typeof session.append !== 'function') {
        const protoDesc = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(session) ?? {}, 'header');
        if (protoDesc?.get) {
          if (!Reflect.deleteProperty(session, 'header')) {
            throw new TypeError('Cannot restore the subagent session header after leaving its worktree.');
          }
        } else if (session.header && typeof session.header === 'object') {
          Object.defineProperty(session, 'header', {
            configurable: true,
            enumerable: true,
            writable: true,
            value: { ...session.header, cwd: res.baseCwd },
          });
        }
      }
      return res;
    },
  }));

  ctx.tools.register(defineTool({
    name: 'monitor_output',
    description: 'Read new output from a background job or a subagent session without consuming it. Use it to watch progress while something runs; job_output returns the final buffered result and wait_agent blocks until it settles. For a job, `offset` is the byte offset of the stream; for a subagent, the session event index. The id goes in `target_id`; `job_id` is accepted as an alias.',
    parameters: {
      target_id: { type: 'string', description: 'Background job id or subagent session id. Pass this or its alias `job_id`, not both.' },
      job_id: { type: 'string', description: 'Alias of target_id, so the id of job_output/job_kill works here too.' },
      offset: { type: 'number', description: 'Jobs: byte offset in the stream (0 the first time; pass the previous answer’s nextOffset to see only what is new). Subagents: session event index from the previous nextOffset.' },
      filter_regex: { type: 'string', description: 'Optional regular expression to filter output lines.' },
    },
    output: {
      schema: /** @type {const} */ ({ type: 'json' }),
      render: (_args, value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('monitor_output returned an invalid result.');
        const output = value.output;
        const status = value.status;
        if (output !== undefined && typeof output !== 'string') throw new TypeError('monitor_output returned invalid output text.');
        if (typeof status !== 'string') throw new TypeError('monitor_output returned an invalid status.');
        const cursor = Number.isFinite(value.nextOffset) ? `\n[${status} · next offset ${value.nextOffset}]` : '';
        return [{ type: /** @type {const} */ ('text'), text: typeof output === 'string' && output.length > 0 ? `${output}${cursor}` : `[${status}] (no new output)${cursor}` }];
      },
    },
    execute: async (args, exec) => {
      // `job_id` es el nombre que usan job_output y job_kill: con los dos aceptados, el id que devuelve
      // `pwsh run_in_background` sirve en las tres herramientas.
      const id = args.target_id ?? args.job_id;
      if (typeof id !== 'string' || id.trim() === '') {
        throw new Error('monitor_output needs target_id (or its alias job_id): the id a background job or subagent returned');
      }
      if (args.target_id !== undefined && args.job_id !== undefined && args.target_id !== args.job_id) {
        throw new Error(`target_id and job_id name different ids (${args.target_id} / ${args.job_id}); pass target_id or job_id, not both`);
      }
      return monitorOutput(ctx, exec?.agent, { ...args, target_id: id });
    },
  }));

  ctx.tools.register(defineTool({
    name: 'delete_subagents',
    description: 'Delete and clean up subagents by status ("active", "failed", "completed", or "all") or by specific IDs (`agent_ids` / `agent_id`). Deleting active subagents stops/interrupts their execution immediately and removes them. Deleting failed or completed subagents purges their records and drains idle continuable child sessions.',
    parameters: {
      status: {
        type: 'string',
        enum: ['active', 'failed', 'completed', 'all'],
        description: 'Target state to delete: "active" (running subagents, stops and deletes them), "failed" (failed, cancelled, or interrupted subagents), "completed" (finished/idle subagents), or "all".',
      },
      agent_ids: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional list of specific subagent IDs or background job IDs to delete.',
      },
      agent_id: {
        type: 'string',
        description: 'Optional single subagent ID or background job ID to delete.',
      },
      dry_run: {
        type: 'boolean',
        description: 'When true, return the current history summary without deleting anything (no polling).',
      },
      only_verified: {
        type: 'boolean',
        description: 'When true with status "completed" or "all", only purge verified completed subagents; active subagents are never deleted unless status is "active" explicitly.',
      },
    },
    output: {
      schema: /** @type {const} */ ({ type: 'json' }),
      render: (_args, value) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('delete_subagents returned an invalid result.');
        if (value.dry_run === true) {
          const h = value.historySummary && typeof value.historySummary === 'object' && !Array.isArray(value.historySummary) ? value.historySummary : {};
          return [{ type: /** @type {const} */ ('text'), text: `Historial (sin borrar): ${h.active ?? 0} activos, ${h.completed ?? 0} terminados, ${h.failed ?? 0} fallidos, ${h.spillFiles ?? 0} spills, ${h.estimatedOutputChars ?? 0} caracteres en memoria.` }];
        }
        const deletedByStatus = value.deletedByStatus;
        const deletedCount = value.deletedCount;
        const remainingActive = value.remainingActive;
        const remainingResults = value.remainingResults;
        if (![deletedCount, remainingActive, remainingResults].every(count => typeof count === 'number' && Number.isInteger(count) && count >= 0)) {
          throw new TypeError('delete_subagents returned invalid counts.');
        }
        const allIds = Array.isArray(value.deletedIds) ? value.deletedIds : [];
        // Compacto: ids por estado (a lo sumo 6 mostrados) + lo liberado y lo que queda.
        const parts = [];
        if (deletedByStatus && typeof deletedByStatus === 'object' && !Array.isArray(deletedByStatus)) {
          for (const status of ['active', 'failed', 'completed']) {
            const ids = deletedByStatus[status];
            if (ids !== undefined && (!Array.isArray(ids) || !ids.every(id => typeof id === 'string'))) {
              throw new TypeError(`delete_subagents returned invalid ${status} IDs.`);
            }
            if (Array.isArray(ids) && ids.length) {
              const label = status === 'active' ? 'activos' : status === 'failed' ? 'fallidos' : 'completados';
              const shownIds = ids.slice(0, 6);
              const more = ids.length > 6 ? ` y ${ids.length - 6} más` : '';
              parts.push(`${label}=${shownIds.join(',')}${more}`);
            }
          }
        } else if (deletedByStatus !== undefined) {
          throw new TypeError('delete_subagents returned an invalid status summary.');
        }
        const detail = parts.length ? ` (${parts.join(' · ')})` : '';
        const freedFiles = typeof value.freedSpillFiles === 'number' && Number.isInteger(value.freedSpillFiles) ? value.freedSpillFiles : 0;
        const freedChars = typeof value.freedChars === 'number' && Number.isInteger(value.freedChars) ? value.freedChars : 0;
        const freed = freedFiles > 0 || freedChars > 0 ? ` Liberados: ${freedFiles} spills y ${freedChars} caracteres.` : '';
        return [{ type: /** @type {const} */ ('text'), text: `Eliminados: ${deletedCount} subagentes${detail}.${freed} Restantes: ${remainingActive} activos, ${remainingResults} en historial.` }];
      },
    },
    execute: async (args, exec) => {
      if (typeof lifecycle?.deleteSubagents !== 'function') {
        throw new Error('Subagent lifecycle manager does not support deleteSubagents.');
      }
      // `dry_run` no necesita filtro: devuelve el resumen actual sin borrar nada.
      if (args?.dry_run !== true) {
        const hasIds = (Array.isArray(args?.agent_ids) && args.agent_ids.length > 0)
          || (typeof args?.agent_id === 'string' && args.agent_id.trim() !== '');
        const hasStatus = typeof args?.status === 'string' && args.status.trim() !== '';
        if (!hasIds && !hasStatus) {
          throw new Error('delete_subagents requires at least `status` ("active", "failed", "completed", or "all") or `agent_ids` / `agent_id`.');
        }
      }
      return lifecycle.deleteSubagents({
        status: args.status,
        agent_ids: args.agent_ids,
        agent_id: args.agent_id,
        dry_run: args.dry_run === true,
        only_verified: args.only_verified === true,
        parentId: exec?.agent?.id,
      });
    },
  }));

  // Servicio OPCIONAL: sólo por `get`. La lectura por propiedad lanza en un ctx de plugin cuando el
  // host no expone `commands` (o lo tiene inactivo), y eso tumbaba el montaje de la fila entera.
  const commands = ctx.get?.('commands');
  if (commands?.register) {
    const registered = new Map();
    registerCommandOnce(ctx, registered, noArgs({
      name: 'stop',
      description: 'Detener el turno actual y cancelar en cascada todos los subagentes y trabajos activos',
      handler: ({ agent }) => {
        const cancelled = lifecycle.cancelCascade(agent?.id);
        try { agent?.cancel?.({ kind: 'user' }); } catch { /* ignore */ }
        return {
          kind: 'success',
          text: `Detenido: ${plural(cancelled.length, 'subagente interrumpido', 'subagentes interrumpidos')}${cancelled.length ? ` (${cancelled.join(', ')})` : ''}.`,
        };
      },
    }));

    registerCommandOnce(ctx, registered, noArgs({
      name: 'ps',
      description: 'Listar subagentes y trabajos en segundo plano en curso',
      handler: ({ agent }) => {
        const activeSubs = lifecycle.listActive().filter((a) => !agent?.id || a.parentId === agent.id);
        const jobs = ctx.get?.('jobs')?.list?.(jobCaller(agent)) ?? [];
        const lines = [
          ...activeSubs.map((s) => `Subagente en curso · ${elapsedText(Date.now() - s.startedAt)} · ruta ${s.route}`),
          ...jobs.map((j) => `job ${j.id} [${j.kind}] ${j.status}: ${j.label}`),
        ];
        return {
          kind: 'success',
          text: lines.length ? lines.join('\n') : 'Sin subagentes ni trabajos en ejecución.',
        };
      },
    }));

    registerCommandOnce(ctx, registered, noArgs({
      name: 'tasks',
      description: 'Mostrar el tablero del agente (task_board) de esta sesión con sus dependencias; es distinto de /todos',
      handler: ({ agent }) => ({
        kind: 'success',
        text: taskBoard.format(resolveRootId(agent)),
      }),
    }));
  }
}

/** @deprecated Nombre de la ronda F4; usa `registerWorkspaceTools`. */
export const registerF4ToolsAndCommands = registerWorkspaceTools;
