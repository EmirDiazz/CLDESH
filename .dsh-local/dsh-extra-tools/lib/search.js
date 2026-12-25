// Reemplazo de la fila `tool-fs-search`: `glob` es el del host (mismo objeto, con `sort` y textos cortos)
// y `grep` es el extendido.
import { defineTool } from '@deepseek-ai/dsh-tools';
import * as host from '@deepseek-ai/dsh-tool-fs-search';
import { byModifiedAscending, registerGrep } from './grep.js';
import { wrapContext } from './wrap.js';

export const name = 'extra-tools-search';
// 0.2.x: el host suma `workingDirectory`; el envoltorio hereda su lista para no quedarse atrás.
export const inject = [...new Set(['tools', 'systemPrompt', 'subprocess', ...(host.inject ?? [])])];

export function resolveCaps(config = {}) {
  const c = host.Config({ sampleOverCapGlobResults: false, ...config });
  return {
    glob: {
      sampleOverCapGlobResults: c.sampleOverCapGlobResults, maxResults: c.globMaxResults, maxMetaBytes: c.searchMetaMaxBytes,
      rawOutputMaxBytes: c.rawOutputMaxBytes, graceMs: c.graceMs, stderrMaxBytes: c.stderrMaxBytes, timeoutMs: c.timeoutMs,
    },
    grep: {
      maxLineBytes: c.grepMaxLineBytes, rawOutputMaxBytes: c.rawOutputMaxBytes, graceMs: c.graceMs,
      stderrMaxBytes: c.stderrMaxBytes, timeoutMs: c.timeoutMs,
    },
  };
}

export const GLOB_SORTS = ['newest', 'oldest', 'path'];

export function globDescription(caps) {
  return `Find files (not folders) by glob pattern, including hidden and .gitignore'd ones (.git excluded). Returns up to ${caps.maxResults} paths, oldest-modified first `
    + `(sort: "newest" puts recent files first); a larger result ${caps.sampleOverCapGlobResults ? 'is sampled' : 'keeps the first ones'} and the full list is saved to a file.`;
}

/**
 * `glob` del host en el mismo objeto (el hook `tools/post-execute` del host compara identidad para el
 * recorte y el archivo con la lista completa): textos más cortos y `sort`. El orden por fecha ascendente
 * es el del host, pero lo pone `sortPaths` (ver `withoutModifiedSort`); `newest` lo invierte y `path`
 * ordena por ruta, ANTES del recorte, así que con muchos resultados quedan los más recientes.
 * @param {any} def
 * @param {any} caps
 * @param {(paths: string[], exec: any) => Promise<string[]>} [sortPaths] sin él, el orden que trae el host.
 */
export function extendGlob(def, caps, sortPaths) {
  def.description = globDescription(caps);
  const props = def.parameters?.properties ?? {};
  if (props.pattern) props.pattern.description = 'Glob, e.g. "**/*.ts" or "src/**/*.test.js". Without "/" it matches the file name at any depth ("*.ts" = every .ts).';
  if (props.path) props.path.description = 'Folder to search. Default: the workspace.';
  props.sort = { type: 'string', enum: GLOB_SORTS, description: 'Order: oldest (default), newest or path.' };
  props.timeout_ms = { type: 'integer', description: 'Plazo de esta búsqueda en ms (1000-120000); por defecto 30000.' };
  const hostExecute = def.execute;
  def.execute = async function(args, exec) {
    const { sort, timeout_ms: timeoutMs, ...rest } = args ?? {};
    if (timeoutMs !== undefined && (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120000)) throw new Error('timeout_ms must be an integer between 1000 and 120000');
    if (sort !== undefined && !GLOB_SORTS.includes(sort)) throw new Error(`sort must be one of: ${GLOB_SORTS.join(', ')}`);
    if (rest && typeof rest.pattern === 'string' && rest.pattern.trim() === '') throw new Error('pattern must be a non-empty string');
    if (rest && typeof rest.path === 'string' && rest.path.trim() === '') throw new Error('path must be a non-empty string when given (omit it for the workspace)');
    let value;
    try {
      value = await hostExecute.call(this, rest, timeoutMs === undefined ? exec : { ...exec, signal: exec?.signal === undefined ? AbortSignal.timeout(timeoutMs) : AbortSignal.any([exec.signal, AbortSignal.timeout(timeoutMs)]) });
    } catch (error) {
      const message = String(error?.message ?? '');
      let hint = '';
      if (/os error (2|3)\b|cannot find the (file|path)|not found/iu.test(message)) hint = `The path "${rest?.path ?? ''}" does not exist: check it with glob or omit path to search the workspace.`;
      else if (/spawn|ENOENT|ripgrep|rg: /iu.test(message)) hint = 'The ripgrep binary could not be started: reinstall the host dependencies (pnpm install --offline) and retry.';
      if (!hint) throw error;
      const better = new Error(`${message}\n${hint}`, { cause: error });
      if (error?.code !== undefined) Object.assign(better, { code: error.code });
      throw better;
    }
    if (!Array.isArray(value?.paths)) return value;
    if (sort === 'path') return { ...value, paths: value.paths.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0)) };
    const oldest = sortPaths ? await sortPaths(value.paths, exec) : value.paths;
    const paths = sort === 'newest' ? oldest.toReversed() : oldest;
    return { ...value, paths };
  };
  return def;
}

/**
 * `subprocess` sin `--sort=modified`: con esa opción ripgrep recorre el árbol con un solo hilo (7 s contra
 * 2 s con node_modules). El orden por fecha lo pone después `extendGlob`.
 */
export function withoutModifiedSort(subprocess) {
  return new Proxy(subprocess, {
    get(target, key) {
      const value = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      if (key !== 'spawn') return value.bind(target);
      return (spec, ...rest) => value.call(target, Array.isArray(spec?.argv) ? { ...spec, argv: spec.argv.filter((arg) => arg !== '--sort=modified') } : spec, ...rest);
    },
  });
}

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export function apply(ctx, config) {
  const caps = resolveCaps(config);
  const sortPaths = async (paths, exec) => {
    // Las rutas que devuelve el host son relativas al directorio vigente, no al `path` pedido.
    const cwd = exec?.agent === undefined ? process.cwd() : await /** @type {any} */ (ctx).workingDirectory.ensure(exec.agent, exec.signal);
    return byModifiedAscending(paths, cwd, exec?.signal);
  };
  host.applyGlobTool(wrapContext(ctx, {
    register: (def, register) => register(def.name === 'glob' ? extendGlob(def, caps.glob, sortPaths) : def),
    services: { subprocess: withoutModifiedSort(ctx.subprocess) },
  }), caps.glob);
  registerGrep(ctx, defineTool, caps.grep, host);
}
