// Qué herramientas escriben archivos y de qué argumento sale la ruta. Única lista para `wait-agent` y E17
// (`control-plane`): duplicada, una herramienta nueva se escapa del guard de archivos reservados.
import path from 'node:path';
import { sessionCwd } from './session-cwd.js';
import { isPatchTool, patchPaths } from '../../dsh-extra-tools/lib/patch-targets.js';

/**
 * Herramientas que escriben archivos. `multi_edit` (varios reemplazos en un archivo) y `notebook_edit`
 * (celdas de un .ipynb) mutan igual que `write`/`edit`; `str_replace_editor` sólo cuando su `command`
 * crea o cambia algo.
 */
export const MUTATING_TOOLS = Object.freeze(['write', 'edit', 'multi_edit', 'notebook_edit', 'str_replace_editor']);

/** Misma lista como `Set` para las guardas que preguntan por nombre. */
export const FILE_MUTATION_TOOLS = new Set(MUTATING_TOOLS);

/** Subcomandos de `str_replace_editor` que escriben (`view` sólo lee). */
export const STR_REPLACE_EDITOR_WRITE_COMMANDS = Object.freeze(['create', 'str_replace', 'insert']);

/**
 * Ruta del argumento que toca una herramienta mutadora. Los esquemas reales del perfil son
 * `multi_edit: file_path`, `notebook_edit: path` (dsh-extra-tools) y `str_replace_editor: path`;
 * `write`/`edit` usan `file_path`. Se aceptan los alias `notebook_path`/`file_path` en `notebook_edit`
 * para que un cambio de esquema del envoltorio no apague la guarda en silencio.
 * @param {any} exec
 * @returns {string | undefined}
 */
export function toolPathArgument(exec) {
  const args = exec?.arguments ?? {};
  const rawPath = exec?.name === 'str_replace_editor' || exec?.name === 'notebook_edit'
    ? args.path ?? args.notebook_path ?? args.file_path
    : args.file_path;
  return typeof rawPath === 'string' && rawPath ? rawPath : undefined;
}

/**
 * Resuelve la ruta contra el cwd vigente de la sesión (no contra el de apertura del chat).
 * @param {string | undefined} rawPath
 * @param {string | undefined} cwd
 * @returns {string | undefined}
 */
export function resolveToolPath(rawPath, cwd) {
  if (typeof rawPath !== 'string' || rawPath === '') return undefined;
  if (path.isAbsolute(rawPath)) return path.normalize(rawPath);
  return cwd ? path.resolve(cwd, rawPath) : rawPath;
}

/**
 * Todas las rutas que escribe la ejecución, resueltas contra el directorio vigente. `apply_patch` toca
 * varias a la vez (crea, cambia, borra y mueve); el resto, una o ninguna.
 * @param {any} ctx
 * @param {any} exec
 * @returns {string[]}
 */
export function resolveMutationPaths(ctx, exec) {
  if (!isPatchTool(exec?.name)) {
    const single = resolveMutationPath(ctx, exec);
    return single === undefined ? [] : [single];
  }
  const cwd = sessionCwd(ctx, exec);
  return patchPaths(exec.arguments?.input).map((raw) => resolveToolPath(raw, cwd)).filter((value) => value !== undefined);
}

/**
 * `true` si la ejecución escribe un archivo. Un `str_replace_editor view` no cuenta.
 * @param {any} exec
 */
export function isFileMutation(exec) {
  if (!exec || !FILE_MUTATION_TOOLS.has(exec.name)) return false;
  if (exec.name === 'str_replace_editor') {
    return STR_REPLACE_EDITOR_WRITE_COMMANDS.includes(exec.arguments?.command);
  }
  return true;
}

/**
 * Ruta absoluta (o tal cual si no hay cwd) que escribe la ejecución, resuelta contra el directorio
 * vigente de la sesión (`working_directory`), o `undefined` si no muta o no trae ruta.
 * @param {any} ctx
 * @param {any} exec
 * @returns {string | undefined}
 */
export function resolveMutationPath(ctx, exec) {
  if (!isFileMutation(exec)) return undefined;
  return resolveToolPath(toolPathArgument(exec), sessionCwd(ctx, exec));
}
