import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { Text } from "ink";
import type { ReactElement } from "react";
import { createElement } from "react";
import { Fmt } from "../../src/index.js";
import type { MultiSelectAsideSize, MultiSelectItem, MultiSelectSection } from "../../src/ui.js";
import { MultiSelect, useKeys } from "../../src/ui.js";
import { CliUiTest } from "../../src/ui-testing.js";

const sections: ReadonlyArray<MultiSelectSection<number>> = [
	{
		title: "Concepts",
		items: Array.from({ length: 12 }, (_, index) => ({
			key: `c${index}`,
			label: `concept ${index} with a label long enough to be cut in a narrow list`,
			value: index,
			...(index === 0 ? { detail: "about concept 0" } : {}),
		})),
	},
];

/** Every call the screen made to the pane, so a test can read the sizes it was given. */
const recording = () => {
	const calls: Array<{ readonly key: string; readonly size: MultiSelectAsideSize }> = [];
	const aside = (item: MultiSelectItem<number>, size: MultiSelectAsideSize): ReactElement => {
		calls.push({ key: item.key, size });
		// Taller and wider than any pane, so the clip is what keeps it in bounds.
		const body = Array.from({ length: 60 }, (_, line) => `pane ${item.key} line ${line} ${"=".repeat(200)}`);
		return createElement(Text, { wrap: "truncate-end" }, body.join("\n"));
	};
	return { calls, aside };
};

const linesOf = (frame: string): ReadonlyArray<string> => frame.trimEnd().split("\n");

describe("MultiSelect aside", () => {
	it.effect(
		"at 100 usable columns the pane sits beside the list, as tall as the list's room, and follows the highlight",
		() =>
			Effect.gen(function* () {
				const { calls, aside } = recording();
				const handle = yield* CliUiTest.render(
					MultiSelect.screen({ message: "Verify which?", sections, height: 50, footer: ["notes: refused"], aside }),
					{ columns: 121, rows: 20, color: "none" },
				);
				const lines = linesOf(yield* handle.plainFrame);
				// 19 usable rows: the message, 15 shared lines, the detail, one footer line, the help.
				assert.lengthOf(lines, 19);
				assert.strictEqual(lines[0], "Verify which?");
				const listWidth = Math.floor(120 * 0.45);
				const body = lines.slice(1, 16);
				for (const [index, line] of body.entries()) {
					assert.isAtMost(Fmt.width(line), 120, line);
					assert.include(line, `pane c0 line ${index} =`, "the pane starts on the list's first line");
					const column = line.indexOf("pane c0");
					assert.isAtLeast(column, listWidth + 2, "right of the list and the gap");
					assert.isAtLeast(Fmt.width(line) - column, 120 - listWidth - 3, "the pane has the width it was told");
					assert.isAtMost(Fmt.width(line.slice(0, column).trimEnd()), listWidth, "the list is cut to its share");
				}
				assert.include(body[0] ?? "", "Concepts");
				assert.include(body[1] ?? "", "→ ◯ concept 0");
				assert.include(body[1] ?? "", "…", "a long label is cut to the list's share, not the terminal");
				assert.strictEqual(lines[16], "about concept 0", "the detail line is still drawn");
				assert.strictEqual(lines[17], "notes: refused");
				assert.notInclude(lines.join("\n"), "line 15", "the pane is clipped to its height");
				assert.deepStrictEqual(calls.at(-1), { key: "c0", size: { columns: 120 - listWidth - 3, rows: 15 } });
				yield* handle.press("down", "down");
				assert.include(yield* handle.plainFrame, "pane c2 line 0");
				assert.notInclude(yield* handle.plainFrame, "pane c0");
				yield* handle.press("space", "enter");
				assert.deepStrictEqual(yield* handle.result, [2]);
			}).pipe(Effect.scoped),
	);

	it.effect("under 100 usable columns the pane is under the list, which keeps at most half the room", () =>
		Effect.gen(function* () {
			const { calls, aside } = recording();
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({ message: "Verify which?", sections, height: 50, aside }),
				{
					columns: 100,
					rows: 20,
					color: "none",
				},
			);
			// 19 usable rows: the message, 8 list lines, the detail, 8 pane lines, the help.
			const lines = linesOf(yield* handle.plainFrame);
			assert.lengthOf(lines, 19);
			assert.strictEqual(lines[1], "Concepts");
			assert.include(lines[8] ?? "", "concept 6", "eight list lines: the header and seven items");
			assert.strictEqual(lines[9], "about concept 0", "the detail line is directly under the list, above the pane");
			assert.include(lines[10] ?? "", "pane c0 line 0");
			assert.include(lines[17] ?? "", "pane c0 line 7");
			assert.notInclude(lines.join("\n"), "line 8", "the pane is clipped to its height");
			assert.deepStrictEqual(calls.at(-1), { key: "c0", size: { columns: 99, rows: 8 } });
			for (const line of lines) assert.isAtMost(Fmt.width(line), 99, line);
			yield* handle.press("end");
			const end = linesOf(yield* handle.plainFrame);
			assert.include(end.slice(1, 9).join("\n"), "→ ◯ concept 11", "the list scrolls inside its own lines");
			// Concept 11 has no detail, so the pane is directly under the list.
			assert.include(end[9] ?? "", "pane c11 line 0");
			for (const frame of yield* handle.frames) assert.isAtMost(linesOf(frame).length, 19, frame);
		}).pipe(Effect.scoped),
	);

	it.effect("under the list, a short list takes only its own rows and the pane the rest", () =>
		Effect.gen(function* () {
			const { calls, aside } = recording();
			const short: ReadonlyArray<MultiSelectSection<number>> = [
				{ title: "Two", items: [0, 1].map((index) => ({ key: `s${index}`, label: `short ${index}`, value: index })) },
			];
			const handle = yield* CliUiTest.render(MultiSelect.screen({ message: "Pick", sections: short, aside }), {
				columns: 80,
				rows: 24,
				color: "none",
			});
			const lines = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(lines.slice(0, 4), ["Pick", "Two", "→ ◯ short 0", "  ◯ short 1"]);
			assert.include(lines[4] ?? "", "pane s0 line 0");
			// The list's own height option, 10 by default, is the shared room: three list lines and seven for the pane.
			assert.deepStrictEqual(calls.at(-1)?.size, { columns: 79, rows: 7 });
			assert.lengthOf(lines, 1 + 10 + 1);
		}).pipe(Effect.scoped),
	);

	it.effect("on a narrow terminal with under four shared lines the pane is left out and the list keeps them", () =>
		Effect.gen(function* () {
			const { calls, aside } = recording();
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({ message: "Verify which?", sections, height: 50, aside }),
				{
					columns: 60,
					rows: 7,
					color: "none",
				},
			);
			// 6 usable rows: the message, three list lines, the detail, the help.
			const lines = linesOf(yield* handle.plainFrame);
			assert.notInclude(lines.join("\n"), "pane", "no pane is drawn");
			assert.lengthOf(calls, 0, "and the pane is not asked for");
			assert.deepStrictEqual(
				lines.slice(1, 4).map((line) => line.slice(0, 13)),
				["Concepts", "→ ◯ concept 0", "  ◯ concept 1"],
			);
			yield* handle.resize(60, 8);
			assert.include(yield* handle.plainFrame, "pane c0 line 0", "one more line brings it back");
		}).pipe(Effect.scoped),
	);

	it.effect("a list with no items never calls the pane", () =>
		Effect.gen(function* () {
			const { calls, aside } = recording();
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({ message: "Pick", sections: [{ title: "Empty", items: [] }], aside }),
				{ columns: 121, rows: 20, color: "none" },
			);
			const lines = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(lines.slice(0, 2), ["Pick", "Empty"]);
			assert.lengthOf(lines, 3);
			assert.lengthOf(calls, 0);
			yield* handle.press("enter");
			assert.deepStrictEqual(yield* handle.result, []);
		}).pipe(Effect.scoped),
	);

	it.effect("the pane gets no key of its own from the view: every list key still drives the list", () =>
		Effect.gen(function* () {
			const seen: Array<string> = [];
			const Pane = (props: { readonly item: string }): ReactElement => {
				// A pane that binds the list's own keys still does not take them from the list.
				useKeys(MultiSelect.keys, (action) => {
					seen.push(action);
				});
				return createElement(Text, null, `pane ${props.item}`);
			};
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({
					message: "Pick",
					sections,
					aside: (item) => createElement(Pane, { item: item.key }),
				}),
				{ columns: 121, rows: 20, color: "none" },
			);
			yield* handle.press("down", "space", "enter");
			assert.deepStrictEqual(yield* handle.result, [1], "the list moved, toggled and submitted");
			assert.include(seen, "down", "control: the pane's own binding does see keys, which is why a pane binds none");
		}).pipe(Effect.scoped),
	);

	it.effect("without an aside the list is as wide as the terminal at any width", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(MultiSelect.screen({ message: "Pick", sections }), {
				columns: 121,
				rows: 20,
				color: "none",
			});
			const row = linesOf(yield* handle.plainFrame)[2] ?? "";
			assert.strictEqual(row, "→ ◯ concept 0 with a label long enough to be cut in a narrow list");
		}).pipe(Effect.scoped),
	);
});
