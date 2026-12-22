// Pins the differential runner's named exception for the oracle's refusal
// (see `support/oracle.ts`): minimatch 11.0.8's `pattern has too many extglobs`
// throw. It must fire on the patterns that trigger it and on nothing ordinary,
// and may excuse only the divergence kind where the engine accepts what the
// oracle refuses. Beside it, the large brace products whose row merge the
// oracle skips, which it answers and is held to.

import { assert, describe, it } from "@effect/vitest";
import { Minimatch as OracleMinimatch } from "minimatch/raw";
import { Minimatch } from "../src/internal/minimatch.js";
import { EXCEPTION_KINDS, oracleOpts, oracleTooManyExtglobs } from "./support/oracle.js";

const opts = { platform: "posix" } as const;

describe("brace products past the oracle's row merge", () => {
	it("agrees with the oracle where a merged portion would be too long", () => {
		// 11.0.9 threw `pattern is too long` from the merge; 11.0.19 skips it
		const pattern = "{x,{0..120}}[a-c]{0..199}.hidden\\a";
		const engine = new Minimatch(pattern, opts);
		const merged = new OracleMinimatch(pattern, oracleOpts(opts));
		for (const candidate of ["abc", "xa5.hiddena", "120c199.hiddena", "xd5.hiddena", "121a5.hiddena"]) {
			assert.strictEqual(engine.match(candidate), merged.match(candidate), candidate);
		}
		assert.isTrue(engine.match("xa5.hiddena"));
	});

	// the oracle takes about 6 s on a CI runner to answer these, past the 5 s default
	it("agrees with the oracle where a merged portion would hold too many extglobs", { timeout: 30_000 }, () => {
		const pattern = "[!a]{x,{0..120}}?(a|b){0..199}//";
		const engine = new Minimatch(pattern, opts);
		const merged = new OracleMinimatch(pattern, oracleOpts(opts));
		for (const candidate of ["bx5//", "bxa5//", "b75b199//", "ax5//", "bx5", "b121a5//"]) {
			assert.strictEqual(engine.match(candidate), merged.match(candidate), candidate);
		}
	});
});

describe("oracleTooManyExtglobs", () => {
	it("fires on a portion with more than 256 extglob openers, which the engine answers", () => {
		for (const pattern of ["?(a)".repeat(257), `x/${"*(a)".repeat(300)}/y`, `[${"*(".repeat(257)}]`]) {
			assert.isTrue(oracleTooManyExtglobs(pattern, opts), pattern.slice(0, 20));
			assert.throws(() => new OracleMinimatch(pattern, oracleOpts(opts)), /too many extglobs/);
			assert.doesNotThrow(() => new Minimatch(pattern, opts).match("a"));
		}
	});

	it("does not fire at the limit, under noext, or on ordinary patterns", () => {
		assert.isFalse(oracleTooManyExtglobs("?(a)".repeat(256), opts));
		assert.isFalse(oracleTooManyExtglobs("?(a)".repeat(300), { ...opts, noext: true }));
		assert.isFalse(oracleTooManyExtglobs("\\?(a)".repeat(300), opts));
		for (const pattern of ["*.ts", "+(a|b)/**", "!(x)", "{0..199}"]) {
			assert.isFalse(oracleTooManyExtglobs(pattern, opts), pattern);
		}
	});
});

describe("EXCEPTION_KINDS", () => {
	it("excuses only the divergence kind where the oracle throws and the engine accepts", () => {
		assert.deepStrictEqual(EXCEPTION_KINDS.oracleTooManyExtglobs, ["oracle-throws-engine-accepts"]);
		assert.deepStrictEqual(EXCEPTION_KINDS.bracketsAcrossAlternatives, ["match"]);
	});
});
