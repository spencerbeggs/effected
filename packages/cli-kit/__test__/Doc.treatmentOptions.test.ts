import { assert, describe, it } from "@effect/vitest";
import * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";
import { Effect } from "effect";
import { createElement } from "react";
import type { Block, Document, RenderContextOfOptions } from "../src/index.js";
import { CliPath, Doc, Fmt, Glyphs, Render } from "../src/index.js";
import { lineText } from "../src/ui/internal/lineText.js";
import { DocView } from "../src/ui.js";
import { CliUiTest } from "../src/ui-testing.js";

// Every character under test is built from its code point number: a control or an odd space typed into a test file
// is one a reviewer cannot see.
const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);

const ESC = c(0x1b);
const BEL = c(0x07);
const CR = c(0x0d);
const LF = c(0x0a);
const NBSP = c(0xa0);
const IDEOGRAPHIC = c(0x3000);
const RLO = c(0x202e);
const BOLD_WARNING = `${ESC}[1m${ESC}[33m`;
const MARKED = `${ESC}[39m${ESC}[22m`;

const mono = (options?: Partial<RenderContextOfOptions>) =>
	Render.contextOf({ audience: "human", color: "none", width: 80, glyphs: Glyphs.ascii, ...options });
const human = (options?: Partial<RenderContextOfOptions>) =>
	Render.contextOf({ audience: "human", color: "basic", width: 80, glyphs: Glyphs.ascii, ...options });
const renderers = [Render.plain, Render.ansi, Render.markdown, Render.githubLog] as const;
const linesOf = (text: string): ReadonlyArray<string> => text.split("\n");

describe("a carriage return that is not part of a CR LF line end", () => {
	it("is a space wherever text is sanitised: what follows it cannot overwrite the start of the line", () => {
		const spoof = `safe text${CR}EVIL`;
		assert.strictEqual(Fmt.sanitize(spoof), "safe text EVIL");
		assert.strictEqual(Fmt.sanitize(spoof, { invisible: "keep" }), "safe text EVIL");
		assert.strictEqual(lineText(spoof), "safe text EVIL");
		const document: Document = [
			Doc.paragraph(spoof),
			Doc.heading(2, spoof),
			Doc.list([Doc.line(spoof)]),
			Doc.table([{ header: "h" }], [[spoof]]),
			Doc.verbatim(spoof),
			Doc.codeBlock(spoof),
			Doc.diffText(spoof, { invisible: "remove" }),
			Doc.diff(spoof, "x", { invisible: "remove" }),
		];
		for (const render of renderers) {
			const out = render(document, mono());
			assert.notInclude(out, CR, render.name);
			assert.strictEqual(out.split("safe text EVIL").length - 1, 8, `${render.name}: ${JSON.stringify(out)}`);
		}
	});

	it("control: the text itself would move a terminal's cursor to the start of the line", () => {
		assert.include(`safe text${CR}EVIL`, CR);
		assert.notInclude(Fmt.sanitize(`safe text${CR}EVIL`), CR);
	});

	it("as a CR LF line end it is a line end, kept by Fmt.sanitize and one break in a document", () => {
		assert.strictEqual(Fmt.sanitize(`a${CR}${LF}b`), `a${CR}${LF}b`);
		for (const render of [Render.plain, Render.ansi, Render.githubLog]) {
			assert.strictEqual(render([Doc.verbatim(`a${CR}${LF}b${CR}${LF}`)], mono()), "a\nb", render.name);
		}
	});

	it("is marked where a diff reveals, and the CR of a CR LF line end is not", () => {
		const patch = `-a${CR}${LF}+a${CR}b${CR}${LF} c${CR}${CR}`;
		// The very last carriage return is what is left of a line end (Doc.diffLineEnds.test.ts); the one before it is marked.
		assert.strictEqual(Render.plain([Doc.diffText(patch)], mono()), "-a\n+a<U+000D>b\n c<U+000D>");
		assert.strictEqual(
			Render.ansi([Doc.diffText(`+a${CR}b`)], human()),
			`${ESC}[32m+a${ESC}[39m${BOLD_WARNING}<U+000D>${MARKED}${ESC}[32mb${ESC}[39m`,
		);
	});
});

describe("the lines a raw-text block draws are the lines its text has", () => {
	const SIXTY = CR.repeat(60);
	// Three lines by any count of line feeds; the middle one holds sixty carriage returns.
	const patch = ` context${LF}+added${SIXTY}line${LF}-removed`;
	const ODD_BREAKS = [0x0b, 0x0c, 0x85, 0x2028, 0x2029, 0x0d].map((cp) => c(cp).repeat(20)).join("x");

	const blocks: ReadonlyArray<readonly [string, (text: string) => Block, number]> = [
		["diffText", (text) => Doc.diffText(text), 0],
		["diffText, removing", (text) => Doc.diffText(text, { invisible: "remove" }), 0],
		["diffText, keeping", (text) => Doc.diffText(text, { invisible: "keep" }), 0],
		["diffText, truncating", (text) => Doc.diffText(text, { truncate: true }), 0],
		["diffText, escapes revealed", (text) => Doc.diffText(text, { escapes: "reveal" }), 0],
		["verbatim", (text) => Doc.verbatim(text), 0],
		["codeBlock", (text) => Doc.codeBlock(text), 0],
		// One side of a diff: the other side is one more line.
		["diff", (text) => Doc.diff(text, "x"), 1],
	];

	for (const [name, block, extra] of blocks) {
		it(`${name}: sixty carriage returns in one line add no line, in any renderer`, () => {
			for (const render of [Render.plain, Render.ansi, Render.githubLog]) {
				for (const ctx of [mono({ width: 100_000 }), human({ width: 100_000 })]) {
					assert.lengthOf(linesOf(render([block(patch)], ctx)), 3 + extra, render.name);
				}
			}
			// Markdown wraps the block in a fence: two more lines.
			assert.lengthOf(linesOf(Render.markdown([block(patch)], mono())), 3 + extra + 2);
		});

		it(`${name}: no other odd line break splits a line either`, () => {
			const text = `one${ODD_BREAKS}${LF}two`;
			for (const render of [Render.plain, Render.ansi, Render.githubLog]) {
				assert.lengthOf(linesOf(render([block(text)], mono({ width: 100_000 }))), 2 + extra, render.name);
			}
		});
	}

	it("control: split at every carriage return, the same patch is sixty lines more", () => {
		assert.lengthOf(patch.split(/\r\n|\r|\n/), 63);
		assert.lengthOf(patch.split(LF), 3);
	});

	it("cap counts the lines drawn: a capped diff of sixty carriage returns is the cap and its note", () => {
		const many = Array.from({ length: 10 }, (_, index) => `+line ${index}${SIXTY}`).join(LF);
		for (const render of [Render.plain, Render.ansi, Render.githubLog]) {
			const out = linesOf(render([Doc.diffText(many, { cap: 4 })], mono({ width: 100_000 })));
			assert.lengthOf(out, 5, render.name);
			assert.match(out[4] as string, /6 more lines/);
		}
		const sides = linesOf(Render.plain([Doc.diff(many, many, { cap: 4 })], mono({ width: 100_000 })));
		assert.lengthOf(sides, 10);
	});

	it.effect("DocView draws as many rows as the patch has lines", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				() => createElement(DocView, { doc: [Doc.diffText(patch, { truncate: true })] }),
				{ columns: 40, rows: 20, color: "none" },
			);
			const frame = (yield* handle.plainFrame).replace(/\n+$/, "");
			assert.lengthOf(linesOf(frame), 3, frame);
			assert.notInclude(yield* handle.rawFrame, CR.repeat(2));
		}).pipe(Effect.scoped),
	);
});

describe("escapes: reveal", () => {
	const coloured = `+${ESC}[31mred${ESC}[0m`;

	it("Fmt.sanitize marks the ESC and leaves the rest of the sequence as text, under every invisible treatment", () => {
		for (const invisible of ["remove", "reveal", "keep"] as const) {
			assert.strictEqual(
				Fmt.sanitize(coloured, { invisible, escapes: "reveal" }),
				"+<U+001B>[31mred<U+001B>[0m",
				invisible,
			);
		}
	});

	it("control: by default the sequence is removed whole, and reveal alone does not show it", () => {
		assert.strictEqual(Fmt.sanitize(coloured), "+red");
		assert.strictEqual(Fmt.sanitize(coloured, { invisible: "reveal" }), "+red");
		assert.strictEqual(Render.plain([Doc.diffText(coloured)], mono()), "+red");
	});

	it("marks an OSC hyperlink with its terminator, and a C1 introducer", () => {
		assert.strictEqual(
			Fmt.sanitize(`${ESC}]8;;https://example.test${BEL}link${ESC}]8;;${ESC}\\`, { escapes: "reveal" }),
			"<U+001B>]8;;https://example.test<U+0007>link<U+001B>]8;;<U+001B>\\",
		);
		assert.strictEqual(Fmt.sanitize(`${c(0x9b)}31mx`, { escapes: "reveal" }), "<U+009B>31mx");
	});

	it("leaves no escape, no control and nothing a terminal acts on", () => {
		const out = Fmt.sanitize(`${coloured}${ESC}]0;title${BEL}${c(0x9b)}2J${ESC}c${c(0x08)}`, { escapes: "reveal" });
		assert.notInclude(out, ESC);
		assert.strictEqual(Fmt.stripAnsi(out), out);
		assert.notMatch(out, /[^\n -~]/);
	});

	it("a tab is still a space, a line feed a line end", () => {
		assert.strictEqual(Fmt.sanitize(`a\tb${LF}c`, { escapes: "reveal" }), `a b${LF}c`);
	});

	it("a raw-text block takes it, and the context sets it for every node", () => {
		assert.strictEqual(
			Render.plain([Doc.diffText(coloured, { escapes: "reveal" })], mono()),
			"+<U+001B>[31mred<U+001B>[0m",
		);
		assert.strictEqual(
			Render.plain([Doc.verbatim(coloured, { escapes: "reveal" })], mono()),
			"+<U+001B>[31mred<U+001B>[0m",
		);
		assert.strictEqual(
			Render.plain([Doc.codeBlock(coloured, undefined, { escapes: "reveal" })], mono()),
			"    +<U+001B>[31mred<U+001B>[0m",
		);
		assert.strictEqual(
			Render.plain([Doc.diff(coloured, "x", { escapes: "reveal" })], mono()),
			"- +<U+001B>[31mred<U+001B>[0m\n+ x",
		);
		const everywhere = Render.plain(
			[Doc.paragraph(coloured), Doc.table([{ header: "h" }], [[coloured]]), Doc.diffText(coloured)],
			mono({ escapes: "reveal" }),
		);
		assert.strictEqual(everywhere.split("<U+001B>[31mred<U+001B>[0m").length - 1, 3, everywhere);
	});

	it("a node's own choice wins over the context", () => {
		assert.strictEqual(
			Render.plain([Doc.diffText(coloured, { escapes: "remove" })], mono({ escapes: "reveal" })),
			"+red",
		);
	});

	it("ansi paints the marker and writes the sequence's own text unpainted beside it: the colour it asked for is not applied", () => {
		const out = Render.ansi([Doc.verbatim(`a${ESC}[31mb`, { escapes: "reveal" })], human());
		assert.strictEqual(out, `a${BOLD_WARNING}<U+001B>${MARKED}[31mb`);
	});

	it("markdown escapes the bracket of a revealed sequence in prose and leaves a fence literal", () => {
		const out = Render.markdown([Doc.paragraph(`a${ESC}[31mb`), Doc.diffText(coloured)], mono({ escapes: "reveal" }));
		assert.strictEqual(out, "a\\<U+001B\\>\\[31mb\n\n```diff\n+<U+001B>[31mred<U+001B>[0m\n```");
	});

	it("the GitHub log stays neutral: a sequence that stood inside a command's colons no longer joins them", () => {
		const ci = Render.contextOf({ audience: "ci", escapes: "reveal" });
		for (const text of [`:${ESC}[0m:add-mask::x`, `#${ESC}[1m#[error]x`, `${ESC}[0m::error::x`]) {
			const out = Render.githubLog([Doc.paragraph(text), Doc.verbatim(text), Doc.diffText(text)], ci);
			for (const line of linesOf(out)) assert.strictEqual(CommandNeutralizer.text(line), line, JSON.stringify(line));
			assert.include(out, "<U+001B>");
		}
	});

	it("Doc.print's option reaches the renderer's context", () => {
		assert.strictEqual(Render.contextOf({ audience: "agent", escapes: "reveal", spaces: "reveal" }).escapes, "reveal");
		assert.isUndefined(Render.contextOf({ audience: "agent" }).escapes);
		assert.isUndefined(Render.contextOf({ audience: "agent" }).spaces);
	});
});

describe("space look-alikes", () => {
	const LOOKALIKES = [
		0xa0, 0x1680, 0x2000, 0x2001, 0x2002, 0x2003, 0x2004, 0x2005, 0x2006, 0x2007, 0x2008, 0x2009, 0x200a, 0x202f,
		0x205f, 0x3000,
	];

	it("a diff marks each one by default, so a line that swapped a space for one does not read as unchanged", () => {
		assert.strictEqual(Render.plain([Doc.diffText(`-a b\n+a${NBSP}b`)], mono()), "-a b\n+a<U+00A0>b");
		assert.strictEqual(Render.plain([Doc.diff("a b", `a${IDEOGRAPHIC}b`)], mono()), "- a b\n+ a<U+3000>b");
		for (const cp of LOOKALIKES) {
			assert.strictEqual(
				Render.plain([Doc.diffText(`+a${c(cp)}b`)], mono()),
				`+a<U+${cp.toString(16).toUpperCase().padStart(4, "0")}>b`,
				cp.toString(16),
			);
		}
	});

	it("control: kept, the two lines of that diff are drawn alike", () => {
		const out = Render.plain([Doc.diffText(`-a b\n+a${NBSP}b`, { spaces: "keep" })], mono());
		assert.strictEqual(out.replaceAll(NBSP, " "), "-a b\n+a b");
		assert.include(out, NBSP);
	});

	it("prose, a verbatim block and Fmt.sanitize keep them: they are visible layout", () => {
		const text = `a${NBSP}b${IDEOGRAPHIC}c`;
		assert.strictEqual(Fmt.sanitize(text), text);
		assert.strictEqual(Fmt.sanitize(text, { invisible: "reveal" }), text);
		assert.strictEqual(Render.plain([Doc.paragraph(text), Doc.verbatim(text)], mono()), `${text}\n${text}`);
		assert.strictEqual(Render.plain([Doc.paragraph(Doc.invisible("reveal", text))], mono()), text);
	});

	it("a diff that does not reveal keeps them, unless it says otherwise", () => {
		const text = `+a${NBSP}b`;
		assert.strictEqual(Render.plain([Doc.diffText(text, { invisible: "remove" })], mono()), text);
		assert.strictEqual(Render.plain([Doc.diffText(text, { invisible: "keep" })], mono()), text);
		assert.strictEqual(Render.plain([Doc.diffText(text)], mono({ invisible: "remove" })), text);
		assert.strictEqual(
			Render.plain([Doc.diffText(text, { invisible: "remove", spaces: "reveal" })], mono()),
			"+a<U+00A0>b",
		);
	});

	it("the option is on Fmt.sanitize, every raw-text block and the context", () => {
		const text = `a${NBSP}b`;
		assert.strictEqual(Fmt.sanitize(text, { spaces: "reveal" }), "a<U+00A0>b");
		assert.strictEqual(Fmt.sanitize(`a${RLO}${NBSP}b`, { spaces: "reveal" }), "a<U+00A0>b");
		assert.strictEqual(Fmt.sanitize(`a${RLO}${NBSP}b`, { invisible: "keep", spaces: "reveal" }), `a${RLO}<U+00A0>b`);
		assert.strictEqual(Render.plain([Doc.verbatim(text, { spaces: "reveal" })], mono()), "a<U+00A0>b");
		assert.strictEqual(Render.plain([Doc.codeBlock(text, undefined, { spaces: "reveal" })], mono()), "    a<U+00A0>b");
		assert.strictEqual(
			Render.plain([Doc.paragraph(text), Doc.table([{ header: "h" }], [[text]])], mono({ spaces: "reveal" })),
			"a<U+00A0>b\nh\n----------\na<U+00A0>b",
		);
		assert.strictEqual(Render.plain([Doc.diffText(`+${text}`)], mono({ spaces: "keep" })), `+${text}`);
	});

	it("an ordinary space, an indent and a tab's space are never marked", () => {
		assert.strictEqual(Render.plain([Doc.diffText("+  a  b\n \tc")], mono()), "+  a  b\n  c");
	});

	it("the marker is painted like any other, and is one cell a cut never splits", () => {
		assert.strictEqual(
			Render.ansi([Doc.diffText(`+a${NBSP}b`)], human()),
			`${ESC}[32m+a${ESC}[39m${BOLD_WARNING}<U+00A0>${MARKED}${ESC}[32mb${ESC}[39m`,
		);
		for (let width = 2; width <= 14; width++) {
			const line = Render.plain([Doc.diffText(`+abc${NBSP}defgh`, { truncate: true })], mono({ width }));
			assert.isAtMost(Fmt.width(line), width);
			assert.notMatch(line, /<[^>]*(?:\.\.\.)?$/, line);
		}
	});
});

describe("CliPath.shown with strict", () => {
	const strict = { strict: true } as const;

	it("removes private-use code points and turns a blank filler and a space look-alike into a space", () => {
		const name = `a${c(0xe0b0)}b${c(0x2800)}c${NBSP}d${IDEOGRAPHIC}e`;
		assert.strictEqual(CliPath.shown("/repo", `/repo/${name}`, strict), "ab c d e");
		assert.strictEqual(CliPath.shown("/repo", `/repo/${name}`), name, "control: without it they are drawn as given");
	});

	it("keeps ordinary spaces where they stand, runs of them and the ones at an end", () => {
		assert.strictEqual(CliPath.shown("/repo", "/repo/a  b/ c ", strict), "a  b/ c ");
		assert.strictEqual(CliPath.shown("/repo", "/repo/a  b/ c "), "a  b/ c ");
	});

	it("still removes what shown always removes, and is one line", () => {
		const name = `a${ESC}[31m${RLO}b${LF}c${CR}d\te`;
		assert.strictEqual(CliPath.shown("/repo", `/repo/${name}`, strict), "abcd e");
		assert.strictEqual(CliPath.shown("/repo", `/repo/${name}`), "abcd e");
	});

	it("cuts only when a limit is given, and the limit means nothing without strict", () => {
		const long = `/repo/${"a".repeat(600)}`;
		assert.lengthOf(CliPath.shown("/repo", long, strict), 600);
		assert.lengthOf(CliPath.shown("/repo", long, { strict: true, limit: 20 }), 20);
		assert.lengthOf(CliPath.shown("/repo", long, { limit: 20 }), 600);
	});

	it("keeps what a name is made of: letters of any script, an emoji sequence, a path outside the base", () => {
		const name = `${c(0x5e9, 0x5dc, 0x5d5, 0x5dd)}-${c(0x1f468, 0x200d, 0x1f469)}-${c(0xe9)}`;
		assert.strictEqual(CliPath.shown("/repo", `/repo/${name}`, strict), name);
		assert.strictEqual(CliPath.shown("/repo", "/etc/hosts", strict), "/etc/hosts");
		assert.strictEqual(CliPath.shown("/repo", "/repo", strict), ".");
	});

	it("is unchanged by a second pass and is text UntrustedText.line leaves alone", () => {
		const once = CliPath.shown("/repo", `/repo/a${c(0xe0b0)}${NBSP} b${c(0x200b)}`, strict);
		assert.strictEqual(CliPath.shown("/", once, strict), once);
	});
});
