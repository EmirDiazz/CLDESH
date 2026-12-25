// Audita la composición final del perfil en sus dos planos:
//
//   PLANO HOST: filas que monta el loader desde las capas del perfil
//                 (cordis.patch.yml incluido) sobre dsh-base + dsh-web-app.
//   PLANO AGENTE: filas del preset `multi-agent`, que es lo que un chat usa
//                 de verdad: sus herramientas, su persona y sus comandos.
//
//   node scripts/audit-composition.mjs              tabla ON/off del host + resumen
//   node scripts/audit-composition.mjs --unmounted  + paquetes del host sin cablear
//   node scripts/audit-composition.mjs --preset     + filas del plano agente
//   node scripts/audit-composition.mjs --json       JSON completo (artefacto de auditoría)
//
// Solo lee capas del perfil y los package.json del runtime. No usa credenciales.
// Para aislarlo del home real: corré con DSH_HOME temporal.

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { profileRoot, runtimeRoot, hostModules, dshHome, importRuntime, yaml } from './dsh-runtime.mjs';

const { loadProfileDirectory, composeEntries } = await importRuntime('dsh-app-boot');
const anchor = path.join(runtimeRoot, 'package.json');
const profile = loadProfileDirectory('audit-composition', profileRoot, anchor);
const entries = composeEntries([...profile.layers.map((layer) => layer.patches), profile.patches]);

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
// Un token que empieza con `--` nunca es un valor (`--preset --unmounted` no toma la bandera
// siguiente como ruta del preset). También se acepta `--nombre=valor`.
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  if (index !== -1) {
    const next = args[index + 1];
    return next === undefined || next.startsWith('--') ? fallback : next;
  }
  const inline = args.find((arg) => arg.startsWith(`--${name}=`));
  return inline === undefined ? fallback : inline.slice(name.length + 3);
};

/** 'file:///.../node_modules/@scope/pkg/lib/index.js' -> '@scope/pkg'; '@scope/pkg/sub' -> '@scope/pkg'; 'pkg/x' -> 'pkg' */
function packageOf(name) {
  const raw = String(name ?? '');
  if (raw.startsWith('file:')) {
    const normalised = raw.replace(/\\/g, '/');
    const marker = normalised.lastIndexOf('node_modules/');
    if (marker !== -1) {
      const rest = normalised.slice(marker + 'node_modules/'.length).split('/');
      return rest[0]?.startsWith('@') ? `${rest[0]}/${rest[1] ?? ''}` : rest[0] ?? raw;
    }
    return raw;
  }
  const segments = raw.split('/');
  return raw.startsWith('@') ? segments.slice(0, 2).join('/') : segments[0];
}

const rows = entries.map((entry) => {
  const name = String(entry.name ?? '');
  return {
    id: String(entry.id ?? ''),
    name,
    package: packageOf(name),
    enabled: entry.disabled !== true,
  };
});

const mountedPackages = new Set(rows.map((row) => row.package));

/** Bundles declarados en el perfil: se cargan como CAPAS, no como filas. */
function profileBundles() {
  const manifest = path.join(profileRoot, 'package.json');
  if (!existsSync(manifest)) return [];
  try {
    const meta = JSON.parse(readFileSync(manifest, 'utf8'));
    const bundles = meta?.dsh?.profile?.bundles;
    return Array.isArray(bundles) ? bundles.map(String) : [];
  } catch {
    return [];
  }
}

const layerPackages = new Set(profileBundles());

/** Catálogo oficial instalado junto al host: <runtime>/node_modules/@deepseek-ai/* */
function runtimePackages() {
  const dir = hostModules; // aislado o hoisted según el linker (runtimePackage)
  if (!existsSync(dir)) return [];
  const found = [];
  for (const dirent of readdirSync(dir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue;
    const manifest = path.join(dir, dirent.name, 'package.json');
    if (!existsSync(manifest)) continue;
    let meta = {};
    try {
      meta = JSON.parse(readFileSync(manifest, 'utf8'));
    } catch {
      continue;
    }
    const dsh = meta.dsh && typeof meta.dsh === 'object' ? meta.dsh : null;
    const name = `@deepseek-ai/${dirent.name}`;
    found.push({
      name,
      version: String(meta.version ?? ''),
      description: String(meta.description ?? ''),
      mountsAsRow: mountedPackages.has(name),
      loadsAsLayer: layerPackages.has(name),
      dshKeys: dsh ? Object.keys(dsh).sort() : [],
      hasBundle: Boolean(dsh?.bundle),
    });
  }
  return found.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * Filas del plano agente. El preset es una composición Cordis: lista de filas
 * donde los grupos (`name: cordis:group`) llevan sus hijos en `config`.
 */
function presetRowsFromDocument(document, { file, source }) {
  const flat = [];
  const walk = (list, group) => {
    for (const entry of Array.isArray(list) ? list : []) {
      if (!entry || !entry.id) continue;
      flat.push({
        id: String(entry.id),
        name: String(entry.name ?? ''),
        group: group ?? null,
        enabled: entry.disabled !== true,
      });
      // Los grupos declaran a sus hijos en `config`; el resto de los configs son objetos.
      if (Array.isArray(entry.config)) walk(entry.config, entry.id);
    }
  };
  walk(document, null);
  return { file, source, rows: flat };
}

/** Preset fuente o explícito (`--preset=<archivo>`): es YAML con posibles gates `!!js`. */
function presetRows(file) {
  if (!existsSync(file)) return null;
  const jsType = new yaml.Type('tag:yaml.org,2002:js', {
    kind: 'scalar',
    construct: (data) => new Function(`return (${data});`)(),
  });
  const schema = yaml.DEFAULT_SCHEMA.extend([jsType]);
  const text = readFileSync(file, 'utf8');
  let document;
  try {
    document = yaml.load(text, { schema });
  } catch {
    document = yaml.load(text);
  }
  return presetRowsFromDocument(document, { file, source: 'archivo' });
}

/** En 0.3 el host monta la fila `preset-multi-agent` ya convertida, no el `agent.cordis.yml` fuente. */
function effectivePresetRows() {
  const row = entries.find((entry) => entry.id === 'preset-multi-agent');
  const plugins = row?.config?.plugins;
  if (!Array.isArray(plugins)) return null;
  return presetRowsFromDocument(plugins, {
    file: path.join(profileRoot, 'cordis.patch.yml'),
    source: 'preset-multi-agent.config.plugins',
  });
}

const catalogue = runtimePackages();
const layers = catalogue.filter((pkg) => pkg.loadsAsLayer);
const presetFile = option('preset', undefined);
const preset = presetFile === undefined ? effectivePresetRows() : presetRows(presetFile);

/** Paquetes que el preset monta en el plano agente, aunque no tengan fila en el host. */
const presetPackages = new Set(preset ? preset.rows.map((row) => packageOf(row.name)) : []);

// "Sin cablear" = sin fila en el host y sin ser capa del perfil. `mountsInPreset`
// separa lo que igual llega al agente de lo que no está en ningún plano.
const unmounted = catalogue
  .filter((pkg) => !pkg.mountsAsRow && !pkg.loadsAsLayer)
  .map((pkg) => ({ ...pkg, mountsInPreset: presetPackages.has(pkg.name) }));

const activeRows = rows.filter((row) => row.enabled);
const presetActive = preset ? preset.rows.filter((row) => row.enabled).length : 0;

const payload = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  profileRoot,
  dshHome,
  runtimeRoot,
  counts: {
    rows: rows.length,
    active: activeRows.length,
    disabled: rows.length - activeRows.length,
    runtimePackages: catalogue.length,
    // Un bundle puede ser capa y además montar filas (dsh-web-app hace las dos cosas),
    // así que montadas + capas + sin fila puede superar el total por uno.
    runtimeMounted: catalogue.filter((pkg) => pkg.mountsAsRow).length,
    runtimeLayers: layers.length,
    runtimeUnmounted: unmounted.length,
    runtimeUnwiredEverywhere: unmounted.filter((pkg) => !pkg.mountsInPreset).length,
    presetRows: preset ? preset.rows.length : 0,
    presetActive,
  },
  rows,
  layers,
  unmounted,
  preset,
};

if (flag('json')) {
  process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
} else {
  for (const row of rows) {
    process.stdout.write(`${row.enabled ? 'ON ' : 'off'}\t${row.id}\t${row.name}\n`);
  }
  process.stdout.write(`\nPLANO HOST: ${rows.length} filas, ${activeRows.length} activas\n`);

  if (flag('preset') || args.some((arg) => arg.startsWith('--preset='))) {
    if (!preset) {
      process.stdout.write(presetFile === undefined
        ? 'PLANO AGENTE: la composición no tiene la fila preset-multi-agent con config.plugins\n'
        : `PLANO AGENTE: no existe ${presetFile}\n`);
    } else {
      const label = preset.source === 'archivo'
        ? path.relative(profileRoot, preset.file)
        : `${path.relative(profileRoot, preset.file)} (${preset.source})`;
      process.stdout.write(`\n--- PLANO AGENTE: ${label} ---\n`);
      for (const row of preset.rows) {
        const suffix = row.group ? `\t[grupo ${row.group}]` : '';
        process.stdout.write(`${row.enabled ? 'ON ' : 'off'}\t${row.id}\t${row.name}${suffix}\n`);
      }
      process.stdout.write(`\nPLANO AGENTE: ${preset.rows.length} filas, ${presetActive} activas\n`);
    }
  }

  if (flag('unmounted')) {
    const everywhere = unmounted.filter((pkg) => !pkg.mountsInPreset);
    const onlyPreset = unmounted.filter((pkg) => pkg.mountsInPreset);
    process.stdout.write(
      `\n--- Catálogo del host: ${catalogue.length} paquetes; ${layers.length} capas; ${unmounted.length} sin fila en el host `
        + `(${everywhere.length} sin cablear en ningún plano, ${onlyPreset.length} montados solo por el preset) ---\n`,
    );
    for (const pkg of [...everywhere, ...onlyPreset]) {
      const tags = [
        pkg.mountsInPreset ? 'preset' : 'SIN-CABLEAR',
        pkg.hasBundle ? 'bundle' : '',
        pkg.dshKeys.length ? `dsh:${pkg.dshKeys.join('+')}` : 'sin-metadata-dsh',
      ]
        .filter(Boolean)
        .join(' ');
      process.stdout.write(`- ${pkg.name}@${pkg.version}\t${tags}\t${pkg.description}\n`);
    }
  }
}
