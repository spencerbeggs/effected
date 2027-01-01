import { assert, describe, it } from "@effect/vitest";
import * as Audience from "@effected/env/Audience";
import * as TerminalEnv from "@effected/env/TerminalEnv";
import { Console, Effect, Layer } from "effect";
import type { Block, RenderContextOfOptions } from "../src/index.js";
import { CliLinks, CliTheme, Doc, Glyphs, Render } from "../src/index.js";

// Every character under test is built from its code point number.
const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);
const CR = c(0x0d);
const LF = c(0x0a);
const CRLF = `${CR}${LF}`;
const MARK = "<U+000D>";

const mono = (options?: Partial<RenderContextOfOptions>) =>
	Render.contextOf({ audience: "human", color: "none", width: 80, glyphs: Glyphs.ascii, ...options });
const renderers = [Render.plain, Render.ansi, Render.markdown, Render.githubLog] as const;

describe("one carriage return at the very end of a diff's text", () => {
	// A CR LF patch whose caller took the last line feed off, and nothing else.
	const patch = `-old${CRLF}+new${CRLF} same${CRLF}`;
	const stripped = patch.replace(/\n$/, "");

	it("diffText: it is the remains of a line end, dropped and neither marked nor a space", () => {
		assert.isTrue(stripped.endsWith(`same${CR}`), "control: the text ends in a lone carriage return");
		for (const render of renderers) {
			const out = render([Doc.diffText(stripped)], mono());
			assert.notInclude(out, MARK, render.name);
			assert.notInclude(out, CR, render.name);
			assert.strictEqual(out, render([Doc.diffText(patch)], mono()), render.name);
			assert.strictEqual(out, render([Doc.diffText(`-old${LF}+new${LF} same`)], mono()), render.name);
		}
		assert.strictEqual(Render.plain([Doc.diffText(stripped)], mono()), "-old\n+new\n same");
	});

	it("diffText: under every treatment, and with a cap that still counts the lines", () => {
		for (const options of [{ invisible: "remove" }, { invisible: "keep" }, { escapes: "reveal" }] as const) {
			const out = Render.plain([Doc.diffText(stripped, options)], mono());
			assert.strictEqual(out, "-old\n+new\n same", JSON.stringify(options));
		}
		assert.strictEqual(Render.plain([Doc.diffText(stripped, { cap: 2 })], mono()), "-old\n+new\n... 1 more lines");
	});

	it("diffText: a carriage return anywhere else is still marked, a second one at the end included", () => {
		assert.strictEqual(Render.plain([Doc.diffText(`+a${CR}b${CR}`)], mono()), `+a${MARK}b`);
		assert.strictEqual(Render.plain([Doc.diffText(`+a${CR}${CR}`)], mono()), `+a${MARK}`);
		assert.strictEqual(Render.plain([Doc.diffText(`+a${CR}${LF}+b${CR}c`)], mono()), `+a\n+b${MARK}c`);
		// Before the final line feed it is a CR LF; before a final CR LF it is a carriage return of the line's own.
		assert.strictEqual(Render.plain([Doc.diffText(`+a${CR}${CRLF}`)], mono()), `+a${MARK}`);
		assert.strictEqual(Render.plain([Doc.diffText(CR)], mono()), "");
	});

	it("diff: each side drops its own, and marks any other", () => {
		for (const render of renderers) {
			const out = render([Doc.diff(`a${CRLF}b${CR}`, `a${CRLF}c${CR}`)], mono());
			assert.notInclude(out, MARK, render.name);
			assert.strictEqual(out, render([Doc.diff(`a${LF}b`, `a${LF}c`)], mono()), render.name);
		}
		assert.strictEqual(Render.plain([Doc.diff(`a${CR}b${CR}`, `c${CR}${CR}`)], mono()), `- a${MARK}b\n+ c${MARK}`);
	});

	it("verbatim and codeBlock are not diffs: theirs is a space, as before", () => {
		assert.strictEqual(Render.plain([Doc.verbatim(`a${CR}b${CR}`)], mono()), "a b");
	});
});

describe("slicing a patch and joining it again", () => {
	// The middle line ends in a carriage return of its own, before its CR LF line end.
	const patch = `+one${CRLF}+two${CR}${CRLF}+three${CRLF}`;

	it("control: the whole patch marks the line's own carriage return", () => {
		assert.strictEqual(Render.plain([Doc.diffText(patch)], mono()), `+one\n+two${MARK}\n+three`);
	});

	it("split at CR LF and joined with a line feed, the carriage return becomes a line end and its marker is gone", () => {
		const rejoined = patch.split(/\r?\n/).join(LF);
		assert.include(rejoined, `two${CRLF}+three`, "the lone carriage return now sits before a line feed");
		const out = Render.plain([Doc.diffText(rejoined)], mono());
		assert.notInclude(out, MARK);
		assert.strictEqual(out, "+one\n+two\n+three");
	});

	it("split at line feeds alone and joined with one, the text is the text it was", () => {
		const lines = patch.split(LF);
		assert.strictEqual(lines.join(LF), patch);
		// A slice of it keeps what each line held: the kept lines still show the carriage return.
		const slice = lines.slice(1, 3).join(LF);
		assert.strictEqual(Render.plain([Doc.diffText(slice)], mono()), `+two${MARK}\n+three`);
	});

	it("taking the final line break off as CR LF leaves a line's own carriage return at the end, where it is dropped", () => {
		const own = `+two${CR}${CRLF}`;
		assert.strictEqual(Render.plain([Doc.diffText(own.replace(/\r?\n$/, ""))], mono()), "+two");
		// Taking the line feed alone keeps it marked.
		assert.strictEqual(Render.plain([Doc.diffText(own.replace(/\n$/, ""))], mono()), `+two${MARK}`);
	});
});

describe("a renderer handed one block", () => {
	const block: Block = Doc.diffText(`-old${LF}+new${LF}`);

	it("renders it as a document of that block, in every renderer", () => {
		for (const render of renderers) {
			const whole = render([block], mono());
			assert.notStrictEqual(whole, "", render.name);
			assert.strictEqual(render(block, mono()), whole, render.name);
		}
		assert.strictEqual(Render.plain(Doc.diffText(`-old${LF}+new${LF}`), mono()), "-old\n+new");
		assert.strictEqual(Render.plain(Doc.diff("a", "b"), mono()), "- a\n+ b");
		assert.strictEqual(Render.plain([], mono()), "", "an empty document is still a document");
	});

	it.effect("Doc.print prints one block as it prints a document of it", () =>
		Effect.gen(function* () {
			const printed = (doc: Parameters<typeof Doc.print>[0]) =>
				Effect.gen(function* () {
					const out: Array<string> = [];
					const double: Console.Console = Object.assign(Object.create(console) as Console.Console, {
						log: (...args: ReadonlyArray<unknown>) => out.push(args.map(String).join(" ")),
					});
					yield* Doc.print(doc, { format: "plain" }).pipe(Effect.provideService(Console.Console, double));
					return out;
				});
			const whole = yield* printed([block]);
			assert.deepStrictEqual(whole, ["-old\n+new"]);
			assert.deepStrictEqual(yield* printed(block), whole);
		}).pipe(Effect.provide(services)),
	);
});

const terminal = TerminalEnv.layerTest({
	stdinIsTerminal: true,
	stdout: { isTerminal: true },
	stderr: { isTerminal: true },
});
const services = Layer.mergeAll(
	terminal,
	CliTheme.layer({ glyphs: "ascii" }).pipe(Layer.provide(terminal)),
	Audience.layerTest("agent"),
	CliLinks.layerTest("vscode"),
);
