import type { LogLevel } from "effect";
import { Option } from "effect";

/**
 * The accepted spellings of a level, lower-cased, to the level they mean. A `Map`, so no inherited key matches.
 *
 * @internal
 */
export const LEVELS: ReadonlyMap<string, LogLevel.LogLevel> = new Map([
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
 * A level's spelling, in any case, to the level it means.
 *
 * @internal
 */
export const parseLevel = (text: string): Option.Option<LogLevel.LogLevel> =>
	Option.fromUndefinedOr(LEVELS.get(text.toLowerCase()));
