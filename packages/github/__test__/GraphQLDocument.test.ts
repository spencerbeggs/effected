import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect, Schema } from "effect";
import type { GitHubClientShape } from "../src/GitHubClient.js";
import { GitHubClient } from "../src/GitHubClient.js";
import * as GraphQL from "../src/GraphQL.js";
import { GitHubFixtures } from "../src/testing.js";
import { harness } from "./harness.js";

const Commits = GraphQL.makeDocument({
	name: "commitsSince",
	document: "query ($login: String!, $since: DateTime!) { user(login: $login) { id } }",
	variables: Schema.Struct({ login: Schema.String, since: Schema.DateFromString }),
	response: Schema.Struct({ user: Schema.Struct({ createdAt: Schema.DateFromString }) }),
});

const Viewer = GraphQL.makeDocument({
	name: "viewer",
	document: "query { viewer { login } }",
	response: Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) }),
});

const Labels = GraphQL.makeDocument({
	name: "labels",
	document: "query ($owner: String!, $first: Int!, $after: String) { x }",
	variables: Schema.Struct({ owner: Schema.String, first: Schema.Int, after: Schema.NullOr(Schema.String) }),
	response: Schema.Struct({ nodes: Schema.Array(Schema.String), pageInfo: GraphQL.PageInfo }),
});

const NoCursor = GraphQL.makeDocument({
	name: "noCursor",
	document: "query ($owner: String!, $first: Int!, $after: String) { x }",
	variables: Schema.Struct({ owner: Schema.String }),
	response: Schema.Struct({ nodes: Schema.Array(Schema.String), pageInfo: GraphQL.PageInfo }),
});

const SINCE = new Date("2026-12-01T10:00:00.000Z");

declare const client: GitHubClientShape;

describe("GraphQL.makeDocument types both sides in one call", () => {
	it("infers the answer from response and the variables from variables", () => {
		assertSame<
			typeof Commits,
			GraphQL.Document<
				{ readonly user: { readonly createdAt: Date } },
				{ readonly login: string; readonly since: Date }
			>
		>();
		assertSame<
			typeof Viewer,
			GraphQL.Document<{ readonly viewer: { readonly login: string } }, Record<string, never>>
		>();
	});

	it("checks a call's variables against the document", () => {
		const calls = [
			() => client.graphql(Commits, { login: "octocat", since: SINCE }),
			// @ts-expect-error a variable of the wrong type: the encoded string, not the Date
			() => client.graphql(Commits, { login: "octocat", since: "2026-12-01" }),
			// @ts-expect-error a missing variable
			() => client.graphql(Commits, { login: "octocat" }),
			// @ts-expect-error a variable the document does not declare
			() => client.graphql(Commits, { login: "octocat", since: SINCE, first: 1 }),
			() => client.graphql(Viewer, {}),
			// @ts-expect-error a document without variables takes none
			() => client.graphql(Viewer, { login: "octocat" }),
			() => GraphQL.paginateConnection(client, Labels, { owner: "acme" }, (page) => page),
			// @ts-expect-error a connection's own variables are checked too
			() => GraphQL.paginateConnection(client, Labels, { owner: 1 }, (page) => page),
			// @ts-expect-error a walk sends first and after, so its document declares both
			() => GraphQL.paginateConnection(client, NoCursor, { owner: "acme" }, (page) => page),
		];
		assert.lengthOf(calls, 9);
	});

	it("keeps documents with different variables apart, in both directions", () => {
		interface Answer {
			readonly nodes: ReadonlyArray<string>;
		}
		const narrow = null as unknown as GraphQL.Document<Answer, { readonly owner: string }>;
		const wide = null as unknown as GraphQL.Document<Answer, { readonly owner: string; readonly after: string }>;
		// @ts-expect-error the document needs a variable its caller would not send
		const missing: typeof narrow = wide;
		// @ts-expect-error the caller would send a variable the document does not declare
		const extra: typeof wide = narrow;
		assert.deepStrictEqual([missing, extra], [null, null]);
	});
});

describe("a document's variables are encoded by its schema", () => {
	it.effect("a Date goes out as its encoded string", () =>
		Effect.gen(function* () {
			const { script, base } = harness([
				{ status: 200, body: { data: { user: { createdAt: "2020-01-01T00:00:00.000Z" } } } },
			]);
			const answer = yield* Effect.flatMap(GitHubClient, (github) =>
				github.graphql(Commits, { login: "octocat", since: SINCE }),
			).pipe(Effect.provide(base));
			assert.deepStrictEqual(answer.user.createdAt, new Date("2020-01-01T00:00:00.000Z"));
			assert.deepStrictEqual(JSON.parse(script.calls[0]?.body ?? "null"), {
				query: Commits.document,
				variables: { login: "octocat", since: "2026-12-01T10:00:00.000Z" },
			});
		}),
	);

	it.effect("a key the schema does not declare is not sent", () =>
		Effect.gen(function* () {
			const { script, base } = harness([
				{ status: 200, body: { data: { user: { createdAt: "2020-01-01T00:00:00.000Z" } } } },
			]);
			const variables = { login: "octocat", since: SINCE, stray: 1 };
			yield* Effect.flatMap(GitHubClient, (github) => github.graphql(Commits, variables)).pipe(Effect.provide(base));
			assert.deepStrictEqual(Object.keys(JSON.parse(script.calls[0]?.body ?? "null").variables), ["login", "since"]);
		}),
	);

	it.effect("a value the schema refuses fails refused, with nothing sent, on the live client and on each double", () =>
		Effect.gen(function* () {
			const SECRET = 8_675_309;
			const reasons: Array<string> = [];
			for (const [document, variables, where] of [
				[Commits, { login: SECRET, since: SINCE }, '["login"]'],
				[Viewer, { login: SECRET }, '["login"]'],
			] as const) {
				const call = Effect.flatMap(GitHubClient, (github) =>
					github.graphql(document as unknown as GraphQL.Document<unknown, Record<string, unknown>>, variables),
				);
				const { script, base } = harness([{ status: 200, body: { data: {} } }]);
				const requested: Array<GitHubFixtures.RecordedCall> = [];
				let stubbed = 0;
				const clients = {
					live: base,
					layerFixture: GitHubFixtures.layer({ graphql: { [document.name]: {} }, requested }),
					layerTest: GitHubClient.layerTest({
						graphql: () =>
							Effect.sync(() => {
								stubbed += 1;
								return {} as never;
							}),
					}),
				};
				for (const [name, layer] of Object.entries(clients)) {
					const error = yield* Effect.flip(call).pipe(Effect.provide(layer));
					assert.instanceOf(error, GraphQL.GitHubGraphQLError, name);
					assert.deepStrictEqual([error.kind, error.operation, error.errors], ["refused", document.name, []], name);
					assert.isFalse(error.retryable, name);
					assert.include(error.reason, where, name);
					assert.notInclude(JSON.stringify(error), String(SECRET), name);
					reasons.push(error.reason);
				}
				assert.strictEqual(new Set(reasons.splice(0)).size, 1, "one reason on every client");
				assert.deepStrictEqual([script.count(), requested.length, stubbed], [0, 0, 0]);
			}
		}),
	);

	it.effect("a connection walk refuses before its first page", () =>
		Effect.gen(function* () {
			const { script, base } = harness([{ status: 200, body: { data: {} } }]);
			const error = yield* Effect.flatMap(GitHubClient, (github) =>
				Effect.flip(GraphQL.paginateConnection(github, Labels, { owner: 1 as unknown as string }, (page) => page)),
			).pipe(Effect.provide(base));
			assert.deepStrictEqual([error.kind, error.operation, script.count()], ["refused", "labels", 0]);
		}),
	);
});

describe("GraphQL.makeDocument headers", () => {
	it("refuses a header the client owns, in a RangeError that names both", () => {
		assert.throws(
			() =>
				GraphQL.makeDocument({
					name: "clobber",
					document: "query { viewer { login } }",
					variables: Schema.Struct({}),
					response: Schema.Unknown,
					headers: { Authorization: "token x" },
				}),
			RangeError,
			/^GraphQLDocument "clobber" may not set the "authorization" header: the client owns the credential and the request body$/,
		);
	});
});
