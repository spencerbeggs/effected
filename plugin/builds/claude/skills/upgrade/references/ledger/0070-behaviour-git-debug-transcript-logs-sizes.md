---
id: "0070"
title: "git: the Debug transcript Git logs for each invocation states each stream's size, never its text"
kind: behaviour
shows: behavioural
applies:
  "@effected/git": ">=0.47.0"
detect: ["MinimumLogLevel.*Debug", "[\"'`](stdout|stderr):[\"'`]"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["quiet-messages-drop-child-output"]
closes: [1678]
---

The `Debug` log line `Git` in `@effected/git` writes for each invocation now states each non-empty stream as `<n bytes, m lines>` (a bytes read's stdout as `<n bytes>`, as before) and never logs the text. It used to log stdout and stderr redacted and truncated. Core writes a log line emitted inside a span to that span as an event, so the text reached the trace that the span's exit now keeps it out of. The redacted argv, the exit code and the annotations are unchanged.

Check each match:

- **A program or a test that reads git's output from the Debug transcript** (a capturing logger at `MinimumLogLevel` `Debug`, an assertion that a log line contains `stdout:` or `stderr:` followed by text) reads the output from the call's result or from the error's `stderr`, `detail` or `messageWithOutput()` instead.
- **A test that asserted the redacted text in the transcript** asserts on the size line (`stderr: <37 bytes, 1 line>`) or drops the assertion.
- **A hit that raises the log level for any other reason** is not this.

Check each shape against the installed `.d.ts`.
