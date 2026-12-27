import { assert, describe, it } from "vitest";
import type { PackageFacts } from "../lib/scripts/full-test-projects.js";
import { projectFlags, requestedProjects } from "../lib/scripts/full-test-projects.js";

/** Which packages a dispatched Deep Tests run of the full tier selects (#1415). */
const packages: ReadonlyArray<PackageFacts> = [
	{ name: "@effected/markdown-lint", hasDepthAwareTests: true },
	{ name: "@effected/glob", hasDepthAwareTests: true },
	{ name: "@effected/xdg", hasDepthAwareTests: false },
];

describe("requestedProjects", () => {
	it("returns every depth-aware package for an empty request", () => {
		assert.deepStrictEqual(requestedProjects(packages, []), ["@effected/glob", "@effected/markdown-lint"]);
	});

	it("returns the named packages, sorted", () => {
		assert.deepStrictEqual(requestedProjects(packages, ["@effected/markdown-lint", "@effected/glob"]), [
			"@effected/glob",
			"@effected/markdown-lint",
		]);
	});

	// A dispatch that names nothing runnable must fail, not report a green run of zero tests.
	it("refuses an unknown name and a package with no depth-aware tests", () => {
		assert.throws(() => requestedProjects(packages, ["@effected/nope"]), /@effected\/nope/);
		assert.throws(() => requestedProjects(packages, ["@effected/xdg"]), /no depth-aware tests/);
	});
});

describe("projectFlags", () => {
	it("prints one --project flag per name, and nothing for none", () => {
		assert.strictEqual(
			projectFlags(["@effected/glob", "@effected/markdown-lint"]),
			"--project @effected/glob --project @effected/markdown-lint",
		);
		assert.strictEqual(projectFlags([]), "");
	});
});
