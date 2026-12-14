---
"@effected/github-actions": minor
---

## Breaking Changes

### `ActionCache.restore` takes `restoreKeys` in an options object

The third argument is now `ActionCacheRestoreOptions`, where `restoreKeys` sits beside the time bounds. A `CacheKey` still supplies its own ladder, and `restoreKeys` replaces either ladder.

**Migration:** wrap the array.

```ts
// before
yield* cache.restore(paths, key, ["linux-"]);
// after
yield* cache.restore(paths, key, { restoreKeys: ["linux-"] });
```

### `TestActionCacheService` scopes entries by ref

Entries gain a `ref`, the ref of the runtime token the save carried. A restore finds the ref's own entries first and then the default branch's, as the real service does. A token for an unknown ref answers 401. New options `envAt` (the two cache variables with a token scoped to a ref) and `defaultBranch` (default `refs/heads/main`) drive it. A test that saved on one ref and restored on another now sees what the real service would.

### `ToolInstallerShape` gains `provisionBuild`

A hand-written `ToolInstaller` implementation no longer type-checks until it adds the member.

## Features

### Build a tool in place

`ToolInstaller.provisionBuild` runs your build at the cache entry's final path, so a prefix baked into the output stays true. It checks the binary, writes the integrity record last, answers a hit on the next call, and rolls the entry back, best-effort, when the build fails or is interrupted. A tree with read-only directories (a Go module cache) gets owner write back before removal, and a rollback that still cannot finish logs a warning naming the stranded `.staging-*` path while the call fails with the build's own error. Two concurrent builds of the same tool, version and arch are unsupported. `ProvisionBuildOptions` names the tool, version, `binDir`, `binary` or `requires`, and the `build` effect.

* `ToolInstaller.integrityRecord` and `writeIntegrityRecord` read and write the integrity record for a tool's own layouts
* `ToolInstallerTestEntry.built` lets the test double model a built entry
* `cachePath` now documents that the kit never writes or reads a `.complete` marker
* The downloaded digest is checked as a `Sha256Hex`
* Every other removal of a tool tree (`remove`'s evicted entry, the old entry under a swap, a staging directory, a cross-filesystem `cacheDir` source and `place`'s old target) restores owner write and retries the same way, and one that still fails after the call can no longer fail now logs a warning naming what it left instead of staying silent

### Cache keys that cannot overflow

* `CacheKey.maxLength` is the longest key the service accepts
* `CacheKey.fromSegments` answers a `Result` instead of throwing
* `CacheKey.rung(depth)` builds one rung of the restore ladder
* `CacheKey.digest` accepts an object and hashes its stable JSON
* `CacheKeyTooLongError` and `CacheKeySegmentError` are new typed errors. `CacheKey.of`, `forBranch` and `withNamespace` now throw these instead of core's generic `Error`, so a `catch` that matched on the message text should match the class

### Isolated children and HTTP metrics

* `ChildSpawn.isolated` takes `scratchCwd: true` to run the child in a fresh, empty working directory
* The kit's own HTTP clients record `effected.github_actions.http.requests`, `effected.github_actions.http.duration` and `effected.github_actions.http.retries`, built on `@effected/http`
