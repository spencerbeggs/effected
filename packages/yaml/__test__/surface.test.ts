import { assert, describe, it } from "@effect/vitest";
import * as Index from "../src/index.js";
import * as Yaml from "../src/Yaml.js";
import * as YamlDiagnostic from "../src/YamlDiagnostic.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlEdit from "../src/YamlEdit.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlLint from "../src/YamlLint.js";
import * as YamlNode from "../src/YamlNode.js";
import * as YamlToken from "../src/YamlToken.js";
import * as YamlVisitor from "../src/YamlVisitor.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

/** Each class of the package but its four errors, under the name it is reached by. */
const CLASSES = {
	"Yaml.ParseOptions": Yaml.ParseOptions,
	"Yaml.StringifyOptions": Yaml.StringifyOptions,
	"YamlDiagnostic.YamlDiagnostic": YamlDiagnostic.YamlDiagnostic,
	"YamlDocument.Directive": YamlDocument.Directive,
	"YamlDocument.YamlDocument": YamlDocument.YamlDocument,
	"YamlEdit.Range": YamlEdit.Range,
	"YamlEdit.YamlEdit": YamlEdit.YamlEdit,
	"YamlFormat.FormatOptions": YamlFormat.FormatOptions,
	"YamlLint.Config": YamlLint.Config,
	"YamlLint.Diagnostic": YamlLint.Diagnostic,
	"YamlLint.StyleConflict": YamlLint.StyleConflict,
	"YamlLint.StyleEvidence": YamlLint.StyleEvidence,
	"YamlLint.StyleFloor": YamlLint.StyleFloor,
	"YamlLint.StyleFloorTally": YamlLint.StyleFloorTally,
	"YamlLint.StyleVote": YamlLint.StyleVote,
	"YamlLint.StyleVoteTally": YamlLint.StyleVoteTally,
	"YamlNode.YamlAlias": YamlNode.YamlAlias,
	"YamlNode.YamlMap": YamlNode.YamlMap,
	"YamlNode.YamlPair": YamlNode.YamlPair,
	"YamlNode.YamlScalar": YamlNode.YamlScalar,
	"YamlNode.YamlSeq": YamlNode.YamlSeq,
	"YamlToken.YamlToken": YamlToken.YamlToken,
};

/** The four errors, under the name each is reached by. */
const ERRORS = {
	"Yaml.YamlParseError": Yaml.YamlParseError,
	"Yaml.YamlStringifyError": Yaml.YamlStringifyError,
	"YamlFormat.YamlModificationError": YamlFormat.YamlModificationError,
	"YamlLint.YamlStyleConflictError": YamlLint.YamlStyleConflictError,
};

describe("the module surfaces", () => {
	it("Yaml exports its options, its two errors, the schemas and the operations", () => {
		assert.deepStrictEqual(keys(Yaml), [
			"FromString",
			"ParseOptions",
			"StringifyOptions",
			"YamlParseError",
			"YamlStringifyError",
			"bind",
			"equals",
			"equalsValue",
			"parse",
			"parseAll",
			"parseAllResult",
			"parseResult",
			"schemaAllFromString",
			"schemaFromString",
			"stringify",
			"stringifyResult",
			"stripComments",
		]);
	});
	it("YamlDiagnostic exports the diagnostic, its two functions and the code vocabularies", () => {
		assert.deepStrictEqual(keys(YamlDiagnostic), [
			"ComposerErrorCode",
			"ErrorCode",
			"LexErrorCode",
			"ModifyErrorCode",
			"ParseErrorCode",
			"StringifyErrorCode",
			"YamlDiagnostic",
			"fromRaw",
			"isFatal",
		]);
	});
	it("YamlDocument exports the document, its directive, its codecs and the parse family", () => {
		assert.deepStrictEqual(keys(YamlDocument), [
			"Directive",
			"FromString",
			"YamlDocument",
			"parse",
			"parseAll",
			"parseAllResult",
			"parseResult",
			"schemaFromString",
		]);
	});
	it("YamlEdit exports the edit, the range and applyAll", () => {
		assert.deepStrictEqual(keys(YamlEdit), ["Range", "YamlEdit", "applyAll"]);
	});
	it("YamlFormat exports format and modify with their variants, the options and the error they raise", () => {
		assert.deepStrictEqual(keys(YamlFormat), [
			"FormatOptions",
			"YamlModificationError",
			"format",
			"formatToString",
			"modify",
			"modifyResult",
			"modifyToString",
			"modifyToStringResult",
		]);
	});
	it("YamlLint exports the config and its presets, the rule model, the evidence and the operations", () => {
		assert.deepStrictEqual(keys(YamlLint), [
			"Config",
			"Diagnostic",
			"RuleSetting",
			"Severity",
			"StyleConflict",
			"StyleEvidence",
			"StyleFloor",
			"StyleFloorTally",
			"StyleVote",
			"StyleVoteTally",
			"YamlStyleConflictError",
			"builtins",
			"combineEvidence",
			"defaultConfig",
			"emptyEvidence",
			"fixReportResult",
			"fixResult",
			"fromObservations",
			"inferLenient",
			"inferStrictResult",
			"lint",
			"observe",
			"relaxedConfig",
			"resolveLenient",
			"resolveStrictResult",
		]);
	});
	it("YamlNode exports the node classes, their union and the style vocabularies", () => {
		assert.deepStrictEqual(keys(YamlNode), [
			"CollectionStyle",
			"QuoteCompat",
			"QuoteStyle",
			"ScalarChomp",
			"ScalarStyle",
			"YamlAlias",
			"YamlMap",
			"YamlNode",
			"YamlPair",
			"YamlScalar",
			"YamlSeq",
		]);
	});
	it("YamlToken exports the token, its kinds and the two ways to tokenize", () => {
		assert.deepStrictEqual(keys(YamlToken), ["Kind", "YamlToken", "stream", "tokenizeResult"]);
	});
	it("YamlVisitor exports its event union and visit", () => {
		assert.deepStrictEqual(keys(YamlVisitor), ["Event", "visit"]);
	});
	it("the index lists the nine modules and nothing else", () => {
		assert.deepStrictEqual(keys(Index), [
			"Yaml",
			"YamlDiagnostic",
			"YamlDocument",
			"YamlEdit",
			"YamlFormat",
			"YamlLint",
			"YamlNode",
			"YamlToken",
			"YamlVisitor",
		]);
	});
	it("a class is the same one whichever way it is reached", () => {
		const index: Readonly<Record<string, Readonly<Record<string, unknown>>>> = { ...Index };
		for (const [name, cls] of Object.entries({ ...CLASSES, ...ERRORS })) {
			const [module = "", member = ""] = name.split(".");
			assert.strictEqual(index[module]?.[member], cls, name);
		}
	});
	it("each class keeps the identifier it decodes and reports under", () => {
		// The identifiers are frozen: decode messages and generated schemas carry them.
		assert.deepStrictEqual(Object.fromEntries(Object.entries(CLASSES).map(([name, cls]) => [name, cls.identifier])), {
			"Yaml.ParseOptions": "YamlParseOptions",
			"Yaml.StringifyOptions": "YamlStringifyOptions",
			"YamlDiagnostic.YamlDiagnostic": "YamlDiagnostic",
			"YamlDocument.Directive": "YamlDirective",
			"YamlDocument.YamlDocument": "YamlDocument",
			"YamlEdit.Range": "YamlRange",
			"YamlEdit.YamlEdit": "YamlEdit",
			"YamlFormat.FormatOptions": "YamlFormattingOptions",
			"YamlLint.Config": "YamlLintConfig",
			"YamlLint.Diagnostic": "YamlLintDiagnostic",
			"YamlLint.StyleConflict": "StyleConflict",
			"YamlLint.StyleEvidence": "StyleEvidence",
			"YamlLint.StyleFloor": "StyleFloor",
			"YamlLint.StyleFloorTally": "StyleFloorTally",
			"YamlLint.StyleVote": "StyleVote",
			"YamlLint.StyleVoteTally": "StyleVoteTally",
			"YamlNode.YamlAlias": "YamlAlias",
			"YamlNode.YamlMap": "YamlMap",
			"YamlNode.YamlPair": "YamlPair",
			"YamlNode.YamlScalar": "YamlScalar",
			"YamlNode.YamlSeq": "YamlSeq",
			"YamlToken.YamlToken": "YamlToken",
		});
	});
	it("each tagged class keeps the tag it is told apart by", () => {
		const tags = Object.entries({ ...YamlNode, ...YamlLint }).flatMap(([name, cls]) =>
			"fields" in cls && "_tag" in cls.fields ? [[name, cls.fields._tag.schema.literal]] : [],
		);
		assert.deepStrictEqual(tags.map(([name]) => name).sort(), [
			"StyleFloor",
			"StyleVote",
			"YamlAlias",
			"YamlMap",
			"YamlPair",
			"YamlScalar",
			"YamlSeq",
			"YamlStyleConflictError",
		]);
		for (const [name, tag] of tags) assert.strictEqual(tag, name);
	});
	it("each error keeps its identifier and its tag", () => {
		assert.strictEqual(new Yaml.YamlParseError({ diagnostics: [], input: "" })._tag, "YamlParseError");
		assert.strictEqual(new Yaml.YamlStringifyError({ diagnostics: [], value: 1 })._tag, "YamlStringifyError");
		assert.strictEqual(
			new YamlFormat.YamlModificationError({ diagnostics: [], path: [] })._tag,
			"YamlModificationError",
		);
		assert.strictEqual(new YamlLint.YamlStyleConflictError({ conflicts: [] })._tag, "YamlStyleConflictError");
		assert.deepStrictEqual(Object.fromEntries(Object.entries(ERRORS).map(([name, cls]) => [name, cls.identifier])), {
			"Yaml.YamlParseError": "YamlParseError",
			"Yaml.YamlStringifyError": "YamlStringifyError",
			"YamlFormat.YamlModificationError": "YamlModificationError",
			"YamlLint.YamlStyleConflictError": "YamlStyleConflictError",
		});
	});
	it("no class carries a static of its own: each one is an export of the module", () => {
		const own = (cls: object): ReadonlyArray<string> =>
			Object.getOwnPropertyNames(cls).filter((name) => !["length", "name", "prototype"].includes(name));
		for (const [name, cls] of Object.entries({ ...CLASSES, ...ERRORS })) assert.deepStrictEqual(own(cls), [], name);
		// The control: a class that declares one shows it.
		assert.deepStrictEqual(
			own(
				class extends YamlEdit.YamlEdit {
					static readonly extra = 1;
				},
			),
			["extra"],
		);
	});
});
