// Espacio de los chats y papelera (/espacio en la interfaz).
//
// El host no tiene forma de borrar un chat: solo archivarlo. Acá:
// - overview: cuánto ocupa cada chat de primer nivel (con sus subagentes), cuándo se usó por última vez,
//   la papelera y las carpetas de DSH_HOME. Solo tamaños y fechas: no lee el contenido de los chats.
// - trash: archiva el chat (sale de las listas) y mueve su carpeta y las de sus subagentes a
//   `<DSH_HOME>/papelera-chats/<id>/`, con un manifest para devolverlas. Rechaza chats abiertos: su
//   archivo de bloqueo además impide moverlos en Windows.
// - restore: las vuelve a su lugar y las desarchiva si no estaban archivadas antes.
// - purge: lo único definitivo; borra de la papelera y quita el id del registro de workspaces.
// - deleteForever: trash + purge en una sola operación para los chats elegidos (con «current»
//   y el rechazo de chats abiertos de trash). Si el purge falla, el chat queda en la papelera
//   y el resultado lo dice: nunca se borra un chat vivo sin pasar por la papelera.
// La carpeta de cada sesión sale de `sessionPersistence.locate()` (la disposición del propio host).
import nodeFs from 'node:fs';
import path from 'node:path';

export const STORAGE_BASE = '/api/dsh-storage';
export const TRASH_DIR_NAME = 'papelera-chats';
const MANIFEST = 'manifest.json';
const MAX_IDS = 500;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;

/** Tamaño de una carpeta, con tope de archivos para no colgarse en perfiles de navegador enormes. */
export async function dirSize(dir, { fs = nodeFs, maxEntries = 20000 } = {}) {
  let bytes = 0;
  let files = 0;
  let partial = false;
  const stack = [dir];
  while (stack.length) {
    const current = stack.pop();
    let entries;
    try { entries = await fs.promises.readdir(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (files >= maxEntries) { partial = true; return { bytes, files, partial }; }
      const full = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) { stack.push(full); continue; }
      try { bytes += (await fs.promises.stat(full)).size; files += 1; } catch { /* desapareció */ }
    }
  }
  return { bytes, files, partial };
}

function inside(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i], i); }
  }));
  return out;
}

/**
 * @param {object} deps
 * @param {() => any} deps.persistence  servicio sessionPersistence (root, list, locate)
 * @param {() => any} [deps.sessions]   servicio sessions (get(id) definido = chat abierto)
 * @param {() => any} [deps.registry]   workspaceRegistry
 * @param {() => any} [deps.sessionQuery]
 * @param {string} deps.home            DSH_HOME
 */
export function createStorage({ persistence, sessions = () => undefined, registry = () => undefined, sessionQuery = () => undefined, home, fs = nodeFs, now = () => Date.now() }) {
  const trashRoot = path.join(home, TRASH_DIR_NAME);
  const titles = new Map();
  let homeCache = null;

  const persist = () => {
    const p = persistence();
    if (!p || typeof p.list !== 'function' || typeof p.locate !== 'function') throw Object.assign(new Error('el almacenamiento de chats no está disponible'), { status: 503 });
    return p;
  };
  const isOpen = (id) => { try { return Boolean(sessions()?.get?.(id)); } catch { return false; } };
  const archivedIds = () => { try { return new Set((registry()?.archivedSessionIds ?? []).map(String)); } catch { return new Set(); } };
  const sessionDirOf = (p, header) => path.dirname(p.locate(header).path);

  /** Chats agrupados por raíz: un subagente cuelga de su padre (los forks son chats propios). */
  async function groups(p) {
    const snapshots = await p.list();
    const byId = new Map(snapshots.map((s) => [s.header.id, s]));
    const rootOf = (header) => {
      let current = header;
      for (let i = 0; i < 32 && current.origin === 'subagent' && current.parentSession && byId.has(current.parentSession); i++) current = byId.get(current.parentSession).header;
      return current.id;
    };
    const out = new Map();
    for (const snap of snapshots) {
      const root = rootOf(snap.header);
      if (!out.has(root)) out.set(root, { root: byId.get(root), members: [] });
      out.get(root).members.push(snap);
    }
    return out;
  }

  async function title(id, revision) {
    const key = `${id}@${revision ?? ''}`;
    if (titles.has(key)) return titles.get(key);
    let value = '';
    try {
      const raw = await sessionQuery()?.readTitle?.(id);
      value = typeof raw === 'string' ? raw : typeof raw?.title === 'string' ? raw.title : '';
    } catch { value = ''; }
    titles.set(key, value);
    if (titles.size > 2000) titles.delete(titles.keys().next().value);
    return value;
  }

  function workspaceOf() {
    const map = new Map();
    try {
      for (const ws of registry()?.list?.() ?? []) {
        const label = ws.title || path.basename(String(ws.path || '')) || String(ws.path || '');
        for (const id of ws.record?.sessionIds ?? ws.sessionIds ?? []) map.set(String(id), { id: ws.id, title: label, path: ws.path });
      }
    } catch { /* sin registro: sin nombre de workspace */ }
    return map;
  }

  async function readManifest(dir) {
    try { return JSON.parse(await fs.promises.readFile(path.join(dir, MANIFEST), 'utf8')); } catch { return null; }
  }

  async function trashEntries() {
    let names = [];
    try { names = await fs.promises.readdir(trashRoot); } catch { return []; }
    const entries = await mapLimit(names.filter((n) => ID_PATTERN.test(n)), 4, async (name) => {
      const dir = path.join(trashRoot, name);
      const manifest = await readManifest(dir);
      if (!manifest || manifest.rootId !== name) return null;
      const size = await dirSize(dir, { fs });
      return { id: name, title: manifest.title || '', cwd: manifest.cwd || '', trashedAt: manifest.trashedAt, lastActivity: manifest.lastActivity ?? null, sessions: manifest.items?.length ?? 0, bytes: size.bytes };
    });
    return entries.filter(Boolean).sort((a, b) => (b.trashedAt ?? 0) - (a.trashedAt ?? 0));
  }

  async function homeUsage() {
    if (homeCache && now() - homeCache.at < 60000) return homeCache.value;
    let names = [];
    try { names = (await fs.promises.readdir(home, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name); } catch { names = []; }
    const parts = await mapLimit(names, 3, async (name) => ({ name, ...(await dirSize(path.join(home, name), { fs })) }));
    const value = parts.sort((a, b) => b.bytes - a.bytes).map(({ name, bytes, partial }) => ({ name, bytes, partial }));
    homeCache = { at: now(), value };
    return value;
  }

  async function overview() {
    const p = persist();
    const archived = archivedIds();
    const ws = workspaceOf();
    const grouped = [...(await groups(p)).values()].filter((g) => g.root);
    const chats = await mapLimit(grouped, 4, async ({ root, members }) => {
      let bytes = 0;
      let lastActivity = root.header.createdAt ?? 0;
      for (const member of members) {
        const dir = sessionDirOf(p, member.header);
        bytes += (await dirSize(dir, { fs })).bytes;
        try { lastActivity = Math.max(lastActivity, (await fs.promises.stat(p.locate(member.header).path)).mtimeMs); } catch { /* sin log todavía */ }
      }
      const id = root.header.id;
      const space = ws.get(id);
      return {
        id,
        title: await title(id, root.revision),
        cwd: root.header.cwd ?? '',
        workspace: space ? space.title : '',
        createdAt: root.header.createdAt ?? null,
        lastActivity,
        bytes,
        subagents: members.length - 1,
        archived: archived.has(id),
        open: members.some((m) => isOpen(m.header.id)),
      };
    });
    chats.sort((a, b) => b.bytes - a.bytes);
    const trash = await trashEntries();
    return {
      home,
      chats,
      totals: {
        chats: chats.length,
        chatBytes: chats.reduce((sum, c) => sum + c.bytes, 0),
        trash: trash.length,
        trashBytes: trash.reduce((sum, t) => sum + t.bytes, 0),
      },
      trash,
      home_dirs: await homeUsage(),
    };
  }

  async function unarchive(id) {
    const reg = registry();
    if (typeof reg?.requireState !== 'function' || typeof reg?.setState !== 'function') return;
    const state = reg.requireState();
    if (!state.archivedSessionIds.includes(id)) return;
    await reg.setState({ ...state, archivedSessionIds: state.archivedSessionIds.filter((x) => x !== id) });
  }

  async function trashOne(p, group, id) {
    if (group.members.some((m) => isOpen(m.header.id))) throw Object.assign(new Error('está abierto en CLDESH (se libera al reiniciar CLDESH)'), { code: 'open' });
    const wasArchived = archivedIds().has(id);
    const reg = registry();
    if (!wasArchived && typeof reg?.archiveSession === 'function') await reg.archiveSession(id);
    const target = path.join(trashRoot, id);
    const itemsDir = path.join(target, 'items');
    const items = group.members.map((m, i) => ({ id: m.header.id, from: sessionDirOf(p, m.header), to: path.join(itemsDir, String(i)) }));
    let lastActivity = group.root.header.createdAt ?? 0;
    for (const item of items) { try { lastActivity = Math.max(lastActivity, (await fs.promises.stat(item.from)).mtimeMs); } catch { /* */ } }
    const moved = [];
    // Solo se borra lo que creó esta llamada: si la papelera ya tenía una entrada con ese id, el
    // `rm` del catch destruía la única copia de esos chats.
    let createdTarget = false;
    const writeManifest = async (list) => {
      const manifest = {
        rootId: id,
        title: await title(id, group.root.revision),
        cwd: group.root.header.cwd ?? '',
        trashedAt: now(),
        lastActivity,
        wasArchived,
        items: list.map((item) => ({ id: item.id, from: item.from, to: path.basename(item.to) })),
      };
      await fs.promises.writeFile(path.join(target, MANIFEST), JSON.stringify(manifest, null, 2));
      return manifest;
    };
    try {
      if (fs.existsSync(target)) throw Object.assign(new Error('ya hay un chat con ese id en la papelera'), { code: 'exists' });
      await fs.promises.mkdir(itemsDir, { recursive: true });
      createdTarget = true;
      for (const item of items) {
        if (!inside(p.root, item.from) || !fs.existsSync(item.from)) continue;
        fs.renameSync(item.from, item.to);
        moved.push(item);
      }
      // El manifiesto lista solo lo que de verdad se movió: con todos los miembros, un item que
      // nunca estuvo hacía fallar la restauración entera y dejaba el chat atrapado en la papelera.
      await writeManifest(moved);
      return { id, sessions: moved.length };
    } catch (error) {
      let stuck = 0;
      const stranded = [];
      for (const item of moved.slice().reverse()) {
        try { fs.renameSync(item.to, item.from); } catch { stuck += 1; stranded.push(item); }
      }
      // Si algo no pudo volver, la entrada queda en la papelera con su manifiesto para restaurarla después.
      if (stuck === 0) {
        if (createdTarget) await fs.promises.rm(target, { recursive: true, force: true }).catch(() => {});
      } else if (createdTarget) {
        await writeManifest(stranded).catch(() => {});
      }
      // Antes el fallo al desarchivar se tragaba: el chat volvía a su carpeta pero seguía fuera de las
      // listas sin que nadie lo supiera. Ahora el motivo lo dice y cómo arreglarlo.
      const still = !wasArchived && !(await unarchive(id).then(() => true, () => false)) ? ` Además quedó archivado: recupéralo con /archive restore ${id}.` : '';
      if (error.code === 'EBUSY' || error.code === 'EPERM' || error.code === 'EACCES') throw Object.assign(new Error(`Windows no deja moverlo: está en uso (¿abierto en otra pestaña?).${still}`), { code: 'busy' });
      if (still) error.message += still;
      throw error;
    }
  }

  const validIds = (ids) => {
    if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_IDS || !ids.every((id) => typeof id === 'string' && ID_PATTERN.test(id))) {
      throw Object.assign(new Error('lista de chats inválida'), { status: 400 });
    }
    return [...new Set(ids)];
  };

  async function trash(ids, { current } = {}) {
    const p = persist();
    const grouped = await groups(p);
    const done = [];
    const failed = [];
    for (const id of validIds(ids)) {
      const group = grouped.get(id);
      if (!group || !group.root) { failed.push({ id, reason: 'no es un chat de primer nivel' }); continue; }
      // `current` es una ayuda del cliente: el servidor no sabe qué chat tiene abierto esta pestaña
      // (la ruta exacta de `fetch` no recibe el peer de la conexión). La defensa real es del servidor
      // y ya está en `trashOne`: un chat abierto (agente vivo o sesión cargada) no se mueve.
      if (id === current) { failed.push({ id, reason: 'es el chat en el que estás' }); continue; }
      try { done.push(await trashOne(p, group, id)); } catch (error) { failed.push({ id, reason: error.message }); }
    }
    return { trashed: done, failed };
  }

  /**
   * Id suelto (`{ sessionId }` o `{ id }`) contra el mismo camino que el bulk: valida un solo id y
   * delega en `trash` con lista de uno. No cambia `trash`/`restore`/`purge` ni su validación.
   */
  async function trashOneById(id, { current } = {}) {
    const single = typeof id === 'string' ? id.trim() : '';
    if (!ID_PATTERN.test(single)) throw Object.assign(new Error('lista de chats inválida'), { status: 400 });
    return trash([single], { current });
  }

  async function restore(ids) {
    const p = persist();
    const done = [];
    const failed = [];
    for (const id of validIds(ids)) {
      const dir = path.join(trashRoot, id);
      const manifest = await readManifest(dir);
      if (!manifest || manifest.rootId !== id) { failed.push({ id, reason: 'no está en la papelera' }); continue; }
      const items = (manifest.items ?? []).map((item) => ({ ...item, src: path.join(dir, 'items', String(item.to)) }));
      // El manifest es un archivo en disco: `to` sólo puede ser el índice con que lo escribimos y el
      // origen tiene que quedar dentro de esta entrada de la papelera (`to: "../.."` movía otra cosa).
      const invalid = items.find((item) => !/^(0|[1-9][0-9]{0,5})$/u.test(String(item.to)) || !inside(dir, item.src));
      if (invalid) { failed.push({ id, reason: 'el manifest de la papelera no es válido' }); continue; }
      const blocked = items.find((item) => !inside(p.root, item.from) || fs.existsSync(item.from));
      if (blocked) { failed.push({ id, reason: inside(p.root, blocked.from) ? 'ya existe un chat en su lugar' : 'su ruta original está fuera de la carpeta de chats' }); continue; }
      // Si falta una carpeta de la entrada, restaurar sólo una parte y borrar la papelera perdería el
      // resto: se aborta sin tocar nada.
      const missing = items.find((item) => !fs.existsSync(item.src));
      if (missing) { failed.push({ id, reason: 'falta una carpeta en la papelera: no se restauró nada' }); continue; }
      const back = [];
      try {
        for (const item of items) {
          await fs.promises.mkdir(path.dirname(item.from), { recursive: true });
          fs.renameSync(item.src, item.from);
          back.push(item);
        }
      } catch (error) {
        for (const item of back.reverse()) { try { fs.renameSync(item.from, item.src); } catch { /* */ } }
        failed.push({ id, reason: error.message });
        continue;
      }
      const listed = manifest.wasArchived || await unarchive(id).then(() => true, () => false);
      await fs.promises.rm(dir, { recursive: true, force: true });
      done.push({ id, sessions: back.length, ...(listed ? {} : { warning: `Se restauró, pero sigue archivado: recupéralo con /archive restore ${id}.` }) });
    }
    return { restored: done, failed };
  }

  async function purge(ids) {
    const done = [];
    const failed = [];
    for (const id of validIds(ids)) {
      const dir = path.join(trashRoot, id);
      const manifest = await readManifest(dir);
      if (!manifest || manifest.rootId !== id) { failed.push({ id, reason: 'no está en la papelera' }); continue; }
      try {
        await fs.promises.rm(dir, { recursive: true, force: true });
      } catch (error) { failed.push({ id, reason: error.message }); continue; }
      // La papelera ya no existe: si el registro falla, se avisa, pero el borrado ocurrió y decirlo
      // como fallo mandaba a reintentar algo que ya no está.
      const sessionIds = (manifest.items ?? []).map((item) => item.id);
      for (const sid of sessionIds) await unarchive(sid).catch(() => {});
      let warning;
      try {
        const reg = registry();
        for (const ws of reg?.list?.() ?? []) {
          for (const sid of sessionIds) if ((ws.record?.sessionIds ?? []).includes(sid)) await ws.detachSession?.(sid)?.catch?.(() => {});
        }
      } catch (error) { warning = `Se borró la papelera, pero el registro no se pudo limpiar: ${error.message}`; }
      done.push({ id, ...(warning ? { warning } : {}) });
    }
    return { purged: done, failed };
  }

  async function deleteForever(ids, { current } = {}) {
    const moved = await trash(ids, { current });
    const sessionsById = new Map((moved.trashed || []).map((row) => [row.id, row.sessions]));
    const failed = [...(moved.failed || [])];
    const purged = sessionsById.size ? await purge([...sessionsById.keys()]) : { purged: [], failed: [] };
    for (const row of purged.failed || []) {
      failed.push({ id: row.id, reason: `quedó en la papelera: ${row.reason}`, trashed: true });
    }
    return {
      deleted: (purged.purged || []).map((row) => ({ id: row.id, sessions: sessionsById.get(row.id) ?? 0, ...(row.warning ? { warning: row.warning } : {}) })),
      failed,
    };
  }

  let opTail = Promise.resolve();
  const serialized = (fn) => {
    const run = opTail.then(fn, fn);
    opTail = run.then(() => undefined, () => undefined);
    return run;
  };

  return {
    overview,
    trash: (ids, opts) => serialized(() => trash(ids, opts)),
    trashOneById: (id, opts) => serialized(() => trashOneById(id, opts)),
    restore: (ids) => serialized(() => restore(ids)),
    purge: (ids) => serialized(() => purge(ids)),
    deleteForever: (ids, opts) => serialized(() => deleteForever(ids, opts)),
    trashRoot,
  };
}

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

/**
 * Id suelto del cuerpo (`sessionId` o `id`); `undefined` si no viene. La ruta /trash lo lee además de
 * `ids` para el menú contextual y `/papelera <id>` sin romper el bulk de /espacio.
 */
export function singleTrashId(body) {
  if (!body || typeof body !== 'object') return undefined;
  if (typeof body.sessionId === 'string') return body.sessionId;
  if (typeof body.id === 'string') return body.id;
  return undefined;
}

export function storageRoutes(storage) {
  const wrap = (fn) => async (request) => {
    try { return json(200, await fn(request)); } catch (error) {
      const status = Number.isInteger(error?.status) ? error.status : 500;
      const message = status >= 500 ? 'No se pudo completar la operación.' : error.message;
      return json(status, { error: message });
    }
  };
  const body = async (request) => {
    let parsed;
    try { parsed = JSON.parse(await request.text()); } catch { throw Object.assign(new Error('cuerpo JSON inválido'), { status: 400 }); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw Object.assign(new Error('cuerpo JSON debe ser un objeto'), { status: 400 });
    }
    return parsed;
  };
  return [
    { path: `${STORAGE_BASE}/overview`, methods: ['GET'], requestBody: 'buffered', fetch: wrap(() => storage.overview()) },
    { path: `${STORAGE_BASE}/trash`, methods: ['POST'], requestBody: 'buffered', fetch: wrap(async (r) => { const b = await body(r); const current = typeof b.current === 'string' ? b.current : undefined; if (b.ids !== undefined) return storage.trash(b.ids, { current }); const single = singleTrashId(b); if (single !== undefined) return storage.trashOneById(single, { current }); return storage.trash(b.ids, { current }); }) },
    { path: `${STORAGE_BASE}/restore`, methods: ['POST'], requestBody: 'buffered', fetch: wrap(async (r) => storage.restore((await body(r)).ids)) },
    { path: `${STORAGE_BASE}/purge`, methods: ['POST'], requestBody: 'buffered', fetch: wrap(async (r) => storage.purge((await body(r)).ids)) },
    { path: `${STORAGE_BASE}/delete`, methods: ['POST'], requestBody: 'buffered', fetch: wrap(async (r) => { const b = await body(r); const current = typeof b.current === 'string' ? b.current : undefined; const ids = b.ids !== undefined ? b.ids : singleTrashId(b) !== undefined ? [singleTrashId(b)] : b.ids; return storage.deleteForever(ids, { current }); }) },
  ];
}

/** Monta las rutas cuando hay conexión y almacenamiento de chats. */
export function registerStorage(ctx, { home }) {
  if (typeof ctx.inject !== 'function') return;
  ctx.inject(['connection', 'sessionPersistence'], (sctx) => {
    if (typeof sctx.connection?.fetch?.register !== 'function') return;
    const safeGet = (name) => () => { try { return sctx.get?.(name); } catch { return undefined; } };
    // Abierto = agente vivo o sesión cargada en el store (las dos sostienen el bloqueo de escritura).
    const agents = safeGet('agents');
    const sessions = safeGet('sessions');
    const open = { get: (id) => agents()?.get?.(id) || sessions()?.get?.(id) };
    const storage = createStorage({ persistence: () => sctx.sessionPersistence, sessions: () => open, registry: safeGet('workspaceRegistry'), sessionQuery: safeGet('sessionQuery'), home });
    for (const route of storageRoutes(storage)) sctx.effect(() => sctx.connection.fetch.register(route));
  });
}
