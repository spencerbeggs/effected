import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * No package test declares its own type-equality alias.
 *
 * @remarks
 * Type-level assertions use `assertSame` / `assertNotSame` from `@effected/testing`, and a type that needs a `true`
 * or `false` (inside a mapped type, say) uses core's `Types.Equals`. Eight hand-written `type Equals<A, B>` copies
 * piled up across packages before this test, with two different definitions of "equal" among them.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A local declaration of a type-equality alias, whatever its name's casing. */
const LOCAL_EQUALS = /^\s*(?:export\s+)?type\s+(?:Is)?Equals?\s*</mu;

const testFiles = (): ReadonlyArray<string> =>
	readdirSync(join(ROOT, "packages"), { withFileTypes: true })
		.filter((entry) => entry.isDirectory())
		.flatMap((entry) => {
			const dir = join(ROOT, "packages", entry.name, "__test__");
			try {
				return readdirSync(dir, { recursive: true, encoding: "utf8" })
					.filter((file) => /\.tsx?$/u.test(file))
					.map((file) => join(dir, file));
			} catch {
				return [];
			}
		});

describe("type-equality aliases", () => {
	it("finds the package test files and recognises a local alias", () => {
		// The control: a broken scan or pattern would make the check below vacuous.
		assert.isAbove(testFiles().length, 500);
		assert.match("type Equals<A, B> = A extends B ? true : false;", LOCAL_EQUALS);
		assert.notMatch('import type { Types } from "effect";', LOCAL_EQUALS);
	});

	it("no package test declares its own Equals", () => {
		const offenders = testFiles()
			.filter((file) => LOCAL_EQUALS.test(readFileSync(file, "utf8")))
			.map((file) => file.slice(ROOT.length + 1));
		assert.deepStrictEqual(offenders, [], "use assertSame/assertNotSame from @effected/testing, or Types.Equals");
	});
});
