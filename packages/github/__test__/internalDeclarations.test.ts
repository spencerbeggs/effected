import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Option, Schema } from "effect";
import { GitHubClient, RateLimitSnapshot } from "../src/GitHubClient.js";
import { CommitFile, FileStatus, GitHubCommit } from "../src/GitHubCommit.js";
import { GitHubError, GitHubErrorKind, GitHubValidationCode, GitHubValidationEntry } from "../src/GitHubError.js";
import { GitHubGraphQLError, GraphQLDocument, GraphQLErrorEntry } from "../src/GraphQL.js";
import * as commitFile from "../src/internal/commitFile.js";
import * as githubError from "../src/internal/githubError.js";
import * as graphqlError from "../src/internal/graphqlError.js";
import * as rateLimitSnapshot from "../src/internal/rateLimitSnapshot.js";
import { PullRequest } from "../src/PullRequest.js";
import { harness } from "./harness.js";

/**
 * What `src/internal/` constructs is declared there and published by its
 * module. A caller matches on the published class, so each value the live
 * client builds has to be an instance of that very class, not of a copy.
 */
describe("the classes the internals build", () => {
	it("are published as they are, one declaration each", () => {
		assert.strictEqual(GitHubError, githubError.GitHubError);
		assert.strictEqual(GitHubErrorKind, githubError.GitHubErrorKind);
		assert.strictEqual(GitHubValidationCode, githubError.GitHubValidationCode);
		assert.strictEqual(GitHubValidationEntry, githubError.GitHubValidationEntry);
		assert.strictEqual(GitHubGraphQLError, graphqlError.GitHubGraphQLError);
		assert.strictEqual(GraphQLErrorEntry, graphqlError.GraphQLErrorEntry);
		assert.strictEqual(RateLimitSnapshot, rateLimitSnapshot.RateLimitSnapshot);
		assert.strictEqual(CommitFile, commitFile.CommitFile);
		assert.strictEqual(FileStatus, commitFile.FileStatus);
	});

	it("keep their identifiers and tags", () => {
		assert.strictEqual(GitHubError.identifier, "GitHubError");
		assert.strictEqual(GitHubError.notFound("op", "x")._tag, "GitHubError");
		assert.strictEqual(GitHubValidationEntry.identifier, "GitHubValidationEntry");
		assert.strictEqual(GitHubGraphQLError.identifier, "GitHubGraphQLError");
		assert.strictEqual(GitHubGraphQLError.refused("op", "x")._tag, "GitHubGraphQLError");
		assert.strictEqual(GraphQLErrorEntry.identifier, "GraphQLErrorEntry");
		assert.strictEqual(RateLimitSnapshot.identifier, "RateLimitSnapshot");
		assert.strictEqual(CommitFile.identifier, "CommitFile");
	});

	it.effect("the transport fails a REST call with the published GitHubError", () =>
		Effect.gen(function* () {
			const { base } = harness([
				{ status: 422, body: { message: "Validation Failed", errors: [{ code: "missing", field: "sha" }] } },
			]);
			const error = yield* Effect.flatMap(GitHubClient, (client) =>
				Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" })),
			).pipe(Effect.provide(base));
			assert.strictEqual(error.constructor, GitHubError);
			assert.strictEqual(error.validation?.[0]?.constructor, GitHubValidationEntry);
		}),
	);

	it.effect("the transport fails a GraphQL call with the published GitHubGraphQLError", () =>
		Effect.gen(function* () {
			const { base } = harness([{ status: 200, body: { errors: [{ message: "no", type: "NOT_FOUND" }] } }]);
			const document = GraphQLDocument.make({
				name: "viewer",
				document: "{ viewer { login } }",
				response: Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) }),
			});
			const error = yield* Effect.flatMap(GitHubClient, (client) => Effect.flip(client.graphql(document, {}))).pipe(
				Effect.provide(base),
			);
			assert.strictEqual(error.constructor, GitHubGraphQLError);
			assert.strictEqual(error.errors[0]?.constructor, GraphQLErrorEntry);
		}),
	);

	it.effect("the transport keeps the published RateLimitSnapshot", () =>
		Effect.gen(function* () {
			const { base } = harness([
				{
					status: 200,
					body: {},
					headers: { "x-ratelimit-remaining": "9", "x-ratelimit-limit": "10", "x-ratelimit-reset": "100" },
				},
			]);
			const snapshot = yield* Effect.flatMap(GitHubClient, (client) =>
				Effect.andThen(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }), client.rateLimit),
			).pipe(Effect.provide(base));
			assert.strictEqual(Option.getOrThrow(snapshot).constructor, RateLimitSnapshot);
		}),
	);

	it.effect("a commit's files and a pull request's are the published CommitFile", () =>
		Effect.gen(function* () {
			const raw = { filename: "a.ts", status: "added", additions: 1, deletions: 0 };
			const { base } = harness([
				{ status: 200, body: { files: [raw] } },
				{ status: 200, body: [raw] },
			]);
			const layer = Layer.mergeAll(GitHubCommit.layer, PullRequest.layer).pipe(Layer.provideMerge(base));
			const [committed, pulled] = yield* Effect.all([
				Effect.flatMap(GitHubCommit, (commits) => commits.changedFiles("c1")),
				Effect.flatMap(PullRequest, (pulls) => pulls.listFiles(7)),
			]).pipe(Effect.provide(layer));
			assert.strictEqual(committed[0]?.constructor, CommitFile);
			assert.strictEqual(pulled[0]?.constructor, CommitFile);
		}),
	);
});
