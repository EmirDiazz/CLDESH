window.__ModuleLoader__.load({
  id: "dsh-git-worktree",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const h = React.createElement;

    const PKG = "dsh-git-worktree";
    const KIND = "git-worktree";
    const TAB_ID = "dsh-git-worktree";
    const ROUTE_PREFIX = "dsh-git-worktree/";
    const POLL_MS = 8000;
    const FILTER_FROM = 12;
    const MAX_DIFF_LINES = 3000;
    const EXPAND_ALL_MAX = 20;
    const FILE_ADDRESS_PREFIX = "dsh-resource://file/";

    const KINDS = {
      modified: { letter: "M", label: "Modificado" },
      added: { letter: "A", label: "Agregado al índice" },
      untracked: { letter: "U", label: "Sin seguimiento" },
      deleted: { letter: "D", label: "Eliminado" },
      renamed: { letter: "R", label: "Renombrado" },
      typechange: { letter: "T", label: "Cambió de tipo" },
      conflict: { letter: "!", label: "En conflicto" }
    };

    /** Divide un diff unificado de git en bloques con números de línea; ignora las cabeceras. */
    function parseUnifiedDiff(text) {
      const hunks = [];
      let current = null;
      let oldNo = 0;
      let newNo = 0;
      for (const line of String(text || "").split(/\r?\n/)) {
        const head = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@(.*)$/.exec(line);
        if (head) {
          oldNo = Number(head[1]);
          newNo = Number(head[2]);
          current = { oldStart: oldNo, newStart: newNo, context: head[3].trim(), lines: [] };
          hunks.push(current);
          continue;
        }
        if (!current) continue;
        const sign = line[0];
        if (sign === "+") current.lines.push({ t: "+", text: line.slice(1), oldNo: null, newNo: newNo++ });
        else if (sign === "-") current.lines.push({ t: "-", text: line.slice(1), oldNo: oldNo++, newNo: null });
        else if (sign === " ") current.lines.push({ t: "=", text: line.slice(1), oldNo: oldNo++, newNo: newNo++ });
        else if (sign === "\\") current.lines.push({ t: "note", text: line.slice(2), oldNo: null, newNo: null });
        else if (line.startsWith("diff --git ")) current = null;
      }
      return hunks;
    }

    function splitName(value) {
      const text = String(value);
      const index = text.lastIndexOf("/");
      return index < 0 ? { name: text, dir: "" } : { name: text.slice(index + 1), dir: text.slice(0, index) };
    }

    function formatCount(value) {
      try {
        return Number(value).toLocaleString("es-AR");
      } catch {
        return String(value);
      }
    }

    function filesLabel(count) {
      return formatCount(count) + (count === 1 ? " archivo" : " archivos");
    }

    function encodeSegment(segment) {
      return encodeURIComponent(segment).replace(/%3A/gi, ":");
    }

    /**
     * Dirección `dsh-resource://file/session/…` con la que el chat abre un archivo en la barra
     * derecha (dsh-client-ui-chat `fileAddressFor`): relativa a la carpeta de la conversación si
     * cae dentro; si no, absoluta.
     */
    function fileAddress(sessionId, cwd, root, relative) {
      const clean = (value) => String(value || "").replace(/\\/g, "/").replace(/\/+$/, "");
      const absolute = clean(root) + "/" + relative;
      const base = clean(cwd);
      const local = base !== "" && absolute.startsWith(base + "/") ? absolute.slice(base.length + 1) : absolute;
      return FILE_ADDRESS_PREFIX + "session/" + encodeSegment(sessionId) + "/" + local.split("/").map(encodeSegment).join("/");
    }

    function branchLabel(branch) {
      if (!branch) return "";
      if (branch.detached) return "HEAD separado" + (branch.oid ? " (" + String(branch.oid).slice(0, 7) + ")" : "");
      return branch.head || "";
    }

    function syncLabel(branch) {
      if (!branch || !branch.upstream) return "";
      const parts = [];
      if (branch.ahead > 0) parts.push("↑" + branch.ahead);
      if (branch.behind > 0) parts.push("↓" + branch.behind);
      return parts.join(" ");
    }

    function matchesFilter(file, filter, kind) {
      if (kind && file.kind !== kind) return false;
      const query = filter.trim().toLowerCase();
      return query === "" || file.path.toLowerCase().includes(query);
    }

    /** Cuántos archivos hay de cada tipo, en el orden de KINDS (solo los que aparecen). */
    function kindCounts(files) {
      const counts = new Map();
      for (const file of files) counts.set(file.kind, (counts.get(file.kind) || 0) + 1);
      return Object.keys(KINDS).filter((kind) => counts.has(kind)).map((kind) => ({ kind, count: counts.get(kind), label: KINDS[kind].label, letter: KINDS[kind].letter }));
    }

    /** Clave del diff guardado: si cambian las cifras del archivo, se vuelve a pedir. */
    function diffKey(file) {
      return file.path + "|" + file.kind + "|" + file.added + "|" + file.removed;
    }

    function errorMessage(response, fallback) {
      const error = response && response.error;
      if (error && typeof error.message === "string" && error.message) return error.message;
      return fallback;
    }

    const CSS = [
      ".dgw-root{--dgw-add:#1A7F37;--dgw-del:var(--cldesh-error,#BF4D43);--dgw-accent:var(--cldesh-accent-solid,#1F6B42);--dgw-ring:var(--cldesh-focus,#1F6B42);--dgw-ren:#3F6AA8;--dgw-muted:var(--dsw-alias-label-secondary,var(--cldesh-muted,#5F5F5B))}",
      "body[data-ds-dark-theme] .dgw-root{--dgw-add:#3FB950;--dgw-accent:var(--cldesh-accent,#62BE8A);--dgw-ring:var(--cldesh-focus,#62BE8A);--dgw-ren:#8FB0E0}",
      ".dgw-root{display:flex;flex-direction:column;flex:auto;min-height:0;min-width:0;width:100%;font-size:13px;color:var(--dsw-alias-label-primary,inherit)}",
      ".dgw-head{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-bottom:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.3))}",
      ".dgw-row{display:flex;align-items:center;gap:8px;min-width:0}",
      ".dgw-branch{display:flex;align-items:center;gap:6px;min-width:0;flex:auto;font-weight:600}",
      ".dgw-branch-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dgw-arrow{color:var(--dgw-muted);font-weight:400}",
      ".dgw-meta{color:var(--dgw-muted);font-size:12px;white-space:nowrap}",
      ".dgw-add{color:var(--dgw-add);font-size:12px;white-space:nowrap;font-variant-numeric:tabular-nums}",
      ".dgw-del{color:var(--dgw-del);font-size:12px;white-space:nowrap;font-variant-numeric:tabular-nums}",
      ".dgw-btn{font:inherit;font-size:12px;padding:3px 9px;border-radius:6px;border:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.4));background:transparent;color:inherit;cursor:pointer;flex:none}",
      ".dgw-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15))}",
      ".dgw-btn:disabled{opacity:.45;cursor:default}",
      ".dgw-btn:focus-visible,.dgw-file-toggle:focus-visible,.dgw-open:focus-visible,.dgw-filter:focus-visible{outline:2px solid var(--dgw-ring);outline-offset:1px}",
      ".dgw-kinds{flex-wrap:wrap}",
      ".dgw-chip{display:inline-flex;align-items:center;gap:5px;white-space:nowrap;font:inherit;font-size:12px;padding:2px 8px;border-radius:999px;border:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.4));background:transparent;color:inherit;cursor:pointer}",
      ".dgw-chip:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}",
      ".dgw-chip[aria-pressed=true]{border-color:var(--dgw-ring);background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15));font-weight:600}",
      ".dgw-chip:focus-visible{outline:2px solid var(--dgw-ring);outline-offset:1px}",
      ".dgw-filter{font:inherit;font-size:12px;flex:auto;min-width:0;padding:4px 8px;border-radius:6px;border:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.4));background:transparent;color:inherit}",
      ".dgw-scroll{flex:auto;min-height:0;overflow:auto;padding:4px 0 16px}",
      ".dgw-note{color:var(--dgw-muted);padding:10px 12px;margin:0}",
      ".dgw-error{color:var(--dgw-del);padding:8px 12px;margin:0}",
      ".dgw-file{border-bottom:.5px solid var(--dsw-alias-border-l5,rgba(128,128,128,.15))}",
      ".dgw-file-head{display:flex;align-items:center;gap:6px;padding:0 8px 0 4px;min-width:0}",
      ".dgw-file-head:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}",
      ".dgw-file-toggle{display:flex;align-items:center;gap:6px;flex:auto;min-width:0;padding:6px 4px;background:none;border:0;color:inherit;font:inherit;text-align:left;cursor:pointer}",
      ".dgw-chevron{width:12px;flex:none;color:var(--dgw-muted);font-size:10px}",
      ".dgw-letter{width:14px;flex:none;font-family:ui-monospace,Consolas,monospace;font-size:11px;font-weight:600;text-align:center}",
      ".dgw-letter[data-kind=modified]{color:var(--dgw-accent)}",
      ".dgw-letter[data-kind=added],.dgw-letter[data-kind=untracked]{color:var(--dgw-add)}",
      ".dgw-letter[data-kind=deleted],.dgw-letter[data-kind=conflict]{color:var(--dgw-del)}",
      ".dgw-letter[data-kind=renamed],.dgw-letter[data-kind=typechange]{color:var(--dgw-ren)}",
      ".dgw-name{flex:none;max-width:70%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dgw-file[data-kind=deleted] .dgw-name{text-decoration:line-through;opacity:.75}",
      ".dgw-dir{flex:1 1 0;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dgw-muted);font-size:12px}",
      ".dgw-open{flex:none;font:inherit;font-size:11px;padding:1px 6px;border-radius:5px;border:.5px solid transparent;background:none;color:var(--dgw-muted);cursor:pointer;opacity:0}",
      ".dgw-file-head:hover .dgw-open,.dgw-open:focus-visible{opacity:1;border-color:var(--dsw-alias-border-l4,rgba(128,128,128,.4))}",
      "@media (hover:none){.dgw-open{opacity:1}}",
      ".dgw-diff{overflow:auto;max-height:480px;font-family:ui-monospace,Consolas,monospace;font-size:12px;border-top:.5px solid var(--dsw-alias-border-l5,rgba(128,128,128,.15))}",
      ".dgw-hunk-head{background:rgba(128,128,128,.12);color:var(--dgw-muted);padding:2px 8px;white-space:pre}",
      ".dgw-line{display:flex;white-space:pre;min-width:max-content}",
      ".dgw-line[data-t=\"+\"]{background:rgba(63,164,91,.16)}",
      ".dgw-line[data-t=\"-\"]{background:rgba(224,82,82,.16)}",
      ".dgw-line[data-t=note]{color:var(--dgw-muted);font-style:italic}",
      ".dgw-no{width:42px;flex:none;text-align:right;padding-right:6px;color:var(--dgw-muted);user-select:none}",
      ".dgw-sign{width:14px;flex:none;user-select:none}",
      ".dgw-diff-note{color:var(--dgw-muted);padding:6px 12px;margin:0;font-size:12px}",
      ".dgw-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px}",
      ".dgw-spin{display:inline-block;flex:none;width:14px;height:14px;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards}",
      ".dgw-loading{display:flex;align-items:center;gap:8px}",
      ".dgw-retry{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-right:12px}",
      "@media (pointer:coarse),(max-width:760px){.dgw-btn,.dgw-file-toggle,.dgw-open,.dgw-filter,.dgw-chip{min-height:44px}.dgw-btn{padding:6px 12px}.dgw-open{opacity:1;padding:4px 10px}.dgw-name{max-width:55%}}",
      "@media (prefers-reduced-motion:reduce){.dgw-spin{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}}"
    ].join("\n");

    function injectStyle() {
      try {
        if (document.querySelector("style[data-plugin-css=\"" + PKG + "\"]")) return () => {};
        const tag = document.createElement("style");
        tag.dataset.plugin = PKG;
        tag.dataset.pluginCss = PKG;
        tag.textContent = CSS;
        document.head.appendChild(tag);
        return () => {
          try {
            tag.remove();
          } catch {
            // ya retirado
          }
        };
      } catch {
        return () => {};
      }
    }

    function BranchIcon(props) {
      const size = (props && props.size) || 14;
      return h("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", className: props && props.className },
        h("path", { d: "M5 3.5v9 M5 12.5a1.5 1.5 0 1 0 0 .01 M5 3.5a1.5 1.5 0 1 0 0 .01 M11 5.5a1.5 1.5 0 1 0 0 .01 M11 7c0 2.5-6 2-6 5", stroke: "currentColor", strokeWidth: 1.2, strokeLinecap: "round", strokeLinejoin: "round" })
      );
    }

    // Sondeo encadenado: una lectura por vez, sin latir oculto y con relectura al mostrarse.
    function startWorktreePolling(refresh, doc, schedule = setTimeout, cancel = clearTimeout) {
      let timer, pending, wake = null, stopped = false;
      const visible = () => doc?.visibilityState !== "hidden";
      function kick(manual = false) {
        cancel(timer);
        if (stopped || !visible()) return;
        if (pending) {
          if (manual === true) wake = true;
          else if (wake !== true) wake = false;
          return pending;
        }
        pending = Promise.resolve().then(() => refresh(manual === true)).then(() => {}, () => {})
          .finally(() => {
            pending = undefined;
            if (stopped || !visible()) { wake = null; return; }
            if (wake !== null) { const again = wake; wake = null; return kick(again); }
            timer = schedule(kick, POLL_MS);
          });
        return pending;
      }
      const onVisibility = () => { if (visible()) kick(false); else cancel(timer); };
      doc?.addEventListener?.("visibilitychange", onVisibility);
      kick();
      return { kick, stop() { stopped = true; cancel(timer); doc?.removeEventListener?.("visibilitychange", onVisibility); } };
    }

    /** Cargador redondo; el texto de al lado es lo que se anuncia. */
    function Spinner() {
      return h("span", { className: "dgw-spin", "aria-hidden": "true" });
    }

    /** Error con su salida: reintentar en el lugar, en vez de buscar el botón de arriba. */
    function Retry({ text, busy, onRetry }) {
      return h("div", { className: "dgw-retry" },
        h("p", { className: "dgw-error", role: "alert" }, text),
        typeof onRetry === "function"
          ? h("button", { type: "button", className: "dgw-btn", disabled: busy === true, onClick: onRetry }, busy ? h(Spinner) : null, "Reintentar")
          : null);
    }

    function DiffView({ entry, file, onRetry }) {
      // Parsear el diff en cada render (filtro, sondeo, otro archivo abierto) repetía el trabajo: se
      // guarda mientras el texto del diff sea el mismo. El hook va antes de cualquier return.
      const diffText = entry && entry.status === "ready" && entry.value ? entry.value.diff : "";
      const parsed = React.useMemo(() => parseUnifiedDiff(diffText), [diffText]);
      if (!entry || entry.status === "loading") return h("p", { className: "dgw-diff-note dgw-loading", role: "status" }, h(Spinner), "Cargando diff…");
      if (entry.status === "error") return h(Retry, { text: entry.error, onRetry: typeof onRetry === "function" ? () => onRetry(file) : undefined });
      const value = entry.value || {};
      if (value.binary) return h("p", { className: "dgw-diff-note" }, "Archivo binario: no se puede mostrar el diff.");
      const hunks = parsed;
      if (hunks.length === 0) return h("p", { className: "dgw-diff-note" }, file.kind === "deleted" ? "Archivo vacío eliminado." : "Sin diferencias de contenido.");
      let budget = MAX_DIFF_LINES;
      const shown = [];
      for (const hunk of hunks) {
        if (budget <= 0) break;
        const lines = hunk.lines.slice(0, budget);
        budget -= lines.length;
        shown.push({ ...hunk, lines });
      }
      const cut = value.truncated || budget <= 0;
      return h("div", { className: "dgw-diff", role: "region", "aria-label": "Diff de " + file.path },
        shown.map((hunk, index) => h("div", { key: index },
          h("div", { className: "dgw-hunk-head" }, "@@ -" + hunk.oldStart + " +" + hunk.newStart + " @@" + (hunk.context ? " " + hunk.context : "")),
          hunk.lines.map((line, i) => h("div", { key: i, className: "dgw-line", "data-t": line.t },
            h("span", { className: "dgw-no" }, line.oldNo == null ? "" : String(line.oldNo)),
            h("span", { className: "dgw-no" }, line.newNo == null ? "" : String(line.newNo)),
            h("span", { className: "dgw-sign" }, line.t === "=" || line.t === "note" ? " " : line.t),
            h("span", null, line.text)
          ))
        )),
        cut ? h("p", { className: "dgw-diff-note" }, "Diff recortado: es demasiado largo para mostrarlo entero.") : null
      );
    }

    function FileRow({ file, open, entry, onToggle, onOpen, onRetry }) {
      const parts = splitName(file.path);
      const meta = KINDS[file.kind] || { letter: "?", label: file.kind };
      const counts = file.binary
        ? [h("span", { key: "b", className: "dgw-meta" }, "binario")]
        : file.added == null
          ? []
          : [h("span", { key: "a", className: "dgw-add" }, "+" + formatCount(file.added)), h("span", { key: "d", className: "dgw-del" }, "−" + formatCount(file.removed))];
      return h("div", { className: "dgw-file", "data-kind": file.kind },
        h("div", { className: "dgw-file-head" },
          h("button", { type: "button", className: "dgw-file-toggle", "aria-expanded": open, title: file.path + " · " + meta.label, onClick: () => onToggle(file) },
            h("span", { className: "dgw-chevron", "aria-hidden": "true" }, open ? "▾" : "▸"),
            h("span", { className: "dgw-letter", "data-kind": file.kind, "aria-label": meta.label }, meta.letter),
            h("span", { className: "dgw-name" }, parts.name),
            h("span", { className: "dgw-dir" }, parts.dir),
            counts
          ),
          file.kind === "deleted" || typeof onOpen !== "function"
            ? null
            : h("button", { type: "button", className: "dgw-open", title: "Abrir " + file.path, onClick: () => onOpen(file) }, "Abrir")
        ),
        open ? h(DiffView, { entry, file, onRetry }) : null
      );
    }

    function makeBody(getRpc, getSidebar) {
      return function GitWorktreeBody(props) {
        const sessionId = props && typeof props.sessionId === "string" ? props.sessionId : undefined;
        let visible = true;
        if (props && typeof props.useTabInfo === "function") {
          try {
            const info = props.useTabInfo();
            visible = !(info && info.tab && info.tab.visible === false);
          } catch {
            visible = true;
          }
        }
        const [state, setState] = React.useState({ status: "loading", value: null, error: "" });
        const [openPaths, setOpenPaths] = React.useState(() => new Set());
        const [diffs, setDiffs] = React.useState(() => new Map());
        const [filter, setFilter] = React.useState("");
        const [kindFilter, setKindFilter] = React.useState("");
        const [refreshing, setRefreshing] = React.useState(false);
        // Aviso de «no se pudo abrir»: el fallo de la vista previa se tragaba y el botón «Abrir» no
        // hacía nada, así que la persona volvía a pulsarlo.
        const [openError, setOpenError] = React.useState("");
        const alive = React.useRef(true);
        const lastSignature = React.useRef("");
        const generation = React.useRef(0);
        const abortRef = React.useRef(null);
        const pollRef = React.useRef(null);
        const diffPending = React.useRef(new Map());
        const diffWanted = React.useRef(new Map());
        const loadDiffRef = React.useRef(null);

        // manual: Actualizar o Reintentar; solo entonces el botón muestra el cargador (el sondeo no parpadea).
        const refresh = React.useCallback((manual) => {
          if (typeof sessionId !== "string") return Promise.resolve();
          const token = generation.current;
          const current = () => alive.current && token === generation.current;
          const fail = (message) => setState((s) => (s.status === "error" && s.error === message ? s : { ...s, status: "error", error: message }));
          let rpc;
          try { rpc = getRpc(); } catch { rpc = undefined; }
          if (manual === true) setRefreshing(true);
          if (typeof rpc !== "function") {
            if (current()) {
              fail("La conexión con CLDESH no está disponible.");
              if (manual === true) setRefreshing(false);
            }
            return Promise.resolve();
          }
          return Promise.resolve()
            .then(() => rpc("status", { sessionId }, abortRef.current ? abortRef.current.signal : undefined))
            .finally(() => { if (current() && manual === true) setRefreshing(false); })
            .then((response) => {
              if (!current()) return;
              if (response && response.ok === true && response.value) {
                // El sondeo cada pocos segundos trae casi siempre el mismo estado: sin cambios, sin re-render.
                const signature = JSON.stringify(response.value);
                const changed = signature !== lastSignature.current;
                lastSignature.current = signature;
                setState((s) => (!changed && s.status === "ready" ? s : { status: "ready", value: response.value, error: "" }));
              }
              else fail(errorMessage(response, "No se pudo leer el repositorio."));
            }, () => {
              if (current()) fail("No se pudo leer el repositorio.");
            });
        }, [sessionId]);

        React.useEffect(() => {
          alive.current = true;
          generation.current += 1;
          setRefreshing(false);
          const controller = typeof AbortController === "function" ? new AbortController() : undefined;
          abortRef.current = controller;
          const leave = () => {
            alive.current = false;
            if (controller) controller.abort();
            if (abortRef.current === controller) abortRef.current = null;
          };
          if (!visible) return leave;
          const poll = startWorktreePolling(refresh, typeof document === "undefined" ? undefined : document);
          pollRef.current = poll;
          return () => {
            leave();
            poll.stop();
            pollRef.current = null;
          };
        }, [refresh, visible]);

        const loadDiff = React.useCallback((file) => {
          const key = diffKey(file);
          let rpc;
          try { rpc = getRpc(); } catch { rpc = undefined; }
          if (typeof rpc !== "function") return;
          const token = generation.current;
          diffWanted.current.set(file.path, { token, key, file });
          const flight = diffPending.current.get(file.path);
          if (flight && flight.token === token) return;
          diffPending.current.set(file.path, { token, key });
          setDiffs((current) => new Map(current).set(file.path, { key, status: "loading" }));
          const settle = (build) => {
            const own = diffPending.current.get(file.path);
            if (!own || own.token !== token || own.key !== key) return;
            diffPending.current.delete(file.path);
            if (!alive.current || token !== generation.current) return;
            const wanted = diffWanted.current.get(file.path);
            if (wanted && wanted.token === token && wanted.key !== key) {
              loadDiffRef.current(wanted.file);
              return;
            }
            diffWanted.current.delete(file.path);
            setDiffs((current) => new Map(current).set(file.path, build()));
          };
          Promise.resolve()
            .then(() => rpc("diff", { sessionId, path: file.path }, abortRef.current ? abortRef.current.signal : undefined))
            .then((response) => {
              const entry = response && response.ok === true
                ? { key, status: "ready", value: response.value }
                : { key, status: "error", error: errorMessage(response, "No se pudo leer el diff.") };
              settle(() => entry);
            }, () => {
              settle(() => ({ key, status: "error", error: "No se pudo leer el diff." }));
            });
        }, [sessionId]);
        loadDiffRef.current = loadDiff;

        const files = state.value && Array.isArray(state.value.files) ? state.value.files : [];

        // Un diff abierto se vuelve a pedir si el archivo cambió desde la última vez (otro +/−).
        React.useEffect(() => {
          if (!visible) return;
          for (const file of files) {
            if (!openPaths.has(file.path)) continue;
            const entry = diffs.get(file.path);
            const key = diffKey(file);
            const flight = diffPending.current.get(file.path);
            const loading = Boolean(flight && flight.token === generation.current && flight.key === key);
            if (!entry || entry.key !== key || (entry.status === "loading" && !loading)) loadDiff(file);
          }
        }, [files, openPaths, diffs, visible, loadDiff]);

        const onToggle = React.useCallback((file) => {
          setOpenPaths((current) => {
            const next = new Set(current);
            if (next.has(file.path)) next.delete(file.path);
            else next.add(file.path);
            return next;
          });
        }, []);

        let sidebar;
        try { sidebar = getSidebar(); } catch { sidebar = undefined; }
        const wake = () => {
          if (typeof sessionId !== "string") return Promise.resolve();
          setRefreshing(true);
          return pollRef.current ? pollRef.current.kick(true) : refresh(true);
        };
        const onOpen = sidebar && typeof sidebar.openResource === "function" && state.value && state.value.root
          ? (file) => {
              try {
                sidebar.openResource(fileAddress(sessionId, state.value.cwd, state.value.root, file.path));
                setOpenError("");
              } catch (error) {
                setOpenError("No se pudo abrir " + file.path + ": " + (error && error.message ? error.message : "la vista previa no acepta este archivo") + ".");
              }
            }
          : undefined;

        const value = state.value;
        const kinds = React.useMemo(() => kindCounts(files), [files]);
        const activeKind = kinds.some((item) => item.kind === kindFilter) ? kindFilter : "";
        const visibleFiles = files.filter((file) => matchesFilter(file, filter, activeKind));
        let content;
        if (typeof sessionId !== "string") content = h("p", { className: "dgw-note" }, "Abre una conversación para ver su repositorio.");
        else if (state.status === "loading") content = h("p", { className: "dgw-note dgw-loading", role: "status" }, h(Spinner), "Leyendo el repositorio…");
        else if (state.status === "error" && !value) content = h(Retry, { text: state.error, busy: refreshing, onRetry: wake });
        else if (value && value.repo === false) content = h("p", { className: "dgw-note" }, "La carpeta de esta conversación no es un repositorio git.");
        else if (files.length === 0) content = h("p", { className: "dgw-note" }, "Sin cambios: el árbol de trabajo coincide con el último commit.");
        else if (visibleFiles.length === 0) content = h("p", { className: "dgw-note" }, "Ningún archivo coincide con el filtro.");
        else content = visibleFiles.map((file) => h(FileRow, {
          key: file.path,
          file,
          open: openPaths.has(file.path),
          entry: diffs.get(file.path),
          onToggle,
          onOpen,
          onRetry: loadDiff
        }));

        const repo = value && value.repo === true;
        const totals = repo ? value.totals : null;
        const sync = repo ? syncLabel(value.branch) : "";
        return h("div", { className: "dgw-root", "data-git-worktree": true },
          h("div", { className: "dgw-head" },
            h("div", { className: "dgw-row" },
              h("span", { className: "dgw-branch", title: repo && value.branch && value.branch.upstream ? "Sigue a " + value.branch.upstream : undefined },
                h(BranchIcon, null),
                repo ? h("span", { className: "dgw-branch-name" }, branchLabel(value.branch)) : h("span", { className: "dgw-branch-name" }, "Árbol de trabajo"),
                repo ? h("span", { className: "dgw-arrow" }, "→ árbol de trabajo") : null
              ),
              sync ? h("span", { className: "dgw-meta", title: "Commits adelante / atrás de " + value.branch.upstream }, sync) : null,
              h("button", { type: "button", className: "dgw-btn", disabled: refreshing, "aria-busy": refreshing ? "true" : undefined, onClick: wake }, refreshing ? h(Spinner) : null, "Actualizar")
            ),
            totals ? h("div", { className: "dgw-row" },
              h("span", { className: "dgw-meta" }, filesLabel(totals.files)),
              h("span", { className: "dgw-add" }, "+" + formatCount(totals.added)),
              h("span", { className: "dgw-del" }, "−" + formatCount(totals.removed)),
              h("span", { style: { flex: "auto" } }),
              // Expandir pide un diff por archivo: solo se ofrece con pocos archivos visibles.
              visibleFiles.length > 1 && visibleFiles.length <= EXPAND_ALL_MAX && visibleFiles.some((file) => !openPaths.has(file.path))
                ? h("button", { type: "button", className: "dgw-btn", "data-dgw-expand": "", onClick: () => setOpenPaths(new Set(visibleFiles.map((file) => file.path))) }, "Expandir todo")
                : null,
              openPaths.size > 0 ? h("button", { type: "button", className: "dgw-btn", onClick: () => setOpenPaths(new Set()) }, "Contraer todo") : null
            ) : null,
            // Con más de un tipo de cambio, chips para ver solo uno (clic otra vez para ver todos).
            kinds.length > 1 ? h("div", { className: "dgw-row dgw-kinds", role: "group", "aria-label": "Filtrar por tipo de cambio" },
              kinds.map((item) => h("button", {
                key: item.kind,
                type: "button",
                className: "dgw-chip",
                "data-kind": item.kind,
                "aria-pressed": activeKind === item.kind ? "true" : "false",
                title: activeKind === item.kind ? "Ver todos los archivos" : "Ver solo: " + item.label,
                onClick: () => setKindFilter(activeKind === item.kind ? "" : item.kind)
              }, h("span", { className: "dgw-letter", "data-kind": item.kind, "aria-hidden": "true" }, item.letter), item.label + " " + formatCount(item.count)))) : null,
            files.length >= FILTER_FROM ? h("div", { className: "dgw-row" },
              h("input", { type: "search", className: "dgw-filter", placeholder: "Filtrar por ruta", "aria-label": "Filtrar archivos por ruta", value: filter, onChange: (event) => setFilter(event.target.value) })
            ) : null
          ),
          h("div", { className: "dgw-scroll" },
            state.status === "error" && value ? h(Retry, { text: state.error, busy: refreshing, onRetry: wake }) : null,
            repo && value.truncated ? h("p", { className: "dgw-note" }, "Hay demasiados archivos: se muestran los primeros " + formatCount(files.length) + ".") : null,
            openError ? h("p", { className: "dgw-note", role: "status", "data-dgw-open-error": "" }, openError) : null,
            content
          )
        );
      };
    }

    function Title() {
      return h("span", null, "Árbol de trabajo");
    }

    const inject = ["slots", "sidebarRightTabs"];

    function apply(ctx) {
      const getService = (name) => {
        try {
          return typeof ctx.get === "function" ? ctx.get(name) : ctx[name];
        } catch {
          return undefined;
        }
      };
      const getRpc = () => {
        try {
          const connection = getService("connection");
          const rpc = connection && connection.rpc;
          if (!rpc || typeof rpc.call !== "function") return undefined;
          return (endpoint, payload, signal) => rpc.call("/api", ROUTE_PREFIX + endpoint, payload === undefined ? {} : payload, signal);
        } catch {
          return undefined;
        }
      };

      ctx.effect(injectStyle, PKG + ": styles");
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: TAB_ID,
        kind: KIND,
        priority: "extension",
        title: () => "Árbol de trabajo",
        guide: [{
          id: "worktree",
          order: 41,
          title: () => "Árbol de trabajo",
          description: () => "Rama actual y archivos cambiados en git, con el diff de cada uno.",
          icon: BranchIcon
        }]
      }), PKG + ": tab type");
      const Body = makeBody(getRpc, () => getService("sidebarRight"));
      ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
        name: "sidebar.right.pane.tab",
        key: TAB_ID
      }, Body)), PKG + ": tab body");
      ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab.title", () => ctx.slots.register({
        name: "sidebar.right.pane.tab.title",
        key: TAB_ID
      }, Title)), PKG + ": tab title");
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.__test = {
      parseUnifiedDiff,
      splitName,
      formatCount,
      filesLabel,
      fileAddress,
      branchLabel,
      syncLabel,
      matchesFilter,
      kindCounts,
      diffKey,
      errorMessage,
      startWorktreePolling,
      makeBody,
      KINDS,
      CSS,
      constants: { PKG, KIND, TAB_ID, ROUTE_PREFIX, POLL_MS, MAX_DIFF_LINES }
    };
    return module.exports;
  }
});
