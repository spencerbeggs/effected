// YAML stringifier engine — converts JavaScript values and AST nodes to YAML
// text, including the canonical-output logic exercised by the
// yaml-test-suite byte-equality assertion family.
//
// Sync throughout; failures are thrown as `StringifyFailure`, which
// `yamlError.ts` materializes into the public error type for its catcher. Implements configurable
// formatting with support for block/flow styles, scalar quoting rules, and
// round-trip preservation of AST node styles.

import { endsInKeptLines, holdsComment, joinComments, joinOptional, withoutField } from "./composer/comments.js";
import { MAX_NESTING_DEPTH } from "./composer/state.js";
import type { YamlStringifyStageErrorCode } from "./diagnostics.js";
import {
	INDICATOR_CHARS,
	foldRenderedScalar,
	hasInteriorTrailingWhitespace,
	hasNewlineSpacesTab,
	isControlChar,
	renderBlockFolded,
	renderBlockLiteral,
	renderSingleQuotedMultiline,
} from "./fold.js";
import type { CollectionStyle, QuoteCompat, QuoteStyle, ScalarStyle, YamlNode } from "./node.js";
import { YamlAlias, YamlMap, YamlPair, YamlScalar, YamlSeq } from "./node.js";
import { describeUnrepresentable, isPlainObject, isValidDate } from "./object-form.js";
import type { StringifyOptionsInput } from "./options.js";
import type { RawDirective, RawYamlDocument } from "./raw-document.js";
import { sortedByKey } from "./sort-keys.js";

/**
 * Thrown by the stringifier on its three deliberate failure paths: a circular
 * reference (`CircularReference`), an object that is not a plain object, an
 * array or a valid Date (`UnrepresentableObject`), and any other value with
 * no YAML representation
 * (`UnrepresentableValue` — a function or symbol on the value path, or a
 * synthetic scalar node holding anything but `null`, a boolean, a number, a
 * bigint or a string). The caller catches this and `yamlError.ts` builds the public
 * stringify error under `code`.
 */
export class StringifyFailure extends Error {
	readonly code: YamlStringifyStageErrorCode;
	readonly reason: string;
	constructor(code: StringifyFailure["code"], reason: string) {
		super(reason);
		this.name = "StringifyFailure";
		this.code = code;
		this.reason = reason;
	}
}

/**
 * Build the unrepresentable-value failure for a value of `kind` (its
 * `typeof`). Shared by the value path and the node path so the two report
 * the same condition in the same words.
 */
function unrepresentable(kind: string): StringifyFailure {
	return new StringifyFailure("UnrepresentableValue", `A ${kind} value has no YAML representation`);
}

/**
 * Thrown by the value-stringifier trio when its mutual recursion exceeds
 * {@link MAX_NESTING_DEPTH}. A deeply-nested acyclic value (e.g. a 50 000-deep
 * array) would otherwise overflow the call stack as an unhandled `RangeError`
 * defect; the caller catches this and `yamlError.ts` builds a fatal
 * `YamlStringifyError` (a `NestingDepthExceeded` diagnostic), keeping the
 * failure on the typed error channel — the stringify mirror of the composer's
 * nesting-depth guard.
 */
export class StringifyDepthExceeded extends Error {
	constructor() {
		super(`Nesting depth exceeded maximum of ${MAX_NESTING_DEPTH}`);
		this.name = "StringifyDepthExceeded";
	}
}

/**
 * YAML 1.2 §8.1.3 caps an implicit block-mapping key: the `:` indicator must
 * appear at most 1024 characters after the start of the key. A key whose
 * RENDERED form (quotes and escapes count, the source scalar does not) is
 * longer than this must spill to explicit-key form (`? key` / `: value`) or
 * strict parsers reject the output. Matches the reference `yaml` package
 * (`stringifyPair`: `str.length > 1024`, block context only — flow contexts
 * never spill): a rendered key of exactly 1024 characters stays implicit.
 */
const IMPLICIT_KEY_MAX_LENGTH = 1024;

/**
 * Continuation-line padding for compact notation: what stands behind a `- `,
 * a `? ` or the `: ` of an explicit entry. Structurally the width of the
 * indicator — two columns — and deliberately NOT `ctx.indent`: continuation
 * lines must align with the first line, which always starts two columns in, so
 * any other pad silently re-nests (or corrupts) the value on reparse once
 * `indent !== 2`. For an explicit entry this is a recorded divergence from the
 * reference `yaml` package, which pads those lines with the configured indent
 * and emits output its own strict parser misreads or rejects at indent ≠ 2.
 * In a list it does as this does, the text of a multi-line string included.
 */
const COMPACT_PAD = "  ";

// ---------------------------------------------------------------------------
// YAML 1.2 type-conflict detection
// ---------------------------------------------------------------------------

const NULL_RE = /^(?:null|Null|NULL|~)$/;
const TRUE_RE = /^(?:true|True|TRUE)$/;
const FALSE_RE = /^(?:false|False|FALSE)$/;
const INT_RE = /^[-+]?[0-9]+$/;
const OCT_RE = /^0o[0-7]+$/;
const HEX_RE = /^0x[\dA-Fa-f]+$/;
const FLOAT_RE = /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)(?:[eE][-+]?[0-9]+)?$/;
const INF_RE = /^[-+]?\.(?:inf|Inf|INF)$/;
const NAN_RE = /^\.(?:nan|NaN|NAN)$/;

/**
 * Returns true if a string value would be mis-resolved as a non-string YAML type.
 *
 * Tests against all YAML 1.2 Core Schema type patterns (null, bool, int, float,
 * inf, nan). Any string matching these patterns must be quoted to preserve its
 * string identity during a parse round-trip.
 */
function wouldBeResolved(s: string): boolean {
	if (s === "") return true;
	if (NULL_RE.test(s)) return true;
	if (TRUE_RE.test(s)) return true;
	if (FALSE_RE.test(s)) return true;
	if (OCT_RE.test(s)) return true;
	if (HEX_RE.test(s)) return true;
	if (INT_RE.test(s)) return true;
	if (INF_RE.test(s)) return true;
	if (NAN_RE.test(s)) return true;
	if (FLOAT_RE.test(s)) return true;
	return false;
}

// ---------------------------------------------------------------------------
// YAML 1.1 type-conflict detection (`quoteCompat: "yaml-1.1"`)
// ---------------------------------------------------------------------------
//
// Implicit-resolver patterns from the YAML 1.1 type repository
// (yaml.org/type: bool.html, int.html, float.html, timestamp.html), covering
// what a 1.1 parser (js-yaml, PyYAML, libyaml) coerces that the 1.2 Core
// Schema above does not: the extended boolean spellings, underscore digit
// separators, base-2/8/16 integer forms, sexagesimal numbers and timestamps.
// Where the spec and lenient real-world resolvers differ slightly (optional
// exponent sign, colon-less timezone offsets, `0o` octals, the reference
// `yaml` package's 1.1-schema leading-zero decimal ints and one-digit
// date-only months/days) the patterns accept the union — over-quoting is the
// safe direction for a compat mode.

const BOOL_11_RE = /^(?:y|Y|yes|Yes|YES|n|N|no|No|NO|true|True|TRUE|false|False|FALSE|on|On|ON|off|Off|OFF)$/;
// Base 2 / base 8 (legacy `0` and `0o` prefixes) / base 10 / base 16, all
// with `_` digit separators, plus base-60 (sexagesimal) integers. The decimal
// branch accepts leading zeros (`09`, `0_9`): the spec says `0|[1-9][0-9_]*`,
// but the reference `yaml` package's 1.1 schema resolves any `[0-9][0-9_]*`
// to an int, so the union keeps those quoted.
const INT_11_RE = /^[-+]?(?:0b[0-1_]+|0o?[0-7_]+|[0-9][0-9_]*|0x[0-9a-fA-F_]+|[1-9][0-9_]*(?::[0-5]?[0-9])+)$/;
// Decimal floats with `_` separators (dotted, dotless-exponent and
// leading-dot forms) and base-60 (sexagesimal) floats. A decimal point or an
// exponent is required — the 1.1 float grammar demands one, so bare digit
// runs are the int pattern's business, not this one's. The dotless-exponent
// form (`1e3`) and the optional exponent sign are js-yaml leniency;
// `.inf`/`.nan` are already caught by the 1.2 patterns above.
const FLOAT_11_RE =
	/^[-+]?(?:[0-9][0-9_]*(?:\.[0-9_]*(?:[eE][-+]?[0-9]+)?|[eE][-+]?[0-9]+)|\.[0-9_]+(?:[eE][-+]?[0-9]+)?|[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*)$/;
// Date-only and full timestamp forms, both with 1-2 digit month/day, the full
// form with a `T`/`t` or whitespace separator and an optional fraction and
// timezone (`Z` or an offset, colon optional). The spec's date-only (ymd)
// branch is strictly two-digit; the reference `yaml` package's 1.1 schema
// also resolves `2024-1-15` to a date, so the union takes the lenient date
// part for both forms.
const TIMESTAMP_11_RE =
	/^[0-9][0-9][0-9][0-9]-[0-9][0-9]?-[0-9][0-9]?(?:(?:[Tt]|[ \t]+)[0-9][0-9]?:[0-9][0-9]:[0-9][0-9](?:\.[0-9]*)?(?:[ \t]*(?:Z|[-+][0-9][0-9]?(?::?[0-9][0-9])?))?)?$/;

/**
 * Returns true if a string value would be resolved as a non-string type by a
 * YAML 1.1 parser. The delta over {@link wouldBeResolved}: null spellings are
 * identical in both editions (and already covered), so only the boolean,
 * integer, float and timestamp families are tested here.
 */
function wouldBeResolved11(s: string): boolean {
	if (BOOL_11_RE.test(s)) return true;
	if (INT_11_RE.test(s)) return true;
	if (FLOAT_11_RE.test(s)) return true;
	if (TIMESTAMP_11_RE.test(s)) return true;
	return false;
}

/**
 * Returns true if a string requires quoting to be safely represented as a plain scalar.
 *
 * Checks multiple conditions beyond type-conflict detection: empty strings,
 * embedded newlines, leading indicator characters or whitespace, and inline
 * comment/mapping-value patterns (`: `, ` #`). This is the single gate that
 * decides whether a plain scalar is safe or must be wrapped in quotes.
 *
 * `quoteCompat` is strictly additive: `"yaml-1.1"` additionally quotes
 * strings a YAML 1.1 parser would coerce ({@link wouldBeResolved11}) and can
 * never un-quote anything the 1.2 rules require quoted.
 *
 * `inFlow` is additive too: inside a flow collection the flow indicators
 * `,[]{}` are plain-unsafe anywhere in the scalar (YAML 1.2 §7.3.3,
 * `ns-plain-safe(flow-in)` excludes `c-flow-indicator`), where block context
 * lets them through. Without it a plain `p, q` rendered into `[x, y]` reads
 * back as three items.
 */
function requiresQuoting(s: string, ignoreType = false, quoteCompat?: QuoteCompat, inFlow = false): boolean {
	// Empty string must be quoted
	if (s === "") return true;
	// Contains newlines — use block literal instead
	if (s.includes("\n")) return true;
	// Flow context: any flow indicator anywhere terminates or corrupts the
	// enclosing collection
	if (inFlow && /[,[\]{}]/.test(s)) return true;
	// Would be resolved as a non-string type (skip when a tag overrides resolution)
	if (!ignoreType && wouldBeResolved(s)) return true;
	// Would be coerced by the requested foreign dialect (same tag exemption)
	if (!ignoreType && quoteCompat === "yaml-1.1" && wouldBeResolved11(s)) return true;
	// Starts with whitespace (space/tab), or with a byte order mark, which the
	// reader takes for framing where a document starts
	const first = s[0];
	if (first === " " || first === "\t" || first === "\uFEFF") return true;
	// Check leading indicator characters
	if (first !== undefined && INDICATOR_CHARS.has(first)) {
		// ':', '?', '-' only require quoting when followed by whitespace or at end of string
		if (first === ":" || first === "?" || first === "-") {
			const second = s[1];
			if (s.length === 1 || second === " " || second === "\t") return true;
			// Otherwise these are safe as plain scalars (e.g., :foo, ?bar, -baz)
		} else {
			// All other indicator chars (#, {, }, [, ], etc.) always require quoting at start
			return true;
		}
	}
	// Starts with document marker prefix (--- or ...) — ambiguous at line start
	if (s.startsWith("---") || s.startsWith("...")) return true;
	// Contains ': ' (mapping value indicator with space) or ' #' (comment indicator)
	if (s.includes(": ") || s.includes(":\t") || s.endsWith(":")) return true;
	if (s.includes(" #") || s.includes("\t#")) return true;
	// Ends with whitespace (space/tab) — plain scalars lose trailing whitespace
	const last = s[s.length - 1];
	if (last === " " || last === "\t") return true;
	// C0 control characters require quoting. `isControlChar` deliberately
	// excludes TAB (0x09) and CR (0x0D) for its other callers — the block-scalar
	// and single-quoted-multiline paths, where both are representable — so both
	// are tested explicitly here. A plain scalar cannot carry either: CR is
	// normalised away by the parser (silent data corruption on round-trip) and
	// an interior tab produces text other YAML parsers reject. Only single-line
	// values reach this point (multi-line returns at the `\n` check above), so
	// quoting on any TAB is safe for block styles.
	for (let i = 0; i < s.length; i++) {
		const code = s.charCodeAt(i);
		if (code === 0x09 || code === 0x0d || isControlChar(code)) return true;
	}
	return false;
}

/**
 * Returns true if the string contains any non-ASCII character (code point \> 0x7E).
 */
function hasNonAscii(s: string): boolean {
	for (let i = 0; i < s.length; i++) {
		if (s.charCodeAt(i) > 0x7e) return true;
	}
	return false;
}

// ---------------------------------------------------------------------------
// Scalar rendering
// ---------------------------------------------------------------------------

/**
 * Renders a string scalar using double-quote style.
 *
 * When `canonical` is true, non-ASCII characters are escaped as `\uXXXX`
 * (or `\UXXXXXXXX` for supplementary plane) and C0 control characters use
 * named escapes where YAML 1.2 defines them (`\b`, `\0`, `\a`, `\v`, `\e`).
 */
export function renderDoubleQuoted(s: string, canonical = false): string {
	let escaped = s
		.replace(/\\/g, "\\\\")
		.replace(/"/g, '\\"')
		.replace(/\n/g, "\\n")
		.replace(/\r/g, "\\r")
		.replace(/\t/g, "\\t");
	let result = "";
	for (let i = 0; i < escaped.length; i++) {
		const code = escaped.charCodeAt(i);
		if (isControlChar(code)) {
			// Use YAML 1.2 named escapes where available
			if (code === 0x00) {
				result += "\\0";
			} else if (code === 0x07) {
				result += "\\a";
			} else if (code === 0x08) {
				result += "\\b";
			} else if (code === 0x0b) {
				result += "\\v";
			} else if (code === 0x0c) {
				result += "\\f";
			} else if (code === 0x1b) {
				result += "\\e";
			} else {
				result += `\\x${code.toString(16).padStart(2, "0")}`;
			}
		} else if (canonical && code > 0x7e) {
			// In canonical mode, escape non-ASCII characters
			// Check for surrogate pairs (supplementary plane characters)
			if (code >= 0xd800 && code <= 0xdbff && i + 1 < escaped.length) {
				const low = escaped.charCodeAt(i + 1);
				if (low >= 0xdc00 && low <= 0xdfff) {
					const cp = (code - 0xd800) * 0x400 + (low - 0xdc00) + 0x10000;
					result += `\\U${cp.toString(16).toUpperCase().padStart(8, "0")}`;
					i++; // skip low surrogate
					continue;
				}
			}
			result += `\\u${code.toString(16).toUpperCase().padStart(4, "0")}`;
		} else {
			result += escaped[i];
		}
	}
	escaped = result;
	return `"${escaped}"`;
}

/**
 * Renders a string scalar using single-quote style.
 */
export function renderSingleQuoted(s: string): string {
	return `'${s.replace(/'/g, "''")}'`;
}

/**
 * Renders a string value as a YAML scalar using the requested style.
 * Falls back to double-quoted if the requested style is unsafe for the value.
 *
 * Multi-line strings are routed to block styles regardless of the requested
 * style (except double-quoted). For single-line strings, plain style delegates
 * to {@link requiresQuoting} and falls back to `quoteStyle` (single-quoted by
 * default, double-quoted when the caller asked for it) — or to double-quoted
 * regardless when the value needs YAML escapes single quotes cannot express.
 * Block literal and block folded styles are accepted for single-line strings
 * in a block collection, even though the output is unusual.
 */
function renderString(
	s: string,
	style: ScalarStyle,
	indent: string,
	ignoreType = false,
	canonical = false,
	explicitChomp?: "strip" | "clip" | "keep",
	parentPosition?: "block-map-value" | "block-seq-item",
	quoteStyle: QuoteStyle = "single",
	explicitIndent?: number,
	quoteCompat?: QuoteCompat,
	inFlow = false,
): string {
	// Fidelity mode (everything but canonical) re-emits the EXPLICIT header
	// indicators the source spelled — a redundant `+` keep-chomp or `|2`
	// indentation indicator is normalized away only under forceDefaultStyles.
	const fidelity = !canonical;
	const fidelityIndent = fidelity ? explicitIndent : undefined;
	// Only a double-quoted scalar can escape a carriage return or a control
	// character. Every other style writes it raw, for the reader to refuse or
	// to take for a line break.
	for (let i = 0; i < s.length; i++) {
		const code = s.charCodeAt(i);
		if (code === 0x0d || isControlChar(code)) return renderDoubleQuoted(s, canonical);
	}
	const blockStyle = style === "block-literal" || style === "block-folded";
	// A flow collection is written on one line, and a block scalar cannot
	// stand in one: its text would read back as a plain scalar.
	if (inFlow && (blockStyle || s.includes("\n"))) return renderDoubleQuoted(s, canonical);
	if (s.includes("\n")) {
		// If the value is only spaces and newlines (no text/tab content),
		// block scalars can't represent it faithfully — use double-quoted.
		// Exception: a block scalar whose source spelled keep-chomp (newline-only
		// is a valid `|+` body) stays in block style.
		if (/^[\n ]*$/.test(s) && !(blockStyle && explicitChomp === "keep")) {
			return renderDoubleQuoted(s, canonical);
		}
		// In canonical mode, multi-line block content with trailing whitespace
		// on an interior line cannot round-trip cleanly — block scalars normalise
		// such whitespace. Single-line content with only trailing whitespace
		// (e.g. `\t\n`) is tolerated by block style. Uses imperative scans
		// instead of regexes to avoid polynomial-time matching on adversarial
		// inputs containing many trailing newlines.
		if (canonical && blockStyle) {
			if (hasInteriorTrailingWhitespace(s)) {
				return renderDoubleQuoted(s, canonical);
			}
			// Mixed leading whitespace on a continuation line (space then tab)
			// produces ambiguous indentation in block style; switch to DQ.
			if (hasNewlineSpacesTab(s)) {
				return renderDoubleQuoted(s, canonical);
			}
		}
		// Multi-line: prefer block styles
		if (style === "block-literal")
			return renderBlockLiteral(s, indent, explicitChomp, parentPosition, fidelity, fidelityIndent);
		if (style === "block-folded")
			return renderBlockFolded(s, indent, fidelity ? explicitChomp : undefined, fidelityIndent);
		// In canonical mode, prefer single-quoted with fold encoding for plain
		// and single-quoted multi-line scalars — matches libyaml canonical form.
		if (style === "plain" || style === "single-quoted") {
			if (canonical) {
				const sq = renderSingleQuotedMultiline(s, indent);
				if (sq !== null) return sq;
			}
			return renderBlockLiteral(s, indent, explicitChomp, parentPosition, fidelity, fidelityIndent);
		}
		return renderDoubleQuoted(s, canonical);
	}
	// In canonical mode, force double-quoted when string has non-ASCII chars
	// so they can be escaped as \uXXXX
	if (canonical && hasNonAscii(s)) {
		return renderDoubleQuoted(s, true);
	}
	// Empty strings in block styles should use quoted style instead
	if (s === "" && blockStyle) {
		return renderDoubleQuoted(s, canonical);
	}
	switch (style) {
		case "plain":
			if (requiresQuoting(s, ignoreType, quoteCompat, inFlow)) {
				// A tab forces double-quoted under either quoteStyle. Backslashes
				// are literal in single-quoted YAML and do NOT need double-quoting.
				if (s.includes("\t")) return renderDoubleQuoted(s, canonical);
				// Otherwise the caller's fallback preference decides: single-quoted
				// by default (the released byte-compatible form), double-quoted
				// when `quoteStyle` asks for it.
				return quoteStyle === "double" ? renderDoubleQuoted(s, canonical) : renderSingleQuoted(s);
			}
			return s;
		case "single-quoted":
			return renderSingleQuoted(s);
		case "double-quoted":
			return renderDoubleQuoted(s, canonical);
		case "block-literal":
			return renderBlockLiteral(s, indent, explicitChomp, parentPosition, fidelity, fidelityIndent);
		case "block-folded":
			return renderBlockFolded(s, indent, fidelity ? explicitChomp : undefined, fidelityIndent);
	}
}

/**
 * Returns true if the rendered text ends with an open-ended block scalar
 * (`|+` or `>+` keep-chomp). Such scalars consume any trailing blank lines
 * up to the next document marker, so an explicit `...` is required for the
 * reader to know where the value ends.
 *
 * Detects the most recent `|` or `>` indicator on a header line (matching
 * the form `|<digits>?<chomp>?$` after optional indent and node prefixes)
 * and returns true when the chomp indicator is `+`.
 */
function endsWithKeepChomp(rendered: string): boolean {
	const match = rendered.match(/[|>][1-9]?[+-]?$|[|>][1-9]?[+-]?(?=\n)/g);
	if (!match) return false;
	const last = match[match.length - 1];
	return last.includes("+");
}

// ---------------------------------------------------------------------------
// Number rendering
// ---------------------------------------------------------------------------

/**
 * Renders a number value as a YAML scalar string.
 *
 * Maps JavaScript special number values to their YAML 1.2 Core Schema
 * equivalents: `NaN` becomes `.nan`, positive infinity becomes `.inf`,
 * and negative infinity becomes `-.inf`. All other numbers use
 * `String(n)` which produces valid YAML integer or float literals.
 */
function renderNumber(n: number): string {
	if (Number.isNaN(n)) return ".nan";
	if (n === Number.POSITIVE_INFINITY) return ".inf";
	if (n === Number.NEGATIVE_INFINITY) return "-.inf";
	return String(n);
}

// ---------------------------------------------------------------------------
// Circular reference detection
// ---------------------------------------------------------------------------

/**
 * Detects circular references by tracking the object ancestor chain.
 */
function detectCircular(value: unknown, seen: Set<object>): void {
	if (value !== null && typeof value === "object") {
		if (seen.has(value)) {
			throw new StringifyFailure("CircularReference", "Circular reference detected");
		}
	}
}

// ---------------------------------------------------------------------------
// Core stringification
// ---------------------------------------------------------------------------

interface StringifyContext {
	indent: number;
	lineWidth: number;
	defaultScalarStyle: ScalarStyle;
	defaultCollectionStyle: CollectionStyle;
	sortKeys: boolean;
	indentSequences: boolean;
	/** Fallback quote style for plain scalars that require quoting. */
	quoteStyle: QuoteStyle;
	/** Foreign dialect whose implicit coercions additionally force quoting. */
	quoteCompat: QuoteCompat | undefined;
	forceDefaultStyles: boolean;
	seen: Set<object>;
	/**
	 * Position of the current node within its parent. Used by canonical-mode
	 * stringifier rules that need to differentiate "block-map value position"
	 * from "block-seq item position" (e.g., K858 explicit indent indicator
	 * for empty keep-chomp scalars only fires under block-map values).
	 */
	parentPosition?: "block-map-value" | "block-seq-item";
	/**
	 * True while rendering inside a flow collection, where the flow
	 * indicators `,[]{}` make a plain scalar unsafe. Set by every flow
	 * branch for its children; a bare root scalar is block context.
	 */
	inFlow: boolean;
}

/** Resolves optional stringify options into a fully-defaulted context. */
function createContext(options?: StringifyOptionsInput): StringifyContext {
	return {
		indent: options?.indent ?? 2,
		// Default 0 = never wrap: byte-identical to the historic (inert) behavior.
		// Only a positive lineWidth opts a caller into column-based folding.
		lineWidth: options?.lineWidth ?? 0,
		defaultScalarStyle: options?.defaultScalarStyle ?? "plain",
		defaultCollectionStyle: options?.defaultCollectionStyle ?? "block",
		sortKeys: options?.sortKeys ?? false,
		indentSequences: options?.indentSequences ?? false,
		// Default "single" = the released fallback: byte-identical output for every
		// caller that does not opt into the `yaml`-npm-compatible double-quoted form.
		quoteStyle: options?.quoteStyle ?? "single",
		// Default absent = no extra quoting: byte-identical output for every
		// caller not targeting a YAML 1.1 consumer.
		quoteCompat: options?.quoteCompat,
		forceDefaultStyles: options?.forceDefaultStyles ?? false,
		seen: new Set(),
		inFlow: options?.inFlow ?? false,
	};
}

/** The quoted style a date is written in: the caller's quoted scalar style, or else their `quoteStyle`. */
export function dateQuoteStyle(options: StringifyOptionsInput | undefined): "single-quoted" | "double-quoted" {
	const style = options?.defaultScalarStyle;
	if (style === "single-quoted" || style === "double-quoted") return style;
	return options?.quoteStyle === "double" ? "double-quoted" : "single-quoted";
}

/** `line` behind `pad`. An empty line stays empty: spaces on a line of their own hold nothing. */
const padded = (pad: string, line: string): string => (line === "" ? "" : `${pad}${line}`);

/**
 * Recursively stringifies a JavaScript value into YAML lines.
 *
 * Returns an array of lines with NO leading indentation — the caller is
 * responsible for prepending the appropriate indentation prefix to each line.
 * This avoids double-indentation when embedding nested collections.
 */
function stringifyLines(value: unknown, ctx: StringifyContext, depth: number, allowFold = true): string[] {
	// Depth guard: the value-stringifier trio (this fn, stringifyArrayLines and
	// stringifyObjectLines) is mutually recursive with no natural bound, so a
	// deeply-nested acyclic value would overflow the stack as a RangeError
	// defect. Cap at the shared MAX_NESTING_DEPTH and throw a typed internal
	// error `yamlError.ts` turns into a YamlStringifyError.
	if (depth > MAX_NESTING_DEPTH) throw new StringifyDepthExceeded();

	// null / undefined
	if (value === null || value === undefined) return ["null"];

	// boolean
	if (typeof value === "boolean") return [value ? "true" : "false"];

	// number
	if (typeof value === "number") return [renderNumber(value)];

	// bigint — produced by the composer's safeParseInt for values exceeding MAX_SAFE_INTEGER
	if (typeof value === "bigint") return [value.toString()];

	// string
	if (typeof value === "string") {
		// For block scalars the header line and body lines are already split
		const indentStr = " ".repeat(ctx.indent);
		const rendered = renderString(
			value,
			ctx.defaultScalarStyle,
			indentStr,
			false,
			ctx.forceDefaultStyles,
			undefined,
			undefined,
			ctx.quoteStyle,
			undefined,
			ctx.quoteCompat,
			ctx.inFlow,
		);
		// Column-based folding only fires in block contexts (not flow items, whose
		// lines are re-joined with spaces) and only for a positive lineWidth. The
		// folded continuation lines carry `indentStr`, which the block mapping /
		// sequence callers place inline just like a multi-line block scalar.
		const folded = allowFold && ctx.lineWidth > 0 ? foldRenderedScalar(rendered, indentStr, ctx.lineWidth) : rendered;
		return folded.split("\n");
	}

	// array
	if (Array.isArray(value)) {
		detectCircular(value, ctx.seen);
		ctx.seen.add(value as object);
		try {
			return stringifyArrayLines(value, ctx, depth);
		} finally {
			ctx.seen.delete(value as object);
		}
	}

	if (typeof value === "object" && value !== null) {
		// A date is always quoted: a YAML 1.1 reader takes the bare form for a
		// timestamp, and only the quoted one is the string this package reads.
		if (isValidDate(value)) {
			const text = value.toISOString();
			return [dateQuoteStyle(ctx) === "double-quoted" ? renderDoubleQuoted(text) : renderSingleQuoted(text)];
		}
		if (!isPlainObject(value)) throw new StringifyFailure("UnrepresentableObject", describeUnrepresentable(value));
		detectCircular(value, ctx.seen);
		ctx.seen.add(value as object);
		try {
			return stringifyObjectLines(value as Record<string, unknown>, ctx, depth);
		} finally {
			ctx.seen.delete(value as object);
		}
	}

	// Anything left is a function or a symbol. Neither has a YAML rendering,
	// and writing its `String()` form would put a function's source text or
	// `Symbol(s)` into the document as a quoted string — fail typed instead.
	throw unrepresentable(typeof value);
}

/**
 * Stringifies a JavaScript array into YAML sequence lines (no leading indent).
 */
function stringifyArrayLines(arr: unknown[], ctx: StringifyContext, depth: number): string[] {
	if (arr.length === 0) {
		return ["[]"];
	}

	if (ctx.defaultCollectionStyle === "flow") {
		// Flow items are re-joined with spaces, so folding must not run here.
		const flowCtx: StringifyContext = { ...ctx, inFlow: true };
		const items = arr.map((item) => stringifyLines(item, flowCtx, depth + 1, false).join(" "));
		return [`[${items.join(", ")}]`];
	}

	// Block style — each item rendered relative to depth 0
	const textCtx: StringifyContext = { ...ctx, indent: COMPACT_PAD.length };
	const lines: string[] = [];
	for (const item of arr) {
		const itemLines = stringifyLines(item, typeof item === "string" ? textCtx : ctx, depth + 1);
		if (itemLines.length === 1) {
			lines.push(`- ${itemLines[0]}`);
		} else {
			// First line of a block scalar goes on the same line as `-`
			const first = itemLines[0];
			// Block scalars (`|`/`>`) and folded/multi-line string scalars (plain or
			// double-quoted, whose continuation lines already carry their indent)
			// put the first line inline after `-` and emit continuations as-is.
			if (first.startsWith("|") || first.startsWith(">") || typeof item === "string") {
				lines.push(`- ${first}`);
				for (let i = 1; i < itemLines.length; i++) {
					lines.push(itemLines[i]);
				}
			} else {
				// Nested mapping or sequence — align continuation lines with the first
				lines.push(`- ${itemLines[0]}`);
				for (let i = 1; i < itemLines.length; i++) {
					lines.push(padded(COMPACT_PAD, itemLines[i]));
				}
			}
		}
	}
	return lines;
}

/**
 * Returns true when a value is a non-empty block collection (object or array
 * with block style). Such values must never be placed inline after a key colon
 * in a block mapping — they must always start on the next line.
 */
function isBlockCollection(value: unknown, ctx: StringifyContext): boolean {
	if (ctx.defaultCollectionStyle === "flow") return false;
	if (Array.isArray(value) && value.length > 0) return true;
	if (value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0)
		return true;
	return false;
}

/**
 * Stringifies a JavaScript object into YAML mapping lines (no leading indent).
 */
function stringifyObjectLines(obj: Record<string, unknown>, ctx: StringifyContext, depth: number): string[] {
	const keys = Object.keys(obj);
	if (keys.length === 0) {
		return ["{}"];
	}

	if (ctx.sortKeys) {
		keys.sort();
	}

	// Mapping keys render plain-styled, so they take the same `quoteStyle`
	// fallback as plain values — a key like `@types/acorn` requires quoting and
	// must honor the caller's preference, not a hardcoded single quote.
	const renderPlainKey = (k: string, inFlow = false): string =>
		renderString(
			k,
			"plain",
			"",
			false,
			false,
			undefined,
			undefined,
			ctx.quoteStyle,
			undefined,
			ctx.quoteCompat,
			inFlow,
		);

	if (ctx.defaultCollectionStyle === "flow") {
		const flowCtx: StringifyContext = { ...ctx, inFlow: true };
		const pairs = keys.map((k) => {
			const keyStr = renderPlainKey(k, true);
			// Flow values are re-joined with spaces, so folding must not run here.
			const valStr = stringifyLines(obj[k], flowCtx, depth + 1, false).join(" ");
			return `${keyStr}: ${valStr}`;
		});
		return [`{${pairs.join(", ")}}`];
	}

	// Helper: render a mapping key — must be single-line for block mappings,
	// so multiline keys use double-quoted style with \n escapes
	const renderKey = (k: string): string =>
		k.includes("\n") ? renderDoubleQuoted(k, ctx.forceDefaultStyles) : renderPlainKey(k);

	// Block style
	const pad = " ".repeat(ctx.indent);
	const lines: string[] = [];
	for (const k of keys) {
		const keyStr = renderKey(k);
		const val = obj[k];
		const valLines = stringifyLines(val, ctx, depth + 1);

		// Rendered key past the implicit-key limit: spill to explicit-key form
		// (`? key` / `: value`), value in compact notation on the `:` line —
		// the shape the reference `yaml` package emits (and pnpm 11 lockfile
		// snapshot keys exercise). `indentSequences` deliberately does not
		// reach the explicit-key branch (see the node-path complex-key branch).
		if (keyStr.length > IMPLICIT_KEY_MAX_LENGTH) {
			lines.push(`? ${keyStr}`);
			if (valLines.length === 1) {
				lines.push(`: ${valLines[0]}`);
			} else if (valLines[0].startsWith("|") || valLines[0].startsWith(">") || typeof val === "string") {
				// Block scalar header or folded/multi-line string scalar:
				// continuation lines already carry their own indent.
				lines.push(`: ${valLines[0]}`);
				for (let i = 1; i < valLines.length; i++) {
					lines.push(valLines[i]);
				}
			} else {
				// Nested block collection — compact notation: first line on the
				// colon line, the rest padded two columns to align with it
				// (structural, never ctx.indent).
				lines.push(`: ${valLines[0]}`);
				for (let i = 1; i < valLines.length; i++) {
					lines.push(padded(COMPACT_PAD, valLines[i]));
				}
			}
			continue;
		}

		if (valLines.length === 1 && !isBlockCollection(val, ctx)) {
			// Scalar or empty/flow collection — safe to place inline
			lines.push(`${keyStr}: ${valLines[0]}`);
		} else {
			const first = valLines[0];
			if (first.startsWith("|") || first.startsWith(">") || typeof val === "string") {
				// Block scalar header, or a folded/multi-line string scalar (plain or
				// double-quoted, continuation lines already indented): first line on
				// the key line, continuation lines emitted as-is.
				lines.push(`${keyStr}: ${first}`);
				for (let i = 1; i < valLines.length; i++) {
					lines.push(valLines[i]);
				}
			} else if (Array.isArray(val) && val.length > 0) {
				// Block sequence as mapping value: compact notation (no extra indent)
				// by default; one indent level when `indentSequences` is set (the
				// `yaml` npm package's default presentation). Empty lines (block
				// scalar bodies) are never padded — no trailing whitespace.
				lines.push(`${keyStr}:`);
				for (const vl of valLines) {
					lines.push(ctx.indentSequences && vl !== "" ? `${pad}${vl}` : vl);
				}
			} else {
				// Nested block mapping: key on its own line, value indented
				lines.push(`${keyStr}:`);
				for (const vl of valLines) {
					lines.push(padded(pad, vl));
				}
			}
		}
	}
	return lines;
}

// ---------------------------------------------------------------------------
// Tag normalization (for canonical output)
// ---------------------------------------------------------------------------

/** Standard YAML 1.2 secondary tag prefix. */
const YAML_TAG_PREFIX = "tag:yaml.org,2002:";

/**
 * Build a tag resolution map from document directives.
 * Maps tag handles (e.g., "!!", "!e!") to their URI prefixes.
 */
function buildTagMap(directives: ReadonlyArray<RawDirective>): Map<string, string> {
	const map = new Map<string, string>();
	for (const d of directives) {
		if (d.name === "TAG" && d.parameters.length >= 2) {
			map.set(d.parameters[0], d.parameters[1]);
		}
	}
	return map;
}

/**
 * Normalize a tag for canonical output.
 *
 * - Resolves custom handles using the tag map from directives
 * - Abbreviates `tag:yaml.org,2002:XXX` URIs to `!!XXX`
 * - Simplifies verbatim `!<!XXX>` to `!XXX`
 * - Expands non-standard `!!` redefinitions to verbatim form
 */
function normalizeTag(tag: string, tagMap: Map<string, string>): string {
	// Verbatim tag: !<uri>
	if (tag.startsWith("!<") && tag.endsWith(">")) {
		const uri = tag.slice(2, -1);
		// If it's a standard YAML tag, abbreviate to !!shorthand
		if (uri.startsWith(YAML_TAG_PREFIX)) {
			return `!!${uri.slice(YAML_TAG_PREFIX.length)}`;
		}
		// Local verbatim tag !<!foo> → !foo
		if (uri.startsWith("!")) {
			return uri;
		}
		// Non-standard URI — keep verbatim
		return tag;
	}

	// Secondary handle: !!suffix
	if (tag.startsWith("!!")) {
		const customPrefix = tagMap.get("!!");
		if (customPrefix && customPrefix !== YAML_TAG_PREFIX) {
			// !! was redefined to non-standard prefix — expand to verbatim
			return `!<${customPrefix}${tag.slice(2)}>`;
		}
		// Standard !! — already canonical
		return tag;
	}

	// Named handle: !name!suffix
	const namedMatch = tag.match(/^(![\w-]*!)(.*)$/);
	if (namedMatch) {
		const handle = namedMatch[1];
		const suffix = namedMatch[2] ?? "";
		const prefix = tagMap.get(handle);
		if (prefix) {
			const uri = prefix + suffix;
			// Check if resolved URI is a standard YAML tag
			if (uri.startsWith(YAML_TAG_PREFIX)) {
				return `!!${uri.slice(YAML_TAG_PREFIX.length)}`;
			}
			// Non-standard — expand to verbatim
			return `!<${uri}>`;
		}
	}

	// Primary handle: !suffix (non-empty suffix)
	if (tag.startsWith("!") && tag.length > 1 && !tag.startsWith("!!")) {
		const prefix = tagMap.get("!");
		if (prefix) {
			const uri = prefix + tag.slice(1);
			// Check if resolved URI is a standard YAML tag
			if (uri.startsWith(YAML_TAG_PREFIX)) {
				return `!!${uri.slice(YAML_TAG_PREFIX.length)}`;
			}
			// Non-standard — expand to verbatim
			return `!<${uri}>`;
		}
	}

	// Non-specific tag (! alone) or no matching handle
	return tag;
}

/**
 * Recursively normalizes tags on all AST nodes using document directives.
 */
function normalizeNodeTags(node: YamlNode, tagMap: Map<string, string>): YamlNode {
	if (node instanceof YamlAlias) return node;
	const tag = node.tag ? { tag: normalizeTag(node.tag, tagMap) } : {};
	if (node instanceof YamlScalar) return new YamlScalar({ ...node, ...tag });
	if (node instanceof YamlMap) {
		const items = node.items.map(
			(pair) =>
				new YamlPair({
					key: normalizeNodeTags(pair.key, tagMap),
					value: pair.value ? normalizeNodeTags(pair.value, tagMap) : null,
				}),
		);
		return new YamlMap({ ...node, items, ...tag });
	}
	return new YamlSeq({ ...node, items: node.items.map((item) => normalizeNodeTags(item, tagMap)), ...tag });
}

// ---------------------------------------------------------------------------
// Comment stripping (for canonical output)
// ---------------------------------------------------------------------------

/**
 * Recursively strips all comment fields from AST nodes.
 * Used when forceDefaultStyles is true to produce canonical output.
 */
export function stripNodeComments(node: YamlNode): YamlNode {
	if (node instanceof YamlScalar) {
		return new YamlScalar({
			value: node.value,
			style: node.style,
			...(node.tag !== undefined ? { tag: node.tag } : {}),
			...(node.anchor !== undefined ? { anchor: node.anchor } : {}),
			...(node.chomp !== undefined ? { chomp: node.chomp } : {}),
			...(node.blockIndent !== undefined ? { blockIndent: node.blockIndent } : {}),
			...(node.raw !== undefined ? { raw: node.raw } : {}),
			...(node.sourceMultiline !== undefined ? { sourceMultiline: node.sourceMultiline } : {}),
			offset: node.offset,
			length: node.length,
		});
	}
	if (node instanceof YamlMap) {
		return new YamlMap({
			items: node.items.map(
				(pair) =>
					new YamlPair({
						key: stripNodeComments(pair.key),
						value: pair.value ? stripNodeComments(pair.value) : null,
					}),
			),
			style: node.style,
			...(node.tag !== undefined ? { tag: node.tag } : {}),
			...(node.anchor !== undefined ? { anchor: node.anchor } : {}),
			...(node.sourceMultiline !== undefined ? { sourceMultiline: node.sourceMultiline } : {}),
			offset: node.offset,
			length: node.length,
		});
	}
	if (node instanceof YamlSeq) {
		return new YamlSeq({
			items: node.items.map(stripNodeComments),
			style: node.style,
			...(node.tag !== undefined ? { tag: node.tag } : {}),
			...(node.anchor !== undefined ? { anchor: node.anchor } : {}),
			...(node.sourceMultiline !== undefined ? { sourceMultiline: node.sourceMultiline } : {}),
			offset: node.offset,
			length: node.length,
		});
	}
	return node;
}

// ---------------------------------------------------------------------------
// AST node stringification
// ---------------------------------------------------------------------------

/**
 * Stringifies a YAML AST node into lines (no leading indent), respecting
 * style metadata from the node.
 */
function stringifyNodeLines(node: YamlNode, ctx: StringifyContext, depth: number): string[] {
	// Depth guard, symmetric to the value-path trio: the node-path stringifier
	// (this fn plus its map/seq helpers) is mutually recursive with no natural
	// bound, so a synthetic AST nested deeper than the composer's cap would
	// overflow the stack as a RangeError defect on a public boundary
	// (YamlDocument.stringify / YamlDocument.schemaFromString encode). Parsed ASTs are
	// composer-bounded to MAX_NESTING_DEPTH and never trip this; only hand-built
	// deep trees do.
	if (depth > MAX_NESTING_DEPTH) throw new StringifyDepthExceeded();

	if (node instanceof YamlScalar) {
		return stringifyScalarNodeLines(node, ctx);
	}
	if (node instanceof YamlMap || node instanceof YamlSeq) {
		// Ancestor set, symmetric to the value path's `detectCircular`: a cycle
		// in a hand-built AST (a parsed one cannot contain one — the composer
		// expresses sharing through aliases) must pass through a collection
		// node, so re-entering an ancestor map or seq is the cycle itself. It
		// is reported as `CircularReference` on the first re-entry rather than
		// left for the depth cap to catch as `NestingDepthExceeded` hundreds of
		// levels later. The set holds ancestors only — a node repeated across
		// siblings is stringified twice, exactly as the value path treats a
		// shared sub-object.
		if (ctx.seen.has(node)) {
			throw new StringifyFailure("CircularReference", "Circular reference detected in the document AST");
		}
		ctx.seen.add(node);
		try {
			return node instanceof YamlMap
				? stringifyMapNodeLines(node, ctx, depth)
				: stringifySeqNodeLines(node, ctx, depth);
		} finally {
			ctx.seen.delete(node);
		}
	}
	if (node instanceof YamlAlias) {
		return [`*${node.name}`];
	}
	return ["null"];
}

/** True for a scalar that takes no text in its source: its properties are all there is to write. */
function isEmptyScalar(node: YamlScalar): boolean {
	return node.length === 0 && (node.value === null || node.value === undefined || node.value === "");
}

/**
 * Stringifies a YamlScalar node into lines, using the node's style metadata.
 */
function stringifyScalarNodeLines(node: YamlScalar, ctx: StringifyContext): string[] {
	// When forcing default styles, preserve the node's original style for multiline
	// strings (block-literal vs block-folded vs double-quoted) since the canonical
	// output retains scalar presentation style even in normalized form.
	const nodeStyle = node.style ?? ctx.defaultScalarStyle;
	const style: ScalarStyle = nodeStyle;
	const val = node.value;

	// Empty scalar (zero-length in source) with tag or anchor: render just tag/anchor
	const isEmpty = isEmptyScalar(node);
	const props = buildMetadataPrefix(node.tag, node.anchor);
	if (isEmpty && props !== undefined) return [props];

	let lines: string[];
	if (val === null || val === undefined) {
		// The parser's empty scalar (zero-length, no raw) renders as nothing; a
		// synthesized null carries `raw: "null"` and renders as the word, as the
		// value path writes it.
		if (isEmpty && node.raw === undefined) {
			lines = [""];
		} else {
			lines = ["null"];
		}
	} else if (typeof val === "boolean") {
		lines = [val ? "true" : "false"];
	} else if (typeof val === "number") {
		// Prefer the source representation when available so non-canonical
		// numeric formats (hex `0xFFEEBB`, trailing zeros `450.00`) survive
		// the round-trip.
		lines = [node.raw !== undefined ? node.raw : renderNumber(val)];
	} else if (typeof val === "string") {
		// When a tag is present, type-conflict quoting is unnecessary
		const rendered = renderString(
			val,
			style,
			" ".repeat(ctx.indent),
			!!node.tag,
			ctx.forceDefaultStyles,
			node.chomp,
			ctx.parentPosition,
			ctx.quoteStyle,
			node.blockIndent,
			ctx.quoteCompat,
			ctx.inFlow,
		);
		lines = rendered.split("\n");
	} else if (typeof val === "bigint") {
		// The composer resolves an integer past MAX_SAFE_INTEGER to a bigint;
		// it renders bare like any other integer (the value path does the
		// same), preferring the source form so a hex or octal literal survives.
		lines = [node.raw !== undefined ? node.raw : val.toString()];
	} else {
		// A scalar node can only have been built by hand to hold anything
		// else (a function, a symbol, an object). None of it has a YAML
		// rendering; `String(val)` would write `[object Object]` or the
		// function's source text into the document. Fail typed.
		throw unrepresentable(typeof val);
	}
	if (props !== undefined) lines[0] = `${props} ${lines[0]}`;
	return lines;
}

/** The YAML merge key. */
const MERGE_KEY = "<<";

/**
 * True when a mapping key must be emitted plain because quoting it would
 * change what the document means.
 *
 * The merge key is the only scalar in this position where the plain and
 * quoted forms resolve to different YAML types: a plain `<<` key resolves to
 * `tag:yaml.org,2002:merge` and splices the aliased mapping into its parent,
 * while `'<<'` is an ordinary string key that merges nothing. The difference
 * is silent — the document still parses and still round-trips — so re-emitting
 * a merge key quoted is a semantic rewrite of the kind the fidelity obligation
 * forbids.
 *
 * Deliberately narrow. It fires only on a plain-styled scalar carrying no tag
 * and no anchor, so an author's explicitly quoted `'<<'` (a literal string key
 * they meant) and any tagged key keep the form they were written in. A key
 * with no style at all counts as plain: an unstyled `<<` built by hand can
 * only have been meant as a merge key, and preserving that meaning outranks
 * normalizing its presentation.
 */
function isPlainMergeKey(node: YamlNode | null | undefined): boolean {
	return (
		node instanceof YamlScalar &&
		node.value === MERGE_KEY &&
		(node.style ?? "plain") === "plain" &&
		node.tag === undefined &&
		node.anchor === undefined
	);
}

/**
 * Renders a mapping key, honoring the keys that must stay plain before
 * falling back to ordinary node rendering. Both the flow and the block
 * mapping branches route through here so the two cannot disagree.
 */
function stringifyMappingKeyLines(node: YamlNode, ctx: StringifyContext, depth: number): string[] {
	if (isPlainMergeKey(node)) return [MERGE_KEY];
	return stringifyNodeLines(node, ctx, depth);
}

/**
 * Undo the capture-side escape on one stored comment line: a spaces-only
 * slice was stored with one extra trailing space so it cannot collide with
 * `""`, the embedded-blank-line encoding (see `rawCommentText`).
 */
function unescapeCommentLine(line: string): string {
	return /^ +$/.test(line) ? line.slice(0, -1) : line;
}

/**
 * Render a stored comment block, one output line per stored line. Stored
 * text is the RAW post-`#` slice (reference parity) with spaces-only lines
 * carrying one escape space: `""` is an embedded blank line; any other line
 * renders as `#` + the unescaped slice (`" "` → `#`, `"  "` → `# `).
 */
function commentBlockLines(comment: string): string[] {
	return comment.split("\n").map((l) => (l === "" ? "" : `#${unescapeCommentLine(l)}`));
}

/**
 * True when `node` renders across more than one line, so its own `comment` is
 * a terminal run rather than something that can sit on the entry's line.
 */
function rendersAcrossLines(node: YamlNode, ctx: StringifyContext): boolean {
	if (!(node instanceof YamlMap || node instanceof YamlSeq)) return false;
	if (node.items.length === 0) return false;
	const style = collectionStyle(node, ctx);
	if (style === "block" || node.sourceMultiline === true) return true;
	// A flow collection carrying INNER comments, at any depth, is emitted one
	// entry per line (`flowCollectionLines`): a `#` between the brackets would
	// swallow the closing one. The collection's OWN comment is not such a case:
	// it renders after the closing bracket, so it neither swallows anything nor
	// forces the layout, and `a: {b: 1} # t` stays on one line.
	return (
		holdsComment(node) || node.items.some((item) => (item instanceof YamlPair ? item.key : item).spaceBefore === true)
	);
}

/**
 * The comment that whatever holds `node` writes behind it. A collection that takes several lines writes its own below
 * its last entry, so there is none left for its holder: every comment is written once.
 */
function commentBehind(node: YamlNode, ctx: StringifyContext): string | undefined {
	// A collection in block style has no bracket to put one behind, and writes it below its last entry.
	if (ctx.forceDefaultStyles || isBlockWritten(node, ctx)) return undefined;
	const after = commentAfterOf(node);
	if (node.comment === undefined || rendersAcrossLines(node, ctx)) return after;
	return after === undefined ? node.comment : joinComments(node.comment, after);
}

/** The comment behind the closing bracket of a flow collection of several lines. */
function commentAfterOf(node: YamlNode): string | undefined {
	return node instanceof YamlMap || node instanceof YamlSeq ? node.commentAfter : undefined;
}

/** `comment` as it is written below `node`. A blank line in front of it would be a part of a text that keeps them. */
function commentBelow(node: YamlNode | undefined, comment: string | undefined): string | undefined {
	return endsInKeptLines(node) ? comment?.replace(/^\n+/, "") : comment;
}

/** Write a comment block below `lines`, behind `pad`. */
function pushComment(lines: string[], comment: string | undefined, pad = ""): void {
	if (comment === undefined) return;
	for (const line of commentBlockLines(comment)) lines.push(padded(pad, line));
}

/**
 * Write `comment` behind `lines[idx]`. A line has room for one, so of a comment of several lines the first goes there
 * and the others below everything written so far, behind `pad`.
 */
function appendBehind(lines: string[], idx: number, comment: string | undefined, pad = ""): void {
	if (comment === undefined) return;
	const [first, ...others] = comment.replace(/^\n+/, "").split("\n");
	lines[idx] = `${lines[idx]} #${unescapeCommentLine(first)}`;
	if (others.length > 0) pushComment(lines, others.join("\n"), pad);
}

/**
 * Write `nodeLines`, the lines of `node`, below `lines`: the first behind `opening`, the further ones behind `pad`, and
 * `behind` as the comment of the line it ends on. The further lines of a block scalar and of a quoted one hold their
 * own indentation, and a pad would be a part of the text; and the one line of a block scalar that takes a comment is
 * its header.
 */
function pushNode(
	lines: string[],
	opening: string,
	node: YamlNode,
	nodeLines: ReadonlyArray<string>,
	pad: string,
	behind: string | undefined,
): void {
	const text = textKind(node, nodeLines);
	// A collection may open with the comment of its first entry. Behind an indicator the comment belongs to the whole
	// entry, so that is where it goes: above the line of the indicator.
	const { from: start, to: end } = opening === "" ? { from: 0, to: 0 } : leadingComments(node, nodeLines);
	const above = opening.trim() === "" ? opening : "";
	for (const line of nodeLines.slice(start, end)) lines.push(padded(above, line));
	const from = lines.length;
	const written = start === end ? nodeLines : [...nodeLines.slice(0, start), ...nodeLines.slice(end)];
	for (const [i, line] of written.entries()) {
		if (i === 0) lines.push(line === "" ? opening.trimEnd() : `${opening}${line}`);
		else lines.push(text === undefined ? padded(pad, line) : line);
	}
	appendBehind(lines, text === "block" ? from : lines.length - 1, behind);
}

/**
 * Write `nodeLines` on lines of their own below `head`, all behind `pad`: `headComment` behind the head, `leading`
 * between the two, and `behind` as the comment of the node.
 */
function pushNodeBelow(
	lines: string[],
	head: string,
	headComment: string | undefined,
	leading: string | undefined,
	node: YamlNode,
	nodeLines: ReadonlyArray<string>,
	pad: string,
	behind: string | undefined,
): void {
	lines.push(head);
	// A blank line right behind the comment of the head is not read as a part of what follows.
	appendBehind(lines, lines.length - 1, headComment?.replace(/^\n*([^\n]*)\n+(?=\n|$)/, "$1"), pad);
	pushComment(lines, leading, pad);
	if (nodeLines.length === 1 && nodeLines[0] === "") pushComment(lines, behind, pad);
	else pushNode(lines, pad, node, nodeLines, pad, behind);
}

/**
 * Where the comment above the first entry of a block collection stands in `nodeLines`: from the first line, or from the
 * second one if the first holds the properties.
 */
function leadingComments(
	node: YamlNode,
	nodeLines: ReadonlyArray<string>,
): { readonly from: number; readonly to: number } {
	if (!(node instanceof YamlMap || node instanceof YamlSeq)) return { from: 0, to: 0 };
	const from = nodeLines[0] === buildMetadataPrefix(node.tag, node.anchor) ? 1 : 0;
	if (!nodeLines[from]?.startsWith("#")) return { from, to: from };
	const entry = nodeLines.findIndex((line, i) => i > from && line !== "" && !line.startsWith("#"));
	return { from, to: entry < 0 ? from : entry };
}

/** Whether `nodeLines` write `node` as a block scalar, as a quoted one, or as neither. */
function textKind(node: YamlNode, nodeLines: ReadonlyArray<string>): "block" | "quoted" | undefined {
	if (!(node instanceof YamlScalar)) return undefined;
	const first = stripScalarMetadataPrefix(nodeLines[0])[0];
	return first === "|" || first === ">" ? "block" : first === "'" || first === '"' ? "quoted" : undefined;
}

/** Whether nothing is written behind the colon of an entry with this value: no text, and no comment of its own. */
function writesNothing(value: YamlNode | null, ctx: StringifyContext, depth: number): boolean {
	if (value === null) return true;
	if (!(value instanceof YamlScalar) || value.comment !== undefined || value.commentBefore !== undefined) return false;
	return stringifyNodeLines(value, ctx, depth)[0] === "";
}

/** True for a collection with entries that is written in block style. */
function isBlockWritten(node: YamlNode, ctx: StringifyContext): node is YamlMap | YamlSeq {
	return (
		(node instanceof YamlMap || node instanceof YamlSeq) &&
		node.items.length > 0 &&
		collectionStyle(node, ctx) === "block"
	);
}

/**
 * Write the `: value` of an entry with a `?`, in compact notation where the value admits it: the first line on that of
 * the colon, and the further ones aligned with it, two columns in (structural, never `ctx.indent`). `indentSequences`
 * does not reach here: a list always aligns behind the `: `. `behindColon` stands behind the colon, and the value then
 * below it.
 */
function pushExplicitValue(
	lines: string[],
	value: YamlNode | null,
	behindColon: string | undefined,
	ctx: StringifyContext,
	depth: number,
	pad: string,
): void {
	if (value === null) {
		lines.push(":");
		appendBehind(lines, lines.length - 1, behindColon);
		return;
	}
	const valueLines = stringifyNodeLines(value, ctx, depth + 1);
	const leading = ctx.forceDefaultStyles ? undefined : value.commentBefore;
	const behind = commentBehind(value, ctx);
	const hasProps = !(value instanceof YamlAlias) && (value.tag !== undefined || value.anchor !== undefined);
	const comments = leadingComments(value, valueLines);
	const compact =
		valueLines.length === 1 ||
		textKind(value, valueLines) !== undefined ||
		(isBlockWritten(value, ctx) && !(value instanceof YamlSeq && hasProps) && comments.from === comments.to);
	// A comment above the value takes a line of its own, which no compact spelling has.
	if (compact && leading === undefined && behindColon === undefined) {
		pushNode(lines, ": ", value, valueLines, COMPACT_PAD, behind);
	} else pushNodeBelow(lines, ":", behindColon, leading, value, valueLines, pad, behind);
}

/**
 * The style a collection is written in: its own, unless the options force the
 * default. Inside a flow collection it is flow whatever the node says, since a
 * block collection cannot stand between brackets.
 */
function collectionStyle(node: YamlMap | YamlSeq, ctx: StringifyContext): CollectionStyle {
	if (ctx.inFlow) return "flow";
	return ctx.forceDefaultStyles ? ctx.defaultCollectionStyle : (node.style ?? ctx.defaultCollectionStyle);
}

/**
 * The `:` behind `key`. An alias, and an empty key of nothing but an anchor or a tag, end in a name that would take
 * the colon in, so it stands off them.
 */
function valueIndicator(key: YamlNode): string {
	const endsInName =
		key instanceof YamlAlias ||
		(key instanceof YamlScalar && isEmptyScalar(key) && (key.anchor !== undefined || key.tag !== undefined));
	return endsInName ? " :" : ":";
}

/** One entry of a flow collection: its rendered lines, and the comments and blank line that go with it. */
interface FlowEntry {
	readonly lines: ReadonlyArray<string>;
	readonly leading: string | undefined;
	readonly trailing: string | undefined;
	readonly spaceBefore: boolean;
}

/** An entry of a flow mapping: on one line, unless its key or its value takes several. */
function flowPairEntry({ key, value }: YamlPair, ctx: StringifyContext, depth: number): FlowEntry {
	const comments = !ctx.forceDefaultStyles;
	const keyLines = stringifyMappingKeyLines(key, ctx, depth);
	const lines: string[] = [];
	let head = `${keyLines[0]}${valueIndicator(key)}`;
	let headComment = commentBehind(key, ctx);
	if (keyLines.length > 1) {
		pushNode(lines, "? ", key, keyLines, COMPACT_PAD, headComment);
		head = ":";
		headComment = undefined;
	}
	const entry = { lines, leading: comments ? key.commentBefore : undefined, spaceBefore: key.spaceBefore === true };
	if (value === null) {
		lines.push(`${head} null`);
		return { ...entry, trailing: headComment };
	}
	const written = stringifyNodeLines(value, ctx, depth);
	// Nothing behind a `:` is a null, which is written out between brackets.
	const valueLines = written.length === 1 && written[0] === "" ? ["null"] : written;
	const leading = comments ? value.commentBefore : undefined;
	if (valueLines.length > 1 || leading !== undefined || headComment !== undefined) {
		pushNodeBelow(lines, head, headComment, leading, value, valueLines, " ".repeat(ctx.indent), undefined);
	} else {
		pushNode(lines, `${head} `, value, valueLines, "", undefined);
	}
	return { ...entry, trailing: commentBehind(value, ctx) };
}

/**
 * A flow collection's lines: one, unless a comment stands between its brackets,
 * at any depth, or a terminal comment run was written inside them. A `#` runs
 * to the end of its line and would swallow whatever is written behind it, so
 * such a collection takes one entry per line, and so does every collection
 * around it. A comment written behind the closing bracket does not force the
 * layout.
 *
 * A blank line between two entries has the same effect on the outermost
 * collection only: a collection inside another one keeps its single line, since
 * no text is at stake.
 */
function flowCollectionLines(
	node: YamlMap | YamlSeq,
	brackets: readonly [open: string, close: string],
	entries: ReadonlyArray<FlowEntry>,
	ctx: StringifyContext,
): string[] {
	const prefix = buildMetadataPrefix(node.tag, node.anchor);
	const open = prefix === undefined ? brackets[0] : `${prefix} ${brackets[0]}`;
	const own = !ctx.forceDefaultStyles && rendersAcrossLines(node, ctx) ? node.comment : undefined;
	const spread =
		own !== undefined ||
		entries.some(
			(entry) =>
				entry.lines.length > 1 ||
				entry.leading !== undefined ||
				entry.trailing !== undefined ||
				(entry.spaceBefore && !ctx.inFlow),
		);
	if (!spread) return [`${open}${entries.map((entry) => entry.lines[0]).join(", ")}${brackets[1]}`];
	const pad = " ".repeat(ctx.indent);
	const lines: string[] = [open];
	for (const [i, entry] of entries.entries()) {
		if (entry.spaceBefore) lines.push("");
		pushComment(lines, entry.leading, pad);
		for (const line of entry.lines) lines.push(padded(pad, line));
		if (i < entries.length - 1) lines[lines.length - 1] += ",";
		appendBehind(lines, lines.length - 1, entry.trailing, pad);
	}
	pushComment(lines, own, pad);
	lines.push(brackets[1]);
	return lines;
}

/**
 * Stringifies a YamlMap node into lines, using the node's collection style.
 */
function stringifyMapNodeLines(node: YamlMap, ctx: StringifyContext, depth: number): string[] {
	const style = collectionStyle(node, ctx);
	const { items } = node;

	if (items.length === 0) {
		let line = "{}";
		const emptyPrefix = buildMetadataPrefix(node.tag, node.anchor);
		if (emptyPrefix) line = `${emptyPrefix} ${line}`;
		return [line];
	}

	if (style === "flow") {
		const flowCtx: StringifyContext = { ...ctx, inFlow: true };
		const entries = items.map((pair) => flowPairEntry(pair, flowCtx, depth + 1));
		return flowCollectionLines(node, ["{", "}"], entries, ctx);
	}

	// Block style
	const pad = " ".repeat(ctx.indent);
	const emitComments = !ctx.forceDefaultStyles;
	const lines: string[] = [];
	let previous: YamlNode | undefined;
	for (const pair of items) {
		if (emitComments) {
			if (pair.key.spaceBefore === true && !endsInKeptLines(previous)) lines.push("");
			pushComment(lines, pair.key.commentBefore);
		}
		previous = pair.value ?? pair.key;
		const keyBehind = commentBehind(pair.key, ctx);
		// Explicit `? key\n: value` syntax is required when:
		// - Key is a YamlMap (mapping-as-key always uses `? ` so the inner
		//   pair's `:` is not confused with the outer pair's `:`)
		// - Key is a YamlSeq whose rendered form spans multiple lines (block
		//   style or multi-line flow). Single-line flow seqs (e.g. empty
		//   `[]`) can be implicit `[]: value` (M2N8/01).
		// - Key is a scalar whose value contains a newline (cannot be expressed
		//   as an implicit `key: value` line in block form)
		// - Key is written as a block scalar, whose header introduces a
		//   multi-line one. An empty string of that style is written quoted
		const keyIsScalarWithNewline =
			pair.key instanceof YamlScalar &&
			((typeof pair.key.value === "string" && pair.key.value.includes("\n")) ||
				textKind(pair.key, stringifyNodeLines(pair.key, ctx, depth + 1)) === "block");
		// A non-empty collection (YamlMap or YamlSeq) used as a key forces
		// explicit `? ` form because its block-rendered representation cannot
		// be inlined safely. Empty collections render as `[]` / `{}` on one
		// line and CAN be implicit (M2N8/01: `[]: x`).
		const keyIsNonEmptyCollection =
			(pair.key instanceof YamlMap || pair.key instanceof YamlSeq) && pair.key.items.length > 0;
		const isComplexKey = keyIsNonEmptyCollection || keyIsScalarWithNewline;
		if (isComplexKey) {
			// Behind the bracket of a flow collection of several lines, or else behind the `:`.
			const after = emitComments ? commentAfterOf(pair.key) : undefined;
			const bare = after === undefined ? pair.key : withoutField(pair.key, "commentAfter");
			const keyLines = stringifyNodeLines(bare, ctx, depth + 1);
			const onBracket = keyLines.length > 1 && !isBlockWritten(bare, ctx);
			const key = onBracket ? pair.key : bare;
			const behindColon = onBracket ? undefined : after;
			const keyBehind = commentBehind(key, ctx);
			// The further lines align with the first one behind `? `, two columns in
			// (structural, never ctx.indent, see COMPACT_PAD), but for one key. A
			// list below a line of just metadata (`&anchor` and/or `!tag`) may stand
			// at the column of the `?`, and does.
			const firstTokens = keyLines[0].split(" ").filter(Boolean);
			const firstIsMetaOnly =
				firstTokens.length > 0 && firstTokens.every((t) => t.startsWith("&") || t.startsWith("!"));
			const contPad = firstIsMetaOnly && pair.key instanceof YamlSeq ? "" : COMPACT_PAD;
			// With no value the comment of the key stands behind the colon.
			const bareColon = writesNothing(pair.value, ctx, depth + 1);
			pushNode(lines, "? ", key, keyLines, contPad, bareColon ? undefined : keyBehind);
			const ofColon = bareColon ? joinOptional(keyBehind, behindColon) : behindColon;
			pushExplicitValue(lines, pair.value, ofColon, ctx, depth, pad);
			continue;
		}

		// 5T43: in canonical mode, drop quotes from a quoted key whose content
		// is a simple identifier when the source map was a SINGLE-line flow
		// collection. The quotes were structurally needed in flow source
		// (e.g. `"key":value` cannot be `key:value` because flow tokens are
		// delimiter-tight) but in the converted block form an unquoted plain
		// key is unambiguous. Restricted to identifier-style content
		// (alphanumeric+underscore, no spaces) so multi-word quoted keys
		// like `"single line"` are kept (9BXH).
		let resolvedKeyStr: string;
		if (
			ctx.forceDefaultStyles &&
			node.style === "flow" &&
			node.sourceMultiline !== true &&
			pair.key instanceof YamlScalar &&
			(pair.key.style === "single-quoted" || pair.key.style === "double-quoted") &&
			typeof pair.key.value === "string" &&
			/^[A-Za-z_][A-Za-z0-9_]*$/.test(pair.key.value)
		) {
			resolvedKeyStr = pair.key.value;
		} else {
			resolvedKeyStr = pair.key ? stringifyMappingKeyLines(pair.key, ctx, depth + 1).join(" ") : "null";
		}
		const keyStr = resolvedKeyStr;
		// Rendered key past the implicit-key limit: spill to explicit-key form
		// (`? key` / `: value`) so strict parsers accept the output — the
		// reference `yaml` package's behaviour. The check runs on the rendered
		// key (quotes count), and only in block context (flow returned above).
		if (keyStr.length > IMPLICIT_KEY_MAX_LENGTH) {
			pushNode(lines, "? ", pair.key, [keyStr], "", pair.value === null ? undefined : keyBehind);
			pushExplicitValue(lines, pair.value, pair.value === null ? keyBehind : undefined, ctx, depth, pad);
			continue;
		}
		const head = `${keyStr}${valueIndicator(pair.key)}`;
		const valNode = pair.value;
		if (!valNode) {
			// 4ABK: when the document ROOT is a multi-line flow map AND the
			// pair has a non-empty plain key, emit `key: null` rather than
			// `key:` so the null is unambiguous in canonical (block) form.
			// Restricted to root via `ctx.parentPosition === undefined` so
			// nested flow maps (8KB6: flow inside a block-seq item) keep
			// `key:`. Single-line flow root keeps `key:` too — only
			// multi-line flow root triggers the explicit-null form.
			const isPlainKey = pair.key instanceof YamlScalar && pair.key.style === "plain";
			const keyIsNonEmpty = pair.key instanceof YamlScalar && pair.key.length > 0;
			const isRootFlowMap = ctx.parentPosition === undefined && node.style === "flow" && node.sourceMultiline === true;
			if (ctx.forceDefaultStyles && isRootFlowMap && isPlainKey && keyIsNonEmpty) {
				lines.push(`${head} null`);
			} else {
				lines.push(head);
			}
			appendBehind(lines, lines.length - 1, keyBehind);
			continue;
		}
		const valLines = stringifyNodeLines(valNode, { ...ctx, parentPosition: "block-map-value" }, depth + 1);
		const leading = emitComments ? valNode.commentBefore : undefined;
		if (isBlockWritten(valNode, ctx)) {
			// A block collection stands below its key, a mapping one level in. A list stands at the column of the key
			// (compact notation) unless `indentSequences` is set (the default presentation of the `yaml` npm package).
			// Its anchor and its tag go on the line of the key.
			const props = buildMetadataPrefix(valNode.tag, valNode.anchor);
			pushNodeBelow(
				lines,
				props === undefined ? head : `${head} ${props}`,
				keyBehind,
				leading,
				valNode,
				props === undefined ? valLines : valLines.slice(1),
				valNode instanceof YamlSeq && !ctx.indentSequences ? "" : pad,
				undefined,
			);
			continue;
		}
		const behind = commentBehind(valNode, ctx);
		const ofLines = valLines.length > 1;
		const isText = ofLines && textKind(valNode, valLines) !== undefined;
		// The comment on the line of the key goes to the one a text of several lines has for it, if that is free
		// (`key: | # c`). Any other value stands below a key with a comment, and below a comment of its own above it, so
		// that each comment keeps a line; and so does a flow collection of several lines.
		if (isText && leading === undefined && behind === undefined) {
			pushNode(lines, `${head} `, valNode, valLines, pad, keyBehind);
		} else if (keyBehind !== undefined || leading !== undefined || (ofLines && !isText)) {
			// An empty value takes no line, and a comment below its key is read at the column of the entries.
			const valuePad = valLines.length === 1 && valLines[0] === "" ? "" : pad;
			pushNodeBelow(lines, head, keyBehind, leading, valNode, valLines, valuePad, behind);
		} else {
			pushNode(lines, `${head} `, valNode, valLines, pad, behind);
		}
	}
	// The mapping's own trailing comment: own-line comment lines after the
	// last entry, at the entries' indent.
	if (emitComments) pushComment(lines, commentBelow(previous, joinOptional(node.comment, node.commentAfter)));
	// Anchor/tag on block collections: place on own line before content
	const prefix = buildMetadataPrefix(node.tag, node.anchor);
	if (prefix) {
		lines.unshift(prefix);
	}
	return lines;
}

/**
 * Builds a metadata prefix string from tag and anchor.
 * Returns the combined prefix or undefined if neither is present.
 */
function buildMetadataPrefix(tag: string | undefined, anchor: string | undefined): string | undefined {
	if (!tag && !anchor) return undefined;
	// Canonical ordering: &anchor !!tag (anchor before tag)
	const parts: string[] = [];
	if (anchor) parts.push(`&${anchor}`);
	if (tag) parts.push(tag);
	return parts.join(" ");
}

/**
 * Strips a leading run of `&anchor`/`!tag` metadata tokens (each followed by
 * whitespace) from a rendered scalar line and returns the remainder. Used to
 * detect quoted/block scalar style after the optional metadata prefix that
 * `stringifyScalarNodeLines` may prepend to the first output line.
 */
function stripScalarMetadataPrefix(line: string): string {
	let i = 0;
	while (i < line.length) {
		const ch = line[i];
		if (ch !== "&" && ch !== "!") break;
		let j = i + 1;
		while (j < line.length && line[j] !== " " && line[j] !== "\t") j++;
		// `!` is a whole tag, and `&` names nothing.
		if (j >= line.length || (ch === "&" && j === i + 1)) break;
		while (j < line.length && (line[j] === " " || line[j] === "\t")) j++;
		i = j;
	}
	return line.slice(i);
}

/**
 * Stringifies a YamlSeq node into lines, using the node's collection style.
 */
function stringifySeqNodeLines(node: YamlSeq, ctx: StringifyContext, depth: number): string[] {
	const style = collectionStyle(node, ctx);
	const items = [...node.items];

	if (items.length === 0) {
		let line = "[]";
		const emptyPrefix = buildMetadataPrefix(node.tag, node.anchor);
		if (emptyPrefix) line = `${emptyPrefix} ${line}`;
		return [line];
	}

	const emitComments = !ctx.forceDefaultStyles;
	if (style === "flow") {
		const flowCtx: StringifyContext = { ...ctx, inFlow: true };
		const entries = items.map((item): FlowEntry => {
			const lines: string[] = [];
			pushNode(lines, "", item, stringifyNodeLines(item, flowCtx, depth + 1), COMPACT_PAD, undefined);
			return {
				lines,
				leading: emitComments ? item.commentBefore : undefined,
				trailing: commentBehind(item, flowCtx),
				spaceBefore: item.spaceBefore === true,
			};
		});
		return flowCollectionLines(node, ["[", "]"], entries, ctx);
	}

	// Block style
	const lines: string[] = [];
	const itemCtx: StringifyContext = { ...ctx, parentPosition: "block-seq-item" };
	const textCtx: StringifyContext = { ...itemCtx, indent: COMPACT_PAD.length };
	let previous: YamlNode | undefined;
	for (const item of items) {
		if (emitComments) {
			if (item.spaceBefore === true && !endsInKeptLines(previous)) lines.push("");
			pushComment(lines, item.commentBefore);
		}
		previous = item;
		const itemLines = stringifyNodeLines(item, item instanceof YamlScalar ? textCtx : itemCtx, depth + 1);
		pushNode(lines, "- ", item, itemLines, COMPACT_PAD, commentBehind(item, ctx));
	}
	// The sequence's own trailing comment: own-line comment lines after the
	// last item, at the items' indent.
	if (emitComments) pushComment(lines, commentBelow(previous, joinOptional(node.comment, node.commentAfter)));
	// Anchor/tag on block sequences: place on own line before content
	const prefix = buildMetadataPrefix(node.tag, node.anchor);
	if (prefix) {
		lines.unshift(prefix);
	}
	return lines;
}

// ---------------------------------------------------------------------------
// Engine entry points
// ---------------------------------------------------------------------------

/**
 * True when the last line of `body`, written without the line break behind it, is empty. Such a line belongs to a block
 * scalar that keeps its line breaks, and without a break of its own it is no line of the string: `finalNewline` gives
 * way there.
 */
const endsInLineBreak = (body: string): boolean => body.endsWith("\n");

/**
 * Converts a JavaScript value into a YAML text string.
 *
 * Handles all primitive types, arrays, and plain objects. Special numbers
 * (`Infinity`, `-Infinity`, `NaN`) are rendered as `.inf`, `-.inf`, and
 * `.nan` respectively. Circular references throw {@link StringifyFailure}.
 */
export function stringifyValue(value: unknown, options?: StringifyOptionsInput): string {
	const ctx = createContext(options);
	const result = stringifyLines(value, ctx, 0).join("\n");
	return (options?.finalNewline ?? true) || endsInLineBreak(result) ? `${result}\n` : result;
}

/**
 * The comment that stands above the bracket of a flow collection at the root, which the first entry holds. A document
 * without its text does not tell it from a comment inside the bracket, so there the whole of it counts, if anything
 * stands above the bracket at all.
 */
function headerAbove(doc: RawYamlDocument): string | undefined {
	const { contents, headerOnEntry, hasDocumentStart } = doc;
	if (headerOnEntry !== undefined) return headerOnEntry ?? undefined;
	if (!(contents instanceof YamlMap) || hasDocumentStart || contents.offset === 0) return undefined;
	return contents.items[0]?.key.commentBefore;
}

/**
 * Converts a composed YAML document AST into a YAML text string, preserving
 * the style metadata encoded in each AST node.
 *
 * Scalar nodes use their `style` field to control rendering; collection
 * nodes use their `style` field (`"block"` or `"flow"`). Nodes without an
 * explicit style fall back to the defaults in `options`.
 */
export function stringifyDocument(doc: RawYamlDocument, options?: StringifyOptionsInput): string {
	const ctx = createContext(options);
	const finalNewline = options?.finalNewline ?? true;

	// Strip comments and normalize tags when producing canonical output
	let contents = doc.contents;
	const docCommentRaw = ctx.forceDefaultStyles ? undefined : doc.commentBefore;
	// Multi-line document comments render one `# ` line per stored line.
	const docComment = docCommentRaw !== undefined ? commentBlockLines(docCommentRaw).join("\n") : undefined;
	if (ctx.forceDefaultStyles && contents) {
		contents = stripNodeComments(contents);
		const tagMap = buildTagMap(doc.directives);
		contents = normalizeNodeTags(contents, tagMap);
	}
	if (ctx.sortKeys && contents !== null) contents = sortedByKey(contents, headerAbove(doc));

	if (contents === null) {
		if (ctx.forceDefaultStyles) {
			// Empty document in canonical mode: emit --- for doc-start markers.
			// Bare ... (no doc-start, no content) produces empty output.
			if (doc.hasDocumentStart) {
				const docEnd = doc.hasDocumentEnd ? "...\n" : "";
				return `---\n${docEnd}`;
			}
			return "";
		}
		// An empty document still renders its framing and document comments —
		// `---\n...\n# tail\n` must keep its markers and trailing block. Only
		// a fully bare empty document falls back to the `null` body.
		if (
			docComment !== undefined ||
			doc.comment !== undefined ||
			doc.hasDocumentStart === true ||
			doc.hasDocumentEnd === true
		) {
			const parts: string[] = [];
			if (docComment !== undefined) parts.push(`${docComment}\n`);
			if (doc.hasDocumentStart) parts.push("---\n");
			if (doc.hasDocumentEnd) parts.push("...\n");
			if (doc.comment !== undefined) parts.push(`${commentBlockLines(doc.comment).join("\n")}\n`);
			const out = parts.join("");
			return finalNewline ? out : out.replace(/\n$/, "");
		}
		return finalNewline ? "null\n" : "null";
	}

	const rootLines: string[] = [];
	const contentLines = stringifyNodeLines(contents, ctx, 0);
	const behind = commentBehind(contents, ctx);
	// A comment behind a scalar at the root is the document's, but for the one in the header of a block scalar. If that
	// is written quoted, the comment goes where the document's stands.
	const isRequoted =
		contents instanceof YamlScalar &&
		(contents.style === "block-literal" || contents.style === "block-folded") &&
		textKind(contents, contentLines) !== "block";
	pushNode(rootLines, "", contents, contentLines, "", isRequoted ? undefined : behind);
	if (isRequoted) pushComment(rootLines, behind);
	const rendered = rootLines.join("\n");

	// In canonical mode, an explicit `...` end marker is required when:
	// - The final emitted scalar uses keep-chomp (`|+` or `>+`) — without it
	//   the reader cannot tell where the open-ended block scalar ends.
	// - The root is an anchored plain scalar with explicit `---` — `...`
	//   binds the anchor to a definite node identity so trailing content
	//   isn't absorbed into the scalar value.
	const needsTerminatorForKeepChomp = ctx.forceDefaultStyles && endsWithKeepChomp(rendered);
	const needsTerminatorForAnchoredPlainScalar =
		ctx.forceDefaultStyles &&
		doc.hasDocumentStart &&
		contents instanceof YamlScalar &&
		contents.style === "plain" &&
		contents.anchor !== undefined &&
		!contents.tag;
	// XLQ9: a multi-line plain scalar root whose folded value contains
	// a `%`-introduced directive-like substring (e.g. "scalar %YAML 1.2")
	// needs `...` so a follow-on parser cannot re-interpret the trailing
	// `%XXX` as a directive in some other YAML stream context. libyaml's
	// canonical emitter is conservative here. Other multi-line plain
	// roots (3MYT, EX5H, EXG3) without a `%` continuation render
	// without `...`.
	const looksLikeDirectiveContinuation =
		contents instanceof YamlScalar && typeof contents.value === "string" && / %[A-Z]/.test(contents.value);
	const needsTerminatorForMultilinePlainScalar =
		ctx.forceDefaultStyles &&
		doc.hasDocumentStart &&
		contents instanceof YamlScalar &&
		contents.style === "plain" &&
		contents.sourceMultiline === true &&
		looksLikeDirectiveContinuation;
	// K54U: `---<TAB>scalar` source needs `...` terminator. libyaml's
	// canonical emitter is conservative when a tab follows `---` —
	// downstream tooling that re-tokenises might mis-handle the tab,
	// so the explicit document-end marker keeps things unambiguous.
	const needsTerminatorForDocStartTab = ctx.forceDefaultStyles && doc.hasDocumentStartTab === true;
	const docEndMarker =
		doc.hasDocumentEnd ||
		needsTerminatorForKeepChomp ||
		needsTerminatorForAnchoredPlainScalar ||
		needsTerminatorForMultilinePlainScalar ||
		needsTerminatorForDocStartTab
			? "...\n"
			: "";
	// The document's TRAILING comment block renders after the content (and
	// after the `...` marker when present); canonical mode stays comment-free.
	const docCommentAfter =
		ctx.forceDefaultStyles || doc.comment === undefined
			? undefined
			: // The marker sets the comment apart already, and a blank line between the two is not read back.
				commentBlockLines(
					docEndMarker === "" ? (commentBelow(contents, doc.comment) ?? "") : doc.comment.replace(/^\n+/, ""),
				).join("\n");
	const docEndFull = docCommentAfter !== undefined ? `${docEndMarker}${docCommentAfter}\n` : docEndMarker;
	// `finalNewline` governs the very end of the OUTPUT, not internal
	// separators: when a `...` marker or trailing comment block follows the
	// body, the body keeps its newline (gluing the marker onto the last
	// content line would change the document's meaning — `a: 1...`) and the
	// option trims the trailing newline of the marker/comment block instead.
	const body = finalNewline || docEndFull !== "" || endsInLineBreak(rendered) ? `${rendered}\n` : rendered;
	const docEnd = finalNewline || docEndFull === "" ? docEndFull : docEndFull.replace(/\n$/, "");

	// A header comment sitting AFTER the `---` marker leads the ROOT NODE, and
	// the root is the one position with no parent to emit a node's leading
	// block for it — the same missing-slot shape as the root block-scalar
	// header. Emit it on the marker's far side.
	// Not gated on the marker: a marker-LESS header over a scalar or empty
	// collection root is stored the same way (a non-empty collection takes it
	// on its first entry instead), and gating dropped it entirely.
	const rootLeading =
		!ctx.forceDefaultStyles && contents !== null && contents.commentBefore !== undefined
			? `${commentBlockLines(contents.commentBefore).join("\n")}\n`
			: "";

	if (doc.hasDocumentStart) {
		const isScalar = contents instanceof YamlScalar;
		const rootProps = contents instanceof YamlAlias ? undefined : buildMetadataPrefix(contents.tag, contents.anchor);

		if (rootProps !== undefined) {
			// The properties stand on the line of the marker. The body starts with them: a scalar goes on behind them, a
			// collection and whatever has a comment above it on the next line. An empty root has no more than its line end.
			const rest = body.slice(rootProps.length);
			const below = !isScalar || rootLeading !== "";
			const metaBody = below ? `\n${rootLeading}${rest.replace(/^[ \n]/, "")}` : rest;
			return docComment
				? `${docComment}\n--- ${rootProps}${metaBody}${docEnd}`
				: `--- ${rootProps}${metaBody}${docEnd}`;
		}

		// No tag/anchor — inline scalars after ---
		if (isScalar && rootLeading === "") {
			return docComment ? `${docComment}\n--- ${body}${docEnd}` : `--- ${body}${docEnd}`;
		}
		const afterMarker = `---\n${rootLeading}${body}${docEnd}`;
		return docComment ? `${docComment}\n${afterMarker}` : afterMarker;
	}
	const plain = `${rootLeading}${body}${docEnd}`;
	return docComment ? `${docComment}\n${plain}` : plain;
}
