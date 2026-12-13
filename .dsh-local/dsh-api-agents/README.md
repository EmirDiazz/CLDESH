# API subagents for the DSH Web profile

DSH v0.1.5-rc.2 already implements API children with
`@deepseek-ai/dsh-subagent-spawn-in-process` and
`@deepseek-ai/dsh-tool-subagent`. A child receives its own session, the parent's
working directory, and the host's LLM, filesystem, shell, web, MCP, and jobs
services through the regular Agent composition. DSH enforces its existing
sandbox, approval, and delegation-depth policy. No separate API agent loop or
credential-handling plugin is needed.

The multi-agent preset should expose its existing generic `subagent` tool with
`provider: spawn`, `backgroundMode: continuable`, and
`modelSelectionSettings: true`. That tool accepts `provider`, `model`, and
`reasoning_effort` from a call. The host's `subagent-model-selection` section
must be enabled and contain the exact allowed provider/model routes; only one
tool instance can own this setting and its `list_subagent_models` tool. Newly
created top-level sessions sample the setting, so a settings change does not
retroactively change existing sessions.

[`preset.fragment.yml`](./preset.fragment.yml) adds a separate, fixed
`subagent_gemini` tool for Google Gemini 4 Argon. Put that row in the same
multi-agent preset plugin list as the generic tool. It uses the same native
spawn provider and accepts no model override. The host's pi-ai `google` route
must include `gemini-4-argon` with its supported reasoning levels and resolve
`GEMINI_API_KEY` through `apiKeyEnv`; never store the key in this fragment.

Installed pi-ai 0.85.1 otherwise sends `thinkingBudget: -1` for every Argon
reasoning level. [`patches/@earendil-works__pi-ai@0.85.1.patch`](./patches/@earendil-works__pi-ai@0.85.1.patch)
adds the exact Argon ID to its native Google `thinkingLevel` path, preserving
distinct `LOW`, `MEDIUM`, and `HIGH` wire values. The Web profile must load a
locally patched pi-ai dependency through its local DSH pi-ai adapter; patching
only a profile dependency while loading the globally installed adapter leaves
the global pi-ai copy in use.

Run `node .dsh-local/dsh-api-agents/verify.mjs` from the Web profile to check
the fragment against the installed native DSH schema and backend capability.
Run `node --test .dsh-local/dsh-api-agents/test/gemini-transport.test.mjs` to
check the local adapter against a mocked Google stream. The test uses only a
fictitious credential and intercepts Fetch, so no network request or user key
is involved. It verifies all three thinking levels, function call and result
replay with a thought signature, and a missing credential failure before Fetch.
