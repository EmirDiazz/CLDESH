// Tests for the hardened /restart helpers.
//
// Nothing here restarts DSH and nothing touches the live host: the plan is built from a fake
// `lib/bin.js` whose neighbouring package.json *is* named `@deepseek-ai/dsh` (that identity check
// is part of the contract), and the two PowerShell runs only ever kill processes this file started
// itself. Every home, log and script lives in a temp directory.
import { test, describe, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  RESTART_CONFIRM_ID,
  RESTART_LAUNCHER_MUTEX,
  RESTART_OPTION_CANCEL,
  RESTART_OPTION_YES,
  askRestartConfirmation,
  canonicalExecutablePath,
  isDshBinScript,
  isNodeExecutable,
  launchRestart,
  restartLaunchLine,
  performRestart,
  quoteWindowsArgument,
  restartHelperScript,
  restartPlan,
  restartPort,
  writeRestartScript,
} from '../lib/restart.js';

// --- fixtures ---------------------------------------------------------------

const tempDirs = [];
function tempDir(prefix = 'claude-ui-restart-') {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}
after(() => {
  for (const dir of tempDirs) fs.rmSync(dir, { recursive: true, force: true });
});

/** Fake host install: `lib/bin.js` plus the package.json the plan verifies. */
function fakeDsh({ packageName = '@deepseek-ai/dsh' } = {}) {
  const root = tempDir('claude-ui-fakedsh-');
  fs.mkdirSync(path.join(root, 'lib'), { recursive: true });
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: packageName, version: '0.0.0-test' }));
  const bin = path.join(root, 'lib', 'bin.js');
  fs.writeFileSync(bin, [
    "import fs from 'node:fs';",
    "const out = process.env.DSH_TEST_OUT;",
    "if (out) fs.appendFileSync(out, `${JSON.stringify({ pid: process.pid, argv: process.argv })}\\n`);",
    "if (process.env.DSH_TEST_HOLD === '1') setInterval(() => {}, 1000);",
    'else process.exit(0);',
    '',
  ].join('\n'));
  return { root, bin };
}

const uniqueMutex = () => `Local\\DSHRestartTest-${randomUUID().slice(0, 8)}`;

/** Plan over a fake DSH, always inside a temp home and a test-only mutex. */
function makePlan({
  bin,
  pid = 4321,
  args = ['--profile', 'web', '--no-open'],
  home,
  env = {},
  coordinationMutex = uniqueMutex(),
  startedAt,
  // Fijado a [] a propósito: los flags del runner (`node --test --test-concurrency=4 …`) no tienen
  // nada que ver con cómo se arrancó el DSH falso, y heredarlos hacía fallar los tests según cómo
  // se invocara la suite.
  execArgv = [],
  cwd,
  execPath = process.execPath,
} = {}) {
  return restartPlan({ argv: [execPath, bin, ...args], pid, home: home ?? tempDir('claude-ui-home-'), env, coordinationMutex, startedAt, execArgv, cwd });
}

function okPlan(options) {
  const plan = makePlan(options);
  assert.equal(plan.kind, 'ok', plan.text);
  return plan;
}

function fakeQuestions(answer) {
  const asked = [];
  return {
    asked,
    async ask(request) { asked.push(request); return typeof answer === 'function' ? await answer(request) : answer; },
  };
}

const answerFor = (selected, custom) => ({
  answers: [{ id: RESTART_CONFIRM_ID, selected, ...(custom === undefined ? {} : { custom }) }],
});

function fakeChild({ pid = 4242, event = 'spawn', error } = {}) {
  const child = new EventEmitter();
  child.pid = event === 'spawn' ? pid : undefined;
  child.unref = () => { child.unrefCalled = true; };
  setImmediate(() => { if (event === 'error') child.emit('error', error ?? new Error('ENOENT')); else child.emit('spawn'); });
  return child;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitFor(predicate, { timeoutMs = 15_000, stepMs = 100 } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(stepMs);
  }
  return predicate();
}

// --- restartPlan ------------------------------------------------------------

describe('restartPlan', () => {
  test('rechaza el argv de un hijo de Node que no es DSH', () => {
    const root = tempDir();
    const childScript = path.join(root, 'mi-helper.mjs');
    fs.writeFileSync(childScript, 'process.exit(0);\n');
    const fromChild = restartPlan({ argv: [process.execPath, childScript], pid: 10, home: tempDir(), env: {} });
    assert.equal(fromChild.kind, 'error');
    assert.equal(fromChild.reason, 'not-dsh');
    assert.match(fromChild.text, /no es el bin\.js del host/u);

    // Un `bin.js` que existe pero cuyo paquete no es el host tampoco pasa.
    const other = tempDir();
    fs.mkdirSync(path.join(other, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(other, 'package.json'), JSON.stringify({ name: 'otra-cosa' }));
    const otherBin = path.join(other, 'lib', 'bin.js');
    fs.writeFileSync(otherBin, 'process.exit(0);\n');
    assert.equal(isDshBinScript(otherBin), false);
    assert.equal(restartPlan({ argv: [process.execPath, otherBin], pid: 10, home: tempDir(), env: {} }).reason, 'not-dsh');

    // Ni un bin.js inexistente.
    assert.equal(isDshBinScript(path.join(root, 'no-existe', 'lib', 'bin.js')), false);
  });

  test('acepta el bin.js del host y arma el comando completo', () => {
    const { bin } = fakeDsh();
    const plan = okPlan({ bin, args: ['--profile', 'web', '--port', '3080', '--no-open'] });
    assert.equal(isDshBinScript(bin), true);
    assert.equal(plan.port, 3080);
    assert.equal(plan.pid, 4321);
    assert.equal(plan.scriptPath, bin);
    assert.equal(plan.childArguments[0], bin);
    assert.match(plan.commandLine, /bin\.js --profile web --port 3080 --no-open$/u);
    assert.equal(plan.logPath, path.join(plan.home, 'restart', 'restart.log'));
    assert.match(plan.scriptFile, /\\restart\\restart-\d+-[0-9a-f]+\.ps1$/u);
    assert.deepEqual(plan.expectedArgv, [process.execPath, bin, '--profile', 'web', '--port', '3080', '--no-open']);
    assert.equal(plan.scriptIndex, 1);
    // La identidad del proceso viejo se prueba con la ruta REAL del ejecutable, no con argv[0].
    assert.equal(plan.execPathReal, canonicalExecutablePath(process.execPath));
    assert.equal(path.isAbsolute(plan.execPathReal), true);
    assert.equal(plan.cwd, process.cwd());
    assert.equal(Number.isFinite(plan.startedAt), true);
  });

  test('un script por intento: dos planes no comparten archivo', () => {
    const { bin } = fakeDsh();
    const home = tempDir('claude-ui-home-');
    const first = okPlan({ bin, home });
    const second = okPlan({ bin, home });
    assert.notEqual(first.scriptFile, second.scriptFile);
    assert.equal(path.dirname(first.scriptFile), path.join(home, 'restart'));
    // El mismo plan escrito dos veces no se sobrescribe: un plan es un intento.
    writeRestartScript(first);
    assert.throws(() => writeRestartScript(first), /EEXIST/u);
  });

  test('conserva los flags de Node y el directorio de trabajo, o se niega', () => {
    const { bin } = fakeDsh();
    const flags = okPlan({ bin, execArgv: ['--max-old-space-size=2048'], args: ['--profile', 'web'] });
    assert.deepEqual(flags.execArgv, ['--max-old-space-size=2048']);
    assert.deepEqual(flags.childArguments, ['--max-old-space-size=2048', bin, '--profile', 'web']);
    assert.equal(flags.commandLine, `${quoteWindowsArgument(process.execPath)} --max-old-space-size=2048 ${bin} --profile web`);
    const script = restartHelperScript(flags);
    assert.ok(script.includes(`'--max-old-space-size=2048'`), 'los flags de Node viajan al arranque nuevo');

    const cwd = tempDir('claude-ui-cwd-');
    const withCwd = okPlan({ bin, cwd });
    assert.equal(withCwd.cwd, path.resolve(cwd));
    assert.ok(restartHelperScript(withCwd).includes(`-WorkingDirectory '${cwd}'`));

    assert.equal(restartPlan({ argv: [process.execPath, bin], pid: 1, home: tempDir(), env: {}, cwd: path.join(tempDir(), 'no-existe') }).reason, 'cwd');
    assert.equal(restartPlan({ argv: [process.execPath, bin], pid: 1, home: tempDir(), env: {}, execArgv: ['--ok', 7] }).reason, 'exec-argv');
    assert.equal(restartPlan({ argv: [process.execPath, bin], pid: 1, home: tempDir(), env: {}, startedAt: 'ayer' }).reason, 'start');
  });

  test('lee --port=3080 igual que --port 3080 y rechaza un puerto ilegible', () => {
    assert.equal(restartPort(['--port', '3080']).port, 3080);
    assert.equal(restartPort(['--port=3080']).port, 3080);
    assert.equal(restartPort(['--profile', 'web']).port, undefined);
    assert.equal(restartPort(['--port=']).invalid !== undefined, true);
    const { bin } = fakeDsh();
    assert.equal(okPlan({ bin, args: ['--profile', 'web', '--port=3081'] }).port, 3081);
    const broken = restartPlan({ argv: [process.execPath, bin, '--port', 'ochenta'], pid: 1, home: tempDir(), env: {} });
    assert.equal(broken.kind, 'error');
    assert.equal(broken.reason, 'port');
    assert.match(broken.text, /No puedo leer el puerto/u);
  });

  test('rechaza un proceso que no es un servidor (--dump-config, --help)', () => {
    const { bin } = fakeDsh();
    for (const flag of ['--dump-config', '--help', '-V', '--dump-default-config']) {
      const plan = restartPlan({ argv: [process.execPath, bin, '--profile', 'web', flag], pid: 1, home: tempDir(), env: {} });
      assert.equal(plan.kind, 'error', flag);
      assert.equal(plan.reason, 'mode');
    }
  });

  test('rechaza un ejecutable que no es Node y un pid inservible', () => {
    const { bin } = fakeDsh();
    assert.equal(isNodeExecutable(process.execPath), true);
    assert.equal(isNodeExecutable('C:/Windows/System32/cmd.exe'), false);
    assert.equal(restartPlan({ argv: ['C:/Windows/System32/cmd.exe', bin], pid: 1, home: tempDir(), env: {} }).reason, 'exec');
    assert.equal(restartPlan({ argv: [process.execPath, bin], pid: 0, home: tempDir(), env: {} }).reason, 'pid');
    assert.equal(restartPlan({ argv: [process.execPath], pid: 1, home: tempDir(), env: {} }).reason, 'argv');
  });

  test('cita los argumentos con espacios sin perder unos de otros', () => {
    assert.equal(quoteWindowsArgument('--no-open'), '--no-open');
    assert.equal(quoteWindowsArgument(''), '""');
    assert.equal(quoteWindowsArgument('dos palabras'), '"dos palabras"');
    assert.equal(quoteWindowsArgument('con "comillas"'), '"con \\"comillas\\""');
    assert.equal(quoteWindowsArgument('C:\\ruta con espacio\\'), '"C:\\ruta con espacio\\\\"');

    const { bin } = fakeDsh();
    const patch = path.join('C:\\mi carpeta', 'extra.yml');
    const plan = okPlan({ bin, args: ['--profile', 'web', '--patch', patch, '--no-open'] });
    assert.equal(plan.childArgumentLine, `${bin} --profile web --patch "${patch}" --no-open`);
    assert.ok(plan.childArgumentLine.includes(`"${patch}"`), 'el argumento con espacio va entre comillas');
  });

  test('el home sale del argumento, de DSH_HOME o de ~/.dsh (nunca del install del host)', () => {
    const { bin } = fakeDsh();
    const explicit = tempDir();
    assert.equal(okPlan({ bin, home: explicit }).home, path.resolve(explicit));
    const fromEnv = tempDir();
    const plan = restartPlan({ argv: [process.execPath, bin], pid: 1, home: undefined, env: { DSH_HOME: fromEnv } });
    assert.equal(plan.home, path.resolve(fromEnv));
    const fallback = restartPlan({ argv: [process.execPath, bin], pid: 1, home: undefined, env: {} });
    assert.equal(fallback.home, path.join(os.homedir(), '.dsh'));
    assert.ok(!fallback.base.toLowerCase().includes('node_modules'), fallback.base);
  });
});

// --- restartHelperScript ----------------------------------------------------

describe('restartHelperScript', () => {
  test('el arranque incluye bin.js y los argumentos citados (no solo los flags)', () => {
    const { bin } = fakeDsh();
    const plan = okPlan({ bin, args: ['--profile', 'web', '--patch', 'C:\\mi carpeta\\extra.yml'] });
    const script = restartHelperScript(plan);
    const quoted = plan.childArgumentLine.replace(/'/gu, "''");
    assert.ok(script.includes(`-ArgumentList '${quoted}'`), script);
    assert.ok(plan.childArgumentLine.startsWith(bin), 'bin.js tiene que ir primero');
    // El bug original: Start-Process recibía solo los flags y arrancaba `node --profile …`.
    assert.ok(!script.includes(`-ArgumentList '--profile`), 'nunca se arranca sin bin.js');
  });

  test('verifica identidad (ejecutable, argv exacto y hora de creación), confirma la muerte y aborta antes de arrancar nada', () => {
    const plan = okPlan({ bin: fakeDsh().bin, args: ['--profile', 'web', '--port', '3080'] });
    const script = restartHelperScript(plan);
    assert.ok(script.includes(`$expectedStartMs = ${plan.startedAt}`));
    assert.ok(script.includes(`$scriptIndex = ${plan.scriptIndex}`));
    assert.ok(script.includes(`$expectedArgv = @(${plan.expectedArgv.map((value) => `'${value}'`).join(', ')})`), 'el argv esperado tiene que ser el exacto');
    const order = [
      "Get-CimInstance Win32_Process -Filter \"ProcessId=$oldPid\"",
      '$oldExe = [string]$old.ExecutablePath',
      'ExecutablePath vacio',
      'Get-NormalizedPath $oldExe',
      '$actualArgv = @(ConvertFrom-DshCommandLine',
      'for ($i = 1; $i -lt $expectedArgv.Count',
      '$i -eq $scriptIndex',
      '(Get-NormalizedPath $actualArgv[$i])',
      '$old.CreationDate.ToUniversalTime()',
      'pid reciclado o proceso parecido',
      'Stop-Process -Id $oldPid -Force',
      'sigue vivo',
      'Get-NetTCPConnection -State Listen -LocalPort $port',
      'sigue ocupado',
      'Start-Process -FilePath',
    ].map((needle) => script.indexOf(needle));
    for (const index of order) assert.ok(index > 0, `falta una guarda: ${script}`);
    for (let i = 1; i < order.length; i += 1) assert.ok(order[i - 1] < order[i], 'las guardas van antes del arranque');
    assert.match(script, /\$status = 1/u);
    assert.match(script, /ABORTO: \$\(\$_.Exception\.Message\)/u);
    assert.match(script, /fin \(sin arrancar nada\)/u);
    assert.match(script, /exit \$status/u);
    assert.match(script, /-WindowStyle Hidden/u);
    assert.match(script, /-WorkingDirectory '[^']+'/u);
    // El helper desacoplado es descendiente del DSH viejo: un taskkill /T se mataría a sí mismo.
    const codeOnly = script.split('\n').filter((line) => !line.trimStart().startsWith('#')).join('\n');
    assert.ok(!/taskkill/iu.test(codeOnly), 'el reinicio no mata el árbol');
  });

  test('coordina con el mutex del lanzador de escritorio sin tocarlo', () => {
    const { bin } = fakeDsh();
    const plan = okPlan({ bin });
    const script = restartHelperScript(plan);
    assert.ok(script.includes('System.Threading.Mutex'), 'usa un mutex con nombre');
    assert.ok(script.includes(plan.coordinationMutex));
    // El plan real (sin override) usa exactamente el mismo mutex que el lanzador y la bandeja.
    const real = restartPlan({ argv: [process.execPath, bin, '--profile', 'web'], pid: 1, home: tempDir(), env: {} });
    assert.equal(real.coordinationMutex, RESTART_LAUNCHER_MUTEX);
    const launcherFile = path.join(import.meta.dirname, '..', '..', '..', 'scripts', 'launch-dsh.ps1');
    const launcher = fs.readFileSync(launcherFile, 'utf8');
    assert.ok(launcher.includes(`'${RESTART_LAUNCHER_MUTEX}'`), 'launch-dsh.ps1 tiene que usar el mismo mutex');
  });

  test('el helper cuenta un 401 como DSH respondiendo y guarda la salida del proceso nuevo', () => {
    const script = restartHelperScript(okPlan({ bin: fakeDsh().bin, args: ['--profile', 'web', '--port', '3080'] }));
    assert.match(script, /catch \{ if \(\$null -ne \$_\.Exception\.Response\) \{ \$ok = \$true \} \}/u, 'sin cookie DSH contesta 401: eso también es estar vivo');
    assert.match(script, /-RedirectStandardOutput \$out -RedirectStandardError \$err/u, 'la URL con el token nuevo no se pierde');
    assert.match(script, /Join-Path \$env:LOCALAPPDATA 'dsh-web'/u);
    assert.match(script, /if \(\$false -and \(\$outDir -and \(Test-Path/u, 'un home temporal no escribe en el registro del lanzador real');
  });

  test('sin --port no sondea ni valida puerto', () => {
    const plan = okPlan({ bin: fakeDsh().bin, args: ['--profile', 'web'] });
    const script = restartHelperScript(plan);
    assert.match(script, /\$port = 0/u);
    assert.ok(!script.includes('Invoke-WebRequest'));
    assert.match(script, /if \(\$port -gt 0\) \{/u, 'la guarda de puerto queda desactivada, no borrada');
  });
});

// --- confirmación -----------------------------------------------------------

describe('askRestartConfirmation', () => {
  const plan = okPlan({ bin: fakeDsh().bin });

  test('solo confirma con el id y la opción exacta', async () => {
    const questions = fakeQuestions(answerFor([RESTART_OPTION_YES]));
    const result = await askRestartConfirmation(questions, { id: 'a' }, plan);
    assert.equal(result.confirmed, true);
    assert.equal(result.outcome, 'confirmed');
    const [{ questions: asked, agent }] = questions.asked;
    assert.equal(asked.length, 1);
    assert.equal(asked[0].id, RESTART_CONFIRM_ID);
    assert.equal(asked[0].multiSelect, false);
    assert.deepEqual(asked[0].options.map((option) => option.label), [RESTART_OPTION_CANCEL, RESTART_OPTION_YES]);
    assert.match(asked[0].detail, new RegExp(`pid ${plan.pid}\\b`, 'u'));
    assert.match(asked[0].detail, /\*\*Se corta\*\*\n- Este turno\./u);
    assert.doesNotMatch(`${asked[0].question}\n${asked[0].detail}`, /se retoma|retomar/iu, 'no promete retomar el turno');
    assert.deepEqual(agent, { id: 'a' });
  });

  test('cancelar, o una opción que ya no se ofrece, no reinicia', async () => {
    const cancelled = await askRestartConfirmation(fakeQuestions(answerFor([RESTART_OPTION_CANCEL])), {}, plan);
    assert.equal(cancelled.confirmed, false);
    assert.equal(cancelled.outcome, 'cancelled');
    const removed = await askRestartConfirmation(fakeQuestions(answerFor(['No, seguir trabajando'])), {}, plan);
    assert.equal(removed.confirmed, false);
    assert.equal(removed.outcome, 'malformed');
  });

  test('falla cerrado con id ajeno, texto libre, opción inventada o multi-selección', async () => {
    // Una respuesta sin nuestro id es como cerrar la pregunta: «cancelled», nunca confirmada.
    const wrongId = { answers: [{ id: 'otra-pregunta', selected: [RESTART_OPTION_YES] }] };
    const foreign = await askRestartConfirmation(fakeQuestions(wrongId), {}, plan);
    assert.equal(foreign.confirmed, false);
    assert.equal(foreign.outcome, 'cancelled');
    for (const custom of ['si', 'sí', 'yes', 'dale']) {
      const result = await askRestartConfirmation(fakeQuestions(answerFor([], custom)), {}, plan);
      assert.equal(result.confirmed, false, custom);
      assert.equal(result.outcome, 'malformed');
    }
    assert.equal((await askRestartConfirmation(fakeQuestions(answerFor([RESTART_OPTION_YES], 'dale')), {}, plan)).confirmed, false);
    assert.equal((await askRestartConfirmation(fakeQuestions(answerFor(['Sí, reiniciar!'])), {}, plan)).confirmed, false);
    assert.equal((await askRestartConfirmation(fakeQuestions(answerFor([RESTART_OPTION_YES, RESTART_OPTION_CANCEL])), {}, plan)).confirmed, false);
    assert.equal((await askRestartConfirmation(fakeQuestions({}), {}, plan)).confirmed, false);
    assert.equal((await askRestartConfirmation(fakeQuestions({ answers: [] }), {}, plan)).confirmed, false);
  });

  test('un error o un aborto de la pregunta no reinician', async () => {
    const boom = fakeQuestions(() => { throw new Error('sin pestaña'); });
    const failed = await askRestartConfirmation(boom, {}, plan);
    assert.equal(failed.confirmed, false);
    assert.equal(failed.outcome, 'error');
    assert.match(failed.detail, /sin pestaña/u);

    const controller = new AbortController();
    controller.abort();
    const cancelled = fakeQuestions(answerFor([RESTART_OPTION_YES]));
    const aborted = await askRestartConfirmation(cancelled, {}, plan, { signal: controller.signal });
    assert.equal(aborted.confirmed, false);
    assert.equal(aborted.outcome, 'aborted');
    assert.equal(cancelled.asked.length, 0, 'con la señal ya cancelada ni se pregunta');

    const afterAsk = new AbortController();
    const answersLate = fakeQuestions(() => { afterAsk.abort(); return answerFor([RESTART_OPTION_YES]); });
    const late = await askRestartConfirmation(answersLate, {}, plan, { signal: afterAsk.signal });
    assert.equal(late.confirmed, false);
    assert.equal(late.outcome, 'aborted');
  });
});

// --- launchRestart ----------------------------------------------------------

describe('launchRestart', () => {
  const { bin } = fakeDsh();

  test('un fallo de spawn se informa y nunca se anuncia como reinicio', async () => {
    const plan = okPlan({ bin });
    const failed = await launchRestart(plan, { spawn: () => fakeChild({ event: 'error', error: new Error('EPERM') }) });
    assert.equal(failed.ok, false);
    assert.match(failed.reason, /no arrancó/u);
    assert.ok(fs.existsSync(plan.scriptFile), 'el script queda para poder mirarlo');

    const thrown = await launchRestart(okPlan({ bin }), { spawn: () => { throw new Error('sin powershell'); } });
    assert.equal(thrown.ok, false);
    assert.match(thrown.reason, /sin powershell/u);

    const silent = await launchRestart(okPlan({ bin }), { spawn: () => new EventEmitter(), spawnTimeoutMs: 30 });
    assert.equal(silent.ok, false);
  });

  test('un plan es un solo intento: el segundo lanzamiento no reescribe el helper', async () => {
    const plan = okPlan({ bin });
    const first = await launchRestart(plan, { spawn: () => fakeChild({ pid: 41 }) });
    assert.equal(first.ok, true);
    const again = await launchRestart(plan, { spawn: () => fakeChild({ pid: 42 }) });
    assert.equal(again.ok, false);
    assert.match(again.reason, /un plan es un solo intento/u);
  });

  test('escribe el script y devuelve el pid cuando el proceso arranca', async () => {
    const plan = okPlan({ bin });
    let call;
    const started = await launchRestart(plan, {
      spawn: (command, args, options) => { call = { command, args, options }; return fakeChild({ pid: 777 }); },
    });
    assert.equal(started.ok, true);
    assert.equal(started.pid, 777);
    assert.equal(started.scriptFile, plan.scriptFile);
    // PowerShell 5.1 con DETACHED_PROCESS sale sin ejecutar el script: se lanza vía `cmd /c start`.
    assert.equal(call.command, 'cmd.exe');
    assert.deepEqual(call.args, [restartLaunchLine(plan.scriptFile)]);
    assert.equal(call.options.windowsVerbatimArguments, true);
    assert.equal(call.options.detached, true);
    // stdin cerrado; stdout y stderr a un archivo junto al script, para que un helper que muere
    // antes de su primer Log deje evidencia.
    assert.equal(call.options.stdio[0], 'ignore');
    assert.ok(Number.isInteger(call.options.stdio[1]) && call.options.stdio[1] === call.options.stdio[2]);
    assert.ok(fs.existsSync(plan.scriptFile.replace(/\.ps1$/u, '.out.log')), 'archivo de salida del helper');
    const script = fs.readFileSync(plan.scriptFile, 'utf8');
    assert.equal(script.charCodeAt(0), 0xfeff, 'BOM para que PowerShell 5.1 lea UTF-8');
    assert.ok(script.includes(plan.scriptPath));
  });

  test('la línea de cmd lanza PowerShell oculto con el script entre comillas y rechaza rutas que cmd expandiría', async () => {
    assert.equal(restartLaunchLine('C:\\a b\\r.ps1'), '/d /s /c start "" /min powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "C:\\a b\\r.ps1"');
    let spawned = false;
    const plan = okPlan({ bin });
    const bad = { ...plan, scriptFile: plan.scriptFile.replace(/restart-/u, '%TEMP%restart-') };
    const result = await launchRestart(bad, { spawn: () => { spawned = true; return fakeChild({ pid: 1 }); } });
    assert.equal(result.ok, false);
    assert.match(result.reason, /comillas o %/u);
    assert.equal(spawned, false);
  });

  test('un plan inválido no escribe nada', async () => {
    const broken = { kind: 'error', text: 'nope' };
    let called = false;
    const result = await launchRestart(broken, { spawn: () => { called = true; return fakeChild(); } });
    assert.equal(result.ok, false);
    assert.equal(called, false);
  });
});

// --- performRestart (cableado del comando) ----------------------------------

describe('performRestart', () => {
  const plan = okPlan({ bin: fakeDsh().bin });
  const launchRecorder = () => {
    const calls = [];
    const launch = async (received) => { calls.push(received); return { ok: true, scriptFile: received.scriptFile, pid: 1 }; };
    return { calls, launch };
  };

  test('sin plan válido o sin servicio de preguntas no arranca nada', async () => {
    const { calls, launch } = launchRecorder();
    const badPlan = await performRestart({ plan: { kind: 'error', text: 'no reinicio' }, questions: fakeQuestions(answerFor([RESTART_OPTION_YES])), launch });
    assert.equal(badPlan.kind, 'error');
    assert.equal(badPlan.text, 'no reinicio');

    const noQuestions = await performRestart({ plan, questions: undefined, launch });
    assert.equal(noQuestions.kind, 'error');
    assert.match(noQuestions.text, /servicio de preguntas/u);
    assert.equal(calls.length, 0);
  });

  test('cancelar, decir que no, abortar o fallar la pregunta no arranca nada', async () => {
    const { calls, launch } = launchRecorder();
    for (const answer of [answerFor(['No, seguir trabajando']), answerFor([RESTART_OPTION_CANCEL]), answerFor([], 'si'), {}]) {
      const result = await performRestart({ plan, questions: fakeQuestions(answer), launch });
      assert.equal(result.kind, 'success');
      assert.match(result.text, /No reinicié nada|Cancelaste el reinicio; no se tocó nada/u);
    }
    const failed = await performRestart({ plan, questions: fakeQuestions(() => { throw new Error('sin pestaña'); }), launch });
    assert.equal(failed.kind, 'success');
    assert.match(failed.text, /sin pestaña/u);
    assert.equal(calls.length, 0, 'nada cancelado puede terminar en un reinicio');
  });

  test('confirmado arranca una vez; si el lanzamiento falla se dice que DSH sigue vivo', async () => {
    const { calls, launch } = launchRecorder();
    const done = await performRestart({ plan, questions: fakeQuestions(answerFor([RESTART_OPTION_YES])), launch });
    assert.equal(done.kind, 'success');
    assert.match(done.text, /Reiniciando CLDESH/u);
    // Dice que el turno se corta y no promete retomarlo; el registro queda nombrado por si no vuelve.
    assert.match(done.text, /este turno se corta/iu);
    assert.doesNotMatch(done.text, /se retoma|contin[uú]a/iu);
    assert.ok(done.text.includes(plan.logPath));
    assert.ok(done.text.split('\n').length <= 2, 'queda como fila del chat: dos líneas a lo sumo');
    assert.equal(calls.length, 1);
    assert.equal(calls[0], plan);

    const broken = await performRestart({
      plan,
      questions: fakeQuestions(answerFor([RESTART_OPTION_YES])),
      launch: async () => ({ ok: false, reason: 'EPERM' }),
    });
    assert.equal(broken.kind, 'error');
    assert.match(broken.text, /No pude lanzar el reinicio: EPERM/u);
    assert.match(broken.text, /CLDESH sigue corriendo; no se cortó nada/u);

    const thrown = await performRestart({
      plan,
      questions: fakeQuestions(answerFor([RESTART_OPTION_YES])),
      launch: async () => { throw new Error('sin powershell'); },
    });
    assert.equal(thrown.kind, 'error');
    assert.match(thrown.text, /sin powershell/u);
  });
});

// --- ejecución real del helper (solo procesos temporales de este archivo) ---

const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');

function runHelper(plan, env = {}) {
  writeRestartScript(plan);
  const result = spawnSync(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', plan.scriptFile], {
    env: { ...process.env, ...env },
    encoding: 'utf8',
    timeout: 180_000,
    windowsHide: true,
  });
  const log = fs.existsSync(plan.logPath) ? fs.readFileSync(plan.logPath, 'utf8').replace(/^\uFEFF/u, '') : '';
  return { result, log };
}

const readMarker = (file) => (fs.existsSync(file)
  ? fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
  : []);

/**
 * El helper sale en cuanto hace Start-Process: el proceso nuevo escribe su marca un instante
 * después (y más todavía con la suite cargada). Se espera la marca con un tope acotado —no un sleep
 * fijo— y después la aserción sigue siendo la estricta: tiene que haber arrancado exactamente una.
 */
async function waitForSpawns(spawns, { expected = 1, timeoutMs = 20_000 } = {}) {
  const reached = await waitFor(() => readMarker(spawns).length >= expected, { timeoutMs, stepMs: 100 });
  return { reached, starts: readMarker(spawns) };
}

/** Command line Windows records for one process (to prove what alias it was started with). */
function processCommandLine(pid) {
  const command = `$o = Get-CimInstance Win32_Process -Filter "ProcessId=${pid}"; if ($null -eq $o) { 'MISSING' } else { $o.CommandLine }`;
  const result = spawnSync(POWERSHELL, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', command], { encoding: 'utf8', windowsHide: true });
  return (result.stdout ?? '').trim();
}

describe('restartHelperScript en PowerShell real', () => {
  test('corta el DSH viejo y arranca el nuevo con bin.js y los argumentos exactos', async () => {
    const { bin } = fakeDsh();
    const home = tempDir('claude-ui-home-');
    const ready = path.join(home, 'viejo-listo.jsonl');
    const spawns = path.join(home, 'arranques.jsonl');
    const patch = path.join(home, 'mi carpeta', 'extra.yml');
    const args = ['--profile', 'web', '--patch', patch, '--no-open'];
    // Proceso "viejo": mismo bin.js y el MISMO argv que el plan (la identidad ahora es exacta).
    const startedAt = new Date();
    const old = spawn(process.execPath, [bin, ...args], {
      env: { ...process.env, DSH_TEST_HOLD: '1', DSH_TEST_OUT: ready },
      stdio: 'ignore',
    });
    try {
      assert.ok(await waitFor(() => readMarker(ready).length === 1), 'el proceso viejo no arrancó');
      const plan = okPlan({ bin, pid: old.pid, home, args, startedAt });
      const { result, log } = runHelper(plan, { DSH_TEST_OUT: spawns });
      assert.equal(result.status, 0, `${log}\n${result.stderr ?? ''}`);
      assert.match(log, /reinicio solicitado/u);
      assert.match(log, /proceso viejo terminado/u);
      assert.match(log, /nuevo pid \d+/u);
      assert.match(log, / fin$/mu);
      assert.ok(!/ABORTO/u.test(log), log);

      const exited = await waitFor(() => old.exitCode !== null || old.signalCode !== null, { timeoutMs: 10_000 });
      assert.equal(exited, true, 'el proceso viejo sigue vivo');

      const { reached, starts } = await waitForSpawns(spawns);
      assert.equal(reached, true, 'el proceso nuevo no dejó su marca a tiempo');
      assert.equal(starts.length, 1, 'tiene que haber arrancado exactamente una instancia');
      assert.equal(starts[0].argv[1], bin, 'argv[1] tiene que ser bin.js (el bug lo omitía)');
      assert.deepEqual(starts[0].argv.slice(2), args, 'los argumentos con espacios tienen que llegar enteros');
    } finally {
      try { old.kill(); } catch { /* ya está muerto */ }
    }
  });

  test('acepta el arranque real: argv[0] = «node» y la ruta de bin.js con separadores de más', async () => {
    const { bin } = fakeDsh();
    const home = tempDir('claude-ui-home-');
    const ready = path.join(home, 'viejo-listo.jsonl');
    const spawns = path.join(home, 'arranques.jsonl');
    const args = ['--profile', 'web', '--no-open'];
    const startedAt = new Date();
    // Como el DSH vivo (pid 6200): la línea de comando empieza con 'node' y el bin.js aparece con
    // doble separador («…npm\\node_modules…»). El plan usa la ruta canónica: tiene que coincidir.
    const doubled = bin.replace(`${path.sep}lib${path.sep}`, `${path.sep}${path.sep}lib${path.sep}${path.sep}`);
    const old = spawn(process.execPath, [doubled, ...args], {
      argv0: 'node',
      env: { ...process.env, DSH_TEST_HOLD: '1', DSH_TEST_OUT: ready },
      stdio: 'ignore',
    });
    try {
      assert.ok(await waitFor(() => readMarker(ready).length === 1), 'el proceso viejo no arrancó');
      const commandLine = processCommandLine(old.pid);
      assert.match(commandLine, /^node /u, 'el alias tiene que estar en la línea de comando');
      assert.ok(commandLine.includes(`${path.sep}${path.sep}lib${path.sep}${path.sep}`), commandLine);
      const plan = okPlan({ bin, pid: old.pid, home, args, startedAt });
      const { result, log } = runHelper(plan, { DSH_TEST_OUT: spawns });
      assert.equal(result.status, 0, log);
      assert.match(log, /proceso viejo terminado/u);
      assert.ok(!/ABORTO/u.test(log), log);
      const exited = await waitFor(() => old.exitCode !== null || old.signalCode !== null, { timeoutMs: 10_000 });
      assert.equal(exited, true, 'el proceso viejo sigue vivo');
      const { reached, starts } = await waitForSpawns(spawns);
      assert.equal(reached, true, 'el proceso nuevo no dejó su marca a tiempo');
      assert.equal(starts.length, 1);
      assert.equal(starts[0].argv[1], bin);
    } finally {
      try { old.kill(); } catch { /* nada */ }
    }
  });

  test('si el ejecutable del pid viejo no es el nuestro, no lo mata aunque el argv coincida', async () => {
    const { bin } = fakeDsh();
    const home = tempDir('claude-ui-home-');
    const ready = path.join(home, 'viejo-listo.jsonl');
    const spawns = path.join(home, 'arranques.jsonl');
    const args = ['--profile', 'web', '--no-open'];
    const startedAt = new Date();
    const old = spawn(process.execPath, [bin, ...args], {
      env: { ...process.env, DSH_TEST_HOLD: '1', DSH_TEST_OUT: ready },
      stdio: 'ignore',
    });
    try {
      assert.ok(await waitFor(() => readMarker(ready).length === 1), 'el proceso viejo no arrancó');
      // El plan dice que este DSH corre con otro node.exe: el pid no es el nuestro.
      const plan = okPlan({ bin, pid: old.pid, home, args, startedAt, execPath: path.join(home, 'otro', 'node.exe') });
      const { result, log } = runHelper(plan, { DSH_TEST_OUT: spawns });
      assert.equal(result.status, 1, log);
      assert.match(log, /ABORTO: el pid \d+ ejecuta/u);
      assert.match(log, /fin \(sin arrancar nada\)/u);
      assert.equal(readMarker(spawns).length, 0);
      assert.doesNotThrow(() => process.kill(old.pid, 0), 'el proceso no se tenía que matar');
    } finally {
      try { old.kill(); } catch { /* nada */ }
    }
  });

  test('un proceso cuya línea de comando menciona bin.js pero cuyo argv no es el nuestro no se mata', async () => {
    const { bin } = fakeDsh();
    const home = tempDir('claude-ui-home-');
    const spawns = path.join(home, 'arranques.jsonl');
    const other = path.join(home, 'otro.mjs');
    fs.writeFileSync(other, 'setInterval(() => {}, 1000);\n');
    // Caso reportado: `node otro.mjs <bin.js> …` pasa cualquier chequeo de "la línea menciona bin.js".
    const foreign = spawn(process.execPath, [other, bin, 'web', '--no-open'], { stdio: 'ignore' });
    try {
      await sleep(300);
      const plan = okPlan({ bin, pid: foreign.pid, home, args: ['--profile', 'web', '--no-open'], startedAt: new Date() });
      const { result, log } = runHelper(plan, { DSH_TEST_OUT: spawns });
      assert.equal(result.status, 1, log);
      assert.match(log, new RegExp(`ABORTO: el pid ${foreign.pid} no es este DSH \\(argumento 1`, 'u'));
      assert.match(log, /fin \(sin arrancar nada\)/u);
      assert.equal(readMarker(spawns).length, 0, 'no se puede arrancar nada tras un aborto');
      assert.doesNotThrow(() => process.kill(foreign.pid, 0), 'el proceso ajeno tiene que seguir vivo');
    } finally {
      try { foreign.kill(); } catch { /* nada */ }
    }
  });

  test('un pid reciclado (mismo argv, hora de creación distinta) no se mata', async () => {
    const { bin } = fakeDsh();
    const home = tempDir('claude-ui-home-');
    const ready = path.join(home, 'viejo-listo.jsonl');
    const spawns = path.join(home, 'arranques.jsonl');
    const args = ['--profile', 'web', '--no-open'];
    const startedAt = new Date();
    const old = spawn(process.execPath, [bin, ...args], {
      env: { ...process.env, DSH_TEST_HOLD: '1', DSH_TEST_OUT: ready },
      stdio: 'ignore',
    });
    try {
      assert.ok(await waitFor(() => readMarker(ready).length === 1), 'el proceso viejo no arrancó');
      // El plan dice que "este DSH" arrancó hace un minuto: el pid que tenemos es otro.
      const plan = okPlan({ bin, pid: old.pid, home, args, startedAt: new Date(startedAt.getTime() - 60_000) });
      const { result, log } = runHelper(plan, { DSH_TEST_OUT: spawns });
      assert.equal(result.status, 1, log);
      assert.match(log, /pid reciclado o proceso parecido/u);
      assert.match(log, /fin \(sin arrancar nada\)/u);
      assert.equal(readMarker(spawns).length, 0);
      assert.doesNotThrow(() => process.kill(old.pid, 0), 'el proceso no se tenía que matar');
    } finally {
      try { old.kill(); } catch { /* nada */ }
    }
  });

  test('no arranca una segunda instancia si el puerto sigue ocupado', async () => {
    const { bin } = fakeDsh();
    const home = tempDir('claude-ui-home-');
    const spawns = path.join(home, 'arranques.jsonl');
    const server = net.createServer();
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    try {
      // Los pids de Windows son múltiplos de 4: este no puede existir.
      const plan = okPlan({ bin, pid: 3_999_997, home, args: ['--profile', 'web', '--port', String(port)] });
      const { result, log } = runHelper(plan, { DSH_TEST_OUT: spawns });
      assert.equal(result.status, 1, log);
      assert.match(log, /el pid viejo 3999997 ya no existia/u);
      assert.match(log, new RegExp(`ABORTO: el puerto ${port} sigue ocupado`, 'u'));
      assert.match(log, /fin \(sin arrancar nada\)/u);
      assert.equal(readMarker(spawns).length, 0);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  });
});

test('solo el DSH del home por defecto escribe en el registro del lanzador de escritorio', () => {
  const { bin } = fakeDsh();
  // Solo se arma el plan (ni se escribe ni se ejecuta el helper): un home real acá no toca nada.
  assert.equal(okPlan({ bin, home: path.join(os.tmpdir(), 'otro-home') }).defaultHome, false);
  assert.equal(okPlan({ bin, home: path.join(os.homedir(), '.dsh') }).defaultHome, true);
  assert.equal(okPlan({ bin, home: path.join(os.homedir(), '.DSH') }).defaultHome, true, 'Windows no distingue mayúsculas');
});
