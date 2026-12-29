// The `NpmReleaseAge` concept: npm's own release-age window, as the pure
// analogue of pnpm's gate. npm reads `min-release-age` (a number of DAYS, off
// when unset) and `min-release-age-exclude` (package names or name patterns
// exempt from the window). A version is admitted when it was published at or
// before `now - days`, or when the package name is excluded.

import { GlobPattern, GlobPatternOptions } from "@effected/glob";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import type { NpmConfig } from "./NpmConfig.js";

const MS_PER_DAY = 86_400_000;

// The options npm passes minimatch for this setting (`release-age-exclude.js` in
// @npmcli/arborist). An entry only ever widens the exemption, so the syntax that
// could turn one into a match-all stays literal.
const EXCLUDE_OPTIONS = GlobPatternOptions.make({ nonegate: true, nocomment: true, noext: true });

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

// A usable window: a finite, non-negative number. Anything else reads as off.
const parseDays = (raw: string | undefined): Option.Option<number> => {
	if (raw === undefined || raw.trim() === "") return Option.none();
	const days = Number(raw);
	return Number.isFinite(days) && days >= 0 ? Option.some(days) : Option.none();
};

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
 * name it matches as a pattern of `*`, `?`, `[…]` and braces. A leading `!`, a leading `#` and the extended patterns
 * (`!(…)`, `?(…)`, `*(…)`, `+(…)`, `@(…)`) have no meaning of their own, so
 * `!foo` does not exempt every package but `foo`: it exempts nothing but a
 * package literally named `!foo`. An entry that is not a valid pattern, or that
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
	 * Reads the window from a resolved npm configuration. An absent,
	 * non-numeric or negative `min-release-age` is off.
	 *
	 * @param config - The resolved npm configuration.
	 */
	static fromConfig(config: NpmConfig): NpmReleaseAge {
		const exclude = [
			...new Set(
				config
					.list("min-release-age-exclude")
					.flatMap((value) => value.split(","))
					.map((value) => value.trim())
					.filter((value) => value !== ""),
			),
		];
		return NpmReleaseAge.make({
			days: parseDays(
				Object.hasOwn(config.settings, "min-release-age") ? config.settings["min-release-age"] : undefined,
			),
			exclude,
		});
	}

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
