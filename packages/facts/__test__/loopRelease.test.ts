import { assert, describe, it } from "@effect/vitest";
import type * as Facts from "../src/FactGraph.js";
import * as FactGraph from "../src/FactGraph.js";
import { cyclePath, macrotask, ok, snapshotLabel, snapshotNodes, usageReason } from "./utils/factGraph.js";

const labels = (g: Facts.FactGraph): ReadonlyArray<string> => snapshotNodes(g.snapshot()).map(snapshotLabel);

/** Two members of one family that read each other, and the source both read. `runs` counts their compute functions. */
const setup = () => {
	const g = FactGraph.make();
	const s = g.source("s", 1);
	const runs = { count: 0 };
	const m: Facts.Family<number> = g.family("m", (key) => (read) => {
		runs.count++;
		return read(s) + read(m.get(key === "a" ? "b" : "a"));
	});
	m.get("a");
	return { g, s, m, runs };
};

/**
 * The registry drops a node once no node reads it, so nodes that read each other are never dropped by it alone. Every
 * test here leaves a loop whose members have all left their family.
 */
describe("releasing family members that read each other", () => {
	it("control: while one member of the loop is held, both stay", async () => {
		const { g, m, runs, s } = setup();
		assert.deepStrictEqual(cyclePath(g.get(m.get("a"))), ["m[a]", "m[b]", "m[a]"]);
		m.remove("a");
		await macrotask();
		assert.deepStrictEqual(labels(g), ["m[a]", "m[b]", "s"]);
		runs.count = 0;
		g.commit([FactGraph.set(s, 2)]);
		assert.isAbove(runs.count, 0);
		g.dispose();
	});

	it("removing the last held member lets the whole loop go, and a commit runs none of it", async () => {
		const { g, m, runs, s } = setup();
		m.remove("a");
		m.remove("b");
		runs.count = 0;
		assert.deepStrictEqual(g.commit([FactGraph.set(s, 2)]).recomputed, []);
		await macrotask();
		assert.deepStrictEqual(labels(g), ["s"]);
		g.commit([FactGraph.set(s, 3)]);
		assert.strictEqual(runs.count, 0);
		// Nothing reads the source now, so it can go too.
		g.removeSource(s);
		g.dispose();
	});

	it("a commit that takes away the last outside reader lets the loop go", async () => {
		const { g, m, runs, s } = setup();
		const useIt = g.source("useIt", true);
		const held = m.get("a");
		const outside = g.fact("outside", (read) => (read(useIt) ? read(held) : 0));
		cyclePath(g.get(outside));
		m.remove("a");
		m.remove("b");
		await macrotask();
		// Control: the fact still reads the loop, so it stays.
		assert.deepStrictEqual(labels(g), ["m[a]", "m[b]", "outside", "s", "useIt"]);
		g.commit([FactGraph.set(useIt, false)]);
		await macrotask();
		assert.deepStrictEqual(labels(g), ["outside", "s", "useIt"]);
		assert.strictEqual(ok(g.get(outside)), 0);
		runs.count = 0;
		g.commit([FactGraph.set(s, 5)]);
		assert.strictEqual(runs.count, 0);
		g.dispose();
	});

	it("a member built again for the key is a new one, untouched by the release of the old loop", async () => {
		const { g, m } = setup();
		m.remove("a");
		m.remove("b");
		const again = m.get("a");
		await macrotask();
		assert.deepStrictEqual(labels(g), ["m[a]", "m[b]", "s"]);
		assert.deepStrictEqual(cyclePath(g.get(again)), ["m[a]", "m[b]", "m[a]"]);
		g.dispose();
	});

	it("removeSource releases members that read only it and each other", async () => {
		const { g, m, s } = setup();
		const held = m.get("a");
		g.removeSource(s);
		await macrotask();
		assert.deepStrictEqual(labels(g), []);
		assert.deepStrictEqual(m.keys(), []);
		assert.strictEqual(
			usageReason(() => g.get(held)),
			"removed",
		);
		g.dispose();
	});

	it("removeSource refuses a loop with one member that reads another source, and removes nothing", async () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const other = g.source("other", 1);
		const m: Facts.Family<number> = g.family("m", (key) => (read) => {
			if (key === "b") read(other);
			return read(s) + read(m.get(key === "a" ? "b" : "a"));
		});
		m.get("a");
		for (const source of [s, other]) {
			assert.strictEqual(
				usageReason(() => g.removeSource(source)),
				"source-in-use",
			);
		}
		await macrotask();
		assert.deepStrictEqual(labels(g), ["m[a]", "m[b]", "other", "s"]);
		assert.deepStrictEqual([...m.keys()].sort(), ["a", "b"]);
		g.dispose();
	});
});
