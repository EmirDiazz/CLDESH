// Ajustes → Aspecto: acento, carga e ícono que eligió la persona.
//
// Vive en <DSH_HOME>/aspecto/ y no en los ajustes del host porque también lo leen el lanzador y la bandeja
// (PowerShell), y porque la página tiene que salir ya con su color: se inyecta en <head>.
//   aspecto.json   la elección
//   icono.ico      el ícono en uso (bandeja y accesos directos)
//   propio.ico/png la imagen que subió la persona, para volver a ella sin subirla otra vez
//
// El navegador dibuja el ícono en cada tamaño y manda los píxeles; acá solo se comprueban las medidas y se
// arma el .ico, así que nunca se decodifica una imagen ajena en el servidor.
import { spawn as nodeSpawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import { CUSTOM_ICON, DEFAULT_ACCENT, ICONS, ICON_SIZES, normalizeLook } from './look.js';

export const LOOK_PATH = '/api/dsh-cldesh-ui/aspecto';
export const LOOK_MAX_BYTES = 2 * 1024 * 1024;
const DIR = 'aspecto';
const PROFILE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const DESKTOP_SCRIPT = path.join(PROFILE_ROOT, 'scripts', 'desktop-icon.ps1');

class LookError extends Error {}

/** Mapa de bits de 32 bits de un .ico. Hasta 128 px van así: el Explorador y la bandeja leen mal un PNG chico. */
function icoBitmap(rgba, size) {
  const maskStride = Math.floor((size + 31) / 32) * 4;
  const image = Buffer.alloc(40 + size * size * 4 + maskStride * size);
  image.writeUInt32LE(40, 0);
  image.writeInt32LE(size, 4);
  image.writeInt32LE(size * 2, 8);
  image.writeUInt16LE(1, 12);
  image.writeUInt16LE(32, 14);
  image.writeUInt32LE(size * size * 4, 20);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const from = (y * size + x) * 4;
      const to = 40 + ((size - 1 - y) * size + x) * 4;
      image[to] = rgba[from + 2];
      image[to + 1] = rgba[from + 1];
      image[to + 2] = rgba[from];
      image[to + 3] = rgba[from + 3];
    }
  }
  return image;
}

export function encodePng(rgba, size) {
  const rows = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y += 1) rgba.copy(rows, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

/** .ico con todas las medidas. `images`: Map de tamaño a píxeles RGBA. */
export function encodeIco(images) {
  const entries = [...images].map(([size, rgba]) => ({ size, data: size > 128 ? encodePng(rgba, size) : icoBitmap(rgba, size) }));
  const head = Buffer.alloc(6 + 16 * entries.length);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(entries.length, 4);
  let offset = head.length;
  entries.forEach(({ size, data }, index) => {
    const at = 6 + 16 * index;
    head[at] = head[at + 1] = size >= 256 ? 0 : size;
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...entries.map((entry) => entry.data)]);
}

/** Los píxeles que mandó el navegador, uno por tamaño y con la medida exacta. */
export function readImages(raw) {
  const images = new Map();
  for (const size of ICON_SIZES) {
    const text = raw?.[size];
    if (typeof text !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/u.test(text)) throw new LookError(`Falta el dibujo de ${size} px.`);
    const rgba = Buffer.from(text, 'base64');
    if (rgba.length !== size * size * 4) throw new LookError(`El dibujo de ${size} px no tiene la medida esperada.`);
    images.set(size, rgba);
  }
  const largest = images.get(ICON_SIZES.at(-1));
  let visible = false;
  for (let i = 3; i < largest.length && !visible; i += 4) visible = largest[i] > 8;
  if (!visible) throw new LookError('La imagen está vacía o es transparente.');
  return images;
}

/** Escritura en dos pasos: el lanzador y la bandeja nunca leen un archivo a medias. */
async function writeWhole(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    await fsp.writeFile(temp, data);
    await fsp.rename(temp, file);
  } catch (error) {
    await fsp.rm(temp, { force: true }).catch(() => {});
    throw error;
  }
}

/**
 * Los accesos directos que se pueden tocar. Solo los de la instancia que abre el lanzador: una copia de prueba
 * corre con el mismo perfil y otro DSH_HOME, y no puede cambiar el escritorio de la persona.
 * `CLDESH_ASPECTO_ESCRITORIO` lo manda a otra carpeta en las pruebas.
 */
export function desktopTarget({ home, env = process.env, platform = process.platform } = {}) {
  if (platform !== 'win32') return undefined;
  const fake = env.CLDESH_ASPECTO_ESCRITORIO?.trim();
  if (fake) return { desktop: path.resolve(fake), icons: path.join(path.resolve(fake), 'iconos') };
  const local = env.LOCALAPPDATA?.trim();
  if (!home || !local) return undefined;
  const real = path.join(local, 'dsh-web-next', 'dsh-home');
  return path.resolve(home).toLowerCase() === path.resolve(real).toLowerCase() ? {} : undefined;
}

/** Corre scripts/desktop-icon.ps1: cuenta los accesos directos de CLDESH o les pone ese ícono. */
export function createDesktopIcon({ target, script = DESKTOP_SCRIPT, spawn = nodeSpawn, timeoutMs = 20_000 } = {}) {
  if (!target) return async () => ({ managed: false });
  return ({ icon, name } = {}) => new Promise((resolve) => {
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script];
    if (target.desktop) args.push('-DesktopPath', target.desktop, '-IconDir', target.icons);
    if (icon) args.push('-IconPath', icon, '-Name', name);
    let out = '';
    let timer;
    const failed = (error) => { clearTimeout(timer); resolve({ managed: true, error }); };
    const child = spawn('powershell.exe', args, { stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true, shell: false });
    timer = setTimeout(() => { child.kill(); failed('Windows tardó demasiado en responder.'); }, timeoutMs);
    child.stdout.on('data', (data) => { out += data; });
    child.once('error', () => failed('No se pudo abrir PowerShell.'));
    child.once('close', () => {
      clearTimeout(timer);
      try {
        const value = JSON.parse(out.trim().split(/\r?\n/u).at(-1));
        resolve({ managed: true, count: Number(value.count) || 0, ...(value.error ? { error: String(value.error) } : {}) });
      } catch { failed('Windows no confirmó el cambio.'); }
    });
  });
}

export function createLookStore({ home, desktop = createDesktopIcon({ target: desktopTarget({ home }) }) } = {}) {
  const file = (name) => path.join(home, DIR, name);
  let queue = Promise.resolve();
  const inOrder = (task) => {
    const next = queue.then(task);
    queue = next.catch(() => {});
    return next;
  };
  const read = () => {
    let raw;
    try { raw = JSON.parse(readFileSync(file('aspecto.json'), 'utf8')); } catch { /* sin elección, o ilegible: la de fábrica */ }
    const look = normalizeLook(raw);
    if (look.icon === CUSTOM_ICON && !existsSync(file('propio.ico'))) look.icon = normalizeLook({}).icon;
    return look;
  };
  const save = (look) => writeWhole(file('aspecto.json'), `${JSON.stringify({ version: 1, ...look }, null, 2)}\n`);
  /** La imagen propia como `data:`, para dibujarla en Ajustes y en la pestaña. */
  const custom = () => {
    try { return `data:image/png;base64,${readFileSync(file('propio.png')).toString('base64')}`; } catch { return null; }
  };
  const state = (extra) => ({ look: read(), custom: custom(), ...extra });

  const useIcon = async (look, ico) => {
    const name = look.icon === CUSTOM_ICON
      ? `cldesh-propio-${createHash('sha256').update(ico).digest('hex').slice(0, 8)}`
      : `cldesh-${look.icon}${ICONS[look.icon].tinted ? `-${look.iconAccent}` : ''}`;
    await writeWhole(file('icono.ico'), ico);
    await save(look);
    return state({ desktop: await desktop({ icon: file('icono.ico'), name }) });
  };

  return {
    read,
    custom,
    state,
    desktop: () => desktop(),
    /** Acento y carga: solo cambian los que vienen. */
    setLook: (change) => inOrder(async () => {
      const asked = Object.entries(change).filter(([, value]) => value !== undefined);
      const look = normalizeLook({ ...read(), ...Object.fromEntries(asked) });
      if (asked.some(([key, value]) => look[key] !== value)) throw new LookError('Esa opción no existe.');
      await save(look);
      return state();
    }),
    setIcon: ({ icon, accent, images }) => inOrder(async () => {
      const look = normalizeLook({ ...read(), icon, iconAccent: accent ?? DEFAULT_ACCENT });
      if (look.icon !== icon) throw new LookError('Ese ícono no existe.');
      if (icon !== CUSTOM_ICON) return useIcon(look, encodeIco(readImages(images)));
      if (images === undefined) {
        const ico = await fsp.readFile(file('propio.ico')).catch(() => { throw new LookError('Todavía no hay una imagen propia.'); });
        return useIcon(look, ico);
      }
      const drawn = readImages(images);
      const ico = encodeIco(drawn);
      await writeWhole(file('propio.png'), encodePng(drawn.get(128), 128));
      await writeWhole(file('propio.ico'), ico);
      return useIcon(look, ico);
    }),
    removeCustom: () => inOrder(async () => {
      if (read().icon === CUSTOM_ICON) throw new LookError('Elige otro ícono antes de quitar tu imagen.');
      await Promise.all(['propio.ico', 'propio.png'].map((name) => fsp.rm(file(name), { force: true })));
      return state();
    }),
  };
}

export function createLookFetch(store, { onError = () => {} } = {}) {
  const reply = (body, status = 200) => Response.json(body, { status, headers: { 'cache-control': 'no-store' } });
  return async (request) => {
    try {
      if (request.method === 'GET') {
        const desktop = new URL(request.url, 'http://x').searchParams.has('escritorio');
        return reply(store.state(desktop ? { desktop: await store.desktop() } : {}));
      }
      if (request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase() !== 'application/json') return reply({ error: 'Se esperaba JSON.' }, 415);
      if (Number(request.headers.get('content-length')) > LOOK_MAX_BYTES) return reply({ error: 'La imagen es demasiado grande.' }, 413);
      const text = await request.text();
      if (Buffer.byteLength(text, 'utf8') > LOOK_MAX_BYTES) return reply({ error: 'La imagen es demasiado grande.' }, 413);
      let body;
      try { body = JSON.parse(text); } catch { return reply({ error: 'El pedido no es JSON válido.' }, 400); }
      if (body?.action === 'look') return reply(await store.setLook({ accent: body.accent, loader: body.loader }));
      if (body?.action === 'icon') return reply(await store.setIcon(body));
      if (body?.action === 'remove-custom') return reply(await store.removeCustom());
      return reply({ error: 'Pedido desconocido.' }, 400);
    } catch (error) {
      if (error instanceof LookError) return reply({ error: error.message }, 422);
      onError(error);
      return reply({ error: 'No se pudo guardar en la carpeta de datos de CLDESH.' }, 500);
    }
  };
}

/** Marca <html> antes del primer cuadro y le deja la elección al cliente. */
export function lookScript({ look, custom }) {
  const value = JSON.stringify({ look, custom }).replaceAll('<', '\\u003c');
  return `(function(d,s){window.__cldeshAspecto=s;d.setAttribute("data-cldesh-acento",s.look.accent);d.setAttribute("data-cldesh-carga",s.look.loader)})(document.documentElement,${value});`;
}

export function registerLook(ctx, { home = process.env.DSH_HOME?.trim(), store = home ? createLookStore({ home }) : undefined } = {}) {
  if (!store || typeof ctx.inject !== 'function') return undefined;
  ctx.inject(['connection'], (scope) => {
    if (typeof scope.connection?.fetch?.register !== 'function') return;
    const onError = (error) => ctx.logger?.warn?.('claude-ui: aspecto: %s', error?.message ?? error);
    scope.effect(() => scope.connection.fetch.register({ path: LOOK_PATH, methods: ['GET', 'POST'], requestBody: 'buffered', fetch: createLookFetch(store, { onError }) }));
  });
  return store;
}
