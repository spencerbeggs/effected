import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "@effect/vitest";
import * as SemVer from "@effected/semver/SemVer";
import { ModuleGraph } from "@effected/testing";
import { Effect, Option, Result, Schema } from "effect";
import { parseSync } from "oxc-parser";
import * as RuntimeDistribution from "../src/RuntimeDistribution.js";

interface Expected {
	readonly url: string;
	readonly format: "tar" | "zip";
	readonly subdirectory?: string;
	readonly binary: string;
}

const plain = (d: RuntimeDistribution.RuntimeDistribution): Expected => ({
	url: d.url,
	format: d.format,
	...(d.subdirectory !== undefined ? { subdirectory: d.subdirectory } : {}),
	binary: d.binary,
});

const succeed = (
	result: Result.Result<RuntimeDistribution.RuntimeDistribution, RuntimeDistribution.RuntimeDistributionError>,
): Expected => {
	if (Result.isFailure(result))
		assert.fail(`expected a distribution, got ${result.failure._tag}: ${result.failure.message}`);
	return plain(result.success);
};

/** The whole answer, `emulated` and `checksum` included, which `succeed` leaves out. */
const answer = (
	result: Result.Result<RuntimeDistribution.RuntimeDistribution, RuntimeDistribution.RuntimeDistributionError>,
): RuntimeDistribution.RuntimeDistribution => {
	if (Result.isFailure(result))
		assert.fail(`expected a distribution, got ${result.failure._tag}: ${result.failure.message}`);
	return result.success;
};

const failure = (
	result: Result.Result<RuntimeDistribution.RuntimeDistribution, RuntimeDistribution.RuntimeDistributionError>,
): RuntimeDistribution.RuntimeDistributionError => {
	if (Result.isSuccess(result)) assert.fail(`expected a failure, got ${result.success.url}`);
	return result.failure;
};

const NODE = "https://nodejs.org/dist/v24.11.0";
const BUN = "https://github.com/oven-sh/bun/releases/download/bun-v1.4.5";
const DENO = "https://github.com/denoland/deno/releases/download/v2.9.9";

// Every host each publisher serves at a current release, checked against the
// publishers' own listings (nodejs.org/dist/index.json, the GitHub release assets).
const NODE_HOSTS: ReadonlyArray<readonly [RuntimeDistribution.Os, RuntimeDistribution.Arch, Expected]> = [
	[
		"linux",
		"x64",
		{
			url: `${NODE}/node-v24.11.0-linux-x64.tar.gz`,
			format: "tar",
			subdirectory: "node-v24.11.0-linux-x64/bin",
			binary: "node",
		},
	],
	[
		"linux",
		"arm64",
		{
			url: `${NODE}/node-v24.11.0-linux-arm64.tar.gz`,
			format: "tar",
			subdirectory: "node-v24.11.0-linux-arm64/bin",
			binary: "node",
		},
	],
	[
		"linux",
		"ppc64",
		{
			url: `${NODE}/node-v24.11.0-linux-ppc64le.tar.gz`,
			format: "tar",
			subdirectory: "node-v24.11.0-linux-ppc64le/bin",
			binary: "node",
		},
	],
	[
		"linux",
		"s390x",
		{
			url: `${NODE}/node-v24.11.0-linux-s390x.tar.gz`,
			format: "tar",
			subdirectory: "node-v24.11.0-linux-s390x/bin",
			binary: "node",
		},
	],
	[
		"darwin",
		"x64",
		{
			url: `${NODE}/node-v24.11.0-darwin-x64.tar.gz`,
			format: "tar",
			subdirectory: "node-v24.11.0-darwin-x64/bin",
			binary: "node",
		},
	],
	[
		"darwin",
		"arm64",
		{
			url: `${NODE}/node-v24.11.0-darwin-arm64.tar.gz`,
			format: "tar",
			subdirectory: "node-v24.11.0-darwin-arm64/bin",
			binary: "node",
		},
	],
	[
		"win32",
		"x64",
		{
			url: `${NODE}/node-v24.11.0-win-x64.zip`,
			format: "zip",
			subdirectory: "node-v24.11.0-win-x64",
			binary: "node.exe",
		},
	],
	[
		"win32",
		"arm64",
		{
			url: `${NODE}/node-v24.11.0-win-arm64.zip`,
			format: "zip",
			subdirectory: "node-v24.11.0-win-arm64",
			binary: "node.exe",
		},
	],
	[
		"aix",
		"ppc64",
		{
			url: `${NODE}/node-v24.11.0-aix-ppc64.tar.gz`,
			format: "tar",
			subdirectory: "node-v24.11.0-aix-ppc64/bin",
			binary: "node",
		},
	],
];

const BUN_HOSTS: ReadonlyArray<readonly [RuntimeDistribution.Os, RuntimeDistribution.Arch, Expected]> = [
	["linux", "x64", { url: `${BUN}/bun-linux-x64.zip`, format: "zip", subdirectory: "bun-linux-x64", binary: "bun" }],
	[
		"linux",
		"arm64",
		{ url: `${BUN}/bun-linux-aarch64.zip`, format: "zip", subdirectory: "bun-linux-aarch64", binary: "bun" },
	],
	["darwin", "x64", { url: `${BUN}/bun-darwin-x64.zip`, format: "zip", subdirectory: "bun-darwin-x64", binary: "bun" }],
	[
		"darwin",
		"arm64",
		{ url: `${BUN}/bun-darwin-aarch64.zip`, format: "zip", subdirectory: "bun-darwin-aarch64", binary: "bun" },
	],
	[
		"win32",
		"x64",
		{ url: `${BUN}/bun-windows-x64.zip`, format: "zip", subdirectory: "bun-windows-x64", binary: "bun.exe" },
	],
	[
		"win32",
		"arm64",
		{ url: `${BUN}/bun-windows-aarch64.zip`, format: "zip", subdirectory: "bun-windows-aarch64", binary: "bun.exe" },
	],
];

const DENO_HOSTS: ReadonlyArray<readonly [RuntimeDistribution.Os, RuntimeDistribution.Arch, Expected]> = [
	["linux", "x64", { url: `${DENO}/deno-x86_64-unknown-linux-gnu.zip`, format: "zip", binary: "deno" }],
	["linux", "arm64", { url: `${DENO}/deno-aarch64-unknown-linux-gnu.zip`, format: "zip", binary: "deno" }],
	["darwin", "x64", { url: `${DENO}/deno-x86_64-apple-darwin.zip`, format: "zip", binary: "deno" }],
	["darwin", "arm64", { url: `${DENO}/deno-aarch64-apple-darwin.zip`, format: "zip", binary: "deno" }],
	["win32", "x64", { url: `${DENO}/deno-x86_64-pc-windows-msvc.zip`, format: "zip", binary: "deno.exe" }],
	["win32", "arm64", { url: `${DENO}/deno-aarch64-pc-windows-msvc.zip`, format: "zip", binary: "deno.exe" }],
];

// Read from the schemas, so a host added to the vocabulary is checked against every table without editing this file.
const ALL_OS: ReadonlyArray<RuntimeDistribution.Os> = RuntimeDistribution.Os.literals;
const ALL_ARCH: ReadonlyArray<RuntimeDistribution.Arch> = RuntimeDistribution.Arch.literals;

/** Every host in the vocabulary that the table does not list, so each must fail typed. */
const unpublished = (hosts: ReadonlyArray<readonly [RuntimeDistribution.Os, RuntimeDistribution.Arch, Expected]>) =>
	ALL_OS.flatMap((os) => ALL_ARCH.map((arch) => [os, arch] as const)).filter(
		([os, arch]) => !hosts.some(([o, a]) => o === os && a === arch),
	);

const assertUnsupportedHost = (
	error: RuntimeDistribution.RuntimeDistributionError,
	expected: { runtime: string; version: string; os: RuntimeDistribution.Os; arch: RuntimeDistribution.Arch },
) => {
	assert.instanceOf(error, RuntimeDistribution.UnsupportedHostError);
	if (error instanceof RuntimeDistribution.UnsupportedHostError) {
		assert.deepStrictEqual(
			{ runtime: error.runtime, version: error.version, os: error.os, arch: error.arch },
			expected,
		);
	}
};

describe("RuntimeDistribution.nodeResult", () => {
	it.each(NODE_HOSTS)("%s %s", (os, arch, expected) => {
		assert.deepStrictEqual(succeed(RuntimeDistribution.nodeResult({ version: "24.11.0", os, arch })), expected);
	});

	it.each(unpublished(NODE_HOSTS))("%s %s at 24.11.0 fails typed", (os, arch) => {
		assertUnsupportedHost(failure(RuntimeDistribution.nodeResult({ version: "24.11.0", os, arch })), {
			runtime: "node",
			version: "24.11.0",
			os,
			arch,
		});
	});

	it("32-bit ARM Linux ends with 23.x", () => {
		assert.deepStrictEqual(succeed(RuntimeDistribution.nodeResult({ version: "23.11.1", os: "linux", arch: "arm" })), {
			url: "https://nodejs.org/dist/v23.11.1/node-v23.11.1-linux-armv7l.tar.gz",
			format: "tar",
			subdirectory: "node-v23.11.1-linux-armv7l/bin",
			binary: "node",
		});
		assertUnsupportedHost(failure(RuntimeDistribution.nodeResult({ version: "24.11.0", os: "linux", arch: "arm" })), {
			runtime: "node",
			version: "24.11.0",
			os: "linux",
			arch: "arm",
		});
	});

	it("native Windows on ARM starts at 19.9.0; before it, the x64 build is answered as emulated", () => {
		const native = answer(RuntimeDistribution.nodeResult({ version: "19.9.0", os: "win32", arch: "arm64" }));
		assert.strictEqual(native.url, "https://nodejs.org/dist/v19.9.0/node-v19.9.0-win-arm64.zip");
		assert.notProperty(native, "emulated");
		// 18.x released after 19.9.0, and still carries no win-arm64 build.
		const emulated = answer(RuntimeDistribution.nodeResult({ version: "18.20.8", os: "win32", arch: "arm64" }));
		assert.strictEqual(emulated.url, "https://nodejs.org/dist/v18.20.8/node-v18.20.8-win-x64.zip");
		assert.strictEqual(emulated.subdirectory, "node-v18.20.8-win-x64");
		assert.strictEqual(emulated.binary, "node.exe");
		assert.strictEqual(emulated.emulated, true);
		assert.strictEqual(emulated.checksum?.name, "node-v18.20.8-win-x64.zip");
	});

	it("32-bit Windows skips 18.0.0 to 18.2.0 and ends with 22.x", () => {
		const x86 = (version: string) => RuntimeDistribution.nodeResult({ version, os: "win32", arch: "ia32" });
		assert.deepStrictEqual(succeed(x86("22.24.0")), {
			url: "https://nodejs.org/dist/v22.24.0/node-v22.24.0-win-x86.zip",
			format: "zip",
			subdirectory: "node-v22.24.0-win-x86",
			binary: "node.exe",
		});
		assert.strictEqual(succeed(x86("17.9.1")).url, "https://nodejs.org/dist/v17.9.1/node-v17.9.1-win-x86.zip");
		assert.strictEqual(succeed(x86("18.3.0")).url, "https://nodejs.org/dist/v18.3.0/node-v18.3.0-win-x86.zip");
		assert.instanceOf(failure(x86("18.0.0")), RuntimeDistribution.UnsupportedHostError);
		assert.instanceOf(failure(x86("18.2.0")), RuntimeDistribution.UnsupportedHostError);
		assert.instanceOf(failure(x86("23.0.0")), RuntimeDistribution.UnsupportedHostError);
	});

	it("refuses a release older than 16.0.0", () => {
		const error = failure(RuntimeDistribution.nodeResult({ version: "15.14.0", os: "linux", arch: "x64" }));
		assert.instanceOf(error, RuntimeDistribution.UnsupportedVersionError);
		if (error instanceof RuntimeDistribution.UnsupportedVersionError) {
			assert.strictEqual(error.reason, "below-minimum");
			assert.strictEqual(error.minimum, "16.0.0");
		}
		assert.strictEqual(
			succeed(RuntimeDistribution.nodeResult({ version: "16.0.0", os: "darwin", arch: "arm64" })).url,
			"https://nodejs.org/dist/v16.0.0/node-v16.0.0-darwin-arm64.tar.gz",
		);
	});

	it("serves the alpha builds /dist publishes", () => {
		assert.deepStrictEqual(
			succeed(RuntimeDistribution.nodeResult({ version: "27.0.0-alpha.0.2.0", os: "darwin", arch: "arm64" })),
			{
				url: "https://nodejs.org/dist/v27.0.0-alpha.0.2.0/node-v27.0.0-alpha.0.2.0-darwin-arm64.tar.gz",
				format: "tar",
				subdirectory: "node-v27.0.0-alpha.0.2.0-darwin-arm64/bin",
				binary: "node",
			},
		);
	});

	it.each(["24.0.0-rc.1", "26.0.0-nightly20260101abcdef", "26.0.0-v8-canary20260101abcdef"])(
		"refuses %s, which lives outside /dist",
		(version) => {
			const error = failure(RuntimeDistribution.nodeResult({ version, os: "linux", arch: "x64" }));
			assert.instanceOf(error, RuntimeDistribution.UnsupportedVersionError);
			if (error instanceof RuntimeDistribution.UnsupportedVersionError) {
				assert.strictEqual(error.reason, "prerelease");
				assert.include(error.message, "/download/rc");
			}
		},
	);

	it("a prerelease carries the targets of the release it precedes: macOS x64 ends with 26.x", () => {
		assert.strictEqual(
			succeed(RuntimeDistribution.nodeResult({ version: "26.15.0", os: "darwin", arch: "x64" })).url,
			"https://nodejs.org/dist/v26.15.0/node-v26.15.0-darwin-x64.tar.gz",
		);
		assertUnsupportedHost(
			failure(RuntimeDistribution.nodeResult({ version: "27.0.0-alpha.0.2.0", os: "darwin", arch: "x64" })),
			{ runtime: "node", version: "27.0.0-alpha.0.2.0", os: "darwin", arch: "x64" },
		);
		assert.instanceOf(
			failure(RuntimeDistribution.nodeResult({ version: "27.0.0", os: "darwin", arch: "x64" })),
			RuntimeDistribution.UnsupportedHostError,
		);
	});

	it("fails an unparseable version with semver's InvalidVersionError", () => {
		assert.strictEqual(
			failure(RuntimeDistribution.nodeResult({ version: "v24.11.0", os: "linux", arch: "x64" }))._tag,
			"InvalidVersionError",
		);
	});

	it("accepts a parsed SemVer", () => {
		assert.strictEqual(
			succeed(RuntimeDistribution.nodeResult({ version: SemVer.make(24, 11, 0), os: "linux", arch: "x64" })).url,
			`${NODE}/node-v24.11.0-linux-x64.tar.gz`,
		);
	});
});

describe("RuntimeDistribution.bunResult", () => {
	it.each(BUN_HOSTS)("%s %s", (os, arch, expected) => {
		assert.deepStrictEqual(succeed(RuntimeDistribution.bunResult({ version: "1.4.5", os, arch })), expected);
	});

	it.each(unpublished(BUN_HOSTS))("%s %s fails typed", (os, arch) => {
		assertUnsupportedHost(failure(RuntimeDistribution.bunResult({ version: "1.4.5", os, arch })), {
			runtime: "bun",
			version: "1.4.5",
			os,
			arch,
		});
	});

	// #1675: Windows on ARM runs the x64 build under emulation, so the table falls back to it, marked.
	it("Windows on ARM before 1.3.10 answers the x64 build as emulated; from 1.3.10 the native build", () => {
		assert.deepStrictEqual(
			{ ...answer(RuntimeDistribution.bunResult({ version: "1.3.9", os: "win32", arch: "arm64" })) },
			{
				url: "https://github.com/oven-sh/bun/releases/download/bun-v1.3.9/bun-windows-x64.zip",
				format: "zip",
				subdirectory: "bun-windows-x64",
				binary: "bun.exe",
				checksum: RuntimeDistribution.ChecksumSource.make({
					url: "https://github.com/oven-sh/bun/releases/download/bun-v1.3.9/SHASUMS256.txt",
					name: "bun-windows-x64.zip",
				}),
				emulated: true,
			},
		);
		const native = answer(RuntimeDistribution.bunResult({ version: "1.3.10", os: "win32", arch: "arm64" }));
		assert.strictEqual(
			native.url,
			"https://github.com/oven-sh/bun/releases/download/bun-v1.3.10/bun-windows-aarch64.zip",
		);
		assert.notProperty(native, "emulated");
		// The x64 build a host would emulate is itself answered as native.
		assert.notProperty(
			answer(RuntimeDistribution.bunResult({ version: "1.3.9", os: "win32", arch: "x64" })),
			"emulated",
		);
	});

	it("Windows on ARM before 1.1.0 still fails typed: there is no x64 build to emulate either", () => {
		assertUnsupportedHost(failure(RuntimeDistribution.bunResult({ version: "1.0.36", os: "win32", arch: "arm64" })), {
			runtime: "bun",
			version: "1.0.36",
			os: "win32",
			arch: "arm64",
		});
	});

	it("the emulated answer encodes and decodes with its flag", () => {
		const emulated = answer(RuntimeDistribution.bunResult({ version: "1.2.0", os: "win32", arch: "arm64" }));
		const encoded = Schema.encodeSync(RuntimeDistribution.RuntimeDistribution)(emulated);
		assert.strictEqual(encoded.emulated, true);
		assert.strictEqual(Schema.decodeUnknownSync(RuntimeDistribution.RuntimeDistribution)(encoded).emulated, true);
	});

	it("Windows starts at 1.1.0", () => {
		assert.instanceOf(
			failure(RuntimeDistribution.bunResult({ version: "1.0.36", os: "win32", arch: "x64" })),
			RuntimeDistribution.UnsupportedHostError,
		);
		assert.strictEqual(
			succeed(RuntimeDistribution.bunResult({ version: "1.1.0", os: "win32", arch: "x64" })).binary,
			"bun.exe",
		);
	});

	it("refuses a release older than 1.0.0", () => {
		const error = failure(RuntimeDistribution.bunResult({ version: "0.8.1", os: "linux", arch: "x64" }));
		assert.instanceOf(error, RuntimeDistribution.UnsupportedVersionError);
		if (error instanceof RuntimeDistribution.UnsupportedVersionError) assert.strictEqual(error.minimum, "1.0.0");
	});
});

describe("RuntimeDistribution.denoResult", () => {
	it.each(DENO_HOSTS)("%s %s", (os, arch, expected) => {
		assert.deepStrictEqual(succeed(RuntimeDistribution.denoResult({ version: "2.9.9", os, arch })), expected);
	});

	it.each(unpublished(DENO_HOSTS))("%s %s fails typed", (os, arch) => {
		assertUnsupportedHost(failure(RuntimeDistribution.denoResult({ version: "2.9.9", os, arch })), {
			runtime: "deno",
			version: "2.9.9",
			os,
			arch,
		});
	});

	it("ARM targets start where Deno first published them", () => {
		const deno = (version: string, os: RuntimeDistribution.Os, arch: RuntimeDistribution.Arch) =>
			RuntimeDistribution.denoResult({ version, os, arch });
		const winEmulated = answer(deno("2.6.7", "win32", "arm64"));
		assert.strictEqual(
			winEmulated.url,
			"https://github.com/denoland/deno/releases/download/v2.6.7/deno-x86_64-pc-windows-msvc.zip",
		);
		assert.strictEqual(winEmulated.emulated, true);
		assert.strictEqual(succeed(deno("2.6.8", "win32", "arm64")).binary, "deno.exe");
		assert.notProperty(answer(deno("2.6.8", "win32", "arm64")), "emulated");
		// Linux on ARM has no emulation layer: a missing native build is still refused.
		assert.instanceOf(failure(deno("1.40.2", "linux", "arm64")), RuntimeDistribution.UnsupportedHostError);
		assert.strictEqual(
			succeed(deno("1.40.3", "linux", "arm64")).url,
			"https://github.com/denoland/deno/releases/download/v1.40.3/deno-aarch64-unknown-linux-gnu.zip",
		);
		// Apple silicon runs the x64 build under Rosetta 2.
		const macEmulated = answer(deno("1.5.4", "darwin", "arm64"));
		assert.strictEqual(
			macEmulated.url,
			"https://github.com/denoland/deno/releases/download/v1.5.4/deno-x86_64-apple-darwin.zip",
		);
		assert.strictEqual(macEmulated.emulated, true);
		assert.strictEqual(succeed(deno("1.6.0", "darwin", "arm64")).binary, "deno");
	});
});

describe("Bun and Deno prereleases", () => {
	// Bun tags no prerelease from 1.0.0 on, and Deno's only ones are 1.0.0-rc1 to rc3: any URL built from one is a 404.
	it.each([
		["bun", "1.3.0-canary.1", "canary"],
		["bun", "1.4.5-rc.1", "canary"],
		["deno", "1.0.0-rc1", "dl.deno.land/canary"],
		["deno", "2.9.9-rc.1", "dl.deno.land/canary"],
	] as const)("%s %s fails typed", (runtime, version, home) => {
		const error = failure(RuntimeDistribution.resolveResult(runtime, { version, os: "linux", arch: "x64" }));
		assert.instanceOf(error, RuntimeDistribution.UnsupportedVersionError);
		if (error instanceof RuntimeDistribution.UnsupportedVersionError) {
			assert.strictEqual(error.runtime, runtime);
			assert.strictEqual(error.reason, "prerelease");
			assert.include(error.message, home);
		}
	});
});

describe("RuntimeDistribution.resolve", () => {
	it.effect("dispatches by runtime and fails in the typed channel", () =>
		Effect.gen(function* () {
			const deno = yield* RuntimeDistribution.resolve("deno", { version: "2.9.9", os: "linux", arch: "x64" });
			assert.strictEqual(deno.url, `${DENO}/deno-x86_64-unknown-linux-gnu.zip`);
			const bun = yield* RuntimeDistribution.resolve("bun", { version: "1.4.5", os: "linux", arch: "x64" });
			assert.strictEqual(bun.url, `${BUN}/bun-linux-x64.zip`);
			const node = yield* RuntimeDistribution.resolve("node", { version: "24.11.0", os: "linux", arch: "x64" });
			assert.strictEqual(node.url, `${NODE}/node-v24.11.0-linux-x64.tar.gz`);
			const error = yield* Effect.flip(
				RuntimeDistribution.resolve("deno", { version: "2.9.9", os: "linux", arch: "arm" }),
			);
			assert.strictEqual(error._tag, "UnsupportedHostError");
			assert.strictEqual(error.message, "Deno 2.9.9 is not published for linux-arm");
		}),
	);
});

describe("Host", () => {
	it.each([
		["Linux", "X64", "linux", "x64"],
		["macOS", "ARM64", "darwin", "arm64"],
		["Windows", "X86", "win32", "ia32"],
		["windows", "arm", "win32", "arm"],
	] as const)("fromRunner(%s, %s)", (os, arch, hostOs, hostArch) => {
		const host = Option.getOrThrow(RuntimeDistribution.hostFromRunner(os, arch));
		assert.deepStrictEqual({ os: host.os, arch: host.arch }, { os: hostOs, arch: hostArch });
	});

	it("fromRunner refuses an undocumented or inherited value", () => {
		assert.isTrue(Option.isNone(RuntimeDistribution.hostFromRunner("FreeBSD", "X64")));
		assert.isTrue(Option.isNone(RuntimeDistribution.hostFromRunner("Linux", "constructor")));
		assert.isTrue(Option.isNone(RuntimeDistribution.hostFromRunner("toString", "X64")));
	});

	it("fromProcess narrows process.platform and process.arch", () => {
		const host = Option.getOrThrow(RuntimeDistribution.hostFromProcess("darwin", "arm64"));
		assert.deepStrictEqual({ os: host.os, arch: host.arch }, { os: "darwin", arch: "arm64" });
		assert.isTrue(Option.isNone(RuntimeDistribution.hostFromProcess("freebsd", "x64")));
		assert.isTrue(Option.isNone(RuntimeDistribution.hostFromProcess("linux", "riscv64")));
	});

	it("a host spreads into a request", () => {
		const host = Option.getOrThrow(RuntimeDistribution.hostFromRunner("Windows", "ARM64"));
		assert.strictEqual(succeed(RuntimeDistribution.bunResult({ version: "1.4.5", ...host })).binary, "bun.exe");
	});
});

describe("checksum source", () => {
	const checksum = (
		result: Result.Result<RuntimeDistribution.RuntimeDistribution, RuntimeDistribution.RuntimeDistributionError>,
	) => {
		if (Result.isFailure(result)) return assert.fail(`expected a distribution, got ${result.failure._tag}`);
		const source = result.success.checksum;
		return source === undefined ? undefined : { url: source.url, name: source.name };
	};

	it("Node.js names its release's SHASUMS256.txt and the archive's file, on POSIX and Windows", () => {
		assert.deepStrictEqual(checksum(RuntimeDistribution.nodeResult({ version: "24.11.0", os: "linux", arch: "x64" })), {
			url: "https://nodejs.org/dist/v24.11.0/SHASUMS256.txt",
			name: "node-v24.11.0-linux-x64.tar.gz",
		});
		assert.deepStrictEqual(
			checksum(RuntimeDistribution.nodeResult({ version: "24.11.0", os: "win32", arch: "arm64" })),
			{
				url: "https://nodejs.org/dist/v24.11.0/SHASUMS256.txt",
				name: "node-v24.11.0-win-arm64.zip",
			},
		);
	});

	it("Node.js carries one from the table's floor and on its alpha builds", () => {
		assert.deepStrictEqual(checksum(RuntimeDistribution.nodeResult({ version: "16.0.0", os: "win32", arch: "ia32" })), {
			url: "https://nodejs.org/dist/v16.0.0/SHASUMS256.txt",
			name: "node-v16.0.0-win-x86.zip",
		});
		assert.deepStrictEqual(
			checksum(RuntimeDistribution.nodeResult({ version: "27.0.0-alpha.0.2.0", os: "linux", arch: "x64" })),
			{
				url: "https://nodejs.org/dist/v27.0.0-alpha.0.2.0/SHASUMS256.txt",
				name: "node-v27.0.0-alpha.0.2.0-linux-x64.tar.gz",
			},
		);
	});

	it("Bun names its release's SHASUMS256.txt asset, from 1.0.0", () => {
		assert.deepStrictEqual(checksum(RuntimeDistribution.bunResult({ version: "1.0.0", os: "linux", arch: "arm64" })), {
			url: "https://github.com/oven-sh/bun/releases/download/bun-v1.0.0/SHASUMS256.txt",
			name: "bun-linux-aarch64.zip",
		});
		assert.deepStrictEqual(checksum(RuntimeDistribution.bunResult({ version: "1.4.5", os: "win32", arch: "x64" })), {
			url: "https://github.com/oven-sh/bun/releases/download/bun-v1.4.5/SHASUMS256.txt",
			name: "bun-windows-x64.zip",
		});
	});

	it("Deno names the archive's own .sha256sum asset from 2.0.1, and none before", () => {
		assert.deepStrictEqual(
			checksum(RuntimeDistribution.denoResult({ version: "2.0.1", os: "darwin", arch: "arm64" })),
			{
				url: "https://github.com/denoland/deno/releases/download/v2.0.1/deno-aarch64-apple-darwin.zip.sha256sum",
				name: "deno-aarch64-apple-darwin.zip",
			},
		);
		// 2.0.0's `.sha256sum` assets hash the executable, not the zip; 1.x publishes none.
		assert.isUndefined(checksum(RuntimeDistribution.denoResult({ version: "2.0.0", os: "darwin", arch: "arm64" })));
		assert.isUndefined(checksum(RuntimeDistribution.denoResult({ version: "1.46.3", os: "linux", arch: "x64" })));
	});

	it("an absent checksum is an absent key, not an undefined one", () => {
		const result = RuntimeDistribution.denoResult({ version: "1.46.3", os: "linux", arch: "x64" });
		if (Result.isFailure(result)) return assert.fail("expected a distribution");
		assert.isFalse(Object.hasOwn(result.success, "checksum"));
	});
});

describe("module isolation", () => {
	const src = fileURLToPath(new URL("../src/", import.meta.url));
	const specifiers = (file: string): ReadonlyArray<string> => {
		const { module } = parseSync(file, readFileSync(path.join(src, file), "utf8"));
		return [
			...module.staticImports.map((entry) => entry.moduleRequest.value),
			...module.staticExports.flatMap((entry) =>
				entry.entries.flatMap((e) => (e.moduleRequest ? [e.moduleRequest.value] : [])),
			),
		];
	};
	/** Walk every relative edge from an entry; answer the files it reaches and the packages they import. */
	const reach = (entry: string) => {
		const files = new Set<string>();
		const packages = new Set<string>();
		const visit = (file: string) => {
			if (files.has(file)) return;
			files.add(file);
			for (const specifier of specifiers(file)) {
				if (specifier.startsWith("."))
					visit(path.posix.join(path.posix.dirname(file), specifier.replace(/\.js$/, ".ts")));
				else packages.add(ModuleGraph.foldCoreModule(specifier));
			}
		};
		visit(entry);
		return { files: [...files].sort(), packages: [...packages].sort() };
	};

	// The module goes into GitHub Action bundles: it must not reach the resolvers, their HTTP code or their snapshots.
	it("the module reaches only effect, semver, the span seal, the telemetry keys and the JsRuntime vocabulary, never the resolution model", () => {
		assert.deepStrictEqual(reach("RuntimeDistribution.ts"), {
			files: ["JsRuntime.ts", "RuntimeDistribution.ts", "internal/telemetry.ts"],
			packages: ["@effected/semver/SemVer", "@effected/telemetry/SpanSeal", "effect"],
		});
	});

	// So does the checksum helper: it needs HttpClient, the HTTP metrics and the URL an error message shows, and no resolver, GitHub client or release
	// snapshot. It reads a distribution structurally, so it does not even reach the tables.
	it("the checksum module reaches the HTTP metrics alone, never the resolvers, the GitHub client or snapshots", () => {
		assert.deepStrictEqual(reach("RuntimeChecksum.ts"), {
			files: ["RuntimeChecksum.ts", "internal/metrics.ts", "internal/shownUrl.ts"],
			packages: [
				"@effected/crypto/HttpRedaction",
				"@effected/crypto/Sha256Hex",
				"@effected/http/HttpMetrics",
				"@effected/http/HttpTracing",
				"@effected/http/ResponseBody",
				"@effected/telemetry/SpanSeal",
				"effect",
				"effect/http",
			],
		});
	});
});
