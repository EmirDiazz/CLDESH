// Archivos que toca un `apply_patch` del host (formato Codex). La herramienta llegó con el host 0.3 y
// recibe el parche entero en `input`, sin `file_path`: las reglas de permisos, los checkpoints y la
// conservación del BOM no la veían. Se usa el mismo parser que el host; un parche que no se puede leer
// no toca nada (el host lo rechaza antes de escribir).
import { parsePatch } from '@deepseek-ai/dsh-fs-patch';

export const APPLY_PATCH_TOOL = 'apply_patch';

export const isPatchTool = (name) => name === APPLY_PATCH_TOOL;

/**
 * @param {unknown} input texto del parche.
 * @returns {Array<{ kind: 'add'|'update'|'delete'|'move', path: string, moveTo?: string }>}
 */
export function patchOperations(input) {
  if (typeof input !== 'string') return [];
  let parsed;
  try { parsed = parsePatch(input); } catch { return []; }
  return parsed.map((operation) => {
    const moveTo = operation.kind === 'update' ? operation.moveTo : undefined;
    return moveTo === undefined
      ? { kind: operation.kind, path: operation.path }
      : { kind: 'move', path: operation.path, moveTo };
  });
}

/** Todas las rutas que el parche crea, cambia, borra o mueve, sin repetir y en orden. */
export function patchPaths(input) {
  const out = new Set();
  for (const operation of patchOperations(input)) {
    out.add(operation.path);
    if (operation.moveTo !== undefined) out.add(operation.moveTo);
  }
  return [...out];
}
