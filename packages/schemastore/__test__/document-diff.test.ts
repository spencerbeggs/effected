import { assert, describe, it } from "@effect/vitest";
import * as DocumentDiff from "../src/DocumentDiff.js";

const base = {
	$schema: "http://json-schema.org/draft-07/schema#",
	$id: "https://example.com/x.schema.json",
	type: "object",
	properties: {
		name: { type: "string", description: "The name" },
	},
	required: ["name"],
};

describe("DocumentDiff", () => {
	describe("classify", () => {
		it("answers none for structurally identical documents", () => {
			assert.strictEqual(DocumentDiff.classify(base, structuredClone(base)), "none");
		});

		it("answers none when only object key ORDER differs — a formatter may sort keys", () => {
			const reordered = {
				required: ["name"],
				properties: { name: { description: "The name", type: "string" } },
				type: "object",
				$id: "https://example.com/x.schema.json",
				$schema: "http://json-schema.org/draft-07/schema#",
			};
			assert.strictEqual(DocumentDiff.classify(base, reordered), "none");
		});

		it("answers contract when ARRAY order differs — element order is data, not formatting", () => {
			const a = { type: "object", required: ["a", "b"] };
			const b = { type: "object", required: ["b", "a"] };
			assert.strictEqual(DocumentDiff.classify(a, b), "contract");
		});

		it("answers annotations when only a description's wording changed", () => {
			const reworded = structuredClone(base);
			reworded.properties.name.description = "The package name, as published";
			assert.strictEqual(DocumentDiff.classify(base, reworded), "annotations");
		});

		it("answers annotations for title and $comment", () => {
			assert.strictEqual(
				DocumentDiff.classify({ type: "string", title: "A" }, { type: "string", title: "B" }),
				"annotations",
			);
			assert.strictEqual(
				DocumentDiff.classify({ type: "string", $comment: "A" }, { type: "string", $comment: "B" }),
				"annotations",
			);
		});

		it("answers annotations for a declared non-standard family keyword", () => {
			// KeywordFamilies owns this set; the diff must not carry its own copy.
			const a = { type: "string", markdownDescription: "**A**", "x-taplo": { hidden: true } };
			const b = { type: "string", markdownDescription: "**B**", "x-taplo": { hidden: true } };
			assert.strictEqual(DocumentDiff.classify(a, b), "annotations");
		});

		it("answers annotations for an x-ai-hint-only change, and contract when required also changes", () => {
			const a = {
				type: "object",
				properties: { name: { type: "string", "x-ai-hint": "the display name" } },
				required: ["name"],
			};
			const annotationOnly = {
				type: "object",
				properties: { name: { type: "string", "x-ai-hint": "a different hint" } },
				required: ["name"],
			};
			const contractToo = {
				type: "object",
				properties: { name: { type: "string", "x-ai-hint": "a different hint" } },
				required: [],
			};
			assert.strictEqual(DocumentDiff.classify(a, annotationOnly), "annotations");
			assert.strictEqual(DocumentDiff.classify(a, contractToo), "contract");
		});

		it("answers annotations when an annotation keyword is added or removed outright", () => {
			const withDescription = { type: "string", description: "A" };
			assert.strictEqual(DocumentDiff.classify({ type: "string" }, withDescription), "annotations");
			assert.strictEqual(DocumentDiff.classify(withDescription, { type: "string" }), "annotations");
		});

		// The keyword-position mutant: `description` as a PROPERTY NAME is data.
		it("answers contract when a property NAMED description changes — position awareness", () => {
			const a = { type: "object", properties: { description: { type: "string" } } };
			const b = { type: "object", properties: { description: { type: "number" } } };
			assert.strictEqual(DocumentDiff.classify(a, b), "contract");
		});

		it("answers contract when a property is added or removed", () => {
			const extra = structuredClone(base) as Record<string, unknown> & { properties: Record<string, unknown> };
			extra.properties.version = { type: "string" };
			assert.strictEqual(DocumentDiff.classify(base, extra), "contract");
			assert.strictEqual(DocumentDiff.classify(extra, base), "contract");
		});

		it("answers contract when an assertion keyword changes", () => {
			const loosened = structuredClone(base);
			loosened.required = [];
			assert.strictEqual(DocumentDiff.classify(base, loosened), "contract");
		});

		it("answers contract for default and examples — annotations in the spec, but consumers act on them", () => {
			assert.strictEqual(
				DocumentDiff.classify({ type: "string", default: "a" }, { type: "string", default: "b" }),
				"contract",
			);
			assert.strictEqual(
				DocumentDiff.classify({ type: "string", examples: ["a"] }, { type: "string", examples: ["b"] }),
				"contract",
			);
		});

		it("contract dominates annotations when both changed", () => {
			const both = structuredClone(base);
			both.properties.name.description = "reworded";
			both.required = [];
			assert.strictEqual(DocumentDiff.classify(base, both), "contract");
		});

		it("descends composition keywords and $defs", () => {
			const a = { allOf: [{ type: "string", description: "A" }], $defs: { X: { type: "string" } } };
			const annotated = { allOf: [{ type: "string", description: "B" }], $defs: { X: { type: "string" } } };
			const contract = { allOf: [{ type: "string", description: "A" }], $defs: { X: { type: "number" } } };
			assert.strictEqual(DocumentDiff.classify(a, annotated), "annotations");
			assert.strictEqual(DocumentDiff.classify(a, contract), "contract");
		});

		it("descends the tuple form of items, and a length change is a contract change", () => {
			const a = { type: "array", items: [{ type: "string", description: "A" }] };
			const b = { type: "array", items: [{ type: "string", description: "B" }] };
			const longer = { type: "array", items: [{ type: "string", description: "A" }, { type: "number" }] };
			assert.strictEqual(DocumentDiff.classify(a, b), "annotations");
			assert.strictEqual(DocumentDiff.classify(a, longer), "contract");
		});

		it("treats the array form of dependencies as data and the schema form as a schema", () => {
			const arrayForm = { dependencies: { a: ["b"] } };
			assert.strictEqual(DocumentDiff.classify(arrayForm, { dependencies: { a: ["c"] } }), "contract");
			assert.strictEqual(
				DocumentDiff.classify(
					{ dependencies: { a: { description: "A" } } },
					{ dependencies: { a: { description: "B" } } },
				),
				"annotations",
			);
		});

		it("handles Draft-07 boolean schemas as leaves", () => {
			assert.strictEqual(
				DocumentDiff.classify({ additionalProperties: false }, { additionalProperties: false }),
				"none",
			);
			assert.strictEqual(
				DocumentDiff.classify({ additionalProperties: false }, { additionalProperties: true }),
				"contract",
			);
		});

		it("stays total on hostile nesting, reporting the difference rather than throwing", () => {
			const deep = (depth: number, leaf: unknown): unknown => {
				let node: unknown = leaf;
				for (let index = 0; index < depth; index += 1) {
					node = { type: "object", properties: { nested: node } };
				}
				return node;
			};
			const a = deep(400, { type: "string" });
			const b = deep(400, { type: "number" });
			assert.strictEqual(DocumentDiff.classify(a, structuredClone(a) as unknown), "none");
			assert.strictEqual(DocumentDiff.classify(a, b), "contract");
		});
	});

	describe("changes", () => {
		const entry = (path: string, keyword: string, kind: string, change: string, family?: string) => ({
			path,
			keyword,
			kind,
			change,
			...(family !== undefined ? { family } : {}),
		});
		const plain = (list: ReturnType<typeof DocumentDiff.changes>) => list.entries.map((change) => ({ ...change }));

		it("answers no entries for documents equal in content", () => {
			const list = DocumentDiff.changes(base, structuredClone(base));
			assert.strictEqual(list.total, 0);
			assert.lengthOf(list.entries, 0);
		});

		it("names every lost annotation of a property, and examples as a contract change", () => {
			const before = {
				type: "object",
				properties: {
					branch: { type: "string", title: "Branch", description: "The branch", examples: ["main"] },
				},
			};
			const after = { type: "object", properties: { branch: { type: "string" } } };
			assert.deepStrictEqual(plain(DocumentDiff.changes(before, after)), [
				entry("/properties/branch/title", "title", "annotation", "removed"),
				entry("/properties/branch/description", "description", "annotation", "removed"),
				entry("/properties/branch/examples", "examples", "contract", "removed"),
			]);
		});

		it("reports an annotation-only difference with only annotation entries, and classify agrees", () => {
			const before = { type: "string", title: "A", "x-ai-hint": "old" };
			const after = { type: "string", title: "B", "x-ai-hint": "new", markdownDescription: "**B**" };
			assert.deepStrictEqual(plain(DocumentDiff.changes(before, after)), [
				entry("/title", "title", "annotation", "changed"),
				entry("/x-ai-hint", "x-ai-hint", "annotation", "changed", "ai"),
				entry("/markdownDescription", "markdownDescription", "annotation", "added", "vscode"),
			]);
			assert.strictEqual(DocumentDiff.classify(before, after), "annotations");
		});

		it("reports a property added to a schema map under its map keyword", () => {
			const after = structuredClone(base) as typeof base & { properties: Record<string, unknown> };
			after.properties.age = { type: "number" };
			assert.deepStrictEqual(plain(DocumentDiff.changes(base, after)), [
				entry("/properties/age", "properties", "contract", "added"),
			]);
		});

		it("reports a flipped boolean schema at its position, and an array length change whole", () => {
			assert.deepStrictEqual(
				plain(DocumentDiff.changes({ additionalProperties: false }, { additionalProperties: true })),
				[entry("/additionalProperties", "additionalProperties", "contract", "changed")],
			);
			assert.deepStrictEqual(plain(DocumentDiff.changes({ anyOf: [{}] }, { anyOf: [{}, {}] })), [
				entry("/anyOf", "anyOf", "contract", "changed"),
			]);
		});

		it("escapes ~ and / in a pointer segment (RFC 6901)", () => {
			const before = { properties: { "a/b~c": { type: "string", description: "x" } } };
			const after = { properties: { "a/b~c": { type: "string" } } };
			assert.deepStrictEqual(plain(DocumentDiff.changes(before, after)), [
				entry("/properties/a~1b~0c/description", "description", "annotation", "removed"),
			]);
		});

		it("caps the entries and still counts every difference", () => {
			const wide = (described: boolean) => ({
				type: "object",
				properties: Object.fromEntries(
					Array.from({ length: 120 }, (_, index) => [
						`p${index}`,
						described ? { type: "string", description: `d${index}` } : { type: "string" },
					]),
				),
			});
			const capped = DocumentDiff.changes(wide(true), wide(false));
			assert.lengthOf(capped.entries, 50);
			assert.strictEqual(capped.total, 120);
			const three = DocumentDiff.changes(wide(true), wide(false), { limit: 3 });
			assert.lengthOf(three.entries, 3);
			assert.strictEqual(three.total, 120);
			assert.strictEqual(DocumentDiff.changes(wide(true), wide(false), { limit: 0 }).entries.length, 0);
		});

		it("refuses a limit that is not a non-negative integer", () => {
			for (const limit of [-1, 2.5, Number.NaN]) {
				assert.throws(() => DocumentDiff.changes({}, {}, { limit }), RangeError);
			}
		});

		it("agrees with classify on every shape it reports", () => {
			const pairs: ReadonlyArray<readonly [unknown, unknown]> = [
				[base, structuredClone(base)],
				[
					{ type: "string", title: "A" },
					{ type: "string", title: "B" },
				],
				[
					{ type: "object", required: ["a"] },
					{ type: "object", required: ["b"] },
				],
				[{ dependencies: { a: ["b"] } }, { dependencies: { a: ["c"] } }],
				[{ dependencies: { a: { description: "x" } } }, { dependencies: { a: { description: "y" } } }],
				[{ items: [{ title: "a" }] }, { items: [{ title: "b" }] }],
				[true, false],
			];
			for (const [before, after] of pairs) {
				const list = DocumentDiff.changes(before, after);
				const derived =
					list.total === 0
						? "none"
						: list.entries.some((change) => change.kind === "contract")
							? "contract"
							: "annotations";
				assert.strictEqual(derived, DocumentDiff.classify(before, after), JSON.stringify([before, after]));
			}
		});

		it("stays total on hostile nesting, with one contract entry past the cap", () => {
			const deep = (depth: number, leaf: unknown): unknown => {
				let node: unknown = leaf;
				for (let index = 0; index < depth; index += 1) {
					node = { type: "object", properties: { nested: node } };
				}
				return node;
			};
			const list = DocumentDiff.changes(deep(400, { type: "string" }), deep(400, { type: "number" }));
			assert.strictEqual(list.total, 1);
			assert.strictEqual(list.entries[0]?.kind, "contract");
		});
	});

	describe("isAnnotationKeyword", () => {
		it("covers the documentation keywords and the declared families, and nothing else", () => {
			for (const key of [
				"title",
				"description",
				"$comment",
				"markdownDescription",
				"x-taplo",
				"x-tombi-toml-version",
				"x-ai-hint",
			]) {
				assert.isTrue(DocumentDiff.isAnnotationKeyword(key), key);
			}
			for (const key of ["type", "required", "default", "examples", "readOnly", "writeOnly", "properties"]) {
				assert.isFalse(DocumentDiff.isAnnotationKeyword(key), key);
			}
		});
	});
});
