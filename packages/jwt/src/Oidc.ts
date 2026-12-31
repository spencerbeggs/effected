/**
 * Read and verify OpenID Connect ID tokens.
 *
 * @remarks
 * Both operations fail with `JwtError` and add no error of
 * their own; route on its `reason`, never on its message. Verification runs
 * in core `effect/jose` and requires core's `Signature` service.
 *
 * @example
 * ```ts
 * import * as IdTokenClaims from "@effected/jwt/IdTokenClaims";
 * import * as JwksResolver from "@effected/jwt/JwksResolver";
 * import * as Oidc from "@effected/jwt/Oidc";
 * import { Effect, Layer } from "effect";
 * import { SecureRandom, Signature } from "effect/crypto";
 *
 * const program = Oidc.verify("eyJ...", {
 *   issuer: "https://accounts.example.com",
 *   audience: "my-client-id",
 *   claims: IdTokenClaims.IdTokenClaims,
 * });
 *
 * // JwksResolver.layer needs an HttpClient and a JwksStore, provided once at the edge.
 * const CryptoLive = Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto));
 * export const main = program.pipe(Effect.provide(Layer.merge(JwksResolver.layer, CryptoLive)));
 * ```
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import type { Signature } from "effect/crypto";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { issuerAttribute } from "./internal/issuer.js";
import { JwtError } from "./internal/jwtError.js";
import { Attr } from "./internal/telemetry.js";
import type { JwksResolver } from "./JwksResolver.js";
import { forIssuer } from "./JwksResolver.js";
import * as Jws from "./Jws.js";
import * as Jwt from "./Jwt.js";

/**
 * Options for {@link Oidc.verify}.
 *
 * @typeParam S - The schema the verified payload is decoded with.
 *
 * @public
 */
export interface VerifyOptions<S extends Schema.Constraint> {
	/**
	 * The issuer the token must come from. Its keys are discovered from
	 * `<issuer>/.well-known/openid-configuration` and `iss` must equal it.
	 */
	readonly issuer: string;
	/**
	 * The audience the token must have been minted for, or any of several.
	 * Required and non-empty: an OIDC issuer's one key set signs tokens for
	 * every relying party, so without an audience check a token minted for
	 * any of them would verify.
	 */
	readonly audience: string | ReadonlyArray<string>;
	/** The schema the payload is decoded with once every check has passed; `IdTokenClaims` for the standard set. */
	readonly claims: S;
	/** Allowed clock skew for `exp`, `nbf` and `iat`; 60 seconds by default. */
	readonly clockTolerance?: Duration.Input | undefined;
}

const audiences = (audience: string | ReadonlyArray<string>): ReadonlyArray<string> =>
	typeof audience === "string" ? [audience] : audience;

/**
 * Decode a token's payload with `claims` **without verifying it**.
 *
 * @remarks
 * `Jws.decodeUnverifiedResult` plus a schema decode. No signature, issuer,
 * audience or time check runs, as the name says. For reading a token this
 * process was handed by a runtime it already trusts, never for
 * authorizing anything: the result is whatever the token's author wrote.
 *
 * Fails as `malformed` when the token is not a compact JWS with a JOSE
 * header and a JSON-object payload, and as `claims` when the payload does
 * not decode. Needs no service: nothing is verified.
 *
 * @public
 */
export const decodeUnverified: <S extends Schema.Constraint>(
	token: string,
	claims: S,
) => Effect.Effect<S["Type"], JwtError, S["DecodingServices"]> = Effect.fn("effected.jwt.Oidc.decodeUnverified")(
	function* <S extends Schema.Constraint>(token: string, claims: S) {
		const { payload } = yield* Effect.fromResult(Jws.decodeUnverifiedResult(token));
		return yield* Schema.decodeUnknownEffect(claims)(payload).pipe(
			Effect.mapError(
				(cause) => new JwtError({ reason: "claims", detail: "the payload does not match the expected claims", cause }),
			),
		);
	},
	SpanSeal.seal,
);

/**
 * Verify an ID token from `options.issuer` and decode its payload with
 * `options.claims`.
 *
 * @remarks
 * `Jwt.verify` keyed through `JwksResolver.forIssuer(options.issuer)`:
 * the signature against the issuer's discovered JWKS, then `exp`, `nbf`,
 * `iat`, `iss` and `aud`, then the schema decode. An empty audience, or an
 * empty string among several, fails as `wrongAudience` before anything
 * else, with no network call. Requires core's `Signature` service alongside
 * `JwksResolver`.
 *
 * The key is always looked up for the configured issuer, never for the
 * token's own `iss`, so a token naming another issuer is never checked
 * against that issuer's keys.
 *
 * @public
 */
export const verify: <S extends Schema.Constraint>(
	token: string,
	options: VerifyOptions<S>,
) => Effect.Effect<S["Type"], JwtError, JwksResolver | Signature.Signature | S["DecodingServices"]> = Effect.fn(
	"effected.jwt.Oidc.verify",
)(function* <S extends Schema.Constraint>(token: string, options: VerifyOptions<S>) {
	const expected = audiences(options.audience);
	yield* Effect.annotateCurrentSpan({
		[Attr.issuer]: issuerAttribute(options.issuer),
		[Attr.audience]: expected.join(" "),
	});
	// An empty audience, or an empty string among several, would accept a
	// token minted for no particular relying party; refused before the token
	// is even split, so no key is ever fetched for it.
	if (expected.length === 0 || expected.some((value) => value.length === 0)) {
		return yield* new JwtError({
			reason: "wrongAudience",
			detail: "no audience was given; an OIDC token is never verified without one",
		});
	}
	return yield* Jwt.verify(token, {
		// The key is always looked up for the configured issuer, never for the
		// token's own `iss`: the issuer decides which keys are trusted.
		key: forIssuer(options.issuer),
		claims: options.claims,
		issuer: options.issuer,
		audience: expected,
		...(options.clockTolerance !== undefined ? { clockTolerance: options.clockTolerance } : {}),
	});
}, SpanSeal.seal);
