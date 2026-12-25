---
id: "0036"
title: "commands: a failed start's error from runBounded, nodeSpawnSync and nodeRunSync shows no argument"
kind: breaking
shows: behavioural
applies:
  "@effected/commands": ">=0.31.0"
detect: ["runBounded\\(", "nodeSpawnSync", "nodeRunSync", "spawnargs"]
exclude: ["*.md"]
closes: ["#1830"]
changesets: ["commands-sync-spawn-errors-hide-arguments"]
---

- When the command does not start, the error from `runBounded` (`SpawnFailed`), `nodeSpawnSync` and `nodeRunSync` no longer holds the command's arguments. `spawnargs` is gone, and an argument Node quoted in the message or stack is cut. Remove any read of `spawnargs`, and any assertion on an argument inside the error's text.
- On `nodeSpawnSync` and `nodeRunSync` the `error` is a copy whose class is `Error`. It keeps `name`, `code`, `errno`, `syscall`, `path` and the stack. Replace an `instanceof TypeError` or similar class test on it with a test of `name` or `code`.
- `nodeSpawnSync` reports an argument Node refuses (one holding a NUL byte) through `error`, where it threw. Remove a `try` written around the call for that case, and read `error`. On a failed start its `stdout` is `""`.
- A tool-discovery probe built with `makeToolDiscoverySync` is unaffected.
