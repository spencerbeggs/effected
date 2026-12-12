import { HttpRedaction } from "@effected/crypto";
import type { Duration, Exit, PlatformError } from "effect";
import { Context, Effect, FileSystem, Layer, Option, Path, Schedule, Schema, Stream } from "effect";
import { HttpClient } from "effect/http";
import type { ChildProcess } from "effect/process";
import { ChildProcessSpawner } from "effect/process";
import { ActionEnvironment } from "./ActionEnvironment.js";
import { tarExtractCommand, unzipCommand } from "./internal/archiveCommands.js";
import { digestFileHex } from "./internal/digest.js";
import { isErrno, typeAt } from "./internal/fsProbe.js";
import {
	INTEGRITY_RECORD,
	decodeIntegrityRecord,
	encodeIntegrityRecord,
	namesIntegrityRecord,
	sha256Record,
	writeIntegrityRecordFile,
} from "./internal/integrityRecord.js";
import { withOutputTail } from "./internal/outputTail.js";
import { isWindowsRunner, runnerArch, toolCacheRoot } from "./internal/runner.js";
import { quotedSubject, safeLine, token } from "./internal/showLine.js";
import { spawnOnce } from "./internal/spawn.js";
import { Attr } from "./internal/telemetry.js";
import { unstubbed } from "./internal/unstubbed.js";
import { unveiled, veil } from "./internal/veil.js";
import { verified } from "./internal/verified.js";

/**
 * Raised when a tool cannot be downloaded, extracted or cached.
 *
 * @remarks
 * `PackageManagerInstaller` maps every `ToolInstallerError` onto its own
 * error reason for reason, so a reason added here stops that mapping
 * compiling until it is mapped. Each is one of that surface's reasons
 * except `placeFailed`, which `PackageManagerInstaller` never raises: it
 * never calls `place`.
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
	 * binary where `subdirectory` says, or a file `requires` names (including
	 * one that links out of the entry), its wrapper directory is a symlink, or
	 * `subdirectory` or a `requires` path is not a relative path inside the
	 * archive; nothing was cached. It carries the `binary` and `subdirectory`
	 * that were looked for, or the `required` file that was missing.
	 * `placeFailed` — `place` could not put a copy of an entry at its target,
	 * naming the target.
	 */
	reason: Schema.Literals([
		"downloadFailed",
		"extractFailed",
		"cacheFailed",
		"integrityMismatch",
		"integrityUnverifiable",
		"layoutUnexpected",
		"placeFailed",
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
	 * that could not be created), which is the caller's own value. A `placeFailed` names the target `place` was given.
	 */
	subject: Schema.String,
	/**
	 * On a `layoutUnexpected` from `provisionArchive`, the caller's `binary`:
	 * the executable that was looked for.
	 */
	binary: Schema.optionalKey(Schema.String),
	/**
	 * On a `layoutUnexpected` from `provisionArchive`, the path in `requires`
	 * that the archive did not hold, as the caller gave it: the first one
	 * missing, in the caller's order.
	 */
	required: Schema.optionalKey(Schema.String),
	/**
	 * On a `layoutUnexpected` from `provisionArchive`, the caller's
	 * `subdirectory` as given, when it gave one: where the binary was looked
	 * for. Absent for a flat archive, whose binary is looked for at the top.
	 */
	subdirectory: Schema.optionalKey(Schema.String),
	/**
	 * What the extraction tool printed when it failed, stdout and stderr interleaved: the only useful part of a tar
	 * failure.
	 *
	 * @remarks
	 * Never in `message`, and never in a span: a `ToolInstaller` or `PackageManagerInstaller` span ends with a stand-in
	 * of this error that has no `stderr`. Read it here, or render it with
	 * {@link ToolInstallerError.messageWithOutput}, where you choose to.
	 */
	stderr: Schema.optionalKey(Schema.String),
	/** The underlying failure, preserved structurally. */
	cause: Schema.optionalKey(Schema.Defect()),
}) {
	/**
	 * Names the reason and the subject, and the status or digests where the reason carries them. Never what an
	 * extraction tool printed: that stays on `stderr`, which {@link ToolInstallerError.messageWithOutput} adds on
	 * request.
	 */
	override get message(): string {
		switch (this.reason) {
			case "downloadFailed":
				return `Could not download ${this.subject}${this.status === undefined ? "" : ` (HTTP ${this.status})`}`;
			case "extractFailed":
				return `Could not extract ${this.subject}`;
			case "integrityMismatch":
				return `SHA-256 mismatch for ${this.subject}: expected ${this.expected}, got ${this.actual}`;
			case "integrityUnverifiable":
				return `Could not verify the SHA-256 of ${this.subject}${this.expected === undefined ? "" : ` against ${this.expected}`}`;
			case "layoutUnexpected":
				return this.required === undefined
					? `${this.subject} does not hold the tool's binary where the subdirectory option says${lookedFor(this)}`
					: `${this.subject} does not hold the required file ${this.required}`;
			case "placeFailed":
				return `Could not place a copy of the tool at ${this.subject}`;
			default:
				return `Could not update the tool cache for ${this.subject}`;
		}
	}

	/**
	 * The `message` followed by the last 2000 characters of `stderr`, when it holds text, for a caller that writes the
	 * failure to its own log.
	 *
	 * @remarks
	 * `stderr` is whatever the extraction tool printed, which can name the archive's members, so it belongs only where
	 * the caller chose to put it. A span or log line the caller writes it to is the caller's own.
	 */
	messageWithOutput(): string {
		return withOutputTail(this.message, this.stderr);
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

/**
 * The failure a span ends with in place of `error`: a {@link ToolInstallerError} with every field but `stderr`, for
 * one that carries what an extraction tool printed; any other value as it is.
 *
 * @remarks
 * Internal (the package index does not re-export it): `PackageManagerInstaller` applies it to the `cause` of its own
 * error. The `cause` stays: on an `extractFailed` it is the platform's spawn failure, which holds nothing the tool
 * wrote, and no other reason carries `stderr`. Its `message` reads as the original's, which never held the output.
 */
export const toolInstallerStandIn = (error: unknown): unknown =>
	error instanceof ToolInstallerError && error.stderr !== undefined
		? new ToolInstallerError({
				reason: error.reason,
				subject: error.subject,
				...(error.status === undefined ? {} : { status: error.status }),
				...(error.expected === undefined ? {} : { expected: error.expected }),
				...(error.actual === undefined ? {} : { actual: error.actual }),
				...(error.binary === undefined ? {} : { binary: error.binary }),
				...(error.required === undefined ? {} : { required: error.required }),
				...(error.subdirectory === undefined ? {} : { subdirectory: error.subdirectory }),
				...(error.cause === undefined ? {} : { cause: error.cause }),
			})
		: error;

/** Applied inside every span over an extraction: see `internal/veil.ts`. */
const veiled = veil(toolInstallerStandIn);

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
export interface ProvisionFileOptions<E = never, R = never> {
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
	 * cached; see {@link ToolDownloadOptions.sha256}. A cache hit counts only
	 * when the entry's integrity record holds this digest; see
	 * {@link ProvisionArchiveOptions.sha256}.
	 */
	readonly sha256?: string | undefined;
	/**
	 * Install over the entry even when it is a hit; see
	 * {@link ProvisionArchiveOptions.reinstall}.
	 */
	readonly reinstall?: boolean | undefined;
	/**
	 * The caller's own check of the entry, such as running the binary for its
	 * version; see {@link ProvisionArchiveOptions.verify}. The entry's
	 * `binary` is always a `string` here.
	 */
	verify?(entry: ToolEntry): Effect.Effect<void, E, R>;
}

/**
 * What {@link ToolInstallerShape.provisionArchive} should provision.
 *
 * @remarks
 * `url`, `format`, `subdirectory` and `binary` are the fields a runtime
 * distribution descriptor answers, so a descriptor's result spreads straight
 * in beside `tool` and `version`.
 *
 * **Name a `binary`, `requires`, or both.** `provisionArchive`'s overloads
 * refuse a call that names neither, and a call that reaches it anyway (from
 * JavaScript) fails `layoutUnexpected` before anything is downloaded: with
 * nothing to look for, every directory would be a hit.
 *
 * `Binary` is the type of the `binary` a {@link ToolEntry} carries:
 * `string` when the call named one, `undefined` when it did not.
 *
 * @public
 */
export interface ProvisionArchiveOptions<E = never, R = never, Binary extends string | undefined = string | undefined> {
	/** The tool-cache name the tool is provisioned under, e.g. `"node"`. */
	readonly tool: string;
	/** The exact version — a tool-cache path segment, so spell it canonically. */
	readonly version: string;
	/** The url the archive downloads from on a cache miss. */
	readonly url: string;
	/**
	 * The archive's format. `"tar"` is a tarball under any compression the
	 * runner's `tar` reads: gzip (`.tar.gz`, `.tgz`), xz (`.tar.xz`), bzip2 or
	 * none. It is extracted with `tar xf`, which detects the compression from
	 * the archive's own bytes. `"zip"` is extracted as
	 * {@link ToolInstallerShape.extractZip} extracts one.
	 *
	 * @remarks
	 * GNU tar runs an external program for every compression but gzip: `xz`
	 * for an xz tarball, `bzip2` for a bzip2 one. The hosted Linux and macOS
	 * runner images ship both (macOS and Windows use bsdtar, which unpacks
	 * them itself). A runner without the program fails `extractFailed`, with
	 * the redacted url as its subject and tar's complaint as its `stderr`.
	 */
	readonly format: "tar" | "zip";
	/**
	 * The executable's file name inside the binary directory: what the tool
	 * is invoked as once `binDir` is on the `PATH` (e.g. `"node"`, or
	 * `"node.exe"` on Windows). Absent for an archive that ships no
	 * executable, such as a shell library; name what it must hold in
	 * `requires` instead.
	 *
	 * @remarks
	 * A hit must hold it and an install must find it, each as a regular file
	 * resolving inside the entry, and the install makes it executable.
	 */
	readonly binary?: string | undefined;
	/**
	 * Files the entry must hold, as `/`-separated paths relative to the
	 * entry (after the wrapper is stripped), e.g. `"load.bash"` or
	 * `"lib/bats-support/output.bash"`.
	 *
	 * @remarks
	 * Each is checked as `binary` is: a hit is answered only when every one
	 * is a regular file resolving inside the entry (otherwise the entry is
	 * reinstalled over), and an install whose archive lacks one fails
	 * `layoutUnexpected` naming it in `required`, and caches nothing. Unlike
	 * `binary`, none is made executable: a file keeps the mode the archive
	 * gave it. A leading `./` and empty segments are ignored and `\`
	 * separates like `/`; an absolute path or a `..` segment fails
	 * `layoutUnexpected` before anything is downloaded.
	 */
	readonly requires?: ReadonlyArray<string> | undefined;
	/**
	 * The archive's wrapper directory, stripped, then the binary directory's
	 * path inside it: its first segment is the wrapper. A relative
	 * `/`-separated path. Absent means the archive is flat: the binary is at
	 * its top level, and the whole tree is the cached entry.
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
	 * or cached; see {@link ToolDownloadOptions.sha256}. A cache hit counts
	 * only when the entry's integrity record holds this digest.
	 *
	 * @remarks
	 * An install that verified a `sha256` records it beside the entry, in
	 * `.effected-integrity.json` at the entry's root (the record
	 * `PackageManagerInstaller` writes, its `package` holding
	 * `sha256.<hex>`), written into the staged entry so it lands in the same
	 * rename. A call with a `sha256` answers a hit only when that record
	 * holds the same digest; any other entry (one with no record, one
	 * another call installed without a digest or under another one, one the
	 * runner image or a `setup-*` action wrote) is downloaded again, checked,
	 * and installed over through the same stage-then-swap, logged at info. A
	 * download that fails its check leaves the old entry where it was. A call
	 * without a `sha256` answers a hit as before, reading no record.
	 *
	 * The answer's `verified` says which: `true` when the call gave a
	 * `sha256` (a fresh install hashed against it, or a hit whose record
	 * holds it), `false` without one. The record is what an install wrote,
	 * not a re-hash: anything that can write the tool cache can forge it.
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
	 *
	 * With `verify`, the hit check is skipped as ever, so `verify` runs once,
	 * on the fresh install, and a failure there fails the call; see
	 * {@link ProvisionArchiveOptions.verify}.
	 */
	readonly reinstall?: boolean | undefined;
	/**
	 * The caller's own check of the entry the call is about to answer, such as
	 * running the binary for its version. It runs on a cache hit and on a
	 * fresh install, and `entry.hit` says which.
	 *
	 * It receives a `ToolEntry<Binary>`, not a plain {@link ToolEntry}: for a
	 * call that names a `binary`, `Binary` is `string` and `entry.binary` is
	 * the binary's path; for a call that names only `requires`, it is
	 * `undefined`. Written inline in the call, the overloads infer it.
	 *
	 * @remarks
	 * - **A hit that fails it** is evicted, as {@link ToolInstallerShape.remove}
	 *   evicts one, and installed once more, and the fresh entry is checked
	 *   again. The answer then carries `replaced: true`, so the caller can say
	 *   that the cached entry failed its check and was replaced.
	 * - **A fresh install that fails it** fails the call with the error
	 *   `verify` failed with, typed: the call's error is
	 *   `ToolInstallerError | E`, and `verify`'s requirements are the call's.
	 *   The entry it just installed is evicted first, best-effort, so the next
	 *   run does not find a tool that already failed. There is no second
	 *   install.
	 * - **`reinstall: true`** skips the hit check, so `verify` runs only on the
	 *   fresh install, and a failure fails the call as above.
	 * - **A defect or an interruption** inside `verify` is not a failed check:
	 *   it ends the call as it is, and nothing is evicted.
	 *
	 * **The kit never logs, shows or records what `verify` failed with.** It
	 * runs outside this installer's spans, so its error is in no span's exit
	 * the kit records, and no log line or `show` names it. Only the caller,
	 * who gets the error, decides whether it is safe to print. The eviction
	 * and the second install are the installer's own work, recorded as the
	 * `remove` and `provisionArchive` spans they are.
	 */
	verify?(entry: ToolEntry<Binary>): Effect.Effect<void, E, R>;
}

/**
 * The entry a `provisionFile` or `provisionArchive` call is about to answer,
 * as its `verify` sees it.
 *
 * @remarks
 * `Binary` is `string` when the call named a `binary`, and `undefined` when
 * it named only `requires`.
 *
 * @public
 */
export interface ToolEntry<Binary extends string | undefined = string> {
	/** The cached entry: `<tool-cache>/<tool>/<version>/<arch>`. */
	readonly directory: string;
	/** The directory to `addPath`: the one holding the executable. */
	readonly binDir: string;
	/**
	 * The executable's absolute path, `binDir` joined with the call's
	 * `binary`; `undefined` when the call named none.
	 */
	readonly binary: Binary;
	/**
	 * `true` when the entry was already in the tool cache, and `false` when
	 * this call installed it.
	 */
	readonly hit: boolean;
	/**
	 * `true` when the entry was checked against the `sha256` the call gave:
	 * a fresh install whose download hashed to it, or a hit whose integrity
	 * record holds it (a hit whose record does not is installed over, so a
	 * `true` hit is one an install verified when it wrote the entry).
	 * `false` when the call gave no `sha256`.
	 */
	readonly verified: boolean;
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
 * `binary` is typed present for a call that named one: `provisionFile`
 * always does, and `provisionArchive`'s overloads answer
 * `ProvisionedFile<string | undefined>` only to a call that named none.
 *
 * @public
 */
export interface ProvisionedFile<Binary extends string | undefined = string> extends ToolEntry<Binary> {
	/**
	 * `true` when a cached entry failed the call's `verify` and this call
	 * evicted it and installed the tool again; `false` otherwise, and always
	 * without `verify`.
	 */
	readonly replaced: boolean;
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
	 * The SHA-256 the entry's integrity record holds, as hex: the digest an
	 * install verified when it wrote the entry. Absent is an entry with no
	 * record.
	 *
	 * @remarks
	 * As in the live layer, a `provision*` call with a `sha256` hits a
	 * seeded entry only when this holds the same digest (either case); any
	 * other entry, one without it included, takes the install path. A call
	 * without a `sha256` ignores it. In `installs` it is ignored: an install
	 * records the call's own `sha256`, as the live one does.
	 * {@link ToolInstaller.layerTestOnDisk} writes it as the live record
	 * file.
	 */
	readonly sha256?: string | undefined;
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
	 * What an install leaves in the double's tool cache, per tool and version:
	 * the files a `provision*` call that takes the install path holds once
	 * its `download` succeeds, declared as a seeded entry's are.
	 *
	 * @remarks
	 * Read only with the cache model on (`cached` given). A tool and version
	 * with no entry here installs the files the call checks: its binary and
	 * each `requires` path, empty. Either way the installed entry joins the
	 * model, replacing the one it was installed over, so a later `find` or
	 * `provision*` call hits it, and {@link ToolInstaller.layerTestOnDisk}
	 * writes its files as it writes a seeded entry's. An entry's `directory`
	 * places the installed entry as it places a seeded one.
	 */
	readonly installs?: ReadonlyArray<ToolInstallerTestEntry> | undefined;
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
 * {@link ToolInstallerShape.provisionFile} as a double's plain override: the call's options without `verify`, answered
 * with the entry. See {@link ToolInstallerTestOverrides}.
 *
 * @remarks
 * An answer that omits `verified` reads as `false`, even for a call that gave a `sha256`: the double does not infer
 * that a digest was checked, so an override standing in for a verified install answers `verified: true` itself.
 *
 * @public
 */
export type ToolInstallerTestProvisionFile = (
	options: Omit<ProvisionFileOptions, "verify">,
) => Effect.Effect<Omit<ToolEntry, "verified"> & { readonly verified?: boolean | undefined }, ToolInstallerError>;

/**
 * {@link ToolInstallerShape.provisionArchive} as a double's plain override: the call's options without `verify`,
 * answered with the entry, whose `binary` is `undefined` for a call that named only `requires`. See
 * {@link ToolInstallerTestOverrides}.
 *
 * @remarks
 * An answer that omits `verified` reads as `false`, even for a call that gave a `sha256`: the double does not infer
 * that a digest was checked, so an override standing in for a verified install answers `verified: true` itself.
 *
 * @public
 */
export type ToolInstallerTestProvisionArchive = (
	options: Omit<ProvisionArchiveOptions, "verify">,
) => Effect.Effect<
	Omit<ToolEntry<string | undefined>, "verified"> & { readonly verified?: boolean | undefined },
	ToolInstallerError
>;

/**
 * The members a {@link ToolInstaller.makeTest} double takes as overrides: any
 * member of {@link ToolInstallerShape}, with `provisionFile` and
 * `provisionArchive` taken as plain functions.
 *
 * @remarks
 * The service's `provisionFile` and `provisionArchive` are generic in the
 * error and requirements of `verify`, and `provisionArchive` is overloaded,
 * so a stub written against them must restate every signature. A double
 * needs none of that: give it a plain function from the call's options to
 * the entry ({@link ToolInstallerTestProvisionFile},
 * {@link ToolInstallerTestProvisionArchive}), and the double runs the call's
 * `verify` over the answer as the live layer does.
 *
 * - **An override never sees `verify`.** It is handed the call's options
 *   without it, typed so: a function declared over the whole options type,
 *   `ProvisionArchiveOptions` or `ProvisionArchiveOptions<unknown, unknown>`,
 *   is accepted too. When the answer has `hit: true` and `verify` fails it, the
 *   double evicts the entry (through the model's `remove`, or the `remove`
 *   override, or not at all when the double has neither) and calls the
 *   override again with `reinstall: true`, whose answer `verify` checks once
 *   more.
 * - **The answer is a {@link ToolEntry}**: `directory`, `binDir`, `binary`,
 *   `hit` and `verified`, which may be left out and is then `false`: an
 *   override is a stub, and says it checked the caller's `sha256` only by
 *   answering `verified: true`. A whole {@link ProvisionedFile} is accepted
 *   too, and its `replaced` is ignored: the double sets it from what
 *   `verify` did.
 * - **A `Partial<ToolInstallerShape>` is accepted too**, by a second
 *   signature of each double: every member typed as the service's own, such
 *   as a stub written against the service's overloads or a live layer's
 *   member. Such a member is handed the options without `verify` like any
 *   override, so it runs none and its answer carries no error of
 *   `verify`'s, and the double runs `verify` once, over its answer. Mixing
 *   the two in one object (a plain `provisionFile` beside a service-typed
 *   `provisionArchive`) matches neither signature: write both one way.
 *
 * @example
 * Record each call and answer a fresh install:
 *
 * ```ts
 * import type { ProvisionArchiveOptions } from "@effected/github-actions";
 * import { ToolInstaller } from "@effected/github-actions";
 * import { Effect } from "effect";
 *
 * const calls: Array<ProvisionArchiveOptions> = [];
 * const layer = ToolInstaller.layerTest({
 *   provisionArchive: (options) =>
 *     Effect.sync(() => {
 *       calls.push(options);
 *       return { directory: "/cache/node/22.11.0/x64", binDir: "/cache/node/22.11.0/x64/bin", binary: "/cache/node/22.11.0/x64/bin/node", hit: false };
 *     }),
 * });
 * ```
 *
 * @public
 */
export interface ToolInstallerTestOverrides
	extends Partial<Omit<ToolInstallerShape, "provisionFile" | "provisionArchive">> {
	/** {@link ToolInstallerShape.provisionFile} as a plain function: a {@link ToolInstallerTestProvisionFile}. */
	provisionFile?(
		options: Omit<ProvisionFileOptions, "verify">,
	): Effect.Effect<Omit<ToolEntry, "verified"> & { readonly verified?: boolean | undefined }, ToolInstallerError>;
	/**
	 * {@link ToolInstallerShape.provisionArchive} as a plain function: a {@link ToolInstallerTestProvisionArchive}. Its
	 * answer's `binary` is `undefined` for a call that named only `requires`.
	 */
	provisionArchive?(
		options: Omit<ProvisionArchiveOptions, "verify">,
	): Effect.Effect<
		Omit<ToolEntry<string | undefined>, "verified"> & { readonly verified?: boolean | undefined },
		ToolInstallerError
	>;
}

/**
 * What every {@link ToolInstaller} double takes as overrides: the plain {@link ToolInstallerTestOverrides}, or a
 * `Partial<ToolInstallerShape>` whose provisioning members are typed as the service's own.
 */
type AnyOverrides = ToolInstallerTestOverrides | Partial<ToolInstallerShape>;

/**
 * One successful `place` a {@link ToolInstaller.recording} double observed.
 *
 * @public
 */
export interface ToolInstallerPlacement {
	/** The tool of the entry that was placed. */
	readonly tool: string;
	/** The version of the entry that was placed. */
	readonly version: string;
	/** The entry's path, as `place` was given it. */
	readonly entry: string;
	/** Where the copy was placed, as `place` was given it. */
	readonly target: string;
}

/**
 * One `place` call a {@link ToolInstaller.recording} double observed, whatever answered it and however it ended.
 *
 * @public
 */
export interface ToolInstallerPlaceCall {
	/** The entry's path, as `place` was given it. */
	readonly entry: string;
	/** Where the copy was to go, as `place` was given it. */
	readonly target: string;
	/** How the call ended: `Exit.void` for a place, a `placeFailed` failure for a refused one, a defect or an interruption. */
	readonly exit: Exit.Exit<void, ToolInstallerError>;
}

/**
 * What {@link ToolInstaller.recording} returns: the layer to provide, and the
 * two readings of the `place` calls it records.
 *
 * @public
 */
export interface RecordingToolInstaller {
	/** A {@link ToolInstaller.makeTest} double, cache model on, that records every `place` call. */
	readonly layer: Layer.Layer<ToolInstaller>;
	/** A snapshot of every `place` call so far, in call order, each with its outcome and no model check. */
	readonly calls: () => ReadonlyArray<ToolInstallerPlaceCall>;
	/** A snapshot of every successful `place` of an entry the model holds so far, in call order. */
	readonly placements: () => ReadonlyArray<ToolInstallerPlacement>;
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
	 *
	 * `verify` checks the entry before it is answered, a hit or a fresh
	 * install, and a hit that fails it is replaced; see
	 * {@link ProvisionArchiveOptions.verify}.
	 */
	readonly provisionFile: <E = never, R = never>(
		options: ProvisionFileOptions<E, R>,
	) => Effect.Effect<ProvisionedFile, ToolInstallerError | E, R>;
	/**
	 * Provision a tool that ships as an archive: the whole `find` →
	 * `download` → extract → `cacheDir` composition as one call.
	 *
	 * @remarks
	 * The archive counterpart of {@link ToolInstallerShape.provisionFile},
	 * with the same two guarantees.
	 *
	 * **A hit must hold the binary.** A cache hit is answered only when
	 * `binDir/binary` and every `requires` path resolve, through any
	 * symlinks, to files inside the entry. A hit without one (a foreign or
	 * partial entry, see {@link ToolInstallerShape.find}'s shared-cache
	 * warning), or with one that links out of the entry, is treated as a miss
	 * and reinstalled over.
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
	 *
	 * A call names a `binary`, `requires`, or both: the first overload, for a
	 * call naming a `binary`, answers it typed present; the second, for a call
	 * naming only a non-empty `requires`, answers `binary: undefined`. `verify`
	 * checks the entry before it is answered, a hit or a fresh install, and a
	 * hit that fails it is replaced; see {@link ProvisionArchiveOptions.verify}.
	 */
	readonly provisionArchive: {
		<E = never, R = never>(
			options: ProvisionArchiveOptions<E, R, string> & { readonly binary: string },
		): Effect.Effect<ProvisionedFile, ToolInstallerError | E, R>;
		<E = never, R = never>(
			options: ProvisionArchiveOptions<E, R, undefined> & {
				readonly binary?: undefined;
				readonly requires: readonly [string, ...Array<string>];
			},
		): Effect.Effect<ProvisionedFile<string | undefined>, ToolInstallerError | E, R>;
	};
	/**
	 * Put a copy of a cached entry at `target`, replacing whatever is there:
	 * for a tool that must live somewhere other than the tool cache, such as
	 * a shell library under the user's data directory.
	 *
	 * @remarks
	 * `target`'s parent directories are made, `entry` is copied into a
	 * `.place-<name>-*` directory beside `target` (`<name>` is `target`'s own
	 * name), whatever is at `target` is renamed aside to another such name (a
	 * symbolic link there is moved as a link, and what it points at is left
	 * alone), the copy is renamed into its place, and what was moved aside is
	 * deleted, best-effort. So the copy never merges with what was at
	 * `target`. A copy that fails or is interrupted leaves `target` as it was,
	 * and a copy that cannot be renamed in has the old target renamed back,
	 * best-effort; either way its own staging directory is removed. Only the
	 * copy can be interrupted: once the old target is moved aside, the swap
	 * runs to its end, so an interruption never leaves `target` empty. A
	 * process killed between the two renames (not an interruption, which
	 * cannot land there) leaves no `target` and the old copy under its
	 * `.place-<name>-*` name; the next successful `place` of that `target`
	 * puts its copy in and sweeps the old one, with any staging the killed
	 * call left.
	 *
	 * **A leftover is swept by the next successful place.** A failed delete
	 * or a failed rename back can leave a `.place-<name>-*` entry beside
	 * `target` (after a failed rename back it holds the old target, and
	 * nothing is at `target`). Once a later `place` of the same `target` has
	 * its copy in, it removes every entry named `.place-<name>-` followed only
	 * by letters and digits, the names it makes for that target and no other;
	 * a link is removed as a link. A failed place sweeps nothing. So two calls
	 * must not place to the same `target` at once: one may sweep the other's
	 * staging directory.
	 *
	 * The copy keeps
	 * every file's mode (an executable stays executable) and copies a link
	 * inside the entry as the link it is. A link at `entry` itself, as
	 * {@link ToolInstallerShape.find} may answer, is resolved first, so
	 * `target` is a copy of the directory and never a link back into the tool
	 * cache.
	 *
	 * A failure at any step is `placeFailed` naming `target`, with the
	 * filesystem's failure on `cause`; {@link ToolInstaller.show} prints the
	 * target.
	 */
	readonly place: (entry: string, target: string) => Effect.Effect<void, ToolInstallerError>;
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
	/** Each `requires` path as the caller gave it, with its segments, in the caller's order. */
	readonly required: ReadonlyArray<{ readonly given: string; readonly segments: ReadonlyArray<string> }>;
}

/** A single binary's layout: no wrapper, the binary at the entry's top, nothing else required. */
const FLAT_LAYOUT: ArchiveLayout = { wrapper: undefined, bin: [], required: [] };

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
const archiveLayout = (options: {
	readonly url: string;
	readonly subdirectory?: string | undefined;
	readonly binary?: string | undefined;
	readonly requires?: ReadonlyArray<string> | undefined;
}): Effect.Effect<ArchiveLayout, ToolInstallerError> => {
	const { subdirectory, binary } = options;
	const binaryField = binary === undefined ? {} : { binary };
	// From JavaScript only: the overloads refuse a call naming neither. With nothing to look for, any directory would be
	// a hit, so it is refused before anything is looked up or downloaded.
	if (binary === undefined && (options.requires ?? []).length === 0) {
		return Effect.fail(new ToolInstallerError({ reason: "layoutUnexpected", subject: HttpRedaction.url(options.url) }));
	}
	const required: Array<ArchiveLayout["required"][number]> = [];
	for (const given of options.requires ?? []) {
		const segments = segmentsInside(given);
		// The integrity record at the entry's root is the installer's, not the archive's: answered by it, a hit would
		// count a file the archive never shipped.
		if (segments === undefined || segments.length === 0 || namesIntegrityRecord(segments)) {
			return Effect.fail(new ToolInstallerError({ reason: "layoutUnexpected", subject: given, required: given }));
		}
		required.push({ given, segments });
	}
	if (subdirectory === undefined) {
		return binary !== undefined && namesIntegrityRecord([binary])
			? Effect.fail(recordNamedBinary(options.url, binary))
			: Effect.succeed({ wrapper: undefined, bin: [], required });
	}
	const segments = segmentsInside(subdirectory);
	if (segments === undefined) {
		return Effect.fail(
			new ToolInstallerError({ reason: "layoutUnexpected", subject: subdirectory, ...binaryField, subdirectory }),
		);
	}
	const [wrapper, ...bin] = segments;
	if (binary !== undefined && namesIntegrityRecord([...bin, binary])) {
		return Effect.fail(recordNamedBinary(options.url, binary, subdirectory));
	}
	return Effect.succeed({ wrapper, bin, required });
};

/**
 * The `layoutUnexpected` for a `binary` that names the integrity record at the entry's root: the installer writes
 * that file, so it can never be the tool's, and answered by it a hit would count a file the download never shipped.
 */
const recordNamedBinary = (url: string, binary: string, subdirectory?: string | undefined): ToolInstallerError =>
	new ToolInstallerError({
		reason: "layoutUnexpected",
		subject: HttpRedaction.url(url),
		binary,
		...(subdirectory === undefined ? {} : { subdirectory }),
	});

/**
 * A relative path's segments (`\\` separating like `/`, empty and `.` segments dropped), or `undefined` when it is
 * absolute or climbs out with `..`: either names somewhere outside the archive.
 */
const segmentsInside = (relative: string): ReadonlyArray<string> | undefined => {
	const segments = relative.split(/[/\\]/).filter((segment) => segment !== "" && segment !== ".");
	return /^(?:[/\\]|[A-Za-z]:)/.test(relative) || segments.includes("..") ? undefined : segments;
};

/**
 * A `provision*` call with its `verify` applied, as `internal/verified.ts` composes it, answering the entry with
 * `replaced`. Shared by the live layer and the doubles.
 */
const provisioned = <Binary extends string | undefined, E, R>(
	attempt: (reinstall: boolean) => Effect.Effect<ToolEntry<Binary>, ToolInstallerError>,
	evict: Effect.Effect<boolean, ToolInstallerError>,
	reinstall: boolean,
	verify: ((entry: ToolEntry<Binary>) => Effect.Effect<void, E, R>) | undefined,
): Effect.Effect<ProvisionedFile<Binary>, ToolInstallerError | E, R> =>
	Effect.map(verified(attempt, evict, reinstall, verify), ({ answer, replaced }) => ({ ...answer, replaced }));

/**
 * {@link ToolInstallerShape.place} over a filesystem: shared by the live layer and
 * {@link ToolInstaller.layerTestOnDisk}, so the double places exactly as the live layer does.
 */
const placeEntry = (
	fs: FileSystem.FileSystem,
	path: Path.Path,
	entry: string,
	target: string,
): Effect.Effect<void, ToolInstallerError> => {
	const failed = (cause: unknown) => new ToolInstallerError({ reason: "placeFailed", subject: target, cause });
	const parent = path.dirname(target);
	const discard = (directory: string) => Effect.ignore(fs.remove(directory, { recursive: true, force: true }));
	// Every name this call makes beside the target is `.place-<target's name>-<mktemp's letters and digits>`. The
	// suffix has no `-`, so a name of that shape belongs to this target alone, never to a sibling such as `<name>-x`.
	const prefix = `.place-${path.basename(target)}-`;
	/** A fresh `.place-*` name beside the target, free for a rename: mktemp reserves it, and it is removed again. */
	const freshName = fs
		.makeTempDirectory({ directory: parent, prefix })
		.pipe(Effect.tap((made) => fs.remove(made, { recursive: true, force: true })));
	/**
	 * Remove what an earlier place of this target left beside it (a copy that could not be discarded, or an old target
	 * that could not be renamed back or deleted), best-effort. Run only once the copy is in, so a failing place never
	 * deletes the one old target a failed rename back stranded.
	 */
	const sweep = fs.readDirectory(parent).pipe(
		Effect.flatMap((names) =>
			Effect.forEach(
				names.filter((name) => name.startsWith(prefix) && /^[A-Za-z0-9]+$/.test(name.slice(prefix.length))),
				(name) => discard(path.join(parent, name)),
				{ discard: true },
			),
		),
		Effect.ignore,
	);
	return Effect.uninterruptibleMask((restore) =>
		Effect.gen(function* () {
			yield* fs.makeDirectory(parent, { recursive: true });
			return yield* freshName;
		}).pipe(
			Effect.mapError(failed),
			Effect.flatMap((staging) =>
				Effect.gen(function* () {
					// Only the copy is interruptible: it touches nothing but the staging directory.
					yield* restore(Effect.flatMap(fs.realPath(entry), (source) => fs.copy(source, staging)));
					// The integrity record stays in the tool cache: it says what an install of THAT entry verified, nothing
					// outside the tool cache reads it, and a copy is no install. Removed from the copy before it goes in.
					yield* fs.remove(path.join(staging, INTEGRITY_RECORD), { recursive: true, force: true });
					// From here to the end the swap is one uninterruptible step, so an interruption can never land between
					// moving the old target aside and renaming the copy in. What was at the target is moved aside, never
					// deleted in place: a rename takes a link at the target as the link, never following it, and the old
					// target can come back if the copy cannot go in.
					const present = yield* fs.lstat(target).pipe(
						Effect.as(true),
						Effect.catchIf(
							(error) => error.reason._tag === "NotFound",
							() => Effect.succeed(false),
						),
					);
					const aside = present ? yield* freshName : undefined;
					if (aside !== undefined) {
						yield* fs.rename(target, aside);
					}
					yield* fs
						.rename(staging, target)
						.pipe(Effect.onError(() => (aside === undefined ? Effect.void : Effect.ignore(fs.rename(aside, target)))));
				}).pipe(
					Effect.mapError(failed),
					Effect.onError(() => discard(staging)),
					// Best-effort: the copy is in place, and the moved-aside target is among the names the sweep removes.
					Effect.andThen(sweep),
				),
			),
		),
	);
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

	/**
	 * Write the integrity record into a STAGED entry, before the swap, so an entry never exists without the record of
	 * what its install verified: removed first whatever the artifact put at that path, so a download cannot vouch for
	 * itself, then written when the call verified a `sha256` (lowercase hex). A failure is `cacheFailed` naming the
	 * record where the entry was to land, never its staged path.
	 */
	const writeRecord = (
		staging: string,
		tool: string,
		version: string,
		sha256: string | undefined,
	): Effect.Effect<void, ToolInstallerError> => {
		const file = path.join(staging, INTEGRITY_RECORD);
		return Effect.gen(function* () {
			yield* fs.remove(file, { recursive: true, force: true });
			if (sha256 !== undefined) {
				yield* writeIntegrityRecordFile(fs, file, yield* encodeIntegrityRecord({ package: sha256Record(sha256) }));
			}
		}).pipe(
			Effect.mapError(
				(cause) =>
					new ToolInstallerError({
						reason: "cacheFailed",
						subject: path.join(cachePath(tool, version), INTEGRITY_RECORD),
						cause,
					}),
			),
		);
	};

	// `record` is `provisionFile`'s alone (the public member takes four arguments): the verified digest, written into
	// the staged entry beside the binary.
	const cacheFile = Effect.fn("effected.github_actions.ToolInstaller.cacheFile")(function* (
		source: string,
		name: string,
		tool: string,
		version: string,
		record?: { readonly sha256: string | undefined },
	) {
		yield* Effect.annotateCurrentSpan({ [Attr.toolName]: tool, [Attr.toolVersion]: version });
		return yield* staged(tool, (staging) =>
			fs.copyFile(source, path.join(staging, name)).pipe(
				Effect.mapError((cause) => new ToolInstallerError({ reason: "cacheFailed", subject: tool, cause })),
				Effect.andThen(record === undefined ? Effect.void : writeRecord(staging, tool, version, record.sha256)),
				Effect.flatMap(() => swapIntoCache(staging, tool, version)),
			),
		);
	});

	// The extraction spans, and `provisionArchive`'s and `PackageManagerInstaller.install`'s above them, end with a
	// stand-in: the real error carries what the tool printed on `stderr`, and a span hands its exit to the tracer.
	const extractTar = unveiled(
		Effect.fn("effected.github_actions.ToolInstaller.extractTar")(function* (
			archive: string,
			options?: ExtractOptions,
		) {
			const destination = yield* destinationFor(options);
			yield* extractWith(tarExtractCommand({ archive, destination, flags: options?.flags }), archive);
			return destination;
		}, veiled),
	);

	const extractZip = unveiled(
		Effect.fn("effected.github_actions.ToolInstaller.extractZip")(function* (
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
		}, veiled),
	);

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

	/**
	 * Whether the entry's integrity record, a regular file resolving inside it, holds `sha256` (lowercase hex). An
	 * absent, unreadable, malformed or escaping record holds nothing.
	 */
	const recordHolds = (directory: string, sha256: string): Effect.Effect<boolean> =>
		Effect.gen(function* () {
			const file = path.join(directory, INTEGRITY_RECORD);
			if (!(yield* resolvesInside(directory, file))) {
				return false;
			}
			const held = yield* fs.readFileString(file).pipe(Effect.flatMap(decodeIntegrityRecord));
			return held.package === sha256Record(sha256);
		}).pipe(Effect.orElseSucceed(() => false));

	/**
	 * The cached entry, when one is there and holds every file the call checks: `binDir/binary` when it names one and
	 * each `requires` path, each resolving inside the entry, and, when the call gave a `sha256`, an integrity record
	 * that holds it. The shared hit rule of both `provision*` calls.
	 */
	const findHolding = (
		tool: string,
		version: string,
		layout: ArchiveLayout,
		binary: string | undefined,
		sha256: string | undefined,
	): Effect.Effect<Option.Option<{ readonly directory: string; readonly binDir: string }>> =>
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
			const binDir = path.join(cached.value, ...layout.bin);
			const files = [
				...(binary === undefined ? [] : [path.join(binDir, binary)]),
				...layout.required.map(({ segments }) => path.join(cached.value, ...segments)),
			];
			for (const file of files) {
				if (!(yield* resolvesInside(cached.value, file))) {
					return Option.none();
				}
			}
			// A call with a digest counts a hit only when an install verified that digest when it wrote the entry. A
			// malformed digest is held by no record, and the install path refuses it before any request.
			if (sha256 !== undefined) {
				const expected = normalizeSha256(sha256);
				if (expected === undefined) {
					return Option.none();
				}
				if (!(yield* recordHolds(cached.value, expected))) {
					yield* Effect.logInfo(
						`The cached ${tool}@${version} holds no record of the sha256 this install was given; reinstalling it over.`,
					);
					return Option.none();
				}
			}
			return Option.some({ directory: cached.value, binDir });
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

	/** `provisionFile` without its `verify`: the spanned part, which fails with `ToolInstallerError` alone. */
	const provisionFileOnce = Effect.fn("effected.github_actions.ToolInstaller.provisionFile")(function* (
		options: ProvisionFileOptions<unknown, unknown>,
		reinstall: boolean,
	) {
		yield* Effect.annotateCurrentSpan({ [Attr.toolName]: options.tool, [Attr.toolVersion]: options.version });
		if (namesIntegrityRecord([options.binary])) {
			return yield* Effect.fail(recordNamedBinary(options.url, options.binary));
		}
		// Whenever the call succeeds with a digest, the answer was checked against it: a hit only counts when its record
		// holds it, and an install only once its download hashed to it.
		const verified = options.sha256 !== undefined;
		const hit = reinstall
			? Option.none()
			: yield* findHolding(options.tool, options.version, FLAT_LAYOUT, options.binary, options.sha256);
		if (Option.isSome(hit)) {
			return { ...hit.value, binary: path.join(hit.value.binDir, options.binary), hit: true, verified };
		}
		return yield* withDownload(options.url, options.sha256, (file) =>
			Effect.gen(function* () {
				// A downloaded file has no executable bit, and the cached binary must
				// be invokable as-is — same ordering as PackageManagerInstaller's bun path.
				yield* makeExecutable(file, options.tool);
				// Past the download, a given digest is well-formed: the download refused it otherwise.
				const directory = yield* cacheFile(file, options.binary, options.tool, options.version, {
					sha256: options.sha256 === undefined ? undefined : normalizeSha256(options.sha256),
				});
				return { directory, binDir: directory, binary: path.join(directory, options.binary), hit: false, verified };
			}),
		);
	});

	/** `provisionArchive` without its `verify`: the spanned part, which fails with `ToolInstallerError` alone. */
	const provisionArchiveOnce = unveiled(
		Effect.fn("effected.github_actions.ToolInstaller.provisionArchive")(function* (
			options: ProvisionArchiveOptions<unknown, unknown>,
			reinstall: boolean,
		) {
			yield* Effect.annotateCurrentSpan({ [Attr.toolName]: options.tool, [Attr.toolVersion]: options.version });
			// Refused before the download when it names a path outside the archive:
			// the hit check and the install would both have to look outside the entry.
			const layout = yield* archiveLayout(options);
			const named = options.binary;
			// As in `provisionFile`: a successful answer to a call with a digest was checked against it.
			const verified = options.sha256 !== undefined;
			const hit = reinstall
				? Option.none()
				: yield* findHolding(options.tool, options.version, layout, named, options.sha256);
			if (Option.isSome(hit)) {
				const binary = named === undefined ? undefined : path.join(hit.value.binDir, named);
				return { ...hit.value, binary, hit: true, verified };
			}
			// The url redacted: every failure below names it rather than the temporary archive or staging directory.
			const source = HttpRedaction.url(options.url);
			// With what was looked for: the caller's own values, which `show` prints.
			const unexpected = new ToolInstallerError({
				reason: "layoutUnexpected",
				subject: source,
				...(named === undefined ? {} : { binary: named }),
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
								: // `xf`, not `extractTar`'s `xzf`: GNU tar would then read only gzip, and the
									// downloaded file has no suffix to go by, so tar reads its compression from its bytes.
									extractTar(archive, { destination: staging, flags: ["xf"] })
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
						const binary = named === undefined ? undefined : path.join(entry, ...layout.bin, named);
						// Checked BEFORE the swap: an entry without its binary would be a
						// foreign-looking hit that every later run reinstalls over, and a
						// binary that links out of the entry would have its target chmodded
						// below and be published as this tool.
						if (binary !== undefined && !(yield* resolvesInside(entry, binary))) {
							return yield* Effect.fail(unexpected);
						}
						// Each required file the same way, and never chmodded: it keeps the archive's mode.
						for (const { given, segments } of layout.required) {
							if (!(yield* resolvesInside(entry, path.join(entry, ...segments)))) {
								return yield* Effect.fail(
									new ToolInstallerError({ reason: "layoutUnexpected", subject: source, required: given }),
								);
							}
						}
						if (binary !== undefined) {
							yield* makeExecutable(binary, options.tool);
						}
						// The wrapper's own mode is whatever the archive recorded; the entry
						// is 0755 regardless (a flat entry already is: it is the staging directory).
						if (layout.wrapper !== undefined) {
							yield* makeExecutable(entry, options.tool);
						}
						// The record lands with the entry in the one rename below; an archive's own file at its path is
						// removed even when there is no digest to record, so no archive vouches for itself.
						yield* writeRecord(
							entry,
							options.tool,
							options.version,
							options.sha256 === undefined ? undefined : normalizeSha256(options.sha256),
						);
						const directory = yield* swapIntoCache(entry, options.tool, options.version);
						const binDir = path.join(directory, ...layout.bin);
						return {
							directory,
							binDir,
							binary: named === undefined ? undefined : path.join(binDir, named),
							hit: false,
							verified,
						};
					}).pipe(
						// With a wrapper, only the wrapper is renamed away: whatever else the
						// archive held at its top level is still in the staging directory.
						// `staged` removes it on failure; this is the success path's half.
						Effect.ensuring(Effect.ignore(fs.remove(staging, { recursive: true, force: true }))),
					),
				),
			);
		}, veiled),
	);

	const provisionFile = <E = never, R = never>(
		options: ProvisionFileOptions<E, R>,
	): Effect.Effect<ProvisionedFile, ToolInstallerError | E, R> =>
		provisioned(
			(reinstall) => provisionFileOnce(options, reinstall),
			remove(options.tool, options.version),
			options.reinstall === true,
			options.verify,
		);

	function provisionArchive<E = never, R = never>(
		options: ProvisionArchiveOptions<E, R, string> & { readonly binary: string },
	): Effect.Effect<ProvisionedFile, ToolInstallerError | E, R>;
	function provisionArchive<E = never, R = never>(
		options: ProvisionArchiveOptions<E, R, undefined> & {
			readonly binary?: undefined;
			readonly requires: readonly [string, ...Array<string>];
		},
	): Effect.Effect<ProvisionedFile<string | undefined>, ToolInstallerError | E, R>;
	function provisionArchive<E, R>(
		options: ProvisionArchiveOptions<E, R>,
	): Effect.Effect<ProvisionedFile<string | undefined>, ToolInstallerError | E, R> {
		return provisioned(
			(reinstall) => provisionArchiveOnce(options, reinstall),
			remove(options.tool, options.version),
			options.reinstall === true,
			options.verify,
		);
	}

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

		provisionFile,

		provisionArchive,

		place: Effect.fn("effected.github_actions.ToolInstaller.place")(function* (entry: string, target: string) {
			return yield* placeEntry(fs, path, entry, target);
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
			return `layoutUnexpected: ${subject}${error.binary === undefined ? "" : `: binary ${quotedSubject(error.binary)}`}${error.subdirectory === undefined ? "" : ` in subdirectory ${quotedSubject(error.subdirectory)}`}${error.required === undefined ? "" : `: required file ${quotedSubject(error.required)}`}`;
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
 * What {@link ToolInstaller.layerTestOnDisk} adds to the double's model: the files on disk. Absent in
 * {@link ToolInstaller.makeTest}, which writes nothing.
 */
interface TestDisk {
	/**
	 * Replace the directory at an entry's path with the entry's files and the integrity record of its `sha256`, as an
	 * install's swap does.
	 */
	readonly install: (directory: string, entry: ToolInstallerTestEntry) => Effect.Effect<void>;
	/** Delete an evicted entry's directory. */
	readonly erase: (directory: string) => Effect.Effect<void>;
	/** `place`, over the real filesystem. */
	readonly place: (entry: string, target: string) => Effect.Effect<void, ToolInstallerError>;
}

/**
 * The double both {@link ToolInstaller.makeTest} and {@link ToolInstaller.layerTestOnDisk} answer: the members that die
 * unstubbed, and with `options.cached` the cache model, the live hit rule over the seeded entries with the install
 * path observable as the double's own `download`.
 */
const testModel = (
	overrides: AnyOverrides,
	options: ToolInstallerTestOptions,
	disk: TestDisk | undefined,
	placements?: Array<ToolInstallerPlacement>,
): ToolInstallerShape => {
	const { provisionFile: fileOverride, provisionArchive: archiveOverride, ...members } = overrides;
	const plainFile = fileOverride === undefined ? undefined : asPlainFile(fileOverride);
	const plainArchive = archiveOverride === undefined ? undefined : asPlainArchive(archiveOverride);
	// A copy, so an install or a `remove` changes the model without touching the caller's array.
	const seeded = options.cached === undefined ? undefined : [...options.cached];
	const indexOf = (tool: string, version: string) =>
		seeded?.findIndex((entry) => entry.tool === tool && entry.version === version) ?? -1;
	const entryOf = (tool: string, version: string) => seeded?.[indexOf(tool, version)];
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
		place: () => dies("place"),
		remove: () => dies("remove"),
	};
	if (seeded === undefined) {
		// No cache to evict from: a `verify` that evicts calls the `remove` override, or nothing.
		const evict: TestEvict = (tool, version) =>
			members.remove === undefined ? Effect.succeed(false) : members.remove(tool, version);
		return {
			...base,
			...members,
			...(plainFile === undefined ? {} : { provisionFile: provisionFileOver(plainFile, evict) }),
			...(plainArchive === undefined ? {} : { provisionArchive: provisionArchiveOver(plainArchive, evict) }),
		};
	}
	/** The files a seeded or installed entry holds, as paths. */
	const held = (entry: ToolInstallerTestEntry | undefined): ReadonlyArray<string> =>
		seededFiles(entry?.files).map(([file]) => file);
	/**
	 * One provision without its `verify`: a hit when the entry holds every file the call checks, else the double's
	 * `download` and an install of what `options.installs` declares, which then holds those files or fails as the live
	 * layer's check does.
	 */
	const attempt =
		(
			call: {
				readonly tool: string;
				readonly version: string;
				readonly url: string;
				readonly sha256?: string | undefined;
				readonly binary?: string | undefined;
				readonly subdirectory?: string | undefined;
				readonly requires?: ReadonlyArray<string> | undefined;
			},
			layout: ArchiveLayout,
		) =>
		(reinstall: boolean): Effect.Effect<ToolEntry<string | undefined>, ToolInstallerError> =>
			Effect.gen(function* () {
				const { tool, version, binary: named } = call;
				const binaryFile = named === undefined ? undefined : [...layout.bin, named].join("/");
				const requiredFiles = layout.required.map(({ given, segments }) => ({ given, file: segments.join("/") }));
				const checked = [...(binaryFile === undefined ? [] : [binaryFile]), ...requiredFiles.map(({ file }) => file)];
				// As in the live layer, a successful answer to a call with a digest was checked against it.
				const verified = call.sha256 !== undefined;
				const expected = call.sha256 === undefined ? undefined : normalizeSha256(call.sha256);
				const answer = (hit: boolean): ToolEntry<string | undefined> => {
					const directory = self.cachePath(tool, version);
					const binDir = [directory, ...layout.bin].join("/");
					return { directory, binDir, binary: named === undefined ? undefined : `${binDir}/${named}`, hit, verified };
				};
				const current = entryOf(tool, version);
				// The live hit rule: every checked file, and with a digest, a record holding it.
				const vouched =
					call.sha256 === undefined ||
					(expected !== undefined && current?.sha256 !== undefined && normalizeSha256(current.sha256) === expected);
				if (!reinstall && current !== undefined && checked.every((file) => held(current).includes(file)) && vouched) {
					return answer(true);
				}
				const subject = HttpRedaction.url(call.url);
				if (call.sha256 !== undefined && expected === undefined) {
					// The live download refuses a malformed digest before any request; the double's `download` may be a stub.
					return yield* Effect.fail(
						new ToolInstallerError({ reason: "integrityUnverifiable", subject, expected: call.sha256 }),
					);
				}
				yield* self.download(call.url, { sha256: call.sha256 });
				const declared = options.installs?.find((entry) => entry.tool === tool && entry.version === version);
				const installed: ToolInstallerTestEntry = {
					tool,
					version,
					files: declared?.files ?? checked,
					...(declared?.directory === undefined ? {} : { directory: declared.directory }),
					// The install records the call's own digest, whatever `installs` declared.
					...(expected === undefined ? {} : { sha256: expected }),
				};
				// The live layer's check of the staged entry: a declared install that lacks a checked file caches nothing.
				// In the live layer's order: the binary first, then each required file.
				if (binaryFile !== undefined && !held(installed).includes(binaryFile)) {
					return yield* Effect.fail(
						new ToolInstallerError({
							reason: "layoutUnexpected",
							subject,
							...(named === undefined ? {} : { binary: named }),
							...(call.subdirectory === undefined ? {} : { subdirectory: call.subdirectory }),
						}),
					);
				}
				const missing = requiredFiles.find(({ file }) => !held(installed).includes(file));
				if (missing !== undefined) {
					return yield* Effect.fail(
						new ToolInstallerError({ reason: "layoutUnexpected", subject, required: missing.given }),
					);
				}
				const previous = current === undefined ? undefined : self.cachePath(tool, version);
				const index = indexOf(tool, version);
				if (index === -1) {
					seeded.push(installed);
				} else {
					seeded[index] = installed;
				}
				if (disk !== undefined) {
					// The swap replaces the old entry; one that moved with a declared `directory` goes too.
					if (previous !== undefined && previous !== self.cachePath(tool, version)) {
						yield* disk.erase(previous);
					}
					yield* disk.install(self.cachePath(tool, version), installed);
				}
				return answer(false);
			});
	// The model's own provisioning as plain functions: `provisionFileOver` and `provisionArchiveOver` apply `verify`.
	const modelFile = (call: Omit<ProvisionFileOptions, "verify">): Effect.Effect<ToolEntry, ToolInstallerError> =>
		namesIntegrityRecord([call.binary])
			? Effect.fail(recordNamedBinary(call.url, call.binary))
			: // `provisionFile` always names its binary, so the answer always carries it.
				Effect.map(attempt(call, FLAT_LAYOUT)(call.reinstall === true), (entry) => ({
					...entry,
					binary: `${entry.binDir}/${call.binary}`,
				}));
	const modelArchive = (
		call: Omit<ProvisionArchiveOptions, "verify">,
	): Effect.Effect<ToolEntry<string | undefined>, ToolInstallerError> =>
		Effect.flatMap(archiveLayout(call), (layout) => attempt(call, layout)(call.reinstall === true));
	const evict: TestEvict = (tool, version) => self.remove(tool, version);
	const self: ToolInstallerShape = {
		...base,
		find: (tool, version) =>
			Effect.succeed(entryOf(tool, version) === undefined ? Option.none() : Option.some(self.cachePath(tool, version))),
		provisionFile: provisionFileOver(plainFile ?? modelFile, evict),
		provisionArchive: provisionArchiveOver(plainArchive ?? modelArchive, evict),
		place: (entry, target) => {
			if (disk !== undefined) {
				return disk.place(entry, target);
			}
			// Without a disk, a place succeeds exactly when `entry` is an entry the model holds, as the live copy would.
			const held = seeded.find((candidate) => self.cachePath(candidate.tool, candidate.version) === entry);
			return held === undefined
				? Effect.fail(new ToolInstallerError({ reason: "placeFailed", subject: target }))
				: Effect.sync(() => {
						placements?.push({ tool: held.tool, version: held.version, entry, target });
					});
		},
		remove: (tool, version) =>
			Effect.suspend(() => {
				const index = indexOf(tool, version);
				if (index === -1) {
					return Effect.succeed(false);
				}
				// Read before the eviction: an entry's own `directory` is the model's answer only while it holds the entry.
				const directory = self.cachePath(tool, version);
				seeded.splice(index, 1);
				return Effect.as(disk === undefined ? Effect.void : disk.erase(directory), true);
			}),
		...members,
	};
	return self;
};

/**
 * The options a plain provisioning function is handed: the call's own without `verify`, which the double runs itself,
 * and with `reinstall` set when that `verify` failed a hit and the double installs again.
 */
const plainCall = <O extends { readonly reinstall?: boolean | undefined; readonly verify?: unknown }>(
	call: O,
	reinstall: boolean,
): Omit<O, "verify"> => {
	const { verify: _verify, ...rest } = call;
	return reinstall ? { ...rest, reinstall: true } : rest;
};

/**
 * Only the {@link ToolEntry} fields of an answer: a plain function may answer a whole `ProvisionedFile`, and may leave
 * `verified` out, which is then `false`.
 */
const entryFields = <Binary extends string | undefined>(
	answer: Omit<ToolEntry<Binary>, "verified"> & { readonly verified?: boolean | undefined },
): ToolEntry<Binary> => ({
	directory: answer.directory,
	binDir: answer.binDir,
	binary: answer.binary,
	hit: answer.hit,
	verified: answer.verified === true,
});

/** Evict an entry for a double's `verify`, as `remove` evicts one. */
type TestEvict = (tool: string, version: string) => Effect.Effect<boolean, ToolInstallerError>;

/**
 * An override as the plain function the double calls. A member typed as the service's own is one too: it is handed the
 * options without `verify`, so its `E` and `R` are `never` and it fails with `ToolInstallerError` alone.
 */
const asPlainFile = (override: NonNullable<AnyOverrides["provisionFile"]>): ToolInstallerTestProvisionFile =>
	override as ToolInstallerTestProvisionFile;

/** {@link asPlainFile} for `provisionArchive`. */
const asPlainArchive = (override: NonNullable<AnyOverrides["provisionArchive"]>): ToolInstallerTestProvisionArchive =>
	override as ToolInstallerTestProvisionArchive;

/** A double's `provisionFile` over a plain function that knows nothing of `verify`. */
const provisionFileOver =
	(plain: ToolInstallerTestProvisionFile, evict: TestEvict): ToolInstallerShape["provisionFile"] =>
	(call) =>
		provisioned(
			(reinstall) => Effect.map(plain(plainCall(call, reinstall)), entryFields),
			// Suspended: a `remove` override whose body records its call runs only when an eviction does.
			Effect.suspend(() => evict(call.tool, call.version)),
			call.reinstall === true,
			call.verify,
		);

/** A double's `provisionArchive`, both overloads, over a plain function that knows nothing of `verify`. */
const provisionArchiveOver = (
	plain: ToolInstallerTestProvisionArchive,
	evict: TestEvict,
): ToolInstallerShape["provisionArchive"] => {
	function provisionArchive<E = never, R = never>(
		call: ProvisionArchiveOptions<E, R, string> & { readonly binary: string },
	): Effect.Effect<ProvisionedFile, ToolInstallerError | E, R>;
	function provisionArchive<E = never, R = never>(
		call: ProvisionArchiveOptions<E, R, undefined> & {
			readonly binary?: undefined;
			readonly requires: readonly [string, ...Array<string>];
		},
	): Effect.Effect<ProvisionedFile<string | undefined>, ToolInstallerError | E, R>;
	function provisionArchive<E, R>(
		call: ProvisionArchiveOptions<E, R>,
	): Effect.Effect<ProvisionedFile<string | undefined>, ToolInstallerError | E, R> {
		return provisioned(
			(reinstall) => Effect.map(plain(plainCall(call, reinstall)), entryFields),
			// Suspended: a `remove` override whose body records its call runs only when an eviction does.
			Effect.suspend(() => evict(call.tool, call.version)),
			call.reinstall === true,
			call.verify,
		);
	}
	return provisionArchive;
};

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
	 * The name of the integrity record at an entry's root: the file a `provision*` call given a `sha256`, and
	 * `PackageManagerInstaller`, write to say which digest the install verified. A cache hit for a call with a
	 * `sha256` counts only when this record holds it.
	 *
	 * @remarks
	 * It is written at mode `0644` whatever the process umask. It is a record, not a re-hash: anything that can write
	 * the tool cache can forge it. A `binary` or `requires` path naming it fails `layoutUnexpected`, and an install
	 * replaces whatever the artifact put at this path. Annotated with its literal type, because a member initialized
	 * with the internal constant would be declared as that constant's type, which the API report cannot name.
	 */
	static readonly integrityRecordName: ".effected-integrity.json" = INTEGRITY_RECORD;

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
	 * for, or the `required` file it missed, each quoted as the subject is, as
	 * in the second and third examples below. A `placeFailed`'s subject is the
	 * target `place` was given.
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
	 *
	 * ToolInstaller.show(
	 *   new ToolInstallerError({ reason: "layoutUnexpected", subject: "https://host.test/lib.tgz", required: "load.bash" }),
	 * );
	 * // => layoutUnexpected: "https://host.test/lib.tgz": required file "load.bash"
	 *
	 * ToolInstaller.show(new ToolInstallerError({ reason: "placeFailed", subject: "/home/runner/.local/share/bats-support" }));
	 * // => placeFailed: "/home/runner/.local/share/bats-support"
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
	 * double's `find`, `provisionFile`, `provisionArchive`, `place` and
	 * `remove` answer from it under the live rules instead of dying. `find`
	 * answers the entry for a seeded tool and version. A `provision*` call
	 * answers the hit only when the entry's `files` holds every file the call
	 * checks: the binary at the path the call resolves (`bin/node` for Node's
	 * `subdirectory`) and each `requires` path. Otherwise it takes the install
	 * path, which is the double's own `download` of the call's url and
	 * `sha256`, then an install of the files `options.installs` declares for
	 * the tool and version (or an empty file at each path the call checks),
	 * and answers the cache path. A declared install that lacks a checked file
	 * fails `layoutUnexpected` as the live layer's check does, and caches
	 * nothing. The installed entry joins the model, so a later `find` or
	 * `provision*` hits it. So a test says "the cache holds node but not its
	 * binary" with `{ tool: "node", version, files: [] }`, and pins the
	 * reinstall by stubbing `download` (unstubbed, it dies naming itself). A
	 * `provision*` call with `reinstall: true` takes the install path whatever
	 * the entry holds. A `verify` runs as in the live layer, on the hit and on
	 * the fresh install, evicting through the double's `remove`. `remove`
	 * evicts an entry from the model, answering whether there was one, so a
	 * later `find` misses it and a later `provision*` reinstalls. `place`
	 * succeeds when `entry` is the path of an entry the model holds and fails
	 * `placeFailed` naming the target otherwise; it writes nothing, so to see
	 * what was placed use {@link ToolInstaller.recording}, and to see the
	 * files use {@link ToolInstaller.layerTestOnDisk}. An entry's `directory`
	 * moves it, for every member at once. An explicit override still wins over
	 * the model.
	 *
	 * **Overrides.** `provisionFile` and `provisionArchive` are taken as plain
	 * functions, and the double runs the call's `verify` over their answer;
	 * see {@link ToolInstallerTestOverrides}. A `Partial<ToolInstallerShape>`
	 * is taken too, by the second signature, its provisioning members typed as
	 * the service's own. Without the cache model, a `verify` that fails a hit
	 * evicts through the `remove` override, or evicts nothing when there is
	 * none.
	 */
	static readonly makeTest: {
		(overrides?: ToolInstallerTestOverrides, options?: ToolInstallerTestOptions): ToolInstallerShape;
		(overrides: Partial<ToolInstallerShape>, options?: ToolInstallerTestOptions): ToolInstallerShape;
	} = (overrides: AnyOverrides = {}, options: ToolInstallerTestOptions = {}): ToolInstallerShape =>
		testModel(overrides, options, undefined);

	/** {@link ToolInstaller.makeTest} behind `Layer.succeed`. */
	static readonly layerTest: {
		(overrides?: ToolInstallerTestOverrides, options?: ToolInstallerTestOptions): Layer.Layer<ToolInstaller>;
		(overrides: Partial<ToolInstallerShape>, options?: ToolInstallerTestOptions): Layer.Layer<ToolInstaller>;
	} = (overrides: AnyOverrides = {}, options: ToolInstallerTestOptions = {}): Layer.Layer<ToolInstaller> =>
		Layer.succeed(ToolInstaller, testModel(overrides, options, undefined));

	/**
	 * A {@link ToolInstaller.makeTest} double that records its `place` calls:
	 * the layer to provide, every call with its outcome, and the successful
	 * placements of the entries the double holds.
	 *
	 * @remarks
	 * The cache model is always on (`cached` defaults to none), so `place`
	 * succeeds for an entry the double holds, seeded or installed by a
	 * `provision*` call, and fails `placeFailed` otherwise. Nothing is written:
	 * to see the copied files, place over {@link ToolInstaller.layerTestOnDisk}
	 * instead.
	 *
	 * Two readings. `calls()` is every `place` call in call order, whatever
	 * answered it and however it ended, with no model check: a refused call, a
	 * call answered by a `place` override (for an entry staged as a directory
	 * outside any model) and an interrupted one are all there, each with its
	 * `exit`. `placements()` is the successful places of an entry the model
	 * holds, with its tool and version; a `place` override replaces the model's
	 * member, so it adds none there.
	 *
	 * @example
	 * ```ts
	 * import { ToolInstaller } from "@effected/github-actions";
	 * import { Effect } from "effect";
	 *
	 * const recording = ToolInstaller.recording(
	 *   {},
	 *   { root: "/cache", arch: "x64", cached: [{ tool: "bats-support", version: "0.3.0", files: ["load.bash"] }] },
	 * );
	 * const program = Effect.gen(function* () {
	 *   const installer = yield* ToolInstaller;
	 *   yield* installer.place("/cache/bats-support/0.3.0/x64", "/home/runner/.local/share/bats-support");
	 * });
	 * // After running `program` with `recording.layer`, `recording.placements()` is
	 * // [{ tool: "bats-support", version: "0.3.0", entry: "/cache/bats-support/0.3.0/x64",
	 * //    target: "/home/runner/.local/share/bats-support" }]
	 * // and `recording.calls()` holds the same call with `exit: Exit.void`.
	 * ```
	 */
	static readonly recording: {
		(overrides?: ToolInstallerTestOverrides, options?: ToolInstallerTestOptions): RecordingToolInstaller;
		(overrides: Partial<ToolInstallerShape>, options?: ToolInstallerTestOptions): RecordingToolInstaller;
	} = (overrides: AnyOverrides = {}, options: ToolInstallerTestOptions = {}): RecordingToolInstaller => {
		const placements: Array<ToolInstallerPlacement> = [];
		const calls: Array<ToolInstallerPlaceCall> = [];
		const model = testModel(overrides, { ...options, cached: options.cached ?? [] }, undefined, placements);
		const recorded: ToolInstallerShape = {
			...model,
			place: (entry, target) =>
				Effect.onExit(
					Effect.suspend(() => model.place(entry, target)),
					(exit) =>
						Effect.sync(() => {
							calls.push({ entry, target, exit });
						}),
				),
		};
		return {
			layer: Layer.succeed(ToolInstaller, recorded),
			calls: () => [...calls],
			placements: () => [...placements],
		};
	};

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
	 * layer does, and so does a `verify` that evicts a hit. A `provision*`
	 * call that takes the install path runs the double's `download`, as in
	 * `makeTest`, and then replaces the entry's directory with the files the
	 * install leaves: the `installs` entry declared for its tool and version,
	 * or an empty file at each path the call checks. So "cached without its
	 * binary, installed again, then run" needs no hand-staged directory:
	 * declare the binary's contents in `installs`. `place` copies on disk
	 * exactly as the live layer does. A seeded file that cannot be written
	 * fails the layer; an installed one that cannot be written, or a directory
	 * that cannot be deleted, dies: either is the test's own setup failing,
	 * not an install.
	 *
	 * `root` is required, so the double never writes into the runner's own
	 * tool cache. Give it a scratch directory, or provide `@effected/memfs` for
	 * a test that only reads the files back. An explicit override still wins
	 * over the model, `remove` included, and a `verify` that evicts calls the
	 * override. `provisionFile` and `provisionArchive` overrides are plain
	 * functions, as in `makeTest`.
	 *
	 * @example
	 * Place a seeded library and read the copy back, over a memory volume:
	 *
	 * ```ts
	 * import { ToolInstaller } from "@effected/github-actions";
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect, Layer } from "effect";
	 *
	 * const handle = MemoryFileSystem.makeSync({});
	 * const layer = ToolInstaller.layerTestOnDisk(
	 *   {},
	 *   { root: "/cache", arch: "x64", cached: [{ tool: "bats-support", version: "0.3.0", files: { "load.bash": "# loader" } }] },
	 * ).pipe(Layer.provide(handle.layer));
	 *
	 * const program = Effect.gen(function* () {
	 *   const installer = yield* ToolInstaller;
	 *   yield* installer.place(installer.cachePath("bats-support", "0.3.0"), "/home/runner/.local/share/bats-support");
	 * }).pipe(Effect.provide(layer));
	 * // After `program` runs: handle.volume.text("/home/runner/.local/share/bats-support/load.bash") === "# loader"
	 * ```
	 */
	static readonly layerTestOnDisk: {
		(
			overrides: ToolInstallerTestOverrides,
			options: ToolInstallerTestOptions & { readonly root: string },
		): Layer.Layer<ToolInstaller, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path>;
		(
			overrides: Partial<ToolInstallerShape>,
			options: ToolInstallerTestOptions & { readonly root: string },
		): Layer.Layer<ToolInstaller, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path>;
	} = (
		overrides: AnyOverrides,
		options: ToolInstallerTestOptions & { readonly root: string },
	): Layer.Layer<ToolInstaller, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
		Layer.effect(
			ToolInstaller,
			Effect.gen(function* () {
				const fs = yield* FileSystem.FileSystem;
				const path = yield* Path.Path;
				const write = (directory: string, entry: ToolInstallerTestEntry) =>
					Effect.gen(function* () {
						yield* fs.makeDirectory(directory, { recursive: true });
						for (const [relative, contents] of seededFiles(entry.files)) {
							const file = path.join(directory, ...relative.split("/"));
							yield* fs.makeDirectory(path.dirname(file), { recursive: true });
							yield* fs.writeFileString(file, contents, { mode: 0o755 });
						}
						// The record the live install writes, so the entry on disk is the one the live layer leaves.
						const expected = entry.sha256 === undefined ? undefined : normalizeSha256(entry.sha256);
						if (expected !== undefined) {
							yield* writeIntegrityRecordFile(
								fs,
								path.join(directory, INTEGRITY_RECORD),
								yield* Effect.orDie(encodeIntegrityRecord({ package: sha256Record(expected) })),
							);
						}
					});
				const erase = (directory: string) => fs.remove(directory, { recursive: true, force: true });
				const model = testModel(
					overrides,
					{ ...options, cached: options.cached ?? [] },
					{
						// An install that cannot write its files is the test's own setup failing, not an install: it dies.
						install: (directory, entry) => Effect.orDie(Effect.andThen(erase(directory), write(directory, entry))),
						erase: (directory) => Effect.orDie(erase(directory)),
						place: (entry, target) => placeEntry(fs, path, entry, target),
					},
				);
				for (const entry of options.cached ?? []) {
					yield* write(model.cachePath(entry.tool, entry.version), entry);
				}
				return model;
			}),
		);
}
