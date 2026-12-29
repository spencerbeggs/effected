// The public parse-error detail and its making from the engine's raw records.
// The class sits here, behind Jsonc.ts, so `toDetails` stays out of the
// module's exports: the regression test for the one offset class no parse
// reaches (the `\n` of a `\r\n`, which the scanner consumes as one token)
// drives it directly.

import * as LineIndex from "@effected/source/LineIndex";
import * as Schema from "effect/Schema";
import type { RawParseError } from "./parser.js";
import { JSONC_PARSE_ERROR_CODES } from "./parser.js";

/**
 * The single public parse-error code vocabulary, appearing as the `code` field
 * of {@link Jsonc.ParseErrorDetail}.
 *
 * @public
 */
export const ParseErrorCode = Schema.Literals(JSONC_PARSE_ERROR_CODES);

/**
 * The union of all JSONC parse-error code string literals.
 *
 * @public
 */
export type ParseErrorCode = typeof ParseErrorCode.Type;

/**
 * One recovered parse error: its `Jsonc.ParseErrorCode` and its exact
 * position (`offset`/`length`, plus zero-based `line`/`character`). A single
 * {@link Jsonc.JsoncParseError} reports a batch of these.
 *
 * @remarks
 * Structurally a `SourceLocation` from `@effected/source`, so a consumer
 * written over that interface (an LSP server, a CLI printing annotations)
 * reads it directly. It carries no `message`, so it is not a
 * `SourceDiagnostic`: the aggregate {@link Jsonc.JsoncParseError} owns the
 * human-readable text.
 *
 * `line` and `character` come from `@effected/source`'s `LineIndex` under its
 * `"unicode"` rule: a line ends at `\n`, `\r\n`, a bare `\r`, U+2028 LINE
 * SEPARATOR or U+2029 PARAGRAPH SEPARATOR. Counting the two separators is
 * deliberate, for parity with VS Code's `jsonc-parser`, whose scanner this
 * package ports and which treats them as line breaks. One inside a string is
 * ordinary content, as JSON has it, and is counted all the same. An LSP client
 * does not count them, so after a separator a position here sits one line below
 * where an editor shows it; a consumer needing LSP positions rebuilds them from
 * `offset` with a default `LineIndex`. An offset at the `\n` of a `\r\n` reads as the end of
 * its line.
 *
 * @public
 */
export class ParseErrorDetail extends Schema.Class<ParseErrorDetail>("JsoncParseErrorDetail")({
	code: ParseErrorCode,
	offset: Schema.Number,
	length: Schema.Number,
	line: Schema.Number,
	character: Schema.Number,
}) {}

/**
 * Materialize the engine's raw parse errors into {@link Jsonc.ParseErrorDetail}s,
 * building one line table per parse, never one per diagnostic. The
 * `"unicode"` rule keeps U+2028/U+2029 as line breaks, matching the scanner
 * inherited from VS Code's `jsonc-parser` (see `Jsonc.ParseErrorDetail`).
 */
export const toDetails = (text: string, errors: ReadonlyArray<RawParseError>): ReadonlyArray<ParseErrorDetail> => {
	if (errors.length === 0) return [];
	const index = LineIndex.make(text, { lineBreaks: "unicode" });
	return errors.map((e) => {
		const { line, character } = index.positionAt(e.offset);
		return ParseErrorDetail.make({ code: e.code, offset: e.offset, length: e.length, line, character });
	});
};
