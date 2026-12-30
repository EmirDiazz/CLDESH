window.__ModuleLoader__.load({
  id: "dsh-office",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const h = React.createElement;

    // Visor de documentos de Office en la barra derecha: .xlsx en GridCraft, .docx en WordCraft y .pptx
    // en DeckCraft, las versiones web (WASM) que sirve dsh-office desde el propio DSH. Se editan ahí
    // mismo y «Guardar» (Ctrl+S) escribe el archivo del workspace por /api/dsh-office/save.
    // - GridCraft trae un puente oficial para páginas que lo incrustan (?host=parent, postMessage).
    // - WordCraft y DeckCraft no: el archivo se les entrega soltándolo en el lienzo (como si lo
    //   arrastraras) y lo que «descargan» al guardar se intercepta en el <a download> del iframe.

    const DOC_SLOT = "sidebar.right.tab.document";
    const API = "/api/dsh-office";
    const FILE_PREFIX = "dsh-resource://file/";
    const WAIT_APP_MS = 45000;
    /** El nombre y la versión de la app ya están al principio de la barra. */
    const READY_TEXT = "Ctrl+S o Guardar escriben el archivo del espacio de trabajo";
    const SETTLE_MS = 900;

    // Igual que APPS de lib/catalog.js (una prueba lo compara).
    const APPS = {
      gridcraft: { id: "gridcraft", label: "GridCraft", office: "Excel", extensions: ["xlsx", "xlsm", "xls", "xlsb", "ods"], alternate: ["csv", "tsv"], query: "?host=parent&author=DSH" },
      wordcraft: { id: "wordcraft", label: "WordCraft", office: "Word", extensions: ["docx", "dotx", "doc", "odt", "rtf"], alternate: [], query: "" },
      deckcraft: { id: "deckcraft", label: "DeckCraft", office: "PowerPoint", extensions: ["pptx", "deckcraft"], alternate: [], query: "?blank" },
    };

    /** Igual que parseFileAddress del host (dsh-util-workspace-path). */
    function parseFileAddress(address) {
      try {
        if (typeof address !== "string" || !address.startsWith(FILE_PREFIX)) return undefined;
        const end = address.search(/[?#]/);
        const [scope, ...rest] = address.slice(FILE_PREFIX.length, end === -1 ? undefined : end).split("/");
        if (scope === "session") {
          const [id, ...segments] = rest;
          if (!id || segments.length === 0) return undefined;
          return { scope, sessionId: decodeURIComponent(id), path: segments.map(decodeURIComponent).join("/") };
        }
        if (scope === "absolute") {
          const segments = rest.map(decodeURIComponent).filter(Boolean);
          return segments.length ? { scope, path: segments.join("/") } : undefined;
        }
        return undefined;
      } catch (_) {
        return undefined;
      }
    }

    function baseName(p) {
      const parts = String(p || "").split(/[\\/]/);
      return parts[parts.length - 1] || "documento";
    }

    function frameUrl(app) {
      return `${API}/web/${app.id}/index.html${app.query}`;
    }

    function saveUrl({ sessionId, path, appId, name, base, mode }) {
      const query = new URLSearchParams({ session: sessionId, path, app: appId, name });
      if (base && !mode) query.set("base", base);
      if (mode) query.set(mode, "1");
      return `${API}/save?${query.toString()}`;
    }

    function hhmm(date) {
      const pad = (n) => String(n).padStart(2, "0");
      return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
    }

    async function sha256Hex(bytes, crypto) {
      if (!crypto || !crypto.subtle) return undefined;
      const digest = await crypto.subtle.digest("SHA-256", bytes);
      return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
    }

    /** No habilitar Guardar hasta tener la huella que protege contra cambios en disco. */
    async function startAfterBase({ bytes, crypto, saver, start, onState, cancelled }) {
      try {
        const base = await sha256Hex(bytes, crypto);
        if (!base) throw new Error("el navegador no pudo calcular la huella del archivo");
        if (cancelled()) return;
        saver.setBase(base);
        start();
      } catch (error) {
        if (!cancelled()) onState({ tone: "error", text: `No se pudo proteger el guardado: ${error && error.message ? error.message : String(error)}. Vuelve a cargar el panel.` });
      }
    }

    let statusPromise = null;
    function loadStatus(fetchImpl) {
      if (!statusPromise) {
        statusPromise = fetchImpl(`${API}/status`, { credentials: "same-origin" })
          .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
          .catch((error) => { statusPromise = null; throw error; });
      }
      return statusPromise;
    }

    const extOf = (name) => { const m = /\.([^.\\/]+)$/.exec(String(name || "")); return m ? m[1].toLowerCase() : ""; };

    /** Motivo legible (en español) de una respuesta de /save sin éxito, según su `code`. */
    function saveFailure(appId, status, body) {
      const label = APPS[appId] ? APPS[appId].label : "La app";
      switch (body && body.code) {
        case "changed": return "El archivo cambió en disco desde que se abrió (quizá lo guardó el agente). Guarda una copia o sobrescribe.";
        case "exists": return `Ya existe ${body.name || "un archivo con ese nombre"}: elige otro nombre.`;
        case "invalid-name": return "Ese nombre de archivo no es válido.";
        case "cannot-write": return `${label} no sabe escribir este formato: guarda con otro nombre y formato.`;
        case "invalid-session":
        case "not-open": return "El chat dueño de este archivo no está abierto: ábrelo y vuelve a guardar.";
        case "outside": return "El archivo está fuera del workspace del chat.";
        case "not-file": return "El archivo ya no está en disco.";
        case "empty": return `${label} entregó un archivo vacío.`;
        case "not-installed": return `${label} no está instalado: no se puede convertir el archivo.`;
        case "convert-failed": return `No se pudo convertir: ${body.error}`;
        default: return body && body.error ? body.error : `HTTP ${status}`;
      }
    }

    /**
     * Guarda lo que entregó la app. El servidor decide si es el mismo archivo (y convierte el formato
     * propio de la app al del archivo) o uno nuevo al lado (Guardar como, Exportar). Si el archivo
     * cambió en disco, lo entregado queda pendiente para «Guardar copia» u «Sobrescribir».
     */
    function createSaver({ address, appId, fetchImpl, onState, now = () => new Date() }) {
      let base;
      let pending = null;
      async function post(name, data, mode) {
        if (!address || address.scope !== "session") {
          onState({ tone: "error", text: "Este archivo no pertenece a un chat: la vista no puede guardar." });
          return false;
        }
        onState({ tone: "busy", text: mode === "copy" ? "Guardando una copia…" : `Guardando ${name}…` });
        let res;
        let body;
        try {
          res = await fetchImpl(saveUrl({ sessionId: address.sessionId, path: address.path, appId, name, base, mode }), {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/octet-stream" },
            body: data,
          });
          body = await res.json().catch(() => ({}));
        } catch (error) {
          onState({ tone: "error", text: `No se pudo guardar: ${error && error.message ? error.message : String(error)}` });
          return false;
        }
        if (!res.ok || !body.ok) {
          const conflict = res.status === 409 && body.code === "changed";
          if (conflict) pending = { name, data };
          onState({ tone: res.status === 409 ? "warn" : "error", text: res.status === 409 ? `No se guardó: ${saveFailure(appId, res.status, body)}` : `No se pudo guardar: ${saveFailure(appId, res.status, body)}`, conflict });
          return false;
        }
        pending = null;
        const when = hhmm(now());
        if (!body.created) {
          base = body.sha256;
          lastSaved = data;
          onState({ tone: "ok", text: `Guardado · ${when}`, dirty: false, touched: false, conflict: false });
        } else if (mode === "copy") {
          onState({ tone: "ok", text: `Tus cambios quedaron en ${body.path} · ${when}. «Reabrir» muestra la versión del disco.`, dirty: false, touched: false, conflict: false });
        } else {
          const exported = extOf(body.path) !== extOf(address.path);
          onState({ tone: "ok", text: `${exported ? "Exportado" : "Guardado como"} ${body.path} · ${when}`, ...(exported ? {} : { dirty: false, touched: false }), conflict: false });
        }
        return true;
      }
      // De a un envío por vez: dos Ctrl+S seguidos mandaban el mismo `base` y el segundo chocaba con
      // lo que acababa de escribir el primero (falso «cambió en disco»).
      let queue = Promise.resolve();
      // Mientras hay un guardado en camino, el panel en vivo no toma la huella nueva del disco como ajena.
      let inFlight = 0;
      let lastSaved = null;
      const enqueue = (job) => {
        inFlight += 1;
        const run = queue.then(job).finally(() => { inFlight -= 1; });
        queue = run.catch(() => {});
        return run;
      };
      return {
        get inFlight() { return inFlight; },
        /** Lo último que la vista escribió encima del archivo abierto (para comparar con lo que venga después). */
        get lastSaved() { return lastSaved; },
        setBase(value) { base = value; },
        get base() { return base; },
        get pending() { return pending; },
        save(name, data) { return enqueue(() => post(name, data, null)); },
        /** Lo pendiente del conflicto, en un archivo hermano nuevo (el servidor elige el nombre). */
        saveCopy() { return enqueue(() => (pending ? post(pending.name, pending.data, "copy") : false)); },
        /** Lo pendiente del conflicto, encima de lo que hay en disco. */
        overwrite() { return enqueue(() => (pending ? post(pending.name, pending.data, "force") : false)); },
      };
    }

    /** Cada cuánto el panel mira si el archivo cambió en disco (ruta /stat: fecha, tamaño y huella). */
    const LIVE_POLL_MS = 2000;
    const DIFF_EXTS = new Set(["xlsx", "xlsm", "xls", "csv", "tsv", "ods", "docx", "dotx", "doc", "odt", "rtf", "pptx", "deckcraft"]);

    /**
     * Vigía del archivo abierto: avisa `onChange(sha)` cuando la huella del disco deja de ser la que
     * tiene la vista (`saver.base`). No mira con la pestaña oculta, sin huella base, con un guardado
     * propio en camino ni mientras `isBusy()` (recargando, comparando).
     */
    function createDiskWatch({ fetchImpl, address, saver, timers, isHidden, isBusy, onChange, intervalMs = LIVE_POLL_MS }) {
      let alive = true;
      let timer = null;
      const query = new URLSearchParams({ session: address.sessionId, path: address.path }).toString();
      const schedule = () => { if (alive) timer = timers.setTimeout(tick, intervalMs); };
      async function tick() {
        if (!alive) return;
        if (!isHidden() && !isBusy() && saver.base && saver.inFlight === 0) {
          try {
            const res = await fetchImpl(`${API}/stat?${query}`, { credentials: "same-origin", cache: "no-store" });
            if (res.ok) {
              const body = await res.json();
              if (alive && body && typeof body.sha256 === "string" && body.sha256 !== saver.base && saver.inFlight === 0 && !isBusy()) onChange(body.sha256);
            }
          } catch (_) { /* sin red o servidor reiniciando: se vuelve a mirar en el próximo ciclo */ }
        }
        schedule();
      }
      schedule();
      return () => { alive = false; if (timer !== null && timers.clearTimeout) timers.clearTimeout(timer); };
    }

    /** Lista corta de cambios para la franja del panel. */
    function changesSummary(changes) {
      if (!changes) return "";
      const head = `Cambió en disco · ${changes.at}`;
      if (changes.unknown) return `${head} · se cargó la versión nueva`;
      const parts = [];
      if (changes.kind === "word" || changes.kind === "deck") {
        const unit = changes.kind === "word" ? ["párrafo editado", "párrafos editados"] : ["diapositiva editada", "diapositivas editadas"];
        const unitAdd = changes.kind === "word" ? ["agregado", "agregados"] : ["agregada", "agregadas"];
        const unitDel = changes.kind === "word" ? ["quitado", "quitados"] : ["quitada", "quitadas"];
        if (changes.edited > 0) parts.push(`${changes.edited} ${changes.edited === 1 ? unit[0] : unit[1]}`);
        if (changes.added > 0) parts.push(`${changes.added} ${changes.added === 1 ? unitAdd[0] : unitAdd[1]}`);
        if (changes.removed > 0) parts.push(`${changes.removed} ${changes.removed === 1 ? unitDel[0] : unitDel[1]}`);
        if (parts.length === 0) parts.push("mismo texto (cambió el formato u otra cosa)");
        return `${head} · ${parts.join(" · ")}`;
      }
      const edited = typeof changes.edited === "number" ? changes.edited : changes.total;
      const recalculated = typeof changes.recalculated === "number" ? changes.recalculated : 0;
      if (edited > 0) parts.push(`${edited} ${edited === 1 ? "celda editada" : "celdas editadas"}`);
      if (recalculated > 0) parts.push(`${recalculated} ${recalculated === 1 ? "recalculada" : "recalculadas"}`);
      if (changes.sheetsAdded && changes.sheetsAdded.length) parts.push(`${changes.sheetsAdded.length === 1 ? "hoja nueva" : "hojas nuevas"}: ${changes.sheetsAdded.join(", ")}`);
      if (changes.sheetsRemoved && changes.sheetsRemoved.length) parts.push(`${changes.sheetsRemoved.length === 1 ? "hoja quitada" : "hojas quitadas"}: ${changes.sheetsRemoved.join(", ")}`);
      if (parts.length === 0) parts.push("mismos valores (cambió el formato u otra cosa)");
      return `${head} · ${parts.join(" · ")}`;
    }

    function connectGridcraft({ win, frame, bytes, name, saver, onState }) {
      const listener = (event) => {
        if (!frame.contentWindow || event.source !== frame.contentWindow) return;
        if (event.origin !== win.location.origin) return;
        const data = event.data || {};
        if (data.type === "gridcraft:ready") {
          const copy = bytes.slice();
          frame.contentWindow.postMessage({ type: "gridcraft:open", name, bytes: copy.buffer }, win.location.origin, [copy.buffer]);
          onState({ tone: "ok", text: READY_TEXT, ready: true });
        } else if (data.type === "gridcraft:save" && data.bytes) {
          saver.save(String(data.name || name), new Uint8Array(data.bytes));
        } else if (data.type === "gridcraft:dirty") {
          onState({ dirty: Boolean(data.dirty) });
        } else if (data.type === "gridcraft:failed") {
          onState({ tone: "error", text: `GridCraft no pudo arrancar: ${data.error || "error desconocido"}` });
        }
      };
      win.addEventListener("message", listener);
      return () => win.removeEventListener("message", listener);
    }

    /**
     * WordCraft/DeckCraft: interceptar el guardado (sin selector de archivos, la app «descarga» con un
     * <a download> de un blob) y entregar el archivo soltándolo en el lienzo.
     */
    function installSaveShim(appWin, onFile, onError) {
      try { appWin.showSaveFilePicker = undefined; } catch (_) { /* propiedad no escribible: la app cae igual al <a download> */ }
      const proto = appWin.HTMLAnchorElement && appWin.HTMLAnchorElement.prototype;
      if (!proto || proto.__dshOfficePatched) return;
      const click = proto.click;
      proto.click = function patchedClick() {
        const href = this.href || "";
        if (this.hasAttribute && this.hasAttribute("download") && href.startsWith("blob:")) {
          const fileName = this.getAttribute("download") || "documento";
          appWin.fetch(href)
            .then((res) => {
              if (res && res.ok === false) throw new Error(`HTTP ${res.status}`);
              return res.arrayBuffer();
            })
            .then((buffer) => onFile(fileName, new Uint8Array(buffer)))
            .catch((error) => { if (onError) onError(error); });
          return undefined;
        }
        return click.call(this);
      };
      proto.__dshOfficePatched = true;
    }

    function dropFile(appWin, bytes, name) {
      const canvas = appWin.document.querySelector("canvas");
      if (!canvas) return false;
      const transfer = new appWin.DataTransfer();
      transfer.items.add(new appWin.File([bytes], name));
      canvas.dispatchEvent(new appWin.DragEvent("dragover", { dataTransfer: transfer, bubbles: true, cancelable: true }));
      canvas.dispatchEvent(new appWin.DragEvent("drop", { dataTransfer: transfer, bubbles: true, cancelable: true }));
      return true;
    }

    /** Atajos con Ctrl/Cmd que cambian el documento (pegar, cortar, deshacer, formato). */
    const EDIT_SHORTCUTS = new Set(["v", "x", "z", "y", "b", "i", "u", "Backspace", "Delete", "Enter"]);

    function isEditKey(event) {
      const key = String(event.key || "");
      if (event.ctrlKey || event.metaKey) return EDIT_SHORTCUTS.has(key.length === 1 ? key.toLowerCase() : key);
      return key.length === 1 || key === "Backspace" || key === "Delete" || key === "Enter" || key === "Tab";
    }

    /**
     * WordCraft y DeckCraft no avisan si hay cambios sin guardar (GridCraft sí, por su puente). Se
     * aproxima mirando el teclado de la app: una tecla que edita, pegar, cortar o soltar marca «●»;
     * cualquier clic o tecla la marca como tocada, para que «Reabrir» pida confirmación.
     */
    function watchEdits(appWin, { onEdit, onTouch }) {
      const doc = appWin && appWin.document;
      if (!doc || typeof doc.addEventListener !== "function") return () => {};
      const listeners = [
        ["keydown", (event) => { if (isEditKey(event)) onEdit(); else if (!/^(Shift|Control|Alt|Meta|CapsLock)$/.test(String(event.key || ""))) onTouch(); }],
        ["pointerdown", () => onTouch()],
        ["paste", () => onEdit()],
        ["cut", () => onEdit()],
        ["drop", () => onEdit()],
      ];
      for (const [type, fn] of listeners) doc.addEventListener(type, fn, true);
      return () => { for (const [type, fn] of listeners) doc.removeEventListener(type, fn, true); };
    }

    function connectDropApp({ app, frame, bytes, name, saver, onState, timers }) {
      let cancelled = false;
      let started = false;
      let unwatch = () => {};
      const start = () => {
        if (started || cancelled) return;
        const appWin = frame.contentWindow;
        // El iframe recién insertado tiene un about:blank inicial «completo»: hay que esperar a la app.
        let href = "";
        try { href = String(appWin && appWin.location && appWin.location.href); } catch (_) { return; }
        if (!href.includes(`/web/${app.id}/`)) return;
        if (!appWin.document || appWin.document.readyState !== "complete") return;
        started = true;
        installSaveShim(
          appWin,
          (fileName, data) => saver.save(fileName, data),
          (error) => onState({ tone: "error", text: `No se pudo leer el archivo entregado por ${app.label}: ${error && error.message ? error.message : String(error)}` }),
        );
        const deadline = timers.now() + WAIT_APP_MS;
        const poll = () => {
          if (cancelled) return;
          if (!appWin.wasmBindings) {
            if (timers.now() > deadline) { onState({ tone: "error", text: `${app.label} no terminó de cargar.` }); return; }
            timers.setTimeout(poll, 100);
            return;
          }
          // La app necesita un cuadro dibujado antes de aceptar archivos soltados. Con la pestaña o el
          // panel ocultos el navegador no dibuja: se espera a dos cuadros para no soltar en el vacío.
          const raf = typeof appWin.requestAnimationFrame === "function" ? (fn) => appWin.requestAnimationFrame(() => fn()) : (fn) => fn();
          timers.setTimeout(() => raf(() => raf(() => {
            if (cancelled) return;
            if (dropFile(appWin, bytes, name)) {
              onState({ tone: "ok", text: READY_TEXT, ready: true });
              unwatch = watchEdits(appWin, { onEdit: () => onState({ dirty: true, touched: true }), onTouch: () => onState({ touched: true }) });
            } else {
              onState({ tone: "error", text: `${app.label} cargó sin lienzo: no se pudo abrir el archivo.` });
            }
          })), SETTLE_MS);
        };
        poll();
      };
      frame.addEventListener("load", start);
      start();
      return () => { cancelled = true; unwatch(); frame.removeEventListener("load", start); };
    }

    /**
     * Las tres apps dibujan en un lienzo que se queda con Tab y Shift+Tab (sangría, celda siguiente):
     * sin salida, el teclado queda atrapado en el iframe. F6 o Shift+F6 dentro de la app devuelven el
     * foco a la barra del panel (lo anuncia el título del iframe).
     */
    function isFocusEscapeKey(event) {
      return Boolean(event) && String(event.key) === "F6" && !event.ctrlKey && !event.altKey && !event.metaKey;
    }

    function panelFocusTarget(frame) {
      const root = frame && typeof frame.closest === "function" ? frame.closest("[data-dsh-office]") : null;
      return root ? root.querySelector("[data-dsh-office-actions] button") : null;
    }

    function installFocusEscape(frame) {
      if (!frame) return () => {};
      let doc = null;
      const onKey = (event) => {
        if (!isFocusEscapeKey(event)) return;
        const target = panelFocusTarget(frame);
        if (!target) return;
        event.preventDefault();
        event.stopPropagation();
        target.focus();
      };
      const attach = () => {
        let next = null;
        try { next = frame.contentDocument || null; } catch (_) { next = null; }
        if (next === doc) return;
        if (doc) doc.removeEventListener("keydown", onKey, true);
        doc = next && typeof next.addEventListener === "function" ? next : null;
        if (doc) doc.addEventListener("keydown", onKey, true);
      };
      if (typeof frame.addEventListener === "function") frame.addEventListener("load", attach);
      attach();
      return () => {
        if (typeof frame.removeEventListener === "function") frame.removeEventListener("load", attach);
        if (doc) doc.removeEventListener("keydown", onKey, true);
        doc = null;
      };
    }

    function connectApp(options) {
      const disconnect = options.app.id === "gridcraft" ? connectGridcraft(options) : connectDropApp(options);
      const release = installFocusEscape(options.frame);
      return () => { release(); disconnect(); };
    }

    /** Pide a la app del iframe que guarde enviando Ctrl+S al lienzo o documento enfocado. */
    function requestFrameSave(app, frame) {
      const appWin = frame && frame.contentWindow;
      const doc = (frame && frame.contentDocument) || (appWin && appWin.document);
      if (!appWin || !doc) return false;
      try {
        const canvas = typeof doc.querySelector === "function" ? doc.querySelector("canvas") : null;
        if (canvas && typeof canvas.focus === "function") canvas.focus();
        else if (typeof appWin.focus === "function") appWin.focus();
        const target = canvas || doc.activeElement || doc.body || doc;
        if (typeof appWin.KeyboardEvent === "function" && typeof target.dispatchEvent === "function") {
          target.dispatchEvent(new appWin.KeyboardEvent("keydown", { key: "s", code: "KeyS", keyCode: 83, which: 83, ctrlKey: true, bubbles: true, cancelable: true }));
          return true;
        }
      } catch (_) { /* iframe no accesible */ }
      return false;
    }

    function reduceState(prev, patch) {
      // Sin cambios, el mismo objeto: React no vuelve a dibujar (cada tecla en la app avisa «tocado»).
      if (Object.keys(patch).every((key) => Object.is(prev[key], patch[key]))) return prev;
      return { ...prev, ...patch };
    }

    /**
     * Ruta absoluta (con «/») a partir de la de better-sidebar, que llega relativa al cwd de su scope
     * cuando el archivo se abre desde una tarjeta de `present`. Su ruta /sidebar/file exige absolutas.
     */
    function absoluteIn(cwd, p) {
      const value = String(p || "");
      const slashes = (s) => s.replace(/\\/g, "/");
      if (/^[A-Za-z]:[\\/]/.test(value) || value.startsWith("/") || value.startsWith("\\\\")) return value.startsWith("\\\\") ? value : slashes(value);
      if (!cwd) return value;
      return `${slashes(String(cwd)).replace(/\/+$/, "")}/${slashes(value).replace(/^(\.\/)+|^\/+/, "")}`;
    }

    /** La misma dirección de /sidebar/file con la ruta absoluta (el resto de los parámetros intactos). */
    function mediaUrlFor(mediaUrl, absolutePath) {
      const url = new URL(mediaUrl, "http://dsh.local");
      url.searchParams.set("path", absolutePath);
      return `${url.pathname}?${url.searchParams.toString()}`;
    }

    /** Cuerpo del visor del host (sidebar.right.tab.document): el host ya leyó los bytes. */
    function makeBody(app, deps) {
      const View = makeView(app, deps);
      return function OfficeDocument(props) {
        const content = props.content;
        return h(View, {
          address: parseFileAddress(props.resourceAddress),
          bytes: content && content.kind === "bytes" ? content.data : null,
        });
      };
    }

    /**
     * Visor para dsh-better-sidebar, que se queda con las aperturas de archivos del panel derecho y solo
     * consulta sus propios visores: baja los bytes de su ruta /sidebar/file y usa la misma vista.
     */
    function makeBetterViewer(app, deps) {
      const View = makeView(app, deps);
      return function OfficeBetterViewer(props) {
        const [loaded, setLoaded] = React.useState({ key: "", bytes: null, error: null });
        const [round, setRound] = React.useState(0);
        const requestRef = React.useRef(0);
        const scope = props.scope || {};
        const absolutePath = absoluteIn(scope.cwd, props.path);
        // La respuesta solo vale para este archivo: si cambia la ruta (o el reintento
        // supersede la solicitud), lo que llegue tarde de otro archivo se ignora.
        const key = (props.mediaUrl || "") + "\n" + absolutePath;
        const retry = () => {
          // Al reintentar se deja el estado de error enseguida: el nodo de reintento sale
          // de la vista mientras la solicitud está en camino (no puede clicarse dos veces).
          setLoaded((prev) => ({ key, bytes: prev && prev.key === key ? prev.bytes : null, error: null }));
          setRound((n) => n + 1);
        };
        React.useEffect(() => {
          let alive = true;
          const requested = requestRef.current + 1;
          requestRef.current = requested;
          const fresh = () => alive && requestRef.current === requested;
          if (!props.mediaUrl) { setLoaded({ key, bytes: null, error: "sin dirección del archivo" }); return () => { alive = false; }; }
          setLoaded((prev) => ({ key, bytes: prev && prev.key === key ? prev.bytes : null, error: null }));
          deps.fetch(mediaUrlFor(props.mediaUrl, absolutePath), { credentials: "same-origin", cache: "no-store" })
            .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(`HTTP ${res.status}`))))
            .then((buffer) => { if (fresh()) setLoaded({ key, bytes: new Uint8Array(buffer), error: null }); })
            .catch((error) => { if (fresh()) setLoaded({ key, bytes: null, error: error.message }); });
          return () => { alive = false; };
        }, [props.mediaUrl, absolutePath, round]);
        // Mientras carga (o si la respuesta de otro archivo quedó descartada) se ignora
        // lo que haya guardado: nunca se pinta el error ni los bytes de otro archivo.
        const current = loaded && loaded.key === key ? loaded : { bytes: null, error: null };
        if (current.error) {
          // Sin mediaUrl no hay contra qué reintentar: el error se anuncia una vez
          // (role="alert") y no se ofrece botón.
          return h("div", { "data-dsh-office": app.id, "data-dsh-office-missing": "" },
            h("div", { "data-dsh-office-bar": "", role: "group", "aria-label": `Barra de ${app.label}` },
              h("span", { "data-dsh-office-state": "error", role: "alert" }, `No se pudo leer el archivo: ${current.error}`),
              props.mediaUrl
                ? h("span", { "data-dsh-office-actions": "" },
                  h("button", { type: "button", title: "Volver a leer el archivo", onClick: retry }, "Reintentar"))
                : null));
        }
        // En camino de éxito (carga inicial o reintento) sigue el visor completo, con
        // sus acciones: el reintento no tapa la barra del visor una vez leídos los bytes.
        const address = scope.sessionId ? { scope: "session", sessionId: scope.sessionId, path: absolutePath } : undefined;
        return h(View, { address, bytes: current.bytes, onReload: retry });
      };
    }

    function makeView(app, deps) {
      return function OfficeView(props) {
        const address = props.address;
        const bytes = props.bytes || null;
        const frameRef = React.useRef(null);
        const saverRef = React.useRef(null);
        // Contenido nuevo (el host recargó el archivo) → iframe nuevo: la app abre de cero.
        const contentRef = React.useRef({ bytes: null, id: 0 });
        if (contentRef.current.bytes !== bytes) contentRef.current = { bytes, id: contentRef.current.id + 1 };
        const [state, setState] = React.useState({ tone: "busy", text: `Abriendo en ${app.label}…`, dirty: false });
        const [status, setStatus] = React.useState(null);
        const [generation, setGeneration] = React.useState(0);
        const update = React.useCallback((patch) => setState((prev) => reduceState(prev, patch)), []);

        React.useEffect(() => {
          let alive = true;
          loadStatus(deps.fetch).then((value) => { if (alive) setStatus(value); }, (error) => { if (alive) setStatus({ loadError: error.message }); });
          return () => { alive = false; };
        }, []);

        const installed = status && status.apps && status.apps[app.id];
        const available = Boolean(installed && installed.web);

        React.useEffect(() => {
          const frame = frameRef.current;
          if (!frame || !bytes || !available) return undefined;
          let cancelled = false;
          let disconnect = () => {};
          const name = baseName(address ? address.path : "documento");
          const saver = createSaver({ address, appId: app.id, fetchImpl: deps.fetch, onState: update });
          saverRef.current = saver;
          update({ tone: "busy", text: `Abriendo en ${app.label}…`, dirty: false, touched: false, reloadArmed: false, conflict: false });
          startAfterBase({
            bytes, crypto: deps.crypto, saver,
            start: () => { disconnect = connectApp({ app, win: deps.window, frame, bytes, name, saver, onState: update, timers: deps.timers }); },
            onState: update,
            cancelled: () => cancelled,
          });
          return () => { cancelled = true; disconnect(); };
        }, [bytes, address && address.sessionId, address && address.path, available, generation]);

        // Panel en vivo: si otro cambia el archivo (el agente con `excel`, la app de escritorio), sin
        // cambios sin guardar acá se compara con lo que se veía, se recarga y se listan las celdas.
        const stateRef = React.useRef(state);
        stateRef.current = state;
        const busyRef = React.useRef(false);
        // Bytes nuevos (recarga terminada) → se vuelve a mirar el disco.
        React.useEffect(() => { busyRef.current = false; }, [bytes]);
        const live = Boolean(address && address.scope === "session" && bytes && available && props.onReload);
        React.useEffect(() => {
          if (!live) return undefined;
          const onChange = async () => {
            busyRef.current = true;
            const current = stateRef.current;
            const edited = current.dirty || (app.id !== "gridcraft" && current.touched);
            if (edited || current.conflict) {
              // No se pisa lo que la persona está editando: avisa y deja «Reabrir».
              update({ tone: "warn", text: "El archivo cambió en disco (quizá el agente) y esta vista tiene cambios sin guardar. «Reabrir» trae la versión nueva y descarta los tuyos." });
              return;
            }
            const at = hhmm(new Date());
            let changes = { at, unknown: true };
            if (DIFF_EXTS.has(extOf(address.path))) {
              try {
                const previous = (saverRef.current && saverRef.current.lastSaved) || bytes;
                const query = new URLSearchParams({ session: address.sessionId, path: address.path }).toString();
                const res = await deps.fetch(`${API}/diff?${query}`, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/octet-stream" }, body: previous });
                const body = await res.json().catch(() => null);
                if (res.ok && body && Array.isArray(body.changes)) changes = { ...body, at };
              } catch (_) { /* sin lista: igual se recarga */ }
            }
            update({ changes, changesOpen: Boolean(current.changesOpen) });
            props.onReload();
          };
          return createDiskWatch({
            fetchImpl: deps.fetch,
            address,
            saver: saverRef.current || { base: null, inFlight: 0 },
            timers: deps.timers,
            isHidden: () => Boolean(deps.window && deps.window.document && deps.window.document.visibilityState === "hidden"),
            isBusy: () => busyRef.current || !saverRef.current,
            onChange,
          });
        }, [live, bytes, address && address.sessionId, address && address.path]);

        // Cerrar o recargar la pestaña del navegador con cambios sin guardar pide confirmación (la del
        // navegador: no se puede cambiar su texto). Solo mientras haya cambios marcados.
        const unsaved = Boolean(state.dirty);
        React.useEffect(() => {
          const win = deps.window;
          if (!unsaved || !win || typeof win.addEventListener !== "function") return undefined;
          const onBeforeUnload = (event) => {
            event.preventDefault();
            event.returnValue = "";
            return "";
          };
          win.addEventListener("beforeunload", onBeforeUnload);
          return () => win.removeEventListener("beforeunload", onBeforeUnload);
        }, [unsaved]);

        // Con cambios sin guardar (o posibles, en Word y PowerPoint), «Reabrir» pide un segundo clic.
        const reloadTimerRef = React.useRef(null);
        React.useEffect(() => () => { if (reloadTimerRef.current !== null) deps.timers.clearTimeout(reloadTimerRef.current); }, []);
        const holdEnter = (event) => { if (event.key === "Enter" && event.repeat) event.preventDefault(); };
        const reopen = (event) => {
          // El botón armado es el mismo: el segundo clic de un doble clic (o Enter sostenido) no descarta.
          if (event && event.detail > 1) return;
          if ((state.dirty || state.touched) && !state.reloadArmed) {
            update({ reloadArmed: true });
            if (reloadTimerRef.current !== null) deps.timers.clearTimeout(reloadTimerRef.current);
            reloadTimerRef.current = deps.timers.setTimeout(() => { reloadTimerRef.current = null; update({ reloadArmed: false }); }, 4000);
            return;
          }
          if (reloadTimerRef.current !== null) { deps.timers.clearTimeout(reloadTimerRef.current); reloadTimerRef.current = null; }
          update({ reloadArmed: false });
          if (props.onReload) props.onReload();
          else setGeneration((n) => n + 1);
        };

        const openDesktop = () => {
          if (!address || address.scope !== "session") return;
          const query = new URLSearchParams({ session: address.sessionId, path: address.path, app: app.id });
          deps.fetch(`${API}/open-app?${query.toString()}`, { method: "POST", credentials: "same-origin" })
            .then((res) => res.json().then((body) => ({ res, body })))
            .then(({ res, body }) => update(res.ok ? { tone: "ok", text: `Abierto en ${app.label} de escritorio` } : { tone: "error", text: body.error || `HTTP ${res.status}` }))
            .catch((error) => update({ tone: "error", text: error.message }));
        };

        if (status && status.loadError) {
          return h("div", { "data-dsh-office": app.id, "data-dsh-office-missing": "" },
            h("p", { role: "alert" }, `No se pudo consultar el estado de ${app.label}: ${status.loadError}. Vuelve a cargar el panel para reintentar.`));
        }
        if (!status || !bytes) {
          return h("div", { "data-dsh-office": app.id, "data-dsh-office-missing": "", "aria-busy": "true" },
            h("p", { role: "status" }, h("span", { className: "cldesh-ui-spinner", "data-dsh-office-spinner": "", "aria-hidden": "true" }), `Preparando ${app.label}…`));
        }
        if (!available) {
          const reason = status.error ? status.error : `${app.label} no está instalado (versión web).`;
          return h("div", { "data-dsh-office": app.id, "data-dsh-office-missing": "" },
            h("p", { role: "status" }, reason),
            status.error ? null : h("p", null, "Instálalo con scripts/install-craft.ps1 en el perfil web de CLDESH y recarga."));
        }
        const canSave = Boolean(address && address.scope === "session");
        return h("div", { "data-dsh-office": app.id, "aria-busy": state.tone === "busy" ? "true" : "false" },
          h("div", {
            "data-dsh-office-bar": "", role: "group", "aria-label": `Barra de ${app.label}`,
            onKeyDown: (event) => { if (event && event.key === "Escape" && state.reloadArmed) { event.preventDefault(); event.stopPropagation(); update({ reloadArmed: false }); } },
          },
            h("span", { "data-dsh-office-app": "", title: address && address.path ? address.path : undefined },
              `${app.label}${installed && installed.version ? ` ${installed.version}` : ""}`,
              // El nombre del archivo en la barra: con varios documentos abiertos se sabe cuál es cuál.
              address && address.path ? h("span", { "data-dsh-office-file": "" }, baseName(address.path)) : null),
            h("span", { "data-dsh-office-state": state.tone || "", "data-dirty": state.dirty ? "" : undefined, title: state.text, role: "status", "aria-live": "polite", "aria-atomic": "true" },
              state.tone === "busy" ? h("span", { className: "cldesh-ui-spinner", "data-dsh-office-spinner": "", "aria-hidden": "true" }) : null,
              state.dirty ? h("span", { "aria-hidden": "true", "data-dsh-office-dot": "" }, "● ") : null,
              state.dirty ? h("span", { "data-dsh-office-sr": "" }, "Cambios sin guardar. ") : null,
              canSave ? state.text : "Solo lectura: el archivo no pertenece a un chat"),
            h("span", { "data-dsh-office-actions": "" },
              canSave && state.ready && !state.conflict
                ? h("button", { type: "button", disabled: state.tone === "busy", title: "Guardar cambios en el espacio de trabajo (Ctrl+S)", onClick: () => requestFrameSave(app, frameRef.current) }, "Guardar")
                : null,
              state.conflict && canSave ? h("button", { type: "button", disabled: state.tone === "busy", title: "Guardar tus cambios en un archivo nuevo al lado, sin tocar el del disco", onClick: () => saverRef.current && saverRef.current.saveCopy() }, "Guardar copia") : null,
              state.conflict && canSave ? h("button", { type: "button", disabled: state.tone === "busy", title: "Reemplazar lo que hay en disco con tus cambios", onClick: () => saverRef.current && saverRef.current.overwrite() }, "Sobrescribir") : null,
              state.reloadArmed
                ? h("button", { type: "button", disabled: state.tone === "busy", "data-dsh-office-confirm": "", title: "La vista puede tener cambios sin guardar: otro clic los descarta y abre el archivo como está en disco (Esc cancela)", onClick: reopen, onKeyDown: holdEnter }, "¿Descartar cambios?")
                : h("button", { type: "button", disabled: state.tone === "busy", title: "Volver a abrir el archivo como está en disco", onClick: reopen, onKeyDown: holdEnter }, "Reabrir"),
              installed && installed.desktop && canSave ? h("button", { type: "button", disabled: state.tone === "busy", title: `Abrir en ${app.label} de escritorio`, onClick: openDesktop }, "Abrir en escritorio") : null)),
          state.changes ? h("div", { "data-dsh-office-changes": "", role: "status", "aria-label": "Cambios en disco" },
            h("div", { "data-dsh-office-changes-head": "" },
              h("button", {
                type: "button",
                "aria-expanded": state.changesOpen ? "true" : "false",
                disabled: !(state.changes.changes && state.changes.changes.length),
                title: state.changes.kind === "word" ? "Ver qué párrafos cambiaron" : state.changes.kind === "deck" ? "Ver qué diapositivas cambiaron" : "Ver qué celdas cambiaron",
                onClick: () => update({ changesOpen: !state.changesOpen }),
              }, changesSummary(state.changes)),
              h("button", { type: "button", "data-dsh-office-changes-close": "", title: "Ocultar la lista de cambios", "aria-label": "Ocultar la lista de cambios", onClick: () => update({ changes: null, changesOpen: false }) }, "×")),
            state.changesOpen && state.changes.changes && state.changes.changes.length
              ? h("ol", null,
                  ...state.changes.changes.map((c, idx) => h("li", { key: c.label ? `${c.label}:${idx}` : `${c.sheet}!${c.cell}`, "data-kind": c.kind || "edit" },
                    h("code", null, c.label || `${c.sheet}!${c.cell}`),
                    c.kind === "calc" ? h("span", { "data-calc": "", title: "Misma fórmula, otro resultado: cambió por otra celda" }, "recalculada") : null,
                    c.kind === "add" ? h("span", { "data-calc": "" }, state.changes.kind === "deck" ? "agregada" : "agregado") : null,
                    c.kind === "remove" ? h("span", { "data-calc": "" }, state.changes.kind === "deck" ? "quitada" : "quitado") : null,
                    c.kind === "add" ? null : h("span", { "data-before": "" }, c.before === "" ? "(vacía)" : c.before),
                    c.kind === "add" || c.kind === "remove" ? null : h("span", { "aria-hidden": "true" }, "→"),
                    c.kind === "add" || c.kind === "remove" ? null : h("span", { "data-dsh-office-sr": "" }, "pasó a"),
                    c.kind === "remove" ? null : h("span", { "data-after": "" }, c.after === "" ? "(vacía)" : c.after))),
                  state.changes.truncated ? h("li", { "data-more": "" }, `…y ${state.changes.total - state.changes.changes.length} más`) : null)
              : null) : null,
          h("iframe", {
            key: `${generation}:${contentRef.current.id}`,
            ref: frameRef,
            "data-dsh-office-frame": "",
            src: frameUrl(app),
            title: `${app.label} (${app.office}). F6 vuelve a la barra del panel`,
            allow: "clipboard-read; clipboard-write; fullscreen",
          }));
      };
    }

    const CSS = `
[data-dsh-office]{--dsh-office-danger:#A8392F;--dsh-office-warn:#8A5A00;--dsh-office-ok:#1A7F37;--dsh-office-ring:var(--cldesh-focus, #1F6B42);display:flex;flex-direction:column;height:100%;min-height:420px;min-width:0;background:var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-primary));color:var(--dsw-alias-label-primary);font-size:12px}
body[data-ds-dark-theme] [data-dsh-office]{--dsh-office-danger:#E5735F;--dsh-office-warn:#E0A33A;--dsh-office-ok:#3FB950;--dsh-office-ring:var(--cldesh-focus, #62BE8A)}
[data-dsh-office-bar]{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;padding:4px 8px;border-bottom:1px solid var(--dsw-alias-border-l2);min-height:28px}
[data-dsh-office-app]{font-weight:600;white-space:nowrap;display:inline-flex;align-items:baseline;gap:6px;min-width:0;max-width:100%}
[data-dsh-office-file]{font-weight:400;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;min-width:0;max-width:28ch}
[data-dsh-office-file]::before{content:"·";margin-right:6px;color:var(--dsw-alias-label-secondary)}
/* Estado de guardado de un vistazo: punto de cambios sin guardar en tono de aviso, ✓ al guardar. */
[data-dsh-office-dot]{color:var(--cldesh-warn, var(--dsh-office-warn));font-weight:700}
[data-dsh-office-state="ok"]:not([data-dirty])::before{content:"✓ ";color:var(--dsh-office-ok);font-weight:700}
[data-dsh-office-state]{flex:1 1 160px;min-width:0;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;color:var(--dsw-alias-label-secondary)}
[data-dsh-office-state="error"]{color:var(--dsh-office-danger)}
[data-dsh-office-state="warn"]{color:var(--dsh-office-warn)}
[data-dsh-office-actions]{display:flex;flex-wrap:wrap;gap:4px;margin-left:auto}
[data-dsh-office-actions] button{font:inherit;padding:2px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:inherit;cursor:pointer;white-space:nowrap}
[data-dsh-office-actions] button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.14))}
[data-dsh-office-actions] button:disabled{opacity:.48;cursor:not-allowed}
[data-dsh-office-actions] button[data-dsh-office-confirm]{border-color:var(--dsh-office-warn);color:var(--dsh-office-warn)}
[data-dsh-office-changes]{border-bottom:1px solid var(--dsw-alias-border-l2);background:rgb(var(--cldesh-accent-rgb,47 138 87)/.08);max-height:40%;overflow:auto;flex:0 0 auto}
[data-dsh-office-changes-head]{display:flex;align-items:center;gap:4px;padding:3px 8px}
[data-dsh-office-changes-head] > button:first-child{all:unset;flex:1 1 auto;min-width:0;cursor:pointer;color:var(--dsw-alias-label-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;border-radius:4px}
[data-dsh-office-changes-head] > button:first-child:disabled{cursor:default}
[data-dsh-office-changes-head] > button:first-child[aria-expanded]:not(:disabled)::before{content:"▸ ";color:var(--dsw-alias-label-secondary)}
[data-dsh-office-changes-head] > button:first-child[aria-expanded="true"]::before{content:"▾ "}
/* #1F6B42 sobre la barra oscura daba 2,6:1: el anillo sigue al tema. */
[data-dsh-office-actions] button:focus-visible,[data-dsh-office-changes] button:focus-visible{outline:2px solid var(--dsh-office-ring);outline-offset:1px}
[data-dsh-office-changes-close]{all:unset;width:20px;height:20px;display:inline-flex;align-items:center;justify-content:center;border-radius:4px;cursor:pointer;color:var(--dsw-alias-label-secondary)}
[data-dsh-office-changes-close]:hover{background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.14))}
[data-dsh-office-changes] ol{list-style:none;margin:0;padding:0 8px 6px 22px;display:grid;gap:2px}
[data-dsh-office-changes] li{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 6px;min-width:0}
[data-dsh-office-changes] li code{font-family:var(--cldesh-mono, ui-monospace, monospace);font-size:11px;color:var(--dsw-alias-label-secondary)}
[data-dsh-office-changes] [data-before]{text-decoration:line-through;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
[data-dsh-office-changes] [data-after]{font-weight:600;overflow-wrap:anywhere}
[data-dsh-office-changes] li[data-kind="calc"] [data-after]{font-weight:400}
[data-dsh-office-changes] [data-calc]{font-size:10.5px;padding:0 5px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.14));color:var(--dsw-alias-label-secondary)}
/* El fondo lo pone el tema: el blanco fijo se veía como un recuadro claro en tema oscuro. */
[data-dsh-office-frame]{flex:1;width:100%;min-height:0;border:0;background:var(--dsw-alias-bg-base,transparent)}
[data-dsh-office-missing]{padding:16px;gap:4px;color:var(--dsw-alias-label-secondary)}
[data-dsh-office-sr]{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0}
/* La marca y su animación las publica dsh-cldesh-ui (lib/logo.js); sin él queda un punto. */
.cldesh-ui-spinner{
  display:inline-flex;flex:none;align-items:center;justify-content:center;
  width:1em;height:1em;font-size:var(--cldesh-spinner-size,15px);line-height:1;
  color:var(--cldesh-accent-text,#1F6B42);font-style:normal;
}
.cldesh-ui-spinner::before{
  content:"";display:block;width:1em;height:1em;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards;
}
@media (prefers-reduced-motion:reduce){
  .cldesh-ui-spinner::before{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}
}
/* 12 px: la marca va dentro de un párrafo de 13 px («Preparando Word…»), junto a un texto que no cambia. */
[data-dsh-office-spinner]{--cldesh-spinner-size:12px;margin-right:6px;vertical-align:-2px}
@media (pointer: coarse), (max-width: 760px){[data-dsh-office-actions] button{min-height:44px;padding:0 12px}[data-dsh-office-changes-head] > button:first-child{min-height:44px}[data-dsh-office-changes-close]{width:44px;height:44px}}
/* Entrada suave MOTION 2: el aviso de cambios se desvanece en 150 ms. */
[data-dsh-office-changes]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
[data-dsh-office-changes]{@starting-style{opacity:0;transform:translateY(4px)}}
[data-dsh-office-actions] button:active{transform:translateY(1px)}
@media (prefers-reduced-motion: reduce){[data-dsh-office-changes]{transition:none;transform:none}}
@media (prefers-reduced-motion: reduce){[data-dsh-office-actions] button:active{transform:none}}
`;

    function installCss(ctx) {
      if (typeof document === "undefined" || !document || typeof document.createElement !== "function") return;
      ctx.effect(() => {
        const tag = document.createElement("style");
        tag.dataset.plugin = "dsh-office";
        tag.textContent = CSS;
        document.head.appendChild(tag);
        return () => tag.remove();
      }, "dsh-office: estilos");
    }

    function registerPreviews(host, deps) {
      const disposers = [];
      for (const app of Object.values(APPS)) {
        const entries = [{ id: `dsh-office/${app.id}`, extensions: app.extensions, priority: "extension" }];
        // CSV/TSV: GridCraft queda como alternativa en el selector; la vista de texto sigue primera.
        if (app.alternate.length) entries.push({ id: `dsh-office/${app.id}-alt`, extensions: app.alternate, priority: "builtin" });
        for (const entry of entries) {
          disposers.push(host.documentPreviews.register({ ...entry, title: () => `${app.label} (${app.office})`, loading: "bytes-complete" }));
          disposers.push(host.slots.register({ name: DOC_SLOT, key: entry.id }, makeBody(app, deps)));
        }
      }
      return () => { for (const dispose of disposers.reverse()) { try { dispose(); } catch (_) { /* nada */ } } };
    }

    /** Visores de dsh-better-sidebar (sin CSV/TSV: ahí su vista de texto es la mejor por defecto). */
    function registerBetterViewers(betterSidebar, deps) {
      const disposers = Object.values(APPS).map((app) => betterSidebar.registerFileViewer({
        id: `dsh-office:${app.id}`,
        title: () => `${app.label} (${app.office})`,
        exts: app.extensions,
        priority: 10,
        fetchStrategy: "mediaUrl",
        component: makeBetterViewer(app, deps),
      }));
      return () => { for (const dispose of disposers.reverse()) { try { dispose(); } catch (_) { /* nada */ } } };
    }

    function apply(ctx) {
      const deps = {
        fetch: (...args) => window.fetch(...args),
        window,
        crypto: typeof window !== "undefined" ? window.crypto : undefined,
        timers: { setTimeout: (fn, ms) => window.setTimeout(fn, ms), clearTimeout: (id) => window.clearTimeout(id), now: () => Date.now() },
      };
      installCss(ctx);
      ctx.inject(["documentPreviews"], (injected) => injected.slots.inject(DOC_SLOT, () => registerPreviews(injected, deps)));
      ctx.inject(["betterSidebar"], (injected) => injected.effect(() => registerBetterViewers(injected.betterSidebar, deps), "dsh-office: visores de better-sidebar"));
    }

    exports.apply = apply;
    exports.inject = ["slots"];
    exports.__test = {
      APPS,
      createDiskWatch,
      changesSummary,
      LIVE_POLL_MS,
      DOC_SLOT,
      parseFileAddress,
      baseName,
      frameUrl,
      saveUrl,
      sha256Hex,
      startAfterBase,
      createSaver,
      connectGridcraft,
      connectDropApp,
      connectApp,
      requestFrameSave,
      installFocusEscape,
      isFocusEscapeKey,
      installSaveShim,
      dropFile,
      isEditKey,
      watchEdits,
      reduceState,
      registerPreviews,
      registerBetterViewers,
      absoluteIn,
      mediaUrlFor,
      makeBody,
      makeView,
      makeBetterViewer,
      resetStatus: () => { statusPromise = null; },
      loadStatus,
    };
    return module.exports;
  }
});
