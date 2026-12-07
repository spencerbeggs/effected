---
"@effected/bundler": minor
---

## Features

### An action build reports what it checked

- `BundleResult.importCheck` says what each entry's load check found: `passed`, `failed`, `skipped` (turned off by `build.importCheck` or the worker's own `importCheck`) or `incomplete` (it stopped at an external that is not installed). The `ImportCheckOutcome` schema is exported.
- `ActionBuildResult` carries `validated` (whether validation and the size check ran, which an empty, valid `validation` cannot say), `strict`, the resolved `config` and `files`, every file the bundle step wrote as `dist/<path>`.
- `ActionProgress`'s `Entries` event names the entries whose load check will run (`importChecked`), and each `EntryDone` carries its `importCheck` outcome.

Every new field is optional, so a result written before them still decodes.

### Exports the declaration pass typed `any` are reported

The declaration pass writes `any`, with no diagnostic, for an export whose inferred type it cannot name: a type from a dependency the package does not import, or a sibling's unexported return type. The meta pass now finds each such export in the per-module declarations and follows the declaration map back to the source. An export the source annotates `any`, or asserts `as any`, is left alone. Any other is reported as `inferred-any-export`, naming the export and its source file and line.

Locally it is a warning tagged `ciFatal`. Under CI it is an error and the build fails, as with `ae-forgotten-export`. Give the export an explicit type to fix it, or add a `suppressWarnings` rule with `messageId = "inferred-any-export"` to keep a deliberate one.
