---
id: "0037"
title: "A raw pull request payload needs base.repo, and PullRequestInfo gained headRepo"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.38.0"
detect:
  - "base: \\{ ?ref"
  - "PullRequestInfo\\.make"
  - "new PullRequestInfo"
closes: [1559]
changesets: ["github-pull-request-head-repo"]
---

`PullRequestInfo` now carries `headRepo`, `author` and `commits`, and the projection that builds it reads `base.repo` from GitHub's answer. Only tests find either change.

- A hand-built raw pull payload, served to a live `PullRequest` layer through a stubbed `HttpClient`, fails with a `GitHubError` of kind `decode` when its `head` carries a `repo` and its `base` does not. Add `repo: { id, name, owner: { login } }` to `base`.
- A payload with no `head.repo` still decodes, whatever `base` holds, and reads as a pull request whose head repository was deleted. Add the same `repo` shape to `head` when the test stands for a pull request whose head repository exists.
- `headRepo` is an `Option` of the head repository's `owner`, `name` and `fork`. `fork` compares the head repository's id with the base's, so give both the same `id` for a same-repository pull request.
- The `PullRequestInfo` constructor defaults `headRepo` and `author` to none. A double built with `PullRequestInfo.make` that omits `headRepo` therefore reads as a pull request whose head repository was deleted. Once the code under test reads `headRepo`, a double standing in for a same-repository pull request must pass it.
- `commits` is absent on every list read; read the pull request with `get` when the count matters.
