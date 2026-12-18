// The presets a consumer's tsconfig extends. What matters is what a consumer resolves, so these read the built package
// and let the compiler follow `@effected/plugin/tsconfig/ecma.json` through its exports map. The root `globalSetup`
// rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	rmSync,
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, assert, describe, it } from "@effect/vitest";

const PLUGIN = resolve(import.meta.dirname, "..");
const BUILT = join(PLUGIN, "dist/prod/npm/pkg");
const TSC = join(PLUGIN, "node_modules/.bin/tsc");

const scratch = mkdtempSync(join(tmpdir(), "effected-plugin-presets-"));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

interface Preset {
	readonly "//"?: string;
	readonly compilerOptions: Record<string, unknown>;
}

const preset = (file: string) => JSON.parse(readFileSync(join(PLUGIN, "public/tsconfig", file), "utf8")) as Preset;

describe("the tsconfig presets", () => {
	it("ecma.json holds the kit's settings and no custom condition", () => {
		const { compilerOptions } = preset("ecma.json");
		assert.strictEqual(compilerOptions.isolatedDeclarations, false);
		assert.strictEqual(compilerOptions.module, "nodenext");
		assert.isFalse("customConditions" in compilerOptions);
	});

	it("each names where it was copied from", () => {
		assert.include(preset("ecma.json")["//"] ?? "", "@savvy-web/bundler");
		assert.include(preset("root.json")["//"] ?? "", "@savvy-web/silk");
		assert.include(preset("action.json")["//"] ?? "", "@savvy-web/github-action-builder");
	});

	it("action.json is the action preset: bundler resolution, node types, and no state written into dist", () => {
		const { compilerOptions } = preset("action.json");
		assert.strictEqual(compilerOptions.module, "ESNext");
		assert.strictEqual(compilerOptions.moduleResolution, "bundler");
		assert.deepStrictEqual(compilerOptions.types, ["node"]);
		assert.strictEqual(compilerOptions.noEmit, true);
		for (const key of ["incremental", "tsBuildInfoFile", "composite", "outDir", "declarationDir", "customConditions"]) {
			assert.isFalse(key in compilerOptions, key);
		}
	});

	it("root.json is the composite preset", () => {
		assert.strictEqual(preset("root.json").compilerOptions.composite, true);
	});

	it("the built manifest keeps the export, and the files are where it points", () => {
		const manifest = JSON.parse(readFileSync(join(BUILT, "package.json"), "utf8")) as {
			readonly exports: Record<string, unknown>;
		};
		assert.strictEqual(manifest.exports["./tsconfig/*"], "./tsconfig/*");
		assert.isTrue(existsSync(join(BUILT, "tsconfig/ecma.json")), "ecma.json");
		assert.isTrue(existsSync(join(BUILT, "tsconfig/root.json")), "root.json");
		assert.isTrue(existsSync(join(BUILT, "tsconfig/action.json")), "action.json");
	});

	it("the manifest surfaces the bundler's peers to a consumer's install", () => {
		const manifest = JSON.parse(readFileSync(join(BUILT, "package.json"), "utf8")) as {
			readonly peerDependencies: Record<string, string>;
		};
		assert.isString(manifest.peerDependencies.typescript);
		assert.isString(manifest.peerDependencies["@types/node"]);
		// types:check runs effect-tsgo, so the carrier brings it as it brings the compiler.
		assert.isString(manifest.peerDependencies["@effect/tsgo"]);
	});

	it("the compiler follows a consumer's extends through the exports map", () => {
		const consumer = join(scratch, "consumer");
		mkdirSync(join(consumer, "node_modules/@effected"), { recursive: true });
		symlinkSync(BUILT, join(consumer, "node_modules/@effected/plugin"));
		writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify({ extends: "@effected/plugin/tsconfig/ecma.json" }));
		writeFileSync(join(consumer, "a.ts"), "export const a = 1;\n");
		const { status, stdout, stderr } = spawnSync(TSC, ["--showConfig", "-p", consumer], { encoding: "utf8" });
		assert.strictEqual(status, 0, stdout + stderr);
		assert.include(stdout.toLowerCase(), '"verbatimmodulesyntax": true');
	});
});

describe("the Effect language service profile", () => {
	interface Override {
		readonly include: ReadonlyArray<string>;
		readonly options: { readonly diagnosticSeverity: Record<string, string> };
	}
	interface Plugin {
		readonly name: string;
		readonly diagnosticSeverity: Record<string, string>;
		readonly overrides: ReadonlyArray<Override>;
	}
	const plugins = preset("effect.json").compilerOptions.plugins as ReadonlyArray<Plugin>;

	it("is one plugin entry and nothing else, so it composes with any base preset", () => {
		assert.deepStrictEqual(Object.keys(preset("effect.json").compilerOptions), ["plugins"]);
		assert.strictEqual(plugins.length, 1);
		assert.strictEqual(plugins[0]?.name, "@effect/language-service");
	});

	it("turns the two stability rules off: the kit is built on modules they flag", () => {
		assert.strictEqual(plugins[0]?.diagnosticSeverity.unstableApiUsage, "off");
		assert.strictEqual(plugins[0]?.diagnosticSeverity.experimentalApiUsage, "off");
	});

	// An include resolves from the directory of the file that declares it. A relative pattern in a preset
	// is read from the preset directory inside node_modules and matches no consumer file, silently.
	it("roots every override pattern, because a relative one matches nothing from a preset", () => {
		const patterns = plugins[0]?.overrides.flatMap((override) => override.include) ?? [];
		assert.isAbove(patterns.length, 0);
		for (const pattern of patterns) assert.isTrue(pattern.startsWith("/**/"), pattern);
	});

	// `**` does not enter a directory whose name starts with a dot, so a checkout under one (a git worktree
	// in `.claude/worktrees`) loses every override unless the pattern names the dot directory itself.
	it("repeats every override pattern for a checkout inside a dot directory", () => {
		for (const { include } of plugins[0]?.overrides ?? []) {
			const plain = include.filter((pattern) => !pattern.startsWith("/**/.*/"));
			assert.isAbove(plain.length, 0);
			assert.deepStrictEqual(
				include.filter((pattern) => pattern.startsWith("/**/.*/")),
				plain.map((pattern) => `/**/.*${pattern}`),
			);
		}
	});

	it("is shipped, and stock tsc follows it after the base preset and ignores the plugin", () => {
		assert.isTrue(existsSync(join(BUILT, "tsconfig/effect.json")), "effect.json");
		const consumer = join(scratch, "effect-consumer");
		mkdirSync(join(consumer, "node_modules/@effected"), { recursive: true });
		symlinkSync(BUILT, join(consumer, "node_modules/@effected/plugin"));
		writeFileSync(
			join(consumer, "tsconfig.json"),
			JSON.stringify({ extends: ["@effected/plugin/tsconfig/ecma.json", "@effected/plugin/tsconfig/effect.json"] }),
		);
		writeFileSync(join(consumer, "a.ts"), "export const a = 1;\n");
		const { status, stdout, stderr } = spawnSync(TSC, ["--showConfig", "-p", consumer], { encoding: "utf8" });
		assert.strictEqual(status, 0, stdout + stderr);
		assert.include(stdout.toLowerCase(), '"verbatimmodulesyntax": true');
		assert.include(stdout, "@effect/language-service");
	});
});

describe("the action preset, followed by the compiler", () => {
	it("typechecks a CJS default import, excludes the consumer's own dist, and writes nothing", () => {
		const consumer = join(scratch, "action-consumer");
		mkdirSync(join(consumer, "node_modules/@effected"), { recursive: true });
		mkdirSync(join(consumer, "node_modules/cjs-dep"), { recursive: true });
		mkdirSync(join(consumer, "src"), { recursive: true });
		mkdirSync(join(consumer, "dist"), { recursive: true });
		symlinkSync(BUILT, join(consumer, "node_modules/@effected/plugin"));
		symlinkSync(join(PLUGIN, "node_modules/@types"), join(consumer, "node_modules/@types"));
		writeFileSync(
			join(consumer, "node_modules/cjs-dep/package.json"),
			JSON.stringify({ name: "cjs-dep", version: "1.0.0", main: "index.js", types: "index.d.ts" }),
		);
		writeFileSync(join(consumer, "node_modules/cjs-dep/index.js"), "module.exports = class Dep {};\n");
		writeFileSync(join(consumer, "node_modules/cjs-dep/index.d.ts"), "declare class Dep {}\nexport = Dep;\n");
		writeFileSync(
			join(consumer, "tsconfig.json"),
			JSON.stringify({ extends: "@effected/plugin/tsconfig/action.json" }),
		);
		writeFileSync(
			join(consumer, "src/main.ts"),
			'import { readFileSync } from "node:fs";\nimport Dep from "cjs-dep";\nexport const d = new Dep();\nexport const f = readFileSync;\n',
		);
		const { status, stdout, stderr } = spawnSync(TSC, ["-p", consumer], { cwd: consumer, encoding: "utf8" });
		assert.strictEqual(status, 0, stdout + stderr);
		assert.deepStrictEqual(readdirSync(consumer).sort(), ["dist", "node_modules", "src", "tsconfig.json"]);
		assert.deepStrictEqual(readdirSync(join(consumer, "dist")), []);
		const shown = spawnSync(TSC, ["--showConfig", "-p", consumer], { cwd: consumer, encoding: "utf8" });
		assert.strictEqual(shown.status, 0, shown.stdout + shown.stderr);
		const { exclude } = JSON.parse(shown.stdout) as { exclude: string[] };
		assert.deepStrictEqual(
			exclude.map((entry) => entry.slice(entry.indexOf("action-consumer"))),
			["action-consumer/node_modules", "action-consumer/dist"],
		);
		assert.deepStrictEqual(readdirSync(join(consumer, "src")), ["main.ts"]);
	}, 60_000);
});

describe("the ./env ambient declaration", () => {
	it("the built manifest exports it as types only, and the file is shipped", () => {
		const manifest = JSON.parse(readFileSync(join(BUILT, "package.json"), "utf8")) as {
			readonly exports: Record<string, unknown>;
		};
		assert.deepStrictEqual(manifest.exports["./env"], { types: "./env.d.ts" });
		assert.isTrue(existsSync(join(BUILT, "env.d.ts")), "env.d.ts");
	});

	it("a consumer's triple-slash reference types process.env.__PACKAGE_VERSION__ under noPropertyAccessFromIndexSignature", () => {
		const consumer = join(scratch, "env-consumer");
		mkdirSync(join(consumer, "node_modules/@effected"), { recursive: true });
		symlinkSync(BUILT, join(consumer, "node_modules/@effected/plugin"));
		symlinkSync(join(PLUGIN, "node_modules/@types"), join(consumer, "node_modules/@types"));
		writeFileSync(
			join(consumer, "tsconfig.json"),
			JSON.stringify({
				compilerOptions: {
					module: "nodenext",
					strict: true,
					noEmit: true,
					noPropertyAccessFromIndexSignature: true,
					types: ["node"],
				},
				include: ["*.ts"],
			}),
		);
		writeFileSync(
			join(consumer, "a.ts"),
			'/// <reference types="@effected/plugin/env" />\nexport const v: string | undefined = process.env.__PACKAGE_VERSION__;\n',
		);
		const ok = spawnSync(TSC, ["-p", consumer], { encoding: "utf8" });
		assert.strictEqual(ok.status, 0, ok.stdout + ok.stderr);

		// Control: without the reference the same read is an error, so the pass above proves the declaration.
		writeFileSync(join(consumer, "a.ts"), "export const v: string | undefined = process.env.__PACKAGE_VERSION__;\n");
		const bad = spawnSync(TSC, ["-p", consumer], { encoding: "utf8" });
		assert.notStrictEqual(bad.status, 0, "control must fail without the reference");
	}, 60_000);
});
