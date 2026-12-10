---
id: "0058"
title: "commands: each Run member declares only the failure kinds it can raise, so an arm for another kind does not compile and a default arm ends error satisfies never"
kind: breaking
shows: typed
applies:
  "@effected/commands": ">=0.27.0"
detect: ["\\.kind satisfies never", "case [\"'`](nonZero|notJson|schema|tooLarge)[\"'`]:", "\\.kind (===|!==) [\"'`](nonZero|notJson|schema|tooLarge)[\"'`]", "catchTag\\([\"'`]Command(Failed|Output)Error[\"'`]"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["steady-children-stop-on-time"]
---

The error channel of each `Run` member in `@effected/commands` is now a named union that lists exactly the kinds the member can raise, where every member but `Run.succeeds` declared `CommandFailedError | CommandOutputError` (and `Run.stream` and `Run.detach` `CommandFailedError`). The values are the same `CommandFailedError` and `CommandOutputError` instances, so `catchTag`, `instanceof` and every field work as before and no runtime behaviour moved.

| Member | Declared failure | `CommandFailedError` kinds | `CommandOutputError` kinds |
| --- | --- | --- | --- |
| `collect`, `collectTee`, `exitCode` | `RunCollectError` | `spawn`, `signaled`, `timeout` | `tooLarge` |
| `text`, `lines`, `bytes` | `RunTextError` | all four | `tooLarge` |
| `json` | `RunJsonError` | all four | all three |
| `jsonLine` | `RunJsonLineError` | `spawn`, `signaled`, `timeout` | all three |
| `stream`, `detach` | `RunSpawnError` | `spawn` | none |

Each is a union with one member per kind (`CommandFailedErrorOf<K>` and `CommandOutputErrorOf<K>` name one narrowed to the kinds in `K`), and the static factories narrow the same way: `CommandFailedError.nonZero` answers `CommandFailedErrorOf<"nonZero">`, and likewise `spawn`, `signaled` and `timedOut`. What stops compiling is code that handles the error where its static type is one of the narrowed unions, such as the error a `catchTag("CommandFailedError", ...)` handler receives from a `Run` member:

- **An arm or a comparison for a kind the member cannot raise** (`case "nonZero":` or `error.kind === "nonZero"` after `Run.collect`, `"notJson"` and `"schema"` after anything but `Run.json` and `Run.jsonLine`) fails with TS2678 or TS2367. Delete the arm; a non-zero exit is a result for `collect`, `collectTee`, `exitCode` and `jsonLine`.
- **A `default` arm ending `error.kind satisfies never`** fails with TS2339, because the error is already `never` there. Write `error satisfies never`.
- **A hand-built `CommandFailedError` returned where a declared member failure is expected** (a hand-written stand-in for a `Run` member, `Effect.fail(new CommandFailedError(...))` into a channel typed `RunCollectError`) is wider than the union. Build it with `CommandFailedError.spawn`, `signaled`, `timedOut` or `nonZero`, which answer the narrowed type, or type the channel with the whole class.

A function whose parameter is typed `CommandFailedError` or `CommandOutputError`, and a channel typed `CommandFailedError | CommandOutputError`, still accept every narrowed value, and a `switch` over such a parameter keeps its arms and its `error.kind satisfies never`. Hits of that kind are not this. The aliases are exported so a mapping function can be typed against exactly what it handles.

Check each shape against the installed `.d.ts`.
