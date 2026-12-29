import { assert, describe, it } from "@effect/vitest";
import { Graph } from "effect";
import { Atom, AtomRegistry } from "effect/reactivity";
import type { SnapshotNode } from "../src/FactGraph.js";
import * as FactGraph from "../src/FactGraph.js";
import { buildSnapshot } from "../src/internal/snapshot.js";
import { failed, macrotask, ok, snapshotEdges, snapshotLabel, snapshotNodes } from "./utils/factGraph.js";

const labels = (graph: Graph.Graph<SnapshotNode, "feeds">): ReadonlyArray<string> =>
	snapshotNodes(graph).map(snapshotLabel);

/** s1 and s2 are sources; f1 reads s1; f2 reads f1 and s2. */
const diamond = () => {
	const g = FactGraph.make();
	const s1 = g.source("s1", 1);
	const s2 = g.source("s2", 10);
	const f1 = g.fact("f1", (read) => read(s1) + 1);
	const f2 = g.fact("f2", (read) => read(f1) + read(s2));
	return { g, s1, s2, f1, f2 };
};

describe("FactGraph snapshot", () => {
	it("lists every live node and each read as an edge", () => {
		const { g, f2 } = diamond();
		ok(g.get(f2));
		const snapshot = g.snapshot();
		assert.strictEqual(Graph.nodeCount(snapshot), 4);
		assert.strictEqual(Graph.edgeCount(snapshot), 3);
		assert.strictEqual(Graph.isAcyclic(snapshot), true);
		assert.deepStrictEqual(snapshotNodes(snapshot), [
			// One clock numbers every move: `f1` finishes computing before the `f2` that reads it.
			{ kind: "fact", name: "f1", key: undefined, revision: 1 },
			{ kind: "fact", name: "f2", key: undefined, revision: 2 },
			{ kind: "source", name: "s1", key: undefined, revision: 0 },
			{ kind: "source", name: "s2", key: undefined, revision: 0 },
		]);
		assert.deepStrictEqual(snapshotEdges(snapshot), ["f1 -> f2", "s1 -> f1", "s2 -> f2"]);
	});

	it("a source's revision is current", () => {
		const { g, s1, f2 } = diamond();
		ok(g.get(f2));
		g.commit([FactGraph.set(s1, 5)]);
		const revisions = snapshotNodes(g.snapshot()).map((node) => [node.name, node.revision]);
		assert.deepStrictEqual(revisions, [
			["f1", 4],
			["f2", 5],
			["s1", 3],
			["s2", 0],
		]);
	});

	it("a fact never computed is absent, and a declared source is present", () => {
		const { g, f1 } = diamond();
		assert.deepStrictEqual(labels(g.snapshot()), ["s1", "s2"]);
		assert.strictEqual(Graph.edgeCount(g.snapshot()), 0);
		ok(g.get(f1));
		assert.deepStrictEqual(labels(g.snapshot()), ["f1", "s1", "s2"]);
		assert.deepStrictEqual(snapshotEdges(g.snapshot()), ["s1 -> f1"]);
	});

	it("a removed family member leaves the snapshot", async () => {
		const g = FactGraph.make();
		const text = g.source("text", "a");
		const docs = g.family("parse", (key) => (read) => `${key}:${read(text)}`);
		docs.get("a");
		docs.get("b");
		assert.deepStrictEqual(labels(g.snapshot()), ["parse[a]", "parse[b]", "text"]);
		assert.deepStrictEqual(snapshotEdges(g.snapshot()), ["text -> parse[a]", "text -> parse[b]"]);
		const member = snapshotNodes(g.snapshot())[0];
		assert.deepStrictEqual(member, { kind: "fact", name: "parse", key: "a", revision: 1 });
		assert.strictEqual(docs.remove("b"), true);
		await macrotask();
		assert.deepStrictEqual(labels(g.snapshot()), ["parse[a]", "text"]);
		assert.deepStrictEqual(snapshotEdges(g.snapshot()), ["text -> parse[a]"]);
	});

	it("an edge the fact no longer reads is gone", () => {
		const g = FactGraph.make();
		const flag = g.source("flag", true);
		const a = g.source("a", 1);
		const b = g.source("b", 10);
		const f = g.fact("f", (read) => (read(flag) ? read(a) : read(b)));
		ok(g.get(f));
		assert.deepStrictEqual(snapshotEdges(g.snapshot()), ["a -> f", "flag -> f"]);
		g.commit([FactGraph.set(flag, false)]);
		assert.strictEqual(ok(g.get(f)), 10);
		assert.deepStrictEqual(snapshotEdges(g.snapshot()), ["b -> f", "flag -> f"]);
		assert.deepStrictEqual(labels(g.snapshot()), ["a", "b", "f", "flag"]);
	});

	it("a failed fact is a live node with the edges of what it read before it failed", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const other = g.source("other", 2);
		const bad = g.fact("bad", (read) => {
			if (read(s) > 0) throw new Error("boom");
			return read(other);
		});
		const dependent = g.fact("dependent", (read) => read(bad));
		failed(g.get(dependent));
		const snapshot = g.snapshot();
		assert.deepStrictEqual(labels(snapshot), ["bad", "dependent", "other", "s"]);
		assert.deepStrictEqual(snapshotEdges(snapshot), ["bad -> dependent", "s -> bad"]);
	});

	it("renders as Mermaid", () => {
		const { g, f2 } = diamond();
		ok(g.get(f2));
		const text = Graph.toMermaid(g.snapshot(), { nodeLabel: (node) => snapshotLabel(node) });
		assert.isTrue(text.startsWith("flowchart"));
		const lines = text.split("\n");
		for (const name of ["s1", "s2", "f1", "f2"]) {
			assert.isTrue(
				lines.some((line) => line.includes(`"${name}"`)),
				`no line for ${name}`,
			);
		}
		// One `-->` line per edge of the diamond: `Graph.toMermaid` renders an edge as `0 -->|"feeds"| 1`.
		assert.strictEqual(lines.filter((line) => line.includes("-->")).length, 3);
	});

	it("is a snapshot: a later commit does not change the graph already taken", () => {
		const { g, s1, f2 } = diamond();
		ok(g.get(f2));
		const before = g.snapshot();
		g.commit([FactGraph.set(s1, 5)]);
		assert.strictEqual(snapshotNodes(before).find((node) => node.name === "s1")?.revision, 0);
		// `f1` and `f2` took revisions 1 and 2 when they first computed.
		assert.strictEqual(snapshotNodes(g.snapshot()).find((node) => node.name === "s1")?.revision, 3);
	});

	it("may be taken inside a compute and during a commit", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const peek = g.fact("peek", (read) => {
			read(s);
			return labels(g.snapshot());
		});
		const names = ok(g.get(peek));
		assert.isTrue(names.includes("s"));
		g.takeLog();
		const result = g.commit([FactGraph.set(s, 2)]);
		assert.deepStrictEqual(result.recomputed, [{ name: "peek", key: undefined }]);
		assert.isTrue(ok(g.get(peek)).includes("peek"));
	});

	it("two graphs have two snapshots", () => {
		const one = FactGraph.make();
		one.source("only-one", 1);
		const two = FactGraph.make();
		two.source("only-two", 1);
		assert.deepStrictEqual(labels(one.snapshot()), ["only-one"]);
		assert.deepStrictEqual(labels(two.snapshot()), ["only-two"]);
	});

	it("leaves out a registry atom the lookup does not know, and an edge to it", () => {
		const registry = AtomRegistry.make();
		const known = Atom.keepAlive(Atom.readable(() => 1));
		const stranger = Atom.keepAlive(Atom.readable((get) => get(known) + 1));
		const knownBelow = Atom.keepAlive(Atom.readable((get) => get(stranger) + 1));
		registry.get(knownBelow);
		const data = new Map<object, SnapshotNode>([
			[known, { kind: "source", name: "known", key: undefined, revision: 0 }],
			[knownBelow, { kind: "fact", name: "below", key: undefined, revision: 1 }],
		]);
		const snapshot = buildSnapshot(registry.getNodes().values(), (atom) => data.get(atom));
		assert.deepStrictEqual(labels(snapshot), ["below", "known"]);
		assert.strictEqual(Graph.edgeCount(snapshot), 0);
		registry.dispose();
	});
});
