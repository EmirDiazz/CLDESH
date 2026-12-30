// Ramas de un chat (cliente web): sobre el campo de escritura muestra de qué chat salió este (con un
// botón para volver) y los chats que abrió con start_session, hand_off_to_session o /fork, con su
// estado en vivo, el último aviso y los mensajes que se cruzaron. Solo lee: abrir una rama navega,
// nunca envía ni cancela nada.

// `var`: el host sirve los bundles como scripts clásicos y puede volver a cargar este; una segunda
// declaración léxica impedía ejecutar el módulo nuevo.
var dshWindow = window;

dshWindow.__ModuleLoader__.load({
  id: "dsh-session-tools",
  factory: (require) => {
    const React = require("react");
    let ReactDOM = null;
    try { ReactDOM = require("react-dom"); } catch { /* pruebas sin react-dom */ }
    const h = React.createElement;
    const METHOD = "dsh-session-tools/branches";
    const POLL_MS = 4000;
    // Con la ventana en reposo nadie ve el dock: el sondeo espera casi medio minuto en vez de 4 s, y se
    // vuelve a leer enseguida al volver a la pestaña. Con ramas trabajando no se espacia.
    const HIDDEN_POLL_MS = 30000;
    // Respuestas seguidas sin cambios: el intervalo se duplica hasta el tope (4, 8, 16 → 16 s).
    const IDLE_POLL_MS = 16000;
    const COLLAPSE_KEY = "cldesh-branches-collapsed";

    const KIND_LABELS = { chat: "chat nuevo", fork: "bifurcación", handoff: "traspaso" };
    const STATE_LABELS = { running: "trabajando", idle: "libre", closed: "cerrado" };
    const kindLabel = (kind) => KIND_LABELS[kind] || "rama";
    const stateLabel = (state) => STATE_LABELS[state] || "cerrado";

    /** «hace 3 min» a partir de una fecha ISO; vacío si no hay fecha válida. */
    function formatAgo(iso, now = Date.now()) {
      const at = Date.parse(iso || "");
      if (!Number.isFinite(at)) return "";
      const seconds = Math.max(0, Math.round((now - at) / 1000));
      if (seconds < 45) return "hace un momento";
      const minutes = Math.round(seconds / 60);
      if (minutes < 60) return `hace ${minutes} min`;
      const hours = Math.round(minutes / 60);
      if (hours < 24) return `hace ${hours} h`;
      return `hace ${Math.round(hours / 24)} d`;
    }

    const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

    /** Contadores de una rama en una línea: avisos y mensajes en cada sentido. */
    function exchangeText(row, side = "origin") {
      const parts = [];
      if (row && row.notices > 0) parts.push(plural(row.notices, "aviso", "avisos"));
      const messages = row && row.messages;
      if (messages) {
        // Desde el origen, «enviado» es hacia la rama; desde la rama, hacia el origen.
        const sent = side === "origin" ? messages.to_branch : messages.to_origin;
        const received = side === "origin" ? messages.to_origin : messages.to_branch;
        if (sent > 0) parts.push(plural(sent, "mensaje enviado", "mensajes enviados"));
        if (received > 0) parts.push(plural(received, "mensaje recibido", "mensajes recibidos"));
      }
      return parts.join(" · ");
    }

    /** Lo último que pasó en una rama: aviso de fin de turno o mensaje, lo más reciente. */
    function latestActivity(row, side = "origin") {
      const notice = row && row.last_notice;
      const message = row && row.messages && row.messages.last;
      const noticeAt = notice ? Date.parse(notice.at || "") || 0 : -1;
      const messageAt = message ? Date.parse(message.at || "") || 0 : -1;
      if (message && messageAt > noticeAt) {
        const outgoing = side === "origin" ? message.direction === "to-branch" : message.direction === "to-origin";
        return { label: outgoing ? "Enviaste" : "Te escribió", text: message.preview, at: message.at };
      }
      if (notice) return { label: side === "origin" ? "Último aviso" : "Aviso enviado al origen", text: notice.preview, at: notice.at };
      return null;
    }

    /** Resumen de la cabecera cuando la lista está plegada. */
    function summarize(view, now = Date.now()) {
      const branches = (view && view.branches) || [];
      if (branches.length === 0) return "";
      const running = branches.filter((b) => b.state === "running").length;
      const parts = [running > 0 ? `${running} trabajando` : branches.every((b) => b.state === "closed") ? "todas cerradas" : "ninguna trabajando"];
      let latest = null;
      for (const branch of branches) {
        const activity = latestActivity(branch);
        if (activity && (!latest || (Date.parse(activity.at || "") || 0) > (Date.parse(latest.at || "") || 0))) latest = activity;
      }
      if (latest) {
        const ago = formatAgo(latest.at, now);
        parts.push(`${latest.label.toLowerCase()}${ago ? " " + ago : ""}`);
      }
      return parts.join(" · ");
    }

    function createRpc(getConnection) {
      return async (sessionId, signal) => {
        const rpc = getConnection() && getConnection().rpc;
        if (!rpc || typeof rpc.call !== "function") throw new Error("Sin conexión con CLDESH.");
        const result = await rpc.call("/api", METHOD, { sessionId }, signal);
        if (result && result.ok === true) return result.value;
        const code = (result && result.error && result.error.code) || "";
        const error = new Error((result && result.error && result.error.message) || "No se pudieron leer las ramas.");
        error.code = code;
        throw error;
      };
    }

    /**
     * Estado por chat: la última respuesta, un error y si está cargando. Se refresca al montar, cada
     * POLL_MS mientras la pestaña está visible y cuando cambia la lista de sesiones del host.
     */
    function createStore(call) {
      const views = new Map();
      const listeners = new Set();
      const inflight = new Map();
      const emit = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* ignore */ } } };
      const get = (sessionId) => views.get(sessionId) || { status: "loading", view: null, error: "" };
      // Solo se avisa a los suscriptores si cambió algo: el sondeo cada 4 s (y cada cambio de la lista de
      // sesiones del host) repintaba el dock aunque la respuesta fuera idéntica.
      const signatures = new Map();
      const put = (sessionId, entry) => {
        const signature = entry.status + "|" + entry.error + "|" + JSON.stringify(entry.view);
        if (signatures.get(sessionId) === signature && views.has(sessionId)) return false;
        signatures.set(sessionId, signature);
        views.set(sessionId, entry);
        return true;
      };
      // Cada lectura cuenta si trajo novedades: sin novedades seguidas, el planificador espacia el sondeo.
      const streaks = new Map();
      async function refresh(sessionId) {
        if (!sessionId || inflight.has(sessionId)) return inflight.get(sessionId);
        const hasTimeout = typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function";
        const controller = hasTimeout ? null : new AbortController();
        const timer = controller ? setTimeout(() => controller.abort(), 15000) : null;
        const signal = hasTimeout ? AbortSignal.timeout(15000) : controller.signal;
        const task = (async () => {
          let changed = false;
          try {
            const view = await call(sessionId, signal);
            changed = put(sessionId, { status: "ready", view, error: "" });
          } catch (error) {
            const previous = views.get(sessionId);
            // Un host sin la ruta (servidor anterior) no es un error que la persona pueda resolver acá.
            const missing = /not[-_]?found|unknown[-_ ]method|404/i.test(String((error && error.code) || (error && error.message) || ""));
            changed = put(sessionId, { status: missing ? "unsupported" : "error", view: previous ? previous.view : null, error: (error && error.message) || "No se pudieron leer las ramas." });
          } finally {
            if (timer !== null) clearTimeout(timer);
            inflight.delete(sessionId);
            // Un error sin vista previa también cuenta como novedad: se reintenta al ritmo rápido.
            streaks.set(sessionId, changed || !views.get(sessionId)?.view ? 0 : (streaks.get(sessionId) || 0) + 1);
            if (changed) emit();
          }
        })();
        inflight.set(sessionId, task);
        return task;
      }
      return {
        get,
        refresh,
        /** `true` mientras alguna rama trabaja: lo único que cambia solo cada pocos segundos. */
        active(sessionId) {
          const view = views.get(sessionId)?.view;
          return Boolean(view && Array.isArray(view.branches) && view.branches.some((branch) => branch && branch.state === "running"));
        },
        /**
         * Próximo sondeo según lo que hay: la pestaña visible con alguien trabajando va al ritmo base;
         * visible y quieto se espacia con cada respuesta idéntica; oculta espera HIDDEN_POLL_MS.
         */
        nextDelay(sessionId, visible) {
          if (visible === false) return HIDDEN_POLL_MS;
          if (this.active(sessionId)) return POLL_MS;
          const streak = streaks.get(sessionId) || 0;
          return Math.min(IDLE_POLL_MS, POLL_MS * 2 ** Math.max(0, streak - 1));
        },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        dispose() { listeners.clear(); views.clear(); signatures.clear(); streaks.clear(); },
      };
    }

    function readCollapsed(sessionId) {
      try { return JSON.parse(window.sessionStorage.getItem(COLLAPSE_KEY) || "{}")[sessionId]; } catch { return undefined; }
    }
    function writeCollapsed(sessionId, value) {
      try {
        const all = JSON.parse(window.sessionStorage.getItem(COLLAPSE_KEY) || "{}");
        all[sessionId] = value;
        window.sessionStorage.setItem(COLLAPSE_KEY, JSON.stringify(all));
      } catch { /* sin almacenamiento: el pliegue solo dura mientras la vista está abierta */ }
    }

    function BranchIcon() {
      return h("svg", { width: 16, height: 16, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", focusable: "false" },
        h("circle", { cx: 6, cy: 5, r: 2.2 }), h("circle", { cx: 6, cy: 19, r: 2.2 }), h("circle", { cx: 18, cy: 8, r: 2.2 }),
        h("path", { d: "M6 7.2v9.6M18 10.2c0 4-6 3.2-11.2 7" }));
    }

    /** Marca de estado redonda: aro que gira si trabaja, punto lleno si está libre, aro vacío si está cerrada. */
    function StateGlyph({ state }) {
      return h("span", { "data-cldesh-branch-glyph": state === "running" || state === "idle" ? state : "closed", "aria-hidden": "true" });
    }

    function BranchRow({ branch, onOpen, now }) {
      const activity = latestActivity(branch, "origin");
      const counters = exchangeText(branch, "origin");
      const ago = activity ? formatAgo(activity.at, now) : formatAgo(branch.created_at, now);
      const meta = [kindLabel(branch.kind), stateLabel(branch.state), counters, ago].filter(Boolean).join(" · ");
      return h("li", { "data-cldesh-branch-row": branch.state },
        h(StateGlyph, { state: branch.state }),
        h("div", { "data-cldesh-branch-main": "" },
          h("span", { "data-cldesh-branch-title": "", title: branch.title }, branch.title),
          h("span", { "data-cldesh-branch-meta": "", title: meta }, meta),
          activity
            ? h("span", { "data-cldesh-branch-peek": "", title: activity.text }, `${activity.label}: «${activity.text}»`)
            : h("span", { "data-cldesh-branch-peek": "", "data-empty": "" }, branch.state === "running" ? "Trabajando en su primer turno." : "Todavía no avisó nada.")),
        h("button", { type: "button", "data-cldesh-branch-open": "", onClick: () => onOpen(branch.session_id), "aria-label": `Abrir la rama «${branch.title}»` }, "Abrir"));
    }

    function OriginRow({ origin, onOpen, now }) {
      const activity = latestActivity(origin, "branch");
      const counters = exchangeText(origin, "branch");
      const detail = [counters, activity ? `${activity.label.toLowerCase()} ${formatAgo(activity.at, now)}`.trim() : ""].filter(Boolean).join(" · ");
      return h("div", { "data-cldesh-branch-origin": "" },
        h(BranchIcon),
        h("div", { "data-cldesh-branch-main": "" },
          h("span", { "data-cldesh-branch-title": "", title: origin.title }, `${origin.kind === "handoff" ? "Traspaso" : origin.kind === "chat" ? "Rama" : "Bifurcación"} de «${origin.title}»`),
          detail ? h("span", { "data-cldesh-branch-meta": "", title: detail }, detail) : null),
        h("button", { type: "button", "data-cldesh-branch-open": "", onClick: () => onOpen(origin.session_id), "aria-label": `Volver al chat de origen «${origin.title}»` }, "Ir al origen"));
    }

    /**
     * Abre un chat de primer nivel como lo hace la barra lateral: `uiWorkspace.openSession` cambia la
     * vista (y el espacio de trabajo si hace falta); `sessions.open` solo enlaza la sesión.
     */
    async function openSession(id, getSessions, getWorkspace) {
      const workspace = getWorkspace();
      if (workspace && typeof workspace.openSession === "function") return workspace.openSession(id);
      const sessions = getSessions();
      if (sessions && typeof sessions.open === "function") return sessions.open(id);
      throw new Error("Este host no permite abrir chats desde aquí.");
    }

    // Papelera de chats (/papelera)
    // Sobre /api/dsh-storage (storage.js): overview/trash/restore/purge. Espejo de BranchesDock:
    // cabecera plegable, refresco que se espacia y lista con acciones. Los botones nuevos miden
    // 44 px (táctil) y el foco se ve con el anillo del tema.
    //
    // Puente de id suelto (menú clic derecho): dsh-cldesh-ui no comparte código con este paquete, así
    // que sus ítems «Mover a papelera» y «Eliminar para siempre» despachan `cldesh:trash-one` y
    // `cldesh:delete-one` (CustomEvent en window, detalle { sessionId, title, current }); este paquete
    // los escucha y abre el modal correspondiente. El panel muestra todos los chats (sin límite de
    // vista previa) con búsqueda, orden y selección en lote para mover, restaurar y borrar.
    //
    // /archive list (en dsh-subagent-routing) muestra solo ids: los títulos se cruzan con /espacio
    // o list_sessions.
    const STORAGE_API = "/api/dsh-storage";
    const UNDO_TOAST_MS = 6000;
    const TRASH_PREVIEW_CHATS = 8;
    const TRASH_ONE_EVENT = "cldesh:trash-one";
    const TRASH_ONE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/u;

    /** Id suelto válido (mismo patrón que el servidor) o cadena vacía. */
    function validTrashOneId(id) {
      const value = typeof id === "string" ? id.trim() : "";
      return TRASH_ONE_ID_PATTERN.test(value) ? value : "";
    }

    /** «12,4 MiB»; «≥» si la medida fue parcial (carpeta con muchísimos archivos). */
    function formatBytes(bytes, partial) {
      const n = Number(bytes) || 0;
      if (n < 1024) return `${n} bytes`;
      const units = ["KiB", "MiB", "GiB", "TiB"];
      let value = n;
      let unit = -1;
      while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit += 1; }
      const text = `${value.toFixed(value >= 10 ? 0 : 1).replace(".", ",")} ${units[unit]}`;
      return partial ? `≥ ${text}` : text;
    }

    /** Fecha corta en español («07/11/2026»); vacío si no hay fecha válida. */
    function formatTrashDate(ts) {
      const at = new Date(ts);
      if (!Number.isFinite(at.getTime())) return "";
      return at.toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "numeric" });
    }

    /** Texto para buscar: minúsculas y sin acentos, para «sesion» encuentre «Sesión». */
    function trashSearchText(value) {
      return String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    }

    function trashChatMatches(chat, query) {
      const q = trashSearchText(query).trim();
      if (!q) return true;
      const haystack = trashSearchText([chat.title, chat.workspace, chat.cwd, chat.id].filter(Boolean).join(" "));
      return q.split(/\s+/u).every((word) => haystack.includes(word));
    }

    /** Chats visibles en el panel: filtro por texto y orden (peso, más viejos, más recientes, título). */
    function trashVisibleChats(chats, { query = "", sort = "size" } = {}) {
      const list = (chats || []).filter((chat) => trashChatMatches(chat, query));
      if (sort === "old") list.sort((a, b) => (a.lastActivity || 0) - (b.lastActivity || 0));
      else if (sort === "recent") list.sort((a, b) => (b.lastActivity || 0) - (a.lastActivity || 0));
      else if (sort === "title") list.sort((a, b) => String(a.title || "").localeCompare(String(b.title || ""), "es"));
      else list.sort((a, b) => (b.bytes || 0) - (a.bytes || 0));
      return list;
    }

    /** Entradas de la papelera visibles con el filtro de texto. */
    function trashVisibleEntries(entries, query = "") {
      const list = entries || [];
      const q = trashSearchText(query).trim();
      if (!q) return [...list];
      return list.filter((item) => trashSearchText([item.title, item.cwd, item.id].filter(Boolean).join(" ")).split(/\s+/u).every((word) => trashSearchText([item.title, item.cwd, item.id].filter(Boolean).join(" ")).includes(word)));
    }

    /** Por qué un chat no se puede elegir (vacío si se puede): el actual o uno abierto en DSH. */
    function trashChatBlocked(chat, currentSessionId) {
      if (!chat) return "";
      if (currentSessionId && chat.id === currentSessionId) return "este chat";
      if (chat.open) return "abierto en CLDESH";
      return "";
    }

    /**
     * Palabra que confirma un vaciado/borrado: con un solo chat, su título (o el id si no tiene);
     * con varios, una palabra fija. La comparación de la palabra fija es sin mayúsculas.
     */
    function trashConfirmWord(items, manyWord) {
      const list = items || [];
      if (list.length === 1) return String(list[0].title || "").trim() || String(list[0].id || "");
      return manyWord;
    }

    function trashConfirmReady(typed, expected, manyWord) {
      const value = String(typed || "").trim();
      if (!value || !expected) return false;
      return manyWord && trashSearchText(value) === trashSearchText(expected) && trashSearchText(expected) === trashSearchText(manyWord)
        ? true
        : value === String(expected).trim();
    }

    function storageErrorMessage(body, status) {
      const message = body && typeof body.error === "string" ? body.error.trim() : "";
      return message || `HTTP ${status}`;
    }

    /**
     * Estado global del espacio (overview): una sola lectura compartida. El dock la sondea y el
     * comando /papelera la despliega; `unsupported` (404) oculta el panel sin quejarse, como las
     * ramas en un host anterior.
     */
    function createTrashStore(fetchImpl) {
      let entry = { status: "loading", view: null, error: "" };
      const listeners = new Set();
      let inflight = null;
      const emit = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* ignore */ } } };
      async function refresh() {
        if (inflight) return inflight;
        const task = (async () => {
          try {
            const response = await fetchImpl(`${STORAGE_API}/overview`, { credentials: "same-origin", cache: "no-store" });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) {
              if (response.status === 404) { entry = { status: "unsupported", view: entry.view, error: "" }; }
              else throw new Error(storageErrorMessage(body, response.status));
            } else entry = { status: "ready", view: body, error: "" };
          } catch (error) {
            const missing = /404/.test(String((error && error.message) || ""));
            entry = { status: missing ? "unsupported" : "error", view: entry.view, error: (error && error.message) || "No se pudo medir el espacio." };
          } finally { inflight = null; emit(); }
        })();
        inflight = task;
        return task;
      }
      return {
        get: () => entry,
        refresh,
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        dispose() { listeners.clear(); },
      };
    }

    /** Aviso con Deshacer durante unos segundos: mover a la papelera es reversible. */
    function createUndoToast({ schedule = setTimeout, cancel = clearTimeout } = {}) {
      let current = null;
      let timer = null;
      const listeners = new Set();
      const emit = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* ignore */ } } };
      const clear = () => { if (timer !== null) cancel(timer); timer = null; if (current !== null) { current = null; emit(); } };
      return {
        get: () => current,
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        show(message, onUndo, ms = UNDO_TOAST_MS) {
          if (timer !== null) cancel(timer);
          current = { message, onUndo: typeof onUndo === "function" ? onUndo : null, busy: false };
          timer = schedule(() => { timer = null; if (current !== null) { current = null; emit(); } }, ms);
          emit();
        },
        runUndo() {
          const item = current;
          if (!item || !item.onUndo || item.busy) return Promise.resolve(false);
          item.busy = true;
          emit();
          const settle = () => {
            if (current === item) { item.busy = false; emit(); }
            return true;
          };
          return Promise.resolve().then(() => item.onUndo()).then(settle, settle);
        },
        clear,
      };
    }

    /** Deshacer con reintento sobre lo que el servidor no restauró; el aviso de error reemplaza al anterior. */
    function makeRestoreUndo({ actions, ids, toast, refresh }) {
      let pending = Array.isArray(ids) ? ids.slice() : [];
      const undo = () => Promise.resolve().then(() => actions.restore(pending)).then((result) => {
        try { refresh(); } catch { /* sin lista */ }
        const failed = result && Array.isArray(result.failed) ? result.failed : [];
        if (!failed.length) { toast.clear(); return true; }
        const next = failed.map((item) => item && item.id).filter(Boolean);
        if (next.length) pending = next;
        const reason = (failed[0] && failed[0].reason) || "el servidor lo rechazó";
        toast.show(`No se pudo deshacer: ${reason}. Pulsa Deshacer para reintentar.`, undo, 9000);
        return false;
      }, (error) => {
        toast.show(`No se pudo deshacer: ${(error && error.message) || "error"}. Pulsa Deshacer para reintentar.`, undo, 9000);
        return false;
      });
      return undo;
    }

    /** Llamadas de escritura a la papelera; el servidor valida ids y rechaza chats abiertos. */
    function createTrashActions(fetchImpl) {
      const post = async (pathName, payload) => {
        const response = await fetchImpl(`${STORAGE_API}${pathName}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
        const body = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(storageErrorMessage(body, response.status));
        return body;
      };
      return {
        move: (ids, current) => post("/trash", { ids, ...(current ? { current } : {}) }),
        // Id suelto por el mismo camino que el bulk: el servidor lee `sessionId` además de `ids`
        // y rechaza chats abiertos. El bulk y el purge no cambian.
        trashOneById: (id, current) => {
          const value = validTrashOneId(id);
          if (!value) return Promise.reject(new Error("Falta el id del chat."));
          return post("/trash", { sessionId: value, ...(current ? { current } : {}) });
        },
        restore: (ids) => post("/restore", { ids }),
        purge: (ids) => post("/purge", { ids }),
        // Borrado directo desde la lista de chats: el servidor mueve a la papelera y vacía en una
        // operación; si el vaciado falla, el chat queda en la papelera y el resultado lo dice.
        deleteForever: (ids, current) => post("/delete", { ids, ...(current ? { current } : {}) }),
        deleteOneById: (id, current) => {
          const value = validTrashOneId(id);
          if (!value) return Promise.reject(new Error("Falta el id del chat."));
          return post("/delete", { sessionId: value, ...(current ? { current } : {}) });
        },
      };
    }

    /**
     * Apertura remota del modal de Papelera: el botón del pie y el comando /papelera abren o
     * cierran el modal dedicado fuera del chat.
     */
    function createTrashUi() {
      let open = false;
      const listeners = new Set();
      const emit = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* ignore */ } } };
      return {
        isOpen: () => open,
        open() { if (!open) { open = true; emit(); } },
        close() { if (open) { open = false; emit(); } },
        toggle() { open = !open; emit(); },
        requestOpen() { open = true; emit(); },
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        consume() { const next = open; open = false; return next; },
      };
    }

    const TRASH_FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

    function focusTrashEl(el) {
      if (el && typeof el.focus === "function") {
        try { el.focus({ preventScroll: true }); } catch { el.focus(); }
      }
    }

    function createTrashKeyHandler(onClose, getPanel, shouldIgnore) {
      return function onKeyDown(event) {
        if (!event || (event.nativeEvent && event.nativeEvent.isComposing) || event.isComposing) return;
        if (typeof shouldIgnore === "function" && shouldIgnore()) return;
        if (event.key === "Escape") {
          if (typeof event.preventDefault === "function") event.preventDefault();
          if (typeof event.stopPropagation === "function") event.stopPropagation();
          onClose();
          return;
        }
        if (event.key !== "Tab") return;
        const panel = typeof getPanel === "function" ? getPanel() : null;
        if (!panel || typeof panel.querySelectorAll !== "function") return;
        const items = Array.from(panel.querySelectorAll(TRASH_FOCUSABLE)).filter((el) => !el.closest || !el.closest("[hidden]"));
        if (items.length === 0) {
          if (typeof event.preventDefault === "function") event.preventDefault();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        const current = typeof document !== "undefined" ? document.activeElement : null;
        const inside = current && typeof panel.contains === "function" && panel.contains(current);
        if (event.shiftKey && (current === first || !inside)) {
          if (typeof event.preventDefault === "function") event.preventDefault();
          focusTrashEl(last);
        } else if (!event.shiftKey && (current === last || !inside)) {
          if (typeof event.preventDefault === "function") event.preventDefault();
          focusTrashEl(first);
        }
      };
    }

    function renderTrashPortal(node) {
      return ReactDOM && typeof ReactDOM.createPortal === "function" && typeof document !== "undefined" && document.body
        ? ReactDOM.createPortal(node, document.body)
        : node;
    }

    /**
     * Flujo de id suelto: pide la confirmación reversible una vez por pedido y, tras mover, enseña el
     * aviso con Deshacer de 6 s (restore del id). No toca bulk ni purge: `actions.trashOneById` va por
     * POST /trash con { sessionId } y el servidor rechaza chats abiertos o el chat actual.
     */
    function createTrashOneFlow({ actions, toast, store, getCurrent } = {}) {
      let state = { pending: null, busy: false, error: "", status: "" };
      const listeners = new Set();
      const emit = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* ignore */ } } };
      const set = (patch) => { state = { ...state, ...patch }; emit(); };
      async function confirm() {
        const pending = state.pending;
        if (!pending || state.busy) return false;
        set({ busy: true, error: "", status: "" });
        try {
          const current = pending.current || (typeof getCurrent === "function" ? getCurrent() : "");
          const result = await actions.trashOneById(pending.id, current || undefined);
          const moved = (result && result.trashed) || [];
          const failed = (result && result.failed) || [];
          if (moved.length > 0) {
            const movedId = moved[0].id || pending.id;
            set({ pending: null, status: `Movido a la papelera: «${pending.title || movedId}».` });
            try {
              const refresh = () => { try { store && store.refresh(); } catch { /* sin lista */ } };
              toast.show(`Movido a la papelera: «${pending.title || movedId}».`, makeRestoreUndo({ actions, ids: [movedId], toast, refresh }));
            } catch { /* sin aviso: el estado igual lo dice */ }
            return true;
          }
          const reason = failed.length > 0 ? failed[0].reason : "el servidor no lo movió";
          // El modal queda abierto con el motivo: es el rechazo habitual de un chat abierto.
          set({ error: `No se pudo mover: ${reason}.` });
          return false;
        } catch (error) {
          set({ error: `No se pudo mover: ${(error && error.message) || "error"}.` });
          return false;
        } finally {
          set({ busy: false });
          try { store && store.refresh(); } catch { /* ignore */ }
        }
      }
      return {
        get: () => state,
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        request(id, title, current) {
          const value = validTrashOneId(id);
          if (!value) { set({ pending: null, error: "Falta el id del chat.", status: "" }); return false; }
          set({ pending: { id: value, title: typeof title === "string" ? title : "", current: typeof current === "string" ? current : "" }, error: "", status: "" });
          return true;
        },
        cancel() { if (!state.busy) set({ pending: null, error: "", status: "" }); },
        confirm,
      };
    }

    /** Anfitrión del modal de id suelto: escucha el flujo y pinta la confirmación reversible. */
    function makeTrashOneHost(flow) {
      return function TrashOneHost() {
        const [, force] = React.useState(0);
        React.useEffect(() => flow.subscribe(() => force((n) => n + 1)), [flow]);
        const state = flow.get();
        const pending = state.pending;
        if (!pending) {
          // Id inválido (p. ej. `/papelera sin-id-válido`): el modal avisa en vez de no hacer nada.
          if (!state.error) return null;
          return h(TrashModal, { title: "Mover a la papelera", onClose: () => flow.cancel() },
            h("div", { "data-cldesh-trash-error": "", role: "alert" }, state.error));
        }
        const title = pending.title || "(sin título)";
        return h(TrashModal, { title: "Mover a la papelera", onClose: () => flow.cancel() },
          h("p", { "data-cldesh-trash-modal-text": "" }, `«${title}» sale de las listas y queda en la papelera. Puedes restaurarlo desde aquí. No es definitivo.`),
          h("p", { "data-cldesh-trash-one-id": "" }, `Id: ${pending.id}`),
          state.error ? h("div", { "data-cldesh-trash-error": "", role: "alert" }, state.error) : null,
          state.status ? h("div", { "data-cldesh-trash-status": "", role: "status" }, state.status) : null,
          h("div", { "data-cldesh-trash-modal-actions": "" },
            h("button", { type: "button", "data-cldesh-trash-action": "", "data-danger": "", disabled: state.busy ? true : undefined, onClick: () => { void flow.confirm(); } }, state.busy ? "Moviendo…" : "Mover a la papelera")));
      };
    }

    /** Puente mínimo hacia dsh-cldesh-ui: evento CustomEvent en window con { sessionId, title, current }. */
    function requestTrashOne(win, detail) {
      const target = win && typeof win.dispatchEvent === "function" ? win : typeof window !== "undefined" ? window : null;
      if (!target) return false;
      const { sessionId, id, title, current } = detail || {};
      const value = validTrashOneId(sessionId || id);
      if (!value) return false;
      target.dispatchEvent(new CustomEvent(TRASH_ONE_EVENT, { detail: { sessionId: value, title: typeof title === "string" ? title : "", current: typeof current === "string" ? current : "" } }));
      return true;
    }

    function installTrashOneBridge(win, flow) {
      const target = win && typeof win.addEventListener === "function" ? win : null;
      if (!target) return () => {};
      const onEvent = (event) => {
        const detail = event && event.detail ? event.detail : {};
        flow.request(detail.sessionId || detail.id, detail.title, detail.current);
      };
      target.addEventListener(TRASH_ONE_EVENT, onEvent);
      return () => { try { target.removeEventListener(TRASH_ONE_EVENT, onEvent); } catch { /* ignore */ } };
    }

    /**
     * Flujo de borrado directo de id suelto («Eliminar para siempre» del menú de sesión): espejo del
     * de papelera, pero sin Deshacer. Exige escribir el título (o el id) en el modal, igual que el
     * vaciado de una entrada; el servidor rechaza chats abiertos o el chat actual.
     */
    function createDeleteOneFlow({ actions, store, getCurrent } = {}) {
      let state = { pending: null, busy: false, error: "", status: "" };
      const listeners = new Set();
      const emit = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* ignore */ } } };
      const set = (patch) => { state = { ...state, ...patch }; emit(); };
      async function confirm() {
        const pending = state.pending;
        if (!pending || state.busy) return false;
        set({ busy: true, error: "", status: "" });
        try {
          const current = pending.current || (typeof getCurrent === "function" ? getCurrent() : "");
          const result = await actions.deleteOneById(pending.id, current || undefined);
          const deleted = (result && result.deleted) || [];
          const failed = (result && result.failed) || [];
          if (deleted.length > 0) {
            set({ pending: null, status: `Borrado para siempre: «${pending.title || pending.id}».` });
            return true;
          }
          const reason = failed.length > 0 ? failed[0].reason : "el servidor no lo borró";
          set({ error: `No se pudo borrar: ${reason}.` });
          return false;
        } catch (error) {
          set({ error: `No se pudo borrar: ${(error && error.message) || "error"}.` });
          return false;
        } finally {
          set({ busy: false });
          try { store && store.refresh(); } catch { /* ignore */ }
        }
      }
      return {
        get: () => state,
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        request(id, title, current) {
          const value = validTrashOneId(id);
          if (!value) { set({ pending: null, error: "Falta el id del chat.", status: "" }); return false; }
          set({ pending: { id: value, title: typeof title === "string" ? title : "", current: typeof current === "string" ? current : "" }, error: "", status: "" });
          return true;
        },
        cancel() { if (!state.busy) set({ pending: null, error: "", status: "" }); },
        confirm,
      };
    }

    /** Anfitrión del modal de borrado directo: escribir el título (o el id) arma el botón. */
    function makeDeleteOneHost(flow) {
      return function DeleteOneHost() {
        const [, force] = React.useState(0);
        const [typed, setTyped] = React.useState("");
        const lastIdRef = React.useRef("");
        React.useEffect(() => flow.subscribe(() => force((n) => n + 1)), [flow]);
        const state = flow.get();
        const pending = state.pending;
        const pendingId = pending ? pending.id : "";
        React.useEffect(() => {
          if (pendingId !== lastIdRef.current) {
            lastIdRef.current = pendingId;
            setTyped("");
          }
        }, [pendingId]);
        if (!pending) {
          if (!state.error) return null;
          return h(TrashModal, { title: "Borrar para siempre", onClose: () => flow.cancel() },
            h("div", { "data-cldesh-trash-error": "", role: "alert" }, state.error));
        }
        const title = pending.title || pending.id;
        const ready = trashConfirmReady(typed, title, "");
        return h(TrashModal, { title: "Borrar para siempre", onClose: () => flow.cancel() },
          h("p", { "data-cldesh-trash-modal-text": "" }, `«${pending.title || "(sin título)"}» se borra para siempre, con sus subagentes. No hay vuelta atrás: para dejarlo recuperable, muévelo a la papelera.`),
          h("label", { "data-cldesh-trash-type-label": "" },
            h("span", null, `Escribe «${title}» para confirmar.`),
            h("input", { type: "text", "data-cldesh-trash-type": "", value: typed, autoComplete: "off", spellCheck: false, "aria-label": `Escribe ${title} para confirmar el borrado`, disabled: state.busy ? true : undefined, onChange: (event) => setTyped(event.target.value) })),
          state.error ? h("div", { "data-cldesh-trash-error": "", role: "alert" }, state.error) : null,
          h("div", { "data-cldesh-trash-modal-actions": "" },
            h("button", { type: "button", "data-cldesh-trash-action": "", "data-danger": "", disabled: state.busy || !ready ? true : undefined, onClick: () => { void flow.confirm(); } }, state.busy ? "Borrando…" : "Borrar para siempre")));
      };
    }

    /** Puente del menú de sesión: `cldesh:delete-one` con { sessionId, title, current }. */
    const DELETE_ONE_EVENT = "cldesh:delete-one";
    function requestDeleteOne(win, detail) {
      const target = win && typeof win.dispatchEvent === "function" ? win : typeof window !== "undefined" ? window : null;
      if (!target) return false;
      const { sessionId, id, title, current } = detail || {};
      const value = validTrashOneId(sessionId || id);
      if (!value) return false;
      target.dispatchEvent(new CustomEvent(DELETE_ONE_EVENT, { detail: { sessionId: value, title: typeof title === "string" ? title : "", current: typeof current === "string" ? current : "" } }));
      return true;
    }
    function installDeleteOneBridge(win, flow) {
      const target = win && typeof win.addEventListener === "function" ? win : null;
      if (!target) return () => {};
      const onEvent = (event) => {
        const detail = event && event.detail ? event.detail : {};
        flow.request(detail.sessionId || detail.id, detail.title, detail.current);
      };
      target.addEventListener(DELETE_ONE_EVENT, onEvent);
      return () => { try { target.removeEventListener(DELETE_ONE_EVENT, onEvent); } catch { /* ignore */ } };
    }

    /** Diálogo de confirmación: Esc, clic afuera o botón cierran; atrapa Tab y devuelve el foco. */
    function TrashModal({ title, onClose, children }) {
      const dialogRef = React.useRef(null);
      const firstRef = React.useRef(null);
      const restoreRef = React.useRef(null);
      const titleId = "cldesh-trash-confirm-title";
      React.useEffect(() => {
        if (typeof document !== "undefined") restoreRef.current = document.activeElement;
        focusTrashEl(firstRef.current || dialogRef.current);
        return () => {
          const prev = restoreRef.current;
          restoreRef.current = null;
          if (prev && prev.isConnected !== false) focusTrashEl(prev);
        };
      }, []);
      React.useEffect(() => {
        const onKey = createTrashKeyHandler(onClose, () => dialogRef.current);
        if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
          window.addEventListener("keydown", onKey, true);
        }
        return () => {
          if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
            window.removeEventListener("keydown", onKey, true);
          }
        };
      }, [onClose]);
      return renderTrashPortal(h("div", {
        "data-cldesh-trash-modal-overlay": "confirm",
        onClick: (event) => { if (event.target === event.currentTarget) onClose(); },
      },
      h("div", { "data-cldesh-trash-modal": "", ref: dialogRef, tabIndex: -1, role: "dialog", "aria-modal": "true", "aria-labelledby": titleId },
        h("h2", { id: titleId, "data-cldesh-trash-modal-title": "" }, title),
        children,
        h("div", { "data-cldesh-trash-modal-actions": "" },
          h("button", { type: "button", "data-cldesh-trash-action": "", ref: firstRef, autoFocus: true, onClick: onClose }, "Cancelar")))));
    }

    function TrashChatRow({ chat, now, busy, picked, blocked, onToggle, onMove }) {
      const title = chat.title || "(sin título)";
      const reason = typeof blocked === "string" ? blocked : "";
      const state = reason || (chat.archived ? "archivado" : "");
      const meta = [chat.workspace || "", chat.subagents ? plural(chat.subagents, "subagente", "subagentes") : "", chat.lastActivity ? `usado ${formatAgo(new Date(chat.lastActivity).toISOString(), now)}` : ""].filter(Boolean).join(" · ");
      return h("li", { "data-cldesh-trash-chat-row": "", "data-picked": picked ? "" : undefined, "data-blocked": reason || undefined },
        h("label", { "data-cldesh-trash-pick": "" },
          h("input", {
            type: "checkbox",
            checked: picked ? true : undefined,
            disabled: busy || reason ? true : undefined,
            "data-cldesh-trash-pick-input": "",
            "aria-label": reason ? `«${title}» no se puede elegir: ${reason}` : `Elegir «${title}» para mover a la papelera o borrar`,
            onChange: (event) => { if (typeof onToggle === "function") onToggle(chat, Boolean(event && event.target && event.target.checked)); },
          })),
        h("div", { "data-cldesh-trash-main": "" },
          h("span", { "data-cldesh-trash-row-title": "", title }, title),
          meta || state ? h("span", { "data-cldesh-trash-meta": "", title: [meta, state].filter(Boolean).join(" · ") }, [meta, state].filter(Boolean).join(" · ")) : null),
        h("div", { "data-cldesh-trash-row-actions": "" },
          h("span", { "data-cldesh-trash-size": "" }, formatBytes(chat.bytes)),
          typeof onMove === "function" ? h("button", { type: "button", "data-cldesh-trash-action": "", disabled: busy || reason ? true : undefined, onClick: () => onMove(chat), "aria-label": `Mover «${title}» a la papelera` }, "Mover") : null));
    }

    function TrashEntryRow({ item, busy, picked, onToggle, onRestore, onPurge }) {
      const title = item.title || "(sin título)";
      const date = formatTrashDate(item.trashedAt);
      const meta = [formatBytes(item.bytes), date, plural(item.sessions || 0, "sesión", "sesiones")].filter(Boolean).join(" · ");
      return h("li", { "data-cldesh-trash-entry-row": "", "data-picked": picked ? "" : undefined },
        h("label", { "data-cldesh-trash-pick": "" },
          h("input", {
            type: "checkbox",
            checked: picked ? true : undefined,
            disabled: busy ? true : undefined,
            "data-cldesh-trash-pick-input": "",
            "aria-label": `Elegir «${title}» para restaurar o borrar`,
            onChange: (event) => { if (typeof onToggle === "function") onToggle(item, Boolean(event && event.target && event.target.checked)); },
          })),
        h("div", { "data-cldesh-trash-main": "" },
          h("span", { "data-cldesh-trash-row-title": "", title }, title),
          h("span", { "data-cldesh-trash-meta": "", title: meta }, meta)),
        h("div", { "data-cldesh-trash-row-actions": "" },
          h("button", { type: "button", "data-cldesh-trash-action": "", disabled: busy ? true : undefined, onClick: () => onRestore(item), "aria-label": `Restaurar «${title}» de la papelera` }, "Restaurar"),
          h("button", { type: "button", "data-cldesh-trash-action": "", "data-danger": "", disabled: busy ? true : undefined, onClick: () => onPurge(item), "aria-label": `Borrar para siempre «${title}»` }, "Borrar para siempre")));
    }

    function UndoToast({ toast }) {
      const [, force] = React.useState(0);
      React.useEffect(() => toast.subscribe(() => force((n) => n + 1)), [toast]);
      const current = toast.get();
      if (!current) return null;
      return h("div", { "data-cldesh-undo-toast": "", role: "status" },
        h("span", null, current.message),
        current.onUndo ? h("button", {
          type: "button", "data-cldesh-trash-action": "", disabled: current.busy ? true : undefined,
          "aria-busy": current.busy ? "true" : undefined, onClick: () => toast.runUndo()
        }, current.busy ? "Deshaciendo…" : "Deshacer") : null,
        h("button", { type: "button", "data-cldesh-trash-action": "", "aria-label": "Cerrar el aviso", onClick: () => toast.clear() }, "Cerrar"));
    }

    function TrashIcon({ size = 16 }) {
      return h("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", focusable: "false" },
        h("path", { d: "M3 6h18" }),
        h("path", { d: "M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" }),
        h("path", { d: "M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" }),
        h("path", { d: "M10 11v6M14 11v6" }));
    }

    /** Botón en el pie de la barra lateral (order: 40), con la misma forma que Subagentes, Proveedores y Rotación. */
    function makeTrashFooterAction(store, ui) {
      return function TrashFooterAction({ wide }) {
        const [, force] = React.useState(0);
        React.useEffect(() => store.subscribe(() => force((n) => n + 1)), [store]);
        React.useEffect(() => ui.subscribe(() => force((n) => n + 1)), [ui]);
        React.useEffect(() => { store.refresh(); }, [store]);
        const entry = store.get();
        if (entry.status === "unsupported") return null;
        const count = Number(entry.view && entry.view.totals && entry.view.totals.trash) || 0;
        const label = "Papelera";
        const accessibleLabel = count > 0 ? `${label} (${count})` : label;
        const open = ui.isOpen();
        const badgeText = count > 99 ? "99+" : String(count);
        return h("div", { style: { boxSizing: "border-box", flex: "none", width: wide ? "100%" : 36, height: wide ? 42 : 36, marginTop: wide ? 8 : 0, display: "flex", alignItems: "center" } },
          h("button", {
            type: "button",
            "data-cldesh-trash-footer-action": "",
            "data-active": open ? "" : undefined,
            title: accessibleLabel,
            "aria-label": accessibleLabel,
            "aria-haspopup": "dialog",
            "aria-expanded": open ? "true" : "false",
            onClick: () => ui.requestOpen(),
            style: {
              appearance: "none",
              cursor: "pointer",
              font: "inherit",
              fontSize: 13,
              boxSizing: "border-box",
              width: wide ? "calc(100% + 4px)" : 36,
              height: wide ? 42 : 36,
              minHeight: wide ? 42 : 36,
              margin: wide ? "0 -2px" : 0,
              padding: wide ? "0 10px 0 8px" : 0,
              border: 0,
              borderRadius: wide ? 12 : 999,
              background: "transparent",
              color: "var(--dsw-alias-label-primary, #222220)",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: wide ? "flex-start" : "center",
              gap: 8,
              overflow: "hidden",
              textAlign: "left",
              position: "relative",
            },
          },
          h(TrashIcon, { size: wide ? 16 : 18 }),
          wide ? h("span", { style: { flex: "1 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, label) : null,
          count > 0 ? h("span", { "data-cldesh-trash-badge": wide ? "wide" : "compact", "aria-hidden": "true" }, badgeText) : null));
      };
    }

    function makeTrashModalHost(store, toast, ui, actions, { getCurrentSession = () => "", hasBlockingDialog = () => false } = {}) {
      return function TrashModalHost() {
        const [, force] = React.useState(0);
        const [now, setNow] = React.useState(() => Date.now());
        const [modal, setModal] = React.useState(null);
        const [busy, setBusy] = React.useState(false);
        const [status, setStatus] = React.useState("");
        const [typed, setTyped] = React.useState("");
        const [pickedChats, setPickedChats] = React.useState(() => new Set());
        const [pickedTrash, setPickedTrash] = React.useState(() => new Set());
        const [query, setQuery] = React.useState("");
        const [sort, setSort] = React.useState("size");
        const mountedRef = React.useRef(true);
        const panelRef = React.useRef(null);
        const closeBtnRef = React.useRef(null);
        const restoreRef = React.useRef(null);
        React.useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);
        React.useEffect(() => store.subscribe(() => force((n) => n + 1)), [store]);
        React.useEffect(() => ui.subscribe(() => force((n) => n + 1)), [ui]);
        const open = ui.isOpen();
        React.useEffect(() => {
          if (!open) return undefined;
          setNow(Date.now());
          setStatus("");
          setPickedChats(new Set());
          setPickedTrash(new Set());
          setQuery("");
          setSort("size");
          store.refresh();
          if (typeof document !== "undefined") restoreRef.current = document.activeElement;
          focusTrashEl(closeBtnRef.current || panelRef.current);
          return () => {
            setModal(null);
            setTyped("");
            const prev = restoreRef.current;
            restoreRef.current = null;
            if (prev && prev.isConnected !== false) focusTrashEl(prev);
          };
        }, [open, store]);
        React.useEffect(() => {
          if (!open) return undefined;
          const onKey = createTrashKeyHandler(
            () => { if (!busy) ui.close(); },
            () => panelRef.current,
            () => Boolean(modal) || hasBlockingDialog()
          );
          if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
            window.addEventListener("keydown", onKey, true);
          }
          return () => {
            if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
              window.removeEventListener("keydown", onKey, true);
            }
          };
        }, [open, ui, busy, modal, hasBlockingDialog]);
        if (!open) return null;
        const entry = store.get();
        const view = entry.view;
        const sessionId = typeof getCurrentSession === "function" ? getCurrentSession() : "";
        const allChats = (view && view.chats) || [];
        const chats = trashVisibleChats(allChats, { query, sort });
        const pickableChats = chats.filter((chat) => !trashChatBlocked(chat, sessionId));
        const trashAll = (view && view.trash) || [];
        const trash = trashVisibleEntries(trashAll, query);
        const byId = new Map(allChats.map((chat) => [chat.id, chat]));
        const trashById = new Map(trashAll.map((item) => [item.id, item]));
        const pickedChatIds = [...pickedChats].filter((id) => byId.has(id) && !trashChatBlocked(byId.get(id), sessionId));
        const pickedTrashIds = [...pickedTrash].filter((id) => trashById.has(id));
        const pickedChatBytes = pickedChatIds.reduce((sum, id) => sum + (byId.get(id).bytes || 0), 0);
        const pickedTrashBytes = pickedTrashIds.reduce((sum, id) => sum + (trashById.get(id).bytes || 0), 0);
        const allPickableChats = allChats.filter((chat) => !trashChatBlocked(chat, sessionId));
        const toggleIn = (setter) => (item, checked) => setter((prev) => { const next = new Set(prev); if (checked) next.add(item.id); else next.delete(item.id); return next; });
        const toggleChat = toggleIn(setPickedChats);
        const toggleTrash = toggleIn(setPickedTrash);
        const toggleAllVisibleChats = () => {
          const visible = pickableChats;
          const allOn = visible.length > 0 && visible.every((chat) => pickedChats.has(chat.id));
          setPickedChats((prev) => { const next = new Set(prev); for (const chat of visible) { if (allOn) next.delete(chat.id); else next.add(chat.id); } return next; });
        };
        const toggleAllTrash = () => {
          const allOn = trash.length > 0 && trash.every((item) => pickedTrash.has(item.id));
          setPickedTrash((prev) => { const next = new Set(prev); for (const item of trash) { if (allOn) next.delete(item.id); else next.add(item.id); } return next; });
        };
        const refresh = () => { store.refresh(); };
        const closeModal = () => { if (!busy) ui.close(); };
        const describe = (result, okVerb, key) => {
          const ok = (result[key] || []).length;
          const failed = result.failed || [];
          const titles = new Map([...((view && view.chats) || []), ...trash].map((c) => [c.id, c.title]));
          const lines = [ok ? okVerb(ok) : null, ...failed.map((f) => `No: ${titles.get(f.id) || f.id} (${f.reason})`)].filter(Boolean);
          return lines.join(" · ") || "Nada que hacer.";
        };
        const moveChats = async (ids, label) => {
          if (!ids.length || busy) return;
          setBusy(true); setStatus("");
          try {
            const result = await actions.move(ids, sessionId || undefined);
            if (mountedRef.current) {
              setModal(null);
              setPickedChats(new Set());
              const moved = (result.trashed || []).map((row) => row.id);
              setStatus(describe(result, (n) => `${plural(n, "chat movido", "chats movidos")} a la papelera.`, "trashed"));
              if (moved.length > 0) {
                toast.show(label || `Movido a la papelera: ${plural(moved.length, "chat", "chats")}.`, makeRestoreUndo({ actions, ids: moved, toast, refresh }));
              }
            }
          } catch (error) {
            if (mountedRef.current) setStatus(`No se pudo mover: ${(error && error.message) || "error"}.`);
          } finally { if (mountedRef.current) setBusy(false); refresh(); }
        };
        const moveChat = (chat) => moveChats([chat.id], `Movido a la papelera: «${chat.title || chat.id}».`);
        const restoreIds = async (ids) => {
          if (!ids.length || busy) return;
          setBusy(true); setStatus("");
          try {
            const result = await actions.restore(ids);
            if (mountedRef.current) {
              setPickedTrash(new Set());
              setStatus(describe(result, (n) => `${plural(n, "chat restaurado", "chats restaurados")}; si no aparece en la lista, reinicia CLDESH.`, "restored"));
            }
          } catch (error) {
            if (mountedRef.current) setStatus(`No se pudo restaurar: ${(error && error.message) || "error"}.`);
          } finally { if (mountedRef.current) setBusy(false); refresh(); }
        };
        const restoreItem = (item) => restoreIds([item.id]);
        const purgeIds = async (ids) => {
          if (!ids.length || busy) return;
          setBusy(true); setStatus("");
          try {
            const result = await actions.purge(ids);
            if (mountedRef.current) {
              setModal(null); setTyped("");
              setPickedTrash(new Set());
              setStatus(describe(result, (n) => `${plural(n, "chat borrado", "chats borrados")} para siempre.`, "purged"));
            }
          } catch (error) {
            if (mountedRef.current) setStatus(`No se pudo borrar: ${(error && error.message) || "error"}.`);
          } finally { if (mountedRef.current) setBusy(false); refresh(); }
        };
        const deleteChatIds = async (ids) => {
          if (!ids.length || busy) return;
          setBusy(true); setStatus("");
          try {
            const result = await actions.deleteForever(ids, sessionId || undefined);
            if (mountedRef.current) {
              setModal(null); setTyped("");
              setPickedChats(new Set());
              setStatus(describe(result, (n) => `${plural(n, "chat borrado", "chats borrados")} para siempre.`, "deleted"));
            }
          } catch (error) {
            if (mountedRef.current) setStatus(`No se pudo borrar: ${(error && error.message) || "error"}. Si el servidor es anterior, reinicia CLDESH y reintenta.`);
          } finally { if (mountedRef.current) setBusy(false); refresh(); }
        };
        const openPurge = (item) => { setTyped(""); setModal({ kind: "purge", item }); };
        const openPurgeMany = (ids) => { setTyped(""); setModal({ kind: "purgeMany", ids }); };
        const openMove = (chat) => { setTyped(""); setModal({ kind: "move", chat }); };
        const openDeleteChats = (ids, expected) => { setTyped(""); setModal({ kind: "deleteChats", ids, expected }); };
        const purgeManyWord = "borrar";
        const purgeExpected = modal && modal.kind === "purge" ? (modal.item.title || modal.item.id) : modal && modal.kind === "purgeMany" ? purgeManyWord : modal && modal.kind === "deleteChats" ? modal.expected : "";
        let confirmNode = null;
        if (modal && modal.kind === "move") {
          confirmNode = h(TrashModal, { title: "Mover a la papelera", onClose: () => { if (!busy) setModal(null); } },
            h("p", { "data-cldesh-trash-modal-text": "" }, `«${modal.chat.title || "(sin título)"}» sale de las listas y queda en la papelera. Puedes restaurarlo desde aquí. No es definitivo.`),
            h("div", { "data-cldesh-trash-modal-actions": "" },
              h("button", { type: "button", "data-cldesh-trash-action": "", "data-danger": "", disabled: busy ? true : undefined, onClick: () => moveChat(modal.chat) }, busy ? "Moviendo…" : "Mover a la papelera")));
        } else if (modal && (modal.kind === "purge" || modal.kind === "purgeMany")) {
          const ids = modal.kind === "purge" ? [modal.item.id] : modal.ids;
          const many = ids.length !== 1;
          const ready = trashConfirmReady(typed, purgeExpected, many ? purgeManyWord : "");
          confirmNode = h(TrashModal, { title: "Borrar para siempre", onClose: () => { if (!busy) setModal(null); } },
            h("p", { "data-cldesh-trash-modal-text": "" }, modal.kind === "purge"
              ? `«${modal.item.title || "(sin título)"}» se borra para siempre. No hay vuelta.`
              : `Se borran ${plural(ids.length, "chat", "chats")} para siempre. No hay vuelta.`),
            h("label", { "data-cldesh-trash-type-label": "" },
              h("span", null, `Escribe «${purgeExpected}» para confirmar.`),
              h("input", { type: "text", "data-cldesh-trash-type": "", value: typed, autoComplete: "off", spellCheck: false, "aria-label": `Escribe ${purgeExpected} para confirmar`, onChange: (event) => setTyped(event.target.value) })),
            h("div", { "data-cldesh-trash-modal-actions": "" },
              h("button", { type: "button", "data-cldesh-trash-action": "", "data-danger": "", disabled: busy || !ready ? true : undefined, onClick: () => purgeIds(ids) }, busy ? "Borrando…" : "Borrar para siempre")));
        } else if (modal && modal.kind === "deleteChats") {
          const items = modal.ids.map((id) => byId.get(id)).filter(Boolean);
          const bytes = items.reduce((sum, chat) => sum + (chat.bytes || 0), 0);
          const names = items.slice(0, 3).map((chat) => `«${chat.title || chat.id}»`).join(", ");
          const ready = trashConfirmReady(typed, modal.expected, modal.expected === "borrar todo" ? "borrar todo" : "borrar");
          confirmNode = h(TrashModal, { title: "Borrar para siempre", onClose: () => { if (!busy) setModal(null); } },
            h("p", { "data-cldesh-trash-modal-text": "" }, `Se borran ${plural(items.length, "chat", "chats")} (${formatBytes(bytes)}) para siempre, con sus subagentes.${names ? ` ${names}${items.length > 3 ? " y más" : ""}.` : ""} No hay vuelta atrás.`),
            items.length !== modal.ids.length ? h("p", { "data-cldesh-trash-modal-text": "" }, "Los chats que no aparecen ya no están o están abiertos en CLDESH: no se borran.") : null,
            h("label", { "data-cldesh-trash-type-label": "" },
              h("span", null, `Escribe «${modal.expected}» para confirmar.`),
              h("input", { type: "text", "data-cldesh-trash-type": "", value: typed, autoComplete: "off", spellCheck: false, "aria-label": `Escribe ${modal.expected} para confirmar el borrado`, onChange: (event) => setTyped(event.target.value) })),
            h("div", { "data-cldesh-trash-modal-actions": "" },
              h("button", { type: "button", "data-cldesh-trash-action": "", "data-danger": "", disabled: busy || !ready || items.length === 0 ? true : undefined, onClick: () => deleteChatIds(modal.ids) }, busy ? "Borrando…" : "Borrar para siempre")));
        }
        const summaryText = view ? `${plural(view.totals.trash, "chat", "chats")} · ${formatBytes(view.totals.trashBytes)}` : "";
        const titleId = "cldesh-trash-panel-title";
        return h(React.Fragment, null,
          renderTrashPortal(h("div", {
            "data-cldesh-trash-modal-overlay": "panel",
            onClick: (event) => { if (event.target === event.currentTarget) closeModal(); },
          },
          h("div", {
            "data-cldesh-trash-panel": "",
            ref: panelRef,
            tabIndex: -1,
            role: "dialog",
            "aria-modal": "true",
            "aria-labelledby": titleId,
          },
          h("header", { "data-cldesh-trash-panel-head": "" },
            h("div", { "data-cldesh-trash-panel-heading": "" },
              h("h1", { id: titleId, "data-cldesh-trash-panel-title": "" }, "Papelera"),
              summaryText ? h("span", { "data-cldesh-trash-count": "" }, summaryText) : null),
            h("button", { type: "button", ref: closeBtnRef, "data-cldesh-trash-close": "", "aria-label": "Cerrar papelera", onClick: closeModal }, "×")),
          h("div", { "data-cldesh-trash-body": "" },
            entry.status === "unsupported"
              ? h("div", { "data-cldesh-trash-empty": "" }, "La papelera no está disponible en este servidor.")
              : entry.status === "error" && !view
                ? h("div", { "data-cldesh-trash-error": "", role: "alert" },
                  h("span", null, entry.error),
                  h("button", { type: "button", "data-cldesh-trash-action": "", onClick: refresh }, "Reintentar"))
                : entry.status === "loading" && !view
                  ? h("div", { "data-cldesh-trash-empty": "", role: "status" }, h("span", { className: "cldesh-ui-spinner", "aria-hidden": "true" }), " Midiendo el espacio de cada chat…")
                  : null,
            entry.status === "error" && view
              ? h("div", { "data-cldesh-trash-error": "", role: "alert" },
                h("span", null, entry.error),
                h("button", { type: "button", "data-cldesh-trash-action": "", onClick: refresh }, "Reintentar"))
              : null,
            view ? h(React.Fragment, null,
              h("div", { "data-cldesh-trash-tools": "" },
                h("label", { "data-cldesh-trash-search-label": "" },
                  h("span", { "data-cldesh-trash-search-caption": "" }, "Buscar"),
                  h("input", { type: "search", "data-cldesh-trash-search": "", value: query, placeholder: "Título, carpeta o id…", autoComplete: "off", spellCheck: false, "aria-label": "Buscar chats y entradas de la papelera", onChange: (event) => setQuery(event.target.value) })),
                h("label", { "data-cldesh-trash-sort-label": "" },
                  h("span", { "data-cldesh-trash-search-caption": "" }, "Orden"),
                  h("select", { "data-cldesh-trash-sort": "", "aria-label": "Orden de los chats", value: sort, onChange: (event) => setSort(event.target.value) },
                    h("option", { value: "size" }, "Más pesados"),
                    h("option", { value: "recent" }, "Más recientes"),
                    h("option", { value: "old" }, "Más viejos"),
                    h("option", { value: "title" }, "Título")))),
              h("div", { "data-cldesh-trash-section-head": "" },
                h("h2", { "data-cldesh-trash-section": "" }, `En papelera · ${view.totals.trash} · ${formatBytes(view.totals.trashBytes)}`),
                trash.length > 0 ? h("button", { type: "button", "data-cldesh-trash-select-all": "", disabled: busy ? true : undefined, onClick: toggleAllTrash }, trash.every((item) => pickedTrash.has(item.id)) ? "Quitar visibles" : "Elegir visibles") : null),
              trashAll.length === 0
                ? h("div", { "data-cldesh-trash-empty": "" }, "La papelera está vacía. Los chats que muevas aquí se pueden restaurar o borrar para siempre.")
                : trash.length === 0
                  ? h("div", { "data-cldesh-trash-empty": "", role: "status" }, `Sin resultados para «${query}» en la papelera.`, h("button", { type: "button", "data-cldesh-trash-action": "", onClick: () => setQuery("") }, "Borrar búsqueda"))
                  : h("ul", { "data-cldesh-trash-list": "" }, trash.map((item) => h(TrashEntryRow, { key: item.id, item, busy, picked: pickedTrash.has(item.id), onToggle: toggleTrash, onRestore: restoreItem, onPurge: openPurge }))),
              h("div", { "data-cldesh-trash-section-head": "" },
                h("h2", { "data-cldesh-trash-section": "" }, `Chats · ${formatBytes(view.totals.chatBytes)} en ${view.totals.chats} · ${chats.length} visibles`),
                h("div", { "data-cldesh-trash-section-buttons": "" },
                  pickableChats.length > 0 ? h("button", { type: "button", "data-cldesh-trash-select-all": "", disabled: busy ? true : undefined, onClick: toggleAllVisibleChats }, pickableChats.every((chat) => pickedChats.has(chat.id)) ? "Quitar visibles" : "Elegir visibles") : null,
                  allPickableChats.length > 0 ? h("button", { type: "button", "data-cldesh-trash-action": "", "data-danger": "", disabled: busy ? true : undefined, onClick: () => openDeleteChats(allPickableChats.map((chat) => chat.id), "borrar todo") }, "Borrar todo") : null)),
              allChats.length === 0
                ? h("div", { "data-cldesh-trash-empty": "" }, "No hay chats en ningún repo todavía.")
                : chats.length === 0
                  ? h("div", { "data-cldesh-trash-empty": "", role: "status" }, `Sin resultados para «${query}».`, h("button", { type: "button", "data-cldesh-trash-action": "", onClick: () => setQuery("") }, "Borrar búsqueda"))
                  : h("ul", { "data-cldesh-trash-list": "" }, chats.map((chat) => h(TrashChatRow, { key: chat.id, chat, now, busy, picked: pickedChats.has(chat.id), blocked: trashChatBlocked(chat, sessionId), onToggle: toggleChat, onMove: openMove })))) : null),
          status ? h("div", { "data-cldesh-trash-status": "", role: "status" }, status) : null,
          view && (pickedChatIds.length > 0 || pickedTrashIds.length > 0)
            ? h("div", { "data-cldesh-trash-foot": "" },
                h("span", { "data-cldesh-trash-picked": "" },
                  pickedTrashIds.length ? `${plural(pickedTrashIds.length, "en papelera elegido", "en papelera elegidos")} · ${formatBytes(pickedTrashBytes)} ` : "",
                  pickedChatIds.length ? `${plural(pickedChatIds.length, "chat elegido", "chats elegidos")} · ${formatBytes(pickedChatBytes)}` : ""),
                pickedTrashIds.length > 0 ? h("button", { type: "button", "data-cldesh-trash-action": "", disabled: busy ? true : undefined, onClick: () => restoreIds(pickedTrashIds) }, busy ? "Restaurando…" : "Restaurar elegidos") : null,
                pickedTrashIds.length > 0 ? h("button", { type: "button", "data-cldesh-trash-action": "", "data-danger": "", disabled: busy ? true : undefined, onClick: () => openPurgeMany(pickedTrashIds) }, "Borrar elegidos para siempre") : null,
                pickedChatIds.length > 0 ? h("button", { type: "button", "data-cldesh-trash-action": "", disabled: busy ? true : undefined, onClick: () => moveChats(pickedChatIds) }, busy ? "Moviendo…" : "Mover elegidos a la papelera") : null,
                pickedChatIds.length > 0 ? h("button", { type: "button", "data-cldesh-trash-action": "", "data-danger": "", disabled: busy ? true : undefined, onClick: () => openDeleteChats(pickedChatIds, pickedChatIds.length === 1 ? trashConfirmWord([byId.get(pickedChatIds[0])].filter(Boolean), "borrar") : "borrar") }, "Borrar elegidos para siempre") : null)
            : null))),
          confirmNode);
      };
    }

    function makeDock(store, getSessions, getWorkspace = () => undefined) {
      return function BranchesDock(props) {
        const sessionId = props && typeof props.sessionId === "string" ? props.sessionId : "";
        const [, force] = React.useState(0);
        const [now, setNow] = React.useState(() => Date.now());
        const [collapsedChoice, setCollapsedChoice] = React.useState(() => readCollapsed(sessionId));
        const [openError, setOpenError] = React.useState("");
        React.useEffect(() => store.subscribe(() => force((n) => n + 1)), []);
        React.useEffect(() => { setCollapsedChoice(readCollapsed(sessionId)); }, [sessionId]);
        React.useEffect(() => {
          if (!sessionId) return undefined;
          const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
          // Oculta no se sondea ni se arma temporizador: al volver a la pestaña se lee en el acto.
          if (!hidden()) store.refresh(sessionId);
          // Un solo temporizador que se reprograma según `nextDelay`: oculta se detiene, quieto se espacia.
          let timer = null;
          let disposed = false;
          let inFlight = false;
          const clearTimer = () => { if (timer !== null) { clearTimeout(timer); timer = null; } };
          const schedule = () => {
            clearTimer();
            if (disposed || hidden()) return;
            timer = setTimeout(tick, store.nextDelay(sessionId, true));
          };
          const tick = () => {
            timer = null;
            if (disposed || hidden()) return;
            // «hace N min» no necesita un render cada 4 s: el reloj avanza de a 15 s.
            setNow((value) => (Date.now() - value >= 15000 ? Date.now() : value));
            inFlight = true;
            // El encadenado comprueba `disposed`: sin eso, desmontar con una lectura en vuelo dejaba
            // un temporizador vivo sondeando un chat ya cerrado.
            Promise.resolve(store.refresh(sessionId)).finally(() => { inFlight = false; schedule(); });
          };
          // Al volver a la pestaña se lee en el acto, sin esperar lo que faltaba del intervalo.
          const onVisibility = () => {
            if (disposed) return;
            clearTimer();
            if (hidden()) return;
            // Con una lectura en vuelo no se encadena otra: su `finally` reprograma.
            if (!inFlight) tick();
          };
          if (typeof document !== "undefined" && typeof document.addEventListener === "function") document.addEventListener("visibilitychange", onVisibility);
          schedule();
          // La lista del host cambia al abrir, cerrar o renombrar chats: se relee sin esperar al intervalo.
          // Varios cambios seguidos se juntan en una sola lectura, y oculta no se pide nada.
          let unsubscribe;
          let listQueued = false;
          try {
            const list = getSessions() && getSessions().list;
            if (list && typeof list.subscribe === "function") {
              unsubscribe = list.subscribe(() => {
                if (disposed || listQueued) return;
                listQueued = true;
                Promise.resolve().then(() => {
                  listQueued = false;
                  if (disposed || hidden()) return;
                  store.refresh(sessionId);
                });
              });
            }
          } catch { unsubscribe = undefined; }
          return () => {
            disposed = true;
            clearTimer();
            if (typeof document !== "undefined" && typeof document.removeEventListener === "function") document.removeEventListener("visibilitychange", onVisibility);
            if (typeof unsubscribe === "function") unsubscribe();
          };
        }, [sessionId]);
        if (!sessionId) return null;
        const entry = store.get(sessionId);
        const view = entry.view;
        const branches = (view && view.branches) || [];
        const origin = view && view.origin;
        if (entry.status === "error" && !view) {
          return h("section", { "data-cldesh-branches": "", "aria-label": "Ramas de este chat" },
            h("div", { "data-cldesh-branch-error": "", role: "alert" },
              h("span", null, entry.error),
              h("button", { type: "button", "data-cldesh-branch-open": "", onClick: () => store.refresh(sessionId) }, "Reintentar")));
        }
        if (!view || (!origin && branches.length === 0)) return null;
        const open = (id) => {
          setOpenError("");
          Promise.resolve().then(() => openSession(id, getSessions, getWorkspace)).catch((error) => setOpenError((error && error.message) || "No se pudo abrir el chat."));
        };
        const running = branches.some((b) => b.state === "running");
        const narrow = typeof window !== "undefined" && window.innerWidth < 760;
        const collapsed = typeof collapsedChoice === "boolean" ? collapsedChoice : narrow ? !running : branches.length > 4;
        const toggle = () => { writeCollapsed(sessionId, !collapsed); setCollapsedChoice(!collapsed); };
        const listId = `cldesh-branches-${sessionId}`;
        const peek = summarize(view, now);
        return h("section", { "data-cldesh-branches": "", "aria-label": "Ramas de este chat" },
          origin ? h(OriginRow, { origin, onOpen: open, now }) : null,
          branches.length > 0 ? h("button", {
            type: "button",
            "data-cldesh-branches-head": "",
            "aria-expanded": collapsed ? "false" : "true",
            "aria-controls": listId,
            onClick: toggle,
          },
          h(BranchIcon),
          h("span", { "data-cldesh-branches-title": "" }, "Ramas"),
          h("span", { "data-cldesh-branches-count": "" }, String(branches.length)),
          h("span", { "data-cldesh-branches-peek": "", title: peek || undefined }, peek),
          h("span", { "data-cldesh-branches-chevron": "", "aria-hidden": "true" }, collapsed ? "▸" : "▾")) : null,
          branches.length > 0 && !collapsed ? h("ul", { id: listId, "data-cldesh-branches-list": "" },
            branches.map((branch) => h(BranchRow, { key: branch.session_id, branch, onOpen: open, now }))) : null,
          openError ? h("div", { "data-cldesh-branch-error": "", role: "alert" }, h("span", null, `No se pudo abrir el chat: ${openError}`)) : null,
          entry.status === "error" ? h("div", { "data-cldesh-branch-error": "", role: "status" },
            h("span", null, `No se pudo actualizar: ${entry.error}`),
            h("button", { type: "button", "data-cldesh-branch-open": "", onClick: () => store.refresh(sessionId) }, "Reintentar")) : null);
      };
    }

    // Mismo lenguaje que la lista de tareas fija de dsh-cldesh-ui (bordes, fondo y tipografía del host),
    // con el acento del tema para lo que está en curso y el foco.
    const CSS = `
[data-cldesh-navigation-notice]{position:fixed;bottom:16px;left:16px;z-index:40;box-sizing:border-box;display:flex;align-items:center;gap:12px;max-width:min(420px, calc(100vw - 32px));padding:10px 10px 10px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-specific-menu, var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary);font-size:13px;line-height:19px;box-shadow:0 6px 20px rgba(0,0,0,.18)}
[data-cldesh-navigation-notice] button{flex:none;min-height:32px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer}
[data-cldesh-navigation-notice] button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
[data-cldesh-navigation-notice] button:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:2px}
@media (pointer:coarse){[data-cldesh-navigation-notice] button{min-height:44px}}
[data-cldesh-branches]{box-sizing:border-box;width:100%;max-width:min(var(--dsh-composer-card-max-width, 840px), calc(100vw - 32px));margin:0 auto 6px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-specific-menu, var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;overflow:hidden}
[data-cldesh-branches-head]{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;min-height:36px;padding:6px 12px;cursor:pointer;color:var(--dsw-alias-label-secondary)}
[data-cldesh-branches-head]:hover{background:var(--dsw-alias-interactive-bg-hover)}
[data-cldesh-branches]{--cldesh-branch-ring:var(--cldesh-focus, #1F6B42)}
body[data-ds-dark-theme] [data-cldesh-branches]{--cldesh-branch-ring:var(--cldesh-focus, #62BE8A)}
[data-cldesh-branches-head]:focus-visible,[data-cldesh-branch-open]:focus-visible{outline:2px solid var(--cldesh-branch-ring);outline-offset:-2px}
[data-cldesh-branches-head] svg,[data-cldesh-branch-origin] svg{flex:none;color:var(--dsw-alias-label-secondary)}
[data-cldesh-branches-title]{font-weight:600;color:var(--dsw-alias-label-primary);flex:none}
[data-cldesh-branches-count]{flex:none;font-size:12px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary)}
[data-cldesh-branches-peek]{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-cldesh-branches-chevron]{flex:none;margin-left:auto;color:var(--dsw-alias-label-secondary)}
[data-cldesh-branches-list]{margin:0;padding:2px 12px 8px;list-style:none;max-height:min(280px, 38vh);overflow-y:auto;overscroll-behavior:contain}
[data-cldesh-branch-row],[data-cldesh-branch-origin],[data-cldesh-branch-error]{display:flex;align-items:center;gap:10px;min-width:0}
[data-cldesh-branch-row]{padding:6px 0;border-top:1px solid var(--dsw-alias-border-l1, transparent)}
[data-cldesh-branch-row]:first-child{border-top:0}
[data-cldesh-branch-origin]{padding:6px 12px;border-bottom:1px solid var(--dsw-alias-border-l1, transparent)}
[data-cldesh-branches] > [data-cldesh-branch-origin]:last-child{border-bottom:0}
[data-cldesh-branch-error]{padding:6px 12px;color:var(--cldesh-error, #BF4D43)}
[data-cldesh-branch-error] > span{flex:1 1 auto;min-width:0}
[data-cldesh-branch-main]{flex:1 1 auto;min-width:0;display:flex;flex-direction:column}
[data-cldesh-branch-title]{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-cldesh-branch-meta]{font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-cldesh-branch-peek]{font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-cldesh-branch-peek][data-empty]{font-style:italic}
[data-cldesh-branch-open]{flex:none;box-sizing:border-box;min-height:32px;min-width:44px;padding:4px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;cursor:pointer}
[data-cldesh-branch-open]:hover{background:var(--dsw-alias-interactive-bg-hover)}
[data-cldesh-branch-glyph]{flex:none;box-sizing:border-box;width:12px;height:12px;border-radius:50%;corner-shape:round;border:2px solid var(--dsw-alias-label-secondary)}
[data-cldesh-branch-glyph="idle"]{border-color:var(--dsw-alias-label-secondary);background:var(--dsw-alias-label-secondary)}
/* En curso, el logo en movimiento de dsh-cldesh-ui; sin él queda un punto. */
[data-cldesh-branch-glyph="running"]{width:15px;height:15px;border:0;border-radius:0;background:var(--cldesh-accent-text, #1F6B42);-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards}
@media (prefers-reduced-motion: reduce){[data-cldesh-branch-glyph="running"]{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}}
@media (max-width: 760px), (pointer: coarse){
  [data-cldesh-branches]{max-width:calc(100vw - 24px)}
  [data-cldesh-branches-head]{min-height:44px}
  [data-cldesh-branch-open]{min-height:44px;padding:4px 14px}
}
/* Entrada suave MOTION 2: ramas y aviso se desvanecen en 150 ms. */
[data-cldesh-navigation-notice]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
[data-cldesh-navigation-notice]{@starting-style{opacity:0;transform:translateY(4px)}}
[data-cldesh-branches]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
[data-cldesh-branches]{@starting-style{opacity:0;transform:translateY(4px)}}
[data-cldesh-branch-open]:active,[data-cldesh-navigation-notice] button:active{transform:translateY(1px)}
@media (prefers-reduced-motion: reduce){[data-cldesh-branches],[data-cldesh-navigation-notice]{transition:none;transform:none}}
/* Papelera: botón en pie de barra lateral + modal portal (z-index 1400, sin barra en el chat). */
[data-cldesh-trash-footer-action][data-active]{background:var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.06))}
[data-cldesh-trash-badge="wide"]{flex:none;min-width:18px;height:18px;padding:0 6px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.08));color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;line-height:18px;text-align:center}
[data-cldesh-trash-badge="compact"]{position:absolute;top:2px;right:2px;min-width:16px;height:16px;padding:0 3px;border-radius:999px;background:var(--cldesh-accent-solid, #1F6B42);color:#fff;font-size:11px;font-weight:600;font-variant-numeric:tabular-nums;line-height:16px;text-align:center;pointer-events:none}
[data-cldesh-trash-modal-overlay]{position:fixed;inset:0;z-index:1400;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box;background:rgba(0,0,0,.45)}
[data-cldesh-trash-modal-overlay="confirm"]{z-index:1410}
[data-cldesh-trash-panel]{box-sizing:border-box;display:flex;flex-direction:column;width:min(760px, calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:min(86vh, 760px);margin:auto;border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-specific-menu, var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px;box-shadow:0 12px 32px rgba(0,0,0,.22);overflow:hidden}
[data-cldesh-trash-tools]{flex:none;display:flex;flex-wrap:wrap;align-items:flex-end;gap:8px;padding:10px 0 2px}
[data-cldesh-trash-search-label]{flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:4px}
[data-cldesh-trash-sort-label]{flex:none;display:flex;flex-direction:column;gap:4px}
[data-cldesh-trash-search-caption]{font-size:12px;color:var(--dsw-alias-label-secondary)}
[data-cldesh-trash-search]{box-sizing:border-box;width:100%;min-height:36px;padding:6px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit}
[data-cldesh-trash-sort]{box-sizing:border-box;min-height:36px;padding:6px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-specific-menu, var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary);font:inherit}
[data-cldesh-trash-search]:focus-visible,[data-cldesh-trash-sort]:focus-visible,[data-cldesh-trash-select-all]:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:2px}
[data-cldesh-trash-select-all]{flex:none;box-sizing:border-box;min-height:36px;padding:6px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}
[data-cldesh-trash-select-all]:hover{background:var(--dsw-alias-interactive-bg-hover)}
[data-cldesh-trash-select-all]:disabled{opacity:.55;cursor:not-allowed}
[data-cldesh-trash-section-buttons]{display:flex;gap:8px;flex-wrap:wrap;align-items:center}
[data-cldesh-trash-pick]{flex:none;display:flex;align-items:center;cursor:pointer;padding:4px 2px}
[data-cldesh-trash-pick-input]{width:18px;height:18px;margin:0;accent-color:var(--cldesh-accent-solid, #1F6B42);cursor:pointer}
[data-cldesh-trash-pick-input]:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:2px}
[data-cldesh-trash-pick-input]:disabled{cursor:not-allowed}
[data-cldesh-trash-chat-row][data-picked],[data-cldesh-trash-entry-row][data-picked]{background:var(--dsw-alias-interactive-bg-hover, rgba(0,0,0,.05));border-radius:8px}
[data-cldesh-trash-chat-row][data-blocked] [data-cldesh-trash-row-title]{color:var(--dsw-alias-label-secondary)}
[data-cldesh-trash-foot]{flex:none;display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 16px;border-top:1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.08))}
[data-cldesh-trash-picked]{flex:1 1 180px;min-width:0;color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums}
[data-cldesh-trash-panel]:focus{outline:none}
[data-cldesh-trash-panel-head]{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 16px;border-bottom:1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.08))}
[data-cldesh-trash-panel-heading]{display:flex;align-items:baseline;gap:10px;min-width:0;flex-wrap:wrap}
[data-cldesh-trash-panel-title]{margin:0;font-size:16px;font-weight:600;color:var(--dsw-alias-label-primary)}
[data-cldesh-trash-close]{flex:none;box-sizing:border-box;min-width:36px;min-height:36px;padding:0 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:18px;line-height:1;cursor:pointer}
[data-cldesh-trash-close]:hover{background:var(--dsw-alias-interactive-bg-hover)}
[data-cldesh-trash-close]:focus-visible,[data-cldesh-trash-action]:focus-visible,[data-cldesh-trash-type]:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:2px}
[data-cldesh-trash-count]{flex:none;font-size:12px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary)}
[data-cldesh-trash-body]{flex:1 1 auto;min-height:0;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;padding:8px 16px 14px}
[data-cldesh-trash-section-head]{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:10px 0 4px}
[data-cldesh-trash-section]{margin:10px 0 4px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary)}
[data-cldesh-trash-section-head] [data-cldesh-trash-section]{margin:0}
[data-cldesh-trash-list]{margin:0;padding:0;list-style:none}
[data-cldesh-trash-chat-row],[data-cldesh-trash-entry-row]{display:flex;align-items:center;gap:10px;min-width:0;padding:8px 0;border-top:1px solid var(--dsw-alias-border-l1, transparent)}
[data-cldesh-trash-main]{flex:1 1 auto;min-width:0;display:flex;flex-direction:column}
[data-cldesh-trash-row-title]{font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-cldesh-trash-meta]{font-size:12px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-cldesh-trash-state]{font-size:12px;color:var(--dsw-alias-label-secondary)}
[data-cldesh-trash-row-actions]{display:flex;align-items:center;gap:8px;flex:none;flex-wrap:wrap}
[data-cldesh-trash-size]{flex:none;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary)}
[data-cldesh-trash-action]{flex:none;box-sizing:border-box;min-height:36px;min-width:44px;padding:6px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}
[data-cldesh-trash-action]:hover{background:var(--dsw-alias-interactive-bg-hover)}
[data-cldesh-trash-action][data-danger]{border-color:var(--cldesh-error, #BF4D43);color:var(--cldesh-error, #BF4D43)}
[data-cldesh-trash-action]:disabled{opacity:.55;cursor:not-allowed}
[data-cldesh-trash-empty]{padding:10px 0;color:var(--dsw-alias-label-secondary)}
[data-cldesh-trash-more]{padding:8px 0;font-size:12px;color:var(--dsw-alias-label-secondary)}
[data-cldesh-trash-status]{flex:none;padding:8px 16px;border-top:1px solid var(--dsw-alias-border-l1, transparent);color:var(--dsw-alias-label-secondary)}
[data-cldesh-trash-error]{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;color:var(--cldesh-error, #BF4D43);flex-wrap:wrap}
[data-cldesh-trash-modal]{box-sizing:border-box;width:min(430px, calc(100vw - 24px));max-width:calc(100vw - 24px);max-height:min(78vh, 680px);overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;margin:auto;padding:16px;border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:var(--dsw-specific-menu, var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary);font-size:14px;line-height:21px;box-shadow:0 6px 20px rgba(0,0,0,.18)}
[data-cldesh-trash-modal]:focus{outline:none}
[data-cldesh-trash-modal-title]{margin:0 0 8px;font-size:16px}
[data-cldesh-trash-modal-text]{margin:0 0 8px;overflow-wrap:anywhere}
[data-cldesh-trash-one-id]{margin:0 0 12px;font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
[data-cldesh-trash-type-label]{display:flex;flex-direction:column;gap:6px;margin:0 0 12px}
[data-cldesh-trash-type]{box-sizing:border-box;width:100%;min-height:44px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary);font:inherit}
[data-cldesh-trash-modal-actions]{display:flex;justify-content:flex-end;gap:8px;margin-top:12px;flex-wrap:wrap}
[data-cldesh-undo-toast]{position:fixed;bottom:16px;left:16px;z-index:1420;box-sizing:border-box;display:flex;align-items:center;gap:12px;max-width:min(480px, calc(100vw - 32px));padding:10px 10px 10px 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-specific-menu, var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary);font-size:13px;line-height:19px;box-shadow:0 6px 20px rgba(0,0,0,.18)}
@media (max-width: 560px){
  [data-cldesh-trash-chat-row],[data-cldesh-trash-entry-row]{flex-wrap:wrap;align-items:flex-start}
  [data-cldesh-trash-main]{flex:1 1 100%}
  [data-cldesh-trash-row-actions]{width:100%;justify-content:flex-end}
}
@media (max-width: 760px), (pointer: coarse){[data-cldesh-trash-action],[data-cldesh-trash-close],[data-cldesh-trash-select-all],[data-cldesh-trash-search],[data-cldesh-trash-sort]{min-height:44px;min-width:44px}}
/* La ventana de la papelera, su confirmación y el aviso «Deshacer» entran sin saltar. */
@media (prefers-reduced-motion: no-preference){[data-cldesh-trash-modal-overlay]{transition:opacity 150ms cubic-bezier(.2,0,0,1)}[data-cldesh-trash-panel],[data-cldesh-trash-modal],[data-cldesh-undo-toast]{transition:opacity 200ms cubic-bezier(.2,0,0,1),translate 200ms cubic-bezier(.2,0,0,1)}@starting-style{[data-cldesh-trash-modal-overlay]{opacity:0}[data-cldesh-trash-panel],[data-cldesh-trash-modal],[data-cldesh-undo-toast]{opacity:0;translate:0 8px}}}`;

    const VIEW_HASH = "#cldesh?";
    function parseViewHash(hash) {
      if (!hash || !hash.startsWith(VIEW_HASH)) return null;
      const parts = new URLSearchParams(hash.slice(VIEW_HASH.length));
      const panelId = parts.get("panel") || null;
      const sessionId = parts.get("session") || null;
      if ((panelId && (panelId.length > 200 || /[\u0000-\u001f]/.test(panelId))) || (sessionId && (sessionId.length > 200 || /[\u0000-\u001f]/.test(sessionId)))) throw new Error("El enlace de esta vista no es válido.");
      return { panelId, sessionId };
    }
    function viewHash(view) {
      const parts = new URLSearchParams();
      if (view.panelId) parts.set("panel", view.panelId);
      if (view.sessionId) parts.set("session", view.sessionId);
      return VIEW_HASH + parts.toString();
    }
    /** Synchronize the existing panel/selection services, without sending or creating a chat. */
    function createNavigationHistory({ win, layout, workspace, hasPanel, onError = () => {}, schedule = queueMicrotask }) {
      let disposed = false;
      let applying = false;
      let queued = false;
      // `selection` no está en el contrato público de uiWorkspace (0.3): si falta, el historial no se rompe.
      const snapshot = () => {
        let panelId = null;
        let sessionId = null;
        try { panelId = layout.panelInfo.getSnapshot().activePanelId || null; } catch { panelId = null; }
        try { sessionId = workspace.selection.getSnapshot().sessionId || null; } catch { sessionId = null; }
        return { panelId, sessionId };
      };
      const same = (a, b) => a && b && a.panelId === b.panelId && a.sessionId === b.sessionId;
      const write = (replace = false) => {
        if (disposed || applying) return;
        const view = snapshot();
        let previous;
        try { previous = parseViewHash(win.location.hash); } catch { previous = null; }
        if (!replace && same(previous, view)) return;
        const url = new URL(win.location.href);
        url.hash = viewHash(view);
        // Navigation contains only view identities; credentials never belong to a history entry.
        url.searchParams.delete("token");
        const previousState = win.history.state;
        const state = { ...(previousState && typeof previousState === "object" ? previousState : {}), cldeshView: view };
        win.history[replace ? "replaceState" : "pushState"](state, "", url.href);
      };
      const changed = () => {
        if (disposed || applying || queued) return;
        queued = true;
        schedule(() => { queued = false; write(); });
      };
      const restore = () => {
        if (disposed || applying) return;
        let wanted;
        try { wanted = parseViewHash(win.location.hash); }
        catch (error) { onError(error.message); write(true); return; }
        if (!wanted) return;
        applying = true;
        try {
          if (wanted.panelId && !hasPanel(wanted.panelId)) throw new Error("La vista del enlace ya no está disponible. Volviste al chat.");
          if (wanted.sessionId && wanted.sessionId !== snapshot().sessionId) workspace.openSession(wanted.sessionId);
          layout.selectPanel(wanted.panelId);
          onError("");
        } catch (error) {
          try { layout.selectPanel(null); } catch { /* sin layout para limpiar el panel */ }
          onError(navigationErrorText(error));
        } finally { applying = false; }
        write(true);
      };
      const releases = [];
      try { if (layout && layout.panelInfo && typeof layout.panelInfo.subscribe === "function") releases.push(layout.panelInfo.subscribe(changed)); } catch { /* sin panelInfo: panel sin historial */ }
      try {
        const selection = workspace && workspace.selection;
        if (selection && typeof selection.subscribe === "function") releases.push(selection.subscribe(changed));
      } catch { /* sin selection: chat sin historial */ }
      win.addEventListener("popstate", restore);
      win.addEventListener("hashchange", restore);
      // Let sibling plugins register their panel slots before restoring a deep link.
      schedule(() => {
        if (disposed) return;
        if (win.location.hash.startsWith(VIEW_HASH)) restore();
        else write(true);
      });
      return () => {
        disposed = true;
        releases.forEach((release) => release());
        win.removeEventListener("popstate", restore);
        win.removeEventListener("hashchange", restore);
      };
    }
    /**
     * Texto para la persona cuando un enlace no se puede abrir. El host lanza mensajes internos
     * («sessions.retain: unknown session …») que no dicen qué pasó ni qué hacer; los nuestros ya vienen
     * en español y se muestran tal cual. El original queda en la consola.
     */
    function navigationErrorText(error) {
      const raw = String(error && error.message || "");
      if (/unknown session|session not found|no such session/i.test(raw)) {
        console.warn("[dsh-session-tools] enlace a un chat inexistente:", raw);
        return "El chat de este enlace ya no existe; puede que se haya borrado. Volviste al inicio.";
      }
      if (/[áéíóúñ]|Volviste/.test(raw)) return raw;
      if (raw) console.warn("[dsh-session-tools] no se pudo abrir la vista del enlace:", raw);
      return "No se pudo abrir la vista de este enlace. Volviste al chat.";
    }
    function createNavigationNotice() {
      let message = "";
      const listeners = new Set();
      return { getSnapshot: () => message, subscribe: (fn) => { listeners.add(fn); return () => listeners.delete(fn); }, set: (value) => { message = value; for (const fn of listeners) fn(); } };
    }
    function makeNavigationNotice(store) {
      return function NavigationNotice() {
        const message = React.useSyncExternalStore(store.subscribe, store.getSnapshot);
        if (!message) return null;
        return h("div", { role: "status", "data-cldesh-navigation-notice": "" }, h("span", null, message), h("button", { type: "button", onClick: () => store.set("") }, "Entendido"));
      };
    }
    function apply(ctx) {
      const getConnection = () => { try { return ctx.get("connection"); } catch { return undefined; } };
      const getSessions = () => { try { return ctx.get("sessions"); } catch { return undefined; } };
      const getWorkspace = () => { try { return ctx.get("uiWorkspace"); } catch { return undefined; } };
      const store = createStore(createRpc(getConnection));
      const navigationNotice = createNavigationNotice();
      const trashStore = createTrashStore((...args) => window.fetch(...args));
      const trashToast = createUndoToast();
      const trashUi = createTrashUi();
      const trashActions = createTrashActions((...args) => window.fetch(...args));
      // Id suelto (menú clic derecho vía evento, o /papelera <id>): el servidor ya rechaza chats
      // abiertos, así que no hace falta `current` acá; si el evento trae uno, el flujo lo manda.
      const trashOneFlow = createTrashOneFlow({ actions: trashActions, toast: trashToast, store: trashStore, getCurrent: () => "" });
      const deleteOneFlow = createDeleteOneFlow({ actions: trashActions, store: trashStore, getCurrent: () => "" });
      ctx.effect(() => createNavigationHistory({ win: window, layout: ctx.layout, workspace: ctx.uiWorkspace, hasPanel: (id) => ctx.slots.entries("main").some((entry) => entry.options.key === id), onError: navigationNotice.set }));
      ctx.slots.inject("shell.overlay", () => ctx.slots.register({ name: "shell.overlay", id: "cldesh-navigation-notice", order: 90 }, makeNavigationNotice(navigationNotice)));
      ctx.slots.inject("shell.overlay", () => ctx.slots.register({ name: "shell.overlay", id: "cldesh-undo-toast", order: 91 }, () => UndoToast({ toast: trashToast })));
      ctx.slots.inject("shell.overlay", () => ctx.slots.register({ name: "shell.overlay", id: "cldesh-trash-one", order: 92 }, makeTrashOneHost(trashOneFlow)));
      ctx.slots.inject("shell.overlay", () => ctx.slots.register({ name: "shell.overlay", id: "cldesh-delete-one", order: 94 }, makeDeleteOneHost(deleteOneFlow)));
      ctx.slots.inject("shell.overlay", () => ctx.slots.register({ name: "shell.overlay", id: "dsh-session-tools-trash-modal", order: 93 }, makeTrashModalHost(trashStore, trashToast, trashUi, trashActions, {
        getCurrentSession: () => { try { return getWorkspace()?.selection?.getSnapshot?.()?.sessionId || ""; } catch { return ""; } },
        hasBlockingDialog: () => Boolean(trashOneFlow.get().pending || trashOneFlow.get().error || deleteOneFlow.get().pending || deleteOneFlow.get().error),
      })));
      ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({ name: "sidebar.footer.action", id: "dsh-session-tools-trash-action", order: 40 }, makeTrashFooterAction(trashStore, trashUi)));
      ctx.effect(() => {
        const style = document.createElement("style");
        style.dataset.plugin = "dsh-session-tools";
        style.textContent = CSS;
        document.head.appendChild(style);
        return () => { style.remove(); store.dispose(); trashStore.dispose(); trashToast.clear(); };
      });
      ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({ name: "conversation.input.dock", id: "dsh-session-tools-branches", order: -4 }, makeDock(store, getSessions, getWorkspace)));
      // Puente de id suelto: dsh-cldesh-ui despacha `cldesh:trash-one` y este flujo abre el modal.
      ctx.effect(() => installTrashOneBridge(dshWindow, trashOneFlow));
      ctx.effect(() => installDeleteOneBridge(dshWindow, deleteOneFlow));
      // /papelera abre el modal dedicado; con <id> abre además el modal de id suelto. Si commandUi no
      // está (host anterior o montado después), el botón del pie igual sirve: el comando solo es un atajo.
      try {
        const commandUi = ctx.get("commandUi");
        if (commandUi && typeof commandUi.register === "function") {
          ctx.effect(() => {
            try {
              const undo = commandUi.register({
                name: "papelera",
                description: () => "Ver la papelera de chats: restaurar o vaciar (con un id, /papelera <id>)",
                available: () => true,
                ui: { kind: "action", run: (invocation) => {
                  const args = invocation && typeof invocation.args === "string" ? invocation.args.trim() : "";
                  const id = args ? args.split(/\s+/u)[0] : "";
                  if (id) trashOneFlow.request(id, "", invocation && invocation.sessionId);
                  trashUi.requestOpen();
                } },
              });
              return () => { try { undo?.(); } catch { /* ignore */ } };
            } catch (error) {
              console.warn("[dsh-session-tools] /papelera no registrado:", error);
              return () => {};
            }
          });
        }
      } catch { /* sin commandUi: el botón del pie igual abre la papelera */ }
    }

    return {
      apply,
      inject: ["slots", "layout", "uiWorkspace"],
      __test: { parseViewHash, viewHash, createNavigationHistory, createNavigationNotice, navigationErrorText, formatAgo, exchangeText, latestActivity, summarize, kindLabel, stateLabel, createRpc, createStore, makeDock, openSession, BranchRow, OriginRow, formatBytes, formatTrashDate, storageErrorMessage, createTrashStore, createUndoToast, makeRestoreUndo, createTrashActions, createTrashUi, createTrashKeyHandler, makeTrashFooterAction, makeTrashModalHost, TrashModal, TrashIcon, TrashEntryRow, TrashChatRow, UndoToast, validTrashOneId, createTrashOneFlow, makeTrashOneHost, requestTrashOne, installTrashOneBridge, trashSearchText, trashChatMatches, trashVisibleChats, trashVisibleEntries, trashChatBlocked, trashConfirmWord, trashConfirmReady, createDeleteOneFlow, makeDeleteOneHost, requestDeleteOne, installDeleteOneBridge, DELETE_ONE_EVENT, CSS, STORAGE_API, UNDO_TOAST_MS, TRASH_PREVIEW_CHATS, TRASH_ONE_EVENT, METHOD, POLL_MS, IDLE_POLL_MS, HIDDEN_POLL_MS },
    };
  },
});
