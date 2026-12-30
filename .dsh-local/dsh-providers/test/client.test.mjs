import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import vm from "node:vm";

// Los valores creados dentro del contexto vm tienen otros prototipos: comparamos su forma JSON.
const deq = (actual, expected, message) =>
  assert.deepEqual(actual === undefined ? actual : JSON.parse(JSON.stringify(actual)), expected, message);

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, "..", "lib", "client.js"), "utf8");
const flush = async (n = 6) => {
  for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r));
};

// ---------------------------------------------------------------------------
// Entorno falso
// ---------------------------------------------------------------------------
function makeElement(tag) {
  return {
    tagName: tag.toUpperCase(),
    dataset: {},
    textContent: "",
    parent: null,
    remove() {
      if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this);
      this.parent = null;
    }
  };
}

function makeDocument() {
  const head = {
    children: [],
    appendChild(el) {
      el.parent = head;
      head.children.push(el);
      return el;
    }
  };
  return { head, body: {}, activeElement: null, createElement: makeElement, querySelector: () => null, querySelectorAll: () => [] };
}

function makeWindow() {
  const listeners = [];
  return {
    listeners,
    dispatched: [],
    addEventListener(type, fn) {
      listeners.push({ type, fn });
    },
    removeEventListener(type, fn) {
      const i = listeners.findIndex((l) => l.type === type && l.fn === fn);
      if (i >= 0) listeners.splice(i, 1);
    },
    dispatchEvent(event) {
      this.dispatched.push({ type: event.type, detail: event.detail });
      for (const l of listeners.filter((x) => x.type === event.type)) l.fn(event);
      return true;
    }
  };
}

class FakeCustomEvent {
  constructor(type, init) {
    this.type = type;
    this.detail = init ? init.detail : undefined;
  }
}

const ReactStub = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) }),
  useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
  useState: (init) => [typeof init === "function" ? init() : init, () => {}],
  useEffect: () => {},
  useRef: (v) => ({ current: v })
};

/**
 * Stub of the shared mark bundle.
 *
 * `ProviderLogo` keeps its function identity so a test can prove a real provider
 * mark was requested for a known provider instead of a letter chip.
 */
function ProviderLogoStub(props) {
  return { type: "svg", props: props || {}, children: [] };
}
const LogosStub = {
  ProviderLogo: ProviderLogoStub,
  installStyles: () => () => {},
  markFor: () => null,
  monogram: (v) => String(v || "?").slice(0, 2).toUpperCase(),
};

/** Expande componentes función y devuelve el árbol de elementos host. */
function render(node) {
  if (node == null || node === false || node === true) return null;
  if (Array.isArray(node)) return node.map(render);
  if (typeof node !== "object") return node;
  if (typeof node.type === "function") return render(node.type({ ...node.props, children: node.children }));
  return { type: node.type, props: node.props, children: node.children.map(render) };
}
function textOf(node) {
  if (node == null || node === false || node === true) return "";
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (typeof node !== "object") return String(node);
  return node.children.map(textOf).join("");
}
function findAll(node, pred, out = []) {
  if (node == null || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    node.forEach((n) => findAll(n, pred, out));
    return out;
  }
  if (pred(node)) out.push(node);
  node.children.forEach((n) => findAll(n, pred, out));
  return out;
}

function loadModule() {
  let loaded = null;
  const document = makeDocument();
  const window = makeWindow();
  window.__ModuleLoader__ = {
    load({ id, factory }) {
      loaded = { id, exports: factory((name) => {
        if (name === "react") return ReactStub;
        if (name === "dsh-provider-logos") return LogosStub;
        throw new Error("unexpected require " + name);
      }) };
    }
  };
  const sandbox = {
    window,
    document,
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    URL,
    AbortController,
    CustomEvent: FakeCustomEvent
  };
  vm.createContext(sandbox);
  vm.runInContext(source, sandbox, { filename: "client.js" });
  return { loaded, document, window };
}

function makeTimers() {
  const intervals = new Map();
  let next = 1;
  return {
    intervals,
    setInterval(fn, ms) {
      const id = next++;
      intervals.set(id, { fn, ms });
      return id;
    },
    clearInterval(id) {
      intervals.delete(id);
    },
    tick(ms) {
      for (const it of [...intervals.values()]) if (it.ms === ms) it.fn();
    }
  };
}

const CATALOG = {
  providers: [
    { id: "zeta", name: "Zeta AI", kind: "catalog", connected: false, credential: "missing", authMethods: [{ id: "api-key", label: "Clave API", policy: "ok" }], modelCount: 0 },
    { id: "anthropic", name: "Anthropic", kind: "catalog", connected: false, credential: "missing", popular: true, modelCount: 9,
      authMethods: [
        { id: "oauth", label: "Claude Pro/Max", policy: "blocked", note: "Anthropic no permite usar Claude Pro/Max fuera de Claude Code" },
        { id: "api-key", label: "Clave API", policy: "ok" }
      ] },
    { id: "codex", name: "Codex", kind: "native", connected: false, credential: "native", authMethods: [{ id: "account", label: "Cuenta ChatGPT", policy: "ok" }], modelCount: 3 },
    { id: "claude-code", name: "Claude Code", kind: "native", connected: true, credential: "native", authMethods: [{ id: "account", label: "Cuenta Claude", policy: "ok" }], modelCount: 5 },
    { id: "ámbar", name: "Ámbar", kind: "custom", connected: true, credential: "set", authMethods: [{ id: "api-key", label: "Clave API", policy: "ok" }], modelCount: 2 },
    { id: "xai", name: "xAI", kind: "catalog", connected: false, credential: "missing", modelCount: 4,
      authMethods: [{ id: "oauth", label: "Cuenta xAI", policy: "review" }, { id: "api-key", label: "Clave API", policy: "ok" }] }
  ]
};
const ACCOUNTS = {
  accounts: [
    { id: "claude-code", label: "Claude Code", kind: "native", state: "connected", identity: { email: "emir@example.com", plan: "max" }, unlocks: "Subagentes Claude", actions: ["logout", "test"] },
    { id: "codex", label: "Codex", kind: "native", state: "disconnected", unlocks: "Subagentes Codex", actions: ["login", "login-device"] },
    { id: "chatgpt", label: "ChatGPT", kind: "dsh", state: "disconnected", unlocks: "Modelos ChatGPT", actions: ["open-settings"] },
    { id: "anthropic-oauth", label: "Claude Pro/Max", kind: "info", state: "unknown", unlocks: "", actions: [], note: "Solo vía Claude Code" }
  ]
};

/** rpc.call falso: responde por endpoint con funciones o valores. */
function makeRpc(handlers) {
  const calls = [];
  return {
    calls,
    call(channel, endpoint, payload) {
      calls.push({ channel, endpoint, payload });
      const short = endpoint.replace(/^dsh-providers\//, "");
      const handler = handlers[short];
      if (handler === undefined) return Promise.reject(new Error(`transport failure for ${channel}/${endpoint}: HTTP 404`));
      const value = typeof handler === "function" ? handler(payload) : handler;
      return Promise.resolve(value);
    }
  };
}

function okHandlers(extra = {}) {
  return {
    "accounts/status": { ok: true, value: ACCOUNTS },
    catalog: { ok: true, value: CATALOG },
    "agents/status": { ok: true, value: { entries: [
      { id: "cline", installed: true, state: "ready", label: "Cline", note: "CLI ACP", docsUrl: "https://docs.cline.bot/usage/acp", models: [{ id: "provider/model", name: "Model" }] },
      { id: "zed", installed: true, state: "unsupported", label: "Zed", note: "No es un proveedor API", docsUrl: "https://zed.dev/docs/ai/agents", models: [] }
    ] } },
    ...extra
  };
}

function makeCtx({ services = {} } = {}) {
  const calls = { registered: [], commands: [], effects: [] };
  const disposers = [];
  const ctx = {
    effect(fn, label) {
      calls.effects.push(label);
      const dispose = fn();
      if (typeof dispose === "function") disposers.push(dispose);
    },
    slots: {
      inject(name, fn) {
        const dispose = fn();
        if (typeof dispose === "function") disposers.push(dispose);
      },
      register(opts, component) {
        calls.registered.push({ opts, component });
        return () => {};
      }
    },
    layout: { selectPanel() {} },
    provide(name, value) { services[name] = value; },
    get(name) {
      return services[name];
    },
    inject(names, cb) {
      if (names.every((n) => services[n] !== undefined)) {
        const scope = Object.create(ctx);
        for (const n of names) scope[n] = services[n];
        cb(scope);
      }
    },
    dispose() {
      while (disposers.length) disposers.pop()();
    }
  };
  if (services.commandUi) {
    services.commandUi.register = (spec) => {
      calls.commands.push(spec);
      return () => { calls.commandDisposed = true; };
    };
  }
  return { ctx, calls };
}

function setup(handlers) {
  const mod = loadModule();
  const rpc = makeRpc(handlers);
  const { ctx, calls } = makeCtx({ services: { commandUi: {}, connection: { rpc } } });
  mod.loaded.exports.apply(ctx);
  const overlay = calls.registered.find((r) => r.opts.name === "shell.overlay").component;
  return { ...mod, rpc, ctx, calls, overlay };
}

// ---------------------------------------------------------------------------
// Registro
// ---------------------------------------------------------------------------
test("la fábrica carga y exporta apply/inject/__test", () => {
  const { loaded } = loadModule();
  assert.equal(loaded.id, "dsh-providers");
  assert.equal(typeof loaded.exports.apply, "function");
  deq([...loaded.exports.inject], ["slots"]);
  for (const name of ["filterProviders", "sortProviders", "flowViewModel", "formatCountdown", "maskEmail", "validateApiKey"]) {
    assert.equal(typeof loaded.exports.__test[name], "function", name);
  }
});

test("maskEmail no inventa un correo cuando el local está vacío", () => {
  const { loaded } = loadModule();
  const { maskEmail } = loaded.exports.__test;
  assert.equal(maskEmail('"@"dominio.com'), '"••@"dominio.com', "un local de un carácter conserva su letra");
  assert.equal(maskEmail("@dominio.com"), "••@dominio.com", "local vacío: no se inventa una letra");
  assert.equal(maskEmail("a@dominio.com"), "a••@dominio.com", "un local de un carácter conserva su letra");
  assert.equal(maskEmail("ab@dominio.com"), "a••@dominio.com");
  assert.equal(maskEmail("ana@dominio.com"), "a•••a@dominio.com");
  assert.equal(maskEmail("sin arroba"), "••••");
  assert.equal(maskEmail(undefined), "••••");
});

test("identityLine no deja ver el correo dentro del nombre de la organización", () => {
  const { loaded } = loadModule();
  const { identityLine } = loaded.exports.__test;
  const identity = { email: "ana@dominio.com", plan: "max", org: "ana@dominio.com's Organization", method: "claude.ai" };
  assert.equal(identityLine(identity, false), "a•••a@dominio.com · max · a•••a@dominio.com's Organization · claude.ai");
  assert.equal(identityLine(identity, true), "ana@dominio.com · max · ana@dominio.com's Organization · claude.ai");
  assert.equal(identityLine({ org: "Equipo Norte" }, false), "Equipo Norte");
});

test("apply registra overlay, acción de barra lateral, bloque de cuentas en Modelos, /connect, evento y estilos", () => {
  const { document, window, calls, ctx, rpc } = setup(okHandlers());
  const byName = Object.fromEntries(calls.registered.map((r) => [r.opts.name + (r.opts.id ? "#" + r.opts.id : ""), r]));
  assert.ok(byName["shell.overlay#dsh-providers-connect"]);
  const footer = byName["sidebar.footer.action#dsh-providers-action"];
  assert.ok(footer);
  assert.equal(typeof footer.opts.inject().onOpen, "function");
  const modelsFooter = byName["settings.models.footer#dsh-providers-models-footer"];
  assert.ok(modelsFooter);
  assert.equal(byName["settings.section#dsh-providers"], undefined, "ya no hay una pestaña Proveedores paralela a Modelos");

  deq(calls.commands.map((c) => c.name), ["connect"]);
  const connect = calls.commands[0];
  assert.equal(typeof connect.description(), "string");
  assert.equal(connect.available({}), true);
  assert.equal(connect.ui.kind, "action");

  assert.equal(window.listeners.filter((l) => l.type === "dsh:open-connect").length, 1);
  // Two stylesheets: this panel's CSS plus the shared provider-mark CSS, so a
  // mark is sized and aligned identically here and in the subagents panel.
  assert.equal(document.head.children.length, 2);
  assert.equal(document.head.children.filter((el) => el.dataset.plugin === "dsh-providers").length, 1);
  assert.equal(document.head.children.filter((el) => el.dataset.pluginCss === "dsh-provider-logos/logos.css").length, 1);
  assert.equal(rpc.calls.length, 0, "no llama al host hasta abrir");

  ctx.dispose();
  // Disposal must remove every injected stylesheet, leaving no leaked node.
  assert.equal(document.head.children.length, 0);
  assert.equal(window.listeners.length, 0);
  assert.equal(calls.commandDisposed, true);
});

test("sin commandUi ni conexión: no lanza y muestra el estado 'Reinicia CLDESH'", async () => {
  const { loaded } = loadModule();
  const { ctx, calls } = makeCtx({ services: {} });
  assert.doesNotThrow(() => loaded.exports.apply(ctx));
  assert.equal(calls.commands.length, 0);
  const footer = calls.registered.find((r) => r.opts.name === "sidebar.footer.action");
  footer.opts.inject().onOpen();
  await flush();
  const overlay = calls.registered.find((r) => r.opts.name === "shell.overlay").component;
  assert.match(textOf(render({ type: overlay, props: {}, children: [] })), /Reinicia CLDESH para activar Proveedores/);
  ctx.dispose();
});

// ---------------------------------------------------------------------------
// Apertura, catálogo y endpoints ausentes
// ---------------------------------------------------------------------------
test("la barra lateral abre Gestionar; /connect y el servicio de cliente abren Conectar", async () => {
  const { calls, overlay, ctx } = setup(okHandlers());
  try {
    const footer = calls.registered.find((r) => r.opts.id === "dsh-providers-action");
    const action = render({ type: footer.component, props: { wide: false, ...footer.opts.inject() }, children: [] });
    const button = findAll(action, (node) => node.type === "button")[0];
    assert.equal(button.props["aria-label"], "Proveedores");
    assert.equal(button.props["aria-haspopup"], "dialog");
    const selected = () => findAll(render({ type: overlay, props: {}, children: [] }),
      (node) => node.props.role === "tab" && node.props["aria-selected"] === "true").map((node) => node.props.id);
    button.props.onClick();
    await flush();
    deq(selected(), ["dshp-tab-manage"]);
    calls.commands[0].ui.run({ sessionId: "s" });
    await flush();
    deq(selected(), ["dshp-tab-connect"]);
    button.props.onClick();
    ctx.get("providersUi").openConnect();
    await flush();
    deq(selected(), ["dshp-tab-connect"]);
  } finally {
    ctx.dispose();
  }
});

test("/connect abre el diálogo y carga accounts/status + catalog por /api", async () => {
  const { calls, rpc, overlay, ctx } = setup(okHandlers());
  assert.equal(render({ type: overlay, props: {}, children: [] }), null);
  calls.commands[0].ui.run({ sessionId: "s" });
  await flush();
  // Además del host, pregunta al complemento de ChatGPT por sus cuentas (ruta propia, mismo canal /api).
  deq(rpc.calls.map((c) => [c.channel, c.endpoint]).sort(), [["/api", "codex-subscription/status"], ["/api", "dsh-providers/accounts/status"], ["/api", "dsh-providers/agents/status"], ["/api", "dsh-providers/catalog"]]);
  const tree = render({ type: overlay, props: {}, children: [] });
  const text = textOf(tree);
  assert.match(text, /Conectar proveedor/);
  assert.match(text, /Populares/);
  assert.match(text, /Todos/);
  const dialog = findAll(tree, (n) => n.props.role === "dialog")[0];
  assert.equal(dialog.props["aria-modal"], "true");
  const root = findAll(tree, (n) => "data-dsh-providers-overlay" in n.props)[0];
  assert.ok(root);
  assert.match(source, /\[data-dsh-providers-overlay\]\{[^}]*pointer-events:auto/);
  // Orden: conectados primero (Claude Code y Ámbar en el fixture), después populares y luego A–Z.
  const names = findAll(tree, (n) => n.props.role === "option").map((n) => textOf(n.children[1]));
  deq(names, ["Claude Code", "Ámbar", "Codex", "Anthropic", "xAI", "Zeta AI"]);
  // Ninguna autoFocus.
  assert.equal(findAll(tree, (n) => "autoFocus" in n.props).length, 0);
  ctx.dispose();
});

test("endpoint inexistente (HTTP 404) → estado 'Reinicia CLDESH' sin romper", async () => {
  const { calls, overlay, ctx } = setup({});
  calls.commands[0].ui.run({});
  await flush();
  const text = textOf(render({ type: overlay, props: {}, children: [] }));
  assert.match(text, /Reinicia CLDESH para activar Proveedores/);
  ctx.dispose();
});

test("respuesta {ok:false, code:'not-found'} también se trata como host sin activar", async () => {
  const notFound = { ok: false, error: { code: "not-found", message: "no route", details: { issues: [] } } };
  const { calls, overlay, ctx } = setup({ "accounts/status": notFound, catalog: notFound });
  calls.commands[0].ui.run({});
  await flush();
  assert.match(textOf(render({ type: overlay, props: {}, children: [] })), /Reinicia CLDESH/);
  ctx.dispose();
});

test("evento dsh:open-connect con proveedor abre directamente sus métodos", async () => {
  const { window, overlay, ctx } = setup(okHandlers());
  window.dispatchEvent(new FakeCustomEvent("dsh:open-connect", { detail: { provider: "anthropic" } }));
  await flush();
  const tree = render({ type: overlay, props: {}, children: [] });
  const text = textOf(tree);
  assert.match(text, /¿Cómo quieres conectar\?/);
  const methods = findAll(tree, (n) => n.props.className === "dshp-method");
  assert.equal(methods.length, 2);
  assert.equal(methods[0].props.disabled, true);
  assert.match(textOf(methods[0]), /no permite usar Claude Pro\/Max/);
  assert.equal(methods[1].props.disabled, false);
  ctx.dispose();
});

test("política review muestra 'Revisa los términos del proveedor'", async () => {
  const { window, overlay, ctx } = setup(okHandlers());
  window.dispatchEvent(new FakeCustomEvent("dsh:open-connect", { detail: { provider: "pi:xai" } }));
  await flush();
  assert.match(textOf(render({ type: overlay, props: {}, children: [] })), /Revisa los términos del proveedor/);
  ctx.dispose();
});

test("la nota genérica de revisión no se repite al lado del aviso", async () => {
  const catalog = structuredClone(CATALOG);
  for (const p of catalog.providers) for (const m of p.authMethods) if (m.policy === "review") m.note = "Revisa los términos del proveedor";
  const { window, overlay, ctx } = setup(okHandlers({ catalog: { ok: true, value: catalog } }));
  window.dispatchEvent(new FakeCustomEvent("dsh:open-connect", { detail: { provider: "pi:xai" } }));
  await flush();
  const text = textOf(render({ type: overlay, props: {}, children: [] }));
  assert.match(text, /Revisa los términos del proveedor/);
  assert.doesNotMatch(text, /Revisa los términos del proveedor\s*[·:]\s*Revisa los términos del proveedor/);
  ctx.dispose();
});

// ---------------------------------------------------------------------------
// Ayudantes puros
// ---------------------------------------------------------------------------
test("filterProviders y sortProviders", () => {
  const { loaded } = loadModule();
  const { filterProviders, sortProviders } = loaded.exports.__test;
  deq(filterProviders(CATALOG.providers, "ambar").map((p) => p.id), ["ámbar"]);
  deq(filterProviders(CATALOG.providers, "  CLAUDE code ").map((p) => p.id), ["claude-code"]);
  deq(filterProviders(CATALOG.providers, "personalizado").map((p) => p.id), ["ámbar"]);
  assert.equal(filterProviders(CATALOG.providers, "").length, CATALOG.providers.length);
  deq(filterProviders(null, "x"), []);
  const sorted = sortProviders(CATALOG.providers);
  deq(sorted.popular.map((p) => p.id), ["claude-code", "codex", "anthropic", "xai"]);
  deq(sorted.all.map((p) => p.id), ["ámbar", "zeta"]);
});

test("flowViewModel cubre todas las fases y descarta URLs inseguras", () => {
  const { loaded } = loadModule();
  const { flowViewModel } = loaded.exports.__test;
  assert.equal(flowViewModel(null).kind, "idle");
  assert.equal(flowViewModel({ phase: "starting" }).kind, "spinner");
  const browser = flowViewModel({ phase: "waiting_browser", authUrl: "https://claude.ai/oauth?x=1" });
  assert.equal(browser.kind, "browser");
  assert.equal(browser.link, "https://claude.ai/oauth?x=1");
  assert.equal(browser.canCancel, true);
  assert.equal(flowViewModel({ phase: "waiting_browser", authUrl: "javascript:alert(1)" }).link, undefined);
  assert.equal(flowViewModel({ phase: "waiting_browser", authUrl: "http://evil.test" }).link, undefined);
  const terminal = flowViewModel({ phase: "waiting_terminal", authUrl: "https://claude.ai/oauth" });
  assert.equal(terminal.kind, "terminal");
  assert.equal(terminal.canCancel, true);
  assert.match(terminal.text, /ventana de Claude Code/);
  const input = flowViewModel({ phase: "waiting_input" });
  assert.equal(input.kind, "input");
  deq(input.steps, ["Inicia sesión en la página oficial", "Copia el código que aparece", "Pégalo aquí"]);
  const device = flowViewModel({ phase: "waiting_device", deviceCode: "ABCD-1234", expiresAt: 1_000_000 + 125_000 }, 1_000_000);
  assert.equal(device.kind, "device");
  assert.equal(device.deviceCode, "ABCD-1234");
  assert.equal(device.countdown, "2:05");
  assert.equal(device.expired, false);
  assert.equal(flowViewModel({ phase: "waiting_device", expiresAt: 10 }, 20).expired, true);
  assert.equal(flowViewModel({ phase: "verifying" }).kind, "spinner");
  const ok = flowViewModel({ phase: "authenticated" });
  assert.equal(ok.kind, "success");
  assert.equal(ok.terminal, true);
  const failed = flowViewModel({ phase: "failed", message: "Límite de uso alcanzado" });
  assert.equal(failed.text, "Límite de uso alcanzado");
  assert.equal(failed.canRetry, true);
  assert.equal(flowViewModel({ phase: "cancelled" }).canRetry, true);
});

test("formatCountdown, maskEmail, validateApiKey, validateLoginCode, validateExternalLoginCode", () => {
  const { loaded } = loadModule();
  const { formatCountdown, maskEmail, validateApiKey, validateLoginCode, validateExternalLoginCode, testResultText } = loaded.exports.__test;
  assert.equal(formatCountdown(900_000), "15:00");
  assert.equal(formatCountdown(59_001), "1:00");
  assert.equal(formatCountdown(-5), "0:00");
  assert.equal(formatCountdown(3_725_000), "1:02:05");
  assert.equal(formatCountdown(NaN), "");
  assert.equal(maskEmail("emir@example.com"), "e•••r@example.com");
  assert.equal(maskEmail("ab@x.io"), "a••@x.io");
  assert.equal(maskEmail(undefined), "••••");
  assert.equal(validateApiKey("  sk-12345678  ").ok, true);
  assert.equal(validateApiKey("  sk-12345678  ").value, "sk-12345678");
  assert.equal(validateApiKey("short").ok, false);
  assert.equal(validateApiKey("sk 12345678").ok, false);
  assert.equal(validateApiKey("x".repeat(513)).ok, false);
  assert.equal(validateApiKey("").ok, false);
  assert.equal(validateLoginCode("abc#DEF_1.2-3~").ok, true);
  assert.equal(validateLoginCode("https://platform.claude.com/cb?code=a&state=b%20").ok, true);
  assert.equal(validateLoginCode("abc?def").ok, false);
  assert.equal(validateLoginCode("<script>").ok, false);
  assert.equal(validateLoginCode("").ok, false);
  assert.equal(validateExternalLoginCode("  código+/=123  ").ok, true);
  assert.equal(validateExternalLoginCode("  código+/=123  ").value, "código+/=123");
  assert.equal(validateExternalLoginCode("a\nb").ok, false);
  assert.equal(validateExternalLoginCode("").ok, false);
  assert.equal(validateExternalLoginCode("x".repeat(4097)).ok, false);
  assert.equal(testResultText({ ok: true, latencyMs: 1830 }), "✓ Responde (1.8 s)");
  assert.equal(testResultText({ ok: false, message: "Límite de uso alcanzado" }), "✗ Límite de uso alcanzado");
});

// ---------------------------------------------------------------------------
// Controlador: flujos, claves, cierre
// ---------------------------------------------------------------------------
function controllerWith(handlers, { codex = false } = {}) {
  const { loaded } = loadModule();
  const { createController, createRpc, createCodexRpc } = loaded.exports.__test;
  const rpc = makeRpc(handlers);
  const timers = makeTimers();
  const dispatched = [];
  const controller = createController({
    call: createRpc(() => ({ rpc })),
    // El complemento de ChatGPT habla por su propia ruta; sin esto la cuenta queda «no disponible».
    ...(codex ? { codexCall: createCodexRpc(() => ({ rpc })) } : {}),
    dispatch: (type, detail) => dispatched.push({ type, detail }),
    timers,
    now: () => 1_000
  });
  return { controller, rpc, timers, dispatched, loaded };
}

test("flujo Codex: navegador → sondeo 800 ms → autenticado → prueba automática", async () => {
  let statusReplies = [
    { ok: true, value: { id: "codex", flowId: "f1", phase: "waiting_browser", authUrl: "https://auth.openai.com/x" } },
    { ok: true, value: { id: "codex", flowId: "f1", phase: "authenticated" } }
  ];
  const { controller, rpc, timers } = controllerWith(okHandlers({
    "login/start": (p) => ({ ok: true, value: { id: p.id, flowId: "f1", phase: "starting" } }),
    "login/status": () => statusReplies.shift(),
    test: { ok: true, value: { ok: true, latencyMs: 1800, message: "OK" } }
  }));
  controller.openModal({});
  await flush();
  assert.ok([...timers.intervals.values()].some((t) => t.ms === 30000), "refresco cada 30 s mientras está abierto");
  controller.selectProvider("codex");
  await flush();
  assert.equal(controller.get().step, "auth");
  const start = rpc.calls.find((c) => c.endpoint === "dsh-providers/login/start");
  deq(start.payload, { id: "codex", method: "browser" });
  assert.equal(controller.pollActive, true);
  assert.ok([...timers.intervals.values()].some((t) => t.ms === 800));
  timers.tick(800);
  await flush();
  assert.equal(controller.get().flow.phase, "waiting_browser");
  timers.tick(800);
  await flush();
  assert.equal(controller.get().flow.phase, "authenticated");
  assert.equal(controller.pollActive, false);
  assert.ok(![...timers.intervals.values()].some((t) => t.ms === 800));
  await flush();
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/test").map((c) => c.payload), [{ id: "codex" }]);
  assert.equal(controller.get().tests.codex.text, "✓ Responde (1.8 s)");
  controller.close();
  assert.equal(timers.intervals.size, 0, "cerrar detiene todos los sondeos");
});

test("login/status null → fallo; código de dispositivo con método device", async () => {
  const { controller, rpc, timers } = controllerWith(okHandlers({
    "login/start": (p) => ({ ok: true, value: { id: p.id, flowId: "f", phase: "waiting_device", deviceCode: "AB-12", expiresAt: 901_000, authUrl: "https://auth.openai.com/codex/device" } }),
    "login/status": { ok: true, value: null }
  }));
  controller.openModal({ provider: "codex" });
  await flush();
  await controller.startFlow("codex", "device");
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/login/start").at(-1).payload, { id: "codex", method: "device" });
  assert.equal(controller.get().flow.deviceCode, "AB-12");
  timers.tick(800);
  await flush();
  assert.equal(controller.get().flow.phase, "failed");
  assert.equal(controller.pollActive, false);
});

test("código pegado de Claude: valida, envía a login/submit y no lo guarda", async () => {
  const { controller, rpc } = controllerWith(okHandlers({
    "login/start": { ok: true, value: { id: "claude-code", flowId: "c", phase: "waiting_input", authUrl: "https://claude.ai/oauth" } },
    "login/submit": { ok: true, value: { id: "claude-code", flowId: "c", phase: "verifying" } }
  }));
  controller.openModal({});
  await flush();
  await controller.startFlow("claude-code");
  assert.equal(await controller.submitCode("bad code!"), false);
  assert.match(controller.get().flowError, /no válidos/);
  assert.equal(await controller.submitCode("  CoDe_123#abc  "), true);
  deq(rpc.calls.find((c) => c.endpoint === "dsh-providers/login/submit").payload, { id: "claude-code", code: "CoDe_123#abc" });
  assert.equal(controller.get().flow.phase, "verifying");
  assert.ok(!JSON.stringify(controller.get()).includes("CoDe_123"));
  controller.close();
});

test("clave API: connect-key → refresh → 'N modelos' → Elegir modelo; la clave no queda en el estado", async () => {
  const { controller, rpc, dispatched } = controllerWith(okHandlers({
    "provider/connect-key": (p) => ({ ok: true, value: { ...CATALOG.providers[0], connected: true, credential: "set" } }),
    "provider/refresh": { ok: true, value: { modelCount: 12 } }
  }));
  controller.openModal({});
  await flush();
  controller.selectProvider("zeta");
  assert.equal(controller.get().step, "auth", "un único método 'ok' se elige solo");
  assert.equal(controller.get().methodId, "api-key");
  assert.equal(await controller.connectKey("abc"), false);
  assert.match(controller.get().keyError, /corta/);
  await controller.connectKey("sk-secret-123456");
  const sent = rpc.calls.find((c) => c.endpoint === "dsh-providers/provider/connect-key");
  deq(sent.payload, { provider: "zeta", apiKey: "sk-secret-123456" });
  assert.ok(rpc.calls.some((c) => c.endpoint === "dsh-providers/provider/refresh"));
  deq(controller.get().keyResult, { modelCount: 12, warning: null });
  assert.ok(!JSON.stringify(controller.get()).includes("sk-secret"));
  controller.openModelPicker();
  deq(dispatched, [{ type: "dsh:open-model-picker", detail: { provider: "zeta" } }]);
  assert.equal(controller.get().open, false);
});

test("Elegir modelo conserva Proveedores hasta que el selector acepta el salto", async () => {
  const { window, overlay, ctx } = setup(okHandlers({
    "provider/connect-key": { ok: true, value: {} },
    "provider/refresh": { ok: true, value: { models: [1, 2, 3] } }
  }));
  window.dispatchEvent(new FakeCustomEvent("dsh:open-connect", { detail: { provider: "zeta" } }));
  await flush();
  // Rellena el campo y envía el formulario.
  let tree = render({ type: overlay, props: {}, children: [] });
  const form = findAll(tree, (n) => n.type === "form")[0];
  const input = findAll(form, (n) => n.type === "input")[0];
  assert.equal(input.props.type, "password");
  assert.equal(input.props.autoComplete, "off");
  // El ref del stub no está unido al DOM; simulamos el nodo.
  input.props.ref.current = { value: "sk-zeta-12345678" };
  form.props.onSubmit({ preventDefault() {} });
  assert.equal(input.props.ref.current.value, "", "el campo se vacía al enviar");
  await flush();
  tree = render({ type: overlay, props: {}, children: [] });
  assert.match(textOf(tree), /3 modelos disponibles/);
  const pick = findAll(tree, (n) => n.type === "button" && textOf(n) === "Elegir modelo")[0];
  pick.props.onClick();
  assert.match(textOf(render({ type: overlay, props: {}, children: [] })), /Abre un chat principal/);
  const opened = [];
  ctx.provide("modelPickerUi", { open(detail) { opened.push(detail); return true; } });
  pick.props.onClick();
  deq(opened, [{ provider: "zeta" }]);
  assert.equal(render({ type: overlay, props: {}, children: [] }), null);
  ctx.dispose();
});

test("al cerrar Proveedores recupera el foco aunque el botón de origen se haya desmontado", () => {
  const { restoreProviderFocus } = loadModule().loaded.exports.__test;
  const body = {};
  const doc = { body, activeElement: body, querySelector: (selector) => targets[selector] };
  const control = (props = {}) => {
    const element = { focus() { doc.activeElement = element; }, ...props };
    return element;
  };
  const rail = control();
  const composer = control();
  const targets = { "[data-dsh-provider-rail] > button": rail, "[data-composer-input]": composer };
  const origin = control();
  restoreProviderFocus(doc, origin);
  assert.equal(doc.activeElement, origin);

  origin.isConnected = false;
  doc.activeElement = body;
  restoreProviderFocus(doc, origin);
  assert.equal(doc.activeElement, rail);

  rail.getClientRects = () => [];
  doc.activeElement = body;
  restoreProviderFocus(doc, origin);
  assert.equal(doc.activeElement, composer);

  origin.isConnected = true;
  const nextPanel = control();
  doc.activeElement = nextPanel;
  restoreProviderFocus(doc, origin);
  assert.equal(doc.activeElement, nextPanel);

  doc.activeElement = control({ closest: (selector) => selector === '[data-dsh-providers-overlay]' ? {} : null });
  restoreProviderFocus(doc, origin);
  assert.equal(doc.activeElement, origin, 'el foco dentro del panel que se cierra sí debe salir');
});

test("Escape cancela quitar una cuenta de ChatGPT y no cierra el panel", async () => {
  const { controller, loaded } = controllerWith(okHandlers({}));
  controller.openModal({ tab: "manage" });
  await flush();
  controller.codexAskRemove("acc-2");
  assert.equal(controller.get().codex.confirmId, "acc-2");
  const onKey = loaded.exports.__test.createModalKeyHandler(controller, () => null);
  onKey({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.equal(controller.get().codex.confirmId, null);
  assert.equal(controller.get().open, true);
});

test("cerrar a mitad de un flujo pide confirmación y luego cancela", async () => {
  const { controller, rpc, loaded } = controllerWith(okHandlers({
    "login/start": { ok: true, value: { id: "codex", flowId: "f", phase: "waiting_browser" } },
    "login/cancel": { ok: true, value: { cancelled: true } }
  }));
  controller.openModal({});
  await flush();
  await controller.startFlow("codex", "browser");
  const onKey = loaded.exports.__test.createModalKeyHandler(controller, () => null);
  onKey({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.equal(controller.get().open, true);
  assert.equal(controller.get().confirmClose, true);
  onKey({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.equal(controller.get().confirmClose, false, "Esc descarta la confirmación");
  controller.requestClose();
  await controller.cancelAndClose();
  assert.equal(controller.get().open, false);
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/login/cancel").map((c) => c.payload), [{ id: "codex" }]);
  assert.equal(controller.pollActive, false);
});

test("Agregar un modelo a un proveedor guarda la lista y limpia el borrador", async () => {
  const { controller, rpc, loaded } = controllerWith(okHandlers({
    "provider/models": { ok: true, value: { provider: "ámbar", modelCount: 4 } }
  }));
  controller.openModal({ tab: "manage" });
  await flush();
  controller.setModelDraft("ámbar", "  acme/nuevo-1  ");
  assert.equal(controller.get().cards["p:ámbar"].draft, "  acme/nuevo-1  ");
  await controller.addModel("ámbar");
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/provider/models").map((c) => c.payload),
    [{ provider: "ámbar", action: "add", models: ["acme/nuevo-1"] }]);
  assert.equal(controller.get().cards["p:ámbar"].draft, "");
  assert.equal(controller.get().cards["p:ámbar"].text, "4 modelos guardados");
});

test("Elegir modelos carga la lista del proveedor y pide ocultar sin borrar", async () => {
  const sep = String.fromCharCode(0);
  const { controller, rpc } = controllerWith(okHandlers({
    "models/visible": { ok: true, value: { provider: "ámbar", models: [{ id: "m1" }, { id: "m2" }], hidden: [] } }
  }));
  controller.openModal({ tab: "manage" });
  await flush();
  await controller.openModels("ámbar");
  const models = controller.get().cards["p:ámbar"].models;
  assert.equal(models.open, true);
  deq(models.models ? models.models.map((m) => m.id) : models.list.map((m) => m.id), ["m1", "m2"]);
  await controller.toggleModel("ámbar", "m2");
  const calls = rpc.calls.filter((c) => c.endpoint === "dsh-providers/models/visible").map((c) => c.payload);
  deq(calls.at(-1), { provider: "ámbar", hidden: ["ámbar" + sep + "m2"] });
  controller.closeModels("ámbar");
  assert.equal(controller.get().cards["p:ámbar"].models, null);
});

test("Ocultar todos actúa solo sobre los modelos que pasan el filtro", async () => {
  const sep = String.fromCharCode(0);
  const { controller, rpc } = controllerWith(okHandlers({
    "models/visible": { ok: true, value: { models: [{ id: "m1" }, { id: "m2" }], hidden: [] } }
  }));
  controller.openModal({ tab: "manage" });
  await flush();
  await controller.openModels("ámbar");
  assert.equal(controller.get().cards["p:ámbar"].models.list.length, 2);
  controller.setModelsQuery("ámbar", "m2");
  await controller.setAllVisible("ámbar", false);
  const calls = rpc.calls.filter((c) => c.endpoint === "dsh-providers/models/visible").map((c) => c.payload);
  deq(calls.at(-1), { provider: "ámbar", hidden: ["ámbar" + sep + "m2"] });
});

test("Esc sin flujo cierra; vista Gestionar: Probar, Buscar modelos nuevos y Desconectar con confirmación", async () => {
  const { controller, rpc, loaded } = controllerWith(okHandlers({
    test: { ok: true, value: { ok: false, latencyMs: 0, message: "Límite de uso alcanzado" } },
    logout: { ok: true, value: { ...ACCOUNTS.accounts[0], state: "disconnected" } },
    "models/targets": { ok: true, value: { providers: [{ id: "ámbar", name: "Ámbar", status: "ready" }] } },
    "models/discover": { ok: true, value: { provider: "ámbar", name: "Ámbar", models: [{ id: "m9", name: "M9" }] } },
    "provider/disconnect": { ok: true, value: {} }
  }));
  controller.openModal({ tab: "manage" });
  await flush();
  const lists = loaded.exports.__test.manageLists(controller.get());
  deq(lists.accounts.map((a) => a.id), ["claude-code", "codex", "chatgpt", "anthropic-oauth"]);
  // Gestionar lista proveedores conectados y también los que declaran modelos: elegir qué modelos se
  // ven sale de la configuración de la ruta, no de tener la credencial.
  assert.ok(lists.providers.some((p) => p.id === "ámbar"), "aparece el proveedor conectado");
  assert.ok(lists.providers.every((p) => p.connected || p.modelCount > 0), "nada sin modelos ni conexión");
  await controller.runTest("claude-code");
  assert.equal(controller.get().tests["claude-code"].text, "✗ Límite de uso alcanzado");
  await controller.openNews({ provider: "ámbar" });
  assert.equal(controller.get().news.results["ámbar"].models[0].id, "m9");
  // Con «Modelos nuevos» encima, Esc es del diálogo nativo y el gestor no se cierra.
  loaded.exports.__test.createModalKeyHandler(controller, () => null)({ key: "Escape", preventDefault() { assert.fail("no debe cancelar Esc"); }, stopPropagation() {} });
  assert.equal(controller.get().open, true);
  controller.closeNews();
  controller.askDisconnect("account", "claude-code");
  deq(controller.get().confirm, { kind: "account", id: "claude-code" });
  await controller.confirmDisconnect();
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/logout").map((c) => c.payload), [{ id: "claude-code" }]);
  controller.askDisconnect("provider", "ámbar");
  await controller.confirmDisconnect();
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/provider/disconnect").map((c) => c.payload), [{ provider: "ámbar" }]);
  const onKey = loaded.exports.__test.createModalKeyHandler(controller, () => null);
  onKey({ key: "Escape", preventDefault() {}, stopPropagation() {} });
  assert.equal(controller.get().open, false);
});

test("Gestionar muestra agentes externos/modelos y solo sondea al pulsar Actualizar", async () => {
  const { controller, rpc, loaded } = controllerWith(okHandlers({
    "agents/refresh": { ok: true, value: { entries: [
      { id: "cline", installed: true, state: "ready", label: "Cline", note: "CLI ACP", docsUrl: "https://docs.cline.bot/usage/acp", models: [{ id: "provider/model", name: "Model" }] },
      { id: "zed", installed: true, state: "unsupported", label: "Zed", note: "No ofrece un proveedor externo", docsUrl: "https://zed.dev/docs/ai/agents", models: [] }
    ] } }
  }));
  controller.openModal({ tab: "manage" });
  await flush();
  assert.equal(rpc.calls.filter((c) => c.endpoint === "dsh-providers/agents/refresh").length, 0, "load y el sondeo periódico no ejecutan probes");
  assert.deepEqual(controller.get().externalAgents.entries.map((entry) => entry.id), ["cline", "zed"]);
  const view = loaded.exports.__test.ManageView;
  const tree = render({ type: view, props: { controller, embedded: true, onOpenConnect() {}, onConnect() {} }, children: [] });
  assert.match(textOf(tree), /Agentes externos/);
  assert.match(textOf(tree), /Cline/);
  assert.match(textOf(tree), /Model/);
  assert.match(textOf(tree), /Zed/);
  await controller.refreshExternalAgents();
  assert.equal(rpc.calls.filter((c) => c.endpoint === "dsh-providers/agents/refresh").length, 1);
  assert.equal(controller.get().externalAgents.entries[0].models[0].name, "Model");
  controller.dispose();
});

test("conectar Devin desde Proveedores: inicia, muestra el enlace oficial, envía el código y refresca al autenticarse", async () => {
  let polls = 0;
  const agentsStatus = { ok: true, value: { entries: [
    { id: "cline", installed: true, state: "needs_setup", label: "Cline", note: "CLI ACP", models: [] },
    { id: "kiro", installed: true, state: "needs_setup", label: "Kiro", note: "ACP", models: [] },
    { id: "devin", installed: true, state: "needs_setup", label: "Devin", note: "Instalado; inicia sesión con «devin auth login».", docsUrl: "https://docs.devin.ai/cli/reference/commands", models: [] },
    { id: "zed", installed: false, state: "unsupported", label: "Zed", models: [] }
  ] } };
  const readyAgents = { ok: true, value: { entries: agentsStatus.value.entries.map((entry) => entry.id === "devin" ? { ...entry, state: "ready", note: "Conexión ACP comprobada y sesión de Devin iniciada." } : entry) } };
  const { controller, rpc, timers, loaded } = controllerWith(okHandlers({
    "agents/status": agentsStatus,
    "agents/connect/start": { ok: true, value: { id: "devin", flowId: "d1", phase: "waiting_input", authUrl: "https://app.devin.ai/auth/cli/continue?state=abc" } },
    "agents/connect/status": () => {
      polls += 1;
      return polls === 1
        ? { ok: true, value: { id: "devin", flowId: "d1", phase: "waiting_input", authUrl: "https://app.devin.ai/auth/cli/continue?state=abc" } }
        : { ok: true, value: { id: "devin", flowId: "d1", phase: "authenticated" } };
    },
    "agents/connect/submit": { ok: true, value: { id: "devin", flowId: "d1", phase: "verifying" } },
    "agents/connect/cancel": { ok: true, value: { id: "devin", flowId: "d1", phase: "cancelled" } },
    "agents/refresh": readyAgents
  }));
  controller.openModal({ tab: "manage" });
  await flush();
  const view = loaded.exports.__test.ManageView;
  let tree = render({ type: view, props: { controller, embedded: true, onOpenConnect() {}, onConnect() {} }, children: [] });
  assert.match(textOf(tree), /Conectar agentes externos/);
  assert.match(textOf(tree), /Conectar Devin/);

  await controller.startExternalConnect("devin");
  await flush();
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/agents/connect/start").map((c) => c.payload), [{ agent: "devin" }]);
  assert.equal(controller.get().flow.phase, "waiting_input");
  assert.equal(controller.get().flow.authUrl, "https://app.devin.ai/auth/cli/continue?state=abc");
  assert.equal(controller.pollActive, true);
  assert.ok([...timers.intervals.values()].some((t) => t.ms === 800));
  tree = render({ type: view, props: { controller, embedded: true, onOpenConnect() {}, onConnect() {} }, children: [] });
  assert.match(textOf(tree), /Código de Devin/);
  assert.match(textOf(tree), /Abrir la página oficial/);

  assert.equal(await controller.submitCode("a\nb"), false);
  assert.match(controller.get().flowError, /caracteres no válidos/);
  assert.equal(rpc.calls.filter((c) => c.endpoint === "dsh-providers/agents/connect/submit").length, 0);
  assert.equal(await controller.submitCode("code+123/=abc"), true);
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/agents/connect/submit").map((c) => c.payload), [{ agent: "devin", code: "code+123/=abc" }]);
  assert.equal(controller.get().flow.phase, "verifying");

  timers.tick(800);
  await flush();
  assert.equal(controller.get().flow.phase, "waiting_input", "el primer latido devuelve el estado en espera");
  timers.tick(800);
  await flush(12);
  assert.equal(controller.get().flow.phase, "authenticated");
  assert.equal(controller.get().externalAgents.entries.find((entry) => entry.id === "devin").state, "ready");
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/agents/connect/status").map((c) => c.payload), [{ agent: "devin" }, { agent: "devin" }]);
  assert.equal(controller.pollActive, false);
  controller.dispose();
});

test("cancelar la conexión de Devin llama a agents/connect/cancel", async () => {
  const { controller, rpc } = controllerWith(okHandlers({
    "agents/connect/start": { ok: true, value: { id: "devin", flowId: "d2", phase: "waiting_input", authUrl: "https://app.devin.ai/auth/cli/continue?state=xyz" } },
    "agents/connect/cancel": { ok: true, value: { id: "devin", flowId: "d2", phase: "cancelled" } }
  }));
  await controller.startExternalConnect("devin");
  await flush();
  await controller.cancelFlow(true);
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/agents/connect/cancel").map((c) => c.payload), [{ agent: "devin" }]);
  assert.equal(controller.get().flow.phase, "cancelled");
  controller.dispose();
});

test("conectar Kiro desde Proveedores: muestra el código de dispositivo, no pide texto y confirma al cerrar el flujo", async () => {
  let polls = 0;
  const device = { id: "kiro", flowId: "k1", phase: "waiting_device", authUrl: "https://view.awsapps.com/start/#/device?user_code=QPLQ-XWTH", deviceCode: "QPLQ-XWTH" };
  const { controller, rpc, timers, loaded } = controllerWith(okHandlers({
    "agents/status": { ok: true, value: { entries: [
      { id: "kiro", installed: true, state: "needs_setup", label: "Kiro", note: "ACP", models: [] },
      { id: "devin", installed: true, state: "needs_setup", label: "Devin", note: "ACP", models: [] }
    ] } },
    "agents/connect/start": { ok: true, value: device },
    "agents/connect/status": () => {
      polls += 1;
      return { ok: true, value: polls === 1 ? device : { id: "kiro", flowId: "k1", phase: "authenticated" } };
    },
    "agents/refresh": { ok: true, value: { entries: [] } }
  }));
  controller.openModal({ tab: "manage" });
  await flush();
  const view = loaded.exports.__test.ManageView;
  let tree = render({ type: view, props: { controller, embedded: true, onOpenConnect() {}, onConnect() {} }, children: [] });
  assert.match(textOf(tree), /Conectar Devin/);
  assert.match(textOf(tree), /Conectar Kiro/);
  await controller.startExternalConnect("kiro");
  await flush();
  assert.equal(controller.get().flow.phase, "waiting_device");
  assert.equal(controller.get().flow.deviceCode, "QPLQ-XWTH");
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/agents/connect/start").map((c) => c.payload), [{ agent: "kiro" }]);
  tree = render({ type: view, props: { controller, embedded: true, onOpenConnect() {}, onConnect() {} }, children: [] });
  assert.match(textOf(tree), /QPLQ-XWTH/);
  assert.match(textOf(tree), /Confirma el código/);
  assert.match(textOf(tree), /Abrir la página de verificación/);
  assert.doesNotMatch(textOf(tree), /Código de Kiro/);
  assert.equal(await controller.submitCode("no-espera-codigo"), false, "Kiro no espera un código escrito");
  assert.equal(rpc.calls.filter((c) => c.endpoint === "dsh-providers/agents/connect/submit").length, 0);
  timers.tick(800);
  await flush();
  assert.equal(controller.get().flow.phase, "waiting_device");
  timers.tick(800);
  await flush(12);
  assert.equal(controller.get().flow.phase, "authenticated");
  assert.equal(controller.pollActive, false);
  controller.dispose();
});

test("Gestionar no afirma vacío en idle/carga: carga etiquetada sin datos y vacío solo en ready", () => {
  const { controller, loaded } = controllerWith(okHandlers());
  const { ManageView, T } = loaded.exports.__test;
  const view = () => textOf(render({ type: ManageView, props: { controller, embedded: true, onOpenConnect() {}, onConnect() {} }, children: [] }));
  const set = (accounts, catalog) => controller.store.set({ ...controller.get(), accounts, catalog });
  try {
    // idle inicial (antes de que el efecto dispare la carga): todavía no se resolvió nada.
    let text = view();
    assert.ok(!text.includes(T.emptyAccountsTitle), "idle no es «sin cuentas»");
    assert.ok(!text.includes(T.emptyConnectedTitle), "idle no es «ningún proveedor con modelos»");
    assert.match(text, /Cargando cuentas…/);
    assert.ok(text.includes(T.loading), "idle muestra la carga del catálogo, no su vacío");

    set({ status: "loading", list: [], error: null }, { status: "loading", providers: [], error: null });
    text = view();
    assert.ok(!text.includes(T.emptyAccountsTitle), "loading no es «sin cuentas»");
    assert.ok(!text.includes(T.emptyConnectedTitle), "loading no es «ningún proveedor con modelos»");
    assert.match(text, /Cargando cuentas…/);
    assert.ok(text.includes(T.loading), "loading muestra la carga del catálogo");

    set({ status: "ready", list: [], error: null }, { status: "ready", providers: [], error: null });
    text = view();
    assert.ok(text.includes(T.emptyAccountsTitle), "ready vacío sí afirma «sin cuentas»");
    assert.ok(text.includes(T.emptyConnectedTitle), "ready vacío sí afirma «ningún proveedor con modelos»");
    assert.ok(!text.includes("Cargando cuentas…"));
    assert.ok(!text.includes(T.loading));

    // Error sin datos: el error se muestra y no se afirma vacío ni carga.
    set({ status: "error", list: [], error: "fallo de cuentas" }, { status: "error", providers: [], error: "fallo de catálogo" });
    text = view();
    assert.match(text, /fallo de cuentas/);
    assert.match(text, /fallo de catálogo/);
    assert.ok(!text.includes(T.emptyAccountsTitle));
    assert.ok(!text.includes(T.emptyConnectedTitle));
    assert.ok(!text.includes("Cargando cuentas…"));
    assert.ok(!text.includes(T.loading));

    // Error/refresco con datos: las tarjetas se conservan, sin vacío ni carga de cuentas.
    set({ status: "error", list: ACCOUNTS.accounts, error: "fallo de cuentas" }, { status: "refreshing", providers: CATALOG.providers, error: null });
    text = view();
    assert.match(text, /fallo de cuentas/);
    assert.match(text, /Claude Code/);
    assert.match(text, /Ámbar/);
    assert.ok(!text.includes(T.emptyAccountsTitle));
    assert.ok(!text.includes(T.emptyConnectedTitle));
    assert.ok(!text.includes("Cargando cuentas…"));
  } finally {
    controller.dispose();
  }
});

test("sanitizeExternalAgents acepta Devin con su documentación oficial y conserva cuatro agentes", () => {
  const { loaded } = loadModule();
  const { sanitizeExternalAgents } = loaded.exports.__test;
  const entries = sanitizeExternalAgents({ entries: [
    { id: "cline", installed: true, state: "ready", label: "Cline", models: [] },
    { id: "kiro", installed: true, state: "needs_setup", label: "Kiro", models: [] },
    { id: "devin", installed: true, state: "needs_setup", label: "Devin", docsUrl: "https://docs.devin.ai/cli/reference/commands", models: [] },
    { id: "zed", installed: false, state: "unsupported", label: "Zed", models: [] },
    { id: "cline", installed: true, state: "ready", label: "Duplicado", models: [] }
  ] });
  assert.deepEqual(entries.map((entry) => entry.id), ["cline", "kiro", "devin", "zed"]);
  assert.equal(entries[2].label, "Devin");
  assert.equal(entries[2].docsUrl, "https://docs.devin.ai/cli/reference/commands");
  assert.equal(sanitizeExternalAgents({ entries: [{ id: "devin", installed: true, state: "needs_setup", docsUrl: "https://evil.example", models: [] }] })[0].docsUrl, undefined);
});

test("un endpoint externo opcional ausente deja utilizable la vista Gestionar", async () => {
  const { controller, rpc } = controllerWith({
    "accounts/status": { ok: true, value: ACCOUNTS },
    catalog: { ok: true, value: CATALOG },
    "agents/status": { ok: false, error: { code: "not_found", message: "missing optional route" } }
  });
  controller.openModal({ tab: "manage" });
  await flush();
  assert.equal(controller.get().catalog.status, "ready");
  assert.equal(controller.get().externalAgents.status, "error");
  assert.equal(controller.get().externalAgents.entries.length, 0);
  controller.dispose();
});

test("cancelar búsqueda aborta RPC y el resultado tardío no pisa el estado", async () => {
  let requestSignal;
  let resolveProbe;
  const { controller, rpc } = controllerWith(okHandlers({
    "agents/refresh": () => new Promise((resolve) => { resolveProbe = resolve; })
  }));
  await controller.load();
  // Capture the signal passed through createRpc while the simulated request stays pending.
  const originalCall = rpc.call.bind(rpc);
  rpc.call = (channel, endpoint, payload, signal) => {
    if (endpoint === "dsh-providers/agents/refresh") requestSignal = signal;
    return originalCall(channel, endpoint, payload, signal);
  };
  const pending = controller.refreshExternalAgents();
  await flush(2);
  assert.equal(controller.get().externalAgents.busy, true);
  controller.cancelExternalAgentsRefresh();
  await flush(2);
  assert.equal(requestSignal.aborted, true);
  assert.equal(controller.get().externalAgents.busy, false);
  resolveProbe({ ok: true, value: { entries: [{ id: "zed", installed: true, state: "unsupported", label: "Late" }] } });
  await pending;
  assert.deepEqual(controller.get().externalAgents.entries.map((entry) => entry.id), ["cline", "zed"]);
  controller.dispose();
});

test("teclado de la lista: ↓/↑ circulares y Enter selecciona", async () => {
  const { controller } = controllerWith(okHandlers());
  controller.openModal({});
  await flush();
  controller.setQuery("a");
  const visible = controller.visibleProviders().map((p) => p.id);
  assert.ok(visible.length > 1);
  controller.moveActive(-1);
  assert.equal(controller.get().active, visible.length - 1);
  controller.moveActive(1);
  assert.equal(controller.get().active, 0);
  controller.moveActive(1);
  controller.selectActive();
  assert.equal(controller.get().providerId, visible[1]);
  controller.back();
  assert.equal(controller.get().step, "list");
  controller.close();
});

test("el pie de Modelos ofrece abrir el gestor de cuentas y conexiones", async () => {
  const { calls, ctx } = setup(okHandlers());
  const block = calls.registered.find((r) => r.opts.name === "settings.models.footer").component;
  const text = textOf(render({ type: block, props: {}, children: [] }));
  assert.match(text, /Cuentas y conexiones/u);
  assert.match(text, /Gestionar proveedores y cuentas/u);
  assert.match(text, /Conectar proveedor/u);
  const buttons = [];
  const walk = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.type === "button") buttons.push(node);
    for (const child of node.children || []) walk(child);
  };
  walk(render({ type: block, props: {}, children: [] }));
  assert.ok(buttons.some((b) => b.props["data-dsh-open-providers"] !== undefined && typeof b.props.onClick === "function"));
  assert.ok(buttons.some((b) => b.props["data-dsh-connect-provider"] !== undefined && typeof b.props.onClick === "function"));
  ctx.dispose();
});

// ---------------------------------------------------------------------------
// Ronda 8: transporte y acciones que no pueden confirmarse solas
// ---------------------------------------------------------------------------
const DOMAIN_FAILURE = { ok: false, error: { code: "PROVIDER_MISSING", message: "El host rechazó la operación" } };

test("transporte: un 200 con result.ok:false nunca es éxito y el motivo del host llega intacto", async () => {
  const { loaded } = loadModule();
  const { createRpc, ENDPOINTS } = loaded.exports.__test;
  const CODEX = ["status", "account/select", "account/remove", "login/start", "login/status", "login/submit", "login/cancel"];

  const failing = createRpc(() => ({ rpc: { call: async () => DOMAIN_FAILURE } }));
  for (const endpoint of ENDPOINTS) {
    await assert.rejects(() => failing(endpoint, {}), (error) => {
      assert.equal(error.code, "PROVIDER_MISSING", endpoint);
      assert.match(error.message, /rechaz/i, endpoint);
      return true;
    }, endpoint);
  }
  const failingCodex = createRpc(() => ({ rpc: { call: async () => DOMAIN_FAILURE } }), { channel: "/api", prefix: "codex-subscription/", endpoints: CODEX });
  for (const endpoint of CODEX) {
    await assert.rejects(() => failingCodex(endpoint, {}), /rechaz/i, "codex-subscription/" + endpoint);
  }

  for (const bad of [null, undefined, "ok", 42]) {
    const malformed = createRpc(() => ({ rpc: { call: async () => bad } }));
    await assert.rejects(() => malformed("catalog", {}), /Respuesta no válida de CLDESH/, JSON.stringify(bad));
  }
  const emptyResult = createRpc(() => ({ rpc: { call: async () => ({}) } }));
  await assert.rejects(() => emptyResult("catalog", {}), (error) => error.code === "error", "sin ok:true no hay valor");

  const good = createRpc(() => ({ rpc: { call: async () => ({ ok: true, value: { n: 1 } }) } }));
  deq(await good("catalog", {}), { n: 1 });
  await assert.rejects(() => good("provider/export-keys", {}), /Endpoint desconocido/);
  const offline = createRpc(() => { throw new Error("sin conexión"); });
  await assert.rejects(() => offline("catalog", {}), (error) => {
    assert.equal(error.unavailable, true);
    return true;
  });
});

test("login/start con result.ok:false: fase failed con el motivo, sin sondeo, modal abierto y el reintento vuelve a pedir", async () => {
  let failing = true;
  let attempts = 0;
  const { controller, rpc, timers } = controllerWith(okHandlers({
    "login/start": () => {
      attempts += 1;
      return failing
        ? DOMAIN_FAILURE
        : { ok: true, value: { id: "codex", flowId: "f1", phase: "waiting_browser", authUrl: "https://auth.openai.com/x" } };
    }
  }));
  controller.openModal({ provider: "codex" });
  await flush();
  await controller.startFlow("codex", "browser");
  assert.equal(controller.get().flow.phase, "failed");
  assert.match(controller.get().flow.message, /rechaz/i, "el motivo del host se muestra tal cual");
  assert.equal(controller.pollActive, false, "no se sondea un flujo que no arrancó");
  assert.ok(![...timers.intervals.values()].some((t) => t.ms === 800), "sin intervalo de sondeo");
  assert.equal(rpc.calls.filter((c) => c.endpoint === "dsh-providers/login/status").length, 0, "no consultó el estado del flujo");
  assert.equal(controller.get().flowBusy, false, "queda libre para reintentar");
  assert.equal(controller.get().open, true, "el modal no se cierra");

  failing = false;
  const before = attempts;
  await controller.startFlow("codex", "browser");
  assert.equal(attempts, before + 1, "el reintento vuelve a pedir login/start");
  assert.equal(controller.get().flow.phase, "waiting_browser");
  assert.equal(controller.pollActive, true, "ahora sí sondea");
  controller.close();
});

test("login/submit con result.ok:false: motivo visible, fase waiting_input intacta, pending real y reintento posible", async () => {
  let release;
  const pending = new Promise((resolve) => { release = resolve; });
  let submits = 0;
  const { controller } = controllerWith(okHandlers({
    "login/start": { ok: true, value: { id: "claude-code", flowId: "c", phase: "waiting_input", authUrl: "https://claude.ai/oauth" } },
    "login/submit": () => {
      submits += 1;
      return submits === 1 ? pending : { ok: true, value: { id: "claude-code", flowId: "c", phase: "verifying" } };
    }
  }));
  controller.openModal({});
  await flush();
  await controller.startFlow("claude-code");
  const first = controller.submitCode("CODE-123");
  assert.equal(controller.get().flowBusy, true, "mientras espera queda pendiente: es lo que el formulario usa para bloquear el doble envío");
  assert.equal(controller.get().flow.phase, "waiting_input", "no se adelanta la fase");
  release(DOMAIN_FAILURE);
  assert.equal(await first, false);
  assert.match(controller.get().flowError, /rechaz/i, "el motivo del host queda visible");
  assert.equal(controller.get().flow.phase, "waiting_input", "sin confirmación no se avanza de fase");
  assert.equal(controller.get().flowBusy, false, "se puede reintentar");
  assert.equal(await controller.submitCode("CODE-123"), true);
  assert.equal(controller.get().flow.phase, "verifying");
  controller.close();
});

test("clave API con result.ok:false: keyError con el motivo, sin keyResult, sin refresco y sin clave en el estado", async () => {
  let attempts = 0;
  const { controller, rpc } = controllerWith(okHandlers({
    "provider/connect-key": () => {
      attempts += 1;
      return attempts === 1 ? DOMAIN_FAILURE : { ok: true, value: { ...CATALOG.providers[0], connected: true, credential: "set" } };
    },
    "provider/refresh": { ok: true, value: { modelCount: 3 } }
  }));
  controller.openModal({});
  await flush();
  controller.selectProvider("zeta");
  await controller.connectKey("sk-secret-123456");
  assert.match(controller.get().keyError, /rechaz/i);
  assert.equal(controller.get().keyResult, null, "sin resultado optimista: no se anuncia 'N modelos'");
  assert.equal(controller.get().keyBusy, false, "libre para reintentar");
  assert.ok(!rpc.calls.some((c) => c.endpoint === "dsh-providers/provider/refresh"), "un alta rechazada no refresca modelos");
  assert.ok(!JSON.stringify(controller.get()).includes("sk-secret"), "la clave no queda en el estado");

  await controller.connectKey("sk-secret-123456");
  deq(controller.get().keyResult, { modelCount: 3, warning: null });
  controller.close();
});

test("Desconectar con result.ok:false: la tarjeta muestra el error y no 'Desconectado'; la cuenta sigue", async () => {
  const { controller, rpc } = controllerWith(okHandlers({
    logout: DOMAIN_FAILURE,
    "provider/disconnect": DOMAIN_FAILURE
  }));
  controller.openModal({});
  await flush();
  const account = controller.get().accounts.list[0];
  controller.askDisconnect("account", account.id);
  await controller.confirmDisconnect();
  const accountCard = controller.get().cards["a:" + account.id];
  assert.match(accountCard.text, /rechaz/i, "el error del host se muestra en la tarjeta");
  assert.equal(accountCard.ok, false, "no se marca como éxito");
  assert.ok(!/Desconectado/.test(String(accountCard.text)), "no anuncia desconexión sin confirmación");
  assert.ok(controller.get().accounts.list.some((a) => a.id === account.id), "la cuenta sigue en la lista");
  assert.equal(rpc.calls.filter((c) => c.endpoint === "dsh-providers/logout").length, 1);

  controller.askDisconnect("provider", "zeta");
  await controller.confirmDisconnect();
  const providerCard = controller.get().cards["p:zeta"];
  assert.equal(providerCard.ok, false);
  assert.ok(!/Desconectado/.test(String(providerCard.text)));
  controller.close();
});

test("Buscar modelos nuevos y Probar con result.ok:false: error visible, sin éxito ni estado colgado", async () => {
  const { controller } = controllerWith(okHandlers({
    "models/targets": { ok: true, value: { providers: [{ id: "zeta", name: "Zeta AI", status: "ready" }] } },
    "models/discover": DOMAIN_FAILURE,
    test: DOMAIN_FAILURE
  }));
  controller.openModal({});
  await flush();
  await controller.openNews({ provider: "zeta" });
  const result = controller.get().news.results.zeta;
  assert.equal(result.status, "error");
  assert.match(result.error, /rechaz/i);
  controller.closeNews();

  await controller.runTest("codex");
  const test = controller.get().tests.codex;
  assert.equal(test.busy, false);
  assert.equal(test.ok, false);
  assert.match(test.text, /^✗ /);
  assert.match(test.text, /rechaz/i);
  controller.close();
});

test("ChatGPT: un account/select rechazado no cambia la cuenta activa y login/start rechazado no avanza fase", async () => {
  const codexStatus = { ok: true, value: { accounts: [{ id: "c1", active: true, label: "Cuenta 1", email: "a@b.c" }, { id: "c2", active: false, label: "Cuenta 2", email: "d@e.f" }] } };
  const { controller, loaded } = controllerWith(okHandlers({
    "codex-subscription/status": codexStatus,
    "codex-subscription/account/select": DOMAIN_FAILURE,
    "codex-subscription/login/start": DOMAIN_FAILURE
  }), { codex: true });
  const T = loaded.exports.__test.T;
  controller.openModal({});
  await flush();
  assert.equal(controller.get().codex.accounts.find((a) => a.active).id, "c1");
  await controller.codexUse("c2");
  assert.equal(controller.get().codex.busy, null, "no queda trabado");
  assert.equal(controller.get().codex.error, T.codexFailed, "el fallo se muestra con el texto del panel (el técnico no llega a la UI)");
  assert.equal(controller.get().codex.accounts.find((a) => a.active).id, "c1", "la cuenta activa no cambia sin confirmación");
  assert.ok(!controller.get().codex.notice, "sin aviso optimista de cambio de cuenta");

  await controller.codexAdd("browser");
  assert.equal(controller.get().flow.phase, "failed");
  assert.equal(controller.get().flow.message, T.codexFailed);
  assert.equal(controller.get().flowBusy, false);
  assert.equal(controller.get().open, true, "el modal sigue abierto");
  controller.close();
});

// ---------------------------------------------------------------------------
// Catálogos de orígenes externos (sources/models)
// ---------------------------------------------------------------------------
/** Respuesta del contrato: una fuente, su conexión, la fecha y los modelos con su estado. */
function sourceModelsReport(overrides) {
  return Object.assign({
    source: "opencode",
    observedAt: "2026-11-04T18:35:00.000Z",
    note: "Catálogo informativo: no prueba conexión, sesión ni cuota.",
    models: [
      { id: "zeta/model-a", name: "Model A", sourceProvider: "zeta", state: "matched", directProvider: "zeta", directModel: "model-a", note: "Coincidencia exacta de identificadores." },
      { id: "ambar/model-b", name: "Model B", sourceProvider: "ambar", state: "matched", directProvider: "ámbar", directModel: "model-b" },
      { id: "openrouter/auto", state: "unmatched", note: "El perfil no tiene un proveedor «openrouter»." }
    ]
  }, overrides || {});
}

const sourceCalls = (rpc) => rpc.calls.filter((call) => call.endpoint === "dsh-providers/sources/models");

test("tres fuentes y la petición exacta que le toca a cada una", () => {
  const { loaded } = loadModule();
  const { SOURCE_OPTIONS, sourceOptionFor, sourceRequestPayload } = loaded.exports.__test;
  deq(SOURCE_OPTIONS.map((option) => [option.key, option.label]), [["opencode", "OpenCode"], ["cline", "Cline"], ["cline-pass", "ClinePass"]]);
  deq(sourceRequestPayload("opencode"), { source: "opencode" });
  deq(sourceRequestPayload("cline"), { source: "cline", connection: "cline" });
  deq(sourceRequestPayload("cline-pass"), { source: "cline", connection: "cline-pass" });
  assert.equal(sourceOptionFor("zed"), undefined, "una fuente que no es de este catálogo no existe para el panel");
  assert.equal(sourceOptionFor(undefined), undefined);
  // Una clave desconocida no inventa una conexión de Cline: cae en la forma más simple.
  deq(sourceRequestPayload("nada"), { source: "opencode" });
});

test("el panel no consulta solo: la petición sale al pulsar y con la fuente elegida", async () => {
  const { controller, rpc } = controllerWith(okHandlers({ "sources/models": { ok: true, value: sourceModelsReport() } }));
  controller.openModal({ tab: "manage" });
  await flush();
  assert.equal(sourceCalls(rpc).length, 0, "abrir Gestionar no enumera ninguna fuente");
  assert.equal(controller.get().sources.status, "idle");
  controller.setSourceOption("cline-pass");
  await controller.loadSourceModels();
  assert.equal(sourceCalls(rpc).length, 1);
  // `fresh: true` en la consulta explícita: «Volver a consultar» tiene que enumerar de nuevo en vez de
  // repetir el catálogo guardado.
  deq(sourceCalls(rpc)[0].payload, { source: "cline", connection: "cline-pass", fresh: true });
  const report = controller.get().sources.report;
  assert.equal(report.source, "cline");
  assert.equal(report.connection, "cline-pass");
  assert.equal(controller.get().sources.status, "ready");
  controller.dispose();
});

test("carga y cancelación: el estado vuelve al anterior y no queda error", async () => {
  let requestSignal;
  let resolveReport;
  const { controller, rpc } = controllerWith(okHandlers({
    "sources/models": () => new Promise((resolve) => { resolveReport = resolve; })
  }));
  await controller.load();
  const originalCall = rpc.call.bind(rpc);
  rpc.call = (channel, endpoint, payload, signal) => {
    if (endpoint === "dsh-providers/sources/models") requestSignal = signal;
    return originalCall(channel, endpoint, payload, signal);
  };
  const pending = controller.loadSourceModels();
  await flush(2);
  assert.equal(controller.get().sources.status, "loading");
  controller.cancelSourceModels();
  await flush(2);
  assert.equal(requestSignal.aborted, true);
  assert.equal(controller.get().sources.status, "idle");
  assert.equal(controller.get().sources.error, null);
  resolveReport({ ok: true, value: sourceModelsReport() });
  await pending;
  assert.equal(controller.get().sources.report, null, "una respuesta cancelada no se dibuja");
  controller.dispose();
});

test("cancelar con un catálogo ya visible conserva la lista consultada", async () => {
  let calls = 0;
  let resolveSecond;
  const { controller } = controllerWith(okHandlers({
    "sources/models": () => {
      calls += 1;
      if (calls === 1) return { ok: true, value: sourceModelsReport() };
      return new Promise((resolve) => { resolveSecond = resolve; });
    }
  }));
  await controller.loadSourceModels();
  assert.equal(controller.get().sources.status, "ready");
  const second = controller.loadSourceModels();
  await flush(2);
  assert.equal(controller.get().sources.status, "loading");
  assert.ok(controller.get().sources.report, "la lista anterior sigue visible mientras consulta");
  controller.cancelSourceModels();
  await flush(2);
  assert.equal(controller.get().sources.status, "ready");
  assert.equal(controller.get().sources.error, null);
  resolveSecond({ ok: true, value: sourceModelsReport({ note: "tarde" }) });
  await second;
  assert.equal(controller.get().sources.report.note, "Catálogo informativo: no prueba conexión, sesión ni cuota.");
  controller.dispose();
});

test("un fallo del host llega con su motivo; una ruta ausente no rompe el panel", async () => {
  const domain = controllerWith(okHandlers({
    "sources/models": { ok: false, error: { code: "not_installed", message: "No se encontró el CLI de este origen en este equipo." } }
  }));
  await domain.controller.loadSourceModels();
  assert.equal(domain.controller.get().sources.status, "error");
  assert.equal(domain.controller.get().sources.error, "No se encontró el CLI de este origen en este equipo.");
  assert.equal(domain.controller.get().sources.report, null);
  domain.controller.dispose();

  const missing = controllerWith({ "sources/models": undefined });
  await missing.controller.loadSourceModels();
  assert.equal(missing.controller.get().sources.status, "error");
  assert.equal(missing.controller.get().sources.error, missing.loaded.exports.__test.T.sourceUnavailable);
  missing.controller.dispose();
});

test("cambiar de fuente descarta lo consultado y la respuesta en vuelo", async () => {
  let resolveOpencode;
  const { controller } = controllerWith(okHandlers({
    "sources/models": (payload) => (payload.source === "opencode"
      ? new Promise((resolve) => { resolveOpencode = resolve; })
      : { ok: true, value: sourceModelsReport({ source: "cline", connection: "cline-pass" }) })
  }));
  const pending = controller.loadSourceModels();
  await flush(2);
  assert.equal(controller.get().sources.status, "loading");
  controller.setSourceOption("cline-pass");
  assert.equal(controller.get().sources.option, "cline-pass");
  assert.equal(controller.get().sources.status, "idle");
  resolveOpencode({ ok: true, value: sourceModelsReport() });
  await pending;
  await flush(2);
  assert.equal(controller.get().sources.status, "idle", "la respuesta de OpenCode no aterriza en Cline");
  assert.equal(controller.get().sources.report, null);
  assert.equal(controller.get().sources.error, null);
  await controller.loadSourceModels();
  assert.equal(controller.get().sources.report.source, "cline");
  assert.equal(controller.get().sources.report.connection, "cline-pass");
  controller.dispose();
});

test("una respuesta tardía de la misma fuente no pisa el estado", async () => {
  const resolvers = [];
  const { controller } = controllerWith(okHandlers({
    "sources/models": () => new Promise((resolve) => { resolvers.push(resolve); })
  }));
  const first = controller.loadSourceModels();
  await flush(2);
  const second = controller.loadSourceModels();
  await flush(2);
  assert.equal(resolvers.length, 2);
  resolvers[1]({ ok: true, value: sourceModelsReport({ note: "segunda" }) });
  await second;
  assert.equal(controller.get().sources.report.note, "segunda");
  resolvers[0]({ ok: true, value: sourceModelsReport({ note: "primera" }) });
  await first;
  await flush(2);
  assert.equal(controller.get().sources.report.note, "segunda", "la primera respuesta llegó tarde y se descarta");
  assert.equal(controller.get().sources.status, "ready");
  controller.dispose();
});

test("el saneo descarta basura, exige proveedor y modelo, y acota la lista", () => {
  const { loaded } = loadModule();
  const { sanitizeSourceModels, SOURCE_MODEL_LIMIT } = loaded.exports.__test;
  const report = sanitizeSourceModels({
    source: "opencode",
    connection: "cline-pass",
    observedAt: "2026-11-04T18:35:00.000Z",
    note: "  nota del host  ",
    models: [
      null,
      "texto",
      { id: "" },
      { id: "zeta/model-a", state: "matched", directProvider: "zeta", directModel: "model-a", name: "  Modelo  A  " },
      { id: "zeta/model-a", state: "unmatched" },
      { id: "zeta/mod\u0000el-b", state: "matched", directProvider: "zeta", directModel: "model-b" },
      { id: "zeta/sin-modelo", state: "matched", directProvider: "zeta" },
      { id: "zeta/control", state: "matched", directProvider: "ze\u0000ta", directModel: "m" },
      { id: "x".repeat(300), state: "matched" },
      { id: "otra/cosa", state: "unmatched", directProvider: "otra", directModel: "cosa", name: "  Otro   Modelo  ", note: "  con   nota  " }
    ]
  }, "opencode");
  deq(report.models.map((model) => [model.id, model.state]), [
    ["zeta/model-a", "matched"],
    ["zeta/sin-modelo", "unmapped"],
    ["zeta/control", "unmapped"],
    ["otra/cosa", "unmapped"]
  ]);
  assert.equal(report.models[0].name, "Modelo A", "el nombre sí se sanea: es presentación");
  assert.equal(report.models[3].name, "Otro Modelo");
  assert.equal(report.models[3].note, "con nota");
  assert.equal(report.models[0].directModel, "model-a");
  assert.equal(report.models[1].directProvider, undefined, "un estado «matched» sin modelo no inventa un proveedor");
  assert.equal(report.models[2].directProvider, undefined, "un proveedor con controles no se recorta a uno válido");
  assert.ok(!report.models.some((model) => model.id.includes("el-b")), "un identificador con controles se descarta, no se reescribe");
  // La respuesta pertenece a la consulta: su fuente y su conexión son las pedidas, no las que diga el cuerpo.
  assert.equal(report.source, "opencode");
  assert.equal(report.connection, undefined);
  assert.equal(report.note, "nota del host");
  assert.equal(report.observedAt, Date.parse("2026-11-04T18:35:00.000Z"));
  assert.equal(report.truncated, false);
  const conConexion = sanitizeSourceModels({ models: [] }, "cline-pass");
  assert.equal(conConexion.connection, "cline-pass");
  assert.equal(conConexion.observedAt, null);
  const flood = Array.from({ length: SOURCE_MODEL_LIMIT + 5 }, (_, i) => ({ id: "p/m" + i, state: "unmatched" }));
  const capped = sanitizeSourceModels({ models: flood }, "opencode");
  assert.equal(capped.models.length, SOURCE_MODEL_LIMIT);
  assert.equal(capped.truncated, true);
});

test("matched y unmapped: la acción depende del catálogo del perfil, no del nombre", () => {
  const { loaded } = loadModule();
  const { sourceModelAction, sourceModelNote } = loaded.exports.__test;
  const matched = { id: "zeta/model-a", state: "matched", directProvider: "zeta", directModel: "model-a" };
  const unmapped = { id: "openrouter/auto", state: "unmatched" };
  const incomplete = { id: "zeta/x", state: "matched", directProvider: "zeta" };
  deq(sourceModelAction(unmapped, undefined, "ready"), { kind: "none", reason: "unmapped" });
  deq(sourceModelAction(matched, { id: "zeta", connected: false }, "ready"), { kind: "connect", provider: "zeta" });
  deq(sourceModelAction(matched, { id: "zeta", connected: true }, "ready"), { kind: "pick", provider: "zeta" });
  deq(sourceModelAction(matched, undefined, "ready"), { kind: "none", reason: "not-in-catalog", provider: "zeta" });
  deq(sourceModelAction(matched, undefined, "loading"), { kind: "none", reason: "catalog-pending", provider: "zeta" });
  deq(sourceModelAction(incomplete, { id: "zeta", connected: true }, "ready"), { kind: "none", reason: "incomplete" });
  assert.match(sourceModelNote({ kind: "none", reason: "unmapped" }), /no se trasladan/);
  assert.match(sourceModelNote({ kind: "none", reason: "not-in-catalog", provider: "zeta" }), /«zeta» no está en el catálogo/);
  assert.match(sourceModelNote({ kind: "none", reason: "catalog-pending", provider: "zeta" }), /Cargando el catálogo/);
  assert.equal(sourceModelNote({ kind: "connect", provider: "zeta" }), "", "una fila con acción no lleva explicación de bloqueo");
});

test("la sección «Modelos de OpenCode y Cline» vive en Gestionar y no consulta sola", async () => {
  const { controller, rpc, loaded } = controllerWith(okHandlers());
  controller.openModal({ tab: "manage" });
  await flush();
  const tree = render({ type: loaded.exports.__test.ManageView, props: { controller, embedded: true, onOpenConnect() {}, onConnect() {} }, children: [] });
  const text = textOf(tree);
  assert.match(text, /Modelos de OpenCode y Cline/);
  assert.match(text, /OpenCode/);
  assert.match(text, /ClinePass/);
  assert.match(text, /Consultar catálogo/);
  assert.match(text, /no autoriza subagentes/);
  assert.equal(sourceCalls(rpc).length, 0);
  controller.dispose();
});

test("la advertencia de OpenCode aparece antes de consultar y no en Cline", () => {
  const { controller, loaded } = controllerWith(okHandlers());
  const { SourceCatalog, T } = loaded.exports.__test;
  const view = () => render({ type: SourceCatalog, props: { controller }, children: [] });
  const opencode = textOf(view());
  assert.ok(opencode.includes(T.sourceWarnOpencode), "la advertencia está antes del botón, sin haber consultado nada");
  assert.ok(opencode.includes(T.sourceIdle));
  assert.ok(!opencode.includes(T.sourceAgain));
  controller.setSourceOption("cline");
  assert.ok(!textOf(view()).includes(T.sourceWarnOpencode), "la advertencia es de OpenCode, no de Cline");
  controller.dispose();
});

test("«Conectar proveedor en CLDESH» reusa el flujo de conexión que ya existe", async () => {
  const { controller, rpc, loaded } = controllerWith(okHandlers({ "sources/models": { ok: true, value: sourceModelsReport() } }));
  controller.openModal({ tab: "manage" });
  await flush();
  await controller.loadSourceModels();
  const { SourceCatalog, T } = loaded.exports.__test;
  const tree = render({ type: SourceCatalog, props: { controller }, children: [] });
  const buttons = findAll(tree, (node) => node.type === "button" && textOf(node) === T.sourceConnect);
  assert.equal(buttons.length, 1, "solo el modelo cuyo proveedor existe y no está conectado ofrece conectar");
  buttons[0].props.onClick();
  assert.equal(controller.get().providerId, "zeta");
  assert.notEqual(controller.get().step, "list", "abre el paso de métodos del panel");
  assert.equal(rpc.calls.filter((call) => call.endpoint === "dsh-providers/provider/connect-key").length, 0, "abrir el flujo no conecta nada");
  controller.dispose();
});

test("«Elegir modelo» abre el selector existente y avisa que la elección es manual", async () => {
  const { controller, rpc, dispatched, loaded } = controllerWith(okHandlers({ "sources/models": { ok: true, value: sourceModelsReport() } }));
  controller.openModal({ tab: "manage" });
  await flush();
  await controller.loadSourceModels();
  const { SourceCatalog, T } = loaded.exports.__test;
  const tree = render({ type: SourceCatalog, props: { controller }, children: [] });
  const buttons = findAll(tree, (node) => node.type === "button" && textOf(node) === T.sourcePick);
  assert.equal(buttons.length, 1, "solo el modelo con proveedor ya conectado ofrece elegir modelo");
  const before = rpc.calls.length;
  buttons[0].props.onClick();
  deq(dispatched.filter((event) => event.type === "dsh:open-model-picker").map((event) => event.detail), [{ provider: "ámbar", model: "model-b" }]);
  assert.equal(controller.get().open, false, "el diálogo del panel se cierra para dejar el selector");
  assert.equal(rpc.calls.length, before, "elegir modelo no pide nada al host");
  assert.match(textOf(tree), /No cambia tu modelo por ti/);
  controller.dispose();
});

test("una fila sin ruta directa no tiene botón y explica por qué", async () => {
  const { controller, loaded } = controllerWith(okHandlers({ "sources/models": { ok: true, value: sourceModelsReport() } }));
  controller.openModal({ tab: "manage" });
  await flush();
  await controller.loadSourceModels();
  const { SourceCatalog, T } = loaded.exports.__test;
  const tree = render({ type: SourceCatalog, props: { controller }, children: [] });
  const row = findAll(tree, (node) => node.props && node.props["data-source-model"] === "openrouter/auto")[0];
  assert.ok(row, "la fila del modelo sin ruta directa existe");
  assert.equal(row.props["data-source-state"], "unmapped");
  assert.equal(findAll(row, (node) => node.type === "button").length, 0, "sin botón muerto");
  const text = textOf(row);
  assert.match(text, /Sin ruta directa/);
  assert.ok(text.includes(T.sourceUnmappedWhy));
  assert.match(text, /El perfil no tiene un proveedor «openrouter»/, "la nota del host también se muestra");
});

test("el catálogo se filtra y se pagina con un límite visible", () => {
  const { loaded } = loadModule();
  const { filterSourceModels, pageSourceModels, SOURCE_PAGE_SIZE } = loaded.exports.__test;
  const models = sourceModelsReport().models;
  assert.equal(filterSourceModels(models, "").length, 3);
  deq(filterSourceModels(models, "model-a").map((model) => model.id), ["zeta/model-a"]);
  deq(filterSourceModels(models, "ÁMBAR").map((model) => model.id), ["ambar/model-b"]);
  deq(filterSourceModels(models, "no-existe").map((model) => model.id), []);
  const many = Array.from({ length: 20 }, (_, i) => ({ id: "p/m" + i, state: "unmapped" }));
  const first = pageSourceModels(many, 0, SOURCE_PAGE_SIZE);
  deq([first.items.length, first.pages, first.total, first.from, first.to], [8, 3, 20, 1, 8]);
  const last = pageSourceModels(many, 99, SOURCE_PAGE_SIZE);
  assert.equal(last.page, 2, "una página fuera de rango cae en la última");
  deq([last.from, last.to], [17, 20]);
  assert.equal(pageSourceModels([], 0, SOURCE_PAGE_SIZE).pages, 1);
  assert.equal(pageSourceModels([], 0, SOURCE_PAGE_SIZE).items.length, 0);
});

// ---------------------------------------------------------------------------
// Alta de proveedor personalizado (ronda 155)
// ---------------------------------------------------------------------------
test("proveedor personalizado: el formulario crea la ruta y no deja la clave en el estado", async () => {
  const { controller, rpc } = controllerWith(okHandlers({
    "provider/create": (p) => ({ ok: true, value: { id: p.route } })
  }));
  controller.openModal({});
  await flush();
  controller.openCustom();
  assert.equal(controller.get().step, "custom");
  assert.equal(controller.get().custom.api, "openai-completions", "protocolo por defecto");
  for (const [field, value] of Object.entries({
    route: "acme-gateway",
    displayName: "Acme Gateway",
    baseURL: "https://gw.example/v1",
    apiKey: "sk-live-123456",
    models: "m1\nm2"
  })) controller.setCustomField(field, value);
  assert.equal(await controller.createCustom(), true);
  const sent = rpc.calls.find((call) => call.endpoint === "dsh-providers/provider/create");
  deq(sent.payload, {
    route: "acme-gateway",
    displayName: "Acme Gateway",
    baseURL: "https://gw.example/v1",
    api: "openai-completions",
    apiKey: "sk-live-123456",
    models: "m1\nm2"
  });
  const state = controller.get();
  assert.equal(state.step, "list");
  assert.match(state.notice, /creado/u);
  assert.ok(!JSON.stringify(state).includes("sk-live"), "la clave se limpia al crear");
});

test("proveedor personalizado: el rechazo del host se muestra y el formulario queda abierto", async () => {
  const { controller } = controllerWith(okHandlers({
    "provider/create": { ok: false, error: { code: "provider_exists", message: "Ya existe un proveedor personalizado con esa ruta." } }
  }));
  controller.openModal({});
  await flush();
  controller.openCustom();
  controller.setCustomField("route", "acme");
  controller.setCustomField("baseURL", "https://gw.example/v1");
  controller.setCustomField("models", "m1");
  assert.equal(await controller.createCustom(), false);
  const state = controller.get();
  assert.equal(state.step, "custom", "no se cierra el formulario");
  assert.match(state.custom.error, /Ya existe/u);
  assert.equal(state.custom.route, "acme", "conserva lo escrito para corregir");
});

test("alta de cuenta adicional: envía solo origen y clave, y actualiza Gestionar", async () => {
  const river = { id: "river", name: "River", canAddAccount: true };
  let providers = [river];
  const { controller, rpc } = controllerWith(okHandlers({
    catalog: () => ({ ok: true, value: { providers } }),
    "provider/create-account": () => {
      const created = { id: "river1", name: "River 1", connected: true };
      providers = [river, created];
      return { ok: true, value: created };
    }
  }));
  controller.openModal({ tab: "manage" });
  await flush();
  controller.openAdditional("river");
  assert.equal(controller.get().step, "additional");
  assert.equal(await controller.createAdditional(" "), false);
  assert.equal(await controller.createAdditional("fake-account-key"), true);
  await flush();
  const sent = rpc.calls.filter((call) => call.endpoint === "dsh-providers/provider/create-account");
  assert.equal(sent.length, 1);
  deq(sent[0].payload, { provider: "river", apiKey: "fake-account-key" });
  const state = controller.get();
  assert.equal(state.tab, "manage");
  assert.equal(state.additional, null);
  assert.match(state.notice, /River 1/u);
  assert.equal(state.catalog.providers.some((p) => p.id === "river1"), true);
  assert.doesNotMatch(JSON.stringify(state), /fake-account-key/);
});

test("alta de cuenta adicional: permite corregir un fallo e ignora una respuesta tras cerrar", async () => {
  let succeed;
  let attempt = 0;
  const { controller } = controllerWith(okHandlers({
    catalog: { ok: true, value: { providers: [{ id: "river", name: "River", canAddAccount: true }] } },
    "provider/create-account": () => ++attempt === 1
      ? { ok: false, error: { code: "store_failed", message: "No se pudo guardar la clave." } }
      : new Promise((resolve) => { succeed = resolve; })
  }));
  controller.openModal({ tab: "manage" });
  await flush();
  controller.openAdditional("river");
  assert.equal(await controller.createAdditional("fake-key-1"), false);
  assert.match(controller.get().additional.error, /guardar la clave/u);
  const pending = controller.createAdditional("fake-key-2");
  assert.equal(await controller.createAdditional("fake-key-3"), false);
  controller.requestClose();
  succeed({ ok: true, value: { id: "river1", name: "River 1" } });
  assert.equal(await pending, true);
  assert.equal(controller.get().open, false);
  assert.equal(controller.get().additional, null);
  assert.equal(controller.get().notice, null);
});

test("volver desde el formulario personalizado regresa a la lista sin avisos", async () => {
  const { controller } = controllerWith(okHandlers());
  controller.openModal({});
  await flush();
  controller.openCustom();
  controller.setCustomField("route", "acme");
  controller.back();
  const state = controller.get();
  assert.equal(state.step, "list");
  assert.equal(state.custom.route, "");
});
test("Reconectar con un proveedor ausente del catálogo avisa y vuelve a la lista", async () => {
  const { controller } = controllerWith(okHandlers());
  controller.openModal({ tab: "manage" });
  await flush();
  controller.selectProvider("fantasma");
  const state = controller.get();
  assert.equal(state.tab, "connect", "deja la pestaña donde el aviso se ve");
  assert.equal(state.step, "list");
  assert.equal(state.providerId, null);
  assert.match(state.notice, /fantasma/u);
});

test("Reconectar con el catálogo en error guarda el proveedor, avisa y reintenta la carga", async () => {
  let catalogCalls = 0;
  const { controller, rpc } = controllerWith(okHandlers({
    catalog: () => {
      catalogCalls += 1;
      return catalogCalls === 1
        ? { ok: false, error: { code: "internal", message: "No se pudo completar. Vuelve a intentarlo; si se repite, mira el registro de CLDESH." } }
        : { ok: true, value: CATALOG };
    }
  }));
  controller.openModal({ tab: "manage" });
  await flush();
  assert.equal(controller.get().catalog.status, "error");
  controller.selectProvider("codex");
  const immediate = controller.get();
  assert.match(immediate.notice, /todavía se está cargando/u);
  assert.equal(immediate.step, "list");
  await flush();
  const calls = rpc.calls.filter((call) => call.endpoint === "dsh-providers/catalog");
  assert.ok(calls.length >= 2, "vuelve a pedir el catálogo en el acto");
  // El pendiente se reproduce en cuanto el catálogo llega: el clic no se pierde.
  const state = controller.get();
  assert.equal(state.providerId, "codex");
  assert.equal(state.step, "auth");
});

test("MOTION 2: entrada suave con @starting-style, :active y reduced-motion apagado", () => {
  assert.match(source, /\[data-dsh-providers-overlay\]\{transition:opacity 150ms cubic-bezier\(0\.2,0,0,1\),transform 150ms cubic-bezier\(0\.2,0,0,1\)\}/u);
  assert.match(source, /\[data-dsh-providers-overlay\]\{@starting-style\{opacity:0\}\}/u);
  assert.match(source, /\.dshp-modal\{@starting-style\{opacity:0;transform:translateY\(4px\)\}\}/u);
  assert.match(source, /\.dshp-tab\{transition:opacity 150ms cubic-bezier\(0\.2,0,0,1\)/u);
  assert.match(source, /\.dshp-opt\{transition:opacity 150ms cubic-bezier\(0\.2,0,0,1\)/u);
  assert.match(source, /\.dshp-method\{transition:opacity 150ms cubic-bezier\(0\.2,0,0,1\)/u);
  assert.match(source, /\.dshp-btn:active\{transform:translateY\(1px\)\}/u);
  assert.match(source, /@media \(prefers-reduced-motion: reduce\)\{\[data-dsh-providers-overlay\],\.dshp-modal,\.dshp-tab,\.dshp-opt,\.dshp-method\{transition:none;transform:none\}\}/u);
});

// ---------------------------------------------------------------------------
// Modelos nuevos
// ---------------------------------------------------------------------------
const TARGETS = {
  providers: [
    { id: "a", name: "Alfa", status: "ready" },
    { id: "b", name: "Beta", status: "ready" },
    { id: "sinclave", name: "Sin clave", status: "needs_key" },
    { id: "codex-x", name: "Raro", status: "unsupported", reason: "No publica lista." }
  ]
};
const DISCOVER = {
  a: { name: "Alfa", models: [
    { id: "viejo-a", name: "Viejo A", created: Date.UTC(2025, 0, 1) },
    { id: "nuevo-a", name: "Nuevo A", created: Date.UTC(2026, 11, 1), contextWindow: 200000, free: true, input: ["text", "image"] },
    { id: "embed-a", name: "Embed A", chat: false },
    { id: "bloq-a", name: "Bloqueado A", blocked: "Mezcla protocolos." }
  ] },
  b: { name: "Beta", models: [{ id: "medio-b", name: "Medio B", created: Date.UTC(2026, 5, 1) }] }
};
const newsHandlers = (extra = {}) => okHandlers({
  "models/targets": { ok: true, value: TARGETS },
  "models/discover": (p) => ({ ok: true, value: { provider: p.provider, ...DISCOVER[p.provider] } }),
  "models/add": (p) => ({ ok: true, value: { provider: p.provider, added: p.models, skipped: [], modelCount: p.models.length, providerHidden: false } }),
  ...extra
});
const newsDialog = (loaded, controller) => render({ type: loaded.exports.__test.NewModelsDialog, props: { controller }, children: [] });

test("Modelos nuevos en Todos: consulta solo los listos, ordena por fecha, separa lo no conversacional y explica lo que no consultó", async () => {
  const { controller, rpc, loaded } = controllerWith(newsHandlers());
  await controller.openNews({});
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/models/discover").map((c) => c.payload.provider).sort(), ["a", "b"]);
  const rows = loaded.exports.__test.newsRows(controller.get().news);
  deq(rows.rows.map((r) => r.model.id), ["nuevo-a", "medio-b", "viejo-a", "bloq-a"]);
  assert.equal(rows.other, 1);
  const tree = newsDialog(loaded, controller);
  const text = textOf(tree);
  assert.match(text, /4 modelos nuevos en 2 proveedores/);
  assert.match(text, /2 proveedores sin consultar/);
  assert.match(text, /Falta la clave API\./);
  assert.match(text, /No publica lista\./);
  assert.match(text, /Ver audio, imagen y embeddings \(1\)/);
  const blocked = findAll(tree, (n) => n.props["data-news-model"] === "bloq-a")[0];
  assert.equal(findAll(blocked, (n) => n.type === "input")[0].props.disabled, true);
  assert.equal(findAll(tree, (n) => n.type === "dialog")[0].props.closedby, "any");

  controller.setNewsShowOther(true);
  controller.toggleNewsModel("a\u0000embed-a");
  controller.setNewsShowOther(false);
  deq(Object.keys(controller.get().news.selected), [], "ocultar los no conversacionales quita su selección");

  controller.setNewsQuery("beta medio");
  deq(loaded.exports.__test.newsRows(controller.get().news).rows.map((r) => r.model.id), ["medio-b"]);
  controller.setNewsQuery("");
  controller.setNewsSort("provider");
  assert.match(textOf(newsDialog(loaded, controller)), /Alfa.*Nuevo A.*Beta.*Medio B/s);
  controller.closeNews();
  assert.equal(controller.get().news, null);
});

test("Modelos nuevos: seleccionar visibles omite bloqueados, agrega por proveedor, avisa al selector y marca lo agregado", async () => {
  const { controller, rpc, dispatched, loaded } = controllerWith(newsHandlers({
    "models/add": (p) => p.provider === "b"
      ? { ok: false, error: { code: "settings_conflict", message: "Los ajustes cambiaron." } }
      : { ok: true, value: { provider: "a", added: ["nuevo-a"], skipped: [{ id: "viejo-a", reason: "Ya estaba en la lista." }], providerHidden: true } }
  }));
  await controller.openNews({});
  controller.selectNewsFiltered();
  deq(Object.keys(controller.get().news.selected).sort(), ["a\u0000nuevo-a", "a\u0000viejo-a", "b\u0000medio-b"]);
  await controller.addNewsSelected();
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/models/add").map((c) => c.payload), [
    { provider: "a", models: ["nuevo-a", "viejo-a"] },
    { provider: "b", models: ["medio-b"] }
  ]);
  const news = controller.get().news;
  assert.equal(news.added["a\u0000nuevo-a"], true);
  deq(Object.keys(news.selected).sort(), ["a\u0000viejo-a", "b\u0000medio-b"], "lo que no entró sigue marcado para reintentar");
  assert.match(news.message.text, /1 modelo agregado/);
  assert.match(news.message.text, /Beta: Los ajustes cambiaron\./);
  assert.match(news.message.text, /1 no se agregó: Ya estaba en la lista\./);
  assert.match(news.message.text, /Alfa está oculto/);
  deq(dispatched.filter((d) => d.type === "dsh:models-changed").map((d) => d.detail), [{ providers: ["a", "b"] }]);
  const added = findAll(newsDialog(loaded, controller), (n) => n.props["data-news-model"] === "nuevo-a")[0];
  assert.match(textOf(added), /Agregado/);
  assert.equal(findAll(added, (n) => n.type === "input")[0].props.disabled, true);
  controller.closeNews();
});

test("Modelos nuevos: miles de modelos se dibujan de a cien y agregar muchos pide confirmación", async () => {
  const many = Array.from({ length: 1200 }, (_, i) => ({ id: "m" + i, name: "Modelo " + i }));
  const { controller, rpc, loaded } = controllerWith(newsHandlers({
    "models/discover": { ok: true, value: { name: "Alfa", models: many } }
  }));
  await controller.openNews({ provider: "a" });
  const tree = newsDialog(loaded, controller);
  assert.equal(findAll(tree, (n) => Boolean(n.props["data-news-model"])).length, 100);
  assert.match(textOf(tree), /Mostrar más \(1100 restantes\)/);
  controller.moreNews();
  assert.equal(findAll(newsDialog(loaded, controller), (n) => Boolean(n.props["data-news-model"])).length, 200);
  controller.selectNewsFiltered();
  await controller.addNewsSelected();
  assert.equal(rpc.calls.filter((c) => c.endpoint === "dsh-providers/models/add").length, 0, "el primer clic pide confirmar");
  assert.match(textOf(newsDialog(loaded, controller)), /Sí, agregar 1200 modelos/);
  await controller.addNewsSelected();
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/models/add").map((c) => c.payload.models.length), [500, 500, 200]);
  controller.closeNews();
});

test("Modelos nuevos: cerrar o cambiar de proveedor descarta respuestas viejas", async () => {
  const waiting = [];
  const { controller } = controllerWith(newsHandlers({
    "models/discover": (p) => new Promise((resolve) => waiting.push(() => resolve({ ok: true, value: { name: p.provider, models: [{ id: "tarde-" + p.provider }] } })))
  }));
  const first = controller.openNews({});
  await flush();
  controller.closeNews();
  waiting.splice(0).forEach((done) => done());
  await first;
  assert.equal(controller.get().news, null);
  const second = controller.openNews({ provider: "a" });
  await flush();
  const third = controller.setNewsScope("b");
  await flush();
  waiting.splice(0).forEach((done) => done());
  await Promise.all([second, third]);
  deq(Object.keys(controller.get().news.results), ["b"]);
  controller.closeNews();
});

test("Modelos nuevos: el evento del selector se marca como atendido; la tarjeta de Modelos solo ofrece con clave", async () => {
  const { calls, window, ctx, loaded, rpc } = setup(newsHandlers());
  let prevented = false;
  window.dispatchEvent({ type: "dsh:open-new-models", detail: { provider: "a" }, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  await flush();
  deq(rpc.calls.filter((c) => c.endpoint === "dsh-providers/models/discover").map((c) => c.payload), [{ provider: "a" }]);
  const cards = calls.registered.filter((r) => r.opts.name === "settings.models.provider-card");
  deq(cards.map((r) => r.opts.key), ["llm-pi-ai-local", "llm-pi-ai"]);
  const Card = cards[0].component;
  assert.equal(render({ type: Card, props: { provider: { provider: "a" }, keyConfigured: false }, children: [] }), null);
  assert.match(textOf(render({ type: Card, props: { provider: { provider: "a" }, keyConfigured: true }, children: [] })), /Buscar modelos nuevos/);
  ctx.dispose();
});