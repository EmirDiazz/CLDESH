// Paquete 3: cargas de geometría y construcción, y los íconos de subagentes, modelos y coordinación.
// Cada carga mueve solo los puntos de los cuatro pétalos (una cúbica cada uno) y el centro.

export default function pack(kit) {
  const { CENTER, PETAL_STROKE, CORE, round, at, cubic, straight, arc, four, point } = kit;

  // ---------------------------------------------------------------------------
  // Herramientas de dibujo de las formas
  // ---------------------------------------------------------------------------
  const P = (x, y) => [round(x), round(y)];
  const mezcla = (a, b, t) => P(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
  const linea = (a, b) => straight(a, b);
  const nada = ([x, y]) => point(x, y);
  /** Dos lados de un polígono en una sola cúbica: sale de `a`, dobla en `b` y llega a `c`. */
  const esquina = (a, b, c, k = 4 / 3) => cubic([a, mezcla(a, b, k), mezcla(c, b, k), c]);
  /** Esquina en punta (la curva se detiene en `b`), para escalones. */
  const pico = (a, b, c) => cubic([
    a,
    P((4 * b[0] - 2 * a[0] + c[0]) / 3, (4 * b[1] - 2 * a[1] + c[1]) / 3),
    P((4 * b[0] + a[0] - 2 * c[0]) / 3, (4 * b[1] + a[1] - 2 * c[1]) / 3),
    c,
  ]);
  /** Gira un punto alrededor del centro (grados, en sentido horario). */
  const girar = ([x, y], grados) => {
    const r = (grados * Math.PI) / 180;
    const dx = x - CENTER;
    const dy = y - CENTER;
    return P(CENTER + dx * Math.cos(r) - dy * Math.sin(r), CENTER + dx * Math.sin(r) + dy * Math.cos(r));
  };
  /** La forma de arriba repetida a la izquierda, abajo y a la derecha. */
  const cruz = (dibujar) => four([0, -90, 180, 90].map((g) => dibujar((p) => girar(p, g))));
  /** Baldosa rellena de esquinas redondeadas; con ancho 0 se ve de canto. */
  const losa = (cx, cy, mw, mh) => {
    const vuelo = mw * 0.7;
    const alto = cy - mh - (2 * mh) / 3;
    return cubic([P(cx - mw, cy + mh), P(cx - mw - vuelo, alto), P(cx + mw + vuelo, alto), P(cx + mw, cy + mh)]);
  };

  const shapes = {};

  // Triángulo: tres vértices, los lados uno por uno y la vuelta de campana.
  const TA = at(9.2, 270);
  const TI = at(9.2, 150);
  const TD = at(9.2, 30);
  const triangulo = (izq, der, base) => four([izq, izq, base, der]);
  shapes.p3TriPuntos = triangulo(nada(TI), nada(TA), nada(TD));
  shapes.p3TriUno = triangulo(linea(TI, TA), nada(TA), nada(TD));
  shapes.p3TriDos = triangulo(linea(TI, TA), linea(TA, TD), nada(TD));
  shapes.p3Tri = triangulo(linea(TI, TA), linea(TA, TD), linea(TD, TI));
  const espejo = ([x, y]) => P(x, 2 * CENTER - y);
  shapes.p3TriInv = triangulo(linea(espejo(TI), espejo(TA)), linea(espejo(TA), espejo(TD)), linea(espejo(TD), espejo(TI)));

  // Compás: el brazo arriba y el trazo que va quedando detrás (la vuelta la da `turn`).
  const RC = 8.6;
  const compas = (barrido) => {
    const tramo = (i) => {
      const inicio = 90 * i;
      const largo = Math.min(90, barrido - inicio);
      if (largo <= 0) return arc(-90.6 - barrido, -90 - barrido, CENTER, RC);
      return arc(-90 - inicio - largo, -90 - inicio, CENTER, RC);
    };
    return four([linea([CENTER, CENTER], at(RC, 270)), tramo(0), tramo(1), tramo(2)]);
  };
  const BARRIDOS = [0, 45, 90, 135, 180, 225, 270];
  for (const barrido of BARRIDOS) shapes[`p3Compas${barrido}`] = compas(barrido);

  // Polígonos: triángulo, cuadrado y círculo con las mismas cuatro piezas.
  const PT = at(9.2, 270);
  const PI = at(9.2, 150);
  const PD = at(9.2, 30);
  const medio = (a, b) => mezcla(a, b, 0.5);
  shapes.p3Poli3 = four([
    esquina(medio(PI, PT), PT, medio(PT, PD)),
    esquina(medio(PD, PI), PI, medio(PI, PT)),
    linea(PD, PI),
    esquina(medio(PT, PD), PD, medio(PD, PI)),
  ]);
  const [QT, QI, QB, QD] = [270, 180, 90, 0].map((g) => at(9, g));
  shapes.p3Poli4 = four([
    esquina(medio(QI, QT), QT, medio(QT, QD)),
    esquina(medio(QB, QI), QI, medio(QI, QT)),
    esquina(medio(QD, QB), QB, medio(QB, QI)),
    esquina(medio(QT, QD), QD, medio(QD, QB)),
  ]);
  shapes.p3Circulo = four([arc(225, 315, CENTER, 8.4), arc(135, 225, CENTER, 8.4), arc(45, 135, CENTER, 8.4), arc(-45, 45, CENTER, 8.4)]);

  // Pliegue: cuatro solapas de papel; la punta va hacia adentro, queda plana o sale hacia afuera.
  shapes.p3Solapa = cruz((g) => esquina(g([5.8, 3.8]), g([12, 10]), g([18.2, 3.8])));
  shapes.p3SolapaPlana = cruz((g) => esquina(g([7, 7]), g([12, 7]), g([17, 7])));
  shapes.p3SolapaFuera = cruz((g) => esquina(g([7, 7]), g([12, 2.4]), g([17, 7])));

  // Molinete: cuatro aspas de papel curvadas.
  shapes.p3Aspas = cruz((g) => cubic([g([12, 12]), g([10.6, 0.8]), g([19.8, 1.6]), g([17.4, 8.4])]));

  // Tuerca: hexágono en tres piezas de dos lados (la de abajo repite uno).
  const hexagono = (r) => {
    const v = [270, 330, 30, 90, 150, 210].map((g) => at(r, g));
    return four([esquina(v[5], v[0], v[1]), esquina(v[3], v[4], v[5]), linea(v[3], v[2]), esquina(v[1], v[2], v[3])]);
  };
  shapes.p3Hex9 = hexagono(9.4);
  shapes.p3Hex8 = hexagono(8);
  shapes.p3Hex7 = hexagono(6.7);
  shapes.p3Hex6 = hexagono(5.5);

  // Muro: cuatro ladrillos esperan arriba y caen de a uno.
  const ESPERA = [4.5, 9.5, 14.5, 19.5].map((x) => nada([x, 2.8]));
  const LADRILLOS = [
    linea([3.6, 20.8], [13.4, 20.8]),
    linea([10.6, 16], [20.4, 16]),
    linea([3.6, 11.2], [13.4, 11.2]),
    linea([10.6, 6.4], [20.4, 6.4]),
  ];
  // Orden de caída: abajo, derecha, izquierda, arriba.
  const muro = (n) => {
    const [abajo, derecha, izquierda, arriba] = [0, 1, 2, 3].map((i) => (i < n ? LADRILLOS[i] : ESPERA[i]));
    return four([arriba, izquierda, abajo, derecha]);
  };
  for (let n = 0; n <= 4; n += 1) shapes[`p3Muro${n}`] = muro(n);

  // Escalera: un escalón por pétalo, trazados sin levantar el lápiz.
  const PASO = (i) => P(3.6 + 4.3 * i, 20.2 - 4.2 * i);
  const escalon = (i) => {
    const a = PASO(i);
    const c = PASO(i + 1);
    return pico(a, [a[0], c[1]], c);
  };
  const escalera = (n) => {
    const [uno, dos, tres, cuatro] = [0, 1, 2, 3].map((i) => (i < n ? escalon(i) : nada(PASO(n))));
    return four([tres, dos, uno, cuatro]);
  };
  for (let n = 0; n <= 4; n += 1) shapes[`p3Escalera${n}`] = escalera(n);

  // Damero: dos baldosas en diagonal que corren por el tablero. Cada baldosa son dos losas
  // encimadas (una derecha y otra invertida) para que quede cuadrada.
  const invertida = (cx, cy, m) => {
    const vuelo = m * 0.7;
    const bajo = cy + m + (2 * m) / 3;
    return cubic([P(cx - m, cy - m), P(cx - m - vuelo, bajo), P(cx + m + vuelo, bajo), P(cx + m, cy - m)]);
  };
  // Las cuatro casillas en sentido horario desde arriba a la izquierda.
  const CASILLAS = [[7.2, 7.2], [16.8, 7.2], [16.8, 16.8], [7.2, 16.8]];
  const damero = (paso) => {
    const [a, b] = [paso, paso + 2].map((i) => CASILLAS[i % 4]);
    return four([losa(a[0], a[1], 3.9, 3.9), invertida(a[0], a[1], 3.9), losa(b[0], b[1], 3.9, 3.9), invertida(b[0], b[1], 3.9)]);
  };
  for (let paso = 0; paso < 4; paso += 1) shapes[`p3Damero${paso}`] = damero(paso);
  // Retícula: cuatro guías que forman #, una cruz y una caja.
  const guias = (arriba, abajo, izquierda, derecha, desde, hasta) => four([
    linea([desde, arriba], [hasta, arriba]),
    linea([izquierda, hasta], [izquierda, desde]),
    linea([hasta, abajo], [desde, abajo]),
    linea([derecha, desde], [derecha, hasta]),
  ]);
  shapes.p3Reja = guias(8.4, 15.6, 8.4, 15.6, 2.8, 21.2);
  shapes.p3Mira = guias(12, 12, 12, 12, 2.8, 21.2);
  shapes.p3Caja = guias(4.6, 19.4, 4.6, 19.4, 4.6, 19.4);

  // Anidado: un cuadrado y otro adentro girado; se turnan el lugar.
  const cuadrado = (r, inicio) => [0, 90, 180, 270].map((g) => at(r, inicio + g));
  const mitades = (v) => [esquina(v[0], v[1], v[2], 1.15), esquina(v[2], v[3], v[0], 1.15)];
  const anidado = (primero, segundo) => {
    const [a, c] = mitades(primero);
    const [b, d] = mitades(segundo);
    return four([a, b, c, d]);
  };
  shapes.p3AnidaA = anidado(cuadrado(11.6, 225), cuadrado(5.2, 270));
  shapes.p3AnidaB = anidado(cuadrado(5.2, 270), cuadrado(11.6, 315));
  shapes.p3AnidaC = anidado(cuadrado(11.6, 315), cuadrado(5.2, 360));

  // Tangram: barco, pino y casa con las mismas cuatro piezas.
  shapes.p3Barco = four([
    esquina([13.4, 2.8], [13.4, 13.8], [21, 13.8]),
    esquina([10.4, 6], [10.4, 13.8], [4, 13.8]),
    esquina([2.6, 17], [7, 21.4], [17, 21.4]),
    esquina([2.6, 17], [17, 21.4], [21.4, 17]),
  ]);
  shapes.p3Pino = four([
    esquina([7.4, 8.4], [12, 2.6], [16.6, 8.4]),
    esquina([5.4, 14.2], [12, 8.6], [18.6, 14.2]),
    losa(12, 21, 1.4, 1.4),
    esquina([3.4, 19], [12, 13.6], [20.6, 19]),
  ]);
  shapes.p3Casa = four([
    esquina([3.2, 10.6], [12, 3.4], [20.8, 10.6]),
    losa(7.4, 17.6, 2.1, 3.9),
    losa(17.6, 4.8, 1, 1.8),
    losa(16.6, 17.6, 2.1, 3.9),
  ]);

  // ---------------------------------------------------------------------------
  // Cargas
  // ---------------------------------------------------------------------------
  const S = PETAL_STROKE;
  // Un instante antes de asentarse en el logo.
  const FINAL = 'bloom';
  /** El ancho del trazo: el del logo en las puntas y `w` entre `desde` y `hasta`. */
  const grosor = (w, desde, hasta) => [[0, S], [desde, w], [hasta, w], [1, S]];
  const centro = (r, desde, hasta) => [[0, CORE], [desde, r], [hasta, r], [1, CORE]];

  const loaders = {
    triangulo: {
      name: 'Triángulo',
      seconds: 2.6,
      shape: [[0, 'petals'], [0.12, 'p3TriPuntos'], [0.23, 'p3TriUno'], [0.34, 'p3TriDos'], [0.45, 'p3Tri'], [0.56, 'p3Tri'], [0.7, 'p3TriInv'], [0.8, 'p3TriInv'], [0.92, FINAL], [1, 'petals']],
      core: centro(1.7, 0.12, 0.8),
      stroke: grosor(2.3, 0.12, 0.8),
      hollow: [0.12, 0.86],
      pose: { shape: 'p3Tri', stroke: 2.3, core: 1.7, hollow: true },
    },
    compas: {
      name: 'Compás',
      seconds: 2.6,
      shape: [[0, 'petals'], ...BARRIDOS.map((barrido, i) => [round(0.12 + 0.09 * i), `p3Compas${barrido}`]), [0.78, 'p3Compas270'], [0.92, FINAL], [1, 'petals']],
      turn: [[0, 0], ...BARRIDOS.map((barrido, i) => [round(0.12 + 0.09 * i), barrido]), [0.78, 360], [1, 360]],
      core: centro(1.8, 0.12, 0.78),
      stroke: grosor(2.1, 0.12, 0.78),
      hollow: [0.08, 0.86],
      pose: { shape: 'p3Compas270', stroke: 2.1, core: 1.8, turn: 270, hollow: true },
    },
    poligonos: {
      name: 'Polígonos',
      seconds: 2.7,
      shape: [[0, 'petals'], [0.14, 'p3Poli3'], [0.28, 'p3Poli3'], [0.42, 'p3Poli4'], [0.56, 'p3Poli4'], [0.7, 'p3Circulo'], [0.8, 'p3Circulo'], [0.93, FINAL], [1, 'petals']],
      turn: [[0, 0], [0.28, 0], [0.42, 45], [0.56, 45], [0.7, 90], [1, 90]],
      core: centro(2.6, 0.14, 0.8),
      stroke: grosor(2.2, 0.14, 0.8),
      hollow: [0.1, 0.88],
      pose: { shape: 'p3Poli3', stroke: 2.2, core: 2.6, hollow: true },
    },
    pliegue: {
      name: 'Pliegue',
      seconds: 2.6,
      shape: [[0, 'petals'], [0.14, 'p3Solapa'], [0.24, 'p3Solapa'], [0.36, 'p3SolapaPlana'], [0.48, 'p3SolapaFuera'], [0.6, 'p3SolapaFuera'], [0.7, 'p3SolapaPlana'], [0.8, 'p3Solapa'], [0.93, FINAL], [1, 'petals']],
      core: [[0, CORE], [0.14, 0.9], [0.24, 0.9], [0.48, 2.6], [0.6, 2.6], [0.8, 0.9], [1, CORE]],
      stroke: grosor(1.2, 0.14, 0.8),
      pose: { shape: 'p3Solapa', stroke: 1.2, core: 0.9 },
    },
    molinete: {
      name: 'Molinete',
      seconds: 2,
      shape: [[0, 'petals'], [0.18, 'p3Aspas'], [0.82, 'p3Aspas'], [1, 'petals']],
      turn: [[0, 0], [0.14, 0], [0.5, 270], [0.86, 720], [1, 720]],
      core: centro(1.7, 0.18, 0.82),
      stroke: grosor(1, 0.18, 0.82),
      pose: { shape: 'p3Aspas', stroke: 1, core: 1.7 },
    },
    tuerca: {
      name: 'Tuerca',
      seconds: 2.4,
      shape: [[0, 'petals'], [0.14, 'p3Hex9'], [0.3, 'p3Hex8'], [0.38, 'p3Hex8'], [0.52, 'p3Hex7'], [0.6, 'p3Hex7'], [0.74, 'p3Hex6'], [0.84, 'p3Hex6'], [0.94, FINAL], [1, 'petals']],
      turn: [[0, 0], [0.14, 0], [0.3, 60], [0.38, 60], [0.52, 120], [0.6, 120], [0.74, 180], [1, 180]],
      core: [[0, CORE], [0.14, 3.2], [0.74, 1.6], [0.84, 1.6], [1, CORE]],
      stroke: grosor(2.4, 0.14, 0.84),
      hollow: [0.1, 0.9],
      pose: { shape: 'p3Hex9', stroke: 2.4, core: 3.2, hollow: true },
    },
    muro: {
      name: 'Muro',
      seconds: 2.6,
      shape: [[0, 'petals'], [0.12, 'p3Muro0'], [0.24, 'p3Muro1'], [0.36, 'p3Muro2'], [0.48, 'p3Muro3'], [0.6, 'p3Muro4'], [0.8, 'p3Muro4'], [0.93, FINAL], [1, 'petals']],
      core: centro(0, 0.12, 0.8),
      stroke: grosor(3.4, 0.12, 0.8),
      hollow: [0.12, 0.86],
      upright: true,
      pose: { shape: 'p3Muro4', stroke: 3.4, core: 0, hollow: true },
    },
    escalera: {
      name: 'Escalera',
      seconds: 2.4,
      shape: [[0, 'petals'], [0.14, 'p3Escalera0'], [0.26, 'p3Escalera1'], [0.38, 'p3Escalera2'], [0.5, 'p3Escalera3'], [0.62, 'p3Escalera4'], [0.8, 'p3Escalera4'], [0.93, FINAL], [1, 'petals']],
      core: centro(0, 0.14, 0.8),
      stroke: grosor(2.5, 0.14, 0.8),
      hollow: [0.1, 0.88],
      upright: true,
      pose: { shape: 'p3Escalera4', stroke: 2.5, core: 0, hollow: true },
    },
    damero: {
      name: 'Damero',
      seconds: 2.6,
      shape: [[0, 'petals'], [0.13, 'p3Damero0'], [0.22, 'p3Damero0'], [0.34, 'p3Damero1'], [0.42, 'p3Damero1'], [0.54, 'p3Damero2'], [0.62, 'p3Damero2'], [0.74, 'p3Damero3'], [0.82, 'p3Damero3'], [0.94, FINAL], [1, 'petals']],
      core: centro(0, 0.13, 0.82),
      stroke: grosor(0.5, 0.13, 0.82),
      pose: { shape: 'p3Damero0', stroke: 0.5, core: 0 },
    },
    reticula: {
      name: 'Retícula',
      seconds: 2.6,
      shape: [[0, 'petals'], [0.14, 'p3Reja'], [0.28, 'p3Reja'], [0.42, 'p3Mira'], [0.56, 'p3Mira'], [0.68, 'p3Caja'], [0.8, 'p3Caja'], [0.93, FINAL], [1, 'petals']],
      turn: [[0, 0], [0.42, 0], [0.56, 90], [1, 90]],
      core: [[0, CORE], [0.14, 1.7], [0.28, 1.7], [0.49, 3.2], [0.68, 3.6], [0.8, 3.6], [1, CORE]],
      stroke: grosor(2, 0.14, 0.8),
      hollow: [0.1, 0.88],
      pose: { shape: 'p3Reja', stroke: 2, core: 1.7, hollow: true },
    },
    anidado: {
      name: 'Anidado',
      seconds: 2.5,
      shape: [[0, 'petals'], [0.16, 'p3AnidaA'], [0.28, 'p3AnidaA'], [0.46, 'p3AnidaB'], [0.56, 'p3AnidaB'], [0.74, 'p3AnidaC'], [0.82, 'p3AnidaC'], [0.94, FINAL], [1, 'petals']],
      core: centro(1.7, 0.16, 0.82),
      stroke: grosor(1.9, 0.16, 0.82),
      hollow: [0.12, 0.9],
      pose: { shape: 'p3AnidaA', stroke: 1.9, core: 1.7, hollow: true },
    },
    tangram: {
      name: 'Tangram',
      seconds: 3.4,
      shape: [[0, 'petals'], [0.11, 'p3Barco'], [0.3, 'p3Barco'], [0.42, 'p3Pino'], [0.58, 'p3Pino'], [0.7, 'p3Casa'], [0.86, 'p3Casa'], [0.95, FINAL], [1, 'petals']],
      core: centro(0, 0.11, 0.86),
      stroke: grosor(1.2, 0.11, 0.86),
      upright: true,
      pose: { shape: 'p3Barco', stroke: 1.2, core: 0 },
    },
  };

  // ---------------------------------------------------------------------------
  // Íconos de herramientas
  // ---------------------------------------------------------------------------
  const trazo = (ancho = 1.8) => `fill='none' stroke='currentColor' stroke-width='${ancho}' stroke-linecap='round' stroke-linejoin='round'`;
  const lleno = "fill='currentColor'";
  const ciclo = (dur, tiempos) => `${tiempos ? ` keyTimes='${tiempos}'` : ''} dur='${dur}s' repeatCount='indefinite'`;
  const anima = (atributo, valores, dur, tiempos) => `<animate attributeName='${atributo}' values='${valores}'${ciclo(dur, tiempos)}/>`;
  const transforma = (tipo, valores, dur, tiempos) => `<animateTransform attributeName='transform' type='${tipo}' values='${valores}'${ciclo(dur, tiempos)}/>`;
  const recorre = (camino, dur) => `<animateMotion path='${camino}'${ciclo(dur)}/>`;
  /** `dibujar(a, vivo)`: `a(x)` deja la animación solo en la versión que se mueve. */
  const icono = (name, dibujar) => ({ name, body: dibujar((x) => x, true), still: dibujar(() => '', false) });

  const tools = {
    // Un nodo con un ayudante que lo orbita.
    subagent: icono('Subagente', (a) => `<circle cx='12' cy='12' r='8.6' ${trazo(1.4)} opacity='.35'/><circle cx='12' cy='12' r='4.3' ${lleno}/><g>${a(transforma('rotate', '0 12 12;360 12 12', 1.6))}<circle cx='18.1' cy='5.9' r='3.1' ${lleno}/></g>`),

    // Pedido y respuesta: dos flechas que van y vienen.
    subagent_claude_api: { name: "Subagente Claude por API", body: "<g fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'><g><path d='M3 8h14M13.5 4.5L17 8l-3.500 3.500'/><animateTransform attributeName='transform' type='translate' values='-1 0;3 0;-1 0;-1 0' dur='1.4s' repeatCount='indefinite'/></g><g><path d='M21 16H7M10.500 12.500L7 16l3.500 3.500'/><animateTransform attributeName='transform' type='translate' values='1 0;1 0;-3 0;1 0' dur='1.4s' repeatCount='indefinite'/></g></g>", still: "<g fill='none' stroke='currentColor' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'><g><path d='M3 8h14M13.5 4.5L17 8l-3.500 3.500'/></g><g><path d='M21 16H7M10.500 12.500L7 16l3.500 3.500'/></g></g>" },
    // Llaves de código que se abren y se cierran.
    subagent_claude_code: icono('Subagente Claude Code', (a) => `<g ${trazo(2.2)}><path d='M9 4C6.5 4 7 6 7 8.5S6 12 4.5 12C6 12 7 13 7 15.5S6.5 20 9 20'>${a(transforma('translate', '1 0;-2.5 0;1 0', 1.2))}</path><path d='M15 4C17.5 4 17 6 17 8.5S18 12 19.5 12C18 12 17 13 17 15.5S17.5 20 15 20'>${a(transforma('translate', '-1 0;2.5 0;-1 0', 1.2))}</path></g><circle cx='12' cy='12' r='2.3' ${lleno}/>`),

    // Una pluma que escribe la fábula.
    subagent_claude_fable: icono('Subagente Claude Fable', (a, vivo) => `<g transform='translate(8 19)'>${a(transforma('translate', '3 19;5.5 17.5;8 19.5;10.5 17.5;13 19;3 19', 2, '0;.2;.4;.6;.8;1'))}<path d='M0 0C0 -6 2.5 -13 10 -17C11.5 -10 8 -4.5 2 -3.5Z' ${lleno}/></g><path d='M3 21.5q2.5-2 5 0t5 0t5 0' ${trazo(2)} pathLength='1' stroke-dasharray='1' stroke-dashoffset='${vivo ? 1 : 0}'>${a(anima('stroke-dashoffset', '1;0;0', 2, '0;.8;1'))}</path>`),

    // Tres versos breves que aparecen uno por uno (5-7-5).
    subagent_claude_haiku: icono('Subagente Claude Haiku', (a) => {
      const verso = (y, desde, hasta, t) => `<path d='M${desde} ${y}H${hasta}'>${a(anima('d', `M12 ${y}H12;M12 ${y}H12;M${desde} ${y}H${hasta};M${desde} ${y}H${hasta}`, 2, `0;${t[0]};${t[1]};1`))}${a(anima('opacity', '0;0;1;1;0', 2, `0;${t[0]};${t[1]};.9;1`))}</path>`;
      return `<g ${trazo(2.8)}>${verso(5, 7.5, 16.5, ['.02', '.18'])}${verso(12, 3, 21, ['.24', '.42'])}${verso(19, 7.5, 16.5, ['.48', '.64'])}</g>`;
    }),

    // La obra grande: una pirámide que se levanta piso por piso.
    subagent_claude_opus: icono('Subagente Claude Opus', (a) => {
      const bloque = (x, y) => `<rect x='${x}' y='${y}' width='5.8' height='5.2' rx='1' ${lleno}/>`;
      const piso = (bloques, desde, hasta) => `<g>${a(anima('opacity', '0;0;1;1;0', 2.2, `0;${desde};${hasta};.9;1`))}${a(transforma('translate', '0 -5;0 -5;0 0;0 0', 2.2, `0;${desde};${hasta};1`))}${bloques}</g>`;
      return `${piso(bloque(1.8, 16.8) + bloque(9.1, 16.8) + bloque(16.4, 16.8), '.02', '.18')}${piso(bloque(5.4, 10) + bloque(12.8, 10), '.24', '.42')}${piso(bloque(9.1, 3.2), '.48', '.66')}`;
    }),

    // Una lira que vibra: el soneto como canción.
    subagent_claude_sonnet: icono('Subagente Claude Sonnet', (a) => {
      const cuerda = (x, lado) => `<path d='M${x} 6.5Q${x} 12 ${x} 17.5'>${a(anima('d', `M${x} 6.5Q${x} 12 ${x} 17.5;M${x} 6.5Q${x - lado} 12 ${x} 17.5;M${x} 6.5Q${x} 12 ${x} 17.5;M${x} 6.5Q${x + lado} 12 ${x} 17.5;M${x} 6.5Q${x} 12 ${x} 17.5`, 0.8))}</path>`;
      return `<path d='M6 2C9.5 4.5 3 8 3.5 12.5C3.8 16 6 17.5 8 18M18 2C14.5 4.5 21 8 20.5 12.5C20.2 16 18 17.5 16 18M5.5 6.5H18.5' ${trazo(2.2)}/><path d='M6.5 16.5h11c0 3.8-2.5 6-5.5 6s-5.5-2.2-5.5-6z' ${lleno}/><g ${trazo(1.5)}>${cuerda(9.8, 2.4)}${cuerda(14.2, -2.4)}</g>`;
    }),
    // Un chip cuyas patas se encienden en ronda.
    subagent_codex: { name: "Subagente Codex", body: "<rect x='7' y='7' width='10' height='10' rx='2' fill='currentColor'><animate attributeName='opacity' values='1;.5;1' dur='1.2s' repeatCount='indefinite'/></rect><g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><path d='M9.500 2.500v3M14.500 2.500v3'><animate attributeName='opacity' values='1;.2;.2;.2;1' dur='1.2s' repeatCount='indefinite'/></path><path d='M18.500 9.500h3M18.500 14.500h3'><animate attributeName='opacity' values='.2;1;.2;.2;.2' dur='1.2s' repeatCount='indefinite'/></path><path d='M9.500 18.500v3M14.500 18.500v3'><animate attributeName='opacity' values='.2;.2;1;.2;.2' dur='1.2s' repeatCount='indefinite'/></path><path d='M2.500 9.500h3M2.500 14.500h3'><animate attributeName='opacity' values='.2;.2;.2;1;.2' dur='1.2s' repeatCount='indefinite'/></path></g>", still: "<rect x='7' y='7' width='10' height='10' rx='2' fill='currentColor'></rect><g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><path d='M9.500 2.500v3M14.500 2.500v3'></path><path d='M18.500 9.500h3M18.500 14.500h3'></path><path d='M9.500 18.500v3M14.500 18.500v3'></path><path d='M2.500 9.500h3M2.500 14.500h3'></path></g>" },
    // La luna que crece y mengua.
    subagent_codex_luna: icono('Subagente Codex Luna', (a) => {
      const fase = (interior) => `M12 3C17 3 21 7 21 12S17 21 12 21C${interior} 12 3Z`;
      const fina = fase('17.5 17.5 17.5 6.5');
      const media = fase('12 17 12 7');
      const plena = fase('0 21 0 3');
      return `<circle cx='12' cy='12' r='9' ${trazo(1.3)} opacity='.35'/><path d='${fina}' fill='currentColor' stroke='currentColor' stroke-width='1.2' stroke-linejoin='round'>${a(anima('d', [fina, media, plena, media, fina].join(';'), 2.4))}</path><circle cx='3' cy='3.5' r='1.5' ${lleno}>${a(anima('opacity', '1;.15;1', 1.2))}</circle><circle cx='3.5' cy='20.5' r='1.1' ${lleno}>${a(anima('opacity', '.15;1;.15', 1.2))}</circle>`;
    }),

    // El sol: los rayos giran.
    subagent_codex_sol: icono('Subagente Codex Sol', (a) => `<circle cx='12' cy='12' r='4.8' ${lleno}/><g ${trazo(2.3)}>${a(transforma('rotate', '0 12 12;90 12 12', 1.6))}<path d='M12 1.5V4.5M12 19.5V22.5M1.5 12H4.5M19.5 12H22.5M5.9 5.9l.9.9M17.2 17.2l.9.9M5.9 18.1l.9-.9M17.2 6.8l.9-.9'/></g>`),

    // Huellas que avanzan por el terreno.
    subagent_explore: { name: "Subagente explorador", body: "<g fill='currentColor'><g transform='rotate(35 5 17)'><ellipse cx='5' cy='17' rx='2' ry='2.7'/><circle cx='5' cy='21' r='1.3'/><animate attributeName='opacity' values='0;1;1;.2;0' dur='1.6s' repeatCount='indefinite' keyTimes='0;.08;.45;.8;1' begin='0s'/></g><g transform='rotate(35 10 17)'><ellipse cx='10' cy='17' rx='2' ry='2.7'/><circle cx='10' cy='21' r='1.3'/><animate attributeName='opacity' values='0;1;1;.2;0' dur='1.6s' repeatCount='indefinite' keyTimes='0;.08;.45;.8;1' begin='-1.2s'/></g><g transform='rotate(35 12 8)'><ellipse cx='12' cy='8' rx='2' ry='2.7'/><circle cx='12' cy='12' r='1.3'/><animate attributeName='opacity' values='0;1;1;.2;0' dur='1.6s' repeatCount='indefinite' keyTimes='0;.08;.45;.8;1' begin='-0.8s'/></g><g transform='rotate(35 18 6)'><ellipse cx='18' cy='6' rx='2' ry='2.7'/><circle cx='18' cy='10' r='1.3'/><animate attributeName='opacity' values='0;1;1;.2;0' dur='1.6s' repeatCount='indefinite' keyTimes='0;.08;.45;.8;1' begin='-0.4s'/></g></g>", still: "<g fill='currentColor'><g transform='rotate(35 5 17)'><ellipse cx='5' cy='17' rx='2' ry='2.7'/><circle cx='5' cy='21' r='1.3'/></g><g transform='rotate(35 10 17)'><ellipse cx='10' cy='17' rx='2' ry='2.7'/><circle cx='10' cy='21' r='1.3'/></g><g transform='rotate(35 12 8)'><ellipse cx='12' cy='8' rx='2' ry='2.7'/><circle cx='12' cy='12' r='1.3'/></g><g transform='rotate(35 18 6)'><ellipse cx='18' cy='6' rx='2' ry='2.7'/><circle cx='18' cy='10' r='1.3'/></g></g>" },
    // Una rama que se abre en dos y lleva una copia a cada lado.
    subagent_fork: icono('Subagente bifurcado', (a, vivo) => {
      const rama = (x) => `M12 20.5V15.5C12 10 ${x} 11 ${x} 4.5`;
      const copia = (x) => `<circle cx='${vivo ? 0 : x}' cy='${vivo ? 0 : 4.5}' r='3' ${lleno}>${a(recorre(rama(x), 1.4))}${a(anima('opacity', '1;1;0', 1.4, '0;.85;1'))}</circle>`;
      return `<path d='${rama(5)}${rama(19)}' ${trazo(1.8)} opacity='.45'/><circle cx='12' cy='20.5' r='2.6' ${lleno}/>${copia(5)}${copia(19)}`;
    }),

    // Gemelos que saltan por turnos.
    subagent_gemini: icono('Subagente Gemini', (a) => {
      const gemelo = (x, saltos) => `<g>${a(transforma('translate', saltos, 1.2, '0;.25;.5;.75;1'))}<circle cx='${x}' cy='9' r='3.2' ${lleno}/><path d='M${x - 4} 20.5v-2a4 4 0 0 1 8 0v2z' ${lleno}/></g>`;
      return `${gemelo(6.5, '0 0;0 -4.5;0 0;0 0;0 0')}${gemelo(17.5, '0 0;0 0;0 0;0 -4.5;0 0')}<path d='M2 23H22' ${trazo(1.4)} opacity='.4'/>`;
    }),

    // El plan: un camino punteado que avanza hacia la bandera.
    subagent_plan: icono('Subagente planificador', (a) => `<path d='M4.5 20H11C15.5 20 15.5 13.5 11 13.5H9C4.5 13.5 4.5 6.5 9 6.5H13' ${trazo(2.2)} stroke-dasharray='2 3.4'>${a(anima('stroke-dashoffset', '5.4;0', 0.8))}</path><circle cx='4' cy='20' r='2.4' ${lleno}/><path d='M16 13V2.5' ${trazo(2.2)}/><path d='M16 2.5h6.5l-2 3.25 2 3.25H16z' ${lleno}/>`),

    // Un sello que baja y deja el visto bueno.
    authorized_subagent: icono('Subagente autorizado', (a) => `<g ${lleno}>${a(transforma('translate', '0 0;0 7;0 7;0 0;0 0', 1.6, '0;.25;.4;.55;1'))}<circle cx='12' cy='4' r='3'/><rect x='10.3' y='5' width='3.4' height='5'/><rect x='5' y='9' width='14' height='4' rx='1.3'/></g><path d='M7 18.5l3.5 3.5 7-7' ${trazo(2.6)}>${a(anima('opacity', '0;0;1;1;0', 1.6, '0;.42;.55;.92;1'))}</path>`),

    // Una cabeza de agente que mira a un lado y al otro mientras espera.
    wait_agent: icono('Esperar a un subagente', (a) => `<rect x='2.5' y='7' width='19' height='14.5' rx='4.5' ${trazo(2)}/><path d='M12 7V4' ${trazo(2)}/><circle cx='12' cy='3' r='2' ${lleno}/><g ${lleno}>${a(transforma('translate', '0 0;-2.6 0;-2.6 0;2.6 0;2.6 0;0 0', 2.4, '0;.14;.4;.55;.85;1'))}<circle cx='8.8' cy='14' r='2.2'/><circle cx='15.2' cy='14' r='2.2'/></g>`),

    // Un avión de papel que sale.
    send_message: icono('Enviar mensaje', (a) => `<g ${lleno}>${a(transforma('translate', '-7 7;0 0;0 0;10 -10', 1.4, '0;.3;.6;1'))}${a(anima('opacity', '0;1;1;0', 1.4, '0;.25;.7;1'))}<path d='M20.5 2.5L2 9.5l7 3.5z'/><path d='M22 4L11 15l4 7z'/></g><path d='M3 17.5l3-3M6 22l3.5-3.5' ${trazo(1.6)} opacity='.45'/>`),

    // Una barrera que cae y corta el paso.
    interrupt_agent: icono('Interrumpir subagente', (a) => `<rect x='2.5' y='11' width='5.5' height='11' rx='1.5' ${lleno}/><path d='M1.5 22.5H14' ${trazo(1.6)}/><g>${a(transforma('rotate', '-60 5 13;0 5 13;-10 5 13;0 5 13;0 5 13;-60 5 13', 1.6, '0;.25;.34;.43;.8;1'))}<path d='M5 13H21' fill='none' stroke='currentColor' stroke-width='4.4' stroke-dasharray='6 2.2 3 2.2'/></g>`),

    // Una credencial que se balancea de su cinta.
    list_agents: { name: "Listar subagentes", body: "<g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><g><path d='M12 1.500v4'/><rect x='4' y='5.500' width='16' height='16' rx='2.500'/><circle cx='12' cy='11' r='2.600' fill='currentColor'/><path d='M8 17.500h8'/><animateTransform attributeName='transform' type='rotate' values='-12 12 1.500;12 12 1.500;-12 12 1.500' dur='1.6s' repeatCount='indefinite'/></g></g>", still: "<g fill='none' stroke='currentColor' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'><g><path d='M12 1.500v4'/><rect x='4' y='5.500' width='16' height='16' rx='2.500'/><circle cx='12' cy='11' r='2.600' fill='currentColor'/><path d='M8 17.500h8'/></g></g>" },
    // Una escoba que barre.
    delete_subagents: icono('Borrar subagentes', (a) => `<g>${a(transforma('rotate', '18 16 5;-18 16 5;18 16 5', 1))}<path d='M18.5 2L12.5 12' ${trazo(2.6)}/><path d='M9.5 10l7.5 5-4 7c-3-.5-6.5-2.5-8.5-5z' ${lleno}/></g><circle cx='19' cy='20.5' r='1.7' ${lleno}>${a(transforma('translate', '-2 0;3.5 -2', 1))}${a(anima('opacity', '1;0', 1))}</circle><circle cx='21' cy='16.5' r='1.2' ${lleno}>${a(transforma('translate', '-1 1;2 -3', 1))}${a(anima('opacity', '1;0', 1))}</circle>`),

    // Una balanza: dos miradas que se pesan.
    cross_review: icono('Revisión cruzada', (a) => {
      const plato = (x, valores) => `<g>${a(transforma('translate', valores, 1.6))}<path d='M${x} 7l-2.8 7M${x} 7l2.8 7' ${trazo(1.3)}/><path d='M${x - 3.6} 14h7.2a3.6 3.6 0 0 1-7.2 0z' ${lleno}/></g>`;
      return `<path d='M12 4V21M7 21.5H17' ${trazo(2)}/><circle cx='12' cy='4.5' r='2.2' ${lleno}/><path d='M4.5 7H19.5' ${trazo(2)}>${a(transforma('rotate', '-20 12 7;20 12 7;-20 12 7', 1.6))}</path>${plato(4.5, '0.4 2.6;0.4 -2.6;0.4 2.6')}${plato(19.5, '-0.4 -2.6;-0.4 2.6;-0.4 -2.6')}`;
    }),

    // La roca que sube la cuesta y vuelve a rodar: el bucle que insiste.
    ralph: icono('Bucle Ralph', (a) => `<path d='M2 22.5H22.5V10z' ${lleno}/><g>${a(transforma('translate', '0 0;15 -9.2;0 0', 1.8, '0;.72;1'))}<circle cx='4.2' cy='15' r='3.5' ${trazo(1.8)}/><path d='M4.2 15h3' ${trazo(1.8)}>${a(transforma('rotate', '0 4.2 15;290 4.2 15;0 4.2 15', 1.8, '0;.72;1'))}</path></g>`),

    // Un paso que recorre el flujo de cuadro en cuadro.
    workflow: icono('Flujo de trabajo', (a, vivo) => `<g ${trazo(1.6)}><rect x='2' y='2' width='7' height='7' rx='1.5'/><rect x='15' y='8.5' width='7' height='7' rx='1.5'/><rect x='2' y='15' width='7' height='7' rx='1.5'/><path d='M9 5.5H15.5Q18.5 5.5 18.5 8.5M18.5 15.5Q18.5 18.5 15.5 18.5H9' opacity='.6'/></g><circle cx='${vivo ? 0 : 5.5}' cy='${vivo ? 0 : 5.5}' r='3.2' ${lleno}>${a(recorre('M5.5 5.5H15.5Q18.5 5.5 18.5 8.5V15.5Q18.5 18.5 15.5 18.5H5.5', 1.8))}</circle>`),

    // Cartas que se abren en abanico: el catálogo de modelos.
    list_subagent_models: icono('Modelos de subagente', (a) => {
      const carta = (angulo, opacidad) => `<g opacity='${opacidad}' transform='rotate(${angulo} 12 21.5)'>${a(transforma('rotate', `0 12 21.5;${angulo} 12 21.5;${angulo} 12 21.5;0 12 21.5`, 1.6, '0;.35;.7;1'))}<rect x='8.8' y='3' width='6.4' height='13.5' rx='1.8' ${lleno}/></g>`;
      return `${carta(-31, '.45')}${carta(31, '.45')}${carta(0, '1')}<circle cx='12' cy='21' r='2' ${lleno}/>`;
    }),
    // Una perilla que salta entre tres posiciones.
    select_subagent_model: icono('Elegir modelo', (a) => `<circle cx='12' cy='14.5' r='7' ${trazo(2)}/><circle cx='2.8' cy='9' r='1.8' ${lleno}/><circle cx='12' cy='3' r='1.8' ${lleno}/><circle cx='21.2' cy='9' r='1.8' ${lleno}/><path d='M12 14.5V9.5' ${trazo(3)}>${a(transforma('rotate', '-60 12 14.5;-60 12 14.5;0 12 14.5;0 12 14.5;60 12 14.5;60 12 14.5;-60 12 14.5', 1.8, '0;.22;.3;.55;.63;.88;1'))}</path>`),

    // Antena parabólica: un agente externo al otro lado.
    acp_: {
      prefix: true,
      ...icono('Agente externo (ACP)', (a) => `<path d='M2.5 8.5a10.8 10.8 0 0 0 13 13z' ${lleno}/><path d='M9 15l4-4M7 19.5L5 22.5h7' ${trazo(2)}/><circle cx='13' cy='11' r='2' ${lleno}/><path d='M13 6.5a4.5 4.5 0 0 1 4.5 4.5' ${trazo(2.2)}>${a(anima('opacity', '0;1;1;0;0', 1.4, '0;.15;.6;.8;1'))}</path><path d='M13 2a9 9 0 0 1 9 9' ${trazo(2.2)}>${a(anima('opacity', '0;0;1;1;0', 1.4, '0;.3;.45;.8;1'))}</path>`),
    },
  };

  return { shapes, loaders, tools };
}
