---
id: "0054"
title: "github-actions: ActionCache entries match actions/cache"
kind: breaking
shows: behavioural
applies:
  "@effected/github-actions": ">=0.47.0"
detect: ["ActionCache|TestActionCacheService|missNextLookups|ActionCacheError", "actions/cache(/restore|/save)?@"]
exclude: ["*.md"]
closes: ["#1827"]
changesets: ["github-actions-cache-compat"]
---

- `ActionCache` from `@effected/github-actions` now writes zstd where the runner has `zstd`, hashes the compression name and, on Windows, `windows-only` into the entry version, and stores entries relative to `GITHUB_WORKSPACE`. This is what `actions/cache` does, so the two now see each other's entries for the same key and the same path list.
- On a runner with `zstd`, or on Windows, an entry saved before this release is found through a second lookup after a miss and is never reported as `exact`. Expect one extra install on the first run there, where code skips work on an exact hit. On a runner without `zstd`, off Windows, the version did not change: the first lookup finds the old entry, it can be `exact`, and there is no second lookup. Nothing needs migrating.
- Where a workflow has both an `actions/cache` step and the kit's cache for the same key and paths, they now share one entry. Check that this is wanted; give one of them a different key if it is not.
- A job on a runner without `zstd` no longer finds an entry saved on one with it. The other way round, off Windows, the runner with `zstd` still finds the gzip entry through the second lookup, never as `exact`. Install `zstd` on both or accept two entries.
- More than 10 keys, a key over 512 characters, or a comma in a key now fails with `ActionCacheError` reason `invalidKey`. A `CacheKey` with 11 or more segments needs `withRestoreDepths`. Add the case to any `switch` over the error's reasons; the compiler finds an exhaustive one.
- In tests: one that runs a real `tar` must set `GITHUB_WORKSPACE` to a directory that exists, because the test environment's default workspace does not. One with a scripted spawner now sees a `zstd --quiet --version` call first, and `gtar --version` on macOS; any output for `zstd` selects zstd. `TestActionCacheService.missNextLookups` counts only lookups that would have hit, a restore's second one included, so a test that holds an entry under both versions calls it again before the save.
- On Windows, extraction no longer skips existing files and fails on any non-zero exit. An old entry found by the second lookup is still extracted the former way: it keeps files that already exist and accepts exit code 1, so do not rely on that restore to overwrite. Pass `crossOsArchive: true` on both `save` and `restore` to share an entry across operating systems.
- A path outside the workspace is stored by its `..` steps from the workspace, and from the link's target where the workspace is reached through a symbolic link. Files inside a linked workspace keep plain relative names. An outside path saved on a runner with a real workspace and restored on one with a linked workspace lands beside the link's target, as with `actions/cache`. Keep such runners on separate keys when they cache paths outside the workspace.
