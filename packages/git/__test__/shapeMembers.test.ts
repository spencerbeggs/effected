// The GitShape walker the structural tests read the surface through: a member's TSDoc is its own, never a documented
// option field's that sits between two members.

import { assert, describe, it } from "@effect/vitest";
import { SHAPE_FLOOR, shapeMembers } from "./shapeMembers.js";

const FIXTURE = [
	"export interface GitShape {",
	"\t/** Reads the thing. */",
	"\treadonly first: (",
	"\t\tcwd: string,",
	"\t\toptions?: {",
	"\t\t\t/** How deep to read. */",
	"\t\t\treadonly depth?: number;",
	"\t\t},",
	"\t) => Effect.Effect<string>;",
	"\t/**",
	"\t * Mutating: writes the thing.",
	"\t */",
	"\treadonly second: (cwd: string) => Effect.Effect<void>;",
	"}",
	"",
].join("\n");

describe("shapeMembers", () => {
	it("reads each member's own TSDoc past a documented optional option field", () => {
		assert.deepStrictEqual(
			[...shapeMembers(FIXTURE)],
			[
				["first", false],
				["second", true],
			],
		);
	});

	it("reads src/Git.ts by default", () => {
		assert.isAbove(shapeMembers().size, SHAPE_FLOOR);
	});
});
