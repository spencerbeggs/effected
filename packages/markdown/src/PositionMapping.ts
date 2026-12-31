/**
 * Kit source offsets to markdownlint's 1-based lines, columns, ranges and one-line fixes.
 *
 * @packageDocumentation
 */

// The one place a position is translated: both hosts and every diagnostic go
// through it, so the programmatic linter and the markdownlint adapter cannot
// disagree about where a finding is.
//
// The line table is `@effected/source`'s `LineIndex` (the one
// the parser builds its positions with), with its default
// "lsp" line breaks: `\n`, `\r\n` and a bare `\r` — exactly markdownlint's
// own `\r\n?|\n` split, so a line here is a line in `params.lines`.

import * as LineIndex from "@effected/source/LineIndex";
import type * as SourceIndex from "@effected/source/SourceIndex";
import * as Option from "effect/Option";
import { LINE_BREAK } from "./internal/lint/line-endings.js";
import * as LintDiagnostic from "./LintDiagnostic.js";
import type * as MarkdownDocument from "./MarkdownDocument.js";
import * as MarkdownEdit from "./MarkdownEdit.js";
import type * as MarkdownFormat from "./MarkdownFormat.js";
import type * as MarkdownNode from "./MarkdownNode.js";

/**
 * A kit text edit as {@link PositionMapping.PositionMapping.fixInfo} and `LintContext.Report`'s `fix`
 * take it: a `MarkdownEdit` instance or a plain `{ offset, length, content }`
 * literal — only those three fields are read.
 *
 * @public
 */
export type EditLike =
	MarkdownEdit.MarkdownEdit | { readonly offset: number; readonly length: number; readonly content: string };

/** Builds a mapping. The class assigns it, because its constructor is private. */
let makeMapping: (index: SourceIndex.SourceIndex) => PositionMapping;

/**
 * Translates kit source offsets into markdownlint's coordinates: 1-based line
 * numbers, 1-based columns, `range` tuples and one-line `fixInfo` edits.
 *
 * @remarks
 * Built over one source text. Offsets are UTF-16 code units, as every kit
 * position is; a column is an offset into its line plus one, so it agrees
 * with markdownlint's `range` and `editColumn`, which index the JavaScript
 * string of the line.
 *
 * Setext headings, multi-line nodes and frontmatter need no special case:
 * a position is always its start offset's line, so a setext heading reports
 * on its text line (where markdownlint's `setextHeading` token starts), a
 * multi-line node on its first line, and a node after a frontmatter block on
 * the line an editor shows it on. A `\r\n` is one terminator; an offset on
 * its `\n` reads as the end of the line.
 *
 * @example
 * ```ts
 * import * as PositionMapping from "@effected/markdown/PositionMapping";
 * import { Option } from "effect";
 *
 * const mapping = PositionMapping.fromSource("Title\n=====\n\nSome *text*\n");
 * console.log(mapping.lineNumber(13), mapping.column(18)); // => 4 6
 * console.log(Option.getOrNull(mapping.range({ offset: 18, length: 6 }))); // => [ 6, 6 ]
 * ```
 *
 * @public
 */
export class PositionMapping {
	static {
		makeMapping = (index) => new PositionMapping(index);
	}

	private constructor(private readonly index: SourceIndex.SourceIndex) {}

	/** The number of lines in the source, at least `1`. */
	get lineCount(): number {
		return this.index.lineCount;
	}

	/**
	 * Every line of the source without its terminator, split exactly as
	 * markdownlint splits `params.lines`.
	 *
	 * @returns The lines, first to last.
	 */
	lines(): ReadonlyArray<string> {
		const lines: Array<string> = [];
		for (let line = 0; line < this.index.lineCount; line++) lines.push(this.index.lineText(line));
		return lines;
	}

	/**
	 * The text of a 1-based line, without its terminator; a line past either
	 * end reads as the nearest line.
	 *
	 * @param lineNumber - The 1-based line.
	 * @returns The line's text.
	 */
	lineText(lineNumber: number): string {
		return this.index.lineText(lineNumber - 1);
	}

	/**
	 * The offset a 1-based line starts at; a line past either end reads as
	 * the nearest line.
	 *
	 * @param lineNumber - The 1-based line.
	 * @returns The UTF-16 offset of the line's first character.
	 */
	lineStart(lineNumber: number): number {
		return this.index.lineStart(lineNumber - 1);
	}

	/**
	 * The 1-based line containing `offset`.
	 *
	 * @param offset - A UTF-16 offset, clamped to the source; an offset at a
	 *   terminator belongs to the line it ends.
	 * @returns The line number.
	 */
	lineNumber(offset: number): number {
		return this.index.lineAt(offset) + 1;
	}

	/**
	 * The 1-based column of `offset` on its line.
	 *
	 * @param offset - A UTF-16 offset, clamped to the source.
	 * @returns The column; an offset inside a `\r\n` reads as one past the
	 *   line's last character.
	 */
	column(offset: number): number {
		return this.index.positionAt(offset).character + 1;
	}

	/**
	 * The 1-based line of a node's start — where markdownlint reports it.
	 *
	 * @param node - A node from this source's tree.
	 * @returns The line number.
	 */
	nodeLineNumber(node: MarkdownNode.MarkdownNode): number {
		return this.lineNumber(node.position.start.offset);
	}

	/**
	 * The markdownlint `range` for a span on one line: its start column and
	 * its length, cut to that line's text.
	 *
	 * @remarks
	 * markdownlint's `range` lives on the diagnostic's own line and rejects a
	 * range running past that line's end — not just this rule's finding: the
	 * lint of the whole file fails. So the span is intersected with ONE line:
	 * `lineNumber` when given (pass the diagnostic's line, as
	 * `LintContext.diagnostic` does), else the line the span starts on.
	 *
	 * A multi-line span (a paragraph, a fenced code block, a setext heading
	 * with its underline) therefore keeps only its part on that line, and a
	 * span that starts on an earlier line keeps the part that reaches it. A
	 * span with nothing on the line — empty, starting at the line's end, or
	 * lying wholly on another line — has no range, `Option.none()`, because
	 * markdownlint requires a length of at least 1.
	 *
	 * @param span - The span, in UTF-16 offsets.
	 * @param lineNumber - The 1-based line the range must lie on; defaults to
	 *   the line of `span.offset`.
	 * @returns The `[column, length]` range, or `Option.none()`.
	 */
	range(span: MarkdownFormat.RangeLike, lineNumber?: number): Option.Option<LintDiagnostic.Range> {
		const line = lineNumber === undefined ? this.index.lineAt(span.offset) : lineNumber - 1;
		if (line < 0 || line >= this.index.lineCount) return Option.none();
		const start = this.index.lineStart(line);
		const end = this.index.lineEnd(line);
		const from = Math.max(span.offset, start);
		const to = Math.min(span.offset + span.length, end);
		return to - from < 1 ? Option.none() : Option.some([from - start + 1, to - from] as const);
	}

	/**
	 * The markdownlint `fixInfo` for a kit edit, reported by a diagnostic on
	 * `lineNumber`.
	 *
	 * @remarks
	 * markdownlint's `fixInfo` edits one line, so an edit maps when it:
	 *
	 * - stays within one line's text — `editColumn`, then `deleteCount` when
	 *   it deletes and `insertText` when it inserts; or
	 * - deletes exactly one whole line with its terminator and inserts nothing
	 *   — `deleteCount: -1`, markdownlint's whole-line delete. The
	 *   diagnostic's own line may be deleted in either spelling: from its
	 *   start through the next line's start, or from the previous line's end
	 *   through its own end — the only spelling a last line, which has no
	 *   terminator, has. Both leave the text markdownlint's delete leaves.
	 *   The one line of an empty source has no text to delete at all: an
	 *   empty edit at its start is that line's whole-line delete.
	 *
	 * Anything else — an edit crossing a line break, one starting inside a
	 * `\r\n`, or one that changes nothing — is `Option.none()`. The fix is not
	 * lost: the diagnostic keeps it as a kit edit, which `MarkdownLint.applyFixes`
	 * applies.
	 * `fixInfo.lineNumber` is set only when the edit's line differs from
	 * `lineNumber`, as markdownlint's built-in rules do. A line break the
	 * edit inserts is written `\n` in `insertText`, whatever the document's
	 * ending, because markdownlint's `applyFix` writes each `\n` as that
	 * ending; the kit edit keeps the document's own text.
	 *
	 * @param edit - The kit edit, in UTF-16 offsets.
	 * @param lineNumber - The 1-based line of the diagnostic carrying the fix.
	 * @returns The `fixInfo`, or `Option.none()`.
	 */
	fixInfo(edit: EditLike, lineNumber: number): Option.Option<LintDiagnostic.FixInfo> {
		const own = lineNumber - 1;
		if (edit.content === "" && edit.length === 0 && edit.offset === 0 && this.index.lineCount === 1) {
			if (lineNumber === 1 && this.index.lineEnd(0) === 0)
				return Option.some(LintDiagnostic.FixInfo.make({ deleteCount: -1 }));
		}
		if (edit.content === "" && edit.length > 0 && own > 0 && own < this.index.lineCount) {
			const fromPreviousEnd = this.index.lineEnd(own - 1);
			if (edit.offset === fromPreviousEnd && edit.offset + edit.length === this.index.lineEnd(own)) {
				return Option.some(LintDiagnostic.FixInfo.make({ deleteCount: -1 }));
			}
		}
		const line = this.index.lineAt(edit.offset);
		const start = this.index.lineStart(line);
		const end = this.index.lineEnd(line);
		const editLine = line + 1;
		const onLine = editLine === lineNumber ? {} : { lineNumber: editLine };
		if (edit.offset > end) return Option.none();
		const hasNext = line + 1 < this.index.lineCount;
		if (
			edit.offset === start &&
			edit.content === "" &&
			hasNext &&
			edit.offset + edit.length === this.index.lineStart(line + 1)
		) {
			return Option.some(LintDiagnostic.FixInfo.make({ ...onLine, deleteCount: -1 }));
		}
		if (edit.offset + edit.length > end) return Option.none();
		if (edit.length === 0 && edit.content === "") return Option.none();
		return Option.some(
			LintDiagnostic.FixInfo.make({
				...onLine,
				editColumn: edit.offset - start + 1,
				...(edit.length > 0 ? { deleteCount: edit.length } : {}),
				// markdownlint spells a line break `\n` and its applyFix writes the document's ending, so the kit
				// edit's real ending is written back as `\n` here.
				...(edit.content !== "" ? { insertText: edit.content.replace(LINE_BREAK, "\n") } : {}),
			}),
		);
	}
}

/**
 * Index `source` for mapping.
 *
 * @param source - The full source text, frontmatter included.
 * @returns The mapping.
 *
 * @public
 */
export function fromSource(source: string): PositionMapping {
	return makeMapping(LineIndex.make(source));
}

/**
 * Map positions in `document`, reusing the line index its parse already
 * built.
 *
 * @param document - A parsed (or constructed) document.
 * @returns The mapping over `document.source`.
 *
 * @public
 */
export function fromDocument(document: MarkdownDocument.MarkdownDocument): PositionMapping {
	return makeMapping(document.lineIndex);
}

/**
 * `edit` as a `MarkdownEdit`: the instance itself, or one built from a plain literal.
 *
 * @param edit - The edit, an instance or a plain literal.
 * @returns The `MarkdownEdit`.
 *
 * @public
 */
export function makeEdit(edit: EditLike): MarkdownEdit.MarkdownEdit {
	return edit instanceof MarkdownEdit.MarkdownEdit
		? edit
		: MarkdownEdit.MarkdownEdit.make({ offset: edit.offset, length: edit.length, content: edit.content });
}
