import { assert, describe, it } from "@effect/vitest";
import { Duration, Effect, Fiber, Layer, Random, Redacted, Schema } from "effect";
import { TestClock } from "effect/testing";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubError from "../src/GitHubError.js";
import * as GraphQL from "../src/GraphQL.js";
import { retryAfterMillisFrom } from "../src/internal/headers.js";
import { fetchClient, scriptedFetch } from "./fixtures.js";

const NOW = Date.parse("2026-10-21T07:28:00Z");
const IN_FORTY_SECONDS = "Wed, 21 Oct 2026 07:28:40 GMT";
const A_MINUTE_AGO = "Wed, 21 Oct 2026 07:27:00 GMT";

describe("retry-after", () => {
	it("is read as seconds or as an HTTP date", () => {
		const table: ReadonlyArray<readonly [raw: string, expected: number | undefined]> = [
			// Every number form keeps its value.
			["60", 60_000],
			["0", 0],
			["007", 7_000],
			[" 60 ", 60_000],
			["1.5", 1_000],
			["1e3", 1_000_000],
			["-5", undefined],
			["Infinity", undefined],
			// The three HTTP date formats, spaces around one, and two with nothing left to wait for.
			[IN_FORTY_SECONDS, 40_000],
			[` ${IN_FORTY_SECONDS} `, 40_000],
			["Wednesday, 21-Oct-26 07:28:40 GMT", 40_000],
			["Wed Oct 21 07:28:40 2026", 40_000],
			[A_MINUTE_AGO, undefined],
			["Wed, 21 Oct 2026 07:28:00 GMT", undefined],
			// Neither.
			["2026-10-21T07:28:40Z", undefined],
			["", undefined],
			["soon", undefined],
			["60, 60", undefined],
		];
		for (const [raw, expected] of table) {
			assert.strictEqual(retryAfterMillisFrom({ "retry-after": raw }, NOW), expected, JSON.stringify(raw));
		}
	});

	it("has a rate-limit reset only while that is still to come", () => {
		const table: ReadonlyArray<readonly [seconds: number, remaining: string, expected: number | undefined]> = [
			[90, "0", 90_000],
			[0, "0", undefined],
			[-60, "0", undefined],
			[90, "1", undefined],
		];
		for (const [seconds, remaining, expected] of table) {
			const headers = { "x-ratelimit-remaining": remaining, "x-ratelimit-reset": String(NOW / 1000 + seconds) };
			assert.strictEqual(retryAfterMillisFrom(headers, NOW), expected, `${seconds}s, ${remaining} left`);
			assert.strictEqual(retryAfterMillisFrom({ "retry-after": A_MINUTE_AGO, ...headers }, NOW), expected);
		}
	});

	it("leaves a date already past to the rate-limit reset", () => {
		const spent = { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(NOW / 1000 + 90) };
		assert.strictEqual(retryAfterMillisFrom({ "retry-after": A_MINUTE_AGO, ...spent }, NOW), 90_000);
		assert.strictEqual(retryAfterMillisFrom({ "retry-after": IN_FORTY_SECONDS, ...spent }, NOW), 40_000);
	});

	const PAST: ReadonlyArray<readonly [what: string, headers: Record<string, string>]> = [
		["a retry-after date", { "retry-after": A_MINUTE_AGO }],
		["a rate-limit reset", { "x-ratelimit-remaining": "0", "x-ratelimit-reset": String(NOW / 1000 - 60) }],
	];

	it("keeps a 403 or a 429 whose date or reset is past a rate limit, with no delay to go by", () => {
		for (const [what, headers] of PAST) {
			for (const status of [403, 429]) {
				for (const error of [
					GitHubError.fromResponse("op", { status, headers }, NOW),
					GraphQL.errorFromThrowable("op", { status, response: { headers } }, NOW),
				]) {
					assert.strictEqual(error.kind, "rateLimited", `${what}, ${status}`);
					assert.isUndefined(error.retryAfterMillis, `${what}, ${status}`);
				}
			}
		}
		const malformed = { "retry-after": "soon" };
		assert.strictEqual(GitHubError.fromResponse("op", { status: 403, headers: malformed }, NOW).kind, "unauthorized");
	});

	for (const [what, headers] of PAST) {
		it.effect(`backs off after ${what} already past, rather than asking again at once`, () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW);
				const script = scriptedFetch([
					{ status: 403, headers, body: { message: "slow down" } },
					{ status: 200, body: { id: 1 } },
				]);
				const layer = GitHubClient.layerFromToken({ token: Redacted.make("ghs_test") }).pipe(
					Layer.provide(fetchClient(script.fetch)),
				);
				const fiber = yield* Effect.forkChild(
					Effect.flatMap(GitHubClient.GitHubClient, (client) =>
						client.request("GET /repos/{owner}/{repo}", { owner: "acme", repo: "widget" }),
					).pipe(Effect.provide(layer), Effect.exit, Random.withSeed("backoff")),
				);
				yield* TestClock.adjust(Duration.zero);
				assert.strictEqual(script.count(), 1);
				yield* TestClock.adjust(Duration.minutes(1));
				assert.strictEqual((yield* Fiber.join(fiber))._tag, "Success");
				assert.strictEqual(script.count(), 2);
			}),
		);
	}

	it("makes a 403 that names a date a rate limit, over REST and GraphQL", () => {
		const headers = { "retry-after": IN_FORTY_SECONDS };
		const rest = GitHubError.fromResponse("op", { status: 403, headers }, NOW);
		assert.strictEqual(rest.kind, "rateLimited");
		assert.strictEqual(rest.retryAfterMillis, 40_000);
		const graphql = GraphQL.errorFromThrowable("op", { status: 403, response: { headers } }, NOW);
		assert.strictEqual(graphql.kind, "rateLimited");
		assert.strictEqual(graphql.retryAfterMillis, 40_000);
	});

	for (const [surface, body, call] of [
		[
			"REST",
			{ id: 1 },
			(client: (typeof GitHubClient.GitHubClient)["Service"]) =>
				Effect.asVoid(client.request("GET /repos/{owner}/{repo}", { owner: "acme", repo: "widget" })),
		],
		[
			"GraphQL",
			{ data: { ok: true } },
			(client: (typeof GitHubClient.GitHubClient)["Service"]) =>
				Effect.asVoid(
					client.graphql(
						GraphQL.makeDocument({
							name: "probe",
							document: "query { ok }",
							response: Schema.Struct({ ok: Schema.Boolean }),
						}),
						{},
					),
				),
		],
	] as const) {
		it.effect(`${surface}: the client waits until the date, on the Effect clock, then asks again`, () =>
			Effect.gen(function* () {
				yield* TestClock.setTime(NOW);
				const script = scriptedFetch([
					{ status: 403, headers: { "retry-after": IN_FORTY_SECONDS }, body: { message: "slow down" } },
					{ status: 200, body },
				]);
				const layer = GitHubClient.layerFromToken({ token: Redacted.make("ghs_test") }).pipe(
					Layer.provide(fetchClient(script.fetch)),
				);
				const fiber = yield* Effect.forkChild(
					Effect.flatMap(GitHubClient.GitHubClient, (client): Effect.Effect<void, unknown> => call(client)).pipe(
						Effect.provide(layer),
						Effect.exit,
					),
				);
				yield* TestClock.adjust(Duration.millis(39_999));
				assert.strictEqual(script.count(), 1);
				yield* TestClock.adjust(Duration.millis(1));
				const exit = yield* Fiber.join(fiber);
				assert.strictEqual(exit._tag, "Success");
				assert.strictEqual(script.count(), 2);
			}),
		);
	}
});
