---
id: "0080"
title: "github-actions: ToolEntry and ProvisionedFile carry a required verified, so an answer literal typed as either, or a stub typed as the service's own provisioning member, must add it"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.44.0"
detect: ["(^|[^A-Za-z])(ToolEntry|ProvisionedFile)([^A-Za-z]|$)", "ToolInstallerShape\\[.provision(File|Archive)", "Partial<ToolInstallerShape>", "binDir[^,]*,.*hit: (true|false)", "^[[:space:]]+hit: (true|false),?[[:space:]]*$"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["tool-hits-check-their-digest"]
---

`ToolEntry` (what a `provisionFile` or `provisionArchive` call's `verify` receives) and `ProvisionedFile` (the call's answer) in `@effected/github-actions` now carry `verified: boolean`. It is `true` when the call gave a `sha256` and the entry was checked against it (a fresh install that hashed to it, or a cache hit whose integrity record holds it), and `false` when the call gave no `sha256`. The new hit rule that goes with it is a separate entry.

Check each match:

- **An object annotated or `satisfies` as `ToolEntry` or `ProvisionedFile`** (a fixture, a helper that builds an answer, an `Array<ToolEntry>` a test fills) stops compiling until it adds `verified`.
- **A stub typed as the service's own member** (`ToolInstallerShape["provisionFile"]`, `ToolInstallerShape["provisionArchive"]`, or a member of an object typed `Partial<ToolInstallerShape>`) must answer `verified` too.
- **A plain override handed to a double** (`ToolInstaller.layerTest({ provisionFile: () => ... })`, `makeTest`, `recording`, `layerTestOnDisk`, or a function typed `ToolInstallerTestProvisionFile` / `ToolInstallerTestProvisionArchive`) still compiles without it. The double then answers `verified: false`, even for a call that gave a `sha256`. An override that stands in for a verified install answers `verified: true` itself; a test that asserts `verified` from such a stub fails otherwise.
- **A test that compares an answer or a `verify` argument with `deepStrictEqual`** against a literal (`{ directory, binDir, binary, hit }`) fails at run time until the literal adds `verified`. The compiler does not see these.

Check each shape against the installed `.d.ts`.
