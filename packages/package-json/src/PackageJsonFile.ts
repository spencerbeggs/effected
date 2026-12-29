// The `PackageJsonFile` service — the only IO module. It reads and writes
// package.json over core `FileSystem` / `Path`, so the layer requires those
// services and the consumer provides a platform implementation
// (`@effect/platform-node`) at the edge. `readField` and `exportedFiles` are
// statics over the same two services, needing no layer. Resolution is not fused into `write`
// (compose `Package.resolve` explicitly).

import * as AtomicFile from "@effected/files/AtomicFile";
import type * as JsoncNode from "@effected/jsonc/JsoncNode";
import * as ByteOrderMark from "@effected/source/ByteOrderMark";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SchemaIssue from "effect/SchemaIssue";
import { substituteEveryStar, substituteFirstStar } from "./internal/exports.js";
import type { PackageFormatOptions } from "./Package.js";
import { Package, PackageDecodeError } from "./Package.js";
import type { PackageExportsError, PackageExportsManifest, PackageExportsOptions } from "./PackageExports.js";
import { ExportEntry, PackageExports } from "./PackageExports.js";
import type { PackageJsonModifyError, PackageModifyOptions } from "./PackageJsonFormat.js";
import { PackageJsonFormat, PackageJsonSyntaxError } from "./PackageJsonFormat.js";
import { PackageManifest } from "./PackageManifest.js";

// ── Errors ────────────────────────────────────────────────────────────────────

/**
 * Indicates that a package.json file could not be read from the filesystem
 * (a filesystem error other than not-found), or is larger than the caller
 * allowed, which `maxBytes` tells.
 *
 * @public
 */
export class PackageJsonReadError extends Schema.TaggedError<PackageJsonReadError>()("PackageJsonReadError", {
	/** The path that could not be read. */
	path: Schema.String,
	/** The bound the file is over, set only when that is why the read failed ({@link PackageJsonFile.readField}). */
	maxBytes: Schema.optionalKey(Schema.Number),
	/** The underlying failure, preserved structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		const why = this.maxBytes === undefined ? "" : `: it is larger than ${this.maxBytes} bytes`;
		return `Failed to read package.json from "${this.path}"${why}`;
	}
}

/**
 * Indicates that no package.json file exists at the expected path. Carries its
 * own tag for `catchTag` routing.
 *
 * @public
 */
export class PackageJsonNotFoundError extends Schema.TaggedError<PackageJsonNotFoundError>()(
	"PackageJsonNotFoundError",
	{
		/** The path where package.json was expected. */
		path: Schema.String,
	},
) {
	override get message(): string {
		return `package.json not found at "${this.path}"`;
	}
}

/**
 * Indicates that a package.json file's contents are not valid JSON.
 *
 * @public
 */
export class PackageJsonParseError extends Schema.TaggedError<PackageJsonParseError>()("PackageJsonParseError", {
	/** The path whose contents failed to parse as JSON. */
	path: Schema.String,
	/**
	 * The underlying failure, preserved structurally: `read` and `readManifest` carry the `SyntaxError`, `modify` and
	 * `readField` a `PackageJsonSyntaxError` whose `reason` tells text that is not JSON from JSON that is not an object
	 * (`readField` carries the decoder's `TypeError` for bytes that are not UTF-8).
	 */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Failed to parse package.json at "${this.path}"`;
	}
}

/**
 * Indicates that a package.json file could not be written to the filesystem.
 * Narrowed to the filesystem-write failure only — never a resolution or encode
 * error.
 *
 * @remarks
 * `cause` is the failure, preserved structurally. A failed write of the file
 * itself is `@effected/files`' `AtomicFileWriteError`, whose `operation` names
 * the step that failed (`"open"` for a missing parent directory, `"access"`
 * for a file the caller may not write, `"confine"` for a `confineTo` refusal,
 * …) and whose own `cause` is the `PlatformError`. A failed creation of the
 * parent directory is that `PlatformError` directly.
 *
 * @public
 */
export class PackageJsonWriteError extends Schema.TaggedError<PackageJsonWriteError>()("PackageJsonWriteError", {
	/** The path that could not be written. */
	path: Schema.String,
	/**
	 * The underlying filesystem failure, preserved structurally: an `AtomicFileWriteError` for the file's write, a
	 * `PlatformError` for its parent directory.
	 */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Failed to write package.json to "${this.path}"`;
	}
}

/**
 * One surgical field edit for {@link PackageJsonFile}'s `modify`: set `value`
 * at `path`, or delete the key there when `value` is `undefined` (the
 * `@effected/jsonc` / `@effected/yaml` modify convention — deletion is spelled
 * with an explicit `value: undefined`, so it is always deliberate). The
 * {@link PackageModifyOptions} apply to this edit alone.
 *
 * @public
 */
export interface PackageFieldEdit extends PackageModifyOptions {
	/** The field path, e.g. `["packageManager"]` or `["devEngines", "runtime", "version"]`. */
	readonly path: JsoncNode.Path;
	/** The plain JSON value to write, or `undefined` to delete the target key. */
	readonly value: unknown;
}

/**
 * How {@link PackageJsonFile} writes a file, beside what it writes.
 *
 * @public
 */
export interface PackageJsonWriteOptions {
	/**
	 * What a symbolic link at the target means, as on `AtomicFile.write`.
	 * Defaults to `"follow"`.
	 *
	 * @remarks
	 * `"follow"` writes the file behind the link and keeps the link;
	 * `"replace"` replaces the link itself with a regular file and never touches
	 * what it pointed to: choose it for a manifest in a checkout nobody has
	 * reviewed.
	 */
	readonly links?: "follow" | "replace";
	/**
	 * A directory the write must stay inside, as `AtomicFile.WriteOptions.confineTo`
	 * on `AtomicFile.write`. Unset, the write is not confined.
	 *
	 * @remarks
	 * A symbolic link at the target, or at any directory between the root and
	 * the target, refuses the write with the `AtomicFileWriteError`
	 * `AtomicFile.write` fails with (`operation: "confine"`, its own `cause` a
	 * `PermissionDenied` `PlatformError`), carried as the
	 * {@link PackageJsonWriteError}'s `cause`. Under `confineTo`, an unset
	 * `links` refuses a link at the target, `"replace"` replaces it, and
	 * `"follow"` is a defect. An absent parent directory is created with
	 * `AtomicFile.makeParents`, one level at a time under the same rule, so a
	 * linked parent creates no directory outside the root; the root itself
	 * must exist. `AtomicFile.checkConfined` answers the
	 * same check ahead of the write.
	 */
	readonly confineTo?: string;
}

/**
 * Options for {@link PackageJsonFile.readField}.
 *
 * @public
 */
export interface PackageJsonReadFieldOptions {
	/**
	 * The most bytes the file may hold. Defaults to 1 MiB (1,048,576 bytes).
	 *
	 * @remarks
	 * A larger file fails {@link PackageJsonReadError} with its `maxBytes` set, and never more than one
	 * byte past the bound is read. There is no unbounded read: a value that is
	 * not a non-negative safe integer, `Infinity` included, is a defect.
	 */
	readonly maxBytes?: number;
	/**
	 * A directory the read must stay inside, as `AtomicFile.ReadBytesOptions.confineTo`
	 * on `AtomicFile.readBytes`. Unset, the read is not confined and links are
	 * followed.
	 *
	 * @remarks
	 * A path outside the root, or a symbolic link at the file or at any
	 * directory between the root and the file, is refused with
	 * {@link PackageJsonReadError}. The check runs again after the read, so
	 * content reached through a link swapped in meanwhile is not returned;
	 * `AtomicFile.readText` documents the one race that stays open off Linux.
	 */
	readonly confineTo?: string;
	/**
	 * `"resolve"` judges a confined read by real paths instead: a link that
	 * stays inside the root is followed and one that leads out is refused. Only
	 * valid with `confineTo`.
	 *
	 * @remarks
	 * A package manager that links packages into `node_modules`, as pnpm does,
	 * needs it when the root is the project and the path goes through
	 * `node_modules/<name>`.
	 */
	readonly links?: "resolve";
}

/**
 * The shape of the {@link PackageJsonFile} service — the value produced by
 * {@link PackageJsonFile.make} and carried by its layer.
 *
 * @public
 */
export interface PackageJsonFileShape {
	/**
	 * Read and decode a package.json file. Fails with `PackageJsonNotFoundError`
	 * (ENOENT), `PackageJsonReadError` (other fs errors), `PackageJsonParseError`
	 * (invalid JSON) or `PackageDecodeError` (schema decode).
	 */
	readonly read: (
		path: string,
	) => Effect.Effect<
		Package,
		PackageJsonReadError | PackageJsonNotFoundError | PackageJsonParseError | PackageDecodeError
	>;
	/**
	 * Serialize and write a package.json file. Fails with
	 * `PackageJsonWriteError`. With `indent: "preserve"` and no explicit
	 * `sourceText`, the existing file at `path` (when readable) supplies the
	 * source text whose indentation is preserved, and its byte order mark is
	 * kept. Otherwise the written file has no mark.
	 */
	readonly write: (
		path: string,
		pkg: Package,
		options?: PackageFormatOptions & PackageJsonWriteOptions,
	) => Effect.Effect<void, PackageJsonWriteError>;
	/**
	 * Read and decode a package.json file through the presence-lenient
	 * {@link PackageManifest} — the read that accepts the private
	 * workspace-root shape (`{ "private": true, "packageManager": ... }`)
	 * `read` rejects. Same error channel as `read`; a present field that does
	 * not satisfy its codec still fails as `PackageDecodeError`.
	 */
	readonly readManifest: (
		path: string,
	) => Effect.Effect<
		PackageManifest,
		PackageJsonReadError | PackageJsonNotFoundError | PackageJsonParseError | PackageDecodeError
	>;
	/**
	 * Serialize and write a {@link PackageManifest}. Fails with
	 * `PackageJsonWriteError`. Shares `write`'s `indent: "preserve"` behavior:
	 * with no explicit `sourceText`, the existing file at `path` (when
	 * readable) supplies the source text whose indentation is preserved, and
	 * its byte order mark is kept.
	 */
	readonly writeManifest: (
		path: string,
		manifest: PackageManifest,
		options?: PackageFormatOptions & PackageJsonWriteOptions,
	) => Effect.Effect<void, PackageJsonWriteError>;
	/**
	 * Apply surgical field edits to a package.json file **without decoding
	 * it**: one read, each {@link PackageFieldEdit} applied in order through
	 * `PackageJsonFormat.modifyToString`, one write — skipped when the result
	 * is byte-identical to what was read. Every byte outside the edited spans
	 * is preserved (key order, indentation, line endings, trailing newline),
	 * which is what keeps a one-field change reviewable in someone else's
	 * repository. A byte order mark is kept in the file. Succeeds with the
	 * file's final text without it, so the text parses with `JSON.parse`. A
	 * file with two leading marks is the exception: the second is content, so
	 * the edits apply but the text starts with U+FEFF and does not parse, and
	 * `read` rejects the file.
	 *
	 * Invalid JSON at `path` (or JSON that is not an object) fails as
	 * `PackageJsonParseError` — the same tag `read` uses for it. An edit that
	 * cannot be applied fails as `PackageJsonModifyError`, whether its path
	 * cannot be navigated or its value cannot be serialized (a `bigint`, a
	 * circular structure, a function or symbol); the `@effected/jsonc` error
	 * that says which is preserved on its `cause`. Nothing is written when an
	 * edit fails.
	 */
	readonly modify: (
		path: string,
		edits: ReadonlyArray<PackageFieldEdit>,
		options?: PackageJsonWriteOptions,
	) => Effect.Effect<
		string,
		| PackageJsonReadError
		| PackageJsonNotFoundError
		| PackageJsonParseError
		| PackageJsonModifyError
		| PackageJsonWriteError
	>;
}

/**
 * Reads, writes and surgically edits package.json files over core `FileSystem`
 * / `Path`. The layer requires those services; provide
 * `@effect/platform-node`'s `NodeFileSystem` / `NodePath` (or a bun equivalent)
 * at the application boundary.
 *
 * @example
 * ```ts
 * import { PackageJsonFile } from "@effected/package-json";
 * import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
 * import * as NodePath from "@effect/platform-node/NodePath";
 * import { Effect } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const files = yield* PackageJsonFile;
 *   const pkg = yield* files.read("./package.json");
 *   console.log(pkg.name);
 * }).pipe(Effect.provide(PackageJsonFile.layer), Effect.provide(NodeFileSystem.layer), Effect.provide(NodePath.layer));
 * ```
 *
 * @public
 */
export class PackageJsonFile extends Context.Service<PackageJsonFile, PackageJsonFileShape>()(
	"@effected/package-json/PackageJsonFile",
) {
	/** Build the service implementation from `FileSystem` / `Path` in context; use {@link PackageJsonFile.layer} to provide it. */
	static readonly make: Effect.Effect<PackageJsonFileShape, never, FileSystem.FileSystem | Path.Path> = Effect.gen(
		function* () {
			const fs = yield* FileSystem.FileSystem;
			const path = yield* Path.Path;

			// Read the file directly — no `exists` pre-check (that TOCTOU
			// race reports a file deleted between the two calls as
			// PackageJsonReadError). The core FileSystem fails with a
			// PlatformError whose `reason._tag` is "NotFound" for a missing file;
			// route only that to NotFound. Read as bytes because `readFileString`
			// drops a byte order mark, which an edit must put back.
			const readText = (target: string) =>
				fs.readFile(target).pipe(
					Effect.mapError((cause) =>
						cause.reason._tag === "NotFound"
							? new PackageJsonNotFoundError({ path: target })
							: new PackageJsonReadError({ path: target, cause }),
					),
					Effect.flatMap((bytes) =>
						Effect.try({
							try: () => ByteOrderMark.splitBytes(bytes),
							catch: (cause) => new PackageJsonReadError({ path: target, cause }),
						}),
					),
				);

			const readJson = (target: string) =>
				Effect.gen(function* () {
					const { text } = yield* readText(target);
					return yield* Effect.try({
						try: () => JSON.parse(text) as unknown,
						catch: (cause) => new PackageJsonParseError({ path: target, cause }),
					});
				});

			// `indent: "preserve"` with no source text in hand: detect the
			// indentation from the file being overwritten, and report its byte
			// order mark so the write keeps it. Any read failure (most commonly a
			// fresh file) falls back to the default indent and no mark.
			const withPreservedSource = (target: string, options?: PackageFormatOptions) =>
				Effect.gen(function* () {
					const unread = { format: options, bom: false };
					if (options?.indent !== "preserve" || options.sourceText !== undefined) {
						return unread;
					}
					return yield* readText(target).pipe(
						Effect.map(({ bom, text }) => ({ format: { ...options, sourceText: text }, bom })),
						Effect.orElseSucceed(() => unread),
					);
				});

			const writeText = (target: string, json: string, options?: PackageJsonWriteOptions) =>
				Effect.gen(function* () {
					const { links, confineTo } = options ?? {};
					const directory = path.dirname(target);
					// Under confineTo, `mkdir -p` would follow a linked parent and create directories outside the root before the
					// write refused; makeParents creates each missing level under the write's own rule instead.
					yield* (
						confineTo === undefined
							? fs.makeDirectory(directory, { recursive: true })
							: AtomicFile.makeParents(target, { confineTo }).pipe(
									Effect.provideService(FileSystem.FileSystem, fs),
									Effect.provideService(Path.Path, path),
								)
					).pipe(Effect.mapError((cause) => new PackageJsonWriteError({ path: target, cause })));
					yield* AtomicFile.write(target, json, {
						...(links !== undefined && { links }),
						...(confineTo !== undefined && { confineTo }),
					}).pipe(
						Effect.provideService(FileSystem.FileSystem, fs),
						Effect.provideService(Path.Path, path),
						Effect.mapError((cause) => new PackageJsonWriteError({ path: target, cause })),
					);
				});

			const read = Effect.fn("effected.package_json.PackageJsonFile.read")(function* (target: string) {
				return yield* Package.decode(yield* readJson(target));
			}, SpanSeal.seal);

			const write = Effect.fn("effected.package_json.PackageJsonFile.write")(function* (
				target: string,
				pkg: Package,
				options?: PackageFormatOptions & PackageJsonWriteOptions,
			) {
				const { links, confineTo, ...format } = options ?? {};
				const preserved = yield* withPreservedSource(target, format);
				yield* writeText(target, ByteOrderMark.restore(pkg.toJsonString(preserved.format), { bom: preserved.bom }), {
					...(links !== undefined && { links }),
					...(confineTo !== undefined && { confineTo }),
				});
			}, SpanSeal.seal);

			const readManifest = Effect.fn("effected.package_json.PackageJsonFile.readManifest")(function* (target: string) {
				return yield* PackageManifest.decode(yield* readJson(target));
			}, SpanSeal.seal);

			const writeManifest = Effect.fn("effected.package_json.PackageJsonFile.writeManifest")(function* (
				target: string,
				manifest: PackageManifest,
				options?: PackageFormatOptions & PackageJsonWriteOptions,
			) {
				const { links, confineTo, ...format } = options ?? {};
				const preserved = yield* withPreservedSource(target, format);
				yield* writeText(
					target,
					ByteOrderMark.restore(manifest.toJsonString(preserved.format), { bom: preserved.bom }),
					{
						...(links !== undefined && { links }),
						...(confineTo !== undefined && { confineTo }),
					},
				);
			}, SpanSeal.seal);

			const modify = Effect.fn("effected.package_json.PackageJsonFile.modify")(function* (
				target: string,
				edits: ReadonlyArray<PackageFieldEdit>,
				writeOptions?: PackageJsonWriteOptions,
			) {
				const { bom, text: source } = yield* readText(target);
				let text = source;
				for (const edit of edits) {
					// Each edit re-navigates the current text, so a later edit may
					// target a key an earlier one inserted; overlap cannot arise.
					const { path: fieldPath, value, ...options } = edit;
					text = yield* PackageJsonFormat.modifyToString(text, fieldPath, value, options).pipe(
						// The service's invalid-JSON tag is PackageJsonParseError,
						// whichever entry point met it — normalize the text-level
						// syntax error at this boundary.
						Effect.catchTag("PackageJsonSyntaxError", (cause) => new PackageJsonParseError({ path: target, cause })),
					);
				}
				// A no-op edit set leaves the bytes alone entirely — no write, no
				// mtime churn.
				if (text !== source) {
					yield* writeText(target, ByteOrderMark.restore(text, { bom }), writeOptions);
				}
				return text;
			}, SpanSeal.seal);

			return { read, write, readManifest, writeManifest, modify };
		},
	);

	/**
	 * The live layer. Requires core `FileSystem` / `Path`, provided by the
	 * consumer's platform implementation at the edge.
	 */
	static readonly layer: Layer.Layer<PackageJsonFile, never, FileSystem.FileSystem | Path.Path> = Layer.effect(
		PackageJsonFile,
		PackageJsonFile.make,
	);

	/**
	 * Read one field of a package.json nobody has vetted: the file is read under
	 * a size bound and, on request, inside a root, and only the value at `field`
	 * is decoded.
	 *
	 * @remarks
	 * `field` is a path of keys, as {@link PackageFieldEdit}'s `path` is:
	 * `["okfit", "profile"]` is the `profile` key of the `okfit` object, a key
	 * that contains a dot is one segment, and a number indexes an array. The
	 * rest of the manifest is parsed as JSON and never decoded, so a file `read`
	 * would reject still answers.
	 *
	 * - **An absent field is `Option.none()`**, whichever segment of the path is
	 *   missing. A present `null` is a value, and `schema` decides on it.
	 * - **Of duplicate keys the last is read**, as Node and npm read them.
	 * - **Only own keys count.** A `"__proto__"` key is ordinary data, and
	 *   `["constructor"]` is absent unless the file spells it.
	 *
	 * Each failure has one tag:
	 *
	 * - `PackageJsonNotFoundError`: nothing at `path`, or no such directory above
	 *   it.
	 * - `PackageJsonReadError`: the file is larger than `maxBytes` (the error's
	 *   `maxBytes` is then set, and only then), is not a regular file
	 *   (`@effected/files`' `AtomicFileNotRegularError`), is refused by
	 *   `confineTo`, or could not be read (both its `AtomicFileBytesError`, whose
	 *   `isConfinementRefusal` tells them apart).
	 * - `PackageJsonParseError`: the file is not UTF-8, not JSON, or not a JSON
	 *   object; for the last two `cause` is a `PackageJsonSyntaxError` whose
	 *   `reason` says which.
	 * - `PackageDecodeError`: `schema` refuses the value, a key on the way holds
	 *   something `field` cannot descend into, or the value nests more than 256
	 *   levels deep. Its `cause` is a `SchemaError` located by its full path in
	 *   the file.
	 *
	 * No failure carries the file's text: a parse failure drops the host's
	 * `SyntaxError`, which quotes it. A decode failure names keys and expected
	 * types, not values, unless `schema` itself puts the value in a message.
	 *
	 * A static on this class rather than a member of the service shape, because
	 * it needs only `FileSystem` and `Path`.
	 *
	 * @example
	 * ```ts
	 * import { PackageJsonFile } from "@effected/package-json";
	 * import { Schema } from "effect";
	 *
	 * // Effect<Option<string>, ...>
	 * const profile = PackageJsonFile.readField(
	 *   "/project/node_modules/some-pkg/package.json",
	 *   ["okfit", "profile"],
	 *   Schema.String,
	 *   { confineTo: "/project", links: "resolve" },
	 * );
	 * ```
	 *
	 * @param path - The package.json file.
	 * @param field - The keys leading to the field, at least one. An empty path
	 *   would be the whole manifest and is a defect.
	 * @param schema - Decodes the field's value.
	 * @param options - The size bound and the root to stay inside.
	 */
	static readonly readField = Effect.fn("effected.package_json.PackageJsonFile.readField")(function* <
		S extends Schema.ConstraintDecoder<unknown, unknown>,
	>(
		path: string,
		field: readonly [string | number, ...ReadonlyArray<string | number>],
		schema: S,
		options?: PackageJsonReadFieldOptions,
	): Effect.fn.Return<
		Option.Option<S["Type"]>,
		PackageJsonReadError | PackageJsonNotFoundError | PackageJsonParseError | PackageDecodeError,
		S["DecodingServices"] | FileSystem.FileSystem | Path.Path
	> {
		if (field.length === 0) {
			return yield* Effect.die(new Error("PackageJsonFile.readField: field must name at least one key"));
		}
		const { maxBytes = DEFAULT_FIELD_MAX_BYTES, confineTo, links } = options ?? {};
		const { bytes, truncated } = yield* AtomicFile.readBytes(path, {
			maxBytes,
			...(confineTo !== undefined && { confineTo }),
			...(links !== undefined && { links }),
		}).pipe(
			Effect.mapError((cause) =>
				cause._tag === "AtomicFileBytesError" && cause.cause.reason._tag === "NotFound"
					? new PackageJsonNotFoundError({ path })
					: new PackageJsonReadError({ path, cause }),
			),
		);
		if (truncated) {
			return yield* new PackageJsonReadError({
				path,
				maxBytes,
				cause: PlatformError.systemError({
					_tag: "BadResource",
					module: "PackageJsonFile",
					method: "readField",
					pathOrDescriptor: path,
					description: `the file is larger than maxBytes (${maxBytes} bytes)`,
				}),
			});
		}
		const text = yield* Effect.try({
			// Drops a leading byte order mark, as `read` does.
			try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes),
			catch: (cause) => new PackageJsonParseError({ path, cause }),
		});
		const manifest = yield* Effect.fromResult(PackageJsonFormat.parseObjectResult(text)).pipe(
			// The reason alone: the SyntaxError under it quotes the file.
			Effect.mapError(
				({ reason }) => new PackageJsonParseError({ path, cause: new PackageJsonSyntaxError({ reason }) }),
			),
		);

		let value: unknown = manifest;
		for (const [index, segment] of field.entries()) {
			const holds = typeof segment === "number" ? Array.isArray(value) : Predicate.isObject(value);
			if (!holds) {
				const expected = typeof segment === "number" ? "an array" : "an object";
				return yield* fieldError(field.slice(0, index), new SchemaIssue.InvalidValue({ expected }));
			}
			const container = value as Readonly<Record<string | number, unknown>>;
			if (!Object.hasOwn(container, segment)) return Option.none();
			value = container[segment];
		}
		if (nestsDeeperThan(value, MAX_NESTING_DEPTH)) {
			const expected = `a value nested at most ${MAX_NESTING_DEPTH} levels deep`;
			return yield* fieldError(field, new SchemaIssue.InvalidValue({ expected }));
		}
		return Option.some(
			yield* Schema.decodeUnknownEffect(schema)(value).pipe(
				Effect.catchTag("SchemaError", ({ issue }) => fieldError(field, issue)),
			),
		);
	}, SpanSeal.seal);

	/**
	 * Every file of the package at `directory` that one of its exported
	 * subpaths reaches — the `exports` map enumerated and its patterns
	 * expanded against the files on disk.
	 *
	 * @remarks
	 * {@link PackageExports.entriesResult} lists a pattern export as one
	 * template; which subpaths it reaches is a question about the package's
	 * files, answered here. A concrete entry is kept when its target is a
	 * file. A pattern entry is expanded by walking the directory its target
	 * fixes (`./dist` for `./dist/*.js`), and each file the template matches
	 * is resolved BACK through {@link PackageExports.resolveResult} and kept
	 * only when the subpath resolves to that same file. So a more specific
	 * key, a `null` exclusion (`"./internal/*": null`) and the segment rule all
	 * decide exactly as they do for a single request.
	 *
	 * Every `path` is a decoded package-relative file path, as
	 * {@link PackageExports.resolveResult} answers it, so a target written
	 * `./dist/a%20b.js` is the file `dist/a b.js` on disk. A pattern's
	 * reported `subpath` is a request that resolves back to its file: a `%`,
	 * `?`, `#` or control character in the file name is percent-encoded in it
	 * (the file `dist/100%.js` is the subpath `./100%25`), while a space or a
	 * non-ASCII character is kept as it is.
	 *
	 * The walk never enters a `node_modules` directory and never follows a
	 * symbolic link: every path is `lstat`ed, component by component from the
	 * package root, so a linked file, a linked parent directory of a concrete
	 * target and a linked parent of a pattern's base all contribute nothing,
	 * and it cannot leave the package. It stops descending
	 * below a depth no published package reaches. A missing directory
	 * contributes nothing. With `exports` absent, only the legacy `"."` entry
	 * is reported, when its file exists.
	 *
	 * Takes the manifest rather than reading it, so a caller holding a
	 * decoded `Package`, a `LenientManifest` or a raw object passes whichever
	 * it has. A static on this class rather than a member of the service shape
	 * because it needs only `FileSystem` and `Path`.
	 *
	 * @example
	 * ```ts
	 * import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
	 * import * as NodePath from "@effect/platform-node/NodePath";
	 * import { PackageJsonFile } from "@effected/package-json";
	 * import { Effect, Layer } from "effect";
	 *
	 * const program = PackageJsonFile.exportedFiles("./node_modules/pkg", {
	 *   exports: { ".": "./index.js", "./*": "./dist/*.js" },
	 * });
	 * Effect.runPromise(program.pipe(Effect.provide(Layer.mergeAll(NodeFileSystem.layer, NodePath.layer))));
	 * ```
	 */
	static readonly exportedFiles = Effect.fn("effected.package_json.PackageJsonFile.exportedFiles")(function* (
		directory: string,
		manifest: PackageExportsManifest,
		options?: PackageExportsOptions,
	): Effect.fn.Return<
		ReadonlyArray<ExportEntry>,
		PackageExportsError | PlatformError.PlatformError,
		FileSystem.FileSystem | Path.Path
	> {
		const fs = yield* FileSystem.FileSystem;
		const path = yield* Path.Path;
		const entries = yield* Effect.fromResult(PackageExports.entriesResult(manifest, options));

		// `lstat`, never `stat`: a symbolic link is reported as one, never as
		// whatever it points at, so nothing below can follow it.
		const infoOf = (relative: string) =>
			fs.lstat(path.join(directory, relative)).pipe(
				Effect.map(Option.some),
				Effect.catchIf(
					(error) => error.reason._tag === "NotFound",
					() => Effect.succeedNone,
				),
			);

		// The entry at `relative` (a `./`-prefixed package path), reached
		// without passing through a symlink at ANY component: an `lstat` of the
		// last component alone would still walk through a linked parent
		// directory (`./vendor/x.js` with `vendor` a link). `None` when a
		// component is missing, a link, or not a directory where one is needed.
		const reach = (relative: string) =>
			Effect.gen(function* () {
				const components = relative.split("/").slice(1);
				let current = ".";
				for (let index = 0; index < components.length; index++) {
					current = `${current}/${components[index]}`;
					const info = yield* infoOf(current);
					if (Option.isNone(info) || info.value.type === "SymbolicLink") return Option.none();
					if (index === components.length - 1) return info;
					if (info.value.type !== "Directory") return Option.none();
				}
				return yield* infoOf(".");
			});

		// Package-relative files under `relative`, sorted, never through a
		// symlink and never into node_modules.
		const listFiles = (
			relative: string,
			depth: number,
		): Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError> =>
			Effect.gen(function* () {
				if (depth > MAX_WALK_DEPTH) return [];
				// The base directory is reached link-free from the package root;
				// below it, every child is `lstat`ed before it is entered.
				const info = depth === 0 ? yield* reach(relative) : yield* infoOf(relative);
				if (Option.isNone(info) || info.value.type !== "Directory") return [];
				const names = [...(yield* fs.readDirectory(path.join(directory, relative)))].sort();
				const files: Array<string> = [];
				for (const name of names) {
					if (name.toLowerCase() === "node_modules") continue;
					const child = `${relative}/${name}`;
					const childInfo = yield* infoOf(child);
					if (Option.isNone(childInfo)) continue;
					if (childInfo.value.type === "Directory") files.push(...(yield* listFiles(child, depth + 1)));
					else if (childInfo.value.type === "File") files.push(child);
				}
				return files;
			});

		const found: Array<ExportEntry> = [];
		const seen = new Set<string>();
		const keep = (entry: ExportEntry) => {
			if (seen.has(entry.subpath)) return;
			seen.add(entry.subpath);
			found.push(entry);
		};

		for (const entry of entries) {
			if (!entry.pattern) {
				const info = yield* reach(entry.path);
				if (Option.isSome(info) && info.value.type === "File") keep(entry);
				continue;
			}
			const template = entry.path;
			const prefix = template.slice(0, template.indexOf("*"));
			const base = prefix.slice(0, prefix.lastIndexOf("/"));
			const stars = template.split("*").length - 1;
			const fixed = template.length - stars;
			for (const file of yield* listFiles(base, 0)) {
				const free = file.length - fixed;
				if (!file.startsWith(prefix) || free <= 0 || free % stars !== 0) continue;
				const match = file.slice(prefix.length, prefix.length + free / stars);
				if (substituteEveryStar(template, match) !== file) continue;
				// The match is a decoded file name; the subpath is a request, which
				// Node decodes once more, so the characters decoding or URL parsing
				// would alter are escaped back first. A subpath key carries exactly
				// one `*` (Node's rule; a multi-`*` key never matches), so the first
				// is the only one.
				const subpath = substituteFirstStar(entry.subpath, encodeMatch(match));
				const resolved = PackageExports.resolveResult(manifest, subpath, options);
				if (Result.isSuccess(resolved) && resolved.success.path === file) {
					keep(ExportEntry.make({ subpath, path: file, key: entry.key, pattern: false }));
				}
			}
		}
		return found;
	}, SpanSeal.seal);
}

/**
 * Percent-encode what would not survive a request's decoding as written: `%`
 * (else read as an escape), `?` and `#` (a URL query and fragment), and the C0
 * controls and DEL (a tab or newline is dropped by URL parsing). Everything
 * else, a space and non-ASCII included, resolves to itself.
 */
const encodeMatch = (match: string): string => {
	let encoded = "";
	for (const char of match) {
		const code = char.charCodeAt(0);
		encoded +=
			char === "%" || char === "?" || char === "#" || code < 0x20 || code === 0x7f
				? `%${code.toString(16).toUpperCase().padStart(2, "0")}`
				: char;
	}
	return encoded;
};

/** {@link PackageJsonFile.readField}'s size bound when the caller names none: 1 MiB. */
const DEFAULT_FIELD_MAX_BYTES = 1024 * 1024;

/** The kit's shared nesting cap: a recursive schema over a deeper value could overflow the stack. */
const MAX_NESTING_DEPTH = 256;

/** `issue` as a decode failure at `field`, a path from the top of the file. */
const fieldError = (field: ReadonlyArray<string | number>, issue: SchemaIssue.Issue): PackageDecodeError =>
	new PackageDecodeError({ cause: new Schema.SchemaError(new SchemaIssue.Pointer(field, issue)) });

/** Whether objects and arrays nest more than `limit` levels in a parsed JSON value. Level by level, so it never recurses. */
const nestsDeeperThan = (value: unknown, limit: number): boolean => {
	let level = [value].filter(Predicate.isObjectOrArray);
	for (let depth = 0; level.length > 0; depth++) {
		if (depth === limit) return true;
		level = level.flatMap((container) => Object.values(container).filter(Predicate.isObjectOrArray));
	}
	return false;
};

/** How deep {@link PackageJsonFile.exportedFiles} descends below a pattern's base directory. */
const MAX_WALK_DEPTH = 32;
