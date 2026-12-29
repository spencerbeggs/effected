/**
 * A version as pnpm's planner reads one. `@effected/semver` holds a numeric
 * prerelease identifier as a safe integer and refuses a larger one, while pnpm
 * counts a lane in a `u64` (`next_prerelease_number`, plan/versions.rs:144) and
 * reads digits past that as a word. So the identifiers live here, a numeric one
 * as a `bigint`, beside a {@link SemVer.SemVer} for everything else.
 *
 * @internal
 */

import * as Range from "@effected/semver/Range";
import * as SemVer from "@effected/semver/SemVer";
import * as Result from "effect/Result";
import { parseRange } from "./versions.js";

/** The largest number a prerelease identifier holds in pnpm, `u64::MAX`. */
export const MAX_COUNTER = 2n ** 64n - 1n;

export interface PnpmVersion {
	readonly major: number;
	readonly minor: number;
	readonly patch: number;
	readonly prerelease: ReadonlyArray<string | bigint>;
}

const UNSAFE_DIGITS = /^[1-9][0-9]{15,}$/;

const identifier = (written: string): string | bigint => {
	if (!/^[0-9]+$/.test(written)) return written;
	const value = BigInt(written);
	return value > MAX_COUNTER ? written : value;
};

/** The version, or `undefined` for text that is not one. */
export const parsePnpmVersion = (text: string): PnpmVersion | undefined => {
	const [versionText = "", ...build] = text.split("+");
	const dash = versionText.indexOf("-");
	const identifiers = dash === -1 ? [] : versionText.slice(dash + 1).split(".");
	// SemVer checks the whole grammar, with a stand-in for each number it cannot hold.
	const checked = identifiers.map((written) => (UNSAFE_DIGITS.test(written) ? "0" : written)).join(".");
	const core = dash === -1 ? versionText : `${versionText.slice(0, dash)}-${checked}`;
	const parsed = SemVer.parseResult([core, ...build].join("+"));
	if (Result.isFailure(parsed)) return undefined;
	const { major, minor, patch } = parsed.success;
	return { major, minor, patch, prerelease: identifiers.map(identifier) };
};

const compareIdentifiers = (a: string | bigint, b: string | bigint): number => {
	if (typeof a !== typeof b) return typeof a === "bigint" ? -1 : 1;
	return a < b ? -1 : a > b ? 1 : 0;
};

/** SemVer precedence, build metadata aside. */
export const comparePnpmVersions = (a: PnpmVersion, b: PnpmVersion): number => {
	const core = a.major - b.major || a.minor - b.minor || a.patch - b.patch;
	if (core !== 0) return core;
	if (a.prerelease.length === 0 || b.prerelease.length === 0) return b.prerelease.length - a.prerelease.length;
	for (const [index, left] of a.prerelease.entries()) {
		const right = b.prerelease[index];
		if (right === undefined) return 1;
		const order = compareIdentifiers(left, right);
		if (order !== 0) return order;
	}
	return a.prerelease.length - b.prerelease.length;
};

/**
 * `DependentEdge::accepts`, plan/indices.rs:71: a range or version that does not
 * parse accepts nothing. Counters {@link SemVer.SemVer} cannot hold are replaced, in
 * both texts at once, by the largest safe integers in the same order, which is
 * all a range reads of a prerelease number.
 */
export const rangeAcceptsPnpm = (range: string, version: string): boolean => {
	const unsafe = [...new Set(`${range} ${version}`.match(/(?<=\.)[1-9][0-9]{15,}/g))]
		.map(BigInt)
		.filter((value) => value > BigInt(Number.MAX_SAFE_INTEGER) && value <= MAX_COUNTER)
		.sort((a, b) => (a < b ? -1 : 1));
	const safe = (text: string): string =>
		unsafe.reduce(
			(out, value, index) => out.replaceAll(`.${value}`, `.${Number.MAX_SAFE_INTEGER - unsafe.length + 1 + index}`),
			text,
		);
	const parsedRange = parseRange(safe(range));
	const parsedVersion = Result.getOrUndefined(SemVer.parseResult(safe(version)));
	return parsedRange !== undefined && parsedVersion !== undefined && Range.satisfies(parsedVersion, parsedRange);
};
