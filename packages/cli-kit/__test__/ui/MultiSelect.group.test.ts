import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit } from "effect";
import { Fmt } from "../../src/index.js";
import type { MultiSelectSection } from "../../src/ui.js";
import { MultiSelect } from "../../src/ui.js";
import { CliUiTest } from "../../src/ui-testing.js";

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const OSC8 = `${ESC}]8`;
const HOSTILE = `x${ESC}[31mRED${ESC}[0m ${OSC8};;https://evil.example${BEL}link${OSC8};;${BEL}\nSECOND`;

const typed = (bundle: string, type: string, count: number): MultiSelectSection<string> => ({
	group: bundle,
	id: bundle,
	title: type,
	items: Array.from({ length: count }, (_, index) => ({
		key: `${type}/${index}`,
		label: `${type} ${index}`,
		value: `${bundle}:${type}/${index}`,
	})),
});

const sections: ReadonlyArray<MultiSelectSection<string>> = [
	typed("okf (verifying as ada)", "Decision", 3),
	typed("okf (verifying as ada)", "Module", 4),
	typed("notes (verifying as ada)", "Decision", 3),
	{ title: "Loose", items: [{ key: "loose", label: "loose one", value: "loose" }] },
];

const linesOf = (frame: string): ReadonlyArray<string> => frame.trimEnd().split("\n");

describe("MultiSelect section groups", () => {
	it.effect("a group heading is drawn once above its consecutive sections, their titles indented under it", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(MultiSelect.screen({ message: "Verify which?", sections, height: 50 }), {
				color: "none",
			});
			const lines = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(lines.slice(1, -1), [
				"okf (verifying as ada)",
				"  Decision",
				"→ ◯ Decision 0",
				"  ◯ Decision 1",
				"  ◯ Decision 2",
				"  Module",
				"  ◯ Module 0",
				"  ◯ Module 1",
				"  ◯ Module 2",
				"  ◯ Module 3",
				"notes (verifying as ada)",
				"  Decision",
				"  ◯ Decision 0",
				"  ◯ Decision 1",
				"  ◯ Decision 2",
				"Loose",
				"  ◯ loose one",
			]);
		}).pipe(Effect.scoped),
	);

	it.effect("scrolled, the group heading is re-emitted with the section title", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(MultiSelect.screen({ message: "Verify which?", sections, height: 5 }), {
				color: "none",
			});
			for (let press = 0; press < 6; press++) yield* handle.press("down");
			const inModule = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(inModule.slice(1, 3), ["okf (verifying as ada)", "  Module"], inModule.join(" / "));
			assert.include(inModule.join("\n"), "→ ◯ Module 3");
			for (let press = 0; press < 3; press++) yield* handle.press("down");
			const inNotes = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(inNotes.slice(1, 3), ["notes (verifying as ada)", "  Decision"], inNotes.join(" / "));
			yield* handle.press("end");
			const loose = linesOf(yield* handle.plainFrame);
			assert.include(loose.join("\n"), "→ ◯ loose one");
			assert.include(loose.join("\n"), "Loose");
			for (const frame of yield* handle.frames) assert.isAtMost(linesOf(frame).length, 1 + 5 + 1, frame);
		}).pipe(Effect.scoped),
	);

	it.effect("a toggles only the highlighted section, not its whole group", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(MultiSelect.screen({ message: "Verify which?", sections }));
			yield* handle.type("a");
			yield* handle.press("enter");
			assert.deepStrictEqual(
				yield* handle.result,
				[0, 1, 2].map((index) => `okf (verifying as ada):Decision/${index}`),
			);
		}).pipe(Effect.scoped),
	);

	it.effect("hostile group text: no escape, no hyperlink, one line, cut to the width by cells", () =>
		Effect.gen(function* () {
			const hostile: ReadonlyArray<MultiSelectSection<number>> = [
				{ group: HOSTILE, title: "A", items: [{ key: "a", label: "one", value: 1 }] },
				{ group: `${"long ".repeat(40)}end`, title: "B", items: [{ key: "b", label: "two", value: 2 }] },
				{ group: "日本語".repeat(30), title: "C", items: [{ key: "c", label: "three", value: 3 }] },
			];
			const screen = MultiSelect.screen({ message: "Pick", sections: hostile, height: 50 });
			const none = yield* CliUiTest.render(screen, { color: "none", columns: 40, rows: 24 });
			const raw = yield* none.rawFrame;
			assert.notInclude(raw, ESC, "no escape byte at colour none");
			const lines = linesOf(raw);
			assert.lengthOf(lines, 1 + 9 + 1, "three groups, three titles, three items: no extra row");
			for (const line of lines) {
				assert.isAtMost(Fmt.width(line), 39, line);
				assert.notMatch(line, /^\s*SECOND/);
			}
			assert.strictEqual(lines[1], "xRED link SECOND");
			assert.isTrue(lines[4]?.startsWith("long long") && lines[4]?.endsWith("…"));
			assert.isTrue(lines[7]?.startsWith("日本語") && lines[7]?.endsWith("…"));
			yield* none.type("q");
			const coloured = yield* CliUiTest.render(screen, { color: "truecolor", columns: 40, rows: 24 });
			const painted = yield* coloured.rawFrame;
			assert.include(painted, "xRED", "control: the coloured frame was drawn");
			assert.notInclude(painted, OSC8);
		}).pipe(Effect.scoped),
	);
});

describe("MultiSelect section ids", () => {
	it("a key may repeat across sections of different ids, and resolves each value", () => {
		const state = MultiSelect.step(MultiSelect.step(MultiSelect.init(sections), "toggle"), "end");
		// okf's Decision/0 and notes' Decision/0 share the key "Decision/0".
		let picked = state;
		for (let press = 0; press < 3; press++) picked = MultiSelect.step(picked, "up");
		picked = MultiSelect.step(picked, "toggle");
		assert.deepStrictEqual(MultiSelect.selected(picked), [
			"okf (verifying as ada):Decision/0",
			"notes (verifying as ada):Decision/0",
		]);
	});

	it("a key repeated among the sections of one id throws, naming the id", () => {
		const twice: ReadonlyArray<MultiSelectSection<number>> = [
			{ id: "okf", title: "A", items: [{ key: "same", label: "one", value: 1 }] },
			{ id: "notes", title: "B", items: [{ key: "same", label: "two", value: 2 }] },
			{ id: "okf", title: "C", items: [{ key: "same", label: "three", value: 3 }] },
		];
		assert.throws(() => MultiSelect.init(twice), /unique among the sections of id "okf"; "same" repeats/);
	});

	it("sections with no id share one scope, apart from every id", () => {
		const mixed: ReadonlyArray<MultiSelectSection<number>> = [
			{ title: "A", items: [{ key: "same", label: "one", value: 1 }] },
			{ id: "okf", title: "B", items: [{ key: "same", label: "two", value: 2 }] },
		];
		assert.deepStrictEqual(MultiSelect.selected(MultiSelect.step(MultiSelect.init(mixed), "toggleSection")), [1]);
		assert.throws(
			() => MultiSelect.init([...mixed, { title: "C", items: [{ key: "same", label: "three", value: 3 }] }]),
			/unique across sections; "same" repeats/,
		);
	});

	it.effect("the screen draws both rows of a repeated key and dies on a repeat within one id", () =>
		Effect.gen(function* () {
			const frame = yield* Effect.scoped(
				Effect.flatMap(
					CliUiTest.render(MultiSelect.screen({ message: "Pick", sections, height: 50 }), { color: "none" }),
					(handle) => handle.plainFrame,
				),
			);
			assert.lengthOf(
				linesOf(frame).filter((line) => line.endsWith("Decision 0")),
				2,
			);
			const handle = yield* CliUiTest.render(
				MultiSelect.screen({
					message: "Pick",
					sections: [
						{ id: "x", title: "A", items: [{ key: "k", label: "one", value: 1 }] },
						{ id: "x", title: "B", items: [{ key: "k", label: "two", value: 2 }] },
					],
				}),
			);
			const exit = yield* Effect.exit(handle.result);
			if (Exit.isFailure(exit)) {
				const defect = Cause.squash(exit.cause);
				assert.include(defect instanceof Error ? defect.message : "", 'id "x"');
			} else {
				assert.fail("expected a defect, but the multi-select resolved");
			}
		}).pipe(Effect.scoped),
	);
});
