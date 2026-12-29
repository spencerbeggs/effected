import { assert, describe, it } from "@effect/vitest";
import { Graph } from "effect";
import type * as Facts from "../src/FactGraph.js";
import * as FactGraph from "../src/FactGraph.js";
import { FactGraphUsageError } from "../src/FactGraph.js";
import {
	failed,
	failureUsageReason,
	macrotask,
	ok,
	snapshotEdges,
	snapshotLabel,
	snapshotNodes,
	usageReason,
} from "./utils/factGraph.js";

const labels = (g: Facts.FactGraph): ReadonlyArray<string> => snapshotNodes(g.snapshot()).map(snapshotLabel);

/**
 * A text source per key, a `title` family projecting each text, and a `shout` family reading `title`: two levels of
 * members under one source.
 */
const setup = () => {
	const g = FactGraph.make();
	const texts = new Map<string, Facts.Source<string>>();
	const text = (key: string): Facts.Source<string> => {
		const held = texts.get(key);
		if (held === undefined) throw new Error(`no source for ${key}`);
		return held;
	};
	for (const key of ["a", "b"]) texts.set(key, g.source(`text:${key}`, `title ${key}`));
	const title = g.family("title", (key) => (read) => read(text(key)).toUpperCase());
	const shout = g.family("shout", (key) => {
		const inner = title.get(key);
		return (read) => `${read(inner)}!`;
	});
	return { g, text, title, shout };
};

describe("FactGraph.removeSource", () => {
	it("removeSource drops the node and its dependents from the snapshot", async () => {
		const { g, text, title, shout } = setup();
		ok(g.get(shout.get("a")));
		ok(g.get(shout.get("b")));
		assert.deepStrictEqual(labels(g), ["shout[a]", "shout[b]", "text:a", "text:b", "title[a]", "title[b]"]);

		g.removeSource(text("a"));
		await macrotask();

		// The source and both levels of members under it are gone; the other key's chain is untouched, edges included.
		assert.deepStrictEqual(labels(g), ["shout[b]", "text:b", "title[b]"]);
		assert.deepStrictEqual(snapshotEdges(g.snapshot()), ["text:b -> title[b]", "title[b] -> shout[b]"]);
		assert.strictEqual(Graph.nodeCount(g.snapshot()), 3);
		// The families forget the members, so their keys are not listed and a key can be built afresh.
		assert.deepStrictEqual(title.keys(), ["b"]);
		assert.deepStrictEqual(shout.keys(), ["b"]);
		// The survivors still compute: a change to the other key reaches its chain.
		g.takeLog();
		assert.deepStrictEqual(g.commit([FactGraph.set(text("b"), "edited")]).recomputed, [
			{ name: "title", key: "b" },
			{ name: "shout", key: "b" },
		]);
		assert.strictEqual(ok(g.get(shout.get("b"))), "EDITED!");
		g.dispose();
	});

	it("a removed source's name is free again, and the new source starts at revision 0", async () => {
		const { g, text } = setup();
		g.commit([FactGraph.set(text("a"), "moved")]);
		assert.strictEqual(g.revision(text("a")), 1);
		g.removeSource(text("a"));
		await macrotask();
		const again = g.source("text:a", "fresh");
		assert.strictEqual(g.current(again), "fresh");
		assert.strictEqual(g.revision(again), 0);
		assert.deepStrictEqual(labels(g), ["text:a", "text:b"]);
		g.dispose();
	});

	it("reading a removed source is a defect that names the source", async () => {
		const { g, text } = setup();
		const gone = text("a");
		g.removeSource(gone);
		await macrotask();
		const reads: Array<[string, () => unknown]> = [
			["current", () => g.current(gone)],
			["revision", () => g.revision(gone)],
			["commit", () => g.commit([FactGraph.set(gone, "x")])],
			["removeSource", () => g.removeSource(gone)],
		];
		for (const [call, run] of reads) {
			try {
				run();
			} catch (error) {
				if (!(error instanceof FactGraphUsageError)) throw error;
				assert.strictEqual(error.reason, "removed", call);
				assert.include(error.message, "text:a", call);
				continue;
			}
			assert.fail(`${call} of a removed source did not throw`);
		}
		// A fact that reads it is failed with the same defect, and says which source.
		const reader = g.fact("reader", (read) => read(gone));
		const failure = failed(g.get(reader));
		assert.strictEqual(failureUsageReason(failure), "removed");
		assert.include(String(failure.cause instanceof Error ? failure.cause.message : failure.cause), "text:a");
		g.dispose();
	});

	it("a member released with its source is a defect to read too", async () => {
		const { g, text, title } = setup();
		const member = title.get("a");
		ok(g.get(member));
		g.removeSource(text("a"));
		assert.strictEqual(
			usageReason(() => g.get(member)),
			"removed",
		);
		// The key builds a new member, which reads a source that is gone: that one is failed, never silent.
		assert.strictEqual(failureUsageReason(failed(g.get(title.get("a")))), "removed");
		g.dispose();
	});

	it("a fact that also reads another node is refused, and nothing is removed", async () => {
		const { g, text, title } = setup();
		const both = g.family("both", (key) => {
			const inner = title.get(key);
			return (read) => `${read(inner)}/${read(text("b"))}`;
		});
		ok(g.get(both.get("a")));
		const before = labels(g);
		assert.strictEqual(
			usageReason(() => g.removeSource(text("a"))),
			"source-in-use",
		);
		await macrotask();
		assert.deepStrictEqual(labels(g), before);
		// Control: nothing was marked removed, so the source still reads and commits.
		assert.strictEqual(g.current(text("a")), "title a");
		g.commit([FactGraph.set(text("a"), "again")]);
		assert.strictEqual(ok(g.get(both.get("a"))), "AGAIN/title b");
		g.dispose();
	});

	it("a member that left its family is no reader to wait for: its source can be removed at once", async () => {
		const { g, text, title } = setup();
		const both = g.family("both", (key) => {
			const inner = title.get(key);
			return (read) => `${read(inner)}/${read(text("b"))}`;
		});
		ok(g.get(both.get("a")));
		// Control: while the member is in its family the source is refused (the test above), and it still is.
		assert.strictEqual(
			usageReason(() => g.removeSource(text("a"))),
			"source-in-use",
		);
		assert.strictEqual(both.remove("a"), true);
		// No scheduler turn in between: the registry still holds the member's node, reading both sources.
		g.removeSource(text("a"));
		await macrotask();
		assert.deepStrictEqual(labels(g), ["text:b"]);
		assert.deepStrictEqual(both.keys(), []);
		assert.deepStrictEqual(title.keys(), []);
		g.dispose();
	});

	it("a live fact that reads a member that left its family still keeps the source in use", async () => {
		const { g, text, title } = setup();
		const both = g.family("both", (key) => {
			const inner = title.get(key);
			return (read) => `${read(inner)}/${read(text("b"))}`;
		});
		const dropped = both.get("a");
		// A plain fact keeps reading the member after it left its family: nothing could invalidate it once the source went.
		const live = g.fact("live", (read) => read(dropped));
		assert.strictEqual(ok(g.get(live)), "TITLE A/title b");
		assert.strictEqual(both.remove("a"), true);
		assert.strictEqual(
			usageReason(() => g.removeSource(text("a"))),
			"source-in-use",
		);
		await macrotask();
		// Nothing was removed: the source still reads and commits, and the live fact follows it.
		assert.strictEqual(g.current(text("a")), "title a");
		g.commit([FactGraph.set(text("a"), "again")]);
		assert.strictEqual(ok(g.get(live)), "AGAIN/title b");
		g.dispose();
	});

	it("a plain fact that reads the source is refused: only a family member can be released", async () => {
		const { g, text } = setup();
		const plain = g.fact("plain", (read) => read(text("a")));
		ok(g.get(plain));
		assert.strictEqual(
			usageReason(() => g.removeSource(text("a"))),
			"source-in-use",
		);
		await macrotask();
		assert.deepStrictEqual(labels(g), ["plain", "text:a", "text:b"]);
		g.dispose();
	});

	it("a source nothing reads is released alone", async () => {
		const { g, text } = setup();
		g.removeSource(text("b"));
		await macrotask();
		assert.deepStrictEqual(labels(g), ["text:a"]);
		g.dispose();
	});

	it("a member already removed by its family is released with the source all the same", async () => {
		const { g, text, title, shout } = setup();
		ok(g.get(shout.get("a")));
		assert.isTrue(shout.remove("a"));
		g.removeSource(text("a"));
		await macrotask();
		assert.deepStrictEqual(labels(g), ["text:b"]);
		// The family builds the key afresh over the new source of the same name.
		const fresh = g.source("text:a", "again");
		assert.strictEqual(fresh.name, "text:a");
		assert.deepStrictEqual(title.keys(), []);
		g.dispose();
	});

	it("removeSource from inside a compute is refused", () => {
		const { g, text } = setup();
		const inside = g.fact("inside", () => g.removeSource(text("a")));
		assert.strictEqual(failureUsageReason(failed(g.get(inside))), "nested-commit");
		// Control: the refusal removed nothing.
		assert.strictEqual(g.current(text("a")), "title a");
		g.dispose();
	});
});
