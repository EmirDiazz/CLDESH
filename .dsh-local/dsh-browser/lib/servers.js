// Servidores locales que levantó el agente, para abrirlos con un clic en el Navegador (como hacen
// Antigravity o el panel «Servidores» de Claude Code).
//
// Se buscan los puertos en escucha cuyo proceso desciende de este DSH (un `npm run dev` en segundo plano
// cuelga de la pwsh del agente, y esta del sandbox de DSH) y que contestan HTTP. No se lee la salida de los
// trabajos: `jobs.read` del host devuelve solo lo nuevo desde la última lectura, así que leerla desde acá le
// quitaría salida al `job_output` del modelo. De los trabajos solo se usa la lista (sus etiquetas, para
// decir qué comando levantó cada puerto).
import { execFile } from 'node:child_process';
import http from 'node:http';

const LISTEN_ADDRESSES = new Set(['127.0.0.1', '0.0.0.0', '[::]', '[::1]']);

/**
 * Puertos TCP en escucha de `netstat -ano` (Windows), en cualquier idioma: una línea TCP cuya dirección
 * remota es 0.0.0.0:0 o [::]:0 está escuchando. Solo direcciones locales o «todas las interfaces».
 * @returns {{ address: string, port: number, pid: number }[]}
 */
export function parseNetstatListening(text) {
  const out = [];
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    const match = /^\s*TCP\s+(\S+):(\d+)\s+(\S+)\s+\S+\s+(\d+)\s*$/u.exec(line);
    if (!match) continue;
    const [, address, port, remote, pid] = match;
    if (remote !== '0.0.0.0:0' && remote !== '[::]:0') continue;
    if (!LISTEN_ADDRESSES.has(address)) continue;
    out.push({ address, port: Number(port), pid: Number(pid) });
  }
  return out;
}

/**
 * Mapa pid → pid padre a partir de líneas «pid ppid [creación] [línea de comandos]». Si las líneas traen
 * la hora de creación (un número creciente, p. ej. FILETIME; 0 es «sin dato»), el mapa la lleva en
 * `created` (pid → hora). Si traen la línea de comandos (el resto de la línea), la lleva en `commands`
 * (pid → comando): sirve para no ofrecer como «servidor del proyecto» a un servidor interno de CLDESH.
 * @returns {Map<number, number> & { created?: Map<number, number>, commands?: Map<number, string> }}
 */
export function parseProcessParents(text) {
  /** @type {Map<number, number> & { created?: Map<number, number>, commands?: Map<number, string> }} */
  const parents = new Map();
  const created = new Map();
  const commands = new Map();
  for (const line of String(text ?? '').split(/\r?\n/u)) {
    const match = /^\s*(\d+)\s+(\d+)(?:\s+(\d+))?(?:\s+(.*))?$/u.exec(line);
    if (!match) continue;
    parents.set(Number(match[1]), Number(match[2]));
    if (match[3] !== undefined && match[3] !== '0') created.set(Number(match[1]), Number(match[3]));
    if (match[4] !== undefined && match[4].trim() !== '') commands.set(Number(match[1]), match[4].trim());
  }
  if (created.size > 0) parents.created = created;
  if (commands.size > 0) parents.commands = commands;
  return parents;
}

/**
 * Servidor interno de CLDESH, no del proyecto de la persona: el `opencode serve` que levanta
 * `dsh-opencode-models` para los modelos gratuitos de chat. Su raíz es la pantalla de emparejamiento,
 * así que ofrecerlo como «Servidor local» manda a la página de emparejamiento de OpenCode en vez del
 * index del proyecto. Todo proceso en escucha de `opencode` (es infraestructura del agente, nunca un
 * servidor de desarrollo) se descarta.
 */
export function isInternalServerCommand(command) {
  const text = String(command ?? '');
  return /(?:^|[\s"\\/])opencode(?:\.[a-z0-9]+)?["']?(?:\s|$)/iu.test(text);
}

/**
 * Si `pid` cuelga de `root` (sin contar a `root`), subiendo como mucho `maxDepth` generaciones.
 * Windows reusa los pid: el «padre» de un proceso cuyo padre murió puede ser otro nacido después (en las
 * pruebas, la 3080 salió como hija de un proceso de la prueba). Con horas de creación, un padre más nuevo
 * que su hijo corta la cadena.
 * @param {Map<number, number> & { created?: Map<number, number> }} parents
 */
export function descendsFrom(pid, root, parents, maxDepth = 16) {
  const created = parents.created;
  let child = pid;
  let current = parents.get(pid);
  for (let depth = 0; depth < maxDepth && current !== undefined && current !== 0; depth += 1) {
    const born = created?.get(current);
    const childBorn = created?.get(child);
    if (born !== undefined && childBorn !== undefined && born > childBorn) return false;
    if (current === root) return true;
    child = current;
    current = parents.get(current);
  }
  return false;
}

const run = (file, args) => new Promise((resolve) => {
  execFile(file, args, { windowsHide: true, timeout: 8000, maxBuffer: 8 * 1024 * 1024 }, (error, stdout) => resolve(error ? '' : String(stdout)));
});

export const windowsSystem = {
  listening: async () => parseNetstatListening(await run('netstat.exe', ['-ano', '-p', 'TCP']).then(async (v4) => v4 + await run('netstat.exe', ['-ano', '-p', 'TCPv6']))),
  parents: async () => parseProcessParents(await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    "Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,CreationDate,CommandLine | ForEach-Object { '{0} {1} {2} {3}' -f $_.ProcessId, $_.ParentProcessId, $(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { 0 }), $_.CommandLine }"])),
};

/** Si algo en el puerto contesta HTTP (cualquier estado: un 404 también es un servidor). */
export function probeHttp(port, timeoutMs = 800) {
  const attempt = (host) => new Promise((resolve) => {
    const req = http.request({ host, port, path: '/', method: 'GET', timeout: timeoutMs, headers: { 'user-agent': 'dsh-browser-servers' } }, (res) => {
      res.resume();
      resolve(true);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
    req.end();
  });
  return attempt('127.0.0.1').then((ok) => ok || attempt('::1'));
}

/**
 * Busca servidores. `system` da los puertos en escucha y los padres de cada proceso (Windows; en otro
 * sistema no hay detección); `rootPid` es este DSH; `exclude` son puertos propios. La lista de procesos
 * se vuelve a pedir solo cuando aparecen pids en escucha que no conoce; el resultado se reusa `cacheMs`
 * (varios paneles mirando no multiplican el trabajo).
 */
export function createServerFinder({
  jobs,
  exclude = () => [],
  rootPid = process.pid,
  system = process.platform === 'win32' ? windowsSystem : undefined,
  probe = probeHttp,
  cacheMs = 5000,
  retryMs = 10000,
  now = () => Date.now(),
} = {}) {
  let parents = new Map();
  let cached = null;
  let pending = null;
  // Cada sondeo es un GET / al servidor de la persona: sin memoria iba uno cada pocos segundos a su
  // registro (en vivo, el modelo los vio como «pedidos que no vienen de mis pruebas»). Un sí vale mientras
  // el mismo proceso siga en ese puerto; un no se reintenta pasado `retryMs` (puede estar compilando).
  const probed = new Map();
  const probeOnce = (l) => {
    const key = `${l.pid}:${l.port}`;
    const known = probed.get(key);
    if (known && (known.ok !== false || now() - known.at < retryMs)) return known.ok ?? known.pending;
    const pendingProbe = probe(l.port).catch(() => false).then((ok) => {
      probed.set(key, { ok, at: now() });
      return ok;
    });
    probed.set(key, { pending: pendingProbe, at: now() });
    return pendingProbe;
  };
  const scan = async () => {
    if (!system) return [];
    const listening = await system.listening();
    const skip = new Set(exclude());
    const candidates = listening.filter((l) => l.pid !== rootPid && !skip.has(l.port));
    if (candidates.some((l) => !parents.has(l.pid))) parents = await system.parents();
    // Poda PIDs muertos de `parents` conservando los ancestros alcanzables (hasta 16 saltos, igual que
    // `descendsFrom`) de cada candidato en escucha para no romper cadenas intermedias como pwsh -> DSH.
    const keep = new Set();
    for (const l of candidates) {
      const visited = new Set();
      let current = l.pid;
      for (let depth = 0; depth <= 16 && current !== undefined && current !== 0 && !visited.has(current); depth += 1) {
        visited.add(current);
        keep.add(current);
        current = parents.get(current);
      }
    }
    for (const pid of parents.keys()) {
      if (!keep.has(pid)) {
        parents.delete(pid);
        parents.created?.delete(pid);
        parents.commands?.delete(pid);
      }
    }
    const ports = new Map();
    const commands = parents.commands;
    for (const l of candidates) {
      if (ports.has(l.port) || !descendsFrom(l.pid, rootPid, parents)) continue;
      // El `opencode serve` interno (modelos gratuitos) cuelga de DSH y contesta en `/`, pero no es un
      // servidor del proyecto: no se ofrece; la página del proyecto tiene su propia entrada.
      if (isInternalServerCommand(commands?.get(l.pid))) continue;
      ports.set(l.port, l);
    }
    const entries = [...ports.values()];
    const live = new Set(entries.map((l) => `${l.pid}:${l.port}`));
    for (const key of probed.keys()) if (!live.has(key)) probed.delete(key);
    const alive = await Promise.all(entries.map(probeOnce));
    return entries.filter((_, i) => alive[i]).map((l) => ({ port: l.port, url: `http://localhost:${l.port}/` }));
  };
  const servers = async () => {
    if (cached && now() - cached.at < cacheMs) return cached.list;
    if (!pending) {
      pending = scan().then((list) => { cached = { at: now(), list }; return list; }, () => []).finally(() => { pending = null; });
    }
    return pending;
  };
  return {
    async find(conversationId) {
      const list = await servers();
      if (!list.length) return [];
      // Qué trabajo de esta conversación levantó cada puerto (por su etiqueta: «npm run dev -- --port 5173»).
      let labels = [];
      const service = typeof jobs === 'function' ? jobs() : undefined;
      try {
        labels = (service?.list?.({ id: conversationId }) ?? []).filter((job) => job.status === 'running').map((job) => ({ id: job.id, label: String(job.label ?? '') }));
      } catch { labels = []; }
      const result = list.map((server) => {
        const job = labels.find((j) => new RegExp(`(^|\\D)${server.port}(\\D|$)`, 'u').test(j.label));
        return job ? { ...server, label: job.label, jobId: job.id, mine: true } : { ...server };
      });
      return result.sort((a, b) => Number(Boolean(b.mine)) - Number(Boolean(a.mine)) || a.port - b.port);
    },
  };
}
