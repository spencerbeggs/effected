import * as AtomicFile from "@effected/files/AtomicFile";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PubSub from "effect/PubSub";
import * as Schema from "effect/Schema";
import type * as SchemaAST from "effect/SchemaAST";
import * as Semaphore from "effect/Semaphore";
import type { ConfigCodec } from "./ConfigCodec.js";
import { ConfigCodecError } from "./ConfigCodec.js";
import type { ConfigEventPayload, ConfigEvents, ConfigEventsShape } from "./ConfigEvent.js";
import { ConfigEvent } from "./ConfigEvent.js";
import type { ConfigMatch, ConfigProbe } from "./ConfigResolver.js";
import { ConfigResolver } from "./ConfigResolver.js";
import { issuePaths, mergeDocuments, originOf, splitDocument } from "./internal/overlay.js";
import { Attr } from "./internal/telemetry.js";
import type { ConfigSource, MergeStrategy, NonEmptySources } from "./MergeStrategy.js";

/**
 * Indicates that the resolver chain produced no configuration source.
 *
 * @remarks
 * Its own tag, so "no config anywhere" is routable with `Effect.catchTag`
 * separately from "the config I found is broken" — the single most important
 * distinction in the error set.
 *
 * @public
 */
export class ConfigFileNotFoundError extends Schema.TaggedError<ConfigFileNotFoundError>()("ConfigFileNotFoundError", {
	/** The names of the resolvers that were probed, in order. */
	searched: Schema.Array(Schema.String),
	/**
	 * The candidate paths the chain actually checked on disk, in probe order
	 * across every resolver — the failure-path mirror of {@link ConfigMatch}.
	 *
	 * @remarks
	 * One `searched` name can hide many paths: an `upwardWalk` with a
	 * `filenames` list probes every name at every ancestor. Resolvers that omit
	 * the optional `resolveProbe` member contribute nothing here, so the list
	 * can be shorter than the true search (or empty for a fully hand-rolled
	 * chain) — `searched` remains the complete resolver list either way.
	 */
	candidates: Schema.Array(Schema.String),
}) {
	override get message(): string {
		const count = this.candidates.length;
		const probed = count === 0 ? "" : ` — ${count} candidate path${count === 1 ? "" : "s"} checked`;
		return `No config file found (searched: ${this.searched.join(", ")}${probed})`;
	}
}

/**
 * Indicates that a config file could not be read from the filesystem.
 *
 * @remarks
 * `cause` preserves the underlying filesystem failure structurally rather than
 * flattening it to a string.
 *
 * @public
 */
export class ConfigFileReadError extends Schema.TaggedError<ConfigFileReadError>()("ConfigFileReadError", {
	/** The path that could not be read. */
	path: Schema.String,
	/** The underlying failure, preserved structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Failed to read config file at "${this.path}"`;
	}
}

/**
 * Indicates that a config file could not be written to the filesystem.
 *
 * @remarks
 * `cause` is the underlying failure, preserved structurally. A failed write of
 * the file itself is `@effected/files`' `AtomicFileWriteError`, whose
 * `operation` names the step that failed (`"open"` for a missing parent
 * directory, `"access"` for a file the caller may not write, `"confine"` for
 * a `confineTo` refusal, …) and whose own `cause` is the `PlatformError`. A
 * failed creation of the parent directory by `save` or `update` is that
 * `PlatformError` directly.
 *
 * @public
 */
export class ConfigFileWriteError extends Schema.TaggedError<ConfigFileWriteError>()("ConfigFileWriteError", {
	/** The path that could not be written. */
	path: Schema.String,
	/**
	 * The underlying failure, preserved structurally: an `AtomicFileWriteError`
	 * for the file's write, a `PlatformError` for its parent directory.
	 */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Failed to write config file at "${this.path}"`;
	}
}

/**
 * Indicates that {@link ConfigFileShape.save} or {@link ConfigFileShape.update}
 * was called on a service configured without a `defaultPath`.
 *
 * @remarks
 * It is distinct by tag from a real {@link ConfigFileWriteError}, so a caller
 * can tell "no destination was configured" from "the write failed".
 *
 * It carries no `path` field on purpose. The whole point of this failure is
 * that there is no path; a {@link ConfigFileWriteError} with a fabricated path
 * would be a lie.
 *
 * @public
 */
export class ConfigDefaultPathMissingError extends Schema.TaggedError<ConfigDefaultPathMissingError>()(
	"ConfigDefaultPathMissingError",
	{},
) {
	override get message(): string {
		return "No `defaultPath` configured: `save` and `update` require ConfigFileOptions.defaultPath";
	}
}

/**
 * Where one decode issue's value came from, under a strategy that merges raw
 * documents before decoding them.
 *
 * @remarks
 * `file` is the file that supplied the value at `path` in the merged
 * document. When the merged document has no value at `path` at all (a
 * missing required key) no file supplied it: `missing` is `true` and `file`
 * is the highest-priority file, where a value there would take effect.
 *
 * @public
 */
export class ConfigIssueOrigin extends Schema.Class<ConfigIssueOrigin>("ConfigIssueOrigin")({
	/** The issue's path in the document, as the schema reports it. */
	path: Schema.Array(Schema.Union([Schema.String, Schema.Number])),
	/** The file the value at `path` came from. */
	file: Schema.String,
	/** Whether the merged document lacks `path`, so no file supplied it. */
	missing: Schema.Boolean,
}) {}

/**
 * Indicates that parsed config content did not satisfy the schema, or that a
 * caller-supplied `validate` rejected it.
 *
 * @remarks
 * `issue` carries the **structured** schema failure — at runtime a
 * `SchemaIssue.Issue` tree, reachable through `_tag` and nested `issues`, so
 * every field a caller might branch on survives. It is typed `unknown` because
 * there is no `Schema` for `Issue`; narrow it with the `SchemaIssue` module.
 *
 * @public
 */
export class ConfigValidationError extends Schema.TaggedError<ConfigValidationError>()("ConfigValidationError", {
	/** The offending file, absent when `validate` was called on an in-memory value. */
	path: Schema.Option(Schema.String),
	/**
	 * The structured schema issue. Never a string.
	 *
	 * @remarks
	 * Typed `unknown`, because a caller's `validate` may put any value here; a
	 * decode or encode failure always puts core's `SchemaIssue.Issue`. To report
	 * each failure as `{ path, message }` (`--branch: not a valid branch name`),
	 * narrow with `SchemaIssue.isIssue` and run core's Standard Schema
	 * formatter, never a regex over `message`:
	 * `SchemaIssue.makeFormatterStandardSchemaV1()(error.issue).issues`. Each
	 * entry's `path` is the document path, and under `MergeStrategy.overlay` the
	 * entries pair index for index with `origins`.
	 */
	issue: Schema.Defect(),
	/**
	 * Under `MergeStrategy.overlay`, the file each issue's value came from, one
	 * entry per issue. `path` is then the first entry's file.
	 *
	 * @remarks
	 * The entries follow the order of core's issue formatters, so `origins[i]`
	 * is the origin of the i-th entry of
	 * `SchemaIssue.makeFormatterStandardSchemaV1()(issue).issues` and of the
	 * i-th issue `SchemaIssue.makeFormatterDefault()` (an issue's own
	 * `toString`) prints, and its `path` equals that entry's `path`. That holds
	 * for every issue shape, a struct-level check reporting several paths
	 * included: each path it reports is its own entry. Zip the two lists to pair
	 * an issue's message with its file.
	 *
	 * Absent wherever one file was decoded alone, since `path` already names
	 * it, and on a failure raised by the caller's `validate`, which reports
	 * no document path.
	 */
	origins: Schema.optionalKey(Schema.Array(ConfigIssueOrigin)),
}) {
	override get message(): string {
		const at = Option.match(this.path, { onNone: () => "", onSome: (p) => ` at "${p}"` });
		return `Config validation failed${at}`;
	}
}

/**
 * The failure modes of the full discovery-and-load path.
 *
 * @remarks
 * `CE` is the codec's error channel. It defaults to {@link ConfigCodecError},
 * the error of the four built-in codecs; a decorated codec widens it. Under
 * `EncryptedCodec(JsonCodec, key)` it is
 * `ConfigCodecError | ConfigEncryptionError`, and the union widens with it
 * rather than flattening the decorator's failure into a codec error.
 *
 * @public
 */
export type ConfigLoadError<CE = ConfigCodecError> =
	ConfigFileNotFoundError | ConfigFileReadError | CE | ConfigValidationError;

/**
 * The failure modes of reading one known path.
 *
 * @remarks
 * Deliberately excludes {@link ConfigFileNotFoundError}: every method typed with
 * this union either takes an explicit path or treats "nothing found" as success.
 * `CE` is the codec's error channel, as on {@link ConfigLoadError}.
 *
 * @public
 */
export type ConfigReadError<CE = ConfigCodecError> = ConfigFileReadError | CE | ConfigValidationError;

/**
 * The failure modes of encoding and writing one known path.
 *
 * @remarks
 * Deliberately excludes {@link ConfigFileNotFoundError} — the path is explicit,
 * so there is nothing to discover — and {@link ConfigDefaultPathMissingError},
 * because no default path is consulted. `CE` is the codec's error channel, as
 * on {@link ConfigLoadError}.
 *
 * @public
 */
export type ConfigWriteError<CE = ConfigCodecError> = ConfigFileWriteError | CE | ConfigValidationError;

/**
 * The failure modes of {@link ConfigFileShape.encode}: everything on the write
 * path except the write itself.
 *
 * @remarks
 * Deliberately excludes {@link ConfigFileWriteError} — nothing touches the
 * filesystem — so a `--dry-run` caller's error channel is honest about that.
 * `CE` is the codec's error channel, as on {@link ConfigLoadError}.
 *
 * @public
 */
export type ConfigEncodeError<CE = ConfigCodecError> = CE | ConfigValidationError;

/**
 * Options shared by {@link ConfigFileShape.encode} and {@link ConfigFileShape.write}.
 *
 * @public
 */
export interface ConfigEncodeOptions {
	/**
	 * Text emitted **verbatim** in front of the serialized document, separated
	 * from it by exactly one newline. If `header` already ends in `"\n"`, no
	 * further newline is added.
	 *
	 * @remarks
	 * The caller owns the header's validity in the target format: `#` comment
	 * lines for TOML and YAML, `//` for JSONC. JSON has no comment syntax, so a
	 * header on a JSON codec yields an unparseable file by construction — the
	 * service does not check. The motivating case is a schema directive such as
	 * `#:schema https://example.com/config.schema.json` at the top of a TOML
	 * file, which editors read for completion and validation.
	 */
	readonly header?: string;
}

/**
 * The failure modes of {@link ConfigFileShape.save}. `CE` is the codec's error
 * channel, as on {@link ConfigLoadError}.
 *
 * @remarks
 * {@link ConfigFileReadError} arises only under
 * {@link (MergeStrategy:variable).overlay} with `saveTarget` `"source"`, where
 * `save` reads every file the chain finds to learn which file each key lives
 * in; a codec parse failure there arrives as `CE`.
 *
 * @public
 */
export type ConfigSaveError<CE = ConfigCodecError> =
	ConfigWriteError<CE> | ConfigDefaultPathMissingError | ConfigFileReadError;

/**
 * The failure modes of {@link ConfigFileShape.update}, which loads and then
 * saves. `CE` is the codec's error channel, as on {@link ConfigLoadError}.
 *
 * @public
 */
export type ConfigUpdateError<CE = ConfigCodecError> =
	ConfigLoadError<CE> | ConfigFileWriteError | ConfigDefaultPathMissingError;

/**
 * The config file service, generic over the decoded config type `A` and the
 * codec's error channel `CE`.
 *
 * @remarks
 * Error unions are narrowed per method: `loadOrDefault` cannot fail with
 * {@link ConfigFileNotFoundError} because that is the branch it handles, and
 * `discover` treats an empty result as success.
 *
 * `CE` defaults to {@link ConfigCodecError}, so a service over a built-in
 * codec never names it. A service over a decorated codec —
 * `EncryptedCodec(...)`, `ConfigMigration.make(...)` — names the decorator's
 * widened error here, and every codec-facing method carries it.
 *
 * @public
 */
export interface ConfigFileShape<A, CE = ConfigCodecError> {
	/** Discover, decode and merge the highest-priority config source. */
	readonly load: Effect.Effect<A, ConfigLoadError<CE>>;
	/** Read, decode and validate one explicit path. */
	readonly loadFrom: (path: string) => Effect.Effect<A, ConfigReadError<CE>>;
	/**
	 * Every source the resolver chain found, in priority order. Empty is success.
	 *
	 * @remarks
	 * A found-but-corrupt source ABORTS discovery with a typed error rather than
	 * being silently skipped: silently skipping a corrupt file would mean running
	 * on the wrong config. This is deliberate.
	 */
	readonly discover: Effect.Effect<ReadonlyArray<ConfigSource<A>>, ConfigReadError<CE>>;
	/**
	 * Like {@link ConfigFileShape.load}, but yields `defaultValue` when nothing is found.
	 *
	 * @remarks
	 * `defaultValue` is returned as-is: neither the schema nor `options.validate`
	 * is applied to it. It is trusted caller input, not a discovered document.
	 */
	readonly loadOrDefault: (defaultValue: A) => Effect.Effect<A, ConfigReadError<CE>>;
	/** Decode and validate an in-memory value. */
	readonly validate: (value: unknown) => Effect.Effect<A, ConfigValidationError>;
	/**
	 * Encode `value` to its serialized text without writing anything.
	 *
	 * @remarks
	 * Produces byte-for-byte what `write(value, path, options)` puts on disk —
	 * the primitive for `--dry-run` and "show me the file" callers. Emits no
	 * event, because nothing was written. A codec failure here carries no
	 * `path`, and a validation failure's `path` is `Option.none()`: there is no
	 * file to name.
	 */
	readonly encode: (value: A, options?: ConfigEncodeOptions) => Effect.Effect<string, ConfigEncodeError<CE>>;
	/**
	 * Encode `value` and write it to an explicit `path`.
	 *
	 * @remarks
	 * Does **not** create the parent directory — that is
	 * {@link ConfigFileShape.save}'s job, and the distinction is load-bearing:
	 * `write` targets a path the caller already vouched for. `options` are the
	 * same as {@link ConfigFileShape.encode}'s, so the two stay in lockstep.
	 */
	readonly write: (value: A, path: string, options?: ConfigEncodeOptions) => Effect.Effect<void, ConfigWriteError<CE>>;
	/**
	 * Resolve the write target, `mkdir -p` its parent, encode `value` into it,
	 * and return the path written.
	 *
	 * @remarks
	 * The target follows {@link ConfigFileOptions.saveTarget}: `defaultPath`,
	 * or under `"source"` (the default for `firstMatch`) the first file the
	 * resolver chain finds, falling back to `defaultPath`.
	 *
	 * Under {@link (MergeStrategy:variable).overlay} `"source"` is the default
	 * and means each key back to the file it came from: `save` reads every file
	 * the chain finds, rewrites only those whose keys changed, and returns the
	 * highest-priority one it wrote (the highest-priority file when nothing
	 * changed).
	 */
	readonly save: (value: A) => Effect.Effect<string, ConfigSaveError<CE>>;
	/**
	 * Load the current value, apply `fn`, {@link ConfigFileShape.save} the result
	 * and return it.
	 *
	 * @remarks
	 * With `defaultValue` the load cannot fail with
	 * {@link ConfigFileNotFoundError}; without it, it can.
	 *
	 * The result goes where {@link ConfigFileOptions.saveTarget} says: under
	 * `"source"` (the default for `firstMatch`) back to the highest-priority
	 * file the load read, or `defaultPath` when the load found none and fell
	 * back to `defaultValue`; under `"default"` to `defaultPath`. Under
	 * {@link (MergeStrategy:variable).overlay} `"source"` splits the result
	 * back by file, as {@link ConfigFileShape.save} does, and emits one
	 * `Updated` per file written.
	 */
	readonly update: (fn: (current: A) => A, defaultValue?: A) => Effect.Effect<A, ConfigUpdateError<CE>>;
}

/**
 * Options for {@link ConfigFile.layer}.
 *
 * @remarks
 * `RR` is the union of the resolvers' requirements. It flows into the layer's
 * `R` rather than being cast away.
 *
 * `CE` is the codec's error channel, inferred from `codec`. It defaults to
 * {@link ConfigCodecError}; a decorated codec widens it, and the service's
 * error unions widen with it.
 *
 * @public
 */
export interface ConfigFileOptions<A, I, RR, CE = ConfigCodecError> {
	/**
	 * The schema every discovered document is decoded through.
	 *
	 * @remarks
	 * `Schema.Codec<A, I>` rather than the one-parameter `Schema.Schema<A>`,
	 * because the encoded form `I` matters on the write path. Its decoding and
	 * encoding service channels default to `never`, keeping `decode` free of
	 * requirements.
	 */
	readonly schema: Schema.Codec<A, I>;
	/**
	 * How file content becomes an unknown document, and back.
	 *
	 * @remarks
	 * Any `ConfigCodec<CE>`, decorated ones included: an
	 * `EncryptedCodec(JsonCodec, key)` or a `ConfigMigration.make(...)` codec
	 * goes here directly.
	 */
	readonly codec: ConfigCodec<CE>;
	/** The resolver chain, in priority order. */
	readonly resolvers: ReadonlyArray<ConfigResolver<RR>>;
	/** How several discovered sources become one value. */
	readonly strategy: MergeStrategy<A>;
	/** An optional caller-supplied check run after schema decoding. */
	readonly validate?: (value: A) => Effect.Effect<A, ConfigValidationError>;
	/**
	 * Parse options threaded into every schema decode this performs.
	 *
	 * @remarks
	 * The field that matters here is `onExcessProperty`. It defaults to
	 * `"ignore"` in core, so a document's unknown keys are dropped silently and
	 * a loader cannot report a typo'd section — or enforce a field this schema
	 * deliberately removed. `{ onExcessProperty: "error" }` turns both into a
	 * {@link ConfigValidationError} whose issue names the offending path.
	 *
	 * It cannot be expressed with {@link ConfigFileOptions.validate}: that runs
	 * on the *decoded* value, by which point the excess keys are already gone.
	 *
	 * Keys covered by a `Schema.StructWithRest` rest are not excess, so a schema
	 * that deliberately admits a pass-through section keeps working under
	 * `"error"`.
	 *
	 * Absent, nothing changes: core's defaults apply.
	 *
	 * Pair it with `errors: "all"`. Core defaults to `"first"`, which for a
	 * *loader* means a file with three typos surfaces one per run — fix,
	 * re-run, discover the next. The extra work only happens on a document
	 * that is already failing.
	 */
	readonly parseOptions?: SchemaAST.ParseOptions;
	/**
	 * Where {@link ConfigFileShape.save} writes when given no explicit path.
	 *
	 * @remarks
	 * Its requirements join the resolvers' in `RR` and flow into the layer's `R`.
	 *
	 * When absent, `save` and `update` fail with
	 * {@link ConfigDefaultPathMissingError}.
	 */
	readonly defaultPath?: Effect.Effect<string, never, RR>;
	/**
	 * Where {@link ConfigFileShape.save} and {@link ConfigFileShape.update}
	 * write: `"default"` always writes `defaultPath`; `"source"` writes the
	 * highest-priority file the resolver chain finds, and `defaultPath` only
	 * when it finds none.
	 *
	 * @remarks
	 * Unset, it follows the strategy.
	 * {@link (MergeStrategy:variable).firstMatch} defaults to `"source"`:
	 * the file that was read is the file in effect, so writing anywhere else
	 * puts the change in a file the next run does not read (or creates a
	 * second, competing config). {@link (MergeStrategy:variable).layeredMerge}
	 * and any custom strategy default to `"default"`. A custom strategy is
	 * matched by its `name`, so one that calls itself `"first-match"` takes
	 * `firstMatch`'s default.
	 *
	 * Pin `"default"` when the program writes state of its own rather than
	 * the user's settings: under `"source"` a write can land in a file found
	 * by walking up, such as a project file checked into a repository.
	 *
	 * `update` writes to the first source of the load it just ran, under its
	 * lock. `save` runs the resolver chain's lookups to find the target and
	 * reads no file. With nothing found and no `defaultPath`, both fail with
	 * {@link ConfigDefaultPathMissingError}, as under `"default"`.
	 *
	 * Under {@link (MergeStrategy:variable).layeredMerge}, `update`'s value
	 * is the merge of every source, so `"source"` writes the lower layers'
	 * values into the top file. That is the same flattening `"default"` does
	 * into `defaultPath`, but in a file the user reads; pair `"source"` with
	 * {@link (MergeStrategy:variable).firstMatch} when each file should keep
	 * only its own keys.
	 */
	readonly saveTarget?: "default" | "source";
	/**
	 * What a symbolic link at the file `save` and `update` write means, as on
	 * the `links` option of `AtomicFile.write`. Defaults to `"follow"`.
	 *
	 * @remarks
	 * `"follow"` writes the file behind the link and keeps the link;
	 * `"replace"` replaces the link itself with a regular file and never
	 * touches what it pointed to: choose it when the config may live in a
	 * checkout nobody has reviewed.
	 */
	readonly links?: "follow" | "replace";
	/**
	 * A directory every file `write`, `save` and `update` write must stay
	 * inside, as `AtomicFile.WriteOptions.confineTo` on `AtomicFile.write`. Unset,
	 * writes are not confined.
	 *
	 * @remarks
	 * A symbolic link at the file, or at any directory between the root and
	 * the file, refuses the write with the `AtomicFileWriteError`
	 * `AtomicFile.write` fails with (`operation: "confine"`, its own `cause` a
	 * `PermissionDenied` `PlatformError`), carried as the
	 * {@link ConfigFileWriteError}'s `cause`. Under `confineTo`, an unset
	 * `links` refuses a link at the file, `"replace"` replaces it, and
	 * `"follow"` is a defect. The parent directory `save` and `update` create
	 * is created with `AtomicFile.makeParents`, one level at a time under the
	 * same rule, so a linked parent creates no directory outside the root; the
	 * root itself must exist. Reads are not
	 * confined. `AtomicFile.checkConfined` answers the same check ahead of the
	 * write.
	 */
	readonly confineTo?: string;
	/**
	 * The opt-in event hook. Pass the `ConfigEvents` class itself.
	 *
	 * @remarks
	 * A **key**, not an instance: the service is looked up in the ambient context
	 * at call time with `Effect.serviceOption`, so it never enters the layer's
	 * `R`. When this is omitted, `emit` is `Effect.void` — it does not even
	 * perform the lookup. That is what "zero-cost when absent" means here.
	 */
	readonly events?: Context.Key<ConfigEvents, ConfigEventsShape>;
}

/**
 * Re-raise a codec failure with the file it came from attached.
 *
 * @remarks
 * A codec is handed a string and never a path, so `ConfigCodecError.path` can
 * only be filled in here, where the resolved target is in scope. An error that
 * already carries a path is left alone — a decorator codec that knew better
 * wins — and anything that is not a `ConfigCodecError` passes through
 * untouched, which is why the cast is sound: the returned value is either the
 * argument itself or a `ConfigCodecError`, and the only way a `ConfigCodecError`
 * reaches here is if `E` admits one.
 */
const withCodecPath = <E>(error: E, target: string): E =>
	error instanceof ConfigCodecError && error.path === undefined
		? (new ConfigCodecError({
				codec: error.codec,
				operation: error.operation,
				cause: error.cause,
				path: target,
			}) as E)
		: error;

/**
 * Put `header` in front of `document`, separated by exactly one newline.
 *
 * A header that already ends in a newline is not given another — a caller who
 * built the line with a trailing `"\n"` and one who did not get the same file.
 */
const prependHeader = (document: string, header: string | undefined): string =>
	header === undefined ? document : header.endsWith("\n") ? `${header}${document}` : `${header}\n${document}`;

/**
 * The raw documents a merged-strategy load read, highest priority first, and
 * the files they came from: what a write needs to put each key back where it
 * came from.
 */
interface Layers {
	readonly paths: ReadonlyArray<string>;
	readonly documents: ReadonlyArray<unknown>;
}

const makeImpl = <A, I, RR, CE>(
	options: ConfigFileOptions<A, I, RR, CE>,
	fs: FileSystem.FileSystem,
	path: Path.Path,
	resolverEnv: Context.Context<RR>,
): ConfigFileShape<A, CE> => {
	/**
	 * Publish one event, or nothing at all.
	 *
	 * @remarks
	 * Three properties hold, in order of how easy they are to lose:
	 *
	 * 1. **Zero-cost when absent.** No `events` option means `Effect.void` — no
	 *    context lookup, no `DateTime.now`.
	 * 2. **Never a requirement.** `Effect.serviceOption` reads the ambient context
	 *    without adding to `R`, so wiring events cannot change a layer's type.
	 * 3. **Never fatal.** A subscriber's hub is consumer-supplied code. It cannot
	 *    FAIL — `PubSub.publish` has no error channel — but it CAN throw, and
	 *    `catchDefect` absorbs that; interruption is deliberately left to
	 *    propagate, because a config load that is being interrupted must stay
	 *    interrupted.
	 */
	const emit = (payload: ConfigEventPayload): Effect.Effect<void> =>
		options.events === undefined
			? Effect.void
			: Effect.serviceOption(options.events).pipe(
					Effect.flatMap(
						Option.match({
							onNone: () => Effect.void,
							onSome: (svc) =>
								Effect.gen(function* () {
									const timestamp = yield* DateTime.now;
									yield* PubSub.publish(svc.events, new ConfigEvent({ timestamp, event: payload }));
								}),
						}),
					),
					Effect.catchDefect((defect) => Effect.logDebug("ConfigEvents.emit: consumer hub raised a defect", defect)),
				);

	/** The public, path-and-resolver view of the sources that fed a load. */
	const sourceRefs = (
		sources: ReadonlyArray<ConfigSource<A>>,
	): ReadonlyArray<{ readonly path: string; readonly resolver: string }> =>
		sources.map((s) => ({ path: s.path, resolver: s.resolver }));

	const decode = (parsed: unknown, at: Option.Option<string>): Effect.Effect<A, ConfigValidationError> =>
		Schema.decodeUnknownEffect(options.schema)(parsed, options.parseOptions).pipe(
			// Normalize the schema failure at the boundary. Never leak SchemaError
			// deeper, never stringify it — carry its structured issue tree instead.
			Effect.catchTag("SchemaError", (error) =>
				Effect.fail(new ConfigValidationError({ path: at, issue: error.issue })),
			),
		);

	const runValidate = (value: A): Effect.Effect<A, ConfigValidationError> =>
		options.validate ? options.validate(value) : Effect.succeed(value);

	/**
	 * Read and parse one file, announcing the parse. Shared by `loadFrom` and the
	 * merged-decode path, which parses every file before decoding any.
	 */
	const readDocument = (target: string): Effect.Effect<unknown, ConfigFileReadError | CE> =>
		Effect.gen(function* () {
			const raw = yield* fs
				.readFileString(target)
				.pipe(Effect.mapError((cause) => new ConfigFileReadError({ path: target, cause })));
			const parsed = yield* options.codec.parse(raw).pipe(
				Effect.mapError((error) => withCodecPath(error, target)),
				Effect.tapError((error) => emit({ _tag: "ParseFailed", path: target, codec: options.codec.name, error })),
			);
			yield* emit({ _tag: "Parsed", path: target, codec: options.codec.name });
			return parsed;
		});

	/** Whether the strategy merges raw documents and decodes once (`MergeStrategy.overlay`). */
	const mergeFirst = options.strategy.decode === "merged";

	/**
	 * Decode the merge of the layers' documents once, attributing every issue to
	 * the file its value came from.
	 */
	const decodeMerged = ({ documents, paths }: Layers): Effect.Effect<A, ConfigValidationError> => {
		const top = paths[0] as string;
		return Schema.decodeUnknownEffect(options.schema)(mergeDocuments(documents), options.parseOptions).pipe(
			Effect.catchTag("SchemaError", (error) => {
				const origins = issuePaths(error.issue).map((at) => {
					const origin = originOf(documents, at);
					return ConfigIssueOrigin.make({
						path: at.map((key) => (typeof key === "number" ? key : String(key))),
						file: paths[origin.index] as string,
						missing: origin.missing,
					});
				});
				return Effect.fail(
					new ConfigValidationError({
						path: Option.some(origins[0]?.file ?? top),
						issue: error.issue,
						origins,
					}),
				);
			}),
			Effect.flatMap(runValidate),
			Effect.tapError((error) =>
				emit({ _tag: "ValidationFailed", path: Option.getOrElse(error.path, () => top), error }),
			),
			Effect.tap(() => emit({ _tag: "Validated", path: top })),
		);
	};

	const loadFrom = Effect.fn("effected.config_file.ConfigFile.loadFrom")(function* (target: string) {
		const parsed = yield* readDocument(target);

		// Schema decoding and the caller's `validate` are one validation step from a
		// subscriber's point of view: both answer "is this document acceptable?".
		const validated = yield* Effect.gen(function* () {
			const decoded = yield* decode(parsed, Option.some(target));
			return yield* runValidate(decoded);
		}).pipe(Effect.tapError((error) => emit({ _tag: "ValidationFailed", path: target, error })));
		yield* emit({ _tag: "Validated", path: target });

		return validated;
	}, SpanSeal.seal);

	/**
	 * Run the resolver chain, reading each file it finds as `read` says. Shared
	 * by `discover` (which decodes) and `save` under the merged strategy (which
	 * needs the raw documents only).
	 */
	const probeChain = <T, E>(read: (target: string) => Effect.Effect<T, E>) =>
		Effect.gen(function* () {
			const sources: Array<{
				readonly path: string;
				readonly resolver: string;
				readonly match: ConfigMatch;
				readonly read: T;
			}> = [];
			const candidates: Array<string> = [];
			for (const resolver of options.resolvers) {
				// `resolve` cannot fail — the absorption contract — so no error handling here.
				// `resolveProbe` is the same lookup carrying its own detail plus the
				// paths it checked; a resolver that omits it degrades to `resolveMatch`,
				// then to a bare-path match, contributing no candidates — the mirror of
				// `ConfigSource.match` degrading when `resolveMatch` is absent.
				let found: Option.Option<ConfigMatch>;
				if (resolver.resolveProbe !== undefined) {
					const probe: ConfigProbe = yield* Effect.provide(resolver.resolveProbe, resolverEnv);
					found = probe.match;
					// Only a miss consumes the probe list: on a hit the prefix says which
					// candidate won, which `ConfigMatch` already reports in full.
					if (Option.isNone(found)) {
						candidates.push(...probe.probed);
					}
				} else if (resolver.resolveMatch !== undefined) {
					found = yield* Effect.provide(resolver.resolveMatch, resolverEnv);
				} else {
					found = Option.map(yield* Effect.provide(resolver.resolve, resolverEnv), (path) => ({ path }));
				}
				if (Option.isSome(found)) {
					const match = found.value;
					const target = match.path;
					// Emitted before the read, so a corrupt file is still reported as found.
					yield* emit({ _tag: "Discovered", path: target, resolver: resolver.name });
					sources.push({ path: target, resolver: resolver.name, match, read: yield* read(target) });
				}
			}
			return { found: sources, candidates };
		});

	/**
	 * Every source, decoded. Under the merged strategy each file is parsed, the
	 * documents merged and decoded once, and every source carries that value;
	 * `layers` then holds the raw documents, for a write that splits by file.
	 */
	const discover = Effect.fn("effected.config_file.ConfigFile.discover")(function* () {
		if (!mergeFirst) {
			const { found, candidates } = yield* probeChain(loadFrom);
			const sources: Array<ConfigSource<A>> = found.map(({ read, ...source }) => ({ ...source, value: read }));
			return { sources, candidates, layers: Option.none<Layers>() };
		}
		const { found, candidates } = yield* probeChain(readDocument);
		if (found.length === 0) {
			return { sources: [] as Array<ConfigSource<A>>, candidates, layers: Option.none<Layers>() };
		}
		const layers: Layers = { paths: found.map((source) => source.path), documents: found.map((source) => source.read) };
		const value = yield* decodeMerged(layers);
		const sources: Array<ConfigSource<A>> = found.map(({ read, ...source }) => ({ ...source, value, document: read }));
		return { sources, candidates, layers: Option.some(layers) };
	}, SpanSeal.seal);

	const searched = options.resolvers.map((r) => r.name);

	/**
	 * Merge the discovered sources and announce the result. Shared by `load` and
	 * `loadOrDefault`, so the two cannot drift apart.
	 *
	 * Both events carry EVERY contributing source, because under `layeredMerge`
	 * all of them contributed.
	 */
	const mergeAndEmit = (sources: NonEmptySources<A>): Effect.Effect<A> =>
		Effect.gen(function* () {
			const value = yield* options.strategy.resolve(sources);
			const refs = sourceRefs(sources);
			yield* emit({ _tag: "Resolved", sources: refs, strategy: options.strategy.name });
			yield* emit({ _tag: "Loaded", sources: refs });
			return value;
		});

	/**
	 * `load`, also reporting the highest-priority source's path. `update` needs
	 * the path its own load read, so `saveTarget: "source"` writes where it
	 * read. Not an `Effect.fn`: the public boundaries that call it open the span.
	 */
	const loadWithSource = (): Effect.Effect<
		{ readonly value: A; readonly source: string; readonly layers: Option.Option<Layers> },
		ConfigLoadError<CE>
	> =>
		Effect.gen(function* () {
			const { sources, candidates, layers } = yield* discover();
			const [first] = sources;
			if (first === undefined) {
				yield* emit({ _tag: "NotFound" });
				return yield* Effect.fail(new ConfigFileNotFoundError({ searched, candidates }));
			}
			// Guarded by the check above; TypeScript cannot narrow Array<T> to [T, ...T[]].
			const value = yield* mergeAndEmit(sources as unknown as NonEmptySources<A>);
			return { value, source: first.path, layers };
		});

	/** `loadOrDefault`, also reporting the highest-priority source's path when there is one. */
	const loadOrDefaultWithSource = (
		defaultValue: A,
	): Effect.Effect<
		{ readonly value: A; readonly source: Option.Option<string>; readonly layers: Option.Option<Layers> },
		ConfigReadError<CE>
	> =>
		Effect.gen(function* () {
			const { sources, layers } = yield* discover();
			const [first] = sources;
			if (first === undefined) {
				yield* emit({ _tag: "NotFound" });
				return { value: defaultValue, source: Option.none(), layers: Option.none() };
			}
			// Guarded by the check above; TypeScript cannot narrow Array<T> to [T, ...T[]].
			const value = yield* mergeAndEmit(sources as unknown as NonEmptySources<A>);
			return { value, source: Option.some(first.path), layers };
		});

	const load = Effect.fn("effected.config_file.ConfigFile.load")(function* () {
		return (yield* loadWithSource()).value;
	}, SpanSeal.seal);

	const loadOrDefault = Effect.fn("effected.config_file.ConfigFile.loadOrDefault")(function* (defaultValue: A) {
		return (yield* loadOrDefaultWithSource(defaultValue)).value;
	}, SpanSeal.seal);

	/**
	 * Whether `save` and `update` write to the source they found rather than `defaultPath`. Unset, it follows the
	 * strategy: `firstMatch` writes the file that is in effect; `overlay` writes each key back to its own file;
	 * `layeredMerge` and any custom strategy write `defaultPath`, where the merged value flattens least harmfully.
	 */
	const toSource =
		(options.saveTarget ?? (options.strategy.name === "first-match" || mergeFirst ? "source" : "default")) === "source";

	/**
	 * The first path the resolver chain finds, by lookup alone: no file is read,
	 * so `save` gains no read or decode failure. Every resolver's `resolve` is
	 * total by contract.
	 */
	const locate: Effect.Effect<Option.Option<string>> = Effect.gen(function* () {
		for (const resolver of options.resolvers) {
			const found = yield* Effect.provide(resolver.resolve, resolverEnv);
			if (Option.isSome(found)) return found;
		}
		return Option.none<string>();
	});

	const validate = Effect.fn("effected.config_file.ConfigFile.validate")(function* (value: unknown) {
		const decoded = yield* decode(value, Option.none());
		return yield* runValidate(decoded);
	}, SpanSeal.seal);

	/**
	 * Schema-encode, stringify, and prepend the header. Shared by `encode`,
	 * `write` and `save`. Not an `Effect.fn`: it is internal, and the public
	 * boundaries that call it already open a span.
	 *
	 * `target` is the file this text is destined for, when there is one. It is
	 * only ever used to NAME the file in an error — `encode` passes `none` and
	 * its errors honestly carry no path.
	 *
	 * `onCodecFailure` observes a failure of the codec's `stringify` step and
	 * nothing else. The codec's error type is the caller's `CE`, which may be a
	 * decorator's widened union, so a codec failure cannot be recognized by tag
	 * after the fact — it is observed where it happens.
	 */
	const encodeTo = (
		value: A,
		target: Option.Option<string>,
		encodeOptions: ConfigEncodeOptions | undefined,
		onCodecFailure: (error: CE) => Effect.Effect<void>,
	): Effect.Effect<string, ConfigEncodeError<CE>> =>
		Effect.gen(function* () {
			const encoded = yield* encodeValue(value, target);
			const serialized = yield* stringifyDocument(encoded, target, onCodecFailure);
			return prependHeader(serialized, encodeOptions?.header);
		});

	/** Schema-encode `value`, normalizing the failure as `decode` does: the structured issue, never a string. */
	const encodeValue = (value: A, target: Option.Option<string>): Effect.Effect<unknown, ConfigValidationError> =>
		Schema.encodeEffect(options.schema)(value).pipe(
			Effect.catchTag("SchemaError", (error) =>
				Effect.fail(new ConfigValidationError({ path: target, issue: error.issue })),
			),
		);

	/** Run the codec's `stringify`, naming `target` on a failure and reporting it to `onCodecFailure`. */
	const stringifyDocument = (
		document: unknown,
		target: Option.Option<string>,
		onCodecFailure: (error: CE) => Effect.Effect<void>,
	): Effect.Effect<string, CE> =>
		options.codec.stringify(document).pipe(
			Effect.mapError((error) =>
				Option.match(target, { onNone: () => error, onSome: (file) => withCodecPath(error, file) }),
			),
			Effect.tapError(onCodecFailure),
		);

	/** The write-path codec failure observer: a `StringifyFailed` event. */
	const reportStringifyFailure = (error: CE): Effect.Effect<void> =>
		emit({ _tag: "StringifyFailed", codec: options.codec.name, error });

	/** Replace `target` with `text` atomically, under the configured link and confinement rules. */
	const writeText = (target: string, text: string): Effect.Effect<void, ConfigFileWriteError> =>
		AtomicFile.write(target, text, {
			...(options.links !== undefined && { links: options.links }),
			...(options.confineTo !== undefined && { confineTo: options.confineTo }),
		}).pipe(
			Effect.provideService(FileSystem.FileSystem, fs),
			Effect.provideService(Path.Path, path),
			Effect.mapError((cause) => new ConfigFileWriteError({ path: target, cause })),
		);

	/**
	 * Under the merged strategy, write `value` back split by file: each key to
	 * the file it came from (`splitDocument`), and only the files whose document
	 * changed. Returns the paths written, highest priority first. Emits nothing,
	 * like `saveTo`.
	 */
	const writeLayers = (value: A, layers: Layers): Effect.Effect<ReadonlyArray<string>, ConfigWriteError<CE>> =>
		Effect.gen(function* () {
			const top = layers.paths[0] as string;
			const encoded = yield* encodeValue(value, Option.some(top));
			const split = splitDocument(layers.documents, encoded, options.strategy.newKeys ?? "highest");
			const written: Array<string> = [];
			for (let i = 0; i < split.length; i++) {
				// `splitDocument` hands back an untouched file's document by reference.
				if (split[i] === layers.documents[i]) continue;
				const target = layers.paths[i] as string;
				const text = yield* stringifyDocument(split[i], Option.some(target), reportStringifyFailure);
				yield* writeText(target, text);
				written.push(target);
			}
			return written;
		});

	/**
	 * `encodeTo` a known file, then write it. Shared by `write` and `save`.
	 *
	 * `StringifyFailed` is emitted HERE, not in `encodeTo`: it is a write-path
	 * event, and `encode` promises to publish nothing. A subscriber counting
	 * failed writes must not see a dry run's codec failure.
	 */
	const encodeAndWrite = (
		value: A,
		target: string,
		encodeOptions?: ConfigEncodeOptions,
	): Effect.Effect<void, ConfigWriteError<CE>> =>
		Effect.gen(function* () {
			const serialized = yield* encodeTo(value, Option.some(target), encodeOptions, reportStringifyFailure);
			yield* writeText(target, serialized);
		});

	// No event: nothing was written.
	const encode = Effect.fn("effected.config_file.ConfigFile.encode")(function* (
		value: A,
		encodeOptions?: ConfigEncodeOptions,
	) {
		return yield* encodeTo(value, Option.none(), encodeOptions, () => Effect.void);
	}, SpanSeal.seal);

	/**
	 * Resolve `defaultPath`, `mkdir -p` its parent and write. Shared by `save`
	 * and `update`, and — crucially — emits nothing.
	 *
	 * `update` must not call the public `save`, or one `update` would publish
	 * `Saved` as well as `Updated`. Event granularity is per-operation, so the
	 * emitting boundary sits in the public method, never in the shared internals
	 * it delegates to.
	 */
	const saveTo = (value: A, source: Option.Option<string>): Effect.Effect<string, ConfigSaveError<CE>> =>
		Effect.gen(function* () {
			let target: string;
			if (Option.isSome(source)) {
				target = source.value;
			} else {
				const configured = options.defaultPath;
				if (configured === undefined) return yield* Effect.fail(new ConfigDefaultPathMissingError({}));
				// `defaultPath`'s requirements are `RR`, satisfied by the same context the
				// resolvers use. No cast needed.
				target = yield* Effect.provide(configured, resolverEnv);
			}
			// Under confineTo, `mkdir -p` would follow a linked parent and create directories outside the root before the
			// write refused; makeParents creates each missing level under the write's own rule instead.
			const confineTo = options.confineTo;
			yield* (
				confineTo === undefined
					? fs.makeDirectory(path.dirname(target), { recursive: true })
					: AtomicFile.makeParents(target, { confineTo }).pipe(
							Effect.provideService(FileSystem.FileSystem, fs),
							Effect.provideService(Path.Path, path),
						)
			).pipe(Effect.mapError((cause) => new ConfigFileWriteError({ path: target, cause })));
			yield* encodeAndWrite(value, target);
			return target;
		});

	const write = Effect.fn("effected.config_file.ConfigFile.write")(function* (
		value: A,
		target: string,
		encodeOptions?: ConfigEncodeOptions,
	) {
		// No `makeDirectory` here, deliberately: `write` trusts the caller's path.
		yield* encodeAndWrite(value, target, encodeOptions);
		yield* emit({ _tag: "Written", path: target });
	}, SpanSeal.seal);

	/**
	 * The raw documents of every file the chain finds, for a `save` that splits by
	 * file. `none` when nothing was found, so `save` falls back to `defaultPath`.
	 */
	const readLayers: Effect.Effect<Option.Option<Layers>, ConfigFileReadError | CE> = Effect.map(
		probeChain(readDocument),
		({ found }) =>
			found.length === 0
				? Option.none()
				: Option.some({ paths: found.map((source) => source.path), documents: found.map((source) => source.read) }),
	);

	const save = Effect.fn("effected.config_file.ConfigFile.save")(function* (value: A) {
		if (toSource && mergeFirst) {
			const layers = yield* readLayers;
			if (Option.isSome(layers)) {
				const written = yield* writeLayers(value, layers.value);
				for (const file of written) yield* emit({ _tag: "Saved", path: file });
				return written[0] ?? (layers.value.paths[0] as string);
			}
		}
		const target = yield* saveTo(value, toSource ? yield* locate : Option.none());
		yield* emit({ _tag: "Saved", path: target });
		return target;
	}, SpanSeal.seal);

	/**
	 * Serializes `update`'s read-modify-write. One permit, one service instance.
	 *
	 * @remarks
	 * `update` is load → transform → save. Without a lock, two concurrent calls
	 * both read the old document across the read's async boundary and both write
	 * their own transform of it, so one caller's change is silently lost. The
	 * lock covers the whole critical section, not just the write.
	 *
	 * This guards a single service instance in a single process. It is not a file
	 * lock: another process writing the same path concurrently can still clobber.
	 */
	const updateLock = Semaphore.makeUnsafe(1);

	const update = Effect.fn("effected.config_file.ConfigFile.update")(function* (
		fn: (current: A) => A,
		defaultValue?: A,
	) {
		return yield* updateLock.withPermits(1)(
			Effect.gen(function* () {
				const current =
					defaultValue !== undefined
						? yield* loadOrDefaultWithSource(defaultValue)
						: yield* Effect.map(loadWithSource(), (loaded) => ({ ...loaded, source: Option.some(loaded.source) }));
				const updated = fn(current.value);
				if (toSource && Option.isSome(current.layers)) {
					const written = yield* writeLayers(updated, current.layers.value);
					for (const file of written) yield* emit({ _tag: "Updated", path: file });
					return updated;
				}
				// `saveTo`, not `save`: calling the public method would leak its `Saved`.
				const target = yield* saveTo(updated, toSource ? current.source : Option.none());
				yield* emit({ _tag: "Updated", path: target });
				return updated;
			}),
		);
	}, SpanSeal.seal);

	return {
		load: load(),
		loadFrom,
		discover: Effect.map(discover(), (found) => found.sources),
		loadOrDefault,
		validate,
		encode,
		write,
		save,
		update,
	};
};

/**
 * Options for {@link ConfigFile.testLayer}.
 *
 * @remarks
 * Deliberately has no `resolvers`: `testLayer` synthesizes one
 * {@link (ConfigResolver:class).staticDir} per seeded file, in `files`
 * insertion order, so the first key wins under
 * {@link (MergeStrategy:variable).firstMatch}.
 *
 * It also has no `defaultPath`. Nothing in the temp directory is a defensible
 * default write target, so `save` and `update` fail with
 * {@link ConfigDefaultPathMissingError} under this layer — the honest answer —
 * unless the write target is `"source"` (the default under `firstMatch`) and
 * a seeded file was found, which they then write. Otherwise exercise the
 * write path with {@link ConfigFile.layer}.
 *
 * `CE` is the codec's error channel, as on {@link ConfigFileOptions}.
 *
 * @public
 */
export interface ConfigFileTestOptions<A, I, CE = ConfigCodecError> {
	/** The schema every seeded document is decoded through. */
	readonly schema: Schema.Codec<A, I>;
	/**
	 * How file content becomes an unknown document, and back.
	 *
	 * @remarks
	 * Any `ConfigCodec<CE>`, decorated ones included, exactly as on
	 * {@link ConfigFileOptions.codec}.
	 */
	readonly codec: ConfigCodec<CE>;
	/** How several discovered sources become one value. */
	readonly strategy: MergeStrategy<A>;
	/**
	 * Filenames (relative to the temp dir) mapped to their raw contents.
	 *
	 * @remarks
	 * A name may contain separators (`"nested/.apprc"`); the parent directory is
	 * created for you.
	 */
	readonly files: Record<string, string>;
	/** An optional caller-supplied check run after schema decoding. */
	readonly validate?: (value: A) => Effect.Effect<A, ConfigValidationError>;
	/**
	 * Where `save` and `update` write, as on
	 * {@link ConfigFileOptions.saveTarget}, including its strategy-dependent
	 * default.
	 *
	 * @remarks
	 * Under `"source"` they write the seeded file the load read, so the
	 * write path can be tested over this layer. With nothing found there is no
	 * `defaultPath` to fall back to, so they fail with
	 * {@link ConfigDefaultPathMissingError}.
	 */
	readonly saveTarget?: "default" | "source";
	/**
	 * What a symbolic link at the file `save` and `update` write means, as on
	 * the `links` option of `AtomicFile.write`. Defaults to `"follow"`.
	 *
	 * @remarks
	 * `"follow"` writes the file behind the link and keeps the link;
	 * `"replace"` replaces the link itself with a regular file and never
	 * touches what it pointed to: choose it when the config may live in a
	 * checkout nobody has reviewed.
	 */
	readonly links?: "follow" | "replace";
}

/**
 * Options for {@link ConfigFile.read}.
 *
 * @remarks
 * `CE` is the codec's error channel, inferred from `codec`, as on
 * {@link ConfigFileOptions}.
 *
 * @public
 */
export interface ConfigReadOptions<A, I, CE = ConfigCodecError> {
	/** The schema the document is decoded through. */
	readonly schema: Schema.Codec<A, I>;
	/**
	 * How file content becomes an unknown document.
	 *
	 * @remarks
	 * An explicit argument, never inferred from the file extension or defaulted
	 * to JSON. Naming the codec at the call site is what keeps the
	 * free-standing-codec tree-shaking guarantee: a consumer that only ever
	 * passes `JsonCodec` never references the JSONC, YAML or TOML modules, so
	 * their engines stay out of the bundle.
	 *
	 * A decorated codec (`EncryptedCodec`, `ConfigMigration.make`) is accepted,
	 * and `read`'s error channel widens to its error.
	 */
	readonly codec: ConfigCodec<CE>;
	/**
	 * Parse options for the decode, chiefly `onExcessProperty`.
	 *
	 * @remarks
	 * See {@link ConfigFileOptions.parseOptions}; it means the same thing here.
	 * Absent, core's defaults apply and unknown keys are dropped silently.
	 */
	readonly parseOptions?: SchemaAST.ParseOptions;
}

/**
 * Options for {@link ConfigFile.readAll}: {@link ConfigReadOptions} plus the
 * strategy that combines the files.
 *
 * @public
 */
export interface ConfigReadAllOptions<A, I, CE = ConfigCodecError> extends ConfigReadOptions<A, I, CE> {
	/**
	 * How the files found combine into one value, as on
	 * {@link ConfigFileOptions.strategy}.
	 *
	 * @remarks
	 * `MergeStrategy.overlay` is the usual choice: it lets a higher-priority
	 * file be partial, attributes a decode failure to the file the bad value
	 * came from (`ConfigValidationError.origins`) and gives every source its
	 * own {@link ConfigSource.document}.
	 */
	readonly strategy: MergeStrategy<A>;
}

/**
 * What {@link ConfigFile.readAll} returns: the combined value and every file
 * that fed it.
 *
 * @public
 */
export interface ConfigReadAllResult<A> {
	/** The value the strategy combined the sources into. */
	readonly value: A;
	/**
	 * Every path that existed, in the order given, highest priority first.
	 *
	 * @remarks
	 * Each source's `resolver` is `"explicit"`. Under `MergeStrategy.overlay`
	 * every `value` is the merged value and each `document` the file's own
	 * parsed document, ready for `ConfigMerge.originOf`.
	 */
	readonly sources: NonEmptySources<A>;
}

/**
 * The config file service: a per-schema service factory, its layers, and the
 * one-shot {@link ConfigFile.read} and {@link ConfigFile.readAll}.
 *
 * @public
 */
export class ConfigFile {
	private constructor() {}

	/**
	 * Create a uniquely-keyed service class for one config schema.
	 *
	 * @remarks
	 * The optional third type argument is the codec's error channel. Omit it
	 * for the built-in codecs. A service over a decorated codec names the
	 * decorator's widened error, because the key is declared before the codec
	 * is chosen and cannot infer it: wiring `EncryptedCodec(JsonCodec, key)`
	 * into a key declared without it is a compile error, since that service's
	 * methods would fail with a `ConfigEncryptionError` its type never mentions.
	 *
	 * @example
	 * ```ts
	 * class AppConfig extends ConfigFile.Service<AppConfig, AppShape>()("app/Config") {}
	 *
	 * class Secrets extends ConfigFile.Service<
	 * 	Secrets,
	 * 	SecretsShape,
	 * 	ConfigCodecError | ConfigEncryptionError
	 * >()("app/Secrets") {}
	 * ```
	 */
	static readonly Service =
		<Self, A, CE = ConfigCodecError>() =>
		<const Id extends string>(id: Id) =>
			Context.Service<Self, ConfigFileShape<A, CE>>()(id);

	/**
	 * Build the live layer for a config service class.
	 *
	 * @remarks
	 * Resolver requirements flow into the layer's `R` type: the result is
	 * `Layer<Self, never, FileSystem | Path | RR>`, so the platform services and
	 * every resolver's needs are visible at the provide site.
	 *
	 * `ConfigFile.layer` is a layer-RETURNING function, not a layer: calling it
	 * twice builds two independent service instances. Bind its result to a const
	 * and provide that const — do not call `ConfigFile.layer(...)` inline at each
	 * provide site.
	 *
	 * `tag` is a {@link ConfigFile.Service} key — its service type
	 * `ConfigFileShape<A>` for the schema's `A`. A key whose shape adds members
	 * (`ConfigFileShape<A> & { … }`) is a compile error, reported as an argument
	 * "not assignable to parameter of type 'never'", because this layer could not
	 * supply them. The check cannot see through method-syntax parameter
	 * bivariance: a member redeclared as a method with a wider parameter still
	 * compiles.
	 *
	 * @example
	 * ```ts
	 * import { ConfigFile, ConfigResolver, JsonCodec, MergeStrategy } from "@effected/config-file";
	 * import { Schema } from "effect";
	 *
	 * const AppShape = Schema.Struct({ port: Schema.Number });
	 * class AppConfig extends ConfigFile.Service<AppConfig, typeof AppShape.Type>()("app/Config") {}
	 *
	 * const AppConfigLive = ConfigFile.layer(AppConfig, {
	 * 	schema: AppShape,
	 * 	codec: JsonCodec,
	 * 	resolvers: [ConfigResolver.explicitPath("./app.config.json")],
	 * 	strategy: MergeStrategy.firstMatch<typeof AppShape.Type>(),
	 * });
	 * ```
	 */
	static readonly layer =
		// `tag` is pinned by three intersected parts. `Context.Key<Self, S>` captures the key's real shape;
		// `Context.Key<Self, ConfigFileShape<A>>` keeps `A` inferable from the key, which a bare
		// `MergeStrategy.firstMatch()` in the options needs; the conditional only checks (`NoInfer`), rejecting a
		// shape wider than ConfigFileShape<A>. It cannot see through method-syntax parameter bivariance: a member
		// redeclared as a method with a wider parameter still passes.
		<Self, A, I, RR = never, CE = ConfigCodecError, S extends ConfigFileShape<A, CE> = ConfigFileShape<A, CE>>(
			tag: Context.Key<Self, S> &
				Context.Key<Self, ConfigFileShape<A, CE>> &
				([ConfigFileShape<NoInfer<A>, NoInfer<CE>>] extends [S] ? unknown : never),
			options: ConfigFileOptions<A, I, RR, CE>,
		): Layer.Layer<Self, never, FileSystem.FileSystem | Path.Path | RR> =>
			Layer.effect(
				tag,
				Effect.gen(function* () {
					const fs = yield* FileSystem.FileSystem;
					// `save` needs `dirname`, so `Path` is required alongside `FileSystem`.
					const path = yield* Path.Path;
					const resolverEnv = yield* Effect.context<RR>();
					return makeImpl(options, fs, path, resolverEnv);
				}),
			);

	/**
	 * A scoped layer that seeds `files` into a temp directory, wires the **real**
	 * live implementation over them, and removes the directory when the scope
	 * closes.
	 *
	 * @remarks
	 * Deliberately not a mock. It delegates to the very same `makeImpl` that
	 * {@link ConfigFile.layer} uses, so tests exercise the actual codec, resolver
	 * and merge pipeline rather than a parallel implementation that can drift from
	 * it. A stubbed test layer would make every downstream test a claim about the
	 * stub instead of about the code under test.
	 *
	 * Platform-agnostic: the consumer supplies the `FileSystem` layer, and the temp
	 * directory is created through `FileSystem.makeTempDirectory` rather than
	 * `node:fs`.
	 *
	 * The temp directory is removed by a finalizer bound to the layer's own scope,
	 * so cleanup runs on release without surfacing `Scope` in the layer's
	 * requirements.
	 *
	 * `tag` takes the same `ConfigFileShape<A>` key as {@link ConfigFile.layer},
	 * with the same check: a shape that adds members is a compile error.
	 *
	 * @example
	 * ```ts
	 * const TestConfig = ConfigFile.testLayer(AppConfig, {
	 * 	schema: AppShape,
	 * 	codec: JsonCodec,
	 * 	strategy: MergeStrategy.firstMatch<AppShape>(),
	 * 	files: { ".apprc": `{"port":4242}` },
	 * }).pipe(Layer.provide(NodeServices.layer));
	 * ```
	 */
	static readonly testLayer =
		// `tag` is pinned exactly as ConfigFile.layer's is; see the note there.
		<Self, A, I, CE = ConfigCodecError, S extends ConfigFileShape<A, CE> = ConfigFileShape<A, CE>>(
			tag: Context.Key<Self, S> &
				Context.Key<Self, ConfigFileShape<A, CE>> &
				([ConfigFileShape<NoInfer<A>, NoInfer<CE>>] extends [S] ? unknown : never),
			options: ConfigFileTestOptions<A, I, CE>,
		): Layer.Layer<Self, never, FileSystem.FileSystem | Path.Path> =>
			Layer.effect(
				tag,
				Effect.gen(function* () {
					const fs = yield* FileSystem.FileSystem;
					const path = yield* Path.Path;
					// The resolvers below need exactly this context. Taking it from the
					// ambient environment avoids rebuilding it — and avoids a cast.
					const resolverEnv = yield* Effect.context<FileSystem.FileSystem | Path.Path>();

					// Failures here are test-harness defects, not config errors: die.
					const dir = yield* fs.makeTempDirectory({ prefix: "effected-config-file-" }).pipe(Effect.orDie);
					yield* Effect.addFinalizer(() => fs.remove(dir, { recursive: true }).pipe(Effect.orDie));

					for (const [name, content] of Object.entries(options.files)) {
						const target = path.join(dir, name);
						yield* fs.makeDirectory(path.dirname(target), { recursive: true }).pipe(Effect.orDie);
						yield* fs.writeFileString(target, content).pipe(Effect.orDie);
					}

					const resolvers = Object.keys(options.files).map((name) => ConfigResolver.staticDir({ dir, filename: name }));

					return makeImpl(
						{
							schema: options.schema,
							codec: options.codec,
							strategy: options.strategy,
							resolvers,
							// Conditional spread: passing `validate: undefined` explicitly is not
							// the same as omitting it.
							...(options.validate !== undefined && { validate: options.validate }),
							...(options.saveTarget !== undefined && { saveTarget: options.saveTarget }),
							...(options.links !== undefined && { links: options.links }),
						},
						fs,
						path,
						resolverEnv,
					);
				}),
			);

	/**
	 * Read, decode and validate one explicit path — no service, no layer, no tag.
	 *
	 * @remarks
	 * The one-shot form. {@link ConfigFile.layer} binds schema and codec at layer
	 * construction, which is the right model for a config file an application
	 * *has* — several candidate locations, `save`/`update`, migrations, events —
	 * and heavy for a call site that decodes one known path once, where it costs a
	 * service subclass, a layer bound to a const and a provide at the boundary.
	 * Unlike the service, `read` takes its schema per call, so one call site can
	 * read several unrelated files without a service class each.
	 *
	 * It is deliberately read-only and discovery-free: there is no resolver chain
	 * and no write path. Reach for {@link ConfigFile.layer} the moment either is
	 * wanted, rather than growing this.
	 *
	 * The error channel is `ConfigReadError` — the same narrowed union
	 * {@link ConfigFileShape.loadFrom} carries, with causes and schema issues held
	 * structurally rather than flattened into a message.
	 *
	 * @example
	 * ```ts
	 * import { ConfigFile, JsonCodec } from "@effected/config-file";
	 * import { Effect, Schema } from "effect";
	 *
	 * const MyConfig = Schema.Struct({ port: Schema.Number });
	 *
	 * // Requires `FileSystem` in `R`; provide it from a platform layer.
	 * const program = Effect.gen(function* () {
	 * 	const config = yield* ConfigFile.read("./app.config.json", {
	 * 		schema: MyConfig,
	 * 		codec: JsonCodec,
	 * 	});
	 * 	return config.port;
	 * });
	 * ```
	 */
	static readonly read = <A, I, CE = ConfigCodecError>(
		path: string,
		options: ConfigReadOptions<A, I, CE>,
	): Effect.Effect<A, ConfigReadError<CE>, FileSystem.FileSystem> =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;

			const raw = yield* fs
				.readFileString(path)
				.pipe(Effect.mapError((cause) => new ConfigFileReadError({ path, cause })));

			const parsed = yield* options.codec.parse(raw).pipe(Effect.mapError((error) => withCodecPath(error, path)));

			return yield* Schema.decodeUnknownEffect(options.schema)(parsed, options.parseOptions).pipe(
				// The same boundary normalization the service performs: never leak a
				// SchemaError outward, and carry its issue tree rather than a string.
				Effect.catchTag("SchemaError", (error) =>
					Effect.fail(new ConfigValidationError({ path: Option.some(path), issue: error.issue })),
				),
			);
		}).pipe(SpanSeal.seal, Effect.withSpan("effected.config_file.ConfigFile.read"));

	/**
	 * Read an ordered list of known paths, highest priority first, and combine
	 * them under a merge strategy — no service, no layer, no tag.
	 *
	 * @remarks
	 * The one-shot form of a resolver chain of `ConfigResolver.explicitPath`
	 * entries, for a caller that already knows its files (a committed
	 * `app.toml` and its git-ignored `app.local.toml`) and would otherwise
	 * build a service class and a layer to read them once. It runs the
	 * service's own pipeline, so it behaves as `load` and `discover` would
	 * over those resolvers: under `MergeStrategy.overlay` the documents merge
	 * before one decode, a decode failure names the file its value came from
	 * (`ConfigValidationError.origins`), and every source carries its own
	 * `document` for `ConfigMerge.originOf`.
	 *
	 * A path that does not exist is skipped, as `explicitPath` skips it,
	 * because an absent overlay file is the normal case; one that exists and
	 * cannot be read fails with {@link ConfigFileReadError}. When none exists,
	 * or `paths` is empty, it fails with {@link ConfigFileNotFoundError},
	 * whose `candidates` are the paths given.
	 *
	 * Like {@link ConfigFile.read} it is read-only and discovery-free, and the
	 * codec is an explicit argument, never inferred from a file extension.
	 * No events are published and no `validate` hook runs. It needs `Path`
	 * beside `FileSystem`, as the service does; every platform layer provides
	 * both.
	 *
	 * @example
	 * ```ts
	 * import { ConfigFile, ConfigMerge, MergeStrategy } from "@effected/config-file";
	 * import { TomlCodec } from "@effected/config-file/toml";
	 * import { Effect, Option, Schema } from "effect";
	 *
	 * const App = Schema.Struct({
	 * 	checkouts: Schema.Record(Schema.String, Schema.Struct({ repo: Schema.String, access: Schema.optionalKey(Schema.String) })),
	 * });
	 *
	 * // Requires `FileSystem` and `Path` in `R`; provide them from a platform layer.
	 * const program = Effect.gen(function* () {
	 * 	const { value, sources } = yield* ConfigFile.readAll(["./app.local.toml", "./app.toml"], {
	 * 		schema: App,
	 * 		codec: TomlCodec,
	 * 		strategy: MergeStrategy.overlay<typeof App.Type>(),
	 * 	});
	 * 	const documents = sources.map((source) => source.document);
	 * 	// The file each checkout's `repo` came from.
	 * 	return Object.keys(value.checkouts).map((name) =>
	 * 		Option.map(ConfigMerge.originOf(documents, ["checkouts", name, "repo"]), (i) => sources[i]?.path),
	 * 	);
	 * });
	 * ```
	 */
	static readonly readAll = <A, I, CE = ConfigCodecError>(
		paths: ReadonlyArray<string>,
		options: ConfigReadAllOptions<A, I, CE>,
	): Effect.Effect<ConfigReadAllResult<A>, ConfigLoadError<CE>, FileSystem.FileSystem | Path.Path> =>
		Effect.gen(function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;
			const resolverEnv = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
			const resolvers = paths.map((target) => ConfigResolver.explicitPath(target));
			const impl = makeImpl(
				{
					schema: options.schema,
					codec: options.codec,
					strategy: options.strategy,
					resolvers,
					...(options.parseOptions !== undefined && { parseOptions: options.parseOptions }),
				},
				fs,
				path,
				resolverEnv,
			);
			const sources = yield* impl.discover;
			const [first, ...rest] = sources;
			if (first === undefined) {
				return yield* Effect.fail(
					new ConfigFileNotFoundError({ searched: resolvers.map((r) => r.name), candidates: paths }),
				);
			}
			const found: NonEmptySources<A> = [first, ...rest];
			const value = yield* options.strategy.resolve(found);
			return { value, sources: found };
		}).pipe(
			SpanSeal.seal,
			Effect.withSpan("effected.config_file.ConfigFile.readAll", { attributes: { [Attr.pathCount]: paths.length } }),
		);
}
