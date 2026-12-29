import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { NativeDirs } from "./NativeDirs.js";
import type { XdgPaths, XdgPlatform } from "./Xdg.js";
import { CurrentPlatform, Xdg } from "./Xdg.js";

/**
 * The four directory kinds XDG separates, plus the runtime directory.
 *
 * @public
 */
export const AppDirKind = Schema.Literals(["config", "data", "cache", "state", "runtime"]);

/**
 * The decoded form of {@link (AppDirKind:variable)}.
 *
 * @public
 */
export type AppDirKind = typeof AppDirKind.Type;

/**
 * Indicates that an application directory could not be created.
 *
 * @remarks
 * The only way `AppDirs` fails. Resolution cannot fail — it happens once, at
 * layer construction, from an environment that is already resolved — so this
 * error means exactly one thing: the `mkdir -p` did not work. `directory` says
 * which kind, `path` says where, and `cause` carries the underlying
 * `PlatformError` structurally.
 *
 * @public
 */
export class AppDirsError extends Schema.TaggedError<AppDirsError>()("AppDirsError", {
	/** Which directory kind failed. */
	directory: AppDirKind,
	/** The path that could not be created. */
	path: Schema.String,
	/** The underlying failure, preserved structurally. */
	cause: Schema.Defect(),
}) {
	override get message(): string {
		return `Failed to create the ${this.directory} directory at "${this.path}"`;
	}
}

/**
 * Raised by {@link AppDirs.segment} when a name maps to no usable path
 * segment.
 *
 * @remarks
 * The mapping never produces a separator, so the only unusable results are the
 * three that do not name a child directory: the empty string (reason
 * `"empty"`), `.` (`"dot"`) and `..` (`"dot-dot"`). Joined under a directory,
 * the first two resolve to the directory itself and the third to its parent —
 * an escape. `input` is the name as given, for a message that tells the user
 * which value to fix.
 *
 * @public
 */
export class AppDirsSegmentError extends Schema.TaggedError<AppDirsSegmentError>()("AppDirsSegmentError", {
	/** The name that was given. */
	input: Schema.String,
	/** Why its mapping is unusable. */
	reason: Schema.Literals(["empty", "dot", "dot-dot"]),
}) {
	override get message(): string {
		return this.reason === "empty"
			? "A path segment cannot be empty"
			: `${JSON.stringify(this.input)} cannot be a path segment: it names ${this.reason === "dot" ? "the directory itself" : "the parent directory"}`;
	}
}

/**
 * The fully resolved, app-namespaced directories.
 *
 * @public
 */
export class ResolvedAppDirs extends Schema.Class<ResolvedAppDirs>("ResolvedAppDirs")({
	/** The app's configuration directory. */
	config: Schema.String,
	/** The app's data directory. */
	data: Schema.String,
	/** The app's cache directory. */
	cache: Schema.String,
	/** The app's state directory. */
	state: Schema.String,
	/**
	 * The app's runtime directory.
	 *
	 * @remarks
	 * Absent unless `$XDG_RUNTIME_DIR` is set or `dirs.runtime` overrides it.
	 * There is no defensible fallback for a runtime directory — it must be
	 * user-owned, mode 0700 and cleaned on logout — so inventing one would be a
	 * lie, and the key is simply absent.
	 */
	runtime: Schema.optionalKey(Schema.String),
	/**
	 * Where to **look** for configuration, in priority order.
	 *
	 * @remarks
	 * The app's own config directory, then each `$XDG_CONFIG_DIRS` entry
	 * namespaced. It is what makes {@link XdgConfig.resolver} a real search
	 * rather than a single stat.
	 */
	configSearchPath: Schema.Array(Schema.String),
	/** Where to look for data files, in priority order. */
	dataSearchPath: Schema.Array(Schema.String),
}) {}

/**
 * Per-kind absolute directory overrides. Each wins outright over every other rung.
 *
 * @public
 */
export interface AppDirOverrides {
	/** An absolute path for the config directory. */
	readonly config?: string;
	/** An absolute path for the data directory. */
	readonly data?: string;
	/** An absolute path for the cache directory. */
	readonly cache?: string;
	/** An absolute path for the state directory. */
	readonly state?: string;
	/** An absolute path for the runtime directory. */
	readonly runtime?: string;
}

/**
 * Options for {@link AppDirs.layer}.
 *
 * @remarks
 * Plain optional fields, not `Option`s: `Option` is an internal
 * representation, not an input format, so write `fallbackDir: ".myapp"` and
 * omit `dirs` when unused.
 *
 * @public
 */
export interface AppDirsOptions {
	/**
	 * The application namespace — one path component.
	 *
	 * @remarks
	 * Must be non-empty and free of path separators. A namespace containing `..`
	 * or `/` would resolve the app's directories outside the home directory, so it
	 * is rejected as a **defect** at layer construction: it can only come from
	 * code, never from user input.
	 */
	readonly namespace: string;
	/**
	 * Use the OS-native directories where the platform has them. Defaults to `false`.
	 *
	 * @remarks
	 * Only consulted when no XDG variable and no explicit override applies, and
	 * only on darwin and win32 — on Linux there is nothing to override.
	 */
	readonly native?: boolean;
	/**
	 * Default each kind to its own directory from the XDG Base Directory
	 * specification: `<home>/.config/<namespace>` for config,
	 * `<home>/.local/share/<namespace>` for data, `<home>/.cache/<namespace>` for
	 * cache and `<home>/.local/state/<namespace>` for state. Defaults to `false`.
	 *
	 * @remarks
	 * Consulted per kind, on every platform, when no explicit override, no XDG
	 * variable and no native directory applies. It answers for all four kinds, so
	 * `fallbackDir` has no effect beside it. The runtime directory has no default
	 * in the specification and stays absent.
	 *
	 * Turning it on for an application that already stores files moves the
	 * directories: nothing is migrated from `<home>/.<namespace>` or
	 * `<home>/<fallbackDir>`.
	 */
	readonly specDefaults?: boolean;
	/**
	 * A single dot-directory under the home directory that all four kinds collapse to.
	 *
	 * @remarks
	 * Relative to the home directory (`XdgPaths.home`: `$HOME`, or on `win32`
	 * `%USERPROFILE%` then `$HOME`): `fallbackDir: ".myapp"` gives `<home>/.myapp`.
	 * Not consulted when `specDefaults` is `true`.
	 */
	readonly fallbackDir?: string;
	/** Absolute per-kind overrides. */
	readonly dirs?: AppDirOverrides;
}

/**
 * App-namespaced directory resolution and on-demand creation.
 *
 * @remarks
 * `dirs` is a **value**, not an `Effect`: the environment is fixed when the
 * layer is built, so resolution happens there, exactly once. Reading a path
 * cannot fail and cannot be observed to do IO. Only the `ensure*` operations
 * touch the filesystem, and they are the only fallible members.
 *
 * @public
 */
export interface AppDirsShape {
	/** The namespace these directories were resolved for. */
	readonly namespace: string;
	/** The resolved directories. Reading them cannot fail. */
	readonly dirs: ResolvedAppDirs;
	/** Create the config directory if it does not exist, and return it. */
	readonly ensureConfig: Effect.Effect<string, AppDirsError>;
	/** Create the data directory if it does not exist, and return it. */
	readonly ensureData: Effect.Effect<string, AppDirsError>;
	/** Create the cache directory if it does not exist, and return it. */
	readonly ensureCache: Effect.Effect<string, AppDirsError>;
	/** Create the state directory if it does not exist, and return it. */
	readonly ensureState: Effect.Effect<string, AppDirsError>;
	/**
	 * Create the runtime directory if there is one, and return it.
	 *
	 * @remarks
	 * `Option.none()` when no runtime directory is configured — nothing is created
	 * and nothing fails.
	 */
	readonly ensureRuntime: Effect.Effect<Option.Option<string>, AppDirsError>;
	/** Create every directory that exists in the resolution, and return them all. */
	readonly ensure: Effect.Effect<ResolvedAppDirs, AppDirsError>;
}

/**
 * The directory the XDG Base Directory specification gives each kind when its
 * variable is unset, as segments under the home directory.
 */
const SPEC_DEFAULTS = {
	config: [".config"],
	data: [".local", "share"],
	cache: [".cache"],
	state: [".local", "state"],
} as const;

/**
 * Resolve one directory kind through the six-level precedence.
 *
 * 1. an explicit `dirs.<kind>` override;
 * 2. the XDG environment variable, namespaced (`$XDG_CONFIG_HOME/<ns>`) — only
 *    ever absolute, because `Xdg.layer` ignores a relative value;
 * 3. the native directory, when `native: true` and the platform has one;
 * 4. the specification's own default for the kind, namespaced, when
 *    `specDefaults: true`;
 * 5. `<home>/<fallbackDir>` — all four kinds collapse to the one directory;
 * 6. `<home>/.<namespace>`.
 *
 * `<home>` is `XdgPaths.home`: `$HOME`, or on `win32` `%USERPROFILE%` then `$HOME`.
 *
 * Rung 4 answers for every kind, so rungs 5 and 6 are reached only without it.
 * They are deliberately **not** the XDG spec's per-kind defaults, which is why
 * rung 4 is opt-in.
 */
const resolveDir = (input: {
	readonly override: string | undefined;
	readonly xdgHome: string | undefined;
	readonly native: Option.Option<string>;
	readonly specDefault: ReadonlyArray<string>;
	readonly options: AppDirsOptions;
	readonly home: string;
	readonly path: Path.Path;
}): string => {
	const { override, xdgHome, native, specDefault, options, home, path } = input;
	if (override !== undefined) return override;
	if (xdgHome !== undefined) return path.join(xdgHome, options.namespace);
	if (Option.isSome(native)) return native.value;
	if (options.specDefaults === true) return path.join(home, ...specDefault, options.namespace);
	if (options.fallbackDir !== undefined) return path.join(home, options.fallbackDir);
	return path.join(home, `.${options.namespace}`);
};

/** The app's own directory, then each system directory, namespaced. Nearest first. */
const searchPath = (own: string, systemDirs: ReadonlyArray<string>, namespace: string, path: Path.Path) => [
	own,
	...systemDirs.map((dir) => path.join(dir, namespace)),
];

const resolveAll = (options: AppDirsOptions, paths: XdgPaths, platform: XdgPlatform, path: Path.Path) => {
	const native = options.native
		? NativeDirs.resolve({ platform, namespace: options.namespace, paths, path })
		: Option.none<NativeDirs>();

	const forKind = (kind: Exclude<AppDirKind, "runtime">, xdgHome: string | undefined) =>
		resolveDir({
			override: options.dirs?.[kind],
			xdgHome,
			native: Option.map(native, (dirs) => dirs[kind]),
			specDefault: SPEC_DEFAULTS[kind],
			options,
			home: paths.home,
			path,
		});

	const config = forKind("config", paths.configHome);
	const data = forKind("data", paths.dataHome);
	const cache = forKind("cache", paths.cacheHome);
	const state = forKind("state", paths.stateHome);

	// The runtime directory has no fallback ladder: an override, or `$XDG_RUNTIME_DIR`
	// namespaced, or nothing at all.
	const runtime =
		options.dirs?.runtime ??
		(paths.runtimeDir !== undefined ? path.join(paths.runtimeDir, options.namespace) : undefined);

	return ResolvedAppDirs.make({
		config,
		data,
		cache,
		state,
		// A present key holding `undefined` is not an absent key — v4 constructors validate.
		...(runtime !== undefined && { runtime }),
		configSearchPath: searchPath(config, paths.configDirs, options.namespace, path),
		dataSearchPath: searchPath(data, paths.dataDirs, options.namespace, path),
	});
};

/**
 * The segment mapping, applied in order: `/` becomes `__`, so `@org/pkg` is
 * `@org__pkg`; every character outside `[A-Za-z0-9._@-]` becomes `_`; then
 * runs of three or more `_` collapse to `__`. No `u` flag, deliberately: the
 * class is matched per UTF-16 code unit, so a character outside the BMP is two
 * `_` — the byte-for-byte contract persisted keys depend on.
 */
const toSegment = (name: string): string =>
	name
		.replaceAll("/", "__")
		.replace(/[^A-Za-z0-9._@-]/g, "_")
		.replace(/_{3,}/g, "__");

/**
 * A namespace is a single path component. Anything else escapes the app's own
 * directories, so it **dies** rather than resolving somewhere surprising. This
 * is wiring, not input: only code supplies a namespace, so a bad one is a
 * programmer error and belongs on the defect channel, not in `E`.
 */
const badNamespace = (namespace: string): Error | undefined => {
	if (namespace.length === 0) {
		return new Error("AppDirs.layer: `namespace` must not be empty");
	}
	if (/[/\\]/.test(namespace) || namespace === "." || namespace === "..") {
		return new Error(
			`AppDirs.layer: \`namespace\` must be a single path component, received ${JSON.stringify(namespace)}`,
		);
	}
	return undefined;
};

/**
 * App-namespaced XDG directories, with on-demand creation.
 *
 * @remarks
 * `AppDirs.layer` is a layer-**returning function**: calling it twice builds two
 * independent services. Bind its result to a const and provide that const, per
 * the layer memoization discipline.
 *
 * @example
 * ```ts
 * import { AppDirs, Xdg } from "@effected/xdg";
 * import { Effect, Layer } from "effect";
 *
 * // Bound once to a const, with the ambient `Xdg` environment provided and kept.
 * const AppDirsLive = Layer.provideMerge(AppDirs.layer({ namespace: "myapp", native: true }), Xdg.layer);
 *
 * const program = Effect.gen(function* () {
 * 	const appDirs = yield* AppDirs;
 * 	const configDir = yield* appDirs.ensureConfig;
 * 	console.log(configDir);
 * });
 * // Requires `FileSystem` and `Path` from the platform layer.
 * ```
 *
 * @public
 */
export class AppDirs extends Context.Service<AppDirs, AppDirsShape>()("@effected/xdg/AppDirs") {
	/**
	 * Map an arbitrary name — a package name, a project key — to one
	 * filesystem-safe path segment, for a directory or file under an app
	 * directory.
	 *
	 * @remarks
	 * Three rules, in order: `/` becomes `__` (so `@org/pkg` is `@org__pkg`);
	 * every character outside `[A-Za-z0-9._@-]` becomes `_` (separators,
	 * Windows-reserved characters, control characters, whitespace); runs of
	 * three or more `_` collapse to `__`. Matching is per UTF-16 code unit, so a
	 * character outside the Basic Multilingual Plane becomes `__`. The mapping
	 * is stable — a name always maps to the same segment, which is what lets a
	 * program find what it stored — and it is **not** injective: `@org/pkg` and
	 * `@org__pkg` share a segment, as do `a b` and `a_b`. Hash the name when
	 * distinct names must never share a directory.
	 *
	 * The result never contains a separator. It fails with
	 * {@link AppDirsSegmentError} when it is `""`, `.` or `..`, none of which
	 * names a child: joined under a directory they mean the directory itself or
	 * its parent. On Windows a trailing `.` is dropped by the filesystem and
	 * device names such as `CON` are reserved; neither is refused here, because
	 * the mapping must stay the same on every platform.
	 *
	 * Pure, so a `Result` rather than an `Effect`: synchronous callers read it
	 * directly, and Effect code lifts it with `Effect.fromResult`.
	 *
	 * @example
	 * ```ts
	 * import { AppDirs } from "@effected/xdg";
	 * import { Result } from "effect";
	 *
	 * const key = AppDirs.segment("@org/pkg");
	 * // Result.succeed("@org__pkg")
	 * const escape = AppDirs.segment("..");
	 * // Result.fail(AppDirsSegmentError { reason: "dot-dot" })
	 * if (Result.isSuccess(key)) console.log(key.success);
	 * ```
	 *
	 * @param name - the name to map
	 */
	static segment(name: string): Result.Result<string, AppDirsSegmentError> {
		const segment = toSegment(name);
		if (segment === "") return Result.fail(new AppDirsSegmentError({ input: name, reason: "empty" }));
		if (segment === ".") return Result.fail(new AppDirsSegmentError({ input: name, reason: "dot" }));
		if (segment === "..") return Result.fail(new AppDirsSegmentError({ input: name, reason: "dot-dot" }));
		return Result.succeed(segment);
	}

	/**
	 * Resolve the namespace's directories against the ambient {@link Xdg}
	 * environment and platform.
	 *
	 * @remarks
	 * The error channel is `never`. The one failure that could happen during
	 * resolution — an unset home directory (`HOME`, or on `win32` both
	 * `USERPROFILE` and `HOME`) — surfaces on {@link Xdg.layer} as an
	 * `XdgEnvError`, before an `AppDirs` exists at all.
	 *
	 * The native rung reads {@link CurrentPlatform}, as {@link Xdg.layer} does;
	 * provide any override once at the edge so both see the same platform.
	 */
	static layer(options: AppDirsOptions): Layer.Layer<AppDirs, never, Xdg | FileSystem.FileSystem | Path.Path> {
		return Layer.effect(
			AppDirs,
			Effect.gen(function* () {
				const invalid = badNamespace(options.namespace);
				if (invalid !== undefined) return yield* Effect.die(invalid);

				const paths = yield* Xdg;
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const platform = yield* CurrentPlatform;

				const dirs = resolveAll(options, paths, platform, path);

				const makeDir = (kind: AppDirKind, target: string): Effect.Effect<string, AppDirsError> =>
					fs.makeDirectory(target, { recursive: true }).pipe(
						Effect.mapError((cause) => new AppDirsError({ directory: kind, path: target, cause })),
						Effect.as(target),
					);

				const runtimeDir = dirs.runtime;
				const ensureRuntime: Effect.Effect<Option.Option<string>, AppDirsError> = (
					runtimeDir === undefined
						? Effect.succeed(Option.none<string>())
						: Effect.map(makeDir("runtime", runtimeDir), Option.some)
				).pipe(SpanSeal.seal, Effect.withSpan("effected.xdg.AppDirs.ensureRuntime"));

				return {
					namespace: options.namespace,
					dirs,
					ensureConfig: makeDir("config", dirs.config).pipe(
						SpanSeal.seal,
						Effect.withSpan("effected.xdg.AppDirs.ensureConfig"),
					),
					ensureData: makeDir("data", dirs.data).pipe(
						SpanSeal.seal,
						Effect.withSpan("effected.xdg.AppDirs.ensureData"),
					),
					ensureCache: makeDir("cache", dirs.cache).pipe(
						SpanSeal.seal,
						Effect.withSpan("effected.xdg.AppDirs.ensureCache"),
					),
					ensureState: makeDir("state", dirs.state).pipe(
						SpanSeal.seal,
						Effect.withSpan("effected.xdg.AppDirs.ensureState"),
					),
					ensureRuntime,
					ensure: Effect.gen(function* () {
						yield* makeDir("config", dirs.config);
						yield* makeDir("data", dirs.data);
						yield* makeDir("cache", dirs.cache);
						yield* makeDir("state", dirs.state);
						if (dirs.runtime !== undefined) yield* makeDir("runtime", dirs.runtime);
						return dirs;
					}).pipe(SpanSeal.seal, Effect.withSpan("effected.xdg.AppDirs.ensure")),
				} satisfies AppDirsShape;
			}),
		);
	}
}
