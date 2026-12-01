// The engine's raw diagnostic vocabulary. Public modules materialize these
// into TomlDiagnostic (adding line/character); the engine never imports
// public modules. See src/TomlDiagnostic.ts for the public side of the
// engine/public firewall (yaml/jsonc precedent).

export const TOML_LEX_ERROR_CODES = [
	"InvalidUtf8",
	"UnterminatedString",
	"InvalidEscape",
	"InvalidUnicodeEscape",
	"ControlCharacterInString",
	"ControlCharacterInComment",
	"InvalidCharacter",
	"BareCarriageReturn",
	// A raw unpaired UTF-16 surrogate in the source string. Shared with
	// TOML_STRINGIFY_ERROR_CODES: TOML text holds Unicode scalar values only,
	// so the read side refuses the code unit the write side refuses.
	"LoneSurrogate",
] as const;

export const TOML_PARSE_ERROR_CODES = [
	"ExpectedKey",
	"ExpectedEquals",
	"ExpectedValue",
	"ExpectedNewline",
	"ExpectedTableHeaderClose",
	"UnterminatedArray",
	"UnterminatedInlineTable",
	"InvalidValue",
	"InvalidNumber",
	"IntegerOutOfRange",
	"InvalidDateTime",
	"NestingDepthExceeded",
] as const;

export const TOML_SEMANTIC_ERROR_CODES = [
	"DuplicateKey",
	"TableRedefined",
	"ArrayOfTablesConflict",
	"DottedKeyConflict",
	"InlineTableExtended",
] as const;

export const TOML_STRINGIFY_ERROR_CODES = [
	"CircularReference",
	"UnsupportedValue",
	// IntegerOutOfRange and NestingDepthExceeded are intentionally shared with
	// TOML_PARSE_ERROR_CODES: the same concept (an out-of-range integer, a
	// nesting guard trip) applies on both the parse and stringify sides.
	"IntegerOutOfRange",
	"NestingDepthExceeded",
	// A string or key holding an unpaired UTF-16 surrogate: TOML text is
	// UTF-8, which has no encoding for one, so a write would turn it into
	// U+FFFD and the file would no longer round-trip to the value.
	"LoneSurrogate",
] as const;

export type TomlLexErrorCodeRaw = (typeof TOML_LEX_ERROR_CODES)[number];
export type TomlParseErrorCodeRaw = (typeof TOML_PARSE_ERROR_CODES)[number];
export type TomlSemanticErrorCodeRaw = (typeof TOML_SEMANTIC_ERROR_CODES)[number];
export type TomlStringifyErrorCodeRaw = (typeof TOML_STRINGIFY_ERROR_CODES)[number];
export type TomlErrorCodeRaw =
	| TomlLexErrorCodeRaw
	| TomlParseErrorCodeRaw
	| TomlSemanticErrorCodeRaw
	| TomlStringifyErrorCodeRaw;

/** The engine's diagnostic record. Public modules derive line/character. */
export interface RawDiagnostic {
	readonly code: TomlErrorCodeRaw;
	readonly message: string;
	readonly offset: number;
	readonly length: number;
}

/** The engine's only throw carrier besides GuardExceeded. */
export class RawTomlError extends Error {
	readonly _tag = "RawTomlError";
	constructor(readonly diagnostic: RawDiagnostic) {
		super(diagnostic.message);
	}
}

export const isRawTomlError = (u: unknown): u is RawTomlError => u instanceof RawTomlError;
