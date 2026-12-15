import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every module reachable from an entrypoint through relative imports, `import type` included, transitively. */
const reachableFrom = (entry: string) => ModuleGraph.walk(entry, { extension: ".ts" }).modules;

describe("entrypoint boundary", () => {
	/**
	 * The whole point of the two-entrypoint split: a consumer who only builds
	 * graphs must not pay for the vocabulary table. Review cannot enforce this —
	 * one convenience import from any node module would silently undo it, and
	 * nothing would fail — so it is asserted structurally.
	 */
	it("nothing reachable from `.` imports the vocabulary dataset", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));

		const offenders = reachable.filter((file) => /internal\/vocabulary\.ts$/.test(file));

		assert.deepStrictEqual(
			offenders,
			[],
			"a module reachable from the default entrypoint imports the vocabulary table, which defeats the split",
		);
	});

	it("nothing reachable from `.` imports Vocabulary or Conformance either", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));

		const offenders = reachable.filter((file) => /src\/(Vocabulary|Conformance)\.ts$/.test(file));

		assert.deepStrictEqual(offenders, [], "the validator and its data belong behind `./conformance`");
	});

	/**
	 * The positive control. Without it the two assertions above would pass just
	 * as well against a typo in the path regex, an empty reachable set, or a
	 * walker that silently resolves nothing.
	 */
	it("positive control: the conformance entrypoint DOES reach the dataset", () => {
		const reachable = reachableFrom(resolve(SRC, "conformance-entry.ts"));

		assert.isAbove(reachable.length, 1, "the walker must actually resolve imports");
		assert.isTrue(
			reachable.some((file) => /src\/Vocabulary\.ts$/.test(file)),
			"if this fails the walker is broken and the assertions above prove nothing",
		);
	});

	it("the walker sees the node modules from `.`, or it is proving nothing", () => {
		const reachable = reachableFrom(resolve(SRC, "index.ts"));

		for (const module of ["JsonLdDocument.ts", "NodeRef.ts", "TechArticle.ts", "SoftwareSourceCode.ts", "Thing.ts"]) {
			assert.isTrue(
				reachable.some((file) => file.endsWith(`/${module}`)),
				`${module} must be reachable from the default entrypoint`,
			);
		}
	});
});
