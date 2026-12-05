---
"@effected/commands": minor
---

## Features

* `ScriptedSpawner`'s `ScriptResult` gains `signal`, which scripts a process that a signal ended: `exitStatus` resolves to `Signaled` and `exitCode` fails with a `PlatformError`, as a platform backend reports one

## Maintenance

* The subprocess metric's `exit_class` tag gains `spawn_failed`, counted once for a spawn that produced no process
