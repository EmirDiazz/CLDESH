window.__ModuleLoader__.load({
  id: "dsh-model-rotation",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const h = React.createElement;
    const PANEL_ID = "model-rotation";
// Reserva estable para useSyncExternalStore: un objeto nuevo en cada getSnapshot hace re-render en bucle.
    const EMPTY_PANEL = Object.freeze({ activePanelId: null });
    // Id de la entrada del perfil que lee dsh-model-fallback (0.2.x: los formularios van por id).
    const FALLBACK_ENTRY = "dsh-model-fallback";
    // Espacio de nombres de 0.1.x (`settingsScope.bind`).
    const LEGACY_NAMESPACE = "model-fallback";
    const STATUS_ENDPOINT = "dsh-providers/fallback/status";
    const RESET_ENDPOINT = "dsh-providers/fallback/reset-cooldowns";
    const DEFAULT_CONFIG = { enabled: true, onCodes: ["QUOTA", "AUTH", "RATE_LIMIT"], chain: [] };
    const EMPTY_CATALOG = { status: "loading", value: null, error: null };
    // `cooldowns: null` es «esta instalación todavía no informa las esperas»: el panel no afirma nada.
    const EMPTY_FALLBACK = { status: "idle", hops: [], cooldowns: null, error: null };
    const labels = {
      title: "Rotación de modelos",
      intro: "CLDESH guarda la cadena en el orden elegido y la usa cuando una solicitud falla por cuota, autenticación o límite.",
      trigger: "Rotación",
      enabled: "Rotación automática",
      enabledHint: "Probar el siguiente modelo de la lista cuando la ruta actual no pueda continuar.",
      mainModel: "Modelo principal",
      backups: "Modelos de respaldo",
      add: "Agregar modelo",
      addAria: "Modelo de respaldo para agregar",
      choose: "Selecciona proveedor y modelo…",
      remove: "Quitar modelo",
      moveUp: "Subir prioridad",
      moveDown: "Bajar prioridad",
      moveUpFirst: "Ya es el primero de la lista",
      moveDownLast: "Ya es el último de la lista",
      refresh: "Actualizar modelos",
      loading: "Cargando modelos…",
      empty: "Todavía no hay modelos de respaldo. Agrégalos en el orden en que quieres probarlos.",
      emptyNoOptions: "Todavía no hay modelos de respaldo.",
      noModels: "No hay modelos disponibles. Revisa que los proveedores estén configurados y vuelve a actualizar.",
      onlyPrimary: "No hay otros modelos para agregar como respaldo: el catálogo solo anuncia el modelo principal. Conecta otro proveedor y vuelve a actualizar.",
      allAdded: "Todos los modelos disponibles ya están en la lista de respaldo.",
      catalogError: "No se pudo cargar el catálogo de modelos.",
      catalogStale: "No se pudo actualizar el catálogo. Se muestran los últimos datos disponibles.",
      settingsLoading: "Cargando configuración…",
      settingsUnavailable: "No se pudo cargar la configuración de rotación. Comprueba que el complemento de respaldo esté disponible y vuelve a intentarlo.",
      settingsRetry: "Reintentar carga",
      backToChat: "Volver al chat",
      settingsReadonly: "Esta instalación no permite guardar cambios desde el panel. La cadena se muestra tal como está en el perfil.",
      saveError: "No se pudo guardar la configuración.",
      saveRejected: "CLDESH rechazó el cambio. Vuelve a intentarlo; si se repite, recarga la página.",
      order: "Prioridad",
      active: "Activa",
      inactive: "Pausada",
      activeNoChain: "Activa, sin respaldos",
      conditions: "Con cuota agotada o límite de solicitudes la ruta exacta queda en espera un tiempo y CLDESH sigue con las demás; con un error de credencial se omite el proveedor completo. CLDESH cambia al recibir el error y no revisa el saldo por adelantado.",
      providerIssue: "Algunos catálogos de proveedores no se pudieron leer.",
      planTitle: "Qué modelo se usa y cuándo",
      planPaused: "La rotación está pausada: si el modelo principal falla, el chat muestra el error y no cambia de modelo.",
      planNoChain: "Sin respaldos: si el modelo principal falla, el chat muestra el error.",
      planTriggers: (list) => "Se pasa al siguiente cuando la solicitud falla por: " + list + ".",
      planNoTriggers: "No hay motivos configurados: la rotación nunca se activa.",
      planPrimary: "Se usa mientras responda.",
      // El punto solo puede ser verde si el catálogo anuncia el principal; sin eso no hay evidencia.
      planPrimaryReady: "Está en el catálogo actual: se usa mientras responda.",
      planPrimaryMissing: "No figura en el catálogo actual: la solicitud fallará y, si la rotación está activa, pasa al primer respaldo disponible.",
      planReady: "Listo para usarse.",
      planMissing: "No figura en el catálogo actual: el proveedor no está conectado o ya no anuncia este modelo. Se saltea.",
      planSkipProvider: "Mismo proveedor que el principal: con un error de credencial se saltea.",
      planUnknown: "Comprobando el catálogo…",
      hopsTitle: "Últimos cambios",
      hopsHint: "Se guardan en memoria mientras CLDESH está abierto y se borran al reiniciar.",
      hopsCopyHint: "Usa «Copiar cambios» para conservarlos.",
      hopsEmpty: "Todavía no hubo cambios de modelo en esta sesión de CLDESH.",
      hopsLoading: "Cargando cambios…",
      hopsUnavailable: "El registro de cambios no está disponible en esta instalación.",
      hopsError: "No se pudieron actualizar los cambios.",
      hopsRefresh: "Actualizar cambios",
      hopsCopy: "Copiar cambios",
      hopsCopied: "Cambios copiados al portapapeles.",
      hopsCopyError: "No se pudo copiar: el portapapeles no está disponible en este navegador. Selecciona el texto de la lista y cópialo a mano.",
      hopsCopyHeader: "Cambios de modelo de CLDESH",
      hopMoved: (when, reason, from, to) => when + " · " + reason + (from ? " en " + from : "") + ": pasó a " + to + ".",
      hopExhausted: (when, reason, from) => when + " · " + reason + (from ? " en " + from : "") + ": no quedaba otro respaldo, el chat mostró el error.",
      modelCount: (n) => n + (n === 1 ? " modelo" : " modelos"),
      added: " (agregado)",
      effortField: "Esfuerzo de razonamiento",
      effortNone: "Sin esfuerzo explícito",
      effortUndeclared: "ya no figura en el modelo",
      effortAria: (route) => "Esfuerzo de razonamiento de " + route,
      lastHop: (from, to, reason) => "Último salto: " + from + " → " + to + " (" + reason + ")",
      lastHopUnknown: "un modelo desconocido",
      lastHopNone: "sin otro respaldo",
      coolingTitle: "Rutas en espera",
      coolingHint: "Cuando una ruta falla por cuota o por límite de solicitudes, CLDESH la deja en espera y sigue con las demás. Se reactivan solas al vencer el plazo.",
      coolingUntil: (when) => "Vuelve a intentarse: " + when,
      coolingRow: (label, reason, left) => label + ": " + reason + ", vuelve a intentarse en " + left + ".",
      coolingReset: "Reactivar ahora",
      coolingResetBusy: "Reactivando las rutas en espera…",
      coolingResetDone: (n) => (n === 1 ? "1 ruta reactivada." : n + " rutas reactivadas."),
      coolingResetNone: "No había rutas en espera.",
      coolingResetError: "No se pudieron reactivar las rutas. Vuelve a intentarlo.",
      // La página puede estar recargada antes de que el servidor nuevo esté arriba: se dice qué hacer.
      coolingResetUnavailable: "Esta instalación todavía no permite reactivar las rutas en espera. Recarga la página después del próximo reinicio de CLDESH.",
      coolingEmpty: "Ninguna ruta en espera ahora mismo.",
      planCooling: (reason, left) => "En espera por " + reason + ": se reintenta en " + left + "."
    };

    // Nombres legibles de los códigos que usa dsh-model-fallback (`onCodes`) y qué hacer con cada uno:
    // `MISSING_CREDENTIAL` es «falta conectar la cuenta» y `AUTH`/`INVALID_CREDENTIAL` es «hay que volver a
    // conectarla»; confundirlos manda a la persona a buscar el problema en el lugar equivocado.
    const CODE_LABELS = {
      QUOTA: "cuota agotada",
      AUTH: "credencial rechazada",
      RATE_LIMIT: "límite de solicitudes",
      MISSING_CREDENTIAL: "falta conectar la cuenta",
      INVALID_CREDENTIAL: "credencial rechazada"
    };
    const CODE_HINTS = {
      QUOTA: "revisa el saldo del proveedor",
      AUTH: "vuelve a conectar la cuenta en Proveedores",
      INVALID_CREDENTIAL: "vuelve a conectar la cuenta en Proveedores",
      RATE_LIMIT: "espera un momento y reintenta",
      MISSING_CREDENTIAL: "conecta la cuenta en Proveedores"
    };
    const PROVIDER_LEVEL = new Set(["AUTH", "MISSING_CREDENTIAL", "INVALID_CREDENTIAL"]);

    /** Motivo corto, sin el consejo: lo usan el plan y la fila de espera. */
    function codeShort(code) {
      return CODE_LABELS[code] || ("código " + String(code || "desconocido"));
    }

    function codeLabel(code) {
      const label = CODE_LABELS[code] || ("código " + String(code || "desconocido"));
      const hint = CODE_HINTS[code];
      return hint ? label + ": " + hint : label;
    }

    function makeStore(initial) {
      let snapshot = initial;
      const listeners = new Set();
      return {
        getSnapshot: () => snapshot,
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        set(next) {
          snapshot = next;
          for (const listener of [...listeners]) listener();
        }
      };
    }

    function routeKey(route) {
      return JSON.stringify([route.provider, route.model]);
    }

    /** Clave de espera: la misma ruta con otro esfuerzo no comparte el enfriamiento. */
    function cooldownKey(route) {
      return routeKey(route) + String.fromCharCode(0) + (typeof route?.reasoningEffort === "string" ? route.reasoningEffort : "");
    }

    function findModel(catalog, route) {
      if (!catalog || !route || !Array.isArray(catalog.groups)) return null;
      const provider = catalog.groups.find((group) => group.id === route.provider);
      if (!provider) return null;
      const model = (provider.models || []).find((entry) => entry.id === route.model);
      return model ? { provider, model } : null;
    }

    function routeLabel(catalog, route) {
      const found = findModel(catalog, route);
      if (!found) return route.model ? route.provider + " / " + route.model : route.provider;
      return found.provider.name + " / " + (found.model.name || found.model.id);
    }

    // Niveles con nombre en español. Un id que no está acá se muestra tal cual llega: el catálogo
    // del host puede anunciar niveles que este perfil todavía no tradujo.
    const EFFORT_TEXTS = { auto: "Automático", off: "Sin razonamiento", minimal: "Mínimo", low: "esfuerzo bajo", medium: "esfuerzo medio", high: "esfuerzo alto", xhigh: "esfuerzo extra alto", max: "esfuerzo máximo" };
    const EFFORT_IDS = ["low", "medium", "high", "xhigh", "max"];

    /** «esfuerzo alto», o el id cuando no hay traducción conocida. Vacío si la ruta no declara esfuerzo. */
    function effortText(value) {
      const id = typeof value === "string" ? value.trim() : "";
      if (!id) return "";
      return EFFORT_TEXTS[id] || id;
    }

    /** Niveles que el catálogo declara para el modelo de esta ruta (`reasoning.efforts`). */
    function declaredEfforts(catalog, route) {
      const found = findModel(catalog, route);
      const efforts = found && found.model && found.model.reasoning ? found.model.reasoning.efforts : null;
      if (!Array.isArray(efforts)) return [];
      const out = [];
      const seen = new Set();
      for (const effort of efforts) {
        const id = effort && typeof effort.id === "string" ? effort.id.trim() : "";
        if (!id || seen.has(id)) continue;
        seen.add(id);
        out.push({ id, label: effortText(id) });
      }
      return out;
    }

    /**
     * Un esfuerzo aceptable: un id exacto que declare el modelo o, si no lo declara, uno de los cinco
     * conocidos. Devuelve "" para «sin esfuerzo explícito» y `null` para un valor que no se debe guardar.
     */
    function parseEffortInput(value, allowed) {
      const raw = typeof value === "string" ? value.trim() : "";
      if (!raw) return "";
      const declared = new Set(Array.isArray(allowed) ? allowed : []);
      if (declared.has(raw)) return raw;
      const lower = raw.toLowerCase();
      if (declared.has(lower) || EFFORT_IDS.includes(lower)) return lower;
      return null;
    }

    /** Ruta tal como se guarda en la cadena: agrega `reasoningEffort` solo cuando hay uno elegido. */
    function routeWithEffort(route, effort, catalog) {
      if (!route || typeof route.provider !== "string" || typeof route.model !== "string") return null;
      const allowed = declaredEfforts(catalog, route).map((entry) => entry.id);
      const parsed = parseEffortInput(effort, allowed);
      if (parsed === null) return null;
      return parsed ? { provider: route.provider, model: route.model, reasoningEffort: parsed } : { provider: route.provider, model: route.model };
    }

    /** La ruta nueva al final de la cadena, con su esfuerzo. `null` si el esfuerzo no es válido. */
    function appendRoute(chain, route, effort, catalog) {
      const entry = routeWithEffort(route, effort, catalog);
      if (!entry) return null;
      return [...(Array.isArray(chain) ? chain : []), entry];
    }

    /** La cadena con el esfuerzo de la ruta `index` cambiado; conserva el resto y el orden. */
    function replaceRoute(chain, index, route, effort, catalog) {
      const entry = routeWithEffort(route, effort, catalog);
      if (!entry) return null;
      return (Array.isArray(chain) ? chain : []).map((item, position) => (position === index ? entry : item));
    }

    /**
     * Qué mostrar del esfuerzo de una ruta: el control solo cuando el modelo declara niveles; si no,
     * el texto de lo guardado (o nada). Así no se ofrecen opciones inventadas.
     */
    function effortView(catalog, route) {
      const declared = declaredEfforts(catalog, route);
      const stored = typeof route?.reasoningEffort === "string" ? route.reasoningEffort.trim() : "";
      if (declared.length === 0) return stored ? { kind: "text", text: effortText(stored) } : { kind: "none" };
      const options = declared.slice();
      if (stored && !declared.some((entry) => entry.id === stored)) {
        options.push({ id: stored, label: effortText(stored) + " (" + labels.effortUndeclared + ")" });
      }
      return { kind: "select", value: stored, options };
    }

    /**
     * «Último salto: <de> → <a> (motivo)». `null` cuando el estado no está disponible o no hubo
     * saltos: el panel no muestra nada en ese caso.
     */
    function lastHopLine(hopsState, catalog) {
      if (!hopsState || hopsState.status !== "ready") return null;
      const hops = Array.isArray(hopsState.hops) ? hopsState.hops : [];
      const hop = hops[0];
      if (!hop) return null;
      const from = hop.from && hop.from.provider ? routeLabel(catalog, hop.from) : labels.lastHopUnknown;
      const to = hop.to && hop.to.provider ? routeLabel(catalog, hop.to) : labels.lastHopNone;
      return labels.lastHop(from, to, codeLabel(hop.code));
    }

    function normalizeConfig(value) {
      const source = value && typeof value === "object" ? value : {};
      return {
        enabled: typeof source.enabled === "boolean" ? source.enabled : DEFAULT_CONFIG.enabled,
        onCodes: Array.isArray(source.onCodes) ? source.onCodes.filter((code) => typeof code === "string" && code) : DEFAULT_CONFIG.onCodes.slice(),
        chain: Array.isArray(source.chain)
          ? source.chain.filter((route) => route && typeof route.provider === "string" && typeof route.model === "string")
          : []
      };
    }

    /** «12 min» o «45 s»: lo que falta para que una ruta en espera vuelva sola. */
    function remainingText(ms) {
      const left = Math.max(0, typeof ms === "number" && Number.isFinite(ms) ? ms : 0);
      if (left < 60000) return Math.floor(left / 1000) + " s";
      return Math.ceil(left / 60000) + " min";
    }

    /** Esperas vigentes por ruta exacta; lo vencido no cuenta y no se pinta. */
    function coolingIndex(cooldowns, now) {
      const clock = typeof now === "number" ? now : Date.now();
      const map = new Map();
      for (const entry of Array.isArray(cooldowns) ? cooldowns : []) {
        if (!entry || typeof entry.provider !== "string" || !entry.provider) continue;
        if (typeof entry.model !== "string" || !entry.model) continue;
        if (entry.code !== "QUOTA" && entry.code !== "RATE_LIMIT") continue;
        if (!Number.isFinite(entry.until) || entry.until <= clock) continue;
        map.set(cooldownKey(entry), entry);
      }
      return map;
    }

    /** Texto de una ruta en espera: a quién, por qué y cuánto falta. */
    function coolingRow(entry, catalog, now) {
      const left = remainingText(entry.until - (typeof now === "number" ? now : Date.now()));
      return labels.coolingRow(routeLabel(catalog, entry), codeLabel(entry.code), left);
    }

    /**
     * El orden en que el chat principal usaría cada modelo y por qué: el principal, después cada
     * respaldo con su estado según el catálogo actual y las esperas vigentes. No predice el saldo ni la
     * cuota: solo dice qué se saltearía con lo que se sabe ahora.
     */
    function planOf(config, catalog, cooldowns, now) {
      const cfg = normalizeConfig(config);
      const steps = [];
      const clock = typeof now === "number" ? now : Date.now();
      const cooling = coolingIndex(cooldowns, clock);
      const held = (route) => (route ? cooling.get(cooldownKey(route)) : undefined);
      const holdNote = (entry) => labels.planCooling(codeShort(entry.code), remainingText(entry.until - clock));
      const primary = catalog && catalog.default ? catalog.default : null;
      const routable = new Set(catalog && Array.isArray(catalog.routableProviders) ? catalog.routableProviders : []);
      // Misma evidencia que el selector (`routable` = proveedor anunciado con el modelo presente).
      const primaryKnown = !!primary && routable.has(primary.provider) && !!findModel(catalog, primary);
      if (primary) {
        // Sin catálogo no se afirma nada, y un principal fuera del catálogo no puede llevar punto verde.
        // «En el catálogo» no prueba cuota: por eso el texto no dice «funciona».
        let primaryStatus;
        let primaryNote;
        const primaryHeld = held(primary);
        if (!catalog) {
          primaryStatus = "unknown";
          primaryNote = labels.planUnknown;
        } else if (primaryHeld) {
          // La espera sale del respaldo, no del catálogo: se muestra aunque el principal esté anunciado.
          primaryStatus = "cooling";
          primaryNote = holdNote(primaryHeld);
        } else if (primaryKnown) {
          primaryStatus = "ready";
          primaryNote = labels.planPrimaryReady;
        } else {
          primaryStatus = "missing";
          primaryNote = labels.planPrimaryMissing;
        }
        steps.push({ kind: "primary", route: primary, label: routeLabel(catalog, primary), note: primaryNote, status: primaryStatus });
      }
      cfg.chain.forEach((route) => {
        let status;
        let note;
        const routeHeld = held(route);
        // La espera es un hecho del respaldo, no del catálogo: cuenta aunque el catálogo no haya cargado.
        if (routeHeld) {
          status = "cooling";
          note = holdNote(routeHeld);
        } else if (!catalog) {
          status = "unknown";
          note = labels.planUnknown;
        } else if (!routable.has(route.provider) || !findModel(catalog, route)) {
          status = "missing";
          note = labels.planMissing;
        } else if (primary && primary.provider === route.provider && cfg.onCodes.some((code) => PROVIDER_LEVEL.has(code))) {
          status = "partial";
          note = labels.planSkipProvider;
        } else {
          status = "ready";
          note = labels.planReady;
        }
        steps.push({ kind: "backup", route, label: routeLabel(catalog, route), status, note });
      });
      let summary;
      if (!cfg.enabled) summary = labels.planPaused;
      else if (cfg.chain.length === 0) summary = labels.planNoChain;
      else if (cfg.onCodes.length === 0) summary = labels.planNoTriggers;
      else summary = labels.planTriggers(cfg.onCodes.map(codeLabel).join(", "));
      return { summary, steps, enabled: cfg.enabled };
    }

    /** Título y subtítulo de una fila de la cadena: nombre legible arriba, id como `proveedor / modelo`. */
    function routeRowTitle(catalog, route) {
      const found = findModel(catalog, route);
      if (!found) return { title: ((route && route.provider) || "") + " / " + ((route && route.model) || ""), subtitle: null };
      const title = (found.provider.name || found.provider.id) + " / " + (found.model.name || found.model.id);
      // Sin nombre propio el título ya es `proveedor / modelo`: repetir el id abajo no informa.
      const id = found.provider.id + " / " + found.model.id;
      const subtitle = id.toLowerCase() === title.toLowerCase() ? null : id;
      return { title, subtitle };
    }

    function formatWhen(iso, now) {
      const at = Date.parse(iso);
      if (Number.isNaN(at)) return "";
      const date = new Date(at);
      const pad = (n) => String(n).padStart(2, "0");
      const time = pad(date.getHours()) + ":" + pad(date.getMinutes());
      const today = new Date(typeof now === "number" ? now : Date.now());
      const sameDay = date.getFullYear() === today.getFullYear() && date.getMonth() === today.getMonth() && date.getDate() === today.getDate();
      return sameDay ? time : pad(date.getDate()) + "/" + pad(date.getMonth() + 1) + " " + time;
    }

    function describeHop(hop, catalog, now) {
      const when = formatWhen(hop.at, now);
      const reason = codeLabel(hop.code);
      const from = hop.from && hop.from.provider ? routeLabel(catalog, hop.from) : "";
      if (hop.exhausted || !hop.to) return labels.hopExhausted(when, reason, from);
      return labels.hopMoved(when, reason, from, routeLabel(catalog, hop.to));
    }

    /** Texto plano de los cambios, para «Copiar cambios». */
    function hopsText(hops, catalog, now) {
      const lines = (hops || []).map((hop) => "- " + describeHop(hop, catalog, now));
      return [labels.hopsCopyHeader, ...lines].join("\n");
    }

    /** Escribe en el portapapeles; rechaza con un Error si no hay API disponible o el navegador la niega. */
    async function copyText(text, clipboard) {
      if (!clipboard || typeof clipboard.writeText !== "function") throw new Error("clipboard-unavailable");
      await clipboard.writeText(text);
      return true;
    }

    /**
     * Estado del encabezado. Sale de la misma casilla (`enabled`): si está marcada nunca dice «Pausada».
     */
    function pillOf(config) {
      const cfg = normalizeConfig(config);
      if (!cfg.enabled) return { tone: "off", text: labels.inactive };
      if (cfg.chain.length === 0) return { tone: "warn", text: labels.activeNoChain };
      return { tone: "on", text: labels.active };
    }

    /**
     * Qué decir cuando el selector de respaldos no tiene nada para elegir. `options` ya excluye al
     * principal; `null` cuando sí hay algo para agregar.
     */
    function addNotice(catalog, options, chain) {
      if (!catalog) return null;
      if (options.length === 0) {
        const routable = new Set(catalog.routableProviders || []);
        const anyModel = (catalog.groups || []).some((group) => routable.has(group.id) && (group.models || []).length > 0);
        return anyModel ? labels.onlyPrimary : labels.noModels;
      }
      const taken = new Set((chain || []).map(routeKey));
      return options.every((route) => taken.has(routeKey(route))) ? labels.allAdded : null;
    }

    /**
     * Formulario de la configuración del respaldo. 0.2.x: `configForms.get(<id de entrada>)`, que
     * devuelve `true`/`false` al guardar. 0.1.x: `settingsScope.bind`, que lanza al fallar. Se
     * resuelve tarde porque el servicio puede activarse después de este complemento.
     */
    function createSettingsScope(getService) {
      const store = makeStore({ status: "loading", value: null, writable: false });
      let inner = null;
      let unsubscribe = null;
      let legacy = false;
      const sync = () => {
        let snap;
        try { snap = inner && inner.getSnapshot ? inner.getSnapshot() : null; } catch (_) { snap = null; }
        if (!snap) return;
        store.set({ status: snap.status || "ready", value: snap.value || null, writable: legacy ? snap.writable !== false : snap.writable === true, error: snap.error || null });
      };
      const ensure = () => {
        if (inner) return true;
        const forms = getService("configForms");
        const scopes = getService("settingsScope");
        try {
          if (forms && typeof forms.get === "function") inner = forms.get(FALLBACK_ENTRY);
          else if (scopes && typeof scopes.bind === "function") {
            inner = scopes.bind({ namespace: LEGACY_NAMESPACE });
            legacy = true;
          }
        } catch (_) {
          inner = null;
        }
        if (!inner) {
          if (store.getSnapshot().status !== "unavailable") store.set({ status: "unavailable", value: null, writable: false, error: labels.settingsUnavailable });
          return false;
        }
        try { unsubscribe = typeof inner.subscribe === "function" ? inner.subscribe(sync) : null; } catch (_) { unsubscribe = null; }
        sync();
        return true;
      };
      return {
        getSnapshot() {
          ensure();
          return store.getSnapshot();
        },
        subscribe(listener) {
          ensure();
          return store.subscribe(listener);
        },
        attached: () => inner !== null,
        ensure,
        retry() {
          if (typeof unsubscribe === "function") unsubscribe();
          unsubscribe = null;
          inner = null;
          legacy = false;
          store.set({ status: "loading", value: null, writable: false, error: null });
          return ensure();
        },
        async set(field, value) {
          if (!ensure() || typeof inner.set !== "function") throw new Error(labels.settingsUnavailable);
          const result = await inner.set(field, value);
          if (result === false) throw new Error(labels.saveRejected);
          return true;
        },
        dispose() {
          if (typeof unsubscribe === "function") unsubscribe();
          unsubscribe = null;
        }
      };
    }

    function RotationIcon({ size = 18 }) {
      return h("svg", {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.8,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": "true"
      },
        h("path", { d: "M20 7v5h-5" }),
        h("path", { d: "M4.8 9A7.5 7.5 0 0 1 18.5 6L20 7" }),
        h("path", { d: "M4 17v-5h5" }),
        h("path", { d: "M19.2 15A7.5 7.5 0 0 1 5.5 18L4 17" })
      );
    }

    function RotationFooterAction({ wide, onOpen, panelInfo }) {
      const subscribePanel = React.useCallback((listener) => panelInfo?.subscribe?.(listener) || (() => {}), [panelInfo]);
      const getPanelSnapshot = React.useCallback(() => panelInfo?.getSnapshot?.() || EMPTY_PANEL, [panelInfo]);
      const panelSnapshot = React.useSyncExternalStore(subscribePanel, getPanelSnapshot, getPanelSnapshot);
      const active = panelSnapshot.activePanelId === PANEL_ID;
      const shellStyle = {
        boxSizing: "border-box",
        flex: "none",
        width: wide ? "100%" : 36,
        height: wide ? 42 : 36,
        marginTop: wide ? 8 : 0,
        display: "flex",
        alignItems: "center"
      };
      const { color: _color, background: _background, ...baseButtonStyle } = buttonStyle;
      const actionStyle = {
        ...baseButtonStyle,
        boxSizing: "border-box",
        width: wide ? "calc(100% + 4px)" : 36,
        height: wide ? 42 : 36,
        minHeight: wide ? 42 : 36,
        margin: wide ? "0 -2px" : 0,
        padding: wide ? "0 10px 0 8px" : 0,
        border: 0,
        borderRadius: wide ? 12 : 999,
        // Color y fondo van en la hoja ([data-dsh-model-rotation-action]): en línea le ganaban a :hover y
        // a [data-active], y el botón activo nunca cambiaba de color.
        display: "inline-flex",
        alignItems: "center",
        justifyContent: wide ? "flex-start" : "center",
        gap: 8,
        overflow: "hidden",
        textAlign: "left"
      };
      return h("div", { style: shellStyle },
        h("button", {
          type: "button",
          "data-dsh-model-rotation-action": "",
          "data-active": active ? "" : undefined,
          "aria-current": active ? "page" : undefined,
          style: actionStyle,
          title: labels.trigger,
          "aria-label": labels.trigger,
          onClick: onOpen
        },
          h(RotationIcon, { size: wide ? 16 : 18 }),
          wide && h("span", { style: { minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }, labels.trigger)
        )
      );
    }

    const panelStyle = {
      boxSizing: "border-box",
      height: "100%",
      minHeight: 0,
      overflow: "auto",
      padding: "36px clamp(16px, 5vw, 64px)",
      color: "var(--dsw-alias-label-primary, #222220)",
      background: "var(--dsw-alias-bg-base, #fff)"
    };
    const inlineStyle = { boxSizing: "border-box", minWidth: 0, color: panelStyle.color };
    const contentStyle = { width: "100%", maxWidth: 900, margin: "0 auto", minWidth: 0 };
    const cardStyle = {
      boxSizing: "border-box",
      border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.12))",
      borderRadius: 14,
      background: "var(--dsw-alias-bg-base, #fff)",
      padding: "clamp(14px, 3vw, 20px)",
      marginTop: 22,
      minWidth: 0
    };
    const mutedStyle = { color: "var(--dsw-alias-label-secondary, #565652)", fontSize: 13, lineHeight: 1.55 };
    const errorStyle = { color: "var(--dshr-error)", fontSize: 13, margin: "10px 0 0" };
    const buttonStyle = {
      boxSizing: "border-box",
      minHeight: 36,
      padding: "7px 12px",
      border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.16))",
      borderRadius: 9,
      color: "var(--dsw-alias-label-primary, #222220)",
      font: "inherit",
      fontSize: 13
    };
    const iconButtonStyle = {
      ...buttonStyle,
      width: 36,
      minHeight: 36,
      padding: 0,
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: 16
    };
    const STATUS_TONE = { ready: "ok", partial: "warn", cooling: "warn", missing: "warn", unknown: "muted" };

    /** Punto de estado. Siempre con texto al lado: el color no es el único portador del estado. */
    function StatusDot({ tone }) {
      return h("span", { "data-dshr-dot": tone, "aria-hidden": "true" });
    }

    function PlanCard({ plan, heading = "h2" }) {
      const titleId = React.useId();
      return h("section", { style: cardStyle, "aria-labelledby": titleId, "data-dshr-plan": "" },
        h(heading, { id: titleId, style: { margin: 0, fontSize: 16, fontWeight: 620 } }, labels.planTitle),
        h("p", { style: { ...mutedStyle, margin: "6px 0 12px" } }, plan.summary),
        h("ol", { style: { listStyle: "none", margin: 0, padding: 0 } },
          plan.steps.map((step, index) => {
            const tone = step.kind === "primary" ? STATUS_TONE[step.status] || "muted" : plan.enabled ? STATUS_TONE[step.status] || "muted" : "muted";
            return h("li", {
              key: step.kind + routeKey(step.route) + ":" + index,
              "data-dshr-step": step.status || "unknown",
              style: { display: "flex", gap: 12, alignItems: "flex-start", padding: "10px 0", borderTop: index === 0 ? 0 : "1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.08))", minWidth: 0 }
            },
              h("span", { "data-dshr-badge": "", "aria-hidden": "true" }, String(index + 1)),
              h("div", { style: { minWidth: 0, flex: 1 } },
                h("div", { style: { display: "flex", alignItems: "center", gap: 8, minWidth: 0 } },
                  h(StatusDot, { tone }),
                  h("span", { style: { fontSize: 14, fontWeight: 550, overflowWrap: "anywhere", minWidth: 0 } }, step.label),
                  step.kind === "primary" ? h("span", { "data-dshr-tag": "" }, labels.mainModel) : null
                ),
                // La nota del principal está en presente y vale igual con la rotación pausada: no se
                // reemplaza por «Pausada», que era lo que dejaba el paso 1 sin decir nada del modelo.
                h("div", { style: { ...mutedStyle, marginTop: 2 } }, step.kind === "primary" || plan.enabled ? step.note : labels.inactive)
              )
            );
          })
        )
      );
    }

    function HopsCard({ hopsState, catalog, onRefresh, heading = "h2" }) {
      const titleId = React.useId();
      const hops = hopsState.hops || [];
      const [copyState, setCopyState] = React.useState("idle");
      React.useEffect(() => {
        if (copyState !== "copied") return undefined;
        const timer = setTimeout(() => setCopyState("idle"), 4000);
        return () => clearTimeout(timer);
      }, [copyState]);
      const onCopy = () => {
        const clipboard = typeof navigator !== "undefined" && navigator ? navigator.clipboard : null;
        copyText(hopsText(hops, catalog), clipboard).then(() => setCopyState("copied"), () => setCopyState("error"));
      };
      const copyFeedback = copyState === "copied"
        ? h("p", { role: "status", "data-dshr-copy": "ok", style: { ...mutedStyle, margin: "8px 0 0", color: "var(--dshr-ok)" } }, labels.hopsCopied)
        : copyState === "error"
          ? h("p", { role: "alert", "data-dshr-copy": "error", style: errorStyle }, labels.hopsCopyError)
          : null;
      const hopList = h("ul", { style: { margin: 0, padding: 0, listStyle: "none" } },
        hops.map((hop, index) => h("li", {
          key: hop.at + index,
          "data-dshr-hop": hop.exhausted ? "exhausted" : "moved",
          style: { display: "flex", gap: 8, alignItems: "flex-start", padding: "8px 0", borderTop: index === 0 ? 0 : "1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.08))", fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" }
        }, h(StatusDot, { tone: hop.exhausted ? "error" : "warn" }), h("span", null, describeHop(hop, catalog)))));
      let body;
      if (hopsState.status === "unavailable") body = h("p", { style: mutedStyle }, labels.hopsUnavailable);
      else if (hopsState.status === "loading" && hops.length === 0) body = h("p", { style: mutedStyle, role: "status" }, h("span", { "data-dshr-spinner": "", "aria-hidden": "true" }), labels.hopsLoading);
      // Un fallo transitorio avisa y conserva la lista: las entradas cargadas siguen visibles y
      // «Actualizar cambios» (arriba) es el reintento. Sin entradas, el aviso es toda la tarjeta.
      else if (hopsState.status === "error") body = hops.length > 0
        ? [h("p", { key: "e", role: "alert", style: errorStyle }, hopsState.error || labels.hopsError), hopList]
        : h("p", { role: "alert", style: errorStyle }, hopsState.error || labels.hopsError);
      else if (hops.length === 0) body = h("p", { style: mutedStyle }, labels.hopsEmpty);
      else body = hopList;
      return h("section", { style: cardStyle, "aria-labelledby": titleId, "data-dshr-hops": "" },
        h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 } },
          h(heading, { id: titleId, style: { margin: 0, fontSize: 16, fontWeight: 620 } }, labels.hopsTitle),
          hopsState.status === "unavailable" ? null : h("div", { style: { display: "flex", flexWrap: "wrap", gap: 8 } },
            hops.length > 0 ? h("button", { type: "button", style: buttonStyle, onClick: onCopy, "data-dshr-copy-hops": "" }, labels.hopsCopy) : null,
            h("button", { type: "button", style: buttonStyle, onClick: onRefresh, "data-dshr-hops-retry": "", disabled: hopsState.status === "loading" }, labels.hopsRefresh)
          )
        ),
        h("p", { style: { ...mutedStyle, margin: "6px 0 10px" } }, hops.length > 0 ? labels.hopsHint + " " + labels.hopsCopyHint : labels.hopsHint),
        body,
        copyFeedback
      );
    }

    /** Esperas vigentes: qué ruta, por qué y cuánto falta, con la acción para levantarlas. */
    function CooldownsCard({ cooldowns, catalog, now, busy, onReset, resetRef, heading = "h2" }) {
      const titleId = React.useId();
      const rows = cooldowns.filter((entry) => entry.until > now);
      return h("section", { style: cardStyle, "aria-labelledby": titleId, "data-dshr-cooling": "" },
        h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 } },
          h(heading, { id: titleId, style: { margin: 0, fontSize: 16, fontWeight: 620 } }, labels.coolingTitle),
          h("button", {
            type: "button",
            style: buttonStyle,
            onClick: onReset,
            disabled: busy,
            ref: resetRef,
            "data-dshr-cooling-reset": ""
          }, labels.coolingReset)
        ),
        h("p", { style: { ...mutedStyle, margin: "6px 0 10px" } }, labels.coolingHint),
        // Sin filas la tarjeta sigue en pie mientras dura el aviso: el botón no desaparece bajo el foco.
        rows.length === 0
          ? h("p", { style: mutedStyle, "data-dshr-cooling-empty": "" }, labels.coolingEmpty)
          : h("ul", { style: { margin: 0, padding: 0, listStyle: "none" } },
            rows.map((entry, index) => h("li", {
              key: cooldownKey(entry),
              "data-dshr-cooling-row": entry.code,
              // La cuenta atrás no es una región viva: se lee al mirarla y no se anuncia cada 5 s.
              title: labels.coolingUntil(formatWhen(new Date(entry.until).toISOString(), now)),
              style: { display: "flex", gap: 8, alignItems: "flex-start", padding: "8px 0", borderTop: index === 0 ? 0 : "1px solid var(--dsw-alias-border-l1, rgba(0,0,0,.08))", fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" }
            }, h(StatusDot, { tone: "warn" }), h("span", null, coolingRow(entry, catalog, now))))
          )
      );
    }

    /**
     * Cuenta atrás que solo corre con la pestaña visible: se pausa al ocultarse, refresca y reanuda
     * al volver, y al desmontar suelta el temporizador y la escucha.
     */
    function visibleTicker(delay, tick) {
      const doc = typeof document !== "undefined" && document ? document : null;
      const isVisible = () => !doc || doc.visibilityState !== "hidden";
      let timer = null;
      const stop = () => {
        if (timer !== null) {
          clearInterval(timer);
          timer = null;
        }
      };
      const start = () => {
        stop();
        if (!isVisible()) return;
        timer = setInterval(tick, delay);
      };
      const onVisibility = () => {
        if (isVisible()) tick();
        start();
      };
      if (doc && typeof doc.addEventListener === "function") doc.addEventListener("visibilitychange", onVisibility);
      start();
      return () => {
        stop();
        if (doc && typeof doc.removeEventListener === "function") doc.removeEventListener("visibilitychange", onVisibility);
      };
    }

    /**
     * Guarda sin bloquear la interfaz. El host reescribe el perfil en cada ajuste (unos segundos): mientras
     * tanto se muestra el borrador y los cambios que se suman viajan juntos, con el último valor de cada campo.
     */
    function createDraftSaver({ write, onDraft, onBusy, onSaved, onError }) {
      let draft = null;
      let running = null;
      const flush = async () => {
        onBusy(true);
        const sent = {};
        try {
          for (;;) {
            const field = Object.keys(draft).find((name) => !Object.hasOwn(sent, name) || sent[name] !== draft[name]);
            if (field === undefined) break;
            const value = draft[field];
            await write(field, value);
            sent[field] = value;
          }
          onSaved();
          return true;
        } catch (error) {
          onError(error);
          return false;
        } finally {
          draft = null;
          running = null;
          onDraft(null);
          onBusy(false);
        }
      };
      return {
        save(field, value) {
          draft = { ...draft, [field]: value };
          onDraft(draft);
          running ||= flush();
          return running;
        },
      };
    }

    /** Clave de cada fila sin su posición: al reordenar, React mueve la fila en vez de recrearla. */
    function routeRowKeys(chain) {
      const seen = new Map();
      return chain.map((route) => {
        const key = routeKey(route);
        const count = seen.get(key) || 0;
        seen.set(key, count + 1);
        return key + ":" + count;
      });
    }

    /**
     * Al cambiar el orden, cada fila se desliza desde su lugar anterior (así se ve adónde fue) y el foco
     * sigue en la flecha que se pulsó (o pasa a la otra, si esa quedó apagada en la punta de la lista).
     */
    function useRowShift(order, locked) {
      const rows = React.useRef(new Map());
      const before = React.useRef(null);
      const wanted = React.useRef(null);
      const measure = () => new Map([...rows.current].map(([key, row]) => [key, row.offsetTop - (row.parentElement ? row.parentElement.offsetTop : 0)]));
      React.useLayoutEffect(() => {
        const from = before.current;
        before.current = null;
        if (!from || typeof matchMedia !== "function" || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
        for (const [key, top] of measure()) {
          const row = rows.current.get(key);
          if (!from.has(key) || from.get(key) === top || typeof row.animate !== "function") continue;
          row.animate([{ translate: "0 " + (from.get(key) - top) + "px" }, { translate: "0 0" }], { duration: 200, easing: "cubic-bezier(.2,0,0,1)" });
        }
      }, [order]);
      React.useLayoutEffect(() => {
        if (locked || !wanted.current) return;
        const { key, direction, removedAt } = wanted.current;
        wanted.current = null;
        if (removedAt !== undefined) {
          // La fila quitada se llevó el foco: pasa a «Quitar» de la que ocupa su lugar (o de la anterior).
          const keys = order ? order.split("\n") : [];
          const next = rows.current.get(keys[Math.min(removedAt, keys.length - 1)]);
          const button = next && next.querySelector('[data-dshr-remove]:not(:disabled)');
          if (button) button.focus({ preventScroll: false });
          return;
        }
        const row = rows.current.get(key);
        const arrow = (name) => row && row.querySelector('[data-dshr-move="' + name + '"]:not(:disabled)');
        // En la punta de la lista esa flecha queda apagada: el foco pasa a la otra.
        const target = arrow(direction) || arrow(direction === "up" ? "down" : "up");
        if (target) target.focus({ preventScroll: false });
      }, [order, locked]);
      return {
        ref: (key) => (row) => { if (row) rows.current.set(key, row); else rows.current.delete(key); },
        /** Al pulsar una flecha: recuerda dónde está cada fila (se mide ahora, el panel pudo cambiar de ancho) y cuál fue. */
        beforeMove: (key, direction) => { before.current = measure(); wanted.current = { key, direction }; },
        beforeRemove: (index) => { wanted.current = { removedAt: index }; },
      };
    }

    function RotationPanel({ settingsScope, catalogStore, fallbackStore, onBack, inline = false }) {
      const settingsSnapshot = React.useSyncExternalStore(
        settingsScope.subscribe,
        settingsScope.getSnapshot,
        settingsScope.getSnapshot
      );
      const catalogState = React.useSyncExternalStore(catalogStore.subscribe, catalogStore.getSnapshot, catalogStore.getSnapshot);
      const fallbackState = React.useSyncExternalStore(fallbackStore.subscribe, fallbackStore.getSnapshot, fallbackStore.getSnapshot);
      const [selectedRoute, setSelectedRoute] = React.useState("");
      const [selectedEffort, setSelectedEffort] = React.useState("");
      const [busy, setBusy] = React.useState(false);
      const [saveError, setSaveError] = React.useState("");
      const [saveNotice, setSaveNotice] = React.useState("");
      const [resetState, setResetState] = React.useState("idle");
      const [resetNote, setResetNote] = React.useState("");
      const [now, setNow] = React.useState(() => Date.now());
      const resetRef = React.useRef(null);
      const panelRef = React.useRef(null);
      const cooldowns = Array.isArray(fallbackState.cooldowns) ? fallbackState.cooldowns : [];
      const held = cooldowns.filter((entry) => entry.until > now);
      const showCooling = held.length > 0 || resetState !== "idle";
      React.useEffect(() => catalogStore.retain(), [catalogStore]);
      React.useEffect(() => { void fallbackStore.reload(); }, [fallbackStore]);
      // La cuenta atrás solo corre con algo en espera: sin esperas no queda ningún temporizador vivo.
      React.useEffect(() => {
        if (held.length === 0) return undefined;
        setNow(Date.now());
        return visibleTicker(5000, () => setNow(Date.now()));
      }, [held.length]);
      React.useEffect(() => {
        if (resetState !== "done" && resetState !== "error") return undefined;
        const timer = setTimeout(() => {
          // Si el foco estaba en el botón que va a desaparecer con la tarjeta, pasa al panel.
          const focused = typeof document !== "undefined" && document ? document.activeElement : null;
          const leaving = resetRef.current !== null && resetRef.current === focused;
          setResetState("idle");
          setResetNote("");
          if (leaving && panelRef.current) panelRef.current.focus?.();
        }, 8000);
        return () => clearTimeout(timer);
      }, [resetState]);
      const [draft, setDraft] = React.useState(null);
      const scopeRef = React.useRef(settingsScope);
      scopeRef.current = settingsScope;
      const saverRef = React.useRef(null);
      saverRef.current ||= createDraftSaver({
        write: (field, value) => scopeRef.current.set(field, value),
        onDraft: setDraft,
        onBusy: setBusy,
        onSaved: () => setSaveNotice("Cambios guardados."),
        onError: (error) => setSaveError(error instanceof Error && error.message ? error.message : labels.saveError),
      });
      // Lo elegido se ve al instante; si el guardado falla, vuelve lo último confirmado y se dice por qué.
      const config = normalizeConfig({ ...(settingsSnapshot.value || DEFAULT_CONFIG), ...draft });
      const chain = config.chain;
      const catalog = catalogState.value;
      const readonly = settingsSnapshot.status === "ready" && settingsSnapshot.writable === false;
      const locked = readonly || (settingsSnapshot.status !== "ready" && !draft);
      const rowKeys = routeRowKeys(chain);
      const rowShift = useRowShift(rowKeys.join("\n"), locked);
      // Solo un catálogo recién cargado habilita el alta y el esfuerzo: con uno sin cargar o con
      // los últimos datos disponibles no se puede guardar bien lo que depende de él.
      const catalogReady = catalogState.status === "ready";
      const catalogStale = catalogState.status === "error" && Boolean(catalog);
      // La cadena solo se afirma vacía con ajustes y catálogo resueltos: en carga/error
      // (de cualquiera de los dos) un hueco todavía no es una respuesta.
      const chainEmptyReady = catalogReady && settingsSnapshot.status === "ready";
      const settingsFailure = settingsSnapshot.status === "unavailable" || settingsSnapshot.status === "error";
      const routable = new Set(catalog?.routableProviders || []);
      const primaryKey = catalog?.default ? routeKey(catalog.default) : null;
      const options = (catalog?.groups || [])
        .filter((group) => routable.has(group.id))
        .flatMap((group) => (group.models || []).map((model) => ({
          provider: group.id,
          model: model.id,
          providerName: group.name,
          modelName: model.name || model.id
        })))
        .filter((route) => routeKey(route) !== primaryKey);
      const routeByKey = new Map(options.map((route) => [routeKey(route), route]));
      // Niveles del modelo elegido: si no declara ninguno, el alta no ofrece el campo de esfuerzo.
      const selectedEfforts = declaredEfforts(catalog, selectedRoute ? routeByKey.get(selectedRoute) : null);
      const plan = planOf(config, catalog, cooldowns, now);

      React.useEffect(() => {
        if (!saveNotice) return undefined;
        const timer = setTimeout(() => setSaveNotice(""), 2500);
        return () => clearTimeout(timer);
      }, [saveNotice]);
      const save = (field, value) => {
        setSaveError("");
        setSaveNotice("");
        return saverRef.current.save(field, value);
      };

      async function resetCooldowns() {
        setResetState("busy");
        setResetNote("");
        const result = await fallbackStore.reset();
        setNow(Date.now());
        if (result.ok) {
          setResetState("done");
          setResetNote(result.count > 0 ? labels.coolingResetDone(result.count) : labels.coolingResetNone);
        } else {
          setResetState("error");
          setResetNote(result.unavailable ? labels.coolingResetUnavailable : labels.coolingResetError);
        }
      }

      const label = (route) => routeLabel(catalog, route);
      const lastHop = lastHopLine(fallbackState, catalog);
      const resetFeedback = resetState === "idle"
        ? null
        : h("p", {
          "data-dshr-cooling-feedback": resetState,
          role: resetState === "error" ? "alert" : "status",
          style: {
            ...mutedStyle,
            margin: "10px 0 0",
            ...(resetState === "error" ? { color: "var(--dshr-error)" } : {}),
            ...(resetState === "done" ? { color: "var(--dshr-ok)" } : {})
          }
        }, resetState === "busy"
          ? [h("span", { key: "spinner", "data-dshr-spinner": "", "aria-hidden": "true" }), labels.coolingResetBusy]
          : resetNote);

      const routeRows = chain.map((route, index) => {
        const last = index === chain.length - 1;
        const effort = effortView(catalog, route);
        const rowHead = routeRowTitle(catalog, route);
        return h("div", {
          key: rowKeys[index],
          ref: rowShift.ref(rowKeys[index]),
          "data-dshr-row": "",
          style: {
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 12,
            padding: "12px 0",
            borderTop: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))"
          }
        },
          h("span", { "data-dshr-badge": "", "aria-label": `${labels.order} ${index + 1}` }, String(index + 1)),
          h("div", { style: { minWidth: 0, flex: "1 1 180px" } },
            h("div", { style: { fontSize: 14, fontWeight: 550, overflowWrap: "anywhere" } }, rowHead.title),
            // El id completo solo cuando agrega algo: repetir la misma cadena no informa.
            rowHead.subtitle ? h("div", { style: { ...mutedStyle, marginTop: 2, overflowWrap: "anywhere" } }, rowHead.subtitle) : null
          ),
          // El esfuerzo solo se puede elegir cuando el modelo declara niveles: si no los declara, se
          // muestra lo guardado como texto y no se ofrece nada que el modelo no admita.
          effort.kind === "select" ? h("select", {
            "data-dshr-effort": "",
            value: effort.value,
            disabled: locked || !catalogReady,
            "aria-label": labels.effortAria(label(route)),
            onChange: (event) => {
              const next = replaceRoute(chain, index, route, event.currentTarget.value, catalog);
              if (next) void save("chain", next);
            },
            style: {
              boxSizing: "border-box",
              flex: "none",
              minWidth: 0,
              maxWidth: "100%",
              height: 36,
              padding: "0 8px",
              border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.16))",
              borderRadius: 9,
              color: "var(--dsw-alias-label-primary, #222220)",
              background: "var(--dsw-alias-bg-base, #fff)",
              font: "inherit",
              fontSize: 12
            }
          },
            h("option", { value: "" }, labels.effortNone),
            effort.options.map((option) => h("option", { key: option.id, value: option.id }, option.label))
          ) : effort.kind === "text" ? h("span", { "data-dshr-effort": "", style: { ...mutedStyle, flex: "none" } }, effort.text) : null,
          h("div", { style: { flex: "none", display: "flex", gap: 6, marginLeft: "auto" } },
            h("button", {
              type: "button",
              "data-dshr-move": "up",
              style: iconButtonStyle,
              disabled: locked || index === 0,
              title: index === 0 ? labels.moveUpFirst : labels.moveUp,
              "aria-label": `${labels.moveUp}: ${label(route)}`,
              onClick: () => {
                const next = [...chain];
                [next[index - 1], next[index]] = [next[index], next[index - 1]];
                rowShift.beforeMove(rowKeys[index], "up");
                void save("chain", next);
              }
            }, "↑"),
            h("button", {
              type: "button",
              "data-dshr-move": "down",
              style: iconButtonStyle,
              disabled: locked || last,
              title: last ? labels.moveDownLast : labels.moveDown,
              "aria-label": `${labels.moveDown}: ${label(route)}`,
              onClick: () => {
                const next = [...chain];
                [next[index + 1], next[index]] = [next[index], next[index + 1]];
                rowShift.beforeMove(rowKeys[index], "down");
                void save("chain", next);
              }
            }, "↓"),
            h("button", {
              type: "button",
              "data-dshr-remove": "",
              style: iconButtonStyle,
              disabled: locked,
              title: labels.remove,
              "aria-label": `${labels.remove}: ${label(route)}`,
              // Con el foco pasando a la fila siguiente, mantener Enter borraría la cadena entera.
              onKeyDown: (event) => { if (event.repeat && event.key === "Enter") event.preventDefault(); },
              onClick: (event) => {
                // La fila quitada deja su lugar a la siguiente: el segundo clic de un doble clic no es para ella.
                if (event && event.detail > 1) return;
                rowShift.beforeRemove(index);
                const next = chain.filter((_, routeIndex) => routeIndex !== index);
                void save("chain", next).then((ok) => {
                  if (ok && next.length === 0 && panelRef.current && typeof panelRef.current.focus === "function") {
                    panelRef.current.focus();
                  }
                });
              }
            }, "×")
          )
        );
      });

      const pill = pillOf(config);
      // Con el catálogo sin cargar o vencido no se afirma nada sobre las opciones disponibles.
      const notice = catalogState.status === "loading" || catalogState.status === "error" ? null : addNotice(catalog, options, chain);
      const heading = inline ? "h3" : "h2";
      return h(inline ? "div" : "main", { "data-dsh-model-rotation": "", ref: panelRef, tabIndex: -1, style: inline ? inlineStyle : panelStyle },
        h("div", { style: contentStyle },
          h("header", { style: { display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 12 } },
            h("div", { style: { maxWidth: 680, minWidth: 0, flex: "1 1 240px" } },
              h(inline ? "h2" : "h1", { style: { margin: 0, fontSize: inline ? 20 : "clamp(22px, 5vw, 26px)", lineHeight: 1.25, fontWeight: 650 } }, labels.title),
              h("p", { style: { ...mutedStyle, margin: "9px 0 0", fontSize: 14 } }, labels.intro),
              // Solo cuando el respaldo informó un cambio: sin estado no se afirma nada.
              lastHop ? h("p", { "data-dshr-last-hop": "", role: "status", style: { ...mutedStyle, margin: "10px 0 0", color: "var(--dshr-warn)" } }, lastHop) : null,
              resetFeedback
            ),
            h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 } },
              settingsSnapshot.status === "ready" ? h("span", { "data-dshr-pill": pill.tone }, pill.text) : null,
              !inline ? h("button", { type: "button", style: buttonStyle, onClick: onBack, "data-dshr-back-chat": "" }, labels.backToChat) : null
            )
          ),
          settingsSnapshot.status === "loading" && h("div", { style: { ...mutedStyle, marginTop: 20 }, role: "status" },
            h("p", null, h("span", { "data-dshr-spinner": "", "aria-hidden": "true" }), labels.settingsLoading)
          ),
          settingsFailure && h("div", { role: "alert", style: { ...errorStyle, marginTop: 20, fontSize: 14 } },
            h("p", { style: { margin: "0 0 10px" } }, typeof settingsSnapshot.error === "string" && settingsSnapshot.error ? settingsSnapshot.error : labels.settingsUnavailable),
            h("button", { type: "button", style: buttonStyle, onClick: () => settingsScope.retry(), "data-dshr-settings-retry": "" }, labels.settingsRetry)
          ),
          readonly && h("p", { role: "status", style: { ...mutedStyle, marginTop: 20 } }, labels.settingsReadonly),
          !settingsFailure && h("section", { style: cardStyle },
            h("label", { "data-dshr-toggle": "", style: { display: "flex", alignItems: "center", gap: 12, cursor: locked ? "not-allowed" : "pointer", minHeight: 44 } },
              h("input", {
                type: "checkbox",
                checked: Boolean(config.enabled),
                disabled: locked,
                onChange: (event) => void save("enabled", event.currentTarget.checked),
                style: { width: 18, height: 18, margin: 0, accentColor: "var(--cldesh-accent-solid, #1F6B42)" }
              }),
              h("span", { style: { fontSize: 15, fontWeight: 600 } }, labels.enabled)
            ),
            h("p", { style: { ...mutedStyle, margin: "2px 0 0 30px" } }, labels.enabledHint)
          ),
          !settingsFailure && h(PlanCard, { plan, heading }),
          // La espera sale del respaldo, no de los ajustes: se muestra aunque el formulario falle.
          showCooling && h(CooldownsCard, { cooldowns: held, catalog, now, busy: resetState === "busy", onReset: () => void resetCooldowns(), resetRef, heading }),
          !settingsFailure && h("section", { style: cardStyle },
            // El principal ya figura como paso 1 del plan con su etiqueta: no se repite acá.
            h("div", { style: { display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 } },
              h("div", { style: { minWidth: 0, display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" } },
                h(heading, { style: { margin: 0, fontSize: 16, fontWeight: 620 } }, labels.backups),
                h("span", { style: mutedStyle }, labels.modelCount(chain.length))
              ),
              h("button", {
                type: "button",
                style: buttonStyle,
                onClick: () => catalogStore.reload(),
                "data-dshr-catalog-retry": "",
                disabled: catalogState.status === "loading"
              }, labels.refresh)
            ),
            h("p", { style: { ...mutedStyle, margin: "6px 0 12px" } }, labels.conditions),
            catalogState.status === "loading" && !catalog && h("p", { style: mutedStyle, role: "status" }, h("span", { "data-dshr-spinner": "", "aria-hidden": "true" }), labels.loading),
            catalogState.status === "error" && (catalogStale
              ? h("p", { role: "alert", "data-dshr-catalog-stale": "", style: errorStyle }, `${labels.catalogStale} ${catalogState.error || ""}`.trim())
              : h("p", { role: "alert", style: errorStyle }, `${labels.catalogError} ${catalogState.error || ""}`.trim())),
            notice && h("p", { style: mutedStyle, "data-dshr-add-notice": "" }, notice),
            routeRows.length ? h("div", null, routeRows) : chainEmptyReady ? h("div", {
              style: {
                padding: "14px 0",
                borderTop: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.1))",
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 10,
                ...mutedStyle
              }
            },
              h("span", null, notice && notice !== labels.allAdded ? labels.emptyNoOptions : labels.empty),
              options.length === 0 ? h("button", {
                type: "button",
                style: buttonStyle,
                "data-dshr-open-providers": "",
                onClick: () => {
                  try { if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") window.dispatchEvent(new CustomEvent("dsh:open-connect", {})); } catch (_) {}
                }
              }, "Abrir Proveedores") : null) : null,
            catalog?.failures?.length > 0 && h("p", { style: { ...mutedStyle, margin: "9px 0 0" } }, labels.providerIssue),
            h("div", { "data-dshr-add": "", style: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 9, marginTop: 14 } },
              h("select", {
                value: selectedRoute,
                disabled: locked || options.length === 0 || !catalogReady,
                "aria-label": labels.addAria,
                onChange: (event) => { setSelectedRoute(event.currentTarget.value); setSelectedEffort(""); },
                style: {
                  boxSizing: "border-box",
                  flex: "1 1 220px",
                  minWidth: 0,
                  maxWidth: "100%",
                  height: 40,
                  padding: "0 10px",
                  border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.16))",
                  borderRadius: 9,
                  color: "var(--dsw-alias-label-primary, #222220)",
                  background: "var(--dsw-alias-bg-base, #fff)",
                  font: "inherit",
                  fontSize: 13
                }
              },
                h("option", { value: "" }, labels.choose),
                options.map((route) => {
                  const key = routeKey(route);
                  const alreadyAdded = chain.some((entry) => routeKey(entry) === key);
                  return h("option", { key, value: key, disabled: alreadyAdded }, `${route.providerName} / ${route.modelName}${alreadyAdded ? labels.added : ""}`);
                })
              ),
              selectedEfforts.length > 0 && h("select", {
                "data-dshr-add-effort": "",
                value: selectedEffort,
                disabled: locked || !catalogReady,
                "aria-label": labels.effortField,
                onChange: (event) => setSelectedEffort(event.currentTarget.value),
                style: {
                  boxSizing: "border-box",
                  flex: "1 1 150px",
                  minWidth: 0,
                  maxWidth: "100%",
                  height: 40,
                  padding: "0 10px",
                  border: "1px solid var(--dsw-alias-border-l2, rgba(0,0,0,.16))",
                  borderRadius: 9,
                  color: "var(--dsw-alias-label-primary, #222220)",
                  background: "var(--dsw-alias-bg-base, #fff)",
                  font: "inherit",
                  fontSize: 13
                }
              },
                h("option", { value: "" }, labels.effortNone),
                selectedEfforts.map((option) => h("option", { key: option.id, value: option.id }, option.label))
              ),
              h("button", {
                type: "button",
                style: buttonStyle,
                disabled: locked || !selectedRoute || !routeByKey.has(selectedRoute) || !catalogReady,
                onClick: () => {
                  const route = routeByKey.get(selectedRoute);
                  if (!route || chain.some((entry) => routeKey(entry) === routeKey(route))) return;
                  const next = appendRoute(chain, route, selectedEffort, catalog);
                  if (!next) return;
                  void save("chain", next).then((saved) => { if (saved) { setSelectedRoute(""); setSelectedEffort(""); } });
                }
              }, labels.add)
            ),
            busy && h("p", { role: "status", "data-dshr-saving": "", style: { ...mutedStyle, margin: "10px 0 0" } }, "Guardando…"),
            saveNotice && !saveError && h("p", { role: "status", "data-dshr-saved": "", style: { ...mutedStyle, margin: "10px 0 0", color: "var(--dshr-ok)" } }, saveNotice),
            saveError && h("p", { role: "alert", style: errorStyle }, saveError === labels.saveError ? saveError : `${labels.saveError} ${saveError}`)
          ),
          h(HopsCard, { hopsState: fallbackState, catalog, heading, onRefresh: () => fallbackStore.reload() })
        )
      );
    }

    const STYLE_ID = "dsh-model-rotation-style";
    const CSS = [
      // Tonos propios con contraste AA en los dos temas; el acento es el de dsh-cldesh-ui.
      // El botón del pie (`-action`) vive fuera del panel: también recibe los tokens.
      "[data-dsh-model-rotation-action],[data-dsh-model-rotation]{--dshr-ok:#276A40;--dshr-warn:#9A5B13;--dshr-error:#B42318;--dshr-ok-bg:rgba(39,106,64,.12);--dshr-accent-text:var(--cldesh-accent-solid,#1F6B42);--dshr-ring:var(--cldesh-focus,#1F6B42)}",
      "body[data-ds-dark-theme] [data-dsh-model-rotation-action],body[data-ds-dark-theme] [data-dsh-model-rotation]{--dshr-ok:#6BC28A;--dshr-warn:#E3A857;--dshr-error:#F08A7A;--dshr-ok-bg:rgba(107,194,138,.16);--dshr-accent-text:var(--cldesh-accent-text,#8ED6AD);--dshr-ring:var(--cldesh-focus,#62BE8A)}",
      "[data-dshr-spinner]{display:inline-block;width:15px;height:15px;background:var(--cldesh-accent-text,#1F6B42);-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards;vertical-align:-2px;margin-right:8px}",
      // Con movimiento reducido queda quieto y visible (el borde de acento marca dónde giraba).
      "@media (prefers-reduced-motion:reduce){[data-dshr-spinner]{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}}",
      "[data-dshr-pill]{flex:none;border-radius:999px;padding:5px 10px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary,#565652);background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06))}",
      "[data-dshr-pill=on]{color:var(--dshr-ok);background:var(--dshr-ok-bg)}",
      "[data-dshr-pill=warn]{color:var(--dshr-warn);background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06))}",
      "[data-dshr-badge]{flex:none;width:28px;height:28px;border-radius:8px;display:inline-flex;align-items:center;justify-content:center;background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--dsw-alias-label-secondary,#565652);font-size:12px;font-weight:600}",
      "[data-dshr-tag]{flex:none;font-size:11px;line-height:16px;padding:1px 6px;border-radius:6px;background:var(--dsw-alias-bg-layer-2,rgba(0,0,0,.06));color:var(--dsw-alias-label-secondary,#565652)}",
      "[data-dshr-dot]{flex:none;width:8px;height:8px;border-radius:50%;corner-shape:round;margin-top:6px;background:var(--dsw-alias-label-caption,#A3A39E)}",
      // «ok» (catálogo) va hueco: dice «anunciado», no «probado con una llamada». El relleno es para los
      // avisos (warn/error) y para el pausado.
      "[data-dshr-dot=ok]{background:transparent;box-shadow:inset 0 0 0 2px var(--dshr-ok)}",
      "[data-dshr-dot=warn]{background:var(--dshr-warn)}[data-dshr-dot=error]{background:var(--dshr-error)}",
      "[data-dsh-model-rotation-action]{background:transparent;color:var(--dsw-alias-label-primary,#222220)}",
      "[data-dsh-model-rotation] button{background:var(--dsw-alias-button-elevated-fill,transparent)}",
      "[data-dsh-model-rotation-action]:hover:not(:disabled),[data-dsh-model-rotation] button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06))}",
      "[data-dsh-model-rotation-action][data-active]{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.06));color:var(--dshr-accent-text)}",
      "[data-dsh-model-rotation-action]:focus-visible,[data-dsh-model-rotation] button:focus-visible,[data-dsh-model-rotation] select:focus-visible,[data-dsh-model-rotation] input:focus-visible{outline:2px solid var(--dshr-ring);outline-offset:2px}",
      "[data-dsh-model-rotation] button:not(:disabled){cursor:pointer}",
      "[data-dsh-model-rotation] button:disabled,[data-dsh-model-rotation] select:disabled{opacity:.5;cursor:not-allowed}",
      // Las flechas ↑/↓ solo se apagan cuando no hay adónde mover; en gris y sin relieve se distinguen
      // del estado habilitado sin depender del atributo. La opacidad la hereda de la regla de arriba.
      "[data-dsh-model-rotation] [data-dshr-move]:disabled{opacity:.38;color:var(--dsw-alias-label-tertiary,#868682);background:transparent;border-color:var(--dsw-alias-border-l2,rgba(127,127,127,.22));cursor:not-allowed}",
      "[data-dsh-model-rotation] [data-dshr-move]:disabled:hover{background:transparent}",
      // Toques de 44 px en pantallas táctiles o angostas.
      // `!important`: los botones llevan `minHeight` en línea, que si no le gana a la hoja.
      "@media (pointer:coarse),(max-width:760px){[data-dsh-model-rotation-action],[data-dsh-model-rotation] button,[data-dsh-model-rotation] select{min-height:44px !important}[data-dsh-model-rotation] [data-dshr-row] button{width:44px !important}}",
      // Entrada suave MOTION 2: el panel aparece con desvanecimiento de 150 ms.
      "[data-dsh-model-rotation]{transition:opacity 150ms cubic-bezier(0.2,0,0,1),transform 150ms cubic-bezier(0.2,0,0,1)}",
      "[data-dsh-model-rotation]{@starting-style{opacity:0;transform:translateY(4px)}}",
      "[data-dsh-model-rotation] button:active,[data-dsh-model-rotation-action]:active{transform:translateY(1px)}",
      "@media (prefers-reduced-motion: reduce){[data-dsh-model-rotation]{transition:none;transform:none}}",
      "@media (prefers-reduced-motion: reduce){[data-dsh-model-rotation] button:active,[data-dsh-model-rotation-action]:active{transform:none}}"
    ].join("");
    function ensureStyle() {
      if (typeof document === "undefined" || !document || !document.head) return;
      if (document.getElementById && document.getElementById(STYLE_ID)) return;
      const tag = document.createElement("style");
      tag.id = STYLE_ID;
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    // `Date` no admite una marca mayor: `new Date(until).toISOString()` lanza y se llevaría el panel.
    const MAX_TIME = 8640000000000000;
    /** Ausencia explícita del endpoint/servicio: solo esto se muestra como «no disponible». */
    function isExplicitUnavailable(code) {
      return code === "unavailable" || code === "not_found";
    }

    /**
     * Estado del catálogo tras un error: conserva el valor previo (los últimos datos disponibles)
     * en vez de borrarlo. Sin valor previo no se inventa ninguno.
     */
    function catalogErrorState(previous, errorMessage) {
      return { status: "error", value: previous && previous.value ? previous.value : null, error: errorMessage };
    }

    /** Solo forma válida del cable: ids, códigos de espera conocidos y vencimiento entero. */
    function sanitizeCooldowns(items) {
      const out = [];
      for (const entry of items.slice(0, 256)) {
        if (!entry || typeof entry.provider !== "string" || !entry.provider) continue;
        if (typeof entry.model !== "string" || !entry.model) continue;
        if (entry.code !== "QUOTA" && entry.code !== "RATE_LIMIT") continue;
        if (!Number.isSafeInteger(entry.until) || entry.until <= 0 || entry.until > MAX_TIME) continue;
        out.push({
          provider: entry.provider,
          model: entry.model,
          ...(typeof entry.reasoningEffort === "string" && entry.reasoningEffort ? { reasoningEffort: entry.reasoningEffort } : {}),
          code: entry.code,
          until: entry.until
        });
      }
      return out;
    }

    /**
     * Estado del respaldo (`dsh-providers/fallback/status`): cambios recientes y rutas en espera. Solo
     * se piden al abrir o con el botón; reactivar es la acción explícita de la persona.
     */
    function createFallbackStore(getService) {
      const store = makeStore(EMPTY_FALLBACK);
      let pending = null;
      let disposed = false;
      // Última consulta empezada: una respuesta vieja no puede reponer lo que un reinicio ya levantó.
      let revision = 0;
      store.dispose = () => { disposed = true; };
      const rpcOf = () => {
        try {
          const connection = getService("connection");
          const rpc = connection && connection.rpc;
          return rpc && typeof rpc.call === "function" ? rpc : null;
        } catch (_) {
          return null;
        }
      };
      const snapshotOf = (value, previous) => ({
        status: "ready",
        hops: Array.isArray(value.hops) ? value.hops.slice(0, 20) : previous.hops || [],
        // Una instalación vieja no manda el campo: `null` es «no se sabe» y el panel no lo inventa.
        cooldowns: Array.isArray(value.cooldowns) ? sanitizeCooldowns(value.cooldowns) : null,
        error: null,
      });
      const load = async (token) => {
        if (disposed || token !== revision) return;
        const rpc = rpcOf();
        if (disposed || token !== revision) return;
        if (!rpc) {
          store.set({ ...store.getSnapshot(), status: "unavailable", error: null });
          return;
        }
        store.set({ ...store.getSnapshot(), status: "loading" });
        try {
          const response = await rpc.call("/api", STATUS_ENDPOINT, {});
          // Una consulta empezada antes del reinicio trae el estado viejo: no se publica.
          if (disposed || token !== revision) return;
          if (response && response.ok === true && response.value && Array.isArray(response.value.hops)) {
            store.set(snapshotOf(response.value, store.getSnapshot()));
            return;
          }
          const code = response && response.error && response.error.code;
          // Un fallo transitorio no borra las entradas válidas ya cargadas: el panel las conserva
          // y ofrece «Actualizar cambios» para reintentar. Solo la ausencia explícita es «no disponible».
          if (isExplicitUnavailable(code)) store.set({ ...store.getSnapshot(), status: "unavailable", error: null });
          else store.set({ ...store.getSnapshot(), status: "error", error: labels.hopsError });
        } catch (_) {
          if (!disposed && token === revision) store.set({ ...store.getSnapshot(), status: "error", error: labels.hopsError });
        }
      };
      store.reload = () => {
        if (disposed) return Promise.resolve();
        // La marca se toma al pedirla, no al empezar: si el reinicio entra antes, esta consulta queda vieja.
        if (pending === null) {
          const token = ++revision;
          pending = Promise.resolve().then(() => load(token)).finally(() => { pending = null; });
        }
        return pending;
      };
      // El reinicio invalida la consulta en vuelo. Si falla, esa consulta ya no publica su respuesta y
      // el panel quedaba en «Cargando cambios…» para siempre. Esperar a la anterior y relanzar.
      const recoverStuckLoad = async () => {
        if (disposed || store.getSnapshot().status !== "loading") return;
        try { await pending; } catch (_) { /* el fallo de la consulta vieja ya no importa */ }
        if (!disposed && store.getSnapshot().status === "loading") await store.reload();
      };
      /** Levanta las esperas. Devuelve `{ ok, count }` o el motivo del fallo, sin lanzar. */
      store.reset = async () => {
        if (disposed) return { ok: false, unavailable: true };
        const rpc = rpcOf();
        if (!rpc) return { ok: false, unavailable: true };
        const before = store.getSnapshot().cooldowns || [];
        const token = ++revision;
        let response;
        try {
          response = await rpc.call("/api", RESET_ENDPOINT, {});
        } catch (_) {
          await recoverStuckLoad();
          return { ok: false, unavailable: false };
        }
        if (disposed) return { ok: false, unavailable: true };
        if (!(response && response.ok === true)) {
          await recoverStuckLoad();
          return { ok: false, unavailable: isExplicitUnavailable(response && response.error && response.error.code) };
        }
        // Una consulta empezada después manda: su respuesta ya refleja el reinicio, y no se pisa.
        if (token === revision && response.value) store.set(snapshotOf(response.value, store.getSnapshot()));
        // Cuenta lo que dejó de estar en espera usando el estado que devolvió el reinicio: si otra
        // consulta avanzó `revision`, el snapshot actual todavía tiene las esperas viejas y daba 0.
        const after = response.value && Array.isArray(response.value.cooldowns) ? sanitizeCooldowns(response.value.cooldowns) : (store.getSnapshot().cooldowns || []);
        const kept = new Set(after.map(cooldownKey));
        return { ok: true, count: before.filter((entry) => !kept.has(cooldownKey(entry))).length };
      };
      return store;
    }

    function apply(ctx) {
      ensureStyle();
      const getService = (name) => {
        try {
          return typeof ctx.get === "function" ? ctx.get(name) : ctx[name];
        } catch (_) {
          return undefined;
        }
      };
      const settingsScope = createSettingsScope(getService);
      settingsScope.ensure();
      const fallbackStore = createFallbackStore(getService);
      const catalogState = makeStore(EMPTY_CATALOG);
      let catalogGeneration = 0;
      let catalogViews = 0;
      let catalogDisposed = false;
      // Consulta en vuelo y recarga pendiente: una ráfaga de eventos no abre una llamada por evento.
      let catalogPending = null;
      let catalogQueued = false;
      const reloadCatalog = (force) => {
        if (catalogDisposed || catalogViews === 0) return Promise.resolve();
        if (!force && catalogPending) {
          catalogQueued = true;
          return catalogPending;
        }
        // Una reapertura o un reinicio reemplazan la consulta anterior: su respuesta ya no sirve.
        if (force) catalogQueued = false;
        const generation = ++catalogGeneration;
        const token = { generation };
        catalogPending = token;
        catalogState.set({ status: "loading", value: catalogState.getSnapshot().value, error: null });
        return (async () => {
          try {
            // 0.3: el catálogo vive en el namespace `models` del controlador de ajustes (guía models-remote).
            const response = await ctx.remote.models.catalog();
            if (generation !== catalogGeneration) return;
            if (!response || response.ok !== true) {
              const failure = response && response.error;
              catalogState.set(catalogErrorState(catalogState.getSnapshot(), (failure && (failure.message || failure.code)) || "Error"));
              return;
            }
            catalogState.set({ status: "ready", value: response.value, error: null });
          } catch (error) {
            if (generation === catalogGeneration) catalogState.set(catalogErrorState(catalogState.getSnapshot(), error instanceof Error ? error.message : String(error)));
          } finally {
            if (catalogPending === token) catalogPending = null;
            if (catalogQueued) {
              catalogQueued = false;
              if (!catalogDisposed && catalogViews > 0) void reloadCatalog();
            }
          }
        })();
      };
      catalogState.reload = reloadCatalog;
      catalogState.retain = () => {
        if (catalogDisposed) return () => {};
        if (++catalogViews === 1) void reloadCatalog(true);
        let retained = true;
        return () => {
          if (!retained) return;
          retained = false;
          if (--catalogViews === 0) {
            catalogGeneration++;
            catalogQueued = false;
          }
        };
      };
      // Los eventos remotos y del host devuelven su cancelador: al desmontar no queda ninguna escucha.
      const subscriptions = [];
      const listen = (register) => {
        try {
          const dispose = register();
          if (typeof dispose === "function") subscriptions.push(dispose);
        } catch (_) {}
      };
      listen(() => (typeof ctx.on === "function" ? ctx.on("connection/reset", () => void reloadCatalog()) : null));
      const listenRemote = (event, handler) => listen(() => {
        const remote = ctx.remote;
        return remote && typeof remote.$on === "function" ? remote.$on(event, handler) : null;
      });
      listenRemote("llm/adapters-updated", () => void reloadCatalog());
      listenRemote("settings/document-updated", () => void reloadCatalog());
      listenRemote("credentials/reference-updated", () => void reloadCatalog());
      if (typeof ctx.effect === "function") ctx.effect(() => () => {
        for (const dispose of subscriptions.splice(0)) {
          try { dispose(); } catch (_) {}
        }
        catalogDisposed = true;
        catalogGeneration++;
        catalogQueued = false;
        settingsScope.dispose();
        fallbackStore.dispose();
      }, "model-rotation: stores");
      const panelProps = { settingsScope, catalogStore: catalogState, fallbackStore };

      ctx.slots.inject("sidebar.footer.action", () => ctx.slots.register({
        name: "sidebar.footer.action",
        id: "model-rotation-action",
        order: 30,
        inject: () => ({
          onOpen: () => ctx.layout.selectPanel(PANEL_ID),
          panelInfo: ctx.layout.panelInfo
        })
      }, RotationFooterAction));
      ctx.slots.inject("main", () => ctx.slots.register({
        name: "main",
        key: PANEL_ID
      }, () => h(RotationPanel, { ...panelProps, onBack: () => ctx.layout.selectPanel(null) })));
      ctx.slots.inject("settings.section", () => ctx.slots.register({
        name: "settings.section",
        id: PANEL_ID,
        order: 14,
        label: () => "Rotación"
      }, () => h(RotationPanel, { ...panelProps, inline: true })));
    }

    // `settingsScope` ya no existe en 0.2.x: exigirlo dejaba el complemento esperando para siempre
    // («pending (waiting for service: settingsScope)»). Los formularios se buscan con `ctx.get`.
    const inject = ["layout", "remote", "remote.models", "slots"];
    exports.apply = apply;
    exports.inject = inject;
    exports.__test = {
      createDraftSaver,
      routeRowKeys,
      useRowShift, planOf, describeHop, hopsText, copyText, pillOf, addNotice, codeLabel, codeShort, createSettingsScope, createFallbackStore, normalizeConfig, formatWhen, labels, CSS, FALLBACK_ENTRY, effortText, declaredEfforts, parseEffortInput, routeWithEffort, appendRoute, replaceRoute, effortView, lastHopLine, routeRowTitle, PlanCard, CooldownsCard, HopsCard, isExplicitUnavailable, catalogErrorState, STATUS_TONE, EFFORT_TEXTS, remainingText, coolingIndex, coolingRow, sanitizeCooldowns, RESET_ENDPOINT, EMPTY_FALLBACK, visibleTicker };
    return module.exports;
  }
});
