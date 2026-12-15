---
id: "0078"
title: "lsp: open a spawned language server with LspProcess.handshake, ask connected, and signal it with pid and kill"
kind: adopt
shows: none
applies:
  "@effected/lsp": ">=0.14.0"
detect: ["method: [\"'`]initialize[\"'`]", "LspProcess\\.spawn\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["keen-lsp-processes-handshake-and-signal"]
closes: [1615]
---

`LspProcess` in `@effected/lsp/testing` gains what an end-to-end test of a spawned language server needs. Nothing breaks if you adopt none of it.

- **`handshake(options?)`** sends `initialize` (id 1), reads its response, sends `initialized` when it succeeded, and answers the response. A refused `initialize` is still a response and no `initialized` is sent, so assert `response.error === undefined`. Use ids of 2 or more for your own requests. `LspHandshakeOptions` (`rootUri`, `processId`, `capabilities`, `initializationOptions`) is exported, and `LspProbeOptions` extends it.
- **`connected`** answers whether the server has answered an `initialize` request without an error, whether `handshake` or `send` sent it. It is `false` until a reader has read that response.
- **`pid`** is the child's process id, for a signal `kill` does not send.
- **`kill(signal?)`** sends a signal (`SIGTERM` by default) and waits for the child to exit, with no time limit, so send only a signal the server ends on. `exitCode` afterwards fails with a `PlatformError` for a server the signal terminated, and answers only for one that caught the signal and exited on its own.

Where a test sends `{ method: "initialize", ... }` by hand, reads the response with `readUntilResponse(1)` and then sends `initialized`, call `handshake` instead.

Check each shape against the installed `.d.ts`.
