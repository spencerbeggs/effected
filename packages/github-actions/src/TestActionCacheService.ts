import { Effect, Layer } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

/** The origin {@link TestActionCacheServiceShape.httpClient} answers on. */
const ORIGIN = "https://results.actions.test";

/** The runtime token the double accepts as the Twirp bearer. */
const RUNTIME_TOKEN = "test-actions-runtime-token";

/** The Twirp service path the cache RPCs live under. */
const SERVICE = "/twirp/github.actions.results.api.v1.CacheService/";

/** The path prefix of the signed blob urls the double hands out. */
const BLOB = "/blob/";

/** The query value every signed url carries, and the one a blob request must present. */
const SIGNATURE = "test-signature";

/**
 * The two variables the runner publishes to a `uses:` step for its cache, as
 * {@link TestActionCacheServiceShape.env} and
 * {@link TestActionCacheServiceShape.envFor} return them.
 *
 * @public
 */
// biome-ignore lint/style/useConsistentTypeDefinitions: a type alias stays assignable to Readonly<Record<string, string>>, which ActionEnvironment.layerFrom and a child process env take; an interface has no index signature
export type TestActionCacheServiceEnv = {
	/** The results service's base url. */
	readonly ACTIONS_RESULTS_URL: string;
	/** The bearer the cache RPCs must carry. */
	readonly ACTIONS_RUNTIME_TOKEN: string;
};

/**
 * One cache entry the double holds, as {@link TestActionCacheServiceShape.entries}
 * reports it.
 *
 * @public
 */
export interface TestActionCacheServiceEntry {
	/** The key it was reserved under. */
	readonly key: string;
	/** The version it was reserved under: `ActionCache` derives it from the path list. */
	readonly version: string;
	/** Whether the upload was finalized. Only a finalized entry is found by a lookup. */
	readonly finalized: boolean;
	/** The archive's size in bytes, `0` before any upload. */
	readonly size: number;
}

/**
 * An in-memory Actions cache service: what {@link TestActionCacheService.make}
 * returns.
 *
 * @public
 */
export interface TestActionCacheServiceShape {
	/**
	 * `ACTIONS_RESULTS_URL` and `ACTIONS_RUNTIME_TOKEN` for the in-process
	 * {@link TestActionCacheServiceShape.httpClient}. Merge them into the
	 * environment the live `ActionCache.layer` reads.
	 */
	readonly env: TestActionCacheServiceEnv;
	/**
	 * The same two variables, pointing at `origin` instead: for a server of the
	 * test's own that mounts {@link TestActionCacheServiceShape.handle}, such
	 * as one an action's built bundle reaches from a separate process.
	 */
	readonly envFor: (origin: string | URL) => TestActionCacheServiceEnv;
	/**
	 * An `HttpClient` serving the cache service and its blob urls on the
	 * origin {@link TestActionCacheServiceShape.env} names, and 404 for any
	 * other origin. Provide it to the live `ActionCache.layer`, which sends
	 * both the RPCs and the archive through its `HttpClient`.
	 */
	readonly httpClient: Layer.Layer<HttpClient.HttpClient>;
	/**
	 * The service as a web-standard handler, for a test that serves it from a
	 * real server. It answers as {@link TestActionCacheServiceShape.httpClient}
	 * does, and builds its signed urls on the origin the request arrived on.
	 */
	readonly handle: (request: Request) => Effect.Effect<Response>;
	/** A snapshot of every entry, in reservation order. */
	readonly entries: () => ReadonlyArray<TestActionCacheServiceEntry>;
	/** A snapshot of every RPC method called with the right bearer, in arrival order. */
	readonly calls: () => ReadonlyArray<string>;
	/**
	 * Answer the next `count` lookups as a miss whatever the double holds: the
	 * shape of another job saving the key between this job's restore and its
	 * save, which then answers `"exists"`.
	 */
	readonly missNextLookups: (count: number) => void;
}

interface StoredEntry {
	readonly id: number;
	readonly key: string;
	readonly version: string;
	readonly blocks: Map<string, Uint8Array>;
	data: Uint8Array | undefined;
	finalized: boolean;
}

const json = (status: number, body?: unknown): Response =>
	body === undefined
		? new Response(null, { status })
		: new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** The block ids of a `comp=blocklist` body, in order: every `<Latest>`, `<Committed>` or `<Uncommitted>` element. */
const blockIds = (xml: string): ReadonlyArray<string> =>
	Array.from(xml.matchAll(/<(?:Latest|Committed|Uncommitted)>([^<]*)<\/(?:Latest|Committed|Uncommitted)>/g), (match) =>
		String(match[1]),
	);

const concat = (parts: ReadonlyArray<Uint8Array>): Uint8Array => {
	const out = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
	let at = 0;
	for (const part of parts) {
		out.set(part, at);
		at += part.byteLength;
	}
	return out;
};

const make = (): Effect.Effect<TestActionCacheServiceShape> =>
	Effect.sync(() => {
		const stored: Array<StoredEntry> = [];
		const calls: Array<string> = [];
		let misses = 0;

		const lookup = (key: string, restoreKeys: ReadonlyArray<string>, version: string): StoredEntry | undefined => {
			const live = stored.filter((entry) => entry.finalized && entry.version === version);
			const exact = live.find((entry) => entry.key === key);
			if (exact !== undefined) {
				return exact;
			}
			// The primary key is a prefix too, as on the real service; then each restore key, newest entry first.
			for (const prefix of [key, ...restoreKeys]) {
				const found = live.filter((entry) => entry.key.startsWith(prefix)).at(-1);
				if (found !== undefined) {
					return found;
				}
			}
			return undefined;
		};

		const blobUrl = (origin: string, entry: StoredEntry): string => `${origin}${BLOB}${entry.id}?sig=${SIGNATURE}`;

		const rpc = (method: string, body: Record<string, unknown>, origin: string): Response => {
			const key = typeof body.key === "string" ? body.key : "";
			const version = typeof body.version === "string" ? body.version : "";
			switch (method) {
				case "CreateCacheEntry": {
					if (stored.some((entry) => entry.key === key && entry.version === version)) {
						return json(409, { code: "already_exists", msg: "cache entry already exists" });
					}
					const entry: StoredEntry = {
						id: stored.length + 1,
						key,
						version,
						blocks: new Map(),
						data: undefined,
						finalized: false,
					};
					stored.push(entry);
					return json(200, { ok: true, signedUploadUrl: blobUrl(origin, entry) });
				}
				case "FinalizeCacheEntryUpload": {
					const entry = stored.find((candidate) => candidate.key === key && candidate.version === version);
					if (entry === undefined || entry.data === undefined || entry.finalized) {
						return json(200, { ok: false });
					}
					entry.finalized = true;
					return json(200, { ok: true, entryId: String(entry.id) });
				}
				case "GetCacheEntryDownloadURL": {
					if (misses > 0) {
						misses -= 1;
						return json(200, { ok: false });
					}
					const restoreKeys = Array.isArray(body.restore_keys)
						? body.restore_keys.filter((rung): rung is string => typeof rung === "string")
						: [];
					const found = lookup(key, restoreKeys, version);
					return found === undefined
						? json(200, { ok: false })
						: json(200, { ok: true, signedDownloadUrl: blobUrl(origin, found), matchedKey: found.key });
				}
				default:
					return json(404, { code: "bad_route", msg: `no method ${method}` });
			}
		};

		const blob = (request: Request, url: URL, bytes: Uint8Array): Response => {
			const entry = stored.find((candidate) => `${BLOB}${candidate.id}` === url.pathname);
			if (entry === undefined) {
				return json(404);
			}
			if (url.searchParams.get("sig") !== SIGNATURE) {
				return json(403);
			}
			if (request.method === "GET") {
				return entry.finalized && entry.data !== undefined
					? new Response(entry.data.slice(), { status: 200, headers: { "content-type": "application/octet-stream" } })
					: json(404);
			}
			if (request.method !== "PUT" || entry.finalized) {
				return json(409);
			}
			switch (url.searchParams.get("comp")) {
				case "block": {
					const id = url.searchParams.get("blockid");
					if (id === null) {
						return json(400);
					}
					entry.blocks.set(id, bytes);
					return json(201);
				}
				case "blocklist": {
					const parts: Array<Uint8Array> = [];
					for (const id of blockIds(new TextDecoder().decode(bytes))) {
						const part = entry.blocks.get(id);
						if (part === undefined) {
							return json(400);
						}
						parts.push(part);
					}
					entry.data = concat(parts);
					return json(201);
				}
				case null:
					// A single-shot upload must say what it is, as the storage service requires.
					if (request.headers.get("x-ms-blob-type") !== "BlockBlob") {
						return json(400);
					}
					entry.data = bytes;
					return json(201);
				default:
					return json(400);
			}
		};

		const handle = (request: Request): Effect.Effect<Response> =>
			Effect.gen(function* () {
				const url = new URL(request.url);
				const bytes = new Uint8Array(yield* Effect.promise(() => request.arrayBuffer()));
				if (url.pathname.startsWith(BLOB)) {
					return blob(request, url, bytes);
				}
				if (request.method !== "POST" || !url.pathname.startsWith(SERVICE)) {
					return json(404);
				}
				if (request.headers.get("authorization") !== `Bearer ${RUNTIME_TOKEN}`) {
					return json(401, { code: "unauthenticated", msg: "bad runtime token" });
				}
				const method = url.pathname.slice(SERVICE.length);
				calls.push(method);
				let body: unknown;
				try {
					body = JSON.parse(new TextDecoder().decode(bytes));
				} catch {
					return json(400, { code: "malformed", msg: "the body is not JSON" });
				}
				if (typeof body !== "object" || body === null) {
					return json(400, { code: "malformed", msg: "the body is not a JSON object" });
				}
				return rpc(method, body as Record<string, unknown>, url.origin);
			});

		const httpClient = Layer.succeed(
			HttpClient.HttpClient,
			HttpClient.make((request, url) =>
				Effect.map(
					url.origin === ORIGIN
						? Effect.flatMap(Effect.orDie(HttpClientRequest.toWeb(request)), handle)
						: Effect.succeed(json(404)),
					(response) => HttpClientResponse.fromWeb(request, response),
				),
			),
		);

		const envFor = (origin: string | URL): TestActionCacheServiceEnv => ({
			ACTIONS_RESULTS_URL: `${new URL(origin).origin}/`,
			ACTIONS_RUNTIME_TOKEN: RUNTIME_TOKEN,
		});

		return {
			env: envFor(ORIGIN),
			envFor,
			httpClient,
			handle,
			entries: () =>
				stored.map((entry) => ({
					key: entry.key,
					version: entry.version,
					finalized: entry.finalized,
					size: entry.data?.byteLength ?? 0,
				})),
			calls: () => calls.slice(),
			missNextLookups: (count) => {
				misses = count;
			},
		};
	});

/**
 * The runner's Actions cache service, in memory: a test double under the live
 * `ActionCache.layer` that holds any number of entries for one test.
 *
 * @remarks
 * `ActionCache.layerTest` replaces the cache. This replaces the service
 * under it instead, so a test runs the real path resolution, version
 * derivation, `tar`, the Twirp RPCs and the signed-url transfer, and sees
 * the answers the real service gives: a second save of one key and version
 * answers `"exists"`, and a restore whose primary key is absent but whose
 * restore key prefix-matches an older entry is a partial hit
 * (`exact: false`, `matchedKey` that entry's key).
 *
 * It speaks the protocol as `ActionCache` reads it, not GitHub's in full:
 * `CreateCacheEntry` (`409` for a key and version already reserved),
 * `FinalizeCacheEntryUpload`, `GetCacheEntryDownloadURL` (the exact key
 * first, then the primary key and each restore key as a prefix, newest
 * entry first, always naming `matchedKey`), and the signed urls' `PUT`, as one
 * shot or as blocks and a block list, and `GET`. Only a finalized entry of
 * the same version is found. The Twirp bearer is checked (`401`), and so is
 * the blob url's signature (`403`). Nothing about the real service's limits,
 * eviction or scoping by branch is modelled.
 *
 * A free-standing export in a module of its own, apart from `ActionCache`, so
 * an action that imports the cache bundles none of it. A test whose action
 * runs as a separate process, such as a built bundle, mounts
 * {@link TestActionCacheServiceShape.handle} on a server of its own and
 * passes {@link TestActionCacheServiceShape.envFor} that server's origin to
 * the child.
 *
 * @example
 * ```ts
 * import * as NodeServices from "@effect/platform-node/NodeServices";
 * import { ActionCache, ActionEnvironment, TestActionCacheService } from "@effected/github-actions";
 * import { Effect, Layer } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const service = yield* TestActionCacheService.make();
 *   const cache = ActionCache.layer.pipe(
 *     Layer.provide(Layer.mergeAll(ActionEnvironment.layerTest(service.env), service.httpClient, NodeServices.layer)),
 *   );
 *   return yield* Effect.gen(function* () {
 *     const actions = yield* ActionCache;
 *     const first = yield* actions.save(["/tmp/store"], "store-1");
 *     const second = yield* actions.save(["/tmp/store"], "store-1");
 *     return [first, second]; // ["written", "exists"]
 *   }).pipe(Effect.provide(cache));
 * });
 * ```
 *
 * @public
 */
export class TestActionCacheService {
	private constructor() {}

	/** Make an empty cache service. */
	static readonly make: () => Effect.Effect<TestActionCacheServiceShape> = make;
}
