// Piezas compartidas para iniciar sesión en los CLIs externos desde el panel: PTY real para las
// interfaces de terminal (Devin), salida de código de dispositivo (Kiro) y comprobación de sesión.
// La credencial la guarda siempre el CLI oficial; acá solo se leen URL/código y estados.
import { createRequire } from 'node:module';
import { spawn as nodeSpawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { killTree } from './child-io.js';

/** Máximo que un inicio de sesión puede quedar esperando a la persona. */
export const AGENT_AUTH_TIMEOUT_MS = 15 * 60_000;
const MAX_STATUS_OUTPUT = 128 * 1024;
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[@-_]/g;

export const plainText = (value) => String(value ?? '').replace(ANSI, '');

/**
 * `devin auth login --force-manual-token-flow` es una TUI (crossterm): por una tubería imprime la
 * URL pero ignora el código escrito. node-pty le da una consola real. Se carga al usarlo y, si el
 * perfil no lo tiene, el flujo devuelve un error claro en vez de "no conecta".
 */
export function loadPty() {
  try {
    const require = createRequire(import.meta.url);
    const pty = require('node-pty');
    return typeof pty?.spawn === 'function' ? pty : undefined;
  } catch { return undefined; }
}

/** Adaptador con la misma forma que el hijo de child_process (eventos y escritura). */
export function spawnAgentPty({ command, args, env = {}, cwd = tmpdir(), cols = 200, rows = 40, pty = loadPty() } = {}) {
  if (!pty) throw Object.assign(new Error('node-pty no está disponible'), { code: 'NO_PTY' });
  const cleanEnv = {};
  for (const [key, value] of Object.entries(env || {})) if (typeof value === 'string') cleanEnv[key] = value;
  const term = pty.spawn(command, args, { cwd, env: cleanEnv, cols, rows, name: 'xterm-256color' });
  const data = new Set();
  const exits = new Set();
  let closed = false;
  let exitCode;
  term.onData((chunk) => { for (const fn of data) { try { fn(chunk); } catch { /* ignore */ } } });
  term.onExit((event = {}) => {
    closed = true;
    exitCode = event.exitCode;
    for (const fn of exits) { try { fn(exitCode); } catch { /* ignore */ } }
    // En Windows node-pty deja su worker de ConPTY vivo aunque el hijo ya haya salido; sin este
    // kill diferido cada inicio de sesión dejaría un hilo y un handle abiertos para siempre.
    try { term.kill(); } catch { /* already gone */ }
  });
  return {
    onData(fn) { data.add(fn); return () => data.delete(fn); },
    onExit(fn) { exits.add(fn); if (closed) fn(exitCode); return () => exits.delete(fn); },
    write(text) { term.write(text); },
    kill() { try { term.kill(); } catch { /* ya terminó */ } },
    get closed() { return closed; },
  };
}

/** URL de inicio de sesión de Kiro (Builder ID / Identity Center): solo https de AWS o Kiro. */
export function isKiroDeviceUrl(value) {
  if (typeof value !== 'string') return false;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return false;
    const host = url.hostname.toLowerCase();
    return host === 'awsapps.com' || host.endsWith('.awsapps.com') || host.endsWith('.amazonaws.com') || host === 'kiro.dev' || host.endsWith('.kiro.dev');
  } catch { return false; }
}

/**
 * `kiro-cli login --use-device-flow --license free` imprime el código y la URL a confirmar y
 * queda sondeando hasta que se confirma. Devuelve solo esas dos piezas, nunca la salida entera.
 * @returns {{ code?: string, url?: string }}
 */
export function parseKiroDeviceOutput(text) {
  const clean = plainText(text);
  const code = clean.match(/\bCode:\s*([A-Za-z0-9][A-Za-z0-9-]{3,31})/u)?.[1];
  const candidate = clean.match(/\bOpen this URL:\s*(https:\/\/[^\s"'<>]+)/u)?.[1];
  const url = isKiroDeviceUrl(candidate) ? new URL(candidate).href : undefined;
  return { ...(code ? { code } : {}), ...(url ? { url } : {}) };
}

/**
 * Comprueba la sesión con `kiro-cli whoami`: sale 1 con "Not logged in"; con sesión, 0.
 * @returns {Promise<{ state: 'connected' | 'disconnected' | 'unknown', connected: boolean }>}
 */
export function checkKiroAuth({ command, env = {}, spawn = nodeSpawn, timeoutMs = 12_000 } = {}) {
  return new Promise((resolveResult) => {
    if (typeof command !== 'string' || command.length === 0) {
      resolveResult({ state: 'unknown', connected: false });
      return;
    }
    let settled = false;
    let text = '';
    let bytes = 0;
    let timer;
    let child;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      resolveResult(value);
    };
    try {
      child = spawn(command, ['whoami'], {
        cwd: tmpdir(), windowsHide: true, shell: false,
        stdio: ['ignore', 'pipe', 'pipe'], env,
      });
    } catch {
      finish({ state: 'unknown', connected: false });
      return;
    }
    const absorb = (chunk) => {
      if (settled) return;
      bytes += Buffer.byteLength(chunk);
      if (bytes > MAX_STATUS_OUTPUT) {
        finish({ state: 'unknown', connected: false });
        try { killTree(child); } catch { /* ignore */ }
        return;
      }
      text += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    };
    child.stdout?.on('data', absorb);
    child.stderr?.on('data', absorb);
    child.on('error', () => finish({ state: 'unknown', connected: false }));
    child.on('close', (code) => {
      const clean = plainText(text);
      if (/^\s*Not logged in\b/mu.test(clean)) finish({ state: 'disconnected', connected: false });
      else if (code === 0) finish({ state: 'connected', connected: true });
      else finish({ state: 'unknown', connected: false });
    });
    timer = setTimeout(() => {
      finish({ state: 'unknown', connected: false });
      try { killTree(child); } catch { /* ignore */ }
    }, Math.min(Math.max(1, timeoutMs), 60_000));
    timer.unref?.();
  });
}
