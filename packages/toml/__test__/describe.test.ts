// `describe({ content: false })`: the rendering of a failure that quotes nothing of the text or value it is about.
// Every producible code of every error is raised from an input holding a planted secret.
import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import {
	TOML_LEX_ERROR_CODES,
	TOML_PARSE_ERROR_CODES,
	TOML_SEMANTIC_ERROR_CODES,
	TOML_STRINGIFY_ERROR_CODES,
} from "../src/internal/diagnostics.js";
import * as Toml from "../src/Toml.js";
import * as TomlDiagnostic from "../src/TomlDiagnostic.js";
import * as TomlDocument from "../src/TomlDocument.js";
import * as TomlFormat from "../src/TomlFormat.js";

const SECRET = "sk-live-ABCDEF123456";
const NOTHING = { content: false } as const;
const c = (codePoint: number): string => String.fromCodePoint(codePoint);

const failureOf = <E>(result: Result.Result<unknown, E>): E => {
	if (Result.isFailure(result)) return result.failure;
	throw new Error("expected a failure");
};

interface Planted {
	readonly source: string;
	/** What must not appear in the output; the secret unless the code can only quote a number or a date. */
	readonly secret?: string;
	/** Whether the default message quotes the planted text. */
	readonly quoted: boolean;
}

type ReadErrorCode = TomlDiagnostic.LexErrorCode | TomlDiagnostic.ParseErrorCode | TomlDiagnostic.SemanticErrorCode;

// A Record over the union, so a new code does not compile until it has a source here.
const PLANTED: Record<ReadErrorCode, Planted> = {
	InvalidUtf8: { source: `k = "${SECRET}${c(0xfffd)}"`, quoted: false },
	UnterminatedString: { source: `k = "${SECRET}`, quoted: false },
	InvalidEscape: { source: `k = "${SECRET}\\q"`, quoted: false },
	InvalidUnicodeEscape: { source: `k = "${SECRET}\\uD800"`, quoted: false },
	ControlCharacterInString: { source: `k = "${SECRET}${c(1)}"`, quoted: false },
	ControlCharacterInComment: { source: `# ${SECRET}${c(1)}`, quoted: false },
	InvalidCharacter: { source: `k = ${SECRET}${c(0)}`, quoted: false },
	BareCarriageReturn: { source: `k = "${SECRET}"\rx = 1`, quoted: false },
	LoneSurrogate: { source: `k = "${SECRET}${c(0xd800)}"`, quoted: false },
	ExpectedKey: { source: `= ${SECRET}`, quoted: false },
	ExpectedEquals: { source: `${SECRET} 1`, quoted: false },
	ExpectedValue: { source: `${SECRET} =`, quoted: false },
	ExpectedNewline: { source: `k = "${SECRET}" x`, quoted: false },
	ExpectedTableHeaderClose: { source: `[${SECRET}`, quoted: false },
	UnterminatedArray: { source: `k = ["${SECRET}"`, quoted: false },
	UnterminatedInlineTable: { source: `k = { a = "${SECRET}"`, quoted: false },
	InvalidValue: { source: `k = ${SECRET}`, quoted: true },
	InvalidNumber: { source: `k = 1${SECRET}`, quoted: true },
	IntegerOutOfRange: { source: "k = 98765432109876543210", secret: "98765432109876543210", quoted: true },
	InvalidDateTime: { source: "k = 1987-02-31", secret: "1987", quoted: true },
	NestingDepthExceeded: { source: `k = ["${SECRET}", ${"[".repeat(300)}`, quoted: false },
	DuplicateKey: { source: `${SECRET} = 1\n${SECRET} = 2`, quoted: true },
	TableRedefined: { source: `[${SECRET}]\n[${SECRET}]`, quoted: true },
	ArrayOfTablesConflict: { source: `${SECRET} = [1]\n[[${SECRET}]]`, quoted: true },
	DottedKeyConflict: { source: `${SECRET} = 1\n${SECRET}.a = 2`, quoted: true },
	InlineTableExtended: { source: `${SECRET} = { a = 1 }\n[${SECRET}.b]`, quoted: true },
};

const cyclic: Record<string, unknown> = {};
cyclic[SECRET] = cyclic;
let deep: unknown = SECRET;
for (let depth = 0; depth < 300; depth++) deep = [deep];

const UNWRITABLE: Record<
	TomlDiagnostic.StringifyErrorCode,
	{ readonly value: Record<string, unknown>; readonly quoted: boolean }
> = {
	CircularReference: { value: cyclic, quoted: true },
	UnsupportedValue: { value: { [SECRET]: null }, quoted: true },
	IntegerOutOfRange: { value: { [SECRET]: 2n ** 70n }, quoted: true },
	NestingDepthExceeded: { value: { [SECRET]: deep }, quoted: false },
	LoneSurrogate: { value: { [SECRET]: c(0xd800) }, quoted: true },
};

const ALL_CODES: ReadonlyArray<TomlDiagnostic.ErrorCode> = [
	...new Set([
		...TOML_LEX_ERROR_CODES,
		...TOML_PARSE_ERROR_CODES,
		...TOML_SEMANTIC_ERROR_CODES,
		...TOML_STRINGIFY_ERROR_CODES,
	]),
];

describe("TomlParseError.describe", () => {
	for (const [code, { source, secret = SECRET, quoted }] of Object.entries(PLANTED)) {
		it(`${code}: the code and the position, and nothing of the source`, () => {
			assert.include(source, secret, "control: the secret is in the source");
			const error = failureOf(Toml.parseResult(source));
			const [first] = error.diagnostics;
			assert.strictEqual(first?.code, code);
			assert.strictEqual(error.message.includes(secret), quoted, "control: whether the default message quotes it");
			const at = `${(first?.line ?? 0) + 1}:${(first?.character ?? 0) + 1}`;
			assert.strictEqual(error.describe(NOTHING), `TOML parse failed with 1 error: ${code} at ${at}`);
			assert.notInclude(error.describe(NOTHING), secret);
		});
	}

	it("renders the ticket's file as code and one-based position", () => {
		const error = failureOf(Toml.parseResult(`A = 1\nAPI_TOKEN = ${SECRET} and more`));
		assert.strictEqual(error.describe(NOTHING), "TOML parse failed with 1 error: InvalidValue at 2:13");
	});

	it("is the message by default, with content true and with content undefined", () => {
		const error = failureOf(Toml.parseResult(`k = ${SECRET}`));
		const message = `TOML parse failed with 1 error: InvalidValue at 1:5 ${SECRET} is not a valid TOML value`;
		assert.strictEqual(error.message, message);
		assert.strictEqual(error.describe(), message);
		assert.strictEqual(error.describe({ content: true }), message);
		assert.strictEqual(error.describe({ content: undefined }), message);
	});

	it("renders an error with no diagnostics", () => {
		assert.strictEqual(
			new Toml.TomlParseError({ diagnostics: [] }).describe(NOTHING),
			"TOML parse failed with 0 errors",
		);
	});

	it("covers the failure a document's toValue raises", () => {
		const doc = Result.getOrThrow(TomlDocument.parseResult(PLANTED.DuplicateKey.source));
		const error = failureOf(doc.toValueResult());
		assert.strictEqual(error.describe(NOTHING), "TOML parse failed with 1 error: DuplicateKey at 2:1");
	});
});

describe("TomlStringifyError.describe", () => {
	for (const [code, { value, quoted }] of Object.entries(UNWRITABLE)) {
		it(`${code}: the code alone, there being no source to point into`, () => {
			const error = failureOf(Toml.stringifyResult(value));
			assert.strictEqual(error.diagnostic.code, code);
			assert.strictEqual(error.message.includes(SECRET), quoted, "control: whether the default message quotes it");
			assert.strictEqual(error.describe(NOTHING), `TOML stringify failed: ${code}`);
			assert.strictEqual(error.describe(), error.message);
		});
	}
});

describe("TomlModificationError.describe", () => {
	const SEMANTIC = Object.fromEntries(TOML_SEMANTIC_ERROR_CODES.map((code) => [code, PLANTED[code]]));

	for (const [code, { source }] of Object.entries(SEMANTIC)) {
		it(`${code} in the document: the code and the position`, () => {
			const error = failureOf(TomlFormat.modifyResult(source, ["other"], 1));
			assert.instanceOf(error, TomlFormat.TomlModificationError);
			assert.include(error.message, SECRET, "control: the default message quotes it");
			assert.match(error.describe(NOTHING), new RegExp(`^TOML modification failed: ${code} at \\d+:\\d+$`));
			assert.strictEqual(error.describe(), error.message);
		});
	}

	for (const [code, { value }] of Object.entries(UNWRITABLE)) {
		it(`${code} in the new value: the code alone`, () => {
			for (const result of [
				TomlFormat.modifyResult("", ["k"], value),
				TomlFormat.insertTableResult("", ["k"], value),
			]) {
				assert.strictEqual(failureOf(result).describe(NOTHING), `TOML modification failed: ${code}`);
			}
		});
	}

	it("an insertTable refusal points at the table in the way, or nowhere when nothing is", () => {
		const text = `\n[${SECRET}]\n`;
		const exists = failureOf(TomlFormat.insertTableResult(text, [SECRET], {}));
		assert.include(exists.message, SECRET, "control: the default message quotes it");
		assert.strictEqual(exists.describe(NOTHING), "TOML modification failed: TableRedefined at 2:1");
		const nowhere = failureOf(
			TomlFormat.insertTableResult(text, ["k"], {}, TomlFormat.InsertTableOptions.make({ after: [`${SECRET}-2`] })),
		);
		assert.include(nowhere.message, SECRET, "control: the default message quotes it");
		assert.strictEqual(nowhere.describe(NOTHING), "TOML modification failed: DottedKeyConflict");
	});
});

describe("TomlDiagnostic.TomlDiagnostic.describe", () => {
	it("leaves the message out for every code, whatever it holds", () => {
		assert.isAbove(ALL_CODES.length, 20);
		for (const code of ALL_CODES) {
			const diagnostic = TomlDiagnostic.TomlDiagnostic.make({
				code,
				message: SECRET,
				offset: 9,
				length: 1,
				line: 1,
				character: 4,
			});
			assert.strictEqual(diagnostic.describe(), `${code} at 2:5 ${SECRET}`);
			assert.strictEqual(diagnostic.describe(NOTHING), `${code} at 2:5`);
			for (const error of [
				new Toml.TomlParseError({ diagnostics: [diagnostic, diagnostic] }),
				new Toml.TomlStringifyError({ diagnostic }),
				new TomlFormat.TomlModificationError({ diagnostic }),
			]) {
				assert.include(error.message, SECRET);
				assert.notInclude(error.describe(NOTHING), SECRET);
			}
		}
	});
});
