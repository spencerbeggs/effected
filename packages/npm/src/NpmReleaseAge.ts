// The `NpmReleaseAge` concept: npm's own release-age window, as the pure
// analogue of pnpm's gate. npm reads `min-release-age` (a number of DAYS, off
// when unset) and `min-release-age-exclude` (package names or name patterns
// exempt from the window). A version is admitted when it was published at or
// before `now - days`, or when the package name is excluded.

import * as GlobPattern from "@effected/glob/GlobPattern";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { NpmConfig } from "./NpmConfig.js";

const MS_PER_DAY = 86_400_000;

// The options npm passes minimatch for this setting (`release-age-exclude.js` in
// @npmcli/arborist). An entry only ever widens the exemption, so the syntax that
// could turn one into a match-all stays literal.
const EXCLUDE_OPTIONS = GlobPattern.GlobPatternOptions.make({ nonegate: true, nocomment: true, noext: true });

// An entry exempts the name it spells, or the names its pattern matches. One
// that does not compile exempts only the name it spells. So does one holding a
// backslash: npm's minimatch and the kit's engine read an escape after a
// wildcard differently (`*\-cli` matches `x-cli` in one only), and a wrong
// exemption skips the wait where a wrong hold only delays it.
const exempts = (entry: string, name: string): boolean => {
	if (entry === name) return true;
	if (entry.includes("\\")) return false;
	const compiled = GlobPattern.compileResult(entry, EXCLUDE_OPTIONS);
	return Result.isSuccess(compiled) && compiled.success.matches(name);
};

// The widest window whose cutoff is a date at all; past it npm computes an invalid one.
const MAX_DAYS = 99_000_000;

// The window in days, as npm computes it, or `undefined` for a value it fails on. A scalar 0 turns the filter
// off, where a list's 0 is a cutoff of now. Several list lines are never one number.
const parseDays = (config: NpmConfig): Option.Option<number> | undefined => {
	const list = Object.hasOwn(config.lists, "min-release-age");
	const values = config.list("min-release-age");
	if (values.length === 0) return Option.none();
	const days = values.length === 1 ? Number(values[0]) : Number.NaN;
	if (!(Math.abs(days) <= MAX_DAYS)) return undefined;
	return days === 0 && !list ? Option.none() : Option.some(days);
};

/**
 * `min-release-age` is set to something that is not a number of days, such as
 * `7d`. npm refuses to install on such a value, so it is never read as "no
 * window".
 *
 * @remarks
 * The message names the key and not the value, because `${VAR}` in an npmrc puts
 * an environment variable's text in the value; read it from `value`.
 *
 * @public
 */
export class NpmReleaseAgeError extends Schema.TaggedError<NpmReleaseAgeError>()("NpmReleaseAgeError", {
	/** The setting that could not be read. */
	key: Schema.Literal("min-release-age"),
	/** The setting's value; several `min-release-age[]=` lines are joined with commas. */
	value: Schema.String,
}) {
	override get message(): string {
		return `npm setting ${this.key} is not a number of days`;
	}
}

/**
 * npm's release-age window: `min-release-age` (days; `None` means off) and
 * `min-release-age-exclude` (package names or name patterns exempt from it).
 *
 * @remarks
 * Not pnpm's `minimumReleaseAge`: npm counts days where pnpm counts minutes,
 * and npm's exclude list is matched with minimatch (`*` does not cross `/`)
 * where pnpm's `*` matches any run of characters. The clock is the caller's.
 * `fromConfig` reads `min-release-age-exclude` in its array form
 * (`min-release-age-exclude[]=`) or scalar form, splits every value on commas,
 * trims, drops empties and removes duplicates, as npm does.
 *
 * An exclude entry exempts the package whose name it spells exactly, and every
 * name it matches as a pattern of `*`, `?`, `[…]` and braces. A leading `!`, a
 * leading `#` and the extended patterns (`!(…)`, `?(…)`, `*(…)`, `+(…)`,
 * `@(…)`) have no meaning of their own, so `!foo` does not exempt every package
 * but `foo`: it exempts nothing but a package literally named `!foo`. An entry that is not a valid pattern, or that
 * holds a backslash, exempts only the name it spells; npm reads the backslash as
 * an escape, so it can exempt a package that is held back here.
 *
 * @public
 */
export class NpmReleaseAge extends Schema.Class<NpmReleaseAge>("NpmReleaseAge")({
	/** Days a published version must age; `None` means the window is off. */
	days: Schema.Option(Schema.Number),
	/**
	 * Package names or name patterns exempt from the window. A leading `!` or `#`
	 * and extended patterns such as `!(…)` are literal, as npm reads them. An
	 * entry holding a backslash is a name, never a pattern.
	 */
	exclude: Schema.Array(Schema.String),
}) {
	/**
	 * Reads the window from a resolved npm configuration, synchronously. A
	 * `min-release-age` that is not a number of days, such as `7d`, is a
	 * {@link NpmReleaseAgeError}: npm refuses to install on one.
	 *
	 * @remarks
	 * An absent setting, `0` and an empty value turn the window off. A negative
	 * number is a window that ends that many days after `now`, so it holds back
	 * only a version dated later still. In an npmrc `true` is one day, `false` is
	 * off and `null` leaves the setting of the file below in force; in an
	 * `npm_config_*` variable those words are errors. One `min-release-age[]=7`
	 * line reads as `7`, and more than one line is an error.
	 *
	 * @param config - The resolved npm configuration.
	 */
	static fromConfigResult(config: NpmConfig): Result.Result<NpmReleaseAge, NpmReleaseAgeError> {
		const days = parseDays(config);
		if (days === undefined) {
			return Result.fail(
				new NpmReleaseAgeError({ key: "min-release-age", value: config.list("min-release-age").join(",") }),
			);
		}
		const exclude = [
			...new Set(
				config
					.list("min-release-age-exclude")
					.flatMap((value) => value.split(","))
					.map((value) => value.trim())
					.filter((value) => value !== ""),
			),
		];
		return Result.succeed(NpmReleaseAge.make({ days, exclude }));
	}

	/**
	 * Reads the window from a resolved npm configuration, failing with
	 * {@link NpmReleaseAgeError} where {@link NpmReleaseAge.fromConfigResult}
	 * answers a failure. The same rules, with a tracing span.
	 */
	static readonly fromConfig = Effect.fn("effected.npm.NpmReleaseAge.fromConfig")(function* (config: NpmConfig) {
		return yield* Effect.fromResult(NpmReleaseAge.fromConfigResult(config));
	}, SpanSeal.seal);

	/**
	 * Whether a version of `name` published at `publishedAt` passes the window
	 * at `now`: always when the window is off or an exclude entry exempts the
	 * name, otherwise when it is at least `days` old.
	 *
	 * @remarks
	 * An entry exempts the name it spells or matches as a pattern. A leading `!`
	 * or `#` and extended patterns such as `!(…)` are literal, as npm reads them.
	 * A negated character class is a pattern like any other: `[!a]*` exempts every
	 * unscoped name that does not start with `a`. An entry holding a backslash
	 * exempts only the name it spells.
	 *
	 * @param name - The package name.
	 * @param publishedAt - When the version was published.
	 * @param now - The caller's clock.
	 */
	admits(name: string, publishedAt: Date, now: Date): boolean {
		if (Option.isNone(this.days)) return true;
		if (this.exclude.some((entry) => exempts(entry, name))) return true;
		return publishedAt.getTime() <= now.getTime() - this.days.value * MS_PER_DAY;
	}
}
