import { assert, describe, it } from "@effect/vitest";
import { Cause, Data } from "effect";
import * as ErrorType from "../src/ErrorType.js";

class Tagged extends Data.TaggedError("ConfigMissing")<{ readonly message: string }> {}
class Named extends Error {}

const SECRET = "token=hunter2";

describe("ErrorType.fromCause names the type and never the message", () => {
	const throwingTag = Object.defineProperty(new Named(SECRET), "_tag", {
		get: () => {
			throw new Error(SECRET);
		},
	});
	const cases: ReadonlyArray<readonly [string, Cause.Cause<unknown>, string | undefined]> = [
		["a tagged failure", Cause.fail(new Tagged({ message: SECRET })), "ConfigMissing"],
		["a class without a tag", Cause.die(new Named(SECRET)), "Named"],
		["a tag read that throws, by its class", Cause.fail(throwingTag), "Named"],
		["a plain object", Cause.fail({ message: SECRET }), "_OTHER"],
		["a string", Cause.die(SECRET), "_OTHER"],
		["an empty tag", Cause.fail({ _tag: "" }), "_OTHER"],
		["an interrupt alone", Cause.interrupt(), undefined],
		[
			"a failure beside a defect, by the failure",
			Cause.combine(Cause.die(new Named(SECRET)), Cause.fail(new Tagged({ message: SECRET }))),
			"ConfigMissing",
		],
	];
	for (const [name, cause, expected] of cases) {
		it(name, () => assert.strictEqual(ErrorType.fromCause(cause), expected));
	}
});
