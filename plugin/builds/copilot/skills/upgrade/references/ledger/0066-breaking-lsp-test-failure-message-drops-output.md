---
id: "0066"
title: "lsp: LspTestFailure.message no longer carries what the server wrote; the output moves to new stderr and stdout fields and messageWithOutput renders it"
kind: breaking
shows: behavioural
applies:
  "@effected/lsp": ">=0.14.0"
detect: ["LspTestFailure", "LspProbe\\.initialize\\(", "LspProcess\\.spawn\\(", "ErrorText\\.(describe|of)\\(", "Fmt\\.(describe|errorText)\\(", "Cause\\.squash", "[(,][[:space:]]*[A-Za-z_]+\\??[[:space:]]*:[[:space:]]*\\{[[:space:]]*(readonly[[:space:]]+)?message\\??[[:space:]]*:[[:space:]]*string"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-lsp-failures-keep-server-output"]
closes: [1678]
---

`LspTestFailure` in `@effected/lsp/testing`, the failure of `LspProbe.initialize` and of the `LspProcess` readers, no longer puts the server's output in `message`, for every `reason` (`StreamEnded`, `InvalidFrame`, `NotJsonRpc`, `TimedOut`). A message is what a span, a log line or a test report renders, and a server's stderr can quote paths and file contents.

- **`stderr`** (new, optional) holds what the server wrote to stderr: all of it when the probe waited for the server to exit, the text so far otherwise. It is absent when the server wrote nothing.
- **`stdout`** (new, optional) holds the stdout bytes the failure is about: the start of the offending frame for `InvalidFrame` or a `StreamEnded` that ended inside a frame, and the body for `NotJsonRpc`.
- **`message`** names the step, the exit code or the frame rule and byte offset, without the output.
- **`messageWithOutput()`** renders the message followed by the last 2000 characters of `stderr`, or of `stdout` when stderr is blank.

Check each match:

- **A test that matched the server's stderr or the frame excerpt in `failure.message`** (often after `Effect.flip(LspProbe.initialize(...))`) reads `failure.stderr` or `failure.stdout`, or matches on `failure.messageWithOutput()`.
- **A packed-install or e2e test that prints `failure.message` to explain a red run** prints `messageWithOutput()` instead, or it loses the server's stderr.
- **Code that reads `message` off whatever a probe or a reader failed with, without naming `LspTestFailure`.** A mapper typed against a structural `{ message: string }`, a `Cause.squash(cause)` followed by `.message`, and `ErrorText.describe`, `ErrorText.of`, `Fmt.describe` or `Fmt.errorText` at a test's or an edge's error line all read `message`. It now holds no server output. Where that line needs the server's text, call `messageWithOutput()` on a value that offers it. Follow each hit to see whether an `LspTestFailure` reaches it.
- **A hit that only checks `reason` or a successful `response`** is unaffected.

Check each shape against the installed `.d.ts`.
