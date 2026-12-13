import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, rename, unlink, rmdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { BRIDGE_FLASH_PRESET } from '../../dsh-subagent-routing/lib/bridge-model-contract.js';
import { DEFAULT_BASE, resolveDshBase } from './base-url.mjs';

const normalize = (value) => path.resolve(String(value)).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
const validId = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{1,160}$/u.test(value);
const renameRetryDelays = [25, 50, 100, 200];
const retryableRenameCodes = new Set(['EPERM', 'EACCES', 'EBUSY']);

/** @typedef {{ stateDir?: string, env?: NodeJS.ProcessEnv, cwd?: string, sleep?: typeof delay, renameFile?: typeof rename, unlinkPendingFile?: typeof unlink }} SessionAffinityOptions */
/** @typedef {{ projectCwd: string, client: ReturnType<import('./dsh-client.mjs').createDshClient>, explicitId?: string, newSession?: boolean, legacyId?: string, agentPreset?: string }} SessionAffinityResolveOptions */

export function sessionIdFromHandoff(content) {
  if (typeof content !== 'string') return undefined;
  const header = content.split(/^##\s/mu, 1)[0];
  if (!/^# Contexto de DSH\s*$/mu.test(header)) return undefined;
  const matches = [...header.matchAll(/^\s*- Sesión de DSH: ([A-Za-z0-9_-]{1,160})\s*$/gmu)];
  return matches.length === 1 ? matches[0][1] : undefined;
}

/** @param {SessionAffinityOptions} [options] */
export function createSessionAffinity({ stateDir, env = process.env, cwd = process.cwd(), sleep = delay, renameFile = rename, unlinkPendingFile = unlink } = {}) {
  const dir = stateDir ?? env.DSH_BRIDGE_STATE_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '.state');
  // Misma base que el cliente: si no hay DSH_WEB_URL, el puerto de la instancia viva.
  const origin = (() => { try { return new URL(resolveDshBase({ env })).origin; } catch { return DEFAULT_BASE; } })();
  // La clave ya NO lleva el origen: un relanzamiento en otro puerto abandonaba el chat fijado.
  const keyFor = (projectCwd) => createHash('sha256').update(normalize(projectCwd)).digest('hex');
  /** Clave anterior (proyecto + origen): solo se usa para migrar lo que ya estaba guardado. */
  const legacyKeyFor = (projectCwd) => createHash('sha256').update(`${origin}\n${normalize(projectCwd)}`).digest('hex');
  const pendingPath = (projectCwd) => path.join(dir, `${keyFor(projectCwd)}.pending.json`);
  const record = (projectCwd, sessionId) => ({ version: 1, origin, cwd: normalize(projectCwd), sessionId });
  async function readPending(projectCwd) {
    try {
      const data = JSON.parse(await readFile(pendingPath(projectCwd), 'utf8'));
      if (data?.version !== 1 || data.kind !== 'session-create' || data.cwd !== normalize(projectCwd) || data.origin !== origin || !validId(data.sessionId) || !validId(data.workspaceId)) throw new Error('La intención de creación del chat está dañada o no corresponde al proyecto; no se creó otro chat.');
      if (data.agentPreset !== undefined && data.agentPreset !== BRIDGE_FLASH_PRESET) throw new Error('La intención pendiente contiene un preset no admitido; no se creó otro chat.');
      return data;
    } catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
  }
  /**
   * Registro de afinidad del proyecto. Devuelve `{ sessionId, originChanged, legacy }` o undefined.
   * Un registro guardado bajo otro puerto NO es un registro dañado: el chat sigue siendo el mismo, y
   * `originChanged` deja que quien llama lo diga en vez de abrir una raíz nueva en silencio.
   */
  async function readUnlocked(projectCwd) {
    const read = async (key) => {
      try { return JSON.parse(await readFile(path.join(dir, `${key}.json`), 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return undefined; throw error; }
    };
    let data = await read(keyFor(projectCwd));
    let legacy = false;
    if (data === undefined) {
      // Sin registro con la clave nueva: puede ser un archivo anterior al cambio de clave.
      data = await read(legacyKeyFor(projectCwd));
      legacy = data !== undefined;
    }
    if (data === undefined) return undefined;
    if (data?.version !== 1 || data.cwd !== normalize(projectCwd) || !validId(data.sessionId)) throw new Error('El registro de afinidad del chat está dañado o no corresponde al proyecto.');
    return { sessionId: data.sessionId, originChanged: data.origin !== origin, legacy };
  }
  async function saveRecord(projectCwd, suffix, data) {
    await mkdir(dir, { recursive: true });
    const target = path.join(dir, `${keyFor(projectCwd)}${suffix}.json`);
    const temp = `${target}.${process.pid}.${randomUUID()}.tmp`;
    try {
      await writeFile(temp, JSON.stringify(data), { encoding: 'utf8', mode: 0o600, flag: 'wx', flush: true });
      // Windows can briefly deny replacement while another reader or scanner
      // holds the destination. Retry this same private temp; never unlink the
      // valid target to make replacement succeed.
      for (let attempt = 0; ; attempt++) {
        try { await renameFile(temp, target); break; }
        catch (error) {
          if (!retryableRenameCodes.has(error.code) || attempt >= renameRetryDelays.length) throw error;
          await sleep(renameRetryDelays[attempt]);
        }
      }
    } finally { await unlink(temp).catch((error) => { if (error.code !== 'ENOENT') throw error; }); }
  }
  async function save(projectCwd, sessionId) {
    if (!validId(sessionId)) throw new Error('DSH devolvió un id de chat inválido.');
    return saveRecord(projectCwd, '', record(projectCwd, sessionId));
  }
  const pendingConflict = (pending) => new Error(`Hay una creación pendiente para el chat ${pending.sessionId}. Retoma resolve sin newSession y con explicitId=${pending.sessionId} si la configuración elige otro chat; no se creó otra raíz.`);
  async function clearPending(projectCwd, expected) {
    const current = await readPending(projectCwd);
    if (current?.sessionId !== expected.sessionId || current.workspaceId !== expected.workspaceId) throw new Error('Cambió la intención pendiente; no se eliminó su registro.');
    await unlinkPendingFile(pendingPath(projectCwd));
  }
  async function isAlive(pid) {
    try { process.kill(pid, 0); return true; }
    catch (error) { return error.code !== 'ESRCH'; }
  }
  async function recoverDeadOwner(lock, observed) {
    const guard = `${lock}.recovery`;
    try { await mkdir(guard); }
    catch (error) { if (error.code === 'EEXIST') return false; throw error; }
    try {
      let latest;
      try { latest = JSON.parse(await readFile(path.join(lock, 'owner.json'), 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return true; return false; }
      if (latest.pid !== observed.pid || latest.nonce !== observed.nonce || await isAlive(latest.pid)) return false;
      await unlink(path.join(lock, 'owner.json'));
      await rmdir(lock);
      return true;
    } finally { await rmdir(guard).catch(() => {}); }
  }
  async function locked(projectCwd, fn) {
    await mkdir(dir, { recursive: true });
    const lock = path.join(dir, `${keyFor(projectCwd)}.lock`);
    const nonce = randomUUID();
    let owned = false;
    for (let attempt = 0; attempt < 300; attempt++) {
      let createdLock = false;
      try {
        await mkdir(lock);
        createdLock = true;
        await writeFile(path.join(lock, 'owner.json'), JSON.stringify({ pid: process.pid, nonce, createdAt: Date.now() }), { encoding: 'utf8', flag: 'wx' });
        owned = true;
        break;
      } catch (error) {
        if (createdLock) {
          await unlink(path.join(lock, 'owner.json')).catch((e) => { if (e.code !== 'ENOENT') throw e; });
          await rmdir(lock);
          throw error;
        }
        if (error.code !== 'EEXIST') throw error;
        try {
          const owner = JSON.parse(await readFile(path.join(lock, 'owner.json'), 'utf8'));
          if (Number.isSafeInteger(owner.pid) && owner.pid > 0 && typeof owner.nonce === 'string') {
            if (!await isAlive(owner.pid) && await recoverDeadOwner(lock, owner)) continue;
          }
        } catch (readError) {
          if (readError.code === 'ENOENT') { /* Creator may still be writing owner metadata. */ }
          else if (readError.code === 'ENOTDIR') throw new Error('El archivo de bloqueo de afinidad tiene un formato inválido.');
          else if (readError instanceof SyntaxError) { /* Do not reclaim an unrecognized lock without its owner. */ }
          else if (readError.code !== 'EEXIST') throw readError;
        }
        await sleep(50);
      }
    }
    if (!owned) throw new Error('Otro proceso sigue resolviendo el chat de DSH; vuelve a intentarlo.');
    try { return await fn(); } finally {
      try {
        const owner = JSON.parse(await readFile(path.join(lock, 'owner.json'), 'utf8'));
        if (owner.pid === process.pid && owner.nonce === nonce) {
          await unlink(path.join(lock, 'owner.json'));
          await rmdir(lock);
        }
      } catch { /* Preserve a lock whose ownership can no longer be proven. */ }
    }
  }
  /** Id del chat fijado para el proyecto (contrato de siempre). */
  const read = async (projectCwd) => (await locked(projectCwd, () => readUnlocked(projectCwd)))?.sessionId;
  /** Detalle del registro: id, si el origen cambió y si venía de la clave heredada. */
  const readDetail = (projectCwd) => locked(projectCwd, () => readUnlocked(projectCwd));
  /** @param {SessionAffinityResolveOptions} options */
  async function resolve({ projectCwd, client, explicitId, newSession = false, legacyId, agentPreset }) {
    if (agentPreset !== undefined && agentPreset !== BRIDGE_FLASH_PRESET) throw new Error('El preset del puente no está admitido.');
    return locked(projectCwd, async () => {
      const hasExplicitId = explicitId !== undefined && explicitId !== null;
      if (newSession && hasExplicitId) throw new Error('No combines newSession con un id explícito.');
      const configuredId = typeof env.DSH_SESSION_ID === 'string' && env.DSH_SESSION_ID ? env.DSH_SESSION_ID : undefined;
      const pending = await readPending(projectCwd);
      if (pending && pending.agentPreset !== agentPreset) throw new Error('El preset solicitado no coincide con la creación pendiente. Retoma con el mismo agent_preset; no se creó otra raíz.');
      if (pending && (newSession || (hasExplicitId ? explicitId !== pending.sessionId : configuredId && configuredId !== pending.sessionId))) throw pendingConflict(pending);
      const stored = pending || explicitId || newSession || configuredId ? undefined : await readUnlocked(projectCwd);
      const current = stored?.sessionId;
      const selected = pending ? undefined : explicitId ?? (newSession ? undefined : configuredId || current || legacyId);
      const sessions = async () => (await client.listSessions()).items ?? [];
      const validateRow = (id, item) => {
        if (!validId(id)) throw new Error('El id de sesión configurado no tiene un formato válido.');
        if (!item) throw new Error(`No existe el chat ${id}; no se creó otro chat.`);
        if (item.origin === 'subagent' || item.header?.origin === 'subagent' || item.delegationDepth > 0 || item.header?.delegationDepth > 0) throw new Error('El destino debe ser un chat de primer nivel.');
        if (!item.cwd || normalize(item.cwd) !== normalize(projectCwd)) throw new Error(`El chat ${id} no pertenece a la carpeta ${projectCwd}.`);
        return id;
      };
      const validate = async (id) => validateRow(id, (await sessions()).find((entry) => entry.sessionId === id));
      const verifyPreset = async (id, workspaceId) => {
        if (!agentPreset) return;
        // Native explicit-id adoption rejects another effective preset; it does
        // not migrate a conversation. Validate membership before calling it.
        const adopted = await client.createSession(projectCwd, agentPreset, { sessionId: id, ...(workspaceId ? { workspaceId } : {}) });
        if (adopted?.sessionId !== id || adopted.agentPreset !== agentPreset) throw new Error('DSH no confirmó bridge-flash-only en el chat solicitado. No se migró ni se creó otra raíz.');
      };
      if (selected) {
        const id = await validate(selected);
        await verifyPreset(id);
        // `save` escribe con la clave nueva, así que este paso también migra el registro heredado.
        await save(projectCwd, id);
        const fromOtherPort = stored !== undefined && stored.sessionId === id && stored.originChanged === true;
        return { sessionId: id, reused: true, ...(fromOtherPort ? { originChanged: true } : {}), ...(agentPreset ? { agentPreset } : {}) };
      }
      const { workspace } = await client.createWorkspace(projectCwd);
      if (!validId(workspace?.workspaceId) || typeof workspace.path !== 'string' || normalize(workspace.path) !== normalize(projectCwd)) throw new Error('DSH devolvió un proyecto distinto del solicitado.');
      if (pending && workspace.workspaceId !== pending.workspaceId) throw new Error(`Cambió el workspace de la creación pendiente ${pending.sessionId}; no se creó otro chat.`);
      const intent = pending ?? { ...record(projectCwd, `session-${randomUUID()}`), kind: 'session-create', workspaceId: workspace.workspaceId, ...(agentPreset ? { agentPreset } : {}) };
      if (!pending) await saveRecord(projectCwd, '.pending', intent);
      // Explicit-id adoption is native and idempotent. Check any existing row
      // before adoption, then require the actual returned root in this project.
      const existing = (await sessions()).find((entry) => entry.sessionId === intent.sessionId);
      if (existing) validateRow(intent.sessionId, existing);
      const created = await client.createSession(projectCwd, intent.agentPreset, { workspaceId: intent.workspaceId, sessionId: intent.sessionId });
      if (created?.sessionId !== intent.sessionId) throw new Error(`DSH no confirmó el id solicitado ${intent.sessionId}; se conserva la intención pendiente.`);
      if (agentPreset && created.agentPreset !== agentPreset) throw new Error('DSH no confirmó bridge-flash-only; se conserva la intención pendiente y no se envió la tarea.');
      await validate(intent.sessionId);
      await save(projectCwd, intent.sessionId);
      await clearPending(projectCwd, intent);
      return { sessionId: intent.sessionId, workspaceId: intent.workspaceId, reused: Boolean(existing), ...(pending ? { recovered: true } : {}), ...(agentPreset ? { agentPreset } : {}) };
    });
  }
  const pin = (projectCwd, sessionId) => locked(projectCwd, async () => {
    const pending = await readPending(projectCwd);
    if (pending) throw pendingConflict(pending);
    return save(projectCwd, sessionId);
  });
  return { resolve, pin, bind: pin, read, readDetail, stateDir: dir };
}
