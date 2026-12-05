import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { Text } from "ink";
import type { ReactElement } from "react";
import { createElement, useState } from "react";
import type { Screen, ViewportRow } from "../../src/ui.js";
import { Viewport, useKeys } from "../../src/ui.js";
import { CliUiTest } from "../../src/ui-testing.js";

const items = (count: number, prefix: string): ReadonlyArray<ViewportRow> =>
	Array.from({ length: count }, (_, index) => ({ _tag: "Item" as const, key: `${prefix}${index}` }));

const renderRow = (row: ViewportRow, highlighted: boolean): ReactElement =>
	createElement(Text, null, row._tag === "Header" ? `# ${row.label}` : `${highlighted ? ">" : " "} ${row.key}`);

/** A screen scrolling `rows` with the viewport's own keys, at `height` lines unless the terminal is smaller. */
const scrolling =
	(rows: ReadonlyArray<ViewportRow>, height: number): Screen<never> =>
	() => {
		const count = rows.filter((row) => row._tag === "Item").length;
		const Scroller = (): ReactElement => {
			const [state, setState] = useState(() => Viewport.init(count, height));
			useKeys(Viewport.keys, (move) => setState((current) => Viewport.step(current, move)));
			return createElement(Viewport.View, { rows, state, renderRow });
		};
		return createElement(Scroller);
	};

const linesOf = (frame: string): ReadonlyArray<string> => frame.trimEnd().split("\n");

describe("Viewport.View: a header with no items of its own", () => {
	it.effect("a leading one is drawn while the window is at the first item, and comes back with it", () =>
		Effect.gen(function* () {
			const rows: ReadonlyArray<ViewportRow> = [
				{ _tag: "Header", label: "Empty" },
				{ _tag: "Header", label: "A" },
				...items(12, "a"),
			];
			const handle = yield* CliUiTest.render(scrolling(rows, 50), { columns: 60, rows: 10 });
			assert.deepStrictEqual(linesOf(yield* handle.plainFrame).slice(0, 3), ["# Empty", "# A", "> a0"]);
			yield* handle.press("end");
			const scrolled = linesOf(yield* handle.plainFrame);
			assert.notInclude(scrolled.join("\n"), "# Empty", "it scrolls away like any row");
			yield* handle.press("home");
			assert.deepStrictEqual(linesOf(yield* handle.plainFrame).slice(0, 3), ["# Empty", "# A", "> a0"]);
		}).pipe(Effect.scoped),
	);

	it.effect("a trailing one is drawn once the last item is selected, in a list longer than the window", () =>
		Effect.gen(function* () {
			const rows: ReadonlyArray<ViewportRow> = [
				{ _tag: "Header", label: "A" },
				...items(12, "a"),
				{ _tag: "Header", label: "Refused" },
			];
			const handle = yield* CliUiTest.render(scrolling(rows, 50), { columns: 60, rows: 10 });
			assert.notInclude(yield* handle.plainFrame, "# Refused", "control: 14 rows do not fit 9 lines");
			yield* handle.press("end");
			const lines = linesOf(yield* handle.plainFrame);
			assert.isAtMost(lines.length, 9, lines.join(" / "));
			assert.strictEqual(lines.at(-1), "# Refused");
			assert.strictEqual(lines.at(-2), "> a11");
			assert.strictEqual(lines[0], "# A", "the section header is still re-emitted on top");
			yield* handle.press("up");
			assert.strictEqual(linesOf(yield* handle.plainFrame).at(-1), "# Refused", "moving inside the window keeps it");
		}).pipe(Effect.scoped),
	);

	it.effect("leading headers that leave no line for the first item give way to it", () =>
		Effect.gen(function* () {
			const rows: ReadonlyArray<ViewportRow> = [
				{ _tag: "Header", label: "E1" },
				{ _tag: "Header", label: "E2" },
				{ _tag: "Header", label: "E3" },
				{ _tag: "Header", label: "A" },
				...items(5, "a"),
			];
			const handle = yield* CliUiTest.render(scrolling(rows, 4));
			const lines = linesOf(yield* handle.plainFrame);
			assert.include(lines.join("\n"), "> a0", "the selected item is drawn");
			assert.isAtMost(lines.length, 4);
		}).pipe(Effect.scoped),
	);

	it.effect("trailing headers that do not all fit never push the selected item out", () =>
		Effect.gen(function* () {
			const rows: ReadonlyArray<ViewportRow> = [
				...items(5, "a"),
				{ _tag: "Header", label: "T1" },
				{ _tag: "Header", label: "T2" },
				{ _tag: "Header", label: "T3" },
				{ _tag: "Header", label: "T4" },
			];
			const handle = yield* CliUiTest.render(scrolling(rows, 3));
			yield* handle.press("end");
			const lines = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(lines, ["> a4", "# T1", "# T2"]);
		}).pipe(Effect.scoped),
	);
});

describe("Viewport.View: nested headers", () => {
	const rows: ReadonlyArray<ViewportRow> = [
		{ _tag: "Header", label: "G1", depth: 0 },
		{ _tag: "Header", label: "S1", depth: 1 },
		...items(6, "a"),
		{ _tag: "Header", label: "S2", depth: 1 },
		...items(6, "b"),
		{ _tag: "Header", label: "Loose" },
		...items(6, "c"),
	];

	it.effect("re-emits the enclosing header with the section header once both have scrolled off", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(scrolling(rows, 5));
			assert.deepStrictEqual(linesOf(yield* handle.plainFrame).slice(0, 3), ["# G1", "# S1", "> a0"]);
			for (let press = 0; press < 9; press++) yield* handle.press("down");
			const lines = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(lines.slice(0, 2), ["# G1", "# S2"], lines.join(" / "));
			assert.include(lines.join("\n"), "> b3");
			assert.lengthOf(lines, 5);
		}).pipe(Effect.scoped),
	);

	it.effect("a header of depth 0 after a group is not drawn under that group's header", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(scrolling(rows, 5));
			yield* handle.press("end");
			const lines = linesOf(yield* handle.plainFrame);
			assert.strictEqual(lines[0], "# Loose", lines.join(" / "));
			assert.notInclude(lines.join("\n"), "# G1");
		}).pipe(Effect.scoped),
	);

	it.effect("with two lines only the nearest header is kept", () =>
		Effect.gen(function* () {
			const two = yield* CliUiTest.render(scrolling(rows, 2));
			for (let press = 0; press < 8; press++) yield* two.press("down");
			assert.deepStrictEqual(linesOf(yield* two.plainFrame), ["# S2", "> b2"]);
		}).pipe(Effect.scoped),
	);
});
