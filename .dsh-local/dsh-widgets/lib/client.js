window.__ModuleLoader__.load({
  id: "dsh-widgets",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const h = React.createElement;

    // Visualizaciones en el chat: el SVG o HTML se dibuja en un iframe con sandbox sin mismo origen y CSP propia (sin red, scripts solo en tres CDN).
    // El alto sigue al contenido por postMessage; `sendPrompt()` solo escribe en el composer.

    const TOOL = "show_widget";
    const SCRIPT_HOSTS = ["https://cdnjs.cloudflare.com", "https://cdn.jsdelivr.net", "https://unpkg.com"];
    const MIN_HEIGHT = 24;
    const MAX_HEIGHT = 4000;
    const PLACEHOLDER_HEIGHT = 160;
    const HEIGHT_CACHE_LIMIT = 64;
    const PROMPT_CHARS = 4000;
    const CONTEXT_CHARS = 8000;
    const CONTEXT_METHOD = "dsh-widgets/context";
    const CONTEXT_DELAY_MS = 300;
    const MAX_TITLE_CHARS = 120;
    // Capacidades que un widget no necesita: se niegan aunque el sandbox ya lo deje sin mismo origen.
    const FRAME_ALLOW = "accelerometer 'none'; camera 'none'; display-capture 'none'; encrypted-media 'none'; fullscreen 'none'; geolocation 'none'; gyroscope 'none'; hid 'none'; idle-detection 'none'; local-fonts 'none'; magnetometer 'none'; microphone 'none'; midi 'none'; payment 'none'; picture-in-picture 'none'; screen-wake-lock 'none'; serial 'none'; usb 'none'";

    /** Último resultado por clave: el chat vuelve a dibujar cada llamada en cada render y no hace falta reprocesarla. */
    function memoByKey(limit) {
      const cache = new Map();
      return (key, compute) => {
        if (cache.has(key)) {
          const value = cache.get(key);
          cache.delete(key);
          cache.set(key, value);
          return value;
        }
        const value = compute();
        cache.set(key, value);
        if (cache.size > limit) cache.delete(cache.keys().next().value);
        return value;
      };
    }

    const parseArgsMemo = memoByKey(8);

    /** Argumentos (completos o a medio llegar) → { title, code, layout }; code null mientras no está entero. */
    function parseArgs(raw) {
      const key = typeof raw === "string" ? raw : "";
      return parseArgsMemo(key, () => readArgs(key));
    }

    function readArgs(raw) {
      if (raw === "") return { title: "", code: null, layout: "single" };
      try {
        const args = JSON.parse(raw);
        return {
          title: typeof args.title === "string" ? args.title.trim() : "",
          code: typeof args.widget_code === "string" ? args.widget_code : null,
          layout: args.layout === "2up" ? "2up" : "single",
        };
      } catch (_) {
        const title = /"title"\s*:\s*"((?:[^"\\]|\\.)*)"/u.exec(raw);
        let parsed = "";
        try { parsed = title ? JSON.parse('"' + title[1] + '"') : ""; } catch (_) { parsed = ""; }
        return { title: parsed, code: null, layout: /"layout"\s*:\s*"2up"/u.test(raw) ? "2up" : "single" };
      }
    }

    /** Bloque de la llamada → qué dibujar. */
    function widgetModel(block) {
      const settled = Boolean(block) && "kind" in block;
      const raw = (settled ? block.call && block.call.argsRaw : block && block.argsRaw) || "";
      const args = parseArgs(raw);
      const title = args.title || "Visualización";
      if (!settled) return { state: "running", title, code: null, layout: args.layout, error: "" };
      if (block.isError) {
        const content = Array.isArray(block.content) ? block.content : [];
        const text = content.find((item) => item && item.type === "text");
        return { state: "error", title, code: args.code, layout: args.layout, error: text && typeof text.text === "string" ? text.text : "No se pudo mostrar la visualización." };
      }
      return { state: "ok", title, code: args.code, layout: args.layout, error: "" };
    }

    /** Valores por defecto del tema claro (los mismos tokens de dsh-cldesh-ui). */
    const THEME_FALLBACK = Object.freeze({
      fg: "#171716", muted: "#565652", border: "rgba(24,24,22,.15)", surface: "#ffffff", accent: "#2F8A57",
      font: "ui-sans-serif, system-ui, sans-serif", dark: false,
      subtle: "#EFEFEC", hover: "rgba(24,24,22,.05)", danger: "#bf4d43", link: "#1F6B42",
      mono: "ui-monospace, Consolas, monospace", onAccent: "#ffffff",
    });

    // Un solo MutationObserver sobre `body` para todos los widgets. Se avisa solo si cambia la firma de colores:
    // recargar el iframe le haría perder su estado.
    const themeListeners = new Set();
    let themeObserver = null;
    let themeSignature = "";
    function subscribeTheme(listener) {
      if (typeof MutationObserver !== "function" || typeof document === "undefined" || !document.body) return () => {};
      themeListeners.add(listener);
      if (!themeObserver) {
        themeSignature = JSON.stringify(themeVars(document));
        let themeTimer = null;
        const flushTheme = () => {
          themeTimer = null;
          const next = JSON.stringify(themeVars(document));
          if (next === themeSignature) return;
          themeSignature = next;
          for (const fn of [...themeListeners]) { try { fn(); } catch (_) { /* un widget roto no frena a los demás */ } }
        };
        themeObserver = new MutationObserver(() => {
          if (themeTimer !== null) return;
          if (typeof requestAnimationFrame === "function") themeTimer = requestAnimationFrame(flushTheme);
          else themeTimer = setTimeout(flushTheme, 0);
        });
        themeObserver.observe(document.body, { attributes: true, attributeFilter: ["data-ds-dark-theme", "class", "style"] });
      }
      return () => {
        themeListeners.delete(listener);
        if (themeListeners.size === 0 && themeObserver) {
          themeObserver.disconnect();
          themeObserver = null;
        }
      };
    }

    /** Colores y letra del tema actual, para que el widget combine en claro y en oscuro. */
    function themeVars(doc) {
      const fallback = THEME_FALLBACK;
      try {
        const body = doc && doc.body;
        if (!body || typeof getComputedStyle !== "function") return { ...fallback };
        const style = getComputedStyle(body);
        const read = (name, value) => (style.getPropertyValue(name) || "").trim() || value;
        return {
          fg: read("--dsw-alias-label-primary", fallback.fg),
          muted: read("--dsw-alias-label-secondary", fallback.muted),
          border: read("--dsw-alias-border-l3", fallback.border),
          surface: read("--dsw-specific-menu", read("--dsw-alias-bg-layer-1", fallback.surface)),
          accent: read("--cldesh-accent", fallback.accent),
          font: (style.fontFamily || "").trim() || fallback.font,
          dark: body.hasAttribute("data-ds-dark-theme"),
          subtle: read("--dsw-alias-bg-layer-2", fallback.subtle),
          hover: read("--dsw-alias-interactive-bg-hover", fallback.hover),
          danger: read("--cldesh-error", fallback.danger),
          link: read("--cldesh-accent-solid", fallback.link),
          mono: read("--cldesh-mono", fallback.mono),
          onAccent: read("--dsw-alias-label-primary-foreground", fallback.onAccent),
        };
      } catch (_) {
        return { ...fallback };
      }
    }

    // Estilos de base del iframe para los controles del widget (sliders, botones, selects, campos, tablas), dentro de `:where()` (especificidad cero).
    // En pantallas táctiles los controles llegan a 44 px de alto.
    const FRAME_BASE_CSS = [
      ":where(button,select,input,textarea){font:inherit;color:inherit}",
      ":where(button){min-height:32px;padding:5px 12px;border-radius:8px;border:1px solid var(--w-border);background:var(--w-surface);color:var(--w-fg);cursor:pointer;transition:background .12s,transform 100ms cubic-bezier(0.2, 0, 0, 1)}",
      ":where(button:hover:not(:disabled)){background:var(--w-hover)}",
      ":where(button:active:not(:disabled)){transform:scale(.97)}",
      "@media (prefers-reduced-motion:reduce){:where(button){transition:none;transform:none}}",
      ":where(button:disabled){opacity:.55;cursor:default}",
      ":where(select,textarea,input:not([type]),input[type=text],input[type=number],input[type=search],input[type=email],input[type=url],input[type=date],input[type=time]){min-height:32px;padding:4px 8px;border-radius:8px;border:1px solid var(--w-border);background:var(--w-surface);color:var(--w-fg);box-sizing:border-box;max-width:100%}",
      ":where(input[type=checkbox],input[type=radio],progress,meter){accent-color:var(--w-accent)}",
      ":where(input[type=checkbox],input[type=radio]){width:16px;height:16px}",
      ":where(label){cursor:pointer}",
      ":where(input[type=range]){-webkit-appearance:none;appearance:none;width:100%;min-width:80px;height:28px;margin:0;background:transparent;cursor:pointer}",
      ":where(input[type=range])::-webkit-slider-runnable-track{height:4px;border-radius:2px;background:color-mix(in srgb,var(--w-muted) 55%,transparent)}",
      ":where(input[type=range])::-moz-range-track{height:4px;border-radius:2px;background:color-mix(in srgb,var(--w-muted) 55%,transparent)}",
      ":where(input[type=range])::-moz-range-progress{height:4px;border-radius:2px;background:var(--w-accent)}",
      ":where(input[type=range])::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:18px;height:18px;margin-top:-7px;border-radius:50%;corner-shape:round;border:2px solid var(--w-surface);background:var(--w-accent);box-shadow:0 0 0 1px var(--w-accent)}",
      ":where(input[type=range])::-moz-range-thumb{width:14px;height:14px;border-radius:50%;corner-shape:round;border:2px solid var(--w-surface);background:var(--w-accent);box-shadow:0 0 0 1px var(--w-accent)}",
      ":where(input[type=range]:disabled){opacity:.55;cursor:default}",
      ":where(:focus-visible){outline:2px solid var(--w-accent);outline-offset:2px}",
      ":where(a){color:var(--w-link)}",
      ":where(table){border-collapse:collapse;font-variant-numeric:tabular-nums}",
      ":where(th,td){padding:4px 8px;border-bottom:1px solid var(--w-border);text-align:left}",
      ":where(th){font-weight:600}",
      ":where(code,pre,kbd){font-family:var(--w-mono);font-size:.92em}",
      ".w-grid-2{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-items:stretch}",
      ".w-grid-3{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;align-items:stretch}",
      ".w-card{display:flex;flex-direction:column;gap:6px;border:1px solid var(--w-border);border-radius:10px;background:var(--w-surface);padding:14px 16px;min-width:0;box-sizing:border-box}",
      ".w-kpi{border:1px solid var(--w-border);border-radius:10px;background:var(--w-surface);padding:12px;min-width:0}",
      ".w-eyebrow{font-size:11.5px;font-weight:600;color:var(--w-muted);margin:0}",
      ".w-title{font-size:14.5px;font-weight:600;line-height:1.35;color:var(--w-fg);margin:0}",
      // El botón principal sigue al tema como el resto del iframe: `--w-link` ya vale el acento sólido.
      ".w-btn-primary{background:var(--w-link);border-color:var(--w-link);color:#FFFFFF;font-weight:600}",
      ".w-actions{margin-top:auto;padding-top:8px;display:flex;flex-wrap:wrap;gap:8px}",
      ".w-kpi-value{font-size:24px;line-height:1.2;font-weight:600;color:var(--w-fg);font-variant-numeric:tabular-nums}",
      ".w-kpi-label{font-size:12px;color:var(--w-muted);margin-top:2px}",
      ".w-caption{font-size:12px;color:var(--w-muted);margin-top:8px}",
      "@media (max-width:560px){.w-grid-2,.w-grid-3{grid-template-columns:1fr}}",
      "@media (pointer:coarse){:where(button,select,input:not([type=range]):not([type=checkbox]):not([type=radio])){min-height:44px}:where(input[type=range]){height:44px}}",
    ].join("");

    /** Escapa para meter un texto dentro de un atributo o de un <script> en el documento del iframe. */
    const cssValue = (value) => String(value).replace(/[<>{};]/gu, "");

    // Documento del iframe: CSP propia, variables del tema, el puente (alto y sendPrompt) y el código.
    // `id` distingue los mensajes de este widget de los de otro y `targetOrigin` limita quién puede recibirlos.
    function buildSrcdoc(code, vars, id, layout, modal, targetOrigin) {
      const hosts = SCRIPT_HOSTS.join(" ");
      const csp = [
        "default-src 'none'",
        `script-src 'unsafe-inline' ${hosts}`,
        `style-src 'unsafe-inline' ${hosts} https://fonts.googleapis.com`,
        "font-src data: https://fonts.gstatic.com",
        "img-src data: blob:",
        "media-src data: blob:",
        "connect-src 'none'",
        "object-src 'none'",
        "frame-src 'none'",
        "worker-src 'none'",
        "manifest-src 'none'",
        "form-action 'none'",
        "base-uri 'none'",
        // Además del `sandbox` del iframe: si alguien agregara `allow-same-origin`, el origen sigue siendo opaco.
        "sandbox allow-scripts",
      ].join("; ");
      // layout "2up": dos tarjetas/gráficos lado a lado si el fragmento no trae ya .w-grid-2.
      const body = layout === "2up" && !/w-grid-2/u.test(String(code ?? "")) ? `<div class="w-grid-2">${String(code)}</div>` : String(code);
      const tag = JSON.stringify(String(id));
      // El destino del puente es el origen de la app; "*" queda solo si el padre no tiene un origen http(s) utilizable.
      const target = JSON.stringify(String(targetOrigin || "*"));
      const v = { ...THEME_FALLBACK, ...vars };
      const extra = `--w-subtle:${cssValue(v.subtle)};--w-hover:${cssValue(v.hover)};--w-danger:${cssValue(v.danger)};--w-link:${cssValue(v.link)};--w-mono:${cssValue(v.mono)};--w-on-accent:${cssValue(v.onAccent)}`;
      const head = [
        "<!doctype html><html><head><meta charset=\"utf-8\">",
        `<meta http-equiv="Content-Security-Policy" content="${csp}">`,
        "<style>",
        `:root{color-scheme:${v.dark ? "dark" : "light"};--w-fg:${cssValue(v.fg)};--w-muted:${cssValue(v.muted)};--w-border:${cssValue(v.border)};--w-surface:${cssValue(v.surface)};--w-accent:${cssValue(v.accent)};--w-font:${cssValue(v.font)};${extra}}`,
        "html,body{margin:0;padding:0;background:transparent}",
        `body{color:var(--w-fg);font:14px/1.5 var(--w-font);overflow-x:auto;overflow-y:${modal ? "auto" : "hidden"}}`,
        "svg{max-width:100%;height:auto}",
        FRAME_BASE_CSS,
        "</style>",
        `<script>(()=>{const id=${tag};const target=${target};const post=(m)=>{try{parent.postMessage(Object.assign({dshWidget:id},m),target)}catch(_){}};`,
        `window.sendPrompt=(text)=>post({type:"prompt",text:String(text==null?"":text).slice(0,${PROMPT_CHARS})});`,
        `window.setWidgetContext=(value)=>{let s;try{s=JSON.stringify(value===undefined?null:value)}catch(_){return false}if(typeof s!=="string"||s.length>${CONTEXT_CHARS})return false;post({type:"context",value:s});return true};`,
        "window.__dshWidgetSize=()=>{const r=document.getElementById(\"__dsh_w_root\");const h=r?Math.ceil(r.getBoundingClientRect().height):Math.ceil(Math.max(document.documentElement.scrollHeight,document.body?document.body.scrollHeight:0));post({type:\"size\",height:h})};",
        "addEventListener(\"error\",(e)=>post({type:\"error\",message:String(e.message||\"error\").slice(0,300),line:Math.max(0,(e.lineno||0)-__DSH_W_CODE_LINE__)}));",
        "addEventListener(\"unhandledrejection\",(e)=>{const r=e.reason;post({type:\"error\",message:String(r&&r.message?r.message:r).slice(0,300),line:0})});",
        "addEventListener(\"securitypolicyviolation\",(e)=>post({type:\"blocked\",uri:String(e.blockedURI||\"\").slice(0,200),directive:String(e.effectiveDirective||e.violatedDirective||\"\").slice(0,40)}));",
        modal ? "addEventListener(\"keydown\",(e)=>{if(e.key===\"Escape\"){e.preventDefault();post({type:\"close\"})}});" : "",
        "})()</script>",
        "</head><body>",
      ];
      // El contenido empieza en la línea en la que termina la cabecera: un error del iframe se informa con la
      // línea del fragmento, no con la del documento generado.
      const codeLine = head.join("").split("\n").length - 1;
      return head.map((part) => part.replace(/__DSH_W_CODE_LINE__/gu, String(codeLine))).join("")
        + `<div id="__dsh_w_root" style="display:flow-root">${body}</div>`
        + "<script>(()=>{const s=window.__dshWidgetSize;s();addEventListener(\"load\",s);if(typeof requestAnimationFrame===\"function\")requestAnimationFrame(s);if(document.fonts&&document.fonts.ready&&typeof document.fonts.ready.then===\"function\")document.fonts.ready.then(()=>{if(typeof requestAnimationFrame===\"function\")requestAnimationFrame(s);else s()});try{const ro=new ResizeObserver(s);ro.observe(document.body);const r=document.getElementById(\"__dsh_w_root\");if(r)ro.observe(r)}catch(_){setInterval(s,500)}})()</script>"
        + "</body></html>";
    }

    /** Origen al que el iframe manda sus avisos: el de la app, o "*" si no hay uno http(s) (por ejemplo, una página file:). */
    function frameTargetOrigin() {
      try {
        const origin = typeof location === "undefined" ? "" : String(location.origin || "");
        return /^https?:\/\//u.test(origin) ? origin : "*";
      } catch (_) {
        return "*";
      }
    }

    /** Título accesible del iframe: nunca vacío, acotado, y distinto en la vista ampliada para no repetir el nombre. */
    function frameTitle(title, suffix) {
      const text = String(title ?? "").trim().slice(0, MAX_TITLE_CHARS) || "Visualización";
      return suffix ? text + " (" + suffix + ")" : text;
    }

    /** ¿El aviso viene del contexto opaco del `srcdoc`? Con la Origin API se compara el objeto real; sin ella
     * (Firefox y el Chromium probado acá), el literal "null" que serializa un iframe sin mismo origen. */
    function fromOpaqueContext(event) {
      try {
        if (typeof Origin === "function" && typeof Origin.from === "function") {
          const origin = Origin.from(event);
          return Boolean(origin && origin.opaque === true);
        }
      } catch (_) { /* evento sintético o navegador sin la API */ }
      return typeof (event && event.origin) === "string" ? event.origin === "null" : false;
    }

    /** Texto del widget en el composer, sin enviarlo y sin pisar un borrador. */
    function fillComposer(doc, text) {
      const clean = String(text || "").trim();
      const el = doc && typeof doc.querySelector === "function" ? doc.querySelector("[data-composer-input]") : null;
      if (!clean || !el) return "missing";
      const draft = typeof el.textContent === "string" ? el.textContent.replace(/​/gu, "").trim() : "";
      if (draft) return "busy";
      try {
        el.focus();
        const selection = doc.getSelection && doc.getSelection();
        if (selection && typeof doc.createRange === "function") {
          const range = doc.createRange();
          range.selectNodeContents(el);
          selection.removeAllRanges();
          selection.addRange(range);
        }
        if (typeof doc.execCommand === "function" && doc.execCommand("insertText", false, clean)) return "ok";
      } catch (_) { /* sigue abajo */ }
      return "missing";
    }

    // show_pane: abrir un panel del costado para la persona.

    const PANE_TOOL = "show_pane";
    const FILE_PREFIX = "dsh-resource://file/";
    const PANE_TABS = { changes: "diff-review", worktree: "git-worktree", jobs: "cldesh-jobs" };

    /** Igual que fileAddressFor del host (dsh-util-workspace-path) para una ruta relativa al chat. */
    function fileAddress(sessionId, relative) {
      const segment = (value) => encodeURIComponent(value).replace(/%3A/giu, ":");
      const clean = String(relative || "").replace(/\\/gu, "/").replace(/^(?:\.\/)+/u, "");
      return FILE_PREFIX + "session/" + segment(sessionId) + "/" + clean.split("/").map(segment).join("/");
    }

    const paneModelMemo = memoByKey(24);

    /** Resultado de la llamada (lo validó el servidor) → qué abrir. Repetir el render no vuelve a parsear los argumentos. */
    function paneModel(block) {
      const settled = Boolean(block) && "kind" in block;
      if (!settled) return { state: "running", value: null };
      const raw = (block.call && block.call.argsRaw) || "{}";
      // El error lleva el texto de esa llamada: memorizarlo por los argumentos mostraría el de otra.
      if (block.isError) return readPaneModel(block, raw);
      const fileResult = block.content?.find?.((item) => item?.type === "text" && item.text?.startsWith("show_pane:file "))?.text;
      const key = fileResult ? `${raw.length}:${raw}${fileResult}` : raw;
      return paneModelMemo(key, () => readPaneModel(block, raw, fileResult));
    }

    function readPaneModel(block, raw, fileResult) {
      if (block.isError) {
        const content = Array.isArray(block.content) ? block.content : [];
        const text = content.find((item) => item && item.type === "text");
        return { state: "error", value: null, error: text && typeof text.text === "string" ? text.text : "No se pudo mostrar el panel." };
      }
      let value = null;
      try {
        const args = JSON.parse(raw);
        if (args.pane === "file") {
          const file = JSON.parse(fileResult.slice("show_pane:file ".length));
          if (typeof file.path === "string" && file.path) value = { pane: "file", path: file.path, line: file.line };
        } else {
          value = { pane: args.pane, ...(typeof args.url === "string" ? { url: args.url } : {}) };
        }
      } catch (_) { value = null; }
      return { state: value ? "ok" : "error", value, error: value ? "" : "La llamada no trajo qué panel abrir." };
    }

    function paneLabel(value) {
      if (!value) return "Panel";
      if (value.pane === "file") return (value.path || "archivo") + (value.line ? ":" + value.line : "");
      if (value.pane === "changes") return "Ediciones del agente";
      if (value.pane === "worktree") return "Árbol de trabajo";
      if (value.pane === "jobs") return "Shells y trabajos";
      return "Navegador" + (value.url ? " · " + value.url : "");
    }

    /** Abre el panel en la conversación `sessionId`; devuelve si pudo. */
    function openPane(services, sessionId, value) {
      if (!value || !sessionId) return false;
      try {
        if (value.pane === "browser") {
          if (typeof window === "undefined" || typeof CustomEvent !== "function") return false;
          const detail = { sessionId, presentation: "float", ...(value.url ? { url: value.url, newTab: true } : {}) };
          window.dispatchEvent(new CustomEvent("dsh:open-browser", { detail }));
          return detail.handled === true;
        }
        const sidebar = services.sidebar;
        if (!sidebar) return false;
        if (value.pane === "file") {
          const address = fileAddress(sessionId, value.path);
          const options = value.line ? { params: { line: value.line } } : {};
          if (typeof sidebar.openResourceIn === "function") sidebar.openResourceIn(sessionId, address, options);
          else sidebar.openResource(address, options);
          return true;
        }
        const kind = PANE_TABS[value.pane];
        if (!kind) return false;
        if (typeof sidebar.openTabIn === "function") sidebar.openTabIn(sessionId, kind);
        else sidebar.openTab(kind);
        return true;
      } catch (_) {
        return false;
      }
    }

    function makePaneView(services) {
      return function PaneView(props) {
        const model = paneModel(props.block);
        // Solo se abre solo si la llamada terminó con el chat a la vista: al recargar la historia, no.
        const startedRunning = React.useRef(model.state === "running");
        const opened = React.useRef(false);
        const [failed, setFailed] = React.useState(false);
        React.useEffect(() => {
          if (model.state !== "ok" || !startedRunning.current || opened.current) return;
          opened.current = true;
          if (!openPane(services, props.sessionId, model.value)) setFailed(true);
        }, [model.state]);
        return h("div", { "data-dsh-showpane": model.state, role: model.state === "error" ? "alert" : undefined },
          model.state === "running"
            ? h("span", { className: "cldesh-ui-spinner", "data-dsh-spinner": "", "aria-hidden": "true" })
            : h("span", { "data-dsh-widget-dot": model.state === "ok" ? "ok" : model.state, "aria-hidden": "true" }),
          h("span", { "data-dsh-showpane-text": "" },
            model.state === "running" ? "Abriendo un panel…" : model.state === "error" ? model.error : "Panel: " + paneLabel(model.value)),
          model.state === "ok"
            ? h("button", { type: "button", "data-dsh-showpane-open": "", onClick: () => setFailed(!openPane(services, props.sessionId, model.value)) }, "Abrir")
            : null,
          failed ? h("span", { "data-dsh-showpane-note": "", role: "status" }, "No se pudo abrir el panel aquí: prueba con «Abrir» o desde la barra derecha.") : null);
      };
    }

    let nextId = 0;
    /** Sin ningún aviso del iframe en este tiempo, el widget probablemente se rompió antes de dibujar. */
    const SILENT_MS = 8000;
    const MAX_ERRORS = 3;

    /** Base de nombre a partir del título: «Ventas por mes» → «ventas-por-mes». */
    function widgetBaseName(title) {
      return String(title || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "")
        .replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 60) || "visualizacion";
    }

    // Alto ya medido por contenido: al volver a montar el mismo widget (recarga de la página, cambio de tema,
    // «Ampliar») se reserva ese alto en vez de partir del provisorio y empujar lo que viene abajo.
    const measuredHeights = new Map();

    function frameKey(title, code) {
      const text = String(code ?? "");
      return widgetBaseName(title) + "|" + text.length + "|" + text.slice(0, 96) + "\u0000" + text.slice(-96);
    }

    /** Alto reservado para una firma de contenido, acotado a lo que acepta el iframe. */
    function reservedHeight(key) {
      const value = key ? measuredHeights.get(key) : undefined;
      if (!Number.isFinite(value)) return null;
      return Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.ceil(value)));
    }

    function rememberHeight(key, height) {
      if (!key || !Number.isFinite(height)) return;
      measuredHeights.delete(key);
      measuredHeights.set(key, height);
      while (measuredHeights.size > HEIGHT_CACHE_LIMIT) measuredHeights.delete(measuredHeights.keys().next().value);
    }

    // <script>, <style> y la familia de texto crudo (textarea, xmp, iframe...) se comen todo lo que sigue
    // mientras no cierren, y el analizador hace lo mismo: así el puente de altura nunca corre.
    const SWALLOW_TAGS = ["script", "style", "textarea", "xmp", "iframe", "noembed", "noframes"];

    /** Causa probable de un fragmento que no llegó a dibujarse, para no responder «revisá el código». */
    function diagnoseMarkup(code, kind) {
      const text = String(code ?? "");
      // En SVG solo <script> y <style> son texto crudo; el resto de la familia cierra donde dice el texto.
      for (const tag of kind === "svg" ? ["script", "style"] : SWALLOW_TAGS) {
        const opens = text.match(new RegExp("<" + tag + "\\b", "giu")) || [];
        const closes = text.match(new RegExp("</" + tag + "\\s*>", "giu")) || [];
        if (opens.length > closes.length) return "Parece que hay " + (opens.length - closes.length === 1 ? "un <" + tag + "> sin cerrar" : opens.length - closes.length + " <" + tag + "> sin cerrar") + ": lo que sigue no se dibuja.";
      }
      return "";
    }

    /** Nombre de archivo a partir del título: «Ventas por mes» → «ventas-por-mes.svg». */
    function widgetFileName(title, kind) {
      return widgetBaseName(title) + (kind === "svg" ? ".svg" : ".html");
    }

    // Lo que se descarga: el SVG tal cual (con xmlns si faltaba) o el HTML como página completa
    // con el mismo aislamiento, tema y puente que tiene en el chat.
    function widgetDownload(code, kind, vars) {
      if (kind === "svg") {
        const svg = /<svg\b[^>]*\bxmlns\s*=/iu.test(code) ? code : String(code).replace(/<svg\b/iu, "<svg xmlns=\"http://www.w3.org/2000/svg\"");
        return { type: "image/svg+xml", text: svg };
      }
      return { type: "text/html", text: buildSrcdoc(code, vars, "descarga") };
    }

    /** Descarga un Blob como archivo con un enlace temporal. Devuelve si pudo. */
    function saveDownload(doc, name, blob) {
      try {
        if (!doc || typeof Blob !== "function" || typeof URL === "undefined" || typeof URL.createObjectURL !== "function") return false;
        const url = URL.createObjectURL(blob);
        const link = doc.createElement("a");
        link.href = url;
        link.download = name;
        link.rel = "noopener";
        link.style.display = "none";
        doc.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 30000);
        return true;
      } catch (_) {
        return false;
      }
    }

    /** Descarga un texto como archivo con un enlace temporal. Devuelve si pudo. */
    function saveText(doc, name, type, text) {
      try {
        return saveDownload(doc, name, new Blob([text], { type: type + ";charset=utf-8" }));
      } catch (_) {
        return false;
      }
    }

    /** Nombre de archivo PNG a partir del título: «Ventas por mes» → «ventas-por-mes.png». */
    function widgetPngName(title) {
      return widgetBaseName(title) + ".png";
    }

    /** Descarga un Blob como archivo con un enlace temporal. Devuelve si pudo. */
    function saveBlob(doc, name, blob) {
      return saveDownload(doc, name, blob);
    }

    // Rasteriza un SVG en PNG a 2x del tamaño de vista (DPR), con el fondo del tema.
    // `deps` permite probarlo sin navegador; resuelve el Blob PNG o null si no se pudo rasterizar.
    function svgToPng(code, vars, deps = {}) {
      const Doc = typeof document === "undefined" ? null : document;
      const ImageCtor = deps.Image || (typeof Image === "function" ? Image : null);
      const createUrl = deps.createObjectURL || (typeof URL !== "undefined" && URL.createObjectURL ? (blob) => URL.createObjectURL(blob) : null);
      const revokeUrl = deps.revokeObjectURL || (typeof URL !== "undefined" && URL.revokeObjectURL ? (url) => { try { URL.revokeObjectURL(url); } catch (_) { /* nada */ } } : () => {});
      const createCanvas = deps.createCanvas || (Doc && typeof Doc.createElement === "function" ? () => Doc.createElement("canvas") : null);
      const BlobCtor = deps.Blob || (typeof Blob === "function" ? Blob : null);
      if (!ImageCtor || !createUrl || !createCanvas || !BlobCtor) return Promise.resolve(null);
      const v = { ...THEME_FALLBACK, ...vars };
      const svg = /<svg\b[^>]*\bxmlns\s*=/iu.test(code) ? String(code) : String(code).replace(/<svg\b/iu, "<svg xmlns=\"http://www.w3.org/2000/svg\"");
      const blob = new BlobCtor([svg], { type: "image/svg+xml;charset=utf-8" });
      const url = createUrl(blob);
      return new Promise((resolve) => {
        const finish = (value) => { try { revokeUrl(url); } catch (_) { /* nada */ } resolve(value); };
        try {
          const img = new ImageCtor();
          img.onload = () => {
            try {
              const width = Math.max(1, Math.round(img.naturalWidth || img.width || 300));
              const height = Math.max(1, Math.round(img.naturalHeight || img.height || 150));
              const canvas = createCanvas();
              canvas.width = width * 2;
              canvas.height = height * 2;
              const ctx = canvas.getContext("2d");
              if (!ctx) return finish(null);
              ctx.fillStyle = cssValue(v.surface) || "#ffffff";
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.scale(2, 2);
              ctx.drawImage(img, 0, 0, width, height);
              if (typeof canvas.toBlob === "function") canvas.toBlob((png) => finish(png || null), "image/png");
              else if (typeof canvas.toDataURL === "function") {
                const data = String(canvas.toDataURL("image/png")).split(",", 2)[1] || "";
                finish(new BlobCtor([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/png" }));
              } else finish(null);
            } catch (_) { finish(null); }
          };
          img.onerror = () => finish(null);
          img.src = url;
        } catch (_) { finish(null); }
      });
    }

    /** Copia al portapapeles; resuelve true/false. */
    function copyText(text) {
      try {
        const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : null;
        if (!clipboard || typeof clipboard.writeText !== "function") return Promise.resolve(false);
        return clipboard.writeText(String(text)).then(() => true, () => false);
      } catch (_) {
        return Promise.resolve(false);
      }
    }

    /** Texto legible de un recurso bloqueado por la CSP del iframe. */
    function blockedNote(data) {
      const uri = typeof data.uri === "string" && data.uri ? data.uri : "un recurso";
      const what = /^connect/u.test(data.directive || "") ? "una conexión a" : /^img/u.test(data.directive || "") ? "una imagen de" : /^script/u.test(data.directive || "") ? "un script de" : "";
      return "Se bloqueó " + (what ? what + " " : "") + uri + ": las visualizaciones no tienen red (solo scripts de cdnjs, jsDelivr y unpkg).";
    }

    /** Manda el estado del widget al servidor (lo lee read_widget_context). Devuelve si pudo intentarlo. */
    function sendContext(services, sessionId, title, value) {
      const connection = services && typeof services.connection === "function" ? services.connection() : null;
      const rpc = connection && connection.rpc;
      if (!rpc || typeof rpc.call !== "function" || !sessionId || !title) return false;
      try {
        Promise.resolve(rpc.call("/api", CONTEXT_METHOD, { sessionId: String(sessionId), title: String(title), context: String(value).slice(0, CONTEXT_CHARS) })).catch(() => {});
      } catch (_) { return false; }
      return true;
    }

    function makeWidgetView(services) {
      return function WidgetView(props) {
        const model = widgetModel(props.block);
        const contextTimer = React.useRef(null);
        const latest = React.useRef({ sessionId: props.sessionId, title: model.title });
        latest.current = { sessionId: props.sessionId, title: model.title };
        React.useEffect(() => () => { if (contextTimer.current) clearTimeout(contextTimer.current); }, []);
        const idRef = React.useRef(null);
        if (idRef.current === null) idRef.current = "w" + (nextId += 1) + "-" + Math.random().toString(36).slice(2, 8);
        const frameRef = React.useRef(null);
        const modalFrameRef = React.useRef(null);
        // Firma del contenido y su alto ya medido: al reaparecer el mismo widget se reserva ese alto en vez
        // de arrancar en el provisorio y empujar hacia abajo lo que viene después.
        const cacheKey = React.useMemo(() => (model.code === null ? "" : frameKey(model.title, model.code)), [model.code, model.title]);
        const cacheKeyRef = React.useRef(cacheKey);
        cacheKeyRef.current = cacheKey;
        // Dibujo actual y dibujo cuya medición ya se aplicó: el primer alto de cada dibujo entra de una,
        // sin animar el salto desde el provisorio; los cambios posteriores sí animan.
        const drawSeq = React.useRef(0);
        const appliedDraw = React.useRef(-1);
        const skipHeightTransition = appliedDraw.current !== drawSeq.current;
        const [height, setHeight] = React.useState(() => reservedHeight(cacheKey) ?? PLACEHOLDER_HEIGHT);
        const [modalHeight, setModalHeight] = React.useState(() => reservedHeight(cacheKey) ?? PLACEHOLDER_HEIGHT);
        const [showCode, setShowCode] = React.useState(false);
        const [note, setNote] = React.useState("");
        // El fragmento midió 0: se avisa, y el aviso se va solo si después crece.
        const [emptyFragment, setEmptyFragment] = React.useState(false);
        const [themeKey, setThemeKey] = React.useState(0);
        // «drawing» hasta el primer aviso de alto; «silent» si el iframe no dijo nada en SILENT_MS.
        const [paint, setPaint] = React.useState("drawing");
        const [errors, setErrors] = React.useState([]);
        const [blocked, setBlocked] = React.useState("");
        const [expanded, setExpanded] = React.useState(false);
        const [pngBusy, setPngBusy] = React.useState(false);
        const rootRef = React.useRef(null);
        const expandRef = React.useRef(null);

        // Mientras el iframe no avisa su alto se muestra «Dibujando…»; si nunca avisa, se dice.
        React.useEffect(() => {
          if (model.state !== "ok" || model.code === null) return undefined;
          setPaint("drawing");
          // Un dibujo nuevo (código o tema) estrena su propia medición.
          drawSeq.current += 1;
          appliedDraw.current = -1;
          const timer = setTimeout(() => setPaint((value) => (value === "drawing" ? "silent" : value)), SILENT_MS);
          return () => clearTimeout(timer);
        }, [model.state, model.code, themeKey]);

        React.useEffect(() => { if (paint === "ready") appliedDraw.current = drawSeq.current; });

        // Cambio de tema claro/oscuro: se vuelve a armar con los colores nuevos (un observador para todos
        // los widgets, y solo si los colores cambiaron de verdad).
        React.useEffect(() => subscribeTheme(() => setThemeKey((n) => n + 1)), []);

        React.useEffect(() => {
          if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
          const onMessage = (event) => {
            const frame = frameRef.current;
            const modalFrame = modalFrameRef.current;
            const data = event && event.data;
            const fromInline = Boolean(frame && event && event.source === frame.contentWindow && data && data.dshWidget === idRef.current);
            const fromModal = Boolean(modalFrame && event && event.source === modalFrame.contentWindow && data && data.dshWidget === idRef.current + ":modal");
            // `event.source` sigue siendo la misma ventana aunque el iframe navegue a otro origen: el aviso
            // solo vale si el emisor es todavía el contexto opaco del `srcdoc` (sandbox sin mismo origen).
            if ((!fromInline && !fromModal) || !fromOpaqueContext(event)) return;
            if (data.type === "size" && Number.isFinite(data.height)) {
              const next = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Math.ceil(data.height)));
              if (fromModal) setModalHeight(next);
              else {
                setEmptyFragment(data.height < 1);
                rememberHeight(cacheKeyRef.current, next);
                setHeight(next);
                setPaint("ready");
              }
            } else if (data.type === "close" && fromModal) {
              closeExpanded();
            } else if (data.type === "blocked") {
              setBlocked(blockedNote(data));
            } else if (data.type === "prompt" && typeof data.text === "string") {
              const result = fillComposer(document, data.text.slice(0, PROMPT_CHARS));
              setNote(result === "ok" ? "Quedó escrito en tu mensaje: revísalo y envíalo." : result === "busy" ? "Tu mensaje tiene un borrador: no lo pisé." : "No encontré el cuadro de mensaje.");
              if (fromModal) { try { setExpanded(false); const button = expandRef.current; if (button && typeof button.focus === "function") button.focus(); } catch (_) { /* nada */ } }
            } else if (data.type === "context" && typeof data.value === "string" && data.value.length <= CONTEXT_CHARS) {
              // Un slider manda decenas de cambios por segundo: solo viaja el último de cada pausa.
              if (contextTimer.current) clearTimeout(contextTimer.current);
              const value = data.value;
              contextTimer.current = setTimeout(() => {
                contextTimer.current = null;
                sendContext(services, latest.current.sessionId, latest.current.title, value);
              }, CONTEXT_DELAY_MS);
            } else if (data.type === "error" && typeof data.message === "string") {
              const text = data.message.trim() || "error sin mensaje";
              const where = Number.isInteger(data.line) && data.line > 0 ? " (línea " + data.line + " del código)" : "";
              setErrors((list) => (list.length >= MAX_ERRORS || list.includes(text + where) ? list : [...list, text + where]));
            }
          };
          window.addEventListener("message", onMessage);
          return () => window.removeEventListener("message", onMessage);
        }, []);

        const themeNow = themeVars(typeof document === "undefined" ? null : document);
        const frameColorScheme = themeNow && themeNow.dark ? "dark" : "light";
        const srcDocVars = themeNow;
        const srcDoc = React.useMemo(
          () => (model.code !== null ? buildSrcdoc(model.code, srcDocVars, idRef.current, model.layout, false, frameTargetOrigin()) : ""),
          [model.code, themeKey, model.layout],
        );
        const modalSrcDoc = React.useMemo(
          () => (model.code !== null ? buildSrcdoc(model.code, srcDocVars, idRef.current + ":modal", model.layout, true, frameTargetOrigin()) : ""),
          [model.code, themeKey, model.layout],
        );

        const kind = model.code !== null && /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg[\s>]/iu.test(model.code) ? "svg" : "html";
        const fileName = widgetFileName(model.title, kind);
        const onCopy = () => {
          copyText(model.code).then((ok) => setNote(ok ? "Código copiado." : "No se pudo copiar: el navegador no dio permiso al portapapeles."));
        };
        const onDownload = () => {
          const file = widgetDownload(model.code, kind, themeVars(typeof document === "undefined" ? null : document));
          setNote(saveText(typeof document === "undefined" ? null : document, fileName, file.type, file.text) ? "Descargado como " + fileName + "." : "No se pudo descargar el archivo.");
        };
        const closeExpanded = () => {
          setExpanded(false);
          // Al cerrar, el foco vuelve al botón «Ampliar» que lo abrió.
          try { const button = expandRef.current; if (button && typeof button.focus === "function") button.focus(); } catch (_) { /* nada */ }
        };
        // El modal abre con el alto que el widget ya midió en el chat: sin salto al ampliar.
        const onExpand = () => { setModalHeight(Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, height))); setExpanded(true); };
        // El modal se anuncia `aria-modal` y tiene que comportarse como tal: al abrir, el foco entra al
        // botón «Cerrar» (si quedara en «Ampliar», detrás del velo, cada Tab recorrería el chat de
        // atrás sin llegar a los controles); al cerrar vuelve a «Ampliar».
        const modalCloseRef = React.useRef(null);
        React.useEffect(() => {
          if (!expanded) return;
          const button = modalCloseRef.current;
          if (button && typeof button.focus === "function") button.focus();
        }, [expanded]);
        const onPng = () => {
          if (pngBusy) return;
          setPngBusy(true);
          svgToPng(model.code, themeVars(typeof document === "undefined" ? null : document)).then((png) => {
            setPngBusy(false);
            if (!png) { setNote("No se pudo generar el PNG de esta visualización."); return; }
            const name = widgetPngName(model.title);
            setNote(saveBlob(typeof document === "undefined" ? null : document, name, png) ? "Descargado como " + name + "." : "No se pudo descargar el PNG.");
          });
        };
        // Modal «Ampliar»: Esc cierra desde cualquier foco dentro de la página.
        React.useEffect(() => {
          if (!expanded) return undefined;
          if (typeof window === "undefined" || typeof window.addEventListener !== "function") return undefined;
          const onKey = (event) => { if (event && event.key === "Escape") closeExpanded(); };
          window.addEventListener("keydown", onKey);
          return () => window.removeEventListener("keydown", onKey);
        }, [expanded]);
        // Cuando el widget está listo, se marca su fila de tool-call del host: el encabezado redundante
        // se oculta por CSS solo en ese estado (en running o error sigue visible).
        React.useEffect(() => {
          if (model.state !== "ok") return;
          try {
            const host = rootRef.current && typeof rootRef.current.closest === "function"
              ? rootRef.current.closest('[data-chat-flow-kind="tool-call"]')
              : null;
            if (host && typeof host.setAttribute === "function") host.setAttribute("data-dsh-widget-ready", "");
          } catch (_) { /* nada */ }
        }, [model.state]);
        const ready = model.state === "ok" && model.code !== null;

        return h("div", { ref: rootRef, "data-dsh-widget": model.state, "aria-busy": model.state === "running" || (ready && paint === "drawing") ? "true" : "false" },
          h("div", { "data-dsh-widget-head": "" },
            model.state === "running"
              ? h("span", { className: "cldesh-ui-spinner", "data-dsh-spinner": "", "aria-hidden": "true" })
              : h("span", { "data-dsh-widget-dot": model.state, "aria-hidden": "true" }),
            h("span", { "data-dsh-widget-title": "", title: model.title }, model.title),
            model.code !== null
              ? h("span", { "data-dsh-widget-actions": "" },
                  h("button", { type: "button", "data-dsh-widget-action": "copy", title: "Copiar el código de la visualización", onClick: onCopy }, "Copiar"),
                  h("button", { type: "button", "data-dsh-widget-action": "download", title: "Descargar como " + fileName, onClick: onDownload }, kind === "svg" ? "Descargar SVG" : "Descargar HTML"),
                  kind === "svg" ? h("button", { type: "button", "data-dsh-widget-action": "png", title: "Descargar como imagen PNG (2x)", disabled: pngBusy, onClick: onPng }, "PNG") : null,
                  ready ? h("button", { type: "button", ref: expandRef, "data-dsh-widget-action": "expand", title: "Ver la visualización en grande", onClick: onExpand }, "Ampliar") : null,
                  h("button", { type: "button", "data-dsh-widget-code-toggle": "", "aria-expanded": showCode ? "true" : "false", onClick: () => setShowCode(!showCode) }, showCode ? "Ocultar código" : "Código"))
              : null),
          model.state === "running"
            ? h("div", { "data-dsh-widget-wait": "", role: "status" }, h("span", { className: "cldesh-ui-spinner", "data-dsh-spinner": "", "aria-hidden": "true" }), "Preparando la visualización…")
            : model.state === "error"
              ? h("div", { "data-dsh-widget-error": "", role: "alert" }, model.error)
              : model.code === null
                ? h("div", { "data-dsh-widget-error": "", role: "alert" }, "La llamada no trajo el código de la visualización.")
                : h("div", { "data-dsh-widget-stage": paint },
                    h("iframe", {
                      ref: frameRef,
                      "data-dsh-widget-frame": "",
                      title: frameTitle(model.title),
                      sandbox: "allow-scripts",
                      allow: FRAME_ALLOW,
                      referrerPolicy: "no-referrer",
                      srcDoc,
                      style: { height: height + "px", colorScheme: frameColorScheme, ...(skipHeightTransition ? { transition: "none" } : {}) },
                    }),
                    paint === "drawing" ? h("div", { "data-dsh-widget-drawing": "", role: "status" }, h("span", { className: "cldesh-ui-spinner", "data-dsh-spinner": "", "aria-hidden": "true" }), "Dibujando…") : null),
          ready && paint === "silent" && errors.length === 0
            ? h("div", { "data-dsh-widget-error": "", role: "alert" }, "La visualización no terminó de dibujarse. " + (diagnoseMarkup(model.code, kind) || "Puede tener una etiqueta sin cerrar o un script que se colgó.") + " Mira el código con «Código».")
            : null,
          errors.length
            ? h("div", { "data-dsh-widget-error": "", role: "alert" },
                errors.length === 1 ? "Error en la visualización: " + errors[0] : h("ul", null, ...errors.map((text) => h("li", { key: text }, text))))
            : null,
          blocked ? h("div", { "data-dsh-widget-note": "", role: "status" }, blocked) : null,
          note ? h("div", { "data-dsh-widget-note": "", role: "status" }, note) : null,
          emptyFragment && errors.length === 0 ? h("div", { "data-dsh-widget-note": "", "data-dsh-widget-empty": "", role: "status" }, "La visualización se dibujó vacía: no ocupa alto. Dale contenido visible o una altura.") : null,
          showCode && model.code !== null ? h("pre", { "data-dsh-widget-code": "", tabIndex: 0, "aria-label": "Código de la visualización" }, model.code.length > 20000 ? model.code.slice(0, 20000) + "\n…" : model.code) : null,
          expanded && ready
            ? h("div", {
                "data-dsh-widget-modal": "",
                role: "dialog",
                "aria-modal": "true",
                "aria-label": model.title,
                onClick: (event) => { if (event && event.target === event.currentTarget) closeExpanded(); },
                onKeyDown: (event) => {
                  if (event && event.key === "Escape") { closeExpanded(); return; }
                  // `aria-modal` sin trampa de Tab dejaba que el foco saliera a los botones del mensaje de atrás,
                  // que el lector considera ocultos. El iframe va en la lista: es otro documento.
                  if (!event || event.key !== "Tab" || typeof event.currentTarget?.querySelectorAll !== "function") return;
                  const items = [...event.currentTarget.querySelectorAll('button,[href],input,select,textarea,iframe,[tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled);
                  if (!items.length) return;
                  const first = items[0];
                  const last = items[items.length - 1];
                  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
                  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
                },
              },
              h("div", { "data-dsh-widget-modal-card": "" },
                h("div", { "data-dsh-widget-modal-head": "" },
                  h("span", { "data-dsh-widget-title": "", title: model.title }, model.title),
                  h("span", { "data-dsh-widget-actions": "" },
                    h("button", { type: "button", "data-dsh-widget-action": "copy", title: "Copiar el código de la visualización", onClick: onCopy }, "Copiar"),
                    h("button", { type: "button", "data-dsh-widget-action": "download", title: "Descargar como " + fileName, onClick: onDownload }, kind === "svg" ? "Descargar SVG" : "Descargar HTML"),
                    kind === "svg" ? h("button", { type: "button", "data-dsh-widget-action": "png", title: "Descargar como imagen PNG (2x)", disabled: pngBusy, onClick: onPng }, "PNG") : null,
                    h("span", { "data-dsh-widget-modal-hint": "", "aria-hidden": "true" }, "Esc"),
                    h("button", { type: "button", ref: modalCloseRef, "data-dsh-widget-action": "close", title: "Cerrar la vista ampliada (Esc)", onClick: closeExpanded }, "Cerrar"))),
                note ? h("div", { "data-dsh-widget-note": "", "data-dsh-widget-modal-note": "", role: "status" }, note) : null,
                h("div", { "data-dsh-widget-modal-body": "" },
                  h("iframe", {
                    ref: modalFrameRef,
                    "data-dsh-widget-modal-frame": "",
                    title: frameTitle(model.title, "vista ampliada"),
                    sandbox: "allow-scripts",
                    allow: FRAME_ALLOW,
                    referrerPolicy: "no-referrer",
                    srcDoc: modalSrcDoc,
                    style: { height: "min(" + modalHeight + "px, 78vh)", colorScheme: frameColorScheme },
                  }))))
            : null);
      };
    }

    const CSS = `
/* Al terminar el turno el host pliega sus llamadas (hidden="until-found": content-visibility hidden) y
   el widget desaparecía: en CLDESH la visualización queda a la vista en su lugar del chat. */
[data-turn-process-member][hidden]:has([data-dsh-widget="ok"]){display:block !important;content-visibility:visible !important}
/* Aro de foco con 3:1 sobre el fondo claro (el acento claro quedaba justo debajo); en oscuro, el claro. */
body{--dsh-widget-ring:var(--cldesh-focus, #1F6B42)}
body[data-ds-dark-theme]{--dsh-widget-ring:var(--cldesh-focus, #62BE8A)}
[data-dsh-widget]{margin:10px 0;max-width:100%;min-width:0;font-size:13px;color:var(--dsw-alias-label-secondary);border:1px solid var(--dsw-alias-border-l2);border-radius:14px;background:var(--dsw-alias-bg-layer-1);padding:0;overflow:hidden;box-shadow:0 1px 2px rgba(0,0,0,.04);transition:opacity 150ms cubic-bezier(0.2, 0, 0, 1)}
/* Cuando el widget está ok, la fila de encabezado del tool-call del host queda redundante: se oculta.
   En running o error el widget no es ok y la fila del host sigue visible. */
[data-chat-flow-kind="tool-call"]:has([data-dsh-widget="ok"]) > [class*="_header"]:not(:has([data-dsh-widget])),[data-chat-flow-kind="tool-call"][data-dsh-widget-ready] > [class*="_header"]:not(:has([data-dsh-widget])){display:none !important}
[data-dsh-widget-modal]{position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;padding:20px;background:rgba(15, 15, 14, .62);backdrop-filter:blur(4px);transition:opacity 150ms cubic-bezier(0.2, 0, 0, 1)}
[data-dsh-widget-modal-card]{width:min(1040px,94vw);max-height:90vh;display:flex;flex-direction:column;gap:0;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);padding:0;overflow:hidden;box-shadow:0 18px 48px rgba(0,0,0,.28);transition:opacity 150ms cubic-bezier(0.2, 0, 0, 1),transform 150ms cubic-bezier(0.2, 0, 0, 1)}
@starting-style{[data-dsh-widget]{opacity:0}[data-dsh-widget-modal]{opacity:0}[data-dsh-widget-modal-card]{opacity:0;transform:translateY(-4px) scale(0.99)}}
[data-dsh-widget-modal-head]{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:10px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, transparent) 55%, transparent)}
[data-dsh-widget-modal-note]{margin:0;padding:6px 16px;border-bottom:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-bg-layer-2, transparent)}
[data-dsh-widget-modal-body]{padding:16px 18px;overflow:auto;min-height:0}
[data-dsh-widget-modal-hint]{font-size:11px;color:var(--dsw-alias-label-tertiary);align-self:center}
[data-dsh-widget-modal-frame]{display:block;width:100%;height:min(78vh,900px);border:0;background:transparent;color-scheme:inherit}
[data-dsh-widget-head]{display:flex;align-items:center;gap:8px;min-width:0;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1);background:color-mix(in srgb, var(--dsw-alias-bg-layer-2, transparent) 55%, transparent)}
[data-dsh-widget-dot]{width:7px;height:7px;border-radius:50%;corner-shape:round;flex:0 0 auto;background:var(--dsw-alias-state-success-primary, #5aa469)}
[data-dsh-widget-dot="ok"]{display:none}
[data-dsh-widget-dot="running"]{background:var(--cldesh-accent, #2F8A57)}
[data-dsh-widget-dot="error"]{background:var(--cldesh-error, #bf4d43)}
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
/* 12 px: la marca encabeza un widget o una visualización, junto a texto de 12,5 px. */
[data-dsh-spinner]{--cldesh-spinner-size:12px}
[data-dsh-widget-title]{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:12.5px;font-weight:600}
[data-dsh-widget-actions]{display:inline-flex;flex:0 0 auto;gap:4px;align-items:center}
[data-dsh-widget-code-toggle],[data-dsh-widget-action],[data-dsh-viewer-bar] button,[data-dsh-viewer-bar] a,[data-dsh-viewer-retry]{all:unset;box-sizing:border-box;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;min-height:24px;padding:1px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);font-size:11.5px;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap;transition:transform 100ms cubic-bezier(0.2, 0, 0, 1)}
[data-dsh-widget-code-toggle]:hover,[data-dsh-widget-action]:hover,[data-dsh-viewer-bar] button:hover:not(:disabled),[data-dsh-viewer-bar] a:hover,[data-dsh-viewer-retry]:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08))}
[data-dsh-widget-code-toggle]:active:not(:disabled),[data-dsh-widget-action]:active:not(:disabled),[data-dsh-viewer-bar] button:active:not(:disabled),[data-dsh-showpane-open]:active,[data-dsh-image-retry]:active{transform:scale(.97)}
[data-dsh-widget-code-toggle]:focus-visible,[data-dsh-widget-action]:focus-visible,[data-dsh-viewer-bar] button:focus-visible,[data-dsh-viewer-bar] a:focus-visible,[data-dsh-viewer-bar] input:focus-visible,[data-dsh-viewer-bar] select:focus-visible,[data-dsh-viewer-retry]:focus-visible,[data-dsh-pdf-hit]:focus-visible,[data-dsh-widget-code]:focus-visible{outline:2px solid var(--dsh-widget-ring);outline-offset:1px}
[data-dsh-viewer-bar] button:disabled{opacity:.45;cursor:default}
[data-dsh-widget-stage]{position:relative;min-height:48px;padding:12px 14px}
[data-dsh-widget-frame]{display:block;width:100%;border:0;background:transparent;color-scheme:inherit;transition:height 180ms ease}
@media (prefers-reduced-motion:reduce){[data-dsh-widget-frame]{transition:none}}
@media (prefers-reduced-motion:reduce){[data-dsh-widget],[data-dsh-widget-modal],[data-dsh-widget-modal-card],[data-dsh-widget-code-toggle],[data-dsh-widget-action],[data-dsh-viewer-bar] button,[data-dsh-showpane-open],[data-dsh-image-retry]{transition:none;transform:none}[data-dsh-widget-code-toggle]:active:not(:disabled),[data-dsh-widget-action]:active:not(:disabled),[data-dsh-viewer-bar] button:active:not(:disabled),[data-dsh-showpane-open]:active,[data-dsh-image-retry]:active{transform:none}[data-dsh-image-stage] img{transition:none !important}}
[data-dsh-widget-action]:disabled{opacity:.55;cursor:default}
[data-dsh-widget-drawing]{position:absolute;left:0;top:0;display:flex;align-items:center;gap:8px;padding:10px 12px;font-size:12.5px;pointer-events:none}
[data-dsh-widget-wait],[data-dsh-widget-error]{display:flex;align-items:center;gap:8px;padding:12px;border-radius:12px;border:1px dashed var(--dsw-alias-border-l2);font-size:12.5px}
[data-dsh-widget-error]{display:block;margin-top:4px;border-style:solid;border-color:color-mix(in srgb, var(--cldesh-error, #bf4d43) 45%, transparent);color:var(--cldesh-error, #bf4d43);white-space:pre-wrap;overflow-wrap:anywhere}
[data-dsh-widget-error] ul{margin:0;padding-left:18px}
[data-dsh-widget-note]{margin-top:4px;font-size:12px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}
@media (pointer:coarse){[data-dsh-widget-code-toggle],[data-dsh-widget-action],[data-dsh-showpane-open],[data-dsh-image-retry],[data-dsh-viewer-bar] button,[data-dsh-viewer-bar] a,[data-dsh-viewer-bar] input,[data-dsh-viewer-bar] select,[data-dsh-viewer-retry]{min-height:44px;min-width:44px}}
@media (max-width:760px){[data-dsh-widget-code-toggle],[data-dsh-widget-action],[data-dsh-showpane-open],[data-dsh-image-retry],[data-dsh-viewer-bar] button,[data-dsh-viewer-bar] a,[data-dsh-viewer-bar] input,[data-dsh-viewer-bar] select,[data-dsh-viewer-retry],[data-dsh-pdf-hit]{min-height:44px;min-width:44px}}
[data-dsh-viewer-bar] button[aria-pressed="true"]{border-color:var(--cldesh-accent, #2F8A57);color:var(--cldesh-accent-text, #1F6B42);background:var(--dsw-alias-interactive-bg-hover-accent, rgb(var(--cldesh-accent-rgb,47 138 87)/.12));font-weight:600}
[data-dsh-pdf-hit]:hover{background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.18))}
[data-dsh-pdf-hit][aria-current="true"]{background:var(--cldesh-accent-solid, #1F6B42);color:#fff;font-weight:600}
[data-dsh-viewer-loading]{display:inline-flex;align-items:center;gap:8px}
[data-dsh-viewer-loading]::before{content:"";display:block;width:1em;height:1em;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards;flex:none;color:var(--cldesh-accent-text,#1F6B42)}
@media (prefers-reduced-motion:reduce){[data-dsh-viewer-loading]::before{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}}
@media (max-width:520px){[data-dsh-widget-head]{flex-wrap:wrap}[data-dsh-widget-title]{flex-basis:calc(100% - 20px)}[data-dsh-widget-actions]{margin-left:15px}}
[data-dsh-viewer]{flex:1 1 auto;display:flex;flex-direction:column;min-width:0;min-height:0;height:100%;color:var(--dsw-alias-label-primary);font-size:12.5px}
[data-dsh-viewer-bar]{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 8px;border-bottom:1px solid var(--dsw-alias-border-l2);min-width:0}
[data-dsh-viewer-bar] input,[data-dsh-viewer-bar] select{box-sizing:border-box;min-height:24px;padding:1px 6px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1, transparent);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px}
[data-dsh-viewer-bar] input[type=number]{width:56px}
[data-dsh-viewer-bar] input[type=search]{flex:1 1 120px;min-width:90px;max-width:220px}
[data-dsh-viewer-group]{display:inline-flex;align-items:center;gap:4px}
[data-dsh-viewer-gap]{flex:1 1 auto}
[data-dsh-viewer-meta]{color:var(--dsw-alias-label-secondary);font-variant-numeric:tabular-nums;white-space:nowrap}
[data-dsh-viewer-body]{position:relative;flex:1 1 auto;min-height:0;display:flex;flex-direction:column}
[data-dsh-viewer-state]{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px 16px;text-align:center;color:var(--dsw-alias-label-secondary);flex:1 1 auto}
[data-dsh-viewer-state][role=alert]{color:var(--dsw-alias-label-primary)}
[data-dsh-viewer-state] p{margin:0;max-width:420px}
[data-dsh-pdf-frame]{flex:1 1 auto;width:100%;min-height:320px;border:0;background:var(--dsw-alias-bg-document-preview, #ebeef2)}
[data-dsh-pdf-hits]{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:4px 8px;border-bottom:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
[data-dsh-pdf-hit]{all:unset;cursor:pointer;padding:1px 8px;border-radius:999px;background:var(--dsw-alias-interactive-bg-hover-accent, rgb(var(--cldesh-accent-rgb,47 138 87)/.14));color:var(--dsw-alias-label-primary);font-size:11.5px}
@media (pointer:coarse){[data-dsh-pdf-hit]{min-height:44px;display:inline-flex;align-items:center}}
[data-dsh-image-stage]{flex:1 1 auto;min-height:0;overflow:auto;padding:16px;display:flex;align-items:center;justify-content:center}
[data-dsh-image-stage][data-zoom=real]{align-items:flex-start;justify-content:flex-start}
[data-dsh-showpane]{display:flex;align-items:center;gap:8px;min-width:0;margin:4px 0;font-size:13px;color:var(--dsw-alias-label-secondary)}
[data-dsh-showpane-text]{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:var(--cldesh-mono, ui-monospace, monospace);font-size:12px}
[data-dsh-showpane-open],[data-dsh-image-retry]{all:unset;flex:0 0 auto;padding:1px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);font-size:11.5px;cursor:pointer}
[data-dsh-showpane-open]:hover,[data-dsh-image-retry]:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08))}
[data-dsh-showpane-open]:focus-visible,[data-dsh-image-retry]:focus-visible{outline:2px solid var(--dsh-widget-ring);outline-offset:1px}
[data-dsh-showpane-note]{font-size:12px;color:var(--dsw-alias-label-secondary)}
[data-dsh-widget-code]{margin:6px 0 0;max-height:320px;overflow:auto;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-markdown-code-block, rgba(127,127,127,.08));font:12px/1.45 var(--cldesh-mono, ui-monospace, monospace);white-space:pre-wrap;word-break:break-word}
`;

    function installCss(ctx) {
      if (typeof document === "undefined" || !document || typeof document.createElement !== "function") return;
      ctx.effect(() => {
        const tag = document.createElement("style");
        tag.dataset.plugin = "dsh-widgets";
        tag.textContent = CSS;
        document.head.appendChild(tag);
        return () => tag.remove();
      }, "dsh-widgets: estilos");
    }

    /** Misma dirección de /sidebar/file, pero para guardar el archivo (el host manda attachment). */
    function downloadUrlOf(mediaUrl) {
      const value = String(mediaUrl || "");
      if (!value) return "";
      return value + (value.includes("?") ? "&" : "?") + "download=1";
    }

    function baseNameOf(p) {
      const parts = String(p || "").split(/[\\/]/u);
      return parts[parts.length - 1] || "archivo";
    }

    // The builtin image viewer only renders an <img>: a transient 404 leaves a broken icon forever.
    // Keep the same authenticated media route, with loading/error states and an explicit fresh retry.
    // Lista: «Ajustar» (entra en el panel) o «Tamaño real» (1:1 con desplazamiento), medidas y descarga.
    function makeImagePreview() {
      return function ImagePreview({ mediaUrl, title, path }) {
        const [saved, setSaved] = React.useState(null);
        const current = saved && saved.url === mediaUrl ? saved : { url: mediaUrl, attempt: 0, status: "loading", zoom: "fit", size: null };
        const separator = String(mediaUrl || "").includes("?") ? "&" : "?";
        const src = current.attempt ? mediaUrl + separator + "dsh_retry=" + current.attempt : mediaUrl;
        const update = (patch) => setSaved({ ...current, url: mediaUrl, ...patch });
        const ready = current.status === "ready";
        const real = current.zoom === "real";
        return h("div", { "data-dsh-image-preview": "", "data-dsh-viewer": "", style: { flex: "1 1 auto", minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" } },
          ready ? h("div", { "data-dsh-viewer-bar": "", role: "toolbar", "aria-label": "Imagen" },
            h("button", { type: "button", "aria-pressed": real ? "false" : "true", title: "Que la imagen entre entera en el panel", onClick: () => update({ zoom: "fit" }) }, "Ajustar"),
            h("button", { type: "button", "aria-pressed": real ? "true" : "false", title: "Ver la imagen a su tamaño, píxel por píxel", onClick: () => update({ zoom: "real" }) }, "Tamaño real"),
            current.size ? h("output", { "data-dsh-viewer-meta": "" }, current.size.w + " × " + current.size.h + " px") : null,
            h("div", { "data-dsh-viewer-gap": "" }),
            mediaUrl ? h("a", { href: downloadUrlOf(mediaUrl), download: baseNameOf(path || title), title: "Guardar la imagen en tu equipo" }, "Descargar") : null) : null,
          h("div", { "data-dsh-image-stage": "", "data-zoom": real ? "real" : "fit", style: { flex: "1 1 auto", minWidth: 0, minHeight: 0, overflow: "auto", padding: 16, display: "flex", flexDirection: "column", alignItems: real ? "flex-start" : "center", justifyContent: real ? "flex-start" : "center", gap: 10 } },
            current.status === "loading" ? h("span", { role: "status", "data-dsh-viewer-loading": "" }, "Cargando imagen…") : null,
            mediaUrl ? h("img", { key: src, src, alt: title || "Imagen", style: real ? { maxWidth: "none", display: ready ? "block" : "none", opacity: ready ? 1 : 0, transition: "opacity 140ms ease" } : { maxWidth: "100%", maxHeight: "100%", objectFit: "contain", display: ready ? "block" : "none", opacity: ready ? 1 : 0, transition: "opacity 140ms ease" },
              onLoad: (event) => {
                const img = event && event.currentTarget;
                update({ status: "ready", size: img && img.naturalWidth ? { w: img.naturalWidth, h: img.naturalHeight } : null });
              },
              onError: () => update({ status: "error" }) }) : null,
            (!mediaUrl || current.status === "error") ? h("div", { role: "alert", style: { textAlign: "center", maxWidth: 420 } },
              h("p", null, "No se pudo cargar la imagen. Puede haberse movido o estar todavía guardándose."),
              mediaUrl ? h("button", { type: "button", "data-dsh-image-retry": "", onClick: () => setSaved({ ...current, url: mediaUrl, attempt: current.attempt + 1, status: "loading" }) }, "Reintentar") : null) : null));
      };
    }

    // better-sidebar 0.28 cedió los PDF a la vista previa del host (apagada en este perfil): se usa el visor del navegador sobre /sidebar/file.
    // Acá se agregan ir a página, zoom, búsqueda por texto que dice en qué páginas aparece, abrir y descargar.

    const PDF_MAX_BYTES = 40 * 1024 * 1024;
    const PDF_MAX_STREAMS = 4000;
    const PDF_ZOOMS = [["page-width", "Ajustar al ancho"], ["page-fit", "Página entera"], ["50", "50 %"], ["75", "75 %"], ["100", "100 %"], ["125", "125 %"], ["150", "150 %"], ["200", "200 %"]];

    const latin1 = (bytes) => {
      let out = "";
      for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
      return out;
    };

    /** ¿Empieza como PDF? (la firma puede venir después de unos bytes basura, hasta 1 KB). */
    function isPdf(bytes) {
      return latin1(bytes.subarray(0, 1024)).includes("%PDF-");
    }

    /** Fragmento para el visor del navegador: #page=N&zoom=Z (Chrome, Edge y Firefox lo entienden). */
    function pdfFragment(page, zoom) {
      const parts = [];
      if (Number.isInteger(page) && page > 0) parts.push("page=" + page);
      if (zoom) parts.push("zoom=" + zoom);
      return parts.length ? "#" + parts.join("&") : "";
    }

    /** Texto de una cadena literal de PDF: «(Hola \(1\))» → «Hola (1)». */
    function pdfLiteral(raw) {
      return raw.replace(/\\([nrtbf()\\]|[0-7]{1,3}|\r?\n)/gu, (_, c) => {
        if (/^[0-7]+$/u.test(c)) return String.fromCharCode(parseInt(c, 8));
        return ({ n: "\n", r: "", t: " ", b: "", f: "", "(": "(", ")": ")", "\\": "\\" })[c] ?? "";
      });
    }

    /** Texto aproximado de un flujo de contenido (operadores Tj, TJ, ' y "). Sin fuentes CID. */
    function pdfStreamText(content) {
      const out = [];
      const re = /\[((?:\((?:\\.|[^\\)])*\)|[^\]])*)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|")/gsu;
      let match;
      while ((match = re.exec(content))) {
        if (match[1] !== undefined) {
          const pieces = [];
          for (const part of match[1].matchAll(/\(((?:\\.|[^\\)])*)\)|(-?\d+(?:\.\d+)?)/gsu)) {
            if (part[1] !== undefined) pieces.push(pdfLiteral(part[1]));
            else if (Number(part[2]) < -200) pieces.push(" ");
          }
          out.push(pieces.join(""));
        } else {
          out.push(pdfLiteral(match[2]));
        }
      }
      return out.join(" ").replace(/\s+/gu, " ").trim();
    }

    async function inflate(bytes) {
      if (typeof DecompressionStream !== "function" || typeof Response !== "function") throw new Error("sin DecompressionStream");
      const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate"));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    }

    // Estructura mínima del PDF: cantidad de páginas y, cuando se puede, el texto de cada una.
    // Los diccionarios dentro de flujos de objetos (/ObjStm) no se ven y la búsqueda dice que no pudo.
    async function pdfOutline(bytes) {
      const text = latin1(bytes);
      const objects = new Map();
      const objRe = /(\d+)\s+(\d+)\s+obj\b([\s\S]*?)\bendobj/gu;
      let match;
      let order = 0;
      while ((match = objRe.exec(text)) && objects.size < 200000) objects.set(match[1], { body: match[3], start: match.index + match[0].indexOf(match[3]), order: order++ });
      const pages = [...objects.entries()].filter(([, o]) => /\/Type\s*\/Page(?![a-zA-Z])/u.test(o.body.split(/\bstream\b/u)[0])).sort((a, b) => a[1].order - b[1].order);
      let declared = 0;
      for (const m of text.matchAll(/\/Type\s*\/Pages\b[^>]*?\/Count\s+(\d+)|\/Count\s+(\d+)[^>]*?\/Type\s*\/Pages\b/gu)) declared = Math.max(declared, Number(m[1] || m[2]));
      const count = pages.length || declared;
      const streamOf = async (id) => {
        const obj = objects.get(id);
        if (!obj) return "";
        const head = /([\s\S]*?)\bstream\r?\n/u.exec(obj.body);
        if (!head) return "";
        const startInText = obj.start + head[0].length;
        const endInText = text.indexOf("endstream", startInText);
        if (endInText < 0) return "";
        // /Length directo si es coherente; si no (o es una referencia), hasta «endstream» sin el salto final:
        // un byte de más después del deflate hace fallar DecompressionStream.
        const declared = /\/Length\s+(\d+)(?!\s+\d+\s+R)/u.exec(head[1]);
        let end = endInText;
        if (declared && startInText + Number(declared[1]) <= endInText) end = startInText + Number(declared[1]);
        else while (end > startInText && (bytes[end - 1] === 0x0a || bytes[end - 1] === 0x0d)) end -= 1;
        let raw = bytes.subarray(startInText, end);
        if (/\/FlateDecode/u.test(head[1])) {
          try { raw = await inflate(raw); } catch (_) { return ""; }
        } else if (/\/Filter/u.test(head[1])) {
          return "";
        }
        return pdfStreamText(latin1(raw));
      };
      const texts = [];
      let read = 0;
      for (const [, page] of pages) {
        const contents = /\/Contents\s*(\[[^\]]*\]|\d+\s+\d+\s+R)/u.exec(page.body);
        const ids = contents ? [...contents[1].matchAll(/(\d+)\s+\d+\s+R/gu)].map((m) => m[1]) : [];
        const parts = [];
        for (const id of ids) {
          if (read++ > PDF_MAX_STREAMS) break;
          parts.push(await streamOf(id));
        }
        texts.push(parts.join(" "));
      }
      return { pages: count, texts, searchable: texts.some((t) => t.length > 0) };
    }

    /** Páginas (1…N) donde aparece `query`, sin distinguir mayúsculas ni acentos. */
    function pdfSearch(texts, query) {
      const fold = (value) => String(value || "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
      const needle = fold(query).trim();
      if (!needle) return [];
      const hits = [];
      texts.forEach((t, i) => { if (fold(t).includes(needle)) hits.push(i + 1); });
      return hits;
    }

    function makePdfPreview(deps = {}) {
      const doFetch = deps.fetch || ((...args) => fetch(...args));
      const createUrl = deps.createUrl || ((blob) => URL.createObjectURL(blob));
      const revokeUrl = deps.revokeUrl || ((url) => { try { URL.revokeObjectURL(url); } catch (_) { /* nada */ } });
      const viewerEnabled = deps.viewerEnabled || (() => typeof navigator === "undefined" || navigator.pdfViewerEnabled !== false);
      return function PdfPreview({ mediaUrl, title, path }) {
        const [load, setLoad] = React.useState({ status: "loading", url: null, info: null, error: "", size: 0 });
        const [attempt, setAttempt] = React.useState(0);
        const [view, setView] = React.useState({ page: 1, zoom: "page-width", nonce: 0 });
        const [query, setQuery] = React.useState("");
        const [hits, setHits] = React.useState(null);
        const name = baseNameOf(path || title);

        React.useEffect(() => {
          let alive = true;
          let objectUrl = null;
          setLoad({ status: "loading", url: null, info: null, error: "", size: 0 });
          setHits(null);
          if (!mediaUrl) { setLoad({ status: "error", url: null, info: null, error: "El panel no dio la dirección del archivo.", size: 0 }); return undefined; }
          Promise.resolve(doFetch(mediaUrl, { credentials: "same-origin", cache: "no-store" }))
            .then((res) => {
              if (!res || !res.ok) throw new Error(res && res.status === 404 ? "El archivo ya no está en esa ruta." : "El servidor respondió " + (res ? "HTTP " + res.status : "sin datos") + ".");
              return res.arrayBuffer();
            })
            .then(async (buffer) => {
              const bytes = new Uint8Array(buffer);
              if (!alive) return;
              if (bytes.length === 0) { setLoad({ status: "empty", url: null, info: null, error: "", size: 0 }); return; }
              if (!isPdf(bytes)) { setLoad({ status: "error", url: null, info: null, error: "El archivo no parece un PDF: no empieza con «%PDF».", size: bytes.length }); return; }
              objectUrl = createUrl(new Blob([bytes], { type: "application/pdf" }));
              let info = { pages: 0, texts: [], searchable: false };
              if (bytes.length <= PDF_MAX_BYTES) { try { info = await pdfOutline(bytes); } catch (_) { /* sin estructura: se ve igual */ } }
              if (alive) setLoad({ status: "ready", url: objectUrl, info, error: "", size: bytes.length });
            })
            .catch((error) => { if (alive) setLoad({ status: "error", url: null, info: null, error: (error && error.message) || "No se pudo leer el archivo.", size: 0 }); });
          return () => { alive = false; if (objectUrl) revokeUrl(objectUrl); };
        }, [mediaUrl, attempt]);

        const pages = load.info && load.info.pages ? load.info.pages : 0;
        const goTo = (page) => {
          const max = pages || Number.MAX_SAFE_INTEGER;
          const next = Math.max(1, Math.min(max, Math.round(Number(page) || 1)));
          setView((prev) => ({ ...prev, page: next, nonce: prev.nonce + 1 }));
        };
        const runSearch = (event) => {
          if (event && typeof event.preventDefault === "function") event.preventDefault();
          if (!load.info || !load.info.searchable) { setHits({ pages: [], unreadable: true }); return; }
          const found = pdfSearch(load.info.texts, query);
          setHits({ pages: found, unreadable: false, query: query.trim() });
          if (found.length) goTo(found[0]);
        };
        const retry = h("button", { type: "button", "data-dsh-viewer-retry": "", onClick: () => setAttempt((n) => n + 1) }, "Reintentar");
        const download = mediaUrl ? h("a", { href: downloadUrlOf(mediaUrl), download: name, title: "Guardar el PDF en tu equipo" }, "Descargar") : null;

        let body;
        if (load.status === "loading") {
          body = h("div", { "data-dsh-viewer-state": "", role: "status" }, h("span", { className: "cldesh-ui-spinner", "data-dsh-spinner": "", "aria-hidden": "true" }), h("p", null, "Abriendo el PDF…"));
        } else if (load.status === "empty") {
          body = h("div", { "data-dsh-viewer-state": "", role: "status" }, h("p", null, "El PDF está vacío (0 bytes). Si se está generando, reintenta en un momento."), retry);
        } else if (load.status === "error") {
          body = h("div", { "data-dsh-viewer-state": "", role: "alert" }, h("p", null, "No se pudo mostrar el PDF. " + load.error), h("div", { "data-dsh-viewer-group": "", "data-dsh-viewer-bar-inline": "" }, retry, download));
        } else if (!viewerEnabled()) {
          body = h("div", { "data-dsh-viewer-state": "", role: "status" }, h("p", null, "Este navegador no muestra PDF dentro de la página. Descárgalo o ábrelo en otra pestaña."), h("div", { "data-dsh-viewer-group": "" }, download, h("a", { href: load.url, target: "_blank", rel: "noopener" }, "Abrir en otra pestaña")));
        } else {
          body = h("iframe", { key: view.nonce + ":" + view.zoom, "data-dsh-pdf-frame": "", title: "PDF · " + name, src: load.url + pdfFragment(view.page, view.zoom) });
        }

        const ready = load.status === "ready";
        return h("div", { "data-dsh-viewer": "pdf" },
          h("div", { "data-dsh-viewer-bar": "", role: "toolbar", "aria-label": "PDF" },
            h("span", { "data-dsh-viewer-group": "" },
              h("button", { type: "button", "aria-label": "Página anterior", title: "Página anterior", disabled: !ready || view.page <= 1, onClick: () => goTo(view.page - 1) }, "‹"),
              h("input", { type: "number", min: 1, max: pages || undefined, value: view.page, disabled: !ready, "aria-label": "Ir a la página", onChange: (event) => goTo(event.target.value) }),
              h("output", { "data-dsh-viewer-meta": "" }, pages ? "de " + pages : ""),
              h("button", { type: "button", "aria-label": "Página siguiente", title: "Página siguiente", disabled: !ready || (pages > 0 && view.page >= pages), onClick: () => goTo(view.page + 1) }, "›")),
            h("select", { "aria-label": "Zoom", value: view.zoom, disabled: !ready, onChange: (event) => setView((prev) => ({ ...prev, zoom: event.target.value, nonce: prev.nonce + 1 })) },
              ...PDF_ZOOMS.map(([value, label]) => h("option", { key: value, value }, label))),
            h("form", { "data-dsh-viewer-group": "", role: "search", onSubmit: runSearch, style: { display: "inline-flex", flex: "1 1 160px", minWidth: 0 } },
              h("input", { type: "search", placeholder: "Buscar en el texto", "aria-label": "Buscar en el texto del PDF", value: query, disabled: !ready, onChange: (event) => setQuery(event.target.value) }),
              h("button", { type: "submit", disabled: !ready || !query.trim() }, "Buscar")),
            h("span", { "data-dsh-viewer-group": "" },
              ready ? h("a", { href: load.url + pdfFragment(view.page, ""), target: "_blank", rel: "noopener", title: "Abrir el PDF en una pestaña nueva del navegador" }, "Abrir aparte") : null,
              download)),
          ready && load.size > PDF_MAX_BYTES ? h("div", { "data-dsh-pdf-limit": "", role: "status" }, "Este PDF supera 40 MB: se omite la extracción de texto para mantener ágil el panel. El visor y la descarga siguen disponibles.") : null,
          hits ? h("div", { "data-dsh-pdf-hits": "", role: "status" },
            hits.unreadable
              ? "No pude leer el texto de este PDF (escaneado, comprimido en flujos de objetos o con fuentes codificadas). Usa Ctrl+F dentro del documento."
              : hits.pages.length === 0
                ? "«" + hits.query + "» no aparece en el texto que se pudo leer."
                : [h("span", { key: "t" }, "«" + hits.query + "» en " + (hits.pages.length === 1 ? "la página" : "las páginas") + ":"),
                  ...hits.pages.slice(0, 40).map((page) => h("button", { type: "button", key: page, "data-dsh-pdf-hit": "", "aria-current": page === view.page ? "true" : undefined, onClick: () => goTo(page) }, String(page)))])
            : null,
          h("div", { "data-dsh-viewer-body": "" }, body));
      };
    }

    function registerPdfPreview(sidebar) {
      return sidebar.registerFileViewer({ id: "dsh-widgets:pdf", title: () => "PDF", exts: ["pdf"], priority: 10, fetchStrategy: "mediaUrl", component: makePdfPreview() });
    }

    function registerImagePreview(sidebar) {
      return sidebar.registerFileViewer({ id: "dsh-widgets:image", title: () => "Imagen", exts: ["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp", "ico", "avif"], priority: 10, fetchStrategy: "mediaUrl", component: makeImagePreview() });
    }

    function apply(ctx) {
      const widgetServices = {
        connection: () => { try { return typeof ctx.get === "function" ? ctx.get("connection") : null; } catch (_) { return null; } },
      };
      ctx.slots.inject("tool.call.toolview", () => ctx.slots.register({ name: "tool.call.toolview", key: TOOL }, makeWidgetView(widgetServices)));
      // El panel derecho llega por su propio servicio; sin él, show_pane solo muestra qué abrir.
      const services = { sidebar: null };
      ctx.slots.inject("tool.call.toolview", () => ctx.slots.register({ name: "tool.call.toolview", key: PANE_TOOL }, makePaneView(services)));
      if (typeof ctx.inject === "function") {
        ctx.inject(["betterSidebar"], (injected) => {
          injected.effect(() => registerImagePreview(injected.get("betterSidebar")), "dsh-widgets: vista previa de imágenes");
          injected.effect(() => registerPdfPreview(injected.get("betterSidebar")), "dsh-widgets: visor de PDF");
        });
        ctx.inject(["sidebarRight"], (injected) => {
          services.sidebar = injected.get("sidebarRight") || null;
          if (typeof injected.effect === "function") injected.effect(() => () => { services.sidebar = null; }, "dsh-widgets: panel derecho");
        });
      }
      installCss(ctx);
    }

    exports.name = "dsh-widgets";
    exports.apply = apply;
    exports.inject = ["slots"];
    exports.__test = { parseArgs, widgetModel, themeVars, buildSrcdoc, fillComposer, makeWidgetView, sendContext, SCRIPT_HOSTS, CSS, fileAddress, paneModel, paneLabel, openPane, makePaneView, makeImagePreview, registerImagePreview,
      THEME_FALLBACK, FRAME_BASE_CSS, FRAME_ALLOW, frameTitle, frameTargetOrigin, fromOpaqueContext, widgetFileName, widgetDownload, widgetPngName, svgToPng, saveText, saveBlob, blockedNote, SILENT_MS,
      diagnoseMarkup, frameKey, reservedHeight, rememberHeight, measuredHeights, PLACEHOLDER_HEIGHT,
      downloadUrlOf, isPdf, pdfFragment, pdfLiteral, pdfStreamText, pdfOutline, pdfSearch, makePdfPreview, registerPdfPreview };
    return module.exports;
  }
});
