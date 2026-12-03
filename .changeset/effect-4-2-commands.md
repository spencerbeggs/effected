---
"@effected/commands": minor
---

## Breaking Changes

Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### ScriptedSpawner handles report an exit status

A `ScriptedSpawner` handle now carries `exitStatus`, which core's `ChildProcessSpawner` handle requires: it resolves to an `Exited` status holding the scripted exit code (or never, under `hang: true`), the same code `exitCode` resolves to. A scripted run never ends on a signal.
