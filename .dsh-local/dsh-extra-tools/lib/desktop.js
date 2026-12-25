import { lstat, mkdtemp, readdir, realpath, rm, rmdir, unlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { consumeDesktopGuard, desktopRequiresApproval, rememberDesktopWindows } from '../../dsh-permission-rules/lib/desktop.js';
import { runDesktop } from './desktop-win32.js';

const CLIPBOARD_LIMIT = 8192;
const TYPE_LIMIT = 1024;
const CONTROL = ['focus', 'minimize', 'maximize', 'restore', 'close'];
const POINTER = ['click', 'double_click', 'right_click', 'middle_click', 'move', 'scroll', 'drag'];
const INPUT = [...POINTER, 'type', 'hotkey', 'wait'];
const MODIFIERS = new Map([['CTRL', 17], ['ALT', 18], ['SHIFT', 16], ['WIN', 91]]);
const KEYS = new Map(Object.entries({ ENTER: 13, ESC: 27, TAB: 9, SPACE: 32, BACKSPACE: 8,
  PAGEUP: 33, PAGEDOWN: 34, END: 35, HOME: 36, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, INSERT: 45, DELETE: 46 }));
const ERRORS = new Map(Object.entries({
  desktop_unavailable: 'No hay un escritorio interactivo en la sesión de Windows del servidor.',
  window_missing: 'No hay una ventana visible con ese PID, título exacto o windowId. Consulta desktop_windows.',
  window_ambiguous: 'Hay más de una ventana coincidente. Especifica PID y título exacto.',
  window_changed: 'La ventana cambió durante la operación. Vuelve a identificarla.',
  focus_changed: 'La ventana indicada no está enfocada o el punto queda fuera de su zona visible.',
  window_denied: 'Windows no aceptó la acción. Comprueba el foco y el nivel de privilegios de la aplicación.',
  modifiers_held: 'Hay una tecla modificadora pulsada. Suéltala antes de repetir la operación.',
  input_denied: 'Windows no confirmó el envío completo. Comprueba el estado de la ventana antes de repetirlo.',
  window_minimized: 'Restaura la ventana antes de capturarla.',
  capture_failed: 'La aplicación no permite esta captura de ventana.',
  monitor_missing: 'Ese monitor no está disponible. Consulta los índices con desktop_windows.',
  capture_size: 'La captura excede el tope de 12 megapíxeles o 16 MiB. Reduce el tamaño de la ventana.',
}));

function boundedInt(value, label, min, max) {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${label} debe ser un entero entre ${min} y ${max}.`);
  return value;
}

function boundedText(value, label, max, { empty = false, controls = false } = {}) {
  if (typeof value !== 'string' || (!empty && !value.trim()) || value.length > max
    || /\u0000|[\uD800-\uDFFF]/u.test(value) || (!controls && /[\u0001-\u001f\u007f]/u.test(value))) {
    throw new Error(`${label} debe ser texto válido de ${empty ? '0' : '1'} a ${max} caracteres, sin controles no permitidos.`);
  }
  return value;
}

function hotkeyCodes(keys) {
  if (!Array.isArray(keys) || keys.length < 1 || keys.length > 5) throw new Error('keys requiere de una a cinco teclas.');
  const names = [...keys].map(key => {
    if (typeof key !== 'string' || !/^[A-Z0-9]{1,9}$/i.test(key)) throw new Error('keys contiene una tecla no admitida.');
    return key.toUpperCase();
  });
  const modifiers = names.slice(0, -1);
  if (new Set(names).size !== names.length || modifiers.some(key => !MODIFIERS.has(key))) {
    throw new Error('Pon Ctrl, Alt, Shift o WIN antes de una sola tecla final, sin repetir teclas.');
  }
  const key = names.at(-1);
  const code = KEYS.get(key) ?? (/^[A-Z0-9]$/.test(key) ? key.charCodeAt(0)
    : /^F(?:[1-9]|1[0-2])$/.test(key) ? 111 + Number(key.slice(1)) : undefined);
  if (code === undefined) throw new Error('Tecla final no admitida. Usa una letra, un número, F1–F12 o una tecla de navegación.');
  return [...modifiers.map(name => MODIFIERS.get(name)), code];
}

export function validateDesktop(tool, args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Los argumentos deben ser un objeto.');
  const request = { tool };
  const fields = new Set();
  const take = (key, validate, required = false) => {
    fields.add(key);
    if (required || Object.hasOwn(args, key)) request[key] = validate(args[key]);
  };
  const boolean = key => take(key, value => {
    if (typeof value !== 'boolean') throw new Error(`${key} debe ser booleano.`);
    return value;
  });
  const title = () => take('title', value => boundedText(value, 'title', 512));
  const window = () => take('window', value => {
    if (typeof value !== 'string' || !/^0x[0-9a-f]{1,8}-0x[0-9a-f]{1,16}$/iu.test(value)) {
      throw new Error('window debe ser un windowId de desktop_windows con forma 0xPID-0xHWND.');
    }
    return value.toLowerCase();
  });
  const target = required => {
    title();
    take('pid', value => boundedInt(value, 'pid', 1, 2147483647));
    window();
    if (required && !request.pid && !request.title && !request.window) throw new Error('Indica un PID, título exacto o windowId para identificar la ventana.');
  };
  const action = choices => take('action', value => {
    if (!choices.includes(value)) throw new Error(`action debe ser: ${choices.join(', ')}.`);
    return value;
  }, true);
  switch (tool) {
    case 'desktop_windows':
      title();
      take('process', value => boundedText(value, 'process', 128));
      take('waitMs', value => boundedInt(value, 'waitMs', 0, 5000));
      break;
    case 'desktop_screenshot':
      target(false);
      take('monitor', value => value === 'all' ? value : boundedInt(value, 'monitor', 1, 16));
      if (request.monitor !== undefined && (request.pid || request.title || request.window)) throw new Error('monitor no se combina con pid, title ni window.');
      boolean('grid');
      break;
    case 'desktop_ui_tree':
      target(true);
      take('max_depth', value => boundedInt(value, 'max_depth', 1, 6));
      take('max_nodes', value => boundedInt(value, 'max_nodes', 1, 250));
      take('filter', value => boundedText(value, 'filter', 128, { empty: true }));
      request.max_depth ??= 4;
      request.max_nodes ??= 120;
      break;
    case 'desktop_clipboard':
      action(['read', 'write']);
      if (request.action === 'read') {
        take('max_chars', value => boundedInt(value, 'max_chars', 1, CLIPBOARD_LIMIT));
        request.max_chars ??= CLIPBOARD_LIMIT;
      } else take('text', value => boundedText(value, 'text', CLIPBOARD_LIMIT, { empty: true, controls: true }), true);
      break;
    case 'desktop_window_control':
      action(CONTROL);
      target(true);
      break;
    case 'desktop_input':
      target(true);
      if (Array.isArray(args.steps)) {
        if (Object.hasOwn(args, 'action')) throw new Error('Usa action o steps, no ambos.');
        take('steps', value => {
          if (value.length < 1 || value.length > 12) throw new Error('steps requiere de 1 a 12 acciones.');
          const destination = {};
          for (const key of ['title', 'pid', 'window']) if (request[key] !== undefined) destination[key] = request[key];
          return value.map(step => {
            if (!step || typeof step !== 'object' || Array.isArray(step)) throw new Error('Cada paso de steps debe ser un objeto.');
            if (['title', 'pid', 'window'].some(key => Object.hasOwn(step, key))) throw new Error('Los pasos no llevan title, pid ni window; el destino es el de la llamada.');
            const one = validateDesktop('desktop_input', { ...destination, ...step });
            const { tool: _tool, title: _title, pid: _pid, window: _window, ...rest } = one;
            return rest;
          });
        }, true);
        break;
      }
      action(INPUT);
      if (POINTER.includes(request.action)) {
        boolean('relative');
        const axes = request.action === 'drag' ? ['from_x', 'from_y', 'to_x', 'to_y'] : ['x', 'y'];
        for (const axis of axes) take(axis, value => boundedInt(value, axis, -65535, 65535), true);
        if (request.action === 'drag') {
          take('steps', value => boundedInt(value, 'steps', 2, 30));
          request.steps ??= 8;
        }
        if (request.action === 'scroll') {
          for (const axis of ['delta', 'dx']) take(axis, value => boundedInt(value, axis, -12, 12));
          if (!request.delta && !request.dx) throw new Error('Indica delta o dx distinto de cero.');
        }
      } else if (request.action === 'wait') {
        take('ms', value => boundedInt(value, 'ms', 1, 2000), true);
      } else if (request.action === 'type') take('text', value => {
        const normalized = boundedText(value, 'text', TYPE_LIMIT, { empty: true, controls: true }).replace(/\r\n/gu, '\n');
        if (!normalized || /[\u0000-\u0008\u000b-\u001f\u007f]/u.test(normalized)) throw new Error('text debe contener texto válido; los únicos controles admitidos son saltos de línea y tabulaciones.');
        return normalized;
      }, true);
      else {
        fields.add('keys');
        request.key_codes = hotkeyCodes(args.keys);
      }
      break;
    default:
      throw new Error('Herramienta de escritorio desconocida.');
  }
  if (Object.keys(args).some(key => !fields.has(key))) throw new Error('Hay parámetros no admitidos para esta acción.');
  return request;
}

export async function pruneCaptures(root, current, now = Date.now()) {
  const entries = await readdir(root, { withFileTypes: true });
  await Promise.all(entries.filter(entry => entry.isDirectory() && /^cldesh-capture-[a-z0-9]{6}$/iu.test(entry.name))
    .map(async entry => {
      const dir = join(root, entry.name);
      if (dir === current) return;
      try {
        const stat = await lstat(dir);
        if (!stat.isDirectory() || stat.isSymbolicLink() || now - stat.mtimeMs <= 30 * 60_000) return;
        const files = await readdir(dir);
        if (files.length === 1 && files[0] === 'desktop.png') {
          const png = join(dir, 'desktop.png');
          if (!(await lstat(png)).isFile()) return;
          await unlink(png);
        }
        if (files.length === 0 || (files.length === 1 && files[0] === 'desktop.png')) await rmdir(dir);
      } catch { /* Puede desaparecer o estar en uso en otra llamada. */ }
    }));
}

async function saveScreenshot(result, request, signal) {
  const { width, height, png } = result;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 12000000
    || typeof png !== 'string' || png.length > 22369624) throw new Error('La respuesta de captura no es válida.');
  const bytes = Buffer.from(png, 'base64');
  if (bytes.length < 24 || bytes.length > 16777216 || bytes.subarray(0, 8).toString('hex') !== '89504e470d0a1a0a'
    || bytes.toString('ascii', 12, 16) !== 'IHDR' || bytes.readUInt32BE(16) !== width || bytes.readUInt32BE(20) !== height) {
    throw new Error('Windows no devolvió un PNG con las dimensiones esperadas.');
  }
  signal?.throwIfAborted();
  const root = await realpath(tmpdir());
  const directory = await mkdtemp(join(root, 'cldesh-capture-'));
  const path = join(directory, 'desktop.png');
  try {
    await writeFile(path, bytes, { flag: 'wx', mode: 0o600, signal });
  } catch (error) {
    await rm(directory, { recursive: true, force: true });
    throw error;
  }
  await pruneCaptures(root, directory).catch(() => {});
  const source = request.title || request.pid || request.window ? 'window' : request.monitor === 'all' ? 'all' : request.monitor ? 'monitor' : 'primary';
  return { path, width, height, source, format: 'png', x: result.x ?? 0, y: result.y ?? 0,
    dpiScale: result.dpiScale ?? null, monitor: result.monitor ?? request.monitor ?? (source === 'primary' ? 'primary' : null) };
}

const text = description => ({ type: 'string', description });
const int = description => ({ type: 'integer', description });
const action = values => ({ type: 'string', required: true, enum: values });
const optionalAction = values => ({ type: 'string', enum: values });
const target = {
  title: text('Título exacto. Combínalo con pid si hay varias coincidencias.'),
  pid: int('PID de desktop_windows. Combínalo con title si el proceso tiene varias ventanas.'),
  window: text('windowId estable de desktop_windows (0xPID-0xHWND); verifica que el PID siga siendo el mismo.'),
};
const definitions = [
  ['desktop_windows', 'Lista hasta 200 ventanas visibles de Windows y los monitores con sus índices.',
    { title: text('Filtra por parte del título.'), process: text('Filtra por parte del nombre del proceso.'),
      waitMs: int('Espera hasta 5000 ms a que aparezca una ventana que cumpla el filtro.') }],
  ['desktop_screenshot', 'Guarda una captura PNG y devuelve su ruta, origen y dimensiones en píxeles. Puede contener datos privados.',
    { ...target, monitor: { oneOf: [{ type: 'integer' }, { type: 'string', const: 'all' }],
      description: 'Sin pid, title ni window: índice de desktop_windows o all para el escritorio virtual. Por defecto: principal.' },
      grid: { type: 'boolean', description: 'Marca los ejes de la imagen cada 100 píxeles, desde su esquina superior izquierda.' } }],
  ['desktop_ui_tree', 'Lee los controles accesibles de una ventana sin leer contraseñas. Requiere pid, título exacto o windowId.',
    { ...target, max_depth: int('Niveles bajo la raíz: 1–6, por defecto 4.'), max_nodes: int('Controles a examinar: 1–250, por defecto 120.'),
      filter: text('Busca texto en nombre, tipo o identificador, sin distinguir mayúsculas.') }],
  ['desktop_clipboard', 'Lee o reemplaza texto plano del portapapeles de Windows. Escribir requiere confirmación.',
    { action: action(['read', 'write']), text: text('Solo write, hasta 8192 caracteres. Vacío borra el portapapeles.'),
      max_chars: int('Solo read, entre 1 y 8192, por defecto 8192. Informa si trunca.') }],
  ['desktop_window_control', 'Pide confirmación y cambia el estado de una ventana. close solicita el cierre sin terminar el proceso.',
    { action: action(CONTROL), ...target }],
  ['desktop_input', 'Pide confirmación y envía una acción o un lote steps a la ventana enfocada que identifiques con windowId, PID o título. relative=true usa píxeles del PNG de esa ventana.',
    { action: optionalAction(INPUT), ...target, x: int('X del puntero en píxeles.'), y: int('Y del puntero en píxeles.'),
      relative: { type: 'boolean', description: 'Para el puntero: true = píxeles del PNG de desktop_screenshot de esta ventana (misma esquina y tamaño); false u omitido = píxeles del escritorio virtual.' },
      from_x: int('Solo drag: X inicial.'), from_y: int('Solo drag: Y inicial.'), to_x: int('Solo drag: X final.'), to_y: int('Solo drag: Y final.'),
      steps: { oneOf: [{ type: 'array', items: { type: 'json', description: 'Un paso: {action, ...} con los campos de esa acción.' } }, { type: 'integer' }],
        description: 'Lote: array de 1 a 12 pasos en orden; cada paso es un objeto con action (click, double_click, right_click, middle_click, move, scroll, drag, type, hotkey, wait) y los campos de esa acción. Sin focus. Con action drag: entero 2–30, por defecto 8.' },
      ms: int('Solo wait: milisegundos de espera, 1–2000.'), delta: int('Solo scroll: pasos verticales de -12 a 12.'),
      dx: int('Solo scroll: pasos horizontales de -12 a 12. delta o dx debe ser distinto de 0.'),
      text: text('Solo type: hasta 1024 caracteres. Los saltos de línea y tabulaciones envían Enter y Tab.'),
      keys: { type: 'array', items: { type: 'string' }, description: 'Solo hotkey: Ctrl, Alt, Shift o WIN antes de la tecla final (ej. ["Ctrl","A"]).' } }],
];

export function buildDesktopTools(defineTool, { platform = process.platform, run = runDesktop } = {}) {
  if (platform !== 'win32') return [];
  return definitions.map(([name, description, parameters]) => defineTool({
    name, description, parameters,
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      const request = validateDesktop(name, args);
      if (desktopRequiresApproval(name, args) && !consumeDesktopGuard(exec, args)) {
        throw new Error('Esta acción requiere confirmación explícita mediante las reglas de permisos de CLDESH.');
      }
      exec?.signal?.throwIfAborted();
      if (name === 'desktop_input' && Array.isArray(request.steps)) {
        // Todos los pasos en un solo proceso: uno por paso costaba ~0,5 s cada uno y dejaba tiempo a que cambiara el foco.
        const { steps, ...base } = request;
        const batch = await run({ ...base, batch: steps }, exec?.signal);
        if (!batch || typeof batch !== 'object') throw new Error('Respuesta de escritorio inválida.');
        const count = Number.isSafeInteger(batch.done) ? batch.done : 0;
        const completed = steps.slice(0, count).map(step => step.action);
        const problem = batch.error ?? batch.failure;
        if (problem || count !== steps.length) {
          const reason = ERRORS.get(problem) ?? 'Windows no pudo completar la operación. Comprueba que el escritorio esté desbloqueado.';
          throw new Error(`${reason} Falló el paso ${count + 1} de ${steps.length} (${steps[count]?.action ?? 'desconocido'}); completados: ${completed.length ? completed.join(', ') : 'ninguno'}. Mira la ventana antes de repetir.`);
        }
        return JSON.stringify({ completed, title: batch.title, pid: batch.pid });
      }
      const result = await run(request, exec?.signal);
      if (!result || typeof result !== 'object') throw new Error('Respuesta de escritorio inválida.');
      if (result.error) throw new Error(ERRORS.get(result.error) ?? 'Windows no pudo completar la operación. Comprueba que el escritorio esté desbloqueado.');
      if (name === 'desktop_windows') rememberDesktopWindows(result.windows);
      return JSON.stringify(name === 'desktop_screenshot' ? await saveScreenshot(result, request, exec?.signal) : result);
    },
  }));
}
