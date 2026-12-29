import { assert, describe, it } from "@effect/vitest";
import { Option } from "effect";
import { FactCycleError } from "../src/FactError.js";
import type * as Facts from "../src/FactGraph.js";
import * as FactGraph from "../src/FactGraph.js";
import { failed, failureUsageReason, macrotask, ok, usageReason } from "./utils/factGraph.js";

const KEYS = ["a", "b", "c"] as const;

/**
 * A text source per key, a `parse` family projecting each text to its title, an `ids` source naming the keys a reader
 * looks at, and `all`, which reads every id's parse (so it reaches members through `docs.get` inside its compute).
 */
const setup = () => {
	const g = FactGraph.make();
	const texts = new Map(KEYS.map((key) => [key, g.source(`text:${key}`, `title ${key}\nbody`)]));
	const text = (key: string): Facts.Source<string> => {
		const found = texts.get(key as (typeof KEYS)[number]);
		if (found === undefined) throw new Error(`no text source for ${key}`);
		return found;
	};
	const docs = g.family("parse", (key) => (read) => ({ title: read(text(key)).split("\n")[0] }));
	const ids = g.source<ReadonlyArray<string>>("ids", ["a", "b"]);
	const all = g.fact("all", (read) => read(ids).map((id) => read(docs.get(id)).title));
	const setText = (key: string, value: string) => FactGraph.set(text(key), value);
	return { g, text, setText, docs, ids, all };
};

describe("FactGraph families", () => {
	it("one fact per key, the same handle each time", () => {
		const { g, docs } = setup();
		const a = docs.get("a");
		assert.strictEqual(docs.get("a"), a);
		assert.notStrictEqual(docs.get("b"), a);
		assert.strictEqual(a.name, "parse");
		assert.strictEqual(a.key, "a");
		assert.strictEqual(docs.name, "parse");
		assert.deepStrictEqual(docs.keys(), ["a", "b"]);
		assert.deepStrictEqual(ok(g.get(a)), { title: "title a" });
	});

	it("peek answers an existing member and never creates one", () => {
		const { g, docs } = setup();
		assert.isTrue(Option.isNone(docs.peek("a")));
		assert.deepStrictEqual(docs.keys(), []);
		assert.deepStrictEqual(g.takeLog(), []);
		const a = docs.get("a");
		assert.strictEqual(Option.getOrUndefined(docs.peek("a")), a);
		assert.isTrue(Option.isNone(docs.peek("b")));
		assert.deepStrictEqual(docs.keys(), ["a"]);
		assert.strictEqual(docs.remove("a"), true);
		assert.isTrue(Option.isNone(docs.peek("a")));
		g.dispose();
	});

	it("peek is refused inside a compute, where it would record no dependency", () => {
		const { g, docs } = setup();
		docs.get("a");
		const peek = g.fact("peek", () => docs.peek("a"));
		assert.strictEqual(failureUsageReason(failed(g.get(peek))), "get-inside-compute");
		g.dispose();
	});

	it("a commit before the next turn does not compute a removed member, which would make the members it gets", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const inner = g.family("inner", () => (read) => read(s));
		const outer = g.family("outer", (key) => (read) => read(inner.get(key)) + read(s));
		outer.get("a");
		assert.deepStrictEqual(inner.keys(), ["a"]);
		outer.remove("a");
		inner.remove("a");
		assert.deepStrictEqual(g.commit([FactGraph.set(s, 2)]).recomputed, []);
		assert.deepStrictEqual([outer.keys(), inner.keys()], [[], []]);
		g.dispose();
	});

	it("a fact that starts reading a removed member through its old handle follows its inputs", async () => {
		for (const turn of [false, true]) {
			const g = FactGraph.make();
			const s = g.source("s", 1);
			const members = g.family("m", () => (read) => read(s) * 10);
			const old = members.get("a");
			members.remove("a");
			if (turn) await macrotask();
			const reader = g.fact("reader", (read) => read(old));
			assert.strictEqual(ok(g.get(reader)), 10);
			g.commit([FactGraph.set(s, 2)]);
			assert.strictEqual(ok(g.get(reader)), 20);
			assert.deepStrictEqual(members.keys(), []);
			g.dispose();
		}
	});

	it("a direct get of a removed member's old handle is never stale", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const members = g.family("m", () => (read) => read(s) * 10);
		const old = members.get("a");
		members.remove("a");
		g.commit([FactGraph.set(s, 2)]);
		assert.strictEqual(ok(g.get(old)), 20);
		g.dispose();
	});

	it("a build callback that gets its own key leaves one member, which remove lets go", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		let nested = false;
		const members: Facts.Family<number> = g.family("m", (key) => {
			if (!nested) {
				nested = true;
				members.get(key);
			}
			return (read) => read(s);
		});
		const member = members.get("a");
		assert.strictEqual(members.get("a"), member);
		assert.deepStrictEqual(g.commit([FactGraph.set(s, 2)]).recomputed, [{ name: "m", key: "a" }]);
		assert.isTrue(members.remove("a"));
		assert.deepStrictEqual(members.keys(), []);
		g.dispose();
	});

	it("a build callback that throws becomes the member's failure", () => {
		const g = FactGraph.make();
		const boom = new Error("boom");
		const members = g.family("m", (key) => {
			if (key === "bad") throw boom;
			return () => 1;
		});
		const bad = members.get("bad");
		const failure = failed(g.get(bad));
		assert.strictEqual(failure.fact, "m");
		assert.strictEqual(failure.key, "bad");
		assert.strictEqual(failure.cause, boom);
		assert.strictEqual(ok(g.get(members.get("ok"))), 1);
		assert.strictEqual(members.get("bad"), bad);
		assert.deepStrictEqual(members.keys(), ["bad", "ok"]);
		g.dispose();
	});

	it("a member whose build threw stays failed until it is removed, and builds afresh after", () => {
		const g = FactGraph.make();
		let builds = 0;
		let healthy = false;
		const members = g.family("m", () => {
			builds += 1;
			if (!healthy) throw new Error("not yet");
			return () => 1;
		});
		const first = members.get("k");
		assert.instanceOf(failed(g.get(first)).cause, Error);
		// The cause is gone, but the member is cached failed: `build` is not called again.
		healthy = true;
		assert.strictEqual(members.get("k"), first);
		failed(g.get(first));
		assert.strictEqual(builds, 1);
		// Removed, the key builds afresh.
		assert.isTrue(members.remove("k"));
		assert.strictEqual(ok(g.get(members.get("k"))), 1);
		assert.strictEqual(builds, 2);
		g.dispose();
	});

	it("the run log names the key", () => {
		const { g, docs, setText } = setup();
		const a = docs.get("a");
		ok(g.get(a));
		g.takeLog();
		const result = g.commit([setText("a", "title a\nedited")]);
		assert.deepStrictEqual(result.recomputed, [{ name: "parse", key: "a" }]);
	});

	it("early cutoff holds through a family member", () => {
		const { g, all, setText } = setup();
		assert.deepStrictEqual(ok(g.get(all)), ["title a", "title b"]);
		g.takeLog();
		const body = g.commit([setText("a", "title a\nedited body")]);
		assert.deepStrictEqual(body.recomputed, [{ name: "parse", key: "a" }]);
		assert.deepStrictEqual(ok(g.get(all)), ["title a", "title b"]);
		assert.deepStrictEqual(g.takeLog(), []);
		const title = g.commit([setText("a", "new title\nedited body")]);
		assert.deepStrictEqual(title.recomputed, [
			{ name: "parse", key: "a" },
			{ name: "all", key: undefined },
		]);
		assert.deepStrictEqual(ok(g.get(all)), ["new title", "title b"]);
	});

	it("a member nobody reads and nobody removed is still kept up to date", async () => {
		const { g, all, ids, setText } = setup();
		ok(g.get(all));
		g.commit([FactGraph.set(ids, ["a"])]);
		await macrotask();
		g.takeLog();
		assert.deepStrictEqual(g.commit([setText("b", "title b\nedited")]).recomputed, [{ name: "parse", key: "b" }]);
	});

	it("a member survives a scheduler turn while it is not removed", async () => {
		const { g, docs } = setup();
		const a = docs.get("a");
		assert.deepStrictEqual(ok(g.get(a)), { title: "title a" });
		await macrotask();
		assert.deepStrictEqual(ok(g.get(a)), { title: "title a" });
		assert.deepStrictEqual(g.takeLog(), [{ name: "parse", key: "a" }]);
	});

	it("a removed member never recomputes again", async () => {
		const { g, docs, all, ids, setText } = setup();
		ok(g.get(all));
		g.commit([FactGraph.set(ids, ["a"])]);
		assert.strictEqual(docs.remove("b"), true);
		await macrotask();
		g.takeLog();
		assert.deepStrictEqual(g.commit([setText("b", "title b\nedited")]).recomputed, []);
		assert.deepStrictEqual(docs.keys(), ["a"]);
	});

	it("removal works in either order", async () => {
		const { g, docs, all, ids, setText } = setup();
		ok(g.get(all));
		assert.strictEqual(docs.remove("b"), true);
		await macrotask();
		g.commit([FactGraph.set(ids, ["a"])]);
		await macrotask();
		g.takeLog();
		assert.deepStrictEqual(g.commit([setText("b", "title b\nedited")]).recomputed, []);
	});

	it("after remove, get(key) makes a new fact", () => {
		const { docs } = setup();
		const first = docs.get("a");
		assert.strictEqual(docs.remove("a"), true);
		assert.strictEqual(docs.remove("a"), false);
		assert.deepStrictEqual(docs.keys(), []);
		const second = docs.get("a");
		assert.notStrictEqual(second, first);
		assert.deepStrictEqual(docs.keys(), ["a"]);
	});

	it("a fact that still reads a removed member gets a correct value", async () => {
		const { g, docs, setText } = setup();
		const old = docs.get("a");
		const reader = g.fact("reader", (read) => read(old).title);
		assert.strictEqual(ok(g.get(reader)), "title a");
		assert.strictEqual(docs.remove("a"), true);
		await macrotask();
		g.commit([setText("a", "fresh\nbody")]);
		assert.strictEqual(ok(g.get(reader)), "fresh");
	});

	it("a fact that reaches a key nobody asked for before gets a correct value", () => {
		const { g, docs, ids, setText } = setup();
		const reader = g.fact("reader", (read) => read(ids).map((id) => read(docs.get(id)).title));
		g.commit([FactGraph.set(ids, ["c"])]);
		assert.deepStrictEqual(docs.keys(), []);
		assert.deepStrictEqual(ok(g.get(reader)), ["title c"]);
		assert.deepStrictEqual(docs.keys(), ["c"]);
		g.takeLog();
		g.commit([setText("c", "moved\nbody")]);
		assert.deepStrictEqual(ok(g.get(reader)), ["moved"]);
	});

	it("a member created during a commit is computed correctly", () => {
		const { g, docs, ids, all, setText } = setup();
		ok(g.get(all));
		const result = g.commit([FactGraph.set(ids, ["a", "b", "c"]), setText("c", "late\nbody")]);
		assert.deepStrictEqual(
			result.recomputed.map((entry) => entry.key),
			[undefined, "c"],
		);
		assert.deepStrictEqual(ok(g.get(all)), ["title a", "title b", "late"]);
		assert.deepStrictEqual(docs.keys(), ["a", "b", "c"]);
	});

	it("a member whose compute throws is a failure value that names its key", () => {
		const g = FactGraph.make();
		const docs = g.family("parse", (key) => () => {
			throw new Error(`bad ${key}`);
		});
		const failure = failed(g.get(docs.get("x")));
		assert.strictEqual(failure.fact, "parse");
		assert.strictEqual(failure.key, "x");
		assert.strictEqual((failure.cause as Error).message, "bad x");
		const reader = g.fact("reader", (read) => read(docs.get("y")));
		const dependent = failed(g.get(reader));
		assert.strictEqual(dependent.fact, "parse");
		assert.strictEqual(dependent.key, "y");
	});

	it("a member that catches the failure of a fact it read still fails with the root failure", () => {
		const g = FactGraph.make();
		const bad = g.fact("bad", () => {
			throw new Error("boom");
		});
		const docs = g.family("parse", () => (read) => {
			try {
				return read(bad);
			} catch {
				return 0;
			}
		});
		const failure = failed(g.get(docs.get("a")));
		assert.strictEqual(failure, failed(g.get(bad)));
		assert.strictEqual(failure.fact, "bad");
	});

	it("a member takes part in cycle detection", () => {
		const g = FactGraph.make();
		const docs: Facts.Family<number> = g.family("parse", () => (read) => read(back));
		const back: Facts.Fact<number> = g.fact("back", (read) => read(docs.get("a")));
		const failure = failed(g.get(docs.get("a")));
		if (!(failure.cause instanceof FactCycleError))
			return assert.fail(`expected a FactCycleError, got ${String(failure.cause)}`);
		assert.deepStrictEqual(failure.cause.path, ["parse[a]", "back", "parse[a]"]);
	});

	it("a member that reads itself fails with a cycle", () => {
		const g = FactGraph.make();
		const docs: Facts.Family<number> = g.family("parse", (key) => (read) => read(docs.get(key)));
		assert.instanceOf(failed(g.get(docs.get("a"))).cause, FactCycleError);
	});

	it("remove from inside a compute is refused and becomes that fact's failure", () => {
		const { g, docs } = setup();
		docs.get("a");
		const reader = g.fact("reader", () => docs.remove("a"));
		assert.strictEqual(failureUsageReason(failed(g.get(reader))), "nested-commit");
		assert.deepStrictEqual(docs.keys(), ["a"]);
	});

	it("a family name shares the one namespace of sources and facts", () => {
		const g = FactGraph.make();
		g.source("s", 1);
		g.fact("f", () => 1);
		g.family("fam", () => () => 1);
		assert.strictEqual(
			usageReason(() => g.family("s", () => () => 1)),
			"duplicate-name",
		);
		assert.strictEqual(
			usageReason(() => g.family("f", () => () => 1)),
			"duplicate-name",
		);
		assert.strictEqual(
			usageReason(() => g.family("fam", () => () => 1)),
			"duplicate-name",
		);
		assert.strictEqual(
			usageReason(() => g.source("fam", 1)),
			"duplicate-name",
		);
		assert.strictEqual(
			usageReason(() => g.fact("fam", () => 1)),
			"duplicate-name",
		);
	});

	it("a member's own equality replaces Equal.equals", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const docs = g.family("parse", () => (read) => ({ value: read(s) }), { equals: () => true });
		const dependent = g.fact("dependent", (read) => read(docs.get("a")).value);
		assert.strictEqual(ok(g.get(dependent)), 1);
		g.takeLog();
		const result = g.commit([FactGraph.set(s, 2)]);
		assert.deepStrictEqual(result.recomputed, [{ name: "parse", key: "a" }]);
		assert.strictEqual(ok(g.get(dependent)), 1);
	});
});
