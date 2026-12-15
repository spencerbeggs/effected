---
id: "0079"
title: "kit, mcp-kit: choose when an injected crash lands with injectCrash at \"signal\" (SIGUSR2), instead of racing the connected timer with a sleep"
kind: adopt
shows: none
applies:
  "@effected/kit": ">=0.23.0"
  "@effected/mcp-kit": ">=0.24.0"
detect: ["parseInjectCrash\\(", "connected:(uncaughtException|unhandledRejection)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["keen-guards-crash-on-signal", "keen-mcp-guards-crash-on-signal"]
closes: [1615]
---

`ProcessGuard.run` in `@effected/kit` and `McpGuard.run` in `@effected/mcp-kit` accept `injectCrash` with `at: "signal"` beside `"load"` and `"connected"`. The guard installs a `SIGUSR2` listener before it calls `load`, so a test can send the signal any time after its handshake. It raises the injected crash synchronously each time the process receives the signal. The test picks the moment, such as after a request whose span has ended. `parseInjectCrash` reads it from `signal:<kind>`, for example `signal:uncaughtException`, so a launcher that passes an environment variable through needs no change. Nothing breaks if you adopt none of it.

- **A crash the policy exits on after connect** then runs the before-exit flush end to end (`useBeforeExit` for `ProcessGuard`, `McpGuardedServer.beforeExit` for `McpGuard`), which is how a test shows a guard exit flushing a serving server's telemetry. One the policy only logs leaves the server serving for the next signal.
- **Send it** with `McpProcess.kill("SIGUSR2")` for a crash the policy exits on, or `process.kill(pid, "SIGUSR2")` with `McpProcess.pid` or `LspProcess.pid`.
- **POSIX only**: Windows has no `SIGUSR2`, so skip such a test there.

Where a test injects at `connected:<kind>` and then sleeps or polls so the crash lands after some request, inject at `signal:<kind>` and send the signal when the request is done.

Check each shape against the installed `.d.ts`.
