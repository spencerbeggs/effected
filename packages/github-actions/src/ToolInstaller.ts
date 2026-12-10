import { HttpRedaction } from "@effected/crypto";
import type { Duration, PlatformError } from "effect";
import { Context, Effect, FileSystem, Layer, Option, Path, Schedule, Schema, Stream } from "effect";
import { HttpClient } from "effect/http";
import type { ChildProcess } from "effect/process";
import { ChildProcessSpawner } from "effect/process";
import { ActionEnvironment } from "./ActionEnvironment.js";
import { tarExtractCommand, unzipCommand } from "./internal/archiveCommands.js";
import { digestFileHex } from "./internal/digest.js";
import { isErrno, typeAt } from "./internal/fsProbe.js";
import { isWindowsRunner, runnerArch, toolCacheRoot } from "./internal/runner.js";
import { quotedSubject, safeLine, token } from "./internal/showLine.js";
import { spawnOnce } from "./internal/spawn.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";

/**
 * Raised when a tool cannot be downloaded, extracted or cached.
 *
 * @remarks
 * Its reasons must stay a subset of `PackageManagerInstallerError`'s:
 * `PackageManagerInstaller` maps every `ToolInstallerError` onto its own
 * error reason for reason, so a reason added here that is missing there
 * stops that mapping compiling.
 *
 * @public
 */
export class ToolInstallerError extends Schema.TaggedError<ToolInstallerError>()("ToolInstallerError", {
	/**
	 * `downloadFailed` — the archive could not be fetched. `extractFailed` — the
	 * extraction tool refused the archive or is not installed. `cacheFailed` —
	 * the tool could not be written into the runner's tool cache, or (from
	 * `remove`) its entry could not be moved out of it.
	 * `integrityMismatch` — a `sha256` was given and the download hashed to
	 * something else, carrying both `expected` and `actual`; nothing was
	 * cached. `integrityUnverifiable` — the download could not be checked: the
	 * given `sha256` is not 64 hex digits (refused before any request,
	 * `expected` holding the value as given), or the downloaded file could not
	 * be read back to hash it (`expected` set, no `actual`); nothing was
	 * cached.
	 * `layoutUnexpected` — `provisionArchive`'s archive does not hold the
	 * binary where `subdirectory` says (including a binary that links out of
	 * the entry), its wrapper directory is a symlink, or `subdirectory` is not
	 * a relative path inside the archive; nothing was cached. It carries the
	 * `binary` and `subdirectory` that were looked for.
	 */
	reason: Schema.Literals([
		"downloadFailed",
		"extractFailed",
		"cacheFailed",
		"integrityMismatch",
		"integrityUnverifiable",
		"layoutUnexpected",
	]),
	/** The HTTP status, when there was one. Drives the retry decision. */
	status: Schema.optionalKey(Schema.Number),
	/**
	 * The SHA-256 the caller asked for, on `integrityMismatch` and `integrityUnverifiable`: lowercased, or as given
	 * when it is not 64 hex digits.
	 */
	expected: Schema.optionalKey(Schema.String),
	/** The SHA-256 the download actually hashed to, on an `integrityMismatch`. */
	actual: Schema.optionalKey(Schema.String),
	/**
	 * What was being worked on — a url (with userinfo and credential query values redacted), an archive path, or a tool
	 * name.
	 *
	 * @remarks
	 * A failure from `provisionFile` or `provisionArchive` never names a temporary path: a download, integrity,
	 * extraction or layout failure names the redacted url, and a `cacheFailed` names the tool. An `extractFailed` from a
	 * direct `extractTar` or `extractZip` call names the archive path the caller passed (or the `destination` it gave
	 * that could not be created), which is the caller's own value.
	 */
	subject: Schema.String,
	/**
	 * On a `layoutUnexpected` from `provisionArchive`, the caller's `binary`:
	 * the executable that was looked for.
	 */
	binary: Schema.optionalKey(Schema.String),
	/**
	 * On a `layoutUnexpected` from `provisionArchive`, the caller's
	 * `subdirectory` as given, when it gave one: where the binary was looked
	 * for. Absent for a flat archive, whose binary is looked for at the top.
	 */
	subdirectory: Schema.optionalKey(Schema.String),
	/** The extraction tool's own complaint, which is the only useful part of a tar failure. */
	stderr: Schema.optionalKey(Schema.String),
	/** The underlying failure, preserved structurally. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	override get message(): string {
		switch (this.reason) {
			case "downloadFailed":
				return `Could not download ${this.subject}${this.status === undefined ? "" : ` (HTTP ${this.status})`}`;
			case "extractFailed":
				return `Could not extract ${this.subject}${this.stderr === undefined ? "" : `: ${this.stderr}`}`;
			case "integrityMismatch":
				return `SHA-256 mismatch for ${this.subject}: expected ${this.expected}, got ${this.actual}`;
			case "integrityUnverifiable":
				return `Could not verify the SHA-256 of ${this.subject}${this.expected === undefined ? "" : ` against ${this.expected}`}`;
			case "layoutUnexpected":
				return `${this.subject} does not hold the tool's binary where the subdirectory option says${lookedFor(this)}`;
			default:
				return `Could not update the tool cache for ${this.subject}`;
		}
	}

	/**
	 * Whether retrying could plausibly help.
	 *
	 * @remarks
	 * A derived getter rather than a field, so it cannot be set inconsistently
	 * with the status it is derived from. `408`, `429` and any `5xx` are the
	 * server saying "later"; a `404` is it saying "never", and retrying that
	 * three times just makes a broken url take longer to fail.
	 */
	get retryable(): boolean {
		if (this.reason !== "downloadFailed") {
			return false;
		}
		if (this.status === undefined) {
			// No status means the request never completed — a transport fault, which
			// is the most retryable thing there is.
			return true;
		}
		return this.status >= 500 || this.status === 408 || this.status === 429;
	}
}

/** A `layoutUnexpected`'s `binary` and `subdirectory`, as its message names them: empty when it carries neither. */
const lookedFor = (error: { readonly binary?: string; readonly subdirectory?: string }): string =>
	error.binary === undefined && error.subdirectory === undefined
		? ""
		: ` (${[
				...(error.binary === undefined ? [] : [`binary ${error.binary}`]),
				...(error.subdirectory === undefined ? [] : [`subdirectory ${error.subdirectory}`]),
			].join(", ")})`;

/**
 * Where extraction should put its output.
 *
 * @public
 */
export interface ExtractOptions {
	/**
	 * The destination. When omitted, a fresh `effected-extract-*` directory
	 * under `RUNNER_TEMP`, or under the OS temp directory off a runner. It is
	 * the caller's, and nothing removes it.
	 */
	readonly destination?: string | undefined;
	/**
	 * Flags for `tar`. Defaults to `["xzf"]`, i.e. a gzipped tarball.
	 *
	 * @remarks
	 * The argv is assembled as `[...flags, archive, "-C", destination]` — the
	 * archive path is appended directly AFTER the flags, so the LAST flag must
	 * be the one that consumes the archive operand. `["xzf"]` works because `f`
	 * is last inside the cluster; a custom set like `["xz", "--strip=1", "-f"]`
	 * must end the same way, deliberately rather than by ordering luck.
	 */
	readonly flags?: ReadonlyArray<string> | undefined;
}

/**
 * How a {@link ToolInstallerShape.download} should behave.
 *
 * @public
 */
export interface ToolDownloadOptions {
	/**
	 * The overall time budget for ONE download attempt (request plus streaming
	 * the body to disk). Defaults to five minutes.
	 *
	 * @remarks
	 * The default is deliberately generous: toolchain archives run to hundreds
	 * of megabytes, and a healthy runner connection moves tens of megabytes a
	 * second — even a 500 MB archive on a degraded 2 MB/s link fits in five
	 * minutes. What the budget exists for is the connection that stops moving
	 * entirely: without it, a dead connection is a silent CI hang until the job
	 * timeout; with it, the attempt fails typed as `downloadFailed` with no
	 * status — which `retryable` classifies as a transport fault — and the
	 * download's own retry policy tries again.
	 */
	readonly timeout?: Duration.Input | undefined;
	/**
	 * The download's expected SHA-256, as 64 hex digits in either case.
	 *
	 * @remarks
	 * Checked once the body is on disk, by streaming the file back through the
	 * hash rather than buffering it, so a runtime archive of hundreds of
	 * megabytes costs no memory. A mismatch removes the downloaded file and
	 * fails `integrityMismatch` carrying `expected` and `actual`; a value that is
	 * not 64 hex digits fails `integrityUnverifiable` before any request is
	 * made, as does a downloaded file that cannot be read back to hash it. A
	 * mismatch is not retried: the server answered, and the bytes are wrong.
	 * Hex is the spelling runtime and tool vendors publish (`SHASUMS256.txt`,
	 * a release's `.sha256` asset).
	 */
	readonly sha256?: string | undefined;
}

/**
 * What {@link ToolInstallerShape.provisionFile} should provision.
 *
 * @public
 */
export interface ProvisionFileOptions {
	/** The tool-cache name the binary is provisioned under, e.g. `"biome"`. */
	readonly tool: string;
	/** The exact version — a tool-cache path segment, so spell it canonically. */
	readonly version: string;
	/** The url the binary downloads from on a cache miss. */
	readonly url: string;
	/**
	 * The cached file's name — what the tool is invoked as once its directory
	 * is on the `PATH` (e.g. `"biome"`, or `"biome.exe"` on Windows).
	 */
	readonly binary: string;
	/**
	 * The binary's expected SHA-256 as hex, verified before anything is
	 * cached; see {@link ToolDownloadOptions.sha256}. A cache hit is answered
	 * without re-hashing.
	 */
	readonly sha256?: string | undefined;
	/**
	 * Install over the entry even when it is a hit; see
	 * {@link ProvisionArchiveOptions.reinstall}.
	 */
	readonly reinstall?: boolean | undefined;
}

/**
 * What {@link ToolInstallerShape.provisionArchive} should provision.
 *
 * @remarks
 * `url`, `format`, `subdirectory` and `binary` are the fields a runtime
 * distribution descriptor answers, so a descriptor's result spreads straight
 * in beside `tool` and `version`.
 *
 * @public
 */
export interface ProvisionArchiveOptions {
	/** The tool-cache name the tool is provisioned under, e.g. `"node"`. */
	readonly tool: string;
	/** The exact version — a tool-cache path segment, so spell it canonically. */
	readonly version: string;
	/** The url the archive downloads from on a cache miss. */
	readonly url: string;
	/**
	 * The archive's format. `"tar"` is a gzipped tarball (`.tar.gz`, `.tgz`),
	 * extracted with `tar xzf`; `"zip"` is extracted as
	 * {@link ToolInstallerShape.extractZip} extracts one.
	 */
	readonly format: "tar" | "zip";
	/**
	 * The executable's file name inside the binary directory: what the tool
	 * is invoked as once `binDir` is on the `PATH` (e.g. `"node"`, or
	 * `"node.exe"` on Windows).
	 */
	readonly binary: string;
	/**
	 * Where the binary directory sits inside the extracted archive, as a
	 * relative `/`-separated path. Absent means the archive is flat: the
	 * binary is at its top level, and the whole tree is the cached entry.
	 *
	 * @remarks
	 * **The first segment is the archive's wrapper directory, and the wrapper's
	 * contents are what gets cached.** Node's tarball gives
	 * `node-v22.11.0-linux-x64/bin`: the cached entry is the contents of
	 * `node-v22.11.0-linux-x64`, and `binDir` is the entry's `bin`. Bun's zip
	 * gives `bun-linux-x64`: the entry is that directory's contents and
	 * `binDir` is the entry itself. Deno's zip is flat, so `subdirectory` is
	 * absent.
	 *
	 * Stripping the wrapper is what gives the entry the canonical
	 * `<tool>/<version>/<arch>` layout every other tool-cache writer uses (the
	 * runner image's preinstalled Node has `bin/node` directly under its arch
	 * directory). A hit and a miss then resolve `binDir` identically, and a
	 * `setup-*` action's entry is recognised as a hit rather than reinstalled
	 * over.
	 *
	 * A leading `./`, a trailing `/` and empty segments are ignored, and `\`
	 * separates like `/`. An absolute path or a `..` segment fails
	 * `layoutUnexpected` before anything is downloaded.
	 */
	readonly subdirectory?: string | undefined;
	/**
	 * The archive's expected SHA-256 as hex, verified before it is extracted
	 * or cached; see {@link ToolDownloadOptions.sha256}. A cache hit is
	 * answered without re-hashing.
	 */
	readonly sha256?: string | undefined;
	/**
	 * Install over the entry even when it is a hit. Defaults to `false`.
	 *
	 * @remarks
	 * For a caller whose own check of a hit failed, such as a binary whose
	 * `--version` names another version: call again with `reinstall: true`.
	 * The hit check is skipped and the install path runs as for a miss, so the
	 * entry is replaced through the same stage-then-swap and the cache never
	 * holds a partial tool. The entry stays where it is until the new one is
	 * staged and checked, so a failed reinstall leaves the old entry in place.
	 * To evict an entry without installing anything, use
	 * {@link ToolInstallerShape.remove}.
	 */
	readonly reinstall?: boolean | undefined;
}

/**
 * Where {@link ToolInstallerShape.provisionFile} or
 * {@link ToolInstallerShape.provisionArchive} put a tool.
 *
 * @remarks
 * The same `directory`/`binDir` shape as `PackageManagerInstaller`'s
 * `CachedPackageManager`, so a consumer publishes either the same way. For a
 * single binary the two coincide: the cached directory contains exactly the
 * executable, so it IS the directory to hand to `ActionOutputs.addPath`. For
 * an archive, `binDir` is the cached directory or the directory inside it
 * that `subdirectory` names (Node's `bin`).
 *
 * @public
 */
export interface ProvisionedFile {
	/** The cached entry: `<tool-cache>/<tool>/<version>/<arch>`. */
	readonly directory: string;
	/** The directory to `addPath`: the one holding the executable. */
	readonly binDir: string;
}

/**
 * One tool-cache entry seeded into a {@link ToolInstaller.makeTest} double.
 *
 * @public
 */
export interface ToolInstallerTestEntry {
	/** The tool-cache name, as passed to `find` or a `provision*` call. */
	readonly tool: string;
	/** The version, as passed to `find` or a `provision*` call. */
	readonly version: string;
	/**
	 * The files the entry holds, as `/`-separated paths relative to it (e.g.
	 * `"bin/node"`): a list of paths, or each path mapped to its contents.
	 * Absent or empty is an entry that holds none: the foreign or partial hit
	 * a `provision*` call must reinstall over.
	 *
	 * @remarks
	 * {@link ToolInstaller.makeTest} reads only the paths, either way. The
	 * contents are for {@link ToolInstaller.layerTestOnDisk}, which writes
	 * each file with them (a listed path as an empty file), so a seeded binary
	 * runs as written.
	 */
	readonly files?: ReadonlyArray<string> | Readonly<Record<string, string>> | undefined;
	/**
	 * Where the entry is, overriding the path the double's `root` and `arch`
	 * imply: for a test that made the entry's directory itself.
	 *
	 * @remarks
	 * `cachePath`, `find` and the `provision*` answers all name this directory
	 * for the entry's tool and version, so the double never points one call at
	 * the made directory and another somewhere else. Other tools and versions
	 * keep the implied path.
	 */
	readonly directory?: string | undefined;
}

/**
 * The seeded tool cache of a {@link ToolInstaller.makeTest} double.
 *
 * @public
 */
export interface ToolInstallerTestOptions {
	/**
	 * The entries the double's tool cache holds. Giving this, even empty,
	 * turns on the double's cache model; see {@link ToolInstaller.makeTest}.
	 */
	readonly cached?: ReadonlyArray<ToolInstallerTestEntry> | undefined;
	/**
	 * The `arch` segment of the double's `cachePath`, in Node's `process.arch`
	 * spelling (`x64`, `arm64`).
	 *
	 * @remarks
	 * Defaults to the host's `process.arch`. The live layer reads `RUNNER_ARCH`
	 * instead (mapped to Node's spelling, `X64` to `x64`), so a test that seeds
	 * a path for a runner of another architecture passes the arch it means.
	 */
	readonly arch?: string | undefined;
	/**
	 * The tool-cache root of the double's `cachePath`.
	 *
	 * @remarks
	 * Defaults to the ambient `RUNNER_TOOL_CACHE`, else
	 * `/tmp/runner-tool-cache`: the root the live layer resolves, read from the
	 * process because a double has no `ActionEnvironment` to ask.
	 *
	 * `arch` and `root` move where the double says every entry is. To have it
	 * answer a directory a test already made for one entry, give that entry a
	 * {@link ToolInstallerTestEntry.directory}.
	 */
	readonly root?: string | undefined;
}

/**
 * The members of the {@link ToolInstaller} service: find, download, extract and
 * cache tools in the runner's tool cache, each failing with
 * {@link ToolInstallerError}.
 *
 * @public
 */
export interface ToolInstallerShape {
	/**
	 * A cached tool, if this runner already has it.
	 *
	 * @remarks
	 * Absent is not an error, and neither is an unreadable cache: both mean
	 * "install it", which is the only thing a caller can do about either.
	 *
	 * **There is no `.complete` marker.** A directory at
	 * `<root>/<tool>/<version>/<arch>` (or a link resolving to one) is a hit,
	 * whatever it holds, where `@actions/tool-cache` also wants a
	 * `<arch>.complete` file beside it. `provisionFile` and `provisionArchive`
	 * add one check on top: their hit must also hold `binDir/binary` as a
	 * regular file that resolves inside the entry, and an entry without it is
	 * reinstalled over.
	 *
	 * **The tool cache is SHARED.** The hosted runner image pre-populates it and
	 * every `setup-*` action writes into it — this package is a co-writer, not
	 * the owner. A hit guarantees only the `<root>/<tool>/<version>/<arch>`
	 * location contract ({@link ToolInstaller.cachePath}); the directory's
	 * *interior* layout is whatever its writer produced, which is not
	 * necessarily what this consumer's own `cacheDir` would have written.
	 * Validate the layout of a foreign hit before relying on it — an
	 * assumption from your own install path (an archive-wrapper subdirectory,
	 * say) may not hold for a foreign entry.
	 */
	readonly find: (tool: string, version: string) => Effect.Effect<Option.Option<string>>;
	/**
	 * Where this installer's `cacheDir` / `cacheFile` will land `tool@version`:
	 * the final `<root>/<tool>/<version>/<arch>`, over the root this layer
	 * resolved at construction.
	 *
	 * @remarks
	 * Pure — no IO, nothing is created — and exposed so a caller that must
	 * write the final path INTO the staged tree before the swap (a shim that
	 * names its own cached entry) reads the one answer `cacheDir` is about to
	 * use, instead of deriving root and arch a second time and guarding the
	 * two against drifting apart. {@link ToolInstaller.cachePath} is the same
	 * layout as a static function of an explicit root.
	 */
	readonly cachePath: (tool: string, version: string) => string;
	/**
	 * Download a url to a temporary file, retrying what is worth retrying.
	 *
	 * @remarks
	 * The file is `download` inside a fresh `effected-download-*` directory
	 * under `RUNNER_TEMP` (which the runner empties after each job), or under
	 * the OS temp directory off a runner. On success it is the caller's. On
	 * any other ending (a failed or timed-out attempt, a digest mismatch, an
	 * interruption mid-body) the directory is removed, so a retried or
	 * cancelled download leaves no partial file behind and a successful one
	 * leaves exactly the final attempt's.
	 */
	readonly download: (url: string, options?: ToolDownloadOptions) => Effect.Effect<string, ToolInstallerError>;
	/**
	 * Extract a tarball. Returns the directory its contents landed in.
	 *
	 * @remarks
	 * A failure is `extractFailed` naming `archive` as given, the caller's own
	 * path, with the tool's stderr when it ran. `provisionArchive` names the
	 * address the archive came from instead.
	 */
	readonly extractTar: (archive: string, options?: ExtractOptions) => Effect.Effect<string, ToolInstallerError>;
	/**
	 * Extract a zip. Returns the directory its contents landed in.
	 *
	 * @remarks
	 * A failure names `archive` as `extractTar`'s does.
	 */
	readonly extractZip: (archive: string, options?: ExtractOptions) => Effect.Effect<string, ToolInstallerError>;
	/**
	 * Install a directory into the tool cache. Returns its cached path.
	 *
	 * @remarks
	 * **`source` is consumed.** On success it no longer exists at its original
	 * path: the tree is renamed into the cache when the two share a filesystem
	 * (`RUNNER_TEMP` and `RUNNER_TOOL_CACHE` do on hosted runners, making the
	 * install O(1) rather than a recursive copy of the whole toolchain), and
	 * otherwise copied and then removed. Write everything the cached entry must
	 * contain — shims, overlaid binaries — into `source` *before* this call,
	 * and read nothing from it afterwards.
	 */
	readonly cacheDir: (source: string, tool: string, version: string) => Effect.Effect<string, ToolInstallerError>;
	/**
	 * Install a single file into the tool cache under `name`. Returns the
	 * cached directory, which is mode `0o755` off Windows like every other
	 * tool-cache entry.
	 */
	readonly cacheFile: (
		source: string,
		name: string,
		tool: string,
		version: string,
	) => Effect.Effect<string, ToolInstallerError>;
	/**
	 * Provision a single-binary tool: the whole `find` → `download` →
	 * chmod → `cacheFile` composition as one call.
	 *
	 * @remarks
	 * The one packaged workflow among the primitives, because the single-binary
	 * shape (biome, and every Rust/Go tool distributed as a bare executable) has
	 * no per-tool variation left to compose: there is no archive, so no
	 * extraction and no layout fixup. A cache hit whose entry contains the
	 * named `binary` (resolving, through any symlink, to a file inside the
	 * entry) short-circuits; a hit *missing* it — a foreign or partial
	 * entry, see {@link ToolInstallerShape.find}'s shared-cache warning — is
	 * treated as a miss and reinstalled over, rather than handing back a
	 * directory that cannot run the tool. On the install path the downloaded
	 * file is made executable (`0o755`) BEFORE caching — skipped when
	 * `RUNNER_OS` is Windows, where the bit does not exist — so the cache only
	 * ever contains a runnable tool, and the entry directory is `0o755` too.
	 * The downloaded file is removed once the call ends, cached or not. A
	 * chmod failure is `cacheFailed` naming the tool; the downloaded file's
	 * temporary path stays on `cause`.
	 */
	readonly provisionFile: (options: ProvisionFileOptions) => Effect.Effect<ProvisionedFile, ToolInstallerError>;
	/**
	 * Provision a tool that ships as an archive: the whole `find` →
	 * `download` → extract → `cacheDir` composition as one call.
	 *
	 * @remarks
	 * The archive counterpart of {@link ToolInstallerShape.provisionFile},
	 * with the same two guarantees.
	 *
	 * **A hit must hold the binary.** A cache hit is answered only when
	 * `binDir/binary` resolves, through any symlinks, to a file inside the
	 * entry. A hit without one (a foreign or partial entry, see
	 * {@link ToolInstallerShape.find}'s shared-cache warning), or whose binary
	 * links out of the entry, is treated as a miss and reinstalled over.
	 *
	 * **Symlinks may not escape.** In-tree links are kept (Node's `bin/npm`
	 * links into its own `lib/`), but the installed binary must resolve inside
	 * the entry and the wrapper must be a real directory, else
	 * `layoutUnexpected`. The check comes before any chmod, so a link out of
	 * the archive never has its target's mode changed.
	 *
	 * **The cache only ever holds complete tools.** The archive is extracted
	 * into a staging directory under the tool-cache root, the binary's
	 * presence is checked there (`layoutUnexpected` when it is missing), it is
	 * made executable (`0o755`, skipped when `RUNNER_OS` is Windows), and only
	 * then is the entry renamed into `<tool>/<version>/<arch>`. A run that
	 * fails or is interrupted leaves at most a `.staging-*` directory beside
	 * the entries, which `find` never reads as a hit, and inside the process
	 * that directory is removed on every path.
	 *
	 * `subdirectory`'s first segment is the archive's wrapper, stripped so the
	 * entry has the canonical layout; see
	 * {@link ProvisionArchiveOptions.subdirectory}. The downloaded archive is
	 * removed once the call ends, however it ends, interruption included. The
	 * entry directory is `0o755` off Windows whether it came from the archive's
	 * wrapper or, for a flat archive, from the staging directory itself.
	 *
	 * A failure never names a temporary path: an `extractFailed` names the url
	 * the archive came from, redacted, as a download, integrity or layout
	 * failure does, and a chmod failure is `cacheFailed` naming the tool.
	 */
	readonly provisionArchive: (options: ProvisionArchiveOptions) => Effect.Effect<ProvisionedFile, ToolInstallerError>;
	/**
	 * Evict `tool@version` from the tool cache: the entry at
	 * {@link ToolInstallerShape.cachePath}, under the root and arch this layer
	 * resolved. Answers whether there was an entry to evict.
	 *
	 * @remarks
	 * For an entry a caller's own check found wrong (a binary whose
	 * `--version` names another version), which every later run on the
	 * runner would otherwise be answered with. To replace it in one call
	 * instead, pass `reinstall` to `provisionFile` or `provisionArchive`.
	 *
	 * The entry is first renamed to a `.staging-*` directory beside the
	 * entries, which `find` never reads as a hit, and then deleted. So a
	 * removal that fails or is interrupted part-way never leaves a partial
	 * entry for `find` to answer, and deleting the renamed tree is
	 * best-effort: once the rename succeeded the entry is gone. An entry that
	 * is a symbolic link is removed as a link, and what it points at is left
	 * alone. The `<arch>.complete` marker `@actions/tool-cache` writes beside
	 * an entry is removed too, best-effort. Absent is `false`, not an error; a
	 * rename the filesystem refuses fails `cacheFailed` naming the entry.
	 *
	 * **The tool cache is shared**, as {@link ToolInstallerShape.find} warns:
	 * this removes an entry the runner image or another `setup-*` action may
	 * have written, for every later step on the runner.
	 */
	readonly remove: (tool: string, version: string) => Effect.Effect<boolean, ToolInstallerError>;
}

/**
 * An archive's `subdirectory`, split into the wrapper that is stripped and the
 * binary directory's segments inside the cached entry.
 */
interface ArchiveLayout {
	readonly wrapper: string | undefined;
	readonly bin: ReadonlyArray<string>;
}

/**
 * An `extractFailed` re-pointed at `subject`, keeping its `stderr` and
 * `cause`; any other failure as it is. For a composite that knows the address
 * the archive came from, where the extraction's own subject is a temporary
 * path.
 */
const extractFailedAt =
	(subject: string) =>
	(error: ToolInstallerError): ToolInstallerError =>
		error.reason === "extractFailed"
			? new ToolInstallerError({
					reason: "extractFailed",
					subject,
					...(error.stderr === undefined ? {} : { stderr: error.stderr }),
					...(error.cause === undefined ? {} : { cause: error.cause }),
				})
			: error;

/**
 * Parse {@link ProvisionArchiveOptions.subdirectory}, failing
 * `layoutUnexpected` for a path that is absolute or climbs out with `..`:
 * both name somewhere outside the extracted archive. Shared by the live
 * installer and the double's cache model, so the two cannot disagree.
 */
const archiveLayout = (
	subdirectory: string | undefined,
	binary: string,
): Effect.Effect<ArchiveLayout, ToolInstallerError> => {
	if (subdirectory === undefined) {
		return Effect.succeed({ wrapper: undefined, bin: [] });
	}
	const segments = subdirectory.split(/[/\\]/).filter((segment) => segment !== "" && segment !== ".");
	if (/^(?:[/\\]|[A-Za-z]:)/.test(subdirectory) || segments.includes("..")) {
		return Effect.fail(
			new ToolInstallerError({ reason: "layoutUnexpected", subject: subdirectory, binary, subdirectory }),
		);
	}
	const [wrapper, ...bin] = segments;
	return Effect.succeed({ wrapper, bin });
};

/** A `sha256` option as lowercase hex, or `undefined` when it is not 64 hex digits. */
const normalizeSha256 = (value: string): string | undefined =>
	/^[0-9a-f]{64}$/i.test(value) ? value.toLowerCase() : undefined;

/** How many times a retryable download is retried before giving up. */
const DOWNLOAD_RETRIES = 2;

/** The default per-attempt download budget. See {@link ToolDownloadOptions.timeout}. */
const DOWNLOAD_TIMEOUT: Duration.Input = "5 minutes";

const make = Effect.gen(function* () {
	const env = yield* ActionEnvironment;
	const fs = yield* FileSystem.FileSystem;
	const path = yield* Path.Path;
	// Trace context stays inside the process: `b3` and `traceparent` would hand a download host this run's trace and span
	// ids on every request. The client span is still recorded locally.
	const http = HttpClient.transform(yield* HttpClient.HttpClient, (effect) =>
		Effect.provideService(effect, HttpClient.TracerPropagationEnabled, false),
	);
	const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;

	// Resolved once, at construction (`internal/runner.ts` says why not at import).
	const root = yield* toolCacheRoot(env, path);
	const windows = yield* isWindowsRunner(env);
	// `RUNNER_ARCH` in Node's spelling, the cache layout's contract with the
	// runner; `process.arch` only off a runner.
	const arch = yield* runnerArch(env);
	// The runner's per-job temp directory, which the runner empties after the
	// job; the OS temp directory (which no runner cleans) only off a runner.
	const tempRoot = Option.getOrUndefined(yield* env.getOptional("RUNNER_TEMP"));

	/** A fresh temporary directory under `RUNNER_TEMP` when it is set, else the OS temp directory. */
	const makeTemp = (prefix: string): Effect.Effect<string, PlatformError.PlatformError> =>
		tempRoot === undefined
			? fs.makeTempDirectory({ prefix })
			: fs
					.makeDirectory(tempRoot, { recursive: true })
					.pipe(Effect.andThen(fs.makeTempDirectory({ directory: tempRoot, prefix })));

	/**
	 * Set a file or directory to `0o755`, off Windows (where the bit does not
	 * exist): before caching, so the cache only ever holds a runnable tool. A
	 * failure is `cacheFailed` naming `tool`: `file` is always a temporary path
	 * (a download or a staging directory), and stays on `cause`.
	 */
	const makeExecutable = (file: string, tool: string): Effect.Effect<void, ToolInstallerError> =>
		windows
			? Effect.void
			: fs
					.chmod(file, 0o755)
					.pipe(Effect.mapError((cause) => new ToolInstallerError({ reason: "cacheFailed", subject: tool, cause })));

	const cachePath = (tool: string, version: string): string => ToolInstaller.cachePath({ root, tool, version, arch });

	const destinationFor = (options: ExtractOptions | undefined): Effect.Effect<string, ToolInstallerError> => {
		const requested = options?.destination;
		if (requested === undefined) {
			return makeTemp("effected-extract-").pipe(
				Effect.mapError(
					(cause) =>
						new ToolInstallerError({ reason: "extractFailed", subject: "a temporary extraction directory", cause }),
				),
			);
		}
		return fs.makeDirectory(requested, { recursive: true }).pipe(
			Effect.as(requested),
			Effect.mapError((cause) => new ToolInstallerError({ reason: "extractFailed", subject: requested, cause })),
		);
	};

	/**
	 * Run an extraction command ONCE, keeping its stderr.
	 *
	 * @remarks
	 * `tar`'s exit code says only that it failed; its stderr says why, and it is
	 * the difference between "this is not a gzip archive" and "tar is not
	 * installed". Discarding it is what makes an extraction failure unactionable.
	 *
	 * **One spawn, not two — load-bearing**, and why is spelled once in
	 * `internal/spawn.ts`: a second run fails on Windows because .NET's
	 * `ZipFile.ExtractToDirectory` refuses to overwrite.
	 */
	const extractWith = (command: ChildProcess.Command, archive: string): Effect.Effect<void, ToolInstallerError> =>
		Effect.gen(function* () {
			const { output, code } = yield* spawnOnce(spawner, command).pipe(
				Effect.mapError((cause) => new ToolInstallerError({ reason: "extractFailed", subject: archive, cause })),
			);
			if (code !== 0) {
				return yield* Effect.fail(
					new ToolInstallerError({ reason: "extractFailed", subject: archive, stderr: output.trim() }),
				);
			}
		});

	/**
	 * Install a staged directory into the tool cache by renaming it into place.
	 *
	 * @remarks
	 * **Stage then swap**, and the reason is that the alternative is worse than a
	 * failed install: copying straight into the cache path leaves a *partial*
	 * tool behind when the copy fails halfway, and `find` reports a partial
	 * directory as a hit. Every later run then uses a half-extracted toolchain
	 * and never re-downloads it. A rename within one filesystem is atomic, so the
	 * cache only ever contains complete tools.
	 */
	const swapIntoCache = (staging: string, tool: string, version: string): Effect.Effect<string, ToolInstallerError> =>
		Effect.gen(function* () {
			const destination = cachePath(tool, version);
			yield* fs.makeDirectory(path.dirname(destination), { recursive: true });
			// A previous interrupted install, or a re-install of the same version.
			yield* fs.remove(destination, { recursive: true, force: true });
			yield* fs.rename(staging, destination);
			return destination;
		}).pipe(Effect.mapError((cause) => new ToolInstallerError({ reason: "cacheFailed", subject: tool, cause })));

	/**
	 * Move a source tree into the staging directory, consuming the source.
	 *
	 * @remarks
	 * A rename first: on the same filesystem it is O(1) however large the
	 * toolchain is, where a recursive copy of a hundreds-of-MB tree is the
	 * dominant cost of an install. The staging directory is removed before the
	 * rename because Windows refuses to rename onto an existing directory; its
	 * mktemp name stays reserved in practice. The copy fallback is taken ONLY
	 * for `EXDEV` — a cross-filesystem move, the one case a rename cannot do —
	 * and every other rename failure is reported as-is: a copy after a
	 * permission error would turn a real failure into a slow success. The
	 * fallback removes the source afterwards so the contract is the same on
	 * both paths; that removal is best-effort, since the entry is already
	 * complete and a leftover temp directory is not worth failing the install.
	 */
	const moveIntoStaging = (source: string, staging: string): Effect.Effect<void, PlatformError.PlatformError> =>
		fs.remove(staging, { recursive: true, force: true }).pipe(
			Effect.flatMap(() => fs.rename(source, staging)),
			Effect.catchIf(
				(error) => isErrno(error.cause, "EXDEV"),
				() =>
					fs
						.copy(source, staging, { overwrite: true })
						.pipe(Effect.andThen(Effect.ignore(fs.remove(source, { recursive: true, force: true })))),
			),
		);

	/** A staging directory beside the cache, so the swap is a rename and not a copy. */
	const staged = <A>(
		tool: string,
		use: (staging: string) => Effect.Effect<A, ToolInstallerError>,
	): Effect.Effect<A, ToolInstallerError> =>
		Effect.gen(function* () {
			// `directory: root` matters: a rename across filesystems is not atomic
			// (and on many platforms not permitted at all), so the staging area has
			// to live under the cache root rather than in the system temp directory.
			yield* fs.makeDirectory(root, { recursive: true });
			const staging = yield* fs.makeTempDirectory({ directory: root, prefix: ".staging-" });
			return staging;
		}).pipe(
			Effect.mapError((cause) => new ToolInstallerError({ reason: "cacheFailed", subject: tool, cause })),
			// Masked so an interruption cannot land between creating the directory
			// and arming its removal.
			(acquire) =>
				Effect.uninterruptibleMask((restore) =>
					Effect.flatMap(acquire, (staging) =>
						// mkdtemp creates the directory 0700, and a staging directory that is
						// itself renamed into the cache (a flat archive, a single file)
						// becomes the entry: 0755, like every other tool-cache entry, so a
						// step running as another user can still list and run the tool.
						restore(Effect.andThen(makeExecutable(staging, tool), use(staging))).pipe(
							// Removed on the failure path only: on the success path it has
							// already been renamed away and is no longer there to remove.
							Effect.onError(() => Effect.ignore(fs.remove(staging, { recursive: true, force: true }))),
						),
					),
				),
		);

	/** Remove a downloaded file's temporary directory, best-effort: nothing about the install depends on it. */
	const discardDownload = (file: string): Effect.Effect<void> =>
		Effect.ignore(fs.remove(path.dirname(file), { recursive: true, force: true }));

	const download = Effect.fn("effected.github_actions.ToolInstaller.download")(function* (
		url: string,
		options?: ToolDownloadOptions,
	) {
		// The url is kept on every error redacted: a signed download url carries
		// its credential in userinfo or the query string.
		const subject = HttpRedaction.url(url);
		const given = options?.sha256;
		const expected = given === undefined ? undefined : normalizeSha256(given);
		if (given !== undefined && expected === undefined) {
			// Refused before any request: a malformed digest can never match, and
			// downloading hundreds of megabytes to say so is waste.
			return yield* Effect.fail(new ToolInstallerError({ reason: "integrityUnverifiable", subject, expected: given }));
		}
		const attempt = Effect.gen(function* () {
			const response = yield* http
				.get(url)
				.pipe(
					Effect.mapError(
						(cause) => new ToolInstallerError({ reason: "downloadFailed", subject, cause: HttpRedaction.cause(cause) }),
					),
				);
			if (response.status < 200 || response.status >= 300) {
				return yield* Effect.fail(
					new ToolInstallerError({ reason: "downloadFailed", subject, status: response.status }),
				);
			}
			// The directory is owned by this attempt until it returns: a body that
			// fails, times out or is interrupted part-way removes it, so neither a
			// retried attempt nor a cancelled run leaves a partial file behind.
			// Masked, so no interruption can land between creating the directory
			// and arming its removal.
			return yield* Effect.uninterruptibleMask((restore) =>
				makeTemp("effected-download-").pipe(
					Effect.mapError((cause) => new ToolInstallerError({ reason: "downloadFailed", subject, cause })),
					Effect.flatMap((directory) => {
						const file = path.join(directory, "download");
						// Streamed to disk rather than buffered: a toolchain archive is measured
						// in hundreds of megabytes and a runner is not generous with memory.
						return restore(Stream.run(response.stream, fs.sink(file))).pipe(
							Effect.mapError(
								(cause) =>
									new ToolInstallerError({ reason: "downloadFailed", subject, cause: HttpRedaction.cause(cause) }),
							),
							Effect.onError(() => discardDownload(file)),
							Effect.as(file),
						);
					}),
				),
			);
		});

		const retried = attempt.pipe(
			// The per-attempt budget sits INSIDE the retry: a connection that stops
			// moving becomes a typed, statusless (and therefore retryable)
			// downloadFailed instead of a silent hang to the job timeout.
			Effect.timeout(options?.timeout ?? DOWNLOAD_TIMEOUT),
			Effect.catchTag("TimeoutError", (cause) =>
				Effect.fail(new ToolInstallerError({ reason: "downloadFailed", subject, cause })),
			),
			Effect.retry({
				schedule: Schedule.exponential("1 second"),
				times: DOWNLOAD_RETRIES,
				while: (error: ToolInstallerError) => error.retryable,
			}),
		);
		if (expected === undefined) {
			return yield* retried;
		}
		// Hashed from disk, streamed: the body was never held in memory, and the
		// verify must not start holding it. Outside the retry, because a body
		// that hashes wrong came from a server that answered.
		const verify = (file: string) =>
			Effect.gen(function* () {
				const actual = yield* digestFileHex(fs, file, "sha256").pipe(
					Effect.mapError(
						(cause) => new ToolInstallerError({ reason: "integrityUnverifiable", subject, expected, cause }),
					),
				);
				if (actual !== expected) {
					return yield* Effect.fail(new ToolInstallerError({ reason: "integrityMismatch", subject, expected, actual }));
				}
				return file;
			});
		// The file stays this call's until the digest matches: a mismatch, a
		// failed read-back or an interruption while hashing removes it, so the
		// wrong bytes are never left for anything to pick up.
		return yield* Effect.uninterruptibleMask((restore) =>
			Effect.flatMap(restore(retried), (file) =>
				restore(verify(file)).pipe(Effect.onError(() => discardDownload(file))),
			),
		);
	});

	/**
	 * Download, then hand the file to `use`, removing it however `use` ends.
	 *
	 * @remarks
	 * Masked so the removal is armed the moment `download` hands the file
	 * over: an interruption between the two would otherwise leak the
	 * archive into the temp directory, which is the shape a cancelled job has.
	 */
	const withDownload = <A>(
		url: string,
		sha256: string | undefined,
		use: (file: string) => Effect.Effect<A, ToolInstallerError>,
	): Effect.Effect<A, ToolInstallerError> =>
		Effect.uninterruptibleMask((restore) =>
			Effect.flatMap(restore(download(url, { sha256 })), (file) =>
				restore(use(file)).pipe(Effect.ensuring(discardDownload(file))),
			),
		);

	const find = (tool: string, version: string): Effect.Effect<Option.Option<string>> =>
		Effect.map(typeAt(fs, cachePath(tool, version)), (type) =>
			type === "Directory" ? Option.some(cachePath(tool, version)) : Option.none(),
		);

	const cacheFile = Effect.fn("effected.github_actions.ToolInstaller.cacheFile")(function* (
		source: string,
		name: string,
		tool: string,
		version: string,
	) {
		yield* Effect.annotateCurrentSpan({ [Attr.toolName]: tool, [Attr.toolVersion]: version });
		return yield* staged(tool, (staging) =>
			fs.copyFile(source, path.join(staging, name)).pipe(
				Effect.mapError((cause) => new ToolInstallerError({ reason: "cacheFailed", subject: tool, cause })),
				Effect.flatMap(() => swapIntoCache(staging, tool, version)),
			),
		);
	});

	const extractTar = Effect.fn("effected.github_actions.ToolInstaller.extractTar")(function* (
		archive: string,
		options?: ExtractOptions,
	) {
		const destination = yield* destinationFor(options);
		yield* extractWith(tarExtractCommand({ archive, destination, flags: options?.flags }), archive);
		return destination;
	});

	const extractZip = Effect.fn("effected.github_actions.ToolInstaller.extractZip")(function* (
		archive: string,
		options?: ExtractOptions,
	) {
		const destination = yield* destinationFor(options);
		// The platform comes from `RUNNER_OS` rather than `process.platform`,
		// which is both the runner's own answer and the only version of this
		// branch that a test on any host can reach. The command text — and why
		// the Windows half is belt-and-braces — lives in `internal/archiveCommands.ts`.
		yield* extractWith(unzipCommand({ windows, source: archive, destination }), archive);
		return destination;
	});

	/** The cached entry, when one is there and holds `binDir/binary`: the shared hit rule of both `provision*` calls. */
	/**
	 * Whether `file` is a regular file once every link is resolved, AND resolves
	 * to somewhere inside `entry`.
	 *
	 * @remarks
	 * Symlinks as such are fine: Node's `bin/npm` links into its own `lib/`, and
	 * some tools ship the main binary as an in-tree link. What is refused is
	 * ESCAPE: a binary that links out of the entry would be chmodded (`chmod`
	 * follows links) and put on the `PATH` as if it were this tool, and it
	 * would dangle or change meaning once the entry moves. Unresolvable is
	 * `false`, which every caller already treats as "not there".
	 */
	const resolvesInside = (entry: string, file: string): Effect.Effect<boolean> =>
		Effect.gen(function* () {
			const resolvedEntry = yield* fs.realPath(entry);
			const resolvedFile = yield* fs.realPath(file);
			const inside = resolvedFile.startsWith(`${resolvedEntry}${path.sep}`);
			return inside && (yield* typeAt(fs, resolvedFile)) === "File";
		}).pipe(Effect.orElseSucceed(() => false));

	const findWithBinary = (
		tool: string,
		version: string,
		bin: ReadonlyArray<string>,
		binary: string,
	): Effect.Effect<Option.Option<ProvisionedFile>> =>
		Effect.gen(function* () {
			const cached = yield* find(tool, version);
			if (Option.isNone(cached)) {
				return Option.none();
			}
			// The hit is validated, per find's shared-cache warning: the entry may
			// have been written by the runner image or a setup-* action, and a hit
			// without the named binary is a directory that cannot run the tool.
			// Absence falls through to a reinstall over the entry rather than
			// failing — the install path is the only recovery a caller has anyway.
			// A binary that links OUT of the entry is foreign in the same sense: it
			// is not this entry's tool, so it is reinstalled over, not answered.
			const binDir = path.join(cached.value, ...bin);
			return (yield* resolvesInside(cached.value, path.join(binDir, binary)))
				? Option.some({ directory: cached.value, binDir })
				: Option.none();
		});

	const remove = Effect.fn("effected.github_actions.ToolInstaller.remove")(function* (tool: string, version: string) {
		yield* Effect.annotateCurrentSpan({ [Attr.toolName]: tool, [Attr.toolVersion]: version });
		const entry = cachePath(tool, version);
		const failed = (cause: unknown) => new ToolInstallerError({ reason: "cacheFailed", subject: entry, cause });
		const absent = (error: PlatformError.PlatformError) => error.reason._tag === "NotFound";
		// `lstat`, not `stat`: a link where the entry goes is the entry, and is removed as a link.
		const present = yield* fs.lstat(entry).pipe(
			Effect.as(true),
			Effect.catchIf(absent, () => Effect.succeed(false)),
			Effect.mapError(failed),
		);
		// The marker goes whether or not the entry was there: alone, it marks nothing anyone can use.
		yield* Effect.ignore(fs.remove(`${entry}.complete`, { force: true }));
		if (!present) {
			return false;
		}
		// Renamed out of the entry's path before anything is deleted: a recursive delete that fails half-way would leave
		// a partial tree where `find` reports a hit. The mktemp name stays reserved in practice once the directory is
		// removed for the rename, as in `moveIntoStaging` (Windows refuses to rename onto a directory).
		const tomb = yield* fs.makeTempDirectory({ directory: root, prefix: ".staging-" }).pipe(Effect.mapError(failed));
		return yield* fs.remove(tomb, { recursive: true, force: true }).pipe(
			Effect.andThen(fs.rename(entry, tomb)),
			Effect.as(true),
			// Another remover got there between the probe and the rename: the entry is gone, which is the answer.
			Effect.catchIf(absent, () => Effect.succeed(false)),
			Effect.mapError(failed),
			Effect.ensuring(Effect.ignore(fs.remove(tomb, { recursive: true, force: true }))),
		);
	});

	return {
		find,

		cachePath,

		download,

		extractTar,

		extractZip,

		cacheDir: Effect.fn("effected.github_actions.ToolInstaller.cacheDir")(function* (
			source: string,
			tool: string,
			version: string,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.toolName]: tool, [Attr.toolVersion]: version });
			return yield* staged(tool, (staging) =>
				moveIntoStaging(source, staging).pipe(
					Effect.mapError((cause) => new ToolInstallerError({ reason: "cacheFailed", subject: tool, cause })),
					Effect.flatMap(() => swapIntoCache(staging, tool, version)),
				),
			);
		}),

		cacheFile,

		provisionFile: Effect.fn("effected.github_actions.ToolInstaller.provisionFile")(function* (
			options: ProvisionFileOptions,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.toolName]: options.tool, [Attr.toolVersion]: options.version });
			const hit =
				options.reinstall === true
					? Option.none()
					: yield* findWithBinary(options.tool, options.version, [], options.binary);
			if (Option.isSome(hit)) {
				return hit.value;
			}
			return yield* withDownload(options.url, options.sha256, (file) =>
				Effect.gen(function* () {
					// A downloaded file has no executable bit, and the cached binary must
					// be invokable as-is — same ordering as PackageManagerInstaller's bun path.
					yield* makeExecutable(file, options.tool);
					const directory = yield* cacheFile(file, options.binary, options.tool, options.version);
					return { directory, binDir: directory };
				}),
			);
		}),

		provisionArchive: Effect.fn("effected.github_actions.ToolInstaller.provisionArchive")(function* (
			options: ProvisionArchiveOptions,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.toolName]: options.tool, [Attr.toolVersion]: options.version });
			// Refused before the download when it names a path outside the archive:
			// the hit check and the install would both have to look outside the entry.
			const layout = yield* archiveLayout(options.subdirectory, options.binary);
			const hit =
				options.reinstall === true
					? Option.none()
					: yield* findWithBinary(options.tool, options.version, layout.bin, options.binary);
			if (Option.isSome(hit)) {
				return hit.value;
			}
			// The url redacted: every failure below names it rather than the temporary archive or staging directory.
			const source = HttpRedaction.url(options.url);
			// With what was looked for: the caller's own values, which `show` prints.
			const unexpected = new ToolInstallerError({
				reason: "layoutUnexpected",
				subject: source,
				binary: options.binary,
				...(options.subdirectory === undefined ? {} : { subdirectory: options.subdirectory }),
			});
			return yield* withDownload(options.url, options.sha256, (archive) =>
				staged(options.tool, (staging) =>
					Effect.gen(function* () {
						// Extracted straight into the staging directory, which lives under
						// the cache root: the swap below is then a rename on one
						// filesystem, never a copy of the toolchain.
						yield* (
							options.format === "zip"
								? extractZip(archive, { destination: staging })
								: extractTar(archive, { destination: staging })
						).pipe(Effect.mapError(extractFailedAt(source)));
						const entry = layout.wrapper === undefined ? staging : path.join(staging, layout.wrapper);
						// The wrapper must be a real directory: renamed into the cache, a
						// symlinked one would make the entry a link to wherever it points.
						if (layout.wrapper !== undefined) {
							const wrapper = yield* Effect.option(fs.lstat(entry));
							if (Option.isNone(wrapper) || wrapper.value.type !== "Directory") {
								return yield* Effect.fail(unexpected);
							}
						}
						const binary = path.join(entry, ...layout.bin, options.binary);
						// Checked BEFORE the swap: an entry without its binary would be a
						// foreign-looking hit that every later run reinstalls over, and a
						// binary that links out of the entry would have its target chmodded
						// below and be published as this tool.
						if (!(yield* resolvesInside(entry, binary))) {
							return yield* Effect.fail(unexpected);
						}
						yield* makeExecutable(binary, options.tool);
						// The wrapper's own mode is whatever the archive recorded; the entry
						// is 0755 regardless (a flat entry already is: it is the staging directory).
						if (layout.wrapper !== undefined) {
							yield* makeExecutable(entry, options.tool);
						}
						const directory = yield* swapIntoCache(entry, options.tool, options.version);
						return { directory, binDir: path.join(directory, ...layout.bin) };
					}).pipe(
						// With a wrapper, only the wrapper is renamed away: whatever else the
						// archive held at its top level is still in the staging directory.
						// `staged` removes it on failure; this is the success path's half.
						Effect.ensuring(Effect.ignore(fs.remove(staging, { recursive: true, force: true }))),
					),
				),
			);
		}),

		remove,
	} satisfies ToolInstallerShape;
});

/** {@link ToolInstaller.show}'s line, before the final fold and neutralize. */
const showError = (error: ToolInstallerError): string => {
	const subject = quotedSubject(error.subject);
	switch (error.reason) {
		case "downloadFailed":
			return `downloadFailed: ${subject}${error.status === undefined ? "" : ` (HTTP ${error.status})`}`;
		case "integrityMismatch":
			return `integrityMismatch: ${subject}: expected sha256 ${token(error.expected ?? "")}, got ${token(error.actual ?? "")}`;
		case "integrityUnverifiable":
			return `integrityUnverifiable: ${subject}${error.expected === undefined ? "" : `: expected sha256 ${token(error.expected)}`}`;
		case "layoutUnexpected":
			return `layoutUnexpected: ${subject}${error.binary === undefined ? "" : `: binary ${quotedSubject(error.binary)}`}${error.subdirectory === undefined ? "" : ` in subdirectory ${quotedSubject(error.subdirectory)}`}`;
		default:
			return `${error.reason}: ${subject}`;
	}
};

const dies = unstubbed("ToolInstaller.makeTest");

/** A seeded entry's files as `[path, contents]` pairs: a listed path holds nothing. */
const seededFiles = (files: ToolInstallerTestEntry["files"]): ReadonlyArray<readonly [string, string]> =>
	files === undefined ? [] : isPathList(files) ? files.map((file) => [file, ""] as const) : Object.entries(files);

/** Whether a seeded entry's files are a plain list of paths, rather than paths mapped to their contents. */
const isPathList = (files: ReadonlyArray<string> | Readonly<Record<string, string>>): files is ReadonlyArray<string> =>
	Array.isArray(files);

/**
 * The root {@link ToolInstaller.makeTest}'s `cachePath` answers under: the
 * same resolution as `make`'s (`internal/runner.ts`), read from the ambient
 * environment because a double has no `ActionEnvironment` to ask. The literal
 * `/tmp/runner-tool-cache` is what `make`'s `path.join("/tmp", "runner-tool-cache")`
 * spells on POSIX, which is the only place a test double runs. Test-double
 * only.
 */
const testRoot = (): string => process.env.RUNNER_TOOL_CACHE ?? "/tmp/runner-tool-cache";

/**
 * Download, extract and cache a toolchain in the runner's tool cache.
 *
 * @remarks
 * The primitives, plus two packaged workflows. A single bare binary ships
 * whole as {@link ToolInstallerShape.provisionFile}, and an archive whose
 * binary sits at a known path inside it (Node, Bun, Deno) as
 * {@link ToolInstallerShape.provisionArchive}. A tool whose install needs
 * more than that (shims, an overlay, a layout fixup beyond stripping one
 * wrapper) composes `find` → `download` → `extractTar` → `cacheDir` itself.
 *
 * No `@actions/tool-cache` dependency — the cache is a directory layout, and
 * this reproduces the layout rather than importing a package to compute it.
 *
 * @example
 * ```ts
 * import { ToolInstaller } from "@effected/github-actions";
 * import { Effect, Option } from "effect";
 *
 * const install = Effect.gen(function* () {
 *   const installer = yield* ToolInstaller;
 *   const cached = yield* installer.find("node", "22.11.0");
 *   if (Option.isSome(cached)) return cached.value;
 *   const archive = yield* installer.download("https://nodejs.org/dist/v22.11.0/node.tar.gz");
 *   const extracted = yield* installer.extractTar(archive);
 *   return yield* installer.cacheDir(extracted, "node", "22.11.0");
 * });
 * ```
 *
 * @public
 */
export class ToolInstaller extends Context.Service<ToolInstaller, ToolInstallerShape>()(
	"@effected/github-actions/ToolInstaller",
) {
	/**
	 * The live installer, over the runner's tool cache, `HttpClient` and `tar`.
	 *
	 * @remarks
	 * The cache root comes from `RUNNER_TOOL_CACHE`, resolved once at layer
	 * construction.
	 */
	static readonly layer: Layer.Layer<
		ToolInstaller,
		never,
		| ActionEnvironment
		| FileSystem.FileSystem
		| Path.Path
		| HttpClient.HttpClient
		| ChildProcessSpawner.ChildProcessSpawner
	> = Layer.effect(this, make);

	/**
	 * Where a tool lives in the cache.
	 *
	 * @remarks
	 * Pure, exported and tested on its own, because the layout is a **contract
	 * with the runner**: `<root>/<tool>/<version>/<arch>` is what the hosted
	 * image populates and what `@actions/tool-cache` reads, so a tool cached at
	 * any other path is invisible to every other step in the workflow. The `arch`
	 * segment uses Node's `process.arch` spelling (`x64`) rather than the
	 * runner's `RUNNER_ARCH` (`X64`) for the same reason.
	 */
	static readonly cachePath = (options: {
		readonly root: string;
		readonly tool: string;
		readonly version: string;
		readonly arch: string;
	}): string => `${options.root}/${options.tool}/${options.version}/${options.arch}`;

	/**
	 * One line for a {@link ToolInstallerError}, safe to log at `Debug`: no
	 * runner parser reads it as a workflow command, and it holds no credential
	 * the subject's url carried.
	 *
	 * @remarks
	 * Total and pure. The line is the `reason` literal, then the `subject`
	 * quoted as `CommandNeutralizer.quote` from `@effected/github-commands`
	 * quotes a name: a line break, a `::`, a `##[` or an invisible character
	 * in it is spelled as an escape, so it can be neither acted on nor hidden.
	 * A url subject loses its userinfo, query and fragment first, so a signed
	 * download url keeps no part of its signature, even one
	 * `HttpRedaction.url` would have left. Then, by reason: the HTTP status of
	 * a `downloadFailed`, the expected and measured SHA-256 of an integrity
	 * failure, each as written when it is a plain token (hex digits) and quoted
	 * otherwise, and the `binary` and `subdirectory` a `layoutUnexpected` looked
	 * for, each quoted as the subject is, as in the second example below.
	 *
	 * Never in it: the `stderr` an extraction tool wrote, and the `cause`,
	 * which may hold a response, a path or a child's output. Read those from
	 * the error itself when you choose to.
	 *
	 * @example
	 * ```ts
	 * import { ToolInstaller, ToolInstallerError } from "@effected/github-actions";
	 *
	 * ToolInstaller.show(
	 *   new ToolInstallerError({ reason: "downloadFailed", subject: "https://u:p@host.test/a.tgz?sig=x", status: 404 }),
	 * );
	 * // => downloadFailed: "https://host.test/a.tgz" (HTTP 404)
	 *
	 * ToolInstaller.show(
	 *   new ToolInstallerError({
	 *     reason: "layoutUnexpected",
	 *     subject: "https://host.test/node.tgz",
	 *     binary: "node",
	 *     subdirectory: "node-v22/bin",
	 *   }),
	 * );
	 * // => layoutUnexpected: "https://host.test/node.tgz": binary "node" in subdirectory "node-v22/bin"
	 * ```
	 */
	static readonly show = (error: ToolInstallerError): string => safeLine(showError(error));

	/**
	 * A test double. Unstubbed members die rather than reporting a tool that is
	 * not there.
	 *
	 * @remarks
	 * `cachePath` is the one member with a default rather than a death: it is
	 * pure and total, and a caller composing it into shim contents would
	 * otherwise have to stub it in every test. The default is the static layout
	 * over `options.root` and `options.arch`. `root` defaults to the ambient
	 * `RUNNER_TOOL_CACHE`, else `/tmp/runner-tool-cache`, the off-runner root
	 * the live layer resolves. `arch` defaults to the host's `process.arch`,
	 * where the live layer reads `RUNNER_ARCH`: pass `arch` when a test seeds a
	 * path for another architecture. **The defaults read the ambient process**,
	 * sanctioned here only because a double has no `ActionEnvironment` to ask,
	 * and limited to the test double. `find` and the `provision*` answers of the
	 * cache model are built on the same `cachePath`.
	 *
	 * **The cache model.** Pass `options.cached` to seed a tool cache, and the
	 * double's `find`, `provisionFile` and `provisionArchive` answer from it
	 * under the live hit rule instead of dying. `find` answers the entry for a
	 * seeded tool and version. A `provision*` call answers the hit only when the
	 * seeded entry's `files` holds the binary at the path the call resolves
	 * (`bin/node` for Node's `subdirectory`); otherwise it takes the install
	 * path, which is the double's own `download` of the call's url and
	 * `sha256`, and answers the cache path. So a test says "the cache holds
	 * node but not its binary" with `{ tool: "node", version, files: [] }`,
	 * and pins the reinstall by stubbing `download` (unstubbed, it dies naming
	 * itself). A `provision*` call with `reinstall: true` takes the install
	 * path whatever the entry holds. `remove` evicts a seeded entry from the
	 * model, answering whether there was one, so a later `find` misses it and
	 * a later `provision*` reinstalls. An entry's `directory` moves it, for
	 * every member at once. An explicit override still wins over the model.
	 */
	static readonly makeTest = (
		overrides: Partial<ToolInstallerShape> = {},
		options: ToolInstallerTestOptions = {},
	): ToolInstallerShape => {
		// A copy, so `remove` can evict from the model without touching the caller's array.
		const seeded = options.cached === undefined ? undefined : [...options.cached];
		const entryOf = (tool: string, version: string) =>
			seeded?.find((entry) => entry.tool === tool && entry.version === version);
		const base: ToolInstallerShape = {
			find: () => dies("find"),
			cachePath: (tool, version) =>
				entryOf(tool, version)?.directory ??
				ToolInstaller.cachePath({
					root: options.root ?? testRoot(),
					tool,
					version,
					arch: options.arch ?? process.arch,
				}),
			download: () => dies("download"),
			extractTar: () => dies("extractTar"),
			extractZip: () => dies("extractZip"),
			cacheDir: () => dies("cacheDir"),
			cacheFile: () => dies("cacheFile"),
			provisionFile: () => dies("provisionFile"),
			provisionArchive: () => dies("provisionArchive"),
			remove: () => dies("remove"),
		};
		if (seeded === undefined) {
			return { ...base, ...overrides };
		}
		// The cache model: the live hit rule over the seeded entries, with the
		// install path observable as the double's own `download`.
		const provision = (
			options: ProvisionFileOptions,
			bin: ReadonlyArray<string>,
		): Effect.Effect<ProvisionedFile, ToolInstallerError> => {
			const directory = self.cachePath(options.tool, options.version);
			const answer = { directory, binDir: [directory, ...bin].join("/") };
			const held = seededFiles(entryOf(options.tool, options.version)?.files).map(([file]) => file);
			return options.reinstall !== true && held.includes([...bin, options.binary].join("/"))
				? Effect.succeed(answer)
				: Effect.as(self.download(options.url, { sha256: options.sha256 }), answer);
		};
		const self: ToolInstallerShape = {
			...base,
			find: (tool, version) =>
				Effect.succeed(
					entryOf(tool, version) === undefined ? Option.none() : Option.some(self.cachePath(tool, version)),
				),
			provisionFile: (provisionOptions) => provision(provisionOptions, []),
			provisionArchive: (provisionOptions) =>
				Effect.flatMap(archiveLayout(provisionOptions.subdirectory, provisionOptions.binary), (layout) =>
					provision(provisionOptions, layout.bin),
				),
			remove: (tool, version) =>
				Effect.sync(() => {
					const index = seeded.findIndex((entry) => entry.tool === tool && entry.version === version);
					if (index === -1) {
						return false;
					}
					seeded.splice(index, 1);
					return true;
				}),
			...overrides,
		};
		return self;
	};

	/** {@link ToolInstaller.makeTest} behind `Layer.succeed`. */
	static readonly layerTest = (
		overrides: Partial<ToolInstallerShape> = {},
		options: ToolInstallerTestOptions = {},
	): Layer.Layer<ToolInstaller> => Layer.succeed(ToolInstaller, ToolInstaller.makeTest(overrides, options));

	/**
	 * {@link ToolInstaller.makeTest}'s cache model with its entries on disk
	 * under `options.root`, for a test that runs what it was handed.
	 *
	 * @remarks
	 * Building the layer writes every seeded entry's `files` at the double's
	 * `cachePath` for it (`<root>/<tool>/<version>/<arch>`, or the entry's own
	 * `directory`), each file mode `0o755` with the contents the entry maps it
	 * to, or empty when `files` is a plain list. The model is on even with no
	 * `cached` entries. `find` and a `provision*` hit answer exactly as in
	 * `makeTest`, so the answer's `binDir/binary` exists and runs. `remove`
	 * evicts the entry from the model and deletes its directory, as the live
	 * layer does. A `provision*` call that takes the install path writes
	 * nothing: it is the double's `download`, as in `makeTest`. A file that
	 * cannot be written fails the layer, and a directory `remove` cannot
	 * delete dies: either is the test's own setup failing, not an install.
	 *
	 * `root` is required, so the double never writes into the runner's own
	 * tool cache. Give it a scratch directory, or provide `@effected/memfs` for
	 * a test that only reads the files back. An explicit override still wins
	 * over the model, `remove` included.
	 */
	static readonly layerTestOnDisk = (
		overrides: Partial<ToolInstallerShape>,
		options: ToolInstallerTestOptions & { readonly root: string },
	): Layer.Layer<ToolInstaller, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
		Layer.effect(
			ToolInstaller,
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const seeded = options.cached ?? [];
				const model = ToolInstaller.makeTest(overrides, { ...options, cached: seeded });
				for (const entry of seeded) {
					const directory = model.cachePath(entry.tool, entry.version);
					yield* fs.makeDirectory(directory, { recursive: true });
					for (const [relative, contents] of seededFiles(entry.files)) {
						const file = path.join(directory, ...relative.split("/"));
						yield* fs.makeDirectory(path.dirname(file), { recursive: true });
						yield* fs.writeFileString(file, contents, { mode: 0o755 });
					}
				}
				if (overrides.remove !== undefined) {
					return model;
				}
				return {
					...model,
					remove: (tool, version) => {
						// Read before the eviction: an entry's own `directory` is the model's answer only while it holds the entry.
						const directory = model.cachePath(tool, version);
						return Effect.tap(model.remove(tool, version), (removed) =>
							removed ? Effect.orDie(fs.remove(directory, { recursive: true, force: true })) : Effect.void,
						);
					},
				} satisfies ToolInstallerShape;
			}),
		);
}
