import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import type * as LogLevel from "effect/LogLevel";
import * as Option from "effect/Option";
import * as References from "effect/References";
import * as Tracer from "effect/Tracer";

const LEVELS: ReadonlyMap<string, LogLevel.LogLevel> = new Map<string, LogLevel.LogLevel>([
	["all", "All"],
	["trace", "Trace"],
	["debug", "Debug"],
	["info", "Info"],
	["warn", "Warn"],
	["warning", "Warn"],
	["error", "Error"],
	["fatal", "Fatal"],
	["none", "None"],
]);

/**
 * What {@link TraceLevel.read} found in an environment variable.
 *
 * @public
 */
export interface TraceLevelReading {
	/** The level the variable sets, and `Option.none()` when it is unset, empty or not a level. */
	readonly level: Option.Option<LogLevel.LogLevel>;
	/** The one warning to report when the variable holds something that is not a level, and `Option.none()` otherwise. */
	readonly invalid: Option.Option<string>;
}

/**
 * The trace level from an environment variable: one variable with one meaning across every entry point of an
 * application (a CLI, an MCP server, a Language Server).
 *
 * @remarks
 * A level is spelled `all`, `trace`, `debug`, `info`, `warn` or `warning`, `error`, `fatal` or `none`, in any case:
 * the spellings `@effected/cli-kit`'s `CliRuntime.main` accepts for `env.trace.envVar`, which reads through this
 * module. A variable that is unset or empty leaves the ambient `Tracer.MinimumTraceLevel` in force. A value that is
 * not a level is ignored the same way, with one warning naming the variable, the value and the spellings.
 *
 * @example
 * ```ts
 * import { TraceLevel } from "@effected/kit"
 * import { Effect } from "effect"
 *
 * // OKFIT_TRACE_LEVEL=debug samples spans at Debug and above for the whole program.
 * const program = serve.pipe(Effect.provide(TraceLevel.layerFromEnv("OKFIT_TRACE_LEVEL")))
 * ```
 *
 * @public
 */
export class TraceLevel {
	private constructor() {}

	/** Every accepted spelling, lower case, with the level it names. */
	static readonly spellings: ReadonlyMap<string, LogLevel.LogLevel> = LEVELS;

	/** A level from its spelling, in any case, and `Option.none()` for anything else. */
	static readonly parse = (text: string): Option.Option<LogLevel.LogLevel> =>
		Option.fromUndefinedOr(LEVELS.get(text.toLowerCase()));

	/**
	 * Read the variable named `envVar` through `Config`, so a test's `ConfigProvider` stands in for the environment.
	 * Never fails: a variable `Config` cannot read is unset.
	 */
	static readonly read = (envVar: string): Effect.Effect<TraceLevelReading> =>
		Config.option(Config.String(envVar)).pipe(
			Effect.orElseSucceed(() => Option.none<string>()),
			Effect.map((raw): TraceLevelReading => {
				if (Option.isNone(raw) || raw.value === "") return { level: Option.none(), invalid: Option.none() };
				const level = TraceLevel.parse(raw.value);
				if (Option.isSome(level)) return { level, invalid: Option.none() };
				return {
					level,
					invalid: Option.some(
						`${envVar}=${raw.value} is not a trace level (${[...LEVELS.keys()].join("|")}); ignoring it`,
					),
				};
			}),
		);

	/**
	 * A layer that sets `Tracer.MinimumTraceLevel` from the variable named `envVar`, or provides nothing when the
	 * variable sets no level. A value that is not a level is logged once, as a warning, on stderr, when the layer is
	 * built: stdout is the wire of a stdio server.
	 */
	static readonly layerFromEnv = (envVar: string): Layer.Layer<never> =>
		Layer.unwrap(
			Effect.gen(function* () {
				const reading = yield* TraceLevel.read(envVar);
				if (Option.isSome(reading.invalid)) {
					yield* Effect.logWarning(reading.invalid.value).pipe(Effect.provideService(References.LogToStderr, true));
				}
				return Option.match(reading.level, {
					onNone: () => Layer.empty,
					onSome: (level) => Layer.succeed(Tracer.MinimumTraceLevel, level),
				});
			}),
		);
}
