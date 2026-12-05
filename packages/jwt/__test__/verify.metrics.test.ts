import { assert, layer } from "@effect/vitest";
import { Duration, Effect, Metric, Schema } from "effect";
import * as Base64Url from "effect/encoding/Base64Url";
import { TestClock } from "effect/testing";
import { Jws } from "../src/Jws.js";
import { Jwt } from "../src/Jwt.js";
import { JwtError } from "../src/JwtError.js";
import { JwtKey } from "../src/JwtKey.js";
import { CryptoLive } from "./crypto.js";

/**
 * The verification instrument, counted at `Jws.verify` and `Jwt.verify`.
 *
 * @remarks
 * Every test provides a fresh `Metric.MetricRegistry`: the default registry is one process-wide map, so a value read
 * from it would carry every earlier test's updates.
 */
const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
	Effect.provideService(self, Metric.MetricRegistry, new Map());

const ID = "effected.jwt.verify.outcomes";

const outcomes = Effect.map(Metric.snapshot, (all) =>
	all
		.filter((entry) => entry.id === ID)
		.map((entry) => ({ attributes: entry.attributes, state: entry.state }))
		.sort((a, b) => String(a.attributes?.outcome).localeCompare(String(b.attributes?.outcome))),
);

const counted = (outcome: string, count: number) => ({
	attributes: { unit: "{verification}", outcome },
	state: { count, incremental: true },
});

// 2026-10-09T00:00:00Z, in seconds.
const NOW = 1_791_504_000;
const Claims = Schema.Struct({ sub: Schema.String });

const setup = Effect.gen(function* () {
	yield* TestClock.setTime(NOW * 1000);
	return yield* JwtKey.generate("ES256", { kid: "k" });
});

const segment = (value: unknown) => Base64Url.encode(JSON.stringify(value));

layer(CryptoLive, { buildPerTest: true })("JWS and JWT verification metrics", (it) => {
	it.effect("counts a verified JWT and a verified JWS as valid, in one series", () =>
		isolated(
			Effect.gen(function* () {
				const pair = yield* setup;
				const jwt = yield* Jwt.sign({ sub: "a", exp: NOW + 600 }, pair.signing);
				yield* Jwt.verify(jwt, { key: pair.verification, claims: Claims });
				const jws = yield* Jws.sign({ sub: "a" }, pair.signing);
				yield* Jws.verify(jws, pair.verification);
				assert.deepStrictEqual(yield* outcomes, [counted("valid", 2)]);
			}),
		),
	);

	it.effect("counts an expired token and one issued in the future apart", () =>
		isolated(
			Effect.gen(function* () {
				const pair = yield* setup;
				const options = { key: pair.verification, claims: Claims };
				const late = yield* Jwt.sign({ sub: "a", exp: NOW - 600 }, pair.signing);
				assert.strictEqual((yield* Effect.flip(Jwt.verify(late, options))).reason, "expired");
				const future = yield* Jwt.sign({ sub: "a", exp: NOW + 6000, iat: NOW + 3000 }, pair.signing);
				assert.strictEqual((yield* Effect.flip(Jwt.verify(future, options))).reason, "notYetValid");
				assert.deepStrictEqual(yield* outcomes, [counted("expired", 1), counted("not_yet_valid", 1)]);
			}),
		),
	);

	it.effect("folds a wrong issuer and a wrong audience into invalid_claims, never tagging either", () =>
		isolated(
			Effect.gen(function* () {
				const pair = yield* setup;
				const token = yield* Jwt.sign(
					{ sub: "a", exp: NOW + 600, iss: "https://evil.example", aud: "a" },
					pair.signing,
				);
				yield* Effect.flip(
					Jwt.verify(token, { key: pair.verification, claims: Claims, issuer: "https://good.example" }),
				);
				yield* Effect.flip(Jwt.verify(token, { key: pair.verification, claims: Claims, audience: "other" }));
				assert.deepStrictEqual(yield* outcomes, [counted("invalid_claims", 2)]);
			}),
		),
	);

	it.effect("counts a tampered payload as bad_signature and a non-token as malformed", () =>
		isolated(
			Effect.gen(function* () {
				const pair = yield* setup;
				const [h, , s] = (yield* Jws.sign({ sub: "alice" }, pair.signing)).split(".");
				const swapped = `${h}.${segment({ sub: "mallory" })}.${s}`;
				assert.strictEqual((yield* Effect.flip(Jws.verify(swapped, pair.verification))).reason, "badSignature");
				assert.strictEqual((yield* Effect.flip(Jws.verify("not-a-token", pair.verification))).reason, "malformed");
				assert.deepStrictEqual(yield* outcomes, [counted("bad_signature", 1), counted("malformed", 1)]);
			}),
		),
	);

	it.effect("counts a symmetric algorithm as unsupported_algorithm", () =>
		isolated(
			Effect.gen(function* () {
				const pair = yield* setup;
				const token = `${segment({ alg: "HS256", typ: "JWT" })}.${segment({ sub: "admin" })}.${Base64Url.encode("sig")}`;
				assert.strictEqual((yield* Effect.flip(Jws.verify(token, pair.verification))).reason, "unsupportedAlgorithm");
				assert.deepStrictEqual(yield* outcomes, [counted("unsupported_algorithm", 1)]);
			}),
		),
	);

	it.effect("counts a key that cannot be resolved as key_unavailable", () =>
		isolated(
			Effect.gen(function* () {
				const pair = yield* setup;
				const token = yield* Jws.sign({ sub: "a" }, pair.signing);
				const error = yield* Effect.flip(Jws.verify(token, () => JwtError.of("jwksFetch", "the key set is down")));
				assert.strictEqual(error.reason, "jwksFetch");
				assert.deepStrictEqual(yield* outcomes, [counted("key_unavailable", 1)]);
			}),
		),
	);

	it.effect("counts a key id the key set does not carry as unknown_key, apart from key_unavailable", () =>
		isolated(
			Effect.gen(function* () {
				const pair = yield* setup;
				const token = yield* Jws.sign({ sub: "a" }, pair.signing);
				const error = yield* Effect.flip(Jws.verify(token, () => JwtError.of("unknownKid", "no such key")));
				assert.strictEqual(error.reason, "unknownKid");
				assert.deepStrictEqual(yield* outcomes, [counted("unknown_key", 1)]);
			}),
		),
	);

	it.effect("counts a failure that is none of the typed reasons as other, without changing it", () =>
		isolated(
			Effect.gen(function* () {
				const pair = yield* setup;
				const token = yield* Jws.sign({ sub: "a" }, pair.signing);
				const exit = yield* Effect.exit(Jws.verify(token, () => Effect.die(new Error("resolver blew up"))));
				assert.strictEqual(exit._tag, "Failure");
				assert.deepStrictEqual(yield* outcomes, [counted("other", 1)]);
			}),
		),
	);

	it.effect("tags a series by outcome alone", () =>
		isolated(
			Effect.gen(function* () {
				const pair = yield* setup;
				const token = yield* Jwt.sign({ sub: "a", exp: NOW + 600, iss: "https://i.example" }, pair.signing);
				yield* Jwt.verify(token, { key: pair.verification, claims: Claims, clockTolerance: Duration.seconds(5) });
				const [series] = yield* outcomes;
				assert.deepStrictEqual(Object.keys(series?.attributes ?? {}).sort(), ["outcome", "unit"]);
			}),
		),
	);
});
