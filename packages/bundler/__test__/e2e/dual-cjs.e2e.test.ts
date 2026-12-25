// @module-tag e2e
/**
 * The published `.cjs` of a dual package. The declaration pass writes it again over the JS pass's, bundled into one file
 * per entry, so that pass has to apply what the JS pass does to its bytes: `minify`, and an inlined package's own version.
 */
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Bundler } from "../../src/Bundler.js";
import { PackageBuildConfig } from "../../src/config/BuildConfig.js";

const TIMEOUT = 120_000;

const FILES: Readonly<Record<string, string>> = {
	"package.json": JSON.stringify({
		name: "@fixture/dual",
		version: "1.0.0",
		private: true,
		type: "module",
		exports: { ".": "./src/index.ts" },
		dependencies: { dep: "9.9.9" },
		publishConfig: { access: "public" },
	}),
	"tsconfig.json": JSON.stringify({
		compilerOptions: {
			module: "nodenext",
			moduleResolution: "nodenext",
			target: "es2023",
			strict: true,
			skipLibCheck: true,
			types: [],
		},
	}),
	"src/index.ts": `export { depVersion } from "dep";
/** Doubles and carries. @public */
export function carry(firstArgument: number): number {
	const intermediateValue = firstArgument * 2;
	if (intermediateValue > 10) return intermediateValue + 1;
	return intermediateValue;
}
`,
	"node_modules/dep/package.json": JSON.stringify({
		name: "dep",
		version: "9.9.9",
		type: "module",
		exports: { types: "./index.d.ts", default: "./index.js" },
	}),
	"node_modules/dep/index.js": "export const depVersion = process.env.__PACKAGE_VERSION__;\n",
	"node_modules/dep/index.d.ts": "export declare const depVersion: string | undefined;\n",
};

interface Built {
	readonly js: string;
	readonly cjs: string;
	readonly dts: string;
	readonly dcts: string;
	readonly required: { readonly depVersion: string; readonly carry: (n: number) => number };
	/** What an ES module sees by name, which Node's lexer reads out of the `.cjs` text. */
	readonly imported: ReadonlyArray<string>;
}

const buildDual = (minify: boolean): Effect.Effect<Built, unknown> =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			const cwd = realpathSync(mkdtempSync(join(tmpdir(), "bundler-dual-cjs-")));
			for (const [name, text] of Object.entries(FILES)) {
				mkdirSync(dirname(join(cwd, name)), { recursive: true });
				writeFileSync(join(cwd, name), text);
			}
			return cwd;
		}),
		(cwd) =>
			Effect.gen(function* () {
				yield* Bundler.build({
					cwd,
					config: Schema.decodeUnknownSync(PackageBuildConfig)({
						minify,
						format: ["esm", "cjs"],
						bundle: ["dep"],
						meta: false,
					}),
					bundle: undefined,
					noExe: true,
					plugins: [],
					ci: true,
				});
				const file = (name: string) => join(cwd, "dist", "prod", "npm", "pkg", name);
				const text = (name: string) => readFileSync(file(name), "utf8");
				const imported = yield* Effect.promise(
					() => import(pathToFileURL(file("index.cjs")).href) as Promise<Record<string, unknown>>,
				);
				return {
					js: text("index.js"),
					cjs: text("index.cjs"),
					dts: text("index.d.ts"),
					dcts: text("index.d.cts"),
					required: createRequire(file("index.cjs"))("./index.cjs") as Built["required"],
					imported: Object.keys(imported),
				};
			}),
		(cwd) => Effect.sync(() => rmSync(cwd, { recursive: true, force: true })),
	).pipe(Effect.provide(NodeServices.layer));

describe("the .cjs of a dual package", () => {
	it.effect(
		"is minified when the package is, and its declarations are not",
		() =>
			Effect.gen(function* () {
				const minified = yield* buildDual(true);
				const plain = yield* buildDual(false);
				// The control: the names the assertions below look for are in the unminified files.
				for (const text of [plain.js, plain.cjs]) assert.include(text, "intermediateValue");
				for (const text of [minified.js, minified.cjs]) {
					assert.notInclude(text, "intermediateValue");
					assert.notInclude(text, "\n\t");
				}
				assert.strictEqual(minified.dts, plain.dts);
				assert.strictEqual(minified.dcts, plain.dcts);
				assert.include(minified.dcts, "Doubles and carries");
			}),
		TIMEOUT,
	);

	for (const minify of [true, false]) {
		it.effect(
			`keeps an inlined package's own version and every export, ${minify ? "minified" : "unminified"}`,
			() =>
				Effect.gen(function* () {
					const { required, imported } = yield* buildDual(minify);
					assert.strictEqual(required.depVersion, "9.9.9");
					assert.strictEqual(required.carry(6), 13);
					assert.includeMembers([...imported], ["carry", "depVersion"]);
				}),
			TIMEOUT,
		);
	}
});
