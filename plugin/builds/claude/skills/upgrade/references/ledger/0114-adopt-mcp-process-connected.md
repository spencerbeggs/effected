---
id: "0114"
title: "mcp-kit: McpProcess.connected reports whether the server answered initialize, replacing a test's own tracking of the handshake"
kind: adopt
shows: none
applies:
  "@effected/mcp-kit": ">=0.25.0"
detect: ["McpProcess"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quick-servers-report-connected"]
closes: [1693]
---

`McpProcess` in `@effected/mcp-kit/testing` gains `connected`, an `Effect` of `boolean` that is `true` once the server has answered an `initialize` request without an error, whether `handshake` or `send` sent it. It matches `LspProcess.connected` in `@effected/lsp/testing`. The stateless revision has no `initialize`, so a `server/discover` handshake leaves it `false`. Nothing breaks if you keep your own.

- **Where a test records by hand that the `initialize` response arrived** (a flag or `Ref` set after reading it, a wait on the response id) before it injects a crash at `"connected"` or asserts the server is up, read `yield* server.connected`.

Check the shape against the installed `.d.ts`.
