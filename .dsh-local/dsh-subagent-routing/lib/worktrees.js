// Árboles de trabajo de git aislados por agente o subagente (`enter_worktree` / `exit_worktree`).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';

/**
 * Worktree manager per agent/subagent (F4 & F10).
 * Allocates isolated worktrees on demand or when file conflicts are detected.
 */
export function createWorktreeManager({
  home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh'),
  runGit = (/** @type {string[]} */ args, /** @type {import('node:child_process').SpawnSyncOptionsWithStringEncoding} */ options) => spawnSync('git', args, options),
} = {}) {
  const worktreesById = new Map();
  const activeFileClaims = new Map();
  const ownership = new Map();
  const worktreesRoot = path.resolve(home, 'worktrees');
  const normalizePath = (value) => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
  const inside = (root, value) => {
    const relative = path.relative(root, value);
    return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative);
  };
  function noLinksTo(value) {
    const absolute = path.resolve(value);
    let current = path.parse(absolute).root;
    for (const segment of absolute.slice(current.length).split(path.sep).filter(Boolean)) {
      current = path.join(current, segment);
      let stat;
      try { stat = fs.lstatSync(current); } catch (error) { if (error.code === 'ENOENT') break; throw error; }
      if (stat.isSymbolicLink()) throw new Error(`La ruta del árbol de trabajo contiene un enlace o junction: ${current}`);
    }
  }
  function noLinksInTree(root, skip = new Set()) {
    noLinksTo(root);
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const target = path.join(root, entry.name);
      const stat = fs.lstatSync(target);
      if (stat.isSymbolicLink()) throw new Error(`El contenido del árbol de trabajo contiene un enlace o junction: ${target}`);
      if (stat.isDirectory()) noLinksInTree(target);
      else if (!stat.isFile()) throw new Error(`Contenido no admitido en el árbol de trabajo: ${target}`);
    }
  }
  const identityOf = (stat) => `${stat.dev}:${stat.ino}:${stat.birthtimeMs}`;
  function assertOwnedPath(worktreePath, expected) {
    if (!path.isAbsolute(worktreePath) || !inside(worktreesRoot, worktreePath)) throw new Error('El árbol de trabajo está fuera de su carpeta gestionada.');
    noLinksTo(worktreePath);
    const stat = fs.lstatSync(worktreePath);
    if (!stat.isDirectory() || identityOf(stat) !== expected) throw new Error('Cambió la propiedad de la carpeta del árbol de trabajo; no se borró ningún archivo.');
    if (normalizePath(fs.realpathSync(worktreePath)) !== normalizePath(worktreePath)) throw new Error('La ruta del árbol de trabajo ya no resuelve a su carpeta reservada.');
  }
  function assertRecord(record) {
    const expected = ownership.get(record.id);
    if (!expected || worktreesById.get(record.id) !== record) throw new Error('No se puede comprobar la propiedad del árbol de trabajo.');
    assertOwnedPath(record.worktreePath, expected.worktree);
    noLinksTo(record.baseCwd);
    if (identityOf(fs.lstatSync(record.baseCwd)) !== expected.source) throw new Error('Cambió la carpeta de origen del árbol de trabajo; revísala antes de seguir.');
  }
  function git(args, cwd, timeout) {
    const result = runGit(args, { cwd, encoding: 'utf8', timeout });
    if (result.error || result.status !== 0) throw new Error(`git ${args.slice(0, 2).join(' ')} failed: ${String(result.error?.message ?? result.stderr ?? `status ${result.status}`).slice(0, 1000)}`);
    return result;
  }
  function hasGit(baseCwd) {
    const marker = path.join(baseCwd, '.git');
    if (!fs.existsSync(marker)) return false;
    noLinksTo(marker);
    return true;
  }

  /**
   * @param {{ agentId?: string, baseCwd?: string, name?: string, branch?: string }} options
   */
  function enterWorktree({
    agentId = 'agent',
    baseCwd = process.cwd(),
    name,
    branch,
  } = {}) {
    const safeName = String(name || `${agentId}-${randomUUID().slice(0, 6)}`).replace(/[^A-Za-z0-9_-]/g, '-');
    const branchName = branch || `dsh-wt-${safeName}`;
    const wtRoot = path.join(worktreesRoot, safeName);
    baseCwd = path.resolve(baseCwd);
    const existing = worktreesById.get(safeName);
    if ((existing && existing.status !== 'discarded') || [...worktreesById.values()].some((record) => record.status !== 'discarded' && normalizePath(record.worktreePath) === normalizePath(wtRoot))) throw new Error(`Ya existe un árbol de trabajo "${safeName}".`);
    if (!inside(worktreesRoot, wtRoot) || inside(baseCwd, wtRoot) || normalizePath(baseCwd) === normalizePath(wtRoot)) throw new Error('El destino del árbol de trabajo debe ser distinto del origen y quedar dentro de la carpeta gestionada.');
    noLinksTo(baseCwd);
    noLinksTo(wtRoot);
    if (!fs.statSync(baseCwd).isDirectory()) throw new Error('El origen del árbol de trabajo debe ser una carpeta.');
    fs.mkdirSync(worktreesRoot, { recursive: true });
    noLinksTo(worktreesRoot);
    // Exclusive reservation also protects against other manager instances.
    fs.mkdirSync(wtRoot);
    const ownedIdentity = identityOf(fs.lstatSync(wtRoot));
    const skipped = new Set(['.git', 'node_modules', '.dsh-local']);
    let gitBacked;
    try {
      assertOwnedPath(wtRoot, ownedIdentity);
      if (fs.readdirSync(wtRoot).length) throw new Error('La reserva del árbol de trabajo ya no está vacía.');
      gitBacked = hasGit(baseCwd);
      noLinksInTree(baseCwd, skipped);
      if (gitBacked) git(['worktree', 'add', '-b', branchName, wtRoot, 'HEAD'], baseCwd, 15000);
      else {
        for (const entry of fs.readdirSync(baseCwd, { withFileTypes: true })) {
          if (skipped.has(entry.name)) continue;
          assertOwnedPath(wtRoot, ownedIdentity);
          fs.cpSync(path.join(baseCwd, entry.name), path.join(wtRoot, entry.name), { recursive: true, errorOnExist: true, force: false });
        }
      }
      assertOwnedPath(wtRoot, ownedIdentity);
      noLinksInTree(wtRoot);
    } catch (error) {
      // Only an empty reservation still proved to be ours can be cleaned up.
      // Git/copy failures may leave reviewable data; never recursively erase it.
      try { assertOwnedPath(wtRoot, ownedIdentity); fs.rmdirSync(wtRoot); } catch { /* Preserve non-empty or changed directories. */ }
      throw error;
    }

    const record = {
      id: safeName,
      agentId,
      baseCwd,
      worktreePath: wtRoot,
      branch: branchName,
      gitBacked,
      status: 'active',
      createdAt: Date.now(),
    };
    ownership.set(safeName, { worktree: ownedIdentity, source: identityOf(fs.lstatSync(baseCwd)) });
    worktreesById.set(safeName, record);
    return structuredClone(record);
  }

  function inspectWorktreeDiff(id) {
    const record = worktreesById.get(id);
    if (!record) throw new Error(`No existe el árbol de trabajo "${id}".`);
    assertRecord(record);
    noLinksInTree(record.worktreePath);
    if (record.gitBacked) {
      // -z: nombres con espacios o acentos sin comillas ni escapes octales; los renombres traen el origen
      // en la entrada siguiente. Los archivos nuevos se marcan con intent-to-add para que `diff HEAD` los
      // muestre (antes el diff los omitía y la persona aprobaba sin verlos).
      const status = git(['-c', 'core.quotepath=false', 'status', '--porcelain=v1', '-z', '--untracked-files=all'], record.worktreePath, 5000);
      const filesChanged = parsePorcelainZ(String(status.stdout ?? ''));
      if (filesChanged.length > 0) git(['add', '--intent-to-add', '--', '.'], record.worktreePath, 5000);
      const diff = git(['-c', 'core.quotepath=false', 'diff', '--no-color', 'HEAD'], record.worktreePath, 5000);
      return {
        id,
        worktreePath: record.worktreePath,
        branch: record.branch,
        filesChanged,
        diff: String(diff.stdout ?? ''),
      };
    }

    // Non-git directory comparison against baseCwd
    noLinksTo(record.baseCwd);
    const excluded = new Set(['.git', 'node_modules', '.dsh-local']);
    noLinksInTree(record.baseCwd, excluded);
    noLinksInTree(record.worktreePath);
    const collect = (root) => {
      const entries = new Map();
      const walk = (dir, relBase = '') => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (excluded.has(entry.name)) continue;
          const rel = relBase ? `${relBase}/${entry.name}` : entry.name;
          const target = path.join(dir, entry.name);
          const stat = fs.lstatSync(target);
          if (stat.isSymbolicLink()) throw new Error(`La comparación del árbol de trabajo encontró un enlace o junction: ${target}`);
          if (stat.isDirectory()) {
            entries.set(rel, { kind: 'directory' });
            walk(target, rel);
          } else if (stat.isFile()) entries.set(rel, { kind: 'file', path: target });
          else throw new Error(`Entrada no admitida en la comparación del árbol de trabajo: ${target}`);
        }
      };
      walk(root);
      return entries;
    };
    const baseEntries = collect(record.baseCwd);
    const worktreeEntries = collect(record.worktreePath);
    const filesChanged = [];
    const diffs = [];
    const paths = [...new Set([...baseEntries.keys(), ...worktreeEntries.keys()])].sort();
    const readContent = (entry) => {
      noLinksTo(entry.path);
      const stat = fs.lstatSync(entry.path);
      if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`Una entrada cambió mientras se comparaba el árbol de trabajo: ${entry.path}`);
      return fs.readFileSync(entry.path);
    };
    const asText = (content) => {
      try { return new TextDecoder('utf-8', { fatal: true }).decode(content); }
      catch { return undefined; }
    };
    for (const rel of paths) {
      const baseEntry = baseEntries.get(rel);
      const worktreeEntry = worktreeEntries.get(rel);
      if (baseEntry?.kind === 'directory' && worktreeEntry?.kind === 'directory') continue;
      if (!baseEntry || !worktreeEntry) {
        const present = baseEntry ?? worktreeEntry;
        if (present.kind === 'directory') continue;
        filesChanged.push(rel);
        const deleted = Boolean(baseEntry);
        const presentContent = readContent(present);
        const content = asText(presentContent);
        diffs.push(content === undefined
          ? `--- a/${rel}\n+++ b/${rel}\nBinary file ${deleted ? 'deleted' : 'added'} (${presentContent.length} bytes)`
          : `--- a/${rel}\n+++ b/${rel}\n${deleted ? `@@ -1 +0,0 @@\n-${content.trimEnd()}` : `@@ -0,0 +1 @@\n+${content.trimEnd()}`}`);
        continue;
      }
      if (baseEntry.kind !== worktreeEntry.kind) {
        filesChanged.push(rel);
        diffs.push(`--- a/${rel}\n+++ b/${rel}\ntype conflict: source ${baseEntry.kind}, worktree ${worktreeEntry.kind}`);
        continue;
      }
      if (baseEntry.kind === 'file') {
        const baseContent = readContent(baseEntry);
        const worktreeContent = readContent(worktreeEntry);
        if (baseContent.equals(worktreeContent)) continue;
        filesChanged.push(rel);
        const baseText = asText(baseContent);
        const worktreeText = asText(worktreeContent);
        diffs.push(baseText === undefined || worktreeText === undefined
          ? `--- a/${rel}\n+++ b/${rel}\nBinary file differs (source ${baseContent.length} bytes, worktree ${worktreeContent.length} bytes)`
          : `--- a/${rel}\n+++ b/${rel}\n@@ -1 +1 @@\n-${baseText.trimEnd()}\n+${worktreeText.trimEnd()}`);
      }
    }
    return {
      id,
      worktreePath: record.worktreePath,
      branch: record.branch,
      filesChanged,
      diff: diffs.join('\n'),
    };
  }

  function exitWorktree(id, { action = 'keep' } = {}) {
    const record = worktreesById.get(id);
    if (!record) throw new Error(`No existe el árbol de trabajo "${id}".`);
    if (!['keep', 'discard'].includes(action)) throw new Error('La acción del árbol de trabajo debe ser keep o discard.');
    const inspection = inspectWorktreeDiff(id);
    if (action === 'discard') {
      assertRecord(record);
      noLinksInTree(record.worktreePath);
      if (record.gitBacked) {
        noLinksTo(record.baseCwd);
        git(['worktree', 'remove', '--force', record.worktreePath], record.baseCwd, 10000);
        // La rama dsh-wt-* quedaba viva tras descartar. Si git no la borra, el descarte igual vale.
        if (record.branch) runGit(['branch', '-D', record.branch], { cwd: record.baseCwd, encoding: 'utf8', timeout: 5000 });
      } else {
        fs.rmSync(record.worktreePath, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
      }
      try { fs.lstatSync(record.worktreePath); throw new Error('El descarte no borró la carpeta del árbol de trabajo.'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      record.status = 'discarded';
    } else {
      // 'keep' leaves changes reviewable so the user decides the merge (E40)
      record.status = 'ready_for_review';
    }
    return {
      ...structuredClone(record),
      filesChanged: inspection.filesChanged,
      diff: inspection.diff,
      mergePendingUserApproval: action !== 'discard' && inspection.filesChanged.length > 0,
    };
  }

  /**
   * Allocate an isolated worktree only when a file conflict is detected (User decision #5).
   */
  function ensureWorktreeOnConflict({ agentId, baseCwd, targetFiles = [] }) {
    const normalized = targetFiles.map((f) => path.resolve(baseCwd, f).toLowerCase());
    const conflictingOwner = normalized
      .map((f) => activeFileClaims.get(f))
      .find((owner) => owner && owner !== agentId);

    for (const f of normalized) {
      if (!activeFileClaims.has(f)) activeFileClaims.set(f, agentId);
    }

    if (!conflictingOwner) {
      return { conflict: false, cwd: baseCwd, worktree: null };
    }
    const worktree = enterWorktree({ agentId, baseCwd, name: `conflict-${agentId}` });
    return {
      conflict: true,
      conflictingOwner,
      cwd: worktree.worktreePath,
      worktree,
    };
  }

  return {
    enterWorktree,
    inspectWorktreeDiff,
    exitWorktree,
    ensureWorktreeOnConflict,
    list: () => [...worktreesById.values()].map((w) => structuredClone(w)),
  };
}

/** Rutas de `git status --porcelain=v1 -z`; en un renombre o copia se queda con el destino. */
export function parsePorcelainZ(text) {
  const parts = String(text ?? '').split('\0');
  const files = [];
  for (let i = 0; i < parts.length; i++) {
    const entry = parts[i];
    if (entry.length < 4) continue;
    files.push(entry.slice(3));
    if (entry[0] === 'R' || entry[0] === 'C') i++;
  }
  return files;
}
