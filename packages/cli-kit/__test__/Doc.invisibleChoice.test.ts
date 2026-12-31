import { assert, describe, it } from "@effect/vitest";
import * as CommandNeutralizer from "@effected/github-commands/CommandNeutralizer";
import { Effect } from "effect";
import { createElement } from "react";
import type { Document, InvisiblePolicy, RenderContext } from "../src/index.js";
import { Doc, Fmt, Glyphs, Render } from "../src/index.js";
import { lineText } from "../src/ui/internal/lineText.js";
import { DocView } from "../src/ui.js";
import { CliUiTest } from "../src/ui-testing.js";

// Every character under test is built from its code point number: an invisible character typed into a test file is
// one a reviewer cannot see.
const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);

const ESC = c(0x1b);
const RLO = c(0x202e);
const ZWSP = c(0x200b);
const RLI = c(0x2067);
const PDI = c(0x2069);
const HEBREW = c(0x5e9, 0x5dc, 0x5d5, 0x5dd);
const BOLD_WARNING = `${ESC}[1m${ESC}[33m`;

const human = (options?: { readonly invisible?: InvisiblePolicy; readonly width?: number }): RenderContext =>
	Render.contextOf({ audience: "human", color: "basic", width: 80, glyphs: Glyphs.ascii, ...options });
const mono = (options?: { readonly invisible?: InvisiblePolicy; readonly width?: number }): RenderContext =>
	Render.contextOf({ audience: "human", color: "none", width: 80, glyphs: Glyphs.ascii, ...options });
const renderers = [Render.plain, Render.ansi, Render.markdown, Render.githubLog] as const;

describe("Fmt.sanitize with a treatment", () => {
	it("removes by default, and the three treatments are spelled alike everywhere", () => {
		const text = `a${RLO}b${ZWSP}c`;
		assert.strictEqual(Fmt.sanitize(text), "abc");
		assert.strictEqual(Fmt.sanitize(text, {}), "abc");
		assert.strictEqual(Fmt.sanitize(text, { invisible: "remove" }), "abc");
		assert.strictEqual(Fmt.sanitize(text, { invisible: "reveal" }), "a<U+202E>b<U+200B>c");
		assert.strictEqual(Fmt.sanitize(text, { invisible: "keep" }), text);
	});

	it("removes a complete escape sequence as a unit under every treatment, and a tab is a space", () => {
		const text = `${ESC}[31mred${ESC}[0m\t${ESC}]8;;https://example.test${ESC}\\link${ESC}]8;;${ESC}\\`;
		for (const invisible of ["remove", "reveal", "keep"] as const) {
			assert.strictEqual(Fmt.sanitize(text, { invisible }), "red link", invisible);
		}
	});

	it("reveal marks a control character no sequence took; keep removes it", () => {
		assert.strictEqual(Fmt.sanitize(`a${ESC}b${c(0x07)}`, { invisible: "reveal" }), "a<U+001B>b<U+0007>");
		assert.strictEqual(Fmt.sanitize(`a${ESC}b${c(0x07)}`, { invisible: "keep" }), "ab");
	});

	it("keep cannot be used to reassemble a sequence from two pieces", () => {
		const joined = [`a${ESC}`, "[31mb"].map((part) => Fmt.sanitize(part, { invisible: "keep" })).join("");
		assert.notInclude(joined, ESC);
	});

	it("a marker counts its columns, so the width of revealed text is what a terminal shows", () => {
		assert.strictEqual(Fmt.width(Fmt.sanitize(`a${RLO}b`, { invisible: "reveal" })), 10);
		assert.strictEqual(Fmt.width(Fmt.sanitize(`a${c(0xe0041)}b`, { invisible: "reveal" })), 11);
	});
});

describe("a diff reveals by default; prose removes", () => {
	const document: Document = [
		Doc.paragraph(`prose${RLO}`),
		Doc.diffText(`-old\n+ne${ZWSP}w\n same${RLO}`),
		Doc.diff(`side${c(0x200d)}`, "side"),
		Doc.verbatim(`verbatim${RLO}`),
		Doc.codeBlock(`code${RLO}`),
	];

	it("in every string renderer", () => {
		for (const render of renderers) {
			for (const ctx of [human(), mono()]) {
				const text = Fmt.stripAnsi(render(document, ctx));
				assert.include(text, "+ne<U+200B>w", render.name);
				assert.include(text, " same<U+202E>", render.name);
				assert.include(text, "- side<U+200D>", render.name);
				assert.include(text, "+ side", render.name);
				assert.notInclude(text, "prose<", render.name);
				assert.notInclude(text, "verbatim<", render.name);
				assert.notInclude(text, "code<", render.name);
				for (const hidden of [RLO, ZWSP, c(0x200d)]) assert.notInclude(text, hidden, render.name);
			}
		}
	});

	it("control: two sides that differ by one hidden character are drawn alike once it is removed", () => {
		const alike = Render.plain([Doc.diff(`side${c(0x200d)}`, "side", { invisible: "remove" })], mono());
		assert.strictEqual(alike, "- side\n+ side");
	});

	it("a diff's own option, and the context, turn the default off", () => {
		const text = `+ne${ZWSP}w`;
		assert.strictEqual(Render.plain([Doc.diffText(text, { invisible: "remove" })], mono()), "+new");
		assert.strictEqual(Render.plain([Doc.diffText(text, { invisible: "keep" })], mono()), text);
		assert.strictEqual(Render.plain([Doc.diffText(text)], mono({ invisible: "remove" })), "+new");
		assert.strictEqual(Render.plain([Doc.diffText(text)], mono({ invisible: "keep" })), text);
	});
});

describe("the render context's default", () => {
	const document: Document = [
		Doc.heading(2, `h${RLO}`),
		Doc.paragraph(Doc.text(`t${RLO}`), " ", Doc.code(`c${RLO}`), " ", Doc.path(`p${RLO}`, "q")),
		Doc.list([Doc.line(`l${RLO}`)]),
		Doc.table([{ header: `th${RLO}` }], [[`td${RLO}`]]),
		Doc.verbatim(`v${RLO}`),
		Doc.codeBlock(`cb${RLO}`),
		Doc.diffText(`+d${RLO}`),
	];
	const PLACES = 10;
	const count = (haystack: string, needle: string): number => haystack.split(needle).length - 1;

	it("reveal marks every place text enters a document, in every renderer", () => {
		for (const render of renderers) {
			const text = Fmt.stripAnsi(render(document, human({ invisible: "reveal" })));
			// Markdown escapes the angle brackets of a marker in prose and leaves them alone in code.
			assert.strictEqual(count(text, "U+202E"), PLACES, render.name);
			assert.notInclude(text, RLO, render.name);
		}
	});

	it("keep draws every place as given, a diff included", () => {
		for (const render of renderers) {
			const text = Fmt.stripAnsi(render(document, human({ invisible: "keep" })));
			assert.strictEqual(count(text, RLO), PLACES, render.name);
			assert.notInclude(text, "U+202E", render.name);
		}
	});

	it("remove draws none, a diff included", () => {
		for (const render of renderers) {
			const text = Fmt.stripAnsi(render(document, human({ invisible: "remove" })));
			assert.notInclude(text, RLO, render.name);
			assert.notInclude(text, "U+202E", render.name);
		}
	});

	it("keep still removes escape sequences and control characters", () => {
		const text = Render.ansi([Doc.paragraph(`a${ESC}[31mb${c(0x07)}${RLO}`)], mono({ invisible: "keep" }));
		assert.strictEqual(text, `ab${RLO}`);
	});

	it("Render.context takes the same option", () => {
		const fixed = Render.contextOf({ audience: "agent", invisible: "reveal" });
		assert.strictEqual(fixed.invisible, "reveal");
		assert.isUndefined(Render.contextOf({ audience: "agent" }).invisible);
	});
});

describe("Doc.invisible: one node's own treatment", () => {
	it("wins over the context in both directions", () => {
		const mine = Doc.paragraph(Doc.invisible("keep", `mine${RLO}`), " ", `theirs${RLO}`);
		assert.strictEqual(Render.plain([mine], mono()), `mine${RLO} theirs`);
		assert.strictEqual(Render.plain([mine], mono({ invisible: "reveal" })), `mine${RLO} theirs<U+202E>`);
		const theirs = Doc.paragraph(Doc.invisible("remove", `a${RLO}`), Doc.invisible("reveal", `b${RLO}`));
		assert.strictEqual(Render.plain([theirs], mono({ invisible: "keep" })), "ab<U+202E>");
	});

	it("goes wherever inline content goes", () => {
		const kept = (text: string) => Doc.invisible("keep", text);
		const document: Document = [
			Doc.heading(2, kept(`h${RLO}`)),
			Doc.list([Doc.line(kept(`l${RLO}`))]),
			Doc.table([{ header: kept(`th${RLO}`) }], [[kept(`td${RLO}`)]]),
			Doc.paragraph(Doc.link({ url: "https://example.test" }, kept(`a${RLO}`))),
			Doc.paragraph(Doc.strong(kept(`s${RLO}`)), Doc.em(kept(`e${RLO}`))),
		];
		const text = Render.plain(document, mono());
		assert.strictEqual(text.split(RLO).length - 1, 7, text);
	});

	it("reaches text, code, a path and a file, and the content of a link, strong and emphasis", () => {
		const content = Doc.invisible(
			"reveal",
			`t${ZWSP}`,
			Doc.code(`c${ZWSP}`),
			Doc.path(`p${ZWSP}`),
			Doc.file(`/f${ZWSP}`),
			Doc.strong(`s${ZWSP}`),
			Doc.em(Doc.link({ url: "https://example.test" }, `e${ZWSP}`)),
		);
		const text = Render.plain([Doc.paragraph(content)], mono());
		assert.strictEqual(text.split("<U+200B>").length - 1, 6, text);
	});

	it("the innermost wrapper wins", () => {
		const content = Doc.invisible("remove", "a", Doc.invisible("keep", `b${ZWSP}`), `c${ZWSP}`);
		assert.strictEqual(Render.plain([Doc.paragraph(content)], mono()), `ab${ZWSP}c`);
	});

	it("never reaches a link's target", () => {
		const link = Doc.invisible("keep", Doc.link({ url: `https://example.test/${RLO}x` }, "label"));
		const markdown = Render.markdown([Doc.paragraph(link)], mono());
		assert.notInclude(markdown, RLO);
		assert.include(markdown, "https://example.test/x");
	});

	it("keeps a token, and a frozen node is not changed in place", () => {
		const node = Doc.text(`t${RLO}`, "success");
		const [wrapped] = Doc.invisible("keep", node);
		assert.deepStrictEqual(wrapped, { _tag: "Text", value: `t${RLO}`, token: "success", invisible: "keep" });
		assert.isFalse("invisible" in node);
		assert.isTrue(Object.isFrozen(wrapped));
	});

	it("the raw-text blocks take the choice as an option", () => {
		const document: Document = [
			Doc.verbatim(`v${RLO}`, { invisible: "keep" }),
			Doc.codeBlock(`c${RLO}`, undefined, { invisible: "reveal" }),
			Doc.diff(`x${RLO}`, "y", { invisible: "keep" }),
		];
		assert.strictEqual(Render.plain(document, mono()), `v${RLO}\n    c<U+202E>\n- x${RLO}\n+ y`);
	});
});

describe("a reveal marker where colour is on", () => {
	it("is bold and in the warning colour, apart from the text around it", () => {
		const text = Render.ansi([Doc.paragraph(Doc.invisible("reveal", `a${RLO}b`))], human());
		assert.strictEqual(text, `a${BOLD_WARNING}<U+202E>${ESC}[39m${ESC}[22mb`);
	});

	it("keeps its own colour inside a line a diff paints, and the line's colour resumes after it", () => {
		const text = Render.ansi([Doc.diffText(`+ne${ZWSP}w\n-ol${ZWSP}d`)], human());
		assert.strictEqual(
			text,
			[
				`${ESC}[32m+ne${ESC}[39m${BOLD_WARNING}<U+200B>${ESC}[39m${ESC}[22m${ESC}[32mw${ESC}[39m`,
				`${ESC}[31m-ol${ESC}[39m${BOLD_WARNING}<U+200B>${ESC}[39m${ESC}[22m${ESC}[31md${ESC}[39m`,
			].join("\n"),
		);
	});

	it("does not paint the same characters typed into the text", () => {
		const text = Render.ansi([Doc.paragraph(Doc.invisible("reveal", `<U+202E>${RLO}`))], human());
		assert.strictEqual(text, `<U+202E>${BOLD_WARNING}<U+202E>${ESC}[39m${ESC}[22m`);
	});

	it("is the ASCII marker alone with colour off, and for plain and markdown at any colour", () => {
		const document: Document = [Doc.paragraph(Doc.invisible("reveal", `a${RLO}b`))];
		assert.strictEqual(Render.ansi(document, mono()), "a<U+202E>b");
		assert.strictEqual(Render.plain(document, human()), "a<U+202E>b");
		assert.strictEqual(Render.githubLog(document, human()), "a<U+202E>b");
		assert.strictEqual(Render.markdown(document, human()), "a\\<U+202E\\>b");
	});

	it("is painted once inside a token of its own text, and inside strong", () => {
		const toned = Render.ansi([Doc.paragraph(Doc.invisible("reveal", Doc.text(`a${RLO}`, "success")))], human());
		assert.strictEqual(toned, `${ESC}[32ma${ESC}[39m${BOLD_WARNING}<U+202E>${ESC}[39m${ESC}[22m`);
	});

	it.effect("DocView draws the marker in a screen, painted by the screen's theme", () =>
		Effect.gen(function* () {
			const document: Document = [Doc.diffText(`+ne${ZWSP}w`), Doc.paragraph(`prose${ZWSP}`)];
			const handle = yield* CliUiTest.render(() => createElement(DocView, { doc: document }), {
				columns: 60,
				rows: 10,
			});
			const frame = yield* handle.frame;
			assert.include(frame, "[warning]<U+200B>", frame);
			assert.include(yield* handle.plainFrame, "+ne<U+200B>w");
			assert.include(yield* handle.plainFrame, "prose");
			assert.notInclude(yield* handle.rawFrame, ZWSP);
		}).pipe(Effect.scoped),
	);
});

describe("a reveal marker is never cut or wrapped inside", () => {
	it("a truncated diff line drops the whole marker and puts the ellipsis beside it", () => {
		const document = (truncate: boolean): Document => [Doc.diffText(`+abcdef${RLO}ghijklmnop`, { truncate })];
		for (let width = 2; width <= 26; width++) {
			const line = Render.plain(document(true), mono({ width }));
			assert.isAtMost(Fmt.width(line), width, `width ${width}`);
			assert.notMatch(line, /<[^>]*$/, `width ${width}: ${line}`);
			assert.notMatch(line, /<[^>]*\.\.\.$/, `width ${width}: ${line}`);
		}
		assert.strictEqual(Render.plain(document(true), mono({ width: 15 })), "+abcdef...");
		assert.strictEqual(Render.plain(document(true), mono({ width: 18 })), "+abcdef<U+202E>...");
	});

	it("a wrapped paragraph breaks before or after a marker", () => {
		const text = `aaaa${RLO}bbbb${ZWSP}cccc${RLO}dddd`;
		for (let width = 1; width <= 40; width++) {
			const lines = Render.plain([Doc.paragraph(Doc.invisible("reveal", text))], mono({ width })).split("\n");
			assert.strictEqual(lines.join(""), "aaaa<U+202E>bbbb<U+200B>cccc<U+202E>dddd", `width ${width}`);
			for (const line of lines) {
				assert.notMatch(line, /<[^>]*$/, `width ${width}: ${line}`);
				assert.notMatch(line, /^[^<]*>/, `width ${width}: ${line}`);
			}
		}
	});

	it("a table counts a marker's columns", () => {
		const table = Doc.table(
			[{ header: "cell" }, { header: "next" }],
			[
				[Doc.invisible("reveal", `a${RLO}b`), "x"],
				["plain text", "x"],
			],
		);
		const rows = Render.plain([table], mono()).split("\n").slice(2);
		assert.deepStrictEqual(
			rows.map((row) => row.lastIndexOf("x")),
			[rows[0]?.lastIndexOf("x"), rows[0]?.lastIndexOf("x")],
		);
		assert.include(rows[0] as string, "a<U+202E>b");
	});
});

describe("a marker in the renderers that escape", () => {
	it("markdown escapes its angle brackets in prose, so it is text and never an autolink or a tag", () => {
		const text = Render.markdown([Doc.paragraph(Doc.invisible("reveal", `a${RLO}b`))], mono());
		assert.strictEqual(text, "a\\<U+202E\\>b");
	});

	it("markdown leaves it literal inside a code span and a fence, where nothing is read", () => {
		const text = Render.markdown(
			[Doc.paragraph(Doc.invisible("reveal", Doc.code(`a${RLO}`))), Doc.diffText(`+a${RLO}`)],
			mono(),
		);
		assert.strictEqual(text, "`a<U+202E>`\n\n```diff\n+a<U+202E>\n```");
	});

	it("a marker in a table cell does not end the cell", () => {
		const text = Render.markdown([Doc.table([{ header: "h" }], [[Doc.invisible("reveal", `a${RLO}|b`)]])], mono());
		assert.include(text, "| a\\<U+202E\\>\\|b |");
	});

	it("the GitHub log's output stays neutral with markers in it, and a marker cannot complete a command", () => {
		const ci = Render.contextOf({ audience: "ci", invisible: "reveal" });
		for (const text of [`:${ZWSP}:add-mask::x`, `#${RLO}#[error]x`, `::error::a${RLO}`, `##[${c(0x2028)}group]x`]) {
			const out = Render.githubLog([Doc.paragraph(text), Doc.verbatim(text), Doc.diffText(text)], ci);
			for (const line of out.split("\n")) {
				assert.strictEqual(CommandNeutralizer.text(line), line, JSON.stringify(line));
			}
			assert.include(out, "<U+");
		}
	});

	it("an annotation always removes, whatever the context", () => {
		const out = Render.githubLog(
			[Doc.annotation({ level: "warning", title: `t${RLO}` }, `m${RLO}`)],
			Render.contextOf({ audience: "ci", invisible: "keep" }),
		);
		assert.notInclude(out, RLO);
		assert.notInclude(out, "U+202E");
	});
});

describe("bidi isolates in a document", () => {
	const reordering = `${HEBREW} ${RLI}123 abc${PDI}`;

	it("a balanced pair on a right-to-left line is removed by default and its text kept in stored order", () => {
		assert.strictEqual(Render.plain([Doc.paragraph(reordering)], mono()), `${HEBREW} 123 abc`);
	});

	it("is marked by reveal, both ends", () => {
		assert.strictEqual(
			Render.plain([Doc.paragraph(Doc.invisible("reveal", reordering))], mono()),
			`${HEBREW} <U+2067>123 abc<U+2069>`,
		);
	});

	it("is drawn as given for text the program vouches for", () => {
		assert.strictEqual(Render.plain([Doc.paragraph(Doc.invisible("keep", reordering))], mono()), reordering);
	});

	it("control: kept, a cut can leave an isolate with no end, which is why the default does not keep one", () => {
		const cut = Render.plain(
			[Doc.diffText(`+${RLI}abcdefghij${PDI}`, { truncate: true, invisible: "keep" })],
			mono({ width: 8 }),
		);
		assert.include(cut, RLI);
		assert.notInclude(cut, PDI);
	});
});

describe("a widget row is never exempt", () => {
	it("lineText removes, with no option to keep or reveal", () => {
		assert.strictEqual(lineText(`a${RLO}b${ZWSP}${RLI}c${PDI}`), "abc");
		assert.strictEqual(lineText.length, 1);
	});

	it("a right-to-left label keeps its letters, its joiners and a direction mark without one", () => {
		const label = `${HEBREW}${c(0x200f)} ${c(0x645, 0x6cc)}${c(0x200c)}${c(0x62e)}`;
		assert.strictEqual(lineText(label), label);
		assert.strictEqual(lineText(`${RLI}${label}${PDI}`), label);
	});
});
