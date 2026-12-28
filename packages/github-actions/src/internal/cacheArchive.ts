// The cache entry's version and the archive behind it, spelled as `actions/cache` spells them.
//
// An entry is found by `(key, version)`, and the version hashes the compression method, so a sibling `actions/cache`
// step and this package see each other's entries only when both pick the same method, hash the same text and lay the
// archive out the same way. All of it follows `@actions/cache` 6.3.0 (`actions/toolkit` at 01538f29,
// `packages/cache/src/internal/`: `cacheUtils.ts` for the version, the probe and the resolution, `tar.ts` for the
// command lines).
//
// **The Windows halves are built from the upstream source, not run on a Windows runner.** Their command lines are
// pinned as text by `__test__/cacheArchive.test.ts`, which is the only proof they get. The same goes for GNU tar on
// macOS (`gtar`); BSD tar on macOS is run for real by `__test__/ActionCache.archive.int.test.ts`.
//
// Pure but for `selectTar`, which is handed its probes. `ActionCache.ts` runs the commands.
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import { sha256Hex } from "./digest.js";
import type { RunnerPlatform } from "./runner.js";

/**
 * How an archive is compressed. The spelling is hashed into the version, and upstream hashes `zstd-without-long`,
 * never `zstd`: it passes no `--long`, and neither may this.
 */
export type CacheCompression = "gzip" | "zstd-without-long";

/** The `tar` to run, and which family it is: only GNU tar takes the platform flags. */
export interface TarTool {
	readonly program: string;
	readonly family: "gnu" | "bsd";
}

/** One process: a program and its arguments. */
export interface ArchiveStep {
	readonly program: string;
	readonly args: ReadonlyArray<string>;
}

/** What both directions need to spell their steps. */
export interface ArchiveOptions {
	readonly tar: TarTool;
	readonly platform: RunnerPlatform;
	readonly compression: CacheCompression;
	/** Absolute, with `/` separators. Every entry name is relative to it. */
	readonly workspace: string;
}

/** The name of the list of entries {@link createSteps} reads, in the directory its steps run in. */
export const MANIFEST = "manifest.txt";

/** The uncompressed archive the two-process Windows path goes through, in the directory its steps run in. */
const PLAIN_TAR = "cache.tar";

/** The archive's file name, in the directory {@link createSteps}' steps run in. */
export const archiveName = (compression: CacheCompression): string =>
	compression === "gzip" ? "cache.tgz" : "cache.tzst";

/** The method upstream picks from `zstd --quiet --version`: anything printed means zstd, whatever the exit code. */
export const compressionFrom = (probed: string): CacheCompression =>
	probed.trim() === "" ? "gzip" : "zstd-without-long";

/**
 * The entry version: a digest of the LITERAL path list (unsorted and unresolved, or the restore side could not derive
 * it), the method, and a marker that keeps Windows entries apart unless the caller shares them.
 */
export const cacheVersion = (
	paths: ReadonlyArray<string>,
	options: {
		readonly compression: CacheCompression;
		readonly platform: RunnerPlatform;
		readonly crossOsArchive: boolean;
	},
): string =>
	sha256Hex(
		[
			...paths,
			options.compression,
			...(options.platform === "win32" && !options.crossOsArchive ? ["windows-only"] : []),
			"1.0",
		].join("|"),
	);

/**
 * One manifest line for `relative`, a path from the workspace with `/` separators, empty for the workspace itself.
 *
 * @remarks
 * A backslash left in `relative` is part of a POSIX name. GNU tar decodes backslash escapes in a `--files-from` list
 * by default, so it is doubled for that `family`; BSD tar reads the line as written.
 */
export const manifestEntry = (relative: string, family: TarTool["family"]): string => {
	if (relative === "") {
		return ".";
	}
	const written = family === "gnu" ? relative.replaceAll("\\", "\\\\") : relative;
	// Both tars read such a line as an option: GNU any that starts with `-` after leading whitespace (`handle_option`
	// in its `names.c`), BSD a bare `-C`. `./` names the same file, and extracts to the same place.
	return /^\s*-/u.test(written) ? `./${written}` : written;
};

/** Windows with BSD tar, which cannot run a compression program with arguments: tar and zstd run one after the other. */
const inTwoProcesses = ({ tar, platform, compression }: ArchiveOptions): boolean =>
	platform === "win32" && tar.family === "bsd" && compression !== "gzip";

/** The flags only GNU tar takes, and only off Linux. */
const platformFlags = ({ tar, platform }: ArchiveOptions): ReadonlyArray<string> =>
	tar.family !== "gnu" || platform === "linux"
		? []
		: [platform === "win32" ? "--force-local" : "--delay-directory-restore"];

const compressor = (
	{ platform, compression }: ArchiveOptions,
	posix: string,
	windows: string,
): ReadonlyArray<string> =>
	compression === "gzip" ? ["-z"] : ["--use-compress-program", platform === "win32" ? windows : posix];

/** Pack {@link MANIFEST}'s entries into {@link archiveName}, both in the directory the steps run in. */
export const createSteps = (options: ArchiveOptions): ReadonlyArray<ArchiveStep> => {
	const archive = archiveName(options.compression);
	const split = inTwoProcesses(options);
	const target = split ? PLAIN_TAR : archive;
	const pack: ArchiveStep = {
		program: options.tar.program,
		args: [
			...["--posix", "-cf", target, "--exclude", target, "-P", "-C", options.workspace, "--files-from", MANIFEST],
			...platformFlags(options),
			...(split ? [] : compressor(options, "zstdmt", "zstd -T0")),
		],
	};
	return split ? [pack, { program: "zstd", args: ["-T0", "--force", "-o", archive, PLAIN_TAR] }] : [pack];
};

/** Unpack `archive`, an absolute path with `/` separators, into the workspace. */
export const extractSteps = (options: ArchiveOptions, archive: string): ReadonlyArray<ArchiveStep> => {
	const split = inTwoProcesses(options);
	const unpack: ArchiveStep = {
		program: options.tar.program,
		args: [
			...["-xf", split ? PLAIN_TAR : archive, "-P", "-C", options.workspace],
			...platformFlags(options),
			...(split ? [] : compressor(options, "unzstd", "zstd -d")),
		],
	};
	return split ? [{ program: "zstd", args: ["-d", "--force", "-o", PLAIN_TAR, archive] }, unpack] : [unpack];
};

/**
 * Upstream's choice of `tar`: GNU wherever there is one, because GNU and BSD tar disagree about directory permissions.
 *
 * @remarks
 * `output` answers what a program printed, and `none` when it could not be started; `variable` reads one Windows
 * environment variable whatever its casing.
 */
export const selectTar = (
	platform: RunnerPlatform,
	host: {
		readonly output: (program: string, args: ReadonlyArray<string>) => Effect.Effect<Option.Option<string>>;
		readonly exists: (file: string) => Effect.Effect<boolean>;
		readonly variable: (name: string) => Effect.Effect<Option.Option<string>>;
	},
): Effect.Effect<TarTool> =>
	Effect.gen(function* () {
		if (platform === "darwin") {
			return Option.isSome(yield* host.output("gtar", ["--version"]))
				? { program: "gtar", family: "gnu" }
				: { program: "tar", family: "bsd" };
		}
		if (platform === "win32") {
			/** `file` under the directory `name` holds, when both exist. */
			const under = (name: string, file: string) =>
				Effect.flatMap(host.variable(name), (directory) => {
					const candidate = Option.map(directory, (root) => `${root}\\${file}`);
					return Option.isSome(candidate)
						? Effect.map(host.exists(candidate.value), (found) => (found ? candidate : Option.none()))
						: Effect.succeedNone;
				});
			const git = yield* under("PROGRAMFILES", "Git\\usr\\bin\\tar.exe");
			if (Option.isSome(git)) {
				return { program: git.value, family: "gnu" };
			}
			const printed = Option.getOrElse(yield* host.output("tar", ["--version"]), () => "");
			if (!printed.toLowerCase().includes("gnu tar")) {
				const system = yield* under("SYSTEMDRIVE", "Windows\\System32\\tar.exe");
				if (Option.isSome(system)) {
					return { program: system.value, family: "bsd" };
				}
			}
		}
		return { program: "tar", family: "gnu" };
	});

/**
 * The kit's own bridge, absent upstream: the one version `ActionCache` filed every entry under before it followed
 * `actions/cache` (always gzip, no Windows marker). Only a restore asks for it, and only after a miss.
 *
 * @remarks
 * Safe to delete, with {@link bridgeStep} and `bridgeLookup` in `ActionCache.ts`, for the price of one miss per entry
 * that no save has replaced yet. A bridged hit is never `exact`, so a caller that saves on such a hit replaces it.
 */
export const bridgeVersion = (paths: ReadonlyArray<string>): string =>
	cacheVersion(paths, { compression: "gzip", platform: "linux", crossOsArchive: true });

/**
 * How {@link bridgeVersion}'s archives, whose entries are absolute, were extracted: the `tar` on `PATH`, and on
 * Windows `-k`, which skips a file another process holds open and exits 1 to say so. `-C` moves no absolute entry; it
 * is there because a runner with no zstd files its workspace-relative archives under the same version.
 */
export const bridgeStep = (platform: RunnerPlatform, workspace: string, archive: string): ArchiveStep => ({
	program: "tar",
	args: [platform === "win32" ? "xzPkf" : "xzPf", archive, "-C", workspace],
});
