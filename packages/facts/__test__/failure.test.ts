import { assert, describe, it } from "@effect/vitest";
import type * as Facts from "../src/FactGraph.js";
import * as FactGraph from "../src/FactGraph.js";
import { FactCycleError } from "../src/FactGraph.js";
import { failed, failureUsageReason, ok, usageReason } from "./utils/factGraph.js";

/** Another graph is untouched by a failure on `broken`: it computes, commits and recomputes, and `broken` still commits. */
const assertGraphsIndependent = (broken: Facts.FactGraph): void => {
	const b = FactGraph.make();
	const t = b.source("t", 1);
	const f = b.fact("f", (read) => read(t));
	assert.strictEqual(ok(b.get(f)), 1);
	assert.deepStrictEqual(b.commit([FactGraph.set(t, 2)]).changed, ["t"]);
	assert.strictEqual(ok(b.get(f)), 2);
	assert.deepStrictEqual(broken.commit([]), { changed: [], recomputed: [] });
};

describe("FactGraph failures, cycles and usage guards", () => {
	it("a compute that throws is served as a failure that names the fact", () => {
		const g = FactGraph.make();
		const bad = g.fact("bad", () => {
			throw new Error("boom");
		});
		const failure = failed(g.get(bad));
		assert.strictEqual(failure.fact, "bad");
		assert.strictEqual(failure.key, undefined);
		assert.strictEqual((failure.cause as Error).message, "boom");
	});

	it("a dependent fails with the same root failure and its compute does not continue", () => {
		const g = FactGraph.make();
		const bad = g.fact("bad", () => {
			throw new Error("boom");
		});
		let reached = false;
		const dep = g.fact("dep", (read) => {
			read(bad);
			reached = true;
			return 1;
		});
		const failure = failed(g.get(dep));
		assert.strictEqual(failure.fact, "bad");
		assert.strictEqual(failure, failed(g.get(bad)));
		assert.strictEqual(reached, false);
	});

	it("a compute that catches the failure of a fact it read still fails with the root failure", () => {
		const g = FactGraph.make();
		const bad = g.fact("bad", () => {
			throw new Error("boom");
		});
		const dep = g.fact("dep", (read) => {
			try {
				read(bad);
			} catch {
				return 0;
			}
			return 1;
		});
		const failure = failed(g.get(dep));
		assert.strictEqual(failure.fact, "bad");
		assert.strictEqual(failure, failed(g.get(bad)));

		const a: Facts.Fact<number> = g.fact("a", (read) => read(b));
		const b: Facts.Fact<number> = g.fact("b", (read) => {
			try {
				return read(a);
			} catch {
				return 0;
			}
		});
		assert.instanceOf(failed(g.get(a)).cause, FactCycleError);
		assert.instanceOf(failed(g.get(b)).cause, FactCycleError);
	});

	it("a usage error that a compute catches still fails the fact", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const f = g.fact("f", () => {
			try {
				g.commit([FactGraph.set(s, 9)]);
			} catch {
				// swallowed on purpose
			}
			return 0;
		});
		assert.strictEqual(failureUsageReason(failed(g.get(f))), "nested-commit");
		assert.strictEqual(g.current(s), 1);

		// A second reason through the same recording line: a `get` the compute swallows.
		const inner = g.fact("inner", (read) => read(s));
		const peeking = g.fact("peeking", () => {
			try {
				g.get(inner);
			} catch {
				// swallowed on purpose
			}
			return 0;
		});
		assert.strictEqual(failureUsageReason(failed(g.get(peeking))), "get-inside-compute");
	});

	it("an unrelated fact still reads", () => {
		const g = FactGraph.make();
		const s = g.source("s", 4);
		const bad = g.fact("bad", () => {
			throw new Error("boom");
		});
		const other = g.fact("other", (read) => read(s) + 1);
		failed(g.get(bad));
		assert.strictEqual(ok(g.get(other)), 5);
	});

	it("a commit never throws because a compute did", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const f = g.fact("f", (read) => {
			if (read(s) < 0) throw new Error("negative");
			return read(s);
		});
		assert.strictEqual(ok(g.get(f)), 1);
		g.takeLog();
		const result = g.commit([FactGraph.set(s, -1)]);
		assert.deepStrictEqual(result.recomputed, [{ name: "f", key: undefined }]);
		const failure = failed(g.get(f));
		assert.strictEqual(failure.fact, "f");
		assert.strictEqual((failure.cause as Error).message, "negative");
	});

	it("the next commit that changes what the fact read recovers it", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const f = g.fact("f", (read) => {
			if (read(s) < 0) throw new Error("negative");
			return read(s);
		});
		const dependent = g.fact("dependent", (read) => read(f) + 10);
		assert.strictEqual(ok(g.get(dependent)), 11);
		g.commit([FactGraph.set(s, -1)]);
		assert.strictEqual(failed(g.get(dependent)).fact, "f");
		g.commit([FactGraph.set(s, 2)]);
		assert.strictEqual(ok(g.get(f)), 2);
		assert.strictEqual(ok(g.get(dependent)), 12);
	});

	it("a fact that reads itself fails with the cycle's path", () => {
		const g = FactGraph.make();
		const a: Facts.Fact<number> = g.fact("a", (read) => read(b));
		const b: Facts.Fact<number> = g.fact("b", (read) => read(a));
		const failure = failed(g.get(a));
		if (!(failure.cause instanceof FactCycleError))
			return assert.fail(`expected a FactCycleError, got ${String(failure.cause)}`);
		assert.deepStrictEqual(failure.cause.path, ["a", "b", "a"]);
	});

	it("a commit from inside a compute is refused and applies nothing", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const f = g.fact("f", () => {
			g.commit([FactGraph.set(s, 9)]);
			return 0;
		});
		assert.strictEqual(failureUsageReason(failed(g.get(f))), "nested-commit");
		assert.strictEqual(g.current(s), 1);
		assert.strictEqual(g.revision(s), 0);
	});

	it("get from inside a compute is refused", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const inner = g.fact("inner", (read) => read(s));
		const reader = g.fact("reader", () => ok(g.get(inner)));
		assert.strictEqual(failureUsageReason(failed(g.get(reader))), "get-inside-compute");

		const other = FactGraph.make();
		const otherFact = other.fact("f", () => 1);
		const crossReader = g.fact("crossReader", () => ok(other.get(otherFact)));
		assert.strictEqual(failureUsageReason(failed(g.get(crossReader))), "get-inside-compute");
	});

	/** Runs `use` inside a compute that swallows what it throws: the fact must still fail with the usage reason. */
	const guardedInside = (use: (g: Facts.FactGraph, s: Facts.Source<number>) => unknown): string => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const f = g.fact("f", () => {
			try {
				use(g, s);
			} catch {
				// swallowed on purpose
			}
			return 0;
		});
		return failureUsageReason(failed(g.get(f)));
	};

	it("current is refused inside a compute and works outside one", () => {
		assert.strictEqual(
			guardedInside((g, s) => g.current(s)),
			"get-inside-compute",
		);
		const g = FactGraph.make();
		const s = g.source("s", 7);
		assert.strictEqual(g.current(s), 7);
	});

	it("revision is refused inside a compute and works outside one", () => {
		assert.strictEqual(
			guardedInside((g, s) => g.revision(s)),
			"get-inside-compute",
		);
		const g = FactGraph.make();
		const s = g.source("s", 7);
		assert.strictEqual(g.revision(s), 0);
	});

	it("family.keys is refused inside a compute and works outside one", () => {
		const g = FactGraph.make();
		const fam = g.family("fam", () => () => 1);
		fam.get("k");
		const f = g.fact("f", () => {
			try {
				fam.keys();
			} catch {
				// swallowed on purpose
			}
			return 0;
		});
		assert.strictEqual(failureUsageReason(failed(g.get(f))), "get-inside-compute");
		assert.deepStrictEqual(fam.keys(), ["k"]);
	});

	it("takeLog is refused inside a compute, so a running commit keeps its run log", () => {
		assert.strictEqual(
			guardedInside((g) => g.takeLog()),
			"get-inside-compute",
		);
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const f = g.fact("f", (read) => {
			const value = read(s);
			if (value > 1) {
				try {
					g.takeLog();
				} catch {
					// swallowed on purpose
				}
			}
			return value;
		});
		assert.strictEqual(ok(g.get(f)), 1);
		assert.deepStrictEqual(g.takeLog(), [{ name: "f", key: undefined }]);
		const result = g.commit([FactGraph.set(s, 2)]);
		assert.deepStrictEqual(result.recomputed, [{ name: "f", key: undefined }]);
		assert.strictEqual(failureUsageReason(failed(g.get(f))), "get-inside-compute");
	});

	it("dispose is refused inside a compute and inside a running commit", () => {
		assert.strictEqual(
			guardedInside((g) => g.dispose()),
			"nested-commit",
		);
		const g = FactGraph.make();
		let reason = "none";
		const s = g.source<number>("s", 1, {
			equals: () => {
				// A user callback that runs inside the commit.
				reason = usageReason(() => g.dispose());
				return false;
			},
		});
		g.commit([FactGraph.set(s, 2)]);
		assert.strictEqual(reason, "nested-commit");
		// Not disposed: the graph still answers.
		assert.strictEqual(g.current(s), 2);
	});

	it("a commit to another graph from inside a compute is refused", () => {
		const g1 = FactGraph.make();
		const g2 = FactGraph.make();
		const g2Source = g2.source("s", 0);
		const f = g1.fact("f", () => {
			g2.commit([FactGraph.set(g2Source, 1)]);
			return 0;
		});
		assert.strictEqual(failureUsageReason(failed(g1.get(f))), "nested-commit");
		assert.strictEqual(g2.current(g2Source), 0);
		assert.strictEqual(g2.revision(g2Source), 0);
	});

	it("family.get from inside another graph's compute is refused and creates nothing", () => {
		const g1 = FactGraph.make();
		const g2 = FactGraph.make();
		const fam = g2.family("fam", () => () => 1);
		const f = g1.fact("f", () => {
			fam.get("k");
			return 0;
		});
		assert.strictEqual(failureUsageReason(failed(g1.get(f))), "get-inside-compute");
		assert.deepStrictEqual(fam.keys(), []);
		assert.deepStrictEqual(g2.takeLog(), []);
		// Inside its own graph's compute the call stays allowed.
		const own = g2.fact("own", () => ok(g2.get(fam.get("k"))));
		assert.strictEqual(failureUsageReason(failed(g2.get(own))), "get-inside-compute");
		const reads = g2.fact("reads", (read) => read(fam.get("j")));
		assert.strictEqual(ok(g2.get(reads)), 1);
	});

	it("a handle from another graph is refused", () => {
		const g1 = FactGraph.make();
		const g2 = FactGraph.make();
		const g2Source = g2.source("s", 0);
		const g2Fact = g2.fact("f", (read) => read(g2Source));
		assert.strictEqual(
			usageReason(() => g1.get(g2Fact)),
			"foreign-node",
		);
		assert.strictEqual(
			usageReason(() => g1.current(g2Source)),
			"foreign-node",
		);
		assert.strictEqual(
			usageReason(() => g1.commit([FactGraph.set(g2Source, 1)])),
			"foreign-node",
		);
		const reader = g1.fact("reader", (read) => read(g2Fact));
		assert.strictEqual(failureUsageReason(failed(g1.get(reader))), "foreign-node");
		assert.strictEqual(g2.current(g2Source), 0);
	});

	it("every method throws after dispose", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const f = g.fact("f", (read) => read(s));
		const fam = g.family("fam", () => () => 1);
		g.dispose();
		const calls: ReadonlyArray<() => unknown> = [
			() => g.source("t", 1),
			() => g.fact("u", () => 1),
			() => g.family("v", () => () => 1),
			() => fam.get("k"),
			() => fam.remove("k"),
			() => fam.keys(),
			() => g.commit([]),
			() => g.get(f),
			() => g.current(s),
			() => g.revision(s),
			() => g.takeLog(),
			() => g.snapshot(),
		];
		for (const call of calls) {
			assert.strictEqual(usageReason(call), "disposed");
		}
		g.dispose();
	});

	it("a compute that throws leaves another graph usable", () => {
		const a = FactGraph.make();
		const bad = a.fact("bad", () => {
			throw new Error("boom");
		});
		failed(a.get(bad));
		assertGraphsIndependent(a);
	});

	it("a cycle leaves another graph usable", () => {
		const a = FactGraph.make();
		const x: Facts.Fact<number> = a.fact("x", (read) => read(y));
		const y: Facts.Fact<number> = a.fact("y", (read) => read(x));
		failed(a.get(x));
		assertGraphsIndependent(a);
	});

	it("a first read too deep for the stack is a RangeError failure, and every later call still works", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		let tail = g.fact("fact:0", (read) => read(s));
		for (let depth = 1; depth < 20_000; depth++) {
			const previous = tail;
			tail = g.fact(`fact:${depth}`, (read) => read(previous));
		}
		assert.instanceOf(failed(g.get(tail)).cause, RangeError);
		// The compute stack is shared by every graph: one left non-empty would refuse all of them.
		const other = FactGraph.make();
		const input = other.source("input", 1);
		assert.deepStrictEqual(other.commit([FactGraph.set(input, 2)]).changed, ["input"]);
		assert.deepStrictEqual(g.commit([FactGraph.set(s, 2)]).changed, ["s"]);
		other.dispose();
		g.dispose();
	});

	it("messages name the fact and the loop", () => {
		const g = FactGraph.make();
		const m: Facts.Family<number> = g.family("m", (key) => (read) => read(m.get(key === "a" ? "b" : "a")));
		const failure = failed(g.get(m.get("a")));
		assert.match(failure.message, /^the fact "m\[[ab]\]" failed$/);
		assert.include(failure.cause instanceof FactCycleError ? failure.cause.message : "", "m[a] -> m[b] -> m[a]");
		g.dispose();
	});
});
