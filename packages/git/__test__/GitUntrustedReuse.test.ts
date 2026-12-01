// Untrusted reuse's two wiring rules, without git: every mutating member clears a reuse scope's cache, the
// classification (`MUTATING_MEMBERS`, published as `Git.mutatingMembers`) held to the shape's own `Mutating:`
// TSDoc so a new member cannot be forgotten, and `Git.layerRunOptions` refuses reuse. That a member the tuple names
// gets the write set is GitCheckoutState.test.ts's "a mutating member gets the write set".
// Behaviour against real git: integration/GitUntrustedReuse.int.test.ts.

import { readFileSync } from "node:fs";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit } from "effect";
import { Git } from "../src/Git.js";
import { CurrentRunOptions } from "../src/GitRunOptions.js";

const source = readFileSync(new URL("../src/Git.ts", import.meta.url), "utf8");

/** Each `GitShape` member, and whether its TSDoc opens `Mutating:`. */
const shapeMembers = (): ReadonlyMap<string, boolean> => {
	const start = source.indexOf("export interface GitShape {");
	const body = source.slice(start, source.indexOf("\n}\n", start));
	const members = new Map<string, boolean>();
	for (const match of body.matchAll(/\/\*\*([\s\S]*?)\*\/\s*readonly (\w+):/g)) {
		const doc = (match[1] ?? "").replace(/^\s*\* ?/gm, "").trim();
		members.set(match[2] ?? "", doc.startsWith("Mutating:"));
	}
	return members;
};

/** Each entry of the shape `make` returns, held to name its own member (`withPlatform(x)` provides services only). */
const builtEntries = (): ReadonlyArray<string> => {
	const start = source.indexOf("\treturn wrapMutating({\n\t\tshow,\n");
	assert.isAbove(start, -1, "the shape block was found");
	const block = source.slice(
		start + "\treturn wrapMutating({\n".length,
		source.indexOf("\n\t} satisfies GitShape);\n};", start),
	);
	const entries: Array<string> = [];
	for (const line of block.split("\n")) {
		const match = /^\t\t(\w+)(?:: withPlatform\((\w+)\))?,$/.exec(line);
		assert.isNotNull(match, `unrecognised shape entry: ${line}`);
		if (match?.[2] !== undefined) assert.strictEqual(match[2], match[1]);
		entries.push(match?.[1] ?? "");
	}
	return entries;
};

/** The private `MUTATING_MEMBERS` tuple the wrapper reads, as written. */
const mutatingTuple = (): ReadonlyArray<string> => {
	const start = source.indexOf("const MUTATING_MEMBERS = [\n");
	assert.isAbove(start, -1, "the tuple was found");
	const body = source.slice(start, source.indexOf("] as const", start));
	return [...body.matchAll(/^\t"(\w+)",$/gm)].map((match) => match[1] ?? "");
};

describe("untrusted reuse wiring", () => {
	it("classifies exactly the members whose TSDoc opens Mutating:, and publishes that set", () => {
		const members = shapeMembers();
		// A walk that found nothing would pass the comparisons below.
		assert.strictEqual(members.size, 101);
		const documented = [...members]
			.filter(([, mutating]) => mutating)
			.map(([name]) => name)
			.sort();
		assert.isAbove(documented.length, 40);
		// The shape lists every member once, unwrapped: the wrapper reads the tuple.
		assert.deepStrictEqual([...builtEntries()].sort(), [...members.keys()].sort());
		assert.deepStrictEqual([...mutatingTuple()].sort(), documented);
		assert.deepStrictEqual([...Git.mutatingMembers].sort(), documented);
	});

	it.effect("Git.layerRunOptions refuses reuse: by its type, and as a defect for a cast value", () =>
		Effect.gen(function* () {
			// @ts-expect-error reuse is per scope; the layer takes a boolean only.
			const refused = Git.layerRunOptions({ untrusted: { reuse: "scope" } });
			const exit = yield* Effect.exit(Effect.provide(Effect.service(CurrentRunOptions), refused));
			assert.isTrue(Exit.isFailure(exit));
			if (Exit.isFailure(exit)) {
				assert.isTrue(Cause.hasDies(exit.cause));
				assert.include(String(Cause.squash(exit.cause)), "per scope only");
			}
			// Control: a boolean builds.
			const allowed = yield* Effect.provide(
				Effect.service(CurrentRunOptions),
				Git.layerRunOptions({ untrusted: true }),
			);
			assert.isTrue(allowed.untrusted);
		}),
	);
});
