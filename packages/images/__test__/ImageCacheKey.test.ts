import { createHash } from "node:crypto";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import { assert, describe, it, layer } from "@effect/vitest";
import { Effect, Exit, Layer, Schema, SchemaTransformation } from "effect";
import { Digest } from "effect/crypto";
import * as ImageCacheKey from "../src/ImageCacheKey.js";

const Params = Schema.Struct({
	name: Schema.String,
	version: Schema.String,
	tagline: Schema.optionalKey(Schema.String),
});
const OPTIONS = { salt: "og-v1", namespace: "og" } as const;
const digestOf = (params: typeof Params.Type, options: { salt: string; namespace: string } = OPTIONS) =>
	ImageCacheKey.fromParams(Params, params, options).pipe(Effect.map((key) => key.digest));

layer(NodeCrypto.layerDigest)("ImageCacheKey.fromParams", (it) => {
	it.effect("hashes exactly salt NUL canonical-json with SHA-256, as lowercase hex", () =>
		Effect.gen(function* () {
			const key = yield* ImageCacheKey.fromParams(Params, { version: "1.0.0", name: "pkg" }, OPTIONS);
			const expected = createHash("sha256").update('og-v1\u0000{"name":"pkg","version":"1.0.0"}', "utf8").digest("hex");
			assert.strictEqual(key.digest, expected);
			assert.strictEqual(key.salt, "og-v1");
			assert.strictEqual(key.namespace, "og");
		}),
	);

	it.effect("is independent of property order", () =>
		Effect.gen(function* () {
			assert.strictEqual(
				yield* digestOf({ name: "pkg", version: "1" }),
				yield* digestOf({ version: "1", name: "pkg" }),
			);
		}),
	);

	it.effect("changes with the salt, the params, and an optional field's presence", () =>
		Effect.gen(function* () {
			const base = yield* digestOf({ name: "pkg", version: "1" });
			assert.notStrictEqual(base, yield* digestOf({ name: "pkg", version: "1" }, { ...OPTIONS, salt: "og-v2" }));
			assert.notStrictEqual(base, yield* digestOf({ name: "pkg", version: "2" }));
			assert.notStrictEqual(base, yield* digestOf({ name: "pkg", version: "1", tagline: "" }));
		}),
	);

	it.effect("does not change with the namespace (namespace is a tag, not identity)", () =>
		Effect.gen(function* () {
			assert.strictEqual(
				yield* digestOf({ name: "pkg", version: "1" }),
				yield* digestOf({ name: "pkg", version: "1" }, { ...OPTIONS, namespace: "other" }),
			);
		}),
	);

	it.effect("hashes the ENCODED form, so a transformation participates", () =>
		Effect.gen(function* () {
			const viaNumber = yield* ImageCacheKey.fromParams(
				Schema.Struct({ n: Schema.NumberFromString }),
				{ n: 5 },
				OPTIONS,
			);
			const viaString = yield* ImageCacheKey.fromParams(Schema.Struct({ n: Schema.String }), { n: "5" }, OPTIONS);
			assert.strictEqual(viaNumber.digest, viaString.digest);
		}),
	);

	it.effect("an effectful encoding is supported and hashes like the equivalent sync schema", () =>
		Effect.gen(function* () {
			// The encode runs through an Effect (a yield), so it is not expressible as a sync encode.
			const AsyncNumber = Schema.String.pipe(
				Schema.decodeTo(
					Schema.Number,
					SchemaTransformation.transformEffect<number, string>({
						decode: (s) => Effect.succeed(Number(s)),
						encode: (n) => Effect.yieldNow.pipe(Effect.as(String(n))),
					}),
				),
			);
			const viaEffectful = yield* ImageCacheKey.fromParams(Schema.Struct({ n: AsyncNumber }), { n: 5 }, OPTIONS);
			const viaSync = yield* ImageCacheKey.fromParams(Schema.Struct({ n: Schema.NumberFromString }), { n: 5 }, OPTIONS);
			assert.strictEqual(viaEffectful.digest, viaSync.digest);
		}),
	);

	it.effect("a schema rejection is an encode failure", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(ImageCacheKey.fromParams(Params, { name: 7 } as never, OPTIONS));
			assert.instanceOf(error, ImageCacheKey.ImageCacheKeyError);
			assert.strictEqual(error.reason, "encode");
			assert.instanceOf(error.cause, Schema.SchemaError);
		}),
	);

	it.effect("an encoded value JSON cannot carry is a non-json failure", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				ImageCacheKey.fromParams(Schema.Struct({ when: Schema.Date }), { when: new Date(0) }, OPTIONS),
			);
			assert.strictEqual(error.reason, "non-json");
			assert.include(error.detail, '"/when"', "the detail names where the refused value sits");
		}),
	);
});

describe("ImageCacheKey.fromParams with a Digest double", () => {
	const seen: Array<string> = [];
	const fixed = Layer.mock(Digest.Digest, {
		digestHex: (algorithm, data) =>
			Effect.sync(() => {
				seen.push(`${algorithm.name}:${new TextDecoder().decode(data)}`);
				return "a".repeat(64);
			}),
	});

	layer(fixed)((it) => {
		it.effect("takes the SHA-256 of salt NUL canonical-json from the Digest service in R", () =>
			Effect.gen(function* () {
				const key = yield* ImageCacheKey.fromParams(Params, { name: "pkg", version: "1" }, OPTIONS);
				assert.strictEqual(key.digest, "a".repeat(64));
				assert.deepStrictEqual(seen, ['SHA-256:og-v1\u0000{"name":"pkg","version":"1"}']);
			}),
		);
	});
});

describe("ImageCacheKey decoding", () => {
	const LOWER = "0123456789abcdef".repeat(4);
	const decode = Schema.decodeUnknownEffect(ImageCacheKey.ImageCacheKey);

	it.effect("lowers an upper- or mixed-case digest, where it used to reject one", () =>
		Effect.gen(function* () {
			for (const digest of [LOWER, LOWER.toUpperCase(), "0123456789ABCDEF0123456789abcdef".repeat(2)]) {
				const key = yield* decode({ digest, salt: "og-v1", namespace: "og" });
				assert.strictEqual(key.digest, LOWER, digest);
			}
		}),
	);

	it.effect("still rejects a digest that is not 64 hex digits", () =>
		Effect.gen(function* () {
			for (const digest of [LOWER.slice(1), `${LOWER.slice(1)}g`, ` ${LOWER.slice(1)}`]) {
				const exit = yield* Effect.exit(decode({ digest, salt: "og-v1", namespace: "og" }));
				assert.isTrue(Exit.isFailure(exit), digest);
			}
		}),
	);
});
