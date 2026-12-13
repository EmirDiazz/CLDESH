// dsh-office: WordCraft, GridCraft y DeckCraft (ArtCraft, MIT/Apache-2.0) como parte del harness.
// - Herramientas `word`, `excel` y `powerpoint` para cada chat, sobre `<app>-cli mcp` sin ventana
//   (un proceso por chat y app, confinado a la carpeta del chat).
// - Rutas HTTP para que el panel lateral abra .docx/.xlsx/.pptx en la versión web de cada app y guarde.
// - `extract.js` le da texto al `read` de dsh-extra-tools; `targets.js`, los archivos que toca cada
//   llamada a dsh-permission-rules y dsh-checkpoints.
import z from '@deepseek-ai/schemastery';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { loadInstall } from './install.js';
import { OfficePool } from './pool.js';
import { officeRoutes } from './routes.js';
import { buildOfficeTools } from './tools.js';

export * from './catalog.js';
export * from './targets.js';
export * from './paths.js';
export * from './install.js';
export * from './mcp.js';
export * from './pool.js';
export * from './tools.js';
export * from './extract.js';
export * from './routes.js';

export const name = 'dsh-office';
export const inject = ['tools'];
export const Config = z.object({
  craftRoot: z.string().description('Carpeta con installed.json (por defecto .dsh-local/vendor/craft).'),
  author: z.string().default('DSH').description('Autor de cambios y comentarios en WordCraft.'),
  subagents: z.boolean().default(true).description('También los subagentes en proceso reciben word/excel/powerpoint.'),
  maxProcesses: z.natural().default(9).description('Procesos de motor vivos a la vez (se cierra el usado hace más tiempo).'),
  idleMinutes: z.natural().default(60).description('Minutos sin uso tras los que se cierra un motor (su documento sin guardar se pierde).'),
  timeoutSeconds: z.natural().default(120).description('Tiempo máximo de una llamada al motor.'),
});

export function apply(ctx, config = {}) {
  const install = loadInstall(config.craftRoot ? { root: config.craftRoot } : {});
  if (install.error) ctx.logger?.warn?.(`dsh-office: ${install.error}`);
  const pool = new OfficePool({
    install,
    author: config.author ?? 'DSH',
    maxProcesses: config.maxProcesses ?? 9,
    idleMs: (config.idleMinutes ?? 60) * 60 * 1000,
  });
  const timeoutMs = (config.timeoutSeconds ?? 120) * 1000;

  const mount = (agent) => {
    try {
      if (config.subagents === false) {
        let agentsService;
        try { agentsService = ctx.get?.('agents'); } catch { agentsService = undefined; }
        const roots = typeof agentsService?.roots === 'function' ? agentsService.roots() : undefined;
        if (Array.isArray(roots) && !roots.includes(agent)) return;
      }
      if (typeof agent?.ctx?.tools?.register !== 'function') return;
      agent.ctx.effect(() => {
        const undo = [];
        for (const tool of buildOfficeTools({ ctx, pool, define: defineTool, timeoutMs })) {
          try { undo.push(agent.ctx.tools.register(tool)); } catch (error) {
            ctx.logger?.warn?.(`dsh-office: no se registró ${tool.name}: ${error?.message ?? String(error)}`);
          }
        }
        return () => {
          for (const dispose of undo) { try { dispose?.(); } catch { /* nada */ } }
          // El chat se cerró: sus motores (y lo que tuvieran abierto sin guardar) se van con él.
          pool.closeOwner(agent);
        };
      }, 'dsh-office.tools()');
    } catch (error) {
      ctx.logger?.warn?.(`dsh-office: ${error?.message ?? String(error)}`);
    }
  };

  ctx.effect(() => {
    const off = ctx.on('agent/created', ({ agent }) => mount(agent));
    return () => {
      try { off?.(); } finally { pool.closeAll(); }
    };
  }, 'dsh-office.lifecycle()');

  if (typeof ctx.inject === 'function') {
    ctx.inject(['connection'], (cctx) => {
      if (typeof cctx.connection?.fetch?.register !== 'function') return;
      let routes = [];
      try {
        routes = officeRoutes(ctx, install, {
          onError: (id, error) => ctx.logger?.warn?.(`dsh-office: no se pudo leer la carpeta web de ${id}: ${error?.message ?? String(error)}`),
        });
      } catch (error) {
        // Armar las rutas no debe impedir que el panel siga teniendo el resto de las herramientas.
        ctx.logger?.warn?.(`dsh-office: no se pudieron armar las rutas HTTP: ${error?.message ?? String(error)}`);
      }
      // Una ruta que el host rechace no se lleva a las demás (antes un error cortaba el registro).
      for (const route of routes) {
        try { cctx.effect(() => cctx.connection.fetch.register(route)); } catch (error) {
          ctx.logger?.warn?.(`dsh-office: ruta ${route.path} no registrada: ${error?.message ?? String(error)}`);
        }
      }
    });
  }
  return { install, pool };
}
