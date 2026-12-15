---
"@effected/github": minor
---

## Features

### `CheckRun.create` takes the run's output

`CreateCheckRunOptions.output` sends the run's initial title, summary, text and annotations in the creating request, encoded and cut to GitHub's byte limits exactly as `update` does. A queued run with text is now one request instead of a create followed by an `update`, so a lost second request can no longer leave a run with no title on the pull request.

### `CheckRun.findAllByExternalId` finds several runs of one commit in one walk

`findAllByExternalId(headSha, externalIds)` answers a `ReadonlyMap` from external id to the newest run carrying it, from one paged listing of the commit's runs with no name filter. It applies `findByExternalId`'s rules: the newest run is the highest id, an empty id never matches, and an id no run carries has no entry. When no id can match it makes no request. External ids are matched across every check name, so keep them unique per commit or use `findByExternalId` to narrow by name.

### `CheckRun.updateIfOpen` protects a completed run's final report

A status of `"queued"` or `"in_progress"` sent to a completed run is ignored, so GitHub never reopens it, but an `output` sent in the same request still overwrites the run's final title and summary. A late "started" write can therefore replace a run's verdict text. `updateIfOpen` takes `updateRef`'s arguments, reads the run first, and sends the PATCH only when the run has not completed. It answers `{ updated, run }`, a `GuardedCheckRunUpdate`: the updated run, or the completed run it read when it skipped. A read followed by a write cannot be atomic, so a completion that lands between the two is still overwritten. The guard narrows that race but cannot close it.

## Documentation

* `UpdateCheckRunOptions.status`, `update` and `updateRef` state what GitHub does with a completed run: the status is ignored and the run is never reopened, but an output in the same request is still applied. They point to `updateIfOpen`
* `complete` states that completing a run that has already completed rewrites its conclusion and output rather than failing
