import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { Fmt } from "../../src/index.js";
import { Confirm } from "../../src/ui.js";
import { CliUiTest } from "../../src/ui-testing.js";

const ESC = String.fromCharCode(0x1b);
const BEL = String.fromCharCode(0x07);
const OSC8 = `${ESC}]8`;
const HOSTILE = `x${ESC}[31mRED${ESC}[0m ${OSC8};;https://evil.example${BEL}link${OSC8};;${BEL}\nSECOND`;

const linesOf = (frame: string): ReadonlyArray<string> => frame.trimEnd().split("\n");
const bundles = (count: number): ReadonlyArray<string> =>
	Array.from({ length: count }, (_, index) => `bundle ${index}: 2 concept(s) as ada`);
const toggles = (count: number) =>
	Array.from({ length: count }, (_, index) => ({ key: `t${index}`, label: `toggle ${index}`, value: false }));

describe("Confirm detail", () => {
	it.effect("detail lines sit between the question and the answer row", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest 4 concept(s) in 2 bundle(s)?", detail: bundles(2), initial: true }),
				{ color: "none" },
			);
			const lines = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(lines.slice(0, 4), [
				"Attest 4 concept(s) in 2 bundle(s)?",
				"bundle 0: 2 concept(s) as ada",
				"bundle 1: 2 concept(s) as ada",
				"→ [Yes]  No",
			]);
			assert.lengthOf(lines, 5);
			yield* handle.press("enter");
			assert.isTrue((yield* handle.result).confirmed);
		}).pipe(Effect.scoped),
	);

	it.effect("an empty detail draws nothing", () =>
		Effect.gen(function* () {
			// One screen at a time: each frame is read in its own scope, so the second mount does not wait on the first.
			const rawOf = (detail?: ReadonlyArray<string>) =>
				Effect.scoped(
					Effect.flatMap(
						CliUiTest.render(Confirm.screen({ message: "Go?", ...(detail === undefined ? {} : { detail }) })),
						(handle) => handle.rawFrame,
					),
				);
			const none = yield* rawOf();
			assert.include(none, "Go?", "control: the frame was drawn");
			assert.strictEqual(yield* rawOf([]), none);
		}),
	);

	it.effect("detail taller than the terminal is cut with a count, and never hides the answer row or the help", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(Confirm.screen({ message: "Attest?", detail: bundles(30) }), {
				rows: 10,
				color: "none",
			});
			// 9 usable rows: the question, six detail rows (five lines and the count), the answer row, the help.
			const lines = linesOf(yield* handle.plainFrame);
			assert.lengthOf(lines, 9);
			assert.strictEqual(lines[0], "Attest?");
			assert.deepStrictEqual(
				lines.slice(1, 6),
				[0, 1, 2, 3, 4].map((index) => `bundle ${index}: 2 concept(s) as ada`),
			);
			assert.strictEqual(lines[6], "25 more not shown", "every line not drawn is counted");
			assert.include(lines[7] ?? "", "[No]", "the answer row is on screen");
			assert.include(lines[8] ?? "", "enter submit", "the help line is on screen");
			yield* handle.type("y");
			yield* handle.press("enter");
			assert.isTrue((yield* handle.result).confirmed);
			const styled = yield* CliUiTest.render(Confirm.screen({ message: "Attest?", detail: bundles(30) }), { rows: 10 });
			assert.include(yield* styled.frame, "[muted]25 more not shown[/muted]");
		}).pipe(Effect.scoped),
	);

	it.effect("detail that exactly fits is shown whole, with no count", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(Confirm.screen({ message: "Attest?", detail: bundles(6) }), {
				rows: 10,
				color: "none",
			});
			const lines = linesOf(yield* handle.plainFrame);
			assert.lengthOf(lines, 9);
			assert.strictEqual(lines[6], "bundle 5: 2 concept(s) as ada");
			assert.notInclude(lines.join("\n"), "more not shown");
		}).pipe(Effect.scoped),
	);

	it.effect("with toggles, the detail leaves three rows for them and they still scroll", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(30), toggles: toggles(8) }),
				{ rows: 12, color: "none" },
			);
			// 11 usable rows: question, five detail rows (four lines and the count), answer, three toggles, help.
			const first = linesOf(yield* handle.plainFrame);
			assert.lengthOf(first, 11);
			assert.strictEqual(first[5], "26 more not shown");
			assert.include(first[6] ?? "", "[No]");
			assert.deepStrictEqual(first.slice(7, 10), ["  ◯ toggle 0", "  ◯ toggle 1", "  ◯ toggle 2"]);
			for (let press = 0; press < 6; press++) yield* handle.press("down");
			for (const frame of yield* handle.frames) {
				const lines = linesOf(frame);
				assert.isAtMost(lines.length, 11, frame);
				assert.include(lines[6] ?? "", "No", "the answer row never moves");
				assert.include(lines.at(-1) ?? "", "enter submit");
			}
			assert.include(yield* handle.plainFrame, "→ ◯ toggle 5", "the highlighted toggle is in view");
		}).pipe(Effect.scoped),
	);

	it.effect("on a terminal too short for any detail, the count alone stands for it", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(Confirm.screen({ message: "Attest?", detail: bundles(3) }), {
				rows: 5,
				color: "none",
			});
			const lines = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(lines.slice(0, 3), ["Attest?", "3 more not shown", "→  Yes  [No]"]);
			assert.isAtMost(lines.length, 4);
		}).pipe(Effect.scoped),
	);

	it.effect("hostile detail text: no escape, no hyperlink, one line each, cut to the width by cells", () =>
		Effect.gen(function* () {
			const screen = Confirm.screen({
				message: "Attest?",
				detail: [HOSTILE, `${"long ".repeat(40)}end`, "日本語".repeat(30)],
			});
			const none = yield* CliUiTest.render(screen, { color: "none", columns: 40 });
			const raw = yield* none.rawFrame;
			assert.notInclude(raw, ESC, "no escape byte at colour none");
			const lines = linesOf(raw);
			assert.lengthOf(lines, 6, "the question, three detail rows, the answer row, the help");
			for (const line of lines) {
				assert.isAtMost(Fmt.width(line), 39, line);
				assert.notMatch(line, /^\s*SECOND/, "the second line was folded onto the first");
			}
			assert.strictEqual(lines[1], "xRED link SECOND");
			assert.isTrue(lines[2]?.startsWith("long long") && lines[2]?.endsWith("…"));
			assert.isTrue(lines[3]?.startsWith("日本語") && lines[3]?.endsWith("…"));
			yield* none.type("q");
			const coloured = yield* CliUiTest.render(screen, { color: "truecolor", columns: 40 });
			const painted = yield* coloured.rawFrame;
			assert.include(painted, "xRED", "control: the coloured frame was drawn");
			assert.notInclude(painted, OSC8, "no hyperlink planted by data");
		}).pipe(Effect.scoped),
	);
});
