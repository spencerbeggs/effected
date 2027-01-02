# @effected/github-actions

## 0.47.2

### Features

- `ActionCache.literalPath` takes the `Path` service's separator as an optional second argument. Under `"/"` a backslash is kept as part of the name. Under any other separator, or with none, each backslash becomes `/`.

```ts
import { ActionCache } from "@effected/github-actions";

ActionCache.literalPath("/data/a\\b", "/"); // "/data/a\\\\b"
```

### Bug Fixes

- `ActionCache` caches POSIX paths that hold a backslash. Cache versions for paths without one are unchanged [#1862][#1862]

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Documentation

- The `SigstoreSigner` examples in the README and on `ActionsIdentityToken` now provide the `HttpClient` the signer requires [#1878][#1878]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.1 | 0.12.2 |
| @effected/git | dependency | updated | 0.51.1 | 0.51.2 |
| @effected/github | dependency | updated | 0.47.1 | 0.47.2 |
| @effected/github-commands | dependency | updated | 0.11.2 | 0.11.3 |
| @effected/glob | dependency | updated | 0.28.1 | 0.28.2 |
| @effected/http | dependency | updated | 0.1.4 | 0.1.5 |
| @effected/jwt | dependency | updated | 0.14.1 | 0.14.2 |
| @effected/markdown | dependency | updated | 0.46.1 | 0.46.2 |
| @effected/npm | dependency | updated | 0.42.1 | 0.42.2 |
| @effected/sbom | dependency | updated | 0.25.1 | 0.26.0 |
| @effected/semver | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/source | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/templates | dependency | updated | 0.25.1 | 0.25.2 |
| @effected/walker | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/yaml | dependency | updated | 0.36.1 | 0.36.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

[#1878]: https://github.com/effected-dev/effected/pull/1878

## 0.47.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.12.0 | 0.12.1 |
| @effected/git | dependency | updated | 0.51.0 | 0.51.1 |
| @effected/github | dependency | updated | 0.47.0 | 0.47.1 |
| @effected/github-commands | dependency | updated | 0.11.1 | 0.11.2 |
| @effected/glob | dependency | updated | 0.28.0 | 0.28.1 |
| @effected/http | dependency | updated | 0.1.3 | 0.1.4 |
| @effected/jwt | dependency | updated | 0.14.0 | 0.14.1 |
| @effected/markdown | dependency | updated | 0.46.0 | 0.46.1 |
| @effected/npm | dependency | updated | 0.42.0 | 0.42.1 |
| @effected/oidc | dependency | updated | 0.8.0 | 0.8.1 |
| @effected/sbom | dependency | updated | 0.25.0 | 0.25.1 |
| @effected/semver | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/source | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/templates | dependency | updated | 0.25.0 | 0.25.1 |
| @effected/walker | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/yaml | dependency | updated | 0.36.0 | 0.36.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.47.0

### Breaking Changes

- `ActionCache` now builds its entries the way `actions/cache` does, so a sibling `actions/cache` step and the kit see each other's entries.

- **Compression.** It writes zstd where the runner has a `zstd` binary and gzip elsewhere. It always wrote gzip.

- **Version.** The entry version hashes `zstd-without-long` or `gzip`, and `windows-only` on Windows. It always hashed `gzip`, so it changes on every runner with zstd and on every Windows runner. A job without zstd no longer finds an entry saved by a job with it, as with `actions/cache`. The other way round, a job with zstd still finds a gzip entry off Windows, through the second lookup below.

- **Archive layout.** Entries are stored relative to `GITHUB_WORKSPACE` (or the working directory without it) and restore under the current runner's workspace. They were absolute.

- **Existing entries.** Where the version changed, a restore that misses under the new one looks once under the version the kit wrote before. Such a hit is never reported as `exact`, so a caller that saves on a non-exact hit replaces the entry. On a runner without zstd, off Windows, the version is the same: the first lookup finds the old entry, which can be `exact`. A save writes only the new format.

- **Key limits.** More than 10 keys (the key plus its restore keys), a key over 512 characters, or a key holding a comma now fails with the new `ActionCacheError` reason `invalidKey`, before anything is sent. A `CacheKey` with 11 or more segments and the default restore ladder needs `withRestoreDepths`. A `switch` over the error's reasons needs the new case.

- **Paths outside the workspace.** They are stored by their `..` steps from the workspace. Where the workspace is reached through a symbolic link, the steps climb from the link's target, which `actions/cache` does not do, so those paths archive there too. Files inside a linked workspace keep plain relative names, whether a pattern is relative or built from `GITHUB_WORKSPACE`. An entry holding an outside path, saved under a real workspace and restored under a linked one, puts it beside the link's target, as with `actions/cache`.

- **Windows.** Extraction no longer passes `-k`, and any non-zero exit fails. An old entry found by the second lookup is the exception: it is still extracted with `-k`, which keeps files that already exist, and exit code 1 is accepted.

- **Tests.** A test that runs a real `tar` must set `GITHUB_WORKSPACE` to a directory that exists. A test with a scripted spawner sees a `zstd --quiet --version` probe first, and `gtar --version` on macOS. `TestActionCacheService.missNextLookups` counts only a lookup that would have hit, the second lookup of a restore included.

- `ActionLogger` now prints a log entry's cause after its message, as `message: reason`, at every level, in the step transcript and in `ActionLogger.recording()`'s detail. It used to drop the cause. The reason is joined before the line is escaped or neutralized, so an error's text cannot become a workflow command. A test that asserts an exact line for an entry logged with a cause must add the reason [#1839][#1839]

#### `DetachedProcess.spawn` is asynchronous

- `DetachedProcess.spawn` now starts the child through core's Node `ChildProcessSpawner`, so it can no longer be run with `Effect.runSync`. Its type does not change: it still requires no services, and a spawner in your context is not used.

- A failed start still fails `DetachedSpawnFailedError`. Its `cause` is now an `Error` that names the program and the platform's error code, such as `ENOENT`, and holds none of the arguments.

- **Migration:** run it with `Effect.runPromise`, or compose it into the program you already run. Code that read other fields from the error's `cause` must stop.

#### No HTTP client span for the OIDC token request

- `OidcTokenIssuer` turns tracing off around the token request, because that span ended with the token. A dashboard or alert that reads the HTTP client span for this request no longer receives it.

- **Migration:** read the `effected.github_actions.OidcTokenIssuer.token` span, which still times the request.

#### `Action.run` no longer hands its tracer live values

- A tracer installed by the `layer` option of `Action.run` now receives a stripped exit for every span. A success carries no value. A failure carries, in place of each error, a plain record of its name, message, stack trace and `reason` tag, so the request headers of a failed HTTP call no longer reach the tracer.

- **Migration:** such a tracer can no longer use `instanceof`, `_tag` or custom fields on a span's error, or read a success value. Read the name, message or `reason` tag instead. A test that passes `SpanCapture.layer` here sees the stripped exits.

#### Spans end without their success value

- Every span this package opens now ends with no success value. This includes the `effected.github_actions.OidcTokenIssuer.claims` span, which until now ended with the claims on purpose. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Features

- `ActionCacheOptions.crossOsArchive` leaves `windows-only` out of the version, as `actions/cache`'s `enableCrossOsArchive` does

- The Windows command lines follow the `actions/toolkit` source and have not been run on a Windows runner. [#1840][#1840]

#### `restoreKeys` on `ActionCache.save`

- `save` takes the restore keys its matching restore used, as `restore` does: `cache.save(paths, "store-linux-abc", { restoreKeys: ["store-linux-"] })`. They steer the lookup a save now makes before it archives, so a branch whose restore finds its own older entry first still saves the new one under a plain `string` key.

- The option replaces a `CacheKey`'s own ladder whole, and an empty list means none. The entry is always stored under the key itself. The options type is `ActionCacheSaveOptions`; every existing call compiles unchanged.

### Bug Fixes

- **Security:** the `effected.github_actions.OidcTokenIssuer.token` span no longer ends with the raw OIDC token, and no HTTP client span records the request or its response. An application that exported traces was sending the token to its tracing backend [#1819][#1819]
- When `ActionLogger.command` cannot start or finish its child, the `PlatformError` now shows no more of the command than the logged ` $  ` line: the `display` text when given, otherwise the same command line
- That error's `cause` now holds only the program (or the `display` text) and the errno, without Node's `spawnargs`, `path` or `syscall`. A child ended by a signal has the signal's name in the message [#1829][#1829]
- `OidcTokenError`, and the cache and artifact errors, no longer quote a response body that is not JSON. The parse error in their cause chain now reads `invalid JSON` with the position, so a token returned as plain text cannot reach a log or a trace through the error's stack. [#1839][#1839]

### Performance

- `ActionCache.save` looks its key up before it archives the paths, so a key another job already saved answers `"exists"` after one request instead of after packing the whole tree. A failed lookup only means the paths are archived as before, and two jobs that finish at the same moment still both archive
- A `save` with no results backend configured fails `misconfigured` before it archives the paths, not after

### Refactoring

- The `Checkout` error classes and `CheckoutResult` moved into their own modules, so no module imports `Checkout` in a cycle. Every export name, class, `_tag` and declaration is unchanged [#1831][#1831]
- The line cap on `ActionLogger.command` output uses `LineSplitter` from `@effected/source` [#1841][#1841]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/git | dependency | updated | 0.50.1 | 0.51.0 |
| @effected/github | dependency | updated | 0.46.0 | 0.47.0 |
| @effected/github-commands | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/glob | dependency | updated | 0.27.2 | 0.28.0 |
| @effected/http | dependency | updated | 0.1.2 | 0.1.3 |
| @effected/jwt | dependency | updated | 0.13.4 | 0.14.0 |
| @effected/markdown | dependency | updated | 0.45.0 | 0.46.0 |
| @effected/npm | dependency | updated | 0.41.4 | 0.42.0 |
| @effected/oidc | dependency | updated | 0.7.4 | 0.8.0 |
| @effected/sbom | dependency | updated | 0.24.9 | 0.25.0 |
| @effected/semver | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/templates | dependency | updated | 0.24.6 | 0.25.0 |
| @effected/walker | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/yaml | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/source | dependency | added | — | 0.6.0 |
| @effected/telemetry | dependency | added | — | 0.1.0 |

[#1841][#1841]

### Other

- `"exists"` can now name an entry on the default branch, or a pull request's base branch, when a restore of the key would already hit it exactly. A save used to write a second copy on its own branch. Pass `save` the `CacheKey` the restore used, or `restoreKeys` beside a `string` key, so a branch with an older entry of its own still gets the new one
- Every `save` makes one `GetCacheEntryDownloadURL` request first, so a test that asserts `TestActionCacheService`'s `calls()`, or arms `missNextLookups`, sees one lookup more [#1828][#1828]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1819]: https://github.com/spencerbeggs/effected/pull/1819

[#1828]: https://github.com/spencerbeggs/effected/pull/1828

[#1829]: https://github.com/spencerbeggs/effected/pull/1829

[#1831]: https://github.com/spencerbeggs/effected/pull/1831

[#1839]: https://github.com/spencerbeggs/effected/pull/1839

[#1840]: https://github.com/spencerbeggs/effected/pull/1840

[#1841]: https://github.com/spencerbeggs/effected/pull/1841

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.46.11

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.45.0 | 0.46.0 |
| @effected/markdown | dependency | updated | 0.44.0 | 0.45.0 |
| @effected/npm | dependency | updated | 0.41.3 | 0.41.4 |
| @effected/sbom | dependency | updated | 0.24.8 | 0.24.9 |
| @effected/yaml | dependency | updated | 0.34.2 | 0.35.0 |

## 0.46.10

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.44.0 | 0.45.0 |

## 0.46.9

### Bug Fixes

- `tar`, `zip`, `unzip`, `pwsh` and `icacls`, as `Artifact`, `ToolInstaller`, `ActionCache` and `Checkout` start them, no longer receive the action's inputs, saved state, runtime and OIDC tokens or the step's command files. Everything else `ActionEnvironment` holds still reaches them, `PATH`, `ZIPOPT` and `TAR_OPTIONS` included. A variable set on `process.env` after the `ActionEnvironment` layer is built does not reach them. Under `ActionEnvironment.layerTest` they get only the variables given to it, so a test that runs a real archiver from outside the system's default path passes `PATH` [#1797][#1797]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.50.0 | 0.50.1 |
| @effected/github | dependency | updated | 0.43.0 | 0.44.0 |
| @effected/http | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/jwt | dependency | updated | 0.13.3 | 0.13.4 |
| @effected/npm | dependency | updated | 0.41.2 | 0.41.3 |
| @effected/oidc | dependency | updated | 0.7.3 | 0.7.4 |
| @effected/sbom | dependency | updated | 0.24.7 | 0.24.8 |
| @effected/templates | dependency | updated | 0.24.5 | 0.24.6 |
| @effected/walker | dependency | updated | 0.39.0 | 0.40.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1797]: https://github.com/spencerbeggs/effected/pull/1797

## 0.46.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.49.4 | 0.50.0 |
| @effected/github | dependency | updated | 0.42.0 | 0.43.0 |
| @effected/glob | dependency | updated | 0.27.1 | 0.27.2 |
| @effected/markdown | dependency | updated | 0.43.0 | 0.44.0 |
| @effected/npm | dependency | updated | 0.41.1 | 0.41.2 |
| @effected/sbom | dependency | updated | 0.24.6 | 0.24.7 |
| @effected/templates | dependency | updated | 0.24.4 | 0.24.5 |
| @effected/walker | dependency | updated | 0.38.1 | 0.39.0 |

## 0.46.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.49.3 | 0.49.4 |
| @effected/github | dependency | updated | 0.41.0 | 0.42.0 |
| @effected/sbom | dependency | updated | 0.24.5 | 0.24.6 |
| @effected/templates | dependency | updated | 0.24.3 | 0.24.4 |

## 0.46.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.41.0 | 0.41.1 |
| @effected/sbom | dependency | updated | 0.24.4 | 0.24.5 |

## 0.46.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.40.4 | 0.41.0 |
| @effected/sbom | dependency | updated | 0.24.3 | 0.24.4 |

## 0.46.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.49.2 | 0.49.3 |
| @effected/github | dependency | updated | 0.40.1 | 0.41.0 |
| @effected/glob | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/http | dependency | updated | 0.1.0 | 0.1.1 |
| @effected/jwt | dependency | updated | 0.13.2 | 0.13.3 |
| @effected/npm | dependency | updated | 0.40.3 | 0.40.4 |
| @effected/oidc | dependency | updated | 0.7.2 | 0.7.3 |
| @effected/sbom | dependency | updated | 0.24.2 | 0.24.3 |
| @effected/templates | dependency | updated | 0.24.2 | 0.24.3 |
| @effected/walker | dependency | updated | 0.38.0 | 0.38.1 |

## 0.46.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.49.1 | 0.49.2 |
| @effected/markdown | dependency | updated | 0.42.0 | 0.43.0 |
| @effected/npm | dependency | updated | 0.40.2 | 0.40.3 |
| @effected/sbom | dependency | updated | 0.24.1 | 0.24.2 |
| @effected/templates | dependency | updated | 0.24.1 | 0.24.2 |
| @effected/yaml | dependency | updated | 0.34.1 | 0.34.2 |

## 0.46.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.49.0 | 0.49.1 |
| @effected/github | dependency | updated | 0.40.0 | 0.40.1 |
| @effected/markdown | dependency | updated | 0.41.0 | 0.42.0 |

## 0.46.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.48.0 | 0.49.0 |

## 0.46.0

### Features

#### `provisionBuild` can name nothing to look for

- A call that names neither a `binary` nor `requires` is now valid. Its only proof of a built tree is the integrity record, so a hit is an entry holding a well-formed record and nothing more, and the answer's `binary` is `undefined`. A caller whose own check (a test command, a version probe) is the real proof passes it as `verify`. `provisionBuild` has a third overload for this call; the first two still answer a typed `binary`, or `string | undefined` for a call naming only `requires`.

#### `provisionBuild` takes `verify`

- `verify` checks the entry before it is answered, on a cache hit and on a fresh build.

- A hit that fails it is evicted and built once more, and the fresh entry is checked again. The failed hit is never put back, so a rebuild that fails leaves nothing at the entry's path and the call fails with the rebuild's error.

- A fresh build that fails it fails the call with `verify`'s own typed error, after a best-effort eviction. There is no second build.

#### `VerifyInconclusive`

- A new export for a `verify` that could not run (no scratch directory, no shell). It fails the call with the error unchanged and keeps the entry, on a hit and on a fresh install alike, instead of evicting an entry the check never judged. Every provisioning member's `verify` passes it through: `provisionFile`, `provisionArchive`, `provisionBuild` and `PackageManagerInstaller.install`.

```ts
verify: (entry) =>
  runCheck(entry.directory).pipe(
    // The check could not start: fail the call, keep the entry.
    Effect.mapError((cause) => new VerifyInconclusive({ cause })),
    // The check ran and failed: the entry is bad, so it is evicted and built again.
    Effect.flatMap((code) => (code === 0 ? Effect.void : Effect.fail(new CheckFailed({ code })))),
  ),
```

#### `provisionBuild` answers `ProvisionedFile`

- The answer now carries `replaced`, as the other provisioning members' do: `true` when a hit that failed `verify` was evicted and rebuilt. `ProvisionBuildOptions` gains two type parameters for `verify`'s own error and requirements, after the existing ones, so a call that spells out `ProvisionBuildOptions`'s type arguments by hand needs a second look.

#### A symbolic link at a `provisionBuild` entry is never a hit

- `provisionBuild` never writes a link at `<tool>/<version>/<arch>`, so a link found there is not a tree it built. It is now removed as a link, its target left alone, and the call builds as on a miss (`hit: false`); `verify` never runs on the link's target. Before, a link whose target held a record answered as a hit.

#### `layerTestOnDisk` runs `provisionBuild` for real

- Its documentation now says what it already did: the double runs the caller's `build` at the entry path on the filesystem it was given, writes the record, and runs `verify` as the live layer does, so a test needs no hand-built live member for a real build on a temporary disk. [#1727][#1727]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/git | dependency | updated | 0.47.0 | 0.48.0 |
| @effected/github | dependency | updated | 0.39.0 | 0.40.0 |
| @effected/glob | dependency | updated | 0.26.1 | 0.27.0 |
| @effected/jwt | dependency | updated | 0.13.1 | 0.13.2 |
| @effected/markdown | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/npm | dependency | updated | 0.40.1 | 0.40.2 |
| @effected/oidc | dependency | updated | 0.7.1 | 0.7.2 |
| @effected/sbom | dependency | updated | 0.24.0 | 0.24.1 |
| @effected/walker | dependency | updated | 0.37.1 | 0.38.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1727]: https://github.com/spencerbeggs/effected/pull/1727

## 0.45.0

### Breaking Changes

#### `ActionCache.restore` takes `restoreKeys` in an options object

- The third argument is now `ActionCacheRestoreOptions`, where `restoreKeys` sits beside the time bounds. A `CacheKey` still supplies its own ladder, and `restoreKeys` replaces either ladder.

- **Migration:** wrap the array.

```ts
// before
yield* cache.restore(paths, key, ["linux-"]);
// after
yield* cache.restore(paths, key, { restoreKeys: ["linux-"] });
```

#### `TestActionCacheService` scopes entries by ref

- Entries gain a `ref`, the ref of the runtime token the save carried. A restore finds the ref's own entries first and then the default branch's, as the real service does. A token for an unknown ref answers 401. New options `envAt` (the two cache variables with a token scoped to a ref) and `defaultBranch` (default `refs/heads/main`) drive it. A test that saved on one ref and restored on another now sees what the real service would.

#### `ToolInstallerShape` gains `provisionBuild`

- A hand-written `ToolInstaller` implementation no longer type-checks until it adds the member.

### Features

#### Build a tool in place

- `ToolInstaller.provisionBuild` runs your build at the cache entry's final path, so a prefix baked into the output stays true. It checks the binary, writes the integrity record last, answers a hit on the next call, and rolls the entry back, best-effort, when the build fails or is interrupted. A tree with read-only directories (a Go module cache) gets owner write back before removal, and a rollback that still cannot finish logs a warning naming the stranded `.staging-*` path while the call fails with the build's own error. Two concurrent builds of the same tool, version and arch are unsupported. `ProvisionBuildOptions` names the tool, version, `binDir`, `binary` or `requires`, and the `build` effect.

- `ToolInstaller.integrityRecord` and `writeIntegrityRecord` read and write the integrity record for a tool's own layouts

- `ToolInstallerTestEntry.built` lets the test double model a built entry

- `cachePath` now documents that the kit never writes or reads a `.complete` marker

- The downloaded digest is checked as a `Sha256Hex`

- Every other removal of a tool tree (`remove`'s evicted entry, the old entry under a swap, a staging directory, a cross-filesystem `cacheDir` source and `place`'s old target) restores owner write and retries the same way, and one that still fails after the call can no longer fail now logs a warning naming what it left instead of staying silent

#### Cache keys that cannot overflow

- `CacheKey.maxLength` is the longest key the service accepts
- `CacheKey.fromSegments` answers a `Result` instead of throwing
- `CacheKey.rung(depth)` builds one rung of the restore ladder
- `CacheKey.digest` accepts an object and hashes its stable JSON
- `CacheKeyTooLongError` and `CacheKeySegmentError` are new typed errors. `CacheKey.of`, `forBranch` and `withNamespace` now throw these instead of core's generic `Error`, so a `catch` that matched on the message text should match the class

#### Isolated children and HTTP metrics

- `ChildSpawn.isolated` takes `scratchCwd: true` to run the child in a fresh, empty working directory
- The kit's own HTTP clients record `effected.github_actions.http.requests`, `effected.github_actions.http.duration` and `effected.github_actions.http.retries`, built on `@effected/http` [#1716][#1716]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/github | dependency | updated | 0.38.0 | 0.39.0 |
| @effected/jwt | dependency | updated | 0.13.0 | 0.13.1 |
| @effected/markdown | dependency | updated | 0.39.1 | 0.40.0 |
| @effected/npm | dependency | updated | 0.40.0 | 0.40.1 |
| @effected/oidc | dependency | updated | 0.7.0 | 0.7.1 |
| @effected/sbom | dependency | updated | 0.23.3 | 0.24.0 |
| @effected/http | dependency | added | — | 0.1.0 |

[#1716][#1716]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1716]: https://github.com/spencerbeggs/effected/pull/1716

## 0.44.0

### Breaking Changes

#### An error's `message` no longer carries what a tool printed

- `ToolInstallerError`, `ActionCacheError` and `ArtifactError` carry what `tar`, `zip`, `unzip` or PowerShell printed on `stderr`, and `CheckoutDefaultBranchError` carries what git printed on `detail`. None of them is in `message` any more: a message is what every log line, span exporter and report renders, and an archiver's output can name the files it packed.

- `ToolInstallerError`, `ActionCacheError` and `ArtifactError` have a new `messageWithOutput()`: the `message` followed by the last 2000 characters of `stderr`, when it holds text.

- `CheckoutDefaultBranchError.message` names the repository and why, in the kit's own words. For a failed listing of the remote it says that listing failed, with the `access` reading when there is one. `messageWithOutput()` adds the tail of git's text from `detail`; for `noHead` the message already holds everything.

- An `ActionCacheError` with the `archiveFailed` reason renders the kit's own `detail` in its message, which says why the paths could not be resolved (none matched, a `~` with no home directory, an unusable pattern, a directory that could not be read). What `tar` printed is `stderr`.

- **Migration:** code that read the archiver's or git's text from `error.message` must read `error.stderr` (or `error.detail` for `CheckoutDefaultBranchError`) or call `error.messageWithOutput()`. A test that asserted on the old message text must assert on the new one.

#### A `provision*` hit under a `sha256` needs a record of that digest

- `ToolInstaller.provisionFile` and `provisionArchive` used to answer a cache hit without looking at the call's `sha256`, so an entry another call installed with no digest, or with a different one, answered a call that gave one. Now an install that verified a `sha256` records it in `.effected-integrity.json` at the entry's root. This is the same file and shape that `PackageManagerInstaller` writes, so an entry has one record whichever installer wrote it, and a record an earlier release wrote still reads. A call with a `sha256` counts a hit only when that record holds the digest. Any other entry is downloaded again, checked and installed over through the usual stage-then-swap, and a download that fails its check leaves the old entry where it was. A call without a `sha256` answers a hit as before.

- The tool cache on a self-hosted runner holds no records from earlier releases, so the first call with a digest reinstalls each entry once.

- **Migration:** you no longer need to put the digest in the tool name (for example `tool+<sha256>`) to keep one plan's install apart from another's. Install under the plain name and read `verified` from the answer.

#### `ToolEntry` and `ProvisionedFile` carry a required `verified`

- `ToolEntry` (what `verify` receives) and `ProvisionedFile` (the answer) now carry `verified: boolean`. It is `true` when the call gave a `sha256`, through either a fresh install that hashed to it or a hit whose record holds it, and `false` when the call gave none.

- **Migration:** an object you annotate as `ToolEntry` or `ProvisionedFile` must add `verified`, and so must a stub typed as the service's own `provisionFile` or `provisionArchive`. A plain test override (`ToolInstallerTestOverrides`) may leave it out, and the double then answers `false`, even for a call that gave a `sha256`.

### Features

#### Spans end with stand-ins

- The tool, cache, artifact and installer spans no longer end holding a child's output. `ToolInstaller`'s `extractTar`, `extractZip` and `provisionArchive`, `PackageManagerInstaller.install`, `ActionCache.save` and `restore`, and `Artifact.upload` and `download` end with an error that has the same fields except `stderr`, and with an empty token in place of a successful result. The caller still receives the whole value and the whole error.

#### Reporting from inside a step

- `ActionLogger.command` writes the child's lines through `Console`, not Effect's logger, so none becomes an event of the span the call runs in and no other installed logger, such as an OTLP exporter, receives them. Inside a step they are the step's detail; outside one they print to the runner's log. They show when an `Info` line would, so a minimum level above `Info` hides them.
- A `Checkout` step that fails, or recovers from a failure, writes the tail of git's output beneath its red line, scrubbed of the checkout's secrets. A cleanup failure logs the same text beneath its warning.
- The step's red line is scrubbed of the checkout's secrets before it is written, for every failure the step fails with. [#1682][#1682]
- The `ToolInstaller` doubles (`makeTest`, `layerTest`, `recording`, `layerTestOnDisk`) apply the same rule. A seeded `cached` entry's new `sha256` is the digest its record holds. An entry without a `sha256` still hits a call that gives no digest, answering `verified: false`, and is reinstalled through the double's `download` for a call that gives one. An install records the call's digest. A malformed digest fails `integrityUnverifiable` before the double's `download`. `layerTestOnDisk` writes the record file.
- `place` leaves the record in the tool cache: the copy it places carries none.
- A `binary` or `requires` path that names the record at the entry's root fails `layoutUnexpected` before anything downloads.
- `ToolInstaller.integrityRecordName` names the record file, `.effected-integrity.json`, so a caller or a test can find the record without spelling the name itself.
- The record is written at mode `0644` whatever the process umask, by both installers. A record that an umask of `077` hid from the next user of a shared tool cache would turn every later hit into a reinstall. [#1682][#1682]

### Bug Fixes

#### No control character reaches a consumer's bundle as a raw byte

- A control character that the source spells as an escape can come out of a bundler as the raw byte. rolldown writes most C0 controls and DEL in a string literal raw, and from 1.5.0 its minifier writes every control in a template raw, `\0` included. A NUL byte makes git treat a committed bundle, such as a GitHub Action's `dist`, as binary, and a text lint refuses any of them.

- Every control character these packages need is now built at run time with `String.fromCodePoint`: the NUL separators of internal keys and of `git`'s `-z` input, the ESC of SGR colours and OSC 8 links, the record and unit separators of `git log` and `git stash list` output, and DEL and ETX in key handling. The strings they make are the same as before, so every key, cache key, hash input and colour sequence is unchanged. [#1682][#1682]

- `ToolInstaller.provisionArchive` with `format: "tar"` now extracts with `tar xf`, so tar detects the compression from the archive's own bytes. An xz tarball (`.tar.xz`, such as Zig or Node), a bzip2 tarball and an uncompressed one now install, and a gzip tarball still does. Before, GNU tar on a Linux runner failed every tarball that was not gzip with `gzip: stdin: not in gzip format`. bsdtar on macOS and Windows already ignored the `z`.

- GNU tar runs `xz` or `bzip2` to read those formats. A runner without the program fails with `extractFailed`, carrying tar's complaint as its `stderr`.

- `extractTar` is unchanged: its default `flags` stay `xzf`, so a direct call still reads gzip only unless it passes its own flags. [#1682][#1682]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.46.0 | 0.47.0 |
| @effected/glob | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/markdown | dependency | updated | 0.39.0 | 0.39.1 |
| @effected/npm | dependency | updated | 0.39.0 | 0.40.0 |
| @effected/sbom | dependency | updated | 0.23.2 | 0.23.3 |
| @effected/templates | dependency | updated | 0.24.0 | 0.24.1 |
| @effected/walker | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/yaml | dependency | updated | 0.34.0 | 0.34.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1682]: https://github.com/spencerbeggs/effected/pull/1682

## 0.43.0

### Breaking Changes

#### `PackageManagerInstallerError` is a union

- `PackageManagerInstallerError` is now a union of two classes that share the `_tag` `PackageManagerInstallerError`: `PackageManagerIntegrityError` for the integrity reasons, where `artifact` is required, and `PackageManagerInstallFailedError` for every other reason, where `artifact` is never set. The name is a type plus a constructor value, no longer a class. `new PackageManagerInstallerError({...})` still builds the member the `reason` names, `instanceof` still matches either, and `PackageManagerInstallerError.schema` is the schema of the union.

- **Migration:** code that extended or subclassed `PackageManagerInstallerError`, or used it as a class type argument, must use one of the two member classes. `Effect.catchTag("PackageManagerInstallerError", ...)` still catches both. Narrow on `reason` to read `artifact` without an `undefined` check. An exhaustive `switch` on `reason` whose `default` ends `return error.reason satisfies never` no longer compiles, because the union narrows `error` itself to `never` there: write `error satisfies never` instead.

#### `ChildEnv.pathKeyOf` takes the platform

- `ChildEnv.pathKeyOf(base, platform)` now needs the platform the child runs on. On `win32` it matches `PATH` in any casing, as before. Everywhere else it answers exactly `PATH`, so a `Path` or `path` key in a POSIX base is no longer taken for the child's `PATH`, and `ChildEnv.withhold`'s `prependPath` writes to `PATH`.

- **Migration:** pass the platform as the second argument, normally `process.platform` or the `platform` you gave `ChildEnv.withhold`.

#### `ToolInstallerShape` gains `remove` and `place`

- A hand-written full implementation of `ToolInstallerShape` must add `remove(tool, version)` and `place(entry, target)`.

#### Provisioning answers more, and the provisioning members are generic

- `ProvisionedFile`, the answer of `ToolInstaller.provisionFile` and `provisionArchive`, now also carries `binary` (the binary's full path), `hit` (whether the cache answered without an install) and `replaced` (whether a cached entry failed `verify` and was installed again). It extends the new `ToolEntry` and is generic in the type of `binary`. `provisionFile`, `provisionArchive` and `PackageManagerInstaller.install` are generic in the error and requirements of the new `verify` option, and `provisionArchive` is overloaded: with a `binary` its answer's `binary` is a `string`, and with only `requires` it is `string | undefined`. `ProvisionArchiveOptions.binary` is optional.

- **Migration:** a test that compares a provisioning answer with `deepStrictEqual` must add the three fields. Code that typed a variable as `ProvisionArchiveOptions` and read `binary` as a `string` must narrow it first. A test override of one of these members stays a plain function (see "The doubles take plain provisioning overrides" below); its answer must carry `binary` and `hit`.

#### The doubles take plain provisioning overrides

- `ToolInstaller.makeTest`, `layerTest` and `layerTestOnDisk` now take `ToolInstallerTestOverrides`, and the `PackageManagerInstaller` doubles take `PackageManagerInstallerTestOverrides`. In them `provisionFile`, `provisionArchive` and `install` are plain functions with no type parameters, handed the call's options without `verify`. The double runs the call's `verify` over the answer as the live layer does. A `provisionFile` or `provisionArchive` override answers a `ToolEntry` (`directory`, `binDir`, `binary`, `hit`), and a whole `ProvisionedFile` is accepted too, its `replaced` set by the double. When `verify` fails an answer with `hit: true`, the double evicts through the model's `remove` (or the `remove` override, or nothing) and calls the override again with `reinstall: true`.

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

- The plain functions have names, `ToolInstallerTestProvisionFile`, `ToolInstallerTestProvisionArchive` and `PackageManagerInstallerTestInstall`, for a helper that returns one.

- Each `ToolInstaller` double (`makeTest`, `layerTest`, `recording`, `layerTestOnDisk`) also takes a `Partial<ToolInstallerShape>`, by a second signature, so members typed as the service's own (a stub written against its overloads, a live installer's own member) go through as they are. Such a member is handed the options without `verify` like any override, so it runs none, and the double runs `verify` once over its answer.

- **Migration:** nothing for a stub written as a plain function, against the service's overloads, as a live member, or in a `Partial<ToolInstallerShape>`. An object that mixes the two spellings, a plain `provisionFile` beside a service-typed `provisionArchive`, matches neither signature: write both one way. Without `cached`, `PackageManagerInstaller.makeTest`'s `install` override is no longer handed `verify`: the double runs it over the override's answer as a fresh install, and a failure fails the call. An override that read `options.verify` must stop.

#### `ToolInstallerError` has a `placeFailed` reason

- `ToolInstaller.place` fails with the new reason `placeFailed`, whose `subject` is the target. `PackageManagerInstaller` never raises it.

- **Migration:** an exhaustive `switch` on a `ToolInstallerError`'s `reason` must add a `placeFailed` case.

#### A runner file named in `share` beats `set`

- `ChildSpawn.options` now applies the shared runner files over `set`, so a name in `share` always reaches the child with the step's own value, whatever `set` says for it. Before, a `set` entry for the same name silently replaced the shared value, so the child wrote to a stand-in while the caller believed it shared the step's file. Names other than runner files are still ignored in `share`, so `share` still never re-grants a credential or an input.

- **Migration:** to point a child at your own file for one of the runner files, leave that name out of `share`. Use `ChildSpawn.isolated(directory, options)` to make the stand-ins and the options from one `share` list.

#### The `ToolInstaller` double installs what it checks

- When `ToolInstaller.makeTest` or `layerTestOnDisk` has `cached` entries and a provisioning call misses, the double now records the installed entry, so the next call for that version is a hit. With no `installs` entry declared for it, the entry holds an empty file at each path the call checks (the binary and each `requires` path). `layerTestOnDisk` writes those files under `root`. Before, the install path recorded and wrote nothing.

- **Migration:** a test that relied on every call missing must seed a fresh double per call, or call `remove` between calls. Declare an `installs` entry to say what the install leaves.

#### An unstubbed test `ActionCache.restore` answers a miss

- `ActionCache.makeTest` and `ActionCache.layerTest` no longer die on a `restore` the test did not stub. They answer a cache miss, as a cold cache does. An unstubbed `save` still dies.

### Features

#### Installers

- `ToolInstaller.remove(tool, version)` deletes a cached tool version and answers whether an entry was there.
- `reinstall: true` on `ProvisionFileOptions` and `ProvisionArchiveOptions` installs over an entry that is already cached. The new entry is staged and checked first, so a failed reinstall leaves the old one in place.
- `ToolInstaller.show(error)` and `PackageManagerInstaller.show(error)` render an installer error as one log-safe line: the reason, the neutralized subject, and the expected and actual values, never stderr or the cause.
- `requires` on `ToolInstaller.provisionArchive` names files that must be in the extracted entry, each relative to it, checked like the binary (inside the entry, through no link that escapes it) but never made executable. A call names a `binary`, a non-empty `requires`, or both: the types reject a call with neither, and from JavaScript it fails `layoutUnexpected` before anything is downloaded. A cached entry missing a required file is installed over. A missing file fails `layoutUnexpected` with the new `required` field naming it, and `ToolInstaller.show` prints it.
- `verify` on `provisionFile`, `provisionArchive` and `PackageManagerInstaller.install` checks the entry the call answers with, on a cache hit and on a fresh install alike, and the entry's `hit` says which. A hit that fails is removed and installed once more, then checked again, and the answer says `replaced: true`. A fresh install that fails is removed, and the call fails with the error `verify` failed with, typed: the call's error is the installer's error or yours, and its requirements are `verify`'s. With `reinstall: true`, `verify` runs once, on the fresh install. The kit never logs, shows or records in a span what `verify` failed with. A `verify` on `PackageManagerInstaller.install` turns off the ambient answer, so the checked entry is always a tool-cache one, and `CachedPackageManager` has a `replaced` field.
- `ToolInstaller.place(entry, target)` copies a cached entry to a directory of your choosing, keeping modes and copying links as links. It stages the copy beside the target and swaps it in, so the copy never merges with what was there, a link at the target is replaced as a link, and a failed place leaves the old target in place. Only the copy can be interrupted: once the old target is moved aside, the swap runs to its end, so an interruption never leaves the target empty. A process killed between the two renames (not an interruption, which cannot land there) leaves no target and the old copy under its `.place-` name; the next successful `place` of that target puts its copy in and sweeps the old one. A failure is `placeFailed`, which `show` prints with the target.
- `place` names what it makes beside the target `.place-<target's name>-<letters and digits>`. A successful `place` removes every such name for its own target, so a staging directory or an old target left by an earlier failed cleanup goes on the next run. Names for any other target, and every other name, are left alone, and a failed `place` removes nothing.
- A `layoutUnexpected` from `ToolInstaller.provisionArchive` carries the `binary` and `subdirectory` that were looked for, and `ToolInstaller.show` and the error's message name both, so the failure says what was missing.

#### Spawning a child

- The new `ChildSpawn` module spawns a child the way an action does. `ChildSpawn.options` builds core `ChildProcess` command options with an action's defaults: standard input ignored, output inherited into the step's log, the action's private variables and runner files withheld through `ChildEnv.withhold`, and a forced-kill grace of `ChildSpawn.defaultKillGrace` (five seconds). `ChildSpawn.isolateRunnerFiles(directory)` is a scoped effect that creates empty throwaway files for the runner files a child could write (such as `GITHUB_OUTPUT` and `GITHUB_ENV`) and answers the `set` overlay that points the child at them.
- `share` on `ChildSpawn.options` and on `ChildSpawn.isolateRunnerFiles(directory, { share })` keeps named runner files shared with the child: the child gets the step's own value, whatever `set` says, and no stand-in is made for it. Only a runner file name is accepted; the new `RunnerFileName` type lists them, and any other name is ignored, so `share` never re-grants a credential or an input.
- `ChildSpawn.isolated(directory, options)` makes the stand-in files and the command options from one `share` list, a scoped effect answering both the `files` it made and the `options` to spawn with. A `set` entry in `options` still wins over a stand-in.
- `prependBasePath` on `ChildEnv.withhold` and `ChildSpawn.options` prepends directories to the child's `PATH` before `set` is applied, so a `PATH` in `set` replaces the prepended one. `prependPath` keeps its order: it is still applied last, after `set`.

#### Test doubles

- `TestActionCacheService` is a loopback cache service for a test that runs the real `ActionCache` against a fake: `make`, `env` and `envFor` for the environment, `httpClient` and `handle` for the transport, `entries` and `calls` to inspect it, and `missNextLookups` to force misses.
- `PackageManagerInstaller.layerTestOnDisk(overrides, { root })` is the installer double with its cache entries written to disk under `root`, for a test that runs what it was handed.
- `ToolInstaller.layerTestOnDisk(overrides, { root })` is the tool installer double with each seeded entry's files written under `root`, mode `0o755`, so a test can run the binary it was handed without staging the directory itself. `ToolInstallerTestEntry.files` now also takes each path mapped to its contents.
- `installs` on `ToolInstaller.makeTest` and `layerTestOnDisk`, and on `PackageManagerInstaller.makeTest` and `layerTestOnDisk`, says what an install leaves, in the same shape as a `cached` entry: a missed call installs it, the double records it, and the on-disk doubles write its files (with the shims, for a package manager). A declared install that lacks a file the call checks fails `layoutUnexpected` and records nothing. The doubles model `verify`, `requires` and `place` as the live layer does: a failing hit is removed through `remove` and installed again. With no on-disk root, `ToolInstaller.makeTest`'s `place` succeeds for an entry the double holds and fails `placeFailed` otherwise.
- `ToolInstallerTestEntry.directory` makes a `ToolInstaller` double entry answer a directory the test already made, instead of a path built from the double's root and arch.
- `ToolInstaller.recording(overrides, options)` is the `makeTest` double, cache model on, that records its `place` calls. It answers the `layer`, `calls()`, every `place` call in order as a `ToolInstallerPlaceCall` with its `entry`, `target` and `exit`, with no model check (a refused call, a call a `place` override answered for an entry staged outside any model, and an interrupted one are all there), and `placements()`, each successful place of an entry the model holds as a `ToolInstallerPlacement` with the entry's `tool`, `version`, `entry` and `target`. To see the copied files, place over `layerTestOnDisk`.

### Bug Fixes

- A URL built from the `registry` option is redacted when it becomes the subject of a `PackageManagerInstaller` error.
- A `PackageManagerInstaller` integrity failure for the manager's own artifact (`artifact: "package"`) names the redacted address it was downloaded from as its `subject`, as a native-binary failure already did, instead of the downloaded file's temporary path.
- An `extractFailed` from `ToolInstaller.provisionArchive` or `PackageManagerInstaller.install` names the redacted address the archive was downloaded from as its `subject`, and `show` prints it, instead of the archive's temporary path. A direct `extractTar` or `extractZip` call still names the archive path it was given.
- A `cacheFailed` from `ToolInstaller.provisionFile` or `provisionArchive` whose chmod failed names the tool, and one from `PackageManagerInstaller.install` while writing a shim, the integrity record or the native binary names the file at the path it was to have in the tool cache, instead of a temporary path.
- `ChildSpawn.isolateRunnerFiles` no longer fails or dies when its throwaway directory cannot be removed as the scope closes, for example after a child removed its write permission. The failed removal is logged at `Debug` and the caller's own result stands. [#1679][#1679]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.45.0 | 0.46.0 |
| @effected/markdown | dependency | updated | 0.38.0 | 0.39.0 |
| @effected/npm | dependency | updated | 0.38.1 | 0.39.0 |
| @effected/sbom | dependency | updated | 0.23.1 | 0.23.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1679]: https://github.com/spencerbeggs/effected/pull/1679

## 0.42.0

### Breaking Changes

#### `OidcTokenError` is a union of two classes

- `OidcTokenError` is now `OidcTokenRefusedError | OidcTokenFailedError`. Both members keep `_tag: "OidcTokenError"`, so `Effect.catchTag("OidcTokenError", …)` still catches both, and a `switch` on `reason` tells them apart. `OidcTokenRefusedError` is `reason: "refused"` with a required `status: number`; `OidcTokenFailedError` holds the other five reasons and has no `status`.

- The name `OidcTokenError` is also a value: `new OidcTokenError({ … })` builds the member its `reason` names, and `instanceof OidcTokenError` holds for both. What stops compiling or changes:

- `new OidcTokenError({ reason: "refused" })` without `status` no longer compiles, and neither does a `status` on any other reason

- A class that extends `OidcTokenError` no longer compiles: it is not a class any more

- `error.name` is the member class's name, `OidcTokenRefusedError` or `OidcTokenFailedError`

- **Migration:** pass the status on every `refused` and drop it elsewhere. Test `_tag`, `reason` or `instanceof OidcTokenError` instead of `error.name`. Wrap the error in your own instead of extending it. Replace a hand-written retry check with `OidcTokenError.isTransient(error)`, which is true for `unreachable` and for `refused` with a 429 or a 5xx. A schema of your own that carries the error can use `OidcTokenError.schema`.

```ts
import type { OidcTokenError } from "@effected/github-actions";

const describe = (error: OidcTokenError): string => {
  switch (error.reason) {
    case "refused":
      return `refused ${error.status}`; // `status` is a number here
    default:
      return error.reason;
  }
};
```

- Closes #1642.

#### `ToolInstallerError` has three more reasons

- `ToolInstallerError.reason` gains `"integrityMismatch"` (a `sha256` the download did not hash to, with `expected` and `actual`), `"integrityUnverifiable"` (a `sha256` that is not 64 hex digits, or a download that could not be read back to hash) and `"layoutUnexpected"` (an archive that does not hold the binary where `subdirectory` says, or a binary that links out of the entry). An exhaustive `switch` on `reason` must add all three cases.

#### A checkout fails at once when its credentials are refused

- `checkout` no longer retries a refused credential. The remote listing, the fetch and the LFS fetch each fail `CheckoutAuthError` on the first attempt, under the default schedule and under a `retry` of your own. A bare HTTP 403 is still retried, because GitHub also answers one when it is throttling, and fails `CheckoutAuthError` once the retries are spent. A refused credential in the LFS fetch used to fail `GitCommandError`, and so did a fetch refusal git reported without one of its usual phrases; both are `CheckoutAuthError` now.

#### An npm pin with an integrity is never answered by the runner's own npm

- `PackageManagerInstaller.install` used to answer an npm pin from the npm already on the runner whenever the version matched. A pin that carries an integrity, in its tail or through the `integrity` option, is now downloaded, verified and cached, and answers `source: "tool-cache"` with `verified: true`. A pin with no integrity keeps the runner's npm.

#### `PackageManagerInstallerError` tells "could not verify" from "did not match"

- `PackageManagerInstallerError.reason` gains `"integrityUnverifiable"`: a malformed `integrity` option, a `nativeIntegrity` entry or registry record with no usable hash, a registry record that cannot be read, or a download that cannot be hashed. These used to arrive as `integrityMismatch`, which now means only that a digest you supplied disagreed. The error also gains an optional `artifact`, `"package"` or `"native"`, naming which download was being checked. An exhaustive `switch` on `reason` must add the new case.

#### A tool-cache hit is checked against the pin's integrity

- `PackageManagerInstaller.install` used to answer a tool-cache hit without looking at the pin's integrity. An install that verifies a digest now records it in the entry, in `.effected-integrity.json`. A later call that carries an integrity takes the entry only when the record matches, and reinstalls over it otherwise. On a runner with a persistent tool cache, the first such call after upgrading downloads again. A call with no integrity is unchanged. The record is a note of what was verified at install time, not a fresh hash of the entry.

#### `ActionCache.restore` and `save` say more about what happened

- `restore` answers `Option<ActionCacheHit>`, where it answered the matched key as a string. A hit is `{ matchedKey: Option<string>, exact: boolean }`. `exact` is `true` only when the service named the primary key; a hit the service did not name is `exact: false` with no `matchedKey`, where it used to be reported as the primary key. `save` answers `"written"` or `"exists"`, where it answered nothing, so a caller can tell its own write from an entry another job saved first.

- **Migration:** read `hit.matchedKey` and `hit.exact` where you compared the string to your key, and save again when `exact` is `false`.

```ts
import { ActionCache } from "@effected/github-actions";
import { Effect, Option } from "effect";

const restoreStore = (paths: ReadonlyArray<string>, key: string, restoreKeys: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const cache = yield* ActionCache;
    const hit = yield* cache.restore(paths, key, restoreKeys);
    return Option.isSome(hit) && hit.value.exact ? "exact" : "save-after";
  });
```

#### Cache calls are bounded in time

- `ActionCacheError.reason` gains `"timedOut"`, and an exhaustive `switch` must add it. Each attempt of a cache service call now gives up after 30 seconds and is retried, and a blob transfer that stops moving for a minute is retried; a slow transfer that keeps moving is left alone. Before, a connection that was accepted and never answered held one call for minutes per attempt. `restore` and `save` take options: `timeout` bounds the whole call and fails `timedOut`, `requestTimeout` and `stallTimeout` change the two defaults.

#### `ToolInstallerShape` has a required `provisionArchive`

- Code that builds the shape by hand stops compiling until it supplies `provisionArchive`. Build a double with `ToolInstaller.makeTest` or `ToolInstaller.layerTest` instead.

### Features

#### `ToolInstaller.provisionArchive`

- Installs a tool that ships as an archive in one call: cache lookup, download, extract and cache, answering `{ directory, binDir }` like `provisionFile`. A cache hit counts only when it holds the binary, the archive is checked before anything is cached, and an interrupted run never leaves a partial entry. `subdirectory`'s first segment is the archive's wrapper directory, whose contents become the cached entry; the rest locates `binDir` inside it. `format` is `"tar"` (gzipped) or `"zip"`. The fields match what `RuntimeDistribution` from `@effected/runtimes/distribution` returns, so its result spreads straight in:

```ts
import { ToolInstaller } from "@effected/github-actions";
import { RuntimeDistribution, RuntimeHost } from "@effected/runtimes/distribution";
import { Effect, Option } from "effect";

const installNode = (version: string) =>
  Effect.gen(function* () {
    const host = Option.getOrThrow(RuntimeHost.fromProcess(process.platform, process.arch));
    const distribution = yield* RuntimeDistribution.resolve("node", { version, ...host });
    const installer = yield* ToolInstaller;
    const { binDir } = yield* installer.provisionArchive({ tool: "node", version, ...distribution });
    return binDir;
  });
```

#### SHA-256 verification for downloads

- `download`, `provisionFile` and `provisionArchive` take an optional `sha256` (64 hex digits, either case). The file on disk is hashed before it is extracted or cached. A mismatch removes the download and fails `integrityMismatch` with `expected` and `actual`.

#### A tool-cache model in the `ToolInstaller` double

- `ToolInstaller.makeTest` and `layerTest` take a second argument, `{ cached: [{ tool, version, files? }] }`, which seeds the double's tool cache. A test can then cover a cache hit, or an entry that exists without its binary. New types `ToolInstallerTestEntry` and `ToolInstallerTestOptions`.

#### `Checkout.show`

- `Checkout.show(error)` turns any checkout failure into one line you can safely log, annotate or put in a summary. It holds no token, nothing in it can be read as a workflow command, and every line break, U+2028, U+2029 and NEL included, is folded to a space. For `NotARepositoryError` and `UnknownRefError` the line does not name the directory; the error's own `message` does. The checkout now also removes the token and its base64 `x-access-token:` credential from the git text in every error it fails with. Closes #1639.

#### `CheckoutOptions.retry`

- A `retry` schedule overrides the default retry for the remote listing, the fetch and the LFS fetch. `Schedule.recurs(0)` makes a test of a failing remote stop at the first failure. Closes #1643.

#### `verified` on an installed package manager

- Both results of `PackageManagerInstaller.install` carry `verified`. It is `true` only when you supplied an integrity for the package and this answer was checked against it: a fresh download that hashed to it, or a cache hit whose record matches. The runner's own npm is always `false`. For pnpm the pin's integrity covers the wrapper package; the native binary is checked against `nativeIntegrity` when given, otherwise against the registry's own record, and neither moves `verified`.

#### `ChildEnv.withhold` can prepend to `PATH`

- `withhold` takes `prependPath: [...]`, applied after `set` to whatever `PATH` the child would otherwise get. Use it in place of `ChildEnv.withhold(ChildEnv.prependPath(...).env, …)`, which gives the child an environment of one variable.

#### A tool-cache model in the `PackageManagerInstaller` double

- `PackageManagerInstaller.makeTest` and `layerTest` take a second argument, `{ cached: [{ name, version, files?, verified? }] }`. A seeded entry goes through the same hit check as the live layer, so a test can cover a hit, a wrong layout, and an entry with or without a matching integrity record. New types `PackageManagerInstallerTestEntry` and `PackageManagerInstallerTestOptions`.

#### Literal cache paths and safe key segments

- `ActionCache.literalPath(path)` escapes a path so its glob characters are read literally. Use it for a directory you were handed, such as a home directory that contains `[`
- `CacheKey.encodeSegment(value)` encodes a value so it cannot make one key a restore-key prefix of another. A `-` inside a segment does: the rung for `pnpm@12.10.1` also matches entries of `pnpm@12.10.1-beta.1`

#### Test and wiring helpers

- `ActionManifest.runnerInputsStrict(manifest, supplied)` builds the runner's input variables like `runnerInputs`, but returns a `Result` that fails with `ActionManifestUndeclaredInputsError` (carrying `names`) when `supplied` names an input `action.yml` does not declare

- `Action.layerStepDebug` is the layer `Action.run` provides under `RUNNER_DEBUG=1`, for a test that runs a program as if step debugging were on

- `TestOidcRunner` gains `envFor(origin)` for a test server that mounts `handle`, `tokens()` listing the minted tokens in order, and a `presign` option on `make` that signs tokens up front so a retry test can run under `TestClock`. New types `TestOidcRunnerEnv` and `TestOidcRunnerOptions`

- `ChildEnv.actionAndStepPrivate` is `actionPrivate` plus `runnerFiles`, for a child that must not write the step's outputs, environment, `PATH`, state or summary. `actionPrivate` alone leaves those five files writable

- `OidcTokenError.isTransientStatus(status)` is the status rule inside `isTransient`: 429 or any 5xx

- `ToolInstallerTestOptions` takes `arch` and `root`, so a test can seed the tool-cache path the live layer would use on a given runner. The double defaults to `process.arch`; the live layer reads `RUNNER_ARCH`

- `CommandNeutralizer` is re-exported from `@effected/github-actions`, beside `WorkflowCommand`

- The TSDoc of `Action.run` and `ActionLogger.command` points to `OidcTokenIssuer.layerUnmasked` for an action whose child processes share its stdout

- Closes #1652, #1641 and #1640.

### Bug Fixes

#### `ActionLogger.command` cuts an over-long line instead of dying

- A child line longer than 1 MiB (1,048,576 UTF-16 code units) used to end the run with a defect. It is now logged as several detail lines, each continuation starting with `↪` (U+21AA) and a space, and each piece is neutralized on its own. The collected `stdout` and `stderr` are not cut. With `collect: false`, the memory one stream holds is bounded by the line limit. Closes #1634.

#### `ToolInstaller` cleans up after itself

- Downloads and default extract destinations go under `RUNNER_TEMP`, or the OS temp directory when it is unset
- A `download` that fails, times out, fails its digest check or is interrupted removes its file. A successful one leaves the file for the caller
- `provisionFile` and `provisionArchive` remove their download however the call ends
- Every cache entry directory is mode `0o755` off Windows
- A cache hit whose binary is a symlink out of the entry counts as foreign and is reinstalled over. An archive whose binary links out of the entry fails `layoutUnexpected`. Links that stay inside the entry, such as Node's `bin/npm`, are kept

#### A child that ignores SIGTERM no longer holds a step open

- The `tar`, `zip`, `unzip`, PowerShell, `icacls` and `npm --version` children the kit spawns are killed five seconds after an interrupted or timed-out call asked them to stop. Before, a child that ignored SIGTERM kept a cache restore, an extract or an artifact upload from ever returning.

#### `PackageManagerInstaller` reads less and shares less

- A pin with no integrity no longer logs a warning. pnpm writes no integrity by default, so the warning sat on every ordinary run. The line is logged at debug, and `verified: false` on the result says nothing was checked
- `PackageManagerInstaller.layer` reads `RUNNER_OS` and `RUNNER_ARCH` and probes the C library on the first `install`, not when the layer is built
- The `npm --version` probe of the runner's own npm no longer receives the action's inputs, state, runtime tokens or the runner's command files

#### `checkout` reads fewer runner variables

- `checkout` now reads only the variables it uses. It requires `GITHUB_REPOSITORY`, `GITHUB_REPOSITORY_OWNER`, `GITHUB_REF`, `GITHUB_SHA`, `GITHUB_EVENT_NAME`, `GITHUB_WORKSPACE` and `RUNNER_TEMP`. `GITHUB_SERVER_URL` is optional and defaults to `https://github.com`. The full list is in the TSDoc of `checkout`. [#1661][#1661]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github-commands | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/sbom | dependency | updated | 0.23.0 | 0.23.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1661]: https://github.com/spencerbeggs/effected/pull/1661

## 0.41.0

### Breaking Changes

#### `Checkout` is a service

- `Checkout` is now a `Context.Service`. The statics `Checkout.checkout(options)` and `Checkout.cleanup(options?)` are removed with no shim: both are members of the service value, so a program asks for `Checkout` instead of carrying the git, filesystem and runtime requirements itself.

- `checkout` now requires only `Scope`. A program that calls it requires `Checkout`, and the entry provides `Checkout.layer`. That layer requires `Git`, `FileSystem`, `Path`, `ChildProcessSpawner`, `SecureRandom`, `ActionEnvironment`, `ActionOutputs`, `ActionState` and `ActionLogger`. It is not part of `ActionRuntime.layer`, so pass it as `Action.run`'s `layer`, with `Git.layer` beneath it. `Checkout.fromInputs`, `Checkout.inputs` and `Checkout.writeOutputs` are unchanged statics.

- **Migration:**

```ts
import { Action, Checkout } from "@effected/github-actions";
import { Git } from "@effected/git";
import { Effect, Layer } from "effect";

const layer = Checkout.layer.pipe(Layer.provide(Git.layer));

const main = Effect.scoped(
  Effect.gen(function* () {
    const checkout = yield* Checkout;
    yield* checkout.checkout(yield* Checkout.fromInputs());
  }),
);
Action.run(main, { layer });

// post entry: was `Checkout.cleanup()`
const post = Checkout.use((checkout) => checkout.cleanup());
Action.run(post, { layer });
```

- Replace `Checkout.checkout(options)` with `(yield* Checkout).checkout(options)`

- Replace `Checkout.cleanup()` in the post entry with `Checkout.use((checkout) => checkout.cleanup())`

- Pass `Checkout.layer.pipe(Layer.provide(Git.layer))` as `Action.run`'s `layer`

- Closes #1632.

#### `Checkout` reads the remote with git, not the GitHub API

- A checkout no longer calls the GitHub REST API. The default branch and the repository's object format both come from one `git ls-remote --symref` of the remote, run with the same credential and transport as the fetch. `Checkout` no longer imports `@effected/github`, so an action that only checks out bundles no REST client and no octokit, and `Checkout.layer` no longer requires `HttpClient`.

- What a caller can observe:

- A `GitHubClient` provided around a `checkout` call is no longer consulted

- A wiki repository lands on its remote's real `HEAD`; the hard-coded `master` fallback is gone

- A remote with no commits, or whose `HEAD` names a missing branch, fails `CheckoutDefaultBranchError` before the repository is initialised, leaving no `.git` and no credential file behind

- A failed listing fails the checkout with git's own error; it is no longer logged and ignored

- The log line `Retrieving the default branch name` is gone; the listing appears in the prepare step's transcript

- A full pinned commit still decides the object format from its length and lists nothing

- `CheckoutDefaultBranchError` carries `access` (`"authentication"`, `"not-found"` or `"unreachable"`) when git reported one for the failed listing

- `CheckoutAuth.Ssh`'s `token` is still read: it is masked and written as the extraheader for HTTPS remotes and submodules on the same server.

- A checkout bundle no longer carries the YAML engine either: `ActionManifestInput`, which `Checkout.inputs` builds, moved to a module with no `@effected/yaml` edge. Its export and shape are unchanged. An entry that imports only `Checkout` went from 178 bundled modules to 159.

#### `ActionEnvironmentShape` has two more members

- `ActionEnvironmentShape` gains `pickGitHub` and `pickRunner`. Code that builds the shape by hand stops compiling until it supplies both. Build a double with `ActionEnvironment.makeTest` or `ActionEnvironment.layerTest`, which supply every member.

#### `GitHubMarkdown.code` turns a line ending into a space

- A line ending inside `GitHubMarkdown.code` text is now written as a space, which is how Markdown renders one inside a code span. Before, it was kept, and `GitHubMarkdown.table` turned it into a `<br>` that GitHub shows as text inside code.

#### `OidcTokenError` splits `requestFailed`

- `OidcTokenError`'s `reason` no longer has `"requestFailed"`. It is now `"unreachable"` when no answer came back from the runner's token service (`cause` says why) and `"refused"` when it answered with a non-2xx status, which is on `status` exactly when `reason` is `"refused"`. A caller can retry `"unreachable"` and a `"refused"` 5xx, and stop on a 4xx.

- Replace a comparison with `"requestFailed"` by `"unreachable"`, or by `"refused"` with a `status` check

#### `CheckoutDefaultBranchError` and `CheckoutServerUrlError` carry a required field

- `CheckoutDefaultBranchError` has a required `reason`: `"noHead"` when the remote answered and names no default branch, `"listingFailed"` when the listing itself failed. `CheckoutServerUrlError` has a required `origin`: `"option"` when the caller passed `serverUrl`, `"runner"` when the value came from the runner's own `GITHUB_SERVER_URL`. Code that constructs either error, in a test double for instance, must supply the field.

#### `Action.run` interrupts the program on `SIGINT` and `SIGTERM`

- While the program runs, the first `SIGINT` or `SIGTERM` now interrupts it, so every scope it opened closes and its finalizers run before the process exits: a child process spawned through core's `ChildProcessSpawner` is terminated, a credential cleanup held in a scope runs, and the run layer is released. Before, a cancelled job ended the process at once and no finalizer ran.

- A run interrupted by a signal sets `process.exitCode` to `130` for `SIGINT` and `143` for `SIGTERM`, keyed on the first signal received. A failure still sets `1`.

- An interruption and nothing else is logged as one plain line, not an `::error::` annotation, because the runner reports the cancellation itself. A signalled run that also failed for another reason gets the usual `::error::` line and still exits with the signal's code.

- A second signal does not restart or abandon the interruption; it only logs that the finalizers are still running.

- Both listeners are removed when the run ends, on every path.

- A job cancellation gives the process about 7.5 seconds after `SIGINT` before `SIGTERM`, and about 2.5 seconds more before the runner kills the process tree, so keep a finalizer short.

- **Migration:** nothing to change unless an action relied on a signal killing the process with no cleanup, or installs its own `SIGINT` or `SIGTERM` handler. To keep Node's default disposition:

```ts
Action.run(main, { layer, interruptOnSignal: false });
```

#### `ActionLogger.command` has a wider error and an overloaded signature

- The collecting form's error union is now `PlatformError | CommandOutputLimitError` (see below), and `command` is an overloaded method rather than a single arrow function. Code that annotates or narrows the error as `PlatformError` alone no longer compiles; handle `CommandOutputLimitError` or let it propagate.

### Features

#### `ActionLogger.command` options

- `collect: false` logs every line and keeps nothing: the result is `{ exitCode }`, and memory stays bounded by the longest single line however much the child writes. The default `collect: true` is unchanged and still resolves `{ exitCode, stdout, stderr }`.
- `drain` sets how long reading continues after the child exits, 10 seconds by default. A background grandchild that inherited the child's stdout or stderr holds the pipe open for as long as it lives, and reading stops once `drain` has passed. `Duration.infinity` reads until both pipes close.
- `CommandOutputLimitError` is raised by the collecting form when one stream grows past the longest string V8 can hold. It was a defect before. Run the command again with `collect: false` to log the output without keeping it.
- New exported types `ActionCommandOptions`, `ActionCommandExit` and `ActionCommandResult`.

```ts
import { ActionLogger } from "@effected/github-actions";
import { ChildProcess } from "effect/process";

// Logs every line; keeps none of the output.
const build = ActionLogger.command(ChildProcess.make("npm", ["run", "build"]), { collect: false });
```

#### Checkout test doubles

- `Checkout.recording(answer?)` returns `{ layer, checkouts(), cleanups() }`. It journals the `CheckoutOptions` of each call and answers with the `CheckoutResult` you supply, fails with the error you supply, or succeeds with a placeholder result. Nothing touches git or the filesystem.
- `Checkout.makeTest(overrides?)` and `Checkout.layerTest(overrides?)` build a double whose unstubbed members die rather than pretend a checkout happened.
- New exported types `CheckoutShape` and `RecordingCheckout`.

#### `Checkout.classify`

- `Checkout.classify(error)` sorts any failure of `checkout` into one of six kinds, so a caller switches on a closed union instead of `_tag` strings across several packages' error classes:

```ts
type CheckoutFailureKind = "notFound" | "commitMismatch" | "auth" | "options" | "runner" | "git";
```

- `CheckoutFailure` is the exported union `checkout` fails with, and `Checkout.recording` accepts any member of it as its answer.

- A `GitCommandError` or `CheckoutDefaultBranchError` that carries `access` is sorted by it: `"authentication"` is `"auth"`, `"not-found"` is `"notFound"` and `"unreachable"` is `"git"`. With no `access`, a `CheckoutDefaultBranchError` is `"notFound"` when the remote names no `HEAD` and `"git"` when the listing failed. A `CheckoutServerUrlError` is `"options"` when the caller supplied the URL and `"runner"` when the runner did.

#### `ActionEnvironment.pickGitHub` and `pickRunner`

- `pickGitHub(...keys)` and `pickRunner(...keys)` read only the named fields of the GitHub and runner contexts, and fail only for a variable the caller asked for. `github` and `runner` still read every field.

```ts
const { workspace } = yield* environment.pickGitHub("workspace");
const { temp, os } = yield* environment.pickRunner("temp", "os");
```

- A test makes a read fail through the double's overrides: `ActionEnvironment.layerTest({ GITHUB_WORKSPACE: "" })` unsets the variable, and a value the context cannot decode makes it malformed. Every member then fails with the real `ActionEnvironmentError`.

#### `ActionInput.trimmed` and `trimmedRedacted`

- `ActionInput.trimmed(name)` reads a string input with surrounding whitespace removed and treats a blank value as absent, so `Config.withDefault` and `Config.option` apply to a whitespace-only input. `ActionInput.trimmedRedacted(name)` does the same for a secret: the value is trimmed before it is wrapped, so a whitespace-only token is absent, not a present secret. `ActionInput.string` and `ActionInput.redacted` are unchanged.

#### `TestOidcRunner`

- `TestOidcRunner.make(options?)` is an in-memory runner token endpoint for tests that run the live `OidcTokenIssuer.layer` end to end. It returns the two environment values the issuer reads, an `HttpClient` layer answering the token-request route (bearer check, audience, a distinct token per mint) and the `TestIssuer` that signs, created under `ActionsOidc.issuer` so `ActionsOidc.verify` accepts the result. An entry that does not import it bundles none of it.

- `handle(request)` answers a web-standard `Request` with a `Response`, matching on the path alone, so a suite that runs a built bundle as a child process mounts it on a loopback server of its own. `httpClient` is built over the same handler.

- Signing is real asynchronous work. A test that advances `TestClock` across a token request needs real time between adjustments, or runs under `it.live`.

#### `OidcTokenIssuer.layerUnmasked`

- `OidcTokenIssuer.layer` registers each token with the runner by writing an `::add-mask::` line to stdout. That line prints the token in clear once the runner has stopped parsing the step's commands, which a child process sharing the action's stdout can cause by printing `::stop-commands::` and never resuming. `OidcTokenIssuer.layerUnmasked` is the same issuer without the mask line, for an action that lets other processes write to its stdout. It does not require `ActionOutputs`.

- The token stays `Redacted`. What is given up: the runner no longer redacts the token if anything else in the step prints it.

#### `GitHubMarkdown.text`

- `GitHubMarkdown.text(value)` escapes arbitrary text so it renders as exactly the characters given, in a paragraph, a heading, a list item, a table cell or link text. Use it for text you did not write. It cannot stop GitHub linking an email address, an `@mention`, `#123` or `:emoji:`; put text that must not link through `GitHubMarkdown.code`.

#### `ActionEnvironment.all`

- `ActionEnvironment` gains `all`: every variable as a child process would inherit it, verbatim and empty values included, with any enclosing `withEnv` merged over the snapshot. It is the starting point for building a child's environment by removal.

#### `ChildEnv.withhold`

- `ChildEnv.withhold(base, { names?, prefixes?, set?, platform })` builds a child's whole environment by removal and returns `{ env, extendEnv: false }`, so spread the pair into the command options. Removal is the only way to unset a variable for a child: overriding it to an empty string still leaves the name set. On `win32` names and prefixes match whatever their casing.

- `set` adds, replaces or removes variables on the environment after the withheld ones are taken out. A string value sets the variable and may re-grant a withheld name; an `undefined` value removes it. On `win32` a name matches whatever its casing and is written under the spelling the environment already holds, so the child never receives two variables that differ only in case.

- `ChildEnv.actionPrivate` is the ready-made set of what the runner sets for an action alone: `ACTIONS_RUNTIME_TOKEN`, `ACTIONS_RUNTIME_URL`, `ACTIONS_CACHE_URL`, `ACTIONS_RESULTS_URL`, `ACTIONS_ID_TOKEN_REQUEST_TOKEN`, `ACTIONS_ID_TOKEN_REQUEST_URL`, and the prefixes `INPUT_` and `STATE_`.

- `ChildEnv.runnerFiles` names the runner's seven file-command variables (`GITHUB_OUTPUT`, `GITHUB_ENV`, `GITHUB_PATH`, `GITHUB_STATE`, `GITHUB_STEP_SUMMARY`, `GITHUB_ARTIFACTS` and `GITHUB_ARTIFACTS_LIST`). They are not in `actionPrivate`, because a child is often meant to write them; add them to `names` for a child that has no business in the step's outputs.

```ts
import { ActionEnvironment, ChildEnv } from "@effected/github-actions";
import { Effect } from "effect";
import { ChildProcess } from "effect/process";

const command = Effect.gen(function* () {
  const environment = yield* ActionEnvironment;
  const child = ChildEnv.withhold(yield* environment.all, {
    ...ChildEnv.actionPrivate,
    names: [...ChildEnv.actionPrivate.names, ...ChildEnv.runnerFiles],
    platform: process.platform,
    set: { CI: "true" },
  });
  return ChildProcess.make("npm", ["test"], child);
});
```

- New exported types `WithheldEnv`, `WithheldVariables` and `WithholdOptions`. [#1650][#1650]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.44.0 | 0.45.0 |
| @effected/glob | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/npm | dependency | updated | 0.38.0 | 0.38.1 |
| @effected/walker | dependency | updated | 0.36.0 | 0.37.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1650]: https://github.com/spencerbeggs/effected/pull/1650

## 0.40.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.43.0 | 0.44.0 |
| @effected/npm | dependency | updated | 0.37.2 | 0.38.0 |
| @effected/templates | dependency | updated | 0.23.2 | 0.24.0 |

## 0.40.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.42.0 | 0.43.0 |
| @effected/markdown | dependency | updated | 0.37.0 | 0.38.0 |
| @effected/npm | dependency | updated | 0.37.1 | 0.37.2 |
| @effected/templates | dependency | updated | 0.23.1 | 0.23.2 |
| @effected/yaml | dependency | updated | 0.33.0 | 0.34.0 |

### Maintenance

- The subprocess metric's `exit_class` tag gains `spawn_failed`, counted once for a spawn that produced no process [#1591][#1591]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.40.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.41.0 | 0.42.0 |
| @effected/github | dependency | updated | 0.37.0 | 0.38.0 |
| @effected/npm | dependency | updated | 0.37.0 | 0.37.1 |
| @effected/templates | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/walker | dependency | updated | 0.35.0 | 0.36.0 |

## 0.40.0

### Breaking Changes

#### `Action.run` releases your layer after the failure report, and a failing release only warns

- `Action.run` now holds the `layer` you pass it open until the program has finished and its failure, if any, has been reported, then releases it. Finalizers in that layer see the run's real exit, so a finalizer that branches on success or failure now sees a failed run as failed.

- A layer finalizer that fails no longer fails the step. It prints one `::warning::` line with the rendered cause, and the run's exit code is unchanged. An action that relied on a failing cleanup (a cache save, an artifact upload) to turn the step red must now check its result inside the program.

#### HTTP client changes

- `ClientLayerOptions.fetch` is removed

- `GitHubToken.clientLayer` and `Checkout.checkout` now require `HttpClient.HttpClient`; `ActionRuntime.layer` already provides one, so an action on it needs no change

- The cache, artifact, GitHub-cache blob store, OIDC token, tool download and detached-process readiness requests no longer send `traceparent` or `b3` headers

- **Migration:** replace a custom `fetch` with a custom `HttpClient` layer. A test that builds `GitHubToken.clientLayer` or runs `Checkout.checkout` outside `ActionRuntime.layer` must provide an `HttpClient`.

#### Span names and attribute keys carry the `effected.github_actions` prefix

- Every span is renamed from `Module.operation` to `effected.github_actions.Module.operation`: `ActionCache.save` is now `effected.github_actions.ActionCache.save`. Span attributes move to `effected.github_actions.<snake_case>` keys:

| Old key | New key |
| :-- | :-- |
| `audience` | `effected.github_actions.audience` |
| `key` (cache) | `effected.github_actions.cache_key_length`: the key's length, never the key |
| `tool` / `version` | `effected.github_actions.tool_name` / `tool_version` |
| `name` / `version` (package manager) | `effected.github_actions.package_manager_name` / `package_manager_version` |
| `pid` | `effected.github_actions.process_id` |
| `name` / `artifactId` (artifact) | `effected.github_actions.artifact_name` / `artifact_id` |
| `outcome` (check document) | `effected.github_actions.check_document_outcome` |

- The annotation keys `ActionLogger` writes are unchanged.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span name or read an attribute by key must use the new names.

### Features

- New metrics `effected.github_actions.spawn.count` (processes that ended, tagged `exit_class`) and `effected.github_actions.spawn.duration` (seconds from spawn to end) [#1569][#1569]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/git | dependency | updated | 0.40.0 | 0.41.0 |
| @effected/github | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/glob | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/jwt | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/markdown | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/npm | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/oidc | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/sbom | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/semver | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/templates | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/walker | dependency | updated | 0.34.0 | 0.35.0 |
| @effected/yaml | dependency | updated | 0.32.0 | 0.33.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.39.0

### Breaking Changes

- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/git | dependency | updated | 0.39.0 | 0.40.0 |
| @effected/github | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/glob | dependency | updated | 0.23.2 | 0.24.0 |
| @effected/jwt | dependency | updated | 0.11.1 | 0.12.0 |
| @effected/markdown | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/npm | dependency | updated | 0.35.1 | 0.36.0 |
| @effected/oidc | dependency | updated | 0.5.1 | 0.6.0 |
| @effected/sbom | dependency | updated | 0.21.1 | 0.22.0 |
| @effected/semver | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/templates | dependency | updated | 0.21.3 | 0.22.0 |
| @effected/walker | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/yaml | dependency | updated | 0.31.0 | 0.32.0 |

## 0.38.10

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.38.0 | 0.39.0 |

## 0.38.9

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.37.0 | 0.38.0 |
| @effected/github | dependency | updated | 0.34.1 | 0.35.0 |
| @effected/glob | dependency | updated | 0.23.1 | 0.23.2 |

## 0.38.8

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.36.0 | 0.37.0 |
| @effected/markdown | dependency | updated | 0.34.0 | 0.35.0 |
| @effected/templates | dependency | updated | 0.21.2 | 0.21.3 |

## 0.38.7

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.35.0 | 0.36.0 |
| @effected/markdown | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/templates | dependency | updated | 0.21.1 | 0.21.2 |

## 0.38.6

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.34.1 | 0.35.0 |
| @effected/templates | dependency | updated | 0.21.0 | 0.21.1 |
| @effected/walker | dependency | updated | 0.32.0 | 0.33.0 |

## 0.38.5

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.34.0 | 0.34.1 |
| @effected/markdown | dependency | updated | 0.32.0 | 0.33.0 |
| @effected/sbom | dependency | updated | 0.21.0 | 0.21.1 |
| @effected/templates | dependency | updated | 0.20.1 | 0.21.0 |

## 0.38.4

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.31.0 | 0.32.0 |
| @effected/templates | dependency | updated | 0.20.0 | 0.20.1 |

## 0.38.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.30.0 | 0.31.0 |
| @effected/walker | dependency | updated | 0.31.0 | 0.32.0 |
| @effected/yaml | dependency | updated | 0.30.0 | 0.31.0 |

## 0.38.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/jwt | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/walker | dependency | updated | 0.30.0 | 0.31.0 |

## 0.38.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/markdown | dependency | updated | 0.29.0 | 0.30.0 |

## 0.38.0

### Breaking Changes

- `BlobStore.layerS3(config)` is now `S3BlobStore.layer(config)`, from a module of its own like `GitHubCacheBlobStore.layer`. A bundler keeps a class's static members with the class, so the static put `@effected/crypto`'s `SigV4` in every bundle that named the `BlobStore` tag, S3 or not. A bundle naming only the tag fell from 672 KB to 347 KB, and one using only the GitHub cache backend from 788 KB to 667 KB, neither now carrying SigV4. Migrate with a rename: `S3BlobStore.layer` takes the same `S3Config` and has the same requirements

### Features

- `OidcTokenIssuer.recording()` takes its claims as optional. With none, it answers with placeholder claims for a push to `main` of `acme/example`, whose `aud` is the audience each call asked for, so a test that checks only the audience needs no `@effected/github` import to build an `ActionsOidcClaims`

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.34.0 | 0.34.1 |
| @effected/jwt | dependency | updated | 0.10.0 | 0.11.0 |
| @effected/oidc | dependency | updated | 0.5.0 | 0.5.1 |

## 0.37.0

### Features

- `ActionLogger.command` resolves with the child's collected stderr as well as its stdout, `{ exitCode, stdout, stderr }`, each stream whole and kept apart, so a caller can classify a failure from the stream a tool writes it to, such as npm's `npm error code ETARGET`, without merging the streams in a shell
- The collected text is not redacted: the runner masks registered secrets in the logged lines, but a caller quoting the returned strings in an error, a check run or a summary scrubs them first, for example with `@effected/commands`' `Redaction.apply`

## 0.36.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/github | dependency | updated | 0.33.0 | 0.34.0 |

## 0.36.0

### Breaking Changes

#### The step log replaces withBuffer, withStep and heading

- `ActionLogger.withBuffer`, `withStep` and `heading` are deleted, with no compatibility layer; the compiler finds every call site. `ActionLogger.phase` and `ActionLogger.step` replace them.

- `phase(name, effect)` is a bold heading that is never folded.

- `step(name, effect, options)` holds its detail quietly for a window, then writes one outcome-titled line. Success folds the detail, and failures are never folded.

- Past the window a step streams live output, and concurrent live steps are prefixed with `[name]`.

- `ActionLogger.command` runs a child process inside a step and logs its command line, output and exit code as the step's detail. Use it instead of `stdout: "inherit"`, which bypasses the fold. It stops reading 10 seconds after the child exits, as `@actions/exec` does, so a grandchild holding the pipes cannot hang it.

- `ActionLogger.recording()` returns a test layer and the captured `StepLogEntry` values, for asserting on the log without rendering text.

- Migration:

```ts
// before
yield* logger.heading("Release", body);
yield* logger.withStep("build", build, { summary: "built" });

// after
yield* logger.phase("Release", body);
yield* logger.step("build", build, { summary: () => "built" });
```

- `summary` is now a function of the step result. Where `withBuffer` wrapped work that should stay visible live, pass `window: "0 seconds"` to `step`.

### Features

#### Checkout service

- `Checkout` reproduces `actions/checkout` v7 as an Effect service, so an action can check out a repository itself instead of relying on a separate workflow step.

- `Checkout.checkout` fetches and checks out a ref with the options in `CheckoutOptions` and resolves with a `CheckoutResult`

- `Checkout.cleanup` removes what `checkout` left behind, for use from a `post` entry

- `Checkout.fromInputs`, `Checkout.inputs` and `Checkout.writeOutputs` read the action's inputs and write its outputs the way `actions/checkout` does

- `CheckoutRef` and `CheckoutAuth` model the ref to fetch and the credentials to use

- Credential lifetime is `"job"`, `"action"` or `"none"`. Under `"job"` and `"action"` both the token and an SSH key's `core.sshCommand` are persisted, so later git authenticates the same way over either; `"action"` removes them when its scope closes

- `Checkout.fromInputs` reads every boolean input as `actions/checkout` does: true only for a case-insensitive `true`, and an empty value takes the stock in-code default, so an empty `persist-credentials` persists nothing

- A failure after the default branch is resolved names that branch: `CheckoutRefNotFoundError` and `CheckoutCommitMismatchError` carry `ref` as `refs/heads/<name>`, and the red fetch step names it too

- Each failure reason is its own `CheckoutError` class, so callers can match on it. `CheckoutUnqualifiedRefPinError` refuses a `Ref` pinned to a commit without a full `refs/` name, `CheckoutStateKeyInUseError` refuses a second `"job"` checkout of another path under a `stateKey` already in use, and `CheckoutServerUrlError` refuses a GitHub server URL that is not an absolute `http` or `https` URL

- The server URL (`serverUrl`, the `github-server-url` input or the runner's `GITHUB_SERVER_URL`) is checked once, before any git runs. A host with no scheme, such as `ghe.example.com`, fails `CheckoutServerUrlError` with a message saying to include `https://`, as `actions/checkout` refuses it, instead of a defect. An empty `serverUrl` falls back to `GITHUB_SERVER_URL`, then `https://github.com`

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/git | dependency | added | — | 0.33.0 |

## 0.35.0

### Breaking Changes

- `BlobTransferError.cause` is now an internal error named `BlobRequestError` (method, status code, error code, request id and a redacted URL) instead of Azure's `RestError`. Code that inspects the cause for `RestError` fields must read the new shape.

### Refactoring

- `ActionCache`, `Artifact` and the GitHub-cache `BlobStore` now upload and download through an internal transport on the `HttpClient` the layers already require, which removes about 19 packages from every install.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @azure/storage-blob | dependency | removed | ^12.33.0 | — |
| @effected/github | dependency | updated | 0.32.1 | 0.33.0 |
| @effected/glob | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.35.0 | 0.35.1 |
| @effected/walker | dependency | updated | 0.29.0 | 0.30.0 |

## 0.34.0

### Breaking Changes

- Package-manager provisioning supports pnpm 12 only. A pnpm 11 install layout is refused as `layoutUnexpected`.
- Yarn provisioning is removed.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.34.1 | 0.35.0 |

## 0.33.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.34.0 | 0.34.1 |
| @effected/walker | dependency | updated | 0.28.0 | 0.29.0 |

## 0.33.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.32.0 | 0.32.1 |
| @effected/npm | dependency | updated | 0.33.0 | 0.34.0 |
| @effected/walker | dependency | updated | 0.27.0 | 0.28.0 |

## 0.33.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/github | dependency | updated | 0.31.0 | 0.32.0 |
| @effected/github-commands | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/glob | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/jwt | dependency | updated | 0.9.1 | 0.10.0 |
| @effected/markdown | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/npm | dependency | updated | 0.32.1 | 0.33.0 |
| @effected/oidc | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/sbom | dependency | updated | 0.20.2 | 0.21.0 |
| @effected/semver | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/templates | dependency | updated | 0.19.1 | 0.20.0 |
| @effected/walker | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/yaml | dependency | updated | 0.29.0 | 0.30.0 |

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.32.3

### Bug Fixes

- `@effected/github-actions` imports `@effect/platform-node` by subpath (`NodeCrypto`, `NodeServices`) instead of from its root. The root re-exports `NodeRedis`, so importing it failed with `ERR_MODULE_NOT_FOUND` wherever the optional-in-practice `redis` peer was not installed. A consumer without `redis` can now import the package. [#1318][#1318]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.30.0 | 0.31.0 |
| @effected/npm | dependency | updated | 0.32.0 | 0.32.1 |
| @effected/semver | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/templates | dependency | updated | 0.19.0 | 0.19.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1318]: https://github.com/spencerbeggs/effected/pull/1318

## 0.32.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.31.0 | 0.32.0 |

## 0.32.1

### Bug Fixes

- `BlobStore`'s S3 backend fails a key holding a lone UTF-16 surrogate as `BlobStoreError` `invalidKey`, typed and before anything is sent, and an ill-formed host or header as `misconfigured` [#1295][#1295]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/github | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/glob | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/jwt | dependency | updated | 0.9.0 | 0.9.1 |
| @effected/markdown | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/npm | dependency | updated | 0.30.1 | 0.31.0 |
| @effected/sbom | dependency | updated | 0.20.1 | 0.20.2 |
| @effected/templates | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/walker | dependency | updated | 0.25.1 | 0.26.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1295]: https://github.com/spencerbeggs/effected/pull/1295

## 0.32.0

### Breaking Changes

- `ActionServices` gains `Signature` (#1205), and `ActionRuntime.layer` provides it through `NodeCrypto.layerSignature`, so `GitHubApp.layer` now typechecks inside `Action.run`. A custom layer that stands in for the runtime platform must provide `Signature` too.

### Features

- `ActionInput.schema` takes optional parse options (#1206) that are forwarded to the decode, so `{ onExcessProperty: "error" }` rejects keys the schema does not name. [#1239][#1239]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/glob | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/markdown | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/npm | dependency | updated | 0.30.0 | 0.30.1 |
| @effected/sbom | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/semver | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/templates | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/walker | dependency | updated | 0.25.0 | 0.25.1 |
| @effected/yaml | dependency | updated | 0.28.0 | 0.29.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1239]: https://github.com/spencerbeggs/effected/pull/1239

## 0.31.0

### Breaking Changes

- The three carrier libraries are renamed so the `@effected/cli`, `@effected/mcp` and `@effected/engine` names are free for the `effected` tool's own packages. Rename every import and dependency; there is no compatibility shim, and every subpath (`./ui`, `./testing`, `./guard`, `./node`) carries over unchanged.

| Old name | New name |
| :-- | :-- |
| `@effected/engine` | `@effected/kit` |
| `@effected/cli` | `@effected/cli-kit` |
| `@effected/mcp` | `@effected/mcp-kit` |

### Refactoring

- Dependents rename their imports and dependency declarations to the new package names. The `effected` catalog lists the renamed packages under their new names. [#1229][#1229]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/github | dependency | updated | 0.27.0 | 0.28.0 |
| @effected/github-commands | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/glob | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/jwt | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/markdown | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/npm | dependency | updated | 0.29.0 | 0.30.0 |
| @effected/oidc | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/sbom | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/semver | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/templates | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/yaml | dependency | updated | 0.27.0 | 0.28.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.1.2 [#1229][#1229]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1229]: https://github.com/spencerbeggs/effected/pull/1229

## 0.30.0

### Breaking Changes

- Rebuilt on Effect 4.1.1. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.1.0`, so an Effect 4.0.x install no longer satisfies it. Upgrade `effect` to 4.1 alongside this release; mixing this package with a copy built on 4.0.x is unsupported.

#### Digest, Mac and SecureRandom replace Crypto

- `BlobStore.layerS3` now requires `Digest.Digest` and `Mac.Mac` (both from `effect/crypto`): SigV4 signing takes its HMACs from core's `Mac`. `ActionServices` gains `Digest.Digest`, `Mac.Mac` and `SecureRandom.SecureRandom`, and `ActionRuntime.layer` provides all three from `NodeCrypto`, so an action run through `Action.run` needs no change. A hand-composed `layerS3` must provide `Digest` and `Mac`. A request that cannot be signed still fails as `BlobStoreError` `misconfigured`; its cause is now core's `CryptoError`. [#1168][#1168]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/github | dependency | updated | 0.26.0 | 0.27.0 |
| @effected/github-commands | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/glob | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/jwt | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/markdown | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/npm | dependency | updated | 0.28.0 | 0.29.0 |
| @effected/oidc | dependency | updated | 0.2.0 | 0.3.0 |
| @effected/sbom | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/semver | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/templates | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/walker | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/yaml | dependency | updated | 0.26.0 | 0.27.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1168]: https://github.com/spencerbeggs/effected/pull/1168

## 0.29.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.22.0 | 0.23.0 |

## 0.29.0

### Bug Fixes

- `CacheKey.matchingFiles` and `hashMatching` accept a relative `workspace` again, resolved against the process working directory; the returned paths, and a `CacheKeyReadError`'s `path`, are absolute. Digests are unchanged.

#### Security

- Credentials are scrubbed from kept HTTP error causes: the OIDC, blob store, cache, artifact, Twirp and `ToolInstaller` errors keep redacted copies, and `ToolInstallerError.subject` is the redacted URL.
- `BlobTransferError.cause` is a redacted `RestError` copy, so a SAS URL is no longer readable from it. [#1151][#1151]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.2.1 | 0.3.0 |
| @effected/github | dependency | updated | 0.25.1 | 0.26.0 |
| @effected/github-commands | dependency | updated | 0.6.2 | 0.7.0 |
| @effected/glob | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/jwt | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/markdown | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/npm | dependency | updated | 0.27.1 | 0.28.0 |
| @effected/oidc | dependency | updated | 0.1.2 | 0.2.0 |
| @effected/sbom | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/semver | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/templates | dependency | updated | 0.14.1 | 0.15.0 |
| @effected/walker | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/yaml | dependency | updated | 0.25.1 | 0.26.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.7 [#1145][#1145]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1145]: https://github.com/spencerbeggs/effected/pull/1145

[#1151]: https://github.com/spencerbeggs/effected/pull/1151

## 0.28.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/glob | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/npm | dependency | updated | 0.27.0 | 0.27.1 |
| @effected/walker | dependency | updated | 0.20.1 | 0.21.0 |

## 0.28.1

### Refactoring

- Exports that carry statics now declare real signatures instead of `typeof` the local value, so the published declarations and API docs show them. There is no runtime or call-shape change. [#1101][#1101]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.2.0 | 0.2.1 |
| @effected/npm | dependency | updated | 0.26.2 | 0.27.0 |
| @effected/sbom | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/walker | dependency | updated | 0.20.0 | 0.20.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1101]: https://github.com/spencerbeggs/effected/pull/1101

## 0.28.0

### Features

#### `ActionManifest`

- `ActionManifest` decodes an `action.yml` through `read`, `decode` and `decodeResult`. The result covers inputs with their defaults, outputs, branding, and the `node`, `composite` or `docker` `runs` block. Closes #856.

- `runnerInputs` builds the input environment a real runner builds for a node or docker action. Every declared input appears under its `INPUT_` variable with the supplied value, its manifest default or `""`, and undeclared supplied names pass through as the runner passes them. Use it as the baseline for input tests.

- `diff` reports the inputs and outputs that your code and the manifest disagree on.

#### `ActionInput.recording`

- `ActionInput.recording(env)` records which inputs a program reads, which is the code side of the comparison `ActionManifest.diff` makes. [#1098][#1098]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.1.1 | 0.2.0 |
| @effected/github | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/markdown | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.26.1 | 0.26.2 |
| @effected/semver | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/walker | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/yaml | dependency | added | — | 0.25.1 |

[#1098][#1098]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1098]: https://github.com/spencerbeggs/effected/pull/1098

## 0.27.0

### Breaking Changes

- `ActionLoggerShape` has a new required member `heading(name, effect)`, which writes the `▸ name` header without changing group depth. Custom implementations must add it; `makeTest`, `layerTest` and `layerSilent` already provide it.
- `OidcTokenIssuer.layer` now requires `ActionOutputs` as well: its requirements widen to `ActionEnvironment | HttpClient | ActionOutputs`.
- Every live-issued OIDC token (`token` and `claims`) now emits one `::add-mask::` at issuance. Test doubles mask nothing.

### Features

- `ActionLogger.group` depth is keyed by `WorkflowCommand.groupDepthKey`, shared with `@effected/cli` so rendering inside a group is aware of its depth. [#1091][#1091]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.23.1 | 0.24.0 |
| @effected/github-commands | dependency | updated | 0.6.1 | 0.6.2 |
| @effected/markdown | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/npm | dependency | updated | 0.26.0 | 0.26.1 |
| @effected/sbom | dependency | updated | 0.15.1 | 0.16.0 |
| @effected/semver | dependency | updated | 0.16.0 | 0.17.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1091]: https://github.com/spencerbeggs/effected/pull/1091

## 0.26.0

### Breaking Changes

#### Nested log groups

- The runner does not nest `::group::` commands. `ActionLogger.group` now writes the group command only at the outermost level; a nested group writes a single `▸ <name>` header line instead of a second `::group::`/`::endgroup::` pair. The log shape changes for any action that nests groups.

### Features

- `ActionsRegistryCredential.workload` mints the npm workload credential, masks both values and returns it.
- `OidcTokenIssuer.recording` is a test double that records the audiences it was asked for. [#1066][#1066]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.23.0 | 0.23.1 |
| @effected/github-commands | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/jwt | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/markdown | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/npm | dependency | updated | 0.25.0 | 0.26.0 |
| @effected/oidc | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/sbom | dependency | updated | 0.15.0 | 0.15.1 |
| @effected/semver | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/templates | dependency | updated | 0.14.0 | 0.14.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1066]: https://github.com/spencerbeggs/effected/pull/1066

## 0.25.0

### Breaking Changes

#### `OidcClaims` is removed

- `OidcTokenIssuer.claims`, `OidcTokenIssuer.layerFor` and `OidcTokenIssuer.unsignedTokenFor` now use `ActionsOidcClaims` from `@effected/github`, the same class `ActionsOidc.verify` returns. Replace `OidcClaims` with `ActionsOidcClaims`; its fields are camel-cased (`jobWorkflowRef` where `job_workflow_ref` was) and its ids (`repositoryId`, `runId`, `runAttempt` and the rest) are integers rather than strings. A test double built with `layerFor` must now also supply `sub`, `aud`, `actor`, `actorId`, `repositoryOwner`, `exp` and `iat`.

#### `BlobStore.layerS3` requires core `Crypto`

- The S3 store now signs requests with `@effected/crypto`'s SigV4 and the package's private signer is gone. `layerS3` therefore needs core `Crypto` in its requirements; provide the platform's `Crypto` layer.

#### `BlobStoreError` gains `invalidKey`

- A key with a `.` or `..` path segment cannot be sent as signed, because every URL parser collapses those segments, so the S3 store now refuses it before sending with reason `invalidKey`. Code that switches exhaustively on `BlobStoreError.reason` must handle the new case.

### Bug Fixes

- A `BlobStore.layerS3` key containing `!'()*` is now requested at its encoded path: the store sends exactly the path and query that SigV4 signed, so they match what S3 sees.
- `ToolInstaller` reads the runner architecture from `RUNNER_ARCH`, mapping X86 to `ia32` and ARM to `arm`, instead of the process architecture.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/crypto | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/github | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/npm | dependency | updated | 0.24.0 | 0.25.0 |
| @effected/oidc | dependency | updated | 0.0.0 | 0.1.0 |
| @effected/sbom | dependency | updated | 0.14.0 | 0.15.0 |

### Maintenance

- S3 credentials pass through `Secret.mask`, and no trace headers are sent to the S3 store.
- Artifact expiry follows `Clock`, so a test clock controls it.
- Action inputs and external JSON are decoded with Schema.
- `node:crypto` is confined to `internal/digest.ts`, which closes #767. [#1051][#1051]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1051]: https://github.com/spencerbeggs/effected/pull/1051

## 0.24.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/github-commands | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/glob | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/markdown | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/npm | dependency | updated | 0.23.0 | 0.24.0 |
| @effected/sbom | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/semver | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/templates | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/walker | dependency | updated | 0.18.0 | 0.19.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.6 [#1039][#1039]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1039]: https://github.com/spencerbeggs/effected/pull/1039

## 0.23.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.18.0 | 0.19.0 |

## 0.23.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.20.0 | 0.21.0 |
| @effected/github-commands | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/glob | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/markdown | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/npm | dependency | updated | 0.22.0 | 0.23.0 |
| @effected/sbom | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/semver | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/templates | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/walker | dependency | updated | 0.17.0 | 0.18.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.5 [#1019][#1019]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1019]: https://github.com/spencerbeggs/effected/pull/1019

## 0.22.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.19.0 | 0.20.0 |
| @effected/github-commands | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/glob | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/markdown | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/npm | dependency | updated | 0.21.0 | 0.22.0 |
| @effected/sbom | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/semver | dependency | updated | 0.12.0 | 0.13.0 |
| @effected/templates | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/walker | dependency | updated | 0.16.0 | 0.17.0 |

### Maintenance

- Upgrades core Effect library dependencies to v4.0.4 [#1008][#1008]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1008]: https://github.com/spencerbeggs/effected/pull/1008

## 0.21.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/github-commands | dependency | updated | 0.2.2 | 0.3.0 |
| @effected/glob | dependency | updated | 0.10.1 | 0.11.0 |
| @effected/markdown | dependency | updated | 0.15.2 | 0.16.0 |
| @effected/npm | dependency | updated | 0.20.1 | 0.21.0 |
| @effected/sbom | dependency | updated | 0.10.2 | 0.11.0 |
| @effected/semver | dependency | updated | 0.11.1 | 0.12.0 |
| @effected/templates | dependency | updated | 0.10.1 | 0.11.0 |
| @effected/walker | dependency | updated | 0.15.1 | 0.16.0 |
| effect | peerDependency | updated | 4.0.2 | ^4.0.3 |

- Effect 4.0.3 advance: the `effect` peer and catalog move from the exact `4.0.2` hold back to `^4.0.3`. No API change. [#1000][#1000]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1000]: https://github.com/spencerbeggs/effected/pull/1000

## 0.20.4

### Bug Fixes

- Republished with every `effect` and `@effect/*` version pinned exactly to `4.0.2`, both peer and dependency ranges.

- On 2026-10-10, every `@effect/*` package published at `4.0.3`, but `effect@4.0.3` itself never reached npm (Effect-TS/effect#8994). The 4.0.3 packages require `effect ^4.0.3`. A caret range on any of them therefore resolves a 4.0.3 package next to `effect@4.0.2`, and the program crashes when it imports them. Exact pins keep a fresh install of any kit package on a matched set until `effect@4.0.3` is available. [#997][#997]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.17.0 | 0.18.0 |
| @effected/github-commands | dependency | updated | 0.2.1 | 0.2.2 |
| @effected/glob | dependency | updated | 0.10.0 | 0.10.1 |
| @effected/markdown | dependency | updated | 0.15.1 | 0.15.2 |
| @effected/npm | dependency | updated | 0.20.0 | 0.20.1 |
| @effected/sbom | dependency | updated | 0.10.1 | 0.10.2 |
| @effected/semver | dependency | updated | 0.11.0 | 0.11.1 |
| @effected/templates | dependency | updated | 0.10.0 | 0.10.1 |
| @effected/walker | dependency | updated | 0.15.0 | 0.15.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#997]: https://github.com/spencerbeggs/effected/pull/997

## 0.20.3

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/github-commands | dependency | updated | 0.2.0 | 0.2.1 |

## 0.20.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.15.1 | 0.16.0 |

## 0.20.1

### Bug Fixes

- On Windows, `PackageManagerInstaller` now writes an extensionless `#!/bin/sh` Git Bash shim beside every `.cmd` package-manager shim. Git Bash does not apply `PATHEXT`, so a `shell: bash` workflow step could not resolve a bare `pnpm` against the `.cmd`-only `binDir` and failed with `command not found` (exit 127). The sibling renders its target path with forward slashes, applies the same node-vs-direct rule as the `.cmd` — including pnpm 12's native-binary/alias distinction — and the cache-hit regeneration path adds a missing sibling file by file without rewriting a `.cmd` a previous writer owns. POSIX shim writing is unchanged. [#949][#949]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github-commands | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/sbom | dependency | updated | 0.10.0 | 0.10.1 |

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) for their contributions!

[#949]: https://github.com/spencerbeggs/effected/pull/949

## 0.20.0

### Breaking Changes

#### `ActionLogger` neutralizes plain log text

- `ActionLogger.layerLogger` writes `Effect.log*` text at `Info` and above as plain step output, and the runner reads every line of it. That text is now neutralized, so a message carrying `::add-mask::` or `##[` is no longer a workflow command. The same applies to the buffered transcript a step replays, the failure line `withStep` prints, and a detached `ActionOutputs.setFailed` message.

- A program that deliberately wrote a command through `Effect.logInfo("::…")` must now use the service's own methods (`group`, `notice`, annotations, `setFailed`, `setSecret`), which are unaffected. `ActionLogger.layer` installs no logger of its own, so install both `ActionLogger.layer` and `ActionLogger.layerLogger` (as `Action.run` does) for log text to be neutralized.

- The kit now builds on and peers stable `effect` `^4.0.0`, in place of an exact release-candidate pin. Move `effect` and every `@effect/*` package to the same `4.x` version in one install: Effect releases them together at one version. A package from this release cannot share an install with an `effect` release candidate. The peer is a caret range, so later `4.x` releases of Effect satisfy the kit without a kit release.

- Kit exports are unchanged. A consumer moving to stable `effect` meets these changes in its own code:

  - `Array`, `Chunk`, `Effect` and `Record` `partition`, their `separate` helpers and `Option.partitionMap` return `[successes, failures]`. Where both sides share a type, the reversed destructuring still compiles, so search for every call.
  - `Schema.brand` takes one identifier and is type-only: the identifier is not stored on the AST and does not survive `SchemaRepresentation`. Compose distinct brands by applying `brand` more than once.
  - `TestSchema`'s round-trip assertion is `verifyRoundTrip`, with Effect forms `succeedEffect`, `failEffect` and `verifyRoundTripEffect`.
  - Effect marks some APIs `@stability unstable`: those may change in a minor Effect release. Untagged APIs follow semver.

### Features

- `WorkflowCommand` and `AnnotationProperties` moved to the new pure package `@effected/github-commands`, which this package now depends on. They are still exported from `@effected/github-actions`, so existing imports keep compiling. Import `CommandNeutralizer` from `@effected/github-commands` to defang text you write to the log by another route. [#905][#905]

### Documentation

- Every exported construct's TSDoc was reviewed against the current API. Summaries open with what the construct does, error channels and requirements are stated, examples use real imports and compile, and links resolve. Comments that described options, errors or defaults the code does not have were corrected. [#910][#910]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/glob | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/markdown | dependency | updated | 0.14.0 | 0.15.0 |
| @effected/npm | dependency | updated | 0.19.1 | 0.20.0 |
| @effected/sbom | dependency | updated | 0.9.1 | 0.10.0 |
| @effected/semver | dependency | updated | 0.10.1 | 0.11.0 |
| @effected/templates | dependency | updated | 0.9.1 | 0.10.0 |
| @effected/walker | dependency | updated | 0.14.1 | 0.15.0 |
| @effected/github-commands | dependency | added | — | 0.1.0 |

[#905][#905]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#905]: https://github.com/spencerbeggs/effected/pull/905

[#910]: https://github.com/spencerbeggs/effected/pull/910

## 0.19.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.13.0 | 0.14.0 |

## 0.19.0

### Features

- `Action.run` honours step debugging: when `RUNNER_DEBUG=1`, it lowers `References.MinimumLogLevel` to `Debug` for the whole program, so `Effect.logDebug` from the action or any library it calls renders as a `::debug::` line. It only ever lowers the level, so a `layer` that sets `Trace` keeps it. Opt out with `Action.run(program, { stepDebugLogLevel: false })`. [#878][#878]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#878]: https://github.com/spencerbeggs/effected/pull/878

## 0.18.1

### Bug Fixes

- JSON Schemas derived from this package's schemas carry their string `pattern` again. Effect's JSON Schema export emits a `Schema.isPattern` check as `pattern` only when its regular expression has the `u` flag, and without it the pattern was dropped silently, leaving a bare `{ "type": "string" }`. Decoding was never affected. Every pattern in the package now has the `u` flag, which does not change what it accepts. [#866][#866]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/sbom | dependency | updated | 0.9.0 | 0.9.1 |
| @effected/semver | dependency | updated | 0.10.0 | 0.10.1 |
| @effected/templates | dependency | updated | 0.9.0 | 0.9.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#866]: https://github.com/spencerbeggs/effected/pull/866

## 0.18.0

### Breaking Changes

- The kit now builds on and peers `effect` `4.0.0-rc.118`, pinned exactly. Consumers must move `effect` and every `@effect/*` package to `4.0.0-rc.118` in the same install. Effect removed the `effect/unstable/*` export paths in this release, so an `@effected` package built on rc.118 cannot share an install with `effect` rc.117.

- Moving the pin also closes a fresh-install failure on rc.117. `@effect/platform-node@4.0.0-rc.117` depends on `@effect/platform-node-shared` with a caret, so an install without a lockfile paired the rc.118 shared package with `effect` rc.117 and failed at startup with `ERR_MODULE_NOT_FOUND`.

- Consumers moving to this release: effect removed the `effect/unstable/*` export paths (imports become `effect/<module>`), moved `Arbitrary` to `effect`, split `effect/Encoding` into `effect/encoding/Base64`, `Base64Url` and `Hex`, and renamed the `Schema` range and string checks (`isLengthBetween` → `isBetweenLength`, `isStartsWith` → `isStartingWith`, and so on). Kit exports are otherwise unchanged; the kit's own imports moved onto the new paths. [#864][#864]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/glob | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/markdown | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/npm | dependency | updated | 0.18.0 | 0.19.0 |
| @effected/sbom | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/semver | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/templates | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/walker | dependency | updated | 0.12.0 | 0.13.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#864]: https://github.com/spencerbeggs/effected/pull/864

## 0.17.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.12.1 | 0.13.0 |
| @effected/npm | dependency | updated | 0.17.0 | 0.18.0 |

## 0.17.0

### Features

#### Expected integrity beside the pin

- `PackageManagerInstallOptions` gains `integrity`: the expected corepack-form hash of the manager's own artifact, supplied beside a bare pin instead of in its `+<integrity>` tail. Convert a lockfile or registry SRI with `CorepackIntegrityHash.fromSri`. The option counts exactly as a pin integrity does:

- The artifact is verified against it, and the unverified-download warning is not logged.

- It satisfies `requireIntegrity`.

- A tool-cache hit is answered without re-verifying.

- When the pin also carries an integrity and the two differ, the install fails with `integrityMismatch` before any cache lookup or download. `expected` is the option, and `subject` names the pin's value. An option that is not in corepack form, such as an unconverted SRI string, fails there too with `integrityMismatch`: no `expected` or `actual` is set, and `subject` says the option is not a corepack hash.

#### Lockfile integrity for pnpm's native binary

- `PackageManagerInstallOptions` gains `nativeIntegrity`: expected Subresource Integrity strings keyed by bare native-package name (`"@pnpm/exe.linux-x64"`), usually read straight from `pnpm-lock.yaml`. For pnpm 12 and later, the installer verifies the host's `@pnpm/exe.<target>` tarball against that entry instead of the registry packument. The packument is then never requested, so a tarball-only mirror now works.

- The option fails closed:

- No entry for the host's package fails with `integrityMissing`, and `subject` names the package.

- An entry with no usable SRI fails with `integrityMismatch`, and `subject` names the package.

- A tarball that hashes to anything else fails with `integrityMismatch`, and `subject` names the tarball url.

- Pins with no native overlay ignore it. Without the option, behaviour is unchanged. [#843][#843]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.16.0 | 0.17.0 |
| @effected/sbom | dependency | updated | 0.8.0 | 0.8.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#843]: https://github.com/spencerbeggs/effected/pull/843

## 0.16.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.12.0 | 0.13.0 |

## 0.16.0

### Features

- Upgrades core Effect to `rc-117` [#812][#812]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/glob | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/markdown | dependency | updated | 0.11.0 | 0.12.0 |
| @effected/npm | dependency | updated | 0.15.0 | 0.16.0 |
| @effected/sbom | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/semver | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/templates | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/walker | dependency | updated | 0.11.0 | 0.12.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#812]: https://github.com/spencerbeggs/effected/pull/812

## 0.15.0

### Features

#### `ActionInput.literals` for enum-shaped inputs

- A `Config<L[number]>` accessor for an input that must be one of a closed set of strings. The match is exact — no trimming, no case folding — and a present value outside the set fails with a `ConfigError` naming the input, the value and the allowed set. Composes with `Config.withDefault` like the other accessors:

```ts
import { ActionInput } from "@effected/github-actions";
import { Config } from "effect";

// Config<"commit" | "pr">
const mode = ActionInput.literals("mode", ["commit", "pr"]).pipe(Config.withDefault("commit"));
```

- `ActionInput.schema`'s docs now point at `Config.option` for an optional JSON input.

#### `ToolInstallerShape.cachePath`

- `cachePath(tool, version)` answers the final tool-cache path a `cacheDir`/`cacheFile` call for `tool@version` will land at, without performing any IO. A caller that must write the final path into a staged tree before the swap — a shim naming its own cached entry — reads this instead of re-deriving the cache root and arch itself. `ToolInstaller.makeTest` provides a default implementation. `PackageManagerInstaller` now asks the installer for the shim destination instead of deriving it a second time, so the `cacheFailed` failure for a diverged cache destination can no longer occur and has been removed.

#### `DetachedSpawnOptions.base`

- `base` is the environment `spawn` merges `env` over, defaulting to `process.env` as before. Passing it gives a spawned child a fully controlled environment — useful for a test asserting exactly what the child sees, or a worker that must not inherit the action's secrets.

### Bug Fixes

#### `Artifact.download`/`unzip` no longer fails extracting into a non-empty directory on Windows

- The Windows extraction path now uses the three-argument `ZipFile.ExtractToDirectory(source, destination, $true)` overload, which overwrites existing files, and captures the underlying .NET exception text to stderr on failure. Previously the two-argument overload refused to overwrite and failed with an empty error message.

#### Windows `Artifact.upload` preserves subdirectory structure and honours `compressionLevel`

- The Windows pack drove `Compress-Archive -Path` with individual file paths, which stores every entry under its bare file name — `dir\b.txt` landed as `b.txt`, and same-named files in different directories collided — and expands `[`/`]` as wildcards, so a literal `report[1].txt` failed the upload. It now drives .NET's `ZipFile` directly, naming each entry explicitly from its path relative to `rootDirectory`, so a Windows archive has the same structure as the POSIX `zip -qr` one. `compressionLevel`, previously ignored on Windows, now maps onto .NET's `CompressionLevel` (`0` `NoCompression`, `1..3` `Fastest`, `4..8` `Optimal`, `9` `SmallestSize`). [#805][#805]

#### `CacheKey.matchingFiles` follows symlinked directories, matching the runner's `hashFiles()`

- The `descend` walk now runs with `followSymlinks: true`, so a file reachable only through a symlinked directory contributes to the cache key — `@actions/glob` (the runner's `hashFiles()`) follows links by default (`followSymbolicLinks: true`), and the previously documented knowing divergence silently produced a different key than the runner for such a workspace. `descend`'s per-branch `traversalChain` cycle guard keeps link loops finite, and — as with `@actions/glob` — a link resolving outside the workspace is followed: the "never hash a file outside the workspace" property is lexical (literals climbing above it are dropped), not physical through links. [#781][#781]

### Performance

#### `ToolInstaller.cacheDir` renames the toolchain into the cache

- `cacheDir` now moves its source directory into the tool cache with a rename instead of a recursive copy. On hosted runners `RUNNER_TEMP` and `RUNNER_TOOL_CACHE` share a filesystem, so installing an extracted toolchain is O(1) regardless of its size. A cross-filesystem source (`EXDEV`) falls back to the previous copy; any other rename failure is still reported as `cacheFailed` rather than masked by a copy.

- **Behaviour change:** `cacheDir` now **consumes** `source` — after a successful call the directory no longer exists at its original path (moved, or copied and then removed). Write everything the cached entry must contain into the source before calling `cacheDir`, and read nothing from it afterwards. `PackageManagerInstaller` already followed that ordering; `cacheFile` is unchanged and still copies. [#804][#804]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/walker | dependency | updated | 0.10.0 | 0.11.0 |

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) and [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#781]: https://github.com/spencerbeggs/effected/pull/781

[#804]: https://github.com/spencerbeggs/effected/pull/804

[#805]: https://github.com/spencerbeggs/effected/pull/805

## 0.14.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.116`

- Every package's `effect` peer moves from `4.0.0-rc.115` to `4.0.0-rc.116`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. No `@effected` API changes shape on this advance; the kit itself needed one edit (`Stream.scan` now takes a lazy initial state, met once in `@effected/jsonl`'s `Journal.projection`). A consumer that upgrades meets the rc.116 renames on its own code:

- `SchemaTransformation.make` is `makeTransformation`, and `Transformation#compose` is the dual standalone `SchemaTransformation.composeTransformation`.

- `SchemaGetter.Getter` is a tagged union exposing only `pipe`: `new SchemaGetter.Getter`, `onSome` and `onNone` are gone in favour of `SchemaGetter.map` / `compose` / `run` and `transformEffect` / `transformOptionalEffect`.

- `Stream.scan` and `Stream.scanEffect` take `() => initial`; `Stream.partition` returns `[passes, fails]`; `Stream.mapBoth` takes `onElement` / `onError`.

- `Effect.orElseSucceed` passes the error to its fallback and `Effect.isEffect` narrows to `Effect<unknown, unknown, unknown>`.

- `ByteSize.Input` string literals are checked at compile time; parse external strings with `ByteSize.fromString`.

- Arbitrary shrinking changed, so property-test replay tokens recorded at rc.115 no longer reproduce.

### Documentation

#### The Claude Code and Copilot plugins teach the rc.116 surface

- The `effect-v4-schema` transformation reference composes transformations with `SchemaTransformation.composeTransformation` and describes the `Getter` surface rc.116 left behind; the source-lookup and testing skills report rc.116 as the kit's pin and the two-copy lockfile shape the bridge now produces (`rc.115` for the toolchain, `rc.116` for the kit); the session-start briefing reports rc.116.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.10.2 | 0.11.0 |
| @effected/glob | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/markdown | dependency | updated | 0.10.1 | 0.11.0 |
| @effected/npm | dependency | updated | 0.14.2 | 0.15.0 |
| @effected/sbom | dependency | updated | 0.6.2 | 0.7.0 |
| @effected/semver | dependency | updated | 0.7.1 | 0.8.0 |
| @effected/templates | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/walker | dependency | updated | 0.9.1 | 0.10.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | devDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |
| effect | peerDependency | updated | 4.0.0-rc.115 | 4.0.0-rc.116 |

### Maintenance

#### The rc.115 `packageExtensions` bridge is retired

- The toolchain (`@savvy-web/tsdown-plugins`, `rolldown-pnpm-config`, `@vitest-agent/*`) has republished declaring `effect` and its `@effected/*` inputs as regular dependencies, so the workspace no longer needs the `packageExtensions` block that pinned them by hand. Its ten keys named versions no longer installed and the lockfile diff on removal was the checksum line alone. Nothing published changes; this is the workspace's own install shape. [#792][#792]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#792]: https://github.com/spencerbeggs/effected/pull/792

## 0.13.4

### Documentation

- Verified `PackageManagerInstaller` support for npm 12 (12.0.2) and npm 11 (11.19.1) provisioning, and documented that the installer provisions exactly the pinned version without checking the artifact's `engines.node` against the runner's node — an incompatible pin still installs and runs, with npm itself warning on invocation. [#785][#785]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.14.1 | 0.14.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#785]: https://github.com/spencerbeggs/effected/pull/785

## 0.13.3

### Bug Fixes

- Fixes closure issues in all packages.

#### Runner-file names may no longer carry the parser separators `=` and `<<` or end in `<`

- `isUsableName` now refuses a name containing `=` or `<<`, or ending in `<`, so `ActionOutputs.set` / `exportVariable` / `setJson` fail typed with `InvalidOutputNameError` and `ActionState.save` fails typed with `writeFailed` instead of appending a block the runner would misparse. The runner's file-command parser reads each line up to its first `=` or `<<`, whichever comes first: a name carrying `=` parses as a `key=value` property before the block ever opens, and a name carrying `<<` splits at the wrong delimiter — either way every entry after the malformed block is corrupted. A name ending in `<` corrupts the composed header the same way (`a<` writes `a<<<DELIM`, whose first `<<` matches one character early, leaving a delimiter the terminating line can never match); an interior `<` remains accepted.

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.10.1 | 0.10.2 |
| @effected/glob | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/markdown | dependency | updated | 0.10.0 | 0.10.1 |
| @effected/npm | dependency | updated | 0.14.0 | 0.14.1 |
| @effected/sbom | dependency | updated | 0.6.1 | 0.6.2 |
| @effected/semver | dependency | updated | 0.7.0 | 0.7.1 |
| @effected/templates | dependency | updated | 0.6.0 | 0.6.1 |
| @effected/walker | dependency | updated | 0.9.0 | 0.9.1 |

### Thanks

Thanks to [@fuleinist](https://github.com/fuleinist) and [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.13.2

### Bug Fixes

- `PackageManagerInstaller` now provisions pnpm 12 correctly. pnpm's registry package is a wrapper whose `pnpm` bin is a shebang-less placeholder, replaced at install time by a native binary shipped as an `@pnpm/exe.<os>-<arch>[-musl]` optional dependency. The installer detects that layout from the manifest (never the major version), downloads the host's `@pnpm/exe.*` tarball from the same registry, verifies it fail-closed against the packument's `dist.integrity`, and copies the executable over the placeholder in the cached entry.

- Shims now follow their target: Node scripts run under `node`, executables and shell aliases are exec'd directly.

- A cached entry still holding the placeholder from an earlier install is reinstalled over.

- Previously, pinning pnpm >= 12 failed at first use with `SyntaxError: Invalid or unexpected token`, because Node was handed the shell placeholder instead of the native binary. The error union and `install` signature are unchanged; pnpm 11 and npm/yarn/bun provisioning are unchanged. [#774][#774]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#774]: https://github.com/spencerbeggs/effected/pull/774

## 0.13.1

### Bug Fixes

- `ActionState.save` refuses a key that cannot open a `GITHUB_STATE` heredoc block (one containing a line break) with a typed `writeFailed` error instead of writing a value that corrupts every entry after it — the same guard `ActionOutputs` already enforced.
- `BlobStoreError` with `reason: "refused"` from the GitHub-cache `BlobStore` backend now carries a `detail` field naming the RPC method, matching the cache and artifact errors, which already did. [#758][#758]

### Performance

- `CacheKey.matchingFiles` now walks the workspace with `@effected/walker` instead of enumerating every entry: each include pattern is expanded from its own literal prefix (a literal include costs one `stat`, never a walk), matching only files, with nothing pruned implicitly (parity with the runner's `hashFiles()`). An absent `workspace` still fails typed; an absent literal is a miss, while a literal that exists but cannot be read is a typed `CacheKeyReadError`, and a literal that climbs above the workspace is dropped. One knowing divergence: `descend` never enters a symlinked directory (cycle safety), where `@actions/glob` follows links, so a file reachable only through a symlinked directory no longer contributes to the key.
- `Artifact.upload` and `Artifact.download` each spawn their archiver (`zip`/`unzip` on Linux/macOS, `Compress-Archive`/`ExtractToDirectory` on Windows) once, reading its output and exit code from that single spawn — the same pattern `ActionCache` and `ToolInstaller` already used.
- `ManagedDocument` scans a document's text once per instance instead of re-scanning on every region accessor.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#758]: https://github.com/spencerbeggs/effected/pull/758

## 0.13.0

### Features

- New `ActionOutputs.recording()` test double: every member journals a `RecordedOutput { member, name?, value }` in call order, with `setJson` recording the schema-encoded JSON text — what a later step's `steps.<id>.outputs.<name>` expression would actually read:

```ts
import { ActionOutputs } from "@effected/github-actions";

const { layer, entries } = ActionOutputs.recording();
// provide `layer`, run the program, then:
entries(); // ReadonlyArray<RecordedOutput>, in call order
```

### Bug Fixes

- `ActionOutputs.makeTest` and `layerTest` now always run the typed schema encode on `setJson` before calling any supplied override, so a `setJson` override that ignores `schema` can no longer let a value/schema drift pass silently — it now fails typed with `OutputEncodeError` exactly as the real layer would. A test relying on the old bypass now fails until the override (or the value) is corrected. [#708][#708]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/sbom | dependency | updated | 0.6.0 | 0.6.1 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#708]: https://github.com/spencerbeggs/effected/pull/708

## 0.12.0

### Breaking Changes

#### The whole kit tracks Effect `4.0.0-rc.115`

- Every package's `effect` peer moves from `4.0.0-rc.112` to `4.0.0-rc.115`. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it. This advance is the first whose Effect changes are not source-compatible with the previous pin, so a consumer that upgrades meets the same renames the kit did:

- `SchemaTransformation.transformOrFail` and `SchemaGetter.transformOrFail` are `transformEffect`.

- The `Config` constructors are PascalCase (`Config.String`, `Config.Redacted`, `Config.Int`, `Config.Boolean`, …) and `Config.mapOrFail` is `Config.mapEffect`.

- `FileSystem.Size` and `FileSystem.SizeInput` are gone in favour of the `ByteSize` module: `File.Info.size` is a `ByteSize`, `File.seek` takes a `bigint`, `read`/`write` return a `number`.

- The fast-check bridge (`effect/testing/FastCheck`, `Schema.toArbitrary`, the `fastCheck` property-test option) is removed in favour of `effect/unstable/arbitrary/Arbitrary`; `it.effect.prop` takes `arbitrary: { runs, size, seed, … }`.

#### `@effected/schemastore` documents are open unless told otherwise

- `Schema.ToJsonSchemaOptions.additionalProperties` became `onExcessProperty: "ignore" | "error"` upstream, and its default now mirrors the decoder's: generated object schemas carry `additionalProperties: true` unless `jsonSchema: { onExcessProperty: "error" }` is passed. `StoreDocument.fromSchema` passes the option through unchanged, so a document that was closed by default at rc.112 is open by default now. Pass `onExcessProperty: "error"` to keep a closed document; a generator that silently disagreed with the decoder it is paired with would be the worse default.

#### `@effected/memfs` seeks before the start of a file fail

- `File.seek` gained a `PlatformError` channel upstream, and memfs now matches Node: a seek whose resulting position would be negative fails with `BadArgument` ("Cannot seek before the start of the file") and leaves the cursor unchanged, where it previously stored the negative position and failed on the next read. No memfs-declared type changes; the `File`/`File.Info` shape changes are Effect's own, reaching consumers through the peer.

### Documentation

#### A `Schema.Class` root is annotated on the `Struct` it wraps

- [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084), which the rc.112 notes carried as an open limitation, was closed upstream as by design: annotations passed as `Schema.Class`'s second argument sit on the class node, while the `$defs` entry is generated from the encoded fields `Struct`. Annotate that `Struct` — `Schema.Class<X>("X")(Schema.Struct({ … }).annotate({ title, description, "x-taplo": … }))` — and every key reaches the document. `@effected/schemastore`'s design doc and context files now state the rule instead of the limitation.

#### The Claude Code and Copilot plugins teach the rc.115 surface

- The `effect-v4-schema`, `effect-v4-testing` and `effect-v4-module-index` skills describe the native `Arbitrary` module in place of the fast-check bridge, including the migration traps met on this advance: the `size` clamp (default 10) that silently shrinks a property's string and array domains, the `-0` the generator's near-zero bias emits for an unbounded `Schema.Int` or any `Schema.Number`, which JSON and YAML cannot round-trip, and the absence of `oneof`/`constantFrom`/`array` combinators. `ByteSize` has a module-index row, the `Config` and CLI constructors are shown in their PascalCase spellings, and the session-start briefing reports rc.115 as the kit's pin. [#686][#686]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/glob | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/markdown | dependency | updated | 0.9.2 | 0.10.0 |
| @effected/npm | dependency | updated | 0.13.0 | 0.14.0 |
| @effected/sbom | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/templates | dependency | updated | 0.5.0 | 0.6.0 |
| @effect/platform-node | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| @effect/tsgo | devDependency | updated | 0.41.0 | 0.45.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | devDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |
| effect | peerDependency | updated | 4.0.0-rc.112 | 4.0.0-rc.115 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#686]: https://github.com/spencerbeggs/effected/pull/686

## 0.11.0

### Breaking Changes

#### `@effected/schemastore` no longer ships `AnnotationCarriers`

- `AnnotationCarriers` and `CarrierDepthExceededError` are removed, and the module is deleted.

- Effect `4.0.0-rc.112` ("Make JSON Schema dialect conversions preserve custom keywords") changed the Draft-07 lowering to carry unknown and custom keywords through as opaque values, in place — including across the tuple coordinate moves (`prefixItems[i]` to `items[i]`, and a trailing `items` to `additionalItems`). The post-lowering re-graft those symbols performed is therefore redundant, and **emitted documents are unchanged**.

- If you imported either symbol, delete the call: annotate a schema node and the key now reaches the document on its own.

#### `StoreDocument` and `SchemaPipeline` error channels are wider

- `StoreDocument.fromSchema`, `StoreDocument.fromSchemaResult`, and `SchemaPipeline.run` / `check` / `runOne` / `checkOne` can now fail with `UndeclaredAnnotationKeyError`. Callers matching exhaustively on the error channel need one new branch.

### Features

#### `@effected/schemastore` refuses undeclared annotation keys instead of dropping them

- `StoreDocument.fromSchema` now fails with the new `@public` `UndeclaredAnnotationKeyError` — carrying the document's `$id` and every offending key — when a caller-supplied `includeAnnotationKey` admits a key outside the declared keyword families (the vscode set, `x-taplo`, `x-tombi-*`, `x-intellij-*`, `x-ai-*`).

- Previously such keys were admitted into the Draft 2020-12 document and silently discarded by the Draft-07 lowering, so the package's compatibility guarantee was really a side effect of a dependency's behavior. Since rc.112 no longer discards them, that guarantee is now enforced by the package itself — and enforced loudly, because a caller who asks for a key and silently does not get it has no way to notice.

- Declared families are still admitted unconditionally, regardless of the caller's predicate.

```ts
// Fails: UndeclaredAnnotationKeyError, keys: ["x-custom"]
yield* StoreDocument.fromSchema(schema, {
  $id: "https://example.com/schemas/tool.json",
  jsonSchema: { includeAnnotationKey: (key) => key === "x-custom" },
});
```

#### The whole kit tracks Effect `4.0.0-rc.112`

- Every package's `effect` peer moves to the new pin. The kit uses exact prerelease pins rather than a caret, so a consumer must move with it.

### Bug Fixes

- `@effected/schemastore`: the `#/definitions` to `#/$defs` `$ref` rewrite no longer descends into declared-family annotation values. A `$ref`-shaped string inside an `x-taplo` or `x-ai-*` payload is opaque advice addressed to a language server, and was being rewritten in transit.
- A known limitation, still open upstream as [Effect-TS/effect#8084](https://github.com/Effect-TS/effect/issues/8084): a `Schema.Class`'s class-level annotations — `title` and `description` as well as the declared families — never reach the emitted document, because core generates the definition from the class's encoded AST. A hoisted `Schema.Struct` keeps its annotations. Annotate a `Schema.Struct` root instead.

### Documentation

#### The Claude Code and Copilot plugins are Effect v4 only

- The v3-to-v4 migration material is retired: the `effect-migrator` agent and the `effect-v4-construct-map` skill are removed, along with the migration framing that ran through the remaining skills. The facts underneath it are kept, restated as statements of what v4 is rather than what changed.

- The SessionStart briefing now states plainly that an agent's recall of Effect is out of date by construction, and routes it to the specialist agents or the skills rather than to a guess. It also reports whether the repo vendors Effect source at `.repos/effect` and whether that pin matches the kit's — a stale vendored tree is worse than none, because it answers confidently and wrongly.

- Several skill claims were re-measured against rc.112 and corrected, including one whose stated mitigation pointed at the wrong signal: for a zero-collection vitest run it is the `Tests: 0/0 passed` line that lies, while the exit code is honest. [#623][#623]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.8.0 | 0.9.0 |
| @effected/glob | dependency | updated | 0.4.0 | 0.5.0 |
| @effected/markdown | dependency | updated | 0.8.1 | 0.9.0 |
| @effected/npm | dependency | updated | 0.12.1 | 0.13.0 |
| @effected/sbom | dependency | updated | 0.4.4 | 0.5.0 |
| @effected/templates | dependency | updated | 0.4.0 | 0.5.0 |
| @effect/tsgo | devDependency | updated | 0.36.5 | 0.41.0 |
| @effect/vitest | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | devDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |
| effect | peerDependency | updated | 4.0.0-rc.109 | 4.0.0-rc.112 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#623]: https://github.com/spencerbeggs/effected/pull/623

## 0.10.2

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.7.0 | 0.8.0 |

## 0.10.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/markdown | dependency | updated | 0.6.3 | 0.7.0 |
| @effected/sbom | dependency | updated | 0.4.2 | 0.4.3 |

## 0.10.0

### Breaking Changes

#### Four error classes split into per-reason tagged unions

- `DetachedProcessError`, `CacheKeyError`, `BlobEnvelopeError` and `ActionOutputError` were each a single `Schema.TaggedError` with a `reason` field. Each is now a **type alias for a union of dedicated error classes**, one per reason — so a value missing a field the reason requires (a pid, a path) is a compile error instead of a message rendering `"undefined"`.

```ts
// before
if (error.reason === "invalidPid") { ... }

// after
if (error._tag === "InvalidPidError") { ... }
```

| Old shape | New members |
| :-- | :-- |
| `DetachedProcessError` | `DetachedLogUnavailableError`, `DetachedSpawnFailedError`, `InvalidPidError`, `DetachedSignalFailedError`, `DetachedNotReadyError` |
| `CacheKeyError` | `CacheKeyReadError`, `CacheKeyBadPatternError` |
| `BlobEnvelopeError` | `NotABlobEnvelopeError`, `TruncatedBlobEnvelopeError`, `UnsupportedBlobEnvelopeVersionError`, `BlobMetadataDecodeError`, `BlobMetadataEncodeError` |
| `ActionOutputError` | `RunnerFileUnavailableError`, `RunnerFileWriteError`, `InvalidOutputNameError`, `OutputEncodeError`, `DetachedOutputError` |

- The union type names (`DetachedProcessError`, `CacheKeyError`, `BlobEnvelopeError`, `ActionOutputError`) are unchanged and still exported, so a signature typed against them keeps compiling — only a narrowing `switch`/`if` on `.reason` needs to move to `._tag`.

#### `Blob<A>` renamed to `StoredBlob<A>`

- `BlobStore`'s stored-value interface is now `StoredBlob<A>`. Update any import or type annotation referencing `Blob`.

#### `ToolInstallerError.subject` is now required

- Previously optional, `subject` is now a required field on `ToolInstallerError` — every construction site must name what failed.

### Features

- `ActionInput.pairs` now rejects a line with an empty key (`=value`, or a bare `=`) unconditionally — an empty key silently produced `{ "": v }`, which could turn into a filter matching nothing with no diagnostic. Pass `{ requireValue: true }` to additionally reject a line with an empty value (`key=`); by default an empty value is still accepted as a legitimate empty string.
- `CacheKey.withNamespace` — prepends a namespace segment (e.g. a cache-bust token) to a key. [#497][#497]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.7.0 | 0.8.0 |
| @effected/npm | dependency | updated | 0.11.1 | 0.12.0 |
| @effected/sbom | dependency | updated | 0.4.1 | 0.4.2 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#497]: https://github.com/spencerbeggs/effected/pull/497

## 0.9.2

### Performance

- `CacheKey.hashFiles` now reads the files it hashes concurrently, bounded at 8 at a time, instead of one after another. Hashing a large pattern set — a lockfile-and-sources cache key, say — no longer serializes on file IO.
  - The digest is unchanged: paths are still sorted and de-duplicated before hashing, and the per-file digests are still folded into the accumulator in sorted order, so a key computed by this version matches one computed by the previous version and by `@actions/glob`'s `hashFiles`. [#409][#409]

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#409]: https://github.com/spencerbeggs/effected/pull/409

## 0.9.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.6.1 | 0.7.0 |
| @effected/npm | dependency | updated | 0.10.0 | 0.11.0 |

## 0.9.0

### Features

- ### Region metadata on `ManagedDocument`
  `withRegions` and `withRegionsResult` now accept an optional third element per entry — `name="value"` attributes carried on the region's marker:
  ```ts
  import { ManagedDocument } from "@effected/github-actions";

  const next = doc.withRegionsResult([
    ["header", "## Validating Release", { at: "2026-08-17T00:00:00Z", runId: "12345" }],
    ["footer", "generated by my-action"],
  ]);
  ```
  - New `entry(key)` returns a region's content and metadata together; `regions` now exposes an always-present `meta` field (`{}` when the marker carries none).
  - Two-element entries are unchanged — metadata is purely additive.
  - New `ManagedDocumentError` kind `"invalidAttribute"` for a metadata name or value the marker grammar rejects.
  - Metadata never participates in region addressability: a region is still found by key alone, so changing its metadata updates it in place. Closes effected#285.

  ### `CheckDocument` staleness guard
  A new `stamp` option lets two runs share one document without a delayed re-run clobbering a newer run's regions:
  ```ts
  import { CheckDocument } from "@effected/github-actions";

  const layer = CheckDocument.layer({
    namespace: "my-action",
    key: "release-validation",
    render: (checks) => [
      /* ... */
    ],
    sink: { write: (rendered) => putComment(rendered), read: getComment },
    stamp: { at: new Date().toISOString(), runId: process.env.GITHUB_RUN_ID ?? "" },
  });
  ```
  - `stamp` is a per-run constant; the sink is now `{ write, read? }` — with both `stamp` and a readable `sink.read` set, each pass reconciles against the live document and a strictly-older run's pass is dropped instead of overwriting a newer run's regions.
  - `CheckDocumentStamp.isAtLeastAsRecent` is the exported total ordering (`at`, then `runId`; equal stamps pass, so a run may always refine its own regions).
  - `flush` now resolves to `"written" | "unchanged" | "stale"` instead of `void`.
  - New `CheckDocumentError` kind `"read"`, for a failed live-document read.
  - A dropped pass logs once at the transition (subsequent drops in the same run log at debug). Closes effected#284.

  Depends on `@effected/templates`'s new marker-attribute support underneath. [#397][#397]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.5.0 | 0.6.0 |
| @effected/templates | dependency | updated | 0.3.0 | 0.4.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#397]: https://github.com/spencerbeggs/effected/pull/397

## 0.8.0

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.4.3 | 0.5.0 |
| @effected/glob | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/markdown | dependency | updated | 0.5.2 | 0.6.0 |
| @effected/npm | dependency | updated | 0.9.0 | 0.10.0 |
| @effected/sbom | dependency | updated | 0.3.1 | 0.4.0 |
| @effected/templates | dependency | updated | 0.2.0 | 0.3.0 |

- | Dependency | Type | Action | From | To |  |
  | :-- | :-- | :-- | :-- | :-- | --- |
  | effect | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 |  |
  | @effect/platform-node | peerDependency | updated | 4.0.0-beta.107 | 4.0.0-rc.109 | [#389][#389] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

[#389]: https://github.com/spencerbeggs/effected/pull/389

## 0.7.0

### Features

- ### `Secret.forProcessEnv`
  Declassifies one secret for the caller to bridge into `process.env` — the third-party-SDK case, under its own auditable name, for an SDK that reads only the ambient environment and cannot take a plaintext argument:
  ```ts
  import { Secret } from "@effected/github-actions";

  const plaintext = yield* Secret.forProcessEnv(theToken); // masks first, then returns plaintext
  process.env.SDK_TOKEN = plaintext;
  ```
  ### `Secret.mask`
  Registers a secret with the runner's log filter and returns nothing — the register-only shape for a credential input that must be redacted from logs whether or not it ends up used:
  ```ts
  yield* Secret.mask(suppliedCredential);
  ```
  ### `DetachedProcess.httpProbe` and a test seam for detached workers
  `DetachedProcess.httpProbe(url)` is a readiness probe for `DetachedProcess.awaitReady`: `true` on a 2xx `GET`, `false` on any transport error or non-2xx response (a refused connection is "not up yet", never a probe failure).

  `DetachedProcess`'s operations are now also reachable as `DetachedProcessOps`, injectable via a new `DetachedProcess.makeTestOps` double — production code takes an optional `DetachedProcessOps` parameter defaulting to `DetachedProcess.ops`, and a test passes only the members it means to observe. Unstubbed members die naming themselves rather than silently succeeding. [#366][#366]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.4.1 | 0.4.2 |
| @effected/sbom | dependency | updated | 0.3.0 | 0.3.1 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#366]: https://github.com/spencerbeggs/effected/pull/366

## 0.6.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.3.0 | 0.4.0 |

## 0.6.0

### Bug Fixes

- Construction/decode failures now throw a generic `"Schema validation failed"` message with the structured `SchemaIssue.Issue` available on `error.cause` — format it with `SchemaIssue.makeFormatterDefault()` for a human-readable report. [#322][#322]

### Refactoring

- Migrated error classes to Effect's renamed `Schema.TaggedError` (was `Schema.TaggedErrorClass`); the call shape is unchanged and no consumer action is required.
- Updated `ActionInput`'s internal `SchemaIssue.InvalidValue` construction to the new `(annotations, input)` argument order (the `Option`-wrapped first argument is gone).

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.2.3 | 0.3.0 |
| @effected/glob | dependency | updated | 0.2.2 | 0.3.0 |
| @effected/markdown | dependency | updated | 0.4.2 | 0.5.0 |
| @effected/npm | dependency | updated | 0.8.3 | 0.9.0 |
| @effected/sbom | dependency | updated | 0.2.3 | 0.3.0 |
| @effected/templates | dependency | updated | 0.1.1 | 0.2.0 |
| effect | peerDependency | updated | 4.0.0-beta.101 | 4.0.0-beta.107 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#322]: https://github.com/spencerbeggs/effected/pull/322

## 0.5.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.2.2 | 0.2.3 |
| @effected/npm | dependency | updated | 0.8.1 | 0.8.2 |
| @effected/sbom | dependency | updated | 0.2.2 | 0.2.3 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/github | dependency | updated | 0.2.2 | 0.2.3 | Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

## 0.5.0

### Features

- ### `ActionEnvironment.makeTest` / `layerTest` accept a webhook payload directly
  A new optional second positional argument serves `payload` to the test double without routing through the filesystem:
  ```ts
  import { ActionEnvironment } from "@effected/github-actions";

  const layer = ActionEnvironment.layerTest(
  	{ GITHUB_EVENT_NAME: "pull_request" },
  	{ pull_request: { number: 42 } },
  );
  ```
  Previously there was no route to a payload through the standard double at all: `layerTest` hard-provides a noop filesystem and `makeTest` captures it at construction, so seeding `GITHUB_EVENT_PATH` through `overrides` sent the read nowhere. Consumers whose action logic is a function of the webhook payload had to drop to hand-composing a filesystem stub at every call site. `undefined` still means "not served" — an unarranged payload read fails typed, naming `GITHUB_EVENT_PATH`.
  ### `ActionLogger.withStep` — a quiet-on-success, verbose-on-failure step wrapper
  ```ts
  import { ActionLogger } from "@effected/github-actions";
  import { Effect } from "effect";

  const program = Effect.gen(function* () {
  	const logger = yield* ActionLogger;
  	yield* logger.withStep("publish", publishEffect, { summary: "📦 published" });
  });
  ```
  Runs a named step quietly on success — exactly one info line, default `✅ <name>`, overridable via `options.summary` — and on failure emits a `❌ <name>` header followed by the full buffered transcript. `withBuffer({ onSuccess: "discard" })` alone cannot express this: it leaves a green step with zero lines. The new `WithStepOptions` type is exported alongside it.

### Documentation

- `ActionInput.string` — an input whose contract is "set it empty to disable this" cannot be read via `Config.withDefault`; empty is classified missing before the default is consulted. Use `Config.option` instead.
- `ActionInput.provider` / `providerOver` / `layerDefault` — never compose a bare `ConfigProvider.fromEnv` beneath them. It uppercases the config path, so input-name keys never match and reads silently fall back to their default while the test suite stays green.
- `GitHubMarkdown` — a render cannot fail, so wrapping it in `Effect.try` is unnecessary. The one reachable throw is `tableFor`'s row codec, for a value smuggled past the types — not the serializer. [#255][#255]

### Minor Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#255]: https://github.com/spencerbeggs/effected/pull/255

## 0.4.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.2.1 | 0.2.2 |
| @effected/glob | dependency | updated | 0.2.1 | 0.2.2 |
| @effected/markdown | dependency | updated | 0.4.1 | 0.4.2 |
| @effected/npm | dependency | updated | 0.8.0 | 0.8.1 |
| @effected/sbom | dependency | updated | 0.2.1 | 0.2.2 |
| @effected/templates | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- Switching internal dependency versioning from `~` to `^` ranges.

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.4.0

### Features

- ### `GitHubContext.headRef` and `branch`
  `GitHubContext` now carries `headRef`, the pull request's source branch as an
  `Option<string>`. `GITHUB_HEAD_REF` is only set for `pull_request` events, and
  on every other event the runner may write it as the **empty string** rather
  than omitting it — both spellings of absence now decode to `Option.none()`,
  so a consumer can't build a cache key segment out of an empty branch name by
  accident.

  The new `branch` getter owns the fallback chain every consumer used to
  hand-roll: `headRef` when present (a pull request, where `refName` is the
  useless `123/merge`), otherwise `refName`.
  ```ts
  import { GitHubContext } from "@effected/github-actions";

  const branch = context.branch; // headRef, or refName when absent
  ```
  ### `CacheKey.digest`
  `CacheKey.digest(input, length = 8)` is a segment-safe short digest for
  **non-file** key inputs — a sorted version list, a branch name — replacing
  the by-hand SHA-256-and-truncate every compound key used to repeat. The
  result is lowercase hex, guaranteed nonempty and free of the characters the
  restore-key protocol reserves, so it drops straight into `CacheKey.of` with
  nothing to check at the call site. A `length` outside `1..64` throws a
  `RangeError` rather than silently answering fewer characters than asked for.
  ```ts
  import { CacheKey } from "@effected/github-actions";

  const key = CacheKey.of(
  	"Linux",
  	CacheKey.digest("node:24.4.0,pnpm:10.13.1"),
  	CacheKey.digest("feat/my-branch"),
  );
  ```
  ### `ChildEnv`
  A new zero-import module for building the environment additions a spawned
  child process needs to see prepended `PATH` entries, without the three traps
  that cost a cross-OS matrix round each: `prependPath(dirs, { base, platform })`
  answers `{ env, extendEnv: true }` as one value (a bare `env` silently
  replaces the child's whole environment), writes through the inherited `PATH`
  key's own casing (Windows spells it `Path`), and appends nothing for an
  absent inherited value. `needsShell(platform)` reports the win32 rule for
  `.cmd` shims required since CVE-2024-27980.
  ````ts
  import { ChildEnv } from "@effected/github-actions";
  import { ChildProcess } from "effect/unstable/process";

  const command = ChildProcess.make("pnpm", ["install"], {
  	...ChildEnv.prependPath(["/opt/hostedtoolcache/pnpm/10.13.1/x64/bin"], {
  		base: process.env,
  		platform: process.platform,
  	}),
  	...(ChildEnv.needsShell(process.platform) ? { shell: true } : {}),
  });
  ``` [#219](https://github.com/spencerbeggs/effected/pull/219) Thanks [@spencerbeggs](https://github.com/spencerbeggs)!
  ````

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/npm | dependency | updated | 0.7.0 | 0.8.0 |

## 0.3.0

### Features

- ### `PackageManagerInstaller`
  A new service that provisions an exact npm, pnpm, yarn or bun version on a runner from a corepack pin (`@effected/npm`'s `PackageManagerPin`):
  ```ts
  import { ActionOutputs, PackageManagerInstaller } from "@effected/github-actions";
  import { PackageManagerPin } from "@effected/npm";
  import { Effect } from "effect";

  const provision = Effect.gen(function* () {
    const installer = yield* PackageManagerInstaller;
    const outputs = yield* ActionOutputs;
    const pin = yield* PackageManagerPin.parse("pnpm@10.13.1");
    const installed = yield* installer.install(pin);
    if (installed.source === "tool-cache") {
      yield* outputs.addPath(installed.binDir);
    }
  });
  ```
  It checks the tool cache first, then — for npm — the runner's own ambient `npm --version` (every Node toolchain ships one), and only then downloads the manager's own distribution: npm/pnpm/yarn 1.x from their registry tarballs, yarn 2+ from `@yarnpkg/cli-dist`, bun from its per-platform GitHub release. A pin carrying integrity is verified fail-closed; `install`'s `options` support `requireIntegrity`, a custom `registry`, and `allowAmbient: false` for runs that replace the runner's Node (and its bundled npm) entirely.

  The result is `AmbientPackageManager | CachedPackageManager` (the `InstalledPackageManager` union), discriminated by `source`. A `tool-cache` result carries an `addPath`-able `binDir` — executable shims for the npm-registry managers, bun's own directory for bun.
  ### Detached-worker-safe outputs: `ActionOutputs.layerDetached`
  A new layer for code that spawns a detached background worker. A worker's stdout is a log file no runner parses, so the ordinary outputs layer would either silently do nothing (`setSecret`) or write plaintext straight into the log. Under `layerDetached`: `setSecret` is a documented no-op, `set`/`setJson`/`exportVariable`/`addPath`/`summary` fail typed (`ActionOutputError` with `reason: "detached"`), and `setFailed` degrades to a plain log line. Mask secrets in the **parent**, before the spawn, with `Secret.forChildEnv`.
  ### `ToolInstaller.provisionFile`
  A new convenience method that packages the single-binary provisioning flow — `find` → `download` → chmod → `cacheFile` — as one call, for tools distributed as a bare executable (biome, and most Rust/Go tools). Also new: `ToolInstallerShape.download` takes an optional `{ timeout }` (default five minutes) so a stalled connection fails typed instead of hanging until the job's own timeout.
  ### `CacheKey` restore-key ladders
  `CacheKey.withRestoreDepths(...)` lets a key carry an explicit restore-key ladder — each depth is the number of leading segments a fallback rung keeps — for keys where the default every-prefix ladder would produce a rung that drops a segment (like a version digest) that must never be dropped alone. `CacheKey.withoutRestoreKeys()` is the exact-match-only policy: zero rungs, no fallback at all. `ActionCache.restore` picks either policy up automatically through the typed key.
  ### `ActionInput` input-name test keys
  `ActionInput.provider`/`layer` now dual-accept plain input names (`with:`-block style, e.g. `{ "biome-version": "2.3.14" }`) alongside the existing `INPUT_`-spelled runner-variable keys, so a test can key its environment by input name without hand-mangling it (a hand-written `INPUT_BIOME_VERSION` for an input named `biome-version` reads as absent, since the runner keeps the dash). `ActionInput.variable(name)` exports the same derivation for the rare case a test must spell the variable directly.

### Bug Fixes

- `ActionCache.save` now resolves its `paths` as glob patterns (matching `actions/cache`'s own resolution) before archiving; previously a glob pattern was handed to `tar` verbatim and failed on a real runner with a "Cannot stat" error.
- `ActionState.save` now proves at save time that a schema's encoded form survives the `JSON.stringify`/`parse` round trip the state file requires, failing typed (`reason: "notPlainJson"`) instead of leaving a `malformed` failure for a later phase to discover with no pointer back to the cause. [#215][#215]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.2.0 | 0.2.1 |
| @effected/markdown | dependency | updated | 0.4.0 | 0.4.1 |
| @effected/npm | dependency | updated | 0.6.0 | 0.7.0 |
| @effected/sbom | dependency | updated | 0.2.0 | 0.2.1 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/npm | dependency | added | — | 0.6.0 | [#215][#215] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#215]: https://github.com/spencerbeggs/effected/pull/215

## 0.2.0

### Features

- ### Sigstore identity token adapter for Actions
  `ActionsIdentityToken.layer` implements `@effected/sbom`'s `IdentityToken`
  contract over this package's `OidcTokenIssuer`, so an action can sign
  attestations without either package depending on the other:
  ```ts
  import { ActionsIdentityToken, OidcTokenIssuer } from "@effected/github-actions";
  import { SigstoreSigner } from "@effected/sbom";
  import { Layer } from "effect";

  const signing = SigstoreSigner.layer.pipe(
    Layer.provide(ActionsIdentityToken.layer),
    Layer.provide(OidcTokenIssuer.layer),
  );
  ```
  ### Discardable log buffers
  `ActionLogger.withBuffer` takes a new options argument,
  `{ onSuccess: "flush" | "discard" }`, defaulting to `"flush"`. A step that
  should stay quiet on a clean run passes `{ onSuccess: "discard" }`; a
  failure, defect or interruption always flushes the transcript regardless of
  the setting.
  ```ts
  yield* logger.withBuffer("install", installEffect, { onSuccess: "discard" });
  ```
  ### GitHub-surfaces markdown suite
  A new set of services for building and maintaining GitHub-rendered
  documents — PR comments, PR descriptions, check-run summaries:
  - **`CheckState`** — a check-lifecycle vocabulary (`running`, `pass`, `fail`,
    `warn`, `user_interaction_required`, `skipped`, `timeout`) wider than
    GitHub's own check-run conclusions, with `projectCheckState` mapping it onto
    GitHub's wire vocabulary.
  - **`ManagedDocument`** — marker-delimited named regions inside text a human
    may also edit, built on `@effected/templates`' section engine. Regions are
    replaced from current state, never appended, so re-rendering the same state
    is idempotent.
  - **`GitHubMarkdown`** — a fluent, escaping-safe markdown writer for GitHub
    surfaces (tables, headings, links, code, lists, `<details>` blocks), plus
    `tableFor(schema, options?)`: a GFM table whose columns are defined once by
    a row schema — headers from `title` annotations with field-name fallback,
    column order from field declaration order, cells encoded through each
    field's own codec, and a per-column `format` that the types require exactly
    where a field's encoded side is not a string. The only module in this
    package that imports `@effected/markdown`.
  - **`CheckDocument`** — an in-process reconciler that turns a stream of
    `report` calls into a debounced (trailing, 500ms quiet / 3s max-wait),
    byte-identical-render-skips-the-write update to a managed document:

  ```ts
  import { CheckDocument, CheckReport, GitHubMarkdown } from "@effected/github-actions";

  const layer = CheckDocument.layer({
    namespace: "my-action",
    key: "release-validation",
    render: (checks) => [
      ["header", GitHubMarkdown.table(["Check", "Outcome"], [...checks].map(([key, c]) => [key, c.outcome ?? c.state]))],
    ],
    sink: (rendered) => Effect.log(rendered),
  });
  ```
  This package adds `@effected/templates`, `@effected/markdown` and
  `@effected/sbom` as workspace dependencies.
  ### SLSA provenance capture from OIDC claims
  `ActionsProvenance.capture(audience?)` reads the runner's OIDC claims and
  `GITHUB_SERVER_URL` and returns a `SlsaProvenance`, replacing an eleven-field
  snake-case-to-camelCase rename every attesting consumer previously wrote by
  hand — a hazardous mapping where transposing the repository and owner ids
  compiles clean and produces a validly signed wrong attestation:
  ```ts
  import { ActionsProvenance } from "@effected/github-actions";

  const provenance = yield* ActionsProvenance.capture();
  ```
  The typed `OidcTokenError` passes through untouched, so skip-versus-mandatory
  attestation stays the caller's decision. A missing `GITHUB_SERVER_URL`
  defaults to `https://github.com` rather than failing — only GHES runners set
  it.

### Documentation

- `Secret.forSigning`'s TSDoc now scopes what it's for: any in-process use that
  needs a secret's raw value without writing it to a runner file, not only
  signing — the dividing line is where the value goes, not what it's for. [#191][#191]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.1.0 | 0.2.0 |
| @effected/markdown | dependency | updated | 0.3.0 | 0.4.0 |
| @effected/sbom | dependency | updated | 0.1.0 | 0.2.0 |

- | Dependency | Type | Action | From | To |  |
  | --- | --- | --- | --- | --- | --- |
  | @effected/markdown | dependency | added | — | 0.3.0 |  |
  | @effected/sbom | dependency | added | — | 0.1.0 |  |
  | @effected/templates | dependency | added | — | 0.1.0 | [#191][#191] Thanks [@spencerbeggs](https://github.com/spencerbeggs)! |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#191]: https://github.com/spencerbeggs/effected/pull/191

## 0.1.0

### Features

- First release. The GitHub Actions runtime — the services an action needs to
  talk to the runner it is executing inside. The one package in the kit with
  `@effect/platform-node` as a required peer, because a GitHub Action always
  runs as a Node process on a GitHub-provided runner.
  ### `Action.run` — the default runtime
  ```ts
  import { Action, ActionCache } from "@effected/github-actions";

  // The default runtime covers inputs, outputs, state, logging and HTTP.
  // Cache/Artifact/BlobStore are opt-in — they are the only modules that reach
  // Azure, so pulling one in costs exactly one line:
  Action.run(program, { layer: ActionCache.layer });
  ```
  `ActionRuntime.layer` installs an input-aware `ConfigProvider`, so a bare
  `Config.string("dry-run")` resolves correctly instead of silently taking a
  default. `ActionInput` owns the `INPUT_` name mangling and the absence
  contract: a missing input and an input set to `""` are both treated as
  missing data.
  ### Inputs, outputs, state, logging
  `ActionInput`, `ActionOutputs`, `ActionState`, `ActionLogger` (mapping
  `Effect.log*` onto workflow commands and structured annotations),
  `ActionEnvironment` (`GitHubContext` / `RunnerContext`), and `WorkflowCommand`
  for the raw runner protocol.
  ### Cache, artifacts and the blob store
  `ActionCache`, `Artifact`, `BlobStore` / `GitHubCacheBlobStore`, and
  `CacheKey.hashFiles` implement the Actions cache and artifact protocols
  directly over HTTP — no `@actions/*` dependency. `Secret` is the only place a
  secret ever becomes a plain string (declassification and masking are the same
  call).
  ### Auth, OIDC and process control
  `GitHubToken` bridges an installation token from `@effected/github` into the
  runner; `OidcTokenIssuer` reads the runner's OIDC claims; `ToolInstaller`
  downloads and stages a tool atomically into the tool cache; `DetachedProcess`
  manages a spawned child that must outlive the current step. [#180][#180]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/github | dependency | updated | 0.0.0 | 0.1.0 |

### Patch Changes

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#180]: https://github.com/spencerbeggs/effected/pull/180
