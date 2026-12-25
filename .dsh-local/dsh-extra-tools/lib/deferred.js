// Herramientas diferidas: solo presentación (el host ejecuta contra el registro, no contra la lista del pedido) y la sección queda fija para no romper la caché del prefijo.
import { defineTool } from '@deepseek-ai/dsh-tools';
import { scopeOf } from '@deepseek-ai/dsh-scope';
import { disconnectedNote } from './mcp-status.js';

export const name = 'extra-tools-deferred';
export const inject = ['tools', 'systemPrompt'];

export const SECTION_NAME = 'herramientas-diferidas';
export const TOOL_NAME = 'tool_search';
/** Especializadas o de uso raro. Las de todos los días (archivos, shell, web, subagent genérico, Claude Code y
 *  Codex por defecto, explorar/planificar, goals, tareas, preguntas) quedan siempre a la vista. Office
 *  (`word`/`excel`/`powerpoint`) también: diferida, el modelo prefiere un script de Python con `pwsh` a cargarla. */
export const DEFAULT_DEFERRED = [
  'workflow', 'ralph', 'cross_review', 'task_board', 'delete_subagents',
  'enter_worktree', 'exit_worktree', 'notebook_edit',
  'subagent_claude_opus', 'subagent_claude_sonnet', 'subagent_claude_haiku', 'subagent_claude_fable',
  'subagent_codex_sol', 'subagent_codex_luna', 'subagent_gemini', 'subagent_claude_api',
  // Cline y OpenCode por ACP.
  'acp_*',
];

/** `nombre` exacto o `prefijo*`. */
export function isDeferred(toolName, patterns) {
  if (typeof toolName !== 'string' || toolName === TOOL_NAME) return false;
  return patterns.some((pattern) => (pattern.endsWith('*') ? toolName.startsWith(pattern.slice(0, -1)) : toolName === pattern));
}

/** Primera oración de la descripción, en una línea y con tope. */
export function summaryLine(description, max = 100) {
  const flat = String(description ?? '').replace(/\s+/gu, ' ').trim();
  const sentence = flat.match(/^.*?[.!?](?=\s|$)/u)?.[0] ?? flat;
  return sentence.length > max ? `${sentence.slice(0, max - 1).trimEnd()}…` : sentence;
}

export function deferredSectionText(schemas) {
  const lines = schemas.map((schema) => `- ${schema.name}: ${summaryLine(schema.description)}`);
  return [
    'Herramientas diferidas: existen y funcionan, pero su esquema no viene en cada pedido para ahorrar contexto.',
    `Si una de estas sirve para el pedido, o la persona la nombra (p. ej. «delega en Claude Haiku»), cárgala con ${TOOL_NAME} (query "select:nombre" o palabras clave) y úsala: no la reemplaces con scripts ni con otra herramienta. ${TOOL_NAME} devuelve sus parámetros y desde el paso siguiente la tienes en tu lista.`,
    ...lines,
  ].join('\n');
}

// Las altas se anexan en orden de carga. Una baja o un cambio de permisos prevalece sobre el historial.
function visibleTools(tools, loaded, patterns) {
  const available = new Map();
  const visible = [];
  for (const tool of tools) {
    if (isDeferred(tool.name, patterns)) available.set(tool.name, tool);
    else visible.push(tool);
  }
  for (const name of loaded) if (available.has(name)) visible.push(available.get(name));
  return visible;
}

export function filterAssembly(assembly, loaded, patterns) {
  const tools = Array.isArray(assembly?.tools) ? assembly.tools : [];
  if (!tools.some((tool) => tool.name === TOOL_NAME)) return assembly;
  const deferred = tools.filter((tool) => isDeferred(tool.name, patterns));
  if (deferred.length === 0) return assembly;
  const sections = Array.isArray(assembly.sections) ? assembly.sections.filter((section) => section.name !== SECTION_NAME) : [];
  return {
    ...assembly,
    tools: visibleTools(tools, loaded, patterns),
    sections: [...sections, { name: SECTION_NAME, text: deferredSectionText(deferred) }],
  };
}

/** Busca entre los diferidos: `select:a,b` por nombre exacto, si no por palabras en nombre y descripción. */
export function searchDeferred(schemas, query, patterns, max = 5) {
  const candidates = schemas.filter((schema) => isDeferred(schema.name, patterns));
  const text = String(query ?? '').trim();
  if (text.toLowerCase().startsWith('select:')) {
    const wanted = text.slice(7).split(',').map((part) => part.trim()).filter(Boolean);
    return wanted.map((want) => candidates.find((schema) => schema.name === want)).filter(Boolean);
  }
  const words = text.toLowerCase().split(/[\s,]+/u).filter((word) => word.length > 1);
  if (words.length === 0) return [];
  const scored = candidates.map((schema) => {
    const haystack = `${schema.name.replace(/_/gu, ' ')} ${schema.description ?? ''}`.toLowerCase();
    const score = words.reduce((total, word) => total + (schema.name.toLowerCase().includes(word) ? 3 : haystack.includes(word) ? 1 : 0), 0);
    return { schema, score };
  }).filter((entry) => entry.score > 0);
  scored.sort((a, b) => b.score - a.score || a.schema.name.localeCompare(b.schema.name));
  return scored.slice(0, Math.max(1, Math.min(10, Number(max) || 5))).map((entry) => entry.schema);
}

/** 2 = uno empieza como el otro, 1 = uno contiene al otro o comparten los primeros 4 caracteres, 0 = nada. */
function nameSimilarity(name, want) {
  if (name.startsWith(want) || want.startsWith(name)) return 2;
  if (name.includes(want) || want.includes(name)) return 1;
  return name.slice(0, 4) === want.slice(0, 4) ? 1 : 0;
}

/**
 * Nombres pedidos con `select:` que no existen entre las herramientas, y las diferidas de nombre
 * parecido. Antes el `.filter(Boolean)` de la búsqueda los descartaba en silencio: el modelo leía
 * «Cargadas (1)» sin saber qué faltaba.
 * @returns {{ missing: string[], suggestions: string[] }}
 */
export function missingSelectionInfo(schemas, query, patterns) {
  const text = String(query ?? '').trim();
  if (!text.toLowerCase().startsWith('select:')) return { missing: [], suggestions: [] };
  const wanted = [...new Set(text.slice(7).split(',').map((part) => part.trim()).filter(Boolean))];
  const known = new Set(schemas.map((schema) => schema.name));
  const missing = wanted.filter((want) => !known.has(want));
  const deferredNames = schemas.filter((schema) => isDeferred(schema.name, patterns)).map((schema) => schema.name);
  const suggestions = [];
  for (const want of missing) {
    const near = deferredNames
      .map((name) => ({ name, score: nameSimilarity(name, want) }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));
    for (const { name } of near.slice(0, 3)) if (!suggestions.includes(name)) suggestions.push(name);
  }
  return { missing, suggestions: suggestions.slice(0, 5) };
}

export function searchResultText(found, query, { missing = [], suggestions = [] } = {}) {
  const gaps = [
    ...(missing.length ? [`No encontradas: [${missing.join(', ')}]`] : []),
    ...(suggestions.length ? [`Quizá quisiste decir: ${suggestions.join(', ')} (están en la sección «${SECTION_NAME}» del prompt).`] : []),
  ].join(' ');
  const suffix = gaps ? ` ${gaps}` : '';
  if (found.length === 0) return `No hay herramientas diferidas que coincidan con «${query}». Las diferidas están listadas en la sección «${SECTION_NAME}» del prompt.${suffix}`;
  return [
    `Cargadas (${found.length}): desde el paso siguiente las tienes en tu lista; ya puedes llamarlas.${suffix}`,
    ...found.map((schema) => `\n## ${schema.name}\n${schema.description ?? ''}\nParámetros (JSON Schema): ${JSON.stringify(schema.parameters ?? {})}`),
  ].join('\n');
}

/** Estado por agente (los subagentes tienen el suyo). */
export function createLoadedRegistry() {
  const byAgent = new WeakMap();
  const none = new Set();
  return {
    has(agent) { return byAgent.has(agent); },
    of(agent) { return (agent && byAgent.get(agent)) || none; },
    add(agent, names) {
      if (!agent || typeof agent !== 'object') return;
      const set = byAgent.get(agent) ?? new Set();
      for (const n of names) set.add(n);
      byAgent.set(agent, set);
    },
  };
}

// Al reabrir no queda el WeakMap. Solo cuentan llamadas confirmadas y herramientas aún disponibles.
function restoreLoaded(messages, tools, patterns) {
  const succeeded = new Set(messages.filter((m) => m.role === 'tool' && !m.isError).map((m) => m.toolCallId));
  const names = new Set();
  for (const message of messages) {
    if (message.role !== 'assistant' || !Array.isArray(message.content)) continue;
    for (const call of message.content) {
      if (call.type !== 'tool-call' || !succeeded.has(call.id)) continue;
      if (isDeferred(call.name, patterns)) names.add(call.name);
      if (call.name !== TOOL_NAME) continue;
      let args;
      try { args = JSON.parse(call.arguments); } catch { continue; }
      if (typeof args?.query !== 'string') continue;
      for (const tool of searchDeferred(tools, args.query, patterns, args.max_results)) names.add(tool.name);
    }
  }
  return names;
}

function hasDeferredCatalog(messages) {
  // En un chat abierto antes de activar el plugin, la sección llega en una actualización del sistema.
  for (let i = messages.length - 1; i >= 0; i--) {
    const { role, source, content } = messages[i];
    if (role !== 'system' || source?.kind !== 'system-prompt') continue;
    const section = source.sections?.find((entry) => entry.name === SECTION_NAME);
    if (section) return section.state === 'active' && !!content?.[section.contentIndex]?.text;
  }
  return false;
}

// Las rutas de otros adaptadores (OpenCode, suscripción de Codex) no filtran su pedido: ahí el catálogo sobraría.
const PROJECTS_DEFERRED = Symbol.for('cldesh.projects-deferred-tools');
function routeProjects(ctx, provider) {
  return ctx.get('llm')?.adapters?.get?.(provider)?.adapter?.[PROJECTS_DEFERRED] === true;
}

// Desde 0.3, system-prompt/assemble solo recibe la presentación. La lista del paso sigue completa
// para el ejecutor; el adaptador filtra su copia únicamente si el catálogo llegó al modelo.
function installDeferredProjection(ctx, loaded, patterns) {
  ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: ctx.systemPrompt.getSectionOrder('TOOLS_SDK'),
    interpolate: false,
    text({ agent, toolStep, modelSelection }) {
      if (!agent || toolStep?.agent !== agent || !routeProjects(ctx, modelSelection?.provider)) return '';
      const tools = toolStep.declarations;
      if (!tools.some((tool) => tool.name === TOOL_NAME)) return '';
      const deferred = tools.filter((tool) => isDeferred(tool.name, patterns));
      if (!deferred.length) return '';
      deferred.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      return deferredSectionText(deferred);
    },
  });
  ctx.provide('cldeshDeferredTools', {
    project({ messages, tools, sessionId }) {
      if (!tools.some((tool) => tool.name === TOOL_NAME) || !hasDeferredCatalog(messages)) return tools;
      const agent = ctx.get('agents')?.get(sessionId);
      if (!agent) return tools;
      if (!loaded.has(agent)) loaded.add(agent, restoreLoaded(messages, tools, patterns));
      return visibleTools(tools, loaded.of(agent), patterns);
    },
  });
}

/**
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {{ deferred?: string[], enabled?: boolean }} [config]
 */
export function apply(ctx, config = {}) {
  if (config.enabled === false) return;
  const patterns = Array.isArray(config.deferred) && config.deferred.length ? config.deferred : DEFAULT_DEFERRED;
  const loaded = createLoadedRegistry();
  ctx.tools.register(defineTool({
    name: TOOL_NAME,
    description: `Carga herramientas diferidas (listadas en la sección «${SECTION_NAME}» del prompt) para poder usarlas: devuelve su descripción y parámetros, y desde el paso siguiente aparecen en tu lista. Query "select:nombre1,nombre2" para nombres exactos (los que no existen se informan con "No encontradas"), o palabras clave (p. ej. "excel", "claude haiku", "worktree"). Si falta un servidor MCP, búscalo por nombre: dice si está sin conectar y qué hacer.`,
    parameters: {
      query: { type: 'string', required: true, description: '"select:nombre1,nombre2" o palabras clave.' },
      max_results: { type: 'integer', description: 'Máximo de resultados por palabras clave (1–10, por defecto 5).' },
    },
    output: { schema: { type: 'string' }, render: (_a, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      const agent = exec.agent;
      const note = disconnectedNote(ctx, args.query);
      const withNote = (text) => (note ? `${note}\n\n${text}` : text);
      const schemas = ctx.tools.getAll(agent?.ctx ? scopeOf(agent.ctx) : undefined);
      const found = searchDeferred(schemas, args.query, patterns, args.max_results);
      // Lo pedido por nombre que no existe se dice (y se sugiere lo parecido): antes se descartaba callado.
      const info = missingSelectionInfo(schemas, args.query, patterns);
      if (found.length > 0) {
        loaded.add(agent, found.map((schema) => schema.name));
        return withNote(searchResultText(found, args.query, info));
      }
      const activeFound = searchDeferred(schemas, args.query, ['*'], args.max_results);
      if (activeFound.length > 0) {
        return withNote([
          `Ya están activas en tu lista (${activeFound.length}): puedes llamarlas directamente sin cargarlas.`,
          ...activeFound.map((schema) => `\n## ${schema.name}\n${schema.description ?? ''}\nParámetros (JSON Schema): ${JSON.stringify(schema.parameters ?? {})}`),
        ].join('\n'));
      }
      return withNote(searchResultText(found, args.query, info));
    },
  }));
  if (ctx.systemPrompt) installDeferredProjection(ctx, loaded, patterns);
  else ctx.on('system-prompt/assemble', async (_assembly, context, next) => filterAssembly(await next(), loaded.of(context?.agent), patterns));
  // Usada por nombre sin cargar: queda cargada para los pasos siguientes.
  ctx.on('tools/post-execute', async (exec, result, next) => {
    const decision = await next();
    if (result?.isError !== true && isDeferred(exec?.name, patterns)) loaded.add(exec.agent, [exec.name]);
    return decision;
  });
}
