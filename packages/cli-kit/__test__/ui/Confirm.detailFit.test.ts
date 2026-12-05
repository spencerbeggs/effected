import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import type { PinnedFit } from "../../src/ui.js";
import { Confirm } from "../../src/ui.js";
import { CliUiTest } from "../../src/ui-testing.js";

const linesOf = (frame: string): ReadonlyArray<string> => frame.trimEnd().split("\n");
const detail = Array.from({ length: 30 }, (_, index) => `bundle ${index}: 2 concept(s) as ada`);
const toggles = (count: number) =>
	Array.from({ length: count }, (_, index) => ({ key: `t${index}`, label: `toggle ${index}`, value: false }));

describe("Confirm detail fit", () => {
	it("detailFit is the rows left by the question, the answer, the help and up to three toggles", () => {
		assert.deepStrictEqual(Confirm.detailFit(2, 23), { shown: 2, more: 0 });
		assert.deepStrictEqual(Confirm.detailFit(6, 9), { shown: 6, more: 0 });
		assert.deepStrictEqual(Confirm.detailFit(30, 9), { shown: 5, more: 25 });
		assert.deepStrictEqual(Confirm.detailFit(30, 11, 8), { shown: 4, more: 26 });
		assert.deepStrictEqual(Confirm.detailFit(30, 11, 1), { shown: 6, more: 24 });
		assert.deepStrictEqual(Confirm.detailFit(3, 2), { shown: 0, more: 3 });
		assert.deepStrictEqual(Confirm.detailFit(0, 23), { shown: 0, more: 0 });
	});

	it.effect("onDetailDrawn says what each frame drew, at every height from 4 to 40, with and without toggles", () =>
		Effect.gen(function* () {
			for (const count of [0, 2, 8]) {
				for (let rows = 4; rows <= 40; rows++) {
					const calls: Array<PinnedFit> = [];
					yield* Effect.scoped(
						Effect.gen(function* () {
							const handle = yield* CliUiTest.render(
								Confirm.screen({
									message: "Attest?",
									detail,
									toggles: toggles(count),
									onDetailDrawn: (fit) => calls.push(fit),
								}),
								{ rows, color: "none" },
							);
							const lines = linesOf(yield* handle.plainFrame);
							const at = `${rows} rows, ${count} toggles`;
							assert.lengthOf(calls, 1, at);
							const fit = calls[0] as PinnedFit;
							assert.deepStrictEqual(
								lines.filter((line) => line.startsWith("bundle ")),
								detail.slice(0, fit.shown),
								at,
							);
							assert.strictEqual(lines.includes(`${fit.more} more not shown`), fit.more > 0, at);
							assert.strictEqual(fit.shown + fit.more, detail.length, at);
							assert.deepStrictEqual(fit, Confirm.detailFit(detail.length, rows - 1, count), at);
						}),
					);
				}
			}
		}),
	);

	it.effect("onDetailDrawn is called again when a resize changes what is drawn, and not by a key", () =>
		Effect.gen(function* () {
			const calls: Array<PinnedFit> = [];
			const handle = yield* CliUiTest.render(
				Confirm.screen({ message: "Attest?", detail, onDetailDrawn: (fit) => calls.push(fit) }),
				{ rows: 10, color: "none" },
			);
			assert.deepStrictEqual(calls, [{ shown: 5, more: 25 }]);
			yield* handle.type("y");
			assert.lengthOf(calls, 1);
			yield* handle.resize(80, 40);
			assert.deepStrictEqual(calls.at(-1), { shown: 30, more: 0 });
			yield* handle.press("enter");
			assert.isTrue((yield* handle.result).confirmed);
			assert.lengthOf(calls, 2);
		}).pipe(Effect.scoped),
	);
});
