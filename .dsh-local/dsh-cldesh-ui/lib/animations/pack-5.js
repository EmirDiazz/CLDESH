// Paquete 5: cargas de juego y ritmo, y animaciones de Office, Drive, MCP, widgets y paneles.
// Solo geometría y marcado: todo lo demás llega en `kit` (ver `KIT` en ../logo.js).

export default function pack(kit) {
  const { PETAL_STROKE, CORE, round, cubic, straight, four, point } = kit;

  // ---------------------------------------------------------------- Ayudas de dibujo
  const curva = (...puntos) => cubic(puntos.map(([x, y]) => [round(x), round(y)]));
  const linea = (x1, y1, x2, y2) => straight([round(x1), round(y1)], [round(x2), round(y2)]);
  /** Lazo casi redondo: relleno o con borde grueso se ve como una bolita. */
  const bola = (x, y, r) => curva([x - r, y], [x + 1.6 * r, y - 3.4 * r], [x + 1.6 * r, y + 3.4 * r], [x - r, y]);
  const girar = ([x, y], grados, cy = 12) => {
    const a = (grados * Math.PI) / 180;
    return [12 + (x - 12) * Math.cos(a) - (y - cy) * Math.sin(a), cy + (x - 12) * Math.sin(a) + (y - cy) * Math.cos(a)];
  };
  /** La misma curva repetida cada 90°: arriba, izquierda, abajo y derecha. */
  const cuartos = (puntos) => four([0, 270, 180, 90].map((grados) => curva(...puntos.map((p) => girar(p, grados)))));

  // ---------------------------------------------------------------- Formas
  // Pelota: dos medias elipses (arriba y abajo) y la sombra en el piso con los pétalos de los lados.
  const pelota = (cy, rx, ry, sombra) => four([
    curva([12 - rx, cy], [12 - rx, cy - (ry * 4) / 3], [12 + rx, cy - (ry * 4) / 3], [12 + rx, cy]),
    linea(12 - sombra, 21.8, 12, 21.8),
    curva([12 + rx, cy], [12 + rx, cy + (ry * 4) / 3], [12 - rx, cy + (ry * 4) / 3], [12 - rx, cy]),
    linea(12, 21.8, 12 + sombra, 21.8),
  ]);

  // Dado: cuadrado redondeado y caras de cinco, tres y cuatro puntos (el del medio es el centro del logo).
  const dadoMarco = cuartos([[12, 4], [20.6, 4], [20, 3.4], [20, 12]]);
  const dadoCuatro = four([point(16.8, 7.2), point(7.2, 7.2), point(7.2, 16.8), point(16.8, 16.8)]);
  const dadoTres = four([point(17.2, 6.8), point(6.8, 17.2), point(6.8, 17.2), point(17.2, 6.8)]);

  // Malabarista: tres bolas en cascada sobre los hombros; la cabeza es el centro del logo.
  const CASCADA = [[3.6, 17.4], [4.2, 8.6], [15, 3.2], [20.4, 17.4], [19.8, 8.6], [9, 3.2]];
  const hombros = curva([6.8, 22.4], [6.8, 15], [17.2, 15], [17.2, 22.4]);
  const malabar = (paso) => {
    const [a, b, c] = [0, 2, 4].map((i) => bola(...CASCADA[(i + paso) % 6], 1.2));
    return four([b, a, hombros, c]);
  };

  // Dos corcheas unidas: cada palito sube desde su cabeza y dobla hasta el medio, donde forman la barra.
  const corcheas = (ya, yb) => {
    const alto = 12;
    const medio = (ya + yb) / 2 - alto;
    const palito = (x, y) => curva([x, y], [x, y - alto - 1.4], [x, y - alto - 0.5], [13.6, medio]);
    return four([palito(8.6, ya), bola(6.6, ya, 1.7), bola(16.6, yb, 1.7), palito(18.6, yb)]);
  };

  // Bailarín: cabeza, los dos brazos en un trazo y cada pierna con el tronco.
  const bailarin = (cabeza, brazos, izquierda, derecha) => four([bola(...cabeza, 1.2), curva(...brazos), curva(...izquierda), curva(...derecha)]);

  // Yoyó: la mano, el hilo y dos mitades separadas por una ranura que gira.
  const mitad = (cy, giro, lado) => curva(...[[0, 3.6], [4.8, 3.6], [4.8, -3.6], [0, -3.6]]
    .map(([x, y]) => girar([12 + lado * (x + 1.3), cy + lado * y], giro, cy)));
  const yoyo = (cy, giro) => four([linea(12, 2.2, 12, cy - 4.4), mitad(cy, giro, -1), linea(8, 2, 16, 2), mitad(cy, giro, 1)]);

  // Maracas: cabeza en forma de gota y mango, giradas desde la muñeca.
  const maraca = (bx, by, grados) => {
    const a = (grados * Math.PI) / 180;
    const p = (largo, lado) => [bx + largo * Math.cos(a) - lado * Math.sin(a), by + largo * Math.sin(a) + lado * Math.cos(a)];
    return [curva(p(5, 0), p(15.4, 8), p(15.4, -8), p(5, 0)), linea(bx, by, ...p(5, 0))];
  };
  const maracas = ([xi, yi, gi], [xd, yd, gd]) => {
    const [cabezaI, mangoI] = maraca(xi, yi, gi);
    const [cabezaD, mangoD] = maraca(xd, yd, gd);
    return four([cabezaI, mangoI, mangoD, cabezaD]);
  };

  // Subibaja: una bola en cada punta de la tabla y el apoyo en triángulo.
  const subibaja = (grados, izquierda, derecha) => {
    const a = (grados * Math.PI) / 180;
    const punta = (lado) => [12 + lado * 9.6 * Math.cos(a), 16.2 + lado * 9.6 * Math.sin(a)];
    return four([
      bola(...izquierda, 2),
      linea(...punta(-1), ...punta(1)),
      curva([8.4, 22], [12, 15.4], [12, 15.4], [15.6, 22]),
      bola(...derecha, 2),
    ]);
  };

  // Barrilete: las dos mitades del rombo y la cola en dos tramos que ondean.
  const barrilete = (x, onda2) => four([
    curva([x - 0.5, 2.2], [x - 9, 8.4], [x - 9, 8.4], [x - 0.5, 15]),
    curva([12, 15.6], [12 - onda2, 17], [12 - onda2, 18], [12, 19.2]),
    curva([12, 19.2], [12 + onda2, 20.4], [12 + onda2, 21.4], [12, 22.8]),
    curva([x + 0.5, 2.2], [x + 9, 8.4], [x + 9, 8.4], [x + 0.5, 15]),
  ]);
  // Ping-pong: pelota, dos paletas y la mesa.
  const pingpong = (yi, yd, x, y) => four([bola(x, y, 1.3), linea(2.8, yi - 3, 2.8, yi + 3), linea(3, 21.5, 21, 21.5), linea(21.2, yd - 3, 21.2, yd + 3)]);

  // Onda de sonido: cuatro medias ondas seguidas, de izquierda a derecha.
  const onda = (alturas) => {
    const tramo = (i) => {
      const x = 2.6 + 4.7 * i;
      const y = 12 - (alturas[i] * 4) / 3;
      return curva([x, 12], [x + 0.7, y], [x + 4, y], [x + 4.7, 12]);
    };
    return four([tramo(1), tramo(0), tramo(2), tramo(3)]);
  };

  // Trompo: manija, hombros anchos, cono en punta y púa; la franja entre hombros y cono lo marca.
  const trompo = (ancho) => four([
    linea(12, 2.2, 12, 7),
    curva([12 - ancho, 11.4], [12 - ancho, 6.4], [12 + ancho, 6.4], [12 + ancho, 11.4]),
    linea(12, 18.6, 12, 22.8),
    curva([12 - ancho, 13.8], [11.6, 22.4], [12.4, 22.4], [12 + ancho, 13.8]),
  ]);

  const shapes = {
    p5PelotaAlta: pelota(6, 4.2, 4.2, 4),
    p5PelotaCae: pelota(11.4, 3.5, 4.9, 6),
    p5PelotaPlana: pelota(17.6, 6.2, 2.7, 9),
    p5PelotaMedia: pelota(9.4, 4.2, 4.2, 6),
    p5Dado: dadoMarco,
    p5DadoCuatro: dadoCuatro,
    p5DadoTres: dadoTres,
    p5Malabar0: malabar(0),
    p5Malabar1: malabar(1),
    p5Malabar2: malabar(2),
    p5Malabar3: malabar(3),
    p5Malabar4: malabar(4),
    p5Malabar5: malabar(5),
    p5NotasA: corcheas(17, 20),
    p5NotasB: corcheas(20, 17),
    p5BaileArriba: bailarin([12, 3.8], [[4, 4], [6, 14], [18, 14], [20, 4]],
      [[12, 8.6], [12, 16], [10, 14], [7, 21.6]], [[12, 8.6], [12, 16], [14, 14], [17, 21.6]]),
    p5BaileIzq: bailarin([14, 4.4], [[3.6, 4.4], [8, 16], [15, 6], [20.6, 14]],
      [[13, 9], [9.4, 17], [9, 16], [8, 21.6]], [[13, 9], [9.4, 17], [15, 12.6], [20, 17.6]]),
    p5BaileDer: bailarin([10, 4.4], [[3.4, 14], [9, 6], [16, 16], [20.4, 4.4]],
      [[11, 9], [14.6, 17], [9, 12.6], [4, 17.6]], [[11, 9], [14.6, 17], [15, 16], [16, 21.6]]),
    p5YoyoAlto: yoyo(8.4, 0),
    p5YoyoBajo: yoyo(17.6, 0),
    p5YoyoGiroA: yoyo(17.6, 60),
    p5YoyoGiroB: yoyo(17.6, 120),
    p5YoyoGiroC: yoyo(17.6, 180),
    p5YoyoGiroD: yoyo(17.6, 240),
    p5YoyoGiroE: yoyo(17.6, 300),
    p5YoyoGiroF: yoyo(17.6, 360),
    p5MaracasA: maracas([10.2, 20.4, 236], [14.2, 22.4, 284]),
    p5MaracasB: maracas([9.8, 22.4, 256], [13.8, 20.4, 304]),
    p5SubibajaIzq: subibaja(-19, [4, 15.8], [20, 5]),
    p5SubibajaMedio: subibaja(0, [4, 9.6], [20, 9.6]),
    p5SubibajaDer: subibaja(19, [4, 5], [20, 15.8]),
    p5BarrileteIzq: barrilete(10.2, 4.6),
    p5BarrileteDer: barrilete(13.8, -4.6),    p5PingIzq: pingpong(8, 12.5, 7, 8),
    p5PingBote: pingpong(10, 10, 12, 18),
    p5PingDer: pingpong(12.5, 8, 17, 8),
    p5OndaPlana: onda([0, 0, 0, 0]),
    p5OndaA: onda([3, -8, 6, -2.5]),
    p5OndaB: onda([-7, 4, -3.5, 8]),
    p5OndaC: onda([5, -2.5, 8.5, -5]),
    p5TrompoA: trompo(9.6),
    p5TrompoB: trompo(7),
  };

  // ---------------------------------------------------------------- Cargas
  /** El centro del logo se guarda mientras el dibujo no lo usa. */
  const sinCentro = [[0, CORE], [0.1, 0], [0.9, 0], [1, CORE]];
  const grosor = (ancho) => [[0, PETAL_STROKE], [0.11, ancho], [0.88, ancho], [1, PETAL_STROKE]];
  /** Logo, las formas en sus tiempos y vuelta al logo. */
  const tiempos = (...cuadros) => [[0, 'petals'], ...cuadros, [1, 'petals']];

  const loaders = {
    pelotarebote: {
      name: 'Pelota que rebota',
      seconds: 2.4,
      shape: tiempos([0.12, 'p5PelotaAlta'], [0.24, 'p5PelotaCae'], [0.32, 'p5PelotaPlana'], [0.4, 'p5PelotaCae'],
        [0.52, 'p5PelotaAlta'], [0.64, 'p5PelotaCae'], [0.72, 'p5PelotaPlana'], [0.84, 'p5PelotaMedia']),
      core: sinCentro,
      stroke: grosor(2.1),
      pose: { shape: 'p5PelotaMedia', stroke: 2.1, core: 0 },
    },
    dadorodante: {
      name: 'Dado',
      seconds: 3.2,
      shape: tiempos([0.1, 'p5Dado'], [0.22, 'p5Dado'], [0.3, 'p5DadoCuatro'], [0.42, 'p5DadoCuatro'], [0.5, 'p5Dado'],
        [0.58, 'p5DadoTres'], [0.68, 'p5DadoTres'], [0.76, 'p5Dado'], [0.84, 'p5DadoCuatro'], [0.9, 'p5DadoCuatro']),
      turn: [[0, 0], [0.1, 0], [0.24, 90], [0.43, 90], [0.53, 180], [0.69, 180], [0.79, 270], [1, 270]],
      core: [[0, CORE], [0.1, 0], [0.22, 0], [0.3, 2.3], [0.42, 2.3], [0.5, 0], [0.58, 2.3], [0.68, 2.3], [0.76, 0], [0.9, 0], [1, CORE]],
      stroke: [[0, PETAL_STROKE], [0.1, 2.2], [0.22, 2.2], [0.3, 4.4], [0.42, 4.4], [0.5, 2.2], [0.58, 4.4], [0.68, 4.4],
        [0.76, 2.2], [0.84, 4.4], [0.9, 4.4], [1, PETAL_STROKE]],
      hollow: [0.06, 0.94],
      pose: { shape: 'p5DadoCuatro', stroke: 4.4, core: 2.3 },
    },
    malabares: {
      name: 'Malabares',
      seconds: 2.4,
      shape: tiempos([0.13, 'p5Malabar0'], [0.25, 'p5Malabar1'], [0.37, 'p5Malabar2'], [0.49, 'p5Malabar3'],
        [0.61, 'p5Malabar4'], [0.73, 'p5Malabar5'], [0.86, 'p5Malabar0']),
      core: [[0, CORE], [0.13, 2.9], [0.86, 2.9], [1, CORE]],
      stroke: grosor(2),
      pose: { shape: 'p5Malabar0', stroke: 2, core: 2.9 },
    },
    corcheas: {
      name: 'Corcheas',
      seconds: 2.4,
      shape: tiempos([0.16, 'p5NotasA'], [0.32, 'p5NotasB'], [0.48, 'p5NotasA'], [0.64, 'p5NotasB'], [0.8, 'p5NotasA']),
      turn: [[0, 0], [0.16, -7], [0.32, 7], [0.48, -7], [0.64, 7], [0.8, -7], [1, 0]],
      core: sinCentro,
      stroke: grosor(2.3),
      hollow: [0.09, 0.91],
      pose: { shape: 'p5NotasA', stroke: 2.3, core: 0, hollow: true },
    },
    bailarin: {
      name: 'Bailarín',
      seconds: 2.6,
      shape: tiempos([0.14, 'p5BaileArriba'], [0.28, 'p5BaileIzq'], [0.43, 'p5BaileDer'], [0.58, 'p5BaileIzq'],
        [0.72, 'p5BaileDer'], [0.86, 'p5BaileArriba']),
      core: sinCentro,
      stroke: grosor(2.3),
      hollow: [0.09, 0.91],
      pose: { shape: 'p5BaileIzq', stroke: 2.3, core: 0, hollow: true },
    },
    yoyo: {
      name: 'Yoyó',
      seconds: 2.4,
      shape: tiempos([0.13, 'p5YoyoAlto'], [0.29, 'p5YoyoBajo'], [0.36, 'p5YoyoGiroA'], [0.43, 'p5YoyoGiroB'], [0.5, 'p5YoyoGiroC'],
        [0.57, 'p5YoyoGiroD'], [0.64, 'p5YoyoGiroE'], [0.71, 'p5YoyoGiroF'], [0.87, 'p5YoyoAlto']),
      core: sinCentro,
      stroke: grosor(1.6),
      pose: { shape: 'p5YoyoBajo', stroke: 1.6, core: 0 },
    },
    maracas: {
      name: 'Maracas',
      seconds: 2,
      shape: tiempos([0.15, 'p5MaracasA'], [0.27, 'p5MaracasB'], [0.39, 'p5MaracasA'], [0.51, 'p5MaracasB'],
        [0.63, 'p5MaracasA'], [0.75, 'p5MaracasB'], [0.86, 'p5MaracasA']),
      core: sinCentro,
      stroke: grosor(2),
      pose: { shape: 'p5MaracasA', stroke: 2, core: 0 },
    },
    subibaja: {
      name: 'Subibaja',
      seconds: 2.4,
      shape: tiempos([0.13, 'p5SubibajaIzq'], [0.26, 'p5SubibajaMedio'], [0.39, 'p5SubibajaDer'], [0.52, 'p5SubibajaMedio'],
        [0.65, 'p5SubibajaIzq'], [0.76, 'p5SubibajaMedio'], [0.87, 'p5SubibajaDer']),
      core: sinCentro,
      stroke: grosor(1.9),
      pose: { shape: 'p5SubibajaIzq', stroke: 1.9, core: 0 },
    },
    barrilete: {
      name: 'Barrilete',
      seconds: 2.8,
      shape: tiempos([0.14, 'p5BarrileteIzq'], [0.31, 'p5BarrileteDer'], [0.48, 'p5BarrileteIzq'], [0.65, 'p5BarrileteDer'],
        [0.83, 'p5BarrileteIzq']),
      turn: [[0, 0], [0.14, -12], [0.31, 12], [0.48, -12], [0.65, 12], [0.83, -12], [1, 0]],
      core: sinCentro,
      stroke: grosor(1.7),
      pose: { shape: 'p5BarrileteDer', stroke: 1.7, core: 0, turn: 14 },
    },    pingpong: {
      name: 'Ping-pong',
      seconds: 2.4,
      shape: tiempos([0.13, 'p5PingIzq'], [0.25, 'p5PingBote'], [0.37, 'p5PingDer'], [0.49, 'p5PingBote'],
        [0.61, 'p5PingIzq'], [0.73, 'p5PingBote'], [0.85, 'p5PingDer']),
      core: sinCentro,
      stroke: grosor(2.3),
      pose: { shape: 'p5PingIzq', stroke: 2.3, core: 0 },
    },
    ondasonora: {
      name: 'Onda de sonido',
      seconds: 2.2,
      shape: tiempos([0.14, 'p5OndaPlana'], [0.26, 'p5OndaA'], [0.38, 'p5OndaB'], [0.5, 'p5OndaC'],
        [0.62, 'p5OndaA'], [0.74, 'p5OndaB'], [0.86, 'p5OndaPlana']),
      core: sinCentro,
      stroke: grosor(2.4),
      hollow: [0.09, 0.91],
      pose: { shape: 'p5OndaB', stroke: 2.4, core: 0, hollow: true },
    },
    trompo: {
      name: 'Trompo',
      seconds: 2.2,
      shape: tiempos([0.16, 'p5TrompoA'], [0.3, 'p5TrompoB'], [0.44, 'p5TrompoA'], [0.58, 'p5TrompoB'],
        [0.72, 'p5TrompoA'], [0.84, 'p5TrompoB']),
      turn: [[0, 0], [0.16, -16], [0.32, 14], [0.48, -12], [0.64, 9], [0.8, -6], [1, 0]],
      core: sinCentro,
      stroke: grosor(1.6),
      pose: { shape: 'p5TrompoA', stroke: 1.6, core: 0, turn: -12 },
    },
  };

  // ---------------------------------------------------------------- Herramientas
  const trazo = (dibujo) => `<g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'>${dibujo}</g>`;
  /** `m` deja la animación en `body` y la quita en `still`. */
  const tool = (name, dibujar) => ({ name, body: trazo(dibujar((animacion) => animacion)), still: trazo(dibujar(() => '')) });
  const SIEMPRE = "repeatCount='indefinite'";
  const anima = (atributo, values, dur, keyTimes, extra = '') => `<animate attributeName='${atributo}' values='${values}'${keyTimes ? ` keyTimes='${keyTimes}'` : ''} dur='${dur}s'${extra} ${SIEMPRE}/>`;
  const mueve = (type, values, dur, keyTimes) => `<animateTransform attributeName='transform' type='${type}' values='${values}'${keyTimes ? ` keyTimes='${keyTimes}'` : ''} dur='${dur}s' ${SIEMPRE}/>`;

  const tools = {
    // Hoja que se va escribiendo renglón por renglón.
    word: tool('Documento de Word', (m) => `<path d='M5 3h9l5 5v13H5z'/><path d='M14 3v5h5'/>${[[11, 8, 0.05, 0.3], [14.5, 8, 0.32, 0.57], [18, 5, 0.6, 0.78]]
      .map(([y, largo, desde, hasta]) => `<path d='M8 ${y}h${largo}' stroke-dasharray='${largo} 12'>${m(anima('stroke-dashoffset', `${largo + 1};${largo + 1};0;0`, 1.8, `0;${desde};${hasta};1`))}</path>`).join('')}`),
    // Planilla: la celda marcada salta de una a otra.
    excel: tool('Planilla de Excel', (m) => `<rect x='3' y='4' width='18' height='16' rx='2'/><path d='M3 9.33h18M3 14.67h18M9 4v16M15 4v16' stroke-width='1.2'/><rect x='3' y='4' width='6' height='5.33' fill='currentColor' stroke='none'>${m(
      anima('x', '3;9;15;3;9;15', 1.8, '', " calcMode='discrete'") + anima('y', '4;4;9.33;9.33;14.67;14.67', 1.8, '', " calcMode='discrete'"))}</rect>`),
    // Pantalla de presentación con un gráfico de torta que gira.
    powerpoint: tool('Presentación de PowerPoint', (m) => `<rect x='3' y='3' width='18' height='13.5' rx='2'/><path d='M12 16.5v2.5M7.5 21.5l4.5-2.5 4.5 2.5'/><path d='M12 9.75V5.55A4.2 4.2 0 1 0 16.2 9.75Z' fill='currentColor' stroke='none'>${m(
      mueve('rotate', '0 12 9.75;360 12 9.75', 1.6))}</path>`),
    // Tres archivos que asoman uno tras otro.
    drive_list: { name: "Listar Drive", body: "<g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><rect x='2.5' y='9' width='5' height='12' rx='1'><animate attributeName='y' values='9;3.5;9;9' dur='1.5s' repeatCount='indefinite' begin='0s'/></rect><rect x='9.5' y='9' width='5' height='12' rx='1'><animate attributeName='y' values='9;3.5;9;9' dur='1.5s' repeatCount='indefinite' begin='-1s'/></rect><rect x='16.5' y='9' width='5' height='12' rx='1'><animate attributeName='y' values='9;3.5;9;9' dur='1.5s' repeatCount='indefinite' begin='-0.5s'/></rect></g>", still: "<g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><rect x='2.5' y='9' width='5' height='12' rx='1'></rect><rect x='9.5' y='9' width='5' height='12' rx='1'></rect><rect x='16.5' y='9' width='5' height='12' rx='1'></rect></g>" },
    // Lupa que recorre la nube en círculo.
    drive_search: tool('Buscar en Drive', (m) => `<path d='M6 20.5h12a3.8 3.8 0 0 0 .3-7.6 6 6 0 0 0-11.4-1.4A4.5 4.5 0 0 0 6 20.5z' fill='currentColor' stroke='none' opacity='0.35'/><g><circle cx='10.5' cy='10' r='5'/><path d='M14.2 13.7l4.6 4.6' stroke-width='2.6'/>${m(
      `<animateMotion path='M0-2a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5' dur='1.6s' ${SIEMPRE}/>`)}</g>`),
    // Unos anteojos que bajan por el texto.
    drive_read: { name: "Leer de Drive", body: "<g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><path d='M5 2.500h14M5 18h14M5 21.500h9' opacity='.45'/><g><circle cx='7' cy='9' r='4'/><circle cx='17' cy='9' r='4'/><path d='M11 8.500c.6-.8 1.4-.8 2 0M3 9L2 6.500M21 9l1-2.500'/><animateTransform attributeName='transform' type='translate' values='0 -1;0 5;0 -1' dur='2s' repeatCount='indefinite'/></g></g>", still: "<g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><path d='M5 2.500h14M5 18h14M5 21.500h9' opacity='.45'/><g><circle cx='7' cy='9' r='4'/><circle cx='17' cy='9' r='4'/><path d='M11 8.500c.6-.8 1.4-.8 2 0M3 9L2 6.500M21 9l1-2.500'/></g></g>" },
    // Ficha con la «i» que da vueltas como una moneda.
    drive_info: tool('Datos de Drive', (m) => `<g transform='translate(12 12)'><g><circle r='9'/><path d='M0-4.6v.01' stroke-width='3'/><path d='M0-.4v5' stroke-width='2.6'/>${m(
      mueve('scale', '1 1;0.12 1;1 1;1 1', 1.8, '0;0.15;0.3;1'))}</g></g>`),
    // Un disquete con la barra de guardado.
    drive_write: { name: "Escribir en Drive", body: "<g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><path d='M3.500 3.500H17l3.500 3.500v13.500h-17z'/><rect x='6.500' y='12.500' width='11' height='5.500' rx='1' stroke-width='1.200'/></g><path fill='currentColor' d='M7.500 3.500h8v5h-8z'/><rect x='6.500' y='12.500' width='0' height='5.500' rx='1' fill='currentColor'><animate attributeName='width' values='0;11;11' dur='1.4s' repeatCount='indefinite' keyTimes='0;.8;1'/></rect>", still: "<g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><path d='M3.500 3.500H17l3.500 3.500v13.500h-17z'/><rect x='6.500' y='12.500' width='11' height='5.500' rx='1' stroke-width='1.200'/></g><path fill='currentColor' d='M7.500 3.500h8v5h-8z'/><rect x='6.500' y='12.500' width='6' height='5.500' rx='1' fill='currentColor'></rect>" },
    // De una hoja sale otra igual.
    drive_copy: tool('Copiar en Drive', (m) => `<rect x='3.5' y='3' width='11' height='13' rx='2'/><rect x='9.5' y='8' width='11' height='13' rx='2' fill='currentColor' fill-opacity='0.55'>${m(
      mueve('translate', '-6 -5;0 0;0 0;-6 -5', 1.8, '0;0.4;0.8;1'))}</rect>`),
    // Carpeta donde aparece de golpe un «más».
    drive_mkdir: tool('Carpeta nueva en Drive', (m) => `<path d='M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2.5 3h8A1.5 1.5 0 0 1 21 9.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z'/><g transform='translate(12 14)'><path d='M-3 0h6M0-3v6' stroke-width='2.3'>${m(
      mueve('scale', '0;1.35;1;1;0', 1.6, '0;0.3;0.45;0.85;1'))}</path></g>`),
    // Tarjeta con un gráfico de barras que suben y bajan.
    show_widget: tool('Mostrar widget', (m) => `<rect x='3' y='3' width='18' height='18' rx='3'/>${[['M8 17V13', 'M8 17V13;M8 17V7.5;M8 17V11;M8 17V13'], ['M12 17V8', 'M12 17V8;M12 17V14;M12 17V10.5;M12 17V8'], ['M16 17V11', 'M16 17V11;M16 17V9;M16 17V15;M16 17V11']]
      .map(([quieta, valores]) => `<path d='${quieta}' stroke-width='2.6'>${m(anima('d', valores, 1.5))}</path>`).join('')}`),
    // Ventana a la que se le abre un panel al costado.
    show_pane: tool('Abrir panel', (m) => `<rect x='3' y='4' width='18' height='16' rx='2.5'/><path d='M3 8.5h18'/><rect x='13' y='8.5' width='8' height='11.5' fill='currentColor' stroke='none'>${m(
      anima('x', '21;11.5;11.5;21', 1.8, '0;0.35;0.75;1') + anima('width', '0;9.5;9.5;0', 1.8, '0;0.35;0.75;1'))}</rect>`),
    // Servidores apilados que responden uno por uno.
    list_mcp_resources: tool('Listar recursos MCP', (m) => [2.5, 9.5, 16.5].map((y, i) => {
      const en = round(y + 2.5);
      const turno = (si, no) => [0, 1, 2].map((paso) => (paso === i ? si : no)).join(';');
      return `<rect x='3' y='${y}' width='18' height='5' rx='1.5' stroke-width='1.5'/><circle cx='7' cy='${en}' r='1.5' fill='currentColor' stroke='none'>${m(anima('r', turno('2.4', '0.9'), 1.2, '', " calcMode='discrete'"))}</circle><path d='M11 ${en}h6'>${m(
        anima('d', turno(`M11 ${en}h6`, `M11 ${en}h1`), 1.2, '', " calcMode='discrete'"))}</path>`;
    }).join('')),
    // Los datos bajan desde la base.
    read_mcp_resource: tool('Leer recurso MCP', (m) => `<ellipse cx='12' cy='5' rx='7' ry='2.5'/><path d='M5 5v5.5c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V5'/><g><path d='M12 15.5v5M9 18l3 3 3-3' stroke-width='2.2'/>${m(
      mueve('translate', '0 -2;0 1.6', 1.1) + anima('opacity', '0;1;1;0', 1.1, '0;0.25;0.75;1'))}</g>`),
    // Una pieza de rompecabezas que encaja en su lugar.
    mcp__: { name: "Herramienta MCP", prefix: true, body: "<path d='M4 7h4.5a2.3 2.3 0 1 1 4.6 0H17v4a2.3 2.3 0 1 1 0 4.6V20H4v-4.4a2.3 2.3 0 1 0 0-4.6z' fill='none' stroke='currentColor' stroke-width='1.500' opacity='.35'/><path d='M4 7h4.5a2.3 2.3 0 1 1 4.6 0H17v4a2.3 2.3 0 1 1 0 4.6V20H4v-4.4a2.3 2.3 0 1 0 0-4.6z' fill='currentColor'><animateTransform attributeName='transform' type='translate' values='3 -4;0 0;0 0;3 -4' dur='1.6s' repeatCount='indefinite' keyTimes='0;.4;.8;1'/></path>", still: "<path d='M4 7h4.5a2.3 2.3 0 1 1 4.6 0H17v4a2.3 2.3 0 1 1 0 4.6V20H4v-4.4a2.3 2.3 0 1 0 0-4.6z' fill='none' stroke='currentColor' stroke-width='1.500' opacity='.35'/><path d='M4 7h4.5a2.3 2.3 0 1 1 4.6 0H17v4a2.3 2.3 0 1 1 0 4.6V20H4v-4.4a2.3 2.3 0 1 0 0-4.6z' fill='currentColor'></path>" },
  };

  return { shapes, loaders, tools };
}
