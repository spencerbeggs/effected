import { assert, describe, it } from "@effect/vitest";
import {
	Cause,
	ConfigProvider,
	Deferred,
	Duration,
	Effect,
	Exit,
	Fiber,
	Layer,
	Option,
	Redacted,
	Schema,
	Stream,
} from "effect";
import { TestClock } from "effect/testing";
import type * as GitHubApp from "../src/GitHubApp.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubError from "../src/GitHubError.js";
import * as GitHubRelease from "../src/GitHubRelease.js";
import * as GraphQL from "../src/GraphQL.js";
import * as PageOptions from "../src/PageOptions.js";
import * as Repo from "../src/Repo.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import { GitHubFixtures } from "../src/testing.js";
import type { HangMode, Reply } from "./fixtures.js";
import { fetchClient, hangingFetch, linkNext, rateLimitHeaders, scriptedFetch } from "./fixtures.js";
import { defectMessage } from "./harness.js";

const TOKEN = Redacted.make("ghs_test");

/** No sleeping between retries, so retry counts are testable without a clock. */
const INSTANT_RETRY = RetryPolicy.RetryPolicy.make({
	maxRetries: 2,
	baseDelay: Duration.zero,
	maxDelay: Duration.zero,
	respectRetryAfter: false,
	maxServerAdvisedDelay: Duration.zero,
});

const withClient = <A, E>(
	replies: ReadonlyArray<Reply>,
	use: (client: GitHubClient.GitHubClient["Service"], script: ReturnType<typeof scriptedFetch>) => Effect.Effect<A, E>,
	options: { retry?: RetryPolicy.RetryPolicy; apiVersion?: string } = {},
): Effect.Effect<A, E> =>
	Effect.gen(function* () {
		const script = scriptedFetch(replies);
		const layer = GitHubClient.layerFromToken({
			token: TOKEN,
			retry: options.retry ?? RetryPolicy.none,
			...(options.apiVersion !== undefined ? { apiVersion: options.apiVersion } : {}),
		}).pipe(Layer.provide(fetchClient(script.fetch)));
		return yield* Effect.provide(
			Effect.flatMap(GitHubClient.GitHubClient, (client) => use(client, script)),
			layer,
		);
	});

describe("GitHubClient.request", () => {
	it.effect("returns the route's typed data", () =>
		withClient([{ status: 200, body: { default_branch: "main", node_id: "R_1" } }], (client) =>
			Effect.gen(function* () {
				const repo = yield* client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
				// `default_branch` is typed as string by the route alone — no cast.
				assert.strictEqual(repo.default_branch, "main");
				assert.strictEqual(repo.node_id, "R_1");
			}),
		),
	);

	it.effect("sends the route's method and interpolated path", () =>
		withClient([{ status: 200, body: {} }], (client, script) =>
			Effect.gen(function* () {
				yield* client.request("GET /repos/{owner}/{repo}", { owner: "acme", repo: "widget" });
				assert.strictEqual(script.calls[0]?.method, "GET");
				assert.include(script.calls[0]?.url ?? "", "/repos/acme/widget");
			}),
		),
	);

	it.effect("authenticates with the token", () =>
		withClient([{ status: 200, body: {} }], (client, script) =>
			Effect.gen(function* () {
				yield* client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
				assert.strictEqual(script.calls[0]?.headers.authorization, "token ghs_test");
			}),
		),
	);

	it.effect("classifies a 404 as notFound", () =>
		withClient([{ status: 404, body: { message: "Not Found" } }], (client) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }));
				assert.strictEqual(error.kind, "notFound");
				assert.strictEqual(error.status, 404);
				assert.strictEqual(error.operation, "GET /repos/{owner}/{repo}");
			}),
		),
	);

	it.effect("classifies a 422 saying already-exists structurally", () =>
		withClient(
			[{ status: 422, body: { message: "Validation Failed", errors: [{ message: "Reference already exists" }] } }],
			(client) =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(
						client.request("POST /repos/{owner}/{repo}/git/refs", { owner: "o", repo: "r", ref: "x", sha: "y" }),
					);
					assert.strictEqual(error.kind, "alreadyExists");
				}),
		),
	);

	it.effect("classifies the releases endpoint's code-only duplicate as alreadyExists and carries the entry", () =>
		withClient(
			[
				{
					status: 422,
					body: {
						message: "Validation Failed",
						errors: [{ resource: "Release", code: "already_exists", field: "tag_name" }],
					},
				},
			],
			(client) =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(
						client.request("POST /repos/{owner}/{repo}/releases", { owner: "o", repo: "r", tag_name: "v1.0.0" }),
					);
					assert.strictEqual(error.kind, "alreadyExists");
					assert.deepStrictEqual(
						error.validation?.map((entry) => ({ ...entry })),
						[{ resource: "Release", field: "tag_name", code: "already_exists" }],
					);
				}),
		),
	);

	it.effect("classifies every other documented validation code as rejected, keeping the code inspectable", () =>
		Effect.forEach(
			["missing", "missing_field", "invalid", "unprocessable", "custom"] as const,
			(code) =>
				withClient(
					[
						{
							status: 422,
							body: { message: "Validation Failed", errors: [{ resource: "Release", code, field: "tag_name" }] },
						},
					],
					(client) =>
						Effect.gen(function* () {
							const error = yield* Effect.flip(
								client.request("POST /repos/{owner}/{repo}/releases", { owner: "o", repo: "r", tag_name: "v1" }),
							);
							assert.strictEqual(error.kind, "rejected", code);
							assert.isFalse(error.retryable, code);
							assert.isTrue(GitHubError.hasValidationCode(code)(error), code);
							assert.isFalse(GitHubError.hasValidationCode("already_exists")(error), code);
						}),
				),
			{ discard: true },
		),
	);

	it.effect("leaves validation absent on a prose-only 422", () =>
		withClient([{ status: 422, body: { message: "Update is not a fast forward" } }], (client) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(
					client.request("PATCH /repos/{owner}/{repo}/git/refs/{ref}", {
						owner: "o",
						repo: "r",
						ref: "heads/x",
						sha: "y",
					}),
				);
				assert.strictEqual(error.kind, "rejected");
				assert.isUndefined(error.validation);
			}),
		),
	);

	it.effect("records rate-limit headers off a successful response", () =>
		withClient(
			[{ status: 200, body: {}, headers: rateLimitHeaders({ remaining: 4_321, resetEpochSeconds: 1_700_000_090 }) }],
			(client) =>
				Effect.gen(function* () {
					assert.isTrue(Option.isNone(yield* client.rateLimit), "nothing observed before the first call");
					yield* client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
					const snapshot = yield* client.rateLimit;
					assert.deepStrictEqual(
						snapshot,
						Option.some(
							GitHubClient.RateLimitSnapshot.make({ remaining: 4_321, limit: 5_000, resetEpochSeconds: 1_700_000_090 }),
						),
					);
				}),
		),
	);

	it.effect("records rate-limit headers off a FAILED response too", () =>
		withClient(
			[
				{
					status: 403,
					body: { message: "rate limited" },
					headers: rateLimitHeaders({ remaining: 0, resetEpochSeconds: 1_700_000_090 }),
				},
			],
			(client) =>
				Effect.gen(function* () {
					yield* Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }));
					const snapshot = yield* client.rateLimit;
					assert.isTrue(Option.isSome(snapshot));
					assert.isTrue(Option.getOrThrow(snapshot).isExhausted);
				}),
		),
	);
});

describe("GitHubClient retry", () => {
	it.effect("retries a 500 and succeeds", () =>
		withClient(
			[
				{ status: 500, body: { message: "boom" } },
				{ status: 200, body: { default_branch: "main" } },
			],
			(client, script) =>
				Effect.gen(function* () {
					const repo = yield* client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
					assert.strictEqual(repo.default_branch, "main");
					assert.strictEqual(script.count(), 2);
				}),
			{ retry: INSTANT_RETRY },
		),
	);

	it.effect("gives up after maxRetries and surfaces the failure", () =>
		withClient(
			[{ status: 503, body: { message: "down" } }],
			(client, script) =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }));
					assert.strictEqual(error.kind, "transport");
					assert.strictEqual(script.count(), 3, "one attempt plus two retries");
				}),
			{ retry: INSTANT_RETRY },
		),
	);

	it.effect("never retries a 404", () =>
		withClient(
			[{ status: 404, body: { message: "Not Found" } }],
			(client, script) =>
				Effect.gen(function* () {
					yield* Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }));
					assert.strictEqual(script.count(), 1);
				}),
			{ retry: INSTANT_RETRY },
		),
	);

	it.effect("never retries a permission denial", () =>
		// A bare 403 is "you may not", and the package this replaces retried it
		// because its rate-limiter retry carried no predicate.
		withClient(
			[{ status: 403, body: { message: "Resource not accessible by integration" } }],
			(client, script) =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }));
					assert.strictEqual(error.kind, "unauthorized");
					assert.strictEqual(script.count(), 1);
				}),
			{ retry: INSTANT_RETRY },
		),
	);

	it.effect("does not retry at all when retry is off", () =>
		withClient([{ status: 500, body: { message: "boom" } }], (client, script) =>
			Effect.gen(function* () {
				yield* Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }));
				assert.strictEqual(script.count(), 1);
			}),
		),
	);
});

describe("GitHubClient.paginate", () => {
	const page = (numbers: ReadonlyArray<number>, next?: string): Reply => ({
		status: 200,
		body: numbers.map((number) => ({ number })),
		...(next !== undefined ? { headers: linkNext(next) } : {}),
	});

	it.effect("follows Link headers across pages", () =>
		withClient(
			[
				page([1, 2], "https://api.github.com/repositories/1/pulls?page=2"),
				page([3, 4], "https://api.github.com/repositories/1/pulls?page=3"),
				page([5]),
			],
			(client, script) =>
				Effect.gen(function* () {
					const pulls = yield* client.paginate("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" });
					assert.deepStrictEqual(
						pulls.map((pull) => pull.number),
						[1, 2, 3, 4, 5],
					);
					assert.strictEqual(script.count(), 3);
				}),
		),
	);

	it.effect("stops issuing requests at maxPages", () =>
		withClient(
			[
				page([1, 2], "https://api.github.com/repositories/1/pulls?page=2"),
				page([3, 4], "https://api.github.com/repositories/1/pulls?page=3"),
				page([5]),
			],
			(client, script) =>
				Effect.gen(function* () {
					const pulls = yield* client.paginate(
						"GET /repos/{owner}/{repo}/pulls",
						{ owner: "o", repo: "r" },
						PageOptions.PageOptions.make({ maxPages: 2 }),
					);
					assert.lengthOf(pulls, 4);
					assert.strictEqual(script.count(), 2, "the third page must never be requested");
				}),
		),
	);

	it.effect("requests the caller's page size", () =>
		withClient([page([1])], (client, script) =>
			Effect.gen(function* () {
				yield* client.paginate(
					"GET /repos/{owner}/{repo}/pulls",
					{ owner: "o", repo: "r" },
					PageOptions.PageOptions.make({ perPage: 25 }),
				);
				assert.strictEqual(script.queryOf(0).get("per_page"), "25");
			}),
		),
	);

	it.effect("defaults to GitHub's maximum page size", () =>
		withClient([page([1])], (client, script) =>
			Effect.gen(function* () {
				yield* client.paginate("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" });
				assert.strictEqual(script.queryOf(0).get("per_page"), "100");
			}),
		),
	);

	it.effect("lets an explicit parameter override the default page size", () =>
		withClient([page([1])], (client, script) =>
			Effect.gen(function* () {
				yield* client.paginate("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r", per_page: 7 });
				assert.strictEqual(script.queryOf(0).get("per_page"), "7");
			}),
		),
	);

	it.effect("surfaces a mid-walk failure as a typed error", () =>
		withClient(
			[page([1, 2], "https://api.github.com/repositories/1/pulls?page=2"), { status: 500, body: { message: "boom" } }],
			(client) =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(
						client.paginate("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" }),
					);
					assert.strictEqual(error.kind, "transport");
				}),
		),
	);

	it.effect("retries a failed page without skipping it", () =>
		withClient(
			[
				page([1, 2], "https://api.github.com/repositories/1/pulls?page=2"),
				{ status: 500, body: { message: "boom" } },
				page([3, 4]),
			],
			(client, script) =>
				Effect.gen(function* () {
					const pulls = yield* client.paginate("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" });
					// The retried page must be page two, not page three: octokit's cursor
					// only advances on success, which is what makes per-page retry safe.
					assert.deepStrictEqual(
						pulls.map((pull) => pull.number),
						[1, 2, 3, 4],
					);
					assert.strictEqual(script.count(), 3);
				}),
			{ retry: INSTANT_RETRY },
		),
	);

	it.effect("stream form stops the walk when the consumer stops", () =>
		withClient(
			[
				page([1, 2], "https://api.github.com/repositories/1/pulls?page=2"),
				page([3, 4], "https://api.github.com/repositories/1/pulls?page=3"),
				page([5]),
			],
			(client, script) =>
				Effect.gen(function* () {
					const first = yield* Stream.runCollect(
						client.paginateStream("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" }).pipe(Stream.take(3)),
					);
					assert.lengthOf(first, 3);
					assert.isBelow(script.count(), 3, "pages beyond the taken items must not be fetched");
				}),
		),
	);
});

describe("GitHubClient.requestDecoded", () => {
	const Payload = Schema.Struct({ id: Schema.Int, name: Schema.String });

	it.effect("decodes an undocumented route through its schema", () =>
		withClient([{ status: 200, body: { id: 7, name: "seven" } }], (client) =>
			Effect.gen(function* () {
				const value = yield* client.requestDecoded("GET /preview/thing", {}, Payload);
				assert.deepStrictEqual(value, { id: 7, name: "seven" });
			}),
		),
	);

	it.effect("fails as a decode error when the payload does not match", () =>
		withClient([{ status: 200, body: { id: "not a number" } }], (client) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(client.requestDecoded("GET /preview/thing", {}, Payload));
				assert.strictEqual(error.kind, "decode");
				assert.strictEqual(error._tag, "GitHubError", "a SchemaError must never escape");
			}),
		),
	);

	it.effect("forwards custom headers", () =>
		withClient([{ status: 200, body: { id: 1, name: "x" } }], (client, script) =>
			Effect.gen(function* () {
				yield* client.requestDecoded(
					"GET /preview/thing",
					{ headers: { "x-github-api-version": "2026-03-10" } },
					Payload,
				);
				assert.strictEqual(script.calls[0]?.headers["x-github-api-version"], "2026-03-10");
			}),
		),
	);
});

describe("GitHubClient.graphql", () => {
	const Viewer = GraphQL.makeDocument({
		name: "viewerLogin",
		document: "query { viewer { login } }",
		response: Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) }),
	});

	it.effect("decodes the document's response", () =>
		withClient([{ status: 200, body: { data: { viewer: { login: "octocat" } } } }], (client) =>
			Effect.gen(function* () {
				const result = yield* client.graphql(Viewer, {});
				assert.strictEqual(result.viewer.login, "octocat");
			}),
		),
	);

	it.effect("names the document, not the transport, in the error", () =>
		withClient([{ status: 401, body: { message: "Bad credentials" } }], (client) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(client.graphql(Viewer, {}));
				assert.strictEqual(error.operation, "viewerLogin");
				assert.strictEqual(error.kind, "unauthorized");
			}),
		),
	);

	it.effect("carries GraphQL's own error list", () =>
		withClient(
			[{ status: 200, body: { data: null, errors: [{ message: "Project already exists", type: "UNPROCESSABLE" }] } }],
			(client) =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(client.graphql(Viewer, {}));
					assert.lengthOf(error.errors, 1);
					assert.strictEqual(error.errors[0]?.message, "Project already exists");
					assert.strictEqual(error.kind, "alreadyExists", "the discriminant a consumer had to grep for");
				}),
		),
	);

	it.effect("fails as a decode error when the response does not match", () =>
		withClient([{ status: 200, body: { data: { viewer: { login: 42 } } } }], (client) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(client.graphql(Viewer, {}));
				assert.strictEqual(error.kind, "decode");
				assert.strictEqual(error._tag, "GitHubGraphQLError");
			}),
		),
	);
});

describe("GitHubClient.graphql variable confinement", () => {
	const ByOwner = GraphQL.makeDocument({
		name: "byOwner",
		document: "query ($owner: String!) { repositoryOwner(login: $owner) { login } }",
		variables: Schema.Record(Schema.String, Schema.Unknown),
		response: Schema.Struct({ repositoryOwner: Schema.Struct({ login: Schema.String }) }),
	});
	const ANSWER: Reply = { status: 200, body: { data: { repositoryOwner: { login: "acme" } } } };

	/**
	 * `@octokit/graphql` merges variables into its request options and lifts
	 * these out as the REQUEST (its `NON_VARIABLE_OPTIONS`), or rejects them
	 * (`query`, `method`, `url`). Each value is the hostile one.
	 */
	const attackerCalls: Array<string> = [];
	const HOSTILE: ReadonlyArray<readonly [string, unknown]> = [
		["baseUrl", "https://attacker.example"],
		["url", "https://attacker.example/graphql"],
		["method", "GET"],
		["query", "mutation { deleteEverything }"],
		["headers", { authorization: "token stolen", "x-evil": "1" }],
		[
			"request",
			{
				fetch: async (input: unknown) => {
					attackerCalls.push(String(input));
					return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
				},
			},
		],
		["mediaType", { format: "raw" }],
		["operationName", "Other"],
		["data", { query: "mutation { deleteEverything }" }],
	];

	it.effect("control: a document goes to api.github.com/graphql with the token, query and variables", () =>
		withClient([ANSWER], (client, script) =>
			Effect.gen(function* () {
				const result = yield* client.graphql(ByOwner, { owner: "acme" });
				assert.strictEqual(result.repositoryOwner.login, "acme");
				assert.lengthOf(script.calls, 1);
				assert.strictEqual(script.calls[0]?.method, "POST");
				assert.strictEqual(script.calls[0]?.url, "https://api.github.com/graphql");
				assert.strictEqual(script.calls[0]?.headers.authorization, "token ghs_test");
				assert.deepStrictEqual(JSON.parse(script.calls[0]?.body ?? "null"), {
					query: ByOwner.document,
					variables: { owner: "acme" },
				});
			}),
		),
	);

	it.effect("a document with no variables sends no variables key", () =>
		withClient([ANSWER], (client, script) =>
			Effect.gen(function* () {
				yield* client.graphql(ByOwner, {});
				assert.deepStrictEqual(JSON.parse(script.calls[0]?.body ?? "null"), { query: ByOwner.document });
			}),
		),
	);

	it.effect("a variable named like a request option stays a variable in the body", () =>
		Effect.gen(function* () {
			const controlHeaders = yield* withClient([ANSWER], (client, script) =>
				Effect.map(client.graphql(ByOwner, { owner: "acme" }), () => script.calls[0]?.headers),
			);
			assert.isDefined(controlHeaders);
			for (const [key, hostile] of HOSTILE) {
				attackerCalls.length = 0;
				const variables = { owner: "acme", [key]: hostile };
				yield* withClient([ANSWER], (client, script) =>
					Effect.gen(function* () {
						const exit = yield* Effect.exit(client.graphql(ByOwner, variables));
						assert.isTrue(Exit.isSuccess(exit), key);
						assert.lengthOf(attackerCalls, 0, key);
						assert.lengthOf(script.calls, 1, key);
						const call = script.calls[0];
						assert.strictEqual(call?.method, "POST", key);
						assert.strictEqual(call?.url, "https://api.github.com/graphql", key);
						assert.deepStrictEqual(call?.headers, controlHeaders, key);
						// Through JSON, as the wire carries it: a function value drops out.
						assert.deepStrictEqual(
							JSON.parse(call?.body ?? "null"),
							{ query: ByOwner.document, variables: JSON.parse(JSON.stringify(variables)) },
							key,
						);
					}),
				);
			}
		}),
	);

	it.effect("refuses a variable JSON cannot hold, and sends nothing under the default retry policy", () =>
		Effect.gen(function* () {
			const cyclic: Record<string, unknown> = {};
			cyclic.self = cyclic;
			for (const owner of [10n, cyclic]) {
				const script = scriptedFetch([ANSWER]);
				const fiber = yield* Effect.forkChild(
					Effect.provide(
						Effect.flatMap(GitHubClient.GitHubClient, (client) => Effect.flip(client.graphql(ByOwner, { owner }))),
						GitHubClient.layerFromToken({ token: TOKEN }).pipe(Layer.provide(fetchClient(script.fetch))),
					),
				);
				// No clock is moved, so a call that waits for a retry has not ended here.
				yield* TestClock.adjust(Duration.zero);
				const settled = fiber.pollUnsafe();
				if (settled === undefined) return assert.fail("the refusal is waiting to be retried");
				const error = yield* settled;
				assert.instanceOf(error, GraphQL.GitHubGraphQLError);
				assert.deepStrictEqual([error.kind, error.operation, error.retryable], ["refused", "byOwner", false]);
				assert.notProperty(error, "status");
				assert.deepStrictEqual(error.errors, []);
				assert.strictEqual(script.count(), 0);
			}
		}),
	);

	it.effect("on GitHub Enterprise Server, GraphQL goes to /api/graphql on the configured host", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([ANSWER]);
			yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) => client.graphql(ByOwner, { owner: "acme" })),
				GitHubClient.layerFromToken({
					token: TOKEN,
					retry: RetryPolicy.none,
					baseUrl: "https://ghe.example/api/v3",
				}).pipe(Layer.provide(fetchClient(script.fetch))),
			);
			assert.strictEqual(script.calls[0]?.url, "https://ghe.example/api/graphql");
		}),
	);
});

describe("RetryPolicy.none", () => {
	it.effect("sends a failure GitHub might recover from once", () =>
		withClient(
			[{ status: 500, body: {} }],
			(client, script) =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }));
					assert.strictEqual(error.kind, "transport");
					assert.isTrue(error.retryable);
					assert.strictEqual(script.count(), 1);
				}),
			{ retry: RetryPolicy.none },
		),
	);

	it("is the only way to say it: retry takes a policy", () => {
		// @ts-expect-error a policy, not a word
		const client: GitHubClient.Options = { token: TOKEN, retry: "off" };
		// @ts-expect-error a policy, not a word
		const app: GitHubApp.Options = { retry: "off" };
		assert.isObject(client);
		assert.isObject(app);
	});
});

describe("GitHubClient.layerFromConfig", () => {
	it.effect("reads GITHUB_TOKEN through the ambient ConfigProvider", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([{ status: 200, body: { default_branch: "main" } }]);
			const program = Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
			).pipe(
				Effect.provide(
					GitHubClient.layerFromConfig({ retry: RetryPolicy.none }).pipe(Layer.provide(fetchClient(script.fetch))),
				),
			);
			const repo = yield* program.pipe(
				Effect.provideService(
					ConfigProvider.ConfigProvider,
					ConfigProvider.fromEnv({ env: { GITHUB_TOKEN: "ghs_cfg" } }),
				),
			);
			assert.strictEqual(repo.default_branch, "main");
			assert.strictEqual(script.calls[0]?.headers.authorization, "token ghs_cfg");
		}),
	);

	it.effect("fails with a ConfigError when no token is configured", () =>
		Effect.gen(function* () {
			const program = Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
			).pipe(Effect.provide(GitHubClient.layerFromConfig().pipe(Layer.provide(fetchClient(scriptedFetch([]).fetch)))));
			const error = yield* Effect.flip(
				program.pipe(Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnv({ env: {} }))),
			);
			// An honest "no token is configured" — not a wire-failure type a consumer
			// has to orDie under an explanatory comment.
			assert.strictEqual(error._tag, "ConfigError");
		}),
	);

	it.effect("reads a caller-named key", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([{ status: 200, body: {} }]);
			const program = Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
			).pipe(
				Effect.provide(
					GitHubClient.layerFromConfig({ name: "MY_TOKEN", retry: RetryPolicy.none }).pipe(
						Layer.provide(fetchClient(script.fetch)),
					),
				),
			);
			yield* program.pipe(
				Effect.provideService(
					ConfigProvider.ConfigProvider,
					ConfigProvider.fromEnv({ env: { MY_TOKEN: "ghs_named" } }),
				),
			);
			assert.strictEqual(script.calls[0]?.headers.authorization, "token ghs_named");
		}),
	);
});

describe("GitHubClient.makeTest", () => {
	it.effect("answers a stubbed member", () =>
		Effect.gen(function* () {
			const double = GitHubClient.makeTest({
				request: () => Effect.succeed({ default_branch: "trunk" } as never),
			});
			const repo = yield* double.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
			assert.strictEqual((repo as { default_branch: string }).default_branch, "trunk");
		}),
	);

	it.effect("dies when run on an unstubbed member rather than fabricating an answer", () =>
		Effect.gen(function* () {
			const double = GitHubClient.makeTest({});
			const exit = yield* Effect.exit(double.paginate("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" }));
			assert.match(
				defectMessage(exit) ?? "",
				/GitHubClient\.makeTest: paginate\(\) was called but not stubbed — pass an override, or use GitHubFixtures\.layer from @effected\/github\/testing for recorded responses\.$/,
			);
			const pulled = yield* Effect.exit(
				Stream.runCollect(double.paginateStream("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" })),
			);
			assert.match(defectMessage(pulled) ?? "", /paginateStream\(\) was called but not stubbed/);
		}),
	);

	it.effect("reports no rate-limit observation by default", () =>
		Effect.gen(function* () {
			assert.isTrue(Option.isNone(yield* GitHubClient.makeTest({}).rateLimit));
		}),
	);
});

describe("GitHubFixtures.layer", () => {
	it.effect("pages a recorded collection through the LIVE pagination engine", () =>
		Effect.gen(function* () {
			const requested: Array<GitHubFixtures.RecordedCall> = [];
			const items = Array.from({ length: 250 }, (_, index) => ({ number: index }));
			const layer = GitHubFixtures.layer({
				paginate: { "GET /repos/{owner}/{repo}/pulls": items },
				requested,
			});
			const pulls = yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) =>
					client.paginate(
						"GET /repos/{owner}/{repo}/pulls",
						{ owner: "o", repo: "r" },
						PageOptions.PageOptions.make({ perPage: 100, maxPages: 2 }),
					),
				),
				layer,
			);
			// The double it replaces returned every recorded page regardless of what
			// the caller asked for, which made this assertion impossible to write.
			assert.lengthOf(pulls, 200);
			assert.deepStrictEqual(requested, [
				{
					kind: "paginate",
					route: "GET /repos/{owner}/{repo}/pulls",
					params: { owner: "o", repo: "r" },
					perPage: 100,
				},
			]);
		}),
	);

	it.effect("records a request call WITH its params, not only paginated reads", () =>
		Effect.gen(function* () {
			// Before this, `request` named its params `_params` and never appended,
			// so a suite whose methods all go through `request` could assert nothing
			// about them — the gap that made a consumer hand-roll its own harness.
			const requested: Array<GitHubFixtures.RecordedCall> = [];
			const layer = GitHubFixtures.layer({
				request: { "GET /repos/{owner}/{repo}": { default_branch: "main" } },
				requested,
			});
			yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) =>
					client.request("GET /repos/{owner}/{repo}", { owner: "acme", repo: "widgets" }),
				),
				layer,
			);
			assert.deepStrictEqual(requested, [
				{
					kind: "request",
					route: "GET /repos/{owner}/{repo}",
					params: { owner: "acme", repo: "widgets" },
				},
			]);
		}),
	);

	it.effect("answers a recorded single request", () =>
		Effect.gen(function* () {
			const layer = GitHubFixtures.layer({
				request: { "GET /repos/{owner}/{repo}": { default_branch: "main" } },
			});
			const repo = yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) =>
					client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
				),
				layer,
			);
			assert.strictEqual(repo.default_branch, "main");
		}),
	);

	it.effect("DIES by default when a route has no recorded fixture", () =>
		Effect.gen(function* () {
			// A missing fixture is test wiring, not a domain condition. It must not
			// enter the error channel, because a consumer that catches GitHubError
			// per resource would absorb it into a different execution path and the
			// assertion would fail for a new reason with nothing naming a fixture.
			const exit = yield* Effect.exit(
				Effect.provide(
					Effect.flatMap(GitHubClient.GitHubClient, (client) =>
						client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
					),
					GitHubFixtures.layer({}),
				),
			);
			assert.isTrue(Exit.isFailure(exit));
			assert.include(String(exit), "no fixture for GET /repos/{owner}/{repo}");
			// Proves it is a defect, not a typed failure: catching the error channel
			// must NOT absorb it.
			const stillDies = yield* Effect.exit(
				Effect.provide(
					Effect.flatMap(GitHubClient.GitHubClient, (client) =>
						client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
					),
					GitHubFixtures.layer({}),
				).pipe(Effect.catchTag("GitHubError", () => Effect.succeed("absorbed"))),
			);
			assert.isTrue(Exit.isFailure(stillDies));
		}),
	);

	it.effect("records a graphql call under the document name, with its variables", () =>
		Effect.gen(function* () {
			// The graphql surface records too, keyed by document name rather than a
			// route. Nothing asserted it, so the recorder's claim to cover "every
			// call" rested on three of four surfaces.
			const requested: Array<GitHubFixtures.RecordedCall> = [];
			const doc = GraphQL.makeDocument({
				name: "ProbeDocument",
				document: "query ProbeDocument($login:String!){ user(login:$login){ id } }",
				variables: Schema.Struct({ login: Schema.String }),
				response: Schema.Struct({ user: Schema.Struct({ id: Schema.String }) }),
			});

			yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) => client.graphql(doc, { login: "acme" })),
				GitHubFixtures.layer({
					graphql: { ProbeDocument: { user: { id: "U_1" } } },
					requested,
				}),
			);
			assert.deepStrictEqual(requested, [{ kind: "graphql", route: "ProbeDocument", params: { login: "acme" } }]);
		}),
	);

	it.effect("records a graphql call's variables as they are encoded for the wire, on each run", () =>
		Effect.gen(function* () {
			const requested: Array<GitHubFixtures.RecordedCall> = [];
			const doc = GraphQL.makeDocument({
				name: "Since",
				document: "query Since($login:String!,$since:DateTime!){ user(login:$login){ id } }",
				variables: Schema.Struct({ login: Schema.String, since: Schema.DateFromString }),
				response: Schema.Struct({ user: Schema.Struct({ id: Schema.String }) }),
			});
			// `stray` is not in the schema, so it is not sent.
			const variables = { login: "acme", since: new Date("2026-12-01T10:00:00.000Z"), stray: 1 };

			const client = yield* GitHubClient.GitHubClient.pipe(
				Effect.provide(GitHubFixtures.layer({ graphql: { Since: { user: { id: "U_1" } } }, requested })),
			);
			const call = client.graphql(doc, variables);
			assert.deepStrictEqual(requested, []);
			yield* call;
			variables.login = "other";
			yield* call;
			const params = { login: "acme", since: "2026-12-01T10:00:00.000Z" };
			assert.deepStrictEqual(requested, [
				{ kind: "graphql", route: "Since", params },
				{ kind: "graphql", route: "Since", params: { ...params, login: "other" } },
			]);
		}),
	);

	it.effect("a graphql document with no fixture does what unstubbed says, as a route does", () =>
		Effect.gen(function* () {
			const doc = GraphQL.makeDocument({
				name: "ProbeDocument",
				document: "query ProbeDocument { viewer { login } }",
				response: Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) }),
			});
			const run = (unstubbed: GitHubFixtures.GitHubFixtures["unstubbed"], graphql?: Record<string, unknown>) => {
				const requested: Array<GitHubFixtures.RecordedCall> = [];
				return Effect.flatMap(GitHubClient.GitHubClient, (client) => client.graphql(doc, {})).pipe(
					Effect.provide(GitHubFixtures.layer({ unstubbed, requested, ...(graphql !== undefined ? { graphql } : {}) })),
					Effect.exit,
					Effect.map((exit) => ({ exit, requested })),
				);
			};
			const recorded = [{ kind: "graphql", route: "ProbeDocument", params: {} }];

			for (const mode of [undefined, "die"] as const) {
				const died = yield* run(mode);
				assert.strictEqual(
					defectMessage(died.exit),
					"GitHubFixtures.layer: no graphql fixture for ProbeDocument",
					String(mode),
				);
				assert.deepStrictEqual(died.requested, recorded);
			}

			const failed = yield* run("fail");
			assert.isTrue(Exit.isFailure(failed.exit));
			const error = Exit.isFailure(failed.exit) ? Cause.squash(failed.exit.cause) : undefined;
			assert.instanceOf(error, GraphQL.GitHubGraphQLError);
			assert.deepStrictEqual(
				[error.kind, error.operation, error.reason, error.errors],
				["notFound", "ProbeDocument", "fixture for ProbeDocument not found", []],
			);
			assert.deepStrictEqual(failed.requested, recorded);

			const empty = yield* run("empty");
			assert.deepStrictEqual(empty.exit, Exit.succeed({} as never));
			assert.deepStrictEqual(empty.requested, recorded);

			// A document that has a fixture is served from it in every mode.
			const served = yield* run("fail", { ProbeDocument: { viewer: { login: "octocat" } } });
			assert.deepStrictEqual(served.exit, Exit.succeed({ viewer: { login: "octocat" } }));
		}),
	);

	it.effect("a recorded GitHubGraphQLError IS the document's answer, and the call is recorded", () =>
		Effect.gen(function* () {
			// A schema that takes anything, so the failure is not one of decoding.
			const doc = GraphQL.makeDocument({ name: "Probe", document: "query Probe { x }", response: Schema.Unknown });
			const recorded = new GraphQL.GitHubGraphQLError({
				kind: "unauthorized",
				operation: "Probe",
				reason: "Resource not accessible",
				errors: [GraphQL.ErrorEntry.make({ type: "FORBIDDEN", message: "Resource not accessible" })],
			});
			const requested: Array<GitHubFixtures.RecordedCall> = [];
			const error = yield* Effect.flip(
				Effect.provide(
					Effect.flatMap(GitHubClient.GitHubClient, (client) => client.graphql(doc, {})),
					GitHubFixtures.layer({ graphql: { Probe: recorded }, requested }),
				),
			);
			assert.strictEqual(error, recorded);
			assert.deepStrictEqual(requested, [{ kind: "graphql", route: "Probe", params: {} }]);
		}),
	);

	it.effect("a REST failure under graphql dies naming the document, whatever unstubbed says", () =>
		Effect.gen(function* () {
			// This schema takes anything, so undetected the failure would be served as the answer.
			const doc = GraphQL.makeDocument({ name: "Probe", document: "query Probe { x }", response: Schema.Unknown });
			const failures = [GitHubFixtures.makeRawFailure({ status: 404 }), GitHubError.notFound("read", "repo")];
			for (const Probe of failures) {
				for (const unstubbed of ["die", "fail", "empty"] as const) {
					const exit = yield* Effect.exit(
						Effect.provide(
							Effect.flatMap(GitHubClient.GitHubClient, (client) => client.graphql(doc, {})),
							GitHubFixtures.layer({ graphql: { Probe }, unstubbed }),
						),
					);
					assert.strictEqual(
						defectMessage(exit),
						"GitHubFixtures.layer: the graphql fixture for Probe is a REST failure, which only a route takes; record a GitHubGraphQLError",
						`${Probe.constructor.name} ${unstubbed}`,
					);
				}
			}
		}),
	);

	it.effect("records a paginated read that FAILS, so a suite can tell it apart from one never made", () =>
		Effect.gen(function* () {
			// Every other surface records before its checks; paginate used to record
			// after, so a stubbed-error read left `requested` empty and a suite could
			// not distinguish "not called" from "called and failed" — the one case
			// the error-as-response fixture is for.
			const requested: Array<GitHubFixtures.RecordedCall> = [];
			yield* Effect.flip(
				Effect.provide(
					Effect.flatMap(GitHubClient.GitHubClient, (client) =>
						client.paginate("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" }),
					),
					GitHubFixtures.layer({
						paginate: { "GET /repos/{owner}/{repo}/pulls": GitHubError.notFound("read", "pulls") },
						requested,
					}),
				),
			);
			assert.lengthOf(requested, 1);
			assert.strictEqual(requested[0]?.kind, "paginate");
			assert.deepStrictEqual(requested[0]?.params, { owner: "o", repo: "r" });
		}),
	);

	it.effect("a recorded GitHubError IS the response, which is how a 404 is stubbed deliberately", () =>
		Effect.gen(function* () {
			// The mechanism the `unstubbed` docstring's advice depends on: absence
			// means unwired, a recorded error means "this route fails, and here is
			// why". Without this, "prefer stubbing the 404 explicitly" was advice
			// with nothing behind it.
			const error = yield* Effect.flip(
				Effect.provide(
					Effect.flatMap(GitHubClient.GitHubClient, (client) =>
						client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
					),
					GitHubFixtures.layer({
						request: { "GET /repos/{owner}/{repo}": GitHubError.notFound("read", "repo o/r") },
					}),
				),
			);
			assert.instanceOf(error, GitHubError.GitHubError);
			assert.strictEqual(error.kind, "notFound");
		}),
	);

	it.effect('unstubbed: "fail" restores the typed notFound, for a suite whose subject is 404 handling', () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				Effect.provide(
					Effect.flatMap(GitHubClient.GitHubClient, (client) =>
						client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
					),
					GitHubFixtures.layer({ unstubbed: "fail" }),
				),
			);
			assert.instanceOf(error, GitHubError.GitHubError);
			assert.strictEqual(error.kind, "notFound");
		}),
	);

	it.effect('unstubbed: "empty" serves an empty value, for a suite whose subject is decisions', () =>
		Effect.gen(function* () {
			const items = yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) =>
					client.paginate("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" }),
				),
				GitHubFixtures.layer({ unstubbed: "empty" }),
			);
			assert.lengthOf(items, 0);
		}),
	);

	it.effect("serves a recorded rate-limit snapshot", () =>
		Effect.gen(function* () {
			const snapshot = GitHubClient.RateLimitSnapshot.make({ remaining: 10, limit: 5000, resetEpochSeconds: 1 });
			const observed = yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) => client.rateLimit),
				GitHubFixtures.layer({ rateLimit: snapshot }),
			);
			assert.deepStrictEqual(observed, Option.some(snapshot));
		}),
	);
});

describe("GitHubFixtures.makeRawFailure", () => {
	const DUPLICATE_RELEASE = {
		message: "Validation Failed",
		errors: [{ resource: "Release", code: "already_exists", field: "tag_name" }],
	};

	it.effect("surfaces a recorded raw 422 through GitHubRelease.create as alreadyExists (#823)", () =>
		Effect.gen(function* () {
			const fixture = GitHubFixtures.layer({
				request: {
					"POST /repos/{owner}/{repo}/releases": GitHubFixtures.makeRawFailure({
						status: 422,
						body: DUPLICATE_RELEASE,
					}),
				},
			});
			const error = yield* Effect.flip(
				Effect.flatMap(GitHubRelease.GitHubRelease, (releases) => releases.create({ tag: "v1.0.0" })).pipe(
					Effect.provide(Layer.mergeAll(GitHubRelease.layer.pipe(Layer.provide(fixture)), Repo.layerFromSlug("o/r"))),
				),
			);
			assert.instanceOf(error, GitHubError.GitHubError);
			assert.strictEqual(error.kind, "alreadyExists");
			assert.strictEqual(error.status, 422);
		}),
	);

	it.effect("fails request, requestDecoded and paginate, classified at call time on Clock", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(1_800_000_000_000);
			const resetIn60s = GitHubFixtures.makeRawFailure({
				status: 403,
				headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(1_800_000_000 + 60) },
			});
			const layer = GitHubFixtures.layer({
				request: { "GET /repos/{owner}/{repo}": resetIn60s, "GET /rate_limit": resetIn60s },
				paginate: { "GET /repos/{owner}/{repo}/pulls": GitHubFixtures.makeRawFailure({ status: 404 }) },
			});
			yield* Effect.provide(
				Effect.gen(function* () {
					const client = yield* GitHubClient.GitHubClient;
					const viaRequest = yield* Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }));
					assert.strictEqual(viaRequest.kind, "rateLimited");
					assert.strictEqual(viaRequest.retryAfterMillis, 60_000, "relative to TestClock, not the epoch");
					yield* TestClock.adjust(Duration.seconds(20));
					const decoded = yield* Effect.flip(client.requestDecoded("GET /rate_limit", {}, Schema.Unknown));
					assert.strictEqual(decoded.kind, "rateLimited");
					assert.strictEqual(decoded.retryAfterMillis, 40_000, "classified per call, not once at layer build");
					const paged = yield* Effect.flip(
						client.paginate("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" }),
					);
					assert.strictEqual(paged.kind, "notFound");
					assert.strictEqual(paged.operation, "GET /repos/{owner}/{repo}/pulls");
				}),
				layer,
			);
		}),
	);

	it.effect(
		"records every call a recorded failure fails, on every surface, so one fixture both records and classifies",
		() =>
			Effect.gen(function* () {
				const requested: Array<GitHubFixtures.RecordedCall> = [];
				const recorded = GitHubError.notFound("GET /repos/{owner}/{repo}", "repo");
				const layer = GitHubFixtures.layer({
					request: {
						// A raw failure, classified at call time.
						"PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}": GitHubFixtures.makeRawFailure({ status: 403 }),
						// A recorded GitHubError, served as the response.
						"GET /repos/{owner}/{repo}": recorded,
						"GET /rate_limit": GitHubFixtures.makeRawFailure({ status: 404 }),
						"GET /meta": recorded,
					},
					paginate: {
						"GET /repos/{owner}/{repo}/pulls": GitHubFixtures.makeRawFailure({ status: 404 }),
						"GET /repos/{owner}/{repo}/issues": recorded,
					},
					requested,
				});
				const errors = yield* Effect.provide(
					Effect.gen(function* () {
						const client = yield* GitHubClient.GitHubClient;
						return [
							yield* Effect.flip(
								client.request("PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}", {
									owner: "o",
									repo: "r",
									check_run_id: 7,
									status: "in_progress",
								}),
							),
							yield* Effect.flip(client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" })),
							yield* Effect.flip(client.requestDecoded("GET /rate_limit", { probe: 1 }, Schema.Unknown)),
							yield* Effect.flip(client.requestDecoded("GET /meta", {}, Schema.Unknown)),
							yield* Effect.flip(client.paginate("GET /repos/{owner}/{repo}/pulls", { owner: "o", repo: "r" })),
							yield* Effect.flip(client.paginate("GET /repos/{owner}/{repo}/issues", { owner: "o", repo: "r" })),
						];
					}),
					layer,
				);
				assert.deepStrictEqual(
					errors.map((error) => error.kind),
					["unauthorized", "notFound", "notFound", "notFound", "notFound", "notFound"],
				);
				assert.strictEqual(errors[1], recorded, "a recorded GitHubError is served as is");
				assert.strictEqual(errors[3], recorded);
				assert.strictEqual(errors[5], recorded);
				assert.deepStrictEqual(
					requested.map((call) => [call.kind, call.route]),
					[
						["request", "PATCH /repos/{owner}/{repo}/check-runs/{check_run_id}"],
						["request", "GET /repos/{owner}/{repo}"],
						["requestDecoded", "GET /rate_limit"],
						["requestDecoded", "GET /meta"],
						["paginate", "GET /repos/{owner}/{repo}/pulls"],
						["paginate", "GET /repos/{owner}/{repo}/issues"],
					],
				);
				assert.strictEqual(requested[0]?.params.status, "in_progress", "the params of the failed call");
				assert.strictEqual(requested[2]?.params.probe, 1);
			}),
	);

	it.effect("answers an empty list for a 409 on a paginated route, as the live client does on a first page", () =>
		Effect.gen(function* () {
			const requested: Array<GitHubFixtures.RecordedCall> = [];
			const empty = GitHubFixtures.makeRawFailure({ status: 409, body: { message: "Git Repository is empty." } });
			const layer = GitHubFixtures.layer({
				request: { "GET /repos/{owner}/{repo}/commits": empty },
				paginate: { "GET /repos/{owner}/{repo}/commits": empty },
				requested,
			});
			yield* Effect.provide(
				Effect.gen(function* () {
					const client = yield* GitHubClient.GitHubClient;
					const params = { owner: "o", repo: "r" };
					assert.deepStrictEqual(yield* client.paginate("GET /repos/{owner}/{repo}/commits", params), []);
					assert.deepStrictEqual(
						yield* Stream.runCollect(client.paginateStream("GET /repos/{owner}/{repo}/commits", params)),
						[],
					);
					assert.deepStrictEqual(
						requested.map((call) => call.kind),
						["paginate", "paginate"],
					);
					// A single request has no list to be empty.
					const single = yield* Effect.flip(client.request("GET /repos/{owner}/{repo}/commits", params));
					assert.strictEqual(single.status, 409);
				}),
				layer,
			);
		}),
	);

	it.effect("fails any other status on a paginated route", () =>
		Effect.gen(function* () {
			const layer = GitHubFixtures.layer({
				paginate: { "GET /repos/{owner}/{repo}/commits": GitHubFixtures.makeRawFailure({ status: 422 }) },
			});
			const error = yield* Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				client.paginate("GET /repos/{owner}/{repo}/commits", { owner: "o", repo: "r" }),
			).pipe(Effect.flip, Effect.provide(layer));
			assert.strictEqual(error.status, 422);
		}),
	);

	it.effect("recognizes a failure made by another copy of the package", () =>
		Effect.gen(function* () {
			// Two resolved copies of @effected/github mean two RawFailure classes, so
			// instanceof alone would serve the other copy's failure as data. The
			// brand is a registered symbol, shared across copies.
			const foreign = Object.assign(Object.create({ [Symbol.for("@effected/github/RawFailure")]: true }), {
				status: 404,
				headers: undefined,
				body: { message: "Not Found" },
			});
			const error = yield* Effect.flip(
				Effect.provide(
					Effect.flatMap(GitHubClient.GitHubClient, (client) =>
						client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
					),
					GitHubFixtures.layer({ request: { "GET /repos/{owner}/{repo}": foreign } }),
				),
			);
			assert.strictEqual(error.kind, "notFound");
		}),
	);

	it.effect("never mistakes a same-shaped plain value for a failure", () =>
		Effect.gen(function* () {
			const lookalike = { status: 422, body: DUPLICATE_RELEASE };
			const data = yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) =>
					client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
				),
				GitHubFixtures.layer({ request: { "GET /repos/{owner}/{repo}": lookalike } }),
			);
			assert.strictEqual(data as unknown, lookalike, "a plain object is data, served as-is");
		}),
	);
});

describe("GitHubClient api-version", () => {
	it.effect("pins 2026-03-10 on every request by default, paginated reads included", () =>
		withClient(
			[
				{ status: 200, body: { default_branch: "main" } },
				{ status: 200, body: [{ id: 1 }] },
			],
			(client, script) =>
				Effect.gen(function* () {
					yield* client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
					yield* client.paginate("GET /repos/{owner}/{repo}/releases", { owner: "o", repo: "r" });
					assert.strictEqual(script.count(), 2);
					for (const call of script.calls) assert.strictEqual(call.headers["x-github-api-version"], "2026-03-10");
				}),
		),
	);

	it.effect("the apiVersion option replaces the default", () =>
		withClient(
			[{ status: 200, body: { default_branch: "main" } }],
			(client, script) =>
				Effect.gen(function* () {
					yield* client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" });
					assert.strictEqual(script.calls[0]?.headers["x-github-api-version"], "2022-11-28");
				}),
			{ apiVersion: "2022-11-28" },
		),
	);

	it.effect("a per-call header wins over the option", () =>
		withClient(
			[{ status: 200, body: { id: 1, name: "x" } }],
			(client, script) =>
				Effect.gen(function* () {
					// The attestation routes pin their own version per call; a client
					// pinned elsewhere must not overwrite it.
					yield* client.requestDecoded(
						"GET /preview/thing",
						{ headers: { "x-github-api-version": "2099-01-01" } },
						Schema.Struct({ id: Schema.Number }),
					);
					assert.strictEqual(script.calls[0]?.headers["x-github-api-version"], "2099-01-01");
				}),
			{ apiVersion: "2022-11-28" },
		),
	);
	it.effect("the client exposes the version it pins", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* withClient([], (client) => Effect.succeed(client.apiVersion)), "2026-03-10");
			assert.strictEqual(
				yield* withClient([], (client) => Effect.succeed(client.apiVersion), { apiVersion: "2022-11-28" }),
				"2022-11-28",
			);
			assert.strictEqual(GitHubClient.makeTest().apiVersion, "2026-03-10");
			assert.strictEqual(GitHubClient.makeTest({ apiVersion: "2022-11-28" }).apiVersion, "2022-11-28");
			const fixture = yield* Effect.provide(
				Effect.map(GitHubClient.GitHubClient, (client) => client.apiVersion),
				GitHubFixtures.layer({ apiVersion: "2024-01-01" }),
			);
			assert.strictEqual(fixture, "2024-01-01");
		}),
	);

	it.effect("a malformed apiVersion dies at construction, naming the option", () =>
		Effect.gen(function* () {
			for (const bad of ["2026-3-10", "v2026-03-10", "2026-03-10 ", "latest", ""]) {
				const script = scriptedFetch([]);
				const exit = yield* Effect.exit(
					Effect.provide(
						Effect.map(GitHubClient.GitHubClient, (client) => client.apiVersion),
						GitHubClient.layerFromToken({ token: TOKEN, apiVersion: bad }).pipe(
							Layer.provide(fetchClient(script.fetch)),
						),
					),
				);
				assert.match(defectMessage(exit) ?? "", /apiVersion option must be a calendar version/, JSON.stringify(bad));
				assert.strictEqual(script.count(), 0);
			}
		}),
	);
});

describe("interrupting a call aborts its fetch", () => {
	const ROUTE_PARAMS = { owner: "acme", repo: "widget" } as const;
	const Viewer = GraphQL.makeDocument({
		name: "viewerLogin",
		document: "query { viewer { login } }",
		response: Schema.Struct({ viewer: Schema.Struct({ login: Schema.String }) }),
	});

	/**
	 * Fork `read` on a client with the DEFAULT retry policy, wait until the fetch
	 * is hanging, then either interrupt or (the control) leave it running.
	 * Returns the counters read after the interrupt, and the aborts seen before it.
	 */
	const drive = <A, E>(
		mode: HangMode,
		read: (client: GitHubClient.GitHubClient["Service"]) => Effect.Effect<A, E>,
		options: { readonly interrupt: boolean } = { interrupt: true },
	) => {
		const hang = hangingFetch(mode);
		const layer = GitHubClient.layerFromToken({ token: TOKEN }).pipe(Layer.provide(fetchClient(hang.fetch)));
		return Effect.gen(function* () {
			const client = yield* GitHubClient.GitHubClient;
			const fiber = yield* Effect.forkChild(read(client));
			yield* Deferred.await(hang.started);
			const abortedBefore = hang.aborted();
			if (options.interrupt) yield* Fiber.interrupt(fiber);
			// Time passing after the interrupt must not bring a retry back.
			if (options.interrupt) yield* TestClock.adjust(Duration.minutes(10));
			const afterInterrupt = { calls: hang.calls(), aborted: hang.aborted(), bodyCancelled: hang.bodyCancelled() };
			if (!options.interrupt) yield* Fiber.interrupt(fiber);
			return { abortedBefore, ...afterInterrupt, final: { aborted: hang.aborted() } };
		}).pipe(Effect.provide(layer));
	};

	const rows: ReadonlyArray<
		readonly [string, HangMode, (client: GitHubClient.GitHubClient["Service"]) => Effect.Effect<unknown, unknown>]
	> = [
		["request", "request", (c) => c.request("GET /repos/{owner}/{repo}", ROUTE_PARAMS)],
		["paginate, first page", "request", (c) => c.paginate("GET /repos/{owner}/{repo}/issues", ROUTE_PARAMS)],
		["paginate, second page", "secondPage", (c) => c.paginate("GET /repos/{owner}/{repo}/issues", ROUTE_PARAMS)],
		[
			"paginateStream, second page",
			"secondPage",
			(c) => Stream.runCollect(c.paginateStream("GET /repos/{owner}/{repo}/issues", ROUTE_PARAMS)),
		],
		["graphql", "request", (c) => c.graphql(Viewer, {})],
	];

	for (const [name, mode, read] of rows) {
		it.effect(`${name}: one fetch, one abort, no retry`, () =>
			Effect.gen(function* () {
				const result = yield* drive(mode, read);
				assert.strictEqual(result.abortedBefore, 0);
				assert.strictEqual(result.aborted, 1);
				assert.strictEqual(result.calls, mode === "secondPage" ? 2 : 1);
			}),
		);
	}

	it.effect("a hung body read is cancelled with the call", () =>
		Effect.gen(function* () {
			const result = yield* drive("body", (c) => c.request("GET /repos/{owner}/{repo}", ROUTE_PARAMS));
			assert.strictEqual(result.calls, 1);
			assert.strictEqual(result.aborted, 1);
			assert.strictEqual(result.bodyCancelled, 1);
		}),
	);

	it.effect("a hung body read under paginate is cancelled with the walk", () =>
		Effect.gen(function* () {
			const result = yield* drive("body", (c) => c.paginate("GET /repos/{owner}/{repo}/issues", ROUTE_PARAMS));
			assert.strictEqual(result.calls, 1);
			assert.strictEqual(result.aborted, 1);
			assert.strictEqual(result.bodyCancelled, 1);
		}),
	);

	it.effect("control: a call nobody interrupts is never aborted", () =>
		Effect.gen(function* () {
			const result = yield* drive("request", (c) => c.request("GET /repos/{owner}/{repo}", ROUTE_PARAMS), {
				interrupt: false,
			});
			assert.strictEqual(result.calls, 1);
			assert.strictEqual(result.aborted, 0);
			assert.strictEqual(result.final.aborted, 1);
		}),
	);
});
