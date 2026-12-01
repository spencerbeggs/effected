---
"@effected/github": minor
---

## Breaking Changes

Three service shapes gain required members, so a hand-written full shape no longer compiles until it supplies them:

* `RulesetShape` gains `branchRules` (#1502)
* `PullRequestShape` gains `mergeState` and `listMergeStates` (#1503)
* `GitHubRepositoryShape` gains `customProperties` and `customProperty` (#1506)

**Migration:** replace a hand-written full shape (an object typed as one of these, or one passed to `Layer.succeed(Ruleset, ...)`, `Layer.succeed(PullRequest, ...)` or `Layer.succeed(GitHubRepository, ...)`) with the service's `layerTest({ ...only the members the test uses })` or `makeTest(...)`, or narrow the dependency to a `Pick<...Shape, ...>`. A `Pick` and a `makeTest` double are unaffected.

## Features

* `Ruleset.branchRules` reads the rules that apply to a branch, summarised as `BranchRulesSummary`. It covers rulesets only, not classic branch protection
* `PullRequest.mergeState` and `PullRequest.listMergeStates` read a pull request's merge readiness as `PullRequestMergeState`, including its `MergeStateStatus`
* `GitHubRepository.customProperties` and `GitHubRepository.customProperty` read a repository's custom property values
* `MergeMethodFromGitHub` decodes GitHub's capitalised merge method (`MERGE`, `SQUASH`, `REBASE`) into `MergeMethod`, so a value read from GraphQL or a merge-queue rule goes straight into `PullRequest.setAutoMerge`
* `paginateConnection` and `paginateConnectionStream` walk a GraphQL connection by its `pageInfo` cursor through the same paging engine and `PageOptions` the REST list reads use, failing with `GitHubGraphQLError`. Select the cursor with `GraphQLPageInfo`
* `GraphQLDocument.make` takes `headers`, sent with every call of the document, for a preview media type in `accept` for instance. A document that names `authorization`, `content-type`, `content-length` or `host` throws a `RangeError` when it is built
