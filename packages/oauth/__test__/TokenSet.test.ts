import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, Redacted, Schema } from "effect";
import * as TokenSet from "../src/TokenSet.js";
import { assertNoSecret, everyText, held } from "./support/client.js";

const Text = Schema.fromJsonString(TokenSet.FromStored);

describe("TokenSet", () => {
	it("prints no secret", () => {
		assertNoSecret(everyText(held));
		assertNoSecret(JSON.stringify({ held }));
	});

	it.effect("refuses plain JSON encoding, and says no secret in the refusal", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(Schema.encodeEffect(Schema.toCodecJson(TokenSet.TokenSet))(held));
			if (Exit.isSuccess(exit)) return assert.fail("the secrets were encoded");
			assert.include(Cause.pretty(exit.cause), "Cannot serialize Redacted");
			assertNoSecret(everyText(exit));
		}),
	);

	describe("isExpired", () => {
		const at = (expiresAt?: number) =>
			TokenSet.TokenSet.make({ accessToken: Redacted.make("a"), ...(expiresAt === undefined ? {} : { expiresAt }) });

		it("is never true of a set with no expiry", () => {
			assert.isFalse(TokenSet.isExpired(at(), Number.MAX_SAFE_INTEGER));
		});

		it("is true from 60 seconds before the expiry", () => {
			assert.isFalse(TokenSet.isExpired(at(100_000), 39_999));
			assert.isTrue(TokenSet.isExpired(at(100_000), 40_000));
			assert.isTrue(TokenSet.isExpired(at(100_000), 200_000));
		});

		it("takes another skew", () => {
			assert.isFalse(TokenSet.isExpired(at(100_000), 99_999, 0));
			assert.isTrue(TokenSet.isExpired(at(100_000), 100_000, 0));
			assert.isTrue(TokenSet.isExpired(at(100_000), 95_000, "5 seconds"));
		});
	});
});

describe("TokenSet.FromStored", () => {
	it.effect("writes the secrets and reads the same set back", () =>
		Effect.gen(function* () {
			const text = yield* Schema.encodeEffect(Text)(held);
			assert.deepStrictEqual<unknown>(JSON.parse(text), {
				accessToken: "secret-old-access",
				refreshToken: "secret-old-refresh",
				expiresAt: 1_000,
				scope: "read",
			});
			const read = yield* Schema.decodeUnknownEffect(Text)(text);
			assert.instanceOf(read, TokenSet.TokenSet);
			assert.deepStrictEqual(read, held);
			assert.strictEqual(Redacted.value(read.accessToken), "secret-old-access");
		}),
	);

	it.effect("goes through core's JSON codec too, which stores apply on their own", () =>
		Effect.gen(function* () {
			const codec = Schema.toCodecJson(TokenSet.FromStored);
			const encoded = yield* Schema.encodeEffect(codec)(held);
			assert.deepStrictEqual(yield* Schema.decodeUnknownEffect(codec)(encoded), held);
		}),
	);

	it.effect("writes this very text, which stores already hold", () =>
		Effect.gen(function* () {
			assert.strictEqual(
				yield* Schema.encodeEffect(Text)(held),
				'{"accessToken":"secret-old-access","refreshToken":"secret-old-refresh","expiresAt":1000,"scope":"read"}',
			);
			const bare = TokenSet.TokenSet.make({ accessToken: Redacted.make("only") });
			assert.strictEqual(yield* Schema.encodeEffect(Text)(bare), '{"accessToken":"only"}');
		}),
	);

	it.effect("round-trips a set of an access token alone", () =>
		Effect.gen(function* () {
			const bare = TokenSet.TokenSet.make({ accessToken: Redacted.make("only") });
			const text = yield* Schema.encodeEffect(Text)(bare);
			assert.deepStrictEqual(yield* Schema.decodeUnknownEffect(Text)(text), bare);
		}),
	);

	it.effect("fails without repeating a secret when the stored value is damaged", () =>
		Effect.gen(function* () {
			for (const damaged of [
				{ accessToken: ["secret-old-access"] },
				{ accessToken: "secret-old-access", refreshToken: { value: "secret-old-refresh" } },
				{ accessToken: "secret-old-access", refreshToken: "secret-old-refresh", expiresAt: "soon" },
			]) {
				const exit = yield* Effect.exit(Schema.decodeUnknownEffect(Text)(JSON.stringify(damaged)));
				if (Exit.isSuccess(exit)) return assert.fail("a damaged value was read");
				assertNoSecret(`${Cause.pretty(exit.cause)}\n${JSON.stringify(exit)}`);
			}
		}),
	);
});
