import { assert, describe, it } from "@effect/vitest";
import { Effect, Option } from "effect";
import type * as GitHubError from "../src/GitHubError.js";
import type * as GraphQL from "../src/GraphQL.js";
import type { PullRequestShape } from "../src/PullRequest.js";
import { PullRequest, PullRequestHeadRepo, PullRequestInfo } from "../src/PullRequest.js";
import type * as Repo from "../src/Repo.js";
import type { Reply } from "./fixtures.js";
import { harness } from "./harness.js";

/**
 * `PullRequestInfo`'s head repository, author and commit count (effected#1559),
 * through the real client over scripted replies.
 *
 * The replies carry what GitHub's two wire shapes carry: the single
 * pull-request answer has `commits`, the list answer does not, and both have
 * `head.repo`, `base.repo` and `user`.
 */

const drive = <A>(
	replies: ReadonlyArray<Reply>,
	use: (pulls: PullRequestShape) => Effect.Effect<A, GitHubError.GitHubError | GraphQL.GitHubGraphQLError, Repo.Repo>,
) =>
	Effect.gen(function* () {
		const { script, base } = harness(replies);
		const value = yield* Effect.flatMap(PullRequest, use).pipe(Effect.provide(PullRequest.layer), Effect.provide(base));
		return { value, script };
	});

const BASE_REPO = { id: 100, name: "kit", owner: { login: "acme" }, fork: false };
const FORK_REPO = { id: 200, name: "kit", owner: { login: "contributor" }, fork: true };

/** The list wire shape: no `commits`. */
const listed = (number: number, extra: Record<string, unknown> = {}) => ({
	number,
	node_id: `PR_${number}`,
	html_url: `https://github.com/acme/kit/pull/${number}`,
	title: `pr ${number}`,
	state: "open",
	head: { ref: "feature", sha: "feature-sha", repo: BASE_REPO },
	base: { ref: "main", sha: "base-sha", repo: BASE_REPO },
	user: { login: "octocat" },
	draft: false,
	merged_at: null,
	...extra,
});

/** The single pull-request wire shape: the list shape plus `merged` and `commits`. */
const single = (number: number, extra: Record<string, unknown> = {}) =>
	listed(number, { merged: false, commits: 1, ...extra });

const headFrom = (repo: unknown) => ({ ref: "feature", sha: "feature-sha", repo });

describe("PullRequestInfo head repository, author and commit count", () => {
	it.effect("a same-repository pull request names its repository and is not a fork", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive([{ status: 200, body: single(1) }], (pulls) => pulls.get(1));
			assert.deepStrictEqual(
				value.headRepo,
				Option.some(PullRequestHeadRepo.make({ owner: "acme", name: "kit", fork: false })),
			);
			assert.deepStrictEqual(value.author, Option.some("octocat"));
			assert.strictEqual(value.commits, 1);
			assert.strictEqual(script.count(), 1);
		}),
	);

	it.effect("a fork's pull request names the fork and is a fork", () =>
		Effect.gen(function* () {
			const { value } = yield* drive(
				[{ status: 200, body: single(2, { head: headFrom(FORK_REPO), commits: 3 }) }],
				(pulls) => pulls.get(2),
			);
			assert.deepStrictEqual(
				value.headRepo,
				Option.some(PullRequestHeadRepo.make({ owner: "contributor", name: "kit", fork: true })),
			);
			assert.strictEqual(value.commits, 3);
		}),
	);

	it.effect("fork compares the head repository with the base, not GitHub's own fork flag", () =>
		Effect.gen(function* () {
			// A pull request opened inside a fork, from one of the fork's own
			// branches: GitHub says `repo.fork: true`, and the head is not elsewhere.
			const inside = yield* drive(
				[
					{
						status: 200,
						body: single(3, { head: headFrom(FORK_REPO), base: { ref: "main", sha: "b", repo: FORK_REPO } }),
					},
				],
				(pulls) => pulls.get(3),
			);
			assert.isFalse(Option.getOrThrow(inside.value.headRepo).fork);

			// From the upstream repository into its fork: `repo.fork: false` on
			// the head, which still lives in another repository.
			const upstream = yield* drive(
				[
					{
						status: 200,
						body: single(4, { head: headFrom(BASE_REPO), base: { ref: "main", sha: "b", repo: FORK_REPO } }),
					},
				],
				(pulls) => pulls.get(4),
			);
			assert.isTrue(Option.getOrThrow(upstream.value.headRepo).fork);

			// A renamed base repository keeps its id, so a same-repository head
			// answered under the old name is still not a fork.
			const renamed = yield* drive(
				[{ status: 200, body: single(5, { head: headFrom({ ...BASE_REPO, name: "old-name" }) }) }],
				(pulls) => pulls.get(5),
			);
			assert.isFalse(Option.getOrThrow(renamed.value.headRepo).fork);
		}),
	);

	it.effect("a deleted head repository is none", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: single(6, { head: headFrom(null) }) }], (pulls) =>
				pulls.get(6),
			);
			assert.isTrue(Option.isNone(value.headRepo));
			assert.strictEqual(value.head, "feature");
			assert.deepStrictEqual(value.author, Option.some("octocat"));
		}),
	);

	it.effect("a ghost author is none", () =>
		Effect.gen(function* () {
			const { value } = yield* drive([{ status: 200, body: single(7, { user: null }) }], (pulls) => pulls.get(7));
			assert.isTrue(Option.isNone(value.author));
			assert.isTrue(Option.isSome(value.headRepo));
		}),
	);

	it.effect("a list answer has the head repository and author, no commit count, and costs one request", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive(
				[{ status: 200, body: [listed(8), listed(9, { head: headFrom(FORK_REPO), user: null })] }],
				(pulls) => pulls.list({ state: "open" }),
			);
			assert.strictEqual(script.count(), 1);
			assert.deepStrictEqual(
				value.map((pull) => pull.commits),
				[undefined, undefined],
			);
			assert.isFalse(Object.hasOwn(value[0] ?? {}, "commits"));
			assert.deepStrictEqual(
				value.map((pull) => Option.map(pull.headRepo, (repo) => repo.fork)),
				[Option.some(false), Option.some(true)],
			);
			assert.deepStrictEqual(
				value.map((pull) => pull.author),
				[Option.some("octocat"), Option.none()],
			);
		}),
	);

	it.effect("listAssociatedWithCommit has no commit count either", () =>
		Effect.gen(function* () {
			const { value, script } = yield* drive([{ status: 200, body: [listed(10)] }], (pulls) =>
				pulls.listAssociatedWithCommit("abc123"),
			);
			assert.strictEqual(script.count(), 1);
			assert.isUndefined(value[0]?.commits);
			assert.isTrue(Option.isSome(value[0]?.headRepo ?? Option.none()));
		}),
	);

	it.effect("create and update answer the single shape, so they carry the commit count", () =>
		Effect.gen(function* () {
			const created = yield* drive([{ status: 201, body: single(11, { commits: 2 }) }], (pulls) =>
				pulls.create({ title: "t", head: "feature", base: "main" }),
			);
			assert.strictEqual(created.value.commits, 2);
			assert.deepStrictEqual(created.value.author, Option.some("octocat"));

			const updated = yield* drive([{ status: 200, body: single(11, { commits: 4 }) }], (pulls) =>
				pulls.update(11, { title: "t2" }),
			);
			assert.strictEqual(updated.value.commits, 4);
		}),
	);

	it.effect("filling a merge commit keeps the head repository, author and commit count", () =>
		Effect.gen(function* () {
			// `withMergeCommits` rebuilds the value; the new fields must survive it.
			const { value } = yield* drive(
				[
					{
						status: 200,
						body: single(12, {
							state: "closed",
							merged: true,
							merged_at: "2026-01-01T00:00:00Z",
							head: headFrom(FORK_REPO),
							commits: 5,
						}),
					},
					{ status: 200, body: { data: { nodes: [{ mergeCommit: { oid: "merge-sha" } }] } } },
				],
				(pulls) => pulls.get(12, { mergeCommits: true }),
			);
			assert.strictEqual(value.mergeCommitSha, "merge-sha");
			assert.strictEqual(value.commits, 5);
			assert.isTrue(Option.getOrThrow(value.headRepo).fork);
			assert.deepStrictEqual(value.author, Option.some("octocat"));
		}),
	);

	it.effect("a pull request with no base repository is a decode failure, not a guess", () =>
		Effect.gen(function* () {
			const error = yield* drive(
				[{ status: 200, body: single(13, { base: { ref: "main", sha: "base-sha" } }) }],
				(pulls) => pulls.get(13),
			).pipe(Effect.flip);
			assert.strictEqual(error._tag, "GitHubError");
			assert.strictEqual(error.kind, "decode");
		}),
	);

	it("a value built without the new fields still constructs, reading as none and absent", () => {
		const info = PullRequestInfo.make({
			number: 1,
			nodeId: "PR_1",
			url: "https://github.com/acme/kit/pull/1",
			title: "t",
			state: "open",
			head: "feature",
			headSha: "h",
			base: "main",
			baseSha: "b",
			draft: false,
			merged: false,
			mergedAt: Option.none(),
		});
		assert.isTrue(Option.isNone(info.headRepo));
		assert.isTrue(Option.isNone(info.author));
		assert.isUndefined(info.commits);
	});
});
