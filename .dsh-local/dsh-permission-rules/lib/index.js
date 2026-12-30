import nodeFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import z from '@deepseek-ai/schemastery';
import { isOfficeTool, officeTargets } from '../../dsh-office/lib/targets.js';
import { isPatchTool, patchOperations } from '../../dsh-extra-tools/lib/patch-targets.js';
import { createClaudeProjectRules } from './claude-settings.js';
import { DESKTOP_TOOLS, desktopApprovalDisplay, desktopRequiresApproval, desktopTargets, markDesktopGuard, sameDesktopArguments } from './desktop.js';
import { confirmDesktopAction } from './desktop-confirm.js';

export * from './claude-settings.js';

export const name = 'permission-rules';
// `tools` va en `inject` porque el guard monotónico se registra con `ctx.tools.guard()`: así la fila
// sólo se monta cuando el servicio existe, en vez de depender de un `ctx.get('tools')` que podría no
// estar listo. Es DEFENSA EN PROFUNDIDAD, no la causa demostrada de ningún fallo: hay evidencia
// histórica de que el waterfall sí denegaba en el mismo PID. El guard cubre las ejecuciones que no
// pasan por ese waterfall (plano agente), no reemplaza la política.
export const inject = ['commands', 'tools'];
export const Config = z.object({
  rulesPath: z.string(),
  // Modo estricto opcional: si el archivo configurado no existe al arrancar, el fence deniega en
  // lugar de quedarse sin reglas. Sin esta opción la ausencia INICIAL es opcional (así un perfil que
  // todavía no escribió reglas no bloquea el host), pero se avisa y `/rules` lo muestra.
  requireSource: z.boolean(),
});
// `read`, `glob` y `grep` entran acá: sin ellos no se podía denegar una LECTURA (el sandbox no
// frena lecturas, así que la regla es el único control real sobre `storages`, `sessions` y
// `.credentials.yaml`). Ojo: esto NO es un sandbox de shell; es un fence de patrones sobre los
// argumentos que el modelo escribe, y sólo ve lo que el host le entrega.
const TOOLS = new Set(['bash', 'pwsh', 'write', 'edit', 'str_replace_editor', 'read', 'glob', 'grep', 'web_fetch', 'web_search', 'bsk_session', 'bsk_page', 'bsk_inspect', 'bsk_interact', 'bsk_tabs', 'bsk_assist', ...DESKTOP_TOOLS]);
// Herramientas que se gobiernan con las reglas de otra: `multi_edit` (dsh-extra-tools) aplica varios
// reemplazos con el `edit` del host, así que `/deny edit …` también la frena. No se aceptan reglas
// propias de `multi_edit`: una sola regla cubre las dos y no hay forma de dejar una abierta. Lo mismo
// `notebook_edit` (dsh-extra-tools), que reescribe el .ipynb por su `path`, y `apply_patch` del host
// (0.3), que crea, cambia, borra y mueve archivos con un parche (ver `decidePatch`).
const RULE_ALIASES = new Map([['multi_edit', 'edit'], ['notebook_edit', 'edit'], ['apply_patch', 'edit']]);
const ruleToolOf = (name) => RULE_ALIASES.get(name) ?? name;
// Sin esto el modelo probaba lo mismo con otra herramienta (p. ej. pwsh) después de un rechazo.
export const DENY_ADVICE = 'A rule set by the user blocks this; do not retry it or reach the same result with another tool. Tell the user, who can review the rules with /rules.';
// Los dos shells se vigilan entre sí, pero solo para DENEGAR o PREGUNTAR: en Windows `bash` corre dentro
// de `pwsh` (dsh-extra-tools), así que `/deny pwsh git push*` tiene que frenar también `bash git push`.
// Una regla `allow` vale únicamente para su propio shell: cruzarla ampliaría permisos.
const SHELL_PEERS = new Map([['bash', ['pwsh']], ['pwsh', ['bash']]]);
const EFFECTS = new Set(['allow', 'deny', 'ask']);
const TOOL_USAGE = `<${[...TOOLS].join('|')}>`;
// Herramientas cuyo valor principal es TEXTO (no una ruta del workspace) y herramientas cuyo
// patrón de regla debe compararse con las dos formas (ruta y texto).
const TEXT_TOOLS = new Set(['bash', 'pwsh', 'web_fetch', 'web_search', 'grep', 'bsk_session', 'bsk_page', 'bsk_inspect', 'bsk_interact', 'bsk_tabs', 'bsk_assist', ...DESKTOP_TOOLS]);
const DESKTOP_TOOL_SET = new Set(DESKTOP_TOOLS);
const empty = () => ({ version: 1, rules: [] });
const UNAVAILABLE = 'PERMISSION_RULES_UNAVAILABLE';
// Ventana en la que no se vuelve a mirar el archivo: el camino caliente (waterfall + guard por cada
// herramienta) hacía un `statSync` por `decide`. Con 300 ms, un cambio hecho afuera del proceso puede
// tardar hasta 300 ms en verse; `persist()` (nuestra propia escritura) invalida la caché al instante.
// La semántica deny/ask/allow no cambia: sólo se difiere la detección de cambios externos.
export const RULES_STAMP_TTL_MS = 300;

/** Error de fuente de reglas: el archivo configurado falta o no se puede interpretar. */
export class RulesUnavailableError extends Error {
  constructor(message, cause) {
    super(message, { cause });
    this.name = 'RulesUnavailableError';
    this.code = UNAVAILABLE;
  }
}

export function isRulesUnavailable(error) {
  return Boolean(error) && error.code === UNAVAILABLE;
}

/** El archivo no existe (o falta una carpeta de la ruta). Un error sin `code` NO es ausencia. */
function isAbsence(error) {
  return error !== undefined && error !== null && (error.code === 'ENOENT' || error.code === 'ENOTDIR');
}

function defaultRulesPath() {
  if (typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim()) {
    return path.join(process.env.DSH_HOME.trim(), 'permission-rules.json');
  }
  return path.resolve(path.dirname(import.meta.filename), '../rules.json');
}

const slashes = value => value.replace(/\\/g, '/');
const text = value => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

function validPattern(pattern) {
  if (typeof pattern !== 'string' || !pattern.trim() || /[\r\n]/.test(pattern)) return false;
  let quote = null;
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '\\' && quote === '"' && pattern[i + 1] === '"') { i++; continue; }
    if ((c === '"' || c === "'") && (quote === null || quote === c)) quote = quote === c ? null : c;
  }
  return quote === null;
}

export function parseRules(input) {
  const doc = typeof input === 'string' ? JSON.parse(input) : input;
  if (!doc || doc.version !== 1 || !Array.isArray(doc.rules)) throw new Error('Archivo de reglas no válido.');
  const rules = doc.rules.map(rule => {
    if (!rule || !EFFECTS.has(rule.effect) || !TOOLS.has(rule.tool) || !validPattern(rule.pattern)) throw new Error('Regla no válida.');
    return { effect: rule.effect, tool: rule.tool, pattern: rule.pattern };
  });
  return { version: 1, rules };
}

// Deliberately conservative: separators inside quoted shell expressions are
// also split; a broad allow cannot absorb another command or a trailing pipe.
export function splitSegments(command) {
  if (typeof command !== 'string') return [];
  return command.split(/&&|\|\||[;|\r\n]/).map(s => s.trim());
}

// Comandos que el shell ejecuta sin pasar por los separadores de splitSegments: `&` en segundo
// plano, paréntesis de subexpresión y backticks. Conservador a propósito, como splitSegments
// (también parte dentro de comillas), y solo se usa para deny/ask: nunca fundamenta un allow.
export function nestedShellFragments(command) {
  if (typeof command !== 'string') return [];
  return command.split(/[&()`]/).map(part => part.trim()).filter(Boolean);
}

const REGEX_CACHE_MAX = 2048;
const regexCache = new Map();

export function globToRegExp(pattern, filePath = false, caseInsensitive = filePath) {
  if (typeof pattern !== 'string') throw new TypeError('Patrón no válido.');
  const key = (filePath ? '1' : '0') + (caseInsensitive ? 'i' : 's') + pattern;
  const hit = regexCache.get(key);
  if (hit) return hit;
  const compiled = compileGlob(pattern, filePath, caseInsensitive);
  if (regexCache.size >= REGEX_CACHE_MAX) regexCache.delete(regexCache.keys().next().value);
  regexCache.set(key, compiled);
  return compiled;
}

function compileGlob(pattern, filePath, caseInsensitive) {
  const normalized = filePath ? pattern.replace(/\\/gu, '/') : pattern;
  let source = '^';
  for (let i = 0; i < normalized.length; i++) {
    const char = normalized[i];
    if (char === '*' && filePath && normalized[i + 1] === '*' && normalized[i + 2] === '/') {
      source += '(?:.*/)?';
      i += 2;
    } else if (char === '/' && filePath && normalized.slice(i, i + 3) === '/**' && i + 3 === normalized.length) {
      source += '(?:/.*)?';
      i += 2;
    } else if (char === '*') {
      if (filePath && normalized[i + 1] === '*') { source += '.*'; i++; }
      else source += filePath ? '[^/]*' : '.*';
    } else source += char.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
  }
  return new RegExp(source + '$', caseInsensitive ? 'iu' : 'u');
}

/**
 * Valores que un pedido toca, con la marca de ruta.
 *
 * `primary` es el único valor que puede fundamentar una regla `allow` y siempre va en su forma
 * relativa al workspace. `targets` alimenta deny/ask: incluye raíces de búsqueda (`glob.path`,
 * `grep.path`, `grep.include`) y el texto buscado, que antes se colaban cuando había `path`.
 * Cada target con `path: true` se compara además en su forma absoluta normalizada.
 */
/** Host de una URL/bandera del navegador (minúsculas); undefined si no se puede extraer. */
function hostOf(url) {
  if (typeof url !== 'string' || !url.trim()) return undefined;
  const raw = url.trim();
  try {
    const host = new URL(raw).hostname.toLowerCase();
    if (host) return host;
  } catch { /* puede venir sin esquema (host o host:port) */ }
  const withoutScheme = raw.replace(/^[a-z][a-z0-9+.-]*:\/\//i, '');
  const host = withoutScheme.split(/[/\s?#]/)[0].split(':')[0].toLowerCase();
  return /^[a-z0-9.-]+$/i.test(host) && host.includes('.') ? host : undefined;
}

/**
 * Valor principal y candidatos de una llamada `bsk_*`:
 * - `bsk_session`/`bsk_page`/`bsk_tabs`/`bsk_assist`: host de `url` y «acción:url»/«acción» si hay acción.
 * - `bsk_inspect`: `eval:<expression>` si hay expresión, host de `url`, o la acción.
 * - `bsk_interact`: «acción:objetivo» (con el objetivo solo y la acción sola como candidatos).
 */
export function browserTargets(name, args = {}) {
  const url = text(args.url);
  const action = text(args.action);
  const target = text(args.target);
  const expression = typeof args.expression === 'string' && args.expression.trim() ? args.expression.trim() : undefined;
  if (name === 'bsk_inspect' && expression !== undefined) {
    const value = `eval:${expression}`;
    return { shell: false, primary: value, targets: [{ value, path: false }, { value: expression, path: false }] };
  }
  if (name === 'bsk_interact') {
    if (action === undefined && target === undefined) return undefined;
    const value = action !== undefined && target !== undefined ? `${action}:${target}` : (target ?? action);
    const targets = [{ value, path: false }];
    if (target !== undefined && value !== target) targets.push({ value: target, path: false });
    if (action !== undefined && value !== action) targets.push({ value: action, path: false });
    return { shell: false, primary: value, targets };
  }
  const host = url !== undefined ? hostOf(url) : undefined;
  if (host !== undefined) {
    const targets = [{ value: host, path: false }];
    if (url !== undefined && url !== host) targets.push({ value: url, path: false });
    if (action !== undefined) targets.push({ value: `${action}:${url ?? host}`, path: false });
    return { shell: false, primary: host, targets };
  }
  if (action !== undefined) {
    const value = target !== undefined ? `${action}:${target}` : action;
    const targets = [{ value, path: false }];
    if (target !== undefined) targets.push({ value: target, path: false });
    return { shell: false, primary: value, targets };
  }
  if (url !== undefined) return { shell: false, primary: url, targets: [{ value: url, path: false }] };
  return undefined;
}

export function executionTargets(exec, cwdOverride) {
  if (!exec || !TOOLS.has(ruleToolOf(exec.name))) return undefined;
  const args = exec.arguments ?? {};
  if (exec.name.startsWith('desktop_')) return desktopTargets(exec.name, args);
  if (exec.name === 'bash' || exec.name === 'pwsh') {
    const command = text(args.command);
    return command === undefined ? undefined : { shell: true, primary: command, targets: [{ value: command, path: false }] };
  }
  // Web rules match the fetched host (Claude Code's WebFetch(domain:…) shape).
  if (exec.name === 'web_fetch') {
    const url = text(args.url);
    const host = url !== undefined ? hostOf(url) : undefined;
    return host ? { shell: false, primary: host, targets: [{ value: host, path: false }] } : undefined;
  }
  // `web_search` del host recibe `queries: string[]` (1–4): se miran TODAS las consultas, no sólo
  // la primera. La forma heredada `query` se sigue mirando (sólo deny/ask) para no perder reglas
  // escritas con el contrato viejo.
  if (exec.name === 'web_search') {
    const queries = Array.isArray(args.queries) ? args.queries.map(text).filter(Boolean) : [];
    const legacy = text(args.query);
    if (legacy !== undefined && !queries.includes(legacy)) queries.push(legacy);
    if (!queries.length) return undefined;
    return { shell: false, primary: queries[0], targets: queries.map(query => ({ value: query, path: false })) };
  }
  // Navegador integrado (`bsk_*`): se gobierna por host de la URL y/o por «acción:objetivo», para que
  // `/deny bsk_page *.competidor.com` o `/ask bsk_inspect eval:*` funcionen como las reglas web.
  if (exec.name.startsWith('bsk_')) return browserTargets(exec.name, args);
  if (exec.name === 'glob') {
    const pattern = text(args.pattern);
    if (pattern === undefined) return undefined;
    const targets = [{ value: pattern, path: true }];
    const root = text(args.path);
    if (root !== undefined) targets.push({ value: resolveInWorkspace(exec, root, cwdOverride) ?? slashes(root), path: true });
    return { shell: false, primary: pattern, targets };
  }
  if (exec.name === 'grep') {
    const targets = [];
    const root = text(args.path);
    const primary = root === undefined ? undefined : resolveInWorkspace(exec, root, cwdOverride);
    if (root !== undefined) targets.push({ value: primary ?? slashes(root), path: true });
    const include = text(args.include);
    if (include !== undefined) targets.push({ value: slashes(include), path: true });
    const pattern = typeof args.pattern === 'string' ? args.pattern : '';
    if (pattern.trim()) targets.push({ value: pattern.trim(), path: false });
    if (!targets.length) return undefined;
    if (root === undefined) return { shell: false, primary: pattern.trim(), targets };
    return { shell: false, primary, targets };
  }
  const requested = exec.name === 'str_replace_editor' || exec.name === 'notebook_edit' ? args.path : args.file_path;
  const raw = text(requested);
  if (raw === undefined) return undefined;
  const relative = resolveInWorkspace(exec, raw, cwdOverride);
  // Sin `cwd` no hay forma relativa: se compara la ruta tal como la escribió el modelo (sólo
  // deny/ask, porque `primary` queda indefinido y ninguna allow puede apoyarse en ella).
  return { shell: false, primary: relative, targets: [{ value: relative ?? slashes(raw), path: true }] };
}

/** Valor principal del pedido (compatibilidad): el único que puede fundamentar un `allow`. */
export function executionValue(exec) {
  return executionTargets(exec)?.primary;
}

/** Detecta bytes NUL para fallar cerrado sin normalizar la ruta. */
function hasNul(value) {
  return typeof value === 'string' && value.includes('\u0000');
}

/** Como el `fs` del host: `~`, `~/x` y `~\\x` son el home. Sin esto una regla sobre una ruta absoluta se salteaba con `~`. */
function expandHome(value) {
  const home = value === '~' || value.startsWith('~/') || (process.platform === 'win32' && value.startsWith('~\\'));
  return home ? `${os.homedir()}${value.slice(1)}` : value;
}

/** Ruta pedida por la herramienta, relativa al workspace y con `/` como separador. */
export function resolveInWorkspace(execution, requested, cwdOverride) {
  if (typeof requested !== 'string' || !requested) return undefined;
  // Un byte NUL hace que la normalización de rutas descarte el resto del texto (y oculta el tramo
  // que la regla deniega). El resto de la decisión falla cerrado: se devuelve el valor LITERAL.
  if (hasNul(requested)) return slashes(requested);
  const cwd = typeof cwdOverride === 'string' && cwdOverride ? cwdOverride : execution.agent?.session?.header?.cwd;
  if (typeof cwd !== 'string' || !cwd) return undefined;
  const p = /^[a-z]:[\\/]|^\\\\/i.test(cwd) ? path.win32 : path;
  try {
    return p.relative(cwd, p.resolve(cwd, expandHome(requested))).replace(/\\/g, '/');
  } catch {
    return undefined;
  }
}

/**
 * Ruta ABSOLUTA normalizada, para reglas que apuntan a un directorio de estado concreto
 * (`**​/.dsh/sessions/**`) sin depender de cuántos `../` tenga el workspace.
 */
export function absoluteInWorkspace(execution, value, cwdOverride) {
  const cwd = typeof cwdOverride === 'string' && cwdOverride ? cwdOverride : execution.agent?.session?.header?.cwd;
  if (typeof cwd !== 'string' || !cwd || typeof value !== 'string' || !value) return undefined;
  if (hasNul(value)) return slashes(value);
  const p = /^[a-z]:[\\/]|^\\\\/i.test(cwd) ? path.win32 : path;
  try {
    return p.resolve(cwd, expandHome(value)).replace(/\\/g, '/');
  } catch {
    return undefined;
  }
}

function usableCwd(value) {
  return typeof value === 'string' && value !== '' && (path.isAbsolute(value) || /^[a-z]:[\\/]|^\\\\/i.test(value));
}

/** Un `allow` que depende de resolver una ruta absoluta no se apoya en el cwd de respaldo. */
function absolutePathRequest(execution) {
  const args = execution?.arguments ?? {};
  const absolute = value => typeof value === 'string' && (path.isAbsolute(expandHome(value)) || /^[a-z]:[\\/]|^\\\\/i.test(value));
  if (execution?.name === 'grep') return absolute(args.path);
  if (execution?.name === 'glob' || isOfficeTool(execution?.name)) return false;
  const requested = execution?.name === 'str_replace_editor' || execution?.name === 'notebook_edit' ? args.path : args.file_path;
  return absolute(requested);
}

/**
 * Rutas reales para deny/ask: un nombre corto 8.3 o un flujo NTFS puede abrir el mismo archivo que su
 * nombre canónico. Se resuelve el ancestro existente más cercano (realpath) y se agrega la cola que
 * falta como nombres planos. Cualquier fallo que no sea ausencia se propaga para denegar.
 */
function canonicalPathCandidates(execution, fs, cwd, workspaceCwd) {
  const args = execution?.arguments ?? {};
  const rawPaths = [];
  if (isOfficeTool(execution?.name)) {
    const { reads, writes } = officeTargets(execution);
    rawPaths.push(...reads, ...writes);
  } else if (execution?.name === 'glob' || execution?.name === 'grep') {
    if (typeof args.path === 'string' && args.path.trim()) rawPaths.push(args.path);
  } else if (['read', 'write', 'edit', 'str_replace_editor', 'notebook_edit'].includes(ruleToolOf(execution?.name))) {
    const requested = execution.name === 'str_replace_editor' || execution.name === 'notebook_edit' ? args.path : args.file_path;
    if (typeof requested === 'string' && requested.trim()) rawPaths.push(requested);
  }
  if (!rawPaths.length || !usableCwd(cwd)) return [];
  const p = /^[a-z]:[\\/]|^\\\\/i.test(cwd) ? path.win32 : path;
  const out = [];
  for (const requested of rawPaths) {
    if (hasNul(requested)) continue;
    const expanded = expandHome(requested);
    let current = p.isAbsolute(expanded) ? p.resolve(expanded) : p.resolve(cwd, expanded);
    const missing = [];
    for (;;) {
      try {
        fs.lstatSync(current);
      } catch (error) {
        const parent = p.dirname(current);
        if ((error?.code === 'ENOENT' || error?.code === 'ENOTDIR') && parent !== current) {
          missing.unshift(p.basename(current));
          current = parent;
          continue;
        }
        throw error;
      }
      const realpath = fs.realpathSync?.native;
      if (typeof realpath !== 'function' && typeof fs.realpathSync !== 'function') throw new Error('el sistema de archivos no permite resolver rutas reales');
      if (typeof fs.lstatSync !== 'function') throw new Error('el sistema de archivos no permite comprobar rutas reales');
      const real = typeof realpath === 'function' ? realpath.call(fs.realpathSync, current) : fs.realpathSync(current);
      const canonical = missing.length ? p.join(real, ...missing) : real;
      out.push(slashes(canonical));
      const relative = p.relative(cwd, canonical).replace(/\\/g, '/');
      if (relative) out.push(relative);
      // Las reglas se escriben desde la raíz del workspace. Tras `working_directory cd sub`, el
      // destino `secret.txt` es `sub/secret.txt` para una regla `sub/**`: hace falta esa forma.
      const rootRelative = usableCwd(workspaceCwd) ? p.relative(workspaceCwd, canonical).replace(/\\/g, '/') : '';
      if (rootRelative && rootRelative !== relative) out.push(rootRelative);
      break;
    }
  }
  return out;
}

/** Reglas de lectura/escritura para herramientas de Office (solo deny/ask). */
function decideOffice(doc, execution, options = {}) {
  const { reads, writes } = officeTargets(execution);
  let ask;
  for (const [tool, paths] of [['read', reads], ['write', writes]]) {
    for (const value of paths) {
      const decision = decideParsed(doc, { ...execution, name: tool, arguments: { file_path: value } }, options);
      if (decision?.kind === 'deny') return { kind: 'deny', reason: `${decision.reason} (${execution.name})` };
      if (decision?.kind === 'ask') ask ??= { kind: 'ask', reason: `${decision.reason} (${execution.name})` };
    }
  }
  return ask;
}

/**
 * `apply_patch`: cada ruta que toca pasa por las reglas de `edit` y, si además la crea, borra o mueve,
 * por las de `write`. Solo deny/ask: no hay `allow` que autorice un parche entero.
 */
function decidePatch(doc, execution, options = {}) {
  let ask;
  for (const operation of patchOperations(execution.arguments?.input)) {
    const tools = operation.kind === 'update' ? ['edit'] : ['edit', 'write'];
    for (const value of operation.moveTo === undefined ? [operation.path] : [operation.path, operation.moveTo]) {
      for (const tool of tools) {
        const decision = decideParsed(doc, { ...execution, name: tool, arguments: { file_path: value } }, options);
        if (decision?.kind === 'deny') return { kind: 'deny', reason: `${decision.reason} (${execution.name})` };
        if (decision?.kind === 'ask') ask ??= { kind: 'ask', reason: `${decision.reason} (${execution.name})` };
      }
    }
  }
  return ask;
}

export function decide(rulesDoc, execution, options = {}) {
  return decideParsed(parseRules(rulesDoc), execution, options);
}

function decideParsed(doc, execution, options = {}) {
  if (isOfficeTool(execution?.name)) return decideOffice(doc, execution, options);
  if (isPatchTool(execution?.name)) return decidePatch(doc, execution, options);
  const request = executionTargets(execution, options.projectedCwd);
  if (!request) return undefined;
  const segments = request.shell
    ? splitSegments(request.primary)
    : request.primary === undefined ? [] : [request.primary];
  // Solo para deny/ask: un comando anidado (`&`, paréntesis, backticks) también se ejecuta.
  const nested = request.shell ? nestedShellFragments(request.primary) : [];
  const candidates = [];
  const seen = new Set();
  const add = value => {
    if (typeof value !== 'string' || !value || seen.has(value)) return;
    seen.add(value);
    candidates.push(value);
    const nul = value.indexOf('\u0000');
    if (nul > 0) {
      const head = value.slice(0, nul);
      if (!seen.has(head)) {
        seen.add(head);
        candidates.push(head);
      }
    }
  };
  if (request.shell) segments.forEach(add);
  // Las reglas escritas con `~` siguen viendo la ruta tal como se pidió.
  else for (const raw of [execution.arguments?.file_path, execution.arguments?.path]) if (typeof raw === 'string' && raw.startsWith('~')) add(slashes(raw));
  for (const target of request.targets) {
    add(target.value);
    if (target.path) add(absoluteInWorkspace(execution, target.value, options.projectedCwd));
  }
  // La canonicalización alimenta sólo deny/ask. `allow` sigue dependiendo del `primary` relativo.
  if (options.fs) {
    try {
      const headerCwd = execution.agent?.session?.header?.cwd;
      for (const value of canonicalPathCandidates(execution, options.fs, options.projectedCwd ?? headerCwd, headerCwd)) add(value);
    } catch (error) {
      return { kind: 'deny', reason: `no se pudo comprobar la ruta real: ${error?.message ?? error}` };
    }
  }
  if (!candidates.length) return undefined;
  const ownTool = ruleToolOf(execution.name);
  const guardTools = new Set([ownTool, ...(SHELL_PEERS.get(ownTool) ?? [])]);
  const isPathTool = !TEXT_TOOLS.has(execution.name);
  const caseInsensitive = isPathTool || DESKTOP_TOOL_SET.has(execution.name);
  const rules = doc.rules.filter(r => guardTools.has(r.tool)).map(rule => ({
    ...rule,
    regexes: execution.name === 'grep'
      ? [globToRegExp(rule.pattern, true), globToRegExp(rule.pattern, false)]
      : [globToRegExp(rule.pattern, isPathTool, caseInsensitive)],
  }));
  const hit = rule => candidates.some(value => rule.regexes.some(regex => regex.test(value)));
  const hitNested = rule => nested.length > 0 && nested.some(value => rule.regexes.some(regex => regex.test(value)));
  for (const effect of ['deny', 'ask']) {
    const rule = rules.find(r => r.effect === effect && (hit(r) || hitNested(r)));
    if (rule) return { kind: effect, reason: `regla: ${rule.pattern}` };
  }
  if (desktopRequiresApproval(execution.name, execution.arguments)) {
    const display = desktopApprovalDisplay(execution.name, execution.arguments);
    return { kind: 'ask', reason: display?.es ?? 'la acción modifica el escritorio de Windows', ...(display ? { displayReason: { en: display.en, es: display.es } } : {}) };
  }
  if (!segments.length || segments.some(segment => !segment)) return undefined;
  // Expansion can execute nested commands which this separator grammar cannot
  // prove authorized. Still honor deny/ask above, but never grant an allow.
  if (request.shell && (/\$\(|`|\$\{|<\(|>\(|[()]/.test(request.primary) || /(^|[^&])&([^&]|$)/.test(request.primary))) return undefined;
  if (options.projectAllowOnly === true && absolutePathRequest(execution)) return undefined;
  if (segments.every(segment => rules.some(r => r.effect === 'allow' && r.tool === ownTool && r.regexes.some(regex => regex.test(segment))))) return { kind: 'allow' };
  return undefined;
}

export const NEVER_ASK_NOTE = 'pide confirmación, pero este chat está en acceso total y no pide aprobaciones: se rechaza sin preguntar. Avísale a la persona; puede volver a preguntar con /permission workspace-write';

/** Herramientas donde el fence tiene dominio: si las reglas fallan, se deniegan. */
const governed = (exec) => Boolean(executionTargets(exec)) || isOfficeTool(exec?.name) || isPatchTool(exec?.name);
const reasonOf = error =>`permission-rules: ${error instanceof Error ? error.message : String(error)}`;

/**
 * Estado de la fuente de reglas.
 *
 * Se distinguen tres situaciones, y sólo una es fatal:
 * - ARCHIVO AUSENTE nunca visto (arranque, o el operador todavía no escribió reglas): es opcional;
 *   el fence queda sin reglas y se avisa con la ruta. Un `requireSource: true` lo vuelve fatal.
 * - ARCHIVO PRESENTE PERO ILEGIBLE O CON JSON INVÁLIDO: nunca es un estado legítimo → el fence NO
 *   se apaga: si hubo una política válida se conserva, y si no la hubo se deniega con diagnóstico.
 * - ARCHIVO QUE DESAPARECE DESPUÉS DE HABER SIDO VÁLIDO: se conserva la última política válida.
 * @param {{rulesPath?: string, requireSource?: boolean, now?: () => number, logger?: {warn?: (message: string, ...values: unknown[]) => void}, fs?: typeof nodeFs, projectRules?: ReturnType<typeof createClaudeProjectRules>, approvalPolicy?: (execution: any) => string | undefined, confirmDesktop?: (execution: any) => Promise<{ allowed: boolean, reason?: string }>, workingDirectory?: (execution: any) => string | undefined}} [options]
 */
export function createPermissionRules({ rulesPath, requireSource = false, now = Date.now, logger, fs = nodeFs, projectRules, approvalPolicy, workingDirectory, confirmDesktop } = {}) {
  const configured = text(rulesPath);
  // Política de aprobación efectiva del chat ('ask' | 'never'); undefined si no se puede saber.
  const policyOf = (exec) => {
    if (typeof approvalPolicy !== 'function') return undefined;
    try { return approvalPolicy(exec); } catch { return undefined; }
  };
  const projectedCwdOf = (exec) => {
    if (typeof workingDirectory !== 'function') return undefined;
    try { const value = workingDirectory(exec); return usableCwd(value) ? value : undefined; } catch { return undefined; }
  };
  const file = configured ?? defaultRulesPath();
  // Ejecuciones que ya pasaron por el waterfall (que sí puede preguntar). El guard lo consulta para
  // distinguir «esta `ask` ya se contestó» de «esta `ask` llegó por un camino sin preguntas».
  const alreadyDecided = new WeakSet();
  // Acciones de escritorio que la persona aceptó por la pregunta del chat, con los argumentos que vio.
  const confirmedDesktop = new WeakMap();
  let stamp; // huella de la última observación cuyo veredicto ya se resolvió
  let lastCheckAt = 0; // cuándo se resolvió esa huella (Date.now real, no el `now` de persist)
  let cached = empty(); // última política válida
  let settled = false; // si `cached` salió alguna vez de un archivo válido
  let lastError; // diagnóstico vigente (se limpia al volver a leer un archivo válido)
  let fatal = false; // si la situación vigente hace que read() lance
  function warn(error) { try { logger?.warn?.('permission-rules: %s', error?.message ?? error); } catch { /* diagnostics are non-blocking */ } }
  function unavailable(error) { return new RulesUnavailableError(`reglas no disponibles (${file}): ${error?.message ?? error}`, error); }
  // Reglas deny/ask del proyecto de Claude Code (`.claude/settings.json`) para la carpeta de cada ejecución.
  const claude = projectRules ?? createClaudeProjectRules({ fs, warn, validate: (rule) => TOOLS.has(rule.tool) && validPattern(rule.pattern) });
  function decideWith(doc, exec) {
    const projected = projectedCwdOf(exec);
    const cwd = projected ?? exec?.agent?.session?.header?.cwd;
    const extra = claude.rulesFor(exec, cwd);
    const options = { ...(usableCwd(cwd) ? { projectedCwd: cwd } : {}), fs, ...(typeof workingDirectory === 'function' && !projected ? { projectAllowOnly: true } : {}) };
    const decision = decideParsed(extra.length ? { version: 1, rules: [...doc.rules, ...extra] } : doc, exec, options);
    if (extra.length && decision?.reason && !doc.rules.some((r) => decision.reason === `regla: ${r.pattern}`) && extra.some((r) => decision.reason === `regla: ${r.pattern}`)) {
      return { ...decision, reason: `${decision.reason} (de .claude/settings.json del proyecto)` };
    }
    return decision;
  }
  // Copia defensiva para quien lee desde afuera. El camino caliente (waterfall y guard) usa `current()`,
  // que no clona: `decide` nunca modifica la política (rehace la lista con parseRules).
  function read() {
    return structuredClone(current());
  }
  function current() {
    // Dentro de la ventana TTL se repite el veredicto sin tocar el disco (cero `statSync`).
    const elapsed = Date.now() - lastCheckAt;
    if (stamp !== undefined && elapsed >= 0 && elapsed < RULES_STAMP_TTL_MS) {
      if (fatal) throw lastError;
      return cached;
    }
    let stampNow;
    let failure;
    let loaded;
    try {
      const stat = fs.statSync(file);
      stampNow = `file:${stat.mtimeMs}:${stat.ctimeMs}:${stat.size}`;
    } catch (error) {
      stampNow = `missing:${error.code ?? 'unknown'}`;
      failure = error;
    }
    lastCheckAt = Date.now();
    if (stampNow === stamp) {
      // Misma observación: se repite el veredicto anterior sin volver a avisar.
      if (fatal) throw lastError;
      return cached;
    }
    if (!failure) {
      try { loaded = parseRules(fs.readFileSync(file, 'utf8')); }
      catch (error) { failure = error; }
    }
    if (loaded) {
      stamp = stampNow;
      cached = loaded;
      settled = true;
      lastError = undefined;
      fatal = false;
      return cached;
    }
    stamp = stampNow;
    if (settled) {
      // Una política válida ya leída manda: se conserva y se avisa una vez por cambio.
      lastError = unavailable(failure);
      fatal = false;
      warn(failure);
      return cached;
    }
    cached = empty();
    // Sólo la AUSENCIA real desactiva el fence opcional. Un error sin `code` (controlador,
    // antivirus, error reconstruido) NO es ausencia: se trata como ilegible y falla cerrado.
    const absent = isAbsence(failure);
    if (absent && !requireSource) {
      // Ausencia inicial: opcional, pero visible (aviso + /rules) si el operador fijó el archivo.
      lastError = configured === undefined ? undefined : unavailable(failure);
      fatal = false;
      if (lastError) warn(failure);
      return cached;
    }
    // Presente pero ilegible/corrupto (o ausente en modo estricto): el fence no se apaga.
    lastError = unavailable(failure);
    fatal = true;
    warn(failure);
    throw lastError;
  }
  function persist(doc) {
    const valid = parseRules(doc);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temp = `${file}.${now()}-${randomUUID()}.tmp`;
    try { fs.writeFileSync(temp, JSON.stringify(valid, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); fs.renameSync(temp, file); }
    finally { try { fs.unlinkSync(temp); } catch (e) { if (e.code !== 'ENOENT') warn(e); } }
    stamp = undefined;
    lastCheckAt = 0; // nuestra propia escritura invalida la caché al instante
    cached = valid;
    settled = true;
    lastError = undefined;
    fatal = false;
  }
  function command(action, raw = '', agent = undefined) {
    try {
      let doc;
      let notice;
      try { doc = read(); notice = lastError; }
      catch (error) {
        if (!isRulesUnavailable(error)) throw error;
        // La gestión sí puede recrear el archivo; el fence sigue cerrado hasta que exista y sea válido.
        doc = empty();
        notice = error;
      }
      if (action === 'rules') {
        const filter = raw.trim();
        if (filter && !EFFECTS.has(filter) && !TOOLS.has(ruleToolOf(filter))) {
          throw new Error(`Filtro «${filter}» no reconocido. Uso: /rules [allow|ask|deny|<herramienta>]`);
        }
        const wanted = (r) => !filter || r.effect === filter || r.tool === ruleToolOf(filter);
        // El número es SIEMPRE la posición en la lista completa: es el que pide /unrule, también filtrando.
        const rows = doc.rules.map((r, i) => ({ r, n: i + 1 })).filter(({ r }) => wanted(r));
        const own = rows.length
          ? rows.map(({ r, n }) => `${n}. ${r.effect} ${r.tool} ${r.pattern}`).join('\n')
          : filter ? `Ninguna regla coincide con «${filter}».` : 'Sin reglas.';
        // Las del proyecto (Claude Code) van aparte y sin número: /unrule no las quita, se cambian en su archivo.
        const project = (agent ? claude.rulesFor({ agent }) : []).filter(wanted);
        const list = project.length
          ? `${own}\n\nDel proyecto (.claude/settings.json, solo deny/ask; se cambian en ese archivo):\n${project.map((r) => `- ${r.effect} ${r.tool} ${r.pattern}`).join('\n')}`
          : own;
        const total = filter && rows.length !== doc.rules.length ? ` Mostrando ${rows.length} de ${doc.rules.length}.` : '';
        const help = `\n\nNavegador (bsk_*): patrón por host o por «acción:objetivo» (p. ej. /deny bsk_page *.competidor.com, /deny bsk_inspect eval:*localStorage*).\n\nOrden: deny gana sobre ask y ask sobre allow.${total} Quitar: /unrule <n>. Archivo: ${file}`;
        return { kind: 'success', text: (notice ? `aviso: ${notice.message}\n${list}` : list) + help };
      }
      // Escribir con el archivo presente pero ilegible (JSON roto por una edición a mano, permisos)
      // lo reemplazaba por la lista en memoria: en un arranque con el archivo roto, solo la regla
      // nueva, y se perdían todas las demás. Sólo la AUSENCIA permite recrearlo.
      if (notice && !isAbsence(notice.cause)) {
        throw new Error(`No cambié nada: el archivo de reglas existe pero no se puede leer (${notice.message}). Corrígelo o muévelo y vuelve a intentarlo; escribir ahora borraría las reglas que tiene.`);
      }
      if (action === 'unrule') {
        const value = raw.trim();
        const index = /^\d+$/.test(value) ? Number(value) : 0;
        if (!Number.isSafeInteger(index) || index < 1 || index > doc.rules.length) {
          throw new Error(doc.rules.length
            ? `Índice de regla no válido: usa un número del 1 al ${doc.rules.length}. Usa /rules para verlos.`
            : 'Índice de regla no válido: no hay reglas que quitar. Usa /rules.');
        }
        const [removed] = doc.rules.splice(index - 1, 1); persist(doc);
        return { kind: 'success', text: `Regla ${index} eliminada: ${removed.effect} ${removed.tool} ${removed.pattern}. Los números de las siguientes bajan uno.` };
      }
      const usage = `Uso: /${action} ${TOOL_USAGE} <patrón sin saltos ni comillas desbalanceadas>`;
      if (/[\r\n]/.test(raw)) throw new Error(`El patrón no puede tener saltos de línea. ${usage}`);
      const match = /^\s*(\S+)[ \t]+([^\r\n]+?)\s*$/.exec(raw);
      if (!EFFECTS.has(action) || !match) {
        const only = raw.trim();
        throw new Error(only ? `Falta el patrón después de «${only}». ${usage}` : usage);
      }
      if (!TOOLS.has(match[1])) {
        const alias = RULE_ALIASES.get(match[1]);
        throw new Error(alias
          ? `«${match[1]}» se gobierna con las reglas de ${alias}: usa /${action} ${alias} ${match[2]}`
          : `Herramienta «${match[1]}» sin reglas. ${usage}`);
      }
      if (!validPattern(match[2])) throw new Error(`El patrón tiene comillas sin cerrar. ${usage}`);
      const rule = { effect: action, tool: match[1], pattern: match[2] };
      if (doc.rules.some(r => r.effect === rule.effect && r.tool === rule.tool && r.pattern === rule.pattern)) return { kind: 'success', text: 'La regla ya existe; sin cambios.' };
      doc.rules.push(rule); persist(doc);
      // Un allow que otra regla tapa no hace nada: se avisa en vez de dejar creer que autoriza.
      const shadow = action === 'allow' ? doc.rules.find(r => r.effect !== 'allow' && r.tool === rule.tool && globToRegExp(r.pattern, !TEXT_TOOLS.has(r.tool), !TEXT_TOOLS.has(r.tool) || DESKTOP_TOOL_SET.has(r.tool)).test(rule.pattern)) : undefined;
      const note = shadow ? `\nOjo: la regla ${doc.rules.indexOf(shadow) + 1} (${shadow.effect} ${shadow.tool} ${shadow.pattern}) gana sobre esta.` : '';
      return { kind: 'success', text: `Regla añadida: ${action} ${rule.tool} ${rule.pattern}${note}` };
    } catch (error) { return { kind: 'error', text: error.message }; }
  }
  async function preExecute(exec, next) {
    let decision;
    try { decision = decideWith(current(), exec); }
    catch (error) {
      if (!isRulesUnavailable(error)) warn(error);
      // Falla cerrada SÓLO donde el fence tiene dominio: devolver `next()` sería un allow tácito
      // para una herramienta cuyas reglas no se pudieron evaluar.
      if (governed(exec)) return { kind: 'deny', reason: reasonOf(error) };
    }
    // Un chat con aprobación `never` (el preset «Acceso total» del host) rechaza cada `ask` sin
    // preguntar y el host lo informa como «the user rejected tool», que no es cierto. Se deniega
    // acá con el motivo real. Nunca se convierte en allow: la regla pidió confirmación.
    if (decision?.kind === 'ask' && policyOf(exec) === 'never') {
      // El escritorio de la persona es la excepción: ahí la confirmación es obligatoria aun en acceso total,
      // y se pide por la pregunta del chat (ver desktop-confirm.js).
      if (typeof confirmDesktop === 'function' && desktopRequiresApproval(exec.name, exec.arguments)) {
        const shown = structuredClone(exec.arguments);
        const answer = await confirmDesktop(exec);
        if (answer?.allowed !== true) return { kind: 'deny', reason: answer?.reason ?? decision.reason };
        confirmedDesktop.set(exec, shown);
        return next();
      }
      return { kind: 'deny', reason: `${decision.reason} (${NEVER_ASK_NOTE})` };
    }
    // Se recuerda qué ejecuciones pasaron por acá: el guard necesita saber si una regla `ask` ya se
    // contestó en el waterfall o si llegó por un camino que no puede preguntar.
    if (exec !== null && typeof exec === 'object' && decision?.kind === 'ask') alreadyDecided.add(exec);
    return decision ?? next();
  }
  /**
   * Guard monotónico del host (`tools.guard`): corre siempre después del waterfall, aplica global
   * con contexto plano y sólo puede denegar. Un error de evaluación DENIEGA (antes devolvía
   * `undefined`, o sea autorizaba por omisión).
   */
  function guard(exec) {
    let decision;
    try { decision = decideWith(current(), exec); }
    catch (error) {
      if (!isRulesUnavailable(error)) warn(error);
      return governed(exec) ? reasonOf(error) : undefined;
    }
    if (decision === undefined) return undefined;
    if (decision.kind === 'deny') return `permission-rules: ${decision.reason}. ${DENY_ADVICE}`;
    // Una regla `ask` que llega hasta acá NO pasó por el waterfall (que es quien la contesta): este
    // camino no puede preguntar, así que se rechaza. Devolver `undefined` sería un allow
    // tácito, y una regla `/ask write **/.env` quedaría sin efecto por el plano agente.
    const confirmed = confirmedDesktop.get(exec);
    confirmedDesktop.delete(exec);
    const answered = confirmed === undefined ? alreadyDecided.has(exec) && policyOf(exec) !== 'never' : sameDesktopArguments(confirmed, exec.arguments);
    if (decision.kind === 'ask' && !answered) {
      return `permission-rules: ${decision.reason} pide confirmación y este camino no puede preguntarla, así que se rechaza. ${DENY_ADVICE}`;
    }
    if (desktopRequiresApproval(exec.name, exec.arguments)) markDesktopGuard(exec);
    return undefined;
  }
  return { read, command, preExecute, guard, diagnostic: () => lastError, path: file };
}

export function apply(ctx, config = {}) {
  const configured = text(config?.rulesPath);
  const rules = createPermissionRules({
    ...(configured === undefined ? {} : { rulesPath: configured }),
    ...(config?.requireSource === true ? { requireSource: true } : {}),
    logger: ctx.logger,
    // Opcional: sin el servicio `approval` del host se conserva el comportamiento de siempre.
    approvalPolicy: (exec) => {
      const approval = typeof ctx.get === 'function' ? ctx.get('approval') : undefined;
      const session = exec?.agent?.session;
      return approval && session && typeof approval.effectivePolicy === 'function' ? approval.effectivePolicy(session) : undefined;
    },
    confirmDesktop: (exec) => confirmDesktopAction(typeof ctx.get === 'function' ? ctx.get('userQuestions') : undefined, exec),
    workingDirectory: (exec) => {
      const service = typeof ctx.get === 'function' ? ctx.get('workingDirectory') : undefined;
      const session = exec?.agent?.session;
      return service && session && typeof service.get === 'function' ? service.get(session) : undefined;
    },
  });
  ctx.on('tools/pre-execute', rules.preExecute);
  // Además del waterfall, un guard monotónico (defensa en profundidad, no un reemplazo): corre
  // DESPUÉS del waterfall, aplica global con contexto plano y ningún otro guard puede forzar un
  // allow. Cubre cualquier ejecución que no pase por ese waterfall y sólo puede DENEGAR (devuelve un
  // string); las reglas `ask` siguen en el waterfall.
  // No hay causa demostrada de que el waterfall se haya perdido ejecuciones en la instancia viva:
  // la evidencia histórica muestra denegaciones del waterfall en el mismo PID. El guard se agrega
  // porque un fence que depende de un único punto de aplicación es frágil.
  // El disposer que devuelve el host se devuelve a `ctx.effect` para que el guard se retire con la
  // fila (antes se descartaba: el guard quedaba vivo tras un dispose/HMR).
  ctx.effect(() => {
    const tools = ctx.tools;
    if (!tools || typeof tools.guard !== 'function') {
      throw new Error('permission-rules: el servicio tools no expone guard(); no se monta el fence sin enforcement (no hay fallback silencioso).');
    }
    const dispose = tools.guard(rules.guard);
    // El disposer del host se devuelve al efecto, y si no fuera una función se entrega un no-op: un
    // efecto sin disposer deja el guard vivo tras un dispose/HMR.
    return typeof dispose === 'function' ? dispose : () => {};
  });
  // El registro va dentro del effect: si el servicio `commands` no está disponible (o se retira en
  // caliente) no se puede registrar la gestión, pero el fence YA quedó montado y no debe caerse con
  // ella. Se avisa una vez; un contexto plano sin `get` conserva el acceso directo.
  ctx.effect(() => {
    const commands = typeof ctx.get === 'function' ? ctx.get('commands') : ctx.commands;
    if (!commands || typeof commands.register !== 'function') {
      try { ctx.logger?.warn?.('permission-rules: sin servicio commands; la gestión /allow, /ask, /deny, /rules y /unrule no se registra (el fence sigue activo).'); } catch { /* diagnóstico no bloqueante */ }
      // El efecto DEBE devolver un disposer: sin `commands` no hay nada que desmontar, pero devolver
      // `undefined` rompe el contrato de `ctx.effect` (Cordis exige una función).
      return () => {};
    }
    // Descripciones que dicen qué hace cada regla (antes: «Gestionar reglas: /allow», igual para las cuatro).
    const RULE_COMMAND_DESCRIPTIONS = {
      allow: 'Permitir sin preguntar una herramienta o ruta (/allow <herramienta> <patrón>)',
      ask: 'Pedir confirmación antes de una herramienta o ruta (/ask <herramienta> <patrón>)',
      deny: 'Bloquear una herramienta o ruta (/deny <herramienta> <patrón>)',
      rules: 'Listar reglas de permisos (/rules [allow|ask|deny|<herramienta>] filtra)',
      unrule: 'Quitar una regla de permisos por número (/unrule <n>; /rules las lista)',
    };
    /** @param {{agent?: {session?: {header?: {cwd?: string}}}, rawInput?: string}} [options] */
    const listRulesHandler = ({ agent, rawInput } = {}) => rules.command('rules', typeof rawInput === 'string' ? rawInput : '', agent);
    for (const command of ['allow', 'ask', 'deny', 'rules', 'unrule']) {
      const input = command === 'rules'
        ? { hint: '[allow|ask|deny|<herramienta>]' }
        : command === 'unrule'
          ? { hint: '<n>' }
          : { hint: `${TOOL_USAGE} <patrón>` };
      ctx.effect(() => {
        const dispose = commands.register({
          name: command,
          description: RULE_COMMAND_DESCRIPTIONS[command],
          ...(input === undefined ? {} : { input }),
          handler: command === 'rules' ? listRulesHandler : ({ rawInput }) => rules.command(command, rawInput),
        });
        return typeof dispose === 'function' ? dispose : () => {};
      });
    }
    return () => {};
  });
  return rules;
}
