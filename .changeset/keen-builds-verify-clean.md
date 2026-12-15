---
"@effected/github-actions": minor
---

## Features

### `provisionBuild` can name nothing to look for

A call that names neither a `binary` nor `requires` is now valid. Its only proof of a built tree is the integrity record, so a hit is an entry holding a well-formed record and nothing more, and the answer's `binary` is `undefined`. A caller whose own check (a test command, a version probe) is the real proof passes it as `verify`. `provisionBuild` has a third overload for this call; the first two still answer a typed `binary`, or `string | undefined` for a call naming only `requires`.

### `provisionBuild` takes `verify`

`verify` checks the entry before it is answered, on a cache hit and on a fresh build.

* A hit that fails it is evicted and built once more, and the fresh entry is checked again. The failed hit is never put back, so a rebuild that fails leaves nothing at the entry's path and the call fails with the rebuild's error.
* A fresh build that fails it fails the call with `verify`'s own typed error, after a best-effort eviction. There is no second build.

### `VerifyInconclusive`

A new export for a `verify` that could not run (no scratch directory, no shell). It fails the call with the error unchanged and keeps the entry, on a hit and on a fresh install alike, instead of evicting an entry the check never judged. Every provisioning member's `verify` passes it through: `provisionFile`, `provisionArchive`, `provisionBuild` and `PackageManagerInstaller.install`.

```ts
verify: (entry) =>
  runCheck(entry.directory).pipe(
    // The check could not start: fail the call, keep the entry.
    Effect.mapError((cause) => new VerifyInconclusive({ cause })),
    // The check ran and failed: the entry is bad, so it is evicted and built again.
    Effect.flatMap((code) => (code === 0 ? Effect.void : Effect.fail(new CheckFailed({ code })))),
  ),
```

### `provisionBuild` answers `ProvisionedFile`

The answer now carries `replaced`, as the other provisioning members' do: `true` when a hit that failed `verify` was evicted and rebuilt. `ProvisionBuildOptions` gains two type parameters for `verify`'s own error and requirements, after the existing ones, so a call that spells out `ProvisionBuildOptions`'s type arguments by hand needs a second look.

### A symbolic link at a `provisionBuild` entry is never a hit

`provisionBuild` never writes a link at `<tool>/<version>/<arch>`, so a link found there is not a tree it built. It is now removed as a link, its target left alone, and the call builds as on a miss (`hit: false`); `verify` never runs on the link's target. Before, a link whose target held a record answered as a hit.

### `layerTestOnDisk` runs `provisionBuild` for real

Its documentation now says what it already did: the double runs the caller's `build` at the entry path on the filesystem it was given, writes the record, and runs `verify` as the live layer does, so a test needs no hand-built live member for a real build on a temporary disk.
