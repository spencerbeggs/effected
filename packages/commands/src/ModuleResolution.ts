// Anchored module resolution for a Node process that loads SOMEONE ELSE'S copy
// of a package — a project's own `vitest`, the `chalk` Ink itself imports — and
// must notice when that copy is reinstalled underneath it.
//
// Node-only, published from `./node-sync` alone: it calls `createRequire`,
// `realpathSync` and `existsSync`, which `.` must never reach.

import { existsSync, realpathSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { Effect, Option, Redacted, Schema } from "effect";
import { requireFrom, requireResolve, toPath } from "./internal/anchor.js";
import { errorCode } from "./internal/errorCode.js";
import { isInstalled } from "./internal/installed.js";

/**
 * Options for {@link ModuleResolution.resolve}.
 *
 * @public
 */
export interface ModuleResolveOptions {
	/**
	 * Where resolution starts, as the module at this location would resolve:
	 * a module URL (`import.meta.url`), a module file path, or a directory (an
	 * existing directory, or any path spelled with a trailing separator). A
	 * module file need not exist — only its directory matters.
	 */
	readonly from: string | URL;
	/**
	 * An ES-module resolver tried BEFORE CommonJS resolution — pass the calling
	 * module's own `import.meta.resolve`.
	 *
	 * @remarks
	 * `import.meta.resolve` always resolves relative to the module that owns it,
	 * so supply it only when `from` is that same module. It finds packages whose
	 * `exports` offer no `require` or `default` condition, which CommonJS
	 * resolution cannot. A throw — Vite's module runner ships an
	 * `import.meta.resolve` that throws "not supported" — falls through to
	 * CommonJS resolution from `from`, as does an answer that is not a `file:`
	 * URL (a `node:` built-in, a `data:` URL).
	 */
	readonly esm?: ((specifier: string) => string) | undefined;
	/**
	 * Pass the answer through `realpathSync`, resolving any symlink left in it.
	 * Defaults to `false`.
	 *
	 * @remarks
	 * Node's own resolvers already answer with the real path —
	 * `require.resolve` and `import.meta.resolve` both follow symlinks unless
	 * the process runs with `--preserve-symlinks` — so for a CommonJS answer, or
	 * Node's own `import.meta.resolve`, this changes nothing in an ordinary
	 * process. It matters only when the answer may still hold a symlink: under
	 * `--preserve-symlinks`, or when `esm` is a resolver that does not follow
	 * them. Node keys ES modules by real path, so the real path is the spelling
	 * that identifies the module instance another importer already holds.
	 */
	readonly realPath?: boolean | undefined;
}

/**
 * Options for {@link ModuleResolution.load}.
 *
 * @public
 */
export interface ModuleLoadOptions {
	/**
	 * The dynamic import to run — the test seam. Defaults to `(url) => import(url)`.
	 *
	 * @remarks
	 * A computed `import()` specifier defeats `vi.mock`, which intercepts only
	 * literal specifiers, so a test substitutes the importer instead of mocking
	 * the module.
	 */
	readonly importer?: ((url: string) => Promise<unknown>) | undefined;
}

// Both comments keep a bundler from rewriting a target known only at run time: webpack would compile the computed
// specifier into a context module, and Vite would warn about it.
const defaultImporter = (url: string): Promise<unknown> => import(/* webpackIgnore: true */ /* @vite-ignore */ url);

/**
 * Why an installed optional module could not be loaded.
 *
 * @public
 */
export const ModuleLoadReason = Schema.Literals(["unresolvable", "loadFailed"]);

/**
 * The decoded type of {@link (ModuleLoadReason:variable)}.
 *
 * @public
 */
export type ModuleLoadReason = typeof ModuleLoadReason.Type;

/**
 * An optional module that is installed and still could not be loaded.
 *
 * @remarks
 * `reason` routes: `"unresolvable"` — the package is there but the specifier
 * resolves to no file in it (a missing entry, a subpath or condition its
 * `exports` do not offer, an unreadable manifest); `"loadFailed"` — the module
 * was found and importing it failed: it threw, its native addon did not open,
 * or a module IT imports is missing.
 *
 * `code` is the thrown value's own `code` when that is an error-code constant
 * (`"ERR_DLOPEN_FAILED"`, `"ERR_MODULE_NOT_FOUND"`), and absent otherwise.
 *
 * What was thrown is never in `message`, which names the specifier as the
 * caller spelled it and the code: a native package's plain `Error` often names
 * install paths. It is on `underlying`, as a `Redacted` value, which prints as
 * `<redacted>` in a log, an inspection and `JSON.stringify`, and which refuses
 * to be encoded to JSON. Read it on purpose, with
 * `Redacted.value(error.underlying)`.
 *
 * @public
 */
export class ModuleLoadError extends Schema.TaggedError<ModuleLoadError>()("ModuleLoadError", {
	/** Which step failed. */
	reason: ModuleLoadReason,
	/** The specifier asked for, as the caller spelled it. */
	specifier: Schema.String,
	/** The thrown value's `code`, when it is an error-code constant. */
	code: Schema.optionalKey(Schema.String),
	/** What resolution or the module threw. */
	underlying: Schema.Redacted(Schema.Defect(), { disallowJsonEncode: true }),
}) {
	override get message(): string {
		const what =
			this.reason === "unresolvable"
				? "is installed but does not resolve to a file"
				: "is installed but could not be loaded";
		return `The optional module ${JSON.stringify(this.specifier)} ${what}${this.code === undefined ? "" : ` (${this.code})`}`;
	}
}

/** An error-code constant (`ERR_DLOPEN_FAILED`): bounded and upper-case, so no path or prose a module sets passes. */
const ERROR_CODE = /^[A-Z][A-Z0-9_]{0,63}$/;

const loadError = (reason: ModuleLoadReason, specifier: string, thrown: unknown): ModuleLoadError => {
	const code = errorCode(thrown);
	return ModuleLoadError.make({
		reason,
		specifier,
		...(typeof code === "string" && ERROR_CODE.test(code) ? { code } : {}),
		underlying: Redacted.make(thrown),
	});
};

/** The package a bare specifier names (`@acme/sdk/sub` is `@acme/sdk`); `undefined` for a path or a URL. */
const packageOf = (specifier: string): string | undefined => /^(?:@[^/]+\/)?[^./@#][^/:]*(?=\/|$)/.exec(specifier)?.[0];

/** {@link ModuleResolution.resolve}'s rule, throwing what CommonJS resolution throws on a miss. */
const locate = (specifier: string, options: ModuleResolveOptions): string => {
	let resolved: string | undefined;
	if (options.esm !== undefined) {
		try {
			const url = options.esm(specifier);
			if (url.startsWith("file:")) resolved = toPath(url);
		} catch {
			// Vite's module runner throws here; CommonJS resolution answers below.
		}
	}
	resolved ??= requireResolve(specifier, options.from);
	return options.realPath === true ? realpathSync(resolved) : resolved;
};

/** Whether `thrown`, a miss from {@link locate}, means the package is absent rather than installed and unresolvable. */
const isAbsent = (specifier: string, from: string | URL, thrown: unknown): boolean => {
	if (errorCode(thrown) !== "MODULE_NOT_FOUND") return false;
	const packageName = packageOf(specifier);
	return packageName === undefined || !isInstalled(requireFrom(from).resolve, packageName);
};

/** An entry spelled as an absolute path or a `file:` URL, as its path; `undefined` for a bare specifier. */
const entryPath = (entry: string): string | undefined => {
	if (entry.startsWith("file:")) return toPath(entry);
	return entry.startsWith("/") || /^[A-Za-z]:[\\/]/.test(entry) || entry.startsWith("\\\\") ? entry : undefined;
};

/**
 * Anchored module resolution, stale-install detection and an injectable
 * loader, for a long-lived Node process that loads a project's own copy of a
 * package.
 *
 * @remarks
 * Published from `@effected/commands/node-sync` only. {@link ModuleResolution.load}
 * is a dynamic import and {@link ModuleResolution.loadOptional} an `Effect`
 * over one; the other members are synchronous.
 *
 * @example
 * ```ts
 * import { ModuleResolution } from "@effected/commands/node-sync";
 * import { Option } from "effect";
 *
 * const entry = ModuleResolution.resolve("vitest/node", { from: projectRoot });
 * if (Option.isSome(entry) && !ModuleResolution.isStale(entry.value)) {
 *   const vitest = await ModuleResolution.load(entry.value);
 * }
 * ```
 *
 * @public
 */
export class ModuleResolution {
	private constructor() {}

	/**
	 * The absolute file path `specifier` resolves to from `options.from`, or
	 * `Option.none()` when it does not resolve there.
	 *
	 * @remarks
	 * ES-module resolution through `options.esm` is tried first when supplied;
	 * CommonJS resolution from `options.from` answers otherwise. Every failure
	 * — not installed, a subpath the package does not export, an unreadable
	 * manifest — is `Option.none()`: the caller's question is "can I load it
	 * from here", and each of those answers no. Never throws.
	 */
	static readonly resolve = (specifier: string, options: ModuleResolveOptions): Option.Option<string> => {
		try {
			return Option.some(locate(specifier, options));
		} catch {
			return Option.none();
		}
	};

	/**
	 * Whether a previously resolved `entry` is gone from disk — the install
	 * changed under a long-lived process (a lockfile regeneration renamed the
	 * package manager's store directory).
	 *
	 * @remarks
	 * `entry` is an absolute path or a `file:` URL; a bare specifier is not a
	 * location and is never stale. The check is on the exact path that would be
	 * imported, because a long-lived process's resolution caches can hand back
	 * a path that no longer exists.
	 */
	static readonly isStale = (entry: string): boolean => {
		const path = entryPath(entry);
		return path !== undefined && !existsSync(path);
	};

	/**
	 * Imports `entry` — an absolute path, a `file:` URL or a bare specifier —
	 * through `options.importer`.
	 *
	 * @remarks
	 * A path is converted to a `file:` URL first (`pathToFileURL`, so a Windows
	 * drive path imports correctly). The module namespace is returned as
	 * `unknown`: the caller narrows it, because nothing here can know its shape.
	 * Rejects as the importer rejects.
	 */
	static readonly load = (entry: string, options?: ModuleLoadOptions): Promise<unknown> => {
		const path = entry.startsWith("file:") ? undefined : entryPath(entry);
		const url = path === undefined ? entry : pathToFileURL(path).href;
		return (options?.importer ?? defaultImporter)(url);
	};

	/**
	 * Loads an optional dependency, one the program works without, such as a
	 * native SDK in `optionalDependencies`: the module namespace, or
	 * `Option.none()` when the package is not installed at `options.from`.
	 *
	 * @remarks
	 * Absence is decided by resolution, before anything is imported. So a
	 * package that is installed but imports a module that is missing fails as
	 * `"loadFailed"`, and one whose entry does not resolve as `"unresolvable"`:
	 * neither reads as "not installed".
	 *
	 * There is no separate answer for an unsupported platform, because nothing
	 * reports one reliably. A package manager skips an optional dependency whose
	 * `os`, `cpu` or `libc` does not match, which is `Option.none()` here. A
	 * native package that is installed and finds no binding throws a plain
	 * `Error`, which is `"loadFailed"`.
	 *
	 * Pass the calling module's `import.meta.url` as `from`, and its
	 * `import.meta.resolve` as `esm`: CommonJS resolution alone cannot see a
	 * package whose `exports` offer only the `import` condition, which then
	 * fails as `"unresolvable"`.
	 *
	 * The namespace is `unknown`, as it is for {@link ModuleResolution.load}. A
	 * type parameter would be a cast the call site does not show.
	 *
	 * @example
	 * ```ts
	 * import { ModuleResolution } from "@effected/commands/node-sync";
	 *
	 * const sdk = ModuleResolution.loadOptional("@acme/scanner", {
	 *   from: import.meta.url,
	 *   esm: import.meta.resolve,
	 * });
	 * ```
	 */
	static readonly loadOptional: (
		specifier: string,
		options: ModuleResolveOptions & ModuleLoadOptions,
	) => Effect.Effect<Option.Option<unknown>, ModuleLoadError> = Effect.fn(
		"effected.commands.ModuleResolution.loadOptional",
	)(function* (specifier: string, options: ModuleResolveOptions & ModuleLoadOptions) {
		const entry = yield* Effect.try({
			try: () => {
				const found = locate(specifier, options);
				// `import.meta.resolve` answers without looking for the file; CommonJS resolution looks.
				return ModuleResolution.isStale(found) ? requireResolve(specifier, options.from) : found;
			},
			catch: (thrown) => ({ thrown }),
		}).pipe(
			Effect.asSome,
			Effect.catch(({ thrown }) =>
				isAbsent(specifier, options.from, thrown)
					? Effect.succeedNone
					: Effect.fail(loadError("unresolvable", specifier, thrown)),
			),
		);
		if (Option.isNone(entry)) return Option.none<unknown>();
		const namespace = yield* Effect.tryPromise({
			try: () => ModuleResolution.load(entry.value, options),
			catch: (thrown) => loadError("loadFailed", specifier, thrown),
		});
		return Option.some(namespace);
	});
}
