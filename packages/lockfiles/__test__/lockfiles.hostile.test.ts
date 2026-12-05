// @module-tag hostile
// The hostility suite: malformed and adversarial input must exit through the
// typed LockfileParseError — correct stage, never a defect, never prototype
// pollution, never a stack overflow. The text-parsing engines are delegated
// (@effected/yaml, @effected/jsonc, native JSON.parse), so these tests prove
// the delegated typed failures actually surface through Lockfile.parse.

import { assert, describe, it } from "@effect/vitest";
import { Growth } from "@effected/testing";
import { Effect, Exit, Option } from "effect";
import { Lockfile, LockfileParseError } from "../src/Lockfile.js";
import type { LockfileFormat } from "../src/LockfileFormat.js";

/** Flip a failing parse and hand back the typed error. */
const parseError = (content: string, format: LockfileFormat) =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(Lockfile.parse(content, { format }));
		assert.instanceOf(error, LockfileParseError);
		assert.strictEqual(error.format, format);
		return error;
	});

/** Prove Object.prototype picked up nothing from a hostile parse. */
const assertPrototypeUnpolluted = (): void => {
	assert.strictEqual(({} as Record<string, unknown>).polluted, undefined);
	assert.isFalse(Object.hasOwn(Object.prototype, "polluted"));
};

describe("hostile input", () => {
	describe("malformed text fails at stage 'syntax'", () => {
		it.effect("pnpm: broken YAML", () =>
			Effect.gen(function* () {
				const error = yield* parseError("importers:\n  - [unclosed\n\tflow", "pnpm");
				assert.strictEqual(error.stage, "syntax");
			}),
		);

		it.effect("npm: broken JSON", () =>
			Effect.gen(function* () {
				const error = yield* parseError("{ definitely not json", "npm");
				assert.strictEqual(error.stage, "syntax");
			}),
		);

		it.effect("bun: broken JSONC", () =>
			Effect.gen(function* () {
				const error = yield* parseError('{ "lockfileVersion": 1, /* unclosed comment', "bun");
				assert.strictEqual(error.stage, "syntax");
			}),
		);
	});

	describe("well-formed text with the wrong shape fails at stage 'validation'", () => {
		it.effect("pnpm: missing importers", () =>
			Effect.gen(function* () {
				const error = yield* parseError("lockfileVersion: '9.0'\n", "pnpm");
				assert.strictEqual(error.stage, "validation");
			}),
		);

		it.effect("pnpm: importers of the wrong type", () =>
			Effect.gen(function* () {
				const error = yield* parseError("lockfileVersion: '9.0'\nimporters: 42\n", "pnpm");
				assert.strictEqual(error.stage, "validation");
			}),
		);

		it.effect("npm: missing lockfileVersion", () =>
			Effect.gen(function* () {
				const error = yield* parseError("{}", "npm");
				assert.strictEqual(error.stage, "validation");
			}),
		);

		it.effect("npm: a top-level array", () =>
			Effect.gen(function* () {
				const error = yield* parseError("[1, 2, 3]", "npm");
				assert.strictEqual(error.stage, "validation");
			}),
		);

		it.effect("bun: missing lockfileVersion", () =>
			Effect.gen(function* () {
				const error = yield* parseError("{}", "bun");
				assert.strictEqual(error.stage, "validation");
			}),
		);
	});

	describe("prototype-pollution discipline", () => {
		it.effect("a __proto__ pnpm importer neither pollutes nor crashes", () =>
			Effect.gen(function* () {
				const content = [
					"lockfileVersion: '9.0'",
					"importers:",
					"  __proto__:",
					"    dependencies:",
					"      polluted:",
					"        specifier: '1.0.0'",
					"        version: 1.0.0",
					"  constructor:",
					"    devDependencies:",
					"      polluted:",
					"        specifier: '1.0.0'",
					"        version: 1.0.0",
				].join("\n");
				const lockfile = yield* Lockfile.parse(content, { format: "pnpm" });
				assertPrototypeUnpolluted();
				// The hostile importer names are honest data, held in Map-backed
				// intermediates and schema-decoded records.
				assert.deepStrictEqual(lockfile.workspacePackages.map((p) => p.name).sort(), ["__proto__", "constructor"]);
			}),
		);

		it.effect("__proto__ npm package keys and dependency maps neither pollute nor crash", () =>
			Effect.gen(function* () {
				const content = JSON.stringify({
					lockfileVersion: 3,
					packages: {
						"": { name: "root" },
						"node_modules/__proto__": {
							version: "1.0.0",
							// A literal `__proto__:` key is special syntax the literal would
							// swallow — build the own property for real so the hostile key
							// actually reaches the serialized lockfile.
							dependencies: Object.fromEntries([
								["__proto__", "1.0.0"],
								["constructor", "2.0.0"],
							]),
						},
						"node_modules/constructor": { version: "1.0.0" },
					},
				});
				assert.include(content, '"__proto__":"1.0.0"'); // the hostile key survived serialization
				const lockfile = yield* Lockfile.parse(content, { format: "npm" });
				assertPrototypeUnpolluted();
				assert.strictEqual(lockfile.packagesNamed("__proto__").length, 1);
				assert.strictEqual(lockfile.packagesNamed("constructor").length, 1);
				const evil = lockfile.packagesNamed("__proto__")[0];
				const protoEntry = Object.entries(evil?.dependencies ?? {}).find(([k]) => k === "__proto__");
				assert.deepStrictEqual(protoEntry, ["__proto__", "1.0.0"]); // own enumerable property, not dropped
				// The edge resolver walks those same hostile names and writes a record
				// keyed by them: still own properties, still no prototype write.
				assert.strictEqual(evil?.instanceId, "node_modules/__proto__");
				assert.deepStrictEqual(
					Object.entries(evil?.resolved ?? {}).find(([k]) => k === "__proto__"),
					["__proto__", "node_modules/__proto__"],
				);
				assertPrototypeUnpolluted();
			}),
		);

		it.effect("a __proto__ importer path and dependency name populate importers without polluting", () =>
			Effect.gen(function* () {
				const content = [
					"lockfileVersion: '9.0'",
					"importers:",
					"  __proto__:",
					"    dependencies:",
					"      __proto__:",
					"        specifier: '1.0.0'",
					"        version: 1.0.0",
					"  .: {}",
				].join("\n");
				const lockfile = yield* Lockfile.parse(content, { format: "pnpm" });
				assertPrototypeUnpolluted();

				// The importer index is Map-backed, so a hostile path is honest data,
				// not a prototype write.
				const evil = Option.getOrThrow(lockfile.importer("__proto__"));
				assert.strictEqual(evil.path, "__proto__");
				const dep = evil.dependencies.find((d) => d.name === "__proto__");
				assert.strictEqual(dep?.specifier.raw, "1.0.0");
				assert.strictEqual(dep?.specifier._tag, "range");

				assert.isTrue(Option.isSome(lockfile.importer(".")));
			}),
		);

		it.effect("__proto__-keyed peer maps neither pollute nor drop, in every format", () =>
			Effect.gen(function* () {
				// A hostile peer *name* is the same attacker-adjacent string class as a
				// package key: build the own properties for real, since a `__proto__:`
				// literal would be swallowed by the object literal itself.
				const hostilePeers = Object.fromEntries([
					["__proto__", "^1.0.0"],
					["constructor", "^2.0.0"],
				]);
				const hostileMeta = Object.fromEntries([["__proto__", { optional: true }]]);

				const npmContent = JSON.stringify({
					lockfileVersion: 3,
					packages: {
						"": { name: "root" },
						"node_modules/evil": {
							version: "1.0.0",
							peerDependencies: hostilePeers,
							peerDependenciesMeta: hostileMeta,
						},
					},
				});
				assert.include(npmContent, '"__proto__":"^1.0.0"'); // the hostile key survived serialization

				const bunContent = JSON.stringify({
					lockfileVersion: 1,
					workspaces: { "": { name: "root" } },
					packages: {
						evil: ["evil@1.0.0", "", { peerDependencies: hostilePeers, optionalPeers: ["__proto__"] }],
					},
				});

				for (const [format, content] of [
					["npm", npmContent],
					["bun", bunContent],
				] as const) {
					const lockfile = yield* Lockfile.parse(content, { format });
					assertPrototypeUnpolluted();
					const evil = lockfile.packagesNamed("evil")[0];
					// Own enumerable properties, not prototype writes and not dropped.
					assert.deepStrictEqual(
						Object.entries(evil?.peerDependencies ?? {}).find(([k]) => k === "__proto__"),
						["__proto__", "^1.0.0"],
						`${format}: hostile peer range`,
					);
					assert.deepStrictEqual(
						Object.entries(evil?.peerDependenciesMeta ?? {}).find(([k]) => k === "__proto__"),
						["__proto__", { optional: true }],
						`${format}: hostile peer meta`,
					);
				}
			}),
		);

		it.effect("a __proto__ bun workspace neither pollutes nor crashes", () =>
			Effect.gen(function* () {
				const content = JSON.stringify({
					lockfileVersion: 1,
					workspaces: {
						"": { name: "root" },
						"packages/evil": { name: "__proto__", version: "1.0.0" },
					},
				});
				const lockfile = yield* Lockfile.parse(content, { format: "bun" });
				assertPrototypeUnpolluted();
				assert.strictEqual(lockfile.workspacePackages[0]?.name, "__proto__");
			}),
		);
	});

	describe("hostile name@version keys are skipped, never thrown on", () => {
		it.effect("pnpm: '@', '@scope/', bare and empty keys", () =>
			Effect.gen(function* () {
				const content = [
					"lockfileVersion: '9.0'",
					"importers:",
					"  .: {}",
					"packages:",
					"  '@': {}",
					"  '@scope/': {}",
					"  bare-no-at: {}",
					"  'ok@1.0.0': {}",
				].join("\n");
				const lockfile = yield* Lockfile.parse(content, { format: "pnpm" });
				// Only the well-formed key survives.
				assert.deepStrictEqual(
					lockfile.packages.map((p) => [p.name, p.version]),
					[["ok", "1.0.0"]],
				);
			}),
		);

		it.effect("bun: malformed and non-string package tuples", () =>
			Effect.gen(function* () {
				const content = JSON.stringify({
					lockfileVersion: 1,
					packages: {
						a: [], // empty tuple
						b: [42], // non-string id
						c: ["@"], // lone @
						d: ["@scope/"], // trailing slash, no version
						e: ["no-at-sign"],
						f: ["ok@1.0.0", "", {}, "sha512-abc"],
					},
				});
				const lockfile = yield* Lockfile.parse(content, { format: "bun" });
				assert.deepStrictEqual(
					lockfile.packages.map((p) => [p.name, p.version, p.integrity]),
					[["ok", "1.0.0", "sha512-abc"]],
				);
			}),
		);
	});

	describe("a present but unparseable integrity fails typed at stage 'validation'", () => {
		// npm/pnpm SRI and corepack forms all validate as an
		// `IntegrityHash`, so real fixtures parse green (proved by the fixture
		// corpus). Only a genuinely-corrupt *present* integrity fails here; an
		// *absent* integrity is still omitted and the parse succeeds.
		const CORRUPT = "not-a-valid-integrity";

		it.effect("npm: a corrupt package integrity", () =>
			Effect.gen(function* () {
				const content = JSON.stringify({
					lockfileVersion: 3,
					packages: {
						"": { name: "root" },
						"node_modules/foo": { version: "1.0.0", integrity: CORRUPT },
					},
				});
				const error = yield* parseError(content, "npm");
				assert.strictEqual(error.stage, "validation");
			}),
		);

		it.effect("pnpm: a corrupt package resolution integrity", () =>
			Effect.gen(function* () {
				const content = [
					"lockfileVersion: '9.0'",
					"importers:",
					"  .: {}",
					"packages:",
					"  'foo@1.0.0':",
					"    resolution:",
					`      integrity: ${CORRUPT}`,
				].join("\n");
				const error = yield* parseError(content, "pnpm");
				assert.strictEqual(error.stage, "validation");
			}),
		);

		it.effect("bun: a corrupt package-tuple integrity", () =>
			Effect.gen(function* () {
				const content = JSON.stringify({
					lockfileVersion: 1,
					packages: { foo: ["foo@1.0.0", "", {}, CORRUPT] },
				});
				const error = yield* parseError(content, "bun");
				assert.strictEqual(error.stage, "validation");
			}),
		);

		it.effect("an absent integrity is omitted and the parse succeeds", () =>
			Effect.gen(function* () {
				const content = JSON.stringify({
					lockfileVersion: 3,
					packages: {
						"": { name: "root" },
						"node_modules/foo": { version: "1.0.0" },
					},
				});
				const lockfile = yield* Lockfile.parse(content, { format: "npm" });
				const foo = lockfile.packagesNamed("foo")[0];
				assert.strictEqual(foo?.integrity, undefined);
			}),
		);
	});

	describe("empty importer paths are skipped, never thrown on", () => {
		// `LockfileImporter.path` is a `NonEmptyString`, so an empty importer path
		// would die as a defect at construction. The parsers skip such rows before
		// construction — the same total-skip discipline as malformed name keys.
		it.effect("npm: a link entry with an empty resolved path is skipped, parse succeeds", () =>
			Effect.gen(function* () {
				const content = JSON.stringify({
					lockfileVersion: 3,
					packages: {
						"": { name: "root" },
						"node_modules/pkg": { link: true, resolved: "" },
					},
				});
				const lockfile = yield* Lockfile.parse(content, { format: "npm" });
				// The empty-path importer is not represented; the "." root importer is.
				assert.isTrue(Option.isNone(lockfile.importer("")));
				assert.isTrue(Option.isSome(lockfile.importer(".")));
			}),
		);

		it.effect("pnpm: an empty importer key is skipped, parse succeeds", () =>
			Effect.gen(function* () {
				const content = ["lockfileVersion: '9.0'", "importers:", "  '': {}", "  .: {}"].join("\n");
				const lockfile = yield* Lockfile.parse(content, { format: "pnpm" });
				assert.isTrue(Option.isNone(lockfile.importer("")));
				assert.isTrue(Option.isSome(lockfile.importer(".")));
			}),
		);
	});

	describe("deep-nesting bombs surface the delegated engines' typed failures", () => {
		it.effect("npm: a deeply nested JSON document fails typed, never a defect", () =>
			Effect.gen(function* () {
				const depth = 200_000;
				const content = "[".repeat(depth) + "]".repeat(depth);
				const error = yield* parseError(content, "npm");
				// Whether V8 throws RangeError (depth) or the shape check rejects a
				// top-level array, the failure is typed.
				assert.isTrue(error.stage === "syntax" || error.stage === "validation");
			}),
		);

		it.effect("pnpm: a YAML flow-nesting bomb fails typed", () =>
			Effect.gen(function* () {
				const error = yield* parseError(`importers: ${"[".repeat(10_000)}`, "pnpm");
				assert.strictEqual(error.stage, "syntax");
			}),
		);

		it.effect("bun: a JSONC nesting bomb fails typed", () =>
			Effect.gen(function* () {
				const content = `{"lockfileVersion": 1, "packages": ${"[".repeat(10_000)}`;
				const error = yield* parseError(content, "bun");
				assert.strictEqual(error.stage, "syntax");
			}),
		);
	});

	describe("error surface", () => {
		it.effect("LockfileParseError message names the format and stage", () =>
			Effect.gen(function* () {
				const error = yield* parseError("{ nope", "npm");
				assert.strictEqual(error._tag, "LockfileParseError");
				assert.include(error.message, "npm");
				assert.include(error.message, "not well-formed");
			}),
		);

		it.effect("the underlying cause is preserved structurally, not stringified", () =>
			Effect.gen(function* () {
				const error = yield* parseError("{ nope", "npm");
				assert.instanceOf(error.cause, SyntaxError);
			}),
		);
	});
});

describe("npm workspace globs", () => {
	const lockfileWith = (workspaces: ReadonlyArray<string>, links: ReadonlyArray<string> = []): string => {
		const packages: Record<string, unknown> = { "": { name: "root", workspaces } };
		for (const [index, dir] of links.entries()) {
			packages[`node_modules/l${index}`] = { resolved: dir, link: true };
			packages[dir] = { name: `l${index}`, version: "1.0.0" };
		}
		return JSON.stringify({ name: "root", lockfileVersion: 3, requires: true, packages });
	};
	const range = (n: number, at: (i: number) => string): ReadonlyArray<string> =>
		Array.from({ length: n }, (_, i) => at(i));

	/**
	 * The CPU time one parse takes, the minimum of five samples. A GC or
	 * scheduler pause only ever adds time, so the fastest sample is the
	 * least-disturbed estimate, and every sample of a super-linear parse is
	 * slow. CPU time (`Growth.cpuNow`) is time the parse spent, not time the
	 * process was descheduled; vitest runs each file in its own fork, so no
	 * other test's CPU lands here.
	 */
	const cpuMs = (text: string, parses = 1, expect: "parses" | "fails" = "parses"): Effect.Effect<number> =>
		Effect.sync(() => {
			let best = Number.POSITIVE_INFINITY;
			for (let pass = 0; pass < 5; pass += 1) {
				const started = Growth.cpuNow();
				for (let parse = 0; parse < parses; parse += 1) {
					const exit = Effect.runSyncExit(Lockfile.parse(text, { format: "npm" }));
					// A unit that silently timed the wrong outcome would pass vacuously.
					if (Exit.isSuccess(exit) !== (expect === "parses")) assert.fail(`expected the input to ${expect}`);
				}
				best = Math.min(best, Growth.cpuNow() - started);
			}
			return best;
		});

	it.effect("more than 1000 workspace patterns fails typed at validation, naming the limit and the count", () =>
		Effect.gen(function* () {
			const error = yield* parseError(lockfileWith(range(1001, (i) => `pkg${i}`)), "npm");
			assert.strictEqual(error.stage, "validation");
			assert.instanceOf(error.cause, Error);
			assert.include(String((error.cause as Error).message), "1001 patterns");
			assert.include(String((error.cause as Error).message), "the 1000 this parser reads");
			// Control: exactly the limit parses.
			const atLimit = yield* Lockfile.parse(lockfileWith(range(1000, (i) => `pkg${i}`)), { format: "npm" });
			assert.strictEqual(atLimit.format, "npm");
		}),
	);

	it.effect("more than 32 wildcard workspace patterns fails typed, however few the literal ones", () =>
		Effect.gen(function* () {
			const error = yield* parseError(lockfileWith(range(33, (i) => `pkg${i}/*`)), "npm");
			assert.strictEqual(error.stage, "validation");
			assert.include(String((error.cause as Error).message), "33 wildcard patterns");
			assert.include(String((error.cause as Error).message), "the 32 this parser reads");
			// Control: 32 wildcards beside 968 literal paths, both caps exactly met, parses.
			const atLimit = yield* Lockfile.parse(
				lockfileWith([...range(32, (i) => `pkg${i}/*`), ...range(968, (i) => `lit/${i}`)]),
				{ format: "npm" },
			);
			assert.strictEqual(atLimit.format, "npm");
		}),
	);

	it.effect("a literal path decides exactly as the same path spelled as a wildcard", () =>
		Effect.gen(function* () {
			// A one-character class (`[a]`) is a wildcard to the parser, so it takes
			// the glob match; the bare name takes the set lookup. Both must agree.
			const dirs = ["packages/a", "packages/b", "packages/ab", "packages/a/b", "other/a", "packages/a.b"];
			const decide = (patterns: ReadonlyArray<string>) =>
				Effect.map(Lockfile.parse(lockfileWith(patterns, dirs), { format: "npm" }), (lockfile) =>
					lockfile.packages.filter((pkg) => pkg.isWorkspace).map((pkg) => pkg.relativePath),
				);
			const cases: ReadonlyArray<readonly [ReadonlyArray<string>, ReadonlyArray<string>]> = [
				[["packages/a"], ["packages/[a]"]],
				[["packages/a/"], ["packages/[a]/"]],
				[
					["packages/*", "!packages/b"],
					["packages/*", "!packages/[b]"],
				],
				[
					["packages/*", "!packages/a/"],
					["packages/*", "!packages/[a]/"],
				],
				[
					["packages/a.b", "packages/a/b"],
					["packages/[a].b", "packages/[a]/b"],
				],
			];
			for (const [literal, wildcard] of cases) {
				const expected = yield* decide(wildcard);
				assert.isAbove(expected.length, 0, `vacuous case ${wildcard.join(",")}`);
				assert.deepStrictEqual(yield* decide(literal), expected, literal.join(","));
			}
		}),
	);

	it.effect(
		"wildcard patterns that may expand past 256 brace alternatives fail typed, naming the limit and the count",
		() =>
			Effect.gen(function* () {
				// `**` weighs 1, each negation of eight comma parts 8, and `{a..p}` 16
				// (`{a..o}` 15); 32 wildcards and 256 characters at most.
				const eight = (i: number) => `!n${i}/{a,b,c,d,e,f,g,h}/**`;
				const error = yield* parseError(lockfileWith(["**", ...range(30, eight), "!m/{a..p}/**"]), "npm");
				assert.strictEqual(error.stage, "validation");
				assert.include(String((error.cause as Error).message), "may expand to 257 brace alternatives");
				assert.include(String((error.cause as Error).message), "the 256 this parser reads");
				// Control: exactly the budget (1 + 30 × 8 + 15) parses, and its
				// alternatives are live: the rows they name are ignored.
				const atLimit = yield* Lockfile.parse(
					lockfileWith(["**", ...range(30, eight), "!m/{a..o}/**"], ["p/a", "n7/c/b", "m/o/z"]),
					{ format: "npm" },
				);
				assert.deepStrictEqual(
					atLimit.packages.filter((pkg) => pkg.isWorkspace).map((pkg) => pkg.relativePath),
					["p/a"],
				);
				// Each pattern is weighed by its exact count: `{1..99}{a,b}` is 198 alternatives, read, where an upper bound
				// weighed it 9,801 and refused the field; `{1..99}{a,b,c}`, 297, is refused.
				const exact = yield* Lockfile.parse(lockfileWith(["**", "!n/{1..99}{a,b}"], ["p/a", "n/7b"]), {
					format: "npm",
				});
				assert.deepStrictEqual(
					exact.packages.filter((pkg) => pkg.isWorkspace).map((pkg) => pkg.relativePath),
					["p/a"],
				);
				const over = yield* parseError(lockfileWith(["**", "!n/{1..99}{a,b,c}"]), "npm");
				assert.include(String((over.cause as Error).message), "brace alternatives");
				// Where counting stopped at the budget, the message says so rather than presenting it as the size:
				// `{a,b}` 48 times is 2^48 alternatives.
				const stopped = yield* parseError(lockfileWith(["**", `!${"{a,b}".repeat(48)}`]), "npm");
				assert.include(
					String((stopped.cause as Error).message),
					"may expand to more than the 256 brace alternatives this parser reads (counting stopped at ",
				);
			}),
	);

	it.effect(
		"a numeric range kept whole weighs its value count, so wide-range negations fail typed fast",
		() =>
			Effect.gen(function* () {
				// The engine matches `{0..9007199254740991}` as one portion, but its graph costs what the values would: 31
				// negations of nine such segments and eight comma parts, weighed 248 as alternatives, parsed 1.2 MB of rows
				// in 1.1 s. Weighed by its values, the field is refused before any pattern is compiled.
				const wide = "{0..9007199254740991}";
				const rows = range(3000, (i) => `p/${"9007199254740991/".repeat(9)}q${i}`);
				const ranges = lockfileWith(
					["p/**", ...range(31, (i) => `!p/${`${wide}/`.repeat(9)}{a,b,c,d,e,f,g,h}${i}`)],
					rows,
				);
				const error = yield* parseError(ranges, "npm");
				assert.strictEqual(error.stage, "validation");
				// A range's weight bounds its cost from above; it is no size, so the message gives none.
				assert.include(
					String((error.cause as Error).message),
					"may expand to more than the 256 brace alternatives this parser reads",
				);
				// The same field with `*` in place of each range parses: about 300 ms of real matching. The refusal costs
				// less than that.
				const plain = lockfileWith(["p/**", ...range(31, (i) => `!p/${"*/".repeat(9)}{a,b,c,d,e,f,g,h}${i}`)], rows);
				assert.isBelow(yield* cpuMs(ranges, 1, "fails"), yield* cpuMs(plain, 1, "parses"));
				// The weights themselves (a range of 100 values or more weighs its values) are pinned beside the matcher,
				// in @effected/npm's NpmWorkspacePatterns tests.
			}),
		60_000,
	);

	it.effect(
		"a sequence with endpoints too large for a double weighs as unbounded, never NaN, and cannot slip the budget",
		() =>
			Effect.gen(function* () {
				const nines = "9".repeat(400);
				// An endpoint past a safe integer weighs past the budget: brace expansion
				// reads it as a double, gets `Infinity`, and counts towards it until a
				// guard stops it (100,000 alternatives for two equal 400-digit endpoints).
				// Each such sequence weighs past the budget, never NaN: pinned beside the matcher, in @effected/npm's
				// NpmWorkspacePatterns tests. Here, the parse it guards.
				// The reviewer's repro (resized to the 32-wildcard ceiling): 30 negations of 8^4 alternatives beside 935
				// literal positives, then a last positive whose sequence endpoints
				// overflow a double. Before, the weight went NaN, `NaN > 256` was false,
				// and the 12.7 KB field parsed in 6.9 s. Now it is refused.
				const eight = "{a,b,c,d,e,f,g,h}";
				const bomb = [...range(30, (i) => `!p/${eight.repeat(4)}${i}`), ...range(935, (i) => `lit/${i}`)];
				// The 400-digit poison is now also past the 256-character ceiling; the
				// 20-digit one is inside it, so it reaches the weight and saturates.
				const twenty = "9".repeat(20);
				for (const last of [`q/{${nines}..${nines}}`, `q/{1..${nines}}`, `q/{${twenty}..${twenty}}`]) {
					const error = yield* parseError(lockfileWith([...bomb, last]), "npm");
					assert.strictEqual(error.stage, "validation");
				}
				// An unbounded sequence alone is refused by the weight, not the length: twenty nines are one double,
				// 1e20, which brace expansion counts towards forever, to its 4,000,000-character guard.
				const unbounded = yield* parseError(lockfileWith(["p/**", `q/{${twenty}..${twenty}}`]), "npm");
				assert.include(String((unbounded.cause as Error).message), "unboundedly many brace alternatives");
			}),
	);

	// Brace expansion: the wildcard ceiling counts patterns, but the engine
	// matches each brace alternative, so 32 negations of `p/{a,…,h}` three
	// times over (512 alternatives each) cost 32 × 512 compiled alternatives
	// against every positive. The pre-pass weighs each wildcard pattern's
	// alternatives before compiling any, and refuses the field past the
	// budget, so the hostile list costs no more than reading it.
	//
	// RATIO-BASED: that list beside 936 literal positives, against 32 plain
	// wildcard negations beside the same positives (about 30,000 cheap
	// matches, milliseconds of real work). Measured: without the budget the
	// brace list cost 6.1 ms -> 364 ms (~60x); with it, 6.2 ms -> 0.5 ms,
	// refused in the pre-pass. The threshold of 10 sits between the two.
	it.effect(
		"brace bombs cost no more than a plain list of the same length",
		() =>
			Effect.gen(function* () {
				const eight = "{a,b,c,d,e,f,g,h}";
				const literals = range(936, (i) => `lit/${i}`);
				yield* cpuMs(lockfileWith([...range(8, (i) => `!n${i}/*`), ...literals.slice(0, 50)]));
				const small = yield* cpuMs(lockfileWith([...range(32, (i) => `!n${i}/*`), ...literals]));
				const large = yield* cpuMs(
					lockfileWith([...range(32, (i) => `!p/${eight.repeat(3)}${i}`), ...literals]),
					1,
					"fails",
				);
				const ratio = large / Math.max(small, 1);
				assert.isBelow(
					ratio,
					10,
					`the brace list cost ${ratio.toFixed(1)}x the plain one (${small.toFixed(1)}ms -> ${large.toFixed(1)}ms)`,
				);
			}),
		120_000,
	);

	// A long run of `/.` segments in one positive pattern: the trailing-dot
	// strip runs before any length guard can refuse the pattern, so it must be
	// linear. The regex it replaced retried its run from every start position:
	// a 488 KB pattern cost 30.9 s.
	//
	// RATIO-BASED: `q` + 10,000 `/.` pairs + `x` against 40,000 pairs. Both
	// are past the 256-character ceiling, which is measured after the strip,
	// so the strip runs in full and the field is then refused; each sample is
	// thirty parses so the small side does milliseconds of real work, minimum
	// of five samples, CPU time. Measured at ten parses: regex 542 ms ->
	// 8389 ms (~15.5x); index walk 2.0 ms -> 7.4 ms (~3.6x). The threshold of 8
	// sits between the two.
	it.effect(
		"a long run of /. segments in a positive pattern costs linear time",
		() =>
			Effect.gen(function* () {
				const at = (pairs: number) => lockfileWith(["packages/*", `q${"/.".repeat(pairs)}x`]);
				yield* cpuMs(at(1000), 30, "fails");
				// Both sides are past the 256-character ceiling, which is measured
				// after the strip, so the strip runs in full and the field is then
				// refused.
				const small = yield* cpuMs(at(10_000), 30, "fails");
				const large = yield* cpuMs(at(40_000), 30, "fails");
				const ratio = large / Math.max(small, 1);
				assert.isBelow(
					ratio,
					8,
					`4x the run cost ${ratio.toFixed(1)}x the CPU time (${small.toFixed(1)}ms -> ${large.toFixed(1)}ms); ` +
						"the walk is ~3.6x, the regex ~15.5x",
				);
				// The 488 KB pattern that cost 30.9 s through the regex is refused
				// typed: the strip is linear, and the length ceiling follows it.
				// No time is asserted for it: the ratio above carries the bound, at any size.
				const huge = Effect.runSyncExit(Lockfile.parse(at(244_000), { format: "npm" }));
				assert.isTrue(Exit.isFailure(huge), "the 488 KB pattern is refused");
			}),
		120_000,
	);

	it.effect(
		"a matched pattern longer than 256 characters fails typed; a plain-path positive of any length does not",
		() =>
			Effect.gen(function* () {
				const wildcard = (length: number) => `p/*${"a".repeat(length - 3)}`;
				assert.strictEqual(wildcard(257).length, 257);
				const error = yield* parseError(lockfileWith(["packages/*", wildcard(257)]), "npm");
				assert.strictEqual(error.stage, "validation");
				const message = String((error.cause as Error).message);
				assert.include(message, "pattern at index 1 is 257 characters long");
				assert.include(message, "the 256 this parser reads");
				// Every negation is matched, so a long plain-path negation is capped too.
				const negation = yield* parseError(lockfileWith(["packages/*", `!lit/${"a".repeat(253)}`]), "npm");
				assert.include(String((negation.cause as Error).message), "pattern at index 1 is 257 characters long");
				// A positive is measured after its trailing `/.` run is dropped.
				const dotted = yield* Lockfile.parse(lockfileWith(["packages/*", `${wildcard(256)}${"/.".repeat(50)}`]), {
					format: "npm",
				});
				assert.strictEqual(dotted.format, "npm");
				// Controls: exactly the limit parses, and a plain-path positive is a set
				// lookup, uncapped.
				const atLimit = yield* Lockfile.parse(lockfileWith(["packages/*", wildcard(256)]), { format: "npm" });
				assert.strictEqual(atLimit.format, "npm");
				const longPlain = yield* Lockfile.parse(lockfileWith(["packages/*", `lit/${"a".repeat(10_000)}`]), {
					format: "npm",
				});
				assert.strictEqual(longPlain.format, "npm");
			}),
	);

	// Pattern length: glob's matcher is polynomial, and a run of `x!(a)`
	// against a near-miss candidate of similar length is about cubic. One such
	// negation of 1,004 characters over 50 near-miss link rows cost 2.8 s; the
	// pre-pass now refuses it. RATIO-BASED: that lockfile against the same at
	// 254 characters (inside the ceiling, 200 rows so it does milliseconds of
	// real work), minimum of five samples, CPU time. Measured: without the
	// ceiling 25 ms -> 10,785 ms (~437x); with it 6.8 ms -> 1.0 ms (refused,
	// ~0.1x). The threshold of 5 sits between the two.
	it.effect(
		"a long extglob pattern costs no more than a short one, being refused",
		() =>
			Effect.gen(function* () {
				const at = (reps: number) =>
					lockfileWith(
						["p/**", `!p/*/${"x!(a)".repeat(reps)}`],
						range(200, (i) => `p/q${i}/${"xb".repeat(reps - 1)}xa`),
					);
				yield* cpuMs(at(10));
				const small = yield* cpuMs(at(50));
				const large = yield* cpuMs(at(200), 1, "fails");
				const ratio = large / Math.max(small, 1);
				assert.isBelow(
					ratio,
					5,
					`the 1,004-character pattern cost ${ratio.toFixed(1)}x the 254-character one (${small.toFixed(1)}ms -> ${large.toFixed(1)}ms)`,
				);
			}),
		120_000,
	);

	// Shape A, the cancellation: every pattern is compiled once, as it is
	// read, and a negation is then only *matched* against each later positive,
	// never recompiled per pair. The per-pair recompile cost 1.6 s at 250
	// negations and 250 positives (5.7 KB) and grew quadratically; the
	// ceilings now bound the wildcard patterns to 32, so this pins the
	// regression inside them.
	//
	// RATIO-BASED, on order alone: 16 negations that are costly to compile
	// (246 characters of one-character classes) and 16 positives, negations
	// first, so every negation meets every positive, against the same 32
	// patterns positives first, where no negation has yet been read when a
	// positive is. Both compile the same 32 patterns once; only the per-pair
	// work differs. Each sample is ten parses. Measured: per-pair recompile
	// 48 ms -> 321 ms (~6.8x); compile once 47 ms -> 47 ms (~1.0x). The
	// threshold of 3 sits between the two.
	it.effect(
		"shape A: negations before positives cost what the same patterns cost positives first",
		() =>
			Effect.gen(function* () {
				const negations = range(16, (i) => `!neg${i}/${"[a]".repeat(80)}*`);
				const positives = range(16, (i) => `pos${i}/*`);
				yield* cpuMs(lockfileWith([...positives.slice(0, 2), ...negations.slice(0, 2)]), 10);
				const small = yield* cpuMs(lockfileWith([...positives, ...negations]), 10);
				const large = yield* cpuMs(lockfileWith([...negations, ...positives]), 10);
				const ratio = large / Math.max(small, 1);
				assert.isBelow(
					ratio,
					3,
					`negations first cost ${ratio.toFixed(1)}x positives first (${small.toFixed(1)}ms -> ${large.toFixed(1)}ms); ` +
						"compile-once is ~1.0x, a per-pair recompile ~6.8x",
				);
			}),
		120_000,
	);

	// Shape B, negations × link rows × path depth: `p/**` and 31 `/**`
	// negations (the wildcard ceiling) over 1000 link rows, at path depth 2 and
	// at depth 40. The workspace decision is made once per directory with two
	// matches per wildcard negation; it used to be made in both parser passes,
	// with a match per negation per ancestor besides, which a 592 KB lockfile
	// turned into 88 s. Same method as shape A; the shallow side does about
	// 62,000 matches. Measured: per-ancestor walk 33 ms -> 1105 ms (~33x);
	// once per directory 17 ms -> 60 ms (~3.6x, the deep file being ten times
	// the bytes). The threshold of 16 sits between the two.
	it.effect(
		"shape B: deep link targets under many negations cost a small multiple of shallow ones",
		() =>
			Effect.gen(function* () {
				const negations = ["p/**", ...range(31, (i) => `!neg${i}/**`)];
				const links = (depth: number) => range(1000, (i) => `p/${"d/".repeat(depth - 2)}${i}`);
				yield* cpuMs(lockfileWith(negations.slice(0, 20), links(2).slice(0, 20)));
				const small = yield* cpuMs(lockfileWith(negations, links(2)));
				const large = yield* cpuMs(lockfileWith(negations, links(40)));
				const ratio = large / Math.max(small, 1);
				assert.isBelow(
					ratio,
					16,
					`depth 40 cost ${ratio.toFixed(1)}x depth 2 (${small.toFixed(1)}ms -> ${large.toFixed(1)}ms); ` +
						"deciding once per directory is ~5x, a per-ancestor walk ~49x",
				);
			}),
		120_000,
	);
});
