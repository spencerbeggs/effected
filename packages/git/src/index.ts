/**
 * Typed git introspection over Effect's ChildProcessSpawner.
 *
 * Read a repository's state at any ref without checking it out, plus a
 * clearly-marked mutating tier — checkout, fetch, submodule management,
 * sparse-checkout, config writes and staging — that changes it.
 *
 * @packageDocumentation
 */

export { ConflictMarker } from "./ConflictMarker.js";
export {
	AheadBehind,
	ApplyConflictError,
	ApplyPathResult,
	ApplyReport,
	BranchEntry,
	BranchUpstream,
	type CheckoutExpectation,
	CheckoutExpectationError,
	CheckoutWouldOverwriteError,
	CommitInfo,
	CommitLogEntry,
	ConfigEntryScope,
	ConfigListEntry,
	ConflictMarkerEntry,
	DirtyWorktreeError,
	FastForwardRefusedError,
	FileNotFoundError,
	type FollowState,
	FollowStateFetched,
	FollowStateUnfetched,
	Git,
	GitCommandError,
	type GitDeepenPolicy,
	type GitDiffFileOptions,
	GitIndexStamp,
	type GitLocateOptions,
	GitObject,
	GitObjectInfo,
	GitRawResult,
	type GitShape,
	GitStamp,
	LsFilesEntry,
	LsRemoteEntry,
	LsTreeEntry,
	MergeConflictError,
	NameStatusEntry,
	NonFastForwardError,
	NotARepositoryError,
	ObjectHashMismatchError,
	OperationInProgressError,
	OverwriteEntry,
	PatchDoesNotApplyError,
	RefEntry,
	ScopedConfigEntry,
	ShallowHistoryError,
	SigningFailedError,
	SparseCheckoutSetResult,
	SparseCheckoutState,
	StashEntry,
	StatusEntry,
	type StatusRenderOptions,
	SubmoduleState,
	SubmoduleStatusEntry,
	TreeIdentity,
	type TreeRelation,
	UnknownRefError,
	UnmergedPathsError,
	UpstreamBranch,
	type WorkTreeOperation,
	type WorkTreePatch,
	WorkTreeState,
	WorkTreeUpstream,
	WorktreeEntry,
} from "./Git.js";
export {
	GitCommand,
	type GitConfigScope,
	type GitIgnoreSubmodules,
	type GitInvocation,
	type GitRecurseSubmodules,
	type GitUntrackedFilesMode,
} from "./GitCommand.js";
export {
	GitConfig,
	GitConfigDiagnostic,
	GitConfigEditError,
	GitConfigEntry,
	GitConfigInclude,
	GitConfigParseError,
	GitConfigSection,
} from "./GitConfig.js";
export { GitFile, GitFileParseError } from "./GitFile.js";
export {
	Gitmodules,
	GitmodulesDecodeError,
	GitmodulesEntry,
	type GitmodulesParseError,
} from "./Gitmodules.js";
export { GitPatch, GitPatchEntry } from "./GitPatch.js";
export { GitRef, type GitRefNameOptions, type GitRefProblem } from "./GitRef.js";
export {
	GitRemote,
	type GitRemoteCredentials,
	type GitRemoteForm,
	GitRemoteIdentity,
	type GitRemoteIdentityOptions,
	type GitRemoteLocalOptions,
	type GitRemoteParseIdentityOptions,
	GitRemotePath,
	type GitRemoteResolveOptions,
	GitRemoteScp,
	GitRemoteTransport,
	GitRemoteUrl,
} from "./GitRemote.js";
export type { GitRunOptions, GitUntrustedOptions } from "./GitRunOptions.js";
export { GitVersion } from "./GitVersion.js";
