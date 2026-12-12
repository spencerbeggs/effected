---
"@effected/lsp": minor
---

## Breaking Changes

### `LspTestFailure.message` no longer carries what the server wrote

For every `reason`, `StreamEnded`, `InvalidFrame`, `NotJsonRpc` and `TimedOut`, the server's output moves off `message` and onto two new optional fields. A message is what a span, a log line or a test report renders, and a server's stderr can quote paths and file contents.

* `stderr` holds what the server wrote to stderr: all of it when the probe waited for the server to exit, the text so far otherwise. It is absent when the server wrote nothing.
* `stdout` holds the stdout bytes the failure is about: the start of the offending frame for `InvalidFrame` or a `StreamEnded` that ended inside a frame, and the body for `NotJsonRpc`.
* The message names the step, the exit code or the frame rule and byte offset, without the output.
* `messageWithOutput()` renders the message followed by the last 2000 characters of `stderr`, or of `stdout` when stderr is blank, for a test report or a log line you choose to put the output in.

**Migration:** a test that matched the server's stderr or the frame excerpt in `failure.message` must read `failure.stderr` or `failure.stdout`, or match on `failure.messageWithOutput()`.

## Features

* The `effected.lsp.LspProbe.initialize` span ends with a stand-in: an empty token for the result, and an `LspTestFailure` without `stderr` and `stdout` for a failure. The caller still receives the whole result and the whole failure.
