import { defineTool } from '@deepseek-ai/dsh-tools';
import { forkSessionFromAgent } from '../../dsh-subagent-routing/lib/commands-f7-f9.js';
import { readSessionTokenUsage, resolveCurrentAgentConfig } from '../../dsh-subagent-routing/lib/usage-accounting.js';
import { cacheHitPercent } from '../../dsh-subagent-metrics/lib/metrics.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createSessionTools, fileStore, TOOL_TEXT } from './core.js';
import { createSessionSearch, SEARCH_TOOL_TEXT } from './search.js';
import { buildTurnSummaryDefinition } from './turn-summary.js';
import { buildChapterDefinition } from './chapter.js';
import { buildFindingsDefinition } from './findings.js';
import { registerStorage } from './storage.js';

export const name = 'session-tools';
// 'tools' es obligatorio: sin él Cordis no expone agent.ctx.tools a este plugin.
export const inject = ['agents', 'tools'];
export * from './core.js';
export * from './turn-summary.js';
export * from './chapter.js';
export * from './findings.js';
export * from './search.js';

/** Salida JSON: tools.register exige output { schema, render } y sin él lanza al registrar. */
const JSON_OUTPUT = Object.freeze({
  schema: { type: 'object', additionalProperties: true },
  render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
});

/** Definiciones de las herramientas del chat raíz (las tres de sesiones, `turn_summary` y `mark_chapter`). */
export function buildSessionToolDefinitions(state, define = defineTool) {
  return [
    define({
      name: 'start_session',
      description: TOOL_TEXT.start_session,
      parameters: {
        title: { type: 'string', required: true, description: 'Under 60 characters; names the task. Shown as the new chat\'s title.' },
        prompt: { type: 'string', required: true, description: 'The complete brief for the new chat (at least 40 characters): task, files or area, constraints, and what done looks like.' },
        initiation: { type: 'string', enum: ['offer', 'user_asked'], description: '"offer" (default) asks the user first; "user_asked" only when the user explicitly asked for a new chat.' },
        context: { type: 'string', enum: ['fresh', 'fork'], description: '"fresh" (default): only the prompt. "fork": a copy of this whole conversation plus the prompt.' },
        reason: { type: 'string', description: 'Optional one sentence for the user: why a separate chat helps.' },
      },
      output: JSON_OUTPUT,
      execute: (args, exec) => state.startSession(args, exec),
    }),
    define({
      name: 'hand_off_to_session',
      description: TOOL_TEXT.hand_off_to_session,
      parameters: {
        title: { type: 'string', required: true, description: 'Under 60 characters; names the task being moved.' },
        remaining_plan: { type: 'string', required: true, description: 'What is left to do: steps, files, what done looks like (at least 40 characters).' },
      },
      output: JSON_OUTPUT,
      execute: (args, exec) => state.handOffToSession(args, exec),
    }),
    define({
      name: 'list_sessions',
      description: TOOL_TEXT.list_sessions,
      parameters: {
        linked_only: { type: 'boolean', description: 'Only chats this one opened or that opened this one.' },
      },
      output: JSON_OUTPUT,
      execute: (args, exec) => state.listSessions(args, exec),
    }),
    define({
      name: 'send_session_message',
      description: TOOL_TEXT.send_session_message,
      parameters: {
        session_id: { type: 'string', required: true, description: 'Target chat id.' },
        message: { type: 'string', required: true, description: 'Plain text to deliver; make the first sentence self-contained.' },
      },
      output: JSON_OUTPUT,
      execute: (args, exec) => state.sendSessionMessage(args, exec),
    }),
    define({
      name: 'search_sessions',
      description: SEARCH_TOOL_TEXT,
      parameters: {
        query: { type: 'string', required: true, description: 'Literal text to find, at least 2 characters (case-insensitive; spaces match any whitespace).' },
        limit: { type: 'integer', description: 'Chats to return, 1–10 (default 5).' },
        include_current: { type: 'boolean', description: 'Also search this chat (default false).' },
        session_id: { type: 'string', description: 'Search only inside this chat (from an earlier result): up to 8 longer snippets.' },
      },
      output: JSON_OUTPUT,
      execute: (args, exec) => state.searchSessions(args, exec),
    }),
    buildTurnSummaryDefinition(define, JSON_OUTPUT),
    buildChapterDefinition(define, JSON_OUTPUT),
    buildFindingsDefinition(define),
  ];
}

/** Ruta HTTP de la interfaz de ramas (solo lectura). */
export const BRANCHES_PATH = '/api/dsh-session-tools/branches';
export const BRANCHES_METHOD = 'dsh-session-tools/branches';

/** `fetch` de la ruta de ramas: mismo sobre RPC que el resto de rutas del perfil (`client-request`). */
export function createBranchesFetch(state) {
  return async (request) => {
    // El tipo se compara sin parámetros, sin espacios y sin mayúsculas: `Application/JSON ; charset=utf-8`
    // es el mismo tipo y antes daba 415.
    const contentType = String(request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
    if (contentType !== 'application/json') return new Response('Expected JSON', { status: 415 });
    let body;
    try { body = await request.json(); } catch { return new Response('Invalid JSON', { status: 400 }); }
    if (body?.type !== 'client-request' || typeof body.rpcId !== 'string' || body.method !== BRANCHES_METHOD) return new Response('Invalid RPC envelope', { status: 400 });
    const sessionId = typeof body.payload?.sessionId === 'string' ? body.payload.sessionId.trim() : '';
    let result;
    if (!sessionId || sessionId.length > 200) result = { ok: false, error: { code: 'BRANCHES_BAD_REQUEST', message: 'Falta el id del chat.' } };
    else {
      try { result = { ok: true, value: state.branchesOf(sessionId) }; } catch (error) {
        result = { ok: false, error: { code: 'BRANCHES_FAILED', message: `No se pudieron leer las ramas: ${error?.message ?? String(error)}` } };
      }
    }
    return Response.json({ type: 'server-response', rpcId: body.rpcId, result });
  };
}

/**
 * Los chats que abren estas herramientas son de primer nivel: se crean con el `agents` del contexto
 * raíz para que su dueño sea el host. Con el plugin como dueño, en 0.2.x el `fiber.dispose()` del
 * host no terminaba y recargar el plugin habría cerrado esos chats.
 */
export function hostAgents(ctx) {
  const local = ctx.agents;
  let root;
  try { root = ctx?.[Symbol.for('cordis.root')]?.get?.('agents'); } catch { root = undefined; }
  if (!root || root === local) return local;
  return {
    create: (options) => root.create(options),
    resume: (options) => root.resume(options),
    get: (id) => local.get(id),
    roots: () => rootAgents(local),
  };
}

/** En 0.3 el registro expone list(); roots() quedó atrás. Los subagentes no son chats de la persona. */
function rootAgents(agents) {
  if (typeof agents?.roots === 'function') return agents.roots();
  if (typeof agents?.list === 'function') return agents.list().filter((agent) => agent?.session?.header?.origin !== 'subagent');
  return [];
}

function inspectAgent(ctx, agent) {
  const usage = readSessionTokenUsage(ctx, agent.session);
  return {
    model: resolveCurrentAgentConfig(agent).label,
    usage: { ...usage, cacheHitPercent: cacheHitPercent(usage) },
  };
}

export function apply(ctx) {
  const search = createSessionSearch({ get sessionQuery() { return ctx.get?.('sessionQuery'); } });
  const tools = createSessionTools({
    agents: hostAgents(ctx),
    get agentPresets() { return ctx.get?.('agentPresets'); },
    get userQuestions() { return ctx.get?.('userQuestions'); },
    get sessionTitle() { return ctx.get?.('sessionTitle'); },
    get workspaceRegistry() { return ctx.get?.('workspaceRegistry'); },
    inspectAgent: (agent) => inspectAgent(ctx, agent),
    warn: (message) => ctx.logger?.warn?.(message),
    fork: (agent, label) => forkSessionFromAgent(ctx, { agent, label }),
    // Archivo propio del plugin, fuera de storages/ y sessions/.
    store: fileStore(path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'session-tools', 'links.json'), fs, path, { warn: (message) => ctx.logger?.warn?.(message) }),
  });
  const state = { ...tools, searchSessions: search.searchSessions };
  // Espacio de los chats y papelera (/espacio en la interfaz, storage.js).
  registerStorage(ctx, { home: process.env.DSH_HOME || path.join(os.homedir(), '.dsh') });
  ctx.inject?.(['connection'], (c) => c.effect(() => c.connection.fetch.register({
    path: BRANCHES_PATH, methods: ['POST'], requestBody: 'buffered', fetch: createBranchesFetch(state),
  }), 'session-tools.branches()'));
  ctx.effect(() => {
    const disposers = [];
    const mounted = new WeakSet();
    const mount = (agent) => {
      try {
        if (!rootAgents(ctx.agents).includes(agent) || mounted.has(agent)) return;
        if (typeof agent.ctx?.tools?.register !== 'function') {
          ctx.logger?.warn?.('session-tools: el agente no expone tools.register; no se montan start_session/list_sessions/send_session_message');
          return;
        }
        agent.ctx.effect(() => {
          const undo = [];
          for (const tool of buildSessionToolDefinitions(state)) {
            try { undo.push(agent.ctx.tools.register(tool)); } catch (error) {
              ctx.logger?.warn?.(`session-tools: no se registró ${tool.name}: ${error?.message ?? String(error)}`);
            }
          }
          return () => { for (const dispose of undo) { try { dispose?.(); } catch { /* ignore */ } } };
        }, 'session-tools.tools()');
        mounted.add(agent);
      } catch (error) {
        ctx.logger?.warn?.(`session-tools: no se registraron las herramientas: ${error?.message ?? String(error)}`);
      }
    };
    // Solo los chats de primer nivel reciben las herramientas: un subagente no abre chats.
    disposers.push(ctx.on('agent/created', ({ agent }) => mount(agent)));
    for (const agent of rootAgents(ctx.agents)) mount(agent);
    disposers.push(ctx.on('agent/status', ({ agent, status }) => {
      try { state.onStatus(agent, status); } catch { /* un aviso nunca rompe al agente */ }
    }));
    return () => { for (const dispose of disposers) { try { dispose?.(); } catch { /* ignore */ } } };
  }, 'session-tools.lifecycle()');
}
