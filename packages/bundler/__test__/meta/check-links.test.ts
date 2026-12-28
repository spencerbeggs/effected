// The API Extractor model reader opens files by path on the host disk, so the models are written to a real directory.
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, assert, describe, it } from "@effect/vitest";
import type { NamespaceHome } from "../../src/meta/check-links.js";
import { checkLinks } from "../../src/meta/check-links.js";
import type { LocatedComment } from "../../src/meta/nested-comments.js";

const root = mkdtempSync(join(tmpdir(), "bundler-check-links-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

interface Item {
	readonly name: string;
	readonly [field: string]: unknown;
}

const docOf = (links: ReadonlyArray<string>): string =>
	`/**\n * Text.\n${links.map((link) => ` *\n * {@link ${link}}\n`).join("")} *\n * @public\n */\n`;

/** An interface whose comment holds each of `links`. */
const interfaceItem = (name: string, links: ReadonlyArray<string> = [], members: ReadonlyArray<Item> = []): Item => ({
	kind: "Interface",
	name,
	canonicalReference: `pkg!${name}:interface`,
	docComment: docOf(links),
	excerptTokens: [{ kind: "Content", text: `export interface ${name} ` }],
	fileUrlPath: `src/${name}.ts`,
	releaseTag: "Public",
	preserveMemberOrder: false,
	members,
	extendsTokenRanges: [],
});

const propertyItem = (name: string, links: ReadonlyArray<string> = []): Item => ({
	kind: "PropertySignature",
	name,
	canonicalReference: `pkg!x#${name}:member`,
	docComment: docOf(links),
	excerptTokens: [
		{ kind: "Content", text: `readonly ${name}: ` },
		{ kind: "Content", text: "string" },
	],
	isReadonly: true,
	isOptional: false,
	releaseTag: "Public",
	propertyTypeTokenRange: { startIndex: 1, endIndex: 2 },
});

const functionItem = (name: string, overloadIndex = 1, links: ReadonlyArray<string> = []): Item => ({
	kind: "Function",
	name,
	canonicalReference: `pkg!${name}:function(${overloadIndex})`,
	docComment: docOf(links),
	excerptTokens: [
		{ kind: "Content", text: `export declare function ${name}(): ` },
		{ kind: "Content", text: "void" },
	],
	fileUrlPath: `src/${name}.ts`,
	returnTypeTokenRange: { startIndex: 1, endIndex: 2 },
	releaseTag: "Public",
	overloadIndex,
	parameters: [],
});

const namespaceItem = (name: string, members: ReadonlyArray<Item>): Item => ({
	kind: "Namespace",
	name,
	canonicalReference: `pkg!${name}:namespace`,
	docComment: "",
	excerptTokens: [],
	releaseTag: "None",
	preserveMemberOrder: false,
	members,
});

type Entries = ReadonlyArray<readonly [name: string, members: ReadonlyArray<Item>]>;

/** Names an entry exports under the names they are declared as. */
const own = (...names: ReadonlyArray<string>): ReadonlyMap<string, string> =>
	new Map(names.map((name) => [name, name]));

let written = 0;
/** Writes a model of `pkg` holding one entry point per pair, documented by `docComment`, and answers its path. */
const write = (entries: Entries, docComment = ""): string => {
	written += 1;
	const path = join(root, `${written}.api.json`);
	writeFileSync(
		path,
		JSON.stringify({
			metadata: {
				toolPackage: "@microsoft/api-extractor",
				toolVersion: "7.0.0",
				schemaVersion: 1011,
				oldestForwardsCompatibleVersion: 1001,
				tsdocConfig: { $schema: "https://developer.microsoft.com/json-schemas/tsdoc/v0/tsdoc.schema.json" },
			},
			kind: "Package",
			canonicalReference: "pkg!",
			docComment,
			name: "pkg",
			preserveMemberOrder: false,
			members: entries.map(([name, members]) => ({
				kind: "EntryPoint",
				canonicalReference: name === "" ? "pkg!" : `pkg/${name}!`,
				name,
				preserveMemberOrder: false,
				members,
			})),
		}),
	);
	return path;
};

/** The dead links of a merged model. */
const check = (merged: Entries) =>
	checkLinks({
		modelPath: write(merged),
		packageName: "pkg",
	});

const targets = (merged: Entries) => check(merged).map(({ target }) => target);

describe("checkLinks", () => {
	it("resolves a namespace member", () => {
		const vault = namespaceItem("Vault", [functionItem("open"), interfaceItem("Options", [], [propertyItem("path")])]);
		const user = interfaceItem("User", ["Vault.open", "Vault", "Vault.Options.path", "pkg#Vault.open"]);
		assert.deepStrictEqual(check([["", [vault, user]]]), []);
	});

	it("looks a link by the path of an entry the root holds as a namespace up in that namespace", () => {
		const vault = namespaceItem("V", [functionItem("open"), interfaceItem("Options", [], [propertyItem("path")])]);
		const links = ["pkg/Vault#open", "pkg/Vault#Options.path", "pkg/Vault#missing", "pkg/Vault#V", "pkg/Gone#open"];
		const user = interfaceItem("User", links);
		const deadWith = (namespaceOfEntry?: (exportPath: string) => NamespaceHome | undefined) =>
			checkLinks({
				modelPath: write([
					["", [vault, functionItem("top"), user]],
					["testing", [interfaceItem("Fake", ["pkg/Vault#open", "pkg/Vault#top"])]],
				]),
				packageName: "pkg",
				...(namespaceOfEntry === undefined ? {} : { namespaceOfEntry }),
			}).map(({ target }) => target);
		assert.deepStrictEqual(
			deadWith((exportPath) => (exportPath === "./Vault" ? { exportPath: ".", name: "V" } : undefined)),
			// A name of the root is not one of the module's.
			["pkg/Vault#missing", "pkg/Vault#V", "pkg/Gone#open", "pkg/Vault#top"],
		);
		assert.deepStrictEqual(deadWith(), [...links, "pkg/Vault#open", "pkg/Vault#top"]);
	});

	it("finds a namespace API Extractor renamed because its name is a global's", () => {
		const user = interfaceItem("User", ["pkg/Lock#close", "pkg/Lock#missing"]);
		const deadIn = (...namespaces: ReadonlyArray<Item>) =>
			checkLinks({
				modelPath: write([["", [...namespaces, user]]]),
				packageName: "pkg",
				namespaceOfEntry: () => ({ exportPath: ".", name: "Lock" }),
				exportedNames: () => own("Lock"),
			}).map(({ target }) => target);
		const renamed = namespaceItem("Lock_2", [functionItem("close")]);
		assert.deepStrictEqual(deadIn(renamed), ["pkg/Lock#missing"]);
		// One of the name itself is the one meant.
		assert.deepStrictEqual(deadIn(renamed, namespaceItem("Lock", [])), ["pkg/Lock#close", "pkg/Lock#missing"]);
	});

	it("reads a link through a namespace alike, renamed or not", () => {
		const always = ["Lock", "Lock.Lock", "Lock.close", "Lock.Lock.closed", "pkg/Lock#close", "pkg#Lock.close"];
		const dead = ["Lock.nope", "pkg#Lock.nope"];
		const links = [...always, "close", ...dead];
		for (const namespace of ["Lock", "Lock_2"]) {
			const found = checkLinks({
				modelPath: write([
					[
						"",
						[
							namespaceItem(namespace, [interfaceItem("Lock", links, [propertyItem("closed")]), functionItem("close")]),
							namespaceItem("Other", [functionItem("other", 1, links)]),
							interfaceItem("Root", links),
						],
					],
				]),
				packageName: "pkg",
				namespaceOfEntry: () => ({ exportPath: ".", name: "Lock" }),
				exportedNames: () => own("Lock", "Other", "Root"),
			});
			assert.deepStrictEqual(
				found.map(({ item, target }) => [item, target]),
				[
					...dead.map((link) => [`${namespace}.Lock`, link]),
					...["close", ...dead].map((link) => ["Other.other()", link]),
					...["close", ...dead].map((link) => ["Root", link]),
				],
			);
		}
	});

	it("reads a name as the item of that very name before a renamed namespace", () => {
		const exact = interfaceItem("Lock", ["Lock.closed", "Lock.close"], [propertyItem("closed")]);
		const found = checkLinks({
			modelPath: write([["", [exact, namespaceItem("Lock_2", [functionItem("close")])]]]),
			packageName: "pkg",
			exportedNames: () => own("Lock"),
		});
		assert.deepStrictEqual(
			found.map(({ target }) => target),
			["Lock.close"],
		);
		// One the entry holds and does not export is nobody's to name.
		const copy = { ...namespaceItem("Lock_2", [functionItem("close")]), canonicalReference: "pkg!~Lock_2:namespace" };
		const user = interfaceItem("User", ["Lock.close"]);
		const names = own("Lock", "User");
		assert.strictEqual(
			checkLinks({ modelPath: write([["", [copy, user]]]), packageName: "pkg", exportedNames: () => names }).length,
			1,
		);
	});

	it("finds an export of any kind that API Extractor renamed, and takes no authored name for one", () => {
		const links = [
			"File",
			"File.size2",
			"Request",
			"Range",
			"Range.z",
			"Lib.File",
			"Lib.File.size",
			"Req_2.go",
			"Req_2",
		];
		const dead = ["File.nope", "Lib.Event", "Req.go", "Req", "Go", "Lib.File_2"];
		const members = [
			interfaceItem("File_2", [], [propertyItem("size2")]),
			functionItem("Request_2"),
			// A namespace declared in source has a text, where a module's has none.
			{
				...namespaceItem("Range_2", [functionItem("z")]),
				excerptTokens: [{ kind: "Content", text: "export declare namespace Range " }],
				fileUrlPath: "src/index.ts",
				releaseTag: "Public",
			},
			namespaceItem("Lib", [interfaceItem("File", [], [propertyItem("size")])]),
			namespaceItem("Req_2", [functionItem("go")]),
			// `export { Go as Go_2 }`, whose text names what it is declared as.
			{ ...functionItem("Go"), name: "Go_2", canonicalReference: "pkg!Go_2:function(1)" },
			interfaceItem("User", [...links, ...dead]),
		];
		const deadGiven = (names: ReadonlyArray<string>, items: ReadonlyArray<Item>) =>
			checkLinks({
				modelPath: write([["", items]]),
				packageName: "pkg",
				exportedNames: () => own(...names),
			}).map(({ target }) => target);
		assert.deepStrictEqual(deadGiven(["File", "Request", "Range", "Lib", "Req_2", "Go_2", "User"], members), dead);
		assert.deepStrictEqual(deadGiven(["User"], [interfaceItem("User", ["File"])]), ["File"]);
	});

	describe("an item under another name than it is declared under", () => {
		/** The bare links `items` leave dead, for an entry exporting `names`, or whose names are not known. */
		const deadGiven = (
			items: ReadonlyArray<Item>,
			links: ReadonlyArray<string>,
			names?: ReadonlyArray<readonly [exported: string, local: string]>,
		) =>
			checkLinks({
				modelPath: write([["", [...items, interfaceItem("User", links)]]]),
				packageName: "pkg",
				...(names === undefined ? {} : { exportedNames: () => new Map([...names, ["User", "User"]]) }),
			}).map(({ target }) => target);

		// `export { impl as one, impl as two }`, `export { solo as renamed }` and `export default class Def`. The model
		// holds an item with one name of its own by that name, and any other by the name it is declared under.
		const items = [
			interfaceItem("impl", [], [propertyItem("a")]),
			{ ...functionItem("solo"), name: "renamed", canonicalReference: "pkg!renamed:function(1)" },
			interfaceItem("Def", [], [propertyItem("d")]),
		];
		const names = [
			["one", "impl"],
			["two", "impl"],
			["renamed", "solo"],
			["default", "Def"],
		] as const;

		it("answers to each name the entry exports, and to no other", () => {
			const live = ["one", "two", "renamed", "default", "one.a", "two.a", "default.d", "pkg#one"];
			const dead = ["impl", "solo", "Def", "one.b", "impl.a", "pkg#impl", "default.a"];
			assert.deepStrictEqual(deadGiven(items, [...live, ...dead], names), dead);
		});

		it("answers to the model's name alone when the entry's names are not known", () => {
			const links = ["one", "two", "renamed", "default", "impl", "solo", "Def"];
			assert.deepStrictEqual(deadGiven(items, links), ["one", "two", "default", "solo"]);
		});

		it("answers to its declared name too when that is exported", () => {
			assert.deepStrictEqual(deadGiven(items, ["impl", "one", "Def", "default"], [...names, ["impl", "impl"]]), [
				"Def",
			]);
		});

		it("answers when API Extractor numbered the declared name", () => {
			const numbered = [interfaceItem("File_2", [], [propertyItem("a")])];
			const several = [
				["one", "File"],
				["two", "File"],
			] as const;
			assert.deepStrictEqual(deadGiven(numbered, ["one.a", "two.a", "File", "File_2"], several), ["File", "File_2"]);
			// A name the entry exports is its own item, however it ends.
			assert.deepStrictEqual(deadGiven(numbered, ["one.a", "File_2.a"], [...several, ["File_2", "Other"]]), ["one.a"]);
		});

		it("answers to a global's name and not to the model's number for it", () => {
			const file = [interfaceItem("File_2", [], [propertyItem("size")])];
			const links = ["File", "File.size", "File_2", "File_2.size"];
			assert.deepStrictEqual(deadGiven(file, links, [["File", "File"]]), ["File_2", "File_2.size"]);
			assert.deepStrictEqual(deadGiven(file, links), ["File", "File.size"]);
		});

		it("finds a module exported as a namespace under two names", () => {
			// `import * as vault from "./Vault.js"` and `export { vault as V, vault as W }`.
			const vault = [namespaceItem("vault", [functionItem("open")])];
			const several = [
				["V", "vault"],
				["W", "vault"],
			] as const;
			assert.deepStrictEqual(deadGiven(vault, ["V", "W.open", "W.gone", "vault"], several), ["W.gone", "vault"]);
		});

		it("finds the item exported as a name another item is declared under", () => {
			// `export { X as one, X as two }` beside `export { Y as X, Y as Z }`: the model calls the first `X_2`.
			const both = [interfaceItem("X_2", [], [propertyItem("x")]), interfaceItem("Y", [], [propertyItem("y")])];
			const exported = [
				["one", "X"],
				["two", "X"],
				["X", "Y"],
				["Z", "Y"],
			] as const;
			assert.deepStrictEqual(deadGiven(both, ["one.x", "X.y", "Z.y", "Z.x", "Y"], exported), ["Z.x", "Y"]);
		});

		it("finds a root export from a second entry", () => {
			const exported = new Map([
				[".", new Map<string, string>(names)],
				["./testing", own("Fake")],
			]);
			assert.deepStrictEqual(
				checkLinks({
					modelPath: write([
						["", items],
						["testing", [interfaceItem("Fake", ["one", "pkg#two", "impl", "pkg/testing#one"])]],
					]),
					packageName: "pkg",
					exportedNames: (exportPath) => exported.get(exportPath),
				}).map(({ target }) => target),
				["impl", "pkg/testing#one"],
			);
		});
	});

	it("reports a dead member of a live namespace", () => {
		const user = interfaceItem("User", ["Vault.missing"], [propertyItem("name", ["Vault.open.deeper", "gone"])]);
		assert.deepStrictEqual(check([["", [namespaceItem("Vault", [functionItem("open")]), user]]]), [
			{ item: "User", target: "Vault.missing", file: "src/User.ts" },
			// A member's file is the one its parent is declared in.
			{ item: "User.name", target: "Vault.open.deeper", file: "src/User.ts" },
			{ item: "User.name", target: "gone", file: "src/User.ts" },
		]);
	});

	it("resolves a non-root entry's link to its own export", () => {
		// Written out of the order the model reader sorts entry points into.
		const entries: Entries = [
			["", [interfaceItem("Vault")]],
			["testing", [interfaceItem("Fake", ["stub", "Vault", "peek"]), functionItem("stub")]],
			["node", [interfaceItem("Node", ["peek", "stub", "pkg/testing#stub", "pkg/testing#peek"]), functionItem("peek")]],
		];
		assert.deepStrictEqual(check(entries), [
			{ item: "Fake", target: "peek", file: "src/Fake.ts" },
			{ item: "Node", target: "stub", file: "src/Node.ts" },
			{ item: "Node", target: "pkg/testing#peek", file: "src/Node.ts" },
		]);
	});

	/** An item as an entry holds it when it does not export it. */
	const copyOf = (item: Item): Item => ({
		...item,
		canonicalReference: String(item.canonicalReference).replace("!", "!~"),
	});

	it("reports a link to an item the entry holds and does not export", () => {
		const hidden = copyOf(interfaceItem("Hidden", [], [propertyItem("h")]));
		const user = interfaceItem("User", ["Hidden", "Hidden.h"]);
		assert.deepStrictEqual(
			targets([
				["", [hidden, user]],
				["testing", [hidden, interfaceItem("Late", ["pkg/testing#Hidden"])]],
			]),
			["Hidden", "Hidden.h", "pkg/testing#Hidden"],
		);
	});

	it("keeps a bare name to the namespace that owns it", () => {
		const foo = interfaceItem("Foo", [], [propertyItem("a")]);
		const links = ["OnlyW", "Foo.a", "Root"];
		const items = [
			interfaceItem("Root"),
			// The root's silent copies of what the namespaces hold.
			...[interfaceItem("OnlyW"), foo].map(copyOf),
			namespaceItem("V", [interfaceItem("InV", links), interfaceItem("Foo")]),
			namespaceItem("W", [interfaceItem("InW", links), interfaceItem("OnlyW"), foo]),
		];
		assert.deepStrictEqual(
			check([["", items]]).map(({ item, target }) => [item, target]),
			[
				["V.InV", "OnlyW"],
				["V.InV", "Foo.a"],
			],
		);
	});

	it("reads an item held outside every namespace from the ones its file is exported through", () => {
		const base = copyOf(interfaceItem("Foo_base", ["Options", "Other"]));
		const items = [
			base,
			namespaceItem("Vault", [interfaceItem("Options")]),
			namespaceItem("Elsewhere", [interfaceItem("Other")]),
		];
		const modelPath = write([["", items]]);
		assert.deepStrictEqual(
			checkLinks({
				modelPath,
				packageName: "pkg",
				namespacesOf: (exportPath, file) =>
					exportPath === "." && file === "src/Foo_base.ts" ? [{ exportPath: ".", name: "Vault" }] : [],
			}).map(({ target }) => target),
			["Other"],
		);
	});

	it("leaves out what a base is constructed with", () => {
		const base = (name: string, type: string): Item => ({
			...fooBase,
			name,
			canonicalReference: `pkg!~${name}:var`,
			excerptTokens: [
				{ kind: "Content", text: `${name}: ` },
				{ kind: "Content", text: type },
			],
			variableTypeTokenRange: { startIndex: 1, endIndex: 2 },
		});
		const items = [
			base("Foo_base", 'new (opts: { readonly path: string }) => { readonly a: "lit"; f: (o: { deep: 1 }) => void }'),
			base("Bar_base", "{ new (opts: { readonly path: string }): { readonly b: 1 }; (o: { called: 1 }): void }"),
			classItem("Foo", "Foo_base", "pkg!~Foo_base"),
			classItem("Up", "Foo", "pkg!Foo:class"),
			classItem("Bar", "Bar_base", "pkg!~Bar_base"),
			interfaceItem("User", ["Foo.path", "Up.path", "Bar.path", "Bar.called", "Foo.a", "Up.a", "Bar.b", "Foo.f.deep"]),
		];
		assert.deepStrictEqual(targets([["", items]]), ["Foo.path", "Up.path", "Bar.path", "Bar.called"]);
	});

	it("ignores a link into another package", () => {
		const user = interfaceItem("User", ["other#gone", "@scope/other#gone", "https://example.com", "pkg#gone"]);
		assert.deepStrictEqual(targets([["", [user]]]), ["pkg#gone"]);
	});

	it("resolves an overloaded function and a name with two meanings, by any of their declarations", () => {
		const both = [interfaceItem("Both", [], [propertyItem("a")]), namespaceItem("Both", [functionItem("b")])];
		const user = interfaceItem("User", [
			"ov",
			"(ov:2)",
			"(ov:3)",
			"(ov:function)",
			"(ov:interface)",
			"Both",
			"Both.a",
			"Both.b",
			"Both.c",
			"(Both:namespace)",
			"(Both:namespace).a",
		]);
		assert.deepStrictEqual(targets([["", [functionItem("ov", 1), functionItem("ov", 2), ...both, user]]]), [
			"(ov:3)",
			"(ov:interface)",
			"Both.c",
			"(Both:namespace).a",
		]);
	});

	it("resolves a member written in the type of a constant, a type alias or a property", () => {
		const typed = (kind: string, name: string, range: string, text: string): Item => ({
			...propertyItem(name),
			kind,
			excerptTokens: [
				{ kind: "Content", text: `${name}: ` },
				{ kind: "Content", text },
			],
			[range]: { startIndex: 1, endIndex: 2 },
		});
		const strategy = "{\n readonly first: (path: string) => { found: string };\n pick(): void;\n}";
		const user = interfaceItem("User", [
			"(Strategy:variable).first",
			"Strategy.first.found",
			"Strategy.pick",
			"Shape.first",
			"Shape.extra",
			"Holder.strategy.first",
			"Strategy.path",
			"Strategy.found",
			"Strategy.gone",
			"Holder.strategy.gone",
		]);
		const items = [
			typed("Variable", "Strategy", "variableTypeTokenRange", strategy),
			typed("TypeAlias", "Shape", "typeTokenRange", `${strategy} & { readonly extra?: number }`),
			interfaceItem("Holder", [], [typed("PropertySignature", "strategy", "propertyTypeTokenRange", strategy)]),
			user,
		];
		assert.deepStrictEqual(targets([["", items]]), [
			"Strategy.path",
			"Strategy.found",
			"Strategy.gone",
			"Holder.strategy.gone",
		]);
	});

	it("resolves a member written in a function's parameter or return type", () => {
		const fn: Item = {
			...functionItem("fr"),
			excerptTokens: [
				{ kind: "Content", text: "export declare function fr(o: " },
				{ kind: "Content", text: "{ readonly timeout: number }" },
				{ kind: "Content", text: "): " },
				{ kind: "Content", text: "{ readonly out: 1 }" },
			],
			returnTypeTokenRange: { startIndex: 3, endIndex: 4 },
			parameters: [{ parameterName: "o", parameterTypeTokenRange: { startIndex: 1, endIndex: 2 }, isOptional: false }],
		};
		const user = interfaceItem("User", ["fr.timeout", "fr.out", "fr.gone", "fr.out.gone"]);
		assert.deepStrictEqual(targets([["", [fn, user]]]), ["fr.gone", "fr.out.gone"]);
	});

	/** A class whose `extends` clause is `base`, a reference to `reference`. */
	const classItem = (name: string, base: string, reference: string, members: ReadonlyArray<Item> = []): Item => ({
		kind: "Class",
		name,
		canonicalReference: `pkg!${name}:class`,
		docComment: docOf([]),
		excerptTokens: [
			{ kind: "Content", text: `export declare class ${name} extends ` },
			{ kind: "Reference", text: base, canonicalReference: reference },
			{ kind: "Content", text: " " },
		],
		fileUrlPath: `src/${name}.ts`,
		releaseTag: "Public",
		isAbstract: false,
		preserveMemberOrder: false,
		members,
		extendsTokenRange: { startIndex: 1, endIndex: 2 },
		implementsTokenRanges: [],
	});
	const extending = (item: Item, reference: string): Item => ({
		...item,
		excerptTokens: [
			{ kind: "Content", text: `export interface ${item.name} extends ` },
			{ kind: "Reference", text: "Base", canonicalReference: reference },
		],
		extendsTokenRanges: [{ startIndex: 1, endIndex: 2 }],
	});
	const fooBase: Item = {
		kind: "Variable",
		name: "Foo_base",
		canonicalReference: "pkg!~Foo_base:var",
		docComment: "",
		excerptTokens: [
			{ kind: "Content", text: "Foo_base: " },
			{ kind: "Reference", text: "Schema.Class", canonicalReference: "effect!Class:interface" },
			{ kind: "Content", text: "<Foo, Schema.Struct<{\n readonly a: Schema.Struct<{ readonly deep: 1 }>;\n}>, {}>" },
		],
		fileUrlPath: "src/Foo.ts",
		isReadonly: true,
		releaseTag: "Public",
		variableTypeTokenRange: { startIndex: 1, endIndex: 3 },
	};

	it("resolves a member inherited through a chain of bases, one an unexported constant", () => {
		const items = [
			fooBase,
			classItem("Foo", "Foo_base", "pkg!~Foo_base", [propertyItem("own")]),
			classItem("Bar", "Foo", "pkg!Foo:class"),
			// Its own `a` hides the inherited one, which has a member.
			classItem("Hides", "Foo", "pkg!Foo:class", [propertyItem("a")]),
			interfaceItem("User", ["Foo.a", "Foo.a.deep", "Foo.zed", "Foo.deep"]),
			interfaceItem("Second", ["Bar.a", "Bar.own", "Bar.zed", "Hides.a", "Hides.a.deep"]),
		];
		assert.deepStrictEqual(targets([["", items]]), ["Bar.zed", "Hides.a.deep", "Foo.zed", "Foo.deep"]);
	});

	it("resolves a member an interface inherits from one inside a namespace", () => {
		const inner = extending(interfaceItem("Inner"), "pkg!Vault.Options:interface");
		const outer = extending(interfaceItem("Outer"), "pkg!Vault.Inner:interface");
		const vault = namespaceItem("Vault", [interfaceItem("Options", [], [propertyItem("path")]), inner]);
		const user = interfaceItem("User", ["Outer.path", "Vault.Inner.path", "Outer.gone"]);
		assert.deepStrictEqual(targets([["", [vault, outer, user]]]), ["Outer.gone"]);
	});

	it("reports no member of what extends another package's class, whose members it cannot know", () => {
		const items = [
			classItem("Far", "Elsewhere", "other!Elsewhere:class", [propertyItem("own")]),
			classItem("Near", "Far", "pkg!Far:class"),
			extending(interfaceItem("Global"), "!Error:interface"),
			interfaceItem("User", ["Far.inherited", "Near.inherited", "Global.message", "Far.own.gone"]),
		];
		assert.deepStrictEqual(targets([["", items]]), ["Far.own.gone"]);
	});

	it("calls a member dead when the bases lead back to where they started, or are not in the model", () => {
		const items = [
			classItem("Left", "Right", "pkg!Right:class"),
			classItem("Right", "Left", "pkg!Left:class", [propertyItem("r")]),
			classItem("Trimmed", "Hush", "pkg!Hush:class"),
			interfaceItem("User", ["Left.r", "Left.gone", "Trimmed.gone"]),
		];
		assert.deepStrictEqual(targets([["", items]]), ["Left.gone", "Trimmed.gone"]);
	});

	it("checks the comments the model has no item for, once each", () => {
		const nested = (text: string, line: number, fields: Partial<LocatedComment> = {}): LocatedComment => ({
			text,
			modelled: [],
			path: ["a"],
			file: "/p/dist/open.d.ts",
			line,
			column: 0,
			origin: { file: "/p/src/open.ts", line: line + 10, column: 1 },
			...fields,
		});
		const open = functionItem("open");
		// The same declaration from the namespace, where `Options` is a name, and from another entry's own exports.
		const entries: Entries = [
			["", [namespaceItem("Vault", [open, interfaceItem("Options")])]],
			["testing", [functionItem("stub")]],
		];
		const path = write(entries);
		const asked: Array<ReadonlyArray<string>> = [];
		const found = checkLinks({
			modelPath: path,
			packageName: "pkg",
			nestedComments: (...at) => {
				asked.push(at);
				if (at[2] === "Options") {
					return [
						// `hush` is trimmed from the model, so its comments are not published.
						nested("/** {@link gone} */", 9, { modelled: ["hush"] }),
					];
				}
				return [
					nested("/** {@link Options}, {@link Vault.open} and {@link gone}. */", 3),
					nested("/** T.\n *\n * @privateRemarks\n * {@link gone}\n */", 5),
				];
			},
		});
		assert.deepStrictEqual(asked, [
			[".", "src/open.ts", "open"],
			[".", "src/Options.ts", "Options"],
			["./testing", "src/stub.ts", "stub"],
		]);
		const at = { file: "/p/src/open.ts", line: 13, column: 1 };
		// `stub` answers the same comments, where `Options` is not in reach. `gone` is still one finding.
		assert.deepStrictEqual(
			found.map(({ target, file, line, column }) => ({ target, file, line, column })),
			[
				{ target: "gone", ...at },
				{ target: "Options", ...at },
			],
		);
	});

	it("names the root's item for a comment another entry holds under another name", () => {
		const renamed = { ...functionItem("cfg"), name: "renamed", canonicalReference: "pkg/testing!renamed:function(1)" };
		const found = checkLinks({
			modelPath: write([
				["", [functionItem("cfg")]],
				["testing", [renamed]],
			]),
			packageName: "pkg",
			nestedComments: () => [
				{ text: "/** {@link gone} */", modelled: [], path: ["field"], file: "/p/dist/cfg.d.ts", line: 1, column: 0 },
			],
		});
		assert.deepStrictEqual(
			found.map(({ item }) => item),
			["cfg().field"],
		);
	});

	it("reads a link inside a namespace from that module too", () => {
		// `Vault.path` is the interface's, though from outside `Vault` is the namespace.
		const vault = interfaceItem("Vault", ["Vault.path", "open", "Vault.gone"], [propertyItem("path")]);
		const outside = interfaceItem("User", ["Vault.path", "Vault.Vault.path"]);
		assert.deepStrictEqual(check([["", [namespaceItem("Vault", [vault, functionItem("open")]), outside]]]), [
			{ item: "User", target: "Vault.path", file: "src/User.ts" },
			{ item: "Vault.Vault", target: "Vault.gone", file: "src/Vault.ts" },
		]);
	});

	it("checks the package's own comment", () => {
		const entries: Entries = [["", [interfaceItem("Vault")]]];
		const path = write(entries, docOf(["Vault", "gone"]).replace("@public", "@packageDocumentation"));
		assert.deepStrictEqual(checkLinks({ modelPath: path, packageName: "pkg" }), [{ item: "pkg", target: "gone" }]);
	});

	it("reports a declaration two entries hold once", () => {
		const user = interfaceItem("User", ["gone"]);
		assert.lengthOf(
			check([
				["", [user]],
				["testing", [user]],
			]),
			1,
		);
	});
});
