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

### `RuntimeEnv.agents`

`RuntimeEnv.agents` lists every agent host whose markers are present, each as `{ name, session }`, with `agent` first. More than one entry means one host started another. The environment cannot say which is inner: each host overwrites only its own variables, and Copilot CLI sets no `AI_AGENT`, so `agent` reads `claude` whichever host is inside the other. It defaults to `[]` on decode and in `make`, and `layerTest` accepts an `agents` override. New exported type `AgentHost`.

### `InnermostAgent`

A new service that names the agent host nearest the running process, for nested hosts. `resolve` returns `Option<{ agent, method, pid }>`, computed once and never failing.

* With zero or one detected host it answers from the environment and reads nothing else
* With more it walks the parent processes and returns the first detected host: Claude Code by `CLAUDE_PID` or a process named `claude`, Copilot CLI by a process named `copilot`
* On Linux it reads `/proc` through `FileSystem`; elsewhere it runs one `ps` through `ChildProcessSpawner`
* When it cannot read the process table, or finds no host among the ancestors, it falls back to `agents[0]` with `method: "environment"`
* `InnermostAgent.layer` requires `CurrentRuntimeEnv`, `ChildProcessSpawner` and `FileSystem`; `CurrentRuntimeEnv.layer` still requires nothing
* `InnermostAgent.layerTest(result?)` fixes the answer

### Persisted snapshots

Snapshots persisted before this release still decode, with `agentSession` and `agents` absent. The JSON encoding of every snapshot now ends with `"agentSession":null,"agents":[]` when both are empty, so a consumer that compares encoded snapshots byte for byte will see the new keys.
