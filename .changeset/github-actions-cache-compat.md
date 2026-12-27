---
"@effected/github-actions": minor
---

## Breaking Changes

`ActionCache` now builds its entries the way `actions/cache` does, so a sibling `actions/cache` step and the kit see each other's entries.

- **Compression.** It writes zstd where the runner has a `zstd` binary and gzip elsewhere. It always wrote gzip.
- **Version.** The entry version hashes `zstd-without-long` or `gzip`, and `windows-only` on Windows. It always hashed `gzip`, so it changes on every runner with zstd and on every Windows runner. A job with zstd and a job without it no longer share entries, as with `actions/cache`.
- **Archive layout.** Entries are stored relative to `GITHUB_WORKSPACE` (or the working directory without it) and restore under the current runner's workspace. They were absolute.
- **Existing entries.** A restore that misses under the new version looks once under the version the kit wrote before. Such a hit is never reported as `exact`, so a caller that saves on a non-exact hit replaces the entry. A save writes only the new format.
- **Key limits.** More than 10 keys (the key plus its restore keys), a key over 512 characters, or a key holding a comma now fails with the new `ActionCacheError` reason `invalidKey`, before anything is sent. A `CacheKey` with 11 or more segments and the default restore ladder needs `withRestoreDepths`. A `switch` over the error's reasons needs the new case.
- **Paths outside the workspace.** They are stored by the `..` steps from the workspace's real path, so a workspace reached through a symbolic link still archives them. An entry saved under a real workspace and restored under a linked one lands beside the link's target, as with `actions/cache`.
- **Windows.** Extraction no longer passes `-k`, and any non-zero exit fails.
- **Tests.** A test that runs a real `tar` must set `GITHUB_WORKSPACE` to a directory that exists. A test with a scripted spawner sees a `zstd --quiet --version` probe first, and `gtar --version` on macOS. `TestActionCacheService.missNextLookups` counts only a lookup that would have hit.

## Features

- `ActionCacheOptions.crossOsArchive` leaves `windows-only` out of the version, as `actions/cache`'s `enableCrossOsArchive` does

The Windows command lines follow the `actions/toolkit` source and have not been run on a Windows runner.
