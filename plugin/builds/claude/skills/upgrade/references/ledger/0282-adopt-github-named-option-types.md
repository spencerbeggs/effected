---
id: "0282"
title: "github: the options of the service methods have names"
kind: adopt
shows: none
applies:
  "@effected/github": ">=0.48.0"
detect: ["(Parameters|ReturnType)<[^>]*(Attestation|GitBranch|GitCommit|GitHubCommit|GitHubContent|GitHubIssue|GitHubRelease|GitTag|PullRequest|RepositorySecurity|WorkflowDispatch)"]
---

- Nothing has to change: the types are the same, and they have names now. Use a name where you wrote the type out or took it from the method with `Parameters<...>`.

| Method | Name |
| --- | --- |
| `PullRequest.create`, `upsert` | `PullRequest.CreateOptions`, `PullRequest.UpsertOptions` |
| `PullRequest.update`, its second and third arguments | `PullRequest.Patch`, `PullRequest.UpdateOptions` |
| `PullRequest.merge` | `PullRequest.MergeOptions` |
| `PullRequest.get`, `list` | `PullRequest.GetOptions`, `PullRequest.ListOptions` |
| `PullRequest.listAssociatedWithCommit`, `listMergeStates` | `PullRequest.ListAssociatedWithCommitOptions`, `PullRequest.ListMergeStatesOptions` |
| `GitCommit.readTree`, `createTree` | `GitCommit.ReadTreeOptions`, `GitCommit.CreateTreeOptions` |
| `GitCommit.createCommit`, `commitFiles` | `GitCommit.CreateCommitOptions`, `GitCommit.CommitFilesOptions` |
| `GitHubRelease.create`, `list` | `GitHubRelease.CreateOptions`, `GitHubRelease.ListOptions` |
| `GitHubRelease.update`, `uploadAsset`, the second argument | `GitHubRelease.Patch`, `GitHubRelease.AssetInput` |
| `GitHubIssue.list`, `GitHubCommit.list`, `GitTag.list` | `GitHubIssue.ListOptions`, `GitHubCommit.ListOptions`, `GitTag.ListOptions` |
| `GitHubContent.getFile`, `getFileOption` | `GitHubContent.GetFileOptions` |
| `GitBranch.createLinked` | `GitBranch.CreateLinkedOptions` |
| `Attestation.listForSubject` | `Attestation.ListForSubjectOptions` |
| `RepositorySecurity`'s three setters | `RepositorySecurity.Options` |
| `WorkflowDispatch.dispatchAndWait` | `WorkflowDispatch.DispatchAndWaitOptions` |

- A value typed `PullRequest.UpdateOptions` may hold `mergeCommits: true`, so `update` with it can fail with `GitHubGraphQLError`. The same goes for `GetOptions`, `ListOptions` and `ListAssociatedWithCommitOptions`. Pass the options inline to keep the narrower error.
