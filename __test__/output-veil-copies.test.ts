import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * A span over a child process's output ends with a stand-in, and the mechanism is one module: `@effected/commands`'
 * `internal/veil.ts`. Packages that may not depend on `@effected/commands` (`git`, `lsp`, `github-actions`, and `npm`'s
 * vocabulary modules) carry a copy of it at the same path. The veil's correctness rests on a careful reading of core's
 * interruption semantics, so a copy that drifts is a copy whose guarantee nobody re-proved: every copy must stay
 * byte-identical to the original. `http` carries one too, over a message's body and its stream's error.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ORIGINAL = "packages/commands/src/internal/veil.ts";

const copies = (): ReadonlyArray<string> =>
	readdirSync(join(ROOT, "packages"))
		.map((name) => `packages/${name}/src/internal/veil.ts`)
		.filter((path) => path !== ORIGINAL)
		.filter((path) => existsSync(join(ROOT, path)));

describe("the output veil's copies", () => {
	it("every package's internal/veil.ts is byte-identical to @effected/commands' original", () => {
		const original = readFileSync(join(ROOT, ORIGINAL), "utf8");
		const drifted = copies().filter((path) => readFileSync(join(ROOT, path), "utf8") !== original);
		assert.deepStrictEqual(drifted, [], `copy ${ORIGINAL} over each drifted file, or change the original first`);
	});

	it("finds the copies it guards", () => {
		// A control: once the packages that veil their own spawn paths carry their copy, the guard has something to
		// compare. Should this list shrink, a package dropped its veil, which needs a reason.
		const found = copies();
		for (const expected of ["git", "github-actions", "http", "lsp", "npm"]) {
			assert.include(found, `packages/${expected}/src/internal/veil.ts`);
		}
	});
});
