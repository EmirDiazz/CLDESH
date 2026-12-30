// Copia el logo (lib/logo.js) a los archivos que no pueden importarlo: el cliente, la hoja de estilos, la
// página que abre el acceso directo y el SVG suelto.
//
//   node .dsh-local/dsh-cldesh-ui/scripts/build-logo.mjs [--check]
//
// Después de cambiarlo, correr también `build-client-css.mjs`. El .ico de fábrica lo arma
// `scripts/install-desktop-shortcut.ps1`; los que se eligen en Ajustes → Aspecto, `lib/aspecto.js`.
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOADERS, RANDOM_LOADERS, logoBody, logoMask, logoPose, logoSvg, randomLogo, toolAnimationCss } from '../lib/logo.js';
import { ACCENTS, CUSTOM_ICON, DEFAULT_ACCENT, DEFAULT_ICON, ICONS, ICON_SIZES, accentVars, iconSvg } from '../lib/look.js';

const pkg = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const root = path.resolve(pkg, '..', '..');

/** Texto entre dos marcadores, conservando el salto de línea del archivo. */
export function replaceBetween(source, begin, end, body) {
  const eol = source.includes('\r\n') ? '\r\n' : '\n';
  const text = source.replaceAll('\r\n', '\n');
  const from = text.indexOf(begin);
  const to = text.indexOf(end, from);
  if (from < 0 || to < from) throw new Error(`faltan los marcadores ${begin} … ${end}`);
  return (text.slice(0, from + begin.length) + '\n' + body + '\n' + text.slice(to)).replaceAll('\n', eol);
}

const loaders = Object.entries(LOADERS).filter(([, { motion }]) => motion);
const otherAccents = Object.entries(ACCENTS).filter(([id]) => id !== DEFAULT_ACCENT);

// Las que client.css nombra directo («Según la tarea» y las de fábrica) están siempre en `body`. Las demás
// definen su máscara recién al elegirlas: decenas de imágenes en variables heredadas pesaban para nada.
const ALWAYS = new Set(['orbita', 'letra', 'relevo', 'latido', 'molino', 'cruce']);

// Los paquetes dibujan `--cldesh-mark-quick` y, si la espera se alarga, `--cldesh-mark-full`. Elegir una carga
// fija cambia adónde apuntan las dos. «Al azar» y «Según la tarea» están en client.css.
export const cssBlock = () => [
  'body{',
  `  --cldesh-mark:${logoMask('still')};`,
  ...loaders.filter(([id]) => ALWAYS.has(id)).map(([id, { motion }]) => `  --cldesh-load-${id}:${logoMask(motion)};`),
  '  --cldesh-mark-quick:var(--cldesh-load-orbita);',
  '  --cldesh-mark-full:var(--cldesh-load-letra);',
  `  ${accentVars(ACCENTS[DEFAULT_ACCENT], 'light')};`,
  '}',
  `body[data-ds-dark-theme]{${accentVars(ACCENTS[DEFAULT_ACCENT], 'dark')}}`,
  ...loaders.map(([id, { motion }]) => `:root[data-cldesh-carga="${id}"] body{${ALWAYS.has(id) ? '' : `--cldesh-load-${id}:${logoMask(motion)};`}--cldesh-mark-quick:var(--cldesh-load-${id});--cldesh-mark-full:var(--cldesh-load-${id})}`),
  toolAnimationCss(),
  ...otherAccents.flatMap(([id, accent]) => [
    `:root[data-cldesh-acento="${id}"] body{${accentVars(accent, 'light')}}`,
    `:root[data-cldesh-acento="${id}"] body[data-ds-dark-theme]{${accentVars(accent, 'dark')}}`,
  ]),
].join('\n');

const iconUri = () => 'data:image/svg+xml,' + iconSvg().replaceAll('#', '%23').replaceAll('<', '%3C').replaceAll('>', '%3E');

const json = (name, value) => `    const ${name} = ${JSON.stringify(value, null, 2).replaceAll('\n', '\n    ')};`;
export const clientBlock = () => [
  json('LOGO', { still: logoBody('still'), intro: logoBody('intro') }),
  `    ${randomLogo.toString().replaceAll('\n', '\n    ')}`,
  json('LOOK', {
    accents: Object.fromEntries(Object.entries(ACCENTS).map(([id, { name, light }]) => [id, { name, solid: light.solid }])),
    accent: DEFAULT_ACCENT,
    loaders: Object.fromEntries(Object.entries(LOADERS).map(([id, { name, motion }]) => [id, { name, ...(motion ? { body: logoBody(motion), pose: logoPose(motion), ...RANDOM_LOADERS.find((loader) => loader.body === logoBody(motion)) } : id === 'auto' ? { pose: logoPose('auto') } : {}) }])),
    icons: Object.fromEntries(Object.entries(ICONS).map(([id, { name, tinted }]) => [id, { name, tinted, svg: iconSvg(id, '{solid}') }])),
    icon: DEFAULT_ICON,
    custom: CUSTOM_ICON,
    sizes: ICON_SIZES,
  }),
].join('\n');

/** Con qué arma la página del lanzador la carga de esta vez. */
export const launcherScript = () => [
  `  const CARGAS = ${JSON.stringify(Object.fromEntries(loaders.map(([id, { motion }]) => [id, RANDOM_LOADERS.find((loader) => loader.body === logoBody(motion))])))};`,
  `  ${randomLogo.toString().replaceAll('\n', '\n  ')}`,
  `  const ENTRADA = ${JSON.stringify({ body: logoBody('intro'), seconds: 2.4 })};`,
].join('\n');

/** El acento elegido en la página del lanzador, que se abre antes de que haya servidor. */
export const launcherCss = () => otherAccents.flatMap(([id, { light, dark }]) => [
  `  :root[data-acento="${id}"]{--accent:${light.solid};--icono:${light.solid}}`,
  `  @media (prefers-color-scheme:dark){:root[data-acento="${id}"]:not([data-tema="claro"]){--accent:${dark.text}}}`,
  `  :root[data-acento="${id}"][data-tema="oscuro"]{--accent:${dark.text}}`,
]).join('\n');

export const targets = [
  [path.join(pkg, 'lib', 'client.js'), (text) => replaceBetween(text, '// BEGIN:logo (scripts/build-logo.mjs, desde lib/logo.js: no editar a mano)', '    // END:logo', clientBlock())],
  [path.join(pkg, 'lib', 'client.css'), (text) => replaceBetween(text, '/* BEGIN:logo (scripts/build-logo.mjs) */', '/* END:logo */', cssBlock())],
  [path.join(root, 'scripts', 'cargando.html'), (text) => replaceBetween(text, '<!-- BEGIN:logo (dsh-cldesh-ui/scripts/build-logo.mjs) -->', '<!-- END:logo -->', ['intro', 'still'].map((motion) => logoSvg(motion, `class='logo ${motion === 'still' ? 'quieto' : 'movil'}' aria-hidden='true' focusable='false'`)).join('\n'))],
  [path.join(root, 'scripts', 'cargando.html'), (text) => replaceBetween(text, '/* BEGIN:cargas (dsh-cldesh-ui/scripts/build-logo.mjs) */', '  /* END:cargas */', launcherScript())],
  [path.join(root, 'scripts', 'cargando.html'), (text) => text.replace(/(<link rel="icon" href=")[^"]*/u, (_, head) => head + iconUri())],
  [path.join(root, 'scripts', 'cargando.html'), (text) => replaceBetween(text, '/* BEGIN:acentos (dsh-cldesh-ui/scripts/build-logo.mjs) */', '  /* END:acentos */', launcherCss())],
  [path.join(root, '.dsh-local', 'assets', 'cldesh.svg'), () => logoSvg('still', "color='#1F6B42'") + '\n'],
];

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const check = process.argv.includes('--check');
  for (const [file, render] of targets) {
    let current = '';
    try { current = readFileSync(file, 'utf8'); } catch { /* todavía no existe */ }
    const next = render(current);
    const name = path.relative(root, file);
    if (next.replaceAll('\r\n', '\n') === current.replaceAll('\r\n', '\n')) console.log(`logo: al día ${name}`);
    else if (check) { console.error(`logo: desactualizado ${name}`); process.exitCode = 1; }
    else { writeFileSync(file, next); console.log(`logo: actualizado ${name}`); }
  }
}
