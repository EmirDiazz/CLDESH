// `pwsh` combinado:
// - primer plano: la shell PTY persistente del host (estado entre llamadas) con `timeout_ms` por llamada;
// - `run_in_background: true`: el `pwsh` de un solo uso del host (proceso nuevo bajo el sandbox de
//   shell) registrado como job, que se lee con job_output / monitor_output y se para con job_kill.
// Ninguno de los dos se registra por su cuenta: se montan con un contexto que captura su definición.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { deadline } from '@deepseek-ai/dsh-timeout';
import * as persistentHost from '@deepseek-ai/dsh-tool-pwsh-persistent';
import * as oneShotHost from '@deepseek-ai/dsh-tool-pwsh';
import { wrapContext } from './wrap.js';
import { jobLabelOf } from './job-label.js';
import { buildBashTool, findGitBash } from './bash.js';
import { LONG_SLEEP_SECONDS, longestSleepSeconds, longSleepMessage } from './long-sleep.js';
import { missingBomMessage, scriptsMissingBom, withEpermHint } from './script-guards.js';
import { publishTerminals } from './terminal-registry.js';
import { sessionCwd } from './session-cwd.js';

export const name = 'extra-tools-pwsh';
// 0.2.x: la pwsh persistente del host pide además `workingDirectory`; sin heredarlo, toda llamada en primer
// plano fallaba con «cannot get property "workingDirectory" without inject» (visto con el host real).
// Se hereda la lista de los dos plugins del host, como hace fs.js, para no quedarse atrás otra vez.
export const inject = [...new Set(['tools', 'terminals', 'shell', 'systemPrompt', 'shellEnv', ...(persistentHost.inject ?? []), ...(oneShotHost.inject ?? [])])];

// Mismo código que usa el host para reconocer su propio vencimiento (respuesta con salida parcial).
export const PERSISTENT_TIMEOUT_CODE = 'PERSISTENT_PWSH_TIMEOUT';
export const DEFAULT_TIMEOUT_MS = 300000;
export const MAX_TIMEOUT_MS = 600000;

export const PWSH_DESCRIPTION = 'Run a PowerShell command. Foreground calls share one persistent shell per agent (cwd, variables and $env: persist). '
  + 'Use read/write/edit/grep/glob instead of cat, Set-Content, Select-String or Get-ChildItem -Recurse. Quote paths with spaces; chain with `;` (`&&` needs PowerShell 7). '
  + 'Write files with write/edit (they keep encoding and line endings; Windows PowerShell 5.1 writes ANSI/UTF-16/BOM with CRLF); '
  + 'from a script use [IO.File]::WriteAllText($path, $text, [Text.UTF8Encoding]::new($false)) with "`n" line endings. '
  + 'Non-zero exits show `[exit code: N]`; outside the chat\'s folder the output ends with `[cwd: <path>]`. A timeout gives partial output and resets the shell. '
  + 'Long output keeps start and end; the full text goes to a file named in the result (read or grep it). '
  + 'run_in_background: true starts a fresh process and returns a job id (job_output, monitor_output, job_kill; never poll in a loop). '
  + 'You are notified when it finishes, so foreground waits of 30 s or more (Start-Sleep, timeout /t) are rejected: put the slow command, or the wait, in the background.';

export { readableError } from './readable-error.js';
import { readableError } from './readable-error.js';

/**
 * Lo que la pwsh del host le explica al modelo sobre el sandbox. Sin esto descubre con una llamada fallida
 * que `node --test` no corre y no sabe pedir permiso.
 */
export const PWSH_SANDBOX_NOTE = ' Windows sandbox: no named pipes, so a process that reads a child\'s output through piped stdio '
  + '(Node spawn/exec defaults, `node --test`, many bundlers and dev servers) fails with spawn EPERM; stdio inherit/ignore works '
  + '(`node --test --experimental-test-isolation=none` runs). That EPERM is the boundary: do not retry it another way. Retry the exact '
  + 'command once with sandbox_permissions (narrowest wider mode) plus a one-sentence justification for the user to approve; '
  + 'it runs in a fresh process (no shared cwd or variables). Never escalate speculatively.';

/** @satisfies {import('@deepseek-ai/dsh-tools').ParameterSchemaSpec} */
export const PWSH_PARAMETERS = {
  command: { type: 'string', required: true, description: 'The PowerShell command.' },
  description: { type: 'string', description: '5-10 words (UI and job label).' },
  timeout_ms: { type: 'integer', description: `Foreground only (ms, default ${DEFAULT_TIMEOUT_MS}, max ${MAX_TIMEOUT_MS}).` },
  run_in_background: { type: 'boolean', description: 'Return a job id at once. Default false.' },
};

/**
 * El mismo esquema más el reintento con permiso ampliado. Solo se ofrece cuando el host confina (ver
 * buildPwshTool); acá sirve además para que los tipos de `args` incluyan esos dos campos opcionales.
 * @satisfies {import('@deepseek-ai/dsh-tools').ParameterSchemaSpec}
 */
export const PWSH_ESCALATION_PARAMETERS = {
  ...PWSH_PARAMETERS,
  sandbox_permissions: { type: 'string', description: 'Wider sandbox mode to retry, once, a command the sandbox just denied (needs justification and user approval).' },
  justification: { type: 'string', description: 'With sandbox_permissions: one sentence for the user on why this command needs it.' },
};

export function resolveTimeout(value, fallback = DEFAULT_TIMEOUT_MS, max = MAX_TIMEOUT_MS) {
  if (value === undefined) return Math.min(fallback, max);
  if (!Number.isInteger(value) || value <= 0) throw new Error('timeout_ms must be a positive integer (milliseconds)');
  // Antes se recortaba al tope en silencio: el modelo creía haber esperado más de lo que esperó.
  if (value > max) throw new Error(`timeout_ms must be at most ${max} ms (got ${value}); use a shorter wait or run_in_background: true`);
  return value;
}

export function backgroundMessage(jobId, label) {
  return `Started background job ${jobId}${label ? ` (${label})` : ''}.\n`
    + `Read it with job_output {"job_id": "${jobId}"} (add "wait": true to block until it ends) or monitor_output {"target_id": "${jobId}"} (job_id works there too); stop it with job_kill {"job_id": "${jobId}"}.`;
}

/**
 * Windows PowerShell 5.1 lee como ANSI los archivos UTF-8 sin BOM: «línea» salía «lÃ­nea» (visto en vivo
 * el 24/10/2026 con DeepSeek en la 3080; el modelo tuvo que repetir con -Encoding UTF8). Se leen como
 * UTF-8, igual que en PowerShell 7. La escritura no se toca: Set-Content/Out-File con 'UTF8' ponen BOM
 * y un .bat o un .json con BOM se rompen. Va antes de cada comando porque la shell persistente se
 * reinicia tras un vencimiento. Un comando que empieza con `using`/`#requires`/`param(` va tal cual
 * (esas sentencias tienen que ser las primeras).
 */
// Además se quita FORCE_COLOR: el host fija NO_COLOR para que la salida llegue limpia, y si DSH heredó
// FORCE_COLOR (p. ej. de la consola que lo lanzó) cada `node` imprimía un aviso que en PowerShell 5.1 sale
// como error rojo (NativeCommandError) y el modelo puede leerlo como una falla.
// Y se apaga la barra de progreso: en la consola persistente (PTY) Invoke-WebRequest, Expand-Archive o
// Copy-Item la dibujaban como texto en la salida, y al redibujar la pantalla arrastraban líneas viejas.
export const UTF8_READ_DEFAULTS = "$PSDefaultParameterValues['Get-Content:Encoding']='UTF8';$PSDefaultParameterValues['Select-String:Encoding']='UTF8';$PSDefaultParameterValues['Import-Csv:Encoding']='UTF8'; $env:LC_ALL='C.UTF-8'; $env:LANG='C.UTF-8'; $ProgressPreference='SilentlyContinue'; Remove-Item Env:FORCE_COLOR -ErrorAction SilentlyContinue; ";

/** Variables de PowerShell que no se pueden asignar: el error nativo no dice cuál ni por qué. */
export const RESERVED_VARIABLES = Object.freeze(['home', 'host', 'args', 'error', 'input', 'matches', 'profile', 'pwd', 'true', 'false', 'null', 'psitem', '_']);

export function withUtf8Reads(command) {
  return /^\s*(using\s|#requires|param\s*\()/iu.test(command) ? command : UTF8_READ_DEFAULTS + command;
}

/**
 * Aviso cuando el comando asigna a una variable reservada (`$home = …` lanza
 * SessionStateUnauthorizedAccessException y la salida queda vacía).
 * @returns {string} nota para anteponer, o cadena vacía.
 */
export function reservedVariableNote(command) {
  if (typeof command !== 'string') return '';
  const found = new Set();
  for (const name of RESERVED_VARIABLES) {
    const assignment = new RegExp(`(^|[;{}(\\s])\\$${name}\\s*=`, 'iu');
    if (assignment.test(command)) found.add(`$${name}`);
  }
  if (!found.size) return '';
  return `[aviso: ${[...found].join(', ')} son variables de PowerShell de solo lectura; usa otro nombre]\n`;
}

/**
 * Al final del comando, si la shell quedó fuera de la raíz del espacio de trabajo, imprime `[cwd: <ruta>]`.
 * La shell es persistente y el modelo se olvidaba de un `cd` anterior (en vivo: dos veces en un /goal y
 * otra en una refactorización, con `cd carpeta` estando ya adentro). Un `if` no toca $LASTEXITCODE, así
 * que el código de salida que informa el host no cambia; va en otra línea por si el comando termina en
 * un comentario o un here-string.
 */
export function withCwdHint(command, root) {
  if (typeof root !== 'string' || root.trim() === '') return command;
  const base = root.replace(/\//g, '\\').replace(/\\+$/u, '').replace(/'/g, "''");
  return `${command}\nif ($PWD.ProviderPath.TrimEnd('\\') -ne '${base}') { "[cwd: $($PWD.ProviderPath)]" }`;
}


/** Lo que devuelve un comando en primer plano que se canceló (antes: el aviso engañoso de «sin salida»). */
export const CANCELLED_MESSAGE = '[cancelled: the command was stopped and the persistent shell was reset (cwd and variables are back to the workspace defaults)]';

/** Salida que se le muestra al modelo; el resto queda en un archivo. */
export const DEFAULT_OUTPUT_CHARS = 16000;
/** Lo que se le pide guardar al host antes de recortar (la PTY igual tiene su propio tope de líneas). */
export const CAPTURE_CHARS = 400000;
const HOST_CLIPPED = /<response clipped><NOTE>To save on context only part of this file has been shown to you\.[^<]*<\/NOTE>/gu;
const HOST_LOST_PREFIX = /<response clipped><NOTE>The beginning of this command output was dropped by the terminal scrollback limit\.[^<]*<\/NOTE>\n?/gu;
const HOST_TIMEOUT = /^Your command timed out after (\d+) seconds or experienced an OOM error\. Below is partial output:\n/u;
const HOST_RESET = /\n?The persistent pwsh shell was reset; the next pwsh call starts from the workspace with a fresh current directory and environment\.\s*$/u;

/** Carpeta de las salidas completas que no entran en el resultado (en el temporal, que el sandbox deja escribir). */
export function outputDirectory(tmp = os.tmpdir()) {
  return path.join(tmp, 'cldesh-salidas');
}

/**
 * Recorta una salida larga dejando principio y final (los errores suelen estar al final; el host solo
 * dejaba el principio y sugería «buscar en el archivo» con Select-String, que no aplica a un comando).
 * La salida completa se guarda en un archivo para leerla con read/grep.
 * @returns {string}
 */
export function clipOutput(text, limit = DEFAULT_OUTPUT_CHARS, save = saveFullOutput) {
  const hostClipped = HOST_CLIPPED.test(text);
  HOST_CLIPPED.lastIndex = 0;
  const lostPrefix = HOST_LOST_PREFIX.test(text);
  HOST_LOST_PREFIX.lastIndex = 0;
  const clean = text.replace(HOST_CLIPPED, '').replace(HOST_LOST_PREFIX, '');
  const notes = [];
  if (lostPrefix) notes.push('[el principio de la salida se perdió: la terminal guarda un número limitado de líneas; redirige a un archivo (comando *> salida.txt) si lo necesitas entero]');
  if (clean.length <= limit) {
    if (hostClipped) notes.push('[salida recortada por la terminal: para verla entera, redirige el comando a un archivo (comando *> salida.txt) y léelo con read]');
    return notes.length ? `${notes.join('\n')}\n${clean}` : clean;
  }
  let saved;
  try { saved = save(clean); } catch { saved = undefined; }
  const head = Math.floor(limit * 0.3);
  const tail = limit - head;
  // Sin partir pares sustitutos al cortar.
  const cut = (value, at) => (/[\uD800-\uDBFF]/u.test(value[at - 1] ?? '') ? at - 1 : at);
  const start = clean.slice(0, cut(clean, head));
  const endAt = clean.length - tail;
  const end = clean.slice(/[\uDC00-\uDFFF]/u.test(clean[endAt] ?? '') ? endAt + 1 : endAt);
  const omitted = clean.length - start.length - end.length;
  const where = saved
    ? `salida completa (${clean.length} caracteres) en ${saved}: léela con read (offset/limit) o busca con grep`
    : 'no se pudo guardar la salida completa: redirige el comando a un archivo (comando *> salida.txt) para verla entera';
  return `${notes.length ? `${notes.join('\n')}\n` : ''}${start}\n[… ${omitted} caracteres omitidos; ${where} …]\n${end}`;
}

export function saveFullOutput(text, directory = outputDirectory()) {
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, `pwsh-${new Date().toISOString().replace(/[:.]/gu, '-')}-${Math.random().toString(36).slice(2, 8)}.txt`);
  fs.writeFileSync(file, text, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
  try {
    const entries = fs.readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
      if (!entry.isFile() || !/^pwsh-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-[a-z0-9]{1,6}\.txt$/u.test(entry.name)) return [];
      const candidate = path.join(directory, entry.name);
      if (candidate === file) return [];
      try { return [{ candidate, mtime: fs.lstatSync(candidate).mtimeMs }]; } catch { return []; }
    }).sort((a, b) => b.mtime - a.mtime);
    const now = Date.now();
    for (const [index, { candidate, mtime }] of entries.entries()) {
      if (index < 99 && now - mtime <= 7 * 86400_000) continue;
      try { fs.unlinkSync(candidate); } catch { /* Está en uso o ya no existe. */ }
    }
  } catch { /* La limpieza no invalida el archivo recién guardado. */ }
  return file;
}

/**
 * El aviso de vencimiento del host («timed out … or experienced an OOM error») no decía qué hacer ni que
 * se perdieron el cwd y las variables. Se reescribe con el límite usado y las salidas posibles.
 */
export function explainTimeout(output, timeoutMs) {
  const match = HOST_TIMEOUT.exec(output);
  if (!match) return output;
  const seconds = Number(match[1]) || Math.round(timeoutMs / 1000);
  const body = output.slice(match[0].length).replace(HOST_RESET, '');
  const room = timeoutMs < MAX_TIMEOUT_MS ? ` or raise timeout_ms (now ${timeoutMs}, max ${MAX_TIMEOUT_MS})` : '';
  return `[timed out after ${seconds} s: the command was stopped and the shell was reset, so cwd and variables are back to the workspace defaults. `
    + `For long commands use run_in_background: true${room}. If it was waiting for input, pass it non-interactively (-Force, -Confirm:$false, a pipe).]\n`
    + `Partial output:\n${body.trim() === '' ? '(none)' : body}`;
}

// exec con otra señal, sin copiar el objeto del host.
function withSignal(exec, signal) {
  return new Proxy(exec, { get: (target, key) => (key === 'signal' ? signal : Reflect.get(target, key, target)) });
}

/** Monta los dos plugins del host y devuelve sus definiciones `pwsh` sin registrarlas. */
export function captureHostTools(ctx, config, hosts = { persistentHost, oneShotHost }) {
  // Etiquetas de jobs pendientes por id de llamada (o, sin él, por el texto del comando que ve el host).
  const captured = { pendingLabels: new Map() };
  const capture = slot => wrapContext(ctx, {
    register(def) {
      if (def.name !== 'pwsh') throw new Error(`extra-tools-pwsh: unexpected tool "${def.name}" from host plugin`);
      captured[slot] = def;
      return () => { if (captured[slot] === def) delete captured[slot]; };
    },
    // El label del job es lo que muestran job_list y la UI: usa la descripción si la hay.
    get(serviceName, realGet) {
      const service = realGet(serviceName);
      if (serviceName !== 'jobs' || !service) return service;
      return new Proxy(service, {
        get: (target, key) => (key === 'start'
          ? spec => target.start({ ...spec, label: captured.pendingLabels?.get(spec.toolCall?.callId ?? spec.label) ?? spec.label })
          : (v => (typeof v === 'function' ? v.bind(target) : v))(Reflect.get(target, key, target))),
      });
    },
  });
  hosts.persistentHost.apply(capture('persistent'), {
    backendType: config.backendType ?? 'shell',
    timeoutMs: config.maxTimeoutMs ?? MAX_TIMEOUT_MS,
    // El recorte lo hace clipOutput (principio + final + archivo); el host solo guarda más.
    maxOutputChars: Math.max(config.maxOutputChars ?? DEFAULT_OUTPUT_CHARS, config.captureChars ?? CAPTURE_CHARS),
  });
  hosts.oneShotHost.apply(capture('oneShot'), { enableRunInBackground: true });
  return captured;
}

/** Modos a los que la pwsh de un solo uso del host deja escalar (vacío si el host no confina). */
export function escalationModesOf(captured) {
  const modes = captured?.oneShot?.parameters?.properties?.sandbox_permissions?.enum;
  return Array.isArray(modes) ? modes.filter((mode) => typeof mode === 'string') : [];
}

/** Directorio del chat sin el proyector del host: el de apertura. */
const headerCwd = (exec) => exec?.agent?.session?.header?.cwd;

/**
 * @param {any} captured definiciones del host (captureHostTools).
 * @param {{ timeoutMs?: number, maxTimeoutMs?: number, maxOutputChars?: number, saveOutput?: (text: string) => string, cwdOf?: (exec: any) => string | undefined }} [config]
 *   `cwdOf`: directorio vigente del chat (`working_directory`), donde arranca la shell persistente. Con él se
 *   resuelven los .ps1 relativos del guard de BOM y se decide el aviso `[cwd: …]`; sin él, el de apertura.
 */
export function buildPwshTool(captured, config = {}) {
  const cwdOf = typeof config.cwdOf === 'function' ? config.cwdOf : headerCwd;
  const fallback = config.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const max = config.maxTimeoutMs ?? MAX_TIMEOUT_MS;
  const modes = escalationModesOf(captured);
  // Sin sandbox en el host el esquema no ofrece el escalado; los tipos de `args` siempre lo incluyen
  // (opcional) y execute lo rechaza si no hay modos.
  const parameters = /** @type {typeof PWSH_ESCALATION_PARAMETERS} */ (/** @type {unknown} */ (modes.length
    ? { ...PWSH_ESCALATION_PARAMETERS, sandbox_permissions: { ...PWSH_ESCALATION_PARAMETERS.sandbox_permissions, enum: modes, description: `${PWSH_ESCALATION_PARAMETERS.sandbox_permissions.description} Modes: ${modes.join(', ')}; pick the narrowest that works.` } }
    : PWSH_PARAMETERS));
  return defineTool({
    name: 'pwsh',
    description: PWSH_DESCRIPTION + (modes.length ? PWSH_SANDBOX_NOTE : ' No sandbox: sandbox_permissions is not available; do not use it.'),
    parameters,
    output: { schema: { type: 'string' }, render: (_a, value) => [{ type: 'text', text: value }] },
    async execute(args, exec) {
      if (typeof args.command !== 'string' || args.command.trim().length === 0) throw new Error('command must be a non-empty string');
      if (args.run_in_background === true && args.timeout_ms !== undefined) {
        throw new Error('timeout_ms only applies to foreground calls. Omit it for background jobs and use job_kill to stop them.');
      }
      const cwd = cwdOf(exec) ?? headerCwd(exec);
      const unsafeScripts = scriptsMissingBom(args.command, cwd);
      if (unsafeScripts.length) throw new Error(missingBomMessage(unsafeScripts));
      const runOneShot = async (oneShot, request) => {
        const background = request.run_in_background === true;
        const callKey = exec.callId;
        const cmdKey = request.command;
        let label;
        if (background) {
          const shown = jobLabelOf(exec) ?? args.command;
          const description = args.description?.trim();
          label = description ? `${description}: ${shown}` : shown;
          captured.pendingLabels ??= new Map();
          if (callKey !== undefined) captured.pendingLabels.set(callKey, label);
          captured.pendingLabels.set(cmdKey, label);
        }
        try { return await oneShot.execute(request, exec); }
        catch (error) { throw readableError(error); }
        finally {
          if (background) {
            if (callKey !== undefined && captured.pendingLabels.get(callKey) === label) captured.pendingLabels.delete(callKey);
            if (captured.pendingLabels.get(cmdKey) === label) captured.pendingLabels.delete(cmdKey);
          }
        }
      };
      if (args.sandbox_permissions !== undefined) {
        // La shell persistente no cambia de sandbox por comando: el reintento con permiso ampliado va a la
        // pwsh de un solo uso del host, que pide la aprobación y corre en un proceso nuevo.
        const oneShot = captured.oneShot;
        if (!oneShot || !modes.length) throw new Error('sandbox_permissions is not available in this composition (no sandbox); run the command as is or ask the user to change the mode');
        if (typeof args.justification !== 'string' || args.justification.trim() === '') throw new Error('sandbox_permissions needs a one-sentence justification');
        const escalatedSleep = args.run_in_background === true ? 0 : longestSleepSeconds(args.command);
        if (escalatedSleep >= LONG_SLEEP_SECONDS) throw new Error(longSleepMessage(escalatedSleep));
        const request = {
          command: withUtf8Reads(args.command),
          description: args.description?.trim() || args.command.slice(0, 60),
          sandbox_permissions: args.sandbox_permissions,
          justification: args.justification.trim(),
          ...(args.timeout_ms !== undefined ? { timeoutMs: resolveTimeout(args.timeout_ms, fallback, max) } : {}),
          ...(args.run_in_background === true ? { run_in_background: true } : {}),
        };
        const value = await runOneShot(oneShot, request);
        if (value?.kind === 'background') return backgroundMessage(value.jobId, args.description?.trim());
        const rendered = typeof oneShot.output?.render === 'function' ? oneShot.output.render(request, value) : null;
        const output = Array.isArray(rendered) ? rendered.map((part) => part?.text ?? '').join('\n') : String(value ?? '');
        return clipOutput(output, config.maxOutputChars ?? DEFAULT_OUTPUT_CHARS, config.saveOutput ?? saveFullOutput);
      }
      if (args.run_in_background === true) {
        const oneShot = captured.oneShot;
        if (!oneShot) throw new Error('background pwsh is unavailable in this composition');
        const value = await runOneShot(oneShot, { command: withUtf8Reads(args.command),
          description: args.description?.trim() || args.command.slice(0, 60), run_in_background: true });
        if (value?.kind !== 'background') throw new Error('background pwsh did not return a job id');
        return backgroundMessage(value.jobId, args.description?.trim());
      }
      const persistent = captured.persistent;
      if (!persistent) throw new Error('persistent pwsh is unavailable in this composition');
      const sleep = longestSleepSeconds(args.command);
      if (sleep >= LONG_SLEEP_SECONDS) throw new Error(longSleepMessage(sleep));
      const ms = resolveTimeout(args.timeout_ms, fallback, max);
      const limit = deadline(exec.signal, ms, PERSISTENT_TIMEOUT_CODE);
      try {
        const output = await persistent.execute({ command: withCwdHint(withUtf8Reads(args.command), cwd) }, withSignal(exec, limit.signal));
        const note = reservedVariableNote(args.command);
        // Un fallo sin salida deja al modelo sin motivo: se le dice dónde mirar. Si el host devolvió un
        // motivo tipado (TimeoutReason), se respeta tal cual.
        if (typeof output !== 'string') return output;
        // Cancelado (la persona paró el turno o se pausó un /goal): el host mata la shell y devuelve "".
        if (output === '' && exec.signal?.aborted) return CANCELLED_MESSAGE;
        const empty = output.trim() === ''
          ? '[sin salida: el comando no imprimió nada; si esperabas un error, revisa `$Error[0]` o repite con -ErrorAction Stop]\n'
          : '';
        const shown = clipOutput(explainTimeout(output, ms), config.maxOutputChars ?? DEFAULT_OUTPUT_CHARS, config.saveOutput ?? saveFullOutput);
        return withEpermHint(`${note}${empty}${shown}`, modes);
      } catch (error) {
        throw readableError(error);
      } finally { limit[Symbol.dispose](); }
    },
    presentCall: args => (args.run_in_background === true
      ? { card: 'generic', kind: 'execute', title: args.command, rawInput: args.command, ...(args.description ? { content: [{ type: 'text', text: args.description }] } : {}) }
      : { card: 'terminal', title: args.command, ...(args.description ? { description: args.description } : {}) }),
  });
}

/** @param {import('@deepseek-ai/cordis').Context} ctx */
export function apply(ctx, config = {}) {
  // El `terminals` de este grupo es aislado: se publica para `/jobs shells` y el panel de shells.
  let terminals;
  try { terminals = ctx.get?.('terminals') ?? /** @type {any} */ (ctx).terminals; } catch { terminals = undefined; }
  if (terminals && typeof ctx.effect === 'function') ctx.effect(() => publishTerminals(terminals), 'extra-tools-pwsh: publicar terminals');
  const captured = captureHostTools(ctx, config);
  const pwshTool = buildPwshTool(captured, { ...config, cwdOf: (exec) => sessionCwd(ctx, exec) });
  ctx.tools.register(pwshTool);
  // En Windows el host no ofrece `bash`; si hay Git Bash, se ofrece por encima de esta misma pwsh.
  if (process.platform === 'win32' && config.bash !== false) {
    const bashPath = findGitBash();
    if (bashPath) ctx.tools.register(buildBashTool(pwshTool, bashPath));
  }
}
