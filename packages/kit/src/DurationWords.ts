import * as Duration from "effect/Duration";
import * as Option from "effect/Option";

/**
 * A unit {@link DurationWords.format} can write, largest first.
 *
 * @public
 */
export type DurationWordsUnit = "days" | "hours" | "minutes" | "seconds" | "milliseconds";

/**
 * Options for {@link DurationWords.format}.
 *
 * @public
 */
export interface DurationWordsOptions {
	/**
	 * The most units written, counting only the units that are not zero; `2` by default, so `2 hours 30 minutes`.
	 * `Infinity` writes every one. Anything else that is not a positive integer throws a `RangeError`.
	 */
	readonly parts?: number | undefined;
	/** The smallest unit written; `milliseconds` by default. Whatever is left below it is dropped, never rounded up. */
	readonly smallest?: DurationWordsUnit | undefined;
}

const WORD_UNITS: ReadonlyArray<{
	readonly unit: DurationWordsUnit;
	readonly singular: string;
	readonly part: "days" | "hours" | "minutes" | "seconds" | "millis";
}> = [
	{ unit: "days", singular: "day", part: "days" },
	{ unit: "hours", singular: "hour", part: "hours" },
	{ unit: "minutes", singular: "minute", part: "minutes" },
	{ unit: "seconds", singular: "second", part: "seconds" },
	{ unit: "milliseconds", singular: "millisecond", part: "millis" },
];

const format = (input: Duration.Input, options?: DurationWordsOptions): string => {
	const max = options?.parts ?? 2;
	if (max !== Number.POSITIVE_INFINITY && (!Number.isInteger(max) || max < 1)) {
		throw new RangeError(`DurationWords.format: parts must be a positive integer or Infinity, received ${max}`);
	}
	const smallest = options?.smallest ?? "milliseconds";
	const last = WORD_UNITS.findIndex((entry) => entry.unit === smallest);
	if (last === -1) {
		throw new RangeError(`DurationWords.format: smallest must be a duration unit, received ${String(smallest)}`);
	}
	const zero = `0 ${smallest}`;
	const duration = Option.getOrUndefined(Duration.fromInput(input));
	if (duration === undefined || Duration.isNegative(duration)) return zero;
	if (!Duration.isFinite(duration)) return "infinity";
	const fragments = Duration.parts(duration);
	const words: Array<string> = [];
	for (const entry of WORD_UNITS.slice(0, last + 1)) {
		if (words.length >= max) break;
		const n = fragments[entry.part];
		if (n !== 0) words.push(`${n} ${n === 1 ? entry.singular : `${entry.singular}s`}`);
	}
	return words.length === 0 ? zero : words.join(" ");
};

/**
 * A duration in words, for a sentence: `5 minutes`, `1 minute`, `2 hours 30 minutes`, `1 day 4 hours`. Pure and
 * platform-free, so a library with no CLI dependency writes a tolerance or a timeout the way a CLI does.
 *
 * @remarks
 * `@effected/cli-kit` publishes the same function as `Fmt.durationWords`, which delegates here.
 *
 * @example
 * ```ts
 * import { DurationWords } from "@effected/kit"
 * import { Duration } from "effect"
 *
 * DurationWords.format(Duration.minutes(150)) // => "2 hours 30 minutes"
 * DurationWords.format("90 seconds", { parts: 1 }) // => "1 minute"
 * DurationWords.format(Duration.millis(90_500), { smallest: "seconds" }) // => "1 minute 30 seconds"
 * ```
 *
 * @public
 */
export class DurationWords {
	private constructor() {}

	/**
	 * A duration in words: `5 minutes`, `1 minute`, `2 hours 30 minutes`, `1 day 4 hours`.
	 *
	 * @remarks
	 * The units are days (24 hours), hours, minutes, seconds and milliseconds; weeks, months and years are never
	 * written, since their length depends on a calendar. The duration is balanced into those units as core's
	 * `Duration.parts` balances it, the units that are zero are skipped, and the first `parts` of the rest (two by
	 * default) are written, each with its count and its noun, singular for exactly one, joined by spaces with no
	 * `and` or commas. So `1 day 0 hours 5 minutes` is `1 day 5 minutes`.
	 *
	 * Nothing is rounded: whatever is left below the last unit written, or below `smallest`, is dropped, so the text
	 * never says more time than there is (`2 hours 59 minutes 59 seconds` with two parts is `2 hours 59 minutes`).
	 * Below a millisecond is always dropped.
	 *
	 * Zero, and anything shorter than one `smallest` unit, is `0` and the plural of `smallest`: `0 milliseconds` by
	 * default, `0 seconds` with `smallest: "seconds"`. An infinite duration is `infinity`. A negative duration, negative
	 * infinity, and an input `Duration.Input` cannot read (an unparseable string, `NaN`) are treated as zero: a
	 * formatter in a render path never throws on its input. A number is milliseconds and a `bigint` nanoseconds, as in
	 * core. Core's `Duration.format` is compact only, so this is not a copy of it.
	 *
	 * Only a malformed option throws: a `parts` that is not a positive integer or `Infinity`, or a `smallest` that is
	 * not a {@link DurationWordsUnit}, is a `RangeError`.
	 *
	 * @param input - the duration; a number is milliseconds
	 * @param options - how many units, and the smallest one written
	 */
	static readonly format: (input: Duration.Input, options?: DurationWordsOptions) => string = format;
}
