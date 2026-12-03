---
id: "0015"
title: "@effected/files: AtomicFile.write and readText fail with typed errors"
kind: breaking
shows: typed
applies:
  "@effected/files": ">=0.9.0"
detect: ["AtomicFile\\.(write|readText)\\("]
closes: [1508]
changesets: ["atomic-file-typed-errors"]
---

`AtomicFile.write` now fails with `AtomicFileWriteError` and `AtomicFile.readText` with `AtomicFileReadError`, no longer a bare `PlatformError`. Each carries `operation` (the step that failed: `confine`, `open`, `write`, `sync`, `rename` and the rest), `path`, and the original `PlatformError` as `cause`.

- Where the project catches `PlatformError` from these calls (`catchTag("PlatformError", …)`, a `PlatformError` in a declared error union), catch the new tag instead.
- Read the platform reason at `error.cause.reason`, no longer `error.reason`.
- Branch on `operation` where the old code guessed from the reason: a missing parent is `open` with a `NotFound` cause, a refused confinement is `confine`, a temp file moved before the rename is `rename`.
- `AtomicFileStepError` from `update` keeps a `PlatformError` cause and gains an optional `innerOperation`.

There is no create-parents option on `write`: create parents with `AtomicFile.makeParents` first. Check the error classes against the installed `@effected/files` `.d.ts`.
