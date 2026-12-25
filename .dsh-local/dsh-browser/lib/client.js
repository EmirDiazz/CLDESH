window.__ModuleLoader__.load({
  id: "dsh-browser",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const h = React.createElement;

    // Un solo «Navegador» en la barra derecha: el Chrome real (ventana de agente de BrowserSkill) que
    // comparten la persona y el agente. Reemplaza a las pestañas «Browser» (iframe de better-sidebar,
    // que la mayoría de los sitios no deja incrustar y el agente no ve) y «Browser Skill» (solo
    // capturas, sin navegar). La vista es la captura en vivo del plugin; clic, rueda y teclado se
    // reenvían a la página por /api/dsh-browser/control.

    const TAB_KIND = "dsh-browser";
    const TAB_ID = "dsh-browser/navegador";
    const TAB_TITLE = "Navegador de CLDESH";
    const LEGACY_KIND = "browserskill-observation";
    const LEGACY_ID = "dsh-browser/browser-skill";
    // Claves de cuerpo de las pestañas viejas: la de better-sidebar (`nativeId('browser')`), la de
    // BrowserSkill y el tipo de respaldo. En un slot con clave gana la prioridad más baja.
    const ALIAS_TAB_IDS = ["dsh-better-sidebar:browser", "@wxg-prc-cpg/browser-skill-dsh-plugin/observation", LEGACY_ID];
    const ALIAS_PRIORITY = -100;
    const REQUESTS_KEY = "dsh-browser:handled-requests";
    const AUTO_OPENED_KEY = "dsh-browser:auto-opened:v1";
    const FLOAT_PREF_KEY = "dsh-browser:float-pref:v1";
    const FOLDERS_KEY = "dsh-browser:folders:v1";
    // Servidores que la persona ya abrió u ocultó desde la tarjeta del composer («conversación url»).
    const SERVERS_HIDDEN_KEY = "dsh-browser:servers-hidden";
    const BODY_SLOT = "sidebar.right.pane.tab";
    const TITLE_SLOT = "sidebar.right.pane.tab.title";
    const CONTROL_PATH = "/api/dsh-browser/control";
    const STREAM_URL = "/api/dsh-browser/stream";
    const LIVE_SOCKET_URL = "/api/dsh-browser/live";
    const VIEW_MODE_KEY = "dsh-browser:view-mode";
    // Vista en vivo: ancho mínimo de la página (más angosto, se dibuja a 320 y se achica), ancho de la
    // vista de escritorio, cada cuánto sale un movimiento del puntero y espera al cambiar de tamaño.
    const LIVE = Object.freeze({ minWidth: 320, desktopWidth: 1280, phoneWidth: 390, maxHeight: 2000, maxDpr: 2, moveMs: 33, wheelMs: 16, resizeMs: 120, batch: 64 });
    const EVENTS_URL = "/bsk-observation/events";
    const INTERRUPT_URL = "/bsk-observation/interrupt";
    const THUMBNAIL_URL = "/bsk-observation/thumbnail/";
    const HIDDEN_GUIDE_KINDS = ["browser", "browserskill-observation"];
    const TEXT_FLUSH_MS = 350;
    const USER_ECHO_MS = 2000;
    const NAVIGATING_METHODS = new Set(["navigate", "history", "click", "key", "text"]);
    const WHEEL_FLUSH_MS = 140;
    const RECONNECT_MS = [1000, 2000, 5000, 10000];

    const ACTION_TEXT = {
      idle: "inactivo",
      starting: "abriendo",
      stopping: "cerrando",
      navigating: "navegando",
      "navigating back": "volviendo",
      "navigating forward": "avanzando",
      reloading: "recargando",
      snapshotting: "leyendo la página",
      observing: "leyendo la página",
      clicking: "haciendo clic",
      hovering: "pasando el puntero",
      focusing: "enfocando",
      blurring: "quitando el foco",
      filling: "escribiendo",
      selecting: "eligiendo",
      pressing: "tecleando",
      capturing: "capturando",
      emulating: "emulando un dispositivo",
      "listing tabs": "listando pestañas",
      "creating tab": "abriendo pestaña",
      "closing tab": "cerrando pestaña",
      "selecting tab": "cambiando de pestaña",
      "borrowing tab": "tomando una pestaña tuya",
      "returning tab": "devolviendo una pestaña",
      "waiting for navigation": "esperando la carga",
      "waiting for user": "esperando tu ayuda",
      "reading HTML": "leyendo el HTML",
      "reading console": "leyendo la consola",
      "reading network": "leyendo la red",
      "resizing window": "cambiando el tamaño",
      "awaiting cleanup": "cerrando",
      wheel: "desplazando la página",
      drag: "arrastrando",
      "scroll-to": "desplazando hasta un elemento",
      "wait-for-element": "esperando un elemento",
      extract: "extrayendo datos de la página",
      debug: "revisando la página",
      eval: 'evaluando JavaScript', cookies: 'leyendo cookies', pdf: 'guardando PDF', security: 'revisando el certificado', permissions: 'consultando permisos', upload: 'cargando archivos', 'wait-for-text': 'esperando texto', 'stop-loading': 'deteniendo la carga', 'dialog-status': 'consultando diálogos', 'dialog-arm': 'preparando un diálogo', 'dialog-handle': 'respondiendo a un diálogo', frames: 'listando marcos', storage: 'revisando almacenamiento', element: 'midiendo un elemento', forms: 'leyendo formularios', meta: 'leyendo metadatos',
    };

    /** Texto de la acción que publica la observación; lo desconocido se muestra tal cual. */
    function actionText(action) {
      return typeof action === "string" && action ? ACTION_TEXT[action] || action : "inactivo";
    }

    function isBusyAction(action) {
      return typeof action === "string" && action !== "" && action !== "idle" && action !== "awaiting cleanup";
    }

    /** Sesiones de navegador de esta conversación (y de sus subagentes), la más reciente primero. */
    function sessionsFor(snapshot, conversationId) {
      const list = snapshot && Array.isArray(snapshot.sessions) ? snapshot.sessions : [];
      return list
        .filter((s) => s && typeof s.sessionId === "string" && s.dead !== true && Array.isArray(s.dshSessionIds) && s.dshSessionIds.includes(conversationId))
        .sort((a, b) => (b.since || 0) - (a.since || 0));
    }

    /** La que se muestra: la elegida si sigue viva; si no, la más reciente. */
    function pickSession(sessions, chosen) {
      if (!sessions.length) return null;
      return sessions.find((s) => s.sessionId === chosen) || sessions[0];
    }

    /**
     * Área de página que tendría la ventana del agente si ocupara el panel: su ancho, y el alto sin las
     * barras del panel (dirección, pestañas, pie). null si el panel todavía no tiene tamaño.
     */
    function panelViewport(root) {
      if (!root || !(root.clientWidth > 0) || !(root.clientHeight > 0)) return null;
      let bars = 0;
      for (const selector of ["[data-dsh-browser-bar]", "[data-dsh-browser-servers]", "[data-dsh-browser-sessions]", "[data-dsh-browser-tabs]", "[data-dsh-browser-foot]"]) {
        const el = typeof root.querySelector === "function" ? root.querySelector(selector) : null;
        if (el && el.offsetHeight > 0) bars += el.offsetHeight;
      }
      // Sin pestañas ni pie todavía (recién abierto) se reserva su lugar igual.
      return { width: Math.round(root.clientWidth), height: Math.max(200, Math.round(root.clientHeight - Math.max(bars, 110) - (root.querySelector?.('[data-dsh-browser-inspector]')?.offsetHeight || 0))) };
    }

    /**
     * Segundo ajuste según la primera captura posterior al primero. Se calibra con lo que midió: si la
     * página quedó más ancha que el panel (Chrome no se achicó más) se pide el alto en esa proporción,
     * y se suma lo que le faltó de alto (la barra de la ventana real ocupa más de lo estimado).
     * Devuelve { done } y, si hace falta, el alto a pedir. Una captura mucho más ancha todavía es
     * anterior al ajuste: se espera la siguiente.
     */
    function refitPlan(pending, frameWidth, frameHeight) {
      if (!(frameWidth > 0) || !(frameHeight > 0)) return { done: false };
      if (frameWidth > Math.max(pending.width + 60, 760)) return { done: false };
      const ratio = Math.min(Math.max(frameWidth / pending.width, 1), 3);
      const height = Math.round(pending.height * ratio + (pending.height - frameHeight));
      if (Math.abs(height - pending.height) < 16) return { done: true };
      return { done: true, height };
    }

    /** Roving focus for the tablist: arrow keys wrap, Home/End jump to either edge. */
    function tabKeyboardTarget(tabs, currentId, key) {
      if (!Array.isArray(tabs) || tabs.length < 2) return null;
      const current = tabs.findIndex((tab) => String(tab.tabId) === String(currentId));
      if (current < 0) return null;
      if (key === "Home") return tabs[0].tabId;
      if (key === "End") return tabs[tabs.length - 1].tabId;
      if (key === "ArrowRight") return tabs[(current + 1) % tabs.length].tabId;
      if (key === "ArrowLeft") return tabs[(current - 1 + tabs.length) % tabs.length].tabId;
      return null;
    }

    /** URL que trae una pestaña abierta por better-sidebar (enlaces del chat): `navigation.params.url`. */
    function tabRequest(tab) {
      const params = tab && tab.navigation && tab.navigation.params;
      const url = params && typeof params.url === "string" ? params.url.trim() : "";
      if (!url || !/^https?:\/\//iu.test(url)) return null;
      return { key: String(tab.id) + "\n" + url, url };
    }

    /** Ventana pequeña del Navegador: abajo a la derecha y sin tapar todo el chat. */
    /** `avoid` es la caja del composer: la ventana se abre por encima, para no tapar «Enviar». */
    function smallFloatRect(viewport, avoid) {
      const width = Number(viewport && viewport.width);
      const height = Number(viewport && viewport.height);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width < 720 || height < 560) return null;
      const boxWidth = Math.min(400, Math.floor(width - 24));
      const boxHeight = Math.min(560, Math.max(320, Math.round(height * 0.64)));
      const margin = 20;
      const rect = {
        x: Math.max(12, Math.round(width - boxWidth - margin)),
        y: Math.max(12, Math.round(height - boxHeight - margin)),
        width: boxWidth,
        height: boxHeight,
      };
      const covers = avoid && avoid.width > 0 && avoid.height > 0 && avoid.left < rect.x + rect.width && avoid.right > rect.x
        && avoid.top < rect.y + rect.height && avoid.bottom > rect.y;
      if (!covers) return rect;
      const top = 56;
      const free = Math.floor(avoid.top) - 12 - top;
      if (free < 320) return rect;
      rect.height = Math.min(boxHeight, free);
      rect.y = Math.floor(avoid.top) - 12 - rect.height;
      return rect;
    }

    function composerBox() {
      if (typeof document === "undefined" || typeof document.querySelectorAll !== "function") return null;
      const boxes = Array.from(document.querySelectorAll("[data-composer-card]") || [])
        .map((node) => (typeof node.getBoundingClientRect === "function" ? node.getBoundingClientRect() : null))
        .filter((box) => box && box.width > 0 && box.height > 0);
      return boxes.at(-1) || null;
    }

    function browserViewport() {
      if (typeof window === "undefined") return null;
      const width = Number(window.innerWidth || (window.visualViewport && window.visualViewport.width) || 0);
      const height = Number(window.innerHeight || (window.visualViewport && window.visualViewport.height) || 0);
      return width > 0 && height > 0 ? { width, height } : null;
    }

    /**
     * Abre la pestaña Navegador y, si se pide, la pasa a una ventana flotante chica.
     * Devuelve si la pestaña quedó creada o revelada; un no-op de un panel aún no adoptado no cuenta.
     */
    function openBrowserTab(sidebar, conversationId, { small = false, viewport = null } = {}) {
      if (!sidebar || !conversationId || typeof sidebar.openTabIn !== "function") return false;
      let wasExpanded = false;
      try { wasExpanded = typeof sidebar.isExpanded === "function" && sidebar.isExpanded() === true; } catch (_) { /* sin estado */ }
      try { sidebar.openTabIn(conversationId, TAB_KIND); } catch (_) { return false; }
      if (typeof sidebar.tabsIn !== "function") return true;
      let tab = null;
      try {
        const list = sidebar.tabsIn(conversationId);
        tab = Array.isArray(list) ? list.find((item) => item && item.kind === TAB_KIND) || null : null;
      } catch (_) { tab = null; }
      if (!tab) return false;
      if (small && typeof sidebar.float === "function") {
        const rect = smallFloatRect(viewport || browserViewport(), viewport ? null : composerBox());
        if (rect) {
          try { sidebar.float(tab.id, rect); } catch (_) { /* si falla, queda acoplado */ }
          try {
            if (!wasExpanded && typeof sidebar.isExpanded === "function" && sidebar.isExpanded() === true && typeof sidebar.toggleExpanded === "function") sidebar.toggleExpanded();
          } catch (_) { /* la columna queda como esté */ }
        }
      }
      return true;
    }

    const FLOAT_MIN_WIDTH = 220;
    const FLOAT_MIN_HEIGHT = 140;
    const RESIZE_CORNERS = Object.freeze(["nw", "ne", "sw", "se"]);
    const RESIZE_LABELS = Object.freeze({
      nw: "Redimensionar desde la esquina superior izquierda. Arrastra o usa las flechas; Enter o doble clic restauran el tamaño inicial.",
      ne: "Redimensionar desde la esquina superior derecha. Arrastra o usa las flechas; Enter o doble clic restauran el tamaño inicial.",
      sw: "Redimensionar desde la esquina inferior izquierda. Arrastra o usa las flechas; Enter o doble clic restauran el tamaño inicial.",
      se: "Redimensionar desde la esquina inferior derecha. Arrastra o usa las flechas; Enter o doble clic restauran el tamaño inicial.",
    });

    /** Nuevo rectángulo al arrastrar una esquina; conserva el borde opuesto y respeta el área visible. */
    function resizeFloatRect(start, corner, dx, dy, area) {
      let left = start.x;
      let top = start.y;
      let right = start.x + start.width;
      let bottom = start.y + start.height;
      if (corner === "nw" || corner === "sw") {
        left = Math.min(right - FLOAT_MIN_WIDTH, Math.max(area.left, start.x + dx));
      } else {
        right = Math.max(left + FLOAT_MIN_WIDTH, Math.min(area.right, start.x + start.width + dx));
      }
      if (corner === "nw" || corner === "ne") {
        top = Math.min(bottom - FLOAT_MIN_HEIGHT, Math.max(area.top, start.y + dy));
      } else {
        bottom = Math.max(top + FLOAT_MIN_HEIGHT, Math.min(area.bottom, start.y + start.height + dy));
      }
      const x = Math.round(left);
      const y = Math.round(top);
      return { x, y, width: Math.max(FLOAT_MIN_WIDTH, Math.round(right) - x), height: Math.max(FLOAT_MIN_HEIGHT, Math.round(bottom) - y) };
    }

    function floatResizeArea() {
      if (typeof window === "undefined") return null;
      const root = typeof document !== "undefined" ? document.documentElement : null;
      const windows = Boolean(root && typeof root.hasAttribute === "function" && root.hasAttribute("data-windows-titlebar"));
      let caption = 0;
      if (windows && root && !(typeof root.hasAttribute === "function" && root.hasAttribute("data-fullscreen")) && root.style && typeof root.style.getPropertyValue === "function") {
        caption = Number.parseFloat(root.style.getPropertyValue("--dsh-windows-titlebar-height"));
      }
      return {
        left: 0,
        top: windows ? (Number.isFinite(caption) ? caption : 0) + 20 : 0,
        right: Number(window.innerWidth) || 0,
        bottom: Number(window.innerHeight) || 0,
      };
    }

    function floatDomRect(element) {
      const rect = element.getBoundingClientRect();
      return { x: Math.round(rect.x), y: Math.round(rect.y), width: Math.round(rect.width), height: Math.round(rect.height) };
    }

    function paintFloatDomRect(element, rect) {
      if (!element || !element.style || typeof element.style.setProperty !== "function") return;
      element.style.setProperty("--dsh-dockkit-float-x", rect.x + "px");
      element.style.setProperty("--dsh-dockkit-float-y", rect.y + "px");
      element.style.setProperty("--dsh-dockkit-float-width", rect.width + "px");
      element.style.setProperty("--dsh-dockkit-float-height", rect.height + "px");
    }

    function sameFloatRect(a, b) {
      return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height;
    }

    /** Persiste el rectángulo en el layout de sidebarRight, con reserva por dock+float si no hay store. */
    function commitFloatRect(sidebar, sessionId, paneId, tabId, rect, previous) {
      if (!sidebar || !sessionId || !paneId) return false;
      try {
        const actions = typeof sidebar.actionsFor === "function" ? sidebar.actionsFor(sessionId) : null;
        if (actions && typeof actions.resizeFloat === "function") {
          actions.resizeFloat(sessionId, paneId, rect);
          return true;
        }
      } catch (_) { /* prueba la reserva pública */ }
      if (typeof sidebar.dock !== "function" || typeof sidebar.float !== "function" || !tabId) return false;
      let wasExpanded = true;
      try {
        wasExpanded = typeof sidebar.isExpanded === "function" ? sidebar.isExpanded() === true : true;
        sidebar.dock(paneId);
      } catch (_) { return false; }
      const collapse = () => {
        try {
          if (!wasExpanded && typeof sidebar.isExpanded === "function" && sidebar.isExpanded() === true && typeof sidebar.toggleExpanded === "function") sidebar.toggleExpanded();
        } catch (_) { /* la columna queda como esté */ }
      };
      try {
        sidebar.float(tabId, rect);
      } catch (_) {
        if (previous) {
          try { sidebar.float(tabId, previous); } catch (_) { /* sin recuperación posible */ }
        }
        collapse();
        return false;
      }
      collapse();
      return true;
    }

    /**
     * Cuatro tiradores de esquina para la ventana flotante del Navegador. Van fuera del árbol React
     * (hijo directo del flotante) para que el recorte del panel no opaque los de arriba; el gesto
     * pinta en vivo y confirma un solo rectángulo al soltar. También responden a las flechas.
     */
    function attachFloatResizeCorners(floatElement, commit) {
      if (!floatElement || typeof document === "undefined" || typeof window === "undefined") return () => {};
      if (typeof floatElement.__dshBrowserResizeDetach === "function") {
        try { floatElement.__dshBrowserResizeDetach(); } catch (_) { /* overlay viejo */ }
      }
      const previous = typeof floatElement.querySelector === "function" ? floatElement.querySelector(":scope > [data-dsh-browser-resizes]") : null;
      if (previous) previous.remove();
      const overlay = document.createElement("div");
      overlay.setAttribute("data-dsh-browser-resizes", "");
      overlay.setAttribute("role", "group");
      overlay.setAttribute("aria-label", "Cambiar el tamaño de la ventana del Navegador");
      const status = document.createElement("span");
      status.setAttribute("data-dsh-browser-resize-status", "");
      status.setAttribute("role", "status");
      status.setAttribute("aria-live", "polite");
      status.style.cssText = "position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap;border:0";
      overlay.appendChild(status);
      let stopDrag = null;
      const buttons = [];
      let keyPending = null;
      let keyTimer = null;
      let refitTimer = null;
      let refitPending = false;

      const announce = (rect) => { status.textContent = "Ventana del Navegador: " + rect.width + " por " + rect.height + " píxeles."; };
      const save = (next, start) => {
        let ok = false;
        try { ok = typeof commit === "function" && commit(next, start) === true; } catch (_) { ok = false; }
        paintFloatDomRect(floatElement, ok ? next : start);
        if (!ok) status.textContent = "No se pudo cambiar el tamaño de la ventana.";
        return ok;
      };
      const takeKeyPending = () => {
        const pending = keyPending;
        keyPending = null;
        if (keyTimer !== null) clearTimeout(keyTimer);
        keyTimer = null;
        return pending;
      };
      const flushKeys = () => {
        const pending = takeKeyPending();
        if (!pending) return;
        if (sameFloatRect(pending.next, pending.start)) paintFloatDomRect(floatElement, pending.start);
        else if (save(pending.next, pending.start)) announce(pending.next);
        if (refitPending) scheduleRefit();
      };
      const waitKeys = (ms) => {
        if (keyTimer !== null) clearTimeout(keyTimer);
        keyTimer = setTimeout(flushKeys, ms);
      };
      // El rectángulo guardado es el de las variables; el DOM ya viene recortado por el CSS del host.
      const storedRect = () => {
        const read = (name) => Number.parseFloat(floatElement.style && typeof floatElement.style.getPropertyValue === "function" ? floatElement.style.getPropertyValue("--dsh-dockkit-float-" + name) : "");
        const rect = { x: read("x"), y: read("y"), width: read("width"), height: read("height") };
        return Object.values(rect).every(Number.isFinite) ? rect : floatDomRect(floatElement);
      };
      const fitInArea = (rect, area) => {
        const width = Math.max(FLOAT_MIN_WIDTH, Math.min(rect.width, area.right - area.left));
        const height = Math.max(FLOAT_MIN_HEIGHT, Math.min(rect.height, area.bottom - area.top));
        return {
          x: Math.max(area.left, Math.min(rect.x, area.right - width)),
          y: Math.max(area.top, Math.min(rect.y, area.bottom - height)),
          width,
          height,
        };
      };
      const refit = () => {
        refitTimer = null;
        if (stopDrag || keyPending) { refitPending = true; return; }
        refitPending = false;
        const area = floatResizeArea();
        if (!area || area.right <= 0 || area.bottom <= 0) return;
        const stored = storedRect();
        const next = fitInArea(stored, area);
        if (!sameFloatRect(next, stored)) save(next, stored);
      };
      function scheduleRefit() {
        if (refitTimer !== null) clearTimeout(refitTimer);
        refitTimer = setTimeout(refit, 150);
      }
      const restoreSize = (corner) => {
        flushKeys();
        if (stopDrag) stopDrag();
        const size = smallFloatRect({ width: window.innerWidth, height: window.innerHeight });
        if (!size) {
          status.textContent = "La ventana es demasiado chica para restaurar el tamaño inicial.";
          return;
        }
        const start = floatDomRect(floatElement);
        // Queda fija la esquina opuesta a la usada.
        const next = fitInArea({
          x: corner === "nw" || corner === "sw" ? start.x + start.width - size.width : start.x,
          y: corner === "nw" || corner === "ne" ? start.y + start.height - size.height : start.y,
          width: size.width,
          height: size.height,
        }, floatResizeArea());
        if (!sameFloatRect(next, start) && save(next, start)) announce(next);
      };
      for (const corner of RESIZE_CORNERS) {
        const button = document.createElement("button");
        button.type = "button";
        button.setAttribute("data-dsh-browser-resize", corner);
        button.setAttribute("aria-label", RESIZE_LABELS[corner]);
        button.title = "Arrastra para cambiar el tamaño. Con el foco, usa las flechas; Mayús da pasos más grandes.";
        const onPointerDown = (event) => {
          if (event.button !== undefined && event.button !== 0) return;
          event.preventDefault();
          event.stopPropagation();
          try { if (typeof button.focus === "function") button.focus({ preventScroll: true }); } catch (_) { /* el clic sigue redimensionando */ }
          flushKeys();
          if (stopDrag) stopDrag();
          const start = floatDomRect(floatElement);
          const area = floatResizeArea();
          const originX = event.clientX;
          const originY = event.clientY;
          const pointerId = event.pointerId;
          let active = true;
          let last = start;
          let frame = null;
          const paintLive = () => {
            if (typeof window.requestAnimationFrame !== "function") { paintFloatDomRect(floatElement, last); return; }
            if (frame !== null) return;
            frame = window.requestAnimationFrame(() => { frame = null; if (active) paintFloatDomRect(floatElement, last); });
          };
          const finish = (endEvent, cancelled) => {
            if (!active) return;
            active = false;
            if (frame !== null && typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(frame);
            frame = null;
            if (refitPending) scheduleRefit();
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
            window.removeEventListener("keydown", onEscape);
            button.removeEventListener("lostpointercapture", onLost);
            button.removeAttribute("data-dragging");
            if (stopDrag === cancel) stopDrag = null;
            try { if (typeof button.releasePointerCapture === "function" && pointerId !== undefined) button.releasePointerCapture(pointerId); } catch (_) { /* sin captura */ }
            if (cancelled) { paintFloatDomRect(floatElement, start); return; }
            if (endEvent && typeof endEvent.clientX === "number") last = resizeFloatRect(start, corner, endEvent.clientX - originX, endEvent.clientY - originY, area);
            if (sameFloatRect(last, start)) { paintFloatDomRect(floatElement, start); return; }
            if (save(last, start)) announce(last);
          };
          const onMove = (moveEvent) => {
            if (!active) return;
            if (pointerId !== undefined && moveEvent.pointerId !== undefined && moveEvent.pointerId !== pointerId) return;
            last = resizeFloatRect(start, corner, moveEvent.clientX - originX, moveEvent.clientY - originY, area);
            paintLive();
          };
          const otherPointer = (pointerEvent) => pointerId !== undefined && pointerEvent && pointerEvent.pointerId !== undefined && pointerEvent.pointerId !== pointerId;
          const onUp = (upEvent) => { if (otherPointer(upEvent)) return; finish(upEvent, false); };
          const onCancel = (cancelEvent) => { if (otherPointer(cancelEvent)) return; finish(null, true); };
          const onLost = (lostEvent) => { if (otherPointer(lostEvent)) return; finish(null, true); };
          const onEscape = (keyEvent) => {
            if (!keyEvent || keyEvent.key !== "Escape" || keyEvent.defaultPrevented) return;
            try { keyEvent.preventDefault(); keyEvent.stopPropagation(); } catch (_) { /* teclas sintéticas */ }
            finish(null, true);
          };
          const cancel = () => finish(null, true);
          stopDrag = cancel;
          try { if (typeof button.setPointerCapture === "function" && pointerId !== undefined) button.setPointerCapture(pointerId); } catch (_) { /* usa listeners de window */ }
          button.setAttribute("data-dragging", "");
          button.addEventListener("lostpointercapture", onLost);
          window.addEventListener("pointermove", onMove);
          window.addEventListener("pointerup", onUp);
          window.addEventListener("pointercancel", onCancel);
          window.addEventListener("keydown", onEscape);
        };
        const onKeyDown = (event) => {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            event.stopPropagation();
            if (!event.repeat) restoreSize(corner);
            return;
          }
          if (event.key === "Escape") {
            if (!keyPending || event.defaultPrevented) return;
            event.preventDefault();
            event.stopPropagation();
            paintFloatDomRect(floatElement, takeKeyPending().start);
            return;
          }
          const step = event.shiftKey ? 48 : 16;
          let dx = 0;
          let dy = 0;
          if (event.key === "ArrowLeft") dx = -step;
          else if (event.key === "ArrowRight") dx = step;
          else if (event.key === "ArrowUp") dy = -step;
          else if (event.key === "ArrowDown") dy = step;
          else return;
          event.preventDefault();
          event.stopPropagation();
          const base = keyPending ? keyPending.next : floatDomRect(floatElement);
          const next = resizeFloatRect(base, corner, dx, dy, floatResizeArea());
          if (!keyPending && sameFloatRect(next, base)) return;
          keyPending = { start: keyPending ? keyPending.start : base, next };
          paintFloatDomRect(floatElement, next);
          // Margen mayor que la demora de autorrepetición; soltar la tecla lo acorta.
          waitKeys(1500);
        };
        const onKeyUp = (event) => { if (keyPending && String(event.key).startsWith("Arrow")) waitKeys(300); };
        const onDoubleClick = (event) => {
          event.preventDefault();
          event.stopPropagation();
          restoreSize(corner);
        };
        button.addEventListener("pointerdown", onPointerDown);
        button.addEventListener("keydown", onKeyDown);
        button.addEventListener("keyup", onKeyUp);
        button.addEventListener("blur", flushKeys);
        button.addEventListener("dblclick", onDoubleClick);
        buttons.push({ button, onPointerDown, onKeyDown, onKeyUp, onDoubleClick });
        overlay.appendChild(button);
      }
      floatElement.appendChild(overlay);
      floatElement.setAttribute("data-dsh-browser-float", "");
      const viewports = [window, window.visualViewport].filter((target) => target && typeof target.addEventListener === "function");
      for (const target of viewports) target.addEventListener("resize", scheduleRefit);
      const detach = () => {
        if (stopDrag) stopDrag();
        // Sin confirmar aquí: al desacoplar, la reserva dock+float volvería a flotar la ventana.
        takeKeyPending();
        if (refitTimer !== null) clearTimeout(refitTimer);
        for (const target of viewports) target.removeEventListener("resize", scheduleRefit);
        for (const item of buttons) {
          item.button.removeEventListener("pointerdown", item.onPointerDown);
          item.button.removeEventListener("keydown", item.onKeyDown);
          item.button.removeEventListener("keyup", item.onKeyUp);
          item.button.removeEventListener("blur", flushKeys);
          item.button.removeEventListener("dblclick", item.onDoubleClick);
        }
        overlay.remove();
        if (floatElement.getAttribute("data-dsh-browser-float") !== null) floatElement.removeAttribute("data-dsh-browser-float");
        if (floatElement.__dshBrowserResizeDetach === detach) {
          try { delete floatElement.__dshBrowserResizeDetach; } catch (_) { floatElement.__dshBrowserResizeDetach = null; }
        }
      };
      floatElement.__dshBrowserResizeDetach = detach;
      return detach;
    }

    /**
     * Pedidos ya atendidos (pestaña + URL), guardados en sessionStorage: al recargar, una pestaña
     * vieja no vuelve a mandar el navegador a la URL con la que se abrió.
     */
    function createRequestMemory(storage, storageKey = REQUESTS_KEY) {
      let keys = [];
      try { keys = JSON.parse((storage && storage.getItem(storageKey)) || "[]"); } catch (_) { keys = []; }
      const seen = new Set(Array.isArray(keys) ? keys : []);
      return {
        has: (key) => seen.has(key),
        add(key) {
          seen.add(key);
          try { if (storage) storage.setItem(storageKey, JSON.stringify([...seen].slice(-50))); } catch (_) { /* sin almacenamiento: solo en memoria */ }
        },
      };
    }

    /** Elección manual «acoplado» o «flotante» por conversación; las 50 más recientes. */
    function createFloatPrefStore(storage) {
      let entries = [];
      try {
        const raw = JSON.parse((storage && storage.getItem(FLOAT_PREF_KEY)) || "[]");
        if (Array.isArray(raw)) entries = raw.filter(Array.isArray);
      } catch (_) { entries = []; }
      const map = new Map(entries);
      return {
        get: (conversationId) => map.get(conversationId) || null,
        set(conversationId, mode) {
          if (!conversationId) return;
          map.delete(conversationId);
          map.set(conversationId, mode === "dock" ? "dock" : "float");
          while (map.size > 50) map.delete(map.keys().next().value);
          try { if (storage) storage.setItem(FLOAT_PREF_KEY, JSON.stringify([...map])); } catch (_) { /* solo en memoria */ }
        },
      };
    }

    /**
     * Organización de pestañas por carpetas para cada conversación, persistida en localStorage.
     * Asocia pestañas tanto por `tabId` como por `url` para sobrevivir entre sesiones.
     */
    function slugFolderId(name) {
      const slug = String(name || "").trim().toLowerCase().replace(/[^a-z0-9\u00c0-\u017f]+/gu, "-").replace(/^-+|-+$/gu, "");
      return "folder-" + (slug || "carpeta");
    }

    function createFolderStore(storage) {
      let state = {};
      try {
        const raw = JSON.parse((storage && storage.getItem(FOLDERS_KEY)) || "{}");
        if (raw && typeof raw === "object" && !Array.isArray(raw)) state = raw;
      } catch (_) {
        state = {};
      }
      const listeners = new Set();
      const persist = () => {
        try { if (storage) storage.setItem(FOLDERS_KEY, JSON.stringify(state)); } catch (_) { /* sin almacenamiento */ }
        for (const fn of [...listeners]) { try { fn(); } catch (_) { /* nada */ } }
      };
      const entryOf = (conversationId) => {
        const key = String(conversationId || "_default");
        const current = state[key];
        if (current && typeof current === "object" && Array.isArray(current.folders)) return current;
        return { activeFolder: "all", folders: [] };
      };
      const saveEntry = (conversationId, next) => {
        const key = String(conversationId || "_default");
        state = { ...state, [key]: next };
        persist();
      };
      const matchesFolder = (folder, tab) => {
        if (!folder || !tab) return false;
        const tabIds = Array.isArray(folder.tabIds) ? folder.tabIds : [];
        const urls = Array.isArray(folder.urls) ? folder.urls : [];
        if (tab.tabId !== undefined && tabIds.includes(tab.tabId)) return true;
        if (typeof tab.url === "string" && tab.url && tab.url !== "about:blank" && urls.includes(tab.url)) return true;
        return false;
      };
      return {
        getSnapshot: () => state,
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        forConversation(conversationId) {
          return entryOf(conversationId);
        },
        setActive(conversationId, folderId) {
          const entry = entryOf(conversationId);
          const nextActive = !folderId || folderId === "all" || entry.folders.some((f) => f.id === folderId) ? (folderId || "all") : "all";
          if (entry.activeFolder === nextActive) return;
          saveEntry(conversationId, { ...entry, activeFolder: nextActive });
        },
        ensureFolder(conversationId, rawName) {
          const name = String(rawName || "").trim();
          if (!name) return null;
          const entry = entryOf(conversationId);
          const id = slugFolderId(name);
          const existing = entry.folders.find((f) => f.id === id || f.name.toLowerCase() === name.toLowerCase());
          if (existing) {
            if (existing.name !== name) {
              const folders = entry.folders.map((f) => (f.id === existing.id ? { ...f, name } : f));
              saveEntry(conversationId, { ...entry, folders });
            }
            return existing.id;
          }
          const folder = { id, name, tabIds: [], urls: [], items: [] };
          saveEntry(conversationId, { ...entry, folders: [...entry.folders, folder] });
          return id;
        },
        removeFolder(conversationId, folderId) {
          const entry = entryOf(conversationId);
          const folders = entry.folders.filter((f) => f.id !== folderId);
          const activeFolder = entry.activeFolder === folderId ? "all" : entry.activeFolder;
          saveEntry(conversationId, { activeFolder, folders });
        },
        removeTab(conversationId, tab) {
          if (!tab) return;
          const entry = entryOf(conversationId);
          const folders = entry.folders.map((folder) => ({
            ...folder,
            tabIds: (Array.isArray(folder.tabIds) ? folder.tabIds : []).filter((id) => id !== tab.tabId),
            urls: (Array.isArray(folder.urls) ? folder.urls : []).filter((u) => u !== tab.url),
            items: (Array.isArray(folder.items) ? folder.items : []).filter((it) => it.url !== tab.url && it.tabId !== tab.tabId),
          }));
          saveEntry(conversationId, { ...entry, folders });
        },
        assignTabs(conversationId, rawFolderName, items) {
          const name = String(rawFolderName || "").trim() || "Importadas";
          const entry = entryOf(conversationId);
          const targetId = slugFolderId(name);
          const list = Array.isArray(items) ? items : [];
          const addIds = new Set();
          const addUrls = new Set();
          const addItems = [];
          for (const item of list) {
            if (!item) continue;
            if (Number.isInteger(item.tabId)) addIds.add(item.tabId);
            if (typeof item.url === "string" && item.url && item.url !== "about:blank") {
              addUrls.add(item.url);
              addItems.push({
                ...(Number.isInteger(item.tabId) ? { tabId: item.tabId } : {}),
                url: item.url,
                title: typeof item.title === "string" && item.title.trim() ? item.title.trim() : item.url,
              });
            }
          }
          let found = false;
          const nextFolders = entry.folders.map((folder) => {
            const isTarget = folder.id === targetId || folder.name.toLowerCase() === name.toLowerCase();
            const prevIds = Array.isArray(folder.tabIds) ? folder.tabIds : [];
            const prevUrls = Array.isArray(folder.urls) ? folder.urls : [];
            const prevItems = Array.isArray(folder.items) ? folder.items : [];
            if (isTarget) {
              found = true;
              const mergedByUrl = new Map();
              for (const it of [...prevItems, ...addItems]) {
                if (it && it.url) mergedByUrl.set(it.url, it);
              }
              return {
                id: folder.id,
                name,
                tabIds: [...new Set([...prevIds, ...addIds])].slice(-100),
                urls: [...new Set([...prevUrls, ...addUrls])].slice(-100),
                items: [...mergedByUrl.values()].slice(-100),
              };
            }
            return {
              ...folder,
              tabIds: prevIds.filter((id) => !addIds.has(id)),
              urls: prevUrls.filter((u) => !addUrls.has(u)),
              items: prevItems.filter((it) => !addUrls.has(it.url)),
            };
          });
          if (!found) {
            const mergedByUrl = new Map();
            for (const it of addItems) {
              if (it && it.url) mergedByUrl.set(it.url, it);
            }
            nextFolders.push({
              id: targetId,
              name,
              tabIds: [...addIds].slice(-100),
              urls: [...addUrls].slice(-100),
              items: [...mergedByUrl.values()].slice(-100),
            });
          }
          saveEntry(conversationId, { activeFolder: targetId, folders: nextFolders });
          return targetId;
        },
        assignBatch(conversationId, importedItems, fallbackFolderName) {
          const list = Array.isArray(importedItems) ? importedItems : [];
          if (!list.length) return null;
          const byFolder = new Map();
          for (const item of list) {
            if (!item) continue;
            const folderName = (typeof item.folderName === "string" && item.folderName.trim())
              || (typeof item.folder === "string" && item.folder.trim())
              || fallbackFolderName
              || "Importadas";
            if (!byFolder.has(folderName)) byFolder.set(folderName, []);
            byFolder.get(folderName).push(item);
          }
          let lastId = null;
          for (const [folderName, group] of byFolder.entries()) {
            lastId = this.assignTabs(conversationId, folderName, group);
          }
          if (byFolder.size > 1) this.setActive(conversationId, "all");
          return lastId;
        },
        mergeTabs(conversationId, liveTabs, currentUrl) {
          const base = Array.isArray(liveTabs) ? liveTabs.map((t) => ({ ...t })) : [];
          const entry = entryOf(conversationId);
          let nextVirtualId = -1;
          for (const folder of entry.folders) {
            const savedList = Array.isArray(folder.items) ? folder.items : [];
            for (const saved of savedList) {
              if (!saved || !saved.url) continue;
              const existing = base.find((t) => t.url === saved.url || (saved.tabId !== undefined && t.tabId === saved.tabId));
              if (existing) {
                if ((!existing.title || existing.title === existing.url) && saved.title) existing.title = saved.title;
                continue;
              }
              const vId = Number.isInteger(saved.tabId) && !base.some((t) => t.tabId === saved.tabId) ? saved.tabId : nextVirtualId--;
              base.push({
                tabId: vId,
                title: saved.title || saved.url,
                url: saved.url,
                active: Boolean(currentUrl && saved.url === currentUrl && !base.some((t) => t.active)),
                virtual: true,
              });
            }
          }
          return base;
        },
        filterTabs(conversationId, tabs, folderIdOverride) {
          const list = Array.isArray(tabs) ? tabs : [];
          const entry = entryOf(conversationId);
          const activeId = folderIdOverride !== undefined ? folderIdOverride : entry.activeFolder;
          if (!activeId || activeId === "all") return list;
          const folder = entry.folders.find((f) => f.id === activeId);
          if (!folder) return list;
          return list.filter((tab) => matchesFolder(folder, tab));
        },
        countsFor(conversationId, tabs) {
          const list = Array.isArray(tabs) ? tabs : [];
          const entry = entryOf(conversationId);
          const counts = { all: list.length };
          for (const folder of entry.folders) {
            counts[folder.id] = list.filter((tab) => matchesFolder(folder, tab)).length;
          }
          return counts;
        },
        folderOfTab(conversationId, tab) {
          const entry = entryOf(conversationId);
          return entry.folders.find((folder) => matchesFolder(folder, tab)) || null;
        },
        clearConversation(conversationId) {
          if (!conversationId) return;
          saveEntry(conversationId, { activeFolder: "all", folders: [] });
        },
      };
    }

    function importTabKey(tab) {
      return JSON.stringify([tab.browser || '', tab.profile || '', tab.windowId ?? 0, tab.tabId]);
    }

    /** Filtra las carpetas del navegador principal según el texto buscado y aplica nombres personalizados. */
    function filterImportFolders(folders, query, customNames) {
      const list = Array.isArray(folders) ? folders : [];
      const needle = String(query || "").trim().toLowerCase();
      const names = customNames && typeof customNames === "object" ? customNames : {};
      const out = [];
      for (const folder of list) {
        if (!folder || !Array.isArray(folder.tabs)) continue;
        const targetName = typeof names[folder.folderId] === "string" && names[folder.folderId].trim()
          ? names[folder.folderId].trim()
          : folder.name;
        const folderMatch = !needle
          || String(folder.name || "").toLowerCase().includes(needle)
          || String(targetName || "").toLowerCase().includes(needle)
          || String(folder.browser || "").toLowerCase().includes(needle)
          || String(folder.profile || "").toLowerCase().includes(needle);
        const tabs = folderMatch
          ? folder.tabs
          : folder.tabs.filter((tab) =>
              String((tab && tab.title) || "").toLowerCase().includes(needle)
              || String((tab && tab.url) || "").toLowerCase().includes(needle)
              || String((tab && tab.host) || "").toLowerCase().includes(needle));
        if (tabs.length) out.push({ ...folder, targetName, tabs });
      }
      return out;
    }

    /** Texto listo para insertar en el cuadro del chat con una pestaña o carpeta de pestañas. */
    function formatCitation(target) {
      if (!target) return "";
      if (target.kind === "folder") {
        const list = (Array.isArray(target.tabs) ? target.tabs : []).filter((t) => t && t.url && t.url !== "about:blank");
        if (!list.length) return "";
        const lines = list.map((t) => `- [${(t.title || t.url).replace(/[\[\]\r\n]+/gu, " ").trim()}](${t.url})`);
        return `Pestañas de la carpeta «${target.name || "Navegador"}»:\n${lines.join("\n")}`;
      }
      const tab = target.tab || target;
      const url = tab && typeof tab.url === "string" ? tab.url.trim() : "";
      if (!url || url === "about:blank") return "";
      const title = (tab && typeof tab.title === "string" && tab.title.trim()) ? tab.title.replace(/[\[\]\r\n]+/gu, " ").trim() : url;
      return `[${title}](${url})`;
    }

    /** Inserta texto en el cuadro de mensaje del chat sin enviarlo. */
    function citeInComposer(doc, text) {
      const clean = String(text || "").trim();
      if (!clean || !doc || typeof doc.querySelector !== "function") return false;
      const root = doc.querySelector("[data-composer-input]");
      if (!root) return false;
      const current = (typeof root.value === 'string' ? root.value : root.textContent || '').trim();
      const next = current ? current + "\n" + clean : clean;
      const editor = root.__lexicalEditor;
      if (editor && typeof editor.update === "function") {
        try {
          editor.update(() => {
            const first = root.querySelector("p") || root;
            first.textContent = next;
          });
          if (typeof root.focus === "function") root.focus();
          return true;
        } catch (_) { /* sigue por DOM */ }
      }
      if ("value" in root && typeof root.value === "string") {
        root.value = next;
      } else {
        const p = root.querySelector("p") || root;
        p.textContent = next;
      }
      if (typeof root.dispatchEvent === "function" && typeof Event === "function") {
        try { root.dispatchEvent(new Event("input", { bubbles: true })); } catch (_) { /* nada */ }
      }
      if (typeof root.focus === "function") root.focus();
      return true;
    }

    /** Cola liviana de órdenes de interfaz (p. ej. `/browser` o `/browser import`). */
    function createCommandBus() {
      const listeners = new Set();
      let lastCommand = null;
      return {
        getLast: () => lastCommand,
        // Una orden atendida no se repite cuando el panel vuelve a montarse (cerrar y reabrir la pestaña).
        consume(id) { if (lastCommand && lastCommand.id === id) lastCommand = null; },
        dispatch(command) {
          lastCommand = { ...command, id: "cmd-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 6) };
          for (const fn of [...listeners]) { try { fn(lastCommand); } catch (_) { /* nada */ } }
          return lastCommand;
        },
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
    }

    /** Nombre corto de un navegador: el sitio que muestra, o «Navegador N». */
    function sessionLabel(session, number) {
      try {
        const host = new URL(session.url).hostname.replace(/^www\./u, "");
        if (host) return host;
      } catch (_) { /* sin URL todavía */ }
      return "Navegador " + number;
    }

    function elapsedText(since, now) {
      if (!Number.isFinite(since)) return "";
      const seconds = Math.max(0, Math.round((now - since) / 1000));
      if (seconds < 60) return seconds + " s";
      const minutes = Math.floor(seconds / 60);
      return minutes < 60 ? minutes + " min" : Math.floor(minutes / 60) + " h " + (minutes % 60) + " min";
    }

    /** Punto del clic como fracción de la imagen mostrada; null si cae fuera. */
    function pointFraction(rect, clientX, clientY) {
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
      const x = (clientX - rect.left) / rect.width;
      const y = (clientY - rect.top) / rect.height;
      if (x < 0 || x > 1 || y < 0 || y > 1) return null;
      return { x: Math.round(x * 10000) / 10000, y: Math.round(y * 10000) / 10000 };
    }

    const NAMED_KEYS = new Set(["Enter", "Tab", "Backspace", "Delete", "Escape", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown", "Insert",
      "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"]);

    /**
     * Qué hacer con una tecla mientras la vista tiene el foco:
     * { text } se acumula y se escribe; { key } va como tecla; null la deja pasar (p. ej. Ctrl+V,
     * que llega como evento `paste`).
     */
    /** Texto de la barra de búsqueda. El número sale del recuento de la página; si no hay, no se inventa. */
    function findStatusText(value) {
      if (!value || typeof value !== "object") return "No está en la página";
      if (value.found === true) {
        if (value.total === 1) return "1 coincidencia";
        if (Number.isInteger(value.total) && value.total > 1) return value.total + " coincidencias";
        return "Encontrado";
      }
      if (Number.isInteger(value.total) && value.total > 0) return "Está en el código de la página, no a la vista";
      return "No está en la página";
    }

    function keyIntent(event) {
      if (!event || event.isComposing) return null;
      const key = event.key;
      if (typeof key !== "string" || key === "Dead" || key === "Unidentified") return null;
      if (["Control", "Shift", "Alt", "Meta", "CapsLock", "AltGraph"].includes(key)) return null;
      const ctrl = Boolean(event.ctrlKey || event.metaKey);
      if (ctrl && (key === "v" || key === "V")) return null;
      const mods = [];
      if (event.ctrlKey) mods.push("Ctrl");
      if (event.metaKey) mods.push("Meta");
      if (event.altKey && ctrl) mods.push("Alt");
      if (key.length === 1 && !ctrl) return key === " " ? { text: " " } : { text: key };
      const name = key === " " ? "Space" : key;
      if (key.length !== 1 && !NAMED_KEYS.has(name)) return null;
      if (event.shiftKey && (key.length !== 1 || ctrl)) mods.push("Shift");
      return { key: mods.length ? mods.join("+") + "+" + (key.length === 1 ? key.toLowerCase() : name) : name };
    }

    /** Devuelve el foco al botón «⋯» (primer botón del envoltorio del menú). */
    function focusMenuTrigger(wrap) {
      const trigger = wrap && typeof wrap.querySelector === "function" ? wrap.querySelector("button") : null;
      if (trigger && typeof trigger.focus === "function") trigger.focus();
    }

    /** Flechas, Inicio y Fin entre las opciones de un role="menu". */
    function menuArrowKeys(event) {
      const key = event && event.key;
      if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;
      const items = [...event.currentTarget.querySelectorAll('[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]')].filter((item) => !item.disabled);
      if (!items.length) return;
      event.preventDefault();
      const index = items.indexOf(event.target);
      const next = key === "Home" ? 0 : key === "End" ? items.length - 1
        : key === "ArrowDown" ? (index + 1) % items.length : (index <= 0 ? items.length - 1 : index - 1);
      items[next].focus();
    }

    /** F6 o Ctrl+L con la vista enfocada: el foco vuelve a la barra de dirección (Tab es de la página). */
    function isAddressEscape(event) {
      if (!event || event.altKey) return false;
      const ctrl = Boolean(event.ctrlKey || event.metaKey);
      return (event.key === "F6" && !ctrl) || (ctrl && String(event.key).toLowerCase() === "l");
    }

    /** Título y dirección de la pestaña activa, para el texto alternativo de la vista. */
    function livePageLabel(tabs) {
      const list = Array.isArray(tabs) ? tabs : [];
      const current = list.find((tab) => tab && tab.active) || list[0];
      if (!current) return "";
      const title = String(current.title || "").trim();
      const url = String(current.url || "").trim();
      return title && url && title !== url ? title + " (" + url + ")" : title || url;
    }

    /** Valores de `cursor` que el panel aplica tal cual (allowlist segura, como la del servidor). */
    const CURSOR_ALLOWLIST = new Set(["auto", "default", "none", "pointer", "text", "vertical-text", "crosshair", "move", "grab", "grabbing", "wait", "progress", "help", "not-allowed", "no-drop", "col-resize", "row-resize", "ew-resize", "ns-resize", "nesw-resize", "nwse-resize", "zoom-in", "zoom-out", "cell", "copy", "alias", "context-menu"]);
    function validCursor(value) {
      const cursor = String(value || "").trim().toLowerCase();
      return CURSOR_ALLOWLIST.has(cursor) ? cursor : "auto";
    }

    /**
     * Programa el siguiente cuadro con `requestAnimationFrame` (60+ fps para puntero y rueda);
     * sin rAF (tests en Node), cae a `setTimeout(..., 16)`.
     */
    function frameScheduler(depsLike) {
      const like = depsLike || {};
      const raf = like.requestAnimationFrame || (typeof requestAnimationFrame === "function" ? (fn) => requestAnimationFrame(fn) : null);
      const timeout = like.setTimeout || ((fn, ms) => setTimeout(fn, ms));
      return (fn) => (raf ? raf(fn) : timeout(fn, 16));
    }

    /** Deltas de rueda en píxeles CSS (las líneas y páginas se convierten). */
    function wheelPixels(event) {
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? 600 : 1;
      return { dx: (event.deltaX || 0) * unit, dy: (event.deltaY || 0) * unit };
    }

    // Vista en vivo (navegador interno headless)

    /**
     * Área de página a pedir para una vista de `width`×`height` px. «panel»: la página se dibuja al ancho
     * del panel (responsive de verdad; por debajo de 320 px se dibuja a 320 y se achica) con la densidad
     * del monitor. «escritorio»: 1280 px de ancho, achicada a la vista. El alto sigue la proporción de la
     * vista, así el cuadro la llena sin barras. null si la vista todavía no tiene tamaño.
     */
    function liveViewport(width, height, mode, devicePixelRatio, zoom) {
      if (!(width > 0) || !(height > 0)) return null;
      const monitor = Math.round((Number(devicePixelRatio) || 1) * 100) / 100;
      // «teléfono»: la página a 390 px (como un iPhone), dibujada a tamaño real y centrada.
      if (mode === "phone") {
        const shown = Math.min(width, LIVE.phoneWidth);
        return { width: LIVE.phoneWidth, height: Math.min(LIVE.maxHeight, Math.max(200, Math.round(height * (LIVE.phoneWidth / shown)))), dpr: Math.min(LIVE.maxDpr, Math.max(1, monitor)) };
      }
      // Zoom (solo en «panel»): la página se dibuja más angosta (acercar) o más ancha (alejar) y se escala
      // a la vista, como el zoom de un navegador; la densidad sube con el zoom para que no se vea borrosa.
      const factor = mode === "desktop" ? 1 : clampZoom(zoom);
      const target = mode === "desktop" ? LIVE.desktopWidth : Math.max(LIVE.minWidth, Math.round(width / factor));
      const scale = target / width;
      // Escritorio también usa la densidad real del monitor (acotada): con dpr 1 en HiDPI se veía borroso.
      const dpr = mode === "desktop" ? Math.min(LIVE.maxDpr, Math.max(1, monitor)) : Math.min(LIVE.maxDpr, Math.max(1, Math.round(monitor * factor * 100) / 100));
      return { width: target, height: Math.min(LIVE.maxHeight, Math.max(200, Math.round(height * scale))), dpr };
    }

    /** Tamaños de la página en el panel (menú «⋯»). «teléfono» necesita la vista en vivo. */
    const VIEW_MODES = Object.freeze([
      Object.freeze({ id: "panel", label: "Ajustada al panel", notice: "Vista ajustada al ancho del panel." }),
      Object.freeze({ id: "desktop", label: "Escritorio (1280 px)", notice: "Vista de escritorio (1280 px) activada." }),
      Object.freeze({ id: "phone", label: "Teléfono (390 px)", notice: "Vista de teléfono (390 px) activada." }),
    ]);

    /** Pasos de zoom del panel (como los de Chrome) y el que sigue en cada sentido. */
    const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2];
    function clampZoom(value) {
      const n = Number(value);
      return Number.isFinite(n) && n > 0 ? Math.min(2, Math.max(0.5, n)) : 1;
    }
    function nextZoom(current, direction) {
      const value = clampZoom(current);
      if (direction === 0) return 1;
      if (direction > 0) return ZOOM_STEPS.find((step) => step > value + 0.001) || 2;
      return ZOOM_STEPS.findLast((step) => step < value - 0.001) || 0.5;
    }
    function zoomLabel(value) { return Math.round(clampZoom(value) * 100) + " %"; }
    /**
     * La lista de pestañas por RPC no trae el historial (solo la vista en vivo lo manda): se conserva el que ya
     * se sabía de cada pestaña, si no la lista nueva volvía a encender Atrás/Adelante sin historial.
     */
    function keepTabHistory(prev, list) {
      return list.map((tab) => {
        if (!tab || typeof tab.canGoBack === "boolean") return tab;
        const known = (prev || []).find((old) => String(old.tabId) === String(tab.tabId));
        return known && typeof known.canGoBack === "boolean" ? { ...tab, canGoBack: known.canGoBack, canGoForward: known.canGoForward } : tab;
      });
    }

    /** Nombre del PNG de una captura del panel: captura-<sitio>-<fecha>-<hora>.png. */
    function captureFileName(url, date) {
      let host = "";
      try { host = new URL(String(url || "")).hostname; } catch (_) { host = ""; }
      const safe = host.replace(/[^a-z0-9.-]+/giu, "-").replace(/^-+|-+$/gu, "").slice(0, 60) || "pagina";
      const pad = (n) => String(n).padStart(2, "0");
      const d = date instanceof Date && !Number.isNaN(date.getTime()) ? date : new Date(0);
      return "captura-" + safe + "-" + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + "-" + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + ".png";
    }

    /**
     * Mensaje claro para un error de página o del panel: los códigos de red de Chrome (net::ERR_…) dicen
     * poco a quien no los conoce. Lo demás pasa igual.
     */
    function friendlyError(message) {
      const text = String(message || "");
      const known = [
        [/ERR_NAME_NOT_RESOLVED/u, "No se encontró ese sitio: revisa la dirección (el dominio no existe o no hay red)."],
        [/ERR_CONNECTION_REFUSED/u, "No hay nada escuchando en esa dirección: ¿el servidor local está prendido?"],
        [/ERR_INTERNET_DISCONNECTED|ERR_NETWORK_CHANGED/u, "Sin conexión a internet."],
        [/ERR_(?:CERT|SSL)_[A-Z_]+/u, "El certificado del sitio no es válido; el navegador interno no abre conexiones inseguras."],
        [/ERR_(?:CONNECTION_)?TIMED_OUT|CDP timeout|se agotó el tiempo/u, "La página tardó demasiado en responder. Prueba recargar."],
        [/ERR_ABORTED/u, "La carga se interrumpió."],
        [/ERR_TOO_MANY_REDIRECTS/u, "El sitio redirige sin fin (demasiadas redirecciones)."],
        [/solo abre direcciones http o https/u, "Solo se pueden abrir direcciones http:// o https://."],
      ];
      const hit = known.find(([pattern]) => pattern.test(text));
      return hit ? hit[1] : text;
    }

    /**
     * Lector de la vista en vivo: mensajes [u32 encabezado][JSON][u32 datos][bytes] que pueden llegar
     * partidos o juntos en los trozos de la respuesta.
     */
    function createStreamParser(onMessage) {
      let buffer = new Uint8Array(0);
      const decoder = typeof TextDecoder === "function" ? new TextDecoder() : null;
      const readU32 = (bytes, at) => ((bytes[at] << 24) >>> 0) + (bytes[at + 1] << 16) + (bytes[at + 2] << 8) + bytes[at + 3];
      return {
        push(chunk) {
          if (!chunk || !chunk.length) return;
          const joined = new Uint8Array(buffer.length + chunk.length);
          joined.set(buffer, 0);
          joined.set(chunk, buffer.length);
          buffer = joined;
          let at = 0;
          while (buffer.length - at >= 8) {
            const headLength = readU32(buffer, at);
            if (buffer.length - at < 8 + headLength) break;
            const dataLength = readU32(buffer, at + 4 + headLength);
            const end = at + 8 + headLength + dataLength;
            if (buffer.length < end) break;
            let header = null;
            try { header = JSON.parse(decoder ? decoder.decode(buffer.subarray(at + 4, at + 4 + headLength)) : ""); } catch (_) { header = null; }
            const data = buffer.slice(at + 8 + headLength, end);
            at = end;
            if (header && typeof header.type === "string") onMessage({ header, data });
          }
          buffer = at ? buffer.slice(at) : buffer;
        },
        pending: () => buffer.length,
      };
    }

    function modifierList(event) {
      const altGraph = Boolean(event && typeof event.getModifierState === "function" && event.getModifierState("AltGraph"));
      return [
        event && event.altKey && !altGraph ? "Alt" : null,
        event && event.ctrlKey && !altGraph ? "Ctrl" : null,
        event && event.metaKey ? "Meta" : null,
        event && event.shiftKey ? "Shift" : null,
      ].filter(Boolean);
    }

    const POINTER_BUTTONS = ["left", "middle", "right"];

    /**
     * Qué hace una tecla con la vista en vivo enfocada: { type: "key", key } va a la página (carácter,
     * tecla con nombre o combinación «Ctrl+a»); { browser } es del navegador (recargar, atrás, adelante,
     * ir a la barra, copiar); null la deja pasar (Ctrl+V llega como `paste`). AltGr (Ctrl+Alt en
     * Windows) escribe su carácter: con él salen @, #, € o [ en un teclado español.
     */
    function liveKey(event) {
      if (!event || event.isComposing) return null;
      const key = event.key;
      if (typeof key !== "string" || key === "" || key === "Dead" || key === "Unidentified" || key === "Process") return null;
      if (["Control", "Shift", "Alt", "Meta", "CapsLock", "AltGraph", "NumLock", "ScrollLock", "ContextMenu", "OS"].includes(key)) return null;
      const altGraph = typeof event.getModifierState === "function" && event.getModifierState("AltGraph");
      const ctrl = !altGraph && Boolean(event.ctrlKey || event.metaKey);
      const alt = !altGraph && Boolean(event.altKey);
      const lower = key.length === 1 ? key.toLowerCase() : key;
      if ((key === "F5" && !alt) || (ctrl && !alt && lower === "r")) return { browser: event.shiftKey ? "reload-hard" : "reload" };
      if (key === "F3" && !alt && !ctrl) return { browser: event.shiftKey ? "find-prev" : "find-next" };
      // Tab y Shift+Tab son de la página: F6 (como en un navegador) saca el foco a la barra de dirección.
      if (key === "F6" && !ctrl && !alt) return { browser: "address" };
      if (alt && !ctrl && key === "ArrowLeft") return { browser: "back" };
      if (alt && !ctrl && key === "ArrowRight") return { browser: "forward" };
      if (ctrl && lower === "l") return { browser: "address" };
      if (ctrl && !alt && !event.shiftKey && lower === "f") return { browser: "find" };
      if (ctrl && !alt && lower === "t") return { browser: event.shiftKey ? "reopen" : "newtab" };
      if (ctrl && !event.shiftKey && lower === "w") return { browser: "closetab" };
      if (ctrl && lower === "v") return null;
      if (ctrl && lower === "c" && !event.shiftKey) return { browser: "copy" };
      // Zoom como en un navegador (Ctrl + / Ctrl - / Ctrl 0) y captura (Ctrl+Shift+S).
      if (ctrl && !alt && (key === "+" || key === "=")) return { browser: "zoom-in" };
      if (ctrl && !alt && (key === "-" || key === "_")) return { browser: "zoom-out" };
      if (ctrl && !alt && key === "0") return { browser: "zoom-reset" };
      if (ctrl && !alt && event.shiftKey && lower === 'i') return { browser: 'inspector' };
      if (ctrl && event.shiftKey && lower === "s") return { browser: "capture" };
      if ([...key].length === 1) {
        if (!ctrl && !alt) return { type: "key", key };
        const mods = modifierList(event).filter((m) => m !== "Meta" || !event.ctrlKey);
        return { type: "key", key: mods.join("+") + "+" + lower };
      }
      if (!NAMED_KEYS.has(key)) return null;
      const mods = modifierList(event);
      return { type: "key", key: mods.length ? mods.join("+") + "+" + key : key };
    }

    /**
     * Fila de entrada hacia la página: va en orden y en lotes (mientras un pedido viaja, lo que llega se
     * junta para el siguiente). Del puntero en movimiento sale solo la última posición, como mucho cada
     * `moveMs`, y siempre antes de un clic.
     */
    function createInputQueue(send, options) {
      const opts = options || {};
      // Movimiento con rAF (fluido a 60+ fps); `setTimeout` inyectado (tests) se respeta tal cual.
      const scheduleMove = (fn) => {
        if (opts.setTimeout) return opts.setTimeout(fn, opts.moveMs !== undefined ? opts.moveMs : LIVE.moveMs);
        return frameScheduler(opts)(fn);
      };
      const onError = opts.onError || (() => {});
      const queue = [];
      let busy = false;
      let move = null;
      let moveTimer = null;
      let closed = false;
      const pump = () => {
        if (busy || closed || !queue.length) return;
        busy = true;
        const batch = queue.splice(0, LIVE.batch);
        Promise.resolve().then(() => send(batch)).catch(onError).then(() => {
          busy = false;
          pump();
        });
      };
      const takeMove = () => {
        if (move) { queue.push(move); move = null; }
      };
      return {
        push(event) {
          if (closed || !event) return;
          if (event.type === "mouse" && event.action === "move") {
            move = event;
            if (moveTimer === null) moveTimer = scheduleMove(() => { moveTimer = null; takeMove(); pump(); });
            return;
          }
          takeMove();
          queue.push(event);
          pump();
        },
        close() { closed = true; queue.length = 0; move = null; },
        size: () => queue.length + (move ? 1 : 0),
      };
    }

    /**
     * Dibuja los cuadros en un canvas sin parpadeo: decodifica fuera del hilo principal
     * (createImageBitmap) y, si llegan más rápido de lo que se dibujan, solo el último.
     */
    function createPainter(getCanvas, decode) {
      let busy = false;
      let next = null;
      let disposed = false;
      const draw = async (bytes) => {
        busy = true;
        try {
          const bitmap = await decode(bytes);
          const canvas = getCanvas();
          if (!disposed && canvas && bitmap) {
            if (canvas.width !== bitmap.width) canvas.width = bitmap.width;
            if (canvas.height !== bitmap.height) canvas.height = bitmap.height;
            const context = canvas.getContext("2d");
            if (context) context.drawImage(bitmap, 0, 0);
          }
          if (bitmap && typeof bitmap.close === "function") bitmap.close();
          return Boolean(bitmap);
        } catch (_) {
          return false;
        } finally {
          busy = false;
          if (next && !disposed) {
            const pending = next;
            next = null;
            pending.resolve(draw(pending.bytes));
          }
        }
      };
      return {
        paint(bytes) {
          if (disposed) return Promise.resolve(false);
          if (!busy) return draw(bytes);
          if (next) next.resolve(false);
          return new Promise((resolve) => { next = { bytes, resolve }; });
        },
        dispose() { disposed = true; if (next) { next.resolve(false); next = null; } },
      };
    }

    /** Abre la vista en vivo de una sesión; devuelve cómo cortarla. `onEnd` recibe { status } o { error }. */
    function openLiveStream(fetchImpl, session, handlers) {
      const controller = typeof AbortController === "function" ? new AbortController() : null;
      let ended = false;
      const end = (info) => { if (!ended) { ended = true; handlers.onEnd(info || {}); } };
      (async () => {
        const response = await fetchImpl(STREAM_URL + "?session=" + encodeURIComponent(session), { cache: "no-store", ...(controller ? { signal: controller.signal } : {}) });
        if (!response || !response.ok || !response.body) { end({ status: response ? response.status : 0 }); return; }
        const reader = response.body.getReader();
        const parser = createStreamParser(handlers.onMessage);
        for (;;) {
          const chunk = await reader.read();
          if (chunk.done) break;
          parser.push(chunk.value);
        }
        end({ status: 200, eof: true });
      })().catch((error) => end({ error }));
      return () => {
        ended = true;
        if (controller) controller.abort();
      };
    }

    /**
     * La vista en vivo por WebSocket, con los mismos mensajes que el stream. El `fetch` que no termina
     * ocupaba una de las 6 conexiones por servidor que el navegador permite y, con las que DSH ya tiene
     * abiertas, el resto de la interfaz quedaba en cola (en vivo, 3080: nada respondía con el Navegador
     * abierto). Un WebSocket no usa ese cupo. Si no llega a abrir (un DSH sin la ruta, o la sesión ya
     * cerrada), se usa el stream, que además informa el estado HTTP (404, 410).
     */
    function openLiveSocket(session, handlers, env) {
      let ended = false;
      let opened = false;
      let fallbackClose = null;
      let socket;
      const end = (info) => { if (!ended) { ended = true; handlers.onEnd(info || {}); } };
      try {
        const scheme = env.location.protocol === "https:" ? "wss://" : "ws://";
        socket = new env.WebSocket(scheme + env.location.host + LIVE_SOCKET_URL + "?session=" + encodeURIComponent(session));
      } catch (_) {
        return env.fallback(session, handlers);
      }
      socket.binaryType = "arraybuffer";
      const parser = createStreamParser(handlers.onMessage);
      socket.onopen = () => { opened = true; };
      socket.onmessage = (event) => { if (!ended) parser.push(new Uint8Array(event.data)); };
      socket.onerror = () => { /* llega también onclose */ };
      socket.onclose = (event) => {
        if (ended) return;
        if (!opened) { fallbackClose = env.fallback(session, handlers); return; }
        end({ status: event.code === 1000 ? 200 : 0, eof: true, code: event.code });
      };
      return () => {
        ended = true;
        if (fallbackClose) fallbackClose();
        try { socket.close(); } catch (_) { /* nada */ }
      };
    }

    async function rpc(method, payload, fetchImpl) {
      const doFetch = fetchImpl || (typeof fetch === "function" ? fetch : null);
      if (!doFetch) throw new Error("fetch no disponible");
      const response = await doFetch(CONTROL_PATH, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ type: "client-request", rpcId: "nav-" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), method: "dsh-browser/" + method, payload: payload || {} }),
      });
      if (!response || !response.ok) throw new Error(response && response.status === 404 ? "falta reiniciar CLDESH para activar el navegador" : "HTTP " + (response ? response.status : "?"));
      const reply = await response.json();
      if (!reply || reply.type !== "server-response" || !reply.result) throw new Error("respuesta inválida");
      if (reply.result.ok !== true) {
        const error = new Error((reply.result.error && reply.result.error.message) || "falló la acción");
        error.code = reply.result.error && reply.result.error.code;
        throw error;
      }
      return reply.result.value;
    }

    /**
     * Estado compartido de la observación (SSE de BrowserSkill). Pide capturas solo mientras algún
     * panel está a la vista (`acquire({ thumbnails: true })`): el plugin captura periódicamente solo si
     * alguien mira. Sin paneles alcanza con saber qué navegadores hay.
     */
    function createObservationStore(deps) {
      const listeners = new Set();
      let snapshot = { available: true, connected: false, sessions: [] };
      let source = null;
      let sourceMode = null;
      let holders = 0;
      let viewers = 0;
      let retry = 0;
      let retryTimer = null;
      const emit = () => { for (const l of [...listeners]) { try { l(); } catch (_) { /* nada */ } } };
      const set = (next) => { snapshot = { ...snapshot, ...next }; emit(); };
      const upsert = (session) => {
        const rest = snapshot.sessions.filter((s) => s.sessionId !== session.sessionId);
        set({ sessions: [...rest, session] });
      };
      const handle = (event) => {
        if (!event || typeof event.type !== "string") return;
        if (event.type === "snapshot") set({ sessions: Array.isArray(event.sessions) ? event.sessions : [], available: event.available !== false, loaded: true });
        else if (event.type === "upsert" && event.session) upsert(event.session);
        else if (event.type === "remove" && event.session) set({ sessions: snapshot.sessions.filter((s) => s.sessionId !== event.session.sessionId) });
        else if (event.type === "availability") set({ available: event.available !== false });
        else if (event.type === "reset") set({ sessions: [] });
      };
      const connect = () => {
        const mode = viewers > 0 ? "1" : "0";
        if (source && sourceMode === mode) return;
        close();
        if (holders === 0) return;
        try {
          source = deps.eventSourceFactory(EVENTS_URL + "?thumbnails=" + mode);
          sourceMode = mode;
        } catch (_) {
          source = null;
          return;
        }
        source.onopen = () => { retry = 0; set({ connected: true }); };
        source.onmessage = (message) => {
          try { handle(JSON.parse(message.data)); } catch (_) { /* evento dañado: se ignora */ }
        };
        source.onerror = () => {
          close();
          set({ connected: false });
          if (holders > 0 && retryTimer === null) {
            retryTimer = deps.setTimeout(() => { retryTimer = null; connect(); }, RECONNECT_MS[Math.min(retry++, RECONNECT_MS.length - 1)]);
          }
        };
      };
      function close() {
        if (!source) return;
        try { source.close(); } catch (_) { /* nada */ }
        source = null;
        sourceMode = null;
      }
      return {
        getSnapshot: () => snapshot,
        subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
        acquire(options) {
          const thumbnails = Boolean(options && options.thumbnails);
          holders += 1;
          if (thumbnails) viewers += 1;
          connect();
          let released = false;
          return () => {
            if (released) return;
            released = true;
            holders = Math.max(0, holders - 1);
            if (thumbnails) viewers = Math.max(0, viewers - 1);
            if (holders === 0) {
              if (retryTimer !== null) { deps.clearTimeout(retryTimer); retryTimer = null; }
              close();
              set({ connected: false });
            } else {
              connect();
            }
          };
        },
        mode: () => sourceMode,
        handle,
      };
    }

    function useStore(store) {
      return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
    }

    const SERVERS_POLL_MS = 3000;
    // Un servidor levantado por el agente tarda en aparecer, pero la mayoría de las vueltas no traen nada
    // nuevo: cada respuesta idéntica duplica la espera hasta IDLE_POLL_MS. Con la pestaña oculta ya no se
    // consulta (se ve más abajo), y al volver se lee en el acto.
    const SERVERS_IDLE_POLL_MS = 30000;
    const NO_SERVERS = Object.freeze([]);
    /** Marca de la entrada «página del proyecto» en la lista (no es una dirección que se pueda abrir). */
    const PROJECT_URL_PREFIX = "dsh-project:";

    /**
     * Servidores locales de cada conversación (los que levantó el agente). Se consulta solo mientras algo
     * los muestra y la página está a la vista; quien deja de mirar corta la consulta.
     */
    function createServersStore(deps) {
      const entries = new Map();
      const visible = () => typeof document === "undefined" || document.visibilityState !== "hidden";
      const state = { visibilityListener: null };
      const notify = (entry) => { for (const l of [...entry.listeners]) { try { l(); } catch (_) { /* nada */ } } };
      const same = (a, b) => a.length === b.length && a.every((s, i) => s.url === b[i].url && s.label === b[i].label && s.origin === b[i].origin && (!s.project || JSON.stringify(s.pages) === JSON.stringify(b[i].pages)));
      /** Intervalo siguiente: base mientras hay servidores reales (o cambió algo), espaciado con vueltas idénticas. */
      const pace = (entry, changed) => {
        const hasServer = entry.servers.some((server) => !server.project);
        entry.streak = changed || hasServer ? 0 : (entry.streak || 0) + 1;
        return Math.min(SERVERS_IDLE_POLL_MS, SERVERS_POLL_MS * 2 ** Math.max(0, entry.streak - 1));
      };
      const poll = async (conversationId, entry) => {
        entry.timer = null;
        if (!entry.listeners.size) return;
        if (entry.pending) { entry.again = true; return; }
        // Oculta no se consulta ni se programa: visibilitychange despierta con wakeAll al volver.
        if (!visible()) return;
        entry.pending = true;
        let delay = SERVERS_POLL_MS;
        try {
          const value = await deps.rpc("servers", { conversationId });
          let list = Array.isArray(value && value.servers) ? value.servers.filter((s) => s && typeof s.url === "string") : NO_SERVERS;
          // Un servidor del chat también puede ser una API sin página de inicio.
          const pages = value && value.project && Array.isArray(value.project.entries) ? value.project.entries.filter((p) => typeof p === "string" && p) : [];
          const main = pages.find((page) => /(?:^|\/)index\.html?$/iu.test(page));
          if (main) list = [projectItem(pages, main, value.project), ...list];
          const changed = !same(list, entry.servers);
          if (changed) { entry.servers = list.length ? list : NO_SERVERS; }
          delay = pace(entry, changed);
          if (changed) notify(entry);
        } catch (_) { /* servidor viejo o reiniciando: se reintenta en la próxima vuelta */ }
        entry.pending = false;
        if (!entry.listeners.size) { entry.again = false; return; }
        if (entry.again) {
          entry.again = false;
          if (visible()) return poll(conversationId, entry);
        }
        if (visible() && entry.timer === null) entry.timer = deps.setTimeout(() => poll(conversationId, entry), delay);
      };
      const wake = (conversationId, entry) => {
        if (!entry.listeners.size || !visible()) return;
        if (entry.timer !== null) { if (deps.clearTimeout) deps.clearTimeout(entry.timer); entry.timer = null; }
        poll(conversationId, entry);
      };
      const store = {
        get(conversationId) {
          const entry = entries.get(conversationId);
          return entry ? entry.servers : NO_SERVERS;
        },
        /** Al volver a la pestaña se consulta ya, sin esperar lo que faltaba del intervalo espaciado. */
        wakeAll() {
          for (const [conversationId, entry] of entries) wake(conversationId, entry);
        },
        subscribe(conversationId, listener) {
          if (!conversationId) return () => {};
          let entry = entries.get(conversationId);
          if (!entry) { entry = { listeners: new Set(), servers: NO_SERVERS, timer: null, streak: 0, pending: false, again: false }; entries.set(conversationId, entry); }
          entry.listeners.add(listener);
          // Al volver a la pestaña, lo que quedó esperando vuelve a consultarse en el acto (una vez por store).
          if (!state.visibilityListener && typeof document !== "undefined" && typeof document.addEventListener === "function") {
            state.visibilityListener = () => {
              if (visible()) { store.wakeAll(); return; }
              // Oculta: se cancelan las vueltas ya programadas; al volver wakeAll consulta en el acto.
              for (const entry of entries.values()) {
                if (entry.timer !== null) { if (deps.clearTimeout) deps.clearTimeout(entry.timer); entry.timer = null; }
              }
            };
            document.addEventListener("visibilitychange", state.visibilityListener);
          }
          if (entry.timer === null && entry.listeners.size === 1) poll(conversationId, entry);
          return () => {
            entry.listeners.delete(listener);
            if (!entry.listeners.size && entry.timer !== null) { deps.clearTimeout(entry.timer); entry.timer = null; }
          };
        },
      };
      return store;
    }

    function useServers(store, conversationId) {
      const subscribe = React.useCallback((listener) => (store ? store.subscribe(conversationId, listener) : () => {}), [store, conversationId]);
      const read = () => (store && conversationId ? store.get(conversationId) : NO_SERVERS);
      return React.useSyncExternalStore(subscribe, read, read);
    }

    /** «localhost:5173» (más la ruta si la hay) para mostrar un servidor. */
    function serverLabel(server) {
      if (server && server.project) return server.entry;
      try {
        const url = new URL(server.url);
        const path = url.pathname && url.pathname !== "/" ? url.pathname : "";
        return url.host + path;
      } catch (_) {
        return String((server && server.url) || "");
      }
    }

    /**
     * La página principal del proyecto como una entrada más de la lista de servidores. No tiene
     * dirección hasta abrirla: `resolveServerUrl` arranca el servidor del proyecto (127.0.0.1, solo
     * lectura, con recarga en vivo) y la devuelve.
     */
    function projectItem(pages, entry, { id, origin }) {
      return { url: PROJECT_URL_PREFIX + (id ? id + ':' : '') + entry, projectId: id, origin, project: true, entry, pages: pages.slice(0, 20), label: "Página principal del proyecto, servida con recarga en vivo" };
    }

    /** Si alguna pestaña ya muestra esa página del proyecto (servida en 127.0.0.1). */
    function projectOpenIn(tabs, entry, origin) {
      if (!origin) return false;
      return (tabs || []).some((tab) => {
        try {
          const page = new URL(String(tab.url || ""));
          return page.origin === origin && decodeURIComponent(page.pathname) === "/" + entry;
        } catch (_) {
          return false;
        }
      });
    }

    /** La dirección a abrir: la del servidor, o la que da `project-open` para la página del proyecto. */
    async function resolveServerUrl(server, conversationId, rpc) {
      if (!server || !server.project) return server ? server.url : "";
      const value = await rpc("project-open", { conversationId, entry: server.entry, projectId: server.projectId });
      if (!value || typeof value.url !== "string") throw new Error("no se pudo servir el proyecto");
      return value.url;
    }

    /** `http://localhost:5173` de una dirección; "" si no se puede leer. */
    function originOf(value) {
      try {
        const origin = new URL(String(value || "")).origin;
        return origin && origin !== "null" ? origin : "";
      } catch (_) {
        return "";
      }
    }

    /**
     * Nombre de una pestaña: su título; si no tiene o es la misma dirección (una página sin <title>, un
     * JSON), «localhost:5173/ruta» como en la franja de servidores.
     */
    function tabLabel(tab) {
      const title = tab && typeof tab.title === "string" ? tab.title.trim() : "";
      const url = tab && typeof tab.url === "string" ? tab.url.trim() : "";
      if (!url || url === "about:blank") return title && title !== "about:blank" ? title : "Pestaña nueva";
      const bare = (text) => text.replace(/^[a-z][a-z0-9+.-]*:\/\//iu, "").replace(/\/+$/u, "");
      if (title && bare(title) !== bare(url)) return title;
      return serverLabel({ url });
    }

    /**
     * La pestaña activa mientras no tiene contenido: about:blank, sin URL o «Pestaña nueva».
     * Devolver su id deja que una dirección o un servidor la usen en vez de sumar otra y dejar esta
     * huérfana. Con contenido devuelve null: ahí la acción abre otra y no pisa la página que se ve.
     */
    /**
     * Pestañas que desaparecieron entre dos listas, para Ctrl+Mayús+T. La activa queda primera.
     * about:blank y las direcciones que no son http(s) no se reabren. Tope de 10, sin repetir la URL.
     */
    function rememberClosedTabs(previous, next, stack) {
      const prev = Array.isArray(previous) ? previous : [];
      const list = Array.isArray(next) ? next : [];
      const ids = new Set(list.map((tab) => tab && tab.tabId));
      const gone = prev.filter((tab) => tab && !ids.has(tab.tabId));
      const active = gone.find((tab) => tab.active);
      const ordered = active ? [active, ...gone.filter((tab) => tab !== active)] : gone;
      let closed = Array.isArray(stack) ? stack : [];
      for (const tab of ordered.toReversed()) {
        const address = typeof tab.url === "string" ? tab.url.trim() : "";
        if (!/^https?:/iu.test(address)) continue;
        const title = typeof tab.title === "string" ? tab.title : "";
        closed = [{ url: address, title }, ...closed.filter((item) => item && item.url !== address)].slice(0, 10);
      }
      return closed;
    }

    /** Saca la pestaña a reabrir. Si abrirla falla, `restoreClosedTab` la devuelve al frente. */
    function takeClosedTab(stack) {
      const list = Array.isArray(stack) ? stack : [];
      if (!list.length) return { stack: list, item: null };
      return { stack: list.slice(1), item: list[0] };
    }

    function restoreClosedTab(stack, item) {
      const list = Array.isArray(stack) ? stack : [];
      if (!item || typeof item.url !== "string" || item.url === "") return list;
      return [item, ...list.filter((entry) => entry && entry.url !== item.url)].slice(0, 10);
    }

    function blankTabId(tabs) {
      const list = Array.isArray(tabs) ? tabs : [];
      const current = list.find((tab) => tab && tab.active) || null;
      if (!current || current.virtual || current.tabId === undefined) return null;
      const url = typeof current.url === "string" ? current.url.trim() : "";
      return !url || url === "about:blank" ? current.tabId : null;
    }

    /** Qué hacer con una dirección pedida desde la barra o un chip: abrir navegador, reusar o abrir pestaña. */
    function openDecision(tabs, sessionId) {
      if (!sessionId) return "start";
      return blankTabId(tabs) === null ? "create" : "navigate";
    }

    /** Pide abrir una dirección en el Navegador (panel incluido); en pestaña nueva si ya hay uno. */
    function openInBrowser(url, conversationId) {
      if (typeof window === "undefined" || typeof window.dispatchEvent !== "function" || typeof CustomEvent !== "function") return;
      window.dispatchEvent(new CustomEvent("dsh:open-browser", { detail: { url, newTab: true, ...(conversationId ? { sessionId: conversationId } : {}) } }));
    }

    /** Última captura cargada: la nueva se precarga y reemplaza a la anterior sin parpadeo. */
    function useFrame(attachmentId) {
      const [shown, setShown] = React.useState(null);
      React.useEffect(() => {
        if (!attachmentId || typeof Image !== "function") return undefined;
        const url = THUMBNAIL_URL + encodeURIComponent(attachmentId);
        let cancelled = false;
        const image = new Image();
        image.onload = () => { if (!cancelled) setShown(url); };
        image.src = url;
        return () => { cancelled = true; };
      }, [attachmentId]);
      return shown;
    }

    const Icon = {
      back: () => h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M10 3.5L5.5 8l4.5 4.5", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" })),
      forward: () => h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M6 3.5L10.5 8 6 12.5", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round" })),
      reload: () => h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M12.8 6.2A5 5 0 1 0 13 9.5M13 3v3.4H9.6", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" })),
      stop: () => h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M4.5 4.5l7 7M11.5 4.5l-7 7", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" })),
      plus: () => h("svg", { width: 13, height: 13, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M8 3v10M3 8h10", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" })),
      close: () => h("svg", { width: 12, height: 12, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M4 4l8 8M12 4l-8 8", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round" })),
      external: () => h("svg", { width: 11, height: 11, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M6 3.5h6.5V10M12.5 3.5L4 12", fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round" })),
      fit: () => h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M2.5 6V3.5a1 1 0 0 1 1-1H6M10 2.5h2.5a1 1 0 0 1 1 1V6M13.5 10v2.5a1 1 0 0 1-1 1H10M6 13.5H3.5a1 1 0 0 1-1-1V10", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" })),
      lock: () => h("svg", { width: 12, height: 12, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M4.5 7V5.2a3.5 3.5 0 0 1 7 0V7M3.8 7h8.4a.8.8 0 0 1 .8.8v5.4a.8.8 0 0 1-.8.8H3.8a.8.8 0 0 1-.8-.8V7.8a.8.8 0 0 1 .8-.8z", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinejoin: "round" })),
      home: () => h("svg", { width: 12, height: 12, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M2.5 7.5L8 3l5.5 4.5M4 6.5v6.5h3v-3.5h2V13h3V6.5", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" })),
      warn: () => h("svg", { width: 12, height: 12, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M8 2.5l6 10.5H2L8 2.5zM8 6.5v3M8 11.3v.2", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" })),
      more: () => h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("circle", { cx: 3.5, cy: 8, r: 1.3, fill: "currentColor" }), h("circle", { cx: 8, cy: 8, r: 1.3, fill: "currentColor" }), h("circle", { cx: 12.5, cy: 8, r: 1.3, fill: "currentColor" })),
      trash: () => h("svg", { width: 14, height: 14, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.7 8.7a1 1 0 0 0 1 .8h4.6a1 1 0 0 0 1-.8l.7-8.7M6.8 7v4.5M9.2 7v4.5", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" })),
      desktop: () => h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M2.5 3.5h11a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1zM6 14h4M8 11.5V14", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" })),
      phone: () => h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M5.2 1.8h5.6a1 1 0 0 1 1 1v10.4a1 1 0 0 1-1 1H5.2a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1zM7 12.2h2", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round" })),
      camera: () => h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M2.5 5.2a1 1 0 0 1 1-1h1.8l1-1.5h3.4l1 1.5h1.8a1 1 0 0 1 1 1v6.6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V5.2z", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinejoin: "round" }), h("circle", { cx: 8, cy: 8.4, r: 2.3, fill: "none", stroke: "currentColor", strokeWidth: 1.4 })),
      folder: () => h("svg", { width: 14, height: 14, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M1.8 4.2a1.2 1.2 0 0 1 1.2-1.2h3.1l1.4 1.5H13a1.2 1.2 0 0 1 1.2 1.2v6.1a1.2 1.2 0 0 1-1.2 1.2H3a1.2 1.2 0 0 1-1.2-1.2V4.2z", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinejoin: "round" })),
      importTabs: () => h("svg", { width: 15, height: 15, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M8 2.2v7.2M5.2 6.8L8 9.6l2.8-2.8M2.5 11.2v1.6a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-1.6", fill: "none", stroke: "currentColor", strokeWidth: 1.5, strokeLinecap: "round", strokeLinejoin: "round" })),
      cite: () => h("svg", { width: 14, height: 14, viewBox: "0 0 16 16", "aria-hidden": "true" }, h("path", { d: "M3 3.5h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H6.5L3.5 14v-2.5H3a1 1 0 0 1-1-1v-6a1 1 0 0 1 1-1z", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinejoin: "round" })),
      globe: (props) => {
        const size = (props && props.size) || 16;
        return h("svg", { width: size, height: size, viewBox: "0 0 16 16", "aria-hidden": "true", className: props && props.className },
          h("circle", { cx: 8, cy: 8, r: 6.2, fill: "none", stroke: "currentColor", strokeWidth: 1.3 }),
          h("path", { d: "M1.8 8h12.4M8 1.8c1.8 1.7 2.7 3.8 2.7 6.2S9.8 12.5 8 14.2C6.2 12.5 5.3 10.4 5.3 8S6.2 3.5 8 1.8z", fill: "none", stroke: "currentColor", strokeWidth: 1.2 }));
      },
    };

    /**
     * Qué tipo de conexión muestra la barra: https con prueba CDP, un servidor local
     * (localhost, 127.x) como «local», y http hacia afuera como «No seguro».
     */
    function certificateDate(seconds) {
      const date = new Date(Number(seconds) * 1000);
      return Number.isFinite(seconds) && seconds > 0 && Number.isFinite(date.getTime()) ? date.toLocaleString("es") : "No informado";
    }

    function connectionInfo(url, security, tabId, sessionId) {
      let parsed;
      try { parsed = new URL(String(url || "")); } catch (_) { return { kind: "none", label: "" }; }
      if (parsed.protocol === "https:") {
        const matches = security && String(security.tabId) === String(tabId) && security.security?.url === String(url)
          && (sessionId === undefined || security.sessionId === sessionId);
        const proof = matches ? security.security : null;
        if (proof && proof.scheme_is_cryptographic === true && proof.state === "secure" && proof.certificate_error !== true) return { kind: "secure", label: "Conexión segura; certificado validado" };
        if (proof && (proof.state === "insecure" || proof.state === "insecure-broken" || proof.certificate_error === true)) return { kind: "insecure", label: "Conexión HTTPS con problemas de seguridad" };
        return { kind: "unknown", label: "Seguridad de la conexión sin verificar; haz clic para consultar" };
      }
      if (parsed.protocol !== "http:") return { kind: "none", label: "" };
      const host = parsed.hostname;
      if (host === "localhost" || host.endsWith(".localhost") || /^127\./u.test(host) || host === "[::1]") return { kind: "local", label: "Servidor local de esta computadora" };
      return { kind: "insecure", label: "No seguro: la conexión no está cifrada (http)" };
    }

    function personalBrowserTarget(currentUrl) {
      if (typeof currentUrl !== "string" || !/^https?:\/\//iu.test(currentUrl)) return "";
      try {
        const parsed = new URL(currentUrl);
        return parsed.username || parsed.password ? "" : currentUrl;
      } catch (_) {
        return "";
      }
    }

    // «Abrir en mi navegador»: el nombre no cambia con el estado (uno que cambia no se anuncia de forma
    // confiable), y el aviso del pedido en curso va al pie, que es la única región de estado del panel.
    const OPEN_PERSONAL_LABEL = "Abrir en mi navegador";
    const OPEN_PERSONAL_BUSY = "Abriendo en tu navegador personal…";

    /**
     * Estado del botón mientras el pedido viaja. No se deshabilita: `disabled` lo saca del orden de
     * tabulación y el foco se pierde a mitad del pedido; el estado va en `aria-busy` y `aria-disabled`
     * (que sí se anuncian y dejan el botón enfocable) y la activación se corta en el manejador.
     */
    function openPersonalButtonState(hasTarget, opening) {
      return { disabled: !hasTarget && !opening, busy: Boolean(opening), status: opening ? OPEN_PERSONAL_BUSY : "" };
    }

    const PERMISSION_NAMES = Object.freeze({
      geolocation: "Ubicación", camera: "Cámara", microphone: "Micrófono", notifications: "Notificaciones",
      "clipboard-read": "Leer el portapapeles", "clipboard-write": "Escribir en el portapapeles", "display-capture": "Compartir pantalla",
    });
    const PERMISSION_STATES = Object.freeze({ granted: "Permitido", denied: "Bloqueado", prompt: "Requiere autorización", unsupported: "No compatible" });
    function permissionRows(report) {
      return Object.entries(PERMISSION_NAMES).map(([name, label]) => {
        const state = (Array.isArray(report?.permissions) ? report.permissions : []).find((item) => item?.name === name)?.state;
        const known = Object.hasOwn(PERMISSION_STATES, state);
        return { name, label, state: known ? state : "unknown", text: known ? PERMISSION_STATES[state] : "Sin comprobar" };
      });
    }

    /** Consultas independientes: un navegador sin diagnóstico de permisos aún puede informar su TLS. */
    async function readSiteDiagnostics(rpcCall, session, tabId, url) {
      const replies = await Promise.allSettled(["security", "permissions"].map((method) => Promise.resolve().then(() => rpcCall(method, { session, tabId }))));
      const expectedUrl = url || "about:blank";
      const valid = (reply) => {
        if (reply.status === "rejected") return { error: String(reply.reason?.message || reply.reason || "No se pudo consultar") };
        const value = reply.value;
        return value && String(value.tab_id) === String(tabId) && (value.url === url || value.url === expectedUrl)
          ? value : { error: "La pestaña cambió durante la consulta. Vuelve a comprobar." };
      };
      return { security: valid(replies[0]), permissions: valid(replies[1]) };
    }

    /** Punto como fracción del cuadro, acotado a sus bordes (un arrastre puede salir de la vista). */
    function clampedFraction(rect, clientX, clientY) {
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) return null;
      const clamp = (v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000;
      return { x: clamp((clientX - rect.left) / rect.width), y: clamp((clientY - rect.top) / rect.height) };
    }

    /**
     * Vista en vivo del navegador interno: el screencast de la pestaña activa dibujado en un canvas, y el
     * puntero, la rueda y el teclado van directo a la página (sin buscar elementos ni pasar por las
     * herramientas del agente). La página se dibuja al tamaño de esta vista y se reacomoda al cambiarlo.
     */
    /**
     * Dónde poner el menú del clic derecho para que quepa en la vista. Si el clic está cerca del
     * borde, el menú se corre hacia adentro en vez de quedar cortado.
     */
    function placeContextMenu(rect, clientX, clientY, menuWidth = 240, menuHeight = 260) {
      if (!rect || !(rect.width > 0) || !(rect.height > 0)) return { left: 8, top: 8 };
      let left = clientX - rect.left;
      let top = clientY - rect.top;
      if (left + menuWidth > rect.width) left = rect.width - menuWidth - 4;
      if (top + menuHeight > rect.height) top = rect.height - menuHeight - 4;
      return { left: Math.max(4, Math.round(left)), top: Math.max(4, Math.round(top)) };
    }

    /** Menú del clic derecho, el mismo en la vista en vivo y en la de capturas. */
    function pageContextMenu(menu, { canGoBack, canGoForward, onAction, onClose }) {
      if (!menu) return null;
      return h("div", {
        "data-dsh-browser-menu": "",
        "data-dsh-browser-context": "",
        role: "menu",
        "aria-label": "Acciones de la página",
        style: { left: menu.left + "px", top: menu.top + "px" },
        onPointerDown: (event) => { if (typeof event.stopPropagation === "function") event.stopPropagation(); },
        onKeyDown: (event) => {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); return; }
          menuArrowKeys(event);
        },
      },
        h("button", { type: "button", role: "menuitem", autoFocus: true, disabled: canGoBack === false, onClick: () => onAction("back") }, "Atrás"),
        h("button", { type: "button", role: "menuitem", disabled: canGoForward === false, onClick: () => onAction("forward") }, "Adelante"),
        h("button", { type: "button", role: "menuitem", onClick: () => onAction("reload") }, "Recargar"),
        menu.url ? h("button", { type: "button", role: "menuitem", onClick: () => onAction("open-tab", menu.url) }, "Abrir enlace en otra pestaña") : null,
        menu.url ? h("button", { type: "button", role: "menuitem", onClick: () => onAction("open-user", menu.url) }, "Abrir enlace en mi navegador") : null,
        menu.url ? h("button", { type: "button", role: "menuitem", onClick: () => onAction("copy-link", menu.url) }, "Copiar enlace") : null,
        h("button", { type: "button", role: "menuitem", onClick: () => onAction("copy-address") }, "Copiar dirección"),
        menu.point && menu.inspect ? h('button', { type: 'button', role: 'menuitem', onClick: () => onAction('inspect-element') }, 'Inspeccionar elemento') : null,
        menu.point && menu.inspect ? h('button', { type: 'button', role: 'menuitem', onClick: () => onAction('cite-element') }, 'Citar elemento en el chat') : null,
        menu.point ? h("button", { type: "button", role: "menuitem", onClick: () => onAction("send-right-click") }, "Enviar clic derecho a la página") : null);
    }

    /** Menú del clic derecho sobre una pestaña: mismo patrón accesible que el de la página. */
    function tabContextMenu(menu, { canClose, onAction, onClose }) {
      if (!menu) return null;
      return h("div", {
        "data-dsh-browser-menu": "",
        "data-dsh-browser-tab-menu": "",
        role: "menu",
        "aria-label": "Acciones de la pestaña",
        style: { left: menu.left + "px", top: menu.top + "px" },
        onPointerDown: (event) => { if (typeof event.stopPropagation === "function") event.stopPropagation(); },
        onKeyDown: (event) => {
          if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onClose(); return; }
          menuArrowKeys(event);
        },
      },
        h("button", { type: "button", role: "menuitem", autoFocus: true, onClick: () => onAction("reload-tab") }, "Recargar pestaña"),
        h("button", { type: "button", role: "menuitem", onClick: () => onAction("duplicate-tab") }, "Duplicar pestaña"),
        h("button", { type: "button", role: "menuitem", onClick: () => onAction("copy-tab-address") }, "Copiar dirección"),
        h("button", { type: "button", role: "menuitem", onClick: () => onAction("open-tab-user") }, "Abrir en mi navegador"),
        h("button", { type: "button", role: "menuitem", disabled: canClose === false, onClick: () => onAction("close-tab") }, "Cerrar pestaña"));
    }

    function makeLiveView(deps) {
      return function LiveView(props) {
        const { sessionId, visible, mode } = props;
        const viewRef = React.useRef(null);
        const canvasRef = React.useRef(null);
        const propsRef = React.useRef(props);
        propsRef.current = props;
        const [status, setStatus] = React.useState("connecting");
        const [hasFrame, setHasFrame] = React.useState(false);
        const [pageVisible, setPageVisible] = React.useState(() => typeof document === "undefined" || document.visibilityState !== "hidden");
        const [loading, setLoading] = React.useState(false);
        const [dialog, setDialog] = React.useState(null);
        const [promptText, setPromptText] = React.useState("");
        // Pedido de ayuda del agente (bsk_assist request-help): una franja arriba, sin tapar la página,
        // porque la persona tiene que poder usarla (iniciar sesión, resolver un captcha…).
        const [help, setHelp] = React.useState(null);
         const [helpNote, setHelpNote] = React.useState('');
         const [agentAction, setAgentAction] = React.useState(null);
         const [helpClock, setHelpClock] = React.useState(Date.now);
         const pickingPointer = React.useRef(null);
         const diagnosticsRef = React.useRef("");
         React.useEffect(() => {
           if (!agentAction) return undefined;
           const timer = deps.setTimeout(() => setAgentAction(null), 1800);
           return () => deps.clearTimeout(timer);
         }, [agentAction]);
         React.useEffect(() => {
           if (helpSeconds(help, Date.now()) === null) return undefined;
           // El contador solo cambia una vez por segundo: se programa al borde de ese cambio (no cada 250 ms),
           // se pausa con la pestaña oculta y se corta al vencer, en vez de repintar para siempre.
           const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
           let timer = null;
           const stop = () => { if (timer !== null) { deps.clearTimeout(timer); timer = null; } };
           const schedule = () => {
             stop();
             if (hidden()) return;
             const wait = helpTickDelay(help, Date.now());
             if (wait === null) return;
             timer = deps.setTimeout(() => {
               timer = null;
               if (hidden()) return;
               setHelpClock(Date.now());
               schedule();
             }, wait);
           };
           if (!hidden() && helpTickDelay(help, Date.now()) !== null) setHelpClock(Date.now());
           schedule();
           const onVisibility = () => {
             if (hidden()) { stop(); return; }
             if (helpTickDelay(help, Date.now()) === null) return;
             setHelpClock(Date.now());
             schedule();
           };
           if (typeof document !== "undefined" && typeof document.addEventListener === "function") document.addEventListener("visibilitychange", onVisibility);
           return () => {
             stop();
             if (typeof document !== "undefined" && typeof document.removeEventListener === "function") document.removeEventListener("visibilitychange", onVisibility);
           };
         }, [help]);
        const [typing, setTyping] = React.useState(false);
        const [notice, setNotice] = React.useState("");
        const [downloadUrl, setDownloadUrl] = React.useState("");
        const [attempt, setAttempt] = React.useState(0);
        const [contextMenu, setContextMenu] = React.useState(null);
        const [pressed, setPressed] = React.useState(false);
        const [pulse, setPulse] = React.useState(null);
        const pulseTimer = React.useRef(null);
        const retryRef = React.useRef(null);
        const noticeTimer = React.useRef(null);
        const queueRef = React.useRef(null);
        const imeRef = React.useRef(null);
        const keyStateRef = React.useRef({ dead: false, composing: false });
        // Un textarea siempre cumple :focus-visible: el anillo se decide acá para que no salga con cada clic.
        const pointerFocusRef = React.useRef(false);
        const [keyFocus, setKeyFocus] = React.useState(false);
        const activeTabRef = React.useRef(null);
        const pointerRef = React.useRef({ down: false, inside: false });
        const wheelRef = React.useRef({ dx: 0, dy: 0, x: 0.5, y: 0.5, timer: null });

        // Entrada: una fila por sesión.
        React.useEffect(() => {
          if (!sessionId) return undefined;
          const queue = createInputQueue((events) => deps.rpc("input", { session: sessionId, events }), {
            onError: (e) => { if (propsRef.current.onError) propsRef.current.onError(String((e && e.message) || e)); },
          });
          queueRef.current = queue;
          return () => { queue.close(); if (queueRef.current === queue) queueRef.current = null; };
        }, [sessionId]);

        React.useEffect(() => {
          if (typeof document === "undefined" || typeof document.addEventListener !== "function") return undefined;
          const onVisibility = () => setPageVisible(document.visibilityState !== "hidden");
          document.addEventListener("visibilitychange", onVisibility);
          onVisibility();
          return () => document.removeEventListener("visibilitychange", onVisibility);
        }, []);

        React.useEffect(() => () => {
          if (pulseTimer.current !== null) deps.clearTimeout(pulseTimer.current);
          if (noticeTimer.current !== null) deps.clearTimeout(noticeTimer.current);
          const touch = pointerRef.current.touch;
          if (touch && touch.timer !== null) deps.clearTimeout(touch.timer);
          pointerRef.current.touch = null;
        }, []);

        // Cuadros, pestañas, carga y diálogos. Solo mientras la pestaña del panel está a la vista: oculta,
        // el navegador deja de mandar cuadros.
        React.useEffect(() => {
          if (!visible || !pageVisible || !sessionId) return undefined;
          let stopped = false;
          let close = null;
          let retry = 0;
          let timer = null;
          const painter = createPainter(() => canvasRef.current, deps.decodeImage);
          const connect = () => {
            close = deps.openStream(sessionId, {
              onMessage: ({ header, data }) => {
                if (stopped) return;
                retry = 0;
                if (header.type === "frame") {
                  painter.paint(data).then((ok) => {
                    if (!ok || stopped) return;
                    setHasFrame(true);
                    setStatus("live");
                  });
                } else if (header.type === "tabs" && Array.isArray(header.tabs)) {
                  const active = header.tabs.find((tab) => tab.active);
                  activeTabRef.current = active ? active.tabId : null;
                  setLoading(Boolean(active && active.loading));
                  if (propsRef.current.onTabs) propsRef.current.onTabs(header.tabs);
                } else if (header.type === "security") {
                  if (propsRef.current.onSecurity) propsRef.current.onSecurity({ tabId: header.tabId, security: header.security });
                } else if (header.type === "loading") {
                  if (header.tabId === activeTabRef.current) setLoading(Boolean(header.loading));
                } else if (header.type === "dialog") {
                  setPromptText(header.defaultPrompt || "");
                  setDialog(header);
                } else if (header.type === "dialog-closed") {
                  setDialog(null);
                } else if (header.type === "help") {
                  if (header.active === false) setHelp((current) => current?.requestId === header.requestId ? null : current);
                  else { setHelpNote(''); setHelp(header); }
                } else if (header.type === 'diagnostics') {
                  // El servidor repite los mismos contadores tras cada cambio de pestañas: solo se avisa
                  // cuando cambian, para no releer consola/red del Inspector en cada evento.
                  const key = JSON.stringify(header);
                  if (key === diagnosticsRef.current) return;
                  diagnosticsRef.current = key;
                  propsRef.current.onDiagnostics?.(header);
                } else if (header.type === "agent-action") {
                  if (header.tabId === activeTabRef.current) setAgentAction(header);
                } else if (header.type === "help-closed") {
                  setHelp((current) => (current && current.requestId === header.requestId ? null : current));
                } else if (header.type === "cursor") {
                  // Cursor CSS real de la página remota (el servidor solo manda cuando cambia).
                  if (canvasRef.current && canvasRef.current.style) canvasRef.current.style.cursor = validCursor(header.cursor);
                } else if (header.type === "download") {
                  // El navegador interno no descarga archivos. El aviso abre esa dirección en el navegador de la persona.
                  setDownloadUrl(typeof header.url === "string" ? header.url : "");
                  setNotice("Descarga bloqueada: " + (header.file || "archivo") + (header.url ? ". Abrir en mi navegador." : ""));
                  if (noticeTimer.current !== null) deps.clearTimeout(noticeTimer.current);
                  noticeTimer.current = deps.setTimeout(() => { noticeTimer.current = null; setDownloadUrl(""); setNotice(""); }, 6000);
                } else if (header.type === "closed") {
                  stopped = true;
                  setStatus("closed");
                }
              },
              onEnd: (info) => {
                if (stopped) return;
                if (info.status === 404) { stopped = true; if (propsRef.current.onUnsupported) propsRef.current.onUnsupported(); return; }
                if (info.status === 410) { stopped = true; setStatus("closed"); return; }
                setStatus("reconnecting");
                setAttempt(retry + 1);
                timer = deps.setTimeout(() => { timer = null; connect(); }, RECONNECT_MS[Math.min(retry++, RECONNECT_MS.length - 1)]);
              },
            });
          };
          // «Reintentar ahora», la red que vuelve o la pestaña que vuelve a la vista: no se espera el turno
          // de la espera creciente (llegaba a 10 s con la vista en negro).
          const now = () => {
            if (stopped || timer === null) return;
            deps.clearTimeout(timer);
            timer = null;
            retry = 0;
            connect();
          };
          retryRef.current = now;
          const onVisible = () => { if (typeof document === "undefined" || document.visibilityState === "visible") now(); };
          if (typeof window !== "undefined" && typeof window.addEventListener === "function") window.addEventListener("online", now);
          if (typeof document !== "undefined" && typeof document.addEventListener === "function") document.addEventListener("visibilitychange", onVisible);
          diagnosticsRef.current = "";
          setStatus("connecting");
          connect();
          return () => {
            stopped = true;
            retryRef.current = null;
            if (typeof window !== "undefined" && typeof window.removeEventListener === "function") window.removeEventListener("online", now);
            if (typeof document !== "undefined" && typeof document.removeEventListener === "function") document.removeEventListener("visibilitychange", onVisible);
            if (timer !== null) deps.clearTimeout(timer);
            if (close) close();
            const touch = pointerRef.current.touch;
            if (touch && touch.timer !== null) deps.clearTimeout(touch.timer);
            pointerRef.current.touch = null;
            painter.dispose();
          };
        }, [sessionId, visible, pageVisible]);

        // La página se dibuja al tamaño de la vista: al abrir, al cambiar de modo y cada vez que el panel
        // cambia de tamaño (con una espera corta para no pedir uno por cada píxel de arrastre).
        React.useEffect(() => {
          const view = viewRef.current;
          if (!visible || !pageVisible || !sessionId || !view) return undefined;
          let timer = null;
          let last = "";
          const sync = () => {
            timer = null;
            const size = liveViewport(view.clientWidth, view.clientHeight, mode, deps.devicePixelRatio(), propsRef.current.zoom);
            if (!size) return;
            const key = size.width + "x" + size.height + "@" + size.dpr;
            if (key === last) return;
            last = key;
            deps.rpc("viewport", { session: sessionId, ...size }).catch(() => { last = ""; });
          };
          const schedule = () => {
            if (timer !== null) deps.clearTimeout(timer);
            timer = deps.setTimeout(sync, LIVE.resizeMs);
          };
          sync();
          const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;
          if (observer) observer.observe(view);
          return () => {
            if (observer) observer.disconnect();
            if (timer !== null) deps.clearTimeout(timer);
          };
        }, [sessionId, visible, pageVisible, mode, props.zoom]);

        // El panel muestra «Detener» en vez de «Recargar» mientras la pestaña activa carga.
        React.useEffect(() => { if (propsRef.current.onLoading) propsRef.current.onLoading(loading); }, [loading]);

        const push = (event) => {
          if (!queueRef.current || !event) return;
          if (!(event.type === "mouse" && event.action === "move")) propsRef.current.onUserInput?.();
          queueRef.current.push(event);
        };
        const focusTyping = (byPointer = false) => {
          const target = imeRef.current || viewRef.current;
          if (target && typeof target.focus === "function") {
            pointerFocusRef.current = byPointer === true;
            try { target.focus({ preventScroll: true }); } catch (_) { /* sin foco disponible */ }
            pointerFocusRef.current = false;
          }
        };
        const clearIme = () => { if (imeRef.current) imeRef.current.value = ""; };
        const commitIme = (text) => {
          clearIme();
          if (typeof text === "string" && text) push({ type: "text", text: text.slice(0, 20000) });
        };
        const onImeInput = (event) => {
          const state = keyStateRef.current;
          if (state.composing || (event && event.nativeEvent && event.nativeEvent.isComposing)) return;
          const el = imeRef.current;
          const text = el && typeof el.value === "string" ? el.value : (event && typeof event.data === "string" ? event.data : "");
          if (!text) return;
          state.dead = false;
          commitIme(text);
        };
        const pointAt = (event) => clampedFraction(canvasRef.current && canvasRef.current.getBoundingClientRect ? canvasRef.current.getBoundingClientRect() : null, event.clientX, event.clientY);
        const mouse = (action, event) => {
          const point = pointAt(event);
          if (!point) return;
          push({ type: "mouse", action, x: point.x, y: point.y, button: POINTER_BUTTONS[event.button] || "left", clickCount: Math.min(3, Math.max(1, event.detail || 1)), modifiers: modifierList(event) });
        };
        const onPointerDown = (event) => {
          if (propsRef.current.picking) {
            event.preventDefault();
            if (event.button === 0 || event.button === undefined) {
              pickingPointer.current = event.pointerId ?? 0;
              if (event.isTrusted && event.pointerId !== undefined) event.currentTarget?.setPointerCapture?.(event.pointerId);
              focusTyping(true);
            }
            return;
          }
          if (event.pointerType === "mouse" && event.button > 2) return;
          // Un clic con el menú abierto lo cierra y no llega a la página, como en un navegador.
          if (contextMenu && (event.button === 0 || event.button === 2)) {
            event.preventDefault();
            if (typeof event.stopPropagation === "function") event.stopPropagation();
            setContextMenu(null);
            focusTyping(true);
            return;
          }
          event.preventDefault();
          focusTyping(true);
          if (event.pointerType === "touch") {
            const current = pointerRef.current.touch;
            if (current) {
              current.cancelled = true;
              if (current.timer !== null) { deps.clearTimeout(current.timer); current.timer = null; }
            } else {
              const t = { id: event.pointerId, x: event.clientX, y: event.clientY, moved: false, cancelled: false, longPressed: false, timer: null };
              pointerRef.current.touch = t;
              t.timer = deps.setTimeout(() => {
                t.timer = null;
                if (pointerRef.current.touch !== t || t.cancelled || t.moved || t.longPressed) return;
                t.longPressed = true;
                openContextMenu({ clientX: t.x, clientY: t.y, shiftKey: false, preventDefault() {}, stopPropagation() {} });
              }, 500);
            }
            if (event.currentTarget && typeof event.currentTarget.setPointerCapture === "function") {
              try { event.currentTarget.setPointerCapture(event.pointerId); } catch (_) { /* nada */ }
            }
            return;
          }
          // Clic derecho normal: NO se manda un `mouse down` huérfano que quede colgado al abrirse el
          // menú; lo abre `onContextMenu`. Con Shift, sí pasa el clic derecho real a la página.
          if (event.pointerType === "mouse" && event.button === 2 && !event.shiftKey) return;
          if (event.currentTarget && typeof event.currentTarget.setPointerCapture === "function") {
            try { event.currentTarget.setPointerCapture(event.pointerId); } catch (_) { /* nada */ }
          }
          pointerRef.current.down = true;
          // Feedback visual inmediato del clic izquierdo: pulso efímero + `data-pressed` mientras dura.
          if (event.pointerType === "mouse" && event.button === 0) {
            setPressed(true);
            const view = viewRef.current;
            const rect = view && typeof view.getBoundingClientRect === "function" ? view.getBoundingClientRect() : null;
            if (rect && rect.width > 0 && rect.height > 0) {
              setPulse({ x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)) });
              if (pulseTimer.current !== null) deps.clearTimeout(pulseTimer.current);
              pulseTimer.current = deps.setTimeout(() => { pulseTimer.current = null; setPulse(null); }, 160);
            }
          }
          mouse("down", event);
        };
        const onPointerMove = (event) => {
          if (propsRef.current.picking || pickingPointer.current !== null) return;
          if (event.pointerType === "touch") {
            const t = pointerRef.current.touch;
            if (!t || t.id !== event.pointerId || t.cancelled || t.longPressed) return;
            const dx = t.x - event.clientX;
            const dy = t.y - event.clientY;
            if (!t.moved && Math.hypot(dx, dy) < 6) return;
            if (!t.moved) {
              t.moved = true;
              if (t.timer !== null) { deps.clearTimeout(t.timer); t.timer = null; }
            }
            t.x = event.clientX;
            t.y = event.clientY;
            const point = pointAt(event);
            if (point) push({ type: "wheel", x: point.x, y: point.y, dx, dy });
            return;
          }
          const point = pointAt(event);
          if (!point) return;
          push({ type: "mouse", action: "move", x: point.x, y: point.y, modifiers: modifierList(event) });
        };
        const onPointerUp = (event) => {
          if (pickingPointer.current !== null || propsRef.current.picking) {
            const picked = pickingPointer.current !== null && pickingPointer.current === (event.pointerId ?? 0);
            pickingPointer.current = null;
            if (picked && propsRef.current.picking && event.type !== 'pointercancel') {
              const point = pointAt(event);
              if (point) propsRef.current.onInspect?.(point);
            }
            return;
          }
          if (event.pointerType === "touch") {
            const t = pointerRef.current.touch;
            if (!t || t.id !== event.pointerId) return;
            pointerRef.current.touch = null;
            if (t.timer !== null) { deps.clearTimeout(t.timer); t.timer = null; }
            if (t.cancelled || t.longPressed || t.moved || event.type === "pointercancel") return;
            mouse("down", event);
            mouse("up", event);
            return;
          }
          setPressed(false);
          if (!pointerRef.current.down) return;
          pointerRef.current.down = false;
          mouse("up", event);
        };
        // La rueda necesita un oyente no pasivo para no desplazar la barra lateral.
        React.useEffect(() => {
          const view = viewRef.current;
          if (!view || typeof view.addEventListener !== "function") return undefined;
          const onWheel = (event) => {
            event.preventDefault();
            const delta = wheelPixels(event);
            const acc = wheelRef.current;
            const point = pointAt(event);
            if (point) { acc.x = point.x; acc.y = point.y; }
            acc.dx += delta.dx;
            acc.dy += delta.dy;
            if (acc.timer !== null) return;
            acc.timer = frameScheduler(deps)(() => {
              const out = { type: "wheel", x: acc.x, y: acc.y, dx: Math.round(acc.dx), dy: Math.round(acc.dy) };
              acc.dx = 0; acc.dy = 0; acc.timer = null;
              if (out.dx || out.dy) push(out);
            });
          };
          view.addEventListener("wheel", onWheel, { passive: false });
          return () => view.removeEventListener("wheel", onWheel);
        }, [sessionId]);

        const openContextMenu = (event) => {
          event.preventDefault();
          if (typeof event.stopPropagation === "function") event.stopPropagation();
          // Shift + clic derecho: el clic derecho real ya va a la página (ver `onPointerDown`); el
          // menú del panel no se abre, para que las webapps con menú propio funcionen directo.
          if (event.shiftKey) return undefined;
          const view = viewRef.current;
          const rect = view && typeof view.getBoundingClientRect === "function" ? view.getBoundingClientRect() : null;
          const point = pointAt(event);
          const placed = placeContextMenu(rect, event.clientX, event.clientY);
          const left = placed.left;
          const top = placed.top;
          const token = (openContextMenu.seq = (openContextMenu.seq || 0) + 1);
          setContextMenu({ left, top, url: null, token, point, inspect: Boolean(propsRef.current.onInspect) });
          if (!point || !sessionId) return undefined;
          return deps.rpc("link-at", { session: sessionId, x: point.x, y: point.y }).then((value) => {
            setContextMenu((current) => current && current.token === token ? { ...current, url: value && typeof value.url === "string" ? value.url : null } : current);
          }).catch((e) => {
            if (propsRef.current.onError) propsRef.current.onError(String((e && e.message) || e));
          });
        };
        const runContextAction = (action, url) => {
          const point = contextMenu && contextMenu.point;
          setContextMenu(null);
          // «Enviar clic derecho a la página»: press+release derecho en el punto (el servidor además
          // despacha el evento `contextmenu` en la página remota).
          if (point && (action === 'inspect-element' || action === 'cite-element')) return propsRef.current.onInspect?.(point, action === 'cite-element');
          focusTyping();
          if (action === "send-right-click" && point) {
            push({ type: "mouse", action: "down", x: point.x, y: point.y, button: "right", clickCount: 1, modifiers: [] });
            push({ type: "mouse", action: "up", x: point.x, y: point.y, button: "right", clickCount: 1, modifiers: [] });
            return;
          }
          if (propsRef.current.onMenuAction) propsRef.current.onMenuAction(action, url || null);
        };
        const onKeyDown = (event) => {
          // Las teclas de un botón propio (diálogo, ayuda, reintentar) son de ese botón: si no, Enter o Espacio
          // irían a la página y el botón no se podría usar con el teclado.
          if (event.target !== event.currentTarget && event.target !== imeRef.current) return;
          if (propsRef.current.picking && event.key === 'Escape') {
            event.preventDefault(); event.stopPropagation(); propsRef.current.onCancelPick?.(); return;
          }
          if (contextMenu && event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setContextMenu(null);
            focusTyping();
            return;
          }
          // El diálogo nativo detiene la página; ninguna tecla debe enviarse al canvas detrás.
          if (dialog) {
            if (event.key === "Escape" || event.key === "Enter") {
              event.preventDefault(); event.stopPropagation(); answer(event.key === "Enter");
            }
            return;
          }
          const keys = keyStateRef.current;
          // IME y teclas muertas necesitan el textarea editable: aquí solo se suelta la tecla al navegador.
          if (event.isComposing || keys.composing || event.key === "Process") return;
          if (event.key === "Dead") {
            keys.dead = true;
            return;
          }
          // ´ y después Shift+A: apretar Shift no cancela la tilde que espera la letra.
          if (keys.dead && ["Shift", "CapsLock", "AltGraph"].includes(event.key)) return;
          if (keys.dead) {
            const printable = typeof event.key === "string" && [...event.key].length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
            if (printable) { keys.dead = false; return; }
            keys.dead = false;
            clearIme();
          }
          const intent = liveKey(event);
          if (!intent) return;
          event.preventDefault();
          event.stopPropagation();
          if (intent.browser) {
            if (propsRef.current.onBrowserKey) propsRef.current.onBrowserKey(intent.browser);
            return;
          }
          push(intent);
        };
        const onPaste = (event) => {
          if (event.target !== event.currentTarget && event.target !== imeRef.current) return;
          const text = event.clipboardData && typeof event.clipboardData.getData === "function" ? event.clipboardData.getData("text") : "";
          if (!text) return;
          event.preventDefault();
          clearIme();
          push({ type: "text", text: text.slice(0, 20000) });
        };
        const answerHelp = (done) => {
          const current = help;
          setHelp(null);
          if (!current) return;
          deps.rpc("help", helpPayload(sessionId, current.requestId, done, helpNote))
            .catch((e) => { if (propsRef.current.onError) propsRef.current.onError(String((e && e.message) || e)); });
        };
        const answer = (accept) => {
          const current = dialog;
          setDialog(null);
          if (!current) return;
          focusTyping();
          deps.rpc("dialog", { session: sessionId, accept, ...(current.dialog === "prompt" && accept ? { text: promptText } : {}) })
            .catch((e) => { if (propsRef.current.onError) propsRef.current.onError(String((e && e.message) || e)); });
        };

        // Un navegador cerrado dejaba solo el aviso, sin causa ni salida: el estado vacío con «Iniciar
        // navegador interno» no se alcanza porque el `sessionId` sigue existiendo. Se ofrece el paso.
        const waiting = status === "closed" ? "El navegador se cerró (el host lo cerró o se reinició)." : status === "reconnecting" ? "Reconectando la vista" + (attempt > 1 ? " (intento " + attempt + ")" : "") + "…" : "Conectando…";
        const waitBox = h("div", { "data-dsh-browser-wait": "", role: "status" },
          status === "closed" ? null : h("span", { className: "cldesh-ui-spinner", "data-dsh-browser-spinner": "", "aria-hidden": "true" }),
          h("span", null, waiting),
          status === "reconnecting" && retryRef.current
            ? h("button", { type: "button", "data-dsh-browser-retry": "", onClick: () => { if (retryRef.current) retryRef.current(); } }, "Reintentar ahora")
            : null,
          status === "closed" && typeof props.onReopen === "function"
            ? h("button", { type: "button", "data-dsh-browser-reopen": "", onClick: () => props.onReopen() }, "Abrir otro navegador")
            : null);
        return h("div", {
          ref: viewRef,
          "data-dsh-browser-view": "",
          "data-live": "true",
          'data-picking': props.picking ? '' : undefined,
          "data-mode": mode,
          "data-closed": status === "closed" ? "true" : undefined,
          "data-typing": typing ? "true" : undefined,
          "data-key-focus": keyFocus ? "true" : undefined,
          "aria-busy": loading ? "true" : undefined,
          tabIndex: -1,
          role: "application",
          "aria-label": "Vista del navegador: el puntero, la rueda y el teclado van a la página. F6 o Ctrl+L vuelven a la barra de dirección. Ctrl+F busca en la página",
          onKeyDown,
          onPaste,
          onFocus: () => { setTyping(true); setKeyFocus(!pointerFocusRef.current); },
          onBlur: () => { setTyping(false); setKeyFocus(false); keyStateRef.current.dead = false; keyStateRef.current.composing = false; clearIme(); },
          onContextMenu: openContextMenu,
        },
          h("textarea", {
            ref: imeRef,
            "data-dsh-browser-ime": "",
            tabIndex: 0,
            "aria-label": "Entrada de teclado para la página",
            autoComplete: "off",
            autoCorrect: "off",
            autoCapitalize: "off",
            spellCheck: false,
            style: { position: "absolute", width: 1, height: 1, margin: -1, padding: 0, border: 0, overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap", opacity: 0, pointerEvents: "none", resize: "none", fontSize: 16 },
            onInput: onImeInput,
            onCompositionStart: () => { keyStateRef.current.composing = true; keyStateRef.current.dead = false; },
            onCompositionEnd: (event) => {
              keyStateRef.current.composing = false;
              keyStateRef.current.dead = false;
              commitIme(event && typeof event.data === "string" ? event.data : "");
            },
          }),
          h("canvas", {
            ref: canvasRef,
            "data-dsh-browser-canvas": "",
            "data-pressed": pressed ? "true" : undefined,
            "data-ready": hasFrame ? "true" : undefined,
            role: "img",
            "aria-label": hasFrame ? "Página actual: " + (props.pageLabel || "sin título") : "Todavía sin imagen de la página",
            onPointerDown,
            onPointerMove,
            onPointerUp,
            onPointerCancel: onPointerUp,
          }),
          agentAction && agentAction.tabId === activeTabRef.current ? h('div', { key: agentAction.at, 'data-dsh-browser-agent-overlay': '' },
             boxStyle(agentAction) ? h('div', { 'data-dsh-inspector-box': '', style: boxStyle(agentAction), 'aria-hidden': 'true' }) : null,
             h('div', { 'data-dsh-browser-agent-action': '', role: 'status' }, 'Agente: ' + ({ click: 'clic', hover: 'puntero', fill: 'escribiendo', select: 'selección', drag: 'arrastre', 'scroll-to': 'desplazamiento', screenshot: 'captura', extract: 'extracción' }[agentAction.action] || 'acción'))) : null,
           boxStyle(props.elementRect) ? h('div', { 'data-dsh-picker-overlay': '', 'aria-hidden': 'true' },
             h('div', { 'data-dsh-inspector-box': '', 'data-picked': '', style: boxStyle(props.elementRect) })) : null,
           pulse ? h("div", { "data-dsh-browser-press": "", style: { left: (pulse.x * 100).toFixed(2) + "%", top: (pulse.y * 100).toFixed(2) + "%" } }) : null,
          !hasFrame || status === "closed" ? waitBox
            // Con un cuadro ya dibujado, la reconexión se avisa arriba sin tapar la página.
            : status === "reconnecting" ? h("div", { "data-dsh-browser-reconnect": "" }, waitBox)
            : null,
          // Sin valor numérico (no se sabe cuánto falta): el lector de pantalla oye qué se está cargando.
          loading ? h("div", { "data-dsh-browser-progress": "", role: "progressbar", "aria-label": "Cargando la página", "aria-valuetext": "Cargando " + (props.pageLabel || "la página") }) : null,
          help
            ? h("div", { "data-dsh-browser-help": "", role: "region", "aria-label": "El agente pide tu ayuda" },
                h("div", { "data-dsh-browser-help-text": "" },
                  h("div", { "data-dsh-browser-help-msg": "", role: "alert" },
                    h("strong", null, help.title || "El agente pide tu ayuda"),
                    h("span", null, help.prompt || "Haz el paso en la página y avisa.")),
                   h("label", null, "Nota para el agente (opcional, sin contraseñas ni códigos)",
                     h("input", { type: "text", maxLength: 500, value: helpNote, autoComplete: "off", onChange: (event) => setHelpNote(event.currentTarget.value),
                       onKeyDown: (event) => event.stopPropagation(), onPaste: (event) => event.stopPropagation() }))),
                h('div', { 'data-dsh-help-meta': '' },
                   helpSeconds(help, helpClock) !== null ? h('span', { 'aria-label': 'Segundos restantes' }, `${helpSeconds(help, helpClock)} s`) : null,
                   help.hasCriteria ? h('span', null, 'Se cierra al cumplir las condiciones') : null,
                   help.tabId !== activeTabRef.current && props.onHelpTab ? h('button', { type: 'button', onClick: () => props.onHelpTab(help.tabId) }, 'Ir a esa pestaña') : null,
                   props.personalTarget ? h('button', { type: 'button', onClick: props.onOpenPersonal }, 'Abrir en mi navegador') : null),
                 h("div", { "data-dsh-browser-help-actions": "" },
                  h("button", { type: "button", onClick: () => answerHelp(false) }, "No puedo"),
                  h("button", { type: "button", "data-primary": "true", onClick: () => answerHelp(true) }, "Listo, sigue")))
            : null,
          dialog
            ? h("div", { "data-dsh-browser-dialog": "", role: "alertdialog", "aria-modal": "true", "aria-label": "La página pregunta", "aria-describedby": "dsh-browser-dialog-text-" + sessionId, onKeyDown: (e) => {
                if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); answer(false); }
                if (e.key === "Tab") {
                  const controls = [...e.currentTarget.querySelectorAll("input,button")];
                  const first = controls[0], last = controls[controls.length - 1];
                  if ((e.shiftKey && e.target === first) || (!e.shiftKey && e.target === last)) {
                    e.preventDefault(); (e.shiftKey ? last : first).focus();
                  }
                }
              } },
                h("p", { "data-dsh-browser-dialog-text": "", id: "dsh-browser-dialog-text-" + sessionId }, dialog.message || (dialog.dialog === "prompt" ? "La página pide un dato." : "La página pide confirmación.")),
                dialog.dialog === "prompt"
                  ? h("input", { type: "text", "data-dsh-browser-dialog-input": "", value: promptText, autoFocus: true, onChange: (e) => setPromptText(e.target.value), onKeyDown: (e) => { if (e.key !== "Enter" && e.key !== "Escape") return; e.preventDefault(); e.stopPropagation(); answer(e.key === "Enter"); } })
                  : null,
                h("div", { "data-dsh-browser-dialog-actions": "" },
                  h("button", { type: "button", onClick: () => answer(false) }, "Cancelar"),
                  h("button", { type: "button", "data-primary": "true", autoFocus: dialog.dialog !== "prompt", onClick: () => answer(true) }, "Aceptar")))
            : null,
          notice
            ? (downloadUrl
              ? h("button", {
                type: "button",
                "data-dsh-browser-notice": "",
                title: notice,
                onClick: () => {
                  const target = downloadUrl;
                  deps.rpc("open-user", { url: target, session: sessionId }).then(
                    () => { setDownloadUrl(""); setNotice("Abierto en tu navegador personal."); },
                    (error) => { if (propsRef.current.onError) propsRef.current.onError(String((error && error.message) || error)); },
                  );
                },
              }, notice)
              : h("div", { "data-dsh-browser-notice": "", role: "status" }, notice))
            : null,
          props.busyText ? h("div", { "data-dsh-browser-agent": "", role: "status" }, h("span", { className: "cldesh-ui-spinner", "data-dsh-browser-busy-mark": "", "aria-hidden": "true" }), h("span", null, props.busyText)) : null,
          typing && hasFrame ? h("div", { "data-dsh-browser-typing": "" }, "El teclado escribe en la página") : null,
          pageContextMenu(contextMenu, {
            canGoBack: props.canGoBack,
            canGoForward: props.canGoForward,
            onAction: runContextAction,
            onClose: () => {
              setContextMenu(null);
              focusTyping();
            },
          }));
      };
    }

    /**
     * Tarjeta sobre el composer cuando el agente tiene un servidor local corriendo: «● Servidor local
     * listo · localhost:5173 Abrir ↗». Un clic lo abre en el Navegador y lo saca de la tarjeta (ya está
     * en las pestañas); «×» la oculta para esos servidores.
     */
    function makeServersDock(deps) {
      // En sessionStorage: al recargar la página no vuelve a aparecer lo que ya se abrió u ocultó.
      const hidden = deps.serversHidden || createRequestMemory(null, SERVERS_HIDDEN_KEY);
      return function ServersDock(props) {
        const conversationId = props && props.sessionId;
        const servers = useServers(deps.servers, conversationId);
        const [, setVersion] = React.useState(0);
        const [dockError, setDockError] = React.useState("");
        const [openingUrl, setOpeningUrl] = React.useState("");
        const shown = servers.filter((server) => !hidden.has(conversationId + " " + server.url));
        if (!conversationId || !shown.length) return null;
        const hide = (urls) => {
          for (const url of urls) hidden.add(conversationId + " " + url);
          setVersion((n) => n + 1);
        };
        const open = (server) => {
          setDockError("");
          if (!server.project) {
            openInBrowser(server.url, conversationId);
            hide([server.url]);
            return undefined;
          }
          setOpeningUrl(server.url);
          // La página del proyecto no tiene dirección hasta servirla; si falla, informa el motivo y sigue en la tarjeta.
          return resolveServerUrl(server, conversationId, deps.rpc).then((url) => {
            setOpeningUrl("");
            openInBrowser(url, conversationId);
            hide([server.url]);
          }, (err) => {
            setOpeningUrl("");
            setDockError(String((err && err.message) || err || "No se pudo abrir la vista del proyecto."));
          });
        };
        const onlyProject = shown.every((server) => server.project);
        const title = onlyProject ? "Vista del proyecto" : shown.length === 1 ? "Servidor local listo" : "Servidores locales listos";
        return h("div", { "data-dsh-servers-dock": "", role: "region", "aria-label": title },
          h("span", { "data-dsh-servers-dock-dot": "", "aria-hidden": "true" }),
          h("span", { "data-dsh-servers-dock-title": "", role: "status" }, title),
          h("span", { "data-dsh-servers-dock-list": "" },
            shown.slice(0, 3).flatMap((server) => {
              const button = h("button", {
                key: server.url,
                type: "button",
                "data-dsh-servers-dock-open": "",
                disabled: openingUrl === server.url,
                title: (server.label ? server.label + "\n" : "") + "Abrir " + (server.project ? server.entry : server.url) + " en el Navegador",
                onClick: () => open(server),
              },
                h("span", { "data-dsh-servers-dock-url": "" }, serverLabel(server)),
                h("span", { "data-dsh-servers-dock-cta": "" }, openingUrl === server.url ? "Abriendo…" : "Abrir", h(Icon.external)));
              // Con varias páginas se elige cuál abrir.
              const pages = server.project && Array.isArray(server.pages) ? server.pages : [];
              if (pages.length < 2) return [button];
              return [button, h("select", {
                key: server.url + ":pages",
                "data-dsh-servers-dock-pages": "",
                "aria-label": "Abrir otra página del proyecto",
                title: "Abrir otra página del proyecto",
                defaultValue: server.entry,
                onChange: (event) => {
                  const entry = event.target.value;
                  if (entry && entry !== server.entry) open({ ...server, entry });
                },
              }, pages.map((entry) => h("option", { key: entry, value: entry }, entry)))];
            })),
          dockError ? h("span", { "data-dsh-servers-dock-error": "", role: "alert" }, dockError) : null,
          h("button", {
            type: "button",
            "data-dsh-servers-dock-close": "",
            "aria-label": "Ocultar el aviso de servidores",
            title: "Ocultar",
            onClick: () => hide(shown.map((server) => server.url)),
          }, h(Icon.close)));
      };
    }

    const INSPECTOR_TABS = [['console', 'Consola'], ['network', 'Red'], ['storage', 'Almacenamiento'], ['page-info', 'Página y marcos'], ['element', 'Elemento']];
    const personalNames = { chrome: 'Chrome', edge: 'Edge', brave: 'Brave', firefox: 'Firefox' };
    const browserChoices = (value) => ['default', ...Object.keys(personalNames).filter((id) => Array.isArray(value) && value.includes(id))];
    const compact = (value, limit = 180) => String(value ?? '').replace(/\s+/gu, ' ').trim().slice(0, limit);
    const elementCitation = (el) => `Elemento: ${[el.tag, el.role, el.selector, el.ref, compact(el.text)].filter(Boolean).join(' · ')}`;
    const cite = (text) => typeof document !== 'undefined' && citeInComposer(document, text);
    const boxStyle = (box) => box && ['x', 'y', 'width', 'height'].every((key) => Number.isFinite(box[key]) && box[key] >= 0 && box[key] <= 1)
      ? { left: box.x * 100 + '%', top: box.y * 100 + '%', width: box.width * 100 + '%', height: box.height * 100 + '%' } : null;
    const helpSeconds = (help, now) => Number.isFinite(help?.startedAt) && Number.isFinite(help?.timeoutMs) ? Math.max(0, Math.ceil((help.startedAt + help.timeoutMs - now) / 1000)) : null;
    /** Espera hasta que cambia el segundo mostrado del contador de ayuda; null si no hay cuenta o ya venció. */
    const helpTickDelay = (help, now) => {
      if (!Number.isFinite(help?.startedAt) || !Number.isFinite(help?.timeoutMs)) return null;
      const remaining = help.startedAt + help.timeoutMs - now;
      if (!(remaining > 0)) return null;
      return Math.max(1, remaining - (Math.ceil(remaining / 1000) - 1) * 1000);
    };
    const helpPayload = (session, requestId, done, note) => ({ session, requestId, done, ...(note.trim() ? { note: note.trim().slice(0, 500) } : {}) });

    function makeInspector(deps) {
      const button = (label, onClick, extra = {}) => h('button', { type: 'button', onClick, ...extra }, label);
      const fields = (pairs) => h('dl', null, pairs.map(([label, value]) => value === undefined || value === null ? null : h('div', { key: label }, h('dt', null, label), h('dd', null, String(value)))));
      const list = (items, render, empty) => items?.length ? h('ul', { 'data-dsh-inspector-list': '' }, items.map(render)) : h('p', null, empty);
      return function Inspector({ session, tabId, pageUrl, panel, onPanel, onClose, element, diagnostics, onCite = cite }) {
        const [level, setLevel] = React.useState('');
        const [filter, setFilter] = React.useState('');
        const [failedOnly, setFailedOnly] = React.useState(false);
        const [refresh, setRefresh] = React.useState(0);
        const [report, setReport] = React.useState(null);
        const [requestId, setRequestId] = React.useState(null);
        const [detail, setDetail] = React.useState(null);
        const [notice, setNotice] = React.useState('');
        const scope = JSON.stringify([session, tabId, pageUrl, panel, level, filter, failedOnly]);
        const detailKey = JSON.stringify([scope, requestId]);
        React.useEffect(() => {
          if (!session || panel === 'element') return undefined;
          let current = true;
          const args = panel === 'console' ? { session, ...(level && level !== 'error' ? { level } : {}) }
            : panel === 'network' ? { session, failedOnly, ...(filter.trim() ? { filter: filter.trim() } : {}) }
            : { session, ...(tabId ? { tabId } : {}) };
          const timer = setTimeout(() => Promise.resolve(deps.rpc(panel, args)).then(
            (value) => { if (current) setReport({ scope, value }); },
            (error) => { if (current) setReport({ scope, error: String(error?.message || error) }); }
          ), panel === 'network' && filter ? 180 : 0);
          return () => { current = false; clearTimeout(timer); };
        }, [scope, refresh, panel === 'console' || panel === 'network' ? diagnostics : null]);
        React.useEffect(() => {
          if (panel !== 'network' || !requestId) return undefined;
          let current = true;
          deps.rpc('network-detail', { session, requestId }).then(
            (value) => { if (current) setDetail({ key: detailKey, value }); },
            (error) => { if (current) setDetail({ key: detailKey, error: String(error?.message || error) }); }
          );
          return () => { current = false; };
        }, [detailKey]);
        const value = report?.scope === scope ? report.value : null;
        const error = report?.scope === scope ? report.error : null;
        const send = (text) => setNotice(onCite(text) ? 'Referencia añadida al borrador.' : 'No se encontró el cuadro del chat.');
        const again = () => setRefresh((n) => n + 1);
        const clear = async () => {
          try { await deps.rpc('console-clear', { session }); setReport(null); again(); }
          catch (error) { setNotice(String(error?.message || error)); }
        };
        const toolbar = (...children) => h('div', { 'data-dsh-inspector-tools': '' }, ...children);
        const state = error ? h('p', { role: 'alert' }, error) : !value ? h('p', { role: 'status' }, 'Cargando…') : null;
        const refreshButton = () => button('Refrescar', again);
        const select = (id) => { setRequestId(null); setNotice(''); onPanel(id); };
        const citeNetwork = (r) => `${r.failed ? 'Fallo de red' : 'Red'}: ${r.method} ${r.status ?? 'sin respuesta'} · ${compact(r.url, 360)}${r.errorText ? ' · ' + compact(r.errorText) : ''}`;
        let body;
        if (panel === 'console') {
          body = [toolbar(h('label', null, 'Nivel ', h('select', { value: level, onChange: (ev) => setLevel(ev.target.value) },
            h('option', { value: '' }, 'Todos'), h('option', { value: 'error' }, 'Errores'), h('option', { value: 'warning' }, 'Avisos'))), button('Limpiar', clear)),
            state || list(value.entries?.filter((row) => level !== 'error' || ['error', 'exception'].includes(row.level)), (row) => h('li', { key: row.id },
              h('div', null, h('strong', null, ({ error: 'Error', exception: 'Excepción', warning: 'Aviso', log: 'Registro', info: 'Información' })[row.level] || 'Consola'), ' · ', h('code', null, row.text),
                row.url ? h('small', null, row.url + (row.line != null ? ':' + row.line : '')) : null),
              button('Enviar al chat', () => send(`Consola (${row.level}): ${compact(row.text, 400)}${row.url ? ' · ' + compact(row.url, 260) + (row.line != null ? ':' + row.line : '') : ''}`))), 'No hay entradas para este filtro.')];
        } else if (panel === 'network') {
          const selected = detail?.key === detailKey ? detail : null;
          const headers = (items) => Object.entries(items ?? {}).filter(([key]) => !/authorization|cookie|token|secret|api[_-]?key|credential|password/iu.test(key));
          body = [toolbar(h('label', null, 'Buscar ', h('input', { type: 'search', maxLength: 300, value: filter, onChange: (ev) => { setRequestId(null); setFilter(ev.target.value); } })),
            h('label', null, h('input', { type: 'checkbox', checked: failedOnly, onChange: (ev) => { setRequestId(null); setFailedOnly(ev.target.checked); } }), ' Solo fallos')),
            state || list(value.requests, (r) => h('li', { key: r.requestId }, button(`${r.method} ${r.status ?? 'Pendiente'} · ${r.url}`, () => setRequestId(requestId === r.requestId ? null : r.requestId), { 'aria-expanded': requestId === r.requestId }),
              button('Enviar al chat', () => send(citeNetwork(r)))), 'No hay solicitudes para este filtro.'),
            requestId ? h('section', { 'data-dsh-inspector-detail': '', 'aria-label': 'Detalle de solicitud' }, h('h3', null, 'Detalle de solicitud'), selected?.error ? h('p', { role: 'alert' }, selected.error) : !selected?.value ? h('p', { role: 'status' }, 'Cargando detalle…') : [
              h('p', null, citeNetwork(selected.value)), h('h4', null, 'Cabeceras de solicitud'), fields(headers(selected.value.requestHeaders)), h('h4', null, 'Cabeceras de respuesta'), fields(headers(selected.value.responseHeaders)),
              ...[['Cuerpo de solicitud', selected.value.requestBody], ['Cuerpo de respuesta', selected.value.responseBody]].map(([title, content]) => h('div', { key: title }, h('h4', null, title), content?.text ? h('pre', null, content.text + (content.truncated ? '\n[Recortado]' : '')) : h('p', null, 'Vista previa no disponible.')))]) : null];
        } else if (panel === 'storage') {
          const flags = (c) => [c.http_only && 'HttpOnly', c.secure && 'Secure', c.same_site && 'SameSite=' + c.same_site].filter(Boolean).join(', ');
          body = [toolbar(refreshButton()), h('p', null, 'Los valores no se muestran por seguridad.'), state || h('div', null,
            ...[['Local', value.localStorage], ['De sesión', value.sessionStorage]].map(([label, data]) => h('section', { key: label }, h('h3', null, `Almacenamiento ${label.toLowerCase()}`), fields((data?.entries ?? []).map((row) => [row.key, `${row.length ?? 0} caracteres`])), !data?.entries?.length ? h('p', null, data?.unavailable ? 'No disponible.' : 'Sin claves.') : null)),
            h('h3', null, 'Cookies'), fields((value.cookies?.entries ?? []).map((row) => [row.name, [row.domain, flags(row)].filter(Boolean).join(' · ')])), !value.cookies?.entries?.length ? h('p', null, 'Sin cookies.') : null,
            fields([['IndexedDB', value.indexedDB?.entries?.join(', ') || 'Sin bases'], ['Cachés', value.cacheStorage?.entries?.join(', ') || 'Sin cachés'], ['Service workers', value.serviceWorker?.entries?.map((item) => `${item.state ?? 'sin estado'} · ${item.scope}`).join(', ') || 'Sin registros']]))];
        } else if (panel === 'page-info') {
          const frames = value?.frames ?? [];
          const tree = (parent) => frames.some((row) => row.parentId === parent) ? h('ul', null, frames.filter((row) => row.parentId === parent).map((row) => h('li', { key: row.frameId },
            `${row.name || (parent ? 'Marco sin nombre' : 'Documento principal')} · ${row.sameOrigin ? 'Mismo origen' : 'Otro origen'} · ${row.url}`, tree(row.frameId)))) : null;
          body = [toolbar(refreshButton()), state || h('div', null, fields([['Título', value.title], ['URL', value.url], ['Viewport', `${value.viewport?.width} × ${value.viewport?.height} px`],
            ['Área desplazable', `${value.scrollWidth} × ${value.scrollHeight} px`], ['Desbordamiento', [value.overflowX && 'horizontal', value.overflowY && 'vertical'].filter(Boolean).join(' y ') || 'No'],
            ['Carga', ({ complete: 'Completa', loading: 'En curso', interactive: 'Interactiva' })[value.readyState] || 'Sin datos'], ['Nodos DOM', value.domNodes], ['Recursos', value.performance?.resources],
            ['Carga total', value.performance?.loadMs == null ? null : `${value.performance.loadMs} ms`]]), h('h3', null, 'Marcos'), tree(null), value.framesTruncated ? h('p', null, 'Árbol parcial.') : null)];
        } else {
          body = element ? [toolbar(button('Citar en el chat', () => send(elementCitation(element))), button('Copiar selector', async () => {
            try { await navigator.clipboard.writeText(element.selector); setNotice('Selector copiado.'); } catch { setNotice('No se pudo copiar el selector.'); }
          }, { disabled: !element.selector })), fields([['Etiqueta', element.tag], ['Rol', element.role], ['Selector', element.selector], ['Ref', element.ref], ['Texto', element.text], ['Enlace', element.href],
            ['Marco', element.frame?.join(' / ') || 'Documento principal'], ['Rectángulo', element.rect && Object.entries(element.rect).map(([key, n]) => `${key}: ${Math.round(n * 100)} %`).join(' · ')]]), h('h3', null, 'Atributos'), fields(Object.entries(element.attributes ?? {}))]
            : h('p', null, 'Activa «Señalar elemento» y elige un punto en la vista en vivo.');
        }
        const tabKey = (ev) => {
          const tabs = [...ev.currentTarget.querySelectorAll('[role="tab"]')];
          const index = tabs.indexOf(ev.target);
          const next = ({ ArrowRight: (index + 1) % tabs.length, ArrowLeft: (index + tabs.length - 1) % tabs.length, Home: 0, End: tabs.length - 1 })[ev.key];
          if (index < 0 || next === undefined) return;
          ev.preventDefault(); tabs[next]?.focus();
        };
        const tabIdFor = (id) => `dsh-inspector-${session}-${id}`;
        return h('section', { 'data-dsh-browser-inspector': '', 'aria-label': 'Inspector del navegador' },
          h('div', { 'data-dsh-inspector-head': '' }, h('div', { role: 'tablist', 'aria-label': 'Vistas del Inspector', onKeyDown: tabKey },
            INSPECTOR_TABS.map(([id, title]) => button(title, () => select(id), { key: id, id: tabIdFor(id), role: 'tab', 'aria-selected': panel === id, tabIndex: panel === id ? 0 : -1 }))),
            button('Cerrar', onClose, { 'aria-label': 'Cerrar Inspector' })),
          h('div', { role: 'tabpanel', tabIndex: 0, 'aria-labelledby': tabIdFor(panel) }, body), h('span', { role: 'status', 'data-dsh-inspector-status': '' }, notice));
      };
    }

    function makeBrowserPanel(deps) {
      const folderStore = deps.folders || createFolderStore(null);
      const LiveView = makeLiveView(deps);
      const Inspector = makeInspector(deps);
      return function BrowserPanel(props) {
        const conversationId = props.conversationId;
        const visible = props.visible !== false;
        const floating = props.floating === true;
        const snapshot = useStore(deps.store);
        useStore(folderStore);
        const folderState = folderStore.forConversation(conversationId);
        const sessions = sessionsFor(snapshot, conversationId);
        const [chosen, setChosen] = React.useState(null);
        const session = pickSession(sessions, chosen);
        const sessionId = session ? session.sessionId : null;
        const [address, setAddress] = React.useState("");
        const [editing, setEditing] = React.useState(false);
        const [pending, setPending] = React.useState("");
        const [error, setError] = React.useState("");
        const [statusNotice, setStatusNotice] = React.useState("");
        const statusNoticeTimer = React.useRef(null);
        const flashNotice = React.useCallback((message) => {
          setStatusNotice(message);
          if (statusNoticeTimer.current !== null) clearTimeout(statusNoticeTimer.current);
          statusNoticeTimer.current = setTimeout(() => { statusNoticeTimer.current = null; setStatusNotice(""); }, 3200);
        }, []);
        const [tabs, setTabs] = React.useState([]);
        const closedTabsRef = React.useRef([]);
        const tabsSeenRef = React.useRef([]);
        const sessionSeenRef = React.useRef(sessionId);
        const [securityStatus, setSecurityStatus] = React.useState(null);
        const [securityOpen, setSecurityOpen] = React.useState(false);
        const [securityDetails, setSecurityDetails] = React.useState(null);
        const [permissionDetails, setPermissionDetails] = React.useState(null);
        const securityRequest = React.useRef(0);
        const securityIdentity = React.useRef("");
        const [openingPersonal, setOpeningPersonal] = React.useState(false);
        const [typing, setTyping] = React.useState(false);
        const [now, setNow] = React.useState(Date.now());
        const [importOpen, setImportOpen] = React.useState(false);
        const [importGroupBy, setImportGroupBy] = React.useState("window");
        const [importQuery, setImportQuery] = React.useState("");
        const [importFolders, setImportFolders] = React.useState([]);
        const [importLoading, setImportLoading] = React.useState(false);
        const [importError, setImportError] = React.useState("");
        const importRequestRef = React.useRef(0);
        const [importSelected, setImportSelected] = React.useState({});
        const [importCollapsed, setImportCollapsed] = React.useState({});
        const [importCustomNames, setImportCustomNames] = React.useState({});
        const [newFolderInput, setNewFolderInput] = React.useState(null);
        // Vista en vivo (navegador interno) o capturas (respaldo): se pregunta una vez al servidor.
        const [live, setLive] = React.useState(() => (deps.liveSupport ? deps.liveSupport.known() : false));
        React.useEffect(() => {
          if (live !== null || !deps.liveSupport) return undefined;
          let active = true;
          deps.liveSupport.check().then((value) => { if (active) setLive(value); });
          return () => { active = false; };
        }, [live]);
        const liveRef = React.useRef(live);
        liveRef.current = live === true;
        const [mode, setModeState] = React.useState(() => (deps.viewMode ? deps.viewMode.get() : "panel"));
        const setMode = (next) => {
          setModeState(next);
          if (deps.viewMode) deps.viewMode.set(next);
        };
        // Zoom de la vista en vivo (Ctrl + / Ctrl - / Ctrl 0 o el menú). Por panel, no se guarda.
        const [zoom, setZoom] = React.useState(1);
        const changeZoom = (direction) => {
          const next = nextZoom(zoom, direction);
          if (mode !== "panel") setMode("panel");
          setZoom(next);
          flashNotice("Zoom " + zoomLabel(next));
        };
        // Captura con un clic: vista previa con «Copiar imagen» y «Guardar PNG».
        const [shot, setShot] = React.useState(null);
        const [capturing, setCapturing] = React.useState(false);
        const canCopyImage = typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.write === "function" && typeof ClipboardItem === "function";
        const addressRef = React.useRef(null);
        const [pageLoading, setPageLoading] = React.useState(false);
        const [menuOpen, setMenuOpen] = React.useState(false);
        const [inspectorOpen, setInspectorOpen] = React.useState(false);
        const [inspectorTab, setInspectorTab] = React.useState('console');
        const [diagnostics, setDiagnostics] = React.useState(null);
        const [picking, setPicking] = React.useState(false);
        const [picked, setPicked] = React.useState(null);
        const [personalBrowsers, setPersonalBrowsers] = React.useState(['default']);
        const [importSource, setImportSource] = React.useState('');
        const [importMode, setImportMode] = React.useState('folder');
        const inspectorButton = React.useRef(null);
        const pickerButton = React.useRef(null);
        const targetScope = React.useRef('');
        const inspectSequence = React.useRef(0);
        React.useEffect(() => {
          if (!menuOpen) return undefined;
          let current = true;
          deps.rpc('status', {}).then((data) => { if (current) setPersonalBrowsers(browserChoices(data?.personalBrowsers)); }, () => {});
          return () => { current = false; };
        }, [menuOpen]);
        const [confirmClear, setConfirmClear] = React.useState(false);
        const menuRef = React.useRef(null);
        const securityButtonRef = React.useRef(null);
        const securityTriggerRef = React.useRef(null);
        const tabMenuTriggerRef = React.useRef(null);
        const viewRef = React.useRef(null);
        const rootRef = React.useRef(null);
        const resizeRef = React.useRef(props.onResize);
        resizeRef.current = props.onResize;
        React.useEffect(() => {
          if (!floating || typeof resizeRef.current !== "function") return undefined;
          const root = rootRef.current;
          const floatElement = root && typeof root.closest === "function" ? root.closest("[data-dockkit-float]") : null;
          if (!floatElement) return undefined;
          return attachFloatResizeCorners(floatElement, (rect, previous) => {
            const commit = resizeRef.current;
            return typeof commit === "function" ? commit(rect, previous) : false;
          });
        }, [floating]);
        const findRef = React.useRef(null);
        const searchedQuery = React.useRef("");
        const [findOpen, setFindOpen] = React.useState(false);
        const [findQuery, setFindQuery] = React.useState("");
        const [findStatus, setFindStatus] = React.useState("");
        const [findBusy, setFindBusy] = React.useState(false);
        const [shotMenu, setShotMenu] = React.useState(null);
        const [tabMenu, setTabMenu] = React.useState(null);
        const imageRef = React.useRef(null);
        const textBuffer = React.useRef("");
        const textTimer = React.useRef(null);
        const wheelAcc = React.useRef({ dx: 0, dy: 0, timer: null });
        const sessionRef = React.useRef(sessionId);
        sessionRef.current = sessionId;
        const lastUserAt = React.useRef(0);
        const mountedRef = React.useRef(true);
        React.useEffect(() => {
          mountedRef.current = true;
          return () => { mountedRef.current = false; };
        }, []);
        // Con la vista en vivo no se piden capturas: el plugin dejaba de sacar una por segundo, que además
        // hacía fila con los comandos del agente.
        const frame = useFrame(session && live === false ? session.thumbnailAttachmentId : null);

        React.useEffect(() => (visible && live !== null ? deps.store.acquire({ thumbnails: live === false }) : undefined), [visible, live]);
        React.useEffect(() => {
          if (!visible || !session || !isBusyAction(session.action)) return undefined;
          // Con la pestaña oculta nadie ve el contador de «hace N s»: se pausa y se retoma al volver.
          const tick = () => setNow(Date.now());
          const hidden = () => typeof document !== "undefined" && document.visibilityState === "hidden";
          let id = null;
          const stop = () => { if (id !== null) { clearInterval(id); id = null; } };
          const start = () => { stop(); if (!hidden()) id = setInterval(tick, 1000); };
          start();
          const onVisibility = () => {
            if (hidden()) { stop(); return; }
            start();
            tick();
          };
          if (typeof document !== "undefined" && typeof document.addEventListener === "function") document.addEventListener("visibilitychange", onVisibility);
          return () => {
            stop();
            if (typeof document !== "undefined" && typeof document.removeEventListener === "function") document.removeEventListener("visibilitychange", onVisibility);
          };
        }, [visible, session && session.action]);

        const refreshTabsRef = React.useRef(null);
        const tabsInFlightRef = React.useRef(null);
        const tabsRetryRef = React.useRef(null);
        // Lo último que falló al abrir o navegar: el aviso del pie ofrece «Reintentar» con lo mismo.
        const retryRunRef = React.useRef(null);
        const run = React.useCallback(async (label, method, payload) => {
          setPending(label);
          setError("");
          retryRunRef.current = null;
          lastUserAt.current = Date.now();
          try {
            return await deps.rpc(method, payload);
          } catch (e) {
            if (method === "navigate" || method === "start" || (method === "history" && payload && payload.step === "reload")) retryRunRef.current = { label, method, payload };
            setError(friendlyError((e && e.message) || e));
            return undefined;
          } finally {
            lastUserAt.current = Date.now();
            setPending("");
            // Un clic o una tecla pueden navegar: la lista de pestañas trae la URL y el título reales. Con la
            // vista en vivo llegan solas.
            if (!liveRef.current && NAVIGATING_METHODS.has(method) && payload && payload.session && refreshTabsRef.current) refreshTabsRef.current(payload.session);
          }
        }, []);

        const refreshTabs = React.useCallback((id) => {
          if (!id) { setTabs([]); return Promise.resolve(); }
          const inFlight = tabsInFlightRef.current;
          if (inFlight && inFlight.id === id) { inFlight.again = true; return inFlight.promise; }
          const task = (async () => {
            // Recién abierta, la sesión responde «not ready» un momento: se reintenta un par de veces.
            for (let attempt = 0; attempt < 4; attempt += 1) {
              try {
                const value = await deps.rpc("tabs", { session: id });
                if (!mountedRef.current) return;
                if (sessionRef.current === id) setTabs((prev) => keepTabHistory(prev, Array.isArray(value && value.tabs) ? value.tabs : []));
                return;
              } catch (_) {
                if (!mountedRef.current || sessionRef.current !== id) return;
                await new Promise((resolve) => {
                  const timer = setTimeout(() => { tabsRetryRef.current = null; resolve(); }, 1200);
                  tabsRetryRef.current = { cancel: () => { clearTimeout(timer); tabsRetryRef.current = null; resolve(); } };
                });
                if (!mountedRef.current || sessionRef.current !== id) return;
              }
            }
          })();
          const entry = { id, again: false, promise: null };
          entry.promise = task.then(() => {
            if (tabsInFlightRef.current !== entry) return undefined;
            tabsInFlightRef.current = null;
            // Si otra lectura pidió la lista mientras esta viajaba, se hace una sola vuelta más con lo último.
            if (entry.again && mountedRef.current && sessionRef.current === id) return refreshTabs(id);
            return undefined;
          });
          tabsInFlightRef.current = entry;
          return entry.promise;
        }, []);
        refreshTabsRef.current = refreshTabs;
        // La observación solo anota la URL de las navegaciones explícitas; la pestaña activa sabe la real.
        const activeTab = tabs.find((tab) => tab.active);
        const observedUrl = session && typeof session.url === "string" ? session.url : "";
        const rawUrl = (activeTab && activeTab.url) || observedUrl;
        const url = rawUrl === "about:blank" ? "" : rawUrl;
        const documentScope = JSON.stringify([sessionId, activeTab?.tabId, url]);
        targetScope.current = documentScope;
        const selectedElement = picked?.scope === documentScope ? picked.element : null;
        const currentDiagnostics = diagnostics?.sessionId === sessionId && diagnostics.value.tabId === activeTab?.tabId ? diagnostics.value : null;
        const inspectAt = async (point, citeOnly = false) => {
          setPicking(false);
          const sequence = ++inspectSequence.current;
          try {
            const element = await deps.rpc('element-at', { session: sessionId, x: point.x, y: point.y });
            if (targetScope.current !== documentScope || sequence !== inspectSequence.current) return;
            if (!element) { setError('No se encontró un elemento en ese punto.'); return; }
            if (citeOnly) { if (!cite(elementCitation(element))) setError('No se encontró el cuadro del chat.'); return; }
            setPicked({ scope: documentScope, element });
            setInspectorTab('element');
            setInspectorOpen(true);
          } catch (error) {
            if (targetScope.current === documentScope && sequence === inspectSequence.current) setError(String(error?.message || error));
          }
        };
        securityIdentity.current = JSON.stringify([sessionId, activeTab && activeTab.tabId, url]);
        React.useEffect(() => { setSecurityStatus(null); }, [sessionId]);
        React.useEffect(() => { setSecurityDetails(null); setPermissionDetails(null); setSecurityOpen(false); }, [sessionId, activeTab && activeTab.tabId, url]);
        React.useEffect(() => { if (visible && sessionId) refreshTabs(sessionId); }, [visible, sessionId, observedUrl, live]);
        React.useEffect(() => {
          // Al cambiar de navegador, la lista que todavía se ve es la del anterior: no cuenta como cierre.
          // La lista siguiente arma la base y recién después un cierre se puede reabrir.
          if (sessionSeenRef.current !== sessionId) {
            sessionSeenRef.current = sessionId;
            closedTabsRef.current = [];
            tabsSeenRef.current = null;
            return;
          }
          if (tabsSeenRef.current === null) {
            tabsSeenRef.current = tabs;
            return;
          }
          closedTabsRef.current = rememberClosedTabs(tabsSeenRef.current, tabs, closedTabsRef.current);
          tabsSeenRef.current = tabs;
        }, [tabs, sessionId]);
        const onLiveTabs = React.useCallback((list) => {
          setTabs(list.map(({ tabId, title, url: tabUrl, active, loading, canGoBack, canGoForward }) => ({
            tabId, title: title || "", url: tabUrl || "", active: active === true, loading: loading === true,
            // Historial de la pestaña (vista en vivo): sin el dato, los botones quedan como antes.
            ...(typeof canGoBack === "boolean" ? { canGoBack } : {}),
            ...(typeof canGoForward === "boolean" ? { canGoForward } : {}),
          })));
        }, []);
        const onLiveSecurity = React.useCallback((event) => {
          if (!event || event.tabId === undefined || !event.security) return;
          setSecurityStatus({ sessionId, tabId: event.tabId, security: event.security });
        }, [sessionId]);
        // Menú «⋯»: se cierra con un clic afuera o Escape.
        React.useEffect(() => {
          if (!menuOpen || typeof document === "undefined") return undefined;
          const onDown = (event) => { if (menuRef.current && !menuRef.current.contains(event.target)) { setMenuOpen(false); setConfirmClear(false); } };
          const onKey = (event) => {
            if (event.key !== "Escape") return;
            const inside = menuRef.current && menuRef.current.contains(document.activeElement);
            setMenuOpen(false); setConfirmClear(false);
            // El foco estaba en el menú que desaparece: vuelve al botón «⋯» en vez de perderse.
            if (inside) focusMenuTrigger(menuRef.current);
          };
          if (!confirmClear) {
            const first = menuRef.current && menuRef.current.querySelector('[role="menuitem"]');
            if (first && typeof first.focus === "function") first.focus();
          }
          document.addEventListener("mousedown", onDown);
          document.addEventListener("keydown", onKey);
          return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
        }, [menuOpen, confirmClear]);
        React.useEffect(() => { if (!editing) setAddress(url); }, [url, editing, sessionId]);

        // Ajustar la ventana del agente al panel: la página se dibuja a este ancho y se lee a tamaño real
        // (si no, una ventana ancha queda como una miniatura). `quiet`: el ajuste automático no avisa.
        const fitToPanel = async (id, quiet, modeOverride) => {
          const root = rootRef.current;
          // La vista en vivo se ajusta sola a su tamaño (y al cambiarlo).
          if (!id || !root || liveRef.current) return;
          const size = panelViewport(root);
          if (!size) return;
          const activeMode = modeOverride !== undefined ? modeOverride : mode;
          const width = activeMode === "desktop" ? LIVE.desktopWidth : size.width;
          try {
            await deps.rpc("fit", { session: id, width, height: size.height });
            refitRef.current = { id, width, height: size.height, tries: 0 };
          } catch (e) {
            if (quiet) return;
            setError(e && e.code === "unknown" ? "Reinicia CLDESH para usar «Ajustar al panel»." : String((e && e.message) || e));
          }
        };
        // Chrome no achica la ventana por debajo de ~560 px: con un panel más angosto la página se ve
        // reducida y sobraría alto. Con la primera captura posterior al ajuste se pide la ventana más alta
        // en la misma proporción, así la vista se llena.
        const refitRef = React.useRef(null);
        const onFrameLoad = (event) => {
          const pending = refitRef.current;
          if (!pending || pending.id !== sessionRef.current) return;
          const image = event && event.currentTarget;
          const plan = refitPlan(pending, image ? image.naturalWidth : 0, image ? image.naturalHeight : 0);
          pending.tries += 1;
          if (!plan.done && pending.tries < 4) return;
          refitRef.current = null;
          if (plan.height) deps.rpc("fit", { session: pending.id, width: pending.width, height: plan.height }).catch(() => {});
        };
        const startedHere = async (value) => {
          if (!value || !value.session) return;
          setChosen(value.session);
          sessionRef.current = value.session;
          await fitToPanel(value.session, true);
          if (Array.isArray(value.tabs)) setTabs(value.tabs);
          else if (!liveRef.current && refreshTabsRef.current) refreshTabsRef.current(value.session);
        };

        // Cargar pestañas de las ventanas abiertas del navegador principal (`scope: 'user'`), agrupadas por carpetas.
        const loadUserTabs = React.useCallback(async (groupByOverride) => {
          if (!conversationId) return;
          const groupBy = groupByOverride || importGroupBy;
          const request = importRequestRef.current + 1;
          importRequestRef.current = request;
          setImportLoading(true);
          setImportError("");
          setError("");
          try {
            const value = await deps.rpc("user-tabs", {
              session: sessionRef.current || undefined,
              conversationId,
              groupBy,
            });
            if (request !== importRequestRef.current) return;
            if (value && value.session && !sessionRef.current) {
              setChosen(value.session);
              sessionRef.current = value.session;
              fitToPanel(value.session, true);
            }
            const nextFolders = Array.isArray(value && value.folders) ? value.folders : [];
            setImportFolders(nextFolders);
            const nextSel = {};
            for (const folder of nextFolders) {
              for (const t of (folder.tabs || [])) {
                nextSel[importTabKey(t)] = true;
              }
            }
            setImportSelected(nextSel);
          } catch (e) {
            if (request !== importRequestRef.current) return;
            setImportError(String((e && e.message) || e));
          } finally {
            if (request === importRequestRef.current) setImportLoading(false);
          }
        }, [conversationId, importGroupBy]);

        const toggleImportPanel = () => {
          const next = !importOpen;
          setImportOpen(next);
          if (next) loadUserTabs(importGroupBy);
        };

        const changeImportGroupBy = (mode) => {
          setImportGroupBy(mode);
          loadUserTabs(mode);
        };

        const runImportItems = async (items, defaultFolderName, mode = "folder") => {
          if (!Array.isArray(items) || !items.length) return;
          const value = await run(
            `Importando ${items.length} ${items.length === 1 ? "pestaña" : "pestañas"}…`,
            "import-tabs",
            {
              session: sessionRef.current || undefined,
              conversationId,
              folderName: defaultFolderName || "Importadas",
              mode,
              items,
            }
          );
          if (!value) return;
          await startedHere(value);
          if (Array.isArray(value.imported) && value.imported.length) {
            folderStore.assignBatch(conversationId, value.imported, value.folderName || defaultFolderName);
          }
          setImportOpen(false);
        };

        const importWholeFolder = (folder) => {
          if (!folder || !Array.isArray(folder.tabs) || !folder.tabs.length) return;
          const folderName = folder.targetName || folder.name || "Importadas";
          const items = folder.tabs.map((t) => ({ tabId: t.tabId, url: t.url, title: t.title, folderName }));
          return runImportItems(items, folderName, importMode);
        };

        const importCheckedTabs = (visibleFolders) => {
          const items = [];
          for (const folder of visibleFolders) {
            const folderName = folder.targetName || folder.name || "Importadas";
            for (const t of (folder.tabs || [])) {
              if (importSelected[importTabKey(t)]) {
                items.push({ tabId: t.tabId, url: t.url, title: t.title, folderName });
              }
            }
          }
          return runImportItems(items, items.length === 1 ? items[0].folderName : "Importadas", importMode);
        };

        const importAllVisible = (visibleFolders) => {
          const items = [];
          for (const folder of visibleFolders) {
            const folderName = folder.targetName || folder.name || "Importadas";
            for (const t of (folder.tabs || [])) {
              items.push({ tabId: t.tabId, url: t.url, title: t.title, folderName });
            }
          }
          return runImportItems(items, visibleFolders.length === 1 ? (visibleFolders[0].targetName || visibleFolders[0].name) : "Importadas", "folder");
        };

        // Una pestaña abierta con URL (un enlace del chat) la abre en el navegador real, una sola vez.
        // Espera la lista de sesiones: sin ella abriría un navegador nuevo aunque ya hubiera uno.
        const request = props.request;
        React.useEffect(() => {
          if (!request || !snapshot.loaded || !deps.requests || deps.requests.has(request.key)) return;
          deps.requests.add(request.key);
          setAddress(request.url);
          if (sessionId) {
            // Pestaña nueva: no le pisa al agente la página en la que está trabajando.
            run("Abriendo en una pestaña nueva…", "tab", { session: sessionId, op: "create", url: request.url }).then((value) => {
              if (value && Array.isArray(value.tabs)) setTabs(value.tabs);
            });
          } else {
            run("Abriendo el navegador…", "start", { conversationId, url: request.url }).then(startedHere);
          }
        }, [request && request.key, snapshot.loaded]);

        // Órdenes desde comandos (`/browser`, `/browser import`, `/browser <url>`).
        const handledCmdRef = React.useRef(null);
        React.useEffect(() => {
          if (!deps.commands) return undefined;
          const handleCommand = (cmd) => {
            if (!cmd || cmd.id === handledCmdRef.current) return;
            if (cmd.conversationId && conversationId && cmd.conversationId !== conversationId) return;
            handledCmdRef.current = cmd.id;
            if (typeof deps.commands.consume === "function") deps.commands.consume(cmd.id);
            if (cmd.mode === "import") {
              setImportOpen(true);
              loadUserTabs(importGroupBy);
            } else if (cmd.url) {
              setAddress(cmd.url);
              if (sessionRef.current && cmd.newTab) {
                // Un servidor local o un enlace: pestaña nueva, sin pisarle al agente la página en la que está.
                run("Abriendo en una pestaña nueva…", "tab", { session: sessionRef.current, op: "create", url: cmd.url }).then((value) => {
                  if (value && Array.isArray(value.tabs)) setTabs(value.tabs);
                });
              } else if (sessionRef.current) {
                run("Abriendo…", "navigate", { session: sessionRef.current, url: cmd.url });
              } else {
                run("Abriendo el navegador…", "start", { conversationId, url: cmd.url }).then(startedHere);
              }
            }
          };
          handleCommand(deps.commands.getLast());
          return deps.commands.subscribe(handleCommand);
        }, [conversationId, importGroupBy, loadUserTabs]);

        const go = async (event) => {
          if (event && typeof event.preventDefault === "function") event.preventDefault();
          const target = address.trim();
          if (!target) return;
          setEditing(false);
          // La barra de direcciones se comporta como la de cualquier navegador: abre en la pestaña activa.
          if (!sessionId) {
            await startedHere(await run("Abriendo el navegador…", "start", { conversationId, url: target }));
            return;
          }
          await run("Abriendo…", "navigate", { session: sessionId, url: target });
        };
        const step = (name, label, hard) => () => { if (sessionId) run(label, "history", { session: sessionId, step: name, ...(hard ? { hard: true } : {}) }); };
        // Servidores locales que levantó el agente: un clic y se abren acá, en la pestaña vacía si la hay.
        const servers = useServers(deps.servers, conversationId);
        const openServer = async (server, entryOverride) => {
          if (!server || !server.url) return;
          let target = server.url;
          if (server.project) {
            const entry = entryOverride || server.entry;
            // Arranca (o reusa) el servidor del proyecto; un error queda en el pie del panel.
            const value = await run("Sirviendo " + entry + "…", "project-open", { conversationId, entry, projectId: server.projectId });
            if (!value || typeof value.url !== "string") return;
            target = value.url;
          }
          setAddress(target);
          const label = "Abriendo " + serverLabel(server) + "…";
          const plan = openDecision(tabs, sessionId);
          if (plan === "start") {
            await startedHere(await run(label, "start", { conversationId, url: target }));
            return;
          }
          // Con la pestaña activa en blanco se abre ahí, para no dejar una «Pestaña nueva» huérfana.
          if (plan === "navigate") {
            await run(label, "navigate", { session: sessionId, url: target });
            return;
          }
          const value = await run(label, "tab", { session: sessionId, op: "create", url: target });
          if (value && Array.isArray(value.tabs)) setTabs(value.tabs);
        };
        // Solo los que no están abiertos en alguna pestaña: el que ya se ve no necesita su propia fila.
        const openOrigins = new Set(tabs.map((tab) => originOf(tab.url)).concat(originOf(url)));
        // La página del proyecto sigue a la vista mientras falte abrir alguna de sus páginas.
        const projectOpen = (server) => (Array.isArray(server.pages) && server.pages.length
          ? server.pages.every((entry) => projectOpenIn(tabs, entry, server.origin))
          : projectOpenIn(tabs, server.entry, server.origin));
        const unopened = servers.filter((server) => (server.project ? !projectOpen(server) : !openOrigins.has(originOf(server.url))));
        const serverList = unopened.length
          ? h("div", { "data-dsh-browser-servers": "", role: "group", "aria-label": "Servidores locales del agente" },
              h("span", { "data-dsh-browser-servers-title": "" }, unopened.length === 1 ? "Servidor local" : "Servidores locales"),
              unopened.map((server) => h("span", { key: server.url, "data-dsh-browser-server-group": "" },
                h("button", {
                  type: "button",
                  "data-dsh-browser-server": "",
                  title: (server.label ? server.label + "\n" : "") + "Abrir " + (server.project ? server.entry : server.url) + " en el navegador",
                  onClick: () => openServer(server),
                }, h("span", { "data-dsh-browser-server-dot": "", "aria-hidden": "true" }), serverLabel(server)),
                server.project && Array.isArray(server.pages) && server.pages.length > 1
                  ? h("select", {
                      "data-dsh-browser-server-page": "",
                      "aria-label": "Abrir otra página del proyecto",
                      title: "Abrir otra página del proyecto",
                      defaultValue: server.entry,
                      onChange: (event) => { const entry = event.target.value; if (entry && entry !== server.entry) openServer(server, entry); },
                    }, server.pages.map((entry) => h("option", { key: entry, value: entry }, entry)))
                  : null)))
          : null;
        const takeCapture = async () => {
          if (!sessionId || capturing) return;
          setCapturing(true);
          setError("");
          try {
            const value = await deps.rpc("capture", { session: sessionId });
            const bytes = Uint8Array.from(atob(value.data), (c) => c.charCodeAt(0));
            const blob = new Blob([bytes], { type: "image/png" });
            setShot((previous) => {
              if (previous && previous.url) URL.revokeObjectURL(previous.url);
              return { blob, url: URL.createObjectURL(blob), width: value.width, height: value.height, name: captureFileName(value.url, new Date()) };
            });
          } catch (e) {
            setError(e && e.code === "unknown" ? "Reinicia CLDESH para usar la captura del panel." : friendlyError((e && e.message) || e));
          } finally {
            setCapturing(false);
          }
        };
        const closeShot = () => setShot((previous) => { if (previous && previous.url) URL.revokeObjectURL(previous.url); return null; });
        React.useEffect(() => () => { if (shot && shot.url) URL.revokeObjectURL(shot.url); }, [shot]);
        const copyShot = async () => {
          if (!shot || !canCopyImage) return;
          try {
            await navigator.clipboard.write([new ClipboardItem({ "image/png": shot.blob })]);
            flashNotice("Captura copiada al portapapeles.");
          } catch (_) {
            setError("El navegador no dejó copiar la imagen; usa «Guardar PNG».");
          }
        };
        const saveShot = () => {
          if (!shot || typeof document === "undefined") return;
          const link = document.createElement("a");
          link.href = shot.url;
          link.download = shot.name;
          document.body.appendChild(link);
          link.click();
          link.remove();
        };
        const openFind = () => {
          setFindOpen(true);
          setTimeout(() => {
            const input = findRef.current;
            if (!input || typeof input.focus !== "function") return;
            input.focus();
            if (typeof input.select === "function") input.select();
          }, 0);
        };
        const closeFind = () => {
          setFindOpen(false);
          setFindStatus("");
          const root = rootRef.current;
          const view = root && typeof root.querySelector === "function" ? root.querySelector("[data-dsh-browser-view]") : null;
          if (view && typeof view.focus === "function") view.focus();
        };
        const runFind = async (direction) => {
          const query = findQuery.trim();
          if (!sessionId || query === "") {
            setFindStatus("");
            return;
          }
          const way = query !== searchedQuery.current ? "start" : direction;
          searchedQuery.current = query;
          setFindBusy(true);
          setFindStatus("Buscando…");
          setError("");
          try {
            const value = await deps.rpc("find", { session: sessionId, query, direction: way });
            setFindStatus((prev) => {
              if (value && value.counted === false && value.found === true && /^\d+ coincidencia/u.test(prev)) return prev;
              return findStatusText(value);
            });
          } catch (e) {
            setFindStatus("");
            setError(friendlyError((e && e.message) || e));
          } finally {
            setFindBusy(false);
          }
        };
        const onPanelKey = (event) => {
          if (!event || event.altKey || event.isComposing) return;
          const ctrl = Boolean(event.ctrlKey || event.metaKey);
          if (!ctrl || event.shiftKey || String(event.key).toLowerCase() !== "f") return;
          event.preventDefault();
          if (typeof event.stopPropagation === "function") event.stopPropagation();
          openFind();
        };
        // Atajos del navegador con la vista en vivo enfocada: F5/Ctrl+R, Alt+←/→, Ctrl+L, Ctrl+F, Ctrl+C, zoom y captura.
        const onBrowserKey = (action) => {
          if (action === 'inspector' && sessionId && live === true) setInspectorOpen((open) => !open);
          else if (action === "zoom-in") changeZoom(1);
          else if (action === "zoom-out") changeZoom(-1);
          else if (action === "zoom-reset") changeZoom(0);
          else if (action === "capture") takeCapture();
          else if (action === "reload") step("reload", "Recargando…")();
          else if (action === "reload-hard") step("reload", "Recargando sin caché…", true)();
          else if (action === "back") step("back", "Volviendo…")();
          else if (action === "forward") step("forward", "Avanzando…")();
          else if (action === "address" && addressRef.current) addressRef.current.focus();
          else if (action === "find") openFind();
          else if (action === "find-next" || action === "find-prev") {
            if (!findQuery.trim()) openFind();
            else runFind(action === "find-prev" ? "previous" : "next");
          }
          else if (action === "newtab" && sessionId) tabOp("create", {})();
          else if (action === "reopen" && sessionId) reopenClosedTab();
          else if (action === "closetab" && sessionId) {
            const current = tabs.find((tab) => tab.active);
            if (current && tabs.length > 1) tabOp("close", { tabId: current.tabId })();
          }
          else if (action === "copy" && sessionId) {
            deps.rpc("copy", { session: sessionId }).then((value) => {
              const text = value && typeof value.text === "string" ? value.text : "";
              if (text && typeof navigator !== "undefined" && navigator.clipboard && typeof navigator.clipboard.writeText === "function") return navigator.clipboard.writeText(text);
              return undefined;
            }).catch(() => setError("No se pudo copiar la selección."));
          }
        };

        const flushText = React.useCallback(() => {
          if (textTimer.current !== null) { clearTimeout(textTimer.current); textTimer.current = null; }
          const text = textBuffer.current;
          textBuffer.current = "";
          if (text && sessionRef.current) run("Escribiendo…", "text", { session: sessionRef.current, text });
        }, [run]);

        const onViewClick = (event) => {
          if (!sessionId) return;
          if (viewRef.current && typeof viewRef.current.focus === "function") viewRef.current.focus({ preventScroll: true });
          const image = imageRef.current;
          const point = pointFraction(image && image.getBoundingClientRect ? image.getBoundingClientRect() : null, event.clientX, event.clientY);
          if (!point) return;
          flushText();
          const button = event.button === 1 ? "middle" : event.button === 2 ? "right" : "left";
          const modifiers = [];
          if (event.metaKey && !event.ctrlKey) modifiers.push("meta");
          else if (event.ctrlKey) modifiers.push("ctrl");
          if (event.shiftKey) modifiers.push("shift");
          if (event.altKey) modifiers.push("alt");
          const opensTab = button === "middle" || modifiers.includes("ctrl") || modifiers.includes("meta");
          run(opensTab ? "Abriendo el enlace…" : "Haciendo clic…", "click", {
            session: sessionId,
            x: point.x,
            y: point.y,
            ...(button !== "left" ? { button } : {}),
            ...(modifiers.length ? { modifiers } : {}),
          });
        };
        const onKeyDown = (event) => {
          if (!sessionId) return;
          if (shotMenu && event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setShotMenu(null);
            return;
          }
          if (isAddressEscape(event)) {
            event.preventDefault();
            event.stopPropagation();
            flushText();
            if (addressRef.current) addressRef.current.focus();
            return;
          }
          // Los mismos atajos que la vista en vivo: F5, Ctrl+T, Ctrl+F, Alt+flechas. El tecleo sigue
          // agrupado, porque cada captura es un pedido.
          const browserKey = liveKey(event);
          if (browserKey && browserKey.browser) {
            event.preventDefault();
            event.stopPropagation();
            flushText();
            onBrowserKey(browserKey.browser);
            return;
          }
          const intent = keyIntent(event);
          if (!intent) return;
          event.preventDefault();
          event.stopPropagation();
          if (intent.text) {
            textBuffer.current += intent.text;
            if (textTimer.current !== null) clearTimeout(textTimer.current);
            textTimer.current = setTimeout(flushText, TEXT_FLUSH_MS);
            return;
          }
          flushText();
          run("Tecla " + intent.key, "key", { session: sessionId, key: intent.key });
        };
        const onPaste = (event) => {
          if (!sessionId) return;
          const text = event.clipboardData && typeof event.clipboardData.getData === "function" ? event.clipboardData.getData("text") : "";
          if (!text) return;
          event.preventDefault();
          flushText();
          run("Pegando…", "text", { session: sessionId, text: text.slice(0, 2000) });
        };
        // La rueda necesita un oyente no pasivo para que no desplace la barra lateral.
        React.useEffect(() => {
          const view = viewRef.current;
          if (!view || typeof view.addEventListener !== "function") return undefined;
          const onWheel = (event) => {
            if (!sessionRef.current) return;
            event.preventDefault();
            const delta = wheelPixels(event);
            const acc = wheelAcc.current;
            acc.dx += delta.dx;
            acc.dy += delta.dy;
            if (acc.timer !== null) return;
            acc.timer = frameScheduler(deps)(() => {
              const payload = { session: sessionRef.current, dx: Math.round(acc.dx), dy: Math.round(acc.dy) };
              acc.dx = 0; acc.dy = 0; acc.timer = null;
              deps.rpc("wheel", payload).catch((e) => setError(String((e && e.message) || e)));
            });
          };
          view.addEventListener("wheel", onWheel, { passive: false });
          return () => view.removeEventListener("wheel", onWheel);
        }, [sessionId]);
        React.useEffect(() => () => {
          if (textTimer.current !== null) clearTimeout(textTimer.current);
          if (statusNoticeTimer.current !== null) clearTimeout(statusNoticeTimer.current);
          if (tabsRetryRef.current) tabsRetryRef.current.cancel();
        }, []);

        const interrupt = () => {
          if (!sessionId || typeof fetch !== "function") return;
          fetch(INTERRUPT_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sessionId }) }).catch(() => {});
        };
        const stop = () => { if (sessionId) run("Cerrando…", "stop", { session: sessionId }); };
        const reopenClosedTab = () => {
          const taken = takeClosedTab(closedTabsRef.current);
          if (!taken.item) { flashNotice("No hay una pestaña cerrada para reabrir."); return; }
          closedTabsRef.current = taken.stack;
          run("Reabriendo pestaña…", "tab", { session: sessionId, op: "create", url: taken.item.url }).then((value) => {
            if (value && Array.isArray(value.tabs)) {
              setTabs(value.tabs);
              return;
            }
            closedTabsRef.current = restoreClosedTab(closedTabsRef.current, taken.item);
          });
        };
        const tabOp = (op, extra) => async () => {
          const value = await run(op === "create" ? "Nueva pestaña…" : "", "tab", { session: sessionId, op, ...extra });
          if (value && Array.isArray(value.tabs)) {
            setTabs(value.tabs);
            if (op === "create" && folderState.activeFolder !== "all") {
              const active = folderState.folders.find((f) => f.id === folderState.activeFolder);
              const created = value.tabs.find((t) => t.active);
              if (active && created) folderStore.assignTabs(conversationId, active.name, [created]);
            }
          }
        };

        const allTabs = folderStore.mergeTabs(conversationId, tabs, url);
        const connection = connectionInfo(url, securityStatus, activeTab && activeTab.tabId, sessionId);
        const personalTarget = sessionId ? personalBrowserTarget(url) : "";
        const openPersonal = openPersonalButtonState(Boolean(personalTarget), openingPersonal);
        const openInPersonalBrowser = async () => {
          // Con `aria-disabled` el botón sigue enfocable y el clic llega igual: se corta acá.
          if (!personalTarget || openingPersonal) return;
          setOpeningPersonal(true);
          setError("");
          try {
            await deps.rpc("open-user", { url: personalTarget, session: sessionRef.current || undefined });
            flashNotice("Se envió la dirección a tu navegador personal.");
          } catch (e) {
            setError("No se pudo abrir en tu navegador personal: " + String((e && e.message) || e));
          } finally {
            setOpeningPersonal(false);
          }
        };
        const closeSecurityDetails = () => {
          setSecurityOpen(false);
          const trigger = securityTriggerRef.current;
          securityTriggerRef.current = null;
          if (trigger && trigger.isConnected !== false && typeof trigger.focus === "function") trigger.focus();
          else focusMenuTrigger(menuRef.current);
        };
        const showSecurityDetails = async (forceOpen, source) => {
          if (securityOpen && !forceOpen) { securityRequest.current += 1; closeSecurityDetails(); return; }
          securityTriggerRef.current = source === "security"
            ? securityButtonRef.current
            : (menuRef.current?.querySelector?.("button") || null);
          const request = ++securityRequest.current;
          setSecurityOpen(true);
          setSecurityDetails(null);
          setPermissionDetails(null);
          if (!sessionId) return;
          let targetTab = activeTab;
          if (!targetTab) {
            try {
              const fetched = await deps.rpc("tabs", { session: sessionId });
              const list = Array.isArray(fetched && fetched.tabs) ? fetched.tabs : [];
              if (sessionRef.current === sessionId && list.length) setTabs((prev) => keepTabHistory(prev, list));
              targetTab = list.find((t) => t.active) || list[0] || null;
            } catch (_) {
              targetTab = null;
            }
          }
          if (!targetTab || request !== securityRequest.current || sessionRef.current !== sessionId) return;
          const targetUrl = targetTab.url && targetTab.url !== "about:blank" ? targetTab.url : url;
          const details = await readSiteDiagnostics(deps.rpc, sessionId, targetTab.tabId, targetUrl);
          if (request !== securityRequest.current || sessionRef.current !== sessionId) return;
          setSecurityDetails(details.security);
          setPermissionDetails(details.permissions);
          if (!details.security.error) setSecurityStatus({ sessionId, tabId: targetTab.tabId, security: details.security });
        };
        let googleLogin = false;
        try { const host = new URL(address.trim() || url).hostname.toLowerCase(); googleLogin = host === "accounts.google.com" || host === "login.google.com"; } catch (_) { /* dirección en edición */ }
        const clearData = async () => {
          setMenuOpen(false);
          setConfirmClear(false);
          const value = await run("Borrando datos de navegación…", "reset-data", { confirm: true });
          if (value) {
            if (typeof folderStore.clearConversation === "function") folderStore.clearConversation(conversationId);
            setTabs([]);
            setChosen(null);
            setAddress("");
            setSecurityOpen(false);
            setSecurityStatus(null);
            setImportOpen(false);
            flashNotice("Datos de navegación borrados.");
          }
        };

        const activateTab = async (tab) => {
          if (!tab) return;
          const liveMatch = !tab.virtual && tabs.find((x) => String(x.tabId) === String(tab.tabId));
          if (liveMatch && tabs.length > 1 && sessionId) {
            await tabOp("select", { tabId: liveMatch.tabId })();
            return;
          }
          if (!tab.url) return;
          setAddress(tab.url);
          if (!sessionId) {
            await startedHere(await run("Abriendo el navegador…", "start", { conversationId, url: tab.url }));
            return;
          }
          await run("Abriendo…", "navigate", { session: sessionId, url: tab.url });
        };

        const closeTab = async (tab) => {
          if (!tab) return;
          folderStore.removeTab(conversationId, tab);
          const liveMatch = !tab.virtual && tabs.find((x) => String(x.tabId) === String(tab.tabId));
          if (liveMatch && tabs.length > 1 && sessionId) {
            await tabOp("close", { tabId: liveMatch.tabId })();
          }
        };

        const citeActiveTab = () => {
          const targetTab = activeTab || allTabs.find((x) => x.active) || (url ? { title: url, url } : null);
          const text = formatCitation({ kind: "tab", tab: targetTab });
          if (!text) return;
          if (typeof document !== "undefined") citeInComposer(document, text);
        };

        const citeActiveFolder = () => {
          const activeFolderObj = folderState.folders.find((f) => f.id === folderState.activeFolder);
          const list = folderStore.filterTabs(conversationId, allTabs);
          const text = formatCitation({
            kind: "folder",
            name: activeFolderObj ? activeFolderObj.name : "Navegador",
            tabs: list,
          });
          if (!text) return;
          if (typeof document !== "undefined") citeInComposer(document, text);
        };

        const sourceKey = (folder) => JSON.stringify([folder.browser || '', folder.profile || '']);
        const sources = new Map(importFolders.map((folder) => [sourceKey(folder), [personalNames[folder.browser] || folder.browser, folder.profile].filter(Boolean).join(' · ') || 'Sin perfil identificado']));
        const visibleFoldersInImport = filterImportFolders(importFolders.filter((folder) => !sources.has(importSource) || sourceKey(folder) === importSource), importQuery, importCustomNames);
        const selectedImportCount = visibleFoldersInImport.reduce(
          (acc, f) => acc + (f.tabs || []).filter((t) => importSelected[importTabKey(t)]).length,
          0
        );
        const totalVisibleImportTabs = visibleFoldersInImport.reduce((acc, f) => acc + (f.tabs || []).length, 0);

        const folderCounts = folderStore.countsFor(conversationId, allTabs);
        const filteredTabs = folderStore.filterTabs(conversationId, allTabs);
        const visibleTabs = filteredTabs.length ? filteredTabs : allTabs;

        // La observación no distingue quién actúa: durante una acción tuya (y un momento después) no se
        // anuncia «El agente está…».
        const busy = Boolean(session && isBusyAction(session.action) && !pending && now - lastUserAt.current > USER_ECHO_MS);
        const status = !snapshot.available
          ? "El navegador interno de CLDESH no está disponible"
          : !session ? ""
          : busy ? actionText(session.action) + " · " + elapsedText(session.since, now)
          // Quieto: «Listo», como un navegador («inactivo» parece un error).
          : !session.action || session.action === "idle" ? "Listo" : actionText(session.action);

        const handleMenuAction = (action, linkUrl) => {
          if (action === "back") step("back", "Volviendo…")();
          else if (action === "forward") step("forward", "Avanzando…")();
          else if (action === "reload") step("reload", "Recargando…")();
          else if (action === "open-tab" && linkUrl) run("Abriendo en una pestaña nueva…", "tab", { session: sessionId, op: "create", url: linkUrl }).then((value) => { if (value && Array.isArray(value.tabs)) setTabs(value.tabs); });
          else if (action === "open-user" && linkUrl) deps.rpc("open-user", { url: linkUrl, session: sessionRef.current || undefined }).then(() => flashNotice("Abierto en tu navegador personal.")).catch((e) => setError(String((e && e.message) || e)));
          else if ((action === "copy-link" && linkUrl) || action === "copy-address") {
            const text = action === "copy-link" ? linkUrl : (address.trim() || url);
            const write = typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText;
            if (!text || !write) { setError("No se pudo copiar."); return; }
            write.call(navigator.clipboard, text).then(() => flashNotice("Copiado.")).catch(() => setError("No se pudo copiar."));
          }
        };
        const focusTabMenuTrigger = () => {
          const trigger = tabMenuTriggerRef.current;
          tabMenuTriggerRef.current = null;
          if (trigger && trigger.isConnected !== false && typeof trigger.focus === "function") trigger.focus();
        };
        const openTabMenu = (event, tab) => {
          event.preventDefault();
          if (typeof event.stopPropagation === "function") event.stopPropagation();
          const target = event.currentTarget;
          tabMenuTriggerRef.current = (target && typeof target.getAttribute === "function" && target.getAttribute("role") === "tab")
            ? target
            : (target?.querySelector?.('[role="tab"]') || (typeof document !== "undefined" ? document.activeElement : null));
          const root = rootRef.current;
          const rect = root && typeof root.getBoundingClientRect === "function" ? root.getBoundingClientRect() : null;
          const placed = placeContextMenu(rect, event.clientX, event.clientY);
          setTabMenu({ left: placed.left, top: placed.top, tab });
        };
        const runTabMenuAction = (action) => {
          const entry = tabMenu && tabMenu.tab;
          setTabMenu(null);
          if (action !== "close-tab") focusTabMenuTrigger();
          else tabMenuTriggerRef.current = null;
          if (!entry) return;
          if (action === "reload-tab") {
            (async () => { if (!entry.active) await activateTab(entry); step("reload", "Recargando…")(); })();
          } else if (action === "duplicate-tab") {
            tabOp("create", { url: entry.url || "about:blank" })();
          } else if (action === "copy-tab-address") {
            const text = entry.url || "";
            const write = typeof navigator !== "undefined" && navigator.clipboard && navigator.clipboard.writeText;
            if (!text || !write) { setError("No se pudo copiar."); return; }
            write.call(navigator.clipboard, text).then(() => flashNotice("Copiado.")).catch(() => setError("No se pudo copiar."));
          } else if (action === "open-tab-user") {
            if (entry.url) deps.rpc("open-user", { url: entry.url, session: sessionRef.current || undefined }).then(() => flashNotice("Abierto en tu navegador personal.")).catch((e) => setError(String((e && e.message) || e)));
          } else if (action === "close-tab") {
            closeTab(entry);
          }
        };
        const openShotMenu = (event) => {
          event.preventDefault();
          if (typeof event.stopPropagation === "function") event.stopPropagation();
          const view = viewRef.current;
          const rect = view && typeof view.getBoundingClientRect === "function" ? view.getBoundingClientRect() : null;
          const image = imageRef.current;
          const point = pointFraction(image && image.getBoundingClientRect ? image.getBoundingClientRect() : null, event.clientX, event.clientY);
          const placed = placeContextMenu(rect, event.clientX, event.clientY);
          const left = placed.left;
          const top = placed.top;
          const token = (openShotMenu.seq = (openShotMenu.seq || 0) + 1);
          setShotMenu({ left, top, url: null, token });
          if (!point || !sessionId) return undefined;
          return deps.rpc("link-at", { session: sessionId, x: point.x, y: point.y }).then((value) => {
            setShotMenu((current) => current && current.token === token ? { ...current, url: value && typeof value.url === "string" ? value.url : null } : current);
          }).catch((e) => setError(String((e && e.message) || e)));
        };
        return h("div", { "data-dsh-browser": "", ref: rootRef, onKeyDownCapture: onPanelKey, onClick: () => { if (tabMenu) { setTabMenu(null); tabMenuTriggerRef.current = null; } } },
          h("form", { "data-dsh-browser-bar": "", onSubmit: go },
            // Atrás/adelante se apagan cuando el historial de la pestaña no tiene a dónde ir (como un navegador);
            // sin ese dato (vista sin conexión en vivo) quedan como antes. El atajo va en el título.
            h("button", { type: "button", title: "Atrás (Alt+←)", "aria-label": "Atrás", "aria-keyshortcuts": "Alt+ArrowLeft", disabled: !sessionId || (activeTab && activeTab.canGoBack === false), onClick: step("back", "Volviendo…") }, h(Icon.back)),
            h("button", { type: "button", title: "Adelante (Alt+→)", "aria-label": "Adelante", "aria-keyshortcuts": "Alt+ArrowRight", disabled: !sessionId || (activeTab && activeTab.canGoForward === false), onClick: step("forward", "Avanzando…") }, h(Icon.forward)),
            live === true && pageLoading
              ? h("button", { type: "button", title: "Detener la carga", "aria-label": "Detener la carga", disabled: !sessionId, onClick: () => { if (sessionId) deps.rpc("history", { session: sessionId, step: "stop" }).catch((e) => setError(friendlyError((e && e.message) || e))); } }, h(Icon.stop))
              : h("button", { type: "button", title: "Recargar (F5)", "aria-label": "Recargar", "aria-keyshortcuts": "F5 Control+R", disabled: !sessionId, onClick: step("reload", "Recargando…") }, h(Icon.reload)),
            sessionId && url && connection.kind !== "none"
              ? /^https:/iu.test(url)
                ? h("button", { ref: securityButtonRef, type: "button", "data-dsh-browser-security": connection.kind, title: connection.label, "aria-label": connection.label, "aria-expanded": securityOpen ? "true" : "false", onClick: () => showSecurityDetails(false, "security") },
                    connection.kind === "secure" ? h(Icon.lock) : h(Icon.warn),
                    connection.kind === "insecure" ? h("span", { "data-dsh-browser-security-text": "" }, "Revisar") : null)
                : h("span", { "data-dsh-browser-security": connection.kind, title: connection.label, "aria-label": connection.label, role: "img" },
                    connection.kind === "local" ? h(Icon.home) : h(Icon.warn),
                    connection.kind === "insecure" ? h("span", { "data-dsh-browser-security-text": "" }, "No seguro") : null)
              : null,
            live === true && pageLoading ? h("span", { className: "cldesh-ui-spinner", "data-dsh-browser-spinner": "", "data-in-bar": "", role: "status", "aria-label": "Cargando la página" }) : null,
            h("input", {
              ref: addressRef,
              type: "text",
              "data-dsh-browser-address": "",
              value: address,
              placeholder: sessionId ? "Dirección o búsqueda" : "Escribe una dirección para abrir el navegador",
              "aria-label": "Dirección",
              spellCheck: false,
              autoComplete: "off",
              onFocus: (event) => { setEditing(true); if (event.target && typeof event.target.select === "function") event.target.select(); },
              onBlur: () => setEditing(false),
              onChange: (event) => setAddress(event.target.value),
              onKeyDown: (event) => { if (event.key === "Escape") { setEditing(false); setAddress(url); event.target.blur(); } },
            }),
            floating && typeof props.onExpand === "function"
              ? h("button", { type: "button", "data-dsh-browser-expand": "", title: "Ampliar el navegador al panel lateral", "aria-label": "Ampliar el navegador al panel lateral", onClick: () => props.onExpand() }, "Ampliar")
              : null,
            !floating && typeof props.onShrink === "function"
              ? h("button", { type: "button", "data-dsh-browser-shrink": "", title: "Pasar el navegador a una ventana pequeña", "aria-label": "Pasar el navegador a una ventana pequeña", onClick: () => props.onShrink() }, "Ventana pequeña")
              : null,
            // Como la lupa de Chrome: con un zoom distinto de 100 % queda a la vista y un clic lo restablece.
            live === true && sessionId && Math.abs(zoom - 1) > 0.001
              ? h("button", { type: "button", "data-dsh-browser-zoom-badge": "", title: "Zoom " + zoomLabel(zoom) + ": volver a 100 % (Ctrl 0)", "aria-label": "Zoom " + zoomLabel(zoom) + ", volver a 100 %", onClick: () => changeZoom(0) }, zoomLabel(zoom))
              : null,
            h("button", { type: "button", "data-dsh-browser-open-user": "", title: personalTarget ? "Abrir la página actual en tu navegador personal" : "Abre una página http o https para usar esta opción", "aria-label": OPEN_PERSONAL_LABEL, "aria-busy": openPersonal.busy ? "true" : undefined, "aria-disabled": openPersonal.busy ? "true" : undefined, disabled: openPersonal.disabled, onClick: openInPersonalBrowser },
              openPersonal.busy
                ? h("span", { className: "cldesh-ui-spinner", "data-dsh-browser-spinner": "", "aria-hidden": "true" })
                : h(Icon.external),
              h("span", { "data-dsh-browser-open-user-label": "" }, OPEN_PERSONAL_LABEL)),
            h("button", {
              type: "button",
              "data-dsh-browser-import-toggle": "",
              "data-open": importOpen ? "true" : undefined,
              title: "Importar pestañas del navegador principal por carpetas",
              "aria-label": "Importar pestañas",
              disabled: !conversationId,
              onClick: toggleImportPanel,
            }, h(Icon.importTabs)),
            sessionId && url
              ? h("button", {
                  type: "button",
                  "data-dsh-browser-cite": "",
                  title: "Citar pestaña actual en el chat",
                  "aria-label": "Citar pestaña en el chat",
                  onClick: citeActiveTab,
                }, h(Icon.cite))
              : null,
            sessionId && live === true
              ? h("button", {
                  type: "button",
                  "data-dsh-browser-capture": "",
                  title: "Captura de la vista (Ctrl+Shift+S)",
                  "aria-label": capturing ? "Tomando la captura" : "Tomar una captura de la vista",
                  "aria-busy": capturing ? "true" : undefined,
                  disabled: capturing,
                  onClick: takeCapture,
                }, capturing ? h("span", { className: "cldesh-ui-spinner", "data-dsh-browser-spinner": "", "aria-hidden": "true" }) : h(Icon.camera))
              : null,
            h("span", { "data-dsh-browser-menu-wrap": "", ref: menuRef },
              h("button", {
                type: "button",
                "data-open": menuOpen ? "true" : undefined,
                title: "Más opciones",
                "aria-label": "Más opciones del navegador",
                "aria-haspopup": "menu",
                "aria-expanded": menuOpen ? "true" : "false",
                onClick: () => { setMenuOpen(!menuOpen); setConfirmClear(false); },
              }, h(Icon.more)),
              menuOpen && !confirmClear
                ? h("div", { "data-dsh-browser-menu": "", role: "menu", "aria-label": "Opciones del navegador", onKeyDown: menuArrowKeys },
                     personalTarget && personalBrowsers.length > 1 ? h('div', { role: 'group', 'aria-label': 'Abrir en otro navegador', 'data-dsh-personal-choices': '' },
                       h('span', null, 'Abrir en otro navegador'), personalBrowsers.slice(1).map((browser) => h('button', { type: 'button', key: browser, role: 'menuitem', onClick: () => {
                         setMenuOpen(false);
                         deps.rpc('open-user', { url: personalTarget, session: sessionId, browser }).then(() => flashNotice('Dirección enviada a ' + personalNames[browser] + '.'), (error) => setError(String(error?.message || error)));
                       } }, personalNames[browser]))) : null,
                    h("button", {
                      type: "button", role: "menuitem",
                      onClick: () => { setMenuOpen(false); showSecurityDetails(true, "menu"); },
                    }, h(Icon.lock), h("span", null, "Revisar conexión y permisos")),
                    h("div", { "data-dsh-browser-menu-label": "", id: "dsh-browser-view-size" }, "Tamaño de la página"),
                    h("div", { role: "group", "aria-labelledby": "dsh-browser-view-size", "data-dsh-browser-menu-group": "" },
                      VIEW_MODES.filter((item) => item.id !== "phone" || live === true).map((item) => h("button", {
                        key: item.id,
                        type: "button",
                        role: "menuitemradio",
                        "aria-checked": mode === item.id ? "true" : "false",
                        onClick: () => {
                          setMode(item.id);
                          setMenuOpen(false);
                          if (sessionId && !liveRef.current) fitToPanel(sessionId, false, item.id);
                          flashNotice(item.notice);
                        },
                      }, item.id === "phone" ? h(Icon.phone) : item.id === "desktop" ? h(Icon.desktop) : h(Icon.fit), h("span", null, item.label), mode === item.id ? h("span", { "data-dsh-browser-menu-check": "", "aria-hidden": "true" }, "✓") : null))),
                    live === true && sessionId
                      ? h("div", { "data-dsh-browser-zoom": "", role: "group", "aria-label": "Zoom de la página" },
                          h("span", { "data-dsh-browser-zoom-label": "" }, "Zoom"),
                          h("button", { type: "button", "aria-label": "Alejar (Ctrl -)", title: "Alejar (Ctrl -)", disabled: zoom <= 0.5, onClick: () => changeZoom(-1) }, "−"),
                          h("button", { type: "button", "data-dsh-browser-zoom-value": "", "aria-label": "Restablecer el zoom a 100 % (Ctrl 0)", title: "Restablecer (Ctrl 0)", onClick: () => changeZoom(0) }, zoomLabel(mode === "panel" ? zoom : 1)),
                          h("button", { type: "button", "aria-label": "Acercar (Ctrl +)", title: "Acercar (Ctrl +)", disabled: zoom >= 2, onClick: () => changeZoom(1) }, "+"))
                      : null,
                    h("button", { type: "button", role: "menuitem", "data-danger": "true", onClick: () => setConfirmClear(true) }, h(Icon.trash), h("span", null, "Borrar datos de navegación…")))
                : null,
              menuOpen && confirmClear
                ? h("div", {
                    "data-dsh-browser-menu": "",
                    "data-dsh-browser-menu-confirm": "",
                    role: "alertdialog",
                    "aria-label": "Confirmar el borrado",
                    "aria-describedby": "dsh-browser-clear-desc-" + (sessionId || "default"),
                  },
                    h("p", { id: "dsh-browser-clear-desc-" + (sessionId || "default") }, "Se cierra el navegador interno y se borran cookies, inicios de sesión, historial y caché. Lo que el agente esté haciendo en él se corta."),
                    h("div", null,
                      h("button", { type: "button", autoFocus: true, onClick: () => setConfirmClear(false) }, "Cancelar"),
                      h("button", { type: "button", "data-danger": "true", onClick: clearData }, "Borrar")))
                : null),
            live === true && sessionId ? h('button', { ref: inspectorButton, type: 'button', 'data-dsh-inspector-toggle': '', 'aria-expanded': inspectorOpen, 'aria-keyshortcuts': 'Control+Shift+I', onClick: () => setInspectorOpen(!inspectorOpen) },
               'Inspector', currentDiagnostics && (currentDiagnostics.consoleErrors || currentDiagnostics.networkFailed) ? h('span', { 'data-dsh-inspector-count': '', 'aria-label': `${currentDiagnostics.consoleErrors} errores de consola y ${currentDiagnostics.networkFailed} fallos de red` }, `${currentDiagnostics.consoleErrors}/${currentDiagnostics.networkFailed}`) : null) : null,
             live === true && sessionId ? h('button', { ref: pickerButton, type: 'button', 'data-dsh-inspector-toggle': '', 'aria-pressed': picking, onClick: () => setPicking(!picking),
               onKeyDown: (e) => { if (e.key === 'Escape') { e.stopPropagation(); setPicking(false); } } }, 'Señalar elemento') : null,
             live !== true && sessionId ? h("button", { type: "button", title: "Ajustar la ventana al panel (la página se ve a tamaño real)", "aria-label": "Ajustar la ventana al panel", onClick: () => fitToPanel(sessionId, false) }, h(Icon.fit)) : null,
            sessionId ? h("button", { type: "button", title: "Cerrar este navegador", "aria-label": "Cerrar este navegador", onClick: stop }, h(Icon.stop)) : null),
          // Sin vista en vivo: en modo externo no hay screencast ni captura posible. Decirlo, no parecer roto.
          live === false
            ? h("div", { "data-dsh-browser-external": "", role: "status" },
                "Sin vista en vivo: el panel muestra capturas. En modo externo maneja tu navegador personal; la vista en vivo, la captura y el inspector necesitan el navegador interno de CLDESH (quitá «external: true» o poné DSH_BROWSER_EXTERNAL=0).")
            : null,
          findOpen
            ? h("form", {
                "data-dsh-browser-find": "",
                role: "search",
                "aria-label": "Buscar en la página",
                onSubmit: (event) => { event.preventDefault(); return runFind("next"); },
              },
                h("input", {
                  ref: findRef,
                  type: "text",
                  "data-dsh-browser-find-input": "",
                  value: findQuery,
                  placeholder: "Buscar en la página",
                  "aria-label": "Texto a buscar",
                  "aria-keyshortcuts": "Enter Shift+Enter Escape",
                  spellCheck: false,
                  autoComplete: "off",
                  onChange: (event) => { setFindQuery(event.target.value); searchedQuery.current = ""; },
                  onKeyDown: (event) => {
                    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); closeFind(); return; }
                    if (event.key === "F3") { event.preventDefault(); event.stopPropagation(); runFind(event.shiftKey ? "previous" : "next"); return; }
                    if (event.key !== "Enter") return;
                    event.preventDefault();
                    runFind(event.shiftKey ? "previous" : "next");
                  },
                }),
                h("button", { type: "button", "aria-label": "Coincidencia anterior", title: "Anterior (Mayús+Enter)", disabled: findBusy || !sessionId || findQuery.trim() === "", onClick: () => runFind("previous") }, "Anterior"),
                h("button", { type: "submit", "aria-label": "Coincidencia siguiente", title: "Siguiente (Enter)", disabled: findBusy || !sessionId || findQuery.trim() === "" }, "Siguiente"),
                h("button", { type: "button", "aria-label": "Cerrar la búsqueda", title: "Cerrar (Esc)", onClick: closeFind }, "Cerrar"),
                h("span", { "data-dsh-browser-find-status": "", role: "status", "aria-live": "polite" }, findBusy ? "Buscando…" : findStatus))
            : null,
          securityOpen
            ? h("section", {
                "data-dsh-browser-security-details": "", role: "dialog", "aria-label": "Conexión y permisos del sitio",
                onKeyDown: (event) => { if (event.key === "Escape") { event.stopPropagation(); closeSecurityDetails(); } },
              },
                h("button", { type: "button", "data-dsh-browser-security-close": "", "aria-label": "Cerrar diagnóstico", title: "Cerrar (Esc)", autoFocus: true, onClick: closeSecurityDetails }, "×"),
                h("strong", null, connection.label || "Seguridad de la conexión"),
                securityDetails?.error
                  ? h("p", null, securityDetails.error)
                  : securityDetails
                    ? h("dl", null,
                        h("dt", null, "Protocolo"), h("dd", null, securityDetails.protocol || "No informado"),
                        h("dt", null, "Emisor"), h("dd", null, securityDetails.issuer || "No informado"),
                        h("dt", null, "Certificado válido hasta"), h("dd", null, certificateDate(securityDetails.valid_to)),
                        h("dt", null, "Error de certificado"), h("dd", null, securityDetails.certificate_error ? "Sí" : "No detectado"),
                        Array.isArray(securityDetails.explanations) && securityDetails.explanations.length
                          ? h("div", { "data-dsh-browser-security-explanations": "" }, securityDetails.explanations.map((item, index) => h("p", { key: index }, String(item)))) : null)
                    : h("p", null, sessionId && activeTab ? [h("span", { key: "s", className: "cldesh-ui-spinner", "aria-hidden": "true" }), " Consultando el estado del certificado…"] : "No hay una pestaña activa para consultar."),
                h("div", { "data-dsh-browser-permissions": "" },
                  h("strong", null, "Permisos del sitio"),
                  permissionDetails?.error ? h("p", null, permissionDetails.error)
                    : permissionDetails ? h("div", null,
                        h("p", null, permissionDetails.origin || "Origen no informado"),
                        h("dl", null, permissionRows(permissionDetails).flatMap((item) => [
                          h("dt", { key: item.name + "-label" }, item.label),
                          h("dd", { key: item.name, "data-permission-state": item.state }, item.text),
                        ])),
                        h("p", null, permissionDetails.secure_context ? "El sitio tiene un contexto seguro para usar estas funciones." : "El contexto del sitio limita las funciones que requieren una conexión segura."),
                        h("p", null, "Estos son los permisos del navegador. El sistema, el dispositivo o el sitio también pueden limitar la función."))
                      : h("p", null, sessionId && activeTab ? [h("span", { key: "s", className: "cldesh-ui-spinner", "aria-hidden": "true" }), " Consultando permisos…"] : "No hay una pestaña activa para consultar."),
                  h("p", null, "Las descargas están bloqueadas. Subir archivos requiere que estén en la carpeta del chat y que las reglas permitan leerlos.")),
                googleLogin
                  ? h("p", { "data-dsh-browser-google-note": "" }, "Google puede bloquear accesos automatizados. Puedes abrir esta dirección en tu navegador personal; las sesiones y cookies no se comparten.")
                  : h("p", null, "El navegador personal no comparte cookies ni permite control desde CLDESH."))
            : null,
          shot
            ? h("section", {
                "data-dsh-browser-shot": "",
                role: "dialog",
                "aria-label": "Captura de la vista",
                onKeyDown: (event) => { if (event.key === "Escape") { event.stopPropagation(); closeShot(); } },
              },
                h("div", { "data-dsh-browser-shot-head": "" },
                  h("strong", null, "Captura"),
                  h("span", null, shot.width + " × " + shot.height + " px"),
                  h("button", { type: "button", "data-dsh-browser-shot-close": "", "aria-label": "Cerrar la captura", title: "Cerrar (Esc)", autoFocus: true, onClick: closeShot }, h(Icon.close))),
                h("img", { src: shot.url, alt: "Captura de la página actual del navegador", "data-dsh-browser-shot-image": "" }),
                h("div", { "data-dsh-browser-shot-actions": "" },
                  canCopyImage ? h("button", { type: "button", onClick: copyShot }, "Copiar imagen") : null,
                  h("button", { type: "button", "data-primary": "true", onClick: saveShot }, "Guardar PNG")))
            : null,
          serverList,
          sessions.length > 1
            ? h("div", { "data-dsh-browser-sessions": "", role: "tablist", "aria-label": "Navegadores de esta conversación" },
                sessions.map((s, index) => h("button", {
                  key: s.sessionId,
                  type: "button",
                  role: "tab",
                  "aria-selected": s.sessionId === sessionId ? "true" : "false",
                  title: (s.url || "") + " · sesión " + s.sessionId,
                  onClick: () => setChosen(s.sessionId),
                }, sessionLabel(s, sessions.length - index))))
            : null,
          folderState.folders.length > 0 || (sessionId && allTabs.length > 1)
            ? (() => {
                const folderTabItems = [{ tabId: "all" }, ...folderState.folders.map((folder) => ({ tabId: folder.id }))];
                const activeFolderObj = folderState.folders.find((f) => f.id === folderState.activeFolder) || null;
                const selectFolderTab = (folderId) => {
                  folderStore.setActive(conversationId, folderId);
                  if (folderId === "all") return;
                  const inFolder = folderStore.filterTabs(conversationId, allTabs, folderId);
                  if (inFolder.length && !inFolder.some((t) => t.active)) activateTab(inFolder[0]);
                };
                const onFolderKeyDown = (event, currentId) => {
                  const nextId = tabKeyboardTarget(folderTabItems, currentId, event.key);
                  if (nextId === null) return;
                  event.preventDefault();
                  const nextIndex = folderTabItems.findIndex((item) => String(item.tabId) === String(nextId));
                  const buttons = event.currentTarget.closest("[data-dsh-browser-folders-list]")?.querySelectorAll('[role="tab"]');
                  if (buttons && buttons[nextIndex]) buttons[nextIndex].focus();
                  selectFolderTab(nextId);
                };
                return h("div", { "data-dsh-browser-folders": "" },
                  h("div", { "data-dsh-browser-folders-list": "", role: "tablist", "aria-label": "Carpetas de pestañas" },
                    h("button", {
                      type: "button",
                      role: "tab",
                      tabIndex: folderState.activeFolder === "all" ? 0 : -1,
                      "data-dsh-browser-folder-chip": "all",
                      "aria-selected": folderState.activeFolder === "all" ? "true" : "false",
                      onClick: () => selectFolderTab("all"),
                      onKeyDown: (event) => onFolderKeyDown(event, "all"),
                    }, `Todas (${folderCounts.all || 0})`),
                    folderState.folders.map((folder) => {
                      const count = folderCounts[folder.id] || 0;
                      const isActive = folderState.activeFolder === folder.id;
                      return h("button", {
                        key: folder.id,
                        type: "button",
                        role: "tab",
                        tabIndex: isActive ? 0 : -1,
                        "data-dsh-browser-folder-chip": folder.id,
                        "aria-selected": isActive ? "true" : "false",
                        title: `Carpeta «${folder.name}» (${count} pestañas)`,
                        onClick: () => selectFolderTab(folder.id),
                        onKeyDown: (event) => onFolderKeyDown(event, folder.id),
                      }, h(Icon.folder), " ", folder.name, ` (${count})`);
                    })),
                  activeFolderObj
                    ? h("button", {
                        type: "button",
                        "data-dsh-browser-folder-remove": activeFolderObj.id,
                        title: `Quitar carpeta «${activeFolderObj.name}»`,
                        "aria-label": `Quitar carpeta ${activeFolderObj.name}`,
                        onClick: () => folderStore.removeFolder(conversationId, activeFolderObj.id),
                      }, "×")
                    : null,
                  folderState.activeFolder !== "all" && filteredTabs.length > 0
                    ? h("button", {
                        type: "button",
                        "data-dsh-browser-folder-cite": "",
                        title: "Citar todas las pestañas de esta carpeta en el chat",
                        onClick: citeActiveFolder,
                      }, "Citar carpeta")
                    : null,
                  newFolderInput !== null
                    ? h("form", {
                        "data-dsh-browser-folder-form": "",
                        onSubmit: (e) => {
                          if (e && typeof e.preventDefault === "function") e.preventDefault();
                          const clean = String(newFolderInput || "").trim();
                          setNewFolderInput(null);
                          if (!clean) return;
                          if (activeTab) folderStore.assignTabs(conversationId, clean, [activeTab]);
                          else folderStore.ensureFolder(conversationId, clean);
                        },
                      },
                        h("input", {
                          type: "text",
                          "data-dsh-browser-folder-input": "",
                          value: newFolderInput,
                          placeholder: "Nombre de carpeta…",
                          "aria-label": "Nombre de la nueva carpeta",
                          autoFocus: true,
                          onChange: (e) => setNewFolderInput(e.target.value),
                          onKeyDown: (e) => { if (e.key === "Escape") setNewFolderInput(null); },
                        }),
                        h("button", { type: "submit", "data-dsh-browser-folder-save": "", disabled: !String(newFolderInput || "").trim() }, "Crear"),
                        h("button", { type: "button", "data-dsh-browser-folder-cancel": "", "aria-label": "Cancelar nueva carpeta", title: "Cancelar (Esc)", onClick: () => setNewFolderInput(null) }, "×"))
                    : h("button", {
                        type: "button",
                        "data-dsh-browser-folder-add": "",
                        title: "Crear carpeta (asigna la pestaña activa)",
                        onClick: () => setNewFolderInput(""),
                      }, "+ Carpeta"));
              })()
            : null,
          allTabs.length > 1 || (sessionId && allTabs.length)
            ? (() => {
                const closableTab = activeTab || allTabs.find((tab) => tab.active) || null;
                return h("div", { "data-dsh-browser-tabs": "" },
                  h("div", { "data-dsh-browser-tabs-list": "", role: "tablist", "aria-label": "Pestañas" },
                    visibleTabs.map((tab) => {
                      const tabFolder = folderState.activeFolder === "all" ? folderStore.folderOfTab(conversationId, tab) : null;
                      return h("button", {
                        key: tab.tabId,
                        type: "button",
                        role: "tab",
                        "data-dsh-browser-tab": "",
                        "data-active": tab.active ? "true" : undefined,
                        tabIndex: tab.active ? 0 : -1,
                        "aria-selected": tab.active ? "true" : "false",
                        title: (tabFolder ? `[${tabFolder.name}] ` : "") + (tab.title && tab.title !== tab.url ? tab.title + "\n" : "") + (tab.url || ""),
                        onContextMenu: (event) => openTabMenu(event, tab),
                        onClick: tab.active ? undefined : () => activateTab(tab),
                        onKeyDown: (event) => {
                          const nextId = tabKeyboardTarget(visibleTabs, tab.tabId, event.key);
                          if (nextId === null) return;
                          event.preventDefault();
                          const nextIndex = visibleTabs.findIndex((item) => String(item.tabId) === String(nextId));
                          const buttons = event.currentTarget.closest("[data-dsh-browser-tabs-list]")?.querySelectorAll('[role="tab"]');
                          if (buttons && buttons[nextIndex]) buttons[nextIndex].focus();
                          activateTab(visibleTabs[nextIndex]);
                        },
                      },
                        tab.loading ? h("span", { className: "cldesh-ui-spinner", "data-dsh-browser-tab-spinner": "", "aria-label": "Cargando" }) : null,
                        tabFolder ? h("span", { "data-dsh-browser-tab-badge": "" }, tabFolder.name) : null,
                        h("span", { "data-dsh-browser-tab-title": "" }, tabLabel(tab)));
                    })),
                  allTabs.length > 1 && closableTab
                    ? h("button", {
                        type: "button",
                        "data-dsh-browser-tab-close": "",
                        title: `Cerrar pestaña «${tabLabel(closableTab)}»`,
                        "aria-label": `Cerrar pestaña ${tabLabel(closableTab)}`,
                        onClick: () => closeTab(closableTab),
                      }, "×")
                    : null,
                  h("button", { type: "button", "data-dsh-browser-tab-new": "", title: "Nueva pestaña del navegador", "aria-label": "Nueva pestaña del navegador", onClick: tabOp("create", {}) }, h(Icon.plus)));
              })()
            : null,
          tabContextMenu(tabMenu, {
            canClose: allTabs.length > 1,
            onAction: runTabMenuAction,
            onClose: () => { setTabMenu(null); focusTabMenuTrigger(); },
          }),
          importOpen
            ? h("div", { "data-dsh-browser-import": "", role: "region", "aria-label": "Importar pestañas del navegador principal" },
                h("div", { "data-dsh-browser-import-head": "" },
                  h("div", { "data-dsh-browser-import-title": "" },
                    h(Icon.folder),
                    h("span", null, "Pestañas del navegador principal"),
                    h("span", { "data-dsh-browser-import-count": "" }, `${totalVisibleImportTabs} pestañas en ${visibleFoldersInImport.length} ${visibleFoldersInImport.length === 1 ? "carpeta" : "carpetas"}`)),
                  h("div", { "data-dsh-browser-import-controls": "" },
                    h("div", { "data-dsh-browser-import-group": "", role: "group", "aria-label": "Agrupar carpetas por" },
                      h("button", {
                        type: "button",
                        "data-dsh-browser-group-btn": "window",
                        "aria-pressed": importGroupBy === "window" ? "true" : "false",
                        onClick: () => changeImportGroupBy("window"),
                      }, "Por ventana"),
                      h("button", {
                        type: "button",
                        "data-dsh-browser-group-btn": "domain",
                        "aria-pressed": importGroupBy === "domain" ? "true" : "false",
                        onClick: () => changeImportGroupBy("domain"),
                      }, "Por dominio")),
                    h("input", {
                      type: "search",
                      "data-dsh-browser-import-search": "",
                      value: importQuery,
                      placeholder: "Filtrar ventana, sitio o título…",
                      "aria-label": "Filtrar pestañas para importar",
                      onChange: (e) => setImportQuery(e.target.value),
                    }),
                    h("button", {
                      type: "button",
                      "data-dsh-browser-import-refresh": "",
                      disabled: importLoading,
                      onClick: () => loadUserTabs(importGroupBy),
                    }, importLoading ? "Buscando…" : "Actualizar"),
                    h("button", {
                      type: "button",
                      "data-dsh-browser-import-close": "",
                      "aria-label": "Cerrar importador",
                      onClick: () => setImportOpen(false),
                    }, "×"))),
                h('div', { 'data-dsh-import-options': '' },
                  sources.size > 1 ? h('label', null, 'Navegador y perfil ', h('select', { value: sources.has(importSource) ? importSource : '', onChange: (e) => setImportSource(e.target.value) },
                    h('option', { value: '' }, 'Todas las fuentes'), Array.from(sources, ([id, label]) => h('option', { key: id, value: id }, label)))) : null,
                  h('label', null, 'Modo ', h('select', { value: importMode, onChange: (e) => setImportMode(e.target.value) },
                    h('option', { value: 'folder' }, 'Lista ligera (1 pestaña viva)'), h('option', { value: 'copy' }, 'Abrir como pestañas reales (el agente las ve)'))),
                  h('small', null, importMode === 'folder' ? 'Las demás direcciones quedan en la lista hasta que las abras.' : 'Cada dirección se abre en una pestaña del navegador interno.')),
                importError
                  ? h("div", { "data-dsh-browser-import-error": "", role: "alert" },
                      h("span", { "data-dsh-browser-import-error-text": "", title: importError }, importError),
                      h("button", { type: "button", "data-dsh-browser-import-retry": "", onClick: () => loadUserTabs(importGroupBy) }, "Reintentar"))
                  : null,
                importLoading && !visibleFoldersInImport.length
                  ? h("div", { "data-dsh-browser-import-empty": "", role: "status" },
                      h("span", { className: "cldesh-ui-spinner", "aria-hidden": "true" }),
                      h("span", null, "Leyendo las ventanas abiertas de tu navegador…"))
                  : !visibleFoldersInImport.length && (!importError || importQuery.trim())
                    ? h("div", { "data-dsh-browser-import-empty": "", role: "status" },
                        importQuery.trim()
                          ? [
                              h("span", { key: "msg" }, `Ninguna pestaña coincide con «${importQuery.trim()}».`),
                              h("button", { key: "clr", type: "button", "data-dsh-browser-import-clear": "", onClick: () => setImportQuery("") }, "Limpiar filtro"),
                            ]
                          : [
                              h("span", { key: "msg" }, "No se encontraron pestañas abiertas en las ventanas personales del navegador."),
                              h("button", { key: "ret", type: "button", "data-dsh-browser-import-clear": "", onClick: () => loadUserTabs(importGroupBy) }, "Buscar otra vez"),
                            ])
                    : !visibleFoldersInImport.length
                      ? null
                      : h("div", { "data-dsh-browser-import-folders": "" },
                        visibleFoldersInImport.map((folder) => {
                          const collapsed = Boolean(importCollapsed[folder.folderId]);
                          const folderTabs = folder.tabs || [];
                          const checkedInFolder = folderTabs.filter((t) => importSelected[importTabKey(t)]).length;
                          const allChecked = folderTabs.length > 0 && checkedInFolder === folderTabs.length;
                          return h("div", { key: folder.folderId, "data-dsh-browser-import-folder": folder.folderId },
                            h("div", { "data-dsh-browser-import-folder-head": "" },
                              h("input", {
                                type: "checkbox",
                                checked: allChecked,
                                "aria-label": `Seleccionar carpeta ${folder.targetName}`,
                                onChange: () => {
                                  const next = { ...importSelected };
                                  for (const t of folderTabs) next[importTabKey(t)] = !allChecked;
                                  setImportSelected(next);
                                },
                              }),
                              h("button", {
                                type: "button",
                                "data-dsh-browser-import-folder-toggle": "",
                                onClick: () => setImportCollapsed({ ...importCollapsed, [folder.folderId]: !collapsed }),
                              }, collapsed ? "▸" : "▾", " ", h(Icon.folder)),
                              h("input", {
                                type: "text",
                                "data-dsh-browser-import-folder-name": "",
                                value: folder.targetName,
                                title: "Nombre de la carpeta al importar",
                                "aria-label": `Nombre de carpeta para ${folder.name}`,
                                onChange: (e) => setImportCustomNames({ ...importCustomNames, [folder.folderId]: e.target.value }),
                              }),
                              h("span", { "data-dsh-browser-import-folder-meta": "" },
                                `${folderTabs.length} ${folderTabs.length === 1 ? "pestaña" : "pestañas"}`,
                                folder.subtitle ? ` · ${folder.subtitle}` : ""),
                              h("button", {
                                type: "button",
                                "data-dsh-browser-import-folder-btn": folder.folderId,
                                onClick: () => importWholeFolder(folder),
                              }, `Importar carpeta (${folderTabs.length})`)),
                            !collapsed
                              ? h("div", { "data-dsh-browser-import-tab-list": "" },
                                  folderTabs.map((tab) => h("div", { key: importTabKey(tab), "data-dsh-browser-import-tab": tab.tabId },
                                    h("label", { "data-dsh-browser-import-tab-label": "" },
                                      h("input", {
                                        type: "checkbox",
                                        checked: Boolean(importSelected[importTabKey(tab)]),
                                        onChange: () => setImportSelected({ ...importSelected, [importTabKey(tab)]: !importSelected[importTabKey(tab)] }),
                                      }),
                                      h("span", { "data-dsh-browser-import-tab-title": "", title: tab.url }, tab.title || tab.url),
                                      tab.host ? h("span", { "data-dsh-browser-import-tab-host": "" }, tab.host) : null),
                                    h("div", { "data-dsh-browser-import-tab-actions": "" },
                                      h("button", {
                                        type: "button",
                                        "data-dsh-browser-import-one": tab.tabId,
                                        title: "Importar al navegador interno dentro de esta carpeta",
                                        onClick: () => runImportItems([{ tabId: tab.tabId, url: tab.url, title: tab.title, folderName: folder.targetName }], folder.targetName, importMode),
                                      }, "Importar")))))
                              : null);
                        })),
                visibleFoldersInImport.length
                  ? h("div", { "data-dsh-browser-import-foot": "" },
                      h("button", {
                        type: "button",
                        "data-dsh-browser-import-selected": "",
                        disabled: selectedImportCount === 0,
                        onClick: () => importCheckedTabs(visibleFoldersInImport),
                      }, `Importar seleccionadas (${selectedImportCount})`),
                      h("button", {
                        type: "button",
                        "data-dsh-browser-import-all": "",
                        disabled: totalVisibleImportTabs === 0,
                        onClick: () => importAllVisible(visibleFoldersInImport),
                      }, `Importar todas (${totalVisibleImportTabs})`),
                       h('button', { type: 'button', disabled: !selectedImportCount, onClick: () => {
                         const selected = visibleFoldersInImport.flatMap((folder) => folder.tabs.filter((tab) => importSelected[importTabKey(tab)] && personalBrowserTarget(tab.url)));
                         const message = formatCitation({ kind: 'folder', name: 'Selección', tabs: selected });
                         if (!message || !cite(message)) setError('No se pudo añadir la selección al borrador.');
                         else flashNotice('Pestañas añadidas al borrador.');
                       } }, 'Citar seleccionadas al chat'))
                  : null)
            : null,
          sessionId && live === true
            ? h(LiveView, {
                key: sessionId,
                sessionId,
                visible,
                mode,
                busyText: busy ? "El agente está " + actionText(session.action) : "",
                pageLabel: livePageLabel(tabs),
                onTabs: onLiveTabs,
                onSecurity: onLiveSecurity,
                 onDiagnostics: (value) => setDiagnostics({ sessionId, value }), picking,
                 // Llega con cada tecla y cada paso de rueda: se redibuja el panel a lo sumo una vez por segundo.
                 onUserInput: () => { const at = Date.now(); if (at - lastUserAt.current > 1000) setNow(at); lastUserAt.current = at; },
                 elementRect: selectedElement?.rect, onInspect: inspectAt,
                 onCancelPick: () => { setPicking(false); pickerButton.current?.focus(); },
                 onHelpTab: (tabId) => tabOp('select', { tabId })(), personalTarget, onOpenPersonal: openInPersonalBrowser,
                onLoading: setPageLoading,
                onError: (message) => setError(friendlyError(message)),
                onBrowserKey,
                onMenuAction: handleMenuAction,
                canGoBack: !(activeTab && activeTab.canGoBack === false),
                canGoForward: !(activeTab && activeTab.canGoForward === false),
                zoom,
                onReopen: conversationId ? () => run("Iniciando navegador interno…", "start", { conversationId }).then(startedHere) : undefined,
                onUnsupported: () => setLive(false),
              })
          : sessionId && live === null
            ? h("div", { "data-dsh-browser-view": "" }, h("div", { "data-dsh-browser-wait": "", role: "status" }, h("span", { className: "cldesh-ui-spinner", "data-dsh-browser-spinner": "", "aria-hidden": "true" }), h("span", null, "Conectando…")))
          : sessionId
            ? h("div", {
                ref: viewRef,
                "data-dsh-browser-view": "",
                "data-typing": typing ? "true" : undefined,
                tabIndex: 0,
                role: "application",
                "aria-label": "Vista del navegador: haz clic para interactuar; con el foco, el teclado escribe en la página. F6 o Ctrl+L vuelven a la barra de dirección",
                onClick: (event) => { if (shotMenu) { setShotMenu(null); return; } onViewClick(event); },
                onAuxClick: (event) => { event.preventDefault(); if (shotMenu) { setShotMenu(null); return; } onViewClick(event); },
                onContextMenu: openShotMenu,
                onKeyDown,
                onPaste,
                onFocus: () => setTyping(true),
                onBlur: () => { setTyping(false); flushText(); },
              },
                frame
                  ? h("img", { ref: imageRef, src: frame, alt: "Página actual: " + (livePageLabel(tabs) || "sin título"), draggable: false, onLoad: onFrameLoad })
                  : h("div", { "data-dsh-browser-wait": "", role: "status" }, h("span", { className: "cldesh-ui-spinner", "data-dsh-browser-spinner": "", "aria-hidden": "true" }), h("span", null, "Esperando la primera captura…")),
                busy ? h("div", { "data-dsh-browser-agent": "", role: "status" }, h("span", { className: "cldesh-ui-spinner", "data-dsh-browser-busy-mark": "", "aria-hidden": "true" }), "El agente está " + actionText(session.action)) : null,
                typing ? h("div", { "data-dsh-browser-typing": "" }, "El teclado escribe en la página · clic afuera para salir") : null,
                pageContextMenu(shotMenu, {
                  canGoBack: !(activeTab && activeTab.canGoBack === false),
                  canGoForward: !(activeTab && activeTab.canGoForward === false),
                  onAction: (action, linkUrl) => {
                    setShotMenu(null);
                    handleMenuAction(action, linkUrl);
                    if (viewRef.current && typeof viewRef.current.focus === "function") viewRef.current.focus({ preventScroll: true });
                  },
                  onClose: () => {
                    setShotMenu(null);
                    if (viewRef.current && typeof viewRef.current.focus === "function") viewRef.current.focus({ preventScroll: true });
                  },
                }))
            : h("div", { "data-dsh-browser-empty": "" },
                h(Icon.globe, { size: 28 }),
                h("p", { "data-dsh-browser-empty-title": "" }, "Navegador de CLDESH"),
                h("p", null, "El agente usa este navegador separado y tú puedes interactuar aquí. Tus cuentas del navegador personal no se comparten. Importar pestañas copia sus direcciones; «Abrir en mi navegador» las abre en tu navegador personal."),
                h("div", { "data-dsh-browser-empty-actions": "" },
                  h("button", {
                    type: "button",
                    "data-dsh-browser-open-import": "",
                    disabled: !conversationId,
                    onClick: () => { setImportOpen(true); loadUserTabs(importGroupBy); },
                  }, h(Icon.importTabs), " Importar pestañas por carpetas"),
                  h("button", {
                    type: "button",
                    "data-dsh-browser-start-blank": "",
                    disabled: !conversationId,
                    onClick: () => run("Iniciando navegador interno…", "start", { conversationId }).then(startedHere),
                  }, "Iniciar navegador interno")),
                h("p", { "data-dsh-browser-empty-hint": "" }, "Escribe una dirección arriba, importa tus ventanas o pídele al agente que navegue.")),
          inspectorOpen && live === true && sessionId ? h(Inspector, { key: documentScope, session: sessionId, tabId: activeTab?.tabId, pageUrl: url, panel: inspectorTab,
            onPanel: setInspectorTab, onClose: () => { setInspectorOpen(false); inspectorButton.current?.focus(); }, element: selectedElement, diagnostics: currentDiagnostics }) : null,
          error || pending || statusNotice || status || openPersonal.status
            // El pie aparece y desaparece: un role="status" recién insertado no siempre se anuncia, así que el
            // error lleva role="alert" (se lee al aparecer) y el ícono del botón queda fuera del texto leído.
            ? h("div", { "data-dsh-browser-foot": "", role: error ? undefined : "status" },
                error
                  ? h("span", { "data-dsh-browser-error": "", role: "alert" },
                      // El texto se corta con elipsis: el título deja leerlo entero al pasar el puntero.
                      h("span", { "data-dsh-browser-error-text": "", title: error }, error),
                      retryRunRef.current
                        ? h("button", { type: "button", "data-dsh-browser-error-retry": "", title: "Volver a intentarlo", onClick: () => { const again = retryRunRef.current; if (again) run(again.label, again.method, again.payload).then((value) => { if (again.method === "start" && value) startedHere(value); }); } }, "Reintentar")
                        : null,
                      h("button", { type: "button", "aria-label": "Cerrar aviso", title: "Cerrar aviso", onClick: () => { retryRunRef.current = null; setError(""); } }, h("span", { "aria-hidden": "true" }, "×")))
                  : h("span", { "data-dsh-browser-state": busy || pending || openPersonal.busy ? "busy" : "idle" }, pending || openPersonal.status || statusNotice || status),
                busy ? h("button", { type: "button", "data-dsh-browser-interrupt": "", onClick: interrupt, title: "Cortar la acción en curso del agente" }, "Interrumpir") : null)
            : null);
      };
    }

    // Tarjeta de bsk_inspect en el chat
    // Sin la fila `browserskill` su cliente no se carga, y la tarjeta genérica mostraba la captura como
    // JSON ({"type":"image","attachment":…}). Esta la dibuja como imagen.
    const INSPECT_TITLES = { screenshot: "Captura de la página", observe: "Lectura de la página", snapshot: "Árbol de accesibilidad", html: "HTML de la página", console: "Consola", network: "Red", debug: "Depuración", eval: 'Evaluación de JavaScript', cookies: 'Cookies', pdf: 'PDF de la página', security: 'Certificado', permissions: 'Permisos', upload: 'Carga de archivos', 'wait-for-text': 'Espera de texto', 'stop-loading': 'Detención de carga', 'dialog-status': 'Diálogos', 'dialog-arm': 'Preparación del diálogo', 'dialog-handle': 'Respuesta al diálogo', frames: 'Marcos', storage: 'Almacenamiento', element: 'Elemento', forms: 'Formularios', meta: 'Metadatos' };

    // La respuesta del host es inglés con el id de sesión («[session ab] screenshot of tab 1 (948x854px)»).
    // El rótulo dice qué se hizo; ese texto queda como `title` y en el detalle desplegado.
    const INSPECT_SUMMARIES = {
      screenshot: "Capturar la página", observe: "Leer la página", snapshot: "Leer el árbol de la página",
      html: "Leer el HTML de la página", console: "Revisar la consola", network: "Revisar la red de la página",
      debug: "Revisar los pedidos de la página", eval: "Ejecutar una lectura en la página",
      extract: "Extraer datos de la página", pdf: "Guardar la página en PDF",
      security: "Revisar la seguridad de la página", permissions: "Revisar los permisos de la página",
      cookies: "Revisar las cookies de la página", accessibility: "Revisar la accesibilidad de la página",
    };

    function firstLineOf(text) {
      const index = text.indexOf("\n");
      return index === -1 ? text : text.slice(0, index);
    }

    /** Frase del rótulo: sale de la acción conocida, nunca del texto del host ni de los ids. */
    function inspectSummary(action, isError) {
      if (isError) return "no se pudo completar";
      return INSPECT_SUMMARIES[action] || "Inspeccionar la página";
    }

    /** Modelo de la tarjeta a partir del bloque congelado (en curso o terminado). */
    function inspectModel(block) {
      const settled = Boolean(block) && "kind" in block;
      const raw = (settled ? block.call && block.call.argsRaw : block && block.argsRaw) || "";
      let action = "inspect";
      let session = "";
      try {
        const args = JSON.parse(raw);
        if (typeof args.action === "string") action = args.action;
        if (typeof args.session === "string") session = args.session;
      } catch (_) { /* argumentos todavía incompletos */ }
      const title = (settled && action === 'eval' ? null : INSPECT_TITLES[action]) || "Inspección del navegador";
      if (!settled) return { state: "running", title, session, output: null, image: null, detail: "", summary: "en curso…" };
      const content = Array.isArray(block.content) ? block.content : [];
      const text = content.find((item) => item && item.type === "text");
      const image = content.find((item) => item && item.type === "image" && item.attachment);
      const body = text && typeof text.text === "string" ? text.text : null;
      // Sin bloque de imagen (modelo de solo texto), la captura viene como miniatura servida por el
      // navegador interno: «(miniatura para la persona: /api/dsh-browser/thumbnail?id=…)» (tool-extras.js).
      const thumb = !image && body !== null ? THUMBNAIL_LINE_RE.exec(body) : null;
      const output = thumb ? body.replace(THUMBNAIL_LINE_RE, "").replace(/\s+$/u, "") : body;
      return {
        state: block.isError ? "error" : "ok",
        title,
        session,
        output,
        image: image ? image.attachment : null,
        thumbnail: thumb ? THUMBNAIL_URL_PREFIX + thumb[1] : null,
        // Detalle técnico para el puntero y el despliegue; el rótulo va en español.
        detail: output !== null ? firstLineOf(output) : "",
        summary: inspectSummary(action, block.isError === true),
      };
    }
    const THUMBNAIL_URL_PREFIX = "/api/dsh-browser/thumbnail?id=";
    const THUMBNAIL_LINE_RE = /\n?\(miniatura para la persona: \/api\/dsh-browser\/thumbnail\?id=([0-9a-f]{32})\)/u;

    /** Imagen adjunta a la sesión del chat (los adjuntos se leen por la sesión, no por URL). */
    function useAttachmentUrl(sessions, sessionId, attachment) {
      const [state, setState] = React.useState({ status: "idle", url: null });
      const id = attachment && attachment.attachmentId;
      React.useEffect(() => {
        if (!id) return undefined;
        let active = true;
        let url = null;
        setState({ status: "loading", url: null });
        (async () => {
          const binding = sessions && typeof sessions.binding === "function" ? sessions.binding(sessionId) : null;
          const session = binding && binding.session;
          if (!session || typeof session.readAttachment !== "function") throw new Error("sin sesión");
          const result = await session.readAttachment(id);
          if (!result || !result.ok) throw new Error("no se pudo leer la captura");
          const bytes = Uint8Array.from(result.value.data);
          return URL.createObjectURL(new Blob([bytes.buffer], { type: result.value.attachment.mediaType || attachment.mediaType || "image/png" }));
        })().then((loaded) => {
          if (!active) { URL.revokeObjectURL(loaded); return; }
          url = loaded;
          setState({ status: "ready", url: loaded });
        }, () => { if (active) setState({ status: "error", url: null }); });
        return () => {
          active = false;
          if (url) URL.revokeObjectURL(url);
        };
      }, [id, sessionId]);
      return state;
    }

    function makeInspectToolView(sessions) {
      return function BrowserInspectView(props) {
        const model = inspectModel(props.block);
        const hasMedia = model.image != null || model.thumbnail != null;
        // En vivo la captura llega después de «en curso»: abrir cuando aparece, sin volver a abrir si la persona la cierra.
        const [requested, setRequested] = React.useState(hasMedia);
        const [closed, setClosed] = React.useState(false);
        const open = !closed && (requested || hasMedia);
        const toggle = () => {
          if (open) setClosed(true);
          else { setClosed(false); setRequested(true); }
        };
        const preview = React.useRef(null);
        const [thumbFailed, setThumbFailed] = React.useState(false);
        const attached = useAttachmentUrl(sessions, props.sessionId, open ? model.image : null);
        const image = model.image ? attached : model.thumbnail ? { status: thumbFailed ? "error" : "ready", url: model.thumbnail } : attached;
        const shown = model.image || (model.thumbnail ? { name: "Captura del navegador interno" } : null);
        const expandable = model.output !== null || shown !== null;
        return h("div", { "data-dsh-inspect": model.state },
          h("button", { type: "button", "data-dsh-inspect-head": "", "aria-expanded": open ? "true" : "false", disabled: !expandable, onClick: toggle },
            model.state === "running"
              ? h("span", { className: "cldesh-ui-spinner", "data-dsh-inspect-spin": "", "aria-hidden": "true" })
              : h("span", { "data-dsh-inspect-dot": model.state, "aria-hidden": "true" }),
            h("span", { "data-dsh-inspect-title": "" }, model.title),
            model.summary ? h("span", { "data-dsh-inspect-summary": "", title: model.detail || model.summary }, model.summary) : null),
          open && shown
            ? h("div", { "data-dsh-inspect-image": "" },
                image.status === "ready"
                  ? [h("button", { key: "trigger", type: "button", "data-dsh-inspect-zoom": "", "aria-haspopup": "dialog", "aria-label": "Ampliar captura", onClick: () => preview.current?.showModal() },
                      h("img", { src: image.url, alt: shown.name || "Captura del navegador", loading: "lazy", onError: () => setThumbFailed(true) })),
                    h("dialog", { key: "preview", ref: preview, "data-dsh-inspect-preview": "", "aria-label": "Vista previa de la captura", closedby: "any" },
                      h("img", { src: image.url, alt: shown.name || "Captura del navegador", loading: "lazy" }),
                      h("form", { method: "dialog" }, h("button", { type: "submit", autoFocus: true, "aria-label": "Cerrar vista previa" }, "✕")))]
                  : image.status === "error"
                    ? h("span", { role: "status" },
                        model.thumbnail ? "La captura ya no está disponible (se borró o se reinició CLDESH)." : "No se pudo cargar la captura.",
                        model.thumbnail ? h("button", { type: "button", "data-dsh-inspect-retry": "", onClick: () => setThumbFailed(false) }, "Reintentar") : null)
                    : h("span", { role: "status" }, h("span", { className: "cldesh-ui-spinner", "aria-hidden": "true" }), " Cargando la captura…"))
            : null,
          open && model.output && !shown ? h("pre", { "data-dsh-inspect-output": "" }, model.output.length > 6000 ? model.output.slice(0, 6000) + "\n…" : model.output) : null);
      };
    }

    const CSS = `
[data-sidebar-right-guide-entry="browser"],
[data-sidebar-right-guide-entry="browserskill-observation"]{display:none !important}
/* Ícono y nombre en la pestaña del panel (el lugar para la cruz lo reserva dsh-cldesh-ui, regla h). */
[data-dockkit-tab-title] [data-dsh-browser-title]{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
[data-dsh-browser]{--dsh-browser-accent-text:var(--cldesh-accent-text, #1F6B42);display:flex;flex-direction:column;height:100%;min-height:0;min-width:0;max-width:100%;overflow:hidden;container-type:inline-size;container-name:dsh-browser;background:var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-primary));color:var(--dsw-alias-label-primary);font-size:13px}
[data-dsh-browser] *{box-sizing:border-box}
[data-dsh-browser-bar]{display:flex;align-items:center;gap:2px;padding:6px 8px;min-width:0;border-bottom:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2))}
[data-dsh-browser-bar] > button{all:unset;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:7px;color:var(--dsw-alias-label-secondary);cursor:pointer;flex:0 0 auto}
[data-dsh-browser-bar] > [data-dsh-browser-open-user]{width:auto;gap:5px;padding:0 8px;white-space:nowrap;font-size:11px}
[data-dsh-browser-bar] > [data-dsh-browser-expand],
[data-dsh-browser-bar] > [data-dsh-browser-shrink]{width:auto;min-width:0;gap:4px;padding:0 8px;white-space:nowrap;font-size:11.5px;color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2)}
[data-dsh-browser-float] [data-dockkit-float-grip]{padding-left:20px;padding-right:24px}
[data-dsh-browser-float] > [data-dockkit-float-resize]{pointer-events:none;opacity:0}
[data-dsh-browser-resizes]{position:absolute;inset:0;z-index:8;pointer-events:none;border-radius:inherit}
[data-dsh-browser-resize]{position:absolute;appearance:none;-webkit-appearance:none;box-sizing:border-box;display:block;width:18px;height:18px;margin:0;padding:0;border:0;background:transparent;color:var(--dsw-alias-label-secondary);pointer-events:auto;touch-action:none;-webkit-user-select:none;user-select:none;cursor:nwse-resize}
[data-dsh-browser-resize="ne"],[data-dsh-browser-resize="sw"]{cursor:nesw-resize}
[data-dsh-browser-resize="nw"]{left:0;top:0}
[data-dsh-browser-resize="ne"]{right:0;top:0}
[data-dsh-browser-resize="sw"]{left:0;bottom:0}
[data-dsh-browser-resize="se"]{right:0;bottom:0}
[data-dsh-browser-resize]::after{content:"";position:absolute;width:8px;height:8px;opacity:.82;filter:drop-shadow(0 0 1px var(--dsw-alias-bg-layer-2));transition:opacity 120ms ease-out,color 120ms ease-out}
[data-dsh-browser-resize="nw"]::after{left:4px;top:4px;border-left:2px solid currentColor;border-top:2px solid currentColor;border-top-left-radius:3px}
[data-dsh-browser-resize="ne"]::after{right:4px;top:4px;border-right:2px solid currentColor;border-top:2px solid currentColor;border-top-right-radius:3px}
[data-dsh-browser-resize="sw"]::after{left:4px;bottom:4px;border-left:2px solid currentColor;border-bottom:2px solid currentColor;border-bottom-left-radius:3px}
[data-dsh-browser-resize="se"]::after{right:4px;bottom:4px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;border-bottom-right-radius:3px}
[data-dsh-browser-resize]:hover,[data-dsh-browser-resize][data-dragging]{color:var(--dsw-alias-label-primary)}
[data-dsh-browser-resize]:hover::after,[data-dsh-browser-resize][data-dragging]::after{opacity:1}
[data-dsh-browser-resize]:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:-2px;border-radius:6px}
@media (pointer:coarse){[data-dsh-browser-float] [data-dockkit-float-grip]{padding-left:44px;padding-right:32px}[data-dsh-browser-resize]{width:44px;height:44px}[data-dsh-browser-resize="ne"]{width:32px}}
/* Mientras el pedido viaja el botón queda enfocable y operable: el puntero dice «en curso» y no se le baja
   la opacidad, porque eso bajaría el contraste del rótulo por debajo de AA. */
[data-dsh-browser-bar] > [data-dsh-browser-open-user][aria-busy="true"]:not(:disabled){cursor:progress}
[data-dsh-browser-bar] > button:hover:not(:disabled),[data-dsh-browser-bar] > button[data-open="true"]{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.12));color:var(--dsw-alias-label-primary)}
[data-dsh-browser-bar] > button:disabled{opacity:.35;cursor:not-allowed}
[data-dsh-browser-bar] > button:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:1px}
[data-dsh-browser-address]{flex:1 1 auto;min-width:0;height:28px;margin-left:4px;padding:0 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-specific-menu, transparent);color:inherit;font:inherit;font-size:12.5px;outline:none}
[data-dsh-browser-address]:focus{border-color:var(--cldesh-accent-solid, #1F6B42)}
[data-dsh-browser-address]:focus-visible,[data-dsh-browser-folder-input]:focus-visible,[data-dsh-browser-import-search]:focus-visible,[data-dsh-browser-import-folder-name]:focus-visible,[data-dsh-browser-dialog-input]:focus-visible{border-color:var(--cldesh-focus, #1F6B42);box-shadow:0 0 0 2px var(--cldesh-focus, #1F6B42)}
[data-dsh-browser-find] > button:focus-visible,[data-dsh-browser-sessions] > button:focus-visible,[data-dsh-browser-folder-chip]:focus-visible,[data-dsh-browser-folder-remove]:focus-visible,[data-dsh-browser-folder-cite]:focus-visible,[data-dsh-browser-folder-add]:focus-visible,[data-dsh-browser-tab]:focus-visible,[data-dsh-browser-tab-close]:focus-visible,[data-dsh-browser-tab-new]:focus-visible,[data-dsh-browser-group-btn]:focus-visible,[data-dsh-browser-import-refresh]:focus-visible,[data-dsh-browser-import-close]:focus-visible,[data-dsh-browser-import-folder-toggle]:focus-visible,[data-dsh-browser-import-folder-btn]:focus-visible,[data-dsh-browser-import-tab-actions] > button:focus-visible,[data-dsh-browser-import-foot] > button:focus-visible,[data-dsh-browser-open-import]:focus-visible,[data-dsh-browser-start-blank]:focus-visible,[data-dsh-browser-error] > button:focus-visible,[data-dsh-browser-interrupt]:focus-visible,[data-dsh-browser-menu-confirm] button:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:1px}
[data-dsh-browser-find]{display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:0 8px 6px;min-width:0}
[data-dsh-browser-find-input]{flex:1 1 8rem;min-width:0;height:28px;padding:0 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-specific-menu, transparent);color:inherit;font:inherit;font-size:12.5px}
[data-dsh-browser-find] > button{all:unset;height:28px;padding:0 8px;border-radius:7px;color:var(--dsw-alias-label-secondary);cursor:pointer;font-size:12px}
[data-dsh-browser-find] > button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.12));color:var(--dsw-alias-label-primary)}
[data-dsh-browser-find] > button:disabled{opacity:.35;cursor:default}
[data-dsh-browser-find-status]{flex:1 1 8rem;min-width:0;font-size:12px;color:var(--dsw-alias-label-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-dsh-browser-sessions],[data-dsh-browser-folders],[data-dsh-browser-tabs]{display:flex;align-items:center;gap:4px;padding:5px 8px;overflow-x:auto;scrollbar-width:thin;border-bottom:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2))}
[data-dsh-browser-folders-list],[data-dsh-browser-tabs-list]{display:flex;align-items:center;gap:4px;min-width:0;flex:0 1 auto}
[data-dsh-browser-sessions] > button{all:unset;padding:2px 8px;border-radius:6px;font-family:var(--cldesh-mono, ui-monospace, monospace);font-size:11px;color:var(--dsw-alias-label-secondary);cursor:pointer}
[data-dsh-browser-sessions] > button[aria-selected="true"]{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.14));color:var(--dsw-alias-label-primary)}
[data-dsh-browser-folder-item]{display:inline-flex;align-items:center;border-radius:6px;background:rgba(127,127,127,.07)}
[data-dsh-browser-folder-item][data-active="true"]{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.16))}
[data-dsh-browser-folder-chip]{all:unset;position:relative;display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:6px;font-size:11.5px;color:var(--dsw-alias-label-secondary);cursor:pointer;white-space:nowrap;flex:0 0 auto}
[data-dsh-browser-folder-chip][aria-selected="true"]{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.16));color:var(--dsw-alias-label-primary);font-weight:500}
[data-dsh-browser-folder-chip][aria-selected="true"]::after,[data-dsh-browser-tab][aria-selected="true"]::after{content:"";position:absolute;inset:auto 4px 0;border-block-end:2px solid var(--cldesh-accent-solid, #1F6B42)}
[data-dsh-browser-folder-remove]{all:unset;flex:0 0 auto;padding:0 5px;font-size:11px;color:var(--dsw-alias-label-tertiary);cursor:pointer}
[data-dsh-browser-folder-remove]:hover{color:var(--dsw-alias-label-primary)}
[data-dsh-browser-folder-cite],[data-dsh-browser-folder-add]{all:unset;padding:2px 7px;border-radius:6px;font-size:11px;color:var(--dsw-alias-label-tertiary);border:1px dashed var(--dsw-alias-border-l2);cursor:pointer;white-space:nowrap;flex:0 0 auto}
[data-dsh-browser-folder-cite]:hover,[data-dsh-browser-folder-add]:hover{color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-secondary)}
[data-dsh-browser-folder-input]{height:22px;padding:0 6px;border-radius:5px;border:1px solid var(--cldesh-accent-solid, #1F6B42);background:transparent;color:inherit;font-size:11.5px;outline:none;width:120px}
[data-dsh-browser-tab]{all:unset;position:relative;display:inline-flex;align-items:center;gap:4px;max-width:190px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;padding:3px 8px;border-radius:7px;flex:0 1 auto;cursor:pointer;font-size:12px;color:var(--dsw-alias-label-secondary)}
[data-dsh-browser-tab][data-active="true"]{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.14));color:var(--dsw-alias-label-primary)}
[data-dsh-browser-tab-badge]{font-size:10px;padding:1px 5px;border-radius:4px;background:rgb(var(--cldesh-accent-rgb,47 138 87)/.15);color:var(--dsh-browser-accent-text);flex:0 0 auto}
[data-dsh-browser-tab-close]{all:unset;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;padding:2px 6px;border-radius:6px;font-size:12px;color:var(--dsw-alias-label-secondary);cursor:pointer}
[data-dsh-browser-tab-close]:hover{color:var(--dsw-alias-label-primary)}
[data-dsh-browser-tab-new]{all:unset;flex:0 0 auto;display:inline-flex;padding:4px;border-radius:6px;color:var(--dsw-alias-label-tertiary);cursor:pointer}
[data-dsh-browser-tab-new]:hover{color:var(--dsw-alias-label-primary)}
[data-dsh-browser-import]{display:flex;flex-direction:column;max-height:62%;border-bottom:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-secondary, rgba(127,127,127,.05))}
[data-dsh-browser-import-head]{display:flex;flex-direction:column;gap:6px;padding:8px 10px;border-bottom:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2))}
[data-dsh-browser-import-title]{display:flex;align-items:center;gap:6px;font-weight:600;font-size:12.5px}
[data-dsh-browser-import-count]{margin-left:auto;font-weight:400;font-size:11.5px;color:var(--dsw-alias-label-tertiary)}
[data-dsh-browser-import-controls]{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
[data-dsh-browser-import-group]{display:inline-flex;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);overflow:hidden}
[data-dsh-browser-group-btn]{all:unset;padding:3px 8px;font-size:11.5px;color:var(--dsw-alias-label-secondary);cursor:pointer}
[data-dsh-browser-group-btn][aria-pressed="true"]{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.16));color:var(--dsw-alias-label-primary);font-weight:500}
[data-dsh-browser-import-search]{flex:1 1 130px;min-width:0;height:24px;padding:0 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:inherit;font-size:12px;outline:none}
[data-dsh-browser-import-refresh],[data-dsh-browser-import-close]{all:unset;padding:3px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l2);font-size:11.5px;color:var(--dsw-alias-label-secondary);cursor:pointer}
[data-dsh-browser-import-refresh]:hover,[data-dsh-browser-import-close]:hover{color:var(--dsw-alias-label-primary)}
[data-dsh-browser-import-folders]{overflow-y:auto;padding:6px 8px;display:flex;flex-direction:column;gap:6px}
[data-dsh-browser-import-folder]{border:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2));border-radius:8px;background:var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-primary));overflow:hidden}
[data-dsh-browser-import-folder-head]{display:flex;align-items:center;gap:6px;padding:6px 8px;background:rgba(127,127,127,.06)}
[data-dsh-browser-import-folder-toggle]{all:unset;display:inline-flex;align-items:center;gap:4px;cursor:pointer;color:var(--dsw-alias-label-secondary);font-size:12px}
[data-dsh-browser-import-folder-name]{min-width:80px;max-width:130px;height:22px;padding:0 6px;border-radius:5px;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-primary);font-weight:600;font-size:12px}
[data-dsh-browser-import-folder-name]:hover,[data-dsh-browser-import-folder-name]:focus:not(:focus-visible){border-color:var(--dsw-alias-border-l2);outline:none}
[data-dsh-browser-import-folder-meta]{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:var(--dsw-alias-label-tertiary)}
[data-dsh-browser-import-folder-btn]{all:unset;flex:0 0 auto;padding:3px 8px;border-radius:6px;background:rgb(var(--cldesh-accent-rgb,47 138 87)/.14);color:var(--dsh-browser-accent-text);font-size:11.5px;font-weight:500;cursor:pointer}
[data-dsh-browser-import-folder-btn]:hover{background:rgb(var(--cldesh-accent-rgb,47 138 87)/.24)}
[data-dsh-browser-import-tab-list]{display:flex;flex-direction:column}
[data-dsh-browser-import-tab]{display:flex;align-items:center;gap:6px;padding:4px 8px;font-size:12px;border-top:1px solid var(--dsw-alias-border-l4, rgba(127,127,127,.1))}
[data-dsh-browser-import-tab-label]{flex:1 1 auto;min-width:0;display:flex;align-items:center;gap:6px;cursor:pointer}
[data-dsh-browser-import-tab-title]{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-dsh-browser-import-tab-host]{flex:0 0 auto;font-size:11px;color:var(--dsw-alias-label-tertiary);font-family:var(--cldesh-mono, ui-monospace, monospace)}
[data-dsh-browser-import-tab-actions]{display:inline-flex;gap:4px;flex:0 0 auto}
[data-dsh-browser-import-tab-actions] > button{all:unset;padding:2px 6px;border-radius:5px;border:1px solid var(--dsw-alias-border-l2);font-size:11px;color:var(--dsw-alias-label-secondary);cursor:pointer}
[data-dsh-browser-import-tab-actions] > button:hover:not(:disabled){color:var(--dsw-alias-label-primary);border-color:var(--dsw-alias-label-secondary)}
[data-dsh-browser-import-foot]{display:flex;align-items:center;justify-content:flex-end;gap:6px;padding:6px 10px;border-top:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2))}
[data-dsh-browser-import-foot] > button{all:unset;padding:4px 10px;border-radius:6px;font-size:12px;font-weight:500;cursor:pointer;border:1px solid var(--dsw-alias-border-l2)}
[data-dsh-browser-import-selected]{background:var(--cldesh-accent-solid, #1F6B42);color:#fff;border-color:var(--cldesh-accent-solid, #1F6B42) !important}
[data-dsh-browser-import-foot] > button:disabled{opacity:.4;cursor:default}
[data-dsh-browser-import-empty]{padding:16px;text-align:center;color:var(--dsw-alias-label-tertiary);font-size:12px}
[data-dsh-browser-import-error]{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px;padding:12px 16px;color:var(--cldesh-error, #B3403A);font-size:12px;border-top:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2))}
[data-dsh-browser-import-error] > button{all:unset;padding:4px 10px;border-radius:6px;font-size:12px;font-weight:500;cursor:pointer;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-secondary)}
[data-dsh-browser-view]{position:relative;flex:1 1 auto;min-height:0;overflow:auto;outline:none;cursor:pointer;background:var(--dsw-alias-bg-secondary, rgba(127,127,127,.06))}
[data-dsh-browser-view][data-key-focus]{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:-2px}
[data-dsh-browser-view][data-typing="true"]{box-shadow:inset 0 0 0 2px var(--cldesh-focus, #1F6B42)}
[data-dsh-browser-view] > img{display:block;width:100%;height:auto;user-select:none;-webkit-user-drag:none}
[data-dsh-browser-view][data-live="true"]{cursor:auto;overflow:hidden;background:var(--dsw-alias-bg-base, var(--dsw-specific-sidebar-fill))}
[data-dsh-browser-press]{position:absolute;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;corner-shape:round;border:2px solid rgba(255,255,255,.9);box-shadow:0 0 0 1px rgba(0,0,0,.35);pointer-events:none;z-index:1;animation:dsh-browser-press 160ms ease-out forwards}
@keyframes dsh-browser-press{0%{transform:scale(.6);opacity:1}100%{transform:scale(1.5);opacity:0}}
@media (prefers-reduced-motion: reduce){[data-dsh-browser-press]{animation:none;opacity:.6}}
[data-dsh-browser-view][data-live="true"][data-mode="desktop"]{overflow-y:auto}
[data-dsh-browser-canvas]{display:block;width:100%;height:auto;touch-action:none;user-select:none;-webkit-user-select:none}
[data-dsh-browser-canvas]:not([data-ready]),[data-dsh-browser-view][data-closed="true"] > [data-dsh-browser-canvas]{height:0}
[data-dsh-browser-wait]{padding:40px 16px;text-align:center;color:var(--dsw-alias-label-tertiary)}
[data-dsh-browser-agent],[data-dsh-browser-typing]{position:sticky;left:8px;display:inline-flex;align-items:center;gap:6px;margin:8px;padding:4px 10px;border-radius:999px;font-size:12px;background:rgba(20,20,20,.78);color:#fff;pointer-events:none;max-width:calc(100% - 16px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
[data-dsh-browser-agent] > span:last-child{min-width:0;overflow:hidden;text-overflow:ellipsis}
[data-dsh-browser-agent]{bottom:8px;position:absolute}
[data-dsh-browser-typing]{bottom:8px;position:absolute;right:8px;left:auto;animation:dsh-browser-fade 2.6s ease forwards}
[data-dsh-browser-agent] ~ [data-dsh-browser-typing]{bottom:40px}
@keyframes dsh-browser-fade{0%,70%{opacity:1}100%{opacity:0}}
@media (prefers-reduced-motion: reduce){[data-dsh-browser-typing]{animation:none}}
[data-dsh-browser-progress]{position:absolute;left:0;top:0;width:100%;height:2px;overflow:hidden;pointer-events:none}
[data-dsh-browser-progress]::before{content:"";position:absolute;top:0;bottom:0;left:0;width:35%;background:var(--cldesh-accent, #2F8A57);animation:dsh-browser-progress 2.4s linear infinite}
@keyframes dsh-browser-progress{0%{transform:translateX(-100%)}100%{transform:translateX(300%)}}
@media (prefers-reduced-motion: reduce){[data-dsh-browser-progress]::before{animation:none;width:100%;opacity:.75}}
[data-dsh-browser-dialog]{position:absolute;left:50%;top:12px;transform:translateX(-50%);z-index:2;width:min(320px, calc(100% - 20px));padding:12px;border-radius:10px;cursor:auto;background:var(--dsw-specific-menu, var(--dsw-alias-bg-primary, #fff));border:1px solid var(--dsw-alias-border-l2);box-shadow:0 8px 24px rgba(0,0,0,.22)}
[data-dsh-browser-help]{position:absolute;left:8px;right:8px;top:8px;z-index:3;display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:10px 12px;border-radius:10px;cursor:auto;background:var(--dsw-specific-menu, #fff);color:var(--dsw-alias-label-primary);border:1px solid var(--cldesh-accent, #2F8A57);box-shadow:0 8px 24px rgba(0,0,0,.22);font-size:13px;line-height:1.4}
[data-dsh-browser-help-text]{flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:2px;overflow-wrap:anywhere}
[data-dsh-browser-agent-action]{position:absolute;left:8px;bottom:8px;pointer-events:none;padding:4px 8px;background:var(--dsw-specific-menu,#fff);color:var(--dsw-alias-label-primary);border:1px solid var(--dsw-alias-border-l2);border-radius:6px;font-size:.8rem}
[data-dsh-browser-help-text] label{display:grid;gap:3px}
[data-dsh-browser-help-text] input{width:100%;box-sizing:border-box;color:inherit;background:inherit;font:inherit}
[data-dsh-browser-help-msg]{display:flex;flex-direction:column;gap:2px}
[data-dsh-browser-help-msg] > span{color:var(--dsw-alias-label-secondary);white-space:pre-wrap;max-height:30vh;overflow:auto}
[data-dsh-browser-help-actions]{display:flex;gap:6px;flex:0 0 auto;margin-left:auto}
[data-dsh-browser-help-actions] > button{all:unset;padding:5px 12px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);font-size:12.5px;cursor:pointer}
[data-dsh-browser-help-actions] > button[data-primary="true"]{background:var(--cldesh-accent-solid, #1F6B42);border-color:var(--cldesh-accent-solid, #1F6B42);color:#fff}
[data-dsh-browser-help-actions] > button:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:1px}
[data-dsh-browser-dialog-text]{margin:0 0 10px;font-size:13px;line-height:1.45;max-height:40vh;overflow:auto;overflow-wrap:anywhere;white-space:pre-wrap}
[data-dsh-browser-dialog-input]{display:block;width:100%;height:28px;margin:0 0 10px;padding:0 8px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:inherit;font:inherit;outline:none}
[data-dsh-browser-dialog-input]:focus{border-color:var(--cldesh-accent-solid, #1F6B42)}
[data-dsh-browser-dialog-actions]{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:6px}
[data-dsh-browser-dialog-actions] > button{all:unset;padding:4px 12px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);font-size:12.5px;cursor:pointer}
[data-dsh-browser-dialog-actions] > button[data-primary="true"]{background:var(--cldesh-accent-solid, #1F6B42);border-color:var(--cldesh-accent-solid, #1F6B42);color:#fff}
[data-dsh-browser-dialog-actions] > button:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:1px}
[data-dsh-browser-empty]{flex:1 1 auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:24px;text-align:center;color:var(--dsw-alias-label-secondary);line-height:1.5}
[data-dsh-browser-empty] > svg{color:var(--dsw-alias-label-tertiary)}
[data-dsh-browser-empty] > p{margin:0;max-width:310px}
[data-dsh-browser-empty-title]{font-size:15px;font-weight:600;color:var(--dsw-alias-label-primary)}
[data-dsh-browser-empty-actions]{display:flex;flex-wrap:wrap;justify-content:center;gap:8px;margin:4px 0}
[data-dsh-browser-open-import],[data-dsh-browser-start-blank]{all:unset;display:inline-flex;align-items:center;gap:6px;padding:6px 12px;border-radius:8px;font-size:12.5px;font-weight:500;cursor:pointer;border:1px solid var(--dsw-alias-border-l2)}
[data-dsh-browser-open-import]{background:rgb(var(--cldesh-accent-rgb,47 138 87)/.14);color:var(--dsh-browser-accent-text);border-color:rgb(var(--cldesh-accent-rgb,47 138 87)/.35)}
[data-dsh-browser-open-import]:hover:not(:disabled){background:rgb(var(--cldesh-accent-rgb,47 138 87)/.22)}
[data-dsh-browser-start-blank]:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.12));color:var(--dsw-alias-label-primary)}
[data-dsh-browser-open-import]:disabled,[data-dsh-browser-start-blank]:disabled{opacity:.4;cursor:default}
[data-dsh-browser-empty-hint]{font-size:12px;color:var(--dsw-alias-label-tertiary)}
[data-dsh-browser-foot]{display:flex;align-items:center;gap:8px;min-height:30px;padding:4px 10px;border-top:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2));font-size:12px;color:var(--dsw-alias-label-tertiary)}
[data-dsh-browser-foot] > span{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-dsh-browser-state="busy"]{color:var(--dsw-alias-label-secondary)}
[data-dsh-browser-error]{color:var(--cldesh-error, #B3403A);display:flex;align-items:center;gap:6px}
[data-dsh-browser-error] > button{all:unset;cursor:pointer;padding:0 4px}
[data-dsh-browser-interrupt]{all:unset;flex:0 0 auto;padding:2px 10px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);cursor:pointer}
[data-dsh-browser-interrupt]:hover:not(:disabled){border-color:var(--cldesh-accent, #2F8A57);color:var(--dsh-browser-accent-text)}
[data-dsh-inspect]{margin:2px 0;font-size:13px;color:var(--dsw-alias-label-secondary)}
[data-dsh-inspect-head]{all:unset;display:flex;align-items:center;gap:8px;max-width:100%;padding:3px 0;cursor:pointer}
[data-dsh-inspect-head]:disabled{cursor:default}
[data-dsh-inspect-head]:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:2px;border-radius:4px}
[data-dsh-inspect-dot]{width:7px;height:7px;border-radius:50%;corner-shape:round;flex:0 0 auto;background:var(--dsw-alias-label-tertiary)}
[data-dsh-inspect-dot="ok"]{background:var(--dsw-alias-state-success-primary, #5AA469)}
[data-dsh-inspect-dot="error"]{background:var(--cldesh-error, #BF4D43)}
[data-dsh-inspect-dot="running"]{background:var(--cldesh-accent, #2F8A57)}
[data-dsh-inspect-title]{color:var(--dsw-alias-label-primary);font-weight:500;flex:0 0 auto}
[data-dsh-inspect-summary]{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-tertiary);font-size:12px}
[data-dsh-inspect-image]{margin:6px 0 4px 15px;color:var(--dsw-alias-label-tertiary);font-size:12px}
[data-dsh-inspect-image] > img,[data-dsh-inspect-zoom] > img{display:block;max-width:min(100%, 560px);max-height:340px;object-fit:contain;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);cursor:zoom-in}
[data-dsh-inspect-preview]{padding:0;border:0;border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);max-width:calc(100% - 32px);max-height:calc(100% - 32px)}
[data-dsh-inspect-preview]:modal{overscroll-behavior:contain}
[data-dsh-inspect-preview]::backdrop{background:rgba(0,0,0,.72);overflow:hidden;overscroll-behavior:contain}
[data-dsh-inspect-preview] > img{display:block;max-width:min(1100px, calc(100vw - 32px));max-height:calc(100dvh - 32px);object-fit:contain}
[data-dsh-inspect-preview] form{position:absolute;top:8px;right:8px;margin:0}
[data-dsh-inspect-preview] button{display:grid;place-items:center;width:44px;height:44px;padding:0;border:1px solid #fff;border-radius:50%;corner-shape:round;background:#222;color:#fff;cursor:pointer}
[data-dsh-inspect-preview] button:focus-visible{outline:2px solid #fff;outline-offset:-5px}
[data-dsh-inspect-zoom]{all:unset;display:block;max-width:100%;border-radius:8px;cursor:zoom-in}
[data-dsh-inspect-zoom]:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:2px}
[data-dsh-inspect-output]{margin:6px 0 4px 15px;max-height:260px;overflow:auto;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-bg-secondary, rgba(127,127,127,.08));font:12px/1.45 var(--cldesh-mono, ui-monospace, monospace);white-space:pre-wrap;word-break:break-word}
[data-dsh-inspect]{min-width:0;max-width:100%}
[data-dsh-browser-security]{flex:0 0 auto;display:inline-flex;align-items:center;gap:4px;height:26px;margin:0 0 0 4px;padding:0 5px;border:0;border-radius:7px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}
[data-dsh-browser-security="insecure"]{color:var(--dsh-browser-warn-text)}
[data-dsh-browser-security="unknown"]{color:var(--dsw-alias-label-tertiary)}
[data-dsh-browser-security="local"]{color:var(--dsh-browser-ok-text)}
[data-dsh-browser-security-text]{font-size:11.5px;white-space:nowrap}
[data-dsh-browser-security] + [data-dsh-browser-address]{margin-left:2px}
[data-dsh-browser-security-details]{position:relative;z-index:8;padding:12px 14px;margin:4px 8px;border:1px solid var(--dsw-alias-border-l2);border-radius:10px;background:var(--dsw-specific-menu, var(--dsw-alias-bg-primary, #fff));box-shadow:0 8px 24px #0002;font-size:12px;max-height:50vh;overflow:auto;flex-shrink:1}
[data-dsh-browser-security-details] p{margin:8px 0;line-height:1.45}
[data-dsh-browser-security-details] dl{display:grid;grid-template-columns:minmax(110px,auto) 1fr;gap:5px 12px;margin:10px 0}
[data-dsh-browser-security-details] dt{color:var(--dsw-alias-label-tertiary)}
[data-dsh-browser-security-details] dd{margin:0;overflow-wrap:anywhere}
[data-dsh-browser-security-close]{float:right;border:0;background:transparent;color:inherit;cursor:pointer;font-size:18px}
[data-dsh-browser-open-user]{margin-top:6px}
[data-dsh-browser-bar]{position:relative}
[data-dsh-browser-menu-wrap]{flex:0 0 auto;display:inline-flex}
[data-dsh-browser-menu-wrap] > button{all:unset;display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:7px;color:var(--dsw-alias-label-secondary);cursor:pointer}
[data-dsh-browser-menu-wrap] > button:hover,[data-dsh-browser-menu-wrap] > button[data-open="true"]{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.12));color:var(--dsw-alias-label-primary)}
[data-dsh-browser-menu-wrap] > button:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:1px}
[data-dsh-browser-menu]{position:absolute;right:8px;top:calc(100% - 2px);z-index:5;display:flex;flex-direction:column;min-width:220px;max-width:min(300px, calc(100cqw - 16px));padding:4px;border-radius:10px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-specific-menu, var(--dsw-alias-bg-primary, #fff));box-shadow:0 8px 24px rgba(0,0,0,.18)}
[data-dsh-browser-context]{right:auto;top:auto;z-index:7;min-width:200px;max-width:min(280px, calc(100% - 8px))}
[data-dsh-browser-menu] > button{all:unset;display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:7px;font-size:12.5px;color:var(--dsw-alias-label-primary);cursor:pointer}
[data-dsh-browser-menu] > button:hover:not(:disabled),[data-dsh-browser-menu] > button:focus-visible{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.12))}
[data-dsh-browser-menu] > button:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:-1px}
[data-dsh-browser-menu] > button:disabled{opacity:.42;cursor:default}
[data-dsh-browser-menu] > button[data-danger="true"]{color:var(--dsh-browser-danger-text)}
[data-dsh-browser-menu-check]{margin-left:auto;color:var(--dsw-alias-label-secondary)}
[data-dsh-browser-menu-confirm]{padding:8px 9px;font-size:12px;line-height:1.45;color:var(--dsw-alias-label-secondary)}
[data-dsh-browser-menu-confirm] > p{margin:0 0 8px}
[data-dsh-browser-menu-confirm] > div{display:flex;justify-content:flex-end;gap:6px}
[data-dsh-browser-menu-confirm] button{all:unset;padding:4px 11px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);font-size:12px;cursor:pointer}
[data-dsh-browser-menu-confirm] button[data-danger="true"]{background:var(--dsw-alias-state-error-primary, #c0392b);border-color:var(--dsw-alias-state-error-primary, #c0392b);color:#fff}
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
/* Tamaños: 14 px cuando la marca es el indicador (espera, barra, captura) y 11 px dentro de una pestaña
   o de una píldora, donde comparte renglón con texto de 12 px. */
[data-dsh-browser-spinner]{flex:0 0 auto;--cldesh-spinner-size:14px}
[data-dsh-browser-spinner][data-in-bar]{margin:0 2px 0 6px}
[data-dsh-browser-tab-spinner]{flex:0 0 auto;--cldesh-spinner-size:11px}
[data-dsh-browser-busy-mark],[data-dsh-inspect-spin]{--cldesh-spinner-size:11px}
[data-dsh-browser-tab-title]{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-dsh-browser-notice]{position:absolute;left:50%;bottom:44px;transform:translateX(-50%);max-width:calc(100% - 24px);padding:5px 12px;border-radius:8px;font-size:12px;background:rgba(20,20,20,.86);color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;pointer-events:none}
button[data-dsh-browser-notice]{pointer-events:auto;cursor:pointer;border:0;font:inherit;color:#fff}
[data-dsh-browser-servers]{display:flex;align-items:center;gap:6px;padding:5px 8px;overflow-x:auto;scrollbar-width:thin;border-bottom:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2))}
[data-dsh-browser-servers-title]{flex:0 0 auto;font-size:11px;color:var(--dsw-alias-label-tertiary)}
[data-dsh-browser-server]{all:unset;flex:0 0 auto;display:inline-flex;align-items:center;gap:6px;padding:2px 9px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);font:12px var(--cldesh-mono, ui-monospace, monospace);color:var(--dsw-alias-label-primary);cursor:pointer;white-space:nowrap}
[data-dsh-browser-server]:hover{border-color:#5aa469;background:rgba(90,164,105,.1)}
[data-dsh-browser-server]:focus-visible,[data-dsh-servers-dock] button:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:1px}
[data-dsh-browser-server-dot],[data-dsh-servers-dock-dot]{width:7px;height:7px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-success-primary, #5aa469);flex:0 0 auto}
[data-dsh-browser-server-group]{display:inline-flex;align-items:center;gap:4px;flex:0 0 auto;min-width:0}
[data-dsh-browser-server-page],[data-dsh-servers-dock-pages]{flex:0 1 auto;min-width:0;max-width:200px;padding:2px 6px;border-radius:999px;border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);font:11px var(--cldesh-mono, ui-monospace, monospace);cursor:pointer}
[data-dsh-browser-server-page]:focus-visible,[data-dsh-servers-dock-pages]:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:1px}
/* El panel en modo externo maneja el navegador personal: sin screencast ni captura, se explica. */
[data-dsh-browser-external]{padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2));color:var(--dsw-alias-label-secondary);font-size:11.5px;line-height:1.4}
/* Línea fina sobre el composer, sin tarjeta: era la primera de tres tarjetas apiladas (con tareas y el
   resumen del turno) y con ellas el chat quedaba en una franja. Mismo ancho que el composer. El fondo es
   el de la página: el asiento del composer es sticky y el chat pasa por debajo. */
[data-dsh-servers-dock]{box-sizing:border-box;container:dsh-servers-dock / inline-size;display:flex;align-items:center;gap:8px;width:100%;max-width:min(var(--dsh-composer-card-max-width, 840px), calc(100vw - 48px));min-height:26px;margin:0 auto;padding:0 4px 0 12px;border:0;border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:18px}
[data-dsh-servers-dock-title]{flex:0 0 auto;color:var(--dsw-alias-label-secondary);font-weight:500;white-space:nowrap}
[data-dsh-servers-dock-list]{display:flex;align-items:center;gap:6px;flex:1 1 auto;min-width:0;overflow:hidden}
[data-dsh-servers-dock-open]{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;gap:6px;min-width:0;max-width:100%;height:22px;padding:0 6px;border-radius:6px;cursor:pointer;transition:background-color .15s ease}
[data-dsh-servers-dock-open]:hover{background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08))}
[data-dsh-servers-dock-url]{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font:12px/20px var(--cldesh-mono, ui-monospace, monospace);color:var(--dsw-alias-label-primary)}
[data-dsh-servers-dock-cta]{flex:0 0 auto;display:inline-flex;align-items:center;gap:3px;height:20px;padding:0;border-radius:0;background:none;color:var(--cldesh-accent-text, #1F6B42);font-size:12px;font-weight:500}
[data-dsh-servers-dock-open]:hover [data-dsh-servers-dock-cta]{color:var(--cldesh-accent-hover, #175334)}
[data-dsh-servers-dock-close]{all:unset;flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;margin-left:auto;border-radius:7px;color:var(--dsw-alias-label-tertiary);cursor:pointer}
[data-dsh-servers-dock-close]:hover{background:var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.08));color:var(--dsw-alias-label-primary)}
@container dsh-servers-dock (max-width: 420px){
  [data-dsh-servers-dock-title]{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
}
@media (prefers-reduced-motion: reduce){[data-dsh-servers-dock-dot]{animation:none}}
[data-dsh-browser-import-title] > span:first-of-type{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-dsh-browser-import-title]{min-width:0}
[data-dsh-browser-import-folder-btn],[data-dsh-browser-import-foot] > button,[data-dsh-browser-import-tab-actions] > button{white-space:nowrap}
[data-dsh-browser-import-foot] > button{min-width:0;overflow:hidden;text-overflow:ellipsis}
/* Cargador redondo (barra, reconexión, captura), reintento, captura del panel, tamaños y zoom. */
[data-dsh-browser]{position:relative}
/* Textos de estado con contraste AA (4,5:1) en los dos temas: #c4692e, #5aa469 y #c0392b daban 3,9, 3,0 y,
   en oscuro, 2,6. */
[data-dsh-browser]{--dsh-browser-warn-text:#9A4A12;--dsh-browser-ok-text:#2E7D3E;--dsh-browser-danger-text:#c0392b}
body[data-ds-dark-theme] [data-dsh-browser]{--dsh-browser-warn-text:#F08A5D;--dsh-browser-ok-text:#7CC48A;--dsh-browser-danger-text:#FF8A80}
/* Foco visible en los campos de texto: el buscador del importador no tenía ninguno y los demás solo
   cambiaban el borde de 1 px. */
[data-dsh-browser-address]:focus-visible,[data-dsh-browser-find-input]:focus-visible,[data-dsh-browser-import-search]:focus-visible,[data-dsh-browser-import-folder-name]:focus-visible,[data-dsh-browser-folder-input]:focus-visible,[data-dsh-browser-dialog-input]:focus-visible{border-color:var(--cldesh-accent-solid, #1F6B42);box-shadow:0 0 0 2px var(--cldesh-focus, var(--cldesh-accent-solid, #1F6B42))}
[data-dsh-browser-error-text]{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
[data-dsh-browser-error] > button{display:inline-flex;align-items:center;justify-content:center;min-width:24px;min-height:24px;border-radius:6px}
/* Zoom a la vista (como la lupa de Chrome) y «Reintentar» del aviso: botones con texto, no íconos de 26 px. */
[data-dsh-browser-bar] > [data-dsh-browser-zoom-badge]{width:auto;min-width:26px;padding:0 7px;margin-left:4px;border:1px solid var(--dsw-alias-border-l2);font-size:11px;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-primary);white-space:nowrap}
[data-dsh-browser-error] > [data-dsh-browser-error-retry]{flex:0 0 auto;padding:0 8px;border:1px solid currentColor;font-size:12px;white-space:nowrap}
[data-dsh-browser-error] > [data-dsh-browser-error-retry]:hover{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.12))}
/* Modo de alto contraste de Windows: los botones sin borde (all:unset) desaparecían y el elegido no se
   distinguía. */
@media (forced-colors: active){
  [data-dsh-browser] button:focus-visible,[data-dsh-browser] input:focus-visible,[data-dsh-browser-view][data-key-focus]{outline:2px solid Highlight;outline-offset:1px;box-shadow:none}
  [data-dsh-browser] [aria-selected="true"],[data-dsh-browser] [aria-pressed="true"],[data-dsh-browser] [aria-checked="true"],[data-dsh-browser-tab][data-active="true"]{outline:1px solid Highlight}
  [data-dsh-browser-bar] > button,[data-dsh-browser-menu-wrap] > button,[data-dsh-browser-tab-new],[data-dsh-browser-interrupt],[data-dsh-browser-find] > button,[data-dsh-browser-menu] > button,button[data-dsh-browser-notice]{border:1px solid ButtonText}
  [data-dsh-browser-progress]::before{background:Highlight}
}
[data-dsh-browser-wait]{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:8px}
[data-dsh-browser-retry]{all:unset;padding:4px 12px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);color:var(--dsw-alias-label-primary);font-size:12.5px;cursor:pointer}
[data-dsh-browser-retry]:hover{border-color:var(--cldesh-accent, #2F8A57)}
[data-dsh-browser-reconnect]{position:absolute;left:8px;right:8px;top:8px;z-index:2;border-radius:10px;background:var(--dsw-specific-menu, var(--dsw-alias-bg-primary, #fff));border:1px solid var(--dsw-alias-border-l2);box-shadow:0 8px 24px rgba(0,0,0,.18)}
[data-dsh-browser-reconnect] > [data-dsh-browser-wait]{padding:8px 12px;color:var(--dsw-alias-label-secondary)}
[data-dsh-browser-view][data-live="true"][data-mode="phone"]{overflow-y:auto;background:var(--dsw-alias-bg-secondary, rgba(127,127,127,.08))}
[data-dsh-browser-view][data-mode="phone"] > [data-dsh-browser-canvas]{width:min(100%, 390px);margin:0 auto;box-shadow:0 0 0 1px var(--dsw-alias-border-l2)}
[data-dsh-browser-menu-label]{padding:6px 9px 2px;font-size:11px;color:var(--dsw-alias-label-tertiary)}
[data-dsh-browser-menu-group]{display:flex;flex-direction:column}
[data-dsh-browser-menu-group] > button{all:unset;display:flex;align-items:center;gap:8px;padding:7px 9px;border-radius:7px;font-size:12.5px;color:var(--dsw-alias-label-primary);cursor:pointer}
[data-dsh-browser-menu-group] > button:hover:not(:disabled),[data-dsh-browser-menu-group] > button:focus-visible{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.12))}
[data-dsh-browser-zoom]{display:flex;align-items:center;gap:4px;padding:4px 9px;border-top:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2));border-bottom:1px solid var(--dsw-alias-border-l4, var(--dsw-alias-border-l2));margin:4px 0}
[data-dsh-browser-zoom-label]{flex:1 1 auto;font-size:12.5px}
[data-dsh-browser-zoom] > button{all:unset;display:inline-flex;align-items:center;justify-content:center;min-width:30px;height:28px;padding:0 6px;border-radius:7px;border:1px solid var(--dsw-alias-border-l2);font-size:13px;cursor:pointer;font-variant-numeric:tabular-nums}
[data-dsh-browser-zoom] > button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.12))}
[data-dsh-browser-zoom] > button:disabled{opacity:.4;cursor:not-allowed}
[data-dsh-browser-zoom-value]{min-width:56px !important;font-size:12px !important}
[data-dsh-browser-shot]{position:absolute;inset:44px 8px 8px 8px;z-index:9;display:flex;flex-direction:column;gap:8px;padding:10px;border-radius:12px;background:var(--dsw-specific-menu, var(--dsw-alias-bg-primary, #fff));border:1px solid var(--dsw-alias-border-l2);box-shadow:0 12px 32px rgba(0,0,0,.24)}
[data-dsh-browser-shot-head]{display:flex;align-items:center;gap:8px;font-size:12.5px}
[data-dsh-browser-shot-head] > span{flex:1 1 auto;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums}
[data-dsh-browser-shot-close]{all:unset;display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:7px;cursor:pointer;color:var(--dsw-alias-label-secondary)}
[data-dsh-browser-shot-close]:hover{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.12));color:var(--dsw-alias-label-primary)}
[data-dsh-browser-shot-image]{flex:1 1 auto;min-height:0;width:100%;object-fit:contain;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-secondary, rgba(127,127,127,.06))}
[data-dsh-browser-shot-actions]{display:flex;justify-content:flex-end;flex-wrap:wrap;gap:6px}
[data-dsh-browser-shot-actions] > button{all:unset;padding:6px 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-l2);font-size:12.5px;cursor:pointer}
[data-dsh-browser-shot-actions] > button[data-primary="true"]{background:var(--cldesh-accent-solid, #1F6B42);border-color:var(--cldesh-accent-solid, #1F6B42);color:#fff}
[data-dsh-browser] button:focus-visible,[data-dsh-browser-shot] button:focus-visible,[data-dsh-browser-zoom] > button:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:1px}
/* Pantallas táctiles: blancos de al menos 44 px en la barra, el menú y las pestañas. */
@media (pointer: coarse){
  [data-dsh-browser-bar] > button,[data-dsh-browser-menu-wrap] > button{width:44px;height:44px}
  [data-dsh-browser-bar] > [data-dsh-browser-expand],[data-dsh-browser-bar] > [data-dsh-browser-shrink]{width:auto;min-width:44px;padding-inline:10px}
  [data-dsh-browser-bar] > [data-dsh-browser-zoom-badge]{width:auto;min-width:44px}
  [data-dsh-browser-address]{height:44px}
  [data-dsh-browser-find] > button,[data-dsh-browser-find-input]{min-height:44px}
  button[data-dsh-browser-notice]{min-height:44px;padding-top:10px;padding-bottom:10px}
  [data-dsh-browser-menu] > button,[data-dsh-browser-menu-group] > button{min-height:44px}
  [data-dsh-browser-zoom] > button,[data-dsh-browser-shot-close],[data-dsh-browser-retry],[data-dsh-browser-folder-save],[data-dsh-browser-folder-cancel],[data-dsh-browser-import-clear],[data-dsh-inspect-retry]{min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center}
  [data-dsh-browser-shot-actions] > button,[data-dsh-browser-dialog-actions] > button,[data-dsh-browser-help-actions] > button{min-height:44px;display:inline-flex;align-items:center}
  [data-dsh-browser-tab]{min-height:44px}
  [data-dsh-browser-tab-close]{min-width:44px;display:inline-flex;align-items:center;justify-content:center}
  [data-dsh-browser-tab-new],[data-dsh-browser-security-close]{min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center}
  /* Lo que faltaba: navegadores, carpetas, servidores, importador, estado vacío, pie y candado. */
  [data-dsh-browser-sessions] > button,[data-dsh-browser-folder-chip],[data-dsh-browser-folder-cite],[data-dsh-browser-folder-add],[data-dsh-browser-server],[data-dsh-browser-group-btn],[data-dsh-browser-import-refresh],[data-dsh-browser-import-close],[data-dsh-browser-import-folder-btn],[data-dsh-browser-import-foot] > button,[data-dsh-browser-import-tab-actions] > button,[data-dsh-browser-open-import],[data-dsh-browser-start-blank],[data-dsh-browser-interrupt],button[data-dsh-browser-security]{min-height:44px;display:inline-flex;align-items:center}
  [data-dsh-browser-folder-remove],[data-dsh-browser-error] > button,[data-dsh-servers-dock-close]{min-width:44px;min-height:44px;display:inline-flex;align-items:center;justify-content:center}
  [data-dsh-browser-import-search],[data-dsh-browser-import-folder-name],[data-dsh-browser-folder-input],[data-dsh-browser-dialog-input]{min-height:44px}
  [data-dsh-servers-dock-open]{min-height:44px}
}
@media (max-width: 760px){
  [data-dsh-browser-bar] > button,[data-dsh-browser-menu-wrap] > button,[data-dsh-browser-folder-save],[data-dsh-browser-folder-cancel],[data-dsh-browser-import-clear],[data-dsh-browser-import-retry],[data-dsh-inspect-retry]{min-width:44px;min-height:44px}
}
[data-dsh-browser-folder-form]{display:inline-flex;align-items:center;gap:4px}
[data-dsh-browser-folder-save],[data-dsh-browser-folder-cancel],[data-dsh-browser-import-clear],[data-dsh-inspect-retry]{
  display:inline-flex;align-items:center;justify-content:center;padding:3px 8px;border:1px solid var(--dsw-alias-border-l2);
  border-radius:6px;background:transparent;color:inherit;font:inherit;font-size:12px;cursor:pointer;
}
[data-dsh-browser-folder-save]:hover:not(:disabled),[data-dsh-browser-folder-cancel]:hover,[data-dsh-browser-import-clear]:hover,[data-dsh-inspect-retry]:hover{background:var(--dsw-alias-interactive-bg-hover-accent, rgba(127,127,127,.12))}
[data-dsh-browser-folder-save]:disabled{opacity:.45;cursor:not-allowed}
[data-dsh-browser-import-empty]{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:8px}
[data-dsh-inspect-retry]{margin-left:8px}
@media (prefers-reduced-motion: reduce){
  [data-dsh-browser-progress]::before{animation:none;width:100%;opacity:.5}
  /* El aviso de que el teclado escribe en la página se queda quieto y visible mientras dura. */
  [data-dsh-browser-typing]{animation:none;opacity:1}
}
/* Panel angosto: la dirección pasa a su propio renglón, arriba, y los botones abajo; el importador
   apila sus filas en vez de desbordarse. */
@container dsh-browser (max-width: 400px){
  [data-dsh-browser-bar]{flex-wrap:wrap;row-gap:4px;padding:6px}
  [data-dsh-browser-address]{order:-1;flex:1 1 100%;margin-left:0}
  [data-dsh-browser-security]{order:-2;margin-left:0}
  [data-dsh-browser-security] + [data-dsh-browser-address]{flex:1 1 calc(100% - 40px)}
  [data-dsh-browser-security-text]{display:none}
  [data-dsh-browser-import-head]{padding:8px}
  [data-dsh-browser-import-count]{flex:1 1 100%;margin-left:20px}
  [data-dsh-browser-import-title]{flex-wrap:wrap;row-gap:2px}
  [data-dsh-browser-import-folder-head]{flex-wrap:wrap;row-gap:4px}
  [data-dsh-browser-import-folder-name]{flex:1 1 90px;max-width:none}
  [data-dsh-browser-import-folder-meta]{order:9;flex:1 1 100%;padding-left:26px}
  [data-dsh-browser-import-tab-host]{display:none}
  [data-dsh-browser-import-foot]{flex-wrap:wrap;padding:6px 8px}
  [data-dsh-browser-import-foot] > button{flex:1 1 auto;text-align:center}
  [data-dsh-browser-empty]{padding:16px 12px}
  [data-dsh-browser-tab]{max-width:150px}
}
@container dsh-browser (max-width: 280px){
  /* Solo con puntero fino: con tacto esta regla, posterior, le ganaba a los 44 px de (pointer: coarse). */
  @media (pointer: fine){[data-dsh-browser-bar] > button{width:24px;height:24px}}
  @media (pointer: fine){[data-dsh-browser-menu-wrap] > button{width:24px;height:24px}}
  [data-dsh-browser-import-tab]{flex-wrap:wrap}
  [data-dsh-browser-foot]{padding:4px 8px}
  [data-dsh-browser-open-user-label]{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
  [data-dsh-browser-bar]{column-gap:1px}
  @media (pointer: fine){[data-dsh-browser-bar] > :is([data-dsh-browser-open-user],[data-dsh-browser-expand]){padding:0 5px}}
}
/* Entrada suave MOTION 2: diálogos, menús y avisos aparecen con desvanecimiento de 150 ms. */
[data-dsh-browser-dialog]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
[data-dsh-browser-dialog]{@starting-style{opacity:0;transform:translateX(-50%) translateY(4px)}}
[data-dsh-browser-help]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
[data-dsh-browser-help]{@starting-style{opacity:0;transform:translateY(4px)}}
[data-dsh-browser-menu]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
[data-dsh-browser-menu]{@starting-style{opacity:0;transform:translateY(-4px)}}
[data-dsh-browser-shot]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
[data-dsh-browser-shot]{@starting-style{opacity:0;transform:translateY(4px)}}
[data-dsh-browser-notice]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
[data-dsh-browser-notice]{@starting-style{opacity:0;transform:translateX(-50%) translateY(4px)}}
[data-dsh-browser-reconnect]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}
[data-dsh-browser-reconnect]{@starting-style{opacity:0;transform:translateY(4px)}}
[data-dsh-browser-bar] > button:active,[data-dsh-browser-dialog-actions] > button:active,[data-dsh-browser-help-actions] > button:active,[data-dsh-browser-shot-actions] > button:active,[data-dsh-browser-menu] > button:active{transform:translateY(1px)}
@media (prefers-reduced-motion: reduce){[data-dsh-browser-dialog],[data-dsh-browser-notice]{transition:none}[data-dsh-browser-help],[data-dsh-browser-menu],[data-dsh-browser-shot],[data-dsh-browser-reconnect]{transition:none;transform:none}[data-dsh-browser-bar] > button:active,[data-dsh-browser-dialog-actions] > button:active,[data-dsh-browser-help-actions] > button:active,[data-dsh-browser-shot-actions] > button:active,[data-dsh-browser-menu] > button:active{transform:none}}
`;

    const INSPECTOR_CSS = `
[data-dsh-browser-inspector]{display:flex;flex:0 1 min(36%,20rem);flex-direction:column;min-height:0;overflow:auto;border-top:1px solid var(--dsw-alias-border-l2);padding:6px 10px;color:var(--dsw-alias-label-primary,CanvasText);background:var(--dsw-specific-menu,Canvas);font-size:13px}
[data-dsh-inspector-head],[data-dsh-inspector-tools],[data-dsh-help-meta],[data-dsh-import-options]{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
[data-dsh-inspector-head]{justify-content:space-between}
[data-dsh-inspector-head] [role="tablist"]{display:flex;flex-wrap:wrap;gap:3px}
[data-dsh-browser-inspector] [role="tabpanel"]{padding:5px 1px;overflow-wrap:anywhere}
[data-dsh-browser-inspector] :is(h3,h4,p,dl){margin:6px 0}
[data-dsh-browser-inspector] dl > div{display:grid;grid-template-columns:minmax(6rem,1fr) minmax(0,3fr);gap:8px}
[data-dsh-browser-inspector] dd{margin:0;overflow-wrap:anywhere}
[data-dsh-browser-inspector] pre{white-space:pre-wrap;overflow-wrap:anywhere}
[data-dsh-inspector-list]{list-style:none;padding:0;margin:5px 0}
[data-dsh-inspector-list] > li{display:flex;align-items:flex-start;justify-content:space-between;gap:6px;flex-wrap:wrap;padding:5px 0;border-top:1px solid var(--dsw-alias-border-l2)}
[data-dsh-inspector-list] small{display:block;overflow-wrap:anywhere}
[data-dsh-inspector-detail]{border-top:1px solid var(--dsw-alias-border-l2)}
[data-dsh-browser-bar] > button[data-dsh-inspector-toggle]{width:auto;min-width:0;padding-inline:6px;gap:4px;color:var(--dsw-alias-label-primary,CanvasText);white-space:normal;font-size:12px}
[data-dsh-inspector-count]{font-variant-numeric:tabular-nums;border:1px solid currentColor;border-radius:4px;padding:0 3px}
[data-dsh-browser-inspector] :is(button,input,select),[data-dsh-import-options] select,[data-dsh-help-meta] button,[data-dsh-personal-choices] button{font:inherit;color:inherit;background:var(--dsw-specific-menu,Canvas);border:1px solid var(--dsw-alias-border-l2,ButtonText);border-radius:5px;padding:3px 6px;max-width:100%;box-sizing:border-box}
[data-dsh-browser-inspector] button,[data-dsh-help-meta] button,[data-dsh-personal-choices] button{cursor:pointer;white-space:normal;overflow-wrap:anywhere;text-align:start}
[data-dsh-browser-inspector] [aria-selected="true"],[data-dsh-inspector-toggle][aria-pressed="true"]{font-weight:650;text-decoration:underline;text-underline-offset:3px}
:is([data-dsh-browser-inspector],[data-dsh-import-options],[data-dsh-help-meta],[data-dsh-personal-choices]) :focus-visible,[data-dsh-browser-inspector] [role="tabpanel"]:focus-visible,[data-dsh-browser-bar] > button[data-dsh-inspector-toggle]:focus-visible,[data-dsh-browser-help-text] input:focus-visible{outline:2px solid var(--cldesh-focus, #1F6B42);outline-offset:1px}
[data-dsh-browser-agent-overlay]{position:absolute;inset:0;z-index:2;pointer-events:none;animation:dsh-agent-fade 1800ms linear both}
[data-dsh-picker-overlay]{position:absolute;inset:0;pointer-events:none;z-index:2}
[data-dsh-browser-view][data-mode="phone"] :is([data-dsh-browser-agent-overlay],[data-dsh-picker-overlay]){width:min(100%,390px);margin-inline:auto}
[data-dsh-inspector-box]{position:absolute;pointer-events:none;box-sizing:border-box;border:2px solid #fff;box-shadow:0 0 0 2px #262626;z-index:2}
[data-dsh-inspector-box][data-picked]{border-style:dashed}
[data-dsh-browser-view][data-picking] canvas{cursor:crosshair!important}
[data-dsh-personal-choices]{display:flex;flex-direction:column;gap:3px;padding:4px}
[data-dsh-import-options]{padding:4px 10px}
[data-dsh-import-options] label{min-width:0;max-width:100%}
[data-dsh-browser-context][role="menu"]{max-height:calc(100% - 8px);overflow:auto}
@keyframes dsh-agent-fade{0%,78%{opacity:1}100%{opacity:0}}
@media (max-width:600px){[data-dsh-browser-bar]{flex-wrap:wrap}[data-dsh-browser-inspector]{flex-basis:40%;padding-inline:6px}}
@media (pointer: coarse){[data-dsh-browser-bar] > button[data-dsh-inspector-toggle],:is([data-dsh-browser-inspector],[data-dsh-help-meta],[data-dsh-import-options],[data-dsh-personal-choices],[data-dsh-browser-help-text]) :is(button,select,input:not([type=checkbox])){min-height:44px;min-width:44px}[data-dsh-inspector-tools] label:has(input[type=checkbox]){display:flex;align-items:center;min-height:44px;padding-inline:6px}}
@media (prefers-reduced-motion: reduce){[data-dsh-browser-agent-overlay],[data-dsh-inspector-box],[data-dsh-inspector-toggle],[data-dsh-browser-resize]::after{animation:none;transition:none;transform:none}}
@media (forced-colors: active){[data-dsh-inspector-box]{border-color:Highlight;box-shadow:none}[data-dsh-inspector-toggle],[data-dsh-inspector-count]{border:1px solid ButtonText}[data-dsh-browser-inspector] :focus-visible,[data-dsh-inspector-toggle]:focus-visible,[data-dsh-import-options] :focus-visible,[data-dsh-help-meta] :focus-visible{outline-color:Highlight}[data-dsh-browser-resize]::after{border-color:ButtonText}}
`;

    function installCss(ctx) {
      if (typeof document === "undefined" || !document || typeof document.createElement !== "function") return;
      ctx.effect(() => {
        const tag = document.createElement("style");
        tag.dataset.plugin = "dsh-browser";
        tag.textContent = CSS + INSPECTOR_CSS;
        document.head.appendChild(tag);
        return () => tag.remove();
      }, "dsh-browser: estilos");
    }

    /** Servicio opcional de Cordis: undefined si no está activo o el contexto lo niega por falta de inject. */
    function optionalService(scope, name) {
      if (!scope || typeof scope.get !== "function") return undefined;
      try { return scope.get(name); } catch (_) { return undefined; }
    }

    /**
     * Pestaña «Navegador» en la barra derecha nativa y apertura automática la primera vez que esta
     * conversación tiene un navegador (como hacía Browser Skill), sin reabrirla si la cerraste.
     */
    function registerTab(host, deps) {
      const sidebar = optionalService(host, "sidebarRight");
      const tabs = optionalService(host, "sidebarRightTabs");
      const sessionService = optionalService(host, "sessions");
      const sessions = sessionService && sessionService.list;
      if (!sidebar || typeof tabs?.register !== "function") return () => {};
      const Panel = makeBrowserPanel(deps);
      const disposers = [];
      // Apertura automática: cada navegador nuevo de la conversación abre una ventanita flotante chica
      // (o el panel normal en pantallas angostas). Si ya está montado o la pestaña se cerró, no se
      // reabre por ese mismo navegador; la barra puede tardar en adoptar la sesión y se reintenta.
      const mounted = new Map();
      // Los ya atendidos sobreviven a una recarga: si la persona cerró la pestaña del Navegador,
      // el mismo navegador vivo no debe reaparecer solo. Un navegador nuevo sí se abre una vez.
      const handled = deps.openedMemory || createRequestMemory(null);
      const attempts = new Map();
      const floatPrefs = deps.floatPrefs || createFloatPrefStore(null);
      const lastFloating = new Map();
      let retryTimer = null;
      let opening = false;
      const keyOf = (conversation, session) => conversation + "\u0000" + session;
      // La lista de sesiones no publica `.current`: la sesión en pantalla la sabe sidebarRight.mounted.
      const currentConversation = () => {
        if (sidebar.mounted && typeof sidebar.mounted.getSnapshot === "function") {
          try { return sidebar.mounted.getSnapshot(); } catch (_) { return undefined; }
        }
        try { return sessions && typeof sessions.getSnapshot === "function" ? sessions.getSnapshot().current : undefined; } catch (_) { return undefined; }
      };
      const evaluate = () => {
        if (opening) return;
        const current = currentConversation();
        if (!current || typeof sidebar.openTabIn !== "function") return;
        const fresh = sessionsFor(deps.store.getSnapshot(), current).filter((s) => !handled.has(keyOf(current, s.sessionId)));
        if (!fresh.length) { attempts.delete(current); return; }
        if (mounted.has(current)) {
          for (const s of fresh) handled.add(keyOf(current, s.sessionId));
          attempts.delete(current);
          return;
        }
        const tries = attempts.get(current) || 0;
        if (typeof sidebar.tabsIn !== "function") {
          if (tries >= 4) {
            for (const s of fresh) handled.add(keyOf(current, s.sessionId));
            attempts.delete(current);
            return;
          }
          attempts.set(current, tries + 1);
          try { sidebar.openTabIn(current, TAB_KIND); } catch (_) { /* sin barra lateral: queda en la guía */ }
          if (retryTimer === null) retryTimer = setTimeout(() => { retryTimer = null; evaluate(); }, 300);
          return;
        }
        if (tries >= 8) {
          // No damos por atendido algo que nunca apareció; el próximo aviso lo vuelve a intentar.
          attempts.delete(current);
          return;
        }
        attempts.set(current, tries + 1);
        opening = true;
        let opened = false;
        try { opened = openBrowserTab(sidebar, current, { small: floatPrefs.get(current) !== "dock", viewport: browserViewport() }); } catch (_) { opened = false; } finally { opening = false; }
        if (opened) {
          for (const s of fresh) handled.add(keyOf(current, s.sessionId));
          attempts.delete(current);
          return;
        }
        if (retryTimer === null) retryTimer = setTimeout(() => { retryTimer = null; evaluate(); }, 300);
      };
      const acknowledge = (conversationId) => {
        mounted.set(conversationId, (mounted.get(conversationId) || 0) + 1);
        evaluate();
        return () => {
          const left = (mounted.get(conversationId) || 1) - 1;
          if (left > 0) mounted.set(conversationId, left);
          else mounted.delete(conversationId);
        };
      };
      disposers.push(() => { if (retryTimer !== null) clearTimeout(retryTimer); });
      if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
        const onOpenBrowser = (event) => {
          const detail = (event && event.detail) || {};
          const current = detail.sessionId || currentConversation();
          let opened = false;
          if (current && typeof sidebar.openTabIn === "function") {
            const small = detail.presentation === "float";
            opening = true;
            try { opened = openBrowserTab(sidebar, current, { small, viewport: browserViewport() }); } catch (_) { opened = false; } finally { opening = false; }
          } else if (typeof sidebar.openTab === "function") {
            try { sidebar.openTab(TAB_KIND); } catch (_) { /* nada */ }
            opened = true;
          }
          if (opened) detail.handled = true;
          if (deps.commands && (detail.mode || detail.url)) {
            deps.commands.dispatch({ conversationId: current, mode: detail.mode, url: detail.url, newTab: detail.newTab === true });
          }
        };
        window.addEventListener("dsh:open-browser", onOpenBrowser);
        disposers.push(() => window.removeEventListener("dsh:open-browser", onOpenBrowser));
      }
      function NavegadorBody(props) {
        const info = typeof props.useTabInfo === "function" ? props.useTabInfo() : null;
        const tab = info && info.tab;
        const visible = !tab || tab.visible !== false;
        const floating = Boolean(info && info.panel && info.panel.isFloating);
        const paneId = info && info.panel ? info.panel.id : undefined;
        const tabId = tab ? tab.id : undefined;
        const onExpand = floating && paneId && typeof sidebar.dock === "function"
          ? () => { try { sidebar.dock(paneId); floatPrefs.set(props.sessionId, "dock"); } catch (_) { /* el panel nativo sigue disponible */ } }
          : undefined;
        const shrinkRect = floating ? null : smallFloatRect(browserViewport());
        const onShrink = !floating && tabId && shrinkRect && typeof sidebar.float === "function"
          ? () => { try { sidebar.float(tabId, smallFloatRect(browserViewport(), composerBox()) || shrinkRect); floatPrefs.set(props.sessionId, "float"); } catch (_) { /* el panel nativo sigue disponible */ } }
          : undefined;
        const onResize = floating && paneId && tabId
          ? (rect, previous) => commitFloatRect(sidebar, props.sessionId, paneId, tabId, rect, previous)
          : undefined;
        // También cuentan los controles propios del host: se recuerda cada cambio, no el estado inicial.
        React.useEffect(() => {
          if (!info || !info.panel) return;
          const before = lastFloating.get(props.sessionId);
          lastFloating.set(props.sessionId, floating);
          // En pantallas angostas el cambio puede no venir de la persona.
          if (before !== undefined && before !== floating && smallFloatRect(browserViewport())) floatPrefs.set(props.sessionId, floating ? "float" : "dock");
        }, [props.sessionId, floating]);
        React.useEffect(() => acknowledge(props.sessionId), [props.sessionId]);
        return h(Panel, { conversationId: props.sessionId, visible, request: tabRequest(tab), floating, onExpand, onShrink, onResize });
      }
      function NavegadorTitle(props) {
        const snapshot = useStore(deps.store);
        const count = sessionsFor(snapshot, props.sessionId).length;
        return h("span", { "data-dsh-browser-title": "" }, h(Icon.globe, { size: 14 }), TAB_TITLE + (count > 1 ? " (" + count + ")" : ""));
      }
      // El mismo panel bajo la clave propia y bajo las de las pestañas viejas, con prioridad baja para
      // ganarle al registro original: la pestaña «Browser» de better-sidebar (que sigue abriéndose,
      // p. ej. con los enlaces del chat) y la «Browser Skill» que haya quedado guardada en el diseño.
      for (const key of [TAB_ID, ...ALIAS_TAB_IDS]) {
        const priority = key === TAB_ID ? {} : { priority: ALIAS_PRIORITY };
        disposers.push(host.slots.register({ name: BODY_SLOT, key, ...priority }, NavegadorBody));
        disposers.push(host.slots.register({ name: TITLE_SLOT, key, ...priority }, NavegadorTitle));
      }
      disposers.push(tabs.register({
        id: TAB_ID,
        kind: TAB_KIND,
        title: () => TAB_TITLE,
        guide: [{ order: 45, title: () => TAB_TITLE, description: () => "Navegador interno del agente, separado de tu navegador personal", icon: Icon.globe }],
      }));
      // Sin el cliente de BrowserSkill nadie registra su tipo y una pestaña suya guardada quedaría
      // huérfana: este tipo de respaldo (sin entrada en la guía) la dibuja como Navegador.
      try {
        if (typeof tabs.get !== "function" || tabs.get(LEGACY_KIND) === undefined) {
          disposers.push(tabs.register({ id: LEGACY_ID, kind: LEGACY_KIND, title: () => TAB_TITLE }));
        }
      } catch (_) { /* el tipo ya existe: su cuerpo igual está reemplazado arriba */ }
      if (sessions && typeof sessions.getSnapshot === "function" && typeof sessions.subscribe === "function" && typeof sidebar.openTabIn === "function") {
        disposers.push(deps.store.subscribe(evaluate));
        disposers.push(sessions.subscribe(evaluate));
        if (sidebar.mounted && typeof sidebar.mounted.subscribe === "function") {
          disposers.push(sidebar.mounted.subscribe(() => { attempts.clear(); evaluate(); }));
        }
        // La adopción de la sesión por la barra derecha no cambia `mounted` (ya había una sesión en
        // pantalla), pero sí publica el inventario de pestañas. Sin este aviso, el primer openTabIn
        // podía perderse y no se reintentaba cuando la barra quedaba lista.
        if (sidebar.openTabs && typeof sidebar.openTabs.subscribe === "function") {
          disposers.push(sidebar.openTabs.subscribe(() => { attempts.clear(); evaluate(); }));
        }
        // Aunque no haya un panel a la vista, hace falta saber cuándo aparece un navegador (sin capturas).
        disposers.push(deps.store.acquire({ thumbnails: false }));
      }
      return () => { for (const dispose of disposers.reverse()) { try { dispose(); } catch (_) { /* nada */ } } };
    }

    /** Si el servidor ofrece la vista en vivo (navegador interno); se pregunta una vez por página. */
    function createLiveSupport(rpcFn) {
      let value = null;
      let pending = null;
      return {
        known: () => value,
        check() {
          if (value !== null) return Promise.resolve(value);
          if (!pending) {
            pending = Promise.resolve().then(() => rpcFn("status", {})).then((status) => {
              value = Boolean(status && status.live === true);
              return value;
            }, () => {
              pending = null;
              return false;
            });
          }
          return pending;
        },
      };
    }

    /** Vista «panel», «escritorio» o «teléfono», recordada en este navegador. */
    function createViewModeStore(storage) {
      const known = (value) => (VIEW_MODES.some((item) => item.id === value) ? value : "panel");
      return {
        get() {
          try { return storage ? known(storage.getItem(VIEW_MODE_KEY)) : "panel"; } catch (_) { return "panel"; }
        },
        set(mode) {
          try { if (storage) storage.setItem(VIEW_MODE_KEY, known(mode)); } catch (_) { /* solo en memoria */ }
        },
      };
    }

    /** JPEG → algo dibujable; createImageBitmap decodifica fuera del hilo principal. */
    function decodeJpeg(bytes) {
      const blob = new Blob([bytes], { type: "image/jpeg" });
      if (typeof createImageBitmap === "function") return createImageBitmap(blob);
      return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(blob);
        const image = new Image();
        image.onload = () => { URL.revokeObjectURL(url); resolve(image); };
        image.onerror = (error) => { URL.revokeObjectURL(url); reject(error); };
        image.src = url;
      });
    }

    function apply(ctx) {
      const store = createObservationStore({
        eventSourceFactory: (url) => new EventSource(url),
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (id) => clearTimeout(id),
      });
      const storage = (() => { try { return window.sessionStorage; } catch (_) { return null; } })();
      const folderStorage = (() => { try { return window.localStorage || window.sessionStorage; } catch (_) { return null; } })();
      const call = (method, payload) => rpc(method, payload);
      const deps = {
        store,
        rpc: call,
        requests: createRequestMemory(storage),
        serversHidden: createRequestMemory(storage, SERVERS_HIDDEN_KEY),
        folders: createFolderStore(folderStorage),
        openedMemory: createRequestMemory(folderStorage, AUTO_OPENED_KEY),
        commands: createCommandBus(),
        liveSupport: createLiveSupport(call),
        viewMode: createViewModeStore(folderStorage),
        floatPrefs: createFloatPrefStore(folderStorage),
        openStream: (session, handlers) => {
          const stream = (s, h) => openLiveStream((url, init) => fetch(url, init), s, h);
          if (typeof WebSocket !== "function" || typeof location === "undefined") return stream(session, handlers);
          return openLiveSocket(session, handlers, { WebSocket, location, fallback: stream });
        },
        decodeImage: decodeJpeg,
        devicePixelRatio: () => (typeof window !== "undefined" && window.devicePixelRatio) || 1,
        requestAnimationFrame: typeof requestAnimationFrame === "function" ? (fn) => requestAnimationFrame(fn) : undefined,
        setTimeout: (fn, ms) => setTimeout(fn, ms),
        clearTimeout: (id) => clearTimeout(id),
      };
      deps.servers = createServersStore(deps);
      ctx.slots.inject("conversation.input.dock", () => ctx.slots.register({ name: "conversation.input.dock", id: "dsh-browser-servers", order: -2 }, makeServersDock(deps)));
      installCss(ctx);
      const sessions = optionalService(ctx, "sessions");
      // El plugin BrowserSkill registra su propia tarjeta de bsk_inspect con prioridad 0: la misma
      // prioridad hace fallar la carga de plugins; con una más baja la nuestra la tapa (gana la menor).
      ctx.slots.inject("tool.call.toolview", () => ctx.slots.register({ name: "tool.call.toolview", key: "bsk_inspect", priority: ALIAS_PRIORITY }, makeInspectToolView(sessions)));
      ctx.inject(["sidebarRight", "sidebarRightTabs"], (injected) =>
        injected.slots.inject(BODY_SLOT, () => injected.slots.inject(TITLE_SLOT, () => registerTab(injected, deps))));
    }

    exports.apply = apply;
    exports.inject = ["slots", "sessions"];
    exports.__test = {
      CSS,
      isAddressEscape,
      menuArrowKeys,
      focusMenuTrigger,
      livePageLabel,
      TAB_KIND,
      TAB_ID,
      HIDDEN_GUIDE_KINDS,
      actionText,
      smallFloatRect,
      openBrowserTab,
      resizeFloatRect,
      commitFloatRect,
      attachFloatResizeCorners,
      paintFloatDomRect,
      createFloatPrefStore,
      isBusyAction,
      sessionsFor,
      pickSession,
      sessionLabel,
      tabRequest,
      tabKeyboardTarget,
      createRequestMemory,
      createFolderStore,
      filterImportFolders,
      importTabKey,
      formatCitation,
      citeInComposer,
      createCommandBus,
      panelViewport,
      refitPlan,
      ALIAS_TAB_IDS,
      elapsedText,
      pointFraction,
      findStatusText,
      placeContextMenu,
      keyIntent,
      wheelPixels,
      liveViewport,
      nextZoom,
      zoomLabel,
      friendlyError,
      captureFileName,
      VIEW_MODES,
      createStreamParser,
      liveKey,
      createInputQueue,
      validCursor,
      frameScheduler,
      pageContextMenu,
      tabContextMenu,
      createPainter,
      openLiveStream,
      openLiveSocket,
      clampedFraction,
      createLiveSupport,
      createViewModeStore,
      createServersStore,
      SERVERS_POLL_MS,
      SERVERS_IDLE_POLL_MS,
      makeServersDock,
      makeLiveView,
      makeInspector, browserChoices, helpPayload, helpSeconds, helpTickDelay, boxStyle, INSPECT_TITLES, INSPECTOR_CSS,
      connectionInfo,
      certificateDate,
      personalBrowserTarget,
      OPEN_PERSONAL_LABEL,
      OPEN_PERSONAL_BUSY,
      openPersonalButtonState,
      permissionRows,
      readSiteDiagnostics,
      serverLabel,
      projectItem,
      projectOpenIn,
      resolveServerUrl,
      originOf,
      tabLabel,
      blankTabId,
      rememberClosedTabs,
      takeClosedTab,
      restoreClosedTab,
      openDecision,
      LIVE,
      rpc,
      createObservationStore,
      makeBrowserPanel,
      registerTab,
      inspectModel,
      makeInspectToolView,
    };
    return module.exports;
  }
});
