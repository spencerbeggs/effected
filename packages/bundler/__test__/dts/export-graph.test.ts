import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect } from "effect";
import type { EntryExports } from "../../src/dts/export-graph.js";
import { NAMESPACE_LOCAL, entriesToModel, makeExportGraph, ownSpecifiersOf } from "../../src/dts/export-graph.js";

const PKG = "/ws/pkg/dist/prod/npm/pkg";

/** Runs over a published tree holding `files`, named relative to it. */
const over = <A, E, R>(files: Readonly<Record<string, string>>, effect: Effect.Effect<A, E, R>) =>
	effect.pipe(
		Effect.provide(
			MemoryFileSystem.makeSync(
				Object.fromEntries(Object.entries(files).map(([name, text]) => [`${PKG}/${name}`, text])),
			).layer,
		),
	);

/** Each name as `dotted.path=file#local`, sorted. */
const summary = (exports: EntryExports): ReadonlyArray<string> =>
	exports.names.map((n) => `${n.path.join(".")}=${n.file.slice(PKG.length + 1)}#${n.local}`).sort();

const namespaces = (exports: EntryExports): Record<string, string> =>
	Object.fromEntries([...exports.namespaces].map(([name, file]) => [name, file.slice(PKG.length + 1)]));

const read = (files: Readonly<Record<string, string>>, entry = "index.d.ts") =>
	over(
		files,
		Effect.flatMap(makeExportGraph({}), (graph) => graph.entryExports(`${PKG}/${entry}`)),
	);

const entryModule = (files: Readonly<Record<string, string>>, entry: string) =>
	over(
		files,
		Effect.flatMap(makeExportGraph({}), (graph) => graph.entryModule(`${PKG}/${entry}`)),
	);

const ATOMIC = "export declare function write(): void;\nexport interface Options { readonly a: string }\n";

describe("entryExports and entryModule", () => {
	it.effect("follows export star and named re-exports", () =>
		Effect.gen(function* () {
			const found = yield* read({
				"index.d.ts": [
					'export * from "./star.js";',
					'export { Git, local as renamed } from "./Git.js";',
					'export type { T } from "./Git.js";',
					'export { Effect } from "effect";',
					"export declare const own: 1, other: 2;",
				].join("\n"),
				// A star carries no default, and a name the entry exports itself wins over the star's.
				"star.d.ts":
					"export declare const own: 3;\nexport declare const starred: 4;\nexport default function f(): void;\n",
				"Git.d.ts":
					"export declare class Git {}\ndeclare const local: 1;\nexport { local };\nexport type T = 1;\nexport declare const unused: 2;\n",
			});
			assert.deepStrictEqual(summary(found), [
				"Git=Git.d.ts#Git",
				"T=Git.d.ts#T",
				"other=index.d.ts#other",
				"own=index.d.ts#own",
				"renamed=Git.d.ts#local",
				"starred=star.d.ts#starred",
			]);
			assert.strictEqual(found.namespaces.size, 0);
		}),
	);

	it.effect("follows the import and export pair rolldown writes for a re-export", () =>
		Effect.gen(function* () {
			const found = yield* read({
				"index.d.ts": [
					'import * as AtomicFile_d_exports from "./AtomicFile.js";',
					'import main, { nested } from "./star.js";',
					'import { Schema } from "effect";',
					"export { AtomicFile_d_exports as AtomicFile, Schema, main, nested as alias, nested };",
				].join("\n"),
				"star.d.ts": 'import { nested } from "./deep/two.js";\ndeclare class M {}\nexport { M as default, nested };\n',
				"deep/two.d.ts": "export declare const nested: 1;\n",
				"AtomicFile.d.ts": ATOMIC,
			});
			assert.deepStrictEqual(summary(found), [
				"AtomicFile.Options=AtomicFile.d.ts#Options",
				"AtomicFile.write=AtomicFile.d.ts#write",
				"alias=deep/two.d.ts#nested",
				"main=star.d.ts#M",
				"nested=deep/two.d.ts#nested",
			]);
			assert.deepStrictEqual(namespaces(found), { AtomicFile: "AtomicFile.d.ts" });
		}),
	);

	it.effect("gives a namespace member its dotted path", () =>
		Effect.gen(function* () {
			const found = yield* read({
				"index.d.ts": 'export * as AtomicFile from "./AtomicFile.js";\nexport * from "./more.js";\n',
				"AtomicFile.d.ts": `${ATOMIC}export * as Inner from "./Inner.js";\n`,
				"Inner.d.ts": "export declare const deep: 1;\nexport default deep;\n",
				"more.d.ts": 'export * as More from "./Inner.js";\n',
			});
			assert.deepStrictEqual(summary(found), [
				"AtomicFile.Inner.deep=Inner.d.ts#deep",
				"AtomicFile.Inner.default=Inner.d.ts#deep",
				"AtomicFile.Options=AtomicFile.d.ts#Options",
				"AtomicFile.write=AtomicFile.d.ts#write",
				"More.deep=Inner.d.ts#deep",
				"More.default=Inner.d.ts#deep",
			]);
			// A namespace of a namespace is not one the entry exports.
			assert.deepStrictEqual(namespaces(found), { AtomicFile: "AtomicFile.d.ts", More: "Inner.d.ts" });
		}),
	);

	it.effect("answers the name each export of the entry's own is declared under", () =>
		Effect.gen(function* () {
			const { locals } = yield* read({
				"index.d.ts": [
					'import * as AtomicFile_d_exports from "./AtomicFile.js";',
					"export { AtomicFile_d_exports as AtomicFile, AtomicFile_d_exports as Again };",
					'export { local as one, local as two, default } from "./Git.js";',
					'export * as Direct from "./Git.js";',
				].join("\n"),
				"Git.d.ts": "declare const local: 1;\nexport { local };\nexport default class Def {}\n",
				"AtomicFile.d.ts": ATOMIC,
			});
			assert.deepStrictEqual(Object.fromEntries(locals), {
				Again: "AtomicFile_d_exports",
				AtomicFile: "AtomicFile_d_exports",
				Direct: "Direct",
				default: "Def",
				one: "local",
				two: "local",
			});
		}),
	);

	it.effect("resolves a facade entry to its module", () => {
		const files = {
			"index.d.ts": 'export * as Star from "./star.js";\n',
			"facade.d.ts": 'import { a, b } from "./mod.js";\nexport { a, b };\n',
			"star.d.ts": 'export * from "./mod.js";\n',
			"part.d.ts": 'import { a } from "./mod.js";\nexport { a };\n',
			"renamed.d.ts": 'export { a as b, b as a } from "./mod.js";\n',
			"both.d.ts": 'export { a, b } from "./mod.js";\nexport { c } from "./c.js";\n',
			"mod.d.ts": "export declare const a: 1;\nexport declare const b: 1;\n",
			"c.d.ts": "export declare const c: 1;\n",
			"mod.d.cts": "export declare const a: 1;\n",
			"facade.d.cts": 'export { a } from "./mod.cjs";\n',
		};
		return Effect.gen(function* () {
			const resolved = (name: string) => Effect.map(entryModule(files, name), (file) => file.slice(PKG.length + 1));
			assert.strictEqual(yield* resolved("facade.d.ts"), "mod.d.ts");
			assert.strictEqual(yield* resolved("star.d.ts"), "mod.d.ts");
			assert.strictEqual(yield* resolved("facade.d.cts"), "mod.d.cts");
			// Less than the module, the module under other names, or two modules: each is a surface of its own.
			for (const own of ["part.d.ts", "renamed.d.ts", "both.d.ts", "mod.d.ts", "absent.d.ts"]) {
				assert.strictEqual(yield* resolved(own), own);
			}
			assert.deepStrictEqual(summary(yield* read(files, "facade.d.ts")), ["a=mod.d.ts#a", "b=mod.d.ts#b"]);
			assert.deepStrictEqual(namespaces(yield* read(files)), { Star: "mod.d.ts" });
		});
	});

	it.effect("ends on a re-export cycle", () =>
		Effect.gen(function* () {
			const found = yield* read({
				"index.d.ts": 'export * from "./a.js";\nexport * as Self from "./index.js";\n',
				"a.d.ts": 'export * from "./b.js";\nexport { ghost } from "./b.js";\nexport declare const a: 1;\n',
				"b.d.ts": 'export * from "./a.js";\nexport { ghost } from "./a.js";\nexport * as A from "./a.js";\n',
			});
			assert.deepStrictEqual(summary(found), ["A.a=a.d.ts#a", "a=a.d.ts#a"]);
			assert.deepStrictEqual(namespaces(found), { Self: "index.d.ts", A: "a.d.ts" });
			const looped = { "x.d.ts": 'export * from "./y.js";\n', "y.d.ts": 'export * from "./x.js";\n' };
			assert.match(yield* entryModule(looped, "x.d.ts"), /[xy]\.d\.ts$/);
		}),
	);

	it.effect("fails on an entry that has no declaration file", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(read({ "other.d.ts": "" }));
			assert.strictEqual(error.reason._tag, "NotFound");
		}),
	);
});

describe("ownSpecifiersOf", () => {
	it("names each entry's file by its export path, or by its name without one", () => {
		assert.deepStrictEqual(
			ownSpecifiersOf(
				"@x/pkg",
				{ index: "/index.d.ts", "a-b": "/a-b.d.ts", testing: "/testing.d.ts" },
				{ index: ".", "a-b": "./a/b" },
			),
			{ "@x/pkg": "/index.d.ts", "@x/pkg/a/b": "/a-b.d.ts", "@x/pkg/testing": "/testing.d.ts" },
		);
	});
});

describe("entriesToModel", () => {
	const entries = { testing: "/p/testing.d.ts", A: "/p/A.d.ts", index: "/p/index.d.ts" };

	it("models the index and the entries it does not namespace", () => {
		const index: EntryExports = {
			module: "/p/index.d.ts",
			names: [],
			namespaces: new Map([["A", "/p/A.d.ts"]]),
			locals: new Map(),
		};
		assert.deepStrictEqual(entriesToModel(index, entries), ["index", "testing"]);
	});

	it("keeps the index when it namespaces itself", () => {
		const index: EntryExports = {
			module: "/p/index.d.ts",
			names: [],
			namespaces: new Map([["Self", "/p/index.d.ts"]]),
			locals: new Map(),
		};
		assert.deepStrictEqual(entriesToModel(index, entries), ["index", "testing", "A"]);
	});

	it("models every entry of a package with no index", () => {
		const { index: _index, ...rest } = entries;
		assert.deepStrictEqual(entriesToModel(undefined, rest), ["testing", "A"]);
	});
});

describe("ExportGraph.scopes", () => {
	it.effect("reads what each reached file declares and imports", () =>
		Effect.gen(function* () {
			const scopes = yield* over(
				{
					"testing.d.ts": [
						'import { Vault as V, type T } from "./barrel.js";',
						'import * as Vault_d_exports from "./Vault.js";',
						'import { Schema } from "effect";',
						"declare const Fake_base: new () => object;",
						"export declare class Fake extends Fake_base {}",
						"declare const Loose_base: new () => object;",
						"export declare class Other extends Loose_base {}",
						"interface Local {}",
					].join("\n"),
					"testing.d.ts.map": JSON.stringify({
						version: 3,
						sources: ["../../../../src/testing.ts"],
						names: [],
						mappings: "",
					}),
					"barrel.d.ts": 'export { Vault, type T } from "./Vault.js";\n',
					"Vault.d.ts": "export declare class Vault {}\ntype T = 1;\nexport type { T };\n",
					"unreached.d.ts": "export declare const no: 1;\n",
				},
				Effect.flatMap(makeExportGraph({}), (graph) => graph.scopes(`${PKG}/testing.d.ts`)),
			);
			assert.deepStrictEqual(scopes.map((scope) => scope.file.slice(PKG.length + 1)).sort(), [
				"Vault.d.ts",
				"barrel.d.ts",
				"testing.d.ts",
			]);
			const [testing] = scopes;
			assert.deepStrictEqual(testing?.sources, ["/ws/pkg/src/testing.ts"]);
			assert.deepStrictEqual([...(testing?.declared ?? [])].sort(), [
				"Fake",
				"Fake_base",
				"Local",
				"Loose_base",
				"Other",
			]);
			assert.deepStrictEqual([...(testing?.bases ?? [])], ["Fake_base"]);
			const vault = `${PKG}/Vault.d.ts`;
			assert.deepStrictEqual(testing?.imported, [
				// By the name it is declared under, not the one it is imported as.
				{ name: "Vault", file: vault, local: "Vault" },
				{ name: "T", file: vault, local: "T" },
				{ name: "Vault_d_exports", file: vault, local: NAMESPACE_LOCAL },
				{ name: "Vault", file: vault, local: "Vault" },
				{ name: "T", file: vault, local: "T" },
			]);
		}),
	);

	it.effect("follows the package's own specifiers, and no other package's", () =>
		Effect.gen(function* () {
			const files = {
				"index.d.ts": 'export { Vault } from "./Vault.js";\n',
				"Vault.d.ts": "export declare class Vault {}\n",
				"testing.d.ts": [
					'import { Vault } from "@x/pkg";',
					'import type * as Root from "@x/pkg";',
					'import { Effect } from "effect";',
					"export declare const fake: (root: Root.Vault) => Effect<Vault>;",
				].join("\n"),
			};
			const found = yield* over(
				files,
				Effect.flatMap(makeExportGraph({ "@x/pkg": `${PKG}/index.d.ts` }), (graph) =>
					graph.scopes(`${PKG}/testing.d.ts`),
				),
			);
			assert.deepStrictEqual(
				found.map(({ file }) => file.slice(PKG.length + 1)),
				["testing.d.ts", "index.d.ts", "Vault.d.ts"],
			);
			assert.deepStrictEqual(
				found[0]?.imported.map(({ name, file, local }) => [name, file.slice(PKG.length + 1), local]),
				[
					["Vault", "Vault.d.ts", "Vault"],
					// The index only re-exports the class's module, so that module is what it stands for.
					["Root", "Vault.d.ts", NAMESPACE_LOCAL],
					["Vault", "Vault.d.ts", "Vault"],
				],
			);
		}),
	);
});
