import { assert, layer } from "@effect/vitest";
import { Effect, Layer, Redacted } from "effect";
import { Digest, SecureRandom } from "effect/crypto";
import * as Pkce from "../src/Pkce.js";

const WebCrypto = Layer.mergeAll(Digest.layerWebCrypto, SecureRandom.layerWebCrypto);

layer(WebCrypto)("Pkce", (it) => {
	it.effect("makes RFC 7636's example challenge from its verifier", () =>
		Effect.gen(function* () {
			const challenge = yield* Pkce.challengeOf(Redacted.make("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"));
			assert.strictEqual(challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
		}),
	);

	it.effect("makes a new 64-character verifier each time, with its own challenge", () =>
		Effect.gen(function* () {
			const first = yield* Pkce.make;
			const second = yield* Pkce.make;
			assert.match(Redacted.value(first.verifier), /^[A-Za-z0-9_-]{64}$/);
			assert.notStrictEqual(Redacted.value(first.verifier), Redacted.value(second.verifier));
			assert.strictEqual(first.challenge, yield* Pkce.challengeOf(first.verifier));
			assert.notInclude(JSON.stringify(first), Redacted.value(first.verifier));
		}),
	);

	it.effect("makes a new state of 32 bytes each time", () =>
		Effect.gen(function* () {
			const first = yield* Pkce.makeState;
			assert.match(first, /^[A-Za-z0-9_-]{43}$/);
			assert.notStrictEqual(first, yield* Pkce.makeState);
		}),
	);
});
