import { assert, describe, it } from "@effect/vitest";
import * as TomlDiagnostic from "../src/TomlDiagnostic.js";
import * as TomlDocument from "../src/TomlDocument.js";
import * as TomlEdit from "../src/TomlEdit.js";
import * as TomlFormat from "../src/TomlFormat.js";
import * as TomlNode from "../src/TomlNode.js";
import * as TomlVisitor from "../src/TomlVisitor.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

/** Each class of the package but its three errors, under the name it is reached by. */
const CLASSES = {
	"TomlDiagnostic.TomlDiagnostic": TomlDiagnostic.TomlDiagnostic,
	"TomlDocument.TomlDocument": TomlDocument.TomlDocument,
	"TomlEdit.Range": TomlEdit.Range,
	"TomlEdit.TomlEdit": TomlEdit.TomlEdit,
	"TomlFormat.InsertTableOptions": TomlFormat.InsertTableOptions,
	"TomlFormat.Options": TomlFormat.Options,
	"TomlNode.TomlArray": TomlNode.TomlArray,
	"TomlNode.TomlArrayTableHeader": TomlNode.TomlArrayTableHeader,
	"TomlNode.TomlBoolean": TomlNode.TomlBoolean,
	"TomlNode.TomlDateTimeLiteral": TomlNode.TomlDateTimeLiteral,
	"TomlNode.TomlFloat": TomlNode.TomlFloat,
	"TomlNode.TomlInlineEntry": TomlNode.TomlInlineEntry,
	"TomlNode.TomlInlineTable": TomlNode.TomlInlineTable,
	"TomlNode.TomlInteger": TomlNode.TomlInteger,
	"TomlNode.TomlKey": TomlNode.TomlKey,
	"TomlNode.TomlKeyValue": TomlNode.TomlKeyValue,
	"TomlNode.TomlString": TomlNode.TomlString,
	"TomlNode.TomlTableHeader": TomlNode.TomlTableHeader,
	"TomlNode.TomlTrivia": TomlNode.TomlTrivia,
};

/** The three errors, under the name each is reached by. */
const ERRORS = {
	"TomlFormat.TomlModificationError": TomlFormat.TomlModificationError,
};

describe("the module surfaces", () => {
	it("TomlDiagnostic exports the diagnostic, what builds one from an engine record, and the code vocabularies", () => {
		assert.deepStrictEqual(keys(TomlDiagnostic), [
			"ErrorCode",
			"LexErrorCode",
			"ParseErrorCode",
			"SemanticErrorCode",
			"StringifyErrorCode",
			"TomlDiagnostic",
			"fromRaw",
		]);
	});
	it("TomlDocument exports the document, its codec and parse", () => {
		assert.deepStrictEqual(keys(TomlDocument), ["FromString", "TomlDocument", "parse", "parseResult"]);
	});
	it("TomlEdit exports the edit, the range and applyAll", () => {
		assert.deepStrictEqual(keys(TomlEdit), ["Range", "TomlEdit", "applyAll"]);
	});
	it("TomlFormat exports format, modify and insertTable with their variants, their options and the error they raise", () => {
		assert.deepStrictEqual(keys(TomlFormat), [
			"InsertTableOptions",
			"Options",
			"TomlModificationError",
			"format",
			"formatToString",
			"insertTable",
			"insertTableResult",
			"insertTableToString",
			"insertTableToStringResult",
			"modify",
			"modifyResult",
			"modifyToString",
			"modifyToStringResult",
		]);
	});
	it("TomlNode exports the node classes, their two unions and the two spelling vocabularies", () => {
		assert.deepStrictEqual(keys(TomlNode), [
			"Expression",
			"KeyKind",
			"StringStyle",
			"TomlArray",
			"TomlArrayTableHeader",
			"TomlBoolean",
			"TomlDateTimeLiteral",
			"TomlFloat",
			"TomlInlineEntry",
			"TomlInlineTable",
			"TomlInteger",
			"TomlKey",
			"TomlKeyValue",
			"TomlString",
			"TomlTableHeader",
			"TomlTrivia",
			"ValueNode",
		]);
	});
	it("TomlVisitor exports its event union and visit", () => {
		assert.deepStrictEqual(keys(TomlVisitor), ["Event", "visit"]);
	});
	it("each class keeps the identifier it decodes and reports under", () => {
		// The identifiers are frozen: decode messages and generated schemas carry them.
		assert.deepStrictEqual(Object.fromEntries(Object.entries(CLASSES).map(([name, cls]) => [name, cls.identifier])), {
			"TomlDiagnostic.TomlDiagnostic": "TomlDiagnostic",
			"TomlDocument.TomlDocument": "TomlDocument",
			"TomlEdit.Range": "TomlRange",
			"TomlEdit.TomlEdit": "TomlEdit",
			"TomlFormat.InsertTableOptions": "TomlInsertTableOptions",
			"TomlFormat.Options": "TomlFormattingOptions",
			"TomlNode.TomlArray": "TomlArray",
			"TomlNode.TomlArrayTableHeader": "TomlArrayTableHeader",
			"TomlNode.TomlBoolean": "TomlBoolean",
			"TomlNode.TomlDateTimeLiteral": "TomlDateTimeLiteral",
			"TomlNode.TomlFloat": "TomlFloat",
			"TomlNode.TomlInlineEntry": "TomlInlineEntry",
			"TomlNode.TomlInlineTable": "TomlInlineTable",
			"TomlNode.TomlInteger": "TomlInteger",
			"TomlNode.TomlKey": "TomlKey",
			"TomlNode.TomlKeyValue": "TomlKeyValue",
			"TomlNode.TomlString": "TomlString",
			"TomlNode.TomlTableHeader": "TomlTableHeader",
			"TomlNode.TomlTrivia": "TomlTrivia",
		});
	});
	it("each node class keeps the tag it is told apart by", () => {
		const tags = Object.entries(TomlNode).flatMap(([name, cls]) =>
			"fields" in cls && "_tag" in cls.fields ? [[name, cls.fields._tag.schema.literal]] : [],
		);
		assert.lengthOf(tags, 13);
		for (const [name, tag] of tags) assert.strictEqual(tag, name);
	});
	it("each error keeps its identifier and its tag", () => {
		const diagnostic = TomlDiagnostic.fromRaw("", { code: "DuplicateKey", message: "m", offset: 0, length: 0 });
		assert.strictEqual(new TomlFormat.TomlModificationError({ diagnostic })._tag, "TomlModificationError");
		assert.deepStrictEqual(Object.fromEntries(Object.entries(ERRORS).map(([name, cls]) => [name, cls.identifier])), {
			"TomlFormat.TomlModificationError": "TomlModificationError",
		});
	});
	it("no class carries a static of its own: each one is an export of the module", () => {
		const own = (cls: object): ReadonlyArray<string> =>
			Object.getOwnPropertyNames(cls).filter((name) => !["length", "name", "prototype"].includes(name));
		for (const [name, cls] of Object.entries({ ...CLASSES, ...ERRORS })) assert.deepStrictEqual(own(cls), [], name);
		// The control: a class that declares one shows it.
		assert.deepStrictEqual(
			own(
				class extends TomlEdit.TomlEdit {
					static readonly extra = 1;
				},
			),
			["extra"],
		);
	});
});
