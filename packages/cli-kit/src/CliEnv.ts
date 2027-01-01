import * as Audience from "@effected/env/Audience";
import type * as ColorLevel from "@effected/env/ColorLevel";
import * as RuntimeEnv from "@effected/env/RuntimeEnv";
import * as TerminalEnv from "@effected/env/TerminalEnv";
import * as ConfigProvider from "effect/ConfigProvider";
import type { CliOutput } from "effect/cli";
import type * as Effect from "effect/Effect";
import type * as Layer from "effect/Layer";
import * as LayerModule from "effect/Layer";
import type * as LogLevel from "effect/LogLevel";
import * as Option from "effect/Option";
import type * as Stdio from "effect/Stdio";
import type * as Terminal from "effect/Terminal";
import type { CliHelpFlags } from "./CliColor.js";
import { CliInteractive } from "./CliInteractive.js";
import type { CliLinks, EditorLinks } from "./CliLinks.js";
import { ambientLinksLayer } from "./CliLinks.js";
import type { CliLogFileOptions, CliLogOptions } from "./CliLog.js";
import { CliPrompt } from "./CliPrompt.js";
import type { CliThemeOptions } from "./CliTheme.js";
import { CliTheme } from "./CliTheme.js";
import { displayPathLayer } from "./internal/displayPath.js";
import { capabilitiesLayer } from "./internal/terminalCapabilities.js";

/**
 * Options for {@link CliEnv.layer} and for `CliRuntime.main`'s `env` option.
 *
 * @public
 */
export interface CliEnvOptions {
	/** The environment variable that overrides the audience, read through `Config`; see `Audience.layer`. */
	readonly audienceEnvVar?: string | undefined;
	/**
	 * Overrides the stderr terminal check; omitted, core's `Stdio.stderrIsTerminal` answers.
	 *
	 * @remarks
	 * The platform `Stdio` reads the host (`process.stderr.isTTY` on Node), so a program whose stdout is a terminal
	 * but whose stderr is redirected to a file writes its failure report and warnings there unpainted, with nothing
	 * passed here. A `Stdio` built with `Stdio.make` without the field answers `false`; pass this only for a host
	 * whose `Stdio` cannot say.
	 */
	readonly stderrIsTerminal?: Effect.Effect<boolean> | undefined;
	/** Options for the theme; see {@link CliThemeOptions}. */
	readonly theme?: CliThemeOptions | undefined;
	/**
	 * Diagnostics options. Only `CliRuntime.main` reads this: when given, `main` uses `CliLog.layer` with these
	 * options as the program's logger, instead of the default `CliLogger.layer()`. The platform is built under
	 * that logger, so a line it logs while building goes to stderr.
	 *
	 * @remarks
	 * It may carry the `file` option, which also writes an async NDJSON file. The platform must then provide
	 * `FileSystem` and `Path`, and `main`'s type says so when it does not.
	 *
	 * A platform or program that installs its own `Logger.layer([...])` replaces this logger set, and the
	 * diagnostics go silent with no error: do not install one. See `CliLog.layer`. Only `CliLog`'s own records can be
	 * silenced (`plainLogger: false`): what the platform logs while it builds goes through the full `CliLog` when its
	 * build-time format is NDJSON (`json`, or `auto` for an agent or a CI; see `CliLogOptions.format`) and through a plain
	 * `CliLogger` otherwise, routed by `logger.stderrFrom` as the host set it. The audience-override warning is never silenced: it is written exactly once, in NDJSON when
	 * the build-time format is NDJSON and as a plain line otherwise, to stderr alone (never stdout, whatever
	 * `logger.stderrFrom` says) and never to the host's `extraLoggers` or log file. The failure report and the `CliMessage` lines always
	 * go through a plain `CliLogger`.
	 */
	readonly log?: CliLogOptions | CliLogFileOptions | undefined;
	/**
	 * Methods of core's `CliOutput.Formatter` to replace in the one `CliRuntime.main` installs, for example
	 * `formatVersion` to name the carrier a bin runs through. Only `CliRuntime.main` reads this.
	 *
	 * @remarks
	 * `main` installs a coloured default formatter inside the platform, which shadows any formatter the platform
	 * sets; this is the way to keep a method of your own. Methods you omit keep the coloured defaults.
	 */
	readonly formatter?: Partial<CliOutput.Formatter> | undefined;
	/**
	 * How subcommand help renders flags it does not own, passed to core's `CliOutput.defaultFormatter` beside the
	 * colour decision. Only `CliRuntime.main` reads this.
	 *
	 * @remarks
	 * `inheritedFlags` covers flags a parent command shares with its subcommands (for example `CliAudience.flags()`);
	 * `globalFlags` covers the built-ins such as `--help` and `--version`. Each is `"full"` (core's default, every flag
	 * listed), `"summary"` (a one-line pointer) or `"none"`. Setting a mode here keeps the kit's colour decision, which
	 * supplying your own `formatHelpDoc` through {@link CliEnvOptions.formatter} would lose.
	 */
	readonly helpFlags?: CliHelpFlags | undefined;
	/**
	 * How an absolute path is shown: a function, or `{ relativeTo: root }` to show a path under `root` relative to it.
	 * The identity by default.
	 *
	 * @remarks
	 * It is every path the kit shows for this run: `Render.context` takes it as its default, so `Doc.print`, a
	 * `Doc.path` or file link, and a live view's `final` document follow it, and so do the stack frames of the default
	 * failure report. An explicit `displayPath` passed to `Doc.print` or `Render.context` still wins.
	 *
	 * `{ relativeTo: root }` takes an absolute `root`. A path under it is shown relative to it; `root` itself, and a path
	 * outside it, are shown absolute, since a `../..` chain says less than the absolute path. It uses the `Path` service
	 * when the platform provides one (as `CliRuntime.main`'s does), and otherwise a plain prefix test on `/` and `\`.
	 */
	readonly displayPath?: ((absolute: string) => string) | { readonly relativeTo: string } | undefined;
	/**
	 * Which frames of a defect's stack the default failure report shows: `app`, the default, leaves out every
	 * `node_modules` frame (Effect's and any other dependency's) and the runtime's own (every `node:` frame and every
	 * frame with no file), and prints how many it left out after the frames it shows, as
	 * `(+N internal frames hidden)`, or `no user frames (N internal frames hidden)` when none is left; `all` shows
	 * every frame. Applies to the report `main` writes, `FailureDetails.defaultLines` and `FailureDetails.lines`. Only
	 * `CliRuntime.main` reads this.
	 */
	readonly stackFrames?: "app" | "all" | undefined;
	/**
	 * Which spans the default failure report's `in: outer › inner` trail names: `app`, the default, leaves out the spans
	 * the kit's own packages and Effect define (judged by the file of each span's definition site under `node_modules`),
	 * `all` shows every span, and `off` drops the trail. Applies to the report `main` writes,
	 * `FailureDetails.defaultLines` and `FailureDetails.lines`. Only `CliRuntime.main` reads this.
	 */
	readonly spans?: "app" | "all" | "off" | undefined;
	/**
	 * The environment variable that sets `spans` at run time (`app`, `all` or `off`, case-insensitive), read through
	 * `Config`, as `log.envVar` sets the log level: so a user filing a bug can run `TOOL_SPANS=all tool …` without a
	 * rebuild. `spans` beats it (the variable is then not read at all); unset or empty is the default; a value that is
	 * not a setting is ignored with one warning. Not read unless named. Only `CliRuntime.main` reads this.
	 */
	readonly spansEnvVar?: string | undefined;
	/**
	 * The trace level: spans below `level` are not sampled, so a tracer is told of them as unsampled and an exporter
	 * leaves them out. Unset leaves the ambient level (core's default is `All`, every span sampled). Only
	 * `CliRuntime.main` reads this.
	 *
	 * @remarks
	 * When a level is set, `main` provides it to the program as core's `Tracer.MinimumTraceLevel`, and a span opened
	 * with a `level` below it (`Effect.withSpan(name, { level: "Debug" })`) is unsampled, as are its children. A span
	 * with no `level` is at core's `Tracer.CurrentTraceLevel`, `Info` by default.
	 *
	 * A level set here beats one set outside the program: by the `telemetry` layer, the platform, or around `main`.
	 * With none set here, that ambient level stays in force. It covers the program alone: spans opened while the
	 * environment services are built run under the tracer at the ambient level.
	 *
	 * `envVar` names the environment variable that sets the level at run time, read through `Config`, as `log.envVar`
	 * sets the log level: it takes the same spellings (`all`, `trace`, `debug`, `info`, `warn` or `warning`, `error`,
	 * `fatal`, `none`, in any case). `level` beats it (the variable is then not read at all); unset or empty leaves
	 * the ambient level; a value that is not a level is ignored with one warning, and leaves it too. Not read unless
	 * named.
	 *
	 * The level decides what is sampled, not where it goes: without a tracer (`CliRuntime.main`'s `telemetry`) no span
	 * leaves the process whatever the level.
	 */
	readonly trace?:
		| {
				/** The lowest level a span is sampled at. Beats `envVar`. */
				readonly level?: LogLevel.LogLevel | undefined;
				/** The environment variable that sets the level at run time. Not read unless named. */
				readonly envVar?: string | undefined;
		  }
		| undefined;
	/**
	 * A module of the running program itself, as a `file:` URL or an absolute path: pass the bin's `import.meta.url`.
	 * `spans: "app"` keeps the spans of the package that holds it, even when it is installed under
	 * `node_modules/@effected/` (a kit companion's bin); see `CliFailureOptions.appModule`. Only `CliRuntime.main`
	 * reads this.
	 */
	readonly appModule?: string | undefined;
	/** Whether file links open in an editor; `auto` by default. See {@link CliLinks}. */
	readonly editorLinks?: EditorLinks | undefined;
	/** The environment variable that overrides `editorLinks`, read through `Config`. Not read unless named. */
	readonly editorLinksEnvVar?: string | undefined;
}

/**
 * The services {@link CliEnv.layer} provides.
 *
 * @public
 */
export type CliEnvServices =
	RuntimeEnv.CurrentRuntimeEnv | TerminalEnv.TerminalEnv | Audience.Audience | CliTheme | CliLinks | Terminal.Terminal;

/**
 * Options for {@link CliEnv.layerTest}: the answers a test fixes. Every field has a quiet default.
 *
 * @public
 */
export interface CliEnvTestOptions {
	/** Whether standard input, output and error are all terminals; `false` by default, as for a pipe. */
	readonly tty?: boolean | undefined;
	/**
	 * The `TERM` the layer's own builds read: `dumb` makes a terminal not interactive and, with the theme's glyphs at
	 * `auto`, draws ASCII. Unset by default, whatever the host's `TERM` is.
	 */
	readonly term?: string | undefined;
	/** The audience; `human` by default. */
	readonly audience?: Audience.Kind | undefined;
	/** The width of the terminal, in columns; none by default, so a width falls back to the reader's (80). */
	readonly columns?: number | undefined;
	/** The colour level of both stdout and stderr; `none` by default. Fixed as given: `term` does not change it. */
	readonly color?: ColorLevel.ColorLevel | undefined;
	/** Options for the theme, as {@link CliEnvOptions.theme}; its glyphs are `auto` by default, so `term` decides. */
	readonly theme?: CliThemeOptions | undefined;
}

/**
 * The services {@link CliEnv.layerTest} provides.
 *
 * @public
 */
export type CliEnvTestServices = TerminalEnv.TerminalEnv | Audience.Audience | CliTheme;

/**
 * The environment services a CLI reads, built once and in the right order.
 *
 * @remarks
 * Builds `CurrentRuntimeEnv`, `TerminalEnv`, `Audience`, `CliTheme` and `CliLinks`, and sets `CliInteractive` from them, then
 * installs the two gates for the program: `CliPrompt.gateTerminal`, which replaces `Terminal` with a quiet one when
 * the run is not interactive so no prompt runner ever attaches to stdin, and `CliPrompt.gateWizard`, which drops
 * `--wizard` then. `TerminalEnv` is built from the real terminal first. The layer therefore also outputs
 * `Terminal`, the gated one, and consumers never compose the gates themselves. A
 * `Context.Reference`'s key type is `never`, so the layer's output type does not list `CliInteractive`: it sets
 * the reference rather than providing a service. Every read of the environment goes through `Config` and
 * degrades to "unset" when it fails, so building the layer does not fail on a bad provider; it fails only when
 * `Stdio` or `Terminal` do.
 *
 * `CliLinks` reads `FileSystem` and `Path` from the surrounding context if it has them, and does not require them: a
 * `.vscode/` directory is looked for, and a relative path resolved, only when the platform is provided OUTSIDE this
 * layer, as `CliRuntime.main` does. Without them `auto` is `vscode` on the terminal signal alone.
 *
 * Not interactive, the gated `Terminal`'s `readLine` fails as a quit, its input is already ended and its `display`
 * writes nothing. A program that reads piped data must read `Stdio.stdin`, and one that writes output must use
 * `Console` or `Stdio`, never `Terminal`. It also installs `CliTheme.promptTheme`, so core's prompts follow the
 * theme.
 *
 * It sets core's `TerminalCapabilities` from `TerminalEnv` (through `TerminalEnv.makeCapabilities` in `@effected/env`), so
 * the colour of core's own help, version and error output follows the kit's colour rule, and `canAnimate` is stdout
 * being a terminal that is not `dumb`. `canPrompt` alone is held at `true` whatever the terminal is: core skips a
 * fallback prompt entirely when it is `false`, which would lose `CliPrompt.fallback`'s and `CliUi.fallback`'s
 * `otherwise` in every piped run, and `CliInteractive` with `CliPrompt.gateTerminal` already owns that decision (the
 * gate quits any other prompt at once when the run is not interactive). A `TerminalCapabilities` with
 * `canPrompt: false` provided inside the program bypasses the kit's fallbacks: the parameter then fails as missing even
 * when an `otherwise` is given.
 *
 * @public
 */
export class CliEnv {
	private constructor() {}

	/**
	 * The environment services for the terminal `Stdio` and `Terminal` describe.
	 *
	 * @remarks
	 * A layer-returning function mints a fresh layer per call: call it once and bind the result to a constant.
	 *
	 * @param options - the audience env var, the stderr check and the theme options
	 */
	static readonly layer = (
		options: CliEnvOptions = {},
	): Layer.Layer<CliEnvServices, never, Stdio.Stdio | Terminal.Terminal> => {
		const base = LayerModule.mergeAll(
			RuntimeEnv.layer,
			TerminalEnv.layer(
				options.stderrIsTerminal === undefined ? undefined : { stderrIsTerminal: options.stderrIsTerminal },
			),
		);
		const withAudience = Audience.layer(
			options.audienceEnvVar === undefined ? undefined : { envVar: options.audienceEnvVar },
		).pipe(LayerModule.provideMerge(base));
		const withTheme = CliTheme.layer(options.theme).pipe(LayerModule.provideMerge(withAudience));
		// `FileSystem` and `Path` are read from the environment if it has them, not required, so this layer and every
		// `CliRuntime.main` overload keep their requirements; without them `auto` is `vscode` on the terminal signal only.
		const withLinks = ambientLinksLayer({
			...(options.editorLinks === undefined ? {} : { editorLinks: options.editorLinks }),
			...(options.editorLinksEnvVar === undefined ? {} : { envVar: options.editorLinksEnvVar }),
		}).pipe(LayerModule.provideMerge(withTheme));
		// Core's TerminalCapabilities from the kit's TerminalEnv, so core's colour follows the kit's rule. CliInteractive,
		// built over it, then holds its `canPrompt` at true: the kit's fallbacks and gateTerminal make the prompt decision.
		const withCapabilities = capabilitiesLayer.pipe(LayerModule.provideMerge(withLinks));
		// Sets the CliInteractive reference from the audience and terminal; it has no output type of its own.
		const withInteractive = CliInteractive.layer.pipe(LayerModule.provideMerge(withCapabilities));
		// The gates read CliInteractive when built, and the terminal gate wraps the REAL Terminal, which the
		// environment layers above have already read.
		// `promptTheme` bridges the theme to core's prompts, so they follow the terminal's colour too.
		return LayerModule.mergeAll(
			CliPrompt.gateTerminal,
			CliPrompt.gateWizard,
			CliTheme.promptTheme,
			// Sets the reference `Render.context` reads its default path display from; `Path` is read if it is there.
			displayPathLayer(options.displayPath),
		).pipe(LayerModule.provideMerge(withInteractive));
	};

	/**
	 * The environment services a test fixes, needing nothing and reading nothing of the host's: `TerminalEnv` and
	 * `Audience` from the answers given, `CliTheme` built from them as {@link CliEnv.layer} builds it, and
	 * `CliInteractive` set from them by the same rule (a human, every stream a terminal, and a `TERM` that is not
	 * `dumb`), and core's `TerminalCapabilities` from them as `CliEnv.layer` sets it, `canPrompt` held at `true`.
	 *
	 * @remarks
	 * `term` is handed to the theme and interactivity builds alone, through a `ConfigProvider` of their own: the
	 * program under the layer keeps its own provider, and a host's `TERM` (a test runner in a dumb terminal) never
	 * decides. A screen or a live view also needs `UiStreams` from `@effected/cli-kit/ui`, which `CliUiTest` provides; this
	 * layer provides no `Terminal` and installs neither of `CliEnv.layer`'s prompt gates.
	 *
	 * A layer-returning function mints a fresh layer per call: call it once and bind the result to a constant.
	 *
	 * @param options - whether the streams are terminals, the `TERM`, the audience, the width, the colour and the theme
	 */
	static readonly layerTest = (options: CliEnvTestOptions = {}): Layer.Layer<CliEnvTestServices> => {
		const tty = options.tty ?? false;
		const stream: Partial<TerminalEnv.StreamEnv> = {
			isTerminal: tty,
			color: options.color ?? "none",
			columns: options.columns === undefined ? Option.none() : Option.some(options.columns),
		};
		const facts = LayerModule.mergeAll(
			TerminalEnv.layerTest({ stdinIsTerminal: tty, stdout: stream, stderr: stream }),
			Audience.layerTest(options.audience ?? "human"),
		);
		// Only these two builds read TERM, and only while they are built: they get it from a provider of their own.
		const term = ConfigProvider.layer(
			ConfigProvider.fromUnknown(options.term === undefined ? {} : { TERM: options.term }),
		);
		// Core's capabilities come from the fixed facts too, never the host's process; CliInteractive holds `canPrompt` open.
		const interactive = CliInteractive.layer.pipe(LayerModule.provideMerge(capabilitiesLayer));
		return LayerModule.mergeAll(CliTheme.layer(options.theme), interactive).pipe(
			LayerModule.provide(term),
			LayerModule.provideMerge(facts),
		);
	};
}
