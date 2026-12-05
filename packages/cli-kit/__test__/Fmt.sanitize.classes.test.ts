import { assert, describe, it } from "@effect/vitest";
import { UntrustedText } from "@effected/kit";
import { Fmt } from "../src/index.js";

// `Fmt.sanitize` is for a terminal and `UntrustedText` for an agent or a JSON consumer. They must not disagree on
// what a control character is, so this pins the terminal's class to the kit's predicate over every code point.
describe("Fmt.sanitize and UntrustedText agree on the control class", () => {
	it("removes exactly the kit's control characters, less tab, line feed and carriage return", () => {
		const mismatches: Array<string> = [];
		let removed = 0;
		for (let cp = 0; cp <= 0x10ffff; cp++) {
			if (cp >= 0xd800 && cp <= 0xdfff) continue;
			const char = String.fromCodePoint(cp);
			const expected = cp === 0x09 ? " " : cp === 0x0a || cp === 0x0d ? char : UntrustedText.isControl(cp) ? "" : char;
			if (expected === "") removed++;
			if (Fmt.sanitize(`a${char}b`) !== `a${expected}b`) mismatches.push(`U+${cp.toString(16)}`);
		}
		assert.deepStrictEqual(mismatches, []);
		// 65 control characters, less the three it keeps or rewrites.
		assert.strictEqual(removed, 62);
	});

	it("keeps what only the kit's forms remove: bidi controls, TAG and invisible characters", () => {
		for (const cp of [0x202e, 0x2066, 0x200b, 0x200d, 0xfeff, 0xe0041, 0x2800]) {
			const char = String.fromCodePoint(cp);
			assert.strictEqual(Fmt.sanitize(`a${char}b`), `a${char}b`, `U+${cp.toString(16)}`);
			assert.notStrictEqual(UntrustedText.line(`a${char}b`), `a${char}b`, `U+${cp.toString(16)}`);
		}
	});
});
