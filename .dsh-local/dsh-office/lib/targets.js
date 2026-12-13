// Archivos que toca una llamada a `word`/`excel`/`powerpoint`, para quien decide ANTES de ejecutarla:
// dsh-permission-rules (lecturas contra reglas de `read`, escrituras contra reglas de `write`) y
// dsh-checkpoints (copia previa de lo que se va a sobrescribir). Sin fs ni procesos.
import { analyzeCall, appOfTool, normalizeOfficeArgs } from './catalog.js';

export function isOfficeTool(name) {
  return appOfTool(name) !== undefined;
}

/**
 * @param {{ name?: string, arguments?: any }} exec
 * @returns {{ reads: string[], writes: string[] }} rutas tal como las pidió el modelo (vacío si no es office)
 */
export function officeTargets(exec) {
  const app = appOfTool(exec?.name);
  if (!app) return { reads: [], writes: [] };
  const args = exec.arguments ?? {};
  const sub = typeof args.tool === 'string' ? args.tool : '';
  const normalized = normalizeOfficeArgs(app, sub, args.args ?? {});
  const { reads, writes } = analyzeCall(app, sub, normalized);
  return { reads, writes };
}
