import { test } from "node:test";
import assert from "node:assert/strict";
import { apply, SessionRegistry } from "../../dsh-browser/lib/upstream-browserskill-041/lib/index.mjs";

const success = (value) => ({ code: 0, stdout: JSON.stringify(value), stderr: "" });

function makeContext() {
  const definitions = new Map();
  const listeners = new Map();
  const cleanups = [];
  const ctx = {
    tools: {
      register(definition) {
        definitions.set(definition.name, definition);
        return () => definitions.delete(definition.name);
      }
    },
    get(name) {
      if (name === "skills") return { register: () => () => {} };
      if (name === "agents") return { list: () => [] };
      return undefined;
    },
    on(name, listener) {
      const entries = listeners.get(name) ?? new Set();
      entries.add(listener);
      listeners.set(name, entries);
      return () => entries.delete(listener);
    },
    inject() { return { dispose() {} }; },
    effect(factory) { cleanups.push(factory()); },
  };
  return { ctx, definitions, listeners, cleanups };
}

test("Browser Skill lazy tools expose the real session lifecycle and reject foreign sessions", async () => {
  const { ctx, definitions, listeners, cleanups } = makeContext();
  const calls = [];
  const journal = { records: new Map(), save() {}, release() {} };
  const runner = {
    async run(args) {
      calls.push(args);
      if (args[0] === "session" && args[1] === "start") {
        return success({ session_id: "bsk-owned-1", browser_instance_id: "browser-test" });
      }
      if (args[0] === "session" && args[1] === "request" && args.at(-1) === "--prepare") {
        return success({ state: "prepared" });
      }
      if (args[0] === "session" && args[1] === "request" && args.at(-1) === "--claim") {
        return success({ state: "active" });
      }
      if (args[0] === "session" && args[1] === "request" && args.at(-1) === "--cancel") {
        return success({ state: "closed", session: { session_id: "bsk-owned-1", browser_instance_id: "browser-test" } });
      }
      return success({ version: "fixture" });
    },
    killAll() {},
    killFor() { return 0; }
  };
  apply(ctx, { observationEnabled: false }, { runnerFactory: () => runner, startJournal: journal });

  assert.equal(definitions.size, 0, "the browser suite starts hidden behind the lazy skill gate");
  // BrowserSkill 0.4.x revela las herramientas en el hook `tools/post-execute` (antes `tools/result`).
  const reveal = [...listeners.get("tools/post-execute")][0];
  const revealed = await reveal(
    { name: "skill", arguments: { name: "browser-skill" }, signal: new AbortController().signal },
    { isError: false },
    async () => ({ kind: "continue" })
  );
  assert.equal(revealed.kind, "continue", "cargar la skill no bloquea la llamada");
  assert.deepEqual([...definitions.keys()].sort(), ["bsk_assist", "bsk_inspect", "bsk_interact", "bsk_page", "bsk_session", "bsk_tabs"]);

  const sessionTool = definitions.get("bsk_session");
  assert.deepEqual(sessionTool.parameters.properties.action.enum, ["start", "stop", "list", "share", "sync", "wait-user", "cooperation-status"], "the current action schema is available after the skill loads");
  const exec = { signal: new AbortController().signal, agent: { id: "agent-test" } };
  const started = await sessionTool.execute({ action: "start" }, exec);
  assert.equal(started.sessionId, "bsk-owned-1");
  const requestId = [...journal.records.keys()][0];
  const listed = await sessionTool.execute({ action: "list" }, exec);
  assert.equal(listed.sessions.length, 1);
  assert.equal(listed.sessions[0].sessionId, "bsk-owned-1");

  const inspectTool = definitions.get("bsk_inspect");
  await assert.rejects(
    inspectTool.execute({ action: "observe", session: "foreign-session" }, exec),
    /does not belong to this plugin/
  );
  const stopped = await sessionTool.execute({ action: "stop", session: "bsk-owned-1" }, exec);
  assert.equal(stopped.stopped, "bsk-owned-1");
  assert.ok(calls.some((args) => args[0] === "session" && args[1] === "start"), "the fake runner receives the real session-start action");
  assert.ok(calls.some((args) => args[0] === "session" && args[1] === "request" && args[2] === requestId && args.at(-1) === "--claim"));
  assert.ok(calls.some((args) => args[0] === "session" && args[1] === "request" && args[2] === requestId && args.at(-1) === "--cancel"));

  for (const cleanup of cleanups) await cleanup?.();
});

test("Browser Skill session registry scopes explicit ids to owned sessions", () => {
  const registry = new SessionRegistry(2);
  registry.reserveStart();
  registry.completeStart({ sessionId: "owned", browserInstanceId: "browser-test", startedAtMs: 1 });
  assert.equal(registry.resolve("owned", "bsk_inspect"), "owned");
  assert.throws(() => registry.resolve("foreign", "bsk_inspect"), /does not belong to this plugin/);
});
