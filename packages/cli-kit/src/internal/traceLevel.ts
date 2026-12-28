import { TraceLevel } from "@effected/kit";
import * as Effect from "effect/Effect";
import type * as LogLevel from "effect/LogLevel";
import * as Option from "effect/Option";

/**
 * The trace level, as `CliLog`'s level is read: the explicit `level` when given (the variable is then not read at all),
 * else the variable named `envVar` through `@effected/kit`'s `TraceLevel.read`, so a CLI and a server of the same
 * application give one variable one meaning. `undefined` when neither sets one (unset or empty), so the ambient level
 * stays; a value that is not a level is ignored the same way, with the warning to log.
 *
 * @internal
 */
export const readTraceLevel = (
	explicit: LogLevel.LogLevel | undefined,
	envVar: string | undefined,
): Effect.Effect<{ readonly level: LogLevel.LogLevel | undefined; readonly invalid: string | undefined }> => {
	if (explicit !== undefined) return Effect.succeed({ level: explicit, invalid: undefined });
	if (envVar === undefined) return Effect.succeed({ level: undefined, invalid: undefined });
	return Effect.map(TraceLevel.read(envVar), (reading) => ({
		level: Option.getOrUndefined(reading.level),
		invalid: Option.getOrUndefined(reading.invalid),
	}));
};
