// English sentence boundaries over plain text, as a fixed rule set rather than
// `Intl.Segmenter`: the platform's rules break after `e.g.` and `Dr.`, and they
// change with its ICU version.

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
const wordAt = (text: string, start: number): string => {
	const word = /[\p{L}\p{N}_]+(?:[-/#@.:+][\p{L}\p{N}_]+)*/uy;
	word.lastIndex = start;
	return word.exec(text)?.[0] ?? "";
};

/** Whether a sentence says anything: a lone `, , .` left by skipped code does not. */
const hasWord = (text: string): boolean => /[\p{L}\p{N}]/u.test(text);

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
		while (index < text.length && isTerminator(text[index] ?? "")) index += 1;
		const lonePeriod = index - first === 1 && text[first] === ".";
		while (index < text.length && isCloser(text[index] ?? "")) index += 1;
		const end = index;
		while (index < text.length && isSpace(text[index] ?? "")) index += 1;
		if (index === end && index < text.length) continue;

		let opening = index;
		while (opening < text.length && isOpener(text[opening] ?? "")) opening += 1;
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
