import { assert, describe, it } from "@effect/vitest";
import { preAuthEncoding } from "../src/internal/dsse.js";

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

describe("preAuthEncoding", () => {
	it("matches the DSSE specification's example", () => {
		assert.deepStrictEqual(
			preAuthEncoding("http://example.com/HelloWorld", utf8("hello world")),
			utf8("DSSEv1 29 http://example.com/HelloWorld 11 hello world"),
		);
	});

	it("counts the type and the payload in bytes, not characters", () => {
		// U+00E9 is one UTF-16 code unit and two UTF-8 bytes.
		const accented = String.fromCodePoint(0xe9);
		assert.deepStrictEqual(
			preAuthEncoding(accented, utf8(accented + accented)),
			utf8(`DSSEv1 2 ${accented} 4 ${accented}${accented}`),
		);
	});

	it("carries payload bytes that are not text unchanged", () => {
		const payload = Uint8Array.of(0x00, 0xff, 0x20);
		assert.deepStrictEqual(preAuthEncoding("t", payload), Uint8Array.of(...utf8("DSSEv1 1 t 3 "), ...payload));
	});
});
