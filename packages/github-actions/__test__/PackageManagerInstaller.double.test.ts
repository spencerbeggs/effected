import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { PackageManagerPin } from "@effected/npm";
import { Cause, Effect, Exit, Option, Schema } from "effect";
import type { InstalledPackageManager, PackageManagerEntry } from "../src/index.js";
import {
	CachedPackageManager,
	PackageManagerInstallFailedError,
	PackageManagerInstaller,
	PackageManagerInstallerError,
	PackageManagerIntegrityError,
	VerifyInconclusive,
} from "../src/index.js";

const install = (pin: string) =>
	Effect.flatMap(PackageManagerInstaller, (installer) =>
		Effect.flatMap(Effect.orDie(PackageManagerPin.parse(pin)), (parsed) => installer.install(parsed)),
	);

const cachedOf = (installed: InstalledPackageManager): CachedPackageManager => {
	assert.strictEqual(installed.source, "tool-cache");
	if (installed.source !== "tool-cache") throw new Error("not a tool-cache answer");
	return installed;
};

const pnpmFiles = {
	"package.json": JSON.stringify({
		bin: { pnpm: "pnpm", pn: "pn" },
		optionalDependencies: { "@pnpm/exe.linux-x64": "12.10.1" },
	}),
	pnpm: '#!/bin/sh\necho "native-pnpm 12.10.1"\n',
	pn: '#!/bin/sh\nexec pnpm "$@"\n',
};

const npmFiles = {
	"package.json": JSON.stringify({ bin: { npm: "bin/npm-cli.js" } }),
	"bin/npm-cli.js": "console.log('11.6.0')\n",
};

describe("PackageManagerInstaller.layerTestOnDisk", () => {
	it.effect("writes each seeded entry under the root, and a hit's binDir holds a shim for every bin", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			// Building the layer is what wrote the files: they are there before any install.
			assert.strictEqual(handle.volume.text("/cache/pnpm/12.10.1/x64/pnpm"), pnpmFiles.pnpm);
			assert.strictEqual(handle.volume.text("/cache/npm/11.6.0/x64/bin/npm-cli.js"), npmFiles["bin/npm-cli.js"]);
			assert.isFalse(handle.volume.has("/cache/pnpm/12.10.1/x64/.bin/pnpm"), "no shim before a hit");

			const pnpm = cachedOf(yield* install("pnpm@12.10.1"));
			assert.strictEqual(pnpm.binDir, "/cache/pnpm/12.10.1/x64/.bin");
			assert.strictEqual(
				handle.volume.text(`${pnpm.binDir}/pnpm`),
				'#!/bin/sh\nexec "/cache/pnpm/12.10.1/x64/pnpm" "$@"\n',
			);
			assert.isTrue(handle.volume.has(`${pnpm.binDir}/pn`));
			for (const target of Object.values(pnpm.bins)) {
				assert.isTrue(handle.volume.has(target), `${target} is not on disk`);
			}
			// A Node bin gets the node dispatch, as live.
			const npm = cachedOf(yield* install("npm@11.6.0"));
			assert.strictEqual(
				handle.volume.text(`${npm.binDir}/npm`),
				'#!/bin/sh\nexec node "/cache/npm/11.6.0/x64/bin/npm-cli.js" "$@"\n',
			);
		}).pipe(
			Effect.provide(
				PackageManagerInstaller.layerTestOnDisk(
					{},
					{
						root: "/cache",
						arch: "x64",
						cached: [
							{ name: "pnpm", version: "12.10.1", files: pnpmFiles },
							{ name: "npm", version: "11.6.0", files: npmFiles },
						],
					},
				),
			),
			Effect.provide(handle.layer),
		);
	});

	it.effect("a shim the seeded files already hold is left as it is", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			yield* install("pnpm@12.10.1");
			assert.strictEqual(handle.volume.text("/cache/pnpm/12.10.1/x64/.bin/pnpm"), "the test's own shim");
			assert.isTrue(handle.volume.has("/cache/pnpm/12.10.1/x64/.bin/pn"), "a missing sibling is still written");
		}).pipe(
			Effect.provide(
				PackageManagerInstaller.layerTestOnDisk(
					{},
					{
						root: "/cache",
						arch: "x64",
						cached: [{ name: "pnpm", version: "12.10.1", files: { ...pnpmFiles, ".bin/pnpm": "the test's own shim" } }],
					},
				),
			),
			Effect.provide(handle.layer),
		);
	});

	it.effect("a bun hit's binDir is the entry itself, with no shim", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			const bun = cachedOf(yield* install("bun@1.3.14"));
			assert.strictEqual(bun.binDir, bun.directory);
			assert.isTrue(handle.volume.has(`${bun.binDir}/bun`));
			assert.isFalse(handle.volume.has(`${bun.directory}/.bin`));
		}).pipe(
			Effect.provide(
				PackageManagerInstaller.layerTestOnDisk(
					{},
					{ root: "/cache", arch: "x64", cached: [{ name: "bun", version: "1.3.14", files: { bun: "binary" } }] },
				),
			),
			Effect.provide(handle.layer),
		);
	});

	it.effect("a Windows bun hit gets no .cmd shim beside its binary either", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			const bun = cachedOf(yield* install("bun@1.3.14"));
			assert.deepStrictEqual(handle.volume.paths(), [`${bun.directory}/bun.exe`]);
		}).pipe(
			Effect.provide(
				PackageManagerInstaller.layerTestOnDisk(
					{},
					{
						root: "/cache",
						arch: "x64",
						runnerOs: "Windows",
						cached: [{ name: "bun", version: "1.3.14", files: { "bun.exe": "binary" } }],
					},
				),
			),
			Effect.provide(handle.layer),
		);
	});

	it.effect("a miss takes the install override, and dies naming install without one", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			const exit = yield* Effect.exit(install("npm@1.0.0"));
			assert.isTrue(Exit.isFailure(exit) && Cause.hasDies(exit.cause));
			assert.include(Exit.isFailure(exit) ? Cause.pretty(exit.cause) : "", "install()");
		}).pipe(
			Effect.provide(PackageManagerInstaller.layerTestOnDisk({}, { root: "/cache", cached: [] })),
			Effect.provide(handle.layer),
		);
	});
});

describe("PackageManagerInstallerError", () => {
	it("builds the member its reason names; both share one _tag and instanceof holds for either", () => {
		const integrity = new PackageManagerInstallerError({
			reason: "integrityMismatch",
			artifact: "package",
			name: "npm",
			version: "10.9.0",
		});
		const failed = new PackageManagerInstallerError({ reason: "downloadFailed", name: "npm", version: "10.9.0" });
		assert.instanceOf(integrity, PackageManagerIntegrityError);
		assert.instanceOf(failed, PackageManagerInstallFailedError);
		assert.strictEqual(integrity._tag, "PackageManagerInstallerError");
		assert.strictEqual(failed._tag, "PackageManagerInstallerError");
		assert.isTrue(integrity instanceof PackageManagerInstallerError);
		assert.isTrue(failed instanceof PackageManagerInstallerError);
		assert.isFalse(new Error("x") instanceof PackageManagerInstallerError);
		assert.isUndefined(failed.artifact);
	});

	it("an integrity reason without an artifact does not compile, and an artifact on any other reason does not either", () => {
		// Never called: the constructors validate at run time too, and these are compile-time claims.
		const _wontCompile = () => [
			// @ts-expect-error -- integrityMismatch requires artifact
			new PackageManagerInstallerError({ reason: "integrityMismatch", name: "npm", version: "1.0.0" }),
			// @ts-expect-error -- downloadFailed carries no artifact
			new PackageManagerInstallerError({ reason: "downloadFailed", artifact: "package", name: "npm", version: "1" }),
		];
		void _wontCompile;
		const narrowed = (error: PackageManagerInstallerError): "package" | "native" | "none" => {
			switch (error.reason) {
				case "integrityMismatch":
				case "integrityUnverifiable":
				case "integrityMissing":
					return error.artifact;
				case "downloadFailed":
				case "extractFailed":
				case "unsupportedPlatform":
				case "layoutUnexpected":
				case "cacheFailed":
					return "none";
			}
		};
		assert.strictEqual(
			narrowed(
				new PackageManagerInstallerError({
					reason: "integrityMissing",
					artifact: "native",
					name: "pnpm",
					version: "1",
				}),
			),
			"native",
		);
	});

	it("the union's schema decodes either member and refuses an integrity reason with no artifact", () => {
		const decode = Schema.decodeUnknownOption(PackageManagerInstallerError.schema);
		const integrity = decode({
			_tag: "PackageManagerInstallerError",
			reason: "integrityUnverifiable",
			artifact: "native",
			name: "pnpm",
			version: "12.10.1",
		});
		assert.isTrue(Option.isSome(integrity) && integrity.value instanceof PackageManagerIntegrityError);
		const failed = decode({ _tag: "PackageManagerInstallerError", reason: "cacheFailed", name: "npm", version: "1" });
		assert.isTrue(Option.isSome(failed) && failed.value instanceof PackageManagerInstallFailedError);
		assert.isTrue(
			Option.isNone(
				decode({ _tag: "PackageManagerInstallerError", reason: "integrityMissing", name: "npm", version: "1" }),
			),
		);
	});
});

describe("PackageManagerInstaller doubles: verify and installs", () => {
	const installWith = <E, R>(pin: string, verify?: (entry: PackageManagerEntry) => Effect.Effect<void, E, R>) =>
		Effect.flatMap(PackageManagerInstaller, (installer) =>
			Effect.flatMap(Effect.orDie(PackageManagerPin.parse(pin)), (parsed) =>
				installer.install(parsed, verify === undefined ? {} : { verify }),
			),
		);
	const stalePnpm = { ...pnpmFiles, pnpm: '#!/bin/sh\necho "native-pnpm 12.0.0"\n' };

	it.effect("makeTest: a hit failing verify is evicted and the declared install answers it, replaced", () => {
		const hits: Array<boolean> = [];
		return Effect.gen(function* () {
			const installed = cachedOf(
				yield* installWith("pnpm@12.10.1", (entry) => {
					hits.push(entry.hit);
					return entry.hit ? Effect.fail("stale" as const) : Effect.void;
				}),
			);
			assert.isTrue(installed.replaced);
			assert.deepStrictEqual(hits, [true, false]);
			// The installed entry joined the model: the next call is a hit, and not replaced.
			const again = cachedOf(yield* installWith("pnpm@12.10.1", () => Effect.void));
			assert.isFalse(again.replaced);
		}).pipe(
			Effect.provide(
				PackageManagerInstaller.layerTest(
					{},
					{
						arch: "x64",
						cached: [{ name: "pnpm", version: "12.10.1", files: stalePnpm }],
						installs: [{ name: "pnpm", version: "12.10.1", files: pnpmFiles }],
					},
				),
			),
		);
	});

	it.effect(
		"makeTest: a fresh install failing verify fails with the caller's error and leaves the model without it",
		() =>
			Effect.gen(function* () {
				const error = yield* Effect.flip(installWith("pnpm@12.10.1", () => Effect.fail("bad" as const)));
				assert.strictEqual(error, "bad");
				// Evicted: the next call takes the install path again rather than hitting the failed entry.
				const hits: Array<boolean> = [];
				yield* installWith("pnpm@12.10.1", (entry) => Effect.sync(() => void hits.push(entry.hit)));
				assert.deepStrictEqual(hits, [false], "no hit: the entry that failed was evicted from the model");
			}).pipe(
				Effect.provide(
					PackageManagerInstaller.layerTest(
						{},
						{ arch: "x64", cached: [], installs: [{ name: "pnpm", version: "12.10.1", files: pnpmFiles }] },
					),
				),
			),
	);

	it.effect("makeTest: a hit whose verify could not check fails with VerifyInconclusive and stays cached", () => {
		const hits: Array<boolean> = [];
		const inconclusive = new VerifyInconclusive({ cause: "no shell" as const });
		return Effect.gen(function* () {
			const error = yield* Effect.flip(
				installWith("pnpm@12.10.1", (entry) => {
					hits.push(entry.hit);
					return Effect.fail(inconclusive);
				}),
			);
			assert.strictEqual(error, inconclusive, "passed through as it was failed with");
			assert.deepStrictEqual(hits, [true], "checked once, and nothing was installed over it");
			const again = cachedOf(
				yield* installWith("pnpm@12.10.1", (entry) => Effect.sync(() => void hits.push(entry.hit))),
			);
			assert.isFalse(again.replaced);
			assert.deepStrictEqual(hits, [true, true], "the entry was kept: the next call hits it");
		}).pipe(
			Effect.provide(
				PackageManagerInstaller.layerTest(
					{},
					{
						arch: "x64",
						cached: [{ name: "pnpm", version: "12.10.1", files: stalePnpm }],
						installs: [{ name: "pnpm", version: "12.10.1", files: pnpmFiles }],
					},
				),
			),
		);
	});

	it.effect("makeTest: with no installs entry the install override is handed the options without verify", () => {
		const seen: Array<boolean> = [];
		return Effect.gen(function* () {
			const installed = yield* installWith("npm@11.6.0", () => Effect.void);
			assert.strictEqual(installed.source, "tool-cache");
			assert.deepStrictEqual(seen, [false], "the override saw no verify, and verify ran once over its answer");
		}).pipe(
			Effect.provide(
				PackageManagerInstaller.layerTest(
					{
						install: (pin, options) =>
							Effect.sync(() => {
								seen.push(options !== undefined && "verify" in options);
								return CachedPackageManager.make({
									name: pin.name,
									version: pin.version.toString(),
									directory: "/d",
									binDir: "/d/.bin",
									bins: {},
								});
							}),
					},
					{ arch: "x64", cached: [] },
				),
			),
		);
	});

	it.effect("layerTestOnDisk: an installs entry is written with its shims; an evicted entry's directory goes", () => {
		const handle = MemoryFileSystem.makeSync({});
		return Effect.gen(function* () {
			const installed = cachedOf(
				yield* installWith("pnpm@12.10.1", (entry) =>
					handle.volume.text(`${entry.installed.directory}/pnpm`) === stalePnpm.pnpm
						? Effect.fail("stale" as const)
						: Effect.void,
				),
			);
			assert.isTrue(installed.replaced);
			assert.strictEqual(handle.volume.text("/cache/pnpm/12.10.1/x64/pnpm"), pnpmFiles.pnpm);
			assert.isFalse(handle.volume.has("/cache/pnpm/12.10.1/x64/leftover"), "the evicted directory went");
			assert.isTrue(handle.volume.has(`${installed.binDir}/pnpm`), "the installed entry got its shims");
		}).pipe(
			Effect.provide(
				PackageManagerInstaller.layerTestOnDisk(
					{},
					{
						root: "/cache",
						arch: "x64",
						cached: [{ name: "pnpm", version: "12.10.1", files: { ...stalePnpm, leftover: "x" } }],
						installs: [{ name: "pnpm", version: "12.10.1", files: pnpmFiles }],
					},
				),
			),
			Effect.provide(handle.layer),
		);
	});
});
