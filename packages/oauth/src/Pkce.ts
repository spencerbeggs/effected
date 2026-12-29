import * as MessageDigest from "@effected/crypto/MessageDigest";
import type { Digest } from "effect/crypto";
import { SecureRandom } from "effect/crypto";
import * as Effect from "effect/Effect";
import { Base64Url } from "effect/encoding";
import * as Redacted from "effect/Redacted";

const challengeOf = (verifier: Redacted.Redacted<string>): Effect.Effect<string, never, Digest.Digest> =>
	MessageDigest.digest({ algorithm: "SHA-256", message: Redacted.value(verifier), encoding: "base64url" });

const randomText = (bytes: number): Effect.Effect<string, never, SecureRandom.SecureRandom> =>
	Effect.map(
		SecureRandom.SecureRandom.use((random) => random.randomBytes(bytes)),
		Base64Url.encode,
	);

/**
 * The random values of one sign-in: the PKCE pair of RFC 7636, whose `S256`
 * method is the only one offered, and the `state` that ties the browser's
 * callback to it.
 *
 * @remarks
 * Provide `SecureRandom` and `Digest` from `effect/crypto`:
 * `SecureRandom.layerWebCrypto` and `Digest.layerWebCrypto` run anywhere
 * WebCrypto does.
 *
 * @example
 * ```ts
 * import { Pkce } from "@effected/oauth";
 * import { Effect, Layer } from "effect";
 * import { Digest, SecureRandom } from "effect/crypto";
 *
 * const signIn = Effect.gen(function* () {
 *   const { verifier, challenge } = yield* Pkce.make;
 *   const state = yield* Pkce.state;
 *   // `challenge` and `state` go into the authorize URL, `verifier` to the exchange.
 *   return { verifier, challenge, state };
 * }).pipe(Effect.provide(Layer.merge(Digest.layerWebCrypto, SecureRandom.layerWebCrypto)));
 * ```
 *
 * @public
 */
export class Pkce {
	private constructor() {}

	/**
	 * A new pair: the challenge goes into the authorize URL, the verifier to the
	 * exchange and nowhere else.
	 *
	 * @remarks
	 * The verifier is 48 random bytes, written as 64 base64url characters.
	 */
	static readonly make: Effect.Effect<
		{ readonly verifier: Redacted.Redacted<string>; readonly challenge: string },
		never,
		SecureRandom.SecureRandom | Digest.Digest
	> = Effect.gen(function* () {
		const verifier = Redacted.make(yield* randomText(48));
		return { verifier, challenge: yield* challengeOf(verifier) };
	});

	/** The `S256` challenge of a verifier: its SHA-256 digest in base64url. */
	static readonly challengeOf: (verifier: Redacted.Redacted<string>) => Effect.Effect<string, never, Digest.Digest> =
		challengeOf;

	/**
	 * A new `state`: 32 random bytes in base64url. Compare it with the one the
	 * callback brings back before the code is used.
	 */
	static readonly state: Effect.Effect<string, never, SecureRandom.SecureRandom> = randomText(32);
}
