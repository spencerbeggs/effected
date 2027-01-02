---
id: "0287"
title: "github: a ChangelogInfo lookup that fails after its batch was answered fails alone"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])ChangelogInfo([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])changelogInfoPulls([^A-Za-z0-9_]|$)"]
---

- `ChangelogInfo.commit` and `pullRequest` lookups made at the same time share one query. When a commit in more than 50 pull requests needed another page and that page failed, every lookup of the batch failed. Now only that commit's lookup fails. The same goes for one commit or pull request whose answer cannot be read (kind `"decode"`).
- A failure of the shared query itself still fails every lookup in it.
- `Effect.forEach` still fails with the first failure. To keep the lookups that succeeded, handle the error of each one: `Effect.forEach(shas, (sha) => Effect.result(info.commit(sha)), { concurrency: "unbounded" })`.
- The further pages are read for up to four commits of a batch at once. They were read one commit after another. A recorded test that answers these requests by their order must answer them by their `sha` variable.
- Delete code that asks for commits one at a time only to keep a failure apart.
- A test that replaces the whole service with `makeTest` or `layerTest` is unaffected.
