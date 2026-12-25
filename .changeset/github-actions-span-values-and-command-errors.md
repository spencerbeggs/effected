---
"@effected/github-actions": minor
---

## Breaking Changes

### `Action.run` no longer hands its tracer live values

A tracer installed by the `layer` option of `Action.run` now receives a stripped exit for every span. A success carries no value. A failure carries, in place of each error, a plain record of its name, message, stack trace and `reason` tag, so the request headers of a failed HTTP call no longer reach the tracer.

**Migration:** such a tracer can no longer use `instanceof`, `_tag` or custom fields on a span's error, or read a success value. Read the name, message or `reason` tag instead. A test that passes `SpanCapture.layer` here sees the stripped exits.

## Bug Fixes

- When `ActionLogger.command` cannot start or finish its child, the `PlatformError` now shows no more of the command than the logged `$ ` line: the `display` text when given, otherwise the same command line
- That error's `cause` now holds only the program (or the `display` text) and the errno, without Node's `spawnargs`, `path` or `syscall`. A child ended by a signal has the signal's name in the message
