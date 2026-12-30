// A document that nests deeper than the limit has one thing wrong with it, and
// says so once: reading stops at the level that is too deep, whatever holds it.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Result, Stream } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlLint from "../src/YamlLint.js";
import * as YamlVisitor from "../src/YamlVisitor.js";

const LIMIT = 256;

/** Texts that open `depth` collections, by what opens each level. */
const ON_ONE_LINE: ReadonlyArray<readonly [name: string, build: (depth: number) => string]> = [
	["flow sequences", (n) => `${"[".repeat(n)}${"]".repeat(n)}`],
	["flow sequences never closed", (n) => "[".repeat(n)],
	["flow sequences with an error at each level", (n) => "[,".repeat(n)],
	["flow mappings", (n) => `${"{a: ".repeat(n)}1${"}".repeat(n)}`],
	["flow mappings and sequences in turn", (n) => `${"[{a: ".repeat(n / 2)}1${"}]".repeat(n / 2)}`],
	["a flow sequence under a key", (n) => `k: ${"[".repeat(n - 1)}${"]".repeat(n - 1)}\nz: 1\n`],
	["block sequences", (n) => `${"- ".repeat(n)}a\n`],
	["explicit keys", (n) => `${"? ".repeat(n)}a\n`],
	["a sequence in an explicit key", (n) => `${"? - ".repeat(n / 2)}a\n`],
];
const ON_MANY_LINES: typeof ON_ONE_LINE = [
	["block mappings", (n) => Array.from({ length: n }, (_, i) => `${" ".repeat(i)}a:\n`).join("")],
	["mappings in lists", (n) => Array.from({ length: n / 2 }, (_, i) => `${"  ".repeat(i)}- a:\n`).join("")],
];

const codes = (text: string): ReadonlyArray<string> => {
	const read = Yaml.parseResult(text);
	return Result.isFailure(read) ? read.failure.diagnostics.map((d) => d.code) : [];
};

describe("a document past the nesting limit", () => {
	for (const [name, build] of [...ON_ONE_LINE, ...ON_MANY_LINES]) {
		it(`reports one error: ${name}`, () => {
			assert.notInclude(codes(build(LIMIT)), "NestingDepthExceeded");
			for (const depth of [LIMIT + 2, 300, 1000]) {
				assert.deepStrictEqual(codes(build(depth)), ["NestingDepthExceeded"], `at ${depth} levels`);
			}
		});
	}

	for (const [name, build] of ON_ONE_LINE) {
		it(`reports one error at 100,000 levels: ${name}`, () => {
			assert.deepStrictEqual(codes(build(100_000)), ["NestingDepthExceeded"]);
		});
	}

	it("reports it at the first level past the limit", () => {
		for (const depth of [257, 1000, 100_000]) {
			const read = Yaml.parseResult("[".repeat(depth) + "]".repeat(depth));
			assert.isTrue(Result.isFailure(read));
			if (Result.isFailure(read)) {
				assert.deepStrictEqual(
					read.failure.diagnostics.map((d) => [d.code, d.offset, d.length]),
					[["NestingDepthExceeded", LIMIT, 1]],
				);
			}
		}
	});

	it("reports nothing beside it, and nothing of what follows", () => {
		const deep = "[".repeat(300);
		assert.deepStrictEqual(codes(`a: 1\na: 2\nb: ${deep}\nc: ]\n`), ["NestingDepthExceeded"]);
		assert.deepStrictEqual(codes(`${deep}\n---\nb: ]\n`), ["NestingDepthExceeded"]);
		// Over the limit by less than the reader's own margin.
		assert.deepStrictEqual(codes(`${"[".repeat(257)}${"]".repeat(257)}\n---\nb: ]\n`), ["NestingDepthExceeded"]);
	});

	it("reports it once from every reader", () => {
		const deep = `${"[".repeat(1000)}${"]".repeat(1000)}`;
		const all = Yaml.parseAllResult(`a: 1\n---\n${deep}\n---\n${deep}\n`);
		assert.isTrue(Result.isFailure(all));
		if (Result.isFailure(all)) {
			assert.deepStrictEqual(
				all.failure.diagnostics.map((d) => [d.code, d.line]),
				[["NestingDepthExceeded", 2]],
			);
		}
		const document = YamlDocument.parseResult(deep);
		const documents = YamlDocument.parseAllResult(deep);
		assert.isTrue(Result.isFailure(document) && document.failure.diagnostics.length === 1);
		assert.isTrue(Result.isFailure(documents) && documents.failure.diagnostics.length === 1);
		const edited = YamlFormat.modifyResult(deep, [0], 1);
		assert.isTrue(Result.isFailure(edited));
		if (Result.isFailure(edited)) {
			assert.deepStrictEqual(
				edited.failure.diagnostics.map((d) => d.code),
				["NestingDepthExceeded"],
			);
		}
		assert.deepStrictEqual(
			YamlLint.lint(deep, YamlLint.builtins, YamlLint.Config.make({ rules: {} })).map((d) => d.rule),
			["parse-validity"],
		);
		assert.strictEqual(YamlFormat.formatToString(deep), deep);
	});

	it.effect("is one error event of the visitor", () =>
		Effect.gen(function* () {
			const events = yield* Stream.runCollect(YamlVisitor.visit("[".repeat(1000), Yaml.ParseOptions.make({})));
			assert.lengthOf(
				Array.from(events).filter((event) => event._tag === "Error"),
				1,
			);
		}),
	);

	it("takes no lint fix, since nothing past the limit can be checked", () => {
		const text = `a:   1\n---\n${"[".repeat(300)}${"]".repeat(300)}\n---\nb:   2\n`;
		const fixed = YamlLint.fixResult(text, YamlLint.builtins, YamlLint.defaultConfig);
		assert.strictEqual(Result.getOrThrow(fixed), text);
	});
});
