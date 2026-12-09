---
id: "0019"
title: "github-actions: Action.run interrupts the program on SIGINT and SIGTERM"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["Action\\.run\\(", "process\\.(on|once)\\( *.(SIGINT|SIGTERM)"]
exclude: ["*.md"]
changesets: ["steady-checkout-serves-well"]
closes: []
---

When a job is cancelled the runner signals the action's process. `Action.run` now holds a listener for `SIGINT` and `SIGTERM` while the program runs. The first signal interrupts the program, so every scope it opened closes and its finalizers run, then the run layer is released and the process exits by itself. Before, Node's default disposition killed the process at once and no finalizer ran. Nothing fails to compile; what changes is what a cancelled run does.

Read each entry that calls `Action.run` and check:

- **Finalizers now run on cancellation.** A child spawned through `ChildProcessSpawner` under the program's scope is terminated, a scoped credential cleanup runs, a telemetry flush in the run layer runs. A finalizer that was only ever reached on success or failure is now also reached on a cancel: make sure it is safe there, and short. The runner sends `SIGINT`, then `SIGTERM` about 7.5 seconds later, then kills the process tree about 2.5 seconds after that.
- **The exit code of a cancelled run is `130` (`SIGINT`) or `143` (`SIGTERM`)**, keyed on the first signal, where it was a signal death. An interruption and nothing else logs one plain line and no `::error::` annotation. Update any test or wrapper that reads the exit status of a signalled entry.
- **A pre, main and post entry are treated alike.** A signalled post entry is interrupted too.
- **The repository's own signal handler now shares the signal.** A match on the second pattern is a `process.on("SIGINT" | "SIGTERM")` of your own: decide which one owns the cancellation. Prefer deleting yours and putting the cleanup in a scope. To keep yours and the old behaviour, pass `{ interruptOnSignal: false }`.
- **`Action.run` keeps nothing open.** A test fixture whose program waits on nothing (`Effect.never`) exits before a signal can arrive, because the event loop is empty. Make it wait on a timer or on real I/O.

In a test, signal a real child process and wait on conditions (a marker file, the exit event), never on a duration. Check each shape against the installed `.d.ts`.
