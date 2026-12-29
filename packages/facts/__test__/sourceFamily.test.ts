import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import * as FactGraph from "../src/FactGraph.js";
import {
	failed,
	failureUsageReason,
	macrotask,
	ok,
	snapshotLabel,
	snapshotNodes,
	usageReason,
} from "./utils/factGraph.js";

/** A `docs` source family seeded with its key, and a `title` fact family reading the member of the same key. */
const setup = () => {
	const g = FactGraph.make();
	const docs = g.sourceFamily("docs", (key) => `title ${key}`);
	const title = g.family("title", (key) => (read) => read(docs.get(key)).toUpperCase());
	return { g, docs, title };
};

describe("FactGraph.sourceFamily", () => {
	it("get creates a member once and returns the same handle", () => {
		const { g, docs } = setup();
		const a = docs.get("a");
		assert.strictEqual(docs.get("a"), a);
		assert.notStrictEqual(docs.get("b"), a);
		assert.strictEqual(a.kind, "source");
		assert.strictEqual(a.name, "docs");
		assert.strictEqual(a.key, "a");
		assert.strictEqual(docs.name, "docs");
		assert.strictEqual(g.current(a), "title a");
		assert.strictEqual(g.revision(a), 0);
		g.dispose();
	});

	it("a member is committed with set and its revision moves", () => {
		const { g, docs } = setup();
		const a = docs.get("a");
		const result = g.commit([FactGraph.set(a, "edited")]);
		assert.deepStrictEqual(result.changed, ["docs[a]"]);
		assert.strictEqual(g.current(a), "edited");
		assert.strictEqual(g.revision(a), 1);
		g.dispose();
	});

	it("a fact family reading a member is released with it on remove", async () => {
		const { g, docs, title } = setup();
		// Members are created outside any compute: `title` only reads the ones that exist.
		docs.get("a");
		docs.get("b");
		assert.strictEqual(ok(g.get(title.get("a"))), "TITLE A");
		assert.strictEqual(ok(g.get(title.get("b"))), "TITLE B");
		assert.strictEqual(docs.remove("a"), true);
		await macrotask();
		assert.deepStrictEqual(docs.keys(), ["b"]);
		assert.deepStrictEqual(title.keys(), ["b"]);
		assert.deepStrictEqual(snapshotNodes(g.snapshot()).map(snapshotLabel), ["docs[b]", "title[b]"]);
		// The key is free again: a new member starts afresh at revision 0.
		const again = docs.get("a");
		assert.strictEqual(g.revision(again), 0);
		assert.strictEqual(docs.remove("missing"), false);
		g.dispose();
	});

	it("a member removed straight through removeSource leaves the family", () => {
		const { g, docs } = setup();
		const a = docs.get("a");
		g.removeSource(a);
		assert.deepStrictEqual(docs.keys(), []);
		assert.notStrictEqual(docs.get("a"), a);
		g.dispose();
	});

	it("get of an existing member inside a compute records a dependency", () => {
		const { g, docs } = setup();
		const a = docs.get("a");
		const shout = g.fact("shout", (read) => read(docs.get("a")).toUpperCase());
		assert.strictEqual(ok(g.get(shout)), "TITLE A");
		g.takeLog();
		const result = g.commit([FactGraph.set(a, "moved")]);
		assert.deepStrictEqual(result.recomputed, [{ name: "shout", key: undefined }]);
		assert.strictEqual(ok(g.get(shout)), "MOVED");
		g.dispose();
	});

	it("creating a member inside a compute is refused", () => {
		const { g, docs } = setup();
		docs.get("a");
		const make = g.fact("make", () => docs.get("new"));
		assert.strictEqual(failureUsageReason(failed(g.get(make))), "get-inside-compute");
		assert.deepStrictEqual(docs.keys(), ["a"]);
		g.dispose();
	});

	it("a member of another graph is refused inside this graph's compute", () => {
		const { g, docs } = setup();
		docs.get("a");
		const other = FactGraph.make();
		const peek = other.fact("peek", () => docs.get("a"));
		assert.strictEqual(failureUsageReason(failed(other.get(peek))), "get-inside-compute");
		other.dispose();
		g.dispose();
	});

	it("remove is refused while a plain fact reads the member", () => {
		const { g, docs } = setup();
		const a = docs.get("a");
		const plain = g.fact("plain", (read) => read(a));
		ok(g.get(plain));
		assert.strictEqual(
			usageReason(() => docs.remove("a")),
			"source-in-use",
		);
		assert.deepStrictEqual(docs.keys(), ["a"]);
		assert.strictEqual(docs.get("a"), a);
		assert.strictEqual(g.current(a), "title a");
		g.dispose();
	});

	it("remove and keys are refused inside a compute", () => {
		const { g, docs } = setup();
		docs.get("a");
		const keys = g.fact("keys", () => docs.keys());
		const remove = g.fact("remove", () => docs.remove("a"));
		assert.strictEqual(failureUsageReason(failed(g.get(keys))), "get-inside-compute");
		assert.strictEqual(failureUsageReason(failed(g.get(remove))), "nested-commit");
		assert.deepStrictEqual(docs.keys(), ["a"]);
		g.dispose();
	});

	it("peek answers an existing member and never creates one", () => {
		const seeds: Array<string> = [];
		const g = FactGraph.make();
		const docs = g.sourceFamily("docs", (key) => {
			seeds.push(key);
			return `title ${key}`;
		});
		assert.isTrue(Option.isNone(docs.peek("a")));
		// Nothing was created: no seed ran, no member is listed, no node is in the graph and the name is still free.
		assert.deepStrictEqual(seeds, []);
		assert.deepStrictEqual(docs.keys(), []);
		assert.deepStrictEqual(snapshotNodes(g.snapshot()), []);
		assert.strictEqual(g.source("docs[a]", "free").name, "docs[a]");
		g.dispose();

		const again = FactGraph.make();
		const family = again.sourceFamily("docs", (key) => `title ${key}`);
		assert.isTrue(Option.isNone(family.peek("a")));
		const a = family.get("a");
		assert.strictEqual(Option.getOrUndefined(family.peek("a")), a);
		assert.isTrue(Option.isNone(family.peek("b")));
		assert.deepStrictEqual(family.keys(), ["a"]);
		family.remove("a");
		assert.isTrue(Option.isNone(family.peek("a")));
		again.dispose();
	});

	it("peek is refused inside a compute, where it would record no dependency", () => {
		const { g, docs } = setup();
		docs.get("a");
		const peek = g.fact("peek", () => docs.peek("a"));
		assert.strictEqual(failureUsageReason(failed(g.get(peek))), "get-inside-compute");
		g.dispose();
	});

	it("keys lists members in creation order and drops removed ones", () => {
		const { g, docs } = setup();
		docs.get("b");
		docs.get("a");
		docs.get("c");
		assert.deepStrictEqual(docs.keys(), ["b", "a", "c"]);
		assert.strictEqual(docs.remove("a"), true);
		assert.deepStrictEqual(docs.keys(), ["b", "c"]);
		g.dispose();
	});

	it("a throwing initial leaves no member behind", () => {
		const g = FactGraph.make();
		const boom = new Error("boom");
		const docs = g.sourceFamily("docs", (key) => {
			if (key === "bad") throw boom;
			return key;
		});
		assert.throws(() => docs.get("bad"), "boom");
		assert.deepStrictEqual(docs.keys(), []);
		assert.strictEqual(docs.get("ok").key, "ok");
		g.dispose();
	});

	it("a family name is claimed once", () => {
		const { g } = setup();
		assert.strictEqual(
			usageReason(() => g.sourceFamily("docs", () => 1)),
			"duplicate-name",
		);
		g.dispose();
	});

	it("label writes a handle, a snapshot node and a recomputed entry as the graph writes them", () => {
		const g = FactGraph.make();
		const plain = g.source("config", 1);
		const docs = g.sourceFamily("docs", (key) => key);
		const titles = g.family("titles", (key) => (read) => read(docs.get(key)).toUpperCase());
		const member = docs.get("a.md");
		const title = titles.get("a.md");
		g.get(title);
		assert.deepStrictEqual([plain, member, title].map(FactGraph.label), ["config", "docs[a.md]", "titles[a.md]"]);
		const { changed, recomputed } = g.commit([FactGraph.set(member, "b")]);
		assert.deepStrictEqual(changed, [FactGraph.label(member)]);
		assert.deepStrictEqual(recomputed.map(FactGraph.label), [FactGraph.label(title)]);
		const nodes = Array.from(g.snapshot(), ([, node]) => FactGraph.label(node));
		assert.include(nodes, "titles[a.md]");
		g.dispose();
	});
});
