# Native Codex and Claude Code providers

This local DSH bundle mounts the official `@deepseek-ai/dsh-subagent-codex` and `@deepseek-ai/dsh-subagent-claude-code` providers on the Host. It does not register model-facing tools. Enable the existing disabled `tool-subagent-codex` and `tool-subagent-claude-code` rows only in the Agent Presets that should delegate work. Their provider names are `codex`, `codex-sol`, `codex-luna`, `claude-code`, `claude-opus`, `claude-sonnet`, `claude-haiku` and `claude-fable`; enable the matching `tool-subagent-*` rows in the preset.

Install both providers at `0.2.1-rc.5` as direct dependencies of the `web-next` profile, and link this bundle in the profile package, for example:

```json
{
  "dependencies": {
    "@deepseek-ai/dsh-subagent-claude-code": "0.2.1-rc.5",
    "@deepseek-ai/dsh-subagent-codex": "0.2.1-rc.5",
    "dsh-native-agents": "link:{{USERPROFILE_FWD}}/.dsh/profiles/web/.dsh-local/dsh-native-agents"
  },
  "dsh": {
    "profile": {
      "bundles": ["dsh-native-agents"]
    }
  }
}
```

Merge those entries into the existing package; do not replace its other dependencies or bundles. Run `pnpm install` from the profile directory, then `npm test`, `npm run verify:providers`, `npm run verify:runtime`, and `npm run verify:preset` in this bundle. The first smoke check imports both installed providers and checks that their configured permission modes are accepted. The runtime check mounts both providers in a temporary Cordis context and tests the managed local subprocess seam with a harmless Node child. The preset check composes the installed profile layers, boots the base Host seam in a fresh temporary DSH home, creates a real empty Agent and depth-one child with the actual `multi-agent` preset, and verifies Gemini registration, tool inheritance, the blocking `job_output` wait schema, and native tool scope. It mounts the configured Cline provider without launching it. It omits settings, credentials, telemetry, Web connection/download, and application UI rows that are unrelated to preset composition. These checks do not invoke models, read login files, or contact a provider. The package pins match the installed DSH `0.2.1-rc.5` runtime. The official packages supply compatible product runtimes, so this bundle has no launcher or credential handling.

Codex uses `approve-for-me`: the native app-server runs with `on-request` approval, automatic review, and `workspace-write` sandbox. Claude Code uses `auto`: its native classifier allows or denies unattended permission requests, and the provider denies any remaining interactive prompt. The dangerous bypass modes are not selected. Each provider receives a fresh, one-shot task in the parent session's working directory. Native product configuration controls the model, instructions, skills, MCP servers, and agent definitions. Authentication stays with each product. The provider's credential scrub removes credential-shaped inherited environment variables, so any explicit API key intended for a child must be supplied in that provider's `config.env` by the profile owner; do not add secrets to this bundle.

Configure each product manually in its own CLI and account before delegating. Claude Code reads its normal user, project, and local settings in the child workspace; that is where Claude skills, MCP servers, and `.claude/agents` definitions belong. Codex reads its native configuration and login through `HOME` / `CODEX_HOME` in the child workspace, including native instructions, skills, MCP servers, and agents. Every row pins an explicit `model` (an unpinned row is discarded by the profile pin guard) and the Claude Code rows forward `DSH_CLAUDE_CODE_API_KEY` as `ANTHROPIC_API_KEY` through `config.env`; the child environment is scrubbed of credential-shaped variables, so that overlay is the only way to pass a key. No secret value is stored here.

Because delegated runs have no interactive approval channel and no continuation, make each task self-contained and review edits or external side effects after completion. A provider process starts only when an enabled preset calls it.

Official references: [Claude Code provider](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/subagent/subagent-claude-code/README.md), [Codex provider](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/subagent/subagent-codex/README.md), and [subagent service](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/subsystems/subagent.md).
