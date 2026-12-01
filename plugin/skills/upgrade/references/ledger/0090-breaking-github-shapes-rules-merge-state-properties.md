---
id: "0090"
title: "@effected/github: RulesetShape, PullRequestShape and GitHubRepositoryShape gain required members"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.35.0"
detect: ["RulesetShape|PullRequestShape|GitHubRepositoryShape", "Layer\\.succeed[(](Ruleset|PullRequest|GitHubRepository),"]
closes: ["#1502", "#1503", "#1506"]
changesets: ["github-rules-merge-state-properties"]
---

Three service shapes require new members, so a hand-written full shape fails to compile until it supplies them:

- `RulesetShape` gains `branchRules`.
- `PullRequestShape` gains `mergeState` and `listMergeStates`.
- `GitHubRepositoryShape` gains `customProperties` and `customProperty`.

Replace a hand-written full shape (an object typed as one of these, or one passed to `Layer.succeed(Ruleset, ...)`, `Layer.succeed(PullRequest, ...)` or `Layer.succeed(GitHubRepository, ...)`) with the service's `layerTest({ ...only the members the test uses })` or `makeTest(...)`, whose unstubbed members die naming themselves, or narrow the dependency to a `Pick<...Shape, ...>`. A `Pick`, a `makeTest` double and `Layer.succeed(X, X.makeTest(...))` are unaffected. To keep a full shape, add the members.

Check each member's signature against the installed `.d.ts`.
