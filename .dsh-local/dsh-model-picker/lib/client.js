window.__ModuleLoader__.load({
  id: "dsh-model-picker",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    const React = require("react");
    const ReactDOM = require("react-dom");
    const h = React.createElement;

    const PLUGIN = "dsh-model-picker";
    const SLOT = "conversation.input.model";
    const PRIORITY = -20;
    const SEP = "\u0000";
    const RECENTS_MAX = 8;
    const RENDER_LIMIT = 300;
    const PAGE_STEP = 8;
    const META_CHUNK = 500;
    const ACCOUNTS_TTL_MS = 5000;
    /** Tope por consulta de cuentas: sin él una ruta colgada dejaba la carga en vuelo para siempre. */
    const ACCOUNTS_DEADLINE_MS = 15000;
    // Arrancar el servidor del CLI y releer su catálogo puede tardar; el botón espera esto como mucho.
    const REFRESH_DEADLINE_MS = 30000;
    // Un clic a la vez por selector en «Actualizar catálogo». No es estado de React a propósito: el
    // arnés de las pruebas comparte los cursores de hooks entre componentes y un hook más desalinea
    // el foco. La clave es el id del selector: con dos montados, el de al lado no debe quedar mudo.
    const REFRESH_IN_FLIGHT = new Set();
    const CODEX_PROVIDER = "openai-codex";
    const PREFS_NAMESPACE = "model-picker";
    const CODEX_NAMESPACE = "codex-subscription";
    const ALLOW_NAMESPACE = "subagent-model-selection";
    const SPEED_FIELD = "speedMode";
    const LOCAL_KEY = "dsh-model-picker:prefs";
    const OPEN_EVENT = "dsh:open-model-picker";
    const CONNECT_EVENT = "dsh:open-connect";
    const NEW_MODELS_EVENT = "dsh:open-new-models";
    const MODELS_CHANGED_EVENT = "dsh:models-changed";
    /** Sus modelos se releen con su propia ruta; no tiene lista con clave. */
    const OPENCODE_PROVIDER = "opencode-free";
    const COMMAND_NAME = "models";
    const META_ENDPOINT = "dsh-providers/models/meta";
    const ACCOUNTS_ENDPOINT = "dsh-providers/accounts/status";

    const VIEW_FAVORITES = "favorites";
    const VIEW_RECENTS = "recents";
    const VIEW_ALL = "all";
    const VIEW_SUBSCRIPTION = "subscription";
    const PROVIDER_VIEW = "provider:";

    const labels = {
      triggerLoading: "Cargando modelos…",
      triggerFallback: "Elegir modelo",
      triggerAria: (model) => "Elegir modelo, actual: " + model,
      triggerAriaWarn: (model) => "Elegir modelo, actual: " + model + ", no disponible; elige otro",
      triggerUnavailable: "no disponible",
      unroutable: "El modelo actual no está disponible; elige otro.",
      dialog: "Selector de modelo",
      search: "Buscar modelo, id o proveedor…",
      searchAria: "Buscar modelos",
      rail: "Vistas y proveedores",
      railProviders: "Proveedores",
      favorites: "★ Favoritos",
      recents: "Recientes",
      all: "Todos",
      subscriptionRail: "Agentes",
      subscriptionTitle: "Agentes · como subagentes",
      subscriptionNote: "Usan su propio ejecutor y conexión. Elegir un modelo del chat no autoriza su uso como subagente; gestiona las rutas exactas en Subagentes.",
      models: "Modelos",
      reasoning: "razonamiento",
      vision: "visión",
      free: "Gratis",
      subscription: "Suscripción",
      hiddenBadge: "oculto",
      favAdd: "Añadir a favoritos",
      favRemove: "Quitar de favoritos",
      configure: (name) => "Configurar " + name,
      current: "Modelo actual",
      loading: "Cargando modelos…",
      noResults: (q) => "Sin resultados para “" + q + "”.",
      noModels: "No hay modelos disponibles.",
      loadFailed: "No se pudo cargar el catálogo.",
      noFavorites: "Aún no hay favoritos. Pulsa ☆ o Ctrl+F sobre un modelo.",
      noRecents: "Aún no hay modelos recientes.",
      clearSearch: "Limpiar búsqueda",
      showAllModels: "Ver todos los modelos",
      retry: "Reintentar",
      failure: (name, message) => name + ": no se pudo cargar el catálogo (" + message + ")",
      error: (message) => "Error: " + message,
      selectFailed: "No se pudo cambiar el modelo.",
      closePanel: "Cerrar el selector",
      effort: "Razonamiento",
      effortDefault: "Predeterminado",
      configEffort: "Razonamiento predeterminado",
      configEffortOther: "Usar con razonamiento",
      configFavorite: "Favorito",
      configHide: "Ocultar del selector",
      configAllow: "Permitir como subagente",
      configFast: "Modo rápido",
      allowUnavailable: "El ajuste de subagentes no está disponible en este host.",
      allowReadonly: "Los ajustes son de solo lectura en esta conexión.",
      allowLoading: "Cargando ajustes de subagentes…",
      allowSaving: "Guardando…",
      contextDetail: (value) => "Contexto " + value,
      outputDetail: (value) => "Salida máx. " + value,
      priceDetail: (value) => "Precio " + value,
      noPrice: "Sin precio",
      fast: "Rápido",
      fastAria: "Modo rápido",
      showMore: (n) => "Mostrar más (" + n + " restantes)",
      connect: "+ Conectar proveedor",
      refresh: "Actualizar catálogo",
      refreshing: "Actualizando catálogo…",
      refreshFailed: "No se pudo actualizar el catálogo. Vuelve a intentarlo.",
      refreshDone: (n) => "Catálogo actualizado · " + n + (n === 1 ? " modelo" : " modelos"),
      refreshPartial: "Catálogo leído; OpenCode no respondió. Se muestran los modelos conocidos.",
      refreshPlain: "Catálogo actualizado",
      showHidden: "Mostrar ocultos",
      connectAccount: "Conectar",
      reconnectAccount: "Reconectar",
      manageAccount: "Gestionar",
      stateConnected: "Conectado",
      stateDisconnected: "Desconectado",
      stateError: "Error",
      stateChecking: "Comprobando…",
      stateUnknown: "Estado no disponible",
      commandDescription: "Abrir el selector de modelos (favoritos, proveedores y configuración)",
      hints: "↑↓ navegar · Alt+↑↓ prioridad · Inicio/Fin primero o último · Enter elegir · Ctrl+F ★ · Ctrl+H ocultar · clic derecho o Mayús+F10 opciones · Tab controles · Esc cerrar",
      // En el pie solo caben las tres teclas que se usan a cada rato; el resto vive en «Atajos».
      hintsShort: "↑↓ mover · Enter elegir · Esc cerrar",
      shortcuts: "Atajos",
      // Texto corto de credencial para el encabezado del proveedor; el detalle va en el `title`.
      connConfigured: "Con credencial",
      connMissing: "Sin credencial",
      connUnknown: "Sin verificar",
      prioUp: "Subir prioridad (Alt+↑)",
      prioDown: "Bajar prioridad (Alt+↓)",
      prioTop: "Prioridad #1",
      quickHide: "Quitar modelo del selector (Ctrl+H)",
      quickRestore: "Restaurar modelo al selector (Ctrl+H)",
      keepOnlyFavs: "Dejar solo ★",
      keepOnlyFavsTitle: "Ocultar todos los modelos de este proveedor excepto tus favoritos (★)",
      pinProvider: "Fijar proveedor arriba",
      unpinProvider: "Desfijar proveedor",
      hideProvider: "Ocultar proveedor",
      restoreProvider: "Restaurar proveedor",
      restoreAllHidden: "Restaurar todos",
      hideMatching: (q) => "Ocultar coincidencias de “" + q + "” (salvo ★)",
      capAll: "Todos",
      capPriority: "★ Prioritarios",
      capReasoning: "Razonamiento",
      capVision: "Visión",
      capFree: "Gratis",
      capLongCtx: "≥200K",
      capSubagent: "Subagente ✓",
      aliasLabel: "Alias personalizado",
      aliasPlaceholder: "Ej. Mi modelo principal…",
      prioritizeInGroupsLabel: "Priorizar ★ dentro de cada proveedor"
    };

    const CAPABILITY_FILTERS = Object.freeze([
      Object.freeze({ id: "all", label: labels.capAll }),
      Object.freeze({ id: "priority", label: labels.capPriority }),
      Object.freeze({ id: "reasoning", label: labels.capReasoning }),
      Object.freeze({ id: "vision", label: labels.capVision }),
      Object.freeze({ id: "free", label: labels.capFree }),
      Object.freeze({ id: "longContext", label: labels.capLongCtx }),
      Object.freeze({ id: "subagent", label: labels.capSubagent })
    ]);

    function keyOf(provider, model) {
      return String(provider) + SEP + String(model);
    }

    function splitKey(key) {
      if (typeof key !== "string") return null;
      const at = key.indexOf(SEP);
      return at <= 0 ? null : { provider: key.slice(0, at), model: key.slice(at + 1) };
    }

    function sanitizeKeys(value) {
      if (!Array.isArray(value)) return [];
      const seen = new Set();
      const out = [];
      for (const entry of value) {
        if (typeof entry !== "string" || splitKey(entry) === null || seen.has(entry)) continue;
        seen.add(entry);
        out.push(entry);
      }
      return out;
    }

    function openQuery(request) {
      const value = (key, max) => {
        const raw = request && typeof request === "object" ? request[key] : undefined;
        if (typeof raw !== "string") return "";
        const text = raw.trim();
        return text && text.length <= max && !/[\x00-\x1f\x7f]/u.test(text) ? text : "";
      };
      return value("model", 256) || value("provider", 128);
    }

    // Con un catálogo de miles de modelos, plegar y compactar el mismo texto en cada pasada (lista, riel y
    // cada tecla) costaba más que buscar. Son funciones puras: el resultado se reusa.
    const FOLD_CACHE_MAX = 16384;
    const FOLD_CACHE_KEY_MAX = 512;
    const COMPACT_CACHE_MAX = 16384;
    const foldCache = new Map();
    const compactCache = new Map();
    const wordCache = new Map();
    const searchStats = { folds: 0, compactions: 0 };

    /** Al llegar al tope se sueltan las entradas más viejas: la búsqueda sigue acertando las recientes. */
    function pruneCache(cache) {
      let dropped = 0;
      const half = Math.floor(cache.size / 2);
      for (const key of cache.keys()) {
        cache.delete(key);
        dropped += 1;
        if (dropped >= half) break;
      }
    }

    function foldText(text) {
      searchStats.folds += 1;
      return text.toLowerCase().normalize("NFD").replace(/\p{M}+/gu, "");
    }

    /** Minúsculas y sin acentos: «rotacion» encuentra «Rotación». */
    function foldSearch(text) {
      const value = String(text == null ? "" : text);
      if (value === "") return "";
      if (value.length > FOLD_CACHE_KEY_MAX) return foldText(value);
      const cached = foldCache.get(value);
      if (cached !== undefined) return cached;
      const folded = foldText(value);
      if (foldCache.size >= FOLD_CACHE_MAX) pruneCache(foldCache);
      foldCache.set(value, folded);
      return folded;
    }

    function tokensOf(query) {
      return foldSearch(query).trim().split(/\s+/).filter(Boolean);
    }

    function haystack(parts) {
      return parts.map((part) => foldSearch(part)).join("\u0001");
    }

    /** Sin separadores: «gpt56» encuentra «gpt-5.6», «sonnet45» encuentra «Sonnet 4.5». */
    function compactText(text) {
      searchStats.compactions += 1;
      return text.replace(/[^\p{L}\p{N}]+/gu, "");
    }

    /** Partes compactas de un texto ya plegado: se calculan una vez por texto, no una vez por pasada. */
    function compactPartsOf(hay) {
      const cached = compactCache.get(hay);
      if (cached !== undefined) return cached;
      const parts = hay.split("\u0001").map(compactText).filter(Boolean);
      if (compactCache.size >= COMPACT_CACHE_MAX) pruneCache(compactCache);
      compactCache.set(hay, parts);
      return parts;
    }

    /** La palabra consultada se compacta igual para todos los modelos: una vez por palabra. */
    function compactWord(word) {
      const cached = wordCache.get(word);
      if (cached !== undefined) return cached;
      const value = compactText(word);
      if (wordCache.size >= COMPACT_CACHE_MAX) pruneCache(wordCache);
      wordCache.set(word, value);
      return value;
    }

    // Índice por modelo en un WeakMap: muere con el catálogo y evita volver a plegar y compactar las mismas
    // partes en cada pasada (la lista y el riel son dos barridos completos por tecla).
    const modelIndexCache = new WeakMap();
    function indexOfModel(group, model) {
      const cached = modelIndexCache.get(model);
      if (cached !== undefined && cached.groupId === group.id) return cached;
      const hay = haystack([group.id, group.name, model.id, model.name]);
      const index = Object.freeze({ groupId: group.id, hay, compact: compactPartsOf(hay) });
      modelIndexCache.set(model, index);
      return index;
    }

    /**
     * Una palabra coincide si aparece tal cual en alguna parte, sin separadores, o (con 3 letras o más)
     * como subsecuencia ajustada de una de las partes. Todas las palabras tienen que coincidir.
     */
    function hayMatches(hay, compactParts, tokens) {
      for (const token of tokens) {
        if (hay.includes(token)) continue;
        const compactToken = compactWord(token);
        if (compactToken === "") return false;
        let found = false;
        for (const part of compactParts) {
          if (part.includes(compactToken) || (compactToken.length >= 3 && tightSubsequence(part, compactToken))) {
            found = true;
            break;
          }
        }
        if (!found) return false;
      }
      return true;
    }

    /** Igual que `matchesTokens`, sobre un índice ya calculado y con el alias de la persona aparte. */
    function indexMatches(index, alias, tokens) {
      if (tokens.length === 0) return true;
      const extra = alias === "" || alias === undefined ? "" : foldSearch(alias);
      if (extra === "") return hayMatches(index.hay, index.compact, tokens);
      const hay = index.hay + "\u0001" + extra;
      return hayMatches(hay, compactPartsOf(hay), tokens);
    }

    /**
     * Subsecuencia ajustada dentro de una sola parte: las letras de la consulta en orden, sin que el tramo
     * se estire más del doble (así «mdl» encuentra «model» pero no letras sueltas de un nombre largo).
     */
    function tightSubsequence(part, token) {
      const first = part.indexOf(token[0]);
      if (first < 0) return false;
      const limit = token.length * 2 + 1;
      for (let start = first; start >= 0 && start < part.length; start = part.indexOf(token[0], start + 1)) {
        let j = 1;
        let i = start + 1;
        while (j < token.length && i < part.length && i - start < limit) {
          if (part[i] === token[j]) j++;
          i++;
        }
        if (j === token.length) return true;
      }
      return false;
    }

    /** Todas las palabras de la consulta tienen que coincidir con alguna parte del texto. */
    function matchesTokens(parts, tokens) {
      if (tokens.length === 0) return true;
      const hay = haystack(parts);
      return hayMatches(hay, compactPartsOf(hay), tokens);
    }

    /**
     * Tramos del nombre que coinciden con la consulta (para resaltarlos). Solo coincidencias literales:
     * una subsecuencia difusa resaltada letra por letra se lee peor que sin resaltar.
     */
    function highlightRanges(text, tokens) {
      const lower = String(text == null ? "" : text).toLowerCase();
      const ranges = [];
      for (const token of tokens || []) {
        if (!token || token[0] === "@" || token[0] === "#" || token[0] === ">") continue;
        let at = lower.indexOf(token);
        while (at >= 0) {
          ranges.push([at, at + token.length]);
          at = lower.indexOf(token, at + token.length);
        }
      }
      ranges.sort((a, b) => a[0] - b[0]);
      const merged = [];
      for (const range of ranges) {
        const last = merged[merged.length - 1];
        if (last && range[0] <= last[1]) last[1] = Math.max(last[1], range[1]);
        else merged.push(range.slice());
      }
      return merged;
    }

    function highlighted(text, tokens) {
      const value = String(text == null ? "" : text);
      const ranges = highlightRanges(value, tokens);
      if (ranges.length === 0) return value;
      const out = [];
      let last = 0;
      ranges.forEach(([from, to], index) => {
        if (from > last) out.push(value.slice(last, from));
        out.push(h("mark", { key: index, className: "dmp-hit" }, value.slice(from, to)));
        last = to;
      });
      if (last < value.length) out.push(value.slice(last));
      return out;
    }

    const EMPTY_SET = Object.freeze(new Set());
    function allHiddenSet(hidden) {
      if (!Array.isArray(hidden) || hidden.length === 0) return EMPTY_SET;
      return memoSanitized("hiddenSet", (value) => new Set(sanitizeKeys(value)), hidden);
    }

    function hiddenSetOf(options) {
      return options && options.showHidden ? EMPTY_SET : allHiddenSet(options && options.hidden);
    }

    function providerOfView(view) {
      return typeof view === "string" && view.startsWith(PROVIDER_VIEW) ? view.slice(PROVIDER_VIEW.length) : null;
    }

    /** Resolve the active view from `view` (rail id) or the legacy `provider` filter. */
    function viewOf(options) {
      const opts = options || {};
      if (typeof opts.view === "string" && opts.view !== "") return opts.view;
      if (opts.provider !== undefined && opts.provider !== null && opts.provider !== "" && opts.provider !== "*") return PROVIDER_VIEW + opts.provider;
      return VIEW_ALL;
    }

    function sanitizeStringList(value) {
      if (!Array.isArray(value)) return [];
      const seen = new Set();
      const out = [];
      for (const entry of value) {
        if (typeof entry !== "string") continue;
        const trimmed = entry.trim();
        if (!trimmed || seen.has(trimmed)) continue;
        seen.add(trimmed);
        out.push(trimmed);
      }
      return out;
    }

    // Las preferencias llegan como el mismo objeto en cada render (store); sanearlas una vez por objeto en
    // lugar de una vez por fila. Los resultados se congelan: nadie los modifica.
    const sanitizedCache = new WeakMap();
    function memoSanitized(kind, fn, value) {
      if (!value || typeof value !== "object") return fn(value);
      let byKind = sanitizedCache.get(value);
      if (!byKind) {
        byKind = new Map();
        sanitizedCache.set(value, byKind);
      }
      if (!byKind.has(kind)) byKind.set(kind, Object.freeze(fn(value)));
      return byKind.get(kind);
    }
    function favoriteRanks(favorites) {
      return memoSanitized("ranks", (value) => new Map(sanitizeKeys(value).map((key, index) => [key, index])), favorites);
    }

    function sanitizeStringMap(value) {
      if (!value || typeof value !== "object" || Array.isArray(value)) return {};
      const out = {};
      for (const k of Object.keys(value)) {
        if (splitKey(k) === null) continue;
        const v = value[k];
        if (typeof v === "string" && v.trim() !== "") out[k] = v.trim();
      }
      return out;
    }

    /**
     * Parse OpenCode / Hermes query syntax:
     * - `@provider` narrows provider match
     * - `#reason` / `#razonamiento`, `#vision`, `#free` / `#gratis`, `#fav` / `#prio`, `#subagent`
     * - `>200k` / `>1m` sets minimum context window
     * - plain tokens match provider/model/name/alias
     */
    function parseQueryFilters(query) {
      const rawTokens = tokensOf(query);
      const textTokens = [];
      const tags = new Set();
      let atProvider = null;
      let minContext = 0;
      for (const tok of rawTokens) {
        if (tok.startsWith("@") && tok.length > 1) {
          atProvider = tok.slice(1);
        } else if (tok === "#reason" || tok === "#reasoning" || tok === "#razonamiento") {
          tags.add("reasoning");
        } else if (tok === "#vision" || tok === "#image" || tok === "#visión") {
          tags.add("vision");
        } else if (tok === "#free" || tok === "#gratis") {
          tags.add("free");
        } else if (tok === "#fav" || tok === "#prio" || tok === "#priority") {
          tags.add("priority");
        } else if (tok === "#subagent" || tok === "#subagente") {
          tags.add("subagent");
        } else if (/^>(\d+(?:\.\d+)?)(k|m)?$/i.test(tok)) {
          const m = /^>(\d+(?:\.\d+)?)(k|m)?$/i.exec(tok);
          const num = Number(m[1]);
          const unit = (m[2] || "").toLowerCase();
          minContext = Math.max(minContext, unit === "m" ? num * 1000000 : unit === "k" ? num * 1000 : num);
        } else {
          textTokens.push(tok);
        }
      }
      return { rawTokens, textTokens, tags, atProvider, minContext };
    }

    function rowSatisfiesCapability(row, capFilter, parsedQuery, context) {
      const ctx = context || {};
      const favoritesSet = ctx.favoritesSet || new Set();
      const allowedRoutes = ctx.allowedRoutes || [];
      const meta = ctx.metaState ? metaFor(ctx.metaState, row) : null;
      const activeCaps = new Set(parsedQuery ? parsedQuery.tags : []);
      if (capFilter && capFilter !== "all") activeCaps.add(capFilter);

      if (parsedQuery && parsedQuery.atProvider) {
        const pHay = haystack([row.provider, row.providerName]);
        if (!pHay.includes(parsedQuery.atProvider)) return false;
      }
      if (parsedQuery && parsedQuery.minContext > 0) {
        const cw = meta && typeof meta.contextWindow === "number" ? meta.contextWindow : 0;
        if (cw < parsedQuery.minContext) return false;
      }
      for (const cap of activeCaps) {
        if (cap === "priority" && !favoritesSet.has(row.key)) return false;
        if (cap === "reasoning" && !(row.hasReasoning || (meta && meta.reasoning === true))) return false;
        if (cap === "vision" && !(meta && Array.isArray(meta.input) && meta.input.includes("image"))) return false;
        if (cap === "free") {
          const isFree = !!meta && meta.free === true;
          if (!isFree) return false;
        }
        if (cap === "longContext") {
          const cw = meta && typeof meta.contextWindow === "number" ? meta.contextWindow : 0;
          if (cw < 200000) return false;
        }
        if (cap === "subagent" && !isAllowed(allowedRoutes, row)) return false;
      }
      return true;
    }

    /**
     * Sort a provider group's models so prioritized (`favorites`) models appear
     * first in their exact priority rank order (#1, #2, ...) when `prioritizeInGroups` is enabled.
     */
    function sortModelsByPriority(models, groupId, favorites, prioritizeInGroups) {
      const list = Array.isArray(models) ? models.slice() : [];
      if (prioritizeInGroups === false) return list;
      const rankMap = favoriteRanks(favorites);
      if (rankMap.size === 0) return list;
      // Sin favoritos de este proveedor el orden de entrada ya es el resultado: se evita un keyOf por modelo.
      const prefix = groupId + SEP;
      let ranked = false;
      for (const key of rankMap.keys()) {
        if (key.startsWith(prefix)) { ranked = true; break; }
      }
      if (!ranked) return list;
      return list
        .map((model, originalIndex) => {
          const k = keyOf(groupId, model.id);
          const rank = rankMap.has(k) ? rankMap.get(k) : Number.MAX_SAFE_INTEGER;
          return { model, rank, originalIndex };
        })
        .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.originalIndex - b.originalIndex))
        .map((item) => item.model);
    }

    /**
     * Filter catalog groups by search text (provider id/name, model id/name, alias;
     * whitespace-separated tokens must all match), an optional provider id,
     * capability filters, and the hidden/hiddenProviders lists.
     * Groups left without models are dropped.
     */
    function filterModels(groups, options) {
      const opts = options || {};
      const parsed = parseQueryFilters(opts.query);
      const hidden = hiddenSetOf(opts);
      const hiddenProviders = opts.showHidden ? new Set() : new Set(sanitizeStringList(opts.hiddenProviders));
      const aliases = memoSanitized("map", sanitizeStringMap, opts.aliases);
      const favoritesSet = new Set(sanitizeKeys(opts.favorites));
      // Con las dos listas vacías no hace falta armar la clave por modelo para decidir nada.
      const aliasCount = Object.keys(aliases).length;
      const needsKey = hidden.size > 0 || aliasCount > 0;
      // Sin filtros de capacidad no hace falta armar la fila completa para decidir.
      const needsRow = (opts.capabilityFilter && opts.capabilityFilter !== "all") || parsed.tags.size > 0 || !!parsed.atProvider || parsed.minContext > 0;
      const hasTokens = parsed.textTokens.length > 0;
      // El filtro de capacidad solo mira unos pocos campos: no hace falta armar la fila completa que quizá
      // nadie dibuje (con un filtro activo eso pasaba tres veces por modelo).
      const capability = { favoritesSet, allowedRoutes: opts.allowedRoutes, metaState: opts.metaState };
      const only = opts.provider === undefined || opts.provider === null || opts.provider === "" || opts.provider === "*" ? null : opts.provider;
      const out = [];
      for (const group of Array.isArray(groups) ? groups : []) {
        if (!group || (only !== null && group.id !== only)) continue;
        if (only === null && hiddenProviders.has(group.id)) continue;
        const sortedModels = sortModelsByPriority(
          Array.isArray(group.models) ? group.models : [],
          group.id,
          opts.favorites,
          opts.prioritizeInGroups
        );
        const models = sortedModels.filter((model) => {
          if (!model) return false;
          let alias = "";
          let aliasKey = "";
          if (needsKey) {
            aliasKey = keyOf(group.id, model.id);
            if (hidden.has(aliasKey)) return false;
            alias = aliases[aliasKey] || "";
          }
          if (hasTokens && !indexMatches(indexOfModel(group, model), alias, parsed.textTokens)) return false;
          if (!needsRow) return true;
          return rowSatisfiesCapability({
            key: needsKey ? aliasKey : keyOf(group.id, model.id),
            provider: group.id,
            providerName: group.name || group.id,
            model: model.id,
            hasReasoning: !!(model.reasoning && Array.isArray(model.reasoning.efforts) && model.reasoning.efforts.length > 0)
          }, opts.capabilityFilter, parsed, capability);
        });
        if (models.length > 0) out.push({ id: group.id, name: group.name, models });
      }
      return out;
    }

    /** Count query matches per provider (ignores the provider filter, so the rail stays informative). */
    function countByProvider(groups, query, options) {
      const counts = new Map();
      for (const group of filterModels(groups, Object.assign({}, options || {}, { query, provider: null }))) counts.set(group.id, group.models.length);
      return counts;
    }

    function toggleKey(list, key) {
      const clean = sanitizeKeys(list);
      if (splitKey(key) === null) return clean;
      return clean.includes(key) ? clean.filter((entry) => entry !== key) : clean.concat([key]);
    }

    function toggleFavorite(favorites, key) {
      return toggleKey(favorites, key);
    }

    /**
     * Reorder a model in the prioritized favorites list:
     * - `delta = -1`: move up one position (higher priority)
     * - `delta = 1`: move down one position (lower priority)
     * - `delta = "top"`: move to #1 priority
     * If `key` is not yet in `favorites`, inserts it at #1.
     */
    function moveFavorite(favorites, key, delta) {
      const clean = sanitizeKeys(favorites);
      if (splitKey(key) === null) return clean;
      const idx = clean.indexOf(key);
      if (idx < 0) return [key].concat(clean);
      if (delta === "top") {
        if (idx === 0) return clean;
        const copy = clean.slice();
        copy.splice(idx, 1);
        copy.unshift(key);
        return copy;
      }
      const step = typeof delta === "number" && delta < 0 ? -1 : 1;
      const target = idx + step;
      if (target < 0 || target >= clean.length) return clean;
      const copy = clean.slice();
      const tmp = copy[target];
      copy[target] = copy[idx];
      copy[idx] = tmp;
      return copy;
    }

    /** Place `key` at a 1-based priority rank (`1` = highest priority). */
    function setFavoritePriority(favorites, key, rank) {
      const clean = sanitizeKeys(favorites);
      if (splitKey(key) === null) return clean;
      const without = clean.filter((entry) => entry !== key);
      const bounded = Math.max(0, Math.min(without.length, (Number(rank) || 1) - 1));
      without.splice(bounded, 0, key);
      return without;
    }

    function toggleHidden(hidden, key) {
      return toggleKey(hidden, key);
    }

    function toggleHiddenProvider(hiddenProviders, providerId) {
      const clean = sanitizeStringList(hiddenProviders);
      const id = typeof providerId === "string" ? providerId.trim() : "";
      if (!id) return clean;
      return clean.includes(id) ? clean.filter((entry) => entry !== id) : clean.concat([id]);
    }

    function togglePinnedProvider(pinnedProviders, providerId) {
      const clean = sanitizeStringList(pinnedProviders);
      const id = typeof providerId === "string" ? providerId.trim() : "";
      if (!id) return clean;
      return clean.includes(id) ? clean.filter((entry) => entry !== id) : clean.concat([id]);
    }

    /** Hide all models in `group` that are NOT in `favorites` ("Dejar solo ★"). */
    function hideNonFavoritesInGroup(hidden, favorites, group) {
      const cleanHidden = sanitizeKeys(hidden);
      const favSet = new Set(sanitizeKeys(favorites));
      if (!group || !group.id || !Array.isArray(group.models)) return cleanHidden;
      const next = new Set(cleanHidden);
      for (const model of group.models) {
        if (!model || !model.id) continue;
        const k = keyOf(group.id, model.id);
        if (!favSet.has(k)) next.add(k);
      }
      return Array.from(next);
    }

    /** Bulk-hide models matching `pattern` across `groups`, preserving `favorites` (★). */
    function hideModelsByPattern(hidden, groups, pattern, favorites) {
      const cleanHidden = sanitizeKeys(hidden);
      const query = String(pattern == null ? "" : pattern).trim().toLowerCase();
      if (!query) return cleanHidden;
      const favSet = new Set(sanitizeKeys(favorites));
      const tokens = tokensOf(query);
      const next = new Set(cleanHidden);
      for (const group of Array.isArray(groups) ? groups : []) {
        for (const model of group && Array.isArray(group.models) ? group.models : []) {
          if (!model || !model.id) continue;
          const k = keyOf(group.id, model.id);
          if (favSet.has(k)) continue;
          if (matchesTokens([group.id, group.name, model.id, model.name], tokens)) {
            next.add(k);
          }
        }
      }
      return Array.from(next);
    }

    function setDefaultEffort(defaultEfforts, key, effort) {
      const clean = sanitizeStringMap(defaultEfforts);
      if (splitKey(key) === null) return clean;
      const next = Object.assign({}, clean);
      if (effort === undefined || effort === null || String(effort).trim() === "") {
        delete next[key];
      } else {
        next[key] = String(effort).trim();
      }
      return next;
    }

    function setModelAlias(aliases, key, alias) {
      const clean = sanitizeStringMap(aliases);
      if (splitKey(key) === null) return clean;
      const next = Object.assign({}, clean);
      const trimmed = typeof alias === "string" ? alias.trim() : "";
      if (!trimmed) delete next[key];
      else next[key] = trimmed;
      return next;
    }

    function pushRecent(recents, key, max) {
      const limit = Number.isInteger(max) && max > 0 ? max : RECENTS_MAX;
      const list = sanitizeKeys(recents).filter((entry) => entry !== key);
      if (splitKey(key) !== null) list.unshift(key);
      return list.slice(0, limit);
    }

    function sanitizeRoutes(value) {
      if (!Array.isArray(value)) return [];
      const seen = new Set();
      const out = [];
      for (const entry of value) {
        if (!entry || typeof entry.provider !== "string" || typeof entry.model !== "string" || entry.provider === "" || entry.model === "") continue;
        const key = keyOf(entry.provider, entry.model);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ provider: entry.provider, model: entry.model });
      }
      return out;
    }

    function isAllowed(allowed, route) {
      if (!route) return false;
      const key = keyOf(route.provider, route.model);
      return sanitizeRoutes(allowed).some((entry) => keyOf(entry.provider, entry.model) === key);
    }

    /** Toggle one exact route in the subagent allowlist; returns a fresh array of fresh route objects. */
    function toggleAllowed(allowed, route) {
      const list = sanitizeRoutes(allowed);
      if (!route || typeof route.provider !== "string" || typeof route.model !== "string" || route.provider === "" || route.model === "") return list;
      const key = keyOf(route.provider, route.model);
      const without = list.filter((entry) => keyOf(entry.provider, entry.model) !== key);
      return without.length !== list.length ? without : list.concat([{ provider: route.provider, model: route.model }]);
    }

    function rowOf(group, model, options) {
      const opts = options || {};
      const key = keyOf(group.id, model.id);
      const aliases = memoSanitized("map", sanitizeStringMap, opts.aliases);
      const defaultEfforts = memoSanitized("map", sanitizeStringMap, opts.defaultEfforts);
      const ranks = favoriteRanks(opts.favorites);
      const priorityRank = ranks.has(key) ? ranks.get(key) : -1;
      const efforts = model.reasoning && Array.isArray(model.reasoning.efforts) ? model.reasoning.efforts : [];
      const rawName = model.name || model.id;
      const customAlias = aliases[key];
      return {
        key,
        provider: group.id,
        providerName: group.name || group.id,
        model: model.id,
        name: customAlias || rawName,
        originalName: rawName,
        alias: customAlias || undefined,
        preferredEffort: defaultEfforts[key] || undefined,
        priorityRank: priorityRank >= 0 ? priorityRank + 1 : undefined,
        description: model.description,
        reasoning: model.reasoning,
        hasReasoning: efforts.length > 0
      };
    }

    function resolveKeys(groups, keys, options) {
      const rows = [];
      for (const key of sanitizeKeys(keys)) {
        const parts = splitKey(key);
        const group = (groups || []).find((entry) => entry && entry.id === parts.provider);
        const model = group && (group.models || []).find((entry) => entry && entry.id === parts.model);
        if (model) rows.push(rowOf(group, model, options));
      }
      return rows;
    }

    function rowMatches(row, tokens) {
      if (!tokens || tokens.length === 0) return true;
      return matchesTokens([row.provider, row.providerName, row.model, row.name, row.originalName, row.alias], tokens);
    }

    /**
     * Sections shown in the list for one view:
     * - `all` while browsing: Favoritos + Recientes, then every provider group (pinned providers first);
     *   with a query only the matching provider groups;
     * - `favorites` / `recents`: that pinned list (filtered by the query);
     * - `provider:<id>`: that provider's group;
     * - `subscription`: no model sections (the read-only section renders apart).
     * Rows on the hidden list are dropped unless `showHidden` (then flagged `hidden`).
     */
    function buildSections(groups, options) {
      const opts = options || {};
      const view = viewOf(opts);
      const parsed = parseQueryFilters(opts.query);
      const textTokens = parsed.textTokens;
      const allHidden = allHiddenSet(opts.hidden);
      const dropped = hiddenSetOf(opts);
      const favoritesSet = new Set(sanitizeKeys(opts.favorites));
      const capability = { favoritesSet, allowedRoutes: opts.allowedRoutes, metaState: opts.metaState };
      const decorate = (row) => (allHidden.has(row.key) ? Object.assign({}, row, { hidden: true }) : row);
      const keep = (row) => !dropped.has(row.key)
        && (textTokens.length === 0 || rowMatches(row, textTokens))
        && rowSatisfiesCapability(row, opts.capabilityFilter, parsed, capability);
      // Solo se arman las filas que se van a dibujar: con miles de modelos, crear todos los objetos de fila
      // en cada tecla era el trabajo caro. `rowCount` conserva el total por sección para contadores y
      // «Mostrar más», así que el tope no cambia lo que se ve ni lo que se cuenta.
      const budget = Number.isInteger(opts.limit) && opts.limit > 0 ? opts.limit : Infinity;
      let left = budget;
      const sections = [];
      const take = (count) => {
        const size = Math.min(count, Math.max(0, left));
        left -= size;
        return size;
      };
      const pinned = (id, title, keys, cap) => {
        const rows = resolveKeys(groups, keys, opts).filter(keep);
        const total = cap ? Math.min(rows.length, cap) : rows.length;
        if (total === 0) return;
        const size = take(total);
        sections.push({ id, title, pinned: true, rowCount: total, rows: rows.slice(0, size).map(decorate) });
      };
      if (view === VIEW_SUBSCRIPTION) return sections;
      if (view === VIEW_FAVORITES) {
        pinned("favorites", labels.favorites, opts.favorites);
        return sections;
      }
      if (view === VIEW_RECENTS) {
        pinned("recents", labels.recents, opts.recents, RECENTS_MAX);
        return sections;
      }
      const hasActiveFilter = parsed.rawTokens.length > 0 || (opts.capabilityFilter && opts.capabilityFilter !== "all");
      if (view === VIEW_ALL && !hasActiveFilter) {
        pinned("favorites", labels.favorites, opts.favorites);
        pinned("recents", labels.recents, opts.recents, RECENTS_MAX);
      }
      const provider = providerOfView(view);
      const filteredGroups = filterModels(groups, Object.assign({}, opts, { provider }));
      const pinnedProv = sanitizeStringList(opts.pinnedProviders);
      const pinnedRank = new Map(pinnedProv.map((id, idx) => [id, idx]));
      const orderedGroups = filteredGroups
        .map((g, idx) => ({ g, idx, pRank: pinnedRank.has(g.id) ? pinnedRank.get(g.id) : Number.MAX_SAFE_INTEGER }))
        .sort((a, b) => (a.pRank !== b.pRank ? a.pRank - b.pRank : a.idx - b.idx))
        .map((item) => item.g);

      for (const group of orderedGroups) {
        const size = take(group.models.length);
        sections.push({
          id: "group:" + group.id,
          title: group.name || group.id,
          pinned: false,
          providerId: group.id,
          providerPinned: pinnedRank.has(group.id),
          rowCount: group.models.length,
          rows: group.models.slice(0, size).map((model) => decorate(rowOf(group, model, opts)))
        });
      }
      return sections;
    }

    /** Cap the rendered rows (keeps whole sections up to the cap, truncates the last one). */
    function limitSections(sections, limit) {
      const cap = Number.isInteger(limit) && limit > 0 ? limit : RENDER_LIMIT;
      // Una sección sin filas armadas (ya pasado el tope) no se dibuja, pero sigue contando en `total`.
      const listed = (sections || []).filter((section) => (section.rows || []).length > 0);
      let total = 0;
      for (const section of sections || []) total += sectionRowCount(section);
      if (total <= cap) {
        let shown = 0;
        for (const section of listed) shown += section.rows.length;
        return { sections: listed, total, shown };
      }
      const out = [];
      let left = cap;
      for (const section of listed) {
        if (left <= 0) break;
        const rows = section.rows.slice(0, left);
        left -= rows.length;
        out.push(Object.assign({}, section, { rows }));
      }
      let shown = 0;
      for (const section of out) shown += section.rows.length;
      return { sections: out, total, shown };
    }

    /** Filas que coinciden en la sección: `rowCount` cuando el tope dejó filas sin armar. */
    function sectionRowCount(section) {
      return Number.isInteger(section.rowCount) ? section.rowCount : (section.rows || []).length;
    }

    /** Flatten sections into the keyboard order; each row gets a unique rowId and its flat index. */
    function flattenForKeyboard(sections) {
      const flat = [];
      for (const section of Array.isArray(sections) ? sections : []) {
        for (const row of section.rows || []) {
          flat.push(Object.assign({}, row, { sectionId: section.id, rowId: section.id + "|" + row.key, index: flat.length }));
        }
      }
      return flat;
    }

    function initialOf(name) {
      const text = String(name == null ? "" : name).trim();
      const match = text.match(/[A-Za-z0-9À-ɏ]/u);
      return (match ? match[0] : text.charAt(0) || "?").toUpperCase();
    }

    function accountOf(accountsState, provider) {
      const list = accountsState && Array.isArray(accountsState.accounts) ? accountsState.accounts : [];
      return list.find((entry) => entry && entry.id === provider) || null;
    }

    /** A saved credential is evidence of configuration, never proof of usable quota. */
    function providerConnectionOf(accountsState, provider) {
      const entry = (accountsState?.providers || []).find((item) => item.id === provider);
      if (entry && (entry.credential === "set" || entry.credential === "oauth")) return { state: "configured", text: "Credencial configurada", detail: "La conexión y la cuota no se probaron con una llamada al modelo." };
      if (entry?.credential === "missing") return { state: "missing", text: "Sin credencial guardada", detail: "Puedes conectar este proveedor. También puede usar credenciales externas o del entorno; la selección sigue disponible." };
      return { state: "unknown", text: "Conexión sin comprobar", detail: "El catálogo disponible no confirma autenticación ni cuota." };
    }

    /** Versión de una palabra del estado de credencial, para el encabezado del proveedor. */
    function connectionShortText(state) {
      if (state === "configured") return labels.connConfigured;
      if (state === "missing") return labels.connMissing;
      return labels.connUnknown;
    }

    /**
     * Left rail: Favoritos, Recientes, Todos, one item per provider (count of
     * visible matches, red dot when its catalog failed), providers that only
     * failed, and the read-only subscription item.
     */
    function buildRail(groups, options) {
      const opts = options || {};
      const query = opts.query || "";
      const parsed = parseQueryFilters(query);
      const dropped = hiddenSetOf(opts);
      const hiddenProvs = opts.showHidden ? new Set() : new Set(sanitizeStringList(opts.hiddenProviders));
      const allHiddenProvs = new Set(sanitizeStringList(opts.hiddenProviders));
      const pinnedProvs = sanitizeStringList(opts.pinnedProviders);
      const pinnedRank = new Map(pinnedProvs.map((id, idx) => [id, idx]));
      const favoritesSet = new Set(sanitizeKeys(opts.favorites));
      const keep = (row) => !dropped.has(row.key)
        && rowMatches(row, parsed.textTokens)
        && rowSatisfiesCapability(row, opts.capabilityFilter, parsed, {
          favoritesSet,
          allowedRoutes: opts.allowedRoutes,
          metaState: opts.metaState
        });
      const failures = new Map();
      for (const failure of Array.isArray(opts.failures) ? opts.failures : []) {
        if (failure && failure.id) failures.set(failure.id, failure);
      }
      const counts = countByProvider(groups, query, opts);
      let total = 0;
      for (const value of counts.values()) total += value;
      const items = [
        { id: VIEW_FAVORITES, kind: "pinned", label: labels.favorites, count: resolveKeys(groups, opts.favorites, opts).filter(keep).length },
        { id: VIEW_RECENTS, kind: "pinned", label: labels.recents, count: resolveKeys(groups, opts.recents, opts).filter(keep).slice(0, RECENTS_MAX).length },
        { id: VIEW_ALL, kind: "all", label: labels.all, count: total }
      ];
      const seen = new Set();
      const providerEntries = [];
      for (const group of Array.isArray(groups) ? groups : []) {
        if (!group || !group.id || seen.has(group.id)) continue;
        seen.add(group.id);
        if (hiddenProvs.has(group.id)) continue;
        const failure = failures.get(group.id);
        providerEntries.push({
          id: PROVIDER_VIEW + group.id,
          kind: "provider",
          providerId: group.id,
          label: group.name || group.id,
          initial: initialOf(group.name || group.id),
          count: counts.get(group.id) || 0,
          failed: !!failure,
          failure: failure ? failure.message : undefined,
          current: !!opts.currentProvider && opts.currentProvider === group.id,
          pinned: pinnedRank.has(group.id),
          hiddenProvider: allHiddenProvs.has(group.id),
          _rank: pinnedRank.has(group.id) ? pinnedRank.get(group.id) : Number.MAX_SAFE_INTEGER,
          _idx: providerEntries.length
        });
      }
      for (const failure of failures.values()) {
        if (seen.has(failure.id) || hiddenProvs.has(failure.id)) continue;
        seen.add(failure.id);
        providerEntries.push({
          id: PROVIDER_VIEW + failure.id,
          kind: "provider",
          providerId: failure.id,
          label: failure.name || failure.id,
          initial: initialOf(failure.name || failure.id),
          count: 0,
          failed: true,
          failure: failure.message,
          current: false,
          pinned: pinnedRank.has(failure.id),
          hiddenProvider: allHiddenProvs.has(failure.id),
          _rank: pinnedRank.has(failure.id) ? pinnedRank.get(failure.id) : Number.MAX_SAFE_INTEGER,
          _idx: providerEntries.length
        });
      }
      providerEntries.sort((a, b) => (a._rank !== b._rank ? a._rank - b._rank : a._idx - b._idx));
      for (const entry of providerEntries) {
        const cleanEntry = Object.assign({}, entry);
        delete cleanEntry._rank;
        delete cleanEntry._idx;
        items.push(cleanEntry);
      }
      const subscription = buildSubscription(opts.accounts, "");
      let agentCount = 0;
      for (const card of subscription) agentCount += card.agents.length;
      items.push({ id: VIEW_SUBSCRIPTION, kind: "subscription", label: labels.subscriptionRail, initial: "S", count: agentCount, failed: subscription.some((card) => card.state === "error") });
      return items;
    }

    function stateLabelOf(state, account, accountsState) {
      if (state === "connected") {
        const identity = account && account.identity ? [account.identity.email, account.identity.plan].filter(Boolean).join(" · ") : "";
        return identity ? labels.stateConnected + " · " + identity : labels.stateConnected;
      }
      if (state === "disconnected") return labels.stateDisconnected;
      if (state === "error") return account && account.error ? account.error : labels.stateError;
      const status = accountsState && accountsState.status;
      return status === "loading" || status === "idle" ? labels.stateChecking : labels.stateUnknown;
    }

    /** Read-only cards from the actual routing catalog; no hard-coded model releases. */
    function buildSubscription(accountsState, query) {
      const tokens = tokensOf(query);
      const out = [];
      const byRuntime = new Map();
      for (const route of accountsState?.nativeRoutes || []) {
        if (!route || route.kind !== "native" || !route.toolName || !route.available) continue;
        const provider = /^(claude-code|claude-)/.test(route.provider) ? "claude-code" : /^codex(?:-|$)/.test(route.provider) ? "codex" : route.runtime || route.provider;
        if (!byRuntime.has(provider)) byRuntime.set(provider, { provider, name: provider === "claude-code" ? "CLDESH · CLI" : provider === "codex" ? "CLDESH · Suscripción" : provider, agents: [] });
        const agents = byRuntime.get(provider).agents;
        if (!agents.some((agent) => agent.tool === route.toolName)) agents.push({ tool: route.toolName, name: String(route.model), selected: route.selected === true });
      }
      for (const entry of byRuntime.values()) {
        const account = accountOf(accountsState, entry.provider);
        const raw = account && typeof account.state === "string" ? account.state : "unknown";
        const state = raw === "connected" || raw === "disconnected" || raw === "error" ? raw : "unknown";
        const cardMatches = matchesTokens([entry.provider, entry.name, labels.subscription, "subagente"], tokens);
        const agents = entry.agents
          .filter((agent) => cardMatches || matchesTokens([entry.provider, entry.name, agent.tool, agent.name], tokens))
          .map((agent) => ({ tool: agent.tool, name: agent.name, selected: agent.selected }));
        if (agents.length === 0) continue;
        out.push({
          provider: entry.provider,
          name: entry.name,
          state,
          stateLabel: stateLabelOf(state, account, accountsState),
          error: state === "error" ? (account && account.error) || labels.stateError : undefined,
          agents
        });
      }
      return out;
    }

    function trimNumber(value, digits) {
      return String(Number(value.toFixed(digits)));
    }

    /** 200000 → "200K", 131072 → "128K", 1048576 → "1M", 1500000 → "1.5M". */
    function formatContext(tokens) {
      if (typeof tokens !== "number" || !Number.isFinite(tokens) || tokens <= 0) return null;
      const binary = tokens % 16384 === 0;
      const kilo = binary ? 1024 : 1000;
      const mega = binary ? 1048576 : 1000000;
      if (tokens >= mega) return trimNumber(tokens / mega, 1) + "M";
      if (tokens >= kilo) {
        const k = Math.round(tokens / kilo);
        return k >= (binary ? 1024 : 1000) ? trimNumber(tokens / mega, 1) + "M" : k + "K";
      }
      return String(Math.round(tokens));
    }

    function priceNumber(value) {
      return trimNumber(value, value < 1 ? 3 : 2);
    }

    /**
     * `{input:3, output:15}` → "$3/$15 /M"; `free: true` → "Gratis"; unknown → null.
     * Un costo 0/0 sin `free: true` no es "Gratis": el catálogo de pi-ai pone 0 en los planes por
     * suscripción (Token Plan, NVIDIA, Copilot) y en los modelos sin tarifa publicada (R-17).
     */
    /** Modalidades del modelo en español: el catálogo las informa en inglés (`text`, `image`). */
    const MODALITY_TEXT = { text: "Texto", image: "Imagen", audio: "Audio", video: "Vídeo", pdf: "PDF", file: "Archivos" };
    function modalityLabel(value) {
      const key = String(value || "").trim().toLowerCase();
      return MODALITY_TEXT[key] || String(value || "");
    }

    function formatPrice(cost, free) {
      if (free === true) return labels.free;
      const hasCost = !!cost && typeof cost.input === "number" && typeof cost.output === "number" && Number.isFinite(cost.input) && Number.isFinite(cost.output) && cost.input >= 0 && cost.output >= 0;
      if (!hasCost || (cost.input === 0 && cost.output === 0)) return null;
      return "$" + priceNumber(cost.input) + "/$" + priceNumber(cost.output) + " /M";
    }

    function sanitizeMeta(entry) {
      if (!entry || typeof entry !== "object") return null;
      const out = {};
      const positive = (value) => typeof value === "number" && Number.isFinite(value) && value > 0;
      if (positive(entry.contextWindow)) out.contextWindow = entry.contextWindow;
      if (positive(entry.maxTokens)) out.maxTokens = entry.maxTokens;
      if (Array.isArray(entry.input)) out.input = entry.input.filter((item) => typeof item === "string");
      if (typeof entry.reasoning === "boolean") out.reasoning = entry.reasoning;
      if (entry.cost && typeof entry.cost.input === "number" && typeof entry.cost.output === "number") out.cost = { input: entry.cost.input, output: entry.cost.output };
      if (typeof entry.free === "boolean") out.free = entry.free;
      return out;
    }

    function metaFor(metaState, row) {
      const meta = metaState && metaState.meta;
      return (meta && row && meta[keyOf(row.provider, row.model)]) || null;
    }

    /** Badges for one row: reasoning, vision, context, price or subscription. */
    function badgesFor(row, meta) {
      const out = [];
      if (row.hasReasoning || (meta && meta.reasoning === true)) out.push({ kind: "reason", text: labels.reasoning });
      if (meta && Array.isArray(meta.input) && meta.input.includes("image")) out.push({ kind: "vision", text: labels.vision });
      const context = meta ? formatContext(meta.contextWindow) : null;
      if (context) out.push({ kind: "context", text: context });
      if (row.provider === CODEX_PROVIDER) out.push({ kind: "subscription", text: labels.subscription });
      else {
        const price = meta ? formatPrice(meta.cost, meta.free) : null;
        if (price) out.push({ kind: price === labels.free ? "free" : "price", text: price });
      }
      return out;
    }

    function findCurrent(groups, current) {
      if (!current) return null;
      const group = (groups || []).find((entry) => entry && entry.id === current.provider);
      const model = group && (group.models || []).find((entry) => entry && entry.id === current.model);
      return model ? { group, model } : null;
    }

    /**
     * Qué muestra el disparador del selector: el nombre legible del modelo actual (el id completo queda en
     * el `title`), el esfuerzo y, si no está disponible, un sufijo con palabras en lugar de depender del
     * color. `routable` true/false es la comprobación del catálogo; `null` todavía no hay catálogo.
     */
    function triggerModelView(state, current) {
      const snapshot = state || {};
      const resolved = findCurrent(snapshot.groups, current);
      const waiting = !current && (snapshot.status === "loading" || snapshot.status === "idle");
      const id = current && current.provider && current.model ? current.provider + "/" + current.model : "";
      const modelId = current && current.model ? current.model : "";
      const name = resolved ? resolved.model.name || resolved.model.id : waiting ? labels.triggerLoading : id || labels.triggerFallback;
      const effortLabel = resolved ? effortLabelOf(current, resolved.model.reasoning) : undefined;
      const routable = snapshot.routable;
      // El catálogo puede anunciar el modelo con otro nombre: ahí el título suma el id elegido.
      const mismatch = !!current && !!resolved && !!modelId && modelId !== resolved.model.id;
      const detail = [id, resolved && resolved.model.id].filter((entry, position, list) => !!entry && list.indexOf(entry) === position).join(" · ");
      return {
        name,
        effortLabel,
        waiting,
        unavailable: routable === false,
        title: mismatch ? [name, detail].filter(Boolean).join(" · ") : name,
        // El id solo aporta cuando el catálogo nombra el modelo de otra forma; sin catálogo, `name`
        // ya es el id y repetirlo no informa.
        titleAddsId: mismatch
      };
    }

    function effortChoices(reasoning) {
      if (!reasoning || !Array.isArray(reasoning.efforts) || reasoning.efforts.length === 0) return [];
      const choices = reasoning.defaultEffort === undefined ? [{ id: undefined, name: labels.effortDefault }] : [];
      for (const effort of reasoning.efforts) choices.push({ id: effort.id, name: effort.name || effort.id });
      return choices;
    }

    function effectiveEffort(current, reasoning) {
      if (!reasoning) return undefined;
      return current && current.reasoningEffort !== undefined ? current.reasoningEffort : reasoning.defaultEffort;
    }

    function effortLabelOf(current, reasoning) {
      if (!reasoning || !Array.isArray(reasoning.efforts) || reasoning.efforts.length === 0) return undefined;
      const effort = effectiveEffort(current, reasoning);
      if (effort === undefined) return labels.effortDefault;
      const found = reasoning.efforts.find((entry) => entry.id === effort);
      return found ? found.name || found.id : effort;
    }

    // Mirrors dsh-codex-subscription's supportsCodexFastMode fallback when the
    // `preferences/models` RPC has not answered with an explicit fastModels list.
    function supportsFast(modelId, fastModels) {
      if (Array.isArray(fastModels)) return fastModels.includes(modelId);
      return typeof modelId === "string" && (/^gpt-5\.(?:5|6)(?:$|-)/u.test(modelId) || modelId === "gpt-5.4" || modelId === "gpt-6-astra");
    }

    function fastVisible(current, fastSnapshot) {
      return !!current && current.provider === CODEX_PROVIDER && !!fastSnapshot && fastSnapshot.writable === true && supportsFast(current.model, fastSnapshot.fastModels);
    }

    function messageOf(error) {
      return error instanceof Error ? error.message : String(error);
    }

    /** True when an RPC failure means "endpoint not there" (dsh-providers missing / older host). */
    function isNotFound(failure) {
      if (!failure) return false;
      const text = [failure.code, failure.message, failure.status].filter((part) => part !== undefined && part !== null).join(" ");
      return /not[-_ ]?found|\b404\b|unknown[-_ ]?(?:endpoint|method|route)|no[-_ ]?route/i.test(text);
    }

    // DSH 0.2.x reemplazó `settingsScope.bind({ namespace })` por `configForms.get(<id de entrada>)`, con la misma forma.
    // Sin ninguno de los dos, las preferencias quedan en localStorage como antes.
    const SCOPE_ENTRY_IDS = Object.freeze({
      [PREFS_NAMESPACE]: "model-picker",
      [CODEX_NAMESPACE]: "codex-subscription",
      [ALLOW_NAMESPACE]: "subagent-model-selection-settings"
    });
    const SCOPE_ENTRY_CANDIDATES = Object.freeze({
      [PREFS_NAMESPACE]: ["model-picker", "dsh-model-picker"],
      [CODEX_NAMESPACE]: ["codex-subscription", "dsh-codex-subscription"],
      [ALLOW_NAMESPACE]: ["subagent-model-selection-settings"]
    });

    function scopeBinder(getService) {
      const legacy = getService("settingsScope");
      if (legacy && typeof legacy.bind === "function") return (namespace) => legacy.bind({ namespace });
      const forms = getService("configForms");
      if (forms && typeof forms.get === "function") {
        return (namespace) => {
          const candidates = SCOPE_ENTRY_CANDIDATES[namespace] || [SCOPE_ENTRY_IDS[namespace] || namespace];
          let fallback = null;
          for (const candidate of candidates) {
            let scope;
            try {
              scope = forms.get(candidate);
            } catch {
              continue;
            }
            if (!scope) continue;
            if (!fallback) fallback = scope;
            const snap = safeSnapshot(scope);
            if (snap && snap.status !== "unavailable") return scope;
          }
          return fallback;
        };
      }
      return null;
    }

    function safeSnapshot(scope) {
      try {
        return scope && typeof scope.getSnapshot === "function" ? scope.getSnapshot() : null;
      } catch {
        return null;
      }
    }

    function readLocal() {
      try {
        const storage = typeof window !== "undefined" ? window.localStorage : undefined;
        const raw = storage ? storage.getItem(LOCAL_KEY) : null;
        const value = raw ? JSON.parse(raw) : null;
        return {
          favorites: sanitizeKeys(value && value.favorites),
          recents: sanitizeKeys(value && value.recents).slice(0, RECENTS_MAX),
          hidden: sanitizeKeys(value && value.hidden),
          hiddenProviders: sanitizeStringList(value && value.hiddenProviders),
          pinnedProviders: sanitizeStringList(value && value.pinnedProviders),
          prioritizeInGroups: value && typeof value.prioritizeInGroups === "boolean" ? value.prioritizeInGroups : true,
          defaultEfforts: sanitizeStringMap(value && value.defaultEfforts),
          aliases: sanitizeStringMap(value && value.aliases)
        };
      } catch {
        return {
          favorites: [],
          recents: [],
          hidden: [],
          hiddenProviders: [],
          pinnedProviders: [],
          prioritizeInGroups: true,
          defaultEfforts: {},
          aliases: {}
        };
      }
    }

    function writeLocal(value) {
      try {
        const storage = typeof window !== "undefined" ? window.localStorage : undefined;
        if (storage) storage.setItem(LOCAL_KEY, JSON.stringify(value));
      } catch {
        // storage blocked: in-memory only
      }
    }

    function dispatchWindowEvent(name, detail) {
      if (typeof window === "undefined" || !window || typeof window.dispatchEvent !== "function") return false;
      let event;
      try {
        event = typeof window.CustomEvent === "function" ? new window.CustomEvent(name, { detail }) : null;
      } catch {
        event = null;
      }
      if (!event && typeof document !== "undefined" && document && typeof document.createEvent === "function") {
        try {
          event = document.createEvent("CustomEvent");
          event.initCustomEvent(name, false, false, detail);
        } catch {
          event = null;
        }
      }
      if (!event) return false;
      try {
        window.dispatchEvent(event);
        return true;
      } catch {
        return false;
      }
    }

    /** Pide «Modelos nuevos». `true` si alguien lo abrió (canceló el evento). */
    function offerNewModels(detail) {
      if (typeof window === "undefined" || !window || typeof window.dispatchEvent !== "function" || typeof CustomEvent !== "function") return false;
      try {
        const event = new CustomEvent(NEW_MODELS_EVENT, { detail, cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented === true;
      } catch {
        return false;
      }
    }

    function openConnect(provider) {
      return dispatchWindowEvent(CONNECT_EVENT, provider ? { provider } : {});
    }

    function later(fn) {
      if (typeof setTimeout === "function") setTimeout(fn, 0);
      else Promise.resolve().then(fn);
    }

    function makeEmitter() {
      const listeners = new Set();
      return {
        subscribe(listener) {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
        emit() {
          for (const listener of [...listeners]) listener();
        }
      };
    }

    function attachScope(state, next, publish) {
      if (state.scope !== null || !next) return;
      state.scope = next;
      try {
        state.unsubscribe = typeof next.subscribe === "function" ? next.subscribe(publish) : null;
      } catch {
        state.unsubscribe = null;
      }
      publish();
    }

    const PREF_FIELDS = [
      "favorites",
      "recents",
      "hidden",
      "hiddenProviders",
      "pinnedProviders",
      "prioritizeInGroups",
      "defaultEfforts",
      "aliases"
    ];

    /**
     * favorites/recents/hidden + OpenCode/Hermes customization fields.
     * Source of truth is the `model-picker` settings namespace when it is ready
     * and writable; otherwise an in-memory copy mirrored to localStorage.
     */
    function createPrefs() {
      const emitter = makeEmitter();
      const holder = { scope: null, unsubscribe: null };
      let memory = readLocal();
      const pending = {};
      const usable = () => {
        const snap = safeSnapshot(holder.scope);
        return !!snap && snap.status === "ready" && snap.writable === true && typeof holder.scope.set === "function";
      };
      const compute = () => {
        const snap = safeSnapshot(holder.scope);
        const nativeValue = snap && snap.status === "ready" && snap.value && typeof snap.value === "object" ? snap.value : null;
        const pick = (field) => Object.prototype.hasOwnProperty.call(pending, field)
          ? pending[field]
          : nativeValue && nativeValue[field] !== undefined ? nativeValue[field] : memory[field];
        const prioRaw = pick("prioritizeInGroups");
        return Object.freeze({
          favorites: sanitizeKeys(pick("favorites")),
          recents: sanitizeKeys(pick("recents")).slice(0, RECENTS_MAX),
          hidden: sanitizeKeys(pick("hidden")),
          hiddenProviders: sanitizeStringList(pick("hiddenProviders")),
          pinnedProviders: sanitizeStringList(pick("pinnedProviders")),
          prioritizeInGroups: typeof prioRaw === "boolean" ? prioRaw : true,
          defaultEfforts: Object.freeze(sanitizeStringMap(pick("defaultEfforts"))),
          aliases: Object.freeze(sanitizeStringMap(pick("aliases"))),
          persistence: usable() ? "settings" : "memory"
        });
      };
      let snapshot = compute();
      const sameList = (a, b) => a.length === b.length && a.every((entry, index) => entry === b[index]);
      const sameMap = (a, b) => {
        const keys = Object.keys(a);
        return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
      };
      const sameSnapshot = (a, b) => sameList(a.favorites, b.favorites)
        && sameList(a.recents, b.recents) && sameList(a.hidden, b.hidden)
        && sameList(a.hiddenProviders, b.hiddenProviders) && sameList(a.pinnedProviders, b.pinnedProviders)
        && a.prioritizeInGroups === b.prioritizeInGroups
        && sameMap(a.defaultEfforts, b.defaultEfforts) && sameMap(a.aliases, b.aliases)
        && a.persistence === b.persistence;
      // Volcado de lo marcado antes de que el scope exista. `flushing` evita que el `publish` que
      // sigue a cada escritura vuelva a entrar acá.
      let flushing = false;
      // Campos con una escritura en vuelo: el volcado no los repite.
      const inFlight = new Set();
      const flushPending = () => {
        if (flushing || !usable()) return;
        const fields = Object.keys(pending).filter((field) => !inFlight.has(field));
        if (fields.length === 0) return;
        flushing = true;
        const writes = fields.map((field) => {
          const value = pending[field];
          let write;
          try { write = Promise.resolve(holder.scope.set(field, value)); } catch (error) { write = Promise.reject(error); }
          inFlight.add(field);
          // configForms resuelve `false` (sin lanzar) cuando el host rechaza el guardado: también es un fallo.
          return write.then((result) => result !== false, () => false).then((ok) => {
            inFlight.delete(field);
            if (pending[field] === value) delete pending[field];
            return ok;
          });
        });
        Promise.all(writes).then(() => { flushing = false; publish(); }, () => { flushing = false; });
      };
      const publish = () => {
        const next = compute();
        // Una escritura confirmada con los mismos valores no vuelve a notificar a todos los selectores.
        if (!sameSnapshot(snapshot, next)) {
          snapshot = next;
          emitter.emit();
        }
        flushPending();
      };
      const set = (field, value) => {
        if (!PREF_FIELDS.includes(field)) return Promise.resolve();
        memory = Object.assign({}, memory, { [field]: value });
        writeLocal(memory);
        // Se recuerda SIEMPRE, incluso sin scope usable: es lo que permite volcarlo al atacharse.
        pending[field] = value;
        if (!usable()) {
          publish();
          return Promise.resolve(true);
        }
        // Con una escritura en vuelo del mismo campo, el último valor queda pendiente y el volcado
        // lo manda al terminar: una ráfaga de clics no abre una escritura por clic.
        if (inFlight.has(field)) {
          publish();
          return Promise.resolve(true);
        }
        // Se marca antes de publicar: el volcado que dispara `publish` no debe repetir esta escritura.
        inFlight.add(field);
        publish();
        let write;
        try {
          write = Promise.resolve(holder.scope.set(field, value));
        } catch (error) {
          write = Promise.reject(error);
        }
        return write.then((result) => result !== false, () => false).then((ok) => {
          inFlight.delete(field);
          if (pending[field] === value) delete pending[field];
          publish();
          return ok;
        });
      };
      return {
        attached: () => holder.scope !== null,
        attach: (next) => {
          attachScope(holder, next, publish);
          flushPending();
        },
        getSnapshot: () => snapshot,
        subscribe: emitter.subscribe,
        set,
        toggleFavorite: (key) => set("favorites", toggleFavorite(snapshot.favorites, key)),
        moveFavorite: (key, delta) => set("favorites", moveFavorite(snapshot.favorites, key, delta)),
        setFavoritePriority: (key, rank) => set("favorites", setFavoritePriority(snapshot.favorites, key, rank)),
        toggleHidden: (key) => set("hidden", toggleHidden(snapshot.hidden, key)),
        toggleHiddenProvider: (providerId) => set("hiddenProviders", toggleHiddenProvider(snapshot.hiddenProviders, providerId)),
        togglePinnedProvider: (providerId) => set("pinnedProviders", togglePinnedProvider(snapshot.pinnedProviders, providerId)),
        hideNonFavoritesInGroup: (group) => set("hidden", hideNonFavoritesInGroup(snapshot.hidden, snapshot.favorites, group)),
        hideModelsByPattern: (groups, pattern) => set("hidden", hideModelsByPattern(snapshot.hidden, groups, pattern, snapshot.favorites)),
        clearAllHidden: () => Promise.all([set("hidden", []), set("hiddenProviders", [])]),
        setDefaultEffort: (key, effort) => set("defaultEfforts", setDefaultEffort(snapshot.defaultEfforts, key, effort)),
        setModelAlias: (key, alias) => set("aliases", setModelAlias(snapshot.aliases, key, alias)),
        setPrioritizeInGroups: (enabled) => set("prioritizeInGroups", Boolean(enabled)),
        pushRecent: (key) => set("recents", pushRecent(snapshot.recents, key)),
        dispose() {
          if (typeof holder.unsubscribe === "function") holder.unsubscribe();
          holder.unsubscribe = null;
        }
      };
    }

    /**
     * Codex speed preference: binds the same `codex-subscription` namespace
     * dsh-codex-subscription binds, writes `speedMode` only when the scope is
     * ready and writable, and reads fast-capable models from that plugin's
     * `preferences/models` RPC when the connection exposes it.
     */
    function createFast(getRpc) {
      const emitter = makeEmitter();
      const holder = { scope: null, unsubscribe: null };
      let fastModels;
      let modelsState = "idle";
      let pendingMode;
      const compute = () => {
        const snap = safeSnapshot(holder.scope);
        const ready = !!snap && snap.status === "ready";
        const stored = ready && snap.value ? snap.value[SPEED_FIELD] : undefined;
        const mode = pendingMode !== undefined ? pendingMode : stored === "fast" ? "fast" : "standard";
        return Object.freeze({
          ready,
          writable: ready && snap.writable === true && typeof holder.scope.set === "function",
          speedMode: mode,
          fastModels,
          saving: pendingMode !== undefined
        });
      };
      let snapshot = compute();
      const publish = () => {
        snapshot = compute();
        emitter.emit();
      };
      return {
        attached: () => holder.scope !== null,
        attach: (next) => attachScope(holder, next, publish),
        getSnapshot: () => snapshot,
        subscribe: emitter.subscribe,
        set(mode) {
          if (!snapshot.writable || snapshot.saving || (mode !== "fast" && mode !== "standard")) return Promise.resolve(false);
          pendingMode = mode;
          publish();
          return Promise.resolve()
            .then(() => holder.scope.set(SPEED_FIELD, mode))
            .then((result) => result !== false, () => false)
            .then((ok) => {
              pendingMode = undefined;
              publish();
              return ok;
            });
        },
        refreshModels(force) {
          if (force === true && modelsState === "done") modelsState = "idle";
          if (modelsState !== "idle") return;
          // Sin RPC todavía (o tras un fallo) queda en "idle" para reintentar al próximo uso.
          const rpc = getRpc();
          if (typeof rpc !== "function") return;
          modelsState = "loading";
          Promise.resolve()
            .then(() => rpc("preferences/models"))
            .then((response) => {
              const ok = Boolean(response && response.ok && response.value && Array.isArray(response.value.fastModels));
              if (ok) fastModels = response.value.fastModels;
              return ok;
            }, () => false)
            .then((ok) => {
              modelsState = ok ? "done" : "idle";
              publish();
            });
        },
        dispose() {
          if (typeof holder.unsubscribe === "function") holder.unsubscribe();
          holder.unsubscribe = null;
        }
      };
    }

    /**
     * Host-owned subagent allowlist (`subagent-model-selection`:
     * `{enabled, allowedModels:[{provider, model}]}`). The Host validator
     * rejects `enabled:true` with an empty list, so both fields are written in
     * one atomic `mutate` when the scope offers it (ordered `set`s otherwise).
     */
    function createAllow() {
      const emitter = makeEmitter();
      const holder = { scope: null, unsubscribe: null };
      let pending;
      const compute = () => {
        const scope = holder.scope;
        const snap = safeSnapshot(scope);
        const ready = !!snap && snap.status === "ready";
        const writable = ready && snap.writable === true && !!scope && (typeof scope.mutate === "function" || typeof scope.set === "function");
        const value = ready && snap.value && typeof snap.value === "object" ? snap.value : {};
        let reason;
        if (!scope || !snap || snap.status === "unavailable") reason = "unavailable";
        else if (!ready) reason = "loading";
        else if (!writable) reason = "readonly";
        else if (pending !== undefined) reason = "saving";
        return Object.freeze({
          available: ready,
          writable,
          enabled: pending !== undefined ? pending.enabled : value.enabled === true,
          allowed: pending !== undefined ? pending.allowed : sanitizeRoutes(value.allowedModels),
          saving: pending !== undefined,
          reason
        });
      };
      let snapshot = compute();
      const publish = () => {
        snapshot = compute();
        emitter.emit();
      };
      return {
        attached: () => holder.scope !== null,
        attach: (next) => attachScope(holder, next, publish),
        getSnapshot: () => snapshot,
        subscribe: emitter.subscribe,
        toggle(route) {
          if (!snapshot.writable || snapshot.saving) return Promise.resolve(false);
          const scope = holder.scope;
          const allowed = toggleAllowed(snapshot.allowed, route);
          const enabled = allowed.length > 0;
          pending = { allowed, enabled };
          publish();
          const write = () => {
            if (typeof scope.mutate === "function") {
              return scope.mutate([
                { op: "set", path: ["allowedModels"], value: allowed.map((entry) => ({ provider: entry.provider, model: entry.model })) },
                { op: "set", path: ["enabled"], value: enabled }
              ]);
            }
            // Keep every intermediate value valid: never `enabled:true` with an empty list.
            return enabled
              ? Promise.resolve(scope.set("allowedModels", allowed)).then(() => scope.set("enabled", true))
              : Promise.resolve(scope.set("enabled", false)).then(() => scope.set("allowedModels", allowed));
          };
          return Promise.resolve()
            .then(write)
            .then((result) => result !== false, () => false)
            .then((ok) => {
              pending = undefined;
              publish();
              return ok;
            });
        },
        dispose() {
          if (typeof holder.unsubscribe === "function") holder.unsubscribe();
          holder.unsubscribe = null;
        }
      };
    }

    function makeAbort() {
      try {
        return typeof AbortController === "function" ? new AbortController() : null;
      } catch {
        return null;
      }
    }

    /**
     * Model metadata from `dsh-providers/models/meta` (context, price, input
     * modalities, reasoning). Cached per route. A not-found answer (plugin not
     * installed) parks the store in `unavailable` until `reset()`; other
     * failures stay retryable on the next open.
     */
    function createMeta(getRpc) {
      const emitter = makeEmitter();
      let meta = Object.freeze({});
      let status = "idle";
      const requested = new Set();
      const controllers = new Set();
      let generation = 0;
      let snapshot = Object.freeze({ status, meta });
      const publish = () => {
        snapshot = Object.freeze({ status, meta });
        emitter.emit();
      };
      const settle = (keys, gen, outcome) => {
        if (gen !== generation) return;
        if (outcome.kind === "ok") {
          const next = Object.assign({}, meta);
          for (const key of Object.keys(outcome.meta)) {
            const clean = sanitizeMeta(outcome.meta[key]);
            if (clean && splitKey(key)) next[key] = Object.freeze(clean);
          }
          meta = Object.freeze(next);
          if (status !== "unavailable") status = "ready";
        } else {
          for (const key of keys) requested.delete(key);
          status = outcome.kind === "missing" ? "unavailable" : "error";
        }
        publish();
      };
      return {
        getSnapshot: () => snapshot,
        subscribe: emitter.subscribe,
        ensure(routes) {
          if (status === "unavailable") return;
          const rpc = getRpc();
          if (typeof rpc !== "function") return;
          const missing = [];
          for (const route of sanitizeRoutes(routes)) {
            const key = keyOf(route.provider, route.model);
            if (requested.has(key)) continue;
            requested.add(key);
            missing.push(route);
          }
          if (missing.length === 0) return;
          status = "loading";
          publish();
          const gen = generation;
          for (let at = 0; at < missing.length; at += META_CHUNK) {
            const chunk = missing.slice(at, at + META_CHUNK);
            const keys = chunk.map((route) => keyOf(route.provider, route.model));
            const controller = makeAbort();
            if (controller) controllers.add(controller);
            Promise.resolve()
              .then(() => rpc(META_ENDPOINT, { routes: chunk }, controller ? controller.signal : undefined))
              .then((response) => {
                if (response && response.ok === true && response.value && response.value.meta && typeof response.value.meta === "object") return { kind: "ok", meta: response.value.meta };
                const error = response && response.error;
                return { kind: isNotFound(error) ? "missing" : "error" };
              }, (error) => ({ kind: isNotFound(error) || isNotFound({ message: messageOf(error) }) ? "missing" : "error" }))
              .then((outcome) => {
                if (controller) controllers.delete(controller);
                settle(keys, gen, outcome);
              });
          }
        },
        reset() {
          generation += 1;
          for (const controller of controllers) {
            try {
              controller.abort();
            } catch {
              // ignore
            }
          }
          controllers.clear();
          requested.clear();
          meta = Object.freeze({});
          status = "idle";
          publish();
        },
        dispose() {
          generation += 1;
          for (const controller of controllers) {
            try {
              controller.abort();
            } catch {
              // ignore
            }
          }
          controllers.clear();
        }
      };
    }

    /**
     * Carrera con tope para una consulta. `inflight` se libera al final del refresco; si un `rpc.call`
     * nunca responde, sin este tope los estados de cuenta del selector quedaban congelados para toda la
     * sesión (incluso con `refresh(true)`).
     */
    function withDeadline(promise, ms, label) {
      if (typeof setTimeout !== "function") return Promise.resolve(promise);
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`${label} no respondió a tiempo`)), ms);
        Promise.resolve(promise).then(
          (value) => { if (typeof clearTimeout === "function") clearTimeout(timer); resolve(value); },
          (error) => { if (typeof clearTimeout === "function") clearTimeout(timer); reject(error); },
        );
      });
    }

    /** Account states from `dsh-providers/accounts/status` (cached 5 s; not-found → `unavailable`). */
    function createAccounts(getRpc, now) {
      const clock = typeof now === "function" ? now : () => Date.now();
      const emitter = makeEmitter();
      let status = "idle";
      let accounts = Object.freeze([]);
      let providers = Object.freeze([]);
      let nativeRoutes = Object.freeze([]);
      let disposed = false;
      let fetchedAt = 0;
      let inflight = false;
      let missingRpc = false;
      let snapshot = Object.freeze({ status, accounts, providers, nativeRoutes });
      const publish = () => {
        if (disposed) return;
        snapshot = Object.freeze({ status, accounts, providers, nativeRoutes });
        emitter.emit();
      };
      return {
        getSnapshot: () => snapshot,
        subscribe: emitter.subscribe,
        refresh(force) {
          if (disposed || inflight) return;
          if (status === "unavailable" && force !== true && !missingRpc) return;
          if (force !== true && status === "ready" && clock() - fetchedAt < ACCOUNTS_TTL_MS) return;
          const rpc = getRpc();
          if (typeof rpc !== "function") {
            missingRpc = true;
            if (status !== "unavailable") {
              status = "unavailable";
              publish();
            }
            return;
          }
          missingRpc = false;
          inflight = true;
          if (status !== "ready") {
            status = "loading";
            publish();
          }
          Promise.resolve()
            .then(() => Promise.allSettled([
              withDeadline(Promise.resolve().then(() => rpc(ACCOUNTS_ENDPOINT, force === true ? { force: true } : {})), ACCOUNTS_DEADLINE_MS, "accounts/status"),
              withDeadline(Promise.resolve().then(() => rpc("dsh-providers/catalog", {})), ACCOUNTS_DEADLINE_MS, "catálogo de proveedores"),
              withDeadline(Promise.resolve().then(() => rpc("dsh-subagent-routing/catalog", {})), ACCOUNTS_DEADLINE_MS, "catálogo de rutas"),
            ]))
            .then((replies) => {
              if (disposed) return "disposed";
              const providerReply = replies[1].status === "fulfilled" ? replies[1].value : null;
              providers = Object.freeze((providerReply?.ok && Array.isArray(providerReply.value?.providers) ? providerReply.value.providers : [])
                .filter((entry) => entry && typeof entry.id === "string").map((entry) => Object.freeze({ id: entry.id, credential: entry.credential })));
              const routeReply = replies[2].status === "fulfilled" ? replies[2].value : null;
              nativeRoutes = Object.freeze((routeReply?.ok && Array.isArray(routeReply.value?.routes) ? routeReply.value.routes : [])
                .filter((route) => route?.kind === "native" && typeof route.provider === "string" && typeof route.model === "string" && typeof route.toolName === "string")
                .map((route) => Object.freeze({ provider: route.provider, model: route.model, toolName: route.toolName, runtime: route.runtime, kind: "native", available: route.available === true, selected: route.selected === true })));
              const response = replies[0].status === "fulfilled" ? replies[0].value : null;
              if (response && response.ok === true && response.value && Array.isArray(response.value.accounts)) {
                accounts = Object.freeze(response.value.accounts.filter((entry) => entry && typeof entry.id === "string").map((entry) => Object.freeze({
                  id: entry.id,
                  label: entry.label,
                  state: entry.state,
                  identity: entry.identity && typeof entry.identity === "object" ? { email: entry.identity.email, plan: entry.identity.plan } : undefined,
                  error: typeof entry.error === "string" ? entry.error : undefined
                })));
                fetchedAt = clock();
                return "ready";
              }
              return isNotFound(response && response.error) ? "unavailable" : "error";
            }, (error) => (isNotFound({ message: messageOf(error) }) ? "unavailable" : "error"))
            .then((next) => {
              inflight = false;
              status = next;
              publish();
            }, () => {
              // Red de seguridad: un fallo al procesar las respuestas no puede dejar el refresco trabado.
              inflight = false;
              status = "error";
              publish();
            });
        },
        dispose() { disposed = true; }
      };
    }

    /**
     * Mounted picker instances, so `dsh:open-model-picker` opens the one the
     * user is looking at: the requested session's visible trigger, else the
     * most recently mounted visible trigger, else the last connected one.
     */
    function createHub() {
      let seq = 0;
      const entries = [];
      const connected = (entry) => {
        const node = entry.getTrigger();
        return !!node && node.isConnected !== false;
      };
      const visible = (entry) => {
        const node = entry.getTrigger();
        if (!node || node.isConnected === false) return false;
        if (node.checkVisibility?.({ visibilityProperty: true }) === false) return false;
        if (typeof node.getClientRects === "function") {
          try {
            return node.getClientRects().length > 0;
          } catch {
            return true;
          }
        }
        return true;
      };
      return {
        register(entry) {
          const record = Object.assign({}, entry, { seq: ++seq });
          entries.push(record);
          return () => {
            const at = entries.indexOf(record);
            if (at >= 0) entries.splice(at, 1);
          };
        },
        size: () => entries.length,
        pick(detail, visibleOnly = false) {
          const sessionId = detail && typeof detail.sessionId === "string" ? detail.sessionId : undefined;
          const usable = entries.filter((entry) => typeof entry.isAvailable !== "function" || entry.isAvailable());
          const latest = (list) => list.reduce((best, entry) => (best === null || entry.seq > best.seq ? entry : best), null);
          const shown = usable.filter(visible);
          if (sessionId !== undefined) {
            const match = latest(shown.filter((entry) => entry.sessionId === sessionId));
            if (match) return match;
          }
          return latest(shown) || (visibleOnly ? null : latest(usable.filter(connected)));
        },
        open(detail, visibleOnly = false) {
          const entry = this.pick(detail, visibleOnly);
          if (!entry) return false;
          entry.open(detail || {});
          return true;
        }
      };
    }

    const EMPTY_DIRECTORY = (() => {
      const state = Object.freeze({ current: null, routable: null, groups: [], failures: [], status: "idle", error: null });
      return { getSnapshot: () => state, subscribe: () => () => {} };
    })();

    function staticStore(value) {
      return { getSnapshot: () => value, subscribe: () => () => {} };
    }
    const EMPTY_META = staticStore(Object.freeze({ status: "unavailable", meta: Object.freeze({}) }));
    const EMPTY_ACCOUNTS = staticStore(Object.freeze({ status: "unavailable", accounts: Object.freeze([]) }));
    const EMPTY_ALLOW = staticStore(Object.freeze({ available: false, writable: false, enabled: false, allowed: Object.freeze([]), saving: false, reason: "unavailable" }));

    function ChevronIcon() {
      return h("svg", { className: "dmp-chevron", width: 12, height: 12, viewBox: "0 0 12 12", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M3 7.5 6 4.5l3 3" }));
    }

    /** Triángulo de aviso del disparador: el estado no se confía al color. */
    function WarnIcon() {
      return h("svg", { className: "dmp-trigger-warn-icon", width: 12, height: 12, viewBox: "0 0 12 12", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("path", { d: "M6 1.6 11 10.4H1z" }),
        h("path", { d: "M6 4.9v2.3" }));
    }

    function SearchIcon() {
      return h("svg", { className: "dmp-search-icon", width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.6, strokeLinecap: "round", "aria-hidden": "true" },
        h("circle", { cx: 7, cy: 7, r: 4.5 }),
        h("path", { d: "m10.5 10.5 3 3" }));
    }

    function GearIcon() {
      return h("svg", { width: 14, height: 14, viewBox: "0 0 16 16", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true" },
        h("circle", { cx: 8, cy: 8, r: 2.2 }),
        h("path", { d: "M8 1.8v1.6M8 12.6v1.6M14.2 8h-1.6M3.4 8H1.8M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1M12.4 12.4l-1.1-1.1M4.7 4.7 3.6 3.6" }));
    }

    function Switch(p) {
      return h("button", {
        type: "button",
        role: "switch",
        className: "dmp-switch",
        "aria-checked": p.checked ? "true" : "false",
        "aria-label": p.ariaLabel || p.label,
        "aria-disabled": p.disabled ? "true" : undefined,
        disabled: p.disabled === true,
        title: p.title,
        "data-switch": p.kind,
        "data-fast": p.kind === "fast" ? "" : undefined,
        onMouseDown: (event) => event.preventDefault(),
        onClick: p.onClick
      }, h("span", { className: "dmp-switch-track", "aria-hidden": "true" }), h("span", { className: "dmp-switch-label" }, p.label),
      typeof p.count === "number" && p.count > 0 ? h("span", { className: "dmp-switch-count", "aria-hidden": "true" }, String(p.count)) : null);
    }

    function EffortSegment(p) {
      return h("div", { className: "dmp-seg", role: "radiogroup", "aria-labelledby": p.labelledBy, "data-effort-group": p.group },
        p.choices.map((choice) => h("button", {
          key: choice.id === undefined ? "default" : "effort:" + choice.id,
          type: "button",
          role: "radio",
          className: "dmp-seg-btn",
          "data-effort": choice.id === undefined ? "" : choice.id,
          "aria-checked": p.chosen === choice.id ? "true" : "false",
          disabled: p.disabled,
          onMouseDown: (event) => event.preventDefault(),
          onClick: () => p.onPick(choice.id)
        }, choice.name)));
    }

    function allowTooltip(allowState) {
      switch (allowState && allowState.reason) {
        case "readonly": return labels.allowReadonly;
        case "loading": return labels.allowLoading;
        case "saving": return labels.allowSaving;
        case "unavailable": return labels.allowUnavailable;
        default: return undefined;
      }
    }

    /** Inline configuration under a row. Hook-free. */
    function RowConfig(p) {
      const row = p.row;
      const current = p.state.current;
      const isCurrent = !!current && keyOf(current.provider, current.model) === row.key;
      const choices = effortChoices(row.reasoning);
      const savedDefaultEffort = p.prefsState && p.prefsState.defaultEfforts ? p.prefsState.defaultEfforts[row.key] : undefined;
      // Un esfuerzo recordado que el modelo ya no ofrece no se muestra como elegido: nunca se enviaría.
      const effortIds = row.reasoning && Array.isArray(row.reasoning.efforts) ? row.reasoning.efforts.map((e) => e && e.id) : [];
      const offeredEffort = (value) => value !== undefined && (effortIds.length === 0 || effortIds.includes(value));
      const chosen = isCurrent
        ? effectiveEffort(current, row.reasoning)
        : savedDefaultEffort !== undefined && offeredEffort(savedDefaultEffort)
          ? savedDefaultEffort
          : row.reasoning ? row.reasoning.defaultEffort : undefined;
      const allowState = p.allowState || EMPTY_ALLOW.getSnapshot();
      const allowed = isAllowed(allowState.allowed, row);
      const allowDisabled = !allowState.writable || allowState.saving;
      const favList = Array.isArray(p.prefsState.favorites) ? p.prefsState.favorites : [];
      const favIndex = favList.indexOf(row.key);
      const favorite = favIndex >= 0;
      const hidden = p.prefsState.hidden.includes(row.key);
      const savedAlias = (p.prefsState.aliases && p.prefsState.aliases[row.key]) || "";
      // Borrador local del alias: se escribe en los ajustes al salir del campo o con Enter, no en cada
      // tecla (cada escritura mutaba los ajustes y rehacía el catálogo completo).
      const [aliasDraft, setAliasDraft] = React.useState(savedAlias);
      const aliasCommit = React.useRef(undefined);
      const aliasPending = React.useRef(undefined);
      React.useEffect(() => { setAliasDraft(savedAlias); }, [savedAlias]);
      React.useEffect(() => () => {
        // Cerrar el selector antes de los 300 ms no debe perder lo escrito: si el guardado
        // sigue pendiente se hace al desmontar (con blur o con el temporizador no hay nada que hacer).
        if (aliasCommit.current === undefined) return;
        clearTimeout(aliasCommit.current);
        aliasCommit.current = undefined;
        const pending = aliasPending.current;
        aliasPending.current = undefined;
        if (pending) pending.commit(pending.value);
      }, []);
      const commitAlias = (value) => {
        if (aliasCommit.current !== undefined) { clearTimeout(aliasCommit.current); aliasCommit.current = undefined; }
        if (value === savedAlias) return;
        p.onModelAlias(row.key, value);
      };
      aliasPending.current = { commit: commitAlias, value: aliasDraft };
      const queueAlias = (value) => {
        setAliasDraft(value);
        if (aliasCommit.current !== undefined) clearTimeout(aliasCommit.current);
        aliasCommit.current = setTimeout(() => { aliasCommit.current = undefined; commitAlias(value); }, 300);
      };
      const aliasValue = aliasDraft;
      const meta = metaFor(p.metaState, row);
      const fastState = p.fastState;
      const showFast = row.provider === CODEX_PROVIDER && !!fastState && fastState.writable === true && supportsFast(row.model, fastState.fastModels);
      const labelId = p.idBase + "-cfg-effort-" + p.index;
      const details = [];
      if (meta) {
        const context = formatContext(meta.contextWindow);
        if (context) details.push(labels.contextDetail(context));
        const output = formatContext(meta.maxTokens);
        if (output) details.push(labels.outputDetail(output));
        if (Array.isArray(meta.input) && meta.input.length > 0) details.push(meta.input.map(modalityLabel).join(" + "));
        if (row.provider !== CODEX_PROVIDER) {
          const price = formatPrice(meta.cost, meta.free);
          details.push(price ? labels.priceDetail(price) : labels.noPrice);
        }
      } else if (row.provider !== CODEX_PROVIDER && p.metaState && p.metaState.status === "ready") {
        details.push(labels.noPrice);
      }
      return h("div", { className: "dmp-config", role: "group", "aria-label": labels.configure(row.name), "data-config": row.key },
        details.length > 0 ? h("div", { className: "dmp-config-details" }, details.join(" · ")) : null,
        choices.length > 0 ? h("div", { className: "dmp-config-line" },
          h("span", { className: "dmp-config-label", id: labelId }, isCurrent ? labels.configEffort : labels.configEffortOther),
          h(EffortSegment, { labelledBy: labelId, group: "row", choices, chosen, disabled: p.busy, onPick: (id) => p.onRowEffort(row, id) })) : null,
        p.onModelAlias ? h("div", { className: "dmp-config-line" },
          h("span", { className: "dmp-config-label" }, labels.aliasLabel),
          h("input", {
            type: "text",
            className: "dmp-alias-input",
            "data-alias-input": row.key,
            placeholder: labels.aliasPlaceholder,
            "aria-label": labels.aliasLabel + ": " + row.name,
            value: aliasValue,
            onClick: (event) => event.stopPropagation(),
            onChange: (event) => queueAlias(event.target.value),
            onBlur: (event) => commitAlias(event.target.value),
            onKeyDown: (event) => {
              if (event.key !== "Enter") return;
              event.preventDefault();
              commitAlias(event.target.value);
            }
          })) : null,
        favorite && p.onMoveFavorite ? h("div", { className: "dmp-config-line dmp-prio-controls" },
          h("span", { className: "dmp-config-label" }, "Prioridad #" + (favIndex + 1)),
          h("button", { type: "button", className: "dmp-mini-btn", "data-prio-action": "up", disabled: favIndex === 0, onMouseDown: (e) => e.preventDefault(), onClick: () => p.onMoveFavorite(row.key, -1) }, "↑ Subir"),
          h("button", { type: "button", className: "dmp-mini-btn", "data-prio-action": "down", disabled: favIndex >= favList.length - 1, onMouseDown: (e) => e.preventDefault(), onClick: () => p.onMoveFavorite(row.key, 1) }, "↓ Bajar"),
          favIndex > 0 ? h("button", { type: "button", className: "dmp-mini-btn", "data-prio-action": "top", onMouseDown: (e) => e.preventDefault(), onClick: () => p.onMoveFavorite(row.key, "top") }, labels.prioTop) : null) : null,
        h("div", { className: "dmp-config-switches" },
          h(Switch, { kind: "favorite", label: labels.configFavorite, checked: favorite, onClick: () => p.onToggleFavorite(row.key) }),
          h(Switch, { kind: "hidden", label: labels.configHide, checked: hidden, onClick: () => p.onToggleHidden(row.key) }),
          h(Switch, { kind: "allow", label: labels.configAllow, checked: allowed, disabled: allowDisabled, title: allowTooltip(allowState), onClick: () => p.onToggleAllowed({ provider: row.provider, model: row.model }) }),
          showFast ? h(Switch, { kind: "fast", label: labels.configFast, ariaLabel: labels.fastAria, checked: fastState.speedMode === "fast", disabled: fastState.saving, onClick: () => p.onFast(fastState.speedMode === "fast" ? "standard" : "fast") }) : null));
    }

    function SubscriptionSection(p) {
      return h("section", { className: "dmp-sub", "data-section": "subscription", "aria-labelledby": p.idBase + "-sub-title" },
        h("div", { className: "dmp-section-title", id: p.idBase + "-sub-title" }, labels.subscriptionTitle),
        h("p", { className: "dmp-sub-note" }, labels.subscriptionNote),
        h("p", { className: "dmp-sub-note" }, "Los subagentes usan su propio ejecutor en CLDESH. Conectar una API externa es una ruta distinta y no autoriza todos los subagentes."),
        h("button", { type: "button", className: "dmp-link", onClick: p.onManageSubagents }, "Elegir proveedor y modelo para subagentes"),
        p.cards.length === 0 ? h("p", { className: "dmp-sub-note", role: "status" }, "No hay rutas de agentes registradas para mostrar. Revisa el catálogo en Subagentes o la instalación en Proveedores.") : null,
        p.cards.map((card) => h("div", { key: card.provider, className: "dmp-sub-card", "data-account": card.provider, "data-state": card.state },
          h("div", { className: "dmp-sub-head" },
            h("span", { className: "dmp-avatar", "aria-hidden": "true" }, initialOf(card.name)),
            h("span", { className: "dmp-sub-name" }, card.name),
            h("span", { className: "dmp-sub-state", role: "status", title: card.stateLabel },
              h("span", { className: "dmp-state-dot", "aria-hidden": "true" }),
              h("span", { className: "dmp-sub-state-text" }, card.stateLabel)),
            h("button", {
              type: "button",
              className: card.state === "connected" ? "dmp-link" : "dmp-btn-primary",
              "data-connect": card.provider,
              onMouseDown: (event) => event.preventDefault(),
              onClick: () => p.onConnect(card.provider)
            }, card.state === "connected" ? labels.manageAccount : card.state === "error" ? labels.reconnectAccount : labels.connectAccount)),
          h("ul", { className: "dmp-sub-agents" },
            card.agents.map((agent) => h("li", { key: agent.tool, className: "dmp-sub-agent" },
              h("span", { className: "dmp-name" }, agent.name),
              h("span", { className: "dmp-id" }, agent.selected ? "Autorizado para delegar" : "Sin autorizar")))))));
    }

    /** Popover body. Hook-free so it renders deterministically from props. */
    function PickerPanel(p) {
      const state = p.state;
      const current = state.current;
      const currentKey = current ? keyOf(current.provider, current.model) : null;
      const busy = state.status === "selecting";
      const query = p.query || "";
      const view = p.view || VIEW_ALL;
      const resolved = findCurrent(state.groups, current);
      const reasoning = resolved ? resolved.model.reasoning : undefined;
      const efforts = effortChoices(reasoning);
      const chosenEffort = effectiveEffort(current, reasoning);
      const showFast = fastVisible(current, p.fastState);
      const fastOn = showFast && p.fastState.speedMode === "fast";
      const activeRow = p.flat[p.active];
      const listId = p.idBase + "-list";
      const favorites = new Set(p.prefsState.favorites);
      const rail = Array.isArray(p.rail) ? p.rail : [];
      const subscription = Array.isArray(p.subscription) ? p.subscription : [];
      const tokens = tokensOf(query);
      const failures = Array.isArray(state.failures) ? state.failures : [];
      const viewProvider = providerOfView(view);

      const messages = [];
      const hasGroups = Array.isArray(state.groups) && state.groups.length > 0;
      if (state.status === "loading" && !hasGroups) {
        messages.push(h("div", { key: "loading", className: "dmp-msg", "data-kind": "status", role: "status" }, h("span", null, h("span", { className: "cldesh-ui-spinner", "aria-hidden": "true" }), labels.loading)));
      }
      // Un `status: "error"` sin motivo legible dejaba el panel en blanco: el aviso y el reintento van igual.
      if (state.status === "error") {
        const reason = typeof state.error === "string" && state.error !== "" ? labels.error(state.error) : labels.loadFailed;
        messages.push(h("div", { key: "error", className: "dmp-msg", "data-kind": "error", role: "alert" },
          h("span", null, reason),
          h("button", { type: "button", className: "dmp-retry", onClick: p.onRetry }, labels.retry)));
      }
      if (p.notice) {
        const notice = typeof p.notice === "string" ? { text: p.notice, kind: "error" } : p.notice;
        messages.push(h("div", {
          key: "notice",
          className: "dmp-msg",
          "data-kind": notice.kind === "info" ? "info" : "error",
          role: notice.kind === "info" ? "status" : "alert"
        },
          h("span", null, notice.text),
          typeof p.onDismissNotice === "function"
            ? h("button", { type: "button", className: "dmp-retry", "aria-label": "Cerrar aviso", title: "Cerrar aviso", onMouseDown: (e) => e.preventDefault(), onClick: p.onDismissNotice }, "×")
            : null));
      }
      for (const failure of failures) {
        if (!failure || (viewProvider !== null && failure.id !== viewProvider) || view === VIEW_SUBSCRIPTION) continue;
        messages.push(h("div", { key: "failure:" + failure.id, className: "dmp-msg", "data-kind": "failure", role: "alert" },
          h("span", null, labels.failure(failure.name || failure.id, failure.message)),
          h("button", { type: "button", className: "dmp-retry", onClick: p.onRetry }, labels.retry)));
      }

      // Búsquedas por fila en Map/Set (antes indexOf/includes sobre las listas en cada fila).
      const favList = Array.isArray(p.prefsState.favorites) ? p.prefsState.favorites : [];
      const favIndex = new Map(favList.map((key, index) => [key, index]));
      const hiddenKeys = new Set(Array.isArray(p.prefsState.hidden) ? p.prefsState.hidden : []);
      const hitTokens = parseQueryFilters(query).textTokens;
      const renderRow = (row, section) => {
        const flatIndex = p.flatIndexByRowId.get(section.id + "|" + row.key);
        const active = flatIndex === p.active;
        const isCurrent = row.key === currentKey;
        const favIdx = favIndex.has(row.key) ? favIndex.get(row.key) : -1;
        const starred = favIdx >= 0;
        const prioRank = row.priorityRank !== undefined ? row.priorityRank : starred ? favIdx + 1 : undefined;
        const isHidden = !!(row.hidden || hiddenKeys.has(row.key));
        const rowId = section.id + "|" + row.key;
        const configOpen = p.configRowId === rowId;
        const badges = badgesFor(row, metaFor(p.metaState, row));
        const connection = providerConnectionOf(p.accountsState, row.provider);
        const out = [h("div", {
          key: rowId,
          id: p.idBase + "-opt-" + flatIndex,
          role: "option",
          className: "dmp-row",
          "aria-selected": active ? "true" : "false",
          "aria-checked": isCurrent ? "true" : "false",
          "aria-disabled": busy ? "true" : undefined,
          "aria-expanded": configOpen ? "true" : "false",
          "data-active": active ? "" : undefined,
          "data-current": isCurrent ? "" : undefined,
          "data-hidden": isHidden ? "" : undefined,
          "data-priority": prioRank !== undefined ? String(prioRank) : undefined,
          "data-row-index": flatIndex,
          "data-row-id": rowId,
          title: row.description ? row.name + ": " + row.description : row.name,
          onMouseMove: () => {
            if (!active && flatIndex !== undefined) p.onActive(flatIndex);
          },
          onMouseDown: (event) => {
            if (event && typeof event.preventDefault === "function") event.preventDefault();
            if (!active && flatIndex !== undefined) p.onActive(flatIndex);
          },
          onContextMenu: (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (flatIndex !== undefined) p.onActive(flatIndex);
            if (p.onConfig) p.onConfig(rowId, true);
          },
          onClick: (event) => {
            if (event && event.target && typeof event.target.closest === "function" && event.target.closest("button,input")) return;
            if (!busy) p.onChoose(row);
          }
        },
          h("span", { className: "dmp-check", "aria-hidden": "true" }, isCurrent ? "✓" : ""),
          prioRank !== undefined ? h("span", { className: "dmp-rank", "data-rank": String(prioRank), title: "Prioridad #" + prioRank, "aria-hidden": "true" }, "#" + prioRank) : null,
          h("span", { className: "dmp-copy" },
            h("span", { className: "dmp-row-head" },
              h("span", { className: "dmp-name" }, highlighted(row.name, hitTokens)),
              row.name !== row.model ? h("span", { className: "dmp-id" }, highlighted(row.model, hitTokens)) : null),
            h("span", { className: "dmp-badges" },
            // La credencial es un dato del proveedor: en su grupo se dice una vez, en el encabezado.
            // En Favoritos y Recientes, donde se mezclan proveedores, el punto de la insignia de proveedor
            // lleva el estado y el `title` lo explica, sin gastar una píldora por fila.
            section.pinned ? h("span", {
              className: "dmp-badge dmp-badge-prov",
              "data-badge": "provider",
              "data-connection": connection.state,
              title: row.providerName + " · " + connection.text + ". " + connection.detail
            }, row.providerName) : null,
            row.preferredEffort ? h("span", { className: "dmp-badge dmp-badge-reason", "data-badge": "preferred-effort" }, row.preferredEffort) : null,
            isHidden ? h("span", { className: "dmp-badge", "data-badge": "hidden" }, labels.hiddenBadge) : null,
            badges.map((badge) => h("span", { key: badge.kind, className: "dmp-badge" + (badge.kind === "reason" ? " dmp-badge-reason" : ""), "data-badge": badge.kind }, badge.text)))),
          connection.state === "missing" ? h("button", {
            type: "button", className: "dmp-link", "data-connect-provider": row.provider,
            title: connection.detail, "aria-label": "Conectar " + row.providerName,
            onMouseDown: (event) => event.preventDefault(),
            onClick: (event) => { event.stopPropagation(); p.onConnect && p.onConnect(row.provider); },
          }, "Conectar") : null,
          starred && p.onMoveFavorite ? h("button", {
            type: "button",
            className: "dmp-prio-btn",
            "data-prio": "up",
            tabIndex: -1,
            disabled: favIdx <= 0,
            "aria-label": labels.prioUp + ": " + row.name,
            title: labels.prioUp,
            onMouseDown: (event) => event.preventDefault(),
            onClick: (event) => {
              event.stopPropagation();
              p.onMoveFavorite(row.key, -1);
            }
          }, "↑") : null,
          starred && p.onMoveFavorite ? h("button", {
            type: "button",
            className: "dmp-prio-btn",
            "data-prio": "down",
            tabIndex: -1,
            disabled: favIdx >= favList.length - 1,
            "aria-label": labels.prioDown + ": " + row.name,
            title: labels.prioDown,
            onMouseDown: (event) => event.preventDefault(),
            onClick: (event) => {
              event.stopPropagation();
              p.onMoveFavorite(row.key, 1);
            }
          }, "↓") : null,
          h("button", {
            type: "button",
            className: "dmp-star",
            tabIndex: -1,
            "aria-pressed": starred ? "true" : "false",
            "aria-label": (starred ? labels.favRemove : labels.favAdd) + ": " + row.name,
            title: (starred ? labels.favRemove : labels.favAdd) + " (Ctrl+F)",
            onMouseDown: (event) => event.preventDefault(),
            onClick: (event) => {
              event.stopPropagation();
              p.onToggleFavorite(row.key);
            }
          }, starred ? "★" : "☆"),
          p.onToggleHidden ? h("button", {
            type: "button",
            className: "dmp-hide-btn",
            "data-hide-row": row.key,
            tabIndex: -1,
            "aria-pressed": isHidden ? "true" : "false",
            "aria-label": (isHidden ? labels.quickRestore : labels.quickHide) + ": " + row.name,
            title: isHidden ? labels.quickRestore : labels.quickHide,
            onMouseDown: (event) => event.preventDefault(),
            onClick: (event) => {
              event.stopPropagation();
              p.onToggleHidden(row.key);
            }
          }, isHidden ? "↺" : "✕") : null,
          h("button", {
            type: "button",
            className: "dmp-gear",
            tabIndex: -1,
            "aria-pressed": configOpen ? "true" : "false",
            "aria-label": labels.configure(row.name),
            title: labels.configure(row.name) + " (Ctrl+,)",
            onMouseDown: (event) => event.preventDefault(),
            onClick: (event) => {
              event.stopPropagation();
              if (p.onConfig) p.onConfig(section.id + "|" + row.key);
            }
          }, h(GearIcon)))];
        if (configOpen) {
          out.push(h(RowConfig, Object.assign({ key: rowId + ":config", row, index: flatIndex, busy }, {
            idBase: p.idBase,
            state,
            prefsState: p.prefsState,
            metaState: p.metaState,
            fastState: p.fastState,
            allowState: p.allowState,
            onRowEffort: p.onRowEffort,
            onToggleFavorite: p.onToggleFavorite,
            onMoveFavorite: p.onMoveFavorite,
            onToggleHidden: p.onToggleHidden,
            onToggleAllowed: p.onToggleAllowed,
            onModelAlias: p.onModelAlias,
            onFast: p.onFast
          })));
        }
        return out;
      };

      const capabilityActive = !!p.capabilityFilter && p.capabilityFilter !== "all";
      const showSubscription = view === VIEW_SUBSCRIPTION || (view === VIEW_ALL && !capabilityActive && subscription.length > 0);
      let empty = null;
      // Con catálogo a la vista, un filtro sin resultados lo dice aunque haya una carga en curso: antes esa
      // combinación dejaba la lista en blanco. La carga sin catálogo es el único estado que la reemplaza.
      const blankLoad = state.status === "loading" && !hasGroups;
      if (!showSubscription && p.sections.length === 0 && !blankLoad && state.status !== "error") {
        let text = labels.noModels;
        let exit = null;
        // Ningún estado vacío deja a la persona sin salida: hay un botón para volver a una vista con filas.
        const exitButton = (action, label, onClick) => h("button", {
          type: "button",
          className: "dmp-empty-action",
          "data-action": action,
          onMouseDown: (event) => event.preventDefault(),
          onClick
        }, label);
        const returnToSearch = (change) => () => {
          change();
          focusEl(p.searchRef?.current);
        };
        if (tokens.length > 0) {
          text = labels.noResults(query.trim());
          if (typeof p.onQuery === "function") exit = exitButton("clear-search", labels.clearSearch, returnToSearch(() => p.onQuery("")));
        } else if (capabilityActive) {
          text = "No hay modelos que cumplan este filtro.";
          if (typeof p.onCapabilityFilter === "function") exit = exitButton("clear-capability", "Quitar filtro", returnToSearch(() => p.onCapabilityFilter("all")));
        } else if (view === VIEW_FAVORITES) {
          text = labels.noFavorites;
          if (typeof p.onView === "function") exit = exitButton("show-all", labels.showAllModels, returnToSearch(() => p.onView(VIEW_ALL)));
        } else if (view === VIEW_RECENTS) {
          text = labels.noRecents;
          if (typeof p.onView === "function") exit = exitButton("show-all", labels.showAllModels, returnToSearch(() => p.onView(VIEW_ALL)));
        } else if (typeof p.onConnect === "function") {
          exit = exitButton("empty-connect", labels.connect, () => p.onConnect(viewProvider ?? undefined));
        }
        empty = h("div", { className: "dmp-empty" }, text, exit);
      }
      const remaining = Math.max(0, (p.total || 0) - (p.shown || 0));

      const railItem = (item) => {
        const pressed = item.id === view;
        return h("button", {
          key: item.id,
          type: "button",
          className: "dmp-rail-item",
          "data-rail": item.id,
          "data-kind": item.kind,
          "aria-pressed": pressed ? "true" : "false",
          tabIndex: pressed ? 0 : -1,
          title: item.failed && item.failure ? item.label + ": " + item.failure : item.label,
          onMouseDown: (event) => event.preventDefault(),
          onClick: () => p.onView(item.id)
        },
          h("span", { className: "dmp-rail-label" }, item.label),
          item.current ? h("span", { className: "dmp-rail-current", "aria-hidden": "true" }) : null,
          item.failed ? h("span", { className: "dmp-dot-err", "data-failed": "", "aria-label": labels.error(item.failure || "") }) : null,
          h("span", { className: "dmp-rail-count" }, String(item.count)));
      };
      const fixedRail = rail.filter((item) => item.kind === "pinned" || item.kind === "all");
      const providerRail = rail.filter((item) => item.kind === "provider");
      const subRail = rail.filter((item) => item.kind === "subscription");

      const style = Object.assign({}, p.position || {});
      delete style.narrow;
      const narrow = !!(p.position && p.position.narrow);

      const capFilter = p.capabilityFilter || "all";
      const totalHiddenCount = (p.hiddenCount || 0) + (Array.isArray(p.prefsState.hiddenProviders) ? p.prefsState.hiddenProviders.length : 0);

      const footer = [];
      if (efforts.length > 0 || showFast) {
        footer.push(h("div", { key: "current", className: "dmp-foot-row" },
          efforts.length > 0 ? h("div", { className: "dmp-foot-group" },
            h("span", { className: "dmp-foot-label", id: p.idBase + "-effort" }, labels.effort),
            h(EffortSegment, { labelledBy: p.idBase + "-effort", group: "current", choices: efforts, chosen: chosenEffort, disabled: busy, onPick: p.onEffort })) : null,
          showFast ? h(Switch, { kind: "fast", label: labels.fast, ariaLabel: labels.fastAria, checked: fastOn, disabled: p.fastState.saving, onClick: () => p.onFast(fastOn ? "standard" : "fast") }) : null));
      }
      footer.push(h("div", { key: "actions", className: "dmp-foot-row" },
        h("button", { type: "button", className: "dmp-link", "data-action": "connect", onMouseDown: (event) => event.preventDefault(), onClick: () => p.onConnect && p.onConnect(undefined) }, labels.connect),
        h("button", { type: "button", className: "dmp-link", "data-action": "refresh", disabled: !!p.refreshing, "aria-busy": p.refreshing ? "true" : undefined, onMouseDown: (event) => event.preventDefault(), onClick: p.onRefresh }, p.refreshing ? [h("span", { key: "s", className: "cldesh-ui-spinner", "aria-hidden": "true" }), " ", labels.refreshing] : labels.refresh),
        // Las tres teclas de uso diario quedan a la vista; la lista completa, en «Atajos».
        h("span", { className: "dmp-hints-short", "aria-hidden": "true" }, labels.hintsShort),
        h("details", { className: "dmp-help" },
          h("summary", { className: "dmp-help-btn", tabIndex: 0, title: labels.hints }, labels.shortcuts),
          h("p", { className: "dmp-hints" }, labels.hints))));
      footer.push(h("div", { key: "switches", className: "dmp-foot-row" },
        h(Switch, { kind: "show-hidden", label: labels.showHidden, count: totalHiddenCount, checked: !!p.showHidden, onClick: p.onShowHidden }),
        // Restaurar es la vuelta atrás de «Mostrar ocultos»: aparece cuando esa lista está a la vista.
        totalHiddenCount > 0 && p.onClearHidden && p.showHidden ? h("button", { type: "button", className: "dmp-link", "data-action": "restore-all-hidden", title: labels.restoreAllHidden + " (" + totalHiddenCount + ")", onMouseDown: (event) => event.preventDefault(), onClick: p.onClearHidden }, labels.restoreAllHidden) : null,
        p.onTogglePrioritizeInGroups ? h(Switch, { kind: "prioritize-in-groups", label: labels.prioritizeInGroupsLabel, checked: p.prefsState.prioritizeInGroups !== false, onClick: () => p.onTogglePrioritizeInGroups(p.prefsState.prioritizeInGroups === false) }) : null));

      const renderSectionHeader = (section) => {
        const countEl = h("span", { className: "dmp-section-count", "aria-hidden": "true" }, String(section.rows.length));
        if (section.pinned || !section.providerId) {
          return h("div", { className: "dmp-section-head dmp-section-head-plain" },
            h("div", { className: "dmp-section-title", id: p.idBase + "-sec-" + section.id }, section.title),
            countEl);
        }
        const isProvPinned = Array.isArray(p.prefsState.pinnedProviders) && p.prefsState.pinnedProviders.includes(section.providerId);
        const isProvHidden = Array.isArray(p.prefsState.hiddenProviders) && p.prefsState.hiddenProviders.includes(section.providerId);
        const rawGroup = (state.groups || []).find((g) => g && g.id === section.providerId);
        // Un solo aviso de credencial por proveedor, en su encabezado, en vez de repetirlo en cada fila.
        const connection = providerConnectionOf(p.accountsState, section.providerId);
        return h("div", { className: "dmp-section-head" },
          h("div", { className: "dmp-section-title-wrap" },
            h("div", { className: "dmp-section-title", id: p.idBase + "-sec-" + section.id }, section.title),
            isProvPinned ? h("span", { className: "dmp-badge dmp-badge-reason" }, "Fijado") : null,
            countEl,
            h("span", { className: "dmp-sec-conn", "data-connection": connection.state, title: connection.detail },
              h("span", { className: "dmp-sec-conn-dot", "aria-hidden": "true" }),
              connectionShortText(connection.state))),
          h("div", { className: "dmp-section-actions" },            p.onTogglePinnedProvider ? h("button", {
              type: "button",
              className: "dmp-sec-btn",
              "data-sec-action": "pin-provider",
              "data-provider": section.providerId,
              "aria-pressed": isProvPinned ? "true" : "false",
              title: isProvPinned ? labels.unpinProvider : labels.pinProvider,
              onMouseDown: (e) => e.preventDefault(),
              onClick: () => p.onTogglePinnedProvider(section.providerId)
            }, "Fijar") : null,
            p.onKeepOnlyFavorites && rawGroup ? h("button", {
              type: "button",
              className: "dmp-sec-btn",
              "data-sec-action": "keep-only-favs",
              "data-provider": section.providerId,
              title: labels.keepOnlyFavsTitle,
              onMouseDown: (e) => e.preventDefault(),
              onClick: () => p.onKeepOnlyFavorites(rawGroup)
            }, labels.keepOnlyFavs) : null,
            p.onToggleHiddenProvider ? h("button", {
              type: "button",
              className: "dmp-sec-btn",
              "data-sec-action": "hide-provider",
              "data-provider": section.providerId,
              title: isProvHidden ? labels.restoreProvider : labels.hideProvider,
              onMouseDown: (e) => e.preventDefault(),
              onClick: () => p.onToggleHiddenProvider(section.providerId)
            }, isProvHidden ? "Restaurar" : "Ocultar") : null));
      };

      return h("div", {
        ref: p.panelRef,
        id: p.idBase + "-dialog",
        className: "dmp-panel",
        role: "dialog",
        "aria-label": labels.dialog,
        "aria-busy": state.status === "loading" || busy ? "true" : "false",
        "data-plugin": PLUGIN,
        "data-narrow": narrow ? "" : undefined,
        "data-placement": p.position && p.position.placement ? p.position.placement : "above",
        style,
        onKeyDown: p.onKeyDown,
        onBlur: p.onBlur
      },
        h("div", { className: "dmp-body" },
          h("nav", { ref: p.railRef, className: "dmp-rail", role: "toolbar", "aria-orientation": narrow ? "horizontal" : "vertical", "aria-label": labels.rail },
            fixedRail.map(railItem),
            providerRail.length > 0 ? h("div", { className: "dmp-rail-head", "aria-hidden": "true" }, labels.railProviders) : null,
            providerRail.map(railItem),
            subRail.length > 0 ? h("div", { className: "dmp-rail-sep", "aria-hidden": "true" }) : null,
            subRail.map(railItem)),
          h("div", { className: "dmp-main" },
            h("div", { className: "dmp-head" },
              h("div", { className: "dmp-head-main" },
                h("label", {
                  className: "dmp-search-wrap",
                  onClick: (event) => event && typeof event.stopPropagation === "function" && event.stopPropagation()
                },
                  h(SearchIcon),
                  h("input", {
                    ref: p.searchRef,
                    className: "dmp-search",
                    type: "text",
                    role: "combobox",
                    autoComplete: "off",
                    spellCheck: false,
                    placeholder: labels.search,
                    "aria-label": labels.searchAria,
                    "aria-expanded": "true",
                    "aria-controls": listId,
                    "aria-autocomplete": "list",
                    "aria-activedescendant": activeRow ? p.idBase + "-opt-" + activeRow.index : undefined,
                    value: query,
                    onClick: (event) => event && typeof event.stopPropagation === "function" && event.stopPropagation(),
                    onChange: (event) => p.onQuery(event.target.value)
                  }),
                  query.length > 0 && typeof p.onQuery === "function" ? h("button", {
                    type: "button",
                    className: "dmp-search-clear",
                    "data-action": "clear-search-input",
                    "aria-label": labels.clearSearch,
                    title: labels.clearSearch,
                    onMouseDown: (event) => event.preventDefault(),
                    onClick: (event) => {
                      event.stopPropagation();
                      p.onQuery("");
                      if (p.searchRef && p.searchRef.current && typeof p.searchRef.current.focus === "function") {
                        p.searchRef.current.focus({ preventScroll: true });
                      }
                    }
                  }, "✕") : null),
                h("div", { className: "dmp-cap-bar", role: "toolbar", "aria-label": "Filtros de capacidad" },
                  CAPABILITY_FILTERS.map((f) => h("button", {
                    key: f.id,
                    type: "button",
                    className: "dmp-cap-chip",
                    "data-cap-filter": f.id,
                    "aria-pressed": capFilter === f.id ? "true" : "false",
                    onMouseDown: (e) => e.preventDefault(),
                    onClick: () => p.onCapabilityFilter && p.onCapabilityFilter(capFilter === f.id && f.id !== "all" ? "all" : f.id)
                  }, f.label)),
                  tokens.length > 0 && p.onHideMatching ? h("button", {
                    type: "button",
                    className: "dmp-cap-chip dmp-cap-hide-match",
                    "data-action": "hide-matching",
                    onMouseDown: (e) => e.preventDefault(),
                    onClick: () => p.onHideMatching(query)
                  }, labels.hideMatching(query.trim())) : null)),
              p.onClosePanel ? h("button", {
                type: "button",
                className: "dmp-close",
                "data-action": "close",
                "aria-label": labels.closePanel,
                title: labels.closePanel + " (Esc)",
                onMouseDown: (event) => event.preventDefault(),
                onClick: () => p.onClosePanel()
              }, "✕") : null),
            messages.length > 0 ? h("div", { className: "dmp-messages" }, messages) : null,
            h("div", { ref: p.listRef, className: "dmp-scroll" },
              h("div", { id: listId, className: "dmp-list", role: "listbox", "aria-label": labels.models },
                p.sections.map((section) => h("div", { key: section.id, className: "dmp-section", role: "group", "aria-labelledby": p.idBase + "-sec-" + section.id, "data-section": section.id },
                  renderSectionHeader(section),
                  section.rows.map((row) => renderRow(row, section))))),
              empty,
              remaining > 0 ? h("button", { type: "button", className: "dmp-more", "data-action": "more", onMouseDown: (event) => event.preventDefault(), onClick: p.onMore }, labels.showMore(remaining)) : null,
              showSubscription ? h(SubscriptionSection, { idBase: p.idBase, cards: subscription, onConnect: p.onConnect, onManageSubagents: p.onManageSubagents }) : null))),
        h("div", { ref: p.footRef, className: "dmp-foot" }, footer));
    }

    function useStore(store) {
      const subscribe = React.useCallback((listener) => store.subscribe(listener), [store]);
      const get = React.useCallback(() => store.getSnapshot(), [store]);
      return React.useSyncExternalStore(subscribe, get, get);
    }

    const HIDDEN_POSITION = { visibility: "hidden", left: 0, top: 0 };
    const EMPTY_LIST = Object.freeze([]);

    /** Fixed placement anchored above the trigger (below when there is no room). */
    function placePanel(rect, vw, vh, opts) {
      const providerCount = opts && typeof opts.providerCount === "number" ? opts.providerCount : null;
      const compact = providerCount !== null && providerCount <= 4;
      const mobile = vw < 640;
      const maxWidth = compact ? 580 : 660;
      const width = Math.max(0, Math.min(maxWidth, vw - 16));
      const left = Math.min(Math.max(8, rect.left), Math.max(8, vw - width - 8));
      const spaceAbove = rect.top - 16;
      const spaceBelow = vh - rect.bottom - 16;
      const cap = Math.min(compact ? 540 : 560, vh * 0.76);
      const above = spaceAbove >= cap || spaceAbove >= spaceBelow;
      const narrow = mobile || compact;
      // En teléfono el panel se abre como hoja (68vh dejaba la lista en dos renglones).
      if (mobile && vh <= 1000) {
        return { left, width, top: 8, bottom: 8, height: vh - 16, maxHeight: vh - 16, narrow: true, sheet: true, placement: "sheet" };
      }
      return above
        ? { left, width, bottom: vh - rect.top + 8, maxHeight: Math.max(160, Math.min(cap, spaceAbove)), narrow, placement: "above" }
        : { left, width, top: rect.bottom + 8, maxHeight: Math.max(160, Math.min(cap, spaceBelow)), narrow, placement: "below" };
    }

    /** Misma geometría: un resize o scroll sin movimiento no debe cambiar el estado ni re-renderizar. */
    function samePosition(a, b) {
      if (!a || !b) return a === b;
      return a.left === b.left && a.width === b.width && a.top === b.top && a.bottom === b.bottom
        && a.height === b.height && a.maxHeight === b.maxHeight && a.narrow === b.narrow
        && a.sheet === b.sheet && a.placement === b.placement;
    }

    function routesOf(groups) {
      const routes = [];
      for (const group of Array.isArray(groups) ? groups : []) {
        for (const model of group && Array.isArray(group.models) ? group.models : []) {
          if (model && model.id) routes.push({ provider: group.id, model: model.id });
        }
      }
      return routes;
    }

    function isPrintable(event) {
      return !!event.key && event.key.length === 1 && event.key !== " " && !event.ctrlKey && !event.metaKey && !event.altKey;
    }

    // Trampa de foco copiada de dsh-providers: Tab no saca el foco del panel abierto.
    const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

    function focusEl(el) {
      if (el && typeof el.focus === "function") {
        try {
          el.focus({ preventScroll: true });
        } catch (_) { /* elemento desmontado */ }
      }
    }

    /**
     * Tab en el último control vuelve al primero y Mayús+Tab en el primero vuelve
     * al último, sin cerrar el panel ni dejar el foco en body. Si el foco ya está
     * fuera del panel, Tab lo devuelve al primer control y Mayús+Tab al último.
     * Sin controles enfocables, Tab no mueve el foco. Devuelve true si consumió el evento.
     */
    function trapFocusTab(event, panel) {
      if (!event || (event.nativeEvent && event.nativeEvent.isComposing) || event.isComposing) return false;
      if (event.key !== "Tab") return false;
      if (!panel || typeof panel.querySelectorAll !== "function") return false;
      const items = Array.from(panel.querySelectorAll(FOCUSABLE)).filter((el) => !el.closest || !el.closest("[hidden]"));
      if (items.length === 0) {
        if (typeof event.preventDefault === "function") event.preventDefault();
        return true;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = typeof document !== "undefined" ? document.activeElement : null;
      const inside = current && typeof panel.contains === "function" && panel.contains(current);
      if (event.shiftKey && (current === first || !inside)) {
        if (typeof event.preventDefault === "function") event.preventDefault();
        focusEl(last);
        return true;
      }
      if (!event.shiftKey && (current === last || !inside)) {
        if (typeof event.preventDefault === "function") event.preventDefault();
        focusEl(first);
        return true;
      }
      return false;
    }

    /** The composer seat occupant (`conversation.input.model`). */
    function ModelPicker(props) {
      const available = props.available !== false;
      const directory = props.directory || EMPTY_DIRECTORY;
      const prefs = props.pickerPrefs;
      const fast = props.pickerFast;
      const metaStore = props.pickerMeta || EMPTY_META;
      const accountsStore = props.pickerAccounts || EMPTY_ACCOUNTS;
      const allowStore = props.pickerAllow || EMPTY_ALLOW;
      const state = useStore(directory);
      const prefsState = useStore(prefs);
      const fastState = useStore(fast);
      const metaState = useStore(metaStore);
      const accountsState = useStore(accountsStore);
      const allowState = useStore(allowStore);
      const [open, setOpen] = React.useState(false);
      const [query, setQuery] = React.useState("");
      const [view, setView] = React.useState(VIEW_ALL);
      const [capabilityFilter, setCapabilityFilter] = React.useState("all");
      const [active, setActive] = React.useState(0);
      const [configRowId, setConfigRowId] = React.useState(null);
      const [showHidden, setShowHidden] = React.useState(false);
      const [limit, setLimit] = React.useState(RENDER_LIMIT);
      const [position, setPosition] = React.useState(null);
      const [notice, setNotice] = React.useState(null);
      const [refreshing, setRefreshing] = React.useState(false);
      const rootRef = React.useRef(null);
      const triggerRef = React.useRef(null);
      const panelRef = React.useRef(null);
      const searchRef = React.useRef(null);
      const railRef = React.useRef(null);
      const listRef = React.useRef(null);
      const footRef = React.useRef(null);
      const mountedRef = React.useRef(true);
      const openRef = React.useRef(null);
      const keyboardNavRef = React.useRef(false);
      const selectingRef = React.useRef(false);
      const availableRef = React.useRef(available);
      availableRef.current = available;
      // Generación de apertura/cierre: cada abrir o cerrar la invalida para que la respuesta
      // tardía de una petición ya enviada no cierre la apertura nueva, no robe su foco ni
      // inyecte su error. La petición en sí no se cancela ni se repite.
      const generationRef = React.useRef(0);
      const bumpGeneration = () => { generationRef.current += 1; };
      const idBase = "dmp" + String(React.useId()).replace(/[^a-zA-Z0-9_-]/g, "");

      const groups = state.groups;
      const current = state.current;
      const currentKey = current ? keyOf(current.provider, current.model) : null;
      // Con el selector cerrado no se arma la lista ni el riel: cada cambio de catálogo, metadatos, cuentas
      // o preferencias recalculaba miles de filas en cada composer abierto.
      const allSections = React.useMemo(() => (!open ? EMPTY_LIST : buildSections(groups, {
        query,
        view,
        capabilityFilter,
        favorites: prefsState.favorites,
        recents: prefsState.recents,
        hidden: prefsState.hidden,
        hiddenProviders: prefsState.hiddenProviders,
        pinnedProviders: prefsState.pinnedProviders,
        prioritizeInGroups: prefsState.prioritizeInGroups,
        defaultEfforts: prefsState.defaultEfforts,
        aliases: prefsState.aliases,
        allowedRoutes: allowState.allowed,
        metaState,
        showHidden,
        // El mismo tope que se dibuja limita cuántas filas se arman.
        limit
      })), [open, groups, query, view, capabilityFilter, prefsState, allowState, metaState, showHidden, limit]);
      const limited = React.useMemo(() => limitSections(allSections, limit), [allSections, limit]);
      const sections = limited.sections;
      const flat = React.useMemo(() => flattenForKeyboard(sections), [sections]);
      const flatIndexByRowId = React.useMemo(() => new Map(flat.map((row) => [row.rowId, row.index])), [flat]);
      const rail = React.useMemo(() => (!open ? EMPTY_LIST : buildRail(groups, {
        query,
        capabilityFilter,
        allowedRoutes: allowState.allowed,
        metaState,
        favorites: prefsState.favorites,
        recents: prefsState.recents,
        hidden: prefsState.hidden,
        hiddenProviders: prefsState.hiddenProviders,
        pinnedProviders: prefsState.pinnedProviders,
        prioritizeInGroups: prefsState.prioritizeInGroups,
        defaultEfforts: prefsState.defaultEfforts,
        aliases: prefsState.aliases,
        showHidden,
        failures: state.failures,
        accounts: accountsState,
        currentProvider: current ? current.provider : null
      })), [open, groups, query, capabilityFilter, allowState, metaState, prefsState, showHidden, state.failures, accountsState, current]);
      const subscription = React.useMemo(() => (!open ? EMPTY_LIST : buildSubscription(accountsState, query)), [open, accountsState, query]);
      const hiddenCount = prefsState.hidden.length;

      React.useEffect(() => {
        mountedRef.current = true;
        return () => {
          mountedRef.current = false;
          bumpGeneration();
        };
      }, []);

      // Register with the hub so `dsh:open-model-picker` / `/models` can open this instance.
      React.useEffect(() => {
        const hub = props.pickerHub;
        if (!hub || typeof hub.register !== "function") return undefined;
        return hub.register({
          sessionId: props.sessionId,
          getTrigger: () => triggerRef.current,
          isAvailable: () => availableRef.current,
          open: (detail) => {
            if (typeof openRef.current === "function") openRef.current(detail);
          }
        });
      }, [props.pickerHub, props.sessionId]);

      // Outside mousedown closes.
      React.useEffect(() => {
        if (!open) return undefined;
        const onDown = (event) => {
          const target = event.target;
          if (rootRef.current && rootRef.current.contains(target)) return;
          if (panelRef.current && panelRef.current.contains(target)) return;
          bumpGeneration();
          setOpen(false);
        };
        document.addEventListener("mousedown", onDown, true);
        return () => document.removeEventListener("mousedown", onDown, true);
      }, [open]);

      const focusSearchInput = () => {
        const el = searchRef.current || (panelRef.current && typeof panelRef.current.querySelector === "function" ? panelRef.current.querySelector(".dmp-search") : null);
        if (el && typeof el.focus === "function") {
          try { el.focus({ preventScroll: true }); } catch (_) { el.focus(); }
          return true;
        }
        return false;
      };

      const computeTriggerPosition = () => {
        if (typeof window === "undefined" || !triggerRef.current || typeof triggerRef.current.getBoundingClientRect !== "function") return null;
        const rect = triggerRef.current.getBoundingClientRect();
        if (!rect) return null;
        return placePanel(rect, window.innerWidth || 1280, window.innerHeight || 800, { providerCount: groups.length });
      };

      // Anchor above the trigger (below when there is no room), fixed position.
      React.useLayoutEffect(() => {
        if (!open) {
          setPosition(null);
          return undefined;
        }
        const place = () => {
          const nextPos = computeTriggerPosition();
          if (!nextPos) return;
          setPosition((previous) => (samePosition(previous, nextPos) ? previous : nextPos));
        };
        const onWindowScroll = (event) => {
          if (panelRef.current && event && event.target && typeof panelRef.current.contains === "function" && panelRef.current.contains(event.target)) return;
          place();
        };
        place();
        window.addEventListener("resize", place);
        window.addEventListener("scroll", onWindowScroll, true);
        return () => {
          window.removeEventListener("resize", place);
          window.removeEventListener("scroll", onWindowScroll, true);
        };
      }, [open, groups.length]);

      // On open: focus search (no autoFocus: it scrolled the app frame) and keep the list at the top (index 0).
      React.useEffect(() => {
        if (!open) return undefined;
        keyboardNavRef.current = false;
        setActive(0);
        if (listRef.current && typeof listRef.current.scrollTop === "number") {
          listRef.current.scrollTop = 0;
        }
        focusSearchInput();
        queueMicrotask(() => {
          if (mountedRef.current) focusSearchInput();
        });
        const timer = typeof setTimeout === "function" ? setTimeout(() => {
          if (mountedRef.current) focusSearchInput();
        }, 0) : null;
        accountsStore.refresh && accountsStore.refresh(false);
        return () => {
          if (timer !== null && typeof clearTimeout === "function") clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [open]);

      // Also ensure search receives focus once position is resolved (so visibility:hidden on initial portal frame never blocks focus).
      React.useEffect(() => {
        if (open && position !== null) focusSearchInput();
      }, [open, position]);

      React.useEffect(() => {
        if (open && typeof metaStore.ensure === "function") metaStore.ensure(routesOf(groups));
      }, [open, groups, metaStore]);

      React.useEffect(() => {
        if (open && current && current.provider === CODEX_PROVIDER) fast.refreshModels();
        if (open && configRowId && configRowId.indexOf("|" + CODEX_PROVIDER + SEP) >= 0) fast.refreshModels();
      }, [open, current, fast, configRowId]);

      // Scroll the active row into view ONLY when navigated via keyboard (ArrowUp / ArrowDown),
      // never on mouse hover or background metadata/account store updates.
      React.useEffect(() => {
        if (!open || !keyboardNavRef.current || !listRef.current) return;
        keyboardNavRef.current = false;
        const node = listRef.current.querySelector('[data-row-index="' + active + '"]');
        if (node && typeof node.scrollIntoView === "function") node.scrollIntoView({ block: "nearest", inline: "nearest" });
      }, [open, active]);

      if (!available) return null;

      const reset = () => {
        setQuery("");
        setView(VIEW_ALL);
        setCapabilityFilter("all");
        setActive(0);
        setConfigRowId(null);
        setLimit(RENDER_LIMIT);
        setNotice(null);
      };
      const show = (request) => {
        bumpGeneration();
        reset();
        // Quien abre el selector puede traer un proveedor o un modelo exacto: se usa como búsqueda
        // inicial para dejar la fila a la vista. La elección sigue siendo de la persona.
        const initial = openQuery(request);
        if (initial) setQuery(initial);
        const initialPos = computeTriggerPosition();
        if (initialPos) setPosition(initialPos);
        setOpen(true);
        if (typeof props.load === "function") props.load();
        focusSearchInput();
        queueMicrotask(() => {
          if (mountedRef.current) focusSearchInput();
        });
      };
      openRef.current = show;
      const restoreTriggerOrChatFocus = () => {
        if (triggerRef.current && typeof triggerRef.current.focus === "function") {
          try { triggerRef.current.focus({ preventScroll: true }); } catch (_) { triggerRef.current.focus(); }
          return true;
        }
        if (typeof document !== "undefined" && document && typeof document.querySelector === "function") {
          const composer = document.querySelector("[data-composer-input]");
          if (composer && typeof composer.focus === "function") {
            try { composer.focus({ preventScroll: true }); } catch (_) { composer.focus(); }
            return true;
          }
        }
        return false;
      };
      const close = (restoreFocus) => {
        bumpGeneration();
        setOpen(false);
        setConfigRowId(null);
        if (restoreFocus) {
          restoreTriggerOrChatFocus();
          queueMicrotask(() => {
            if (mountedRef.current) restoreTriggerOrChatFocus();
          });
        }
      };

      // Global Escape handler while open (handles Esc even if focus remained on trigger or moved outside the panel).
      // La trampa de foco vive acá mismo: Tab en el borde no deja el panel ni llega a onBlur/focusin.
      React.useEffect(() => {
        if (!open || typeof document === "undefined" || !document || typeof document.addEventListener !== "function") return undefined;
        const onDocKeyDown = (event) => {
          if (!event || event.defaultPrevented) return;
          if (event.key === "Tab") {
            const panel = panelRef.current || (typeof document.getElementById === "function" ? document.getElementById(idBase + "-dialog") : null);
            trapFocusTab(event, panel);
            return;
          }
          if (event.key !== "Escape") return;
          if (event.nativeEvent && event.nativeEvent.isComposing) return;
          if (typeof event.preventDefault === "function") event.preventDefault();
          if (typeof event.stopPropagation === "function") event.stopPropagation();
          if (configRowId !== null) {
            setConfigRowId(null);
            focusSearchInput();
            return;
          }
          close(true);
        };
        document.addEventListener("keydown", onDocKeyDown, true);
        return () => document.removeEventListener("keydown", onDocKeyDown, true);
      }, [open, configRowId]);
      // El selector es una capa flotante: al abrir otro panel o diálogo, se cierra sin robarle
      // el foco. Esto también deja que Escape cierre primero el diálogo nuevo.
      React.useEffect(() => {
        if (!open || typeof document === "undefined" || !document || typeof document.addEventListener !== "function") return undefined;
        const isInsidePicker = (target) => {
          if (!target) return false;
          const panel = document.getElementById?.(idBase + "-dialog");
          return Boolean(panel?.contains?.(target) || rootRef.current?.contains?.(target));
        };
        const onOutside = (event) => {
          if (!isInsidePicker(event?.target)) close(false);
        };
        document.addEventListener("pointerdown", onOutside, true);
        document.addEventListener("focusin", onOutside, true);
        return () => {
          document.removeEventListener("pointerdown", onOutside, true);
          document.removeEventListener("focusin", onOutside, true);
        };
      }, [open]);
      const failed = (generation) => {
        // Respuesta de una apertura ya cerrada (o de otra anterior a la actual): no inyecta el
        // error en la apertura nueva. Con `generation` ausente se conserva el camino anterior.
        if (generation !== undefined && generationRef.current !== generation) return;
        const stored = directory.getSnapshot().error;
        // El contrato del host publica el fallo de `select` en el store y además lo lanza.
        // Hay ramas que rechazan sin escribir el store: el motivo se usa de respaldo para no perderlo.
        const rejected = !stored && typeof props.selectError === "function" ? props.selectError() : null;
        const reason = stored || rejected;
        if (mountedRef.current) setNotice(reason ? labels.error(reason) : labels.selectFailed);
      };
      const choose = (row) => {
        if (!row) return;
        // El mismo corte que el clic: con el host seleccionando, Enter no manda una segunda elección.
        if (selectingRef.current || state.status === "selecting") return;
        if (row.key === currentKey) {
          close(true);
          return;
        }
        setNotice(null);
        const selection = { provider: row.provider, model: row.model };
        const savedEffort = prefsState.defaultEfforts && prefsState.defaultEfforts[row.key];
        const currentEffort = current && current.reasoningEffort;
        const rowEfforts = row.reasoning && Array.isArray(row.reasoning.efforts) ? row.reasoning.efforts : [];
        if (savedEffort && (rowEfforts.length === 0 || rowEfforts.some((e) => e && e.id === savedEffort))) {
          selection.reasoningEffort = savedEffort;
        } else if (currentEffort && rowEfforts.some((e) => e && e.id === currentEffort)) {
          selection.reasoningEffort = currentEffort;
        }
        selectingRef.current = true;
        const generation = generationRef.current;
        let request;
        try {
          request = Promise.resolve(props.select(selection));
        } catch (error) {
          request = Promise.reject(error);
        }
        request.then((ok) => {
          selectingRef.current = false;
          if (ok) {
            // Si el host confirmó, el modelo queda en Recientes aunque se haya cerrado y
            // reabierto en el medio; solo se suprime cerrar/robar foco si ya es vieja.
            prefs.pushRecent(row.key);
            if (generation === generationRef.current && mountedRef.current) close(true);
          } else failed(generation);
        }, () => {
          selectingRef.current = false;
          failed(generation);
        });
      };
      const selectWithEffort = (provider, model, effort) => {
        if (selectingRef.current || state.status === "selecting") return Promise.resolve(false);
        const selection = { provider, model };
        if (effort !== undefined) selection.reasoningEffort = effort;
        setNotice(null);
        selectingRef.current = true;
        const generation = generationRef.current;
        let request;
        try {
          request = Promise.resolve(props.select(selection));
        } catch (error) {
          request = Promise.reject(error);
        }
        return request.then((ok) => {
          selectingRef.current = false;
          if (!ok) failed(generation);
          return ok;
        }, () => {
          selectingRef.current = false;
          failed(generation);
          return false;
        });
      };
      // Las preferencias se guardan con `configForms`: un rechazo resuelve `false` y el cambio local
      // se revierte. Hay que avisar; si no, el interruptor se apaga solo sin explicación.
      const reportPrefs = (result) => Promise.resolve(result).then((ok) => {
        if (ok === false) setNotice("No se pudieron guardar los cambios del selector.");
        return ok;
      });
      const chooseEffort = (effort) => {
        if (!current) return;
        const chosen = effectiveEffort(current, (findCurrent(groups, current) || { model: {} }).model.reasoning);
        if (chosen === effort) return;
        // La memoria por modelo se guarda recién cuando el host confirmó: si el cambio falla,
        // queda recordado un esfuerzo que no existe y se reintenta el mismo error al volver.
        selectWithEffort(current.provider, current.model, effort).then((ok) => {
          if (ok && prefs.setDefaultEffort) reportPrefs(prefs.setDefaultEffort(keyOf(current.provider, current.model), effort));
        });
      };
      const chooseRowEffort = (row, effort) => {
        if (row.key === currentKey) {
          chooseEffort(effort);
          return;
        }
        selectWithEffort(row.provider, row.model, effort).then((ok) => {
          if (ok) {
            if (prefs.setDefaultEffort) reportPrefs(prefs.setDefaultEffort(row.key, effort));
            prefs.pushRecent(row.key);
          }
        });
      };
      const changeQuery = (value) => {
        setQuery(value);
        setActive(0);
        setLimit(RENDER_LIMIT);
      };
      const changeView = (value) => {
        setView(value);
        setActive(0);
        setConfigRowId(null);
        setLimit(RENDER_LIMIT);
      };
      const move = (delta) => {
        if (flat.length === 0) return;
        keyboardNavRef.current = true;
        setActive((index) => {
          const base = index >= 0 && index < flat.length ? index : delta > 0 ? -1 : 0;
          return (base + delta + flat.length) % flat.length;
        });
      };
      const toggleConfig = (rowId, forceOpen = false) => setConfigRowId((open_) => (forceOpen || open_ !== rowId ? rowId : null));
      const connect = (provider) => {
        close(true);
        later(() => openConnect(provider));
      };
      /**
       * «Actualizar catálogo» de verdad: primero pide al host que relea el catálogo vivo de los
       * proveedores locales (OpenCode arranca su servidor si hace falta), después invalida el
       * catálogo del host para que la lista se vuelva a pedir, y por último dice qué pasó.
       * Sin la primera llamada el botón solo releía una lista que no había cambiado.
       *
       * Los proveedores con clave no se releen solos: para ellos se abre «Modelos nuevos»
       * (dsh-providers), con el proveedor de la vista o con todos. Si nadie atiende el evento,
       * queda el aviso de siempre.
       */
      const refresh = () => {
        const viewProvider = providerOfView(view);
        const handled = viewProvider !== OPENCODE_PROVIDER && offerNewModels(viewProvider === null ? {} : { provider: viewProvider });
        if (handled) close(false);
        if (REFRESH_IN_FLIGHT.has(idBase)) return;
        setNotice(null);
        REFRESH_IN_FLIGHT.add(idBase);
        setRefreshing(true);
        let timer;
        const providerCatalog = typeof props.refreshCatalog === "function"
          ? Promise.resolve().then(() => props.refreshCatalog()).catch(() => undefined)
          : Promise.resolve(undefined);
        const deadline = new Promise((resolve) => { timer = setTimeout(() => resolve(undefined), REFRESH_DEADLINE_MS); });
        Promise.race([providerCatalog, deadline]).then(async (answer) => {
          if (!mountedRef.current) return;
          const value = answer && typeof answer === "object" && answer.result !== undefined ? answer.result : answer;
          const models = value && Array.isArray(value.models) ? value.models : (value && value.value && Array.isArray(value.value.models) ? value.value.models : undefined);
          const answered = answer !== undefined;
          if (typeof props.refresh === "function") await props.refresh();
          else if (typeof props.load === "function") await props.load();
          if (!mountedRef.current) return;
          if (typeof metaStore.reset === "function") metaStore.reset();
          if (typeof accountsStore.refresh === "function") accountsStore.refresh(true);
          if (current && current.provider === CODEX_PROVIDER) fast.refreshModels(true);
          if (!answered || (value && value.ok === false)) setNotice({ kind: "error", text: labels.refreshPartial });
          else if (models !== undefined) setNotice({ kind: "info", text: labels.refreshDone(models.length) });
          else setNotice({ kind: "info", text: labels.refreshPlain });
        }).catch(() => {
          if (mountedRef.current) setNotice({ kind: "error", text: labels.refreshFailed });
        }).finally(() => {
          clearTimeout(timer);
          REFRESH_IN_FLIGHT.delete(idBase);
          if (mountedRef.current) setRefreshing(false);
        });
      };
      const railButtons = () => (railRef.current ? Array.from(railRef.current.querySelectorAll("button[data-rail]")) : []);
      const moveRail = (target, delta) => {
        const buttons = railButtons();
        if (buttons.length === 0) return;
        const at = buttons.indexOf(target);
        const next = buttons[((at < 0 ? 0 : at) + delta + buttons.length) % buttons.length];
        next.focus({ preventScroll: true });
        if (typeof next.scrollIntoView === "function") next.scrollIntoView({ block: "nearest", inline: "nearest" });
        changeView(next.getAttribute("data-rail"));
      };

      const onKeyDown = (event) => {
        if (event.nativeEvent && event.nativeEvent.isComposing) return;
        if (event.key === "Tab") {
          // Respaldo en el panel: el listener de documento en captura ya atrapó Tab,
          // y acá Tab en el borde vuelve al primer control sin cerrar. En el medio pasa libre.
          const panel = panelRef.current || (typeof document !== "undefined" && document && typeof document.getElementById === "function" ? document.getElementById(idBase + "-dialog") : null);
          trapFocusTab(event, panel);
          return;
        }
        const target = event.target;
        const inSearch = target === searchRef.current;
        const inRail = !!railRef.current && railRef.current.contains(target);
        const editing = target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/u.test(target.tagName));
        if (editing && !inSearch && event.key !== "Escape") return;
        const role = target && target.getAttribute ? target.getAttribute("role") : null;
        if (event.key !== "Escape" && !inSearch && !inRail && role !== "option" && target !== panelRef.current) return;
        const ctrl = event.ctrlKey || event.metaKey;
        if (ctrl && !event.altKey && (event.key === "f" || event.key === "F")) {
          event.preventDefault();
          event.stopPropagation();
          const row = flat[active];
          if (row) prefs.toggleFavorite(row.key);
          return;
        }
        if (ctrl && !event.altKey && (event.key === "h" || event.key === "H")) {
          event.preventDefault();
          event.stopPropagation();
          const row = flat[active];
          if (row) prefs.toggleHidden(row.key);
          return;
        }
        if (event.altKey && !ctrl && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
          event.preventDefault();
          event.stopPropagation();
          const row = flat[active];
          if (row && prefs.moveFavorite) prefs.moveFavorite(row.key, event.key === "ArrowUp" ? -1 : 1);
          return;
        }
        if (ctrl && !event.altKey && event.key === ",") {
          event.preventDefault();
          event.stopPropagation();
          const row = flat[active];
          if (row) toggleConfig(row.rowId);
          return;
        }
        if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
          const row = flat[active];
          if (row) {
            event.preventDefault();
            event.stopPropagation();
            toggleConfig(row.rowId, true);
          }
          return;
        }
        switch (event.key) {
          case "Escape":
            event.preventDefault();
            event.stopPropagation();
            if (configRowId !== null) {
              setConfigRowId(null);
              if (searchRef.current) searchRef.current.focus({ preventScroll: true });
              return;
            }
            close(true);
            return;
          case "ArrowDown":
          case "ArrowUp":
          case "ArrowLeft":
          case "ArrowRight": {
            if (role === "radio") return;
            const vertical = event.key === "ArrowDown" || event.key === "ArrowUp";
            const delta = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
            if (inRail) {
              event.preventDefault();
              moveRail(target, delta);
              return;
            }
            if (!vertical) return;
            event.preventDefault();
            move(delta);
            if (!inSearch && searchRef.current) searchRef.current.focus({ preventScroll: true });
            return;
          }
          case "PageDown":
          case "PageUp": {
            if (inRail) return;
            // Sin filas la tecla no pasa a la página de atrás: el selector abierto es el que navega.
            event.preventDefault();
            if (flat.length === 0) return;
            keyboardNavRef.current = true;
            const step = event.key === "PageDown" ? PAGE_STEP : -PAGE_STEP;
            setActive((index) => Math.max(0, Math.min(flat.length - 1, (index >= 0 ? index : 0) + step)));
            return;
          }
          case "Home":
          case "End": {
            // Inicio/Fin van a la primera y a la última fila también desde el buscador: la lista es la
            // superficie de navegación del combobox y el caret del texto se mueve con ←/→.
            if (inRail) return;
            event.preventDefault();
            if (flat.length === 0) return;
            keyboardNavRef.current = true;
            setActive(event.key === "Home" ? 0 : flat.length - 1);
            return;
          }
          case "Enter":
            if (inSearch || role === "option") {
              event.preventDefault();
              choose(flat[active]);
            }
            return;
          default:
            if (!inSearch && isPrintable(event) && searchRef.current && (inRail || role === "option" || target === panelRef.current)) {
              searchRef.current.focus({ preventScroll: true });
            }
        }
      };
      const onBlur = (event) => {
        const next = event.relatedTarget;
        if (!next) return;
        if (panelRef.current && panelRef.current.contains(next)) return;
        if (rootRef.current && rootRef.current.contains(next)) return;
        bumpGeneration();
        setOpen(false);
        setConfigRowId(null);
      };

      const resolved = findCurrent(groups, current);
      const fastOn = fastVisible(current, fastState) && fastState.speedMode === "fast";
      const trigger = triggerModelView(state, current);
      const waiting = trigger.waiting;
      const modelLabel = trigger.name;
      const effortLabel = trigger.effortLabel;
      const fullLabel = effortLabel === undefined ? modelLabel : modelLabel + " · " + effortLabel;
      const unroutable = trigger.unavailable;
      // El estado se dice con palabras («no disponible») y con el icono; el color solo lo refuerza.
      // El id viaja solo cuando el catálogo nombra el modelo de otra forma; si no, sería el nombre repetido.
      const idNote = trigger.titleAddsId ? " (" + trigger.title + ")" : "";
      const triggerAria = (unroutable ? labels.triggerAriaWarn(fullLabel) : labels.triggerAria(fullLabel)) + (trigger.titleAddsId ? "; id " + trigger.title : "");
      const triggerTitle = fullLabel + idNote + (unroutable ? ": " + labels.unroutable : "");

      return h("div", { ref: rootRef, className: "dmp-root", "data-plugin": PLUGIN },
        h("button", {
          ref: triggerRef,
          type: "button",
          className: "dmp-trigger",
          "aria-haspopup": "dialog",
          "aria-expanded": open ? "true" : "false",
          "aria-controls": open ? idBase + "-dialog" : undefined,
          "aria-label": triggerAria,
          "data-warn": unroutable ? "" : undefined,
          "data-model-picker-trigger": "",
          title: triggerTitle,
          disabled: props.locked === true,
          onClick: () => (open ? close(false) : show()),
          onKeyDown: (event) => {
            if (open && event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              close(true);
              return;
            }
            if (!open && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
              event.preventDefault();
              show();
            }
          }
        },
          fastOn ? h("span", { className: "dmp-trigger-dot", title: labels.fast, "aria-hidden": "true" }) : null,
          waiting ? h("span", { className: "cldesh-ui-spinner", "aria-hidden": "true" }) : null,
          unroutable ? h(WarnIcon) : null,
          h("span", { className: "dmp-trigger-name" }, modelLabel),
          effortLabel === undefined ? null : h("span", { className: "dmp-trigger-sep", "aria-hidden": "true" }, "·"),
          effortLabel === undefined ? null : h("span", { className: "dmp-trigger-effort" }, effortLabel),
          unroutable
            ? h("span", { className: "dmp-trigger-sep dmp-trigger-warn-sep", "aria-hidden": "true" }, "·")
            : null,
          unroutable ? h("span", { className: "dmp-trigger-warn" }, labels.triggerUnavailable) : null,
          h(ChevronIcon)),
        open && typeof document !== "undefined" ? ReactDOM.createPortal(h(PickerPanel, {
          idBase,
          state,
          prefsState,
          fastState,
          metaState,
          allowState,
          query,
          view,
          capabilityFilter,
          rail,
          subscription,
          accountsState,
          active,
          sections,
          total: limited.total,
          shown: limited.shown,
          flat,
          flatIndexByRowId,
          configRowId,
          showHidden,
          hiddenCount,
          notice,
          refreshing,
          position: position || HIDDEN_POSITION,
          panelRef,
          searchRef,
          railRef,
          listRef,
          footRef,
          onQuery: changeQuery,
          onView: changeView,
          onCapabilityFilter: (f) => { setCapabilityFilter(f); setActive(0); },
          onActive: setActive,
          onChoose: choose,
          onEffort: chooseEffort,
          onRowEffort: chooseRowEffort,
          onFast: (mode) => Promise.resolve(fast.set(mode)).then((ok) => { if (!ok) setNotice("No se pudo cambiar el modo rápido."); }),
          onToggleFavorite: (key) => reportPrefs(prefs.toggleFavorite(key)),
          onMoveFavorite: (key, delta) => reportPrefs(prefs.moveFavorite && prefs.moveFavorite(key, delta)),
          onToggleHidden: (key) => reportPrefs(prefs.toggleHidden(key)),
          onToggleHiddenProvider: (pid) => reportPrefs(prefs.toggleHiddenProvider && prefs.toggleHiddenProvider(pid)),
          onTogglePinnedProvider: (pid) => reportPrefs(prefs.togglePinnedProvider && prefs.togglePinnedProvider(pid)),
          onKeepOnlyFavorites: (group) => {
            if (!prefs.hideNonFavoritesInGroup) return;
            Promise.resolve(prefs.hideNonFavoritesInGroup(group)).then((ok) => {
              if (ok === false) setNotice("No se pudieron guardar los cambios del selector.");
              else setNotice({ kind: "info", text: "Modelos no favoritos ocultados. Activa «Mostrar ocultos» para restaurarlos." });
            });
          },
          onHideMatching: (q) => {
            if (!prefs.hideModelsByPattern) return;
            Promise.resolve(prefs.hideModelsByPattern(groups, q)).then((ok) => {
              if (ok === false) setNotice("No se pudieron guardar los cambios del selector.");
              else setNotice({ kind: "info", text: "Modelos coincidentes ocultados. Activa «Mostrar ocultos» para restaurarlos." });
            });
          },
          onClearHidden: () => reportPrefs(prefs.clearAllHidden && prefs.clearAllHidden()),
          onTogglePrioritizeInGroups: (enabled) => reportPrefs(prefs.setPrioritizeInGroups && prefs.setPrioritizeInGroups(enabled)),
          onModelAlias: (key, alias) => reportPrefs(prefs.setModelAlias && prefs.setModelAlias(key, alias)),
          onToggleAllowed: (route) => allowStore.toggle && Promise.resolve(allowStore.toggle(route)).then((ok) => { if (!ok) setNotice("No se pudo guardar el permiso de subagentes."); }),
          onDismissNotice: () => setNotice(null),
          onConfig: toggleConfig,
          onShowHidden: () => setShowHidden((value) => !value),
          onMore: () => setLimit((value) => value + RENDER_LIMIT),
          onConnect: connect,
          onManageSubagents: () => { close(true); later(() => dispatchWindowEvent("dsh:open-subagents", {})); },
          onRefresh: refresh,
          onRetry: () => {
            setNotice(null);
            if (typeof props.load === "function") props.load();
          },
          onKeyDown,
          onClosePanel: () => close(true),
          onBlur
        }), document.body) : null);
    }

    const CSS = [
      // Acento/foco/error leídos directo del host (mismo hex, solo cambia el nombre):
      // --dmp-accent #2F8A57 = --cldesh-accent; --dmp-accent-solid #1F6B42 = --cldesh-accent-solid;
      // --dmp-accent-soft .12/.18 = --dsw-specific-sidebar-nav-item-active-accent; --dmp-accent-ring .4 = --cldesh-accent-ring (sin usos);
      // --dmp-focus = --cldesh-focus (#1F6B42/#2F8A57); --dmp-error = --dsw-alias-state-error-primary (#B53333/#E5826F);
      // --dmp-warn = --cldesh-warn (#9A5B13/#E3A857). Se conservan --dmp-accent-strong (#175334/#EFA085) y --dmp-accent-ring-soft (.22): sin equivalente en el host.
      // La marca y su animación las publica dsh-cldesh-ui (lib/logo.js); sin él queda un punto.
      ".cldesh-ui-spinner{display:inline-flex;flex:none;align-items:center;justify-content:center;width:1em;height:1em;font-size:var(--cldesh-spinner-size,15px);line-height:1;color:var(--cldesh-accent-text,#1F6B42);font-style:normal}",
      ".cldesh-ui-spinner::before{content:\"\";display:block;width:1em;height:1em;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards}",
      "@media (prefers-reduced-motion:reduce){.cldesh-ui-spinner::before{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}}",
      // 12 px en el aviso de carga del panel y 11 px dentro del disparador (los dos tamaños chicos del tema).
      ".dmp-panel .cldesh-ui-spinner{--cldesh-spinner-size:12px}",
      ".dmp-trigger .cldesh-ui-spinner{--cldesh-spinner-size:11px}",
      ".dmp-msg > span{display:inline-flex;align-items:center;gap:6px}",
      ".dmp-root,.dmp-panel{--dmp-accent-strong:var(--cldesh-accent-hover,#175334);--dmp-accent-ring-soft:rgb(var(--cldesh-accent-rgb,47 138 87)/.22);--dmp-fg:var(--dsw-alias-label-primary,#171716);--dmp-fg2:var(--dsw-alias-label-secondary,#565652);--dmp-fg3:var(--cldesh-muted,var(--dsw-alias-label-tertiary,#5F5F5B));--dmp-bg:var(--dsw-specific-menu,var(--dsw-alias-bg-base,#FFFFFF));--dmp-bg2:var(--dsw-alias-bg-layer-2,#F5F5F3);--dmp-border:var(--dsw-alias-border-l2,rgba(24,24,22,.12));--dmp-border-soft:var(--dsw-alias-border-l1,rgba(24,24,22,.08));--dmp-hover:var(--dsw-alias-interactive-bg-hover,rgba(24,24,22,.05));--dmp-row-current:rgb(var(--cldesh-accent-rgb,47 138 87)/.08);--dmp-row-current-border:rgb(var(--cldesh-accent-rgb,47 138 87)/.24);--dmp-ok:#24683F;--dmp-ok-soft:rgba(46,125,79,.10);--dmp-mono:ui-monospace,\"Cascadia Code\",\"JetBrains Mono\",Consolas,monospace}",
      "body[data-ds-dark-theme] .dmp-root,body[data-ds-dark-theme] .dmp-panel{--dmp-accent-strong:var(--cldesh-accent-text,#8ED6AD);--dmp-fg:var(--dsw-alias-label-primary,#FCFCFB);--dmp-fg2:var(--dsw-alias-label-secondary,#BEBEB9);--dmp-fg3:#B0B0AB;--dmp-bg:var(--dsw-specific-menu,var(--dsw-alias-bg-base,#292928));--dmp-bg2:var(--dsw-alias-bg-layer-1,#242423);--dmp-border:var(--dsw-alias-border-l2,rgba(245,245,240,.12));--dmp-border-soft:var(--dsw-alias-border-l1,rgba(245,245,240,.07));--dmp-hover:var(--dsw-alias-interactive-bg-hover,rgba(245,245,240,.06));--dmp-row-current:rgb(var(--cldesh-accent-rgb,98 190 138)/.12);--dmp-row-current-border:rgb(var(--cldesh-accent-rgb,98 190 138)/.30);--dmp-ok:#7FD79E;--dmp-ok-soft:rgba(108,192,139,.14)}",
      ".dmp-root{position:relative;min-width:0;display:flex}",
      ".dmp-trigger{box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;min-width:0;max-width:min(360px,45cqw);height:28px;padding:0 8px 0 10px;border:1px solid var(--dmp-border-soft);border-radius:999px;background:transparent;color:var(--dmp-fg2);font:inherit;font-size:12.5px;font-weight:500;line-height:20px;cursor:pointer;transition:background .12s,border-color .12s,color .12s;overflow:hidden}",
      ".dmp-trigger:hover:not(:disabled){background:var(--dmp-hover);color:var(--dmp-fg)}",
      ".dmp-trigger[aria-expanded=\"true\"]{border-color:var(--cldesh-accent,#2F8A57);color:var(--dmp-fg)}",
      ".dmp-trigger:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:2px;opacity:1}",
      ".dmp-trigger:disabled{opacity:.55;cursor:not-allowed}",
      // Modelo actual no disponible: nombre y texto en color normal (AA en los dos temas) y el aviso en
      // el icono, el sufijo «no disponible», el borde y el fondo tenue. El color nunca va solo.
      ".dmp-trigger[data-warn]{max-width:min(440px,60cqw);color:var(--dmp-fg);border-color:var(--cldesh-warn,#9A5B13);background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12))}",
      ".dmp-trigger[data-warn]:hover:not(:disabled){border-color:var(--cldesh-warn,#9A5B13);background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12))}",
      ".dmp-trigger-warn-icon{flex:none;color:var(--cldesh-warn,#9A5B13)}",
      // El nombre del modelo tiene prioridad: el sufijo cede su espacio antes que él y, en anchos
      // estrechos, se oculta del todo; el estado sigue en el icono y en el `aria-label`.
      ".dmp-trigger-name{flex:1 1 auto;min-width:8ch;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dmp-trigger-warn{flex:0 1000 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;color:var(--cldesh-warn,#9A5B13);font-weight:600;white-space:nowrap}",
      ".dmp-trigger-sep{color:var(--dmp-fg3);flex:none}",
      ".dmp-trigger-effort{flex:none;white-space:nowrap;color:var(--dmp-fg3)}",
      ".dmp-trigger-dot{flex:none;width:6px;height:6px;border-radius:50%;corner-shape:round;background:var(--cldesh-accent,#2F8A57)}",
      ".dmp-chevron{flex:none;color:var(--dmp-fg3);transition:transform .12s}",
      ".dmp-trigger[aria-expanded=\"true\"] .dmp-chevron{transform:rotate(180deg)}",
      "@container (width<=360px){.dmp-trigger-sep,.dmp-trigger-effort{display:none}}",
      // Ancho estrecho: «no disponible» se oculta para no cortar el nombre; la media cubre el teléfono
      // y la container query una columna angosta en una ventana ancha.
      "@media (max-width:560px){.dmp-trigger-warn,.dmp-trigger-warn-sep{display:none}}",
      "@container (width<=560px){.dmp-trigger-warn,.dmp-trigger-warn-sep{display:none}}",
      ".dmp-panel{position:fixed;z-index:1100;box-sizing:border-box;display:flex;flex-direction:column;width:min(580px,calc(100vw - 16px));height:auto;max-height:min(540px,76vh);overflow:hidden;overscroll-behavior:contain;background:var(--dmp-bg);color:var(--dmp-fg);border:1px solid var(--dmp-border);border-radius:14px;box-shadow:var(--dsw-elevation-prominent,0 18px 44px rgba(18,18,16,.18),0 2px 8px rgba(18,18,16,.08));font-family:inherit;font-size:13px;line-height:18px;text-align:left;transform-origin:bottom left;transition:opacity 150ms cubic-bezier(0.2, 0, 0, 1),transform 150ms cubic-bezier(0.2, 0, 0, 1)}",
      ".dmp-panel[data-placement=\"below\"]{transform-origin:top left}",
      "@starting-style{.dmp-panel{opacity:0;transform:translateY(6px) scale(0.98)}.dmp-panel[data-placement=\"below\"]{opacity:0;transform:translateY(-6px) scale(0.98)}}",
      ".dmp-panel *{box-sizing:border-box}",
      ".dmp-body{flex:1 1 auto;min-height:0;display:grid;grid-template-columns:clamp(148px,26%,172px) minmax(0,1fr)}",
      ".dmp-rail{display:flex;flex-direction:column;gap:2px;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:10px 8px;border-right:1px solid var(--dmp-border-soft);background:var(--dmp-bg2);scrollbar-width:thin}",
      ".dmp-rail-head{padding:12px 8px 4px;color:var(--dmp-fg3);font-size:11px;font-weight:600}",
      ".dmp-rail-sep{height:1px;margin:6px 4px;background:var(--dmp-border-soft)}",
      ".dmp-rail-item{flex:none;display:flex;align-items:center;gap:8px;width:100%;min-height:29px;padding:3px 8px;border:1px solid transparent;border-radius:7px;background:transparent;color:var(--dmp-fg2);font:inherit;font-size:12.5px;text-align:left;cursor:pointer}",
      ".dmp-rail-item:hover{background:var(--dmp-hover);color:var(--dmp-fg)}",
      ".dmp-rail-item[aria-pressed=\"true\"]{background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12));border-color:var(--dmp-accent-ring-soft);color:var(--dmp-accent-strong);font-weight:600}",
      ".dmp-rail-label{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dmp-rail-count{flex:none;padding:1px 5px;border-radius:5px;background:var(--dmp-hover);color:var(--dmp-fg2);font-size:11px;font-variant-numeric:tabular-nums;line-height:15px}",
      ".dmp-rail-item[aria-pressed=\"true\"] .dmp-rail-count{background:var(--dsw-alias-bg-base);color:var(--dmp-accent-strong)}",
      ".dmp-rail-current{flex:none;width:6px;height:6px;border-radius:50%;corner-shape:round;background:var(--cldesh-accent,#2F8A57)}",
      ".dmp-dot-err{flex:none;width:6px;height:6px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-state-error-primary,#B53333)}",
      // Inicial del agente en las tarjetas de Agentes; el riel ya no usa iniciales de proveedor.
      ".dmp-avatar{flex:none;display:inline-grid;place-items:center;width:19px;height:19px;border-radius:6px;background:var(--dmp-hover);border:1px solid var(--dmp-border-soft);color:var(--dmp-fg2);font-size:10.5px;font-weight:700;line-height:1}",
      ".dmp-main{display:flex;flex-direction:column;min-width:0;min-height:0}",
      ".dmp-head{flex:none;display:flex;align-items:flex-start;gap:10px;padding:10px 12px 8px;border-bottom:1px solid var(--dmp-border-soft)}",
      ".dmp-head-main{flex:1 1 auto;min-width:0}",
      ".dmp-search-wrap{flex:1 1 auto;display:flex;align-items:center;gap:8px;height:34px;padding:0 10px 0 11px;border:1px solid var(--dmp-border);border-radius:9px;background:var(--dmp-bg2);color:var(--dmp-fg3);cursor:text;transition:border-color .12s,box-shadow .12s,background .12s}",
      ".dmp-search-wrap:focus-within{background:var(--dmp-bg);border-color:var(--cldesh-focus,#1F6B42);box-shadow:0 0 0 3px var(--dmp-accent-ring-soft)}",
      ".dmp-search-clear{flex:none;display:grid;place-items:center;width:24px;height:24px;padding:0;border:0;border-radius:6px;background:transparent;color:var(--dmp-fg3);font:inherit;font-size:12px;cursor:pointer}",
      ".dmp-search-clear:hover{background:var(--dmp-hover);color:var(--dmp-fg)}",
      ".dmp-close{flex:none;display:grid;place-items:center;width:34px;height:34px;padding:0;border:1px solid var(--dmp-border);border-radius:9px;background:transparent;color:var(--dmp-fg2);font:inherit;font-size:14px;cursor:pointer}",
      ".dmp-close:hover{background:var(--dmp-hover);color:var(--dmp-fg)}",
      ".dmp-close:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:2px}",
      "@media (pointer:coarse),(max-width:760px){.dmp-close{width:44px;height:44px}.dmp-search-wrap{min-height:44px}.dmp-search-clear{width:44px;height:44px}}",
      ".dmp-search-icon{flex:none}",
      ".dmp-search{flex:1;min-width:0;height:100%;border:0;outline:0;background:transparent;color:var(--dmp-fg);font:inherit;font-size:13px}",
      ".dmp-search::placeholder{color:var(--dmp-fg3)}",
      ".dmp-messages{flex:none;display:flex;flex-direction:column;gap:6px;padding:8px 14px 0}",
      ".dmp-msg{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border:1px solid var(--dmp-border-soft);border-radius:9px;background:var(--dmp-bg2);color:var(--dmp-fg2);font-size:12px}",
      ".dmp-msg[data-kind=\"error\"]{color:var(--dsw-alias-state-error-primary,#B53333);border-color:rgba(181,51,51,.25);background:rgba(181,51,51,.06)}",
      ".dmp-retry{flex:none;padding:3px 8px;border:0;border-radius:6px;background:transparent;color:var(--dmp-accent-strong);font:inherit;font-weight:600;cursor:pointer}",
      ".dmp-retry:hover{background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12))}",
      ".dmp-retry:focus-visible,.dmp-star:focus-visible,.dmp-gear:focus-visible,.dmp-hide-btn:focus-visible,.dmp-prio-btn:focus-visible,.dmp-cap-chip:focus-visible,.dmp-sec-btn:focus-visible,.dmp-mini-btn:focus-visible,.dmp-search-clear:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:1px}",
      ".dmp-scroll{flex:1 1 auto;min-height:0;overflow-y:auto;overscroll-behavior:contain;scrollbar-gutter:stable;padding:4px 10px 10px;scrollbar-width:thin}",
      ".dmp-section+.dmp-section{margin-top:6px}",
      ".dmp-section-head{position:sticky;top:0;z-index:2;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 8px 4px;margin-bottom:2px;background:var(--dmp-bg);border-bottom:1px solid var(--dmp-border-soft)}",
      ".dmp-section-title-wrap{display:flex;align-items:center;gap:6px;min-width:0}",
      ".dmp-section-title{color:var(--dmp-fg2);font-size:11.5px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dmp-section-count{flex:none;color:var(--dmp-fg3);font-size:11px;font-variant-numeric:tabular-nums}",
      // Credencial del proveedor: un punto con palabra en el encabezado, en vez de una píldora por fila.
      ".dmp-sec-conn{flex:0 1 auto;display:inline-flex;align-items:center;gap:5px;min-width:0;max-width:15ch;color:var(--dmp-fg3);font-size:10.5px;line-height:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dmp-sec-conn-dot{flex:none;width:6px;height:6px;border-radius:50%;corner-shape:round;background:var(--dmp-fg3)}",
      ".dmp-sec-conn[data-connection=\"configured\"] .dmp-sec-conn-dot{background:var(--dmp-ok)}",
      ".dmp-sec-conn[data-connection=\"missing\"]{color:var(--cldesh-warn,#9A5B13)}",
      ".dmp-sec-conn[data-connection=\"missing\"] .dmp-sec-conn-dot{background:var(--cldesh-warn,#9A5B13)}",
      ".dmp-sec-conn[data-connection=\"error\"]{color:var(--dsw-alias-state-error-primary,#B53333)}",
      ".dmp-sec-conn[data-connection=\"error\"] .dmp-sec-conn-dot{background:var(--dsw-alias-state-error-primary,#B53333)}",
      ".dmp-row{position:relative;display:flex;align-items:center;gap:8px;min-height:40px;padding:5px 8px 5px 10px;margin:1px 0;border-radius:8px;font-size:13px;cursor:pointer}",
      ".dmp-row[data-current]{background:var(--dmp-row-current);box-shadow:inset 0 0 0 1px var(--dmp-row-current-border)}",
      ".dmp-row[data-active]{background:var(--dmp-hover)}",
      ".dmp-row[data-active][data-current]{background:var(--dmp-row-current)}",
      ".dmp-row[data-active]::before{content:\"\";position:absolute;left:2px;top:8px;bottom:8px;width:3px;border-radius:3px;background:var(--cldesh-accent,#2F8A57)}",
      ".dmp-row[aria-disabled=\"true\"]{cursor:not-allowed;background:var(--dmp-bg2)}",
      ".dmp-row[data-hidden]{background:var(--dmp-bg2)}",
      ".dmp-row[data-hidden]:not([data-current]) .dmp-name{color:var(--dmp-fg2)}",
      ".dmp-row[aria-expanded=\"true\"]{background:var(--dmp-hover);border-bottom-left-radius:0;border-bottom-right-radius:0;margin-bottom:0}",
      ".dmp-check{flex:0 0 14px;color:var(--dmp-accent-strong);font-weight:700;text-align:center}",
      ".dmp-copy{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:0}",
      ".dmp-row-head{display:flex;align-items:baseline;flex-wrap:wrap;gap:2px 8px;max-width:100%}",
      ".dmp-name{min-width:0;max-width:100%;overflow-wrap:anywhere;font-size:13px;font-weight:600;line-height:18px}",
      ".dmp-row[data-current] .dmp-name{color:var(--dmp-accent-strong)}",
      // Coincidencia con la búsqueda: subrayado y negrita, sin fondo (se lee igual en claro, oscuro y fila activa).
      ".dmp-hit{background:none;color:inherit;font-weight:700;text-decoration:underline;text-decoration-color:var(--dmp-accent-strong);text-decoration-thickness:2px;text-underline-offset:2px}",
      ".dmp-id{min-width:0;max-width:100%;overflow-wrap:anywhere;color:var(--dmp-fg3);font-family:var(--dmp-mono);font-size:10.5px;line-height:14px}",
      ".dmp-badges{display:flex;flex-wrap:wrap;align-items:center;gap:3px 5px;max-width:100%}",
      ".dmp-badge{flex:none;display:inline-flex;align-items:center;gap:4px;padding:0 6px;border:0;border-radius:5px;background:var(--dmp-hover);color:var(--dmp-fg2);font-size:10.5px;line-height:15px;white-space:nowrap}",
      ".dmp-badge-prov{max-width:100%;white-space:normal}",
      ".dmp-badge-prov::before{content:\"\";flex:none;width:6px;height:6px;border-radius:50%;corner-shape:round;background:var(--dmp-fg3)}",
      ".dmp-badge-prov[data-connection=\"configured\"]::before{background:var(--dmp-ok)}",
      ".dmp-badge-prov[data-connection=\"missing\"]{background:var(--dmp-bg2);color:var(--cldesh-warn,#9A5B13)}",
      ".dmp-badge-prov[data-connection=\"missing\"]::before{background:var(--cldesh-warn,#9A5B13)}",
      ".dmp-badge[data-badge=\"context\"],.dmp-badge[data-badge=\"price\"]{background:transparent;padding:0 2px;color:var(--dmp-fg3);font-family:var(--dmp-mono);font-size:10.5px;font-variant-numeric:tabular-nums}",
      ".dmp-badge-reason{background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12));color:var(--dmp-accent-strong)}",
      ".dmp-badge[data-badge=\"free\"]{background:var(--dmp-ok-soft);color:var(--dmp-ok);font-weight:600}",
      ".dmp-badge[data-badge=\"subscription\"]{background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12));color:var(--dmp-accent-strong)}",
      ".dmp-star,.dmp-gear,.dmp-hide-btn,.dmp-prio-btn{flex:none;display:grid;place-items:center;width:26px;height:26px;padding:0;border:0;border-radius:7px;background:transparent;color:var(--dmp-fg3);font-size:13px;line-height:1;cursor:pointer;opacity:0;transition:opacity .12s,background .12s,color .12s}",
      ".dmp-row:hover .dmp-star,.dmp-row:focus-within .dmp-star,.dmp-row[data-active] .dmp-star,.dmp-star[aria-pressed=\"true\"],.dmp-row:hover .dmp-gear,.dmp-row:focus-within .dmp-gear,.dmp-row[data-active] .dmp-gear,.dmp-gear[aria-pressed=\"true\"],.dmp-row:hover .dmp-hide-btn,.dmp-row:focus-within .dmp-hide-btn,.dmp-row[data-active] .dmp-hide-btn,.dmp-hide-btn[aria-pressed=\"true\"],.dmp-row:hover .dmp-prio-btn,.dmp-row:focus-within .dmp-prio-btn,.dmp-row[data-active] .dmp-prio-btn{opacity:1}",
      ".dmp-prio-btn:disabled{opacity:0;cursor:not-allowed}",
      ".dmp-row:hover .dmp-prio-btn:disabled,.dmp-row:focus-within .dmp-prio-btn:disabled,.dmp-row[data-active] .dmp-prio-btn:disabled{opacity:.3}",
      ".dmp-star[aria-pressed=\"true\"],.dmp-gear[aria-pressed=\"true\"]{color:var(--dmp-accent-strong)}",
      ".dmp-hide-btn[aria-pressed=\"true\"]{color:var(--dsw-alias-state-error-primary,#B53333)}",
      ".dmp-star:hover,.dmp-gear:hover,.dmp-prio-btn:hover:not(:disabled){background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12));color:var(--dmp-accent-strong)}",
      ".dmp-hide-btn:hover{background:rgba(181,51,51,.12);color:var(--dsw-alias-state-error-primary,#B53333)}",
      ".dmp-rank{flex:none;padding:1px 6px;border-radius:6px;background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12));color:var(--dmp-accent-strong);font-family:var(--dmp-mono);font-size:10.5px;font-weight:700;font-variant-numeric:tabular-nums;line-height:16px}",
      ".dmp-cap-bar{display:flex;flex-wrap:wrap;align-items:center;gap:3px;margin-top:6px}",
      ".dmp-cap-chip{height:24px;padding:0 7px;border:1px solid var(--dmp-border-soft);border-radius:999px;background:transparent;color:var(--dmp-fg2);font:inherit;font-size:10.5px;font-weight:500;cursor:pointer;transition:background .12s,border-color .12s,color .12s}",
      ".dmp-cap-chip:hover{background:var(--dmp-hover);color:var(--dmp-fg)}",
      ".dmp-cap-chip[aria-pressed=\"true\"]{background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12));border-color:var(--cldesh-accent,#2F8A57);color:var(--dmp-accent-strong);font-weight:600}",
      ".dmp-cap-hide-match{margin-left:auto;border-style:dashed;color:var(--dmp-fg3)}",
      ".dmp-cap-hide-match:hover{border-color:var(--dsw-alias-state-error-primary,#B53333);color:var(--dsw-alias-state-error-primary,#B53333)}",
      ".dmp-section-actions{display:flex;align-items:center;gap:4px;opacity:0;transition:opacity .12s}",
      ".dmp-section:hover .dmp-section-actions,.dmp-section:focus-within .dmp-section-actions{opacity:1}",
      ".dmp-sec-btn{height:22px;padding:0 8px;border:1px solid var(--dmp-border-soft);border-radius:6px;background:transparent;color:var(--dmp-fg3);font:inherit;font-size:11px;cursor:pointer}",
      ".dmp-sec-btn:hover,.dmp-sec-btn[aria-pressed=\"true\"]{border-color:var(--cldesh-accent,#2F8A57);color:var(--dmp-accent-strong);background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12))}",
      ".dmp-alias-input{flex:1 1 180px;height:28px;padding:0 10px;border:1px solid var(--dmp-border);border-radius:7px;background:var(--dmp-bg);color:var(--dmp-fg);font:inherit;font-size:12px;outline:0}",
      ".dmp-alias-input:focus{border-color:var(--cldesh-accent,#2F8A57)}",
      ".dmp-alias-input:focus-visible{border-color:var(--cldesh-focus,#1F6B42);box-shadow:0 0 0 1px var(--cldesh-focus,#1F6B42)}",
      ".dmp-mini-btn{height:24px;padding:0 8px;border:1px solid var(--dmp-border-soft);border-radius:6px;background:var(--dmp-bg);color:var(--dmp-fg2);font:inherit;font-size:11.5px;cursor:pointer}",
      ".dmp-mini-btn:hover:not(:disabled){border-color:var(--cldesh-accent,#2F8A57);color:var(--dmp-accent-strong)}",
      ".dmp-mini-btn:disabled{opacity:.4;cursor:not-allowed}",
      ".dmp-config{display:flex;flex-direction:column;gap:10px;margin:0 0 6px;padding:12px 14px 14px 36px;border:1px solid var(--dmp-border-soft);border-top:0;border-radius:0 0 10px 10px;background:var(--dmp-bg2);font-size:12px}",
      ".dmp-config-details{padding-bottom:6px;border-bottom:1px solid var(--dmp-border-soft);color:var(--dmp-fg3);font-family:var(--dmp-mono);font-size:11px}",
      ".dmp-config-line{display:flex;align-items:center;flex-wrap:wrap;gap:8px}",
      ".dmp-config-label{color:var(--dmp-fg2);font-size:12px;font-weight:500}",
      ".dmp-config-switches{display:flex;flex-wrap:wrap;gap:6px 16px}",
      ".dmp-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;padding:32px 20px;color:var(--dmp-fg3);text-align:center}",
      ".dmp-empty-action{display:inline-flex;align-items:center;justify-content:center;min-height:34px;padding:0 14px;border:1px solid var(--dmp-border);border-radius:8px;background:var(--dmp-bg2);color:var(--dmp-accent-strong);font:inherit;font-size:12.5px;font-weight:600;cursor:pointer}",
      ".dmp-empty-action:hover{border-color:var(--cldesh-accent,#2F8A57);background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12))}",
      ".dmp-empty-action:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:1px}",
      ".dmp-more{display:block;width:100%;margin-top:6px;padding:8px;border:1px dashed var(--dmp-border);border-radius:9px;background:transparent;color:var(--dmp-fg2);font:inherit;font-size:12px;font-weight:500;cursor:pointer}",
      ".dmp-more:hover{color:var(--dmp-accent-strong);border-color:var(--cldesh-accent,#2F8A57);background:var(--dmp-hover)}",
      ".dmp-sub{margin-top:8px}",
      ".dmp-sub-note{margin:0 8px 8px;color:var(--dmp-fg3);font-size:12px;line-height:17px}",
      ".dmp-sub-card{margin:0 2px 8px;padding:10px 12px;border:1px solid var(--dmp-border-soft);border-radius:10px;background:var(--dmp-bg2)}",
      ".dmp-sub-head{display:flex;align-items:center;gap:8px;min-height:28px}",
      ".dmp-sub-name{font-weight:600;font-size:13px}",
      ".dmp-sub-state{display:inline-flex;align-items:center;gap:5px;min-width:0;flex:1 1 auto;color:var(--dmp-fg3);font-size:11.5px}",
      ".dmp-sub-state-text{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dmp-state-dot{flex:none;width:7px;height:7px;border-radius:50%;corner-shape:round;background:var(--dmp-fg3)}",
      ".dmp-sub-card[data-state=\"connected\"] .dmp-state-dot{background:var(--dmp-ok)}",
      ".dmp-sub-card[data-state=\"error\"] .dmp-state-dot{background:var(--dsw-alias-state-error-primary,#B53333)}",
      ".dmp-sub-card[data-state=\"error\"] .dmp-sub-state{color:var(--dsw-alias-state-error-primary,#B53333)}",
      ".dmp-sub-agents{margin:6px 0 0;padding:0 0 0 26px;list-style:none;display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:3px 12px}",
      ".dmp-sub-agent{display:flex;align-items:baseline;gap:8px;min-width:0;min-height:22px}",
      ".dmp-btn-primary{flex:none;height:26px;padding:0 12px;border:0;border-radius:7px;background:var(--cldesh-accent-solid,#1F6B42);color:#fff;font:inherit;font-size:12px;font-weight:600;cursor:pointer}",
      ".dmp-btn-primary:hover:not(:disabled){background:var(--cldesh-accent-hover,#175334)}",
      ".dmp-foot{flex:none;display:flex;flex-direction:column;gap:6px;padding:8px 12px;border-top:1px solid var(--dmp-border-soft);background:var(--dmp-bg2)}",
      ".dmp-foot-row{display:flex;flex-wrap:wrap;align-items:center;gap:4px 8px;min-width:0}",
      ".dmp-foot-group{display:flex;align-items:center;gap:8px;min-width:0;flex-wrap:wrap}",
      ".dmp-foot-label{color:var(--dmp-fg3);font-size:11.5px;font-weight:600}",
      ".dmp-link{flex:none;height:26px;padding:0 7px;border:0;border-radius:6px;background:transparent;color:var(--dmp-fg2);font:inherit;font-size:12px;font-weight:500;cursor:pointer}",
      ".dmp-link:hover{background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12));color:var(--dmp-accent-strong)}",
      ".dmp-seg{display:inline-flex;flex-wrap:wrap;gap:2px;padding:2px;border-radius:8px;background:var(--dmp-hover)}",
      ".dmp-config .dmp-seg{background:var(--dmp-bg)}",
      ".dmp-seg-btn{height:24px;padding:0 10px;border:0;border-radius:6px;background:transparent;color:var(--dmp-fg2);font:inherit;font-size:12px;cursor:pointer}",
      ".dmp-seg-btn:hover:not(:disabled){color:var(--dmp-fg)}",
      ".dmp-seg-btn[aria-checked=\"true\"]{background:var(--dmp-bg);color:var(--dmp-fg);box-shadow:inset 0 0 0 1px var(--cldesh-accent,#2F8A57);font-weight:600}",
      ".dmp-config .dmp-seg-btn[aria-checked=\"true\"]{background:var(--dsw-specific-sidebar-nav-item-active-accent,rgb(var(--cldesh-accent-rgb,47 138 87)/.12))}",
      ".dmp-seg-btn:disabled{opacity:.55;cursor:not-allowed}",
      ".dmp-switch{display:inline-flex;align-items:center;gap:6px;min-height:24px;padding:2px 4px;border:0;border-radius:6px;background:transparent;color:var(--dmp-fg2);font:inherit;font-size:12px;cursor:pointer}",
      ".dmp-switch:hover:not(:disabled){color:var(--dmp-fg)}",
      ".dmp-switch:disabled{opacity:.5;cursor:not-allowed}",
      ".dmp-switch-track{position:relative;flex:none;width:28px;height:16px;border-radius:999px;corner-shape:round;background:var(--dmp-border);transition:background .12s}",
      ".dmp-switch-track::after{content:\"\";position:absolute;top:2px;left:2px;width:12px;height:12px;border-radius:50%;corner-shape:round;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .12s}",
      ".dmp-switch[aria-checked=\"true\"] .dmp-switch-track{background:var(--cldesh-accent,#2F8A57)}",
      ".dmp-switch[aria-checked=\"true\"] .dmp-switch-track::after{transform:translateX(12px)}",
      ".dmp-hints{margin:0;padding:8px 10px;border:1px solid var(--dmp-border);border-radius:8px;background:var(--dmp-bg);color:var(--dmp-fg2);font-family:var(--dmp-mono);font-size:10.5px;line-height:15px;white-space:normal;overflow-wrap:anywhere}",
      // Tres teclas a la vista; el resto, tras «Atajos» (un <details> real, sin estado propio).
      ".dmp-hints-short{margin-left:auto;min-width:0;color:var(--dmp-fg3);font-family:var(--dmp-mono);font-size:10.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}",
      ".dmp-help{flex:none}",
      ".dmp-help-btn{display:inline-flex;align-items:center;height:26px;padding:0 8px;border:1px solid var(--dmp-border-soft);border-radius:6px;background:transparent;color:var(--dmp-fg3);font:inherit;font-size:11.5px;cursor:pointer;list-style:none}",
      ".dmp-help-btn::-webkit-details-marker{display:none}",
      ".dmp-help-btn:hover{color:var(--dmp-fg);border-color:var(--dmp-border)}",
      ".dmp-help-btn:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:2px}",
      ".dmp-help[open] .dmp-help-btn{color:var(--dmp-accent-strong);border-color:var(--cldesh-accent,#2F8A57)}",
      // Abierto ocupa su propio renglón del pie: la lista de teclas crece sin tapar los controles.
      ".dmp-help[open]{flex:1 1 100%}",
      ".dmp-help .dmp-hints{margin:6px 0 0;width:auto;box-shadow:none}",
      ".dmp-switch-count{flex:none;padding:0 5px;border-radius:4px;background:var(--dmp-hover);color:var(--dmp-fg3);font-size:10.5px;line-height:15px;font-variant-numeric:tabular-nums}",
      ".dmp-rail-item:focus-visible,.dmp-star:focus-visible,.dmp-gear:focus-visible,.dmp-hide-btn:focus-visible,.dmp-prio-btn:focus-visible,.dmp-cap-chip:focus-visible,.dmp-sec-btn:focus-visible,.dmp-mini-btn:focus-visible,.dmp-retry:focus-visible,.dmp-seg-btn:focus-visible,.dmp-switch:focus-visible,.dmp-link:focus-visible,.dmp-btn-primary:focus-visible,.dmp-more:focus-visible,.dmp-search-clear:focus-visible{outline:2px solid var(--cldesh-focus,#1F6B42);outline-offset:2px;opacity:1}",
      // narrow: rail becomes a chips row
      ".dmp-panel[data-narrow] .dmp-body{display:flex;flex-direction:column}",
      ".dmp-panel[data-narrow] .dmp-rail{flex:none;flex-direction:row;gap:6px;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x proximity;padding:8px 24px 8px 12px;border-right:0;border-bottom:1px solid var(--dmp-border-soft);scrollbar-width:none;mask-image:linear-gradient(to right,#000 0,#000 calc(100% - 20px),transparent 100%);-webkit-mask-image:linear-gradient(to right,#000 0,#000 calc(100% - 20px),transparent 100%)}",
      ".dmp-panel[data-narrow] .dmp-rail::-webkit-scrollbar{display:none}",
      ".dmp-panel[data-narrow] .dmp-rail-head,.dmp-panel[data-narrow] .dmp-rail-sep{display:none}",
      ".dmp-panel[data-narrow] .dmp-rail-item{width:auto;min-height:30px;padding:0 10px;border:1px solid var(--dmp-border-soft);border-radius:8px;white-space:nowrap;scroll-snap-align:start}",
      ".dmp-panel[data-narrow] .dmp-rail-item[aria-pressed=\"true\"]{border-color:var(--cldesh-accent,#2F8A57)}",
      ".dmp-panel[data-narrow] .dmp-badges{max-width:100%}",
      ".dmp-panel[data-narrow] .dmp-help:not([open]){margin-left:auto}",
      ".dmp-panel[data-narrow] .dmp-hints-short{display:none}",
      // En pantalla táctil las cinco acciones de fila ocupaban un renglón entero: prioridad vive en la
      // configuración de la fila (⚙) y aquí quedan ★, ocultar y ⚙ dentro del objetivo de 44 px.
      ".dmp-panel[data-narrow] .dmp-prio-btn{display:none}",
      // El encabezado del proveedor deja de cortar el nombre a diez letras: si no cabe, sus acciones bajan.
      ".dmp-panel[data-narrow] .dmp-section-head{flex-wrap:wrap;row-gap:4px}",
      ".dmp-panel[data-narrow] .dmp-section-actions{flex:0 1 auto;margin-left:auto}",
      // En angosto las acciones tienen renglón propio: ocultas hasta pasar el ratón dejaban huecos en blanco.
      ".dmp-panel[data-narrow] .dmp-section-actions,.dmp-panel[data-narrow] .dmp-star,.dmp-panel[data-narrow] .dmp-gear,.dmp-panel[data-narrow] .dmp-hide-btn{opacity:1}",
      // En móvil el pie crece al envolver (objetivos de 44 px) y podía dejar la lista en 0 de alto: el pie
      // se acota y rueda dentro de sí mismo, así siempre se ven modelos y no se pierde ningún control.
      ".dmp-panel[data-narrow] .dmp-foot{max-height:42%;overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}",
      "@media (pointer:coarse),(max-width:760px){.dmp-trigger,.dmp-rail-item,.dmp-cap-chip,.dmp-sec-btn,.dmp-mini-btn,.dmp-btn-primary,.dmp-link,.dmp-seg-btn,.dmp-switch,.dmp-retry,.dmp-more,.dmp-alias-input,.dmp-help-btn,.dmp-empty-action{min-height:44px}.dmp-star,.dmp-gear,.dmp-hide-btn,.dmp-prio-btn{width:44px;height:44px}.dmp-row{min-height:44px}}",
      "@media (pointer:coarse){.dmp-panel[data-narrow] .dmp-rail-item{min-height:44px}}",
      "@media (pointer:coarse),(max-width:760px){.dmp-panel[data-narrow] .dmp-cap-bar{flex-wrap:nowrap;overflow-x:auto;scroll-snap-type:x proximity;scrollbar-width:none;padding-right:20px;mask-image:linear-gradient(to right,#000 0,#000 calc(100% - 20px),transparent 100%);-webkit-mask-image:linear-gradient(to right,#000 0,#000 calc(100% - 20px),transparent 100%)}.dmp-panel[data-narrow] .dmp-cap-bar::-webkit-scrollbar{display:none}.dmp-panel[data-narrow] .dmp-cap-chip,.dmp-panel[data-narrow] .dmp-link,.dmp-panel[data-narrow] .dmp-switch{flex:none;white-space:nowrap;scroll-snap-align:start}.dmp-panel[data-narrow] .dmp-row{flex-wrap:wrap;row-gap:4px}.dmp-panel[data-narrow] .dmp-copy{flex:1 1 calc(100% - 30px)}.dmp-panel[data-narrow] .dmp-badges{max-width:100%}}",
      "@media (hover:none){.dmp-section-actions{opacity:1}.dmp-star,.dmp-gear,.dmp-hide-btn,.dmp-prio-btn{opacity:1}}",
      ".dmp-trigger,.dmp-close,.dmp-rail-item,.dmp-row,.dmp-cap-chip,.dmp-mini-btn,.dmp-btn-primary,.dmp-seg-btn,.dmp-star,.dmp-gear,.dmp-hide-btn,.dmp-prio-btn,.dmp-sec-btn,.dmp-retry,.dmp-more,.dmp-empty-action,.dmp-link,.dmp-switch,.dmp-search-clear{transition:background .12s,border-color .12s,color .12s,opacity .12s,transform 100ms cubic-bezier(0.2, 0, 0, 1)}",
      ".dmp-trigger:active:not(:disabled),.dmp-close:active,.dmp-rail-item:active,.dmp-row:active,.dmp-cap-chip:active,.dmp-mini-btn:active:not(:disabled),.dmp-btn-primary:active,.dmp-seg-btn:active:not(:disabled),.dmp-star:active,.dmp-gear:active,.dmp-hide-btn:active,.dmp-prio-btn:active,.dmp-sec-btn:active,.dmp-retry:active,.dmp-more:active,.dmp-empty-action:active,.dmp-link:active,.dmp-switch:active,.dmp-search-clear:active{transform:scale(.97)}",
      "@media (prefers-reduced-motion:reduce){.dmp-panel,.dmp-trigger,.dmp-close,.dmp-rail-item,.dmp-row,.dmp-cap-chip,.dmp-mini-btn,.dmp-btn-primary,.dmp-seg-btn,.dmp-star,.dmp-gear,.dmp-hide-btn,.dmp-prio-btn,.dmp-sec-btn,.dmp-retry,.dmp-more,.dmp-empty-action,.dmp-link,.dmp-switch,.dmp-search-clear,.dmp-chevron,.dmp-switch-track,.dmp-switch-track::after,.dmp-search-wrap,.dmp-section-actions{transition:none;transform:none}.dmp-trigger:active:not(:disabled),.dmp-close:active,.dmp-rail-item:active,.dmp-row:active,.dmp-cap-chip:active,.dmp-mini-btn:active:not(:disabled),.dmp-btn-primary:active,.dmp-seg-btn:active:not(:disabled),.dmp-star:active,.dmp-gear:active,.dmp-hide-btn:active,.dmp-prio-btn:active,.dmp-sec-btn:active,.dmp-retry:active,.dmp-more:active,.dmp-empty-action:active,.dmp-link:active,.dmp-switch:active,.dmp-search-clear:active{transform:none}}"
    ].join("\n");

    // settingsScope y sessions se declaran para que apply no corra antes de que existan; connection y commandUi siguen opcionales.
    // En DSH 0.2.x, `settingsScope` no existe: exigirlo dejaba el selector pendiente; se busca con `getService` (y `configForms`).
    const inject = ["slots", "sessions"];

    function apply(ctx) {
      const getService = (name) => {
        try {
          return typeof ctx.get === "function" ? ctx.get(name) : ctx[name];
        } catch {
          return undefined;
        }
      };
      const rpcFor = (prefix) => () => {
        try {
          const connection = getService("connection");
          const rpc = connection && connection.rpc;
          if (!rpc || typeof rpc.call !== "function") return undefined;
          return (endpoint, payload, signal) => rpc.call("/api", prefix + endpoint, payload === undefined ? {} : payload, signal);
        } catch {
          return undefined;
        }
      };
      const prefs = createPrefs();
      const fast = createFast(rpcFor("codex-subscription/"));
      const allow = createAllow();
      const meta = createMeta(rpcFor(""));
      const accounts = createAccounts(rpcFor(""));
      const hub = createHub();
      try {
        if (typeof ctx.provide === "function") ctx.provide("modelPickerUi", Object.freeze({ open: (detail) => hub.open(detail, true) }));
      } catch {
        // Sin el servicio opcional el selector sigue montado en su ranura.
      }
      const bindScopes = () => {
        const bind = scopeBinder(getService);
        if (!bind) return;
        const tryBind = (store, namespace) => {
          if (store.attached()) return;
          try {
            store.attach(bind(namespace));
          } catch {
            // namespace unavailable: store keeps its fallback
          }
        };
        tryBind(prefs, PREFS_NAMESPACE);
        tryBind(fast, CODEX_NAMESPACE);
        tryBind(allow, ALLOW_NAMESPACE);
      };
      bindScopes();
      ctx.effect(() => () => {
        prefs.dispose();
        fast.dispose();
        allow.dispose();
        meta.dispose();
        accounts.dispose();
      }, "model-picker: preference scopes");

      // `dsh:open-model-picker` (dispatched by `/models`, dsh-providers, …) opens the visible picker.
      ctx.effect(() => {
        if (typeof window === "undefined" || !window || typeof window.addEventListener !== "function") return undefined;
        const onOpen = (event) => {
          hub.open(event && event.detail && typeof event.detail === "object" ? event.detail : {});
        };
        window.addEventListener(OPEN_EVENT, onOpen);
        return () => window.removeEventListener(OPEN_EVENT, onOpen);
      }, "model-picker: open event");

      const installCommand = (scope) => {
        const command = scope.commandUi || (typeof scope.get === "function" ? scope.get("commandUi") : undefined);
        if (!command || typeof command.register !== "function") return;
        const effect = typeof scope.effect === "function" ? scope.effect.bind(scope) : ctx.effect.bind(ctx);
        effect(() => {
          try {
            return command.register({
              name: COMMAND_NAME,
              description: () => labels.commandDescription,
              available: (session) => {
                const sessions = getService("sessions");
                const sessionId = session && session.sessionId;
                return !sessions || typeof sessions.subagentAddress !== "function" || sessionId === undefined || sessions.subagentAddress(sessionId) === undefined;
              },
              ui: {
                kind: "action",
                run: (session) => {
                  const sessionId = session && typeof session.sessionId === "string" ? session.sessionId : undefined;
                  // Deferred so the composer finishes consuming the command before focus moves.
                  later(() => dispatchWindowEvent(OPEN_EVENT, sessionId === undefined ? {} : { sessionId }));
                }
              }
            });
          } catch (error) {
            if (typeof console !== "undefined") console.warn("[" + PLUGIN + "] /" + COMMAND_NAME + " no registrado:", error);
            return () => {};
          }
        }, "model-picker: /" + COMMAND_NAME);
      };
      if (typeof ctx.inject === "function") ctx.inject(["commandUi"], installCommand);

      const install = (scope) => {
        const models = scope.modelDirectories || (typeof scope.get === "function" ? scope.get("modelDirectories") : undefined);
        if (!models || typeof models.directoryFor !== "function") return;
        const slots = scope.slots || (typeof scope.get === "function" ? scope.get("slots") : undefined);
        if (!slots || typeof slots.inject !== "function" || typeof slots.register !== "function") return;
        const effect = typeof scope.effect === "function" ? scope.effect.bind(scope) : ctx.effect.bind(ctx);
        effect(() => {
          if (typeof document === "undefined" || !document.head) return undefined;
          const tag = document.createElement("style");
          tag.dataset.plugin = PLUGIN;
          tag.dataset.pluginCss = PLUGIN + "/picker.css";
          tag.textContent = CSS;
          document.head.appendChild(tag);
          return () => tag.remove();
        }, "model-picker: style");
        // Modelos recién agregados desde «Modelos nuevos»: el catálogo del host se vuelve a pedir.
        effect(() => {
          if (typeof window === "undefined" || !window || typeof window.addEventListener !== "function") return undefined;
          const onChanged = () => {
            try {
              models.catalog?.refresh?.();
            } catch {
              // El selector vuelve a cargar al abrirse.
            }
          };
          window.addEventListener(MODELS_CHANGED_EVENT, onChanged);
          return () => window.removeEventListener(MODELS_CHANGED_EVENT, onChanged);
        }, "model-picker: models changed");
        const shared = { pickerPrefs: prefs, pickerFast: fast, pickerMeta: meta, pickerAccounts: accounts, pickerAllow: allow, pickerHub: hub };
        slots.inject(SLOT, () => slots.register({
          name: SLOT,
          priority: PRIORITY,
          inject: (sessionId) => {
            bindScopes();
            const sessions = getService("sessions");
            let directory;
            let directoryStore;
            let selectFailure = null;
            try {
              directory = models.directoryFor(sessionId);
              directoryStore = directory && directory.store;
            } catch {
              directory = null;
            }
            if (!directory || !directoryStore) {
              return Object.assign({ available: false, directory: EMPTY_DIRECTORY, load: () => {}, refresh: () => {}, select: () => Promise.resolve(false), selectError: () => null }, shared);
            }
            const available = !sessions || typeof sessions.subagentAddress !== "function" || sessions.subagentAddress(sessionId) === undefined;
            const load = () => {
              if (!available) return;
              try {
                Promise.resolve(directory.load()).catch(() => {});
              } catch {
                // surfaced on the store
              }
            };
            return Object.assign({
              available,
              directory: directoryStore,
              load,
              // Catálogo vivo de los proveedores locales (OpenCode gratis): el botón del pie lo pide
              // antes de invalidar el catálogo del host, así las novedades entran en la lista.
              refreshCatalog: () => {
                const call = rpcFor("");
                const rpc = typeof call === "function" ? call : undefined;
                const invoke = typeof rpc === "function" ? rpc() : undefined;
                if (typeof invoke !== "function") return Promise.resolve(undefined);
                return invoke("dsh-opencode-models/refresh", {});
              },
              // "Actualizar catálogo": invalidate the shared Host catalog when the service exposes it.
              refresh: () => {
                if (!available) return;
                try {
                  const catalog = models.catalog;
                  if (catalog && typeof catalog.refresh === "function") {
                    catalog.refresh();
                    return;
                  }
                } catch {
                  // fall back to load()
                }
                load();
              },
              // `ModelDirectory.select` es `async`: el fallo se publica en el store y además se lanza para el reintento.
              // La UI aplana el rechazo a `false` pero guarda el motivo: hay ramas que rechazan sin escribir `store.error`.
              select: (selection) => {
                if (!available) return Promise.resolve(false);
                selectFailure = null;
                const beforeStore = directoryStore;
                const beforeCurrent = beforeStore && typeof beforeStore.getSnapshot === "function" ? beforeStore.getSnapshot()?.current : undefined;
                return Promise.resolve()
                  .then(() => directory.select(selection))
                  .then((res) => {
                    if (res && typeof res === "object" && res.ok === false) {
                      const err = res.error;
                      selectFailure = typeof err === "string" ? err : (err && typeof err.message === "string" ? err.message : "");
                      return false;
                    }
                    // El host confirma con `current` en el store. Antes se escribía `catalog.value.default`
                    // con la selección pedida aunque no se hubiera guardado: se mostraba como «predeterminado».
                    const store = directoryStore;
                    const snapshot = store && typeof store.getSnapshot === "function" ? store.getSnapshot() : undefined;
                    const current = snapshot ? snapshot.current : undefined;
                    const confirmed = current !== null && typeof current === "object"
                      && current.provider === selection.provider
                      && current.model === selection.model
                      && (selection.reasoningEffort === undefined || current.reasoningEffort === selection.reasoningEffort)
                      && snapshot.status !== "error"
                      && (snapshot.pending === null || snapshot.pending === undefined);
                    if (snapshot && typeof snapshot.error === "string" && snapshot.error) {
                      selectFailure = snapshot.error;
                      return false;
                    }
                    if (!confirmed) {
                      // La proyección de la sesión puede llegar tarde o nunca: se refleja lo guardado solo si nadie
                      // movió `current` mientras tanto. El predeterminado del catálogo exige confirmación del host.
                      const sameSelection = (a, b) => a?.provider === b?.provider && a?.model === b?.model && a?.reasoningEffort === b?.reasoningEffort;
                      if (snapshot && typeof store.set === "function" && sameSelection(current, beforeCurrent)) {
                        store.set(Object.assign({}, snapshot, {
                          current: Object.assign({ provider: selection.provider, model: selection.model },
                            selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort })
                        }));
                      }
                      return true;
                    }
                    const catalogStore = models && models.catalog && models.catalog.store;
                    if (catalogStore && typeof catalogStore.getSnapshot === "function" && typeof catalogStore.set === "function") {
                      const catSnap = catalogStore.getSnapshot();
                      if (catSnap && catSnap.value && typeof catSnap.value === "object") {
                        catalogStore.set(Object.assign({}, catSnap, {
                          value: Object.assign({}, catSnap.value, { default: Object.assign({}, current) })
                        }));
                      }
                    }
                    return true;
                  }, (error) => {
                    selectFailure = error instanceof Error ? error.message : String(error ?? "");
                    return false;
                  });
              },
              selectError: () => selectFailure
            }, shared);
          }
        }, ModelPicker));
      };

      if (typeof ctx.inject === "function") ctx.inject(["slots", "modelDirectories"], install);
      else install(ctx);
    }

    exports.apply = apply;
    exports.inject = inject;
    exports.__test = {
      openQuery,
      samePosition,
      matchesTokens,
      searchStats,
      highlightRanges,
      hiddenSetOf,
      filterModels,
      parseQueryFilters,
      sortModelsByPriority,
      buildRail,
      buildSections,
      buildSubscription,
      limitSections,
      formatContext,
      formatPrice,
      badgesFor,
      toggleFavorite,
      moveFavorite,
      setFavoritePriority,
      toggleHidden,
      toggleHiddenProvider,
      togglePinnedProvider,
      hideNonFavoritesInGroup,
      hideModelsByPattern,
      setDefaultEffort,
      setModelAlias,
      toggleAllowed,
      isAllowed,
      pushRecent,
      flattenForKeyboard,
      countByProvider,
      placePanel,
      keyOf,
      splitKey,
      isNotFound,
      supportsFast,
      fastVisible,
      effortLabelOf,
      labels,
      triggerModelView,
      createPrefs,
      createFast,
      createAllow,
      createMeta,
      createAccounts,
      createHub,
      openConnect,
      ModelPicker,
      PickerPanel,
      FOCUSABLE,
      focusEl,
      trapFocusTab,
      RowConfig,
      modalityLabel,
      SubscriptionSection,
      CSS,
      providerConnectionOf,
      CAPABILITY_FILTERS,
      constants: { PLUGIN, SLOT, PRIORITY, SEP, RECENTS_MAX, RENDER_LIMIT, CODEX_PROVIDER, PREFS_NAMESPACE, CODEX_NAMESPACE, ALLOW_NAMESPACE, OPEN_EVENT, CONNECT_EVENT, COMMAND_NAME, META_ENDPOINT, ACCOUNTS_ENDPOINT }
    };
    return module.exports;
  }
});
