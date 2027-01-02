import { generateKeyPairSync } from "node:crypto";
import { assert, layer } from "@effect/vitest";
import { Duration, Effect, Layer, Redacted, Schema, Stream } from "effect";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import { GitHubApp, GitHubAppError } from "../src/GitHubApp.js";
import { GitHubClient } from "../src/GitHubClient.js";
import { GraphQLDocument } from "../src/GraphQL.js";
import { RetryPolicy } from "../src/Resilience.js";
import { CryptoLive } from "./crypto.js";

const { privateKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs8", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});

/** Two retries without a wait, whatever delay GitHub advises. */
const AT_ONCE = RetryPolicy.make({
	maxRetries: 2,
	baseDelay: Duration.zero,
	maxDelay: Duration.zero,
	respectRetryAfter: false,
	maxServerAdvisedDelay: Duration.zero,
});

const Viewer = GraphQLDocument.make({
	name: "viewer",
	document: "query { viewer { login } }",
	response: Schema.Unknown,
})<Record<string, never>>();

/** What a second mint answers: a reply, or nothing because the network is down. */
type Refusal = { readonly status: number; readonly headers?: Record<string, string> } | "network";

/** A request through each kind of member of a rotating client whose first token is spent and whose next mint fails. */
const afterAFailedMint = (refusal: Refusal) =>
	Effect.gen(function* () {
		let mints = 0;
		let others = 0;
		const github = HttpClient.make((request) => {
			const answer = (init: ResponseInit, body: unknown = {}) =>
				Effect.succeed(HttpClientResponse.fromWeb(request, Response.json(body, init)));
			if (request.method === "DELETE") return answer({ status: 200 });
			if (!new URL(request.url).pathname.endsWith("/access_tokens")) {
				others += 1;
				return answer({ status: 200 });
			}
			mints += 1;
			if (mints === 1) {
				return answer({ status: 201 }, { token: "ghs_1", expires_at: "1970-01-01T01:00:00Z", permissions: {} });
			}
			return refusal === "network"
				? Effect.fail(
						new HttpClientError.HttpClientError({
							reason: new HttpClientError.TransportError({ request, description: "connect ECONNREFUSED" }),
						}),
					)
				: answer(refusal, { message: "the mint failed" });
		});
		const client = GitHubApp.clientLayer(
			{ appId: "Iv1.test", privateKey: Redacted.make(privateKey), installationId: 42 },
			{ retry: AT_ONCE },
		).pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, github)));
		return yield* Effect.provide(
			Effect.gen(function* () {
				const { request, paginateStream, graphql } = yield* GitHubClient;
				yield* TestClock.adjust("1 hour");
				const failures = [
					yield* Effect.flip(request("GET /rate_limit", {})),
					yield* Effect.flip(Stream.runCollect(paginateStream("GET /user/repos", {}))),
					yield* Effect.flip(graphql(Viewer, {})),
				];
				return { failures, mints: mints - 1, others };
			}),
			client,
		);
	});

layer(CryptoLive, { buildPerTest: true })("a rotating App client whose next mint fails", (it) => {
	const LIMITED = { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "3720" };
	for (const [what, refusal, kind, advised, mintsEach] of [
		["a network failure", "network", "transport", undefined, 3],
		["a 502", { status: 502 }, "transport", undefined, 3],
		["a 429 with a delay", { status: 429, headers: { "retry-after": "90" } }, "rateLimited", 90_000, 3],
		["a 403 that is a rate limit", { status: 403, headers: LIMITED }, "rateLimited", 120_000, 3],
		["a 401", { status: 401 }, "unauthorized", undefined, 1],
		["a 403", { status: 403 }, "unauthorized", undefined, 1],
		["a 404", { status: 404 }, "unauthorized", undefined, 1],
		["a 422", { status: 422 }, "unauthorized", undefined, 1],
	] as const) {
		it.effect(`reports ${what} as ${kind}`, () =>
			Effect.gen(function* () {
				const { failures, mints, others } = yield* afterAFailedMint(refusal);
				for (const error of failures) {
					assert.strictEqual(error.kind, kind);
					assert.strictEqual(error.retryable, kind !== "unauthorized");
					assert.strictEqual(error.retryAfterMillis, advised);
					assert.strictEqual(error.operation, "GitHubApp.clientLayer");
					assert.instanceOf(error.cause, GitHubAppError);
				}
				assert.strictEqual(mints, mintsEach * failures.length, "the mint's own attempts, and no more");
				assert.strictEqual(others, 0, "nothing goes out without a token");
			}),
		);
	}
});
