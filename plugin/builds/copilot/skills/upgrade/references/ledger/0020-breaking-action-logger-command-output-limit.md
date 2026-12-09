---
id: "0020"
title: "github-actions: ActionLogger.command can fail with CommandOutputLimitError, and collect: false logs without collecting"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["ActionLogger\\.command\\("]
exclude: ["*.md"]
changesets: ["steady-checkout-serves-well"]
closes: []
---

`ActionLogger.command` has overloads. The default form still resolves the exit code with the whole of stdout and stderr, and its error type gained `CommandOutputLimitError`: collecting more than one string can hold from a stream now fails with that typed error, where it was a defect. A call site that annotates the error as exactly `PlatformError`, or matches it exhaustively, stops compiling.

For each match:

- **The caller reads `stdout` or `stderr`** (to classify a failure, to parse a result): keep the default form and handle or widen for `CommandOutputLimitError`. It names the `stream` and the `limit`.
- **The caller only wants the step log**: pass `{ collect: false }`. Every line is still logged and nothing is kept, the call resolves the exit code alone, and its error type is `PlatformError` only. Reading `.stdout` on that result is a type error, which is the point.
- **The command leaves something holding its pipes** (a background process, a daemon): reading continues for `drain` after the command exits, ten seconds unless set. Pass a shorter `drain` rather than waiting the default out. Zero stops at the observed exit and can lose the command's last lines.
- **The command needs a time limit**: wrap the call in `Effect.timeout`. The interruption closes the call's scope, which stops the child's process group.

A child ended by a signal fails the call with `PlatformError`, as before. Check each shape against the installed `.d.ts`.
