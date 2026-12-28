// A pure parse of a commit message: git's own cleanup, a conventional-commit
// header, a body, and the trailer block git's interpret-trailers reads.
//
// Every rule here is git's or the Conventional Commits 1.0.0 specification's,
// read from their documentation and git's source (sequencer.c, trailer.c,
// strbuf.c, wt-status.c); the vendored repositories do not include git:
//
//   - Cleanup is `git commit`'s default for an edited message, `strip`
//     (strbuf_stripspace with a comment prefix), after the verbose diff is cut
//     at the scissors line (wt_status_truncate_message_at_cut_line): a line
//     that is exactly `<prefix> ------------------------ >8 ------------------------`
//     ends the message. Then a line that begins with the comment prefix is
//     dropped, trailing whitespace (space, tab, CR: git's isspace) is removed
//     from every line, leading and trailing blank lines are removed and a run
//     of blank lines becomes one.
//   - A CRLF line break is read as one break. git splits at LF alone and its
//     trailing-whitespace pass then drops the CR, so the cleaned lines agree;
//     the one difference is the scissors line, which git matches only when it
//     ends in a bare LF and this parse also matches before a CRLF or at the
//     end of the text.
//   - The trailer block is git's find_trailer_block_start: the last paragraph
//     after the title paragraph, when every line in it is a trailer or a
//     continuation, or when at least a quarter of its lines are and one of
//     them opens with a prefix git writes itself (`Signed-off-by: `,
//     `(cherry picked from commit `). A trailer is `Token<sep>value`: a token of
//     letters, digits and `-`, optional spaces, then a separator. The
//     separators are `:` and `#`, as `trailer.separators=":#"` sets them, so the
//     specification's `Refs #123` reads as a trailer. A line that opens with
//     whitespace continues the trailer above it. `BREAKING CHANGE` is the one
//     token with a space in it, as the specification allows.
//   - As git 2.56 does (find_separator), a line is no trailer when its first
//     separator is the `:` of `://` and no space or tab comes before it, so a
//     bare URL such as `https://example.com` stays prose.

import * as Schema from "effect/Schema";

/** git's isspace: space, tab, LF and CR. Not `\v` or `\f`. */
const isGitSpace = (char: string | undefined): boolean =>
	char === " " || char === "\t" || char === "\n" || char === "\r";

const ltrim = (text: string): string => {
	let start = 0;
	while (start < text.length && isGitSpace(text[start])) start++;
	return start === 0 ? text : text.slice(start);
};

const rtrim = (text: string): string => {
	let end = text.length;
	while (end > 0 && isGitSpace(text[end - 1])) end--;
	return end === text.length ? text : text.slice(0, end);
};

const SCISSORS = " ------------------------ >8 ------------------------";

/** The prefixes git writes itself, which let a trailer block hold other lines (trailer.c git_generated_prefixes). */
const GIT_GENERATED_PREFIXES: ReadonlyArray<string> = ["Signed-off-by: ", "(cherry picked from commit "];

/** The one token with a space in it. */
const BREAKING_CHANGE = "BREAKING CHANGE";

const BREAKING_TOKENS: ReadonlyArray<string> = [BREAKING_CHANGE, "BREAKING-CHANGE"];

const isTokenChar = (code: number): boolean =>
	(code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 45;

const isWordChar = (code: number): boolean =>
	(code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122) || code === 95;

/**
 * Where a trailer line's separator sits, or -1: git's find_separator over the separators `:` and `#`, plus the
 * specification's `BREAKING CHANGE` token, whose space git's grammar refuses. `BREAKING-CHANGE` is a token to git too,
 * so git's rules read it.
 */
const findSeparator = (line: string): number => {
	if (line.startsWith(BREAKING_CHANGE)) {
		let at = BREAKING_CHANGE.length;
		while (line[at] === " " || line[at] === "\t") at++;
		if (line[at] === ":" || line[at] === "#") return at;
	}
	let whitespace = false;
	for (let at = 0; at < line.length; at++) {
		const char = line[at];
		// git's guard against reading a URL as a trailer.
		if (char === ":" || char === "#") return !whitespace && line.startsWith("://", at) ? -1 : at;
		if (!whitespace && isTokenChar(line.charCodeAt(at))) continue;
		if (at !== 0 && (char === " " || char === "\t")) {
			whitespace = true;
			continue;
		}
		break;
	}
	return -1;
};

/** Whether a cleaned line opens a trailer: a separator past the first character, and no leading whitespace. */
const separatorOf = (line: string): number => {
	if (line === "" || isGitSpace(line[0])) return -1;
	const at = findSeparator(line);
	return at >= 1 ? at : -1;
};

/**
 * Options for {@link CommitMessage.parse}.
 *
 * @public
 */
export interface CommitMessageParseOptions {
	/**
	 * The comment prefix, git's `core.commentChar` (`core.commentString`): a line that begins with it is dropped, and
	 * the scissors line is this prefix followed by ` ------------------------ >8 ------------------------`. `"#"` by
	 * default. An empty string turns comment stripping and the scissors cut off, as `--cleanup=whitespace` does.
	 */
	readonly commentPrefix?: string;
}

/**
 * One line of a cleaned commit message, with the 1-based number of the line it was in the raw text.
 *
 * @public
 */
export class CommitLine extends Schema.Class<CommitLine>("CommitLine")({
	/** The 1-based line number in the raw text, before comments and blank lines were removed. */
	line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
	/** The line's text after cleanup: no line break, no trailing whitespace. A blank line is `""`. */
	text: Schema.String,
}) {}

/**
 * The first line of a cleaned commit message, read as a Conventional Commits header when it is one.
 *
 * @remarks
 * The grammar is the one `@commitlint/config-conventional`'s parser reads: a type of letters, digits and `_`, an
 * optional `(scope)`, an optional `!`, then `: ` and the subject. A header that does not match still parses: `type`,
 * `scope` and `subject` are absent and `breaking` is `false`, so a rule can report it instead of the parse failing.
 * An empty type with a scope, `(scope): subject`, parses with no `type`, as commitlint's grammar reads it. The scope
 * runs to the first `)`.
 *
 * @public
 */
export class CommitHeader extends Schema.Class<CommitHeader>("CommitHeader")({
	/** The header line as cleaned. `""` for an empty message. */
	text: Schema.String,
	/** The 1-based line number of the header in the raw text. */
	line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
	/** The conventional type, such as `feat`. Absent when the header is not conventional or the type is empty. */
	type: Schema.optionalKey(Schema.String),
	/** The text between the parentheses, as written (`""` for `feat(): x`). Absent when there are none. */
	scope: Schema.optionalKey(Schema.String),
	/** Whether the header carries the `!` breaking-change marker. */
	breaking: Schema.Boolean,
	/** The text after `: `. Absent when the header is not conventional. */
	subject: Schema.optionalKey(Schema.String),
}) {
	/** Whether the header is a conventional one with a type: `type`, and `subject`, are both present. */
	get isConventional(): boolean {
		return this.type !== undefined && this.subject !== undefined;
	}
}

/**
 * The body of a cleaned commit message: the lines between the header and the footers, without the blank lines
 * around them.
 *
 * @public
 */
export class CommitBody extends Schema.Class<CommitBody>("CommitBody")({
	/** The body text, its lines joined with `\n`. */
	text: Schema.String,
	/** The 1-based raw line number of the body's first line. */
	line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
	/** The 1-based raw line number of the body's last line. */
	endLine: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
}) {}

/**
 * One footer of a commit message: a git trailer, `Token: value` or `Token #value`, with its continuation lines.
 *
 * @remarks
 * `value` is unfolded as `git interpret-trailers --unfold` does: each continuation line is trimmed and joined to
 * the line above with one space. Trimming removes only what git counts as white space (space, tab, LF and CR), so a
 * vertical tab, a form feed or a no-break space stays in the value.
 *
 * @public
 */
export class CommitFooter extends Schema.Class<CommitFooter>("CommitFooter")({
	/** The token as written, such as `Signed-off-by` or `BREAKING CHANGE`, without the space before the separator. */
	token: Schema.String,
	/** The separator: `:`, or `#` for the `Refs #123` form. */
	separator: Schema.Literals([":", "#"]),
	/** The value after the separator, trimmed and unfolded. For `Refs #123` it is `123`. */
	value: Schema.String,
	/** The 1-based raw line number of the footer's first line. */
	line: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
	/** The 1-based raw line number of its last continuation line, or `line` when it has none. */
	endLine: Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
}) {
	/** Whether the token names a breaking change: `BREAKING CHANGE` or `BREAKING-CHANGE`, uppercase as specified. */
	get isBreakingChange(): boolean {
		return BREAKING_TOKENS.includes(this.token);
	}
}

/** Cleans `text` the way `git commit` does by default, keeping each kept line's raw line number. */
const cleanup = (text: string, commentPrefix: string): Array<CommitLine> => {
	const scissors = commentPrefix === "" ? undefined : commentPrefix + SCISSORS;
	const raw = text.split("\n");
	if (raw.length > 1 && raw[raw.length - 1] === "") raw.pop();
	const kept: Array<CommitLine> = [];
	// The raw number of the first blank line of the current run, once a line has been kept; git keeps that one.
	let blankRun: number | undefined;
	for (let index = 0; index < raw.length; index++) {
		let line = raw[index] ?? "";
		if (line.endsWith("\r")) line = line.slice(0, -1);
		if (scissors !== undefined) {
			if (line === scissors) break;
			if (line.startsWith(commentPrefix)) continue;
		}
		const trimmed = rtrim(line);
		if (trimmed === "") {
			if (blankRun === undefined && kept.length > 0) blankRun = index + 1;
			continue;
		}
		if (blankRun !== undefined) {
			kept.push(CommitLine.make({ line: blankRun, text: "" }));
			blankRun = undefined;
		}
		kept.push(CommitLine.make({ line: index + 1, text: trimmed }));
	}
	return kept;
};

const parseHeader = (text: string, line: number): CommitHeader => {
	let at = 0;
	while (at < text.length && isWordChar(text.charCodeAt(at))) at++;
	const type = text.slice(0, at);
	let scope: string | undefined;
	if (text[at] === "(") {
		const close = text.indexOf(")", at + 1);
		if (close === -1) return CommitHeader.make({ text, line, breaking: false });
		scope = text.slice(at + 1, close);
		at = close + 1;
	}
	let breaking = false;
	if (text[at] === "!") {
		breaking = true;
		at++;
	}
	if (text[at] !== ":" || text[at + 1] !== " " || (type === "" && scope === undefined)) {
		return CommitHeader.make({ text, line, breaking: false });
	}
	return CommitHeader.make({
		text,
		line,
		...(type === "" ? {} : { type }),
		...(scope === undefined ? {} : { scope }),
		breaking,
		subject: text.slice(at + 2),
	});
};

/** git's find_trailer_block_start over the cleaned lines: the index of the block's first line, or -1. */
const trailerBlockStart = (lines: ReadonlyArray<CommitLine>): number => {
	const titleEnd = lines.findIndex((line) => line.text === "");
	if (titleEnd === -1) return -1;
	let trailers = 0;
	let others = 0;
	let continuations = 0;
	let recognized = false;
	for (let index = lines.length - 1; index >= titleEnd; index--) {
		const text = lines[index]?.text ?? "";
		if (text === "") {
			others += continuations;
			if (recognized && trailers * 3 >= others) return index + 1;
			if (trailers > 0 && others === 0) return index + 1;
			return -1;
		}
		if (GIT_GENERATED_PREFIXES.some((prefix) => text.startsWith(prefix))) {
			trailers++;
			continuations = 0;
			recognized = true;
		} else if (separatorOf(text) !== -1) {
			trailers++;
			continuations = 0;
		} else if (isGitSpace(text[0])) {
			continuations++;
		} else {
			others += 1 + continuations;
			continuations = 0;
		}
	}
	return -1;
};

interface FooterDraft {
	readonly token: string;
	readonly separator: ":" | "#";
	readonly parts: Array<string>;
	readonly line: number;
	/** The index of its first line in the cleaned lines. */
	readonly index: number;
	endLine: number;
}

const readFooters = (lines: ReadonlyArray<CommitLine>, start: number): Array<FooterDraft> => {
	const footers: Array<FooterDraft> = [];
	let current: FooterDraft | undefined;
	for (let index = start; index < lines.length; index++) {
		const entry = lines[index];
		if (entry === undefined) continue;
		const at = separatorOf(entry.text);
		if (at !== -1) {
			current = {
				token: rtrim(entry.text.slice(0, at)),
				separator: entry.text[at] === "#" ? "#" : ":",
				// A cleaned line has no white space at its end, so only the start is left to trim.
				parts: [ltrim(entry.text.slice(at + 1))],
				line: entry.line,
				index,
				endLine: entry.line,
			};
			footers.push(current);
		} else if (current !== undefined && isGitSpace(entry.text[0])) {
			current.parts.push(ltrim(entry.text));
			current.endLine = entry.line;
		} else {
			// A line git counts into the block that is no trailer, such as `(cherry picked from commit …)`: it is not
			// a footer and it continues nothing. It stays in `lines`.
			current = undefined;
		}
	}
	return footers;
};

/**
 * A commit message, cleaned as `git commit` cleans it and read as a Conventional Commits message: a header, an
 * optional body and the footers in git's trailer block.
 *
 * @remarks
 * Pure: no IO and no `node:` import, so it runs anywhere `effect` does, a Cloudflare Worker included. Served from
 * `@effected/git/commit`.
 *
 * Every line number is 1-based and counts lines of the raw text, so a diagnostic points at the line a person sees in
 * their editor even when comment lines above it were dropped. A message that is empty after cleanup has an empty
 * header on line 1.
 *
 * The body is the lines between the header and the first footer, without the blank lines around them; it can start
 * right under the header (no blank line between) when the first paragraph has several lines. When git's trailer
 * block holds lines before its first trailer (the quarter rule, which a `Signed-off-by:` line enables), those lines
 * are the end of the body. A line inside the block that is neither a trailer nor a continuation belongs to neither
 * and is still in `lines`.
 *
 * @public
 */
export class CommitMessage extends Schema.Class<CommitMessage>("CommitMessage")({
	/** The cleaned message, its lines joined with `\n`, with no final line break. */
	text: Schema.String,
	/** Every line of the cleaned message, blank ones included, each with its raw line number. */
	lines: Schema.Array(CommitLine),
	/** The first line. */
	header: CommitHeader,
	/** The body. Absent when the message has none. */
	body: Schema.optionalKey(CommitBody),
	/** The footers in git's trailer block, in order. */
	footers: Schema.Array(CommitFooter),
}) {
	/**
	 * Parses a raw commit message, such as the content of `COMMIT_EDITMSG` or a pull request's proposed squash
	 * commit. Total: every string parses, and what a message gets wrong is a rule's to report.
	 *
	 * @param text - the raw message
	 * @param options - the comment prefix
	 */
	static parse(text: string, options?: CommitMessageParseOptions): CommitMessage {
		const lines = cleanup(text, options?.commentPrefix ?? "#");
		const first = lines[0];
		const header = parseHeader(first?.text ?? "", first?.line ?? 1);
		const start = trailerBlockStart(lines);
		const drafts = start === -1 ? [] : readFooters(lines, start);
		const firstFooter = drafts[0];
		let bodyEnd = lines.length - 1;
		if (firstFooter !== undefined) bodyEnd = firstFooter.index - 1;
		let bodyStart = 1;
		while (bodyStart <= bodyEnd && lines[bodyStart]?.text === "") bodyStart++;
		while (bodyEnd >= bodyStart && lines[bodyEnd]?.text === "") bodyEnd--;
		const bodyLines = lines.slice(bodyStart, bodyEnd + 1);
		const bodyFirst = bodyLines[0];
		const bodyLast = bodyLines[bodyLines.length - 1];
		return CommitMessage.make({
			text: lines.map((entry) => entry.text).join("\n"),
			lines,
			header,
			...(bodyFirst === undefined || bodyLast === undefined
				? {}
				: {
						body: CommitBody.make({
							text: bodyLines.map((entry) => entry.text).join("\n"),
							line: bodyFirst.line,
							endLine: bodyLast.line,
						}),
					}),
			footers: drafts.map((draft) =>
				CommitFooter.make({
					token: draft.token,
					separator: draft.separator,
					value: draft.parts.filter((part) => part !== "").join(" "),
					line: draft.line,
					endLine: draft.endLine,
				}),
			),
		});
	}

	/** Whether the message is empty after cleanup, as `git commit` refuses it. */
	get isEmpty(): boolean {
		return this.lines.length === 0;
	}

	/** Whether the message declares a breaking change: the header's `!`, or a `BREAKING CHANGE` footer. */
	get isBreaking(): boolean {
		return this.header.breaking || this.footers.some((footer) => footer.isBreakingChange);
	}

	/**
	 * Every footer whose token is `token`, compared case-insensitively as git compares trailer tokens, in order. `[]`
	 * when there is none.
	 *
	 * @param token - the token, such as `"Signed-off-by"`
	 */
	footersNamed(token: string): ReadonlyArray<CommitFooter> {
		const wanted = token.toLowerCase();
		return this.footers.filter((footer) => footer.token.toLowerCase() === wanted);
	}

	/**
	 * Whether the cleaned line above raw line `line` is blank: the blank-line check behind `body-leading-blank` and
	 * `footer-leading-blank`. Read over the cleaned lines, so a comment line between two lines does not count as
	 * blank. `false` for the first line and for a number that is no kept line.
	 *
	 * @param line - a 1-based raw line number of a kept line
	 */
	isAfterBlank(line: number): boolean {
		const index = this.lines.findIndex((entry) => entry.line === line);
		return index > 0 && this.lines[index - 1]?.text === "";
	}

	/**
	 * The cleaned lines from raw line `from` to raw line `to`, both included.
	 *
	 * @param from - the first 1-based raw line number
	 * @param to - the last 1-based raw line number
	 */
	linesBetween(from: number, to: number): ReadonlyArray<CommitLine> {
		return this.lines.filter((entry) => entry.line >= from && entry.line <= to);
	}
}
