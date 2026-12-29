// Where a runtime release is downloaded from: the tables and the pure lookups behind `@effected/runtimes/distribution`.

import * as SemVer from "@effected/semver/SemVer";
import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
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
 * `SemVer.SemVer`. A {@link RuntimeHost} spreads into the other two fields.
 *
 * @public
 */
export interface DistributionRequest {
	/** The release to download, such as `24.11.0`. */
	readonly version: string | SemVer.SemVer;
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
 * or went at another version (Deno on Linux ARM before `1.40.3`; Node.js on
 * 32-bit ARM Linux ends with `23.x`, and Node.js's macOS x64 tarball with
 * `26.x`). An arm64 Windows or macOS host is refused only when the x64 build
 * it would run under emulation is missing too: before a native build exists
 * (Windows on ARM: Node.js before `19.9.0`, Bun before `1.3.10`, Deno before
 * `2.6.8`; Apple silicon: Deno before `1.6.0`) the answer is the x64 build,
 * marked `emulated` (see {@link RuntimeDistribution}).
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
export type DistributionError = SemVer.InvalidVersionError | UnsupportedVersionError | UnsupportedHostError;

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

const at = (version: Version): SemVer.SemVer => SemVer.make(version[0], version[1], version[2]);

/** The release a version belongs to: a prerelease of `27.0.0` carries what the `27.0.0` line publishes. */
const releaseOf = (version: SemVer.SemVer): SemVer.SemVer => SemVer.make(version.major, version.minor, version.patch);

const within = (span: Span, release: SemVer.SemVer): boolean =>
	(span.from === undefined || release.gte(at(span.from))) && (span.before === undefined || release.lt(at(span.before)));

const published = (target: Target, release: SemVer.SemVer): boolean =>
	target.spans === undefined || target.spans.some((span) => within(span, release));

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

// Every release from 16.0.0 on, the `alpha` prereleases included, lists its archives in one `SHASUMS256.txt` beside
// them: `<sha256>  <file name>`, one line per file.
const NODE_CHECKSUMS: Span = {};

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

// Every release from 1.0.0 on carries a `SHASUMS256.txt` asset, `<sha256>  <asset name>` per line; 0.x releases do not.
const BUN_CHECKSUMS: Span = {};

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

// From 2.0.1 on, each zip has a `.zip.sha256sum` asset beside it: `<sha256>  <zip name>` from a POSIX runner, and
// PowerShell's `Get-FileHash | Format-List` block (`Hash : <SHA256>`, uppercase, and a `Path` ending in the zip's
// name) from a Windows one. 2.0.0's `deno-<triple>.sha256sum` assets hash the executable, not the zip, and 1.x
// publishes none.
const DENO_CHECKSUMS: Span = { from: [2, 0, 1] };

/** nodejs.org/dist carries a major's `alpha` builds and no other prerelease. */
const nodeAlpha = (prerelease: ReadonlyArray<string | number>): boolean => prerelease[0] === "alpha";

/** Bun and Deno publish no prerelease release at or above their table's floor. */
const noPrerelease = (): boolean => false;

// The host an arm64 Windows or macOS host runs under emulation when a runtime publishes no native build for it at
// that version: Windows 11 on ARM runs x64 programs (Prism) and macOS on Apple silicon runs them (Rosetta 2). Linux
// on ARM has no such layer, so it has no row. The same rule for every runtime, so the tables answer alike.
const EMULATED_BY: ReadonlyMap<string, RuntimeArch> = new Map([
	[hostKey("win32", "arm64"), "x64"],
	[hostKey("darwin", "arm64"), "x64"],
]);

/** What a lookup found: the release, the target's name, and whether it is a build the host runs under emulation. */
interface Found {
	readonly version: string;
	readonly release: SemVer.SemVer;
	readonly target: string;
	readonly emulated: boolean;
}

/**
 * Parse the version, check the table's floor, and find the host's target, or fail with why not.
 */
const lookup = (
	runtime: Runtime,
	request: DistributionRequest,
	minimum: Version,
	targets: ReadonlyMap<string, Target>,
	acceptsPrerelease: (prerelease: ReadonlyArray<string | number>) => boolean,
): Result.Result<Found, DistributionError> => {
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
	if (target !== undefined && published(target, release)) {
		return Result.succeed({ version, release, target: target.name, emulated: false });
	}
	const emulatedArch = EMULATED_BY.get(hostKey(request.os, request.arch));
	const emulated = emulatedArch === undefined ? undefined : targets.get(hostKey(request.os, emulatedArch));
	if (emulated !== undefined && published(emulated, release)) {
		return Result.succeed({ version, release, target: emulated.name, emulated: true });
	}
	return Result.fail(UnsupportedHostError.make({ runtime, version, os: request.os, arch: request.arch }));
};

/** The `emulated` key of an answer: present, and `true`, only on a build the host runs under emulation. */
const emulation = (emulated: boolean): { readonly emulated?: true } => (emulated ? { emulated: true } : {});

/**
 * Where the publisher's SHA-256 checksum for one archive is published.
 *
 * @remarks
 * `url` is a checksum file, and `name` is the archive's file name, the entry
 * inside that file which holds its digest. A file lists one entry per line as
 * `<sha256>  <name>`, as `sha256sum` writes it; Node.js and Bun publish one
 * such file per release, listing every archive, and Deno one per archive.
 * Deno's Windows archives are the exception in form: their file is
 * PowerShell's `Get-FileHash | Format-List` output, whose `Path` ends in
 * `name`. `RuntimeChecksum.sha256` from `@effected/runtimes/checksum` fetches
 * and reads either form.
 *
 * @public
 */
export class RuntimeChecksumSource extends Schema.Class<RuntimeChecksumSource>("RuntimeChecksumSource")({
	/** The checksum file to download. */
	url: Schema.String,
	/** The archive's file name: the entry inside the file that holds its digest. */
	name: Schema.String,
}) {}

/** The checksum source, when the publisher ships one for this release. */
const checksumOf = (
	span: Span,
	release: SemVer.SemVer,
	url: string,
	name: string,
): { readonly checksum?: RuntimeChecksumSource } =>
	within(span, release) ? { checksum: RuntimeChecksumSource.make({ url, name }) } : {};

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
 * - `checksum` — where the publisher's SHA-256 checksum for the archive is
 *   published, as a {@link RuntimeChecksumSource}; absent when the publisher
 *   ships none for this release (Deno before `2.0.1`). This is a location,
 *   not a digest: the module does no IO, so fetching it is
 *   `RuntimeChecksum.sha256` from `@effected/runtimes/checksum`.
 * - `emulated` — `true` when the archive is the x64 build for an arm64
 *   Windows or macOS host, because the runtime publishes no native arm64
 *   build at that version; absent on every native answer, never `false`.
 *
 * **Emulation.** Windows 11 on ARM runs x64 programs under emulation, and
 * macOS on Apple silicon runs them under Rosetta 2, so for those two hosts a
 * release with no native arm64 build answers its x64 build, with
 * `emulated: true`, instead of failing: Windows on ARM before Node.js `19.9.0`, Bun
 * `1.3.10` and Deno `2.6.8`, and Apple silicon before Deno `1.6.0`. The rule
 * is the same for every runtime. At and above those versions the native
 * build is the answer and has no `emulated` key. The x64 build runs slower
 * than a native one, Windows 10 on ARM cannot run it, and a Mac needs Rosetta
 * installed; a caller that must not run emulated checks `emulated` and
 * refuses. Linux on ARM has no emulation layer, so a missing native build
 * there is still {@link UnsupportedHostError}, as is a host whose x64 build
 * is missing too (Bun on Windows before `1.1.0`).
 *
 * | Runtime | Archive | `subdirectory` |
 * | --- | --- | --- |
 * | Node.js, POSIX | `node-v{v}-{os}-{arch}.tar.gz` | `node-v{v}-{os}-{arch}/bin` |
 * | Node.js, Windows | `node-v{v}-win-{arch}.zip` | `node-v{v}-win-{arch}` |
 * | Bun | `bun-{os}-{arch}.zip` | `bun-{os}-{arch}` |
 * | Deno | `deno-{triple}.zip` | absent |
 *
 * | Runtime | `checksum` |
 * | --- | --- |
 * | Node.js | `https://nodejs.org/dist/v{v}/SHASUMS256.txt`, every covered release |
 * | Bun | the release's `SHASUMS256.txt` asset, every covered release |
 * | Deno | `{url}.sha256sum`, from `2.0.1`; absent before |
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
	/** Where the publisher's SHA-256 checksum for the archive is published; absent when it ships none. */
	checksum: Schema.optionalKey(RuntimeChecksumSource),
	/**
	 * `true` when the archive is the x64 build an arm64 Windows or macOS host runs under emulation, because no native
	 * build is published at that version; absent on a native answer, never `false`.
	 */
	emulated: Schema.optionalKey(Schema.Literal(true)),
}) {
	/**
	 * Node.js, from `https://nodejs.org/dist`.
	 *
	 * @remarks
	 * A gzipped tarball on POSIX and a zip on Windows. Both wrap everything in a
	 * `node-v{version}-{platform}-{arch}` directory; the executable is under its
	 * `bin` on POSIX and at its top on Windows. Windows on ARM before `19.9.0`
	 * (and every 18.x, which never gained the build) answers `win-x64` with
	 * `emulated: true`. Covers `16.0.0` onward,
	 * including the `alpha` prereleases `/dist` publishes; any other prerelease
	 * (an rc, a nightly, a V8-canary build) is refused, because those live under
	 * other roots. A prerelease has the targets of the release it precedes.
	 * `checksum` names the release's `SHASUMS256.txt`, which every covered
	 * release publishes.
	 *
	 * @param request - the version and host
	 * @returns the distribution, or why there is none
	 */
	static nodeResult(request: DistributionRequest): Result.Result<RuntimeDistribution, DistributionError> {
		return Result.map(
			lookup("node", request, NODE_MINIMUM, NODE_TARGETS, nodeAlpha),
			({ version, release, target, emulated }) => {
				const stem = `node-v${version}-${target}`;
				const root = `https://nodejs.org/dist/v${version}`;
				const file = request.os === "win32" ? `${stem}.zip` : `${stem}.tar.gz`;
				const checksum = checksumOf(NODE_CHECKSUMS, release, `${root}/SHASUMS256.txt`, file);
				return request.os === "win32"
					? RuntimeDistribution.make({
							url: `${root}/${file}`,
							format: "zip",
							subdirectory: stem,
							binary: "node.exe",
							...checksum,
							...emulation(emulated),
						})
					: RuntimeDistribution.make({
							url: `${root}/${file}`,
							format: "tar",
							subdirectory: `${stem}/bin`,
							binary: "node",
							...checksum,
							...emulation(emulated),
						});
			},
		);
	}

	/**
	 * Bun, from the `oven-sh/bun` GitHub releases.
	 *
	 * @remarks
	 * A zip whose one top-level directory repeats the target name, with the
	 * executable inside it. Covers `1.0.0` onward: Windows from `1.1.0`, native
	 * Windows on ARM from `1.3.10`. Windows on ARM from `1.1.0` to `1.3.9`
	 * answers `bun-windows-x64` with `emulated: true`; from `1.3.10` it answers
	 * `bun-windows-aarch64` with no `emulated` key. The standard build is chosen; the
	 * `-baseline` (no AVX2), `-musl` and `-android` variants are not. Every
	 * prerelease is refused: Bun tags none from `1.0.0` on. `checksum` names
	 * the release's `SHASUMS256.txt` asset, which every covered release
	 * publishes.
	 *
	 * @param request - the version and host
	 * @returns the distribution, or why there is none
	 */
	static bunResult(request: DistributionRequest): Result.Result<RuntimeDistribution, DistributionError> {
		return Result.map(
			lookup("bun", request, BUN_MINIMUM, BUN_TARGETS, noPrerelease),
			({ version, release, target, emulated }) => {
				const root = `https://github.com/oven-sh/bun/releases/download/bun-v${version}`;
				return RuntimeDistribution.make({
					url: `${root}/${target}.zip`,
					format: "zip",
					subdirectory: target,
					binary: request.os === "win32" ? "bun.exe" : "bun",
					...checksumOf(BUN_CHECKSUMS, release, `${root}/SHASUMS256.txt`, `${target}.zip`),
					...emulation(emulated),
				});
			},
		);
	}

	/**
	 * Deno, from the `denoland/deno` GitHub releases.
	 *
	 * @remarks
	 * A zip named by Rust target triple, holding the executable alone at its
	 * top, so there is no `subdirectory`. Covers `1.0.0` onward: Apple silicon
	 * from `1.6.0`, Linux on ARM from `1.40.3`, Windows on ARM from `2.6.8`.
	 * Before those, Apple silicon and Windows on ARM answer the x64 build with
	 * `emulated: true`; Linux on ARM fails with {@link UnsupportedHostError}.
	 * Every prerelease is refused: Deno's only ones (`1.0.0-rc1` to `rc3`) come
	 * before `1.0.0`, where the table starts. `checksum` names the zip's own
	 * `.sha256sum` asset from `2.0.1` and is absent before: 1.x publishes none,
	 * and 2.0.0's hash the executable rather than the zip.
	 *
	 * @param request - the version and host
	 * @returns the distribution, or why there is none
	 */
	static denoResult(request: DistributionRequest): Result.Result<RuntimeDistribution, DistributionError> {
		return Result.map(
			lookup("deno", request, DENO_MINIMUM, DENO_TARGETS, noPrerelease),
			({ version, release, target, emulated }) => {
				const file = `deno-${target}.zip`;
				const url = `https://github.com/denoland/deno/releases/download/v${version}/${file}`;
				return RuntimeDistribution.make({
					url,
					format: "zip",
					binary: request.os === "win32" ? "deno.exe" : "deno",
					...checksumOf(DENO_CHECKSUMS, release, `${url}.sha256sum`, file),
					...emulation(emulated),
				});
			},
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
	}, SpanSeal.seal);
}
