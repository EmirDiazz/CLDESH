window.__ModuleLoader__.load({
  id: "dsh-approval-always",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const h = React.createElement;

    // Herramientas para las que dsh-permission-rules acepta reglas.
    const SHELL_TOOLS = ["bash", "pwsh"];
    const FILE_TOOLS = ["write", "edit", "multi_edit", "str_replace_editor", "read"];
    const SEARCH_TOOLS = ["glob", "grep"];
    const WEB_TOOLS = ["web_fetch", "web_search"];
    const BROWSER_TOOLS = ["bsk_session", "bsk_page", "bsk_inspect", "bsk_interact", "bsk_tabs", "bsk_assist"];
    const RULE_TOOL_ALIASES = { multi_edit: "edit" };

    // Presets del host (dsh-permission-presets) que quitan el aislamiento.
    const FULL_ACCESS = "danger-full-access";
    const AUTO_REVIEW = "auto";
    const SAFE_PRESET = "workspace-write";

    const WHY_MAX = 2000;

    function parseArgs(argsRaw) {
      if (argsRaw && typeof argsRaw === "object") return argsRaw;
      if (typeof argsRaw !== "string" || argsRaw === "") return undefined;
      try {
        const value = JSON.parse(argsRaw);
        return value && typeof value === "object" ? value : undefined;
      } catch (_) {
        return undefined;
      }
    }

    // Misma validación que validPattern() de dsh-permission-rules.
    function balancedQuotes(pattern) {
      let quote = null;
      for (let i = 0; i < pattern.length; i++) {
        const c = pattern[i];
        if (c === "\\" && quote === '"' && pattern[i + 1] === '"') { i++; continue; }
        if ((c === '"' || c === "'") && (quote === null || quote === c)) quote = quote === c ? null : c;
      }
      return quote === null;
    }

    // Normaliza segmentos de ruta; devuelve undefined si sale de la raíz.
    function relativeSegments(parts) {
      const out = [];
      for (const part of parts) {
        if (part === "" || part === ".") continue;
        if (part === "..") {
          if (out.length === 0) return undefined;
          out.pop();
        } else out.push(part);
      }
      return out;
    }

    // Ruta relativa al cwd con «/», igual que executionValue() de dsh-permission-rules.
    function relativePath(requested, cwd) {
      const norm = String(requested).replace(/\\/g, "/");
      const absolute = /^[a-z]:\//i.test(norm) || norm.startsWith("/");
      if (!absolute) {
        const segs = relativeSegments(norm.split("/"));
        return segs && segs.length ? segs.join("/") : undefined;
      }
      if (typeof cwd !== "string" || cwd === "") return undefined;
      const root = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
      const windows = /^[a-z]:/i.test(root) || root.startsWith("//");
      const a = windows ? norm.toLowerCase() : norm;
      const b = windows ? root.toLowerCase() : root;
      if (!(a === b || a.startsWith(b + "/"))) return undefined;
      const segs = relativeSegments(norm.slice(root.length).split("/"));
      return segs && segs.length ? segs.join("/") : undefined;
    }

    /**
     * Calcula la regla `/allow` exacta para una solicitud de aprobación.
     * Devuelve { ok: true, tool, pattern, line } o { ok: false, reason }.
     */
    /** Host de una URL (minúsculas), como dsh-permission-rules; undefined si no hay. */
    function hostOfUrl(url) {
      if (typeof url !== "string" || !url.trim()) return undefined;
      try {
        const host = new URL(url.trim()).hostname.toLowerCase();
        if (host) return host;
      } catch (_) { /* sin esquema */ }
      const withoutScheme = url.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, "");
      const host = withoutScheme.split(/[/\s?#]/)[0].split(":")[0].toLowerCase();
      return /^[a-z0-9.-]+$/i.test(host) && host.includes(".") ? host : undefined;
    }

    /** Patrón `acción:objetivo` / host para las herramientas del navegador (`bsk_*`). */
    function browserPattern(rawTool, args) {
      const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
      const url = str(args.url);
      const action = str(args.action);
      const target = str(args.target);
      const expression = typeof args.expression === "string" && args.expression.trim() ? args.expression.trim() : undefined;
      if (rawTool === "bsk_inspect" && expression !== undefined) return "eval:" + expression;
      if (rawTool === "bsk_interact") {
        if (action === undefined && target === undefined) return undefined;
        return action !== undefined && target !== undefined ? action + ":" + target : (target || action);
      }
      const host = url !== undefined ? hostOfUrl(url) : undefined;
      if (host !== undefined) return host;
      if (action !== undefined) return target !== undefined ? action + ":" + target : action;
      return url;
    }

    /** Patrón válido de regla (sin saltos, sin comillas abiertas); el «*» lo decide cada herramienta. */
    function validPattern(pattern, allowWildcard) {
      if (typeof pattern !== "string" || !pattern.trim() || /[\r\n]/.test(pattern)) return false;
      if (!allowWildcard && pattern.includes("*")) return false;
      return balancedQuotes(pattern);
    }

    function computeAllowRule(toolName, args, cwd) {
      const rawTool = String(toolName);
      const supported = SHELL_TOOLS.includes(rawTool) || FILE_TOOLS.includes(rawTool)
        || SEARCH_TOOLS.includes(rawTool) || WEB_TOOLS.includes(rawTool) || BROWSER_TOOLS.includes(rawTool);
      if (!supported) {
        return { ok: false, reason: "No hay reglas persistentes para la herramienta «" + rawTool + "»." };
      }
      const tool = RULE_TOOL_ALIASES[rawTool] || rawTool;
      if (!args || typeof args !== "object") {
        return { ok: false, reason: "No se pudieron obtener los argumentos de esta llamada." };
      }
      let pattern;
      if (SHELL_TOOLS.includes(rawTool)) {
        if (typeof args.command !== "string" || !args.command.trim()) {
          return { ok: false, reason: "La llamada no trae un comando." };
        }
        pattern = args.command.trim();
        if (/[\r\n]/.test(pattern)) return { ok: false, reason: "El comando tiene varias líneas." };
        if (pattern.includes("*")) return { ok: false, reason: "El comando contiene «*», que la regla trataría como comodín." };
        if (/&&|\|\||[;|]|(^|[^&])&([^&]|$)|\$\(|`|\$\{|<\(|>\(/.test(pattern)) {
          return { ok: false, reason: "El comando es compuesto o usa sustituciones; una regla literal no lo autorizaría." };
        }
        if (!balancedQuotes(pattern)) return { ok: false, reason: "El comando tiene comillas sin cerrar." };
      } else if (SEARCH_TOOLS.includes(rawTool)) {
        // `glob` se gobierna por su patrón; `grep` por su ruta (relativa) o por su texto buscado.
        if (rawTool === "glob") {
          pattern = typeof args.pattern === "string" ? args.pattern.trim() : undefined;
          if (!pattern) return { ok: false, reason: "La llamada no trae un patrón de búsqueda." };
          if (!validPattern(pattern, true)) return { ok: false, reason: "El patrón de búsqueda no es válido para una regla." };
        } else if (typeof args.path === "string" && args.path.trim()) {
          pattern = relativePath(args.path, cwd);
          if (pattern === undefined) return { ok: false, reason: "No se pudo expresar la ruta relativa al workspace." };
          if (!validPattern(pattern, true)) return { ok: false, reason: "La ruta contiene caracteres no admitidos en una regla." };
        } else {
          pattern = typeof args.pattern === "string" ? args.pattern.trim() : undefined;
          if (!pattern) return { ok: false, reason: "La llamada no trae un texto de búsqueda." };
          if (!validPattern(pattern, false)) return { ok: false, reason: "El texto de búsqueda no es válido para una regla (sin «*»)." };
        }
      } else if (WEB_TOOLS.includes(rawTool)) {
        // `web_fetch` se gobierna por host; `web_search` por su primera consulta.
        if (rawTool === "web_fetch") {
          pattern = hostOfUrl(args.url);
          if (!pattern) return { ok: false, reason: "La llamada no trae una URL con host." };
        } else {
          const first = Array.isArray(args.queries) ? args.queries.find((q) => typeof q === "string" && q.trim()) : typeof args.query === "string" ? args.query : undefined;
          pattern = typeof first === "string" ? first.trim() : undefined;
          if (!pattern) return { ok: false, reason: "La llamada no trae una consulta de búsqueda." };
          if (!validPattern(pattern, false)) return { ok: false, reason: "La consulta contiene caracteres no admitidos en una regla (sin «*»)." };
        }
      } else if (BROWSER_TOOLS.includes(rawTool)) {
        pattern = browserPattern(rawTool, args);
        if (!pattern) return { ok: false, reason: "La llamada no trae URL, acción ni objetivo para guardar la regla." };
        if (!validPattern(pattern, false)) return { ok: false, reason: "La acción u objetivo contiene caracteres no admitidos en una regla (sin «*»)." };
      } else {
        const requested = tool === "str_replace_editor" ? args.path : args.file_path;
        if (typeof requested !== "string" || !requested) return { ok: false, reason: "La llamada no trae una ruta de archivo." };
        pattern = relativePath(requested, cwd);
        if (pattern === undefined) return { ok: false, reason: "No se pudo expresar la ruta relativa al workspace." };
        if (/[*\r\n]/.test(pattern)) return { ok: false, reason: "La ruta contiene caracteres no admitidos en una regla." };
        if (!balancedQuotes(pattern)) return { ok: false, reason: "La ruta tiene comillas sin cerrar." };
      }
      return { ok: true, tool, pattern, line: "/allow " + tool + " " + pattern };
    }

    /**
     * Qué pide la llamada, en palabras: { action, target, label }.
     * `target` es el comando, la ruta o la URL exactos que se aprobarían.
     */
    function describeRequest(toolName, args) {
      const tool = String(toolName || "herramienta");
      const a = args && typeof args === "object" ? args : {};
      const str = (v) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
      if (SHELL_TOOLS.includes(tool)) return { action: "Ejecutar un comando", target: str(a.command), label: "Comando" };
      if (tool === "read") return { action: "Leer un archivo", target: str(a.file_path), label: "Archivo" };
      if (tool === "write") return { action: "Escribir un archivo", target: str(a.file_path), label: "Archivo" };
      if (tool === "edit" || tool === "multi_edit") return { action: "Editar un archivo", target: str(a.file_path), label: "Archivo" };
      if (tool === "str_replace_editor" || tool === "notebook_edit") return { action: "Editar un archivo", target: str(a.path), label: "Archivo" };
      if (tool === "glob" || tool === "grep") return { action: "Buscar en archivos", target: str(a.path) || str(a.pattern), label: "Búsqueda" };
      if (BROWSER_TOOLS.includes(tool)) return { action: "Usar el navegador integrado", target: str(a.url) || str(a.action) || str(a.target) || str(a.expression), label: "Navegador" };
      if (tool === "web_fetch") return { action: "Abrir una página web", target: str(a.url), label: "Dirección" };
      if (tool === "web_search") return { action: "Buscar en la web", target: Array.isArray(a.queries) ? a.queries.filter((q) => typeof q === "string").join(" · ") || undefined : str(a.query), label: "Consulta" };
      if (tool.startsWith("desktop_")) {
        const action = tool === "desktop_input" ? "Usar el mouse y el teclado de tu computadora"
          : tool === "desktop_window_control" ? "Cambiar una ventana de tu computadora"
            : tool === "desktop_clipboard" ? "Usar el portapapeles de tu computadora" : "Mirar el escritorio de tu computadora";
        return { action, target: str(a.title) || str(a.window), label: "Ventana" };
      }
      return { action: "Usar la herramienta " + tool, target: str(a.command) || str(a.file_path) || str(a.path) || str(a.url), label: "Detalle" };
    }

    /**
     * Traduce el motivo técnico a una frase. El formato `regla: <patrón>` lo produce
     * dsh-permission-rules para sus reglas `ask` (y lo usan otras pruebas: no se cambia allá).
     */
    function readableReason(reason) {
      if (typeof reason !== "string" || !reason.trim()) return undefined;
      const text = reason.trim();
      const m = /^regla: (.+?)( \(de \.claude\/settings\.json del proyecto\))?$/u.exec(text);
      if (!m) return text;
      return (m[2] ? "Una regla de .claude/settings.json del proyecto" : "Una regla de tus permisos") + " pide confirmar esto (patrón «" + m[1] + "»).";
    }

    /** Motivo con la forma de una regla de dsh-permission-rules (`regla: <patrón>`). */
    function isAskRuleReason(reason) {
      return typeof reason === "string" && /^regla: \S/u.test(reason.trim());
    }

    /**
     * «Permitir siempre»: crea la regla y solo entonces responde allowed-once.
     * Si la regla falla, la aprobación sigue pendiente.
     * execute(line) debe resolver con { ok, error? } o lanzar.
     */
    async function approveAlways({ rule, execute, answer }) {
      if (!rule || !rule.ok) throw new Error(rule && rule.reason ? rule.reason : "Regla no disponible.");
      const outcome = await execute(rule.line);
      if (!outcome || outcome.ok !== true) {
        throw new Error(outcome && outcome.error ? outcome.error : "No se pudo crear la regla.");
      }
      await answer("allowed-once");
    }

    /** Texto que recibe el modelo cuando la persona rechaza con un motivo. */
    function rejectionMessage(toolName, target, why) {
      const what = target ? "«" + String(target).slice(0, 200) + "» (" + toolName + ")" : "la llamada a " + toolName;
      return "Rechacé " + what + ". Motivo: " + why.trim();
    }

    /**
     * «Rechazar con motivo»: primero manda el motivo al chat como mensaje de la persona
     * (steer; si el host no lo admite, a la cola) y solo entonces responde `rejected`.
     * Si el motivo no se pudo admitir, no rechaza y quien llama muestra el error.
     */
    async function rejectWithReason({ why, answer, send }) {
      const text = typeof why === "string" ? why.trim() : "";
      if (!text) throw new Error("Escribe el motivo o usa «Rechazar».");
      let outcome;
      try {
        outcome = await send(text);
      } catch (_) {
        outcome = undefined;
      }
      if (!outcome || outcome.ok !== true) {
        throw new Error("No se pudo enviar tu motivo al chat; la aprobación sigue pendiente. Reintenta o pulsa «Rechazar».");
      }
      await answer("rejected");
      return { delivered: true };
    }

    function isApproval(pending) {
      return Boolean(pending) && pending.kind === "approval" && typeof pending.answer === "function";
    }

    /**
     * Tecla de la tarjeta: Enter permite una vez y Esc rechaza, con los mismos
     * resguardos que el panel oficial (campos de texto, modificadores, IME, repetición).
     * Devuelve "allowed-once", "rejected" o undefined.
     */
    function keyOutcome(event) {
      if (!event || event.defaultPrevented) return undefined;
      if (event.key !== "Enter" && event.key !== "Escape") return undefined;
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return undefined;
      if (event.repeat || event.isComposing || event.keyCode === 229) return undefined;
      const el = event.target;
      const closest = (sel) => (el && typeof el.closest === "function" ? el.closest(sel) : null);
      if (closest("input, textarea, select, [contenteditable=\"true\"], [contenteditable=\"\"]") !== null) return undefined;
      if (event.key === "Enter" && closest("button, a[href], [role=\"button\"]") !== null) return undefined;
      return event.key === "Enter" ? "allowed-once" : "rejected";
    }

    /** Ctrl+Shift+Enter y Ctrl+Shift+Backspace responden desde cualquier parte: nadie los escribe sin querer. */
    function chordOutcome(event) {
      if (!event || event.defaultPrevented || event.repeat || event.isComposing) return undefined;
      if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return undefined;
      return event.key === "Enter" ? "allowed-once" : event.key === "Backspace" ? "rejected" : undefined;
    }

    /** Estado de un chat según la proyección `permissions` del host: full | auto | otro. */
    function accessKind(selection) {
      const value = selection && typeof selection.currentValue === "string" ? selection.currentValue : undefined;
      if (value === FULL_ACCESS) return "full";
      if (value === AUTO_REVIEW) return "auto";
      return undefined;
    }

    /** Subchats (en cualquier nivel) de `sessionId` que esperan una aprobación. */
    function pendingChildApprovals(sessionId, byId, status) {
      if (!sessionId || !byId || !status || typeof status.forEach !== "function") return [];
      const parentOf = (row) => typeof row?.parentId === "string" ? row.parentId
        : typeof row?.parentSessionId === "string" ? row.parentSessionId : null;
      const descends = (id) => {
        const seen = new Set();
        let cursor = byId[id];
        while (cursor && parentOf(cursor) && !seen.has(parentOf(cursor))) {
          const parent = parentOf(cursor);
          if (parent === sessionId) return true;
          seen.add(parent);
          cursor = byId[parent];
        }
        return false;
      };
      const found = [];
      status.forEach((entry, id) => {
        const pending = entry && entry.pendingInteraction;
        if (id !== sessionId && pending && pending.kind === "approval" && descends(id)) found.push({ sessionId: id, toolName: pending.toolName });
      });
      return found;
    }

    // Preferencia de la banda de acceso total: al cerrarla con «✕» se quita de la
    // pantalla y se recuerda en el navegador.
    const BAND_COLLAPSED_KEY = "dsh-approval-always/band-collapsed";

    function bandStore(store) {
      if (store) return store;
      try {
        return typeof window !== "undefined" && window.localStorage ? window.localStorage : undefined;
      } catch (_) {
        return undefined;
      }
    }

    function readBandCollapsed(store) {
      const s = bandStore(store);
      if (!s || typeof s.getItem !== "function") return false;
      try {
        return s.getItem(BAND_COLLAPSED_KEY) === "1";
      } catch (_) {
        return false;
      }
    }

    function writeBandCollapsed(value, store) {
      const s = bandStore(store);
      if (!s || typeof s.setItem !== "function") return false;
      try {
        s.setItem(BAND_COLLAPSED_KEY, value ? "1" : "0");
        return true;
      } catch (_) {
        return false;
      }
    }

    const STYLE_ID = "dsh-approval-always-style";
    // Tokens del tema de dsh-cldesh-ui (--cldesh-*) con respaldo en los del host.
    const CSS = [
      ".daa-root{padding:8px calc(var(--dsh-composer-side-clearance,0px) + 16px) 12px;display:flex;flex-direction:column;align-items:center;outline:none}",
      ".daa-card{width:100%;max-width:var(--dsh-chat-content-width,748px);border:1px solid var(--dsw-alias-state-warn-secondary);background:var(--dsw-specific-input-major);box-shadow:var(--dsw-shadow-lv2);border-radius:20px;overflow:hidden;box-sizing:border-box}",
      ".daa-root,.daa-band{--daa-ring:var(--cldesh-focus,#1F6B42)}",
      "body[data-ds-dark-theme] .daa-root,body[data-ds-dark-theme] .daa-band{--daa-ring:var(--cldesh-focus,#62BE8A)}",
      // Anillo sólido: el halo translúcido de antes no llegaba a 3:1 sobre la tarjeta.
      ".daa-root:focus-visible .daa-card{box-shadow:0 0 0 2px var(--daa-ring)}",
      ".daa-strip{display:flex;align-items:center;gap:8px;padding:10px 16px;font-size:13px;line-height:18px;background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-label-primary)}",
      ".daa-strip-text{flex:1;min-width:0}",
      ".daa-origin{font-size:12px;color:var(--dsw-alias-label-secondary)}",
      ".daa-dot{flex:none;width:8px;height:8px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-warn-primary)}",
      ".daa-spinner{flex:none;display:inline-block;width:15px;height:15px;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards}",
      // Con movimiento reducido queda quieto y visible: el anillo y su hueco se leen igual.
      "@media (prefers-reduced-motion:reduce){.daa-spinner{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}}",
      ".daa-body{display:flex;flex-direction:column;gap:8px;padding:12px 16px 0;max-height:var(--dsh-composer-text-max-height,240px);overflow-y:auto;box-sizing:border-box;outline:none}",
      ".daa-body:focus-visible{box-shadow:inset 0 0 0 2px var(--daa-ring)}",
      ".daa-headline{font-size:15px;font-weight:500;line-height:24px;color:var(--dsw-alias-label-primary);overflow-wrap:anywhere}",
      ".daa-reason{font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}",
      ".daa-target{display:flex;flex-direction:column;gap:2px}",
      ".daa-target-label{font-size:12px;line-height:16px;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary))}",
      ".daa-command{font-family:var(--cldesh-mono,var(--ds-font-family-code,monospace));font-size:13px;line-height:20px;word-break:break-all;white-space:pre-wrap;color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-module-platform,transparent);border-radius:8px;padding:6px 8px}",
      ".daa-note{font-size:12px;line-height:18px;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));overflow-wrap:anywhere}",
      ".daa-note code{font-family:var(--cldesh-mono,monospace);word-break:break-all}",
      ".daa-error{font-size:13px;line-height:18px;color:var(--cldesh-error,var(--dsw-alias-state-error-primary))}",
      ".daa-why{display:flex;flex-direction:column;gap:6px}",
      ".daa-why label{font-size:13px;color:var(--dsw-alias-label-primary)}",
      ".daa-why textarea{font:inherit;font-size:14px;line-height:20px;min-height:64px;resize:vertical;padding:8px 10px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2,#0000001f);background:transparent;color:var(--dsw-alias-label-primary);box-sizing:border-box;width:100%}",
      ".daa-why textarea:focus-visible{outline:2px solid var(--daa-ring);outline-offset:1px}",
      ".daa-why-foot{display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--cldesh-muted,var(--dsw-alias-label-secondary))}",
      ".daa-why-count{font-variant-numeric:tabular-nums}",
      ".daa-why-count[data-near]{color:var(--cldesh-warn,#9A6412);font-weight:600}",
      ".daa-actions{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;padding:14px 16px}",
      ".daa-btn{font:inherit;font-size:14px;line-height:20px;min-height:36px;padding:7px 14px;border-radius:10px;cursor:pointer;border:1px solid var(--dsw-alias-border-l2,#0000001f);background:transparent;color:var(--dsw-alias-label-primary);display:inline-flex;align-items:center;justify-content:center;gap:6px}",
      ".daa-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}",
      ".daa-btn:disabled{opacity:.5;cursor:not-allowed}",
      ".daa-btn:focus-visible{outline:2px solid var(--daa-ring);outline-offset:2px}",
      ".daa-primary{background:var(--cldesh-accent-solid,#1F6B42);border-color:transparent;color:#fff}",
      ".daa-primary:hover:not(:disabled){background:var(--cldesh-accent-solid,#1F6B42);filter:brightness(1.08)}",
      ".daa-reject:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--cldesh-error,var(--dsw-alias-state-error-primary));border-color:transparent}",
      ".daa-kbd{font-family:var(--cldesh-mono,monospace);font-size:11px;line-height:14px;padding:0 4px;border-radius:4px;border:1px solid currentColor;opacity:.9}",
      // Banda de acceso total (conversation.input.dock).
      ".daa-band{box-sizing:border-box;width:100%;max-width:var(--dsh-chat-content-width,748px);margin:0 auto 8px;display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px;padding:8px 12px;border-radius:12px;border:1px solid var(--dsw-alias-state-warn-secondary);background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-label-primary);font-size:13px;line-height:18px}",
      ".daa-band-text{flex:1 1 260px;min-width:0;display:flex;flex-direction:column;gap:2px}",
      ".daa-band-title{font-weight:600;color:var(--dsw-alias-label-primary)}",
      ".daa-band-detail{color:var(--dsw-alias-label-secondary);overflow-wrap:anywhere}",
      ".daa-band .daa-btn{font-size:13px;background:var(--dsw-specific-input-major,transparent)}",
      ".daa-band-toggle{flex:none;min-width:36px;padding:7px 10px}",
      ".daa-band-toggle span{font-size:15px;line-height:1}",
      "@media (max-width:560px){.daa-actions{flex-direction:column-reverse;align-items:stretch}.daa-btn{min-height:44px;width:100%}.daa-kbd{display:none}.daa-band .daa-btn{width:auto}.daa-band .daa-band-toggle{flex:none;min-width:44px;min-height:44px}}",
      "@media (pointer:coarse){.daa-btn{min-height:44px}}"
    ].join("");

    function ensureStyle() {
      if (typeof document === "undefined" || !document.head) return;
      if (document.getElementById && document.getElementById(STYLE_ID)) return;
      const tag = document.createElement("style");
      tag.id = STYLE_ID;
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    function noHook() {
      return undefined;
    }
    // Sin React real (pruebas): ref y efecto inertes. En el cliente siempre existen.
    const useRef = (v) => (typeof React.useRef === "function" ? React.useRef(v) : { current: v });
    const useEffect = (fn, deps) => (typeof React.useEffect === "function" ? React.useEffect(fn, deps) : undefined);

    // Slot hijo propio: las declaraciones son globales (`conversation.approval.detail` ya es de
    // dsh-client-ui-approval) y `renderSlot` solo pinta claves de la propia entrada (SlotOwnershipError).
    const DETAIL_SLOT = "conversation.approval.detail.always";

    // Mismo criterio que commandOf() de dsh-client-ui-chat/ApprovalCommand.
    function commandOf(args) {
      return args && typeof args.command === "string" ? args.command : undefined;
    }

    function argsFor(useChat, callId) {
      return useChat((snapshot) => {
        if (callId === undefined || !snapshot || !snapshot.nodes) return undefined;
        for (const node of snapshot.nodes.values()) {
          const root = node.kind === "tool-call" ? node.data.root : undefined;
          if (root !== undefined && root.callId === callId && !("kind" in root)) return root.argsRaw;
        }
        return undefined;
      });
    }

    function makeApprovalDetail() {
      return function ApprovalAlwaysDetail(props) {
        const useChat = typeof props.useChat === "function" ? props.useChat : noHook;
        const command = commandOf(parseArgs(argsFor(useChat, props.callId)));
        return command === undefined ? null : command;
      };
    }

    function makePanel(deps) {
      return function ApprovalAlwaysPanel(props) {
        const approval = props.matched;
        // Siempre la misma cantidad de hooks: los ausentes se sustituyen por stubs.
        const useChat = typeof props.useChat === "function" ? props.useChat : noHook;
        const useSessions = typeof props.useSessions === "function" ? props.useSessions : noHook;
        const callId = approval.callId;
        // Argumentos de la llamada correlacionada (nodo tool-call del chat), como hace
        // ApprovalCommand en dsh-client-ui-chat.
        const argsRaw = argsFor(useChat, callId);
        const info = useSessions((s) => (approval.sessionId === undefined || !s || !s.byId ? undefined : s.byId[approval.sessionId]));
        const cwd = info ? info.cwd : undefined;
        const fromSubagent = Boolean(info && (info.origin === "subagent" || info.parentSessionId || info.parentId));
        const [busy, setBusy] = React.useState(false);
        const [error, setError] = React.useState(null);
        const [asking, setAsking] = React.useState(false);
        const [why, setWhy] = React.useState("");
        // Una sola respuesta por solicitud aunque lleguen dos clics o Enter repetido.
        const waiting = useRef(false);
        const rootRef = useRef(null);
        const whyRef = useRef(null);
        // Sin foco automático: la tarjeta se alcanza con Tab y su Enter solo funciona cuando el foco
        // ya está dentro. Antes, al aparecer se llevaba el foco y el Enter con el que la persona iba a
        // enviar su mensaje aprobaba un comando que no había leído.
        useEffect(() => {
          const el = whyRef.current;
          if (asking && el && typeof el.focus === "function") el.focus();
        }, [asking]);

        const args = parseArgs(argsRaw);
        // Si la pregunta la hace una regla `ask`, un allow nunca la saltearía (ask gana sobre allow):
        // ofrecer «Permitir siempre» sería prometer algo que no pasa.
        const rule = isAskRuleReason(approval.reason)
          ? { ok: false, reason: "esta pregunta la hace una regla /ask, que gana sobre cualquier /allow. Para dejar de preguntar, quítala con /rules y /unrule." }
          : computeAllowRule(approval.toolName, args, cwd);
        const request = describeRequest(approval.toolName, args);
        const reasonText = readableReason(approval.displayReason !== undefined && typeof deps.resolveReason === "function" ? deps.resolveReason(approval.displayReason) : approval.reason);
        const detail = callId === undefined || typeof props.renderSlot !== "function"
          ? null
          : props.renderSlot(DETAIL_SLOT, { callId });
        const answerable = approval.answerable !== false;

        const start = () => {
          if (waiting.current || !answerable) return false;
          waiting.current = true;
          setBusy(true);
          setError(null);
          return true;
        };
        const fail = (e) => {
          waiting.current = false;
          setBusy(false);
          setError(e && e.message ? e.message : String(e));
        };
        const respond = (outcome) => {
          if (!start()) return;
          Promise.resolve().then(() => approval.answer(outcome)).catch(fail);
        };
        const onAlways = () => {
          if (!rule.ok || !start()) return;
          approveAlways({
            rule,
            execute: (line) => deps.execute(approval.sessionId, line),
            answer: (outcome) => approval.answer(outcome)
          }).catch(fail);
        };
        const onRejectWhy = () => {
          if (!why.trim()) { setError("Escribe el motivo o usa «Rechazar»."); return; }
          if (!start()) return;
          rejectWithReason({
            why,
            answer: (outcome) => approval.answer(outcome),
            send: (text) => deps.send(approval.sessionId, rejectionMessage(approval.toolName, request.target, text))
          }).catch(fail);
        };
        useEffect(() => {
          if (busy || asking || typeof document === "undefined" || typeof document.addEventListener !== "function") return undefined;
          const onChord = (event) => {
            const outcome = chordOutcome(event);
            // Con varias tarjetas a la vista responde solo la primera.
            if (outcome === undefined || document.querySelector("[data-approval-always]") !== rootRef.current) return;
            event.preventDefault();
            event.stopPropagation();
            respond(outcome);
          };
          document.addEventListener("keydown", onChord, true);
          return () => document.removeEventListener("keydown", onChord, true);
        }, [busy, asking]);
        const onKeyDown = (event) => {
          if (busy) return;
          if (asking && event.key === "Escape" && !event.shiftKey) {
            event.preventDefault();
            event.stopPropagation();
            setAsking(false);
            setError(null);
            return;
          }
          const outcome = keyOutcome(event);
          if (outcome === undefined) return;
          event.preventDefault();
          event.stopPropagation();
          respond(outcome);
        };
        const onWhyKey = (event) => {
          if (event.key === "Enter" && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
            event.preventDefault();
            event.stopPropagation();
            onRejectWhy();
          }
        };

        const btn = (label, className, onClick, disabled, title, kbd) =>
          h("button", { type: "button", className: "daa-btn " + className, disabled, onClick, title, "aria-keyshortcuts": kbd === "Esc" ? "Escape Control+Shift+Backspace" : kbd === "Enter" ? "Enter Control+Shift+Enter" : undefined },
            label, kbd ? h("span", { className: "daa-kbd", "aria-hidden": "true" }, kbd) : null);

        const targetText = request.target !== undefined ? request.target : detail;
        const actions = asking
          ? [
              btn("Volver", "", () => { setAsking(false); setError(null); }, busy, "Volver a las opciones (Esc)"),
              btn("Rechazar y enviar el motivo", "daa-primary", onRejectWhy, busy || !why.trim(), "El modelo recibe la negativa y tu motivo")
            ]
          : [
              btn("Rechazar", "daa-reject", () => respond("rejected"), busy, "Rechazar esta llamada (Esc con el foco aquí, o Ctrl+Shift+Backspace)", "Esc"),
              btn("Rechazar con motivo", "", () => { setAsking(true); setError(null); }, busy, "Rechazar y explicarle al modelo por qué"),
              btn("Permitir siempre", "", onAlways, busy || !rule.ok, rule.ok ? "Guarda la regla " + rule.line + " para todos los chats" : rule.reason),
              btn("Permitir una vez", "daa-primary", () => respond("allowed-once"), busy, "Permitir solo esta llamada (Enter con el foco aquí, o Ctrl+Shift+Enter)", "Enter")
            ];

        return h("div", {
          className: "daa-root", "data-approval-key": approval.key, "data-approval-always": "",
          tabIndex: -1, ref: rootRef, onKeyDown, "aria-busy": busy ? "true" : "false",
          role: "region", "aria-label": "Aprobación pendiente"
        },
          h("div", { className: "daa-card" },
            h("div", { className: "daa-strip" },
              busy ? h("span", { className: "daa-spinner", role: "status", "aria-label": "Enviando la respuesta" }) : h("span", { className: "daa-dot", "aria-hidden": "true" }),
              h("span", { className: "daa-strip-text" }, busy ? "Enviando la respuesta" : "Esperando tu aprobación"),
              fromSubagent ? h("span", { className: "daa-origin" }, "Lo pide un subagente") : null
            ),
            h("div", { className: "daa-body", "data-approval-scroll": "", tabIndex: 0, role: "group", "aria-label": "Detalle de la aprobación" },
              h("div", { className: "daa-headline" }, request.action + " (" + approval.toolName + ")"),
              reasonText ? h("div", { className: "daa-reason" }, reasonText) : null,
              targetText !== null && targetText !== undefined
                ? h("div", { className: "daa-target" },
                    h("span", { className: "daa-target-label" }, request.label),
                    h("div", { className: "daa-command" }, targetText))
                : null,
              asking
                ? h("div", { className: "daa-why" },
                    h("label", { htmlFor: "daa-why-" + approval.key }, "¿Por qué la rechazas? El modelo lo recibe como mensaje tuyo."),
                    h("textarea", {
                      id: "daa-why-" + approval.key, ref: whyRef, value: why, disabled: busy, maxLength: WHY_MAX,
                      placeholder: "Por ejemplo: no toques la rama main, trabaja en una copia.",
                      "aria-describedby": "daa-why-count-" + approval.key,
                      onChange: (e) => setWhy(e && e.target ? e.target.value : ""), onKeyDown: onWhyKey
                    }),
                    // Cuánto queda del tope (2000): a partir del 90 % se avisa en tono de alerta.
                    h("div", { className: "daa-why-foot" },
                      h("span", null, "Enter envía · Mayús+Enter salto de línea"),
                      h("span", { id: "daa-why-count-" + approval.key, className: "daa-why-count", "data-near": why.length >= WHY_MAX * 0.9 ? "" : undefined }, why.length + " / " + WHY_MAX)))
                : rule.ok
                  ? h("div", { className: "daa-note" }, "«Permitir siempre» guarda la regla ", h("code", null, rule.line), " para todos los chats. Se quita con /rules y /unrule.")
                  : h("div", { className: "daa-note" }, "«Permitir siempre» no está disponible: " + rule.reason),
              error ? h("div", { className: "daa-error", role: "alert" }, error) : null
            ),
            h("div", { className: "daa-actions" }, ...actions)
          )
        );
      };
    }

    /**
     * Aviso sobre el composer mientras el chat está en acceso total (o en
     * revisión automática, que tampoco aísla). Se puede quitar de la pantalla con «✕»
     * o volver a «Escritura en el espacio de trabajo» con `/permission`.
     */
    function makeAccessBand(deps) {
      return function FullAccessBand(props) {
        const useProjection = typeof props.useProjection === "function" ? props.useProjection : noHook;
        const kind = accessKind(useProjection("permissions"));
        // Valor directo (no inicializador): el React de las pruebas no ejecuta funciones.
        const [collapsed, setCollapsed] = React.useState(readBandCollapsed());
        const [busy, setBusy] = React.useState(false);
        const [error, setError] = React.useState(null);
        const [defaultFull, setDefaultFull] = React.useState(false);
        const waiting = useRef(false);
        useEffect(() => {
          if (kind === undefined || collapsed || typeof deps.catalog !== "function") return undefined;
          let live = true;
          Promise.resolve().then(() => deps.catalog()).then((c) => { if (live) setDefaultFull(Boolean(c && c.defaultPreset === FULL_ACCESS)); }, () => {});
          return () => { live = false; };
        }, [kind, collapsed]);
        if (kind === undefined || collapsed) return null;
        const restore = () => {
          if (busy || waiting.current) return;
          waiting.current = true;
          setBusy(true);
          setError(null);
          Promise.resolve().then(() => deps.command(props.sessionId, "/permission " + SAFE_PRESET)).then((outcome) => {
            waiting.current = false;
            setBusy(false);
            if (!outcome || outcome.ok !== true) setError(outcome && outcome.error ? outcome.error : "No se pudo cambiar el modo.");
          }, (e) => { waiting.current = false; setBusy(false); setError(e && e.message ? e.message : String(e)); });
        };
        const title = kind === "full" ? "Acceso total en este chat" : "Revisión automática en este chat";
        const detail = (kind === "full"
          ? "Los comandos corren sin aislamiento y sin pedir aprobación."
          : "Los comandos corren sin aislamiento; un modelo revisa cada llamada antes de ejecutarla.")
          + " Tus reglas /deny siguen bloqueando y las /ask se rechazan sin preguntar. Usar tu mouse, tu teclado o tus ventanas siempre te pregunta."
          + (defaultFull ? " Los chats nuevos también empiezan así (Ajustes, General, Permisos)." : "");
        const dismiss = () => {
          writeBandCollapsed(true);
          setCollapsed(true);
        };
        return h("div", {
          className: "daa-band", role: "status", "data-full-access-band": kind
        },
          h("span", { className: "daa-dot", "aria-hidden": "true" }),
          h("div", { className: "daa-band-text" },
            h("span", { className: "daa-band-title" }, title),
            h("span", { className: "daa-band-detail" }, detail),
            error ? h("span", { className: "daa-error", role: "alert" }, error) : null
          ),
          h("button", {
            type: "button", className: "daa-btn", disabled: busy, onClick: restore, "aria-busy": busy ? "true" : "false"
          },
            busy ? h("span", { className: "daa-spinner", "aria-hidden": "true" }) : null,
            busy ? "Cambiando el modo" : "Volver a escritura en el espacio de trabajo"),
          h("button", {
            type: "button", className: "daa-btn daa-band-toggle", onClick: dismiss,
            "aria-label": "Quitar el aviso de acceso total",
            title: "Quitar este aviso de la pantalla"
          }, h("span", { "aria-hidden": "true" }, "✕"))
        );
      };
    }

    /** Aviso en el chat padre cuando un subagente espera una aprobación en su propio subchat. */
    function makeChildBand(deps) {
      return function ChildApprovalBand(props) {
        const useSessions = typeof props.useSessions === "function" ? props.useSessions : noHook;
        const useSessionStatus = typeof props.useSessionStatus === "function" ? props.useSessionStatus : noHook;
        const byId = useSessions((s) => (s && s.byId ? s.byId : undefined));
        const status = useSessionStatus((s) => s);
        const pending = pendingChildApprovals(props.sessionId, byId, status);
        if (!pending.length) return null;
        const first = pending[0];
        const more = pending.length > 1 ? " (y " + (pending.length - 1) + " más)" : "";
        return h("div", { className: "daa-band", role: "status", "data-child-approval": first.sessionId },
          h("span", { className: "daa-dot", "aria-hidden": "true" }),
          h("div", { className: "daa-band-text" },
            h("span", { className: "daa-band-title" }, "Un subagente espera tu aprobación" + more),
            h("span", { className: "daa-band-detail" }, "Pide usar " + (first.toolName || "una herramienta") + ". Hasta que respondas, ese subagente queda en pausa.")
          ),
          h("button", { type: "button", className: "daa-btn", onClick: () => deps.open(first.sessionId) }, "Abrir el subagente")
        );
      };
    }

    function apply(ctx) {
      ensureStyle();
      const svc = (name) => {
        try {
          return typeof ctx.get === "function" ? ctx.get(name) : undefined;
        } catch (_) {
          return undefined;
        }
      };
      const sessionsOf = () => {
        try {
          return ctx.sessions || svc("sessions");
        } catch (_) {
          return svc("sessions");
        }
      };
      const liveSession = (sessionId) => {
        const sessions = sessionsOf();
        try {
          const binding = sessions && sessions.binding ? sessions.binding(sessionId) : undefined;
          return binding ? binding.session : undefined;
        } catch (_) {
          return undefined;
        }
      };
      const execute = async (sessionId, line) => {
        // remote.commands.execute devuelve el resultado del manejador (kind success|error);
        // session.command solo informa de la admisión, por eso se prefiere la primera.
        // En 0.2.x leer `ctx.remote.commands` sin declararlo en `inject` lanza
        // «cannot get property "remote.commands" without inject»: por eso va en `inject` y,
        // por si otro host no lo trae, la lectura queda protegida y cae a session.command.
        let remote;
        try {
          remote = ctx.remote;
        } catch (_) {
          remote = undefined;
        }
        if (!remote) remote = svc("remote");
        let commands;
        try {
          commands = remote && remote.commands;
        } catch (_) {
          commands = undefined;
        }
        if (commands && typeof commands.execute === "function") {
          const result = await commands.execute(sessionId, line, []);
          if (!result || result.ok === false) return { ok: false, error: result && result.error ? result.error.message : "fallo al ejecutar " + line };
          const value = result.value;
          if (value === undefined) return { ok: false, error: "el host no ofrece " + line.split(" ")[0] + " (¿falta el plugin que lo registra?)" };
          if (value && value.kind === "error") return { ok: false, error: value.text || "el host rechazó " + line.split(" ")[0] };
          return { ok: true };
        }
        const session = liveSession(sessionId);
        if (!session || typeof session.command !== "function") return { ok: false, error: "sesión no disponible" };
        const result = await session.command(line);
        if (!result || !result.ok) return { ok: false, error: result && result.error ? result.error.message : "fallo al ejecutar " + line };
        if (result.value && result.value.matched === false) return { ok: false, error: "el host no ofrece " + line.split(" ")[0] };
        return { ok: true };
      };
      const send = async (sessionId, text) => {
        const session = liveSession(sessionId);
        if (!session || typeof session.prompt !== "function") return { ok: false };
        const content = [{ type: "text", text }];
        let result = await session.prompt(content, "steer");
        if (!result || !result.ok) result = await session.prompt(content, "queue");
        return { ok: Boolean(result && result.ok) };
      };
      // Catálogo de presets (para saber si los chats nuevos también arrancan en acceso total).
      // Opcional: sin dsh-permission-presets la banda funciona igual, sin esa frase.
      let presetsRemote;
      let catalogInFlight;
      if (typeof ctx.inject === "function") {
        try {
          ctx.inject(["remote.permissionPresets"], (pctx) => {
            // El callback corre cuando el servicio está disponible: si el proxy lanza, la banda sigue.
            try {
              const presets = pctx.remote.permissionPresets;
              presetsRemote = presets;
              if (typeof pctx.effect === "function") pctx.effect(() => () => { if (presetsRemote === presets) presetsRemote = undefined; });
            } catch (_) {
              presetsRemote = undefined;
            }
          });
        } catch (_) { /* sin presets */ }
      }
      const catalog = async () => {
        const presets = presetsRemote;
        if (!presets || typeof presets.catalog !== "function") return undefined;
        if (catalogInFlight) return catalogInFlight;
        const pending = Promise.resolve().then(() => presets.catalog()).then(
          (result) => (result && result.ok === true ? result.value : result && result.ok === false ? undefined : result),
          () => undefined
        );
        catalogInFlight = pending;
        pending.then(
          () => { if (catalogInFlight === pending) catalogInFlight = undefined; },
          () => { if (catalogInFlight === pending) catalogInFlight = undefined; }
        );
        return pending;
      };
      const open = (sessionId) => {
        const sessions = sessionsOf();
        if (!sessions || typeof sessionId !== "string" || !sessionId) return;
        if (typeof sessions.openSubagent === "function") {
          let address;
          try {
            if (typeof sessions.subagentAddress === "function") address = sessions.subagentAddress(sessionId);
          } catch (_) { address = undefined; }
          if (!address) {
            try {
              const snap = sessions.list && typeof sessions.list.getSnapshot === "function" ? sessions.list.getSnapshot() : undefined;
              const groups = snap && snap.subagentsByParent && typeof snap.subagentsByParent === "object" ? Object.entries(snap.subagentsByParent) : [];
              for (const [parentSessionId, group] of groups) {
                const entry = Array.isArray(group?.entries) ? group.entries.find((e) => e && e.kind === "child" && e.id === sessionId) : undefined;
                if (entry) {
                  address = { parentSessionId, childSessionId: sessionId, mode: entry.mode === "continuable" ? "continuable" : "one-shot" };
                  break;
                }
              }
            } catch (_) { address = undefined; }
          }
          if (address) {
            sessions.openSubagent(address);
            return;
          }
        }
        const ui = svc("uiWorkspace");
        if (ui && typeof ui.openSession === "function") {
          ui.openSession(sessionId);
          return;
        }
        if (typeof sessions.open === "function") sessions.open(sessionId);
      };
      const resolveReason = (reason) => {
        const locale = svc("locale");
        try { return locale && typeof locale.resolveText === "function" ? locale.resolveText(reason) : undefined; } catch (_) { return undefined; }
      };
      const Panel = makePanel({ execute, send, resolveReason });
      // Prioridad menor que la del panel original (1): en los slots que sombrean gana el número más bajo.
      // `children` declara SOLO el slot propio (DETAIL_SLOT); el nombre oficial lo declara el paquete
      // oficial y repetirlo aquí rompía el arranque del cliente.
      ctx.slots.inject("conversation.composer", () => ctx.slots.register({
        name: "conversation.composer",
        priority: 0,
        select: ({ pendingInteraction }) => (isApproval(pendingInteraction) ? pendingInteraction : null),
        children: { [DETAIL_SLOT]: { kind: "single", scope: "session" } }
      }, Panel));
      // La entrada del detalle se registra cuando la declaración de arriba está comprometida
      // (inject corre el callback dentro del register que declara el slot).
      ctx.slots.inject(DETAIL_SLOT, () => ctx.slots.register({ name: DETAIL_SLOT }, makeApprovalDetail()));
      // Bandas sobre el composer (lista, ids propios: no reemplazan entradas del host).
      ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
        name: "conversation.input.dock", id: "dsh-full-access", order: -20, label: "Acceso total"
      }, makeAccessBand({ command: execute, catalog })));
      ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({
        name: "conversation.input.dock", id: "dsh-child-approval", order: -19, label: "Aprobación de un subagente"
      }, makeChildBand({ open })));
    }

    const inject = ["slots", "sessions", "remote", "remote.commands"];
    exports.apply = apply;
    exports.inject = inject;
    exports.parseArgs = parseArgs;
    exports.commandOf = commandOf;
    exports.computeAllowRule = computeAllowRule;
    exports.describeRequest = describeRequest;
    exports.readableReason = readableReason;
    exports.isAskRuleReason = isAskRuleReason;
    exports.approveAlways = approveAlways;
    exports.rejectWithReason = rejectWithReason;
    exports.rejectionMessage = rejectionMessage;
    exports.keyOutcome = keyOutcome;
    exports.chordOutcome = chordOutcome;
    exports.accessKind = accessKind;
    exports.pendingChildApprovals = pendingChildApprovals;
    exports.isApproval = isApproval;
    exports.DETAIL_SLOT = DETAIL_SLOT;
    exports.makeApprovalDetail = makeApprovalDetail;
    exports.makePanel = makePanel;
    exports.makeAccessBand = makeAccessBand;
    exports.makeChildBand = makeChildBand;
    exports.readBandCollapsed = readBandCollapsed;
    exports.writeBandCollapsed = writeBandCollapsed;
    exports.BAND_COLLAPSED_KEY = BAND_COLLAPSED_KEY;
    return module.exports;
  }
});
