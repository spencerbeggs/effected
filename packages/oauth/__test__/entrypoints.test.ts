import { readFileSync, readdirSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const PACKAGE = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/**
 * What runs in Workers and browsers: the root, each of its modules, which has a subpath of its own, and `./testing`.
 * Each with an import that only a module behind it writes, or that the module itself does where it has none behind it.
 */
const PLATFORM_FREE: ReadonlyArray<readonly [entry: string, behind: string]> = [
	["src/OAuthClient.ts", "@effected/http/HttpTracing"],
	["src/OAuthMetadata.ts", "@effected/http/HttpTracing"],
	["src/Pkce.ts", "@effected/crypto/MessageDigest"],
	["src/TokenSet.ts", "effect/Schema"],
	["src/index.ts", "@effected/http/HttpTracing"],
	["src/testing.ts", "effect/crypto"],
];

/** The package's files below `folder`, as paths from the package. */
const filesOf = (folder: string): ReadonlyArray<string> =>
	readdirSync(resolve(PACKAGE, folder), { recursive: true, encoding: "utf8" })
		.filter((file) => file.endsWith(".ts"))
		.map((file) => `${folder}/${file}`);

/** Whether `file` is the special entry `name` or anything in its folder. */
const isBehind =
	(name: "node" | "testing") =>
	(file: string): boolean =>
		file === `src/${name}.ts` || file.startsWith(`src/${name}/`);

/** Every module reachable from `entry`, types and dynamic imports included, as paths from the package. */
const modulesOf = (entry: string): ReadonlyArray<string> =>
	ModuleGraph.walk(resolve(PACKAGE, entry), { extension: ".ts" }).modules.map((file) => relative(PACKAGE, file));

/** Every import specifier those modules write. */
const importsOf = (entry: string): ReadonlyArray<string> =>
	modulesOf(entry).flatMap((file) => ModuleGraph.specifiers(readFileSync(resolve(PACKAGE, file), "utf8")));

/** What only Node has, or what the kit's Node-side packages bring. */
const isNodeOnly = (specifier: string): boolean =>
	isBuiltin(specifier) || /^@effected\/(?:files|commands)(?:\/|$)/.test(specifier);

describe("entry points", () => {
	it("the root lists its modules and nothing from src/internal", () => {
		const reexported = ModuleGraph.specifiers(readFileSync(resolve(PACKAGE, "src/index.ts"), "utf8"));
		assert.isNotEmpty(reexported);
		assert.isFalse(reexported.some((specifier) => specifier.includes("internal")));
	});

	it("the list of what runs anywhere has every module of the root", () => {
		const modules = readdirSync(resolve(PACKAGE, "src")).filter((file) => /^[A-Z].*\.ts$/.test(file));
		const listed = PLATFORM_FREE.map(([entry]) => entry);
		for (const module of modules) assert.include(listed, `src/${module}`);
	});

	for (const name of ["node", "testing"] as const) {
		it(`./${name} reaches all of its folder, and nothing else reaches any of it`, () => {
			assert.deepStrictEqual(
				modulesOf(`src/${name}.ts`).filter(isBehind(name)).sort(),
				[`src/${name}.ts`, ...filesOf(`src/${name}`)].sort(),
			);
			const others = ["src/node.ts", ...PLATFORM_FREE.map(([entry]) => entry)].filter(
				(entry) => !isBehind(name)(entry),
			);
			assert.isNotEmpty(others);
			for (const entry of others) assert.deepStrictEqual(modulesOf(entry).filter(isBehind(name)), [], entry);
		});
	}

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
