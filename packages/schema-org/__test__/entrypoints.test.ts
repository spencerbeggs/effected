import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every module reachable from a module through relative imports, `import type` included, transitively. */
const reachableFrom = (module: string) =>
	ModuleGraph.walk(resolve(SRC, `${module}.ts`), { extension: ".ts" }).modules.map((file) =>
		file.slice(SRC.length + 1),
	);

describe("the vocabulary table stays behind the conformance modules", () => {
	/**
	 * A consumer that only builds graphs must not pay for the vocabulary table.
	 * Review cannot enforce this: one convenience import from any node module
	 * would undo it, and nothing would fail. The bundle budget of
	 * `JsonLdDocument` holds the same for a bundled consumer.
	 */
	it("the document module reaches neither the table nor the modules that read it", () => {
		const reachable = reachableFrom("JsonLdDocument");
		assert.deepStrictEqual(
			reachable.filter((file) => /^(?:internal\/vocabulary|Vocabulary|Conformance)\.ts$/.test(file)),
			[],
			"a module the document needs imports the vocabulary",
		);
		for (const module of ["JsonLdDocument.ts", "NodeRef.ts", "TechArticle.ts", "SoftwareSourceCode.ts", "Thing.ts"]) {
			assert.include(reachable, module, "the walker must see the node modules, or it proves nothing");
		}
	});

	/** The positive control: a typo in the pattern or a walker that resolves nothing would pass the assertion above. */
	it("positive control: the conformance module does reach the table", () => {
		const reachable = reachableFrom("Conformance");
		assert.include(reachable, "Vocabulary.ts");
		assert.include(reachable, "internal/vocabulary.ts");
	});
});
