// The read members `GitRunOptions.untrusted`'s TSDoc lists by hand ("What it covers"), held to the service's surface:
// every `GitShape` member that `Git.mutatingMembers` does not name, so a new read member cannot be left off the list.
// The classification itself is held to each member's `Mutating:` TSDoc by GitUntrustedReuse.test.ts.

import { readFileSync } from "node:fs";
import { assert, describe, it } from "@effect/vitest";
import { Git } from "../src/Git.js";
import { SHAPE_FLOOR, shapeMembers } from "./shapeMembers.js";

const runOptionsSource = readFileSync(new URL("../src/GitRunOptions.ts", import.meta.url), "utf8");

/** Every backticked name in the list, from the local read members through the network reads. */
const listedReads = (): ReadonlyArray<string> => {
	const opening = "The read set reaches the local read";
	const start = runOptionsSource.indexOf(opening);
	assert.isAbove(start, -1, "the list's opening sentence was found");
	const end = runOptionsSource.indexOf("; the write set every mutating", start);
	assert.isAbove(end, start, "the list's closing clause was found");
	return [...runOptionsSource.slice(start, end).matchAll(/`(\w+)`/g)].map((match) => match[1] ?? "");
};

describe("GitRunOptions.untrusted's list of read members", () => {
	it("names every GitShape member that is not mutating, each once", () => {
		const members = shapeMembers();
		// A walk that found nothing would pass the comparison below.
		assert.isAbove(members.size, SHAPE_FLOOR);
		const mutating = new Set<string>(Git.mutatingMembers);
		const reads = [...members.keys()].filter((name) => !mutating.has(name)).sort();
		assert.isAbove(reads.length, 40);
		const listed = listedReads();
		assert.strictEqual(new Set(listed).size, listed.length, "no member is listed twice");
		assert.deepStrictEqual([...listed].sort(), reads);
	});
});
