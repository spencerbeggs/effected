import { assert, describe, it } from "@effect/vitest";
import * as Markdown from "@effected/markdown/Markdown";
import type * as MarkdownNode from "@effected/markdown/MarkdownNode";
import { DateTime, Result, Schema } from "effect";
import { GitHubMarkdown } from "../src/GitHubMarkdown.js";

describe("GitHubMarkdown", () => {
	describe("table — escaping is the safety argument", () => {
		it("a cell carrying `>=1 || <2` must not shift columns", () => {
			// The live defect this writer exists to delete: the predecessor joined
			// cells with " | " and a semver range added two phantom columns.
			assert.strictEqual(
				GitHubMarkdown.table(["Check", "Outcome"], [[">=1 || <2", "ok"]]),
				"| Check | Outcome |\n| --- | --- |\n| >=1 \\|\\| <2 | ok |",
			);
		});

		it("cells are pre-rendered markdown and pass through verbatim", () => {
			const out = GitHubMarkdown.table(["Check"], [["[build](https://example.dev) **bold**"]]);
			assert.include(out, "[build](https://example.dev) **bold**");
		});

		it("a short row pads to the header width instead of shifting", () => {
			assert.strictEqual(
				GitHubMarkdown.table(["A", "B", "C"], [["only"]]),
				"| A | B | C |\n| --- | --- | --- |\n| only |  |  |",
			);
		});

		it("a cell carrying a newline stays one row — line breaks become <br>", () => {
			// The same corruption class as an unescaped pipe: a raw newline in a
			// cell (a multi-line format result, npm stderr) terminates the row.
			assert.strictEqual(
				GitHubMarkdown.table(["Check", "Log"], [["build", "line one\nline two"]]),
				"| Check | Log |\n| --- | --- |\n| build | line one<br>line two |",
			);
		});
	});

	describe("code", () => {
		it("a line ending in inline code becomes a space, as a renderer would show it", () => {
			// CommonMark converts a line ending inside a code span to a space, so the two render alike. Kept as a
			// line ending, a code span in a table cell would get the cell's `<br>`, which GitHub shows as text.
			assert.strictEqual(GitHubMarkdown.code("one\ntwo\r\nthree"), "`one two three`");
			assert.strictEqual(
				GitHubMarkdown.table(["Log"], [[GitHubMarkdown.code("one\ntwo")]]),
				"| Log |\n| --- |\n| `one two` |",
			);
		});

		it("a lone carriage return in inline code is a line ending too", () => {
			// Markdown reads a bare CR as a line ending, so one kept raw would split a table row at the cell.
			assert.strictEqual(GitHubMarkdown.code("a\rb"), "`a b`");
			assert.strictEqual(GitHubMarkdown.table(["h"], [[GitHubMarkdown.code("a\rb")]]), "| h |\n| --- |\n| `a b` |");
		});

		it("inline code containing a backtick widens the delimiter", () => {
			assert.strictEqual(GitHubMarkdown.code("a ` b"), "``a ` b``");
		});

		it("a code block whose content contains a fence lengthens the fence", () => {
			assert.strictEqual(GitHubMarkdown.codeBlock("a\n```\nb", "ts"), "````ts\na\n```\nb\n````");
		});

		it("a code block without a language carries a bare fence", () => {
			assert.strictEqual(GitHubMarkdown.codeBlock("plain"), "```\nplain\n```");
		});
	});

	describe("link", () => {
		it("a url the destination cannot carry raw is angle-bracketed", () => {
			assert.strictEqual(
				GitHubMarkdown.link("the check", "https://x.dev/a b(c)"),
				"[the check](<https://x.dev/a b(c)>)",
			);
		});

		it("an ordinary url stays bare", () => {
			assert.strictEqual(GitHubMarkdown.link("npm", "https://www.npmjs.com/"), "[npm](https://www.npmjs.com/)");
		});
	});

	describe("heading", () => {
		it("defaults to level 2", () => {
			assert.strictEqual(GitHubMarkdown.heading("Release Validation"), "## Release Validation");
		});

		it("renders the requested depth", () => {
			assert.strictEqual(GitHubMarkdown.heading("Details", 3), "### Details");
		});
	});

	describe("list", () => {
		it("renders bullets, and a multi-line item stays inside its bullet", () => {
			assert.strictEqual(
				GitHubMarkdown.list(["first **bold**", "second line1\nline2"]),
				"- first **bold**\n- second line1\n  line2",
			);
		});

		it("renders ordered items", () => {
			assert.strictEqual(GitHubMarkdown.list(["one", "two"], { ordered: true }), "1. one\n2. two");
		});
	});

	describe("details", () => {
		it("wraps the body in blank lines so GitHub renders the markdown inside", () => {
			assert.strictEqual(
				GitHubMarkdown.details("<strong>logs</strong>", "| A |\n| --- |\n| x |"),
				"<details>\n<summary><strong>logs</strong></summary>\n\n| A |\n| --- |\n| x |\n\n</details>",
			);
		});
	});

	describe("raw", () => {
		it("is the identity, by name", () => {
			const rendered = "already **markdown** with a [link](url)";
			assert.strictEqual(GitHubMarkdown.raw(rendered), rendered);
		});
	});

	describe("tableFor — the schema is the single authority for the table's shape", () => {
		it("headers come from title annotations, falling back to the field name", () => {
			const Row = Schema.Struct({
				name: Schema.String.annotate({ title: "Check" }),
				detail: Schema.String,
			});
			assert.strictEqual(
				GitHubMarkdown.tableFor(Row).render([{ name: "build", detail: "clean" }]),
				"| Check | detail |\n| --- | --- |\n| build | clean |",
			);
		});

		it("a per-column header override beats the annotation", () => {
			const Row = Schema.Struct({ name: Schema.String.annotate({ title: "Check" }) });
			assert.strictEqual(
				GitHubMarkdown.tableFor(Row, { columns: { name: { header: "Step" } } }).render([{ name: "build" }]),
				"| Step |\n| --- |\n| build |",
			);
		});

		it("column order is field declaration order, not row-object key order", () => {
			const Row = Schema.Struct({
				first: Schema.String,
				second: Schema.String,
				third: Schema.String,
			});
			// The row object deliberately spells its keys in a different order:
			// a typed row cannot transpose columns, which is the hazard this
			// construct exists to delete.
			const out = GitHubMarkdown.tableFor(Row).render([{ third: "3", first: "1", second: "2" }]);
			assert.strictEqual(out, "| first | second | third |\n| --- | --- | --- |\n| 1 | 2 | 3 |");
		});

		it("a typed field projects through its own codec", () => {
			const Row = Schema.Struct({
				name: Schema.String,
				at: Schema.DateTimeUtcFromString.annotate({ title: "When" }),
				outcome: Schema.Literals(["passed", "failed"]),
			});
			assert.strictEqual(
				GitHubMarkdown.tableFor(Row).render([
					{ name: "build", at: DateTime.makeUnsafe("2026-07-26T12:30:00Z"), outcome: "passed" },
				]),
				"| name | When | outcome |\n| --- | --- | --- |\n| build | 2026-07-26T12:30:00.000Z | passed |",
			);
		});

		it("a field whose encoded side is not a string renders through its required formatter", () => {
			// v4's Schema.DateTimeUtc encodes to DateTime.Utc itself — the string
			// serialization moved out of the declare — so it has no string
			// projection to borrow and the type of `options` demands a format.
			const Row = Schema.Struct({ at: Schema.DateTimeUtc });
			const table = GitHubMarkdown.tableFor(Row, {
				columns: { at: { format: (value) => DateTime.formatIso(value) } },
			});
			assert.strictEqual(
				table.render([{ at: DateTime.makeUnsafe("2026-07-26T12:30:00Z") }]),
				"| at |\n| --- |\n| 2026-07-26T12:30:00.000Z |",
			);

			// The obligation is enforced at the type level, in both directions:
			// @ts-expect-error — a non-string-encoded field makes `options` required
			GitHubMarkdown.tableFor(Row);
			// @ts-expect-error — and its column entry cannot omit `format`
			GitHubMarkdown.tableFor(Row, { columns: { at: { header: "When" } } });
		});

		it("escaping is inherited from table — a cell carrying pipes cannot shift columns", () => {
			const Row = Schema.Struct({ range: Schema.String, outcome: Schema.String });
			assert.strictEqual(
				GitHubMarkdown.tableFor(Row).render([{ range: ">=1 || <2", outcome: "ok" }]),
				"| range | outcome |\n| --- | --- |\n| >=1 \\|\\| <2 | ok |",
			);
		});

		it("an absent optional field renders as an empty cell", () => {
			const Row = Schema.Struct({ name: Schema.String, note: Schema.optionalKey(Schema.String) });
			assert.strictEqual(
				GitHubMarkdown.tableFor(Row).render([{ name: "build" }, { name: "test", note: "flaky" }]),
				"| name | note |\n| --- | --- |\n| build |  |\n| test | flaky |",
			);
		});

		it("re-rendering from current state is just calling render again", () => {
			const Row = Schema.Struct({ name: Schema.String, outcome: Schema.Literals(["queued", "passed"]) });
			const table = GitHubMarkdown.tableFor(Row);
			const rows: Array<typeof Row.Type> = [{ name: "build", outcome: "queued" }];
			const before = table.render(rows);
			assert.strictEqual(before, "| name | outcome |\n| --- | --- |\n| build | queued |");
			rows[0] = { name: "build", outcome: "passed" };
			rows.push({ name: "test", outcome: "queued" });
			assert.strictEqual(
				table.render(rows),
				"| name | outcome |\n| --- | --- |\n| build | passed |\n| test | queued |",
			);
			// Identical rows are byte-identical output — the renderer holds no state.
			assert.strictEqual(table.render([{ name: "build", outcome: "queued" }]), before);
		});
	});

	describe("a render cannot fail — the reason consumers need not Effect.try-wrap", () => {
		// The serializer's ONLY failure is the nesting-depth guard (cap 256). What
		// makes it unreachable is not that the writer's trees are small, but that
		// their depth does not depend on input at all: every member takes
		// PRE-RENDERED markdown and wraps it in exactly one passthrough node. A
		// composition nests strings, never nodes. These tests pin that property,
		// because the docstring telling consumers not to wrap is only as good as
		// the invariant behind it.

		it("nesting the writer's own output 1000 deep does not deepen the tree", () => {
			let nested = "leaf";
			for (let index = 0; index < 1000; index += 1) {
				nested = GitHubMarkdown.list([nested]);
			}
			// Four times the depth cap, and it renders: each `list` call serialized
			// its argument to a STRING, so the tree handed to the serializer was the
			// same three levels deep every time.
			assert.include(nested, "leaf");
		});

		it("a deeply nested fragment from elsewhere is one passthrough node, not a tree", () => {
			// The adversarial case the guard exists for: markup that WOULD nest 500
			// deep if it were parsed. It is not parsed — it passes through.
			const deep = "> ".repeat(500).concat("quoted");
			const out = GitHubMarkdown.table(["Note"], [[deep]]);
			assert.include(out, "quoted");
		});

		it("every serializing member survives input that is pathological for its own construct", () => {
			// Each member's own escaping hazard, at size — fences inside code
			// blocks, pipes and newlines inside cells, backticks inside inline code,
			// parens inside a URL. None reaches the serializer's failure arm.
			const hostile = "`".repeat(300).concat("\n```\n| a | b |\n");
			assert.isString(GitHubMarkdown.codeBlock(hostile, "text"));
			assert.isString(GitHubMarkdown.code(hostile));
			assert.isString(GitHubMarkdown.table(["A"], [[hostile]]));
			assert.isString(GitHubMarkdown.list([hostile]));
			assert.isString(GitHubMarkdown.link(hostile, "https://example.dev/a(b) c"));
		});

		it("the one reachable throw is the CODEC, and only for a value smuggled past the types", () => {
			const Row = Schema.Struct({ name: Schema.String });
			const table = GitHubMarkdown.tableFor(Row);
			// A well-typed row is total...
			assert.include(table.render([{ name: "build" }]), "| build |");
			// ...but the cell goes through encodeSync, so a value cast past the types
			// still throws. This is why the guidance is "the serializer cannot fail",
			// not "tableFor cannot throw" — the two are different claims and only
			// one of them is unconditional.
			let caught: unknown;
			try {
				table.render([{ name: 7 } as unknown as { name: string }]);
			} catch (error) {
				caught = error;
			}
			// Assert WHICH failure, not merely that one happened: a bare
			// `assert.throws` would stay green if the serializer or a stray
			// TypeError started throwing instead, which is the exact confusion this
			// block exists to settle.
			assert.strictEqual((caught as { readonly _tag?: string })?._tag, "SchemaError");
		});

		it("a user-supplied format function is the other way a render can throw", () => {
			const Row = Schema.Struct({ count: Schema.Number });
			// `format` bypasses the codec entirely, so its totality is the caller's
			// to guarantee — the no-wrapping guidance covers the writer's own
			// machinery, not arbitrary user code the writer calls.
			const table = GitHubMarkdown.tableFor(Row, {
				columns: {
					count: {
						format: (value) => {
							if (value === 0) throw new RangeError("nope");
							return String(value);
						},
					},
				},
			});
			assert.include(table.render([{ count: 3 }]), "| 3 |");
			assert.throws(() => table.render([{ count: 0 }]), RangeError);
		});
	});
});

/** Text GFM or HTML would otherwise give meaning to, one construct per row. */
const HOSTILE: ReadonlyArray<string> = [
	"<img src=x onerror=alert(1)>",
	"<!-- unclosed comment",
	"<script>alert(1)</script>",
	"&amp; &copy; &#65; &#x41;",
	"# heading",
	"###### six",
	"- bullet",
	"+ bullet",
	"* bullet",
	"1. ordered",
	"1) ordered",
	"> quote",
	"===",
	"---",
	"***",
	"    four spaces of code",
	"\tindented by a tab",
	"**bold** __bold__ *em* _em_",
	"~~struck~~ ~single~",
	"`code` ``double``",
	"[link](https://evil.example) [ref][1] [^note]",
	"![image](https://evil.example/x.png)",
	"<https://evil.example>",
	"https://evil.example/path",
	"www.evil.example",
	"a | b | c",
	"| a | b |",
	"trailing hashes ##",
	"#",
	"\\* backslash-escaped \\` already",
	"ends with a backslash \\",
	"trailing two spaces  ",
	"  leading spaces",
	"\u00a0non-breaking at both ends\u00a0",
	"line one\nline two",
	"blank\n\nline",
	"crlf\r\n# not a heading",
	"lone cr\r# not a heading",
	"hard break  \nnext",
	"trailing tab\t",
	" \t mixed edges \t ",
	"\v vertical tab and form feed \f",
	"\u3000ideographic spaces\u3000",
	"\ufeffbyte order marks\ufeff",
	"\u2028line and paragraph separators\u2029",
	"mid\rline carriage return",
	"\r\n",
	" ",
	"@octocat #123 :smile:",
	"a&b &",
	"",
];

const parse = (markdown: string): MarkdownNode.Root => Result.getOrThrow(Markdown.parseResult(markdown));

/** The one text child of `node`, failing the test unless there is exactly one and nothing else. */
const onlyText = (node: { readonly children?: ReadonlyArray<unknown> } | undefined, input: string): string => {
	const children = (node?.children ?? []) as ReadonlyArray<{ readonly type: string; readonly value?: string }>;
	assert.deepStrictEqual(
		children.map((child) => child.type),
		["text"],
		`one text node for ${JSON.stringify(input)}`,
	);
	return children[0]?.value ?? "";
};

/** The single child of `node` of `type`, failing the test unless there is exactly one child. */
const only = (node: { readonly children?: ReadonlyArray<unknown> } | undefined, type: string, input: string) => {
	const children = (node?.children ?? []) as ReadonlyArray<{
		readonly type: string;
		readonly children?: ReadonlyArray<unknown>;
	}>;
	assert.deepStrictEqual(
		children.map((child) => child.type),
		[type],
		`one ${type} for ${JSON.stringify(input)}`,
	);
	return children[0];
};

describe("GitHubMarkdown.text", () => {
	it("renders hostile text as one paragraph of exactly its characters", () => {
		for (const input of HOSTILE.filter((input) => input !== "")) {
			const paragraph = only(parse(GitHubMarkdown.text(input)), "paragraph", input);
			assert.strictEqual(onlyText(paragraph, input), input);
		}
	});

	it("stays exactly its characters inside a heading, a list item, a table cell and link text", () => {
		for (const input of HOSTILE.filter((input) => input !== "")) {
			const text = GitHubMarkdown.text(input);
			assert.notMatch(text, /[\r\n]/, "one line");
			const heading = only(parse(GitHubMarkdown.heading(text)), "heading", input);
			assert.strictEqual(onlyText(heading, input), input, "heading");
			const item = only(only(parse(GitHubMarkdown.list([text])), "list", input), "listItem", input);
			assert.strictEqual(onlyText(only(item, "paragraph", input), input), input, "list item");
			const table = only(parse(GitHubMarkdown.table(["h"], [[text]])), "table", input) as {
				readonly children: ReadonlyArray<{
					readonly children: ReadonlyArray<{ readonly children?: ReadonlyArray<unknown> }>;
				}>;
			};
			assert.strictEqual(onlyText(table.children[1]?.children[0], input), input, "table cell");
			const link = only(
				only(parse(GitHubMarkdown.link(text, "https://example.dev")), "paragraph", input),
				"link",
				input,
			);
			assert.strictEqual(onlyText(link, input), input, "link text");
		}
	});

	it("leaves ordinary prose as it is, and an empty string empty", () => {
		assert.strictEqual(GitHubMarkdown.text("packages/core failed: exit 1"), "packages/core failed: exit 1");
		assert.strictEqual(GitHubMarkdown.text(""), "");
	});

	it("spells a line ending as a character reference", () => {
		assert.strictEqual(GitHubMarkdown.text("a\r\nb"), "a&#13;&#10;b");
		assert.strictEqual(GitHubMarkdown.text("a\rb"), "a&#13;b");
		assert.strictEqual(GitHubMarkdown.text("a\r# b"), "a&#13;# b");
	});

	it("cannot stop GFM autolinking an email address, whose link text is still the characters given", () => {
		const input = "someone@example.com";
		const link = only(only(parse(GitHubMarkdown.text(input)), "paragraph", input), "link", input);
		assert.strictEqual(onlyText(link, input), input);
	});
});
