// Durable, at-least-once notices. Reading does not acknowledge or consume them.
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { readHistoryCursor } from './history-cursor.mjs';
import { readSubagentCatalog } from './subagent-catalog.mjs';
import { fileURLToPath } from 'node:url';

const normalize = (v) => path.resolve(v).replace(/\\/gu, '/').replace(/\/+$/u, '').toLowerCase();
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
/** @param {unknown} id @returns {id is string} */
const validConsumer = (id) => typeof id === 'string' && id.trim() === id && id.length > 0 && id.length <= 256 && !/\p{C}/u.test(id);
const validPage = (after, limit) => Number.isSafeInteger(after) && after >= 0 && Number.isSafeInteger(limit) && limit >= 1 && limit <= 500;
const attentionKind = "json_extract(n.body,'$.kind') IN ('attention','text-question','question-issued','approval-asked')";
const unacknowledgedNotice = 'NOT EXISTS (SELECT 1 FROM delivery_items ack_i JOIN deliveries ack_d ON ack_d.id=ack_i.delivery_id WHERE ack_i.seq=n.seq AND ack_d.consumer=? AND ack_d.acknowledged=1)';

/** @typedef {{ cwd: string, base?: string, stateDir?: string }} NoticeJournalOptions */
/** @typedef {{ after?: number, limit?: number }} DeliveryPageOptions */
/** @typedef {{ listSessions: ReturnType<import('./dsh-client.mjs').createDshClient>['listSessions'], events: ReturnType<import('./dsh-client.mjs').createDshClient>['events'], call: ReturnType<import('./dsh-client.mjs').createDshClient>['call'] }} MonitorClient */
/** @typedef {{ cwd: string, base?: string, stateDir?: string, pollMs?: number, now?: () => number, isAlive?: (pid: number) => boolean }} InspectWatcherOptions */
/** @typedef {{ cwd: string, base?: string, stateDir?: string, nonce?: string }} StopWatcherOptions */
/** @typedef {{ cwd: string, base?: string, stateDir?: string, pollMs?: number, createClient?: (options: { base: string }) => ReturnType<import('./dsh-client.mjs').createDshClient>, createRemote?: (client: ReturnType<import('./dsh-client.mjs').createDshClient>) => import('./remote-interactions.mjs').RemoteInteractions, createJournal?: typeof createNoticeJournal, createMonitor?: typeof createNotificationMonitor, setIntervalImpl?: typeof setInterval, clearIntervalImpl?: typeof clearInterval, now?: () => string, isAlive?: (pid: number) => boolean, recoverDeadOwner?: boolean }} StartWatcherOptions */
/** @typedef {{ cwd: string, base?: string, pollMs?: number, client: MonitorClient, remote?: import('./remote-interactions.mjs').RemoteInteractions, journal: ReturnType<typeof createNoticeJournal>, inspectModels?: (events: object[], sessionId: string) => object[] }} NotificationMonitorOptions */

// SQLite's DDL below declares bodies as TEXT and seq/count results as INTEGER.
// Node's generic SQL row type is a wider scalar union, so narrow these schema-bound columns here.
/** @param {string | number | bigint | null | NodeJS.NonSharedUint8Array} value @returns {string} */
const sqliteText = (value) => /** @type {string} */ (value);
/** @param {string | number | bigint | null | NodeJS.NonSharedUint8Array} value @returns {number} */
const sqliteNumber = (value) => /** @type {number} */ (value);

/** @param {NoticeJournalOptions} options */
export function createNoticeJournal({ cwd, base = 'http://127.0.0.1:3080', stateDir }) {
  const dir = stateDir ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../.state');
  mkdirSync(dir, { recursive: true });
  const key = createHash('sha256').update(`${new URL(base).origin}\n${normalize(cwd)}`).digest('hex');
  const db = new DatabaseSync(path.join(dir, `notices-${key}.sqlite`));
  db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS notices (seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS cursors (session TEXT PRIMARY KEY, seq INTEGER NOT NULL);');
  db.exec('CREATE TABLE IF NOT EXISTS models (session TEXT PRIMARY KEY, body TEXT NOT NULL)');
  db.exec('CREATE TABLE IF NOT EXISTS questions (session TEXT NOT NULL, callId TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(session,callId))');
  db.exec('CREATE TABLE IF NOT EXISTS deliveries (id TEXT PRIMARY KEY, consumer TEXT NOT NULL, before_seq INTEGER NOT NULL, cursor INTEGER NOT NULL, acknowledged INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL); CREATE INDEX IF NOT EXISTS deliveries_consumer_pending ON deliveries(consumer,acknowledged,created_at); CREATE TABLE IF NOT EXISTS delivery_items (delivery_id TEXT NOT NULL, seq INTEGER NOT NULL, PRIMARY KEY(delivery_id,seq)); CREATE INDEX IF NOT EXISTS delivery_items_seq ON delivery_items(seq)');
  // Serialize migration with other observers opening the same durable journal.
  // Existing deliveries remain chronological; no history or receipt is reset.
  db.exec('BEGIN IMMEDIATE');
  try {
    if (!db.prepare('PRAGMA table_info(deliveries)').all().some((column) => column.name === 'channel')) db.exec("ALTER TABLE deliveries ADD COLUMN channel TEXT NOT NULL DEFAULT 'normal'");
    db.exec('CREATE INDEX IF NOT EXISTS deliveries_consumer_channel_pending ON deliveries(consumer,channel,acknowledged)');
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); db.close(); throw error; }
  const acknowledgedCursor = (consumerId) => {
    const first = db.prepare('SELECT n.seq FROM notices n WHERE NOT EXISTS (SELECT 1 FROM delivery_items i JOIN deliveries d ON d.id=i.delivery_id WHERE i.seq=n.seq AND d.consumer=? AND d.acknowledged=1) ORDER BY n.seq LIMIT 1').get(consumerId)?.seq;
    if (first === undefined) return sqliteNumber(db.prepare('SELECT MAX(seq) AS seq FROM notices').get().seq ?? 0);
    return sqliteNumber(db.prepare('SELECT MAX(seq) AS seq FROM notices WHERE seq<?').get(first).seq ?? 0);
  };
  const deliveryPage = (row, replayed) => {
    const rows = db.prepare(`SELECT n.seq,n.body FROM delivery_items i JOIN notices n ON n.seq=i.seq WHERE i.delivery_id=? AND ${unacknowledgedNotice} ORDER BY n.seq`).all(row.id, row.consumer);
    const items = rows.map((r) => ({ ...JSON.parse(sqliteText(r.body)), seq: sqliteNumber(r.seq), ...(row.channel === 'attention' ? { requiresStateCheck: true } : {}) }));
    const hasMore = Boolean(db.prepare(`SELECT 1 FROM notices n WHERE n.seq>? AND ${unacknowledgedNotice}${row.channel === 'attention' ? ` AND ${attentionKind}` : ''} LIMIT 1`).get(row.cursor, row.consumer));
    return { items, cursor: row.cursor, hasMore, deliveryId: row.id, consumerId: row.consumer, replayed };
  };
  return {
    append(notice) {
      // A long-running observer sees the same native pending form repeatedly.
      // Avoid writing SQLite's sequence/WAL again for an already stored notice.
      if (db.prepare('SELECT 1 FROM notices WHERE id=?').get(notice.id)) return undefined;
      const record = { ...notice, at: notice.at ?? new Date().toISOString() };
      const inserted = db.prepare('INSERT OR IGNORE INTO notices(id,body) VALUES (?,?)').run(record.id, JSON.stringify(record));
      if (!inserted.changes) return undefined;
      return { ...record, seq: Number(inserted.lastInsertRowid) };
    },
    read(after = 0, limit = 100) {
      if (!validPage(after, limit)) throw new Error('Cursor o límite de avisos inválido.');
      const rows = db.prepare('SELECT seq,body FROM notices WHERE seq>? ORDER BY seq LIMIT ?').all(after, limit);
      const items = rows.map((r) => ({ ...JSON.parse(sqliteText(r.body)), seq: sqliteNumber(r.seq) }));
      const cursor = items.at(-1)?.seq ?? after;
      return { items, cursor, hasMore: Boolean(db.prepare('SELECT 1 FROM notices WHERE seq>? LIMIT 1').get(cursor)) };
    },
    /** @param {string} consumerId @param {DeliveryPageOptions} [options] */
    deliver(consumerId, { after, limit = 100 } = {}) {
      if (!validConsumer(consumerId) || !validPage(after ?? 0, limit)) throw new Error('Consumidor, cursor o límite de entrega inválido.');
      db.exec('BEGIN IMMEDIATE');
      try {
        const unacked = after === undefined
          ? db.prepare(`SELECT * FROM deliveries WHERE consumer=? AND channel='normal' AND acknowledged=0 AND EXISTS (SELECT 1 FROM delivery_items i JOIN notices n ON n.seq=i.seq WHERE i.delivery_id=deliveries.id AND ${unacknowledgedNotice}) ORDER BY rowid LIMIT 1`).get(consumerId, consumerId)
          : db.prepare(`SELECT * FROM deliveries WHERE consumer=? AND channel='normal' AND acknowledged=0 AND cursor>? AND EXISTS (SELECT 1 FROM delivery_items i JOIN notices n ON n.seq=i.seq WHERE i.delivery_id=deliveries.id AND ${unacknowledgedNotice}) ORDER BY rowid LIMIT 1`).get(consumerId, after, consumerId);
        if (unacked) { const page = deliveryPage(unacked, true); db.exec('COMMIT'); return page; }
        const start = Math.max(after ?? 0, acknowledgedCursor(consumerId));
        const rows = db.prepare(`SELECT n.seq,n.body FROM notices n WHERE n.seq>? AND ${unacknowledgedNotice} ORDER BY n.seq LIMIT ?`).all(start, consumerId, limit);
        if (!rows.length) { db.exec('COMMIT'); return { items: [], cursor: start, hasMore: false, deliveryId: null, consumerId, replayed: false }; }
        const id = randomUUID();
        const cursor = sqliteNumber(rows.at(-1).seq);
        db.prepare('INSERT INTO deliveries(id,consumer,before_seq,cursor,created_at) VALUES (?,?,?,?,?)').run(id, consumerId, start, cursor, new Date().toISOString());
        const insertItem = db.prepare('INSERT INTO delivery_items(delivery_id,seq) VALUES (?,?)');
        for (const row of rows) insertItem.run(id, row.seq);
        const page = deliveryPage({ id, consumer: consumerId, cursor, channel: 'normal' }, false);
        db.exec('COMMIT');
        return page;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    /** @param {string} consumerId @param {{ limit?: number }} [options] */
    deliverAttention(consumerId, { limit = 100 } = {}) {
      if (!validConsumer(consumerId) || !validPage(0, limit) || limit > 100) throw new Error('Consumidor o límite de entrega prioritaria inválido.');
      db.exec('BEGIN IMMEDIATE');
      try {
        const unacked = db.prepare(`SELECT * FROM deliveries WHERE consumer=? AND channel='attention' AND acknowledged=0 AND EXISTS (SELECT 1 FROM delivery_items i JOIN notices n ON n.seq=i.seq WHERE i.delivery_id=deliveries.id AND ${unacknowledgedNotice}) ORDER BY rowid LIMIT 1`).get(consumerId, consumerId);
        if (unacked) { const page = deliveryPage(unacked, true); db.exec('COMMIT'); return page; }
        const rows = db.prepare(`SELECT n.seq FROM notices n WHERE ${attentionKind} AND ${unacknowledgedNotice} ORDER BY n.seq LIMIT ?`).all(consumerId, limit);
        if (!rows.length) { db.exec('COMMIT'); return { items: [], cursor: acknowledgedCursor(consumerId), hasMore: false, deliveryId: null, consumerId, replayed: false }; }
        const id = randomUUID();
        const cursor = sqliteNumber(rows.at(-1).seq);
        db.prepare("INSERT INTO deliveries(id,consumer,before_seq,cursor,created_at,channel) VALUES (?,?,?,?,?,'attention')").run(id, consumerId, acknowledgedCursor(consumerId), cursor, new Date().toISOString());
        const insertItem = db.prepare('INSERT INTO delivery_items(delivery_id,seq) VALUES (?,?)');
        for (const row of rows) insertItem.run(id, row.seq);
        const page = deliveryPage({ id, consumer: consumerId, cursor, channel: 'attention' }, false);
        db.exec('COMMIT');
        return page;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    acknowledge(consumerId, deliveryId) {
      if (!validConsumer(consumerId) || typeof deliveryId !== 'string' || !deliveryId) throw new Error('Acuse de entrega inválido.');
      db.exec('BEGIN IMMEDIATE');
      try {
        const row = db.prepare('SELECT * FROM deliveries WHERE id=? AND consumer=?').get(deliveryId, consumerId);
        if (!row) throw new Error('La entrega no existe para este consumidor.');
        if (!row.acknowledged) db.prepare('UPDATE deliveries SET acknowledged=1 WHERE id=? AND consumer=?').run(deliveryId, consumerId);
        const result = { deliveryId, consumerId, acknowledged: true, alreadyAcknowledged: Boolean(row.acknowledged), cursor: acknowledgedCursor(consumerId) };
        db.exec('COMMIT');
        return result;
      } catch (error) { db.exec('ROLLBACK'); throw error; }
    },
    receipt(consumerId) {
      if (!validConsumer(consumerId)) throw new Error('Consumidor de entrega inválido.');
      const cursor = acknowledgedCursor(consumerId);
      const delivered = sqliteNumber(db.prepare('SELECT COUNT(DISTINCT i.seq) AS count FROM delivery_items i JOIN deliveries d ON d.id=i.delivery_id WHERE d.consumer=?').get(consumerId).count);
      const acknowledged = sqliteNumber(db.prepare('SELECT COUNT(DISTINCT i.seq) AS count FROM delivery_items i JOIN deliveries d ON d.id=i.delivery_id WHERE d.consumer=? AND d.acknowledged=1').get(consumerId).count);
      const pending = sqliteNumber(db.prepare('SELECT COUNT(*) AS count FROM notices n WHERE NOT EXISTS (SELECT 1 FROM delivery_items i JOIN deliveries d ON d.id=i.delivery_id WHERE i.seq=n.seq AND d.consumer=? AND d.acknowledged=1)').get(consumerId).count);
      const unackedDeliveries = sqliteNumber(db.prepare('SELECT COUNT(*) AS count FROM deliveries WHERE consumer=? AND acknowledged=0').get(consumerId).count);
      const rows = db.prepare('SELECT n.seq,n.body FROM notices n WHERE NOT EXISTS (SELECT 1 FROM delivery_items i JOIN deliveries d ON d.id=i.delivery_id WHERE i.seq=n.seq AND d.consumer=? AND d.acknowledged=1) ORDER BY n.seq LIMIT 100').all(consumerId);
      const pendingNotices = rows.map((row) => ({ ...JSON.parse(sqliteText(row.body)), seq: sqliteNumber(row.seq) }));
      return { consumerId, cursor, delivered, acknowledged, pending, pendingNotices, pendingHasMore: pending > pendingNotices.length, unackedDeliveries };
    },
    cursor(sessionId) {
      const value = db.prepare('SELECT seq FROM cursors WHERE session=?').get(sessionId)?.seq;
      return value === undefined ? undefined : sqliteNumber(value);
    },
    advance(sessionId, seq) { db.prepare('INSERT INTO cursors(session,seq) VALUES (?,?) ON CONFLICT(session) DO UPDATE SET seq=MAX(cursors.seq,excluded.seq)').run(sessionId, seq); },
    setModel(sessionId, model) { db.prepare('INSERT INTO models(session,body) VALUES (?,?) ON CONFLICT(session) DO UPDATE SET body=excluded.body').run(sessionId, JSON.stringify(model)); },
    model(sessionId) { const row = db.prepare('SELECT body FROM models WHERE session=?').get(sessionId); return row ? JSON.parse(sqliteText(row.body)) : undefined; },
    rememberQuestion(sessionId, callId, record) { db.prepare('INSERT OR IGNORE INTO questions(session,callId,body) VALUES (?,?,?)').run(sessionId, callId, JSON.stringify(record)); },
    question(sessionId, callId) { const row = db.prepare('SELECT body FROM questions WHERE session=? AND callId=?').get(sessionId, callId); return row ? JSON.parse(sqliteText(row.body)) : undefined; },
    close() { db.close(); },
  };
}

/** @param {MonitorClient} client @param {string} sessionId @param {number | undefined} afterSeq @param {{ kind: string, sessionId: string, parentSessionId?: string, childSessionId?: string, mode?: string }} [address] Read an immutable log cut, stopping at the last durably processed event. */
/** @param {MonitorClient} client @param {string} sessionId @param {number | undefined} afterSeq @param {import('./dsh-client.mjs').NativeAddress} [address] */
export async function readNewEvents(client, sessionId, afterSeq, address = { kind: 'session', sessionId }) {
  const throughSeq = await readHistoryCursor((method, args) => client.call(method, args), address);
  if (throughSeq === afterSeq) return { events: [], throughSeq };
  if (afterSeq !== undefined && throughSeq < afterSeq) throw new Error('El historial retrocedió; se requiere revisar la sesión.');
  const events = new Map();
  let beforeSeq;
  for (;;) {
    const page = await client.call('session/page', { request: { address, throughSeq, maxMessages: 200, ...(beforeSeq === undefined ? {} : { beforeSeq }) } });
    const batch = (page.records ?? []).filter((r) => r?.type === 'event').map((r) => r.event);
    for (const e of batch) if (afterSeq === undefined || e.seq > afterSeq) events.set(e.seq, e);
    // First observation reports the latest state, not years of historical alerts.
    if (!page.hasMore || afterSeq === undefined || batch.some((e) => e.seq <= afterSeq)) break;
    const oldest = Math.min(...batch.map((e) => e.seq));
    if (!Number.isSafeInteger(oldest) || oldest < 0 || (beforeSeq !== undefined && oldest >= beforeSeq)) throw new Error('La paginación del historial no avanzó.');
    beforeSeq = oldest;
  }
  return { events: [...events.values()].sort((a, b) => a.seq - b.seq), throughSeq };
}

const foreignSession = () => Object.assign(new Error('La sesión no pertenece al proyecto observado.'), { code: 'foreign-session' });

/** @param {NotificationMonitorOptions} options */
export function createNotificationMonitor({ client, remote, cwd, journal, pollMs = 2000, inspectModels }) {
  const listeners = new Set();
  const catalogCache = new Map();
  const signatures = new Map();
  const scanned = new Map();
  const earlyInteractions = new Map();
  let scopeRevision = 0;
  let members = new Map();
  let roots = [];
  let scopeErrors = [];
  let refreshPromise;
  let scopePromise;
  let timer;
  let closed = false;
  let health = { connected: false, error: null };
  const emit = (notice) => {
    const stored = journal.append(notice);
    // Un oyente que falla (p. ej., un cliente MCP que cerró su salida) no es un fallo del historial
    // de la sesión: el aviso ya quedó guardado y los demás oyentes lo reciben igual.
    if (stored) for (const fn of listeners) { try { fn(stored); } catch { /* el aviso sigue en el diario */ } }
  };
  const remotePending = () => remote?.list?.() ?? [];
  const pending = () => remotePending().filter((item) => members.has(item.sessionId ?? item.agentId));
  function rootFor(sessionId) {
    const seen = new Set();
    while (members.get(sessionId)?.kind === 'subagent' && !seen.has(sessionId)) { seen.add(sessionId); sessionId = members.get(sessionId).parentSessionId; }
    return sessionId;
  }

  async function discover() {
    const items = (await client.listSessions()).items ?? [];
    const rows = new Map(items.map((row) => [row.sessionId, row]));
    const rootRows = items.filter((s) => typeof s.cwd === 'string' && normalize(s.cwd) === normalize(cwd) && s.origin !== 'subagent' && s.header?.origin !== 'subagent' && !(s.header?.delegationDepth > 0));
    roots = rootRows.map((s) => s.sessionId);
    for (const row of rootRows) signatures.set(row.sessionId, { key: row.updatedAt === undefined ? undefined : String(row.updatedAt), running: row.running !== false });
    const previousMembers = members;
    const next = new Map(roots.map((id) => [id, { kind: 'session', sessionId: id }]));
    const failures = [];
    const uncertainParents = new Set();
    const completeParents = new Set();
    const retainKnownBranch = (parent) => {
      // Only retain descendants whose membership in this still-present root
      // was proved in an earlier pass. A native pending form remains required
      // for responding; failure does not grant membership to unknown IDs.
      const pendingParents = [parent];
      const seen = new Set();
      while (pendingParents.length) {
        const id = pendingParents.shift();
        if (seen.has(id)) continue;
        seen.add(id);
        for (const [childId, address] of previousMembers) {
          if (address.kind !== 'subagent' || address.parentSessionId !== id) continue;
          if (!next.has(childId)) next.set(childId, address);
          // A successfully refreshed branch outranks its old descendants,
          // including a child now proved to be a leaf or moved elsewhere.
          if (next.get(childId).parentSessionId === id && !completeParents.has(childId)) pendingParents.push(childId);
        }
      }
    };
    const queue = [...roots];
    if (typeof client.call === 'function') {
      while (queue.length) {
        const batch = queue.splice(0, 4);
        const results = await Promise.allSettled(batch.map(async (id) => {
          const signature = signatures.get(id);
          const cached = catalogCache.get(id);
          if (!signature?.running && signature?.key !== undefined && cached?.key === signature.key) return cached.value;
          const value = await readSubagentCatalog(client, id, rows);
          catalogCache.set(id, { key: signature?.key, value });
          return value;
        }));
        for (const [index, result] of results.entries()) {
          const parentSessionId = batch[index];
          if (result.status === 'rejected' || !Array.isArray(result.value?.entries)) {
            catalogCache.delete(parentSessionId);
            failures.push({ sessionId: parentSessionId, stage: 'catalog', error: 'No se pudo comprobar el catálogo de subsesiones.' });
            uncertainParents.add(parentSessionId);
            continue;
          }
          let complete = true;
          for (const entry of result.value.entries) {
            if (entry.kind === 'diagnostic') {
              catalogCache.delete(parentSessionId);
              failures.push({ sessionId: entry.id, parentSessionId, stage: 'catalog', reason: entry.reason, error: 'Una subsesión no está disponible para comprobar su estado.' });
              uncertainParents.add(parentSessionId);
              complete = false;
              continue;
            }
            if (entry.kind !== 'child' || typeof entry.id !== 'string' || next.has(entry.id)) continue;
            next.set(entry.id, { kind: 'subagent', parentSessionId, childSessionId: entry.id, mode: entry.mode });
            signatures.set(entry.id, { key: signatures.get(parentSessionId)?.key, running: entry.activity === 'running' || entry.activity === 'unknown' });
            if (entry.hasChildren) queue.push(entry.id);
            else completeParents.add(entry.id);
          }
          if (complete) completeParents.add(parentSessionId);
        }
      }
    }
    for (const id of uncertainParents) retainKnownBranch(id);
    members = next;
    scopeErrors = failures;
    if (!failures.length) scopeRevision += 1;
    for (const [eventId, observed] of earlyInteractions) {
      const sessionId = observed.pending.sessionId ?? observed.pending.agentId;
      if (members.has(sessionId)) {
        emit({ id: `interaction:${eventId}`, kind: 'attention', sessionId, interaction: observed.pending, ...(observed.reason ? { observedState: observed.reason } : {}) });
        if (observed.reason && observed.reason !== 'disconnected') emit({ id: `interaction:${eventId}:${observed.reason}`, kind: 'interaction-retired', sessionId, eventId, reason: observed.reason });
        earlyInteractions.delete(eventId);
      } else if (!failures.length && observed.revision < scopeRevision - 1) {
        // Retain unmatched forms through the next complete catalog pass so a
        // child created during discovery is included. Other projects stay out.
        earlyInteractions.delete(eventId);
      }
    }
  }

  function ingestPending() {
    for (const item of pending()) emit({ id: `interaction:${item.eventId}`, kind: 'attention', sessionId: item.sessionId ?? item.agentId, interaction: item });
  }

  function syncScope() {
    if (scopePromise) return scopePromise;
    scopePromise = (async () => {
      await remote?.connect?.(); await discover(); ingestPending();
      if (scopeErrors.length) health = { ...health, connected: true, complete: false, errors: [...scopeErrors], error: 'Hay catálogos de subsesiones que no se pudieron comprobar.' };
    })().finally(() => { scopePromise = undefined; });
    return scopePromise;
  }

  async function refresh({ scopeReady = false } = {}) {
    if (closed) throw new Error('El vigía está cerrado.');
    if (refreshPromise) return refreshPromise;
    refreshPromise = (async () => {
      try {
        if (!scopeReady) await syncScope();
        health = { connected: true, complete: false, scanning: true, error: null };
        const observedScope = new Map(members);
        const ids = [...observedScope.keys()];
        const failures = [];
        for (let i = 0; i < ids.length && !closed; i += 4) await Promise.all(ids.slice(i, i + 4).map(async (sessionId) => {
          try {
          const signature = signatures.get(sessionId);
          if (!signature?.running && signature?.key !== undefined && scanned.get(sessionId) === signature.key) return;
          const previous = journal.cursor(sessionId);
          const address = /** @type {import('./dsh-client.mjs').NativeAddress} */ (observedScope.get(sessionId));
          const read = await readNewEvents(client, sessionId, previous, address);
          const lastStart = read.events.findLastIndex((e) => e.type === 'turn/start');
          const relevant = previous === undefined && lastStart >= 0 ? read.events.slice(lastStart) : read.events;
          for (const event of relevant) {
            if (event.type === 'tool/call' && event.data?.name === 'ask_user_question' && typeof event.data.callId === 'string') {
              let args;
              try { args = JSON.parse(event.data.arguments); } catch { args = null; }
              if (Array.isArray(args?.questions)) {
                const record = { callId: event.data.callId, questions: args.questions, eventSeq: event.seq };
                journal.rememberQuestion(sessionId, event.data.callId, record);
                emit({ id: `${sessionId}:${event.seq}:asked`, kind: 'question-issued', sessionId, ...record, instruction: 'Consulta pending para el eventId vigente; este callId histórico no permite responder el formulario.' });
              }
            }
            if (event.type === 'tool/result') {
              const result = event.data?.message?.content?.find((block) => block.type === 'tool-result');
              const question = typeof result?.toolCallId === 'string' ? journal.question(sessionId, result.toolCallId) : undefined;
              if (question) emit({ id: `${sessionId}:${event.seq}:question-result`, kind: 'question-result', sessionId, callId: result.toolCallId, result, eventSeq: event.seq });
            }
            if (event.type === 'turn/end') emit({ id: `${sessionId}:${event.seq}:end`, kind: 'turn-ended', sessionId, reason: event.data?.reason, eventSeq: event.seq });
            if (event.type === 'approval/decided') emit({ id: `${sessionId}:${event.seq}:decision`, kind: 'approval-decided', sessionId, decision: event.data, eventSeq: event.seq });
            if (event.type === 'approval/asked') emit({ id: `${sessionId}:${event.seq}:approval`, kind: 'approval-asked', sessionId, request: event.data, eventSeq: event.seq });
            // A question in prose is advisory. It is never treated as a native form.
            if (event.type === 'assistant/message') {
              const source = event.data?.message?.source;
              const expected = journal.model(rootFor(sessionId));
              const actual = typeof source?.provider === 'string' && typeof source?.model === 'string' ? { provider: source.provider, model: source.model } : undefined;
              const kind = !actual ? 'model-unverified' : expected && (actual.provider !== expected.provider || actual.model !== expected.model) ? 'model-deviation' : 'model-step';
              emit({ id: `${sessionId}:${event.seq}:model`, kind, sessionId, actual, expected, eventSeq: event.seq });
              const text = (event.data?.message?.content ?? []).filter((b) => b.type === 'text').map((b) => b.text).join('').trim();
              if (/[?？]\s*$/u.test(text)) emit({ id: `${sessionId}:${event.seq}:question`, kind: 'text-question', sessionId, text, eventSeq: event.seq });
            }
          }
          if (inspectModels) for (const deviation of inspectModels(read.events, sessionId) ?? []) emit(deviation);
          // Persist notices before advancing; a crash can replay but cannot lose them.
          journal.advance(sessionId, read.throughSeq);
          if (signature?.key !== undefined) scanned.set(sessionId, signature.key);
          } catch { failures.push({ sessionId, error: 'No se pudo comprobar el historial de esta sesión.' }); }
        }));
        const scopeChanged = observedScope.size !== members.size || [...observedScope].some(([id, address]) => {
          const current = members.get(id);
          return !current || ['kind', 'sessionId', 'parentSessionId', 'childSessionId', 'mode'].some((key) => current[key] !== address[key]);
        });
        const errors = [...scopeErrors, ...failures, ...(scopeChanged ? [{ stage: 'scope', error: 'El árbol cambió durante la revisión; falta comprobar su alcance actual.' }] : [])];
        health = { connected: true, complete: errors.length === 0, scanning: false, errors, error: errors.length ? 'Hay catálogos o historiales que no se pudieron comprobar.' : null };
      } catch (error) {
        health = { connected: false, error: error?.message ?? 'No se pudo comprobar DSH.' };
        throw error;
      }
    })().finally(() => { refreshPromise = undefined; });
    return refreshPromise;
  }

  const unsubscribe = remote?.subscribe?.((event) => {
    if (closed) return;
    if (event?.type === 'pending' && event.pending?.eventId && !members.has(event.pending.sessionId ?? event.pending.agentId)) {
      earlyInteractions.set(event.pending.eventId, { pending: event.pending, revision: scopeRevision });
    }
    if (event?.type === 'retired' && earlyInteractions.has(event.pending?.eventId)) {
      earlyInteractions.get(event.pending.eventId).reason = event.reason;
    }
    if (event?.type === 'activity' && typeof event.args?.[0] === 'string' && members.has(event.args[0])) {
      const root = rootFor(event.args[0]);
      for (const id of members.keys()) if (rootFor(id) === root) { catalogCache.delete(id); scanned.delete(id); }
    }
    ingestPending();
    if (event?.type === 'retired' && members.has(event.pending?.sessionId) && event.reason !== 'disconnected') {
      emit({ id: `interaction:${event.pending.eventId}:${event.reason}`, kind: 'interaction-retired', sessionId: event.pending.sessionId, eventId: event.pending.eventId, reason: event.reason });
    }
    if (event?.type === 'state') {
      const connected = event.state === 'ready' || event.state === 'barrier';
      health = { ...health, connected, error: connected ? null : 'Se perdió el canal de preguntas; se está reconectando.' };
    }
  });
  return {
    refresh, pending,
    async address(sessionId) {
      if (!members.has(sessionId)) await syncScope();
      const value = members.get(sessionId);
      if (!value) throw foreignSession();
      return { ...value };
    },
    pendingFor: (sessionId) => pending().filter((p) => rootFor(p.sessionId) === rootFor(sessionId)),
    setExpectedModel(sessionId, model) { journal.setModel(rootFor(sessionId), model); },
    expectedModel(sessionId) { return journal.model(rootFor(sessionId)); },
    acknowledge(consumerId, deliveryId) { return journal.acknowledge(consumerId, deliveryId); },
    receipt(consumerId) { return journal.receipt(consumerId); },
    /** @param {{ consumerId?: string, after?: number, limit?: number, waitMs?: number }} [options] */
    async deliver({ consumerId, after, limit = 100, waitMs = 0 } = {}) {
      if (!Number.isSafeInteger(waitMs) || waitMs < 0 || waitMs > 60000) throw new Error('La espera debe estar entre 0 y 60000 ms.');
      const deadline = Date.now() + waitMs;
      do {
        try {
          await syncScope();
          refresh({ scopeReady: true }).catch(() => {});
          await delay(0);
        } catch { health = { connected: false, complete: false, error: 'No se pudo comprobar el canal de DSH.' }; }
        const page = journal.deliver(consumerId, { after, limit });
        const priorityDelivery = journal.deliverAttention(consumerId, { limit: Math.min(limit, 100) });
        const active = pending();
        if (page.items.length || priorityDelivery.items.length || active.length || Date.now() >= deadline) return { ...page, priorityDelivery, pending: active, roots, health: { ...health }, snapshotComplete: false, delivery: 'at-least-once; confirmar cada deliveryId explícitamente para este consumerId; consultar pending antes de responder avisos históricos' };
        await delay(Math.min(pollMs, Math.max(0, deadline - Date.now())));
      } while (!closed);
      throw new Error('El vigía está cerrado.');
    },
    /** @param {{ consumerId?: string, after?: number, limit?: number, waitMs?: number }} [options] */
    async read({ consumerId, after, limit = 100, waitMs = 0 } = {}) {
      if (consumerId !== undefined) return this.deliver({ consumerId, after, limit, waitMs });
      if (after === undefined) after = 0;
      if (!Number.isSafeInteger(waitMs) || waitMs < 0 || waitMs > 60000) throw new Error('La espera debe estar entre 0 y 60000 ms.');
      const deadline = Date.now() + waitMs;
      do {
        try {
          await syncScope();
          // Historic scanning must never delay delivery of a live form.
          refresh({ scopeReady: true }).catch(() => {});
          await delay(0);
        } catch { health = { connected: false, complete: false, error: 'No se pudo comprobar el canal de DSH.' }; }
        const page = journal.read(after, limit);
        if (page.items.length || Date.now() >= deadline) return { ...page, pending: pending(), roots, health: { ...health }, snapshotComplete: false, delivery: 'at-least-once; conservar cursor y deduplicar id' };
        await delay(Math.min(pollMs, Math.max(0, deadline - Date.now())));
      } while (!closed);
      throw new Error('El vigía está cerrado.');
    },
    async respond({ sessionId, eventId, answer }) {
      await syncScope();
      if (!members.has(sessionId)) throw foreignSession();
      const item = pending().find((p) => p.eventId === eventId && (p.sessionId ?? p.agentId) === sessionId);
      if (!item) throw new Error('La pregunta ya no está pendiente; no se envió otra respuesta.');
      return remote.respond({ sessionId, eventId, value: answer });
    },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    start({ waitForHistory = true } = {}) {
      // Cerrado es definitivo: no se vuelve a armar el sondeo sobre un diario ya cerrado.
      if (closed) return Promise.reject(new Error('El vigía está cerrado.'));
      if (!timer) { timer = setInterval(() => { refresh().catch(() => {}); }, pollMs); timer.unref?.(); }
      return waitForHistory ? refresh() : syncScope().then(() => { refresh({ scopeReady: true }).catch(() => {}); });
    },
    health: () => ({ ...health }),
    async close() { closed = true; clearInterval(timer); unsubscribe?.(); await refreshPromise?.catch(() => {}); await remote?.close?.(); journal.close(); },
  };
}
