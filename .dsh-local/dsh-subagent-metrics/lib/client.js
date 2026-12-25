window.__ModuleLoader__.load({
  id: "dsh-subagent-metrics",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const react = require("react");
    let reactDom = null;
    try { reactDom = require("react-dom"); } catch { reactDom = null; }
    const jsx = require("react/jsx-runtime");
    const primitives = require("@deepseek-ai/dsh-client-ui-primitives");

    const PKG = "dsh-subagent-metrics";
    const CONVERSATION_NS = "conversation";

    /**
     * Hook binding resolved at CALL time.
     *
     * The browser always reads the real `react` module; the node test renderer
     * swaps `reactForHooks` for a runtime that genuinely executes effects, which
     * is what lets the subscription lifecycle be tested rather than stubbed.
     */
    let reactForHooks = react;
    const useState = (initial) => reactForHooks.useState(initial);
    const useEffect = (effect, deps) => reactForHooks.useEffect(effect, deps);
    const useMemo = (factory, deps) => reactForHooks.useMemo(factory, deps);
    const useCallback = (fn, deps) => reactForHooks.useCallback(fn, deps);
    const useRef = (initial) => reactForHooks.useRef(initial);

    // One small registry feeds the session-scoped composer dock. Entries are
    // keyed only by real tool-call ids; they are never synthesized from text.
    const dockEntries = new Map();
    const dockEnrichments = new Map();
    const dismissedDockKeys = new Set();
    const stoppedChildIds = new Set();
    const dockListeners = new Set();
    const routingLoads = new WeakSet();
    function notifyDock() {
      for (const listener of [...dockListeners]) listener();
    }
    /** Dos entradas del dock con los mismos valores no merecen otro aviso (ni otro render). */
    function sameDockEntry(a, b) {
      if (a === b) return true;
      if (!a || !b) return false;
      const keys = Object.keys(b);
      if (keys.length !== Object.keys(a).length) return false;
      for (const key of keys) if (!Object.is(a[key], b[key])) return false;
      return true;
    }
    function publishDockEntry(key, entry) {
      if (!key) return;
      if (entry === null) {
        if (!dockEntries.has(key) && !dockEnrichments.has(key)) return;
        dockEntries.delete(key);
        dockEnrichments.delete(key);
        notifyDock();
        return;
      }
      if (dismissedDockKeys.has(key)) return;
      if (sameDockEntry(dockEntries.get(key), entry)) return;
      dockEntries.set(key, entry);
      notifyDock();
    }
    function publishDockBaseEntry(key, base) {
      if (!key) return;
      if (dismissedDockKeys.has(key)) return;
      const existing = dockEntries.get(key) || {};
      const merged = Object.assign({}, existing, base, dockEnrichments.get(key) || {});
      if (dockEntries.has(key) && sameDockEntry(existing, merged)) return;
      dockEntries.set(key, merged);
      notifyDock();
    }
    function subscribeDock(listener) {
      dockListeners.add(listener);
      return () => dockListeners.delete(listener);
    }
    function classifyDockEntryCategory(entry) {
      const st = entry && typeof entry.state === "string" ? entry.state : "";
      if (st === "en curso" || st === "iniciando" || st === "iniciado") return "active";
      if (st === "falló") return "failed";
      return "completed";
    }
    // Delete is a server action: only ids in `value.deletedIds` leave the list (and fire `dsh:subagents-deleted`).
    // A failure or `deletedIds: []` keeps the row, says why and allows a retry.
    const DELETE_PATH = "/api/dsh-subagent-routing/subagents/delete";
    const DELETE_METHOD = "dsh-subagent-routing/subagents/delete";
    const pendingDeleteKeys = new Set();
    const deleteErrors = new Map();
    const inFlightDeletes = new Set();
    /**
     * A row whose child session id never resolved cannot be deleted individually
     * from here: the host's filter falls back to the status bucket, so an id-less
     * request would delete every subagent in that state. The bulk actions instead
     * sweep by SESSION + status, which also covers id-less rows (see below).
     */
    const NO_CHILD_ID_MESSAGE = "No se puede borrar solo esta fila: el servidor necesita el id de sesión del hijo y esta fila no lo tiene. «Borrar fallidos/terminados» en el encabezado sí limpia todas las de la sesión, incluidas las que no tienen id.";
    function describeDeleteFailure(status, code, message) {
      const detail = typeof message === "string" && message.trim() !== "" ? " " + message.trim().slice(0, 200) : "";
      // Un fallo de transporte o un 5xx NO prueba que el servidor no haya borrado
      // algo: pudo mutar y perderse la respuesta. El texto sólo puede afirmar que el
      // borrado no se confirmó y que la fila se conserva.
      if (status === 404) return "El servidor no tiene la ruta de borrado (404): el borrado no se confirmó y la fila se conserva." + detail;
      if (Number.isFinite(status) && status >= 500) return "El servidor falló al borrar (" + status + "): el borrado no se confirmó y la fila se conserva." + detail;
      if (Number.isFinite(status) && status >= 400) return "El servidor rechazó el borrado (" + status + "): el borrado no se confirmó y la fila se conserva." + detail;
      if (typeof code === "string" && code !== "") return "No se pudo confirmar el borrado (" + code + "): la fila se conserva." + detail;
      return "El servidor no confirmó el borrado: la fila se conserva." + detail;
    }
    /**
     * Ids the host says it actually deleted (`value.deletedIds`).
     * @param value - `result.value` of a confirmed response.
     * @returns {string[]|null} the ids, or `null` when the answer is not the
     *   documented list of strings (so nothing may be treated as deleted).
     */
    function confirmedDeletedIds(value) {
      if (value === null || typeof value !== "object") return null;
      const list = value.deletedIds;
      if (!Array.isArray(list)) return null;
      for (const id of list) if (typeof id !== "string" || id === "") return null;
      return [...list];
    }
    /**
     * Why one row stays after the host answered.
     * @param outcome - transport/envelope outcome.
     * @param confirmed - ids confirmed by the host, or null when malformed.
     * @param childId - the row's own child session id (`""` when unknown).
     * @returns {string} human-readable reason.
     */
    function describeUnconfirmed(outcome, confirmed, childId) {
      if (!outcome.ok) return outcome.error;
      if (confirmed === null) return "El servidor respondió sin una lista `deletedIds` válida: no se borró nada de la lista.";
      if (confirmed.length === 0) return "El servidor confirmó la petición pero no borró ningún subagente (0 ids): la fila se conserva. Reintenta o bórrala desde «Borrar fallidos».";
      if (childId === "") return "Esta fila no tiene id de sesión del hijo, así que el servidor no pudo confirmarla: se conserva. «Borrar fallidos/terminados» la limpia igual (barrido de la sesión).";
      return "El servidor no confirmó el borrado de este subagente (id " + childId + "): la fila se conserva. Reintenta o bórrala desde el host.";
    }
    /** Tell the browser which subagents the HOST confirmed deleting (never the requested payload). */
    function announceDeleted(ids, status, sessionId) {
      if (!Array.isArray(ids) || ids.length === 0) return;
      try {
        if (typeof window !== "undefined" && typeof window.dispatchEvent === "function" && typeof CustomEvent === "function") {
          window.dispatchEvent(new CustomEvent("dsh:subagents-deleted", {
            detail: { status, ids: [...ids], ...(sessionId ? { sessionId } : {}) },
          }));
        }
      } catch { /* el aviso es cosmético: los ids ya están confirmados por el host */ }
    }
    /**
     * POST the delete and resolve ONLY with the host's answer envelope.
     *
     * Wire contract (unchanged): `{type:'client-request', rpcId, method,
     * payload}` out, `{type:'server-response', result:{ok:true,value}}` back.
     * Anything else — non-2xx status, unparseable body, `result.ok !== true`,
     * network failure — is a failure. Confirming WHICH ids were deleted is the
     * caller's job (`confirmedDeletedIds`), because `ok` alone proves nothing.
     *
     * @param payload - filter sent to `/api/dsh-subagent-routing/subagents/delete`.
     * @returns {Promise<{ok: boolean, value?: unknown, error?: string}>} outcome.
     */
    async function requestServerSubagentDelete(payload) {
      if (typeof fetch !== "function") return { ok: false, error: "No hay transporte para hablar con el servidor: el borrado no se envió y la fila se conserva." };
      let response;
      try {
        response = await fetch(DELETE_PATH, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            type: "client-request",
            rpcId: "dock-delete-" + Date.now(),
            method: DELETE_METHOD,
            payload,
          }),
        });
      } catch {
        return { ok: false, error: "No se pudo contactar al servidor: el borrado no se confirmó y la fila se conserva. Reintenta cuando vuelva la conexión." };
      }
      const status = Number(response === null || response === undefined ? NaN : response.status);
      let body;
      try { body = await response.json(); } catch { body = undefined; }
      const result = body !== null && typeof body === "object" ? body.result : undefined;
      const confirmed = Number.isFinite(status) && status >= 200 && status < 300
        && body !== undefined && body !== null && body.type === "server-response"
        && result !== undefined && result !== null && result.ok === true;
      if (!confirmed) {
        const failureError = result !== undefined && result !== null && result.error ? result.error : undefined;
        const code = failureError && typeof failureError.code === "string" ? failureError.code : "";
        const message = failureError && typeof failureError.message === "string" ? failureError.message : "";
        return { ok: false, error: describeDeleteFailure(status, code, message) };
      }
      return { ok: true, value: result.value };
    }
    /** Track one request so the node suite can await every in-flight delete. */
    function trackDeleteRequest(payload) {
      const outcome = requestServerSubagentDelete(payload);
      inFlightDeletes.add(outcome);
      const settle = () => { inFlightDeletes.delete(outcome); };
      outcome.then(settle, settle);
      return outcome;
    }
    function readDeleteState(key) {
      const message = deleteErrors.get(key);
      return {
        pending: key ? pendingDeleteKeys.has(key) : false,
        error: typeof message === "string" ? message : "",
      };
    }
    function useDeleteState(key) {
      const [state, setState] = useState(() => readDeleteState(key));
      useEffect(() => {
        const read = () => {
          const next = readDeleteState(key);
          setState((previous) => (previous.pending === next.pending && previous.error === next.error ? previous : next));
        };
        read();
        if (!key) return undefined;
        return subscribeDock(read);
      }, [key]);
      return state;
    }
    /**
     * Ask the host to delete ONE entry. Locally synchronous: marks it pending
     * (which blocks a double submit) and only hides the row once the host
     * confirms.
     *
     * FAIL-CLOSED BEFORE THE POST: a row without a child session id is never
     * sent. The host's delete filter falls back to the status bucket, so an
     * id-less request would delete EVERY subagent in that state.
     * @param key - dock key of the entry.
     * @returns {object|null} `{key, category, childSessionId, pending, error?}`.
     */
    function deleteDockEntry(key) {
      if (!key) return null;
      const entry = dockEntries.get(key) || dockEnrichments.get(key) || null;
      if (entry === null) return null;
      const childId = entry && typeof entry.childSessionId === "string" && entry.childSessionId !== "" ? entry.childSessionId : "";
      const category = classifyDockEntryCategory(entry);
      if (pendingDeleteKeys.has(key)) {
        return { key, category, childSessionId: childId || null, pending: true };
      }
      if (childId === "") {
        // Cero peticiones: sin ids el servidor borraría todos los de ese estado.
        deleteErrors.set(key, NO_CHILD_ID_MESSAGE);
        notifyDock();
        return { key, category, childSessionId: null, pending: false, error: NO_CHILD_ID_MESSAGE };
      }
      pendingDeleteKeys.add(key);
      deleteErrors.delete(key);
      notifyDock();
      trackDeleteRequest({
        ids: [childId],
        sessionId: entry && entry.sessionId ? entry.sessionId : undefined,
        dockKey: key,
      }).then((outcome) => {
        pendingDeleteKeys.delete(key);
        const confirmed = outcome.ok ? confirmedDeletedIds(outcome.value) : null;
        const deleted = confirmed !== null && confirmed.includes(childId);
        if (deleted) {
          dismissedDockKeys.add(key);
          stoppedChildIds.add(childId);
          dockEntries.delete(key);
          dockEnrichments.delete(key);
          deleteErrors.delete(key);
        } else {
          deleteErrors.set(key, describeUnconfirmed(outcome, confirmed, childId));
        }
        // El aviso lleva los ids que el HOST dice haber borrado, no lo pedido.
        announceDeleted(confirmed, category, entry && entry.sessionId ? entry.sessionId : undefined);
        notifyDock();
      }).catch(() => { /* el error ya quedó en deleteErrors; nada que relanzar */ });
      return { key, category, childSessionId: childId, pending: true };
    }
    /**
     * Ask the host to delete the entries of one state.
     *
     * With a sessionId the bulk action sweeps the SERVER by session + status:
     * the parent match confines the sweep to this session's children, so it also
     * covers rows whose child session id never resolved (foreground native runs,
     * failures before start) and one ROW's ✕ stays fail-closed for those. The
     * sweep counts as confirmed for every asked row when the server removed at
     * least one id in that state bucket.
     *
     * Without a sessionId the ids-only fail-closed path stays: a bare status
     * filter would delete every subagent in that state across all sessions.
     * @param sessionId - parent session the caller is looking at.
     * @param targetStatus - `all` | `active` | `failed` | `completed`.
     * @returns {object} `{deletedCount, deletedKeys, childIds, skippedKeys, pending}`.
     */
    function deleteDockEntriesByStatus(sessionId, targetStatus) {
      const norm = typeof targetStatus === "string" ? targetStatus.trim().toLowerCase() : "all";
      const askedKeys = [];
      const knownIds = [];
      const skippedKeys = [];
      for (const [key, entry] of [...dockEntries.entries()]) {
        if (pendingDeleteKeys.has(key)) continue;
        if (sessionId && entry.sessionId && entry.sessionId !== sessionId) continue;
        const category = classifyDockEntryCategory(entry);
        if (norm !== "all" && category !== norm) continue;
        const id = entry && typeof entry.childSessionId === "string" ? entry.childSessionId : "";
        askedKeys.push(key);
        if (id !== "") knownIds.push(id);
        else skippedKeys.push(key);
      }
      const sweeping = Boolean(sessionId) && askedKeys.length > 0;
      const sendKeys = sweeping ? [...askedKeys] : askedKeys.filter((key) => !skippedKeys.includes(key));
      if (!sweeping) {
        for (const key of skippedKeys) deleteErrors.set(key, NO_CHILD_ID_MESSAGE);
        if (knownIds.length === 0) {
          // Cero peticiones y cero avisos: no hay id concreto que borrar.
          const nothingAsked = askedKeys.length === 0;
          if (!nothingAsked) notifyDock();
          return { deletedCount: 0, deletedKeys: [], childIds: [], skippedKeys, pending: false };
        }
      }
      for (const key of sendKeys) {
        pendingDeleteKeys.add(key);
        deleteErrors.delete(key);
      }
      notifyDock();
      trackDeleteRequest(sweeping ? {
        status: norm,
        sessionId,
      } : {
        ids: knownIds,
        sessionId: sessionId || undefined,
      }).then((outcome) => {
        const confirmed = outcome.ok ? confirmedDeletedIds(outcome.value) : null;
        let bucketDeleted = false;
        if (confirmed !== null && sweeping) {
          const byStatus = outcome.value && typeof outcome.value === "object" && !Array.isArray(outcome.value)
            && outcome.value.deletedByStatus && typeof outcome.value.deletedByStatus === "object"
            ? outcome.value.deletedByStatus : null;
          const bucket = norm === "all"
            ? confirmed.length
            : (byStatus && Array.isArray(byStatus[norm]) ? byStatus[norm].length : confirmed.length);
          bucketDeleted = bucket > 0;
        }
        for (const key of sendKeys) {
          pendingDeleteKeys.delete(key);
          const row = dockEntries.get(key) || dockEnrichments.get(key) || null;
          const rowId = row && typeof row.childSessionId === "string" ? row.childSessionId : "";
          const deleted = sweeping ? bucketDeleted : (confirmed !== null && rowId !== "" && confirmed.includes(rowId));
          if (deleted) {
            dismissedDockKeys.add(key);
            stoppedChildIds.add(rowId);
            dockEntries.delete(key);
            dockEnrichments.delete(key);
            deleteErrors.delete(key);
          } else {
            deleteErrors.set(key, describeUnconfirmed(outcome, confirmed, rowId));
          }
        }
        // Un solo aviso, con los ids que el host confirmó (parcial incluido).
        announceDeleted(confirmed, norm, sessionId || undefined);
        notifyDock();
      }).catch(() => { /* el error ya quedó en deleteErrors; nada que relanzar */ });
      return { deletedCount: sendKeys.length, deletedKeys: [...sendKeys], childIds: [...knownIds], skippedKeys, pending: true };
    }
    function resetDismissedDockKeys() {
      dismissedDockKeys.clear();
      stoppedChildIds.clear();
      notifyDock();
    }

    // CSS
    const CSS = [
      // La marca y su animación las publica dsh-cldesh-ui (lib/logo.js); sin él queda un punto.
      ".cldesh-ui-spinner{display:inline-flex;flex:none;align-items:center;justify-content:center;width:1em;height:1em;font-size:var(--cldesh-spinner-size,15px);line-height:1;color:var(--cldesh-accent-text,#1F6B42);font-style:normal}",
      ".cldesh-ui-spinner::before{content:\"\";display:block;width:1em;height:1em;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards}",
      "@media (prefers-reduced-motion:reduce){.cldesh-ui-spinner::before{animation:none;-webkit-mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%));mask-image:var(--cldesh-mark,radial-gradient(circle,#000 36%,transparent 40%))}}",
      // 11 px: la marca ocupa el lugar del punto que latía en la etiqueta de estado y en la fila del panel.
      "[data-dsh-sm-spin]{--cldesh-spinner-size:11px}",
      // Un solo par de tokens para foco y texto de acento: el borde del host (l4) no llegaba a 3:1 como anillo
      // y el acento base no alcanza como texto de 11 px sobre las capas grises.
      ".dsh-sm_card,.dsh-sm_dock{--dsh-sm-focus:var(--cldesh-focus,#1F6B42);--dsh-sm-accent-text:var(--cldesh-accent-text,#1F6B42)}",
      "body[data-ds-dark-theme] .dsh-sm_card,body[data-ds-dark-theme] .dsh-sm_dock{--dsh-sm-focus:var(--cldesh-focus,#62BE8A);--dsh-sm-accent-text:var(--cldesh-accent-text,#8ED6AD)}",
      ".dsh-sm_toggle:focus-visible,.dsh-sm_outputtoggle:focus-visible,.dsh-sm_open:focus-visible,.dsh-sm_carddelete:focus-visible,.dsh-sm_docktoggle:focus-visible,.dsh-sm_dock button:focus-visible{outline:2px solid var(--dsh-sm-focus);outline-offset:1px}",
      ".dsh-sm_card{display:flex;flex-direction:column;min-width:0;margin:8px 0;padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:color-mix(in srgb,var(--dsw-alias-bg-layer-1) 72%,transparent);font-family:inherit;font-size:13px;line-height:1.45}",
      ".dsh-sm_card *{font-family:inherit}",
      ".dsh-sm_head{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:start;gap:3px 12px;min-width:0}",
      ".dsh-sm_title{grid-column:1;grid-row:1;color:var(--dsw-alias-label-primary);font-size:14px;font-weight:550;line-height:20px;min-width:0;overflow-wrap:anywhere}",
      ".dsh-sm_state{grid-column:2;grid-row:1;display:inline-flex;align-items:center;justify-content:flex-end;gap:6px;white-space:nowrap;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));font-size:11px;line-height:18px}",
      ".dsh-sm_state .dsh-sm_dot{width:8px;height:8px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-label-caption)}",
      ".dsh-sm_dot[data-state=done]{background:var(--dsw-alias-state-success-primary,#55a77b)}",
      ".dsh-sm_dot[data-state=error]{background:var(--dsw-alias-state-error-primary)}",
      ".dsh-sm_dot[data-state=inactive],.dsh-sm_dot[data-state=unknown]{background:var(--dsw-alias-label-caption)}",
      ".dsh-sm_meta{grid-column:1;grid-row:2;display:flex;align-items:center;gap:7px;min-width:0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}",
      ".dsh-sm_route{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dsh-sm_effort{flex:none;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary))}",
      ".dsh-sm_actions{grid-column:2;grid-row:2;display:flex;align-items:center;justify-content:flex-end;gap:4px}",
      ".dsh-sm_summary{color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}",
      ".dsh-sm_sep{color:var(--dsw-alias-label-caption)}",
      ".dsh-sm_output{background:var(--dsw-alias-markdown-code-block);border-radius:12px;margin:4px 0 4px 22px;padding:10px 12px;max-height:220px;overflow:auto;white-space:pre-wrap;word-break:break-word;font:var(--dsw-font-markdown-code-block-small);color:var(--dsw-alias-label-secondary)}",
      ".dsh-sm_output[data-error]{color:var(--dsw-alias-state-error-primary)}",
      ".dsh-sm_bar{display:flex;flex-wrap:wrap;align-items:center;gap:3px 10px;margin:9px 0 0;padding:8px 0 0;font-size:12px;line-height:18px;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));border-top:1px solid var(--dsw-alias-border-l1);min-width:0}",
      ".dsh-sm_detailactions{display:flex;align-items:center;gap:8px;flex:1 0 100%;min-height:24px}",
      ".dsh-sm_seg{white-space:nowrap;min-width:0;overflow:hidden;text-overflow:ellipsis}",
      ".dsh-sm_muted{font-style:italic}",
      ".dsh-sm_toggle{display:inline-flex;align-items:center;gap:6px;min-height:24px;padding:1px 8px 1px 4px;border:0;border-radius:5px;background:transparent;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));font:inherit;cursor:pointer}",
      ".dsh-sm_toggle:hover,.dsh-sm_toggle:focus-visible{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}",
      ".dsh-sm_outputtoggle{display:inline-flex;align-items:center;min-height:24px;padding:1px 8px;border:0;border-radius:5px;background:transparent;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));font:inherit;cursor:pointer}",
      ".dsh-sm_outputtoggle:hover,.dsh-sm_outputtoggle:focus-visible{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}",
      ".dsh-sm_open{display:inline-flex;align-items:center;gap:4px;min-height:24px;padding:1px 8px;margin-right:-8px;border:0;border-radius:5px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;cursor:pointer}",
      ".dsh-sm_open:hover,.dsh-sm_open:focus-visible{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-bg-layer-1)}",
      ".dsh-sm_dot{flex:none;display:inline-flex}",
      // Chevron dibujado: el carácter ⌄ caía por debajo de la línea en Segoe UI.
      ".dsh-sm_chev{flex:none;width:6px;height:6px;margin:0 2px 2px;border:solid currentColor;border-width:0 1.5px 1.5px 0;rotate:45deg;transition:rotate var(--cldesh-dur-chevron,.12s) ease}",
      ".dsh-sm_toggle[aria-expanded=true] .dsh-sm_chev{rotate:225deg;margin:3px 2px 0}",
      ".dsh-sm_seg,.dsh-sm_detail{transition:opacity .15s cubic-bezier(.2,0,0,1)}@starting-style{.dsh-sm_seg,.dsh-sm_detail{opacity:0}}",
      "@media (prefers-reduced-motion:reduce){.dsh-sm_chev{transition:none}}",
      ".dsh-sm_detail{flex:1 0 100%;margin:4px 0 0;padding:9px 10px;border-radius:7px;background:var(--dsw-alias-bg-layer-1);display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px 16px;font-size:12px;line-height:18px}",
      // Panel de subagentes fuera de vista: una sola superficie con filas compactas (antes, una tarjeta con
      // sombra, borde y pie por subagente). Fila: punto de estado, tarea en una línea, modelo corto y estado;
      // las acciones y la ✕ aparecen al pasar el mouse o con el foco (siempre en pantallas táctiles).
      ".dsh-sm_dockhead{display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:3px 4px 3px 6px;color:var(--dsw-alias-label-primary);font-size:12.5px;font-weight:600}",
      ".dsh-sm_dockcount{display:inline-flex;align-items:center;justify-content:center;min-width:18px;height:18px;padding:0 5px;border-radius:999px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.16));color:var(--dsw-alias-label-secondary);font-size:11px;font-weight:600;margin-right:auto}",
      ".dsh-sm_dockbulk{display:flex;flex-wrap:wrap;align-items:center;gap:2px;width:100%;margin:0 0 2px -4px}",
      ".dsh-sm_docktoggle{all:unset;display:inline-flex;align-items:center;gap:6px;cursor:pointer;font:inherit;color:inherit;border-radius:6px;padding:2px 4px 2px 2px}",
      ".dsh-sm_docktoggle:hover{color:var(--dsw-alias-label-primary)}",
      ".dsh-sm_dockchev{display:inline-block;width:10px;font-size:11px;line-height:1;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));text-align:center}",
      ".dsh-sm_docksummary{flex:1 1 auto;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:400;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));text-align:right}",
      ".dsh-sm_dock[data-collapsed=\"true\"] .dsh-sm_dockcount{margin-right:0}",
      ".dsh-sm_dock[data-collapsed=\"true\"] .dsh-sm_dockrow{display:none}",
      ".dsh-sm_dockbulk button{display:inline-flex;align-items:center;min-height:20px!important;padding:1px 6px!important;border:0!important;border-radius:5px!important;background:transparent!important;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary))!important;font-size:11px!important;font-weight:500!important;cursor:pointer;transition:background .12s,color .12s}",
      ".dsh-sm_dockbulk button:hover:not(:disabled),.dsh-sm_dockbulk button:focus-visible{color:var(--dsw-alias-label-primary)!important;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12))!important}",
      ".dsh-sm_dockbulk button[data-bulk=active]:hover:not(:disabled),.dsh-sm_dockbulk button[data-bulk=failed]:hover:not(:disabled),.dsh-sm_dockbulk button[data-bulk=all]:hover:not(:disabled){color:var(--dsw-alias-state-error-primary)!important}",
      ".dsh-sm_dockrow{position:relative;display:grid;grid-template-columns:8px minmax(0,1fr) auto;column-gap:8px;row-gap:0;align-items:center;min-width:0;padding:6px 8px;border-radius:8px;font-family:inherit;font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary);transition:background .12s}",
      ".dsh-sm_dockrow:hover,.dsh-sm_dockrow:focus-within{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.08))}",
      ".dsh-sm_dockrow::before{content:\"\";grid-column:1;grid-row:1;justify-self:center;width:7px;height:7px;border-radius:50%;corner-shape:round;background:var(--dsw-alias-label-caption);opacity:.8}",
      // En curso, la fila del panel dibuja el logo en su columna de estado (::before, sin tocar la grilla).
      ".dsh-sm_dockrow[data-state=ongoing]::before{content:\"\";display:block;width:1em;height:1em;background:currentColor;-webkit-mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;mask:var(--cldesh-mark-quick,radial-gradient(circle,#000 36%,transparent 40%)) center/100% 100% no-repeat;animation:cldesh-mark-long 1ms 5.2s step-end forwards;border-radius:0;opacity:1;font-size:13px;color:var(--cldesh-accent-text,#1F6B42)}",
      ".dsh-sm_dockrow[data-state=done]::before{background:var(--dsw-alias-state-success-primary,#55a77b);opacity:1}",
      ".dsh-sm_dockrow[data-state=error]::before{background:var(--dsw-alias-state-error-primary);opacity:1}",
      "@media (prefers-reduced-motion:reduce){.dsh-sm_dockrow[data-state=ongoing]::before{animation:none;opacity:1;transform:none}.dsh-sm_dockrow,.dsh-sm_dockactions,.dsh-sm_dockdismiss,.dsh-sm_dockbulk button{transition:none}}",
      ".dsh-sm_docktask{grid-column:2/4;grid-row:1;min-width:0;padding-right:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-primary);font-size:13px;line-height:18px;font-weight:500}",
      ".dsh-sm_dockmeta{grid-column:2;grid-row:2;min-width:0;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));font-size:11.5px;line-height:16px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}",
      ".dsh-sm_dockfooter{display:contents}",
      ".dsh-sm_dockstate{grid-column:3;grid-row:2;justify-self:end;white-space:nowrap;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));font-size:11px;line-height:16px}",
      ".dsh-sm_dockrow[data-state=ongoing] .dsh-sm_dockstate{color:var(--dsh-sm-accent-text)}",
      ".dsh-sm_dockrow[data-state=error] .dsh-sm_dockstate{color:var(--dsw-alias-state-error-primary)}",
      ".dsh-sm_dockdot{display:none}",
      ".dsh-sm_dockactions{position:absolute;right:6px;bottom:4px;display:flex;align-items:center;gap:2px;padding-left:14px;background:linear-gradient(90deg,transparent,var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1)) 12px);opacity:0;pointer-events:none;transition:opacity .12s}",
      ".dsh-sm_dockrow:hover .dsh-sm_dockactions,.dsh-sm_dockrow:focus-within .dsh-sm_dockactions{opacity:1;pointer-events:auto}",
      ".dsh-sm_dockactions button{min-height:20px!important;padding:1px 6px!important;border:0!important;border-radius:5px!important;background:transparent!important;color:var(--dsw-alias-label-secondary)!important;font-size:11px!important;font-weight:500}",
      ".dsh-sm_dockactions button:hover:not(:disabled),.dsh-sm_dockactions button:focus-visible{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14))!important;color:var(--dsw-alias-label-primary)!important}",
      // «Abrir chat» es la acción principal de la fila.
      ".dsh-sm_dockactions button[aria-label='Abrir el chat del subagente']{color:var(--dsh-sm-accent-text)!important}",
      ".dsh-sm_dockdismiss{position:absolute;top:4px;right:4px;width:24px;height:24px;min-height:24px!important;padding:0!important;display:inline-flex;align-items:center;justify-content:center;border:0!important;border-radius:5px!important;background:transparent!important;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary))!important;font-size:11px!important;line-height:1;cursor:pointer;opacity:0;transition:opacity .12s,background .12s,color .12s}",
      ".dsh-sm_dockrow:hover .dsh-sm_dockdismiss,.dsh-sm_dockrow:focus-within .dsh-sm_dockdismiss,.dsh-sm_dockdismiss[data-pending=true],.dsh-sm_dockdismiss:focus-visible{opacity:.8}",
      ".dsh-sm_dockdismiss:focus-visible{opacity:1!important;outline:2px solid var(--dsh-sm-focus);outline-offset:1px}",
      ".dsh-sm_dockdismiss:hover{opacity:1!important;color:var(--dsw-alias-state-error-primary)!important;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 12%,transparent)!important}",
      "@media (hover:none){.dsh-sm_dockactions{position:static;grid-column:2/4;grid-row:3;justify-content:flex-end;padding:2px 0 0;background:none;opacity:1;pointer-events:auto}.dsh-sm_dockdismiss{opacity:.8}}",
      "@media (pointer:coarse){.dsh-sm_card button,.dsh-sm_dock button{min-width:44px!important;min-height:44px!important}.dsh-sm_dockdismiss{width:44px;height:44px}.dsh-sm_docktask{padding-right:48px}}",
      "@media (max-width:760px){.dsh-sm_card button,.dsh-sm_dock button{min-width:44px!important;min-height:44px!important}.dsh-sm_dockdismiss{width:44px;height:44px}.dsh-sm_docktask{padding-right:48px}}",
      ".dsh-sm_carddelete{display:inline-flex;align-items:center;gap:3px;min-height:20px;padding:1px 6px;border:0;border-radius:5px;background:transparent;color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));font:inherit;font-size:11px;cursor:pointer}",
      ".dsh-sm_carddelete:hover,.dsh-sm_carddelete:focus-visible{color:var(--dsw-alias-state-error-primary);background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent)}",
      ".dsh-sm_carddelete:disabled,.dsh-sm_dockdismiss:disabled{cursor:progress;opacity:.55}",
      ".dsh-sm_carderror{margin-top:6px;padding:5px 7px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);border-radius:6px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);color:var(--dsw-alias-state-error-primary,var(--dsw-alias-label-primary));font-size:11px;line-height:16px;overflow-wrap:anywhere}",
      ".dsh-sm_dockerror{align-self:stretch;margin:0 8px;padding:5px 7px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary) 45%,transparent);border-radius:6px;background:color-mix(in srgb,var(--dsw-alias-state-error-primary) 10%,transparent);color:var(--dsw-alias-state-error-primary,var(--dsw-alias-label-primary));font-size:11px;line-height:16px;overflow-wrap:anywhere}",
      ".dsh-sm_dt{display:flex;justify-content:space-between;gap:8px;min-width:0}",
      // Barras de composición (tokens y tiempo): ocupan la fila entera de la grilla del detalle.
      ".dsh-sm_detail{--dsh-sm-p1:var(--cldesh-accent-solid,#1F6B42);--dsh-sm-p2:#3F6AA8;--dsh-sm-p3:#8A6100;--dsh-sm-p4:#1A7F37}",
      "body[data-ds-dark-theme] .dsh-sm_detail{--dsh-sm-p1:var(--cldesh-accent-text,#8ED6AD);--dsh-sm-p2:#8FB0E0;--dsh-sm-p3:#D29922;--dsh-sm-p4:#3FB950}",
      ".dsh-sm_share{grid-column:1 / -1;display:flex;flex-direction:column;gap:4px;min-width:0}",
      ".dsh-sm_share-title{color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:600}",
      ".dsh-sm_sharebar{display:flex;height:8px;border-radius:4px;overflow:hidden;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.15))}",
      ".dsh-sm_bar-part{display:block;height:100%;min-width:2px}",
      ".dsh-sm_bar-part+.dsh-sm_bar-part{box-shadow:inset 1px 0 0 var(--dsw-alias-bg-layer-1,#fff)}",
      ".dsh-sm_legend{display:flex;flex-wrap:wrap;gap:2px 12px;margin:0;padding:0;list-style:none;font-size:12px;color:var(--dsw-alias-label-secondary)}",
      ".dsh-sm_legend b{color:var(--dsw-alias-label-primary);font-weight:600;font-variant-numeric:tabular-nums}",
      ".dsh-sm_swatch{display:inline-block;width:8px;height:8px;border-radius:2px;margin-right:4px;vertical-align:0}",
      ".dsh-sm_detail [data-part=uncached],.dsh-sm_detail [data-part=llm]{background:var(--dsh-sm-p1)}",
      ".dsh-sm_detail [data-part=cacheRead],.dsh-sm_detail [data-part=tool]{background:var(--dsh-sm-p2)}",
      ".dsh-sm_detail [data-part=cacheWrite]{background:var(--dsh-sm-p3)}",
      ".dsh-sm_detail [data-part=output]{background:var(--dsh-sm-p4)}",
      ".dsh-sm_dl{color:var(--dsw-alias-label-secondary);min-width:0;font-size:12px;line-height:18px;overflow-wrap:anywhere;white-space:normal}",
      ".dsh-sm_dv{color:var(--dsw-alias-label-primary);font-size:12px;line-height:18px;font-variant-numeric:tabular-nums;white-space:normal;overflow-wrap:anywhere;text-align:right}",
      ".dsh-sm_dv[data-missing=true]{color:var(--cldesh-muted,var(--dsw-alias-label-tertiary));font-style:italic}",
      ".dsh-sm_dock{box-sizing:border-box;max-width:760px;margin:0 auto 6px;padding:4px;display:flex;flex-direction:column;gap:0;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-specific-menu,var(--dsw-alias-bg-layer-1));box-shadow:0 1px 3px rgba(0,0,0,.05)}",
      "[data-conversation-scroll][data-subagent-metrics-dock-active]{padding-right:var(--dsh-sm-dock-reserved,0px)}",
      // Las manijas de ancho del host son hermanas del chat y se centran en el contenedor entero: con el
      // margen reservado el texto se corre a la izquierda y la izquierda caía ~50 px adentro del texto,
      // comiéndose los clics. Mientras las tarjetas flotan al costado, no se muestran.
      "[data-conversation-scroll][data-subagent-metrics-dock-active]~[data-width-handle]{display:none!important}",
      "[data-conversation-scroll][data-subagent-metrics-dock-active] nav[aria-label=\"Navegación por turnos\"],[data-conversation-scroll][data-subagent-metrics-dock-active] nav[aria-label=\"Turn navigation\"],[data-conversation-scroll][data-subagent-metrics-dock-active] [class*=\"_slot\"]:has(> nav[aria-label]){display:none!important}",
      ".dsh-sm_dock[data-placement=right]{position:fixed;z-index:40;box-sizing:border-box;margin:0;padding:4px;overflow-x:hidden;overflow-y:auto;pointer-events:auto;scrollbar-width:thin}",
      ".dsh-sm_dock[data-placement=ambient]{position:relative;z-index:auto;flex:0 0 100%;width:100%;max-width:min(var(--dsh-composer-card-max-width,840px),calc(100vw - 48px));margin:6px auto 0;order:10;max-height:160px;overflow-x:hidden;overflow-y:auto}",
      ".dsh-sm_dock button{flex:none;min-height:24px;border:0;border-radius:5px;padding:2px 6px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;cursor:pointer}",
      "@media (max-width:560px){.dsh-sm_head{grid-template-columns:minmax(0,1fr) auto}.dsh-sm_title{font-size:13px}.dsh-sm_state{font-size:11px}.dsh-sm_seg[data-optional=true]{display:none}}",
      "@media (max-width:700px){.dsh-sm_detail{grid-template-columns:minmax(0,1fr)}}",
      "@media (forced-colors:active){.dsh-sm_card,.dsh-sm_dock{--dsh-sm-focus:Highlight}.dsh-sm_carderror,.dsh-sm_dockerror{border-color:CanvasText}}",
      ".dsh-sm_card button:disabled,.dsh-sm_dock button:disabled{cursor:not-allowed}",
      ".dsh-sm_card button:active:not(:disabled),.dsh-sm_dock button:active:not(:disabled){text-decoration:underline}",
    ].join("");
    const TAG_ID = PKG + "/SubagentMetricsBar.css";
    if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(TAG_ID) + "]") === null) {
      const tag = document.createElement("style");
      tag.dataset.plugin = PKG;
      tag.dataset.pluginCss = TAG_ID;
      tag.textContent = CSS;
      document.head.appendChild(tag);
    }

    // pure layer (mirrors lib/metrics.js; node tests cover that file)
    const DELEGATION_EXACT = ["subagent", "authorized_subagent"];
    function isDelegationTool(name) {
      if (typeof name !== "string") return false;
      if (name === "authorized_subagent") return true;
      return name === "subagent" || name.startsWith("subagent_") || name.startsWith("acp_");
    }
    function isDelegationStarter(name) {
      if (!isDelegationTool(name)) return false;
      if (DELEGATION_EXACT.indexOf(name) >= 0) return true;
      return !name.startsWith("subagent_control");
    }
    function resultText(content) {
      if (!Array.isArray(content)) return "";
      const parts = [];
      for (const block of content) {
        if (block === null || typeof block !== "object") continue;
        if (block.type === "text" && typeof block.text === "string") parts.push(block.text);
        else parts.push(JSON.stringify(block));
      }
      return parts.join("\n");
    }
    function parseJson(text) {
      try { return JSON.parse(text); } catch { return undefined; }
    }
    function parseDelegationResult(content) {
      const text = resultText(content).trim();
      if (text === "") return undefined;
      return parseJson(text);
    }
    /** One UUID-shaped child id token; strict so prose cannot smuggle an id. */
    const CHILD_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
    /**
     * The stock `subagent` tool's render emits TEXT, not JSON: exactly
     * `started subagent <id>` for a continuable child, and
     * `started background subagent job <jobId>` for a job. Only the anchored
     * continuable form is recognized; it names a real child session.
     */
    function parseContinuableAnnouncement(text) {
      if (typeof text !== "string") return null;
      const line = text.trim();
      // También el texto de `authorized_subagent` (routing `renderDelegation`): «Started subagent <id> in the background. …».
      const match = /^started subagent (\S+)$/.exec(line)
        || /^Started subagent (\S+) in the background\./.exec(line)
        || /^Subagente (\S+) lanzado en segundo plano\./.exec(line);
      if (match === null) return null;
      if (!CHILD_ID.test(match[1])) return null;
      return { childSessionId: match[1], mode: "continuable", sessionIdVerified: true };
    }
    function isBackgroundAnnouncement(text) {
      if (typeof text !== "string") return false;
      return /^started background subagent job \S+$/.test(text.trim());
    }
    /**
     * Extract the child identity a delegation result names, across BOTH result
     * formats this profile produces: JSON (`authorized_subagent`) and the stock
     * tool's text announcement (continuable only). A stock FOREGROUND result
     * carries only the child's output text and therefore yields null — an
     * honest "no navigable child", never an id extrapolated from prose.
     */
    function delegationIdentityFromContent(content) {
      const text = resultText(content).trim();
      if (text === "") return null;
      const parsed = parseDelegationResult(content);
      if (parsed !== undefined) {
        const identity = delegationIdentity(parsed);
        if (identity !== null) return identity;
      }
      return parseContinuableAnnouncement(text);
    }
    /**
     * Extract the child identity a delegation result names.
     *
     * `continuable` carries the durable child session id directly. A
     * `foreground` runId is NOT assumed to be a session id: only the in-process
     * spawn driver mints `id === childId`, and a native or remote provider may
     * name no session at all, so the id is reported as unverified and the
     * caller MUST validate it against the session list before navigating.
     */
    function delegationIdentity(value) {
      if (value === null || typeof value !== "object") return null;
      const record = value;
      // 0.2.x: la herramienta `subagent` del host devuelve `{ kind: "activation", subagentId }`.
      if ((record.kind === "continuable" || record.kind === "activation") && typeof record.subagentId === "string" && record.subagentId !== "") {
        return { childSessionId: record.subagentId, mode: "continuable", sessionIdVerified: true };
      }
      if (record.kind === "foreground" && typeof record.runId === "string" && record.runId !== "") {
        return { childSessionId: record.runId, mode: "foreground", sessionIdVerified: false };
      }
      return null;
    }
    function isReading(value) {
      return typeof value === "number" && Number.isFinite(value) && value >= 0;
    }
    function readCount(value) {
      if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
      if (!Number.isInteger(value) || value < 0) return undefined;
      return value;
    }
    function tokenTotal(usage) {
      if (usage === null || typeof usage !== "object") return undefined;
      const parts = [usage.uncachedInputTokens, usage.outputTokens, usage.cacheReadTokens, usage.cacheWriteTokens];
      if (!parts.every(isReading)) return undefined;
      return parts.reduce((total, value) => total + value, 0);
    }
    function billedInputTokens(usage) {
      if (usage === null || typeof usage !== "object") return undefined;
      const parts = [usage.uncachedInputTokens, usage.cacheReadTokens, usage.cacheWriteTokens];
      if (!parts.every(isReading)) return undefined;
      return parts.reduce((total, value) => total + value, 0);
    }
    function cacheHitPercent(usage) {
      if (usage === null || typeof usage !== "object") return null;
      if (!isReading(usage.cacheReadTokens)) return null;
      const denominator = billedInputTokens(usage);
      if (denominator === undefined || denominator <= 0) return null;
      const share = (usage.cacheReadTokens / denominator) * 100;
      const whole = Math.round(share);
      if (whole < 100) return String(whole);
      if (share === 100) return "100";
      for (let digits = 1; digits <= 6; digits += 1) {
        const factor = Math.pow(10, digits);
        const rounded = Math.round(share * factor) / factor;
        if (rounded < 100) return String(rounded);
      }
      return "99.999999";
    }
    function decodeTokensPerSecond(stats) {
      if (stats === null || typeof stats !== "object") return undefined;
      const decodeMs = stats.decodeMs;
      const decodeTokens = stats.decodeTokens;
      if (!isReading(decodeMs) || !isReading(decodeTokens)) return undefined;
      if (decodeMs <= 0 || decodeTokens <= 0) return undefined;
      return decodeTokens / (decodeMs / 1000);
    }
    function formatTokens(value) {
      if (!Number.isFinite(value)) return "-";
      const scaled = (next) => (next >= 100 ? String(Math.round(next)) : String(Math.round(next * 10) / 10));
      if (Math.abs(value) < 1000) return String(value);
      // 999.950 se redondeaba a «1000K»: al llegar a 1000 el número pasa a la unidad siguiente.
      if (Math.abs(value) < 1000000 && Math.round(value / 1000) < 1000) return scaled(value / 1000) + "K";
      return scaled(value / 1000000) + "M";
    }
    function formatTokensPerSecond(value) {
      if (!Number.isFinite(value)) return "-";
      return String(Math.round(value * 10) / 10);
    }
    function firstLine(text) {
      if (typeof text !== "string") return "";
      const index = text.indexOf("\n");
      return index === -1 ? text : text.slice(0, index);
    }
    function foldMetrics(input) {
      const stats = input.stats;
      const usage = input.usage;
      const missing = [];
      const turns = readCount(stats && stats.turns);
      const steps = readCount(stats && stats.steps);
      if (turns === undefined && steps === undefined) missing.push("steps");
      const tokensPerSecond = decodeTokensPerSecond(stats);
      if (tokensPerSecond === undefined) missing.push("tokensPerSecond");
      const totalTokens = tokenTotal(usage);
      if (totalTokens === undefined) missing.push("totalTokens");
      const cacheHit = cacheHitPercent(usage);
      if (cacheHit === null) missing.push("cacheHit");
      return {
        turns: turns === undefined ? null : turns,
        steps: steps === undefined ? null : steps,
        tokensPerSecond: tokensPerSecond === undefined ? null : tokensPerSecond,
        totalTokens: totalTokens === undefined ? null : totalTokens,
        cacheHitPercent: cacheHit,
        missing,
      };
    }
    function detailReadings(input) {
      const stats = input.stats;
      const usage = input.usage;
      const count = (value) => { const read = readCount(value); return read === undefined ? null : read; };
      const num = (value) => (isReading(value) ? value : null);
      return [
        { key: "turns", label: "turnos", value: count(stats && stats.turns) },
        { key: "steps", label: "pasos", value: count(stats && stats.steps) },
        { key: "uncachedInputTokens", label: "tokens de entrada sin caché", value: num(usage && usage.uncachedInputTokens) },
        { key: "outputTokens", label: "tokens de salida", value: num(usage && usage.outputTokens) },
        { key: "cacheReadTokens", label: "tokens leídos de caché", value: num(usage && usage.cacheReadTokens) },
        { key: "cacheWriteTokens", label: "tokens escritos en caché", value: num(usage && usage.cacheWriteTokens) },
        { key: "llmMs", label: "tiempo de modelo (ms)", value: num(stats && stats.llmMs) },
        { key: "toolMs", label: "tiempo de herramientas (ms)", value: num(stats && stats.toolMs) },
        { key: "ttftMs", label: "latencia primer token (ms)", value: num(stats && stats.ttftMs) },
        { key: "ttftSteps", label: "pasos con primer token", value: count(stats && stats.ttftSteps) },
        { key: "decodeMs", label: "tiempo de decodificación (ms)", value: num(stats && stats.decodeMs) },
        { key: "decodeTokens", label: "tokens de decodificación", value: num(stats && stats.decodeTokens) },
      ];
    }
    function metricSegments(metrics) {
      const segments = [];
      if (metrics.turns !== null || metrics.steps !== null) {
        const parts = [];
        if (metrics.turns !== null) parts.push(metrics.turns + " turn" + (metrics.turns === 1 ? "" : "s"));
        if (metrics.steps !== null) parts.push(metrics.steps + " step" + (metrics.steps === 1 ? "" : "s"));
        segments.push({
          key: "steps",
          text: parts.join(" "),
          title: "Turnos y pasos del hijo, de su propia proyección sessionStats",
        });
      }
      if (metrics.tokensPerSecond !== null) {
        segments.push({
          key: "tps",
          text: formatTokensPerSecond(metrics.tokensPerSecond) + " tok/s",
          title: "Tokens de salida del hijo sobre el tiempo de decodificación sumado",
        });
      }
      if (metrics.totalTokens !== null) {
        segments.push({
          key: "tokens",
          text: formatTokens(metrics.totalTokens) + " tok",
          title: "Tokens reportados por el proveedor: entrada sin caché + salida + lectura + escritura de caché",
        });
      }
      if (metrics.cacheHitPercent !== null) {
        segments.push({
          key: "cache",
          text: "Cache hit " + metrics.cacheHitPercent + "%",
          title: "Proporción de lectura de caché sobre los tokens de prompt reportados",
        });
      }
      return segments;
    }

    // child-scoped projection subscription
    /**
     * Subscribe to one projection key of an ARBITRARY child session.
     *
     * The contract is `binding.session.projections.faceOf(key)`, which returns
     * the identity-stable `ObservableSnapshot` face `{ getSnapshot, subscribe }`
     * — the same face `useProjection` binds. The child is NOT the current
     * session, so the hook form is unusable here (and a hook cannot be called
     * from an effect at all); the face is subscribed directly and the snapshot
     * is mirrored into state.
     *
     * Resolution happens inside the effect, never during render, so painting a
     * card cannot mint a scope as a side effect. The subscription is returned as
     * the cleanup, so unmount disposes it.
     */
    function useChildProjection(sessions, sessionId, key) {
      const [value, setValue] = useState(undefined);
      useEffect(() => {
        setValue(undefined);
        if (sessions === undefined || typeof sessionId !== "string" || sessionId === "") return undefined;
        let face;
        try {
          const binding = typeof sessions.binding === "function" ? sessions.binding(sessionId) : undefined;
          const session = binding && binding.session;
          const projections = session && session.projections;
          face = projections && typeof projections.faceOf === "function" ? projections.faceOf(key) : undefined;
        } catch {
          face = undefined;
        }
        if (face === undefined || face === null || typeof face.getSnapshot !== "function") return undefined;
        setValue(face.getSnapshot());
        if (typeof face.subscribe !== "function") return undefined;
        const unsubscribe = face.subscribe(() => setValue(face.getSnapshot()));
        return typeof unsubscribe === "function" ? unsubscribe : undefined;
      }, [sessions, sessionId, key]);
      return value;
    }

    /**
     * Decide whether the named child is a session this client can actually
     * navigate to.
     *
     * Navigation is offerable only on real evidence: a retained direct-parent
     * catalog address, or a row present in the sessions list. A foreground
     * runId that names no session, and any id absent from the list, yield no
     * address and therefore NO button — `sessions.open` requires a listed id
     * and must not be handed a fabricated one.
     */
    function resolveNavigableChild(sessions, identity, listSnapshot) {
      if (identity === null || sessions === undefined) return null;
      const childId = identity.childSessionId;
      try {
        const address = typeof sessions.subagentAddress === "function" ? sessions.subagentAddress(childId) : undefined;
        if (address !== undefined && address !== null) return { childId, address, basis: "address" };
      } catch {
        /* fall through to the list check */
      }
      if (listSnapshot && listSnapshot.subagentsByParent && typeof listSnapshot.subagentsByParent === "object") {
        for (const [parentSessionId, group] of Object.entries(listSnapshot.subagentsByParent)) {
          const entry = Array.isArray(group?.entries) ? group.entries.find((e) => e && e.kind === "child" && e.id === childId) : undefined;
          if (entry) {
            return {
              childId,
              address: { parentSessionId, childSessionId: childId, mode: entry.mode === "continuable" ? "continuable" : "one-shot" },
              basis: "address",
            };
          }
        }
      }
      const row = listSnapshot && listSnapshot.byId ? listSnapshot.byId[childId] : undefined;
      if (row !== undefined && row !== null) return { childId, address: undefined, basis: "listed" };
      return null;
    }

    // presentation
    function presentMetricSegment(segment) {
      let text = segment.text;
      if (segment.key === "steps") {
        text = text.replace(/\b(\d+)\s+turns?\b/g, (_, count) => count + " " + (count === "1" ? "turno" : "turnos"));
        text = text.replace(/\b(\d+)\s+steps?\b/g, (_, count) => count + " " + (count === "1" ? "paso" : "pasos"));
      } else if (segment.key === "tps") {
        text = text.replace(/\s+tok\/s$/, " tokens/s");
      } else if (segment.key === "tokens") {
        text = text.replace(/\s+tok$/, " tokens");
      } else if (segment.key === "cache") {
        text = text.replace(/^Cache hit\s+/i, "Caché: ");
      }
      return text;
    }

    function SegmentList(props) {
      const segments = props.segments;
      const out = [];
      for (let index = 0; index < segments.length; index += 1) {
        if (index > 0) out.push(jsx.jsx("span", { className: "dsh-sm_sep", "aria-hidden": true, children: "\u00b7" }, "s" + index));
        out.push(jsx.jsx("span", {
          className: "dsh-sm_seg",
          "data-optional": segments[index].key === "steps" ? "false" : "true",
          title: segments[index].title,
          children: presentMetricSegment(segments[index]),
        }, segments[index].key));
      }
      return jsx.jsxs(jsx.Fragment, { children: out });
    }

    /**
     * Milisegundos legibles: «850 ms», «12,4 s», «3 min 05 s», «2 h 05 min», y «2 h» cuando no hay resto.
     * Es el ÚNICO formato de duración de la tarjeta: `formatDuration` delega acá, porque antes la misma
     * sesión se leía «12,4 s» en el detalle y «12 s» en la línea de duración.
     */
    function formatMs(value) {
      if (!isReading(value)) return "no disponible";
      if (value < 1000) return Math.round(value) + " ms";
      if (value < 60000) return (Math.round(value / 100) / 10).toFixed(1).replace(".", ",") + " s";
      const seconds = Math.round(value / 1000);
      const minutes = Math.floor(seconds / 60);
      if (minutes < 60) return minutes + " min " + String(seconds % 60).padStart(2, "0") + " s";
      const hours = Math.floor(minutes / 60);
      const rest = minutes % 60;
      return rest === 0 ? hours + " h" : hours + " h " + String(rest).padStart(2, "0") + " min";
    }

    /** Partes de una barra apilada: solo lecturas positivas, con su porcentaje entero (suman 100). */
    function shareParts(parts) {
      const known = parts.filter((part) => isReading(part.value) && part.value > 0);
      const total = known.reduce((sum, part) => sum + part.value, 0);
      if (total <= 0) return { total: 0, parts: [] };
      let left = 100;
      const out = known.map((part, index) => {
        const percent = index === known.length - 1 ? left : Math.round((part.value / total) * 100);
        left -= percent;
        return Object.assign({}, part, { percent: Math.max(0, percent), width: (part.value / total) * 100 });
      });
      return { total, parts: out };
    }

    function ShareBar(props) {
      const share = shareParts(props.parts);
      if (share.parts.length === 0) return null;
      const summary = props.title + ": " + share.parts.map((part) => part.label + " " + part.percent + " %").join(", ");
      return jsx.jsxs("div", {
        className: "dsh-sm_share",
        "data-share": props.kind,
        children: [
          jsx.jsx("span", { className: "dsh-sm_share-title", children: props.title }),
          jsx.jsx("div", {
            className: "dsh-sm_sharebar",
            role: "img",
            "aria-label": summary,
            title: summary,
            children: share.parts.map((part) => jsx.jsx("span", { className: "dsh-sm_bar-part", "data-part": part.key, style: { width: part.width + "%" } }, part.key)),
          }),
          jsx.jsx("ul", {
            className: "dsh-sm_legend",
            "aria-hidden": "true",
            children: share.parts.map((part) => jsx.jsxs("li", {
              children: [
                jsx.jsx("span", { className: "dsh-sm_swatch", "data-part": part.key }),
                part.label + " ",
                jsx.jsx("b", { children: props.format(part.value) }),
                " (" + part.percent + " %)",
              ],
            }, part.key)),
          }),
        ],
      });
    }

    function DetailPanel(props) {
      const rows = detailReadings({ stats: props.stats, usage: props.usage });
      const byKey = new Map(rows.map((row) => [row.key, row.value]));
      const tokenParts = [
        { key: "uncached", label: "entrada", value: byKey.get("uncachedInputTokens") },
        { key: "cacheRead", label: "caché leída", value: byKey.get("cacheReadTokens") },
        { key: "cacheWrite", label: "caché escrita", value: byKey.get("cacheWriteTokens") },
        { key: "output", label: "salida", value: byKey.get("outputTokens") },
      ];
      const timeParts = [
        { key: "llm", label: "modelo", value: byKey.get("llmMs") },
        { key: "tool", label: "herramientas", value: byKey.get("toolMs") },
      ];
      return jsx.jsxs("div", {
        className: "dsh-sm_detail",
        "data-subagent-detail": "true",
        children: [
          jsx.jsx(ShareBar, { kind: "tokens", title: "Tokens", parts: tokenParts, format: formatTokens }, "share-tokens"),
          jsx.jsx(ShareBar, { kind: "time", title: "Tiempo", parts: timeParts, format: formatMs }, "share-time"),
          ...rows.map((row) => {
            // Los tiempos se leen en s/min; el valor exacto en ms queda al pasar el mouse.
            const isMs = /Ms$/.test(row.key);
            const text = row.value === null ? "no disponible" : isMs ? formatMs(row.value) : formatExact(row.value);
            return jsx.jsxs("div", {
              className: "dsh-sm_dt",
              children: [
                jsx.jsx("span", { className: "dsh-sm_dl", children: isMs ? row.label.replace(/\s*\(ms\)$/, "") : row.label }),
                jsx.jsx("span", {
                  className: "dsh-sm_dv",
                  "data-missing": row.value === null ? "true" : "false",
                  title: isMs && row.value !== null ? formatExact(row.value) + " ms" : undefined,
                  children: text,
                }),
              ],
            }, row.key);
          }),
        ],
      });
    }

    /** Exact integer text with thousands separators; never a rounded summary. */
    function formatExact(value) {
      if (typeof value !== "number" || !Number.isFinite(value)) return "no disponible";
      return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, "\u2009");
    }

    /** Prefer the child's recorded request; fall back only to explicitly requested tool args. */
    function modelPresentation(selection, requestedRoute, requestedEffort) {
      const used = selection && selection.lastUsed && typeof selection.lastUsed === "object" ? selection.lastUsed : null;
      if (used !== null) {
        const provider = typeof used.provider === "string" ? used.provider : "";
        const model = typeof used.model === "string" ? used.model : "";
        const route = provider && model ? provider + " / " + model : provider || model || "no informado";
        return {
          route,
          source: "Proveedor y modelo leídos de la última solicitud del hijo",
          effort: typeof used.reasoningEffort === "string" && used.reasoningEffort !== "" ? displayEffort(used.reasoningEffort) : "no informado",
          effortSource: typeof used.reasoningEffort === "string" ? "Esfuerzo leído de la última solicitud del hijo" : "El proveedor no informó esfuerzo de razonamiento",
        };
      }
      return {
        route: typeof requestedRoute === "string" && requestedRoute !== "" ? requestedRoute + " (solicitado)" : "no informado",
        source: "No hay solicitud registrada del hijo; se muestra la ruta solicitada por la llamada si existe",
        effort: typeof requestedEffort === "string" && requestedEffort !== "" ? displayEffort(requestedEffort) + " (solicitado)" : "no informado",
        effortSource: "No hay esfuerzo de razonamiento registrado para el hijo",
      };
    }

    function displayEffort(value) {
      const labels = { low: "Bajo", medium: "Medio", high: "Alto", none: "Ninguno", minimal: "Mínimo", xhigh: "Muy alto", max: "Máximo", ultra: "Ultra" };
      return typeof value === "string" ? (labels[value.toLowerCase()] || value) : "no informado";
    }

    function delegationResultSummary(content, identity, isError) {
      if (isError) return firstLine(resultText(content));
      if (identity && identity.mode === "continuable") return "Subsesión iniciada";
      const text = resultText(content);
      if (isBackgroundAnnouncement(text)) return "Trabajo en segundo plano iniciado";
      const parsed = parseDelegationResult(content);
      if (parsed && parsed.kind === "foreground" && Array.isArray(parsed.output)) return firstLine(resultText(parsed.output));
      return firstLine(text);
    }

    /**
     * «y 2 más siguen en la lista»: el resto de fallos se concuerda en singular o plural.
     */
    function pendingFailuresText(rest) {
      if (!isReading(rest) || rest <= 0) return "";
      return rest === 1 ? " (y 1 más sigue en la lista)" : " (y " + rest + " más siguen en la lista)";
    }

    function durationFromTiming(timing) {
      if (!timing || typeof timing !== "object" || !isReading(timing.settledMs)) return null;
      let total = timing.settledMs;
      if (timing.active && isReading(timing.active.since) && isReading(timing.active.through) && timing.active.through >= timing.active.since) {
        total += timing.active.through - timing.active.since;
      }
      return total;
    }

    function formatDuration(value) {
      // Un solo formato en toda la tarjeta: el mismo número no puede leerse «12,4 s» y «12 s».
      return formatMs(value);
    }

    /**
     * `lastTurnCompleted` viene de la proyección `subagentTiming` del hijo (host 0.2.x): `false` cuando
     * su último turno terminó con error o se cortó. Sin leerlo, un hijo en segundo plano que fallaba
     * se mostraba «terminado» porque la llamada que lo lanzó había salido bien.
     */
    function executionStatus(running, callState, childMode, lastTurnCompleted) {
      if (running === true) return "en curso";
      if (callState === "error") return "falló";
      if (childMode === "continuable" && running === false && lastTurnCompleted === false) return "falló";
      if (childMode === "continuable" && running === false) return "inactivo";
      // Sin fila del hijo en la lista de sesiones (`running === undefined`) no hay prueba de que siga
      // ejecutando: antes decía «en curso» para siempre y el dock ofrecía «Detener» por un fantasma.
      if (childMode === "continuable" && callState === "ok") return "estado no disponible";
      if (childMode === "background" && callState === "ok") return "iniciado";
      if (childMode === "foreground" && callState === "ok") return "completado";
      if (callState === "running") return "iniciando";
      return "estado no disponible";
    }

    function executionStatusTitle(running, callState, childMode, lastTurnCompleted) {
      if (running === true) return "El hijo está ejecutando un turno";
      if (callState === "error") return "La llamada de subagente terminó con error";
      if (childMode === "continuable" && running === false && lastTurnCompleted === false) return "El último turno del hijo terminó con error o se cortó; abre su chat para ver el motivo";
      if (childMode === "continuable" && running === false) return "El subagente terminó su turno. El host no informa si el resultado fue correcto: ábrelo para verlo";
      if (childMode === "continuable" && callState === "ok") return "El hijo no figura entre las sesiones abiertas: no se sabe si está ejecutando un turno";
      if (childMode === "background" && callState === "ok") return "El trabajo en segundo plano fue iniciado; su resultado final no está disponible";
      if (childMode === "foreground" && callState === "ok") return "La ejecución foreground terminó correctamente";
      if (callState === "running") return "La llamada de subagente está iniciando";
      return "No hay una señal suficiente para determinar el estado actual";
    }

    function dockStateKind(state) {
      if (state === "en curso" || state === "iniciando" || state === "iniciado") return "ongoing";
      if (state === "completado") return "done";
      if (state === "falló") return "error";
      return "inactive";
    }

    /** En el panel, un hijo que terminó su turno dice «terminado» (como «Borrar terminados»), no «inactivo». */
    function dockStateLabel(state) {
      return state === "completado" || state === "inactivo" ? "terminado" : state;
    }

    /**
     * Nombre corto del modelo para el panel: «river / deepseek-ai/DeepSeek-V4.1-Flash-1017» → «DeepSeek V4.1
     * Flash 1017», «openai-codex / gpt-5.6-luna» → «GPT-5.6 Luna», «claude-opus-5-5» → «Claude Opus 5.5».
     * La ruta entera queda en el title de la fila.
     */
    function shortModelName(route) {
      const id = typeof route === "string" ? route.split("/").pop().trim() : "";
      const parts = id.split("-").filter(Boolean);
      const words = [];
      for (let i = 0; i < parts.length; i += 1) {
        const part = parts[i];
        const prev = words[words.length - 1];
        if (/^gpt$/i.test(part) && i + 1 < parts.length) { words.push("GPT-" + parts[i + 1]); i += 1; }
        else if (/^\d+$/.test(part) && prev !== undefined && /^\d+$/.test(prev)) words[words.length - 1] = prev + "." + part;
        else words.push(/^[a-z]+$/.test(part) ? part[0].toUpperCase() + part.slice(1) : part);
      }
      return words.join(" ");
    }

    function dockMetaText(entry) {
      const model = shortModelName(entry.model) || "Modelo no informado";
      return entry.effort ? model + " · " + entry.effort : model;
    }

    function dockGeometry(chat, composer, viewportWidth) {
      if (!chat || !Number.isFinite(chat.left) || !Number.isFinite(chat.right) || !Number.isFinite(chat.width)) return null;
      const reserved = Math.min(260, Math.floor(chat.width - 660));
      if (viewportWidth < 1100 || reserved < 160) return { placement: "ambient", reserved: 0 };
      const width = reserved;
      const bottom = composer && Number.isFinite(composer.top) ? composer.top - 14 : chat.bottom - 20;
      const top = Math.max(chat.top + 72, Math.min(bottom - 128, chat.top + 104));
      const maxHeight = Math.max(80, bottom - top);
      if (maxHeight < 120) return { placement: "ambient", reserved: 0 };
      return { placement: "right", left: chat.right - width, top, width, maxHeight, reserved: width };
    }

    function updateDockEntry(key, patch) {
      if (!key) return;
      const current = dockEnrichments.get(key) || {};
      const live = {};
      for (const field of ["state", "stateTitle", "label", "open", "model", "effort", "childSessionId"]) {
        if (Object.prototype.hasOwnProperty.call(patch, field) && patch[field] !== undefined) live[field] = patch[field];
      }
      const next = Object.assign({}, current, live);
      if (!sameDockEntry(current, next)) dockEnrichments.set(key, next);
      if (dockEntries.has(key)) publishDockEntry(key, Object.assign({}, dockEntries.get(key), live));
    }

    function scrollToVisibleCall(node) {
      const ancestors = [];
      for (let current = node; current; current = current.parentElement) ancestors.push(current);
      const hiddenUntilFound = ancestors.find((current) => {
        try { return current.getAttribute && current.getAttribute("hidden") === "until-found"; }
        catch { return false; }
      });
      if (hiddenUntilFound) {
        let dispatched = false;
        try {
          const doc = hiddenUntilFound.ownerDocument;
          const EventCtor = doc && doc.defaultView && doc.defaultView.Event || (typeof Event === "function" ? Event : null);
          if (typeof hiddenUntilFound.dispatchEvent === "function" && EventCtor) {
            hiddenUntilFound.dispatchEvent(new EventCtor("beforematch"));
            dispatched = true;
          }
        } catch { dispatched = false; }
        const isRevealed = () => {
          try { return hiddenUntilFound.getAttribute("hidden") !== "until-found"; }
          catch { return false; }
        };
        const header = ancestors.find((current) => {
          try { return current.matches && current.matches("[data-chat-turn]"); }
          catch { return false; }
        });
        const view = hiddenUntilFound.ownerDocument && hiddenUntilFound.ownerDocument.defaultView;
        const schedule = view && typeof view.requestAnimationFrame === "function"
          ? view.requestAnimationFrame.bind(view)
          : (callback) => Promise.resolve().then(callback);
        schedule(() => {
          const target = isRevealed() ? node : header;
          if (target && typeof target.scrollIntoView === "function") target.scrollIntoView({ behavior: "smooth", block: "center" });
        });
        return (!dispatched || !isRevealed()) && header ? header : node;
      }
      let target = node;
      for (let current = node; current; current = current.parentElement) {
        if (typeof current.getClientRects === "function" && current.getClientRects().length > 0) {
          target = current;
          break;
        }
      }
      if (target && typeof target.scrollIntoView === "function") target.scrollIntoView({ behavior: "smooth", block: "center" });
      return target;
    }

    function useFixedRoute(routing, toolName) {
      const [route, setRoute] = useState(undefined);
      useEffect(() => {
        setRoute(undefined);
        if (!routing || typeof toolName !== "string" || toolName === "") return undefined;
        const read = () => {
          try { setRoute(routing.getFixedRoute(toolName)); } catch { setRoute(undefined); }
        };
        read();
        let unsubscribe;
        try { if (typeof routing.subscribe === "function") unsubscribe = routing.subscribe(read); } catch { unsubscribe = undefined; }
        try {
          const snapshot = typeof routing.getSnapshot === "function" ? routing.getSnapshot() : undefined;
          if ((!snapshot || snapshot.loaded !== true) && typeof routing.load === "function" && !routingLoads.has(routing)) {
            routingLoads.add(routing);
            Promise.resolve(routing.load()).then(read, () => {});
          }
        } catch { /* route metadata is optional; the card remains useful without it */ }
        return typeof unsubscribe === "function" ? unsubscribe : undefined;
      }, [routing, toolName]);
      return route;
    }


    function SubagentMetricsBar(props) {
      const sessions = props.sessions;
      const identity = props.identity;
      const stats = useChildProjection(sessions, identity === null ? undefined : identity.childSessionId, "sessionStats");
      const usage = useChildProjection(sessions, identity === null ? undefined : identity.childSessionId, "tokenUsage");
      const modelSelection = useChildProjection(sessions, identity === null ? undefined : identity.childSessionId, "modelSelection");
      const [detailOpen, setDetailOpen] = useState(false);
      const deleteState = useDeleteState(props.dockKey);

      const listSnapshot = useListSnapshot(sessions);
      const navigable = useMemo(
        () => resolveNavigableChild(sessions, identity, listSnapshot),
        [sessions, identity, listSnapshot],
      );

      const metrics = useMemo(() => foldMetrics({ stats, usage }), [stats, usage]);
      const segments = useMemo(() => metricSegments(metrics), [metrics]);
      const modelInfo = modelPresentation(modelSelection, props.requestedRoute, props.requestedEffort);
      const childRow = identity !== null && listSnapshot && listSnapshot.byId ? listSnapshot.byId[identity.childSessionId] : undefined;
      // El bit `running` sale de la misma suscripción a la lista que el resto de la tarjeta: antes había
      // dos efectos suscritos a sessions.list por tarjeta y cada aviso se leía dos veces.
      // Sin fila (hijo ausente de la lista) o sin el bit no se sabe si ejecuta: `undefined`, no `false`.
      const running = childRow && typeof childRow.running === "boolean" ? childRow.running : undefined;
      const timing = childRow && childRow.projectionValues ? childRow.projectionValues.subagentTiming : undefined;
      const duration = durationFromTiming(timing);
      const lastTurnCompleted = timing && typeof timing.lastTurnCompleted === "boolean" ? timing.lastTurnCompleted : undefined;

      const onOpen = useCallback(() => {
        if (navigable === null) return;
        const workspace = typeof props.getUiWorkspace === "function" ? props.getUiWorkspace() : undefined;
        if (workspace && typeof workspace.openSession === "function") {
          workspace.openSession(navigable.address !== undefined ? navigable.address : navigable.childId);
          return;
        }
        if (navigable.address !== undefined && typeof sessions.openSubagent === "function") {
          sessions.openSubagent(navigable.address);
          return;
        }
        if (typeof sessions.open === "function") sessions.open(navigable.childId);
      }, [sessions, navigable, props.getUiWorkspace]);

      const childSessionId = identity === null ? undefined : identity.childSessionId;
      const isStoppedByUser = (childSessionId && stoppedChildIds.has(childSessionId)) || (props.dockKey && dismissedDockKeys.has(props.dockKey));
      const rawStatusText = executionStatus(running, props.callState, props.childMode, lastTurnCompleted);
      // Un hijo que la persona detuvo también termina «sin completar»: es «detenido», no «falló».
      const statusText = isStoppedByUser && (rawStatusText === "en curso" || rawStatusText === "iniciando" || rawStatusText === "iniciado" || (rawStatusText === "falló" && props.callState !== "error"))
        ? "detenido"
        : rawStatusText;
      const statusTitle = isStoppedByUser && statusText === "detenido"
        ? "Subagente detenido y borrado por el usuario"
        : executionStatusTitle(running, props.callState, props.childMode, lastTurnCompleted);
      const dotState = statusText === "en curso" || statusText === "iniciando"
        ? "ongoing"
        : statusText === "completado" ? "done" : statusText === "falló" ? "error" : statusText === "inactivo" || statusText === "detenido" ? "inactive" : "unknown";
      useEffect(() => {
        if (props.dockKey) updateDockEntry(props.dockKey, {
          state: statusText,
          stateTitle: statusTitle,
          model: modelInfo.route,
          effort: modelInfo.effort,
          childSessionId,
          label: (props.description ? props.description + " · " : "") + modelInfo.route + " · " + modelInfo.effort,
          open: navigable === null ? null : onOpen,
        });
      }, [props.dockKey, props.description, modelInfo.route, modelInfo.effort, childSessionId, statusText, statusTitle, navigable, onOpen]);

      const body = [];
      const controls = [jsx.jsx("button", {
        type: "button",
        className: "dsh-sm_toggle",
        "aria-expanded": detailOpen,
        onClick: () => setDetailOpen((open) => !open),
        title: props.detailLabel,
        children: [jsx.jsx("span", { className: "dsh-sm_chev", "aria-hidden": true }, "chev"), detailOpen ? "Ocultar detalles" : props.detailLabel],
      }, "detail")];
      if (props.showOutput) controls.push(jsx.jsx("button", {
        type: "button",
        className: "dsh-sm_outputtoggle",
        "aria-expanded": props.outputExpanded,
        onClick: props.onToggleOutput,
        title: props.outputExpanded ? "Ocultar resultado" : "Ver resultado",
        children: props.outputExpanded ? "Ocultar resultado" : "Ver resultado",
      }, "output"));
      body.push(jsx.jsx("div", { className: "dsh-sm_detailactions", children: controls }, "actions"));
      if (deleteState.error !== "") {
        body.push(jsx.jsx("div", {
          className: "dsh-sm_carderror",
          role: "alert",
          "aria-live": "polite",
          children: deleteState.error,
        }, "delete-error"));
      }
      if (detailOpen) {
        if (segments.length > 0) body.push(jsx.jsx(SegmentList, { segments }, "seg"));
        else body.push(jsx.jsx("span", { className: "dsh-sm_seg dsh-sm_muted", children: props.unavailableLabel }, "na"));
        if (duration !== null) body.push(jsx.jsx("span", { className: "dsh-sm_seg", children: "Duración " + formatDuration(duration) }, "duration"));
        if (props.resultSummary) body.push(jsx.jsx("span", { className: "dsh-sm_seg dsh-sm_summary", title: props.resultSummary, children: "Resultado: " + props.resultSummary }, "summary"));
      }

      const stateDot = dotState === "ongoing"
        ? jsx.jsx("span", { className: "cldesh-ui-spinner", "data-state": dotState, "data-dsh-sm-spin": "", "aria-hidden": true })
        : jsx.jsx("span", { className: "dsh-sm_dot", "data-state": dotState, "aria-hidden": true });
      const taskTitle = props.description || props.resultSummary || (typeof t === "function" ? t("tool.title.generic") : props.toolName);
      const modelText = modelInfo.route;
      const effortText = modelInfo.effort === "no informado" ? modelInfo.effort : "Razonamiento " + modelInfo.effort;
      const status = jsx.jsxs("span", {
        className: "dsh-sm_state",
        "data-status": dotState,
        role: "status",
        title: statusTitle,
        children: [stateDot, statusText === "inactivo" ? "turno terminado" : statusText],
      });
      const actions = jsx.jsxs("div", {
        className: "dsh-sm_actions",
        children: [
          navigable !== null ? jsx.jsx("button", {
            type: "button",
            className: "dsh-sm_open",
            onClick: onOpen,
            title: "Abrir chat del subagente",
            children: props.openLabel,
          }, "open") : null,
          props.dockKey && !isStoppedByUser ? jsx.jsx("button", {
            type: "button",
            className: "dsh-sm_carddelete",
            onClick: () => deleteDockEntry(props.dockKey),
            disabled: deleteState.pending,
            "aria-busy": deleteState.pending ? "true" : undefined,
            title: deleteState.pending
              ? "Borrando: esperando la confirmación del servidor"
              : dotState === "ongoing" ? "Detener y borrar este subagente activo" : "Borrar este subagente del registro",
            children: deleteState.pending ? "Borrando…" : dotState === "ongoing" ? "Detener" : "Borrar",
          }, "delete") : null,
        ],
      });
      return jsx.jsxs("div", {
        className: "dsh-sm_content",
        children: [
          jsx.jsxs("div", {
            className: "dsh-sm_head",
            "data-subagent-meta": identity === null ? "none" : identity.childSessionId,
            children: [
              jsx.jsx("div", { className: "dsh-sm_title", title: taskTitle, children: taskTitle }),
              status,
              jsx.jsxs("div", {
                className: "dsh-sm_meta",
                children: [
                  jsx.jsx("span", { className: "dsh-sm_route", title: modelInfo.source, children: modelText }),
                  jsx.jsx("span", { className: "dsh-sm_sep", "aria-hidden": true, children: "·" }),
                  jsx.jsx("span", { className: "dsh-sm_effort", title: modelInfo.effortSource, children: effortText }),
                ],
              }),
              actions,
            ],
          }),
          jsx.jsxs("div", {
            className: "dsh-sm_bar",
            "data-subagent-metrics": identity === null ? "none" : identity.childSessionId,
            "data-metrics-missing": metrics.missing.join(","),
            "data-metrics-source": navigable === null ? "unresolved" : navigable.basis,
            children: [
              ...body,
              detailOpen ? jsx.jsx(DetailPanel, { stats, usage }) : null,
            ],
          }),
        ],
      });
    }

    function SubagentDock(props) {
      const [entries, setEntries] = useState(() => [...dockEntries.entries()]);
      const [placement, setPlacement] = useState({ placement: "ambient", reserved: 0 });
      // null: plegado automático (ver más abajo); true/false: lo que eligió la persona con la cabecera.
      const [openChoice, setOpenChoice] = useState(null);
      const dockRef = useRef(null);
      useEffect(() => {
        const refresh = () => setEntries([...dockEntries.entries()]);
        refresh();
        return subscribeDock(refresh);
      }, []);
      const currentId = props.sessionId || currentSessionId(props.sessions);
      const visibleEntries = entries.filter(([, entry]) => entry.sessionId === currentId && !entry.visible);
      useEffect(() => {
        const scroll = typeof document !== "undefined" ? document.querySelector("[data-conversation-scroll]") : null;
        if (!scroll || visibleEntries.length === 0 || typeof window === "undefined") {
          if (scroll) {
            scroll.removeAttribute("data-subagent-metrics-dock-active");
            scroll.style.removeProperty("--dsh-sm-dock-reserved");
          }
          setPlacement({ placement: "ambient", reserved: 0 });
          return undefined;
        }
        // La tarjeta del composer, no su asiento: el asiento también contiene los paneles de arriba
        // (tareas, resumen del turno) y con ellos abiertos el panel lateral perdía la altura y caía
        // debajo del composer, encima de la línea de estado.
        const composer = scroll.querySelector("[data-composer-card]") || document.querySelector("[data-composer-card]") || scroll.querySelector("[data-composer-seat]");
        const panel = document.querySelector("[data-rightbar-col]");
        const envEl = document.querySelector('[data-slot="conversation.session.panel.environment.row"]');
        const sessionPanel = document.querySelector('[data-session-panel]:not([data-session-panel="overlay"])')
          || (envEl && typeof envEl.closest === "function" ? envEl.closest('[class*="_panel"]') : null);
        let alive = true;
        let applied = "";
        const place = () => {
          if (!alive) return;
          const chatRect = scroll.getBoundingClientRect();
          const composerRect = composer && composer.getBoundingClientRect();
          const panelRect = panel && panel.getBoundingClientRect();
          const availableViewport = panelRect && panelRect.width > 0 ? Math.min(window.innerWidth, panelRect.left) : window.innerWidth;
          const geometry = dockGeometry(chatRect, composerRect, window.innerWidth);
          let safe = geometry && geometry.placement === "right" && availableViewport >= chatRect.right - 4
            ? geometry
            : { placement: "ambient", reserved: 0 };
          if (safe.placement === "right") {
            let nextTop = safe.top;
            const bottom = composerRect && Number.isFinite(composerRect.top) ? composerRect.top - 14 : chatRect.bottom - 20;
            const spRect = sessionPanel && typeof sessionPanel.getBoundingClientRect === "function" ? sessionPanel.getBoundingClientRect() : null;
            if (spRect && spRect.width > 0 && spRect.height > 0) {
              nextTop = Math.max(nextTop, Math.ceil(spRect.bottom + 12));
            }
            const nextMaxHeight = Math.max(0, bottom - nextTop);
            const nextLeft = Math.min(safe.left, Math.max(8, availableViewport - safe.width - 8));
            if (nextMaxHeight < 120) safe = { placement: "ambient", reserved: 0 };
            else safe = { ...safe, left: nextLeft, top: nextTop, maxHeight: nextMaxHeight };
          }
          const key = [safe.placement, safe.left, safe.top, safe.width, safe.maxHeight, safe.reserved].join("|");
          if (key === applied) return;
          applied = key;
          setPlacement((prev) => Object.keys(prev).length === Object.keys(safe).length && Object.keys(safe).every((key) => prev[key] === safe[key]) ? prev : safe);
          if (safe.placement === "right") {
            scroll.setAttribute("data-subagent-metrics-dock-active", "");
            scroll.style.setProperty("--dsh-sm-dock-reserved", safe.reserved + "px");
          } else {
            scroll.removeAttribute("data-subagent-metrics-dock-active");
            scroll.style.removeProperty("--dsh-sm-dock-reserved");
          }
        };
        place();
        // Al montar, el chat puede no tener todavía su tamaño final: el primer cálculo caía en "ambient"
        // (debajo del composer) y nada lo recalculaba. Se repite cuando el diseño ya se asentó.
        const settle = [setTimeout(place, 120), setTimeout(place, 800)];
        // resize/scroll llegan en ráfaga: un solo recálculo por cuadro y sin tocar el DOM si no cambió.
        let frame = null;
        const schedulePlace = () => {
          if (!alive || frame !== null) return;
          const run = () => { frame = null; place(); };
          frame = typeof window.requestAnimationFrame === "function" ? window.requestAnimationFrame(run) : setTimeout(run, 16);
        };
        const cancelPlace = () => {
          if (frame === null) return;
          if (typeof window.cancelAnimationFrame === "function") window.cancelAnimationFrame(frame);
          else clearTimeout(frame);
          frame = null;
        };
        window.addEventListener("resize", schedulePlace);
        window.addEventListener("scroll", schedulePlace, true);
        const observer = typeof ResizeObserver === "function" ? new ResizeObserver(schedulePlace) : null;
        if (observer) { observer.observe(scroll); if (composer) observer.observe(composer); if (panel) observer.observe(panel); }
        return () => {
          alive = false;
          cancelPlace();
          settle.forEach(clearTimeout);
          window.removeEventListener("resize", schedulePlace);
          window.removeEventListener("scroll", schedulePlace, true);
          if (observer) observer.disconnect();
          scroll.removeAttribute("data-subagent-metrics-dock-active");
          scroll.style.removeProperty("--dsh-sm-dock-reserved");
        };
      }, [visibleEntries.length > 0, currentId]);
      if (visibleEntries.length === 0) return null;
      const counts = { active: 0, failed: 0, completed: 0 };
      for (let i = 0; i < visibleEntries.length; i += 1) {
        const cat = classifyDockEntryCategory(visibleEntries[i][1]);
        counts[cat] = (counts[cat] || 0) + 1;
      }
      const failures = visibleEntries.filter(([key]) => {
        const message = deleteErrors.get(key);
        return typeof message === "string" && message !== "";
      });
      const pendingHere = visibleEntries.some(([key]) => pendingDeleteKeys.has(key));
      const bulkActions = [];
      if (counts.active > 0) {
        bulkActions.push(jsx.jsx("button", {
          type: "button",
          "data-bulk": "active",
          title: "Detener y borrar subagentes activos",
          "aria-label": "Borrar activos",
          disabled: pendingHere,
          "aria-busy": pendingHere ? "true" : undefined,
          onClick: () => deleteDockEntriesByStatus(currentId, "active"),
          children: "Detener activos (" + counts.active + ")",
        }, "bulk-active"));
      }
      if (counts.failed > 0) {
        bulkActions.push(jsx.jsx("button", {
          type: "button",
          "data-bulk": "failed",
          title: "Borrar subagentes que fallaron",
          "aria-label": "Borrar fallidos",
          disabled: pendingHere,
          "aria-busy": pendingHere ? "true" : undefined,
          onClick: () => deleteDockEntriesByStatus(currentId, "failed"),
          children: "Borrar fallidos (" + counts.failed + ")",
        }, "bulk-failed"));
      }
      if (counts.completed > 0) {
        bulkActions.push(jsx.jsx("button", {
          type: "button",
          "data-bulk": "completed",
          title: "Borrar subagentes que ya terminaron",
          "aria-label": "Borrar terminados",
          disabled: pendingHere,
          "aria-busy": pendingHere ? "true" : undefined,
          onClick: () => deleteDockEntriesByStatus(currentId, "completed"),
          children: "Borrar terminados (" + counts.completed + ")",
        }, "bulk-completed"));
      }
      if (visibleEntries.length > 1) {
        bulkActions.push(jsx.jsx("button", {
          type: "button",
          "data-bulk": "all",
          title: "Borrar todos los subagentes del panel",
          "aria-label": "Borrar todos",
          disabled: pendingHere,
          "aria-busy": pendingHere ? "true" : undefined,
          onClick: () => deleteDockEntriesByStatus(currentId, "all"),
          children: "Borrar todos",
        }, "bulk-all"));
      }
      // Abierto solo si hay algo que mirar (trabajando, fallado o borrado pendiente/fallido). En ventana
      // angosta o baja arranca plegado: a 600×800 px la lista dejaba al chat en una franja.
      const narrow = typeof window !== "undefined" && (window.innerWidth < 760 || window.innerHeight < 720);
      const needsAttention = counts.active > 0 || counts.failed > 0 || pendingHere || failures.length > 0;
      const open = openChoice === null ? needsAttention && !narrow : openChoice;
      const collapsed = !open;
      const summaryParts = [];
      if (counts.active > 0) summaryParts.push(counts.active + (counts.active === 1 ? " activo" : " activos"));
      if (counts.failed > 0) summaryParts.push(counts.failed + (counts.failed === 1 ? " falló" : " fallaron"));
      if (counts.completed > 0) summaryParts.push(counts.completed + (counts.completed === 1 ? " terminado" : " terminados"));
      const dockNode = jsx.jsx("div", {
        className: "dsh-sm_dock",
        ref: (node) => { dockRef.current = node; },
        "data-placement": placement.placement,
        "data-collapsed": collapsed ? "true" : undefined,
        style: placement.placement === "right" ? { left: placement.left, top: placement.top, width: placement.width, maxHeight: placement.maxHeight } : undefined,
        "data-subagent-dock": currentId || "",
        "aria-label": "Subagentes fuera de vista",
        onKeyDown: (event) => {
          if (event && event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            setOpenChoice(false);
          }
        },
        children: [
          jsx.jsxs("div", {
            className: "dsh-sm_dockhead",
            children: [
              jsx.jsxs("button", {
                type: "button",
                className: "dsh-sm_docktoggle",
                "aria-expanded": open ? "true" : "false",
                title: open ? "Plegar la lista de subagentes" : "Ver los subagentes",
                onClick: () => setOpenChoice(!open),
                children: [jsx.jsx("span", { className: "dsh-sm_dockchev", "aria-hidden": true, children: open ? "▾" : "▸" }), "Subagentes"],
              }),
              jsx.jsx("span", { className: "dsh-sm_dockcount", children: String(visibleEntries.length) }),
              collapsed && summaryParts.length > 0 ? jsx.jsx("span", { className: "dsh-sm_docksummary", title: summaryParts.join(" · "), children: summaryParts.join(" · ") }) : null,
              !collapsed && bulkActions.length > 0 ? jsx.jsx("div", { className: "dsh-sm_dockbulk", children: bulkActions }) : null,
            ],
          }),
          ...(failures.length > 0 ? [jsx.jsx("div", {
            className: "dsh-sm_dockerror",
            role: "alert",
            "aria-live": "polite",
            children: failures.length === 1
              ? deleteErrors.get(failures[0][0])
              : deleteErrors.get(failures[0][0]) + pendingFailuresText(failures.length - 1),
          }, "delete-error")] : []),
          // Las filas se arman aunque la lista esté plegada (el CSS las oculta): así abrir no espera otro render.
          ...visibleEntries.map(([key, entry]) => jsx.jsxs("div", {
            className: "dsh-sm_dockrow",
            "data-state": dockStateKind(entry.state),
            children: [
              jsx.jsx("span", { className: "dsh-sm_docktask", title: entry.description || entry.label, children: entry.description || "Subagente" }),
              jsx.jsx("span", { className: "dsh-sm_dockmeta", title: (entry.model || "Modelo no informado") + " · " + (entry.effort || "razonamiento no informado"), children: dockMetaText(entry) }),
              jsx.jsxs("div", {
                className: "dsh-sm_dockfooter",
                children: [
                  jsx.jsxs("span", {
                    className: "dsh-sm_dockstate",
                    title: entry.stateTitle,
                    children: [jsx.jsx("span", { className: "dsh-sm_dockdot", "data-state": dockStateKind(entry.state), "aria-hidden": true }), dockStateLabel(entry.state)],
                  }),
                  jsx.jsxs("span", {
                    className: "dsh-sm_dockactions",
                    children: [
                      jsx.jsx("button", { type: "button", title: "Ir a la llamada en este chat", "aria-label": "Ver la llamada en este chat", onClick: entry.jump, children: "Ver llamada" }),
                      entry.open ? jsx.jsx("button", { type: "button", title: "Abrir el chat del subagente", "aria-label": "Abrir el chat del subagente", onClick: entry.open, children: "Abrir chat" }) : null,
                    ],
                  }),
                ],
              }),
              jsx.jsx("button", {
                type: "button",
                className: "dsh-sm_dockdismiss",
                "data-category": classifyDockEntryCategory(entry),
                "data-pending": pendingDeleteKeys.has(key) ? "true" : undefined,
                disabled: pendingDeleteKeys.has(key),
                "aria-busy": pendingDeleteKeys.has(key) ? "true" : undefined,
                title: pendingDeleteKeys.has(key)
                  ? "Esperando la confirmación del servidor"
                  : deleteErrors.has(key)
                    ? "Reintentar el borrado que falló"
                    : classifyDockEntryCategory(entry) === "active" ? "Detener y borrar este subagente activo" : "Quitar este subagente de la lista",
                "aria-label": pendingDeleteKeys.has(key) ? "Borrando subagente" : classifyDockEntryCategory(entry) === "active" ? "Detener y borrar subagente" : "Borrar subagente",
                onClick: () => deleteDockEntry(key),
                children: pendingDeleteKeys.has(key) ? "…" : classifyDockEntryCategory(entry) === "active" ? "■" : "✕",
              }),
            ],
          }, key)),
        ],
      });
      if (placement.placement === "right" && reactDom && typeof reactDom.createPortal === "function" && typeof document !== "undefined" && document.body) {
        return reactDom.createPortal(dockNode, document.body);
      }
      return dockNode;
    }

    function currentSessionId(sessions) {
      try {
        const snapshot = sessions && sessions.list && sessions.list.getSnapshot();
        return snapshot && typeof snapshot.current === "string" ? snapshot.current : "";
      } catch { return ""; }
    }

    /** Subscribe to the sessions list snapshot (for real navigability checks). */
    function useListSnapshot(sessions) {
      const [snapshot, setSnapshot] = useState(undefined);
      useEffect(() => {
        setSnapshot(undefined);
        if (sessions === undefined) return undefined;
        const list = sessions.list;
        if (list === undefined || list === null || typeof list.getSnapshot !== "function") return undefined;
        const read = () => {
          try { setSnapshot(list.getSnapshot()); } catch { setSnapshot(undefined); }
        };
        read();
        if (typeof list.subscribe !== "function") return undefined;
        const unsubscribe = list.subscribe(read);
        return typeof unsubscribe === "function" ? unsubscribe : undefined;
      }, [sessions]);
      return snapshot;
    }

    /** Render a task-first card and keep the raw tool result explicitly collapsed. */
    function DelegationToolView(props) {
      const block = props.block;
      const [expanded, setExpanded] = useState(false);

      const settled = block !== undefined && block !== null && block.kind === "tool-result";
      const call = settled ? block.call : block;
      const argsRaw = call !== null && call !== undefined && typeof call.argsRaw === "string" ? call.argsRaw : "";
      const args = useMemo(() => parseJson(argsRaw), [argsRaw]);

      const identity = useMemo(() => {
        if (!settled) return null;
        return delegationIdentityFromContent(block.content);
      }, [settled, block]);

      const isError = settled && block.isError === true;
      const state = isError ? "error" : settled ? "ok" : "running";

      const args_ = args === undefined || args === null ? {} : args;
      const description = typeof args_.description === "string" ? args_.description : "";
      const fixedRoute = useFixedRoute(props.subagentRouting, props.toolName);
      const provider = typeof args_.provider === "string" ? args_.provider : "";
      const model = typeof args_.model === "string" ? args_.model : "";
      const routeProvider = provider || (fixedRoute && fixedRoute.provider) || "";
      const routeModel = model || (fixedRoute && fixedRoute.model) || "";
      const route = routeProvider !== "" && routeModel !== "" ? routeProvider + " / " + routeModel : routeProvider !== "" ? routeProvider : routeModel;
      const requestedEffort = typeof args_.reasoningEffort === "string" ? args_.reasoningEffort : typeof args_.reasoning_effort === "string" ? args_.reasoning_effort : typeof args_.effort === "string" ? args_.effort : fixedRoute && typeof fixedRoute.reasoningEffort === "string" ? fixedRoute.reasoningEffort : "";

      const parsedOutput = settled ? parseDelegationResult(block.content) : null;
      const rawOutputText = settled ? resultText(block.content) : "";
      const outputText = parsedOutput && parsedOutput.kind === "foreground" && Array.isArray(parsedOutput.output)
        ? resultText(parsedOutput.output)
        : rawOutputText;
      const childMode = identity !== null ? identity.mode : settled && isBackgroundAnnouncement(outputText) ? "background" : settled ? "foreground" : "";
      const showOutput = outputText.trim() !== "" && !(identity && identity.mode === "continuable") && !isBackgroundAnnouncement(outputText) && !/^started subagent \S+$/.test(outputText.trim());
      const openLabel = "Abrir chat";
      const detailLabel = "Detalles";
      const unavailableLabel = "métricas no disponibles";
      const noViewLabel = "sin sesión navegable";

      return jsx.jsxs("div", {
        className: "dsh-sm_card",
        "data-tool": props.toolName,
        "data-state": state,
        children: [
          jsx.jsx(SubagentMetricsBar, {
            identity,
            sessions: props.sessions,
            getUiWorkspace: props.getUiWorkspace,
            requestedRoute: route,
            requestedEffort,
            callState: state,
            childMode,
            description,
            resultSummary: settled ? delegationResultSummary(block.content, identity, isError) : "",
            openLabel,
            detailLabel,
            unavailableLabel,
            noViewLabel,
            showOutput,
            outputExpanded: expanded,
            onToggleOutput: () => setExpanded((value) => !value),
          }),
          showOutput && expanded ? jsx.jsx("div", {
            className: "dsh-sm_output",
            tabIndex: 0,
            "aria-label": "Salida del subagente",
            "data-error": isError || undefined,
            children: outputText,
          }) : null,
        ],
      });
    }

    // plugin body
    const inject = ["slots", "sessions"];

    const DELEGATION_TOOL_KEYS = [
      "subagent", "authorized_subagent", "subagent_explore", "subagent_plan",
      "subagent_claude_api", "subagent_gemini", "subagent_fork",
      "subagent_claude_code", "subagent_claude_fable", "subagent_claude_haiku",
      "subagent_claude_opus", "subagent_claude_sonnet", "subagent_cline",
      "subagent_codex", "subagent_codex_luna", "subagent_codex_sol",
      // Agentes externos por ACP: misma herramienta de subagente (dsh-extra-tools/subagent) con otro
      // nombre. Cada variante es una herramienta distinta y necesita su propia tarjeta.
      "acp_cline", "acp_cline_free", "acp_opencode", "acp_opencode_free", "acp_kiro", "acp_devin",
      "acp_opencode_free_beam", "acp_opencode_free_crouton_alpha", "acp_opencode_free_deepseek_v4_1_flash",
      "acp_opencode_free_flint_40b", "acp_opencode_free_glm_5_3_flash", "acp_opencode_free_iceman",
      "acp_opencode_free_inkling_2_small", "acp_opencode_free_longcat_2_5", "acp_opencode_free_mimo_v2_6_flash",
      "acp_opencode_free_nemotron_3_5_lightning", "acp_opencode_free_nemotron_3_5_super_vl",
    ];

    /**
     * Components registered by `apply`, keyed by wire tool name. Retained so the
     * test renderer can drive the very same wrapper the slot holds, and so a
     * re-apply cannot silently leave a stale entry behind.
     */
    const registeredViews = new Map();
    /** Prioridad de las tarjetas de delegación: por debajo de la del host (0) para reemplazar su fila. */
    const TOOLVIEW_PRIORITY = -20;

    function apply(ctx) {
      const sessions = ctx.sessions;
      // 0.3 ya no tiene sessions.open/openSubagent: abrir el chat del hijo va por uiWorkspace.openSession.
      // Se resuelve al pulsar y sin declararlo en inject para que la tarjeta cargue aunque falte el servicio.
      const getUiWorkspace = () => {
        try { return typeof ctx.get === "function" ? ctx.get("uiWorkspace") : undefined; } catch { return undefined; }
      };
      registeredViews.clear();
      for (const toolName of DELEGATION_TOOL_KEYS) {
        ctx.slots.inject("tool.call.toolview", ((name) => () => {
          const component = (props) => {
            let subagentRouting;
            try { subagentRouting = typeof ctx.get === "function" ? ctx.get("subagentRoutingClient") : undefined; } catch { subagentRouting = undefined; }
            return jsx.jsx(DelegationToolView, Object.assign({}, props, { sessions, subagentRouting, getUiWorkspace }));
          };
          registeredViews.set(name, component);
          // 0.2.x: el host ya registra `subagent` en prioridad 0 (details-toolview) y una segunda
          // entrada en la misma prioridad lanza, así que la tarjeta de métricas no aparecía. Gana la
          // prioridad más baja. Se devuelve el disposer para que una recarga no deje la entrada vieja.
          return ctx.slots.register({
            name: "tool.call.toolview",
            id: "subagent-metrics/" + name,
            key: name,
            priority: TOOLVIEW_PRIORITY,
            locale: CONVERSATION_NS,
          }, component);
        })(toolName));
      }
      // El listado de subagentes vive en dsh-subagent-routing. Este paquete conserva solo
      // las métricas de cada tarjeta y no registra un segundo dock en el composer.
    }

    exports.apply = apply;
    exports.inject = inject;
    /**
     * Pure layer re-exported for the node suite. The bundle is not importable as
     * a module under node (it registers into the browser module table), so
     * `lib/metrics.js` carries the identical source those tests exercise; this
     * face exists so the runtime suite can prove the two agree.
     */
    exports.__test = {
      isDelegationTool,
      isDelegationStarter,
      parseDelegationResult,
      parseContinuableAnnouncement,
      isBackgroundAnnouncement,
      delegationIdentity,
      delegationIdentityFromContent,
      resolveNavigableChild,
      foldMetrics,
      detailReadings,
      metricSegments,
      cacheHitPercent,
      decodeTokensPerSecond,
      tokenTotal,
      billedInputTokens,
      isReading,
      readCount,
      formatTokens,
      formatMs,
      shareParts,
      formatExact,
      modelPresentation,
      displayEffort,
      delegationResultSummary,
      durationFromTiming,
      pendingFailuresText,
      formatDuration,
      executionStatus,
      executionStatusTitle,
      dockStateKind,
      dockStateLabel,
      shortModelName,
      dockMetaText,
      dockGeometry,
      updateDockEntry,
      publishDockBaseEntry,
      scrollToVisibleCall,
      currentSessionId,
      subscribeDock,
      dockListenerCount: () => dockListeners.size,
      publishDockEntry,
      deleteDockEntry,
      deleteDockEntriesByStatus,
      readDeleteState,
      requestServerSubagentDelete,
      classifyDockEntryCategory,
      resetDismissedDockKeys,
      firstLine,
    };
    /**
     * Test-only renderer: runs the REAL metrics bar against a supplied hook
     * runtime, so the runtime suite exercises actual subscription wiring
     * (getSnapshot / subscribe / dispose) rather than a stubbed React that never
     * runs an effect. Inert in the browser: only the node suite calls it.
     *
     * @param props - bar props (`identity`, `sessions`, and the three labels).
     * @param hooks - hook runtime supplying useState/useEffect/useMemo/useCallback.
     * @returns flattened view: rendered text, detail state, dot state, controls.
     */
    /**
     * Test-only: await every in-flight delete request so a suite can assert the
     * post-confirmation state. Inert in the browser (nothing calls it there).
     */
    exports.__flushDeletesForTest = async () => {
      while (inFlightDeletes.size > 0) await Promise.all([...inFlightDeletes]);
    };
    exports.__renderForTest = (props, hooks) => {
      reactForHooks = hooks;
      try {
        return flattenView(SubagentMetricsBar(props));
      } finally {
        reactForHooks = react;
      }
    };

    exports.__renderDockForTest = (props, hooks) => {
      reactForHooks = hooks;
      try { return SubagentDock(props); }
      finally { reactForHooks = react; }
    };

    exports.__useFixedRouteForTest = (routing, toolName, hooks) => {
      reactForHooks = hooks;
      try { return useFixedRoute(routing, toolName); }
      finally { reactForHooks = react; }
    };

    /**
     * Test-only renderer for the registered CARD: runs the real
     * `DelegationToolView` for a wire tool name and returns the props it handed
     * to the metrics bar, so the identity-resolution seam is covered end to end.
     *
     * @param toolName - wire tool name the entry is registered under.
     * @param props - the toolview props (`block`, plus stock passthroughs).
     * @param hooks - hook runtime supplying useState/useEffect/useMemo/useCallback.
     * @returns bar props, or null when the card did not render one.
     */
    exports.__renderCardForTest = (toolName, props, hooks) => {
      reactForHooks = hooks;
      try {
        // Drive the component the slot actually holds, so the test covers the
        // registered wrapper rather than an internal function.
        const registered = registeredViews.get(toolName);
        if (registered === undefined) return null;
        return findBarProps(registered(Object.assign({}, props, { toolName })));
      } finally {
        reactForHooks = react;
      }
    };

    /** Locate the metrics bar element inside a card tree and return its props. */
    function findBarProps(node) {
      if (node === null || node === undefined || typeof node === "boolean") return null;
      if (typeof node !== "object") return null;
      if (Array.isArray(node)) {
        for (const child of node) {
          const found = findBarProps(child);
          if (found !== null) return found;
        }
        return null;
      }
      if (node.type === SubagentMetricsBar) return node.props;
      const children = node.props === undefined ? undefined : node.props.children;
      if (children !== undefined) {
        const found = findBarProps(children);
        if (found !== null) return found;
      }
      // Expand a component element (the card) only after its own children
      // proved fruitless.
      if (typeof node.type === "function" && node.type !== SubagentMetricsBar) {
        return findBarProps(node.type(node.props || {}));
      }
      return null;
    }

    /** Flatten a produced element tree into the assertions the suite needs. */
    function flattenView(node) {
      const textParts = [];
      let detailVisible = false;
      let detailText = "";
      let dotState;
      let stateRole;
      const actions = { open: null, toggleDetail: null };

      /** Children of an element's props, normalized to an iterable. */
      const elementChildren = (elementProps) => {
        const children = elementProps.children;
        if (children === null || children === undefined || typeof children === "boolean") return [];
        return Array.isArray(children) ? children : [children];
      };

      const collect = (inner, sink) => {
        if (inner === null || inner === undefined || typeof inner === "boolean") return;
        if (typeof inner === "string" || typeof inner === "number") {
          sink.push(String(inner));
          return;
        }
        if (Array.isArray(inner)) {
          for (const child of inner) collect(child, sink);
          return;
        }
        if (typeof inner.type === "function") {
          collect(inner.type(inner.props || {}), sink);
          return;
        }
        if (inner.type === jsx.Fragment) {
          for (const child of elementChildren(inner.props || {})) collect(child, sink);
          return;
        }
        if (inner.props !== undefined) {
          for (const child of elementChildren(inner.props)) collect(child, sink);
        }
      };

      const walk = (current) => {
        if (current === null || current === undefined || typeof current === "boolean") return;
        if (typeof current === "string" || typeof current === "number") {
          textParts.push(String(current));
          return;
        }
        if (Array.isArray(current)) {
          for (const child of current) walk(child);
          return;
        }
        // Expand function components the way React would: an element whose type
        // is a component carries its own children only AFTER the component runs,
        // so walking props alone would silently drop their rendered text.
        if (typeof current.type === "function") {
          walk(current.type(current.props || {}));
          return;
        }
        // A Fragment is transparent: it renders its children inline.
        if (current.type === jsx.Fragment) {
          walk(elementChildren(current.props || {}));
          return;
        }
        const elementProps = current.props || {};
        const className = typeof elementProps.className === "string" ? elementProps.className : "";
        if (className.indexOf("dsh-sm_open") >= 0 && typeof elementProps.onClick === "function") {
          actions.open = elementProps.onClick;
        }
        if (className.indexOf("dsh-sm_toggle") >= 0 && typeof elementProps.onClick === "function") {
          actions.toggleDetail = elementProps.onClick;
        }
        if (elementProps["data-subagent-detail"] === "true") {
          detailVisible = true;
          const sink = [];
          collect(elementProps.children, sink);
          detailText = sink.join(" ");
        }
        // «En curso» se dibuja con el logo compartido en vez del punto: el estado también puede venir de ahí.
        if (className === "dsh-sm_state") stateRole = elementProps.role;
        if (className.indexOf("dsh-sm_dot") >= 0 || elementProps["data-dsh-sm-spin"] !== undefined) dotState = elementProps["data-state"];
        for (const child of elementChildren(elementProps)) walk(child);
      };
      walk(node);
      return { text: textParts.join(" "), detailVisible, detailText, dotState, stateRole, actions };
    }

    return module.exports;
  },
});
