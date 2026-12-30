// Paquete 1: cargas de cielo y órbitas, y animaciones de las herramientas de archivos y árboles de trabajo.

export default function pack(kit) {
  const { CENTER, PETAL_STROKE, CORE, round, at, cubic, straight, arc, drop, four, point } = kit;
  const HALF = Math.SQRT1_2;
  const rad = (degrees) => (degrees * Math.PI) / 180;
  const xy = (x, y) => [round(x), round(y)];

  /** Arco de elipse inclinada, con centro en (12,12) salvo que se pida otra x, como una sola cúbica. */
  function oval(rx, ry, from, to, tilt = 0, cx = CENTER) {
    const handle = (4 / 3) * Math.tan(rad(to - from) / 4);
    const [a, b, t] = [rad(from), rad(to), rad(tilt)];
    const place = (x, y) => xy(cx + x * Math.cos(t) - y * Math.sin(t), CENTER + x * Math.sin(t) + y * Math.cos(t));
    const [x0, y0, x3, y3] = [rx * Math.cos(a), ry * Math.sin(a), rx * Math.cos(b), ry * Math.sin(b)];
    return cubic([
      place(x0, y0),
      place(x0 - handle * rx * Math.sin(a), y0 + handle * ry * Math.cos(a)),
      place(x3 + handle * rx * Math.sin(b), y3 - handle * ry * Math.cos(b)),
      place(x3, y3),
    ]);
  }

  // Saturno: el anillo pasa por detrás (arco de arriba, escondido en el planeta) y por delante (arco de abajo).
  const ring = (back, front) => four([
    oval(10.4, back, 180, 270), oval(10.4, front, 90, 180), oval(10.4, front, 0, 90), oval(10.4, back, 270, 360),
  ]);

  /** Medio disco (o media vuelta) de arriba abajo, con centro en cualquier punto; `side` es 1 o -1. */
  const half = (x, y, r, side) => cubic([
    xy(x, y - r), xy(x + (side * r * 4) / 3, y - r), xy(x + (side * r * 4) / 3, y + r), xy(x, y + r),
  ]);

  // Fases: arcos de polo a polo; `w` es cuánto se abomba cada uno hacia la derecha (o la izquierda).
  const meridian = (w, r = 8.4, cx = CENTER) => cubic([
    xy(cx, CENTER - r), xy(cx + (w * 4) / 3, CENTER - r), xy(cx + (w * 4) / 3, CENTER + r), xy(cx, CENTER + r),
  ]);
  const phase = (up, left, down, right) => four([meridian(up), meridian(left), meridian(down), meridian(right)]);

  // Eclipse: lo que se ve del sol (radio 8) cuando la luna está `dx` a la derecha: borde del sol y borde de la luna.
  const bitten = (dx) => {
    const cut = (Math.acos(dx / 16) * 180) / Math.PI;
    return [oval(8, 8, 180, 360 - cut), oval(8, 8, cut, 180), oval(8, 8, 180 - cut, 180, 0, CENTER + dx), oval(8, 8, 180, 180 + cut, 0, CENTER + dx)];
  };
  // El mismo trazo del otro lado, recorrido en el mismo sentido para que no se retuerza al pasar.
  const flip = (d) => {
    const n = d.match(/-?[\d.]+/gu).map(Number);
    return cubic([0, 2, 4, 6].map((i) => xy(24 - n[i], n[i + 1])).reverse());
  };
  const eclipse = ([top, bottom, limbLow, limbHigh]) => four([top, bottom, limbLow, limbHigh]);
  const corona = four([
    oval(5.8, 5.8, 180, 360),
    oval(5.8, 5.8, 0, 180),
    cubic([at(5.8, 118), at(11.5, 120), at(11.5, 172), at(5.8, 174)]),
    cubic([at(5.8, -62), at(11.5, -60), at(11.5, -8), at(5.8, -6)]),
  ]);

  // Cometa: una cabeza redonda con dos estelas pegadas que quedan atrás.
  const comet = (top, bottom) => four([
    straight([13, 1.9], top), half(13.75, 5.3, 3.2, -1), straight([11.2, 8.4], bottom), half(13.45, 5.3, 3.2, 1),
  ]);

  // Galaxia: dos brazos en espiral, cada uno en dos tramos.
  const arm = (base, from, to) => {
    const radius = (offset) => 2.8 + (8 / 220) * offset;
    const growth = 8 / rad(220);
    const third = rad(to - from) / 3;
    const end = (offset, sign) => {
      const [r, a] = [radius(offset), rad(base + offset)];
      const [x, y] = [CENTER + r * Math.cos(a), CENTER + r * Math.sin(a)];
      return [xy(x, y), xy(x + sign * third * (growth * Math.cos(a) - r * Math.sin(a)), y + sign * third * (growth * Math.sin(a) + r * Math.cos(a)))];
    };
    const [p0, p1] = end(from, 1);
    const [p3, p2] = end(to, -1);
    return cubic([p0, p1, p2, p3]);
  };

  // Casiopea: la W. La estrella del medio es el centro del logo; las otras cuatro son los pétalos.
  const A = [2.4, 7.4];
  const B = [7, 16.6];
  const C = [12, 12];
  const D = [17, 17.4];
  const E = [21.6, 6.4];
  const star = ([x, y]) => point(x, y);
  const wShape = (lines) => four([
    lines > 1 ? straight(B, C) : star(B),
    lines > 0 ? straight(A, B) : star(A),
    lines > 2 ? straight(D, C) : star(D),
    lines > 3 ? straight(E, D) : star(E),
  ]);

  // Estrellas binarias: dos discos, cada uno hecho de dos mitades.
  const pair = (leftX, leftR, rightX, rightR) => four([
    half(leftX + 0.15, CENTER, leftR, -1), half(leftX - 0.15, CENTER, leftR, 1),
    half(rightX + 0.15, CENTER, rightR, -1), half(rightX - 0.15, CENTER, rightR, 1),
  ]);

  // Puntas afiladas hacia afuera (sol y lucero).
  const spike = (degrees, tip, length, side) => drop(degrees + 180, -tip, length, side);
  const rays = (tip, length, side) => four([315, 225, 135, 45].map((degrees) => spike(degrees, tip, length, side)));
  const glint = (vertical, horizontal) => four([270, 180, 90, 0].map((degrees, i) => {
    const tip = i % 2 ? horizontal : vertical;
    return spike(degrees, tip, (tip * 4) / 3, 8.6);
  }));

  // Estrella fugaz: cae hacia abajo y a la izquierda; `a` va hacia atrás y `b` de costado.
  const shot = (x, y, tail) => {
    const p = (a, b) => xy(x + (a + b) * HALF, y + (b - a) * HALF);
    return four([
      cubic([p(7, 0), p(-3.4, 6.4), p(-3.4, -6.4), p(7, 0)]),
      straight(p(5.4, -4.4), p(5.4 + tail * 0.7, -4.4)),
      straight(p(5.4, 4.4), p(5.4 + tail * 0.7, 4.4)),
      straight(p(8.6, 0), p(8.6 + tail, 0)),
    ]);
  };
  // El impacto: cuatro chispas en aspa.
  const flash = four([-45, -135, 135, 45].map((degrees) => {
    const spot = (r) => xy(7.6 + r * Math.cos(rad(degrees)), 16.4 + r * Math.sin(rad(degrees)));
    return straight(spot(2.8), spot(6));
  }));

  // Púlsar: dos chorros que barren como un faro y los pulsos que salen a los costados.
  const jet = (degrees) => straight(at(5.3, degrees), at(11.2, degrees));
  const pulsar = (radius) => four([jet(-60), arc(188, 232, CENTER, radius), jet(120), arc(8, 52, CENTER, radius)]);

  // Esfera armilar: dos órbitas cruzadas que se abren y se cierran.
  const rings = (first, second) => four([
    oval(10.4, first, 180, 360, -45), oval(10.4, second, 180, 360, 45), oval(10.4, first, 0, 180, -45), oval(10.4, second, 0, 180, 45),
  ]);

  const shapes = {
    p1Aro: ring(2.6, 7),
    p1AroAbierto: ring(3.6, 8.4),
    p1Creciente: phase(7.2, 4.8, 6, 8.4),
    p1Media: phase(5.6, 0, 2.8, 8.4),
    p1Llena: four([2.2, -6.6, -2.2, 6.6].map((w) => meridian(w, 6.6))),
    p1MediaOeste: phase(-2.8, -8.4, -5.6, 0),
    p1Menguante: phase(-6, -8.4, -7.2, -4.8),
    p1Sol: eclipse(bitten(16)),
    p1Mordida: eclipse(bitten(9)),
    p1Filo: eclipse(bitten(3.4)),
    p1Total: corona,
    p1FiloOtro: eclipse(bitten(3.4).map(flip)),
    p1Cometa: comet([3.9, 4.6], [5.6, 10]),
    p1CometaLarga: comet([2.2, 8], [4.6, 12.4]),
    // Arriba, izquierda, abajo, derecha.
    p1Galaxia: four([arm(180, 110, 220), arm(180, 0, 110), arm(0, 110, 220), arm(0, 0, 110)]),
    p1Estrellas: wShape(0),
    p1W1: wShape(1),
    p1W2: wShape(2),
    p1W3: wShape(3),
    p1W4: wShape(4),
    p1Pareja: pair(6.2, 4.2, 18.6, 2.4),
    p1ParejaInversa: pair(5.4, 2.4, 17.8, 4.2),
    p1RayoCorto: rays(9.6, 3, 4.4),
    p1RayoLargo: rays(11.4, 5.8, 5.4),
    p1Vertical: glint(11.2, 5),
    p1Apaisado: glint(5, 11.2),
    p1Pleno: glint(10.4, 10.4),
    p1FugazAlta: shot(13.8, 10.2, 2),
    p1FugazMedia: shot(9.2, 14.8, 8.4),
    p1FugazBaja: shot(7.6, 16.4, 2.4),
    p1Destello: flash,
    p1Pulsar: pulsar(6.2),
    p1PulsarAncho: pulsar(10.2),
    p1Giro: rings(4.4, 4.4),
    p1GiroA: rings(8.8, 2),
    p1GiroB: rings(2, 8.8),
  };

  const S = PETAL_STROKE;
  /** Fotogramas que salen del valor del logo, se quedan en `value` entre `from` y `to` y vuelven. */
  const hold = (rest, value, from, to) => [[0, rest], [from, value], [to, value], [1, rest]];

  const loaders = {
    saturno: {
      name: 'Saturno',
      seconds: 2.6,
      shape: [[0, 'petals'], [0.18, 'p1Aro'], [0.5, 'p1AroAbierto'], [0.82, 'p1Aro'], [1, 'petals']],
      turn: [[0, 0], [0.18, -22], [0.5, 24], [0.82, -22], [1, 0]],
      core: [[0, CORE], [0.18, 5], [0.5, 5.6], [0.82, 5], [1, CORE]],
      stroke: hold(S, 1.8, 0.18, 0.82),
      hollow: [0.1, 0.92],
      pose: { shape: 'p1Aro', stroke: 1.8, core: 5, turn: -22, hollow: true },
    },
    faseslunares: {
      name: 'Fases lunares',
      seconds: 3.2,
      shape: [[0, 'petals'], [0.14, 'p1Creciente'], [0.29, 'p1Media'], [0.45, 'p1Llena'], [0.55, 'p1Llena'], [0.71, 'p1MediaOeste'], [0.86, 'p1Menguante'], [1, 'petals']],
      core: hold(CORE, 0, 0.14, 0.86),
      stroke: [[0, S], [0.14, 2.4], [0.29, 3.3], [0.45, 4.6], [0.55, 4.6], [0.71, 3.3], [0.86, 2.4], [1, S]],
      hollow: [0.08, 0.93],
      pose: { shape: 'p1Creciente', stroke: 2.4, core: 0, hollow: true },
    },
    eclipse: {
      name: 'Eclipse',
      seconds: 3.4,
      shape: [[0, 'petals'], [0.13, 'p1Sol'], [0.2, 'p1Sol'], [0.32, 'p1Mordida'], [0.42, 'p1Filo'], [0.52, 'p1Total'], [0.68, 'p1Total'], [0.78, 'p1FiloOtro'], [0.88, 'p1Sol'], [1, 'petals']],
      core: [[0, CORE], [0.13, 7.5], [0.2, 7.5], [0.32, 0], [0.78, 0], [0.88, 7.5], [1, CORE]],
      stroke: hold(S, 2.1, 0.13, 0.88),
      hollow: [0.08, 0.94],
      pose: { shape: 'p1Total', stroke: 2.1, core: 0, hollow: true },
    },
    cometa: {
      name: 'Cometa',
      seconds: 2.2,
      shape: [[0, 'petals'], [0.18, 'p1Cometa'], [0.5, 'p1CometaLarga'], [0.82, 'p1Cometa'], [1, 'petals']],
      turn: [[0, 0], [0.1, 0], [0.9, 360], [1, 360]],
      core: hold(CORE, 1.2, 0.2, 0.8),
      stroke: hold(S, 1.8, 0.18, 0.82),
      pose: { shape: 'p1Cometa', stroke: 1.8, core: 1.2, hollow: false },
    },
    galaxia: {
      name: 'Galaxia',
      seconds: 2.6,
      shape: [[0, 'petals'], [0.2, 'p1Galaxia'], [0.8, 'p1Galaxia'], [1, 'petals']],
      turn: [[0, 0], [0.08, 0], [0.92, -360], [1, -360]],
      core: hold(CORE, 3.1, 0.2, 0.8),
      stroke: hold(S, 2.1, 0.2, 0.8),
      hollow: [0.1, 0.9],
      pose: { shape: 'p1Galaxia', stroke: 2.1, core: 3.1, hollow: true },
    },
    casiopea: {
      name: 'Casiopea',
      seconds: 3,
      shape: [[0, 'petals'], [0.14, 'p1Estrellas'], [0.22, 'p1Estrellas'], [0.33, 'p1W1'], [0.43, 'p1W2'], [0.53, 'p1W3'], [0.63, 'p1W4'], [0.78, 'p1W4'], [0.88, 'p1Estrellas'], [1, 'petals']],
      core: hold(CORE, 2.3, 0.14, 0.88),
      stroke: [[0, S], [0.14, 4.2], [0.22, 4.2], [0.33, 2.2], [0.78, 2.2], [0.88, 4.2], [1, S]],
      hollow: [0.14, 0.88],
      pose: { shape: 'p1W4', stroke: 2.2, core: 2.3, hollow: true },
    },
    binaria: {
      name: 'Estrellas binarias',
      seconds: 2.4,
      shape: [[0, 'petals'], [0.18, 'p1Pareja'], [0.5, 'p1ParejaInversa'], [0.82, 'p1Pareja'], [1, 'petals']],
      turn: [[0, 0], [0.1, 0], [0.9, 360], [1, 360]],
      core: hold(CORE, 0.9, 0.18, 0.82),
      pose: { shape: 'p1Pareja', stroke: S, core: 0.9, turn: -30, hollow: false },
    },
    solradiante: {
      name: 'Sol radiante',
      seconds: 2,
      shape: [[0, 'petals'], [0.18, 'p1RayoCorto'], [0.38, 'p1RayoLargo'], [0.57, 'p1RayoCorto'], [0.76, 'p1RayoLargo'], [1, 'petals']],
      turn: [[0, 0], [0.18, 0], [0.57, 45], [0.86, 90], [1, 90]],
      core: [[0, CORE], [0.18, 5.2], [0.38, 4.2], [0.57, 5.2], [0.76, 4.2], [1, CORE]],
      pose: { shape: 'p1RayoLargo', stroke: S, core: 4.4, hollow: false },
    },
    estrellafugaz: {
      name: 'Estrella fugaz',
      seconds: 2.1,
      shape: [[0, 'petals'], [0.2, 'p1FugazAlta'], [0.46, 'p1FugazMedia'], [0.62, 'p1FugazBaja'], [0.76, 'p1Destello'], [1, 'petals']],
      core: hold(CORE, 0, 0.2, 0.76),
      stroke: hold(S, 2.2, 0.2, 0.76),
      pose: { shape: 'p1FugazMedia', stroke: 2.2, core: 0, hollow: false },
    },
    pulsar: {
      name: 'Púlsar',
      seconds: 1.8,
      shape: [[0, 'petals'], [0.18, 'p1Pulsar'], [0.5, 'p1PulsarAncho'], [0.82, 'p1Pulsar'], [1, 'petals']],
      turn: [[0, 0], [0.1, 0], [0.9, 360], [1, 360]],
      core: [[0, CORE], [0.18, 3.4], [0.5, 2.6], [0.82, 3.4], [1, CORE]],
      stroke: hold(S, 2.3, 0.18, 0.82),
      hollow: [0.1, 0.9],
      pose: { shape: 'p1Pulsar', stroke: 2.3, core: 3.4, hollow: true },
    },
    armilar: {
      name: 'Esfera armilar',
      seconds: 3,
      shape: [[0, 'petals'], [0.14, 'p1Giro'], [0.32, 'p1GiroA'], [0.5, 'p1Giro'], [0.68, 'p1GiroB'], [0.86, 'p1Giro'], [1, 'petals']],
      core: hold(CORE, 2.4, 0.14, 0.86),
      stroke: hold(S, 1.6, 0.14, 0.86),
      hollow: [0.08, 0.92],
      pose: { shape: 'p1Giro', stroke: 1.6, core: 2.4, hollow: true },
    },
    lucero: {
      name: 'Lucero',
      seconds: 2.2,
      shape: [[0, 'petals'], [0.18, 'p1Vertical'], [0.38, 'p1Apaisado'], [0.58, 'p1Vertical'], [0.76, 'p1Pleno'], [1, 'petals']],
      turn: [[0, 0], [0.58, 0], [0.8, 90], [1, 90]],
      core: hold(CORE, 2.6, 0.18, 0.76),
      stroke: hold(S, 0.8, 0.18, 0.76),
      pose: { shape: 'p1Vertical', stroke: 0.8, core: 2.6, hollow: false },
    },
  };

  // Herramientas: dibujo de línea; solo cuenta la opacidad porque se usa como máscara.
  const icon = (inner) => `<g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'>${inner}</g>`;
  const solid = "fill='currentColor'";
  const loopFor = (seconds) => `dur='${seconds}s' repeatCount='indefinite'`;
  const anim = (attribute, values, keyTimes, seconds) =>
    `<animate attributeName='${attribute}' values='${values}' keyTimes='${keyTimes}' ${loopFor(seconds)}/>`;
  const move = (type, values, keyTimes, seconds) =>
    `<animateTransform attributeName='transform' type='${type}' values='${values}' keyTimes='${keyTimes}' ${loopFor(seconds)}/>`;

  // Leer: un libro abierto que pasa la página.
  const book = `<path d='M12 6.5C10 5 7 4.5 2.5 5v13.5c4.500-.5 7.500 0 9.500 1.500 2-1.500 5-2 9.500-1.500V5c-4.500-.5-7.500 0-9.500 1.500zM12 6.500V20'/>`;
  const PAGES = [
    'M12 6.5C14 5 17 4.500 21.500 5L21.500 18.500C17 18 14 18.500 12 20Z',
    'M12 6.5C13 4 14.500 2.500 17 2L17 15.500C14.500 16 13 18 12 20Z',
    'M12 6.5C11 4 9.500 2.500 7 2L7 15.500C9.500 16 11 18 12 20Z',
    'M12 6.5C10 5 7 4.500 2.500 5L2.500 18.500C7 18 10 18.500 12 20Z',
  ];
  // Ver imagen: un cuadro en el que sale el sol detrás de la montaña.
  const picture = `<rect x='2.5' y='4' width='19' height='16' rx='2.5'/><path ${solid} d='M4 19l5-6.500 4 4.500 2.500-2.500 4.500 4.500z'/>`;
  // Escribir: un lápiz que avanza y deja la línea.
  const pencil = `<path ${solid} d='M3 18l1.2-4 8.300-8.300 2.800 2.800-8.300 8.300z'/><path ${solid} d='M14.300 3.900l1-1 2.800 2.800-1 1z'/>`;
  // Editar: un cursor de texto que selecciona y reemplaza.
  const beam = `<path d='M12.800 4h4.400M15 4v16M12.800 20h4.400M19.500 12h2'/>`;
  // Editar varios: en tres renglones de un cambio, cada «menos» se vuelve «más» y el texto se reescribe.
  const SPOTS = [[5, 10], [12, 7], [19, 9]];
  const bar = ([y]) => `M2.500 ${y}h5`;
  const rewrite = ([y, width], i) => {
    const at0 = round(0.06 + i * 0.24);
    const times = `0;${at0};${round(at0 + 0.01)};${round(at0 + 0.24)};1`;
    return `<path d='M11.500 ${y}h${width}' stroke-width='2.2' stroke-dasharray='${width} 14'>${anim('stroke-dashoffset', `0;0;${width};0;0`, times, 1.8)}</path>`
      + `<path d='M5 ${y - 2.6}v5.200'>${anim('d', `M5 ${y - 2.6}v5.200;M5 ${y - 2.6}v5.200;M5 ${y}v0;M5 ${y - 2.6}v5.200;M5 ${y - 2.6}v5.200`, times, 1.8)}</path><path d='${bar([y])}'/>`;
  };
  const changed = SPOTS.map(([y, width]) => `${bar([y])}M5 ${y - 2.6}v5.200M11.500 ${y}h${width}`).join('');
  // Parche: una curita que baja y queda pegada.
  const plaster = `<g transform='rotate(-45 12 12)'><rect x='3' y='8' width='18' height='8' rx='4'/><path d='M8.800 8v8M15.200 8v8'/><path stroke-width='1.6' d='M11 11h.01M13 13h.01M13 11h.01M11 13h.01'/></g>`;
  const ticks = 'M2.500 7l2.500 1M7 2.500l1 2.500M21.500 17l-2.500-1M17 21.500l-1-2.500';
  // Cuaderno: espiral a la izquierda y la celda activa que baja.
  const notebook = `<rect x='6' y='2.5' width='15' height='19' rx='2'/><path d='M3 7h5M3 12h5M3 17h5'/>`;
  // Buscar archivos: una carpeta y el comodín que gira.
  const folder = `<path d='M8.500 19H4a1.500 1.500 0 01-1.500-1.500V5.500A1.500 1.500 0 014 4h4.500l2.500 3h8a1.500 1.500 0 011.500 1.500V9'/>`;
  const wildcard = `<path stroke-width='2.3' d='M16 11v10M11.700 13.500l8.600 5M11.700 18.500l8.600-5'/>`;
  // Buscar texto: una lupa que recorre los renglones.
  const rows = `<path opacity='.4' d='M3 4h18M3 9.500h18M3 15h18M3 20.500h18'/>`;
  const lens = `<circle cx='8.5' cy='8.5' r='4.8' stroke-width='2.2'/><path stroke-width='2.8' d='M12.200 12.200l2.800 2.800'/>`;
  // Presentar: se abre el telón.
  const CURTAIN_LEFT = ['M3 4L10.800 4C10.800 10 10.800 15 10.800 21Q7 17.500 3 21Z', 'M3 4L8 4C7.500 9 3.500 12 5.500 21Q4.200 19.500 3 21Z'];
  const CURTAIN_RIGHT = ['M21 4L13.200 4C13.200 10 13.200 15 13.200 21Q17 17.500 21 21Z', 'M21 4L16 4C16.500 9 20.500 12 18.500 21Q19.800 19.500 21 21Z'];
  const sparkle = 'M12 7.500l1.300 3.700 3.700 1.300-3.700 1.300L12 17.500l-1.300-3.700L7 12.500l3.700-1.300z';
  const curtain = (d, frames) => `<path ${solid} d='${d[0]}'>${frames ? anim('d', `${d[0]};${d[0]};${d[1]};${d[1]};${d[0]}`, '0;.1;.4;.8;1', 2.2) : ''}</path>`;
  // Árbol de trabajo: nace una rama.
  const trunk = `<path d='M6 7v10'/><circle ${solid} cx='6' cy='5' r='2.2'/><circle ${solid} cx='6' cy='19' r='2.2'/>`;
  const branch = 'M6 16C6 10.500 17 14 17 8';
  // Salir: una flecha que cruza la puerta hacia afuera.
  const door = `<path d='M12.500 8V5A1.500 1.500 0 0011 3.500H4.500A1.500 1.500 0 003 5v14a1.500 1.500 0 001.500 1.500H11a1.500 1.500 0 001.500-1.500v-3'/>`;
  const arrow = `<path stroke-width='2.2' d='M8 12h11.500M15.500 8l4 4-4 4'/>`;

  const tools = {
    read: {
      name: 'Leer',
      body: icon(`${book}<path ${solid} fill-opacity='.55' d='${PAGES[0]}'>${anim('d', `${PAGES[0]};${PAGES[0]};${PAGES[1]};${PAGES[2]};${PAGES[3]};${PAGES[3]}`, '0;.15;.4;.6;.85;1', 1.5)}</path>`),
      still: icon(`${book}<path d='M5.500 9.500h3.500M5.500 13.500h3.500M15 9.500h3.500M15 13.500h3.500'/>`),
    },
    read_image: {
      name: 'Ver imagen',
      body: icon(`${picture}<circle ${solid} stroke='none' cx='16' cy='15' r='2.6'>${anim('cy', '15.5;8.5;8.5;15.5', '0;.45;.8;1', 2)}</circle>`),
      still: icon(`${picture}<circle ${solid} stroke='none' cx='16' cy='8.5' r='2.6'/>`),
    },
    write: {
      name: 'Escribir',
      body: icon(`<path d='M3 21.500h17' stroke-dasharray='17 20' stroke-dashoffset='17'>${anim('stroke-dashoffset', '17;0;0', '0;.75;1', 1.6)}</path><g>${move('translate', '0 0;1.5 -2;2.5 0;4 -2;5 0;0 0', '0;.15;.3;.52;.75;1', 1.6)}${pencil}</g>`),
      still: icon(`<path d='M3 21.500h17'/>${pencil}`),
    },
    edit: {
      name: 'Editar',
      body: icon(`${beam}<path d='M2.500 12h8.500'>${anim('opacity', '1;0;0', '0;.5;1', 1.8).replace('/>', " calcMode='discrete'/>")}</path><path opacity='0' d='M2.500 12h2.500M8 12h3'>${anim('opacity', '0;1;1', '0;.5;1', 1.8).replace('/>', " calcMode='discrete'/>")}</path><rect x='12' y='7.5' width='0' height='9' rx='1' ${solid} stroke='none'>${anim('x', '12;2;2;12;12', '0;.35;.6;.8;1', 1.8)}${anim('width', '0;10;10;0;0', '0;.35;.6;.8;1', 1.8)}</rect>`),
      still: icon(`${beam}<rect x='2' y='7.5' width='10' height='9' rx='1' ${solid} stroke='none'/>`),
    },
    multi_edit: {
      name: 'Editar en varios puntos',
      body: icon(SPOTS.map(rewrite).join('')),
      still: icon(`<path d='${changed}'/>`),
    },
    apply_patch: {
      name: 'Aplicar parche',
      body: icon(`<g>${move('translate', '0 -3.2;0 0;0 0;0 -3.2', '0;.3;.85;1', 1.5)}${plaster}</g><path opacity='0' d='${ticks}'><animate attributeName='opacity' values='0;1;0' keyTimes='0;.3;.65' calcMode='discrete' ${loopFor(1.5)}/></path>`),
      still: icon(plaster),
    },
    notebook_edit: {
      name: 'Editar cuaderno',
      body: icon(`${notebook}<path opacity='.45' d='M11 8h6.500M11 16h6.500'/><rect x='10.5' y='6' width='7.5' height='4.5' rx='1' ${solid}>${anim('y', '6;6;13.5;13.5;6', '0;.35;.5;.85;1', 1.6)}</rect>`),
      still: icon(`${notebook}<rect x='10.5' y='6' width='7.5' height='4.5' rx='1' ${solid}/><path d='M11 16h6.500'/>`),
    },
    glob: {
      name: 'Buscar archivos',
      body: icon(`${folder}<g>${move('rotate', '0 16 16;180 16 16', '0;1', 1.4)}${wildcard}</g>`),
      still: icon(`${folder}${wildcard}`),
    },
    grep: {
      name: 'Buscar en el texto',
      body: icon(`${rows}<g>${move('translate', '0 0;7.5 0;0.5 6.5;7.5 6.5;0 0', '0;.3;.5;.8;1', 2.2)}${lens}</g>`),
      still: icon(`${rows}<g transform='translate(3 3)'>${lens}</g>`),
    },
    present: {
      name: 'Presentar',
      body: icon(`<path d='M2.500 3.500h19'/>${curtain(CURTAIN_LEFT, true)}${curtain(CURTAIN_RIGHT, true)}<path ${solid} stroke='none' opacity='0' d='${sparkle}'><animate attributeName='opacity' values='0;1;0' keyTimes='0;.3;.85' calcMode='discrete' ${loopFor(2.2)}/></path>`),
      still: icon(`<path d='M2.500 3.500h19'/>${curtain([CURTAIN_LEFT[1]])}${curtain([CURTAIN_RIGHT[1]])}<path ${solid} stroke='none' d='${sparkle}'/>`),
    },
    enter_worktree: {
      name: 'Entrar a un árbol de trabajo',
      body: icon(`${trunk}<path d='${branch}' stroke-width='2' pathLength='10' stroke-dasharray='10 12' stroke-dashoffset='10'>${anim('stroke-dashoffset', '10;0;0', '0;.5;1', 1.6)}</path><circle ${solid} stroke='none' cx='17' cy='7' r='0'>${anim('r', '0;0;4.2;3.2;3.2', '0;.45;.65;.78;1', 1.6)}</circle>`),
      still: icon(`${trunk}<path d='${branch}' stroke-width='2'/><circle ${solid} stroke='none' cx='17' cy='7' r='3.2'/>`),
    },
    exit_worktree: {
      name: 'Salir del árbol de trabajo',
      body: icon(`${door}<g>${move('translate', '-3 0;3 0;3 0', '0;.65;1', 1.3)}<animate attributeName='opacity' values='1;1;0' keyTimes='0;.65;1' ${loopFor(1.3)}/>${arrow}</g>`),
      still: icon(`${door}${arrow}`),
    },
  };

  return { shapes, loaders, tools };
}
