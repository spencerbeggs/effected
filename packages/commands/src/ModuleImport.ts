// A dynamic import for a module file that changes while the process runs, with
// a cap on how many versions of it, and of how many modules, one process takes.
//
// Reachable from `.`: `import()` is the language's, and the file's real path
// comes through core's `FileSystem`, so nothing here is Node's.

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import type * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { errorCodeField } from "./internal/errorCode.js";
import { dynamicImport } from "./internal/importer.js";

/** The longest digest accepted: SHA-512 in hexadecimal is half of it. The table keeps every digest for good. */
const MAX_DIGEST_LENGTH = 256;

/**
 * Options for {@link ModuleImport.versioned}.
 *
 * @public
 */
export interface ModuleImportOptions {
	/**
	 * What tells this version of the module from another: a digest of its text,
	 * from 1 to 256 characters. The same digest is the same version, whatever the
	 * file holds by now.
	 */
	readonly digest: string;
	/**
	 * How many versions of one module the process may hold. Defaults to
	 * {@link ModuleImport.defaultMaxVersions}.
	 */
	readonly maxVersions?: number | undefined;
	/**
	 * How many modules the process may hold versions of. Defaults to
	 * {@link ModuleImport.defaultMaxModules}.
	 */
	readonly maxModules?: number | undefined;
	/**
	 * How long to wait for the import. No default: without one, a module whose
	 * top-level `await` never settles is waited on for ever.
	 */
	readonly timeout?: Duration.Input | undefined;
	/** The dynamic import to run, the test seam. Defaults to `(url) => import(url)`. */
	readonly importer?: ((url: string) => Promise<unknown>) | undefined;
}

const IMPORT_PROBLEMS = {
	invalidPath: "The module path is not absolute",
	invalidDigest: `The module digest must be 1 to ${MAX_DIGEST_LENGTH} characters long`,
	unresolvable: "The module file could not be resolved",
	loadFailed: "The module could not be imported",
	timedOut: "The module did not finish importing in time",
};

/**
 * A versioned import that could not be made, or did not finish.
 *
 * @remarks
 * `reason` routes: `"invalidPath"`, the path is not absolute; `"invalidDigest"`,
 * the digest is empty or longer than 256 characters; `"unresolvable"`, the
 * file's real path could not be read; `"loadFailed"`, the import rejected (the
 * module threw, did not parse, or imports something missing); `"timedOut"`, it
 * did not settle in `timeout`. Only the last two used a place in the budget.
 *
 * `code` is the thrown value's own `code` when that is an error-code constant
 * (`"ERR_MODULE_NOT_FOUND"`). The message holds neither the path nor anything
 * the module wrote. What was thrown is on `underlying`, as a `Redacted` value:
 * read it on purpose, with `Redacted.value`.
 *
 * @public
 */
export class ModuleImportError extends Schema.TaggedError<ModuleImportError>()("ModuleImportError", {
	/** What failed. */
	reason: Schema.Literals(["invalidPath", "invalidDigest", "unresolvable", "loadFailed", "timedOut"]),
	/** The thrown value's `code`, when it is an error-code constant. */
	code: Schema.optionalKey(Schema.String),
	/** What the filesystem or the module threw, for `"unresolvable"` and `"loadFailed"`. */
	underlying: Schema.optionalKey(Schema.Redacted(Schema.Defect(), { disallowJsonEncode: true })),
}) {
	override get message(): string {
		return `${IMPORT_PROBLEMS[this.reason]}${this.code === undefined ? "" : ` (${this.code})`}`;
	}
}

/**
 * A new version of a module that was not imported, because the process already
 * holds as many as the caller allows.
 *
 * @remarks
 * Nothing was imported and nothing was counted. Every version already imported
 * still answers. Only a new process has room again.
 *
 * @public
 */
export class ModuleImportBudgetError extends Schema.TaggedError<ModuleImportBudgetError>()("ModuleImportBudgetError", {
	/** Which cap was reached: `"versions"` of this module, or `"modules"` in the process. */
	limit: Schema.Literals(["versions", "modules"]),
	/** The cap, as the call set it. */
	max: Schema.Number,
}) {
	override get message(): string {
		const what = this.limit === "versions" ? "versions of this module" : "modules with versions";
		return `This process already holds the ${this.max} ${what} it is allowed, so this one was not imported; restart the process to load it`;
	}
}

/**
 * Every version this process has imported: real path, then digest, then the
 * import. `undefined` is a version whose import failed, which keeps its place.
 */
type ImportTable = Map<string, Map<string, Promise<unknown> | undefined>>;

/**
 * Where the table lives. What it bounds, the modules a JavaScript realm never
 * frees, belongs to the realm, so the table does too: a layer would give each
 * runtime a budget of its own, and module state would give each copy of this
 * package one. Copies of different versions read it, so a change to its shape
 * takes a new key.
 */
const TABLE = Symbol.for("@effected/commands/ModuleImport");

const importTable = (): ImportTable => {
	const realm = globalThis as { [TABLE]?: ImportTable };
	realm[TABLE] ??= new Map();
	return realm[TABLE];
};

/**
 * Imports successive versions of a module file into one process, up to a cap.
 *
 * @remarks
 * For a long-lived process, such as a language server, that runs a project's
 * own code and must pick up an edit to it.
 *
 * **An imported version is never unloaded.** The runtime keeps every module it
 * has imported, with all it holds, until the process ends. A new version is a
 * new URL (`file.js?version=<digest>`) and so one more module kept, which is why
 * there is a cap and why reaching it needs a restart.
 *
 * **Only the named file is versioned.** What it imports is resolved without the
 * query, so an edited dependency stays at the version first loaded, even under
 * a new digest. Bundle the module to one file when its dependencies change too.
 *
 * **ES modules only.** Node caches a CommonJS module by its file name and
 * ignores the query, so a new version of one answers the old exports and still
 * uses up a place.
 *
 * @example
 * ```ts
 * import { ModuleImport } from "@effected/commands";
 * import { Effect } from "effect";
 *
 * const loadPlugin = (path: string, digest: string) =>
 *   ModuleImport.versioned(path, { digest, timeout: "5 seconds" }).pipe(
 *     Effect.catchTag("ModuleImportBudgetError", (error) => Effect.fail(error.message)),
 *   );
 * ```
 *
 * @public
 */
export class ModuleImport {
	private constructor() {}

	/** The default `maxVersions`: 64 versions of one module. */
	static readonly defaultMaxVersions: number = 64;

	/** The default `maxModules`: 256 modules in one process. */
	static readonly defaultMaxModules: number = 256;

	/**
	 * The namespace of the module at the absolute `path`, in the version
	 * `options.digest` names. Imports it only when this process has not yet.
	 *
	 * @remarks
	 * - **One import per version.** Calls for one digest share one import, at the
	 *   same time or later, and the first call's `importer` serves them all. A
	 *   module is counted by its real path, so a link to it is not a second one.
	 * - **One budget per process.** The count is shared by every caller in the
	 *   process, in every runtime and in every copy of this package. The caps are
	 *   each call's own ceiling on that shared count, not an allowance of its own,
	 *   so another caller's modules count against yours. A worker thread has its
	 *   own modules, and its own count. The most a process can hold is the two
	 *   caps multiplied. `Infinity` turns a cap off.
	 * - **A failed import keeps its place.** Its source, and whatever it ran, may
	 *   stay in memory. Asking for that digest again imports the same URL again at
	 *   no further cost: a module that threw fails as before, since the runtime
	 *   remembers it, and one that missed a dependency can load once it is there.
	 * - **A timeout stops the waiting, not the module.** Code that is running goes
	 *   on running, the version keeps its place, and a later call for it waits on
	 *   the same import. Code that never yields holds the whole thread, and then
	 *   the timeout cannot fire either. Interrupting a call is the same.
	 *
	 * The file is read by the runtime after the caller took the digest, so an
	 * edit between the two is imported under the older digest. The namespace is
	 * `unknown`: narrow it at the call site.
	 */
	static readonly versioned: (
		path: string,
		options: ModuleImportOptions,
	) => Effect.Effect<unknown, ModuleImportError | ModuleImportBudgetError, FileSystem.FileSystem | Path.Path> =
		Effect.fn("effected.commands.ModuleImport.versioned")(function* (path: string, options: ModuleImportOptions) {
			const fs = yield* FileSystem.FileSystem;
			const paths = yield* Path.Path;
			const { digest } = options;
			if (!paths.isAbsolute(path)) return yield* Effect.fail(new ModuleImportError({ reason: "invalidPath" }));
			if (digest === "" || digest.length > MAX_DIGEST_LENGTH) {
				return yield* Effect.fail(new ModuleImportError({ reason: "invalidDigest" }));
			}
			const failWith = (reason: "unresolvable" | "loadFailed", thrown: unknown, coded: unknown = thrown) =>
				new ModuleImportError({ reason, ...errorCodeField(coded), underlying: Redacted.make(thrown) });
			const real = yield* Effect.mapError(fs.realPath(path), (error) =>
				failWith("unresolvable", error, error.reason.cause),
			);
			const url = yield* Effect.mapError(paths.toFileUrl(real), (error) => failWith("unresolvable", error));
			url.searchParams.set("version", digest);

			// From here to `versions.set` nothing yields, so two fibers cannot both find the version missing.
			const table = importTable();
			const versions = table.get(real) ?? new Map<string, Promise<unknown> | undefined>();
			let importing = versions.get(digest);
			if (importing === undefined) {
				if (!versions.has(digest)) {
					// Negated, so a cap that is `NaN` refuses instead of allowing everything.
					const maxModules = options.maxModules ?? ModuleImport.defaultMaxModules;
					if (!table.has(real) && !(table.size < maxModules)) {
						return yield* Effect.fail(new ModuleImportBudgetError({ limit: "modules", max: maxModules }));
					}
					const maxVersions = options.maxVersions ?? ModuleImport.defaultMaxVersions;
					if (!(versions.size < maxVersions)) {
						return yield* Effect.fail(new ModuleImportBudgetError({ limit: "versions", max: maxVersions }));
					}
				}
				const importer = options.importer ?? dynamicImport;
				importing = Promise.resolve().then(() => importer(url.href));
				versions.set(digest, importing);
				table.set(real, versions);
				// Also what keeps a rejection nobody waits for any more from being an unhandled one.
				importing.catch(() => versions.set(digest, undefined));
			}
			const shared = importing;
			const namespace = Effect.tryPromise({ try: () => shared, catch: (thrown) => failWith("loadFailed", thrown) });
			return yield* options.timeout === undefined
				? namespace
				: Effect.timeoutOrElse(namespace, {
						duration: options.timeout,
						orElse: () => Effect.fail(new ModuleImportError({ reason: "timedOut" })),
					});
		}, SpanSeal.seal);
}
