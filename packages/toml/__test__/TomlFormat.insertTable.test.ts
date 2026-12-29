// TomlFormat.insertTable: a new `[a.b]` table spliced into existing text as
// one zero-length edit. These tests pin the placement rule (after the last
// table of the deepest existing group the new table belongs to, after that
// table's attached trailing comments, one blank line each side), the `after`
// override, the typed refusals, and that every result reparses with the
// table at its path.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import { Toml, TomlParseError } from "../src/Toml.js";
import * as TomlEdit from "../src/TomlEdit.js";
import * as TomlFormat from "../src/TomlFormat.js";

const K = { k: 1 } as const;

/** Insert, apply, and prove the result reparses. */
const inserted = (
	text: string,
	path: ReadonlyArray<string>,
	entries: Readonly<Record<string, unknown>>,
	options?: TomlFormat.InsertTableOptions,
) =>
	Effect.gen(function* () {
		const out = yield* TomlFormat.insertTableToString(text, path, entries, options);
		yield* Toml.parse(out);
		return out;
	});

/** Flip a failing insert and return its diagnostic code. */
const refusal = (
	text: string,
	path: ReadonlyArray<string>,
	entries: Readonly<Record<string, unknown>>,
	options?: TomlFormat.InsertTableOptions,
) =>
	Effect.gen(function* () {
		const error = yield* Effect.flip(TomlFormat.insertTable(text, path, entries, options));
		assert.instanceOf(error, TomlFormat.TomlModificationError);
		return (error as TomlFormat.TomlModificationError).diagnostic.code;
	});

const after = (path: ReadonlyArray<string>) => TomlFormat.InsertTableOptions.make({ after: path });

describe("TomlFormat.insertTable", () => {
	describe("placement", () => {
		it.effect("after the parent's section when it has no sub-tables", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* inserted("[a]\nx = 1\n", ["a", "b"], K), "[a]\nx = 1\n\n[a.b]\nk = 1\n");
			}),
		);

		it.effect("after the last sibling table, before an unrelated table", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("[a]\nx = 1\n\n[a.c]\ny = 2\n\n[z]\nq = 3\n", ["a", "b"], K),
					"[a]\nx = 1\n\n[a.c]\ny = 2\n\n[a.b]\nk = 1\n\n[z]\nq = 3\n",
				);
			}),
		);

		it.effect("after the last descendant of the group, however deep", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("[a]\n[a.c.d]\ne = 1\n[z]\n", ["a", "b"], K),
					"[a]\n[a.c.d]\ne = 1\n\n[a.b]\nk = 1\n\n[z]\n",
				);
			}),
		);

		it.effect("after the last table's directly attached trailing comments", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("[a]\nx = 1\n# about x\n#   more\n\n[z]\n", ["a", "b"], K),
					"[a]\nx = 1\n# about x\n#   more\n\n[a.b]\nk = 1\n\n[z]\n",
				);
			}),
		);

		it.effect("attached comments at the end of the document come before the new table", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("[a]\nx = 1\n# end\n", ["a", "b"], K),
					"[a]\nx = 1\n# end\n\n[a.b]\nk = 1\n",
				);
			}),
		);

		it.effect("a comment run touching the next header belongs to that header", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("[a]\nx = 1\n# about z\n[z]\n", ["a", "b"], K),
					"[a]\nx = 1\n\n[a.b]\nk = 1\n\n# about z\n[z]\n",
				);
			}),
		);

		it.effect('comments: "anchor" keeps a comment run touching the next header with the table above', () =>
			Effect.gen(function* () {
				const options = TomlFormat.InsertTableOptions.make({ comments: "anchor" });
				assert.strictEqual(
					yield* inserted("[a]\nx = 1\n# about x\n# more\n[z]\n", ["a", "b"], K, options),
					"[a]\nx = 1\n# about x\n# more\n\n[a.b]\nk = 1\n\n[z]\n",
				);
			}),
		);

		it.effect('comments: "next" is the default spelled out', () =>
			Effect.gen(function* () {
				const text = "[a]\nx = 1\n# about z\n[z]\n";
				const spelled = yield* inserted(text, ["a", "b"], K, TomlFormat.InsertTableOptions.make({ comments: "next" }));
				assert.strictEqual(spelled, yield* inserted(text, ["a", "b"], K));
			}),
		);

		it.effect('comments: "anchor" changes nothing where the run is not touching a header', () =>
			Effect.gen(function* () {
				const options = TomlFormat.InsertTableOptions.make({ comments: "anchor" });
				// Ended by a blank line: the anchor's under either value.
				assert.strictEqual(
					yield* inserted("[a]\nx = 1\n# about x\n\n[z]\n", ["a", "b"], K, options),
					"[a]\nx = 1\n# about x\n\n[a.b]\nk = 1\n\n[z]\n",
				);
				// After a blank line: belongs to what follows under either value.
				assert.strictEqual(
					yield* inserted("[a]\nx = 1\n\n# z notes\n[z]\n", ["a", "b"], K, options),
					"[a]\nx = 1\n\n[a.b]\nk = 1\n\n# z notes\n[z]\n",
				);
				// End of document.
				assert.strictEqual(
					yield* inserted("[a]\nx = 1\n# end\n", ["a", "b"], K, options),
					"[a]\nx = 1\n# end\n\n[a.b]\nk = 1\n",
				);
			}),
		);

		it.effect('comments: "anchor" composes with after and CRLF', () =>
			Effect.gen(function* () {
				const options = TomlFormat.InsertTableOptions.make({ comments: "anchor", after: ["a"] });
				assert.strictEqual(
					yield* inserted("[a]\r\nx = 1\r\n# about x\r\n[z]\r\n", ["n"], K, options),
					"[a]\r\nx = 1\r\n# about x\r\n\r\n[n]\r\nk = 1\r\n\r\n[z]\r\n",
				);
			}),
		);

		it.effect("comments after a blank line stay with what follows them", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("[a]\nx = 1\n\n# z notes\n[z]\n", ["a", "b"], K),
					"[a]\nx = 1\n\n[a.b]\nk = 1\n\n# z notes\n[z]\n",
				);
			}),
		);

		it.effect("a top-level table goes after the last table in the document", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("title = 1\n\n[z]\nq = 2\n", ["new"], K),
					"title = 1\n\n[z]\nq = 2\n\n[new]\nk = 1\n",
				);
			}),
		);

		it.effect("with no table to follow, at the end of the document", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* inserted("title = 1\n", ["new"], K), "title = 1\n\n[new]\nk = 1\n");
				assert.strictEqual(yield* inserted("q = 1\n\n[z]\n", ["p", "t"], K), "q = 1\n\n[z]\n\n[p.t]\nk = 1\n");
			}),
		);

		it.effect("an empty document gets the table with no blank line before it", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* inserted("", ["new"], K), "[new]\nk = 1\n");
			}),
		);

		it.effect("terminates a last line that has no newline", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* inserted("a = 1", ["new"], K), "a = 1\n\n[new]\nk = 1\n");
			}),
		);

		it.effect("does not add a second blank line where the document already ends with one", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* inserted("a = 1\n\n", ["new"], K), "a = 1\n\n[new]\nk = 1\n");
			}),
		);

		it.effect("a missing parent falls back to the deepest existing ancestor's group", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("[a]\nx = 1\n\n[z]\n", ["a", "m", "t"], K),
					"[a]\nx = 1\n\n[a.m.t]\nk = 1\n\n[z]\n",
				);
			}),
		);

		it.effect("a parent created by dotted keys groups with the section that defines it", () =>
			Effect.gen(function* () {
				const out = yield* inserted("[s]\na.x = 1\n\n[z]\n", ["s", "a", "b"], K);
				assert.strictEqual(out, "[s]\na.x = 1\n\n[s.a.b]\nk = 1\n\n[z]\n");
				assert.deepStrictEqual(yield* Toml.parse(out), { s: { a: { x: 1, b: { k: 1 } } }, z: {} });
			}),
		);

		it.effect("an implicitly created table can be defined explicitly", () =>
			Effect.gen(function* () {
				const out = yield* inserted("[a.b.c]\nv = 1\n", ["a", "b"], K);
				assert.strictEqual(out, "[a.b.c]\nv = 1\n\n[a.b]\nk = 1\n");
				assert.deepStrictEqual(yield* Toml.parse(out), { a: { b: { c: { v: 1 }, k: 1 } } });
			}),
		);

		it.effect("under an array of tables, the table joins the LAST element", () =>
			Effect.gen(function* () {
				const out = yield* inserted('[[srv]]\nname = "a"\n\n[[srv]]\nname = "b"\n\n[other]\n', ["srv", "db"], K);
				assert.strictEqual(out, '[[srv]]\nname = "a"\n\n[[srv]]\nname = "b"\n\n[srv.db]\nk = 1\n\n[other]\n');
				assert.deepStrictEqual(yield* Toml.parse(out), {
					srv: [{ name: "a" }, { name: "b", db: { k: 1 } }],
					other: {},
				});
			}),
		);

		it.effect("never groups with an earlier array-of-tables element's sub-table", () =>
			Effect.gen(function* () {
				const out = yield* inserted('[[srv]]\n[srv.x]\na = 1\n\n[[srv]]\nname = "b"\n', ["srv", "x", "y"], K);
				assert.strictEqual(out, '[[srv]]\n[srv.x]\na = 1\n\n[[srv]]\nname = "b"\n\n[srv.x.y]\nk = 1\n');
				assert.deepStrictEqual(yield* Toml.parse(out), {
					srv: [{ x: { a: 1 } }, { name: "b", x: { y: { k: 1 } } }],
				});
			}),
		);

		it.effect("inherits the document's dominant CRLF newline", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("[a]\r\nx = 1\r\n", ["a", "b"], K),
					"[a]\r\nx = 1\r\n\r\n[a.b]\r\nk = 1\r\n",
				);
			}),
		);

		it.effect("options.newline overrides the inherited newline", () =>
			Effect.gen(function* () {
				const out = yield* inserted("a = 1\n", ["t"], K, TomlFormat.InsertTableOptions.make({ newline: "\r\n" }));
				assert.strictEqual(out, "a = 1\n\r\n[t]\r\nk = 1\r\n");
			}),
		);
	});

	describe("after", () => {
		it.effect("places the table after the named table", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("[a]\n\n[b]\n\n[c]\n", ["n"], K, after(["a"])),
					"[a]\n\n[n]\nk = 1\n\n[b]\n\n[c]\n",
				);
			}),
		);

		it.effect("places the table after every table beneath the named one", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* inserted("[a]\n[a.x]\n[b]\n", ["n"], K, after(["a"])),
					"[a]\n[a.x]\n\n[n]\nk = 1\n\n[b]\n",
				);
			}),
		);

		it.effect("a missing `after` table fails typed", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("[a]\n", ["n"], K, after(["nope"])), "DottedKeyConflict");
			}),
		);

		it.effect("an `after` naming a value fails typed", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("v = 1\n[a]\n", ["n"], K, after(["v"])), "DottedKeyConflict");
			}),
		);

		it.effect("an empty `after` fails typed", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("[a]\n", ["n"], K, after([])), "DottedKeyConflict");
			}),
		);

		it.effect("an `after` before the array-of-tables element the path joins fails typed", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* refusal("[[srv]]\n\n[z]\n\n[[srv]]\n", ["srv", "x"], {}, after(["z"])),
					"ArrayOfTablesConflict",
				);
			}),
		);
	});

	describe("rendering", () => {
		it.effect("renders entries through the stringifier, sub-tables and arrays of tables included", () =>
			Effect.gen(function* () {
				const entries = {
					name: "x y",
					"key with space": true,
					arr: [1, 2],
					nested: { deep: 1 },
					list: [{ i: 1 }, { i: 2 }],
				};
				const out = yield* inserted("", ["t"], entries);
				assert.strictEqual(
					out,
					'[t]\nname = "x y"\n"key with space" = true\narr = [1, 2]\n\n[t.nested]\ndeep = 1\n\n[[t.list]]\ni = 1\n\n[[t.list]]\ni = 2\n',
				);
				assert.deepStrictEqual(yield* Toml.parse(out), { t: entries });
			}),
		);

		it.effect("quotes header segments that are not bare keys", () =>
			Effect.gen(function* () {
				const out = yield* inserted("", ["a b", "c.d", ""], {});
				assert.strictEqual(out, '["a b"."c.d".""]\n');
				assert.deepStrictEqual(yield* Toml.parse(out), { "a b": { "c.d": { "": {} } } });
			}),
		);

		it.effect("an empty entries record renders a bare header", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* inserted("[a]\n", ["a", "b"], {}), "[a]\n\n[a.b]\n");
			}),
		);
	});

	describe("refusals", () => {
		it.effect("the table already exists", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("[a]\n", ["a"], K), "TableRedefined");
				assert.strictEqual(yield* refusal("[a]\n[a.b]\n", ["a", "b"], K), "TableRedefined");
			}),
		);

		it.effect("an array of tables of that name exists", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("[[a]]\n", ["a"], K), "ArrayOfTablesConflict");
			}),
		);

		it.effect("a key of that name holds a value", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("a = 1\n", ["a"], K), "DuplicateKey");
				assert.strictEqual(yield* refusal("[t]\na = { x = 1 }\n", ["t", "a"], K), "DuplicateKey");
			}),
		);

		it.effect("a table of that name was created by dotted keys", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("a.b = 1\n", ["a"], K), "DottedKeyConflict");
			}),
		);

		it.effect("an entry collides with a sub-table of the implicit table it defines", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("[a.b.c]\n", ["a", "b"], { c: 1 }), "DuplicateKey");
			}),
		);

		it.effect("the parent is an inline table", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("a = { b = 1 }\n", ["a", "c"], K), "InlineTableExtended");
				assert.strictEqual(yield* refusal("[t]\na = { b = 1 }\n", ["t", "a", "c", "d"], K), "InlineTableExtended");
			}),
		);

		it.effect("the parent is a scalar or an inline array", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("a = 1\n", ["a", "c"], K), "DottedKeyConflict");
				assert.strictEqual(yield* refusal("a = [1]\n", ["a", "c"], K), "DottedKeyConflict");
			}),
		);

		it.effect("an empty path fails typed", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("a = 1\n", [], K), "DottedKeyConflict");
			}),
		);

		it.effect("a path past the nesting cap fails typed", () =>
			Effect.gen(function* () {
				assert.strictEqual(
					yield* refusal(
						"",
						Array.from({ length: 300 }, () => "a"),
						K,
					),
					"NestingDepthExceeded",
				);
			}),
		);

		it.effect("entries TOML cannot hold fail typed", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("", ["t"], { nope: null }), "UnsupportedValue");
				assert.strictEqual(
					yield* refusal("", ["t"], [1] as unknown as Readonly<Record<string, unknown>>),
					"UnsupportedValue",
				);
			}),
		);

		it.effect("a source that does not parse fails with TomlParseError", () =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(TomlFormat.insertTable("a = ", ["t"], K));
				assert.instanceOf(error, TomlParseError);
			}),
		);

		it.effect("a semantically invalid source fails with its stored diagnostic", () =>
			Effect.gen(function* () {
				assert.strictEqual(yield* refusal("a = 1\na = 2\n", ["t"], K), "DuplicateKey");
			}),
		);
	});

	describe("fidelity", () => {
		it("is one zero-length edit, so every other byte is kept", () => {
			const text = "# head\n[a]  # trailing\nx=1\n\n\n[z]\n";
			const result = TomlFormat.insertTableResult(text, ["a", "b"], K);
			assert.isTrue(Result.isSuccess(result));
			if (Result.isSuccess(result)) {
				assert.lengthOf(result.success, 1);
				const [edit] = result.success;
				assert.strictEqual(edit.length, 0);
				const out = TomlEdit.applyAll(text, result.success);
				assert.strictEqual(out.slice(0, edit.offset) + out.slice(edit.offset + edit.content.length), text);
			}
		});

		it("the Result form agrees with the Effect form", () => {
			const result = TomlFormat.insertTableToStringResult("[a]\n", ["a", "b"], K);
			assert.deepStrictEqual(result, Result.succeed("[a]\n\n[a.b]\nk = 1\n"));
		});
	});
});
