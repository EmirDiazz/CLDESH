import { createRequire } from 'node:module';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const profileRoot = path.resolve(import.meta.dirname, '..');
export const dshHome = process.env.DSH_HOME?.trim() || path.join(homedir(), '.dsh');
// El host propio del perfil manda sobre el global: en web-next el perfil trae 0.2.x y el global es 0.1.x.
const profileHost = path.join(profileRoot, 'node_modules', '@deepseek-ai', 'dsh');
export const runtimeRoot = process.env.DSH_RUNTIME_ROOT?.trim()
  || (existsSync(path.join(profileHost, 'package.json')) ? profileHost : undefined)
  || path.join(process.env.APPDATA || path.join(homedir(), 'AppData', 'Roaming'), 'npm', 'node_modules', '@deepseek-ai', 'dsh');
export const runtimeRequire = createRequire(path.join(runtimeRoot, 'package.json'));
export const yaml = runtimeRequire('js-yaml');
// Con pnpm aislado los paquetes del host viven dentro de `dsh/node_modules`; con `nodeLinker: hoisted`
// quedan al lado de `dsh`. Se usa el primero que exista.
export const runtimePackage = (name) => {
  const nested = path.join(runtimeRoot, 'node_modules', '@deepseek-ai', name);
  if (existsSync(nested)) return nested;
  const hoisted = path.join(path.dirname(runtimeRoot), name);
  return existsSync(hoisted) ? hoisted : nested;
};
/** `package.json` del host: ancla para `createRequire` y `loadProfileDirectory`. */
export const hostAnchor = path.join(runtimeRoot, 'package.json');
/** Carpeta `@deepseek-ai` donde están los paquetes del host (aislada o hoisted). */
export const hostModules = path.dirname(runtimePackage('dsh-tools'));
export const importRuntime = (name) => import(pathToFileURL(path.join(runtimePackage(name), 'lib', 'index.js')).href);
export function readYaml(file) {
  return existsSync(file) ? yaml.load(readFileSync(file, 'utf8')) ?? {} : {};
}
export function settings() { return readYaml(path.join(dshHome, 'settings.yaml')); }
export function hasCredential(ref) {
  if (process.env[ref]?.trim()) return true;
  const store = readYaml(path.join(dshHome, '.credentials.yaml'));
  const value = store.refs?.[ref];
  // DSH's managed refs are plain strings. Do not stringify unknown records.
  return typeof value === 'string' && Boolean(value.trim());
}
export function safeError(error) {
  return { name: error?.name || 'Error', code: error?.code || error?.cause?.code || 'UNKNOWN' };
}
