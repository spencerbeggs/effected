import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Cause, Data } from "effect";
import { assert, describe, it } from "vitest";

/**
 * The `error.type` span attribute of a failed effect is one rule (the failure's `_tag`, else its class name, else
 * `_OTHER`, never its message), and the packages that open spans over a failure may not depend on one another for it:
 * `@effected/lsp` may take no `@effected/*` dependency at all, and `@effected/cli-kit` is its front-end sibling.
 * `@effected/store` names the failure in a log instead. Each carries the rule at `src/internal/errorType.ts`, and every
 * copy must stay byte-identical, so another package copies the file rather than writing the rule again.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGINAL = "packages/cli-kit/src/internal/errorType.ts";

const copies = (): ReadonlyArray<string> =>
	readdirSync(join(ROOT, "packages"))
		.map((name) => `packages/${name}/src/internal/errorType.ts`)
		.filter((path) => path !== ORIGINAL)
		.filter((path) => existsSync(join(ROOT, path)));

class Tagged extends Data.TaggedError("ConfigMissing")<{ readonly message: string }> {}
class Named extends Error {}

describe("the error.type rule's copies", () => {
	it("every package's internal/errorType.ts is byte-identical to @effected/cli-kit's", () => {
		const original = readFileSync(join(ROOT, ORIGINAL), "utf8");
		const drifted = copies().filter((path) => readFileSync(join(ROOT, path), "utf8") !== original);
		assert.deepStrictEqual(drifted, [], `copy ${ORIGINAL} over each drifted file, or change the original first`);
	});

	it("finds the copies it guards", () => {
		// The control: should this list shrink, a package dropped its copy, which needs a reason.
		assert.include(copies(), "packages/lsp/src/internal/errorType.ts");
		assert.include(copies(), "packages/store/src/internal/errorType.ts");
	});

	it("names the type and never the message", async () => {
		const { errorTypeOf } = (await import(join(ROOT, ORIGINAL))) as {
			readonly errorTypeOf: (cause: Cause.Cause<unknown>) => string | undefined;
		};
		const secret = "token=hunter2";
		const throwingTag = Object.defineProperty(new Named(secret), "_tag", {
			get: () => {
				throw new Error(secret);
			},
		});
		const cases: ReadonlyArray<readonly [string, Cause.Cause<unknown>, string | undefined]> = [
			["a tagged failure", Cause.fail(new Tagged({ message: secret })), "ConfigMissing"],
			["a class without a tag", Cause.die(new Named(secret)), "Named"],
			["a tag read that throws falls back to the class", Cause.fail(throwingTag), "Named"],
			["a plain object", Cause.fail({ message: secret }), "_OTHER"],
			["a string", Cause.die(secret), "_OTHER"],
			["an empty tag", Cause.fail({ _tag: "" }), "_OTHER"],
			["an interrupt alone", Cause.interrupt(), undefined],
		];
		for (const [name, cause, expected] of cases) assert.strictEqual(errorTypeOf(cause), expected, name);
		// A Fail is preferred over a Die.
		assert.strictEqual(
			errorTypeOf(Cause.combine(Cause.die(new Named(secret)), Cause.fail(new Tagged({ message: secret })))),
			"ConfigMissing",
		);
	});
});
