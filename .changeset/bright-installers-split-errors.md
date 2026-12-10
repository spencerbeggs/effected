---
"@effected/github-actions": minor
---

## Breaking Changes

### `PackageManagerInstallerError` is a union

`PackageManagerInstallerError` is now a union of two classes that share the `_tag` `PackageManagerInstallerError`: `PackageManagerIntegrityError` for the integrity reasons, where `artifact` is required, and `PackageManagerInstallFailedError` for every other reason, where `artifact` is never set. The name is a type plus a constructor value, no longer a class. `new PackageManagerInstallerError({...})` still builds the member the `reason` names, `instanceof` still matches either, and `PackageManagerInstallerError.schema` is the schema of the union.

**Migration:** code that extended or subclassed `PackageManagerInstallerError`, or used it as a class type argument, must use one of the two member classes. `Effect.catchTag("PackageManagerInstallerError", ...)` still catches both. Narrow on `reason` to read `artifact` without an `undefined` check. An exhaustive `switch` on `reason` whose `default` ends `return error.reason satisfies never` no longer compiles, because the union narrows `error` itself to `never` there: write `error satisfies never` instead.

### `ChildEnv.pathKeyOf` takes the platform

`ChildEnv.pathKeyOf(base, platform)` now needs the platform the child runs on. On `win32` it matches `PATH` in any casing, as before. Everywhere else it answers exactly `PATH`, so a `Path` or `path` key in a POSIX base is no longer taken for the child's `PATH`, and `ChildEnv.withhold`'s `prependPath` writes to `PATH`.

**Migration:** pass the platform as the second argument, normally `process.platform` or the `platform` you gave `ChildEnv.withhold`.

### `ToolInstallerShape` gains `remove`

A hand-written full implementation of `ToolInstallerShape` must add `remove(tool, version)`.

### An unstubbed test `ActionCache.restore` answers a miss

`ActionCache.makeTest` and `ActionCache.layerTest` no longer die on a `restore` the test did not stub. They answer a cache miss, as a cold cache does. An unstubbed `save` still dies.

## Features

### Installers

* `ToolInstaller.remove(tool, version)` deletes a cached tool version and answers whether an entry was there.
* `reinstall: true` on `ProvisionFileOptions` and `ProvisionArchiveOptions` installs over an entry that is already cached. The new entry is staged and checked first, so a failed reinstall leaves the old one in place.
* `ToolInstaller.show(error)` and `PackageManagerInstaller.show(error)` render an installer error as one log-safe line: the reason, the neutralized subject, and the expected and actual values, never stderr or the cause.
* A `layoutUnexpected` from `ToolInstaller.provisionArchive` carries the `binary` and `subdirectory` that were looked for, and `ToolInstaller.show` and the error's message name both, so the failure says what was missing.

### Spawning a child

* The new `ChildSpawn` module spawns a child the way an action does. `ChildSpawn.options` builds core `ChildProcess` command options with an action's defaults: standard input ignored, output inherited into the step's log, the action's private variables and runner files withheld through `ChildEnv.withhold`, and a forced-kill grace of `ChildSpawn.defaultKillGrace` (five seconds). `ChildSpawn.isolateRunnerFiles(directory)` is a scoped effect that creates empty throwaway files for the runner files a child could write (such as `GITHUB_OUTPUT` and `GITHUB_ENV`) and answers the `set` overlay that points the child at them.
* `share` on `ChildSpawn.options` and on `ChildSpawn.isolateRunnerFiles(directory, { share })` keeps named runner files shared with the child: the child gets the step's own value, and no stand-in is made for it. Only a runner file name is accepted; the new `RunnerFileName` type lists them, and any other name is ignored, so `share` never re-grants a credential or an input.
* `prependBasePath` on `ChildEnv.withhold` and `ChildSpawn.options` prepends directories to the child's `PATH` before `set` is applied, so a `PATH` in `set` replaces the prepended one. `prependPath` keeps its order: it is still applied last, after `set`.

### Test doubles

* `TestActionCacheService` is a loopback cache service for a test that runs the real `ActionCache` against a fake: `make`, `env` and `envFor` for the environment, `httpClient` and `handle` for the transport, `entries` and `calls` to inspect it, and `missNextLookups` to force misses.
* `PackageManagerInstaller.layerTestOnDisk(overrides, { root })` is the installer double with its cache entries written to disk under `root`, for a test that runs what it was handed.
* `ToolInstaller.layerTestOnDisk(overrides, { root })` is the tool installer double with each seeded entry's files written under `root`, mode `0o755`, so a test can run the binary it was handed without staging the directory itself. `ToolInstallerTestEntry.files` now also takes each path mapped to its contents.
* `ToolInstallerTestEntry.directory` makes a `ToolInstaller` double entry answer a directory the test already made, instead of a path built from the double's root and arch.

## Bug Fixes

* A URL built from the `registry` option is redacted when it becomes the subject of a `PackageManagerInstaller` error.
* A `PackageManagerInstaller` integrity failure for the manager's own artifact (`artifact: "package"`) names the redacted address it was downloaded from as its `subject`, as a native-binary failure already did, instead of the downloaded file's temporary path.
* An `extractFailed` from `ToolInstaller.provisionArchive` or `PackageManagerInstaller.install` names the redacted address the archive was downloaded from as its `subject`, and `show` prints it, instead of the archive's temporary path. A direct `extractTar` or `extractZip` call still names the archive path it was given.
* A `cacheFailed` from `ToolInstaller.provisionFile` or `provisionArchive` whose chmod failed names the tool, and one from `PackageManagerInstaller.install` while writing a shim, the integrity record or the native binary names the file at the path it was to have in the tool cache, instead of a temporary path.
* `ChildSpawn.isolateRunnerFiles` no longer fails or dies when its throwaway directory cannot be removed as the scope closes, for example after a child removed its write permission. The failed removal is logged at `Debug` and the caller's own result stands.
