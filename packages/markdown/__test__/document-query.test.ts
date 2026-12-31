// `MarkdownDocument.find`/`findAll`: the query helpers over the parsed tree —
// type-string selectors that narrow through the node-class union, plain and
// type-guard predicates, document pre-order (the visitor's Enter order,
// root-inclusive), identity into `MarkdownFormat.modify`, and the getters'
// thrown-defect posture on an over-deep foreign tree.

import { readFileSync } from "node:fs";
import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect, Equal, Option, Result, Schema, Stream } from "effect";
import { MAX_NESTING_DEPTH } from "../src/internal/limits.js";
import * as MarkdownDocument from "../src/MarkdownDocument.js";
import * as MarkdownFormat from "../src/MarkdownFormat.js";
import * as MarkdownNode from "../src/MarkdownNode.js";
import * as MarkdownVisitor from "../src/MarkdownVisitor.js";

const parseDoc = (text: string) => {
	const result = MarkdownDocument.parseResult(text);
	assert.isTrue(Result.isSuccess(result));
	return Result.getOrThrow(result);
};

// Type-level contract: `find` returns `Option` and every overload still
// narrows. Checked by `types:check` (the test tree is in the program); the
// runtime suite only proves the module loaded.
declare const typedDocument: MarkdownDocument.MarkdownDocument;
/** Never called: the assertions inside are compile-time only. */
const findOverloadsNarrow = (): void => {
	const byTag = typedDocument.find("table");
	assertSame<typeof byTag, Option.Option<MarkdownNode.Table>>();
	const byGuard = typedDocument.find((node): node is MarkdownNode.Heading => node.type === "heading");
	assertSame<typeof byGuard, Option.Option<MarkdownNode.Heading>>();
	// A predicate TypeScript cannot infer a type guard from stays wide.
	const byPredicate = typedDocument.find((node) => node.position.start.line > 1);
	assertSame<typeof byPredicate, Option.Option<MarkdownNode.MarkdownNode>>();
};

const source = [
	"# Title",
	"",
	"Intro with a [link](/a).",
	"",
	"> ## Quoted heading",
	"",
	"- item one",
	"- item two",
	"",
	"| h |",
	"| - |",
	"| c |",
	"",
	"## Outro",
	"",
].join("\n");

describe("MarkdownDocument.find", () => {
	it("finds the first node of a type, narrowed through the type tag", () => {
		const document = parseDoc(source);
		const heading = Option.getOrThrow(document.find("heading"));
		assert.instanceOf(heading, MarkdownNode.Heading);
		// The narrowed static type exposes `depth` without a cast.
		assert.strictEqual(heading.depth, 1);
		assert.isFunction(findOverloadsNarrow);
	});

	it("matches by identity against the document's own tree", () => {
		const document = parseDoc(source);
		assert.strictEqual(Option.getOrThrow(document.find("heading")), document.root.children[0]);
		// The root itself is in the walk, so the widest query returns it first.
		assert.strictEqual(Option.getOrThrow(document.find(() => true)), document.root);
		assert.strictEqual(Option.getOrThrow(document.find("root")), document.root);
	});

	it("accepts a plain predicate and returns the wide node union", () => {
		const document = parseDoc(source);
		const found = Option.getOrThrow(document.find((node) => node.type === "heading" && node.depth === 2));
		assert.instanceOf(found, MarkdownNode.Heading);
	});

	it("narrows through a type-guard predicate", () => {
		const document = parseDoc(source);
		const table = Option.getOrThrow(document.find((node): node is MarkdownNode.Table => node.type === "table"));
		assert.instanceOf(table, MarkdownNode.Table);
		assert.isDefined(table.align);
	});

	it("returns Option.none when nothing matches", () => {
		const document = parseDoc(source);
		assert.isTrue(Option.isNone(document.find("footnoteDefinition")));
		assert.isTrue(Option.isNone(document.find(() => false)));
	});
});

describe("MarkdownDocument.findAll", () => {
	it("collects every match in document pre-order, wherever it nests", () => {
		const document = parseDoc(source);
		const headings = document.findAll("heading");
		assert.strictEqual(headings.length, 3);
		for (const heading of headings) {
			assert.instanceOf(heading, MarkdownNode.Heading);
		}
		// Document order: the quoted heading sits between the two root-level
		// ones, and `findAll("heading")[1]` addresses it without child indexing.
		assert.deepStrictEqual(
			headings.map((heading) => heading.depth),
			[1, 2, 2],
		);
		// Same nodes, same order as the navigation getter, by identity.
		assert.deepStrictEqual(
			headings,
			document.headings.map((entry) => entry.node),
		);
	});

	it.effect("matches the visitor's Enter order node for node, root included", () =>
		Effect.gen(function* () {
			const document = parseDoc(source);
			const events = yield* Stream.runCollect(MarkdownVisitor.visit(document.root));
			const entered = [...events].filter((event) => event._tag === "Enter").map((event) => event.node);
			assert.deepStrictEqual(
				document.findAll(() => true),
				entered,
			);
		}),
	);

	it("returns an empty array when nothing matches", () => {
		const document = parseDoc("plain paragraph\n");
		assert.deepStrictEqual(document.findAll("code"), []);
	});

	it("collects with a type-guard predicate over fidelity fields", () => {
		const document = parseDoc(source);
		const unordered = document.findAll(
			(node): node is MarkdownNode.List => node.type === "list" && node.ordered !== true,
		);
		assert.strictEqual(unordered.length, 1);
		assert.instanceOf(unordered[0], MarkdownNode.List);
	});
});

describe("query helpers feed MarkdownFormat.modify", () => {
	it.effect("finds a node and replaces it by identity", () =>
		Effect.gen(function* () {
			const document = parseDoc(source);
			const outro = document.findAll("heading")[2];
			assert.isDefined(outro);
			const replacement = MarkdownNode.Heading.make({ depth: 3, children: [MarkdownNode.Text.make({ value: "Fin" })] });
			const out = yield* MarkdownFormat.modifyToString(document, outro, replacement);
			assert.isTrue(out.includes("### Fin"));
			assert.isFalse(out.includes("## Outro"));
		}),
	);
});

describe("guard posture", () => {
	const overDeepDocument = (): MarkdownDocument.MarkdownDocument => {
		let flow: MarkdownNode.FlowContent = MarkdownNode.Paragraph.make({
			children: [MarkdownNode.Text.make({ value: "x" })],
		});
		for (let index = 0; index < MAX_NESTING_DEPTH + 44; index += 1) {
			flow = MarkdownNode.Blockquote.make({ children: [flow] });
		}
		return MarkdownDocument.MarkdownDocument.make({
			source: "",
			root: MarkdownNode.Root.make({ children: [flow] }),
			diagnostics: [],
			definitions: new Map(),
		});
	};

	it("refuses an over-deep foreign tree as a defect, mirroring the getters", () => {
		const document = overDeepDocument();
		assert.throws(() => document.findAll("text"));
		// A find that must descend past the cap trips the same guard.
		assert.throws(() => document.find("text"));
	});

	it("returns early without visiting the deep region when a shallow node matches", () => {
		const document = overDeepDocument();
		assert.strictEqual(Option.getOrThrow(document.find("root")), document.root);
	});
});

describe("heading slugs", () => {
	const fixture = JSON.parse(readFileSync(new URL("./fixtures/slugs/slugs.json", import.meta.url), "utf8")) as {
		slugs: ReadonlyArray<{ input: string; slug: string }>;
		sequences: ReadonlyArray<{ inputs: ReadonlyArray<string>; slugs: ReadonlyArray<string> }>;
	};

	it("slug matches github-slugger on every fixture input", () => {
		for (const row of fixture.slugs) {
			assert.strictEqual(MarkdownDocument.slug(row.input), row.slug, JSON.stringify(row.input));
		}
	});

	it("headingSlugs reproduces github-slugger's duplicate sequences", () => {
		for (const row of fixture.sequences) {
			const doc = parseDoc(row.inputs.map((text) => `# ${text}`).join("\n\n"));
			assert.deepStrictEqual(doc.headingSlugs, row.slugs);
		}
		const dup = parseDoc("# dup\n\n# dup\n\n# dup-1\n\n# dup\n");
		assert.deepStrictEqual(dup.headingSlugs, ["dup", "dup-1", "dup-1-1", "dup-2"]);
	});

	it("slug makes each space a hyphen, and drops every other kind of space", () => {
		assert.strictEqual(MarkdownDocument.slug("a  b & c "), "a--b--c-");
		for (const code of [0x09, 0x0a, 0xa0, 0x2003, 0x3000]) {
			assert.strictEqual(MarkdownDocument.slug(`a${String.fromCodePoint(code)}b`), "ab", code.toString(16));
		}
		assert.deepStrictEqual(parseDoc("# a&nbsp;b\n\none\ntwo\n===\n").headingSlugs, ["ab", "onetwo"]);
	});

	it("headingSlugs is computed once for a document, and is no part of its equality or encoded form", () => {
		const source = "# One\n\n# One\n";
		const read = parseDoc(source);
		const unread = parseDoc(source);
		const encode = Schema.encodeSync(MarkdownDocument.MarkdownDocument);
		assert.strictEqual(read.headingSlugs, read.headingSlugs);
		assert.deepStrictEqual(read.headingSlugs, ["one", "one-1"]);
		assert.isTrue(Equal.equals(read, unread));
		assert.deepStrictEqual(encode(read), encode(unread));
		assert.notStrictEqual(read.headingSlugs, unread.headingSlugs);
	});

	it("is parallel to headings and includes nested headings", () => {
		const doc = parseDoc("# Top\n\n> ## Quoted\n\n- ### Listed\n\n# Top\n");
		assert.strictEqual(doc.headingSlugs.length, doc.headings.length);
		assert.deepStrictEqual(doc.headingSlugs, ["top", "quoted", "listed", "top-1"]);
	});

	it("takes the display text: raw HTML contributes nothing", () => {
		const doc = parseDoc("# a <span>x</span> b\n");
		assert.deepStrictEqual(doc.headingSlugs, ["a-x-b"]);
		assert.isFalse(doc.headingSlugs[0]?.includes("span"));
	});

	it("uses inline code values and image alt as extracted", () => {
		const doc = parseDoc("# Use `Foo_Bar` ![the alt](x.png)\n");
		assert.deepStrictEqual(doc.headingSlugs, ["use-foo_bar-the-alt"]);
	});
});
