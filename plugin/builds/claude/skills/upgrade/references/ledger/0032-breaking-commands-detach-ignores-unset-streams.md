---
id: "0032"
title: "commands: Run.detach ignores unset streams, and a failed start's cause is scrubbed"
kind: breaking
shows: behavioural
applies:
  "@effected/commands": ">=0.31.0"
detect: ["Run\\.detach\\(", "spawnargs", "CommandFailedError", "commandSync"]
exclude: ["*.md"]
closes: ["#1821"]
changesets: ["commands-spawn-cause-and-detach-stdio"]
---

- `Run.detach` sets each of `stdin`, `stdout` and `stderr` the command leaves unset to `"ignore"`, as `Run.detachSettled` does. At each `Run.detach(` call, check the command's streams. An `"ignore"` you set only to stop the child blocking can go. Set `stdin: "pipe"` where the child waits on an open stdin, and `stdout` or `stderr` to `"pipe"` where a spawner of your own reads the handle. To keep the child's output, pass the descriptor of an open file.
- A failed start's `cause`, on every `Run` member and on `RunOnce.commandSync`, is a rebuilt error that shows no more of the command than the error's `command` and `args`. It keeps `name`, `message`, `stack`, `code`, `errno`, `syscall` and `path`, and the not-found check answers as before. Remove any read of `spawnargs` or of a nested `cause`, and any comparison of the cause with the error your spawner raised.
- `redact` now also scrubs the error's `command`, on every failure kind. Update a test that expected a shell string there whole.
