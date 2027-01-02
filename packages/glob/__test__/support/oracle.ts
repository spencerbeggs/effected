// The oracle side of the engine compliance gate, shared by the compliance test
// and the differential runner (`differential/`): the option mapping onto the
// installed minimatch and the named exceptions a randomized comparison applies.
// Not a test file: nothing here is collected by vitest.

import type { MinimatchOptions } from "minimatch/raw";
import { Minimatch as OracleMinimatch } from "minimatch/raw";
import type { EngineOptions } from "../../src/internal/types.js";

// Upstream's Platform union has no "posix" member (its posix default is the
// ambient-detection fallback the port deletes). "linux" is behaviorally
// identical (non-win32) and keeps the oracle pinned regardless of the machine
// the suite runs on.
export const oracleOpts = (opts: EngineOptions): MinimatchOptions =>
	({ ...opts, platform: opts.platform === "posix" ? "linux" : opts.platform }) as MinimatchOptions;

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
	oracleTooManyExtglobs: ["oracle-throws-engine-accepts"],
};
