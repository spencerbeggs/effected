---
"@effected/github-actions": minor
---

## Breaking Changes

### `PackageManagerInstallerError` is a union

`PackageManagerInstallerError` is now a union of two classes that share the `_tag` `PackageManagerInstallerError`: `PackageManagerIntegrityError` for the integrity reasons, where `artifact` is required, and `PackageManagerInstallFailedError` for every other reason, where `artifact` is never set. The name is a type plus a constructor value, no longer a class. `new PackageManagerInstallerError({...})` still builds the member the `reason` names, `instanceof` still matches either, and `PackageManagerInstallerError.schema` is the schema of the union.

**Migration:** code that extended or subclassed `PackageManagerInstallerError`, or used it as a class type argument, must use one of the two member classes. `Effect.catchTag("PackageManagerInstallerError", ...)` still catches both. Narrow on `reason` to read `artifact` without an `undefined` check.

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

### Spawning a child

* The new `ChildSpawn` module spawns a child the way an action does. `ChildSpawn.options` builds core `ChildProcess` command options with an action's defaults: standard input ignored, output inherited into the step's log, the action's private variables and runner files withheld through `ChildEnv.withhold`, and a forced-kill grace of `ChildSpawn.defaultKillGrace` (five seconds). `ChildSpawn.isolateRunnerFiles(directory)` is a scoped effect that creates empty throwaway files for the runner files a child could write (such as `GITHUB_OUTPUT` and `GITHUB_ENV`) and answers the `set` overlay that points the child at them.

### Test doubles

* `TestActionCacheService` is a loopback cache service for a test that runs the real `ActionCache` against a fake: `make`, `env` and `envFor` for the environment, `httpClient` and `handle` for the transport, `entries` and `calls` to inspect it, and `missNextLookups` to force misses.
* `PackageManagerInstaller.layerTestOnDisk(overrides, { root })` is the installer double with its cache entries written to disk under `root`, for a test that runs what it was handed.
* `ToolInstallerTestEntry.directory` makes a `ToolInstaller` double entry answer a directory the test already made, instead of a path built from the double's root and arch.

## Bug Fixes

* A URL built from the `registry` option is redacted when it becomes the subject of a `PackageManagerInstaller` error.
