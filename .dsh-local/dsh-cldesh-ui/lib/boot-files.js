// Lista de los archivos que CLDESH abre al arrancar, para que el lanzador los precargue la próxima vez.
//
// En frío, Windows tarda ~10 ms por archivo (antivirus): ~26 s en serie para ~2.600, ~1,7 ms cada uno de a 16.
// scripts/boot-preload.mjs hace la lectura; acá solo se anota qué leer.
import inspector from 'node:inspector';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const BOOT_FILES_NAME = 'arranque-archivos.txt';
export const BOOT_FILES_HEADER = '# archivos del arranque v1';
const PROFILE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DELAY_MS = 45_000;
const MAX_AGE_MS = 7 * 24 * 3600_000;
/** Lo que DSH lee de cada paquete además de su código. */
const PACKAGE_EXTRAS = ['package.json', 'cordis.patch.yml', 'lib/client.js'];
/** Si alguno cambió después de escribir la lista, los paquetes pueden ser otros. */
const COMPOSITION = ['package.json', 'pnpm-lock.yaml', 'cordis.patch.yml'];

/** Todo lo que V8 ya compiló en este hilo. Node no lo expone de otra forma para los módulos ESM. */
export async function loadedScripts({ Session = inspector.Session } = {}) {
  const urls = [];
  const session = new Session();
  session.connect();
  try {
    session.on('Debugger.scriptParsed', (message) => urls.push(message.params.url));
    await new Promise((resolve, reject) => session.post('Debugger.enable', (error) => (error ? reject(error) : resolve())));
    await new Promise((resolve) => session.post('Debugger.disable', () => resolve()));
  } finally {
    session.disconnect();
  }
  return urls.filter((url) => url.startsWith('file:'));
}

const slashes = (value) => value.replaceAll('\\', '/');
const packageOf = (relative) => /^(?:.*\/)?node_modules\/(?:@[^/]+\/)?[^/]+|^\.dsh-local\/[^/]+/u.exec(relative)?.[0];

/** Rutas relativas al perfil: primero los manifiestos (DSH los lee antes que nada), después el código. */
export async function bootFileList(urls, { profileRoot = PROFILE_ROOT } = {}) {
  const scripts = new Set();
  const packages = new Set();
  for (const url of urls) {
    let relative;
    try { relative = slashes(path.relative(profileRoot, fileURLToPath(url))); } catch { continue; }
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) continue;
    scripts.add(relative);
    const owner = packageOf(relative);
    if (owner) packages.add(owner);
  }
  // Los plugins que solo tienen cliente no cargan código acá, pero DSH lee su manifiesto y su paquete web.
  for (const scope of ['node_modules', 'node_modules/@deepseek-ai']) {
    for (const entry of await fsp.readdir(path.join(profileRoot, scope)).catch(() => [])) {
      if (!entry.startsWith('.') && !entry.startsWith('@')) packages.add(`${scope}/${entry}`);
    }
  }
  const present = async (relative) => (await fsp.stat(path.join(profileRoot, relative)).catch(() => undefined))?.isFile() === true;
  const extras = [];
  for (const kind of PACKAGE_EXTRAS) {
    const candidates = [...packages].map((owner) => `${owner}/${kind}`).filter((relative) => !scripts.has(relative));
    const found = await Promise.all(candidates.map(present));
    extras.push(candidates.filter((_, index) => found[index]));
  }
  const [manifests, patches, clients] = extras;
  return [...COMPOSITION, ...manifests, ...patches, ...scripts, ...clients].filter((relative) => !/[\r\n]/u.test(relative));
}

/** ¿Hay que rehacer la lista? Sin lista, vieja, o con un perfil que cambió después. */
export async function bootFilesStale(file, { profileRoot = PROFILE_ROOT, now = Date.now } = {}) {
  const written = (await fsp.stat(file).catch(() => undefined))?.mtimeMs;
  if (written === undefined || now() - written > MAX_AGE_MS) return true;
  const changed = await Promise.all(COMPOSITION.map(async (name) => (await fsp.stat(path.join(profileRoot, name)).catch(() => undefined))?.mtimeMs ?? 0));
  return changed.some((mtime) => mtime > written);
}

export async function writeBootFiles(home, options = {}) {
  const file = path.join(home, BOOT_FILES_NAME);
  if (!await bootFilesStale(file, options)) return false;
  const list = await bootFileList(await (options.scripts ?? loadedScripts)(), options);
  const temp = `${file}.${process.pid}.tmp`;
  await fsp.writeFile(temp, [BOOT_FILES_HEADER, ...list, ''].join('\n'), 'utf8');
  await fsp.rename(temp, file);
  return true;
}

/** Anota la lista un rato después de quedar listo, para no competir con la primera pantalla. */
export function registerBootFiles(ctx, { home = process.env.DSH_HOME?.trim(), delayMs = DELAY_MS, write = writeBootFiles } = {}) {
  if (!home || typeof ctx.effect !== 'function') return;
  ctx.effect(() => {
    let timer;
    const arm = () => {
      timer ??= setTimeout(() => {
        // Es solo una ayuda para el próximo arranque: un fallo no puede molestar en este.
        Promise.resolve().then(() => write(home)).catch((error) => ctx.logger?.debug?.('claude-ui: sin lista del arranque: %s', error?.message ?? error));
      }, delayMs);
      timer.unref?.();
    };
    const ready = typeof ctx.get === 'function' ? ctx.get('appReady') : undefined;
    const cancel = typeof ready?.onReady === 'function' ? ready.onReady(arm) : undefined;
    if (!cancel && !ready) arm();
    return () => { if (typeof cancel === 'function') cancel(); clearTimeout(timer); };
  }, 'claude-ui.boot-files()');
}
