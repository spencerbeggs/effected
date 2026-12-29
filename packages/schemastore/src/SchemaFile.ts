// The `SchemaFile` service — the package's only IO module. It reads and
// writes emitted schema documents over core `FileSystem` / `Path`, so the layer requires those services and the consumer
// provides a platform implementation (`@effect/platform-node`) at the edge.
// Mirrors `@effected/package-json`'s `PackageJsonFile` pattern.

import * as AtomicFile from "@effected/files/AtomicFile";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { CanonicalJsonError, CanonicalJsonOptions } from "./CanonicalJson.js";
import type { SchemaChange } from "./DocumentDiff.js";
import { DocumentDiff } from "./DocumentDiff.js";
import type { StoreDocument } from "./StoreDocument.js";

// ── Errors ────────────────────────────────────────────────────────────────────

/**
 * Indicates that a schema file could not be read from the filesystem (a
 * filesystem error other than not-found).
 *
 * @public
 */
export class SchemaFileReadError extends Schema.TaggedError<SchemaFileReadError>()("SchemaFileReadError", {
	/** The path that could not be read. */
	path: Schema.String,
	/** The underlying filesystem failure, preserved structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Failed to read schema file from "${this.path}"`;
	}
}

/**
 * Indicates that no schema file exists at the expected path. Carries its
 * own tag for `catchTag` routing.
 *
 * @public
 */
export class SchemaFileNotFoundError extends Schema.TaggedError<SchemaFileNotFoundError>()("SchemaFileNotFoundError", {
	/** The path where the schema file was expected. */
	path: Schema.String,
}) {
	override get message(): string {
		return `Schema file not found at "${this.path}"`;
	}
}

/**
 * Indicates that a schema file could not be written to the filesystem.
 * Narrowed to the filesystem failure only — a serialization failure
 * surfaces as its own `CanonicalJsonError`, never wrapped here.
 *
 * @remarks
 * `cause` is the failure, preserved structurally. A failed write of the file
 * itself is `@effected/files`' `AtomicFileWriteError`, whose `operation` names
 * the step that failed (`"open"` for a missing parent directory, `"rename"`
 * for the rename into place, `"confine"` for a `confineTo` refusal, …) and
 * whose own `cause` is the `PlatformError`. A failed creation of the parent
 * directory is that `PlatformError` directly.
 *
 * @public
 */
export class SchemaFileWriteError extends Schema.TaggedError<SchemaFileWriteError>()("SchemaFileWriteError", {
	/** The path that could not be written. */
	path: Schema.String,
	/**
	 * The underlying filesystem failure, preserved structurally: an `AtomicFileWriteError` for the file's write, a
	 * `PlatformError` for its parent directory.
	 */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Failed to write schema file to "${this.path}"`;
	}
}

/**
 * What {@link SchemaFileShape.write} did to the filesystem: `"written"`
 * when it wrote, `"unchanged"` when it left the file alone — reported as a
 * value so the caller decides what to surface, never a log.
 *
 * @public
 */
export type WriteOutcome = "written" | "unchanged";

/**
 * How the document being written relates to what was already on disk:
 * {@link SchemaChange} plus `"created"` for a file that did not exist, so
 * there was nothing to compare against.
 *
 * @public
 */
export type WriteChange = SchemaChange | "created";

/**
 * The result of {@link SchemaFileShape.write}: what happened to the file,
 * and what the difference MEANT.
 *
 * The two are independent on purpose. `change` answers the versioning
 * question — `"annotations"` means only prose and editor affordances moved,
 * so the document replaces its predecessor transparently and needs no new
 * {@link SchemaVersioning} version, while `"contract"` means an assertion
 * keyword moved and a consumer's document valid yesterday may be invalid
 * today. `outcome` answers only whether bytes were written, which under
 * `compare: "bytes"` can be `"written"` even when `change` is `"none"`.
 *
 * @public
 */
export interface WriteResult {
	/**
	 * Whether the file was written. **This is the authoritative answer to
	 * "did the filesystem get touched"** — always, under either `compare`
	 * mode. Do not infer it from `change`: under `compare: "bytes"` a
	 * `change` of `"none"` still writes.
	 */
	readonly outcome: WriteOutcome;
	/** What differs between the previous content and the new document. */
	readonly change: WriteChange;
}

/**
 * The result of {@link SchemaFileShape.check}: the same two answers
 * {@link WriteResult} carries, for a call that touched nothing.
 *
 * `wouldWrite` is `outcome`'s counterpart — it honors `compare`, so it
 * answers "would `write` do anything with these same options", which
 * `change` alone cannot under `compare: "bytes"`.
 *
 * @public
 */
export interface CheckResult {
	/** Whether a `write` with the same options would touch the file. */
	readonly wouldWrite: boolean;
	/** What differs between the on-disk content and the new document. */
	readonly change: WriteChange;
	/** The canonical text a `write` would put on disk. */
	readonly generated: string;
	/** The file's text as it is on disk; absent when the file is missing. */
	readonly existing?: string;
}

/**
 * Options for {@link SchemaFileShape.write} and
 * {@link SchemaFileShape.check}: the {@link CanonicalJsonOptions} the
 * document serializes under, plus how `write` decides whether to touch the
 * file.
 *
 * @public
 */
export interface SchemaWriteOptions extends CanonicalJsonOptions {
	/**
	 * How `write` decides the file needs rewriting:
	 *
	 * - `"value"` (the default) — compare the parsed content. Immune to any
	 *   other tool that reformats the file, which is the common case: a repo
	 *   whose pre-commit hook runs Biome or Prettier over `*.json` would
	 *   otherwise see every run rewrite the file forever, because the
	 *   formatter's bytes never match `CanonicalJson`'s.
	 * - `"bytes"` — compare the exact text, so the file on disk is only ever
	 *   `CanonicalJson`'s own output. Choose this when the emitted bytes are
	 *   themselves the artifact and no other tool is allowed to touch them.
	 *
	 * `change` in the {@link WriteResult} is classified by content either
	 * way; this option decides only whether a byte-level difference is
	 * enough to rewrite.
	 */
	readonly compare?: "bytes" | "value";
	/**
	 * What a symbolic link at the target means when `write` writes, as on
	 * `AtomicFile.write`. Defaults to `"follow"`.
	 *
	 * @remarks
	 * `"follow"` writes the file behind the link and keeps the link;
	 * `"replace"` replaces the link itself with a regular file and never touches
	 * what it pointed to: choose it for a schema path in a checkout nobody has
	 * reviewed. The option decides how the write lands, not whether one is
	 * needed: the comparison still reads the file the link points to.
	 */
	readonly links?: "follow" | "replace";
	/**
	 * A directory `write` must stay inside, as `AtomicFile.WriteOptions.confineTo` on
	 * `AtomicFile.write`. Unset, the write is not confined.
	 *
	 * @remarks
	 * A symbolic link at the target, or at any directory between the root and
	 * the target, refuses the write with the `AtomicFileWriteError`
	 * `AtomicFile.write` fails with (`operation: "confine"`, its own `cause` a
	 * `PermissionDenied` `PlatformError`), carried as the
	 * {@link SchemaFileWriteError}'s `cause`. Under `confineTo`, an unset
	 * `links` refuses a link at the target, `"replace"` replaces it, and
	 * `"follow"` is a defect. An absent parent directory is created with
	 * `AtomicFile.makeParents`, one level at a time under the same rule, so a
	 * linked parent creates no directory outside the root; the root itself
	 * must exist.
	 *
	 * It governs the write alone. The comparison still reads the target first,
	 * and a target whose content needs no rewrite is reported `"unchanged"`
	 * without the check running; `check` writes nothing and ignores it.
	 * `AtomicFile.checkConfined` answers the check ahead of the write.
	 */
	readonly confineTo?: string;
}

/**
 * The shape of the {@link SchemaFile} service — the value produced by
 * {@link SchemaFile.make} and carried by its layer.
 *
 * @public
 */
export interface SchemaFileShape {
	/**
	 * Read a schema file's exact text (the drift-test read side: compare it
	 * against `StoreDocument.serializeResult`). Fails with
	 * `SchemaFileNotFoundError` (ENOENT) or `SchemaFileReadError` (other
	 * filesystem errors).
	 */
	readonly read: (path: string) => Effect.Effect<string, SchemaFileReadError | SchemaFileNotFoundError>;
	/**
	 * Serialize a document to canonical JSON and write it **only if the
	 * on-disk content differs** (a missing file counts as different),
	 * creating parent directories as needed. Answers a {@link WriteResult}
	 * as a value: what happened to the file, and what the difference meant.
	 * Fails with a `CanonicalJsonError` (the document does not serialize),
	 * `SchemaFileReadError` (the existing content could not be read for
	 * comparison) or `SchemaFileWriteError` (the filesystem write failed).
	 */
	readonly write: (
		path: string,
		document: StoreDocument,
		options?: SchemaWriteOptions,
	) => Effect.Effect<WriteResult, CanonicalJsonError | SchemaFileReadError | SchemaFileWriteError>;
	/**
	 * The same comparison {@link SchemaFileShape.write} makes, **without
	 * touching the filesystem** — the drift-check half of the pair, for a
	 * CI job that must assert a committed schema is current rather than
	 * regenerate it.
	 *
	 * Answers both questions the writer answers: `change` classifies the
	 * content (immune to a formatter having reflowed the committed file),
	 * and `wouldWrite` honors `compare`, so it agrees with `write` under
	 * either mode. Checking drift is `change`; predicting the writer is
	 * `wouldWrite`.
	 */
	readonly check: (
		path: string,
		document: StoreDocument,
		options?: SchemaWriteOptions,
	) => Effect.Effect<CheckResult, CanonicalJsonError | SchemaFileReadError>;
}

// JSON text to an untyped value, failing typed instead of throwing. Bound
// once at module level: each `decodeUnknownResult` call derives a decoder.
const decodeJson = Schema.decodeUnknownResult(Schema.fromJsonString(Schema.Unknown));

/**
 * Reads and writes emitted schema documents over core `FileSystem` /
 * `Path` — the package's one IO surface. The layer requires those
 * services; provide `@effect/platform-node`'s `NodeFileSystem` / `NodePath`
 * (or a bun equivalent) at the application boundary.
 *
 * `write` is write-if-changed, and by default compares **content**: an
 * unchanged document never touches the file even if another tool has
 * reformatted it, so a generator committed to a repo whose pre-commit hook
 * formats JSON does not churn on every run. It also reports what the
 * difference meant — `"annotations"` (prose only, replaces its predecessor
 * transparently) versus `"contract"` (an assertion moved, so a new
 * `SchemaVersioning` version is warranted). `check` makes the same
 * comparison without writing, which is what a CI drift job wants.
 *
 * @example
 * ```ts
 * import { SchemaFile, StoreDocument } from "@effected/schemastore";
 * import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
 * import * as NodePath from "@effect/platform-node/NodePath";
 * import { Effect, Layer, Schema } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const files = yield* SchemaFile;
 *   const document = yield* StoreDocument.fromSchema(Schema.Struct({ name: Schema.String }), {
 *     $id: "https://example.com/config.schema.json",
 *   });
 *   return yield* files.write("schemas/config.schema.json", document);
 * }).pipe(
 *   Effect.provide(SchemaFile.layer),
 *   Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer)),
 * );
 * ```
 *
 * @public
 */
export class SchemaFile extends Context.Service<SchemaFile, SchemaFileShape>()("@effected/schemastore/SchemaFile") {
	/** Build the service implementation from `FileSystem` / `Path` in context; use {@link SchemaFile.layer} to provide it. */
	static readonly make: Effect.Effect<SchemaFileShape, never, FileSystem.FileSystem | Path.Path> = Effect.gen(
		function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;

			const read = Effect.fn("effected.schemastore.SchemaFile.read")(function* (target: string) {
				// Read directly — no `exists` pre-check (that TOCTOU race reports
				// a file deleted between the two calls as SchemaFileReadError).
				// The core FileSystem fails with `PlatformError`, a wrapper class
				// whose `reason` field ALWAYS exists and holds the underlying
				// `SystemError` (tagged "NotFound", "PermissionDenied", ...) or
				// `BadArgument` (tagged "BadArgument") — verified against the
				// installed beta. Route only "NotFound" to NotFound; every other
				// reason, BadArgument included, is a typed SchemaFileReadError.
				return yield* fs
					.readFileString(target)
					.pipe(
						Effect.mapError((cause) =>
							cause.reason._tag === "NotFound"
								? SchemaFileNotFoundError.make({ path: target })
								: SchemaFileReadError.make({ path: target, cause }),
						),
					);
			}, SpanSeal.seal);

			// A missing file is simply "different" (proceed to write); any
			// other read failure — a BadArgument-reasoned PlatformError
			// included (`reason` is always present on the wrapper; its
			// "BadArgument" tag is not "NotFound") — is surfaced typed: if
			// the content cannot be compared, silently overwriting would
			// defeat the contract.
			const readForCompare = (target: string): Effect.Effect<string | undefined, SchemaFileReadError> =>
				fs
					.readFileString(target)
					.pipe(
						Effect.catch(
							(cause): Effect.Effect<string | undefined, SchemaFileReadError> =>
								cause.reason._tag === "NotFound"
									? Effect.succeed(undefined)
									: Effect.fail(SchemaFileReadError.make({ path: target, cause })),
						),
					);

			// Classify by content. Text already on disk that does not parse
			// is not a schema document at all, so there is nothing it can be
			// content-equal to: report the conservative `"contract"` and let
			// the write repair it. (Failing typed here would leave a
			// hand-corrupted generated file un-regenerable, which is worse.)
			const classify = (existing: string, text: string): SchemaChange => {
				const before = decodeJson(existing);
				const after = decodeJson(text);
				// Only the parses can fail: `DocumentDiff.classify` is total.
				return Result.isSuccess(before) && Result.isSuccess(after)
					? DocumentDiff.classify(before.success, after.success)
					: "contract";
			};

			// The one comparison both `write` and `check` answer from, so the
			// two can never disagree about the same file.
			const compare = (
				existing: string | undefined,
				text: string,
				options?: SchemaWriteOptions,
			): Pick<CheckResult, "wouldWrite" | "change"> => {
				if (existing === undefined) {
					return { wouldWrite: true, change: "created" };
				}
				const change = classify(existing, text);
				// `"value"` (the default) keeps the write-if-changed promise
				// intact in a repo whose formatter also owns the file's text.
				const wouldWrite = options?.compare === "bytes" ? existing !== text : change !== "none";
				return { wouldWrite, change };
			};

			const write = Effect.fn("effected.schemastore.SchemaFile.write")(function* (
				target: string,
				document: StoreDocument,
				options?: SchemaWriteOptions,
			) {
				const text = yield* Effect.fromResult(document.serializeResult(options));
				const existing = yield* readForCompare(target);
				const { wouldWrite, change } = compare(existing, text, options);
				if (!wouldWrite) {
					return { outcome: "unchanged", change } as const satisfies WriteResult;
				}
				const links = options?.links;
				const confineTo = options?.confineTo;
				// Under confineTo, `mkdir -p` would follow a linked parent and create directories outside the root before the
				// write refused; makeParents creates each missing level under the write's own rule instead.
				yield* (
					confineTo === undefined
						? fs.makeDirectory(path.dirname(target), { recursive: true })
						: AtomicFile.makeParents(target, { confineTo }).pipe(
								Effect.provideService(FileSystem.FileSystem, fs),
								Effect.provideService(Path.Path, path),
							)
				).pipe(Effect.mapError((cause) => SchemaFileWriteError.make({ path: target, cause })));
				yield* AtomicFile.write(target, text, {
					...(links !== undefined && { links }),
					...(confineTo !== undefined && { confineTo }),
				}).pipe(
					Effect.provideService(FileSystem.FileSystem, fs),
					Effect.provideService(Path.Path, path),
					Effect.mapError((cause) => SchemaFileWriteError.make({ path: target, cause })),
				);
				return { outcome: "written", change } as const satisfies WriteResult;
			}, SpanSeal.seal);

			const check = Effect.fn("effected.schemastore.SchemaFile.check")(function* (
				target: string,
				document: StoreDocument,
				options?: SchemaWriteOptions,
			) {
				const text = yield* Effect.fromResult(document.serializeResult(options));
				const existing = yield* readForCompare(target);
				return {
					...compare(existing, text, options),
					generated: text,
					...(existing !== undefined ? { existing } : {}),
				} satisfies CheckResult;
			}, SpanSeal.seal);

			return { read, write, check };
		},
	);

	/**
	 * The live layer. Requires core `FileSystem` / `Path`, provided by the
	 * consumer's platform implementation at the edge.
	 */
	static readonly layer: Layer.Layer<SchemaFile, never, FileSystem.FileSystem | Path.Path> = Layer.effect(
		SchemaFile,
		SchemaFile.make,
	);
}
