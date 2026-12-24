---
type: Decision
title: ActionCache.save looks the key up before it packs, and still reserves after
description: A save asks the cache service for its key before running tar, and reserves only once the archive exists, because an abandoned reservation blocks its key for 24 hours and no RPC releases it.
status: draft
tags:
  - architecture
  - github
sources:
  - id: issue-1824
    resource: https://github.com/spencerbeggs/effected/issues/1824
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-24T00:00:00Z"
  - id: hold-24h
    resource: https://github.com/actions/cache/issues/1612
  - id: hold-2020
    resource: https://github.com/actions/cache/issues/485
  - id: toolkit-proto
    resource: https://github.com/actions/toolkit/blob/01538f29fbbf970ef8b044790b8c4f5139406db2/packages/cache/src/generated/results/api/v1/cache.ts
  - id: toolkit-2556
    resource: https://github.com/actions/toolkit/pull/2556
  - id: upload-url-log
    resource: https://github.com/ByteLuo1029/dataset/blob/HEAD/dataset/experiment_dataset/cpython/pair_4/fail/fail/28_Post_Configure_ccache_action.txt
  - id: search-order
    resource: https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching
  - id: action-cache-ts
    resource: ../../packages/github-actions/src/ActionCache.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-24T20:44:13Z
x-okfit-integrity:
  generated:
    body: b5150df98d588658
---

# ActionCache.save looks the key up before it packs, and still reserves after

## Context

`ActionCache.save` packed its whole archive before `CreateCacheEntry` could
tell it the key was taken, which cost a job one to two minutes for each large
tree it then threw away.[^issue-1824] Two orders avoid that: reserve first, or
look the key up first. Reserving first would also spare a job that finishes at
the same moment as the winner, so two facts about the service decide it.

**An abandoned reservation holds its key for 24 hours.** A GitHub member who
works on Actions states it for the current service: "The key is reserved for 24
hours before it gets released again."[^hold-24h] The same thread shows a
cancelled upload blocking its key on the next run, and a contributor gave "up
to 24 hours" for the older service.[^hold-2020] The protocol has three RPCs,
create, finalize and look up, so a client cannot give a reservation
back.[^toolkit-proto] While the key is held every save answers `409`, which
reads as `"exists"`, and every restore misses.

**The upload URL lasts about an hour, by observation only.** A public debug log
of an `actions/cache` save shows a `signed_upload_url` whose `se` is one hour
after the response; four artifact upload URLs in other public logs, from 2025
and 2026, show the same hour.[^upload-url-log] Download URLs show ten minutes.
No GitHub document promises either.

## Decision

- **`save` calls `GetCacheEntryDownloadURL` before `tar`.** An exact hit answers
  `"exists"` with nothing packed. Anything else packs, then reserves, uploads and
  finalizes as before.[^action-cache-ts]
- **The restore-key ladder goes with the lookup.** The service searches
  the calling ref whole, ladder included, before the default
  branch.[^search-order] It does not say which ref a hit came from. With the
  ladder, an exact hit means a restore of the key would be exact too, so a copy
  on this ref would add nothing. Without it, a ref whose own older entry comes
  first would be told `"exists"` for the default branch's entry on every run
  and never get an exact hit.
- **`save` takes `restoreKeys`, under `restore`'s rule.** Absent, the ladder is
  the `CacheKey`'s own, and none for a `string`. Given, it replaces that ladder
  whole and `[]` means none, so the option wins over the key. Refusing the pair
  was rejected: `restore` overrides, and the two calls have to agree on the
  ladder. The repository owner approved the option on 2026-12-24.[^owner-ruling]
- **The lookup is one attempt and best effort.** A refused, malformed or timed-out
  lookup packs. `misconfigured` fails at once, because the reservation would
  fail on the same missing variable after the packing.

## Consequences

- Jobs that race the winner still pack and then answer `"exists"`: the lookup
  cannot see an unfinished entry.
- A `string` key with no `restoreKeys` carries no ladder, so the older-entry
  case above still exists for it. A caller avoids it by passing the `CacheKey`
  it restored with, or the ladder as `restoreKeys`.
- Every save makes one more RPC.

## Rejected

- **Reserve, then pack**, alone or after a lookup. It stretches the window in
  which a cancelled job, a failed `tar` or a full disk strands the key for a
  day from the upload to the whole packing, minutes for the trees that
  motivated the change. `cancel-in-progress` makes cancelled jobs routine.
  Upstream weighed the same two orders and proposes the lookup.[^toolkit-2556]
  It becomes worth measuring again if the service gains a release RPC or a short
  hold.

[^issue-1824]: The issue that reported and measured the wasted packing.
[^hold-24h]: `actions/cache` issue 1612, comments of 2025-08-07 and 2025-11-16.
[^hold-2020]: `actions/cache` issue 485, comment of 2020-12-14.
[^toolkit-proto]: The generated `CacheService` client in `actions/toolkit`.
[^toolkit-2556]: `actions/toolkit` issue 2550 and the open pull request 2556.
[^upload-url-log]: A step-debug log of a GitHub-hosted job on 2025-04-15; the signature is masked.
[^search-order]: GitHub's dependency caching reference, on the search order.
[^action-cache-ts]: `isTaken` and `save`.
[^owner-ruling]: Relayed by the session coordinating issue 1824.
