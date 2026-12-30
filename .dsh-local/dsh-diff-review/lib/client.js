window.__ModuleLoader__.load({
  id: "dsh-diff-review",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const h = React.createElement;

    const PKG = "dsh-diff-review";
    const KIND = "diff-review";
    const TAB_ID = "dsh-diff-review";
    const ROUTE_PREFIX = "dsh-diff-review/";
    const POLL_MS = 5000;
    const CONTEXT_LINES = 3;
    const MAX_DP_CELLS = 4000000;
    const ACCEPT_PREFIX = "dsh-diff-review:accepted:";

    const STATUS_LABELS = {
      added: "Nuevo",
      modified: "Modificado",
      deleted: "Eliminado",
      unchanged: "Sin cambios",
      unknown: "No disponible"
    };
    const REASONS = {
      newer: "Se modificó en un turno posterior; revierte primero el más reciente.",
      damaged: "El registro previo está dañado.",
      large: "Archivo demasiado grande para restaurarlo."
    };

    function splitLines(text) {
      if (text === "") return [];
      const lines = text.split(/\r?\n/);
      if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
      return lines;
    }

    // Devuelve operaciones [{t: "=" | "+" | "-", a: línea}] por LCS con recorte de prefijo/sufijo.
    function diffLines(oldLines, newLines, maxCells = MAX_DP_CELLS) {
      let start = 0;
      while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start++;
      let endOld = oldLines.length;
      let endNew = newLines.length;
      while (endOld > start && endNew > start && oldLines[endOld - 1] === newLines[endNew - 1]) {
        endOld--;
        endNew--;
      }
      const ops = [];
      for (let i = 0; i < start; i++) ops.push({ t: "=", a: oldLines[i] });
      const a = oldLines.slice(start, endOld);
      const b = newLines.slice(start, endNew);
      if (a.length === 0 || b.length === 0 || (a.length + 1) * (b.length + 1) > maxCells) {
        for (const line of a) ops.push({ t: "-", a: line });
        for (const line of b) ops.push({ t: "+", a: line });
      } else {
        const width = b.length + 1;
        // Con un tope inyectable, el fixture puede ejercitar la ruta LCS sin 4 millones de celdas.
        const table = new Uint32Array((a.length + 1) * width);
        for (let i = a.length - 1; i >= 0; i--) {
          for (let j = b.length - 1; j >= 0; j--) {
            table[i * width + j] = a[i] === b[j]
              ? table[(i + 1) * width + j + 1] + 1
              : Math.max(table[(i + 1) * width + j], table[i * width + j + 1]);
          }
        }
        let i = 0;
        let j = 0;
        while (i < a.length && j < b.length) {
          if (a[i] === b[j]) {
            ops.push({ t: "=", a: a[i] });
            i++;
            j++;
          } else if (table[(i + 1) * width + j] >= table[i * width + j + 1]) {
            ops.push({ t: "-", a: a[i++] });
          } else {
            ops.push({ t: "+", a: b[j++] });
          }
        }
        while (i < a.length) ops.push({ t: "-", a: a[i++] });
        while (j < b.length) ops.push({ t: "+", a: b[j++] });
      }
      for (let i = endOld; i < oldLines.length; i++) ops.push({ t: "=", a: oldLines[i] });
      return ops;
    }

    // Agrupa las operaciones en bloques (hunks) con líneas de contexto.
    function toHunks(ops, context) {
      const keep = new Array(ops.length).fill(false);
      ops.forEach((op, index) => {
        if (op.t === "=") return;
        for (let k = Math.max(0, index - context); k <= Math.min(ops.length - 1, index + context); k++) keep[k] = true;
      });
      const hunks = [];
      let oldNo = 1;
      let newNo = 1;
      let current = null;
      ops.forEach((op, index) => {
        if (keep[index]) {
          if (!current) {
            current = { oldStart: oldNo, newStart: newNo, lines: [] };
            hunks.push(current);
          }
          current.lines.push({ t: op.t, text: op.a, oldNo: op.t === "+" ? null : oldNo, newNo: op.t === "-" ? null : newNo });
        } else {
          current = null;
        }
        if (op.t !== "+") oldNo++;
        if (op.t !== "-") newNo++;
      });
      return hunks;
    }

    function diffStats(ops) {
      let added = 0;
      let removed = 0;
      for (const op of ops) {
        if (op.t === "+") added++;
        else if (op.t === "-") removed++;
      }
      return { added, removed };
    }

    function textOf(image) {
      return image && image.state === "text" ? image.text : image && image.state === "absent" ? "" : null;
    }

    // El sondeo trae objetos nuevos cada vez aunque el contenido no cambie: el diff (LCS, cuadrático) se
    // guarda por huella de antes/después y se reusa. Tope de entradas para no crecer sin fin.
    const DIFF_CACHE_MAX = 200;
    const diffCache = new Map();

    function computeDiff(file) {
      const before = textOf(file.before);
      const after = textOf(file.after);
      if (before === null || after === null) return { comparable: false, hunks: [], added: 0, removed: 0 };
      const key = fingerprint(file.before) + ">" + fingerprint(file.after) + ":" + before.length + ":" + after.length;
      const cached = diffCache.get(key);
      if (cached) {
        diffCache.delete(key);
        diffCache.set(key, cached);
        return cached;
      }
      const ops = diffLines(splitLines(before), splitLines(after));
      const stats = diffStats(ops);
      const result = { comparable: true, hunks: markWordChanges(toHunks(ops, CONTEXT_LINES)), added: stats.added, removed: stats.removed };
      diffCache.set(key, result);
      if (diffCache.size > DIFF_CACHE_MAX) diffCache.delete(diffCache.keys().next().value);
      return result;
    }

    /**
     * Resaltado dentro de la línea: en un bloque de «-» seguido de otro de «+» del mismo tamaño, cada par
     * marca solo el tramo que cambió (prefijo y sufijo comunes quedan sin marcar). Barato: O(largo).
     */
    function wordSpan(oldText, newText) {
      const max = Math.min(oldText.length, newText.length);
      let start = 0;
      while (start < max && oldText[start] === newText[start]) start++;
      let end = 0;
      while (end < max - start && oldText[oldText.length - 1 - end] === newText[newText.length - 1 - end]) end++;
      // Si casi toda la línea cambió, marcarla entera no ayuda: sin resaltado.
      if (start + end < 3) return null;
      return { oldFrom: start, oldTo: oldText.length - end, newFrom: start, newTo: newText.length - end };
    }

    function markWordChanges(hunks) {
      for (const hunk of hunks) {
        const lines = hunk.lines;
        let i = 0;
        while (i < lines.length) {
          if (lines[i].t !== "-") { i++; continue; }
          let delEnd = i;
          while (delEnd < lines.length && lines[delEnd].t === "-") delEnd++;
          let addEnd = delEnd;
          while (addEnd < lines.length && lines[addEnd].t === "+") addEnd++;
          if (addEnd - delEnd === delEnd - i) {
            for (let k = 0; k < delEnd - i; k++) {
              const del = lines[i + k];
              const add = lines[delEnd + k];
              const span = wordSpan(del.text, add.text);
              if (!span) continue;
              del.mark = [span.oldFrom, span.oldTo];
              add.mark = [span.newFrom, span.newTo];
            }
          }
          i = addEnd;
        }
      }
      return hunks;
    }

    /** Texto de una línea del diff, con el tramo cambiado envuelto en <mark>. */
    function lineText(line) {
      if (!line.mark || line.mark[1] <= line.mark[0]) return line.text;
      const [from, to] = line.mark;
      return [line.text.slice(0, from), h("mark", { key: "m", className: "ddr-word" }, line.text.slice(from, to)), line.text.slice(to)];
    }

    function splitPath(value) {
      return String(value).split(/[\\/]+/).filter((part, index) => part !== "" || index === 0);
    }

    function commonDirectory(paths) {
      if (paths.length === 0) return [];
      const parts = paths.map((p) => splitPath(p).slice(0, -1));
      let common = parts[0];
      for (const next of parts.slice(1)) {
        let n = 0;
        while (n < common.length && n < next.length && common[n] === next[n]) n++;
        common = common.slice(0, n);
      }
      return common;
    }

    function relativePath(value, base) {
      const parts = splitPath(value);
      return parts.slice(base.length).join("/") || parts[parts.length - 1] || String(value);
    }

    const EXT_BADGES = Object.freeze({
      js: { label: "JS", kind: "js" },
      mjs: { label: "JS", kind: "js" },
      cjs: { label: "JS", kind: "js" },
      ts: { label: "TS", kind: "ts" },
      mts: { label: "TS", kind: "ts" },
      cts: { label: "TS", kind: "ts" },
      tsx: { label: "TS", kind: "ts" },
      jsx: { label: "JS", kind: "js" },
      md: { label: "M\u2193", kind: "md" },
      mdx: { label: "M\u2193", kind: "md" },
      yml: { label: "Y", kind: "yaml" },
      yaml: { label: "Y", kind: "yaml" },
      json: { label: "{}", kind: "json" },
      jsonc: { label: "{}", kind: "json" },
      css: { label: "#", kind: "css" },
      scss: { label: "#", kind: "css" },
      html: { label: "<>", kind: "html" },
      htm: { label: "<>", kind: "html" },
      ps1: { label: "$_", kind: "sh" },
      sh: { label: "$_", kind: "sh" },
      py: { label: "PY", kind: "py" }
    });

    function fileBadge(filePath) {
      const name = String(filePath || "").split(/[\\/]+/).pop() || "";
      const dot = name.lastIndexOf(".");
      const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
      return EXT_BADGES[ext] || { label: "\u2261", kind: "file" };
    }

    function splitFileAndDir(filePath) {
      const normalized = String(filePath || "").replace(/\\/g, "/");
      const slash = normalized.lastIndexOf("/");
      if (slash < 0) return { name: normalized, dir: "" };
      const name = normalized.slice(slash + 1) || normalized;
      let dir = normalized.slice(0, slash);
      if (/^[A-Za-z]:/.test(dir)) dir = "/" + dir[0].toLowerCase() + dir.slice(1);
      return { name, dir };
    }

    function netStatus(before, after, fallback) {
      if (!before || !after || before.state === "missing" || after.state === "missing") return "unknown";
      if (before.state === "absent" && after.state === "absent") return "unchanged";
      if (before.state === "absent") return "added";
      if (after.state === "absent") return "deleted";
      if (before.state === "text" && after.state === "text") return before.text === after.text ? "unchanged" : "modified";
      if ((before.state === "binary" || before.state === "large") && before.state === after.state) {
        return before.size === after.size && before.hash === after.hash ? "unchanged" : "modified";
      }
      return fallback || "modified";
    }

    function summarizeChanges(groups, acceptedSet) {
      if (!Array.isArray(groups) || groups.length === 0) return { files: [], totalAdded: 0, totalRemoved: 0 };
      const byPath = new Map();
      for (const group of groups) {
        if (!group || !Array.isArray(group.files)) continue;
        for (const file of group.files) {
          if (!file || typeof file.path !== "string") continue;
          const existing = byPath.get(file.path);
          if (!existing) {
            byPath.set(file.path, {
              path: file.path,
              groupId: group.id,
              before: file.before,
              after: file.after,
              status: file.status
            });
          } else {
            existing.before = file.before;
          }
        }
      }
      const files = [];
      let totalAdded = 0;
      let totalRemoved = 0;
      for (const entry of byPath.values()) {
        const status = netStatus(entry.before, entry.after, entry.status);
        if (status === "unchanged") continue;
        if (acceptedSet && acceptedSet.has(acceptKey(entry.groupId, { path: entry.path, after: entry.after }))) continue;
        const stats = computeDiff({ before: entry.before, after: entry.after });
        const parts = splitFileAndDir(entry.path);
        files.push({
          path: entry.path,
          name: parts.name,
          dir: parts.dir,
          badge: fileBadge(parts.name),
          groupId: entry.groupId,
          status,
          comparable: stats.comparable,
          added: stats.added,
          removed: stats.removed
        });
        totalAdded += stats.added;
        totalRemoved += stats.removed;
      }
      return { files, totalAdded, totalRemoved };
    }

    function fingerprint(image) {
      const text = image && image.state === "text" ? image.text : "";
      let hash = 5381;
      for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
      return (image ? image.state : "-") + ":" + (image && image.size !== undefined ? image.size : text.length) + ":" + (hash >>> 0).toString(36) + (image && image.hash ? ":" + image.hash : "");
    }

    function acceptKey(groupId, file) {
      return groupId + "|" + file.path + "|" + fingerprint(file.after);
    }

    function relativeTime(createdAt, now) {
      if (typeof createdAt !== "number") return "";
      const seconds = Math.max(0, Math.floor((now - createdAt) / 1000));
      // Los segundos quedarían quietos hasta el próximo sondeo.
      if (seconds < 60) return "hace un momento";
      if (seconds < 3600) return "hace " + Math.floor(seconds / 60) + " min";
      if (seconds < 86400) return "hace " + Math.floor(seconds / 3600) + " h";
      return "hace " + Math.floor(seconds / 86400) + " d";
    }

    function onBecameVisible(fn, onHidden) {
      if (typeof document === "undefined" || typeof document.addEventListener !== "function") return () => {};
      const listener = () => {
        if (document.visibilityState === "visible") fn();
        else if (typeof onHidden === "function") onHidden();
      };
      document.addEventListener("visibilitychange", listener);
      return () => document.removeEventListener("visibilitychange", listener);
    }

    // Ritmo del sondeo de `list`. La pestaña oculta no sondea (no hay nada que mirar); visible, el panel de
    // revisión va a POLL_MS mientras el turno trabaja o hay algo pendiente, y se espacia hasta IDLE_POLL_MS
    // cuando la respuesta no cambia y no hay nada en curso. El resumen sobre el composer no sondea mientras
    // la conversación está respondiendo: ahí las respuestas idénticas se acumulan y se espacian igual.
    const IDLE_POLL_MS = 30000;
    const HIDDEN_POLL_MS = 60000;
    /** `true` mientras algo de la vista cambia solo: el turno en curso y sus archivos pendientes. */
    function reviewActivity(value) {
      if (!value) return false;
      if (value.busy === true) return true;
      const groups = Array.isArray(value.groups) ? value.groups : [];
      return groups.some((group) => group && Array.isArray(group.files) && group.files.length > 0);
    }

    /**
     * Cuenta las respuestas idénticas seguidas y devuelve el intervalo siguiente. Un cambio (o una
     * actividad) lo devuelve al ritmo base; `visible: false` espera HIDDEN_POLL_MS.
     */
    function createPollPace() {
      let streak = 0;
      return {
        /** Anota una respuesta (el valor tal como llegó) y si la vista tenía actividad. */
        note(visible, changed, active) {
          if (visible === false) return HIDDEN_POLL_MS;
          if (changed || active) { streak = 0; return POLL_MS; }
          streak += 1;
          return Math.min(IDLE_POLL_MS, POLL_MS * 2 ** Math.max(0, streak - 1));
        },
        reset() { streak = 0; },
      };
    }

    /**
     * Un temporizador que se reprograma con el intervalo que devuelve `pace`. `run` es lo que se sondea;
     * se espera a que termine para no encadenar peticiones si una tarda más que el intervalo.
     * Devuelve una función para leer o cambiar el ritmo desde afuera (cambio de turno, «Actualizar»).
     */
    function startPoll(timer, run) {
      let stopped = false;
      let paused = false;
      let handle = null;
      let inFlight = false;
      let delay = POLL_MS;
      const loop = () => {
        handle = null;
        if (stopped || paused || inFlight) return undefined; // ya hay una vuelta en curso: al terminar, se reprograma sola
        inFlight = true;
        return Promise.resolve()
          .then(run)
          .catch(() => {})
          .then(() => {
            inFlight = false;
            if (!stopped && !paused && handle === null) handle = timer.setTimeout(loop, delay);
          });
      };
      handle = timer.setTimeout(loop, delay);
      return {
        stop() {
          stopped = true;
          if (handle !== null) timer.clearTimeout(handle);
          handle = null;
        },
        /** Oculta o en segundo plano: sin temporizador ni sondeo hasta `resume()` o `now()`. */
        pause() {
          paused = true;
          if (handle !== null) { timer.clearTimeout(handle); handle = null; }
        },
        /** Reanuda el ritmo normal si estaba en pausa (no lanza un sondeo inmediato). */
        resume() {
          if (stopped || !paused) return;
          paused = false;
          if (!inFlight && handle === null) handle = timer.setTimeout(loop, delay);
        },
        /** El próximo sondeo, en `ms`: alargarlo o acortarlo reprograma el temporizador pendiente. */
        setDelay(ms) {
          if (!(ms > 0) || stopped) return;
          if (ms === delay && handle !== null) return;
          delay = ms;
          // Con una vuelta en curso no se programa otra: `loop` la reprograma al terminar, con este `delay`.
          if (handle !== null && !paused) { timer.clearTimeout(handle); handle = timer.setTimeout(loop, delay); }
        },
        /** Vuelve a sondear ya (la persona tocó Actualizar o el turno terminó). */
        now() {
          if (stopped) return;
          delay = POLL_MS;
          paused = false;
          if (inFlight) return;
          if (handle !== null) { timer.clearTimeout(handle); handle = null; }
          loop();
        },
      };
    }

    /** Temporizadores reales; los tests inyectan los falsos. */
    const browserTimers = { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) };

    function sameList(a, b) {
      if (a === b) return true;
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
      return true;
    }

    function loadAccepted(sessionId) {
      try {
        const raw = window.localStorage.getItem(ACCEPT_PREFIX + sessionId);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string") : [];
      } catch {
        return [];
      }
    }

    function saveAccepted(sessionId, keys) {
      try {
        window.localStorage.setItem(ACCEPT_PREFIX + sessionId, JSON.stringify(keys.slice(-500)));
      } catch {
        // sin almacenamiento: el estado "aceptado" vive solo en memoria
      }
    }

    function errorMessage(response, fallback) {
      const error = response && response.error;
      if (error && typeof error.message === "string" && error.message) return error.message;
      return fallback;
    }

    const CSS = [
      ".ddr-root,.ddr-dock{--ddr-add:#1A7F37;--ddr-del:var(--cldesh-error,#BF4D43);--ddr-accent:var(--cldesh-accent-solid,#1F6B42);--ddr-ring:var(--cldesh-focus,#1F6B42);--ddr-muted:var(--dsw-alias-label-secondary,var(--cldesh-muted,#5F5F5B))}",
      "body[data-ds-dark-theme] .ddr-root,body[data-ds-dark-theme] .ddr-dock{--ddr-add:#3FB950;--ddr-accent:var(--cldesh-accent,#62BE8A);--ddr-ring:var(--cldesh-focus,#62BE8A)}",
      ".ddr-root{display:flex;flex-direction:column;flex:auto;min-height:0;min-width:0;width:100%;font-size:13px;color:var(--dsw-alias-label-primary,inherit)}",
      ".ddr-head{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:10px 12px;border-bottom:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.3))}",
      ".ddr-title{font-weight:600;flex:auto}",
      ".ddr-scroll{flex:auto;min-height:0;overflow:auto;padding:8px 12px 16px}",
      ".ddr-btn{font:inherit;font-size:12px;padding:3px 9px;border-radius:6px;border:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.4));background:transparent;color:inherit;cursor:pointer}",
      ".ddr-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15))}",
      ".ddr-btn:disabled{opacity:.45;cursor:not-allowed}",
      ".ddr-btn:focus-visible,.ddr-group-title:focus-visible,.ddr-file-name:focus-visible{outline:2px solid var(--ddr-ring);outline-offset:1px}",
      ".ddr-btn-danger{border-color:var(--ddr-del);color:var(--ddr-del)}",
      ".ddr-btn-primary{border-color:var(--ddr-accent);color:var(--ddr-accent)}",
      ".ddr-note{color:var(--ddr-muted);padding:12px 0;margin:0}",
      ".ddr-error{color:var(--ddr-del);padding:6px 0;margin:0}",
      ".ddr-group{margin-top:12px}",
      ".ddr-group-title{display:flex;gap:8px;align-items:baseline;margin:0 0 6px;cursor:pointer;background:none;border:0;color:inherit;font:inherit;font-weight:600;padding:0;text-align:left}",
      ".ddr-group-meta{font-weight:400;color:var(--ddr-muted);font-size:12px}",
      ".ddr-file{border:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.3));border-radius:8px;margin-bottom:8px;overflow:hidden}",
      ".ddr-file-head{display:flex;align-items:center;gap:6px;padding:6px 8px;flex-wrap:wrap}",
      ".ddr-file-name{flex:1 1 140px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,Consolas,monospace;font-size:12px;cursor:pointer;background:none;border:0;color:inherit;padding:0;text-align:left}",
      ".ddr-badge{font-size:11px;padding:1px 6px;border-radius:10px;border:.5px solid rgba(128,128,128,.4)}",
      ".ddr-badge[data-status=added]{color:var(--ddr-add);border-color:var(--ddr-add)}",
      ".ddr-badge[data-status=deleted]{color:var(--ddr-del);border-color:var(--ddr-del)}",
      ".ddr-badge[data-status=modified]{color:var(--ddr-accent);border-color:var(--ddr-accent)}",
      ".ddr-stat-add{color:var(--ddr-add);font-size:12px;font-variant-numeric:tabular-nums}",
      ".ddr-stat-del{color:var(--ddr-del);font-size:12px;font-variant-numeric:tabular-nums}",
      ".ddr-diff{border-top:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.3));overflow:auto;max-height:420px;font-family:ui-monospace,Consolas,monospace;font-size:12px;line-height:18px;--ddr-add-text:#174c2b;--ddr-add-line:#e3f2e7;--ddr-add-word:#bbdfc6;--ddr-del-text:#762625;--ddr-del-line:#fbe9e7;--ddr-del-word:#f4c9c5}",
      "body[data-ds-dark-theme] .ddr-diff{--ddr-add-text:#d0f2d7;--ddr-add-line:#1e3527;--ddr-add-word:#315940;--ddr-del-text:#ffd6d3;--ddr-del-line:#3b2728;--ddr-del-word:#673b3e}",
      ".ddr-diff:focus-visible{outline:2px solid #84381f;outline-offset:-2px}",
      "body[data-ds-dark-theme] .ddr-diff:focus-visible{outline-color:#ffb08f}",
      ".ddr-diff-chunk{width:max-content;min-width:100%}",
      ".ddr-diff-chunk-deferred{content-visibility:auto;contain-intrinsic-size:auto none auto var(--ddr-chunk-height)}",
      ".ddr-hunk-head{background:rgba(128,128,128,.12);color:var(--ddr-muted);padding:2px 8px}",
      ".ddr-line{display:flex;white-space:pre;min-width:max-content}",
      ".ddr-line[data-t=\"+\"]{background:var(--ddr-add-line);color:var(--ddr-add-text)}",
      ".ddr-line[data-t=\"-\"]{background:var(--ddr-del-line);color:var(--ddr-del-text)}",
      ".ddr-word{color:inherit;border-radius:2px;padding:0}",
      ".ddr-line[data-t=\"+\"] .ddr-word{background:var(--ddr-add-word)}",
      ".ddr-line[data-t=\"-\"] .ddr-word{background:var(--ddr-del-word)}",
      ".ddr-line:not([data-t=\"=\"]) .ddr-no{color:inherit}",
      ".ddr-no{width:38px;flex:none;text-align:right;padding-right:6px;color:var(--ddr-muted);user-select:none}",
      ".ddr-sign{width:14px;flex:none;user-select:none}",
      ".ddr-reason{font-size:12px;color:var(--ddr-muted);padding:0 8px 6px;margin:0}",
      ".ddr-dock{box-sizing:border-box;width:100%;max-width:min(var(--dsh-composer-card-max-width,840px),calc(100vw - 48px));margin:0 auto;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.28));border-radius:10px;background:var(--dsw-specific-menu,var(--dsw-alias-bg-base));color:var(--dsw-alias-label-primary,inherit);font-size:13px;line-height:19px;overflow:hidden}",
      ".ddr-dock-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px 6px 12px;border-bottom:1px solid transparent}",
      ".ddr-dock[data-open=\"true\"] .ddr-dock-head{border-bottom-color:var(--dsw-alias-border-l3,rgba(128,128,128,.2))}",
      ".ddr-dock-toggle{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:7px;min-width:0;padding:2px 4px;border-radius:6px;cursor:pointer;color:var(--dsw-alias-label-primary,inherit)}",
      ".ddr-dock-toggle:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}",
      ".ddr-dock-count{font-weight:500;white-space:nowrap}",
      ".ddr-dock-add{color:var(--ddr-add);font-family:var(--cldesh-mono,ui-monospace,Consolas,monospace);font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}",
      ".ddr-dock-del{color:var(--ddr-del);font-family:var(--cldesh-mono,ui-monospace,Consolas,monospace);font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}",
      ".ddr-dock-chevron{color:var(--ddr-muted);font-size:11px;margin-left:2px}",
      ".ddr-dock-review{appearance:none;display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:6px;border:1px solid var(--dsw-alias-border-l3,rgba(128,128,128,.32));background:transparent;color:var(--dsw-alias-label-primary,inherit);font:inherit;font-size:12px;font-weight:500;cursor:pointer;flex:none}",
      ".ddr-dock-review:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.14))}",
      ".ddr-dock-list{display:flex;flex-direction:column;max-height:220px;overflow-y:auto;margin:0;padding:4px 6px 6px;list-style:none;overscroll-behavior:contain}",
      ".ddr-dock-item{display:block;min-width:0}",
      ".ddr-dock-row{all:unset;box-sizing:border-box;display:flex;align-items:center;gap:8px;width:100%;min-width:0;padding:4px 8px;border-radius:6px;cursor:pointer;text-align:left}",
      ".ddr-dock-row:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}",
      ".ddr-dock-ext{flex:none;width:22px;text-align:center;font-family:var(--cldesh-mono,ui-monospace,Consolas,monospace);font-size:11px;font-weight:700;letter-spacing:-.02em;color:var(--ddr-muted)}",
      ".ddr-dock-ext[data-ext=\"js\"]{color:#8A6100}",
      ".ddr-dock-ext[data-ext=\"ts\"]{color:#1F62C9}",
      ".ddr-dock-ext[data-ext=\"md\"]{color:#1A6FA3}",
      ".ddr-dock-ext[data-ext=\"yaml\"]{color:#6D3FD6}",
      ".ddr-dock-ext[data-ext=\"json\"]{color:#A35400}",
      ".ddr-dock-ext[data-ext=\"css\"]{color:#0B6F99}",
      ".ddr-dock-ext[data-ext=\"html\"]{color:#C0163C}",
      ".ddr-dock-ext[data-ext=\"sh\"]{color:#1A7F37}",
      // En oscuro, los tonos claros de antes (los de claro no llegaban a 4.5:1 sobre blanco).
      "body[data-ds-dark-theme] .ddr-dock-ext[data-ext=\"js\"]{color:#E3B341}body[data-ds-dark-theme] .ddr-dock-ext[data-ext=\"ts\"]{color:#79A8FF}body[data-ds-dark-theme] .ddr-dock-ext[data-ext=\"md\"]{color:#5CB3EA}body[data-ds-dark-theme] .ddr-dock-ext[data-ext=\"yaml\"]{color:#B49CFF}body[data-ds-dark-theme] .ddr-dock-ext[data-ext=\"json\"]{color:#F0A040}body[data-ds-dark-theme] .ddr-dock-ext[data-ext=\"css\"]{color:#4CC3F5}body[data-ds-dark-theme] .ddr-dock-ext[data-ext=\"html\"]{color:#FF6F8E}body[data-ds-dark-theme] .ddr-dock-ext[data-ext=\"sh\"]{color:#3FB950}",
      ".ddr-dock-name{flex:none;font-weight:500;color:var(--dsw-alias-label-primary,inherit);white-space:nowrap}",
      ".ddr-dock-dir{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--ddr-muted);font-size:12px}",
      ".ddr-dock-stats{flex:none;display:inline-flex;align-items:center;gap:6px;margin-left:auto;padding-left:8px}",
      ".ddr-dock-toggle:focus-visible,.ddr-dock-review:focus-visible,.ddr-dock-row:focus-visible{outline:2px solid var(--ddr-ring);outline-offset:-2px}",
      ".ddr-totals{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--ddr-muted);white-space:nowrap}",
      ".ddr-nav{display:inline-flex;gap:4px}",
      ".ddr-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px}",
      ".ddr-spin{display:inline-block;flex:none;width:14px;height:14px;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards;vertical-align:-2px}",
      ".ddr-loading{display:flex;align-items:center;gap:8px}",
      ".ddr-retry{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
      ".ddr-file[data-focused]{border-color:var(--ddr-ring)}",
      "@media (pointer:coarse),(max-width:760px){.ddr-btn,.ddr-group-title,.ddr-file-name,.ddr-dock-row,.ddr-dock-toggle,.ddr-dock-review{min-height:44px}.ddr-nav .ddr-btn{min-width:44px}.ddr-btn{padding:6px 12px}.ddr-dock-toggle{padding:4px 8px}}",
      "@media (prefers-reduced-motion:reduce){.ddr-btn,.ddr-dock-toggle,.ddr-dock-review,.ddr-dock-row{transition:none}.ddr-spin{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}}",
      ".ddr-dock-list{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}",
      ".ddr-dock-list{@starting-style{opacity:0;transform:translateY(4px)}}",
      ".ddr-btn:active,.ddr-dock-toggle:active,.ddr-dock-review:active{transform:translateY(1px)}",
      "@media (prefers-reduced-motion: reduce){.ddr-dock-list{transition:none;transform:none}}",
      "@media (prefers-reduced-motion: reduce){.ddr-btn:active,.ddr-dock-toggle:active,.ddr-dock-review:active{transform:none}}"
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

    /** Cargador redondo; el texto que lo acompaña es el que lee el lector de pantalla. */
    function Spinner() {
      return h("span", { className: "ddr-spin", "aria-hidden": "true" });
    }

    /**
     * Totales del panel: archivos con cambios pendientes (no aceptados) y líneas +/− netas, con el mismo
     * cálculo que el resumen sobre el composer.
     */
    function panelTotals(groups, acceptedSet) {
      const summary = summarizeChanges(groups, acceptedSet);
      return { files: summary.files.length, added: summary.totalAdded, removed: summary.totalRemoved, paths: summary.files.map((file) => file.path) };
    }

    /**
     * Atajo de navegación entre archivos dentro del panel: J / Alt+↓ siguiente, K / Alt+↑ anterior.
     * No actúa al escribir en un campo ni con Ctrl/Meta (no pisa atajos del navegador ni del host).
     */
    function fileNavStep(event) {
      if (!event || event.ctrlKey || event.metaKey || event.defaultPrevented) return 0;
      const target = event.target;
      const tag = target && target.tagName ? String(target.tagName).toLowerCase() : "";
      if (tag === "input" || tag === "textarea" || tag === "select" || (target && target.isContentEditable)) return 0;
      if (event.altKey) return event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
      if (event.shiftKey) return 0;
      return event.key === "j" || event.key === "J" ? 1 : event.key === "k" || event.key === "K" ? -1 : 0;
    }

    function focusFileButton(root, path) {
      if (!root || typeof root.querySelectorAll !== "function") return;
      for (const node of root.querySelectorAll(".ddr-file")) {
        if (node.getAttribute("data-path") !== path) continue;
        const button = node.querySelector(".ddr-file-name");
        if (button && typeof button.focus === "function") button.focus({ preventScroll: true });
        return;
      }
    }

    /** Ruta vecina en la lista (para «Archivo anterior/siguiente»); vuelve al principio o al final. */
    function neighborPath(paths, current, step) {
      if (!paths.length) return "";
      const index = paths.indexOf(current);
      if (index < 0) return step > 0 ? paths[0] : paths[paths.length - 1];
      return paths[(index + step + paths.length) % paths.length];
    }

    function DiffView({ diff, file }) {
      if (!diff.comparable) {
        const state = file.after && file.after.state !== "text" ? file.after.state : file.before && file.before.state;
        const text = state === "binary" ? "Archivo binario: no se puede mostrar el diff." : state === "large" ? "Archivo demasiado grande para mostrar el diff." : "Diff no disponible.";
        return h("p", { className: "ddr-note", style: { padding: "8px" } }, text);
      }
      if (diff.hunks.length === 0) return h("p", { className: "ddr-note", style: { padding: "8px" } }, "Sin diferencias de contenido.");
      let rowsBefore = 0;
      const chunks = diff.hunks.flatMap((hunk, index) => {
        const blocks = [];
        for (let start = 0; start < hunk.lines.length; start += 32) {
          const lines = hunk.lines.slice(start, start + 32);
          const header = start === 0;
          const deferred = rowsBefore >= 32;
          rowsBefore += lines.length + Number(header);
          blocks.push(h("div", {
            key: index + ":" + start,
            className: "ddr-diff-chunk" + (deferred ? " ddr-diff-chunk-deferred" : ""),
            style: deferred ? { "--ddr-chunk-height": `calc(${lines.length} * 1lh + ${header ? "1lh + 4px" : "0px"})` } : undefined,
          },
            header ? h("div", { className: "ddr-hunk-head" }, "@@ -" + hunk.oldStart + " +" + hunk.newStart + " @@") : null,
            lines.map((line, i) => h("div", { key: i, className: "ddr-line", "data-t": line.t },
              h("span", { className: "ddr-no" }, line.oldNo == null ? "" : String(line.oldNo)),
              h("span", { className: "ddr-no" }, line.newNo == null ? "" : String(line.newNo)),
              h("span", { className: "ddr-sign" }, line.t === "=" ? " " : line.t),
              h("span", null, lineText(line))
            ))
          ));
        }
        return blocks;
      });
      return h("div", { className: "ddr-diff", tabIndex: 0, role: "region", "aria-label": "Diff de " + file.path }, chunks);
    }

    function createDiffReviewBus() {
      const listeners = new Set();
      let focusTarget = null;
      return {
        getFocus: () => focusTarget,
        focus(sessionId, path) {
          focusTarget = { sessionId, path, at: Date.now() };
          for (const fn of [...listeners]) { try { fn({ type: "focus", sessionId, path }); } catch { /* ignore */ } }
        },
        notify(sessionId) {
          for (const fn of [...listeners]) { try { fn({ type: "update", sessionId }); } catch { /* ignore */ } }
        },
        subscribe(fn) {
          listeners.add(fn);
          return () => listeners.delete(fn);
        }
      };
    }

    function FileRow({ file, groupId, base, accepted, busy, pending, focusedPath, focusTick, onAccept, onRevert }) {
      const [open, setOpen] = React.useState(() => focusedPath === file.path);
      // Guarda el archivo tal como se veía al pulsar «Revertir»: el panel se refresca solo y, si cambió
      // antes de confirmar, el servidor tiene que recibir la huella vieja y rechazarlo.
      const [confirming, setConfirming] = React.useState(null);
      const rowRef = React.useRef(null);
      const revertBtnRef = React.useRef(null);
      const restoreRevertFocus = React.useRef(false);
      React.useEffect(() => {
        if (!confirming && restoreRevertFocus.current) {
          restoreRevertFocus.current = false;
          if (revertBtnRef.current && typeof revertBtnRef.current.focus === "function") revertBtnRef.current.focus({ preventScroll: true });
        }
      }, [confirming]);
      const cancelConfirm = () => { restoreRevertFocus.current = true; setConfirming(null); };
      const focused = focusedPath === file.path;
      React.useEffect(() => {
        if (!focused) return;
        setOpen(true);
        // «Ver cambios» o «Revisar» sobre un archivo: el panel lo abre y lo trae a la vista.
        const node = rowRef.current;
        if (node && typeof node.scrollIntoView === "function") {
          try { node.scrollIntoView({ block: "start", behavior: "auto" }); } catch { /* sin scroll */ }
        }
      }, [focused, file.path, focusTick]);
      const stats = React.useMemo(() => computeDiff(file), [file]);
      const diff = open ? stats : null;
      const rel = relativePath(file.path, base);
      const canRevert = file.revertible && !busy && !pending;
      const reason = file.reason ? REASONS[file.reason] : undefined;
      return h("div", {
        ref: rowRef,
        className: "ddr-file",
        "data-accepted": accepted ? "true" : undefined,
        "data-focused": focused ? "true" : undefined,
        "data-path": file.path,
        onKeyDown: confirming ? (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          cancelConfirm();
        } : undefined,
      },
        h("div", { className: "ddr-file-head" },
          h("button", { type: "button", className: "ddr-file-name", title: file.path, "aria-expanded": open, onClick: () => setOpen(!open) }, (open ? "▾ " : "▸ ") + rel),
          h("span", { className: "ddr-badge", "data-status": file.status }, STATUS_LABELS[file.status] || file.status),
          stats.comparable ? h("span", { className: "ddr-stat-add" }, "+" + stats.added) : null,
          stats.comparable ? h("span", { className: "ddr-stat-del" }, "−" + stats.removed) : null,
          accepted ? h("span", { className: "ddr-badge" }, "Aceptado") : null,
          confirming
            ? h(React.Fragment, null,
                // Foco seguro en «Cancelar» primero: evita revertir por accidente con Enter y permite
                // cancelar enseguida con Esc o Enter.
                h("button", { type: "button", className: "ddr-btn", autoFocus: true, onClick: cancelConfirm }, "Cancelar"),
                // «Confirmar» cae encima de «Revertir archivo»: el segundo clic de un doble clic no confirma.
                h("button", { type: "button", className: "ddr-btn ddr-btn-danger", disabled: !canRevert, onClick: (event) => { if (event && event.detail > 1) return; setConfirming(null); onRevert(confirming); } }, "Confirmar"))
            : h("button", { type: "button", ref: revertBtnRef, className: "ddr-btn ddr-btn-danger", disabled: !canRevert, "aria-busy": pending ? "true" : undefined, title: busy ? "Espera a que termine la respuesta actual." : reason, onClick: () => setConfirming(file) }, pending ? h(Spinner) : null, pending ? "Revirtiendo…" : "Revertir archivo"),
          accepted ? null : h("button", { type: "button", className: "ddr-btn ddr-btn-primary", disabled: file.status === "unchanged" || pending, onClick: () => onAccept(file) }, "Aceptar")
        ),
        reason && !file.revertible ? h("p", { className: "ddr-reason" }, reason) : null,
        open ? h(DiffView, { diff, file }) : null
      );
    }

    function GroupSection({ group, base, acceptedSet, busy, pendingPath, focusedPath, focusTick, onAccept, onRevert, now, initiallyOpen }) {
      const hasFocused = Boolean(focusedPath && group.files.some((f) => f.path === focusedPath));
      const [open, setOpen] = React.useState(initiallyOpen || hasFocused);
      const [showAccepted, setShowAccepted] = React.useState(false);
      React.useEffect(() => {
        if (hasFocused) setOpen(true);
      }, [hasFocused, focusTick]);
      const changed = group.files.filter((file) => file.status !== "unchanged");
      const visible = changed.filter((file) => showAccepted || !acceptedSet.has(acceptKey(group.id, file)));
      const hidden = changed.length - visible.length;
      return h("section", { className: "ddr-group" },
        h("button", { type: "button", className: "ddr-group-title", "aria-expanded": open, onClick: () => setOpen(!open) },
          (open ? "▾ " : "▸ ") + "Turno #" + group.number,
          h("span", { className: "ddr-group-meta" }, changed.length + (changed.length === 1 ? " archivo" : " archivos") + " · " + relativeTime(group.createdAt, now))
        ),
        open ? h(React.Fragment, null,
          changed.length === 0 ? h("p", { className: "ddr-note" }, "Sin cambios pendientes en este turno.") : null,
          visible.map((file) => h(FileRow, {
            key: file.path,
            file,
            groupId: group.id,
            base,
            accepted: acceptedSet.has(acceptKey(group.id, file)),
            busy,
            pending: pendingPath === group.id + "|" + file.path,
            focusedPath,
            focusTick,
            onAccept: (f) => onAccept(group, f),
            onRevert: (f) => onRevert(group, f)
          })),
          hidden > 0 ? h("button", { type: "button", className: "ddr-btn", onClick: () => setShowAccepted(!showAccepted) }, showAccepted ? "Ocultar aceptados" : "Mostrar " + hidden + " aceptado" + (hidden === 1 ? "" : "s")) : null
        ) : null
      );
    }

    function makeBody(getRpc, bus, timers = browserTimers) {
      return function DiffReviewBody(props) {
        let sessionId = props && props.sessionId;
        if (typeof sessionId !== "string" && props && typeof props.useTabInfo === "function") {
          try {
            const info = props.useTabInfo();
            sessionId = info && (info.sessionId || (info.tab && info.tab.sessionId));
          } catch {
            sessionId = undefined;
          }
        }
        const [state, setState] = React.useState({ status: "loading", groups: [], busy: false, error: "" });
        const [accepted, setAccepted] = React.useState(() => (typeof sessionId === "string" ? loadAccepted(sessionId) : []));
        const acceptedRef = React.useRef(accepted);
        acceptedRef.current = accepted;
        const [pending, setPending] = React.useState("");
        const [message, setMessage] = React.useState("");
        const [now, setNow] = React.useState(() => Date.now());
        const [focusedPath, setFocusedPath] = React.useState(() => {
          const current = bus && typeof bus.getFocus === "function" ? bus.getFocus() : null;
          return current && current.sessionId === sessionId ? current.path : "";
        });
        const [focusTick, setFocusTick] = React.useState(0);
        const [refreshing, setRefreshing] = React.useState(false);
        const alive = React.useRef(true);
        const lastSignature = React.useRef("");
        const sessionRef = React.useRef(sessionId);
        sessionRef.current = sessionId;
        const inFlight = React.useRef(null);
        const refreshAgain = React.useRef(false);
        const manualPending = React.useRef(false);
        const pace = React.useMemo(() => createPollPace(), []);
        const paceRef = React.useRef(null);
        const visibleNow = () => (typeof document === "undefined" || document.visibilityState !== "hidden");

        // manual: la persona tocó Actualizar o Reintentar; solo entonces se muestra el cargador (el sondeo
        // cada POLL_MS no hace parpadear el botón). `requeue`: la lectura en curso puede ser anterior a un
        // cambio (revertir) y hay que leer otra vez al terminar.
        const refresh = React.useCallback((manual, requeue) => {
          const rpc = getRpc();
          if (typeof sessionId !== "string") return Promise.resolve();
          if (typeof rpc !== "function") {
            const message = "La conexión con CLDESH no está disponible.";
            setState((s) => (s.status === "error" && s.error === message ? s : { ...s, status: "error", error: message }));
            return Promise.resolve();
          }
          if (manual === true) {
            manualPending.current = true;
            setRefreshing(true);
          }
          const current = inFlight.current;
          if (current && current.session === sessionId) {
            // Ya hay una lectura en curso: se reusa y, si hacía falta, se encadena otra al terminar.
            if (requeue === true || (manual === true && !current.manual)) refreshAgain.current = true;
            return current.promise;
          }
          let pending = null;
          const settle = () => {
            if (!inFlight.current || inFlight.current.promise !== pending) return;
            inFlight.current = null;
            if (!alive.current || sessionRef.current !== sessionId) {
              manualPending.current = false;
              if (alive.current) setRefreshing(false);
              return;
            }
            if (refreshAgain.current) {
              refreshAgain.current = false;
              refresh(manualPending.current === true, false);
              return;
            }
            if (manualPending.current) {
              manualPending.current = false;
              setRefreshing(false);
            }
          };
          pending = Promise.resolve()
            .then(() => rpc("list", { sessionId }))
            .then((response) => {
              if (!alive.current || sessionRef.current !== sessionId) return;
              if (response && response.ok === true && response.value) {
                // El sondeo trae casi siempre lo mismo: sin cambios no hay estado nuevo ni re-render.
                const signature = JSON.stringify(response.value);
                const changed = signature !== lastSignature.current;
                lastSignature.current = signature;
                setState((s) => (!changed && s.status === "ready" ? s : { status: "ready", groups: response.value.groups || [], busy: response.value.busy === true, error: "" }));
                // «hace N min» solo cambia de minuto en minuto.
                setNow((value) => (changed || Date.now() - value >= 60000 ? Date.now() : value));
                // Sin novedades y sin nada en curso, el siguiente sondeo espera más.
                const next = pace.note(visibleNow(), changed, reviewActivity(response.value));
                if (paceRef.current) paceRef.current.setDelay(next);
              } else {
                const message = errorMessage(response, "No se pudieron leer los cambios.");
                setState((s) => (s.status === "error" && s.error === message ? s : { ...s, status: "error", error: message }));
              }
            }, () => {
              if (!alive.current || sessionRef.current !== sessionId) return;
              const message = "No se pudieron leer los cambios.";
              setState((s) => (s.status === "error" && s.error === message ? s : { ...s, status: "error", error: message }));
            })
            .then(settle, settle);
          inFlight.current = { session: sessionId, manual: manual === true, promise: pending };
          return pending;
        }, [sessionId]);

        React.useEffect(() => {
          alive.current = true;
          lastSignature.current = "";
          refreshAgain.current = false;
          if (visibleNow()) refresh();
          // Un temporizador que se reprograma: oculto se pausa, quieto se espacia, con actividad va rápido.
          const poll = startPoll(timers, () => {
            // Oculta no se consulta: al volver a la pestaña se lee en el acto.
            // `poll` todavía no existe cuando corre el primer sondeo (lo asigna `paceRef` enseguida).
            if (!visibleNow()) {
              const next = pace.note(false, false, false);
              if (paceRef.current) { paceRef.current.setDelay(next); paceRef.current.pause(); }
              return undefined;
            }
            return refresh();
          });
          paceRef.current = poll;
          if (!visibleNow()) poll.pause();
          const stopVisible = onBecameVisible(() => { pace.reset(); poll.now(); }, () => poll.pause());
          const unsub = bus && typeof bus.subscribe === "function" ? bus.subscribe((evt) => {
            if (!evt || evt.sessionId !== sessionId) return;
            if (evt.type === "focus") {
              setFocusedPath(evt.path || "");
              setFocusTick((n) => n + 1);
            }
          }) : null;
          return () => {
            alive.current = false;
            poll.stop();
            stopVisible();
            if (unsub) unsub();
          };
        }, [refresh, sessionId]);

        const onAccept = React.useCallback((group, file) => {
          const next = acceptedRef.current.concat(acceptKey(group.id, file));
          acceptedRef.current = next;
          setAccepted(next);
          if (typeof sessionId === "string") saveAccepted(sessionId, next);
          if (bus && typeof bus.notify === "function") bus.notify(sessionId);
          setMessage("Archivo aceptado: " + relativePath(file.path, splitPath(file.path).slice(0, -1)));
        }, [sessionId]);

        const onRevert = React.useCallback((group, file) => {
          const rpc = getRpc();
          if (typeof rpc !== "function") return;
          setPending(group.id + "|" + file.path);
          setMessage("");
          Promise.resolve()
            .then(() => rpc("revert", { sessionId, groupId: group.id, path: file.path, expected: file.after && (file.after.state === "absent" ? "absent" : file.after.sha) }))
            .then((response) => {
              if (!alive.current) return;
              setPending("");
              if (response && response.ok === true) {
                setMessage("Archivo revertido: " + relativePath(file.path, splitPath(file.path).slice(0, -1)));
                if (bus && typeof bus.notify === "function") bus.notify(sessionId);
                return refresh(false, true);
              } else {
                setMessage(errorMessage(response, "No se pudo revertir el archivo."));
              }
              return refresh(false, true);
            }, () => {
              if (!alive.current) return;
              setPending("");
              setMessage("No se pudo revertir el archivo.");
            });
        }, [sessionId, refresh]);

        const acceptedSet = React.useMemo(() => new Set(accepted), [accepted]);
        const base = React.useMemo(() => commonDirectory(state.groups.flatMap((g) => g.files.map((f) => f.path))), [state.groups]);

        const totals = React.useMemo(() => panelTotals(state.groups, acceptedSet), [state.groups, acceptedSet]);
        const rootRef = React.useRef(null);
        const focusTimerRef = React.useRef(null);
        React.useEffect(() => () => { if (focusTimerRef.current !== null) clearTimeout(focusTimerRef.current); }, []);
        const goTo = (step, fromKeyboard) => {
          const next = neighborPath(totals.paths, focusedPath, step);
          if (!next) return;
          setFocusedPath(next);
          setFocusTick((n) => n + 1);
          // Con el teclado, el foco sigue al archivo para que Enter lo abra o lo cierre.
          if (fromKeyboard) {
            if (focusTimerRef.current !== null) clearTimeout(focusTimerRef.current);
            focusTimerRef.current = setTimeout(() => { focusTimerRef.current = null; if (alive.current) focusFileButton(rootRef.current, next); }, 0);
          }
        };
        const onKeyDown = (event) => {
          const nav = fileNavStep(event);
          if (!nav || totals.paths.length === 0) return;
          event.preventDefault();
          goTo(nav, true);
        };
        const retry = h("div", { className: "ddr-retry" },
          h("p", { className: "ddr-error", role: "alert" }, state.error),
          h("button", { type: "button", className: "ddr-btn", disabled: refreshing, onClick: () => { refresh(true); } }, refreshing ? h(Spinner) : null, "Reintentar"));

        let content;
        if (typeof sessionId !== "string") content = h("p", { className: "ddr-note" }, "Abre una sesión en la barra lateral para revisar sus cambios.");
        else if (state.status === "loading") content = h("p", { className: "ddr-note ddr-loading", role: "status" }, h(Spinner), "Cargando cambios…");
        else if (state.status === "error" && state.groups.length === 0) content = retry;
        else if (state.groups.length === 0) content = h("p", { className: "ddr-note" }, "El agente aún no ha modificado archivos en esta sesión. Cuando edite código aparecerán aquí por turno para aceptar o revertir.");
        else content = state.groups.map((group, index) => h(GroupSection, {
          key: group.id,
          group,
          base,
          acceptedSet,
          busy: state.busy,
          pendingPath: pending,
          focusedPath,
          focusTick,
          onAccept,
          onRevert,
          now,
          initiallyOpen: index === 0
        }));

        return h("div", { ref: rootRef, className: "ddr-root", "data-diff-review": true, onKeyDown },
          h("div", { className: "ddr-head" },
            h("span", { className: "ddr-title" }, "Ediciones del agente"),
            totals.files > 0 ? h("span", { className: "ddr-totals", "data-ddr-totals": "", "aria-label": totals.files + (totals.files === 1 ? " archivo" : " archivos") + ", " + totals.added + " líneas agregadas, " + totals.removed + " quitadas" },
              totals.files + (totals.files === 1 ? " archivo" : " archivos"),
              h("span", { className: "ddr-stat-add" }, "+" + totals.added),
              h("span", { className: "ddr-stat-del" }, "−" + totals.removed)) : null,
            state.busy ? h("span", { className: "ddr-group-meta" }, "Respuesta en curso") : null,
            totals.files > 1 ? h("span", { className: "ddr-nav" },
              h("button", { type: "button", className: "ddr-btn", "data-ddr-prev": "", "aria-label": "Archivo anterior", "aria-keyshortcuts": "K Alt+ArrowUp", title: "Archivo anterior (K o Alt+↑)", onClick: () => goTo(-1) }, "↑"),
              h("button", { type: "button", className: "ddr-btn", "data-ddr-next": "", "aria-label": "Archivo siguiente", "aria-keyshortcuts": "J Alt+ArrowDown", title: "Archivo siguiente (J o Alt+↓)", onClick: () => goTo(1) }, "↓")) : null,
            h("button", { type: "button", className: "ddr-btn", disabled: refreshing, "aria-busy": refreshing ? "true" : undefined, onClick: () => { refresh(true); } }, refreshing ? h(Spinner) : null, "Actualizar")
          ),
          h("div", { className: "ddr-scroll" },
            message ? h("p", { className: "ddr-note", role: "status" }, message) : null,
            state.status === "error" && state.groups.length > 0 ? retry : null,
            content
          )
        );
      };
    }

    /** ¿Debe desplegarse el resumenario? Solo cuando un turno que estaba corriendo termina:
     * al abrir el chat (o al montarse sin turno previo) queda cerrado. */
    function dockShouldOpen(wasRunning, running) {
      return wasRunning === true && running === false;
    }

    /**
     * Resumenario de archivos modificados sobre el composer al terminar cada respuesta.
     * Muestra la cantidad de archivos, líneas agregadas/quitadas, lista desplegable con ícono por tipo,
     * ruta del directorio y botón «Revisar» para abrir el diff en la barra lateral.
     * La lista arranca cerrada al abrir el chat y solo se despliega sola cuando termina un turno.
     */
    function makeChangesDock({ getRpc, openReviewTab, bus, getCurrentSessionId, timers = browserTimers }) {
      return function ChangesDock(props) {
        const sessionId = (props && typeof props.sessionId === "string" && props.sessionId)
          || (typeof getCurrentSessionId === "function" ? getCurrentSessionId() : undefined);
        const running = props && typeof props.useSession === "function"
          ? props.useSession((s) => Boolean(s && s.running)) === true
          : false;
        const [state, setState] = React.useState(() => ({
          groups: Array.isArray(props && props.initialGroups) ? props.initialGroups : [],
          busy: false
        }));
        const [accepted, setAccepted] = React.useState(() => (typeof sessionId === "string" ? loadAccepted(sessionId) : []));
        const [open, setOpen] = React.useState(false);
        const alive = React.useRef(true);
        const lastSignature = React.useRef("");
        const sessionRef = React.useRef(sessionId);
        sessionRef.current = sessionId;
        const inFlight = React.useRef(null);
        const refreshAgain = React.useRef(false);
        const runningRef = React.useRef(running);
        runningRef.current = running;
        const pace = React.useMemo(() => createPollPace(), []);
        const paceRef = React.useRef(null);
        const visibleNow = () => (typeof document === "undefined" || document.visibilityState !== "hidden");

        const refresh = React.useCallback((requeue) => {
          const rpc = typeof getRpc === "function" ? getRpc() : undefined;
          if (typeof sessionId !== "string" || !sessionId || typeof rpc !== "function") return Promise.resolve();
          const current = inFlight.current;
          if (current && current.session === sessionId) {
            // Ya hay una lectura en curso: se reusa y, si hacía falta, se encadena otra al terminar.
            if (requeue === true) refreshAgain.current = true;
            return current.promise;
          }
          let pending = null;
          const settle = () => {
            if (!inFlight.current || inFlight.current.promise !== pending) return;
            inFlight.current = null;
            if (!alive.current || sessionRef.current !== sessionId) return;
            if (refreshAgain.current) {
              refreshAgain.current = false;
              refresh(false);
            }
          };
          pending = Promise.resolve()
            .then(() => rpc("list", { sessionId }))
            .then((response) => {
              if (!alive.current || sessionRef.current !== sessionId) return;
              if (response && response.ok === true && response.value) {
                const signature = JSON.stringify(response.value);
                const changed = signature !== lastSignature.current;
                lastSignature.current = signature;
                if (changed) {
                  setState({ groups: response.value.groups || [], busy: response.value.busy === true });
                }
                const nextAccepted = loadAccepted(sessionId);
                setAccepted((current) => (sameList(current, nextAccepted) ? current : nextAccepted));
                // Con la conversación respondiendo nadie ve el resumen: esas vueltas sin novedades espacian
                // el sondeo hasta que el turno termina (ahí se vuelve a leer enseguida).
                const idle = runningRef.current || !reviewActivity(response.value);
                if (paceRef.current) paceRef.current.setDelay(pace.note(visibleNow(), changed, !idle));
              }
            }, () => { /* silencioso en el dock */ })
            .then(settle, settle);
          inFlight.current = { session: sessionId, promise: pending };
          return pending;
        }, [sessionId]);

        React.useEffect(() => {
          alive.current = true;
          setOpen(false);
          const initialAccepted = typeof sessionId === "string" ? loadAccepted(sessionId) : [];
          setAccepted((current) => (sameList(current, initialAccepted) ? current : initialAccepted));
          lastSignature.current = "";
          refreshAgain.current = false;
          if (visibleNow()) refresh();
          // Con una respuesta en curso el resumen no se muestra y se relee al terminar: no se sondea.
          const poll = startPoll(timers, () => {
            if (runningRef.current) return undefined;
            // `poll` todavía no existe cuando corre el primer sondeo (lo asigna `paceRef` enseguida).
            if (!visibleNow()) {
              const next = pace.note(false, false, false);
              if (paceRef.current) { paceRef.current.setDelay(next); paceRef.current.pause(); }
              return undefined;
            }
            return refresh();
          });
          paceRef.current = poll;
          if (!visibleNow()) poll.pause();
          const stopVisible = onBecameVisible(() => {
            pace.reset();
            if (!runningRef.current) poll.now();
          }, () => poll.pause());
          const unsub = bus && typeof bus.subscribe === "function" ? bus.subscribe((evt) => {
            // Los focus solo mueven el cursor del panel; el resumen no cambia y no gasta otra lectura.
            if (!evt || evt.sessionId !== sessionId || evt.type !== "update") return;
            const nextAccepted = loadAccepted(sessionId);
            setAccepted((curr) => (sameList(curr, nextAccepted) ? curr : nextAccepted));
            refresh(true);
          }) : null;
          return () => {
            alive.current = false;
            poll.stop();
            stopVisible();
            if (unsub) unsub();
          };
        }, [refresh, sessionId]);

        // Al terminar un turno (`running` pasa de true a false) se despliega solo y se refresca
        // enseguida. Al montarse sin turno previo no se despliega: abrir el chat lo muestra cerrado.
        const wasRunningRef = React.useRef(running);
        React.useEffect(() => {
          const wasRunning = wasRunningRef.current;
          wasRunningRef.current = running;
          if (wasRunning === running) return;
          if (running) return;
          if (dockShouldOpen(wasRunning, running)) setOpen(true);
          pace.reset();
          // Oculta no se consulta; el aviso de visibilidad reanudará el sondeo.
          if (!visibleNow()) return;
          if (paceRef.current) paceRef.current.now();
          else refresh();
        }, [running, refresh]);

        const acceptedSet = React.useMemo(() => new Set(accepted), [accepted]);
        const summary = React.useMemo(() => summarizeChanges(state.groups, acceptedSet), [state.groups, acceptedSet]);
        if (!sessionId || running || state.busy || summary.files.length === 0) return null;

        const review = (filePath) => {
          if (bus && typeof bus.focus === "function" && filePath) bus.focus(sessionId, filePath);
          if (typeof openReviewTab === "function") openReviewTab(sessionId, filePath);
        };
        const countLabel = summary.files.length + (summary.files.length === 1 ? " archivo modificado" : " archivos modificados");

        return h("section", {
          className: "ddr-dock",
          "data-dsh-diff-dock": "",
          "data-open": open ? "true" : "false",
          "aria-label": "Resumen de archivos modificados"
        },
          h("div", { className: "ddr-dock-head" },
            h("button", {
              type: "button",
              className: "ddr-dock-toggle",
              "data-dsh-diff-toggle": "",
              "aria-expanded": open,
              title: open ? "Ocultar lista de archivos modificados" : "Mostrar lista de archivos modificados",
              onClick: () => setOpen(!open)
            },
              h("span", { className: "ddr-dock-count" }, countLabel),
              h("span", { className: "ddr-dock-add" }, "+" + summary.totalAdded),
              h("span", { className: "ddr-dock-del" }, "-" + summary.totalRemoved),
              h("span", { className: "ddr-dock-chevron", "aria-hidden": "true" }, open ? "▾" : "▸")),
            h("button", {
              type: "button",
              className: "ddr-dock-review",
              "data-dsh-diff-review-btn": "",
              title: "Abrir panel Ediciones del agente",
              onClick: () => review(null)
            }, h(GuideIcon, { size: 13 }), "Revisar")),
          open
            // Lista real con un botón por elemento: `role=listitem` sobre el botón le quitaba el rol de botón
            // para los lectores de pantalla.
            ? h("ul", { className: "ddr-dock-list", "aria-label": "Archivos modificados" },
                summary.files.map((item) => h("li", { key: item.path, className: "ddr-dock-item" }, h("button", {
                  type: "button",
                  className: "ddr-dock-row",
                  "data-dsh-diff-row": item.path,
                  title: "Ver en Ediciones del agente: " + item.path,
                  onClick: () => review(item.path)
                },
                  h("span", { className: "ddr-dock-ext", "data-ext": item.badge.kind, "aria-hidden": "true" }, item.badge.label),
                  h("span", { className: "ddr-dock-name" }, item.name),
                  h("span", { className: "ddr-dock-dir" }, item.dir),
                  h("span", { className: "ddr-dock-stats" },
                    item.comparable
                      ? h(React.Fragment, null,
                          h("span", { className: "ddr-dock-add" }, "+" + item.added),
                          h("span", { className: "ddr-dock-del" }, "-" + item.removed))
                      : h("span", { className: "ddr-badge", "data-status": item.status }, STATUS_LABELS[item.status] || item.status))))))
            : null);
      };
    }

    // «Cambios» a secas chocaba con la página de Git de better-sidebar, y «Revisar cambios» con la sugerencia /review del composer.
    // Este componente es el que se ve en la pestaña (el `title` del tipo solo cuenta sin él).
    const TAB_TITLE = "Ediciones del agente";

    function Title() {
      return h("span", null, TAB_TITLE);
    }

    function GuideIcon(props) {
      const size = (props && props.size) || 16;
      return h("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true", className: props && props.className },
        h("path", { d: "M4 2.5h5l3 3v8H4v-11z M9 2.5v3h3 M6 8.5h4 M6 10.5h4", stroke: "currentColor", strokeWidth: 1.2, strokeLinejoin: "round", strokeLinecap: "round" })
      );
    }

    const OPEN_EVENT = "cldesh:diff-review:open";

    /** Escucha OPEN_EVENT en la ventana; devuelve el disposer (no hace nada sin `window.addEventListener`). */
    function installOpenListener(bus, openReviewTab, getCurrentSessionId, target) {
      const host = target || (typeof window !== "undefined" ? window : undefined);
      if (!host || typeof host.addEventListener !== "function") return () => {};
      const onOpen = (event) => {
        const detail = (event && event.detail) || {};
        const sessionId = typeof detail.sessionId === "string" && detail.sessionId ? detail.sessionId : getCurrentSessionId();
        if (typeof sessionId !== "string" || !sessionId) return;
        const filePath = typeof detail.path === "string" && detail.path ? detail.path : null;
        if (filePath) bus.focus(sessionId, filePath);
        openReviewTab(sessionId, filePath);
      };
      host.addEventListener(OPEN_EVENT, onOpen);
      return () => {
        try { host.removeEventListener(OPEN_EVENT, onOpen); } catch { /* ventana cerrada */ }
      };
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
      // connection es opcional: se lee al llamar, como hace dsh-model-picker.
      const getRpc = () => {
        const connection = getService("connection");
        const rpc = connection && connection.rpc;
        if (!rpc || typeof rpc.call !== "function") return undefined;
        return (endpoint, payload, signal) => rpc.call("/api", ROUTE_PREFIX + endpoint, payload === undefined ? {} : payload, signal);
      };
      const bus = createDiffReviewBus();
      const openReviewTab = (sessionId) => {
        const sidebarRight = getService("sidebarRight");
        if (!sidebarRight) return;
        try {
          if (sessionId && typeof sidebarRight.openTabIn === "function") sidebarRight.openTabIn(sessionId, KIND);
          else if (typeof sidebarRight.openTab === "function") sidebarRight.openTab(KIND);
        } catch { /* sin barra lateral disponible */ }
      };
      const getCurrentSessionId = () => {
        try {
          // En DSH 0.3 la lista de sesiones ya no trae `current`: la selección la lleva `uiWorkspace`.
          const selected = getService("uiWorkspace")?.selection?.getSnapshot?.()?.sessionId;
          if (typeof selected === "string" && selected) return selected;
          const sessions = getService("sessions");
          return sessions && sessions.list && typeof sessions.list.getSnapshot === "function"
            ? sessions.list.getSnapshot().current
            : undefined;
        } catch {
          return undefined;
        }
      };

      ctx.effect(injectStyle, PKG + ": styles");
      // Contrato para el resto de la interfaz («Ver cambios» en el chat, show_pane): un evento de ventana
      // `cldesh:diff-review:open` con `detail: { sessionId?, path? }` abre esta pestaña y, si viene `path`
      // (absoluta, como la guarda el servidor), despliega ese archivo y lo trae a la vista.
      ctx.effect(() => installOpenListener(bus, openReviewTab, getCurrentSessionId), PKG + ": open event");
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: TAB_ID,
        kind: KIND,
        priority: "extension",
        title: () => TAB_TITLE,
        guide: [{
          order: 40,
          title: () => TAB_TITLE,
          description: () => "Revisa el diff de cada archivo que modificó el agente, revierte o acepta.",
          icon: GuideIcon
        }]
      }), PKG + ": tab type");
      const Body = makeBody(getRpc, bus);
      const Dock = makeChangesDock({ getRpc, openReviewTab, bus, getCurrentSessionId });
      ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({
        name: "sidebar.right.pane.tab",
        key: TAB_ID
      }, Body)), PKG + ": tab body");
      ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab.title", () => ctx.slots.register({
        name: "sidebar.right.pane.tab.title",
        key: TAB_ID
      }, Title)), PKG + ": tab title");
      ctx.effect(() => ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
        name: "conversation.input.dock",
        id: TAB_ID + "-dock",
        key: TAB_ID,
        order: 3
      }, Dock)), PKG + ": changes dock");
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.__test = {
      splitLines,
      diffLines,
      toHunks,
      diffStats,
      computeDiff,
      commonDirectory,
      relativePath,
      fileBadge,
      splitFileAndDir,
      summarizeChanges,
      createDiffReviewBus,
      fingerprint,
      acceptKey,
      relativeTime,
      errorMessage,
      loadAccepted,
      saveAccepted,
      makeBody,
      FileRow,
      makeChangesDock,
      dockShouldOpen,
      panelTotals,
      neighborPath,
      fileNavStep,
      wordSpan,
      markWordChanges,
      sameList,
      installOpenListener,
      CSS,
      POLL_MS,
      IDLE_POLL_MS,
      HIDDEN_POLL_MS,
      reviewActivity,
      createPollPace,
      startPoll,
      browserTimers,
      onBecameVisible,
      constants: { PKG, KIND, TAB_ID, ROUTE_PREFIX, ACCEPT_PREFIX, OPEN_EVENT }
    };
    return module.exports;
  }
});
