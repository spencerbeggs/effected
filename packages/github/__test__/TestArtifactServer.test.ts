import { assert, describe, it } from "@effect/vitest";
import * as ResponseBody from "@effected/http/ResponseBody";
import type { ByteSize } from "effect";
import { Duration, Effect, Fiber, Layer, Redacted } from "effect";
import { HttpClient } from "effect/http";
import { TestClock } from "effect/testing";
import type { GitHubClientOptions } from "../src/GitHubClient.js";
import { GitHubClient } from "../src/GitHubClient.js";
import * as GitHubError from "../src/GitHubError.js";
import * as Repo from "../src/Repo.js";
import { RetryPolicy } from "../src/RetryPolicy.js";
import { TestArtifactServer } from "../src/testing.js";
import * as WorkflowArtifact from "../src/WorkflowArtifact.js";
import { REPO } from "./harness.js";

const TOKEN = "ghs_secret";
const ZIP = Uint8Array.from({ length: 64 }, (_, index) => index);
const RETRY = RetryPolicy.make({ ...RetryPolicy.none, maxRetries: 2 });

const download = (
	server: TestArtifactServer.TestArtifactServer,
	id = 77,
	maxBytes: ByteSize.Input = 1024,
	options: Partial<GitHubClientOptions> = {},
) =>
	Effect.flatMap(WorkflowArtifact.WorkflowArtifact, (artifacts) => artifacts.download(id, { maxBytes })).pipe(
		Effect.provide(
			WorkflowArtifact.layer.pipe(
				Layer.provide(
					GitHubClient.layerFromToken({ token: Redacted.make(TOKEN), retry: RetryPolicy.none, ...options }),
				),
				Layer.provide(server.layer),
			),
		),
		Effect.provide(Repo.layer(REPO)),
	);

describe("TestArtifactServer", () => {
	it.effect("redirects to storage, which has the bytes and never gets the token", () =>
		Effect.gen(function* () {
			const server = TestArtifactServer.make({ artifacts: { 77: [{ bytes: ZIP }] } });
			assert.deepStrictEqual(yield* download(server), ZIP);
			const requests = yield* server.requests;
			assert.deepStrictEqual(
				requests.map(({ host, artifactId }) => [host, artifactId]),
				[
					["api", 77],
					["storage", 77],
				],
			);
			assert.strictEqual(
				requests[0]?.url,
				`https://api.github.com/repos/${REPO.owner}/${REPO.repo}/actions/artifacts/77/zip`,
			);
			assert.strictEqual(requests[0]?.headers.authorization, `token ${TOKEN}`);
			assert.notProperty(requests[1]?.headers, "authorization");
			assert.notInclude(JSON.stringify(requests[1]), TOKEN);
		}),
	);

	it.effect("refuses for the API: an expired artifact, and a rate limit with its headers", () =>
		Effect.gen(function* () {
			const server = TestArtifactServer.make({
				artifacts: { 1: [{ api: 410 }], 2: [{ api: 429, headers: { "Retry-After": "7" }, message: "slow down" }] },
			});
			assert.instanceOf(yield* Effect.flip(download(server, 1)), WorkflowArtifact.ArtifactGoneError);
			const limited = yield* Effect.flip(download(server, 2));
			assert.instanceOf(limited, GitHubError.GitHubError);
			assert.deepStrictEqual([limited.kind, limited.status, limited.retryAfterMillis], ["rateLimited", 429, 7000]);
			assert.include(limited.reason, "slow down");
			assert.deepStrictEqual(
				(yield* server.requests).map(({ host }) => host),
				["api", "api"],
			);
		}),
	);

	it.effect("has a body over maxBytes, with a declared length or without", () =>
		Effect.gen(function* () {
			for (const [declareLength, reason] of [
				[undefined, "declared"],
				[true, "declared"],
				[false, "streamed"],
			] as const) {
				const answer = { bytes: ZIP, ...(declareLength === undefined ? {} : { declareLength }) };
				const server = TestArtifactServer.make({ artifacts: { 77: [answer] } });
				const error = yield* Effect.flip(download(server, 77, ZIP.length - 1));
				assert.instanceOf(error, ResponseBody.HttpBodyTooLargeError);
				assert.strictEqual(error.reason, reason);
			}
		}),
	);

	it.effect("refuses for storage, and gives a new address when asked again", () =>
		Effect.gen(function* () {
			const server = TestArtifactServer.make({ artifacts: { 77: [{ storage: 503 }, { bytes: ZIP }] } });
			assert.deepStrictEqual(yield* download(server, 77, 1024, { retry: RETRY }), ZIP);
			const requests = yield* server.requests;
			assert.deepStrictEqual(
				requests.map(({ host }) => host),
				["api", "storage", "api", "storage"],
			);
			assert.notStrictEqual(requests[1]?.url, requests[3]?.url);
			for (const { host, headers } of requests) assert.strictEqual("authorization" in headers, host === "api");
		}),
	);

	it.effect("waits for the clock that a rate limit asks for", () =>
		Effect.gen(function* () {
			const server = TestArtifactServer.make({
				artifacts: { 77: [{ api: 429, headers: { "retry-after": "7" } }, { bytes: ZIP }] },
			});
			const retry = RetryPolicy.make({
				...RETRY,
				respectRetryAfter: true,
				maxServerAdvisedDelay: Duration.minutes(1),
			});
			const fiber = yield* Effect.forkChild(download(server, 77, 1024, { retry }));
			yield* TestClock.adjust("6 seconds");
			assert.lengthOf(yield* server.requests, 1);
			yield* TestClock.adjust("1 second");
			assert.deepStrictEqual(yield* Fiber.join(fiber), ZIP);
			assert.lengthOf(yield* server.requests, 3);
		}),
	);

	it.effect("repeats the last answer of an artifact, and keeps each artifact's own place", () =>
		Effect.gen(function* () {
			const other = Uint8Array.of(9);
			const server = TestArtifactServer.make({
				artifacts: { 1: [{ api: 500 }, { bytes: ZIP }], 2: [{ bytes: other }] },
			});
			yield* Effect.flip(download(server, 1));
			assert.deepStrictEqual(yield* download(server, 2), other);
			assert.deepStrictEqual(yield* download(server, 1), ZIP);
			assert.deepStrictEqual(yield* download(server, 1), ZIP);
		}),
	);

	it.effect("has no artifact but those it was given, and asks for a token", () =>
		Effect.gen(function* () {
			const server = TestArtifactServer.make({ artifacts: { 77: [{ bytes: ZIP }] } });
			const missing = yield* Effect.flip(download(server, 78));
			assert.instanceOf(missing, GitHubError.GitHubError);
			assert.strictEqual(missing.kind, "notFound");
			const anonymous = yield* Effect.flip(download(server, 77, 1024, { token: Redacted.make("") }));
			assert.instanceOf(anonymous, GitHubError.GitHubError);
			assert.strictEqual(anonymous.kind, "unauthorized");
			// Neither used up the answer.
			assert.deepStrictEqual(yield* download(server), ZIP);
		}),
	);

	it.effect("answers at the base URL it is given, and nowhere else", () =>
		Effect.gen(function* () {
			const baseUrl = "https://ghe.example.com/api/v3";
			const server = TestArtifactServer.make({ baseUrl, artifacts: { 77: [{ bytes: ZIP }] } });
			assert.deepStrictEqual(yield* download(server, 77, 1024, { baseUrl }), ZIP);
			const elsewhere = yield* Effect.flip(download(server));
			assert.instanceOf(elsewhere, GitHubError.GitHubError);
			assert.strictEqual(elsewhere.kind, "notFound");
			const status = (url: string) =>
				Effect.map(HttpClient.get(url), (response) => response.status).pipe(Effect.provide(server.layer));
			const [, stored] = yield* server.requests;
			assert.strictEqual(yield* status(stored?.url ?? ""), 200);
			assert.strictEqual(yield* status(`${stored?.url}x`), 404);
		}),
	);

	it.effect("keeps the bytes it was given, whatever becomes of the caller's", () =>
		Effect.gen(function* () {
			// A Buffer's own `slice` is a view and no copy.
			for (const bytes of [Uint8Array.from(ZIP), Buffer.from(ZIP)]) {
				const server = TestArtifactServer.make({ artifacts: { 77: [{ bytes }] } });
				bytes.fill(0);
				assert.deepStrictEqual(yield* download(server), ZIP);
			}
		}),
	);

	it("refuses a script it cannot follow, and names the artifact", () => {
		for (const [answers, says] of [
			[[], "no answer"],
			[[{ api: 200 }], "400 to 599"],
			[[{ bytes: ZIP }, { storage: 302 }], "400 to 599"],
			[[{ api: 4040 }], "400 to 599"],
		] as const) {
			assert.throws(() => TestArtifactServer.make({ artifacts: { 77: answers } }), new RegExp(`77.*${says}`));
		}
		assert.throws(() => TestArtifactServer.make({ artifacts: {}, baseUrl: "nowhere" }), /baseUrl/);
	});
});
