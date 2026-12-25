// Reglas de permisos de un proyecto hecho con Claude Code (`<proyecto>/.claude/settings.json` y
// `settings.local.json`, `permissions.deny` / `permissions.ask`) traducidas a reglas de este fence. Solo
// deny y ask: un `allow` de un repositorio ampliaría permisos sin que la persona lo decida, así que se
// ignora. El `.claude` del home (el personal) no se lee como proyecto.
import nodeFs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const SETTINGS_FILES = ['settings.json', 'settings.local.json'];
const MAX_BYTES = 256 * 1024;

/** Carpeta del proyecto: la más cercana con `.git`, o la del chat. */
export function projectRootOf(cwd, fs = nodeFs) {
  let dir = path.resolve(cwd);
  for (;;) {
    if (fs.existsSync(path.join(dir, '.git'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) return path.resolve(cwd);
    dir = up;
  }
}

const slash = (value) => value.replace(/\\/gu, '/');

/**
 * Ruta de una regla de Claude Code → patrón absoluto de este fence (las rutas se comparan también en su
 * forma absoluta para deny/ask). Como en Claude Code: `//x` es absoluta, `~/x` del home, `/x` y `./x`
 * relativas a la carpeta del proyecto, y un patrón sin `/` vale a cualquier profundidad (como .gitignore).
 */
export function claudePathPattern(spec, projectRoot, homeDir = os.homedir()) {
  let value = String(spec ?? '').trim();
  if (!value) return undefined;
  if (value.startsWith('//')) {
    const rest = value.slice(2);
    return slash(/^[A-Za-z]:/u.test(rest) ? rest : '/' + rest);
  }
  if (value === '~' || value.startsWith('~/')) return slash(path.join(homeDir, value.slice(1)));
  const anchored = value.startsWith('/') || value.startsWith('./') || value.includes('/');
  value = value.replace(/^\.?\/+/u, '');
  const root = slash(projectRoot).replace(/\/+$/u, '');
  return anchored ? `${root}/${value}` : `${root}/**/${value}`;
}

/**
 * Una regla de Claude Code (`Bash(git push:*)`, `Read(./.env)`, `WebFetch(domain:x)`) → reglas de este fence.
 * @param {string} entry
 * @param {string} effect
 * @param {{projectRoot?: string, homeDir?: string}} [options]
 */
export function translateClaudeRule(entry, effect, { projectRoot, homeDir = os.homedir() } = {}) {
  const match = /^\s*([A-Za-z]+)(?:\((.*)\))?\s*$/su.exec(String(entry ?? ''));
  if (!match) return [];
  const [, tool, rawSpec] = match;
  const spec = rawSpec === undefined ? undefined : rawSpec.trim();
  const rule = (target, pattern) => ({ effect, tool: target, pattern, source: 'claude' });
  if (tool === 'Bash' || tool === 'PowerShell') {
    // `git push:*` es «empieza con git push» en Claude Code; los dos shells se vigilan entre sí.
    const pattern = spec === undefined || spec === '' || spec === '*' ? '*' : spec.endsWith(':*') ? `${spec.slice(0, -2)}*` : spec;
    return [rule(tool === 'Bash' ? 'bash' : 'pwsh', pattern)];
  }
  if (tool === 'WebFetch') {
    if (spec === undefined || spec === '') return [rule('web_fetch', '*')];
    const domain = /^domain:(.+)$/u.exec(spec);
    return domain ? [rule('web_fetch', domain[1].trim().toLowerCase())] : [];
  }
  if (tool === 'WebSearch') return [rule('web_search', spec ? spec : '*')];
  const readers = ['read', 'glob', 'grep'];
  const writers = ['edit', 'write', 'str_replace_editor'];
  const targets = tool === 'Read' ? readers : tool === 'Edit' ? writers : tool === 'Write' ? ['write'] : tool === 'Glob' ? ['glob'] : tool === 'Grep' ? ['grep'] : null;
  if (!targets) return [];
  const pattern = spec === undefined || spec === '' ? '**' : claudePathPattern(spec, projectRoot, homeDir);
  return pattern ? targets.map((target) => rule(target, pattern)) : [];
}

/** `permissions.deny` y `permissions.ask` de un settings de Claude Code → reglas (sin `allow`). */
export function claudeRulesFromSettings(settings, options = {}) {
  const permissions = settings && typeof settings === 'object' ? settings.permissions : undefined;
  const rules = [];
  for (const effect of ['deny', 'ask']) {
    const list = Array.isArray(permissions?.[effect]) ? permissions[effect] : [];
    for (const entry of list.slice(0, 500)) if (typeof entry === 'string') rules.push(...translateClaudeRule(entry, effect, options));
  }
  return rules;
}

/** Si `<projectRoot>/.claude` es, o apunta a, el `.claude` del home. */
export function isPersonalClaude(projectRoot, homeDir = os.homedir(), fs = nodeFs) {
  const real = (value) => { try { return fs.realpathSync(value); } catch { return path.resolve(value); } };
  const same = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const here = path.join(projectRoot, '.claude');
  return same(path.resolve(here), path.resolve(homeDir, '.claude')) || (fs.existsSync(here) && same(real(here), real(path.join(homeDir, '.claude'))));
}

export const CLAUDE_SETTINGS_TTL_MS = 300;
const SETTINGS_CACHE_MAX = 256;

/** @param {{fs?: typeof nodeFs, homeDir?: string, warn?: (error: unknown) => void, validate?: (rule: {effect: string, tool: string, pattern: string, source: string}) => boolean, now?: () => number, rootTtlMs?: number, settingsTtlMs?: number}} [options] */
export function createClaudeProjectRules({ fs = nodeFs, homeDir = os.homedir(), warn = () => {}, validate = () => true, now = Date.now, rootTtlMs = 5000, settingsTtlMs = CLAUDE_SETTINGS_TTL_MS } = {}) {
  const cache = new Map();
  // Buscar `.git` subiendo carpetas y resolver el `.claude` personal costaba ~0,4 ms por llamada (dos
  // por herramienta: waterfall y guard). La carpeta del proyecto de un chat casi nunca cambia: se
  // recuerda unos segundos. Los settings (y su ausencia) se miran por mtime como mucho cada `settingsTtlMs`: una regla
  // nueva en `.claude/settings.json` rige a los 300 ms como tarde, igual que las de rules.json.
  const roots = new Map();
  const ROOTS_MAX = 256;
  const rootFor = (cwd) => {
    const at = now();
    const hit = roots.get(cwd);
    if (hit && at - hit.at < rootTtlMs) return hit;
    const root = projectRootOf(cwd, fs);
    const entry = { at, root, personal: isPersonalClaude(root, homeDir, fs) };
    if (roots.size >= ROOTS_MAX) roots.delete(roots.keys().next().value);
    roots.set(cwd, entry);
    return entry;
  };
  const rulesOf = ({ root, personal }) => {
    if (personal) return [];
    const rules = [];
    const at = now();
    for (const name of SETTINGS_FILES) {
      const file = path.join(root, '.claude', name);
      let entry = cache.get(file);
      if (entry && at - entry.checkedAt < settingsTtlMs) {
        if (!entry.missing) rules.push(...entry.rules);
        continue;
      }
      let stat;
      try { stat = fs.statSync(file); } catch {
        if (!cache.has(file) && cache.size >= SETTINGS_CACHE_MAX) cache.delete(cache.keys().next().value);
        cache.set(file, { checkedAt: at, missing: true, stamp: '', rules: [] });
        continue;
      }
      const stamp = `${stat.mtimeMs}:${stat.size}`;
      if (!entry || entry.missing || entry.stamp !== stamp) {
        let parsed = [];
        if (stat.size <= MAX_BYTES) {
          try {
            parsed = claudeRulesFromSettings(JSON.parse(fs.readFileSync(file, 'utf8')), { projectRoot: root, homeDir }).filter((rule) => {
              if (validate(rule)) return true;
              warn(new Error(`regla de ${file} no válida para este fence: ${rule.tool} ${rule.pattern}`));
              return false;
            });
          } catch (error) {
            warn(new Error(`${file} no se pudo leer como JSON: ${error?.message ?? error}`, { cause: error }));
          }
        }
        entry = { checkedAt: at, missing: false, stamp, rules: parsed };
        if (!cache.has(file) && cache.size >= SETTINGS_CACHE_MAX) cache.delete(cache.keys().next().value);
        cache.set(file, entry);
      } else {
        entry.checkedAt = at;
      }
      rules.push(...entry.rules);
    }
    return rules;
  };
  return {
    rulesFor(execution, cwdOverride) {
      const cwd = typeof cwdOverride === 'string' && cwdOverride ? cwdOverride : execution?.agent?.session?.header?.cwd;
      if (typeof cwd !== 'string' || !path.isAbsolute(cwd)) return [];
      try { return rulesOf(rootFor(cwd)); } catch (error) { warn(error); return []; }
    },
  };
}
