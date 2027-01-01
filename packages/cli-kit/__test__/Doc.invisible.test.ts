import { assert, describe, it } from "@effect/vitest";
import * as Audience from "@effected/env/Audience";
import * as RuntimeEnv from "@effected/env/RuntimeEnv";
import * as TerminalEnv from "@effected/env/TerminalEnv";
import { UntrustedText } from "@effected/kit";
import { Console, Effect, Layer, Option } from "effect";
import type { Document } from "../src/index.js";
import { CliLinks, CliPath, CliTheme, Doc, Fmt, Glyphs, Render } from "../src/index.js";
import { lineText } from "../src/ui/internal/lineText.js";
import { MultiSelect } from "../src/ui.js";
import { CliUiTest } from "../src/ui-testing.js";

// Every character under test is built from its code point number: an invisible character typed into a test file is
// one a reviewer cannot see.
const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);

const ESC = c(0x1b);
const REPLACEMENT = c(0xfffd);
const ZWJ = c(0x200d);
const HEBREW = c(0x5e9, 0x5dc, 0x5d5, 0x5dd);

/** One class of character the kit does not draw as given: what stands in the text, and what is drawn in its place. */
const HOSTILE: ReadonlyArray<readonly [name: string, given: string, drawn: string]> = [
	["right-to-left override U+202E", c(0x202e), ""],
	["left-to-right embedding U+202A", c(0x202a), ""],
	["left-to-right isolate U+2066", c(0x2066), ""],
	["pop directional isolate U+2069", c(0x2069), ""],
	["right-to-left mark U+200F on a line with no right-to-left letter", c(0x200f), ""],
	["zero-width space U+200B", c(0x200b), ""],
	["word joiner U+2060", c(0x2060), ""],
	["byte order mark U+FEFF", c(0xfeff), ""],
	["soft hyphen U+00AD", c(0xad), ""],
	["TAG letter U+E0041", c(0xe0041), ""],
	["variation selector U+FE00", c(0xfe00), ""],
	["ideographic variation selector U+E0100", c(0xe0100), ""],
	["emoji selector U+FE0F after a letter with no emoji form", c(0xfe0f), ""],
	["zero-width joiner U+200D between ASCII letters", ZWJ, ""],
	["line separator U+2028", c(0x2028), " "],
	["paragraph separator U+2029", c(0x2029), " "],
	["Hangul filler U+3164", c(0x3164), " "],
	["lone high surrogate", String.fromCharCode(0xd83d), REPLACEMENT],
	["noncharacter U+FFFF", c(0xffff), REPLACEMENT],
];

/** Text that must be drawn exactly as given: each holds a character of a class that is removed elsewhere. */
const KEPT: ReadonlyArray<readonly [name: string, text: string]> = [
	["an emoji family joined by zero-width joiners", c(0x1f468, 0x200d, 0x1f469, 0x200d, 0x1f467)],
	["a flag of two regional indicators", c(0x1f1fa, 0x1f1f8)],
	["a red heart with its emoji selector", c(0x2764, 0xfe0f)],
	[
		"a Persian word with a zero-width non-joiner",
		`${c(0x645, 0x6cc)}${c(0x200c)}${c(0x62e, 0x648, 0x627, 0x647, 0x645)}`,
	],
	["a Hebrew word followed by a right-to-left mark", `${HEBREW}${c(0x200f)}`],
	["a Devanagari conjunct held open by a joiner", c(0x0915, 0x094d, 0x200d, 0x0937)],
	["a private-use glyph of a patched terminal font", c(0xe0b0)],
	["a private-use glyph of plane 15", c(0xf0001)],
	["the braille blank", c(0x2800)],
	["a no-break space", c(0xa0)],
];

/** `given` between two words, and what must be drawn for it. */
const sample = (given: string, drawn: string): readonly [input: string, output: string] => [
	`left${given}right`,
	`left${drawn}right`,
];

const contexts = [
	Render.contextOf({ audience: "human", color: "basic", width: 80 }),
	Render.contextOf({ audience: "human", color: "none", width: 80 }),
	Render.contextOf({ audience: "agent" }),
	Render.contextOf({ audience: "ci", neutralizeWorkflowCommands: false }),
];
const renderers = [Render.plain, Render.ansi, Render.markdown, Render.githubLog] as const;

/** Every place a string enters a document, each holding `text` once. */
const documentOf = (text: string): Document => [
	Doc.heading(2, text),
	Doc.paragraph(Doc.text(text), " ", Doc.code(text)),
	Doc.list([Doc.line(text)]),
	Doc.table([{ header: text }], [[text]]),
	Doc.verbatim(text),
];
// A diff is not here: it reveals these characters where the rest removes them, which `Doc.invisibleChoice.test.ts`
// covers with every other choice of treatment.
const PLACES = 7;

const occurrences = (haystack: string, needle: string): number => haystack.split(needle).length - 1;

describe("characters a reader cannot see, or that reorder what a reader sees", () => {
	describe("a document rendered to a string", () => {
		for (const [name, given, drawn] of HOSTILE) {
			it(`${name}: every renderer draws ${drawn === "" ? "nothing" : JSON.stringify(drawn)} for it`, () => {
				const [input, output] = sample(given, drawn);
				for (const ctx of contexts) {
					for (const render of renderers) {
						const text = Fmt.stripAnsi(render(documentOf(`${input}${ESC}[31m`), ctx));
						assert.strictEqual(occurrences(text, output), PLACES, `${render.name} for ${ctx.audience}`);
						assert.notInclude(text, given, `${render.name} for ${ctx.audience}`);
						assert.notInclude(text, "[31m", "control: the escape beside it is removed too");
					}
				}
			});
		}

		for (const [name, kept] of KEPT) {
			it(`${name} is drawn as given by every renderer`, () => {
				const [input] = sample(kept, kept);
				for (const ctx of contexts) {
					for (const render of renderers) {
						const text = Fmt.stripAnsi(render(documentOf(input), ctx));
						assert.strictEqual(occurrences(text, input), PLACES, `${render.name} for ${ctx.audience}`);
					}
				}
			});
		}

		it("a table keeps its columns aligned over cells that held hidden characters", () => {
			const cells = HOSTILE.map(([, given]) => [`a${given}b`, "x"] as const);
			const drawn = Render.plain(
				[Doc.table([{ header: "cell" }, { header: "next" }], cells)],
				Render.contextOf({ audience: "human", color: "none", width: 80, glyphs: Glyphs.ascii }),
			);
			const rows = drawn.split("\n").slice(2);
			assert.lengthOf(rows, HOSTILE.length);
			// The second column starts at one offset in every row, counted in columns and in characters alike: nothing
			// left in a cell takes no column.
			assert.deepStrictEqual([...new Set(rows.map((row) => row.lastIndexOf("x")))].length, 1, drawn);
			assert.deepStrictEqual([...new Set(rows.map((row) => Fmt.width(row.slice(0, row.lastIndexOf("x")))))].length, 1);
		});
	});

	describe("Doc.print", () => {
		const printed = (audience: Audience.Kind, document: Document) =>
			Effect.gen(function* () {
				const out: Array<string> = [];
				const double: Console.Console = Object.assign(Object.create(console) as Console.Console, {
					log: (...args: ReadonlyArray<unknown>) => out.push(args.map(String).join(" ")),
					error: (...args: ReadonlyArray<unknown>) => out.push(args.map(String).join(" ")),
				});
				const terminal = TerminalEnv.layerTest({
					stdinIsTerminal: true,
					stdout: { isTerminal: true, color: "basic" },
					stderr: { isTerminal: true },
				});
				yield* Doc.print(document).pipe(
					Effect.provide(
						Layer.mergeAll(
							terminal,
							CliTheme.layer({ glyphs: "unicode" }).pipe(Layer.provide(terminal)),
							Audience.layerTest(audience),
							CliLinks.layerTest("vscode"),
							RuntimeEnv.layerTest({ ci: Option.none() }),
						),
					),
					Effect.provideService(Console.Console, double),
				);
				return Fmt.stripAnsi(out.join("\n"));
			});

		for (const [name, given, drawn] of HOSTILE) {
			it.effect(`${name}: nothing printed holds it, for a person, an agent or a CI job`, () =>
				Effect.gen(function* () {
					const [input, output] = sample(given, drawn);
					for (const audience of ["human", "agent", "ci"] as const) {
						const text = yield* printed(audience, documentOf(input));
						assert.strictEqual(occurrences(text, output), PLACES, audience);
						assert.notInclude(text, given, audience);
					}
				}),
			);
		}

		for (const [name, kept] of KEPT) {
			it.effect(`${name} is printed as given`, () =>
				Effect.gen(function* () {
					const [input] = sample(kept, kept);
					for (const audience of ["human", "agent", "ci"] as const) {
						assert.strictEqual(occurrences(yield* printed(audience, documentOf(input)), input), PLACES, audience);
					}
				}),
			);
		}
	});

	describe("a widget's row", () => {
		for (const [name, given, drawn] of HOSTILE) {
			it(`${name}: lineText, which every widget row goes through, draws the same as a document`, () => {
				const [input, output] = sample(given, drawn);
				assert.strictEqual(lineText(input), output);
			});
		}

		for (const [name, kept] of KEPT) {
			it(`${name} is kept by lineText`, () => {
				const [input] = sample(kept, kept);
				assert.strictEqual(lineText(input), input);
			});
		}

		const frameOf = (label: string) =>
			Effect.scoped(
				Effect.flatMap(
					CliUiTest.render(
						MultiSelect.screen({
							message: `Pick ${label}`,
							sections: [{ title: `T ${label}`, items: [{ key: "a", label, value: 1, detail: label }] }],
						}),
						{ color: "none" },
					),
					(screen) => screen.rawFrame,
				),
			);

		for (const [name, given, drawn] of HOSTILE) {
			it.effect(`${name}: a mounted MultiSelect draws none of it in its message, title, label or detail`, () =>
				Effect.gen(function* () {
					const [input, output] = sample(given, drawn);
					const frame = yield* frameOf(`${input}${ESC}[31m`);
					assert.strictEqual(occurrences(frame, output), 4, frame);
					assert.notInclude(frame, given);
				}),
			);
		}

		// Ink's own output grid decides how a joined sequence reaches the terminal, so the frame is pinned only for
		// text Ink writes cell by cell; `lineText` above holds the rest.
		it.effect("a mounted MultiSelect draws a private-use glyph and a flag as given", () =>
			Effect.gen(function* () {
				for (const kept of [c(0xe0b0), c(0x1f1fa, 0x1f1f8)]) {
					assert.include(yield* frameOf(`left${kept}right`), `left${kept}`);
				}
			}),
		);
	});

	describe("CliPath.shown", () => {
		for (const [name, given, drawn] of HOSTILE) {
			it(`${name}: a shown path does not hold it`, () => {
				const [input, output] = sample(given, drawn);
				assert.strictEqual(CliPath.shown("/repo", `/repo/src/${input}.ts`), `src/${output}.ts`);
				assert.strictEqual(CliPath.shown("/repo", `/elsewhere/${input}.ts`), `/elsewhere/${output}.ts`);
			});
		}

		for (const [name, kept] of KEPT) {
			it(`${name} is kept in a shown path`, () => {
				const [input] = sample(kept, kept);
				assert.strictEqual(CliPath.shown("/repo", `/repo/src/${input}.ts`), `src/${input}.ts`);
			});
		}
	});

	it("UntrustedText.line stays the stronger one-line form: it also removes what a terminal keeps", () => {
		const whole = { limit: Number.POSITIVE_INFINITY };
		assert.strictEqual(Fmt.sanitize(`a${c(0xe0b0)}b${c(0x2800)}c\nd`), `a${c(0xe0b0)}b${c(0x2800)}c\nd`);
		assert.strictEqual(UntrustedText.line(`a${c(0xe0b0)}b${c(0x2800)}c\nd`, whole), "ab c d");
		assert.strictEqual(Fmt.sanitize(`${HEBREW}${c(0x200f)}!`), `${HEBREW}${c(0x200f)}!`);
		assert.strictEqual(UntrustedText.line(`${HEBREW}${c(0x200f)}!`, whole), `${HEBREW}!`);
	});
});
