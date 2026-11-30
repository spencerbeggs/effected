import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";
import type { OwnerManifest } from "../lib/scripts/staged-typecheck.js";
import { owningPackage, typecheckCommands } from "../lib/scripts/staged-typecheck.js";

/**
 * The pre-commit typecheck and each package's `types:check` agree (#1487).
 *
 * @remarks
 * The hook once ran the root program alone, under the root's compiler options, over whatever package source the
 * root's files import. A conditional spread typed `{ K: string } | { K?: undefined }` passed git's `types:check`,
 * which sets `exactOptionalPropertyTypes`, and failed the hook, which did not. The hook now also runs the owning
 * packages' `types:check`, and the root program carries the package preset's checking options.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const readJson = (path: string): { readonly compilerOptions: Readonly<Record<string, unknown>> } =>
	JSON.parse(readFileSync(path, "utf8")) as { readonly compilerOptions: Readonly<Record<string, unknown>> };

describe("the root program's compiler options", () => {
	/** Options that only shape emit or file layout, which a `--noEmit` root program never uses. */
	const EMIT_ONLY = new Set([
		"composite",
		"declaration",
		"declarationDir",
		"declarationMap",
		"emitDeclarationOnly",
		"explainFiles",
		"incremental",
		"isolatedDeclarations",
		"outDir",
		"rootDir",
		"sourceMap",
		"tsBuildInfoFile",
		// `${configDir}`-relative, so the same entry names a different directory at the root; neither has @types.
		"typeRoots",
	]);

	it("match every checking option of the preset each package's types:check extends", () => {
		const preset = readJson(join(ROOT, "packages/plugin/public/tsconfig/ecma.json")).compilerOptions;
		const silkRoot = readJson(join(ROOT, "node_modules/@savvy-web/silk/tsconfig/node/root.json")).compilerOptions;
		const root = { ...silkRoot, ...readJson(join(ROOT, "tsconfig.json")).compilerOptions };
		for (const [key, value] of Object.entries(preset)) {
			if (EMIT_ONLY.has(key)) continue;
			// A key the preset gains lands here until the root carries it too, or EMIT_ONLY names it with a reason.
			assert.deepStrictEqual(root[key], value, `root tsconfig.json compilerOptions.${key}`);
		}
	});
});

describe("the packages a staged file adds to the pre-commit typecheck", () => {
	const root = "/repo";
	const manifests: Readonly<Record<string, OwnerManifest>> = {
		"/repo/packages/git": { name: "@effected/git", scripts: { "types:check": "tsc --noEmit" } },
		"/repo/packages/mcp": { name: "@effected/mcp", scripts: { "types:check": "tsc --noEmit" } },
		"/repo/plugin": { name: "@effected/ai-plugins", scripts: {} },
		// A fixture's own manifest under a package, which is not a workspace package.
		"/repo/packages/git/__test__/fixtures/app": { name: "fixture-app", scripts: { "types:check": "tsc" } },
	};
	const workspace = {
		root,
		packageDirs: ["/repo/packages/git", "/repo/packages/mcp", "/repo/plugin"],
		read: (dir: string) => manifests[dir],
		rootCommand: "tsc --noEmit",
	};

	it("names the nearest workspace package above a file, source and tests alike", () => {
		assert.strictEqual(owningPackage("/repo/packages/git/src/Git.ts", workspace), "@effected/git");
		assert.strictEqual(owningPackage("/repo/packages/git/__test__/deep/a.test.ts", workspace), "@effected/git");
	});

	it("passes over a fixture's manifest to the package that holds it", () => {
		assert.strictEqual(owningPackage("/repo/packages/git/__test__/fixtures/app/src/a.ts", workspace), "@effected/git");
	});

	it("names nothing for a root file, a file outside the root, or a package with no types:check", () => {
		assert.isUndefined(owningPackage("/repo/lib/scripts/test-builds.ts", workspace));
		assert.isUndefined(owningPackage("/repo/vitest.config.ts", workspace));
		assert.isUndefined(owningPackage("/elsewhere/packages/git/src/Git.ts", workspace));
		assert.isUndefined(owningPackage("/repo/plugin/__test__/a.ts", workspace));
	});

	it("runs the root program alone when only root files are staged", () => {
		assert.deepStrictEqual(typecheckCommands(["/repo/lib/scripts/a.ts", "/repo/vitest.config.ts"], workspace), [
			"tsc --noEmit",
		]);
	});

	it("adds one turbo run over every owning package, each once and in order", () => {
		const commands = typecheckCommands(
			[
				"/repo/packages/mcp/src/a.ts",
				"/repo/packages/git/src/Git.ts",
				"/repo/packages/git/__test__/Git.test.ts",
				"/repo/lib/scripts/a.ts",
			],
			workspace,
		);
		assert.deepStrictEqual(commands, [
			"tsc --noEmit",
			"pnpm exec turbo run types:check --filter=@effected/git --filter=@effected/mcp --output-logs=errors-only",
		]);
	});
});
