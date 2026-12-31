/**
 * Where the JWKS resolver caches each issuer's key set, and an in-process store.
 *
 * @packageDocumentation
 */

import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import type { Jwks } from "./Jwk.js";

/**
 * A JWKS as fetched, with the time it was fetched.
 *
 * @public
 */
export interface CachedJwks {
	/** The decoded key set (supported keys only). */
	readonly jwks: Jwks;
	/** When it was fetched, in milliseconds since the epoch on `Clock`. */
	readonly fetchedAtMillis: number;
}

/**
 * The operations of a {@link JwksStore}.
 *
 * @public
 */
export interface Shape {
	/** The cached key set for `issuer`, if one is held and unexpired. */
	readonly get: (issuer: string) => Effect.Effect<Option.Option<CachedJwks>>;
	/** Hold `value` for `issuer` for `ttl`. */
	readonly set: (issuer: string, value: CachedJwks, ttl: Duration.Duration) => Effect.Effect<void>;
}

/**
 * Where `JwksResolver` caches each issuer's key set.
 *
 * @remarks
 * {@link JwksStore.layerMemory} keeps it in process. A Cloudflare Worker,
 * whose isolates do not share memory, backs it with KV or the Cache API
 * instead, and shares the resolver built over it between requests only with
 * `JwksResolver.layerUncoalesced`: the default resolver makes
 * one request wait on another's fetch, which workerd does not allow.
 *
 * The resolver never writes an older set over a newer one it can see, but the
 * store has no conditional write: two isolates that fetch at once can still
 * race their read and write, and the older set can land last. The newer set
 * then returns at the next refetch, and the TTL bounds how long a stale set is
 * trusted. A store's own failures must be swallowed by the store (a miss on
 * `get`, a no-op on `set`): a cache must never fail a verification. The
 * resolver also guards against a store that fails or dies anyway.
 *
 * @public
 */
export class JwksStore extends Context.Service<JwksStore, Shape>()("@effected/jwt/JwksStore") {}

/**
 * An in-process store over a `Ref`, expiring entries against `Clock`.
 *
 * @public
 */
export const layerMemory: Layer.Layer<JwksStore> = Layer.effect(
	JwksStore,
	Effect.map(
		Ref.make(new Map<string, { readonly value: CachedJwks; readonly expiresAtMillis: number }>()),
		(entries): Shape => ({
			get: (issuer) =>
				Effect.gen(function* () {
					const now = yield* Clock.currentTimeMillis;
					const entry = (yield* Ref.get(entries)).get(issuer);
					return entry !== undefined && now < entry.expiresAtMillis ? Option.some(entry.value) : Option.none();
				}),
			set: (issuer, value, ttl) =>
				Effect.gen(function* () {
					const now = yield* Clock.currentTimeMillis;
					const expiresAtMillis = now + Duration.toMillis(ttl);
					yield* Ref.update(entries, (map) => new Map(map).set(issuer, { value, expiresAtMillis }));
				}),
		}),
	),
);
