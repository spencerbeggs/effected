// English sentence boundaries over plain text, as a fixed rule set rather than
// `Intl.Segmenter`: the platform's rules break after `e.g.` and `Dr.`, and they
// change with its ICU version.

import { hasWord, wordEnd } from "./words.js";

/** A sentence's bounds in the text, with no surrounding space. */
export interface SentenceBounds {
	readonly start: number;
	readonly end: number;
}

// Never end a sentence.
const ABBREVIATIONS: ReadonlySet<string> = new Set(
	"e.g i.e eg ie cf vs viz al approx dr mr mrs ms prof st mt gen rep sen gov capt lt col sgt rev hon jan feb apr jun jul aug sep sept oct nov dec mon tue wed thu fri sat dept est".split(
		" ",
	),
);
// Short for something that takes a number, and otherwise a word.
const BEFORE_NUMBER: ReadonlySet<string> = new Set("no nos fig figs sec secs ch vol p pp eq art ed".split(" "));
// Dotted, and may still end a sentence.
const MAY_END: ReadonlySet<string> = new Set(["a.m", "p.m"]);

const MAX_WORD = 16;

const isSpace = (char: string): boolean => /\s/.test(char);
const isTerminator = (char: string): boolean => char === "." || char === "!" || char === "?" || char === "…";
const isCloser = (char: string): boolean => "\"'”’)]»".includes(char);
const isOpener = (char: string): boolean => "\"'“‘([«".includes(char);

/** The run of word characters and inner dots that ends before `end`. */
const wordBefore = (text: string, end: number, floor: number): string => {
	let start = end;
	while (start > floor && end - start < MAX_WORD && /[\p{L}\p{N}.]/u.test(text[start - 1] ?? "")) start -= 1;
	return text.slice(start, end);
};

/** The word that starts at `start`, whole: `savvy-web/systems#657`, but `npm` of `npm's` and of `npm,`. */
const wordAt = (text: string, start: number): string =>
	/^[^'’]*/.exec(text.slice(start, wordEnd(text, start)))?.[0] ?? "";

/** Whether a lone `.` after `word` belongs to the word and ends nothing. */
const isAbbreviation = (word: string, next: string, opensSentence: boolean): boolean => {
	const lower = word.toLowerCase();
	if (MAY_END.has(lower)) return false;
	if (ABBREVIATIONS.has(lower)) return true;
	if (BEFORE_NUMBER.has(lower)) return /\d/.test(next);
	// An initial (`J. Smith`), but not the pronoun.
	if (/^\p{Lu}$/u.test(word)) return word !== "I";
	// `U.S`, `Ph.D`.
	if (/^\p{L}{1,2}(?:\.\p{L}{1,2})+$/u.test(word)) return true;
	// An enumerator: `1. Install`.
	return opensSentence && /^\d+$/.test(word);
};

/** What the sentence rules cannot read from the text itself. */
export interface SentenceHints {
	/** Where a sentence may open in lower case: at a code span, and after a skipped one. */
	readonly opens: ReadonlySet<number>;
	/** The end of each code span by its start. Nothing inside one ends a sentence. */
	readonly spans: ReadonlyMap<number, number>;
	/** Whether a word in lower case may open a sentence. */
	readonly mayOpen: (word: string) => boolean;
}

/** The sentences of `text`, in order. */
export const sentenceBounds = (
	text: string,
	{ opens, spans, mayOpen }: SentenceHints,
): ReadonlyArray<SentenceBounds> => {
	const sentences: Array<SentenceBounds> = [];
	/** Just past the run of `kind` at `from`. It stops at a code span, whose text is not punctuation. */
	const past = (kind: (char: string) => boolean, from: number): number => {
		let at = from;
		while (at < text.length && kind(text[at] ?? "") && (spans.get(at) ?? at) === at) at += 1;
		return at;
	};
	let start = 0;
	while (start < text.length && isSpace(text[start] ?? "")) start += 1;
	let index = start;
	while (index < text.length) {
		const codeEnd = spans.get(index);
		if (codeEnd !== undefined && codeEnd > index) {
			index = codeEnd;
			continue;
		}
		if (!isTerminator(text[index] ?? "")) {
			index += 1;
			continue;
		}
		const first = index;
		index = past(isTerminator, index);
		const lonePeriod = index - first === 1 && text[first] === ".";
		const end = past(isCloser, index);
		index = past(isSpace, end);
		if (index === end && index < text.length) continue;

		const opening = past(isOpener, index);
		const next = text[opening] ?? "";
		if (index < text.length) {
			if (/\p{Ll}/u.test(next) && !opens.has(index) && !opens.has(opening) && !mayOpen(wordAt(text, opening))) continue;
			if (lonePeriod) {
				const word = wordBefore(text, first, start);
				if (isAbbreviation(word, next, first - word.length === start)) continue;
			}
		}
		sentences.push({ start, end });
		start = index;
	}
	let end = text.length;
	while (end > start && isSpace(text[end - 1] ?? "")) end -= 1;
	if (end > start) sentences.push({ start, end });
	return sentences.filter((bounds) => hasWord(text.slice(bounds.start, bounds.end)));
};
