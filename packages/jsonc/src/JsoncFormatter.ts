// Pure JSONC formatting: compute the minimal set of whitespace edits that
// bring a document to canonical shape, or apply them in one step.
//
// Kept as its own concept module (rather than folded into the `Jsonc` facade)
// so the jsonc, yaml, toml and markdown format surfaces stay structurally
// symmetric. Both statics are pure and total: computing edits never fails, so
// there is no `Effect` wrapper.

import * as LineEnding from "@effected/source/LineEnding";
import type { SyntaxKind } from "./internal/scanner.js";
import { createScanner, isLineBreak } from "./internal/scanner.js";
import type { JsoncFormattingOptionsLike, JsoncRange } from "./JsoncEdit.js";
import { JsoncEdit } from "./JsoncEdit.js";

/**
 * Formats JSONC text into canonical whitespace, as minimal edits or as a
 * finished string, preserving comments. Pure and total; not instantiable.
 *
 * @example
 * ```ts
 * import { JsoncFormatter } from "@effected/jsonc";
 *
 * const formatted = JsoncFormatter.formatToString('{"a":1,"b":[1,2]} // keep');
 * // => '{\n  "a": 1,\n  "b": [\n    1,\n    2\n  ]\n} // keep'
 * ```
 *
 * @public
 */
export class JsoncFormatter {
	private constructor() {}

	/**
	 * Compute formatting edits for a JSONC document. Non-mutating — apply the
	 * result with `JsoncEdit.applyAll`. Pure and total.
	 *
	 * A character between two tokens that `Jsonc.parse` refuses there, such as a
	 * no-break space, counts as white space here: an edit that rewrites the gap
	 * replaces it.
	 *
	 * @param text - The JSONC source to format.
	 * @param range - Optional sub-range; only edits within it are returned.
	 * @param options - Optional {@link JsoncFormattingOptionsLike}; absent fields use
	 *   defaults (tabSize 2, spaces, the line ending of `text`, no final newline,
	 *   reflow). The default line ending is the whole document's, `range` or not.
	 * @returns The edits that bring `text` (or `range`) to canonical shape;
	 *   apply them with `JsoncEdit.applyAll`.
	 */
	static format(text: string, range?: JsoncRange, options?: JsoncFormattingOptionsLike): ReadonlyArray<JsoncEdit> {
		return formatImpl(text, range, options);
	}

	/**
	 * Format `text` and apply the resulting edits in one step
	 * (`applyAll ∘ format`). Pure and total.
	 *
	 * @param text - The JSONC source to format.
	 * @param range - Optional sub-range; only edits within it are applied.
	 * @param options - Optional {@link JsoncFormattingOptionsLike}; see
	 *   {@link JsoncFormatter.format} for defaults.
	 * @returns The formatted text.
	 */
	static formatToString(text: string, range?: JsoncRange, options?: JsoncFormattingOptionsLike): string {
		return JsoncEdit.applyAll(text, formatImpl(text, range, options));
	}
}

// The scanner's rule, so a gap holds a break exactly where the scanner ends a `//` comment.
const hasLineBreak = (gap: string): boolean => {
	for (let i = 0; i < gap.length; i++) {
		if (isLineBreak(gap.charCodeAt(i))) return true;
	}
	return false;
};

function formatImpl(
	text: string,
	range: JsoncRange | undefined,
	options: JsoncFormattingOptionsLike | undefined,
): ReadonlyArray<JsoncEdit> {
	const tabSize = options?.tabSize ?? 2;
	const insertSpaces = options?.insertSpaces ?? true;
	const eol = options?.eol ?? LineEnding.detect(text);
	const insertFinalNewline = options?.insertFinalNewline ?? false;
	const keepLines = options?.keepLines ?? false;

	const indentUnit = insertSpaces ? " ".repeat(tabSize) : "\t";
	const edits: JsoncEdit[] = [];
	const scanner = createScanner(text, false);

	const rangeStart = range?.offset ?? 0;
	const rangeEnd = range !== undefined ? range.offset + range.length : text.length;

	let depth = 0;
	let prevTokenEnd = -1;
	let prevToken: SyntaxKind = "Unknown";
	let firstToken = true;

	const makeIndent = (d: number): string => indentUnit.repeat(d);

	const addEdit = (offset: number, length: number, content: string): void => {
		if (offset >= rangeStart && offset + length <= rangeEnd && text.substring(offset, offset + length) !== content) {
			edits.push(JsoncEdit.make({ offset, length, content }));
		}
	};

	let kind = scanner.scan();
	while (kind !== "EOF") {
		const tokenOffset = scanner.getTokenOffset();
		const tokenLength = scanner.getTokenLength();

		if (kind !== "Trivia" && kind !== "LineBreak") {
			if (!firstToken && prevTokenEnd >= 0) {
				const gap = text.substring(prevTokenEnd, tokenOffset);
				let expectedGap: string;

				if (kind === "CloseBrace" || kind === "CloseBracket") {
					depth--;
					expectedGap = eol + makeIndent(depth);
				} else if (prevToken === "OpenBrace" || prevToken === "OpenBracket") {
					expectedGap = eol + makeIndent(depth);
				} else if (prevToken === "Comma") {
					expectedGap = eol + makeIndent(depth);
				} else if (prevToken === "Colon") {
					expectedGap = " ";
				} else if (kind === "LineComment" || kind === "BlockComment") {
					expectedGap = hasLineBreak(gap) ? eol + makeIndent(depth) : " ";
				} else if (prevToken === "LineComment") {
					expectedGap = eol + makeIndent(depth);
				} else if (prevToken === "BlockComment") {
					expectedGap = hasLineBreak(gap) ? eol + makeIndent(depth) : " ";
				} else {
					expectedGap = gap;
				}

				if (keepLines && hasLineBreak(gap)) {
					expectedGap = gap;
				}

				addEdit(prevTokenEnd, tokenOffset - prevTokenEnd, expectedGap);
			}

			if (kind === "OpenBrace" || kind === "OpenBracket") {
				depth++;
			}

			prevToken = kind;
			prevTokenEnd = tokenOffset + tokenLength;
			firstToken = false;
		}

		kind = scanner.scan();
	}

	if (insertFinalNewline && prevTokenEnd >= 0) {
		const trailing = text.substring(prevTokenEnd);
		if (!trailing.endsWith(eol)) {
			// Routed through addEdit so the documented range restriction applies to
			// this edit like every other.
			addEdit(prevTokenEnd, trailing.length, eol);
		}
	}

	return edits;
}
