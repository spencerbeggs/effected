---
"@effected/mcp-kit": minor
---

## Features

* `McpProcess.connected` is `true` once the server has answered an `initialize` request without an error, whether `McpProcess.handshake` or `send` sent it, and `false` until a reader has read that response. It is the moment to send a crash injected at `"connected"`, and matches `LspProcess.connected` in `@effected/lsp/testing`. The stateless revision has no `initialize`, so a `server/discover` handshake leaves it `false`

## Bug Fixes

* `McpProcess.handshake` no longer sends `notifications/initialized` after the server refuses `initialize`, matching `LspProcess.handshake`. A test that expected the notification after a refused handshake now sees only `initialize`

## Documentation

* `McpGuard`'s `"signal"` crash-injection TSDoc says the listener is installed before `load()` is called, so a test needs only to send the signal after its handshake
