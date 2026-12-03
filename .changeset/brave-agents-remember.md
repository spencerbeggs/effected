---
"@effected/env": minor
---

## Features

### `RuntimeEnv.agentSession`

`RuntimeEnv` now reports the agent session the process runs in: the id of the conversation whose agent started it, as an `Option` of `{ source, variable, id }`.

* `source` is `"claude"` or `"copilot"`, the same agent family `RuntimeEnv.agent` reports
* `variable` is the host's variable name, verbatim: `CLAUDE_CODE_SESSION_ID` for Claude Code, `COPILOT_AGENT_SESSION_ID` for GitHub Copilot CLI
* `id` is that variable's raw value
* The value is read only from the detected agent's own variable, so a host started from another host's shell never pairs an inherited session id with the wrong agent
* It is `None` when no agent is detected or the host exported no session id, and `make` defaults it to `None`
* New exported types `AgentSession` and `AgentSessionSource`
* `CurrentRuntimeEnv.layerTest` accepts an `agentSession` override

### Persisted snapshots

Snapshots persisted before this release still decode, with `agentSession` absent. The JSON encoding of every snapshot now ends with an `"agentSession"` key (`null` when absent), so a consumer that compares encoded snapshots byte for byte will see the new key.
