// @module-tag property
// The round-trip property for the frontmatter schema composition seam
// (`MarkdownFrontmatter.decodeWith`). The unit coverage is in
// `frontmatter-schema.test.ts`.
//
// The round-trip property generates data, stringifies it through each format
// package's public stringify surface (`Yaml.stringify`, `Toml.stringify`,
// `Jsonc.stringify`), wraps it in fences, parses with capture on and decodes
// back through the seam. Generated
// strings are constrained newline-free: a multi-line string could legally
// place a bare fence-closer at column zero inside the block (toml multi-line
// basic strings do exactly that), which the capture scanner would rightly
// treat as the closing fence — that is fence semantics, not a codec defect,
// so the property excludes it.

import { assert, describe, it } from "@effect/vitest";
import * as Jsonc from "@effected/jsonc/Jsonc";
import { Depth } from "@effected/testing";
import * as Toml from "@effected/toml/Toml";
import * as Yaml from "@effected/yaml/Yaml";
import { Effect, Schema } from "effect";
import * as JsonFrontmatter from "../src/JsonFrontmatter.js";
import * as Markdown from "../src/Markdown.js";
import * as MarkdownDocument from "../src/MarkdownDocument.js";
import * as MarkdownFrontmatter from "../src/MarkdownFrontmatter.js";
import * as TomlFrontmatter from "../src/TomlFrontmatter.js";
import * as YamlFrontmatter from "../src/YamlFrontmatter.js";

const withFrontmatter = Markdown.ParseOptions.make({ frontmatter: true });

const Meta = Schema.Struct({
	title: Schema.String,
	count: Schema.Number,
});

const parseDoc = (source: string) => MarkdownDocument.parse(source, withFrontmatter);

describe("frontmatter round-trip property", () => {
	// Newline-free strings only — see the file header for why — and well-formed:
	// TOML holds Unicode scalar values only, so its stringify refuses a lone
	// surrogate. The count stays in the 32-bit range every frontmatter codec
	// represents exactly.
	const Scalar = Schema.String.check(
		Schema.makeFilter((s) => !s.includes("\n") && !s.includes("\r") && s.isWellFormed()),
	);
	const MetaArb = Schema.Struct({
		title: Scalar,
		count: Schema.Int.check(Schema.isBetween({ minimum: -(2 ** 31), maximum: 2 ** 31 - 1 })),
	});

	/** Fence a stringified block, normalizing a missing trailing newline. */
	const fenced = (open: string, block: string, close: string): string =>
		`${open}\n${block}${block.endsWith("\n") ? "" : "\n"}${close}\n\nbody\n`;

	const decodeVia = (source: string, codec: typeof YamlFrontmatter.YamlFrontmatter) =>
		Effect.flatMap(parseDoc(source), (document) => MarkdownFrontmatter.decodeWith(Meta, codec)(document));

	it.effect.prop(
		"yaml: stringify, parse and decode recovers the data",
		[MetaArb],
		([data]) =>
			Effect.gen(function* () {
				const block = yield* Yaml.stringify(data);
				assert.deepStrictEqual(yield* decodeVia(fenced("---", block, "---"), YamlFrontmatter.YamlFrontmatter), data);
			}),
		{ arbitrary: { runs: Depth.pick({ sample: 60, full: 600 }) } },
	);

	it.effect.prop(
		"toml: stringify, parse and decode recovers the data",
		[MetaArb],
		([data]) =>
			Effect.gen(function* () {
				const block = yield* Toml.stringify(data);
				assert.deepStrictEqual(yield* decodeVia(fenced("+++", block, "+++"), TomlFrontmatter.TomlFrontmatter), data);
			}),
		{ arbitrary: { runs: Depth.pick({ sample: 60, full: 600 }) } },
	);

	it.effect.prop(
		"json: stringify, parse and decode recovers the data",
		[MetaArb],
		([data]) =>
			Effect.gen(function* () {
				const block = yield* Jsonc.stringify(data);
				assert.deepStrictEqual(
					yield* decodeVia(fenced("---json", block, "---"), JsonFrontmatter.JsonFrontmatter),
					data,
				);
			}),
		{ arbitrary: { runs: Depth.pick({ sample: 60, full: 600 }) } },
	);
});
