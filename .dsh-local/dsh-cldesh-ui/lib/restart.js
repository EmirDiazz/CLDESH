// Server half of `/restart`: deduce the boot command, ask for confirmation and hand the
// stop+start to a detached PowerShell helper.
//
// Safety rules this module enforces (each one is a defect that used to be open):
//   1. The plan is refused unless the argv provably belongs to the DSH host: `argv[0]` must be
//      a Node executable and `argv[1]` must be a `bin.js` whose neighbouring package.json is
//      `@deepseek-ai/dsh`. A child `node some-script.mjs` is NOT accepted as DSH any more.
//   2. `argv[1]` (bin.js) is part of what the helper starts. It used to be dropped from
//      Start-Process -ArgumentList, so the "new DSH" was really `node --profile web …`.
//   3. Arguments are re-quoted for the Windows command line, so `--patch "C:\mi carpeta\x.yml"`
//      arrives as ONE argument, and `--port=3080` is understood as well as `--port 3080`.
//   4. The helper never starts a second instance: it proves the old pid is this DSH (same
//      executable, exact same argv, and a creation time that matches this process, so a recycled
//      pid cannot pass), proves it is dead, waits for the port to be free and holds the desktop
//      launcher's named mutex while it swaps processes. If any of that cannot be shown, it aborts
//      and starts nothing.
//   5. Confirmation is fail-closed: the answer must carry our question id, exactly one selected
//      option and no free text, and cancellation/abort/error never start anything.
//   6. A spawn failure is reported, never announced as a successful restart.
//   7. Nothing promises that the cut turn is resumed: session durability is the host's, and this
//      module has no way to prove continuity.
//   8. One plan, one attempt: the helper script gets a unique file name and is written with `wx`,
//      so two concurrent invocations can never overwrite each other's helper.
//   9. The new process inherits the captured cwd and the Node flags (execArgv), so relative
//      `--patch` paths and `--loader` style flags keep meaning what they meant.
import { spawn as spawnProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Arranque de ESTE proceso, calculado una sola vez: recalculado en cada lectura, la interfaz
// creía que CLDESH se había reiniciado cada vez que ese valor oscilaba un milisegundo.
export const PROCESS_STARTED_AT_MS = Math.round(Date.now() - process.uptime() * 1000);

/** Package that owns `lib/bin.js`; the plan is refused for anything else. */
export const RESTART_HOST_PACKAGE = '@deepseek-ai/dsh';
/** Id echoed back by the confirmation answer (fail-closed check). */
export const RESTART_CONFIRM_ID = 'restart-dsh';
/**
 * Exact labels: anything else (including free text) is not an approval. Son dos acciones y nada más:
 * reiniciar o volver. «No, seguir trabajando» decía lo mismo que «Cancelar» y agregaba una tercera
 * puerta a una decisión de dos estados.
 */
export const RESTART_OPTION_YES = 'Reiniciar ahora';
export const RESTART_OPTION_CANCEL = 'Cancelar';
/**
 * Same named mutex scripts/launch-dsh.ps1 and dsh-tray.ps1 use. Holding it while the helper
 * swaps processes is what keeps the desktop shortcut from starting a second instance on the
 * same home; the launcher scripts are not modified.
 */
export const RESTART_LAUNCHER_MUTEX = 'Local\\DSHWebLauncher-8f473d9a';
/** Ports outside this range are not a port we can probe. */
const PORT_MIN = 1;
const PORT_MAX = 65_535;
const NODE_EXECUTABLE_RE = /^node(js)?(\.exe)?$/iu;
/** Flags that make the process print something and exit instead of serving: restarting them is pointless. */
const NON_SERVER_ARGS = new Set(['--dump-config', '--dump-default-config', '--help', '-h', '-v', '--version']);
/** Upper bound for waiting on the helper to be created (spawn really happening). */
export const RESTART_SPAWN_TIMEOUT_MS = 5_000;
/**
 * How far the running process's creation time may sit from the plan's estimate. This is what
 * separates "this pid is our DSH" from "this pid was recycled by an unrelated process".
 */
export const RESTART_START_TOLERANCE_MS = 5_000;

const failure = (reason, text) => ({ kind: 'error', reason, text });

/**
 * Quote one argument with the MSVCRT/CRT rules used by the Windows command line, so Python-style
 * helpers such as `Start-Process -ArgumentList` (which joins an array with bare spaces, losing any
 * argument that contains one) get exactly one argument back.
 * @param {string} value - single logical argument.
 * @returns {string} the argument, quoted only when it needs it.
 */
export function quoteWindowsArgument(value) {
  const text = String(value);
  if (text === '') return '""';
  if (/^[^\s"]*$/u.test(text)) return text;
  let quoted = '"';
  let backslashes = 0;
  for (const char of text) {
    if (char === '\\') { backslashes += 1; continue; }
    if (char === '"') { quoted += '\\'.repeat(backslashes * 2 + 1) + '"'; backslashes = 0; continue; }
    quoted += '\\'.repeat(backslashes) + char;
    backslashes = 0;
  }
  return `${quoted}${'\\'.repeat(backslashes * 2)}"`;
}

/** True when the executable is a Node binary (what `process.argv[0]` is for a `dsh` boot). */
export function isNodeExecutable(execPath) {
  return NODE_EXECUTABLE_RE.test(path.basename(String(execPath ?? '')));
}

/**
 * True only when the script is the host's `lib/bin.js`, proven by the package.json next to it.
 * This is the check that rejects an arbitrary Node child script (`node mi-helper.mjs`).
 * @param {string} scriptPath - candidate `argv[1]`.
 */
export function isDshBinScript(scriptPath) {
  if (typeof scriptPath !== 'string' || scriptPath.trim() === '') return false;
  const resolved = path.resolve(scriptPath);
  if (path.basename(resolved).toLowerCase() !== 'bin.js') return false;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(path.dirname(resolved), '..', 'package.json'), 'utf8'));
    return manifest?.name === RESTART_HOST_PACKAGE;
  } catch {
    return false;
  }
}

/**
 * Port the process was started with. Understands `--port 3080` and `--port=3080` (last one wins).
 * @param {readonly string[]} args - argv after `node bin.js`.
 * @returns {{ port?: number, invalid?: string }} the port, or why the given value is not usable.
 */
export function restartPort(args = []) {
  let raw;
  for (let index = 0; index < args.length; index += 1) {
    const value = String(args[index]);
    const inline = /^--port=(.*)$/u.exec(value);
    if (inline !== null) { raw = inline[1]; continue; }
    if (value === '--port') { raw = args[index + 1]; index += 1; }
  }
  if (raw === undefined) return {};
  const text = String(raw).trim();
  if (!/^\d+$/u.test(text)) return { invalid: `«${text}» no es un número` };
  const port = Number(text);
  if (port < PORT_MIN || port > PORT_MAX) return { invalid: `«${text}» está fuera de ${PORT_MIN}-${PORT_MAX}` };
  return { port };
}

/** Home DSH runs with: explicit argument, then `$DSH_HOME`, then `~/.dsh` (host precedence). */
function resolveRestartHome(home, env) {
  const explicit = typeof home === 'string' ? home.trim() : '';
  if (explicit !== '') return path.resolve(explicit);
  const fromEnv = typeof env?.DSH_HOME === 'string' ? env.DSH_HOME.trim() : '';
  return path.resolve(fromEnv !== '' ? fromEnv : path.join(os.homedir(), '.dsh'));
}

/**
 * Absolute, symlink-resolved path of the executable we were started with, without the `\\?\`
 * prefix. The name of this path is the only thing compared against the old process's
 * `Win32_Process.ExecutablePath`; the text of `argv[0]` is not compared because a real launch can
 * show a bare alias such as `node` while the process is the canonical `node.exe`.
 * @param {string} execPath - `argv[0]` of the current process.
 * @returns {string} the canonical path (falls back to an absolute path if the file cannot be read).
 */
export function canonicalExecutablePath(execPath) {
  const raw = String(execPath ?? '');
  const strip = (value) => (value.startsWith('\\\\?\\') ? value.slice(4) : value);
  try {
    return strip(fs.realpathSync(raw));
  } catch {
    return strip(path.resolve(raw));
  }
}

/**
 * Deduce the boot command from the real argv, and refuse anything that cannot be restarted safely.
 * Exported so tests can build a plan without any process being touched.
 * @param {object} [options] - overrides; the process itself is the default source of truth.
 * @returns {object} `{ kind: 'ok', …plan }` or `{ kind: 'error', reason, text }`.
 */
export function restartPlan({
  argv = process.argv,
  pid = process.pid,
  home,
  env = process.env,
  coordinationMutex = RESTART_LAUNCHER_MUTEX,
  startedAt,
  execArgv,
  cwd,
} = {}) {
  const list = Array.isArray(argv) ? argv.filter((value) => typeof value === 'string') : [];
  const [execPath, scriptPath, ...args] = list;
  if (!execPath || !scriptPath) {
    return failure('argv', 'No puedo deducir con qué comando se arrancó CLDESH (argv inesperado): no reinicio.');
  }
  if (!isNodeExecutable(execPath)) {
    return failure('exec', `El proceso actual no viene de un ejecutable de Node («${path.basename(execPath)}»): no puedo demostrar un arranque equivalente, así que no reinicio.`);
  }
  if (!isDshBinScript(scriptPath)) {
    return failure('not-dsh', `El argv apunta a «${scriptPath}», que no es el bin.js del host ${RESTART_HOST_PACKAGE}. No reinicio: podría matar y arrancar otra cosa.`);
  }
  const nonServer = args.map((value) => String(value).toLowerCase()).find((value) => NON_SERVER_ARGS.has(value));
  if (nonServer !== undefined) {
    return failure('mode', `Este proceso se arrancó con ${nonServer} (imprime y sale), no como servidor CLDESH: no hay nada que reiniciar.`);
  }
  const parsed = restartPort(args);
  if (parsed.invalid !== undefined) {
    return failure('port', `No puedo leer el puerto del argv (${parsed.invalid}): no reinicio, porque no podría comprobar que no queda otra instancia escuchando.`);
  }
  if (!Number.isInteger(pid) || pid <= 0) {
    return failure('pid', `El pid actual (${String(pid)}) no sirve para cortar el proceso viejo: no reinicio.`);
  }
  // Flags de Node (`--max-old-space-size`, `--loader`, …): van antes de bin.js y tienen que volver a
  // viajar en el arranque nuevo, o el proceso nuevo no es el mismo tipo de proceso.
  const rawFlags = execArgv === undefined ? process.execArgv : execArgv;
  if (!Array.isArray(rawFlags) || rawFlags.some((value) => typeof value !== 'string' || value === '')) {
    return failure('exec-argv', 'No puedo leer los flags de Node con los que se arrancó CLDESH (execArgv inesperado): no reinicio.');
  }
  const nodeFlags = [...rawFlags];
  // cwd: un `--patch` relativo o un `--loader ./x.mjs` se resuelven contra el directorio del proceso;
  // PowerShell arranca en otro lado, así que se captura y se le pasa al hijo.
  const rawCwd = typeof cwd === 'string' && cwd.trim() !== '' ? cwd : process.cwd();
  let resolvedCwd;
  try {
    resolvedCwd = path.resolve(rawCwd);
    if (!fs.statSync(resolvedCwd).isDirectory()) throw new Error('no es un directorio');
  } catch {
    return failure('cwd', `El directorio de trabajo del proceso (${String(rawCwd)}) no existe o no es un directorio: no reinicio, porque el comando nuevo arrancaría en otro lado.`);
  }
  // Hora de creación estimada de ESTE proceso: es lo que impide que un pid reciclado pase por DSH.
  const rawStart = startedAt === undefined ? PROCESS_STARTED_AT_MS : (startedAt instanceof Date ? startedAt.getTime() : Number(startedAt));
  if (!Number.isFinite(rawStart) || rawStart <= 0) {
    return failure('start', 'No puedo fijar la hora de creación de este proceso: sin eso no puedo distinguir un pid reciclado, así que no reinicio.');
  }
  const resolvedHome = resolveRestartHome(home, env);
  const localAppData = env.LOCALAPPDATA;
  const launcherLogFolder = ['dsh-web-next', 'dsh-web'].find((folder) => localAppData &&
    path.resolve(localAppData, folder, 'dsh-home').toLowerCase() === resolvedHome.toLowerCase());
  const profile = args.find((arg) => arg.startsWith('--profile='))?.slice('--profile='.length)
    ?? (args.includes('--profile') ? args[args.indexOf('--profile') + 1] : undefined);
  const base = path.join(resolvedHome, 'restart');
  const childArguments = [...nodeFlags, scriptPath, ...args];
  const expectedArgv = [execPath, ...childArguments];
  // Ejecutable canónico para comparar identidad: `argv[0]` puede ser un alias («node») y por eso no
  // se compara el token 0 del texto; se compara la ruta real del ejecutable del proceso viejo.
  const execPathReal = canonicalExecutablePath(execPath);
  // Un script por intento: dos invocaciones no pueden sobrescribirse el helper en carrera.
  const attempt = `${Date.now()}-${randomUUID().replaceAll('-', '').slice(0, 10)}`;
  return {
    kind: 'ok',
    execPath,
    execPathReal,
    scriptPath,
    args,
    execArgv: nodeFlags,
    cwd: resolvedCwd,
    startedAt: Math.round(rawStart),
    childArguments,
    childArgumentLine: childArguments.map(quoteWindowsArgument).join(' '),
    expectedArgv,
    // Posición del token que es la ruta de bin.js dentro de `expectedArgv`; se compara como ruta
    // normalizada porque la línea de comando real puede traer separadores de más («npm\\node_modules»).
    scriptIndex: 1 + nodeFlags.length,
    commandLine: expectedArgv.map(quoteWindowsArgument).join(' '),
    port: parsed.port,
    pid,
    home: resolvedHome,
    base,
    logPath: path.join(base, 'restart.log'),
    launcherLogFolder,
    preferredLogFolder: profile?.toLowerCase() === 'web-next' ? 'dsh-web-next' : 'dsh-web',
    defaultHome: resolvedHome.toLowerCase() === path.resolve(os.homedir(), '.dsh').toLowerCase(),
    scriptFile: path.join(base, `restart-${attempt}.ps1`),
    coordinationMutex,
  };
}

/**
 * Texto de la pestaña de confirmación. El servicio publica estos tres campos y la pestaña los pinta
 * así: `header` como antetítulo, `question` como título corto y `detail` como markdown (el host lo
 * renderiza con MarkdownText). Por eso el detalle va con encabezados en negrita y viñetas de una
 * línea: se lee de un vistazo qué se corta, qué se conserva y qué pasa después.
 * Se arma aparte de {@link askRestartConfirmation} para poder auditarlo sin lanzar preguntas.
 * @param {object} plan - plan returned by {@link restartPlan}.
 * @param {string[]} [impact] - qué más se corta (ver `restartImpact` en el paquete).
 * @returns {{ header: string, question: string, detail: string }} las tres partes del prompt.
 */
export function restartPromptText(plan, impact = []) {
  const extra = Array.isArray(impact) ? impact.filter((line) => typeof line === 'string' && line.trim() !== '') : [];
  const port = plan?.port === undefined ? 'el mismo puerto de siempre' : `el puerto ${plan.port}`;
  const detail = [
    `El proceso de este chat (pid ${plan?.pid ?? '?'}) se corta y el nuevo arranca con el mismo comando.`,
    '',
    '**Se corta**',
    '- Este turno.',
    ...(extra.length > 0
      ? extra.map((line) => `- ${line}`)
      : ['- Nada más: no hay otros chats, subagentes, trabajos en segundo plano, navegadores, loops ni objetivos en marcha.']),
    '',
    '**Se conserva**',
    '- Sesiones, ajustes, permisos y precios.',
    '',
    '**Después**',
    `- La página se reconecta sola en ${port}.`,
    // La ruta completa la conoce el plan; se pega como código para que se pueda leer y copiar.
    plan?.logPath ? `- Si no vuelve, el registro está en \`${plan.logPath}\`.` : '- Si no vuelve, el registro está en la carpeta `restart` del perfil.',
  ].join('\n');
  return { header: 'Reinicio del servidor', question: '¿Reinicio CLDESH ahora?', detail };
}

/**
 * Confirmation question. Fail-closed: only an exact option of THIS question counts.
 * @param {object} questions - `userQuestions` service.
 * @param {object} agent - receiving agent (the exact live root).
 * @param {object} plan - plan returned by {@link restartPlan}.
 * @param {object} [options] - `signal` of the dispatching request, and the `impact` list.
 * @returns {Promise<{ confirmed: boolean, outcome: string, detail: string }>} outcome is
 *   `confirmed` | `cancelled` | `aborted` | `error` | `malformed`.
 */
export async function askRestartConfirmation(questions, agent, plan, { signal, impact = [] } = {}) {
  if (signal?.aborted) return { confirmed: false, outcome: 'aborted', detail: 'la petición ya estaba cancelada' };
  const prompt = restartPromptText(plan, impact);
  let answer;
  try {
    answer = await questions.ask({
      questions: [{
        id: RESTART_CONFIRM_ID,
        header: prompt.header,
        question: prompt.question,
        detail: prompt.detail,
        options: [
          { label: RESTART_OPTION_CANCEL, description: 'Cierra la pregunta sin reiniciar: todo sigue como está.' },
          { label: RESTART_OPTION_YES, description: 'Corta este turno y deja CLDESH levantando con el mismo comando.' },
        ],
        multiSelect: false,
      }],
      agent,
      ...(signal === undefined ? {} : { signal }),
    });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    const aborted = signal?.aborted === true || error?.code === 'ASK_ABORTED';
    return { confirmed: false, outcome: aborted ? 'aborted' : 'error', detail };
  }
  if (signal?.aborted) return { confirmed: false, outcome: 'aborted', detail: 'la petición se canceló mientras esperaba la respuesta' };
  const item = Array.isArray(answer?.answers) ? answer.answers.find((entry) => entry?.id === RESTART_CONFIRM_ID) : undefined;
  // Omitir la pregunta, cerrarla o dejarla sin elegir no es un error: es no reiniciar. Antes salía como
  // respuesta mal formada («No reinicié nada: …») y la persona no veía que su gesto había cancelado.
  if (item === undefined) return { confirmed: false, outcome: 'cancelled', detail: 'cerraste la pregunta sin elegir' };
  if (item.custom !== undefined && String(item.custom).trim() !== '') {
    return { confirmed: false, outcome: 'malformed', detail: 'contestaste con texto libre, no con una de las opciones' };
  }
  const selected = Array.isArray(item.selected) ? item.selected : [];
  if (selected.length === 0) return { confirmed: false, outcome: 'cancelled', detail: 'no elegiste ninguna opción' };
  if (selected.length !== 1) return { confirmed: false, outcome: 'malformed', detail: 'la respuesta no eligió exactamente una opción' };
  const [label] = selected;
  if (label === RESTART_OPTION_YES) return { confirmed: true, outcome: 'confirmed', detail: 'confirmado' };
  if (label === RESTART_OPTION_CANCEL) return { confirmed: false, outcome: 'cancelled', detail: 'cancelaste' };
  return { confirmed: false, outcome: 'malformed', detail: `la opción «${label}» no es una de las ofrecidas` };
}

/**
 * PowerShell helper that swaps the process. It runs detached so it survives the host it kills,
 * and it refuses to start anything it cannot prove safe (see the header of this module).
 * Exported so tests can inspect it without running it.
 * @param {object} plan - plan returned by {@link restartPlan}.
 */
export function restartHelperScript(plan) {
  const quotePs = (value) => `'${String(value).replace(/'/gu, "''")}'`;
  const psArray = (values) => `@(${values.map(quotePs).join(', ')})`;
  const portLine = plan.port === undefined ? '$port = 0' : `$port = ${plan.port}`;
  const probe = plan.port === undefined
    ? ''
    : `
  $ok = $false
  for ($i = 0; $i -lt 90 -and -not $ok; $i++) {
    Start-Sleep -Seconds 1
    # Sin cookie, DSH contesta 401 y PowerShell 5.1 lo lanza como excepción: cualquier respuesta HTTP
    # (también 401) prueba que el DSH nuevo está escuchando. Solo un error sin respuesta es "no responde".
    try { Invoke-WebRequest -Uri ${quotePs(`http://127.0.0.1:${plan.port}/`)} -UseBasicParsing -TimeoutSec 2 | Out-Null; $ok = $true } catch { if ($null -ne $_.Exception.Response) { $ok = $true } }
  }
  if ($ok) { Log 'nuevo DSH respondiendo' } else { Log 'el nuevo DSH no respondio en 90s (revisar el log del proceso)' }`;
  return `# Generado por /restart de dsh-cldesh-ui. No editar a mano.
# Reinicia DSH con el mismo comando, solo si puede demostrar que el cambio es seguro:
# el pid viejo tiene que ser este DSH, tiene que morir de verdad y el puerto tiene que quedar libre.
$log = ${quotePs(plan.logPath)}
New-Item -ItemType Directory -Force -Path (Split-Path -Parent $log) | Out-Null
function Log($message) { "$(Get-Date -Format o) $message" | Out-File -FilePath $log -Append -Encoding utf8 }

# Parte una linea de comando de Windows en argumentos con las mismas reglas que usa el sistema,
# para poder comparar el argv del proceso viejo con el de este DSH pieza por pieza.
function ConvertFrom-DshCommandLine([string]$line) {
  $arguments = New-Object System.Collections.ArrayList
  $current = New-Object System.Text.StringBuilder
  $inQuotes = $false
  $index = 0
  while ($index -lt $line.Length) {
    $char = $line[$index]
    if ($char -eq [char]'\\') {
      $slashes = 0
      while ($index -lt $line.Length -and $line[$index] -eq [char]'\\') { $slashes++; $index++ }
      if ($index -lt $line.Length -and $line[$index] -eq '"') {
        [void]$current.Append('\\', [Math]::Floor($slashes / 2))
        if ($slashes % 2 -eq 1) { [void]$current.Append('"'); $index++ }
      } else {
        [void]$current.Append('\\', $slashes)
      }
      continue
    }
    if ($char -eq '"') { $inQuotes = -not $inQuotes; $index++; continue }
    if (-not $inQuotes -and ($char -eq ' ' -or $char -eq [char]9)) {
      if ($current.Length -gt 0) { [void]$arguments.Add($current.ToString()); [void]$current.Clear() }
      $index++
      continue
    }
    [void]$current.Append($char)
    $index++
  }
  if ($current.Length -gt 0) { [void]$arguments.Add($current.ToString()) }
  return @($arguments)
}

# Ruta absoluta normalizada, sin el prefijo \\?\ que agrega alguna API.
function Get-NormalizedPath([string]$value) {
  $full = [System.IO.Path]::GetFullPath($value)
  if ($full.StartsWith('\\\\?\\')) { $full = $full.Substring(4) }
  return $full
}

function Invoke-DshRestart {
  $execPath = ${quotePs(plan.execPath)}
  $execPathReal = ${quotePs(plan.execPathReal)}
  $oldPid = ${plan.pid}
  $expectedStartMs = ${plan.startedAt}
  $expectedArgv = ${psArray(plan.expectedArgv)}
  $scriptIndex = ${plan.scriptIndex}
  ${portLine}
  # 1) Identidad del pid viejo: mismo EJECUTABLE (ruta real, no el texto de argv[0]) + MISMO argv
  #    desde bin.js en adelante + hora de creacion compatible. Alcanzar con "la linea de comando
  #    menciona bin.js" dejaba pasar a otro proceso (por ejemplo 'node otro.mjs <bin.js>').
  $old = Get-CimInstance Win32_Process -Filter "ProcessId=$oldPid" -ErrorAction SilentlyContinue
  if ($null -ne $old) {
    $oldExe = [string]$old.ExecutablePath
    # Un arranque real puede mostrar argv[0] = 'node' mientras el archivo es el node.exe canonico:
    # por eso el alias se acepta solo cuando la ruta del ejecutable esta probada.
    if ([string]::IsNullOrWhiteSpace($oldExe)) {
      throw "no pude leer la ruta del ejecutable del pid $oldPid (ExecutablePath vacio): no lo mato y no arranco nada"
    }
    if (-not [string]::Equals((Get-NormalizedPath $oldExe), (Get-NormalizedPath $execPathReal), [System.StringComparison]::OrdinalIgnoreCase)) {
      throw "el pid $oldPid ejecuta '$oldExe', no '$execPathReal': no lo mato y no arranco nada"
    }
    $actualArgv = @(ConvertFrom-DshCommandLine ([string]$old.CommandLine))
    if ($actualArgv.Count -ne $expectedArgv.Count) {
      throw "el pid $oldPid tiene $($actualArgv.Count) argumentos y este DSH se arranco con $($expectedArgv.Count): no lo mato y no arranco nada"
    }
    # El token 0 es el ejecutable tal como se invoco ('node', 'node.exe', ruta completa): ya quedo
    # probado arriba por ExecutablePath, asi que basta con exigir el mismo resto. El token de bin.js
    # se compara como RUTA normalizada: el arranque real puede traer separadores repetidos.
    for ($i = 1; $i -lt $expectedArgv.Count; $i++) {
      if ($i -eq $scriptIndex) {
        $same = [string]::Equals((Get-NormalizedPath $actualArgv[$i]), (Get-NormalizedPath $expectedArgv[$i]), [System.StringComparison]::OrdinalIgnoreCase)
      } else {
        $same = [string]::Equals([string]$actualArgv[$i], [string]$expectedArgv[$i], [System.StringComparison]::OrdinalIgnoreCase)
      }
      if (-not $same) {
        throw "el pid $oldPid no es este DSH (argumento \${i}: '$($actualArgv[$i])' en vez de '$($expectedArgv[$i])'): no lo mato y no arranco nada"
      }
    }
    try { $drift = [Math]::Abs(([System.DateTimeOffset]$old.CreationDate.ToUniversalTime()).ToUnixTimeMilliseconds() - $expectedStartMs) }
    catch { throw "no pude leer la hora de creacion del pid $oldPid ($($_.Exception.Message)): no lo mato y no arranco nada" }
    if ($drift -gt ${RESTART_START_TOLERANCE_MS}) {
      throw "el pid $oldPid se creo con $drift ms de diferencia respecto de este DSH (pid reciclado o proceso parecido): no lo mato y no arranco nada"
    }
    # Solo se termina ESE pid, nunca el arbol: este helper es un descendiente desacoplado del DSH
    # viejo, asi que un taskkill /T lo mataria a si mismo. Los nietos que el proceso viejo haya
    # dejado no los limpia este reinicio y no se promete lo contrario.
    try { Stop-Process -Id $oldPid -Force -ErrorAction Stop; Log 'proceso viejo terminado' }
    catch { throw "no pude terminar el pid viejo $oldPid ($($_.Exception.Message)): no arranco otra instancia sobre el mismo home" }
    # 2) Si el viejo sigue vivo, arrancar otro sobre el mismo DSH_HOME se pisan el almacenamiento.
    $alive = $true
    for ($i = 0; $i -lt 20 -and $alive; $i++) {
      Start-Sleep -Milliseconds 500
      if ($null -eq (Get-Process -Id $oldPid -ErrorAction SilentlyContinue)) { $alive = $false }
    }
    if ($alive) { throw "el pid viejo $oldPid sigue vivo: no arranco otra instancia sobre el mismo DSH_HOME" }
  } else {
    Log "el pid viejo $oldPid ya no existia"
  }
  # 3) Puerto ocupado = ya hay un DSH escuchando: no se duplica la instancia.
  if ($port -gt 0) {
    $busy = $true
    for ($i = 0; $i -lt 10 -and $busy; $i++) {
      $listening = @(Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue)
      if ($listening.Count -eq 0) { $busy = $false } else { Start-Sleep -Milliseconds 500 }
    }
    if ($busy) { throw "el puerto $port sigue ocupado: no arranco una segunda instancia" }
  }
  # 4) Arranque con el mismo comando (bin.js incluido), los mismos argumentos ya citados y el mismo
  #    directorio de trabajo: un --patch relativo tiene que apuntar al mismo archivo que antes.
  Start-Sleep -Seconds 1
  #    Comparte logs solo con el lanzador de este home (o el launcher antiguo del home por defecto).
  $outDir = $null
  if ($env:LOCALAPPDATA) {
    $outDir = Join-Path $env:LOCALAPPDATA ${quotePs(plan.launcherLogFolder ?? plan.preferredLogFolder ?? 'dsh-web')}
    ${plan.defaultHome && !plan.launcherLogFolder ? "if (-not (Test-Path -LiteralPath $outDir)) { $outDir = Join-Path $env:LOCALAPPDATA 'dsh-web' }" : ''}
  }
  if (${plan.defaultHome || plan.launcherLogFolder ? '$true' : '$false'} -and ($outDir -and (Test-Path -LiteralPath $outDir))) { $out = Join-Path $outDir 'dsh.log'; $err = Join-Path $outDir 'dsh.err.log' }
  else { $out = ${quotePs(plan.scriptFile.replace(/\.ps1$/u, '.dsh.log'))}; $err = ${quotePs(plan.scriptFile.replace(/\.ps1$/u, '.dsh.err.log'))} }
  $started = Start-Process -FilePath ${quotePs(plan.execPath)} -ArgumentList ${quotePs(plan.childArgumentLine)} -WorkingDirectory ${quotePs(plan.cwd)} -PassThru -WindowStyle Hidden -RedirectStandardOutput $out -RedirectStandardError $err
  Log "nuevo pid $($started.Id) - salida en $out"
  # Misma ayuda que launch-dsh.ps1: con la PC cargada, el arranque compite por CPU. Se quita al responder.
  try { $started.PriorityClass = 'AboveNormal' } catch { }
  # 5) Sondeo del puerto: solo informa; el log del proceso nuevo es lo que manda.
  ${probe.trim().length === 0 ? '# (sin --port en el argv: no hay puerto que sondear)' : probe.trim()}
  try { $started.PriorityClass = 'Normal' } catch { }
}

Log 'reinicio solicitado'
Log ${quotePs(`pid viejo ${plan.pid} - puerto ${plan.port === undefined ? 'desconocido' : plan.port} - home ${plan.home} - cwd ${plan.cwd}`)}
$mutex = New-Object System.Threading.Mutex($false, ${quotePs(plan.coordinationMutex)})
$held = $false
try { $held = $mutex.WaitOne([TimeSpan]::FromSeconds(30)) } catch [System.Threading.AbandonedMutexException] { $held = $true }
$status = 1
if (-not $held) {
  # Otro lanzador esta arrancando DSH: no se compite con el, que arrancaria una segunda instancia.
  Log 'ABORTO: el lanzador de escritorio esta arrancando DSH; no arranco nada'
} else {
  try {
    Start-Sleep -Seconds 2
    Invoke-DshRestart
    $status = 0
  } catch {
    Log "ABORTO: $($_.Exception.Message)"
  } finally {
    try { $mutex.ReleaseMutex() } catch { Log "no pude liberar el mutex: $($_.Exception.Message)" }
  }
}
$mutex.Dispose()
if ($status -eq 0) { Log 'fin' } else { Log 'fin (sin arrancar nada)' }
exit $status
`;
}

/**
 * Write the helper to disk. The UTF-8 BOM is what makes Windows PowerShell 5.1 read the file as
 * UTF-8, so a path with accents survives the round trip. The exclusive `wx` flag is what makes one
 * plan mean exactly one attempt: a second write (another invocation racing on the same plan) fails
 * instead of overwriting a helper that may already be running.
 * @param {object} plan - plan returned by {@link restartPlan}.
 * @returns {string} the path of the written script.
 */
export function writeRestartScript(plan) {
  fs.mkdirSync(plan.base, { recursive: true });
  fs.writeFileSync(plan.scriptFile, `\uFEFF${restartHelperScript(plan)}`, { encoding: 'utf8', flag: 'wx' });
  return plan.scriptFile;
}

/**
 * Argumentos de cmd.exe para lanzar el helper fuera del árbol de DSH (ver launchRestart).
 * @param {string} scriptFile - ruta absoluta del .ps1, sin comillas ni `%`.
 */
export function restartLaunchLine(scriptFile) {
  return `/d /s /c start "" /min powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "${scriptFile}"`;
}

/** Wait for the helper process to be really created; resolves false on spawn failure or timeout. */
function waitForSpawn(child, timeoutMs) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (started) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(started);
    };
    const timer = setTimeout(() => finish(false), timeoutMs);
    child.once('spawn', () => finish(true));
    child.once('error', () => finish(false));
    if (Number.isInteger(child.pid) && child.pid > 0) finish(true);
  });
}

/**
 * Write the helper and launch it detached. A failure to create the process is reported, never
 * swallowed: the caller must not announce a restart it did not start.
 * @param {object} plan - plan returned by {@link restartPlan}.
 * @param {object} [options] - `spawn` override for tests, `spawnTimeoutMs`.
 * @returns {Promise<{ ok: boolean, scriptFile?: string, pid?: number, reason?: string }>} result.
 */
export async function launchRestart(plan, { spawn = spawnProcess, spawnTimeoutMs = RESTART_SPAWN_TIMEOUT_MS } = {}) {
  if (plan?.kind !== 'ok') return { ok: false, reason: 'el plan no es válido' };
  // cmd expande `%` incluso entre comillas: una ruta así se rechaza antes de escribir nada.
  if (/["%\r\n]/u.test(plan.scriptFile)) {
    return { ok: false, reason: `la ruta del script tiene caracteres que cmd no respeta (comillas o %): ${plan.scriptFile}`, scriptFile: plan.scriptFile };
  }
  try {
    writeRestartScript(plan);
  } catch (error) {
    const exists = error?.code === 'EEXIST';
    return {
      ok: false,
      reason: exists
        ? `ya hay un helper escrito para este intento (${plan.scriptFile}): un plan es un solo intento`
        : `no pude escribir el script del reinicio: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
  // PowerShell 5.1 lanzado con `detached: true` (DETACHED_PROCESS) sale con código 0 SIN ejecutar el
  // script: el helper nunca corría y /restart anunciaba un reinicio que no pasaba (reproducido el
  // 23/10/2026, también fuera de DSH). Sin `detached` sí corre, pero queda en el job de libuv y muere
  // con DSH, que es justo lo que el helper corta. `cmd /c start` desacoplado lanza PowerShell como
  // proceso aparte, con consola propia oculta, y sobrevive al DSH viejo.
  // La línea va literal (windowsVerbatimArguments): con las reglas de comillas de Node, cmd leería
  // mal el título vacío de `start`.
  // La salida de cmd va a un archivo junto al script: si `start` no encuentra PowerShell, ese archivo
  // es la única evidencia (con stdio 'ignore' no quedaba nada). PowerShell escribe su propio restart.log.
  const outputFile = plan.scriptFile.replace(/\.ps1$/u, '.out.log');
  let outputFd;
  try { outputFd = fs.openSync(outputFile, 'a'); } catch { outputFd = undefined; }
  let child;
  try {
    child = spawn('cmd.exe', [restartLaunchLine(plan.scriptFile)], {
      detached: true,
      stdio: outputFd === undefined ? 'ignore' : ['ignore', outputFd, outputFd],
      windowsHide: true,
      windowsVerbatimArguments: true,
    });
  } catch (error) {
    if (outputFd !== undefined) try { fs.closeSync(outputFd); } catch { /* ignore */ }
    return { ok: false, reason: `no pude lanzar el script del reinicio: ${error instanceof Error ? error.message : String(error)}`, scriptFile: plan.scriptFile };
  }
  // El hijo heredó su copia del descriptor; el nuestro se cierra para no dejarlo abierto en DSH.
  if (outputFd !== undefined) try { fs.closeSync(outputFd); } catch { /* ignore */ }
  const started = await waitForSpawn(child, spawnTimeoutMs);
  if (!started) {
    return { ok: false, reason: `el script del reinicio no arrancó (revisa ${plan.logPath})`, scriptFile: plan.scriptFile };
  }
  child.unref?.();
  return { ok: true, scriptFile: plan.scriptFile, ...(Number.isInteger(child.pid) ? { pid: child.pid } : {}) };
}

/**
 * Confirm-and-launch body of `/restart`, kept apart from the command registration so the
 * fail-closed wiring can be exercised with fakes.
 * @param {object} request - plan, questions service, agent, request signal and launch override.
 * @returns {Promise<{ kind: 'success'|'error', text: string }>} command result.
 */
export async function performRestart({ plan, questions, agent, signal, impact = [], launch = launchRestart } = {}) {
  if (plan?.kind !== 'ok') {
    return { kind: 'error', text: plan?.text ?? 'No puedo reiniciar CLDESH desde este proceso.' };
  }
  if (typeof questions?.ask !== 'function') {
    return { kind: 'error', text: 'No puedo pedir confirmación: el servicio de preguntas al usuario no está disponible en este perfil.' };
  }
  const confirmation = await askRestartConfirmation(questions, agent, plan, { signal, impact });
  if (!confirmation.confirmed) {
    if (confirmation.outcome === 'cancelled') {
      return { kind: 'success', text: 'Cancelaste el reinicio; no se tocó nada.' };
    }
    return { kind: 'success', text: `No reinicié nada: ${confirmation.detail}.` };
  }
  let launched;
  try {
    launched = await launch(plan);
  } catch (error) {
    launched = { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  if (!launched?.ok) {
    return { kind: 'error', text: `No pude lanzar el reinicio: ${launched?.reason ?? 'motivo desconocido'}. CLDESH sigue corriendo; no se cortó nada.` };
  }
  return {
    kind: 'success',
    // Queda como fila del chat: la primera línea es lo que se lee de un vistazo.
    text: [
      `Reiniciando CLDESH (pid ${plan.pid}): este turno se corta y la ventana se reconecta sola.`,
      `Si no vuelve, el registro está en ${plan.logPath}.`,
    ].join('\n'),
  };
}

/**
 * Estado del último reinicio para la interfaz, leído de `restart.log` (lo escribe el helper).
 * Solo lee la cola del archivo; nunca lanza. `outcome`: none | pending | ok | slow | aborted.
 * @param {object} [options] - `home`, `env`, `pid`, `startedAt` y `fsModule` (para pruebas).
 */
export function readRestartStatus({ home, env = process.env, pid = process.pid, startedAt = PROCESS_STARTED_AT_MS, fsModule = fs } = {}) {
  const logPath = path.join(resolveRestartHome(home, env), 'restart', 'restart.log');
  const base = { pid, startedAt, logPath, attempt: null };
  let text;
  try {
    const stat = fsModule.statSync(logPath);
    const size = stat.size;
    const fd = fsModule.openSync(logPath, 'r');
    try {
      const length = Math.min(size, 64 * 1024);
      const buffer = Buffer.alloc(length);
      fsModule.readSync(fd, buffer, 0, length, size - length);
      text = buffer.toString('utf8');
    } finally { fsModule.closeSync(fd); }
  } catch { return base; }
  const entries = text.split(/\r?\n/u)
    .map((line) => /^﻿?(\S+)\s(.*)$/u.exec(line.trim()))
    .filter(Boolean)
    .map(([, at, message]) => ({ at: Date.parse(at), message: message.trim() }))
    .filter((entry) => Number.isFinite(entry.at));
  let start = -1;
  for (let i = entries.length - 1; i >= 0; i--) if (entries[i].message === 'reinicio solicitado') { start = i; break; }
  if (start < 0) return base;
  const lines = entries.slice(start);
  const aborted = lines.find((entry) => entry.message.startsWith('ABORTO'));
  const outcome = aborted ? 'aborted'
    : lines.some((entry) => entry.message === 'nuevo DSH respondiendo') ? 'ok'
      : lines.some((entry) => entry.message.startsWith('el nuevo DSH no respondio')) ? 'slow'
        : 'pending';
  return {
    ...base,
    attempt: {
      requestedAt: lines[0].at,
      outcome,
      detail: aborted ? aborted.message.replace(/^ABORTO:\s*/u, '') : '',
      lines: lines.slice(-12).map((entry) => ({ at: entry.at, message: entry.message })),
    },
  };
}
