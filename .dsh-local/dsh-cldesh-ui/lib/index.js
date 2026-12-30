// Server (host) half of dsh-cldesh-ui: CLDESH slash commands.
//
//   /init [extra]              – ask the agent to create/update AGENTS.md (+ CLAUDE.md pointer)
//   /review [scope]            – correctness review of the current changes (no edits)
//   /security-review [scope]   – security review of the current changes (no edits)
//   /loop <interval> <prompt>  – fixed-interval loop (30s..24h); busy ticks are skipped
//   /loop <prompt>             – self-paced loop: re-queued after every idle (>= 60 s gap)
//                                until `/loop stop` or the assistant replies LOOP_DONE
//   /loop stop | /loop         – stop / show status
//   /loop pause | /loop resume – pause keeping the prompt and iteration count / continue it
//   /rename <title>            – rename the current session (pins the title, stops auto-naming)
//   /insights                  – session report: turns, tokens, model and tool usage
//   /learn [lesson]            – append a durable lesson to <cwd>/.agents/learnings.md;
//                                without arguments the agent distills the session's lessons
//   /grill-me [topic]          – adversarial interview about the current plan/implementation
//   /todos                     – show this session's task list
//   /prices [model in out]     – show or set per-model prices for /cost (USD per million)
//   /schedule                  – list active reminders; with arguments asks for a new one
//   (los comandos /archive, /mcp, /plugins y /fork viven en dsh-subagent-routing)
//
// Settings namespace "claude-ui" (declared in apply() with ctx.settings.register, pattern of
// dsh-model-picker/lib/index.js) read by the browser half (lib/client.js):
//   notifications  boolean            – desktop notifications (toggled with the client command /notify)
//   keybindings    { interrupt, cycleMode, newSession, help } -> e.g. { newSession: 'Ctrl+K' }
//   prices         { <model>: { input, output } }  USD per million tokens, overlays lib/prices.js
// The host already owns /keybindings (dsh-subagent-routing), so this package does NOT register one:
// edit "keybindings" under the "claude-ui" section of settings.yaml (with DSH closed) instead.
//
// Host APIs used (see G = @deepseek-ai install, read-only):
//   ctx.commands.register(def) -> disposer           (dsh-commands/lib/types/index.d.ts)
//   agent.followup(UserMessage), agent.status        (dsh-agent/lib/types/runtime-types.d.ts)
//   agent.ctx.effect / agent.ctx.on('agent/status')  (agent-scoped; unwinds on agent disposal,
//                                                     same pattern as dsh-schedule apply())
//   agent.session.seq / snapshotEvents(fromSeq)      (dsh-session/lib/types/index.d.ts) to read
//                                                     'assistant/message' events for LOOP_DONE
import z from '@deepseek-ai/schemastery';
import { createAgyCommand } from '../../dsh-agy-bridge/lib/agy-command.mjs';
import { registerAgentAccess } from './agent-access.js';
import { registerBootFiles } from './boot-files.js';
import { performRestart, readRestartStatus, restartPlan } from './restart.js';
import { SIDECHAT_AGENT_PATH, createSidechatAgentFetch } from './sidechat-agent.js';
import { createUserMessage, pluginSource } from './messages.js';
import { OUTPUT_STYLE_PLUGIN, outputStyleReminder } from './output-style.js';
import {
  LOOP_DONE, LOOP_USAGE, createLoopManager, describeIdleLoop, describeLoop, formatInterval, iterations, loopMode,
  oneLine, parseInterval, parseLoopArgs, splitLeadingCommand,
} from './loop.js';
import { buildGrillPrompt, buildPrompt, buildSchedulePrompt } from './prompts.js';
import { composePlan } from './gestures.js';
import { applyPlan, messageControls } from './compose.js';
import {
  LEARN_PROMPT, LEARNINGS_PLUGIN, NO_CURRENT_LEARNINGS, THINKING_PLUGIN, THINKING_REMINDER, appendLearning, forgetLearning, lastInjectedLearnings, lastInjectedLearningsFromSession, learningsContext, listLearnings,
} from './learnings.js';
import { LANGUAGE_PLUGIN, languageReminder, recentHumanEvents } from './language.js';
import { createPersonalMemory } from './personal-memory.js';
import { createMemoryBrowser, MEMORY_LINK } from './memory-browser.js';
import {
  describePrices, describeSchedules, describeTodos, projectionState, readInsights, registerChapterProjection,
  registerLoopProjection, registerSummaryProjection, registerTaskProjection, removePrice, sessionModels, setPrice,
} from './session-views.js';
import { appendLoopRecord, warmLoopRecordApi } from './loop-record.js';
import { createStaleFileTracker, staleFilesNote, STALE_FILES_PLUGIN } from './stale-files.js';
import { renderTranscriptMarkdown, resolveExportPath, writeExport } from './export.js';
import { registerReveal } from './reveal.js';
import { registerCwdVariable } from './prompt-cwd.js';
import { bootScreenInjections } from './boot-screen.js';
import { lookScript, registerLook } from './aspecto.js';
import { CUSTOM_ICON } from './look.js';

export const name = 'claude-ui';

// Campos `volatile`: en el host 0.2.x son los únicos que el servicio de ajustes edita sin remontar el
// plugin (`settings.mutate`) y llegan a `apply` como referencias con `.get()`.
export const Config = z.object({
  notifications: z.boolean().default(false).volatile(),
  keybindings: z.dict(z.string()).default({}).volatile(),
  prices: z.dict(z.object({ input: z.number(), output: z.number() })).default({}).volatile(),
  outputStyle: z.string().default('predeterminado').volatile(),
  // Chat lateral: modelos favoritos y recientes del hilo (ids `proveedor\0modelo`, como el selector
  // del compositor). Vacíos por defecto: el menú sigue mostrando el catálogo completo.
  sidechatFavorites: z.array(z.string()).default([]).volatile(),
  sidechatRecents: z.array(z.string()).default([]).volatile(),
});

export const inject = ['commands'];

// Módulos partidos de este archivo (antes 1872 líneas). Se reexportan para no cambiar la API del paquete.
export * from './output-style.js';
export * from './messages.js';
export * from './loop.js';
export * from './prompts.js';
export * from './learnings.js';
export * from './language.js';
export * from './session-views.js';


// Plugin

/**
 * Prompt interno de un comando. Va como mensaje de plugin (igual que /loop), no de usuario:
 * con kind 'user' el título automático de la sesión salía del prompt interno ("Destilá las
 * lecciones…") y el chat lo mostraba entero como si lo hubiera escrito la persona.
 */
function queuePrompt(agent, text, command) {
  agent.followup(createUserMessage(text, pluginSource(command)));
}

/** Los mensajes de la persona que llevan comandos para aplicar. */
export function messagePlans(messages, isCommand) {
  const plans = [];
  for (const message of Array.isArray(messages) ? messages : []) {
    if (message?.source?.kind !== 'user') continue;
    const text = (Array.isArray(message.content) ? message.content : [])
      .filter((block) => block?.type === 'text' && typeof block.text === 'string')
      .map((block) => block.text).join('\n');
    const plan = composePlan(text, { isCommand, parseInterval });
    if (plan) plans.push({ ...plan, controls: messageControls(text, plan) });
  }
  return plans;
}


export const RESTART_STATUS_PATH = '/api/dsh-claude-ui/restart/status';
export const RESTART_STATUS_METHOD = 'dsh-claude-ui/restart/status';
export const RESTART_STATUS_MAX_BYTES = 16 * 1024;
/** Tope de /rename: lo que cabe en la barra lateral y la pestaña sin volverse un párrafo. */
export const RENAME_MAX_CHARS = 120;

/**
 * `hint` de los comandos que no llevan argumentos. Va entre paréntesis: el menú «/» del host lo pega
 * al nombre (`/insights (sin argumentos)`) y sin paréntesis parecía el uso literal del comando.
 * Es el mismo texto que usa `noArgs` en dsh-subagent-routing para reconocerlos.
 */
export const NO_ARGUMENTS_HINT = '(sin argumentos)';

/**
 * Ruta HTTP que la interfaz consulta al reconectarse: pid y arranque de este proceso más el último
 * intento de /restart. Mismo sobre RPC que las rutas de dsh-subagent-routing.
 */
export function createRestartStatusFetch(read = readRestartStatus) {
  return async (request) => {
    // El tipo de medio no distingue mayúsculas y admite espacios antes de `;` (RFC 9110): antes
    // `Application/JSON` o `application/json ; charset=utf-8` recibían 415.
    if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return new Response('Expected JSON', { status: 415 });
    // El pedido legítimo es un sobre sin payload (unos 100 bytes): se rechaza antes de parsear algo enorme,
    // y un rpcId largo no se devuelve tal cual.
    if (Number(request.headers.get('content-length')) > RESTART_STATUS_MAX_BYTES) return new Response('Request body too large', { status: 413 });
    let text;
    try { text = await request.text(); } catch { return new Response('Invalid JSON', { status: 400 }); }
    if (Buffer.byteLength(text, 'utf8') > RESTART_STATUS_MAX_BYTES) return new Response('Request body too large', { status: 413 });
    let body;
    try { body = JSON.parse(text); } catch { return new Response('Invalid JSON', { status: 400 }); }
    if (body?.type !== 'client-request' || typeof body.rpcId !== 'string' || body.rpcId.length > 256 || body.method !== RESTART_STATUS_METHOD) return new Response('Invalid RPC envelope', { status: 400 });
    let result;
    try { result = { ok: true, value: read() }; } catch (error) { result = { ok: false, error: { code: 'RESTART_STATUS_UNAVAILABLE', message: error?.message ?? String(error) } }; }
    return Response.json({ type: 'server-response', rpcId: body.rpcId, result });
  };
}


/**
 * Slash commands of the host half. `ctx` is optional so the unit tests can build
 * the definitions without a Cordis scope; every command tolerates a missing service.
 */
// /restart: reinicia DSH desde el chat con confirmación; los helpers viven en ./restart.js.

export {
  RESTART_CONFIRM_ID,
  RESTART_LAUNCHER_MUTEX,
  RESTART_OPTION_CANCEL,
  RESTART_OPTION_YES,
  RESTART_SPAWN_TIMEOUT_MS,
  askRestartConfirmation,
  isDshBinScript,
  isNodeExecutable,
  launchRestart,
  performRestart,
  quoteWindowsArgument,
  restartHelperScript,
  restartPlan,
  restartPort,
  restartPromptText,
  writeRestartScript,
} from './restart.js';

/**
 * Lo que un reinicio corta o pierde, para decirlo ANTES de confirmar. Los loops viven en memoria y
 * se pierden; los objetivos quedan guardados, pero al volver a abrir la sesión no siguen solos
 * hasta un /goal resume. Las sesiones del navegador interno (servicio `dshBrowser` de dsh-browser)
 * se cierran: un chat que la persona usa con el navegador abierto lo pierde sin aviso. Los subagentes
 * que están trabajando y los trabajos en segundo plano también se cortan (si sus servicios están).
 * @param {{agents?:{roots?:()=>object[], list?:()=>object[]}, goals?:{get?:(agent:object)=>object|undefined}, loops?:{list?:()=>object[], pausedFor?:(agent:object)=>object|undefined}, browser?:{openSessions?:()=>number}, jobs?:{list?:(owner?:string)=>object[]}, current?:object}} sources
 * @returns {string[]}
 */
/**
 * Subagente real, no un chat raíz bifurcado con `/fork`: el fork lleva `parentSession` con `isSeeded`,
 * así que contarlo como subagente duplicaba el mismo chat en «trabajando» y «subagente».
 */
function isSubagentHeader(header) {
  if (!header || typeof header !== 'object') return false;
  if (header.origin === 'subagent') return true;
  if (Number.isSafeInteger(header.delegationDepth) && header.delegationDepth > 0) return true;
  if (header.isSeeded === true) return false;
  return Boolean(header.parentSession);
}

export function restartImpact({ agents, goals, loops, browser, jobs, current } = {}) {
  let roots = [];
  try { roots = typeof agents?.roots === 'function' ? agents.roots() : []; } catch { roots = []; }
  if (!Array.isArray(roots)) roots = [];
  const busy = roots.filter((agent) => agent !== current && agent?.status !== undefined && agent.status !== 'idle').length;
  let running = 0;
  for (const agent of roots) {
    try {
      const goal = goals?.get?.(agent);
      if (goal?.phase === 'active' && goal.activation === 'armed') running += 1;
    } catch { /* sin goals */ }
  }
  // Igual que agentes, objetivos y navegador: un registro de loops que falla no impide reiniciar ni
  // simular; antes la excepción salía cruda en lugar de la confirmación.
  let activeLoops = 0;
  let pausedLoops = 0;
  try { activeLoops = typeof loops?.list === 'function' ? loops.list().length : 0; } catch { activeLoops = 0; }
  try { pausedLoops = typeof loops?.pausedFor === 'function' ? roots.filter((agent) => loops.pausedFor(agent) !== undefined).length : 0; } catch { pausedLoops = 0; }
  let browsers = 0;
  try { browsers = Number(browser?.openSessions?.()) || 0; } catch { browsers = 0; }
  // Subagentes vivos: los que cuelgan de un chat y todavía trabajan. Un subagente terminado queda en la
  // lista con su estado, así que se cuenta solo lo que no está en reposo.
  let subagents = 0;
  try {
    const liveAgents = typeof agents?.list === 'function' ? agents.list() : [];
    if (Array.isArray(liveAgents)) {
      subagents = liveAgents.filter((agent) => agent !== current
        && isSubagentHeader(agent?.session?.header)
        && agent?.status !== undefined && agent.status !== 'idle').length;
    }
  } catch { subagents = 0; }
  // Trabajos en segundo plano en marcha, por chat: el mismo id no se cuenta dos veces y un chat cuyo
  // registro falla no esconde los demás.
  const jobIds = new Set();
  for (const agent of roots) {
    try {
      for (const job of jobs?.list?.(agent?.id) ?? []) {
        if ((job?.status === 'running' || job?.status === 'stopping') && job?.id !== undefined) jobIds.add(String(job.id));
      }
    } catch { /* sin trabajos para ese chat */ }
  }
  const backgroundJobs = jobIds.size;
  const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
  const lines = [];
  if (busy > 0) lines.push(`${busy === 1 ? 'Hay 1 chat trabajando' : `Hay ${busy} chats trabajando`} además de este: ${busy === 1 ? 'se corta' : 'se cortan'}.`);
  if (subagents > 0) lines.push(subagents === 1 ? 'Hay 1 subagente trabajando: se corta.' : `Hay ${subagents} subagentes trabajando: se cortan.`);
  if (backgroundJobs > 0) lines.push(backgroundJobs === 1 ? 'Hay 1 trabajo en segundo plano en marcha: se corta.' : `Hay ${backgroundJobs} trabajos en segundo plano en marcha: se cortan.`);
  if (browsers > 0) lines.push(`${browsers === 1 ? 'Hay 1 sesión del navegador interno abierta' : `Hay ${browsers} sesiones del navegador interno abiertas`} (de este u otros chats): ${browsers === 1 ? 'se cierra' : 'se cierran'} con sus pestañas.`);
  if (activeLoops + pausedLoops > 0) lines.push(`${plural(activeLoops + pausedLoops, 'loop', 'loops')} (${activeLoops} ${activeLoops === 1 ? 'activo' : 'activos'}, ${pausedLoops} en pausa) se ${activeLoops + pausedLoops === 1 ? 'pierde' : 'pierden'}: viven en memoria. Después hay que volver a crearlos con /loop.`);
  if (running > 0) lines.push(`${plural(running, 'objetivo en marcha queda guardado', 'objetivos en marcha quedan guardados')}, pero no ${running === 1 ? 'sigue' : 'siguen'} solo${running === 1 ? '' : 's'} hasta /goal resume.`);
  return lines;
}

export function createCommands(loopManager, ctx, getSettingsScope, memory = createPersonalMemory(), browserMemory) {
  const service = (serviceName) => typeof ctx?.get === 'function' ? ctx.get(serviceName) : ctx?.[serviceName];
  const settingsScope = () => (typeof getSettingsScope === 'function' ? getSettingsScope() : getSettingsScope);

  // /loop con un comando al inicio: se ejecuta una vez y el loop repite el resto.

  const commandsService = () => {
    const commands = service('commands');
    return commands && typeof commands.execute === 'function' ? commands : undefined;
  };

  /** ¿El nombre corresponde a un comando que este agente tiene registrado? */
  const isKnownCommand = (agent, commandName) => {
    const commands = commandsService();
    if (commands === undefined || typeof commands.find !== 'function') return false;
    try {
      return commands.find(agent, commandName) !== undefined;
    } catch {
      return false;
    }
  };

  // La señal es la del /loop que lo pidió: antes se pasaba una nueva que nunca se abortaba, así que
  // cancelar el /loop no cortaba el comando inicial.
  const takesNoArguments = (agent, commandName) => {
    try {
      return commandsService()?.find?.(agent, commandName)?.input?.hint === NO_ARGUMENTS_HINT;
    } catch {
      return false;
    }
  };

  const executeKnownCommand = async (agent, line, signal) => {
    const commands = commandsService();
    if (commands === undefined) return undefined;
    return await commands.execute(agent, line, [], signal ?? new AbortController().signal);
  };

  /**
   * Aviso de doble impulsor: con un goal activo, el dominio del goal ya encola sus propias rondas,
   * así que sumarle un loop duplica los turnos (una ronda del loop y otra del goal, turnos de por
   * medio). Antes eso pasaba en silencio con `/loop /goal …`.
   */
  function goalWarning(agent) {
    const goals = service('goals');
    if (!goals || typeof goals.get !== 'function') return '';
    try {
      const goal = goals.get(agent);
      return goal && goal.phase === 'active'
        ? 'Ojo: hay un goal activo y el goal también encola sus propias rondas; van a convivir dos impulsores. /goal pause o /goal clear si quieres solo el loop.'
        : '';
    } catch {
      return '';
    }
  }

  function launchLoop(agent, parsed, note) {
    const replaced = loopManager.get(agent) !== undefined;
    const pausedBefore = replaced ? undefined : loopManager.pausedFor?.(agent);
    const state = loopManager.start(agent, parsed);
    const warning = goalWarning(agent);
    const discarded = pausedBefore ? `Descarté el loop que estaba en pausa (${iterations(pausedBefore.iterations)}).` : '';
    const tail = [note, discarded, warning].filter((line) => line !== '').map((line) => `\n${line}`).join('');
    const head = replaced ? 'Loop reemplazado' : 'Loop iniciado';
    if (parsed.kind === 'fixed') {
      const first = state.iterations > 0 ? 'primera ronda en cola' : 'agente ocupado, primera ronda en el próximo tick';
      return { kind: 'success', text: `${head}: cada ${formatInterval(parsed.intervalMs)} (${first}). /loop stop para detener.${tail}` };
    }
    return { kind: 'success', text: `${head} a ritmo propio (≥60s entre rondas, termina con ${LOOP_DONE}). /loop stop para detener.${tail}` };
  }

  /**
   * Arranca el loop ejecutando antes un comando puesto al inicio del prompt.
   * @param {object} agent
   * @param {{kind:'fixed'|'self', prompt:string, intervalMs?:number}} parsed
   */
  async function startLoop(agent, parsed, signal) {
    const split = splitLeadingCommand(parsed.prompt, (commandName) => isKnownCommand(agent, commandName));
    if (split.kind === 'none') return launchLoop(agent, parsed, '');
    if (split.kind === 'unknown') {
      return launchLoop(agent, parsed, `Aviso: el prompt empieza con /${split.name}, que no es un comando registrado; se repite como texto.`);
    }
    if (split.name === 'loop') {
      return { kind: 'error', text: `No anides /loop dentro de /loop.\n${LOOP_USAGE}` };
    }
    let executed;
    try {
      // Los comandos sin argumentos rechazan texto de más: corren solos y el resto queda como prompt.
      const line = takesNoArguments(agent, split.name) ? `/${split.name}` : split.line;
      executed = await executeKnownCommand(agent, line, signal);
    } catch (error) {
      // Un comando que lanza llegaba al host como error crudo, sin decir que el loop no arrancó.
      return { kind: 'error', text: `El comando /${split.name} falló: ${oneLine(error?.message ?? String(error))}\nNo inicié el loop.` };
    }
    if (signal?.aborted) return { kind: 'error', text: `Se canceló /loop mientras corría /${split.name}; no inicié el loop.` };
    if (executed === undefined) {
      return launchLoop(agent, parsed, `Aviso: el registro de comandos no está disponible, así que /${split.name} se repite como texto.`);
    }
    const result = executed.result ?? {};
    const summary = `Comando /${split.name} ejecutado: ${oneLine(result.text ?? result.kind ?? 'sin detalle')}`;
    if (result.kind === 'error') {
      return { kind: 'error', text: `${summary}\nNo inicié el loop: el comando inicial falló.` };
    }
    if (split.name === 'goal') {
      const objective = split.rest === '' ? '' : ` Objetivo: «${oneLine(split.rest)}».`;
      return { kind: 'success', text: `${summary}${objective}\nNo inicié un loop: el goal ya se continúa solo y sumarle rondas duplicaría los turnos. Para rondas por tiempo usa /loop <intervalo> <prompt>.` };
    }
    if (split.rest === '') {
      return { kind: 'success', text: `${summary}\nNo inicié el loop: después del comando no queda prompt para repetir.` };
    }
    return launchLoop(agent, { ...parsed, prompt: split.rest }, summary);
  }

  return [
    {
      name: 'init',
      description: 'Analiza el repositorio y crea/actualiza AGENTS.md',
      input: { hint: '[instrucciones extra]' },
      handler: ({ agent, rawInput }) => {
        queuePrompt(agent, buildPrompt('init', rawInput), 'init');
        return { kind: 'success', text: 'Analizando el repositorio para crear/actualizar AGENTS.md…' };
      },
    },
    {
      name: 'review',
      description: 'Revisa los cambios actuales en busca de bugs (sin editar)',
      input: { hint: '[alcance]' },
      handler: ({ agent, rawInput }) => {
        queuePrompt(agent, buildPrompt('review', rawInput), 'review');
        const scope = String(rawInput ?? '').trim();
        return { kind: 'success', text: scope ? `Revisión en cola: ${scope}` : 'Revisión de los cambios actuales en cola.' };
      },
    },
    {
      name: 'security-review',
      description: 'Revisión de seguridad de los cambios actuales (sin editar)',
      input: { hint: '[alcance]' },
      handler: ({ agent, rawInput }) => {
        queuePrompt(agent, buildPrompt('security-review', rawInput), 'security-review');
        const scope = String(rawInput ?? '').trim();
        return { kind: 'success', text: scope ? `Revisión de seguridad en cola: ${scope}` : 'Revisión de seguridad de los cambios actuales en cola.' };
      },
    },
    {
      name: 'loop',
      description: 'Repetir un prompt cada cierto tiempo (/loop 5m <prompt>) o a ritmo propio (/loop <prompt>); pause, resume, stop',
      input: { hint: '[30s|5m|1h] <prompt> | pause | resume | stop' },
      handler: async ({ agent, rawInput, signal }) => {
        const parsed = parseLoopArgs(rawInput);
        switch (parsed.kind) {
          case 'error':
            return { kind: 'error', text: parsed.text };
          case 'status': {
            const state = loopManager.get(agent);
            if (state) return { kind: 'success', text: describeLoop(state, loopManager.now?.()) };
            return { kind: 'success', text: describeIdleLoop(loopManager, agent) };
          }
          case 'stop': {
            const state = loopManager.stop(agent, 'detenido con /loop stop');
            return state
              ? { kind: 'success', text: `Loop detenido tras ${iterations(state.iterations)}.` }
              : { kind: 'success', text: 'No hay loop activo.' };
          }
          case 'pause': {
            const snapshot = loopManager.pause(agent);
            if (snapshot) return { kind: 'success', text: `Loop en pausa tras ${iterations(snapshot.iterations)} (${loopMode(snapshot)}). /loop resume para seguir.` };
            const already = loopManager.pausedFor?.(agent);
            return already
              ? { kind: 'success', text: `El loop ya está en pausa (${loopMode(already)}, ${iterations(already.iterations)}). /loop resume para seguir.` }
              : { kind: 'success', text: 'No hay loop activo para pausar.' };
          }
          case 'resume': {
            const active = loopManager.get(agent);
            if (active) return { kind: 'success', text: `El loop ya está activo.\n${describeLoop(active, loopManager.now?.())}` };
            const resumed = loopManager.resume(agent);
            if (!resumed) return { kind: 'success', text: 'No hay loop pausado. /loop <prompt> para iniciar uno.' };
            return { kind: 'success', text: `Loop reanudado desde ${iterations(resumed.iterations)} (${loopMode(resumed)}). /loop pause para pausar, /loop stop para detener.` };
          }
          case 'fixed':
          case 'self':
            return startLoop(agent, parsed, signal);
          default:
            return { kind: 'error', text: LOOP_USAGE };
        }
      },
    },
    {
      name: 'rename',
      description: 'Renombrar la sesión actual',
      input: { hint: '<título>' },
      handler: ({ agent, rawInput }) => {
        const title = String(rawInput ?? '').trim();
        if (title === '') return { kind: 'error', text: 'Uso: /rename <título>. Ejemplo: /rename Migración a 0.2' };
        // Un título enorme (un párrafo pegado por error) desbordaba la barra lateral y la pestaña.
        if (title.length > RENAME_MAX_CHARS) return { kind: 'error', text: `El título tiene ${title.length} caracteres; el máximo es ${RENAME_MAX_CHARS}. Usa uno corto, por ejemplo: /rename Migración a 0.2` };
        const titles = service('sessionTitle');
        if (!titles || typeof titles.rename !== 'function') {
          return { kind: 'error', text: 'El servicio de títulos no está disponible en este perfil.' };
        }
        try {
          const snapshot = titles.rename(agent.session, title);
          return { kind: 'success', text: `Sesión renombrada: ${snapshot?.title ?? title}` };
        } catch (error) {
          return { kind: 'error', text: `No se pudo renombrar: ${error?.message ?? String(error)}` };
        }
      },
    },
    {
      name: 'insights',
      description: 'Resumen de la sesión: turnos, tokens, modelo y herramientas más usadas',
      input: { hint: NO_ARGUMENTS_HINT },
      handler: ({ agent, rawInput }) => {
        const args = String(rawInput ?? '').trim();
        if (args !== '') return { kind: 'error', text: 'Uso: /insights (no lleva argumentos).' };
        return { kind: 'success', text: readInsights(ctx, agent) };
      },
    },
    {
      name: 'preferencias',
      description: 'Ver o modificar las preferencias personales que se aplican en todos los proyectos',
      recordInput: false,
      input: { hint: '[agregar <texto> | quitar <id> | capturas | auto off]' },
      handler: ({ agent, rawInput }) => {
        const args = String(rawInput ?? '').trim();
        if (browserMemory && args === 'auto off') {
          browserMemory.revoke();
          return { kind: 'success', text: 'Captura automática desactivada.' };
        }
        if (browserMemory && args === 'capturas') return { kind: 'success', text: browserMemory.describe(agent?.session) };
        try { return memory.preferences(args); }
        catch (error) { return { kind: 'error', text: `No pude cambiar las preferencias: ${error.message}` }; }
      },
    },
    {
      name: 'learn',
      description: 'Lecciones del proyecto: guardar, listar, olvidar o revisar sugerencias',
      input: { hint: '[<lección> | list | olvidar <n>]' },
      handler: ({ agent, rawInput }) => {
        const lesson = String(rawInput ?? '').trim();
        const cwd = agent?.session?.header?.cwd;
        const noCwd = typeof cwd !== 'string' || cwd === '';
        if (/^(?:sugerir|pendientes|aceptar|descartar|deshacer)(?:\s|$)/u.test(lesson)) {
          try { return memory.review(lesson, cwd); }
          catch (error) { return { kind: 'error', text: `No pude actualizar la memoria: ${error.message}` }; }
        }
        if (/^(?:list|lista|listar|ver|mostrar)$/iu.test(lesson)) {
          if (noCwd) return { kind: 'error', text: 'La sesión no tiene directorio de trabajo.' };
          return { kind: 'success', text: listLearnings(cwd) };
        }
        const forget = /^(?:olvidar|olvid[aá]|forget|borrar|quitar|eliminar)(?:\s+(.*))?$/iu.exec(lesson);
        if (forget) {
          if (noCwd) return { kind: 'error', text: 'La sesión no tiene directorio de trabajo.' };
          const value = String(forget[1] ?? '').trim();
          if (!/^\d+$/u.test(value)) return { kind: 'error', text: 'Uso: /learn olvidar <n> (el número sale de /learn list). Ejemplo: /learn olvidar 2' };
          try {
            const removed = forgetLearning(cwd, Number(value));
            return { kind: 'success', text: `Lección ${value} olvidada: ${removed}\nDesde el próximo turno ya no se le pasa al modelo.` };
          } catch (error) {
            return { kind: 'error', text: `No pude olvidar la lección: ${error?.message ?? String(error)}` };
          }
        }
        if (lesson === '') {
          try {
            queuePrompt(agent, LEARN_PROMPT, 'learn');
          } catch (error) {
            return { kind: 'error', text: `No pude solicitar la revisión de lecciones: ${error?.message ?? String(error)}` };
          }
          return { kind: 'success', text: 'Revisión pendiente. El agente solo guardará lecciones verificables. Comprueba el resultado con /learn list o guarda una directamente con /learn <texto>.' };
        }
        if (noCwd) {
          return { kind: 'error', text: 'La sesión no tiene directorio de trabajo; no sé dónde guardar la lección.' };
        }
        try {
          const file = appendLearning(cwd, lesson);
          return { kind: 'success', text: `Lección guardada en ${file}: ${lesson.replace(/\s+/gu, ' ')}\nSe le pasa al modelo desde el próximo turno. /learn list las muestra.` };
        } catch (error) {
          if (error?.code === 'LEARN_DUPLICATE') return { kind: 'success', text: `No la guardé de nuevo: ${error.message}. /learn list las muestra.` };
          return { kind: 'error', text: `No se pudo guardar la lección: ${error?.message ?? String(error)}` };
        }
      },
    },
    {
      name: 'grill-me',
      description: 'Interrogatorio adversarial del plan o la implementación, de a una pregunta, hasta entender lo mismo',
      input: { hint: '[tema]' },
      handler: ({ agent, rawInput }) => {
        queuePrompt(agent, buildGrillPrompt(rawInput), 'grill-me');
        const topic = String(rawInput ?? '').trim();
        return { kind: 'success', text: topic ? `Interrogatorio en cola sobre: ${topic}` : 'Interrogatorio en cola sobre el trabajo actual.' };
      },
    },
    {
      name: 'prices',
      description: 'Ver o fijar precios por modelo para /cost (USD por millón de tokens)',
      input: { hint: '[<modelo> <entrada> <salida> [caché lectura] [caché escritura] | remove <modelo>]' },
      handler: async ({ agent, rawInput }) => {
        const text = String(rawInput ?? '').trim();
        const scope = settingsScope();
        if (text === '') return { kind: 'success', text: describePrices(scope, sessionModels(agent)) };
        const parts = text.split(/\s+/u);
        // `Remove`, `REMOVE` o `quitar` también quitan: antes `/prices Remove x` fijaba un modelo «Remove».
        const removing = ['remove', 'quitar'].includes(parts[0].toLowerCase());
        try {
          if (removing ? parts.length !== 2 : parts.length < 3 || parts.length > 5) {
            throw new Error('Uso: /prices <modelo> <entrada> <salida> [caché lectura] [caché escritura] | /prices remove <modelo>. Ejemplo: /prices deepseek-v4 0.3 1.2 (USD por millón de tokens)');
          }
          if (removing) {
            const model = await removePrice(scope, parts[1]);
            return { kind: 'success', text: `Precio propio de ${model} eliminado.` };
          }
          const model = await setPrice(scope, parts[0], parts[1], parts[2], parts[3], parts[4]);
          const extra = [
            parts[3] === undefined ? '' : `caché lectura ${parts[3]}`,
            parts[4] === undefined ? '' : `caché escritura ${parts[4]}`,
          ].filter(Boolean).join(' · ');
          return { kind: 'success', text: `Precio de ${model}: entrada ${parts[1]} · salida ${parts[2]}${extra ? ` · ${extra}` : ' (caché a precio de entrada)'} (USD por millón de tokens).` };
        } catch (error) {
          return { kind: 'error', text: error?.message ?? String(error) };
        }
      },
    },
    {
      name: 'restart',
      description: 'Reinicia CLDESH para aplicar cambios de servidor (pide confirmación en una pestaña)',
      input: { hint: '[--simular]' },
      handler: async ({ agent, rawInput, signal }) => {
        const arg = String(rawInput ?? '').trim().toLowerCase();
        if (arg !== '' && !['--simular', 'simular', 'dry-run', '--dry-run'].includes(arg)) {
          return { kind: 'error', text: `No entiendo «${String(rawInput).trim()}». Uso: /restart (pide confirmación) · /restart --simular (muestra qué haría, sin reiniciar).` };
        }
        const plan = restartPlan();
        const impact = restartImpact({ agents: service('agents'), goals: service('goals'), loops: loopManager, browser: service('dshBrowser'), jobs: service('jobs'), current: agent });
        if (arg !== '') {
          const lines = ['Simulación (no se reinicia nada).'];
          if (plan.kind === 'ok') {
            lines.push(
              `Comando que se ejecutaría: ${plan.commandLine}`,
              `Proceso actual: pid ${plan.pid} · home ${plan.home} · puerto ${plan.port ?? 'desconocido'}.`,
              `El reinicio pide confirmación y, si el arranque nuevo falla, deja el registro en ${plan.logPath}.`,
            );
          } else {
            lines.push(`Reinicio real RECHAZADO: ${plan.text}`);
          }
          lines.push(impact.length > 0 ? `Si reinicias ahora:\n- ${impact.join('\n- ')}` : 'No hay otros chats trabajando, subagentes activos, trabajos en segundo plano, sesiones del navegador abiertas, loops ni objetivos en marcha que se corten.');
          return { kind: 'success', text: lines.join('\n') };
        }
        return await performRestart({ plan, questions: service('userQuestions'), agent, signal, impact });
      },
    },
    {
      // No `export`: ese nombre es del host (session-log-export, descarga el ZIP de registros) y
      // registrar uno igual impide que DSH arranque ("command \"export\" is already registered").
      name: 'transcript',
      description: 'Guardar esta conversación como Markdown legible en el espacio de trabajo',
      input: { hint: '[archivo.md]' },
      handler: ({ agent, rawInput }) => {
        const session = agent?.session;
        if (!session) return { kind: 'error', text: 'No hay sesión activa.' };
        const title = projectionState(ctx, session, ['title'])?.title || 'Conversación';
        try {
          const target = resolveExportPath(session.header?.cwd, rawInput, title);
          const events = typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : [];
          writeExport(target, renderTranscriptMarkdown(events, { title, sessionId: session.id ?? '' }));
          return { kind: 'success', text: `Conversación guardada en ${target}` };
        } catch (error) {
          const text = error?.code === 'EEXIST' ? 'Ya existe un archivo con ese nombre; elige otro.' : (error?.message ?? String(error));
          return { kind: 'error', text: `No pude exportar: ${text}` };
        }
      },
    },
    {
      name: 'todos',
      description: 'Mostrar la lista de tareas de la sesión',
      input: { hint: NO_ARGUMENTS_HINT },
      handler: ({ agent, rawInput }) => {
        const args = String(rawInput ?? '').trim();
        if (args !== '') return { kind: 'error', text: 'Uso: /todos (no lleva argumentos).' };
        return { kind: 'success', text: describeTodos(ctx, agent) };
      },
    },
    {
      name: 'schedule',
      description: 'Ver recordatorios activos o pedir uno nuevo',
      input: { hint: '[<cuándo> <texto>]' },
      handler: ({ agent, rawInput }) => {
        const args = String(rawInput ?? '').trim();
        if (args !== '') {
          queuePrompt(agent, buildSchedulePrompt(args), 'schedule');
          return { kind: 'success', text: `Pidiendo el recordatorio: ${args}` };
        }
        return { kind: 'success', text: describeSchedules(ctx, agent) };
      },
    },
  ];
}

/** Valor actual de un campo de Config: referencia `volatile` (`.get()`) o valor plano. */
const configValue = (field) => (field && typeof field.get === 'function' ? field.get() : field);

export function apply(ctx, config) {
  const memory = createPersonalMemory();
  const browserMemory = createMemoryBrowser({ secure: () => ctx.get?.('webServer')?.protocol === 'https:' });
  const notices = new WeakMap();
  browserMemory.describe = (session) => [
    `Captura automática: ${browserMemory.active() ? 'hay un navegador vinculado' : 'desactivada'}.`,
    ...(notices.get(session) ?? []).slice().reverse(),
  ].join('\n');
  if (typeof ctx.inject === 'function') {
    registerAgentAccess(ctx);
    registerBootFiles(ctx);
    ctx.inject(['connection'], (scope) => {
      scope.effect(() => scope.connection.fetch.register({ path: MEMORY_LINK, methods: ['GET'], requestBody: 'buffered', fetch: browserMemory.redeem }));
    });
  }
  const lookStore = registerLook(ctx);
  if (typeof ctx.on === 'function') {
    ctx.on('webserver/index-inject', (table) => {
      if (!Array.isArray(table)) return;
      const look = lookStore?.read();
      if (look) table.push({ kind: 'script', placement: 'head', text: lookScript({ look, custom: look.icon === CUSTOM_ICON ? lookStore.custom() : null }) });
      table.push(...bootScreenInjections({}, look));
    });
    ctx.on('connection/request', browserMemory.request);
    ctx.on('agent/inbox/inserted', ({ agent, message }) => browserMemory.inserted(agent, message));
    ctx.on('session/event', (session, event) => {
      if (event.type !== 'user/message') return;
      const text = browserMemory.admitted(session, event.data);
      if (text === undefined) return;
      queueMicrotask(() => {
        let line;
        try {
          const result = memory.suggest(text, session.header?.cwd, true);
          if (result) line = result.status === 'guardada'
            ? `Preferencia global guardada · /learn deshacer ${result.id}`
            : `Sugerencia ${result.id} pendiente · /learn pendientes`;
        } catch { line = 'No pude guardar la corrección automáticamente. Revisa /learn pendientes.'; }
        if (line) notices.set(session, [...(notices.get(session) ?? []).slice(-19), line]);
      });
    });
  }
  let settingsScope;
  if (typeof ctx.inject === 'function') {
    ctx.inject(['settings'], (sctx) => {
      const settings = sctx.settings;
      if (typeof settings.register === 'function') {
        // Host 0.1.x: el servicio de ajustes registra el namespace.
        settingsScope = {
          ...settings.register(name, Config, { base: Config({}) }),
          ...(typeof settings.mutate === 'function' ? { mutate: (ops) => settings.mutate(name, ops) } : {}),
        };
        return;
      }
      // Host 0.2.x: los ajustes son la Config de la propia entrada del perfil. Se lee de las
      // referencias volátiles y se escribe con `settings.mutate(<id de la entrada>, ops)`.
      const ns = () => ctx.fiber?.entry?.options?.id ?? name;
      settingsScope = {
        // 0.3.x (Cordis 4.2): cada resolución del schema crea refs volátiles nuevas; el config que
        // llegó a `apply` queda viejo tras un `settings.mutate`. La fuente vigente es `ctx.fiber.effectiveConfig`.
        get: () => {
          const current = ctx.fiber?.effectiveConfig ?? ctx.fiber?._effectiveConfig ?? config;
          return Object.fromEntries(Object.keys(Config.dict ?? {}).map((key) => [key, configValue(current?.[key])]));
        },
        ...(typeof settings.mutate === 'function' ? { mutate: (ops) => settings.mutate(ns(), ops) } : {}),
      };
    });
  }
  // Lista de tareas que sobrevive a turnos nuevos (TASK_PROJECTION) y estado de `loop` para la línea de estado.
  // Opcional: sin el registro de proyecciones se usa `todos` del host y no aparece el segmento del loop.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['sessionProjections'], (pctx) => {
      for (const register of [registerTaskProjection, registerSummaryProjection, registerChapterProjection, registerLoopProjection]) {
        const dispose = register(pctx.sessionProjections);
        if (typeof dispose === 'function' && typeof pctx.effect === 'function') pctx.effect(() => dispose);
      }
    });
  }
  // Estado del reinicio para el aviso de conexión del cliente. Opcional: sin `connection` no hay ruta
  // y el cliente solo muestra «reconectando», sin el resultado del reinicio.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (cctx) => {
      if (typeof cctx.connection?.fetch?.register !== 'function') return;
      cctx.effect(() => cctx.connection.fetch.register({ path: RESTART_STATUS_PATH, methods: ['POST'], requestBody: 'buffered', fetch: createRestartStatusFetch() }));
    });
  }
  // Agente del Chat lateral: el panel crea el hilo con el preset del chat padre y no deja cambiarlo.
  // La ruta remota del host se niega con `session/agent-busy` en las sesiones hijas, así que el cambio
  // pasa por el registro de presets con el agente vivo (ver lib/sidechat-agent.js).
  if (typeof ctx.inject === 'function') {
    const optionalService = (name) => { try { return ctx.get?.(name); } catch { return undefined; } };
    ctx.inject(['connection'], (cctx) => {
      if (typeof cctx.connection?.fetch?.register !== 'function') return;
      cctx.effect(() => cctx.connection.fetch.register({
        path: SIDECHAT_AGENT_PATH,
        methods: ['POST'],
        requestBody: 'streaming',
        fetch: createSidechatAgentFetch({
          agents: () => optionalService('agents'),
          agentPresets: () => optionalService('agentPresets'),
          sessionProjections: () => optionalService('sessionProjections'),
        }),
      }));
    });
  }
  // `{{cwd}}` de la persona: sin esto, en 0.2.x todo turno del preset falla al armar el prompt.
  if (typeof ctx.inject === 'function') {
    ctx.inject(['systemPrompt'], (spctx) => {
      spctx.effect(() => registerCwdVariable(spctx.systemPrompt) ?? (() => {}), 'claude-ui.prompt-cwd()');
    });
  }
  if (typeof ctx.inject === 'function') {
    ctx.inject(['permissionPresets'], (pctx) => {
      const presets = pctx.permissionPresets;
      if (!presets || typeof presets.optionOf !== 'function') return;
      const originalOptionOf = presets.optionOf.bind(presets);
      const descriptionsEs = {
        'Current sandbox and approval settings do not match a preset.': 'El aislamiento y la aprobación actuales no coinciden con un modo predefinido.',
        'Write inside the workspace and permitted temporary directories; wider retries require approval.': 'Escribir en el espacio de trabajo y en directorios temporales permitidos; fuera de ellos pide aprobación.',
        'Full file access without approval prompts.': 'Acceso total a archivos sin pedir aprobación.',
      };
      pctx.effect(() => {
        presets.optionOf = (presetName) => {
          const opt = originalOptionOf(presetName);
          if (!opt || typeof opt !== 'object') return opt;
          const next = { ...opt };
          if (next.value === 'custom' && next.name === 'Custom') next.name = 'Personalizado';
          if (typeof next.description === 'string' && descriptionsEs[next.description]) {
            next.description = descriptionsEs[next.description];
          }
          return next;
        };
        return () => { presets.optionOf = originalOptionOf; };
      }, 'claude-ui.permissionPresets()');
    });
  }
  // «Mostrar en el Explorador» de las tarjetas de archivos: el del host falla con acentos y deja la
  // ventana detrás de DSH (reveal.js). El cliente desvía ahí el pedido; sin esta ruta usa la del host.
  registerReveal(ctx);
  // Cada transición de /loop deja un registro en el log de la sesión (start, tick, next, pause, stop):
  // es lo que hace que la línea de estado siga diciendo que hay un loop después de recargar. La carga
  // del módulo del host se precalienta para que la primera transición escriba sin esperar.
  void warmLoopRecordApi();
  const loopManager = createLoopManager(ctx, {
    onTransition: (payload, agent) => { appendLoopRecord(agent?.session, payload); },
  });
  // Lecciones de /learn: al primer paso de cada turno se inyectan si cambiaron desde la última vez
  // en esta sesión (mismo patrón que time-context). Cualquier fallo se ignora: nunca corta el turno.
  // Además, en cada paso, los archivos que otro cambió desde que este agente los vio (stale-files.js).
  const staleFiles = createStaleFileTracker();
  // Cada pieza del pre-step falla sola: antes un error en las lecciones (p. ej. `snapshotEvents` que
  // lanza) se llevaba también el estilo y el recordatorio de idioma, y no dejaba rastro. Ahora se avisa
  // una vez por pieza y motivo, y lo demás se inyecta igual.
  const seenStepErrors = new Set();
  const attemptStep = (label, fn) => {
    try { return fn(); } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const key = `${label}:${message}`;
      if (!seenStepErrors.has(key) && seenStepErrors.size < 64) {
        seenStepErrors.add(key);
        try { ctx.logger?.warn?.('claude-ui: no pude preparar %s para el turno (sigue sin eso): %s', label, message); } catch { /* diagnóstico no bloqueante */ }
      }
      return undefined;
    }
  };
  if (typeof ctx.on === 'function') {
    ctx.on('fs/observed', (target, observation, actor) => {
      try { staleFiles.observe(target, observation, actor); } catch { /* un registrador nunca hace fallar la herramienta */ }
    });
    ctx.on('agent/pre-step', async ({ agent, step, signal }, next) => {
      const decision = await next();
      if (decision?.kind === 'reject' || signal?.aborted) return decision;
      const extra = [];
      const add = (plugin, text) => {
        if (text !== undefined) extra.push(createUserMessage(text, { ...pluginSource(plugin), form: 'snapshot', sections: [{ name: plugin, text }] }));
      };
      const withExtra = () => (extra.length ? { ...decision, messages: [...(decision?.messages ?? []), ...extra] } : decision);
      // Sin aviso el host igual rechaza el edit sobre un archivo cambiado.
      attemptStep('el aviso de archivos cambiados', () => add(STALE_FILES_PLUGIN, staleFilesNote(staleFiles.changed(agent?.session, agent?.session?.header?.cwd))));
      if (step !== 1) return withExtra();
      const session = agent?.session;
      const byEvent = typeof session?.eventAt === 'function' && Number.isSafeInteger(session.seq);
      const events = byEvent
        ? (attemptStep('los mensajes recientes', () => recentHumanEvents(session, 5)) ?? [])
        : (attemptStep('los eventos de la sesión', () => (typeof session?.snapshotEvents === 'function' ? session.snapshotEvents() : [])) ?? []);
      attemptStep('las lecciones de /learn', () => {
        const previous = byEvent ? lastInjectedLearningsFromSession(session) : lastInjectedLearnings(events);
        const text = learningsContext(session?.header?.cwd, undefined, { throwOnReadError: true })
          ?? (previous === undefined ? undefined : NO_CURRENT_LEARNINGS);
        if (text !== undefined && previous !== text) add(LEARNINGS_PLUGIN, text);
      });
      // Igual que el recordatorio de idioma y el estilo de salida: se inyecta en cada turno para que
      // el modelo lo tenga fresco, sin depender de que el workspace tenga learnings.md.
      attemptStep('el recordatorio de razonamiento', () => add(THINKING_PLUGIN, THINKING_REMINDER));
      attemptStep('el estilo de salida', () => add(OUTPUT_STYLE_PLUGIN, outputStyleReminder(settingsScope)));
      attemptStep('el recordatorio de idioma', () => add(LANGUAGE_PLUGIN, languageReminder(events, decision?.messages ?? [])));
      return withExtra();
    // `prepend`: este oyente envuelve a los demás, así lo que agrega queda al final, después de la hora
    // (`time-context`), lo más cerca de la respuesta. Sin él, el recordatorio quedaba antes de la hora.
    }, { prepend: true });
    // Comandos escritos dentro de un mensaje («arregla el login /goal /grill-me»): el mensaje llega
    // entero y cada comando agrega su instrucción al turno, como hace el host con las skills.
    const agentService = (agent, serviceName) => {
      try { return agent?.ctx?.get?.(serviceName) ?? (typeof ctx.get === 'function' ? ctx.get(serviceName) : ctx[serviceName]); } catch { return undefined; }
    };
    ctx.on('agent/pre-step', async ({ agent, messages, signal }, next) => {
      const commands = agentService(agent, 'commands');
      const isCommand = (commandName) => {
        try { return commands?.find?.(agent, commandName) !== undefined; } catch { return false; }
      };
      // Solo chats de la persona: el texto de un subagente lo escribe el modelo. Un chat de /fork o
      // lateral también lleva `parentSession` y sí es de la persona (`isSubagentHeader`).
      const plans = attemptStep('los comandos del mensaje', () => (isSubagentHeader(agent?.session?.header) ? [] : messagePlans(messages, isCommand))) ?? [];
      // El modo plan se pide antes de `next()`: plan-mode lo confirma al armar este mismo paso. Va por
      // `/plan` porque el preset aísla el servicio `planMode` en su propio grupo.
      if (plans.some((plan) => plan.names.includes('plan')) && isCommand('plan')) {
        try { await commands.execute(agent, '/plan', [], signal ?? new AbortController().signal); }
        catch (error) { attemptStep('el modo plan', () => { throw error; }); }
      }
      const decision = await next();
      if (!plans.length || decision?.kind === 'reject' || signal?.aborted) return decision;
      // «pausa /goal», «listo /loop stop»: no es una tarea sino el control del comando, y corre como tal.
      const controls = new Map();
      for (const plan of plans) {
        for (const [commandName, input] of Object.entries(plan.controls ?? {})) {
          if (!isCommand(commandName)) continue;
          let result;
          try {
            const executed = await commands.execute(agent, `/${commandName} ${input}`, [], signal ?? new AbortController().signal);
            result = executed?.result?.text ?? 'sin detalle';
          } catch (error) { result = `falló: ${error?.message ?? String(error)}`; }
          controls.set(plan, { ...controls.get(plan), [commandName]: { input, result } });
        }
      }
      const injected = plans.flatMap((plan) => attemptStep('los comandos del mensaje', () => applyPlan(plan, {
        agent, goals: agentService(agent, 'goals'), loopManager, isAvailable: isCommand, controls: controls.get(plan),
      })) ?? []);
      if (!injected.length) return decision;
      return {
        ...decision,
        // El origen lleva prefijo: `goal` está reservado para los mensajes del dominio de objetivos, y uno
        // ajeno con ese nombre deja su estado ilegible para todo el chat (GOAL_STATE_CORRUPT).
        messages: [...(decision?.messages ?? []), ...injected.map(({ name: command, text }) => createUserMessage(text, { ...pluginSource(`comando-${command}`), form: 'instructions' }))],
      };
    }, { prepend: true });
  }
  // Loop registry lifecycle: plugin disposal stops every loop; agent disposal stops its loop
  // (agent.ctx.effect already unwinds it — this listener is a belt-and-braces fallback).
  // El efecto debe devolver un disposer: con el cuerpo pasado directo, su retorno (`true` de `ctx.on`) quedaba
  // como disposer y nada se desmontaba.
  ctx.effect(() => {
    const stopDisposed = typeof ctx.on === 'function'
      ? ctx.on('agent/disposed', ({ agent }) => { loopManager.discard(agent); })
      : undefined;
    return () => {
      try { stopDisposed?.(); } catch { /* ignore */ }
      loopManager.stopAll('plugin descargado');
    };
  }, 'claude-ui.loops()');
  for (const definition of [...createCommands(loopManager, ctx, () => settingsScope, memory, browserMemory), createAgyCommand()]) {
    ctx.effect(() => {
      // Un nombre que otro plugin ya registró no se pisa en silencio: `find(undefined, …)` consulta el
      // ámbito global (donde van estos comandos) y, si ya existe, se avisa y se deja el que estaba.
      const existing = typeof ctx.commands?.find === 'function' ? ctx.commands.find(undefined, definition.name) : undefined;
      if (existing !== undefined) {
        try { ctx.logger?.warn?.('claude-ui: /%s ya estaba registrado; no lo reemplazo', definition.name); } catch { /* diagnóstico no bloqueante */ }
        return () => {};
      }
      try {
        const dispose = ctx.commands.register(definition);
        return typeof dispose === 'function' ? dispose : () => {};
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        try { ctx.logger?.warn?.('claude-ui: no pude registrar /%s: %s', definition.name, message); } catch { /* diagnóstico no bloqueante */ }
        return () => {};
      }
    }, `claude-ui.command(${definition.name})`);
  }
}
