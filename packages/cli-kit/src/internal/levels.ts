import { TraceLevel } from "@effected/kit";
import type { LogLevel, Option } from "effect";

/**
 * The accepted spellings of a level, lower-cased, to the level they mean: `@effected/kit`'s `TraceLevel.spellings`, so
 * a log level and a trace level, in a CLI or a server, are spelled alike.
 *
 * @internal
 */
export const LEVELS: ReadonlyMap<string, LogLevel.LogLevel> = TraceLevel.spellings;

/**
 * A level from any accepted spelling, in any case: `@effected/kit`'s `TraceLevel.parse`.
 *
 * @internal
 */
export const parseLevel = (text: string): Option.Option<LogLevel.LogLevel> => TraceLevel.parse(text);
