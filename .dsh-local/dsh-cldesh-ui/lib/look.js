// Lo que la persona puede elegir en Ajustes → Aspecto: color de acento, animación de carga e ícono.
// Fuente única: `scripts/build-logo.mjs` lo copia a la hoja de estilos y al cliente.
import { LOADERS, SHAPES } from './logo.js';

// `solid` lleva texto blanco encima y sirve de texto en claro; `accent` es para bordes y viñetas.
// Medidos sobre todas las capas de los dos temas: 4,5:1 o más como texto y 3:1 o más como borde.
export const ACCENTS = Object.freeze({
  verde: { name: 'Verde', light: { accent: '#2F8A57', solid: '#1F6B42', hover: '#175334' }, dark: { accent: '#62BE8A', text: '#8ED6AD' } },
  cobre: { name: 'Cobre', light: { accent: '#B0622A', solid: '#8C4A1C', hover: '#6E3914' }, dark: { accent: '#D08C55', text: '#E6B48A' } },
  ciruela: { name: 'Ciruela', light: { accent: '#A0508A', solid: '#7E3A6C', hover: '#632C55' }, dark: { accent: '#C77FB4', text: '#E0AED3' } },
  // En oscuro el gris del botón necesita despegarse del fondo.
  grafito: { name: 'Grafito', light: { accent: '#6B6B67', solid: '#3D3D3A', hover: '#2A2A28' }, dark: { accent: '#A8A8A3', text: '#D6D6D1', solid: '#5C5C58', hover: '#4A4A47' } },
});
export const DEFAULT_ACCENT = 'verde';

const channels = (hex) => hex.slice(1).match(/../gu).map((pair) => Number.parseInt(pair, 16)).join(' ');

/** Variables de un acento para un tema. */
export function accentVars({ light, dark }, theme) {
  const own = theme === 'dark'
    ? { accent: dark.accent, solid: dark.solid ?? light.solid, hover: dark.hover ?? light.hover, text: dark.text, focus: dark.accent }
    : { accent: light.accent, solid: light.solid, hover: light.hover, text: light.solid, focus: light.solid };
  return `--cldesh-accent:${own.accent};--cldesh-accent-rgb:${channels(own.accent)};--cldesh-accent-solid:${own.solid};--cldesh-accent-hover:${own.hover};--cldesh-accent-text:${own.text};--cldesh-focus:${own.focus}`;
}

/** Los íconos que ya vienen. Los de `tinted` toman el color de acento. */
export const ICONS = Object.freeze({
  logo: { name: 'Logo', tinted: true },
  claro: { name: 'Logo claro', tinted: true },
  letra: { name: 'Letra C', tinted: true },
  oscuro: { name: 'Logo oscuro' },
  estrella: { name: 'Marca anterior' },
  consola: { name: 'Consola' },
});
export const DEFAULT_ICON = 'logo';
export const CUSTOM_ICON = 'propio';
/** Los tamaños que piden el escritorio, la barra de tareas y la bandeja, con la pantalla al 100, 125, 150 y 200 %. */
export const ICON_SIZES = Object.freeze([16, 20, 24, 32, 40, 48, 64, 128, 256]);

// Sin borde, la placa llega hasta el límite: medio píxel de aire se ve como un contorno sucio a 24 px.
const plate = (fill, border) => (border
  ? `<rect x='.5' y='.5' width='31' height='31' rx='7' fill='${fill}' stroke='${border}'/>`
  : `<rect width='32' height='32' rx='7' fill='${fill}'/>`);
// El logo para íconos: los mismos cuatro pétalos y el centro, más grandes y llenos. Con las medidas del de la app,
// en la barra de tareas (24 px) quedaban de tres píxeles.
const mark = (color) => `<g fill='${color}' stroke='${color}' stroke-width='.8' stroke-linejoin='round'>${[270, 180, 90, 0].map((turn) => `<path transform='rotate(${turn} 16 16)' d='M20.4 16C32 25.6 32 6.4 20.4 16'/>`).join('')}</g><circle cx='16' cy='16' r='3' fill='${color}'/>`;
const drawing = (color, body) => `<g transform='translate(4 4)' color='${color}'>${body}</g>`;
const strokes = (shapes) => `<g fill='none' stroke='currentColor' stroke-width='3.3' stroke-linecap='round'>${shapes.map((d) => `<path d='${d}'/>`).join('')}</g>`;

/** SVG de un ícono (32×32) con ese color de fondo o de trazo. */
export function iconSvg(id = DEFAULT_ICON, solid = ACCENTS[DEFAULT_ACCENT].light.solid) {
  const art = {
    logo: () => plate(solid) + mark('#fff'),
    claro: () => plate('#FCFCFB', '#D8D8D3') + mark(solid),
    letra: () => plate(solid) + drawing('#fff', strokes(SHAPES.letter.slice(0, 4))),
    oscuro: () => plate('#1E1E1D') + mark('#F7F7F5'),
    estrella: () => plate('#F5F5F3', '#D8D8D3') + drawing('#C2603F', `<g fill='currentColor'>${SHAPES.old.map((d) => `<path d='${d}'/>`).join('')}</g>`),
    // El primer ícono de CLDESH.
    consola: () => plate('#D97757') + `<g fill='none' stroke='#fff' stroke-linecap='round' stroke-linejoin='round'><path stroke-width='3.2' d='M9 11.5L15.2 16L9 20.5'/><path stroke-width='2.5' d='M16.5 23.5H24'/></g>`,
  }[id] ?? (() => plate(solid) + mark('#fff'));
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'>${art()}</svg>`;
}

const pick = (value, options, fallback) => (typeof value === 'string' && Object.hasOwn(options, value) ? value : fallback);

/** Una elección guardada, saneada: lo desconocido vuelve al valor de fábrica. */
export function normalizeLook(raw) {
  const look = raw !== null && typeof raw === 'object' ? raw : {};
  return {
    accent: pick(look.accent, ACCENTS, DEFAULT_ACCENT),
    loader: pick(look.loader, LOADERS, 'auto'),
    icon: look.icon === CUSTOM_ICON ? CUSTOM_ICON : pick(look.icon, ICONS, DEFAULT_ICON),
    iconAccent: pick(look.iconAccent, ACCENTS, DEFAULT_ACCENT),
  };
}
