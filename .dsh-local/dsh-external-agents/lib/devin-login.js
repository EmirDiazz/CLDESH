// Inicio de sesión de Devin CLI desde el panel. CLDESH no guarda la credencial: el CLI oficial la
// escribe en su propio almacén (`devin auth login`) y aquí solo se captura la URL oficial de inicio
// y se reenvía el código al stdin del hijo. La salida cruda del proceso nunca sale de este módulo.
import { spawn as nodeSpawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { killTree } from './child-io.js';

/** Lo mismo que tarda una sesión de login interactiva antes de darse por caducada. */
export const DEVIN_AUTH_TIMEOUT_MS = 15 * 60_000;
const MAX_OUTPUT = 128 * 1024;
// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b[@-_]/g;

const plain = (value) => String(value ?? '').replace(ANSI, '');

/**
 * `devin auth status` returns exit code 0 both when logged in and when not, so only its text tells
 * them apart. Never treat unknown output as connected.
 * @returns {'connected' | 'disconnected' | 'unknown'}
 */
export function parseDevinAuthStatus(text) {
  const clean = plain(text);
  if (/^\s*Not logged in\./mu.test(clean)) return 'disconnected';
  if (/^\s*Logged in\b/mu.test(clean)) return 'connected';
  return 'unknown';
}

/** Only the official Devin sign-in URL, never an arbitrary URL printed by a child process. */
export function extractDevinLoginUrl(text) {
  const clean = plain(text);
  const match = clean.match(/https:\/\/app\.devin\.ai\/auth\/[^\s"'<>]+/u);
  if (!match) return undefined;
  try {
    const url = new URL(match[0]);
    return url.protocol === 'https:' && url.hostname === 'app.devin.ai' && url.pathname.startsWith('/auth/') ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Bounded `devin auth status` check. `env` must already be the filtered environment to give the
 * child; the returned object never includes the command output.
 * @returns {Promise<{ state: 'connected' | 'disconnected' | 'unknown', connected: boolean }>}
 */
export function checkDevinAuth({ command, env = {}, spawn = nodeSpawn, timeoutMs = 12_000, signal } = {}) {
  return new Promise((resolveResult) => {
    if (typeof command !== 'string' || command.length === 0 || signal?.aborted) {
      resolveResult({ state: 'unknown', connected: false });
      return;
    }
    let settled = false;
    let text = '';
    let bytes = 0;
    let timer;
    let onAbort;
    let child;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (onAbort) signal?.removeEventListener('abort', onAbort);
      resolveResult(value);
    };
    try {
      child = spawn(command, ['auth', 'status'], {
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
      if (bytes > MAX_OUTPUT) {
        finish({ state: 'unknown', connected: false });
        try { killTree(child); } catch { /* ignore */ }
        return;
      }
      text += Buffer.isBuffer(chunk) ? chunk.toString('utf8') : String(chunk);
    };
    child.stdout?.on('data', absorb);
    child.stderr?.on('data', absorb);
    child.on('error', () => finish({ state: 'unknown', connected: false }));
    child.on('close', () => {
      const state = parseDevinAuthStatus(text);
      finish({ state, connected: state === 'connected' });
    });
    onAbort = () => finish({ state: 'unknown', connected: false });
    signal?.addEventListener('abort', onAbort, { once: true });
    timer = setTimeout(() => {
      finish({ state: 'unknown', connected: false });
      try { killTree(child); } catch { /* ignore */ }
    }, Math.min(Math.max(1, timeoutMs), 60_000));
    timer.unref?.();
  });
}
