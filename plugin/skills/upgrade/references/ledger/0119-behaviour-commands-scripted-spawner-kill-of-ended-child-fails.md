---
id: "0119"
title: "commands: ScriptedSpawner's kill of a child that has already ended fails with a PlatformError and records no signal in SpawnRecord.kills"
kind: behaviour
shows: behavioural
applies:
  "@effected/commands": ">=0.28.0"
detect: ["\\.kills", "handle\\.kill\\(", "\\.kill\\(\\{"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["brisk-streams-fail-loudly"]
---

`ScriptedSpawner` in `@effected/commands` now answers a `kill` the way the Node backend does. A kill of a child that has already ended fails with a `PlatformError` (reason `Unknown`, method `kill`), changes nothing, and adds nothing to `SpawnRecord.kills`. A child has ended when it does not hang (`hang` unset), or when it hangs and an earlier kill ended it. Before, such a kill succeeded and its signal was listed. `kills` now lists only the signals a running child received, a trapped one included. The compiler does not find this; a test does.

- **Where a test asserts `kills` for a child that had already exited**, expect `[]`, or script `hang: true` when the test means a child still running at the kill.
- **Where code under test calls a handle's `kill` and treats a failure as fatal**, it now fails on an ended child under the double, as it does on a real platform. Read `isRunning` first, or ignore the kill's failure, as the stop paths of `Run` do.

Check the shapes against the installed `.d.ts`.
