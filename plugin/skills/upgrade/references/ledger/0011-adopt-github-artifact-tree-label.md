---
id: "0011"
title: "github: download an artifact, read a tree with modes, look up a label"
kind: adopt
shows: none
applies:
  "@effected/github": ">=0.45.0"
detect: ["actions/artifacts/\\{artifact_id\\}", "git/trees/\\{tree_sha\\}", "labels/\\{name\\}", "archive_download_url"]
exclude: ["*.md"]
changesets: ["github-workflow-artifact"]
---

- Replace a hand-written artifact download with `WorkflowArtifact.download(id, { maxBytes })`. It never sends the token to the storage host and keeps the signed address out of errors, logs and spans. `GitHubClient.request` on that route follows the redirect, reads the body with no limit and leaves its HTTP spans on. Provide `WorkflowArtifact.layer`, and handle `ArtifactGoneError` and `HttpBodyTooLargeError`. Do not wrap the `HttpClient` in `HttpClient.followRedirects`.
- Replace a hand-written recursive tree read with `GitCommit.readTree`. It fails with `TreeTruncatedError` where a caller could overlook `truncated`.
- Replace a label lookup that catches a 404 with `GitHubIssue.label`, which is `labelOption` before `@effected/github` 0.48.0.
- A hand-written double of `GitCommitShape` or `GitHubIssueShape` needs the new member. Use `GitCommit.makeTest` or `GitHubIssue.makeTest`, which fill it in.
