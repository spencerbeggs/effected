---
id: "0043"
title: "github-actions: PackageManagerInstallerError is a union of two classes, and an integrity reason requires artifact"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["new PackageManagerInstallerError\\(", "\\.reason satisfies never", "extends PackageManagerInstallerError", "typeof PackageManagerInstallerError", "Schema\\.is\\(PackageManagerInstallerError\\)", "PackageManagerInstallerError\\.(fields|make)"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
closes: [1666]
---

`PackageManagerInstallerError` in `@effected/github-actions` is no longer a class. The name is now a type, the union of two classes that share the `_tag` `PackageManagerInstallerError`, plus a constructor value:

- **`PackageManagerIntegrityError`** carries the integrity reasons (`integrityMismatch`, `integrityUnverifiable`, `integrityMissing`), and its `artifact` (`"package"` or `"native"`) is required.
- **`PackageManagerInstallFailedError`** carries every other reason, and never sets `artifact`.

Check each match:

- **`new PackageManagerInstallerError({ reason: <an integrity reason>, … })` with no `artifact`** stops compiling. Add `artifact: "package"` for the manager's own download (the one a pin's integrity covers) or `"native"` for pnpm's native binary. Test fixtures are the usual place. A construction with any other reason is unchanged: the constructor still builds the member the `reason` names.
- **A class that `extends PackageManagerInstallerError`, or a type written as the class** (`InstanceType<typeof PackageManagerInstallerError>`, a class passed as a type argument) must name one of the two member classes instead. `PackageManagerInstallerError` itself is already the instance type.
- **Schema use of the class** (`Schema.is(PackageManagerInstallerError)`, its `fields`) moves to `PackageManagerInstallerError.schema`, the schema of the union.

- **An exhaustive `switch` on `error.reason` whose `default` ends `return error.reason satisfies never`** stops compiling: the union narrows `error` itself to `never` there, so `error.reason` is not a property of it. Write `return error satisfies never`. A hit on `.reason satisfies never` over another error type is not this; one over an installer error is.

`Effect.catchTag("PackageManagerInstallerError", …)` still catches both members, and `instanceof PackageManagerInstallerError` still matches either. Code that read `artifact` with an `undefined` check after narrowing on `reason` to an integrity reason can drop the check. Check each shape against the installed `.d.ts`.
