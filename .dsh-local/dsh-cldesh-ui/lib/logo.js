// Logo de CLDESH y su animación. Fuente única: `scripts/build-logo.mjs` la copia a la hoja de estilos,
// a la página de arranque y a los íconos; la pantalla de carga la importa directamente.
//
// En reposo: un centro y cuatro pétalos. Trabajando: los pétalos se encogen a puntos, orbitan, se estiran
// en una «C» con cursor y vuelven a ser el logo. Al arrancar, la entrada parte de la marca anterior (✻) y
// sus seis pétalos se funden en cuatro. Cada pétalo es siempre una curva cúbica: solo se mueven sus puntos.
//
// LOADERS tiene todas las cargas. Todas parten del logo y vuelven a él; las que terminan un cuarto o media vuelta
// más allá se repiten sin corte porque los cuatro pétalos son iguales. Por eso también se pueden encadenar en
// cualquier orden (`randomLogo`).

import pack1 from './animations/pack-1.js';
import pack2 from './animations/pack-2.js';
import pack3 from './animations/pack-3.js';
import pack4 from './animations/pack-4.js';
import pack5 from './animations/pack-5.js';

const CENTER = 12;
const ORBIT = 8;
// El pétalo es una gota rellena con borde fino; el punto y el arco son solo borde grueso.
const PETAL_STROKE = 1.5;
const DOT_STROKE = 3.7;
const ARC_STROKE = 3.3;
const CORE = 2.15;

const round = (value) => Number(value.toFixed(2));
const at = (radius, degrees, cx = CENTER) => {
  const angle = (degrees * Math.PI) / 180;
  return [round(cx + radius * Math.cos(angle)), round(CENTER + radius * Math.sin(angle))];
};
const cubic = (points) => `M${points[0].join(' ')}C${points.slice(1).map((point) => point.join(' ')).join(' ')}`;

/** Segmento recto como cúbica, para que tenga los mismos puntos que un arco y se puedan interpolar. */
function straight(from, to) {
  const mix = (t) => [round(from[0] + (to[0] - from[0]) * t), round(from[1] + (to[1] - from[1]) * t)];
  return cubic([from, mix(1 / 3), mix(2 / 3), to]);
}

/** Arco de círculo de hasta 90° como una cúbica. */
function arc(startDegrees, endDegrees, cx = CENTER, radius = ORBIT) {
  const sweep = ((endDegrees - startDegrees) * Math.PI) / 180;
  const handle = (4 / 3) * Math.tan(sweep / 4) * radius;
  const [start, end] = [startDegrees, endDegrees].map((value) => (value * Math.PI) / 180);
  const a = at(radius, startDegrees, cx);
  const b = at(radius, endDegrees, cx);
  return cubic([
    a,
    [round(a[0] - handle * Math.sin(start)), round(a[1] + handle * Math.cos(start))],
    [round(b[0] + handle * Math.sin(end)), round(b[1] - handle * Math.cos(end))],
    b,
  ]);
}

// Pétalos en el orden arriba, izquierda, abajo, derecha (grados de SVG: 0 a la derecha, en sentido horario).
const ANGLES = [270, 180, 90, 0];
// Los de la marca anterior: los cuatro primeros son los que quedan; los otros dos se funden con la
// izquierda y la derecha.
const OLD_ANGLES = [270, 210, 90, 330, 150, 30];
const MERGED_ANGLES = [...ANGLES, 180, 0];

/** Gota: una cúbica que sale hacia afuera y vuelve al mismo punto. */
function drop(degrees, start, along, side) {
  const base = at(start, degrees);
  const angle = (degrees * Math.PI) / 180;
  const handle = (sign) => [
    round(base[0] + along * Math.cos(angle) - sign * side * Math.sin(angle)),
    round(base[1] + along * Math.sin(angle) + sign * side * Math.cos(angle)),
  ];
  return cubic([base, handle(1), handle(-1), base]);
}
const petal = (degrees) => drop(degrees, 5.1, 7.1, 4.9);
/** El pétalo un instante antes de asentarse: un poco más largo y más fino. */
const bloom = (degrees) => drop(degrees, 5.3, 7.7, 4.2);
/** El pétalo recogido hacia el centro. */
const bud = (degrees) => drop(degrees, 4.3, 5.2, 3.9);
const oldPetal = (degrees) => drop(degrees, 1.9, 11, 5.2);
/** Un punto es un arco casi nulo: con las puntas redondeadas se ve como un círculo. */
const dot = (degrees) => arc(degrees - 0.6, degrees + 0.6);
const comet = (degrees) => arc(degrees - 4, degrees + 40);

/** La «C» se arma con tres arcos seguidos y el pétalo derecho pasa a ser el cursor. */
const LETTER = [arc(309, 223, 11), arc(223, 137, 11), arc(137, 51, 11), straight([20.6, 8.6], [20.6, 15.4])];

/** Una forma para arriba, izquierda, abajo y derecha; los dos pétalos de más copian a su vecino. */
const four = (list) => [...list, list[1], list[3]];
const point = (x, y) => straight([round(x - 0.04), y], [round(x + 0.04), y]);
// En fila: izquierda, arriba, abajo y derecha quedan de izquierda a derecha.
const COLUMNS = [9.33, 4, 14.67, 20];
const row = (raised) => four(COLUMNS.map((x, i) => point(x, i === raised ? 7.5 : 12)));
const bars = (heights) => four(COLUMNS.map((x, i) => straight([x, round(12 + heights[i])], [x, round(12 - heights[i])])));

/** Lo que reciben los paquetes de `lib/animations/` para dibujar con la misma geometría. */
export const KIT = Object.freeze({
  CENTER, ORBIT, PETAL_STROKE, DOT_STROKE, ARC_STROKE, CORE, ANGLES: Object.freeze([...ANGLES]), MERGED_ANGLES: Object.freeze([...MERGED_ANGLES]),
  round, at, cubic, straight, arc, drop, petal, bloom, bud, dot, comet, four, point,
});
// Cada paquete suma cargas (formas, tiempos y pose) y animaciones de herramientas.
const PACKS = [pack1, pack2, pack3, pack4, pack5].map((pack) => pack(KIT));
const packed = (key) => Object.assign({}, ...PACKS.map((pack) => pack[key] ?? {}));

/** Las formas por las que pasa cada pétalo. Los dos de más solo existen en la entrada. */
export const SHAPES = Object.freeze({
  old: OLD_ANGLES.map(oldPetal),
  oldDots: OLD_ANGLES.map(dot),
  petals: MERGED_ANGLES.map(petal),
  bloom: MERGED_ANGLES.map(bloom),
  dots: MERGED_ANGLES.map(dot),
  comets: MERGED_ANGLES.map(comet),
  buds: MERGED_ANGLES.map(bud),
  // Los mismos puntos y pétalos del otro lado del centro: en línea recta, pasan por él.
  farDots: MERGED_ANGLES.map((degrees) => dot(degrees + 180)),
  farBloom: MERGED_ANGLES.map((degrees) => bloom(degrees + 180)),
  farPetals: MERGED_ANGLES.map((degrees) => petal(degrees + 180)),
  letter: four(LETTER),
  spiral: MERGED_ANGLES.map((degrees) => arc(degrees - 8, degrees + 62, CENTER, 4.4)),
  ring: MERGED_ANGLES.map((degrees) => arc(degrees - 45, degrees + 45)),
  flower: MERGED_ANGLES.map((degrees) => drop(degrees, 3.4, 9.4, 8.6)),
  frame: four([straight([7, 4], [17, 4]), straight([4, 17], [4, 7]), straight([17, 20], [7, 20]), straight([20, 7], [20, 17])]),
  diamond: four([straight([13.6, 4.4], [19.6, 10.4]), straight([4.4, 10.4], [10.4, 4.4]), straight([10.4, 19.6], [4.4, 13.6]), straight([19.6, 13.6], [13.6, 19.6])]),
  row: row(-1),
  rowA: row(1),
  rowB: row(0),
  rowC: row(2),
  rowD: row(3),
  barsA: bars([6.5, 2.5, 4, 7.5]),
  barsB: bars([3, 7, 7.5, 2.5]),
  barsC: bars([7.5, 4.5, 2.5, 5.5]),
  flung: MERGED_ANGLES.map((degrees) => arc(degrees - 0.6, degrees + 0.6, CENTER, 11.4)),
  seeds: MERGED_ANGLES.map((degrees) => arc(degrees - 0.6, degrees + 0.6, CENTER, 1.2)),
  // Dos vueltas que se tocan en el centro; cada una son dos medios círculos.
  infinity: four([arc(0, -180, 6.9, 4.6), arc(180, 0, 6.9, 4.6), arc(0, 180, 17.1, 4.6), arc(180, 360, 17.1, 4.6)]),
  ...packed('shapes'),
});

const EASE = '.45 0 .2 1';
/** @typedef {{ seconds: number, once?: boolean }} Clock */
function animate(name, frames, { seconds, once = false }, extra = '') {
  const list = (pick) => frames.map(pick).join(';');
  const splines = frames.slice(1).map(() => EASE).join(';');
  const clock = `dur='${seconds}s' ${once ? "fill='freeze'" : "repeatCount='indefinite'"}`;
  return `<animate${name === 'transform' ? 'Transform' : ''} attributeName='${name}'${extra} values='${list(([, value]) => value)}' keyTimes='${list(([time]) => time)}' keySplines='${splines}' calcMode='spline' ${clock}/>`;
}
const discrete = (name, frames, { seconds, once = false }) =>
  `<animate attributeName='${name}' values='${frames.map(([, value]) => value).join(';')}' keyTimes='${frames.map(([time]) => time).join(';')}' calcMode='discrete' dur='${seconds}s' ${once ? "fill='freeze'" : "repeatCount='indefinite'"}/>`;

// `quick`: la vuelta de los puntos, para lo que termina enseguida.
// `full`: además arma la «C»; para esperas largas.
// `intro`: de la marca anterior al logo, una sola vez.
// En todas, primero en contra del reloj y después a favor.
// `filled`: tramo sin relleno. El relleno solo existe mientras hay gota: en un arco pintaría la cuerda.
// `relay`: los pétalos no se mueven a la vez; cada uno repite `shape` y `stroke` corrido ese tramo del ciclo.
const TIMELINES = {
  quick: {
    seconds: 1.3,
    shape: [[0, 'petals'], [0.22, 'dots'], [0.5, 'comets'], [0.74, 'dots'], [0.92, 'bloom'], [1, 'petals']],
    turn: [[0, 0], [0.12, 0], [0.88, -360], [1, -360]],
    core: [[0, CORE], [0.3, 1.5], [0.7, 1.5], [0.9, 2.7], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.22, DOT_STROKE], [0.5, ARC_STROKE], [0.74, DOT_STROKE], [0.92, PETAL_STROKE], [1, PETAL_STROKE]],
    hollow: [0.22, 0.74],
  },
  full: {
    seconds: 3.2,
    shape: [[0, 'petals'], [0.1, 'petals'], [0.22, 'dots'], [0.34, 'comets'], [0.5, 'letter'], [0.66, 'letter'], [0.78, 'comets'], [0.87, 'dots'], [0.96, 'bloom'], [1, 'petals']],
    turn: [[0, 0], [0.18, 0], [0.5, -360], [0.66, -360], [0.92, 0], [1, 0]],
    core: [[0, CORE], [0.1, CORE], [0.24, 2.7], [0.44, 0], [0.7, 0], [0.88, 2.7], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.1, PETAL_STROKE], [0.22, DOT_STROKE], [0.5, ARC_STROKE], [0.66, ARC_STROKE], [0.87, DOT_STROKE], [0.96, PETAL_STROKE], [1, PETAL_STROKE]],
    hollow: [0.22, 0.87],
  },
  intro: {
    seconds: 2.4,
    shape: [[0, 'old'], [0.1, 'old'], [0.24, 'oldDots'], [0.36, 'dots'], [0.46, 'comets'], [0.6, 'letter'], [0.72, 'letter'], [0.8, 'comets'], [0.88, 'dots'], [0.96, 'bloom'], [1, 'petals']],
    turn: [[0, 0], [0.14, 0], [0.6, -360], [0.72, -360], [0.94, 0], [1, 0]],
    core: [[0, 0.6], [0.1, 0.6], [0.26, 2.7], [0.54, 0], [0.74, 0], [0.9, 2.7], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.1, PETAL_STROKE], [0.24, DOT_STROKE], [0.6, ARC_STROKE], [0.72, ARC_STROKE], [0.88, DOT_STROKE], [0.96, PETAL_STROKE], [1, PETAL_STROKE]],
    hollow: [0.24, 0.88],
    merge: 0.36,
  },
  relevo: {
    seconds: 1.6,
    shape: [[0, 'petals'], [0.16, 'dots'], [0.34, 'bloom'], [0.4, 'petals']],
    stroke: [[0, PETAL_STROKE], [0.16, DOT_STROKE], [0.34, PETAL_STROKE], [0.4, PETAL_STROKE]],
    relay: 0.2,
  },
  latido: {
    seconds: 1.5,
    shape: [[0, 'petals'], [0.16, 'buds'], [0.32, 'bloom'], [0.44, 'buds'], [0.62, 'bloom'], [0.76, 'petals'], [1, 'petals']],
    core: [[0, CORE], [0.16, 1.5], [0.32, 3], [0.44, 1.8], [0.62, 2.7], [0.76, CORE], [1, CORE]],
  },
  molino: {
    seconds: 1.1,
    shape: [[0, 'petals'], [0.45, 'bloom'], [0.9, 'petals'], [1, 'petals']],
    turn: [[0, 0], [0.08, 0], [0.92, 90], [1, 90]],
  },
  cruce: {
    seconds: 1.7,
    shape: [[0, 'petals'], [0.08, 'petals'], [0.26, 'dots'], [0.68, 'farDots'], [0.86, 'farBloom'], [0.94, 'farPetals'], [1, 'farPetals']],
    core: [[0, CORE], [0.26, 1.5], [0.47, 3.4], [0.68, 1.5], [0.94, CORE], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.08, PETAL_STROKE], [0.26, DOT_STROKE], [0.68, DOT_STROKE], [0.86, PETAL_STROKE], [1, PETAL_STROKE]],
  },
  espiral: {
    seconds: 1.9,
    shape: [[0, 'petals'], [0.16, 'dots'], [0.34, 'comets'], [0.54, 'spiral'], [0.74, 'comets'], [0.88, 'dots'], [0.96, 'bloom'], [1, 'petals']],
    turn: [[0, 0], [0.1, 0], [0.54, 270], [0.9, 540], [1, 540]],
    core: [[0, CORE], [0.3, 1.5], [0.54, 0.6], [0.8, 1.5], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.16, DOT_STROKE], [0.34, ARC_STROKE], [0.54, 2.4], [0.74, ARC_STROKE], [0.88, DOT_STROKE], [0.96, PETAL_STROKE], [1, PETAL_STROKE]],
    hollow: [0.16, 0.88],
  },
  marco: {
    seconds: 1.8,
    shape: [[0, 'petals'], [0.08, 'petals'], [0.3, 'frame'], [0.7, 'frame'], [0.92, 'bloom'], [1, 'petals']],
    turn: [[0, 0], [0.32, 0], [0.68, 90], [1, 90]],
    core: [[0, CORE], [0.3, 3.2], [0.5, 2.4], [0.7, 3.2], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.08, PETAL_STROKE], [0.3, ARC_STROKE], [0.7, ARC_STROKE], [0.92, PETAL_STROKE], [1, PETAL_STROKE]],
  },
  rombo: {
    seconds: 1.8,
    shape: [[0, 'petals'], [0.08, 'petals'], [0.26, 'dots'], [0.44, 'diamond'], [0.64, 'diamond'], [0.8, 'dots'], [0.94, 'bloom'], [1, 'petals']],
    turn: [[0, 0], [0.4, 0], [0.68, -180], [1, -180]],
    core: [[0, CORE], [0.44, 0], [0.64, 0], [0.86, 2.7], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.08, PETAL_STROKE], [0.26, DOT_STROKE], [0.44, ARC_STROKE], [0.64, ARC_STROKE], [0.8, DOT_STROKE], [0.94, PETAL_STROKE], [1, PETAL_STROKE]],
  },
  anillo: {
    seconds: 1.7,
    shape: [[0, 'petals'], [0.18, 'dots'], [0.46, 'ring'], [0.58, 'ring'], [0.82, 'dots'], [0.94, 'bloom'], [1, 'petals']],
    turn: [[0, 0], [0.16, 0], [0.84, 180], [1, 180]],
    core: [[0, CORE], [0.46, 3.6], [0.58, 3.6], [0.82, 1.6], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.18, DOT_STROKE], [0.46, 2.4], [0.58, 2.4], [0.82, DOT_STROKE], [0.94, PETAL_STROKE], [1, PETAL_STROKE]],
    hollow: [0.18, 0.82],
  },
  flor: {
    seconds: 1.8,
    shape: [[0, 'petals'], [0.14, 'buds'], [0.46, 'flower'], [0.6, 'flower'], [0.84, 'buds'], [0.94, 'bloom'], [1, 'petals']],
    turn: [[0, 0], [0.14, 0], [0.5, 45], [0.84, 90], [1, 90]],
    core: [[0, CORE], [0.14, 1.4], [0.46, 1.4], [0.84, 1.4], [1, CORE]],
  },
  estallido: {
    seconds: 1.6,
    shape: [[0, 'petals'], [0.1, 'buds'], [0.34, 'flung'], [0.36, 'seeds'], [0.56, 'seeds'], [0.86, 'bloom'], [1, 'petals']],
    turn: [[0, 0], [0.36, 0], [0.86, 90], [1, 90]],
    core: [[0, CORE], [0.1, 3], [0.34, 2], [0.56, 3.4], [0.86, 1.8], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.1, PETAL_STROKE], [0.34, 0], [0.36, 0], [0.56, 2], [0.86, PETAL_STROKE], [1, PETAL_STROKE]],
  },
  pendulo: {
    seconds: 1.7,
    shape: [[0, 'petals'], [0.2, 'bloom'], [0.5, 'bloom'], [0.8, 'petals'], [1, 'petals']],
    turn: [[0, 0], [0.18, -40], [0.42, 32], [0.64, -18], [0.82, 8], [1, 0]],
  },
  fila: {
    seconds: 2.2,
    shape: [[0, 'petals'], [0.06, 'petals'], [0.22, 'row'], [0.32, 'rowA'], [0.42, 'rowB'], [0.52, 'rowC'], [0.62, 'rowD'], [0.74, 'row'], [0.92, 'bloom'], [1, 'petals']],
    core: [[0, CORE], [0.18, 0], [0.76, 0], [0.92, 2.7], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.06, PETAL_STROKE], [0.22, DOT_STROKE], [0.74, DOT_STROKE], [0.92, PETAL_STROKE], [1, PETAL_STROKE]],
    upright: true,
  },
  barras: {
    seconds: 2.1,
    shape: [[0, 'petals'], [0.06, 'petals'], [0.2, 'row'], [0.34, 'barsA'], [0.46, 'barsB'], [0.58, 'barsC'], [0.7, 'barsA'], [0.8, 'row'], [0.94, 'bloom'], [1, 'petals']],
    core: [[0, CORE], [0.18, 0], [0.8, 0], [0.94, 2.7], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.06, PETAL_STROKE], [0.2, ARC_STROKE], [0.8, ARC_STROKE], [0.94, PETAL_STROKE], [1, PETAL_STROKE]],
    upright: true,
  },
  infinito: {
    seconds: 2.2,
    shape: [[0, 'petals'], [0.06, 'petals'], [0.2, 'dots'], [0.4, 'infinity'], [0.64, 'infinity'], [0.82, 'dots'], [0.94, 'bloom'], [1, 'petals']],
    turn: [[0, 0], [0.38, 0], [0.68, 180], [1, 180]],
    core: [[0, CORE], [0.36, 0], [0.68, 0], [0.86, 2.7], [1, CORE]],
    stroke: [[0, PETAL_STROKE], [0.06, PETAL_STROKE], [0.2, DOT_STROKE], [0.4, 2.6], [0.64, 2.6], [0.82, DOT_STROKE], [0.94, PETAL_STROKE], [1, PETAL_STROKE]],
    hollow: [0.2, 0.82],
  },
};
for (const [id, { name, pose, ...line }] of Object.entries(packed('loaders'))) TIMELINES[id] = line;

/**
 * Lo que se puede elegir. `auto` encadena cargas al azar y `tarea` cambia según lo que hace el agente (client.css);
 * las demás son fijas y `motion` es la de `logoBody`.
 */
export const LOADERS = Object.freeze({
  auto: { name: 'Al azar' },
  tarea: { name: 'Según la tarea' },
  orbita: { name: 'Órbita', motion: 'quick' },
  letra: { name: 'Letra C', motion: 'full' },
  relevo: { name: 'Relevo', motion: 'relevo' },
  latido: { name: 'Latido', motion: 'latido' },
  molino: { name: 'Molino', motion: 'molino' },
  cruce: { name: 'Cruce', motion: 'cruce' },
  espiral: { name: 'Espiral', motion: 'espiral' },
  marco: { name: 'Marco', motion: 'marco' },
  rombo: { name: 'Rombo', motion: 'rombo' },
  anillo: { name: 'Anillo', motion: 'anillo' },
  flor: { name: 'Flor', motion: 'flor' },
  estallido: { name: 'Estallido', motion: 'estallido' },
  pendulo: { name: 'Péndulo', motion: 'pendulo' },
  fila: { name: 'Fila', motion: 'fila' },
  barras: { name: 'Barras', motion: 'barras' },
  infinito: { name: 'Infinito', motion: 'infinito' },
  ...Object.fromEntries(Object.entries(packed('loaders')).map(([id, { name }]) => [id, { name, motion: id }])),
});

/** Animaciones propias de cada herramienta mientras corre: `{ name, body, still, prefix? }` por nombre. */
export const TOOL_ANIMATIONS = Object.freeze(packed('tools'));

const PLAYS = {
  still: [],
  quick: [['quick', {}]],
  full: [['full', {}]],
  intro: [['intro', { once: true }]],
};
for (const { motion } of Object.values(LOADERS)) if (motion) PLAYS[motion] ??= [[motion, {}]];

// El relevo va a favor del reloj: arriba, derecha, abajo, izquierda.
const RELAY_ORDER = [0, 3, 2, 1];
/** Los fotogramas de un pétalo dentro del relevo: quieto, su turno y quieto otra vez. */
function relayed(frames, line, i) {
  const start = RELAY_ORDER[i] * line.relay;
  const own = frames.map(([time, value]) => [round(time + start), value]);
  return [...(start > 0 ? [[0, frames[0][1]]] : []), ...own, ...(own.at(-1)[0] < 1 ? [[1, frames[0][1]]] : [])];
}

/**
 * Contenido del `<svg viewBox="0 0 24 24">`.
 * @param {string} motion 'still', 'intro' o la `motion` de una carga
 */
export function logoBody(motion = 'still') {
  const plays = PLAYS[motion].map(([name, clock]) => [TIMELINES[name], { seconds: TIMELINES[name].seconds, ...clock }]);
  const each = (render) => plays.map(([line, clock]) => render(line, clock) || '').join('');
  const path = (i, extra = '') => {
    const shape = each((line, clock) => {
      const frames = line.shape.map(([t, name]) => [t, SHAPES[name][i]]);
      if (!line.relay) return animate('d', frames, clock);
      return animate('d', relayed(frames, line, i), clock) + animate('stroke-width', relayed(line.stroke, line, i), clock);
    });
    return `<path d='${SHAPES.petals[i]}'${extra ? ` opacity='0'` : ''}>${shape}${extra}</path>`;
  };
  const merge = plays.find(([line]) => line.merge);
  const extras = merge ? [4, 5].map((i) => path(i, discrete('opacity', [[0, 1], [merge[0].merge, 0]], merge[1]))).join('') : '';
  const turn = each((line, clock) => line.turn && animate('transform', line.turn.map(([t, degrees]) => [t, `${degrees} ${CENTER} ${CENTER}`]), clock, " type='rotate'"));
  const stroke = each((line, clock) => (line.stroke && !line.relay ? animate('stroke-width', line.stroke, clock) : '')
    + (line.hollow ? discrete('fill-opacity', [[0, 1], [line.hollow[0], 0], [line.hollow[1], 1]], clock) : ''));
  const core = each((line, clock) => line.core && animate('r', line.core, clock));
  return `<g fill='currentColor' stroke='currentColor' stroke-width='${PETAL_STROKE}' stroke-linecap='round' stroke-linejoin='round'>${ANGLES.map((_, i) => path(i)).join('')}${extras}${turn}${stroke}</g><circle cx='${CENTER}' cy='${CENTER}' r='${CORE}' fill='currentColor'>${core}</circle>`;
}

// El instante que distingue a cada carga cuando está quieta (la lista de Ajustes → Aspecto).
const POSES = {
  quick: { shape: 'comets', stroke: ARC_STROKE, core: 1.5 },
  full: { shape: 'letter', stroke: ARC_STROKE, core: 0 },
  relevo: { shape: 'petals', dot: 3, core: CORE },
  latido: { shape: 'buds', stroke: PETAL_STROKE, core: 3 },
  molino: { shape: 'bloom', stroke: PETAL_STROKE, core: CORE, turn: 45 },
  cruce: { shape: 'dots', stroke: DOT_STROKE, core: 3.4 },
  espiral: { shape: 'spiral', stroke: 2.4, core: 0.6, hollow: true },
  marco: { shape: 'frame', stroke: ARC_STROKE, core: 3.2 },
  rombo: { shape: 'diamond', stroke: ARC_STROKE, core: 0 },
  anillo: { shape: 'ring', stroke: 2.4, core: 3.6, hollow: true },
  flor: { shape: 'flower', stroke: PETAL_STROKE, core: 1.4, turn: 45 },
  estallido: { shape: 'flung', stroke: 1.6, core: 3.4 },
  pendulo: { shape: 'bloom', stroke: PETAL_STROKE, core: CORE, turn: -20 },
  fila: { shape: 'rowB', stroke: DOT_STROKE, core: 0 },
  barras: { shape: 'barsA', stroke: ARC_STROKE, core: 0 },
  infinito: { shape: 'infinity', stroke: 2.6, core: 0, hollow: true },
  // Cada pétalo en una forma distinta.
  auto: { shapes: ['petals', 'dots', 'comets', 'buds'], strokes: [PETAL_STROKE, DOT_STROKE, ARC_STROKE, PETAL_STROKE], core: CORE },
  ...Object.fromEntries(Object.entries(packed('loaders')).map(([id, { pose }]) => [id, pose])),
};

/** Una carga detenida en su instante propio. */
export function logoPose(motion) {
  const { shape, shapes, strokes, stroke, core, turn = 0, dot: dotted, hollow = stroke === ARC_STROKE } = POSES[motion];
  const paths = ANGLES.map((_, i) => {
    if (i === dotted) return `<path d='${SHAPES.dots[i]}' stroke-width='${DOT_STROKE}'/>`;
    if (shapes) return `<path d='${SHAPES[shapes[i]][i]}' stroke-width='${strokes[i]}'${shapes[i] === 'comets' ? " fill='none'" : ''}/>`;
    return `<path d='${SHAPES[shape][i]}'/>`;
  }).join('');
  const filled = !hollow;
  return `<g fill='${filled ? 'currentColor' : 'none'}' stroke='currentColor' stroke-width='${stroke ?? PETAL_STROKE}' stroke-linecap='round' stroke-linejoin='round'${turn ? ` transform='rotate(${turn} ${CENTER} ${CENTER})'` : ''}>${paths}</g><circle cx='${CENTER}' cy='${CENTER}' r='${core}' fill='currentColor'/>`;
}

/** SVG completo, para incrustar. Decorativo: el nombre o el estado van siempre en texto al lado. */
export function logoSvg(motion = 'still', attributes = "aria-hidden='true' focusable='false'") {
  return `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' ${attributes}>${logoBody(motion)}</svg>`;
}

/** El mismo SVG como `url(...)` para `mask`: el color lo pone el tema con `background`. */
export function logoMask(motion = 'still') {
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' color='#000'>${logoBody(motion)}</svg>`;
  return `url("data:image/svg+xml,${svg.replaceAll('#', '%23').replaceAll('<', '%3C').replaceAll('>', '%3E')}")`;
}

/** Un SVG suelto como `url(...)` para `mask`. */
const maskUrl = (body) => `url("data:image/svg+xml,${`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' color='#000'>${body}</svg>`.replaceAll('#', '%23').replaceAll('<', '%3C').replaceAll('>', '%3E')}")`;

/**
 * Reglas que le ponen a cada herramienta en curso su propia animación («Al azar» y «Según la tarea»; una
 * carga fija elegida por la persona manda). Con movimiento reducido queda el mismo dibujo quieto.
 */
export function toolAnimationCss() {
  // Solo cambian las variables de carga de la fila: el indicador sigue siendo el mismo selector de siempre,
  // así que no hay decenas de reglas que comprobar contra cada elemento. `[data-tool]` repetido le gana a
  // «Según la tarea» y a «Al azar».
  const scope = ':root:is([data-cldesh-carga="auto"],[data-cldesh-carga="tarea"])';
  const rules = (key, declare) => Object.entries(TOOL_ANIMATIONS).map(([name, { prefix, [key]: art }]) =>
    `  [data-tool][data-tool${prefix ? '^' : ''}="${name}"][data-state="running"]{${declare(maskUrl(art))}}`);
  return [
    `${scope}{`, ...rules('body', (url) => `--cldesh-mark-quick:${url};--cldesh-mark-full:var(--cldesh-mark-quick)`), '}',
    // Con movimiento reducido el indicador usa `--cldesh-mark` (quieto): ahí va el dibujo detenido.
    '@media (prefers-reduced-motion:reduce){', `${scope}{`, ...rules('still', (url) => `--cldesh-mark:${url}`), '}', '}',
  ].join('\n');
}

/** Las cargas que se encadenan al azar, con lo que `randomLogo` necesita de cada una. */
export const RANDOM_LOADERS = Object.values(LOADERS).filter(({ motion }) => motion).map(({ motion }) => ({
  body: logoBody(motion),
  seconds: TIMELINES[motion].seconds,
  // La letra, la fila y las barras se leen en un solo sentido.
  upright: motion === 'full' || TIMELINES[motion].upright === true,
}));

/**
 * Cargas en un orden cualquiera, sin repetir la anterior; cada una con velocidad, giro y sentido al azar. Al
 * terminar, la serie vuelve a empezar. No usa nada de afuera: `build-logo.mjs` la copia tal cual al cliente y a la
 * página del lanzador.
 * @returns {{ body: string, seconds: number }} contenido del `<svg viewBox="0 0 24 24">` y cuánto dura la serie
 */
export function randomLogo(loaders, { random = Math.random, plays = 12, intro } = {}) {
  // El nombre es propio de cada serie: en una página, dos <svg> con el mismo id se sincronizarían entre sí.
  const clock = `z${Math.floor(random() * 1e9).toString(36)}`;
  const two = (value) => Number(value.toFixed(2));
  let at = 0;
  let last;
  let groups = '';
  for (let i = 0; i < plays; i += 1) {
    const options = loaders.length > 1 ? loaders.filter((loader) => loader !== last) : loaders;
    last = options[Math.floor(random() * options.length)];
    const pace = 0.85 + random() * 0.4;
    const seconds = two(last.seconds * pace);
    const begin = `begin='${clock}.begin+${two(at)}s'`;
    const body = last.body.replace(/dur='([\d.]+)s' repeatCount='indefinite'/g, `dur='${seconds}s' ${begin}`);
    const quarter = Math.floor(random() * 4) * 90;
    const mirror = random() < 0.5 ? 'translate(24 0) scale(-1 1) ' : '';
    const place = last.upright ? '' : ` transform='${mirror}rotate(${quarter} 12 12)'`;
    groups += `<g display='none'${place}><set attributeName='display' to='inline' ${begin} dur='${seconds}s'/>${body}</g>`;
    at += seconds;
  }
  const seconds = two(at);
  const start = intro ? intro.seconds : 0;
  const opening = intro ? `<g>${intro.body}<set attributeName='display' to='none' begin='${start}s' fill='freeze'/></g>` : '';
  return { body: `${opening}<g><animate id='${clock}' attributeName='opacity' values='1;1' begin='${start}s;${clock}.end' dur='${seconds}s'/>${groups}</g>`, seconds: two(start + seconds) };
}

/** La entrada y después la carga elegida; al azar, si no es una fija. */
export function openingLogo(loader = 'auto', options = {}) {
  const motion = LOADERS[loader]?.motion;
  const loaders = motion ? [{ body: logoBody(motion), seconds: TIMELINES[motion].seconds, upright: true }] : RANDOM_LOADERS;
  return randomLogo(loaders, { ...options, intro: { body: logoBody('intro'), seconds: TIMELINES.intro.seconds } }).body;
}
