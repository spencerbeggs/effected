---
"@effected/commands": minor
---

## Breaking Changes

### `Run.detach` ignores the streams you leave unset

`Run.detach` now sets each of `stdin`, `stdout` and `stderr` that the command leaves unset to `"ignore"`, not a pipe. Nothing read that pipe, so a child that filled it blocked, and the program could not exit while the child held it open. In a pipeline this applies to the first command's `stdin` and the last one's `stdout` and `stderr`. A stream you set is passed on as it is.

**Migration:** set `"pipe"` explicitly if the child waits on an open `stdin`, or if your own spawner reads the handle.

## Bug Fixes

- A failed start's `cause`, on every `Run` member and on `RunOnce.commandSync`, now shows no more of the command than `command` and `args`: `redact` matches, `Redacted` arguments and the values of secret-looking flags are scrubbed from it
- The `cause` is now a rebuilt copy. Node's `spawnargs` and other extra fields are gone, and the inner error is a plain `Error` that keeps `name`, `message`, `stack`, `code`, `errno`, `syscall` and `path`
- `redact` now also scrubs the error's `command`, for every kind of failure
