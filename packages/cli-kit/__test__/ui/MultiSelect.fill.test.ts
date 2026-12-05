import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { Text } from "ink";
import { createElement } from "react";
import type { MultiSelectSection, PinnedFit } from "../../src/ui.js";
import { MultiSelect, Select, Viewport } from "../../src/ui.js";
import { CliUiTest } from "../../src/ui-testing.js";

const thirty: ReadonlyArray<MultiSelectSection<number>> = [
	{
		title: "Concepts",
		items: Array.from({ length: 30 }, (_, index) => ({ key: `c${index}`, label: `concept ${index}`, value: index })),
	},
];

const linesOf = (frame: string): ReadonlyArray<string> => frame.trimEnd().split("\n");
/** The list's own lines in a frame: the header and the item rows. */
const listOf = (lines: ReadonlyArray<string>): ReadonlyArray<string> =>
	lines.filter((line) => line === "Concepts" || /^(→| ) ◯ concept/.test(line));

describe("MultiSelect height", () => {
	it.effect("control: a footer with no aside and no height shows ten list lines on a tall terminal", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({ message: "Pick", sections: thirty, footer: ["notes: refused"] }),
				{ columns: 60, rows: 30, color: "none" },
			);
			assert.lengthOf(listOf(linesOf(yield* handle.plainFrame)), 10);
		}).pipe(Effect.scoped),
	);

	it.effect('height "fill" gives a footer-only list every line the terminal has left', () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({ message: "Pick", sections: thirty, height: "fill", footer: ["notes: refused"] }),
				{ columns: 60, rows: 30, color: "none" },
			);
			// 29 usable rows, less the message, the detail line, one footer line and the help: 25 for the list.
			const lines = linesOf(yield* handle.plainFrame);
			assert.lengthOf(listOf(lines), 25);
			assert.deepStrictEqual(lines.slice(-2, -1), ["notes: refused"]);
			assert.isAtMost(lines.length, 29);
			yield* handle.resize(60, 12);
			assert.lengthOf(listOf(linesOf(yield* handle.plainFrame)), 7, "and it follows a resize");
			for (const frame of yield* handle.frames) assert.isTrue(linesOf(frame).some((line) => line.startsWith("→")));
		}).pipe(Effect.scoped),
	);

	it.effect('under "fill" a page is the lines the list is drawn in', () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({ message: "Pick", sections: thirty, height: "fill" }),
				{
					columns: 60,
					rows: 12,
					color: "none",
				},
			);
			// 11 usable rows, less the message, the detail line and the help: 8 list lines.
			assert.lengthOf(listOf(linesOf(yield* handle.plainFrame)), 8);
			yield* handle.press("pagedown", "space", "pagedown", "pagedown", "pageup", "space", "enter");
			assert.deepStrictEqual(yield* handle.result, [8, 16]);
		}).pipe(Effect.scoped),
	);

	it.effect("a height larger than the terminal pages by the lines drawn, not by the height", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(MultiSelect.screen({ message: "Pick", sections: thirty, height: 200 }), {
				columns: 60,
				rows: 12,
				color: "none",
			});
			yield* handle.press("pagedown", "space", "enter");
			assert.deepStrictEqual(yield* handle.result, [8], "200 would have gone to the last item, 29");
		}).pipe(Effect.scoped),
	);

	it.effect("the default height on a short terminal pages by the lines drawn, in one read of keys too", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(MultiSelect.screen({ message: "Pick", sections: thirty }), {
				columns: 60,
				rows: 8,
				color: "none",
			});
			// 7 usable rows: four list lines, where the height asked for is ten.
			assert.lengthOf(listOf(linesOf(yield* handle.plainFrame)), 4);
			yield* handle.chunk("pagedown", "pagedown", "space", "enter");
			assert.deepStrictEqual(yield* handle.result, [8]);
		}).pipe(Effect.scoped),
	);

	it.effect("a page taken on a short terminal does not shrink the list once the terminal grows", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(MultiSelect.screen({ message: "Pick", sections: thirty }), {
				columns: 60,
				rows: 8,
				color: "none",
			});
			yield* handle.press("pagedown");
			yield* handle.resize(60, 30);
			assert.lengthOf(listOf(linesOf(yield* handle.plainFrame)), 10, "the height asked for is still the cap");
			yield* handle.press("pagedown", "space", "enter");
			assert.deepStrictEqual(yield* handle.result, [14], "and a page is now ten");
		}).pipe(Effect.scoped),
	);

	it.effect("with a pane under the list a page is the list's own lines, not the shared room", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({
					message: "Pick",
					sections: thirty,
					height: "fill",
					aside: (item) => createElement(Text, null, `pane ${item.key}`),
				}),
				{ columns: 60, rows: 24, color: "none" },
			);
			// 23 usable rows, 20 shared: ten list lines and ten for the pane.
			const lines = linesOf(yield* handle.plainFrame);
			assert.lengthOf(listOf(lines), 10);
			yield* handle.press("pagedown", "space", "enter");
			assert.deepStrictEqual(yield* handle.result, [10]);
		}).pipe(Effect.scoped),
	);

	it.effect("the detail line is under the list and above a pane under it, whose box keeps its height", () =>
		Effect.gen(function* () {
			const sections: ReadonlyArray<MultiSelectSection<number>> = [
				{
					title: "Decision",
					items: [
						{ key: "a", label: "decisions/a", value: 0, detail: "Alpha, first choice" },
						{ key: "b", label: "decisions/b", value: 1 },
					],
				},
			];
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({
					message: "Attest which concepts?",
					sections,
					footer: ["bundle vendor: read-only"],
					aside: (item) => createElement(Text, null, `${item.label}\nnot drifted`),
				}),
				{ columns: 90, rows: 24, color: "none" },
			);
			// Ten shared lines: three for the list, and a pane box of seven whatever the pane draws.
			const expected = [
				"Attest which concepts?",
				"Decision",
				"→ ◯ decisions/a",
				"  ◯ decisions/b",
				"Alpha, first choice",
				"decisions/a",
				"not drifted",
				"",
				"",
				"",
				"",
				"",
				"bundle vendor: read-only",
			];
			const lines = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(
				lines.slice(0, -1).map((line) => line.trimEnd()),
				expected,
			);
			yield* handle.press("down");
			const moved = linesOf(yield* handle.plainFrame).map((line) => line.trimEnd());
			assert.strictEqual(moved[4], "decisions/b", "no detail: the pane is directly under the list");
			assert.strictEqual(moved.indexOf("bundle vendor: read-only"), 11, "one row up, by the detail line alone");
		}).pipe(Effect.scoped),
	);
});

describe("MultiSelect footer fit", () => {
	it("footerFit is a quarter of the usable rows, one line at least, the last given to a count when cut", () => {
		assert.deepStrictEqual(MultiSelect.footerFit(0, 23), { shown: 0, more: 0 });
		assert.deepStrictEqual(MultiSelect.footerFit(5, 23), { shown: 5, more: 0 });
		assert.deepStrictEqual(MultiSelect.footerFit(6, 23), { shown: 4, more: 2 });
		assert.deepStrictEqual(MultiSelect.footerFit(7, 16), { shown: 3, more: 4 });
		assert.deepStrictEqual(MultiSelect.footerFit(7, 5), { shown: 0, more: 7 });
		assert.deepStrictEqual(MultiSelect.footerFit(1, 1), { shown: 1, more: 0 });
		assert.deepStrictEqual(MultiSelect.footerFit(2, 0), { shown: 0, more: 2 });
	});

	it.effect("onFooterDrawn says what each frame drew, at every height from 5 to 40", () =>
		Effect.gen(function* () {
			const footer = Array.from({ length: 7 }, (_, index) => `bundle ${index}: refused`);
			for (let rows = 5; rows <= 40; rows++) {
				const calls: Array<PinnedFit> = [];
				yield* Effect.scoped(
					Effect.gen(function* () {
						const handle = yield* CliUiTest.render(
							MultiSelect.screen({
								message: "Verify which?",
								sections: thirty,
								height: "fill",
								footer,
								onFooterDrawn: (fit) => calls.push(fit),
							}),
							{ columns: 60, rows, color: "none" },
						);
						const lines = linesOf(yield* handle.plainFrame);
						const drawn = lines.filter((line) => /^bundle \d: refused$/.test(line));
						assert.lengthOf(calls, 1, `one call for one layout at ${rows} rows`);
						const fit = calls[0] as PinnedFit;
						assert.deepStrictEqual(drawn, footer.slice(0, fit.shown), `the lines drawn at ${rows} rows`);
						assert.strictEqual(fit.shown + fit.more, footer.length);
						assert.strictEqual(lines.includes(`${fit.more} more not shown`), fit.more > 0, `the count at ${rows} rows`);
						assert.deepStrictEqual(fit, MultiSelect.footerFit(footer.length, rows - 1));
					}),
				);
			}
		}),
	);

	it.effect(
		"onFooterDrawn is called again when a resize changes what is drawn, and the last call survives a cancel",
		() =>
			Effect.gen(function* () {
				const footer = Array.from({ length: 7 }, (_, index) => `bundle ${index}: refused`);
				const calls: Array<PinnedFit> = [];
				const handle = yield* CliUiTest.render(
					MultiSelect.screen({
						message: "Verify which?",
						sections: thirty,
						footer,
						onFooterDrawn: (fit) => calls.push(fit),
					}),
					{ columns: 60, rows: 40, color: "none" },
				);
				assert.deepStrictEqual(calls, [{ shown: 7, more: 0 }]);
				yield* handle.press("down", "down");
				yield* handle.resize(60, 39);
				assert.lengthOf(calls, 1, "keys and a resize that changes nothing make no call");
				yield* handle.resize(60, 17);
				assert.deepStrictEqual(calls.at(-1), { shown: 3, more: 4 });
				assert.lengthOf(calls, 2);
				assert.include(yield* handle.plainFrame, "4 more not shown");
				yield* handle.type("q");
				const cancelled = yield* Effect.flip(handle.result);
				assert.strictEqual(cancelled._tag, "Cancelled");
				assert.deepStrictEqual(calls.at(-1), { shown: 3, more: 4 }, "what the last frame drew");
			}).pipe(Effect.scoped),
	);
});

describe("Viewport.window and Select paging", () => {
	it("Viewport.window is the height asked for, the rows left when fewer, and one at least", () => {
		assert.strictEqual(Viewport.window(10, 23), 10);
		assert.strictEqual(Viewport.window(10, 23, 3), 10);
		assert.strictEqual(Viewport.window(10, 7, 3), 4);
		assert.strictEqual(Viewport.window(10, 2, 3), 1);
		assert.strictEqual(Viewport.window(Number.POSITIVE_INFINITY, 23, 3), 20);
	});

	it.effect("Select on a short terminal pages by the lines drawn, and keeps its height when the terminal grows", () =>
		Effect.gen(function* () {
			const choices = Array.from({ length: 30 }, (_, index) => ({ label: `choice ${index}`, value: index }));
			const handle = yield* CliUiTest.render(Select.screen({ message: "Pick", choices }), {
				columns: 60,
				rows: 8,
				color: "none",
			});
			// 7 usable rows: four list lines.
			yield* handle.press("pagedown");
			assert.include(yield* handle.plainFrame, "→ choice 4");
			yield* handle.resize(60, 30);
			const lines = linesOf(yield* handle.plainFrame).filter((line) => /choice \d/.test(line));
			assert.lengthOf(lines, 10);
			yield* handle.press("pagedown", "enter");
			assert.strictEqual(yield* handle.result, 14);
		}).pipe(Effect.scoped),
	);
});
