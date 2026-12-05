// @module-tag property
import { assert, describe, it } from "@effect/vitest";
import { Depth } from "@effected/testing";
import { Schema } from "effect";
import type { UntrustedTextBlockOptions } from "../src/index.js";
import { UntrustedText } from "../src/index.js";

const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);

// The characters the two forms treat specially, sampled directly instead of hoped for from an arbitrary string:
// joiners, selectors, bidi controls, TAGs, fillers, controls, line breaks, lone surrogates, and the visible
// characters a joiner or a selector is kept beside.
const HOSTILE = [
	c(0x200c),
	c(0x200d),
	c(0xfe0e),
	c(0xfe0f),
	c(0xfe00),
	c(0xe0100),
	c(0x202e),
	c(0x2066),
	c(0x200f),
	c(0x061c),
	c(0xe0041),
	c(0xe007f),
	c(0x200b),
	c(0xfeff),
	c(0x00ad),
	c(0x2800),
	c(0x3164),
	c(0x115f),
	c(0xfff9),
	c(0xe000),
	c(0xfdd0),
	c(0x00),
	c(0x1b),
	c(0x85),
	c(0x2028),
	"\n",
	"\t",
	" ",
	c(0xa0),
	String.fromCharCode(0xd83d),
	String.fromCharCode(0xdc68),
	c(0x1f468),
	c(0x1f3fd),
	c(0x2764),
	c(0x1f1ec),
	c(0x0301),
	c(0x094d),
	c(0x0915),
	c(0x0645),
	c(0x05d0),
	c(0x2067),
	c(0x2068),
	c(0x2069),
	c(0x202a),
	c(0x200e),
	c(0x0b),
	c(0x1160),
	c(0xfffc),
	c(0x1f1f8),
	"<U+202E>",
	"<",
	">",
	c(0xffff),
	"\r",
	c(0xe9),
	c(0x2026),
	"a",
	"1",
	".",
] as const;

const Pieces = Schema.Array(Schema.Union([Schema.Literals(HOSTILE), Schema.String]));
const Limit = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 40 }));

const runs = Depth.pick({ sample: 500, full: 20_000 });
const arbitrary = { runs, size: 60 };

const BIDI_OR_TAG = /[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/u;
const hasLineBreakOrControl = (text: string): boolean =>
	[...text].some((char) => {
		const cp = char.codePointAt(0) as number;
		return UntrustedText.isControl(cp) || UntrustedText.isLineBreak(cp);
	});

describe("UntrustedText.line: properties", () => {
	it.prop(
		"is idempotent at any limit",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const once = UntrustedText.line(pieces.join(""), { limit });
			return UntrustedText.line(once, { limit }) === once;
		},
		{ arbitrary },
	);

	it.prop(
		"is idempotent uncut",
		{ pieces: Pieces },
		({ pieces }) => {
			const once = UntrustedText.line(pieces.join(""), { limit: Number.POSITIVE_INFINITY });
			return UntrustedText.line(once, { limit: Number.POSITIVE_INFINITY }) === once;
		},
		{ arbitrary },
	);

	it.prop(
		"is one well-formed line within the limit, with no bidi control or TAG character in its JSON",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const out = UntrustedText.line(pieces.join(""), { limit });
			return (
				out.length <= limit &&
				out.isWellFormed() &&
				out === out.trim() &&
				!out.includes("  ") &&
				!hasLineBreakOrControl(out) &&
				!BIDI_OR_TAG.test(JSON.stringify(out)) &&
				![...out].some((char) => UntrustedText.isInvisible(char.codePointAt(0) as number))
			);
		},
		{ arbitrary },
	);

	it.prop(
		"cuts only when the clean line is over the limit, and then ends with the ellipsis",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const whole = UntrustedText.line(pieces.join(""), { limit: Number.POSITIVE_INFINITY });
			const out = UntrustedText.line(pieces.join(""), { limit });
			return whole.length <= limit ? out === whole : out.endsWith(c(0x2026)) && whole.startsWith(out.slice(0, -1));
		},
		{ arbitrary },
	);
});

describe("UntrustedText.line with preserved white space: properties", () => {
	const preserve = (text: string, limit: number): string => UntrustedText.line(text, { limit, whitespace: "preserve" });

	it.prop(
		"is idempotent at any limit",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const once = preserve(pieces.join(""), limit);
			return preserve(once, limit) === once;
		},
		{ arbitrary },
	);

	it.prop(
		"differs from the default mode in white space alone",
		{ pieces: Pieces },
		({ pieces }) => {
			const text = pieces.join("");
			const kept = preserve(text, Number.POSITIVE_INFINITY);
			const collapsed = UntrustedText.line(text, { limit: Number.POSITIVE_INFINITY });
			return (
				kept.replace(/ +/g, " ").trim() === collapsed &&
				UntrustedText.line(kept, { limit: Number.POSITIVE_INFINITY }) === collapsed
			);
		},
		{ arbitrary },
	);

	it.prop(
		"keeps every space of the text, and one for each other white-space character, control and filler",
		{ pieces: Pieces },
		({ pieces }) => {
			const text = pieces.join("");
			const spaces = [...text].filter((char) => {
				const cp = char.codePointAt(0) as number;
				// U+FEFF is white space to a pattern and a format character to Unicode: it is removed, not kept.
				return cp !== 0xfeff && (/\s/u.test(char) || UntrustedText.isControl(cp) || UntrustedText.isBlankFiller(cp));
			}).length;
			return preserve(text, Number.POSITIVE_INFINITY).split(" ").length - 1 === spaces;
		},
		{ arbitrary },
	);

	it.prop(
		"is one well-formed line within the limit, with no hidden character and no white space but a space",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const out = preserve(pieces.join(""), limit);
			return (
				out.length <= limit &&
				out.isWellFormed() &&
				!/[^\S ]/u.test(out) &&
				!hasLineBreakOrControl(out) &&
				!BIDI_OR_TAG.test(JSON.stringify(out)) &&
				![...out].some((char) => UntrustedText.isInvisible(char.codePointAt(0) as number))
			);
		},
		{ arbitrary },
	);

	it.prop(
		"cuts only when the clean line is over the limit, and then ends with the ellipsis",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const whole = preserve(pieces.join(""), Number.POSITIVE_INFINITY);
			const out = preserve(pieces.join(""), limit);
			return whole.length <= limit ? out === whole : out.endsWith(c(0x2026)) && whole.startsWith(out.slice(0, -1));
		},
		{ arbitrary },
	);
});

describe("UntrustedText.verbatim: properties", () => {
	it.prop(
		"is idempotent, and its JSON holds no bidi control, TAG character, control or line break",
		{ pieces: Pieces },
		({ pieces }) => {
			const once = UntrustedText.verbatim(pieces.join(""));
			return (
				UntrustedText.verbatim(once) === once && !BIDI_OR_TAG.test(JSON.stringify(once)) && !hasLineBreakOrControl(once)
			);
		},
		{ arbitrary },
	);

	it.prop(
		"removes exactly the unsafe code points and changes nothing else",
		{ pieces: Pieces },
		({ pieces }) => {
			const text = pieces.join("");
			// Code unit by code unit: every unsafe character is in the BMP or is a TAG, and a lone surrogate must survive.
			const expected = [...text]
				.filter((char) => {
					const cp = char.codePointAt(0) as number;
					return !(
						UntrustedText.isControl(cp) ||
						UntrustedText.isLineBreak(cp) ||
						UntrustedText.isBidiControl(cp) ||
						UntrustedText.isTag(cp)
					);
				})
				.join("");
			return UntrustedText.verbatim(text) === expected;
		},
		{ arbitrary },
	);
});

// ---------------------------------------------------------------------------------------------------------------
// The carve-outs: "kept only where it does its work" is where the rules can go wrong as Unicode moves. Each property
// is a predicate over an implementation, so a control can run the same predicate over a deliberately wrong one and
// show that it fails. The controls run over a fixed corpus, every string of three characters from a reduced
// alphabet, so a control never depends on what a generator happened to draw.
// ---------------------------------------------------------------------------------------------------------------

type Clean = (text: string) => string;

/** Every combination of the three class options of `block`: twelve. */
const ALL_OPTIONS: ReadonlyArray<UntrustedTextBlockOptions> = (["remove", "reveal", "keep"] as const).flatMap(
	(invisible) =>
		(["remove", "reveal"] as const).flatMap((escapes) =>
			(["keep", "reveal"] as const).map((spaces) => ({ invisible, escapes, spaces })),
		),
);
const nameOf = (options: UntrustedTextBlockOptions): string =>
	`invisible ${options.invisible}, escapes ${options.escapes}, spaces ${options.spaces}`;

const remove: Clean = (text) => UntrustedText.block(text);
const reveal: Clean = (text) => UntrustedText.block(text, { invisible: "reveal" });
const keep: Clean = (text) => UntrustedText.block(text, { invisible: "keep" });

const DENSE = [
	c(0x200d),
	c(0x200c),
	c(0xfe0f),
	c(0xfe00),
	c(0x202e),
	c(0x2067),
	c(0x2069),
	c(0x200f),
	c(0x200e),
	c(0xe0041),
	c(0x200b),
	c(0x3164),
	c(0x2028),
	c(0x0b),
	c(0x1b),
	c(0xffff),
	String.fromCharCode(0xd83d),
	c(0x1f468),
	c(0x2764),
	c(0x05d0),
	c(0x0645),
	c(0xe9),
	c(0xe0b0),
	c(0x2800),
	c(0x0d),
	c(0xa0),
	"a",
	" ",
	"\n",
] as const;

/** Every string of three characters of the reduced alphabet: 24,389 of them. */
const CORPUS: ReadonlyArray<string> = DENSE.flatMap((a) => DENSE.flatMap((b) => DENSE.map((d) => `${a}${b}${d}`)));

/** The first string of the corpus a predicate rejects, or `undefined` when it holds for all of them. */
const counterexample = (holds: (text: string) => boolean): string | undefined => CORPUS.find((text) => !holds(text));

const codePoints = (text: string): ReadonlyArray<number> => Array.from(text, (char) => char.codePointAt(0) as number);

const RTL_LETTER = /(?=\p{L})[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/u;
// Each is tested against ONE character, anchored at its start: a class of astral code points anchored at the end
// of a longer string is not matched reliably by every engine version.
const JOINS_BEFORE = /^(?![A-Za-z])(?:[\p{L}\p{M}\p{Extended_Pictographic}\p{Emoji_Modifier}]|\uFE0F)/u;
const JOINS_AFTER = /^(?![A-Za-z])[\p{L}\p{M}\p{Extended_Pictographic}]/u;
const HAS_EMOJI_FORM = /^\p{Emoji}/u;
const isPrivateUse = (cp: number): boolean =>
	(cp >= 0xe000 && cp <= 0xf8ff) || (cp >= 0xf0000 && cp <= 0xffffd) || (cp >= 0x100000 && cp <= 0x10fffd);
const isNoncharacter = (cp: number): boolean => (cp >= 0xfdd0 && cp <= 0xfdef) || (cp & 0xfffe) === 0xfffe;
const isBidiMark = (cp: number): boolean => cp === 0x200e || cp === 0x200f || cp === 0x061c;

/**
 * Whether `out` holds no code point of a removed class outside its carve-out. Written against the rule, from the
 * public predicates and its own scans, and not against the implementation's patterns.
 */
const holdsNothingRemoved = (out: string): boolean => {
	if (!out.isWellFormed()) return false;
	for (const line of out.split(/[\n\r]/)) {
		const chars = Array.from(line);
		const rtl = RTL_LETTER.test(line);
		for (let index = 0; index < chars.length; index++) {
			const char = chars[index] as string;
			const cp = char.codePointAt(0) as number;
			const before = chars[index - 1] ?? "";
			const after = chars[index + 1] ?? "";
			if (cp === 0x09 || cp === 0x2800 || cp === 0xfffc || isPrivateUse(cp)) continue;
			if (UntrustedText.isControl(cp) || UntrustedText.isLineBreak(cp) || isNoncharacter(cp)) return false;
			if (UntrustedText.isBlankFiller(cp) || UntrustedText.isTag(cp)) return false;
			if (UntrustedText.isJoiner(cp)) {
				if (!JOINS_BEFORE.test(before) || !JOINS_AFTER.test(after)) return false;
				continue;
			}
			if (UntrustedText.isPresentationSelector(cp)) {
				if (!HAS_EMOJI_FORM.test(before)) return false;
				continue;
			}
			if (isBidiMark(cp)) {
				const previous = chars[index - 1]?.codePointAt(0);
				if (!rtl || (previous !== undefined && isBidiMark(previous))) return false;
				continue;
			}
			if (UntrustedText.isBidiControl(cp) || UntrustedText.isInvisible(cp)) return false;
		}
	}
	return true;
};

describe("UntrustedText.block: properties of the carve-outs", () => {
	const idempotent =
		(clean: Clean) =>
		(text: string): boolean => {
			const once = clean(text);
			return clean(once) === once;
		};

	for (const [name, clean] of [
		["remove", remove],
		["reveal", reveal],
		["keep", keep],
	] as const) {
		it.prop(`is idempotent under ${name}`, { pieces: Pieces }, ({ pieces }) => idempotent(clean)(pieces.join("")), {
			arbitrary,
		});

		it(`is idempotent under ${name} over the whole corpus`, () => {
			assert.isUndefined(counterexample(idempotent(clean)));
		});
	}

	it("control: removing an invisible character after the joiner pass, not before, is not idempotent", () => {
		// The pass order the module documents as load-bearing, broken on purpose: a TAG stands in the text as a letter
		// while the joiners are judged and is removed afterwards, so a joiner it held in place is stranded.
		const STAND_IN = c(0x0250);
		const wrongOrder: Clean = (text) => remove(text.replaceAll(c(0xe0041), STAND_IN)).replaceAll(STAND_IN, "");
		const found = counterexample(idempotent(wrongOrder));
		assert.isDefined(found);
		assert.isTrue(found?.includes(c(0xe0041)));
	});

	it.prop(
		"revealing what reveal wrote changes nothing, and neither does the default",
		{ pieces: Pieces },
		({ pieces }) => {
			const once = reveal(pieces.join(""));
			return reveal(once) === once && remove(once) === once;
		},
		{ arbitrary },
	);

	it.prop(
		"the default leaves no code point of a removed class outside its carve-out",
		{ pieces: Pieces },
		({ pieces }) => holdsNothingRemoved(remove(pieces.join(""))),
		{ arbitrary },
	);

	it.prop(
		"reveal leaves none either: what it does not mark is what the default keeps",
		{ pieces: Pieces },
		({ pieces }) => holdsNothingRemoved(reveal(pieces.join(""))),
		{ arbitrary },
	);

	it("the default and reveal leave none over the whole corpus", () => {
		assert.isUndefined(counterexample((text) => holdsNothingRemoved(remove(text))));
		assert.isUndefined(counterexample((text) => holdsNothingRemoved(reveal(text))));
	});

	it("control: a cleaner with no carve-out rules, and keep, both leave a character the check rejects", () => {
		// The classes alone, with no rule for where a joiner, a selector or a bidi mark stands.
		const byClassAlone: Clean = (text) =>
			codePoints(text.toWellFormed())
				.filter((cp) => cp === 0x0a || !(UntrustedText.isControl(cp) || UntrustedText.isLineBreak(cp)))
				.filter((cp) => !(UntrustedText.isInvisible(cp) && !isBidiMark(cp) && !isPrivateUse(cp)))
				.filter((cp) => !UntrustedText.isBlankFiller(cp) || cp === 0x2800)
				.map((cp) => String.fromCodePoint(cp))
				.join("");
		const stray = counterexample((text) => holdsNothingRemoved(byClassAlone(text)));
		assert.isDefined(stray);
		assert.isDefined(counterexample((text) => holdsNothingRemoved(keep(text))));
	});

	it.prop(
		"the revealed pieces join to what block reveals, and a piece is a marker exactly when it has a code point",
		{ pieces: Pieces },
		({ pieces }) => {
			const text = pieces.join("");
			const spans = UntrustedText.revealed(text);
			return (
				spans.map((span) => span.text).join("") === reveal(text) &&
				spans.every(
					(span) =>
						span.text !== "" && (span.codePoint === undefined || span.text === UntrustedText.marker(span.codePoint)),
				)
			);
		},
		{ arbitrary },
	);

	it("control: reading markers out of the revealed string cannot tell one from the same text typed by hand", () => {
		const text = `<U+202E>${c(0x202e)}`;
		const byPattern = reveal(text).match(/<U\+[0-9A-F]{4,6}>/g) ?? [];
		assert.lengthOf(byPattern, 2);
		assert.lengthOf(
			UntrustedText.revealed(text).filter((span) => span.codePoint !== undefined),
			1,
		);
	});

	it.prop(
		"a marker stands for a character the default changes: what reveal leaves, the default leaves too",
		{ pieces: Pieces },
		({ pieces }) => {
			// Every kept character of the revealed text is in the default's output, in order. Bidi marks are left out:
			// two of them with a marker between are both kept, where removal closes the gap and keeps the first.
			const text = pieces.join("");
			let from = 0;
			const cleaned = remove(text);
			for (const span of UntrustedText.revealed(text)) {
				if (span.codePoint !== undefined) continue;
				for (const char of span.text) {
					if (isBidiMark(char.codePointAt(0) as number)) continue;
					const at = cleaned.indexOf(char, from);
					if (at === -1) return false;
					from = at + char.length;
				}
			}
			return true;
		},
		{ arbitrary },
	);
});

describe("UntrustedText.block: properties of the escapes and spaces options", () => {
	const idempotent =
		(clean: Clean) =>
		(text: string): boolean => {
			const once = clean(text);
			return clean(once) === once;
		};
	const hasControl = (text: string): boolean => {
		for (let index = 0; index < text.length; index++) {
			const unit = text.charCodeAt(index);
			if (unit === 0x09 || unit === 0x0a) continue;
			if (unit === 0x0d && text.charCodeAt(index + 1) === 0x0a) continue;
			if (unit <= 0x1f || (unit >= 0x7f && unit <= 0x9f)) return true;
		}
		return false;
	};
	const hasLookalike = (text: string): boolean =>
		Array.from(text).some((char) => char !== " " && /^\p{Zs}$/u.test(char));

	it.prop(
		"every combination of the options is idempotent",
		{ pieces: Pieces },
		({ pieces }) =>
			ALL_OPTIONS.every((options) => idempotent((text) => UntrustedText.block(text, options))(pieces.join(""))),
		{ arbitrary },
	);

	for (const options of ALL_OPTIONS) {
		it(`is idempotent over the whole corpus: ${nameOf(options)}`, () => {
			assert.isUndefined(counterexample(idempotent((text) => UntrustedText.block(text, options))));
		});
	}

	it("control: marking a lone carriage return before the removals, not after them, is not idempotent", () => {
		// A carriage return and a line feed with a removed character between them: marked first the return is alone,
		// and the second pass, which finds the two adjacent, would have kept it.
		const CR = c(0x0d);
		const wrongOrder: Clean = (text) => remove(text.replace(/\r(?!\n)/g, " "));
		const direct = remove(`a${CR}${c(0x200b)}\nb`);
		assert.strictEqual(direct, `a${CR}\nb`);
		assert.notStrictEqual(wrongOrder(`a${CR}${c(0x200b)}\nb`), direct);
	});

	it.prop(
		"no control character is left by any combination, and none but tab, line feed and CR LF",
		{ pieces: Pieces },
		({ pieces }) => ALL_OPTIONS.every((options) => !hasControl(UntrustedText.block(pieces.join(""), options))),
		{ arbitrary },
	);

	it("control: the corpus holds controls, and no combination leaves one", () => {
		assert.isDefined(counterexample((text) => !hasControl(text)));
		assert.isUndefined(
			counterexample((text) => ALL_OPTIONS.every((options) => !hasControl(UntrustedText.block(text, options)))),
		);
	});

	it.prop(
		"with escapes revealed, every control of the text is in the output as its marker, in order",
		{ pieces: Pieces },
		({ pieces }) => {
			const text = pieces.join("");
			return (["remove", "reveal", "keep"] as const).every((invisible) => {
				const marked = UntrustedText.revealed(text, { invisible, escapes: "reveal" })
					.map((span) => span.codePoint)
					.filter((cp): cp is number => cp !== undefined && UntrustedText.isControl(cp));
				// A lone carriage return or one that a marker now separates from its line feed counts; a CR LF does not.
				const controls = Array.from(text.replace(/\r\n/g, "\n"), (char) => char.codePointAt(0) as number).filter(
					(cp) => UntrustedText.isControl(cp) && cp !== 0x09 && cp !== 0x0a,
				);
				return marked.join() === controls.join();
			});
		},
		{ arbitrary },
	);

	it("control: without the option the default writes no marker for a control", () => {
		assert.deepStrictEqual(UntrustedText.revealed(`a${c(0x1b)}b`, { invisible: "remove" }), [{ text: "ab" }]);
		assert.lengthOf(UntrustedText.revealed(`a${c(0x1b)}b`, { invisible: "remove", escapes: "reveal" }), 3);
	});

	it.prop(
		"with spaces revealed no space look-alike is left; without, each is where it stood",
		{ pieces: Pieces },
		({ pieces }) => {
			const text = pieces.join("");
			const count = (value: string): number => Array.from(value).filter((char) => hasLookalike(char)).length;
			return (["remove", "reveal", "keep"] as const).every(
				(invisible) =>
					!hasLookalike(UntrustedText.block(text, { invisible, spaces: "reveal" })) &&
					count(UntrustedText.block(text, { invisible })) === count(text),
			);
		},
		{ arbitrary },
	);

	it("control: the corpus holds a look-alike, which the default leaves in place", () => {
		assert.isDefined(counterexample((text) => !hasLookalike(remove(text))));
		assert.isUndefined(counterexample((text) => !hasLookalike(UntrustedText.block(text, { spaces: "reveal" }))));
	});

	it.prop(
		"the pieces join to what block returns, for every combination",
		{ pieces: Pieces },
		({ pieces }) => {
			const text = pieces.join("");
			return ALL_OPTIONS.every((options) => {
				const spans = UntrustedText.revealed(text, options);
				return (
					spans.map((span) => span.text).join("") === UntrustedText.block(text, options) &&
					spans.every(
						(span) =>
							span.text !== "" && (span.codePoint === undefined || span.text === UntrustedText.marker(span.codePoint)),
					)
				);
			});
		},
		{ arbitrary },
	);

	it("the pieces join to what block returns over the whole corpus, for every combination", () => {
		for (const options of ALL_OPTIONS) {
			assert.isUndefined(
				counterexample(
					(text) =>
						UntrustedText.revealed(text, options)
							.map((span) => span.text)
							.join("") === UntrustedText.block(text, options),
				),
				nameOf(options),
			);
		}
	});

	it("control: under keep, splitting on bracketed markers would misread text that holds the brackets", () => {
		const text = `${c(0xfdd0)}<U+0041>${c(0xfdd1)}`;
		assert.deepStrictEqual(UntrustedText.revealed(text, { invisible: "keep", escapes: "reveal" }), [{ text }]);
		assert.lengthOf(UntrustedText.revealed(text, { invisible: "reveal" }), 3);
	});

	it.prop(
		"a marker holds nothing any combination would mark: revealed text is unchanged by every one of them",
		{ pieces: Pieces },
		({ pieces }) => {
			const strongest = UntrustedText.block(pieces.join(""), {
				invisible: "reveal",
				escapes: "reveal",
				spaces: "reveal",
			});
			return ALL_OPTIONS.every((options) => UntrustedText.block(strongest, options) === strongest);
		},
		{ arbitrary },
	);

	it.prop(
		"line with the options gives text block leaves alone under the same options, cut whole at any limit",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const text = pieces.join("");
			return (["remove", "reveal"] as const).every((invisible) => {
				const options = { invisible, escapes: "reveal", spaces: "reveal", limit } as const;
				const once = UntrustedText.line(text, options);
				return (
					once.length <= limit &&
					UntrustedText.line(once, options) === once &&
					UntrustedText.block(once, { invisible, escapes: "reveal", spaces: "reveal" }) === once
				);
			});
		},
		{ arbitrary },
	);
});

describe("UntrustedText.line: output is text block leaves alone", () => {
	const unchangedByBlock =
		(line: Clean, block: Clean) =>
		(text: string): boolean => {
			const out = line(text);
			return block(out) === out;
		};

	it.prop(
		"at any limit, in both white-space modes",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) =>
			unchangedByBlock((text) => UntrustedText.line(text, { limit }), remove)(pieces.join("")) &&
			unchangedByBlock((text) => UntrustedText.line(text, { limit, whitespace: "preserve" }), remove)(pieces.join("")),
		{ arbitrary },
	);

	it.prop(
		"revealed, at any limit: markers included, block marks nothing more",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) =>
			unchangedByBlock((text) => UntrustedText.line(text, { limit, invisible: "reveal" }), reveal)(pieces.join("")) &&
			unchangedByBlock((text) => UntrustedText.line(text, { limit, invisible: "reveal" }), remove)(pieces.join("")),
		{ arbitrary },
	);

	it("over the whole corpus", () => {
		const whole = { limit: Number.POSITIVE_INFINITY };
		assert.isUndefined(counterexample(unchangedByBlock((text) => UntrustedText.line(text, whole), remove)));
		assert.isUndefined(
			counterexample(unchangedByBlock((text) => UntrustedText.line(text, { ...whole, invisible: "reveal" }), reveal)),
		);
	});

	it("control: verbatim, the form that keeps a name whole, is not text block leaves alone", () => {
		assert.isDefined(counterexample(unchangedByBlock((text) => UntrustedText.verbatim(text), remove)));
	});

	it.prop(
		"revealed, a cut never ends inside a marker and is idempotent",
		{ pieces: Pieces, limit: Limit },
		({ pieces, limit }) => {
			const options = { limit, invisible: "reveal" } as const;
			const once = UntrustedText.line(pieces.join(""), options);
			// Only an unfinished marker of the line's own counts: a "<" typed into the text is no marker.
			const tail = /<U\+[0-9A-F]{0,6}\u2026$/.test(once) || /<U?\u2026$/.test(once);
			const typed = pieces.some((piece) => piece.includes("<"));
			return once.length <= limit && UntrustedText.line(once, options) === once && (typed || !tail);
		},
		{ arbitrary },
	);
});

describe("UntrustedText.block: properties", () => {
	const EMBEDDING = /[\u202A-\u202E\u2066-\u2069\u{E0000}-\u{E007F}]/u;

	it.prop(
		"is idempotent",
		{ pieces: Pieces },
		({ pieces }) => {
			const once = UntrustedText.block(pieces.join(""));
			return UntrustedText.block(once) === once;
		},
		{ arbitrary },
	);

	it.prop(
		"is well formed, with no embedding, override, isolate or TAG, and no control but tab, line feed and carriage return",
		{ pieces: Pieces },
		({ pieces }) => {
			const out = UntrustedText.block(pieces.join(""));
			return (
				out.isWellFormed() &&
				!EMBEDDING.test(out) &&
				![...out].some((char) => {
					const cp = char.codePointAt(0) as number;
					return (
						(UntrustedText.isControl(cp) && cp !== 0x09 && cp !== 0x0a && cp !== 0x0d) ||
						UntrustedText.isLineBreak(cp) !== (cp === 0x0a || cp === 0x0d)
					);
				})
			);
		},
		{ arbitrary },
	);

	it.prop(
		"keeps every line feed and tab, in the order of the text, and no carriage return but one before a line feed",
		{ pieces: Pieces },
		({ pieces }) => {
			const text = pieces.join("");
			const layout = (value: string): string => value.replace(/[^\n\t]/g, "");
			return ALL_OPTIONS.every((options) => {
				const out = UntrustedText.block(text, options);
				return layout(out) === layout(text) && !/\r(?!\n)/.test(out);
			});
		},
		{ arbitrary },
	);

	it("control: the carriage returns of the text itself are not all before a line feed", () => {
		assert.match(`a${c(0x0d)}b`, /\r(?!\n)/);
		assert.notMatch(UntrustedText.block(`a${c(0x0d)}b`), /\r(?!\n)/);
	});
});
