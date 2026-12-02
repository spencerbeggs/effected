---
id: "0091"
title: "@effected/github: read a branch's effective rules, a pull request's merge state and a repository's custom properties"
kind: adopt
shows: none
applies:
  "@effected/github": ">=0.35.0"
detect: ["rules/branches", "reviewDecision|autoMergeRequest|mergeQueueEntry|mergeStateStatus", "properties/values", "SQUASH"]
closes: ["#1502", "#1503", "#1506"]
changesets: ["github-rules-merge-state-properties"]
---

Find code that does this work by hand and replace it.

- `Ruleset.branchRules(branch)` reads the rules GitHub enforces on a branch (`GET /repos/{owner}/{repo}/rules/branches/{branch}`) as a union of tagged rule classes (`PullRequestRule`, `RequiredStatusChecksRule`, `RequiredSignaturesRule`, `MergeQueueRule`, `NonFastForwardRule` and the rest, with `OtherBranchRule` for a type the kit does not model), each carrying its `RuleOrigin`. `BranchRulesSummary.fromRules(rules)` condenses them into what a push needs to know: `directPushBlocked`, `signedCommits`, `mergeQueue`, the required `pullRequest` approvals and `requiredChecks`. Replace a raw REST call and its hand-written per-rule schemas with `Ruleset.branchRules(branch)`.
- `PullRequest.mergeState(number)` and `PullRequest.listMergeStates({ head, base })` read `reviewDecision`, the auto-merge request, the merge-queue entry and `mergeStateStatus` through GraphQL, as `PullRequestMergeState`. Replace a hand-written GraphQL document for those fields.
- `GitHubRepository.customProperties` and `customProperty(name)` read the repository's custom property values (`properties/values`), the second as an `Option`.
- `MergeMethod` now lives in its own module and is still exported from the package root, unchanged. `MergeMethodFromGitHub` is the codec from GraphQL's `MERGE`, `SQUASH` and `REBASE` to the kit's lowercase `MergeMethod`. Replace a hand-written map between the two spellings. The new merge-state and rule classes already decode to the lowercase form, so a value read there goes straight into `setAutoMerge`.

Check the members, classes and their errors against the installed `.d.ts`.
