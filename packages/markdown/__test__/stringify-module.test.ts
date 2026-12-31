import { readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Result, Tracer } from "effect";
import * as Index from "../src/index.js";
import * as Markdown from "../src/Markdown.js";
import * as MarkdownDiagnostic from "../src/MarkdownDiagnostic.js";
import * as MarkdownNode from "../src/MarkdownNode.js";
import * as MarkdownStringify from "../src/MarkdownStringify.js";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Reads a module's text; the real graph reads the disk, the mutation control reads a map. */
type Read = (file: string) => string;
const readDisk: Read = (file) => readFileSync(file, "utf8");

/**
 * The relative specifiers a module loads at RUNTIME. Comments are stripped (line comments first, so a `//` comment
 * holding a `/*` cannot open a block), and `import type`/`export type` statements are dropped: they are erased, so
 * they reach nothing a bundler keeps. An inline `{ type X, Y }` stays, because `Y` is a value.
 */
const runtimeSpecifiersOf = (text: string): ReadonlyArray<string> => {
	const code = text
		.replace(/^\s*\/\/.*$/gm, "")
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/^\s*(?:import|export)\s+type\s[\s\S]*?from\s*["'][^"']+["'];?/gm, "");
	return [...code.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])(\.[^"']+)\1/g)].map(
		(match) => match[2] ?? "",
	);
};

/** Every source module reachable from `entry` through runtime imports, as paths relative to `src/`. */
const reachableFrom = (entry: string, read: Read = readDisk): ReadonlySet<string> => {
	const seen = new Set<string>();
	const queue = [entry];
	while (queue.length > 0) {
		const file = queue.pop();
		if (file === undefined || seen.has(file)) continue;
		seen.add(file);
		for (const specifier of runtimeSpecifiersOf(read(file))) {
			queue.push(resolve(dirname(file), specifier.replace(/\.js$/, ".ts")));
		}
	}
	return new Set([...seen].map((file) => relative(SRC, file)));
};

/** The parser, the document model built on it, and the entity table only decoding needs. */
const isParserModule = (path: string): boolean =>
	/^(?:index|Markdown|MarkdownDocument|MarkdownFormat|MarkdownVisitor|Mdast|FrontmatterSource|\w+Frontmatter|SchemaResolver)\.ts$/.test(
		path,
	) ||
	/^internal\/(?:blocks|inlines)\//.test(path) ||
	/^internal\/(?:blockParser|blockRegistry|parsePass|inlineParser|inlineRegistry|phrasing|preprocess|entities|entityMap|unescape|references)\.ts$/.test(
		path,
	);

describe("the module graph of MarkdownStringify and MarkdownNode", () => {
	const reached = new Set(
		["MarkdownStringify.ts", "MarkdownNode.ts"].flatMap((module) => [...reachableFrom(resolve(SRC, module))]),
	);

	it("reaches the serializer and the node classes, and nothing of the parser or the entity table", () => {
		// The control: the walk resolved the files the two genuinely need.
		for (const needed of [
			"MarkdownStringify.ts",
			"MarkdownNode.ts",
			"internal/node.ts",
			"internal/stringify.ts",
			"internal/grammar.ts",
		]) {
			assert.isTrue(reached.has(needed), needed);
		}
		assert.deepStrictEqual([...reached].filter(isParserModule).sort(), []);
	});

	it("positive control: the root entry DOES reach the parser and the entity table", () => {
		const root = reachableFrom(resolve(SRC, "index.ts"));
		for (const parser of ["internal/blockParser.ts", "internal/inlineParser.ts", "internal/entityMap.ts"]) {
			assert.isTrue(root.has(parser), parser);
		}
	});

	it("mutation control: a parser module reached transitively is found; one in a comment or a type import is not", () => {
		const files: Record<string, string> = {
			[resolve(SRC, "MarkdownStringify.ts")]:
				'// import { x } from "./internal/entityMap.js";\nimport type { D } from "./MarkdownDocument.js";\nexport { a } from "./a.js";',
			[resolve(SRC, "a.ts")]: '/* from "./Markdown.js" */\nexport const a = () => import("./internal/phrasing.js");',
			[resolve(SRC, "internal/phrasing.ts")]: "export const p = 1;",
		};
		const read: Read = (file) => files[file] ?? "";
		assert.deepStrictEqual([...reachableFrom(resolve(SRC, "MarkdownStringify.ts"), read)].filter(isParserModule), [
			"internal/phrasing.ts",
		]);
	});
});

describe("what a bundle that only emits markdown imports", () => {
	it("MarkdownStringify exports the serializer and its error, MarkdownNode the whole node vocabulary", () => {
		assert.deepStrictEqual(Object.keys(MarkdownStringify).sort(), [
			"MarkdownStringifyError",
			"stringify",
			"stringifyResult",
		]);
		assert.deepStrictEqual(Object.keys(MarkdownNode).sort(), [
			"Blockquote",
			"Break",
			"BreakStyle",
			"BulletChar",
			"Code",
			"Definition",
			"Delete",
			"Emphasis",
			"EmphasisChar",
			"FenceChar",
			"FlowContent",
			"FootnoteDefinition",
			"FootnoteReference",
			"Frontmatter",
			"FrontmatterContent",
			"FrontmatterFormat",
			"Heading",
			"HeadingDepth",
			"HeadingStyle",
			"Html",
			"Image",
			"ImageReference",
			"InlineCode",
			"Link",
			"LinkReference",
			"List",
			"ListContent",
			"ListDelimiter",
			"ListItem",
			"MarkdownNode",
			"MdxFlowExpression",
			"MdxJsxAttribute",
			"MdxJsxAttributeContent",
			"MdxJsxAttributeValueExpression",
			"MdxJsxExpressionAttribute",
			"MdxJsxFlowElement",
			"MdxJsxTextElement",
			"MdxTextExpression",
			"MdxjsEsm",
			"Paragraph",
			"PhrasingContent",
			"Point",
			"Position",
			"ReferenceType",
			"Root",
			"RowContent",
			"Strong",
			"Table",
			"TableAlign",
			"TableCell",
			"TableContent",
			"TableRow",
			"Text",
			"ThematicBreak",
			"ThematicBreakChar",
			"syntheticPosition",
		]);
		assert.deepStrictEqual(Object.keys(MarkdownDiagnostic).sort(), ["MarkdownDiagnostic", "ParseErrorCode", "fromRaw"]);
	});

	it("shares every export with the index by identity, so a tree built from either serializes through both", () => {
		for (const [module, listed] of [
			[MarkdownStringify, Index.MarkdownStringify],
			[MarkdownNode, Index.MarkdownNode],
			[MarkdownDiagnostic, Index.MarkdownDiagnostic],
		] as const) {
			const byName = listed as Record<string, unknown>;
			for (const [name, value] of Object.entries(module)) assert.strictEqual(byName[name], value, name);
		}
	});

	it.effect("is what Markdown.stringify calls: the same bytes, under one span whichever is called", () =>
		Effect.gen(function* () {
			const node = MarkdownNode.Root.make({ children: [MarkdownNode.ThematicBreak.make({ markerChar: "_" })] });
			for (const module of [Markdown, MarkdownStringify]) {
				const names: Array<string> = [];
				const tracer = Tracer.make({
					span: (options) => {
						names.push(options.name);
						return new Tracer.NativeSpan(options);
					},
				});
				const text = yield* module.stringify(node).pipe(Effect.withTracer(tracer));
				assert.strictEqual(text, "___\n");
				assert.deepStrictEqual(names, ["effected.markdown.Markdown.stringify"]);
			}
		}),
	);
});

describe("MarkdownStringify.stringify and stringifyResult", () => {
	const tree = MarkdownNode.Root.make({
		children: [
			MarkdownNode.Heading.make({ depth: 2, children: [MarkdownNode.Text.make({ value: "Usage" })] }),
			MarkdownNode.List.make({
				ordered: false,
				spread: false,
				bulletChar: "*",
				children: [
					MarkdownNode.ListItem.make({
						spread: false,
						children: [
							MarkdownNode.Paragraph.make({ children: [MarkdownNode.Text.make({ value: "snake_case & a*b" })] }),
						],
					}),
				],
			}),
		],
	});

	it("emits exactly the bytes Markdown.stringifyResult emits, with and without canonical", () => {
		assert.deepStrictEqual(MarkdownStringify.stringifyResult(tree), Markdown.stringifyResult(tree));
		assert.deepStrictEqual(
			MarkdownStringify.stringifyResult(tree, { canonical: true }),
			Markdown.stringifyResult(tree, { canonical: true }),
		);
		assert.strictEqual(
			Result.getOrThrow(MarkdownStringify.stringifyResult(tree)),
			"## Usage\n\n* snake_case & a\\*b\n",
		);
		assert.strictEqual(
			Result.getOrThrow(MarkdownStringify.stringifyResult(tree, { canonical: true })),
			"## Usage\n\n- snake_case & a\\*b\n",
		);
	});

	it("runs the TSDoc example as written", () => {
		const example = MarkdownNode.Root.make({
			children: [MarkdownNode.Heading.make({ depth: 2, children: [MarkdownNode.Text.make({ value: "Usage" })] })],
		});
		assert.strictEqual(Result.getOrThrow(MarkdownStringify.stringifyResult(example)), "## Usage\n");
	});

	it.effect("stringify is the Effect twin", () =>
		Effect.gen(function* () {
			assert.strictEqual(
				yield* MarkdownStringify.stringify(tree),
				Result.getOrThrow(MarkdownStringify.stringifyResult(tree)),
			);
		}),
	);

	it.effect("a tree nested past the cap fails typed with MarkdownStringifyError", () =>
		Effect.gen(function* () {
			let node: InstanceType<typeof MarkdownNode.Blockquote> = MarkdownNode.Blockquote.make({ children: [] });
			for (let depth = 0; depth < 400; depth += 1) node = MarkdownNode.Blockquote.make({ children: [node] });
			const error = yield* Effect.flip(MarkdownStringify.stringify(MarkdownNode.Root.make({ children: [node] })));
			assert.instanceOf(error, MarkdownStringify.MarkdownStringifyError);
			assert.strictEqual(error.diagnostic.code, "NestingDepthExceeded");
		}),
	);
});
