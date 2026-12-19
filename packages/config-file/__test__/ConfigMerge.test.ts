import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { ConfigMerge } from "../src/ConfigMerge.js";
import { MergeStrategy } from "../src/MergeStrategy.js";

type Rec = Record<string, unknown>;

/** The merge an overlay load decodes: the documents, highest priority first. */
const mergeAll = (documents: ReadonlyArray<Rec>): Rec =>
	documents.reduceRight((merged, document) => ConfigMerge.deep(merged, document));

describe("ConfigMerge.deep", () => {
	it("merges nested plain objects, override winning on conflict", () => {
		const merged = ConfigMerge.deep<Rec>(
			{ server: { host: "localhost", port: 8080 }, name: "base" },
			{ server: { port: 9090 }, extra: true },
		);
		assert.deepStrictEqual(merged, { server: { port: 9090, host: "localhost" }, extra: true, name: "base" });
	});

	it("replaces arrays whole, never by index or concatenation", () => {
		assert.deepStrictEqual(ConfigMerge.deep<Rec>({ tags: ["a", "b", "c"] }, { tags: ["z"] }), { tags: ["z"] });
	});

	it("lets an own undefined on override win, and an omitted key inherit", () => {
		const merged = ConfigMerge.deep<Rec>({ a: 1, b: 2 }, { a: undefined });
		assert.isTrue(Object.hasOwn(merged, "a"));
		assert.isUndefined(merged.a);
		assert.strictEqual(merged.b, 2);
	});

	it("takes override whole when the pair cannot merge", () => {
		assert.deepStrictEqual(ConfigMerge.deep<unknown>({ a: 1 }, [1]), [1]);
		assert.strictEqual(ConfigMerge.deep<unknown>({ a: 1 }, "x"), "x");
		assert.deepStrictEqual(ConfigMerge.deep<Rec>({ a: { b: 1 } }, { a: 5 }), { a: 5 });
	});

	it("merges a null-prototype object with an ordinary one at the top level, on override's prototype", () => {
		const base: Rec = Object.assign(Object.create(null), { a: 1, nested: { x: 1 } });
		const merged = ConfigMerge.deep<Rec>(base, { b: 2, nested: { y: 2 } });
		assert.strictEqual(Object.getPrototypeOf(merged), Object.prototype);
		assert.deepStrictEqual({ ...merged }, { b: 2, nested: { y: 2, x: 1 }, a: 1 });

		const reversed = ConfigMerge.deep<Rec>({ a: 1 }, Object.assign(Object.create(null), { b: 2 }));
		assert.strictEqual(Object.getPrototypeOf(reversed), null);
		assert.strictEqual(reversed.a, 1);
	});

	it("merges a null-prototype object with an ordinary one at a nested level", () => {
		const merged = ConfigMerge.deep<Rec>({ s: Object.assign(Object.create(null), { a: 1 }) }, { s: { b: 2 } });
		assert.deepStrictEqual({ ...(merged.s as Rec) }, { b: 2, a: 1 });
	});

	it("keeps __proto__, constructor and prototype as own data properties, and pollutes nothing", () => {
		const hostileBase = JSON.parse('{"__proto__":{"polluted":"base"},"constructor":{"a":1},"keep":1}') as Rec;
		const hostileOverride = JSON.parse(
			'{"__proto__":{"polluted":"override"},"constructor":{"b":2},"prototype":2,"n":{"__proto__":{"polluted":"nested"}}}',
		) as Rec;
		// The payloads really are own keys, so the merge has something to keep or misuse.
		assert.isTrue(Object.hasOwn(hostileOverride, "__proto__"));
		const merged = ConfigMerge.deep<Rec>(hostileBase, hostileOverride);
		// The result's prototype is override's, never the `__proto__` payload.
		assert.strictEqual(Object.getPrototypeOf(merged), Object.prototype);
		const own = (key: string) => Object.getOwnPropertyDescriptor(merged, key);
		// Every name is an own, enumerable data property, not an accessor.
		for (const key of ["__proto__", "constructor", "prototype"]) {
			assert.isTrue(Object.hasOwn(merged, key), key);
			assert.isTrue(own(key)?.enumerable, key);
			assert.isTrue(Object.hasOwn(own(key) as object, "value"), key);
		}
		// Two plain objects merge under these names like under any other.
		assert.deepStrictEqual({ ...(own("__proto__")?.value as Rec) }, { polluted: "override" });
		assert.deepStrictEqual({ ...(own("constructor")?.value as Rec) }, { b: 2, a: 1 });
		assert.strictEqual(own("prototype")?.value, 2);
		// `n` is only on override, so it is taken whole: its own `__proto__` data
		// key is kept as written, and stays inert.
		assert.strictEqual(merged.n, hostileOverride.n);
		assert.strictEqual(Object.getPrototypeOf(merged.n), Object.prototype);
		assert.isUndefined((merged as { polluted?: unknown }).polluted);
		assert.isUndefined(({} as { polluted?: unknown }).polluted);
		assert.strictEqual(({} as Rec).constructor, Object);
		assert.strictEqual(merged.keep, 1);
	});

	it("keeps prototype-named keys on a null-prototype result without giving it a prototype", () => {
		const base = JSON.parse('{"__proto__":{"x":1}}') as Rec;
		const override: Rec = Object.create(null);
		Object.defineProperty(override, "__proto__", {
			value: { y: 2 },
			enumerable: true,
			writable: true,
			configurable: true,
		});
		const merged = ConfigMerge.deep<Rec>(base, override);
		assert.strictEqual(Object.getPrototypeOf(merged), null);
		assert.deepStrictEqual({ ...(Object.getOwnPropertyDescriptor(merged, "__proto__")?.value as Rec) }, { y: 2, x: 1 });
	});

	it("keeps a key named like any other Object.prototype member", () => {
		const merged = ConfigMerge.deep<Rec>(
			{ checkouts: { constructor: { repo: "a/b" }, toString: { repo: "c/d" } } },
			{ checkouts: { constructor: { access: "read" }, valueOf: { repo: "e/f" } } },
		);
		const checkouts = merged.checkouts as Rec;
		assert.deepStrictEqual(Object.keys(checkouts).sort(), ["constructor", "toString", "valueOf"]);
		assert.deepStrictEqual(Object.getOwnPropertyDescriptor(checkouts, "constructor")?.value, {
			access: "read",
			repo: "a/b",
		});
	});

	it("merges two instances of one class at the top level and keeps the class", () => {
		class Doc extends Schema.Class<Doc>("Doc")({
			a: Schema.optionalKey(Schema.Number),
			b: Schema.optionalKey(Schema.Number),
		}) {
			get sum(): number {
				return (this.a ?? 0) + (this.b ?? 0);
			}
		}
		const merged = ConfigMerge.deep(Doc.make({ a: 1, b: 2 }), Doc.make({ b: 5 }));
		assert.instanceOf(merged, Doc);
		assert.strictEqual(merged.sum, 6);
	});

	it("keeps a Date, and a nested class instance, atomic", () => {
		const when = new Date(0);
		class Box {
			constructor(readonly v: number) {}
		}
		const box = new Box(1);
		const merged = ConfigMerge.deep<Rec>({ when: { a: 1 }, box: { v: 0, w: 1 } }, { when, box });
		assert.strictEqual(merged.when, when);
		assert.strictEqual(merged.box, box);
	});

	it("modifies neither input", () => {
		const base = { a: { x: 1 } };
		const override = { a: { y: 2 } };
		ConfigMerge.deep<Rec>(base, override);
		assert.deepStrictEqual(base, { a: { x: 1 } });
		assert.deepStrictEqual(override, { a: { y: 2 } });
	});

	it("returns on cyclic inputs instead of recursing forever", () => {
		const base: Rec = { v: 1 };
		base.self = base;
		const override: Rec = { w: 2 };
		override.self = override;
		const merged = ConfigMerge.deep<Rec>(base, override);
		assert.strictEqual(merged.v, 1);
		assert.strictEqual(merged.w, 2);
	});

	// `ConfigMerge.hostile.test.ts` holds how the merge grows when two keys share one child at every level.
	it("returns on a cycle reached through two keys at every level", () => {
		// Without per-pair memoization this recurses into both keys at every
		// level: about 2^depth calls, which never finishes.
		const node: Rec = {};
		node.x = node;
		node.y = node;
		const merged = ConfigMerge.deep<Rec>(node, node);
		// The revisited pair reuses the result in progress, so the cycle survives.
		assert.strictEqual(merged.x, merged);
		assert.strictEqual(merged.y, merged);
		assert.notStrictEqual(merged, node);
	});

	it("keeps a cycle's shape instead of unrolling it to the depth cap", () => {
		const base: Rec = { v: 1 };
		base.self = base;
		const override: Rec = { w: 2 };
		override.self = override;
		const merged = ConfigMerge.deep<Rec>(base, override);
		assert.strictEqual(merged.self, merged);
		assert.deepStrictEqual(Object.keys(merged).sort(), ["self", "v", "w"]);
	});

	it("merges a shared subobject once, so a DAG keeps its sharing", () => {
		const sharedBase: Rec = { host: "localhost", port: 8080 };
		const sharedOverride: Rec = { port: 9090 };
		const merged = ConfigMerge.deep<Rec>(
			{ a: sharedBase, b: sharedBase, c: sharedBase },
			{ a: sharedOverride, b: sharedOverride, c: { port: 1 } },
		);
		assert.deepStrictEqual(merged.a, { port: 9090, host: "localhost" });
		assert.strictEqual(merged.a, merged.b);
		// A different pair is a different merge.
		assert.deepStrictEqual(merged.c, { port: 1, host: "localhost" });
		assert.notStrictEqual(merged.c, merged.a);
		// Inputs untouched.
		assert.deepStrictEqual(sharedBase, { host: "localhost", port: 8080 });
		assert.deepStrictEqual(sharedOverride, { port: 9090 });
	});

	it("keeps prototype keys inert on a revisited pair", () => {
		const evil = JSON.parse('{"__proto__": {"polluted": true}, "constructor": 1, "k": 1}') as Rec;
		const shared: Rec = { k: 0 };
		const merged = ConfigMerge.deep<Rec>({ a: shared, b: shared }, { a: evil, b: evil });
		assert.strictEqual(merged.a, merged.b);
		assert.isTrue(Object.hasOwn(merged.a as Rec, "__proto__"));
		assert.strictEqual(Object.getOwnPropertyDescriptor(merged.a, "constructor")?.value, 1);
		assert.strictEqual(Object.getPrototypeOf(merged.a), Object.prototype);
		assert.isUndefined(({} as Rec).polluted);
	});

	it("merges down to depth 1024 and takes override whole below it, without overflowing", () => {
		const chain = (depth: number, leaf: Rec): Rec => {
			let node: Rec = leaf;
			for (let i = 0; i < depth; i++) node = { k: node };
			return node;
		};
		// Both chains hold 3000 nested `k` levels; the leaves differ.
		const merged = ConfigMerge.deep<Rec>(chain(3000, { fromBase: 1 }), chain(3000, { fromOverride: 1 }));
		let node = merged;
		let level = 1;
		while (Object.hasOwn(node, "k")) {
			node = node.k as Rec;
			level++;
		}
		assert.strictEqual(level, 3001);
		assert.deepStrictEqual(node, { fromOverride: 1 });

		// At a depth the cap does not reach, both leaves survive.
		let shallow = ConfigMerge.deep<Rec>(chain(1000, { fromBase: 1 }), chain(1000, { fromOverride: 1 }));
		for (let i = 0; i < 1000; i++) shallow = shallow.k as Rec;
		assert.deepStrictEqual(shallow, { fromOverride: 1, fromBase: 1 });
	});
});

describe("ConfigMerge.deep and MergeStrategy.layeredMerge", () => {
	it.effect("layeredMerge is a fold of deep from the lowest priority up", () =>
		Effect.gen(function* () {
			const values: ReadonlyArray<Rec> = [
				{ a: { x: 1 }, list: [1] },
				{ a: { y: 2 }, list: [2], b: 1 },
				{ a: { x: 9, z: 3 }, c: Object.assign(Object.create(null), { n: 1 }) },
			];
			const viaStrategy = yield* MergeStrategy.layeredMerge<Rec>().resolve([
				{ path: "/0", resolver: "r", value: values[0] as Rec },
				{ path: "/1", resolver: "r", value: values[1] as Rec },
				{ path: "/2", resolver: "r", value: values[2] as Rec },
			]);
			const viaDeep = ConfigMerge.deep(ConfigMerge.deep(values[2] as Rec, values[1] as Rec), values[0] as Rec);
			assert.deepStrictEqual(viaStrategy, viaDeep);
		}),
	);
});

describe("ConfigMerge.contributionOf", () => {
	const local = { checkouts: { shared: { access: "read" }, mine: { repo: "e/f" } }, tags: ["local"], empty: {} };
	const committed = {
		checkouts: { shared: { repo: "a/b", access: "write" }, other: { repo: "c/d" } },
		tags: ["a", "b"],
		name: "app",
	};
	const documents = [local, committed];
	const merged = mergeAll(documents);

	it("keeps each value the file supplied, and nothing another file did", () => {
		assert.deepStrictEqual(ConfigMerge.contributionOf(documents, 0, merged), local);
		// The committed file's shadowed values (`shared.access`, `tags`) did not take effect.
		assert.deepStrictEqual(ConfigMerge.contributionOf(documents, 1, merged), {
			checkouts: { shared: { repo: "a/b" }, other: { repo: "c/d" } },
			name: "app",
		});
	});

	it("merging the contributions back gives the merged value", () => {
		const parts = documents.map((_, index) => ConfigMerge.contributionOf(documents, index, merged));
		assert.deepStrictEqual(mergeAll(parts), merged);
	});

	it("takes the decoded value, not the file's own, and leaves out a key no file wrote", () => {
		const decoded = { port: 8080, host: "localhost" };
		assert.deepStrictEqual(ConfigMerge.contributionOf([{ port: "8080" }, {}], 0, decoded), { port: 8080 });
	});

	it("answers with nothing for an index out of range, no documents, or a value with no keys", () => {
		assert.deepStrictEqual(ConfigMerge.contributionOf(documents, 2, merged), {});
		assert.deepStrictEqual(ConfigMerge.contributionOf([], 0, merged), {});
		assert.deepStrictEqual(ConfigMerge.contributionOf([["a"]], 0, ["a"]), {});
	});

	it("reads a class instance at the root by its fields, and takes a nested one whole", () => {
		class Inner extends Schema.Class<Inner>("Inner")({ a: Schema.Number }) {}
		class Doc extends Schema.Class<Doc>("Doc")({ inner: Inner, name: Schema.String }) {}
		const value = Doc.make({ inner: Inner.make({ a: 1 }), name: "n" });
		const part = ConfigMerge.contributionOf([{ inner: { a: 1 } }, { name: "n" }], 0, value);
		assert.strictEqual(Object.getPrototypeOf(part), Object.prototype);
		assert.deepStrictEqual(Object.keys(part), ["inner"]);
		assert.strictEqual(part.inner, value.inner);
	});

	it("keeps prototype-named keys as own data properties, and pollutes nothing", () => {
		const hostile = JSON.parse('{"__proto__":{"polluted":true},"constructor":{"a":1}}') as Rec;
		const part = ConfigMerge.contributionOf([hostile, {}], 0, hostile);
		assert.deepStrictEqual(Object.keys(part).sort(), ["__proto__", "constructor"]);
		assert.strictEqual(Object.getPrototypeOf(part), Object.prototype);
		assert.isUndefined((part as { polluted?: unknown }).polluted);
	});

	it("judges a value whole below the merge's depth cap, without overflowing", () => {
		let deep: Rec = { leaf: 1 };
		for (let i = 0; i < 3000; i++) deep = { k: deep };
		let part = ConfigMerge.contributionOf([deep, {}], 0, deep);
		for (let i = 0; i < 3000; i++) part = part.k as Rec;
		assert.deepStrictEqual(part, { leaf: 1 });
	});

	describe("with sourcePath, for keys the decode moved or computed", () => {
		// The shape of a wire that keeps unknown top-level keys under `extensions`, and records under `ignored` each
		// `lint` key it dropped.
		const overlay = { lint: { brokn: "off", stale: "info" }, custom: { x: 1 } };
		const project = { lint: { typo: "off", links: "warn" }, custom: { y: 2 }, other: 1 };
		const decoded = {
			lint: { stale: "info", links: "warn" },
			extensions: { custom: { x: 1, y: 2 }, other: 1 },
			ignored: { "lint.brokn": true, "lint.typo": true },
			total: 2,
		};
		const sourcePath = (path: ReadonlyArray<string>): ReadonlyArray<string> | undefined => {
			const [head, key, ...rest] = path;
			if (head === "total") return undefined;
			if (head === "extensions") return key === undefined ? undefined : [key, ...rest];
			if (head === "ignored") return key === undefined ? undefined : key.split(".");
			return path;
		};

		it("attributes a moved or computed key to the file whose key it came from", () => {
			assert.deepStrictEqual(ConfigMerge.contributionOf([overlay, project], 0, decoded, { sourcePath }), {
				lint: { stale: "info" },
				extensions: { custom: { x: 1 } },
				ignored: { "lint.brokn": true },
			});
			assert.deepStrictEqual(ConfigMerge.contributionOf([overlay, project], 1, decoded, { sourcePath }), {
				lint: { links: "warn" },
				extensions: { custom: { y: 2 }, other: 1 },
				ignored: { "lint.typo": true },
			});
		});

		it("without it, those keys have no source and are left out", () => {
			assert.deepStrictEqual(ConfigMerge.contributionOf([overlay, project], 0, decoded), { lint: { stale: "info" } });
		});

		it("leaves out a table with no source when none of its keys are the file's", () => {
			assert.deepStrictEqual(ConfigMerge.contributionOf([{}, project], 0, decoded, { sourcePath }), {});
		});
	});
});
