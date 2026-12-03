---
"@effected/files": minor
---

## Breaking Changes

`AtomicFile.write` now fails with `AtomicFileWriteError` and `AtomicFile.readText` with `AtomicFileReadError`, in place of a bare `PlatformError` (#1508). Each names the step that failed (`operation`: `"confine"`, `"open"`, `"rename"` and the rest), the target path, and keeps the original `PlatformError` as `cause`. A caller that read `error.reason` reads `error.cause.reason`, and can now tell a missing parent (`open` with `NotFound`) from a refused confinement (`confine`) or a moved temp file (`rename`).

## Features

`AtomicFileStepError` carries an optional `innerOperation` naming the inner read or write step when an `update` failed inside `readText` or `write`.
