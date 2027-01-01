# Actions cache and artifacts

The storage tier of `@effected/github-actions`: caches, artifacts, blobs, and installed tools. `@actions/cache` and `@actions/artifact` are both re-implemented directly against their own HTTP protocols rather than taken as dependencies — either one alone drags a tree larger than this whole package.

For the general Effect v4 service/layer rules this package follows — `Context.Service`, `provideMerge` vs `mergeAll`, memoization by reference — load [services and layers](../../effect/references/services-layers.md) before you compose a storage layer; this page carries only the storage-specific instance of each.

## What you have

| Need | Service | Layer | `R` (besides itself) | Error |
| --- | --- | --- | --- | --- |
| Archive and restore a dependency directory across jobs | `ActionCache` | `ActionCache.layer` | `ActionEnvironment \| HttpClient \| FileSystem \| Path \| ChildProcessSpawner` | `ActionCacheError` |
| Upload, list, get, download or delete a workflow artifact | `Artifact` | `Artifact.layer` | same five | `ArtifactError` |
| A keyed blob with caller-owned metadata, in the Actions cache | `BlobStore` over `GitHubCacheBlobStore.layer` | `GitHubCacheBlobStore.layer` | `HttpClient \| ActionEnvironment` | `BlobStoreError \| BlobEnvelopeError` |
| Same, in S3 / R2 / MinIO / Spaces | `BlobStore` over `S3BlobStore.layer(config)` | `S3BlobStore.layer(config)` | `HttpClient \| ActionOutputs \| Digest.Digest \| Mac.Mac` | same |
| A cache key, its restore-key ladder, and `hashFiles` | `CacheKey` | none — a pure `Schema.Class` with `Effect.fn` statics | `FileSystem` (`hashFiles`), `+ Path` (`matchingFiles`) | `CacheKeyError` |
| Download, verify, extract and cache a toolchain binary or runtime archive | `ToolInstaller` | `ToolInstaller.layer` | `ActionEnvironment \| FileSystem \| Path \| HttpClient \| ChildProcessSpawner` | `ToolInstallerError` |
| Pin and install an exact npm/pnpm/bun on the runner | `PackageManagerInstaller` | `PackageManagerInstaller.layer` | `ActionEnvironment \| FileSystem \| Path \| ChildProcessSpawner \| ToolInstaller` | `PackageManagerInstallerError` |

`ActionRuntime.layer` provides none of the six services above by default — load [actions runtime](runtime.md) before you add one, for why and for the one-line cost of taking one (`Action.run(program, { layer: ActionCache.layer })`).

## Standards

- **Take a storage service as an explicit one-line extra layer — never expect one from `ActionRuntime.layer`.** That includes `ToolInstaller.layer` and `PackageManagerInstaller.layer`: `Action.run(program, { layer: ToolInstaller.layer })`. Their requirements are already satisfied by the runtime's own services; the runtime simply doesn't provide them by default.
- **Only reach the Actions results backend from a `uses:` step.** `ActionCache`, `Artifact` and `GitHubCacheBlobStore` all need `ACTIONS_RESULTS_URL`/`ACTIONS_RUNTIME_TOKEN`, which the runner injects only into action execution contexts, not `run:` shell steps. `S3BlobStore.layer` and `ToolInstaller` need neither and work identically from either.
- **Pass `ActionCache`'s literal glob pattern list to both `save` and `restore`.** `save` resolves patterns before archiving, but the cache *version* on both sides hashes the literal pattern list, not the resolved paths — a mismatched literal list makes a saved entry invisible on restore. The version, compression and archive layout are `actions/cache`'s, so a sibling step shares the entries. A path you mean literally goes through `ActionCache.literalPath` on both sides.
- **Branch on what the cache answers, not on success.** `restore` answers `Option.none()` for a miss or a hit `{ matchedKey, exact }`: save again unless `hit.exact`, which is `true` only when the service named the primary key. `save` answers `"written"` or `"exists"`; report `"exists"` as an entry another job wrote, not as a save. Give `save` the ladder the restore used, as the same `CacheKey` or as `{ restoreKeys }` beside a `string` key: `save` looks the key up before it runs `tar`, and the ladder is part of that lookup.
- **Give a cache call a deadline through its options, not a wrapper.** `save(paths, key, { restoreKeys, timeout })` and `restore(paths, key, { restoreKeys, timeout })` fail `timedOut` past it. Each RPC attempt is already bounded (`requestTimeout`, 30 s) and each transfer request by stall (`stallTimeout`, one minute without progress), and every `tar` carries a kill grace, so the deadline returns shortly after it fires.
- **Never share a heavy-dependency adapter through an internal helper.** Only the three modules that move bytes against a signed url may reach the blob transport (`internal/blobTransport.ts`, plain `HttpClient` + `FileSystem`, no Azure SDK) — a consumer that imports only a light service must be structurally unable to link it into its bundle.
- **Install a tool with `ToolInstaller.provisionFile` (one bare binary) or `provisionArchive` (Node, Bun, Deno), never a hand-composed `find` → `download` → extract → `cacheDir` chain.** Both treat a cached entry without its binary as a miss, check an archive's layout before caching it, and verify an optional `sha256`; take the URL and layout from `@effected/runtimes/RuntimeDistribution` rather than a hand-written table. Before you install a tool, load [installers.md](cache-and-artifacts/installers.md).
- **Stage into a temp directory under the cache root, then rename into place — never copy straight to a tool's final destination.** A copy left partial by a failure looks like a completed install to a directory-presence check, and every later run then uses a broken toolchain silently.
- **Read both the camelCase and snake_case spelling of a field from an internal, reverse-engineered wire response**, and key retry on a structural `kind`, never a formatted message substring — a reworded error string must never become a silent policy change in what gets retried.
- **Let everything that can go through a core contract do so.** `HttpClient` for downloads, `ChildProcessSpawner` for archive extraction, `FileSystem` for reading file contents — `node:` imports in this tier are licensed only for what core genuinely cannot do yet (HMAC, gzip framing), never as a blanket substitute.

## Footguns

- `PackageManagerInstaller.install` can answer an ambient package manager with **no `binDir`** — a consumer that always reads `binDir` breaks on that branch. Before you read an install result's `binDir` or add a tool to `PATH`, load [installers.md](cache-and-artifacts/installers.md).
- A hex-fed hash accumulator in `CacheKey.hashFiles` produces a plausible-looking digest that never matches any cache entry written by `@actions/glob`'s `hashFiles` — the per-file digest must feed the accumulator as binary. Before you derive a cache key from file hashes, load [cache-and-keys.md](cache-and-artifacts/cache-and-keys.md).
- Resolved cache paths reaching `tar` via argv instead of a manifest file blow past the OS argv limit on a large glob resolution. Before you hand cache paths to `tar`, load [cache-and-keys.md](cache-and-artifacts/cache-and-keys.md).
- A legacy, unframed blob decodes as a typed clean miss against `BlobEnvelope`, on purpose — treat it as "not cached yet," never as a corrupt read. Before you handle a blob decode result as an error, load [blob-stores.md](cache-and-artifacts/blob-stores.md).
- The Actions-cache Twirp protocol hands back a blob URL for the payload, so the transfer-module count is three, not the two a casual read of the cache/artifact split suggests. Before you add or audit a module that moves blob bytes, load [blob-stores.md](cache-and-artifacts/blob-stores.md).

## Additional resources

- [references/cache-and-keys.md](cache-and-artifacts/cache-and-keys.md) — `ActionCache`'s glob-vs-literal path handling in full, the manifest-file tar invocation, and `CacheKey`'s restore-key ladder, `hashFiles` byte-compatibility and `matchingFiles` discovery. Load when: designing a cache step, a restore-key fallback policy, or a file-hash-derived key.
- [references/blob-stores.md](cache-and-artifacts/blob-stores.md) — the results-backend confinement rule, `BlobEnvelope`'s wire format and error union in full, the blob transport and its three-module confinement with its reachability test, the transport seam (`FileBlobTransfer`/`DataBlobTransfer`), and the Twirp field-spelling and retry discipline. Load when: storing a keyed blob, reviewing why a cache/artifact call reports `misconfigured`, or auditing the blob-transport boundary.
- [references/installers.md](cache-and-artifacts/installers.md) — `ToolInstaller`'s stage-then-swap cache write, its layout contract with the runner, `provisionFile` and `provisionArchive` with the `subdirectory` wrapper rule and `sha256`, `PackageManagerInstaller`'s ambient-vs-cached branch, and the `node:`-import accounting for this tier. Load when: installing a toolchain or an exact package-manager version, or reviewing a `node:` import in this package.
- [references/proving-on-runners.md](cache-and-artifacts/proving-on-runners.md) — proving that a cached tool restores and runs on hosted runners. It covers the marker, the two jobs and their key, re-running, and what the runner image lacks. Load when: writing a workflow that proves a cached tool or build tree on real runners, or a restored binary fails to load.
