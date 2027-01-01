// @module-tag int
// The built package as a consumer gets it: what each subpath answers, and what a consumer of the download tables alone
// loads. The root globalSetup rebuilds `dist/prod` before every run.

import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import { ModuleGraph } from "@effected/testing";
import * as Effect from "effect/Effect";
import { FetchHttpClient } from "effect/http";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Result from "effect/Result";

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const PACKAGES = join(PACKAGE, "..");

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
		readonly request: Parameters<Distributions["RuntimeDistribution"]["nodeResult"]>[0];
		readonly answer: unknown;
	}>;
}>(join(PACKAGE, "__test__", "fixtures", "encoded-classes.json"));

/** Every built file a consumer of `key` loads, relative to the build. */
const loaded = (key: string): ReadonlyArray<string> =>
	ModuleGraph.walk(fileOf(key)).modules.map((file) => relative(built("runtimes"), file));

describe("the download modules, by subpath", () => {
	it("./RuntimeDistribution answers each stored lookup as the distribution entry did", async () => {
		const { RuntimeDistribution } = (await entry("./RuntimeDistribution")) as unknown as Distributions;
		assert.isAbove(stored.distributions.length, 6);
		for (const { runtime, request, answer } of stored.distributions) {
			const result = RuntimeDistribution.resolveResult(runtime, request);
			const value = Result.isSuccess(result) ? result.success : result.failure;
			assert.deepStrictEqual(JSON.parse(JSON.stringify({ ...value })), answer, `${runtime} ${request.version}`);
		}
	});

	it("./RuntimeChecksum reads the digest of a distribution of ./RuntimeDistribution", async () => {
		const { RuntimeDistribution } = (await entry("./RuntimeDistribution")) as unknown as Distributions;
		const { RuntimeChecksum } = (await entry("./RuntimeChecksum")) as unknown as Checksums;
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

	it("the root exports them too, and there is no ./distribution or ./checksum entry", async () => {
		const root = await entry(".");
		const { RuntimeDistribution } = await entry("./RuntimeDistribution");
		const { RuntimeChecksum } = await entry("./RuntimeChecksum");
		assert.isDefined(RuntimeDistribution);
		assert.strictEqual(root.RuntimeDistribution, RuntimeDistribution);
		assert.isDefined(RuntimeChecksum);
		assert.strictEqual(root.RuntimeChecksum, RuntimeChecksum);
		for (const retired of ["distribution", "checksum"]) {
			assert.notProperty(exportsOfBuild(), `./${retired}`);
			assert.isFalse(existsSync(join(built("runtimes"), `${retired}.js`)), retired);
		}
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
