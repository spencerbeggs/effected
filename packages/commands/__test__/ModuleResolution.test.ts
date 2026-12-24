import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { Cause, Effect, Exit, Option, Redacted } from "effect";
import { ModuleLoadError, ModuleResolution } from "../src/ModuleResolution.js";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..");

const throwingEsm = (): string => {
	throw new Error("import.meta.resolve is not supported");
};

describe("ModuleResolution.resolve", () => {
	it("resolves from a directory anchor spelled without a trailing separator", () => {
		const resolved = ModuleResolution.resolve("effect", { from: PKG });
		assert.isTrue(Option.isSome(resolved));
		assert.include(Option.getOrThrow(resolved), "effect");
	});

	it("resolves from a module URL anchor, and from a directory with a trailing separator", () => {
		const fromUrl = ModuleResolution.resolve("effect", { from: import.meta.url });
		const fromSlash = ModuleResolution.resolve("effect", { from: `${PKG}/` });
		assert.deepStrictEqual(fromUrl, fromSlash);
		assert.isTrue(Option.isSome(fromUrl));
	});

	it("a directory anchor resolves INSIDE the directory, not from its parent", () => {
		const root = mkdtempSync(join(tmpdir(), "modres-"));
		try {
			const inner = join(root, "project");
			// `only-inside` is installed under project/node_modules — reachable from the project dir, not its parent.
			const installed = join(inner, "node_modules", "only-inside");
			mkdirSync(installed, { recursive: true });
			writeFileSync(join(installed, "package.json"), JSON.stringify({ name: "only-inside", main: "index.js" }));
			writeFileSync(join(installed, "index.js"), "module.exports = 1;\n");
			assert.isTrue(Option.isSome(ModuleResolution.resolve("only-inside", { from: inner })));
			assert.isTrue(Option.isNone(ModuleResolution.resolve("only-inside", { from: root })));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	it("tries the ESM resolver first and takes its file: answer", () => {
		const target = join(PKG, "package.json");
		const resolved = ModuleResolution.resolve("anything", { from: PKG, esm: () => pathToFileURL(target).href });
		assert.deepStrictEqual(resolved, Option.some(target));
	});

	it("falls through to CommonJS when the ESM resolver throws (Vite's module runner)", () => {
		const viaThrow = ModuleResolution.resolve("effect", { from: PKG, esm: throwingEsm });
		assert.deepStrictEqual(viaThrow, ModuleResolution.resolve("effect", { from: PKG }));
		assert.isTrue(Option.isSome(viaThrow));
	});

	it("falls through to CommonJS when the ESM answer is not a file: URL", () => {
		const resolved = ModuleResolution.resolve("effect", { from: PKG, esm: () => "node:fs" });
		assert.deepStrictEqual(resolved, ModuleResolution.resolve("effect", { from: PKG }));
	});

	it("answers none for a missing package and for an unexported subpath, never throwing", () => {
		assert.isTrue(Option.isNone(ModuleResolution.resolve("definitely-not-installed-xyz", { from: PKG })));
		assert.isTrue(Option.isNone(ModuleResolution.resolve("effect/definitely-not-exported", { from: PKG })));
	});

	it("realPath resolves symlinks in an ESM answer; CommonJS resolution is already real", () => {
		const root = mkdtempSync(join(tmpdir(), "modres-"));
		try {
			const real = join(root, "real.js");
			writeFileSync(real, "");
			const link = join(root, "link.js");
			symlinkSync(real, link);
			const esm = () => pathToFileURL(link).href;
			assert.deepStrictEqual(ModuleResolution.resolve("x", { from: root, esm }), Option.some(link));
			assert.deepStrictEqual(
				ModuleResolution.resolve("x", { from: root, esm, realPath: true }),
				Option.some(realpathSync(real)),
			);
			// Node's require.resolve realpaths by default (no --preserve-symlinks).
			assert.deepStrictEqual(
				ModuleResolution.resolve("./link.js", { from: `${root}/` }),
				Option.some(realpathSync(real)),
			);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("ModuleResolution.isStale", () => {
	it("is true only for a path or file: URL that no longer exists; a bare specifier is never stale", () => {
		const root = mkdtempSync(join(tmpdir(), "modres-"));
		const file = join(root, "entry.js");
		writeFileSync(file, "");
		try {
			assert.isFalse(ModuleResolution.isStale(file));
			assert.isFalse(ModuleResolution.isStale(pathToFileURL(file).href));
			rmSync(file);
			assert.isTrue(ModuleResolution.isStale(file));
			assert.isTrue(ModuleResolution.isStale(pathToFileURL(file).href));
			assert.isFalse(ModuleResolution.isStale("vitest/node"));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("ModuleResolution.load", () => {
	it("hands the importer a file: URL for a path, and a URL or bare specifier through unchanged", async () => {
		const seen: Array<string> = [];
		const importer = async (url: string): Promise<unknown> => {
			seen.push(url);
			return { ok: url };
		};
		const path = join(PKG, "package.json");
		const namespace = await ModuleResolution.load(path, { importer });
		await ModuleResolution.load(pathToFileURL(path).href, { importer });
		await ModuleResolution.load("vitest/node", { importer });
		assert.deepStrictEqual(seen, [pathToFileURL(path).href, pathToFileURL(path).href, "vitest/node"]);
		assert.deepStrictEqual(namespace, { ok: pathToFileURL(path).href });
	});

	it("defaults to a real dynamic import", async () => {
		const resolved = Option.getOrThrow(ModuleResolution.resolve("effect", { from: PKG }));
		const namespace = (await ModuleResolution.load(resolved)) as { readonly Option?: unknown };
		assert.isDefined(namespace.Option);
	});
});

/** A project directory holding the given files under `node_modules`, removed when the test's scope closes. */
const project = (files: Readonly<Record<string, string>>) =>
	Effect.acquireRelease(
		Effect.sync(() => {
			const root = realpathSync(mkdtempSync(join(tmpdir(), "modopt-")));
			for (const [path, text] of Object.entries(files)) {
				const file = join(root, "node_modules", path);
				mkdirSync(dirname(file), { recursive: true });
				writeFileSync(file, text);
			}
			return root;
		}),
		(root) => Effect.sync(() => rmSync(root, { recursive: true, force: true })),
	);

const manifest = (fields: Readonly<Record<string, unknown>>) => JSON.stringify({ version: "1.0.0", ...fields });

describe("ModuleResolution.loadOptional", () => {
	it.effect("answers the module's namespace for an installed package", () =>
		Effect.gen(function* () {
			const root = yield* project({
				"@acme/sdk/package.json": manifest({ name: "@acme/sdk", type: "module", main: "index.js" }),
				"@acme/sdk/index.js": "export const scan = () => 42;\n",
			});
			const sdk = yield* ModuleResolution.loadOptional("@acme/sdk", { from: root });
			const { scan } = Option.getOrThrow(sdk) as { readonly scan: () => number };
			assert.strictEqual(scan(), 42);
		}),
	);

	it.effect("answers none, and imports nothing, when the package is not installed", () =>
		Effect.gen(function* () {
			const root = yield* project({});
			const importer = () => Promise.reject(new Error("the importer must not run"));
			for (const specifier of ["absent", "absent/sub", "@acme/absent", "@acme/absent/sub/path"]) {
				assert.deepStrictEqual(
					yield* ModuleResolution.loadOptional(specifier, { from: root, importer }),
					Option.none(),
					specifier,
				);
			}
		}),
	);

	it.effect("a module the package imports being absent is a load failure, not an absent package", () =>
		Effect.gen(function* () {
			const root = yield* project({
				"esm/package.json": manifest({ name: "esm", type: "module", main: "index.js" }),
				"esm/index.js": 'import "its-missing-dependency";\n',
				"cjs/package.json": manifest({ name: "cjs", main: "index.js" }),
				"cjs/index.js": 'require("its-missing-dependency");\n',
			});
			const esm = yield* Effect.flip(ModuleResolution.loadOptional("esm", { from: root }));
			assert.strictEqual(esm.reason, "loadFailed");
			assert.strictEqual(esm.code, "ERR_MODULE_NOT_FOUND");
			const cjs = yield* Effect.flip(ModuleResolution.loadOptional("cjs", { from: root }));
			assert.strictEqual(cjs.reason, "loadFailed");
			assert.strictEqual(cjs.code, "MODULE_NOT_FOUND");
		}),
	);

	it.effect("an installed package that does not resolve is unresolvable, not absent", () =>
		Effect.gen(function* () {
			const root = yield* project({
				"no-entry/package.json": manifest({ name: "no-entry", main: "gone.js" }),
				"import-only/package.json": manifest({
					name: "import-only",
					type: "module",
					exports: { ".": { import: "./index.js" } },
				}),
				"import-only/index.js": "export const ok = true;\n",
				"broken/package.json": "{",
			});
			const reasonOf = (specifier: string) =>
				Effect.map(Effect.flip(ModuleResolution.loadOptional(specifier, { from: root })), (error) => error.reason);
			assert.strictEqual(yield* reasonOf("no-entry"), "unresolvable");
			assert.strictEqual(yield* reasonOf("no-entry/sub.js"), "unresolvable");
			assert.strictEqual(yield* reasonOf("broken"), "unresolvable");
			const error = yield* Effect.flip(ModuleResolution.loadOptional("import-only", { from: root }));
			assert.strictEqual(error.reason, "unresolvable");
			assert.strictEqual(error.code, "ERR_PACKAGE_PATH_NOT_EXPORTED");
			// The caller's own `import.meta.resolve` reads the `import` condition, so the same package loads through it.
			const esm = () => pathToFileURL(join(root, "node_modules/import-only/index.js")).href;
			const loaded = yield* ModuleResolution.loadOptional("import-only", { from: root, esm });
			assert.strictEqual((Option.getOrThrow(loaded) as { readonly ok: boolean }).ok, true);
		}),
	);

	it.effect("an esm answer naming a file that is not there is a miss, as it is for CommonJS", () =>
		Effect.gen(function* () {
			const root = yield* project({ "no-entry/package.json": manifest({ name: "no-entry", main: "gone.js" }) });
			// `import.meta.resolve` builds the URL without looking for the file.
			const esm = (specifier: string) => pathToFileURL(join(root, "node_modules", specifier, "gone.js")).href;
			const error = yield* Effect.flip(ModuleResolution.loadOptional("no-entry", { from: root, esm }));
			assert.strictEqual(error.reason, "unresolvable");
			assert.deepStrictEqual(yield* ModuleResolution.loadOptional("./absent.js", { from: root, esm }), Option.none());
		}),
	);

	it.effect("an anchor that is no file location fails typed, never as a defect", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(
				ModuleResolution.loadOptional("effect", { from: new URL("https://example.com/a.js") }),
			);
			assert.strictEqual(error.reason, "unresolvable");
		}),
	);

	it.effect("a thrown value whose `code` cannot be read is a load failure with no code", () =>
		Effect.gen(function* () {
			const thrown = Object.defineProperty(new Error("hostile"), "code", {
				get: () => {
					throw new Error("getter");
				},
			});
			const error = yield* Effect.flip(
				ModuleResolution.loadOptional("effect", { from: PKG, importer: () => Promise.reject(thrown) }),
			);
			assert.deepStrictEqual([error.reason, error.code], ["loadFailed", undefined]);
		}),
	);

	it.effect("no default rendering of the failure holds what the module threw; underlying does", () =>
		Effect.gen(function* () {
			const secret = "/Users/me/private/install/sdk.node";
			const thrown = Object.assign(new Error(`cannot open ${secret}`), { code: "ERR_DLOPEN_FAILED" });
			const exit = yield* Effect.exit(
				ModuleResolution.loadOptional("effect", { from: PKG, importer: () => Promise.reject(thrown) }),
			);
			if (!Exit.isFailure(exit)) return assert.fail("expected a failure");
			const error = Option.getOrThrow(Cause.findErrorOption(exit.cause));
			assert.instanceOf(error, ModuleLoadError);
			assert.strictEqual(error.code, "ERR_DLOPEN_FAILED");
			assert.include(error.message, "ERR_DLOPEN_FAILED");
			const renderings = [
				error.message,
				String(error),
				String(error.stack),
				JSON.stringify(error),
				inspect(error, { depth: 10, showHidden: true }),
				Cause.pretty(exit.cause),
				inspect(exit.cause, { depth: 10 }),
				JSON.stringify(exit.cause),
			];
			for (const rendering of renderings) assert.notInclude(rendering, secret);
			assert.strictEqual(Redacted.value(error.underlying), thrown);
		}),
	);

	it.effect("drops a code that is not an error-code constant, and takes any thrown value", () =>
		Effect.gen(function* () {
			const failWith = (thrown: unknown) =>
				Effect.flip(ModuleResolution.loadOptional("effect", { from: PKG, importer: () => Promise.reject(thrown) }));
			assert.isFalse("code" in (yield* failWith({ code: "/Users/me/sdk.node" })));
			assert.isFalse("code" in (yield* failWith({ code: 7 })));
			const bare = yield* failWith(undefined);
			assert.strictEqual(bare.reason, "loadFailed");
			assert.isUndefined(Redacted.value(bare.underlying));
		}),
	);
});
