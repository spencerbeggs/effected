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

### `ToolInstallerShape` gains `remove` and `place`

A hand-written full implementation of `ToolInstallerShape` must add `remove(tool, version)` and `place(entry, target)`.

### Provisioning answers more, and the provisioning members are generic

`ProvisionedFile`, the answer of `ToolInstaller.provisionFile` and `provisionArchive`, now also carries `binary` (the binary's full path), `hit` (whether the cache answered without an install) and `replaced` (whether a cached entry failed `verify` and was installed again). It extends the new `ToolEntry` and is generic in the type of `binary`. `provisionFile`, `provisionArchive` and `PackageManagerInstaller.install` are generic in the error and requirements of the new `verify` option, and `provisionArchive` is overloaded: with a `binary` its answer's `binary` is a `string`, and with only `requires` it is `string | undefined`. `ProvisionArchiveOptions.binary` is optional.

**Migration:** a test that compares a provisioning answer with `deepStrictEqual` must add the three fields. Code that typed a variable as `ProvisionArchiveOptions` and read `binary` as a `string` must narrow it first. A test override of one of these members stays a plain function (see "The doubles take plain provisioning overrides" below); its answer must carry `binary` and `hit`.

### The doubles take plain provisioning overrides

`ToolInstaller.makeTest`, `layerTest` and `layerTestOnDisk` now take `ToolInstallerTestOverrides`, and the `PackageManagerInstaller` doubles take `PackageManagerInstallerTestOverrides`. In them `provisionFile`, `provisionArchive` and `install` are plain functions with no type parameters, handed the call's options without `verify`. The double runs the call's `verify` over the answer as the live layer does. A `provisionFile` or `provisionArchive` override answers a `ToolEntry` (`directory`, `binDir`, `binary`, `hit`), and a whole `ProvisionedFile` is accepted too, its `replaced` set by the double. When `verify` fails an answer with `hit: true`, the double evicts through the model's `remove` (or the `remove` override, or nothing) and calls the override again with `reinstall: true`.

```ts
const calls: Array<ProvisionArchiveOptions> = [];
ToolInstaller.layerTest({
  provisionArchive: (options) =>
    Effect.sync(() => {
      calls.push(options);
      return { directory: "/d", binDir: "/d/bin", binary: "/d/bin/node", hit: false };
    }),
});
```

The plain functions have names, `ToolInstallerTestProvisionFile`, `ToolInstallerTestProvisionArchive` and `PackageManagerInstallerTestInstall`, for a helper that returns one.

Each `ToolInstaller` double (`makeTest`, `layerTest`, `recording`, `layerTestOnDisk`) also takes a `Partial<ToolInstallerShape>`, by a second signature, so members typed as the service's own (a stub written against its overloads, a live installer's own member) go through as they are. Such a member is handed the options without `verify` like any override, so it runs none, and the double runs `verify` once over its answer.

**Migration:** nothing for a stub written as a plain function, against the service's overloads, as a live member, or in a `Partial<ToolInstallerShape>`. An object that mixes the two spellings, a plain `provisionFile` beside a service-typed `provisionArchive`, matches neither signature: write both one way. Without `cached`, `PackageManagerInstaller.makeTest`'s `install` override is no longer handed `verify`: the double runs it over the override's answer as a fresh install, and a failure fails the call. An override that read `options.verify` must stop.

### `ToolInstallerError` has a `placeFailed` reason

`ToolInstaller.place` fails with the new reason `placeFailed`, whose `subject` is the target. `PackageManagerInstaller` never raises it.

**Migration:** an exhaustive `switch` on a `ToolInstallerError`'s `reason` must add a `placeFailed` case.

### A runner file named in `share` beats `set`

`ChildSpawn.options` now applies the shared runner files over `set`, so a name in `share` always reaches the child with the step's own value, whatever `set` says for it. Before, a `set` entry for the same name silently replaced the shared value, so the child wrote to a stand-in while the caller believed it shared the step's file. Names other than runner files are still ignored in `share`, so `share` still never re-grants a credential or an input.

**Migration:** to point a child at your own file for one of the runner files, leave that name out of `share`. Use `ChildSpawn.isolated(directory, options)` to make the stand-ins and the options from one `share` list.

### The `ToolInstaller` double installs what it checks

When `ToolInstaller.makeTest` or `layerTestOnDisk` has `cached` entries and a provisioning call misses, the double now records the installed entry, so the next call for that version is a hit. With no `installs` entry declared for it, the entry holds an empty file at each path the call checks (the binary and each `requires` path). `layerTestOnDisk` writes those files under `root`. Before, the install path recorded and wrote nothing.

**Migration:** a test that relied on every call missing must seed a fresh double per call, or call `remove` between calls. Declare an `installs` entry to say what the install leaves.

### An unstubbed test `ActionCache.restore` answers a miss

`ActionCache.makeTest` and `ActionCache.layerTest` no longer die on a `restore` the test did not stub. They answer a cache miss, as a cold cache does. An unstubbed `save` still dies.

## Features

### Installers

* `ToolInstaller.remove(tool, version)` deletes a cached tool version and answers whether an entry was there.
* `reinstall: true` on `ProvisionFileOptions` and `ProvisionArchiveOptions` installs over an entry that is already cached. The new entry is staged and checked first, so a failed reinstall leaves the old one in place.
* `ToolInstaller.show(error)` and `PackageManagerInstaller.show(error)` render an installer error as one log-safe line: the reason, the neutralized subject, and the expected and actual values, never stderr or the cause.
* `requires` on `ToolInstaller.provisionArchive` names files that must be in the extracted entry, each relative to it, checked like the binary (inside the entry, through no link that escapes it) but never made executable. A call names a `binary`, a non-empty `requires`, or both: the types reject a call with neither, and from JavaScript it fails `layoutUnexpected` before anything is downloaded. A cached entry missing a required file is installed over. A missing file fails `layoutUnexpected` with the new `required` field naming it, and `ToolInstaller.show` prints it.
* `verify` on `provisionFile`, `provisionArchive` and `PackageManagerInstaller.install` checks the entry the call answers with, on a cache hit and on a fresh install alike, and the entry's `hit` says which. A hit that fails is removed and installed once more, then checked again, and the answer says `replaced: true`. A fresh install that fails is removed, and the call fails with the error `verify` failed with, typed: the call's error is the installer's error or yours, and its requirements are `verify`'s. With `reinstall: true`, `verify` runs once, on the fresh install. The kit never logs, shows or records in a span what `verify` failed with. A `verify` on `PackageManagerInstaller.install` turns off the ambient answer, so the checked entry is always a tool-cache one, and `CachedPackageManager` has a `replaced` field.
* `ToolInstaller.place(entry, target)` copies a cached entry to a directory of your choosing, keeping modes and copying links as links. It stages the copy beside the target and swaps it in, so the copy never merges with what was there, a link at the target is replaced as a link, and a failed place leaves the old target in place. Only the copy can be interrupted: once the old target is moved aside, the swap runs to its end, so an interruption never leaves the target empty. A process killed between the two renames (not an interruption, which cannot land there) leaves no target and the old copy under its `.place-` name; the next successful `place` of that target puts its copy in and sweeps the old one. A failure is `placeFailed`, which `show` prints with the target.
* `place` names what it makes beside the target `.place-<target's name>-<letters and digits>`. A successful `place` removes every such name for its own target, so a staging directory or an old target left by an earlier failed cleanup goes on the next run. Names for any other target, and every other name, are left alone, and a failed `place` removes nothing.
* A `layoutUnexpected` from `ToolInstaller.provisionArchive` carries the `binary` and `subdirectory` that were looked for, and `ToolInstaller.show` and the error's message name both, so the failure says what was missing.

### Spawning a child

* The new `ChildSpawn` module spawns a child the way an action does. `ChildSpawn.options` builds core `ChildProcess` command options with an action's defaults: standard input ignored, output inherited into the step's log, the action's private variables and runner files withheld through `ChildEnv.withhold`, and a forced-kill grace of `ChildSpawn.defaultKillGrace` (five seconds). `ChildSpawn.isolateRunnerFiles(directory)` is a scoped effect that creates empty throwaway files for the runner files a child could write (such as `GITHUB_OUTPUT` and `GITHUB_ENV`) and answers the `set` overlay that points the child at them.
* `share` on `ChildSpawn.options` and on `ChildSpawn.isolateRunnerFiles(directory, { share })` keeps named runner files shared with the child: the child gets the step's own value, whatever `set` says, and no stand-in is made for it. Only a runner file name is accepted; the new `RunnerFileName` type lists them, and any other name is ignored, so `share` never re-grants a credential or an input.
* `ChildSpawn.isolated(directory, options)` makes the stand-in files and the command options from one `share` list, a scoped effect answering both the `files` it made and the `options` to spawn with. A `set` entry in `options` still wins over a stand-in.
* `prependBasePath` on `ChildEnv.withhold` and `ChildSpawn.options` prepends directories to the child's `PATH` before `set` is applied, so a `PATH` in `set` replaces the prepended one. `prependPath` keeps its order: it is still applied last, after `set`.

### Test doubles

* `TestActionCacheService` is a loopback cache service for a test that runs the real `ActionCache` against a fake: `make`, `env` and `envFor` for the environment, `httpClient` and `handle` for the transport, `entries` and `calls` to inspect it, and `missNextLookups` to force misses.
* `PackageManagerInstaller.layerTestOnDisk(overrides, { root })` is the installer double with its cache entries written to disk under `root`, for a test that runs what it was handed.
* `ToolInstaller.layerTestOnDisk(overrides, { root })` is the tool installer double with each seeded entry's files written under `root`, mode `0o755`, so a test can run the binary it was handed without staging the directory itself. `ToolInstallerTestEntry.files` now also takes each path mapped to its contents.
* `installs` on `ToolInstaller.makeTest` and `layerTestOnDisk`, and on `PackageManagerInstaller.makeTest` and `layerTestOnDisk`, says what an install leaves, in the same shape as a `cached` entry: a missed call installs it, the double records it, and the on-disk doubles write its files (with the shims, for a package manager). A declared install that lacks a file the call checks fails `layoutUnexpected` and records nothing. The doubles model `verify`, `requires` and `place` as the live layer does: a failing hit is removed through `remove` and installed again. With no on-disk root, `ToolInstaller.makeTest`'s `place` succeeds for an entry the double holds and fails `placeFailed` otherwise.
* `ToolInstallerTestEntry.directory` makes a `ToolInstaller` double entry answer a directory the test already made, instead of a path built from the double's root and arch.
* `ToolInstaller.recording(overrides, options)` is the `makeTest` double, cache model on, that records its `place` calls. It answers the `layer`, `calls()`, every `place` call in order as a `ToolInstallerPlaceCall` with its `entry`, `target` and `exit`, with no model check (a refused call, a call a `place` override answered for an entry staged outside any model, and an interrupted one are all there), and `placements()`, each successful place of an entry the model holds as a `ToolInstallerPlacement` with the entry's `tool`, `version`, `entry` and `target`. To see the copied files, place over `layerTestOnDisk`.

## Bug Fixes

* A URL built from the `registry` option is redacted when it becomes the subject of a `PackageManagerInstaller` error.
* A `PackageManagerInstaller` integrity failure for the manager's own artifact (`artifact: "package"`) names the redacted address it was downloaded from as its `subject`, as a native-binary failure already did, instead of the downloaded file's temporary path.
* An `extractFailed` from `ToolInstaller.provisionArchive` or `PackageManagerInstaller.install` names the redacted address the archive was downloaded from as its `subject`, and `show` prints it, instead of the archive's temporary path. A direct `extractTar` or `extractZip` call still names the archive path it was given.
* A `cacheFailed` from `ToolInstaller.provisionFile` or `provisionArchive` whose chmod failed names the tool, and one from `PackageManagerInstaller.install` while writing a shim, the integrity record or the native binary names the file at the path it was to have in the tool cache, instead of a temporary path.
* `ChildSpawn.isolateRunnerFiles` no longer fails or dies when its throwaway directory cannot be removed as the scope closes, for example after a child removed its write permission. The failed removal is logged at `Debug` and the caller's own result stands.
