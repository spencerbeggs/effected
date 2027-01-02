import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import type { Effect } from "effect";
import type {
	CommitFilesOptions,
	CreateCommitOptions,
	CreatePullRequestOptions,
	CreateReleaseOptions,
	CreateTreeOptions,
	GitCommitShape,
	GitHubError,
	GitHubReleaseShape,
	MergeMethod,
	MergePullRequestOptions,
	PullRequestInfo,
	PullRequestPatch,
	PullRequestShape,
	ReadTreeOptions,
	Repo,
	UpdatePullRequestOptions,
	UpsertPullRequestOptions,
} from "../src/index.js";

declare const pulls: PullRequestShape;
declare const method: MergeMethod;

// Compile-time checks: a caller can name what it passes.
const narrow = (patch: PullRequestPatch) => pulls.update(1, patch);
const wide = (patch: PullRequestPatch, options: UpdatePullRequestOptions) => pulls.update(1, patch, options);
const autoMerge = (pull: PullRequestInfo) => pulls.setAutoMerge(pull, method);

describe("the option types a caller can name", () => {
	it("are the parameters of the methods they are named for", () => {
		assertSame<Parameters<PullRequestShape["create"]>[0], CreatePullRequestOptions>();
		assertSame<Parameters<PullRequestShape["upsert"]>[0], UpsertPullRequestOptions>();
		assertSame<Exclude<Parameters<PullRequestShape["merge"]>[1], undefined>, MergePullRequestOptions>();
		assertSame<Exclude<Parameters<GitCommitShape["readTree"]>[1], undefined>, ReadTreeOptions>();
		assertSame<Parameters<GitCommitShape["createTree"]>[0], CreateTreeOptions>();
		assertSame<Parameters<GitCommitShape["createCommit"]>[0], CreateCommitOptions>();
		assertSame<Parameters<GitCommitShape["commitFiles"]>[0], CommitFilesOptions>();
		assertSame<Parameters<GitHubReleaseShape["create"]>[0], CreateReleaseOptions>();
		assertSame<MergeMethod, "merge" | "squash" | "rebase">();
		assertSame<Parameters<PullRequestShape["setAutoMerge"]>[1], MergeMethod | "off">();
		assert.isFunction(autoMerge);
	});

	it("keep update's two error channels apart", () => {
		assertSame<Effect.Error<ReturnType<typeof narrow>>, GitHubError>();
		assertSame<
			Effect.Error<ReturnType<typeof wide>>,
			GitHubError | Effect.Error<ReturnType<PullRequestShape["mergeState"]>>
		>();
		assertSame<Effect.Services<ReturnType<typeof narrow>>, Repo>();
		assert.isFunction(wide);
	});
});
