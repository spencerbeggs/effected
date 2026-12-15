---
id: "0108"
title: "github-actions: provisionBuild takes verify, accepts a call naming no binary or requires, answers ProvisionedFile with replaced, and VerifyInconclusive keeps an entry a check could not judge"
kind: adopt
shows: none
applies:
  "@effected/github-actions": ">=0.46.0"
detect: ["provisionBuild\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["keen-builds-verify-clean"]
closes: []
---

`ToolInstaller.provisionBuild` in `@effected/github-actions` gains the verification the other provisioning members already had. Nothing breaks if you adopt none of it.

- **`verify`** checks the entry before it is answered, on a hit and on a fresh build. A hit that fails it is evicted and built once more, then checked again; a fresh build that fails it fails the call with `verify`'s own typed error after a best-effort eviction, with no second build. Replace a check you run on the answered entry yourself, followed by a `remove` and a second call, with `verify`.
- **A call naming neither `binary` nor `requires`** is now valid. The integrity record alone marks the entry complete, and the answer's `binary` is `undefined`. Drop a placeholder `binary` or `requires` entry named only to satisfy the old rule, and pass your real proof (a test command, a version probe) as `verify`.
- **`VerifyInconclusive`**, a new export, is how a `verify` says it could not run (no scratch directory, no shell): the call fails with it unchanged and the entry is kept, not evicted. Map a could-not-start failure to it, as against a check that ran and failed. Every provisioning member's `verify` passes it through: `provisionFile`, `provisionArchive`, `provisionBuild` and `PackageManagerInstaller.install`.
- **The answer is `ProvisionedFile`**, which adds `replaced` (`true` when a hit that failed `verify` was evicted and rebuilt) to the `ToolEntry` fields. Read it to report a rebuild.

Check: `ProvisionBuildOptions` gains three type parameters after `E` and `R` (the binary, then `verify`'s error and requirements), so a type that spells its arguments out by hand needs a second look. A complete hand-written `ToolInstaller` implementation whose `provisionBuild` answers a bare `ToolEntry` must now answer `ProvisionedFile`; one that answers `Effect.die` is unaffected.

Check each shape against the installed `.d.ts`.
