import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Option, Schema } from "effect";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubCommit from "../src/GitHubCommit.js";
import * as GitHubError from "../src/GitHubError.js";
import * as GraphQL from "../src/GraphQL.js";
import * as commitFile from "../src/internal/commitFile.js";
import * as githubError from "../src/internal/githubError.js";
import * as graphqlError from "../src/internal/graphqlError.js";
import * as rateLimitSnapshot from "../src/internal/rateLimitSnapshot.js";
import * as PullRequest from "../src/PullRequest.js";
import { harness } from "./harness.js";

/**
 * What `src/internal/` constructs is declared there and published by its
 * module. A caller matches on the published class, so each value the live
 * client builds has to be an instance of that very class, not of a copy.
 */
describe("the classes the internals build", () => {
	it("are published as they are, one declaration each", () => {
		assert.strictEqual(GitHubError.GitHubError, githubError.GitHubError);
		assert.strictEqual(GitHubError.Kind, githubError.Kind);
		assert.strictEqual(GitHubError.ValidationCode, githubError.ValidationCode);
		assert.strictEqual(GitHubError.ValidationEntry, githubError.ValidationEntry);
		assert.strictEqual(GraphQL.GitHubGraphQLError, graphqlError.GitHubGraphQLError);
		assert.strictEqual(GraphQL.ErrorEntry, graphqlError.ErrorEntry);
		assert.strictEqual(GitHubClient.RateLimitSnapshot, rateLimitSnapshot.RateLimitSnapshot);
		assert.strictEqual(GitHubCommit.CommitFile, commitFile.CommitFile);
		assert.strictEqual(GitHubCommit.FileStatus, commitFile.FileStatus);
	});

	it("keep their identifiers and tags", () => {
		assert.strictEqual(GitHubError.GitHubError.identifier, "GitHubError");
		assert.strictEqual(GitHubError.notFound("op", "x")._tag, "GitHubError");
		assert.strictEqual(GitHubError.ValidationEntry.identifier, "GitHubValidationEntry");
		assert.strictEqual(GraphQL.GitHubGraphQLError.identifier, "GitHubGraphQLError");
		assert.strictEqual(GraphQL.errorRefused("op", "x")._tag, "GitHubGraphQLError");
		assert.strictEqual(GraphQL.ErrorEntry.identifier, "GraphQLErrorEntry");
		assert.strictEqual(GitHubClient.RateLimitSnapshot.identifier, "RateLimitSnapshot");
		assert.strictEqual(GitHubCommit.CommitFile.identifier, "CommitFile");
	});

	it.effect("the transport fails a REST call with the published GitHubError", () =>
		Effect.gen(function* () {
			const { base } = harness([
				{ status: 422, body: { message: "Validation Failed", errors: [{ code: "missing", field: "sha" }] } },
			]);
			const error = yield* Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" })),
			).pipe(Effect.provide(base));
			assert.strictEqual(error.constructor, GitHubError.GitHubError);
			assert.strictEqual(error.validation?.[0]?.constructor, GitHubError.ValidationEntry);
		}),
	);

	it.effect("the transport fails a GraphQL call with the published GitHubGraphQLError", () =>
		Effect.gen(function* () {
			const { base } = harness([{ status: 200, body: { errors: [{ message: "no", type: "NOT_FOUND" }] } }]);
			const document = GraphQL.makeDocument({
				name: "viewer",
				document: "{ viewer { login } }",
				response: Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) }),
			});
			const error = yield* Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				Effect.flip(client.graphql(document, {})),
			).pipe(Effect.provide(base));
			assert.strictEqual(error.constructor, GraphQL.GitHubGraphQLError);
			assert.strictEqual(error.errors[0]?.constructor, GraphQL.ErrorEntry);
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
			const snapshot = yield* Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				Effect.andThen(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }), client.rateLimit),
			).pipe(Effect.provide(base));
			assert.strictEqual(Option.getOrThrow(snapshot).constructor, GitHubClient.RateLimitSnapshot);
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
				Effect.flatMap(GitHubCommit.GitHubCommit, (commits) => commits.changedFiles("c1")),
				Effect.flatMap(PullRequest.PullRequest, (pulls) => pulls.listFiles(7)),
			]).pipe(Effect.provide(layer));
			assert.strictEqual(committed[0]?.constructor, GitHubCommit.CommitFile);
			assert.strictEqual(pulled[0]?.constructor, GitHubCommit.CommitFile);
		}),
	);
});
