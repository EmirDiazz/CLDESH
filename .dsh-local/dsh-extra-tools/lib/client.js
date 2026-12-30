window.__ModuleLoader__.load({
  id: "dsh-extra-tools",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const h = React.createElement;

    // Pestaña «Shells y trabajos»: las shells persistentes y los trabajos en segundo plano del chat en una
    // sola vista (servidor: lib/jobs-panel.js). Ver la salida no le quita nada al agente; detener le avisa.

    const PKG = "dsh-extra-tools";
    const KIND = "cldesh-jobs";
    const TAB_ID = "dsh-extra-tools-jobs";
    const ROUTE_PREFIX = "dsh-extra-tools/jobs/";
    const POLL_MS = 3000;
    const IDLE_POLL_MS = 10000;

    // El sondeo encadena una lectura por vez. Una pulsación manual que llega con una lectura en vuelo no
    // se pierde ni abre otra en paralelo: se atiende en una única lectura extra al terminar, así tres
    // clics seguidos no se vuelven tres pedidos.
    function startJobsPolling(refresh, doc, schedule = setTimeout, cancel = clearTimeout) {
      let timer, pending, wake = false, stopped = false, active = false;
      const visible = () => doc?.visibilityState !== "hidden";
      function kick(manual, replay = false) {
        cancel(timer);
        if (stopped || !visible()) return;
        if (pending) {
          if (manual === true) wake = true;
          return pending;
        }
        // La repetición de una pulsación sigue siendo manual (mantiene «Actualizando»), pero no vuelve a
        // marcar `wake` o se repetiría sin fin.
        const asManual = manual === true || replay;
        pending = Promise.resolve().then(() => refresh(asManual)).then(value => { active = hasLive(value); }, () => { active = false; })
          .finally(() => {
            pending = undefined;
            if (stopped || !visible()) { wake = false; return; }
            if (wake) { wake = false; return kick(false, true); }
            // Una lectura manual deja el sondeo corto para ver el cambio enseguida.
            timer = schedule(kick, active || asManual ? POLL_MS : IDLE_POLL_MS);
          });
        return pending;
      }
      const onVisible = () => { if (visible()) kick(true); else cancel(timer); };
      doc?.addEventListener?.("visibilitychange", onVisible);
      kick();
      return { kick, stop() { stopped = true; cancel(timer); doc?.removeEventListener?.("visibilitychange", onVisible); } };
    }

    // Pestaña «Carencias»: lo que los agentes registraron sobre herramientas que fallaron, denegaron o
    // faltaron (servidor: lib/tool-gaps-panel.js). Es global, no por chat: no necesita sesión abierta.
    // Reutiliza los estilos de la pestaña de trabajos (`.dsj-*`) y suma los propios `.dsg-*`.
    const GAPS_KIND = "cldesh-gaps";
    const GAPS_TAB_ID = "dsh-extra-tools-gaps";
    const GAPS_ROUTE_PREFIX = "dsh-extra-tools/gaps/";
    const GAPS_POLL_MS = 6000;
    const GAPS_GROUP_AFTER = 8;

    // Mismo encadenado que la pestaña de trabajos, pero con intervalo fijo: una lectura por vez,
    // sin latir oculto y sin solapar una pulsación con la lectura en vuelo.
    function startGapsPolling(refresh, doc, schedule = setTimeout, cancel = clearTimeout) {
      let timer, pending, wake = false, stopped = false;
      const visible = () => doc?.visibilityState !== "hidden";
      function kick(manual, replay = false) {
        cancel(timer);
        if (stopped || !visible()) return;
        if (pending) {
          if (manual === true) wake = true;
          return pending;
        }
        const asManual = manual === true || replay;
        pending = Promise.resolve().then(() => refresh(asManual)).then(() => {}, () => {})
          .finally(() => {
            pending = undefined;
            if (stopped || !visible()) { wake = false; return; }
            if (wake) { wake = false; return kick(false, true); }
            timer = schedule(kick, GAPS_POLL_MS);
          });
        return pending;
      }
      const onVisible = () => { if (visible()) kick(true); else cancel(timer); };
      doc?.addEventListener?.("visibilitychange", onVisible);
      kick();
      return { kick, stop() { stopped = true; cancel(timer); doc?.removeEventListener?.("visibilitychange", onVisible); } };
    }

    const GAP_KIND_LABEL = {
      failure: "Fallo",
      denied: "Denegada",
      missing: "Falta la herramienta",
      unclear: "Poco clara",
      slow: "Lenta",
      blocked: "Bloqueada",
      custom: "Pedido"
    };
    const GAP_SEVERITY_LABEL = { low: "baja", medium: "media", high: "alta" };

    const JOB_STATUS = {
      running: "En curso",
      stopping: "Deteniéndose",
      completed: "Terminado",
      killed: "Detenido",
      failed: "Falló"
    };

    function formatAge(ms) {
      const seconds = Math.max(0, Math.floor(ms / 1000));
      if (seconds < 60) return seconds + " s";
      const minutes = Math.floor(seconds / 60);
      if (minutes < 60) return minutes + " min";
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return rest === 0 ? hours + " h" : hours + " h " + rest + " min";
    }

    function formatBytes(bytes) {
      if (!Number.isFinite(bytes) || bytes < 1024) return Math.max(0, Math.round(bytes || 0)) + " B";
      const units = ["KB", "MB", "GB"];
      let value = bytes / 1024;
      let unit = 0;
      while (value >= 1024 && unit < units.length - 1) { value /= 1024; unit++; }
      return value.toFixed(1).replace(".", ",") + " " + units[unit];
    }

    /** Estado de una shell en palabras. */
    function shellState(shell) {
      if (shell.live) return "En curso";
      const parts = ["Terminada"];
      if (Number.isInteger(shell.exitCode)) parts.push("código " + shell.exitCode);
      if (shell.signal) parts.push(shell.signal);
      return parts.join(" · ");
    }

    /** El host describe el final en inglés («exit code: 1», «signal: SIGTERM»). */
    function jobDetail(detail) {
      if (typeof detail !== "string" || !detail) return "";
      return detail
        .replace(/\bexit code:?\s*(-?\d+)/giu, "código $1")
        .replace(/\bsignal:?\s*([A-Z0-9]+)/gu, "señal $1");
    }

    /** Tiempo de un trabajo: cuánto lleva o cuánto duró. */
    function jobTiming(job, now) {
      if (!Number.isFinite(job.startedAt)) return "";
      if (job.live) return "hace " + formatAge(now - job.startedAt);
      const end = Number.isFinite(job.finishedAt) ? job.finishedAt : now;
      return "duró " + formatAge(end - job.startedAt);
    }

    function tone(item) {
      if (item.live) return "live";
      if (item.status === "failed" || (Number.isInteger(item.exitCode) && item.exitCode !== 0)) return "error";
      return "done";
    }

    function errorMessage(response, fallback) {
      const error = response && response.error;
      if (error && typeof error.message === "string" && error.message) return error.message;
      return fallback;
    }

    // Colores ANSI básicos (SGR 30-37 y 90-97, negrita). Las shells ya llegan limpias del servidor; la
    // salida de un trabajo puede traer color de la herramienta (npm, git, pytest). Otras secuencias de
    // escape se quitan. Solo se arman spans con clase: el texto nunca se interpreta como HTML.
    const ANSI = /\u001B\[([0-9;]*)m|\u001B\][^\u0007\u001B]*(?:\u0007|\u001B\\)|\u001B\[[0-?]*[ -/]*[@-~]|\u001B[@-Z\\-_]/gu;
    const ANSI_NAMES = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"];

    /** Trozos `{ text, fg, bold }` de un texto con SGR; sin escapes, un solo trozo. */
    function ansiSegments(text) {
      const source = String(text || "");
      if (source.indexOf("\u001B") < 0) return [{ text: source, fg: "", bold: false }];
      const out = [];
      let fg = "";
      let bold = false;
      let last = 0;
      const push = (chunk) => {
        if (!chunk) return;
        const prev = out[out.length - 1];
        if (prev && prev.fg === fg && prev.bold === bold) prev.text += chunk;
        else out.push({ text: chunk, fg, bold });
      };
      ANSI.lastIndex = 0;
      let match;
      while ((match = ANSI.exec(source)) !== null) {
        push(source.slice(last, match.index));
        last = ANSI.lastIndex;
        if (match[1] === undefined) continue;
        const codes = match[1] === "" ? [0] : match[1].split(";").map(Number);
        for (let i = 0; i < codes.length; i++) {
          const code = codes[i];
          if (code === 0) { fg = ""; bold = false; }
          else if (code === 1) bold = true;
          else if (code === 22) bold = false;
          else if (code === 39) fg = "";
          else if (code >= 30 && code <= 37) fg = ANSI_NAMES[code - 30];
          else if (code >= 90 && code <= 97) fg = ANSI_NAMES[code - 90];
          else if ((code === 38 || code === 48) && codes[i + 1] === 5) i += 2;
          else if ((code === 38 || code === 48) && codes[i + 1] === 2) i += 4;
        }
      }
      push(source.slice(last));
      if (out.length === 0) out.push({ text: "", fg: "", bold: false });
      return out;
    }

    function AnsiText({ text }) {
      const parts = React.useMemo(() => ansiSegments(text), [text]);
      if (parts.length === 1 && !parts[0].fg && !parts[0].bold) return parts[0].text;
      return parts.map((part, index) => (part.fg || part.bold
        ? h("span", { key: index, className: "dsj-ansi", "data-fg": part.fg || undefined, "data-bold": part.bold ? "" : undefined }, part.text)
        : part.text));
    }

    /** Lo que importa del resumen para decidir si hay algo nuevo que pintar (sin el reloj del servidor). */
    function overviewSignature(value) {
      if (!value || typeof value !== "object") return "";
      const rest = Object.assign({}, value);
      delete rest.now;
      return JSON.stringify(rest);
    }

    function hasLive(value) {
      return Boolean(value && ((value.shells && value.shells.live > 0) || (value.jobs && value.jobs.live > 0)));
    }

    function countLabel(total, live, one, many) {
      return total + " " + (total === 1 ? one : many) + (live ? " · " + live + " en curso" : "");
    }

    const CSS = [
      // `--cldesh-muted` es el gris secundario que llega a AA en los dos temas; el terciario del host no.
      ".dsj-root{--dsj-accent:var(--cldesh-accent-solid,#1F6B42);--dsj-ring:var(--cldesh-focus,#1F6B42);--dsj-muted:var(--cldesh-muted,#5F5F5B);--dsj-ok:#1A7F37;--dsj-err:#97352B;display:flex;flex-direction:column;flex:auto;min-height:0;min-width:0;width:100%;font-size:13px;color:var(--dsw-alias-label-primary,inherit)}",
      "body[data-ds-dark-theme] .dsj-root{--dsj-accent:var(--cldesh-accent,#62BE8A);--dsj-ring:var(--cldesh-focus,#62BE8A);--dsj-muted:var(--cldesh-muted,#B0B0AB);--dsj-err:#FF958A;--dsj-ok:#3FB950}",
      ".dsj-head{display:flex;flex-direction:column;gap:6px;padding:10px 12px;border-bottom:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.3))}",
      ".dsj-row{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}",
      ".dsj-title{flex:auto;min-width:0}",
      ".dsj-meta{color:var(--dsj-muted);font-size:12px}",
      ".dsj-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;font:inherit;font-size:12px;padding:3px 9px;border-radius:6px;border:.5px solid var(--dsw-alias-border-l4,rgba(128,128,128,.4));background:transparent;color:inherit;cursor:pointer;flex:none}",
      ".dsj-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15))}",
      ".dsj-btn:disabled{opacity:.45;cursor:not-allowed}",
      "body[data-ds-dark-theme] .dsj-root select,body[data-ds-dark-theme] [data-dsh-jobs] select{color-scheme:dark}",
      ".dsj-btn[data-danger]{color:var(--dsj-err);border-color:currentColor}",
      ".dsj-btn:focus-visible,.dsj-out pre:focus-visible{outline:2px solid var(--dsj-ring);outline-offset:1px}",
      ".dsj-toggle:focus-visible{outline:2px solid var(--dsj-ring);outline-offset:-2px}",
      ".dsj-scroll{flex:auto;min-height:0;overflow:auto;padding:4px 0 16px}",
      ".dsj-section{padding:8px 0 4px}",
      ".dsj-section h3{margin:0;padding:4px 12px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,inherit)}",
      ".dsj-note{color:var(--dsj-muted);padding:6px 12px;margin:0}",
      ".dsj-error{color:var(--dsj-err);padding:6px 12px;margin:0}",
      ".dsj-item{border-bottom:.5px solid var(--dsw-alias-border-l5,rgba(128,128,128,.15))}",
      ".dsj-item-head{display:flex;align-items:center;gap:6px;padding:0 8px 0 4px;min-width:0}",
      ".dsj-item-head:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}",
      ".dsj-toggle{display:flex;align-items:center;gap:8px;flex:auto;min-width:0;padding:6px 4px;background:none;border:0;color:inherit;font:inherit;text-align:left;cursor:pointer}",
      ".dsj-chevron{width:12px;flex:none;color:var(--dsj-muted);font-size:10px}",
      ".dsj-dot{width:8px;height:8px;flex:none;border-radius:50%;corner-shape:round;background:var(--dsj-muted)}",
      ".dsj-dot[data-tone=live]{background:var(--dsj-accent)}",
      ".dsj-dot[data-tone=error]{background:var(--dsj-err)}",
      ".dsj-dot[data-tone=done]{background:var(--dsj-ok)}",
      ".dsj-text{display:flex;flex-direction:column;min-width:0;flex:auto}",
      ".dsj-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,Consolas,monospace;font-size:12px}",
      ".dsj-alias{display:inline-block;margin-right:6px;padding:0 5px;border-radius:4px;font-weight:600;color:var(--dsw-alias-label-secondary,inherit);background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15))}",
      ".dsj-sub{color:var(--dsj-muted);font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      // Las acciones no crecen, pero sí pueden encogerse: con flex:none una pregunta larga empujaba la fila
      // fuera del panel. Con flex-wrap y el texto partible, la confirmación baja de línea en vez de desbordar.
      ".dsj-actions{display:flex;align-items:center;gap:6px;flex:0 1 auto;flex-wrap:wrap;min-width:0;max-width:100%}",
      ".dsj-confirm{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0;font-size:12px}",
      ".dsj-confirm>span{min-width:0;overflow-wrap:anywhere}",
      ".dsj-out{margin:0 8px 8px 24px;border:.5px solid var(--dsw-alias-border-l5,rgba(128,128,128,.2));border-radius:6px;overflow:hidden}",
      ".dsj-out pre{margin:0;padding:8px;max-height:320px;overflow:auto;white-space:pre-wrap;word-break:break-word;font-family:ui-monospace,Consolas,monospace;font-size:12px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.06))}",
      ".dsj-out-foot{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:4px 8px;font-size:12px;color:var(--dsj-muted);border-top:.5px solid var(--dsw-alias-border-l5,rgba(128,128,128,.2))}",
      // La marca y su animación las publica dsh-cldesh-ui (lib/logo.js); sin él queda un punto.
      ".cldesh-ui-spinner{display:inline-flex;flex:none;align-items:center;justify-content:center;width:1em;height:1em;font-size:var(--cldesh-spinner-size,15px);line-height:1;color:var(--cldesh-accent-text,#1F6B42);font-style:normal}",
      ".cldesh-ui-spinner::before{content:\"\";display:block;width:1em;height:1em;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards}",
      "@media (prefers-reduced-motion:reduce){.cldesh-ui-spinner::before{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}}",
      ".dsj-status{padding:6px 12px;margin:0;font-size:12px;color:var(--dsw-alias-label-secondary,inherit)}",
      // 12 px: la marca va en un renglón de 12 px (cabecera de la salida o botón «Deteniendo…»).
      ".dsj-loading .cldesh-ui-spinner,.dsj-btn .cldesh-ui-spinner{--cldesh-spinner-size:12px}",
      ".dsj-loading{display:flex;align-items:center;gap:8px}",
      // Paleta ANSI con contraste AA sobre el fondo de la salida, en claro y en oscuro.
      ".dsj-out{--dsj-red:#B42318;--dsj-green:#1A7F37;--dsj-yellow:#8A6100;--dsj-blue:#0B5CAD;--dsj-magenta:#8E3FA8;--dsj-cyan:#0E6E78}",
      "body[data-ds-dark-theme] .dsj-out{--dsj-red:#FF7B72;--dsj-green:#3FB950;--dsj-yellow:#D29922;--dsj-blue:#79C0FF;--dsj-magenta:#D2A8FF;--dsj-cyan:#56D4DD}",
      ".dsj-ansi[data-bold]{font-weight:700}",
      ".dsj-ansi[data-fg=red]{color:var(--dsj-red)}.dsj-ansi[data-fg=green]{color:var(--dsj-green)}.dsj-ansi[data-fg=yellow]{color:var(--dsj-yellow)}",
      ".dsj-ansi[data-fg=blue]{color:var(--dsj-blue)}.dsj-ansi[data-fg=magenta]{color:var(--dsj-magenta)}.dsj-ansi[data-fg=cyan]{color:var(--dsj-cyan)}",
      ".dsj-ansi[data-fg=black],.dsj-ansi[data-fg=white]{color:var(--dsj-muted)}",
      ".dsj-paused{color:var(--cldesh-warn,var(--dsj-muted));font-weight:600}",
      // Pestaña «Carencias»: filtros, grupos por herramienta y detalle de cada entrada.
      ".dsg-filters{display:flex;align-items:center;gap:6px;flex-wrap:wrap}",
      ".dsg-input,.dsg-select{font:inherit;font-size:12px;padding:3px 6px;border-radius:6px;border:.5px solid var(--dsw-alias-border-l3,rgba(128,128,128,.45));background:var(--dsw-specific-input-major,var(--dsw-alias-bg-base,transparent));color:inherit;min-width:0}",
      ".dsg-input{flex:1 1 140px}",
      ".dsg-select{max-width:170px}",
      ".dsg-check{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsj-muted);cursor:pointer}",
      ".dsg-check input{accent-color:var(--dsj-accent);cursor:pointer}",
      ".dsg-check input:focus-visible{outline:2px solid var(--dsj-ring);outline-offset:2px}",
      ".dsg-group h3{margin:0;padding:6px 12px 2px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,inherit);display:flex;align-items:center;gap:6px}",
      ".dsg-group-count{font-weight:400;color:var(--dsj-muted)}",
      ".dsg-dot{width:8px;height:8px;flex:none;border-radius:50%;corner-shape:round;background:var(--dsj-muted)}",
      ".dsg-dot[data-severity=high]{background:var(--dsj-err)}.dsg-dot[data-severity=medium]{background:var(--cldesh-warn,#8A6100)}.dsg-dot[data-severity=low]{background:var(--dsj-ok)}",
      ".dsg-kind{display:inline-block;margin-right:6px;padding:0 5px;border-radius:4px;font-size:11px;color:var(--dsw-alias-label-secondary,inherit);background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.15))}",
      ".dsg-detail{margin:0 8px 8px 24px;padding:8px;border:.5px solid var(--dsw-alias-border-l5,rgba(128,128,128,.2));border-radius:6px;font-size:12px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.06))}",
      ".dsg-detail p{margin:0 0 6px;white-space:pre-wrap;word-break:break-word}",
      ".dsg-detail p:last-child{margin-bottom:0}",
      ".dsg-detail-label{color:var(--dsj-muted)}",
      ".dsg-resolved{color:var(--dsj-ok);font-size:12px;white-space:nowrap}",
      ".dsg-report{margin:0 12px 12px;padding:8px;max-height:260px;overflow:auto;white-space:pre-wrap;word-break:break-word;border:.5px solid var(--dsw-alias-border-l5,rgba(128,128,128,.2));border-radius:6px;font-family:ui-monospace,Consolas,monospace;font-size:12px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.06))}",
      ".dsg-input:focus-visible,.dsg-select:focus-visible,.dsg-report:focus-visible{outline:2px solid var(--dsj-ring);outline-offset:1px}",
      "@media (pointer:coarse),(max-width:760px){.dsg-input,.dsg-select,.dsg-check{min-height:44px}.dsg-input,.dsg-select{padding:6px 8px}.dsg-select{max-width:100%;flex:1 1 130px}.dsg-detail{margin-left:8px}}",
      "@media (pointer:coarse),(max-width:760px){.dsj-btn,.dsj-toggle{min-height:44px;min-width:44px}.dsj-btn{padding:6px 12px}.dsj-out{margin-left:8px}}",
      "@media (max-width:520px){.dsj-item-head{flex-wrap:wrap;padding:4px 8px}.dsj-item-head .dsj-actions{padding-left:20px}}",
      ".dsj-out{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}",
      ".dsj-out{@starting-style{opacity:0;transform:translateY(4px)}}",
      ".dsg-detail{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}",
      ".dsg-detail{@starting-style{opacity:0;transform:translateY(4px)}}",
      ".dsj-btn:active,.dsj-toggle:active{transform:translateY(1px)}",
      "@media (prefers-reduced-motion: reduce){.dsj-out,.dsg-detail{transition:none;transform:none}}",
      "@media (prefers-reduced-motion: reduce){.dsj-btn:active,.dsj-toggle:active{transform:none}}"
    ].join("\n");

    function injectStyle() {
      try {
        if (document.querySelector("style[data-plugin-css=\"" + PKG + "\"]")) return () => {};
        const tag = document.createElement("style");
        tag.dataset.plugin = PKG;
        tag.dataset.pluginCss = PKG;
        tag.textContent = CSS;
        document.head.appendChild(tag);
        return () => { try { tag.remove(); } catch { /* ya retirado */ } };
      } catch {
        return () => {};
      }
    }

    function TerminalIcon(props) {
      const size = (props && props.size) || 14;
      return h("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
        h("rect", { x: 1.5, y: 2.5, width: 13, height: 11, rx: 2, stroke: "currentColor", strokeWidth: 1.2 }),
        h("path", { d: "M4.5 6l2 2-2 2 M8 10.5h3.5", stroke: "currentColor", strokeWidth: 1.2, strokeLinecap: "round", strokeLinejoin: "round" }));
    }

    function Spinner() {
      return h("span", { className: "cldesh-ui-spinner", "aria-hidden": "true" });
    }

    /** Detener en dos pasos: el primer clic pregunta, el segundo confirma. */
    function StopButton({ label, question, busy, onConfirm }) {
      const [asking, setAsking] = React.useState(false);
      const triggerRef = React.useRef(null);
      const restoreFocus = React.useRef(false);
      // Al cancelar (botón «Cancelar» o Escape) el foco vuelve al botón que abrió la
      // pregunta: sin esto, el foco quedaba en un botón desmontado y caía en el cuerpo.
      React.useEffect(() => {
        if (!asking && restoreFocus.current) {
          restoreFocus.current = false;
          if (triggerRef.current && typeof triggerRef.current.focus === "function") triggerRef.current.focus({ preventScroll: true });
        }
      }, [asking]);
      const cancel = () => { restoreFocus.current = true; setAsking(false); };
      if (busy) return h("button", { type: "button", className: "dsj-btn", "aria-disabled": "true", "aria-busy": "true", onClick: (event) => event.preventDefault() }, h(Spinner), "Deteniendo…");
      if (!asking) return h("button", { type: "button", className: "dsj-btn", "data-danger": "", ref: triggerRef, onClick: () => setAsking(true) }, label);
      // Orden seguro: «Cancelar» primero y con foco inicial; la acción destructiva va
      // después y nunca recibe foco sola (un Enter distraído no detiene nada).
      return h("span", {
        className: "dsj-confirm",
        role: "group",
        "aria-label": question,
        onKeyDown: (event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          cancel();
        },
      },
        h("span", null, question),
        h("button", { type: "button", className: "dsj-btn", autoFocus: true, onClick: cancel }, "Cancelar"),
        // Este «Detener» queda donde estaba el primero: el segundo clic de un doble clic no confirma.
        h("button", { type: "button", className: "dsj-btn", "data-danger": "", onClick: (event) => { if (event && event.detail > 1) return; setAsking(false); onConfirm(); } }, label));
    }

    /** Un residuo de salida se nombra por su archivo: la ruta completa ya está en `title`. */
    function spillNames(list) {
      return (Array.isArray(list) ? list : [])
        .map((file) => {
          const full = String(file || "");
          const parts = full.split(/[\\/]+/u).filter(Boolean);
          return { name: parts.length ? parts[parts.length - 1] : full, full };
        })
        .filter((item) => item.name);
    }

    /** Huella de una salida abierta: cambia cuando hay que releerla (bytes o revisión). */
    function outputItemMark(kind, item) {
      const revision = kind === "shell" ? item.outputRev : item.bytes;
      return revision == null ? (item.live ? null : "done") : JSON.stringify([item.live, revision]);
    }

    /**
     * Qué salidas abiertas releer. Un trabajo en curso con los mismos bytes no se vuelve a pedir.
     * Las shells con revisión se releen solo si cambia; en un servidor anterior se mantiene el sondeo.
     */
    function outputReloadPlan(items, openKeys, marks) {
      const next = new Map();
      const reload = [];
      for (const [kind, item] of items) {
        if (!item) continue;
        const key = kind + ":" + item.id;
        if (!openKeys.has(key) || (!item.live && !marks.has(key))) continue;
        const mark = outputItemMark(kind, item);
        next.set(key, mark);
        if (mark === null || marks.get(key) !== mark) reload.push(key);
      }
      return { reload, marks: next };
    }

    /** Si la persona está al final de la salida (o recién la abrió), la sigue mientras crece. */
    function followsEnd(el) {
      return !el || el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    }

    function OutputView({ entry, live, onReload }) {
      const preRef = React.useRef(null);
      const stick = React.useRef(true);
      // `following` refleja `stick` en pantalla: si la persona sube a leer, el seguimiento se pausa y se
      // ofrece volver al final. Solo cambia de estado al cruzar el umbral (no en cada scroll).
      const [following, setFollowing] = React.useState(true);
      const value = (entry && entry.value) || {};
      const text = String(value.text || "").replace(/\s+$/u, "");
      React.useEffect(() => {
        const el = preRef.current;
        if (el && stick.current) el.scrollTop = el.scrollHeight;
      }, [text]);
      const toEnd = () => {
        const el = preRef.current;
        stick.current = true;
        setFollowing(true);
        if (el) {
          el.scrollTop = el.scrollHeight;
          if (typeof el.focus === "function") el.focus({ preventScroll: true });
        }
      };
      if (!entry || entry.status === "loading") return h("div", { className: "dsj-out" }, h("p", { className: "dsj-note dsj-loading", role: "status" }, h(Spinner), "Leyendo la salida…"));
      if (entry.status === "error") return h("div", { className: "dsj-out" }, h("p", { className: "dsj-error", role: "alert" }, entry.error), h("div", { className: "dsj-out-foot" }, h("button", { type: "button", className: "dsj-btn", onClick: onReload }, "Reintentar")));
      return h("div", { className: "dsj-out" },
        h("pre", {
          ref: preRef,
          tabIndex: 0,
          "aria-label": "Salida",
          onScroll: (event) => {
            const at = followsEnd(event.currentTarget);
            stick.current = at;
            if (at !== following) setFollowing(at);
          },
          onKeyDown: (event) => {
            if (event.key === "End" && (event.ctrlKey || event.metaKey)) {
              event.preventDefault();
              toEnd();
            }
          }
        }, text === "" ? "(todavía sin salida)" : h(AnsiText, { text })),
        h("div", { className: "dsj-out-foot" },
          value.clipped ? h("span", null, value.kind === "job" ? "Se muestra el final de " + formatBytes(value.total || 0) + "." : "Se muestra el final del historial.") : null,
          Array.isArray(value.spill) && value.spill.length
            ? h("span", null, "Completa en: ",
              spillNames(value.spill).map((item, index) => h("span", { key: item.full, title: item.full }, (index ? ", " : "") + item.name)))
            : null,
          h("span", { style: { flex: "auto" } }),
          live && !following ? h("span", { className: "dsj-paused", role: "status" }, "Seguimiento en pausa") : null,
          !following ? h("button", { type: "button", className: "dsj-btn", "data-dsj-to-end": "", "aria-keyshortcuts": "Control+End", title: "Ir al final y seguir la salida (Ctrl+Fin)", onClick: toEnd }, "Ir al final") : null,
          h("button", { type: "button", className: "dsj-btn", onClick: onReload }, "Actualizar salida")));
    }

    function ItemRow({ item, kind, now, open, entry, busy, onToggle, onReload, onStop }) {
      const title = kind === "shell" ? (item.name || "Shell persistente") : item.label || item.kind;
      const sub = kind === "shell"
        ? [item.type && item.type !== "shell" ? item.type : "", shellState(item), item.pid ? "PID " + item.pid : ""].filter(Boolean).join(" · ")
        : [item.kind, JOB_STATUS[item.status] || item.status, jobDetail(item.detail), jobTiming(item, now), item.bytes ? formatBytes(item.bytes) + " de salida" : ""].filter(Boolean).join(" · ");
      return h("div", { className: "dsj-item", "data-kind": kind, "data-live": item.live ? "true" : "false" },
        h("div", { className: "dsj-item-head" },
          h("button", { type: "button", className: "dsj-toggle", "aria-expanded": open, onClick: onToggle, title: open ? "Ocultar la salida" : "Ver la salida" },
            h("span", { className: "dsj-chevron", "aria-hidden": "true" }, open ? "▾" : "▸"),
            h("span", { className: "dsj-dot", "data-tone": tone(item), "aria-hidden": "true" }),
            h("span", { className: "dsj-text" },
              h("span", { className: "dsj-label", title: typeof title === "string" ? title : undefined },
                kind === "job" && Number.isInteger(item.alias) ? h("span", { className: "dsj-alias", title: "Número corto para /jobs salida " + item.alias + " o /jobs detener " + item.alias }, "#" + item.alias) : null,
                title),
              h("span", { className: "dsj-sub", title: sub || undefined }, sub))),
          item.live
            ? h("span", { className: "dsj-actions" }, h(StopButton, {
                label: kind === "shell" ? "Cerrar" : "Detener",
                question: kind === "shell" ? "¿Cerrar la shell?" : "¿Detener el trabajo?",
                busy,
                onConfirm: onStop
              }))
            : null),
        open ? h(OutputView, { entry, live: item.live === true, onReload }) : null);
    }

    function makeBody(getRpc) {
      return function JobsPanelBody(props) {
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
        const [open, setOpen] = React.useState(() => new Set());
        const [outputs, setOutputs] = React.useState(() => new Map());
        const [busy, setBusy] = React.useState(() => new Set());
        const [notice, setNotice] = React.useState("");
        const [refreshing, setRefreshing] = React.useState(false);
        const alive = React.useRef(true);
        const lastSignature = React.useRef("");
        const openRef = React.useRef(open);
        openRef.current = open;
        const outputSignatures = React.useRef(new Map());
        const loadOutputRef = React.useRef(null);
        const pollRef = React.useRef(null);
        const outputMarks = React.useRef(new Map());
        const outputPending = React.useRef(new Map());
        const outputQueued = React.useRef(new Set());
        // Cada montaje o reactivación del sondeo abre una generación: lo que responda una anterior (pestaña
        // oculta y vuelta, otro chat) se descarta, y al irse se aborta lo que quedó en vuelo.
        const generation = React.useRef(0);
        const abortRef = React.useRef(null);
        const refreshOpenOutputs = (overview) => {
          const items = [...(overview.shells ? overview.shells.items : []).map((s) => ["shell", s]), ...(overview.jobs ? overview.jobs.items : []).map((j) => ["job", j])];
          const plan = outputReloadPlan(items, openRef.current, outputMarks.current);
          outputMarks.current = plan.marks;
          if (loadOutputRef.current) for (const key of plan.reload) {
            const cut = key.indexOf(":");
            loadOutputRef.current(key.slice(0, cut), key.slice(cut + 1), true);
          }
        };

        const call = React.useCallback((endpoint, payload) => {
          let rpc;
          try { rpc = getRpc(); } catch { rpc = undefined; }
          if (typeof rpc !== "function") return Promise.reject(new Error("La conexión con CLDESH no está disponible."));
          return Promise.resolve().then(() => rpc(endpoint, { sessionId, ...payload }, abortRef.current ? abortRef.current.signal : undefined));
        }, [sessionId]);

        const refresh = React.useCallback((manual) => {
          if (typeof sessionId !== "string") return Promise.resolve();
          if (manual === true) setRefreshing(true);
          const token = generation.current;
          // La generación se compara aparte de `alive`: al volver a la pestaña `alive` se rearma, y sin esto
          // una respuesta vieja pisaría la lectura nueva.
          const current = () => alive.current && token === generation.current;
          const fail = (message) => setState((s) => (s.status === "error" && s.error === message ? s : { ...s, status: "error", error: message }));
          const openShells = [...openRef.current].filter(key => key.startsWith("shell:")).map(key => key.slice(6));
          return call("overview", { openShells })
            .finally(() => { if (current() && manual === true) setRefreshing(false); })
            .then((response) => {
              if (!current()) return;
              if (response && response.ok === true && response.value) {
                // Sin cambios (y sin nada en curso cuyo «hace N s» avance) no hay estado nuevo: el sondeo
                // cada 3 s ya no repinta el panel entero cuando no pasa nada.
                const signature = overviewSignature(response.value);
                const changed = signature !== lastSignature.current || hasLive(response.value);
                lastSignature.current = signature;
                setState((s) => (!changed && s.status === "ready" ? s : { status: "ready", value: response.value, error: "" }));
                refreshOpenOutputs(response.value);
                return response.value;
              } else {
                fail(errorMessage(response, "No se pudieron leer las shells y los trabajos."));
              }
            }, (error) => {
              if (current()) fail((error && error.message) || "No se pudieron leer las shells y los trabajos.");
            });
        }, [call, sessionId]);

        const loadOutput = React.useCallback((kind, id, replay) => {
          const key = kind + ":" + id;
          const token = generation.current;
          const current = () => alive.current && token === generation.current;
          if (outputPending.current.get(key) === token) {
            if (replay === true) outputQueued.current.add(key);
            return;
          }
          outputPending.current.set(key, token);
          const finish = () => {
            if (outputPending.current.get(key) !== token) return false;
            outputPending.current.delete(key);
            if (!current()) { outputQueued.current.delete(key); return false; }
            return { again: outputQueued.current.delete(key) };
          };
          // Solo se marca «cargando» la primera vez; una relectura no toca el estado hasta tener respuesta,
          // y si la salida es la misma no lo toca en absoluto.
          setOutputs((seen) => (seen.get(key) && seen.get(key).value ? seen : new Map(seen).set(key, { status: "loading" })));
          return call("output", { kind, id }).then((response) => {
            const done = finish();
            if (!done) return;
            const ok = response && response.ok === true;
            const signature = ok ? JSON.stringify(response.value) : "";
            const replayQueued = () => { if (done.again && current()) loadOutputRef.current(kind, id); };
            if (ok && outputSignatures.current.get(key) === signature) { replayQueued(); return; }
            outputSignatures.current.set(key, signature);
            if (!ok) outputMarks.current.delete(key);
            const entry = ok
              ? { status: "ready", value: response.value }
              : { status: "error", error: errorMessage(response, "No se pudo leer la salida.") };
            setOutputs((seen) => {
              const previous = seen.get(key);
              if (!ok && previous && previous.status === "error" && previous.error === entry.error) return seen;
              return new Map(seen).set(key, entry);
            });
            replayQueued();
          }, () => {
            const done = finish();
            if (!done) return;
            outputSignatures.current.delete(key);
            outputMarks.current.delete(key);
            setOutputs((seen) => {
              const previous = seen.get(key);
              if (previous && previous.status === "error" && previous.error === "No se pudo leer la salida.") return seen;
              return new Map(seen).set(key, { status: "error", error: "No se pudo leer la salida." });
            });
            if (done.again) loadOutputRef.current(kind, id);
          });
        }, [call]);
        loadOutputRef.current = loadOutput;
        const markAndLoadOutput = (kind, item, replay) => {
          const key = kind + ":" + item.id;
          const mark = outputItemMark(kind, item);
          if (mark === null) outputMarks.current.delete(key);
          else outputMarks.current.set(key, mark);
          loadOutput(kind, item.id, replay);
        };

        React.useEffect(() => {
          alive.current = true;
          generation.current += 1;
          outputPending.current.clear();
          outputQueued.current.clear();
          outputMarks.current.clear();
          setBusy((current) => (current.size ? new Set() : current));
          setRefreshing(false);
          // La lectura en vuelo se cancela al ocultar o desmontar: su respuesta ya no sirve.
          const controller = typeof AbortController === "function" ? new AbortController() : undefined;
          abortRef.current = controller;
          const leave = () => {
            alive.current = false;
            if (controller) controller.abort();
            if (abortRef.current === controller) abortRef.current = null;
          };
          if (!visible) return leave;
          const poll = startJobsPolling(refresh, typeof document === "undefined" ? undefined : document);
          pollRef.current = poll;
          return () => {
            leave();
            poll.stop();
            pollRef.current = null;
          };
        }, [refresh, visible]);

        const value = state.value;
        // «Actualizar» marca su aviso al instante: si hay una lectura en vuelo, la repetición llega abajo.
        const wake = () => {
          if (typeof sessionId !== "string") return Promise.resolve();
          setRefreshing(true);
          return pollRef.current ? pollRef.current.kick(true) : refresh(true);
        };

        const toggle = (kind, item) => {
          const key = kind + ":" + item.id;
          // La lectura de la salida va fuera del actualizador: React puede repetir un
          // actualizador (StrictMode) y cada repetición dispararía otro pedido al servidor.
          const opening = !open.has(key);
          setOpen((current) => {
            const next = new Set(current);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
          });
          if (opening) markAndLoadOutput(kind, item, true);
        };

        const stop = (kind, id) => {
          const key = kind + ":" + (id || "all");
          const token = generation.current;
          const current = () => alive.current && token === generation.current;
          setBusy((current) => new Set(current).add(key));
          call("stop", id ? { kind, id } : { kind }).then((response) => {
            if (!current()) return;
            if (response && response.ok === true) {
              const stopped = response.value && Number.isInteger(response.value.stopped) ? response.value.stopped : null;
              setNotice(kind === "shell"
                ? "Pediste cerrar la shell. El agente empieza una nueva la próxima vez que la use."
                : stopped !== null
                  ? (stopped === 0 ? "No había trabajos en curso." : "Pediste detener " + stopped + (stopped === 1 ? " trabajo" : " trabajos") + ". El agente recibe el aviso.")
                  : "Pediste detener el trabajo. El agente recibe el aviso.");
            } else {
              setNotice(errorMessage(response, "No se pudo detener."));
            }
            wake();
          }, () => { if (current()) setNotice("No se pudo detener."); })
            .finally(() => { if (current()) setBusy((current) => { const next = new Set(current); next.delete(key); return next; }); });
        };

        const now = value && Number.isFinite(value.now) ? value.now : Date.now();
        const shells = value && value.shells ? value.shells : { items: [], total: 0, live: 0, available: false };
        const jobs = value && value.jobs ? value.jobs : { items: [], total: 0, live: 0, available: false };

        const rows = (kind, list) => list.items.map((item) => h(ItemRow, {
          key: kind + ":" + item.id,
          item,
          kind,
          now,
          open: open.has(kind + ":" + item.id),
          entry: outputs.get(kind + ":" + item.id),
          busy: busy.has(kind + ":" + item.id),
          onToggle: () => toggle(kind, item),
          onReload: () => markAndLoadOutput(kind, item, true),
          onStop: () => stop(kind, item.id)
        }));

        let content;
        if (typeof sessionId !== "string") content = h("p", { className: "dsj-note" }, "Abre una conversación para ver sus shells y trabajos.");
        else if (state.status === "loading") content = h("p", { className: "dsj-note dsj-loading", role: "status" }, h(Spinner), "Leyendo shells y trabajos…");
        else if (state.status === "error" && !value) content = h("div", null,
          h("p", { className: "dsj-error", role: "alert" }, state.error),
          h("p", { className: "dsj-note" }, h("button", { type: "button", className: "dsj-btn", onClick: wake }, "Reintentar")));
        else content = [
          h("section", { key: "shells", className: "dsj-section", "aria-label": "Shells persistentes" },
            h("h3", null, "Shells persistentes"),
            !shells.available
              ? h("p", { className: "dsj-note" }, "Este perfil no incluye shells persistentes.")
              : value && value.chatOpen === false
                ? h("p", { className: "dsj-note" }, "El chat no está abierto: sus shells se cierran con él.")
                : shells.items.length === 0
                  ? h("p", { className: "dsj-note" }, "No hay shells abiertas en este chat. El agente abre una al usar terminales persistentes; también puedes verlas con /jobs shells.")
                  : rows("shell", shells)),
          h("section", { key: "jobs", className: "dsj-section", "aria-label": "Trabajos en segundo plano" },
            h("h3", null, "Trabajos en segundo plano"),
            !jobs.available
              ? h("p", { className: "dsj-note" }, "Este perfil no incluye trabajos en segundo plano.")
              : jobs.items.length === 0
                ? h("p", { className: "dsj-note" }, "No hay trabajos en este chat. El agente los crea cuando deja un comando corriendo en segundo plano; también puedes verlos con /jobs.")
                : rows("job", jobs))
        ];

        return h("div", { className: "dsj-root", "data-cldesh-jobs": "" },
          h("div", { className: "dsj-head" },
            // El título ya está en la pestaña: arriba van los contadores y las acciones.
            h("div", { className: "dsj-row" },
              h("span", { className: "dsj-meta dsj-title" }, value
                ? countLabel(shells.total, shells.live, "shell", "shells") + " · " + countLabel(jobs.total, jobs.live, "trabajo", "trabajos")
                : "Shells y trabajos del chat"),
              jobs.live > 1 ? h(StopButton, { label: "Detener todos", question: "¿Detener los " + jobs.live + " trabajos en curso?", busy: busy.has("jobs-all:all"), onConfirm: () => stop("jobs-all") }) : null,
              h("button", { type: "button", className: "dsj-btn", disabled: refreshing, "aria-busy": refreshing ? "true" : undefined, onClick: wake }, refreshing ? h(Spinner) : null, "Actualizar"))),
          h("div", { className: "dsj-scroll" },
            notice ? h("p", { className: "dsj-status", role: "status", style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 } },
              h("span", null, notice),
              h("button", { type: "button", className: "dsj-btn", "aria-label": "Cerrar aviso", onClick: () => setNotice("") }, "×")) : null,
            state.status === "error" && value ? h("p", { className: "dsj-error", role: "alert" }, state.error) : null,
            content));
      };
    }

    function Title() {
      return h("span", null, "Shells y trabajos");
    }

    // Pestaña «Carencias»

    const GAPS_TITLE = "Carencias";

    function gapKindLabel(kind) {
      return GAP_KIND_LABEL[kind] || String(kind || "");
    }

    /** «hace 4 min» desde el último registro de la entrada. */
    function gapAge(iso, now) {
      const at = Date.parse(iso || "");
      if (!Number.isFinite(at)) return "";
      return "hace " + formatAge(Math.max(0, now - at));
    }

    /** dd/mm/aaaa hh:mm en hora local: la hora exacta del registro, además de la antigüedad. */
    /** Huella de la lista de carencias: si no cambia, el sondeo no repinta el panel. */
    function gapsViewKey(totals, entries) {
      const t = totals || {};
      const parts = [[t.open, t.resolved, t.total].join(",")];
      for (const entry of Array.isArray(entries) ? entries : []) {
        parts.push([entry && entry.id, entry && entry.open, entry && entry.count, entry && entry.lastAt, entry && entry.resolvedAt, entry && entry.summary, entry && entry.resolution, entry && entry.wanted, entry && entry.detail, entry && entry.model].join("\u0001"));
      }
      return parts.join("\n");
    }

    function gapWhen(iso) {
      const at = Date.parse(iso || "");
      if (!Number.isFinite(at)) return "";
      const date = new Date(at);
      const pad = (value) => (value < 10 ? "0" + value : String(value));
      return pad(date.getDate()) + "/" + pad(date.getMonth() + 1) + "/" + date.getFullYear() + " " + pad(date.getHours()) + ":" + pad(date.getMinutes());
    }

    function gapTimes(entry) {
      const count = Number(entry && entry.count) || 1;
      return count > 1 ? " ×" + count : "";
    }

    /**
     * «mostrando 300 de 450» cuando el panel no pudo traerlas todas. Antes decía el total sin aclarar
     * que solo listaba una página, así que una carencia vieja no se alcanzaba desde la interfaz.
     */
    function gapsPageNote(shownCount, totalCount) {
      const shown = Number(shownCount) || 0;
      const total = Number(totalCount) || 0;
      if (!shown || total <= shown) return "";
      return " · mostrando " + shown + " de " + total + ": filtra por herramienta o texto para las demás";
    }

    /** «3 abiertas · 5 entradas · 2 resueltas». */
    function gapTotalsLine(totals) {
      const open = Number(totals && totals.open) || 0;
      const total = Number(totals && totals.total) || 0;
      const resolved = Number(totals && totals.resolved) || 0;
      return open + " " + (open === 1 ? "abierta" : "abiertas") + " · " + total + " " + (total === 1 ? "entrada" : "entradas") + " · " + resolved + " " + (resolved === 1 ? "resuelta" : "resueltas");
    }

    function gapSeverityLine(totals) {
      const by = (totals && totals.bySeverity) || {};
      return "Gravedad: " + (by.high || 0) + " alta, " + (by.medium || 0) + " media, " + (by.low || 0) + " baja";
    }

    /** Filtro del panel: texto libre (resumen, detalle, pedido, herramienta), herramienta, tipo y abiertas. */
    function matchesGapFilters(entry, filters) {
      if (!entry) return false;
      const current = filters || {};
      if (current.onlyOpen === true && entry.open === false) return false;
      if (current.tool && (entry.tool || "") !== current.tool) return false;
      if (current.kind && entry.kind !== current.kind) return false;
      const query = String(current.query || "").trim().toLowerCase();
      if (query === "") return true;
      const haystack = [entry.summary, entry.detail, entry.wanted, entry.tool, gapKindLabel(entry.kind), entry.resolution, entry.sessionId, entry.model]
        .filter(Boolean).join(" ").toLowerCase();
      return haystack.indexOf(query) >= 0;
    }

    /** Grupos por herramienta, con las más señaladas primero (y las sin herramienta al final). */
    function groupGaps(entries) {
      const groups = new Map();
      for (const entry of entries || []) {
        const key = entry.tool || "";
        const list = groups.get(key) || [];
        list.push(entry);
        groups.set(key, list);
      }
      return [...groups.entries()]
        .map(([tool, list]) => ({ tool, entries: list, lastAt: (list[0] && (list[0].lastAt || list[0].at)) || "" }))
        .sort((a, b) => (a.tool === "" ? 1 : 0) - (b.tool === "" ? 1 : 0) || b.entries.length - a.entries.length || a.tool.localeCompare(b.tool));
    }

    /** Markdown de una sola carencia: lo que copia «Copiar informe» de la fila. */
    function gapMarkdown(entry) {
      if (!entry) return "";
      const lines = ["- **" + gapKindLabel(entry.kind) + "** en " + (entry.tool || "una herramienta sin nombre") + gapTimes(entry) + ": " + (entry.summary || "")];
      if (entry.detail) lines.push("  " + String(entry.detail).replace(/\n+/gu, " "));
      if (entry.wanted) lines.push("  - Habría servido: " + String(entry.wanted).replace(/\n+/gu, " "));
      if (entry.resolvedAt) lines.push("  - Resuelta: " + (entry.resolution || "sin nota"));
      return lines.join("\n");
    }

    /** Portapapeles del navegador. Si no está, la vista muestra el texto para copiarlo a mano. */
    function copyText(text) {
      try {
        if (typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
          return Promise.resolve(navigator.clipboard.writeText(text)).then(() => true, () => false);
        }
      } catch {
        return Promise.resolve(false);
      }
      return Promise.resolve(false);
    }

    function GapIcon(props) {
      const size = (props && props.size) || 14;
      return h("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", "aria-hidden": "true" },
        h("path", { d: "M8 2.2 14.2 13H1.8L8 2.2Z", stroke: "currentColor", strokeWidth: 1.2, strokeLinejoin: "round" }),
        h("path", { d: "M8 6.2v3.2M8 11.2v.6", stroke: "currentColor", strokeWidth: 1.2, strokeLinecap: "round" }));
    }

    function GapRow({ entry, now, open, busy, noteOpen, noteText, onToggle, onNoteOpen, onNoteText, onNoteCancel, onResolve, onCopy }) {
      const resolveTriggerRef = React.useRef(null);
      const restoreResolveFocus = React.useRef(false);
      React.useEffect(() => {
        if (!noteOpen && restoreResolveFocus.current) {
          restoreResolveFocus.current = false;
          if (resolveTriggerRef.current && typeof resolveTriggerRef.current.focus === "function") {
            resolveTriggerRef.current.focus({ preventScroll: true });
          }
        }
      }, [noteOpen]);
      const cancelNote = () => { restoreResolveFocus.current = true; onNoteCancel(); };
      // El chat no se nombra con su id: el panel ya es del chat que lo abre.
      const sub = [gapKindLabel(entry.kind) + gapTimes(entry),
        gapAge(entry.lastAt || entry.at, now)].filter(Boolean).join(" · ");
      return h("div", { className: "dsj-item", "data-gap": entry.id, "data-gap-open": entry.open ? "true" : "false" },
        h("div", { className: "dsj-item-head" },
          h("button", { type: "button", className: "dsj-toggle", "aria-expanded": open, onClick: onToggle, title: open ? "Ocultar el detalle" : "Ver el detalle" },
            h("span", { className: "dsj-chevron", "aria-hidden": "true" }, open ? "▾" : "▸"),
            h("span", { className: "dsg-dot", "data-severity": entry.severity || "medium", "aria-hidden": "true" }),
            h("span", { className: "dsj-text" },
              h("span", { className: "dsj-label", title: entry.summary },
                entry.open === false ? h("span", { className: "dsg-kind" }, "Resuelta") : null,
                entry.summary || "(sin resumen)"),
              h("span", { className: "dsj-sub", title: sub }, sub)))),
        open ? h("div", { className: "dsg-detail" },
          entry.detail ? h("p", null, entry.detail) : h("p", { className: "dsg-detail-label" }, "Sin detalle: la captura automática guarda solo la primera línea del error."),
          entry.wanted ? h("p", null, h("span", { className: "dsg-detail-label" }, "Habría servido: "), entry.wanted) : null,
          entry.resolvedAt ? h("p", null, h("span", { className: "dsg-detail-label" }, "Resuelta: "), entry.resolution || "sin nota") : null,
          h("p", { className: "dsg-detail-label" }, "Registrada: " + gapWhen(entry.at) + (entry.count > 1 ? " · última vez " + gapWhen(entry.lastAt || entry.at) : "")),
          entry.model ? h("p", { className: "dsg-detail-label" }, "Modelo: " + entry.model) : null,
          noteOpen
            ? h("div", { className: "dsj-row" },
              h("input", {
                className: "dsg-input",
                type: "text",
                autoFocus: true,
                value: noteText || "",
                placeholder: "Nota (opcional): qué se arregló o por qué se cierra",
                "aria-label": "Nota de la resolución",
                onChange: (event) => onNoteText(event.currentTarget.value),
                onKeyDown: (event) => { if (event.key === "Enter") { event.preventDefault(); onResolve(noteText || ""); } if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancelNote(); } }
              }),
              h("button", { type: "button", className: "dsj-btn", disabled: busy, "aria-busy": busy ? "true" : undefined, onClick: () => onResolve(noteText || "") }, busy ? h(Spinner) : null, "Guardar"),
              h("button", { type: "button", className: "dsj-btn", disabled: busy, onClick: cancelNote }, "Cancelar"))
            : h("div", { className: "dsj-actions" },
              entry.open
                ? h("button", { type: "button", className: "dsj-btn", ref: resolveTriggerRef, disabled: busy, "aria-busy": busy ? "true" : undefined, onClick: onNoteOpen }, busy ? h(Spinner) : null, "Marcar resuelta")
                : h("span", { className: "dsg-resolved" }, "Resuelta"),
              h("button", { type: "button", className: "dsj-btn", onClick: onCopy }, "Copiar informe"))) : null);
    }

    function makeGapsBody(getRpc) {
      return function GapsPanelBody(props) {
        let visible = true;
        if (props && typeof props.useTabInfo === "function") {
          try {
            const info = props.useTabInfo();
            visible = !(info && info.tab && info.tab.visible === false);
          } catch {
            visible = true;
          }
        }
        const [state, setState] = React.useState({ status: "loading", totals: null, entries: [], error: "" });
        const [filters, setFilters] = React.useState({ query: "", tool: "", kind: "", onlyOpen: true });
        const [expanded, setExpanded] = React.useState(() => new Set());
        const [notes, setNotes] = React.useState(() => new Map());
        const [busy, setBusy] = React.useState(() => new Set());
        const [notice, setNotice] = React.useState("");
        const [manual, setManual] = React.useState("");
        const [refreshing, setRefreshing] = React.useState(false);
        const [reportBusy, setReportBusy] = React.useState(false);
        const alive = React.useRef(true);
        const lastKey = React.useRef("");
        const refreshId = React.useRef(0);
        const pollRef = React.useRef(null);
        const abortRef = React.useRef(null);
        const generation = React.useRef(0);

        const call = React.useCallback((endpoint, payload) => {
          let rpc;
          try { rpc = getRpc(); } catch { rpc = undefined; }
          if (typeof rpc !== "function") return Promise.reject(new Error("La conexión con CLDESH no está disponible."));
          return Promise.resolve().then(() => rpc(endpoint, payload || {}, abortRef.current ? abortRef.current.signal : undefined));
        }, []);

        const refresh = React.useCallback((manualFlag) => {
          if (manualFlag === true) setRefreshing(true);
          const id = ++refreshId.current;
          const current = () => alive.current && id === refreshId.current;
          const fallback = "No se pudieron leer las carencias. Pulsa Actualizar para reintentar.";
          const fail = (error) => {
            if (!current()) return;
            lastKey.current = "";
            setState((state) => (state.status === "error" && state.error === error ? state : { ...state, status: "error", error }));
          };
          return call("list").then((listed) => {
            if (!current()) return;
            if (listed?.ok !== true || !listed.value?.totals || !Array.isArray(listed.value.entries)) {
              fail(errorMessage(listed, fallback));
              return;
            }
            const { entries, totals } = listed.value;
            const key = gapsViewKey(totals, entries);
            if (key === lastKey.current) return;
            lastKey.current = key;
            setState({ status: "ready", totals, entries, shown: Number(listed.value.shown) || entries.length, totalEntries: Number(listed.value.total) || entries.length, error: "" });
          }, (error) => fail(error?.message || fallback)).finally(() => { if (current()) setRefreshing(false); });
        }, [call]);

        React.useEffect(() => {
          alive.current = true;
          refreshId.current += 1;
          generation.current += 1;
          setRefreshing(false);
          setBusy((current) => (current.size ? new Set() : current));
          setReportBusy(false);
          if (!visible) {
            return () => {
              alive.current = false;
              generation.current += 1;
            };
          }
          const controller = typeof AbortController === "function" ? new AbortController() : undefined;
          abortRef.current = controller;
          const leave = () => {
            alive.current = false;
            generation.current += 1;
            if (controller) controller.abort();
            if (abortRef.current === controller) abortRef.current = null;
          };
          const poll = startGapsPolling(refresh, typeof document === "undefined" ? undefined : document);
          pollRef.current = poll;
          return () => {
            leave();
            poll.stop();
            pollRef.current = null;
          };
        }, [refresh, visible]);

        const refreshNow = (manualFlag) => {
          if (pollRef.current) return pollRef.current.kick(manualFlag === true);
          if (!visible) return Promise.resolve();
          return refresh(manualFlag);
        };

        const setFilter = (patch) => setFilters((current) => ({ ...current, ...patch }));

        const toggle = (id) => setExpanded((current) => {
          const next = new Set(current);
          if (next.has(id)) next.delete(id); else next.add(id);
          return next;
        });

        const markResolved = (id, note) => {
          const token = generation.current;
          const current = () => alive.current && token === generation.current;
          setBusy((current) => new Set(current).add(id));
          call("resolve", { id, note }).then((response) => {
            if (!current()) return;
            if (response && response.ok === true) {
              setNotice("Carencia resuelta.");
              setNotes((current) => { const next = new Map(current); next.delete(id); return next; });
            } else {
              setNotice(errorMessage(response, "No se pudo marcar como resuelta."));
            }
            refreshNow(true);
          }, () => { if (current()) setNotice("No se pudo marcar como resuelta."); })
            .finally(() => { if (current()) setBusy((current) => { const next = new Set(current); next.delete(id); return next; }); });
        };

        const copyBigReport = () => {
          if (reportBusy) return;
          const token = generation.current;
          const current = () => alive.current && token === generation.current;
          setReportBusy(true);
          call("report", {}).then((response) => {
            if (!current()) return;
            if (!response || response.ok !== true) { setNotice(errorMessage(response, "No se pudo armar el informe.")); return; }
            const markdown = response.value.markdown || "";
            return copyText(markdown).then((done) => {
              if (!current()) return;
              setManual(done ? "" : markdown);
              setNotice(done ? "Informe copiado: pégalo en el pedido de mejora." : "Este navegador no dejó copiar: el informe quedó abajo para copiarlo a mano.");
            });
          }, () => { if (current()) setNotice("No se pudo armar el informe."); })
            .finally(() => { if (current()) setReportBusy(false); });
        };

        const copyEntry = (entry) => {
          const markdown = gapMarkdown(entry);
          const token = generation.current;
          const current = () => alive.current && token === generation.current;
          copyText(markdown).then((done) => {
            if (!current()) return;
            setManual(done ? "" : markdown);
            setNotice(done ? "Carencia copiada." : "Este navegador no dejó copiar: el texto quedó abajo para copiarlo a mano.");
          });
        };

        const totals = state.totals;
        const entries = Array.isArray(state.entries) ? state.entries : [];
        const shown = entries.filter((entry) => matchesGapFilters(entry, filters));
        const now = Date.now();
        const tools = Array.from(new Set(entries.map((entry) => entry.tool || "").filter(Boolean))).sort();
        const kinds = Array.from(new Set(entries.map((entry) => entry.kind).filter(Boolean)));

        const rows = (list) => list.map((entry) => h(GapRow, {
          key: entry.id,
          entry,
          now,
          open: expanded.has(entry.id),
          busy: busy.has(entry.id),
          noteOpen: Boolean(notes.get(entry.id) && notes.get(entry.id).open),
          noteText: notes.get(entry.id) ? notes.get(entry.id).text : "",
          onToggle: () => toggle(entry.id),
          onNoteOpen: () => setNotes((current) => new Map(current).set(entry.id, { open: true, text: "" })),
          onNoteText: (text) => setNotes((current) => new Map(current).set(entry.id, { open: true, text })),
          onNoteCancel: () => { setNotes((current) => { const next = new Map(current); next.delete(entry.id); return next; }); },
          onResolve: (note) => markResolved(entry.id, note),
          onCopy: () => copyEntry(entry)
        }));

        let content;
        if (state.status === "loading") content = h("p", { className: "dsj-note dsj-loading", role: "status" }, h(Spinner), "Leyendo carencias…");
        else if (state.status === "error" && !totals) content = h("div", null,
          h("p", { className: "dsj-error", role: "alert" }, state.error),
          h("p", { className: "dsj-note" }, h("button", { type: "button", className: "dsj-btn", onClick: () => { refreshNow(true); } }, "Reintentar")));
        else if (entries.length === 0) content = h("p", { className: "dsj-note" }, "Todavía no hay carencias registradas. Aparecen solas cuando una herramienta falla o pide un permiso, y cuando el agente avisa de que una herramienta no le alcanzó.");
        else if (shown.length === 0) content = h("div", { className: "dsj-note", role: "status", style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 } },
          h("span", null, "Ninguna carencia coincide con el filtro. Cambia la búsqueda o incluye las resueltas."),
          h("button", { type: "button", className: "dsj-btn", onClick: () => setFilters({ query: "", tool: "", kind: "", onlyOpen: false }) }, "Limpiar filtros"));
        else if (shown.length > GAPS_GROUP_AFTER) {
          content = groupGaps(shown).map((group) => h("section", { key: group.tool || "sin-herramienta", className: "dsg-group", "aria-label": group.tool || "Sin herramienta" },
            h("h3", null, group.tool || "Sin herramienta",
              h("span", { className: "dsg-group-count" }, group.entries.length + (group.entries.length === 1 ? " carencia" : " carencias") + (group.lastAt ? " · " + gapAge(group.lastAt, now) : ""))),
            rows(group.entries)));
        } else content = rows(shown);

        return h("div", { className: "dsj-root", "data-cldesh-gaps": "" },
          h("div", { className: "dsj-head" },
            h("div", { className: "dsj-row" },
              h("span", { className: "dsj-meta dsj-title" }, totals ? gapTotalsLine(totals) + gapsPageNote(state.shown, state.totalEntries) : "Carencias de herramientas"),
              h("button", { type: "button", className: "dsj-btn", disabled: refreshing, "aria-busy": refreshing ? "true" : undefined, onClick: () => { refreshNow(true); } }, refreshing ? h(Spinner) : null, "Actualizar")),
            h("div", { className: "dsj-row" },
              h("span", { className: "dsj-meta" }, totals ? gapSeverityLine(totals) : ""),
              h("span", { style: { flex: "auto" } }),
              h("button", { type: "button", className: "dsj-btn", disabled: !totals || reportBusy, "aria-busy": reportBusy ? "true" : undefined, onClick: copyBigReport }, reportBusy ? h(Spinner) : null, "Copiar informe")),
            h("div", { className: "dsg-filters" },
              h("input", {
                className: "dsg-input",
                type: "search",
                value: filters.query,
                placeholder: "Buscar carencias…",
                "aria-label": "Buscar carencias",
                onChange: (event) => setFilter({ query: event.currentTarget.value })
              }),
              h("select", { className: "dsg-select", value: filters.tool, "aria-label": "Filtrar por herramienta", onChange: (event) => setFilter({ tool: event.currentTarget.value }) },
                h("option", { value: "" }, "Todas las herramientas"),
                tools.map((tool) => h("option", { key: tool, value: tool }, tool))),
              h("select", { className: "dsg-select", value: filters.kind, "aria-label": "Filtrar por tipo", onChange: (event) => setFilter({ kind: event.currentTarget.value }) },
                h("option", { value: "" }, "Todos los tipos"),
                kinds.map((kind) => h("option", { key: kind, value: kind }, gapKindLabel(kind)))),
              h("label", { className: "dsg-check" },
                h("input", { type: "checkbox", checked: filters.onlyOpen, onChange: (event) => setFilter({ onlyOpen: event.currentTarget.checked }) }),
                "Solo abiertas"))),
          h("div", { className: "dsj-scroll" },
            notice ? h("p", { className: "dsj-status", role: "status", style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 } },
              h("span", null, notice),
              h("button", { type: "button", className: "dsj-btn", "aria-label": "Cerrar aviso", onClick: () => setNotice("") }, "×")) : null,
            state.status === "error" && totals ? h("p", { className: "dsj-error", role: "alert" }, state.error) : null,
            manual ? h("pre", { className: "dsg-report", tabIndex: 0, "aria-label": "Informe para copiar" }, manual) : null,
            content));
      };
    }

    function GapsTitle() {
      return h("span", null, GAPS_TITLE);
    }

    const inject = ["slots", "sidebarRightTabs"];

    function apply(ctx) {
      const getService = (name) => {
        try { return typeof ctx.get === "function" ? ctx.get(name) : ctx[name]; } catch { return undefined; }
      };
      const getRpc = () => {
        try {
          const connection = getService("connection");
          const rpc = connection && connection.rpc;
          if (!rpc || typeof rpc.call !== "function") return undefined;
          return (endpoint, payload, signal) => rpc.call("/api", ROUTE_PREFIX + endpoint, payload === undefined ? {} : payload, signal);
        } catch { return undefined; }
      };
      const getGapsRpc = () => {
        try {
          const connection = getService("connection");
          const rpc = connection && connection.rpc;
          if (!rpc || typeof rpc.call !== "function") return undefined;
          return (endpoint, payload, signal) => rpc.call("/api", GAPS_ROUTE_PREFIX + endpoint, payload === undefined ? {} : payload, signal);
        } catch { return undefined; }
      };
      ctx.effect(injectStyle, PKG + ": styles");
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: TAB_ID,
        kind: KIND,
        priority: "extension",
        title: () => "Shells y trabajos",
        guide: [{
          id: "jobs",
          order: 42,
          title: () => "Shells y trabajos",
          description: () => "Las shells del agente y sus trabajos en segundo plano: estado, salida y detener.",
          icon: TerminalIcon
        }]
      }), PKG + ": tab type");
      const Body = makeBody(getRpc);
      ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({ name: "sidebar.right.pane.tab", key: TAB_ID }, Body)), PKG + ": tab body");
      ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab.title", () => ctx.slots.register({ name: "sidebar.right.pane.tab.title", key: TAB_ID }, Title)), PKG + ": tab title");
      ctx.effect(() => ctx.sidebarRightTabs.register({
        id: GAPS_TAB_ID,
        kind: GAPS_KIND,
        priority: "extension",
        title: () => GAPS_TITLE,
        guide: [{
          id: "gaps",
          order: 44,
          title: () => GAPS_TITLE,
          description: () => "Lo que los agentes registraron: herramientas que fallaron, denegaron o faltaron, con informe para pedir mejoras.",
          icon: GapIcon
        }]
      }), PKG + ": gaps tab type");
      const GapsBody = makeGapsBody(getGapsRpc);
      ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab", () => ctx.slots.register({ name: "sidebar.right.pane.tab", key: GAPS_TAB_ID }, GapsBody)), PKG + ": gaps tab body");
      ctx.effect(() => ctx.slots.inject("sidebar.right.pane.tab.title", () => ctx.slots.register({ name: "sidebar.right.pane.tab.title", key: GAPS_TAB_ID }, GapsTitle)), PKG + ": gaps tab title");
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.__test = { startJobsPolling, startGapsPolling, ansiSegments, overviewSignature, hasLive, followsEnd, outputItemMark, outputReloadPlan, formatAge, formatBytes, spillNames, OutputView, ItemRow, StopButton, shellState, jobDetail, jobTiming, tone, countLabel, errorMessage, makeBody, CSS, constants: { PKG, KIND, TAB_ID, ROUTE_PREFIX, POLL_MS }, GapRow, makeGapsBody, GapsTitle, GapIcon, matchesGapFilters, groupGaps, gapMarkdown, gapTotalsLine, gapSeverityLine, gapKindLabel, gapAge, gapWhen, gapsViewKey, copyText, constantsGaps: { GAPS_KIND, GAPS_TAB_ID, GAPS_ROUTE_PREFIX, GAPS_POLL_MS, GAPS_GROUP_AFTER } };
    return module.exports;
  }
});
