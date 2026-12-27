// @module-tag e2e
/**
 * `declarations = "modules"` through the real tsdown and tsgo (#1780, #1825): one declaration file per source module,
 * so a class is declared once however many entries reach it, and a consumer can pass what one entry returns to what
 * another entry declares. The rollup build is the control, because it declares the class once per entry.
 */
import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Bundler } from "../../src/Bundler.js";
import { PackageBuildConfig } from "../../src/config/BuildConfig.js";

const FIXTURE = resolve(import.meta.dirname, "../fixtures/declarations-modules");
const TSC = resolve(import.meta.dirname, "../../node_modules/.bin/tsc");
const TIMEOUT = 180_000;

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const makeRoot = (label: string): string => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), `bundler-declarations-${label}-`)));
	roots.push(root);
	return root;
};

/** Builds a fresh copy of the fixture and answers its published directory. */
const build = (config: typeof PackageBuildConfig.Encoded) =>
	Effect.gen(function* () {
		const cwd = makeRoot("build");
		cpSync(FIXTURE, cwd, { recursive: true });
		yield* Bundler.build({
			cwd,
			config: yield* Schema.decodeUnknownEffect(PackageBuildConfig)({ meta: false, ...config }),
			bundle: undefined,
			noExe: true,
			plugins: [],
			ci: true,
		});
		return join(cwd, "dist", "prod", "npm", "pkg");
	}).pipe(Effect.provide(NodeServices.layer));

/** Every file under `dir`, as sorted relative paths. */
const filesUnder = (dir: string): ReadonlyArray<string> =>
	readdirSync(dir, { recursive: true, encoding: "utf-8" })
		.filter((name) => statSync(join(dir, name)).isFile())
		.sort();

const declarations = (dir: string): ReadonlyArray<string> => filesUnder(dir).filter((name) => /\.d\.c?ts$/.test(name));

const read = (dir: string, name: string): string => readFileSync(join(dir, name), "utf-8");

/** Type-checks a consumer that hands `./testing`'s vault to a function taking the root's `Vault`. */
const typecheck = (pkg: string, module: "esnext" | "nodenext", moduleResolution: "bundler" | "nodenext") => {
	const consumer = makeRoot("consumer");
	cpSync(pkg, join(consumer, "node_modules", "@fixture", "modules"), { recursive: true });
	writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "consumer", type: "module" }));
	writeFileSync(
		join(consumer, "tsconfig.json"),
		JSON.stringify({
			compilerOptions: {
				module,
				moduleResolution,
				target: "es2023",
				strict: true,
				exactOptionalPropertyTypes: true,
				skipLibCheck: false,
				declaration: true,
				outDir: "out",
				rootDir: "src",
				types: [],
			},
			include: ["src"],
		}),
	);
	mkdirSync(join(consumer, "src"));
	writeFileSync(
		join(consumer, "src", "index.ts"),
		`import { Vault } from "@fixture/modules";
import { peek } from "@fixture/modules/node";
import { fakeVault } from "@fixture/modules/testing";
const take = (vault: Vault): number => Vault.read(vault);
export const taken = take(fakeVault());
export const peeked = peek(Vault.open());
export const made = fakeVault();
`,
	);
	const run = spawnSync(TSC, ["-p", "tsconfig.json", "--pretty", "false"], { cwd: consumer, encoding: "utf-8" });
	return { status: run.status, output: `${run.stdout}${run.stderr}` };
};

/** Every string under a `types` condition of the emitted manifest's exports. */
const typesTargets = (exports: unknown): ReadonlyArray<string> =>
	exports !== null && typeof exports === "object"
		? Object.entries(exports).flatMap(([key, value]) =>
				key === "types" && typeof value === "string" ? [value] : typesTargets(value),
			)
		: [];

const NODE_PARTITION = { entries: ["./node"], platform: "node" } as const;
/** The same split written the other way round: `./node` stays in the base partition, which builds first. */
const REST_PARTITION = { entries: [".", "./testing"], platform: "node" } as const;

describe('declarations = "modules"', () => {
	it.effect(
		"writes one declaration file per module and declares the class once",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({ declarations: "modules" });
				// Named by module, with no content-hashed shared chunk among them.
				assert.deepStrictEqual(declarations(pkg), ["Vault.d.ts", "index.d.ts", "node.d.ts", "testing.d.ts"]);
				const declaring = declarations(pkg).filter((name) => /declare class Vault\b/.test(read(pkg, name)));
				assert.deepStrictEqual(declaring, ["Vault.d.ts"]);
				assert.isFalse(existsSync(join(pkg, "..", "declarations")));
			}),
		TIMEOUT,
	);

	it.effect(
		"keeps an export only a second entry uses when an override puts that entry in its own partition",
		() =>
			Effect.gen(function* () {
				// Both orders, because the pass that ran last is the one that would trim the other's exports away. `peek` keeps
				// `Vault` alive but not the reverse, so only the second order loses an export to a pass per partition.
				for (const partition of [NODE_PARTITION, REST_PARTITION]) {
					const pkg = yield* build({ declarations: "modules", overrides: [partition] });
					const vault = read(pkg, "Vault.d.ts");
					assert.match(vault, /export declare class Vault\b/);
					assert.match(vault, /export declare function peek\b/);
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"publishes types conditions that name existing files",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({ declarations: "modules" });
				const manifest = JSON.parse(read(pkg, "package.json")) as { readonly exports: unknown };
				const targets = typesTargets(manifest.exports);
				assert.deepStrictEqual([...targets].sort(), ["./index.d.ts", "./node.d.ts", "./testing.d.ts"]);
				for (const target of targets) assert.isTrue(existsSync(join(pkg, target)), target);
			}),
		TIMEOUT,
	);

	it.effect(
		"leaves no map and no dangling sourceMappingURL",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({ declarations: "modules", format: ["esm", "cjs"] });
				assert.isNotEmpty(declarations(pkg));
				assert.deepStrictEqual(
					filesUnder(pkg).filter((name) => name.endsWith(".map")),
					[],
				);
				for (const name of declarations(pkg)) assert.notInclude(read(pkg, name), "sourceMappingURL", name);
				// The control: the line is there to drop, and a rollup build still keeps it.
				const rollup = yield* build({});
				assert.include(read(rollup, "index.d.ts"), "//# sourceMappingURL=");
			}),
		TIMEOUT,
	);

	it.effect(
		"typechecks in a consumer under bundler and nodenext",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({ declarations: "modules" });
				for (const { status, output } of [
					typecheck(pkg, "esnext", "bundler"),
					typecheck(pkg, "nodenext", "nodenext"),
				]) {
					assert.strictEqual(output, "");
					assert.strictEqual(status, 0);
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"the same consumer fails against rollup declarations",
		() =>
			Effect.gen(function* () {
				const { status, output } = typecheck(yield* build({}), "nodenext", "nodenext");
				assert.notStrictEqual(status, 0);
				assert.include(output, "TS2345");
			}),
		TIMEOUT,
	);

	it.effect(
		"a dual package has per-module .d.cts and a .cjs whose classes are shared across entries",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({ declarations: "modules", format: ["esm", "cjs"] });
				assert.deepStrictEqual(
					declarations(pkg).filter((name) => name.endsWith(".d.cts")),
					["Vault.d.cts", "index.d.cts", "node.d.cts", "testing.d.cts"],
				);
				const declaring = declarations(pkg).filter((name) => /declare class Vault\b/.test(read(pkg, name)));
				assert.deepStrictEqual(declaring, ["Vault.d.cts", "Vault.d.ts"]);
				const require = createRequire(join(pkg, "package.json"));
				const { Vault } = require("./index.cjs") as { readonly Vault: new () => object };
				const { fakeVault } = require("./testing.cjs") as { readonly fakeVault: () => object };
				assert.isTrue(fakeVault() instanceof Vault);
			}),
		TIMEOUT,
	);

	it.effect(
		"gives a .cjs and a .d.cts only to the entries whose partition asks for them",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({
					declarations: "modules",
					overrides: [{ entries: ["./node"], format: ["esm", "cjs"] }],
				});
				assert.deepStrictEqual(
					filesUnder(pkg).filter((name) => /\.c(js|ts)$/.test(name)),
					["Vault.cjs", "Vault.d.cts", "node.cjs", "node.d.cts"],
				);
				assert.deepStrictEqual(
					declarations(pkg).filter((name) => name.endsWith(".d.ts")),
					["Vault.d.ts", "index.d.ts", "node.d.ts", "testing.d.ts"],
				);
			}),
		TIMEOUT,
	);

	it.effect(
		"an outSubdir partition gets its own tree",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({
					declarations: "modules",
					overrides: [{ entries: ["./node"], outSubdir: "node" }],
				});
				assert.deepStrictEqual(declarations(pkg), [
					"Vault.d.ts",
					"index.d.ts",
					"node/Vault.d.ts",
					"node/index.d.ts",
					"testing.d.ts",
				]);
				assert.match(read(pkg, "node/Vault.d.ts"), /declare function peek\b/);
				const manifest = JSON.parse(read(pkg, "package.json")) as { readonly exports: unknown };
				for (const target of typesTargets(manifest.exports)) assert.isTrue(existsSync(join(pkg, target)), target);
			}),
		TIMEOUT,
	);
});
