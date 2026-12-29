import { assert, describe, it } from "@effect/vitest";
import type * as Facts from "../src/FactGraph.js";
import * as FactGraph from "../src/FactGraph.js";
import { bounded, cyclePath, failed, ok } from "./utils/factGraph.js";

/** Short on purpose: every compute here is capped, so a regression ends in a failed count, and this is the backstop. */
const TIMEOUT = 5_000;

const names = (log: ReadonlyArray<Facts.Recomputed>): ReadonlyArray<string> =>
	log.map((entry) => (entry.key === undefined ? entry.name : `${entry.name}[${entry.key}]`));

/** `a` reads `b` once `flag` is set, and `b` always reads `a`: no loop until the commit that sets `flag`. */
const twoFacts = () => {
	const runs: Record<string, number> = {};
	const g = FactGraph.make();
	const flag = g.source("flag", false);
	const a: Facts.Fact<number> = g.fact(
		"a",
		bounded(runs, "a", (read) => (read(flag) ? read(b) + 1 : 1)),
	);
	const b: Facts.Fact<number> = g.fact(
		"b",
		bounded(runs, "b", (read) => read(a) + 100),
	);
	return { g, runs, flag, a, b };
};

describe("FactGraph loops that a commit creates between memoized facts", () => {
	it(
		"a commit that makes a memoized fact read one that reads it back returns, and both fail with the cycle",
		() => {
			const { g, runs, flag, a, b } = twoFacts();
			assert.strictEqual(ok(g.get(b)), 101);
			assert.deepStrictEqual(names(g.takeLog()), ["b", "a"]);
			assert.deepStrictEqual(runs, { a: 1, b: 1 });

			const result = g.commit([FactGraph.set(flag, true)]);
			assert.deepStrictEqual(result.changed, ["flag"]);
			assert.deepStrictEqual(names(result.recomputed), ["a", "b", "a", "a"]);
			assert.deepStrictEqual(runs, { a: 4, b: 2 });
			assert.deepStrictEqual(cyclePath(g.get(a)), ["a", "b", "a"]);
			assert.deepStrictEqual(cyclePath(g.get(b)), ["a", "b", "a"]);
			assert.strictEqual(failed(g.get(a)), failed(g.get(b)));
			assert.strictEqual(failed(g.get(a)).fact, "a");
			// Settled: reading again recomputes nothing.
			assert.deepStrictEqual(g.takeLog(), []);
			assert.deepStrictEqual(runs, { a: 4, b: 2 });
		},
		TIMEOUT,
	);

	it(
		"the same loop through three facts names all three",
		() => {
			const runs: Record<string, number> = {};
			const g = FactGraph.make();
			const flag = g.source("flag", false);
			const a: Facts.Fact<number> = g.fact(
				"a",
				bounded(runs, "a", (read) => (read(flag) ? read(c) + 1 : 1)),
			);
			const b: Facts.Fact<number> = g.fact(
				"b",
				bounded(runs, "b", (read) => read(a) + 10),
			);
			const c: Facts.Fact<number> = g.fact(
				"c",
				bounded(runs, "c", (read) => read(b) + 100),
			);
			assert.strictEqual(ok(g.get(c)), 111);
			g.commit([FactGraph.set(flag, true)]);
			for (const fact of [a, b, c]) assert.deepStrictEqual(cyclePath(g.get(fact)), ["a", "c", "b", "a"]);
			assert.isBelow(Math.max(...Object.values(runs)), 10);
			g.commit([FactGraph.set(flag, false)]);
			assert.deepStrictEqual([ok(g.get(a)), ok(g.get(b)), ok(g.get(c))], [1, 11, 111]);
		},
		TIMEOUT,
	);

	it(
		"a cycle through family members names each member by key",
		() => {
			const runs: Record<string, number> = {};
			const g = FactGraph.make();
			const flag = g.source("flag", false);
			const members: Facts.Family<number> = g.family("m", (key) =>
				bounded(runs, `m:${key}`, (read) =>
					key === "1" ? (read(flag) ? read(members.get("2")) + 1 : 1) : read(members.get("1")) + 100,
				),
			);
			assert.strictEqual(ok(g.get(members.get("2"))), 101);
			g.commit([FactGraph.set(flag, true)]);
			assert.deepStrictEqual(cyclePath(g.get(members.get("1"))), ["m[1]", "m[2]", "m[1]"]);
			assert.deepStrictEqual(cyclePath(g.get(members.get("2"))), ["m[1]", "m[2]", "m[1]"]);
			assert.isBelow(Math.max(...Object.values(runs)), 10);
			g.commit([FactGraph.set(flag, false)]);
			assert.strictEqual(ok(g.get(members.get("1"))), 1);
			assert.strictEqual(ok(g.get(members.get("2"))), 101);
		},
		TIMEOUT,
	);

	it(
		"a loop that one commit creates and the next breaks recovers the right values, and can come back",
		() => {
			const { g, runs, flag, a, b } = twoFacts();
			assert.strictEqual(ok(g.get(b)), 101);
			g.commit([FactGraph.set(flag, true)]);
			cyclePath(g.get(a));
			const broken = g.commit([FactGraph.set(flag, false)]);
			assert.deepStrictEqual(names(broken.recomputed), ["a", "b"]);
			assert.strictEqual(ok(g.get(a)), 1);
			assert.strictEqual(ok(g.get(b)), 101);
			g.commit([FactGraph.set(flag, true)]);
			assert.deepStrictEqual(cyclePath(g.get(b)), ["a", "b", "a"]);
			g.commit([FactGraph.set(flag, false)]);
			assert.strictEqual(ok(g.get(b)), 101);
			assert.isBelow(Math.max(...Object.values(runs)), 20);
		},
		TIMEOUT,
	);

	it(
		"a commit that creates a loop and changes an unrelated source recomputes the unrelated fact once, with its new value",
		() => {
			const { g, flag, a, b } = twoFacts();
			const other = g.source("other", 1);
			const tenfold = g.fact("tenfold", (read) => read(other) * 10);
			assert.strictEqual(ok(g.get(b)), 101);
			assert.strictEqual(ok(g.get(tenfold)), 10);
			g.takeLog();
			const result = g.commit([FactGraph.set(flag, true), FactGraph.set(other, 2)]);
			assert.deepStrictEqual(
				names(result.recomputed).filter((name) => name === "tenfold"),
				["tenfold"],
			);
			assert.strictEqual(ok(g.get(tenfold)), 20);
			assert.deepStrictEqual(cyclePath(g.get(a)), ["a", "b", "a"]);
			assert.deepStrictEqual(cyclePath(g.get(b)), ["a", "b", "a"]);
		},
		TIMEOUT,
	);

	it(
		"a loop whose values converge is a cycle too, not a success",
		() => {
			const runs: Record<string, number> = {};
			const g = FactGraph.make();
			const flag = g.source("flag", false);
			const a: Facts.Fact<number> = g.fact(
				"a",
				bounded(runs, "a", (read) => (read(flag) ? read(b) : 1)),
			);
			const b: Facts.Fact<number> = g.fact(
				"b",
				bounded(runs, "b", (read) => read(a)),
			);
			assert.strictEqual(ok(g.get(b)), 1);
			g.commit([FactGraph.set(flag, true)]);
			assert.deepStrictEqual(cyclePath(g.get(a)), ["a", "b", "a"]);
			assert.deepStrictEqual(cyclePath(g.get(b)), ["a", "b", "a"]);
			assert.isBelow(Math.max(...Object.values(runs)), 10);
			g.commit([FactGraph.set(flag, false)]);
			assert.strictEqual(ok(g.get(b)), 1);
		},
		TIMEOUT,
	);

	it(
		"a direction swap in one commit, both ways, leaves no false cycle",
		() => {
			const runs: Record<string, number> = {};
			const g = FactGraph.make();
			const forward = g.source("forward", false);
			// `a` reads `b` when forward, and `b` reads `a` when not: never both at once.
			const a: Facts.Fact<number> = g.fact(
				"a",
				bounded(runs, "a", (read) => (read(forward) ? read(b) + 1 : 1)),
			);
			const b: Facts.Fact<number> = g.fact(
				"b",
				bounded(runs, "b", (read) => (read(forward) ? 10 : read(a) + 10)),
			);
			assert.deepStrictEqual([ok(g.get(a)), ok(g.get(b))], [1, 11]);
			g.commit([FactGraph.set(forward, true)]);
			assert.deepStrictEqual([ok(g.get(a)), ok(g.get(b))], [11, 10]);
			g.commit([FactGraph.set(forward, false)]);
			assert.deepStrictEqual([ok(g.get(a)), ok(g.get(b))], [1, 11]);
			assert.isBelow(Math.max(...Object.values(runs)), 20);
		},
		TIMEOUT,
	);

	it(
		"a loop that persists recomputes a bounded number of facts in each later commit that changes a source inside it",
		() => {
			const runs: Record<string, number> = {};
			const g = FactGraph.make();
			const flag = g.source("flag", false);
			const n = g.source("n", 0);
			const m = g.source("m", 0);
			const a: Facts.Fact<number> = g.fact(
				"a",
				bounded(runs, "a", (read) => (read(flag) ? read(n) + read(b) : 1)),
			);
			const b: Facts.Fact<number> = g.fact(
				"b",
				bounded(runs, "b", (read) => read(m) + read(a)),
			);
			const dependent = g.fact("dependent", (read) => read(b) + 1);
			assert.strictEqual(ok(g.get(dependent)), 2);
			g.commit([FactGraph.set(flag, true)]);
			assert.deepStrictEqual(cyclePath(g.get(dependent)), ["a", "b", "a"]);
			for (let step = 1; step <= 3; step++) {
				assert.deepStrictEqual(names(g.commit([FactGraph.set(n, step)]).recomputed), ["a"]);
				assert.deepStrictEqual(names(g.commit([FactGraph.set(m, step)]).recomputed), ["b"]);
				assert.deepStrictEqual(cyclePath(g.get(dependent)), ["a", "b", "a"]);
			}
			assert.isBelow(Math.max(...Object.values(runs)), 20);
			g.commit([FactGraph.set(flag, false)]);
			assert.deepStrictEqual([ok(g.get(a)), ok(g.get(b)), ok(g.get(dependent))], [1, 4, 5]);
		},
		TIMEOUT,
	);
});
