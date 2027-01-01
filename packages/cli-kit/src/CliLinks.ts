import type * as Audience from "@effected/env/Audience";
import * as RuntimeEnv from "@effected/env/RuntimeEnv";
import * as Walker from "@effected/walker/Walker";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import type * as LayerType from "effect/Layer";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type { LinkTarget } from "./Doc.js";
import { sanitize } from "./Fmt.js";
import { isAllowedLinkUrl } from "./internal/linkScheme.js";
import { DRIVE, UNC, encodeForOsc8, fileUrlPath } from "./internal/linkTarget.js";
import { linkedFile } from "./internal/paths.js";

/** ESC, built at run time: a bundler may print a control-character escape into a bundle as a raw byte. */
const ESC = String.fromCodePoint(0x1b);

/**
 * Whether file links open in an editor.
 *
 * @remarks
 * `vscode` writes `vscode://file/<path>:<line>:<col>`, `file` writes `file://<path>`, `off` writes no file link, and
 * `auto` picks `vscode` when it finds a signal of VS Code and `file` otherwise.
 *
 * @public
 */
export type EditorLinks = "auto" | "vscode" | "file" | "off";

/**
 * The shape of the {@link CliLinks} service: the mode decided, and the URL a link target becomes.
 *
 * @public
 */
export interface CliLinksShape {
	/** The mode `auto` resolved to, or the one that was asked for. */
	readonly mode: "vscode" | "file" | "off";
	/**
	 * The URL a target opens, or `None` when it has none.
	 *
	 * @remarks
	 * A `{ url }` target is its URL, whatever the mode. A `{ file }` target is `vscode://file/<path>:<line>:<col>` or
	 * `file://<path>`, with the path URL-encoded; `off` gives it none, and so does a relative path when the layer
	 * has no working directory to resolve it against. A column needs a line.
	 *
	 * A `{ file, base }` target is `file` under `base`, joined as {@link CliPath.resolve} joins them, so a report links
	 * the paths it shows relative to a directory without building the absolute path itself. A `file` that is not at
	 * or under `base` (an absolute path elsewhere, a `..` that climbs out) has no URL; a relative `base` is resolved
	 * against the working directory like any relative file.
	 *
	 * That confinement is done here, by the kit's own `target`, and nowhere else: the renderers and
	 * {@link CliLinks.linker} hand a target over exactly as the document holds it, `file` and `base` neither joined nor
	 * checked. A hand-written shape (a custom `target` passed as `links` to `Render.contextOf`) therefore receives
	 * `{ file, base }` raw, and a mapper that writes `file` into a URL as it stands links outside `base` whenever
	 * `file` is absolute or climbs out. Take the file from {@link CliLinks.fileOf} first, and write no link when it
	 * is `None`.
	 */
	readonly target: (target: LinkTarget) => Option.Option<string>;
}

/**
 * Options for {@link CliLinks.layer}.
 *
 * @public
 */
export interface CliLinksOptions {
	/** The setting, `auto` by default. An environment variable the consumer names beats it. */
	readonly editorLinks?: EditorLinks | undefined;
	/** The environment variable that overrides the setting, read through `Config`. Not read unless named. */
	readonly envVar?: string | undefined;
	/** The working directory; `PWD` through `Config`, then `Path.resolve(".")`, when omitted. */
	readonly cwd?: string | undefined;
}

/**
 * The options of {@link CliLinks.linker}.
 *
 * @public
 */
export interface CliLinksLinkerOptions {
	/** The service that turns a target into a URL. */
	readonly links: CliLinksShape;
	/** Whether the stream's terminal renders OSC 8 hyperlinks. */
	readonly hyperlinks: boolean;
	/** Who the output is for. */
	readonly audience: Audience.Kind;
}

/** The most directories the ascent climbs above the working directory, so it looks at most at 65. */
const MAX_ASCENT = 64;

const MODES: ReadonlyArray<EditorLinks> = ["auto", "vscode", "file", "off"];

const parseSetting = (raw: string): EditorLinks | undefined => MODES.find((mode) => mode === raw.trim().toLowerCase());

/** A URL with its control characters and line breaks removed: none is legal in one, and each could end an OSC 8 early. */
const cleanUrl = (url: string): string => sanitize(url.replace(/[\r\n]/g, ""));

const makeTarget =
	(mode: "vscode" | "file" | "off", absolute: (file: string) => string | undefined) =>
	(target: LinkTarget): Option.Option<string> => {
		if ("url" in target) {
			const url = cleanUrl(target.url);
			return url === "" || !isAllowedLinkUrl(url) ? Option.none() : Option.some(url);
		}
		if (mode === "off") return Option.none();
		// A file with a `base` is resolved under it first, and has no link when it is not at or under it.
		const file = linkedFile(target);
		const resolved = file === undefined ? undefined : absolute(file);
		if (resolved === undefined) return Option.none();
		const path = fileUrlPath(resolved);
		if (path === undefined) return Option.none();
		if (mode === "file") return Option.some(`file://${path}`);
		const position =
			target.line === undefined ? "" : target.col === undefined ? `:${target.line}` : `:${target.line}:${target.col}`;
		return Option.some(`vscode://file${path}${position}`);
	};

const isDirectory = (fs: FileSystem.FileSystem, path: string): Effect.Effect<boolean> =>
	fs.stat(path).pipe(
		Effect.map((info) => info.type === "Directory"),
		Effect.orElseSucceed(() => false),
	);

const exists = (fs: FileSystem.FileSystem, path: string): Effect.Effect<boolean> =>
	fs.exists(path).pipe(Effect.orElseSucceed(() => false));

/**
 * The nearest directory, from `cwd` up, that holds `.git` or `pnpm-workspace.yaml`.
 *
 * It looks at `cwd` and then climbs at most {@link MAX_ASCENT} directories, through `Walker.ascend`, which also stops
 * where `dirname` reaches a fixpoint (the filesystem root). `Walker.firstMatch` absorbs a failed probe as "not a root",
 * so one unreadable directory never hides a root above it. `None` when there is none.
 */
const findRoot = (fs: FileSystem.FileSystem, path: Path.Path, cwd: string): Effect.Effect<Option.Option<string>> =>
	Walker.ascend(cwd, { maxDepth: MAX_ASCENT + 1 }).pipe(
		Effect.provideService(Path.Path, path),
		Effect.flatMap((directories) =>
			Walker.firstMatch(directories, (directory) =>
				Effect.gen(function* () {
					return (
						(yield* exists(fs, path.join(directory, ".git"))) ||
						(yield* exists(fs, path.join(directory, "pnpm-workspace.yaml")))
					);
				}),
			),
		),
	);

const readOption = (name: string): Effect.Effect<Option.Option<string>> =>
	Config.option(Config.String(name)).pipe(Effect.orElseSucceed(() => Option.none<string>()));

interface Ambient {
	readonly fs: Option.Option<FileSystem.FileSystem>;
	readonly path: Option.Option<Path.Path>;
}

const build = (
	options: CliLinksOptions,
	ambient: Ambient,
): Effect.Effect<CliLinksShape, never, RuntimeEnv.CurrentRuntimeEnv> =>
	Effect.gen(function* () {
		const runtime = yield* RuntimeEnv.CurrentRuntimeEnv;
		const raw =
			options.envVar === undefined ? "" : Option.getOrElse(yield* readOption(options.envVar), () => "").trim();
		const fromEnv = parseSetting(raw);
		// A value that is not a mode warns once, as the audience override does, and the option is used.
		if (options.envVar !== undefined && raw !== "" && fromEnv === undefined) {
			yield* Effect.logWarning(`${options.envVar}=${raw} is not one of ${MODES.join("|")}; ignoring it`);
		}
		const setting = fromEnv ?? options.editorLinks ?? "auto";

		// The working directory: the option, else PWD, else where the path service resolves ".".
		const pwd = options.cwd === undefined ? yield* readOption("PWD") : Option.none<string>();
		const cwd =
			options.cwd ??
			Option.getOrUndefined(pwd) ??
			(Option.isSome(ambient.path) ? ambient.path.value.resolve(".") : undefined);
		const path = Option.getOrUndefined(ambient.path);
		const absolute = (file: string): string | undefined => {
			// A UNC path is not on this machine: it must not be resolved against the working directory as a filename.
			if (UNC.test(file)) return undefined;
			if (DRIVE.test(file)) return file;
			if (path === undefined) return file.startsWith("/") ? file : undefined;
			if (path.isAbsolute(file)) return file;
			return cwd === undefined ? undefined : path.resolve(cwd, file);
		};

		const mode: "vscode" | "file" | "off" =
			setting !== "auto"
				? setting
				: Option.exists(runtime.terminal, (terminal) => terminal.name === "vscode")
					? "vscode"
					: yield* Effect.gen(function* () {
							if (Option.isNone(ambient.fs) || path === undefined || cwd === undefined) return "file" as const;
							const root = yield* findRoot(ambient.fs.value, path, cwd);
							const base = Option.getOrElse(root, () => cwd);
							return (yield* isDirectory(ambient.fs.value, path.join(base, ".vscode")))
								? ("vscode" as const)
								: ("file" as const);
						});
		return { mode, target: makeTarget(mode, absolute) };
	});

/**
 * Editor-aware links for file targets: where a link to a file opens.
 *
 * @remarks
 * The mode is decided once, when the layer is built. `auto` is `vscode` when the `CurrentRuntimeEnv` terminal is
 * `vscode` (`TERM_PROGRAM=vscode`) or a `.vscode/` directory sits at the project root, and `file` otherwise. The
 * root is the nearest directory, from the working directory up, that holds `.git` or `pnpm-workspace.yaml`; the
 * climb is bounded, at most 64 directories above the working directory, and stops where `Path.dirname` reaches the
 * filesystem root. With no root, the working directory itself is checked.
 *
 * Whether a link is written at all is a separate question, answered by {@link CliLinks.linker}.
 *
 * @public
 */
export class CliLinks extends Context.Service<CliLinks, CliLinksShape>()("@effected/cli-kit/CliLinks") {
	/**
	 * The links for the working directory, reading the filesystem for a `.vscode/` directory.
	 *
	 * @remarks
	 * A layer-returning function mints a fresh layer per call: call it once and bind the result to a constant.
	 *
	 * @param options - the setting, the environment variable that overrides it, and the working directory
	 */
	static readonly layer = (
		options: CliLinksOptions = {},
	): LayerType.Layer<CliLinks, never, FileSystem.FileSystem | Path.Path | RuntimeEnv.CurrentRuntimeEnv> =>
		Layer.effect(
			CliLinks,
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				return yield* build(options, { fs: Option.some(fs), path: Option.some(path) });
			}),
		);

	/**
	 * Links fixed to a mode, with no filesystem: a relative path has no link, since there is no working directory.
	 *
	 * @param mode - `vscode`, `file` or `off`
	 */
	static readonly layerTest = (mode: "vscode" | "file" | "off"): LayerType.Layer<CliLinks> =>
		Layer.succeed(CliLinks, {
			mode,
			target: makeTarget(mode, (file) => (file.startsWith("/") || DRIVE.test(file) ? file : undefined)),
		});

	/**
	 * The file a `{ file, base }` target names, confined to its base: `file` as it is when the target has no `base`,
	 * `file` resolved under `base` (as {@link CliPath.resolve} joins them) when it is at or under it, and `None` when
	 * it is not, because it is absolute elsewhere or climbs out with `..`, or when `base` is a UNC path.
	 *
	 * @remarks
	 * The check every {@link CliLinks} layer's `target` makes before it writes a file URL, for a custom `target` to
	 * make too. Pure string arithmetic: it reads no filesystem and no working directory, follows no symbolic link, and
	 * a relative `base` gives a relative result, still to be resolved against a working directory.
	 *
	 * @example
	 * ```ts
	 * import type { CliLinksShape } from "@effected/cli-kit"
	 * import { CliLinks } from "@effected/cli-kit"
	 * import { Option } from "effect"
	 *
	 * const links: CliLinksShape = {
	 * 	mode: "file",
	 * 	target: (target) =>
	 * 		"url" in target
	 * 			? Option.none()
	 * 			: Option.map(CliLinks.fileOf(target), (file) => `https://docs.example/view?path=${encodeURIComponent(file)}`),
	 * }
	 * ```
	 *
	 * @param target - the file, and the directory it must stay under
	 */
	static readonly fileOf = (target: {
		readonly file: string;
		readonly base?: string | undefined;
	}): Option.Option<string> =>
		Option.fromUndefinedOr(
			linkedFile(target.base === undefined ? { file: target.file } : { file: target.file, base: target.base }),
		);

	/**
	 * The function that writes a link: a target and a label in, the label out, wrapped in OSC 8 when it should be.
	 *
	 * @remarks
	 * It writes the hyperlink `ESC ] 8 ; ; URL ESC \ label ESC ] 8 ; ; ESC \` only when the stream's terminal can
	 * render it (`hyperlinks`) and the audience is not an agent, which never gets an escape of any kind; in every other
	 * case, and whenever the target has no URL, it returns the label unchanged. The URL has its control characters
	 * removed again here, so a hostile target cannot end the sequence early or start another, and a URL whose scheme is
	 * not one a link may have (`javascript:`, `data:`, and the like; the same list markdown uses) is the label alone. It is pure and cheap,
	 * which {@link RenderContext}'s `link` requires.
	 *
	 * @param options - the links, whether hyperlinks are available, and the audience
	 */
	static readonly linker =
		(options: CliLinksLinkerOptions) =>
		(target: LinkTarget, label: string): string => {
			if (!options.hyperlinks || options.audience === "agent") return label;
			const url = options.links.target(target);
			if (Option.isNone(url)) return label;
			const written = encodeForOsc8(cleanUrl(url.value));
			if (!isAllowedLinkUrl(written)) return label;
			return `${ESC}]8;;${written}${ESC}\\${label}${ESC}]8;;${ESC}\\`;
		};
}

/**
 * The links for {@link CliEnv.layer}: the same as {@link CliLinks.layer}, except that `FileSystem` and `Path` are
 * taken from the environment if it has them, not required.
 *
 * Without them there is no `.vscode/` to look for and no working directory to resolve a relative path against, so
 * `auto` is `vscode` only on the terminal signal. This keeps the requirements of `CliEnv.layer` and of every
 * `CliRuntime.main` overload unchanged.
 *
 * @internal
 */
export const ambientLinksLayer = (
	options: CliLinksOptions = {},
): LayerType.Layer<CliLinks, never, RuntimeEnv.CurrentRuntimeEnv> =>
	Layer.effect(
		CliLinks,
		Effect.gen(function* () {
			const fs = yield* Effect.serviceOption(FileSystem.FileSystem);
			const path = yield* Effect.serviceOption(Path.Path);
			return yield* build(options, { fs, path });
		}),
	);
