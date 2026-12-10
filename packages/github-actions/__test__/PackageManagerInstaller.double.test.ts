import { assert, describe, it } from "@effect/vitest";
import { MemoryFileSystem } from "@effected/memfs";
import { PackageManagerPin } from "@effected/npm";
import { Cause, Effect, Exit, Option, Schema } from "effect";
import type { CachedPackageManager, InstalledPackageManager } from "../src/index.js";
import {
	PackageManagerInstallFailedError,
	PackageManagerInstaller,
	PackageManagerInstallerError,
	PackageManagerIntegrityError,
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
