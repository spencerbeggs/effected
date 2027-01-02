import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import type { Effect } from "effect";
import type * as GitBranch from "../src/GitBranch.js";
import type * as GitCommit from "../src/GitCommit.js";
import type * as GitHubCommit from "../src/GitHubCommit.js";
import type * as GitHubContent from "../src/GitHubContent.js";
import type * as GitTag from "../src/GitTag.js";
import type {
	AttestationShape,
	CreatePullRequestOptions,
	CreateReleaseOptions,
	DispatchAndWaitOptions,
	GetPullRequestOptions,
	GitHubError,
	GitHubIssueShape,
	GitHubReleaseShape,
	ListAttestationsForSubjectOptions,
	ListIssuesOptions,
	ListPullRequestsOptions,
	ListReleasesOptions,
	MergeMethod,
	MergePullRequestOptions,
	PullRequestInfo,
	PullRequestPatch,
	PullRequestShape,
	ReleaseAssetInput,
	ReleasePatch,
	Repo,
	UpdatePullRequestOptions,
	UpsertPullRequestOptions,
	WorkflowDispatchShape,
} from "../src/index.js";
import type * as RepositorySecurity from "../src/RepositorySecurity.js";

declare const pulls: PullRequestShape;
declare const method: MergeMethod.MergeMethod;

// Compile-time checks: a caller can name what it passes.
const narrow = (patch: PullRequestPatch) => pulls.update(1, patch);
const wide = (patch: PullRequestPatch, options: UpdatePullRequestOptions) => pulls.update(1, patch, options);
const getWide = (options: GetPullRequestOptions) => pulls.get(1, options);
const getNarrow = (options: GetPullRequestOptions & { readonly mergeCommits?: false }) => pulls.get(1, options);
const listWide = (options: ListPullRequestsOptions) => pulls.list(options);
const listNarrow = (options: ListPullRequestsOptions & { readonly mergeCommits?: false }) => pulls.list(options);
const autoMerge = (pull: PullRequestInfo) => pulls.setAutoMerge(pull, method);

describe("the option types a caller can name", () => {
	it("are the parameters of the methods they are named for", () => {
		assertSame<Parameters<PullRequestShape["create"]>[0], CreatePullRequestOptions>();
		assertSame<Parameters<PullRequestShape["upsert"]>[0], UpsertPullRequestOptions>();
		assertSame<Exclude<Parameters<PullRequestShape["merge"]>[1], undefined>, MergePullRequestOptions>();
		assertSame<Exclude<Parameters<GitCommit.Shape["readTree"]>[1], undefined>, GitCommit.ReadTreeOptions>();
		assertSame<Parameters<GitCommit.Shape["createTree"]>[0], GitCommit.CreateTreeOptions>();
		assertSame<Parameters<GitCommit.Shape["createCommit"]>[0], GitCommit.CreateCommitOptions>();
		assertSame<Parameters<GitCommit.Shape["commitFiles"]>[0], GitCommit.CommitFilesOptions>();
		assertSame<Parameters<GitHubReleaseShape["create"]>[0], CreateReleaseOptions>();
		assertSame<MergeMethod.MergeMethod, "merge" | "squash" | "rebase">();
		assertSame<Parameters<PullRequestShape["setAutoMerge"]>[1], MergeMethod.MergeMethod | "off">();
		assert.isFunction(autoMerge);
	});

	it("are the parameters of the reads, and of the writes with a record of their own", () => {
		assertSame<
			Exclude<Parameters<AttestationShape["listForSubject"]>[1], undefined>,
			ListAttestationsForSubjectOptions
		>();
		assertSame<Parameters<GitBranch.Shape["createLinked"]>[0], GitBranch.CreateLinkedOptions>();
		assertSame<Exclude<Parameters<GitHubCommit.Shape["list"]>[0], undefined>, GitHubCommit.ListOptions>();
		assertSame<Exclude<Parameters<GitHubContent.Shape["getFile"]>[1], undefined>, GitHubContent.GetFileOptions>();
		assertSame<Exclude<Parameters<GitHubContent.Shape["getFileOption"]>[1], undefined>, GitHubContent.GetFileOptions>();
		assertSame<Exclude<Parameters<GitHubIssueShape["list"]>[0], undefined>, ListIssuesOptions>();
		assertSame<Exclude<Parameters<GitHubReleaseShape["list"]>[0], undefined>, ListReleasesOptions>();
		assertSame<Parameters<GitHubReleaseShape["update"]>[1], ReleasePatch>();
		assertSame<Parameters<GitHubReleaseShape["uploadAsset"]>[1], ReleaseAssetInput>();
		assertSame<Exclude<Parameters<GitTag.Shape["list"]>[0], undefined>, GitTag.ListOptions>();
		assertSame<Exclude<Parameters<PullRequestShape["get"]>[1], undefined>, GetPullRequestOptions>();
		assertSame<Exclude<Parameters<PullRequestShape["list"]>[0], undefined>, ListPullRequestsOptions>();
		assertSame<Parameters<RepositorySecurity.Shape["setVulnerabilityAlerts"]>[0], RepositorySecurity.Options>();
		assertSame<Parameters<RepositorySecurity.Shape["setAutomatedSecurityFixes"]>[0], RepositorySecurity.Options>();
		assertSame<
			Parameters<RepositorySecurity.Shape["setPrivateVulnerabilityReporting"]>[0],
			RepositorySecurity.Options
		>();
		assertSame<Exclude<Parameters<WorkflowDispatchShape["dispatchAndWait"]>[2], undefined>, DispatchAndWaitOptions>();
		assert.isFunction(getWide);
	});

	it("keep the two error channels of get and list apart", () => {
		type GraphQLFailure = Effect.Error<ReturnType<PullRequestShape["mergeState"]>>;
		assertSame<Effect.Error<ReturnType<typeof getNarrow>>, GitHubError.GitHubError>();
		assertSame<Effect.Error<ReturnType<typeof getWide>>, GitHubError.GitHubError | GraphQLFailure>();
		assertSame<Effect.Error<ReturnType<typeof listNarrow>>, GitHubError.GitHubError>();
		assertSame<Effect.Error<ReturnType<typeof listWide>>, GitHubError.GitHubError | GraphQLFailure>();
		assert.isFunction(listWide);
	});

	it("keep update's two error channels apart", () => {
		assertSame<Effect.Error<ReturnType<typeof narrow>>, GitHubError.GitHubError>();
		assertSame<
			Effect.Error<ReturnType<typeof wide>>,
			GitHubError.GitHubError | Effect.Error<ReturnType<PullRequestShape["mergeState"]>>
		>();
		assertSame<Effect.Services<ReturnType<typeof narrow>>, Repo.Repo>();
		assert.isFunction(wide);
	});
});
