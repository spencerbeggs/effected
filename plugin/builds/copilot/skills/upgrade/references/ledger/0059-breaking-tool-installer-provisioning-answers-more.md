---
id: "0059"
title: "github-actions: ProvisionedFile and CachedPackageManager gain hit, replaced and binary, the provisioning members are generic, and provisionArchive's binary is optional"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["ProvisionedFile", "Provision(File|Archive)Options", "directory: [^,]+, binDir", "(provisionFile|provisionArchive): ", "PackageManagerInstaller\\.(makeTest|layerTest)\\(\\{"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
---

`ToolInstaller.provisionFile`, `ToolInstaller.provisionArchive` and `PackageManagerInstaller.install` in `@effected/github-actions` take a `verify` option and answer more, and `provisionArchive` takes `requires`:

- **`ProvisionedFile`** now also carries `binary` (the binary's full path), `hit` (whether the cache answered without an install) and `replaced` (whether a cached entry failed `verify` and was installed again). It extends the new `ToolEntry` and is generic in the type of `binary`.
- **`CachedPackageManager`** gains `replaced`, which defaults to `false` in `make` and when a record without it is decoded.
- **`provisionFile`, `provisionArchive` and `install` are generic** in the error and requirements of `verify` (`ProvisionFileOptions<E, R>`, `ProvisionArchiveOptions<E, R, Binary>`), so a call's error is `ToolInstallerError | E` (`PackageManagerInstallerError | E` for `install`).
- **`provisionArchive` is overloaded and its `binary` is optional**: with a `binary` the answer's `binary` is a `string`; with only a non-empty `requires` it is `string | undefined`. `ProvisionArchiveOptions.binary` is `string | undefined`.

Check each match:

- **A test double or stub that builds a `ProvisionedFile` literal** (`{ directory, binDir }`, typed as the answer or returned from a stub of `provisionFile` or `provisionArchive`) stops compiling until it carries `binary`, `hit` and `replaced`. Keep one place that begins the answer (a helper that spreads it) so a field the kit adds later is added once. A stub of `install` returning a plain object must carry `replaced`, or build the answer with `CachedPackageManager.make`.
- **A stub passed as an override** (`ToolInstaller.layerTest({ provisionFile: ... })`, `PackageManagerInstaller.layerTest({ install: ... })`) must be generic, or typed through the member it replaces (`ToolInstallerShape["provisionFile"]`), or it no longer matches the member's type. A stub that records its options types them as `ProvisionFileOptions<unknown, unknown>` or `ProvisionArchiveOptions<unknown, unknown>`.
- **A test that compares a provisioning answer with `deepStrictEqual`** adds the three fields, and one that compares a `CachedPackageManager` adds `replaced: false`.
- **Code that typed a variable as `ProvisionArchiveOptions` and reads `binary` as a `string`** narrows it first.

Check each shape against the installed `.d.ts`.
