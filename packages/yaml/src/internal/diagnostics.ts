// Internal diagnostic vocabulary: the staged error-code sets, the raw
// diagnostic record the engine emits, and the single fatal-code predicate.
//
// The engine never constructs public error/diagnostic classes — it emits raw
// `{ code, message, offset, length }` records and `yamlDiagnostic.ts`
// materializes `YamlDiagnostic` (computing `line`/`character` from `offset`
// against the source text). This keeps the import arrow pointing public module →
// engine, never back (`noImportCycles` is error-level).

/** Error codes emitted by the lexer stage. */
export const YAML_LEX_ERROR_CODES = [
	"UnexpectedCharacter",
	"UnterminatedString",
	"InvalidEscapeSequence",
	"InvalidUnicode",
	"UnterminatedBlockScalar",
	"UnterminatedFlowCollection",
	"InvalidDirective",
	"InvalidTagHandle",
	"InvalidAnchorName",
	"UnexpectedByteOrderMark",
] as const;

/** Error codes emitted by the CST-parser stage. */
export const YAML_PARSE_ERROR_CODES = [
	"InvalidIndentation",
	"DuplicateKey",
	"UnexpectedToken",
	"MissingValue",
	"MissingKey",
	"TabIndentation",
	"InvalidBlockStructure",
	"MalformedFlowCollection",
	"NestingDepthExceeded",
] as const;

/**
 * Error codes emitted by the composer stage, and by reading its document into
 * a plain value: `CollectionKey` is a mapping or a sequence used as a key,
 * which a document holds and a JavaScript object cannot. `InvalidTagValue` is
 * a scalar whose text is not of the form its tag asks for: a document records
 * it and keeps the text, and it has no plain value. `MultiDocumentStream`
 * is a stream of several documents given to a function that reads one; the
 * modify stage uses the same code for the same condition.
 */
export const YAML_COMPOSE_ERROR_CODES = [
	"UndefinedAlias",
	"DuplicateAnchor",
	"CircularAlias",
	"UnresolvedTag",
	"InvalidTagValue",
	"AliasCountExceeded",
	"CollectionKey",
	"InvalidDirective",
	"MultiDocumentStream",
] as const;

/**
 * Error codes for the stringifier stage. The engine's deliberate stringify
 * failures are the circular-reference guard, the unrepresentable-object guard
 * (a Map, a Set, a class instance: anything but a plain object, an array or a
 * valid Date, whose own keys alone would be written as `{}` or a part of it)
 * and the unrepresentable-value guard (a function or symbol on the value path, or a synthetic scalar node
 * holding anything but `null`, a boolean, a number, a bigint or a string),
 * both thrown as `StringifyFailure` carrying one of these codes; `yamlError.ts`
 * materializes them so `YamlStringifyError` carries structured diagnostics
 * rather than a `reason` string. `UnrepresentableValue` exists because the
 * alternative — writing `String(value)` into the document — turned a function's
 * source text or `Symbol(s)` into a quoted string that only surfaced on the
 * next read.
 */
export const YAML_STRINGIFY_ERROR_CODES = [
	"CircularReference",
	"UnrepresentableObject",
	"UnrepresentableValue",
] as const;

/**
 * Error codes for the modify stage (`YamlFormat.modify`'s guards and path
 * navigation against an already-composed AST). Not raised by the
 * parser/composer. `MultiDocumentStream` is the single-document-contract
 * refusal: `modify` re-emits exactly one document, so a multi-document
 * stream fails typed rather than silently truncating documents 2..n.
 * `DirectiveCarryingDocument` is the directive refusal: the stringifier does
 * not re-emit `%YAML`/`%TAG` directive lines, and re-emitting a document
 * without its `%TAG` orphans every shorthand tag that depends on it — the
 * output would be unparseable — so modify fails typed rather than corrupting.
 *
 * `CircularReference`, `NestingDepthExceeded`, `UnrepresentableObject` and
 * `UnrepresentableValue` are the four limits on the replacement value itself: `modify` lowers a plain
 * JavaScript value into AST nodes, and an object graph that points back at
 * itself or nests deeper than `MAX_NESTING_DEPTH` has no finite YAML
 * rendering, while a class instance, a function or a symbol has none at all. All four names are
 * deliberately the ones the stringify and compose stages already use for the
 * same conditions, so `YamlDiagnostic.ErrorCode` gains no member.
 */
export const YAML_MODIFY_ERROR_CODES = [
	"EmptyDocument",
	"PathNotFound",
	"InvalidIndex",
	"NotNavigable",
	"MultiDocumentStream",
	"DirectiveCarryingDocument",
	"CircularReference",
	"NestingDepthExceeded",
	"UnrepresentableObject",
	"UnrepresentableValue",
] as const;

/** The lexer-stage error-code union. */
export type YamlLexErrorCode = (typeof YAML_LEX_ERROR_CODES)[number];

/** The CST-parser-stage error-code union. */
export type YamlParseStageErrorCode = (typeof YAML_PARSE_ERROR_CODES)[number];

/** The composer-stage error-code union. */
export type YamlComposeErrorCode = (typeof YAML_COMPOSE_ERROR_CODES)[number];

/** The stringifier-stage error-code union. */
export type YamlStringifyStageErrorCode = (typeof YAML_STRINGIFY_ERROR_CODES)[number];

/** The modify-stage error-code union. */
export type YamlModifyStageErrorCode = (typeof YAML_MODIFY_ERROR_CODES)[number];

/** Union of all error codes across all pipeline stages. */
export type YamlErrorCode =
	| YamlLexErrorCode
	| YamlParseStageErrorCode
	| YamlComposeErrorCode
	| YamlStringifyStageErrorCode
	| YamlModifyStageErrorCode;

/**
 * A raw diagnostic record emitted by the engine. Position is offset-based
 * only; `yamlDiagnostic.ts` computes `line`/`character` when materializing the public
 * `YamlDiagnostic`.
 */
export interface RawDiagnostic {
	readonly code: YamlErrorCode;
	readonly message: string;
	readonly offset: number;
	readonly length: number;
}

/**
 * The single source of truth for which diagnostic codes are fatal to a
 * parse (vs. recoverable warnings-as-data): fatality is a property of the
 * code, declared once.
 */
export const FATAL_CODES: ReadonlySet<YamlErrorCode> = new Set([
	"UndefinedAlias",
	"DuplicateAnchor",
	"AliasCountExceeded",
	"CollectionKey",
	"MultiDocumentStream",
	"UnexpectedToken",
	"InvalidDirective",
	"MalformedFlowCollection",
	"InvalidIndentation",
	"TabIndentation",
	"UnresolvedTag",
	// Hardening: raw C0 control characters in scalars and the composer's
	// nesting-depth guard both abort a parse.
	"UnexpectedCharacter",
	"NestingDepthExceeded",
]);

/** Whether `code` is fatal to a parse. */
export function isFatalCode(code: YamlErrorCode): boolean {
	return FATAL_CODES.has(code);
}
