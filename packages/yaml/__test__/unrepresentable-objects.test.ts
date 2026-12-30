// What the writer does with an object that is neither a plain object nor an
// array: a Date is its ISO 8601 string, and every other one is refused. Both
// routes into the writer are held to the same answer: `Yaml.stringify` and the
// replacement value of `YamlFormat.modify`.

import { assert, describe, it } from "@effect/vitest";
import { Option, Result } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlFormat from "../src/YamlFormat.js";

const EPOCH = "1970-01-01T00:00:00.000Z";

const write = (value: unknown, options?: Yaml.StringifyOptions): string =>
	Result.getOrThrow(Yaml.stringifyResult(value, options));
const modify = (value: unknown, options?: Yaml.StringifyOptions): string =>
	Result.getOrThrow(YamlFormat.modifyToStringResult("v: 1\n", ["v"], value, options));

class Point {
	x = 1;
}
class Hidden {
	#x = 1;
	get x(): number {
		return this.#x;
	}
}

describe("a Proxy of a Date", () => {
	it("is refused in the error channel by both routes", () => {
		const proxy = new Proxy(new Date(0), {});
		for (const value of [proxy, [proxy], { at: proxy }]) {
			const failures = [
				Result.getOrThrow(Result.flip(Yaml.stringifyResult(value))),
				Result.getOrThrow(Result.flip(YamlFormat.modifyToStringResult("v: 1\n", ["v"], value))),
			];
			for (const failure of failures) assert.include(failure.message, "Proxy of a Date");
		}
	});
});

describe("a Date", () => {
	const dates: ReadonlyArray<unknown> = [new Date(0), [new Date(0)], { at: new Date(0), list: [new Date(0), 1] }];

	it("is written as its quoted ISO 8601 string, so it reads back as that string", () => {
		assert.strictEqual(write({ v: new Date(0) }), `v: '${EPOCH}'\n`);
		assert.strictEqual(write(new Date(0)), `'${EPOCH}'\n`);
		for (const date of dates) {
			assert.deepStrictEqual(Result.getOrThrow(Yaml.parseResult(write(date))), JSON.parse(JSON.stringify(date)));
		}
	});

	it("is quoted in the caller's quote style, whatever the scalar style", () => {
		assert.strictEqual(write(new Date(0), Yaml.StringifyOptions.make({ quoteStyle: "double" })), `"${EPOCH}"\n`);
		assert.strictEqual(
			write(new Date(0), Yaml.StringifyOptions.make({ defaultScalarStyle: "double-quoted" })),
			`"${EPOCH}"\n`,
		);
		assert.strictEqual(
			write([new Date(0)], Yaml.StringifyOptions.make({ defaultScalarStyle: "block-literal" })),
			`- '${EPOCH}'\n`,
		);
	});

	it("is written the same by YamlFormat.modify", () => {
		for (const options of [
			undefined,
			Yaml.StringifyOptions.make({ quoteStyle: "double" }),
			Yaml.StringifyOptions.make({ indentSequences: true, indent: 4 }),
			Yaml.StringifyOptions.make({ forceDefaultStyles: true }),
		]) {
			for (const date of dates) assert.strictEqual(modify(date, options), write({ v: date }, options));
		}
	});
});

describe("an object with no YAML form", () => {
	const refused: ReadonlyArray<readonly [name: string, value: unknown]> = [
		["Map", new Map([["k", 1]])],
		["Set", new Set([1])],
		["WeakMap", new WeakMap()],
		["RegExp", /x/],
		["Error", new Error("boom")],
		["URL", new URL("https://example.com/")],
		["Uint8Array", new Uint8Array(2)],
		["ArrayBuffer", new ArrayBuffer(2)],
		["Promise", Promise.resolve(1)],
		["Number", Object(1)],
		["String", Object("s")],
		["Point", new Point()],
		["Hidden", new Hidden()],
		["an Effect Option", Option.some(1)],
		["an object that inherits a value", Object.create({ x: 1 })],
		["an invalid Date", new Date(Number.NaN)],
	];

	for (const [name, value] of refused) {
		it(`${name} is refused by both writers, at any depth`, () => {
			for (const nested of [value, { k: value }, [1, [value]]]) {
				const written = Yaml.stringifyResult({ v: nested });
				if (Result.isSuccess(written)) return assert.fail(`written as ${written.success}`);
				assert.instanceOf(written.failure, Yaml.YamlStringifyError);
				assert.strictEqual(written.failure.diagnostics[0]?.code, "UnrepresentableObject");
				const modified = YamlFormat.modifyToStringResult("v: 1\n", ["v"], nested);
				if (Result.isSuccess(modified)) return assert.fail(`modified to ${modified.success}`);
				assert.instanceOf(modified.failure, YamlFormat.YamlModificationError);
				assert.strictEqual(modified.failure.diagnostics[0]?.code, "UnrepresentableObject");
				assert.strictEqual(modified.failure.diagnostics[0]?.message, written.failure.diagnostics[0]?.message);
			}
		});
	}

	it("the message names the class", () => {
		const written = Yaml.stringifyResult({ v: new Map() });
		assert.isTrue(
			Result.isFailure(written) && written.failure.message.includes("A Map object has no YAML representation"),
		);
	});
});

describe("a plain object is written as a mapping", () => {
	it("with a null prototype, or made by Object.create({})", () => {
		for (const prototype of [null, {}, Object.create(null), Object.prototype]) {
			const value = Object.assign(Object.create(prototype), { a: 1, b: [2] });
			assert.strictEqual(write({ v: value }), "v:\n  a: 1\n  b:\n  - 2\n");
			assert.strictEqual(modify(value), write({ v: value }));
			assert.strictEqual(write(Object.create(prototype)), "{}\n");
		}
	});

	it("with a key named constructor or toJSON", () => {
		assert.strictEqual(write({ constructor: "c", toJSON: "t" }), "constructor: c\ntoJSON: t\n");
	});
});
