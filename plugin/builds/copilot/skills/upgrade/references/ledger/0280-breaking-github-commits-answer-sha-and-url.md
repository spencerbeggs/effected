---
id: "0280"
title: "github: GitCommit.createCommit and commitFiles answer { sha, htmlUrl }, and the WithUrl pair is gone"
kind: breaking
shows: behavioural
applies:
  "@effected/github": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_])(createCommit|commitFiles)(WithUrl)?([^A-Za-z0-9_]|$)"]
---

- `createCommitWithUrl(...)` is `createCommit(...)` and `commitFilesWithUrl(...)` is `commitFiles(...)`, with the same arguments. Both answer a `GitCommit.CreatedCommit`, `{ sha, htmlUrl }`.
- `createCommit` and `commitFiles` used to answer the sha alone. Read `.sha` from the answer.
- **Read each use of the answer. The typecheck does not find them all.** It finds the sha passed where a `string` is wanted, such as `GitBranch.upsert(branch, commit)`, and a test double that answers a string. It does not find the answer in a template string, a log line, `JSON.stringify` or an action output typed `unknown`: those now hold an object, `[object Object]` in a template string.
- Both now fail with a `GitHubError` of kind `"decode"` when GitHub's reply has no `html_url`, where they used to answer the sha. The commit has been made by then, and `commitFiles` has moved the branch onto it. Where the write is all you need, catch that kind: the `reason` names the sha. Do not commit again because of it.
- A fixture or recorded reply for `POST /repos/{owner}/{repo}/git/commits` needs an `html_url`.
- The `operation` of that failure is `GitCommit.createCommit` or `GitCommit.commitFiles`. The span names are unchanged.
- The requests are unchanged.
- `createCommit` and `commitFiles` are spelled the same in the new form, so a call you have already changed still matches.
- No pattern finds a method taken out of the service under a name of your own. A hit in code that has nothing to do with this service, such as a git helper of yours, needs no change.
