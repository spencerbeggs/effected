// @module-tag int
// Ported from savvy-web/systems packages/tsdown-plugins/__test__/meta/generate.selfref.int.test.ts on 2026-11-06
/**
 * Real API Extractor regression guard for systems#771: Run B (the per-module diagnostics pass) must
 * resolve the package's own name to the BUILT declarations, never the source manifest's `exports`
 * (which point at raw `.ts` sources and fire `ae-wrong-input-file-type` or crash the extractor).
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterEach, assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import type { GenerateMetaOptions } from "../../src/meta/generate.js";
import { generateMeta } from "../../src/meta/generate.js";
import type { DiagnosticInput } from "../../src/report/collector.js";

/** generateMeta runs API Extractor over the scaffold on the host disk. */
const runGenerateMeta = (options: GenerateMetaOptions) =>
	Effect.runPromise(generateMeta(options).pipe(Effect.provide(NodeServices.layer)));

const dirs: string[] = [];
afterEach(() => {
	for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("generateMeta Run B — self-referencing sub-entry (#771)", () => {
	it("resolves the package's own name to the built declarations (no ae-wrong-input-file-type, no harvest failure)", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "meta-selfref-"));
		dirs.push(cwd);
		// Source manifest: self-reference would land on raw .ts sources.
		writeFileSync(
			join(cwd, "package.json"),
			JSON.stringify({
				name: "@scope/selfref",
				version: "1.0.0",
				type: "module",
				exports: { ".": "./src/index.ts", "./sub": "./src/sub.ts" },
			}),
		);
		mkdirSync(join(cwd, "src"), { recursive: true });
		writeFileSync(join(cwd, "src/index.ts"), "export interface Root { r: number }\n");
		writeFileSync(
			join(cwd, "src/sub.ts"),
			'import type { Root } from "@scope/selfref";\nexport declare function useRoot(): Root;\n',
		);
		writeFileSync(
			join(cwd, "tsconfig.json"),
			JSON.stringify({
				compilerOptions: {
					target: "ESNext",
					module: "ESNext",
					moduleResolution: "bundler",
					declaration: true,
					skipLibCheck: true,
					types: [],
				},
				include: [join(cwd, "src/**/*.ts")],
			}),
		);

		// Bundled dts (Run A input) has the self import already inlined.
		const dtsDir = join(cwd, "dist", "prod", "npm", "pkg");
		mkdirSync(dtsDir, { recursive: true });
		writeFileSync(join(dtsDir, "package.json"), JSON.stringify({ name: "@scope/selfref", version: "1.0.0" }));
		writeFileSync(join(dtsDir, "index.d.ts"), "/** @public */\nexport interface Root { r: number }\n");
		writeFileSync(
			join(dtsDir, "sub.d.ts"),
			"/** @public */\ninterface Root { r: number }\n/** @public */\ndeclare function useRoot(): Root;\nexport { Root, useRoot };\n",
		);

		// Per-module declarations (Run B input): NO package.json in this tree, sub.d.ts self-imports.
		const aeInputDir = join(cwd, "dist", "prod", "npm", "declarations");
		mkdirSync(aeInputDir, { recursive: true });
		writeFileSync(join(aeInputDir, "index.d.ts"), "/** @public */\nexport interface Root { r: number }\n");
		writeFileSync(
			join(aeInputDir, "sub.d.ts"),
			'import type * as Root from "@scope/selfref";\n/** @public */\nexport declare function useRoot(): Root.Root;\n',
		);

		const messages: DiagnosticInput[] = [];
		await runGenerateMeta({
			cwd,
			packageName: "@scope/selfref",
			tsconfigPath: join(cwd, "tsconfig.json"),
			dtsDir,
			aeInputDir,
			entries: { index: "index", sub: "sub" },
			exportPaths: { index: ".", sub: "./sub" },
			outMetaDir: join(dtsDir, "..", "meta"),
			localPaths: [],
			tsdoc: { suppressWarnings: [], tagDefinitions: [] },
			onMessage: (e) => messages.push(e),
		});

		const codes = messages.map((m) => m.code);
		assert.deepStrictEqual(
			messages.map((m) => m.text).filter((t) => t.includes("Could not harvest")),
			[],
		);
		assert.notInclude(codes, "ae-wrong-input-file-type", JSON.stringify(messages));
		assert.notInclude(codes, "diagnostics-harvest-failed");
	});
});

describe("generateMeta over one published per-module tree", () => {
	it("maps the package's own name for a listed entry, an unlisted one included", async () => {
		const cwd = mkdtempSync(join(tmpdir(), "meta-selfref-modules-"));
		dirs.push(cwd);
		writeFileSync(join(cwd, "package.json"), JSON.stringify({ name: "@scope/selfref", version: "1.0.0" }));
		writeFileSync(
			join(cwd, "tsconfig.json"),
			JSON.stringify({
				compilerOptions: {
					target: "ESNext",
					module: "ESNext",
					moduleResolution: "bundler",
					skipLibCheck: true,
					types: [],
				},
			}),
		);
		const pkg = join(cwd, "dist", "prod", "npm", "pkg");
		mkdirSync(pkg, { recursive: true });
		writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "@scope/selfref", version: "1.0.0" }));
		writeFileSync(join(pkg, "index.d.ts"), 'export * as Git from "./Git.js";\n');
		writeFileSync(join(pkg, "Git.d.ts"), "/** @public */\nexport interface Repo { r: number }\n");
		writeFileSync(
			join(pkg, "testing.d.ts"),
			'import type { Repo } from "@scope/selfref/Git";\n/** @public */\nexport declare function fake(): Repo;\n',
		);

		const messages: DiagnosticInput[] = [];
		const outMetaDir = join(pkg, "..", "meta");
		await runGenerateMeta({
			cwd,
			packageName: "@scope/selfref",
			tsconfigPath: join(cwd, "tsconfig.json"),
			dtsDir: pkg,
			aeInputDir: pkg,
			entries: { index: "index", Git: "Git", testing: "testing" },
			modelEntries: ["index", "testing"],
			exportPaths: { index: ".", Git: "./Git", testing: "./testing" },
			outMetaDir,
			localPaths: [],
			tsdoc: { suppressWarnings: [], tagDefinitions: [] },
			onMessage: (e) => messages.push(e),
			onSuppressed: (e) => messages.push(e),
		});

		// `Repo` was followed to this package's own file: an unresolved name draws no message at all.
		assert.deepStrictEqual(
			messages.map((m) => [m.code, m.file]),
			[["ae-forgotten-export", join(pkg, "testing.d.ts")]],
		);
		const model = JSON.parse(readFileSync(join(outMetaDir, "selfref.api.json"), "utf-8")) as {
			readonly members: ReadonlyArray<{ readonly name: string }>;
		};
		assert.deepStrictEqual(
			model.members.map((entry) => entry.name),
			["", "testing"],
		);
	});
});
