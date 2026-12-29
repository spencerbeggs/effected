// JSONC scanner (lexer): converts a JSONC string into a stream of tokens.
//
// Private implementation, zero dependencies. The scanner is internal — there
// is no public tokenizer surface.
// Reference: Microsoft's jsonc-parser scanner design (MIT).
//
// Line/character tracking is intentionally dropped here: `toDetails` in
// `internal/parseErrorDetail.ts` derives `line`/`character` from a token
// `offset` against the source text when it materializes a
// `Jsonc.ParseErrorDetail`, so the scanner only needs to track offsets.

/** Token kinds produced by the scanner. Internal — not a public vocabulary. */
export type SyntaxKind =
	| "OpenBrace"
	| "CloseBrace"
	| "OpenBracket"
	| "CloseBracket"
	| "Comma"
	| "Colon"
	| "Null"
	| "True"
	| "False"
	| "String"
	| "Number"
	| "LineComment"
	| "BlockComment"
	| "LineBreak"
	| "Trivia"
	| "Unknown"
	| "EOF";

/** Scanner-level lexical error codes. Internal — mapped to parse codes by the parser. */
export type ScanError =
	| "None"
	| "UnexpectedEndOfComment"
	| "UnexpectedEndOfString"
	| "UnexpectedEndOfNumber"
	| "InvalidUnicode"
	| "InvalidEscapeCharacter"
	| "InvalidCharacter"
	| "InvalidSymbol";

/** Stateful cursor over JSONC text that produces tokens on demand. */
export interface Scanner {
	/** Advance the cursor to the next token and return its {@link SyntaxKind}. */
	scan(): SyntaxKind;
	/** Return the current token's {@link SyntaxKind} without advancing. */
	getToken(): SyntaxKind;
	/** Return the string value of the current token. */
	getTokenValue(): string;
	/** Return the zero-based character offset where the current token begins. */
	getTokenOffset(): number;
	/** Return the character length of the current token. */
	getTokenLength(): number;
	/** Return the {@link ScanError} for the current token, or `"None"`. */
	getTokenError(): ScanError;
}

/** The space and the tab: with the two line ends, all the white space JSON allows between tokens. */
const isWhitespace = (ch: number): boolean => ch === 0x20 || ch === 0x09;

/**
 * Characters that look like white space or a line end and are neither in JSON:
 * vertical tab, form feed, no-break space, U+2028, U+2029 and the byte order
 * mark. Between tokens they scan as `Trivia` with an `InvalidCharacter` error:
 * refused by every reader, and still skipped over, so that navigation of a
 * refused text finds the value and not the character in front of it.
 */
const isRefusedSpace = (ch: number): boolean =>
	ch === 0x0b || ch === 0x0c || ch === 0xa0 || ch === 0x2028 || ch === 0x2029 || ch === 0xfeff;

/**
 * The scanner's and formatter's rule for what ends a `//` comment: `\n`, `\r`,
 * U+2028 and U+2029. The last two are refused where they then stand, between
 * tokens. Inside a string JSON allows them as ordinary characters, so
 * `scanString` has a rule of its own.
 */
export const isLineBreak = (ch: number): boolean => ch === 0x0a || ch === 0x0d || ch === 0x2028 || ch === 0x2029;

const isDigit = (ch: number): boolean => ch >= 0x30 && ch <= 0x39;

/**
 * Create a stateful {@link Scanner} for the given JSONC string.
 *
 * @param text - JSONC string to tokenize.
 * @param ignoreTrivia - When `true`, whitespace, line-break and comment tokens
 *   are skipped so only structural tokens are returned.
 */
export const createScanner = (text: string, ignoreTrivia = false): Scanner => {
	const len = text.length;
	let pos = 0;
	let tokenOffset = 0;
	let token: SyntaxKind = "Unknown";
	let tokenValue = "";
	let tokenError: ScanError = "None";

	const scanHexDigits = (count: number): number => {
		let value = 0;
		for (let i = 0; i < count; i++) {
			if (pos >= len) return -1;
			const ch = text.charCodeAt(pos);
			if (ch >= 0x30 && ch <= 0x39) {
				value = value * 16 + (ch - 0x30);
			} else if (ch >= 0x41 && ch <= 0x46) {
				value = value * 16 + (ch - 0x41 + 10);
			} else if (ch >= 0x61 && ch <= 0x66) {
				value = value * 16 + (ch - 0x61 + 10);
			} else {
				return -1;
			}
			pos++;
		}
		return value;
	};

	const scanString = (): string => {
		const chunks: Array<string> = [];
		const finish = (end: number): string => {
			const tail = text.substring(start, end);
			if (chunks.length === 0) {
				return tail;
			}
			if (tail.length > 0) {
				chunks.push(tail);
			}
			const value = chunks.join("");
			return value;
		};
		pos++; // skip opening quote
		let start = pos;
		while (pos < len) {
			const ch = text.charCodeAt(pos);
			if (ch === 0x22) {
				// closing quote
				const value = finish(pos);
				pos++;
				return value;
			}
			if (ch === 0x5c) {
				// backslash
				if (start < pos) {
					chunks.push(text.substring(start, pos));
				}
				pos++;
				if (pos >= len) {
					tokenError = "UnexpectedEndOfString";
					start = pos;
					const value = finish(pos);
					return value;
				}
				const escaped = text.charCodeAt(pos);
				pos++;
				switch (escaped) {
					case 0x22: // "
						chunks.push('"');
						break;
					case 0x5c: // \
						chunks.push("\\");
						break;
					case 0x2f: // /
						chunks.push("/");
						break;
					case 0x62: // b
						chunks.push("\b");
						break;
					case 0x66: // f
						chunks.push("\f");
						break;
					case 0x6e: // n
						chunks.push("\n");
						break;
					case 0x72: // r
						chunks.push("\r");
						break;
					case 0x74: // t
						chunks.push("\t");
						break;
					case 0x75: {
						// u
						const value = scanHexDigits(4);
						if (value >= 0) {
							chunks.push(String.fromCharCode(value));
						} else {
							tokenError = "InvalidUnicode";
						}
						break;
					}
					default:
						tokenError = "InvalidEscapeCharacter";
						break;
				}
				start = pos;
			} else if (ch === 0x0a || ch === 0x0d) {
				// Not `isLineBreak`: U+2028 and U+2029 are string content.
				tokenError = "UnexpectedEndOfString";
				return finish(pos);
			} else if (ch <= 0x1f) {
				// Unescaped C0 control characters are invalid inside strings (JSON
				// grammar); keep scanning so the token stays intact for recovery.
				tokenError = "InvalidCharacter";
				pos++;
			} else {
				pos++;
			}
		}
		tokenError = "UnexpectedEndOfString";
		return finish(pos);
	};

	const scanNumber = (): string => {
		const start = pos;
		if (text.charCodeAt(pos) === 0x2d) {
			// minus
			pos++;
		}
		// Integer part
		if (text.charCodeAt(pos) === 0x30) {
			pos++;
		} else {
			if (!isDigit(text.charCodeAt(pos))) {
				tokenError = "UnexpectedEndOfNumber";
				return text.substring(start, pos);
			}
			pos++;
			while (pos < len && isDigit(text.charCodeAt(pos))) {
				pos++;
			}
		}
		// Fractional part
		if (pos < len && text.charCodeAt(pos) === 0x2e) {
			pos++;
			if (!isDigit(text.charCodeAt(pos))) {
				tokenError = "UnexpectedEndOfNumber";
				return text.substring(start, pos);
			}
			pos++;
			while (pos < len && isDigit(text.charCodeAt(pos))) {
				pos++;
			}
		}
		// Exponent part
		if (pos < len && (text.charCodeAt(pos) === 0x45 || text.charCodeAt(pos) === 0x65)) {
			pos++;
			if (pos < len && (text.charCodeAt(pos) === 0x2b || text.charCodeAt(pos) === 0x2d)) {
				pos++;
			}
			if (!isDigit(text.charCodeAt(pos))) {
				tokenError = "UnexpectedEndOfNumber";
				return text.substring(start, pos);
			}
			pos++;
			while (pos < len && isDigit(text.charCodeAt(pos))) {
				pos++;
			}
		}
		return text.substring(start, pos);
	};

	// Single-token scan. Trivia skipping happens in the iterative wrapper below —
	// recursing here per skipped token overflows the stack on comment/blank-line
	// heavy documents.
	const scanCore = (): SyntaxKind => {
		tokenValue = "";
		tokenError = "None";

		if (pos >= len) {
			tokenOffset = len;
			token = "EOF";
			return token;
		}

		let ch = text.charCodeAt(pos);

		// Whitespace
		if (isWhitespace(ch)) {
			tokenOffset = pos;
			do {
				pos++;
				ch = pos < len ? text.charCodeAt(pos) : 0;
			} while (isWhitespace(ch));
			tokenValue = text.substring(tokenOffset, pos);
			token = "Trivia";
			return token;
		}

		// Line breaks
		if (ch === 0x0a || ch === 0x0d) {
			tokenOffset = pos;
			pos++;
			if (ch === 0x0d && pos < len && text.charCodeAt(pos) === 0x0a) {
				pos++; // \r\n
			}
			tokenValue = text.substring(tokenOffset, pos);
			token = "LineBreak";
			return token;
		}

		tokenOffset = pos;

		switch (ch) {
			case 0x7b: // {
				pos++;
				tokenValue = "{";
				token = "OpenBrace";
				return token;
			case 0x7d: // }
				pos++;
				tokenValue = "}";
				token = "CloseBrace";
				return token;
			case 0x5b: // [
				pos++;
				tokenValue = "[";
				token = "OpenBracket";
				return token;
			case 0x5d: // ]
				pos++;
				tokenValue = "]";
				token = "CloseBracket";
				return token;
			case 0x3a: // :
				pos++;
				tokenValue = ":";
				token = "Colon";
				return token;
			case 0x2c: // ,
				pos++;
				tokenValue = ",";
				token = "Comma";
				return token;
			case 0x22: // "
				tokenValue = scanString();
				token = "String";
				return token;
			case 0x2f: {
				// /
				const nextCh = pos + 1 < len ? text.charCodeAt(pos + 1) : 0;
				if (nextCh === 0x2f) {
					// line comment
					pos += 2;
					while (pos < len && !isLineBreak(text.charCodeAt(pos))) {
						pos++;
					}
					tokenValue = text.substring(tokenOffset, pos);
					token = "LineComment";
					return token;
				}
				if (nextCh === 0x2a) {
					// block comment
					pos += 2;
					const safeLen = len - 1;
					let commentClosed = false;
					while (pos < safeLen) {
						const cch = text.charCodeAt(pos);
						if (isLineBreak(cch)) {
							if (cch === 0x0d && pos + 1 < len && text.charCodeAt(pos + 1) === 0x0a) {
								pos++;
							}
							pos++;
						} else if (cch === 0x2a && text.charCodeAt(pos + 1) === 0x2f) {
							pos += 2;
							commentClosed = true;
							break;
						} else {
							pos++;
						}
					}
					if (!commentClosed) {
						pos = len;
						tokenError = "UnexpectedEndOfComment";
					}
					tokenValue = text.substring(tokenOffset, pos);
					token = "BlockComment";
					return token;
				}
				// single slash is unknown
				pos++;
				tokenValue = text.substring(tokenOffset, pos);
				token = "Unknown";
				tokenError = "InvalidCharacter";
				return token;
			}
			case 0x2d: // -
				if (pos + 1 < len && isDigit(text.charCodeAt(pos + 1))) {
					tokenValue = scanNumber();
					token = "Number";
					return token;
				}
				pos++;
				tokenValue = "-";
				token = "Unknown";
				tokenError = "InvalidSymbol";
				return token;
			default:
				// numbers
				if (isDigit(ch)) {
					tokenValue = scanNumber();
					token = "Number";
					return token;
				}
				// keywords and unknown
				if (ch >= 0x61 && ch <= 0x7a) {
					// a-z
					const start = pos;
					pos++;
					while (pos < len) {
						const kch = text.charCodeAt(pos);
						if (kch >= 0x61 && kch <= 0x7a) {
							pos++;
						} else {
							break;
						}
					}
					tokenValue = text.substring(start, pos);
					switch (tokenValue) {
						case "true":
							token = "True";
							return token;
						case "false":
							token = "False";
							return token;
						case "null":
							token = "Null";
							return token;
						default:
							token = "Unknown";
							tokenError = "InvalidSymbol";
							return token;
					}
				}
				if (isRefusedSpace(ch)) {
					if (ch === 0xfeff && pos === 0) {
						// One leading byte order mark is allowed; a second is refused.
						pos++;
					} else {
						do {
							pos++;
						} while (pos < len && isRefusedSpace(text.charCodeAt(pos)));
						tokenError = "InvalidCharacter";
					}
					tokenValue = text.substring(tokenOffset, pos);
					token = "Trivia";
					return token;
				}
				pos++;
				tokenValue = text.substring(tokenOffset, pos);
				token = "Unknown";
				tokenError = "InvalidCharacter";
				return token;
		}
	};

	const scan = (): SyntaxKind => {
		let t = scanCore();
		while (ignoreTrivia && (t === "Trivia" || t === "LineBreak" || t === "LineComment" || t === "BlockComment")) {
			t = scanCore();
		}
		return t;
	};

	return {
		scan,
		getToken: () => token,
		getTokenValue: () => tokenValue,
		getTokenOffset: () => tokenOffset,
		getTokenLength: () => pos - tokenOffset,
		getTokenError: () => tokenError,
	};
};
