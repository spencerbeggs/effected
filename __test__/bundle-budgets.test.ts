import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as Effect from "effect/Effect";
import { afterAll, assert, beforeAll, describe, it } from "vitest";
import type { Budget, Measurement } from "../lib/scripts/bundle-budgets.js";
import {
	BUNDLERS,
	budgetFailures,
	bundle,
	describeWrite,
	measure,
	parseBudgets,
	readBudgets,
	rewriteBudgets,
} from "../lib/scripts/bundle-budgets.js";
import { budgetPackages, buildFilters, kitClosure } from "../lib/scripts/test-builds.js";

/**
 * A consumer that imports one member of a kit package stays at or under its size budget.
 *
 * @remarks
 * The budgets are `lib/configs/bundle-budgets.json` and `lib/scripts/bundle-budgets.ts` measures them, on built
 * packages, so this file runs in the `e2e` tier. A budget changes legitimately when a package's own code or a kit
 * dependency of it grows or shrinks for a reason the commit states; lower it when a package converts.
 * Budgets are per bundler, because the two drop unused code by different rules; neither number is always the larger.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const budgets = readBudgets();

const run = (budget: Budget, root?: string): Promise<Measurement> => Effect.runPromise(measure(budget, root));

const semver = budgets.find((budget) => budget.package === "@effected/semver") as Budget;

describe("the budgets", () => {
	it("cover the four one-member consumers, each with a number per bundler", () => {
		assert.deepStrictEqual(
			budgets.map((budget) => `${budget.package} ${budget.member}`),
			[
				"@effected/files AtomicFile.write",
				"@effected/semver SemVer",
				"@effected/jsonc Jsonc.parse",
				"@effected/glob GlobPattern.compile",
			],
		);
		for (const budget of budgets) {
			for (const bundler of BUNDLERS) assert.isAbove(budget[bundler], 0, `${budget.member} ${bundler}`);
		}
	});

	it("refuse an entry with a bundler's number missing, or with a key no budget has", () => {
		const { rolldown, ...without } = semver;
		assert.throws(() => parseBudgets([without]), /rolldown/);
		const { esbuild: _, ...withoutEsbuild } = semver;
		assert.throws(() => parseBudgets([withoutEsbuild]), /esbuild/);
		assert.throws(() => parseBudgets([{ ...semver, rollup: rolldown }]), /rollup/);
	});

	for (const budget of budgets) {
		it(`hold ${budget.package} ${budget.member}`, async () => {
			assert.deepStrictEqual(budgetFailures(budget, await run(budget)), []);
		});
	}
});

describe("a budget the gate must judge", () => {
	let measured: Measurement;
	beforeAll(async () => {
		measured = await run(semver);
	});

	it("fails when the marker is absent from the output, naming the member", async () => {
		const absent = { ...semver, marker: "effected.semver.NoSuchMember" };
		const [failure, ...rest] = budgetFailures(absent, await run(absent));
		assert.deepStrictEqual(rest, []);
		assert.include(failure, "@effected/semver SemVer");
		assert.include(failure, "effected.semver.NoSuchMember");
	});

	for (const bundler of BUNDLERS) {
		it(`fails at 1 byte under ${bundler}, naming the measured size`, () => {
			const [failure, ...rest] = budgetFailures({ ...semver, [bundler]: 1 }, measured);
			assert.deepStrictEqual(rest, []);
			assert.include(failure, `${measured[bundler]} bytes under ${bundler}`);
		});

		it(`passes at exactly the size measured under ${bundler}, and fails one byte under it`, () => {
			const size = measured[bundler];
			assert.deepStrictEqual(budgetFailures({ ...semver, [bundler]: size }, measured), []);
			assert.lengthOf(budgetFailures({ ...semver, [bundler]: size - 1 }, measured), 1);
		});
	}

	it("does not find a budget's marker in a consumer of another member, so the marker proves the member", async () => {
		const others: Readonly<Record<string, string>> = {
			"@effected/files": "OpenFile",
			"@effected/semver": "EmptyCacheError",
			"@effected/jsonc": "JsoncRange",
			"@effected/glob": "WildcardOptions",
		};
		for (const budget of budgets) {
			const member = others[budget.package] as string;
			for (const bundler of BUNDLERS) {
				const code = await Effect.runPromise(bundle({ ...budget, member }, bundler));
				assert.isAbove(code.length, 0, member);
				assert.notInclude(code, budget.marker, `a consumer of ${member} under ${bundler}`);
			}
		}
	});
});

describe("a measured bundle", () => {
	it("holds no path of this machine and imports nothing but effect and node", async () => {
		for (const budget of budgets) {
			for (const bundler of BUNDLERS) {
				const at = `${budget.member} under ${bundler}`;
				const code = await Effect.runPromise(bundle(budget, bundler));
				for (const path of [ROOT, tmpdir(), "node_modules"]) assert.notInclude(code, path, at);
				const imports = [...code.matchAll(/\bfrom\s*["'`]([^"'`]+)["'`]/g)].map(([, from]) => from as string);
				assert.isAbove(imports.length, 0, at);
				assert.deepStrictEqual(
					imports.filter((specifier) => !/^(?:effect(?:\/|$)|node:)/.test(specifier)),
					[],
					at,
				);
			}
		}
	});

	describe("without a sibling's build", () => {
		let root: string;
		beforeAll(() => {
			root = mkdtempSync(join(tmpdir(), "bundle-budgets-"));
			const write = (file: string, text: string): void => {
				mkdirSync(dirname(join(root, file)), { recursive: true });
				writeFileSync(join(root, file), text);
			};
			write("packages/a/package.json", '{ "name": "@effected/a", "dependencies": { "@effected/b": "workspace:^" } }');
			write("packages/a/dist/prod/npm/pkg/package.json", '{ "name": "@effected/a", "exports": "./index.js" }');
			write("packages/a/dist/prod/npm/pkg/index.js", 'export { x } from "@effected/b";');
			write("packages/b/package.json", '{ "name": "@effected/b", "exports": "./src/index.ts" }');
			write("packages/b/src/index.ts", "export const x = 1;");
		});
		afterAll(() => rmSync(root, { recursive: true, force: true }));

		it("fails naming the missing build, and never reads the sibling's src", async () => {
			const budget: Budget = { package: "@effected/a", entry: ".", member: "x", marker: "x", rolldown: 1, esbuild: 1 };
			for (const bundler of BUNDLERS) {
				const error = await Effect.runPromise(Effect.flip(bundle(budget, bundler, root)));
				assert.include(error.message, join("packages", "b", "dist", "prod", "npm", "pkg"));
				assert.include(error.message, "@effected/b");
			}
		});
	});
});

describe("the builds a budget needs", () => {
	it("are the budget packages and their kit dependencies, read from the manifests", () => {
		const manifests: Readonly<Record<string, unknown>> = {
			"@effected/a": {
				dependencies: { "@effected/b": "workspace:^", effect: "1" },
				devDependencies: { "@effected/z": "1" },
			},
			"@effected/b": { peerDependencies: { "@effected/c": "workspace:^" } },
			"@effected/c": { dependencies: { "@effected/a": "workspace:^" } },
		};
		assert.deepStrictEqual(
			kitClosure(["@effected/a"], (name) => manifests[name]),
			["@effected/a", "@effected/b", "@effected/c"],
		);
	});

	it("are all built before this file runs in the e2e tier", () => {
		assert.sameMembers([...budgetPackages()], [...kitClosure(budgets.map((budget) => budget.package))]);
		for (const budget of budgets) assert.include(budgetPackages(), budget.package);
		assert.include(budgetPackages(), "@effected/telemetry");
		for (const name of budgetPackages()) assert.include(buildFilters("e2e"), `--filter=${name}`);
	});
});

describe("pnpm bundle:budgets --write", () => {
	const at = (size: number, markerFound = true): Measurement => ({ rolldown: size, esbuild: size, markerFound });

	it("rounds each size up to the next 500 bytes and leaves an exact multiple alone", () => {
		for (const [size, budget] of [
			[1, 500],
			[500, 500],
			[501, 1000],
			[9298, 9500],
		] as const) {
			const [rewritten] = rewriteBudgets([semver], [at(size)]);
			assert.deepStrictEqual([rewritten?.rolldown, rewritten?.esbuild], [budget, budget]);
		}
	});

	it("refuses to write when a marker is absent, since the size is not the member's", () => {
		assert.throws(() => rewriteBudgets([semver], [at(10, false)]), /@effected\/semver SemVer/);
	});

	it("prints old and new for every entry, and asks for the reason only when one is raised", () => {
		const old = { ...semver, rolldown: 9500 };
		const raised = describeWrite([old], [{ ...old, rolldown: 10000 }]);
		assert.include(raised, "9500 -> 10000");
		assert.include(raised, "RAISED");
		assert.include(raised, "okf/conventions/state-the-reason-when-a-gate-count-moves.md");
		for (const to of [9500, 9000]) {
			const text = describeWrite([old], [{ ...old, rolldown: to }]);
			assert.include(text, `9500 -> ${to}`);
			assert.notInclude(text, "RAISED");
		}
	});

	it("is what formatted the committed file", () => {
		const text = readFileSync(join(ROOT, "lib/configs/bundle-budgets.json"), "utf8");
		assert.strictEqual(text, `${JSON.stringify(budgets, null, "\t")}\n`);
	});
});
