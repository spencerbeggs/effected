import { generateKeyPairSync } from "node:crypto";
import { assert, layer } from "@effect/vitest";
import {
	Cause,
	DateTime,
	Duration,
	Effect,
	Exit,
	Fiber,
	Latch,
	Layer,
	Option,
	Redacted,
	Ref,
	Result,
	Schema,
} from "effect";
import { TestClock } from "effect/testing";
import * as GitHubApp from "../src/GitHubApp.js";
import * as GitHubClient from "../src/GitHubClient.js";
import * as InstallationTokenStore from "../src/InstallationTokenStore.js";
import * as RetryPolicy from "../src/RetryPolicy.js";
import type * as TokenPermissions from "../src/TokenPermissions.js";
import { CryptoLive } from "./crypto.js";
import { fetchClient, scriptedFetch } from "./fixtures.js";

const NOW_MILLIS = 1_800_000_000_000;

const REQUEST: GitHubApp.CachedTokenRequest = {
	appId: "Iv1.cache",
	privateKey: Redacted.make("unused: GitHubApp is a double here"),
	installationId: 42,
};

/** A GitHubApp double whose `token` mints `ghs_<n>` valid for `lifetime` from the current clock. */
const countingApp = (lifetime: Duration.Duration = Duration.minutes(60)) =>
	Effect.gen(function* () {
		const minted = yield* Ref.make(0);
		const layer = GitHubApp.layerTest({
			token: (request) =>
				Effect.gen(function* () {
					const n = yield* Ref.updateAndGet(minted, (count) => count + 1);
					const now = yield* DateTime.now;
					return GitHubApp.InstallationToken.make({
						token: Redacted.make(`ghs_${n}`),
						expiresAt: DateTime.addDuration(now, lifetime),
						installationId: request.installationId ?? 0,
						permissions: { contents: "read" },
					});
				}),
		});
		return { minted, layer };
	});

/**
 * A store that records every write and otherwise behaves like the memory store. `slot` says which entry a key
 * reaches, so a store that ignores part of the key, or two keys that collide, is one function.
 */
const recordingStore = (seed: ReadonlyMap<string, string> = new Map(), slot: (key: string) => string = (key) => key) =>
	Effect.gen(function* () {
		const entries = yield* Ref.make(new Map(seed));
		const writes = yield* Ref.make<ReadonlyArray<{ key: string; encoded: string; ttl: Duration.Duration }>>([]);
		const shape: InstallationTokenStore.Shape = {
			get: (key) => Effect.map(Ref.get(entries), (map) => Option.fromUndefinedOr(map.get(slot(key)))),
			set: (key, encoded, ttl) =>
				Effect.andThen(
					Ref.update(entries, (map) => new Map(map).set(slot(key), encoded)),
					Ref.update(writes, (all) => [...all, { key, encoded, ttl }]),
				),
		};
		return { entries, writes, layer: Layer.succeed(InstallationTokenStore.InstallationTokenStore, shape) };
	});

layer(CryptoLive, { buildPerTest: true })("GitHubApp.cachedToken", (it) => {
	it.effect("mints once, then serves the stored token", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* countingApp();
			const run = GitHubApp.cachedToken(REQUEST).pipe(
				Effect.provide(Layer.mergeAll(app.layer, InstallationTokenStore.layerMemory)),
			);
			// One store across both calls: layerMemory is memoized by reference only
			// within one provide, so share it explicitly.
			const both = yield* Effect.provide(
				Effect.all([GitHubApp.cachedToken(REQUEST), GitHubApp.cachedToken(REQUEST)]),
				Layer.mergeAll(app.layer, InstallationTokenStore.layerMemory),
			);
			assert.strictEqual(both[0].source, "minted");
			assert.strictEqual(both[1].source, "cached");
			assert.strictEqual(Redacted.value(both[1].token.token), "ghs_1");
			assert.strictEqual(yield* Ref.get(app.minted), 1);
			// A fresh store is a fresh cache.
			assert.strictEqual((yield* run).source, "minted");
		}),
	);

	it.effect("mints again once the clock passes expiry minus the margin", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* countingApp();
			const store = yield* recordingStore();
			yield* Effect.provide(
				Effect.gen(function* () {
					assert.strictEqual((yield* GitHubApp.cachedToken(REQUEST)).source, "minted");
					// 60 min lifetime, 5 min default margin: still cached at +54 min.
					yield* TestClock.adjust(Duration.minutes(54));
					assert.strictEqual((yield* GitHubApp.cachedToken(REQUEST)).source, "cached");
					yield* TestClock.adjust(Duration.minutes(2));
					const again = yield* GitHubApp.cachedToken(REQUEST);
					assert.strictEqual(again.source, "minted");
					assert.strictEqual(Redacted.value(again.token.token), "ghs_2");
				}),
				Layer.mergeAll(app.layer, store.layer),
			);
		}),
	);

	it.effect("treats a stored value that does not decode as a miss and overwrites it", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* countingApp();
			const store = yield* recordingStore(new Map([["42", "not json"]]));
			const result = yield* Effect.provide(GitHubApp.cachedToken(REQUEST), Layer.mergeAll(app.layer, store.layer));
			assert.strictEqual(result.source, "minted");
			const overwritten = (yield* Ref.get(store.entries)).get("42") ?? "";
			const decoded = yield* Schema.decodeUnknownEffect(Schema.fromJsonString(GitHubApp.InstallationToken))(
				overwritten,
			);
			assert.strictEqual(Redacted.value(decoded.token), "ghs_1");
		}),
	);

	it.effect("stores the token for expiresAt minus margin minus now, keyed by installation id", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* countingApp();
			const store = yield* recordingStore();
			yield* Effect.provide(
				GitHubApp.cachedToken({ ...REQUEST, margin: Duration.minutes(10) }),
				Layer.mergeAll(app.layer, store.layer),
			);
			const writes = yield* Ref.get(store.writes);
			assert.lengthOf(writes, 1);
			assert.strictEqual(writes[0]?.key, "42", "the installation id in decimal");
			assert.strictEqual(Duration.toMillis(writes[0]?.ttl ?? Duration.zero), Duration.toMillis(Duration.minutes(50)));
		}),
	);

	it.effect("skips the write when the token would expire within the margin", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* countingApp(Duration.minutes(3));
			const store = yield* recordingStore();
			const result = yield* Effect.provide(GitHubApp.cachedToken(REQUEST), Layer.mergeAll(app.layer, store.layer));
			assert.strictEqual(result.source, "minted");
			assert.lengthOf(yield* Ref.get(store.writes), 0, "no zero or negative TTL reaches the store");
		}),
	);

	it.effect("refuses a negative or infinite margin", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* countingApp();
			for (const margin of [Duration.minutes(-1), Duration.infinity]) {
				const error = yield* Effect.flip(
					Effect.provide(
						GitHubApp.cachedToken({ ...REQUEST, margin }),
						Layer.mergeAll(app.layer, InstallationTokenStore.layerMemory),
					),
				);
				assert.strictEqual(error._tag, "GitHubAppError");
			}
			assert.strictEqual(yield* Ref.get(app.minted), 0, "nothing is minted on a refused margin");
		}),
	);

	it.effect("refuses a non-finite raw-number margin rather than reading NaN as zero", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* countingApp();
			for (const margin of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
				const error = yield* Effect.flip(
					Effect.provide(
						GitHubApp.cachedToken({ ...REQUEST, margin }),
						Layer.mergeAll(app.layer, InstallationTokenStore.layerMemory),
					),
				);
				assert.strictEqual(error._tag, "GitHubAppError", String(margin));
			}
			assert.strictEqual(yield* Ref.get(app.minted), 0, "nothing is minted on a refused margin");
			// control: a finite raw number of milliseconds is a margin
			yield* Effect.provide(
				GitHubApp.cachedToken({ ...REQUEST, margin: 1_000 }),
				Layer.mergeAll(app.layer, InstallationTokenStore.layerMemory),
			);
			assert.strictEqual(yield* Ref.get(app.minted), 1);
		}),
	);

	it.effect("never fails on a store that dies: a dying get is a miss, a dying set is ignored", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* countingApp();
			// The test double with nothing stubbed: both members die.
			const dying = InstallationTokenStore.layerTest();
			const result = yield* Effect.provide(GitHubApp.cachedToken(REQUEST), Layer.mergeAll(app.layer, dying));
			assert.strictEqual(result.source, "minted");
			assert.strictEqual(Redacted.value(result.token.token), "ghs_1");
		}),
	);

	it.effect("lets interruption from the store propagate", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* countingApp();
			const interrupting = Layer.succeed(InstallationTokenStore.InstallationTokenStore, {
				get: () => Effect.interrupt,
				set: () => Effect.void,
			});
			const exit = yield* Effect.exit(
				Effect.provide(GitHubApp.cachedToken(REQUEST), Layer.mergeAll(app.layer, interrupting)),
			);
			assert.isTrue(Exit.isFailure(exit));
			if (Exit.isFailure(exit)) assert.isTrue(Cause.hasInterruptsOnly(exit.cause));
			assert.strictEqual(yield* Ref.get(app.minted), 0);
		}),
	);
});

/** A GitHubApp double that mints a token naming the request it was minted for, and records the requests. */
const labellingApp = () =>
	Effect.gen(function* () {
		const requests = yield* Ref.make<ReadonlyArray<GitHubApp.TokenRequest>>([]);
		const layer = GitHubApp.layerTest({
			token: (request) =>
				Effect.gen(function* () {
					const n = (yield* Ref.updateAndGet(requests, (all) => [...all, request])).length;
					const now = yield* DateTime.now;
					return GitHubApp.InstallationToken.make({
						token: Redacted.make(`ghs_${n}_${labelOf(request)}`),
						expiresAt: DateTime.addDuration(now, Duration.minutes(60)),
						installationId: request.installationId ?? 0,
						permissions: { ...(request.permissions ?? { contents: "write", issues: "write" }) },
					});
				}),
		});
		return { requests, layer };
	});

const labelOf = ({ permissions, repositories, repositoryIds }: GitHubApp.TokenRequest): string =>
	JSON.stringify({ permissions, repositories, repositoryIds });

const READ: GitHubApp.CachedTokenRequest = { ...REQUEST, permissions: { contents: "read" } };
const WRITE: GitHubApp.CachedTokenRequest = { ...REQUEST, permissions: { contents: "write" } };

/**
 * Two scopes with one store key. The names were searched for: the key's digits are a 62-bit hash that is not a
 * cryptographic one. The tests check that the keys are still equal, so a change of the hash shows as a failed control.
 */
const COLLIDING: readonly [GitHubApp.CachedTokenRequest, GitHubApp.CachedTokenRequest] = [
	{ ...REQUEST, repositories: ["rcvgrcvgrcvg0avg0avgrcvgrcvgrcvg0avdrc"] },
	{ ...REQUEST, repositories: ["rcvgrcvg0avgrcvgrcvgrcvg0avg0avgrcvdrc"] },
];

/** Every ordered pair of different scopes the cache must keep apart. */
const PAIRS: ReadonlyArray<readonly [string, GitHubApp.CachedTokenRequest, GitHubApp.CachedTokenRequest]> = [
	["read then write", READ, WRITE],
	["write then read", WRITE, READ],
	["unscoped then scoped", REQUEST, READ],
	["scoped then unscoped", READ, REQUEST],
	["a repository then another", { ...READ, repositories: ["a"] }, { ...READ, repositories: ["b"] }],
	["permissions then permissions and a repository", READ, { ...READ, repositories: ["a"] }],
	[
		"a name with the Kelvin sign, which toLowerCase would fold onto k",
		{ ...REQUEST, repositories: [`${String.fromCodePoint(0x212a)}ernel`] },
		{ ...REQUEST, repositories: ["kernel"] },
	],
	["names then ids", { ...REQUEST, repositories: ["7"] }, { ...REQUEST, repositoryIds: [7] }],
	[
		"two names then one that joins them",
		{ ...REQUEST, repositories: ["a", "b"] },
		{ ...REQUEST, repositories: ["a,b"] },
	],
	[
		"two names then one that quotes them",
		{ ...REQUEST, repositories: ["a", "b"] },
		{ ...REQUEST, repositories: ['a","b'] },
	],
];

layer(CryptoLive, { buildPerTest: true })("GitHubApp.cachedToken keeps scopes apart", (it) => {
	/** Ask for the first, the second and the first again over one store, and check no answer serves another request. */
	const alternate = (slot?: (key: string) => string) =>
		Effect.gen(function* () {
			const sources: Array<readonly [string, ReadonlyArray<string>]> = [];
			for (const [name, first, second] of PAIRS) {
				yield* TestClock.setTime(NOW_MILLIS);
				const app = yield* labellingApp();
				const store = yield* recordingStore(new Map(), slot);
				const seen = yield* Effect.provide(
					Effect.forEach([first, second, first], (request) =>
						Effect.map(GitHubApp.cachedToken(request), (cached) => {
							assert.isTrue(
								Redacted.value(cached.token.token).endsWith(labelOf(request)),
								`${name}: ${Redacted.value(cached.token.token)} answered a request for ${labelOf(request)}`,
							);
							return cached.source;
						}),
					),
					Layer.mergeAll(app.layer, store.layer),
				);
				sources.push([name, seen]);
			}
			return sources;
		});

	it.effect("two scopes of one installation mint twice, and each is then served its own token", () =>
		Effect.gen(function* () {
			for (const [name, sources] of yield* alternate()) {
				assert.deepStrictEqual(sources, ["minted", "minted", "cached"], name);
			}
		}),
	);

	it.effect("a store that ignores the scope part of the key costs a mint and never answers another scope", () =>
		Effect.gen(function* () {
			for (const [name, sources] of yield* alternate((key) => key.split(":")[0] ?? key)) {
				assert.deepStrictEqual(sources, ["minted", "minted", "minted"], name);
			}
		}),
	);

	it.effect("two scopes whose keys collide cost a mint and never answer each other", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* labellingApp();
			const store = yield* recordingStore();
			const [first, second] = COLLIDING;
			const requests = [first, second, first, first];
			const answers = yield* Effect.provide(
				Effect.forEach(requests, (request) => GitHubApp.cachedToken(request)),
				Layer.mergeAll(app.layer, store.layer),
			);
			assert.strictEqual((yield* Ref.get(store.entries)).size, 1, "control: the two scopes have one key");
			assert.deepStrictEqual(
				answers.map((cached) => [cached.source, Redacted.value(cached.token.token)]),
				[
					["minted", `ghs_1_${labelOf(first)}`],
					["minted", `ghs_2_${labelOf(second)}`],
					["minted", `ghs_3_${labelOf(first)}`],
					["cached", `ghs_3_${labelOf(first)}`],
				],
			);
		}),
	);

	/** A request the caller can still change. It is assignable to the readonly type, so nothing warns. */
	interface MutableRequest {
		appId: string;
		privateKey: Redacted.Redacted<string>;
		installationId: number;
		permissions?: Record<string, TokenPermissions.PermissionLevel> | undefined;
		repositories?: Array<string> | undefined;
	}
	const mutable = (): MutableRequest => ({
		...REQUEST,
		permissions: { contents: "read" },
		repositories: ["a"],
	});
	const CHANGES: ReadonlyArray<readonly [string, (request: MutableRequest) => void]> = [
		["a changed level", (request) => Object.assign(request.permissions ?? {}, { contents: "write" })],
		["cleared permissions", (request) => Object.assign(request, { permissions: undefined })],
		["a pushed repository", (request) => request.repositories?.push("b")],
		["another installation", (request) => Object.assign(request, { installationId: 7 })],
	];

	it.effect("a request changed during the store read mints, stores and joins what was asked for at the start", () =>
		Effect.gen(function* () {
			for (const [name, change] of CHANGES) {
				yield* TestClock.setTime(NOW_MILLIS);
				const app = yield* labellingApp();
				const store = yield* recordingStore();
				const request = mutable();
				const changedOnHit = mutable();
				const reads = yield* Ref.make(0);
				// The first and the third read, a miss and a hit, change the request before they answer.
				const changing = Layer.effect(
					InstallationTokenStore.InstallationTokenStore,
					Effect.map(Effect.service(InstallationTokenStore.InstallationTokenStore), (base) => ({
						...base,
						get: (key: string) =>
							Effect.gen(function* () {
								const read = yield* Ref.getAndUpdate(reads, (n) => n + 1);
								if (read === 0) change(request);
								if (read === 2) change(changedOnHit);
								return yield* base.get(key);
							}),
					})),
				).pipe(Layer.provide(store.layer));
				const answers = yield* Effect.provide(
					Effect.forEach([request, mutable(), changedOnHit], (asked) => GitHubApp.cachedToken(asked)),
					Layer.mergeAll(app.layer, changing),
				);
				for (const changed of [request, changedOnHit]) {
					assert.notStrictEqual(JSON.stringify(changed), JSON.stringify(mutable()), `control: ${name} was made`);
				}
				const expected = `ghs_1_${labelOf(mutable())}`;
				assert.deepStrictEqual(
					answers.map((cached) => [cached.source, cached.token.installationId, Redacted.value(cached.token.token)]),
					[
						["minted", 42, expected],
						["cached", 42, expected],
						["cached", 42, expected],
					],
					name,
				);
			}
		}),
	);

	it.effect("one effect run twice asks each time for what the request holds when that run starts", () =>
		Effect.gen(function* () {
			for (const [name, change] of CHANGES) {
				yield* TestClock.setTime(NOW_MILLIS);
				const app = yield* labellingApp();
				const store = yield* recordingStore();
				const request = mutable();
				const run = GitHubApp.cachedToken(request);
				const layers = Layer.mergeAll(app.layer, store.layer);
				const first = yield* Effect.provide(run, layers);
				change(request);
				const second = yield* Effect.provide(run, layers);
				assert.strictEqual(Redacted.value(first.token.token), `ghs_1_${labelOf(mutable())}`, name);
				assert.strictEqual(second.source, "minted", name);
				assert.strictEqual(Redacted.value(second.token.token), `ghs_2_${labelOf(request)}`, name);
				assert.strictEqual(second.token.installationId, request.installationId, name);
				const keys = (yield* Ref.get(store.writes)).map((write) => write.key.split(":")[0]);
				assert.deepStrictEqual(keys, ["42", String(request.installationId)], name);
			}
		}),
	);

	it.effect("order, duplicates and the case of a repository name do not make another scope", () =>
		Effect.gen(function* () {
			const same: ReadonlyArray<readonly [GitHubApp.CachedTokenRequest, GitHubApp.CachedTokenRequest]> = [
				[
					{ ...REQUEST, permissions: { contents: "read", issues: "write" } },
					{ ...REQUEST, permissions: { issues: "write", contents: "read" } },
				],
				[
					{ ...REQUEST, repositories: ["widgets", "Gadgets"] },
					{ ...REQUEST, repositories: ["gadgets", "WIDGETS", "gadgets"] },
				],
				[
					{ ...REQUEST, repositoryIds: [9, 10] },
					{ ...REQUEST, repositoryIds: [10, 9, 10] },
				],
				[REQUEST, { ...REQUEST, permissions: undefined, repositories: undefined, repositoryIds: undefined }],
			];
			for (const [first, second] of same) {
				yield* TestClock.setTime(NOW_MILLIS);
				const app = yield* labellingApp();
				const store = yield* recordingStore();
				const both = yield* Effect.provide(
					Effect.all([GitHubApp.cachedToken(first), GitHubApp.cachedToken(second)]),
					Layer.mergeAll(app.layer, store.layer),
				);
				assert.deepStrictEqual(
					both.map((cached) => cached.source),
					["minted", "cached"],
					labelOf(second),
				);
				assert.strictEqual((yield* Ref.get(store.entries)).size, 1, labelOf(second));
			}
		}),
	);

	it.effect("an entry under the plain id, holding a bare InstallationToken, answers an unscoped request alone", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const stored = JSON.stringify({
				token: "ghs_stored",
				expiresAt: new Date(NOW_MILLIS + 3_600_000).toISOString(),
				installationId: 42,
				permissions: { contents: "read" },
			});
			const app = yield* labellingApp();
			// The whole store answers with that entry, so the scoped request is refused it by its value, not its key.
			const store = yield* recordingStore(new Map([["42", stored]]), () => "42");
			const layers = Layer.mergeAll(app.layer, store.layer);
			const unscoped = yield* Effect.provide(GitHubApp.cachedToken(REQUEST), layers);
			assert.strictEqual(unscoped.source, "cached");
			assert.strictEqual(Redacted.value(unscoped.token.token), "ghs_stored");
			const scoped = yield* Effect.provide(GitHubApp.cachedToken(READ), layers);
			assert.strictEqual(scoped.source, "minted");
		}),
	);

	it.effect("an unscoped request writes a bare InstallationToken under the plain id", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* labellingApp();
			const store = yield* recordingStore();
			const cached = yield* Effect.provide(GitHubApp.cachedToken(REQUEST), Layer.mergeAll(app.layer, store.layer));
			const entries = [...(yield* Ref.get(store.entries))];
			const encoded = yield* Schema.encodeUnknownEffect(Schema.fromJsonString(GitHubApp.InstallationToken))(
				cached.token,
			);
			assert.deepStrictEqual(entries, [["42", encoded]]);
		}),
	);

	it.effect("every key of an installation is its id, alone or before a colon, so a store can delete them all", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* labellingApp();
			const store = yield* recordingStore();
			const scopes: ReadonlyArray<Partial<GitHubApp.TokenRequest>> = [
				{},
				{ permissions: { contents: "read" } },
				{ repositories: ["a:b"] },
				{ repositoryIds: [421] },
				{ permissions: { issues: "write" }, repositories: ["widgets"] },
			];
			// The digits of the second id begin with those of the first.
			const requests = [42, 421].flatMap((installationId) =>
				scopes.map((scope): GitHubApp.CachedTokenRequest => ({ ...REQUEST, ...scope, installationId })),
			);
			yield* Effect.provide(
				Effect.forEach(requests, (request) => GitHubApp.cachedToken(request)),
				Layer.mergeAll(app.layer, store.layer),
			);
			const written = (yield* Ref.get(store.writes)).map(({ key }) => key);
			assert.strictEqual(new Set(written).size, requests.length, "control: one key for each request");
			const keysOf = (id: string) => written.filter((key) => key === id || key.startsWith(`${id}:`));
			assert.deepStrictEqual(keysOf("42"), written.slice(0, scopes.length));
			assert.deepStrictEqual(keysOf("421"), written.slice(scopes.length));
			assert.deepStrictEqual([written[0], written[scopes.length]], ["42", "421"]);
		}),
	);

	it.effect("500 repositories give a short key that names none of them", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* labellingApp();
			const store = yield* recordingStore();
			const repositories = Array.from({ length: 500 }, (_, n) => `repository-with-quite-a-long-name-${n}`);
			yield* Effect.provide(GitHubApp.cachedToken({ ...READ, repositories }), Layer.mergeAll(app.layer, store.layer));
			const key = (yield* Ref.get(store.writes))[0]?.key ?? "";
			assert.isBelow(key.length, 128);
			assert.match(key, /^42:[0-9a-f]+$/);
		}),
	);

	it.effect("short names that differ by two characters have keys of their own", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* labellingApp();
			const store = yield* recordingStore();
			// These pairs share one 32-bit djb2 hash, so a digest of that alone would mint for each in turn.
			const names = ["widget-rc", "widget-0a", "widget-ra", "widget-0c"];
			yield* Effect.provide(
				Effect.forEach(names, (name) => GitHubApp.cachedToken({ ...REQUEST, repositories: [name] })),
				Layer.mergeAll(app.layer, store.layer),
			);
			assert.strictEqual((yield* Ref.get(store.entries)).size, names.length);
		}),
	);

	it.effect("a refused scope reads no store and mints nothing", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* labellingApp();
			const reads = yield* Ref.make(0);
			const store = InstallationTokenStore.layerTest({
				get: () =>
					Effect.as(
						Ref.update(reads, (n) => n + 1),
						Option.none<string>(),
					),
			});
			const error = yield* Effect.flip(
				Effect.provide(GitHubApp.cachedToken({ ...REQUEST, repositories: [] }), Layer.mergeAll(app.layer, store)),
			);
			assert.strictEqual(error.kind, "token");
			assert.strictEqual(yield* Ref.get(reads), 0);
			assert.lengthOf(yield* Ref.get(app.requests), 0);
		}),
	);
});

/** A store whose `get` always misses and whose `set` is a no-op, counting both. */
const coldStore = () =>
	Effect.gen(function* () {
		const gets = yield* Ref.make(0);
		const sets = yield* Ref.make(0);
		const layer = Layer.succeed(InstallationTokenStore.InstallationTokenStore, {
			get: () =>
				Effect.as(
					Ref.update(gets, (n) => n + 1),
					Option.none<string>(),
				),
			set: () => Ref.update(sets, (n) => n + 1),
		});
		return { gets, sets, layer };
	});

/**
 * A GitHubApp double whose `token` counts its calls, opens `entered` on the
 * first, then holds every call at `gate` and answers with `outcome` once it
 * opens.
 */
const gatedApp = (outcome: Effect.Effect<GitHubApp.InstallationToken, GitHubApp.GitHubAppError>) =>
	Effect.gen(function* () {
		const minted = yield* Ref.make(0);
		const entered = yield* Latch.make(false);
		const gate = yield* Latch.make(false);
		const layer = GitHubApp.layerTest({
			token: () =>
				Effect.gen(function* () {
					yield* Ref.update(minted, (n) => n + 1);
					yield* Latch.open(entered);
					yield* gate.await;
					return yield* outcome;
				}),
		});
		return { minted, entered, gate, layer };
	});

const freshToken = (text: string, installationId = REQUEST.installationId) =>
	Effect.map(DateTime.now, (now) =>
		GitHubApp.InstallationToken.make({
			token: Redacted.make(text),
			expiresAt: DateTime.addDuration(now, Duration.minutes(60)),
			installationId,
			permissions: { contents: "read" },
		}),
	);

/** Yield to the scheduler until `condition` holds, or fail after `limit` yields. */
const yieldUntil = (condition: Effect.Effect<boolean>, limit = 100) =>
	Effect.gen(function* () {
		for (let i = 0; i < limit; i++) {
			if (yield* condition) return;
			yield* Effect.yieldNow;
		}
		assert.fail(`condition did not hold within ${limit} yields`);
	});

layer(CryptoLive, { buildPerTest: true })("GitHubApp.cachedToken single-flight", (it) => {
	const N = 4;

	it.effect("collapses N overlapping misses for one installation into one mint", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* gatedApp(freshToken("ghs_1"));
			const store = yield* coldStore();
			const layers = Layer.mergeAll(app.layer, store.layer);
			const fiber = yield* Effect.forkChild(
				Effect.provide(
					Effect.all(
						Array.from({ length: N }, () => GitHubApp.cachedToken(REQUEST)),
						{ concurrency: "unbounded" },
					),
					layers,
				),
			);
			// Overlap, proven: every caller has read the store and missed while the
			// leader's mint is still held at the gate.
			yield* app.entered.await;
			yield* yieldUntil(Effect.map(Ref.get(store.gets), (n) => n === N));
			assert.strictEqual(yield* Ref.get(app.minted), 1, "one mint entered while all N calls were pending");
			yield* Latch.open(app.gate);
			const results = yield* Fiber.join(fiber);
			assert.lengthOf(results, N);
			assert.strictEqual(yield* Ref.get(app.minted), 1, "the gate opened one mint, not N");
			assert.deepStrictEqual(results.map((result) => result.source).sort(), ["joined", "joined", "joined", "minted"]);
			for (const result of results) assert.strictEqual(Redacted.value(result.token.token), "ghs_1");
			assert.strictEqual(yield* Ref.get(store.sets), 1, "one write for one mint");
		}),
	);

	it.effect("fails every waiter with the leader's error and releases the key for the next call", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const failure = new GitHubApp.GitHubAppError({ kind: "token", reason: "GitHub said no" });
			const app = yield* gatedApp(Effect.fail(failure));
			const store = yield* coldStore();
			const layers = Layer.mergeAll(app.layer, store.layer);
			const fiber = yield* Effect.forkChild(
				Effect.all(
					Array.from({ length: N }, () => Effect.flip(Effect.provide(GitHubApp.cachedToken(REQUEST), layers))),
					{ concurrency: "unbounded" },
				),
			);
			yield* app.entered.await;
			yield* yieldUntil(Effect.map(Ref.get(store.gets), (n) => n === N));
			yield* Latch.open(app.gate);
			const errors = yield* Fiber.join(fiber);
			assert.lengthOf(errors, N);
			for (const error of errors) {
				assert.strictEqual(error, failure, "every waiter sees the leader's error, the same value");
			}
			assert.strictEqual(yield* Ref.get(app.minted), 1);
			// The key was released: a later call mints again (and fails again, the
			// double is scripted to), rather than joining a settled flight.
			const again = yield* Effect.flip(Effect.provide(GitHubApp.cachedToken(REQUEST), layers));
			assert.strictEqual(again, failure);
			assert.strictEqual(yield* Ref.get(app.minted), 2, "the second round minted");
			assert.strictEqual(yield* Ref.get(store.sets), 0, "a failed mint writes nothing");
		}),
	);

	it.effect("keeps flights per installation: two installations mint twice", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const minted = yield* Ref.make(0);
			const gate = yield* Latch.make(false);
			const app = GitHubApp.layerTest({
				token: (request) =>
					Effect.gen(function* () {
						yield* Ref.update(minted, (n) => n + 1);
						yield* gate.await;
						return yield* freshToken(`ghs_${request.installationId}`, request.installationId);
					}),
			});
			const store = yield* coldStore();
			const layers = Layer.mergeAll(app, store.layer);
			const requests = [REQUEST, REQUEST, { ...REQUEST, installationId: 43 }, { ...REQUEST, installationId: 43 }];
			const fiber = yield* Effect.forkChild(
				Effect.provide(
					Effect.all(
						requests.map((request) => GitHubApp.cachedToken(request)),
						{ concurrency: "unbounded" },
					),
					layers,
				),
			);
			yield* yieldUntil(Effect.map(Ref.get(store.gets), (n) => n === requests.length));
			// Both flights are forked detached, so they enter a tick after the misses.
			yield* yieldUntil(Effect.map(Ref.get(minted), (n) => n === 2));
			assert.strictEqual(yield* Ref.get(minted), 2, "one flight per installation while all four are pending");
			yield* Latch.open(gate);
			const results = yield* Fiber.join(fiber);
			assert.deepStrictEqual(
				results.map((result) => [result.token.installationId, result.source]),
				[
					[42, "minted"],
					[42, "joined"],
					[43, "minted"],
					[43, "joined"],
				],
			);
			assert.strictEqual(Redacted.value(results[1]?.token.token ?? Redacted.make("")), "ghs_42");
			assert.strictEqual(Redacted.value(results[3]?.token.token ?? Redacted.make("")), "ghs_43");
		}),
	);

	it.effect("joins one scope of an installation and keeps another scope's flight apart", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const minted = yield* Ref.make(0);
			const gate = yield* Latch.make(false);
			const app = GitHubApp.layerTest({
				token: (request) =>
					Effect.gen(function* () {
						yield* Ref.update(minted, (n) => n + 1);
						yield* gate.await;
						return yield* freshToken(`ghs_${labelOf(request)}`);
					}),
			});
			const store = yield* coldStore();
			const requests: ReadonlyArray<GitHubApp.CachedTokenRequest> = [
				{ ...READ, repositories: ["Widgets", "gadgets"] },
				{ ...READ, repositories: ["gadgets", "widgets"] },
				{ ...WRITE, repositories: ["gadgets", "widgets"] },
				REQUEST,
				REQUEST,
				...COLLIDING,
			];
			const fiber = yield* Effect.forkChild(
				Effect.provide(
					Effect.all(
						requests.map((request) => GitHubApp.cachedToken(request)),
						{ concurrency: "unbounded" },
					),
					Layer.mergeAll(app, store.layer),
				),
			);
			yield* yieldUntil(Effect.map(Ref.get(store.gets), (n) => n === requests.length));
			yield* yieldUntil(Effect.map(Ref.get(minted), (n) => n === 5));
			yield* Latch.open(gate);
			const results = yield* Fiber.join(fiber);
			assert.strictEqual(yield* Ref.get(minted), 5, "one mint per scope");
			assert.deepStrictEqual(
				results.map((result) => [result.source, Redacted.value(result.token.token)]),
				[
					["minted", `ghs_${labelOf({ ...READ, repositories: ["Widgets", "gadgets"] })}`],
					["joined", `ghs_${labelOf({ ...READ, repositories: ["Widgets", "gadgets"] })}`],
					["minted", `ghs_${labelOf({ ...WRITE, repositories: ["gadgets", "widgets"] })}`],
					["minted", `ghs_${labelOf(REQUEST)}`],
					["joined", `ghs_${labelOf(REQUEST)}`],
					["minted", `ghs_${labelOf(COLLIDING[0])}`],
					["minted", `ghs_${labelOf(COLLIDING[1])}`],
				],
			);
		}),
	);

	it.effect("reads the installation once, so a getter that changes its answer mixes no two installations", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const gate = yield* Latch.make(false);
			const app = GitHubApp.layerTest({
				token: ({ installationId = 0 }) =>
					Effect.andThen(gate.await, freshToken(`ghs_${installationId}`, installationId)),
			});
			const store = yield* coldStore();
			let answers = 0;
			const shifting: GitHubApp.CachedTokenRequest = {
				appId: REQUEST.appId,
				privateKey: REQUEST.privateKey,
				get installationId() {
					answers += 1;
					return answers === 1 ? 42 : 7;
				},
			};
			const fiber = yield* Effect.forkChild(
				Effect.provide(
					Effect.all([GitHubApp.cachedToken(shifting), GitHubApp.cachedToken(REQUEST)], { concurrency: "unbounded" }),
					Layer.mergeAll(app, store.layer),
				),
			);
			yield* yieldUntil(Effect.map(Ref.get(store.gets), (n) => n === 2));
			yield* Latch.open(gate);
			assert.deepStrictEqual(
				(yield* Fiber.join(fiber)).map((cached) => [cached.source, Redacted.value(cached.token.token)]),
				[
					["minted", "ghs_42"],
					["joined", "ghs_42"],
				],
			);
		}),
	);

	it.effect("refuses an installation id that is missing or malformed, so two owners never share a flight", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const minted = yield* Ref.make(0);
			const app = GitHubApp.layerTest({
				token: ({ owner }) =>
					Effect.andThen(
						Ref.update(minted, (n) => n + 1),
						freshToken(`ghs_${owner}`),
					),
			});
			const store = yield* coldStore();
			const { installationId: _, ...credentials } = REQUEST;
			// The type requires the id, so these come from an untyped caller.
			const requests = [
				{ ...credentials, owner: "a" },
				{ ...credentials, owner: "b" },
				...[null, "42", 0, -1, 1.5, Number.NaN, 2 ** 53].map((installationId) => ({ ...credentials, installationId })),
			] as ReadonlyArray<unknown> as ReadonlyArray<GitHubApp.CachedTokenRequest>;
			const outcomes = yield* Effect.provide(
				Effect.forEach(requests, (request) => Effect.result(GitHubApp.cachedToken(request)), {
					concurrency: "unbounded",
				}),
				Layer.mergeAll(app, store.layer),
			);
			for (const [index, outcome] of outcomes.entries()) {
				const name = `request ${index}`;
				if (Result.isSuccess(outcome)) return assert.fail(`${name} got ${Redacted.value(outcome.success.token.token)}`);
				assert.strictEqual(outcome.failure._tag, "GitHubAppError", name);
				assert.strictEqual(outcome.failure.kind, "token", name);
				assert.include(outcome.failure.reason, "installationId", name);
			}
			assert.strictEqual(yield* Ref.get(store.gets), 0, "the store is not read");
			assert.strictEqual(yield* Ref.get(minted), 0);
		}),
	);

	it.effect("interrupting the leader does not strand the waiters: the mint completes for them", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* gatedApp(freshToken("ghs_1"));
			const store = yield* coldStore();
			const layers = Layer.mergeAll(app.layer, store.layer);
			const leader = yield* Effect.forkChild(Effect.provide(GitHubApp.cachedToken(REQUEST), layers));
			yield* app.entered.await;
			const waiters = yield* Effect.forkChild(
				Effect.all(
					Array.from({ length: N - 1 }, () => Effect.provide(GitHubApp.cachedToken(REQUEST), layers)),
					{ concurrency: "unbounded" },
				),
			);
			yield* yieldUntil(Effect.map(Ref.get(store.gets), (n) => n === N));
			yield* Fiber.interrupt(leader);
			const leaderExit = yield* Fiber.await(leader);
			assert.isTrue(
				Exit.isFailure(leaderExit) && Cause.hasInterruptsOnly(leaderExit.cause),
				"the leader is interrupted",
			);
			yield* Latch.open(app.gate);
			const results = yield* Fiber.join(waiters);
			assert.lengthOf(results, N - 1);
			for (const result of results) {
				assert.strictEqual(result.source, "joined");
				assert.strictEqual(Redacted.value(result.token.token), "ghs_1");
			}
			assert.strictEqual(yield* Ref.get(app.minted), 1, "the waiters did not have to re-mint");
			assert.strictEqual(yield* Ref.get(store.sets), 1, "the detached mint still wrote the store");
		}),
	);

	it.effect("a leader interrupted as its store miss resolves leaves no key behind: the next miss still mints", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const app = yield* gatedApp(freshToken("ghs_1"));
			// A store whose miss interrupts the leader on the way back, so the interrupt is
			// pending exactly when the leader would register its key and fork the mint.
			const leaderRef = yield* Ref.make(Option.none<Fiber.Fiber<unknown, unknown>>());
			const gets = yield* Ref.make(0);
			const store = Layer.succeed(InstallationTokenStore.InstallationTokenStore, {
				get: () =>
					Effect.gen(function* () {
						const n = yield* Ref.updateAndGet(gets, (count) => count + 1);
						if (n === 1) {
							const leader = yield* Ref.get(leaderRef);
							if (Option.isSome(leader)) yield* Effect.forkDetach(Fiber.interrupt(leader.value));
						}
						return Option.none<string>();
					}),
				set: () => Effect.void,
			});
			const layers = Layer.mergeAll(app.layer, store);
			const leader = yield* Effect.forkChild(Effect.provide(GitHubApp.cachedToken(REQUEST), layers));
			yield* Ref.set(leaderRef, Option.some(leader));
			const leaderExit = yield* Fiber.await(leader);
			assert.isTrue(
				Exit.isFailure(leaderExit) && Cause.hasInterruptsOnly(leaderExit.cause),
				"the leader is interrupted",
			);
			// Whether the leader died before or after registering, nothing may be left
			// in flight without a mint behind it: a fresh miss must complete. The runtime
			// processes this interrupt before the generator resumes, so the set-then-fork
			// gap itself is not reached here; the gap is closed by the uninterruptible
			// step in makeCachedToken, and this pins the invariant that step protects.
			yield* Latch.open(app.gate);
			const next = yield* Effect.provide(GitHubApp.cachedToken(REQUEST), layers).pipe(
				Effect.timeoutOption(Duration.seconds(5)),
			);
			assert.isTrue(Option.isSome(next), "the next miss hung on a stranded key");
			if (Option.isSome(next)) assert.strictEqual(Redacted.value(next.value.token.token), "ghs_1");
			assert.isAtLeast(yield* Ref.get(app.minted), 1);
		}),
	);

	it.effect("a stubbed cachedToken on the double is honoured", () =>
		Effect.gen(function* () {
			const token = yield* freshToken("ghs_stub");
			const result = yield* Effect.provide(
				GitHubApp.cachedToken(REQUEST),
				Layer.mergeAll(
					GitHubApp.layerTest({ cachedToken: () => Effect.succeed({ token, source: "cached" }) }),
					InstallationTokenStore.layerTest(),
				),
			);
			assert.strictEqual(result.source, "cached");
			assert.strictEqual(Redacted.value(result.token.token), "ghs_stub");
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("GitHubApp.layerCachedClient", (it) => {
	const { privateKey } = generateKeyPairSync("rsa", {
		modulusLength: 2048,
		privateKeyEncoding: { type: "pkcs8", format: "pem" },
		publicKeyEncoding: { type: "spki", format: "pem" },
	});

	it.effect("authenticates with the cached token and never revokes it, even on release", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			const script = scriptedFetch([
				{
					status: 201,
					body: { token: "ghs_cached", expires_at: "2099-01-01T00:00:00Z", permissions: { contents: "read" } },
				},
				{ status: 200, body: { default_branch: "main" } },
				{ status: 200, body: { default_branch: "main" } },
			]);
			const request = { appId: "Iv1.cache", privateKey: Redacted.make(privateKey), installationId: 42 };
			const options = { retry: RetryPolicy.none };
			const http = fetchClient(script.fetch);
			const appLayer = GitHubApp.layerWith(options);
			// The application's client, provided once at the edge for the mint and both request scopes.
			const shared = Layer.mergeAll(appLayer, InstallationTokenStore.layerMemory).pipe(Layer.provideMerge(http));
			const call = Effect.flatMap(GitHubClient.GitHubClient, (client) =>
				client.request("GET /repos/{owner}/{repo}", { owner: "o", repo: "r" }),
			);
			yield* Effect.provide(
				Effect.gen(function* () {
					// Two request scopes over one store: the second reuses the token.
					yield* Effect.provide(call, GitHubApp.layerCachedClient(request, options));
					yield* Effect.provide(call, GitHubApp.layerCachedClient(request, options));
				}),
				shared,
			);
			assert.strictEqual(script.count(), 3, "one mint, two requests, and no revoke");
			assert.include(script.calls[0]?.url ?? "", "/app/installations/42/access_tokens");
			for (const call of script.calls.slice(1)) {
				assert.strictEqual(call.headers.authorization, "token ghs_cached");
				assert.notStrictEqual(call.method, "DELETE");
			}
		}),
	);
});

layer(CryptoLive, { buildPerTest: true })("InstallationTokenStore.layerMemory", (it) => {
	it.effect("expires an entry once its TTL passes on Clock", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			yield* Effect.provide(
				Effect.gen(function* () {
					const store = yield* InstallationTokenStore.InstallationTokenStore;
					yield* store.set("1", "encoded", Duration.minutes(1));
					assert.deepStrictEqual(yield* store.get("1"), Option.some("encoded"));
					assert.isTrue(Option.isNone(yield* store.get("2")), "one entry per key");
					yield* TestClock.adjust(Duration.minutes(1));
					assert.isTrue(Option.isNone(yield* store.get("1")), "gone at its TTL");
				}),
				InstallationTokenStore.layerMemory,
			);
		}),
	);

	it.effect("a write drops the entries that have expired, so tokens of scopes no longer asked for do not pile up", () =>
		Effect.gen(function* () {
			yield* TestClock.setTime(NOW_MILLIS);
			yield* Effect.provide(
				Effect.gen(function* () {
					const store = yield* InstallationTokenStore.InstallationTokenStore;
					yield* store.set("1:old", "expired", Duration.minutes(1));
					yield* store.set("1:live", "live", Duration.minutes(10));
					yield* TestClock.adjust(Duration.minutes(2));
					yield* store.set("1:new", "new", Duration.minutes(1));
					// An expired entry reads as a miss whether or not it is still held, so step the clock back to see it.
					yield* TestClock.setTime(NOW_MILLIS);
					assert.isTrue(Option.isNone(yield* store.get("1:old")), "the expired entry is gone");
					assert.deepStrictEqual(yield* store.get("1:live"), Option.some("live"), "control: a live one is kept");
				}),
				InstallationTokenStore.layerMemory,
			);
		}),
	);
});
