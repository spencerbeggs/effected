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
	symlinkSync,
	writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Bundler } from "../../src/Bundler.js";
import { PackageBuildConfig } from "../../src/config/BuildConfig.js";
import { BuildConfigError } from "../../src/errors.js";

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

/**
 * Builds a fresh copy of the fixture, with `files` written over it and `links` as links in its `node_modules`, and
 * answers its published directory.
 */
const build = (
	config: typeof PackageBuildConfig.Encoded,
	files: Readonly<Record<string, string>> = {},
	links: Readonly<Record<string, string>> = {},
	ci = true,
) =>
	Effect.gen(function* () {
		const cwd = makeRoot("build");
		cpSync(FIXTURE, cwd, { recursive: true });
		for (const [name, text] of Object.entries(files)) {
			mkdirSync(dirname(join(cwd, name)), { recursive: true });
			writeFileSync(join(cwd, name), text);
		}
		for (const [name, target] of Object.entries(links)) {
			mkdirSync(join(cwd, "node_modules"), { recursive: true });
			symlinkSync(target, join(cwd, "node_modules", name));
		}
		yield* Bundler.build({
			cwd,
			config: yield* Schema.decodeUnknownEffect(PackageBuildConfig)({ meta: false, ...config }),
			bundle: undefined,
			noExe: true,
			plugins: [],
			ci,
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

interface Issue {
	readonly code?: string;
	readonly text: string;
	readonly file?: string;
	readonly line?: number;
}

/** The `issues.json` of the build that published `pkg`. */
const issuesOf = (pkg: string) =>
	JSON.parse(read(pkg, "../../issues.json")) as {
		readonly errors: ReadonlyArray<Issue>;
		readonly warnings: ReadonlyArray<Issue>;
		readonly suppressed: ReadonlyArray<Issue>;
	};

/** An issue's code, and its file from `src/` on. */
const codeAndFile = ({ code, file }: Issue) => [code, file?.replace(/^.*\/(?=src\/)/, "")];

interface ModelItem {
	readonly name: string;
	readonly canonicalReference: string;
	readonly members?: ReadonlyArray<ModelItem>;
	readonly excerptTokens?: ReadonlyArray<{ readonly text: string; readonly canonicalReference?: string }>;
}

/** The API model of the build that published `pkg`. */
const modelOf = (pkg: string) => JSON.parse(read(pkg, "../meta/modules.api.json")) as ModelItem;

/** Every reference to another item an item's excerpts make, its members' included. */
const madeBy = (item: ModelItem): ReadonlyArray<string> => [
	...(item.excerptTokens ?? []).flatMap((token) => token.canonicalReference ?? []),
	...(item.members ?? []).flatMap(madeBy),
];

/** Hands `./testing`'s vault to a function taking the root's `Vault`. */
const VAULT_CONSUMER = `import { Vault } from "@fixture/modules";
import { peek } from "@fixture/modules/node";
import { fakeVault } from "@fixture/modules/testing";
const take = (vault: Vault): number => Vault.read(vault);
export const taken = take(fakeVault());
export const peeked = peek(Vault.open());
export const made = fakeVault();
`;

/** Type-checks a consumer of the published package. */
const typecheck = (
	pkg: string,
	module: "esnext" | "nodenext",
	moduleResolution: "bundler" | "nodenext",
	source = VAULT_CONSUMER,
) => {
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
	writeFileSync(join(consumer, "src", "index.ts"), source);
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

/** The fixture's manifest with `fields` over it. */
const manifestWith = (fields: Record<string, unknown>): string =>
	JSON.stringify({ ...JSON.parse(readFileSync(join(FIXTURE, "package.json"), "utf-8")), ...fields });

/** A module two entries share, where each uses an export the other does not and neither export needs the other. */
const SHARED = `/** For the index. @public */
export const forIndex = (): string => "index";
/** For another entry. @public */
export const elsewhere = (): string => "elsewhere";
`;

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
					// The published module holds every export its declaration file names.
					const declared = [...vault.matchAll(/^export declare (?:class|function) (\w+)/gm)].map((match) => match[1]);
					const module = yield* Effect.promise(
						() => import(pathToFileURL(join(pkg, "Vault.js")).href) as Promise<Record<string, unknown>>,
					);
					assert.deepStrictEqual(Object.keys(module).sort(), [...declared].sort());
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
					// The barrel sits in `src/`, so the partition's subtree is all of it, in the JavaScript as here.
					"node/node.d.ts",
					"node/testing.d.ts",
					"testing.d.ts",
				]);
				for (const name of declarations(pkg)) assert.isTrue(existsSync(join(pkg, name.replace(".d.ts", ".js"))), name);
				assert.match(read(pkg, "node/Vault.d.ts"), /declare function peek\b/);
				const manifest = JSON.parse(read(pkg, "package.json")) as { readonly exports: unknown };
				for (const target of typesTargets(manifest.exports)) assert.isTrue(existsSync(join(pkg, target)), target);
			}),
		TIMEOUT,
	);

	it.effect(
		"leaves a .cjs a bin shares with the index whole",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build(
					{ declarations: "modules", format: ["esm", "cjs"] },
					{
						"package.json": manifestWith({ exports: { ".": "./src/index.ts" }, bin: { x: "./src/bin/x.ts" } }),
						"src/shared.ts": SHARED,
						"src/index.ts": 'export { forIndex } from "./shared.js";\n',
						"src/bin/x.ts": 'import { elsewhere } from "../shared.js";\nconsole.log(elsewhere());\n',
					},
				);
				for (const file of ["bin/x.cjs", "bin/x.js"]) {
					const run = spawnSync(process.execPath, [join(pkg, file)], { encoding: "utf-8" });
					assert.strictEqual(run.stderr, "", file);
					assert.strictEqual(run.stdout, "elsewhere\n", file);
				}
				const { forIndex } = createRequire(join(pkg, "package.json"))("./index.cjs") as { forIndex: () => string };
				assert.strictEqual(forIndex(), "index");
			}),
		TIMEOUT,
	);

	it.effect(
		"leaves the .cjs of an outSubdir file its barrel never imports able to run",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build(
					{
						declarations: "modules",
						format: ["esm", "cjs"],
						overrides: [{ entries: ["./runtime"], outSubdir: "runtime", format: ["esm", "cjs"] }],
					},
					{
						"package.json": manifestWith({ exports: { ".": "./src/index.ts", "./runtime": "./src/runtime/index.ts" } }),
						"src/runtime/shared.ts": SHARED,
						"src/runtime/index.ts": 'export { forIndex } from "./shared.js";\n',
						"src/runtime/Comp.ts":
							'import { elsewhere } from "./shared.js";\n/** C. @public */\nexport const comp = (): string => elsewhere();\n',
					},
				);
				const require = createRequire(join(pkg, "package.json"));
				const { comp } = require("./runtime/Comp.cjs") as { readonly comp: () => string };
				assert.strictEqual(comp(), "elsewhere");
				const { forIndex } = require("./runtime/index.cjs") as { readonly forIndex: () => string };
				assert.strictEqual(forIndex(), "index");
				assert.isTrue(existsSync(join(pkg, "runtime", "index.d.cts")));
			}),
		TIMEOUT,
	);

	it.effect(
		"publishes each .cjs with the bytes the JS pass wrote: stamped, minified and with its interop footer",
		() =>
			Effect.gen(function* () {
				const files = {
					"src/index.ts": `import { depVersion } from "dep";
export { Vault } from "./Vault.js";
/** The version of the inlined package. @public */
export const version: string = depVersion;
/** The default export. @public */
export default function main(firstArgument: number): number {
	const intermediateValue = firstArgument * 2;
	return intermediateValue > 10 ? intermediateValue + 1 : intermediateValue;
}
`,
					"node_modules/dep/package.json": JSON.stringify({
						name: "dep",
						version: "9.9.9",
						type: "module",
						exports: { types: "./index.d.ts", default: "./index.js" },
					}),
					"node_modules/dep/index.js": "export const depVersion = process.env.__PACKAGE_VERSION__;\n",
					"node_modules/dep/index.d.ts": "export declare const depVersion: string;\n",
				};
				const config = { declarations: "modules", format: ["esm", "cjs"], minify: true } as const;
				const cjsOf = (pkg: string) =>
					Object.fromEntries(
						filesUnder(pkg)
							.filter((name) => name.endsWith(".cjs"))
							.map((name) => [name, read(pkg, name)]),
					);
				const published = cjsOf(yield* build(config, files));
				// With declarations off, the JS pass is the only one to write a `.cjs`.
				const jsPass = cjsOf(yield* build({ ...config, emitDts: false }, files));
				assert.deepStrictEqual(published, jsPass);
				assert.include(published["index.cjs"], "module.exports");
				assert.notInclude(published["index.cjs"], "intermediateValue");
				assert.include(Object.values(published).join("\n"), "9.9.9");
			}),
		TIMEOUT,
	);

	it.effect(
		"refuses partitions on different platforms that trim a module they share",
		() =>
			Effect.gen(function* () {
				const failure = yield* Effect.flip(
					build({ declarations: "modules", overrides: [{ entries: [".", "./testing"], platform: "browser" }] }),
				);
				assert.instanceOf(failure, BuildConfigError);
				assert.strictEqual(failure.path, "overrides");
				assert.include(failure.reason, '"src/Vault.ts"');
				assert.include(failure.reason, "entries node, and entries index, testing");
				assert.include(failure.reason, "peek");
				// On different platforms with nothing shared, the two still build.
				yield* build(
					{ declarations: "modules", overrides: [{ entries: ["./node"], platform: "browser" }] },
					{ "src/node.ts": "/** N. @public */\nexport const n = 1;\n" },
				);
			}),
		TIMEOUT,
	);

	const DEV_TYPES = {
		"src/index.ts": 'import type { Dev } from "devtypes";\n/** D. @public */\nexport const dev: Dev = { on: true };\n',
		"node_modules/devtypes/package.json": JSON.stringify({ name: "devtypes", version: "1.0.0", types: "./index.d.ts" }),
		"node_modules/devtypes/index.d.ts": "export interface Dev {\n\treadonly on: boolean;\n}\n",
	};

	it.effect(
		"refuses a declaration that needs the types of a package the manifest does not declare",
		() =>
			Effect.gen(function* () {
				const onlyDev = { ...DEV_TYPES, "package.json": manifestWith({ devDependencies: { devtypes: "1.0.0" } }) };
				const failure = yield* Effect.flip(build({ declarations: "modules" }, onlyDev));
				assert.instanceOf(failure, BuildConfigError);
				assert.strictEqual(failure.path, "declarations");
				for (const part of ['"devtypes"', "peerDependencies", 'declarations = "rollup"']) {
					assert.include(failure.reason, part);
				}
				// Both remedies it names work.
				assert.include(read(yield* build({}, onlyDev), "index.d.ts"), "interface Dev");
				const declared = { ...DEV_TYPES, "package.json": manifestWith({ dependencies: { devtypes: "1.0.0" } }) };
				const pkg = yield* build({ declarations: "modules" }, declared);
				assert.include(read(pkg, "index.d.ts"), 'from "devtypes"');
				assert.isFalse(existsSync(join(pkg, "node_modules")));
			}),
		TIMEOUT,
	);

	it.effect(
		"keeps an export only the base uses in a module an outSubdir partition also declares",
		() =>
			Effect.gen(function* () {
				const dual = ["esm", "cjs"] as const;
				const pkg = yield* build(
					{
						declarations: "modules",
						format: dual,
						overrides: [{ entries: ["./runtime"], outSubdir: "runtime", format: dual }],
					},
					{
						"package.json": manifestWith({ exports: { ".": "./src/index.ts", "./runtime": "./src/runtime/index.ts" } }),
						"src/index.ts": 'export { forIndex } from "./runtime/shared.js";\n',
						"src/runtime/shared.ts": SHARED,
						"src/runtime/index.ts": 'export { elsewhere } from "./shared.js";\n',
					},
				);
				for (const name of ["runtime/shared.d.ts", "runtime/shared.d.cts"]) {
					assert.include(read(pkg, name), "forIndex", name);
					assert.include(read(pkg, name), "elsewhere", name);
				}
				const consumer = `import { forIndex } from "@fixture/modules";
import { elsewhere } from "@fixture/modules/runtime";
export const both: string = forIndex() + elsewhere();
`;
				for (const mode of ["bundler", "nodenext"] as const) {
					const result = typecheck(pkg, mode === "bundler" ? "esnext" : "nodenext", mode, consumer);
					assert.strictEqual(result.output, "", mode);
					assert.strictEqual(result.status, 0, mode);
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"refuses the types of a workspace-linked devDependency",
		() =>
			Effect.gen(function* () {
				const sibling = makeRoot("sibling");
				writeFileSync(
					join(sibling, "package.json"),
					JSON.stringify({ name: "sibtypes", version: "1.0.0", types: "./index.d.ts" }),
				);
				writeFileSync(join(sibling, "index.d.ts"), "export interface Sib {\n\treadonly on: boolean;\n}\n");
				const links = { sibtypes: sibling };
				const source =
					'import type { Sib } from "sibtypes";\n/** S. @public */\nexport const sib: Sib = { on: true };\n';
				const onlyDev = {
					"src/index.ts": source,
					// A plain version, which pnpm may link too: the fixture is in no workspace to resolve `workspace:` against.
					"package.json": manifestWith({ devDependencies: { sibtypes: "1.0.0" } }),
				};
				const failure = yield* Effect.flip(build({ declarations: "modules" }, onlyDev, links));
				assert.instanceOf(failure, BuildConfigError);
				assert.strictEqual(failure.path, "declarations");
				for (const part of ['"sibtypes"', "peerDependencies", 'declarations = "rollup"']) {
					assert.include(failure.reason, part);
				}
				// Both remedies it names work.
				assert.include(read(yield* build({}, onlyDev, links), "index.d.ts"), "interface Sib");
				const declared = { ...onlyDev, "package.json": manifestWith({ dependencies: { sibtypes: "^1.0.0" } }) };
				const pkg = yield* build({ declarations: "modules" }, declared, links);
				assert.include(read(pkg, "index.d.ts"), 'from "sibtypes"');
			}),
		TIMEOUT,
	);

	it.effect(
		"models each surface once",
		() =>
			Effect.gen(function* () {
				const exports = {
					// Ahead of the index, which still comes first in the model.
					"./Vault": "./src/Vault.ts",
					".": "./src/index.ts",
					"./testing": "./src/testing.ts",
					"./node": "./src/node.ts",
				};
				const files = {
					"package.json": manifestWith({ exports }),
					"src/index.ts": 'export * as Vault from "./Vault.js";\n',
				};
				const pkg = yield* build({ declarations: "modules", meta: {} }, files, {}, false);
				const model = modelOf(pkg);
				assert.deepStrictEqual(
					model.members?.map((entry) => entry.name),
					["", "testing", "node"],
				);
				// What the skipped entry would have held is in the root's namespace, and nowhere beside it.
				assert.deepStrictEqual(
					model.members?.map((entry) => entry.members?.map((item) => [item.name, item.members?.length])),
					[[["Vault", 2]], [["fakeVault", undefined]], [["peek", undefined]]],
				);
				assert.deepStrictEqual([...new Set(madeBy(model))], ["@fixture/modules!Vault.Vault:class"]);
				// The entry is still published.
				assert.isTrue(existsSync(join(pkg, "Vault.d.ts")));
				assert.notInclude(
					issuesOf(pkg).warnings.map((warning) => warning.code),
					"diagnostics-harvest-failed",
				);
			}),
		TIMEOUT,
	);

	it.effect(
		"keeps source positions in diagnostics",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build(
					{ declarations: "modules", meta: {} },
					{
						"src/index.ts": 'export { Vault } from "./Vault.js";\nexport { untagged } from "./deep/extra.js";\n',
						"src/deep/extra.ts": "// One line.\n\n/** U. */\nexport const untagged = 1;\n",
					},
					{},
					false,
				);
				const found = issuesOf(pkg).warnings.filter((warning) => warning.code === "ae-missing-release-tag");
				assert.deepStrictEqual(
					found.map(({ file, line }) => [file?.replace(/^.*\/(?=src\/)/, ""), line]),
					[["src/deep/extra.ts", 4]],
				);
			}),
		TIMEOUT,
	);

	it.effect(
		"a CI build records every entry's diagnostics before the first failure ends it",
		() =>
			Effect.gen(function* () {
				const cwds = roots.length;
				yield* Effect.flip(
					build(
						{ declarations: "modules", meta: {} },
						{
							"src/testing.ts":
								'interface Local {\n\treadonly a: string;\n}\n/** T. @public */\nexport const local = (): Local => ({ a: "" });\n',
							"src/node.ts": "export const untagged = 1;\n",
						},
					),
				);
				const { errors, warnings } = issuesOf(join(roots[cwds] as string, "dist", "prod", "npm", "pkg"));
				assert.deepStrictEqual(errors.map(codeAndFile), [["ae-forgotten-export", "src/testing.ts"]]);
				assert.isTrue(
					warnings.some((w) => w.code === "ae-missing-release-tag" && w.file?.endsWith("src/node.ts") === true),
				);
			}),
		TIMEOUT,
	);

	it.effect(
		"a CI build of an entry naming a root class passes, and its model holds no copy",
		() =>
			Effect.gen(function* () {
				// The class extends a call, so it is declared over a constant no source can export.
				const vault = `const base = (): (new () => { readonly a: string }) => class { readonly a = ""; };
${read(FIXTURE, "src/Vault.ts").replace("class Vault {", "class Vault extends base() {")}`;
				const pkg = yield* build({ declarations: "modules", meta: {} }, { "src/Vault.ts": vault });
				const issues = issuesOf(pkg);
				assert.deepStrictEqual([...issues.errors, ...issues.warnings], []);
				assert.isTrue(issues.suppressed.some((s) => s.code === "ae-forgotten-export" && s.text.includes('"Vault"')));
				const model = modelOf(pkg);
				assert.deepStrictEqual(
					model.members?.map((entry) => entry.members?.map((item) => item.canonicalReference)),
					[
						// The constant stays with its class, whose excerpt names it.
						["@fixture/modules!~Vault_base:var", "@fixture/modules!Vault:class"],
						["@fixture/modules/testing!fakeVault:function(1)"],
						["@fixture/modules/node!peek:function(1)"],
					],
				);
				const [, testing, node] = model.members ?? [];
				for (const entry of [testing, node]) {
					assert.deepStrictEqual(madeBy(entry as ModelItem), ["@fixture/modules!Vault:class"]);
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"a CI build of an entry naming the root by the package's own name passes, and its model holds no copy",
		() =>
			Effect.gen(function* () {
				const vault = `const base = (): (new () => { readonly a: string }) => class { readonly a = ""; };
${read(FIXTURE, "src/Vault.ts").replace("class Vault {", "class Vault extends base() {")}`;
				// `dtsExternals` keeps the name in the published declarations, by a named and by a namespace import.
				const config = { declarations: "modules", dtsExternals: ["@fixture/modules"], meta: {} } as const;
				const testing =
					'import { Vault } from "@fixture/modules";\n/** F. @public */\nexport const fakeVault = (): Vault => Vault.open();\n';
				const node =
					'import type * as Root from "@fixture/modules";\n/** P. @public */\nexport const peek = (vault: Root.Vault): number => vault.a.length;\n';
				const pkg = yield* build(config, { "src/Vault.ts": vault, "src/testing.ts": testing, "src/node.ts": node });
				for (const name of ["testing.d.ts", "node.d.ts"]) assert.include(read(pkg, name), 'from "@fixture/modules"');
				const issues = issuesOf(pkg);
				assert.deepStrictEqual([...issues.errors, ...issues.warnings], []);
				const model = modelOf(pkg);
				assert.deepStrictEqual(
					model.members?.map((entry) => entry.members?.map((item) => item.canonicalReference)),
					[
						["@fixture/modules!~Vault_base:var", "@fixture/modules!Vault:class"],
						["@fixture/modules/testing!fakeVault:function(1)"],
						["@fixture/modules/node!peek:function(1)"],
					],
				);
				for (const entry of model.members?.slice(1) ?? []) {
					assert.deepStrictEqual([...new Set(madeBy(entry))].sort(), ["@fixture/modules!Vault:class"]);
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"a CI build with an unexported local type on a public signature still fails",
		() =>
			Effect.gen(function* () {
				const local = "interface Local {\n\treadonly a: string;\n}\n";
				const failing = (files: Readonly<Record<string, string>>) =>
					Effect.gen(function* () {
						const at = roots.length;
						yield* Effect.flip(build({ declarations: "modules", meta: {} }, files));
						return issuesOf(join(roots[at] as string, "dist", "prod", "npm", "pkg"));
					});
				// The same entry names the root's class, which is excused.
				const own = yield* failing({
					"src/testing.ts": `import { Vault } from "./Vault.js";
${local}/** T. @public */
export const both = (_vault: Vault): Local => ({ a: "" });
`,
				});
				assert.deepStrictEqual(own.errors.map(codeAndFile), [["ae-forgotten-export", "src/testing.ts"]]);
				assert.include(own.errors[0]?.text, '"Local"');
				// Its missing release tag says nothing more.
				assert.deepStrictEqual(own.warnings, []);

				// Every entry reaches this one through `Vault`, and it is one finding.
				const reached = yield* failing({
					"src/Vault.ts": `${local}${read(FIXTURE, "src/Vault.ts").replace(
						"/** Opens a vault. */",
						'/** L. */\n\tlocal(): Local {\n\t\treturn { a: "" };\n\t}\n\n\t/** Opens a vault. */',
					)}`,
				});
				assert.deepStrictEqual(reached.errors.map(codeAndFile), [["ae-forgotten-export", "src/Vault.ts"]]);
				assert.include(reached.errors[0]?.text, '"Local" needs to be exported by the entry point index.d.ts');
				assert.deepStrictEqual(reached.warnings, []);
			}),
		TIMEOUT,
	);

	it.effect(
		"does not merge two declarations of one name",
		() =>
			Effect.gen(function* () {
				const options = (field: string) =>
					`/** ${field}. @public */\nexport interface Options {\n\treadonly ${field}: string;\n}\n`;
				const pkg = yield* build(
					{ declarations: "modules", meta: {} },
					{
						"src/root.ts": options("root"),
						"src/index.ts": 'export { Vault } from "./Vault.js";\nexport type { Options } from "./root.js";\n',
						"src/testing.ts": `import type { Options as RootOptions } from "./root.js";
${options("own")}/** Both. @public */
export function both(_own: Options, _root: RootOptions): void {}
`,
					},
				);
				const testing = modelOf(pkg).members?.[1] as ModelItem;
				assert.deepStrictEqual(
					testing.members?.map((item) => item.canonicalReference),
					["@fixture/modules/testing!both:function(1)", "@fixture/modules/testing!Options:interface"],
				);
				assert.deepStrictEqual(madeBy(testing), [
					"@fixture/modules/testing!Options:interface",
					"@fixture/modules!Options:interface",
				]);
				// Unexported, a type of the same name is not the root's.
				const at = roots.length;
				yield* Effect.flip(
					build(
						{ declarations: "modules", meta: {} },
						{
							"src/root.ts": options("root"),
							"src/index.ts": 'export { Vault } from "./Vault.js";\nexport type { Options } from "./root.js";\n',
							"src/testing.ts":
								"interface Options {\n\treadonly own: string;\n}\n/** F. @public */\nexport function own(_own: Options): void {}\n",
						},
					),
				);
				const { errors } = issuesOf(join(roots[at] as string, "dist", "prod", "npm", "pkg"));
				assert.deepStrictEqual(errors.map(codeAndFile), [["ae-forgotten-export", "src/testing.ts"]]);
				assert.include(errors[0]?.text, '"Options"');
			}),
		TIMEOUT,
	);

	/** `Vault` as a namespace, one link through it that leads somewhere and one that does not. */
	const LINKED = {
		"src/index.ts": 'export * as Vault from "./Vault.js";\nexport { linked } from "./linked.js";\n',
		"src/linked.ts":
			"/**\n * Reads {@link Vault.peek} and {@link Vault.missing}.\n *\n * @public\n */\nexport const linked = 1;\n",
		// From inside the module, `Vault` is its class.
		"src/Vault.ts": read(FIXTURE, "src/Vault.ts").replace("Reads the vault's", "After {@link Vault.open}, reads the"),
	};
	const isLink = ({ code }: Issue): boolean => code === "ae-unresolved-link";

	it.effect(
		"a link through a namespace does not warn, and a dead one does",
		() =>
			Effect.gen(function* () {
				const { warnings, suppressed } = issuesOf(yield* build({ declarations: "modules", meta: {} }, LINKED));
				const found = warnings.filter(isLink);
				assert.deepStrictEqual(found.map(codeAndFile), [["ae-unresolved-link", "src/linked.ts"]]);
				assert.include(found[0]?.text, '"Vault.missing"');
				assert.deepStrictEqual(suppressed.filter(isLink), []);
				// A class that extends a call is the first of its file, where the model names the declaration file.
				const first = yield* build(
					{ declarations: "modules", meta: {} },
					{
						"src/Vault.ts": `const base = (): (new () => { readonly a: string }) => class { readonly a = ""; };
${read(FIXTURE, "src/Vault.ts")
	.replace("class Vault {", "class Vault extends base() {")
	.replace("Holds a secret", "Holds a {@link secret}")}`,
					},
				);
				assert.deepStrictEqual(issuesOf(first).warnings.filter(isLink).map(codeAndFile), [
					["ae-unresolved-link", "src/Vault.ts"],
				]);
				// The control: API Extractor reports a rollup build's links itself, the live ones through a namespace too.
				const rollup = issuesOf(yield* build({ meta: {} }, LINKED, {}, false)).warnings.filter(isLink);
				assert.isAbove(rollup.length, 1);
			}),
		TIMEOUT,
	);

	it.effect(
		"a suppressWarnings rule still suppresses it",
		() =>
			Effect.gen(function* () {
				const suppressWarnings = [{ messageId: "ae-unresolved-link", pattern: "Vault\\.missing" }];
				const { warnings, suppressed } = issuesOf(
					yield* build({ declarations: "modules", meta: { tsdoc: { suppressWarnings } } }, LINKED),
				);
				assert.deepStrictEqual(warnings.filter(isLink), []);
				assert.deepStrictEqual(suppressed.filter(isLink).map(codeAndFile), [["ae-unresolved-link", "src/linked.ts"]]);
			}),
		TIMEOUT,
	);

	/** A model's comment positions are not its own, so the links of its own comments come without a line. */
	const targetsOf = (issues: ReadonlyArray<Issue>) =>
		issues
			.filter(isLink)
			.map(({ text, line }) => [/"([^"]+)"/.exec(text)?.[1], line])
			.sort((a, b) => String(a).localeCompare(String(b)));

	it.effect(
		"a dead link in the comment of a member written inside a type is reported once",
		() =>
			Effect.gen(function* () {
				const index = `import * as Vault from "./Vault.js";
export { Vault };
/** F. @public */
export class Files {
	/** W. */
	static readonly write: {
		/** Live {@link Vault.peek}, dead {@link goneSignature}. */
		(a: string): void;
	} = () => {};
	/** O. */
	static readonly opts: {
		/** Live {@link Files.opts.a}, dead {@link goneStatic}. */
		readonly a?: string;
	} = {};
	/** H. @internal */
	static readonly hush: {
		/** {@link unpublished} */
		readonly a?: string;
	} = {};
}
/** A. @public */
export type Alias = {
	/** Live {@link Alias.a}, dead {@link goneAlias}. */
	readonly a: string;
};
/** f. @public */
export function f(_o: {
	/** Live {@link f.a}, dead {@link goneParameter}. */
	readonly a: string;
}): void {}
/** c. @public */
export const cfg: {
	/** Live {@link cfg.field}, dead {@link goneConstant}. */
	readonly field: string;
} = { field: "" };
`;
				const { warnings } = issuesOf(
					yield* build(
						{ declarations: "modules", meta: {} },
						{ "src/index.ts": index, "src/testing.ts": 'export { Files } from "./index.js";\n' },
					),
				);
				assert.deepStrictEqual(targetsOf(warnings), [
					["goneAlias", 24],
					["goneConstant", 34],
					["goneParameter", 29],
					["goneSignature", 8],
					["goneStatic", 13],
				]);
				for (const { file } of warnings.filter(isLink)) assert.match(file ?? "", /\/src\/index\.ts$/);
			}),
		TIMEOUT,
	);

	it.effect(
		"a link to what the model leaves out is dead, and one to a member of a function's types is not",
		() =>
			Effect.gen(function* () {
				const index = `/** V. @public */
export class Vault {
	/** H. @internal */
	hush(): void {}
	/** P. */
	private priv(): void {
		this.priv();
	}
	/** R. */
	res(): { readonly deep: string } {
		return { deep: "" };
	}
}
/** S {@link unpublished}. @internal */
export const secret = 1;
/** fr. @public */
export function fr(_o: { readonly timeout: number }): { readonly out: 1 } {
	return { out: 1 };
}
/**
 * {@link secret}, {@link Vault.hush}, {@link Vault.priv}, {@link fr.timeout}, {@link fr.out}, {@link Vault.res.deep},
 * {@link fr.gone} and {@link Vault.res.gone}.
 *
 * @public
 */
export const links = 1;
`;
				const { warnings } = issuesOf(
					yield* build(
						{ declarations: "modules", meta: {} },
						{ "src/index.ts": index, "src/testing.ts": "export {};\n", "src/node.ts": "export {};\n" },
					),
				);
				assert.deepStrictEqual(
					targetsOf(warnings).map(([target]) => target),
					["fr.gone", "secret", "Vault.hush", "Vault.priv", "Vault.res.gone"],
				);
			}),
		TIMEOUT,
	);

	it.effect(
		"a bare name means what it means in the module that writes it, or at the root",
		() =>
			Effect.gen(function* () {
				const klass = `import type { Klass } from "./klass.js";
declare const make: <Self>() => <const F>(fields: F) => Klass<Self, F>;
`;
				const { warnings } = issuesOf(
					yield* build(
						{ declarations: "modules", meta: {} },
						{
							"src/index.ts": `export * as V from "./V.js";
export * as W from "./W.js";
export type { Klass } from "./klass.js";
/** Root. @public */
export const root = 1;
interface Hidden {
	readonly h: 1;
}
/** Not {@link Hidden.h}. @public */
export const useHidden = (_h: Hidden): void => {};
`,
							"src/klass.ts": `/** K. @public */
export interface Klass<Self, Fields> {
	new (): Fields & { readonly self?: Self };
}
`,
							"src/V.ts": `${klass}/** Not {@link OnlyW} or {@link Foo.a}, but {@link OnlyV} and {@link root}. @public */
export class Foo extends make<Foo>()({
	/** Not {@link OnlyW}, but {@link OnlyV} and {@link Foo.b}. */
	b: 1,
}) {}
/** V. @public */
export const OnlyV = 1;
`,
							"src/W.ts": `${klass}/** {@link OnlyW}, {@link Foo.a} and {@link root}. @public */
export class Foo extends make<Foo>()({
	/** {@link OnlyW} and {@link Foo.a}. */
	a: 1,
}) {}
/** W. @public */
export const OnlyW = 1;
`,
							// The class is written in V, whatever else exports it.
							"src/testing.ts": 'export { Foo } from "./V.js";\n',
							"src/node.ts": "export {};\n",
						},
						{},
						// Under CI the unexported type fails the build.
						false,
					),
				);
				const found = warnings
					.filter(isLink)
					.map(({ file, text }) => `${file?.split("/").at(-1)} ${/"([^"]+)"/.exec(text)?.[1]}`);
				assert.deepStrictEqual([...new Set(found)].sort(), ["V.ts Foo.a", "V.ts OnlyW", "index.ts Hidden.h"]);
			}),
		TIMEOUT,
	);

	it.effect(
		"a link to a field inherited from an unexported base is live, and one to no field is dead",
		() =>
			Effect.gen(function* () {
				const vault = `/** K. @public */
export interface Klass<Self, Fields> {
	new (): Fields & { readonly self?: Self };
}
declare const make: <Self>() => <const F>(fields: F) => Klass<Self, F>;
/** Foo. @public */
export class Foo extends make<Foo>()({
	/** With {@link Foo.b}, not {@link Foo.zed}. */
	a: 1,
	b: 2,
}) {}
/** From {@link Bar.a}, not {@link Bar.zed}. @public */
export class Bar extends Foo {}
/** From {@link Far.message}. @public */
export class Far extends Error {}
`;
				const { warnings } = issuesOf(
					yield* build(
						{ declarations: "modules", meta: {} },
						{
							"src/index.ts": 'export * as Vault from "./Vault.js";\n',
							"src/Vault.ts": vault,
							"src/testing.ts": "export {};\n",
							"src/node.ts": "export {};\n",
						},
					),
				);
				assert.deepStrictEqual(
					targetsOf(warnings).map(([target]) => target),
					["Bar.zed", "Foo.zed"],
				);
			}),
		TIMEOUT,
	);

	it.effect(
		"a link answers to the names an entry exports, as a rollup build's does",
		() =>
			Effect.gen(function* () {
				const links = ["one", "two", "renamed", "default", "File", "impl", "solo", "Def", "File_2"];
				const commentOf = (targets: ReadonlyArray<string>) =>
					`/** ${targets.map((link) => `{@link ${link}}`).join(" ")} @public */`;
				const files = {
					"src/index.ts": `export { impl as one, impl as two } from "./impl.js";
export { solo as renamed } from "./solo.js";
export { default } from "./Def.js";
export * as V from "./node.js";
export * as W from "./node.js";
/** A TypeScript global's name. @public */
export class File {}
${commentOf(links)}
export const links = 1;
`,
					"src/impl.ts": "/** I. @public */\nexport const impl = (): number => 1;\n",
					"src/solo.ts": "/** S. @public */\nexport const solo = (): number => 1;\n",
					"src/Def.ts": "/** D. @public */\nexport default class Def {}\n",
					"src/node.ts": "/** N. @public */\nexport const n = 1;\n",
				};
				const deadUnder = (declarations: "modules" | "rollup", testing: string) =>
					Effect.gen(function* () {
						const pkg = yield* build({ declarations, meta: {} }, { ...files, "src/testing.ts": testing });
						// API Extractor's own wording names the package first.
						return issuesOf(pkg)
							.warnings.filter(isLink)
							.map(({ file, text }) => {
								const named = [...text.replace(/, in the comment of .*$/, "").matchAll(/"([^"]+)"/g)].at(-1);
								return `${file?.split("/").at(-1)} ${named?.[1]}`;
							})
							.sort();
					});
				const dead = ["Def", "File_2", "impl", "solo"];
				const inIndex = dead.map((name) => `index.ts ${name}`);
				assert.deepStrictEqual(yield* deadUnder("rollup", "export {};\n"), inIndex);
				// Only this layout reads the root's names from a second entry, and a link to a namespace.
				const second = `${commentOf([...links, "V", "W.n"])}\nexport const fake = 1;\n`;
				assert.deepStrictEqual(yield* deadUnder("modules", second), [
					...inIndex,
					...dead.map((name) => `testing.ts ${name}`),
				]);
			}),
		TIMEOUT,
	);

	it.effect(
		"a build that fails still reports its dead links",
		() =>
			Effect.gen(function* () {
				const at = roots.length;
				const local = "interface Local {\n\treadonly a: string;\n}\n";
				yield* Effect.flip(
					build(
						{ declarations: "modules", meta: {} },
						{
							...LINKED,
							"src/testing.ts": `${local}/** T {@link Vault.gone}. @public */\nexport const t = (_l: Local): void => {};\n`,
						},
					),
				);
				const { errors, warnings } = issuesOf(join(roots[at] as string, "dist", "prod", "npm", "pkg"));
				assert.deepStrictEqual(errors.map(codeAndFile), [["ae-forgotten-export", "src/testing.ts"]]);
				assert.deepStrictEqual(
					targetsOf(warnings).map(([target]) => target),
					["Vault.gone", "Vault.missing"],
				);
				assert.isFalse(existsSync(join(roots[at] as string, "dist", "prod", "npm", "meta", "modules.api.json")));
			}),
		TIMEOUT,
	);
});
