---
id: "0059"
title: "github-actions: ProvisionedFile and CachedPackageManager gain hit, replaced and binary, the provisioning members are generic, and provisionArchive's binary is optional"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["ProvisionedFile", "Provision(File|Archive)Options", "directory: [^,]+, binDir", "(provisionFile|provisionArchive): ", "(ToolInstaller|PackageManagerInstaller)\\.(makeTest|layerTest|layerTestOnDisk)\\(\\{", "[[:space:]]install: \\([A-Za-z_]*[,)]"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
---

`ToolInstaller.provisionFile`, `ToolInstaller.provisionArchive` and `PackageManagerInstaller.install` in `@effected/github-actions` take a `verify` option and answer more, and `provisionArchive` takes `requires`:

- **`ProvisionedFile`** now also carries `binary` (the binary's full path), `hit` (whether the cache answered without an install) and `replaced` (whether a cached entry failed `verify` and was installed again). It extends the new `ToolEntry` and is generic in the type of `binary`.
- **`CachedPackageManager`** gains `replaced`, which defaults to `false` in `make` and when a record without it is decoded.
- **`provisionFile`, `provisionArchive` and `install` are generic** in the error and requirements of `verify` (`ProvisionFileOptions<E, R>`, `ProvisionArchiveOptions<E, R, Binary>`), so a call's error is `ToolInstallerError | E` (`PackageManagerInstallerError | E` for `install`).
- **`provisionArchive` is overloaded and its `binary` is optional**: with a `binary` the answer's `binary` is a `string`; with only a non-empty `requires` it is `string | undefined`. `ProvisionArchiveOptions.binary` is `string | undefined`.

Check each match:

- **A test double or stub that builds an answer literal** (`{ directory, binDir }`, typed as the answer or returned from a stub of `provisionFile` or `provisionArchive`) stops compiling until it carries `binary` and `hit`. A stub passed as an override needs no `replaced`: the double sets it. Keep one place that begins the answer (a helper that spreads it) so a field the kit adds later is added once. A stub of `install` returning a plain object must carry `replaced`, or build the answer with `CachedPackageManager.make`. One consumer's move met 22 such sites, all from the answer's new fields.
- **A stub passed as an override** (`ToolInstaller.layerTest({ provisionFile: ... })`, `PackageManagerInstaller.layerTest({ install: ... })`) is a plain function with no type parameters. The double hands it the call's options without `verify` (`Omit<ProvisionFileOptions, "verify">`; a function declared over the whole `ProvisionFileOptions` or `ProvisionArchiveOptions<unknown, unknown>` is accepted too) and takes a `ToolEntry` back, or a whole `ProvisionedFile`. The double runs the call's `verify` over the answer as the live layer does; when it fails a hit, the double evicts the entry through the model's `remove` (the `remove` override, or nothing when there is neither) and calls the override again with `reinstall: true`. A stub that read `options.verify` or ran it itself must stop. Each `ToolInstaller` double also takes a `Partial<ToolInstallerShape>` as it is, by a second signature, so a stub typed as the service's own member (a function returning `ToolInstallerShape["provisionArchive"]` with its overloads), a live installer's member, or a parameter typed `Partial<ToolInstallerShape>` needs no change; it is handed no `verify` either, and the double runs `verify` once. One object that mixes a plain `provisionFile` with a service-typed `provisionArchive` matches neither signature: write both one way. `PackageManagerInstaller`'s `install` override takes the plain function only: wrap a live member, `(pin, options) => live.install(pin, options)`. The plain shapes are named `ToolInstallerTestProvisionFile`, `ToolInstallerTestProvisionArchive` and `PackageManagerInstallerTestInstall`, for a helper that returns one. One consumer's move met 4 such sites, all from the generic members.
- **A test that compares a provisioning answer with `deepStrictEqual`** adds the three fields, and one that compares a `CachedPackageManager` adds `replaced: false`.
- **Code that typed a variable as `ProvisionArchiveOptions` and reads `binary` as a `string`** narrows it first.

Check each shape against the installed `.d.ts`.
