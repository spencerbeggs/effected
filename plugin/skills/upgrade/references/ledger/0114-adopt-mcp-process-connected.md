---
id: "0114"
title: "mcp-kit: McpProcess.connected reports whether the server answered initialize, replacing a test's own tracking of the handshake"
kind: adopt
shows: none
applies:
  "@effected/mcp-kit": ">=0.25.0"
detect: ["connected:(uncaughtException|unhandledRejection)", "at:[[:space:]]*[\"']connected[\"']"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quick-servers-report-connected"]
closes: [1693]
---

`McpProcess` in `@effected/mcp-kit/testing` gains `connected`, an `Effect` of `boolean` that is `true` once the server has answered an `initialize` request without an error, whether `handshake` or `send` sent it. It matches `LspProcess.connected` in `@effected/lsp/testing`. The stateless revision has no `initialize`, so a `server/discover` handshake leaves it `false`. Nothing breaks if you keep your own.

- **Where a test records by hand that the `initialize` response arrived** (a flag or `Ref` set after reading it, a wait on the response id) before it injects a crash at `"connected"` or asserts the server is up, read `yield* server.connected`.

The search finds crash injection at `"connected"`, as an `injectCrash: { at: "connected" }` option or a `connected:<kind>` setting. Its hits are candidates, not matches: open each test and look for the hand-kept flag before you change anything. A test that tracks the handshake only to assert the server is up, with no crash injection, is not found; look in the tests that spawn `McpProcess` and send `initialize` through `send`.

Check the shape against the installed `.d.ts`.
