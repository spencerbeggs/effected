---
id: "0282"
title: "github: the options of PullRequest, GitCommit and GitHubRelease writes have names, and MergeMethod is a type"
kind: adopt
shows: none
applies:
  "@effected/github": ">=0.48.0"
detect: ["(Parameters|ReturnType)<[^>]*(PullRequest|GitCommit|GitHubRelease)", "typeof[[:space:]]+MergeMethod[.]Type", "[\"']merge[\"'][[:space:]]*[|][[:space:]]*[\"']squash[\"'][[:space:]]*[|][[:space:]]*[\"']rebase[\"']"]
---

- Nothing has to change: the types are the same, and they have names now. Use a name where you wrote the type out or took it from the method with `Parameters<...>`.

| Method | Name |
| --- | --- |
| `PullRequest.create`, `upsert` | `CreatePullRequestOptions`, `UpsertPullRequestOptions` |
| `PullRequest.update`, its second and third arguments | `PullRequestPatch`, `UpdatePullRequestOptions` |
| `PullRequest.merge` | `MergePullRequestOptions` |
| `GitCommit.readTree`, `createTree` | `ReadTreeOptions`, `CreateTreeOptions` |
| `GitCommit.createCommit`, `commitFiles` | `CreateCommitOptions`, `CommitFilesOptions` |
| `GitHubRelease.create` | `CreateReleaseOptions` |

- `MergeMethod` is a type as well as a schema: `"merge" | "squash" | "rebase"`. Write it in place of `typeof MergeMethod.Type` or the three words.
- A value typed `UpdatePullRequestOptions` may hold `mergeCommits: true`, so `update` with it can fail with `GitHubGraphQLError`. Pass the options inline to keep the narrower error.
