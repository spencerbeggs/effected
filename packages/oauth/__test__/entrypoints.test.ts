import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The entry points that run in Workers and browsers. A new one is one line here. */
const PLATFORM_FREE: ReadonlyArray<string> = ["src/index.ts"];

/** Every import specifier reachable from `entry`, with the module that wrote it, types and dynamic imports included. */
const importsOf = (entry: string): ReadonlyArray<string> =>
	ModuleGraph.walk(resolve(PACKAGE, entry), { extension: ".ts" }).modules.flatMap((file) =>
		ModuleGraph.specifiers(readFileSync(file, "utf8")),
	);

/** What only Node has, or what the kit's Node-side packages bring. */
const isNodeOnly = (specifier: string): boolean =>
	specifier.startsWith("node:") || /^@effected\/(?:files|commands)(?:\/|$)/.test(specifier);

describe("entry points", () => {
	it("the root exports the public surface and nothing from src/internal", async () => {
		const main = await import("../src/index.js");
		assert.deepStrictEqual(Object.keys(main).sort(), [
			"OAuthClient",
			"OAuthExpired",
			"OAuthMetadata",
			"OAuthMetadataError",
			"OAuthRequestFailed",
			"OAuthSaveFailed",
			"Pkce",
			"TokenSet",
		]);
		const reexported = ModuleGraph.specifiers(readFileSync(resolve(PACKAGE, "src/index.ts"), "utf8"));
		assert.isNotEmpty(reexported);
		assert.isFalse(reexported.some((specifier) => specifier.includes("internal")));
	});

	for (const entry of PLATFORM_FREE) {
		it(`${entry} reaches nothing of Node`, () => {
			const imports = importsOf(entry);
			// The control: the walk goes through to a module only another module imports.
			assert.include(imports, "@effected/http");
			assert.deepStrictEqual(imports.filter(isNodeOnly), []);
		});
	}

	it("the check sees what it looks for", () => {
		const text = 'import "node:fs";\nexport * from "@effected/files";\nawait import("@effected/commands/x");';
		assert.lengthOf([...ModuleGraph.specifiers(text)].filter(isNodeOnly), 3);
		assert.isFalse(isNodeOnly("@effected/http"));
	});
});
