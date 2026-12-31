/**
 * A network-free OIDC issuer for consumer tests: sign tokens with
 * `Shape.sign`, and verify them through the real `JwksResolver` by providing
 * `Shape.layerResolver`.
 *
 * @example
 * ```ts
 * import * as JwksResolver from "@effected/jwt/JwksResolver";
 * import * as Jwt from "@effected/jwt/Jwt";
 * import { TestIssuer } from "@effected/jwt/testing";
 * import { Effect, Layer, Schema } from "effect";
 * import { SecureRandom, Signature } from "effect/crypto";
 *
 * const program = Effect.gen(function* () {
 * 	const issuer = yield* TestIssuer.make({ issuer: "https://issuer.test" });
 * 	const token = yield* issuer.sign({ aud: "my-app", sub: "user-1" });
 * 	return yield* Jwt.verify(token, {
 * 		key: JwksResolver.forIssuer("https://issuer.test"),
 * 		claims: Schema.Struct({ sub: Schema.String }),
 * 		issuer: "https://issuer.test",
 * 		audience: "my-app",
 * 	}).pipe(Effect.provide(issuer.layerResolver));
 * }).pipe(Effect.provide(Signature.layerWebCrypto.pipe(Layer.provide(SecureRandom.layerWebCrypto))));
 * // => { sub: "user-1" }
 * ```
 *
 * @packageDocumentation
 */

import * as Clock from "effect/Clock";
import type { Signature } from "effect/crypto";
import * as Effect from "effect/Effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import * as Layer from "effect/Layer";
import { isAcceptedIssuer } from "../internal/issuer.js";
import type { Jwk, Jwks } from "../Jwk.js";
import * as JwksResolver from "../JwksResolver.js";
import * as JwksStore from "../JwksStore.js";
import * as Jwt from "../Jwt.js";
import type { JwtError } from "../JwtError.js";
import * as JwtKey from "../JwtKey.js";

/**
 * A test issuer: a generated key pair, its JWKS and discovery document
 * served by an in-memory `HttpClient`, and a signer.
 *
 * @public
 */
export interface Shape {
	/** The issuer URL, as `iss` and as the discovery document's `issuer`. */
	readonly issuer: string;
	/** The key set currently served: every key this issuer and its rotations have made. */
	readonly jwks: Jwks;
	/**
	 * Sign `claims` with this issuer's current key.
	 *
	 * @remarks
	 * Fills `iss` (the issuer), `iat` (now on `Clock`, in whole seconds) and
	 * `exp` (`iat` plus 10 minutes) unless `claims` gives them. Requires core's
	 * `Signature` service.
	 */
	readonly sign: (
		claims: Readonly<Record<string, unknown>>,
		header?: Readonly<Record<string, unknown>>,
	) => Effect.Effect<string, JwtError, Signature.Signature>;
	/**
	 * An `HttpClient` serving this issuer's discovery document
	 * (`<issuer>/.well-known/openid-configuration`) and JWKS
	 * (`<issuer>/.well-known/jwks.json`), and 404 for anything else.
	 */
	readonly layerHttpClient: Layer.Layer<HttpClient.HttpClient>;
	/**
	 * The real `JwksResolver`, with the options `make` was given (the defaults
	 * otherwise), over {@link TestIssuer.Shape.layerHttpClient} and a fresh in-memory
	 * `JwksStore`: one provide for a consumer test. Pass
	 * `resolver: { coalesce: false }` to test the mode a Cloudflare Workers
	 * deployment runs.
	 *
	 * @remarks
	 * Each `Effect.provide` of this layer builds a new resolver and store, so
	 * provide it once around the whole test when the test relies on caching or
	 * on a rotation being picked up. The resolver's rules apply unchanged:
	 * a new `kid` is refetched at most once per 30 seconds.
	 */
	readonly layerResolver: Layer.Layer<JwksResolver.JwksResolver>;
}

interface IssuerState {
	readonly issuer: string;
	readonly alg: JwtKey.Algorithm;
	readonly keys: Array<Jwk>;
	readonly layerHttpClient: Layer.Layer<HttpClient.HttpClient>;
	readonly layerResolver: Layer.Layer<JwksResolver.JwksResolver>;
}

const states = new WeakMap<Shape, IssuerState>();

const json = (request: Parameters<typeof HttpClientResponse.fromWeb>[0], status: number, body: unknown) =>
	HttpClientResponse.fromWeb(
		request,
		new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }),
	);

const serve = (issuer: string, keys: ReadonlyArray<Jwk>): Layer.Layer<HttpClient.HttpClient> => {
	const base = issuer.replace(/\/$/, "");
	const discoveryUrl = `${base}/.well-known/openid-configuration`;
	const jwksUri = `${base}/.well-known/jwks.json`;
	return Layer.succeed(
		HttpClient.HttpClient,
		HttpClient.make((request, url) =>
			Effect.sync(() => {
				const target = url.toString();
				if (target === discoveryUrl) return json(request, 200, { issuer, jwks_uri: jwksUri });
				if (target === jwksUri) return json(request, 200, { keys });
				return json(request, 404, { error: "not found" });
			}),
		),
	);
};

const shapeFor = (state: IssuerState, signing: JwtKey.SigningKey): Shape => {
	const shape: Shape = {
		issuer: state.issuer,
		get jwks() {
			return { keys: [...state.keys] };
		},
		sign: (claims, header) =>
			Effect.gen(function* () {
				const iat = Math.floor((yield* Clock.currentTimeMillis) / 1000);
				return yield* Jwt.sign({ iss: state.issuer, iat, exp: iat + 600, ...claims }, signing, header);
			}),
		layerHttpClient: state.layerHttpClient,
		layerResolver: state.layerResolver,
	};
	states.set(shape, state);
	return shape;
};

/**
 * Make an issuer with a fresh key pair (`ES256` by default, `kid`
 * `"test-key"` by default).
 *
 * @remarks
 * Generating the key, and signing with it, require core's `Signature`
 * service: provide `Signature.layerWebCrypto` over
 * `SecureRandom.layerWebCrypto` from `effect/crypto`. The issuer must be `https:`, or `http://localhost` /
 * `http://127.0.0.1` / `http://[::1]`, because `JwksResolver` refuses any other
 * issuer; anything else is a defect. `resolver` is passed to
 * `JwksResolver.layerWith` for {@link TestIssuer.Shape.layerResolver}: give
 * `{ coalesce: false }` so a consumer's Node tests run the resolver mode its
 * Workers production does.
 *
 * @public
 */
export const make = (options: {
	readonly issuer: string;
	readonly alg?: JwtKey.Algorithm;
	readonly kid?: string;
	readonly resolver?: JwksResolver.Options;
}): Effect.Effect<Shape, JwtError, Signature.Signature> =>
	Effect.gen(function* () {
		if (!isAcceptedIssuer(options.issuer)) {
			return yield* Effect.die(
				new Error(
					`TestIssuer: ${options.issuer} is not an https issuer (or http://localhost / http://127.0.0.1 / http://[::1]), which JwksResolver refuses`,
				),
			);
		}
		const alg = options.alg ?? "ES256";
		const pair = yield* JwtKey.generate(alg, { kid: options.kid ?? "test-key" });
		const keys: Array<Jwk> = [pair.jwk];
		const layerHttpClient = serve(options.issuer, keys);
		const layerResolver = JwksResolver.layerWith(options.resolver ?? {}).pipe(
			Layer.provide(Layer.merge(layerHttpClient, JwksStore.layerMemory)),
		);
		return shapeFor({ issuer: options.issuer, alg, keys, layerHttpClient, layerResolver }, pair.signing);
	});

/**
 * Rotate: a second key under `kid`, served alongside every earlier one.
 *
 * @remarks
 * The returned issuer signs with the new key; the original keeps signing
 * with its own, and both serve the same, grown key set through the same
 * `layerHttpClient` and `layerResolver`. A resolver that already fetched the
 * set picks the new `kid` up only after its refetch interval, so a test
 * under `TestClock` must `TestClock.adjust("30 seconds")` after rotating
 * before verifying a token signed with the new key.
 *
 * @public
 */
export const rotate = (issuer: Shape, kid: string): Effect.Effect<Shape, JwtError, Signature.Signature> =>
	Effect.gen(function* () {
		const state = states.get(issuer);
		if (state === undefined) {
			return yield* Effect.die(new Error("TestIssuer.rotate: the issuer was not made by TestIssuer.make"));
		}
		const pair = yield* JwtKey.generate(state.alg, { kid });
		state.keys.push(pair.jwk);
		return shapeFor(state, pair.signing);
	});
