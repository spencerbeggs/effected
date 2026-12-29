import { assert, describe, it } from "@effect/vitest";
import type * as Facts from "../src/FactGraph.js";
import * as FactGraph from "../src/FactGraph.js";
import { FactCycleError } from "../src/FactGraph.js";
import { failed, ok } from "./utils/factGraph.js";

const assertCycle = (result: ReturnType<Facts.FactGraph["get"]>): void => {
	assert.instanceOf(failed(result).cause, FactCycleError);
};

describe("FactGraph cycle recovery", () => {
	it("a fact that closed a loop recovers when the loop is broken elsewhere", () => {
		const g = FactGraph.make();
		const flag = g.source("flag", true);
		const a: Facts.Fact<number> = g.fact("a", (read) => (read(flag) ? read(b) : 1));
		const b: Facts.Fact<number> = g.fact("b", (read) => read(a) + 100);
		assertCycle(g.get(a));
		assertCycle(g.get(b));
		const result = g.commit([FactGraph.set(flag, false)]);
		assert.deepStrictEqual(result.changed, ["flag"]);
		assert.strictEqual(ok(g.get(a)), 1);
		assert.strictEqual(ok(g.get(b)), 101);
	});

	it("the run log shows the closing fact twice: once for the read that found the loop, once for its re-evaluation", () => {
		const g = FactGraph.make();
		const flag = g.source("flag", true);
		const a: Facts.Fact<number> = g.fact("a", (read) => (read(flag) ? read(b) : 1));
		const b: Facts.Fact<number> = g.fact("b", (read) => read(a) + 100);
		assertCycle(g.get(a));
		assert.deepStrictEqual(g.takeLog(), [
			{ name: "a", key: undefined },
			{ name: "b", key: undefined },
			{ name: "b", key: undefined },
		]);
		// Settled: reading again recomputes nothing.
		assertCycle(g.get(b));
		assertCycle(g.get(a));
		assert.deepStrictEqual(g.takeLog(), []);
		// The commit that breaks the loop recomputes each fact once.
		assert.deepStrictEqual(g.commit([FactGraph.set(flag, false)]).recomputed, [
			{ name: "a", key: undefined },
			{ name: "b", key: undefined },
		]);
		assert.deepStrictEqual(g.takeLog(), []);
	});

	it("a loop that still exists after a commit still fails with a FactCycleError and is not recomputed without cause", () => {
		const g = FactGraph.make();
		const n = g.source("n", 1);
		const a: Facts.Fact<number> = g.fact("a", (read) => read(n) + read(b));
		const b: Facts.Fact<number> = g.fact("b", (read) => read(a) + 100);
		assertCycle(g.get(a));
		g.takeLog();
		assert.deepStrictEqual(g.commit([FactGraph.set(n, 2)]).recomputed, [{ name: "a", key: undefined }]);
		assertCycle(g.get(a));
		assertCycle(g.get(b));
		assert.deepStrictEqual(g.takeLog(), []);
	});

	for (const start of ["a", "b", "c"] as const) {
		for (const breakAt of ["a", "b", "c"] as const) {
			it(`a three-fact loop read from ${start} recovers when it is broken at ${breakAt}`, () => {
				const g = FactGraph.make();
				const guards = {
					a: g.source("guard:a", true),
					b: g.source("guard:b", true),
					c: g.source("guard:c", true),
				};
				const a: Facts.Fact<number> = g.fact("a", (read) => (read(guards.a) ? read(b) + 1 : 1));
				const b: Facts.Fact<number> = g.fact("b", (read) => (read(guards.b) ? read(c) + 10 : 10));
				const c: Facts.Fact<number> = g.fact("c", (read) => (read(guards.c) ? read(a) + 100 : 100));
				const facts = { a, b, c };
				assertCycle(g.get(facts[start]));
				for (const fact of [a, b, c]) assertCycle(g.get(fact));
				g.commit([FactGraph.set(guards[breakAt], false)]);
				// a reads b, b reads c, c reads a: cutting at `breakAt` leaves a chain that ends there.
				const expected = {
					a: { a: 1, b: 111, c: 101 },
					b: { a: 11, b: 10, c: 111 },
					c: { a: 111, b: 110, c: 100 },
				}[breakAt];
				assert.deepStrictEqual([ok(g.get(a)), ok(g.get(b)), ok(g.get(c))], [expected.a, expected.b, expected.c]);
			});
		}
	}

	for (const start of ["1", "2"] as const) {
		it(`a loop between two members of one family read from member ${start} recovers when a source only the other member read changes`, () => {
			const g = FactGraph.make();
			const flag = g.source("flag", true);
			// Member "2" never reads `flag`: it reaches the cycle first.
			const members: Facts.Family<number> = g.family("m", (key) => (read) => {
				if (key === "2") return read(members.get("1")) + 100;
				return read(flag) ? read(members.get("2")) : 1;
			});
			assertCycle(g.get(members.get(start)));
			g.commit([FactGraph.set(flag, false)]);
			assert.strictEqual(ok(g.get(members.get("1"))), 1);
			assert.strictEqual(ok(g.get(members.get("2"))), 101);
		});
	}

	it("a fact that reads itself stays a cycle failure, is computed once and is not retried", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const self: Facts.Fact<number> = g.fact("self", (read) => read(s) + read(self));
		const failure = failed(g.get(self));
		if (!(failure.cause instanceof FactCycleError))
			return assert.fail(`expected a FactCycleError, got ${String(failure.cause)}`);
		assert.deepStrictEqual(failure.cause.path, ["self", "self"]);
		assert.deepStrictEqual(g.takeLog(), [{ name: "self", key: undefined }]);
		assert.strictEqual(failed(g.get(self)), failure);
		assert.deepStrictEqual(g.takeLog(), []);
		const result = g.commit([FactGraph.set(s, 2)]);
		assert.deepStrictEqual(result.recomputed, [{ name: "self", key: undefined }]);
		assertCycle(g.get(self));
	});

	it("a family member that reads its own key stays a cycle failure and is computed once", () => {
		const g = FactGraph.make();
		const members: Facts.Family<number> = g.family("m", (key) => (read) => read(members.get(key)));
		assertCycle(g.get(members.get("k")));
		assert.deepStrictEqual(g.takeLog(), [{ name: "m", key: "k" }]);
	});

	it("the compute stack is clean after a loop: another graph computes and commits", () => {
		const g = FactGraph.make();
		const a: Facts.Fact<number> = g.fact("a", (read) => read(b));
		const b: Facts.Fact<number> = g.fact("b", (read) => read(a));
		assertCycle(g.get(a));
		const other = FactGraph.make();
		const t = other.source("t", 1);
		const f = other.fact("f", (read) => read(t));
		assert.strictEqual(ok(other.get(f)), 1);
		assert.deepStrictEqual(other.commit([FactGraph.set(t, 2)]).changed, ["t"]);
		assert.strictEqual(ok(other.get(f)), 2);
		assert.deepStrictEqual(g.commit([]), { changed: [], recomputed: [] });
	});
});
