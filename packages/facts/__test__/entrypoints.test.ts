import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import * as root from "../src/index.js";

const ROOT = join(fileURLToPath(new URL(".", import.meta.url)), "..");

/** Every specifier a module imports or re-exports from, dynamic imports included. A TSDoc example is not an import. */
const specifiersOf = (text: string): ReadonlyArray<string> =>
	[...text.replace(/^\s*\*.*$/gm, "").matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|^import\s+)"([^"]+)"/gm)].map(
		(match) => match[1] ?? "",
	);

const allowed = (specifier: string): boolean => /^effect(?:\/|$)/.test(specifier) || /^\.\.?\//.test(specifier);

describe("the package entry", () => {
	it("exports these runtime values and no others", () => {
		assert.deepStrictEqual(Object.keys(root).sort(), ["FactCycle", "FactFailure", "FactGraph", "FactGraphUsageError"]);
		assert.deepStrictEqual(Object.keys(root.FactGraph).sort(), ["label", "make", "nodeId", "set"]);
	});

	it("imports only effect, its subpaths and its own files", () => {
		// The control: the same test flags what it must.
		assert.deepStrictEqual(
			specifiersOf('import "node:fs";\nexport * from "effective";\nimport type { A } from "./A.js";').filter(
				(specifier) => !allowed(specifier),
			),
			["node:fs", "effective"],
		);
		const files = readdirSync(join(ROOT, "src"), { recursive: true, encoding: "utf8" }).filter((file) =>
			file.endsWith(".ts"),
		);
		const imports = files.flatMap((file) =>
			specifiersOf(readFileSync(join(ROOT, "src", file), "utf8")).map((specifier) => ({ file, specifier })),
		);
		assert.include(
			imports.map(({ specifier }) => specifier),
			"effect/reactivity",
		);
		assert.deepStrictEqual(
			imports.filter(({ specifier }) => !allowed(specifier)),
			[],
		);
	});

	it("peers on effect alone and depends on nothing", () => {
		const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as Record<string, object>;
		assert.deepStrictEqual(Object.keys(manifest.peerDependencies ?? {}), ["effect"]);
		assert.isUndefined(manifest.dependencies);
	});
});
