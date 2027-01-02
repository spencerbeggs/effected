import { generateKeyPairSync, verify } from "node:crypto";
import { inspect } from "node:util";
import { assert, layer } from "@effect/vitest";
import { SpanCapture } from "@effected/testing";
import { Duration, Effect, Layer, Redacted } from "effect";
import { CryptoError, Signature } from "effect/crypto";
import { TestClock } from "effect/testing";
import * as GitHubApp from "../src/GitHubApp.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as GitHubError from "../src/GitHubError.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import { CryptoLive } from "./crypto.js";
import type { Reply } from "./fixtures.js";
import { fetchClient, scriptedFetch } from "./fixtures.js";

const { privateKey } = generateKeyPairSync("rsa", {
	modulusLength: 2048,
	privateKeyEncoding: { type: "pkcs1", format: "pem" },
	publicKeyEncoding: { type: "spki", format: "pem" },
});

const CREDENTIALS = { appId: "Iv1.appclient", privateKey: Redacted.make(privateKey) };

/** A realistic wall clock; TestClock otherwise starts at the epoch. */
const NOW_MILLIS = 1_800_000_000_000;

/** No sleeping between retries, so retry counts are testable without a clock. */
const INSTANT_RETRY = RetryPolicy.RetryPolicy.make({
	maxRetries: 2,
	baseDelay: Duration.zero,
	maxDelay: Duration.zero,
	respectRetryAfter: false,
	maxServerAdvisedDelay: Duration.zero,
});

const DELIVERIES: Reply = { status: 200, body: [] };

const withAppClient = <A, E>(
	replies: ReadonlyArray<Reply>,
	use: (client: GitHubClient.GitHubClient["Service"], script: ReturnType<typeof scriptedFetch>) => Effect.Effect<A, E>,
	options: { retry?: RetryPolicy.RetryPolicy; privateKey?: Redacted.Redacted<string> } = {},
) =>
	Effect.gen(function* () {
		yield* TestClock.setTime(NOW_MILLIS);
		const script = scriptedFetch(replies);
		return yield* Effect.provide(
			Effect.flatMap(GitHubClient.GitHubClient, (client) => use(client, script)),
			GitHubApp.layerAppClient(
				{ ...CREDENTIALS, ...(options.privateKey !== undefined ? { privateKey: options.privateKey } : {}) },
				{ retry: options.retry ?? RetryPolicy.none },
			).pipe(Layer.provide(fetchClient(script.fetch))),
		);
	});

/** The bearer JWT a recorded call carried. */
const bearerOf = (script: ReturnType<typeof scriptedFetch>, index: number): string => {
	const authorization = script.calls[index]?.headers.authorization ?? "";
	assert.isTrue(authorization.startsWith("bearer "), authorization);
	const jwt = authorization.slice("bearer ".length);
	assert.lengthOf(jwt.split("."), 3, "a three-segment JWT");
	return jwt;
};

const claimsOf = (jwt: string): { iss: string; iat: number; exp: number } =>
	JSON.parse(Buffer.from(jwt.split(".")[1] ?? "", "base64url").toString("utf8"));

layer(CryptoLive, { buildPerTest: true })("GitHubApp.layerAppClient", (it) => {
	it.effect("authenticates an app-level route with a bearer JWT issued by the app", () =>
		withAppClient([DELIVERIES], (client, script) =>
			Effect.gen(function* () {
				yield* client.request("GET /app/hook/deliveries", {});
				assert.strictEqual(script.count(), 1, "a JWT is signed locally; no mint call precedes the request");
				assert.strictEqual(script.calls[0]?.path, "/app/hook/deliveries");
				const claims = claimsOf(bearerOf(script, 0));
				assert.strictEqual(claims.iss, "Iv1.appclient");
				assert.strictEqual(claims.iat, NOW_MILLIS / 1000 - 60);
			}),
		),
	);

	it.effect("signs the JWT in a span that ends without it", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([DELIVERIES]);
			const { spans } = yield* SpanCapture.run(
				Effect.flatMap(GitHubClient.GitHubClient, (client) => client.request("GET /app/hook/deliveries", {})).pipe(
					Effect.provide(
						GitHubApp.layerAppClient(CREDENTIALS, { retry: RetryPolicy.none }).pipe(
							Layer.provide(fetchClient(script.fetch)),
						),
					),
				),
			);
			const jwt = bearerOf(script, 0);
			const signed = spans.filter((span) => span.name === "effected.jwt.Jws.sign");
			assert.deepStrictEqual(
				signed.map((span) => span.outcome),
				["success"],
				"control: the JWT was signed once, in a span that ended",
			);
			const written = [
				...[true, false].map((customInspect) =>
					inspect(signed, {
						depth: null,
						showHidden: true,
						customInspect,
						maxArrayLength: null,
						maxStringLength: null,
					}),
				),
				JSON.stringify(signed.map((span) => [[...span.attributes], span.exit])),
			].join("\n");
			assert.include(written, "Success", "control: the exit is in what is searched");
			for (const secret of [jwt, ...jwt.split(".")]) assert.notInclude(written, secret);
		}),
	);

	it.effect("reuses the JWT while it is fresh and re-signs once it is within a minute of expiry", () =>
		withAppClient([DELIVERIES], (client, script) =>
			Effect.gen(function* () {
				yield* client.request("GET /app/hook/deliveries", {});
				yield* TestClock.adjust(Duration.minutes(7));
				yield* client.request("GET /app/hook/deliveries", {});
				// +7 min is before the rotation point (exp 9 min, minus 60 s skew).
				assert.strictEqual(bearerOf(script, 1), bearerOf(script, 0), "no re-sign on every call");
				yield* TestClock.adjust(Duration.minutes(2));
				yield* client.request("GET /app/hook/deliveries", {});
				const rotated = bearerOf(script, 2);
				assert.notStrictEqual(rotated, bearerOf(script, 0), "a spent JWT is replaced");
				assert.strictEqual(claimsOf(rotated).iat, NOW_MILLIS / 1000 + 9 * 60 - 60);
			}),
		),
	);

	it.effect("reads the credentials again for each signature, so a changed key is used from the next one", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const next = generateKeyPairSync("rsa", {
				modulusLength: 2048,
				privateKeyEncoding: { type: "pkcs8", format: "pem" },
				publicKeyEncoding: { type: "spki", format: "pem" },
			});
			const credentials = { ...CREDENTIALS };
			const script = scriptedFetch([DELIVERIES]);
			const list = Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				client.request("GET /app/hook/deliveries", {}),
			);
			yield* Effect.gen(function* () {
				yield* list;
				credentials.appId = "Iv1.next";
				credentials.privateKey = Redacted.make(next.privateKey);
				// The JWT it holds is still good, so nothing is signed yet.
				yield* list;
				yield* TestClock.adjust("9 minutes");
				yield* list;
			}).pipe(
				Effect.provide(
					GitHubApp.layerAppClient(credentials, { retry: RetryPolicy.none }).pipe(
						Layer.provide(fetchClient(script.fetch)),
					),
				),
			);
			const signedByNext = [0, 1, 2].map((index) => {
				const [header, payload, signature = ""] = bearerOf(script, index).split(".");
				const signed = Buffer.from(`${header}.${payload}`);
				return verify("RSA-SHA256", signed, next.publicKey, Buffer.from(signature, "base64url"));
			});
			assert.deepStrictEqual(signedByNext, [false, false, true]);
			const issuers = [0, 1, 2].map(
				(index) => JSON.parse(Buffer.from(bearerOf(script, index).split(".")[1] ?? "", "base64url").toString()).iss,
			);
			assert.deepStrictEqual(issuers, ["Iv1.appclient", "Iv1.appclient", "Iv1.next"]);
		}),
	);

	it.effect("fails construction with a jwt GitHubAppError on a malformed key", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				withAppClient([DELIVERIES], () => Effect.void, { privateKey: Redacted.make("not a key") }),
			);
			assert.strictEqual(error._tag, "GitHubAppError");
			if (error._tag === "GitHubAppError") assert.strictEqual(error.kind, "jwt");
		}),
	);

	it.effect("applies the retry policy: a 502 then a 200 succeeds", () =>
		withAppClient(
			[{ status: 502, body: { message: "bad gateway" } }, DELIVERIES],
			(client, script) =>
				Effect.gen(function* () {
					yield* client.request("GET /app/hook/deliveries", {});
					assert.strictEqual(script.count(), 2);
				}),
			{ retry: INSTANT_RETRY },
		),
	);

	it.effect("makes no revoke call on release, because a JWT cannot be revoked", () =>
		Effect.gen(function* () {
			const script = scriptedFetch([DELIVERIES]);
			yield* TestClock.setTime(NOW_MILLIS);
			yield* Effect.provide(
				Effect.flatMap(GitHubClient.GitHubClient, (client) => client.request("GET /app/hook/deliveries", {})),
				GitHubApp.layerAppClient(CREDENTIALS, { retry: RetryPolicy.none }).pipe(
					Layer.provide(fetchClient(script.fetch)),
				),
			);
			assert.strictEqual(script.count(), 1, "only the request itself; nothing on release");
		}),
	);

	it.effect("concurrent requests on a spent JWT all carry the same replacement", () =>
		withAppClient([DELIVERIES], (client, script) =>
			Effect.gen(function* () {
				yield* client.request("GET /app/hook/deliveries", {});
				yield* TestClock.adjust(Duration.minutes(9));
				yield* Effect.all(
					Array.from({ length: 3 }, () => client.request("GET /app/hook/deliveries", {})),
					{ concurrency: "unbounded" },
				);
				const first = bearerOf(script, 0);
				const rotated = [1, 2, 3].map((index) => bearerOf(script, index));
				for (const jwt of rotated) assert.notStrictEqual(jwt, first);
				// Consistency only: RS256 is deterministic and every waiter signs the same
				// claims at the same TestClock instant, so one re-sign and three put
				// identical bytes on the wire. Single rotation is pinned on the
				// installation path, which shares the rotation code.
				assert.strictEqual(new Set(rotated).size, 1, "every concurrent request carries the same JWT");
			}),
		),
	);

	it.effect("reports a signing failure after construction as an unauthorized GitHubError naming the layer", () =>
		Effect.gen(function* () {
			// Core's Signature captures WebCrypto when its layer is built, so the
			// failure is injected into the service itself: the first mint signs,
			// every re-sign after the flag flips fails.
			const real = yield* Signature.Signature;
			let failing = false;
			const faulty = Signature.Signature.of({
				...real,
				sign: (key, data) =>
					failing
						? Effect.fail(
								new CryptoError.CryptoError({
									module: "Signature",
									method: "sign",
									reason: new CryptoError.InvalidKey({ description: "injected" }),
								}),
							)
						: real.sign(key, data),
			});
			yield* withAppClient([DELIVERIES], (client) =>
				Effect.gen(function* () {
					yield* client.request("GET /app/hook/deliveries", {});
					yield* TestClock.adjust(Duration.minutes(9));
					failing = true;
					const error = yield* Effect.flip(client.request("GET /app/hook/deliveries", {}));
					assert.instanceOf(error, GitHubError.GitHubError);
					assert.strictEqual(error.kind, "unauthorized");
					assert.strictEqual(error.operation, "GitHubApp.layerAppClient");
					const cause = error.cause as { _tag?: string; kind?: string } | undefined;
					assert.strictEqual(cause?._tag, "GitHubAppError");
					assert.strictEqual(cause?.kind, "jwt");
				}),
			).pipe(Effect.provideService(Signature.Signature, faulty));
		}),
	);
});
