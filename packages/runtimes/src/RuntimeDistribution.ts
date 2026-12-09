// Where a runtime release is downloaded from: the tables and the pure lookups behind `@effected/runtimes/distribution`.

import type { InvalidVersionError } from "@effected/semver";
import { SemVer } from "@effected/semver";
import { Effect, Option, Result, Schema } from "effect";
import { Attr } from "./internal/telemetry.js";
import { Runtime } from "./Runtime.js";

/**
 * A host operating system, in Node's `process.platform` spelling.
 *
 * @remarks
 * Closed to the platforms at least one of the three runtimes publishes an
 * archive for: `linux`, `darwin` (macOS), `win32` (Windows) and `aix` (Node.js
 * only).
 *
 * @public
 */
export const RuntimeOs = Schema.Literals(["linux", "darwin", "win32", "aix"]);

/**
 * A host operating system, in Node's `process.platform` spelling.
 *
 * @public
 */
export type RuntimeOs = typeof RuntimeOs.Type;

/**
 * A host CPU architecture, in Node's `process.arch` spelling.
 *
 * @remarks
 * Closed to the architectures at least one of the three runtimes publishes an
 * archive for. `arm` is 32-bit ARMv7, `ia32` is 32-bit x86, and `ppc64` is the
 * little-endian POWER that Node.js on Linux reports under that name.
 *
 * @public
 */
export const RuntimeArch = Schema.Literals(["x64", "arm64", "arm", "ia32", "ppc64", "s390x"]);

/**
 * A host CPU architecture, in Node's `process.arch` spelling.
 *
 * @public
 */
export type RuntimeArch = typeof RuntimeArch.Type;

// Maps, not object literals: an environment value such as `constructor` must not find an inherited member.
const RUNNER_OS: ReadonlyMap<string, RuntimeOs> = new Map([
	["linux", "linux"],
	["macos", "darwin"],
	["windows", "win32"],
]);

const RUNNER_ARCH: ReadonlyMap<string, RuntimeArch> = new Map([
	["x64", "x64"],
	["arm64", "arm64"],
	["arm", "arm"],
	["x86", "ia32"],
]);

/**
 * The machine a runtime is installed onto: an operating system and an
 * architecture in Node's `process.platform` and `process.arch` spelling.
 *
 * @public
 */
export class RuntimeHost extends Schema.Class<RuntimeHost>("RuntimeHost")({
	/** The operating system. */
	os: RuntimeOs,
	/** The CPU architecture. */
	arch: RuntimeArch,
}) {
	/**
	 * Narrow Node's own `process.platform` and `process.arch` to the host
	 * vocabulary.
	 *
	 * @param platform - a `process.platform` value
	 * @param arch - a `process.arch` value
	 * @returns the host, or `None` when either value is outside the vocabulary
	 * (`freebsd`, `riscv64` and the like, which no runtime here publishes for)
	 */
	static fromProcess(platform: string, arch: string): Option.Option<RuntimeHost> {
		return Schema.is(RuntimeOs)(platform) && Schema.is(RuntimeArch)(arch)
			? Option.some(RuntimeHost.make({ os: platform, arch }))
			: Option.none();
	}

	/**
	 * Map a GitHub Actions runner's `RUNNER_OS` (`Linux`, `macOS`, `Windows`)
	 * and `RUNNER_ARCH` (`X86`, `X64`, `ARM`, `ARM64`) onto the host vocabulary.
	 *
	 * @remarks
	 * Matched without regard to case.
	 *
	 * @param os - the runner's `RUNNER_OS`
	 * @param arch - the runner's `RUNNER_ARCH`
	 * @returns the host, or `None` when either value is not one the runner documents
	 */
	static fromRunner(os: string, arch: string): Option.Option<RuntimeHost> {
		const hostOs = RUNNER_OS.get(os.toLowerCase());
		const hostArch = RUNNER_ARCH.get(arch.toLowerCase());
		return hostOs !== undefined && hostArch !== undefined
			? Option.some(RuntimeHost.make({ os: hostOs, arch: hostArch }))
			: Option.none();
	}
}

/**
 * What to look up: the release, and the host it runs on.
 *
 * @remarks
 * `version` is a strict SemVer 2.0.0 version, without a `v` prefix, as a
 * resolver's `ResolvedVersions.latest` returns it, or an already parsed
 * `SemVer`. A {@link RuntimeHost} spreads into the other two fields.
 *
 * @public
 */
export interface DistributionRequest {
	/** The release to download, such as `24.11.0`. */
	readonly version: string | SemVer;
	/** The host operating system. */
	readonly os: RuntimeOs;
	/** The host CPU architecture. */
	readonly arch: RuntimeArch;
}

const DISPLAY: Record<Runtime, string> = { node: "Node.js", bun: "Bun", deno: "Deno" };

/** Where each runtime's refused prereleases live instead, finishing an {@link UnsupportedVersionError} message. */
const PRERELEASE_HOME: Record<Runtime, string> = {
	node: "nodejs.org/dist does not carry: only alpha builds are published there, and release candidates, nightlies and V8-canary builds live under /download/rc, /download/nightly and /download/v8-canary",
	bun: "Bun does not publish: no prerelease release exists from 1.0.0 on, and canary builds are the moving GitHub release tagged canary, named by commit rather than version",
	deno: "Deno does not publish: no prerelease release exists from 1.0.0 on, and canary builds are served from https://dl.deno.land/canary/<commit>/, named by commit rather than version",
};

/**
 * The runtime publishes no archive for this host at this version.
 *
 * @remarks
 * Either the host was never a target (Deno on 32-bit ARM), or the target came
 * or went at another version (native Windows on ARM: Node.js from `19.9.0`,
 * Bun from `1.3.10`, Deno from `2.6.8`; Node.js on 32-bit ARM Linux ends with
 * `23.x`, and Node.js's macOS x64 tarball with `26.x`). No fallback is chosen for the caller: a Windows on ARM host that
 * wants the x64 build under emulation asks for `arch: "x64"` itself.
 *
 * @public
 */
export class UnsupportedHostError extends Schema.TaggedError<UnsupportedHostError>()("UnsupportedHostError", {
	/** The runtime asked for. */
	runtime: Runtime,
	/** The version asked for. */
	version: Schema.String,
	/** The host operating system. */
	os: RuntimeOs,
	/** The host CPU architecture. */
	arch: RuntimeArch,
}) {
	override get message(): string {
		return `${DISPLAY[this.runtime]} ${this.version} is not published for ${this.os}-${this.arch}`;
	}
}

/**
 * The version is outside what the distribution tables describe.
 *
 * @remarks
 * - `below-minimum`: older than `minimum`, the oldest release the tables cover
 *   (Node.js `16.0.0`, Bun `1.0.0`, Deno `1.0.0`). Older releases had other
 *   per-release gaps in their targets, so their URLs are not built.
 * - `prerelease`: a Node.js prerelease `nodejs.org/dist` does not carry.
 *   `/dist` publishes a major's `alpha` builds (`27.0.0-alpha.0.2.0`) beside
 *   its releases, and those are served. Release candidates, nightlies and
 *   V8-canary builds live under other roots (`/download/rc`,
 *   `/download/nightly`, `/download/v8-canary`), so their URLs are not built.
 *   Bun and Deno publish no prerelease release from `1.0.0` on, so every Bun
 *   or Deno prerelease is refused. Bun's canary is one moving GitHub release
 *   tagged `canary`, and Deno's canaries are served from
 *   `https://dl.deno.land/canary/<commit>/`; both are named by commit, not by
 *   version, so neither is reachable from a version here.
 *
 * @public
 */
export class UnsupportedVersionError extends Schema.TaggedError<UnsupportedVersionError>()("UnsupportedVersionError", {
	/** The runtime asked for. */
	runtime: Runtime,
	/** The version asked for. */
	version: Schema.String,
	/** Why the version is not covered. */
	reason: Schema.Literals(["below-minimum", "prerelease"]),
	/** The oldest version the runtime's table covers. */
	minimum: Schema.String,
}) {
	override get message(): string {
		if (this.reason === "below-minimum") {
			return `${DISPLAY[this.runtime]} ${this.version} is older than ${this.minimum}, the oldest release whose archives are described`;
		}
		return `${DISPLAY[this.runtime]} ${this.version} is a prerelease ${PRERELEASE_HOME[this.runtime]}`;
	}
}

/**
 * Every way a distribution lookup fails.
 *
 * @public
 */
export type DistributionError = InvalidVersionError | UnsupportedVersionError | UnsupportedHostError;

type Version = readonly [major: number, minor: number, patch: number];

/** A span of releases that publish a target: from `from` inclusive to `before` exclusive, either end open. */
interface Span {
	readonly from?: Version;
	readonly before?: Version;
}

/** A published target: the name the publisher gives it, and the releases that carry it (always, when absent). */
interface Target {
	readonly name: string;
	readonly spans?: ReadonlyArray<Span>;
}

const at = (version: Version): SemVer => SemVer.of(version[0], version[1], version[2]);

/** The release a version belongs to: a prerelease of `27.0.0` carries what the `27.0.0` line publishes. */
const releaseOf = (version: SemVer): SemVer => SemVer.of(version.major, version.minor, version.patch);

const published = (target: Target, release: SemVer): boolean =>
	target.spans === undefined ||
	target.spans.some(
		(span) =>
			(span.from === undefined || release.gte(at(span.from))) &&
			(span.before === undefined || release.lt(at(span.before))),
	);

const hostKey = (os: RuntimeOs, arch: RuntimeArch): string => `${os}-${arch}`;

// nodejs.org/dist, as `index.json` lists each release's files, from 16.0.0 on.
//
// A major with only prereleases published (27 today) is described by what its
// alpha builds carry: those are the publisher's own statement of the line's
// targets. Re-check the row against the first release of that major.
const NODE_MINIMUM: Version = [16, 0, 0];
const NODE_TARGETS: ReadonlyMap<string, Target> = new Map([
	[hostKey("linux", "x64"), { name: "linux-x64" }],
	[hostKey("linux", "arm64"), { name: "linux-arm64" }],
	[hostKey("linux", "arm"), { name: "linux-armv7l", spans: [{ before: [24, 0, 0] }] }],
	[hostKey("linux", "ppc64"), { name: "linux-ppc64le" }],
	[hostKey("linux", "s390x"), { name: "linux-s390x" }],
	// The 27.0.0 alphas publish no macOS x64 tarball (only an installer package).
	[hostKey("darwin", "x64"), { name: "darwin-x64", spans: [{ before: [27, 0, 0] }] }],
	[hostKey("darwin", "arm64"), { name: "darwin-arm64" }],
	[hostKey("win32", "x64"), { name: "win-x64" }],
	[hostKey("win32", "arm64"), { name: "win-arm64", spans: [{ from: [19, 9, 0] }] }],
	// 18.0.0 to 18.2.0 shipped no 32-bit Windows build; 23.0.0 dropped it.
	[
		hostKey("win32", "ia32"),
		{ name: "win-x86", spans: [{ before: [18, 0, 0] }, { from: [18, 3, 0], before: [23, 0, 0] }] },
	],
	[hostKey("aix", "ppc64"), { name: "aix-ppc64" }],
]);

// oven-sh/bun's GitHub releases, from 1.0.0 on. The `-baseline`, `-musl` and `-android` variants are not chosen here.
const BUN_MINIMUM: Version = [1, 0, 0];
const BUN_TARGETS: ReadonlyMap<string, Target> = new Map([
	[hostKey("linux", "x64"), { name: "bun-linux-x64" }],
	[hostKey("linux", "arm64"), { name: "bun-linux-aarch64" }],
	[hostKey("darwin", "x64"), { name: "bun-darwin-x64" }],
	[hostKey("darwin", "arm64"), { name: "bun-darwin-aarch64" }],
	[hostKey("win32", "x64"), { name: "bun-windows-x64", spans: [{ from: [1, 1, 0] }] }],
	[hostKey("win32", "arm64"), { name: "bun-windows-aarch64", spans: [{ from: [1, 3, 10] }] }],
]);

// denoland/deno's GitHub releases, named by Rust target triple, from 1.0.0 on.
const DENO_MINIMUM: Version = [1, 0, 0];
const DENO_TARGETS: ReadonlyMap<string, Target> = new Map([
	[hostKey("linux", "x64"), { name: "x86_64-unknown-linux-gnu" }],
	[hostKey("linux", "arm64"), { name: "aarch64-unknown-linux-gnu", spans: [{ from: [1, 40, 3] }] }],
	[hostKey("darwin", "x64"), { name: "x86_64-apple-darwin" }],
	[hostKey("darwin", "arm64"), { name: "aarch64-apple-darwin", spans: [{ from: [1, 6, 0] }] }],
	[hostKey("win32", "x64"), { name: "x86_64-pc-windows-msvc" }],
	[hostKey("win32", "arm64"), { name: "aarch64-pc-windows-msvc", spans: [{ from: [2, 6, 8] }] }],
]);

/** nodejs.org/dist carries a major's `alpha` builds and no other prerelease. */
const nodeAlpha = (prerelease: ReadonlyArray<string | number>): boolean => prerelease[0] === "alpha";

/** Bun and Deno publish no prerelease release at or above their table's floor. */
const noPrerelease = (): boolean => false;

/**
 * Parse the version, check the table's floor, and find the host's target, or fail with why not.
 */
const lookup = (
	runtime: Runtime,
	request: DistributionRequest,
	minimum: Version,
	targets: ReadonlyMap<string, Target>,
	acceptsPrerelease: (prerelease: ReadonlyArray<string | number>) => boolean,
): Result.Result<{ readonly version: string; readonly target: string }, DistributionError> => {
	const parsed =
		typeof request.version === "string" ? SemVer.parseResult(request.version) : Result.succeed(request.version);
	if (Result.isFailure(parsed)) return Result.fail(parsed.failure);
	const semver = parsed.success;
	const version = semver.toString();
	if (semver.prerelease.length > 0 && !acceptsPrerelease(semver.prerelease)) {
		return Result.fail(
			UnsupportedVersionError.make({ runtime, version, reason: "prerelease", minimum: at(minimum).toString() }),
		);
	}
	const release = releaseOf(semver);
	if (release.lt(at(minimum))) {
		return Result.fail(
			UnsupportedVersionError.make({ runtime, version, reason: "below-minimum", minimum: at(minimum).toString() }),
		);
	}
	const target = targets.get(hostKey(request.os, request.arch));
	if (target === undefined || !published(target, release)) {
		return Result.fail(UnsupportedHostError.make({ runtime, version, os: request.os, arch: request.arch }));
	}
	return Result.succeed({ version, target: target.name });
};

/**
 * Where a runtime release is downloaded from, and how its archive is laid out.
 *
 * @remarks
 * The four fields are what a tool installer takes beside the tool's name and
 * version:
 *
 * - `url` — the archive to download.
 * - `format` — `tar` (a gzipped tarball) or `zip`.
 * - `subdirectory` — the directory inside the extracted tree that holds the
 *   executable, `/`-separated; absent when the executable sits at the top.
 * - `binary` — the executable's file name, with `.exe` on Windows.
 *
 * | Runtime | Archive | `subdirectory` |
 * | --- | --- | --- |
 * | Node.js, POSIX | `node-v{v}-{os}-{arch}.tar.gz` | `node-v{v}-{os}-{arch}/bin` |
 * | Node.js, Windows | `node-v{v}-win-{arch}.zip` | `node-v{v}-win-{arch}` |
 * | Bun | `bun-{os}-{arch}.zip` | `bun-{os}-{arch}` |
 * | Deno | `deno-{triple}.zip` | absent |
 *
 * @public
 */
export class RuntimeDistribution extends Schema.Class<RuntimeDistribution>("RuntimeDistribution")({
	/** The archive to download. */
	url: Schema.String,
	/** The archive format: a gzipped tarball or a zip. */
	format: Schema.Literals(["tar", "zip"]),
	/** The directory inside the extracted tree that holds the executable, `/`-separated; absent when it is the top. */
	subdirectory: Schema.optionalKey(Schema.String),
	/** The executable's file name. */
	binary: Schema.String,
}) {
	/**
	 * Node.js, from `https://nodejs.org/dist`.
	 *
	 * @remarks
	 * A gzipped tarball on POSIX and a zip on Windows. Both wrap everything in a
	 * `node-v{version}-{platform}-{arch}` directory; the executable is under its
	 * `bin` on POSIX and at its top on Windows. Covers `16.0.0` onward,
	 * including the `alpha` prereleases `/dist` publishes; any other prerelease
	 * (an rc, a nightly, a V8-canary build) is refused, because those live under
	 * other roots. A prerelease has the targets of the release it precedes.
	 *
	 * @param request - the version and host
	 * @returns the distribution, or why there is none
	 */
	static nodeResult(request: DistributionRequest): Result.Result<RuntimeDistribution, DistributionError> {
		return Result.map(lookup("node", request, NODE_MINIMUM, NODE_TARGETS, nodeAlpha), ({ version, target }) => {
			const stem = `node-v${version}-${target}`;
			const base = `https://nodejs.org/dist/v${version}/${stem}`;
			return request.os === "win32"
				? RuntimeDistribution.make({ url: `${base}.zip`, format: "zip", subdirectory: stem, binary: "node.exe" })
				: RuntimeDistribution.make({
						url: `${base}.tar.gz`,
						format: "tar",
						subdirectory: `${stem}/bin`,
						binary: "node",
					});
		});
	}

	/**
	 * Bun, from the `oven-sh/bun` GitHub releases.
	 *
	 * @remarks
	 * A zip whose one top-level directory repeats the target name, with the
	 * executable inside it. Covers `1.0.0` onward: Windows from `1.1.0`, native
	 * Windows on ARM from `1.3.10`. The standard build is chosen; the
	 * `-baseline` (no AVX2), `-musl` and `-android` variants are not. Every
	 * prerelease is refused: Bun tags none from `1.0.0` on.
	 *
	 * @param request - the version and host
	 * @returns the distribution, or why there is none
	 */
	static bunResult(request: DistributionRequest): Result.Result<RuntimeDistribution, DistributionError> {
		return Result.map(lookup("bun", request, BUN_MINIMUM, BUN_TARGETS, noPrerelease), ({ version, target }) =>
			RuntimeDistribution.make({
				url: `https://github.com/oven-sh/bun/releases/download/bun-v${version}/${target}.zip`,
				format: "zip",
				subdirectory: target,
				binary: request.os === "win32" ? "bun.exe" : "bun",
			}),
		);
	}

	/**
	 * Deno, from the `denoland/deno` GitHub releases.
	 *
	 * @remarks
	 * A zip named by Rust target triple, holding the executable alone at its
	 * top, so there is no `subdirectory`. Covers `1.0.0` onward: Apple silicon
	 * from `1.6.0`, Linux on ARM from `1.40.3`, Windows on ARM from `2.6.8`.
	 * Every prerelease is refused: Deno's only ones (`1.0.0-rc1` to `rc3`) come
	 * before `1.0.0`, where the table starts.
	 *
	 * @param request - the version and host
	 * @returns the distribution, or why there is none
	 */
	static denoResult(request: DistributionRequest): Result.Result<RuntimeDistribution, DistributionError> {
		return Result.map(lookup("deno", request, DENO_MINIMUM, DENO_TARGETS, noPrerelease), ({ version, target }) =>
			RuntimeDistribution.make({
				url: `https://github.com/denoland/deno/releases/download/v${version}/deno-${target}.zip`,
				format: "zip",
				binary: request.os === "win32" ? "deno.exe" : "deno",
			}),
		);
	}

	/**
	 * The distribution of whichever runtime is named.
	 *
	 * @param runtime - `node`, `bun` or `deno`
	 * @param request - the version and host
	 * @returns the distribution, or why there is none
	 */
	static resolveResult(
		runtime: Runtime,
		request: DistributionRequest,
	): Result.Result<RuntimeDistribution, DistributionError> {
		switch (runtime) {
			case "node":
				return RuntimeDistribution.nodeResult(request);
			case "bun":
				return RuntimeDistribution.bunResult(request);
			case "deno":
				return RuntimeDistribution.denoResult(request);
		}
	}

	/**
	 * {@link RuntimeDistribution.resolveResult} as an `Effect`, in a span
	 * carrying the runtime's name.
	 */
	static readonly resolve: (
		runtime: Runtime,
		request: DistributionRequest,
	) => Effect.Effect<RuntimeDistribution, DistributionError> = Effect.fn(
		"effected.runtimes.RuntimeDistribution.resolve",
	)(function* (runtime: Runtime, request: DistributionRequest) {
		yield* Effect.annotateCurrentSpan(Attr.runtime, runtime);
		return yield* Effect.fromResult(RuntimeDistribution.resolveResult(runtime, request));
	});
}
