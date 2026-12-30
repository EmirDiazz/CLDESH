// Comprueba las animaciones de lib/animations y, con --gallery, arma una hoja de contacto.
//
//   node .dsh-local/dsh-cldesh-ui/scripts/animation-check.mjs [pack-N] [--gallery <archivo.html>]
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { tmpdir } from 'node:os';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const PACK_NAMES = ['pack-1', 'pack-2', 'pack-3', 'pack-4', 'pack-5'];
const lib = path.join(here, '..', 'lib');
const chosen = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
  ? process.argv.slice(2).find((arg) => /^pack-\d$/u.test(arg)) : undefined;

// Con un solo paquete se carga una copia de logo.js con los demás vacíos: otro puede estar a medio escribir.
let logoFile = path.join(lib, 'logo.js');
let mirror;
if (chosen) {
  mirror = mkdtempSync(path.join(tmpdir(), 'cldesh-anim-'));
  mkdirSync(path.join(mirror, 'animations'));
  writeFileSync(path.join(mirror, 'package.json'), '{"type":"module"}');
  logoFile = path.join(mirror, 'logo.js');
  copyFileSync(path.join(lib, 'logo.js'), logoFile);
  for (const name of PACK_NAMES) {
    const target = path.join(mirror, 'animations', `${name}.js`);
    if (name === chosen) copyFileSync(path.join(lib, 'animations', `${name}.js`), target);
    else writeFileSync(target, 'export default () => ({});\n');
  }
  process.once('exit', () => rmSync(mirror, { recursive: true, force: true }));
}
const { KIT, LOADERS, SHAPES, TOOL_ANIMATIONS, logoBody, logoPose } = await import(pathToFileURL(logoFile).href);
const LOGO_SHAPES = new Set(['petals', 'farPetals']);
const CUBIC = /^M-?[\d.]+ -?[\d.]+C(?:-?[\d.]+ -?[\d.]+ ){2}-?[\d.]+ -?[\d.]+$/u;
export const MAX_TOOL_BYTES = 1800;

/** Etiquetas bien anidadas y sin nada ejecutable ni externo. */
function markupProblems(svg) {
  const problems = [];
  if (/<script|<foreignObject|\son[a-z]+=|href=|url\(|<style|@keyframes/iu.test(svg)) problems.push('usa script, estilo, manejadores o referencias');
  const stack = [];
  const rest = svg.replace(/<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z-]+=(?:'[^'<]*'|"[^"<]*"))*)\s*(\/?)>/gu, (_, close, name, _attrs, self) => {
    if (close) { if (stack.pop() !== name) problems.push(`cierre </${name}> fuera de lugar`); } else if (!self) stack.push(name);
    return '';
  });
  if (rest.trim() !== '') problems.push(`texto o etiqueta mal escrita: ${rest.trim().slice(0, 60)}`);
  if (stack.length) problems.push(`sin cerrar: ${stack.join(', ')}`);
  return problems;
}

export async function packData(name) {
  const module = await import(pathToFileURL(path.join(path.dirname(logoFile), 'animations', `${name}.js`)).href);
  return module.default(KIT);
}

export function checkPack(pack) {
  const problems = [];
  const bad = (where, text) => problems.push(`${where}: ${text}`);
  for (const [name, list] of Object.entries(pack.shapes ?? {})) {
    if (!Array.isArray(list) || list.length !== 6) bad(`forma ${name}`, 'tienen que ser 6 trazos (usa four() o MERGED_ANGLES.map)');
    else if (!list.every((d) => CUBIC.test(d))) bad(`forma ${name}`, 'cada trazo es una sola cúbica «M x y C x y x y x y»');
  }
  for (const [id, line] of Object.entries(pack.loaders ?? {})) {
    const where = `carga ${id}`;
    if (!/^[a-z][a-z0-9]*$/u.test(id)) bad(where, 'el id va en minúsculas, sin espacios ni guiones');
    if (!line.name) bad(where, 'falta name');
    if (!(line.seconds >= 0.9 && line.seconds <= 3.5)) bad(where, 'seconds entre 0.9 y 3.5');
    for (const key of ['shape', 'turn', 'core', 'stroke']) {
      const frames = line[key];
      if (frames === undefined) { if (key === 'shape') bad(where, 'falta shape'); continue; }
      const times = frames.map(([time]) => time);
      if (times[0] !== 0 || (!line.relay && times.at(-1) !== 1)) bad(where, `${key} empieza en 0 y termina en 1`);
      if (times.some((time, i) => i && time <= times[i - 1])) bad(where, `${key}: los tiempos van en aumento`);
    }
    const shapes = (line.shape ?? []).map(([, shape]) => shape);
    for (const shape of shapes) if (!SHAPES[shape]) bad(where, `la forma «${shape}» no existe`);
    if (!LOGO_SHAPES.has(shapes[0]) || !LOGO_SHAPES.has(shapes.at(-1))) bad(where, 'empieza y termina en el logo (petals)');
    if (line.turn && (line.turn[0][1] !== 0 || Math.abs(line.turn.at(-1)[1]) % 90 !== 0)) bad(where, 'turn empieza en 0 y termina en un múltiplo de 90');
    if (line.core && (line.core[0][1] !== KIT.CORE || line.core.at(-1)[1] !== KIT.CORE)) bad(where, 'core empieza y termina en CORE');
    if (line.stroke && (line.stroke[0][1] !== KIT.PETAL_STROKE || line.stroke.at(-1)[1] !== KIT.PETAL_STROKE)) bad(where, 'stroke empieza y termina en PETAL_STROKE');
    if (line.relay && !line.stroke) bad(where, 'con relay hace falta stroke');
    if (!line.pose?.shape && !line.pose?.shapes) bad(where, 'falta pose {shape, stroke, core}');
    else if (line.pose.shape && !SHAPES[line.pose.shape]) bad(where, `pose usa la forma «${line.pose.shape}», que no existe`);
  }
  for (const [id, tool] of Object.entries(pack.tools ?? {})) {
    const where = `herramienta ${id}`;
    if (!/^[a-z][a-z0-9_]*$/u.test(id)) bad(where, 'la clave es el nombre de la herramienta');
    if (!tool.name) bad(where, 'falta name (en español)');
    for (const key of ['body', 'still']) {
      if (typeof tool[key] !== 'string' || tool[key] === '') { bad(where, `falta ${key}`); continue; }
      if (/["%]/u.test(tool[key])) bad(where, `${key}: solo comillas simples y sin «%» (va dentro de una máscara CSS)`);
      for (const problem of markupProblems(tool[key])) bad(where, `${key}: ${problem}`);
      if (Buffer.byteLength(tool[key]) > MAX_TOOL_BYTES) bad(where, `${key} pasa de ${MAX_TOOL_BYTES} bytes`);
    }
    if (tool.body && !/<animate(?:Transform|Motion)?\b|<set\b/u.test(tool.body)) bad(where, 'body no se mueve');
    if (tool.body && !/repeatCount=['"]indefinite['"]/u.test(tool.body)) bad(where, 'body tiene que repetirse (repeatCount indefinite)');
    if (/<animate|<set\b/u.test(tool.still ?? '')) bad(where, 'still no se mueve');
  }
  return problems;
}

/** Dos animaciones son la misma si se mueven igual, aunque cambie el nombre. */
export function duplicates(loaders, tools) {
  const seen = new Map();
  const problems = [];
  const add = (key, id) => { if (seen.has(key)) problems.push(`${id} es igual que ${seen.get(key)}`); else seen.set(key, id); };
  for (const [id, { motion }] of Object.entries(loaders)) if (motion) add(`L${logoBody(motion)}`, `carga ${id}`);
  for (const [id, { body }] of Object.entries(tools)) add(`T${String(body).replace(/\s+/gu, '')}`, `herramienta ${id}`);
  return problems;
}

const svg = (body, size) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" color="#e8e8e8" fill="currentColor">${body}</svg>`;
function galleryHtml(rows) {
  return `<!doctype html><meta charset="utf-8"><style>body{background:#1c1c1a;color:#bbb;font:12px sans-serif;margin:8px}
div{display:flex;align-items:center;gap:10px;height:54px;border-bottom:1px solid #333}b{width:170px;font-weight:400}svg{overflow:visible}</style>
${rows.map((row) => `<div><b>${row.label}</b>${[0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.9].map((f) => `<span data-t="${(row.seconds * f).toFixed(3)}">${svg(row.body, 44)}</span>`).join('')}<i>16px</i>${svg(row.body, 16)}<i>quieta</i>${svg(row.still, 32)}</div>`).join('\n')}
<script>for (const holder of document.querySelectorAll('span[data-t]')) { const s = holder.firstElementChild; s.pauseAnimations(); s.setCurrentTime(Number(holder.dataset.t)); }</script>`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const galleryAt = args.indexOf('--gallery');
  const gallery = galleryAt >= 0 ? args[galleryAt + 1] : undefined;
  const only = args.find((arg, i) => /^pack-\d$/u.test(arg) && (galleryAt < 0 || i !== galleryAt + 1));
  const names = only ? [only] : PACK_NAMES;
  const problems = [];
  const rows = [];
  for (const name of names) {
    const pack = await packData(name);
    problems.push(...checkPack(pack).map((text) => `${name} ${text}`));
    const loaders = Object.keys(pack.loaders ?? {});
    const tools = Object.entries(pack.tools ?? {});
    console.log(`${name}: ${loaders.length} cargas · ${tools.length} herramientas`);
    for (const id of loaders) {
      try { rows.push({ label: `carga · ${id}`, seconds: pack.loaders[id].seconds, body: logoBody(id), still: logoPose(id) }); }
      catch (error) { problems.push(`${name} carga ${id}: no se dibuja (${error.message})`); }
    }
    for (const [id, tool] of tools) rows.push({ label: `${id} · ${tool.name}`, seconds: Number(/dur=['"]([\d.]+)s/u.exec(tool.body)?.[1] ?? 1.5), body: tool.body, still: tool.still });
  }
  problems.push(...duplicates(LOADERS, TOOL_ANIMATIONS));
  if (gallery) { writeFileSync(path.resolve(here, gallery), galleryHtml(rows)); console.log(`hoja: ${gallery}`); }
  for (const problem of problems) console.log(`MAL ${problem}`);
  console.log(problems.length ? `${problems.length} problema(s)` : 'sin problemas');
  process.exitCode = problems.length ? 1 : 0;
}
