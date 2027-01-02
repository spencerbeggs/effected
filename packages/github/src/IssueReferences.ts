/**
 * GitHub's issue-reference grammar: `fixes #12` and its kin, read out of text by pure functions.
 *
 * @packageDocumentation
 */

import * as Option from "effect/Option";

// GitHub's issue-reference grammar, as pure functions: no service, no layer,
// nothing but strings in and values out.
//
// GitHub links an issue to a pull request when the PR's description carries
// `<keyword> #<number>` for one of nine documented keywords. Its producers
// write it in three dialects, and each has its own functions:
//
// - **Inline-in-prose** (`harvest`): a reference may appear anywhere in
//   running text — `"fixes #12 and closes #13"` — with mandatory whitespace
//   and **no colon**, because that is the spelling GitHub itself scans PR
//   bodies for. This is the dialect a release pipeline harvests from commit
//   subjects and PR descriptions.
// - **Bare-line** (`parseBareLine`): the whole line, after trimming, *is*
//   the reference — `"Closes: #12"` — with an **optional colon**, because a
//   generated references region writes one reference per line and a colon
//   reads better there. GitHub does not require the colon; the region format
//   allows it, so the parser must too. The dialects differ because their
//   producers do: prose is written by humans for GitHub's scanner, the region
//   is written by tooling for humans.
// - **List** (`parseClosingList`, `parseReferenceList` and the functions built
//   on them): one line naming several issues at once, described where that
//   section begins.
//
// The first two dialects are one regular expression each; the list dialect is
// a character scan with none.
//
// Deliberately out of scope: cross-repo references (`owner/repo#N`) and
// full-URL references (`https://github.com/owner/repo/issues/N`). Both are
// real GitHub spellings, but no dialect's producers emit them, and
// guessing at their shape here would freeze an API nobody has driven.

/**
 * The nine closing keywords GitHub documents, lowercased.
 *
 * @public
 */
export const closingKeywords = [
	"close",
	"closes",
	"closed",
	"fix",
	"fixes",
	"fixed",
	"resolve",
	"resolves",
	"resolved",
] as const;

/**
 * One of the nine documented closing keywords, in canonical lowercase form.
 *
 * @public
 */
export type ClosingKeyword = (typeof closingKeywords)[number];

/**
 * One closing reference found in prose by {@link IssueReferences.harvest}.
 *
 * @public
 */
export interface IssueReference {
	/** The referenced issue number. */
	readonly issueNumber: number;
	/** The matched keyword, lowercased to its canonical form. */
	readonly keyword: ClosingKeyword;
	/** Offset of the first character of the whole match (`keyword` through digits). */
	readonly start: number;
	/** Offset one past the last character of the whole match. */
	readonly end: number;
}

/**
 * The closing reference a bare line carries, per {@link IssueReferences.parseBareLine}.
 *
 * @remarks
 * No offsets: in the bare-line dialect the whole line is the reference, so
 * positions within it locate nothing a caller acts on.
 *
 * @public
 */
export interface BareLineReference {
	/** The referenced issue number. */
	readonly issueNumber: number;
	/** The matched keyword, lowercased to its canonical form. */
	readonly keyword: ClosingKeyword;
}

/**
 * Both patterns derive from {@link IssueReferences.closingKeywords} so the constant and the
 * grammar cannot drift. Alternation order is safe: the regex engine backtracks
 * through alternatives, so `close` matching inside `closes` fails at the
 * mandatory `#`-introducer and retries the longer keyword.
 */
const KEYWORDS = closingKeywords.join("|");

/** Inline-in-prose: mandatory whitespace, no colon. */
const INLINE_PATTERN = new RegExp(`\\b(${KEYWORDS})\\s+#(\\d+)`, "gi");

/**
 * Bare-line: optional colon, then mandatory same-line whitespace. `[ \t]`
 * rather than `\s`, so an embedded newline cannot smuggle two lines past a
 * parser whose contract is one.
 */
const BARE_LINE_PATTERN = new RegExp(`^(${KEYWORDS}):?[ \\t]+#(\\d+)$`, "i");

/**
 * `#<digits>` parsed to a number — or `undefined` when the digits exceed
 * `Number.MAX_SAFE_INTEGER`, because a silently rounded issue number is worse
 * than a skipped match. Callers skip such matches; they do not fail.
 */
const safeIssueNumber = (digits: string): number | undefined => {
	const value = Number(digits);
	return Number.isSafeInteger(value) ? value : undefined;
};

/**
 * Every inline closing reference in `text`, in document order.
 *
 * @remarks
 * The **inline-in-prose** dialect: case-insensitive `<keyword> #<number>`
 * anywhere in the text, whitespace mandatory, colon not accepted — a colon
 * spelling belongs to the bare-line dialect and {@link IssueReferences.parseBareLine}.
 * Duplicates are preserved: whether `fixes #1, fixes #1` means one reference
 * or two is the caller's business, not a parser's.
 *
 * A match whose digits exceed `Number.MAX_SAFE_INTEGER` is skipped, not
 * misparsed. Cross-repo (`owner/repo#N`) and full-URL references are not
 * recognized.
 *
 * @example
 * ```ts
 * import { IssueReferences } from "@effected/github";
 *
 * IssueReferences.harvest("fixes #12 and closes #13");
 * // => [
 * //   { issueNumber: 12, keyword: "fixes", start: 0, end: 9 },
 * //   { issueNumber: 13, keyword: "closes", start: 14, end: 24 },
 * // ]
 * ```
 *
 * @public
 */
export const harvest = (text: string): ReadonlyArray<IssueReference> => {
	const references: Array<IssueReference> = [];
	for (const match of text.matchAll(INLINE_PATTERN)) {
		const issueNumber = safeIssueNumber(match[2] ?? "");
		if (issueNumber === undefined) continue;
		references.push({
			issueNumber,
			keyword: (match[1] ?? "").toLowerCase() as ClosingKeyword,
			start: match.index,
			end: match.index + match[0].length,
		});
	}
	return references;
};

/**
 * The reference a whole line carries, or `Option.none()`.
 *
 * @remarks
 * The **bare-line** dialect: after trimming, the entire line must be
 * `<keyword>[:] #<number>` — keyword case-insensitive, colon optional,
 * whitespace before the `#` mandatory. Trailing prose, a missing keyword, or
 * anything else at all is a rejection, never a partial parse; a line carries
 * one reference or none. Digits past `Number.MAX_SAFE_INTEGER` reject too,
 * for the same reason {@link IssueReferences.harvest} skips them.
 *
 * @example
 * ```ts
 * import { IssueReferences } from "@effected/github";
 *
 * IssueReferences.parseBareLine("Closes: #12");
 * // => Option.some({ issueNumber: 12, keyword: "closes" })
 * ```
 *
 * @public
 */
export const parseBareLine = (line: string): Option.Option<BareLineReference> => {
	const match = BARE_LINE_PATTERN.exec(line.trim());
	if (match === null) return Option.none();
	const issueNumber = safeIssueNumber(match[2] ?? "");
	if (issueNumber === undefined) return Option.none();
	return Option.some({ issueNumber, keyword: (match[1] ?? "").toLowerCase() as ClosingKeyword });
};

/**
 * Every bare-line reference a whole text carries, one per line.
 *
 * @remarks
 * The per-line convenience over {@link IssueReferences.parseBareLine}: split on
 * `"\n"` (the parser's own trim absorbs a `"\r"`, so CRLF input needs no
 * special case), parse each line, and collect the accepted references in
 * line order. Rejected lines simply contribute nothing. The results carry
 * **no line numbers** — deliberately, because {@link IssueReferences.BareLineReference} has
 * none and most consumers only aggregate the references; a consumer that
 * needs positions keeps its own split loop.
 *
 * @public
 */
export const parseBareLines = (text: string): ReadonlyArray<BareLineReference> => {
	const references: Array<BareLineReference> = [];
	for (const line of text.split("\n")) {
		const parsed = parseBareLine(line);
		if (Option.isSome(parsed)) references.push(parsed.value);
	}
	return references;
};

// The list dialect, alongside the two above: one whole line naming several
// issues at once. After trimming, the **entire** line must be `<keyword>[:] <list>` — keyword
// case-insensitive (lowercased to canonical form in the result), colon
// optional, and the list one or more `#<digits>` items separated by `,`,
// `and`, or the Oxford `, and`. Whitespace inside the line is `[ \t]` only,
// so an embedded newline cannot smuggle two lines past a parser whose
// contract is one — the same posture as the bare-line pattern. Any trailing
// content after the list rejects the line; duplicates are preserved in order,
// because whether `#1, #1` means one issue or two is the caller's business.
//
// Two keyword sets play here. `parseClosingList` accepts only the nine
// closing keywords and yields a `ClosingList`; `parseReferenceList`
// additionally accepts the non-closing `referenceKeywords` (`ref`,
// `refs`, `references`) and reports which set matched via
// `ReferenceList`'s `closing` flag.
//
// An item whose digits exceed `Number.MAX_SAFE_INTEGER` rejects the **whole
// line**, where `harvest` merely skips the one match. The
// asymmetry is deliberate: a harvest drops one reference out of running
// prose, but a list line is a single claim about a set of issues, and
// returning the parseable subset would misrepresent the line as claiming
// less than it does.
//
// Complexity posture: parsing is a single left-to-right character scan —
// the list dialect uses **no regular expressions at all** — so worst-case
// time is linear in the line length by construction. There is no
// backtracking engine to feed, no polynomial blow-up for a scanner to flag,
// and therefore no input truncation.
//
// Beyond the whole-line parsers, `harvestLists` generalizes
// the same list grammar to the inline-in-prose posture — several lists on
// one line of running text — and `parseClosingLists` /
// `parseReferenceLists` apply the whole-line parsers per line of a
// multi-line text. All of them ride the same character scan; the no-regex
// promise above covers every list function.

/**
 * The non-closing reference keywords the list dialect accepts, lowercased.
 *
 * @remarks
 * GitHub does not act on these — they associate without closing — but a
 * generated references region writes them, so the list parsers read them.
 *
 * @public
 */
export const referenceKeywords = ["ref", "refs", "references"] as const;

/**
 * One of the non-closing reference keywords, in canonical lowercase form.
 *
 * @public
 */
export type ReferenceKeyword = (typeof referenceKeywords)[number];

/**
 * The issues a closing-list line names, per {@link IssueReferences.parseClosingList}.
 *
 * @public
 */
export interface ClosingList {
	/** The matched closing keyword, lowercased to its canonical form. */
	readonly keyword: ClosingKeyword;
	/** The referenced issue numbers, duplicates preserved, in line order. */
	readonly issueNumbers: ReadonlyArray<number>;
}

/**
 * The issues a reference-list line names, per {@link IssueReferences.parseReferenceList}.
 *
 * @public
 */
export interface ReferenceList {
	/** The matched keyword, lowercased to its canonical form. */
	readonly keyword: ClosingKeyword | ReferenceKeyword;
	/** Whether the keyword is one of the nine closing keywords. */
	readonly closing: boolean;
	/** The referenced issue numbers, duplicates preserved, in line order. */
	readonly issueNumbers: ReadonlyArray<number>;
}

/**
 * Both keyword tables ARE the exported constants — membership sets built from
 * them once — so the constants and the grammar cannot drift.
 */
const ALL_KEYWORDS: ReadonlySet<string> = new Set([...closingKeywords, ...referenceKeywords]);

/** Membership test for reporting `closing`, widened once so no call casts. */
const CLOSING_SET: ReadonlySet<string> = new Set(closingKeywords);

const HASH = 0x23; // #
const COLON = 0x3a; // :
const COMMA = 0x2c; // ,

/** `[ \t]` — the only whitespace the dialect admits, per the header comment. */
const isSpaceTab = (code: number): boolean => code === 0x20 || code === 0x09;

const isDigit = (code: number): boolean => code >= 0x30 && code <= 0x39;

const isAsciiLetter = (code: number): boolean => (code >= 0x41 && code <= 0x5a) || (code >= 0x61 && code <= 0x7a);

/** The index after the run of `[ \t]` starting at `from` (possibly `from` itself). */
const skipSpaceTab = (line: string, from: number): number => {
	let index = from;
	while (index < line.length && isSpaceTab(line.charCodeAt(index))) index += 1;
	return index;
};

/**
 * One list item at exactly `from`: `#<digits>` and the index one past it.
 * Digits exceeding `Number.MAX_SAFE_INTEGER` report `"unsafe"` rather than a
 * silently rounded issue number, still carrying the index one past the digit
 * run so a caller can skip the item's extent; the whole-line parsers reject
 * on it and {@link IssueReferences.harvestLists} abandons the entire candidate —
 * a list never yields a partial reading.
 * Anything that is not `#<digits>` at all is `undefined`.
 */
const readItem = (
	line: string,
	from: number,
):
	| { readonly kind: "item"; readonly value: number; readonly next: number }
	| { readonly kind: "unsafe"; readonly next: number }
	| undefined => {
	if (line.charCodeAt(from) !== HASH) return undefined;
	const start = from + 1;
	let index = start;
	while (index < line.length && isDigit(line.charCodeAt(index))) index += 1;
	if (index === start) return undefined;
	const value = Number(line.slice(start, index));
	return Number.isSafeInteger(value) ? { kind: "item", value, next: index } : { kind: "unsafe", next: index };
};

/**
 * One separator at exactly `from`: a comma with optional surrounding `[ \t]`
 * and an optional Oxford `and` (consumed only when its own trailing `[ \t]+`
 * is present), or a bare `and` requiring `[ \t]+` on both sides. `and` is
 * lowercase-only — the keyword head is case-insensitive, the separator is
 * not. Returns the index where the next item must start, or `undefined` when
 * no separator is present.
 */
const scanSeparator = (line: string, from: number): number | undefined => {
	const afterLeading = skipSpaceTab(line, from);
	if (line.charCodeAt(afterLeading) === COMMA) {
		const afterComma = skipSpaceTab(line, afterLeading + 1);
		if (line.startsWith("and", afterComma)) {
			const afterAnd = skipSpaceTab(line, afterComma + 3);
			if (afterAnd > afterComma + 3) return afterAnd;
		}
		return afterComma;
	}
	if (afterLeading > from && line.startsWith("and", afterLeading)) {
		const afterAnd = skipSpaceTab(line, afterLeading + 3);
		if (afterAnd > afterLeading + 3) return afterAnd;
	}
	return undefined;
};

/**
 * The scan walk: item, then separator, then item, until the cursor stands
 * exactly at the end of the string. Anything else — a malformed item, an
 * unknown separator, trailing content, an unsafe issue number — is
 * `undefined`, and the caller rejects the whole line.
 */
const parseItems = (line: string, from: number): ReadonlyArray<number> | undefined => {
	const issueNumbers: Array<number> = [];
	let cursor = from;
	for (;;) {
		const item = readItem(line, cursor);
		if (item === undefined || item.kind === "unsafe") return undefined;
		issueNumbers.push(item.value);
		cursor = item.next;
		if (cursor === line.length) return issueNumbers;
		const next = scanSeparator(line, cursor);
		if (next === undefined) return undefined;
		cursor = next;
	}
};

/**
 * The issue list a whole line carries under either keyword set, or
 * `Option.none()`.
 *
 * @remarks
 * Accepts the nine closing keywords plus {@link IssueReferences.referenceKeywords}, and
 * reports which set matched in the result's `closing` flag.
 *
 * After trimming, the **entire** line must be `<keyword>[:] <list>`: the
 * keyword is case-insensitive (lowercased in the result), the colon is
 * optional, and the list is one or more `#<digits>` items separated by `,`,
 * `and` or the Oxford `, and`. Whitespace inside the line is space or tab
 * only, so an embedded newline cannot smuggle a second line in. Any trailing
 * content rejects the line, and duplicates are preserved in order, because
 * whether `#1, #1` means one issue or two is the caller's business.
 *
 * An item whose digits exceed `Number.MAX_SAFE_INTEGER` rejects the **whole
 * line**, where {@link IssueReferences.harvest} merely skips the one match: a
 * list line is a single claim about a set of issues, and returning the
 * parseable subset would misrepresent it. Parsing is a single left-to-right
 * scan with no regular expressions, so time is linear in the line length and
 * no input is truncated.
 *
 * @example
 * ```ts
 * import { IssueReferences } from "@effected/github";
 * import { Option } from "effect";
 *
 * const list = IssueReferences.parseReferenceList("Closes #247, #248 and #251");
 * // => Option.some({ keyword: "closes", closing: true, issueNumbers: [247, 248, 251] })
 * Option.isNone(IssueReferences.parseReferenceList("Closes #1 for the rest"));
 * // => true
 * ```
 *
 * @public
 */
export const parseReferenceList = (line: string): Option.Option<ReferenceList> => {
	const trimmed = line.trim();
	let letters = 0;
	while (letters < trimmed.length && isAsciiLetter(trimmed.charCodeAt(letters))) letters += 1;
	if (letters === 0) return Option.none();
	const keyword = trimmed.slice(0, letters).toLowerCase();
	if (!ALL_KEYWORDS.has(keyword)) return Option.none();
	let cursor = letters;
	if (trimmed.charCodeAt(cursor) === COLON) cursor += 1;
	const afterWhitespace = skipSpaceTab(trimmed, cursor);
	if (afterWhitespace === cursor) return Option.none();
	const issueNumbers = parseItems(trimmed, afterWhitespace);
	if (issueNumbers === undefined) return Option.none();
	return Option.some({
		keyword: keyword as ClosingKeyword | ReferenceKeyword,
		closing: CLOSING_SET.has(keyword),
		issueNumbers,
	});
};

/**
 * Every reference list a text carries, line by line, whether a line is a
 * whole-line list or has lists inline in prose.
 *
 * @remarks
 * Handles a commit body that interleaves trailer lines with prose: each line is
 * tried as a whole-line reference list first ({@link IssueReferences.parseReferenceList} —
 * colon-tolerant, per the line dialect), and only a line that is not one is
 * harvested inline ({@link IssueReferences.harvestLists} — no colon, per the inline
 * dialect). The preference means a colon-less trailer line contributes its
 * list exactly once, never once per posture.
 *
 * Results carry no offsets, deliberately: this is the line-granular
 * composition, and a consumer that needs spans uses
 * {@link IssueReferences.harvestLists} directly. Duplicates are preserved, in
 * document order.
 *
 * @public
 */
export const collectReferenceLists = (text: string): ReadonlyArray<ReferenceList> => {
	const lists: Array<ReferenceList> = [];
	for (const line of text.split("\n")) {
		const whole = parseReferenceList(line);
		if (Option.isSome(whole)) {
			lists.push(whole.value);
			continue;
		}
		for (const harvested of harvestLists(line)) {
			lists.push({ keyword: harvested.keyword, closing: harvested.closing, issueNumbers: harvested.issueNumbers });
		}
	}
	return lists;
};

/**
 * The closing-only view of {@link IssueReferences.parseReferenceList}: the list a whole line
 * carries under one of the nine closing keywords, or `Option.none()`.
 *
 * @remarks
 * A `Refs:` line is a valid reference list but not a closing one, so it
 * returns `Option.none()` here and `closing: false` from
 * {@link IssueReferences.parseReferenceList}.
 *
 * @public
 */
export const parseClosingList = (line: string): Option.Option<ClosingList> =>
	Option.flatMap(parseReferenceList(line), (list) =>
		list.closing
			? // Safe: `closing` is exactly membership in closingKeywords.
				Option.some({ keyword: list.keyword as ClosingKeyword, issueNumbers: list.issueNumbers })
			: Option.none(),
	);

/**
 * Every reference list a whole text carries, one whole-line list per line.
 *
 * @remarks
 * The per-line convenience over {@link IssueReferences.parseReferenceList}: split on `"\n"`
 * (the parser's own trim absorbs a `"\r"`, so CRLF input needs no special
 * case), parse each line, and collect the accepted lists in line order.
 * Rejected lines simply contribute nothing. The results carry **no line
 * numbers** — deliberately, because most consumers only aggregate the
 * references; a consumer that needs positions keeps its own split loop.
 *
 * @public
 */
export const parseReferenceLists = (text: string): ReadonlyArray<ReferenceList> => {
	const lists: Array<ReferenceList> = [];
	for (const line of text.split("\n")) {
		const parsed = parseReferenceList(line);
		if (Option.isSome(parsed)) lists.push(parsed.value);
	}
	return lists;
};

/**
 * Every closing list a whole text carries, one whole-line list per line.
 *
 * @remarks
 * The per-line convenience over {@link IssueReferences.parseClosingList} — the closing-only
 * view of {@link IssueReferences.parseReferenceLists}, with the same split-on-`"\n"`,
 * collect-the-accepted shape and the same deliberate absence of line
 * numbers: a consumer that needs positions keeps its own split loop.
 *
 * @public
 */
export const parseClosingLists = (text: string): ReadonlyArray<ClosingList> => {
	const lists: Array<ClosingList> = [];
	for (const line of text.split("\n")) {
		const parsed = parseClosingList(line);
		if (Option.isSome(parsed)) lists.push(parsed.value);
	}
	return lists;
};

/** `[A-Za-z0-9_]` — the word-boundary alphabet the inline dialects use. */
const isWordChar = (code: number): boolean => isAsciiLetter(code) || isDigit(code) || code === 0x5f;

/**
 * The full JavaScript `\s` set, spelled as a predicate so the list
 * dialect keeps its no-regex promise: ASCII whitespace, NEL-adjacent controls, and the
 * Unicode space separators. Only the keyword→first-item gap of
 * {@link IssueReferences.harvestLists} admits this set — everything inside a list
 * stays `[ \t]`, per the header comment.
 */
const isAnyWhitespace = (code: number): boolean =>
	code === 0x20 ||
	(code >= 0x09 && code <= 0x0d) ||
	code === 0xa0 ||
	code === 0x1680 ||
	(code >= 0x2000 && code <= 0x200a) ||
	code === 0x2028 ||
	code === 0x2029 ||
	code === 0x202f ||
	code === 0x205f ||
	code === 0x3000 ||
	code === 0xfeff;

/**
 * A reference list harvested out of running text by
 * {@link IssueReferences.harvestLists}, with the offsets a prose harvest needs.
 *
 * @public
 */
export interface HarvestedReferenceList extends ReferenceList {
	/** Offset of the first character of the matched keyword. */
	readonly start: number;
	/** Offset one past the last digit of the last item. */
	readonly end: number;
}

/**
 * Every reference list found inline in `text`, in document order.
 *
 * @remarks
 * The inline-in-prose posture generalized to lists:
 * `Closes #123, Fixes #456` in one line of a commit body yields two
 * single-item lists, where
 * `harvest` reads only the first reference of each and the
 * whole-line parsers read neither. The grammar per candidate:
 *
 * - The keyword is case-insensitive, drawn from either keyword set,
 *   lowercased to canonical form in the result, with `closing` reported by
 *   set membership. Word boundaries hold on both sides: the characters
 *   immediately before and after the keyword's letter run must not be
 *   `[A-Za-z0-9_]`, so `recloses #1` and `1closes #1` do not match.
 * - **No colon** — exactly like `harvest`, the colon spelling
 *   belongs to the line dialects ({@link IssueReferences.parseReferenceList} and the
 *   bare-line parser), so `closes: #1` inline yields nothing.
 * - The keyword→first-item gap is any run of whitespace **including
 *   newlines**, mirroring the inline dialect's `\s+`.
 * - List continuation uses the `,` / `and` / Oxford separators with `[ \t]`
 *   whitespace only, so a list cannot continue past a newline — a later
 *   line makes its own claims.
 * - Items are `#<digits>`; duplicates are preserved in order.
 *
 * A list ends at its last valid item: in `closes #1 and fixes #2` the
 * ` and ` before `fixes` fails as a separator because what follows is not
 * `#`, so the text yields `closes: [1]` then `fixes: [2]`. An item past
 * `Number.MAX_SAFE_INTEGER` anywhere in a candidate skips the **entire**
 * candidate — never a partial list, for the same reason
 * {@link IssueReferences.parseReferenceList} rejects the whole line — and scanning resumes
 * after the candidate's scanned extent.
 *
 * Like every list function, the harvest is a single left-to-right character
 * scan with no regular expressions, so time stays linear in the text length
 * and no input is truncated.
 *
 * @public
 */
export const harvestLists = (text: string): ReadonlyArray<HarvestedReferenceList> => {
	const lists: Array<HarvestedReferenceList> = [];
	let index = 0;
	while (index < text.length) {
		if (!isAsciiLetter(text.charCodeAt(index))) {
			index += 1;
			continue;
		}
		const runStart = index;
		let runEnd = index + 1;
		while (runEnd < text.length && isAsciiLetter(text.charCodeAt(runEnd))) runEnd += 1;
		if (
			(runStart > 0 && isWordChar(text.charCodeAt(runStart - 1))) ||
			(runEnd < text.length && isWordChar(text.charCodeAt(runEnd)))
		) {
			index = runEnd;
			continue;
		}
		const keyword = text.slice(runStart, runEnd).toLowerCase();
		if (!ALL_KEYWORDS.has(keyword)) {
			index = runEnd;
			continue;
		}
		let cursor = runEnd;
		while (cursor < text.length && isAnyWhitespace(text.charCodeAt(cursor))) cursor += 1;
		const first = cursor === runEnd ? undefined : readItem(text, cursor);
		if (first === undefined) {
			// No valid first item: resume right after the keyword run.
			index = runEnd;
			continue;
		}
		if (first.kind === "unsafe") {
			index = first.next;
			continue;
		}
		const issueNumbers: Array<number> = [first.value];
		let end = first.next;
		let unsafeNext: number | undefined;
		for (;;) {
			const next = scanSeparator(text, end);
			if (next === undefined) break;
			const item = readItem(text, next);
			// A separator not followed by an item is prose, not grammar: the
			// list already ended at its last item and the separator stays
			// unconsumed for the outer scan.
			if (item === undefined) break;
			if (item.kind === "unsafe") {
				unsafeNext = item.next;
				break;
			}
			issueNumbers.push(item.value);
			end = item.next;
		}
		if (unsafeNext !== undefined) {
			// One unsafe item poisons the whole candidate — never a partial
			// list — and scanning resumes after the candidate's extent.
			index = unsafeNext;
			continue;
		}
		lists.push({
			keyword: keyword as ClosingKeyword | ReferenceKeyword,
			closing: CLOSING_SET.has(keyword),
			issueNumbers,
			start: runStart,
			end,
		});
		index = end;
	}
	return lists;
};

// The keyword-family projection: every keyword's tense-collapsed stem.
//
// The twelve keywords across both sets are four stems conjugated —
// `close`/`closes`/`closed` are one intent spelled three ways — and
// consumers that categorize harvested references can key a map by family
// rather than by all twelve spellings. This is that projection: an
// explicit total record from keyword to family, so a keyword added to
// either constant without a family entry is a **type error**, not a silent
// miscategorization at runtime.

/**
 * The four keyword families: the twelve keywords collapsed to their stems.
 *
 * @public
 */
export type KeywordFamily = "close" | "fix" | "resolve" | "ref";

/**
 * The projection table IS the totality proof: `Record` over the union of
 * both keyword types makes a keyword added to either constant without an
 * entry here fail to compile.
 */
const FAMILIES: Record<ClosingKeyword | ReferenceKeyword, KeywordFamily> = {
	close: "close",
	closes: "close",
	closed: "close",
	fix: "fix",
	fixes: "fix",
	fixed: "fix",
	resolve: "resolve",
	resolves: "resolve",
	resolved: "resolve",
	ref: "ref",
	refs: "ref",
	references: "ref",
};

/**
 * The family a keyword belongs to.
 *
 * @remarks
 * Total over both keyword sets by construction — an explicit record rather
 * than a `startsWith` heuristic, so a keyword added without a family entry is
 * a type error. `close`, `closes` and `closed` map to `"close"`; the `fix`
 * and `resolve` conjugations likewise; `ref`, `refs` and `references` map to
 * `"ref"`.
 *
 * @example
 * ```ts
 * import { IssueReferences } from "@effected/github";
 *
 * IssueReferences.keywordFamily("closed");     // "close"
 * IssueReferences.keywordFamily("references"); // "ref"
 * ```
 *
 * @public
 */
export const keywordFamily = (keyword: ClosingKeyword | ReferenceKeyword): KeywordFamily => FAMILIES[keyword];
