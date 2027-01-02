import { readFileSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * The entry points that run in Workers and browsers, each with a package that only a module behind it imports. A new
 * one is one line here.
 */
const PLATFORM_FREE: ReadonlyArray<readonly [entry: string, behind: string]> = [
	["src/index.ts", "@effected/http/HttpTracing"],
	["src/testing.ts", "effect/crypto"],
];

/** Every module reachable from `entry`, types and dynamic imports included. */
const modulesOf = (entry: string): ReadonlyArray<string> =>
	ModuleGraph.walk(resolve(PACKAGE, entry), { extension: ".ts" }).modules;

/** Every import specifier those modules write. */
const importsOf = (entry: string): ReadonlyArray<string> =>
	modulesOf(entry).flatMap((file) => ModuleGraph.specifiers(readFileSync(file, "utf8")));

/** What only Node has, or what the kit's Node-side packages bring. */
const isNodeOnly = (specifier: string): boolean =>
	isBuiltin(specifier) || /^@effected\/(?:files|commands)(?:\/|$)/.test(specifier);

describe("entry points", () => {
	it("the root exports the public surface and nothing from src/internal", async () => {
		const main = await import("../src/index.js");
		assert.deepStrictEqual(Object.keys(main).sort(), [
			"OAuthClient",
			"OAuthExpiredError",
			"OAuthMetadata",
			"OAuthMetadataError",
			"OAuthRequestFailedError",
			"OAuthSaveFailedError",
			"Pkce",
			"TokenSet",
		]);
		const reexported = ModuleGraph.specifiers(readFileSync(resolve(PACKAGE, "src/index.ts"), "utf8"));
		assert.isNotEmpty(reexported);
		assert.isFalse(reexported.some((specifier) => specifier.includes("internal")));
	});

	it("./testing exports the authorization server alone, and the root does not reach it", async () => {
		const testing = await import("../src/testing.js");
		assert.deepStrictEqual(Object.keys(testing), ["TestAuthServer"]);
		const isTesting = (file: string) => /\/(?:testing|TestAuthServer)\.ts$/.test(file);
		assert.lengthOf(modulesOf("src/testing.ts").filter(isTesting), 2);
		assert.deepStrictEqual(modulesOf("src/index.ts").filter(isTesting), []);
	});

	it("./node exports the callback, the browser, the store and the session, and the other entries reach none of them", async () => {
		const node = await import("../src/node.js");
		assert.deepStrictEqual(Object.keys(node).sort(), [
			"Browser",
			"BrowserError",
			"CallbackError",
			"LoopbackCallback",
			"Session",
			"SignInRequiredError",
			"TokenStore",
			"TokenStoreError",
		]);
		const isNode = (file: string) => /\/(?:node|LoopbackCallback|Browser|Session|TokenStore)\.ts$/.test(file);
		assert.lengthOf(modulesOf("src/node.ts").filter(isNode), 5);
		for (const [entry] of PLATFORM_FREE) assert.deepStrictEqual(modulesOf(entry).filter(isNode), []);
	});

	it("./node brings its own server, so the application chooses the platform layer", () => {
		const imports = importsOf("src/node.ts");
		assert.include(imports, "node:http");
		// What the root may not reach, so its own check below is about something that is there.
		assert.include(imports, "@effected/files/AtomicFile");
		assert.include(imports, "@effected/commands/node");
		assert.deepStrictEqual(
			imports.filter((specifier) => specifier.startsWith("@effect/")),
			[],
		);
	});

	for (const [entry, behind] of PLATFORM_FREE) {
		it(`${entry} reaches nothing of Node`, () => {
			const imports = importsOf(entry);
			// The control: the walk goes through to a module only another module imports.
			assert.include(imports, behind);
			assert.deepStrictEqual(imports.filter(isNodeOnly), []);
		});
	}

	it("the check sees what it looks for", () => {
		const text =
			'import "node:fs";\nimport "http";\nexport * from "@effected/files";\nawait import("@effected/commands/x");';
		assert.lengthOf([...ModuleGraph.specifiers(text)].filter(isNodeOnly), 4);
		assert.isFalse(isNodeOnly("@effected/http/HttpTracing"));
	});
});
