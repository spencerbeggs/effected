---
id: "0079"
title: "@effected/files: AtomicFile.update fails with AtomicFileStepError naming the lock, read or write step instead of a bare PlatformError"
kind: breaking
shows: typed
applies:
  "@effected/files": ">=0.8.0"
detect: ["AtomicFile\\.update", "AtomicFileUpdateError"]
changesets: ["files-atomic-update-step-error"]
---

A filesystem failure inside `AtomicFile.update` is now an `AtomicFileStepError { operation, path, cause }`, where `operation` is `"lock"`, `"read"` or `"write"` and `cause` is the original `PlatformError`, unchanged. `AtomicFileUpdateError` swaps `PlatformError` for it and also gains `AtomicFileLockConflictError` (entry 0080). A confinement refusal is a `cause` with `module: "AtomicFile"`. The transform's own error is never wrapped, even when it is a `PlatformError`.

- Find each `AtomicFile.update` result handled with `catchTag("PlatformError", ...)` or a `catchTags` case for it, and catch `AtomicFileStepError` instead, reading `error.cause.reason._tag` where you read `error.reason._tag`. The compiler flags these, unless your transform can fail with a `PlatformError` of its own, which keeps the tag in the union: check those by hand.
- Find handlers that test `error instanceof PlatformError` or read `.reason` on the update's error. The compiler does not flag an `instanceof` test, which now never matches the update's own failures.
- Use `operation` to tell a lock failure from a read or write one in a message, instead of guessing from the path.
- `AtomicFileUpdateExistingOptions` and `AtomicFileUpdateCreateOptions` name the two option shapes, for options built apart from the call.

Check the error union and the fields against the installed `.d.ts`.
