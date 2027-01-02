// @module-tag int
// The built package as a consumer gets it: its export map, what a consumer resolves and what is refused it, one
// instance of each member across its entries, what the client's module loads, and the declarations a consumer's own
// build emits from it. The root globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");
/** The kit packages an install of this one brings: its dependencies and theirs. */
const KIT = ["github", "crypto", "http", "jwt", "semver", "telemetry"];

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

const exportsOfBuild = (): Exports =>
	json<{ readonly exports: Exports }>(join(built("github"), "package.json")).exports;

/** The modules the built root entry names, each of which is a subpath too. */
const modules = (): ReadonlyArray<string> =>
	[...readFileSync(join(built("github"), "index.js"), "utf8").matchAll(/^import \* as \w+ from "\.\/(\w+)\.js";/gm)]
		.map(([, name]) => name as string)
		.sort();

/** The one module with no run-time export: it is types alone. Any other that answers none has lost its members. */
const TYPES_ONLY = ["Rest"];

/** Each file an entry of the export map names, its JavaScript or its declarations, that `directory` lacks. */
const missingTargets = (directory: string, exports: Exports): ReadonlyArray<string> =>
	Object.entries(exports).flatMap(([key, target]) =>
		typeof target !== "object" || target === null
			? []
			: [target.import, target.types]
					.filter((file) => !existsSync(join(directory, file)))
					.map((file) => `${key}: ${file}`),
	);

/**
 * What the built module `start` loads, itself included: its own files, relative to the build, and the specifiers of
 * the packages it names.
 */
const reached = (
	start: string,
): { readonly files: ReadonlyArray<string>; readonly packages: ReadonlyArray<string> } => {
	const directory = built("github");
	const graph = ModuleGraph.walk(join(directory, start));
	return {
		files: graph.modules.map((file) => relative(directory, file).split(sep).join("/")),
		packages: graph.packages,
	};
};

const signer = (packages: ReadonlyArray<string>): ReadonlyArray<string> =>
	packages.filter((specifier) => specifier === "@effected/jwt" || specifier.startsWith("@effected/jwt/"));

const testDoubles = (files: ReadonlyArray<string>): ReadonlyArray<string> =>
	files.filter((file) => file === "testing.js" || file.startsWith("testing/"));

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return (await import(/* @vite-ignore */ pathToFileURL(join(built("github"), target.import)).href)) as Record<
		string,
		unknown
	>;
};

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-github-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: copies of the built package and of
 * its kit dependencies, and links to its one third-party dependency, whose types alone it uses, and to `effect`, its
 * only peer.
 */
const consumer = (name: string): string => {
	const directory = join(scratch, name);
	cpSync(FIXTURE, directory, { recursive: true });
	const installed = join(directory, "node_modules");
	mkdirSync(join(installed, "@effected"), { recursive: true });
	mkdirSync(join(installed, "@octokit"), { recursive: true });
	for (const dependency of KIT)
		cpSync(built(dependency), join(installed, "@effected", dependency), { recursive: true });
	symlinkSync(join(PACKAGE, "node_modules", "@octokit", "types"), join(installed, "@octokit", "types"), "dir");
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(installed, "effect"), "dir");
	return directory;
};

describe("the built package", () => {
	it("the built manifest has one key per module and the special entry, and closes internal", () => {
		assert.lengthOf(modules(), 39);
		assert.deepStrictEqual(
			Object.keys(exportsOfBuild()).sort(),
			[".", ...modules().map((module) => `./${module}`), "./internal/*", "./package.json", "./testing"].sort(),
		);
		assert.strictEqual(exportsOfBuild()["./internal/*"], null);
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built("github"), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built("github"), copy, { recursive: true });
		rmSync(join(copy, "GitHubClient.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./GitHubClient: ./GitHubClient.d.ts"]);
	});

	it("the client's module loads neither the App signer nor a test client", () => {
		const client = reached("GitHubClient.js");
		assert.include(client.files, "internal/transport.js", "the walk did not follow the module's own files");
		assert.deepStrictEqual(signer(client.packages), []);
		assert.deepStrictEqual(testDoubles(client.files), []);
		// The positive controls, one for each absence above.
		assert.include(signer(reached("GitHubApp.js").packages), "@effected/jwt/Jwt");
		assert.include(testDoubles(reached("testing.js").files), "testing/GitHubFixtures.js");
	});

	it("a member is one instance across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		const empty: Array<string> = [];
		for (const name of modules()) {
			const members = Object.entries(await entry(`./${name}`));
			if (members.length === 0) empty.push(name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
		assert.deepStrictEqual(empty, TYPES_ONLY);
		const client = await entry("./GitHubClient");
		assert.property(client, "layerFromToken");
		assert.strictEqual(root.GitHubClient?.layerFromToken, client.layerFromToken);
	});
});

describe("a consumer of the built package", () => {
	it("resolves every subpath and ./testing, and is refused an internal module", { timeout: 30_000 }, () => {
		const directory = consumer("resolve");
		const open = ["", "/testing", ...modules().map((module) => `/${module}`)].map((at) => `@effected/github${at}`);
		assert.lengthOf(open, 41);
		// `transport.js` is in the build, so what refuses it is the export map.
		assert.isTrue(existsSync(join(built("github"), "internal", "transport.js")));
		const closed = "@effected/github/internal/transport";
		const program = spawnSync(process.execPath, ["resolve.js", ...open, closed], {
			cwd: directory,
			encoding: "utf8",
		});
		assert.strictEqual(program.status, 0, program.stderr);
		const answers = JSON.parse(program.stdout) as Record<string, { exports?: number; refused?: string }>;
		assert.deepStrictEqual(answers[closed], { refused: "ERR_PACKAGE_PATH_NOT_EXPORTED" });
		assert.deepStrictEqual(
			open.filter((specifier) => answers[specifier]?.exports === undefined),
			[],
			program.stdout,
		);
		assert.deepStrictEqual(
			open.filter((specifier) => answers[specifier]?.exports === 0),
			TYPES_ONLY.map((module) => `@effected/github/${module}`),
		);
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
		for (const emitted of [fromRoot, fromModule, fromTesting]) {
			assert.notInclude(emitted, "internal");
			assert.notMatch(emitted, /: any\b/);
		}
		assert.match(fromRoot, /client: Layer\.Layer<GitHubClient\.GitHubClient, never, never>/);
		assert.match(fromRoot, /OwnerLogin: GraphQL\.Document</);
		assert.match(fromRoot, /GraphQL\.GitHubGraphQLError, GitHubClient\.GitHubClient>/);
		assert.match(
			fromRoot,
			/<string, import\("@effected\/github\/GitHubError"\)\.GitHubError, GitHubClient\.GitHubClient>/,
		);
		assert.match(fromModule, /<GitHubClient\.GitHubClient, never, import\("effect\/http\/HttpClient"\)\.HttpClient>/);
		assert.match(fromModule, /import\("@effected\/github\/GraphQL"\)\.Document</);
		assert.match(fromModule, /policy: RetryPolicy\.RetryPolicy;/);
		assert.match(fromTesting, /Layer<import\("@effected\/github\/GitHubClient"\)\.GitHubClient, never, never>/);
	});
});
