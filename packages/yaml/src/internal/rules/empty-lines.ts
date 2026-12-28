// empty-lines: caps runs of consecutive blank lines — in the body
// (`max`), at document start (`maxStart`) and at document end (`maxEnd`).
// Blank lines inside scalar content are the value's business and are
// skipped. The fix deletes the excess lines surgically.

import * as Schema from "effect/Schema";
import { YamlEdit } from "../../YamlEdit.js";
import type { YamlLintContext, YamlRule } from "../../YamlLintRule.js";
import { StyleFloor, YamlLintDiagnostic, YamlLintSeverity } from "../../YamlLintRule.js";
import { insideComposedScalar, insideScalarSpan, nonNegativeIntegerOption } from "./util.js";

/**
 * Options for `empty-lines`: `max` consecutive blank lines in the body
 * (default 2), `maxStart` at the document start and `maxEnd` at the end
 * (both default 0).
 */
export const emptyLinesOptions = Schema.Struct({
	severity: Schema.optionalKey(YamlLintSeverity),
	max: Schema.optionalKey(nonNegativeIntegerOption),
	maxStart: Schema.optionalKey(nonNegativeIntegerOption),
	maxEnd: Schema.optionalKey(nonNegativeIntegerOption),
});

interface EmptyLinesOptions {
	readonly max?: number;
	readonly maxStart?: number;
	readonly maxEnd?: number;
}

/**
 * Whether a blank line at `offset` is scalar CONTENT: inside a block scalar
 * token, or inside any scalar the composer reads. The second half matters
 * for a multi-line plain or quoted scalar, which the lexer splits into one
 * token per line: its blank lines sit between tokens, yet each one folds
 * into the value as a line break (`a\n\n\n\nb` is `"a\n\n\nb"`), so deleting
 * one changes the value.
 */
const insideScalarContent = (ctx: YamlLintContext, offset: number): boolean =>
	insideScalarSpan(ctx.tokens, offset) || insideComposedScalar(ctx, offset);

/** Runs of blank lines beyond the configured caps, with a deleting fix. */
export const emptyLines: YamlRule = {
	id: "empty-lines",
	check: (ctx: YamlLintContext, options) => {
		const opts = (options ?? {}) as EmptyLinesOptions;
		const max = opts.max ?? 2;
		const maxStart = opts.maxStart ?? 0;
		const maxEnd = opts.maxEnd ?? 0;
		const out: Array<YamlLintDiagnostic> = [];
		const lines = ctx.lines;
		// Line text excludes the terminator whole (a CRLF blank line is `""`),
		// but fix spans are SOURCE coordinates: the deletion below derives its
		// end from the next line's offset so a CRLF terminator goes whole.
		let i = 0;
		while (i < lines.length) {
			const line = lines[i];
			if (line === undefined || line.text !== "" || insideScalarContent(ctx, line.offset)) {
				i++;
				continue;
			}
			// A run of blank lines [i, end).
			let end = i;
			while (end < lines.length && (lines[end]?.text ?? "x") === "") end++;
			const runLength = end - i;
			const atStart = i === 0;
			const atEnd = end === lines.length;
			const allowed = atStart ? maxStart : atEnd ? maxEnd : max;
			if (runLength > allowed) {
				const firstExcess = lines[i + allowed];
				const lastBlank = lines[end - 1];
				if (firstExcess !== undefined && lastBlank !== undefined) {
					// Delete from the first excess blank line's start through the
					// last blank line's terminator — derived from the NEXT line's
					// offset (or the text end) so a CRLF terminator goes whole.
					const nextLine = lines[end];
					const deleteEnd = nextLine !== undefined ? nextLine.offset : ctx.text.length;
					out.push(
						new YamlLintDiagnostic({
							rule: "empty-lines",
							severity: "error",
							message: `Too many consecutive blank lines (${runLength} > ${allowed})`,
							offset: firstExcess.offset,
							length: deleteEnd - firstExcess.offset,
							line: firstExcess.number,
							character: 0,
							fix: YamlEdit.make({
								offset: firstExcess.offset,
								length: deleteEnd - firstExcess.offset,
								content: "",
							}),
						}),
					);
				}
			}
			i = end;
		}
		return out;
	},
	// Inference: the max blank run is inferable only as a FLOOR — a
	// corpus whose longest body run is N proves `max` must be at least N to
	// accept it, not that the author would forbid N+1. The floor rides in
	// the evidence; the caps stay default-driven under both resolvers. Same
	// segmentation as the check: body runs only (start/end runs are the
	// `maxStart`/`maxEnd` caps' business), scalar content skipped.
	infer: (ctx) => {
		let longest = 0;
		const lines = ctx.lines;
		let i = 0;
		while (i < lines.length) {
			const line = lines[i];
			if (line === undefined || line.text !== "" || insideScalarContent(ctx, line.offset)) {
				i++;
				continue;
			}
			let end = i;
			while (end < lines.length && (lines[end]?.text ?? "x") === "") end++;
			if (i !== 0 && end !== lines.length && end - i > longest) longest = end - i;
			i = end;
		}
		return longest > 0 ? [StyleFloor.make({ dimension: "max", value: longest })] : [];
	},
};
