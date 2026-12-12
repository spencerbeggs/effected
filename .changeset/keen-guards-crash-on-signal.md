---
"@effected/kit": minor
---

## Breaking Changes

### `ProcessGuardHost.on` has a `SIGUSR2` overload

`ProcessGuardHost` gains a third `on` overload, `on(event: "SIGUSR2", listener: () => void): unknown`, which `injectCrash` uses when its `at` is `"signal"`. `process` satisfies it as it is.

**Migration:** a hand-written host double typed as `ProcessGuardHost` must accept the `"SIGUSR2"` event in its `on`. A double that records `(event, listener)` pairs with a loose signature needs no change.

## Features

### `injectCrash` can fire on a signal

`ProcessGuard.run`'s `injectCrash` accepts `at: "signal"` beside `"load"` and `"connected"`. It installs a `SIGUSR2` listener and raises the injected crash synchronously each time the process receives the signal, so a test chooses the moment: after the server has answered a request whose span has ended, say, with `process.kill(pid, "SIGUSR2")`. A crash the policy exits on after connect then runs the `useBeforeExit` flush end to end, and one the policy only logs leaves the server serving for the next signal. POSIX only: Windows has no `SIGUSR2`.

`parseInjectCrash` reads the same value from `signal:<kind>`, for example `signal:uncaughtException`. No other `at` listens for a signal.
