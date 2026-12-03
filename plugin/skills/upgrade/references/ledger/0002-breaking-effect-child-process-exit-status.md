---
id: "0002"
title: "effect: a ChildProcessSpawner handle must provide exitStatus"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.0"
detect: ["ChildProcessSpawner\\.makeHandle"]
changesets: ["effect-4-2-commands"]
---

`ChildProcessSpawner.makeHandle` now requires `exitStatus`, an effect yielding the structured `ExitStatus` (`{ _tag: "Exited", code }` or `{ _tag: "Signaled", signal }`) beside `exitCode`. Every hand-built handle in a test double or a custom spawner fails to compile until it has one.

- Find each `ChildProcessSpawner.makeHandle({ ... })` and add `exitStatus`. For a scripted double, derive it from the same exit code so the two cannot disagree: `exitStatus: Effect.map(exitCode, (code) => ({ _tag: "Exited" as const, code }))`.
- Where the double only scripts output and an exit code, use `@effected/commands`' `ScriptedSpawner` instead of a hand-built handle: its handles carry `exitStatus` already.
- Code that must tell a signal from an exit code can now read `exitStatus` rather than guess from `exitCode`.
- `stdin`, `stdout`, `stderr` and `additionalFds` also accept a numeric file descriptor.

Check `ExitStatus` and the handle's members against the installed `effect/process` `.d.ts`.
