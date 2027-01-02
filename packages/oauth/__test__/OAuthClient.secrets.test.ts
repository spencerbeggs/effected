// No token, code, verifier or client secret in anything a failure, a log or a span can be read as.
import { assert, describe, it } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Cause, Effect, Logger, Redacted, References } from "effect";
import { HttpClient, HttpClientRequest } from "effect/http";
import * as OAuthClient from "../src/OAuthClient.js";
import {
	ENDPOINTS,
	answer,
	assertNoSecret,
	everyText,
	exchange,
	held,
	holdsSecret,
	options,
	recordSpans,
	refresh,
	revoke,
} from "./support/client.js";
import { fakeFetch, json } from "./support/fetch.js";

/** An issuer that repeats what it was sent wherever it can. */
const ECHO = "secret-code secret-verifier secret-old-refresh secret-client";
const answers: ReadonlyArray<readonly [string, () => Response]> = [
	["tokens", () => json(answer())],
	["an ended sign-in", () => json({ error: "invalid_grant", error_description: ECHO }, 400)],
	["a refusal", () => json({ error: ECHO, error_description: ECHO }, 401)],
	["HTML", () => new Response(`<html>${ECHO}</html>`)],
	["a body that breaks off", () => new Response(new ReadableStream({ start: (c) => c.error(new Error(ECHO)) }))],
	[
		"no answer",
		() => {
			throw new TypeError(ECHO, { cause: new Error(ECHO) });
		},
	],
];

const confidential = OAuthClient.make({ ...options, clientSecret: Redacted.make("secret-client") });

/** Every step, and a refresh whose tokens are refused and one whose tokens cannot be saved. */
const everything = Effect.gen(function* () {
	const client = yield* confidential;
	const picky = yield* OAuthClient.make({ ...options, validate: () => Effect.fail("wrong account") });
	return [
		yield* Effect.exit(exchange(client)),
		yield* Effect.exit(refresh(client)),
		yield* Effect.exit(revoke(client)),
		yield* Effect.exit(refresh(picky)),
		yield* Effect.exit(client.refresh({ tokens: held, save: () => Effect.fail("disk full") })),
	];
});

describe("no secret is readable", () => {
	it("the control: the search finds a secret in a form and in bytes", () => {
		const request = HttpClientRequest.bodyUrlParams(HttpClientRequest.post(ENDPOINTS.token), { code: "secret-code" });
		assert.isTrue(holdsSecret(everyText(request)));
		assert.isTrue(holdsSecret(everyText({ bytes: new TextEncoder().encode("secret-code") })));
	});

	for (const [name, respond] of answers) {
		it.effect(`in what a step ends with, answered by ${name}`, () =>
			Effect.gen(function* () {
				const exits = yield* everything;
				assert.lengthOf(exits, 5);
				for (const exit of exits) assertNoSecret(everyText(exit));
			}).pipe(Effect.provide(fakeFetch(respond).layer)),
		);

		it.effect(`in a span, answered by ${name}`, () =>
			Effect.gen(function* () {
				const { spans } = yield* recordSpans(everything);
				assert.isNotEmpty(spans);
				for (const span of spans) {
					if (span.status._tag !== "Ended") return assert.fail(`${span.name} did not end`);
					assertNoSecret(
						[span.name, everyText(span.status.exit), everyText(span.attributes), everyText(span.events)].join("\n"),
					);
				}
			}).pipe(Effect.provide(fakeFetch(respond).layer)),
		);
	}

	it.effect("the control: a span of core's own client does hold the form", () =>
		Effect.gen(function* () {
			const { spans } = yield* recordSpans(
				HttpClient.execute(
					HttpClientRequest.bodyUrlParams(HttpClientRequest.post(ENDPOINTS.token), { code: "secret-code" }),
				),
			);
			assert.isTrue(spans.some((span) => span.status._tag === "Ended" && holdsSecret(everyText(span.status.exit))));
		}).pipe(Effect.provide(fakeFetch(() => json({}, 401)).layer)),
	);

	it.effect("in a log line", () => {
		const logged: Array<string> = [];
		const capture = Logger.make(({ message, cause }) => {
			logged.push(`${JSON.stringify(message)} ${Cause.pretty(cause)}`);
		});
		return Effect.gen(function* () {
			// The control: without it, a capture that catches nothing would pass.
			yield* Effect.logTrace("control line");
			for (const [, respond] of answers) yield* everything.pipe(Effect.provide(fakeFetch(respond).layer));
			assert.include(logged.join("\n"), "control line");
			assertNoSecret(logged.join("\n"));
		}).pipe(Effect.provide(Logger.layer([capture])), Effect.provideService(References.MinimumLogLevel, "All"));
	});
});

describe("spans", () => {
	it.effect("are one for each step, with the host and the status, and none of core's", () => {
		const fake = fakeFetch((sent) => (sent.url === ENDPOINTS.revocation ? json({}, 503) : json(answer())));
		return Effect.gen(function* () {
			const { spans } = yield* SpanCapture.run(
				Effect.gen(function* () {
					const client = yield* confidential;
					yield* exchange(client);
					yield* refresh(client);
					yield* Effect.exit(revoke(client));
				}),
			);
			assert.deepStrictEqual(
				spans.map(({ name, outcome, attributes }) => [name, outcome, Object.fromEntries(attributes)]),
				[
					["effected.oauth.OAuthClient.make", "success", {}],
					[
						"effected.oauth.OAuthClient.exchange",
						"success",
						{ "server.address": "issuer.example.com", "http.response.status_code": 200 },
					],
					[
						"effected.oauth.OAuthClient.refresh",
						"success",
						{ "server.address": "issuer.example.com", "http.response.status_code": 200 },
					],
					[
						"effected.oauth.OAuthClient.revoke",
						"failure",
						{ "server.address": "issuer.example.com", "http.response.status_code": 503 },
					],
				],
			);
		}).pipe(Effect.provide(fake.layer));
	});
});
