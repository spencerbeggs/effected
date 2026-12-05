import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * A package has two typechecks, and a build waits on the one that reads no test.
 *
 * @remarks
 * `types:check:src` is the package's program without `__test__`: what it ships and what its build reads. `build`
 * depends on it, and it carries the `^` chain, because a workspace link resolves to a sibling's source and turbo
 * hashes only a task's own package. `types:check` is the whole program, tests included, and is what
 * `pnpm typecheck`, the commit hook and CI run; no build depends on it, so a type error in a test blocks no build,
 * the package's own or a dependent's. Neither `build` nor `types:check:src` hashes `__test__`, so a test edit moves
 * no build's hash. See `okf/decisions/one-build-target-from-source-links.md`.
 */
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

const FULL = "effect-tsgo tsc --noEmit";
const SRC = "effect-tsgo tsc --noEmit -p tsconfig.src.json";
const SRC_CONFIG = {
	$schema: "https://json.schemastore.org/tsconfig.json",
	extends: ["./tsconfig.json", "../../lib/configs/tsconfig.src.json"],
};
const NO_TESTS = "!__test__/**";

interface Task {
	readonly dependsOn?: ReadonlyArray<string>;
	readonly inputs?: ReadonlyArray<string>;
	readonly outputs?: ReadonlyArray<string>;
}

const json = (...path: ReadonlyArray<string>): unknown => JSON.parse(readFileSync(join(ROOT, ...path), "utf8"));
const tasksOf = (...path: ReadonlyArray<string>) =>
	(json(...path) as { readonly tasks: Readonly<Record<string, Task>> }).tasks;
const packages = readdirSync(join(ROOT, "packages")).filter((dir) =>
	existsSync(join(ROOT, "packages", dir, "package.json")),
);

describe("the typecheck a build waits on", () => {
	const tasks = tasksOf("turbo.json");

	it("is the source typecheck, which chains over the workspace dependencies' own", () => {
		assert.deepStrictEqual(tasks.build?.dependsOn, ["types:check:src"]);
		assert.deepStrictEqual(tasks["types:check:src"]?.dependsOn, ["^types:check:src"]);
	});

	it("is what the full typecheck depends on, its own and its dependencies', and never the reverse", () => {
		// It reads its dependencies' sources through the links and none of their tests.
		assert.deepStrictEqual(tasks["types:check"]?.dependsOn, ["types:check:src", "^types:check:src"]);
	});

	it("hashes no test file, and neither does the build", () => {
		assert.include(tasks.build?.inputs ?? [], NO_TESTS);
		assert.include(tasks["types:check:src"]?.inputs ?? [], NO_TESTS);
		assert.notInclude(tasks["types:check"]?.inputs ?? [], NO_TESTS);
		for (const input of tasks["types:check:src"]?.inputs ?? []) assert.notMatch(input, /^__test__/);
	});

	it("hashes the config it extends, and keeps build info apart from the full typecheck's", () => {
		assert.include(tasks["types:check:src"]?.inputs ?? [], "$TURBO_ROOT$/lib/configs/tsconfig.src.json");
		assert.include(tasks.build?.inputs ?? [], "$TURBO_ROOT$/lib/configs/tsconfig.src.json");
		assert.deepStrictEqual(tasks["types:check:src"]?.outputs, ["dist/.tsbuildinfo.src"]);
		assert.deepStrictEqual(tasks["types:check"]?.outputs, ["dist/.tsbuildinfo.lib"]);
		const shared = json("lib", "configs", "tsconfig.src.json") as {
			readonly compilerOptions: { readonly tsBuildInfoFile: string };
			readonly exclude: ReadonlyArray<string>;
		};
		// Both are rooted at the package through the config-directory variable, which this file does not spell.
		assert.isTrue(shared.compilerOptions.tsBuildInfoFile.endsWith("/dist/.tsbuildinfo.src"));
		assert.isTrue(shared.exclude.some((pattern) => pattern.endsWith("/__test__/**/*")));
	});

	it("survives a package's own turbo.json", () => {
		for (const dir of packages) {
			if (!existsSync(join(ROOT, "packages", dir, "turbo.json"))) continue;
			const own = tasksOf("packages", dir, "turbo.json");
			for (const name of ["types:check", "types:check:src"]) assert.isUndefined(own[name], `${dir}: ${name}`);
			const build = own.build;
			if (build?.dependsOn !== undefined && !build.dependsOn.includes("$TURBO_EXTENDS$")) {
				assert.include(build.dependsOn, "types:check:src", dir);
				assert.notInclude(build.dependsOn, "types:check", dir);
			}
			if (build?.inputs !== undefined && !build.inputs.includes("$TURBO_EXTENDS$")) {
				assert.include(build.inputs, NO_TESTS, dir);
			}
		}
	});
});

describe("every package's two typechecks", () => {
	it("are the same two scripts", () => {
		assert.isAbove(packages.length, 50);
		for (const dir of packages) {
			const { scripts } = json("packages", dir, "package.json") as { scripts?: Record<string, string> };
			assert.strictEqual(scripts?.["types:check"], FULL, dir);
			assert.strictEqual(scripts?.["types:check:src"], SRC, dir);
		}
	});

	it("read one source config, which a package extends and adds nothing to", () => {
		for (const dir of packages) {
			assert.deepStrictEqual(json("packages", dir, "tsconfig.src.json"), SRC_CONFIG, dir);
		}
	});
});
