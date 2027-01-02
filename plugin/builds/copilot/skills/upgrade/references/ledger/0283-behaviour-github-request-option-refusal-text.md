---
id: "0283"
title: "github: a refused request option is no longer called an octokit one in the error text"
kind: behaviour
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["read by octokit as the request URL", "octokit request option"]
---

- The texts below no longer name octokit. Only a test, a log filter or an alert that matches the old text has to change:

| Where | Old text | New text |
| --- | --- | --- |
| `repositoryPatch`, now `RepositoryPatch.makeUnsafe`, in the message of what it throws | `is an octokit request option, not a repository setting` | `is a request option, not a repository setting` |
| `DeploymentEnvironment.upsert`, in the message of the `RangeError` it dies with | `is an octokit request option, not an environment setting` | `is a request option, not an environment setting` |
| `GitHubClient.request`, `requestDecoded`, `paginate` and `paginateStream`, in the `reason` of the refusal | `is an octokit request option the raw surface does not accept` | `is a request option the raw surface does not accept` |
| the same four, for `url` | `is read by octokit as the request URL; send a body field called url inside data` | `is read as the request URL; send a body field called url inside data` |

- Match the refusal by its `kind`, `"refused"`, and the key by its name rather than by these words.
- What is refused, and when, is unchanged.
- No pattern finds a match on part of the text, such as `/octokit/`.
