// The `PackageJsonFile` service — the only IO module. It reads and writes
// package.json over core `FileSystem` / `Path`, so the layer requires those
// services and the consumer provides a platform implementation
// (`@effect/platform-node`) at the edge. Resolution is not fused into `write`
// (compose `Package.resolve` explicitly).

import { AtomicFile } from "@effected/files";
import type { JsoncPath } from "@effected/jsonc";
import type { PlatformError } from "effect";
import { Context, Effect, FileSystem, Layer, Option, Path, Result, Schema } from "effect";
import { substituteEveryStar, substituteFirstStar } from "./internal/exports.js";
import type { PackageDecodeError, PackageFormatOptions } from "./Package.js";
import { Package } from "./Package.js";
import type { PackageExportsError, PackageExportsManifest, PackageExportsOptions } from "./PackageExports.js";
import { ExportEntry, PackageExports } from "./PackageExports.js";
import type { PackageJsonModifyError, PackageModifyOptions } from "./PackageJsonFormat.js";
import { PackageJsonFormat } from "./PackageJsonFormat.js";
import { PackageManifest } from "./PackageManifest.js";

// ── Errors ────────────────────────────────────────────────────────────────────

/**
 * Indicates that a package.json file could not be read from the filesystem
 * (a filesystem error other than not-found).
 *
 * @public
 */
export class PackageJsonReadError extends Schema.TaggedError<PackageJsonReadError>()("PackageJsonReadError", {
	/** The path that could not be read. */
	path: Schema.String,
	/** The underlying failure, preserved structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Failed to read package.json from "${this.path}"`;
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
	/** The underlying `SyntaxError`, preserved structurally. */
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
	readonly path: JsoncPath;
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
	 * A directory the write must stay inside, as `AtomicFileOptions.confineTo`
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
	 * source text whose indentation is preserved.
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
	 * readable) supplies the source text whose indentation is preserved.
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
	 * repository. Succeeds with the file's final text.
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

			// Read the file's text directly — no `exists` pre-check (that TOCTOU
			// race reports a file deleted between the two calls as
			// PackageJsonReadError). The core FileSystem fails with a
			// PlatformError whose `reason._tag` is "NotFound" for a missing file;
			// route only that to NotFound.
			const readText = (target: string) =>
				fs
					.readFileString(target)
					.pipe(
						Effect.mapError((cause) =>
							cause.reason._tag === "NotFound"
								? new PackageJsonNotFoundError({ path: target })
								: new PackageJsonReadError({ path: target, cause }),
						),
					);

			const readJson = (target: string) =>
				Effect.gen(function* () {
					const content = yield* readText(target);
					return yield* Effect.try({
						try: () => JSON.parse(content) as unknown,
						catch: (cause) => new PackageJsonParseError({ path: target, cause }),
					});
				});

			// `indent: "preserve"` with no source text in hand: detect the
			// indentation from the file being overwritten. Any read failure (most
			// commonly a fresh file) falls back to the default indent.
			const withPreservedSource = (target: string, options?: PackageFormatOptions) =>
				Effect.gen(function* () {
					if (options?.indent !== "preserve" || options.sourceText !== undefined) {
						return options;
					}
					const existing = yield* fs
						.readFileString(target)
						.pipe(Effect.catch(() => Effect.succeed<string | undefined>(undefined)));
					return existing === undefined ? options : { ...options, sourceText: existing };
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
			});

			const write = Effect.fn("effected.package_json.PackageJsonFile.write")(function* (
				target: string,
				pkg: Package,
				options?: PackageFormatOptions & PackageJsonWriteOptions,
			) {
				const { links, confineTo, ...format } = options ?? {};
				const effective = yield* withPreservedSource(target, format);
				yield* writeText(target, pkg.toJsonString(effective), {
					...(links !== undefined && { links }),
					...(confineTo !== undefined && { confineTo }),
				});
			});

			const readManifest = Effect.fn("effected.package_json.PackageJsonFile.readManifest")(function* (target: string) {
				return yield* PackageManifest.decode(yield* readJson(target));
			});

			const writeManifest = Effect.fn("effected.package_json.PackageJsonFile.writeManifest")(function* (
				target: string,
				manifest: PackageManifest,
				options?: PackageFormatOptions & PackageJsonWriteOptions,
			) {
				const { links, confineTo, ...format } = options ?? {};
				const effective = yield* withPreservedSource(target, format);
				yield* writeText(target, manifest.toJsonString(effective), {
					...(links !== undefined && { links }),
					...(confineTo !== undefined && { confineTo }),
				});
			});

			const modify = Effect.fn("effected.package_json.PackageJsonFile.modify")(function* (
				target: string,
				edits: ReadonlyArray<PackageFieldEdit>,
				writeOptions?: PackageJsonWriteOptions,
			) {
				const source = yield* readText(target);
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
					yield* writeText(target, text, writeOptions);
				}
				return text;
			});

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
	});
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

/** How deep {@link PackageJsonFile.exportedFiles} descends below a pattern's base directory. */
const MAX_WALK_DEPTH = 32;
