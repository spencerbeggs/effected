// @module-tag property
import { assert, describe, it } from "@effect/vitest";
import * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";
import { Depth } from "@effected/testing";
import { Schema } from "effect";
import type { InvisiblePolicy, SanitizeOptions } from "../src/index.js";
import { Doc, Fmt, Glyphs, Render } from "../src/index.js";

// Every character under test is built from its code point number.
const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);

const ESC = c(0x1b);
const POLICIES = ["remove", "reveal", "keep"] as const;
/** Every combination of the three choices: twelve. */
const ALL_OPTIONS: ReadonlyArray<Required<SanitizeOptions>> = POLICIES.flatMap((invisible) =>
	(["remove", "reveal"] as const).flatMap((escapes) =>
		(["keep", "reveal"] as const).map((spaces) => ({ invisible, escapes, spaces })),
	),
);
const nameOf = (options: SanitizeOptions): string =>
	`invisible ${options.invisible}, escapes ${options.escapes}, spaces ${options.spaces}`;
/** Whether the text holds a C0 or C1 control other than tab, line feed and carriage return. */
const hasControl = (text: string): boolean => {
	for (let index = 0; index < text.length; index++) {
		const unit = text.charCodeAt(index);
		if (unit === 0x09 || unit === 0x0a || unit === 0x0d) continue;
		if (unit <= 0x1f || (unit >= 0x7f && unit <= 0x9f)) return true;
	}
	return false;
};

// Dense in what the treatments act on, and in what a workflow command is made of: an arbitrary string almost never
// holds a joiner beside a pictograph, or `::` with a hidden character inside it.
const HOSTILE = [
	c(0x200c),
	c(0x200d),
	c(0xfe0f),
	c(0xfe00),
	c(0x202e),
	c(0x202a),
	c(0x2066),
	c(0x2067),
	c(0x2069),
	c(0x200e),
	c(0x200f),
	c(0x061c),
	c(0xe0041),
	c(0x200b),
	c(0x2060),
	c(0xfeff),
	c(0x00ad),
	c(0x2800),
	c(0x3164),
	c(0x2028),
	c(0x0b),
	c(0x85),
	c(0x07),
	c(0x00),
	c(0xffff),
	c(0xfdd0),
	String.fromCharCode(0xd83d),
	String.fromCharCode(0xdc68),
	c(0x1f468),
	c(0x1f3fd),
	c(0x2764),
	c(0x1f1fa),
	c(0x05d0),
	c(0x0645),
	c(0x094d),
	c(0xe9),
	c(0xe0b0),
	c(0x4e2d),
	c(0xa0),
	c(0x3000),
	c(0x2009),
	c(0x0d),
	"\t",
	"<U+202E>",
	"<",
	">",
	":",
	"::",
	"#",
	"##[",
	"[",
	"]",
	"add-mask",
	"error",
	"group",
	" ",
] as const;
const BREAKS = ["\n", "\r", "\r\n"] as const;
const ESCAPES = [ESC, `${ESC}[31m`, `${ESC}[`, "[0m", `${ESC}]8;;x${ESC}\\`, c(0x9b), c(0x9d)] as const;

const OneLine = Schema.Array(Schema.Union([Schema.Literals(HOSTILE), Schema.String]));
const Lines = Schema.Array(Schema.Union([Schema.Literals(HOSTILE), Schema.Literals(BREAKS), Schema.String]));
const Anything = Schema.Array(
	Schema.Union([Schema.Literals(HOSTILE), Schema.Literals(BREAKS), Schema.Literals(ESCAPES), Schema.String]),
);
const OneLineWithEscapes = Schema.Array(
	Schema.Union([Schema.Literals(HOSTILE), Schema.Literals(ESCAPES), Schema.String]),
);
const Width = Schema.Int.check(Schema.isBetween({ minimum: 12, maximum: 60 }));

const arbitrary = { runs: Depth.pick({ sample: 300, full: 10_000 }), size: 40 };
/**
 * At full depth the run counts grow 20 to 33 times, and the slowest property took 3.7 s locally, past the 5 s default
 * on a CI runner; the timeout scales with the depth.
 */
const timeout = Depth.pick({ sample: 5_000, full: 120_000 });
/** For a property that renders a document under each of the twelve combinations: twelve renders a run. */
const rendered = { runs: Depth.pick({ sample: 60, full: 1200 }), size: 40 };

/** A fixed corpus for the controls: every string of three pieces of a reduced alphabet. */
const DENSE = [
	c(0x200b),
	c(0x202e),
	c(0x2800),
	c(0x200d),
	c(0x1f468),
	c(0x4e2d),
	c(0xa0),
	c(0x0d),
	c(0x07),
	ESC,
	"[31m",
	":",
	"::",
	"##[",
	"add-mask",
	"]",
	"a",
	" ",
	"\n",
] as const;
const CORPUS: ReadonlyArray<string> = DENSE.flatMap((a) => DENSE.flatMap((b) => DENSE.map((d) => `${a}${b}${d}`)));
const counterexample = (holds: (text: string) => boolean): string | undefined => CORPUS.find((text) => !holds(text));

describe("Fmt.sanitize: properties of the three treatments", () => {
	const idempotent =
		(clean: (text: string) => string) =>
		(text: string): boolean => {
			const once = clean(text);
			return clean(once) === once;
		};

	for (const invisible of POLICIES) {
		it.prop(
			`is idempotent under ${invisible}, escape sequences and their pieces included`,
			{ pieces: Anything },
			({ pieces }) => idempotent((text) => Fmt.sanitize(text, { invisible }))(pieces.join("")),
			{ arbitrary, timeout },
		);

		it(`is idempotent under ${invisible} over the whole corpus`, () => {
			assert.isUndefined(counterexample(idempotent((text) => Fmt.sanitize(text, { invisible }))));
		});

		it.prop(
			`leaves no escape and no control character under ${invisible}, whatever two pieces are joined`,
			{ left: Anything, right: Anything },
			({ left, right }) => {
				const joined = `${Fmt.sanitize(left.join(""), { invisible })}${Fmt.sanitize(right.join(""), { invisible })}`;
				return !hasControl(joined) && Fmt.stripAnsi(joined) === joined;
			},
			{ arbitrary, timeout },
		);
	}

	it("control: stripping the sequences alone, with no control rule, is not idempotent and leaves an escape", () => {
		const stripOnly = (text: string): string => Fmt.stripAnsi(text);
		assert.isDefined(counterexample((text) => !stripOnly(text).includes(ESC)));
		assert.isDefined(counterexample(idempotent((text) => stripOnly(text).replaceAll(c(0x07), ""))));
	});
});

describe("Fmt.sanitize after CommandNeutralizer: no treatment re-arms a workflow command", () => {
	// A neutralized string is one the neutralizer leaves alone: that is what "the runner cannot read a command in
	// this" means here.
	const isNeutral = (text: string): boolean => CommandNeutralizer.text(text) === text;
	const staysNeutral =
		(clean: (text: string) => string) =>
		(text: string): boolean =>
			clean(CommandNeutralizer.text(text))
				.split(/\r\n|\r|\n/)
				.every(isNeutral);

	for (const invisible of POLICIES) {
		// No escape sequences in these: a sequence removed as a unit joins what stood either side of it, which is why
		// text is sanitised first and neutralised last. Single control characters are in.
		it.prop(
			`under ${invisible}`,
			{ pieces: Lines },
			({ pieces }) => staysNeutral((text) => Fmt.sanitize(text, { invisible }))(pieces.join("")),
			{ arbitrary, timeout },
		);

		it.prop(
			`under ${invisible}, sanitised first and neutralised last, escape sequences included`,
			{ pieces: Anything },
			({ pieces }) =>
				CommandNeutralizer.text(Fmt.sanitize(pieces.join(""), { invisible }))
					.split(/\r\n|\r|\n/)
					.every(isNeutral),
			{ arbitrary, timeout },
		);
	}

	it("holds over the corpus without its escape pieces, for every treatment", () => {
		const plain = CORPUS.filter((text) => !text.includes(ESC) && !text.includes("[31m"));
		for (const invisible of POLICIES) {
			assert.isUndefined(
				plain.find((text) => !staysNeutral((value) => Fmt.sanitize(value, { invisible }))(text)),
				invisible,
			);
		}
	});

	it("control: the corpus holds commands, so the check is not passing on text with none in it", () => {
		assert.isDefined(counterexample(isNeutral));
	});

	it("control: a treatment that took the braille blank, the neutralizer's marker, re-arms a command", () => {
		const takesTheMarker = (text: string): string => Fmt.sanitize(text).replaceAll(c(0x2800), "");
		const found = counterexample(staysNeutral(takesTheMarker));
		assert.isDefined(found);
	});

	it("control: a keep that also took the marker re-arms a command", () => {
		const keepWithoutMarker = (text: string): string =>
			Fmt.sanitize(text, { invisible: "keep" }).replaceAll(c(0x2800), "");
		assert.isDefined(counterexample(staysNeutral(keepWithoutMarker)));
	});
});

describe("the width of sanitised text is the width the kit lays out with", () => {
	const ctx = Render.contextOf({ audience: "human", color: "none", width: 100_000, glyphs: Glyphs.ascii });
	const colour = Render.contextOf({ audience: "human", color: "basic", width: 100_000, glyphs: Glyphs.ascii });
	const SENTINEL = "│";

	/** The columns the kit gave a cell: where the next column's sentinel starts in the cell's row of a table. */
	const laidOut = (text: string, invisible: InvisiblePolicy, context = ctx): number => {
		const table = Doc.table([{ header: "" }, { header: "" }], [[Doc.invisible(invisible, text), SENTINEL]]);
		const row = Fmt.stripAnsi(Render.ansi([table], context))
			.split("\n")
			.at(-1) as string;
		// Two spaces stand between the columns of a table.
		return Fmt.width(row.slice(0, row.lastIndexOf(SENTINEL))) - 2;
	};
	const agrees =
		(measure: (text: string) => number) =>
		(text: string, invisible: InvisiblePolicy): boolean =>
			measure(Fmt.sanitize(text, { invisible })) === laidOut(text, invisible);
	const oneLine = (pieces: ReadonlyArray<string>): string => pieces.join("").replaceAll(/[\r\n\u2502]/g, "");

	for (const invisible of POLICIES) {
		it.prop(
			`under ${invisible}: Fmt.width of the cleaned text, markers counted`,
			{ pieces: OneLine },
			({ pieces }) => agrees(Fmt.width)(oneLine(pieces), invisible),
			{ arbitrary, timeout },
		);
	}

	it.prop(
		"painting the markers changes no width and no text",
		{ pieces: OneLine },
		({ pieces }) => {
			const text = oneLine(pieces);
			const document = [Doc.paragraph(Doc.invisible("reveal", text)), Doc.diffText(text)];
			return (
				laidOut(text, "reveal", colour) === laidOut(text, "reveal") &&
				Fmt.stripAnsi(Render.ansi(document, colour)) === Render.plain(document, ctx)
			);
		},
		{ arbitrary, timeout },
	);

	it("control: counting characters instead of columns disagrees with the layout", () => {
		const byLength = agrees((text) => text.length);
		assert.isFalse(byLength(c(0x4e2d), "remove"));
		assert.isFalse(byLength(`${c(0x4e2d)}${c(0x202e)}`, "reveal"));
		assert.isTrue(agrees(Fmt.width)(c(0x4e2d), "remove"));
	});

	it("control: measuring the text before it is revealed misses the markers", () => {
		const text = `a${c(0x202e)}b`;
		assert.strictEqual(laidOut(text, "reveal"), 10);
		assert.notStrictEqual(Fmt.width(Fmt.sanitize(text)), laidOut(text, "reveal"));
	});
});

describe("a rendered document never cuts a marker", () => {
	const HALF = /<U\+[0-9A-F]{0,6}(?:\.\.\.)?$|<U?(?:\.\.\.)?$/;

	it.prop(
		"a truncated diff line fits its width and ends on a whole marker or outside one",
		{ pieces: OneLine, width: Width },
		({ pieces, width }) => {
			// A `<` of the text's own is no marker, so the text here has none.
			const text = pieces.join("").replaceAll(/[<>\r\n]/g, "(");
			const ctx = Render.contextOf({ audience: "human", color: "none", width, glyphs: Glyphs.ascii });
			const lines = Render.plain([Doc.diffText(text, { truncate: true })], ctx).split("\n");
			return lines.every((line) => Fmt.width(line) <= width && !HALF.test(line));
		},
		{ arbitrary, timeout },
	);

	it.prop(
		"a wrapped paragraph holds every marker whole on one line",
		{ pieces: OneLine, width: Width },
		({ pieces, width }) => {
			const text = pieces.join("").replaceAll(/[<>\r\n]/g, "(");
			const ctx = Render.contextOf({ audience: "human", color: "none", width, glyphs: Glyphs.ascii });
			const lines = Render.plain([Doc.paragraph(Doc.invisible("reveal", text))], ctx).split("\n");
			return lines.every((line) => !/<[^>]*$/.test(line) && !/^[^<]*>/.test(line.replaceAll(/<U\+[0-9A-F]+>/g, "")));
		},
		{ arbitrary, timeout },
	);

	it("control: cutting the revealed string itself, with no marker rule, leaves half a marker", () => {
		const revealed = Fmt.sanitize(`+abcdef${c(0x202e)}ghijkl`, { invisible: "reveal" });
		assert.match(Fmt.truncate(revealed, 12, { ellipsis: "..." }), HALF);
	});
});

describe("Fmt.sanitize: properties of every combination of invisible, escapes and spaces", () => {
	const idempotent =
		(clean: (text: string) => string) =>
		(text: string): boolean => {
			const once = clean(text);
			return clean(once) === once;
		};
	const cleanWith =
		(options: SanitizeOptions) =>
		(text: string): string =>
			Fmt.sanitize(text, options);
	const isNeutral = (text: string): boolean => CommandNeutralizer.text(text) === text;
	const neutralLines = (text: string): boolean => text.split(/\r\n|\r|\n/).every(isNeutral);

	it.prop(
		"each is idempotent, escape sequences and their pieces included",
		{ pieces: Anything },
		({ pieces }) => ALL_OPTIONS.every((options) => idempotent(cleanWith(options))(pieces.join(""))),
		{ arbitrary, timeout },
	);

	for (const options of ALL_OPTIONS) {
		it(`is idempotent over the whole corpus: ${nameOf(options)}`, () => {
			assert.isUndefined(counterexample(idempotent(cleanWith(options))));
		});
	}

	it("control: a cleaner that left a lone carriage return for the next pass to judge is not idempotent", () => {
		// The removal of an escape sequence between a carriage return and a line feed makes them a line end; a cleaner
		// that turned the carriage return to a space before removing the sequence gives a different answer the second
		// time only if it is applied in the other order, which is what this one does.
		const spacesFirst = (text: string): string => Fmt.sanitize(text.replace(/\r(?!\n)/g, " "));
		const text = `a${c(0x0d)}${ESC}[0m\nb`;
		assert.strictEqual(Fmt.sanitize(text), `a${c(0x0d)}\nb`);
		assert.notStrictEqual(spacesFirst(text), Fmt.sanitize(text));
	});

	it.prop(
		"each leaves no escape, no control but a line end and nothing stripAnsi would take, whatever two pieces are joined",
		{ left: Anything, right: Anything },
		({ left, right }) =>
			ALL_OPTIONS.every((options) => {
				const joined = `${Fmt.sanitize(left.join(""), options)}${Fmt.sanitize(right.join(""), options)}`;
				return !hasControl(joined) && Fmt.stripAnsi(joined) === joined && !/\r(?!\n)/.test(joined);
			}),
		{ arbitrary, timeout },
	);

	it("control: escapes kept as given are a live sequence, which the same check rejects", () => {
		const kept = `a${ESC}[31mb`;
		assert.isTrue(hasControl(kept));
		assert.notStrictEqual(Fmt.stripAnsi(kept), kept);
		assert.isFalse(hasControl(Fmt.sanitize(kept, { escapes: "reveal" })));
	});

	it.prop(
		"with escapes revealed, neutralized text stays neutral through sanitising, escape sequences included",
		{ pieces: Anything },
		({ pieces }) =>
			ALL_OPTIONS.filter((options) => options.escapes === "reveal").every((options) =>
				neutralLines(Fmt.sanitize(CommandNeutralizer.text(pieces.join("")), options)),
			),
		{ arbitrary, timeout },
	);

	it.prop(
		"each stays neutral when text is sanitised first and neutralised last",
		{ pieces: Anything },
		({ pieces }) =>
			ALL_OPTIONS.every((options) => neutralLines(CommandNeutralizer.text(Fmt.sanitize(pieces.join(""), options)))),
		{ arbitrary, timeout },
	);

	it("control: with escapes removed as units, a sequence between two colons re-arms a command; revealed, it cannot", () => {
		const hidden = `:${ESC}[0m:add-mask::x`;
		const neutralized = CommandNeutralizer.text(hidden);
		assert.isFalse(neutralLines(Fmt.sanitize(neutralized)), "the default joins the colons");
		assert.isTrue(neutralLines(Fmt.sanitize(neutralized, { escapes: "reveal" })));
		assert.include(Fmt.sanitize(neutralized, { escapes: "reveal" }), ":<U+001B>[0m:");
	});

	it.prop(
		"no combination leaves a space look-alike it was asked to reveal, or takes one it was not",
		{ pieces: Anything },
		({ pieces }) => {
			const text = pieces.join("");
			const lookalikes = (value: string): number =>
				Array.from(value).filter((char) => char !== " " && /^\p{Zs}$/u.test(char)).length;
			return ALL_OPTIONS.every((options) => {
				const out = Fmt.sanitize(text, options);
				if (options.spaces === "reveal") return lookalikes(out) === 0;
				// What survives to be kept depends on the escapes: removed, a sequence goes with everything inside it, a
				// look-alike in an OSC payload included; revealed, only its control characters are spelled out and the
				// payload stays as text.
				const kept = options.escapes === "reveal" ? text : Fmt.stripAnsi(text);
				return lookalikes(out) === lookalikes(kept);
			});
		},
		{ arbitrary, timeout },
	);

	it("keeps a look-alike inside an escape sequence's payload when the escapes are revealed, and takes it with the sequence when they are removed", () => {
		// The counterexample a full-depth run found: an OSC whose payload is a thin space.
		const osc = `${ESC}]${c(0x2009)}${c(0x07)}`;
		assert.include(Fmt.sanitize(osc, { escapes: "reveal", spaces: "keep" }), c(0x2009));
		assert.notInclude(Fmt.sanitize(osc, { escapes: "reveal", spaces: "reveal" }), c(0x2009));
		assert.strictEqual(Fmt.sanitize(osc, { escapes: "remove", spaces: "keep" }), "");
	});

	it("control: the corpus holds a look-alike, and the default keeps it", () => {
		const has = (text: string): boolean => text.includes(c(0xa0));
		assert.isDefined(counterexample((text) => !has(Fmt.sanitize(text))));
		assert.isUndefined(counterexample((text) => !has(Fmt.sanitize(text, { spaces: "reveal" }))));
	});
});

describe("the width of sanitised text is the width the kit lays out with, for every combination", () => {
	const SENTINEL = "\u2502";
	const contextOf = (options: SanitizeOptions, color: "none" | "basic") =>
		Render.contextOf({ audience: "human", color, width: 100_000, glyphs: Glyphs.ascii, ...options });

	const laidOut = (text: string, options: SanitizeOptions, color: "none" | "basic" = "none"): number => {
		const table = Doc.table([{ header: "" }, { header: "" }], [[text, SENTINEL]]);
		const row = Fmt.stripAnsi(Render.ansi([table], contextOf(options, color)))
			.split("\n")
			.at(-1) as string;
		return Fmt.width(row.slice(0, row.lastIndexOf(SENTINEL))) - 2;
	};
	const oneLine = (pieces: ReadonlyArray<string>): string => pieces.join("").replaceAll(/[\r\n\u2502]/g, "");

	it.prop(
		"Fmt.width of the cleaned text, markers counted",
		{ pieces: OneLineWithEscapes },
		({ pieces }) => {
			const text = oneLine(pieces);
			return ALL_OPTIONS.every((options) => Fmt.width(Fmt.sanitize(text, options)) === laidOut(text, options));
		},
		{ arbitrary: rendered, timeout },
	);

	it.prop(
		"painting the markers changes no width and no text",
		{ pieces: OneLineWithEscapes },
		({ pieces }) => {
			const text = oneLine(pieces);
			const document = [Doc.paragraph(text), Doc.diffText(text), Doc.verbatim(text)];
			return ALL_OPTIONS.every(
				(options) =>
					laidOut(text, options, "basic") === laidOut(text, options) &&
					Fmt.stripAnsi(Render.ansi(document, contextOf(options, "basic"))) ===
						Render.plain(document, contextOf(options, "none")),
			);
		},
		{ arbitrary: rendered, timeout },
	);

	it("control: measuring without the options a node was drawn with misses the markers", () => {
		const text = `a${ESC}[31m${c(0xa0)}b`;
		const options = { escapes: "reveal", spaces: "reveal" } as const;
		assert.strictEqual(laidOut(text, options), Fmt.width("a<U+001B>[31m<U+00A0>b"));
		assert.notStrictEqual(Fmt.width(Fmt.sanitize(text)), laidOut(text, options));
	});

	it.prop(
		"a truncated line fits its width and ends on a whole marker, whatever is revealed",
		{ pieces: OneLineWithEscapes, width: Width },
		({ pieces, width }) => {
			const text = oneLine(pieces).replaceAll(/[<>]/g, "(");
			const options = { invisible: "reveal", escapes: "reveal", spaces: "reveal" } as const;
			const ctx = Render.contextOf({ audience: "human", color: "none", width, glyphs: Glyphs.ascii });
			const lines = Render.plain([Doc.diffText(text, { truncate: true, ...options })], ctx).split("\n");
			return lines.every(
				(line) => Fmt.width(line) <= width && !/<U\+[0-9A-F]{0,6}(?:\.\.\.)?$|<U?(?:\.\.\.)?$/.test(line),
			);
		},
		{ arbitrary: rendered, timeout },
	);
});
