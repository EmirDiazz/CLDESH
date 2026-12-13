// dsh-widgets: visualizaciones propias de CLDESH en el chat. El modelo manda un SVG o HTML; el chat lo dibuja en un iframe aislado (sin mismo origen, sin red salvo tres CDN).
// Plano HOST, como dsh-office: registra la herramienta en cada chat al crearse.
import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { MAX_WIDGET_CHARS, buildWidgetTool } from './widget.js';
import { buildPaneTool } from './pane.js';
import { buildReadContextTool, createContextRoute, createContextStore } from './context.js';
import { createMediaRoute } from './media-route.js';

export * from './widget.js';
export * from './pane.js';
export * from './context.js';
export * from './media-route.js';

/**
 * Directorio vigente que publica el proyector `workingDirectory` del host (`working_directory`).
 * Es el mismo contrato que usan read/write/grep: sin esto, `show_pane` resolvía siempre contra la
 * carpeta con la que se abrió el chat.
 */
function createCwdResolver(ctx) {
  return (exec) => {
    const session = exec?.agent?.session;
    let service;
    try { service = ctx?.workingDirectory ?? ctx?.get?.('workingDirectory'); } catch { service = undefined; }
    if (!session || typeof service?.get !== 'function') return undefined;
    try {
      const value = service.get(session);
      return typeof value === 'string' && value !== '' ? value : undefined;
    } catch { return undefined; }
  };
}

export const name = 'dsh-widgets';
// `agents` para saber qué chat es de la persona: sin inyectarlo, leer ctx.agents lanza y no se registraba.
export const inject = ['agents', 'tools'];
export const Config = z.object({
  subagents: z.boolean().default(false).description('También los subagentes reciben show_widget (sus widgets no se ven en el chat del padre).'),
  maxChars: z.natural().default(MAX_WIDGET_CHARS).description('Largo máximo del SVG o HTML de un widget.'),
});

export function apply(ctx, config = {}) {
  const store = createContextStore();
  // La ruta del estado de los widgets solo existe cuando hay conexión web (no en --dump-config ni en ACP).
  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (connectionCtx) => {
      if (typeof connectionCtx.connection?.fetch?.register !== 'function') return;
      connectionCtx.effect(() => connectionCtx.connection.fetch.register(createContextRoute(store)), 'dsh-widgets.context-route()');
      // Imágenes locales en el chat: GET confinado al cwd de la sesión (ver lib/media-route.js).
      const mediaDeps = {
        agents: ctx.agents,
        get: (serviceName) => {
          for (const source of [connectionCtx, ctx]) {
            try { const value = source?.get?.(serviceName); if (value !== undefined) return value; } catch { /* siguiente contexto */ }
          }
          return undefined;
        },
      };
      connectionCtx.effect(() => connectionCtx.connection.fetch.register(createMediaRoute(mediaDeps)), 'dsh-widgets.media-route()');
    });
  }
  // Un chat no recibe dos veces las herramientas (al arrancar se montan los que ya estaban abiertos).
  const mounted = new WeakSet();
  const mount = (agent) => {
    if (!agent || typeof agent !== 'object' || mounted.has(agent)) return;
    try {
      if (config.subagents !== true) {
        // Solo los chats de la persona: un subagente no tiene dónde mostrarlo.
        const roots = typeof ctx.agents?.roots === 'function' ? ctx.agents.roots() : undefined;
        if (Array.isArray(roots) && !roots.includes(agent)) return;
      }
      if (typeof agent?.ctx?.tools?.register !== 'function') return;
      agent.ctx.effect(() => {
        const undo = [];
        try {
          undo.push(agent.ctx.tools.register(buildWidgetTool({ define: defineTool, maxChars: config.maxChars ?? MAX_WIDGET_CHARS })));
          undo.push(agent.ctx.tools.register(buildPaneTool({ define: defineTool, resolveCwd: createCwdResolver(ctx) })));
          undo.push(agent.ctx.tools.register(buildReadContextTool({ define: defineTool, store })));
        } catch (error) {
          // Registrar a medias deja el chat con una herramienta suelta: se deshace antes de avisar.
          for (const dispose of undo) { try { dispose?.(); } catch { /* nada */ } }
          throw error;
        }
        return () => { for (const dispose of undo) { try { dispose?.(); } catch { /* nada */ } } };
      }, 'dsh-widgets.tools()');
      // Sólo cuenta como montado si los tres register salieron bien: si uno falla, el chat tiene que
      // poder reintentarlo en el próximo agent/created en vez de quedarse sin show_widget para siempre.
      mounted.add(agent);
    } catch (error) {
      ctx.logger?.warn?.(`dsh-widgets: ${error?.message ?? String(error)}`);
    }
  };
  ctx.effect(() => ctx.on('agent/created', ({ agent }) => mount(agent)), 'dsh-widgets.lifecycle()');
  // Los chats abiertos ANTES de montar el plugin (recarga del plugin, o un chat que el host creó antes de
  // esta fila) no pasan por agent/created y se quedaban sin show_widget/show_pane hasta abrir otro.
  try {
    const roots = typeof ctx.agents?.roots === 'function' ? ctx.agents.roots() : [];
    for (const agent of Array.isArray(roots) ? roots : []) mount(agent);
  } catch (error) {
    ctx.logger?.warn?.(`dsh-widgets: ${error?.message ?? String(error)}`);
  }
}
