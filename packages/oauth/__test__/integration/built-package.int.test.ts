// @module-tag int
// The built package as a consumer gets it: its export map, what a consumer resolves and what is refused it, one
// instance of each member across its entries, the entries that load nothing of Node, and the declarations a consumer's
// own build emits from it, or refuses to. The root globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");
/** The kit packages an install of this one brings: its dependencies and theirs. */
const KIT = ["oauth", "commands", "crypto", "files", "http", "source", "telemetry"];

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

const exportsOfBuild = (): Exports => json<{ readonly exports: Exports }>(join(built("oauth"), "package.json")).exports;

/** The modules the built root entry names, each of which is a subpath too. */
const modules = (): ReadonlyArray<string> =>
	[...readFileSync(join(built("oauth"), "index.js"), "utf8").matchAll(/^import \* as \w+ from "\.\/(\w+)\.js";/gm)]
		.map(([, name]) => name as string)
		.sort();

/** Each file an entry of the export map names, its JavaScript or its declarations, that `directory` lacks. */
const missingTargets = (directory: string, exports: Exports): ReadonlyArray<string> =>
	Object.entries(exports).flatMap(([key, target]) =>
		typeof target !== "object" || target === null
			? []
			: [target.import, target.types]
					.filter((file) => !existsSync(join(directory, file)))
					.map((file) => `${key}: ${file}`),
	);

/** What the built module `start` loads that only Node has, itself included: `node:` modules, and files of `./node`. */
const nodeSideOf = (
	start: string,
): { readonly specifiers: ReadonlyArray<string>; readonly files: ReadonlyArray<string> } => {
	const directory = built("oauth");
	const graph = ModuleGraph.walk(join(directory, start));
	return {
		specifiers: ModuleGraph.nodeImports(graph).map((found) => relative(directory, found)),
		files: graph.modules
			.map((file) => relative(directory, file))
			.filter((file) => file === "node.js" || file.startsWith("node/")),
	};
};

/** A namespace of a built entry, whose members are modules. */
type Modules = Readonly<Record<string, Readonly<Record<string, unknown>>>>;

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return (await import(/* @vite-ignore */ pathToFileURL(join(built("oauth"), target.import)).href)) as Record<
		string,
		unknown
	>;
};

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-oauth-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: copies of the built package and of
 * its kit dependencies, and a link to `effect`, its only peer.
 */
const consumer = (name: string): string => {
	const directory = join(scratch, name);
	cpSync(FIXTURE, directory, { recursive: true });
	const installed = join(directory, "node_modules");
	mkdirSync(join(installed, "@effected"), { recursive: true });
	for (const dependency of KIT)
		cpSync(built(dependency), join(installed, "@effected", dependency), { recursive: true });
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(installed, "effect"), "dir");
	return directory;
};

/** Compiles one of the fixture's projects in the scratch copy `directory`. */
const compile = (directory: string, project: string): { readonly status: number | null; readonly output: string } => {
	const run = spawnSync(TSC, ["--project", project], { cwd: directory, encoding: "utf8" });
	return { status: run.status, output: `${run.stdout}${run.stderr}` };
};

describe("the built package", () => {
	it("the built manifest has one key per module and the special entries, and closes internal", () => {
		assert.deepStrictEqual(modules(), ["OAuthClient", "OAuthMetadata", "Pkce", "TokenSet"]);
		assert.deepStrictEqual(
			Object.keys(exportsOfBuild()).sort(),
			[
				".",
				...modules().map((module) => `./${module}`),
				"./internal/*",
				"./node",
				"./package.json",
				"./testing",
			].sort(),
		);
		assert.strictEqual(exportsOfBuild()["./internal/*"], null);
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built("oauth"), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built("oauth"), copy, { recursive: true });
		rmSync(join(copy, "OAuthClient.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./OAuthClient: ./OAuthClient.d.ts"]);
	});

	it("only ./node loads a node: module or a file of ./node", () => {
		const platformFree = ["index.js", "testing.js", ...modules().map((module) => `${module}.js`)];
		for (const start of platformFree) assert.deepStrictEqual(nodeSideOf(start), { specifiers: [], files: [] }, start);
		// The positive control, one for each absence above.
		const node = nodeSideOf("node.js");
		assert.include(node.specifiers, "node/internal/callbackServer.js: node:http");
		assert.include(node.files, "node/Session.js");
	});

	it("a member is one instance across the built entries, and no module answers none", async () => {
		const root = (await entry(".")) as Modules;
		for (const name of modules()) {
			const members = Object.entries(await entry(`./${name}`));
			assert.isNotEmpty(members, name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
		const client = await entry("./OAuthClient");
		assert.isFunction(client.OAuthRequestFailedError);
		assert.strictEqual(root.OAuthClient?.OAuthRequestFailedError, client.OAuthRequestFailedError);

		const node = (await entry("./node")) as Modules;
		const testing = (await entry("./testing")) as Modules;
		assert.deepStrictEqual(Object.keys(node).sort(), ["Browser", "LoopbackCallback", "Session", "TokenStore"]);
		assert.deepStrictEqual(Object.keys(testing), ["TestAuthServer"]);
		for (const [name, module] of Object.entries({ ...node, ...testing })) assert.isNotEmpty(Object.keys(module), name);
	});
});

describe("a consumer of the built package", () => {
	it("resolves every entry, and is refused a module behind one", { timeout: 30_000 }, () => {
		const directory = consumer("resolve");
		const open = ["", "/node", "/testing", ...modules().map((module) => `/${module}`)].map(
			(at) => `@effected/oauth${at}`,
		);
		const closed = ["internal/request", "node/Session", "testing/TestAuthServer"];
		// Each file is in the build, so what refuses it is the export map.
		for (const at of closed) assert.isTrue(existsSync(join(built("oauth"), `${at}.js`)), at);
		const program = spawnSync(
			process.execPath,
			["resolve.js", ...open, ...closed.map((at) => `@effected/oauth/${at}`)],
			{ cwd: directory, encoding: "utf8" },
		);
		assert.strictEqual(program.status, 0, program.stderr);
		const answers = JSON.parse(program.stdout) as Record<string, { exports?: number; refused?: string }>;
		for (const specifier of open) assert.isAbove(answers[specifier]?.exports ?? 0, 0, `${specifier} ${program.stdout}`);
		for (const at of closed) {
			assert.deepStrictEqual(answers[`@effected/oauth/${at}`], { refused: "ERR_PACKAGE_PATH_NOT_EXPORTED" }, at);
		}
	});

	it("emits declarations that name the public modules", { timeout: 60_000 }, () => {
		const directory = consumer("types");
		const compiled = compile(directory, "tsconfig.json");
		assert.strictEqual(compiled.status, 0, compiled.output);
		const output = (name: string) => readFileSync(join(directory, "out", `${name}.d.ts`), "utf8");
		const files = ["fromRoot", "fromModule", "fromNode", "fromNodeNamespace", "throughNode", "fromTesting"];
		// The inferred types are there to be named, so a consumer that silently got `any` does not pass.
		for (const file of files) {
			assert.notInclude(output(file), "internal", file);
			assert.notMatch(output(file), /\bany\b/, file);
		}

		const fromRoot = output("fromRoot");
		assert.match(
			fromRoot,
			/client: Effect\.Effect<OAuthClient\.OAuthClient<never>, OAuthMetadata\.OAuthMetadataError,/,
		);
		assert.match(fromRoot, /endpoints: Effect\.Effect<OAuthMetadata\.Endpoints, OAuthMetadata\.OAuthMetadataError,/);
		assert.match(fromRoot, /pair: Effect\.Effect<Pkce\.Pair, never,/);
		assert.match(fromRoot, /Option<OAuthClient\.CallbackIssuer>/);
		assert.match(
			fromRoot,
			/<TokenSet\.TokenSet, E \| OAuthClient\.OAuthExpiredError \| OAuthClient\.OAuthRequestFailedError \| OAuthClient\.OAuthSaveFailedError<"disk full">, never>/,
		);

		const fromModule = output("fromModule");
		assert.match(fromModule, /<import\("@effected\/oauth\/OAuthClient"\)\.OAuthClient<never>,/);
		assert.match(fromModule, /import\("@effected\/oauth\/OAuthClient"\)\.CallbackIssuer/);
		assert.match(fromModule, /import\("@effected\/oauth\/OAuthClient"\)\.OAuthRequestFailedError/);
		assert.match(fromModule, /import\("@effected\/oauth\/OAuthMetadata"\)\.Endpoints/);
		assert.match(fromModule, /import\("@effected\/oauth\/OAuthMetadata"\)\.OAuthMetadataError/);
		assert.match(
			fromModule,
			/Effect\.Effect<import\("@effected\/oauth\/TokenSet"\)\.TokenSet, Schema\.SchemaError, never>/,
		);
		assert.match(fromModule, /pair: Effect\.Effect<Pkce\.Pair, never,/);

		const fromTesting = output("fromTesting");
		assert.match(fromTesting, /server: TestAuthServer\.TestAuthServer;/);
		assert.match(
			fromTesting,
			/refusedOnce: Effect\.Effect<readonly TestAuthServer\.TestAuthRequest\[\], never, never>/,
		);

		// Inferred, with no annotation: the entry as one namespace gives each type of `./node` a name.
		const fromNamespace = output("fromNodeNamespace");
		assert.match(fromNamespace, /session: Effect\.Effect<OAuthNode\.Session\.Session<never>, /);
		assert.match(fromNamespace, /validated: Effect\.Effect<OAuthNode\.Session\.Session<"wrong account">, /);
		for (const name of [
			"Browser.BrowserError",
			"LoopbackCallback.CallbackError",
			"Session.SignInRequiredError",
			"TokenStore.TokenStore>",
			"TokenStore.TokenStoreError",
		]) {
			assert.include(fromNamespace, `OAuthNode.${name}`);
		}
	});

	// `fromNode.ts` and `throughNode.ts` of the test above hold the same exports with the annotation that is asked for.
	it("is asked for an annotation where a session's types have no name in the file", { timeout: 60_000 }, () => {
		const { status, output } = compile(consumer("unannotated"), "tsconfig.unannotated.json");
		assert.notStrictEqual(status, 0);
		const refused = new Map<string, Array<string>>();
		for (const line of output.trim().split("\n")) {
			const [, file, exported, name] =
				/^src\/(\S+)\.ts\(\d+,\d+\): error TS2883: The inferred type of '(\w+)' cannot be named without a reference to '(\w+)' from '[./]+\/node_modules\/@effected\/oauth\/node\/\w+\.js'\./.exec(
					line,
				) ?? [];
			assert.isDefined(name, `another error than the one this pins: ${line}`);
			const at = `${file} ${exported}`;
			refused.set(at, [...(refused.get(at) ?? []), name as string].sort());
		}
		assert.deepStrictEqual(Object.fromEntries(refused), {
			"unannotated/fromNode session": ["TokenStore"],
			"unannotated/fromNode signIn": ["CallbackError", "TokenStore", "TokenStoreError"],
			"unannotated/fromNode signInWithBrowser": ["CallbackError", "TokenStore", "TokenStoreError"],
			"unannotated/throughNode shared": ["Session", "TokenStore"],
			"unannotated/throughNode signedIn": ["CallbackError", "SignInRequiredError", "TokenStore", "TokenStoreError"],
			"unannotated/throughNode signedInWithBrowser": ["BrowserError", "CallbackError", "TokenStore", "TokenStoreError"],
		});
	});
});
