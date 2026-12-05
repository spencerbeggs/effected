---
id: "0059"
title: "isConfinementRefusal tells a confineTo refusal apart; AtomicFile callers that publish PlatformError unwrap cause"
kind: adopt
shows: none
applies:
  "@effected/files": ">=0.12.0"
detect:
  - "operation === \"confine\"|module === \"AtomicFile\""
  - "AtomicFile\\.(write|readText)\\("
exclude:
  - "*.md"
closes: [1544]
changesets: ["files-lock-record-confinement"]
---

Consider the predicate where the search finds code that compares a step error's `operation` with `"confine"`, or a `PlatformError`'s `module` with `"AtomicFile"`, to learn that `confineTo` refused a path. Check it against the installed package's `.d.ts`.

- Each of the six step errors (`AtomicFileWriteError`, `AtomicFileReadError`, `AtomicFileCreateError`, `AtomicFileBytesError`, `AtomicFileLockError` and `AtomicFileStepError`) has an `isConfinementRefusal` getter, and `AtomicFile.isConfinementRefusal(error)` answers the same for a bare `PlatformError`, such as the one `AtomicFile.makeParents` fails with or a step error's `cause`.
- `operation === "confine"` is wider than a refusal: it is also the step of a failed call inside the check, so a root that does not exist is `"confine"` with a `NotFound` cause, and the predicate answers `false` for it. Replacing the comparison changes that case; decide which answer each site wants.
- A link at the target of a `create`, or at a lock path, is not a refusal: those fail `AtomicFileExistsError` and `AtomicFileLockConflictError`.

Two notes on the typed errors `AtomicFile.write` and `readText` have failed with since `@effected/files` 0.9.0, for a project that has already made that move:

- Where a function the project publishes must keep `PlatformError` in its error channel, unwrap at each `AtomicFile.write` or `readText` call: `Effect.mapError((error) => error.cause)`, or `Effect.catchTag("AtomicFileWriteError", (error) => Effect.fail(error.cause))` when the call sits in a pipeline with other errors. `cause` is the step's `PlatformError` itself, unchanged, so the channel reads as it did before. The step name is lost by the unwrap, so do it only where the old union is a contract.
- Check every published function that reaches `AtomicFile.write` or `readText` and has no declared return type. Its error channel is inferred, so it compiled unchanged and carries `AtomicFileWriteError` or `AtomicFileReadError` in place of `PlatformError`: the compiler reported nothing, because no annotation disagrees. Read the function's signature in the built `.d.ts`, or the API Extractor report's diff, and then either unwrap as above or accept the new union as a breaking change of the project's own.
