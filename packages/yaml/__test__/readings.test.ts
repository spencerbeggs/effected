// How one text reads: its value, or the refusal. Every expected value is the
// `yaml` package's (2.9.1), written here as a literal; a text it refuses is
// refused here too.

import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import * as Yaml from "../src/Yaml.js";

/** Reads the whole stream, so a text that becomes two documents shows. */
const reads = (cases: ReadonlyArray<readonly [text: string, ...documents: ReadonlyArray<unknown>]>): void => {
	for (const [text, ...documents] of cases) {
		assert.deepStrictEqual(Yaml.parseAllResult(text), Result.succeed(documents), JSON.stringify(text));
	}
};

const refused = (texts: ReadonlyArray<string>): void => {
	for (const text of texts) assert.isTrue(Result.isFailure(Yaml.parseAllResult(text)), JSON.stringify(text));
};

describe("a quoted scalar of several lines", () => {
	it("may hold a blank line, whatever the line breaks", () => {
		reads([
			['a: "x\r\n\r\n  y"\r\n', { a: "x\ny" }],
			["a: 'x\r\n\r\n  y'\r\n", { a: "x\ny" }],
			['a: "x\r\n  \r\n\r\n  y"\r\n', { a: "x\n\ny" }],
			['k:\r\n  a: "x\r\n\r\n    y"\r\n  b: 1\r\n', { k: { a: "x\ny", b: 1 } }],
		]);
	});

	it("is refused where a line is not indented past its key", () => {
		refused(['a: "x\r\ny"\r\n', 'a: "x\r\n\r\ny"\r\n', 'a: "x\n\ny"\n']);
	});
});
