// The structured diagnostic concept: TomlDiagnostic and the staged
// error-code literal unions. They sit here, behind TomlDiagnostic.ts, because
// `internal/parseError.ts` builds a diagnostic from each engine throw.
//
// Cycle firewall: the internal engine emits raw `{ code, message, offset,
// length }` records; `fromRaw` materializes them into `TomlDiagnostic`,
// deriving `line`/`character` from `offset` against the source text through
// `@effected/source`'s `LineIndex`. The scanner, the parser and the
// semantic pass never import this file.

import * as LineIndex from "@effected/source/LineIndex";
import * as Schema from "effect/Schema";
import {
	TOML_LEX_ERROR_CODES,
	TOML_PARSE_ERROR_CODES,
	TOML_SEMANTIC_ERROR_CODES,
	TOML_STRINGIFY_ERROR_CODES,
} from "./diagnostics.js";

/**
 * Error codes emitted by the lexer stage.
 *
 * @public
 */
export const LexErrorCode = Schema.Literals(TOML_LEX_ERROR_CODES);

/**
 * The union of all lexer-stage error code string literals.
 *
 * @public
 */
export type LexErrorCode = typeof LexErrorCode.Type;

/**
 * Error codes emitted by the parser stage.
 *
 * @public
 */
export const ParseErrorCode = Schema.Literals(TOML_PARSE_ERROR_CODES);

/**
 * The union of all parser-stage error code string literals.
 *
 * @public
 */
export type ParseErrorCode = typeof ParseErrorCode.Type;

/**
 * Error codes emitted by the semantic (table/key conflict) stage.
 *
 * @public
 */
export const SemanticErrorCode = Schema.Literals(TOML_SEMANTIC_ERROR_CODES);

/**
 * The union of all semantic-stage error code string literals.
 *
 * @public
 */
export type SemanticErrorCode = typeof SemanticErrorCode.Type;

/**
 * Error codes emitted by the stringifier stage.
 *
 * @public
 */
export const StringifyErrorCode = Schema.Literals(TOML_STRINGIFY_ERROR_CODES);

/**
 * The union of all stringifier-stage error code string literals.
 *
 * @public
 */
export type StringifyErrorCode = typeof StringifyErrorCode.Type;

/**
 * Union of all TOML error codes across all pipeline stages. Stage
 * discrimination lives here (in the code), not in separate error classes.
 *
 * @public
 */
export const ErrorCode = Schema.Union([LexErrorCode, ParseErrorCode, SemanticErrorCode, StringifyErrorCode]);

/**
 * The union of all TOML error code string literals.
 *
 * @public
 */
export type ErrorCode = typeof ErrorCode.Type;

/**
 * Options for {@link TomlDiagnostic.TomlDiagnostic.describe} and the `describe` of every
 * TOML error.
 *
 * @public
 */
export interface DescribeOptions {
	/**
	 * Whether to include the diagnostic's `message`, which can quote the
	 * source text or a key of the value; `true` by default. `false` renders
	 * the code and the position alone.
	 */
	readonly content?: boolean | undefined;
}

/**
 * One structured diagnostic: its {@link TomlDiagnostic.(ErrorCode:type)}, a
 * human-readable `message`, and its exact position (`offset`/`length`, plus
 * zero-based `line`/`character`).
 *
 * @remarks
 * The five-field positional core (`code`/`offset`/`length`/`line`/`character`)
 * is structurally identical to `@effected/jsonc`'s parse-error detail shape
 * and `@effected/yaml`'s `YamlDiagnostic.YamlDiagnostic`; `message` is this package's
 * additive extra.
 *
 * With `message` it satisfies `@effected/source`'s `SourceDiagnostic`
 * structurally, so a consumer written over that interface (an LSP server, a
 * CLI printing annotations) reads it directly. `line` and `character` come
 * from `@effected/source`'s `LineIndex` under its default `"lsp"` rule: a line
 * ends at `\n`, `\r\n` or a bare `\r`, as an LSP client counts. TOML's own
 * newline is `\n` or `\r\n` only, so a bare `\r` is invalid TOML; it is
 * counted as a line break only so a diagnostic about it positions LSP-style.
 * An offset at the `\n` of a `\r\n` reads as the end of its line.
 *
 * `message` can quote the source text (a value, a key). To report a problem in
 * a file the caller did not choose, use {@link TomlDiagnostic.TomlDiagnostic.describe} with
 * `{ content: false }`.
 *
 * @public
 */
export class TomlDiagnostic extends Schema.Class<TomlDiagnostic>("TomlDiagnostic")({
	code: ErrorCode,
	message: Schema.String,
	offset: Schema.Number,
	length: Schema.Number,
	line: Schema.Number,
	character: Schema.Number,
}) {
	/**
	 * The diagnostic as one line: the code, its 1-based position, then the
	 * `message` unless `content` is `false`.
	 *
	 * @example
	 * ```ts
	 * import { TomlDocument } from "@effected/toml";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 *   const doc = yield* TomlDocument.parse("a = 1\na = 2\n");
	 *   return doc.diagnostics.map((diagnostic) => diagnostic.describe({ content: false }));
	 *   // ["DuplicateKey at 2:1"]
	 * });
	 * ```
	 *
	 * @param options - Optional {@link TomlDiagnostic.DescribeOptions}; `content: false`
	 *   leaves out the `message`, the only part that can quote the source.
	 * @returns The rendered line.
	 */
	describe(options?: DescribeOptions): string {
		const position = `${this.code} at ${this.line + 1}:${this.character + 1}`;
		return options?.content === false ? position : `${position} ${this.message}`;
	}
}

/**
 * Materialize an engine record, deriving `line`/`character` (0-based)
 * from `offset` against the source text. Advanced — the parse/stringify
 * entry points call this for you.
 *
 * @param source - The source text the record's `offset` indexes into.
 * @param raw - The engine record: `code`, `message`, `offset` and `length`.
 * @returns The diagnostic with `line` and `character` filled in.
 *
 * @public
 */
export function fromRaw(
	source: string,
	raw: { readonly code: ErrorCode; readonly message: string; readonly offset: number; readonly length: number },
): TomlDiagnostic {
	// Every parse, stringify and modify path materializes at most one
	// diagnostic, so one line table per call is one per parse.
	const { line, character } = LineIndex.make(source).positionAt(raw.offset);
	return TomlDiagnostic.make({
		code: raw.code,
		message: raw.message,
		offset: raw.offset,
		length: raw.length,
		line,
		character,
	});
}
