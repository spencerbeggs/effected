// The oracle side of the engine compliance gate, shared by the compliance test
// and the differential runner (`differential/`): the option mapping onto the
// installed minimatch, its one documented defect (brace alternatives joined
// into one Matcher) and the answer the engine is held to under it, plus the
// named exceptions a randomized comparison applies. Not a test file: nothing
// here is collected by vitest.

import type { MinimatchOptions } from "minimatch/raw";
import { Minimatch as OracleMinimatch } from "minimatch/raw";
import type { EngineOptions } from "../../src/internal/minimatch.js";

// Upstream's Platform union has no "posix" member (its posix default is the
// ambient-detection fallback the port deletes). "linux" is behaviorally
// identical (non-win32) and keeps the oracle pinned regardless of the machine
// the suite runs on.
export const oracleOpts = (opts: EngineOptions): MinimatchOptions =>
	({ ...opts, platform: opts.platform === "posix" ? "linux" : opts.platform }) as MinimatchOptions;

// Documented oracle defect: minimatch 11 merges a pattern's brace alternatives
// into one Matcher by joining them with `|`. It leaves an alternative with a
// `[` that never closes out of the merge (11.0.13), but joining alternatives
// that each close theirs can still make a class across a `|`, and the
// alternatives between are lost: `b[a-#{Z..a}[.]` does not match `ba` in 11,
// though its alternative `b[a-#a[.]` does. The engine matches the union of the
// alternatives. So wherever an alternative has a bracket in it, the oracle's
// answer is the union of its own per-alternative answers, never a skip.
export const bracketsAcrossAlternatives = (m: OracleMinimatch): boolean =>
	m.globSet.length > 1 && m.globSet.some((alt) => /[[\]]/.test(alt));
// minimatch's own answer from whether any alternative hit: a hit answers
// `true` under flipNegate and `!negate` otherwise; no hit answers `false`
// under flipNegate and `negate` otherwise.
export const oracleAnswer = (candidate: string, pattern: string, opts: MinimatchOptions): boolean => {
	const m = new OracleMinimatch(pattern, opts);
	if (!bracketsAcrossAlternatives(m)) return m.match(candidate);
	// 11's match answers `/` under partial before it reads the set or the negation
	if (opts.partial && candidate === "/") return true;
	const alone = { ...opts, nobrace: true, nonegate: true, nocomment: true, flipNegate: false };
	const hit = m.globSet.some((alt) => {
		if (alt !== "") return new OracleMinimatch(alt, alone).match(candidate);
		// An empty alternative (`{Z..a}` makes one from `\`) is a row of the set,
		// but alone it would be the empty pattern, which matches nothing. So it is
		// judged by 11's own matcher on that one empty row.
		const row = new OracleMinimatch("x", alone);
		row.set = [[""]];
		return row.match(candidate);
	});
	if (opts.flipNegate) return hit;
	return hit ? !m.negate : m.negate;
};

// minimatch 11.0.8's `MAX_EXTGLOBS`.
const MAX_EXTGLOBS = 256;

// minimatch 11.0.8's `extglobCount`: the extglob openers, such as `*(`, in one
// path portion pattern, counting those in a class too.
const extglobCount = (portion: string): number => {
	let n = 0;
	for (let i = 0; i < portion.length - 1; i++) {
		const c = portion.charAt(i);
		if (c === "\\") {
			i++;
		} else if ("+@!?*".includes(c) && portion.charAt(i + 1) === "(") {
			n++;
			i++;
		}
	}
	return n;
};

/**
 * minimatch 11.0.8 throws `TypeError: pattern has too many extglobs` when it
 * builds the matcher for a path portion with more than 256 extglob openers
 * (GHSA-2349-h8hg-73g9: its matcher compiles and walks extglobs recursively).
 * The kit's matcher is not recursive (`Sim#add` is a worklist), so it answers
 * a portion like `?(a)` 300 times in a row, and its nesting guard
 * (`MAX_NESTING_DEPTH`, 256) refuses deeper nesting typed. A pattern with such
 * a portion is a named exception on the one divergence kind where the engine
 * accepts what the oracle refuses. The oracle throws from its constructor for
 * most rows, but builds the matchers of rows its merge left pending later, so
 * this also reads the portions it kept.
 */
export const oracleTooManyExtglobs = (pattern: string, opts: EngineOptions): boolean => {
	if (opts.noext) return false;
	try {
		return new OracleMinimatch(pattern, oracleOpts(opts)).globParts.some((row) =>
			row.some((portion) => extglobCount(portion) > MAX_EXTGLOBS),
		);
	} catch (e) {
		return e instanceof TypeError && e.message === "pattern has too many extglobs";
	}
};

/**
 * The divergence kinds each named exception may excuse. A kind outside its
 * list is reported, whatever exception the triple carries.
 */
export const EXCEPTION_KINDS: Readonly<Record<string, ReadonlyArray<string>>> = {
	bracketsAcrossAlternatives: ["match"],
	oracleTooManyExtglobs: ["oracle-throws-engine-accepts"],
};
