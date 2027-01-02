/**
 * Typed GitHub REST and GraphQL for Effect: a route-keyed client, one error
 * taxonomy, GitHub App auth, and one resource service per GitHub noun.
 *
 * @remarks
 * `GitHubClient.request` types both the parameters and the returned `data` from
 * the route literal. Every REST failure is a `GitHubError` whose `kind` you
 * branch on. Resource services (`GitBranch`, `GitTag`, `CheckRun`,
 * `PullRequest`, `GitHubRelease` and others) turn multi-call sequences into one
 * call, and a configuration tier writes secrets, variables, rulesets,
 * deployment environments and security settings. `GitHubApp` mints and revokes
 * installation tokens, `AuthenticatedApp` reads the app itself and its webhook
 * deliveries, and `GitHubUserAuth` runs the OAuth web flow an app uses to act
 * as a user.
 *
 * {@link harvestIssueReferences}, {@link parseClosingList} and the functions
 * beside them read GitHub's issue references (`fixes #12`) out of text. They
 * are pure: no client, no layer and no Effect to run.
 *
 * @example
 * ```ts
 * import { GitHubClient } from "@effected/github";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const client = yield* GitHubClient;
 *   const repo = yield* client.request("GET /repos/{owner}/{repo}", { owner: "effect-ts", repo: "effect" });
 *   return repo.default_branch;
 * });
 *
 * // GITHUB_TOKEN is read through the ambient ConfigProvider.
 * Effect.runPromise(program.pipe(Effect.provide(GitHubClient.layerFromConfig())));
 * ```
 *
 * @packageDocumentation
 */

export {
	ActionsOidc,
	ActionsOidcClaims,
	ActionsOidcClaimsFromWire,
	type ActionsOidcVerifyOptions,
} from "./ActionsOidc.js";
export { ArtifactMetadata, type ArtifactMetadataShape, StorageRecordInput } from "./ArtifactMetadata.js";
export {
	Attestation,
	AttestationListEntry,
	AttestationRecord,
	type AttestationShape,
	type ListAttestationsForSubjectOptions,
} from "./Attestation.js";
export {
	AppInfo,
	AuthenticatedApp,
	type AuthenticatedAppShape,
	type DeliveriesOptions,
	DeliveryAttempt,
} from "./AuthenticatedApp.js";
export { BotIdentity } from "./BotIdentity.js";
export {
	ChangelogInfo,
	type ChangelogInfoShape,
	CommitChangelogInfo,
	InvalidChangelogRefError,
	PullRequestChangelogInfo,
} from "./ChangelogInfo.js";
export {
	Annotation,
	AnnotationLevel,
	CheckConclusion,
	CheckRun,
	CheckRunAction,
	CheckRunActions,
	CheckRunOutput,
	CheckRunRef,
	type CheckRunShape,
	CheckRunStatus,
	type CompleteCheckRunOptions,
	type ConcludeCheckRun,
	type CreateCheckRunOptions,
	type GuardedCheckRunUpdate,
	type ListCheckRunsOptions,
	ReportedCheckConclusion,
	ReportedCheckRunOutput,
	type UpdateCheckRunOptions,
} from "./CheckRun.js";
export { CodeScanning, type CodeScanningSetup, type CodeScanningShape } from "./CodeScanning.js";
export {
	DeploymentEnvironment,
	type DeploymentEnvironmentInfo,
	type DeploymentEnvironmentShape,
} from "./DeploymentEnvironment.js";
export { type BranchOutcome, type CreateLinkedBranchOptions, GitBranch, type GitBranchShape } from "./GitBranch.js";
export {
	type CommitFilesOptions,
	CommitRef,
	type CreateCommitOptions,
	type CreateTreeOptions,
	CreatedCommit,
	FileChange,
	FileContent,
	FileDeletion,
	FileMode,
	GitCommit,
	type GitCommitShape,
	type ReadTreeOptions,
	TreeEntry,
	TreeTruncatedError,
} from "./GitCommit.js";
export {
	type AppCredentials,
	AppIdentity,
	BotUser,
	type BotUserRequest,
	type CachedToken,
	type CachedTokenRequest,
	GitHubApp,
	GitHubAppError,
	type GitHubAppOptions,
	type GitHubAppShape,
	Installation,
	InstallationToken,
	type TokenRequest,
} from "./GitHubApp.js";
export {
	GitHubClient,
	type GitHubClientOptions,
	type GitHubClientShape,
	GitHubFixtures,
	RateLimitSnapshot,
	RawFailure,
	type RecordedCall,
} from "./GitHubClient.js";
export {
	CommitComparison,
	CommitFile,
	CommitSummary,
	FileStatus,
	GitHubCommit,
	type GitHubCommitShape,
	type ListCommitsOptions,
} from "./GitHubCommit.js";
export { type GetFileOptions, GitHubContent, type GitHubContentShape } from "./GitHubContent.js";
export { GitHubError, GitHubErrorKind, GitHubValidationCode, GitHubValidationEntry } from "./GitHubError.js";
export {
	CommentOnceResult,
	GitHubIssue,
	type GitHubIssueShape,
	IssueInfo,
	LabelInfo,
	LinkedIssue,
	type ListIssuesOptions,
} from "./GitHubIssue.js";
export {
	type CreateReleaseOptions,
	GitHubRelease,
	type GitHubReleaseShape,
	type ListReleasesOptions,
	ReleaseAsset,
	type ReleaseAssetInput,
	ReleaseInfo,
	type ReleasePatch,
} from "./GitHubRelease.js";
export {
	type AppliedSettings,
	type ApplySettingsOptions,
	CustomPropertyValue,
	GRAPHQL_ONLY_SETTINGS,
	GitHubRepository,
	type GitHubRepositoryShape,
	type OwnerType,
	type RepositoryPatch,
	type RepositoryPatchDraft,
	type RepositoryPatchExtra,
	type RepositoryPatchOptions,
	type RepositoryPatchReservedKey,
	type RepositorySettings,
	RepositoryVisibility,
	SECURITY_ANALYSIS_STATUS_FIELDS,
	repositoryPatch,
	transformSecurityAndAnalysis,
} from "./GitHubRepository.js";
export {
	ExpiringUserTokens,
	GitHubUserAuth,
	type GitHubUserAuthError,
	GitHubUserAuthFinalError,
	GitHubUserAuthOperation,
	type GitHubUserAuthOptions,
	type GitHubUserAuthShape,
	GitHubUserAuthTemporaryError,
	GitHubUserTokens,
	NonExpiringUserTokens,
	type UserAuthExchangeRequest,
	type UserAuthRefreshRequest,
	type UserAuthRevokeRequest,
} from "./GitHubUserAuth.js";
export {
	GitTag,
	type GitTagShape,
	type LatestSemverOptions,
	type ListTagsOptions,
	SemverTag,
	TagRef,
	type VersionFromTag,
	versionFromTag,
} from "./GitTag.js";
export {
	GitHubGraphQLError,
	type GraphQLConnection,
	type GraphQLConnectionVariables,
	GraphQLDocument,
	GraphQLErrorEntry,
	GraphQLPageInfo,
	paginateConnection,
	paginateConnectionStream,
} from "./GraphQL.js";
export { InstallationTokenStore, type InstallationTokenStoreShape } from "./InstallationTokenStore.js";
export {
	type BareLineReference,
	CLOSING_KEYWORDS,
	type ClosingKeyword,
	type ClosingList,
	type HarvestedReferenceList,
	type IssueKeywordFamily,
	type IssueReference,
	REFERENCE_KEYWORDS,
	type ReferenceKeyword,
	type ReferenceList,
	collectReferenceLists,
	harvestIssueReferences,
	harvestReferenceLists,
	keywordFamily,
	parseBareLineReference,
	parseBareLines,
	parseClosingList,
	parseClosingLists,
	parseReferenceList,
	parseReferenceLists,
} from "./IssueReferences.js";
export type { PaginatingRouteNamespaces as RestPaginatingRouteNamespaces } from "./internal/paginatingRoutes.js";
export { MergeMethod, MergeMethodFromGitHub } from "./MergeMethod.js";
export { PageOptions } from "./PageOptions.js";
export {
	AutoMergeRequest,
	type CreatePullRequestOptions,
	type GetPullRequestOptions,
	type ListPullRequestsOptions,
	type MergePullRequestOptions,
	MergeQueueEntry,
	MergeQueueEntryState,
	MergeStateStatus,
	PullRequest,
	PullRequestHeadRepo,
	PullRequestInfo,
	PullRequestMergeState,
	type PullRequestPatch,
	type PullRequestShape,
	type PullRequestWithMergeState,
	ReviewDecision,
	type UpdatePullRequestOptions,
	type UpsertPullRequestOptions,
	type UpsertedPullRequest,
} from "./PullRequest.js";
export {
	CommentMarker,
	CommentRecord,
	PullRequestComment,
	type PullRequestCommentShape,
} from "./PullRequestComment.js";
export { InvalidRepoRefError, Repo, RepoRef } from "./Repo.js";
export { RepositorySecret, type RepositorySecretShape, type SecretInfo, type SecretScope } from "./RepositorySecret.js";
export {
	RepositorySecurity,
	type RepositorySecurityOptions,
	type RepositorySecurityShape,
} from "./RepositorySecurity.js";
export { RepositoryVariable, type RepositoryVariableShape, type VariableInfo } from "./RepositoryVariable.js";
export type {
	Data as RestData,
	Item as RestItem,
	PaginatingRoute as RestPaginatingRoute,
	Params as RestParams,
	RequestExtras as RestExtras,
	Response as RestResponse,
	Route as RestRoute,
} from "./Rest.js";
export { RetryPolicy, type RetryableFailure } from "./RetryPolicy.js";
export {
	type BranchRule,
	BranchRulesSummary,
	CreationRule,
	DeletionRule,
	MergeQueueRule,
	NonFastForwardRule,
	OtherBranchRule,
	PullRequestRule,
	RequiredDeploymentsRule,
	RequiredLinearHistoryRule,
	RequiredSignaturesRule,
	RequiredStatusCheck,
	RequiredStatusChecksRule,
	RuleOrigin,
	Ruleset,
	type RulesetInfo,
	type RulesetPayload,
	type RulesetShape,
	UpdateRule,
} from "./Ruleset.js";
export {
	type TestArtifactAnswer,
	type TestArtifactRequest,
	TestArtifactServer,
	type TestArtifactServerOptions,
} from "./TestArtifactServer.js";
export {
	ExtraPermission,
	PermissionGap,
	PermissionLevel,
	PermissionResult,
	TokenPermissionError,
	TokenPermissions,
} from "./TokenPermissions.js";
export {
	ArtifactGoneError,
	type DownloadArtifactOptions,
	WorkflowArtifact,
	type WorkflowArtifactShape,
} from "./WorkflowArtifact.js";
export {
	type DispatchAndWaitOptions,
	DispatchedRun,
	type PollOptions,
	type RerunOptions,
	RunTimeoutError,
	WorkflowDispatch,
	type WorkflowDispatchShape,
	type WorkflowInfo,
	WorkflowRunStatus,
} from "./WorkflowDispatch.js";
