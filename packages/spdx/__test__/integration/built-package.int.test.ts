// @module-tag int
// The built package as a consumer gets it: its export map, one instance of each function across its entries, and the
// declarations a consumer's own build emits from it. The root globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

const MODULES = ["License", "LicenseException", "SpdxExpression"];

const json = <A>(file: string): A => JSON.parse(readFileSync(file, "utf8")) as A;

/** The directory a package's build publishes to npm, named by the build's own `targets.json`. */
const built = (name: string): string => {
	const root = join(PACKAGES, name);
	const { groups } = json<{ readonly groups: ReadonlyArray<{ readonly id: string; readonly dir: string }> }>(
		join(root, "dist", "prod", "targets.json"),
	);
	const npm = groups.find((group) => group.id === "npm");
	if (npm === undefined) throw new Error(`${name}: the build has no npm group`);
	return join(root, npm.dir);
};

type Exports = Readonly<Record<string, { readonly import: string; readonly types: string } | string | null>>;

const exportsOfBuild = (): Exports => json<{ readonly exports: Exports }>(join(built("spdx"), "package.json")).exports;

/** Each file an entry of the export map names, its JavaScript or its declarations, that `directory` lacks. */
const missingTargets = (directory: string, exports: Exports): ReadonlyArray<string> =>
	Object.entries(exports).flatMap(([key, target]) =>
		typeof target !== "object" || target === null
			? []
			: [target.import, target.types]
					.filter((file) => !existsSync(join(directory, file)))
					.map((file) => `${key}: ${file}`),
	);

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return (await import(/* @vite-ignore */ pathToFileURL(join(built("spdx"), target.import)).href)) as Record<
		string,
		unknown
	>;
};

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-spdx-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: a copy of the built package and
 * links to `effect`, its only peer, and to the build of telemetry, its one dependency.
 */
const consumer = (): string => {
	const directory = join(scratch, "consumer");
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	cpSync(built("spdx"), join(modules, "@effected", "spdx"), { recursive: true });
	symlinkSync(built("telemetry"), join(modules, "@effected", "telemetry"), "dir");
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	return directory;
};

describe("the built package", () => {
	it("the built manifest has one key per module and closes internal", () => {
		const exports = exportsOfBuild();
		for (const module of MODULES) assert.property(exports, `./${module}`);
		assert.notProperty(exports, "./*");
		assert.strictEqual(exports["./internal/*"], null);
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built("spdx"), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built("spdx"), copy, { recursive: true });
		rmSync(join(copy, "SpdxExpression.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./SpdxExpression: ./SpdxExpression.d.ts"]);
	});

	// `instanceof` and the schema a class is both fail on a second copy of it, so a license read through one entry
	// must be the class of the other, and the error raised by every module one class.
	it("a class is one class, and a function one instance, across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		assert.isFunction((await entry("./License")).InvalidSpdxExpressionError);
		for (const name of MODULES) {
			const members = Object.entries(await entry(`./${name}`));
			assert.isAbove(members.length, 0, name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
		const license = (await entry("./License")) as {
			readonly InvalidSpdxExpressionError: new (props: { readonly input: string }) => Error;
		};
		const expression = (await entry("./SpdxExpression")) as {
			readonly parseResult: (input: string) => { readonly failure: unknown };
		};
		assert.instanceOf(expression.parseResult("NOT-A-LICENSE").failure, license.InvalidSpdxExpressionError);
	});

	it("a consumer's inferred exports name the public modules", { timeout: 60_000 }, () => {
		const directory = consumer();
		const run = spawnSync(TSC, ["--project", join(directory, "tsconfig.json")], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(run.status, 0, `${run.stdout}${run.stderr}`);
		const fromRoot = readFileSync(join(directory, "out", "fromRoot.d.ts"), "utf8");
		const fromModule = readFileSync(join(directory, "out", "fromModule.d.ts"), "utf8");
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		assert.match(fromRoot, /Effect<SpdxExpression\.SpdxExpression, License\.InvalidSpdxExpressionError, never>/);
		assert.match(fromRoot, /Result<License\.License, License\.InvalidSpdxExpressionError>/);
		assert.match(fromRoot, /Effect<LicenseException\.LicenseException, License\.InvalidSpdxExpressionError, never>/);
		assert.match(fromRoot, /readonly License\.License\[\]/);
		assert.match(fromRoot, /Codec<SpdxExpression\.SpdxExpression, string, never, never>/);
		assert.match(fromModule, /import\("@effected\/spdx\/SpdxExpression"\)\.SpdxExpression, /);
		assert.match(fromModule, /import\("@effected\/spdx\/License"\)\.InvalidSpdxExpressionError/);
		assert.notInclude(fromRoot, "internal");
		assert.notInclude(fromModule, "internal");
	});
});
