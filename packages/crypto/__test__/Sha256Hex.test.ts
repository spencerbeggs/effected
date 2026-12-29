import { assert, describe, it } from "@effect/vitest";
import { Effect, Option, Schema } from "effect";
import { Digest } from "effect/crypto";
import * as Sha256Hex from "../src/Sha256Hex.js";

/** SHA-256 of the empty string, the digest every case below spells. */
const LOWER = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";
const UPPER = LOWER.toUpperCase();
const MIXED = [...LOWER].map((char, index) => (index % 2 === 0 ? char.toUpperCase() : char)).join("");

const decode = Schema.decodeUnknownEffect(Sha256Hex.Sha256Hex);
const encode = Schema.encodeEffect(Sha256Hex.Sha256Hex);
const decodeOption = Schema.decodeUnknownOption(Sha256Hex.Sha256Hex);

describe("Sha256Hex", () => {
	it("spells the fixtures as the case each test claims", () => {
		assert.notStrictEqual(UPPER, LOWER);
		assert.notStrictEqual(MIXED, LOWER);
		assert.notStrictEqual(MIXED, UPPER);
		assert.strictEqual(MIXED.toLowerCase(), LOWER);
	});

	it.effect("decodes lower case unchanged", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* decode(LOWER), LOWER);
		}),
	);

	it.effect("lowers upper case on decode", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* decode(UPPER), LOWER);
		}),
	);

	it.effect("lowers mixed case on decode", () =>
		Effect.gen(function* () {
			assert.strictEqual(yield* decode(MIXED), LOWER);
		}),
	);

	it.effect("rejects a wrong length", () =>
		Effect.gen(function* () {
			for (const input of ["", LOWER.slice(1), `${LOWER}0`, `${LOWER}${LOWER}`]) {
				const error = yield* Effect.flip(decode(input));
				assert.strictEqual(error._tag, "SchemaError", input);
			}
		}),
	);

	it.effect("rejects non-hex digits, a prefix and a non-string", () =>
		Effect.gen(function* () {
			for (const input of [`g${LOWER.slice(1)}`, `${LOWER.slice(0, 63)}G`, `sha256:${LOWER}`.slice(0, 64), 42, null]) {
				const error = yield* Effect.flip(decode(input));
				assert.strictEqual(error._tag, "SchemaError", String(input));
			}
			assert.isTrue(Option.isNone(decodeOption(`sha256:${LOWER}`)));
		}),
	);

	it.effect("rejects surrounding whitespace rather than trimming it", () =>
		Effect.gen(function* () {
			for (const input of [` ${LOWER}`, `${LOWER} `, `${LOWER}\n`, `\t${UPPER}`]) {
				const error = yield* Effect.flip(decode(input));
				assert.strictEqual(error._tag, "SchemaError", JSON.stringify(input));
			}
			// 63 digits plus a space is 64 characters: the pattern, not the length check, refuses it.
			assert.isTrue(Option.isNone(decodeOption(`${LOWER.slice(0, 63)} `)));
		}),
	);

	it.effect("round-trips: encode writes lower case and decodes back to the same value", () =>
		Effect.gen(function* () {
			for (const input of [LOWER, UPPER, MIXED]) {
				const decoded = yield* decode(input);
				const encoded = yield* encode(decoded);
				assert.strictEqual(encoded, LOWER);
				assert.strictEqual(yield* decode(encoded), decoded);
			}
		}),
	);

	it("make takes the lower-case form and refuses any other", () => {
		assert.strictEqual(Sha256Hex.Sha256Hex.make(LOWER), LOWER);
		assert.throws(() => Sha256Hex.Sha256Hex.make(UPPER));
		assert.isTrue(Schema.is(Sha256Hex.Sha256Hex)(LOWER));
		assert.isFalse(Schema.is(Sha256Hex.Sha256Hex)(UPPER));
	});

	it.effect("decodes core Digest.digestHex output unchanged", () =>
		Effect.gen(function* () {
			const digest = yield* Digest.Digest;
			const hex = yield* digest.digestHex(Digest.sha256, new Uint8Array());
			assert.strictEqual(hex, LOWER);
			assert.strictEqual(yield* decode(hex), hex);
		}).pipe(Effect.provide(Digest.layerWebCrypto)),
	);

	it("publishes a unicode pattern in its JSON Schema", () => {
		const document = Schema.toJsonSchemaDocument(Sha256Hex.Sha256Hex);
		// The pattern pins the length; no minLength/maxLength pair is published beside it.
		assert.deepStrictEqual<unknown>(document.schema, {
			type: "string",
			pattern: "^[0-9A-Fa-f]{64}$",
		});
	});
});
