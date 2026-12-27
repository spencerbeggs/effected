import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import type { TestSpecification, Vitest } from "vitest/node";
import { ShardSequencer } from "../lib/scripts/test-sequencer.js";
import type { ShardFile } from "../lib/scripts/test-shards.js";
import {
	DEFAULT_SECONDS,
	FILE_SECONDS,
	FULL_DEPTH_SECONDS,
	assignShards,
	secondsOf,
	tableOf,
} from "../lib/scripts/test-shards.js";
import { TIERS, isDepthAware } from "../lib/scripts/test-tiers.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const same = (file: ShardFile): ShardFile => file;
const file = (path: string, project = "p", pool = "forks"): ShardFile => ({ project, path, pool });
const names = (shards: ReadonlyArray<ReadonlyArray<ShardFile>>): Array<Array<string>> =>
	shards.map((shard) => shard.map((each) => each.path));

const table = { a: 90, b: 60, c: 50, d: 40, e: 30 };
const some = ["a", "b", "c", "d", "e", "x", "y", "z"].map((path) => file(path));

/** The table's files and as many unlisted ones again. */
const many = [...Object.keys(FILE_SECONDS), ...Array.from({ length: 200 }, (_, i) => `unlisted/${i}.test.ts`)].map(
	(path) => file(path),
);

describe("assignShards", () => {
	it("gives each file to the shard with the least time so far, slowest first", () => {
		assert.deepStrictEqual(names(assignShards(some.slice(0, 5), 2, same, table)), [
			["a", "d"],
			["b", "c", "e"],
		]);
	});

	it("puts each file in exactly one shard, at any shard count", () => {
		for (const count of [1, 2, 3, 4, 7, 16]) {
			const shards = assignShards(many, count, same);
			assert.strictEqual(shards.length, count);
			assert.deepStrictEqual(
				shards
					.flat()
					.map((each) => each.path)
					.sort(),
				many.map((each) => each.path).sort(),
			);
		}
	});

	it("does not depend on the order of the input", () => {
		const reversed = [...many].reverse();
		const rotated = [...many.slice(77), ...many.slice(0, 77)];
		const expected = names(assignShards(many, 3, same));
		assert.deepStrictEqual(names(assignShards(reversed, 3, same)), expected);
		assert.deepStrictEqual(names(assignShards(rotated, 3, same)), expected);
	});

	it("keeps both entries of a path that two projects or two pools run", () => {
		const twice = [file("a", "one"), file("a", "two"), file("a", "one", "typescript")];
		const shards = assignShards(twice, 3, same, table);
		assert.deepStrictEqual(
			shards.map((shard) => shard.length),
			[1, 1, 1],
		);
		assert.deepStrictEqual(assignShards([...twice].reverse(), 3, same, table), shards);
	});

	it("counts a file that is not in the table at the default", () => {
		assert.strictEqual(secondsOf("new.test.ts", table), DEFAULT_SECONDS);
		// A name every object inherits is not a table entry.
		assert.strictEqual(secondsOf("constructor", table), DEFAULT_SECONDS);
		const shards = assignShards([file("y"), file("e"), file("x")], 2, same, table);
		assert.deepStrictEqual(names(shards), [["e"], ["x", "y"]]);
	});

	it("leaves the shards past the number of files empty", () => {
		assert.deepStrictEqual(names(assignShards([file("b"), file("a")], 4, same, table)), [["a"], ["b"], [], []]);
		assert.deepStrictEqual(names(assignShards([], 2, same, table)), [[], []]);
	});

	// Greedy slowest-first never leaves two shards further apart than one file.
	it("balances the real table to within its slowest file, and closely at three and four shards", () => {
		for (const count of [3, 4]) {
			const loads = assignShards(many, count, same).map((shard) =>
				shard.reduce((sum, each) => sum + secondsOf(each.path), 0),
			);
			const spread = Math.max(...loads) - Math.min(...loads);
			assert.isAtMost(spread, Math.max(...Object.values(FILE_SECONDS)));
			assert.isAtMost(spread, 60, `${count} shards: ${loads.join(", ")}`);
		}
	});
});

describe("FILE_SECONDS and FULL_DEPTH_SECONDS", () => {
	// A stale entry only costs balance, so it fails here and never in the config.
	it("name files that exist", () => {
		for (const each of [FILE_SECONDS, FULL_DEPTH_SECONDS]) {
			assert.deepStrictEqual(
				Object.keys(each).filter((path) => !existsSync(join(ROOT, path))),
				[],
			);
		}
	});

	it("keep the full-depth times to the files the full tier runs", () => {
		assert.deepStrictEqual(
			Object.keys(FULL_DEPTH_SECONDS).filter((path) => !isDepthAware(path)),
			[],
		);
	});

	it("are chosen by the tier", () => {
		for (const tier of [...TIERS, undefined]) {
			assert.strictEqual(tableOf(tier), tier === "full" ? FULL_DEPTH_SECONDS : FILE_SECONDS, String(tier));
		}
	});
});

describe("ShardSequencer", () => {
	const [slow, slower] = [
		"packages/shell/__test__/ShellScript.test.ts",
		"packages/walker/__test__/ConfineByRegion.property.test.ts",
	];
	const spec = (root: string, path: string, size: number, groupOrder = 0): TestSpecification & { size: number } =>
		({
			moduleId: `${root}/${path}`,
			pool: "forks",
			size,
			project: { name: "p", config: { isolate: true, sequence: { groupOrder } } },
		}) as unknown as TestSpecification & { size: number };
	const sequencer = (root: string, shard?: { index: number; count: number }): ShardSequencer =>
		new ShardSequencer({
			config: { root, shard },
			// Cached results, so vitest's own order reads no file: the longer `duration` first.
			cache: {
				getTestSpecificationResult: (each: { size: number }) => ({ failed: false, duration: each.size }),
			},
		} as unknown as Vitest);
	const paths = (specs: ReadonlyArray<TestSpecification>, root: string): Array<string> =>
		specs.map((each) => each.moduleId.slice(root.length + 1));

	it("shards by path under the root, wherever the checkout is", async () => {
		const run = async (root: string) => {
			const specs = [slow, slower, "new.test.ts"].map((path) => spec(root, path, 1));
			return paths(await sequencer(root, { index: 2, count: 2 }).shard(specs), root);
		};
		assert.deepStrictEqual(await run("/a/checkout"), [slow, "new.test.ts"]);
		assert.deepStrictEqual(await run("/elsewhere"), [slow, "new.test.ts"]);
	});

	it("starts the slowest file first when sharding", async () => {
		const specs = [spec("/r", "new.test.ts", 3), spec("/r", slow, 2), spec("/r", slower, 1)];
		const sorted = await sequencer("/r", { index: 1, count: 1 }).sort(specs);
		assert.deepStrictEqual(paths(sorted, "/r"), [slower, slow, "new.test.ts"]);
	});

	it("keeps a later sequence group later when sharding", async () => {
		const specs = [spec("/r", slower, 1, 1), spec("/r", "new.test.ts", 1)];
		const sorted = await sequencer("/r", { index: 1, count: 1 }).sort(specs);
		assert.deepStrictEqual(paths(sorted, "/r"), ["new.test.ts", slower]);
	});

	it("keeps vitest's own order without a shard", async () => {
		const specs = [spec("/r", slower, 1), spec("/r", "new.test.ts", 3), spec("/r", slow, 2)];
		const sorted = await sequencer("/r").sort(specs);
		assert.deepStrictEqual(paths(sorted, "/r"), ["new.test.ts", slow, slower]);
	});
});
