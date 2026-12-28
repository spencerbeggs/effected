import * as Effect from "effect/Effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import * as Layer from "effect/Layer";

/** The origin {@link TestActionCacheServiceShape.httpClient} answers on. */
const ORIGIN = "https://results.actions.test";

/**
 * The runtime token the double accepts as the Twirp bearer for the default
 * branch. A token for another ref is this, a `:` and the ref, URI-encoded.
 */
const RUNTIME_TOKEN = "test-actions-runtime-token";

/** The default branch when {@link TestActionCacheServiceOptions.defaultBranch} names none. */
const DEFAULT_BRANCH = "refs/heads/main";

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
 * What {@link TestActionCacheService.make} takes.
 *
 * @public
 */
export interface TestActionCacheServiceOptions {
	/**
	 * The repository's default branch, as a full ref. Defaults to
	 * `refs/heads/main`. Every ref reads the entries saved on it, and
	 * {@link TestActionCacheServiceShape.env} is scoped to it.
	 */
	readonly defaultBranch?: string | undefined;
}

/**
 * One cache entry the double holds, as {@link TestActionCacheServiceShape.entries}
 * reports it.
 *
 * @public
 */
export interface TestActionCacheServiceEntry {
	/** The key it was reserved under. */
	readonly key: string;
	/** The ref it was saved from: the ref of the runtime token the save carried. */
	readonly ref: string;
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
	 * {@link TestActionCacheServiceShape.httpClient}, scoped to the default
	 * branch. Merge them into the environment the live `ActionCache.layer`
	 * reads.
	 */
	readonly env: TestActionCacheServiceEnv;
	/**
	 * The same two variables with a runtime token scoped to `ref`, a full ref
	 * such as `refs/heads/feature`: a job running on that ref.
	 *
	 * @remarks
	 * A save made through it is the ref's own, and a restore through it finds
	 * the ref's own entries first and then the default branch's, as the real
	 * service scopes them. Give two live caches two of these to show that an
	 * entry saved on one ref is or is not found from another.
	 */
	readonly envAt: (ref: string) => TestActionCacheServiceEnv;
	/**
	 * The same two variables, pointing at `origin` instead: for a server of the
	 * test's own that mounts {@link TestActionCacheServiceShape.handle}, such
	 * as one an action's built bundle reaches from a separate process. The
	 * token is scoped to `ref`, the default branch when it is absent.
	 */
	readonly envFor: (origin: string | URL, ref?: string) => TestActionCacheServiceEnv;
	/** The default branch every ref also reads from, as a full ref. */
	readonly defaultBranch: string;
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
	 * Answer the next `count` lookups that would have found an entry as a miss.
	 *
	 * @remarks
	 * A lookup that finds nothing anyway does not count. A save makes one lookup
	 * before it archives. A restore makes one and, after a miss, may make a
	 * second under another version (see `ActionCacheShape.restore`).
	 *
	 * With one entry held for the key, that second lookup finds nothing and
	 * spends nothing. So `1` before a restore is another job saving the key
	 * between this job's restore and its save, which then answers `"exists"`
	 * without archiving. `2` covers the save's lookup as well: the other job had
	 * not finished by then, and the save archives its paths before the
	 * reservation answers `"exists"`.
	 *
	 * With an entry under each version, the second lookup finds one too. `1` then
	 * makes the restore a hit on that entry, not `exact`, and `2` is spent whole
	 * by the restore, a miss, so the save's lookup finds the key and nothing is
	 * archived. To miss the save's lookup whatever the restore spends, call this
	 * with `1` again between the two: each call replaces the count.
	 */
	readonly missNextLookups: (count: number) => void;
}

interface StoredEntry {
	readonly id: number;
	readonly key: string;
	readonly ref: string;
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

/** The runtime token scoped to `ref`: the bare token for the default branch, so `env` keeps its old value. */
const tokenFor = (ref: string, defaultBranch: string): string =>
	ref === defaultBranch ? RUNTIME_TOKEN : `${RUNTIME_TOKEN}:${encodeURIComponent(ref)}`;

/** The ref a bearer is scoped to, or `undefined` for a bearer the double never issued. */
const refOf = (authorization: string | null, defaultBranch: string): string | undefined => {
	const prefix = `Bearer ${RUNTIME_TOKEN}`;
	if (authorization === prefix) {
		return defaultBranch;
	}
	if (authorization?.startsWith(`${prefix}:`) !== true) {
		return undefined;
	}
	try {
		const ref = decodeURIComponent(authorization.slice(prefix.length + 1));
		return ref === "" ? undefined : ref;
	} catch {
		return undefined;
	}
};

const make = (options?: TestActionCacheServiceOptions): Effect.Effect<TestActionCacheServiceShape> =>
	Effect.sync(() => {
		const defaultBranch = options?.defaultBranch ?? DEFAULT_BRANCH;
		const stored: Array<StoredEntry> = [];
		const calls: Array<string> = [];
		let misses = 0;

		/** One scope's answer: the exact key, then the primary key and each restore key as a prefix, newest first. */
		const lookupIn = (
			live: ReadonlyArray<StoredEntry>,
			key: string,
			restoreKeys: ReadonlyArray<string>,
		): StoredEntry | undefined => {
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

		/** The caller's ref is searched whole first, then the default branch: a ref never reads a sibling's entries. */
		const lookup = (
			ref: string,
			key: string,
			restoreKeys: ReadonlyArray<string>,
			version: string,
		): StoredEntry | undefined => {
			const live = stored.filter((entry) => entry.finalized && entry.version === version);
			const scopes = ref === defaultBranch ? [ref] : [ref, defaultBranch];
			for (const scope of scopes) {
				const found = lookupIn(
					live.filter((entry) => entry.ref === scope),
					key,
					restoreKeys,
				);
				if (found !== undefined) {
					return found;
				}
			}
			return undefined;
		};

		const blobUrl = (origin: string, entry: StoredEntry): string => `${origin}${BLOB}${entry.id}?sig=${SIGNATURE}`;

		const rpc = (method: string, body: Record<string, unknown>, origin: string, ref: string): Response => {
			const key = typeof body.key === "string" ? body.key : "";
			const version = typeof body.version === "string" ? body.version : "";
			/** The caller's own entry of this key and version: each ref holds its own. */
			const own = (entry: StoredEntry): boolean => entry.key === key && entry.version === version && entry.ref === ref;
			switch (method) {
				case "CreateCacheEntry": {
					if (stored.some(own)) {
						return json(409, { code: "already_exists", msg: "cache entry already exists" });
					}
					const entry: StoredEntry = {
						id: stored.length + 1,
						key,
						ref,
						version,
						blocks: new Map(),
						data: undefined,
						finalized: false,
					};
					stored.push(entry);
					return json(200, { ok: true, signedUploadUrl: blobUrl(origin, entry) });
				}
				case "FinalizeCacheEntryUpload": {
					const entry = stored.find(own);
					if (entry === undefined || entry.data === undefined || entry.finalized) {
						return json(200, { ok: false });
					}
					entry.finalized = true;
					return json(200, { ok: true, entryId: String(entry.id) });
				}
				case "GetCacheEntryDownloadURL": {
					const restoreKeys = Array.isArray(body.restore_keys)
						? body.restore_keys.filter((rung): rung is string => typeof rung === "string")
						: [];
					const found = lookup(ref, key, restoreKeys, version);
					// Only a lookup that would have hit spends a forced miss: a restore that misses may ask again under
					// another version, and that second request must not use up the one meant for the save.
					const forced = found !== undefined && misses > 0;
					if (forced) {
						misses -= 1;
					}
					return found === undefined || forced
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
				const ref = refOf(request.headers.get("authorization"), defaultBranch);
				if (ref === undefined) {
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
				return rpc(method, body as Record<string, unknown>, url.origin, ref);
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

		const envFor = (origin: string | URL, ref: string = defaultBranch): TestActionCacheServiceEnv => ({
			ACTIONS_RESULTS_URL: `${new URL(origin).origin}/`,
			ACTIONS_RUNTIME_TOKEN: tokenFor(ref, defaultBranch),
		});

		return {
			env: envFor(ORIGIN),
			envAt: (ref) => envFor(ORIGIN, ref),
			envFor,
			defaultBranch,
			httpClient,
			handle,
			entries: () =>
				stored.map((entry) => ({
					key: entry.key,
					ref: entry.ref,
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
 * the blob url's signature (`403`).
 *
 * The live cache runs `tar` in the workspace, so name one that exists:
 * `ActionEnvironment.layerTest` answers `/workspace` unless `GITHUB_WORKSPACE`
 * is given, and a `tar` with no such directory fails `archiveFailed`.
 *
 * **Entries are scoped by ref**, as the real service scopes them by the
 * runtime token: {@link TestActionCacheServiceShape.envAt} gives a job on a
 * ref its own token. A save belongs to the ref that made it, so two refs may
 * each hold the same key. A restore searches the caller's ref first, by the
 * whole order above, and then the default branch's entries, and never a
 * sibling ref's. {@link TestActionCacheServiceShape.env} is the default
 * branch. A pull request's base branch, which the real service also reads,
 * the service's limits and its eviction are not modelled.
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
 *   const env = ActionEnvironment.layerTest({ ...service.env, GITHUB_WORKSPACE: "/tmp" });
 *   const cache = ActionCache.layer.pipe(
 *     Layer.provide(Layer.mergeAll(env, service.httpClient, NodeServices.layer)),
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

	/** Make an empty cache service, with `refs/heads/main` as the default branch unless `options` names another. */
	static readonly make: (options?: TestActionCacheServiceOptions) => Effect.Effect<TestActionCacheServiceShape> = make;
}
