---
"@effected/cli": patch
---

## Bug Fixes

* `effected package build` prints the tail of a child's output beneath the `Failed:` line when the build crashed. A `BundlerError`'s message no longer carries a hook replay's output, so the command now shows `failureOutput` from the build result where the message used to. The output is never in the step summary.
