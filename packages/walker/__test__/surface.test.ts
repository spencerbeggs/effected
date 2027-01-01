// What the package exports, name by name.

import { assert, describe, it } from "@effect/vitest";
import { Walker } from "../src/index.js";

describe("Walker", () => {
	it("holds the upward walks, and one primitive for a search over directories", () => {
		assert.deepStrictEqual(
			Object.getOwnPropertyNames(Walker)
				.filter((name) => !["length", "name", "prototype"].includes(name))
				.sort(),
			[
				"ascend",
				"ascendSync",
				"ascendToMarker",
				"ascendToMarkerSync",
				"ascendWithin",
				"ascendWithinSync",
				"findUpward",
				"findUpwardAll",
				"findUpwardAllSync",
				"findUpwardSync",
				"findUpwardSyncWith",
				"findUpwardWith",
				"firstMatch",
			],
		);
	});
});
