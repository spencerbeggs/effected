---
id: "0077"
title: "mcp-kit: read a spawned server's whole output with McpProcess.transcript and stdoutSoFar, and signal it with pid and kill"
kind: adopt
shows: none
applies:
  "@effected/mcp-kit": ">=0.24.0"
detect: ["McpProcess\\.spawn\\(", "(pid|PID)[-_ ]?(file|File|FILE)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["keen-mcp-guards-crash-on-signal"]
closes: [1615]
---

`McpProcess` in `@effected/mcp-kit/testing` gains what an end-to-end test of a spawned MCP server needs. Nothing breaks if you adopt none of it.

- **`transcript`** waits for the child to exit and answers `{ stdout, stderr }` (`McpProcessTranscript`), for a "stdout stays JSON-RPC" test: split `stdout` on newlines and check every non-empty line, while `stderr` shows where the logs went.
- **`stdoutSoFar`** answers everything written to stdout so far, decoded as UTF-8, every line the readers took and every one not read yet, a line past core's frame cap included whole.
- **`pid`** is the child's process id, for a signal `kill` does not send.
- **`kill(signal?)`** sends a signal (`SIGTERM` by default) and waits for the child to exit, for a test of what a server does on a signal, such as flushing its telemetry. It waits with no time limit, so send only a signal the server ends on.
- **`exitCode` after `kill` fails for a process the signal ended.** A server that exits on its own after the signal (it catches `SIGTERM`, flushes and calls `process.exit`) has an exit code. A server the signal terminated has none, and `exitCode` fails with a `PlatformError`. Assert on what the server did, such as the spans it exported, or handle the signal in the server.

Where a test wraps `McpProcess.spawn` with a preload that writes a pid file, a second reader that collects stdout, or its own wait for exit, use these instead.

Check each shape against the installed `.d.ts`.
