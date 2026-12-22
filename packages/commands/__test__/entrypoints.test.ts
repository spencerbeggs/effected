// The main entry imports nothing platform-shaped: the spawner arrives through
// `R`, and the sync facade's Node binding lives behind `./node-sync`. A
// re-export of that subpath from `src/index.ts` would put `node:child_process`
// in front of every consumer, so this suite walks the main entry's relative
// imports and pins both halves.

import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "../src");

/** Every import specifier in a module, as written. */
const specifiersOf = (file: string): ReadonlyArray<string> => ModuleGraph.specifiers(readFileSync(file, "utf8"));

/** Every module reachable from an entrypoint through relative imports, transitively. */
const reachableFrom = (entry: string) => ModuleGraph.walk(entry, { extension: ".ts" }).modules;

describe("entrypoint boundary", () => {
	const main = reachableFrom(resolve(SRC, "index.ts"));

	it("nothing reachable from `.` is ./node-sync", () => {
		assert.deepStrictEqual(
			main.filter((file) => file.endsWith("src/node-sync.ts")),
			[],
		);
	});

	it("nothing reachable from `.` imports a node: built-in", () => {
		const offenders = main.filter((file) => specifiersOf(file).some((specifier) => specifier.startsWith("node:")));
		assert.deepStrictEqual(offenders, []);
	});

	it("positive control: the walker reaches the sync facade, and ./node-sync does import node:", () => {
		assert.isTrue(main.some((file) => file.endsWith("src/ToolDiscoverySync.ts")));
		assert.isTrue(specifiersOf(resolve(SRC, "node-sync.ts")).includes("node:child_process"));
	});

	it("positive control: `.` reaches the new pure modules, and only ./node-sync reaches the Node-bound ones", () => {
		for (const module of [
			"src/RunOnce.ts",
			"src/internal/runOnceMachine.ts",
			"src/PrebuiltBinary.ts",
			"src/ExecutableLookup.ts",
			"src/ModuleImport.ts",
		]) {
			assert.isTrue(
				main.some((file) => file.endsWith(module)),
				module,
			);
		}
		const nodeSync = reachableFrom(resolve(SRC, "node-sync.ts"));
		for (const module of ["src/ModuleResolution.ts", "src/internal/anchor.ts"]) {
			assert.isTrue(
				nodeSync.some((file) => file.endsWith(module)),
				module,
			);
			assert.isFalse(
				main.some((file) => file.endsWith(module)),
				module,
			);
		}
	});
});

// `./node-bounded` is for a program that does not load Effect at all, so the
// claim is about what a consumer installs: the BUILT entry. The source walk
// above cannot make it (a bundler could inline or add an import), so this
// suite reads `dist/prod/npm/pkg`, then loads the entry where `effect` cannot
// be resolved.
describe("./node-bounded loads without effect", () => {
	const BUILT = resolve(SRC, "../dist/prod/npm/pkg");

	/** Every built module reachable from `entry`, relative to the build, and every bare specifier any of them imports. */
	const builtGraphOf = (entry: string) => {
		const { modules, packages } = ModuleGraph.walk(resolve(BUILT, entry));
		return { modules: modules.map((file) => file.slice(BUILT.length + 1)), packages };
	};

	it("the built entry is one module that imports node: built-ins only", () => {
		const { modules, packages } = builtGraphOf("node-bounded.js");
		assert.deepStrictEqual(modules, ["node-bounded.js"]);
		assert.deepStrictEqual(packages, ["node:child_process", "node:process"]);
	});

	it("the built declarations import nothing at all", () => {
		assert.deepStrictEqual(specifiersOf(resolve(BUILT, "node-bounded.d.ts")), []);
	});

	it("positive control: the same walk finds effect behind ./node-sync and the main entry", () => {
		assert.include(builtGraphOf("node-sync.js").packages, "effect");
		assert.include(builtGraphOf("index.js").packages, "effect");
	});

	it("the published manifest maps ./node-bounded to that module", () => {
		const manifest = JSON.parse(readFileSync(resolve(BUILT, "package.json"), "utf8")) as {
			readonly exports: Record<string, unknown>;
		};
		assert.deepStrictEqual(manifest.exports["./node-bounded"], {
			types: "./node-bounded.d.ts",
			import: "./node-bounded.js",
			default: "./node-bounded.js",
		});
	});

	it("it imports and runs where effect cannot be resolved, and ./node-sync does not", () => {
		// A copy of the built package under the OS temp directory has no `node_modules` above it to find `effect` in.
		const dir = mkdtempSync(join(tmpdir(), "effected-commands-noeffect-"));
		try {
			const pkg = join(dir, "pkg");
			cpSync(BUILT, pkg, { recursive: true });
			const load = (entry: string, body: string) =>
				spawnSync(
					process.execPath,
					[
						"--input-type=module",
						"-e",
						`const m = await import(${JSON.stringify(pathToFileURL(join(pkg, entry)).href)}); ${body}`,
					],
					{ cwd: dir, encoding: "utf8", env: { PATH: process.env.PATH ?? "" } },
				);
			const bounded = load(
				"node-bounded.js",
				`const r = await m.runBounded(process.execPath, ["-e", "console.log(42)"], { timeoutMs: 60000 }); process.stdout.write(JSON.stringify(r));`,
			);
			assert.strictEqual(bounded.status, 0, bounded.stderr);
			assert.deepStrictEqual(JSON.parse(bounded.stdout), {
				_tag: "Exited",
				code: 0,
				stdout: "42\n",
				stderr: "",
				stdoutTruncated: false,
				stderrTruncated: false,
			});
			// Control: `effect` really is unresolvable there, so the pass above is not an accident of the location.
			const nodeSync = load("node-sync.js", "");
			assert.notStrictEqual(nodeSync.status, 0);
			assert.match(nodeSync.stderr, /ERR_MODULE_NOT_FOUND[\s\S]*'effect'|Cannot find package 'effect'/);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
