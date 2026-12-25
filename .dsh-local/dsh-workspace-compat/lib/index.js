// dsh-workspace-compat: lo de un proyecto hecho con Claude Code que DSH no veía. Hoy, sus skills
// (`.claude/skills`) y sus comandos (`.claude/commands`), como un proveedor más del registro de skills
// del host (plano HOST: vale para todos los chats). `CLAUDE.md` ya lo lee dsh-agent-instructions y las
// skills de usuario (`~/.claude/skills`) el preset.
import nodeFs from 'node:fs';
import path from 'node:path';
import { discoverClaudeProject, isLocalDirectory, loadClaudeSkill, projectRootOf } from './claude-skills.js';

export * from './claude-skills.js';

export const name = 'dsh-workspace-compat';
export const inject = ['skills'];

/**
 * Comandos de DSH que un `.claude/commands/<nombre>.md` no puede tapar (los del host y los del perfil,
 * como los lista verify-preset y dsh-cldesh-ui).
 */
export const RESERVED_COMMANDS = Object.freeze(new Set([
  'accept-edits', 'agents', 'agy', 'archive', 'clear', 'compact', 'config', 'context', 'cost', 'diff', 'doctor',
  'effort', 'export', 'fast', 'feedback', 'fork', 'goal', 'grill-me', 'help', 'hooks', 'init', 'insights',
  'keybindings', 'learn', 'loop', 'mcp', 'memory', 'models', 'nested-subagents', 'new', 'notify', 'permission',
  'plan', 'plugins', 'prices', 'ps', 'rename', 'restart', 'resume', 'review', 'rewind', 'rules', 'deny', 'allow',
  'ask', 'unrule', 'schedule', 'security-review', 'skills', 'status', 'statusline', 'stop', 'tasks', 'todos', 'transcript',
  'undo', 'usage',
  'jobs', 'retry-agent', 'gaps', 'drive', 'agent-access', 'preferencias', 'think', 'find-plugin', 'connect', 'model',
  'browser', 'btw', 'novedades', 'output-style', 'espacio', 'ajustes', 'papelera',
]));

const MAX_WATCHED = 20;

function hostSkillNames(candidates) {
  const used = new Set([...RESERVED_COMMANDS, ...candidates.filter(entry => !entry.name.includes(':')).map(entry => entry.name)]);
  return candidates.map(entry => {
    if (!entry.name.includes(':')) return entry;
    // El registro de skills del host no admite «:»; conserva el nombre de origen en el localizador.
    const base = entry.name.replace(/:/gu, '-');
    let name = base;
    for (let suffix = 2; used.has(name); suffix += 1) name = `${base}-${suffix}`;
    used.add(name);
    return { ...entry, name, locator: { ...entry.locator, commandName: entry.name } };
  });
}

/** Proveedor del registro de skills (contrato de dsh-skill: name, list, get). */
export function createClaudeProvider({ control, fs = nodeFs, logger, watch = true, now = Date.now, rootTtlMs = 5000 } = {}) {
  const watchers = new Map();
  // El host pide la lista en cada turno. Si las carpetas de .claude no cambiaron, se devuelve la anterior.
  const listed = new Map();
  // Buscar la raíz del proyecto sube por los directorios con `existsSync` en cada turno. Es la misma
  // raíz durante una sesión: se recuerda unos segundos (como el fence de permisos) y se renueva sola.
  const roots = new Map();
  const ROOTS_MAX = 256;
  const rootFor = (cwd) => {
    const at = now();
    const hit = roots.get(cwd);
    if (rootTtlMs > 0 && hit && at - hit.at < rootTtlMs) return hit.root;
    const root = projectRootOf(cwd, fs);
    if (roots.size >= ROOTS_MAX) roots.delete(roots.keys().next().value);
    roots.set(cwd, { at, root });
    return root;
  };
  // El sello recorre el árbol: crear un comando en commands/team/ no cambia el mtime de
  // commands, así que mirar solo los tres directorios superiores dejaba listas viejas.
  const STAMP_MAX_ENTRIES = 2000;
  const stampOf = async (root) => {
    const parts = [];
    let overflow = false;
    const add = (label, stat) => parts.push(`${label}:${stat.mtimeMs}:${stat.size}`);
    const walk = async (dir, rel, depth) => {
      if (overflow) return;
      if (depth > 6) { overflow = true; return; }
      let entries;
      try { entries = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
      for (const entry of entries.sort((a, b) => String(a.name).localeCompare(String(b.name)))) {
        if (parts.length >= STAMP_MAX_ENTRIES) { overflow = true; return; }
        const full = path.join(dir, entry.name);
        let stat;
        try { stat = fs.lstatSync(full); } catch { continue; }
        if (stat.isSymbolicLink?.()) continue;
        if (stat.isDirectory()) {
          add(`${rel}/${entry.name}`, stat);
          await walk(full, `${rel}/${entry.name}`, depth + 1);
        } else if (stat.isFile()) add(`${rel}/${entry.name}`, stat);
      }
    };
    for (const name of ['skills', 'commands', 'agents']) {
      const base = path.join(root, '.claude', name);
      let stat;
      try { stat = fs.lstatSync(base); } catch { parts.push(`${name}:0`); continue; }
      add(name, stat);
      if (stat.isDirectory() && !stat.isSymbolicLink?.()) await walk(base, name, 0);
    }
    return overflow ? undefined : parts.join('|');
  };
  // El host vuelve a pedir la lista en cada turno: el mismo aviso (un comando que choca, el .claude
  // personal) se repetía en el registro cada vez. Se avisa una vez por texto, hasta 200 distintos.
  const warned = new Set();
  const warnOnce = (message) => {
    if (warned.has(message) || warned.size >= 200) return;
    warned.add(message);
    try { logger?.warn?.(message); } catch { /* diagnóstico no bloqueante */ }
  };
  let timer = null;
  let disposed = false;
  const invalidate = () => {
    if (disposed) return;
    listed.clear();
    if (timer !== null) return;
    timer = setTimeout(() => { timer = null; control?.invalidate?.(); }, 300);
    timer.unref?.();
  };
  const observe = (root) => {
    if (!watch || watchers.has(root) || watchers.size >= MAX_WATCHED) return;
    const dir = path.join(root, '.claude');
    if (!isLocalDirectory(dir, fs)) return;
    try {
      const watcher = fs.watch(dir, { recursive: true }, (_event, file) => {
        if (!file || /^(skills|commands|agents)([\\/]|$)/u.test(String(file))) invalidate();
      });
      watcher.on?.('error', () => {
        if (watchers.get(root) !== watcher) return;
        watchers.delete(root);
        try { watcher.close(); } catch { /* ya cerrado */ }
        invalidate();
      });
      watchers.set(root, watcher);
    } catch { /* sin vigilancia: se ve al reiniciar o al editar con el agente */ }
  };
  return {
    name: 'claude-project',
    async list(options = {}) {
      if (disposed || typeof options.cwd !== 'string' || !path.isAbsolute(options.cwd)) return [];
      const root = rootFor(options.cwd);
      observe(root);
      const stamp = await stampOf(root);
      const hit = listed.get(root);
      if (stamp !== undefined && hit && hit.stamp === stamp) return hit.list;
      const list = hostSkillNames(discoverClaudeProject(root, { reserved: RESERVED_COMMANDS, warn: warnOnce, fs }));
      if (stamp === undefined) listed.delete(root);
      else {
        if (listed.size >= 32) listed.delete(listed.keys().next().value);
        listed.set(root, { stamp, list });
      }
      return list;
    },
    async get(candidate) {
      return disposed ? undefined : loadClaudeSkill(candidate, { fs });
    },
    /** Una escritura del agente adentro de `.claude/` cambia la lista sin esperar al vigilante. */
    observeMutation(displayPath) {
      if (/(^|[\\/])\.claude[\\/](skills|commands|agents)([\\/]|$)/u.test(String(displayPath ?? ''))) invalidate();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      const active = [...watchers.values()];
      watchers.clear();
      listed.clear();
      roots.clear();
      for (const watcher of active) { try { watcher.close(); } catch { /* ya cerrado */ } }
    },
  };
}

export function apply(ctx) {
  let provider;
  ctx.skills.registerProvider((control) => {
    provider = createClaudeProvider({ control, logger: ctx.logger });
    return provider;
  });
  ctx.effect(() => () => provider?.dispose(), 'dsh-workspace-compat: vigilantes');
  if (typeof ctx.on === 'function') ctx.on('fs/observed', (target) => provider?.observeMutation(target?.displayPath));
}
