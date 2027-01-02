import { generateKeyPairSync } from "node:crypto";
import { assert, describe, layer } from "@effect/vitest";
import { Clock, DateTime, Duration, Effect, Fiber, Layer, Redacted, Result } from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";
import * as GitHubApp from "../src/GitHubApp.js";
import * as Repo from "../src/Repo.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import * as WorkflowDispatch from "../src/WorkflowDispatch.js";
import { CryptoLive } from "./crypto.js";
import { REPO } from "./harness.js";

const { privateKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs8", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});

/** Two retries without a wait, so only the poll moves the clock. */
const AT_ONCE = RetryPolicy.RetryPolicy.make({
	maxRetries: 2,
	baseDelay: Duration.zero,
	maxDelay: Duration.zero,
	respectRetryAfter: false,
	maxServerAdvisedDelay: Duration.zero,
});

/**
 * A wait of ten seconds through a rotating App client whose first token is spent when it runs out, so the last check
 * mints the second one first. That mint answers 502 `failedMints` times. The run has finished by then, if its read is
 * answered.
 */
const lastCheckAfterAMint = (readStatus: number, failedMints = 1) =>
	Effect.gen(function* () {
		const sent: Array<string> = [];
		let mints = 0;
		const github = HttpClient.make((request) =>
			Effect.map(Clock.currentTimeMillis, (now) => {
				const answer = (status: number, body: unknown) =>
					HttpClientResponse.fromWeb(request, Response.json(body, { status }));
				const { pathname } = new URL(request.url);
				if (request.method === "DELETE")
					return HttpClientResponse.fromWeb(request, new Response(null, { status: 204 }));
				if (pathname.endsWith("/access_tokens")) {
					sent.push("mint");
					mints += 1;
					if (mints > 1 && mints <= 1 + failedMints) return answer(502, {});
					// A token counts as spent a minute early, so this one is spent as the wait runs out.
					const expires = mints === 1 ? Duration.seconds(70) : Duration.hours(1);
					const expires_at = DateTime.formatIso(DateTime.makeUnsafe(Duration.toMillis(expires)));
					return answer(201, { token: `ghs_${mints}`, expires_at, permissions: {} });
				}
				if (request.method === "POST") {
					return answer(200, { workflow_run_id: 9, run_url: "https://api/9", html_url: "https://web/9" });
				}
				sent.push("read");
				const over = now >= 10_000;
				if (over && readStatus !== 200) return answer(readStatus, {});
				return answer(200, { id: 9, status: over ? "completed" : "in_progress", html_url: "https://web/9" });
			}),
		);
		const client = GitHubApp.layerClient(
			{ appId: "Iv1.test", privateKey: Redacted.make(privateKey), installationId: 42 },
			{ retry: AT_ONCE },
		).pipe(Layer.provide(Layer.succeed(HttpClient.HttpClient, github)));
		const settled = yield* Effect.provide(
			Effect.gen(function* () {
				const workflows = yield* WorkflowDispatch.WorkflowDispatch;
				const tenSeconds = Duration.seconds(10);
				const fiber = yield* Effect.forkChild(
					Effect.result(
						workflows.dispatchAndWait("ci.yml", "main", { poll: { interval: tenSeconds, timeout: tenSeconds } }),
					),
				);
				yield* TestClock.adjust(tenSeconds);
				return yield* Fiber.join(fiber);
			}),
			WorkflowDispatch.layer.pipe(Layer.provideMerge(Layer.mergeAll(client, Repo.layer(REPO)))),
		);
		return { settled, sent };
	});

layer(CryptoLive, { buildPerTest: true })("WorkflowDispatch.dispatchAndWait over a rotating App client", (it) => {
	describe("when the token is spent at the last check", () => {
		it.effect("retries the mint, and finds the finished run", () =>
			Effect.gen(function* () {
				const { settled, sent } = yield* lastCheckAfterAMint(200);
				if (Result.isFailure(settled)) return assert.fail(`failed: ${settled.failure.message}`);
				assert.isTrue(settled.success.isDone);
				assert.deepStrictEqual(sent, ["mint", "read", "mint", "mint", "read"]);
			}),
		);

		it.effect("runs out when the mint fails to the last of its retries", () =>
			Effect.gen(function* () {
				const { settled, sent } = yield* lastCheckAfterAMint(200, 3);
				if (Result.isSuccess(settled)) return assert.fail("the check was answered");
				assert.strictEqual(settled.failure._tag, "RunTimeoutError", settled.failure.message);
				assert.deepStrictEqual(sent, ["mint", "read", "mint", "mint", "mint"]);
			}),
		);

		it.effect("still sends the check itself once", () =>
			Effect.gen(function* () {
				const { settled, sent } = yield* lastCheckAfterAMint(502);
				if (Result.isSuccess(settled)) return assert.fail("the check was answered");
				assert.strictEqual(settled.failure._tag, "RunTimeoutError");
				assert.deepStrictEqual(sent, ["mint", "read", "mint", "mint", "read"]);
			}),
		);
	});
});
