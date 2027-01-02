---
id: "0295"
title: "github: one namespace per module, so yield* GitHubClient is yield* GitHubClient.GitHubClient, CheckRunOutput is CheckRun.Output, and RetryPolicy.default is RetryPolicy.standard"
kind: breaking
shows: typed
applies:
  "@effected/github": ">=0.48.0"
  "@effected/github-actions": ">=0.48.0"
detect: ["(^|[^A-Za-z0-9_\"'])(ActionsOidcClaims|ActionsOidcClaimsFromWire|ActionsOidcVerifyOptions|AppCredentials|AppIdentity|ArtifactMetadataShape|AttestationListEntry|AttestationShape|AuthenticatedAppShape|BranchOutcome|CLOSING_KEYWORDS|ChangelogInfoShape|CheckConclusion|CheckRunAction|CheckRunActions|CheckRunOutput|CheckRunShape|CheckRunStatus|CodeScanningSetup|CodeScanningShape|CompleteCheckRunOptions|ConcludeCheckRun|CreateCheckRunOptions|CreatePullRequestOptions|CreateReleaseOptions|DeploymentEnvironmentInfo|DeploymentEnvironmentShape|DownloadArtifactOptions|ExpiringUserTokens|GRAPHQL_ONLY_SETTINGS|GitBranchShape|GitCommitShape|GitHubAppOptions|GitHubAppShape|GitHubClientOptions|GitHubClientShape|GitHubCommitShape|GitHubContentShape|GitHubErrorKind|GitHubIssueShape|GitHubReleaseShape|GitHubRepositoryShape|GitHubUserAuthOperation|GitHubUserAuthOptions|GitHubUserAuthShape|GitHubUserTokens|GitHubValidationCode|GitHubValidationEntry|GitTagShape|GraphQLConnection|GraphQLConnectionVariables|GraphQLDocument|GraphQLErrorEntry|GraphQLPageInfo|GuardedCheckRunUpdate|InstallationTokenStoreShape|IssueInfo|IssueKeywordFamily|LabelInfo|LinkedIssue|ListCheckRunsOptions|MergeMethodFromGitHub|MergePullRequestOptions|NonExpiringUserTokens|PullRequestCommentShape|PullRequestHeadRepo|PullRequestInfo|PullRequestMergeState|PullRequestPatch|PullRequestShape|PullRequestWithMergeState|REFERENCE_KEYWORDS|ReleaseAsset|ReleaseInfo|ReportedCheckConclusion|ReportedCheckRunOutput|RepositorySecretShape|RepositorySecurityShape|RepositorySettings|RepositoryVariableShape|RepositoryVisibility|RestData|RestExtras|RestItem|RestPaginatingRoute|RestPaginatingRouteNamespaces|RestParams|RestResponse|RestRoute|RulesetInfo|RulesetPayload|RulesetShape|SECURITY_ANALYSIS_STATUS_FIELDS|SecretInfo|UpdateCheckRunOptions|UpdatePullRequestOptions|UpsertPullRequestOptions|UpsertedPullRequest|UserAuthExchangeRequest|UserAuthRefreshRequest|UserAuthRevokeRequest|VariableInfo|WorkflowArtifactShape|WorkflowDispatchShape|harvestIssueReferences|harvestReferenceLists|parseBareLineReference)([^A-Za-z0-9_]|$)", "(import|export).*[^A-Za-z0-9_](Annotation|AnnotationLevel|AppInfo|AppliedSettings|ApplySettingsOptions|ArtifactGoneError|AttestationRecord|AutoMergeRequest|BareLineReference|BotUser|BotUserRequest|BranchRule|BranchRulesSummary|CachedToken|CachedTokenRequest|CheckRunRef|ClosingKeyword|ClosingList|CommentMarker|CommentOnceResult|CommentRecord|CommitChangelogInfo|CommitComparison|CommitFile|CommitFilesOptions|CommitRef|CommitSummary|CreateCommitOptions|CreateTreeOptions|CreatedCommit|CreationRule|CustomPropertyValue|DeletionRule|DeliveriesOptions|DeliveryAttempt|DispatchedRun|ExtraPermission|FileChange|FileContent|FileDeletion|FileMode|FileStatus|GitHubAppError|GitHubGraphQLError|GitHubUserAuthError|GitHubUserAuthFinalError|GitHubUserAuthTemporaryError|HarvestedReferenceList|Installation|InstallationToken|InvalidChangelogRefError|InvalidRepoRefError|IssueReference|LatestSemverOptions|MergeQueueEntry|MergeQueueEntryState|MergeQueueRule|MergeStateStatus|NonFastForwardRule|OtherBranchRule|OwnerType|PermissionGap|PermissionLevel|PermissionResult|PollOptions|PullRequestChangelogInfo|PullRequestRule|RateLimitSnapshot|ReadTreeOptions|ReferenceKeyword|ReferenceList|RepoRef|RequiredDeploymentsRule|RequiredLinearHistoryRule|RequiredSignaturesRule|RequiredStatusCheck|RequiredStatusChecksRule|RerunOptions|RetryableFailure|ReviewDecision|RuleOrigin|RunTimeoutError|SecretScope|SemverTag|StorageRecordInput|TagRef|TokenPermissionError|TokenRequest|TreeEntry|TreeTruncatedError|UpdateRule|VersionFromTag|WorkflowInfo|WorkflowRunStatus|collectReferenceLists|keywordFamily|paginateConnection|paginateConnectionStream|parseBareLines|parseClosingList|parseClosingLists|parseReferenceList|parseReferenceLists|transformSecurityAndAnalysis|versionFromTag)[^A-Za-z0-9_].*from[[:space:]]+[\"']@effected/github[\"']", "^[[:space:]]*(type[[:space:]]+)?(Annotation|AnnotationLevel|AppInfo|AppliedSettings|ApplySettingsOptions|ArtifactGoneError|AttestationRecord|AutoMergeRequest|BareLineReference|BotUser|BotUserRequest|BranchRule|BranchRulesSummary|CachedToken|CachedTokenRequest|CheckRunRef|ClosingKeyword|ClosingList|CommentMarker|CommentOnceResult|CommentRecord|CommitChangelogInfo|CommitComparison|CommitFile|CommitFilesOptions|CommitRef|CommitSummary|CreateCommitOptions|CreateTreeOptions|CreatedCommit|CreationRule|CustomPropertyValue|DeletionRule|DeliveriesOptions|DeliveryAttempt|DispatchedRun|ExtraPermission|FileChange|FileContent|FileDeletion|FileMode|FileStatus|GitHubAppError|GitHubGraphQLError|GitHubUserAuthError|GitHubUserAuthFinalError|GitHubUserAuthTemporaryError|HarvestedReferenceList|Installation|InstallationToken|InvalidChangelogRefError|InvalidRepoRefError|IssueReference|LatestSemverOptions|MergeQueueEntry|MergeQueueEntryState|MergeQueueRule|MergeStateStatus|NonFastForwardRule|OtherBranchRule|OwnerType|PermissionGap|PermissionLevel|PermissionResult|PollOptions|PullRequestChangelogInfo|PullRequestRule|RateLimitSnapshot|ReadTreeOptions|ReferenceKeyword|ReferenceList|RepoRef|RequiredDeploymentsRule|RequiredLinearHistoryRule|RequiredSignaturesRule|RequiredStatusCheck|RequiredStatusChecksRule|RerunOptions|RetryableFailure|ReviewDecision|RuleOrigin|RunTimeoutError|SecretScope|SemverTag|StorageRecordInput|TagRef|TokenPermissionError|TokenRequest|TreeEntry|TreeTruncatedError|UpdateRule|VersionFromTag|WorkflowInfo|WorkflowRunStatus|collectReferenceLists|keywordFamily|paginateConnection|paginateConnectionStream|parseBareLines|parseClosingList|parseClosingLists|parseReferenceList|parseReferenceLists|transformSecurityAndAnalysis|versionFromTag)([[:space:]]+as[[:space:]]+[A-Za-z0-9_]+)?,?[[:space:]]*$", "(^|[^A-Za-z0-9_])(RetryPolicy[.]default|BotIdentity[.]forApp|ActionsOidc[.]issuer|GitHubApp[.](clientLayer|appClientLayer|cachedClientLayer)|GitHubError[.]decode|GitHubGraphQLError[.](refused|decode|fromThrowable)|RepoRef[.](of|parse|parseResult)|BranchRulesSummary[.]fromRules)([^A-Za-z0-9_]|$)", "(^|[^A-Za-z0-9_])(yield[*]|new|return|extends|instanceof|typeof)[[:space:]]*(ArtifactMetadata|Attestation|AuthenticatedApp|BotIdentity|ChangelogInfo|CheckRun|CodeScanning|DeploymentEnvironment|GitBranch|GitCommit|GitHubApp|GitHubClient|GitHubCommit|GitHubContent|GitHubError|GitHubIssue|GitHubRelease|GitHubRepository|GitHubUserAuth|GitTag|InstallationTokenStore|MergeMethod|PageOptions|PullRequest|PullRequestComment|Repo|RepositorySecret|RepositorySecurity|RepositoryVariable|RetryPolicy|Ruleset|TokenPermissions|WorkflowArtifact|WorkflowDispatch)([^A-Za-z0-9_.]|$)", "[(|<:&=[][[:space:]]*(ArtifactMetadata|Attestation|AuthenticatedApp|BotIdentity|ChangelogInfo|CheckRun|CodeScanning|DeploymentEnvironment|GitBranch|GitCommit|GitHubApp|GitHubClient|GitHubCommit|GitHubContent|GitHubError|GitHubIssue|GitHubRelease|GitHubRepository|GitHubUserAuth|GitTag|InstallationTokenStore|MergeMethod|PageOptions|PullRequest|PullRequestComment|Repo|RepositorySecret|RepositorySecurity|RepositoryVariable|RetryPolicy|Ruleset|TokenPermissions|WorkflowArtifact|WorkflowDispatch)[[:space:]]*([);>,|&{}=]|[[]|]|$)", ",[[:space:]]*(ArtifactMetadata|Attestation|AuthenticatedApp|BotIdentity|ChangelogInfo|CheckRun|CodeScanning|DeploymentEnvironment|GitBranch|GitCommit|GitHubApp|GitHubClient|GitHubCommit|GitHubContent|GitHubError|GitHubIssue|GitHubRelease|GitHubRepository|GitHubUserAuth|GitTag|InstallationTokenStore|MergeMethod|PageOptions|PullRequest|PullRequestComment|Repo|RepositorySecret|RepositorySecurity|RepositoryVariable|RetryPolicy|Ruleset|TokenPermissions|WorkflowArtifact|WorkflowDispatch)[[:space:]]*([);>|&]|])", "[(<[].*,[[:space:]]*(ArtifactMetadata|Attestation|AuthenticatedApp|BotIdentity|ChangelogInfo|CheckRun|CodeScanning|DeploymentEnvironment|GitBranch|GitCommit|GitHubApp|GitHubClient|GitHubCommit|GitHubContent|GitHubError|GitHubIssue|GitHubRelease|GitHubRepository|GitHubUserAuth|GitTag|InstallationTokenStore|MergeMethod|PageOptions|PullRequest|PullRequestComment|Repo|RepositorySecret|RepositorySecurity|RepositoryVariable|RetryPolicy|Ruleset|TokenPermissions|WorkflowArtifact|WorkflowDispatch)[[:space:]]*,", "(^|[^A-Za-z0-9_])(as|satisfies)[[:space:]]+(ArtifactMetadata|Attestation|AuthenticatedApp|BotIdentity|ChangelogInfo|CheckRun|CodeScanning|DeploymentEnvironment|GitBranch|GitCommit|GitHubApp|GitHubClient|GitHubCommit|GitHubContent|GitHubError|GitHubIssue|GitHubRelease|GitHubRepository|GitHubUserAuth|GitTag|InstallationTokenStore|MergeMethod|PageOptions|PullRequest|PullRequestComment|Repo|RepositorySecret|RepositorySecurity|RepositoryVariable|RetryPolicy|Ruleset|TokenPermissions|WorkflowArtifact|WorkflowDispatch)[[:space:]]*([);,>|&[]|])", "^(\t\t|     )[[:space:]]*(ArtifactMetadata|Attestation|AuthenticatedApp|BotIdentity|ChangelogInfo|CheckRun|CodeScanning|DeploymentEnvironment|GitBranch|GitCommit|GitHubApp|GitHubClient|GitHubCommit|GitHubContent|GitHubError|GitHubIssue|GitHubRelease|GitHubRepository|GitHubUserAuth|GitTag|InstallationTokenStore|MergeMethod|PageOptions|PullRequest|PullRequestComment|Repo|RepositorySecret|RepositorySecurity|RepositoryVariable|RetryPolicy|Ruleset|TokenPermissions|WorkflowArtifact|WorkflowDispatch)[[:space:]]*([);>|&]|,?$)", "(^|[^A-Za-z0-9_.])(ArtifactMetadata|Attestation|AuthenticatedApp|BotIdentity|ChangelogInfo|CheckRun|CodeScanning|DeploymentEnvironment|GitBranch|GitCommit|GitHubApp|GitHubClient|GitHubCommit|GitHubContent|GitHubError|GitHubIssue|GitHubRelease|GitHubRepository|GitHubUserAuth|GitTag|InstallationTokenStore|MergeMethod|PageOptions|PullRequest|PullRequestComment|Repo|RepositorySecret|RepositorySecurity|RepositoryVariable|RetryPolicy|Ruleset|TokenPermissions|WorkflowArtifact|WorkflowDispatch)[.](make|makeEffect|makeOption|of|use|useSync|pipe|key|fields|literals|Type|Encoded|annotate|Service)([^A-Za-z0-9_]|$)", "spyOn[(][[:space:]]*(ActionsOidc|ArtifactMetadata|Attestation|AuthenticatedApp|BotIdentity|ChangelogInfo|CheckRun|CodeScanning|DeploymentEnvironment|GitBranch|GitCommit|GitHubApp|GitHubClient|GitHubCommit|GitHubContent|GitHubError|GitHubIssue|GitHubRelease|GitHubRepository|GitHubUserAuth|GitTag|InstallationTokenStore|MergeMethod|PageOptions|PullRequest|PullRequestComment|Repo|RepositorySecret|RepositorySecurity|RepositoryVariable|RetryPolicy|Ruleset|TokenPermissions|WorkflowArtifact|WorkflowDispatch)[^A-Za-z0-9_]", "import[[:space:]]+(type[[:space:]]+)?[*][[:space:]]*as[[:space:]]+[A-Za-z0-9_$]+[[:space:]]+from[[:space:]]+[\"']@effected/github[\"']|(import|require)[(][[:space:]]*[\"']@effected/github[\"']"]
exclude: ["*.md"]
---

`@effected/github` exported every name flat from its root. The root now exports 39 namespaces, one per module, and nothing else: `ActionsOidc`, `ArtifactMetadata`, `Attestation`, `AuthenticatedApp`, `BotIdentity`, `ChangelogInfo`, `CheckRun`, `CodeScanning`, `DeploymentEnvironment`, `GitBranch`, `GitCommit`, `GitHubApp`, `GitHubClient`, `GitHubCommit`, `GitHubContent`, `GitHubError`, `GitHubIssue`, `GitHubRelease`, `GitHubRepository`, `GitHubUserAuth`, `GitTag`, `GraphQL`, `InstallationTokenStore`, `IssueReferences`, `MergeMethod`, `PageOptions`, `PullRequest`, `PullRequestComment`, `Repo`, `RepositoryPatch`, `RepositorySecret`, `RepositorySecurity`, `RepositoryVariable`, `Rest`, `RetryPolicy`, `Ruleset`, `TokenPermissions`, `WorkflowArtifact` and `WorkflowDispatch`. Each is also a subpath of the same name.

```ts
// before
import { CheckRunOutput, GitHubClient, RetryPolicy } from "@effected/github";
import { Effect, Redacted } from "effect";

declare const token: Redacted.Redacted<string>;
declare const title: string;
declare const summary: string;

const program = Effect.gen(function* () {
  const client = yield* GitHubClient;
});
const layer = GitHubClient.layerFromToken({ token, retry: RetryPolicy.default });
const output = CheckRunOutput.make({ title, summary });
```

```ts
// after
import { CheckRun, GitHubClient, RetryPolicy } from "@effected/github";
import { Effect, Redacted } from "effect";

declare const token: Redacted.Redacted<string>;
declare const title: string;
declare const summary: string;

const program = Effect.gen(function* () {
  const client = yield* GitHubClient.GitHubClient;
});
const layer = GitHubClient.layerFromToken({ token, retry: RetryPolicy.standard });
const output = CheckRun.Output.make({ title, summary });
```

**An import that names a module still resolves, and then fails at the first use.** `GitHubClient`, `GitHubError`, `RetryPolicy` and the other module names are namespaces now, so each of these needs the class inside:

| Old | New |
| --- | --- |
| `yield* GitHubClient`, `Layer.succeed(GitHubClient, ...)`, `Effect.provideService(GitHubClient, ...)` | `GitHubClient.GitHubClient` in the same place, and so for every service |
| `GitHubClient`, `GitHubError` or `Repo` as a type | `GitHubClient.GitHubClient`, `GitHubError.GitHubError`, `Repo.Repo` |
| `error instanceof GitHubError`, `new GitHubError(...)`, `GitHubError.make(...)` | `GitHubError.GitHubError` in the same place |
| `RetryPolicy.make(...)`, `PageOptions.make(...)`, `BotIdentity.make(...)`, `TokenPermissions.make(...)` | `RetryPolicy.RetryPolicy.make(...)`, `PageOptions.PageOptions.make(...)`, `BotIdentity.BotIdentity.make(...)`, `TokenPermissions.TokenPermissions.make(...)` |
| `MergeMethod` as a schema or a type | `MergeMethod.MergeMethod` (entry 0284) |

- The typecheck reports each. In a file it does not read, the code fails when it runs: a `yield*` of a namespace dies, `.make` is not a function, and a layer built on a namespace provides a service nobody asks for.
- `GitHubClient.layerFromToken(...)`, `Repo.layer(...)`, `GitHubIssue.layer`, `CheckRun.makeTest(...)`, `GitHubError.hasKind(...)`, `PageOptions.all`, `RetryPolicy.none`, `BotIdentity.githubActions` and every other `layer`, `makeTest` and `layerTest` read as before, and need no change.

These names changed. `X` stands for the name of a service:

| Old | New |
| --- | --- |
| `XShape`, such as `GitHubClientShape` | `X.Shape`, such as `GitHubClient.Shape` |
| `ActionsOidcClaims`, `ActionsOidcClaimsFromWire`, `ActionsOidcVerifyOptions` | `ActionsOidc.Claims`, `ActionsOidc.ClaimsFromWire`, `ActionsOidc.VerifyOptions` |
| `ActionsOidc.issuer` | `ActionsOidc.ISSUER` |
| `AttestationListEntry` | `Attestation.ListEntry` |
| `BotIdentity.forApp` | `BotIdentity.fromApp` |
| `CheckRunAction`, `CheckRunActions`, `CheckRunOutput`, `CheckRunStatus` | `CheckRun.Action`, `CheckRun.Actions`, `CheckRun.Output`, `CheckRun.Status` |
| `CheckConclusion`, `ReportedCheckConclusion`, `ReportedCheckRunOutput` | `CheckRun.Conclusion`, `CheckRun.ReportedConclusion`, `CheckRun.ReportedOutput` |
| `ConcludeCheckRun`, `GuardedCheckRunUpdate` | `CheckRun.Conclude`, `CheckRun.GuardedUpdate` |
| `CreateCheckRunOptions`, `UpdateCheckRunOptions`, `CompleteCheckRunOptions`, `ListCheckRunsOptions` | `CheckRun.CreateOptions`, `CheckRun.UpdateOptions`, `CheckRun.CompleteOptions`, `CheckRun.ListOptions` |
| `CheckRunOutput.LIMIT_BYTES`, `.MAX_ANNOTATIONS`, `.NOTICE` | `CheckRun.LIMIT_BYTES`, `CheckRun.MAX_ANNOTATIONS`, `CheckRun.TRUNCATION_NOTICE` |
| `CodeScanningSetup` | `CodeScanning.Setup` |
| `DeploymentEnvironmentInfo` | `DeploymentEnvironment.Info` |
| `BranchOutcome` | `GitBranch.Outcome` |
| `GitHubAppOptions`, `AppCredentials`, `AppIdentity` | `GitHubApp.Options`, `GitHubApp.Credentials`, `GitHubApp.Identity` |
| `GitHubApp.clientLayer`, `.appClientLayer`, `.cachedClientLayer` | `GitHubApp.layerClient`, `.layerAppClient`, `.layerCachedClient` |
| `GitHubClientOptions` | `GitHubClient.Options` |
| `GitHubErrorKind`, `GitHubValidationCode`, `GitHubValidationEntry` | `GitHubError.Kind`, `GitHubError.ValidationCode`, `GitHubError.ValidationEntry` |
| `GitHubError.decode(...)` | `GitHubError.decodeFailed(...)` |
| `IssueInfo`, `LabelInfo`, `LinkedIssue` | `GitHubIssue.Info`, `GitHubIssue.Label`, `GitHubIssue.Linked` |
| `ReleaseInfo`, `ReleaseAsset`, `CreateReleaseOptions` | `GitHubRelease.Info`, `GitHubRelease.Asset`, `GitHubRelease.CreateOptions` |
| `RepositorySettings`, `RepositoryVisibility` | `GitHubRepository.Settings`, `GitHubRepository.Visibility` |
| `SECURITY_ANALYSIS_STATUS_FIELDS`, `GRAPHQL_ONLY_SETTINGS` | `GitHubRepository.securityAnalysisStatusFields`, `GitHubRepository.graphqlOnlySettings` |
| `GitHubUserAuthOperation`, `GitHubUserAuthOptions` | `GitHubUserAuth.Operation`, `GitHubUserAuth.Options` |
| `GitHubUserTokens`, `ExpiringUserTokens`, `NonExpiringUserTokens` | `GitHubUserAuth.Tokens`, `GitHubUserAuth.ExpiringTokens`, `GitHubUserAuth.NonExpiringTokens` |
| `UserAuthExchangeRequest`, `UserAuthRefreshRequest`, `UserAuthRevokeRequest` | `GitHubUserAuth.ExchangeRequest`, `GitHubUserAuth.RefreshRequest`, `GitHubUserAuth.RevokeRequest` |
| `GraphQLDocument`, `GraphQLDocument.make(...)` | `GraphQL.Document`, `GraphQL.makeDocument(...)`, which takes other arguments (entry 0289) |
| `GraphQLErrorEntry`, `GraphQLPageInfo` | `GraphQL.ErrorEntry`, `GraphQL.PageInfo` |
| `GraphQLConnection`, `GraphQLConnectionVariables` | `GraphQL.Connection`, `GraphQL.ConnectionVariables` |
| `GitHubGraphQLError.refused`, `.decode`, `.fromThrowable` | `GraphQL.errorRefused`, `GraphQL.errorDecodeFailed`, `GraphQL.errorFromThrowable` |
| `harvestIssueReferences`, `harvestReferenceLists`, `parseBareLineReference` | `IssueReferences.harvest`, `IssueReferences.harvestLists`, `IssueReferences.parseBareLine` |
| `CLOSING_KEYWORDS`, `REFERENCE_KEYWORDS`, `IssueKeywordFamily` | `IssueReferences.closingKeywords`, `IssueReferences.referenceKeywords`, `IssueReferences.KeywordFamily` |
| `MergeMethodFromGitHub` | `MergeMethod.FromGitHub` |
| `PullRequestInfo`, `PullRequestHeadRepo`, `PullRequestMergeState` | `PullRequest.Info`, `PullRequest.HeadRepo`, `PullRequest.MergeState` |
| `PullRequestWithMergeState`, `UpsertedPullRequest`, `PullRequestPatch` | `PullRequest.WithMergeState`, `PullRequest.Upserted`, `PullRequest.Patch` |
| `CreatePullRequestOptions`, `UpsertPullRequestOptions`, `UpdatePullRequestOptions`, `MergePullRequestOptions` | `PullRequest.CreateOptions`, `PullRequest.UpsertOptions`, `PullRequest.UpdateOptions`, `PullRequest.MergeOptions` |
| `RepoRef.of(owner, repo)`, `RepoRef.parse`, `RepoRef.parseResult` | `Repo.makeRef(owner, repo)`, `Repo.parse`, `Repo.parseResult` |
| `SecretInfo`, `VariableInfo` | `RepositorySecret.Info`, `RepositoryVariable.Info` |
| `RestRoute`, `RestParams`, `RestResponse`, `RestData`, `RestItem` | `Rest.Route`, `Rest.Params`, `Rest.Response`, `Rest.Data`, `Rest.Item` |
| `RestPaginatingRoute`, `RestPaginatingRouteNamespaces`, `RestExtras` | `Rest.PaginatingRoute`, `Rest.PaginatingRouteNamespaces`, `Rest.RequestExtras` |
| `RetryPolicy.default` | `RetryPolicy.standard` |
| `RulesetInfo`, `RulesetPayload` | `Ruleset.Info`, `Ruleset.Payload` |
| `BranchRulesSummary.fromRules(...)` | `Ruleset.summaryFromRules(...)` |
| `DownloadArtifactOptions` | `WorkflowArtifact.Options` |
| `repositoryPatch` and the `RepositoryPatch` types | `RepositoryPatch.makeUnsafe` and its types (entry 0292) |
| `GitHubClient.layerFixture`, `GitHubFixtures`, `RawFailure`, `RecordedCall`, `TestArtifactServer` and its types | `GitHubFixtures` and `TestArtifactServer` from `@effected/github/testing` (entry 0293) |

These kept their name and moved into a module. Write `GitHubApp.InstallationToken` where you wrote `InstallationToken`:

| Module | Names |
| --- | --- |
| `ArtifactMetadata` | `StorageRecordInput` |
| `Attestation` | `AttestationRecord` |
| `AuthenticatedApp` | `AppInfo`, `DeliveriesOptions`, `DeliveryAttempt` |
| `ChangelogInfo` | `CommitChangelogInfo`, `InvalidChangelogRefError`, `PullRequestChangelogInfo` |
| `CheckRun` | `Annotation`, `AnnotationLevel`, `CheckRunRef` |
| `GitCommit` | `CommitFilesOptions`, `CommitRef`, `CreateCommitOptions`, `CreateTreeOptions`, `CreatedCommit`, `FileChange`, `FileContent`, `FileDeletion`, `FileMode`, `ReadTreeOptions`, `TreeEntry`, `TreeTruncatedError` |
| `GitHubApp` | `BotUser`, `BotUserRequest`, `CachedToken`, `CachedTokenRequest`, `GitHubAppError`, `Installation`, `InstallationToken`, `TokenRequest` |
| `GitHubClient` | `RateLimitSnapshot` |
| `GitHubCommit` | `CommitComparison`, `CommitFile`, `CommitSummary`, `FileStatus` |
| `GitHubIssue` | `CommentOnceResult` |
| `GitHubRepository` | `AppliedSettings`, `ApplySettingsOptions`, `CustomPropertyValue`, `OwnerType`, `transformSecurityAndAnalysis` |
| `GitHubUserAuth` | `GitHubUserAuthError`, `GitHubUserAuthFinalError`, `GitHubUserAuthTemporaryError` |
| `GitTag` | `LatestSemverOptions`, `SemverTag`, `TagRef`, `VersionFromTag`, `versionFromTag` |
| `GraphQL` | `GitHubGraphQLError`, `paginateConnection`, `paginateConnectionStream` |
| `IssueReferences` | `BareLineReference`, `ClosingKeyword`, `ClosingList`, `HarvestedReferenceList`, `IssueReference`, `ReferenceKeyword`, `ReferenceList`, `collectReferenceLists`, `keywordFamily`, `parseBareLines`, `parseClosingList`, `parseClosingLists`, `parseReferenceList`, `parseReferenceLists` |
| `PullRequest` | `AutoMergeRequest`, `MergeQueueEntry`, `MergeQueueEntryState`, `MergeStateStatus`, `ReviewDecision` |
| `PullRequestComment` | `CommentMarker`, `CommentRecord` |
| `Repo` | `InvalidRepoRefError`, `RepoRef` |
| `RepositorySecret` | `SecretScope` |
| `RetryPolicy` | `RetryableFailure` |
| `Ruleset` | `BranchRule`, `BranchRulesSummary`, `CreationRule`, `DeletionRule`, `MergeQueueRule`, `NonFastForwardRule`, `OtherBranchRule`, `PullRequestRule`, `RequiredDeploymentsRule`, `RequiredLinearHistoryRule`, `RequiredSignaturesRule`, `RequiredStatusCheck`, `RequiredStatusChecksRule`, `RuleOrigin`, `UpdateRule` |
| `TokenPermissions` | `ExtraPermission`, `PermissionGap`, `PermissionLevel`, `PermissionResult`, `TokenPermissionError` |
| `WorkflowArtifact` | `ArtifactGoneError` |
| `WorkflowDispatch` | `DispatchedRun`, `PollOptions`, `RerunOptions`, `RunTimeoutError`, `WorkflowInfo`, `WorkflowRunStatus` |

- Check every name against the installed `.d.ts`.
- To keep a file's old spelling, import a class from its subpath: `import { GitHubClient } from "@effected/github/GitHubClient"` is the service itself. Its layers are then separate names of the same subpath, such as `layerFromToken`.
- Service keys, `_tag`s and the class identifiers of the schemas are unchanged, so `Effect.catchTag("GitHubError", ...)`, a stored value and a layer built on a service still match.
- **`@effected/github-actions` keeps every name of its own**, `GitHubToken.clientLayer` included, and takes the same values as before. What you import from `@effected/github` to use with it has the new names: `RetryPolicy.RetryPolicy` as the type of a `retry` option, `ActionsOidc.Claims.make(...)` for `OidcTokenIssuer.layerFor`, `GitHubApp.InstallationToken` and `BotIdentity.BotIdentity` as the types of what `GitHubToken` answers.
- Entries 0011, 0019, 0021 and 0051 belong to earlier releases and keep the names of their day. If your upgrade lists them too, read them through these tables: `TestArtifactServer.make(...)` of 0019 comes from `@effected/github/testing`, `GitCommitShape` of 0011 is `GitCommit.Shape`, and `GitHubApp.clientLayer` of 0021 and 0051 is `GitHubApp.layerClient`.
- A test that replaces a layer or a function of a module with `vi.spyOn(GitHubApp, ...)` no longer works, because a module namespace cannot be changed. Provide the service's `layerTest` instead.
- A package that inlines these declarations with `bundledPackages` in its `effected.toml` has to cover the subpaths. An entry without a glob matches only the specifier it spells, so write `"@effected/github/*"` beside `"@effected/github"`. Find the entries with `git grep -n "bundledPackages" -- "*.toml"`.
- **Run the typecheck after the search: a file with no hit can still hold an old use.** These have no pattern:
  - An import that names only modules, such as `import { GitHubError } from "@effected/github"`. It is spelled the same in the new form. Read each use of the name in that file.
  - A module's name alone on a line that is indented by one tab or by four spaces or fewer, such as `GitHubClient,` in a wrapped call. It looks like a line of an import list. One indented further is found.
  - A name under an import alias, and a kept name read through a namespace import of the root, as in `Github.InstallationToken`. The last pattern finds the namespace import itself, and a dynamic `import()` whose destructured names are now namespaces.
- The compiler reports each of those in typed code. In JavaScript, behind a cast to `any` or in a file no `tsconfig.json` includes, search for the names by hand.
- The patterns also match correct code: a class imported by name from its subpath, and a name of your own or of another package with the same spelling, such as `Installation` or `FileChange`. Leave such a hit.
