// Lee por adelantado, en paralelo, los archivos que DSH va a abrir de a uno (ver dsh-cldesh-ui/lib/boot-files.js).
// Lo lanza launch-dsh.ps1 junto con DSH. Solo lee y descarta: si algo falla, el arranque sigue igual.
//   node scripts/boot-preload.mjs <lista> [resultado.json]
import { readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

const PROFILE_ROOT = path.resolve(import.meta.dirname, '..');
const CONCURRENCY = 16;
const MAX_FILES = 8000;
const MAX_BYTES = 256 * 1024 * 1024;

/** Solo rutas relativas que quedan dentro del perfil: nada de unidades, recursos de red ni `..`. */
export function safeEntries(text, root = PROFILE_ROOT) {
  const entries = new Set();
  for (const line of text.split(/\r?\n/u)) {
    if (line === '' || line.startsWith('#') || /^[\\/]|^[A-Za-z]:|\0/u.test(line)) continue;
    const target = path.resolve(root, line);
    if (target.startsWith(root + path.sep)) entries.add(target);
    if (entries.size >= MAX_FILES) break;
  }
  return [...entries];
}

export async function preload(files, { read = readFile, concurrency = CONCURRENCY, maxBytes = MAX_BYTES } = {}) {
  const started = performance.now();
  let next = 0;
  let done = 0;
  let bytes = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < files.length && bytes < maxBytes) {
      const file = files[next++];
      const content = await read(file).catch(() => undefined);
      if (content === undefined) continue;
      done += 1;
      bytes += content.length;
    }
  }));
  return { archivos: done, mb: Math.round(bytes / 104857.6) / 10, segundos: Math.round((performance.now() - started) / 100) / 10 };
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  const [list, result] = process.argv.slice(2);
  const summary = await preload(safeEntries(readFileSync(list, 'utf8')));
  if (result) writeFileSync(result, JSON.stringify(summary));
  console.log(JSON.stringify(summary));
}
