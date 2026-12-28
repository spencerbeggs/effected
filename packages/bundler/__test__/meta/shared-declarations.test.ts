import { assert, describe, it } from "@effect/vitest";
import type { EntryExports, ExportedName, ModuleScope } from "../../src/dts/export-graph.js";
import { NAMESPACE_LOCAL } from "../../src/dts/export-graph.js";
import type { SharedDeclarations } from "../../src/meta/shared-declarations.js";
import { collectShared, makeEntryScope, rehomeShared, sharedKey } from "../../src/meta/shared-declarations.js";

const exportsOf = (
	names: ReadonlyArray<ExportedName>,
	namespaces: Readonly<Record<string, string>> = {},
	module = "/d/entry.d.ts",
): EntryExports => ({ module, names, namespaces: new Map(Object.entries(namespaces)), locals: new Map() });

const token = (text: string, canonicalReference?: string) =>
	canonicalReference === undefined ? { kind: "Content", text } : { kind: "Reference", text, canonicalReference };

interface Item {
	readonly kind: string;
	readonly name: string;
	readonly canonicalReference: string;
	readonly fileUrlPath?: string;
	readonly excerptTokens?: ReadonlyArray<ReturnType<typeof token>>;
	readonly members?: ReadonlyArray<Item>;
}

/** A class item declared as `declared`, whose excerpt then names each of `refs`. */
const classItem = (
	canonicalReference: string,
	name: string,
	declared: string,
	file: string,
	refs: ReadonlyArray<string> = [],
): Item => ({
	kind: "Class",
	name,
	canonicalReference,
	fileUrlPath: file,
	excerptTokens: [token(`export declare class ${declared} `), ...refs.map((ref) => token("x", ref))],
	members: [],
});

const namespaceItem = (canonicalReference: string, name: string, members: ReadonlyArray<Item>): Item => ({
	kind: "Namespace",
	name,
	canonicalReference,
	members,
});

/** A merged model of `pkg` with one entry point per key, the root under `""`. */
const modelOf = (entries: Readonly<Record<string, ReadonlyArray<Item>>>): Record<string, unknown> => ({
	kind: "Package",
	canonicalReference: "pkg!",
	members: Object.entries(entries).map(([name, members]) => ({
		kind: "EntryPoint",
		name,
		canonicalReference: name === "" ? "pkg!" : `pkg/${name}!`,
		members,
	})),
});

/** Each item's reference followed by the references its excerpt makes, by entry. */
const refsOf = (model: Record<string, unknown>): Record<string, ReadonlyArray<string>> => {
	const lines = (item: Item): ReadonlyArray<string> => {
		const made = (item.excerptTokens ?? []).flatMap((t) => ("canonicalReference" in t ? [t.canonicalReference] : []));
		return [[item.canonicalReference, ...made].join(" "), ...(item.members ?? []).flatMap(lines)];
	};
	return Object.fromEntries(
		(model.members as ReadonlyArray<Item>).map((entry) => [entry.name, (entry.members ?? []).flatMap(lines)]),
	);
};

const shared = (entries: Readonly<Record<string, readonly [string, ReadonlyArray<string>]>>): SharedDeclarations =>
	new Map(Object.entries(entries).map(([key, [exportPath, path]]) => [key, { exportPath, path }]));

describe("collectShared", () => {
	it("the root's path wins over another entry's", () => {
		const git = { file: "/d/Git.d.ts", local: "Git" };
		const found = collectShared(
			new Map([
				[
					"testing",
					exportsOf([
						{ ...git, path: ["Git"] },
						{ file: "/d/testing.d.ts", local: "fake", path: ["fake"] },
					]),
				],
				["node", exportsOf([{ file: "/d/testing.d.ts", local: "fake", path: ["renamed"] }])],
				["index", exportsOf([{ ...git, path: ["Git", "Git"] }], { Git: "/d/Git.d.ts" })],
			]),
			{ index: ".", testing: "./testing", node: "./node" },
		);
		assert.deepStrictEqual(Object.fromEntries(found), {
			[sharedKey("/d/Git.d.ts", "Git")]: { exportPath: ".", path: ["Git", "Git"] },
			// No root path: the first entry in order has it.
			[sharedKey("/d/testing.d.ts", "fake")]: { exportPath: "./testing", path: ["fake"] },
			[sharedKey("/d/Git.d.ts", NAMESPACE_LOCAL)]: { exportPath: ".", path: ["Git"] },
			// The entry itself.
			[sharedKey("/d/entry.d.ts", NAMESPACE_LOCAL)]: { exportPath: ".", path: [] },
		});
	});

	it("prefers an entry's own name over a namespace's member", () => {
		const git = { file: "/d/Git.d.ts", local: "Git" };
		const found = collectShared(
			new Map([
				[
					"index",
					exportsOf([
						{ ...git, path: ["Ns", "Git"] },
						{ ...git, path: ["Git"] },
					]),
				],
			]),
			{},
		);
		assert.deepStrictEqual(found.get(sharedKey(git.file, git.local)), { exportPath: ".", path: ["Git"] });
	});

	it("shares an entry imported whole, by the root's namespace for it when there is one", () => {
		const whole = (index: EntryExports) =>
			collectShared(
				new Map([
					["index", index],
					["node", exportsOf([], {}, "/d/node.d.ts")],
				]),
				{},
			).get(sharedKey("/d/node.d.ts", NAMESPACE_LOCAL));
		assert.deepStrictEqual(whole(exportsOf([])), { exportPath: "./node", path: [] });
		assert.deepStrictEqual(whole(exportsOf([], { Node: "/d/node.d.ts" })), { exportPath: ".", path: ["Node"] });
	});
});

describe("rehomeShared", () => {
	it("points what an entry imported whole at the entry's own items", () => {
		const root = { ...namespaceItem("pkg/node!~Root:namespace", "Root", []), fileUrlPath: "index" };
		const next = rehomeShared(
			modelOf({
				"": [classItem("pkg!Git:class", "Git", "Git", "Git")],
				node: [
					classItem("pkg/node!use:class", "use", "use", "node", [
						"pkg!~Root.Git:class",
						"pkg!~Root.Git.open:member(1)",
						"pkg!~Root:namespace",
					]),
					root,
				],
			}),
			shared({ "Git#Git": [".", ["Git"]], [sharedKey("index", NAMESPACE_LOCAL)]: [".", []] }),
			"pkg",
			(_, file, name) => sharedKey(file, name === "Root" ? NAMESPACE_LOCAL : name),
		);
		assert.deepStrictEqual(refsOf(next).node, ["pkg/node!use:class pkg!Git:class pkg!Git.open:member(1) pkg!"]);
	});

	it("drops the forgotten copy and rewrites excerpt references", () => {
		const model = modelOf({
			"": [classItem("pkg!Git:class", "Git", "Git", "Git", ["pkg!Git:class"])],
			testing: [
				classItem("pkg/testing!~Git:class", "Git", "Git", "Git", ["pkg!~Git:class"]),
				classItem("pkg/testing!fake:class", "fake", "fake", "testing", ["pkg!~Git:class", "pkg!~Git.open:member(1)"]),
			],
		});
		const before = structuredClone(model);
		assert.deepStrictEqual(refsOf(rehomeShared(model, shared({ "Git#Git": [".", ["Git"]] }), "pkg")), {
			"": ["pkg!Git:class pkg!Git:class"],
			testing: ["pkg/testing!fake:class pkg!Git:class pkg!Git.open:member(1)"],
		});
		assert.deepStrictEqual(model, before);
	});

	it("points at a namespace's member, and cleans the root of the copies a namespace leaves", () => {
		const model = modelOf({
			// The class took the suffix, because the namespace has its name.
			"": [
				classItem("pkg!~Git_2:class", "Git_2", "Git", "Git", ["pkg!Git.Git_2:class"]),
				namespaceItem("pkg!Git:namespace", "Git", [
					classItem("pkg!Git.Git:class", "Git", "Git", "Git", ["pkg!Git.Git_2:class", "pkg!Git.Git_2.open:member(1)"]),
				]),
			],
			testing: [
				classItem("pkg/testing!~Git:class", "Git", "Git", "Git", ["pkg!~Git:class"]),
				classItem("pkg/testing!fake:class", "fake", "fake", "testing", ["pkg!~Git:class"]),
			],
		});
		assert.deepStrictEqual(refsOf(rehomeShared(model, shared({ "Git#Git": [".", ["Git", "Git"]] }), "pkg")), {
			"": ["pkg!Git:namespace", "pkg!Git.Git:class pkg!Git.Git:class pkg!Git.Git.open:member(1)"],
			testing: ["pkg/testing!fake:class pkg!Git.Git:class"],
		});
	});

	it("keeps a forgotten item no entry exports", () => {
		const model = modelOf({
			"": [classItem("pkg!Git:class", "Git", "Git", "Git")],
			testing: [
				classItem("pkg/testing!~Local:class", "Local", "Local", "testing"),
				classItem("pkg/testing!fake:class", "fake", "fake", "testing", ["pkg!~Local:class"]),
			],
		});
		assert.deepStrictEqual(refsOf(rehomeShared(model, shared({ "Git#Git": [".", ["Git"]] }), "pkg")).testing, [
			"pkg/testing!~Local:class",
			"pkg/testing!fake:class pkg/testing!~Local:class",
		]);
	});

	it("drops what only a dropped copy reached, and keeps what the entry reaches itself", () => {
		const model = modelOf({
			"": [
				classItem("pkg!~Git_base:var", "Git_base", "Git_base", "Git"),
				classItem("pkg!~Local:class", "Local", "Local", "Git"),
				classItem("pkg!Git:class", "Git", "Git", "Git", ["pkg!~Git_base", "pkg!~Local:class"]),
			],
			testing: [
				classItem("pkg/testing!~Git_base:var", "Git_base", "Git_base", "Git"),
				classItem("pkg/testing!~Local:class", "Local", "Local", "Git"),
				classItem("pkg/testing!~Git:class", "Git", "Git", "Git", ["pkg!~Git_base", "pkg!~Local:class"]),
				classItem("pkg/testing!fake:class", "fake", "fake", "testing", ["pkg!~Git:class", "pkg!~Local:class"]),
			],
		});
		assert.deepStrictEqual(refsOf(rehomeShared(model, shared({ "Git#Git": [".", ["Git"]] }), "pkg")), {
			"": ["pkg!~Git_base:var", "pkg!~Local:class", "pkg!Git:class pkg!~Git_base pkg!~Local:class"],
			testing: ["pkg/testing!~Local:class", "pkg/testing!fake:class pkg!Git:class pkg/testing!~Local:class"],
		});
	});

	it("keeps two declarations of one name apart", () => {
		const model = modelOf({
			"": [classItem("pkg!Options:class", "Options", "Options", "root")],
			testing: [
				classItem("pkg/testing!~Options_2:class", "Options_2", "Options", "root"),
				classItem("pkg/testing!Options:class", "Options", "Options", "testing"),
				classItem("pkg/testing!both:class", "both", "both", "testing", ["pkg!Options:class", "pkg!~Options_2:class"]),
			],
		});
		const all = shared({ "root#Options": [".", ["Options"]], "testing#Options": ["./testing", ["Options"]] });
		assert.deepStrictEqual(refsOf(rehomeShared(model, all, "pkg")).testing, [
			"pkg/testing!Options:class",
			"pkg/testing!both:class pkg/testing!Options:class pkg!Options:class",
		]);
	});

	it("follows an export to the name the model gives it", () => {
		const model = modelOf({
			// API Extractor names a default export, or one named as a global, by another name than its export's.
			"": [classItem("pkg!Range_2:class", "Range_2", "Range", "Range"), classItem("pkg!D:class", "D", "D", "D")],
			testing: [
				classItem("pkg/testing!~Range_2:class", "Range_2", "Range", "Range"),
				classItem("pkg/testing!~D:class", "D", "D", "D"),
				classItem("pkg/testing!fake:class", "fake", "fake", "testing", ["pkg!~Range_2:class", "pkg!~D:class"]),
			],
		});
		const all = shared({ "Range#Range": [".", ["Range"]], "D#D": [".", ["default"]] });
		assert.deepStrictEqual(refsOf(rehomeShared(model, all, "pkg")).testing, [
			"pkg/testing!fake:class pkg!Range_2:class pkg!D:class",
		]);
	});

	it("keeps a copy whose exported declaration is not in the model", () => {
		const model = modelOf({
			"": [],
			testing: [classItem("pkg/testing!~Git:class", "Git", "Git", "Git")],
		});
		assert.deepStrictEqual(refsOf(rehomeShared(model, shared({ "Git#Git": [".", ["Git"]] }), "pkg")).testing, [
			"pkg/testing!~Git:class",
		]);
	});
});

describe("makeEntryScope", () => {
	const modules: ReadonlyArray<ModuleScope> = [
		{
			file: "/d/testing.d.ts",
			sources: ["/src/testing.ts"],
			declared: new Set(["fake", "Local", "Sub", "Sub_base", "Loose_base"]),
			bases: new Set(["Sub_base"]),
			imported: [
				{ name: "Git", file: "/d/Git.d.ts", local: "Git" },
				{ name: "Git_d_exports", file: "/d/Git.d.ts", local: NAMESPACE_LOCAL },
			],
		},
	];
	const scope = makeEntryScope(modules, exportsOf([{ file: "/d/testing.d.ts", local: "fake", path: ["fake"] }]));

	it("reads a name from the source or the declaration file, with or without API Extractor's suffix", () => {
		for (const file of ["/src/testing.ts", "/d/testing.d.ts"]) {
			assert.deepStrictEqual(scope.candidates(file, "Git_2"), [sharedKey("/d/Git.d.ts", "Git")]);
			assert.deepStrictEqual(scope.candidates(file, "Local"), [sharedKey("/d/testing.d.ts", "Local")]);
			assert.deepStrictEqual(scope.candidates(file, "Git_d_exports"), [sharedKey("/d/Git.d.ts", NAMESPACE_LOCAL)]);
		}
		assert.deepStrictEqual(scope.candidates("/src/testing.ts", "Absent"), []);
		assert.deepStrictEqual(scope.candidates("/elsewhere.ts", "Git"), []);
	});

	it("knows a base constant and what the entry does not export", () => {
		assert.isTrue(scope.isBase("/src/testing.ts", "Sub_base"));
		assert.isTrue(scope.isBase("/src/testing.ts", "Sub_base_2"));
		assert.isFalse(scope.isBase("/src/testing.ts", "Loose_base"));
		assert.isTrue(scope.isUnexported("/src/testing.ts", "Local"));
		assert.isFalse(scope.isUnexported("/src/testing.ts", "fake"));
		assert.isFalse(scope.isUnexported("/src/testing.ts", "Absent"));
	});
});
