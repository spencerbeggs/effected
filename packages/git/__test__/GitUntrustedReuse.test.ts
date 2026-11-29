// Untrusted reuse's two wiring rules, without git: every mutating member clears a reuse scope's cache, held to
// the shape's own `Mutating:` TSDoc so a new member cannot be forgotten, and `Git.layerRunOptions` refuses reuse.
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

/** Each entry of the shape `make` returns, and whether it is wrapped in `mutating(...)`. */
const builtEntries = (): ReadonlyMap<string, boolean> => {
	const start = source.indexOf("\treturn {\n\t\tshow,\n");
	const block = source.slice(start + "\treturn {\n".length, source.indexOf("\n\t};\n};", start));
	const entries = new Map<string, boolean>();
	for (const line of block.split("\n")) {
		// `withPlatform(...)` only provides the platform services; `mutating(...)` is the classification read here.
		const match = /^\t\t(\w+)(?:: (mutating\()?(?:withPlatform\()?(\w+)\)?\)?)?,$/.exec(line);
		assert.isNotNull(match, `unrecognised shape entry: ${line}`);
		if (match?.[3] !== undefined) assert.strictEqual(match[3], match[1]);
		entries.set(match?.[1] ?? "", match?.[2] !== undefined);
	}
	return entries;
};

describe("untrusted reuse wiring", () => {
	it("wraps exactly the members whose TSDoc opens Mutating:", () => {
		const members = shapeMembers();
		const entries = builtEntries();
		// A walk that found nothing would pass the comparison below.
		assert.strictEqual(members.size, 97);
		assert.isAbove([...members.values()].filter(Boolean).length, 40);
		assert.deepStrictEqual(new Map([...entries].sort()), new Map([...members].sort()));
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
