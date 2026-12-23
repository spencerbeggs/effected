---
"@effected/github": minor
---

## Features

- `WorkflowArtifact.download(id, { maxBytes })` answers the bytes of a workflow artifact's zip. The storage host never receives the token, and the signed address GitHub answers is in no error, log or span. An expired artifact fails with `ArtifactGoneError`, and an archive over `maxBytes` with `HttpBodyTooLargeError`
- `GitCommit.readTree(tree, { recursive? })` answers every entry of a commit or a tree with its file mode. A tree GitHub cut off fails with `TreeTruncatedError` instead of answering a short list
- `GitHubIssue.labelOption(name)` answers one label of the repository, or `Option.none()` when it has none of that name
