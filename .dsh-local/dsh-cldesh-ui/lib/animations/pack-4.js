// Paquete 4: máquinas y relojes. Cargas (el logo se vuelve cada mecanismo) y animaciones de herramientas de
// objetivos, planes, tareas, búsquedas y agenda.
export default function pack(kit) {
  const { PETAL_STROKE, CORE, MERGED_ANGLES, round, at, cubic, straight, arc, four, point } = kit;
  const curve = (...points) => cubic(points.map(([x, y]) => [round(x), round(y)]));
  const line = (x1, y1, x2, y2) => straight([round(x1), round(y1)], [round(x2), round(y2)]);
  /** Un círculo partido en la mitad de arriba y la de abajo, con el centro a la altura `cy`. */
  const halves = (cy, r) => [
    curve([12 - r, cy], [12 - r, cy - (4 * r) / 3], [12 + r, cy - (4 * r) / 3], [12 + r, cy]),
    curve([12 + r, cy], [12 + r, cy + (4 * r) / 3], [12 - r, cy + (4 * r) / 3], [12 - r, cy]),
  ];
  const shapes = {};
  // Engranaje: cada pétalo cruza el centro y deja dos dientes; el núcleo crecido es el cuerpo.
  const across = (deg) => line(...at(8.8, deg), ...at(8.8, deg + 180));
  shapes.p4engranaje = four([270, 225, 180, 315].map(across));
  // Reloj de pared: dos pétalos son la esfera y otros dos las agujas.
  const [dialTop, dialBottom] = halves(12, 8.6);
  for (let k = 0; k <= 8; k += 1) {
    shapes[`p4reloj${k}`] = four([line(12, 12, ...at(6, 270 + 45 * k)), dialTop, dialBottom, line(12, 12, ...at(4, 330 + 12 * k))]);
  }
  // Reloj de arena: arena arriba, arena abajo y las dos tapas.
  const capTop = line(5.5, 3.2, 18.5, 3.2);
  const capBottom = line(18.5, 20.8, 5.5, 20.8);
  const hourglass = (top, bottom) => four([top, capTop, bottom, capBottom]);
  // La arena de arriba es un cuenco que se va achicando hacia el cuello; la de abajo, un montón que crece.
  const bowl = (half, y) => curve([12 - half, y], [12 - half * 0.66, 13.6], [12 + half * 0.66, 13.6], [12 + half, y]);
  const mound = (half, y) => curve([12 - half, 18.8], [12 - half * 0.66, y], [12 + half * 0.66, y], [12 + half, 18.8]);
  shapes.p4arenaLlena = hourglass(bowl(6.4, 5.2), mound(3.6, 16.4));
  shapes.p4arenaMedia = hourglass(bowl(4.2, 8.4), mound(5, 13.8));
  shapes.p4arenaVacia = hourglass(curve([11.9, 11.8], [12, 11.9], [12, 11.9], [12.1, 11.8]), mound(6.4, 10.4));
  // Pistones: barras que entran y salen de a pares.
  const piston = (deg, r) => {
    const [x, y] = at(r, deg);
    const [dx, dy] = at(3.2, deg + 90).map((value) => value - 12);
    return line(x - dx, y - dy, x + dx, y + dy);
  };
  const vertical = (deg) => deg % 180 === 90;
  shapes.p4pistonA = MERGED_ANGLES.map((deg) => piston(deg, vertical(deg) ? 9.6 : 5.4));
  shapes.p4pistonB = MERGED_ANGLES.map((deg) => piston(deg, vertical(deg) ? 5.4 : 9.6));
  // Metrónomo: la caja en trapecio y la varilla con su peso.
  const metronome = (tilt) => {
    const angle = ((270 + tilt) * Math.PI) / 180;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const p = (along, across) => [12 + dx * along - dy * across, 17.6 + dy * along + dx * across];
    return four([curve([12, 17.6], p(15, -3.8), p(15, 3.8), [12, 17.6]), line(9, 3.5, 4.2, 20.8), line(4.2, 20.8, 19.8, 20.8), line(15, 3.5, 19.8, 20.8)]);
  };
  shapes.p4metroIzq = metronome(-30);
  shapes.p4metroDer = metronome(30);
  shapes.p4metroMedio = metronome(0);
  // Radar: la esfera, el haz que barre en redondo y un eco que se enciende a su paso.
  const echo = ([x, y], s) => curve([x, y + s], [x - 2.3 * s, y - 1.6 * s], [x + 2.3 * s, y - 1.6 * s], [x, y + s]);
  const [rimTop, rimBottom] = halves(12, 8.8);
  const [near, far] = [at(5, 325), at(5, 145)];
  const centre = [12, 12];
  const echoes = [[centre, 0], [near, 1.6], [near, 1.1], [near, 0.5], [centre, 0], [far, 1.6], [far, 1.1], [far, 0.5], [centre, 0]];
  echoes.forEach(([where, size], k) => {
    const deg = 270 + 45 * k;
    const beam = curve(centre, at(11.8, deg), at(11.8, deg - 28), centre);
    shapes[`p4radar${k}`] = four([beam, rimTop, rimBottom, echo(where, size)]);
  });
  // Máquina de escribir: se teclea el renglón de abajo; al volver el carro, la hoja sube y el de arriba sale.
  const text = (y, to) => line(3.8, y, to, y);
  const caret = (x) => line(x, 15.5, x, 21.5);
  const gone = point(3.8, 1.6);
  const fresh = point(3.9, 18.5);
  const typed = (a, b, c, x) => four([a, b, c, caret(x)]);
  Object.assign(shapes, {
    p4tecla0: typed(text(5.5, 18), text(12, 14), text(18.5, 7), 10.5),
    p4tecla1: typed(text(5.5, 18), text(12, 14), text(18.5, 12), 15.5),
    p4tecla2: typed(text(5.5, 18), text(12, 14), text(18.5, 17), 20.5),
    p4tecla3: typed(gone, text(5.5, 14), text(12, 17), 7.4),
    p4tecla3b: typed(fresh, text(5.5, 14), text(12, 17), 7.4),
    p4tecla4: typed(text(18.5, 10), text(5.5, 14), text(12, 17), 13.5),
    p4tecla5: typed(text(18.5, 15), text(5.5, 14), text(12, 17), 18.5),
    p4tecla6: typed(text(12, 15), gone, text(5.5, 17), 7.4),
    p4tecla6b: typed(text(12, 15), fresh, text(5.5, 17), 7.4),
    p4tecla7: typed(text(12, 15), text(18.5, 12), text(5.5, 17), 15.5),
  });
  // Cinta transportadora: tres cajas avanzan de un puesto al otro; en las puntas se hunden bajo la cinta.
  const slots = [3.4, 5.2, 12, 18.8, 20.6];
  const crate = (slot) => {
    const s = slot === 0 || slot === 4 ? 0 : 1;
    const x = slots[slot];
    const y = s ? 14.8 : 17.8;
    return curve([x - 1.9 * s, y], [x - 2.1 * s, y - 8 * s], [x + 2.1 * s, y - 8 * s], [x + 1.9 * s, y]);
  };
  const belt = line(2.2, 17.8, 21.8, 17.8);
  const conveyor = (a, b, c) => four([crate(a), crate(b), belt, crate(c)]);
  Object.assign(shapes, {
    p4cinta0: conveyor(1, 2, 3), p4cinta1: conveyor(2, 3, 4), p4cinta1b: conveyor(2, 3, 0),
    p4cinta2: conveyor(3, 4, 1), p4cinta2b: conveyor(3, 0, 1), p4cinta3: conveyor(4, 1, 2), p4cinta3b: conveyor(0, 1, 2),
  });
  // Despertador: la caja redonda y las dos campanas.
  const [alarmTop, alarmBottom] = halves(12.8, 7);
  const alarm = (r) => four([arc(201, 249, 12, r), alarmTop, alarmBottom, arc(291, 339, 12, r)]);
  shapes.p4despertadorA = alarm(10.2);
  shapes.p4despertadorB = alarm(11.3);
  // Muelle: una plataforma sobre tres tramos en zigzag, apoyados abajo, que se comprimen y se estiran.
  const spring = (h) => {
    const top = 21.4 - 3 * h;
    return four([line(4.5, top, 19.5, top), line(7, top, 17, top + h), line(17, top + h, 7, top + 2 * h), line(7, top + 2 * h, 17, 21.4)]);
  };
  shapes.p4muelleMedio = spring(4.5);
  shapes.p4muelleCorto = spring(3);
  shapes.p4muelleLargo = spring(6);
  // Ventilador: aspas curvas.
  const spin = (r, deg) => [round(12 + r * Math.cos((deg * Math.PI) / 180)), round(9.5 + r * Math.sin((deg * Math.PI) / 180))];
  const blade = (deg) => curve(spin(1.6, deg - 34), spin(10.4, deg - 40), spin(9.8, deg + 20), spin(1.6, deg + 34));
  const stand = line(12, 17.5, 12, 23);
  [0, 40, 80, 120].forEach((deg) => { shapes[`p4aspas${deg}`] = four([blade(270 + deg), blade(30 + deg), stand, blade(150 + deg)]); });
  // Manómetro: la esfera en medio círculo, la aguja y la base.
  const gauge = (deg) => {
    const angle = (deg * Math.PI) / 180;
    return four([
      line(12, 15.5, 12 + 6.4 * Math.cos(angle), 15.5 + 6.4 * Math.sin(angle)),
      curve([2.4, 15.5], [2.4, 10.2], [6.7, 5.9], [12, 5.9]),
      line(6.5, 19.8, 17.5, 19.8),
      curve([12, 5.9], [17.3, 5.9], [21.6, 10.2], [21.6, 15.5]),
    ]);
  };
  [190, 265, 240, 325, 300, 350].forEach((deg, i) => { shapes[`p4aguja${i}`] = gauge(deg); });

  /** Fotogramas repartidos en partes iguales entre `from` y `to`. */
  const spread = (names, from, to) => names.map((name, i) => [round(from + ((to - from) * i) / (names.length - 1)), name]);
  /** Valor de reposo, `value` mientras dura el mecanismo y otra vez reposo. */
  const held = (rest, value, from, to) => [[0, rest], [round(from / 3), rest], [from, value], [to, value], [0.94, rest], [1, rest]];
  const open = [[0, 'petals'], [0.04, 'petals']];
  const close = [[0.93, 'bloom'], [1, 'petals']];

  const loaders = {
    engranaje: {
      name: 'Engranaje',
      seconds: 2.4,
      shape: [...open, [0.18, 'p4engranaje'], [0.83, 'p4engranaje'], ...close],
      turn: [[0, 0], [0.2, 0], [0.27, 15], [0.31, 15], [0.38, 30], [0.42, 30], [0.49, 45], [0.53, 45], [0.6, 60], [0.64, 60], [0.71, 75], [0.75, 75], [0.82, 90], [1, 90]],
      core: held(CORE, 6.4, 0.18, 0.83),
      stroke: held(PETAL_STROKE, 3.6, 0.18, 0.83),
      pose: { shape: 'p4engranaje', stroke: 3.6, core: 6.4 },
    },
    relojpared: {
      name: 'Reloj de pared',
      seconds: 3.2,
      shape: [...open, ...spread([0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => `p4reloj${k}`), 0.14, 0.82), ...close],
      core: held(CORE, 1.4, 0.14, 0.82),
      stroke: held(PETAL_STROKE, 2.1, 0.14, 0.82),
      hollow: [0.1, 0.88],
      upright: true,
      pose: { shape: 'p4reloj1', stroke: 2.1, core: 1.4, hollow: true },
    },
    relojarena: {
      name: 'Reloj de arena',
      seconds: 2.8,
      shape: [...open, [0.17, 'p4arenaLlena'], [0.42, 'p4arenaMedia'], [0.66, 'p4arenaVacia'], [0.86, 'p4arenaVacia'], ...close],
      turn: [[0, 0], [0.68, 0], [0.86, 180], [1, 180]],
      core: [[0, CORE], [0.04, CORE], [0.17, 1], [0.6, 1], [0.68, 0], [0.86, 0], [1, CORE]],
      stroke: held(PETAL_STROKE, 2, 0.17, 0.86),
      upright: true,
      pose: { shape: 'p4arenaMedia', stroke: 2, core: 1 },
    },
    pistones: {
      name: 'Pistones',
      seconds: 1.9,
      shape: [...open, ...spread(['p4pistonA', 'p4pistonB', 'p4pistonA', 'p4pistonB', 'p4pistonA'], 0.16, 0.8), ...close],
      core: [[0, CORE], [0.04, CORE], [0.16, 3.6], [0.32, 2], [0.48, 3.6], [0.64, 2], [0.8, 3.6], [1, CORE]],
      stroke: held(PETAL_STROKE, 3.3, 0.16, 0.8),
      pose: { shape: 'p4pistonA', stroke: 3.3, core: 3.2 },
    },
    metronomo: {
      name: 'Metrónomo',
      seconds: 2.6,
      shape: [...open, ...spread(['p4metroIzq', 'p4metroDer', 'p4metroIzq', 'p4metroDer', 'p4metroMedio'], 0.17, 0.82), ...close],
      core: held(CORE, 0, 0.17, 0.82),
      stroke: held(PETAL_STROKE, 1.8, 0.17, 0.82),
      upright: true,
      pose: { shape: 'p4metroDer', stroke: 1.8, core: 0 },
    },
    radarbarrido: {
      name: 'Radar',
      seconds: 2.8,
      shape: [...open, ...spread([0, 1, 2, 3, 4, 5, 6, 7, 8].map((k) => `p4radar${k}`), 0.13, 0.83), ...close],
      core: held(CORE, 1.6, 0.13, 0.83),
      stroke: held(PETAL_STROKE, 2.2, 0.13, 0.83),
      hollow: [0.08, 0.89],
      pose: { shape: 'p4radar1', stroke: 2.2, core: 1.6, hollow: true },
    },
    maquinaescribir: {
      name: 'Máquina de escribir',
      seconds: 3,
      shape: [...open, [0.14, 'p4tecla0'], [0.23, 'p4tecla1'], [0.32, 'p4tecla2'], [0.41, 'p4tecla3'], [0.411, 'p4tecla3b'], [0.5, 'p4tecla4'], [0.59, 'p4tecla5'], [0.68, 'p4tecla6'], [0.681, 'p4tecla6b'], [0.77, 'p4tecla7'], [0.82, 'p4tecla7'], ...close],
      core: held(CORE, 0, 0.14, 0.82),
      stroke: held(PETAL_STROKE, 2.6, 0.14, 0.82),
      upright: true,
      pose: { shape: 'p4tecla1', stroke: 2.6, core: 0 },
    },
    cintatransportadora: {
      name: 'Cinta transportadora',
      seconds: 3,
      shape: [...open, [0.14, 'p4cinta0'], [0.3, 'p4cinta1'], [0.301, 'p4cinta1b'], [0.46, 'p4cinta2'], [0.461, 'p4cinta2b'], [0.62, 'p4cinta3'], [0.621, 'p4cinta3b'], [0.78, 'p4cinta0'], [0.82, 'p4cinta0'], ...close],
      core: held(CORE, 0, 0.14, 0.82),
      stroke: held(PETAL_STROKE, 1.8, 0.14, 0.82),
      upright: true,
      pose: { shape: 'p4cinta0', stroke: 1.8, core: 0 },
    },
    despertador: {
      name: 'Despertador',
      seconds: 2.4,
      shape: [...open, [0.17, 'p4despertadorA'], [0.26, 'p4despertadorA'], ...spread(['p4despertadorB', 'p4despertadorA', 'p4despertadorB', 'p4despertadorA', 'p4despertadorB', 'p4despertadorA'], 0.34, 0.78), ...close],
      turn: [[0, 0], [0.26, 0], [0.31, -14], [0.38, 14], [0.45, -14], [0.52, 14], [0.59, -14], [0.66, 14], [0.73, -8], [0.8, 0], [1, 0]],
      core: held(CORE, 1.8, 0.17, 0.8),
      stroke: held(PETAL_STROKE, 2.4, 0.17, 0.8),
      hollow: [0.11, 0.87],
      upright: true,
      pose: { shape: 'p4despertadorB', stroke: 2.4, core: 1.8, turn: -10, hollow: true },
    },
    muelle: {
      name: 'Muelle',
      seconds: 2.3,
      shape: [...open, [0.17, 'p4muelleMedio'], [0.31, 'p4muelleCorto'], [0.43, 'p4muelleLargo'], [0.56, 'p4muelleCorto'], [0.68, 'p4muelleLargo'], [0.82, 'p4muelleMedio'], ...close],
      core: held(CORE, 0, 0.17, 0.82),
      stroke: held(PETAL_STROKE, 2.2, 0.17, 0.82),
      upright: true,
      pose: { shape: 'p4muelleMedio', stroke: 2.2, core: 0 },
    },
    ventilador: {
      name: 'Ventilador',
      seconds: 2.4,
      shape: [...open, [0.161, 'p4aspas0'], [0.23, 'p4aspas40'], [0.3, 'p4aspas80'], [0.37, 'p4aspas120'], [0.391, 'p4aspas0'], [0.46, 'p4aspas40'], [0.53, 'p4aspas80'], [0.6, 'p4aspas120'], [0.621, 'p4aspas0'], [0.69, 'p4aspas40'], [0.76, 'p4aspas80'], [0.83, 'p4aspas120'], ...close],
      core: held(CORE, 0, 0.16, 0.83),
      pose: { shape: 'p4aspas0', stroke: PETAL_STROKE, core: 0 },
      upright: true,
    },
    manometro: {
      name: 'Manómetro',
      seconds: 2.6,
      shape: [...open, ...spread([0, 1, 2, 3, 4, 5, 0].map((i) => `p4aguja${i}`), 0.17, 0.82), ...close],
      core: held(CORE, 0, 0.17, 0.82),
      stroke: held(PETAL_STROKE, 2.2, 0.17, 0.82),
      hollow: [0.11, 0.88],
      upright: true,
      pose: { shape: 'p4aguja3', stroke: 2.2, core: 0, hollow: true },
    },
  };

  const pen = (inner, width = 1.8) => `<g fill='none' stroke='currentColor' stroke-width='${width}' stroke-linecap='round' stroke-linejoin='round'>${inner}</g>`;
  const loop = (seconds) => `dur='${seconds}s' repeatCount='indefinite'`;
  const values = (attribute, list, times, seconds) => `<animate attributeName='${attribute}' values='${list}'${times ? ` keyTimes='${times}'` : ''} ${loop(seconds)}/>`;
  const move = (type, list, times, seconds) => `<animateTransform attributeName='transform' type='${type}' values='${list}'${times ? ` keyTimes='${times}'` : ''} ${loop(seconds)}/>`;
  /** `draw(true)` es la versión animada y `draw(false)` la quieta: el mismo dibujo sin los movimientos. */
  const tool = (name, draw) => ({ name, body: draw((motion) => motion), still: draw(() => '') });

  const mountain = pen(`<path d='M1.5 21.5L10 9l4.5 6.5l2.5-3l5.5 9z'/>`, 2);

  const tools = {
    // Una bandera que se iza.
    create_goal: tool('Crear objetivo', (m) => pen(`<path d='M5 22V2.5M2.5 22h6'/><path fill='currentColor' d='M5 3.5h15l-3.5 4l3.5 4H5z'>${m(move('translate', '0 10;0 0;0 0;0 10', '0;0.55;0.999;1', 1.8))}</path>`)),
    // Una mira que enfoca: el aro se cierra sobre el centro.
    get_goal: tool('Consultar objetivo', (m) => `<circle cx='12' cy='12' r='2.6' fill='currentColor'/>${pen(`<path d='M12 1.5v3.5M12 19v3.5M1.5 12h3.5M19 12h3.5'/><circle cx='12' cy='12' r='7.5'>${m(values('r', '10.5;4;4', '0;0.8;1', 1.4) + values('opacity', '0;1;1;0', '0;0.2;0.8;1', 1.4))}</circle>`, 2)}`),
    // Un punto que sube la montaña hasta la cima.
    update_goal: {
      name: 'Actualizar objetivo',
      body: `${mountain}<circle r='2.8' fill='currentColor'><animateMotion path='M1.5 17.5L10 4.5' keyPoints='0;1;1' keyTimes='0;0.7;1' calcMode='linear' ${loop(1.6)}/></circle>`,
      still: `${mountain}<circle cx='10' cy='4.5' r='2.8' fill='currentColor'/>`,
    },
    // Una lista cuyas marcas se van tildando.
    todo_write: tool('Anotar tareas', (m) => pen(`<path d='M12 5h9.5M12 12h9.5M12 19h9.5' opacity='0.6'/>${[0, 1, 2].map((i) => `<path d='M2.5 ${5 + i * 7}l2.2 2.2L8.800 ${2.8 + i * 7}' stroke-dasharray='10'>${m(values('stroke-dashoffset', '10;10;0;0;10', `0;${0.05 + i * 0.25};${0.25 + i * 0.25};0.97;1`, 2.2))}</path>`).join('')}`, 2.2)),
    // Un tablero de columnas: la ficha salta de una a otra.
    task_board: tool('Tablero de tareas', (m) => `${pen(`<path d='M2.5 3.5h4M10 3.5h4M17.5 3.5h4'/>`, 2.4)}<g fill='currentColor'><path opacity='0.45' d='M1.5 15.5h6v6.5h-6zM16.5 15.5h6v6.5h-6z'/><path d='M1.5 6.5h6V14h-6z'>${m(move('translate', '0 0;0 0;3.8 -2.5;7.5 0;7.5 0;11.3 -2.5;15 0;15 0;0 0', '0;0.15;0.25;0.35;0.55;0.65;0.75;0.999;1', 2.1))}</path></g>`),
    // Un plano enrollado que se despliega.
    enter_plan_mode: tool('Entrar en modo plan', (m) => pen(`<path d='M4 3.5h16' stroke-width='3'/><path d='M6.5 5v15M17.5 5v15'>${m(values('d', 'M6.5 5v3M17.5 5v3;M6.5 5v15M17.5 5v15;M6.5 5v15M17.5 5v15;M6.5 5v3M17.5 5v3', '0;0.45;0.85;1', 2))}</path><path d='M4 20.5h16' stroke-width='3'>${m(values('d', 'M4 8.5h16;M4 20.5h16;M4 20.5h16;M4 8.5h16', '0;0.45;0.85;1', 2))}</path><path d='M10 9.5h4M10 13h4M10 16.5h2'>${m(values('opacity', '0;0;1;1;0', '0;0.35;0.5;0.85;1', 2))}</path>`)),
    // Una claqueta que se cierra de golpe: manos a la obra.
    exit_plan_mode: tool('Salir del modo plan', (m) => `${pen(`<path d='M3.5 11h17v9.500h-17z'/>`, 2)}<path fill='currentColor' d='M10 13.500v4.500l4.500-2.2z'/><g>${m(move('rotate', '-30 3.5 9;-30 3.5 9;0 3.5 9;0 3.5 9;-30 3.5 9', '0;0.4;0.5;0.8;1', 1.5))}<path fill='currentColor' d='M2.500 5h4.5l-2.5 4.5h-2zM10 5h4.5L12 9.500H7.500zM17.500 5h4v4.500h-6.5z'/></g>`),
    // Un globo de diálogo con un signo de pregunta que se balancea.
    ask_user_question: tool('Preguntarte', (m) => pen(`<path d='M4 2.5h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2h-8l-5 4.500v-4.500H4a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z'/><g>${m(move('rotate', '-22 12 10;22 12 10;-22 12 10', '0;0.5;1', 1.6))}<path d='M9.500 7.800c0-3.300 5-3.300 5 0c0 2-2.500 1.800-2.500 4' stroke-width='2.2'/><path d='M12 14.4v.1' stroke-width='2.6'/></g>`)),
    // Una varita que saca chispas.
    skill: { name: "Usar una habilidad", body: "<g fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><g><path d='M4 20L13 11' stroke-width='3'/><path d='M13.500 8l2.500 2.500' stroke-width='3'/><animateTransform attributeName='transform' type='rotate' values='-8 4 20;12 4 20;-8 4 20' dur='1.4s' repeatCount='indefinite'/></g><path d='M18 2v5M15.500 4.500h5'><animate attributeName='opacity' values='0;1;0;0' dur='1.4s' repeatCount='indefinite'/></path><path d='M21 11v4M19 13h4'><animate attributeName='opacity' values='0;0;1;0' dur='1.4s' repeatCount='indefinite'/></path><path d='M7 3v4M5 5h4'><animate attributeName='opacity' values='1;0;0;1' dur='1.4s' repeatCount='indefinite'/></path></g>", still: "<g fill='none' stroke='currentColor' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><g><path d='M4 20L13 11' stroke-width='3'/><path d='M13.500 8l2.500 2.500' stroke-width='3'/></g><path d='M18 2v5M15.500 4.500h5'></path><path d='M21 11v4M19 13h4'></path><path d='M7 3v4M5 5h4'></path></g>" },
    // Una lupa que recorre en redondo buscando la tuerca.
    tool_search: tool('Buscar herramientas', (m) => `<path fill='currentColor' opacity='0.55' d='M10 7.500l2.600 1.500v3L10 13.500l-2.600-1.500V9z'/><g>${m(move('translate', '0 -2;2.5 0;0 2.500;-2 0;0 -2', '', 1.8))}${pen(`<circle cx='10.500' cy='10.500' r='6.500'/><path d='M15.500 15.500L20 20' stroke-width='3'/>`, 2)}</g>`),
    // Un megáfono que avisa lo que falta.
    report_tool_gap: tool('Avisar que falta una herramienta', (m) => `<g>${m(move('rotate', '0 8 13;-9 8 13;0 8 13;0 8 13', '0;0.15;0.3;1', 1.2))}<path fill='currentColor' d='M2 9.500h4l8-5.500v16l-8-5.500H2z'/><path fill='currentColor' d='M5 15h3l1.500 6h-3z'/></g>${pen(`<path d='M16.500 9c1.500 1.500 1.500 4.500 0 6'>${m(values('opacity', '0;1;1;0', '0;0.2;0.8;1', 1.2))}</path><path d='M19.500 6c3.200 3.200 3.200 8.800 0 12'>${m(values('opacity', '0;0;1;0', '0;0.35;0.6;1', 1.2))}</path>`, 2)}`),
    // Un rompecabezas deslizante: el hueco da la vuelta.
    list_tool_gaps: tool('Ver herramientas que faltan', (m) => `${pen(`<path opacity='0.4' d='M3 3h7.500v7.500H3zM13.500 3H21v7.500h-7.500zM3 13.500h7.500V21H3zM13.500 13.500H21V21h-7.500z'/>`, 1.4)}<g fill='currentColor'><path d='M13.500 3H21v7.500h-7.500z'>${m(move('translate', '0 0;0 10.5;0 10.5;-10.5 10.5;-10.5 10.5', '0;0.18;0.75;0.93;1', 2.4))}</path><path d='M3 3h7.500v7.500H3z'>${m(move('translate', '0 0;0 0;10.5 0;10.5 0', '0;0.25;0.43;1', 2.4))}</path><path d='M3 13.500h7.500V21H3z'>${m(move('translate', '0 0;0 0;0 -10.5;0 -10.5', '0;0.5;0.68;1', 2.4))}</path></g>`),
    // Un reloj con flecha hacia atrás: la aguja retrocede por el historial.
    search_sessions: tool('Buscar en chats anteriores', (m) => pen(`<path d='M4.200 8A8.800 8.800 0 1 1 3.200 12.500'/><path d='M2.500 3.500L4 8.500l5-1'/><path d='M12 12h4'/><path d='M12 12V6.500'>${m(move('rotate', '360 12 12;0 12 12', '', 1.2))}</path>`, 2)),
    // Un embudo que junta lo que cae.
    turn_summary: tool('Resumir el turno', (m) => `<path fill='currentColor' d='M2.500 9h19L14.500 16v4.500l-5 2.500v-7z'/><g fill='currentColor'>${[[7, 0], [12, -0.4], [17, -0.8]].map(([x, begin]) => `<circle cx='${x}' cy='3.500' r='2'>${m(`<animate attributeName='cy' values='1.500;10' dur='1.2s' begin='${begin}s' repeatCount='indefinite'/>`)}</circle>`).join('')}</g>`),
    // Una carpeta en la que entra una flecha.
    working_directory: tool('Cambiar de carpeta', (m) => pen(`<path d='M2 5.500a1.500 1.500 0 0 1 1.500-1.500h5l2.500 3h9.500A1.500 1.500 0 0 1 22 8.500v10a1.500 1.500 0 0 1-1.500 1.500h-17A1.500 1.500 0 0 1 2 18.500z'/><g>${m(move('translate', '-3 0;2 0;2 0', '0;0.65;1', 1.1) + values('opacity', '0;1;1;0', '0;0.25;0.8;1', 1.1))}<path d='M7.500 13.500h8M12.500 10.500l3 3l-3 3' stroke-width='2.2'/></g>`)),
    // Un almanaque al que le brota un «+».
    schedule_create: tool('Programar una tarea', (m) => `${pen(`<path d='M3 5h18v16.500H3zM3 9.500h18M7.500 2v5M16.500 2v5'/>`, 2)}<g transform='translate(12 15.500)'><g>${m(move('scale', '0.001;1.3;1;1;0.001', '0;0.3;0.45;0.85;1', 1.7))}${pen(`<path d='M-3.800 0h7.600M0-3.800v7.600'/>`, 2.6)}</g></g>`),
  };

  return { shapes, loaders, tools };
}
