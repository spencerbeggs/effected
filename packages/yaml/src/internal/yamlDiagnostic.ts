// The structured diagnostic concept: YamlDiagnostic (carried by both error
// payloads and YamlDocument's warnings-as-data arrays), the staged error-code
// literal unions, and the single fatal-code predicate.
//
// Cycle firewall: the internal engine emits raw `{ code, message, offset,
// length }` records; this module materializes them into `YamlDiagnostic`,
// deriving `line`/`character` from `offset` through `@effected/source`'s
// `LineIndex` over the source text. The dependency edge runs public modules →
// engine only.
//
// The positional core (`code`/`message`/`offset`/`length`/`line`/`character`)
// is `@effected/source`'s `SourceDiagnostic`, the shape every kit format
// package's diagnostic satisfies.

import * as LineIndex from "@effected/source/LineIndex";
import type * as SourceIndex from "@effected/source/SourceIndex";
import * as Schema from "effect/Schema";
import {
	YAML_COMPOSE_ERROR_CODES,
	YAML_LEX_ERROR_CODES,
	YAML_MODIFY_ERROR_CODES,
	YAML_PARSE_ERROR_CODES,
	YAML_STRINGIFY_ERROR_CODES,
} from "./diagnostics.js";

/**
 * Error codes emitted by the lexer stage.
 *
 * @public
 */
export const LexErrorCode = Schema.Literals(YAML_LEX_ERROR_CODES);

/**
 * The union of all lexer-stage error code string literals.
 *
 * @public
 */
export type LexErrorCode = typeof LexErrorCode.Type;

/**
 * Error codes emitted by the CST-parser stage.
 *
 * @public
 */
export const ParseErrorCode = Schema.Literals(YAML_PARSE_ERROR_CODES);

/**
 * The union of all parser-stage error code string literals.
 *
 * @public
 */
export type ParseErrorCode = typeof ParseErrorCode.Type;

/**
 * Error codes emitted by the composer stage, and by reading a composed
 * document into a plain value: `InvalidTagValue` reports a scalar whose text
 * is not of the form its tag asks for, and `CollectionKey` a mapping or a sequence
 * used as a mapping key, which a {@link YamlDocument.YamlDocument} represents and a JavaScript
 * object cannot. `MultiDocumentStream` reports a stream of several documents
 * given to a function that reads one, at the second document.
 *
 * @public
 */
export const ComposerErrorCode = Schema.Literals(YAML_COMPOSE_ERROR_CODES);

/**
 * The union of all composer-stage error code string literals.
 *
 * @public
 */
export type ComposerErrorCode = typeof ComposerErrorCode.Type;

/**
 * Error codes emitted by the stringifier: `CircularReference` (the value or
 * synthetic AST points back at itself), `UnrepresentableObject` (an object that
 * is not a plain object, an array or a valid `Date`: a `Map`, a `Set`, an
 * instance of a class) and `UnrepresentableValue` (a function
 * or symbol, which has no YAML rendering and is never written as its
 * `String()` form).
 *
 * @public
 */
export const StringifyErrorCode = Schema.Literals(YAML_STRINGIFY_ERROR_CODES);

/**
 * The union of all stringifier-stage error code string literals.
 *
 * @public
 */
export type StringifyErrorCode = typeof StringifyErrorCode.Type;

/**
 * Error codes emitted by `YamlFormat.modify`'s path navigation against an
 * already-composed AST — not raised by the parser/composer/stringifier.
 *
 * @public
 */
export const ModifyErrorCode = Schema.Literals(YAML_MODIFY_ERROR_CODES);

/**
 * The union of all modify-stage error code string literals.
 *
 * @public
 */
export type ModifyErrorCode = typeof ModifyErrorCode.Type;

/**
 * Union of all YAML error codes across all pipeline stages. Stage
 * discrimination lives here (in the code), not in separate error classes.
 *
 * @public
 */
export const ErrorCode = Schema.Union([
	LexErrorCode,
	ParseErrorCode,
	ComposerErrorCode,
	StringifyErrorCode,
	ModifyErrorCode,
]);

/**
 * The union of all YAML error code string literals.
 *
 * @public
 */
export type ErrorCode = typeof ErrorCode.Type;

/**
 * One structured diagnostic: its {@link YamlDiagnostic.(ErrorCode:type)}, a
 * human-readable `message`, and its exact position (`offset`/`length`, plus
 * zero-based `line`/`character`). Used for both errors and warnings-as-data;
 * fatality is a property of the code — see {@link YamlDiagnostic.isFatal}.
 *
 * @remarks
 * Satisfies `@effected/source`'s `SourceDiagnostic<YamlDiagnostic.ErrorCode>`: the
 * positional core (`code`/`message`/`offset`/`length`/`line`/`character`)
 * the kit's format packages share, so a consumer printing or serving
 * diagnostics (an LSP server, a CLI annotation) is written once against that
 * shape. `line`/`character` are zero-based, `character` in UTF-16 code units,
 * with `\n`, `\r\n` and a bare `\r` as line breaks, YAML 1.2's own
 * `b-break` set: exactly `LineIndex.make(text).positionAt(offset)`. U+2028
 * and U+2029 are not line breaks (YAML 1.2 dropped them, the lexer never
 * treated them as one, and neither does an LSP client), and an offset at the
 * `\n` of a `\r\n` reads as the end of its line.
 *
 * @public
 */
export class YamlDiagnostic extends Schema.Class<YamlDiagnostic>("YamlDiagnostic")({
	code: ErrorCode,
	message: Schema.String,
	offset: Schema.Number,
	length: Schema.Number,
	line: Schema.Number,
	character: Schema.Number,
}) {}

/**
 * Materialize a raw engine diagnostic record into a {@link YamlDiagnostic.YamlDiagnostic},
 * deriving `line`/`character` from `offset` against the source `text`.
 * Advanced — the parse/stringify entry points call this for you.
 *
 * @remarks
 * Pass a line index already built over the source to materialize many
 * records without rescanning the text; a string builds one. The
 * parameter is the structural `SourceIndex`, so an index from any
 * installed copy of `@effected/source` is accepted. An offset
 * outside the source clamps into it, as `LineIndex.positionAt` does.
 *
 * @param text - The source text the record's `offset` indexes into, or a
 *   `LineIndex` over it.
 * @param raw - The engine record: `code`, `message`, `offset` and `length`.
 * @returns The diagnostic with `line` and `character` filled in.
 *
 * @public
 */
export function fromRaw(
	text: string | SourceIndex.SourceIndex,
	raw: { readonly code: ErrorCode; readonly message: string; readonly offset: number; readonly length: number },
): YamlDiagnostic {
	const index = typeof text === "string" ? LineIndex.make(text) : text;
	const { line, character } = index.positionAt(raw.offset);
	return YamlDiagnostic.make({
		code: raw.code,
		message: raw.message,
		offset: raw.offset,
		length: raw.length,
		line,
		character,
	});
}

/**
 * A line index over `text`, built on first call and shared by every later
 * one: the parse entry points materialize all of a parse's diagnostics
 * against one index, and a parse with none never builds it.
 *
 * @internal
 */
export const lazyLineIndex = (text: string): (() => SourceIndex.SourceIndex) => {
	let index: SourceIndex.SourceIndex | undefined;
	return () => {
		index ??= LineIndex.make(text);
		return index;
	};
};
