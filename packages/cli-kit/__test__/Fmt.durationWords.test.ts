import { assert, describe, it } from "@effect/vitest";
import { DurationWords } from "@effected/kit";
import { Duration } from "effect";
import type { DurationWordsOptions, DurationWordsUnit } from "../src/index.js";
import { Fmt } from "../src/index.js";

// The behaviour is pinned in @effected/kit's DurationWords.test.ts; this file pins only the delegation.
describe("Fmt.durationWords", () => {
	it("is kit's DurationWords.format, so a library and a CLI write a duration alike", () => {
		assert.strictEqual(Fmt.durationWords, DurationWords.format);
	});

	it("keeps cli-kit's exported option names working", () => {
		const smallest: DurationWordsUnit = "seconds";
		const options: DurationWordsOptions = { parts: 1, smallest };
		assert.strictEqual(Fmt.durationWords(Duration.minutes(150), options), "2 hours");
	});
});
