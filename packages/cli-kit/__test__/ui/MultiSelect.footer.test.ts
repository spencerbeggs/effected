import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { Fmt } from "../../src/index.js";
import type { MultiSelectSection } from "../../src/ui.js";
import { MultiSelect } from "../../src/ui.js";
import { CliUiTest } from "../../src/ui-testing.js";

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const OSC8 = `${ESC}]8`;
/** A colour, a hyperlink whose target differs from its label, and a second line. */
const HOSTILE = `x${ESC}[31mRED${ESC}[0m ${OSC8};;https://evil.example${BEL}link${OSC8};;${BEL}\nSECOND`;

const twelve: ReadonlyArray<MultiSelectSection<number>> = [
	{
		title: "Concepts",
		items: Array.from({ length: 12 }, (_, index) => ({ key: `c${index}`, label: `concept ${index}`, value: index })),
	},
];

const linesOf = (frame: string): ReadonlyArray<string> => frame.trimEnd().split("\n");

describe("MultiSelect footer", () => {
	it.effect("control: a trailing item-less section is a header that scrolls, gone from a 12-item list at 10 rows", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({
					message: "Verify which?",
					sections: [...twelve, { title: "notes: refused", items: [] }],
					height: 50,
				}),
				{ columns: 60, rows: 10, color: "none" },
			);
			assert.notInclude(yield* handle.plainFrame, "notes: refused");
			yield* handle.press("end");
			assert.include(yield* handle.plainFrame, "notes: refused", "it is reached at the end of the list");
			yield* handle.press("home");
			assert.notInclude(yield* handle.plainFrame, "notes: refused", "and scrolls away again");
		}).pipe(Effect.scoped),
	);

	it.effect("footer lines stay under the list, above the help, wherever the list is scrolled", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({
					message: "Verify which?",
					sections: twelve,
					height: 50,
					footer: ["notes: refused", "wiki: nothing to verify"],
				}),
				{ columns: 60, rows: 10, color: "none" },
			);
			yield* handle.press("pagedown", "end", "up", "home");
			const frames = yield* handle.frames;
			assert.isAbove(frames.length, 3);
			for (const frame of frames) {
				const lines = linesOf(frame);
				assert.isAtMost(lines.length, 9, frame);
				assert.deepStrictEqual(lines.slice(-3, -1), ["notes: refused", "wiki: nothing to verify"], frame);
				assert.include(lines.at(-1) ?? "", "esc cancel", "the help line is last");
				assert.isTrue(
					lines.some((line) => line.startsWith("→")),
					"the highlighted row is drawn",
				);
			}
		}).pipe(Effect.scoped),
	);

	it.effect("the footer is muted, and the cursor never stops on it", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({ message: "Verify which?", sections: twelve, height: 50, footer: ["notes: refused"] }),
			);
			assert.include(yield* handle.frame, "[muted]notes: refused[/muted]");
			yield* handle.press("end", "down", "down", "space", "enter");
			assert.deepStrictEqual(yield* handle.result, [11]);
		}).pipe(Effect.scoped),
	);

	it.effect("a footer taller than a quarter of the terminal is cut to it, its last line a count", () =>
		Effect.gen(function* () {
			const footer = Array.from({ length: 7 }, (_, index) => `bundle ${index}: refused`);
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({ message: "Verify which?", sections: twelve, height: 50, footer }),
				{ columns: 60, rows: 17, color: "none" },
			);
			// 16 usable rows: four footer lines, the last a count of the four lines not shown.
			const lines = linesOf(yield* handle.plainFrame);
			yield* handle.type("q");
			assert.isAtMost(lines.length, 16);
			assert.deepStrictEqual(lines.slice(-5, -1), [
				"bundle 0: refused",
				"bundle 1: refused",
				"bundle 2: refused",
				"4 more not shown",
			]);
			const small = yield* CliUiTest.render(
				MultiSelect.screen({ message: "Verify which?", sections: twelve, height: 50, footer }),
				{ columns: 60, rows: 6, color: "none" },
			);
			const few = linesOf(yield* small.plainFrame);
			assert.isAtMost(few.length, 5);
			assert.strictEqual(few.at(-2), "7 more not shown", "one line at least, and it is the count");
			assert.isTrue(
				few.some((line) => line.startsWith("→")),
				few.join(" / "),
			);
		}).pipe(Effect.scoped),
	);

	it.effect("an empty footer draws nothing", () =>
		Effect.gen(function* () {
			// One screen at a time: each frame is read in its own scope, so the second mount does not wait on the first.
			const rawOf = (footer?: ReadonlyArray<string>) =>
				Effect.scoped(
					Effect.flatMap(
						CliUiTest.render(
							MultiSelect.screen({ message: "Pick", sections: twelve, ...(footer === undefined ? {} : { footer }) }),
							{ columns: 60, rows: 10 },
						),
						(handle) => handle.rawFrame,
					),
				);
			const none = yield* rawOf();
			assert.include(none, "concept 0", "control: the frame was drawn");
			assert.strictEqual(yield* rawOf([]), none);
		}),
	);

	it.effect("hostile footer text: no escape, no hyperlink, one line each, cut to the width by cells", () =>
		Effect.gen(function* () {
			const long = `${"long ".repeat(40)}end`;
			const wide = "日本語".repeat(30);
			const screen = MultiSelect.screen({ message: "Pick", sections: twelve, footer: [HOSTILE, long, wide] });
			const none = yield* CliUiTest.render(screen, { color: "none", columns: 40, rows: 24 });
			const raw = yield* none.rawFrame;
			assert.notInclude(raw, ESC, "no escape byte at colour none");
			const lines = linesOf(raw);
			assert.lengthOf(lines, 1 + 10 + 3 + 1, "each footer line is one row: message, ten list rows, three, help");
			for (const line of lines) {
				assert.isAtMost(Fmt.width(line), 39, line);
				assert.notMatch(line, /^\s*SECOND/, "the second line was folded onto the first");
			}
			assert.include(raw, "xRED link SECOND");
			assert.isTrue(lines.at(-3)?.endsWith("…"), "the long line is cut");
			assert.isTrue(lines.at(-2)?.startsWith("日本語") && lines.at(-2)?.endsWith("…"), "the wide line is cut");
			yield* none.type("q");
			const coloured = yield* CliUiTest.render(screen, { color: "truecolor", columns: 40, rows: 24 });
			const painted = yield* coloured.rawFrame;
			assert.include(painted, "xRED", "control: the coloured frame was drawn");
			assert.notInclude(painted, OSC8, "no hyperlink planted by data");
		}).pipe(Effect.scoped),
	);
});
