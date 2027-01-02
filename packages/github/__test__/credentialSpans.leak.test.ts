import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import type { CapturedSpan } from "@effected/testing";
import { SpanCapture } from "@effected/testing";
import { Cause, Effect, Exit, Layer, Logger, Option, Redacted, References } from "effect";
import { Base64 } from "effect/encoding";
import type { HttpClient } from "effect/http";
import * as GitHubApp from "../src/GitHubApp.js";
import * as GitHubUserAuth from "../src/GitHubUserAuth.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import { CryptoLive } from "./crypto.js";
import type { Reply } from "./fixtures.js";
import { fetchClient, scriptedFetch } from "./fixtures.js";

/*
 * A request that sends or answers a credential is in no span but the operation's own, and that one ends without the
 * credential. Core's client span would end with the live response and hold the request, so it is not recorded for one.
 */

const CLIENT_ID = "Iv23liClientId";
const CLIENT_SECRET = "client-secret-0123456789abcdef";
const BASIC = Base64.encode(`${CLIENT_ID}:${CLIENT_SECRET}`);
const CODE = "auth-code-5f3a9b";
const VERIFIER = "pkce-verifier-q8w7e6r5t4y3";
const REFRESH = "ghr_refreshTokenValue123456";
const ACCESS = "ghu_accessTokenValue123456";
const NEW_REFRESH = "ghr_rotatedRefreshToken9876";
const INSTALLATION = "ghs_installationTokenValue123456";
const SECRETS = {
	"client secret": CLIENT_SECRET,
	"basic credential": BASIC,
	code: CODE,
	verifier: VERIFIER,
	"refresh token": REFRESH,
	"access token": ACCESS,
	"rotated refresh token": NEW_REFRESH,
	"installation token": INSTALLATION,
};

/** Every string reachable from `value` through own data properties, map entries included and bytes decoded. */
const reachable = (value: unknown, seen = new Set<unknown>()): ReadonlyArray<string> => {
	if (typeof value === "string") return [value];
	if (value === null || (typeof value !== "object" && typeof value !== "function") || seen.has(value)) return [];
	seen.add(value);
	if (value instanceof Uint8Array) return [new TextDecoder().decode(value)];
	return [
		...(value instanceof Map ? [...value].flatMap((entry) => reachable(entry, seen)) : []),
		...Reflect.ownKeys(value).flatMap((key) => {
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			return descriptor !== undefined && "value" in descriptor ? reachable(descriptor.value, seen) : [];
		}),
	];
};

/** Everything a tracer or a logger can make of `value`. */
const everyText = (value: unknown): string =>
	[
		String(value),
		JSON.stringify(value) ?? "",
		inspect(value, { depth: null, showHidden: true }),
		...reachable(value),
		...(Exit.isExit(value) && Exit.isFailure(value) ? [Cause.pretty(value.cause)] : []),
	].join("\n");

/** The secrets a span holds, in its name, attributes or exit, each named with the span that holds it. */
const leaksOf = (spans: ReadonlyArray<CapturedSpan>): ReadonlyArray<string> =>
	spans.flatMap((span) => {
		if (Option.isNone(span.exit)) return [`${span.name}: did not end`];
		const text = [span.name, everyText([...span.attributes]), everyText(span.exit.value)].join("\n");
		return Object.entries(SECRETS).flatMap(([label, secret]) =>
			text.includes(secret) ? [`${span.name}: ${label}`] : [],
		);
	});

/** `program` under a capturing tracer and logger, at every log level: a log line inside a span is an event of it. */
const record = <A, E>(program: Effect.Effect<A, E>) =>
	Effect.gen(function* () {
		const logged: Array<string> = [];
		const logger = Logger.make((entry) => {
			logged.push(everyText([entry.message, entry.cause]));
		});
		const { exit, spans } = yield* SpanCapture.run(Effect.andThen(Effect.logTrace("control line"), program)).pipe(
			Effect.provide(Logger.layer([logger])),
			Effect.provideService(References.MinimumLogLevel, "All"),
		);
		assert.include(logged.join("\n"), "control line", "control: the log is captured");
		for (const [label, secret] of Object.entries(SECRETS)) {
			assert.notInclude(logged.join("\n"), secret, `${label} in a log line`);
		}
		return { exit, spans };
	});

const tokenBody = {
	access_token: ACCESS,
	expires_in: 28_800,
	refresh_token: NEW_REFRESH,
	refresh_token_expires_in: 15_897_600,
	scope: "",
	token_type: "bearer",
};

/** Each operation with the credentials its own request carries, the last one readable in the body as sent. */
const operations = [
	{
		operation: "exchange",
		program: Effect.flatMap(GitHubUserAuth.GitHubUserAuth, (auth) =>
			auth.exchange({ code: CODE, codeVerifier: VERIFIER }),
		),
		sent: [CODE, VERIFIER, CLIENT_SECRET],
	},
	{
		operation: "refresh",
		program: Effect.flatMap(GitHubUserAuth.GitHubUserAuth, (auth) =>
			auth.refresh({ refreshToken: Redacted.make(REFRESH) }),
		),
		sent: [CLIENT_SECRET, REFRESH],
	},
	{
		operation: "revokeGrant",
		program: Effect.flatMap(GitHubUserAuth.GitHubUserAuth, (auth) =>
			auth.revokeGrant({ accessToken: Redacted.make(ACCESS) }),
		),
		sent: [CLIENT_SECRET, BASIC, ACCESS],
	},
] as const;

const userAuth = (client: Layer.Layer<HttpClient.HttpClient>) =>
	GitHubUserAuth.layer({ clientId: CLIENT_ID, clientSecret: Redacted.make(CLIENT_SECRET) }).pipe(Layer.provide(client));

/** What GitHub can answer, the worst of it quoting `echo`. */
const answersOf = (echo: string): Readonly<Record<string, Reply>> => ({
	"the documented answer": { status: 200, body: tokenBody },
	"a refusal that echoes the request": { status: 200, body: { error: "bad_refresh_token", error_description: echo } },
	"a failure that echoes the request": { status: 422, body: { message: echo } },
	"an outage": { status: 503, body: tokenBody },
});

describe("GitHubUserAuth spans hold no credential", () => {
	for (const { operation, program, sent } of operations) {
		const echo = sent.join(" ");
		for (const [name, reply] of Object.entries(answersOf(echo))) {
			it.effect(`${operation}, answered by ${name}`, () =>
				Effect.gen(function* () {
					const script = scriptedFetch([reply]);
					const { spans } = yield* record(Effect.provide(program, userAuth(fetchClient(script.fetch))));
					assert.strictEqual(script.count(), 1, "control: the request was sent");
					assert.include(script.calls[0]?.body, sent[sent.length - 1], "control: with its credential");
					assert.deepStrictEqual(leaksOf(spans), []);
					assert.deepStrictEqual(
						spans.map((span) => [span.name, span.attributes.get("http.response.status_code")]),
						[[`effected.github.GitHubUserAuth.${operation}`, reply.status]],
						"the operation's own span is the only one, and keeps the status",
					);
				}),
			);
		}

		it.effect(`${operation}, over a transport whose failure quotes the request`, () =>
			Effect.gen(function* () {
				const { exit, spans } = yield* record(
					Effect.provide(program, userAuth(fetchClient(() => Promise.reject(new Error(`cannot send ${echo}`))))),
				);
				assert.isTrue(Exit.isFailure(exit));
				assert.deepStrictEqual(leaksOf(spans), []);
				assert.deepStrictEqual(
					spans.map((span) => [span.name, span.outcome]),
					[[`effected.github.GitHubUserAuth.${operation}`, "failure"]],
				);
			}),
		);
	}

	it.effect("the caller still gets the tokens the span ends without", () =>
		Effect.gen(function* () {
			const { exit } = yield* record(
				Effect.provide(
					operations[1].program,
					userAuth(fetchClient(scriptedFetch([{ status: 200, body: tokenBody }]).fetch)),
				),
			);
			if (!Exit.isSuccess(exit)) return assert.fail("expected the refresh to succeed");
			assert.strictEqual(Redacted.value(exit.value.accessToken), ACCESS);
		}),
	);
});

describe("GitHubApp.revoke spans hold no credential", () => {
	const answered: Readonly<Record<string, Reply>> = {
		"no content": { status: 204 },
		"a refusal": { status: 403, body: { message: "Resource not accessible by integration" } },
	};
	for (const [name, reply] of Object.entries(answered)) {
		it.effect(`answered by ${name}`, () =>
			Effect.gen(function* () {
				const script = scriptedFetch([reply]);
				const { spans } = yield* record(
					Effect.flatMap(GitHubApp.GitHubApp, (app) => app.revoke(Redacted.make(INSTALLATION))).pipe(
						Effect.provide(
							GitHubApp.layerWith({ retry: RetryPolicy.none }).pipe(
								Layer.provide([fetchClient(script.fetch), CryptoLive]),
							),
						),
					),
				);
				assert.include(script.calls[0]?.headers.authorization, INSTALLATION, "control: the token was sent");
				assert.deepStrictEqual(leaksOf(spans), []);
				assert.deepStrictEqual(
					spans.map((span) => span.name),
					["effected.github.GitHubApp.revoke"],
				);
			}),
		);
	}
});
