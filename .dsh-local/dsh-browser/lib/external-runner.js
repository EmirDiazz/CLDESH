// Runner externo: ejecuta el CLI `bsk` de BrowserSkill, que habla con el daemon local y este con la
// extensión instalada en el navegador personal (Chrome, Edge, Comet…). Es el camino original del plugin
// (`createBskRunner` de @wxg-prc-cpg/browser-skill-dsh-plugin, no exportado): mismo contrato
// `{ run(args, { timeoutMs, signal, tag }), killFor(tag), killAll() }` → `{ code, stdout, stderr,
// timedOut, aborted }`, para que el plugin y los envoltorios de este paquete lo usen igual que al
// runner interno. Sin `native`: la vista en vivo/screencast del panel es solo del navegador interno.
//
// Activación: `external: true` en la config del paquete (`cordis.patch.yml` en este perfil) o
// `DSH_BROWSER_EXTERNAL=1`; la variable, si está puesta, manda (`=0` vuelve al Chromium interno).
import { spawn as nodeSpawn } from 'node:child_process';

export const EXTERNAL_BROWSER_ENV = 'DSH_BROWSER_EXTERNAL';

/**
 * ¿Backend externo (CLI `bsk` + extensión) en vez del Chromium interno?
 * Precedencia: la variable de entorno, si está puesta (incluido `0`, la vía de escape al interno),
 * manda sobre `external: true` de la config del paquete en `cordis.patch.yml` (válida en todo arranque,
 * también tras `/restart`, que hereda el entorno del proceso viejo).
 */
export function isExternalBrowserEnabled({ config = undefined, env = process.env } = {}) {
  if (env && env[EXTERNAL_BROWSER_ENV] !== undefined) return /^(1|true|yes)$/iu.test(String(env[EXTERNAL_BROWSER_ENV]).trim());
  if (config?.external === true) return true;
  if (typeof config?.external === 'string' && /^(1|true|yes)$/iu.test(config.external.trim())) return true;
  return false;
}

const KILL_GRACE_MS = 3000;
const WINDOWS_KILL_GRACE_MS = 15000;
const DRAIN_MAX_MS = 2000;

/**
 * @param {string} bskPath ruta o nombre del CLI `bsk` (PATH del proceso DSH o `bskPath` de la config)
 * @param {{ spawnImpl?: typeof nodeSpawn, killGraceMs?: number }} [options]
 */
export function createExternalBskRunner(bskPath = 'bsk', { spawnImpl = nodeSpawn, killGraceMs = undefined } = {}) {
  const windows = process.platform === 'win32';
  const graceMs = killGraceMs ?? (windows ? WINDOWS_KILL_GRACE_MS : KILL_GRACE_MS);
  const live = new Map(); // child -> { tag, requestKill }

  function killChild(child) {
    if (child.exitCode !== null && child.exitCode !== undefined) return;
    if (child.signalCode) return;
    if (windows && child.stdin) child.stdin.end();
    else { try { child.kill('SIGINT'); } catch { /* ya murió */ } }
    const force = setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ya murió */ } }, graceMs);
    force.unref?.();
  }

  return {
    run(args, options = {}) {
      if (options.signal?.aborted) return Promise.resolve({ code: null, stdout: '', stderr: '', timedOut: false, aborted: true });
      return new Promise((resolve, reject) => {
        let child;
        try {
          child = spawnImpl(bskPath, [...args, '--json'], windows
            ? { windowsHide: true, env: { ...process.env, BSK_CANCEL_ON_STDIN_CLOSE: '1' } }
            : { windowsHide: true });
        } catch (error) { reject(error); return; }
        child.stdin?.on?.('error', () => {});
        child.stdout?.setEncoding?.('utf8');
        child.stderr?.setEncoding?.('utf8');

        let stdout = '';
        let stderr = '';
        let timedOut = false;
        let aborted = false;
        let settled = false;
        let timer;
        let drainTimer;
        let deadline;

        const cleanup = () => {
          clearTimeout(timer); clearTimeout(drainTimer); clearTimeout(deadline);
          options.signal?.removeEventListener?.('abort', onAbort);
          child.off?.('exit', onExit);
          child.off?.('close', onClose);
          child.off?.('error', onError);
          live.delete(child);
        };
        const finish = (code) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve({ code: code ?? null, stdout, stderr, timedOut, aborted });
        };
        const onExit = (code, signal) => {
          clearTimeout(timer);
          if (signal || timedOut || aborted) { finish(code); return; }
          // El proceso salió pero un nieto puede retener la tubería: no esperar para siempre.
          drainTimer = setTimeout(() => finish(code), DRAIN_MAX_MS);
          drainTimer.unref?.();
        };
        const onClose = (code) => finish(code);
        const onError = (error) => {
          if (settled) return;
          settled = true;
          cleanup();
          reject(error);
        };
        const requestKill = () => {
          if (settled || child.exitCode !== null && child.exitCode !== undefined || child.signalCode) return false;
          killChild(child);
          if (!deadline) {
            deadline = setTimeout(() => finish(child.exitCode), graceMs + 1000);
            deadline.unref?.();
          }
          return true;
        };
        const onAbort = () => {
          if (settled) return;
          aborted = true;
          if (!requestKill()) finish(child.exitCode);
        };

        child.stdout?.on?.('data', (chunk) => { stdout += chunk; });
        child.stderr?.on?.('data', (chunk) => { stderr += chunk; });
        live.set(child, { tag: options.tag, requestKill });
        if (options.timeoutMs && options.timeoutMs > 0) {
          timer = setTimeout(() => { timedOut = true; requestKill(); }, options.timeoutMs);
          timer.unref?.();
        }
        child.on('error', onError);
        child.once?.('exit', onExit);
        child.on('close', onClose);
        if (options.signal?.aborted) onAbort();
        else options.signal?.addEventListener?.('abort', onAbort, { once: true });
      });
    },
    killFor(tag) {
      let killed = 0;
      for (const entry of live.values()) if (entry.tag === tag && entry.requestKill()) killed += 1;
      return killed;
    },
    killAll() {
      for (const entry of live.values()) entry.requestKill();
    },
  };
}
