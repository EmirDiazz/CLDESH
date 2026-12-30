// Paquete 2: cargas de agua y naturaleza, y las animaciones de consola, trabajos, web, escritorio y navegador.

export default function pack(kit) {
  const { PETAL_STROKE, CORE, round, cubic, straight, four } = kit;

  // --- Geometría -------------------------------------------------------------------------------------------------
  const curva = (...points) => cubic(points.map(([x, y]) => [round(x), round(y)]));
  const recta = (x0, y0, x1, y1) => straight([round(x0), round(y0)], [round(x1), round(y1)]);
  const giro = (degrees) => [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];

  /** Lágrima que nace en (x, y) y apunta a `degrees`; llega a 3/4 de `along`. `k` la aplasta hacia el centro en x. */
  const lagrima = (x, y, degrees, along, side, k = 1) => {
    const [c, s] = giro(degrees);
    const tirador = (sign) => [x + along * c - sign * side * s, y + along * s + sign * side * c];
    return curva(...[[x, y], tirador(1), tirador(-1), [x, y]].map(([px, py]) => [12 + (px - 12) * k, py]));
  };
  /** Media elipse centrada en x = 12; `dir` -1 es la mitad de arriba y 1 la de abajo. */
  const media = (cy, rx, ry, dir) => curva([12 - rx, cy], [12 - rx, cy + (dir * ry * 4) / 3], [12 + rx, cy + (dir * ry * 4) / 3], [12 + rx, cy]);

  // Gota: dos mitades que, rellenas, forman una sola.
  const gota = (tip, bottom, wide) => {
    const mitad = (s) => curva([12 - s * 0.15, tip], [12 + s * 2.5, tip + (bottom - tip) * 0.32], [12 + s * wide, bottom], [12 - s * 0.15, bottom]);
    return four([mitad(1), mitad(-1), mitad(-1), mitad(1)]);
  };
  // Ondas: dos anillos concéntricos vistos en perspectiva.
  const ondas = (chica, grande, cy = 12, chato = 0.55) => four([
    media(cy, chica, chica * chato, -1), media(cy, grande, grande * chato, -1),
    media(cy, chica, chica * chato, 1), media(cy, grande, grande * chato, 1),
  ]);
  // Oleaje: dos líneas de agua, cada una de dos tramos en S, en contrafase.
  const oleaje = (alto, dx) => {
    const tramo = (x0, x1, y, a) => curva([x0, y], [x0 + (x1 - x0) / 3, y - a], [x0 + (2 * (x1 - x0)) / 3, y + a], [x1, y]);
    return four([tramo(2 + dx, 12 + dx, 8, alto), tramo(2 - dx, 12 - dx, 16, -alto), tramo(12 - dx, 22 - dx, 16, -alto), tramo(12 + dx, 22 + dx, 8, alto)]);
  };
  // Lluvia: cuatro columnas; los pétalos arriba y abajo caen en una fase y los de los lados en la otra.
  const ALTURAS = [2, 9, 16.5];
  const chaparron = (a, b) => four([[4.5, a], [9.5, b], [14.5, a], [19.5, b]].map(([x, alto]) => lagrima(x, ALTURAS[alto], 90, 7, 4)));
  // Medusa: la campana y tres tentáculos.
  const medusa = (y, half, top, sway) => {
    const tentaculo = (x, s) => curva([x, y + 2], [x - s, y + 4.8], [x + s, y + 7.2], [x, y + 10]);
    return four([
      curva([12 - half, y], [12 - half, top], [12 + half, top], [12 + half, y]),
      tentaculo(12 - half * 0.66, sway), tentaculo(12, -sway), tentaculo(12 + half * 0.66, sway),
    ]);
  };
  // Brote: tallo, dos hojas y el suelo.
  const brote = (alto, hoja, izquierda, derecha) => four([
    curva([12, 21.5], [11, 21.5 - alto / 3], [12.8, 21.5 - (2 * alto) / 3], [12, 21.5 - alto]),
    lagrima(12, 21.5 - alto, izquierda, hoja, hoja * 0.9),
    curva([4.5, 22], [9, 20.8], [15, 20.8], [19.5, 22]),
    lagrima(12, 21.5 - alto, derecha, hoja, hoja * 0.9),
  ]);
  // Hoja: nervio, dos bordes y cabito, orientados según `degrees` (hacia la punta).
  const hojaSeca = (cx, cy, degrees) => {
    const [c, s] = giro(degrees);
    const p = (a, b) => [cx + a * c - b * s, cy + a * s + b * c];
    const borde = (sign) => curva(p(7, 0), p(3.5, sign * 6.2), p(-4, sign * 6.2), p(-6, 0));
    return four([recta(...p(4, 0), ...p(-6, 0)), borde(1), curva(p(-6, 0), p(-7, 0), p(-8, 0.4), p(-9, 1.4)), borde(-1)]);
  };
  // Viento: tres pétalos sueltos y una ráfaga.
  const rafaga = (x0, y0, x1, y1) => curva([x0, y0], [x0 + 5, y0 - 3], [x1 - 5, y1 + 3], [x1, y1]);
  const suelto = (x, y, degrees) => lagrima(x - 2.5 * giro(degrees)[0], y - 2.5 * giro(degrees)[1], degrees, 6.8, 7);
  const viento = (a, linea, b, c) => four([suelto(...a), rafaga(...linea), suelto(...b), suelto(...c)]);
  // Loto: tres pétalos sobre el agua.
  const petaloLoto = (x, y, ancho) => {
    const [dx, dy] = [12 - x, 17.5 - y];
    return lagrima(x, y, (Math.atan2(dy, dx) * 180) / Math.PI, Math.hypot(dx, dy) / 0.75, ancho);
  };
  const loto = (x, y, cima, agua) => four([
    petaloLoto(12, cima, 13),
    petaloLoto(x, y, 9),
    curva([3, 21.2], [8, 21.2 - agua], [16, 21.2 + agua], [21, 21.2]),
    petaloLoto(24 - x, y, 9),
  ]);
  // Pez: lomo, cola, panza y una burbuja.
  const pez = (dy, cola, bx, by) => four([
    curva([20.5, 12.2 + dy], [17, 4.5 + dy], [11.5, 4.5 + dy], [7, 12.2 + dy]),
    curva([2.5, 7 + dy + cola], [11, 11.5 + dy], [11, 12.5 + dy], [2.5, 17 + dy + cola]),
    curva([20.5, 11.8 + dy], [17, 19.5 + dy], [11.5, 19.5 + dy], [7, 11.8 + dy]),
    lagrima(bx, by, 270, 0.8, 2.4),
  ]);
  // Mariposa: dos alas grandes arriba y dos chicas abajo; `k` las pliega.
  const mariposa = (k, dy) => four([
    lagrima(12.8, 11.5 + dy, -31, 14.2, 16, k),
    lagrima(11.2, 11.5 + dy, 211, 14.2, 16, k),
    lagrima(11.2, 14 + dy, 118, 9, 8, k),
    lagrima(12.8, 14 + dy, 62, 9, 8, k),
  ]);
  // Amanecer: tres rayos y el horizonte; el sol es el centro del logo.
  const sol = (horizonte, desde, hasta) => {
    const rayo = (degrees) => {
      const [c, s] = giro(degrees);
      return recta(12 + desde * c, 12 + desde * s, 12 + hasta * c, 12 + hasta * s);
    };
    return four([rayo(270), rayo(207), recta(2.5, horizonte, 21.5, horizonte), rayo(333)]);
  };

  const shapes = {
    p2GotaNace: gota(2, 11.5, 8),
    p2GotaLlena: gota(2.5, 14, 10),
    p2GotaCae: gota(8, 21.5, 7),
    p2Salpica: four([
      lagrima(12, 13, 270, 7, 5),
      lagrima(7.5, 16.5, 222, 6.5, 4.5),
      media(21, 8.5, 3.2, -1),
      lagrima(16.5, 16.5, 318, 6.5, 4.5),
    ]),
    p2Charco: ondas(3, 6, 18.5, 0.34),
    p2Aros: ondas(5.5, 10.8, 18.5, 0.34),
    p2OndasA: ondas(4.6, 8),
    p2OndasB: ondas(7.6, 11.3),
    p2OlaA: oleaje(8.5, -1),
    p2OlaB: oleaje(-8.5, 1),
    p2Lluvia1: chaparron(0, 1),
    p2Lluvia2: chaparron(1, 2),
    p2Lluvia3: chaparron(1, 0),
    p2Lluvia4: chaparron(2, 1),
    p2MedusaA: medusa(12, 8.5, 1.5, 3.2),
    p2MedusaB: medusa(10, 5.8, 0.6, 0.8),
    p2MedusaC: medusa(12.5, 8.8, 2.4, -3.2),
    p2Semilla: brote(1.5, 3.2, 240, 300),
    p2Tallo: brote(8.5, 4.6, 248, 292),
    p2Brote: brote(9.8, 11.5, 207, -27),
    p2BroteMece: brote(10.2, 11.5, 222, -12),
    p2HojaA: hojaSeca(9, 8, -45),
    p2HojaB: hojaSeca(14.5, 11, -135),
    p2HojaC: hojaSeca(9.5, 14, -45),
    p2HojaD: hojaSeca(13, 17.5, -8),
    p2VientoA: viento([6, 5, 20], [1.5, 21, 13, 20.5], [4, 15.5, -30], [10.5, 10.5, 150]),
    p2VientoB: viento([10.5, 4.5, 80], [3, 21, 19, 20.5], [8.5, 15, 25], [15, 10, 215]),
    p2VientoC: viento([15, 5, 160], [7.5, 20.5, 22.5, 21], [13.5, 16, -15], [19.5, 10.5, 110]),
    p2VientoD: viento([19.5, 4.5, 130], [10, 21, 22.5, 20], [18.5, 15.5, 40], [14, 9.5, 35]),
    p2LotoCerrado: loto(7, 6.5, 3, 3),
    p2LotoAbierto: loto(2, 10.5, 3.5, 5),
    p2LotoOndea: loto(1.8, 11.5, 3.5, -5),
    p2PezA: pez(0.4, 2.2, 21.5, 8),
    p2PezB: pez(-0.6, -2.2, 21, 6),
    p2PezC: pez(0.4, 2.2, 21.8, 4),
    p2PezD: pez(-0.6, -2.2, 21, 2.5),
    p2Alas: mariposa(1, 0.4),
    p2AlasJuntas: mariposa(0.28, -1.2),
    // Al alba los rayos quedan escondidos dentro del sol.
    p2Alba: sol(14.5, 0.2, 0.7),
    p2Sol: sol(21, 6.8, 10.2),
    p2SolBrilla: sol(21, 7.4, 8.4),
  };

  // --- Cargas ----------------------------------------------------------------------------------------------------
  /** El centro desaparece mientras dura la figura y vuelve al final. */
  const sinCentro = (desde = 0.14, hasta = 0.86) => [[0, CORE], [desde, 0], [hasta, 0], [1, CORE]];
  /** Un grosor fijo entre `desde` y `hasta`. */
  const grosor = (width, desde = 0.14, hasta = 0.84) => [[0, PETAL_STROKE], [desde, width], [hasta, width], [1, PETAL_STROKE]];

  const loaders = {
    gota: {
      name: 'Gota que salpica',
      seconds: 2.2,
      shape: [[0, 'petals'], [0.08, 'buds'], [0.18, 'p2GotaNace'], [0.3, 'p2GotaLlena'], [0.44, 'p2GotaCae'], [0.53, 'p2Salpica'], [0.66, 'p2Charco'], [0.82, 'p2Aros'], [0.94, 'bloom'], [1, 'petals']],
      core: sinCentro(0.12, 0.86),
      stroke: [[0, PETAL_STROKE], [0.44, PETAL_STROKE], [0.53, 1.8], [0.66, 1.9], [0.82, 1.5], [1, PETAL_STROKE]],
      hollow: [0.6, 0.88],
      pose: { shape: 'p2Salpica', stroke: 1.8, core: 0 },
    },
    ondas: {
      name: 'Ondas en el agua',
      seconds: 2.4,
      shape: [[0, 'petals'], [0.14, 'p2OndasA'], [0.44, 'p2OndasB'], [0.5, 'p2OndasA'], [0.82, 'p2OndasB'], [0.94, 'bloom'], [1, 'petals']],
      core: [[0, CORE], [0.14, 2.3], [0.42, 1], [0.5, 2.6], [0.82, 1], [1, CORE]],
      // Grosor cero al recoger los anillos: el salto hacia adentro no se ve.
      stroke: [[0, PETAL_STROKE], [0.14, 2.1], [0.34, 1.6], [0.44, 0], [0.5, 0], [0.58, 2.1], [0.74, 1.6], [0.86, 1], [1, PETAL_STROKE]],
      hollow: [0.08, 0.88],
      pose: { shape: 'p2OndasB', stroke: 1.6, core: 2.2, hollow: true },
    },
    oleaje: {
      name: 'Oleaje',
      seconds: 2.2,
      shape: [[0, 'petals'], [0.15, 'p2OlaA'], [0.31, 'p2OlaB'], [0.47, 'p2OlaA'], [0.63, 'p2OlaB'], [0.8, 'p2OlaA'], [0.94, 'bloom'], [1, 'petals']],
      core: sinCentro(),
      stroke: grosor(2.5, 0.15, 0.8),
      hollow: [0.08, 0.88],
      pose: { shape: 'p2OlaA', stroke: 2.5, core: 0, hollow: true },
    },
    lluvia: {
      name: 'Lluvia',
      seconds: 2.4,
      shape: [[0, 'petals'], [0.14, 'p2Lluvia1'], [0.265, 'p2Lluvia2'], [0.275, 'p2Lluvia3'], [0.4, 'p2Lluvia4'], [0.41, 'p2Lluvia1'],
        [0.535, 'p2Lluvia2'], [0.545, 'p2Lluvia3'], [0.67, 'p2Lluvia4'], [0.68, 'p2Lluvia1'], [0.81, 'p2Lluvia2'], [0.93, 'bloom'], [1, 'petals']],
      core: sinCentro(0.12, 0.86),
      stroke: grosor(2, 0.14, 0.81),
      pose: { shape: 'p2Lluvia1', stroke: 2, core: 0 },
    },
    medusa: {
      name: 'Medusa',
      seconds: 2.6,
      shape: [[0, 'petals'], [0.14, 'p2MedusaA'], [0.32, 'p2MedusaB'], [0.52, 'p2MedusaC'], [0.68, 'p2MedusaB'], [0.84, 'p2MedusaA'], [0.94, 'bloom'], [1, 'petals']],
      core: sinCentro(),
      stroke: grosor(1.9),
      pose: { shape: 'p2MedusaA', stroke: 1.9, core: 0 },
    },
    brote: {
      name: 'Brote',
      seconds: 2.5,
      shape: [[0, 'petals'], [0.16, 'p2Semilla'], [0.36, 'p2Tallo'], [0.58, 'p2Brote'], [0.72, 'p2BroteMece'], [0.85, 'p2Brote'], [0.95, 'bloom'], [1, 'petals']],
      core: sinCentro(0.12, 0.88),
      stroke: grosor(2, 0.16, 0.85),
      pose: { shape: 'p2Brote', stroke: 2, core: 0 },
    },
    hojacae: {
      name: 'Hoja que cae',
      seconds: 2.8,
      shape: [[0, 'petals'], [0.16, 'p2HojaA'], [0.38, 'p2HojaB'], [0.59, 'p2HojaC'], [0.77, 'p2HojaD'], [0.85, 'p2HojaD'], [0.95, 'bloom'], [1, 'petals']],
      core: sinCentro(0.12, 0.9),
      stroke: grosor(1.8, 0.16, 0.85),
      hollow: [0.08, 0.91],
      pose: { shape: 'p2HojaA', stroke: 1.8, core: 0, hollow: true },
    },
    vendaval: {
      name: 'Pétalos al viento',
      seconds: 2.2,
      shape: [[0, 'petals'], [0.18, 'p2VientoA'], [0.38, 'p2VientoB'], [0.57, 'p2VientoC'], [0.75, 'p2VientoD'], [0.92, 'bloom'], [1, 'petals']],
      core: sinCentro(0.16, 0.84),
      stroke: grosor(1.5),
      pose: { shape: 'p2VientoB', stroke: 1.5, core: 0 },
    },
    loto: {
      name: 'Loto en el agua',
      seconds: 2.8,
      shape: [[0, 'petals'], [0.18, 'p2LotoCerrado'], [0.46, 'p2LotoAbierto'], [0.66, 'p2LotoOndea'], [0.83, 'p2LotoCerrado'], [0.94, 'bloom'], [1, 'petals']],
      core: sinCentro(0.14, 0.86),
      stroke: grosor(1.6, 0.18, 0.83),
      pose: { shape: 'p2LotoAbierto', stroke: 1.6, core: 0 },
    },
    pez: {
      name: 'Pez con burbuja',
      seconds: 2,
      shape: [[0, 'petals'], [0.16, 'p2PezA'], [0.34, 'p2PezB'], [0.52, 'p2PezC'], [0.72, 'p2PezD'], [0.9, 'bloom'], [1, 'petals']],
      core: sinCentro(0.13, 0.86),
      stroke: grosor(1.6, 0.16, 0.72),
      pose: { shape: 'p2PezA', stroke: 1.6, core: 0 },
    },
    mariposa: {
      name: 'Mariposa',
      seconds: 1.8,
      shape: [[0, 'petals'], [0.15, 'p2Alas'], [0.3, 'p2AlasJuntas'], [0.45, 'p2Alas'], [0.6, 'p2AlasJuntas'], [0.76, 'p2Alas'], [0.92, 'bloom'], [1, 'petals']],
      core: [[0, CORE], [0.15, 1.5], [0.76, 1.5], [1, CORE]],
      pose: { shape: 'p2Alas', stroke: PETAL_STROKE, core: 1.5 },
    },
    amanecer: {
      name: 'Amanecer',
      seconds: 2.6,
      shape: [[0, 'petals'], [0.18, 'p2Alba'], [0.48, 'p2Sol'], [0.63, 'p2SolBrilla'], [0.78, 'p2Sol'], [0.92, 'bloom'], [1, 'petals']],
      core: [[0, CORE], [0.18, 2.4], [0.48, 4.6], [0.63, 4.9], [0.78, 4.6], [1, CORE]],
      stroke: grosor(2.3, 0.18, 0.78),
      pose: { shape: 'p2Sol', stroke: 2.3, core: 4.6 },
    },
  };

  // --- Herramientas ----------------------------------------------------------------------------------------------
  const SUAVE = '.45 0 .2 1';
  const anima = (attribute, values, dur, extra = '') => `<animate attributeName='${attribute}' values='${values}' dur='${dur}s'${extra} repeatCount='indefinite'/>`;
  const mueve = (type, values, dur, extra = '') => `<animateTransform attributeName='transform' type='${type}' values='${values}' dur='${dur}s'${extra} repeatCount='indefinite'/>`;
  const tiempos = (times) => ` keyTimes='${times}'`;
  const suave = (times) => ` keyTimes='${times}' calcMode='spline' keySplines='${times.split(';').slice(1).map(() => SUAVE).join(';')}'`;
  const saltos = (times) => ` keyTimes='${times}' calcMode='discrete'`;
  const linea = (inner, width = 1.8) => `<g fill='none' stroke='currentColor' stroke-width='${width}' stroke-linecap='round' stroke-linejoin='round'>${inner}</g>`;
  /** `dibujo` recibe `m`, que deja pasar la animación o la quita para la versión quieta. */
  const herramienta = (name, dibujo) => ({ name, body: dibujo((movimiento) => movimiento), still: dibujo(() => '') });

  const tools = {
    // El cursor de PowerShell: la flecha empuja hacia adelante.
    pwsh: herramienta('PowerShell', (m) => linea(
      `<path d='M4 5L11.5 11.5L4 18'>${m(mueve('translate', '0 0;4.5 0;0 0;0 0', 1.2, suave('0;.25;.55;1')))}</path><path d='M13 20H21'/>`, 2.6)),
    // Signo «$» con un cursor de bloque que parpadea.
    bash: herramienta('Bash', (m) => linea(
      `<path d='M11 7.8C10.2 6.5 9 6 7.5 6C5.4 6 4 7.2 4 9C4 12.8 11 11.2 11 15C11 16.8 9.6 18 7.5 18C6 18 4.6 17.4 3.8 16.2M7.5 3V21'/>`, 2)
      + `<rect x='14.5' y='5.5' width='7' height='13' rx='1' fill='currentColor'>${m(anima('opacity', '1;0', 1.1, saltos('0;.55')))}</rect>`),
    // Las filas de la lista entran una tras otra.
    job_list: herramienta('Listar trabajos', (m) => linea([[5, '.04;.2'], [12, '.24;.42'], [19, '.46;.64']].map(([y, turno]) => {
      const reloj = suave(`0;${turno};.9;1`);
      return `<g><circle cx='4' cy='${y}' r='1.8' fill='currentColor' stroke='none'/><path d='M9.5 ${y}H21'/>${
        m(mueve('translate', '-2 0;-2 0;0 0;0 0;-2 0', 1.8, reloj))}${m(anima('opacity', '.2;.2;1;1;.2', 1.8, reloj))}</g>`;
    }).join(''), 2.2)),
    // La hoja con la salida va saliendo de la impresora.
    job_output: herramienta('Salida de un trabajo', (m) => linea(
      `<path d='M7 7.5V2.5H17V7.5M7 17H2.5V7.5H21.5V17H17'/><path d='M7 13H17V22H7Z'>${
        m(anima('d', 'M7 13H17V14H7Z;M7 13H17V22H7Z;M7 13H17V22H7Z', 1.5, suave('0;.75;1')))}</path><path d='M10 17.5H14'>${
        m(anima('opacity', '0;0;1;1', 1.5, tiempos('0;.5;.75;1')))}</path>`, 2)),
    // Una cruz cae como un sello sobre la señal de alto.
    job_kill: herramienta('Detener trabajo', (m) => linea(
      `<path d='M8 2.5H16L21.5 8V16L16 21.5H8L2.5 16V8Z'/><g transform='translate(12 12)'><path d='M-3.6 -3.6L3.6 3.6M3.6 -3.6L-3.6 3.6' stroke-width='2.6'>${
        m(mueve('scale', '1.7;1;.9;1;1.7', 1.4, tiempos('0;.2;.28;.85;1')))}${m(anima('opacity', '0;1;1;0', 1.4, tiempos('0;.2;.85;1')))}</path></g>`)),
    // Monitor con el trazo que se va dibujando.
    monitor_output: herramienta('Vigilar la salida', (m) => linea(
      `<rect x='2' y='3' width='20' height='14.5' rx='2.5'/><path d='M8 21.5H16M12 18V21'/><path d='M5.5 11H8L10.5 6.5L13.5 14.5L15.5 11H18.5' pathLength='10' stroke-dasharray='10 10'>${
        m(anima('stroke-dashoffset', '10;0;0;-10', 1.6, tiempos('0;.45;.65;1')))}</path>`)),
    // La flecha baja desde la nube.
    web_fetch: herramienta('Traer una página', (m) => linea(
      `<path d='M7.5 14.5H7C4.5 14.5 2.5 12.8 2.5 10.5C2.5 8.2 4.4 6.4 6.8 6.6C7.6 4.2 9.6 2.8 12 2.8C15 2.8 17.3 5 17.4 7.8C19.8 7.8 21.5 9.2 21.5 11.2C21.5 13.1 19.9 14.5 17.5 14.5H16.5'/>`
      + `<path d='M12 10V19.5M8.5 16L12 19.5L15.5 16' stroke-width='2.3'>${m(mueve('translate', '0 -3;0 2;0 2', 1.1, suave('0;.7;1')))}${m(anima('opacity', '0;1;1;0', 1.1, tiempos('0;.25;.75;1')))}</path>`)),
    // Lupa con un globo que gira dentro.
    web_search: herramienta('Buscar en la web', (m) => linea(
      `<circle cx='10.3' cy='10.3' r='8'/><path d='M2.5 10.3H18' stroke-width='1.5'/><ellipse cx='10.3' cy='10.3' rx='3.6' ry='8' stroke-width='1.5'>${
        m(anima('rx', '8;.1;8', 1.8))}</ellipse><path d='M16.5 16.5L21.5 21.5' stroke-width='3'/>`)),
    // Dos ventanas que se intercambian rodeándose.
    desktop_windows: herramienta('Ver ventanas', (m) => linea([[2, 3, '0 0;10.5 0;10.5 9.5;0 9.5;0 0'], [12.5, 12.5, '0 0;-10.5 0;-10.5 -9.5;0 -9.5;0 0']].map(
      ([x, y, recorrido]) => `<g><rect x='${x}' y='${y}' width='9.5' height='8.5' rx='1.5'/><path d='M${x} ${y + 3}H${x + 9.5}'/>${
        m(mueve('translate', recorrido, 2.4, suave('0;.25;.5;.75;1')))}</g>`).join(''))),
    // Las esquinas del encuadre se cierran y salta el destello.
    desktop_screenshot: herramienta('Capturar la pantalla', (m) => linea(
      `<g transform='translate(12 12)'><path d='M-9 -4V-7.5Q-9 -9 -7.5 -9H-4M4 -9H7.5Q9 -9 9 -7.5V-4M9 4V7.5Q9 9 7.5 9H4M-4 9H-7.5Q-9 9 -9 7.5V4' stroke-width='2.2'>${
        m(mueve('scale', '1.1;.78;1.1;1.1', 1.4, suave('0;.3;.6;1')))}</path><circle r='3.6' fill='currentColor' stroke='none'>${
        m(anima('opacity', '0;0;1;0;0', 1.4, tiempos('0;.27;.33;.65;1')))}${m(anima('r', '2;2;5;3;2', 1.4, tiempos('0;.27;.38;.65;1')))}</circle></g>`)),
    // Teclas que se hunden una a una.
    desktop_input: herramienta('Teclado y ratón', (m) => {
      const pulsa = (desde) => {
        const hasta = Number((desde + 0.2).toFixed(1));
        const [valores, times] = desde === 0 ? ['1;.3', '0;.2'] : hasta === 1 ? ['.3;1', `0;${desde}`] : ['.3;1;.3', `0;${desde};${hasta}`];
        return m(anima('opacity', valores, 1.2, saltos(times)));
      };
      return linea(`<rect x='1.8' y='5' width='20.4' height='14.5' rx='2.5'/>`)
        + [[4.6, 0], [8.8, 0.4], [13, 0.2], [17.2, 0.6]].map(([x, desde]) => `<rect x='${x}' y='8' width='2.4' height='2.8' rx='.5' fill='currentColor'>${pulsa(desde)}</rect>`).join('')
        + `<rect x='7' y='14' width='10' height='2.2' rx='1' fill='currentColor'>${pulsa(0.8)}</rect>`;
    }),
    // Portapapeles que se va llenando renglón a renglón.
    desktop_clipboard: herramienta('Portapapeles', (m) => linea(
      `<path d='M8 4.5H6Q4.5 4.5 4.5 6V20Q4.5 21.5 6 21.5H18Q19.5 21.5 19.5 20V6Q19.5 4.5 18 4.5H16'/><rect x='8.5' y='2.5' width='7' height='4' rx='1' fill='currentColor'/>${
        [['M8.5 11H15.5', '0;.2'], ['M8.5 14.5H15.5', '0;.45'], ['M8.5 18H12.5', '0;.7']].map(([d, times]) => `<path d='${d}' stroke-width='2.1'>${
          m(anima('opacity', '0;1', 1.6, saltos(times)))}</path>`).join('')}`)),
    // Una ventana se maximiza, se minimiza a la barra y vuelve.
    desktop_window_control: herramienta('Controlar la ventana', (m) => {
      const pasos = (normal, grande, chica) => m(anima('d', [normal, normal, grande, grande, chica, chica, normal].join(';'), 2.4, suave('0;.15;.35;.5;.65;.8;1')));
      return linea(`<path d='M6 6H18V17H6Z'>${pasos('M6 6H18V17H6Z', 'M2.5 2.5H21.5V19H2.5Z', 'M8 17H16V19.5H8Z')}</path><path d='M3 22.5H21'/>`
        + `<path d='M6 6H18V9H6Z' fill='currentColor'>${pasos('M6 6H18V9H6Z', 'M2.5 2.5H21.5V6H2.5Z', 'M8 17H16V19.5H8Z')}</path>`);
    }),
    // Un punto recorre las ramas del árbol.
    desktop_ui_tree: herramienta('Árbol de la interfaz', (m) => linea(
      `<path d='M12 8V12M5.5 16V12H18.5V16' opacity='.55' stroke-width='1.6'/><rect x='8.5' y='2' width='7' height='5.5' rx='1.5'/><rect x='2' y='16' width='7' height='5.5' rx='1.5'/><rect x='15' y='16' width='7' height='5.5' rx='1.5'/>`)
      + m(`<circle r='3' fill='currentColor'><animateMotion path='M12 4.8V12H5.5V18.8V12H18.5V18.8V12H12V4.8' dur='2.4s' repeatCount='indefinite'/></circle>`)),
    // El enchufe entra en la toma: se abre la sesión.
    bsk_session: herramienta('Sesión del navegador', (m) => {
      const reloj = suave('0;.15;.45;.82;1');
      return linea(`<path d='M15 5.5C19.2 5.8 20.8 8.6 20.8 12S19.2 18.2 15 18.5Z'/><path d='M20.8 12H22.8'/>`
        + `<path d='M1.2 12H2.5'>${m(anima('d', 'M1.2 12H2.5;M1.2 12H2.5;M1.2 12H8.5;M1.2 12H8.5;M1.2 12H2.5', 1.8, reloj))}</path>`
        + `<g><path d='M8 6C4.2 6.2 2.5 9 2.5 12S4.2 17.8 8 18Z' fill='currentColor'/><path d='M8.5 9H11.8M8.5 15H11.8' stroke-width='2'/>${
          m(mueve('translate', '0 0;0 0;6 0;6 0;0 0', 1.8, reloj))}</g>`);
    }),
    // La aguja de la brújula busca el rumbo.
    bsk_page: herramienta('Navegar a una página', (m) => linea(
      `<circle cx='12' cy='12' r='9.8'/><g transform='rotate(45 12 12)'><path d='M12 4.8L15 12H9Z' fill='currentColor' stroke-width='1.2'/><path d='M9 12L12 19.2L15 12' stroke-width='1.4'/>${
        m(mueve('rotate', '-80 12 12;85 12 12;20 12 12;60 12 12;45 12 12;45 12 12;-80 12 12', 2.4, suave('0;.25;.42;.56;.68;.86;1')))}</g>`)),
    // Un ojo que mira a un lado y a otro.
    bsk_inspect: herramienta('Inspeccionar la página', (m) => linea(
      `<path d='M1.8 12C4.6 7 8 4.8 12 4.8S19.4 7 22.2 12C19.4 17 16 19.2 12 19.2S4.6 17 1.8 12Z'/>`)
      + `<circle cx='12' cy='12' r='3.6' fill='currentColor'>${m(mueve('translate', '0 0;-4 0;-4 0;4 0;4 0;0 0', 2.2, suave('0;.15;.35;.55;.8;1')))}</circle>`),
    // El puntero hace clic y sale una onda.
    bsk_interact: herramienta('Actuar en la página', (m) => linea(
      `<circle cx='9.5' cy='9.5' r='6.5'>${m(anima('r', '1;1;8.5;8.5', 1.3, tiempos('0;.25;.75;1')))}${m(anima('opacity', '0;0;1;0;0', 1.3, tiempos('0;.24;.3;.8;1')))}</circle>`
      + `<path d='M9.5 9.5L20.8 13.8L16 15.5L14.3 20.8Z' fill='currentColor'>${m(mueve('translate', '2.2 2.2;0 0;0 0;2.2 2.2', 1.3, suave('0;.25;.65;1')))}</path>`)),
    // La pestaña activa salta de una a otra.
    bsk_tabs: herramienta('Pestañas', (m) => linea(
      `<rect x='2' y='10' width='20' height='10.5' rx='2'/><path d='M3 10V6.5Q3 5.5 4 5.5H6.5Q7.5 5.5 7.5 6.5V10M9.8 10V6.5Q9.8 5.5 10.8 5.5H13.2Q14.2 5.5 14.2 6.5V10M16.5 10V6.5Q16.5 5.5 17.5 5.5H20Q21 5.5 21 6.5V10' stroke-width='1.4'/>`)
      + `<path d='M2 11V5.5Q2 3.5 4 3.5H6.5Q8.5 3.5 8.5 5.5V11Z' fill='currentColor'>${m(mueve('translate', '0 0;6.75 0;13.5 0', 1.8, saltos('0;.333;.667')))}</path>`),
    // Una mano que saluda para pedir ayuda.
    bsk_assist: herramienta('Pedir ayuda', (m) => `<g>${linea(`<path d='M7.6 13V7M10.8 12V4.5M14 12V5M17.2 13.5V7.8' stroke-width='2.5'/>`)
      }<path d='M6.4 11.5H18.4V15.5C18.4 19.2 16 21.8 12.6 21.8C10 21.8 8.4 20.6 6.8 18.2L3.8 13.8C3.2 12.6 4.8 11.4 5.9 12.4L6.4 13Z' fill='currentColor'/>${
        m(mueve('rotate', '-16 12 21;16 12 21;-16 12 21', 1, suave('0;.5;1')))}</g>`),
  };

  return { shapes, loaders, tools };
}
