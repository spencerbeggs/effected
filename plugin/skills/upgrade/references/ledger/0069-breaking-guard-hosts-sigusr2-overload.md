---
id: "0069"
title: "kit, mcp-kit: ProcessGuardHost and McpGuardHost gain an on(\"SIGUSR2\") overload, so a hand-typed host double must accept the event"
kind: breaking
shows: typed
applies:
  "@effected/kit": ">=0.23.0"
  "@effected/mcp-kit": ">=0.24.0"
detect: ["ProcessGuardHost", "McpGuardHost"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["keen-guards-crash-on-signal", "keen-mcp-guards-crash-on-signal"]
closes: [1615]
---

`ProcessGuardHost` in `@effected/kit` and `McpGuardHost` in `@effected/mcp-kit` each gain a third `on` overload, `on(event: "SIGUSR2", listener: () => void): unknown`, which `injectCrash` uses when its `at` is `"signal"`. `process` satisfies both as it is, so a guard run on the real process needs no change.

Check each match:

- **A host double typed as one of these interfaces without a cast**, whose `on` narrows `event` to `"uncaughtException" | "unhandledRejection"`, stops compiling (TS2322): widen its `event` parameter to accept `"SIGUSR2"`, or to `string`. A double whose `on` already takes a loose `(event: string, listener) => …` compiles as it is.
- **A double built `{ … } as ProcessGuardHost`** compiles either way. Make its `on` record the `"SIGUSR2"` listener if a test injects at `"signal"`.
- **A hit that only passes `process` or names the type in an option** is unaffected.

Check each shape against the installed `.d.ts`.
