import { assert, describe, it } from "@effect/vitest";
import type * as Facts from "../src/FactGraph.js";
import * as FactGraph from "../src/FactGraph.js";
import { makeGraph } from "../src/internal/graph.js";
import { ok } from "./utils/factGraph.js";

/** Counts only, never time: a slow machine must not make these red, and a quadratic recompute must. */
describe("FactGraph at scale", () => {
	it("2,000 sources: a changed projection recomputes its member and the fact over all of them, nothing else", () => {
		const COUNT = 2_000;
		const { graph: g, walkStats } = makeGraph();
		const sources = Array.from({ length: COUNT }, (_, index) =>
			g.source(`doc:${index}`, { kind: "note", revision: 0 }),
		);
		// One family member per source, projecting its `kind`: a change to anything else stops at the member.
		const kinds = g.family(
			"kind",
			(key) => (read) => read(sources[Number(key)] as Facts.Source<{ kind: string }>).kind,
		);
		const summary = g.fact("summary", (read) => {
			const tally = new Map<string, number>();
			for (let index = 0; index < COUNT; index++) {
				const kind = read(kinds.get(String(index)));
				tally.set(kind, (tally.get(kind) ?? 0) + 1);
			}
			return Object.fromEntries(tally);
		});

		assert.deepStrictEqual(ok(g.get(summary)), { note: COUNT });
		// The first read computed the summary once and every member once.
		assert.strictEqual(g.takeLog().length, COUNT + 1);

		// One source's projected value changes: its member and the summary recompute, and no other member does.
		const projected = g.commit([FactGraph.set(sources[7] as (typeof sources)[number], { kind: "guide", revision: 1 })]);
		assert.deepStrictEqual(projected.changed, ["doc:7"]);
		assert.deepStrictEqual(projected.recomputed, [
			{ name: "kind", key: "7" },
			{ name: "summary", key: undefined },
		]);
		assert.deepStrictEqual(ok(g.get(summary)), { note: COUNT - 1, guide: 1 });

		// One source changes and its projection does not: the member recomputes, finds nothing new, and stops there.
		const unprojected = g.commit([
			FactGraph.set(sources[7] as (typeof sources)[number], { kind: "guide", revision: 2 }),
		]);
		assert.deepStrictEqual(unprojected.changed, ["doc:7"]);
		assert.deepStrictEqual(unprojected.recomputed, [{ name: "kind", key: "7" }]);
		assert.deepStrictEqual(ok(g.get(summary)), { note: COUNT - 1, guide: 1 });
		assert.deepStrictEqual(g.takeLog(), []);
		// Loop detection walked nothing: no new edge was added to a fact that already had dependents.
		assert.deepStrictEqual(walkStats(), { walks: 0, visits: 0 });
		g.dispose();
	});

	it("a chain of 500 facts over one source: the first read succeeds, a change recomputes all of them, an equal head recomputes one", () => {
		const DEPTH = 500;
		const { graph: g, walkStats } = makeGraph();
		const source = g.source("source", 1);
		// The head projects the source's parity; every later fact passes the one before it on.
		const head = g.fact("fact:0", (read) => read(source) % 2);
		const chain: Array<Facts.Fact<number>> = [head];
		for (let depth = 1; depth < DEPTH; depth++) {
			const previous = chain[depth - 1] as Facts.Fact<number>;
			chain.push(g.fact(`fact:${depth}`, (read) => read(previous)));
		}
		const tail = chain[DEPTH - 1] as Facts.Fact<number>;

		// The first read is of the far end, so it computes the whole chain through nested reads.
		assert.strictEqual(ok(g.get(tail)), 1);
		assert.strictEqual(new Set(g.takeLog().map((entry) => entry.name)).size, DEPTH);

		// 1 -> 3 leaves the head's parity as it was: the head recomputes, and nothing after it does.
		const equal = g.commit([FactGraph.set(source, 3)]);
		assert.deepStrictEqual(equal.changed, ["source"]);
		assert.deepStrictEqual(equal.recomputed, [{ name: "fact:0", key: undefined }]);
		assert.strictEqual(ok(g.get(tail)), 1);
		assert.deepStrictEqual(g.takeLog(), []);

		// 3 -> 4 flips it: all 500 recompute, each once.
		const changed = g.commit([FactGraph.set(source, 4)]);
		assert.strictEqual(changed.recomputed.length, DEPTH);
		assert.strictEqual(new Set(changed.recomputed.map((entry) => entry.name)).size, DEPTH);
		assert.strictEqual(ok(g.get(tail)), 0);
		assert.deepStrictEqual(g.takeLog(), []);
		// The cold first read and both commits walked nothing.
		assert.deepStrictEqual(walkStats(), { walks: 0, visits: 0 });
		g.dispose();
	});

	it("a new edge onto a fact over 2,000 inputs costs one walk over those inputs, and nothing after it", () => {
		const COUNT = 2_000;
		const { graph: g, walkStats } = makeGraph();
		const inputs = Array.from({ length: COUNT }, (_, index) => g.source(`input:${index}`, 1));
		const aggregate = g.fact("aggregate", (read) => inputs.reduce((sum, input) => sum + read(input), 0));
		const useIt = g.source("useIt", false);
		const consumer = g.fact("consumer", (read) => (read(useIt) ? read(aggregate) : 0));
		const top = g.fact("top", (read) => read(consumer) + 1);
		assert.strictEqual(ok(g.get(aggregate)), COUNT);
		assert.strictEqual(ok(g.get(top)), 1);
		assert.deepStrictEqual(walkStats(), { walks: 0, visits: 0 });

		// `consumer` has a dependent and now reads a computed fact it never read: one walk, the aggregate and its inputs.
		g.commit([FactGraph.set(useIt, true)]);
		assert.strictEqual(ok(g.get(top)), COUNT + 1);
		assert.deepStrictEqual(walkStats(), { walks: 1, visits: COUNT + 1 });

		// The edge exists now: later recomputes of either side walk nothing.
		g.commit([FactGraph.set(inputs[3] as (typeof inputs)[number], 5)]);
		assert.strictEqual(ok(g.get(top)), COUNT + 5);
		assert.deepStrictEqual(walkStats(), { walks: 1, visits: COUNT + 1 });
		g.dispose();
	});
});
