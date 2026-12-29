import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Cause, Effect, Exit, Layer, Schema } from "effect";
import { Digest } from "effect/crypto";
import { HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import type { TarballError } from "../src/index.js";
import { PackageTarball, PublishedVersion } from "../src/index.js";
import { scripted } from "./publish-fixtures.js";

/**
 * The bytes every fixture serves, and the integrity the registry would publish
 * for them — computed independently with `node:crypto`, so the assertion tests
 * this module's SRI spelling rather than agreeing with itself.
 */
const BODY = new TextEncoder().encode("effected-tarball-fixture");
const INTEGRITY = "sha512-YGOjDdAkq0He9th3F8QoLyZHfvbUNr9OGv/drJVnyUx2zF2bOOF29Gp5cML2pcOF2PQNjA+ybAkQXeTcdDIfFA==";

/** A real digest, so the integrity check is exercised rather than simulated. */
const liveDigest = Digest.layerWebCrypto;

/** An `HttpClient` answering one scripted response for every request. */
const http = (result: { status: number; body?: Uint8Array } | "transport"): Layer.Layer<HttpClient.HttpClient> =>
	Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request) =>
			result === "transport"
				? Effect.fail(
						new HttpClientError.HttpClientError({
							reason: new HttpClientError.TransportError({ request, cause: new Error("ECONNRESET") }),
						}),
					)
				: Effect.succeed(
						HttpClientResponse.fromWeb(
							request,
							new Response(result.body === undefined ? BODY : result.body, { status: result.status }),
						),
					),
		),
	);

const published = (fields: { tarball?: string; integrity?: string }) =>
	Schema.decodeUnknownSync(PublishedVersion)({ name: "some-pkg", version: "1.2.3", ...fields });

const WITH_TARBALL = { tarball: "https://registry.test/some-pkg/-/some-pkg-1.2.3.tgz" };

/** Build the layer and the spawn log for one scripted scenario. */
const scenario = (response: { status: number; body?: Uint8Array } | "transport", tarExit = 0) => {
	const spawner = scripted(() => ({ exit: tarExit }));
	const layer = PackageTarball.layer.pipe(
		Layer.provide(Layer.mergeAll(spawner.layer, MemoryFileSystem.layer, liveDigest, http(response))),
	);
	const extract = (version: PublishedVersion) =>
		Effect.gen(function* () {
			const tarball = yield* PackageTarball;
			return yield* tarball.extract(version);
		}).pipe(Effect.scoped, Effect.provide(layer));
	return { extract, spawns: spawner.spawns };
};

/** The typed error `extract` failed with. Fails the test if it succeeded. */
const failure = (
	version: PublishedVersion,
	response: { status: number; body?: Uint8Array } | "transport",
	tarExit = 0,
): Effect.Effect<TarballError, string> => Effect.flip(scenario(response, tarExit).extract(version));

/** The directory `extract` answered. Fails the test if it failed. */
const success = (
	version: PublishedVersion,
	response: { status: number; body?: Uint8Array } | "transport",
): Effect.Effect<string, TarballError> => scenario(response).extract(version);

describe("PackageTarball", () => {
	describe("the notFound discriminant", () => {
		it.effect("fails notFound when the registry recorded no tarball", () =>
			Effect.gen(function* () {
				const error = yield* failure(published({}), { status: 200 });
				assert.strictEqual(error.reason, "notFound");
			}),
		);

		it.effect("reads a 404 as notFound, not as a transport failure", () =>
			// The split the consumer asked for: "this version does not exist" must
			// be distinguishable from "something went wrong fetching one that
			// does", because the two warrant opposite recovery.
			Effect.gen(function* () {
				const error = yield* failure(published(WITH_TARBALL), { status: 404 });
				assert.strictEqual(error.reason, "notFound");
			}),
		);

		it.effect("reads a 500 as http rather than notFound", () =>
			Effect.gen(function* () {
				const error = yield* failure(published(WITH_TARBALL), { status: 500 });
				assert.strictEqual(error.reason, "http");
				assert.strictEqual(error.status, 500);
			}),
		);

		it.effect("reads a transport failure as http", () =>
			Effect.gen(function* () {
				const error = yield* failure(published(WITH_TARBALL), "transport");
				assert.strictEqual(error.reason, "http");
			}),
		);
	});

	describe("integrity verification", () => {
		it.effect("accepts bytes matching the published integrity", () =>
			Effect.gen(function* () {
				const directory = yield* success(published({ ...WITH_TARBALL, integrity: INTEGRITY }), { status: 200 });
				assert.match(directory, /\/package$/);
			}),
		);

		it.effect("fails integrityMismatch when the bytes differ, naming both hashes", () =>
			Effect.gen(function* () {
				const error = yield* failure(published({ ...WITH_TARBALL, integrity: INTEGRITY }), {
					status: 200,
					body: new TextEncoder().encode("poisoned"),
				});
				assert.strictEqual(error.reason, "integrityMismatch");
				assert.strictEqual(error.expected, INTEGRITY);
				assert.notStrictEqual(error.actual, INTEGRITY);
			}),
		);

		it.effect("NEVER reaches tar when integrity fails — the whole point of the ordering", () =>
			// A poisoned intermediary's bytes must not be unpacked. Asserting on
			// the spawn log rather than on the error makes that structural: a
			// mutant that verifies AFTER extracting still fails typed, and only
			// this assertion catches it.
			Effect.gen(function* () {
				const run = scenario({ status: 200, body: new TextEncoder().encode("poisoned") });
				yield* Effect.flip(run.extract(published({ ...WITH_TARBALL, integrity: INTEGRITY })));
				assert.deepStrictEqual(run.spawns, []);
			}),
		);

		it.effect("dies, never reports a mismatch, when no digest can be COMPUTED", () =>
			// A mismatch is a measurement: two digests exist and differ, which is what
			// tampering looks like. A runtime that cannot hash at all produces no
			// digest, so nothing was compared. Core's Digest has no typed failure,
			// so that is a defect — and it must never surface as integrityMismatch,
			// which would route a platform problem into tamper handling, nor let
			// the unverified bytes reach tar.
			Effect.gen(function* () {
				const refusingDigest = Layer.mock(Digest.Digest, {
					digest: () => Effect.die("no digest backend"),
				});
				const spawner = scripted(() => ({ exit: 0 }));
				const layer = PackageTarball.layer.pipe(
					Layer.provide(Layer.mergeAll(spawner.layer, MemoryFileSystem.layer, refusingDigest, http({ status: 200 }))),
				);
				const exit = yield* Effect.exit(
					Effect.gen(function* () {
						const tarball = yield* PackageTarball;
						return yield* tarball.extract(published({ ...WITH_TARBALL, integrity: INTEGRITY }));
					}).pipe(Effect.scoped, Effect.provide(layer)),
				);
				assert.isTrue(Exit.isFailure(exit));
				if (Exit.isFailure(exit)) {
					assert.isTrue(Cause.hasDies(exit.cause), "a digest that cannot be computed is a defect");
					assert.isFalse(Cause.hasFails(exit.cause), "nothing was measured, so there is no typed mismatch");
				}
				assert.deepStrictEqual(spawner.spawns, [], "an unverified tarball must still never reach tar");
			}),
		);

		it.effect("does not false-mismatch on an unpadded integrity, which the SRI grammar permits", () =>
			// Refusing a valid tarball over base64 padding would be worse than
			// the mismatch it imitates.
			Effect.gen(function* () {
				const version = published({ ...WITH_TARBALL, integrity: INTEGRITY.replace(/=+$/, "") });
				assert.match(yield* success(version, { status: 200 }), /\/package$/);
			}),
		);

		it.effect("proceeds when the registry published no integrity at all", () =>
			Effect.gen(function* () {
				assert.match(yield* success(published(WITH_TARBALL), { status: 200 }), /\/package$/);
			}),
		);
	});

	describe("extraction", () => {
		it.effect("unpacks with tar and answers the package root", () =>
			Effect.gen(function* () {
				const run = scenario({ status: 200 });
				const directory = yield* run.extract(published(WITH_TARBALL));
				assert.strictEqual(run.spawns.length, 1);
				assert.strictEqual(run.spawns[0]?.command, "tar");
				assert.include(run.spawns[0]?.args ?? [], "-xzf");
				assert.match(directory, /\/package$/);
			}),
		);

		it.effect("fails extractFailed when tar exits non-zero", () =>
			Effect.gen(function* () {
				const error = yield* failure(published(WITH_TARBALL), { status: 200 }, 1);
				assert.strictEqual(error.reason, "extractFailed");
			}),
		);
	});
});
