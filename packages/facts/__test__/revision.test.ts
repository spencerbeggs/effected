import { assert, describe, it } from "@effect/vitest";
import * as FactGraph from "../src/FactGraph.js";
import { failed, failureUsageReason, macrotask, ok } from "./utils/factGraph.js";

describe("FactGraph fact revisions", () => {
	it("fact revision starts at 0 and is 1 after the first get", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const parity = g.fact("parity", (read) => read(a) % 2);
		assert.strictEqual(g.revision(parity), 0);
		ok(g.get(parity));
		assert.strictEqual(g.revision(parity), 1);
		// A second read of a memoized fact computes nothing.
		ok(g.get(parity));
		assert.strictEqual(g.revision(parity), 1);
		g.dispose();
	});

	it("a recompute that yields an equal value leaves the revision", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const parity = g.fact("parity", (read) => read(a) % 2);
		ok(g.get(parity));
		g.takeLog();
		const result = g.commit([FactGraph.set(a, 3)]);
		assert.deepStrictEqual(result.recomputed, [{ name: "parity", key: undefined }]);
		assert.strictEqual(g.revision(parity), 1);
		assert.strictEqual(ok(g.get(parity)), 1);
		g.dispose();
	});

	it("a recompute that yields a different value moves it forward", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const parity = g.fact("parity", (read) => read(a) % 2);
		ok(g.get(parity));
		const first = g.revision(parity);
		g.commit([FactGraph.set(a, 2)]);
		const second = g.revision(parity);
		assert.isAbove(second, first);
		g.commit([FactGraph.set(a, 3)]);
		assert.isAbove(g.revision(parity), second);
		g.dispose();
	});

	it("honours the fact's own equality", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const words = g.fact("words", (read) => ({ count: read(a) }), { equals: (x, y) => x.count === y.count });
		ok(g.get(words));
		const first = g.revision(words);
		g.commit([FactGraph.set(a, 1)]);
		assert.strictEqual(g.revision(words), first);
		g.commit([FactGraph.set(a, 2)]);
		assert.isAbove(g.revision(words), first);
		g.dispose();
	});

	it("a failing compute after a success moves it; the same failure again does not", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const gate = g.source("gate", 0);
		const bad = g.fact("bad", (read) => {
			if (read(a) > 1) throw new Error("boom");
			return read(a);
		});
		// Reads `gate` first, then `bad`: a change to `gate` recomputes it and it fails with the root failure it got.
		const dependent = g.fact("dependent", (read) => {
			read(gate);
			return read(bad);
		});
		ok(g.get(dependent));
		const goodBad = g.revision(bad);
		const goodDependent = g.revision(dependent);

		g.commit([FactGraph.set(a, 2)]);
		failed(g.get(dependent));
		const failedBad = g.revision(bad);
		const failedDependent = g.revision(dependent);
		assert.isAbove(failedBad, goodBad);
		assert.isAbove(failedDependent, goodDependent);

		// `bad` keeps its failure, so `dependent` recomputes into the very same failure object: no move.
		g.takeLog();
		const result = g.commit([FactGraph.set(gate, 1)]);
		assert.deepStrictEqual(result.recomputed, [{ name: "dependent", key: undefined }]);
		assert.strictEqual(g.revision(bad), failedBad);
		assert.strictEqual(g.revision(dependent), failedDependent);
		g.dispose();
	});

	it("revision of a fact is refused inside a compute", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const parity = g.fact("parity", (read) => read(a) % 2);
		// The refusal is thrown into the compute, and a usage error fails the fact even when its code catches it.
		const peek = g.fact("peek", () => g.revision(parity));
		assert.strictEqual(failureUsageReason(failed(g.get(peek))), "get-inside-compute");
		g.dispose();
	});

	it("a released source family member that comes back with a different value has a different revision", async () => {
		const g = FactGraph.make();
		const docs = g.sourceFamily<string>("docs", () => "");
		const parsed = g.family("parsed", (key) => (read) => read(docs.get(key)).toUpperCase());
		docs.get("a");
		g.commit([FactGraph.set(docs.get("a"), "one")]);
		assert.strictEqual(ok(g.get(parsed.get("a"))), "ONE");
		const firstSource = g.revision(docs.get("a"));
		const firstFact = g.revision(parsed.get("a"));
		docs.remove("a");
		await macrotask();
		g.commit([FactGraph.set(docs.get("a"), "two")]);
		assert.strictEqual(ok(g.get(parsed.get("a"))), "TWO");
		// Neither node may repeat a revision it held in an earlier lifetime.
		assert.notStrictEqual(g.revision(docs.get("a")), firstSource);
		assert.notStrictEqual(g.revision(parsed.get("a")), firstFact);
		g.dispose();
	});

	it("a revision is unique across the graph: two nodes never share one, and it still moves only on change", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const b = g.source("b", 1);
		const doubled = g.fact("doubled", (read) => read(a) * 2);
		ok(g.get(doubled));
		g.commit([FactGraph.set(a, 2), FactGraph.set(b, 2)]);
		const seen = new Set([g.revision(a), g.revision(b), g.revision(doubled)]);
		assert.strictEqual(seen.size, 3);
		const before = g.revision(doubled);
		// An equal write moves nothing.
		g.commit([FactGraph.set(a, 2)]);
		assert.strictEqual(g.revision(doubled), before);
		g.dispose();
	});
});
