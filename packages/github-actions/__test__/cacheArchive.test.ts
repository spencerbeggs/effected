import { assert, describe, it } from "@effect/vitest";
import { Effect, Option } from "effect";
import type { ArchiveOptions } from "../src/internal/cacheArchive.js";
import {
	bridgeStep,
	bridgeVersion,
	cacheVersion,
	compressionFrom,
	createSteps,
	extractSteps,
	manifestEntry,
	selectTar,
} from "../src/internal/cacheArchive.js";
import type { RunnerPlatform } from "../src/internal/runner.js";

/**
 * The version rule and the command lines of `actions/cache`, pinned as text.
 *
 * @remarks
 * What a sibling `actions/cache` step computes and runs is the contract, so every expected value here is upstream's
 * (`@actions/cache` 6.3.0, `internal/cacheUtils.ts` and `internal/tar.ts`), never one derived from the code under test.
 * No POSIX host can run the Windows lines: this text is all that checks them.
 */

const GNU = { program: "tar", family: "gnu" } as const;
const BSD = { program: "tar", family: "bsd" } as const;

const line = (steps: ReturnType<typeof createSteps>) => steps.map(({ program, args }) => [program, ...args]);

describe("cacheVersion", () => {
	const PATHS = ["~/.pnpm-store"];
	const of = (compression: "gzip" | "zstd-without-long", platform: RunnerPlatform, crossOsArchive = false) =>
		cacheVersion(PATHS, { compression, platform, crossOsArchive });

	it("is the digest upstream computes, per method and platform", () => {
		const gzip = "9fbb01e1c145ab8960cc11ee50a3056e713c58a59df402bdfeb51f28568ad650";
		const zstd = "c4465f0399e1d52e5d0e932d2c1091c964a3f65afb28f374c89a4d0b41abedf7";
		for (const platform of ["linux", "darwin"] as const) {
			assert.strictEqual(of("gzip", platform), gzip);
			assert.strictEqual(of("zstd-without-long", platform), zstd);
			assert.strictEqual(of("zstd-without-long", platform, true), zstd, "the option matters on Windows alone");
		}
		assert.strictEqual(of("gzip", "win32"), "eed5e2beeace0f4678945f9764427f93fa6f1716a689380bed02f3fabda35d59");
		assert.strictEqual(
			of("zstd-without-long", "win32"),
			"d61c912395953079a2a2f63dc644b591d39323698b5801ff4e6e1668dbff5a4d",
		);
		assert.strictEqual(of("gzip", "win32", true), gzip);
		assert.strictEqual(of("zstd-without-long", "win32", true), zstd);
		// What the bridge asks for is the same on every platform.
		assert.strictEqual(bridgeVersion(PATHS), gzip);
	});

	it("reads any output of the probe as zstd, and none as gzip", () => {
		assert.strictEqual(compressionFrom("1.5.7\n"), "zstd-without-long");
		assert.strictEqual(compressionFrom("zstd: unknown option"), "zstd-without-long");
		assert.strictEqual(compressionFrom(" \n"), "gzip");
	});
});

describe("the archive steps", () => {
	const options = (overrides: Partial<ArchiveOptions>): ArchiveOptions => ({
		tar: GNU,
		platform: "linux",
		compression: "zstd-without-long",
		workspace: "/w",
		...overrides,
	});
	const create = (target: string) =>
		["--posix", "-cf", target, "--exclude", target, "-P", "-C", "/w", "--files-from", "manifest.txt"] as const;

	it("Linux", () => {
		assert.deepStrictEqual(line(createSteps(options({}))), [
			["tar", ...create("cache.tzst"), "--use-compress-program", "zstdmt"],
		]);
		assert.deepStrictEqual(line(createSteps(options({ compression: "gzip" }))), [
			["tar", ...create("cache.tgz"), "-z"],
		]);
		assert.deepStrictEqual(line(extractSteps(options({}), "/t/a")), [
			["tar", "-xf", "/t/a", "-P", "-C", "/w", "--use-compress-program", "unzstd"],
		]);
		assert.deepStrictEqual(line(extractSteps(options({ compression: "gzip" }), "/t/a")), [
			["tar", "-xf", "/t/a", "-P", "-C", "/w", "-z"],
		]);
	});

	it("macOS, where only GNU tar takes the platform flag", () => {
		const gnu = options({ platform: "darwin", tar: { program: "gtar", family: "gnu" } });
		assert.deepStrictEqual(line(createSteps(gnu)), [
			["gtar", ...create("cache.tzst"), "--delay-directory-restore", "--use-compress-program", "zstdmt"],
		]);
		assert.deepStrictEqual(line(extractSteps(gnu, "/t/a")), [
			["gtar", "-xf", "/t/a", "-P", "-C", "/w", "--delay-directory-restore", "--use-compress-program", "unzstd"],
		]);
		const bsd = options({ platform: "darwin", tar: BSD });
		assert.deepStrictEqual(line(createSteps(bsd)), [
			["tar", ...create("cache.tzst"), "--use-compress-program", "zstdmt"],
		]);
	});

	it("Windows with GNU tar, the compressor one argument", () => {
		const windows = options({ platform: "win32" });
		assert.deepStrictEqual(line(createSteps(windows)), [
			["tar", ...create("cache.tzst"), "--force-local", "--use-compress-program", "zstd -T0"],
		]);
		assert.deepStrictEqual(line(extractSteps(windows, "C:/t/a")), [
			["tar", "-xf", "C:/t/a", "-P", "-C", "/w", "--force-local", "--use-compress-program", "zstd -d"],
		]);
	});

	it("Windows with BSD tar: two processes for zstd, one for gzip", () => {
		const zstd = options({ platform: "win32", tar: BSD });
		assert.deepStrictEqual(line(createSteps(zstd)), [
			["tar", ...create("cache.tar")],
			["zstd", "-T0", "--force", "-o", "cache.tzst", "cache.tar"],
		]);
		assert.deepStrictEqual(line(extractSteps(zstd, "C:/t/a")), [
			["zstd", "-d", "--force", "-o", "cache.tar", "C:/t/a"],
			["tar", "-xf", "cache.tar", "-P", "-C", "/w"],
		]);
		const gzip = options({ platform: "win32", tar: BSD, compression: "gzip" });
		assert.deepStrictEqual(line(createSteps(gzip)), [["tar", ...create("cache.tgz"), "-z"]]);
	});

	it("the bridge extracts as its entries were written, skipping held files on Windows alone", () => {
		assert.deepStrictEqual(bridgeStep("linux", "/w", "/t/a").args, ["xzPf", "/t/a", "-C", "/w"]);
		assert.deepStrictEqual(bridgeStep("win32", "D:/w", "C:/t/a").args, ["xzPkf", "C:/t/a", "-C", "D:/w"]);
	});

	// GNU tar decodes backslash escapes in a `--files-from` list and BSD tar reads the line as written.
	it("a manifest line keeps a backslash in each tar's own spelling", () => {
		assert.strictEqual(manifestEntry("a\\b", "gnu"), "a\\\\b");
		assert.strictEqual(manifestEntry("a\\b", "bsd"), "a\\b");
		assert.strictEqual(manifestEntry("-a\\b\\c", "gnu"), "./-a\\\\b\\\\c");
		assert.strictEqual(manifestEntry("-a\\b\\c", "bsd"), "./-a\\b\\c");
	});

	it("a manifest line is never an option", () => {
		for (const family of ["gnu", "bsd"] as const) {
			assert.strictEqual(manifestEntry("", family), ".");
			assert.strictEqual(manifestEntry("-C", family), "./-C");
			assert.strictEqual(manifestEntry(" --owner=x", family), "./ --owner=x");
			assert.strictEqual(manifestEntry("../../a-b", family), "../../a-b");
			assert.strictEqual(manifestEntry("dir/-x", family), "dir/-x");
		}
	});
});

describe("selectTar", () => {
	const GIT = "C:\\Program Files\\Git\\usr\\bin\\tar.exe";
	const SYSTEM = "C:\\Windows\\System32\\tar.exe";

	/** A host with `files` on disk and `printed` on `PATH`. */
	const choose = (platform: RunnerPlatform, files: ReadonlyArray<string>, printed: Readonly<Record<string, string>>) =>
		selectTar(platform, {
			output: (program) => Effect.succeed(Option.fromUndefinedOr(printed[program])),
			exists: (file) => Effect.succeed(files.includes(file)),
			variable: (name) =>
				Effect.succeed(
					Option.fromUndefinedOr({ PROGRAMFILES: "C:\\Program Files", SYSTEMDRIVE: "C:" }[name] as string | undefined),
				),
		});

	it.effect("takes upstream's order on every platform", () =>
		Effect.gen(function* () {
			assert.deepStrictEqual(yield* choose("linux", [], { gtar: "gnu" }), GNU);
			assert.deepStrictEqual(yield* choose("darwin", [], { gtar: "" }), { program: "gtar", family: "gnu" });
			assert.deepStrictEqual(yield* choose("darwin", [], {}), BSD);
			assert.deepStrictEqual(yield* choose("win32", [GIT, SYSTEM], { tar: "tar (GNU tar) 1.35" }), {
				program: GIT,
				family: "gnu",
			});
			assert.deepStrictEqual(yield* choose("win32", [SYSTEM], { tar: "tar (GNU tar) 1.35" }), GNU);
			assert.deepStrictEqual(yield* choose("win32", [SYSTEM], { tar: "bsdtar 3.7.7" }), {
				program: SYSTEM,
				family: "bsd",
			});
			assert.deepStrictEqual(yield* choose("win32", [], {}), GNU);
		}),
	);
});
