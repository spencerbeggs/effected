---
"@effected/commands": minor
---

## Breaking Changes

### Failed-start errors no longer show the command's arguments

This is a security fix. The errors that `runBounded` (`./node-bounded`), `nodeSpawnSync` and `nodeRunSync` (`./node-sync`) report for a command that cannot start no longer show its arguments: `spawnargs` is gone, and an argument quoted in the message or stack is cut.

On `nodeSpawnSync` and `nodeRunSync` the `error` is now a copy whose class is `Error`. It keeps `name`, `code`, `errno`, `syscall`, `path` and the stack.

`nodeSpawnSync` now reports an argument Node refuses, such as one holding a NUL byte, through `error` where it used to throw. On a failed start it answers `stdout: ""`.

**Migration:** branch on `error.code` or `error.name`, not on `instanceof TypeError`. Stop reading `spawnargs`. If you relied on `nodeSpawnSync` throwing, check `error` instead.
