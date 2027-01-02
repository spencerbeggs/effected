import * as GlobPattern from "@effected/glob/GlobPattern";
import * as GlobSet from "@effected/glob/GlobSet";
import * as SpanVeil from "@effected/telemetry/SpanVeil";
import * as PosixPath from "@effected/walker/PosixPath";
import * as Context from "effect/Context";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import { HttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import * as Schema from "effect/Schema";
import { ActionEnvironment } from "./ActionEnvironment.js";
import type { BlobTransferError, FileBlobTransfer } from "./BlobTransfer.js";
import type { CacheKey } from "./CacheKey.js";
import { misconfiguredDetail, resultsBackend } from "./internal/actionsResults.js";
import { FORCE_KILL_AFTER } from "./internal/archiveCommands.js";
import { BLOB_STALL_TIMEOUT, FILE_OPTIONS, httpFileTransfer } from "./internal/blobTransport.js";
import type { ArchiveStep, CacheCompression } from "./internal/cacheArchive.js";
import {
	MANIFEST,
	archiveName,
	bridgeStep,
	bridgeVersion,
	cacheVersion,
	compressionFrom,
	createSteps,
	extractSteps,
	manifestEntry,
	selectTar,
} from "./internal/cacheArchive.js";
import { MAX_KEYS, MAX_KEY_LENGTH } from "./internal/cacheKeyLimits.js";
import type { CacheServiceClient } from "./internal/cacheService.js";
import { CACHE_SERVICE, finalizeUpload, lookupDownload, reserveUpload } from "./internal/cacheService.js";
import { helperEnvironment } from "./internal/helperEnvironment.js";
import { outboundClient } from "./internal/outbound.js";
import { withOutputTail } from "./internal/outputTail.js";
import { runnerPlatform } from "./internal/runner.js";
import { spawnOnce } from "./internal/spawn.js";
import { Attr } from "./internal/telemetry.js";
import { TWIRP_ATTEMPT_TIMEOUT, twirpCall, twirpFailureFields } from "./internal/twirp.js";
import { unstubbed } from "./internal/unstubbed.js";

/**
 * Raised when the runner's cache cannot be read or written.
 *
 * @public
 */
export class ActionCacheError extends Schema.TaggedError<ActionCacheError>()("ActionCacheError", {
	/**
	 * `misconfigured` — the results backend is not reachable from here (see
	 * {@link ActionCache}). `unreachable` — it could not be contacted, answered
	 * with something that is not a Twirp body, or let every attempt run past
	 * {@link ActionCacheOptions.requestTimeout}. `refused` — it answered,
	 * unhappily. `invalidKey` — the key or one of its restore keys is longer
	 * than 512 characters or holds a comma, or there are more than ten of them
	 * together: GitHub accepts none of these, so nothing was sent.
	 * `archiveFailed` — `tar` would not pack or unpack the paths.
	 * `transferFailed` — the archive itself did not move, a stalled transfer
	 * included. `timedOut` — the call ran past its own
	 * {@link ActionCacheOptions.timeout}.
	 */
	reason: Schema.Literals([
		"misconfigured",
		"unreachable",
		"refused",
		"invalidKey",
		"archiveFailed",
		"transferFailed",
		"timedOut",
	]),
	/** The cache key involved: on an `invalidKey`, the one at fault. A stable identifier, never a value. */
	key: Schema.optionalKey(Schema.String),
	/** The HTTP status, when the backend answered. */
	status: Schema.optionalKey(Schema.Number),
	/**
	 * What went wrong, when the reason alone does not say, in the kit's own words: never a tool's output, which is
	 * `stderr`. On an `archiveFailed` it says why the paths could not be resolved (none matched, a `~` with no home
	 * directory, an unusable pattern, a directory that could not be read).
	 */
	detail: Schema.optionalKey(Schema.String),
	/**
	 * What `tar` printed when it failed, stdout and stderr interleaved: the only useful part of an archive failure.
	 *
	 * @remarks
	 * Never in `message`, and never in a span: an `ActionCache` span ends with a stand-in of this error that has no
	 * `stderr`, because what `tar` prints can name files of the cached paths, which a job's own commands may have
	 * written. Read it here, or render it with {@link ActionCacheError.messageWithOutput}, where you choose to.
	 */
	stderr: Schema.optionalKey(Schema.String),
	/** The underlying failure, preserved structurally. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	/**
	 * Names the reason and the key, with the status or detail where the reason carries them. Never what `tar` printed:
	 * that stays on `stderr`, which {@link ActionCacheError.messageWithOutput} adds on request.
	 */
	override get message(): string {
		const about = this.key === undefined ? "" : ` for "${this.key}"`;
		const detail = this.detail === undefined ? "" : `: ${this.detail}`;
		switch (this.reason) {
			case "misconfigured":
				return `The Actions cache is not reachable from here${detail}`;
			case "unreachable":
				return `The Actions cache could not be reached${about}${detail}`;
			case "refused":
				return `The Actions cache refused the request${about}${this.status === undefined ? "" : ` with status ${this.status}`}${detail}`;
			case "invalidKey":
				return `The cache key${this.key === undefined ? "" : ` "${this.key}"`} cannot be used${detail}`;
			case "archiveFailed":
				// `detail` is set only by the path resolution, in the kit's own words; what `tar` printed is `stderr`.
				return `The cache archive could not be built or extracted${about}${detail}`;
			case "timedOut":
				return `The Actions cache did not finish${about}${detail}`;
			default:
				return `The cache archive did not transfer${about}`;
		}
	}

	/**
	 * The `message` followed by the last 2000 characters of `stderr`, when it holds text, for a caller that writes the
	 * failure to its own log.
	 *
	 * @remarks
	 * `stderr` is whatever `tar` printed, which can name files of the cached paths, so it belongs only where the caller
	 * chose to put it. A span or log line the caller writes it to is the caller's own.
	 */
	messageWithOutput(): string {
		return withOutputTail(this.message, this.stderr);
	}
}

/**
 * The failure an `ActionCache` span ends with in place of `error`: an {@link ActionCacheError} with every field but
 * `stderr`, for one that carries what `tar` printed; any other value as it is.
 *
 * @remarks
 * The `cause` stays: on an `archiveFailed` it is a filesystem or spawn failure, which holds nothing `tar` wrote.
 */
const actionCacheStandIn = (error: unknown): unknown =>
	error instanceof ActionCacheError && error.stderr !== undefined
		? new ActionCacheError({
				reason: error.reason,
				...(error.key === undefined ? {} : { key: error.key }),
				...(error.status === undefined ? {} : { status: error.status }),
				...(error.detail === undefined ? {} : { detail: error.detail }),
				...(error.cause === undefined ? {} : { cause: error.cause }),
			})
		: error;

/** Applied inside `save` and `restore`, the two spans over `tar`: see `SpanVeil.veil` in `@effected/telemetry`. */
const veiled = SpanVeil.veil(actionCacheStandIn);

/**
 * What {@link ActionCacheShape.save} and {@link ActionCacheShape.restore} both
 * take: whether the entry crosses operating systems, and the time bounds of
 * the call.
 *
 * @remarks
 * Each bound is a `Duration.Input`, measured on the fiber's `Clock`. A value that is
 * not a duration, is `NaN`, or is zero or negative is a wiring mistake and dies
 * with a `RangeError` naming the option; `Duration.infinity` means no bound.
 *
 * @public
 */
export interface ActionCacheOptions {
	/**
	 * Whether a Windows runner shares its entries with the other platforms:
	 * `actions/cache`'s `enableCrossOsArchive`. Defaults to `false`, which
	 * keeps the entries a Windows runner saves apart from the rest.
	 *
	 * @remarks
	 * It changes the entry version on a Windows runner only, so give the same
	 * value to the `save` and the `restore`. Entry names are relative to the
	 * workspace, so an entry crosses platforms only when its paths lie in the
	 * same place relative to the workspace on both.
	 */
	readonly crossOsArchive?: boolean | undefined;
	/**
	 * The whole call's deadline: lookup or reservation, transfer, `tar` and
	 * finalization together. Absent means no overall bound. Running past it
	 * fails `timedOut`; the interrupted `tar` gets the package's kill grace and
	 * is then sent `SIGKILL`, so the call returns shortly after the deadline.
	 */
	readonly timeout?: Duration.Input | undefined;
	/**
	 * The bound on ONE attempt of a cache-service RPC: the request, the
	 * response and its JSON body. Defaults to 30 seconds. A timed-out attempt
	 * is retried like a transport fault (four retries, exponential backoff from
	 * three seconds), and the last one fails `unreachable`.
	 */
	readonly requestTimeout?: Duration.Input | undefined;
	/**
	 * How long one archive transfer request may make no progress. Defaults to
	 * one minute. A download must answer within it and then deliver a chunk at
	 * least that often, so a slow but moving multi-gigabyte download is never
	 * cut off. An upload request, whose progress cannot be observed, must answer
	 * within it plus its own size at 256 KiB/s; an upload is many requests of
	 * at most 128 MiB, so this bounds a request, never the whole upload. A
	 * stalled request retries like a transport fault, and the last one fails
	 * `transferFailed`. Applies to the built-in transport only: a transport
	 * given to {@link ActionCache.layerWith} bounds its own requests.
	 */
	readonly stallTimeout?: Duration.Input | undefined;
}

/**
 * The options of one {@link ActionCacheShape.restore} call: the restore-key
 * ladder and the {@link ActionCacheOptions} it shares with a save.
 *
 * @public
 */
export interface ActionCacheRestoreOptions extends ActionCacheOptions {
	/**
	 * The restore keys to fall back through, most specific first, in place of
	 * the key's own.
	 *
	 * @remarks
	 * Absent means the key's own ladder: a {@link CacheKey}'s
	 * `restoreKeys`, or none for a `string` key. Given, it replaces that
	 * ladder whole, and an empty list means none.
	 */
	readonly restoreKeys?: ReadonlyArray<string> | undefined;
}

/**
 * The options of one {@link ActionCacheShape.save} call: the restore-key ladder
 * its lookup goes through and the {@link ActionCacheOptions} it shares with a
 * restore.
 *
 * @public
 */
export interface ActionCacheSaveOptions extends ActionCacheOptions {
	/**
	 * The restore keys the matching restore fell back through, most specific
	 * first, in place of the key's own.
	 *
	 * @remarks
	 * The rule is {@link ActionCacheRestoreOptions.restoreKeys}'s: absent means
	 * the key's own ladder, a {@link CacheKey}'s `restoreKeys` or none for a
	 * `string` key. Given, it replaces that ladder whole, and an empty list means
	 * none.
	 *
	 * They only steer the lookup a save makes before it archives. The entry is
	 * always stored under the key itself, and only an exact hit on that key
	 * answers `"exists"`. Give a `string` key the ladder its restore used, and a
	 * branch whose own older entry that restore finds first still saves.
	 */
	readonly restoreKeys?: ReadonlyArray<string> | undefined;
}

/**
 * What {@link ActionCacheShape.restore} found.
 *
 * @public
 */
export interface ActionCacheHit {
	/**
	 * The key of the entry that was restored, as the cache service named it.
	 * `Option.none()` when the service did not name one: the entry may then be
	 * the primary key or any key it or a restore key prefix-matches. GitHub's
	 * cache service names the key on an exact hit and on a restore-key hit
	 * alike, so the unnamed case is a guard for a service that does not.
	 */
	readonly matchedKey: Option.Option<string>;
	/**
	 * `true` only when the service named the primary key itself, compared as
	 * `actions/cache` compares them (case-insensitively). A hit through a
	 * restore key or a prefix, a hit whose key the service did not name, and a
	 * hit on an entry stored under another version than a save writes (see
	 * {@link ActionCacheShape.restore}) are all `false`: a caller that saves on a non-exact hit then saves, and
	 * a save of a key that already exists answers `"exists"`.
	 */
	readonly exact: boolean;
}

/**
 * The members of the {@link ActionCache} service: `save` a set of paths under a
 * key and `restore` them in a later job.
 *
 * @public
 */
export interface ActionCacheShape {
	/**
	 * Archive the files and directories matching `paths` and store them under
	 * `key`.
	 *
	 * @remarks
	 * `paths` is a list of glob **patterns**, resolved with `actions/cache`
	 * parity before `tar` ever sees them: a pattern may match directories (a
	 * matched directory is archived recursively, never expanded into its
	 * descendants), a pattern that matches nothing — including a literal path
	 * that is not on disk — is silently dropped, and a list that resolves to
	 * nothing at all fails typed rather than reserving an entry no archive will
	 * ever back. A leading `~` expands to the caller's home directory, relative
	 * patterns root at `GITHUB_WORKSPACE` (falling back to the working
	 * directory), and a leading `!` marks an exclusion.
	 *
	 * The entry **version** is a digest of the literal pattern list and the
	 * compression method, exactly as `actions/cache` computes it — resolution
	 * feeds `tar` only, never the version — so
	 * {@link ActionCacheShape.restore | restore}, which resolves nothing, derives
	 * the same version from the same list for free. The method is zstd when the
	 * runner has `zstd` and gzip when it does not, so two runners share an entry
	 * fully only when both have it or neither does, as with `actions/cache`. Off
	 * Windows, a runner with `zstd` still finds a gzip entry through the second
	 * lookup of {@link ActionCacheShape.restore}, never as `exact`.
	 *
	 * The archive names every match **relative to the workspace**
	 * (`GITHUB_WORKSPACE`, falling back to the working directory), `../..` and
	 * all, as `actions/cache` does: a sibling `actions/cache` step restores what
	 * this saved and the other way round, and a runner whose workspace is
	 * somewhere else gets the files beside its own workspace. A workspace reached
	 * through a symbolic link is read through its real path: a file inside it has
	 * a plain relative name and matches both a pattern built from
	 * `GITHUB_WORKSPACE` and a relative one, and a path outside it is named by the
	 * `..` steps from the link's target, where `tar` starts.
	 *
	 * **A pattern is a glob, and so is an absolute path.** A path holding a glob
	 * character (`[`, `*`, `?`, `{`, `(`, `!` or `#` at its start) matches
	 * something else or nothing; pass it through
	 * {@link ActionCache.(literalPath:1) | ActionCache.literalPath} (with `Path.sep`, for a name that may hold a
	 * backslash) to save it as
	 * written, and pass the same escaped text to `restore`.
	 *
	 * Answers `"written"` when this call uploaded and finalized the entry, and
	 * `"exists"` when the key was already taken: cache entries are immutable, so
	 * another job having written it first is a success, but it is not this
	 * call's archive.
	 *
	 * The key is looked up before anything is archived, so a key that is taken
	 * costs one request and no `tar`. The lookup is one attempt, and a failed one
	 * only means the paths are archived. It cannot see an entry another job is
	 * still writing, so a job that races the winner archives its paths and then
	 * answers `"exists"`.
	 *
	 * **The entry may be the default branch's or, in a pull request, the base
	 * branch's.** The lookup asks what a `restore` of this key would find, and
	 * answers `"exists"` only when that is an exact hit. Give it the ladder the
	 * restore used: pass the same {@link CacheKey}, or a `string` key with
	 * {@link ActionCacheSaveOptions.restoreKeys}. A `string` alone carries no
	 * restore keys, so a branch whose own older entry comes first on them is
	 * told `"exists"` for the default branch's entry, and its next restore finds
	 * the older one again.
	 */
	readonly save: (
		paths: ReadonlyArray<string>,
		key: string | CacheKey,
		options?: ActionCacheSaveOptions,
	) => Effect.Effect<"written" | "exists", ActionCacheError>;
	/**
	 * Restore `paths` from the first entry that matches, and answer with what
	 * matched.
	 *
	 * @remarks
	 * `Option.none()` is a miss, not a failure — a cold cache is the normal state
	 * of a new branch. A hit says which key matched only when the cache service
	 * named it, and is `exact` only when that key is the primary key; see
	 * {@link ActionCacheHit}. Passing a {@link CacheKey} supplies its restore-key
	 * ladder automatically; passing a `string` and no ladder sends no restore
	 * keys, though the service still prefix-matches the primary key itself.
	 * {@link ActionCacheRestoreOptions.restoreKeys} replaces either ladder, and
	 * the time bounds sit beside it in the same options.
	 *
	 * `paths` only derives the entry version and MUST be the same literal list
	 * the save used — no glob resolution happens here, because none is needed:
	 * extraction consumes no path list (the archive already names its contents),
	 * and `actions/cache` likewise hashes the un-resolved list on both sides.
	 *
	 * A miss is looked up once more, under the version of a gzip entry with no
	 * Windows marker, whenever that is not the version just asked for: on a
	 * runner with `zstd`, and on Windows. `actions/cache` has no such fallback.
	 * It is best effort, so a lookup it cannot make is a miss, and a hit on it is
	 * never `exact`: a caller that saves on every non-exact hit then stores an
	 * entry its next restore, and a sibling `actions/cache` step, finds directly.
	 * Where the two versions are equal there is no second lookup, and such an
	 * entry can be an `exact` hit of the first.
	 *
	 * Extraction overwrites the files it finds, and any non-zero exit of `tar`
	 * fails `archiveFailed`. The exception is a hit of the second lookup on
	 * Windows, which keeps files that already exist and accepts exit code 1.
	 */
	readonly restore: (
		paths: ReadonlyArray<string>,
		key: string | CacheKey,
		options?: ActionCacheRestoreOptions,
	) => Effect.Effect<Option.Option<ActionCacheHit>, ActionCacheError>;
}

/**
 * Whether the key the service named is the primary key, compared as
 * `actions/cache`'s `isExactKeyMatch` compares them: equal under
 * `localeCompare` with `sensitivity: "accent"`, so case is ignored.
 */
const isExactKey = (primary: string, matched: string): boolean =>
	matched.localeCompare(primary, undefined, { sensitivity: "accent" }) === 0;

/**
 * One timing option, checked: absent stays absent, and anything that is not a
 * positive duration (`NaN` included, which `Duration` would read as zero) dies
 * with a `RangeError`.
 */
const bound = (name: string, input: Duration.Input | undefined): Effect.Effect<Duration.Duration | undefined> => {
	if (input === undefined) {
		return Effect.succeed(undefined);
	}
	const decoded = typeof input === "number" && Number.isNaN(input) ? Option.none() : Duration.fromInput(input);
	return Option.isSome(decoded) && Duration.isGreaterThan(decoded.value, Duration.zero)
		? Effect.succeed(decoded.value)
		: Effect.die(new RangeError(`ActionCache: "${name}" must be a positive duration, got ${String(input)}`));
};

/** The checked bounds of one call. */
const boundsOf = (options: ActionCacheOptions | undefined) =>
	Effect.all({
		timeout: bound("timeout", options?.timeout),
		request: Effect.map(bound("requestTimeout", options?.requestTimeout), (given) => given ?? TWIRP_ATTEMPT_TIMEOUT),
		stall: Effect.map(bound("stallTimeout", options?.stallTimeout), (given) => given ?? BLOB_STALL_TIMEOUT),
	});

/** The primary key and the ladder to fall back through. */
const ladder = (key: string | CacheKey, restoreKeys: ReadonlyArray<string> | undefined) =>
	typeof key === "string"
		? { primary: key, fallbacks: restoreKeys ?? [] }
		: { primary: key.key, fallbacks: restoreKeys ?? key.restoreKeys };

/**
 * Refuse keys GitHub would refuse, before anything is packed or sent: `actions/cache`'s own limits. A
 * {@link CacheKey} already holds its key and rungs to the first two, but its default ladder can pass the count.
 */
const checkKeys = (primary: string, fallbacks: ReadonlyArray<string>): Effect.Effect<void, ActionCacheError> => {
	const invalid = (key: string, detail: string) =>
		Effect.fail(new ActionCacheError({ reason: "invalidKey", key, detail }));
	const count = 1 + fallbacks.length;
	if (count > MAX_KEYS) {
		return invalid(primary, `with its restore keys it makes ${count} keys, and GitHub accepts at most ${MAX_KEYS}`);
	}
	for (const key of [primary, ...fallbacks]) {
		if (key.length > MAX_KEY_LENGTH) {
			return invalid(key, `it is ${key.length} characters long, and GitHub accepts at most ${MAX_KEY_LENGTH}`);
		}
		if (key.includes(",")) {
			return invalid(key, "it holds a comma");
		}
	}
	return Effect.void;
};

const make = (
	custom?: FileBlobTransfer,
): Effect.Effect<
	ActionCacheShape,
	never,
	| ActionEnvironment
	| HttpClient.HttpClient
	| FileSystem.FileSystem
	| Path.Path
	| ChildProcessSpawner.ChildProcessSpawner
> =>
	Effect.gen(function* () {
		// Counted in the outbound HTTP family, and sending no trace context to a third party (see `outboundClient`).
		const http = outboundClient(yield* HttpClient.HttpClient);
		const fs = yield* FileSystem.FileSystem;
		// The signed-url transport for one call's stall bound, unless a test supplied its own.
		const transferFor = (stall: Duration.Duration): FileBlobTransfer =>
			custom ?? httpFileTransfer(http, fs, { ...FILE_OPTIONS, stallTimeout: stall });
		const path = yield* Path.Path;
		const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
		// Resolved once, at construction, so every member's `R` is `never`.
		const env = yield* ActionEnvironment;
		const platform = yield* runnerPlatform(env);

		/** A filesystem or subprocess failure on the way to or from the archive. */
		const archiveFailed = (key: string) => (cause: unknown) =>
			new ActionCacheError({ reason: "archiveFailed", key, cause });

		const backend = resultsBackend(env).pipe(
			Effect.mapError(
				(name) => new ActionCacheError({ reason: "misconfigured", detail: misconfiguredDetail(name, "Actions cache") }),
			),
		);

		/** The cache service, for one key and one call's attempt bound: every failure names the key. */
		const cacheService = (
			key: string,
			attemptTimeout: Duration.Duration,
			retries?: number,
		): CacheServiceClient<ActionCacheError> => ({
			call: (method, body) =>
				Effect.gen(function* () {
					const { baseUrl, token } = yield* backend;
					return yield* twirpCall({
						http,
						baseUrl,
						service: CACHE_SERVICE,
						token,
						method,
						body,
						attemptTimeout,
						retries,
					}).pipe(Effect.mapError((failure) => new ActionCacheError({ ...twirpFailureFields(failure), key })));
				}),
			refused: (detail) => new ActionCacheError({ reason: "refused", key, detail }),
		});

		/**
		 * Platform separators to the dialect's — applied to paths WE produce, never to the caller's pattern text, where a
		 * backslash is minimatch's escape character. Every value is absolute, relative from `path.relative`, or a listing
		 * name; never drive-relative, which `fromPlatform` would throw on.
		 */
		const posix = (value: string): string => PosixPath.fromPlatform(value, path.sep);

		/** Every variable a helper gets, `MSYS` as `actions/cache` sets it: Git for Windows' tar then makes real links. */
		const archiveEnvironment = Effect.map(helperEnvironment(env), (withheld) => ({
			...withheld,
			env: { ...withheld.env, MSYS: "winsymlinks:nativestrict" },
		}));

		/**
		 * What a probe printed, whatever its exit code; `none` when it could not be started. A `zstd` or `gtar` that is
		 * not there is an ordinary answer, as it is upstream.
		 */
		const output = (program: string, args: ReadonlyArray<string>): Effect.Effect<Option.Option<string>> =>
			Effect.gen(function* () {
				const command = ChildProcess.make(program, args, {
					...(yield* helperEnvironment(env)),
					forceKillAfter: FORCE_KILL_AFTER,
				});
				return (yield* spawnOnce(spawner, command)).output;
			}).pipe(Effect.option);

		// Both probed on first use and once per layer: composing the layer spawns nothing, and `cached` starts again
		// after a caller that was interrupted half way through.
		const compression = yield* Effect.cached(
			Effect.map(output("zstd", ["--quiet", "--version"]), (printed) =>
				compressionFrom(Option.getOrElse(printed, () => "")),
			),
		);
		const tar = yield* Effect.cached(
			selectTar(platform, {
				output,
				exists: (file) => Effect.orElseSucceed(fs.exists(file), () => false),
				// Windows names ignore case, and the runner spells this one `ProgramFiles`.
				variable: (name) =>
					Effect.map(env.all, (all) =>
						Option.fromUndefinedOr(Object.entries(all).find(([key]) => key.toUpperCase() === name)?.[1]),
					),
			}),
		);

		/** The workspace as the runner spells it, absolute with `/` separators: what `tar -C` is given, as upstream gives it. */
		const workspaceRoot = Effect.map(env.getOptional("GITHUB_WORKSPACE"), (found) =>
			posix(path.resolve(Option.getOrElse(found, () => "."))),
		);

		/**
		 * The workspace and each directory above it whose real path is another one, nearest first, as `[given, real]`:
		 * empty when no link leads to the workspace, or when it does not exist.
		 *
		 * @remarks
		 * `tar -C` follows a link, so an entry's `..` steps climb from the workspace's REAL path, and a self-hosted runner's
		 * work directory may be a link to another disk. `save` therefore resolves and names everything in real paths, and
		 * reads the part of a pattern it shares with the workspace through these pairs. Both spellings of a file then
		 * match each other and give one name: upstream's, for a path spelled through the workspace as the runner spells it,
		 * wherever `tar` can find the file by that name.
		 */
		const linkedDirectories = (workspace: string): Effect.Effect<ReadonlyArray<readonly [string, string]>> =>
			Effect.gen(function* () {
				const pairs: Array<readonly [string, string]> = [];
				for (let given = workspace; ; ) {
					const real = posix(yield* Effect.orElseSucceed(fs.realPath(given), () => given));
					const parent = posix(path.dirname(given));
					// Nothing above a directory that is its own real path is a link.
					if (real === given || parent === given) {
						return pairs;
					}
					pairs.push([given, real]);
					given = parent;
				}
			});

		/**
		 * Run the archive steps in `cwd`, in order and each ONCE, keeping what a failed
		 * one printed.
		 *
		 * @remarks
		 * Output and exit code come from the SAME `spawn` handle
		 * (`internal/spawn.ts` — the spawner's convenience members each spawn
		 * independently, so reading both from them would run `tar` twice).
		 *
		 * `forceKillAfter` bounds an interrupt: a deadline closes the spawn's
		 * scope, which sends `SIGTERM` and, without it, waits on a `tar` that
		 * traps the signal for as long as it likes.
		 */
		const run = (
			steps: ReadonlyArray<ArchiveStep>,
			cwd: string,
			key: string,
			accepts: (code: number) => boolean = (code) => code === 0,
		) =>
			Effect.gen(function* () {
				const environment = yield* archiveEnvironment;
				for (const { program, args } of steps) {
					const command = ChildProcess.make(program, args, { ...environment, cwd, forceKillAfter: FORCE_KILL_AFTER });
					const { output, code } = yield* spawnOnce(spawner, command).pipe(Effect.mapError(archiveFailed(key)));
					if (!accepts(code)) {
						return yield* Effect.fail(new ActionCacheError({ reason: "archiveFailed", key, stderr: output.trim() }));
					}
				}
			});

		/**
		 * A scratch directory, where the archive steps run, and the archive's path
		 * in it: removed on every exit path.
		 */
		const withArchive = <A>(
			key: string,
			method: CacheCompression,
			use: (archive: string, scratch: string) => Effect.Effect<A, ActionCacheError>,
		): Effect.Effect<A, ActionCacheError> =>
			Effect.acquireUseRelease(
				fs.makeTempDirectory({ prefix: "effected-cache-" }).pipe(Effect.mapError(archiveFailed(key))),
				(directory) => use(path.join(directory, archiveName(method)), directory),
				(directory) => Effect.ignore(fs.remove(directory, { recursive: true, force: true })),
			);

		/**
		 * Whether a restore of `key` would already be an exact hit, asked before a
		 * save packs: packing a gigabyte takes minutes, and all of it is wasted on
		 * a key that is taken.
		 *
		 * @remarks
		 * Reserving first would also spare a job that races the winner, but the
		 * service has no RPC to give a reservation back and holds an unfinished
		 * one for 24 hours: a job cancelled while packing would block its key for
		 * a day. See `okf/decisions/cache-save-looks-up-before-packing.md`.
		 *
		 * The ladder a restore would use goes with it. The service searches the calling
		 * ref's entries whole, ladder included, before the default branch's, and
		 * does not say which ref a hit came from. Without the ladder, the default
		 * branch's exact entry would end the save of a ref whose own older entry
		 * every restore finds first, so that ref would never get an exact hit.
		 *
		 * It only ever saves work, so it is one attempt and any failure is "not
		 * known to be taken". A missing variable is the exception: the
		 * reservation would fail on it too, after the packing.
		 */
		const isTaken = (
			key: string,
			restoreKeys: ReadonlyArray<string>,
			version: string,
			attemptTimeout: Duration.Duration,
		): Effect.Effect<boolean, ActionCacheError> =>
			lookupDownload(cacheService(key, attemptTimeout, 0), key, restoreKeys, version).pipe(
				Effect.map(Option.exists(({ matchedKey }) => matchedKey !== undefined && isExactKey(key, matchedKey))),
				Effect.catchIf(
					(error) => error.reason !== "misconfigured",
					(error) =>
						Effect.as(
							Effect.logDebug(`ActionCache: packing without knowing whether the key is taken (${error.reason})`),
							false,
						),
				),
			);

		/** The version a call's entry is filed under: the LITERAL list, before resolution (see `cacheVersion`). */
		const versionOf = (
			paths: ReadonlyArray<string>,
			method: CacheCompression,
			options: ActionCacheOptions | undefined,
		): string =>
			cacheVersion(paths, { compression: method, platform, crossOsArchive: options?.crossOsArchive === true });

		/**
		 * After a miss, the kit's own second lookup under `internal/cacheArchive.ts`'s `bridgeVersion`: `actions/cache`
		 * has none, and this may be deleted with it. One attempt, and a failure is the miss it follows.
		 */
		const bridgeLookup = (
			key: string,
			restoreKeys: ReadonlyArray<string>,
			missed: string,
			version: string,
			attemptTimeout: Duration.Duration,
		) =>
			version === missed
				? Effect.succeedNone
				: lookupDownload(cacheService(key, attemptTimeout, 0), key, restoreKeys, version).pipe(
						Effect.catch((error) =>
							Effect.as(Effect.logDebug(`ActionCache: no second lookup after a miss (${error.reason})`), Option.none()),
						),
					);

		const moved = (key: string) =>
			Effect.mapError((cause: BlobTransferError) => new ActionCacheError({ reason: "transferFailed", key, cause }));

		/** The call's overall deadline, when it has one, failing `timedOut`. */
		const deadline =
			(key: string, timeout: Duration.Duration | undefined) =>
			<A>(effect: Effect.Effect<A, ActionCacheError>): Effect.Effect<A, ActionCacheError> =>
				timeout === undefined
					? effect
					: Effect.timeoutOrElse(effect, {
							duration: timeout,
							orElse: () =>
								Effect.fail(
									new ActionCacheError({
										reason: "timedOut",
										key,
										detail: `no result within ${Duration.format(timeout)}`,
									}),
								),
						});

		/**
		 * Resolve the caller's patterns to the concrete files and directories
		 * `tar` will archive, with `actions/cache` parity.
		 *
		 * @remarks
		 * The toolkit resolves through `@actions/glob` with `implicitDescendants`
		 * disabled (`cacheUtils.ts:48-70`): a matched directory is answered as
		 * itself and `tar` recurses into it, a pattern that matches nothing —
		 * including a literal path that is not on disk — contributes nothing
		 * (`internal-globber.ts:90-100` existence-filters every search path), a
		 * leading `~` expands to the home directory with the expansion
		 * glob-escaped (`internal-pattern.ts:226-234`), and blank or `#` members
		 * are skipped (the toolkit joins the list with newlines, where both are
		 * inert). A fully empty resolution is the toolkit's hard
		 * "Path Validation Error" (`cache.ts:662-666`) and a typed failure here.
		 *
		 * The matches are absolute, under real paths where the workspace is reached through a link (see
		 * `linkedDirectories`); `save` makes them relative to the workspace.
		 * One knowing departure: the walk does not follow directory symlinks,
		 * where the toolkit's globber does.
		 */
		const resolvePaths = (
			patterns: ReadonlyArray<string>,
			base: string,
			linked: ReadonlyArray<readonly [string, string]>,
			key: string,
		): Effect.Effect<ReadonlyArray<string>, ActionCacheError> =>
			Effect.gen(function* () {
				const failed = (detail: string, cause?: unknown) =>
					new ActionCacheError({ reason: "archiveFailed", key, detail, ...(cause === undefined ? {} : { cause }) });
				const cleaned = patterns.map((pattern) => pattern.trim()).filter((p) => p !== "" && !p.startsWith("#"));
				// `base` is the workspace's real path. The toolkit roots relative patterns at the
				// process working directory and relativizes matches against
				// GITHUB_WORKSPACE; on a runner the two are the same directory, and the
				// variable is the one a test controls.

				const prefixes = linked.map(([given, real]) => [GlobPattern.escape(given), GlobPattern.escape(real)] as const);
				const rooted: Array<string> = [];
				for (const pattern of cleaned) {
					const excluded = pattern.startsWith("!");
					let target = excluded ? pattern.slice(1) : pattern;
					if (target === "~" || target.startsWith("~/")) {
						let home = yield* env.getOptional("HOME");
						if (Option.isNone(home)) {
							home = yield* env.getOptional("USERPROFILE");
						}
						if (Option.isNone(home)) {
							return yield* Effect.fail(
								failed(`cannot expand "~" in "${pattern}" — neither HOME nor USERPROFILE is set`),
							);
						}
						target = `${GlobPattern.escape(posix(path.resolve(home.value)))}${target.slice(1)}`;
					}
					if (!path.isAbsolute(target)) {
						// The prepended root is escaped, as the toolkit escapes its
						// (`Pattern.globEscape`) — a `[` in a directory name is a path
						// here, not a character class.
						target = `${GlobPattern.escape(base)}/${target}`;
					}
					const shared = prefixes.find(([given]) => target === given || target.startsWith(`${given}/`));
					if (shared !== undefined) {
						target = `${shared[1]}${target.slice(shared[0].length)}`;
					}
					rooted.push(excluded ? `!${target}` : target);
				}

				const set = yield* GlobSet.compile(rooted).pipe(
					Effect.mapError((cause) => failed(`"${cause.pattern}" is not a usable glob pattern`, cause)),
				);

				// Search roots: the longest literal prefix of every include — the same
				// derivation as `@actions/glob`'s search paths, with descendant roots
				// folded into their ancestors so nothing is walked twice. Wildcard
				// roots are remembered apart from literal ones, because only a
				// wildcard can match BELOW a root: a root that literals alone
				// contributed is stat-and-admitted without the recursive walk (a
				// literal `~/.pnpm-store` must not cost a full store enumeration
				// that can admit nothing), while a folded-in wildcard root keeps
				// the toolkit-parity descent for the ancestor that absorbed it.
				const roots: Array<string> = [];
				const wildcardRoots: Array<string> = [];
				const addRoot = (root: string, fromWildcard: boolean) => {
					if (root === "") {
						return;
					}
					if (!roots.includes(root)) {
						roots.push(root);
					}
					if (fromWildcard && !wildcardRoots.includes(root)) {
						wildcardRoots.push(root);
					}
				};
				for (const literal of set.literals) {
					addRoot(literal, false);
				}
				for (const wildcard of set.wildcards) {
					// A whole-pattern negation only filters; it contributes no root.
					if (wildcard.negated) {
						continue;
					}
					const prefix = wildcard.enumerationPrefix;
					addRoot(prefix === "" ? base : prefix === "/" ? "/" : prefix.slice(0, -1), true);
				}
				const under = (child: string, parent: string) =>
					parent === "/" ? child !== "/" : child.startsWith(`${parent}/`);
				const searchRoots = roots.filter((root) => !roots.some((other) => other !== root && under(root, other)));
				const needsWalk = (root: string) => wildcardRoots.some((w) => w === root || under(w, root));

				const matched: Array<string> = [];
				const seen = new Set<string>();
				const admit = (candidate: string) => {
					if (!seen.has(candidate) && set.matches(candidate)) {
						seen.add(candidate);
						matched.push(candidate);
					}
				};
				for (const root of searchRoots) {
					// Existence IS the filter: a literal that is not on disk and a
					// pattern whose literal prefix directory is absent both contribute
					// nothing, exactly as the toolkit's globber skips an ENOENT search
					// path. `stat` follows symlinks, so a broken link is also nothing.
					const info = yield* fs.stat(root).pipe(Effect.option);
					if (Option.isNone(info)) {
						continue;
					}
					admit(root);
					// Descend only where a wildcard can match: a literal-only root
					// admits itself (or not) at the stat above, and every deeper
					// candidate would fail `set.matches` anyway — the walk would be
					// pure cost, at pnpm-store scale a multi-second one.
					if (info.value.type === "Directory" && needsWalk(root)) {
						const entries = yield* fs
							.readDirectory(root, { recursive: true })
							.pipe(Effect.mapError((cause) => failed(`could not enumerate "${root}"`, cause)));
						for (const entry of entries) {
							admit(`${root}/${posix(entry)}`);
						}
					}
				}
				if (matched.length === 0) {
					return yield* Effect.fail(failed(`no file or directory matched the cache paths: ${cleaned.join(", ")}`));
				}
				return matched;
			});

		return {
			save: SpanVeil.unveiled(
				Effect.fn("effected.github_actions.ActionCache.save")(function* (
					paths: ReadonlyArray<string>,
					key: string | CacheKey,
					options?: ActionCacheSaveOptions,
				) {
					const { primary, fallbacks } = ladder(key, options?.restoreKeys);
					yield* Effect.annotateCurrentSpan({ [Attr.cacheKeyLength]: primary.length });
					const bounds = yield* boundsOf(options);
					if (paths.length === 0) {
						return yield* Effect.fail(
							new ActionCacheError({ reason: "archiveFailed", key: primary, detail: "no paths were given to cache" }),
						);
					}
					yield* checkKeys(primary, fallbacks);
					const transfer = transferFor(bounds.stall);
					const work = Effect.gen(function* () {
						const workspace = yield* workspaceRoot;
						const linked = yield* linkedDirectories(workspace);
						const base = linked[0]?.[1] ?? workspace;
						const resolved = yield* resolvePaths(paths, base, linked, primary);
						const method = yield* compression;
						const version = versionOf(paths, method, options);
						if (yield* isTaken(primary, fallbacks, version, bounds.request)) {
							return "exists" as const;
						}
						return yield* withArchive(primary, method, (archive, scratch) =>
							Effect.gen(function* () {
								// The resolved list reaches tar through a MANIFEST FILE, never
								// argv: resolution admits every matched descendant, so a pattern
								// like `${workspace}/**` resolves to tens of thousands of paths
								// and overflows the kernel's argv limit (E2BIG) before tar ever
								// runs.
								const tool = yield* tar;
								const entries = resolved.map((match) => manifestEntry(posix(path.relative(base, match)), tool.family));
								yield* fs
									.writeFileString(path.join(scratch, MANIFEST), `${entries.join("\n")}\n`)
									.pipe(Effect.mapError(archiveFailed(primary)));
								const steps = createSteps({ tar: tool, platform, compression: method, workspace });
								yield* run(steps, scratch, primary);
								const size = yield* fs.stat(archive).pipe(Effect.mapError(archiveFailed(primary)));

								const service = cacheService(primary, bounds.request);
								// None: another job holds this key. Either it finished while this
								// one packed, or its entry is still unfinished and no lookup sees it.
								const url = yield* reserveUpload(service, primary, version);
								if (Option.isNone(url)) {
									return "exists" as const;
								}
								yield* transfer.uploadFile(url.value, archive).pipe(moved(primary));
								yield* finalizeUpload(service, primary, version, size.size);
								return "written" as const;
							}),
						);
					});
					return yield* work.pipe(deadline(primary, bounds.timeout));
				}, veiled),
			),

			restore: SpanVeil.unveiled(
				Effect.fn("effected.github_actions.ActionCache.restore")(function* (
					paths: ReadonlyArray<string>,
					key: string | CacheKey,
					options?: ActionCacheRestoreOptions,
				) {
					const { primary, fallbacks } = ladder(key, options?.restoreKeys);
					yield* Effect.annotateCurrentSpan({ [Attr.cacheKeyLength]: primary.length });
					const bounds = yield* boundsOf(options);
					yield* checkKeys(primary, fallbacks);
					const transfer = transferFor(bounds.stall);
					const work = Effect.gen(function* () {
						const method = yield* compression;
						const version = versionOf(paths, method, options);
						const found = yield* lookupDownload(cacheService(primary, bounds.request), primary, fallbacks, version);
						const hit = Option.isSome(found)
							? found
							: yield* bridgeLookup(primary, fallbacks, version, bridgeVersion(paths), bounds.request);
						if (Option.isNone(hit)) {
							return Option.none<ActionCacheHit>();
						}
						const bridged = Option.isNone(found);
						yield* withArchive(primary, bridged ? "gzip" : method, (archive, scratch) =>
							Effect.gen(function* () {
								yield* transfer.downloadToFile(hit.value.url, archive).pipe(moved(primary));
								const workspace = yield* workspaceRoot;
								yield* fs.makeDirectory(workspace, { recursive: true }).pipe(Effect.mapError(archiveFailed(primary)));
								if (bridged) {
									const skipsHeldFiles = (code: number) => code === 0 || (platform === "win32" && code === 1);
									return yield* run([bridgeStep(platform, workspace, archive)], scratch, primary, skipsHeldFiles);
								}
								const steps = extractSteps(
									{ tar: yield* tar, platform, compression: method, workspace },
									posix(archive),
								);
								yield* run(steps, scratch, primary);
							}),
						);
						// The matched key is what the caller branches on: a hit on a restore
						// key is a partial hit, and re-saving under the primary key is the
						// whole point of knowing the difference. An unnamed key is never
						// read as the primary: the service prefix-matches the primary key
						// too, so even a call with no restore keys can hit another entry.
						const matchedKey = Option.fromUndefinedOr(hit.value.matchedKey);
						return Option.some<ActionCacheHit>({
							matchedKey,
							// A bridged entry is never exact, so a caller that saves on a non-exact hit replaces it.
							exact: !bridged && Option.isSome(matchedKey) && isExactKey(primary, matchedKey.value),
						});
					});
					return yield* work.pipe(deadline(primary, bounds.timeout));
				}, veiled),
			),
		} satisfies ActionCacheShape;
	});

const dies = unstubbed("ActionCache.makeTest");

/**
 * The runner's own cache: archive a set of paths under a key, and get them back
 * in a later job.
 *
 * @remarks
 * Speaks the Actions cache **Twirp v2** protocol at `ACTIONS_RESULTS_URL`,
 * which answers with a pre-signed Azure blob url for the archive itself. No
 * `@actions/cache` dependency — that package alone brings a dependency tree
 * larger than this one.
 *
 * **Only reachable from a `uses:` step.** The runner injects
 * `ACTIONS_RESULTS_URL` and `ACTIONS_RUNTIME_TOKEN` into action execution
 * contexts and not into `run:` shell steps, so the identical code fails as
 * `misconfigured` when a workflow invokes it with `node ./main.js`. The failure
 * names the absent variable, because nothing else distinguishes the two cases.
 *
 * **Every request is bounded, and the call can be.** Each cache-service RPC
 * attempt is bounded by {@link ActionCacheOptions.requestTimeout} (30 seconds)
 * and each archive transfer request by
 * {@link ActionCacheOptions.stallTimeout} (one minute without progress), both
 * retried; {@link ActionCacheOptions.timeout} bounds the whole call and has no
 * default. Every `tar` this service spawns carries a five-second
 * `forceKillAfter`, so an interrupted call is not held open by a `tar` that
 * ignores `SIGTERM`.
 *
 * @example
 * ```ts
 * import { ActionCache, CacheKey } from "@effected/github-actions";
 * import { Effect, Option } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const cache = yield* ActionCache;
 *   const key = CacheKey.of("Linux", "pnpm-store", "abc123");
 *   const paths = ["~/.pnpm-store"];
 *   const hit = yield* cache.restore(paths, key, { timeout: "10 minutes" });
 *   // Save on a miss and on any hit that is not known to be exact.
 *   if (Option.isNone(hit) || !hit.value.exact) {
 *     const saved = yield* cache.save(paths, key, { timeout: "10 minutes" });
 *     yield* Effect.log(saved === "written" ? "cache saved" : "cache entry already existed");
 *   }
 * });
 * ```
 *
 * @public
 */
export class ActionCache extends Context.Service<ActionCache, ActionCacheShape>()(
	"@effected/github-actions/ActionCache",
) {
	/**
	 * The cache, over the `HttpClient` blob transport and the real `tar`.
	 *
	 * @remarks
	 * Requires `HttpClient` in `R`: the signed-url upload and download go through
	 * the caller's client, not a bundled SDK or a platform client of this
	 * package's own. Also requires `FileSystem`, `Path`, `ChildProcessSpawner`
	 * and `ActionEnvironment`.
	 */
	static readonly layer: Layer.Layer<
		ActionCache,
		never,
		| ActionEnvironment
		| HttpClient.HttpClient
		| FileSystem.FileSystem
		| Path.Path
		| ChildProcessSpawner.ChildProcessSpawner
	> = Layer.effect(this, make());

	/**
	 * The cache, over a supplied transport.
	 *
	 * @remarks
	 * The protocol, the version derivation, the conflict handling and the archive
	 * are what this package owns; the pre-signed `PUT` is not. Supplying the
	 * transport is what lets a test exercise all of the first group without the
	 * second, and what an integration test uses to point the same protocol at a
	 * local blob endpoint.
	 *
	 * A parameterized layer factory mints a fresh layer per call and layers
	 * memoize by reference — bind it to a `const` rather than calling it at each
	 * composition site.
	 */
	static readonly layerWith = (
		transfer: FileBlobTransfer,
	): Layer.Layer<
		ActionCache,
		never,
		| ActionEnvironment
		| HttpClient.HttpClient
		| FileSystem.FileSystem
		| Path.Path
		| ChildProcessSpawner.ChildProcessSpawner
	> => Layer.effect(ActionCache, make(transfer));

	/**
	 * `path` as a pattern that matches only itself, read as the platform that
	 * spelled it reads it.
	 *
	 * @remarks
	 * `sep` says which platform spelled `path`, normally `Path.sep`. Under `"/"`
	 * a backslash is a filename character, so it is kept and escaped. Under any
	 * other value, `"\\"` among them, every `\` becomes `/` first.
	 *
	 * @example
	 * ```ts
	 * import { ActionCache } from "@effected/github-actions";
	 *
	 * ActionCache.literalPath("/data/a\\b", "/"); // "/data/a\\\\b"
	 * ```
	 *
	 * @param path - The path to match as written.
	 * @param sep - The separator of the platform that spelled `path`.
	 */
	static literalPath(path: string, sep: string): string;
	/**
	 * `path` as a pattern that matches only itself, for a `save` or `restore`
	 * path list.
	 *
	 * @remarks
	 * `paths` are glob patterns, so a path holding a glob character (a `HOME`
	 * with a `[` in it, say) matches something else or nothing, and a save that
	 * matches nothing fails `archiveFailed`. This escapes every magic character
	 * with `@effected/glob`'s `GlobPattern.escape`, the engine the resolver
	 * matches with. Pass the escaped text to both `save` and `restore`: the
	 * entry version hashes the pattern text, so a sibling `actions/cache` step
	 * names the same entry only with the same text.
	 *
	 * With no separator every `\` becomes `/` first: for a POSIX name that holds a
	 * backslash, give the separator as the second argument.
	 *
	 * `paths.map(ActionCache.literalPath)` is that same one-argument conversion
	 * for each element: `map` passes its index as a second argument at run time,
	 * an index is never `"/"`, and so every `\` becomes `/`.
	 *
	 * @example
	 * ```ts
	 * import { ActionCache } from "@effected/github-actions";
	 *
	 * ActionCache.literalPath("/home/ci[1]/.pnpm-store"); // "/home/ci\\[1\\]/.pnpm-store"
	 * ```
	 *
	 * @param path - The path to match as written.
	 */
	static literalPath(path: string): string;
	static literalPath(path: string, sep?: string): string {
		// Not `PosixPath.fromPlatform`: it throws for a drive-relative `C:x`, and this takes any text.
		return GlobPattern.escape(sep === "/" ? path : path.replaceAll("\\", "/"));
	}

	/**
	 * A test double. An unstubbed `save` dies rather than reporting a write;
	 * an unstubbed `restore` answers a miss.
	 *
	 * @remarks
	 * A stubbed `save` answers `"written"` or `"exists"`, and a stubbed
	 * `restore` answers `Option.none()` for a miss or `Option.some` of an
	 * {@link ActionCacheHit} (`{ matchedKey, exact }`) for a hit.
	 *
	 * `restore` is the one member with a default: a cold cache is the state
	 * the live service answers most often, a miss is what it answers for
	 * every key it never saved, and a caller must already handle it. So a test
	 * of the path that only restores does not have to stub the ordinary
	 * answer. A test that needs to know `restore` ran stubs it. `save` still
	 * dies: an unstubbed write would report a save that did not happen.
	 */
	static readonly makeTest = (overrides: Partial<ActionCacheShape> = {}): ActionCacheShape => ({
		save: () => dies("save"),
		restore: () => Effect.succeedNone,
		...overrides,
	});

	/** {@link ActionCache.makeTest} behind `Layer.succeed`. */
	static readonly layerTest = (overrides: Partial<ActionCacheShape> = {}): Layer.Layer<ActionCache> =>
		Layer.succeed(ActionCache, ActionCache.makeTest(overrides));
}
