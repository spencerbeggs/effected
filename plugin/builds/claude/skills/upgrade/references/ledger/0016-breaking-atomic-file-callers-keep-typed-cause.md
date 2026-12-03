---
id: "0016"
title: "Kit write errors keep the typed atomic-file error as their cause"
kind: breaking
shows: behavioural
applies:
  "@effected/config-file": ">=0.36.0"
  "@effected/package-json": ">=0.34.0"
  "@effected/schemastore": ">=0.36.0"
  "@effected/templates": ">=0.22.0"
  "@effected/bundler": ">=0.8.0"
  "@effected/engine": ">=0.22.0"
detect: ["(ConfigFileWriteError|PackageJsonWriteError|SchemaFileWriteError|SectionFileError|PersistLocalError|ScaffoldWriteError)"]
closes: [1508]
changesets: ["atomic-file-callers-keep-cause"]
---

`ConfigFileWriteError`, `PackageJsonWriteError`, `SchemaFileWriteError`, `SectionFileError`, `PersistLocalError` and `ScaffoldWriteError` now keep `@effected/files`' `AtomicFileWriteError` (or `AtomicFileReadError`, for a `SectionFileError` on a read) as `cause`, where they held its unwrapped `PlatformError`. The `cause` field is typed loosely enough that the compiler may not flag a stale read, so tests are the gate.

- Replace `error.cause.reason` with `error.cause.cause.reason`, and narrow on the cause's `_tag` before reading it.
- Read the failed step at `error.cause.operation`.
- A parent directory the package creates itself still fails with a bare `PlatformError` as `cause`: handle both shapes where the project writes into a new directory.

Check each error's `cause` type against the installed package's `.d.ts`.
