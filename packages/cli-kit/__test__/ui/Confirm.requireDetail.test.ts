import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import { Fmt } from "../../src/index.js";
import type { PinnedFit } from "../../src/ui.js";
import { Confirm } from "../../src/ui.js";
import { CliUiTest } from "../../src/ui-testing.js";

// Every character under test is built from its code point number.
const c = (...codePoints: ReadonlyArray<number>): string => String.fromCodePoint(...codePoints);
const ESC = c(0x1b);
const BEL = c(0x07);
const LF = c(0x0a);
const CR = c(0x0d);
const RLO = c(0x202e);
const ZWSP = c(0x200b);
const OSC8 = `${ESC}]8`;
const HOSTILE = `x${ESC}[31mRED${ESC}[0m ${OSC8};;https://evil.example${BEL}link${OSC8};;${BEL}${LF}SECOND${CR}THIRD${RLO}${ZWSP}`;

const linesOf = (frame: string): ReadonlyArray<string> => frame.trimEnd().split("\n");
const bundles = (count: number): ReadonlyArray<string> =>
	Array.from({ length: count }, (_, index) => `bundle ${index}: 2 concept(s) as ada`);
const bundleLines = (frame: string): ReadonlyArray<string> =>
	linesOf(frame).filter((line) => line.startsWith("bundle "));
const toggles = (count: number) =>
	Array.from({ length: count }, (_, index) => ({ key: `t${index}`, label: `toggle ${index}`, value: false }));
const answerOf = (frame: string): string => linesOf(frame).find((line) => line.includes("No")) ?? "";

describe("Confirm requireDetail", () => {
	it.effect("off, a cut detail takes yes at once: the control", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(Confirm.screen({ message: "Attest?", detail: bundles(30) }), {
				rows: 10,
				color: "none",
			});
			yield* handle.type("y");
			yield* handle.press("enter");
			assert.isTrue((yield* handle.result).confirmed);
		}).pipe(Effect.scoped),
	);

	it.effect("a detail that fits draws the frame it draws without the option, byte for byte", () =>
		Effect.gen(function* () {
			for (const count of [0, 2]) {
				const rawOf = (requireDetail: boolean) =>
					Effect.scoped(
						Effect.flatMap(
							CliUiTest.render(
								Confirm.screen({
									message: "Attest?",
									detail: bundles(6),
									toggles: toggles(count),
									initial: true,
									...(requireDetail ? { requireDetail } : {}),
								}),
								{ rows: 14 },
							),
							(handle) => handle.rawFrame,
						),
					);
				const plain = yield* rawOf(false);
				assert.include(plain, "bundle 5", "control: the frame was drawn whole");
				assert.include(plain, "[Yes]");
				assert.strictEqual(yield* rawOf(true), plain, `${count} toggles`);
			}
		}),
	);

	it.effect("cut, yes is refused until the last line has been drawn, and no is always there", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(12), requireDetail: true, initial: true }),
				{ rows: 10, color: "none" },
			);
			// 9 usable rows: the question, five lines, the position, the answer row, the help.
			const first = linesOf(yield* handle.plainFrame);
			assert.lengthOf(first, 9);
			assert.deepStrictEqual(first.slice(1, 6), bundles(12).slice(0, 5));
			assert.strictEqual(first[6], "lines 1-5 of 12, d for more");
			assert.strictEqual(first[7], "→  Yes  [No]  yes after line 12 is shown", "initial yes waits too");
			// Yes, and both flips, do nothing.
			yield* handle.type("y");
			yield* handle.press("left");
			yield* handle.press("right");
			assert.strictEqual(answerOf(yield* handle.plainFrame), first[7]);
			yield* handle.press("enter");
			assert.isFalse((yield* handle.result).confirmed, "enter while yes is refused answers no");
		}).pipe(Effect.scoped),
	);

	it.effect("paging shows every line once, and the last line unlocks yes with the initial answer", () =>
		Effect.gen(function* () {
			const fits: Array<PinnedFit> = [];
			const handle = yield* CliUiTest.render(
				Confirm.screen({
					message: "Attest?",
					detail: bundles(12),
					requireDetail: true,
					initial: true,
					onDetailDrawn: (fit) => fits.push(fit),
				}),
				{ rows: 10, color: "none" },
			);
			const seen: Array<string> = [...bundleLines(yield* handle.plainFrame)];
			yield* handle.type("d");
			const second = yield* handle.plainFrame;
			seen.push(...bundleLines(second));
			assert.include(second, "lines 6-10 of 12, d for more");
			assert.include(answerOf(second), "yes after line 12 is shown", "the last line is not in view yet");
			yield* handle.press("pagedown");
			const last = yield* handle.plainFrame;
			assert.deepStrictEqual(bundleLines(last), bundles(12).slice(7, 12), "the last page ends on the last line");
			assert.include(last, "lines 8-12 of 12");
			assert.notInclude(last, "for more");
			assert.strictEqual(answerOf(last), "→ [Yes]  No", "the initial answer takes effect once all is seen");
			assert.deepStrictEqual([...new Set([...seen, ...bundleLines(last)])], bundles(12), "no line was skipped");
			assert.deepStrictEqual(fits, [
				{ shown: 5, more: 7, first: 0 },
				{ shown: 5, more: 7, first: 5 },
				{ shown: 5, more: 7, first: 7 },
			]);
			// Scrolling back up keeps what was seen.
			yield* handle.type("u");
			yield* handle.press("pageup");
			const top = yield* handle.plainFrame;
			assert.include(top, "lines 1-5 of 12, d for more");
			assert.strictEqual(answerOf(top), "→ [Yes]  No");
			yield* handle.type("n");
			yield* handle.type("y");
			yield* handle.press("enter");
			assert.isTrue((yield* handle.result).confirmed);
		}).pipe(Effect.scoped),
	);

	it.effect("with no toggles the arrows move the detail a line", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(7), requireDetail: true }),
				{ rows: 10, color: "none" },
			);
			yield* handle.press("down");
			assert.include(yield* handle.plainFrame, "lines 2-6 of 7, d for more");
			yield* handle.type("y");
			assert.include(answerOf(yield* handle.plainFrame), "yes after line 7 is shown");
			yield* handle.press("down");
			yield* handle.press("down");
			assert.include(yield* handle.plainFrame, "lines 3-7 of 7");
			yield* handle.press("up");
			assert.include(yield* handle.plainFrame, "lines 2-6 of 7");
			assert.strictEqual(answerOf(yield* handle.plainFrame), "→  Yes  [No]", "no initial yes: the answer is still no");
			yield* handle.type("y");
			yield* handle.press("enter");
			assert.isTrue((yield* handle.result).confirmed);
		}).pipe(Effect.scoped),
	);

	it.effect("with toggles the arrows keep the rows, u and d scroll, and the toggles answer", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(9), requireDetail: true, toggles: toggles(2) }),
				{ rows: 10, color: "none", columns: 120 },
			);
			// 9 usable rows: the question, three lines, the position, the answer row, two toggles, the help.
			const first = linesOf(yield* handle.plainFrame);
			assert.lengthOf(first, 9);
			assert.strictEqual(first[4], "lines 1-3 of 9, d for more");
			yield* handle.press("down");
			yield* handle.press("space");
			const moved = yield* handle.plainFrame;
			assert.include(moved, "lines 1-3 of 9", "an arrow did not scroll the detail");
			assert.include(moved, "→ ◉ toggle 0");
			yield* handle.type("dd");
			assert.include(yield* handle.plainFrame, "lines 7-9 of 9");
			yield* handle.type("y");
			yield* handle.press("enter");
			const result = yield* handle.result;
			assert.isTrue(result.confirmed);
			assert.deepStrictEqual(result.toggles, { t0: true, t1: false });
		}).pipe(Effect.scoped),
	);

	it.effect("keys of one read are each judged in turn: yes before the last page is refused, after it accepted", () =>
		Effect.gen(function* () {
			const early = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(12), requireDetail: true }),
				{ rows: 10, color: "none" },
			);
			yield* early.chunk({ char: "y" }, { char: "d" }, { char: "d" }, "enter");
			assert.isFalse((yield* early.result).confirmed, "the yes came before the last line");
			const late = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(12), requireDetail: true }),
				{ rows: 10, color: "none" },
			);
			yield* late.chunk({ char: "d" }, { char: "d" }, { char: "y" }, "enter");
			assert.isTrue((yield* late.result).confirmed);
		}).pipe(Effect.scoped),
	);

	it.effect("a resize that makes the detail fit unlocks yes, and one that cuts it again keeps it unlocked", () =>
		Effect.gen(function* () {
			const fits: Array<PinnedFit> = [];
			const handle = yield* CliUiTest.render(
				Confirm.screen({
					message: "Attest?",
					detail: bundles(12),
					requireDetail: true,
					onDetailDrawn: (fit) => fits.push(fit),
				}),
				{ rows: 10, color: "none" },
			);
			assert.include(answerOf(yield* handle.plainFrame), "yes after line 12 is shown");
			yield* handle.resize(80, 30);
			const whole = yield* handle.plainFrame;
			assert.deepStrictEqual(bundleLines(whole), bundles(12));
			assert.notInclude(whole, "lines 1-");
			assert.strictEqual(answerOf(whole), "→  Yes  [No]");
			assert.notInclude(linesOf(whole).at(-1) ?? "", "detail", "nothing scrolls, so the help names no detail key");
			assert.deepStrictEqual(fits.at(-1), { shown: 12, more: 0 });
			yield* handle.resize(80, 10);
			const cut = yield* handle.plainFrame;
			assert.include(cut, "lines 1-5 of 12, d for more", "it is cut again, and scrolls");
			assert.strictEqual(answerOf(cut), "→  Yes  [No]", "seen stays seen");
			yield* handle.type("y");
			yield* handle.press("enter");
			assert.isTrue((yield* handle.result).confirmed);
		}).pipe(Effect.scoped),
	);

	it.effect("a resize while scrolled keeps the window inside the detail", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(12), requireDetail: true }),
				{ rows: 10, color: "none" },
			);
			yield* handle.type("dd");
			yield* handle.resize(80, 13);
			const taller = yield* handle.plainFrame;
			assert.include(taller, "lines 5-12 of 12");
			assert.deepStrictEqual(bundleLines(taller), bundles(12).slice(4));
		}).pipe(Effect.scoped),
	);

	it.effect("on a terminal too short for a line and the position, one line still scrolls", () =>
		Effect.gen(function* () {
			const handle = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(3), requireDetail: true }),
				{ rows: 5, color: "none" },
			);
			const first = linesOf(yield* handle.plainFrame);
			assert.deepStrictEqual(first.slice(0, 3), [
				"Attest?",
				"bundle 0: 2 concept(s) as ada",
				"lines 1-1 of 3, d for more",
			]);
			yield* handle.type("ddy");
			assert.include(yield* handle.plainFrame, "lines 3-3 of 3");
			yield* handle.press("enter");
			assert.isTrue((yield* handle.result).confirmed);
		}).pipe(Effect.scoped),
	);

	it.effect("the help line names the detail keys, and keeps enter and cancel at 80 columns", () =>
		Effect.gen(function* () {
			const bare = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(30), requireDetail: true }),
				{ rows: 10, color: "none" },
			);
			const bareHelp = linesOf(yield* bare.plainFrame).at(-1) ?? "";
			assert.notInclude(bareHelp, "…", bareHelp);
			for (const part of ["↑/↓/u/d detail", "y yes", "n no", "enter submit", "←/→ flip", "q/esc cancel"])
				assert.include(bareHelp, part, bareHelp);
			yield* bare.type("q");
			const toggled = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(30), requireDetail: true, toggles: toggles(1) }),
				{ rows: 10, color: "none" },
			);
			const help = linesOf(yield* toggled.plainFrame).at(-1) ?? "";
			assert.isAtMost(Fmt.width(help), 79, help);
			for (const part of ["u/d detail", "y yes", "n no", "enter submit", "space toggle", "q/esc cancel"])
				assert.include(help, part, help);
			assert.notInclude(help, "↑/↓/u/d", "with toggles the arrows are the rows'");
			yield* toggled.type("q");
			const ascii = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail: bundles(30), requireDetail: true }),
				{ rows: 10, color: "none", glyphs: "ascii" },
			);
			assert.include(linesOf(yield* ascii.plainFrame).at(-1) ?? "", "up/down/u/d detail");
		}).pipe(Effect.scoped),
	);

	it.effect(
		"hostile detail text stays sanitised and one line each while it scrolls, and the reason is cut, not wrapped",
		() =>
			Effect.gen(function* () {
				const detail = [HOSTILE, `${"long ".repeat(40)}end`, HOSTILE, "plain", HOSTILE, HOSTILE];
				const screen = Confirm.screen({ message: "Attest?", detail, requireDetail: true });
				const none = yield* CliUiTest.render(screen, { color: "none", columns: 30, rows: 8 });
				// 7 usable rows: the question, three lines, the position, the answer row, the help.
				for (const keys of ["", "d", "d"]) {
					yield* none.type(keys);
					const raw = yield* none.rawFrame;
					assert.notInclude(raw, ESC, "no escape byte at colour none");
					assert.notInclude(raw, RLO);
					assert.notInclude(raw, ZWSP);
					assert.notInclude(raw, CR);
					const lines = linesOf(raw);
					assert.lengthOf(lines, 7, raw);
					for (const line of lines) {
						assert.isAtMost(Fmt.width(line), 29, line);
						assert.notMatch(line, /^\s*(SECOND|THIRD)/, "a second line was folded onto the first");
					}
				}
				assert.include(yield* none.plainFrame, "xRED link SECOND THIRD");
				yield* none.type("q");
				const coloured = yield* CliUiTest.render(screen, { color: "truecolor", columns: 30, rows: 8 });
				const painted = yield* coloured.rawFrame;
				assert.include(painted, "xRED", "control: the coloured frame was drawn");
				assert.notInclude(painted, OSC8, "no hyperlink planted by data");
				const styled = yield* coloured.frame;
				assert.include(styled, "[muted] Yes [/muted]", "the refused yes is drawn muted");
			}).pipe(Effect.scoped),
	);
});
