import type { LogLevel } from "effect";
import { Config, Effect, Option } from "effect";
import { LEVELS, parseLevel } from "./levels.js";

/**
 * The trace level, as `CliLog`'s level is read: the explicit `level` when given (the variable is then not read at all),
 * else the variable named `envVar` through `Config`, in any spelling `CliLog.parseLevel` accepts, unset or empty
 * meaning `All`. A value that is not a level is ignored, with the warning to log.
 *
 * @internal
 */
export const readTraceLevel = (
	explicit: LogLevel.LogLevel | undefined,
	envVar: string | undefined,
): Effect.Effect<{ readonly level: LogLevel.LogLevel; readonly invalid: string | undefined }> =>
	Effect.gen(function* () {
		if (explicit !== undefined) return { level: explicit, invalid: undefined };
		if (envVar === undefined) return { level: "All", invalid: undefined };
		const raw = yield* Config.option(Config.String(envVar)).pipe(Effect.orElseSucceed(() => Option.none<string>()));
		if (Option.isNone(raw) || raw.value === "") return { level: "All", invalid: undefined };
		const level = parseLevel(raw.value);
		if (Option.isSome(level)) return { level: level.value, invalid: undefined };
		return {
			level: "All",
			invalid: `${envVar}=${raw.value} is not a trace level (${[...LEVELS.keys()].join("|")}); ignoring it`,
		};
	});
