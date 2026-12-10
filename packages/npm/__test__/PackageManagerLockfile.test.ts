// The lockfile filename table, pinned cell by cell: a consumer hashes these
// files for a cache key, and `@effected/lockfiles` detects a format by them.

import { assert, describe, it } from "@effect/vitest";
import { PackageManagerLockfile } from "../src/index.js";

describe("PackageManagerLockfile.filenames", () => {
	it("pins every row, conventional name first", () => {
		assert.deepStrictEqual(PackageManagerLockfile.filenames("npm"), ["package-lock.json", "npm-shrinkwrap.json"]);
		assert.deepStrictEqual(PackageManagerLockfile.filenames("pnpm"), ["pnpm-lock.yaml"]);
		assert.deepStrictEqual(PackageManagerLockfile.filenames("bun"), ["bun.lock", "bun.lockb"]);
	});

	it("hands out frozen arrays, so no caller can edit the shared table", () => {
		for (const manager of ["npm", "pnpm", "bun"] as const) {
			assert.isTrue(Object.isFrozen(PackageManagerLockfile.filenames(manager)));
		}
	});
});
