// Check effective files, not only pnpm's patch_hash metadata. Never modifies dependencies.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { profileRoot, yaml } from './dsh-runtime.mjs';

const config = yaml.load(readFileSync(path.join(profileRoot, 'pnpm-workspace.yaml'), 'utf8'));
// web-next (host 0.2.1): solo queda el parche de better-sidebar. El de pi-ai 0.85.1 se retiró al subir
// pi-ai a 1.x y el de BrowserSkill 0.3.1 al pasar a 0.4.1 (registra su propia skill; `dsh-browser` la
// intercepta sin parchear). Ver PREPARACION-web-next.md.
const required = [
  'dsh-better-sidebar@0.28.2',
  '@earendil-works/pi-ai@1.5.0',
  '@deepseek-ai/dsh-subagent-claude-code@0.2.1-rc.5',
  '@deepseek-ai/dsh-client-connection@0.2.1-rc.5',
  '@deepseek-ai/dsh-client-ui-goal@0.2.1-rc.5',
  '@deepseek-ai/dsh-client-ui-settings-models@0.2.1-rc.5',
];
const missing = required.filter((name) => !Object.hasOwn(config.patchedDependencies ?? {}, name));
const results = [];
for (const [specifier, patchFile] of Object.entries(config.patchedDependencies ?? {})) {
  const packageName = specifier.slice(0, specifier.lastIndexOf('@'));
  const directory = `node_modules/${packageName}`;
  const patch = readFileSync(path.resolve(profileRoot, patchFile), 'utf8');
  const check = spawnSync('git', ['apply', '--check', '--reverse', `--directory=${directory}`, '--', patchFile], {
    cwd: profileRoot, encoding: 'utf8', windowsHide: true,
  });
  const files = [...new Set([...patch.matchAll(/^\+\+\+ b\/(.+)$/gmu)].map((match) => match[1].trim()))];
  const hashes = {};
  for (const file of files) {
    try { hashes[file] = createHash('sha256').update(readFileSync(path.join(profileRoot, directory, file))).digest('hex'); }
    catch { hashes[file] = null; }
  }
  results.push({ package: specifier, applied: !check.error && check.status === 0, error: check.error ? String(check.error.code ?? check.error.message) : null, files: hashes });
}
const ok = missing.length === 0 && results.every((result) => result.applied);
if (process.argv.includes('--json')) console.log(JSON.stringify({ ok, ...(missing.length ? { missing } : {}), packages: results }, null, 2));
else {
  for (const name of missing) console.log(`FAIL falta el parche requerido en la configuración: ${name}`);
  // Un fallo al lanzar `git` (por ejemplo un sandbox que no deja procesos con tubería) se distingue
  // de «el parche no está aplicado», para no mandar a reparar una instalación sana.
  for (const result of results) {
    const reason = result.error ? ` (no se pudo ejecutar git: ${result.error})` : '';
    console.log(`${result.applied ? 'PASS' : 'FAIL'} parche instalado: ${result.package}${reason}`);
  }
}
if (!ok) process.exitCode = 1;
