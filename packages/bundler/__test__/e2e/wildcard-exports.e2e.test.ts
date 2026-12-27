// @module-tag e2e
/**
 * A source wildcard export (`"./*": "./src/*.ts"`) through the real tsdown, tsgo and API Extractor: the published
 * manifest names every module, each name resolves in Node and in TypeScript, and the model holds each module once, under
 * the namespace the index gives it.
 */
import { spawnSync } from "node:child_process";
import {
	cpSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { Effect, Schema } from "effect";
import { Bundler } from "../../src/Bundler.js";
import { PackageBuildConfig } from "../../src/config/BuildConfig.js";

const TSC = resolve(import.meta.dirname, "../../node_modules/.bin/tsc");
const TIMEOUT = 180_000;

const roots: string[] = [];
afterAll(() => {
	for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const makeRoot = (label: string): string => {
	const root = realpathSync(mkdtempSync(join(tmpdir(), `bundler-wildcard-${label}-`)));
	roots.push(root);
	return root;
};

const MANIFEST = {
	name: "@fixture/wild",
	version: "1.0.0",
	private: true,
	type: "module",
	exports: {
		".": "./src/index.ts",
		"./testing": "./src/testing.ts",
		"./*": "./src/*.ts",
		"./internal/*": null,
	},
	publishConfig: { access: "public" },
};

const VAULT = `import { secret } from "./internal/secret.js";

/**
 * Holds a secret. See {@link @fixture/wild/Lock#Lock} and {@link @fixture/wild/Lock#close}.
 *
 * @public
 */
export class Vault {
	private readonly secret = secret();

	/** Reads the vault's number. */
	static read(vault: Vault): number {
		return vault.secret;
	}
}

/**
 * Opens a vault.
 *
 * @public
 */
export const open = (): Vault => new Vault();
`;

const LOCK = `/**
 * A lock.
 *
 * @public
 */
export interface Lock {
	/** Whether it is closed. */
	readonly closed: boolean;
}

/**
 * Closes a lock.
 *
 * @public
 */
export const close = (_lock: Lock): Lock => ({ closed: true });
`;

const INDEX = 'export * as Lock from "./Lock.js";\nexport * as Vault from "./Vault.js";\n';

const FILES: Readonly<Record<string, string>> = {
	"README.md": "# wild\n",
	"tsconfig.json": JSON.stringify({
		compilerOptions: {
			target: "es2023",
			// Without the DOM's globals, whose own `Lock` API Extractor would rename this one for.
			lib: ["es2023"],
			module: "nodenext",
			moduleResolution: "nodenext",
			strict: true,
			skipLibCheck: true,
			types: [],
		},
		include: ["src"],
	}),
	"src/index.ts": INDEX,
	"src/Vault.ts": VAULT,
	"src/Lock.ts": LOCK,
	"src/testing.ts": `import { Vault } from "./Vault.js";

/**
 * A vault for a test. See {@link @fixture/wild/Vault#open}.
 *
 * @public
 */
export const fakeVault = (): Vault => new Vault();
`,
	"src/internal/secret.ts": "export const secret = (): number => 1;\n",
};

interface Build {
	readonly config?: typeof PackageBuildConfig.Encoded;
	readonly files?: Readonly<Record<string, string>>;
	readonly exports?: Record<string, unknown>;
}

/** Builds a fresh copy of the fixture and answers its published directory. */
const build = ({ config = {}, files = {}, exports = MANIFEST.exports }: Build = {}) =>
	Effect.gen(function* () {
		const cwd = makeRoot("build");
		const written = { ...FILES, "package.json": JSON.stringify({ ...MANIFEST, exports }), ...files };
		for (const [name, text] of Object.entries(written)) {
			mkdirSync(dirname(join(cwd, name)), { recursive: true });
			writeFileSync(join(cwd, name), text);
		}
		yield* Bundler.build({
			cwd,
			config: yield* Schema.decodeUnknownEffect(PackageBuildConfig)({ declarations: "modules", ...config }),
			bundle: undefined,
			noExe: true,
			plugins: [],
			ci: true,
		});
		return join(cwd, "dist", "prod", "npm", "pkg");
	}).pipe(Effect.provide(NodeServices.layer));

const read = (dir: string, name: string): string => readFileSync(join(dir, name), "utf-8");

const exportsOf = (pkg: string) =>
	(JSON.parse(read(pkg, "package.json")) as { readonly exports: Record<string, unknown> }).exports;

const issuesOf = (pkg: string) =>
	JSON.parse(read(pkg, "../../issues.json")) as Record<
		"errors" | "warnings" | "suppressed",
		ReadonlyArray<{ readonly code?: string; readonly text: string }>
	>;

interface ModelItem {
	readonly name: string;
	readonly canonicalReference: string;
	readonly members?: ReadonlyArray<ModelItem>;
}

/** Every reference of the API model, its entry points' included. */
const referencesOf = (pkg: string): ReadonlyArray<string> => {
	const under = (item: ModelItem): ReadonlyArray<string> => [
		item.canonicalReference,
		...(item.members ?? []).flatMap(under),
	];
	return (JSON.parse(read(pkg, "../meta/wild.api.json")) as ModelItem).members?.flatMap(under) ?? [];
};

/** A directory with the published package installed in it. */
const install = (pkg: string): string => {
	const consumer = makeRoot("consumer");
	cpSync(pkg, join(consumer, "node_modules", "@fixture", "wild"), { recursive: true });
	writeFileSync(join(consumer, "package.json"), JSON.stringify({ name: "consumer", type: "module" }));
	return consumer;
};

const runNode = (cwd: string, source: string) =>
	spawnSync(process.execPath, ["--input-type=module", "-e", source], { cwd, encoding: "utf-8" });

/** The references a model holds when each module is in it once, under the index's namespace. */
const ONCE = [
	"@fixture/wild!",
	"@fixture/wild!Lock:namespace",
	"@fixture/wild!Lock.close:function(1)",
	"@fixture/wild!Lock.Lock:interface",
	"@fixture/wild!Lock.Lock#closed:member",
	"@fixture/wild!Vault:namespace",
	"@fixture/wild!Vault.open:function(1)",
	"@fixture/wild!Vault.Vault:class",
	"@fixture/wild!Vault.Vault.read:member(1)",
	"@fixture/wild/testing!",
	"@fixture/wild/testing!fakeVault:function(1)",
];

describe("a source wildcard export", () => {
	it.effect(
		"publishes explicit PascalCase keys",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({ config: { meta: false } });
				const conditions = (name: string) => ({
					types: `./${name}.d.ts`,
					import: `./${name}.js`,
					default: `./${name}.js`,
				});
				assert.deepStrictEqual(Object.entries(exportsOf(pkg)), [
					[".", conditions("index")],
					["./testing", conditions("testing")],
					["./Lock", conditions("Lock")],
					["./Vault", conditions("Vault")],
					["./internal/*", null],
					["./package.json", "./package.json"],
				]);
			}),
		TIMEOUT,
	);

	it.effect(
		"each key resolves in Node and typechecks under bundler and nodenext",
		() =>
			Effect.gen(function* () {
				const consumer = install(yield* build({ config: { meta: false } }));
				const { stdout, stderr } = runNode(
					consumer,
					`const [root, vault, lock, testing] = await Promise.all(
						["", "/Vault", "/Lock", "/testing"].map((sub) => import("@fixture/wild" + sub)),
					);
					console.log(JSON.stringify([
						root.Vault.Vault === vault.Vault,
						root.Lock.close === lock.close,
						testing.fakeVault() instanceof vault.Vault,
					]));`,
				);
				assert.strictEqual(stderr, "");
				assert.strictEqual(stdout.trim(), "[true,true,true]");

				mkdirSync(join(consumer, "src"));
				writeFileSync(
					join(consumer, "src", "index.ts"),
					`import { Lock, Vault } from "@fixture/wild";
import { close } from "@fixture/wild/Lock";
import * as VaultModule from "@fixture/wild/Vault";
import { fakeVault } from "@fixture/wild/testing";
export const read: number = Vault.Vault.read(fakeVault()) + VaultModule.Vault.read(Vault.open());
export const lock: Lock.Lock = close({ closed: false });
`,
				);
				for (const [module, moduleResolution] of [
					["esnext", "bundler"],
					["nodenext", "nodenext"],
				]) {
					const compilerOptions = { module, moduleResolution, target: "es2023", strict: true, noEmit: true, types: [] };
					writeFileSync(join(consumer, "tsconfig.json"), JSON.stringify({ compilerOptions, include: ["src"] }));
					const run = spawnSync(TSC, ["-p", "tsconfig.json", "--pretty", "false"], {
						cwd: consumer,
						encoding: "utf-8",
					});
					assert.strictEqual(`${run.stdout}${run.stderr}`, "");
					assert.strictEqual(run.status, 0);
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"internal is refused by Node",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({ config: { meta: false } });
				// The file is there: only the null key keeps a consumer out.
				assert.include(readdirSync(join(pkg, "internal")), "secret.js");
				const { stdout } = runNode(
					install(pkg),
					'await import("@fixture/wild/internal/secret").catch((error) => console.log(error.code));',
				);
				assert.strictEqual(stdout.trim(), "ERR_PACKAGE_PATH_NOT_EXPORTED");
			}),
		TIMEOUT,
	);

	it.effect(
		"the index re-exports each module's own namespace",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({ config: { meta: false } });
				// rolldown writes the statement as the import and export it stands for. Either way the namespace is the module's
				// own, which a consumer's bundler sees through, and not an object of getters built here.
				for (const [name, suffix] of [
					["index.js", "exports"],
					["index.d.ts", "d_exports"],
				]) {
					const text = read(pkg, name as string);
					for (const module of ["Lock", "Vault"]) {
						assert.include(text, `import * as ${module}_${suffix} from "./${module}.js";`);
						assert.match(text, new RegExp(`export \\{[^}]*\\b${module}_${suffix} as ${module}\\b`));
					}
					assert.notInclude(text, "__exportAll");
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"issues.json has no exports-pattern-unmatched",
		() =>
			Effect.gen(function* () {
				const { errors, warnings } = issuesOf(yield* build());
				// Nor anything else: the links by a module's own subpath resolve too.
				assert.deepStrictEqual([...errors, ...warnings], []);
			}),
		TIMEOUT,
	);

	it.effect(
		"the model holds each module once, under the index's namespace",
		() =>
			Effect.gen(function* () {
				assert.sameMembers([...referencesOf(yield* build())], ONCE);
			}),
		TIMEOUT,
	);

	it.effect(
		"so does the model of an index that names its modules by the package's own name",
		() =>
			Effect.gen(function* () {
				const index = INDEX.replaceAll('"./', '"@fixture/wild/').replaceAll('.js"', '"');
				const pkg = yield* build({
					config: { dtsExternals: ["@fixture/wild/Vault", "@fixture/wild/Lock"] },
					files: { "src/index.ts": index },
				});
				assert.include(read(pkg, "index.d.ts"), '"@fixture/wild/Vault"');
				assert.sameMembers([...referencesOf(pkg)], ONCE);
			}),
		TIMEOUT,
	);

	it.effect(
		"a link by the subpath of a module named as a global resolves",
		() =>
			Effect.gen(function* () {
				const tsconfig = (FILES["tsconfig.json"] as string).replace('["es2023"]', '["es2023","dom"]');
				const pkg = yield* build({ files: { "tsconfig.json": tsconfig } });
				// The control: this is the shape in which API Extractor renames the namespace.
				assert.include(referencesOf(pkg), "@fixture/wild!Lock_2:namespace");
				assert.deepStrictEqual(issuesOf(pkg).warnings, []);
			}),
		TIMEOUT,
	);

	it.effect(
		"a link through a namespace means the same whether or not API Extractor renamed it",
		() =>
			Effect.gen(function* () {
				const live = ["Lock", "Lock.Lock", "Lock.close", "Lock.Lock.closed", "@fixture/wild/Lock#close"];
				const links = [...live, "close", "@fixture/wild#Lock.close", "Lock.nope", "@fixture/wild#Lock.nope"];
				const comment = `/**\n * Text.\n *\n${links.map((link) => ` * - {@link ${link}}\n`).join("")} *\n * @public\n */\n`;
				const files = {
					"src/index.ts": `${INDEX}${comment}export const root = 1;\n`,
					"src/Lock.ts": `${LOCK}${comment}export const inside = 1;\n`,
					"src/Vault.ts": `${VAULT}${comment}export const other = 1;\n`,
				};
				const dom = (FILES["tsconfig.json"] as string).replace('["es2023"]', '["es2023","dom"]');
				for (const [namespace, tsconfig] of [
					["Lock", FILES["tsconfig.json"] as string],
					["Lock_2", dom],
				] as const) {
					const pkg = yield* build({ files: { ...files, "tsconfig.json": tsconfig } });
					assert.include(referencesOf(pkg), `@fixture/wild!${namespace}:namespace`);
					const dead = ["Lock.nope", "@fixture/wild#Lock.nope"];
					assert.sameMembers(
						issuesOf(pkg).warnings.map(({ text }) => text.replace(/^.*resolved: /, "")),
						[
							...dead.map((link) => `"${link}", in the comment of "${namespace}.inside"`),
							...["close", ...dead].map((link) => `"${link}", in the comment of "Vault.other"`),
							...["close", ...dead].map((link) => `"${link}", in the comment of "root"`),
						],
					);
				}
			}),
		TIMEOUT,
	);

	it.effect(
		"a link to a root export named as a global resolves, whatever its kind",
		() =>
			Effect.gen(function* () {
				const live = [
					...["File", "File.size2", "Event", "Event.kind", "Request", "Range", "Range.z", "Image", "Image.width"],
					...["Lib.File", "Lib.File.size", "Req_2", "Req_2.go"],
				];
				// `Shape` is only what `Image` is declared as, and the package exports no `Req` and no `Headers`.
				const dead = ["File.nope", "Event.nope", "Shape", "Req", "Req.go", "Headers"];
				const comment = [...live, ...dead].map((link) => ` * - {@link ${link}}\n`).join("");
				const index = `${INDEX}export * as Lib from "./Lib.js";
export * as Req_2 from "./Req.js";
/** C. @public */
export class File {
	/** S. */
	readonly size2: number = 1;
}
/** I. @public */
export interface Event {
	/** K. */
	readonly kind: string;
}
/** F. @public */
export function Request(): number {
	return 1;
}
/** N. @public */
export declare namespace Range {
	/** Z. */
	const z: number;
}
/** S. @public */
class Shape {
	/** W. */
	readonly width: number = 1;
}
export { Shape as Image };
/**
 * User.
 *
${comment} *
 * @public
 */
export const user = 1;
`;
				const pkg = yield* build({
					files: {
						"tsconfig.json": (FILES["tsconfig.json"] as string).replace('["es2023"]', '["es2023","dom"]'),
						"src/index.ts": index,
						"src/Lib.ts": "/** L. @public */\nexport class File {\n\t/** S. */\n\treadonly size: number = 1;\n}\n",
						"src/Req.ts": "/** G. @public */\nexport const go = (): number => 1;\n",
					},
				});
				// The control: these are the names API Extractor gives them.
				assert.includeMembers(
					[...referencesOf(pkg)],
					[
						"@fixture/wild!File_2:class",
						"@fixture/wild!Event_2:interface",
						"@fixture/wild!Request_2:function(1)",
						"@fixture/wild!Range_2:namespace",
						"@fixture/wild!Image_2:class",
						"@fixture/wild!Lib.File:class",
						"@fixture/wild!Req_2:namespace",
					],
				);
				assert.deepStrictEqual(
					issuesOf(pkg).warnings.map(({ text }) => text.replace(/^.*resolved: /, "")),
					dead.map((link) => `"${link}", in the comment of "user"`),
				);
			}),
		TIMEOUT,
	);

	it.effect(
		"a dead link by a module's subpath is reported",
		() =>
			Effect.gen(function* () {
				const testing = (FILES["src/testing.ts"] as string).replace("Vault#open", "Vault#missing");
				const { warnings } = issuesOf(yield* build({ files: { "src/testing.ts": testing } }));
				assert.deepStrictEqual(
					warnings.map(({ code }) => code),
					["ae-unresolved-link"],
				);
				assert.include(warnings[0]?.text, '"@fixture/wild/Vault#missing"');
			}),
		TIMEOUT,
	);

	it.effect(
		"expands in a rollup build too, a prefixed pattern and a .tsx one beside a condition object",
		() =>
			Effect.gen(function* () {
				const pkg = yield* build({
					config: { declarations: "rollup", meta: false },
					files: {
						"src/rules/NoAny.ts": "/** R. @public */\nexport const noAny = 1;\n",
						"src/ui/My-View.tsx": "/** V. @public */\nexport const view = 1;\n",
					},
					exports: {
						".": "./src/index.ts",
						"./rules/*": "./src/rules/*.ts",
						"./ui/*": "./src/ui/*.tsx",
						"./testing": { types: "./src/testing.ts", import: "./src/testing.ts" },
					},
				});
				assert.deepStrictEqual(Object.keys(exportsOf(pkg)), [
					".",
					"./rules/NoAny",
					"./ui/My-View",
					"./testing",
					"./package.json",
				]);
				const consumer = install(pkg);
				const { stdout } = runNode(
					consumer,
					'console.log((await import("@fixture/wild/rules/NoAny")).noAny + (await import("@fixture/wild/ui/My-View")).view);',
				);
				assert.strictEqual(stdout.trim(), "2");
				assert.deepStrictEqual(issuesOf(pkg).warnings, []);
			}),
		TIMEOUT,
	);
});
