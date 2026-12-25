import { defineTool } from '@deepseek-ai/dsh-tools';
import { buildTools } from './tools.js';
import { registerPlanReview } from './plan-review.js';
import { sharedToolGapStore } from './tool-gaps.js';
import { installGapCapture } from './tool-gaps-capture.js';
import { installJobHints } from './job-hints.js';
import { installMcpHints } from './mcp-status.js';

export const name = 'extra-tools';
// planMode se monta por sesión, no al arrancar: tools.js lo busca con ctx.get y avisa si falta.
export const inject = ['tools', 'fs'];
export { buildTools };
export { buildDesktopTools } from './desktop.js';
export * from './notebook.js';
export * from './plan-review.js';

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export function apply(ctx) {
  // Carencias de herramientas: un almacén compartido con report_tool_gap y el panel «Carencias» (no como
  // servicio: esta fila vive dentro del preset y el registro de presets rechaza un provide() sin realm
  // aislado propio) y la captura automática de fallos y denegaciones. Sin `tools` no hay nada que
  // registrar y el montaje sigue, para no romper los contextos de prueba.
  let gaps;
  try {
    gaps = sharedToolGapStore({ logger: ctx.logger });
  } catch (error) {
    try { ctx.logger?.warn?.(`extra-tools: sin registro de carencias (${error?.message ?? error})`); } catch { /* sin logger */ }
  }
  if (ctx.tools && typeof ctx.tools.register === 'function') {
    for (const tool of buildTools(ctx, defineTool)) ctx.tools.register(tool);
  }
  registerPlanReview(ctx);
  // «unknown job <id>» de `job_output`/`job_kill`: el host solo decía que el id no existe. La pista nombra
  // `job_list` y hasta tres ids válidos del chat; no toca `error.message`, así que el registro de carencias
  // sigue agrupando igual. Va en esta fila (ya montada) y no en una nueva: el preset no cambia.
  if (typeof ctx.on === 'function') {
    const installHints = () => installJobHints(ctx);
    if (typeof ctx.effect === 'function') ctx.effect(installHints, 'extra-tools: pistas de trabajos');
    else installHints();
    if (typeof ctx.effect === 'function') ctx.effect(() => installMcpHints(ctx), 'extra-tools: estado de los servidores MCP');
    else installMcpHints(ctx);
  }
  // `DSH_TOOL_GAPS=0` apaga la captura sin desmontar el resto: sirve para aislar si un fallo viene de
  // este canal (y para que la persona lo apague sin editar código).
  const captureOff = String(process.env.DSH_TOOL_GAPS ?? '').trim() === '0';
  if (gaps && !captureOff && typeof ctx.on === 'function') {
    const install = () => installGapCapture(ctx, gaps, { logger: ctx.logger });
    if (typeof ctx.effect === 'function') ctx.effect(install, 'extra-tools: captura de carencias');
    else install();
  }
}
