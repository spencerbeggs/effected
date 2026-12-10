---
id: "0060"
title: "github-actions: ToolInstallerError has a placeFailed reason and a required field on layoutUnexpected"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["case [\"'`](downloadFailed|extractFailed|layoutUnexpected)[\"'`]:", "reason satisfies never"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
---

`ToolInstallerError.reason` in `@effected/github-actions` has a new member, `placeFailed`, raised by `ToolInstaller.place` when it cannot copy an entry to its target; its `subject` is the target. `ToolInstaller.show` prints it. `PackageManagerInstaller` never calls `place`, so `PackageManagerInstallerError` never has it. A `layoutUnexpected` from a `provisionArchive` whose `requires` names a file the archive lacks also carries the new optional `required` field, the path that was missing.

Check each match:

- **An exhaustive `switch` on a `ToolInstallerError`'s `reason`** (a `default` ending `error.reason satisfies never`, or a return type that needs every case) stops compiling until it handles `placeFailed`. A switch with a `default` that does not assert exhaustiveness compiles and sends the new reason to that `default`.
- **A switch over a `PackageManagerInstallerError`'s `reason`** is not this: it never has the new reason. A hit whose `switch` names `integrityMismatch` or `integrityMissing` is that error's.
- **Code that builds its own message from `layoutUnexpected`'s `binary` and `subdirectory`** can read `required` for the missing `requires` path, or call `ToolInstaller.show`, which names it.

Check each shape against the installed `.d.ts`.
