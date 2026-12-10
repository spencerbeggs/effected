---
id: "0050"
title: "mcp-kit: a stdout line longer than the stdio frame cap is a NotJsonRpc failure, not an unbounded buffer"
kind: behaviour
shows: behavioural
applies:
  "@effected/mcp-kit": ">=0.23.1"
detect: ["McpProcess\\.spawn\\(", "strictStdout"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["tidy-frames-stop-overlong-lines"]
closes: [1657]
---

`McpProcess` and `McpHarness` in `@effected/mcp-kit` no longer buffer a whole stdout line from a spawned server however long it grows. A line longer than core's stdio frame cap (16 Mi UTF-16 code units) is cut off as soon as it passes the cap, never held whole, and the rest of it is dropped:

- **`McpProcess`**: the read that reaches it (`nextLine`, `readUntilResponse`) fails once with `McpTestFailure` of reason `NotJsonRpc`, and the next read resumes at the following line.
- **`McpHarness`**: it counts as a line that is not JSON-RPC, a defect of the pending waits under `strictStdout` (the default) and dropped otherwise.

Nothing fails to compile. Check each match: a test that feeds a server's stdout a very long line and expected the whole line back, or expected an out-of-memory or hang, now sees `NotJsonRpc`. Ordinary frames read as before. Check `McpTestFailure` against the installed `.d.ts`.
