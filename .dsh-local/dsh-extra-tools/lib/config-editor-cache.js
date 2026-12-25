// Caché por huella de archivo para `configEditor.configuration()` y `configEditor.load()`.
// Durante el arranque, `settings.describe()` llama ~12-19 veces a `configuration()`, que en el host
// vuelve a parsear `cordis.patch.yml` (377 KB / 10k líneas) y ejecuta `composeEntries()` una vez por
// cada fila sobrescrita (~240-380 clones profundos). Aquí memoizamos `load()` por huella de disco
// (`mtimeNs:size:ino`) y componemos la capa `inherited` una sola vez por capa base.
import fs from 'node:fs';
import path from 'node:path';
import { composeEntries } from '@deepseek-ai/dsh-app-boot';

export const name = 'extra-tools-config-editor-cache';
export const inject = ['configEditor'];

const MUTATORS = ['edit', 'editRow', 'insert', 'remove', 'replaceConfig', 'synchronize', 'reconcile', 'commit'];
const PATCHED = new WeakSet();

function flatten(rows) {
  return rows.flatMap((row) => [row, ...(row.group && Array.isArray(row.config) ? flatten(row.config) : [])]);
}

function matchesOverride(patch, entry) {
  return patch?.id === entry.options.id && patch.insert === void 0 && (!patch.name || patch.name === entry.options.name);
}

function overridesConfig(patch, entry) {
  return Object.hasOwn(patch, 'config') && matchesOverride(patch, entry);
}

function fileStamp(filePath, statSync = fs.statSync) {
  if (typeof filePath !== 'string' || filePath === '') return 'missing';
  try {
    const st = statSync(filePath, { bigint: true });
    return `${st.mtimeNs}:${st.size}:${st.ino}`;
  } catch (error) {
    if (error?.code === 'ENOENT' || error?.code === 'ENOTDIR') return 'missing';
    return null;
  }
}

export function stampForEditor(editor, statSync = fs.statSync) {
  const ctx = editor?.ownerContext?.profileContext;
  if (!ctx?.dir || !ctx?.patchPath) return null;
  const sPatch = fileStamp(ctx.patchPath, statSync);
  const sHome = fileStamp(editor.homePatchPath, statSync);
  const sPkg = fileStamp(path.join(ctx.dir, 'package.json'), statSync);
  if (sPatch === null || sHome === null || sPkg === null) return null;
  return `${ctx.dir}\0${sPatch}\0${sHome}\0${sPkg}`;
}

/**
 * @param {any} editor
 * @param {{ ctx?: any, statSync?: typeof fs.statSync, compose?: typeof composeEntries }} [options]
 */
export function installConfigEditorCache(editor, {
  statSync = fs.statSync,
  compose = composeEntries,
} = {}) {
  if (!editor || typeof editor.configuration !== 'function' || typeof editor.load !== 'function' || PATCHED.has(editor)) {
    return () => {};
  }
  PATCHED.add(editor);

  const origLoad = editor.load;
  const origConfiguration = editor.configuration;
  const origMutators = new Map();

  let state = null;
  let inMutation = 0;

  const invalidate = () => {
    state = null;
  };

  const ensureState = (self) => {
    if (inMutation > 0) return null;
    const stamp = stampForEditor(self, statSync);
    if (stamp === null) return null;
    if (state && state.stamp === stamp) return state;
    const loaded = origLoad.call(self);
    const inserted = new Set(loaded.profile.patches.flatMap((patch) => patch.insert ?? []).map((row) => row.id));
    state = {
      stamp,
      loaded,
      inserted,
      composed: null,
      inheritedByLayer: new WeakMap(),
      perEntry: new Map(),
    };
    return state;
  };

  const getComposed = (entryState) => {
    if (entryState.composed) return entryState.composed;
    const map = new Map();
    const { profile } = entryState.loaded;
    for (const row of flatten(compose([...profile.layers.map((layer) => layer.patches), profile.patches]))) {
      if (!map.has(row.id)) map.set(row.id, row);
    }
    entryState.composed = map;
    return map;
  };

  // Compone la capa sin overrides de `config` de objetos planos una sola vez: el `config` de una fila
  // no altera el de otra, así que 20 filas sobrescritas comparten un único `composeEntries()`.
  const getInheritedMap = (entryState, target) => {
    let map = entryState.inheritedByLayer.get(target.layer);
    if (map) return map;
    const strippedLayer = target.layer.map((patch) => {
      if (patch?.insert !== void 0 || !Object.hasOwn(patch ?? {}, 'config')) return patch;
      if (patch.group || Array.isArray(patch.config)) return patch;
      const rest = { ...patch };
      Reflect.deleteProperty(rest, 'config');
      return rest;
    });
    map = new Map();
    for (const row of flatten(compose([...target.below, strippedLayer]))) {
      if (!map.has(row.id)) map.set(row.id, row.config ?? {});
    }
    entryState.inheritedByLayer.set(target.layer, map);
    return map;
  };

  const computeEntry = (self, entry, entryState) => {
    const id = entry.options?.id;
    const entryName = entry.options?.name ?? '';
    const cacheKey = `${id}\0${entryName}`;
    let cached = entryState.perEntry.get(cacheKey);
    if (cached) return cached;
    const target = self.target(entry, entryState.loaded);
    const override = target.layer.findLast((row) => overridesConfig(row, entry));
    let inherited;
    if (override !== void 0) {
      if (override.group || Array.isArray(override.config)) {
        const layer = target.layer.map((patch) => {
          if (!overridesConfig(patch, entry)) return patch;
          const rest = { ...patch };
          Reflect.deleteProperty(rest, 'config');
          return rest;
        });
        const row = flatten(compose([...target.below, layer])).find((candidate) => candidate.id === id);
        inherited = row?.config ?? {};
      } else {
        inherited = getInheritedMap(entryState, target).get(id) ?? {};
      }
    } else {
      inherited = getComposed(entryState).get(id)?.config ?? {};
    }
    cached = {
      inherited,
      override: override?.config ?? {},
      inserted: entryState.inserted.has(id),
    };
    entryState.perEntry.set(cacheKey, cached);
    return cached;
  };

  editor.load = function cachedLoad() {
    if (inMutation > 0) return origLoad.call(this);
    const entryState = ensureState(this);
    return entryState ? entryState.loaded : origLoad.call(this);
  };

  editor.configuration = function cachedConfiguration() {
    if (inMutation > 0) return origConfiguration.call(this);
    const entryState = ensureState(this);
    if (!entryState) return origConfiguration.call(this);
    const entries = this.entries();
    return entries.map((entry) => {
      const data = computeEntry(this, entry, entryState);
      return {
        entry,
        inherited: data.inherited,
        override: data.override,
        inserted: data.inserted,
      };
    });
  };

  for (const method of MUTATORS) {
    if (typeof editor[method] !== 'function') continue;
    const orig = editor[method];
    origMutators.set(method, orig);
    editor[method] = async function uncachedMutator(...args) {
      invalidate();
      inMutation += 1;
      try {
        return await orig.apply(this, args);
      } finally {
        inMutation -= 1;
        invalidate();
      }
    };
  }

  return () => {
    invalidate();
    editor.load = origLoad;
    editor.configuration = origConfiguration;
    for (const [method, orig] of origMutators) editor[method] = orig;
    PATCHED.delete(editor);
  };
}

export function apply(ctx) {
  const dispose = installConfigEditorCache(ctx.configEditor, { ctx });
  ctx.effect(() => dispose, 'extra-tools-config-editor-cache');
}
