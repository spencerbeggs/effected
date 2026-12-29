import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import * as FactGraph from "../src/FactGraph.js";
import { failed, failureUsageReason, macrotask, ok, usageReason } from "./utils/factGraph.js";

describe("FactGraph watch", () => {
	it("tells a source that was written to a different value and no other, each once", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const b = g.source("b", 1);
		const watch = g.watch();
		g.commit([FactGraph.set(a, 2), FactGraph.set(a, 3), FactGraph.set(b, 1)]);
		// `b` was written to the value it held: it did not move.
		assert.deepStrictEqual(watch.take(), ["a"]);
		// A take clears what it told.
		assert.deepStrictEqual(watch.take(), []);
		g.dispose();
	});

	it("tells a fact at its first value, and after that only when its value is unequal to the one before", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const parity = g.fact("parity", (read) => read(a) % 2);
		const watch = g.watch();
		ok(g.get(parity));
		assert.deepStrictEqual(watch.take(), ["parity"]);
		// 1 -> 3 recomputes the fact to an equal value: the cutoff leaves its revision, and only the source is told.
		g.commit([FactGraph.set(a, 3)]);
		assert.deepStrictEqual(watch.take(), ["a"]);
		g.commit([FactGraph.set(a, 4)]);
		assert.deepStrictEqual(watch.take(), ["a", "parity"]);
		g.dispose();
	});

	it("tells nothing for a source's declaration: its revision is still 0", () => {
		const g = FactGraph.make();
		const watch = g.watch();
		const a = g.source("a", 1);
		assert.strictEqual(g.revision(a), 0);
		assert.deepStrictEqual(watch.take(), []);
		g.dispose();
	});

	it("tells ids in the order first noted, each once in a batch", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const b = g.source("b", 1);
		const watch = g.watch();
		g.commit([FactGraph.set(b, 2)]);
		g.commit([FactGraph.set(a, 2)]);
		g.commit([FactGraph.set(b, 3)]);
		assert.deepStrictEqual(watch.take(), ["b", "a"]);
		g.dispose();
	});

	it("names a fact family member by nodeId, and a source family member by its label", () => {
		const g = FactGraph.make();
		const texts = g.sourceFamily<string>("text", () => "");
		const lengths = g.family<number>("length", (key) => (read) => read(texts.get(key)).length);
		const watch = g.watch();
		const text = texts.get("a");
		const length = lengths.get("a");
		ok(g.get(length));
		assert.deepStrictEqual(watch.take(), ["length\0a"]);
		assert.strictEqual(FactGraph.nodeId(length), "length\0a");
		assert.strictEqual(FactGraph.nodeId(text), "text[a]");
		g.commit([FactGraph.set(text, "four")]);
		assert.deepStrictEqual(watch.take(), [FactGraph.nodeId(text), FactGraph.nodeId(length)]);
		g.dispose();
	});

	it("nodeId tells a family member from a plain fact whose name is the member's label", () => {
		const g = FactGraph.make();
		const lengths = g.family<number>("length", () => () => 1);
		const plain = g.fact("length[a]", () => 2);
		const member = lengths.get("a");
		assert.strictEqual(FactGraph.label(plain), FactGraph.label(member));
		assert.notStrictEqual(FactGraph.nodeId(plain), FactGraph.nodeId(member));
		// A snapshot node carries its kind, so it has the id of the handle.
		assert.strictEqual(FactGraph.nodeId({ kind: "fact", name: "length", key: "a" }), FactGraph.nodeId(member));
		g.dispose();
	});

	it("tells a family member that was released, and the same id again when it is built afresh", async () => {
		const g = FactGraph.make();
		const texts = g.sourceFamily<string>("text", () => "");
		const lengths = g.family<number>("length", (key) => (read) => read(texts.get(key)).length);
		texts.get("a");
		ok(g.get(lengths.get("a")));
		const watch = g.watch();
		assert.deepStrictEqual(watch.take(), []);
		assert.isTrue(lengths.remove("a"));
		assert.deepStrictEqual(watch.take(), ["length\0a"]);
		// A key the family does not hold releases nothing.
		assert.isFalse(lengths.remove("a"));
		assert.deepStrictEqual(watch.take(), []);
		await macrotask();
		// The member is built afresh for the key: a new node, the same id, and a move of its own.
		ok(g.get(lengths.get("a")));
		assert.deepStrictEqual(watch.take(), ["length\0a"]);
		g.dispose();
	});

	it("tells a source that was released with removeSource, and the members that left with it", async () => {
		const g = FactGraph.make();
		const texts = g.sourceFamily<string>("text", () => "");
		const lengths = g.family<number>("length", (key) => (read) => read(texts.get(key)).length);
		const text = texts.get("a");
		ok(g.get(lengths.get("a")));
		const watch = g.watch();
		g.removeSource(text);
		assert.deepStrictEqual(watch.take().toSorted(), ["length\0a", "text[a]"]);
		await macrotask();
		g.dispose();
	});

	it("tells a source family member released through its family, and nothing for a refused removal", () => {
		const g = FactGraph.make();
		const texts = g.sourceFamily<string>("text", () => "");
		const text = texts.get("a");
		const upper = g.fact("upper", (read) => read(text).toUpperCase());
		ok(g.get(upper));
		const watch = g.watch();
		watch.take();
		assert.strictEqual(
			usageReason(() => texts.remove("a")),
			"source-in-use",
		);
		assert.deepStrictEqual(watch.take(), []);
		texts.get("b");
		assert.isTrue(texts.remove("b"));
		assert.deepStrictEqual(watch.take(), ["text[b]"]);
		g.dispose();
	});

	it("does not tell a retired member that a kept handle brings back with an equal value", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const doubles = g.family<number>("double", () => (read) => read(a) * 2);
		const member = doubles.get("k");
		ok(g.get(member));
		doubles.remove("k");
		const watch = g.watch();
		assert.strictEqual(ok(g.get(member)), 2);
		assert.deepStrictEqual(watch.take(), []);
		g.dispose();
	});

	it("a closed watch is told nothing, and a second watch has its own list", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const first = g.watch();
		const second = g.watch();
		g.commit([FactGraph.set(a, 2)]);
		assert.deepStrictEqual(first.take(), ["a"]);
		first.close();
		first.close();
		g.commit([FactGraph.set(a, 3)]);
		assert.deepStrictEqual(first.take(), []);
		assert.deepStrictEqual(second.take(), ["a"]);
		g.dispose();
	});

	it("a watch sees only what moved after it was opened", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		g.commit([FactGraph.set(a, 2)]);
		assert.deepStrictEqual(g.watch().take(), []);
		g.dispose();
	});

	it("tells a fact whose outcome becomes a failure, and again when it recovers", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const strict = g.fact("strict", (read) => {
			const value = read(a);
			if (value < 0) throw new Error("negative");
			return 0;
		});
		ok(g.get(strict));
		const watch = g.watch();
		g.commit([FactGraph.set(a, -1)]);
		assert.deepStrictEqual(watch.take(), ["a", "strict"]);
		g.commit([FactGraph.set(a, 5)]);
		assert.deepStrictEqual(watch.take(), ["a", "strict"]);
		g.dispose();
	});

	it("refuses watch and take inside a compute function, and watch on a disposed graph", () => {
		const g = FactGraph.make();
		const outer = g.watch();
		const opens = g.fact("opens", () => g.watch());
		const takes = g.fact("takes", () => outer.take());
		assert.strictEqual(failureUsageReason(failed(g.get(opens))), "get-inside-compute");
		assert.strictEqual(failureUsageReason(failed(g.get(takes))), "get-inside-compute");
		g.dispose();
		assert.strictEqual(
			usageReason(() => g.watch()),
			"disposed",
		);
		// A watch that outlives its graph still gives what it held, then nothing.
		assert.deepStrictEqual(outer.take(), ["opens", "takes"]);
		assert.deepStrictEqual(outer.take(), []);
		outer.close();
	});
});

describe("FactGraph.label and nodeId with an optional key", () => {
	it("take a node whose key is absent, as a caller's own record may be", () => {
		const node: { readonly kind: "fact"; readonly name: string; readonly key?: string } = { kind: "fact", name: "n" };
		assert.strictEqual(FactGraph.label(node), "n");
		assert.strictEqual(FactGraph.nodeId(node), "n");
		assert.strictEqual(FactGraph.label({ name: "n", key: "k" }), "n[k]");
	});
});

describe("FactGraph getOrThrow and SourceFamily current", () => {
	it("getOrThrow gives a fact's value, and throws the FactError a failed fact holds", () => {
		const g = FactGraph.make();
		const a = g.source("a", 1);
		const strict = g.fact("strict", (read) => {
			if (read(a) < 0) throw new Error("negative");
			return read(a) * 2;
		});
		assert.strictEqual(g.getOrThrow(strict), 2);
		g.commit([FactGraph.set(a, -1)]);
		const held = failed(g.get(strict));
		try {
			g.getOrThrow(strict);
			assert.fail("expected a throw");
		} catch (error) {
			// The failure itself, not a wrapper: the one `get` answers.
			assert.strictEqual(error, held);
		}
		// A first read that fails has still logged its compute: a `finally` drains it.
		const late = g.fact("late", (read) => read(strict));
		g.takeLog();
		let drained: ReadonlyArray<{ readonly name: string }> = [];
		try {
			g.getOrThrow(late);
		} catch {
			// expected
		} finally {
			drained = g.takeLog();
		}
		assert.deepStrictEqual(
			drained.map((entry) => entry.name),
			["late"],
		);
		const inside = g.fact("inside", () => g.getOrThrow(strict));
		assert.strictEqual(failureUsageReason(failed(g.get(inside))), "get-inside-compute");
		g.dispose();
	});

	it("a source family's current gives the held member's value, and none for a key it does not hold", () => {
		const g = FactGraph.make();
		let made = 0;
		const texts = g.sourceFamily<string>("text", (key) => {
			made++;
			return `initial ${key}`;
		});
		assert.deepStrictEqual(texts.current("a"), Option.none());
		// A miss creates nothing and does not call `initial`.
		assert.strictEqual(made, 0);
		assert.deepStrictEqual(texts.keys(), []);
		const a = texts.get("a");
		assert.deepStrictEqual(texts.current("a"), Option.some("initial a"));
		g.commit([FactGraph.set(a, "next")]);
		assert.deepStrictEqual(texts.current("a"), Option.some("next"));
		texts.remove("a");
		assert.deepStrictEqual(texts.current("a"), Option.none());
		const inside = g.fact("inside", () => texts.current("a"));
		assert.strictEqual(failureUsageReason(failed(g.get(inside))), "get-inside-compute");
		g.dispose();
	});
});
