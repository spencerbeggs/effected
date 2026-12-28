import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import { unstubbed } from "./internal/unstubbed.js";

/**
 * The operations of an {@link InstallationTokenStore}.
 *
 * @public
 */
export interface InstallationTokenStoreShape {
	/** The encoded installation token stored under `key`, if one is held and unexpired. */
	readonly get: (key: string) => Effect.Effect<Option.Option<string>>;
	/** Hold `encoded` under `key` for `ttl`. */
	readonly set: (key: string, encoded: string, ttl: Duration.Duration) => Effect.Effect<void>;
}

/**
 * Where `GitHubApp.cachedToken` keeps installation tokens between request
 * scopes.
 *
 * @remarks
 * A key is short printable ASCII, and never token text: the installation id in
 * decimal for a token that is not narrowed, such as `"42"`, and the id, a colon
 * and 16 hexadecimal digits of the scope for a narrowed one, such as
 * `"42:df5a7e651500f025"`. Store under the whole key. `cachedToken` compares
 * the scope stored in the value with the one asked for, so a store that drops
 * part of the key costs extra mints, not a token of another scope.
 *
 * Every key of an installation is its id in decimal, alone or followed by a
 * colon. To delete all the tokens of one installation, such as after it is
 * uninstalled, delete the key equal to the id and the keys that begin with the
 * id and a colon: `"42"` and `"42:"`. Do not leave out the colon: `"42"` as a
 * prefix also matches the keys of installation 421.
 *
 * The value is JSON text for `cachedToken` alone to read, and it **contains the
 * raw token**, so encrypting it at rest is the store's job, not the caller's.
 *
 * {@link InstallationTokenStore.layerMemory} keeps tokens in process. A
 * Cloudflare Worker, whose isolates do not share memory, backs the store with
 * KV, a Durable Object or D1 instead. A store's own failures should be
 * swallowed by the store (a miss on `get`, a no-op on `set`): a cache must
 * never fail the call it serves. `cachedToken` also guards against a store
 * that fails or dies anyway; only interruption propagates.
 *
 * This module imports nothing but `effect`, so a store implementation never
 * links the JWT signer.
 *
 * @public
 */
export class InstallationTokenStore extends Context.Service<InstallationTokenStore, InstallationTokenStoreShape>()(
	"@effected/github/InstallationTokenStore",
) {
	/** An in-process store over a `Ref`, expiring entries against `Clock`. */
	static readonly layerMemory: Layer.Layer<InstallationTokenStore> = Layer.effect(
		this,
		Effect.map(
			Ref.make(new Map<string, { readonly encoded: string; readonly expiresAtMillis: number }>()),
			(entries): InstallationTokenStoreShape => ({
				get: (key) =>
					Effect.gen(function* () {
						const now = yield* Clock.currentTimeMillis;
						const entry = (yield* Ref.get(entries)).get(key);
						return entry !== undefined && now < entry.expiresAtMillis ? Option.some(entry.encoded) : Option.none();
					}),
				set: (key, encoded, ttl) =>
					Effect.gen(function* () {
						const now = yield* Clock.currentTimeMillis;
						const expiresAtMillis = now + Duration.toMillis(ttl);
						// Every scope has an entry, so the expired ones are dropped here: nothing else would remove them.
						yield* Ref.update(entries, (map) =>
							new Map([...map].filter(([, entry]) => now < entry.expiresAtMillis)).set(key, {
								encoded,
								expiresAtMillis,
							}),
						);
					}),
			}),
		),
	);

	/** An in-memory double; an unstubbed member dies when run, naming itself. */
	static readonly makeTest = (overrides: Partial<InstallationTokenStoreShape> = {}): InstallationTokenStoreShape => ({
		get: overrides.get ?? (() => dies("get")),
		set: overrides.set ?? (() => dies("set")),
	});

	/** {@link InstallationTokenStore.makeTest} behind a `Layer`. */
	static readonly layerTest = (
		overrides: Partial<InstallationTokenStoreShape> = {},
	): Layer.Layer<InstallationTokenStore> =>
		Layer.succeed(InstallationTokenStore, InstallationTokenStore.makeTest(overrides));
}

const dies = unstubbed("InstallationTokenStore.makeTest");
