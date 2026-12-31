import { assert, describe, it } from "@effect/vitest";
import { Equal, Schema } from "effect";
import * as CommentStyle from "../src/CommentStyle.js";
import * as Section from "../src/Section.js";

describe("Section.Id", () => {
	it("builds a Section from an identity plus content", () => {
		const id = Section.Id.make({ key: "example-tool", commentStyle: CommentStyle.hash });
		const section = id.section("echo hi");
		assert.strictEqual(section.key, "example-tool");
		assert.strictEqual(section.content, "echo hi");
		assert.isTrue(Equal.equals(section.commentStyle, CommentStyle.hash));
	});

	it("requires a comment style, so a shell marker can never land in a TypeScript file by omission", () => {
		// @ts-expect-error commentStyle is required — no silent "#" default.
		assert.throws(() => Section.Id.make({ key: "example-tool" }));
	});

	describe("key validation", () => {
		it("accepts the documented key shape", () => {
			for (const key of ["a", "example-tool", "Example.Tool_2", "SAVVY-LINT", "x9"]) {
				const id = Section.Id.make({ key, commentStyle: CommentStyle.hash });
				assert.strictEqual(id.key, key);
			}
		});

		it("refuses a key that would break the marker grammar", () => {
			// Whitespace would make the scanner's key capture ambiguous; the other
			// characters cannot appear in a marker the scanner can read back.
			for (const key of ["", " ", "two words", "-leading", ".leading", "has/slash", "has\nnewline"]) {
				assert.throws(() => Section.Id.make({ key, commentStyle: CommentStyle.hash }), undefined, undefined, key);
			}
		});
	});

	describe("identity", () => {
		it("is case-sensitive: a key is the exact string in the file", () => {
			const lower = Section.Id.make({ key: "savvy-lint", commentStyle: CommentStyle.hash });
			const upper = Section.Id.make({ key: "SAVVY-LINT", commentStyle: CommentStyle.hash });
			assert.isFalse(Equal.equals(lower, upper));
		});

		it("distinguishes the same key under different comment styles", () => {
			const hash = Section.Id.make({ key: "k", commentStyle: CommentStyle.hash });
			const slash = Section.Id.make({ key: "k", commentStyle: CommentStyle.slash });
			assert.isFalse(Equal.equals(hash, slash));
		});

		it("compares equal across separately constructed but equal styles", () => {
			const a = Section.Id.make({ key: "k", commentStyle: CommentStyle.CommentStyle.make({ prefix: "#" }) });
			const b = Section.Id.make({ key: "k", commentStyle: CommentStyle.CommentStyle.make({ prefix: "#" }) });
			assert.isTrue(Equal.equals(a, b));
		});
	});
});

describe("Section", () => {
	const style = CommentStyle.CommentStyle.make({ prefix: "#" });
	const make = (content: string) => Section.Section.make({ key: "k", commentStyle: style, content });

	it("exposes its identity", () => {
		const section = make("body");
		assert.isTrue(Equal.equals(section.id, Section.Id.make({ key: "k", commentStyle: style })));
	});

	it("replaces content without disturbing identity", () => {
		const next = make("body").withContent("other");
		assert.strictEqual(next.content, "other");
		assert.isTrue(Equal.equals(next.id, make("body").id));
	});

	it("compares structurally on content", () => {
		assert.isTrue(Equal.equals(make("body"), make("body")));
		assert.isFalse(Equal.equals(make("body"), make("other")));
	});

	it("treats whitespace as significant, unlike the v3 normalized comparison", () => {
		// v3 collapsed whitespace before comparing, so an indentation-only
		// template change reported Unchanged and never reached the file.
		assert.isFalse(Equal.equals(make("a b"), make("a  b")));
		assert.isFalse(Equal.equals(make("body"), make("  body")));
	});
});

describe("Section.Key JSON Schema export", () => {
	it("exports its key pattern, standalone and inside Section.Id", () => {
		const pattern = "^[A-Za-z0-9][A-Za-z0-9._-]*$";
		assert.nestedPropertyVal(Schema.toJsonSchemaDocument(Section.Key), "schema.pattern", pattern);
		assert.nestedPropertyVal(
			Schema.toJsonSchemaDocument(Section.Id),
			"definitions.SectionIdEncoded.properties.key.pattern",
			pattern,
		);
	});
});
