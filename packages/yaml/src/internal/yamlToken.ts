// The public token: its kinds, the class, and `tokensOf`, which promotes the
// lexer's own tokens (`token.ts`) to it. Declared here because the lint context
// and the rules read tokens too. The lexer's token spells two fields
// differently (`value`, `column`); promotion reconciles them to the vocabulary
// `YamlDiagnostic` already uses (`text`, `character`).

import type * as LineIndex from "@effected/source/LineIndex";
import * as Schema from "effect/Schema";
import { lexAll } from "./lexer.js";

/**
 * The 22 lexical token kinds produced by the YAML tokenizer.
 *
 * @public
 */
export const Kind = Schema.Literals([
	"document-start",
	"document-end",
	"directive",
	"tag",
	"anchor",
	"alias",
	"scalar",
	"block-map-start",
	"block-map-key",
	"block-map-value",
	"block-seq-start",
	"block-seq-entry",
	"flow-map-start",
	"flow-map-end",
	"flow-seq-start",
	"flow-seq-end",
	"flow-separator",
	"newline",
	"whitespace",
	"comment",
	"byte-order-mark",
	"error",
]);

/**
 * The union of all lexical token kind string literals.
 *
 * @public
 */
export type Kind = typeof Kind.Type;

/**
 * A single positioned YAML lexical token.
 *
 * - `kind` — the {@link YamlToken.(Kind:type)}.
 * - `text` — the raw source slice the token covers; the position-fidelity
 *   invariant is `source.slice(offset, offset + length) === text`.
 * - `offset` / `length` — the token's span in UTF-16 code units.
 * - `line` / `character` — the zero-based position of the token's start,
 *   matching the {@link YamlDiagnostic.YamlDiagnostic} position vocabulary.
 *
 * @remarks
 * Satisfies `@effected/source`'s `SourceLocation`. `line` / `character` are
 * `LineIndex.make(source).positionAt(offset)`: zero-based, UTF-16 code
 * units, with `\n`, `\r\n` and a bare `\r` as line breaks (YAML 1.2's
 * `b-break`, the set the lexer emits a `newline` token for), so a token and a
 * {@link YamlDiagnostic.YamlDiagnostic} at the same offset always agree.
 *
 * @public
 */
export class YamlToken extends Schema.Class<YamlToken>("YamlToken")({
	kind: Kind,
	text: Schema.String,
	offset: Schema.Number,
	length: Schema.Number,
	line: Schema.Number,
	character: Schema.Number,
}) {}

/**
 * Promote the internal lexer tokens to the public shape.
 *
 * `line`/`character` are DERIVED from each token's offset against the line
 * index rather than copied from the internal token: the internal `column` is
 * a CST-parser vocabulary that carries the construct's INDENT on the
 * synthetic `block-map-start`/`block-seq-start` markers, not the token's own
 * position — the public surface promises the position. `text` is the RAW
 * source slice for the same reason: the internal `value` is the PROCESSED
 * form on quoted scalars (content without the quotes), while the public
 * contract is byte fidelity — the corpus conformance suite pins the tokens
 * tiling the source exactly.
 *
 * Takes the caller's index so the lint context builds one index for its
 * tokens and its lines.
 *
 * @internal
 */
export const tokensOf = (index: LineIndex.LineIndex): ReadonlyArray<YamlToken> => {
	const text = index.text;
	return lexAll(text).map((token) => {
		const { line, character } = index.positionAt(token.offset);
		// Hot path: tokenizing a large document materializes thousands of
		// instances, so construction uses `new` (the engine's recorded
		// hot-path exception) rather than the validating `make`.
		return new YamlToken({
			kind: token.kind,
			text: text.slice(token.offset, token.offset + token.length),
			offset: token.offset,
			length: token.length,
			line,
			character,
		});
	});
};
