---
id: "0118"
title: "github: CheckRun.create sends an initial output, findAllByExternalId finds several runs in one listing, and updateIfOpen keeps a late write off a completed run"
kind: adopt
shows: none
applies:
  "@effected/github": ">=0.40.0"
detect: ["findByExternalId", "updateRef", "commits/[{]ref[}]/check-runs"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["open-checks-skip-finished"]
---

`CheckRun` in `@effected/github` gains three things. Nothing breaks if you keep your own code.

- **Where you create a run and then `update` or `updateRef` it only to give it a title and summary**, pass the output in `create`'s options as `output` instead. It is encoded and byte-capped as `update` encodes it, and the run is created with it in one request.
- **Where you call `findByExternalId` once per check on the same commit, or list the commit's runs with `filter: "all"` and keep the highest id per external id yourself**, call `findAllByExternalId(headSha, externalIds)`. It reads the commit's runs once, with no name filter, and answers a map from external id to the newest run carrying it. An empty id never matches, and a missing id has no entry. External ids are matched across every check name, so they must be unique per commit.
- **Where you move a run to `"queued"` or `"in_progress"` and a concurrent path may already have completed it**, use `updateIfOpen`. On a run completed some time before, GitHub ignores that status but still writes an `output` sent with it over the run's final report. On a run completed a moment before, GitHub can apply the status and leave the run open with its conclusion still set, and nothing else closes it. `updateIfOpen` takes `updateRef`'s arguments, reads the run, skips the write when the run is completed, and answers `{ updated, run }`. The guard is a read then a write, so it narrows the race with a completion and does not close it. Keep any code of yours that completes a reopened run again from the verdict it holds: `updateIfOpen` can still lose the race and reopen the run. From `@effected/github` 0.41.0 the answer's `run.reopened` tests for that shape. A double built with `CheckRun.makeTest` dies on the two new members until you stub them.

Check the shapes against the installed `.d.ts`.
