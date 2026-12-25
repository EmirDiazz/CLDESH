// Transporte CDP por tuberías (fd 3/4) y ciclo de vida del proceso Chromium headless.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  LEAN_BROWSER_FLAGS,
  findBrowserExecutable,
  waitForProcessExit,
} from './runner-helpers.js';

const activeProcesses = new Set();
const killActiveProcesses = () => {
  for (const proc of activeProcesses) {
    try { proc.kill(); } catch { /* ya salió */ }
  }
};

function trackProcess(proc) {
  if (!activeProcesses.size) process.once('exit', killActiveProcesses);
  activeProcesses.add(proc);
  proc.once('close', () => {
    activeProcesses.delete(proc);
    if (!activeProcesses.size) process.off('exit', killActiveProcesses);
  });
}

/**
 * Crea un transporte CDP por tuberías NUL-delimitadas sobre Chromium `--headless=new`.
 * Ningún puerto TCP de depuración queda expuesto.
 */
export function createCdpTransport({ executablePath, profileDir, onDisconnected = () => {} }) {
  let browserProc = null;
  let transport = null;
  let connectingPromise = null;
  let nextRpcId = 1;

  const pendingRpc = new Map();
  const cdpEventListeners = new Set();

  // El proceso no mantiene vivo a Node en reposo, pero un RPC en curso sí.
  const settled = () => { if (pendingRpc.size === 0) transport?.idle(); };

  function sendCdp(method, params = {}, sessionId = undefined, timeoutMs = 20000, signal = undefined) {
    if (!transport) return Promise.reject(new Error('El navegador interno no está conectado'));
    if (signal?.aborted) return Promise.reject(Object.assign(new Error('comando cancelado'), { name: 'AbortError', code: 'aborted' }));
    const id = nextRpcId++;
    const payload = { id, method, params };
    if (sessionId) payload.sessionId = sessionId;
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        if (!pendingRpc.has(id)) return;
        clearTimeout(timer);
        pendingRpc.delete(id);
        settled();
        reject(Object.assign(new Error('comando cancelado'), { name: 'AbortError', code: 'aborted' }));
      };
      const cleanup = () => signal?.removeEventListener('abort', onAbort);
      const timer = setTimeout(() => {
        pendingRpc.delete(id);
        settled();
        cleanup();
        reject(Object.assign(new Error(`CDP timeout en ${method}`), { code: 'cdp_timeout' }));
      }, timeoutMs);
      timer.unref?.();
      pendingRpc.set(id, {
        resolve: (val) => { clearTimeout(timer); cleanup(); resolve(val); },
        reject: (err) => { clearTimeout(timer); cleanup(); reject(err); },
      });
      signal?.addEventListener('abort', onAbort, { once: true });
      transport.busy();
      try {
        transport.send(JSON.stringify(payload));
      } catch (error) {
        pendingRpc.delete(id);
        clearTimeout(timer);
        cleanup();
        reject(error);
      }
    });
  }

  function onMessage(text) {
    let msg;
    try { msg = JSON.parse(text); } catch { return; }
    if (typeof msg.id === 'number') {
      const pending = pendingRpc.get(msg.id);
      if (pending) {
        pendingRpc.delete(msg.id);
        settled();
        if (msg.error) pending.reject(new Error(msg.error.message || 'CDP error'));
        else pending.resolve(msg.result || {});
      }
      return;
    }
    for (const fn of cdpEventListeners) {
      try { fn(msg); } catch { /* ignorar */ }
    }
  }

  function onDisconnect(proc, reason) {
    if (browserProc !== proc) return;
    browserProc = null;
    transport = null;
    for (const [, p] of pendingRpc) p.reject(new Error(`El navegador interno se cerró${reason ? ` (${reason})` : ''}`));
    pendingRpc.clear();
    onDisconnected(reason);
  }

  async function ensureBrowser() {
    if (transport && browserProc && browserProc.exitCode === null) return;
    if (connectingPromise) return connectingPromise;

    connectingPromise = (async () => {
      const exe = findBrowserExecutable(executablePath);
      if (!exe) throw new Error('No se encontró ningún navegador Chromium (Comet, Chrome o Edge) instalado en el sistema.');
      fs.mkdirSync(profileDir, { recursive: true });
      try { fs.unlinkSync(path.join(profileDir, 'SingletonLock')); } catch { /* ignorar */ }

      // CDP por fd 3 (escritura) y fd 4 (lectura) con mensajes JSON separados por NUL.
      const proc = spawn(exe, [
        '--headless=new',
        '--remote-debugging-pipe',
        `--user-data-dir=${profileDir}`,
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--disable-popup-blocking',
        ...LEAN_BROWSER_FLAGS,
        '--mute-audio',
        '--window-size=960,800',
        'about:blank',
      ], {
        stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let stderrTail = '';
      let startupDone = false;
      let rejectStartup;
      const startupFailure = new Promise((_, reject) => { rejectStartup = reject; });
      startupFailure.catch(() => {});
      const failStartup = (reason, error) => {
        if (startupDone) {
          onDisconnect(proc, reason);
          return;
        }
        startupDone = true;
        rejectStartup(error);
        onDisconnect(proc, reason);
      };
      proc.on('error', (error) => {
        const detail = error?.code || error?.message || 'error de lanzamiento';
        failStartup(detail, new Error(`No se pudo iniciar el navegador interno (${detail}). Revisa que el ejecutable sea válido y que el perfil ${profileDir} no esté en uso.`, { cause: error }));
        try { proc.kill(); } catch { /* no llegó a iniciarse */ }
      });
      proc.once('exit', (code) => {
        const detail = stderrTail.trim().split('\n').at(-1) ?? '';
        failStartup(`código ${code}`, new Error(`El navegador interno salió al arrancar (código ${code})${detail ? `: ${detail.slice(0, 200)}` : ''}. ¿Otro CLDESH usa el perfil ${profileDir}?`));
      });
      browserProc = proc;
      trackProcess(proc);
      const toBrowser = proc.stdio[3];
      const fromBrowser = proc.stdio[4];
      proc.stderr?.on('data', (chunk) => { stderrTail = (stderrTail + chunk.toString('utf8')).slice(-2000); });
      let chunks = [];
      fromBrowser.on('data', (chunk) => {
        let start = 0;
        for (let end = chunk.indexOf(0); end !== -1; end = chunk.indexOf(0, start)) {
          chunks.push(chunk.subarray(start, end));
          const text = Buffer.concat(chunks).toString('utf8');
          chunks = [];
          onMessage(text);
          start = end + 1;
        }
        if (start < chunk.length) chunks.push(chunk.subarray(start));
      });
      toBrowser.on('error', () => {});
      fromBrowser.on('error', () => {});
      for (const stream of [proc.stderr, toBrowser, fromBrowser]) stream?.unref?.();
      proc.unref?.();
      transport = {
        send: (text) => toBrowser.write(`${text}\0`),
        busy: () => fromBrowser.ref?.(),
        idle: () => fromBrowser.unref?.(),
      };

      await Promise.race([sendCdp('Browser.getVersion'), startupFailure]);
      startupDone = true;
      await sendCdp('Target.setDiscoverTargets', { discover: true });
      await sendCdp('Browser.setDownloadBehavior', { behavior: 'deny', eventsEnabled: true }).catch(() => {});
    })();

    try {
      await connectingPromise;
    } finally {
      connectingPromise = null;
    }
  }

  function shutdownBrowser() {
    const proc = browserProc;
    if (proc) {
      onDisconnect(proc, 'cerrado');
      try { proc.kill(); } catch { /* ignorar */ }
    }
  }

  /** Cierre ordenado con `Browser.close` antes de forzar kill, para soltar archivos del perfil. */
  async function closeGracefully(timeoutMs = 5000) {
    const proc = browserProc;
    const exited = () => waitForProcessExit(proc, timeoutMs);
    if (proc && proc.exitCode === null && transport) {
      sendCdp('Browser.close', {}, undefined, timeoutMs).catch(() => {});
      await exited();
    }
    shutdownBrowser();
    await exited();
  }

  return {
    cdpEventListeners,
    sendCdp,
    ensureBrowser,
    shutdownBrowser,
    closeGracefully,
  };
}
