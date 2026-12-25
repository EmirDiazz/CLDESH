// Servidor HTTP propio de OpenCode para el adaptador de modelos gratuitos.
//
// Por qué un servidor propio: el endpoint público (`https://opencode.ai/inference/openai/v1` con la
// clave `public`) responde `FreeUsageLimitError` a cualquier llamada directa, y el CLI sí funciona
// porque firma la petición. La única forma verificada de usar los modelos gratuitos sin depender de
// la cuenta del CLI es hablar con el servidor local que arranca el propio CLI.
//
// El proceso se lanza con su carpeta de trabajo dentro del home de DSH: aunque el agente de OpenCode
// decida usar sus herramientas, no puede tocar el perfil ni el workspace de la persona.
import { spawn as nodeSpawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { stopChild, waitForClose } from '../../dsh-external-agents/lib/child-io.js';

const MAX_LOG_LINE = 64 * 1024;

/** Puerto libre efímero. Hay una carrera mínima entre cerrar y arrancar; se reintenta una vez. */
export function freePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

/** El CLI imprime la URL y la contraseña en sus primeras líneas. */
export function parseServerBanner(text) {
  const url = /server listening on (http:\/\/\S+)/u.exec(text)?.[1];
  const password = /server password (\S+)/u.exec(text)?.[1];
  return { url, password };
}

function basicAuth(password) {
  return `Basic ${Buffer.from(`opencode:${password}`, 'utf8').toString('base64')}`;
}

/**
 * Un error de transporte significa que el socket con el CLI se rompió: el proceso murió o cerró su
 * puerto, así que ese servidor ya no sirve. Un HTTP sin éxito no cuenta: el servidor sigue en pie.
 */
function isTransportFailure(error) {
  const code = error?.code ?? error?.cause?.code;
  return code === 'ECONNREFUSED' || code === 'ECONNRESET' || code === 'EPIPE' || code === 'UND_ERR_SOCKET'
    || /fetch failed|socket hang up|other side closed/iu.test(String(error?.message ?? ''));
}

/**
 * Un servidor de OpenCode con su contraseña, su carpeta de trabajo privada y llamadas HTTP ya
 * autenticadas. `start()` espera el banner; si el CLI no está o falla, el error dice por qué.
 */
export class OpencodeServer {
  constructor({ url, password, child, workDir, fetchImpl = globalThis.fetch }) {
    this.url = url;
    this.password = password;
    this.child = child;
    this.workDir = workDir;
    this.fetchImpl = fetchImpl;
    this.closed = false;
    this.failed = false;
    this.stopping = undefined;
  }

  static async start({ command, workDir, env = process.env, timeoutMs = 30_000, spawnImpl = nodeSpawn, log } = {}) {
    if (typeof command !== 'string' || command === '') throw new Error('OpenCode no está instalado: no se encontró opencode.exe.');
    mkdirSync(workDir, { recursive: true });
    const attempts = [];
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const port = await freePort();
      const child = spawnImpl(command, ['serve', '--port', String(port), '--hostname', '127.0.0.1'], {
        cwd: workDir,
        env: { ...env, NO_COLOR: '1' },
        shell: false,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      });
      let banner = '';
      const collect = (chunk) => {
        if (banner.length > MAX_LOG_LINE) return;
        banner += String(chunk);
      };
      child.stdout?.on('data', collect);
      child.stderr?.on('data', collect);
      const started = await new Promise((resolve) => {
        const timer = setTimeout(() => resolve({ ok: false, reason: 'tiempo de espera agotado' }), timeoutMs);
        const finish = (value) => {
          clearTimeout(timer);
          // Nadie lee después del banner: sin drenar, la tubería se llena (~64 KB) y el CLI se cuelga.
          try { child.stdout?.resume(); } catch { /* ya cerrada */ }
          try { child.stderr?.resume(); } catch { /* ya cerrada */ }
          child.stdout?.off?.('data', collect);
          child.stderr?.off?.('data', collect);
          child.stdout?.off?.('data', check);
          child.stderr?.off?.('data', check);
          resolve(value);
        };
        const check = () => {
          const parsed = parseServerBanner(banner);
          if (parsed.url && parsed.password) finish({ ok: true, ...parsed });
        };
        child.stdout?.on('data', check);
        child.stderr?.on('data', check);
        child.once('error', (error) => finish({ ok: false, reason: error.message }));
        child.once('exit', (code) => finish({ ok: false, reason: `el servidor terminó con código ${code}` }));
      });
      if (started.ok) {
        log?.(`opencode-models: servidor en ${started.url} (carpeta ${workDir})`);
        return new OpencodeServer({ url: started.url, password: started.password, child, workDir });
      }
      attempts.push(started.reason);
      child.kill?.();
      // Un puerto ocupado se resuelve con otro intento, pero «EADDRINUSE» va al banner y no llega al
      // motivo: se reintenta siempre salvo que el binario no exista (eso no cambia entre intentos).
      const fatal = /no se encontró|ENOENT|spawn .* ENOENT|no está instalado/iu.test(started.reason);
      if (fatal) break;
    }
    throw new Error(`no se pudo arrancar el servidor de OpenCode (${attempts.join('; ')})`);
  }

  /**
   * `true` mientras el proceso siga vivo y el transporte no se haya roto. El chat consulta esto antes
   * de usar el servidor: si devuelve `false`, se arranca otro en vez de fallar todos los pedidos.
   */
  usable() {
    if (this.closed || this.failed) return false;
    // `exitCode`/`signalCode` quedan en `null` mientras el proceso vive; un doble sin esos campos cuenta como vivo.
    return (this.child?.exitCode ?? null) === null && (this.child?.signalCode ?? null) === null;
  }

  headers(extra = {}) {
    return { authorization: basicAuth(this.password), ...extra };
  }

  async json(method, path, body, signal) {
    let response;
    try {
      response = await this.fetchImpl(`${this.url}${path}`, {
        method,
        headers: this.headers(body === undefined ? {} : { 'content-type': 'application/json' }),
        body: body === undefined ? undefined : JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (isTransportFailure(error)) this.failed = true;
      throw error;
    }
    const text = await response.text();
    if (!response.ok) throw new Error(`OpenCode ${method} ${path} → HTTP ${response.status}: ${text.slice(0, 300)}`);
    return text === '' ? undefined : JSON.parse(text);
  }

  /** Modelos que el servidor anuncia para el proveedor `opencode` (el catálogo gratuito). */
  async models(signal) {
    const payload = await this.json('GET', '/api/model', undefined, signal);
    if (!Array.isArray(payload?.data)) throw new Error('OpenCode devolvió un catálogo inválido');
    return payload.data.filter((entry) => entry?.providerID === 'opencode' && typeof entry.id === 'string' && entry.id !== '');
  }

  async createSession({ model, variant, title, directory = this.workDir }, signal) {
    const body = {
      model: { providerID: 'opencode', id: model, ...(variant === undefined ? {} : { variant }) },
      location: { directory },
      ...(typeof title === 'string' && title !== '' ? { title: title.slice(0, 80) } : {}),
    };
    const payload = await this.json('POST', '/api/session', body, signal);
    const id = payload?.data?.id;
    if (typeof id !== 'string' || id === '') throw new Error('OpenCode no devolvió el id de la sesión');
    return id;
  }

  prompt(sessionId, text, signal) {
    return this.json('POST', `/api/session/${sessionId}/prompt`, { text }, signal);
  }

  interrupt(sessionId, signal) {
    return this.json('POST', `/api/session/${sessionId}/interrupt`, {}, signal);
  }

  async removeSession(sessionId, signal) {
    try {
      await this.json('DELETE', `/api/session/${sessionId}`, undefined, signal);
    } catch {
      // Borrar es higiene: si falla no cambia la respuesta que ya se entregó.
    }
  }

  /**
   * Flujo de eventos del servidor (SSE). Devuelve un iterador asíncrono de `{type, data}`; termina
   * cuando el consumidor corta o cuando se aborta la señal.
   */
  async *events(signal) {
    let response;
    try {
      response = await this.fetchImpl(`${this.url}/api/event`, { headers: this.headers({ accept: 'text/event-stream' }), signal });
    } catch (error) {
      if (isTransportFailure(error)) this.failed = true;
      throw error;
    }
    if (!response.ok) throw new Error(`OpenCode /api/event → HTTP ${response.status}`);
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      for await (const chunk of response.body) {
        buffer += decoder.decode(chunk, { stream: true });
        let cut;
        while ((cut = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, cut).replace(/\r$/u, '');
          buffer = buffer.slice(cut + 1);
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (raw === '') continue;
          try {
            const parsed = JSON.parse(raw);
            if (typeof parsed?.type === 'string') yield parsed;
          } catch {
            // Una línea ilegible no corta el flujo.
          }
        }
      }
    } catch (error) {
      if (isTransportFailure(error)) this.failed = true;
      throw error;
    }
  }

  stop() {
    if (this.closed) return this.stopping ?? Promise.resolve({ method: 'none', tree: false, closed: true });
    this.closed = true;
    const child = this.child;
    const exited = () => !child
      || (child.exitCode !== null && child.exitCode !== undefined)
      || (child.signalCode !== null && child.signalCode !== undefined);
    if (exited() || typeof child.kill !== 'function' || typeof child.once !== 'function') {
      try { child?.kill?.(); } catch { /* ya terminó */ }
      return Promise.resolve({ method: 'kill', tree: false, closed: true });
    }
    this.stopping = (async () => {
      const result = await stopChild(child, { graceMs: 0, timeoutMs: 2000 })
        .catch(error => ({ method: 'kill', tree: false, error }));
      const closed = await waitForClose(child, 2000, () => child.exitCode !== null || child.signalCode !== null);
      return { ...result, closed };
    })();
    return this.stopping;
  }
}

/** Carpeta de trabajo privada del servidor: separada del perfil y del workspace del chat. */
export function defaultWorkDir(home) {
  return join(home, 'opencode-models', 'server-cwd');
}
