import { assert, describe, it } from "@effect/vitest";
import * as CommentStyle from "../src/CommentStyle.js";
import * as Index from "../src/index.js";
import * as ManagedSection from "../src/ManagedSection.js";
import * as Section from "../src/Section.js";
import * as SectionDialect from "../src/SectionDialect.js";
import * as SectionDocument from "../src/SectionDocument.js";
import * as SectionOutcome from "../src/SectionOutcome.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("CommentStyle exports the class and its presets", () => {
		assert.deepStrictEqual(keys(CommentStyle), [
			"CommentStyle",
			"block",
			"dash",
			"hash",
			"html",
			"presets",
			"semicolon",
			"slash",
		]);
	});

	it("ManagedSection exports the service, its layers, its double and its file error", () => {
		assert.deepStrictEqual(keys(ManagedSection), [
			"ManagedSection",
			"SectionFileError",
			"layer",
			"layerTest",
			"layerWith",
			"makeTest",
		]);
	});

	it("Section, SectionDialect, SectionDocument and SectionOutcome export their members", () => {
		assert.deepStrictEqual(keys(Section), ["Id", "Key", "PlacedSection", "Section"]);
		assert.deepStrictEqual(keys(SectionDialect), ["SectionDialect", "SectionRenderError", "defaultDialect"]);
		assert.deepStrictEqual(keys(SectionDocument), [
			"SectionDocument",
			"SectionParseError",
			"makeParseErrorAt",
			"parse",
			"parseResult",
		]);
		assert.deepStrictEqual(keys(SectionOutcome), ["CheckOutcome", "SyncOutcome"]);
	});

	it("the index lists the six modules", () => {
		assert.deepStrictEqual(keys(Index), [
			"CommentStyle",
			"ManagedSection",
			"Section",
			"SectionDialect",
			"SectionDocument",
			"SectionOutcome",
		]);
		assert.strictEqual(Index.CommentStyle, CommentStyle);
		assert.strictEqual(Index.ManagedSection, ManagedSection);
		assert.strictEqual(Index.Section, Section);
		assert.strictEqual(Index.SectionDialect, SectionDialect);
		assert.strictEqual(Index.SectionDocument, SectionDocument);
		assert.strictEqual(Index.SectionOutcome, SectionOutcome);
		assert.strictEqual(Index.SectionDocument.SectionParseError, SectionDocument.SectionParseError);
	});

	it("keeps the service key and every class identifier", () => {
		assert.strictEqual(ManagedSection.ManagedSection.key, "@effected/templates/ManagedSection");
		assert.strictEqual(CommentStyle.CommentStyle.identifier, "CommentStyle");
		assert.strictEqual(Section.Id.identifier, "SectionId");
		assert.strictEqual(Section.Section.identifier, "Section");
		assert.strictEqual(Section.PlacedSection.identifier, "PlacedSection");
		assert.strictEqual(SectionDialect.SectionDialect.identifier, "SectionDialect");
		assert.strictEqual(SectionDocument.SectionDocument.identifier, "SectionDocument");
	});

	it("names every error's identifier and tag after its class", () => {
		const errors = [
			[SectionDialect.SectionRenderError, { reason: "markerInContent", key: "k" }, "SectionRenderError"],
			[SectionDocument.SectionParseError, { reason: "orphanedEnd", line: 1 }, "SectionParseError"],
			[ManagedSection.SectionFileError, { path: "p", operation: "read", cause: "c" }, "SectionFileError"],
		] as const;
		for (const [ErrorClass, fields, name] of errors) {
			const error = new (ErrorClass as new (input: object) => { readonly _tag: string })(fields);
			assert.strictEqual(ErrorClass.identifier, name);
			assert.strictEqual(ErrorClass.name, name);
			assert.strictEqual(error._tag, name);
		}
	});
});
