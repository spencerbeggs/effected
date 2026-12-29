import { assert, describe, it } from "@effect/vitest";
import * as Index from "../src/index.js";
import * as Jsonc from "../src/Jsonc.js";
import * as JsoncEdit from "../src/JsoncEdit.js";
import * as JsoncFingerprint from "../src/JsoncFingerprint.js";
import * as JsoncFormat from "../src/JsoncFormat.js";
import * as JsoncNode from "../src/JsoncNode.js";
import * as JsoncVisitor from "../src/JsoncVisitor.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("Jsonc exports its options, its two errors with their code vocabularies, the schemas and the operations", () => {
		assert.deepStrictEqual(keys(Jsonc), [
			"FromString",
			"JsoncParseError",
			"JsoncStringifyError",
			"ParseErrorCode",
			"ParseErrorDetail",
			"ParseOptions",
			"StringifyErrorCode",
			"StringifyOptions",
			"bind",
			"equals",
			"equalsValue",
			"parse",
			"parseResult",
			"parseTree",
			"parseTreeResult",
			"schemaFromString",
			"stringify",
			"stringifyResult",
			"stripComments",
		]);
	});
	it("JsoncEdit exports the edit, the range, the formatting options and applyAll", () => {
		assert.deepStrictEqual(keys(JsoncEdit), ["FormattingOptions", "JsoncEdit", "Range", "applyAll"]);
	});
	it("JsoncFingerprint exports its options, its error with the code vocabulary, and the operations", () => {
		assert.deepStrictEqual(keys(JsoncFingerprint), [
			"CanonicalizeErrorCode",
			"CanonicalizeOptions",
			"HashTextOptions",
			"JsoncCanonicalizeError",
			"canonicalize",
			"canonicalizeResult",
			"hash",
			"hashResult",
			"hashText",
			"hashTextResult",
			"normalizeEol",
		]);
	});
	it("JsoncFormat exports format and modify with their variants, and the error a modify raises", () => {
		assert.deepStrictEqual(keys(JsoncFormat), [
			"JsoncModificationError",
			"format",
			"formatToString",
			"modify",
			"modifyResult",
		]);
	});
	it("JsoncNode exports the node and its type vocabulary, and not the constructor that skips validation", () => {
		assert.deepStrictEqual(keys(JsoncNode), ["JsoncNode", "Type"]);
	});
	it("JsoncVisitor exports its event union and visit", () => {
		assert.deepStrictEqual(keys(JsoncVisitor), ["Event", "visit"]);
	});
	it("the index lists the six modules and nothing else", () => {
		assert.deepStrictEqual(keys(Index), [
			"Jsonc",
			"JsoncEdit",
			"JsoncFingerprint",
			"JsoncFormat",
			"JsoncNode",
			"JsoncVisitor",
		]);
	});
	it("a class is the same one whichever way it is reached", () => {
		assert.strictEqual(Index.Jsonc.JsoncParseError, Jsonc.JsoncParseError);
		assert.strictEqual(Index.Jsonc.ParseErrorDetail, Jsonc.ParseErrorDetail);
		assert.strictEqual(Index.Jsonc.JsoncStringifyError, Jsonc.JsoncStringifyError);
		assert.strictEqual(Index.JsoncEdit.JsoncEdit, JsoncEdit.JsoncEdit);
		assert.strictEqual(Index.JsoncFingerprint.JsoncCanonicalizeError, JsoncFingerprint.JsoncCanonicalizeError);
		assert.strictEqual(Index.JsoncFormat.JsoncModificationError, JsoncFormat.JsoncModificationError);
		assert.strictEqual(Index.JsoncNode.JsoncNode, JsoncNode.JsoncNode);
	});
	it("each Schema.Class keeps the identifier it decodes and reports under", () => {
		// The identifiers are frozen: decode messages and generated schemas carry them.
		assert.deepStrictEqual(
			{
				CanonicalizeOptions: JsoncFingerprint.CanonicalizeOptions.identifier,
				FormattingOptions: JsoncEdit.FormattingOptions.identifier,
				HashTextOptions: JsoncFingerprint.HashTextOptions.identifier,
				JsoncEdit: JsoncEdit.JsoncEdit.identifier,
				JsoncNode: JsoncNode.JsoncNode.identifier,
				ParseErrorDetail: Jsonc.ParseErrorDetail.identifier,
				ParseOptions: Jsonc.ParseOptions.identifier,
				Range: JsoncEdit.Range.identifier,
				StringifyOptions: Jsonc.StringifyOptions.identifier,
			},
			{
				CanonicalizeOptions: "JsoncCanonicalizeOptions",
				FormattingOptions: "JsoncFormattingOptions",
				HashTextOptions: "JsoncTextHashOptions",
				JsoncEdit: "JsoncEdit",
				JsoncNode: "JsoncNode",
				ParseErrorDetail: "JsoncParseErrorDetail",
				ParseOptions: "JsoncParseOptions",
				Range: "JsoncRange",
				StringifyOptions: "JsoncStringifyOptions",
			},
		);
	});
	it("no Schema.Class carries a static of its own: each one is an export of the module", () => {
		const own = (cls: object): ReadonlyArray<string> =>
			Object.getOwnPropertyNames(cls).filter((name) => !["length", "name", "prototype"].includes(name));
		const classes = {
			CanonicalizeOptions: JsoncFingerprint.CanonicalizeOptions,
			FormattingOptions: JsoncEdit.FormattingOptions,
			HashTextOptions: JsoncFingerprint.HashTextOptions,
			JsoncEdit: JsoncEdit.JsoncEdit,
			JsoncNode: JsoncNode.JsoncNode,
			ParseErrorDetail: Jsonc.ParseErrorDetail,
			ParseOptions: Jsonc.ParseOptions,
			Range: JsoncEdit.Range,
			StringifyOptions: Jsonc.StringifyOptions,
		};
		for (const [name, cls] of Object.entries(classes)) assert.deepStrictEqual(own(cls), [], name);
		// The control: a class that declares one shows it.
		assert.deepStrictEqual(
			own(
				class extends JsoncEdit.JsoncEdit {
					static readonly extra = 1;
				},
			),
			["extra"],
		);
	});
});
