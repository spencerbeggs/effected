---
"@effected/mcp-kit": minor
---

## Breaking Changes

### `McpGuardHost.on` has a `SIGUSR2` overload

`McpGuardHost` gains an `on(event: "SIGUSR2", listener: () => void): unknown` overload, which `injectCrash` uses when its `at` is `"signal"`. `process` satisfies it as it is.

**Migration:** a hand-written host double typed as `McpGuardHost` must accept the `"SIGUSR2"` event in its `on`.

## Features

### Test a server's crash and its output from outside

* `McpGuard.run`'s `injectCrash` accepts `at: "signal"`, which raises the injected crash each time the process receives `SIGUSR2`. A test picks the moment, such as after a tool call whose span has ended, with `McpProcess.kill("SIGUSR2")` for a crash the policy exits on, or `process.kill(server.pid, "SIGUSR2")`. The crash then runs `McpGuardedServer.beforeExit` end to end, which is how a test shows a guard exit flushing a serving server's telemetry. POSIX only.
* `McpProcess` gains `stdoutSoFar`, an effect answering everything written to stdout so far, decoded as UTF-8, every line the readers took and every one not read yet, a line past core's frame cap included whole.
* `McpProcess.transcript` waits for the child to exit and answers `{ stdout, stderr }`, the new `McpProcessTranscript`, for a "stdout stays JSON-RPC" test: split `stdout` on newlines and check every non-empty line, while `stderr` shows where the logs went.
* `McpProcess.pid` is the child's process id, for a signal `kill` does not send.
* `McpProcess.kill(signal?)` sends a signal (`SIGTERM` by default) and waits for the child to exit, for a test of what a server does on a signal, such as flushing its telemetry. It waits with no time limit, so send only a signal the server ends on.
