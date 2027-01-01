// @module-tag int
// The built package as a consumer gets it: its export map, one instance of each class across its entries, what a
// consumer of the download tables alone loads, and the declarations a consumer's own build emits from it. The root
// globalSetup rebuilds `dist/prod` before every run.

import { spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";
import * as Effect from "effect/Effect";
import { FetchHttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");
const FIXTURE = join(PACKAGE, "__test__", "fixtures", "consumer");
const TSC = join(PACKAGE, "node_modules", ".bin", "tsc");

const MODULES = [
	"BunResolver",
	"DenoResolver",
	"GitHubAuth",
	"GitHubReleaseFeed",
	"JsRuntime",
	"NodeRelease",
	"NodeResolver",
	"NodeSchedule",
	"ResolvedVersions",
	"RuntimeChecksum",
	"RuntimeDistribution",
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

const exportsOfBuild = (): Exports =>
	json<{ readonly exports: Exports }>(join(built("runtimes"), "package.json")).exports;

/** Each file an entry of the export map names, its JavaScript or its declarations, that `directory` lacks. */
const missingTargets = (directory: string, exports: Exports): ReadonlyArray<string> =>
	Object.entries(exports).flatMap(([key, target]) =>
		typeof target !== "object" || target === null
			? []
			: [target.import, target.types]
					.filter((file) => !existsSync(join(directory, file)))
					.map((file) => `${key}: ${file}`),
	);

/** The JavaScript file an `exports` key names. */
const fileOf = (key: string): string => {
	const target = exportsOfBuild()[key];
	if (typeof target !== "object" || target === null) throw new Error(`no built entry at ${key}`);
	return join(built("runtimes"), target.import);
};

/** The built module an `exports` key names, imported as Node would load it. */
const entry = async (key: string): Promise<Record<string, unknown>> =>
	(await import(/* @vite-ignore */ pathToFileURL(fileOf(key)).href)) as Record<string, unknown>;

type Distributions = typeof import("../../src/RuntimeDistribution.js");
type Checksums = typeof import("../../src/RuntimeChecksum.js");

/** Lookups and what each answered, stored from an earlier build: see `fixtures/README.md`. */
const stored = json<{
	readonly distributions: ReadonlyArray<{
		readonly runtime: "node" | "bun" | "deno";
		readonly request: Parameters<Distributions["nodeResult"]>[0];
		readonly answer: unknown;
	}>;
}>(join(PACKAGE, "__test__", "fixtures", "encoded-classes.json"));

/** Every built file a consumer of `key` loads, relative to the build. */
const loaded = (key: string): ReadonlyArray<string> =>
	ModuleGraph.walk(fileOf(key)).modules.map((file) => relative(built("runtimes"), file));

// The real path: the compiler names a module by the path it resolved to, and macOS's temp directory is a link.
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "effected-runtimes-consumer-")));
afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/**
 * The fixture consumer in a scratch directory, with what an install would give it: a copy of the built package and
 * links to `effect`, its only peer, and to the builds of its four dependencies.
 */
const consumer = (): string => {
	const directory = join(scratch, "consumer");
	cpSync(FIXTURE, directory, { recursive: true });
	const modules = join(directory, "node_modules");
	mkdirSync(join(modules, "@effected"), { recursive: true });
	cpSync(built("runtimes"), join(modules, "@effected", "runtimes"), { recursive: true });
	for (const name of ["crypto", "http", "semver", "telemetry"]) {
		symlinkSync(built(name), join(modules, "@effected", name), "dir");
	}
	symlinkSync(join(PACKAGE, "node_modules", "effect"), join(modules, "effect"), "dir");
	return directory;
};

describe("the built package", () => {
	it("the built manifest has one key per module, closes internal and has no lowercase module entry", () => {
		const exports = exportsOfBuild();
		for (const module of MODULES) assert.property(exports, `./${module}`);
		assert.notProperty(exports, "./*");
		assert.strictEqual(exports["./internal/*"], null);
		for (const retired of ["distribution", "checksum"]) {
			assert.notProperty(exports, `./${retired}`);
			assert.isFalse(existsSync(join(built("runtimes"), `${retired}.js`)), retired);
		}
	});

	// A missing declaration file is silent otherwise: the consumer below skips library checks, so a broken re-export
	// in the root's declarations compiles.
	it("every entry of the export map has its JavaScript and its declarations", () => {
		assert.deepStrictEqual(missingTargets(built("runtimes"), exportsOfBuild()), []);
		const copy = join(scratch, "without-declarations");
		cpSync(built("runtimes"), copy, { recursive: true });
		rmSync(join(copy, "JsRuntime.d.ts"));
		assert.deepStrictEqual(missingTargets(copy, exportsOfBuild()), ["./JsRuntime: ./JsRuntime.d.ts"]);
	});

	// `instanceof`, a schema's validation and a service key fail on a second copy of a class.
	it("a class is one class, and a function one instance, across the built entries", async () => {
		const root = (await entry(".")) as Readonly<Record<string, Record<string, unknown>>>;
		assert.deepStrictEqual(Object.keys(root).sort(), MODULES);
		for (const name of MODULES) {
			const members = Object.entries(await entry(`./${name}`));
			assert.isAbove(members.length, 0, name);
			for (const [member, value] of members) assert.strictEqual(root[name]?.[member], value, `${name}.${member}`);
		}
		const { layerOffline, NodeResolver } = (await entry(
			"./NodeResolver",
		)) as unknown as typeof import("../../src/NodeResolver.js");
		const index = root as unknown as typeof import("../../src/index.js");
		const resolve = (range: string) =>
			Effect.flatMap(NodeResolver, (resolver) => resolver.resolve({ range })).pipe(Effect.provide(layerOffline));
		assert.instanceOf(await Effect.runPromise(resolve("*")), index.ResolvedVersions.ResolvedVersions);
		assert.instanceOf(
			await Effect.runPromise(Effect.flip(resolve("^999"))),
			index.ResolvedVersions.NoMatchingVersionError,
		);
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
		assert.match(
			fromRoot,
			/Effect<ResolvedVersions\.ResolvedVersions, ResolvedVersions\.FreshnessError \| import\("@effected\/semver\/Range"\)\.InvalidRangeError \| /,
		);
		assert.match(fromRoot, /bun: Layer\.Layer<BunResolver\.BunResolver, never, never>;/);
		assert.match(
			fromRoot,
			/Effect<readonly GitHubReleaseFeed\.Tag\[\], GitHubReleaseFeed\.GitHubReleaseFeedError, GitHubReleaseFeed\.GitHubReleaseFeed>/,
		);
		assert.match(fromRoot, /Effect<NodeSchedule\.NodeSchedule, NodeSchedule\.InvalidScheduleDateError, never>/);
		assert.match(fromRoot, /RuntimeChecksum\.RuntimeChecksumError \| RuntimeDistribution\.RuntimeDistributionError/);
		assert.match(fromRoot, /Option<RuntimeDistribution\.Host>/);
		assert.match(fromModule, /Effect<import\("@effected\/runtimes\/ResolvedVersions"\)\.ResolvedVersions, /);
		assert.match(fromModule, /import\("@effected\/runtimes\/ResolvedVersions"\)\.NoMatchingVersionError/);
		assert.match(fromModule, /import\("@effected\/runtimes\/RuntimeDistribution"\)\.RuntimeDistributionError, never>/);
		assert.notInclude(fromRoot, "internal");
		assert.notInclude(fromModule, "internal");
	});
});

describe("the download modules, by subpath", () => {
	it("./RuntimeDistribution answers each stored lookup as the distribution entry did", async () => {
		const RuntimeDistribution = (await entry("./RuntimeDistribution")) as unknown as Distributions;
		assert.isAbove(stored.distributions.length, 6);
		for (const { runtime, request, answer } of stored.distributions) {
			const result = RuntimeDistribution.resolveResult(runtime, request);
			const value = Result.isSuccess(result) ? result.success : result.failure;
			assert.deepStrictEqual(JSON.parse(JSON.stringify({ ...value })), answer, `${runtime} ${request.version}`);
		}
	});

	it("./RuntimeChecksum reads the digest of a distribution of ./RuntimeDistribution", async () => {
		const RuntimeDistribution = (await entry("./RuntimeDistribution")) as unknown as Distributions;
		const RuntimeChecksum = (await entry("./RuntimeChecksum")) as unknown as Checksums;
		const digest = "a".repeat(64);
		const fetched: Array<string> = [];
		const fake: typeof globalThis.fetch = async (input) => {
			fetched.push(String(input));
			return new Response(`${digest}  node-v24.11.0-linux-x64.tar.gz\n`);
		};
		const http = FetchHttpClient.layer.pipe(Layer.provide(Layer.succeed(FetchHttpClient.Fetch)(fake)));
		const answer = await Effect.runPromise(
			RuntimeDistribution.resolve("node", { version: "24.11.0", os: "linux", arch: "x64" }).pipe(
				Effect.flatMap((distribution) => RuntimeChecksum.sha256(distribution)),
				Effect.provide(http),
			),
		);
		assert.strictEqual(Option.getOrUndefined(answer), digest);
		assert.deepStrictEqual(fetched, ["https://nodejs.org/dist/v24.11.0/SHASUMS256.txt"]);
	});
});

describe("a consumer of one download module", () => {
	// A resolver, the GitHub client, the release index, the Node schedule or a bundled snapshot.
	const RESOLUTION = /Resolver|GitHub|feeds|releaseIndex|NodeSchedule|ResolvedVersions|defaults/;

	it("loads no resolver, schedule or snapshot, where a consumer of a resolver loads them", () => {
		for (const name of ["RuntimeDistribution", "RuntimeChecksum"]) {
			assert.include(loaded(`./${name}`), `${name}.js`);
			assert.deepStrictEqual(
				loaded(`./${name}`).filter((file) => RESOLUTION.test(file)),
				[],
				name,
			);
		}
		const root = loaded(".").filter((file) => RESOLUTION.test(file));
		for (const file of ["NodeResolver.js", "NodeSchedule.js", join("internal", "defaults", "node.js")]) {
			assert.include(root, file);
		}
	});
});
