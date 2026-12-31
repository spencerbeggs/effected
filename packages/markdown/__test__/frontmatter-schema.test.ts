// Unit coverage for the frontmatter schema composition seam (P3 Task 3):
// `MarkdownFrontmatter.decodeWith` and the `MarkdownDocument` frontmatter
// accessor. The round-trip property is in `frontmatter-schema.property.test.ts`.
//
// Naming note: the design doc's indicative spelling was `Frontmatter.schema`,
// but `Frontmatter` names the mdast-shaped capture node class (the Task 1
// co-location ruling), so the seam facade follows the package's
// Markdown-prefix convention instead — `MarkdownFrontmatter.decodeWith`.

import { assert, describe, it } from "@effect/vitest";
import { Effect, Option, Schema } from "effect";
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

describe("MarkdownFrontmatter.decodeWith", () => {
	it.effect("decodes yaml frontmatter to typed data end to end", () =>
		Effect.gen(function* () {
			const document = yield* parseDoc("---\ntitle: Hello\ncount: 2\n---\n\n# Body\n");
			const data = yield* MarkdownFrontmatter.decodeWith(Meta, YamlFrontmatter.YamlFrontmatter)(document);
			assert.deepStrictEqual(data, { title: "Hello", count: 2 });
		}),
	);

	it.effect("decodes toml frontmatter to typed data end to end", () =>
		Effect.gen(function* () {
			const document = yield* parseDoc('+++\ntitle = "Hello"\ncount = 2\n+++\n\n# Body\n');
			const data = yield* MarkdownFrontmatter.decodeWith(Meta, TomlFrontmatter.TomlFrontmatter)(document);
			assert.deepStrictEqual(data, { title: "Hello", count: 2 });
		}),
	);

	it.effect("decodes json frontmatter to typed data end to end", () =>
		Effect.gen(function* () {
			const document = yield* parseDoc('---json\n{ "title": "Hello", "count": 2 }\n---\n\n# Body\n');
			const data = yield* MarkdownFrontmatter.decodeWith(Meta, JsonFrontmatter.JsonFrontmatter)(document);
			assert.deepStrictEqual(data, { title: "Hello", count: 2 });
		}),
	);

	it.effect("fails typed with FrontmatterMissingError reason absent when the source has no block", () =>
		Effect.gen(function* () {
			const document = yield* parseDoc("# Just a heading\n");
			const error = yield* Effect.flip(MarkdownFrontmatter.decodeWith(Meta, YamlFrontmatter.YamlFrontmatter)(document));
			assert.strictEqual(error._tag, "FrontmatterMissingError");
			assert.instanceOf(error, MarkdownFrontmatter.FrontmatterMissingError);
			// Capture was ON here — the source genuinely carries no block.
			assert.strictEqual(error.reason, "absent");
		}),
	);

	it.effect("a fenced document parsed with capture off reports missing with reason captureDisabled", () =>
		Effect.gen(function* () {
			const document = yield* MarkdownDocument.parse("---\ntitle: Hello\n---\n");
			const error = yield* Effect.flip(MarkdownFrontmatter.decodeWith(Meta, YamlFrontmatter.YamlFrontmatter)(document));
			assert.strictEqual(error._tag, "FrontmatterMissingError");
			assert.instanceOf(error, MarkdownFrontmatter.FrontmatterMissingError);
			// The distinction this reason exists for: the source visibly opens
			// with a frontmatter block, but the parse ran with the toggle off.
			assert.strictEqual(error.reason, "captureDisabled");
		}),
	);

	it.effect("an unclosed fence is not frontmatter, so the reason is unclosed, never captureDisabled", () =>
		Effect.gen(function* () {
			// An opening fence with no close IS a thematic break plus content —
			// parsing with capture ON would capture nothing either, so
			// captureDisabled would be a lie here. The author meant a block,
			// though, so the reason names the missing closing fence.
			for (const frontmatter of [false, true]) {
				const document = yield* MarkdownDocument.parse(
					"---\ntitle: Hello\n\n# Body\n",
					Markdown.ParseOptions.make({ frontmatter }),
				);
				const error = yield* Effect.flip(
					MarkdownFrontmatter.decodeWith(Meta, YamlFrontmatter.YamlFrontmatter)(document),
				);
				assert.instanceOf(error, MarkdownFrontmatter.FrontmatterMissingError);
				assert.strictEqual(error.reason, "unclosed");
				assert.strictEqual(error.message, "the source opens with a frontmatter fence that is never closed");
			}
		}),
	);

	it.effect("propagates the codec's format mismatch error", () =>
		Effect.gen(function* () {
			const document = yield* parseDoc('+++\ntitle = "Hello"\ncount = 2\n+++\n');
			const error = yield* Effect.flip(MarkdownFrontmatter.decodeWith(Meta, YamlFrontmatter.YamlFrontmatter)(document));
			assert.strictEqual(error._tag, "FrontmatterFormatMismatchError");
		}),
	);

	it.effect("propagates the codec's decode error for unparseable content", () =>
		Effect.gen(function* () {
			const document = yield* parseDoc("---\n: [\n---\n");
			const error = yield* Effect.flip(MarkdownFrontmatter.decodeWith(Meta, YamlFrontmatter.YamlFrontmatter)(document));
			assert.strictEqual(error._tag, "FrontmatterDecodeError");
		}),
	);

	it.effect("fails typed with FrontmatterValidationError carrying the structured issue", () =>
		Effect.gen(function* () {
			const document = yield* parseDoc("---\ntitle: 42\ncount: 2\n---\n");
			const error = yield* Effect.flip(MarkdownFrontmatter.decodeWith(Meta, YamlFrontmatter.YamlFrontmatter)(document));
			assert.strictEqual(error._tag, "FrontmatterValidationError");
			assert.instanceOf(error, MarkdownFrontmatter.FrontmatterValidationError);
			// The issue is the structured v4 issue tree, never a string.
			assert.isObject(error.issue);
			assert.isString((error.issue as { readonly _tag: string })._tag);
		}),
	);
});

describe("MarkdownDocument.frontmatter", () => {
	it.effect("returns the captured node when frontmatter was parsed", () =>
		Effect.gen(function* () {
			const document = yield* parseDoc("---\ntitle: Hello\n---\n\nbody\n");
			const node = Option.getOrThrow(document.frontmatter);
			assert.strictEqual(node.type, "frontmatter");
			assert.strictEqual(node.format, "yaml");
			// Task 1 pinned capture semantics: the value carries the raw text
			// between the fences without the final line terminator.
			assert.strictEqual(node.value, "title: Hello");
			assert.strictEqual(node, document.root.children[0]);
		}),
	);

	it.effect("is Option.none when the document has no frontmatter", () =>
		Effect.gen(function* () {
			const document = yield* parseDoc("# Heading\n");
			assert.isTrue(Option.isNone(document.frontmatter));
		}),
	);

	it.effect("is Option.none for a fenced document parsed with capture off", () =>
		Effect.gen(function* () {
			const document = yield* MarkdownDocument.parse("---\ntitle: Hello\n---\n");
			assert.isTrue(Option.isNone(document.frontmatter));
		}),
	);
});

describe("MarkdownDocument.hasFrontmatterBlock", () => {
	it.effect("is true for a fenced document parsed with capture off — the disambiguating signal", () =>
		Effect.gen(function* () {
			const document = yield* MarkdownDocument.parse("---\ntitle: Hello\n---\n\nbody\n");
			// The pair the accessor alone cannot distinguish: no capture node,
			// but the source structurally opens with a frontmatter block.
			assert.isTrue(Option.isNone(document.frontmatter));
			assert.isTrue(document.hasFrontmatterBlock);
		}),
	);

	it.effect("is true when the block was captured too — it reads the source, not the parse options", () =>
		Effect.gen(function* () {
			const document = yield* parseDoc("---\ntitle: Hello\n---\n\nbody\n");
			assert.isTrue(Option.isSome(document.frontmatter));
			assert.isTrue(document.hasFrontmatterBlock);
		}),
	);

	it.effect("recognizes the whole closed fence grammar: toml and json fences", () =>
		Effect.gen(function* () {
			const toml = yield* MarkdownDocument.parse('+++\ntitle = "Hello"\n+++\n');
			assert.isTrue(toml.hasFrontmatterBlock);
			const json = yield* MarkdownDocument.parse('---json\n{ "title": "Hello" }\n---\n');
			assert.isTrue(json.hasFrontmatterBlock);
		}),
	);

	it.effect("is false when the source has no block", () =>
		Effect.gen(function* () {
			const document = yield* MarkdownDocument.parse("# Heading\n");
			assert.isFalse(document.hasFrontmatterBlock);
		}),
	);

	it.effect("is false for an unclosed fence — an opening fence with no close is not frontmatter", () =>
		Effect.gen(function* () {
			const document = yield* MarkdownDocument.parse("---\ntitle: Hello\n\n# Body\n");
			assert.isFalse(document.hasFrontmatterBlock);
		}),
	);

	it.effect("is false for a fence below the head of the document", () =>
		Effect.gen(function* () {
			const document = yield* MarkdownDocument.parse("intro\n\n---\ntitle: Hello\n---\n");
			assert.isFalse(document.hasFrontmatterBlock);
		}),
	);
});
