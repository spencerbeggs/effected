import { assert, describe, it } from "@effect/vitest";
import { FactCycleError } from "../src/FactError.js";
import type * as Facts from "../src/FactGraph.js";
import * as FactGraph from "../src/FactGraph.js";
import { MAX_RECOMPUTES, makeGraph } from "../src/internal/graph.js";
import { bounded, cyclePath, failed, ok } from "./utils/factGraph.js";

/** Short on purpose: every compute here is capped, so a regression ends in a failed count, and this is the backstop. */
const TIMEOUT = 5_000;

describe("FactGraph loops that close over a failure", () => {
	it(
		"A1: a loop that forms while a fact it reads is failing is a cycle failure, not that fact's error",
		() => {
			const runs: Record<string, number> = {};
			const g = FactGraph.make();
			const flag = g.source("flag", false);
			const broken = g.source("broken", true);
			const a: Facts.Fact<number> = g.fact(
				"a",
				bounded(runs, "a", (read) => (read(flag) ? read(b) + 1 : 1)),
			);
			// `b` reads `a` before `c`, so its edge to `a` is recorded even while `c` throws.
			const b: Facts.Fact<number> = g.fact(
				"b",
				bounded(runs, "b", (read) => read(a) + read(c)),
			);
			const c: Facts.Fact<number> = g.fact(
				"c",
				bounded(runs, "c", (read) => {
					if (read(broken)) throw new Error("c is broken");
					return 5;
				}),
			);
			const own = failed(g.get(b));
			assert.instanceOf(own.cause, Error);
			assert.strictEqual(own.fact, "c");

			g.commit([FactGraph.set(flag, true)]);
			assert.deepStrictEqual(cyclePath(g.get(a)), ["a", "b", "a"]);
			assert.deepStrictEqual(cyclePath(g.get(b)), ["a", "b", "a"]);

			// `c` is fixed and the loop remains: still a cycle.
			g.commit([FactGraph.set(broken, false)]);
			assert.deepStrictEqual(cyclePath(g.get(a)), ["a", "b", "a"]);
			assert.deepStrictEqual(cyclePath(g.get(b)), ["a", "b", "a"]);

			// The loop is broken: both recover to their values.
			g.commit([FactGraph.set(flag, false)]);
			assert.strictEqual(ok(g.get(a)), 1);
			assert.strictEqual(ok(g.get(b)), 6);
			// The counts add up over the whole test: the first read and three commits.
			assert.isAtMost(Math.max(...Object.values(runs)), 6);
			g.dispose();
		},
		TIMEOUT,
	);

	it(
		"six facts, a loop that closes through a failing fact: one commit settles it in a few runs",
		() => {
			const runs: Record<string, number> = {};
			const g = FactGraph.make();
			const on = g.source("on", false);
			const x5: Facts.Fact<number> = g.fact(
				"x5",
				bounded(runs, "x5", (read) => read(x8) + 1),
			);
			const x6: Facts.Fact<number> = g.fact(
				"x6",
				bounded(runs, "x6", (read) => read(x18) + 1),
			);
			const x8: Facts.Fact<number> = g.fact(
				"x8",
				bounded(runs, "x8", (read) => (read(on) ? read(x6) + 1 : 1)),
			);
			const x9: Facts.Fact<number> = g.fact(
				"x9",
				bounded(runs, "x9", (read) => read(x5) + 1),
			);
			const x10: Facts.Fact<number> = g.fact(
				"x10",
				bounded(runs, "x10", (read) => read(x9) + 1),
			);
			const x18: Facts.Fact<number> = g.fact(
				"x18",
				bounded(runs, "x18", (read) => {
					if (read(on)) read(x10);
					throw new Error("x18 throws");
				}),
			);
			const facts = [x5, x6, x8, x9, x10, x18];
			for (const fact of facts) g.get(fact);
			for (const key of Object.keys(runs)) runs[key] = 0;

			g.commit([FactGraph.set(on, true)]);
			for (const fact of facts) {
				const failure = failed(g.get(fact));
				assert.instanceOf(failure.cause, FactCycleError, fact.name);
			}
			assert.isAtMost(Math.max(...Object.values(runs)), 4);
			g.dispose();
		},
		TIMEOUT,
	);
});

describe("FactGraph steady-state cost of a persisting loop", () => {
	it("a summary over 2,000 members, one of them in a loop, walks nothing when another member changes", () => {
		const COUNT = 2_000;
		const { graph: g, walkStats } = makeGraph();
		const gate = g.source("gate", false);
		const sources = Array.from({ length: COUNT }, (_, index) => g.source(`doc:${index}`, "note"));
		const last = String(COUNT - 1);
		const peer: Facts.Fact<string> = g.fact("peer", (read) => `${read(kinds.get(last))}!`);
		const kinds = g.family("kind", (key) => (read) => {
			const kind = read(sources[Number(key)] as Facts.Source<string>);
			return key === last && read(gate) ? `${kind}${read(peer)}` : kind;
		});
		// The loop member is read last, so the summary has read every other member when it fails.
		const summary = g.fact("summary", (read) => {
			let seen = 0;
			for (let index = 0; index < COUNT; index++) seen += read(kinds.get(String(index))).length;
			return seen;
		});
		g.get(peer);
		assert.strictEqual(ok(g.get(summary)), COUNT * 4);

		g.commit([FactGraph.set(gate, true)]);
		assert.deepStrictEqual(cyclePath(g.get(summary)), [`kind[${last}]`, "peer", `kind[${last}]`]);

		const before = walkStats();
		for (let round = 0; round < 3; round++) {
			g.commit([FactGraph.set(sources[round] as Facts.Source<string>, `guide${round}`)]);
			assert.deepStrictEqual(cyclePath(g.get(summary)), [`kind[${last}]`, "peer", `kind[${last}]`]);
		}
		assert.deepStrictEqual(walkStats(), before);
		g.dispose();
	});
});

describe("FactGraph hard recompute bound", () => {
	/**
	 * `a` reads `b` once `flag` is set and `b` reads `a`: with the walk off, nothing but the bound ends the loop. `b`
	 * also reads `bump` after `a`, a source that stands for anything `b` reads besides the loop.
	 */
	const loop = (g: Facts.FactGraph, runs: Record<string, number>) => {
		const flag = g.source("flag", false);
		const bump = g.source("bump", 0);
		const a: Facts.Fact<number> = g.fact(
			"a",
			bounded(runs, "a", (read) => (read(flag) ? read(b) + 1 : 1)),
		);
		const b: Facts.Fact<number> = g.fact(
			"b",
			bounded(runs, "b", (read) => read(a) + read(bump) + 100),
		);
		return { flag, bump, a, b };
	};

	it(
		"with loop detection off, a runaway commit returns: the bound makes the fact a cycle failure and leaves other graphs alone",
		() => {
			const other = FactGraph.make();
			const otherSource = other.source("input", 1);
			const otherFact = other.fact("double", (read) => read(otherSource) * 2);
			assert.strictEqual(ok(other.get(otherFact)), 2);

			const runs: Record<string, number> = {};
			const g = makeGraph({ loopWalk: false }).graph;
			const { flag, bump, a, b } = loop(g, runs);
			assert.strictEqual(ok(g.get(b)), 101);
			assert.deepStrictEqual(runs, { a: 1, b: 1 });

			g.commit([FactGraph.set(flag, true)]);
			// The commit and the settle after it each allow a fact MAX_RECOMPUTES runs; the first read made one.
			for (const name of ["a", "b"]) assert.isAtMost(runs[name] ?? 0, 1 + 2 * MAX_RECOMPUTES, name);
			assert.isAtLeast(runs.a ?? 0, MAX_RECOMPUTES);
			const failure = failed(g.get(a));
			assert.instanceOf(failure.cause, FactCycleError);
			assert.deepStrictEqual(cyclePath(g.get(a)), ["a"]);
			assert.instanceOf(failed(g.get(b)).cause, FactCycleError);

			// The graph still answers: both facts recover once the loop is broken. The bound stopped `a`, so it is a closer:
			// the settle evaluates it again with a fresh count and it records the dependencies it reads, so `b` is
			// recomputed through `a`, and a change to anything either read reaches it.
			g.commit([FactGraph.set(flag, false)]);
			assert.strictEqual(ok(g.get(a)), 1);
			assert.strictEqual(ok(g.get(b)), 101);
			g.commit([FactGraph.set(bump, 1)]);
			assert.strictEqual(ok(g.get(b)), 102);

			// Another graph is untouched, and the module's shared state is clean.
			other.commit([FactGraph.set(otherSource, 4)]);
			assert.strictEqual(ok(other.get(otherFact)), 8);
			g.dispose();
			other.dispose();
		},
		TIMEOUT,
	);

	it("a graph with no loop that reaches the bound still ends with its real values", () => {
		// Each stage is a chain of 100 and a fact that reads it from the far end: it is rebuilt about once per link, and
		// the second stage sees every one of those rebuilds.
		const LINKS = 100;
		const runs: Record<string, number> = {};
		const build = (start: number) => {
			const g = FactGraph.make();
			const s = g.source("s", start);
			const stage = (name: string, from: Facts.Source<number> | Facts.Fact<number>): Facts.Fact<number> => {
				const chain: Facts.Family<number> = g.family(`${name}Chain`, (key) => (read) => {
					const index = Number(key);
					return index === 0 ? read(from) : read(chain.get(String(index - 1))) + 1;
				});
				return g.fact(name, (read) => {
					runs[name] = (runs[name] ?? 0) + 1;
					let sum = 0;
					for (let index = LINKS; index >= 0; index--) sum += read(chain.get(String(index)));
					return sum % 99_991;
				});
			};
			return { g, s, last: stage("second", stage("first", s)) };
		};
		const live = build(1);
		ok(live.g.get(live.last));
		for (const value of [2, 3]) {
			runs.second = 0;
			live.g.commit([FactGraph.set(live.s, value)]);
			// The control: the bound was reached, so this is not a graph that never came near it.
			assert.isAtLeast(runs.second, MAX_RECOMPUTES);
			const fresh = build(value);
			assert.strictEqual(ok(live.g.get(live.last)), ok(fresh.g.get(fresh.last)));
			fresh.g.dispose();
		}
		live.g.dispose();
	});

	it(
		"a fact the recompute bound tripped recovers once the loop is broken",
		() => {
			const runs: Record<string, number> = {};
			const g = makeGraph({ loopWalk: false }).graph;
			const { flag, a, b } = loop(g, runs);
			assert.strictEqual(ok(g.get(b)), 101);
			g.commit([FactGraph.set(flag, true)]);
			// The bound ended the loop: both facts are failed, and each ran far more than a healthy commit needs.
			assert.instanceOf(failed(g.get(a)).cause, FactCycleError);
			assert.instanceOf(failed(g.get(b)).cause, FactCycleError);
			assert.isAtLeast(runs.a ?? 0, MAX_RECOMPUTES);
			assert.isAtLeast(runs.b ?? 0, MAX_RECOMPUTES);

			// One commit breaks the loop, and nothing else is committed: both facts hold their values again.
			g.commit([FactGraph.set(flag, false)]);
			assert.strictEqual(ok(g.get(a)), 1);
			assert.strictEqual(ok(g.get(b)), 101);
			g.dispose();
		},
		TIMEOUT,
	);

	it(
		"a fact that stays within the bound is never failed by it, however often it is read",
		() => {
			const g = FactGraph.make();
			const input = g.source("input", 0);
			const runs: Record<string, number> = {};
			const fact = g.fact(
				"fact",
				bounded(runs, "fact", (read) => read(input) + 1),
			);
			for (let round = 1; round <= 3 * MAX_RECOMPUTES; round++) {
				g.commit([FactGraph.set(input, round)]);
				assert.strictEqual(ok(g.get(fact)), round + 1);
			}
			g.dispose();
		},
		TIMEOUT,
	);
});
