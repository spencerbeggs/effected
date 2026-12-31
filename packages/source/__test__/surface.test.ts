import { assert, describe, it } from "@effect/vitest";
import * as ByteOrderMark from "../src/ByteOrderMark.js";
import * as EditDistance from "../src/EditDistance.js";
import * as main from "../src/index.js";
import * as LineDiff from "../src/LineDiff.js";
import * as LineEnding from "../src/LineEnding.js";
import * as LineIndex from "../src/LineIndex.js";
import * as LineSplitter from "../src/LineSplitter.js";
import * as SourceDiagnostic from "../src/SourceDiagnostic.js";
import * as SourceEdit from "../src/SourceEdit.js";
import * as SourceIndex from "../src/SourceIndex.js";
import * as SourcePosition from "../src/SourcePosition.js";
import * as SourceRange from "../src/SourceRange.js";
import * as SourceSpan from "../src/SourceSpan.js";
import * as TerminalText from "../src/TerminalText.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

const MODULES = {
	ByteOrderMark,
	EditDistance,
	LineDiff,
	LineEnding,
	LineIndex,
	LineSplitter,
	SourceDiagnostic,
	SourceEdit,
	SourceIndex,
	SourcePosition,
	SourceRange,
	SourceSpan,
	TerminalText,
};

describe("@effected/source surface", () => {
	it("publishes each module's runtime members and no other", () => {
		assert.deepStrictEqual(Object.fromEntries(Object.entries(MODULES).map(([name, module]) => [name, keys(module)])), {
			ByteOrderMark: ["BYTE_LENGTH", "detect", "detectBytes", "restore", "split", "splitBytes", "strip", "stripBytes"],
			EditDistance: ["between", "suggest"],
			LineDiff: ["compute", "unified"],
			LineEnding: ["apply", "detect", "normalize"],
			LineIndex: ["LineIndex", "make"],
			LineSplitter: ["bytes", "text"],
			SourceDiagnostic: [],
			SourceEdit: ["applyAll", "isInside"],
			SourceIndex: [],
			SourcePosition: [],
			SourceRange: [],
			SourceSpan: [],
			TerminalText: [
				"HIDDEN_CONTROLS",
				"isBidiControl",
				"isBlankFiller",
				"isControl",
				"isLineSeparator",
				"isUnsafeCodePoint",
				"jsonEscape",
				"replaceUnsafeCodePoints",
			],
		});
	});

	it("lists every module in the index, each the module itself", () => {
		assert.deepStrictEqual(keys(main), Object.keys(MODULES).sort());
		const published = new Map<string, unknown>(Object.entries(main));
		for (const [name, module] of Object.entries(MODULES)) {
			assert.deepStrictEqual(keys(published.get(name) as object), keys(module), name);
		}
		assert.strictEqual(main.LineIndex.make, LineIndex.make);
		assert.strictEqual(main.ByteOrderMark.strip, ByteOrderMark.strip);
	});

	it("builds the class the module names", () => {
		assert.isTrue(LineIndex.make("a\nb") instanceof LineIndex.LineIndex);
	});
	it("LineIndex has an ordinary constructor, which make fills from a scan of the text", () => {
		assert.deepStrictEqual(new LineIndex.LineIndex("a\nb", "lsp", [0, 2]), LineIndex.make("a\nb"));
	});
});
