import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Redacted, Result, Schema } from "effect";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubError from "../src/GitHubError.js";
import * as GraphQL from "../src/GraphQL.js";
import { GitHubTransportError } from "../src/internal/http.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import type { Reply, ScriptedFetch } from "./fixtures.js";
import { fetchClient, scriptedFetch } from "./fixtures.js";

/**
 * Every string reachable from `value` through own data properties,
 * non-enumerable ones included: the walk a custom logger or serializer does.
 */
const reachableStrings = (value: unknown, seen = new Set<unknown>()): ReadonlyArray<string> => {
	if (typeof value === "string") return [value];
	if ((typeof value !== "object" && typeof value !== "function") || value === null || seen.has(value)) return [];
	seen.add(value);
	return Reflect.ownKeys(value).flatMap((key) => {
		const descriptor = Object.getOwnPropertyDescriptor(value, key);
		return descriptor !== undefined && "value" in descriptor ? reachableStrings(descriptor.value, seen) : [];
	});
};

/** Every string a walk, `String`, `JSON.stringify` or `util.inspect` can see on `value`. */
const visibleStrings = (value: unknown): ReadonlyArray<string> => [
	...reachableStrings(value),
	String(value),
	JSON.stringify(value) ?? "",
	inspect(value, { depth: 12, showHidden: true }),
];

const assertNoSecret = (value: unknown, secrets: ReadonlyArray<string>): void => {
	const strings = visibleStrings(value);
	assert.isAbove(strings.length, 4, "the walk reached the error's strings");
	for (const secret of secrets) for (const s of strings) assert.notInclude(s, secret);
};

const TOKEN = "ghs_SECRET_request_token_4b4b";
const HOOK_SECRET = "SECRET_webhook_config_secret_8d8d";
const COOKIE = "SECRET_response_cookie_2e2e";
const VARIABLE = "SECRET_graphql_variable_6f6f";

/** The client under test, over the real transport and a scripted `fetch`. */
const withClient = <A, E>(
	replies: ReadonlyArray<Reply>,
	use: (client: GitHubClient.GitHubClient["Service"]) => Effect.Effect<A, E>,
	script: ScriptedFetch = scriptedFetch(replies),
): Effect.Effect<A, E> =>
	Effect.provide(
		Effect.flatMap(GitHubClient.GitHubClient, use),
		GitHubClient.layerFromToken({ token: Redacted.make(TOKEN), retry: RetryPolicy.none }).pipe(
			Layer.provide(fetchClient(script.fetch)),
		),
	);

const REFUSED: Reply = {
	status: 422,
	headers: { "set-cookie": `_gh_sess=${COOKIE}; Path=/`, "x-github-request-id": "ABCD:1234" },
	body: {
		message: "Validation Failed",
		documentation_url: "https://docs.github.com/rest/repos/webhooks#create-a-repository-webhook",
		errors: [{ resource: "Hook", field: "config", code: "invalid", message: "url is not reachable" }],
	},
};

const createHook = (client: GitHubClient.GitHubClient["Service"]) =>
	client.request("POST /repos/{owner}/{repo}/hooks", {
		owner: "o",
		repo: "r",
		config: { url: "https://hooks.example/in", secret: HOOK_SECRET },
	});

describe("the positive controls", () => {
	it("the walk finds a secret hidden in a nested, non-enumerable field", () => {
		// Without this, every `assertNoSecret` below could pass on a walk that sees nothing.
		const hidden = Object.defineProperty({ outer: { name: "x" } }, "request", {
			value: { headers: { authorization: `token ${TOKEN}` } },
			enumerable: false,
		});
		assert.isTrue(visibleStrings(hidden).some((s) => s.includes(TOKEN)));
	});

	it.effect("the refused write really carried the token, the webhook secret and a cookie", () =>
		Effect.gen(function* () {
			// The secrets were on the wire and in the answer, so their absence from
			// the error below is the client's doing, not the fixture's.
			const script = scriptedFetch([REFUSED]);
			yield* Effect.flip(withClient([REFUSED], createHook, script));
			assert.strictEqual(script.calls[0]?.headers.authorization, `token ${TOKEN}`);
			assert.include(script.calls[0]?.body ?? "", HOOK_SECRET);
		}),
	);
});

describe("a failed REST call carries no credential", () => {
	it.effect("a refused write: classified from the response, nothing of the request kept", () =>
		withClient([REFUSED], (client) =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(createHook(client));
				assert.instanceOf(error, GitHubError.GitHubError);
				assert.strictEqual(error.kind, "rejected");
				assert.strictEqual(error.status, 422);
				assert.strictEqual(error.reason, "Validation Failed");
				assert.strictEqual(error.validation?.[0]?.code, "invalid");
				assert.isUndefined(error.cause, "a classified response keeps no cause");
				assertNoSecret(error, [TOKEN, HOOK_SECRET, COOKIE]);
			}),
		),
	);

	it.effect("a transport failure keeps only the credential-free GitHubTransportError", () =>
		Effect.gen(function* () {
			const fetch: typeof globalThis.fetch = () => Promise.reject(new Error(`socket closed holding ${TOKEN}`));
			const error = yield* Effect.flip(
				Effect.provide(
					Effect.flatMap(GitHubClient.GitHubClient, createHook),
					GitHubClient.layerFromToken({ token: Redacted.make(TOKEN), retry: RetryPolicy.none }).pipe(
						Layer.provide(fetchClient(fetch)),
					),
				),
			);
			assert.strictEqual(error.kind, "transport");
			assert.isUndefined(error.status);
			assert.strictEqual(error.reason, "GitHub request failed (TransportError)");
			assert.instanceOf(error.cause, GitHubTransportError);
			assertNoSecret(error, [TOKEN, HOOK_SECRET]);
		}),
	);
});

describe("GraphQL.errorFromThrowable keeps a credential-free cause", () => {
	const Lookup = GraphQL.makeDocument({
		name: "lookup",
		document: "query ($owner: String!) { repositoryOwner(login: $owner) { login } }",
		variables: Schema.Record(Schema.String, Schema.Unknown),
		response: Schema.Struct({ repositoryOwner: Schema.Struct({ login: Schema.String }) }),
	});

	for (const [label, reply] of [
		[
			"an HTTP failure",
			{ status: 502, headers: { "set-cookie": `_gh_sess=${COOKIE}` }, body: { message: "Bad gateway" } },
		],
		[
			"a 200 carrying errors",
			{
				status: 200,
				headers: { "set-cookie": `_gh_sess=${COOKIE}` },
				body: { data: { leaked: VARIABLE }, errors: [{ message: "Could not resolve to a User" }] },
			},
		],
	] as const satisfies ReadonlyArray<readonly [string, Reply]>) {
		it.effect(`${label}: neither the variables, the cookie nor the token survive`, () =>
			withClient([reply], (client) =>
				Effect.gen(function* () {
					const error = yield* Effect.flip(client.graphql(Lookup, { owner: VARIABLE }));
					assert.instanceOf(error, GraphQL.GitHubGraphQLError);
					assert.isDefined(error.cause, "a cause is kept");
					assertNoSecret(error, [TOKEN, VARIABLE, COOKIE]);
				}),
			),
		);
	}

	it("a thrown response failure whose cause is JSON.parse's error does not quote the body", () => {
		const parsed = Result.try(() => JSON.parse("s3cretBody-4f1d") as unknown);
		if (Result.isSuccess(parsed)) return assert.fail("expected JSON.parse to refuse the text");
		const thrown = Object.assign(new Error("bad answer", { cause: parsed.failure }), { response: { status: 200 } });
		const error = GraphQL.errorFromThrowable("lookup", thrown, 0);
		assert.instanceOf((error.cause as Error).cause, SyntaxError);
		assertNoSecret(error, ["s3cretBo"]);
		// JSON.parse's error on its own, whose message is also the failure's reason.
		assertNoSecret(GraphQL.errorFromThrowable("lookup", parsed.failure, 0), ["s3cretBo"]);
	});

	it("a SyntaxError that carries the answer's status, headers or errors is classified by them", () => {
		const thrown = (fields: object) =>
			GraphQL.errorFromThrowable(
				"lookup",
				Object.assign(new SyntaxError(`Unexpected token 's', "s3cretBody" is not valid JSON`), fields),
				0,
			);
		const unauthorized = thrown({ status: 401 });
		assert.strictEqual(unauthorized.kind, "unauthorized");
		assert.isFalse(unauthorized.retryable);
		assert.strictEqual(unauthorized.reason, "invalid JSON");

		const limited = thrown({ status: 403, response: { headers: { "retry-after": "7", authorization: TOKEN } } });
		assert.strictEqual(limited.kind, "rateLimited");
		assert.strictEqual(limited.retryAfterMillis, 7000);

		const missing = thrown({ errors: [{ type: "NOT_FOUND", message: "Could not resolve to a User" }] });
		assert.strictEqual(missing.kind, "notFound");
		assert.strictEqual(missing.reason, "Could not resolve to a User");
		assert.strictEqual(missing.errors.length, 1);

		assert.strictEqual(thrown({}).kind, "transport");
		for (const error of [unauthorized, limited, missing]) {
			assert.instanceOf(error.cause, SyntaxError);
			assertNoSecret(error, ["s3cretBo", TOKEN]);
		}
	});
});
