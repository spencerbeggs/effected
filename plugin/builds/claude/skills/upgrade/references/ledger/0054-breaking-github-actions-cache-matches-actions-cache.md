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
- Entries saved before this release are found once through a second lookup and are never reported as `exact`. Expect one extra install on the first run where code skips work on an exact hit. Nothing needs migrating.
- Where a workflow has both an `actions/cache` step and the kit's cache for the same key and paths, they now share one entry. Check that this is wanted; give one of them a different key if it is not.
- A job on a runner with `zstd` and one without it no longer share entries. Install `zstd` on both or accept two entries.
- More than 10 keys, a key over 512 characters, or a comma in a key now fails with `ActionCacheError` reason `invalidKey`. A `CacheKey` with 11 or more segments needs `withRestoreDepths`. Add the case to any `switch` over the error's reasons; the compiler finds an exhaustive one.
- In tests: one that runs a real `tar` must set `GITHUB_WORKSPACE` to a directory that exists, because the test environment's default workspace does not. One with a scripted spawner now sees a `zstd --quiet --version` call first, and `gtar --version` on macOS; any output for `zstd` selects zstd. `TestActionCacheService.missNextLookups` counts only lookups that would have hit.
- On Windows, extraction no longer skips existing files and fails on any non-zero exit. Pass `crossOsArchive: true` on both `save` and `restore` to share an entry across operating systems.
- A path outside the workspace is stored by the `..` steps from the workspace's real path. An entry saved on a runner whose workspace is a real path and restored on one whose workspace is a symbolic link lands beside the link's target, as with `actions/cache`. Keep such runners on separate keys.
