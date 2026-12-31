import { assert, describe, it } from "@effect/vitest";
import * as FrontmatterSource from "../src/FrontmatterSource.js";
import * as InlineDirectives from "../src/InlineDirectives.js";
import * as Index from "../src/index.js";
import * as JsonFrontmatter from "../src/JsonFrontmatter.js";
import * as LintConfig from "../src/LintConfig.js";
import * as LintContext from "../src/LintContext.js";
import * as LintDiagnostic from "../src/LintDiagnostic.js";
import * as LintRule from "../src/LintRule.js";
import * as LintRules from "../src/LintRules.js";
import * as Markdown from "../src/Markdown.js";
import * as MarkdownDiagnostic from "../src/MarkdownDiagnostic.js";
import * as MarkdownDocument from "../src/MarkdownDocument.js";
import * as MarkdownEdit from "../src/MarkdownEdit.js";
import * as MarkdownFormat from "../src/MarkdownFormat.js";
import * as MarkdownFrontmatter from "../src/MarkdownFrontmatter.js";
import * as MarkdownLint from "../src/MarkdownLint.js";
import * as MarkdownlintAdapter from "../src/MarkdownlintAdapter.js";
import * as MarkdownlintConfigFile from "../src/MarkdownlintConfigFile.js";
import * as MarkdownNode from "../src/MarkdownNode.js";
import * as MarkdownOutline from "../src/MarkdownOutline.js";
import * as MarkdownProse from "../src/MarkdownProse.js";
import * as MarkdownStringify from "../src/MarkdownStringify.js";
import * as MarkdownTransform from "../src/MarkdownTransform.js";
import * as MarkdownVisitor from "../src/MarkdownVisitor.js";
import * as Mdast from "../src/Mdast.js";
import * as PositionMapping from "../src/PositionMapping.js";
import * as SchemaResolver from "../src/SchemaResolver.js";
import * as TomlFrontmatter from "../src/TomlFrontmatter.js";
import * as YamlFrontmatter from "../src/YamlFrontmatter.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

/** Each schema class of the package but its errors, under the name it is reached by. */
const CLASSES = {
	"FrontmatterSource.Block": FrontmatterSource.Block,
	"FrontmatterSource.Split": FrontmatterSource.Split,
	"LintDiagnostic.LintDiagnostic": LintDiagnostic.LintDiagnostic,
	"LintDiagnostic.LintFixInfo": LintDiagnostic.LintFixInfo,
	"LintRule.LintRule": LintRule.LintRule,
	"Markdown.ParseOptions": Markdown.ParseOptions,
	"MarkdownDiagnostic.MarkdownDiagnostic": MarkdownDiagnostic.MarkdownDiagnostic,
	"MarkdownDocument.MarkdownDocument": MarkdownDocument.MarkdownDocument,
	"MarkdownEdit.MarkdownEdit": MarkdownEdit.MarkdownEdit,
	"MarkdownEdit.Range": MarkdownEdit.Range,
	"MarkdownFormat.FormatOptions": MarkdownFormat.FormatOptions,
	"MarkdownNode.Blockquote": MarkdownNode.Blockquote,
	"MarkdownNode.Break": MarkdownNode.Break,
	"MarkdownNode.Code": MarkdownNode.Code,
	"MarkdownNode.Definition": MarkdownNode.Definition,
	"MarkdownNode.Delete": MarkdownNode.Delete,
	"MarkdownNode.Emphasis": MarkdownNode.Emphasis,
	"MarkdownNode.FootnoteDefinition": MarkdownNode.FootnoteDefinition,
	"MarkdownNode.FootnoteReference": MarkdownNode.FootnoteReference,
	"MarkdownNode.Frontmatter": MarkdownNode.Frontmatter,
	"MarkdownNode.Heading": MarkdownNode.Heading,
	"MarkdownNode.Html": MarkdownNode.Html,
	"MarkdownNode.Image": MarkdownNode.Image,
	"MarkdownNode.ImageReference": MarkdownNode.ImageReference,
	"MarkdownNode.InlineCode": MarkdownNode.InlineCode,
	"MarkdownNode.Link": MarkdownNode.Link,
	"MarkdownNode.LinkReference": MarkdownNode.LinkReference,
	"MarkdownNode.List": MarkdownNode.List,
	"MarkdownNode.ListItem": MarkdownNode.ListItem,
	"MarkdownNode.MdxFlowExpression": MarkdownNode.MdxFlowExpression,
	"MarkdownNode.MdxJsxAttribute": MarkdownNode.MdxJsxAttribute,
	"MarkdownNode.MdxJsxAttributeValueExpression": MarkdownNode.MdxJsxAttributeValueExpression,
	"MarkdownNode.MdxJsxExpressionAttribute": MarkdownNode.MdxJsxExpressionAttribute,
	"MarkdownNode.MdxJsxFlowElement": MarkdownNode.MdxJsxFlowElement,
	"MarkdownNode.MdxJsxTextElement": MarkdownNode.MdxJsxTextElement,
	"MarkdownNode.MdxTextExpression": MarkdownNode.MdxTextExpression,
	"MarkdownNode.MdxjsEsm": MarkdownNode.MdxjsEsm,
	"MarkdownNode.Paragraph": MarkdownNode.Paragraph,
	"MarkdownNode.Point": MarkdownNode.Point,
	"MarkdownNode.Position": MarkdownNode.Position,
	"MarkdownNode.Root": MarkdownNode.Root,
	"MarkdownNode.Strong": MarkdownNode.Strong,
	"MarkdownNode.Table": MarkdownNode.Table,
	"MarkdownNode.TableCell": MarkdownNode.TableCell,
	"MarkdownNode.TableRow": MarkdownNode.TableRow,
	"MarkdownNode.Text": MarkdownNode.Text,
	"MarkdownNode.ThematicBreak": MarkdownNode.ThematicBreak,
	"SchemaResolver.DeclarationByName": SchemaResolver.DeclarationByName,
	"SchemaResolver.DeclarationByPath": SchemaResolver.DeclarationByPath,
	"SchemaResolver.DeclarationByUrl": SchemaResolver.DeclarationByUrl,
	"SchemaResolver.DeclarationInline": SchemaResolver.DeclarationInline,
};

/** The 14 errors, under the name each is reached by. */
const ERRORS = {
	"Markdown.MarkdownParseError": Markdown.MarkdownParseError,
	"MarkdownFormat.MarkdownModificationError": MarkdownFormat.MarkdownModificationError,
	"MarkdownFrontmatter.FrontmatterDecodeError": MarkdownFrontmatter.FrontmatterDecodeError,
	"MarkdownFrontmatter.FrontmatterEncodeError": MarkdownFrontmatter.FrontmatterEncodeError,
	"MarkdownFrontmatter.FrontmatterFormatMismatchError": MarkdownFrontmatter.FrontmatterFormatMismatchError,
	"MarkdownFrontmatter.FrontmatterMissingError": MarkdownFrontmatter.FrontmatterMissingError,
	"MarkdownFrontmatter.FrontmatterValidationError": MarkdownFrontmatter.FrontmatterValidationError,
	"MarkdownOutline.OutlineInsertionError": MarkdownOutline.OutlineInsertionError,
	"MarkdownStringify.MarkdownStringifyError": MarkdownStringify.MarkdownStringifyError,
	"Mdast.MdastDecodeError": Mdast.MdastDecodeError,
	"SchemaResolver.SchemaDeclarationInvalidError": SchemaResolver.SchemaDeclarationInvalidError,
	"SchemaResolver.SchemaDeclarationMissingError": SchemaResolver.SchemaDeclarationMissingError,
	"SchemaResolver.SchemaNameUnknownError": SchemaResolver.SchemaNameUnknownError,
	"SchemaResolver.SchemaVersionUnresolvableError": SchemaResolver.SchemaVersionUnresolvableError,
};

/** The classes that are no schema: each is read off a parsed document. */
const READINGS = {
	"MarkdownDocument.Section": MarkdownDocument.Section,
	"MarkdownOutline.MarkdownOutline": MarkdownOutline.MarkdownOutline,
	"MarkdownProse.MarkdownProse": MarkdownProse.MarkdownProse,
	"MarkdownProse.Paragraph": MarkdownProse.Paragraph,
};

/** The lint classes that hold their module's functions as statics: none is a schema, and none is constructed by a caller. */
const LINT_HOLDERS = {
	"InlineDirectives.InlineDirectives": InlineDirectives.InlineDirectives,
	"LintConfig.LintConfig": LintConfig.LintConfig,
	"MarkdownLint.MarkdownLint": MarkdownLint.MarkdownLint,
	"MarkdownlintAdapter.MarkdownlintAdapter": MarkdownlintAdapter.MarkdownlintAdapter,
	"PositionMapping.PositionMapping": PositionMapping.PositionMapping,
};

/** The statics each lint class declares of its own, sorted. */
const own = (cls: object): ReadonlyArray<string> =>
	Object.getOwnPropertyNames(cls).filter((name) => !["length", "name", "prototype"].includes(name));

const identifiers = (
	classes: Readonly<Record<string, { readonly identifier: string }>>,
): Readonly<Record<string, string>> =>
	Object.fromEntries(Object.entries(classes).map(([name, cls]) => [name, cls.identifier]));

describe("the module surfaces", () => {
	it("FrontmatterSource exports the block, the split and the two functions over raw source", () => {
		assert.deepStrictEqual(keys(FrontmatterSource), ["Block", "FenceState", "Newline", "Split", "join", "split"]);
	});
	it("Markdown exports its options, the parse error, the schemas and the operations", () => {
		assert.deepStrictEqual(keys(Markdown), [
			"Dialect",
			"FromString",
			"MarkdownParseError",
			"ParseOptions",
			"parse",
			"parsePhrasing",
			"parsePhrasingResult",
			"parseResult",
			"schemaFromString",
			"stringify",
			"stringifyResult",
		]);
	});
	it("MarkdownDiagnostic exports the diagnostic, its code vocabulary and fromRaw", () => {
		assert.deepStrictEqual(keys(MarkdownDiagnostic), ["MarkdownDiagnostic", "ParseErrorCode", "fromRaw"]);
	});
	it("MarkdownDocument exports the document, its section, the parse pair and the two text helpers", () => {
		assert.deepStrictEqual(keys(MarkdownDocument), [
			"MarkdownDocument",
			"Section",
			"parse",
			"parseResult",
			"plainText",
			"slug",
		]);
	});
	it("MarkdownEdit exports the edit, the range and applyAll", () => {
		assert.deepStrictEqual(keys(MarkdownEdit), ["MarkdownEdit", "Range", "applyAll"]);
	});
	it("MarkdownFormat exports format and modify with their variants, the options and the error they raise", () => {
		assert.deepStrictEqual(keys(MarkdownFormat), [
			"CodeBlockStyle",
			"FormatOptions",
			"MarkdownModificationError",
			"ModificationErrorCode",
			"format",
			"formatToString",
			"modify",
			"modifyToString",
		]);
	});
	it("MarkdownFrontmatter exports the decoder, the two writers and the five errors", () => {
		assert.deepStrictEqual(keys(MarkdownFrontmatter), [
			"FrontmatterDecodeError",
			"FrontmatterEncodeError",
			"FrontmatterFormatMismatchError",
			"FrontmatterMissingError",
			"FrontmatterValidationError",
			"MissingReason",
			"decodeWith",
			"set",
			"setToString",
		]);
	});
	it("MarkdownNode exports the node classes, their unions, the fidelity vocabularies and the synthetic position", () => {
		assert.deepStrictEqual(keys(MarkdownNode), [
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
	});
	it("MarkdownOutline exports the outline, how to read one and the error an insertion raises", () => {
		assert.deepStrictEqual(keys(MarkdownOutline), [
			"InsertionReason",
			"MarkdownOutline",
			"OutlineInsertionError",
			"fromDocument",
		]);
	});
	it("MarkdownProse exports the prose reading, its paragraph and how to read one", () => {
		assert.deepStrictEqual(keys(MarkdownProse), ["MarkdownProse", "Paragraph", "fromDocument"]);
	});
	it("MarkdownStringify exports the serializer pair and its error", () => {
		assert.deepStrictEqual(keys(MarkdownStringify), ["MarkdownStringifyError", "stringify", "stringifyResult"]);
	});
	it("MarkdownTransform exports the four tree transforms", () => {
		assert.deepStrictEqual(keys(MarkdownTransform), ["canonicalize", "map", "sections", "shiftHeadings"]);
	});
	it("MarkdownVisitor exports the event, the three walks and the traversal signals", () => {
		assert.deepStrictEqual(keys(MarkdownVisitor), ["CONTINUE", "EXIT", "Event", "SKIP", "traverse", "visit", "walk"]);
	});
	it("Mdast exports the projections, the text reading and the decode error", () => {
		assert.deepStrictEqual(keys(Mdast), ["MdastDecodeError", "decode", "decodeResult", "toMdast", "toText"]);
	});
	it("SchemaResolver exports the declaration union, its functions, the registry resolver and the four errors", () => {
		assert.deepStrictEqual(keys(SchemaResolver), [
			"Declaration",
			"DeclarationByName",
			"DeclarationByPath",
			"DeclarationByUrl",
			"DeclarationInline",
			"SchemaDeclarationInvalidError",
			"SchemaDeclarationMissingError",
			"SchemaNameUnknownError",
			"SchemaVersionUnresolvableError",
			"classifyResult",
			"declarationOfResult",
			"fromRegistry",
		]);
	});
	it("each lint module exports what it declares, and LintContext declares types alone", () => {
		assert.deepStrictEqual(keys(InlineDirectives), ["InlineDirectives"]);
		assert.deepStrictEqual(keys(LintConfig), ["LintConfig"]);
		assert.deepStrictEqual(keys(LintContext), []);
		assert.deepStrictEqual(keys(LintDiagnostic), ["LintDiagnostic", "LintFixInfo"]);
		assert.deepStrictEqual(keys(LintRule), ["LintRule"]);
		assert.deepStrictEqual(keys(MarkdownLint), ["MarkdownLint"]);
		assert.deepStrictEqual(keys(MarkdownlintAdapter), ["MarkdownlintAdapter"]);
		assert.deepStrictEqual(keys(PositionMapping), ["PositionMapping"]);
	});
	it("LintRules exports each rule by name, the array of them and the rules not ported", () => {
		assert.deepStrictEqual(keys(LintRules), [...LintRules.rules.map((rule) => rule.name), "rules", "uncovered"].sort());
		assert.lengthOf(LintRules.rules, 53);
	});
	it("MarkdownlintConfigFile exports the reader and its error, and the index does not list it", () => {
		assert.deepStrictEqual(keys(MarkdownlintConfigFile), ["MarkdownlintConfigError", "MarkdownlintConfigFile"]);
		assert.notProperty(Index, "MarkdownlintConfigFile");
		const { MarkdownlintConfigError } = MarkdownlintConfigFile;
		assert.strictEqual(MarkdownlintConfigError.identifier, "MarkdownlintConfigError");
		assert.strictEqual(MarkdownlintConfigError.fields._tag.schema.literal, "MarkdownlintConfigError");
	});
	it("the lint classes hold the functions they are called through", () => {
		assert.deepStrictEqual(
			Object.fromEntries(Object.entries(LINT_HOLDERS).map(([name, cls]) => [name, [...own(cls)].sort()])),
			{
				"InlineDirectives.InlineDirectives": ["resolve"],
				"LintConfig.LintConfig": ["effective", "key", "merge"],
				"MarkdownLint.MarkdownLint": ["applyFixes", "fixReport", "lint", "lintDocument", "lintEffect"],
				"MarkdownlintAdapter.MarkdownlintAdapter": ["rule", "rules"],
				"PositionMapping.PositionMapping": ["edit", "fromDocument", "of"],
			},
		);
		assert.deepStrictEqual([...own(MarkdownlintConfigFile.MarkdownlintConfigFile)].sort(), ["read", "resolve"]);
	});
	it("each codec module exports its codec alone, and the index lists none of the three", () => {
		assert.deepStrictEqual(keys(JsonFrontmatter), ["JsonFrontmatter"]);
		assert.deepStrictEqual(keys(TomlFrontmatter), ["TomlFrontmatter"]);
		assert.deepStrictEqual(keys(YamlFrontmatter), ["YamlFrontmatter"]);
		for (const name of ["JsonFrontmatter", "TomlFrontmatter", "YamlFrontmatter"]) assert.notProperty(Index, name);
	});
	it("the index lists the twenty-four modules and nothing else", () => {
		assert.deepStrictEqual(keys(Index), [
			"FrontmatterSource",
			"InlineDirectives",
			"LintConfig",
			"LintContext",
			"LintDiagnostic",
			"LintRule",
			"LintRules",
			"Markdown",
			"MarkdownDiagnostic",
			"MarkdownDocument",
			"MarkdownEdit",
			"MarkdownFormat",
			"MarkdownFrontmatter",
			"MarkdownLint",
			"MarkdownNode",
			"MarkdownOutline",
			"MarkdownProse",
			"MarkdownStringify",
			"MarkdownTransform",
			"MarkdownVisitor",
			"MarkdownlintAdapter",
			"Mdast",
			"PositionMapping",
			"SchemaResolver",
		]);
	});
	it("a class is the same one whichever way it is reached", () => {
		const index: Readonly<Record<string, Readonly<Record<string, unknown>>>> = { ...Index };
		for (const [name, cls] of Object.entries({ ...CLASSES, ...ERRORS, ...READINGS, ...LINT_HOLDERS })) {
			const [module = "", member = ""] = name.split(".");
			assert.strictEqual(index[module]?.[member], cls, name);
		}
	});
	it("no exported class is missing from the tables above", () => {
		const exported = Object.entries(Index).flatMap(([module, members]) =>
			Object.entries(members).flatMap(([name, value]) =>
				typeof value === "function" && /^class\b/.test(Function.prototype.toString.call(value))
					? [`${module}.${name}`]
					: [],
			),
		);
		assert.deepStrictEqual(
			exported.sort(),
			Object.keys({ ...CLASSES, ...ERRORS, ...READINGS, ...LINT_HOLDERS }).sort(),
		);
	});
	it("each class keeps the identifier it decodes and reports under", () => {
		// The identifiers are frozen: decode messages and generated schemas carry them.
		assert.deepStrictEqual(identifiers(CLASSES), {
			"FrontmatterSource.Block": "FrontmatterSourceBlock",
			"FrontmatterSource.Split": "FrontmatterSourceSplit",
			"LintDiagnostic.LintDiagnostic": "LintDiagnostic",
			"LintDiagnostic.LintFixInfo": "LintFixInfo",
			"LintRule.LintRule": "LintRule",
			"Markdown.ParseOptions": "MarkdownParseOptions",
			"MarkdownDiagnostic.MarkdownDiagnostic": "MarkdownDiagnostic",
			"MarkdownDocument.MarkdownDocument": "MarkdownDocument",
			"MarkdownEdit.MarkdownEdit": "MarkdownEdit",
			"MarkdownEdit.Range": "MarkdownRange",
			"MarkdownFormat.FormatOptions": "MarkdownFormattingOptions",
			"MarkdownNode.Blockquote": "Blockquote",
			"MarkdownNode.Break": "Break",
			"MarkdownNode.Code": "Code",
			"MarkdownNode.Definition": "Definition",
			"MarkdownNode.Delete": "Delete",
			"MarkdownNode.Emphasis": "Emphasis",
			"MarkdownNode.FootnoteDefinition": "FootnoteDefinition",
			"MarkdownNode.FootnoteReference": "FootnoteReference",
			"MarkdownNode.Frontmatter": "Frontmatter",
			"MarkdownNode.Heading": "Heading",
			"MarkdownNode.Html": "Html",
			"MarkdownNode.Image": "Image",
			"MarkdownNode.ImageReference": "ImageReference",
			"MarkdownNode.InlineCode": "InlineCode",
			"MarkdownNode.Link": "Link",
			"MarkdownNode.LinkReference": "LinkReference",
			"MarkdownNode.List": "List",
			"MarkdownNode.ListItem": "ListItem",
			"MarkdownNode.MdxFlowExpression": "MdxFlowExpression",
			"MarkdownNode.MdxJsxAttribute": "MdxJsxAttribute",
			"MarkdownNode.MdxJsxAttributeValueExpression": "MdxJsxAttributeValueExpression",
			"MarkdownNode.MdxJsxExpressionAttribute": "MdxJsxExpressionAttribute",
			"MarkdownNode.MdxJsxFlowElement": "MdxJsxFlowElement",
			"MarkdownNode.MdxJsxTextElement": "MdxJsxTextElement",
			"MarkdownNode.MdxTextExpression": "MdxTextExpression",
			"MarkdownNode.MdxjsEsm": "MdxjsEsm",
			"MarkdownNode.Paragraph": "Paragraph",
			"MarkdownNode.Point": "Point",
			"MarkdownNode.Position": "Position",
			"MarkdownNode.Root": "Root",
			"MarkdownNode.Strong": "Strong",
			"MarkdownNode.Table": "Table",
			"MarkdownNode.TableCell": "TableCell",
			"MarkdownNode.TableRow": "TableRow",
			"MarkdownNode.Text": "Text",
			"MarkdownNode.ThematicBreak": "ThematicBreak",
			"SchemaResolver.DeclarationByName": "ByName",
			"SchemaResolver.DeclarationByPath": "ByPath",
			"SchemaResolver.DeclarationByUrl": "ByUrl",
			"SchemaResolver.DeclarationInline": "Inline",
		});
	});
	it("each error keeps its identifier and its tag", () => {
		const expected: Readonly<Record<string, string>> = {
			"Markdown.MarkdownParseError": "MarkdownParseError",
			"MarkdownFormat.MarkdownModificationError": "MarkdownModificationError",
			"MarkdownFrontmatter.FrontmatterDecodeError": "FrontmatterDecodeError",
			"MarkdownFrontmatter.FrontmatterEncodeError": "FrontmatterEncodeError",
			"MarkdownFrontmatter.FrontmatterFormatMismatchError": "FrontmatterFormatMismatchError",
			"MarkdownFrontmatter.FrontmatterMissingError": "FrontmatterMissingError",
			"MarkdownFrontmatter.FrontmatterValidationError": "FrontmatterValidationError",
			"MarkdownOutline.OutlineInsertionError": "OutlineInsertionError",
			"MarkdownStringify.MarkdownStringifyError": "MarkdownStringifyError",
			"Mdast.MdastDecodeError": "MdastDecodeError",
			"SchemaResolver.SchemaDeclarationInvalidError": "SchemaDeclarationInvalidError",
			"SchemaResolver.SchemaDeclarationMissingError": "SchemaDeclarationMissingError",
			"SchemaResolver.SchemaNameUnknownError": "SchemaNameUnknownError",
			"SchemaResolver.SchemaVersionUnresolvableError": "SchemaVersionUnresolvableError",
		};
		assert.deepStrictEqual(identifiers(ERRORS), expected);
		assert.deepStrictEqual(
			Object.fromEntries(Object.entries(ERRORS).map(([name, cls]) => [name, cls.fields._tag.schema.literal])),
			expected,
		);
	});
	it("each declaration keeps the tag it is told apart by", () => {
		assert.strictEqual(SchemaResolver.DeclarationByName.make({ name: "post" })._tag, "ByName");
		assert.strictEqual(SchemaResolver.DeclarationByPath.make({ path: "./post.json" })._tag, "ByPath");
		assert.strictEqual(SchemaResolver.DeclarationByUrl.make({ url: "https://example.com/post.json" })._tag, "ByUrl");
		assert.strictEqual(SchemaResolver.DeclarationInline.make({ document: {} })._tag, "Inline");
	});
	it("no class but a lint holder carries a static of its own: each one is an export of the module", () => {
		for (const [name, cls] of Object.entries({ ...CLASSES, ...ERRORS, ...READINGS }))
			assert.deepStrictEqual(own(cls), [], name);
		// The control: a class that declares one shows it.
		assert.deepStrictEqual(
			own(
				class extends MarkdownEdit.MarkdownEdit {
					static readonly extra = 1;
				},
			),
			["extra"],
		);
	});
	it("a view comes only from its document: no constructor is open to a consumer", () => {
		// Never called: `types:check` reports a directive with nothing to expect once a constructor opens.
		const closed = (): ReadonlyArray<unknown> => [
			// @ts-expect-error the constructor is private
			new MarkdownProse.MarkdownProse([]),
			// @ts-expect-error the constructor is private
			new MarkdownProse.Paragraph({} as never),
			// @ts-expect-error the constructor is private
			new MarkdownOutline.MarkdownOutline({} as never),
		];
		assert.isFunction(closed);
	});
});
