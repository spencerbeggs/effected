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
 * {@link IssueReferences.harvest}, {@link IssueReferences.parseClosingList} and
 * the functions beside them read GitHub's issue references (`fixes #12`) out of
 * text. They are pure: no client, no layer and no Effect to run.
 *
 * @example
 * ```ts
 * import { GitHubClient } from "@effected/github";
 * import { Effect, Layer } from "effect";
 * import { FetchHttpClient } from "effect/http";
 *
 * const program = Effect.gen(function* () {
 *   const client = yield* GitHubClient;
 *   const repo = yield* client.request("GET /repos/{owner}/{repo}", { owner: "effect-ts", repo: "effect" });
 *   return repo.default_branch;
 * });
 *
 * // GITHUB_TOKEN is read through the ambient ConfigProvider.
 * const layer = GitHubClient.layerFromConfig().pipe(Layer.provide(FetchHttpClient.layer));
 * Effect.runPromise(program.pipe(Effect.provide(layer)));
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
/** CodeQL default setup, and the languages GitHub detects in a repository. */
export * as CodeScanning from "./CodeScanning.js";
/** A repository's deployment environments. */
export * as DeploymentEnvironment from "./DeploymentEnvironment.js";
/** Branch refs, through GitHub's Git Database API. */
export * as GitBranch from "./GitBranch.js";
/** Commits and trees as Git Database objects, including one call that commits files onto a branch. */
export * as GitCommit from "./GitCommit.js";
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
/** Reading, listing and comparing commits, and the files a commit touched. */
export * as GitHubCommit from "./GitHubCommit.js";
/** A text file read out of a repository at a ref. */
export * as GitHubContent from "./GitHubContent.js";
/** The error every REST call fails with, the values it is read by, and the functions that build it and match on it. */
export * as GitHubError from "./GitHubError.js";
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
/** A repository's settings, topics, custom properties and visibility. */
export * as GitHubRepository from "./GitHubRepository.js";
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
/** Tag refs, and the newest version-shaped tag. */
export * as GitTag from "./GitTag.js";
/** Typed GraphQL documents, the cursor walk over a connection, and the error a GraphQL call fails with. */
export * as GraphQL from "./GraphQL.js";
export { InstallationTokenStore, type InstallationTokenStoreShape } from "./InstallationTokenStore.js";
/** GitHub's issue references (`fixes #12`), read out of text by pure functions. */
export * as IssueReferences from "./IssueReferences.js";
/** How a pull request is merged, in the kit's spelling and read from GitHub's. */
export * as MergeMethod from "./MergeMethod.js";
/** How far a paginated read goes. */
export * as PageOptions from "./PageOptions.js";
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
/** The repository a program acts on, as a value and as a service. */
export * as Repo from "./Repo.js";
/** The settings `GitHubRepository.updateSettings` sends, and the two functions that build them from a draft. */
export * as RepositoryPatch from "./RepositoryPatch.js";
/** Actions, Dependabot and Codespaces secrets, encrypted before they are sent. */
export * as RepositorySecret from "./RepositorySecret.js";
/** Dependabot alerts, Dependabot security fixes and private vulnerability reporting. */
export * as RepositorySecurity from "./RepositorySecurity.js";
/** Actions variables on a repository and on its environments. */
export * as RepositoryVariable from "./RepositoryVariable.js";
/** The types a REST route literal carries: its parameters, its response and the payload it answers. */
export * as Rest from "./Rest.js";
export { RetryPolicy, type RetryableFailure } from "./RetryPolicy.js";
/** Repository rulesets, and the rules in force on a branch. */
export * as Ruleset from "./Ruleset.js";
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
