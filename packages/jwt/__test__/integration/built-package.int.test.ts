// @module-tag int
// The built package as a consumer gets it: its export map, an identity contract that reaches `effect` alone, one
// instance of each class across its entries, a token signed and verified by a plain Node program, and the declarations
// a consumer's own build emits from it. The root globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";
import * as Result from "effect/Result";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

const MODULES = [
	"IdTokenClaims",
	"IdentityToken",
	"Jwk",
	"JwksResolver",
	"JwksStore",
	"Jws",
	"Jwt",
	"JwtError",
	"JwtKey",
	"Oidc",
];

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

const exportsOfBuild = (): Exports => json<{ readonly exports: Exports }>(join(built("jwt"), "package.json")).exports;

/** Each file an entry of the export map names, its JavaScript or its declarations, that `directory` lacks. */
const missingTargets = (directory: string, exports: Exports): ReadonlyArray<string> =>
	Object.entries(exports).flatMap(([key, target]) =>
		typeof target !== "object" || target === null
			? []
			: [target.import, target.types]
					.filter((file) => !existsSync(join(directory, file)))
					.map((file) => `${key}: ${file}`),
	);

/** The bare specifiers of every built `.js` file that `start` loads, itself included, comments aside. */
const specifiersFrom = (start: string): ReadonlyArray<string> => {
	const directory = built("jwt");
	const seen = new Set<string>();
	const found: Array<string> = [];
	const pending = [join(directory, start)];
	while (pending.length > 0) {
		const file = pending.pop() as string;
		if (seen.has(file)) continue;
		seen.add(file);
		const code = readFileSync(file, "utf8").replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, "");
		for (const [, specifier] of code.matchAll(/\b(?:from|import)\s*\(?\s*["'`]([^"'`]+)["'`]/g)) {
			if (specifier === undefined) continue;
			if (specifier.startsWith(".")) pending.push(join(dirname(file), specifier));
			else found.push(`${relative(directory, file)}: ${specifier}`);
		}
	}
	return found.sort();
};

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return (await import(/* @vite-ignore */ pathToFileURL(join(built("jwt"), target.import)).href)) as Record<
		string,
		unknown
	>;
};

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-jwt-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: copies of the built package and of
 * its three kit dependencies, and a link to `effect`, its only peer.
 */
const consumer = (name: string): string => {
	const directory = join(scratch, name);
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	for (const dependency of ["jwt", "crypto", "http", "telemetry"]) {
		cpSync(built(dependency), join(modules, "@effected", dependency), { recursive: true });
	}
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	return directory;
};

describe("the built package", () => {
	it("the built manifest has one key per module and the special entry, and closes internal", () => {
		assert.deepStrictEqual(
			Object.keys(exportsOfBuild()).sort(),
			[".", ...MODULES.map((module) => `./${module}`), "./internal/*", "./package.json", "./testing"].sort(),
		);
		assert.strictEqual(exportsOfBuild()["./internal/*"], null);
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built("jwt"), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built("jwt"), copy, { recursive: true });
		rmSync(join(copy, "Jws.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./Jws: ./Jws.d.ts"]);
	});

	it("the identity contract's subpath loads effect alone", () => {
		const reached = specifiersFrom("IdentityToken.js");
		assert.isAbove(reached.length, 0);
		for (const found of reached) assert.match(found, /^IdentityToken\.js: effect\/[A-Z][A-Za-z]*$/);
		// The positive control: the walk follows a module's own files to the kit packages and to core's grouped modules.
		const verifier = specifiersFrom("Oidc.js").join("\n");
		assert.include(verifier, "@effected/crypto/HttpRedaction");
		assert.include(verifier, "@effected/http/");
		assert.include(verifier, "effect/jose");
	});

	it("no entry names a module of Node's", () => {
		for (const start of ["index.js", "testing.js"]) {
			const reached = specifiersFrom(start);
			assert.isAbove(reached.length, 0, start);
			assert.deepStrictEqual(
				reached.filter((found) => found.includes(": node:")),
				[],
			);
		}
	});

	// `instanceof` fails on a second copy of a class, so the error a module raises has to be the one the error module
	// and the root export.
	it("a class is one class, and a function one instance, across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		for (const name of MODULES) {
			const members = Object.entries(await entry(`./${name}`));
			assert.isAbove(members.length, 0, name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
		const jws = (await entry("./Jws")) as {
			readonly decodeUnverifiedResult: (token: string) => Result.Result<unknown, unknown>;
		};
		const errors = (await entry("./JwtError")) as { readonly JwtError: new (props: object) => Error };
		const failure = Result.flip(jws.decodeUnverifiedResult("not a token"));
		assert.instanceOf(Result.getOrThrow(failure), errors.JwtError);
	});
});

describe("a consumer of the built package", () => {
	it("signs a token and verifies it through every entry", { timeout: 30_000 }, () => {
		const program = spawnSync(process.execPath, ["verify.js"], { cwd: consumer("program"), encoding: "utf8" });
		assert.strictEqual(program.status, 0, program.stderr);
		assert.deepStrictEqual(JSON.parse(program.stdout), { sub: "ada", kid: "test-key", refused: "wrongAudience" });
	});

	it("infers exports that name the public modules", { timeout: 60_000 }, () => {
		const directory = consumer("types");
		const compiled = spawnSync(TSC, ["--project", join(directory, "tsconfig.json")], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(compiled.status, 0, `${compiled.stdout}${compiled.stderr}`);
		const output = (name: string) => readFileSync(join(directory, "out", `${name}.d.ts`), "utf8");
		const fromRoot = output("fromRoot");
		const fromModule = output("fromModule");
		const fromTesting = output("fromTesting");
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		assert.match(fromRoot, /import\("@effected\/jwt\/JwtError"\)\.JwtError, JwksResolver\.JwksResolver \| /);
		assert.match(fromRoot, /<Jws\.DecodedJws, import\("@effected\/jwt\/JwtError"\)\.JwtError>/);
		assert.match(fromRoot, /IdentityToken\.IdentityTokenError, IdentityToken\.IdentityToken>/);
		assert.match(fromModule, /import\("@effected\/jwt\/IdentityToken"\)\.IdentityToken/);
		assert.match(fromModule, /import\("@effected\/jwt\/JwtError"\)\.JwtError/);
		assert.match(fromTesting, /Effect<TestIssuer\.Shape, import\("@effected\/jwt\/JwtError"\)\.JwtError, /);
		for (const emitted of [fromRoot, fromModule, fromTesting]) assert.notInclude(emitted, "internal");
	});
});
