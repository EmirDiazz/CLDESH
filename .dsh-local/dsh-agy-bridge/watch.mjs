#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_BASE } from './lib/dsh-client.mjs';
import { inspectProjectWatcher, requestWatcherStop, startProjectWatcher } from './lib/watcher-service.mjs';

function args(argv) {
  const out = { action: 'watch' };
  const values = [...argv];
  if (['watch', 'status', 'stop'].includes(values[0])) out.action = values.shift();
  for (let i = 0; i < values.length; i++) {
    const flag = values[i];
    if (flag === '--cwd') out.cwd = values[++i];
    else if (flag === '--base') out.base = values[++i];
    else if (flag === '--state-dir') out.stateDir = values[++i];
    else throw new Error('Argumento inválido.');
  }
  if (!out.cwd || !path.isAbsolute(out.cwd)) throw new Error('Indica --cwd con una ruta absoluta.');
  // Sin la variable, el origen vivo: un 3080 fijo hacía que el vigía mirara otro DSH.
  out.base ??= process.env.DSH_WEB_URL || resolveDshBase();
  out.stateDir ??= path.resolve(path.dirname(fileURLToPath(import.meta.url)), '.state');
  return out;
}

export async function main(argv = process.argv.slice(2)) {
  const options = args(argv);
  if (options.action === 'status') {
    const state = inspectProjectWatcher(options);
    process.stdout.write(`${JSON.stringify(state)}\n`);
    return;
  }
  if (options.action === 'stop') {
    let owner;
    try {
      const state = inspectProjectWatcher(options);
      const keyPath = path.join(options.stateDir, `watcher-${(await import('node:crypto')).createHash('sha256').update(`${new URL(options.base).origin}\n${path.resolve(options.cwd).replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase()}`).digest('hex')}.lock`, 'owner.json');
      owner = JSON.parse(readFileSync(keyPath, 'utf8'));
      if (state.status !== 'running' && state.status !== 'unverified') throw new Error('not-running');
    } catch { throw new Error('No hay un vigía que se pueda detener.'); }
    if (!requestWatcherStop({ ...options, nonce: owner.nonce })) throw new Error('No se pudo verificar la propiedad del vigía.');
    process.stdout.write('{"status":"stop-requested"}\n');
    return;
  }
  const watcher = startProjectWatcher(options);
  const stop = () => { void watcher.close(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  await watcher.finished;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => { process.stderr.write(`El vigía falló: ${error instanceof Error ? error.message : String(error)}\n`); process.exitCode = 1; });
}
