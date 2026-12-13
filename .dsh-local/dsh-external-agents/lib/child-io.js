// Piezas compartidas por los transportes con CLIs externos (Cline por ACP, OpenCode). Ninguna
// devuelve salida cruda del proceso hijo: solo códigos y textos fijos.
import { ChildProcess, spawn as nodeSpawn } from 'node:child_process';
import { join } from 'node:path';

const BLOCKED_CODES = new Set(['EPERM', 'EACCES']);

/**
 * Un `spawn` puede fallar porque el binario falta o porque el sistema no deja crear el proceso. En
 * Windows, un proceso dentro del sandbox de una consola de agente recibe `EPERM` al lanzar hijos con
 * tuberías; ese caso merece otro consejo que «revisa la instalación».
 */
export function spawnProblem(error) {
  const systemCode = typeof error?.code === 'string' ? error.code : undefined;
  return { blocked: BLOCKED_CODES.has(systemCode), systemCode };
}

/** Texto fijo para un arranque fallido; `cli` es un nombre propio, nunca salida del proceso. */
export function startFailureMessage(cli, error) {
  const { blocked, systemCode } = spawnProblem(error);
  if (blocked) {
    return `El sistema no dejó iniciar ${cli} (${systemCode}): un sandbox o los permisos de Windows bloquean procesos hijo. Prueba desde una consola sin sandbox o pide permiso para ese comando.`;
  }
  return `No se pudo iniciar ${cli}${systemCode === 'ENOENT' ? ': no se encontró el ejecutable' : ''}.`;
}

/**
 * Una línea de un flujo NDJSON. Las líneas en blanco (y el `\r` de Windows) no son mensajes y se
 * saltan; cualquier otra cosa que no sea JSON queda marcada como inválida para que el llamador falle
 * cerrado.
 */
export function parseJsonLine(line) {
  const text = String(line ?? '').trim();
  if (!text) return { skip: true };
  try { return { message: JSON.parse(text) }; } catch { return { invalid: true }; }
}

/**
 * Espera el `close` de un hijo con un tope. `isClosed` evita esperar un evento que ya pasó.
 * Devuelve true si el proceso cerró dentro del plazo.
 */
export function waitForClose(child, graceMs, isClosed = () => false) {
  if (isClosed()) return Promise.resolve(true);
  return new Promise((resolveExit) => {
    const timer = setTimeout(() => resolveExit(false), Math.max(1, graceMs));
    child.once('close', () => { clearTimeout(timer); resolveExit(true); });
    if (isClosed()) { clearTimeout(timer); resolveExit(true); }
  });
}

/**
 * Termina un hijo y, en Windows, su árbol de procesos. `child.kill()` solo llega al proceso directo
 * (TerminateProcess), así que lo que ese hijo haya lanzado quedaría huérfano. Para el árbol se usa
 * `taskkill /PID <pid> /T /F`, lanzado SIN tuberías (`stdio: 'ignore'`).
 *
 * Límite conocido: `taskkill` es otro proceso. Si el sandbox de una consola de agente lo bloquea
 * (EPERM) o no existe, se cae a `child.kill()` sobre el pid conocido y el resultado lo dice con
 * `tree: false`: los nietos, si los hubiera, no se pueden enumerar sin lanzar otro proceso. Solo se
 * actúa sobre un ChildProcess real; un doble de prueba recibe `kill()` sin más.
 * @returns {Promise<{ method: 'taskkill' | 'kill', tree: boolean, systemCode?: string }>}
 */
export async function killTree(child, {
  platform = process.platform,
  spawnImpl,
  tree = child instanceof ChildProcess,
  timeoutMs = 2_000,
} = {}) {
  const direct = () => { try { child.kill(); } catch { /* el llamador verifica el cierre */ } };
  const pid = child?.pid;
  if (platform !== 'win32' || !tree || !Number.isSafeInteger(pid) || pid <= 0) {
    direct();
    return { method: 'kill', tree: false };
  }
  const run = spawnImpl ?? nodeSpawn;
  const outcome = await new Promise((settle) => {
    let done = false;
    const once = (value) => { if (!done) { done = true; clearTimeout(timer); settle(value); } };
    const timer = setTimeout(() => once({ ok: false, systemCode: 'ETIMEDOUT' }), Math.max(1, timeoutMs));
    let killer;
    try {
      // `'C:\Windows'` en JS vale `C:Windows` (la barra escapa la W): sin SystemRoot en el entorno,
      // taskkill daba ENOENT y el árbol quedaba a medias. `windir` cubre ese caso.
      killer = run(join(process.env.SystemRoot || process.env.windir || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, shell: false });
    } catch (error) { once({ ok: false, systemCode: spawnProblem(error).systemCode }); return; }
    killer.once('error', (error) => once({ ok: false, systemCode: spawnProblem(error).systemCode }));
    // 128: el proceso ya no existe (cerró solo). Cuenta como árbol terminado.
    killer.once('close', (code) => once({ ok: code === 0 || code === 128 }));
  });
  if (outcome.ok) return { method: 'taskkill', tree: true };
  direct();
  return { method: 'kill', tree: false, ...(outcome.systemCode ? { systemCode: outcome.systemCode } : {}) };
}

/**
 * Cierre ordenado de un CLI de descubrimiento: primero se le cierra la entrada y se le da
 * `graceMs` para salir solo (lo normal en ACP al llegar a EOF, sin costo extra); si sigue vivo, se
 * termina su árbol con `killTree`. `taskkill` tarda ~0,5 s en arrancar, así que solo se paga cuando
 * el hijo no cerró. Un doble de prueba (no es ChildProcess) recibe `kill()` sin espera, como antes.
 */
export async function stopChild(child, { graceMs = 250, isClosed = () => false, ...options } = {}) {
  const real = options.tree ?? child instanceof ChildProcess;
  try { child.stdin?.end?.(); } catch { /* sigue con la terminación */ }
  if (real && graceMs > 0 && await waitForClose(child, graceMs, isClosed)) return { method: 'eof', tree: true };
  return killTree(child, { ...options, tree: real });
}

/**
 * Formas genéricas de un secreto (parámetro token, «token: …», «api_key=…», Bearer, claves sk-) en
 * un texto que va a stderr o a la UI. Los mensajes de este paquete son fijos; esto cubre el motivo
 * que el relay reenvía desde el CLI.
 */
export function redactText(value) {
  return String(value ?? '')
    .replace(/([?&#]token=)[^&\s"'<>#]+/giu, '$1[oculto]')
    .replace(/\b((?:token|api[_-]?key|secret|password)\s*[:=]\s*)(?!\[oculto\])[^\s,;"'<>]+/giu, '$1[oculto]')
    .replace(/\b(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gu, '$1[oculto]')
    .replace(/\bsk-[A-Za-z0-9_-]{16,}/gu, '[oculto]');
}
