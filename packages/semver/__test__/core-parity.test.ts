// Differential test against core `effect/SemVer` and `effect/SemVerRange`.
//
// This package stays independent of core's SemVer modules (both
// `@stability unstable`; see okf/decisions/semver-stays-independent-of-core-semver.md),
// and core is used here as a free oracle instead: every version parse, every
// ordering, every range match (under both prerelease rules) and every
// prerelease bump must agree with it, except for the divergences this file
// allowlists by name. A disagreement outside the allowlist is either a kit
// bug (the #1040 parity probe found seven, all on the kit side) or a core
// change worth reading before the next Effect advance.
//
// Deliberate divergences:
// - TRIM: `SemVer.parseResult` and `Range.parseResult` trim surrounding
//   whitespace (node-semver does too); core rejects padded input.
// - BUILD-IN-RANGE: a range or comparator carrying build metadata parses and
//   drops it here (npm strips it); core rejects it.
// - EQUAL-WITH-BUILD: `Equal.equals` on `SemVer` follows precedence and
//   ignores build metadata (SemVer §10). Core deliberately separates a
//   structural `Equivalence` (build included) from its precedence `Order`
//   (build ignored), so the two equalities differ on `1.0.0+a` vs `1.0.0+b`.
//   Never mix kit and core values in one hash-keyed collection.
// - BUMP-FROM-PRERELEASE: `bump.major()`, `.minor()` and `.patch()` always
//   increment the named component, so `2.0.0-beta.1` bumps major to `3.0.0`.
//   Core (and node-semver) read a prerelease as an in-progress release of the
//   version it names and answer `2.0.0`. `bump.prerelease` is not in this
//   allowlist: it agrees with core on every input.
// - EMPTY-OR-PART: an empty part beside `||` (`||*`, `^1.0.0 ||`,
//   `1.0.0 || || 2.0.0`) parses here as a match-all set, as node-semver
//   reads it (it splits on `||`, and an empty part is `*`); core rejects it.

import { assert, describe, it } from "@effect/vitest";
import { SemVer as CoreSemVer, Effect, Equal, Result, SemVerRange } from "effect";
import * as Range from "../src/Range.js";
import * as SemVer from "../src/SemVer.js";
import { comparisonPairs, invalidVersions, rangeTests, validVersions } from "./spec-compliance.fixtures.js";

const sign = (n: number): -1 | 0 | 1 => (n < 0 ? -1 : n > 0 ? 1 : 0);

// TRIM: padded input is the one version-parse divergence.
const isPadded = (input: string): boolean => input.trim() !== input;

// BUILD-IN-RANGE: any `+` in a range means build metadata.
const carriesBuild = (input: string): boolean => input.includes("+");

// EMPTY-OR-PART: some part between `||` separators is blank.
const hasEmptyOrPart = (input: string): boolean =>
	input.includes("||") && input.split("||").some((part) => part.trim() === "");

const versionCorpus: ReadonlyArray<string> = [
	...validVersions,
	...invalidVersions.map((row) => row.input),
	" 1.2.3",
	"1.2.3 ",
	"\t1.2.3\n",
	"1.2.3-9007199254740991",
	"9007199254740992.0.0",
];

// Versions every range is matched against: releases, prereleases on and off
// the comparator tuples the ranges below use, and the minimum `0.0.0-0`.
const probeVersions: ReadonlyArray<string> = [
	"0.0.0-0",
	"0.0.0",
	"0.0.1",
	"0.1.0",
	"0.2.3",
	"0.2.9",
	"1.0.0-0",
	"1.0.0-alpha",
	"1.0.0-beta",
	"1.0.0",
	"1.2.0-beta",
	"1.2.2",
	"1.2.3-beta",
	"1.2.3-beta.2",
	"1.2.3",
	"1.2.4-alpha",
	"1.2.9",
	"1.3.0",
	"1.9.9",
	"2.0.0-0",
	"2.0.0-rc.1",
	"2.0.0",
	"2.3.4",
	"2.4.0",
	"3.0.0",
	"7.2.4",
	"10.3.1",
	"18.0.0",
	"999.999.999",
];

const rangeCorpus: ReadonlyArray<string> = [
	...rangeTests.map(([range]) => range),
	"",
	"*",
	"x",
	"X",
	"1",
	"1.2",
	"^*",
	"~*",
	"^x",
	"~x.x",
	">*",
	"<*",
	">=*",
	"<=*",
	"=*",
	">x.x",
	"^1.2.3 <*",
	"3.3.1-beta.2 || ^*",
	"* - 0.0.0-1",
	"* - 2",
	"1.2.3 - *",
	"* - *",
	"1.2 - 2.3",
	"1.2.3 - 2",
	"1.2.3-beta - 2.0.0-rc.1",
	"^0",
	"^0.0",
	"^0.0.3",
	"^0.0.0",
	"^0.2",
	"^1.2.3-beta",
	"~1.2.3-beta",
	"~0",
	"<=1.x",
	">1.2.x",
	"<1.2.x",
	"<1.x",
	">=1.0.0-alpha <1.x",
	">=1.2.0-alpha <1.2.x",
	"* <=0.0.0-1",
	"^* >=0.0.0-0",
	"~x <=0.0.0-1",
	">=* <=0.0.0-1",
	">=1.x",
	">= 1.0.0",
	"> 1.0.0 < 2.0.0",
	"^ 1.2.3",
	"~ 1.2.3",
	">= 18",
	">=1.0.0\t<2.0.0",
	">=1.0.0\n<2.0.0",
	"^1.0.0\t||\t^2.0.0",
	"1.0.0\t-\t2.0.0",
	"1.0.0  -  2.0.0",
	"* || ^1.2.3-beta",
	"1.*.3",
	"x.1.2",
	"*.1",
	"1.x.3-beta",
	">=1.2.3<2.0.0",
	"1.2.3 -2.0.0",
	"1.2.3- 2.0.0",
	"~>1.0.0",
	"v1.2.3",
	"^1.0.0 ||",
	"||*",
	"|| 1.0.0",
	"1.0.0 || || 2.0.0",
	"||",
	"1.2.3+build",
	">=1.2.3+build <2.0.0",
];

describe("core parity: versions", () => {
	for (const input of versionCorpus) {
		it(`parse agrees on ${JSON.stringify(input)}`, () => {
			const kit = Result.isSuccess(SemVer.parseResult(input));
			const core = Result.isSuccess(CoreSemVer.parse(input));
			if (isPadded(input) && input.trim().length > 0) {
				// TRIM: the kit accepts what core rejects, and only that way round.
				assert.isFalse(core, "core is expected to reject padded input");
				assert.strictEqual(kit, Result.isSuccess(CoreSemVer.parse(input.trim())));
				return;
			}
			assert.strictEqual(kit, core);
		});
	}

	it("the trim allowlist discriminates (control)", () => {
		assert.isTrue(Result.isSuccess(SemVer.parseResult(" 1.2.3")));
		assert.isTrue(Result.isFailure(CoreSemVer.parse(" 1.2.3")));
	});

	for (const [lower, higher] of comparisonPairs) {
		it(`ordering agrees on ${lower} < ${higher}`, () => {
			const a = Result.getOrThrow(SemVer.parseResult(lower));
			const b = Result.getOrThrow(SemVer.parseResult(higher));
			const ca = CoreSemVer.parseUnsafe(lower);
			const cb = CoreSemVer.parseUnsafe(higher);
			assert.strictEqual(a.compare(b), sign(CoreSemVer.Order(ca, cb)));
			assert.strictEqual(b.compare(a), sign(CoreSemVer.Order(cb, ca)));
		});
	}

	it.effect.prop("compare's sign matches core Order on generated versions", [SemVer.SemVer, SemVer.SemVer], ([a, b]) =>
		Effect.sync(() => {
			const ca = CoreSemVer.parseUnsafe(a.toString());
			const cb = CoreSemVer.parseUnsafe(b.toString());
			assert.strictEqual(a.compare(b), sign(CoreSemVer.Order(ca, cb)), `${a} vs ${b}`);
		}),
	);

	it("EQUAL-WITH-BUILD: kit Equal follows precedence, core Equivalence includes build", () => {
		const a = Result.getOrThrow(SemVer.parseResult("1.0.0+a"));
		const b = Result.getOrThrow(SemVer.parseResult("1.0.0+b"));
		const ca = CoreSemVer.parseUnsafe("1.0.0+a");
		const cb = CoreSemVer.parseUnsafe("1.0.0+b");
		assert.isTrue(Equal.equals(a, b));
		assert.strictEqual(a.compare(b), 0);
		assert.isFalse(CoreSemVer.Equivalence(ca, cb));
		assert.strictEqual(CoreSemVer.Order(ca, cb), 0);
	});
});

describe("core parity: ranges", () => {
	it("the corpus exercises tab and newline separators", () => {
		assert.isTrue(rangeCorpus.some((r) => r.includes("\t")));
		assert.isTrue(rangeCorpus.some((r) => r.includes("\n")));
	});

	for (const input of rangeCorpus) {
		it(`parse and match agree on ${JSON.stringify(input)}`, () => {
			const kit = Range.parseResult(input);
			const core = SemVerRange.parse(input);

			if (carriesBuild(input)) {
				// BUILD-IN-RANGE: the kit strips build metadata, core rejects it.
				// Matching must equal the build-free spelling's.
				assert.isTrue(Result.isFailure(core), "core is expected to reject build metadata in a range");
				const stripped = input.replace(/\+[0-9A-Za-z.-]+/gu, "");
				assert.isTrue(Equal.equals(Result.getOrThrow(kit), Result.getOrThrow(Range.parseResult(stripped))));
				return;
			}

			if (hasEmptyOrPart(input)) {
				// EMPTY-OR-PART: core rejects; the kit matches as `*` does, as node-semver does.
				assert.isTrue(Result.isFailure(core), "core is expected to reject an empty || part");
				const star = Result.getOrThrow(Range.parseResult("*"));
				assert.isTrue(Result.getOrThrow(kit).isAny());
				for (const v of probeVersions) {
					const version = Result.getOrThrow(SemVer.parseResult(v));
					assert.strictEqual(
						Result.getOrThrow(kit).test(version),
						star.test(version),
						`${JSON.stringify(input)} against ${v}`,
					);
				}
				return;
			}

			assert.strictEqual(Result.isSuccess(kit), Result.isSuccess(core), "parse acceptance differs");
			if (Result.isFailure(kit) || Result.isFailure(core)) return;

			for (const v of probeVersions) {
				const expected = SemVerRange.matches(core.success, CoreSemVer.parseUnsafe(v));
				const actual = kit.success.test(Result.getOrThrow(SemVer.parseResult(v)));
				assert.strictEqual(actual, expected, `${JSON.stringify(input)} against ${v}`);
			}
		});

		it(`includePrerelease matching agrees on ${JSON.stringify(input)}`, () => {
			// Core applies `includePrerelease` at match time over the syntactic
			// range; the kit applies it at parse time and records it on the value.
			// The answers must still agree version for version.
			const kit = Range.parseResult(input, { includePrerelease: true });
			if (hasEmptyOrPart(input)) {
				// EMPTY-OR-PART: matches as `*` does under the same rule.
				const star = Result.getOrThrow(Range.parseResult("*", { includePrerelease: true }));
				for (const v of probeVersions) {
					const version = Result.getOrThrow(SemVer.parseResult(v));
					assert.strictEqual(
						Result.getOrThrow(kit).test(version),
						star.test(version),
						`${JSON.stringify(input)} against ${v}`,
					);
				}
				return;
			}
			const core = SemVerRange.parse(carriesBuild(input) ? input.replace(/\+[0-9A-Za-z.-]+/gu, "") : input);
			assert.strictEqual(Result.isSuccess(kit), Result.isSuccess(core), "parse acceptance differs");
			if (Result.isFailure(kit) || Result.isFailure(core)) return;
			assert.isTrue(kit.success.includePrerelease);

			for (const v of probeVersions) {
				const expected = SemVerRange.matches(core.success, CoreSemVer.parseUnsafe(v), { includePrerelease: true });
				const actual = kit.success.test(Result.getOrThrow(SemVer.parseResult(v)));
				assert.strictEqual(actual, expected, `${JSON.stringify(input)} against ${v} with includePrerelease`);
			}
		});
	}

	it("the empty-part allowlist discriminates (control)", () => {
		assert.isTrue(hasEmptyOrPart("^1.0.0 ||"));
		assert.isFalse(hasEmptyOrPart("^1.0.0 || ^2.0.0"));
		assert.isFalse(hasEmptyOrPart("^1.0.0"));
		assert.isTrue(Result.isSuccess(SemVerRange.parse("^1.0.0 || ^2.0.0")));
	});

	it("includePrerelease changes an answer somewhere in the corpus (control)", () => {
		const loose = Result.getOrThrow(Range.parseResult("^1.2", { includePrerelease: true }));
		const strict = Result.getOrThrow(Range.parseResult("^1.2"));
		const candidate = Result.getOrThrow(SemVer.parseResult("1.2.5-beta"));
		assert.isTrue(loose.test(candidate));
		assert.isFalse(strict.test(candidate));
		assert.isTrue(SemVerRange.matches(SemVerRange.parseUnsafe("^1.2"), "1.2.5-beta", { includePrerelease: true }));
		assert.isFalse(SemVerRange.matches(SemVerRange.parseUnsafe("^1.2"), "1.2.5-beta"));
	});
});

// Receivers for the bump block: releases, single and multi-identifier
// prereleases with the numeric identifier in every position, and build
// metadata (which every bump drops).
const bumpCorpus: ReadonlyArray<string> = [
	"0.0.0",
	"1.2.3",
	"1.2.3+build.7",
	"1.0.0-0",
	"1.0.0-0.0",
	"1.0.0-alpha",
	"1.0.0-alpha.0",
	"1.0.0-alpha.9",
	"1.0.0-alpha.beta",
	"1.0.0-alpha.1.beta",
	"1.0.0-1.beta",
	"1.0.0-1.beta.2",
	"1.0.0-rc.1+build.5",
	"2.3.4-beta.1.x",
	"1.0.0-beta.9007199254740990",
];

// Identifiers passed to `bump.prerelease(id)`: none, names that match and
// do not match the receivers' first identifiers, and all-digit identifiers
// (which both sides read as numbers).
const bumpIdentifiers: ReadonlyArray<string | undefined> = [undefined, "alpha", "beta", "rc", "0", "1"];

describe("core parity: bumps", () => {
	for (const input of bumpCorpus) {
		for (const id of bumpIdentifiers) {
			it(`bump.prerelease(${id === undefined ? "" : JSON.stringify(id)}) agrees on ${input}`, () => {
				const kit = Result.getOrThrow(SemVer.parseResult(input)).bump.prerelease(id);
				const core = CoreSemVer.bumpPrerelease(CoreSemVer.parseUnsafe(input), id);
				assert.strictEqual(kit.toString(), CoreSemVer.format(core));
			});
		}
	}

	it("the corpus holds a prerelease whose numeric identifier is not last (control)", () => {
		// The divergence #1068 fixed: only the last identifier was inspected.
		const kit = Result.getOrThrow(SemVer.parseResult("1.0.0-1.beta")).bump.prerelease();
		assert.strictEqual(kit.toString(), "1.0.0-2.beta");
		assert.notStrictEqual(kit.toString(), "1.0.0-1.beta.0");
	});

	it("BUMP-FROM-PRERELEASE: release bumps of a prerelease increment here, finish the release in core", () => {
		const kit = Result.getOrThrow(SemVer.parseResult("2.0.0-beta.1"));
		const core = CoreSemVer.parseUnsafe("2.0.0-beta.1");
		assert.strictEqual(kit.bump.major().toString(), "3.0.0");
		assert.strictEqual(CoreSemVer.format(CoreSemVer.bumpMajor(core)), "2.0.0");
		assert.strictEqual(kit.bump.minor().toString(), "2.1.0");
		assert.strictEqual(CoreSemVer.format(CoreSemVer.bumpMinor(core)), "2.0.0");
		assert.strictEqual(kit.bump.patch().toString(), "2.0.1");
		assert.strictEqual(CoreSemVer.format(CoreSemVer.bumpPatch(core)), "2.0.0");
		// On a release both sides agree.
		const release = Result.getOrThrow(SemVer.parseResult("1.2.3"));
		assert.strictEqual(
			release.bump.major().toString(),
			CoreSemVer.format(CoreSemVer.bumpMajor(CoreSemVer.parseUnsafe("1.2.3"))),
		);
		assert.strictEqual(
			release.bump.minor().toString(),
			CoreSemVer.format(CoreSemVer.bumpMinor(CoreSemVer.parseUnsafe("1.2.3"))),
		);
		assert.strictEqual(
			release.bump.patch().toString(),
			CoreSemVer.format(CoreSemVer.bumpPatch(CoreSemVer.parseUnsafe("1.2.3"))),
		);
	});
});
