import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import * as GitBranch from "../src/GitBranch.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubContent from "../src/GitHubContent.js";
import * as GitHubError from "../src/GitHubError.js";
import * as GitTag from "../src/GitTag.js";
import * as Repo from "../src/Repo.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import type { Reply } from "./fixtures.js";
import { fetchClient, scriptedFetch } from "./fixtures.js";
import { REPO } from "./harness.js";

const content = Effect.flatMap(GitHubContent.GitHubContent, (contents) => contents.getFile("docs"));
const branch = (
	use: (
		branches: (typeof GitBranch.GitBranch)["Service"],
	) => Effect.Effect<unknown, GitHubError.GitHubError, Repo.Repo>,
) => Effect.flatMap(GitBranch.GitBranch, use);
const tag = (
	use: (tags: (typeof GitTag.GitTag)["Service"]) => Effect.Effect<unknown, GitHubError.GitHubError, Repo.Repo>,
) => Effect.flatMap(GitTag.GitTag, use);

const ok = (body: unknown): Reply => ({ status: 200, body });
const TAG_OBJECT = { object: { type: "tag", sha: "t" } };

/** What refuses, what GitHub had answered by then, and how many requests that took. */
const REFUSALS: ReadonlyArray<
	readonly [
		operation: string,
		reason: string,
		replies: ReadonlyArray<Reply>,
		sent: number,
		run: Effect.Effect<
			unknown,
			GitHubError.GitHubError,
			GitBranch.GitBranch | GitHubContent.GitHubContent | GitTag.GitTag | Repo.Repo
		>,
	]
> = [
	["GitHubContent.getFile", "docs is a directory", [ok([])], 1, content],
	["GitHubContent.getFile", "docs is a symlink, not a file", [ok({ type: "symlink" })], 1, content],
	["GitHubContent.getFile", "too large", [ok({ type: "file", encoding: "none", content: "" })], 1, content],
	["GitBranch.create", "a branch name is required", [], 0, branch((b) => b.create("refs/heads/", "abc"))],
	["GitBranch.sha", "a branch name is required", [], 0, branch((b) => b.sha(" "))],
	["GitTag.create", "a tag name is required", [], 0, tag((t) => t.create("refs/tags/", "abc"))],
	["GitTag.resolve", "nests deeper than", [ok(TAG_OBJECT)], 6, tag((t) => t.resolve("v1"))],
	["GitTag.resolve", "points at a tree", [ok({ object: { type: "tree", sha: "t" } })], 1, tag((t) => t.resolve("v1"))],
];

describe("a check in the package that refuses", () => {
	for (const [operation, reason, replies, sent, run] of REFUSALS) {
		it.effect(`${operation}: ${reason}, with no status and no retry`, () =>
			Effect.gen(function* () {
				const script = scriptedFetch(replies);
				// The default policy, so a refusal that could be retried would hang on the clock.
				const client = GitHubClient.layerFromToken({ token: Redacted.make("ghs_test") }).pipe(
					Layer.provide(fetchClient(script.fetch)),
				);
				const error = yield* Effect.flip(run).pipe(
					Effect.provide(
						Layer.mergeAll(GitHubContent.layer, GitBranch.layer, GitTag.layer).pipe(Layer.provideMerge(client)),
					),
					Effect.provide(Repo.layer(REPO)),
				);
				assert.strictEqual(error.kind, "refused");
				assert.strictEqual(error.operation, operation);
				assert.include(error.reason, reason);
				assert.isFalse("status" in error && error.status !== undefined);
				assert.strictEqual(error.message, `${operation} failed: ${error.reason}`);
				assert.strictEqual(script.count(), sent);
			}),
		);
	}

	it("is never retried", () => {
		const error = GitHubError.refused("GitBranch.create", "a branch name is required");
		assert.strictEqual(error.kind, "refused");
		assert.isFalse(error.retryable);
		assert.isFalse(RetryPolicy.standard.retries(error));
	});
});
