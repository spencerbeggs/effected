/**
 * The GitHub Actions runtime for Effect: the services an action needs to talk
 * to the runner it executes inside.
 *
 * {@link Action.run} composes the default runtime ({@link ActionRuntime}), runs
 * your program, renders a failure as an `::error::` annotation and sets the exit
 * code. {@link ActionInput} reads workflow inputs as typed `Config` values, and
 * {@link ActionOutputs}, {@link ActionState}, {@link ActionLogger} and
 * {@link ActionEnvironment} cover outputs, cross-phase state, workflow-command
 * logging and the runner's variables. Heavier protocols are opt-in services:
 * {@link ActionCache}, {@link Artifact}, {@link BlobStore}, {@link ToolInstaller},
 * {@link PackageManagerInstaller}, {@link OidcTokenIssuer} and the GitHub App
 * token bridge {@link GitHubToken}. {@link Secret} is the one place a `Redacted`
 * value becomes plaintext, and always masks first. A reporting suite
 * ({@link GitHubMarkdown}, {@link ManagedDocument}, {@link CheckState} and
 * {@link CheckDocument}) renders what a run did onto a pull request comment, a
 * check run or the job summary.
 *
 * The cache, artifact and tool-cache protocols are implemented directly against
 * their HTTP APIs, with no `@actions/*` dependency.
 *
 * @packageDocumentation
 */

// `WorkflowCommand` and `CommandNeutralizer` are owned by the pure `@effected/github-commands`; this entrypoint re-exports them so they stay importable from here.
export * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";
export type { AnnotationProperties } from "@effected/github-commands/WorkflowCommand";
export * as WorkflowCommand from "@effected/github-commands/WorkflowCommand";
export {
	Action,
	type ActionRunOptions,
	ActionRuntime,
	type ActionServices,
	describeCause,
} from "./Action.js";
export {
	ActionCache,
	ActionCacheError,
	type ActionCacheHit,
	type ActionCacheOptions,
	type ActionCacheRestoreOptions,
	type ActionCacheSaveOptions,
	type ActionCacheShape,
} from "./ActionCache.js";
export {
	ActionEnvironment,
	ActionEnvironmentError,
	type ActionEnvironmentShape,
	GitHubContext,
	RunnerContext,
} from "./ActionEnvironment.js";
export { ActionInput, type ActionInputRecording, type PairsOptions } from "./ActionInput.js";
export {
	type ActionCommandExit,
	type ActionCommandOptions,
	type ActionCommandResult,
	ActionLogger,
	type ActionLoggerShape,
	CommandOutputLimitError,
	type StepLogEntry,
	type StepOptions,
} from "./ActionLogger.js";
export {
	ActionManifest,
	ActionManifestBranding,
	ActionManifestCompositeRuns,
	ActionManifestDecodeError,
	ActionManifestDiff,
	ActionManifestDockerRuns,
	type ActionManifestError,
	ActionManifestNodeRuns,
	ActionManifestOutput,
	ActionManifestReadError,
	type ActionManifestRuns,
	ActionManifestUndeclaredInputsError,
	type ActionManifestUsage,
} from "./ActionManifest.js";
export { ActionManifestInput } from "./ActionManifestInput.js";
export {
	type ActionOutputError,
	ActionOutputs,
	type ActionOutputsShape,
	DetachedOutputError,
	InvalidOutputNameError,
	OutputEncodeError,
	RecordedOutput,
	type RecordedOutputMember,
	type RecordingOutputs,
	RunnerFileUnavailableError,
	RunnerFileWriteError,
} from "./ActionOutputs.js";
export { ActionState, ActionStateError, type ActionStateShape } from "./ActionState.js";
export { ActionsIdentityToken } from "./ActionsIdentityToken.js";
export { ActionsProvenance } from "./ActionsProvenance.js";
export { ActionsRegistryCredential } from "./ActionsRegistryCredential.js";
export {
	Artifact,
	ArtifactError,
	type ArtifactItem,
	type ArtifactRef,
	type ArtifactShape,
	type DownloadOptions,
	type DownloadResult,
	type UploadOptions,
	type UploadResult,
} from "./Artifact.js";
export {
	BlobEnvelope,
	type BlobEnvelopeError,
	BlobMetadataDecodeError,
	BlobMetadataEncodeError,
	NotABlobEnvelopeError,
	TruncatedBlobEnvelopeError,
	UnsupportedBlobEnvelopeVersionError,
} from "./BlobEnvelope.js";
export { GitHubCacheBlobStore } from "./BlobStore.githubCache.js";
export { BlobStore, BlobStoreError, type BlobStoreShape, type StoredBlob } from "./BlobStore.js";
export { S3BlobStore, type S3Config } from "./BlobStore.s3.js";
export { BlobTransferError, type DataBlobTransfer, type FileBlobTransfer } from "./BlobTransfer.js";
export {
	CacheKey,
	CacheKeyBadPatternError,
	type CacheKeyError,
	type CacheKeyInvalidError,
	CacheKeyReadError,
	CacheKeySegmentError,
	CacheKeyTooLongError,
} from "./CacheKey.js";
export {
	CheckDocument,
	CheckDocumentError,
	type CheckDocumentOptions,
	type CheckDocumentShape,
	type CheckDocumentSink,
	CheckDocumentStamp,
	type CheckFlushOutcome,
	CheckReport,
} from "./CheckDocument.js";
export {
	Checkout,
	CheckoutAuth,
	type CheckoutFailure,
	type CheckoutFailureKind,
	type CheckoutOptions,
	CheckoutRef,
	type CheckoutShape,
	type RecordingCheckout,
} from "./Checkout.js";
export {
	CheckoutAuthError,
	CheckoutCommitMismatchError,
	CheckoutDefaultBranchError,
	type CheckoutError,
	CheckoutGitTooOldError,
	CheckoutPathError,
	CheckoutRefNotFoundError,
	CheckoutServerUrlError,
	CheckoutStateKeyInUseError,
	CheckoutUnqualifiedRefPinError,
	CheckoutUnsafePullRequestError,
} from "./CheckoutError.js";
export { CheckoutResult } from "./CheckoutResult.js";
export {
	type CheckRunConclusion,
	type CheckRunProjection,
	CheckState,
	projectCheckState,
} from "./CheckState.js";
export {
	ChildEnv,
	type PathPrependEnv,
	type PathPrependOptions,
	type RunnerFileName,
	type WithheldEnv,
	type WithheldVariables,
	type WithholdOptions,
} from "./ChildEnv.js";
export {
	ChildSpawn,
	type ChildSpawnCommandOptions,
	type ChildSpawnIsolatedOptions,
	type ChildSpawnOptions,
	type IsolateRunnerFilesOptions,
	type IsolatedChildSpawn,
} from "./ChildSpawn.js";
export {
	DetachedLogUnavailableError,
	DetachedNotReadyError,
	DetachedProcess,
	type DetachedProcessError,
	type DetachedProcessOps,
	DetachedSignalFailedError,
	DetachedSpawnFailedError,
	type DetachedSpawnOptions,
	InvalidPidError,
	ProcessId,
	type ReadinessOptions,
} from "./DetachedProcess.js";
export { DryRun, type DryRunShape } from "./DryRun.js";
export {
	type GitHubHeadingDepth,
	type GitHubListOptions,
	GitHubMarkdown,
	type GitHubRowSchema,
	type GitHubSchemaTable,
	type GitHubSchemaTableColumn,
	type GitHubSchemaTableColumns,
	type GitHubSchemaTableFormatRequiredKeys,
	type GitHubSchemaTableFormattedColumn,
	type GitHubSchemaTableOptions,
} from "./GitHubMarkdown.js";
export {
	type ClientLayerOptions,
	GitHubToken,
	GitHubTokenError,
	type ProvisionOptions,
	type ReadOptions,
} from "./GitHubToken.js";
export { ManagedDocument, ManagedDocumentError, type ManagedDocumentSource } from "./ManagedDocument.js";
export {
	OidcTokenError,
	type OidcTokenErrorConstructor,
	OidcTokenFailedError,
	OidcTokenIssuer,
	type OidcTokenIssuerShape,
	OidcTokenRefusedError,
	type RecordingOidcTokenIssuer,
} from "./OidcTokenIssuer.js";
export {
	AmbientPackageManager,
	CachedPackageManager,
	InstalledPackageManager,
	type PackageManagerEntry,
	PackageManagerInstallFailedError,
	type PackageManagerInstallOptions,
	PackageManagerInstaller,
	PackageManagerInstallerError,
	type PackageManagerInstallerErrorConstructor,
	type PackageManagerInstallerShape,
	type PackageManagerInstallerTestEntry,
	type PackageManagerInstallerTestInstall,
	type PackageManagerInstallerTestOptions,
	type PackageManagerInstallerTestOverrides,
	PackageManagerIntegrityError,
} from "./PackageManagerInstaller.js";
export { Secret } from "./Secret.js";
export {
	TestActionCacheService,
	type TestActionCacheServiceEntry,
	type TestActionCacheServiceEnv,
	type TestActionCacheServiceOptions,
	type TestActionCacheServiceShape,
} from "./TestActionCacheService.js";
export {
	TestOidcRunner,
	type TestOidcRunnerEnv,
	type TestOidcRunnerOptions,
	type TestOidcRunnerShape,
} from "./TestOidcRunner.js";
export {
	type ExtractOptions,
	type ProvisionArchiveOptions,
	type ProvisionBuildOptions,
	type ProvisionFileOptions,
	type ProvisionedFile,
	type RecordingToolInstaller,
	type ToolDownloadOptions,
	type ToolEntry,
	ToolInstaller,
	ToolInstallerError,
	type ToolInstallerPlaceCall,
	type ToolInstallerPlacement,
	type ToolInstallerShape,
	type ToolInstallerTestEntry,
	type ToolInstallerTestOptions,
	type ToolInstallerTestOverrides,
	type ToolInstallerTestProvisionArchive,
	type ToolInstallerTestProvisionFile,
} from "./ToolInstaller.js";
export { VerifyInconclusive } from "./VerifyInconclusive.js";
