---
"@effected/github": minor
---

## Breaking Changes

### A raw pull payload without `base.repo` fails to decode

`PullRequestInfo`'s decode now reads `base.repo`, so a hand-built raw pull payload lacking it fails.

**Migration:** include `base.repo` (`id`, `name`, `owner.login`) in raw payloads.

## Features

* `PullRequestInfo.headRepo` is an `Option<PullRequestHeadRepo>` (`owner`, `name`, `fork`); `fork` is true when the head repository's id differs from the base repository's, so a rename or transfer does not flip it
* `PullRequestInfo.author` is an `Option<string>` holding the author's login
* `PullRequestInfo.commits` holds the commit count, absent on list reads

Closes #1559.
