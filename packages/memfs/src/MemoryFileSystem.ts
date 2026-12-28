// The public surface over the vendored engine (see internal/volume.ts for the
// port header): the public types and the MemoryFileSystem class. The machinery
// lives in internal/ — seeding (seed.ts), the inspection view (view.ts), the
// node-shaped ports (ports.ts), fault injection (faults.ts) and errno
// (errno.ts) — all extensions beyond the vendored port.

import * as Context from "effect/Context";
import type * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import { dyingFileSystem } from "./internal/dying.js";
import { ErrnoException, errnoError, nodeErrno } from "./internal/errno.js";
import { makeGate, makeInterleave, makeMarker, onEveryCall, wrapFaulty, wrapFile } from "./internal/faults.js";
import { directoryWriteFaults } from "./internal/permissions.js";
import {
	makePromisesFileSystem,
	makeSyncFileSystem,
	runMutation,
	runNode,
	syscallForMethod,
	withFaults,
	withPathStyle,
} from "./internal/ports.js";
import { makeRecorder, makeSpiesWith } from "./internal/recorder.js";
import { resolvePath } from "./internal/resolve.js";
import { applyRoot, normalizeAbsolute, seedWith } from "./internal/seed.js";
import { makeVolumeService } from "./internal/view.js";
import * as internal from "./internal/volume.js";

/**
 * Synchronous, read-only inspection of one memory volume — the write-path
 * counterpart to seeding, for asserting on what a program actually wrote
 * without routing every assertion through an `Effect` read.
 *
 * @remarks
 * Resolved from context via the {@link MemoryFileSystem.Volume} key, which
 * every memory layer publishes ({@link MemoryFileSystem.layer},
 * {@link MemoryFileSystem.layerWith}, a handle's `layer`), or obtained
 * value-level from {@link MemoryFileSystem.makeHandle}. Every read walks the volume's
 * live state at call time — never a copy taken at build — so a read after a
 * write observes the write.
 *
 * The view is **literal**: paths are normalized lexically (`//`, `.`, `..`)
 * but symbolic links are never followed — a symlink is present to `has`
 * yet has no content of its own, and reading *through* one is the `FileSystem`
 * API's job. Hard links surface once per directory entry, each path carrying
 * the same content. Returned byte arrays are defensive copies.
 *
 * Honest absence carries over: `text`/`bytes`
 * answer `undefined` for a path holding no regular file — `""` only ever
 * means a genuinely empty file.
 *
 * The engine pre-creates `/tmp` at build, so `has` answers `true` for
 * it even on an unseeded volume; `snapshot`/`paths` are unaffected (it is a
 * directory).
 *
 * @public
 */
export interface MemoryFileSystemVolume {
	/**
	 * Every regular file as absolute path → contents. Directories and symbolic
	 * links do not appear; a file reached by several hard links appears once
	 * per path.
	 */
	readonly snapshot: () => Record<string, Uint8Array>;
	/**
	 * The UTF-8 decoded contents of the regular file at `path`, or `undefined`
	 * when the path is absent or not a regular file. `""` means an empty file,
	 * never an absent one. The decoder strips a leading byte order mark, so a
	 * test asserting a preserved BOM reads {@link MemoryFileSystemVolume.bytes}
	 * and decodes with `new TextDecoder("utf-8", { ignoreBOM: true })`.
	 */
	readonly text: (path: string) => string | undefined;
	/**
	 * The raw contents of the regular file at `path`, or `undefined` when the
	 * path is absent or not a regular file.
	 */
	readonly bytes: (path: string) => Uint8Array | undefined;
	/**
	 * Whether anything lives at `path` — a regular file, a directory, or a
	 * symbolic link (the link itself; its target is not consulted).
	 */
	readonly has: (path: string) => boolean;
	/**
	 * The absolute paths of every regular file, sorted lexicographically —
	 * exactly the key set of {@link MemoryFileSystemVolume.snapshot}.
	 */
	readonly paths: () => ReadonlyArray<string>;
	/**
	 * The entry names directly inside the directory at `path`, sorted
	 * lexicographically, or `undefined` when the path is absent or holds
	 * something other than a directory. `[]` means a genuinely empty
	 * directory, never an absent one — the honest-absence contract carried
	 * into the sync view.
	 *
	 * Names only, not paths, matching `readdir`. Symbolic links are listed by
	 * their own name and never followed.
	 */
	readonly readDirectory: (path: string) => ReadonlyArray<string> | undefined;
	/**
	 * Whether `path` holds a directory.
	 *
	 * Literal, like the rest of this view: a symbolic link pointing AT a
	 * directory answers `false`, because the link itself is not one. This is a
	 * deliberate divergence from `statSync(p).isDirectory()`, which resolves
	 * the link first.
	 */
	readonly isDirectory: (path: string) => boolean;
	/**
	 * The modification time of the entry at `path` as epoch milliseconds, or
	 * `undefined` when nothing lives there — the same clock `stat` reports
	 * through `File.Info.mtime`.
	 *
	 * @remarks
	 * Seeded entries take the volume's clock at seed time, so a seed alone
	 * cannot express "this file is older than that one". Give an entry an
	 * explicit time with {@link MemoryFileSystem.file}'s `mtime` option, or
	 * change it afterwards through the `FileSystem` service's `utimes`.
	 *
	 * Distinguishing `undefined` from a real `0` matters: `0` is a legitimate
	 * modification time (the epoch), and a signature built over mtimes must not
	 * read an absent file as one modified in 1970.
	 */
	readonly mtime: (path: string) => number | undefined;
	/**
	 * The stored target of the symbolic link at `path`, or `undefined` when the
	 * path is absent or holds something else. The target is returned verbatim —
	 * it may be relative, and it may dangle.
	 *
	 * @remarks
	 * Literal, like the rest of this view: this reports the link, it does not
	 * resolve it. {@link MemoryFileSystem.syncFileSystem} is the surface that
	 * follows links, because the port it implements is defined in `stat` terms.
	 */
	readonly readLink: (path: string) => string | undefined;
	/**
	 * A literal `lstat` of `path`, or `undefined` when nothing lives there.
	 *
	 * @remarks
	 * Literal like the rest of this view: a symbolic link reports as
	 * `"symlink"`, never as its target, and its `size` is the UTF-8 byte length
	 * of the stored target. A file's `size` is its byte length; a directory's
	 * is `0`, and so is a special entry's (`"special"`, its type on `special`). `mtimeMs` is the same clock {@link MemoryFileSystemVolume.mtime}
	 * reads.
	 */
	readonly lstat: (path: string) => MemoryFileSystemVolumeStat | undefined;
}

/**
 * The answer of {@link MemoryFileSystemVolume.lstat}.
 *
 * @public
 */
export interface MemoryFileSystemVolumeStat {
	/**
	 * What lives at the path — a link is `"symlink"`, never its target's kind;
	 * a character device, block device, FIFO or socket is `"special"`.
	 */
	readonly kind: "file" | "directory" | "symlink" | "special";
	/** Which special entry this is — present exactly when `kind` is `"special"`. */
	readonly special?: MemoryFileSystemSpecialType;
	/** The entry's modification time as epoch milliseconds. */
	readonly mtimeMs: number;
	/** File byte length, symlink target UTF-8 byte length, or `0` for a directory or special entry. */
	readonly size: number;
	/**
	 * The device number: one constant for the whole volume, the `File.Info.dev`
	 * the `FileSystem` service reports. Two volumes answer the same number, so
	 * it does not tell entries of different volumes apart.
	 */
	readonly dev: number;
	/**
	 * The entry's inode number, the `File.Info.ino` the `FileSystem` service
	 * reports.
	 *
	 * @remarks
	 * It belongs to the entry, not to the path: it survives a rename and a
	 * write, every hard link to a file shares it, and an entry created where
	 * another was removed gets a new one. A number is never reused within a
	 * volume, where a real filesystem may hand a freed one to the next file. A
	 * symbolic link has its own, different from its target's.
	 */
	readonly ino: number;
}

/**
 * The kind of a special (non-regular, non-directory, non-link) entry — the
 * `FileSystem.File.Type` values `stat` reports for one.
 *
 * @public
 */
export type MemoryFileSystemSpecialType = "CharacterDevice" | "BlockDevice" | "FIFO" | "Socket";

/**
 * The error a synchronous `node:fs` call throws: an `Error` carrying `code`,
 * `syscall` and — for a path-based syscall — `path`, with node's message
 * format (`"ENOENT: no such file or directory, open '/x'"`). Built by
 * {@link MemoryFileSystem.errno}.
 *
 * @remarks
 * `path` is absent for a descriptor-based syscall such as `read`, exactly as
 * on node's own error (reading a directory as a file is
 * `"EISDIR: illegal operation on a directory, read"`, no path).
 *
 * @public
 */
export type MemoryFileSystemErrnoError = Error & {
	readonly code: string;
	readonly syscall: string;
	readonly path?: string;
};

/**
 * The six synchronous file operations a consumer-supplied filesystem port
 * needs — `exists`, `readFile`, `readDirectory`, `isDirectory`, `stat`,
 * `lstat` — as {@link MemoryFileSystem.syncFileSystem} exposes them over a
 * volume.
 *
 * @remarks
 * The shape is the `node:fs` synchronous subset — `existsSync`,
 * `readFileSync(p, "utf8")`, `readdirSync`, `statSync`/`lstatSync` — which
 * is also the port `@effected/workspaces` asks its sync entry points for.
 * Satisfaction is **structural**: this package declares its own type and
 * imports nothing, so no kit edge is created in either direction.
 *
 * Unlike the literal {@link MemoryFileSystemVolume} it is built on, this port
 * **follows symbolic links**, because the operations it stands in for are
 * defined in `stat` terms: a link to a directory IS a directory here, a link is
 * read through to its target, and a dangling link is absent (as `existsSync`
 * reports it). A backend that answered literally would silently drop symlinked
 * package directories from any consumer that enumerates a workspace — the same
 * failure a naive dirent fast path causes, reached through the test double.
 *
 * Absence is reported by throwing, because a synchronous non-`Effect` signature
 * has no other failure channel. It is never papered over with `""` or `[]` —
 * that fabricated-content case is the bug this package exists to prevent.
 * Errors carry the `code` the Node binding would raise: `ENOENT` for an absent
 * path, `EISDIR` for reading a directory as a file, `ENOTDIR` for listing a
 * non-directory, `ELOOP` for a link cycle. The `syscall` matches node's for the
 * same call (`open`, `read`, `scandir`, `stat`, `lstat`, `readlink`).
 *
 * Members are standalone functions, not methods: pass them as callbacks
 * without binding.
 *
 * @public
 */
export interface MemoryFileSystemSyncFileSystem {
	/** Whether anything exists at `path`, following links. A dangling link is absent. Never throws. */
	readonly exists: (path: string) => boolean;
	/** The UTF-8 contents of the file at `path`, following links. Throws `ENOENT`/`EISDIR`/`ENOTDIR`/`ELOOP`. */
	readonly readFile: (path: string) => string;
	/**
	 * The entry names inside the directory at `path`, following links — or,
	 * with `{ withFileTypes: true }`, its entries as literal
	 * {@link MemoryFileSystemDirent}s, as `readdirSync(p, { withFileTypes: true })`
	 * answers. Throws `ENOENT`/`ENOTDIR`/`ELOOP` with `syscall: "scandir"`.
	 *
	 * @remarks
	 * The directory itself is reached through links; its entries are not: a
	 * link inside it is reported as a link, never as its target's kind — the
	 * same dirents the promises port's `readdir` answers.
	 */
	readonly readDirectory: {
		(path: string): ReadonlyArray<string>;
		(path: string, options: { readonly withFileTypes: true }): ReadonlyArray<MemoryFileSystemDirent>;
	};
	/** Whether `path` resolves to a directory, following links — as `statSync(p).isDirectory()` does. */
	readonly isDirectory: (path: string) => boolean;
	/** `statSync`: follows links. Throws `ENOENT`/`ENOTDIR`/`ELOOP` with `syscall: "stat"`. */
	readonly stat: (path: string) => MemoryFileSystemPortStats;
	/** `lstatSync`: does not follow a final link. Throws `ENOENT`/`ENOTDIR`/`ELOOP` with `syscall: "lstat"`. */
	readonly lstat: (path: string) => MemoryFileSystemPortStats;
	/**
	 * `realpathSync`: the canonical path of `path`, every link in it resolved.
	 * Like `realpathSync`, the path is walked a component at a time: `.` is
	 * skipped and `..` takes the parent of what is resolved so far, so
	 * `link/..` is the parent of the link's target and `missing/..` throws
	 * `ENOENT`, while `file.txt/..` is the directory holding `file.txt` (the
	 * file exists, and `..` makes no syscall) even though `stat` of the same
	 * path fails `ENOTDIR`. A relative link target is appended unfolded, so its
	 * `..` applies after any link before it resolved. Under
	 * `pathStyle: "win32"` the path and each link target are folded lexically
	 * first instead, as node's win32 `realpathSync` does. Throws
	 * `ENOENT`/`ENOTDIR`/`ELOOP` from the step that failed, as the JS `realpathSync` does: `syscall: "lstat"` for a
	 * component that is missing or under a non-directory, `syscall: "stat"` for
	 * a symbolic link that does not resolve, and `path` the prefix being
	 * examined — links before it already resolved, so not always the caller's.
	 */
	readonly realPath: (path: string) => string;
	/**
	 * `readlinkSync`: the target text of the symbolic link at `path`, verbatim —
	 * possibly relative, possibly dangling, never resolved. Links in the parent
	 * are followed; the final one is not. Throws with `syscall: "readlink"`:
	 * `EINVAL` when `path` is not a link, `ENOENT`/`ENOTDIR`/`ELOOP` when it
	 * cannot be reached.
	 *
	 * @remarks
	 * The answer is stored text, not a volume path, so a `pathStyle: "win32"`
	 * port returns it as stored rather than respelling it.
	 */
	readonly readLink: (path: string) => string;
}

/**
 * The stats a {@link MemoryFileSystemSyncFileSystem} `stat`/`lstat` answers —
 * the `node:fs` `Stats` subset a port consumer reads.
 *
 * @public
 */
export interface MemoryFileSystemPortStats {
	/** Whether the entry is a regular file. */
	isFile(): boolean;
	/** Whether the entry is a directory. */
	isDirectory(): boolean;
	/** Whether the entry is a symbolic link (only ever true for `lstat`). */
	isSymbolicLink(): boolean;
	/** Whether the entry is a character device. */
	isCharacterDevice(): boolean;
	/** Whether the entry is a block device. */
	isBlockDevice(): boolean;
	/** Whether the entry is a FIFO (named pipe). */
	isFIFO(): boolean;
	/** Whether the entry is a socket. */
	isSocket(): boolean;
	/** The modification time as epoch milliseconds. */
	readonly mtimeMs: number;
	/** File byte length, symlink target UTF-8 byte length, or `0` for a directory or special entry. */
	readonly size: number;
	/**
	 * The device number: one constant for the whole volume, the `File.Info.dev`
	 * the `FileSystem` service reports. Two volumes answer the same number, so
	 * it does not tell entries of different volumes apart.
	 */
	readonly dev: number;
	/**
	 * The inode number of the entry reached, with the guarantees
	 * {@link MemoryFileSystemVolumeStat.ino} states: equal `dev` and `ino` mean
	 * the same entry. `stat` answers a link's target's and `lstat` the link's
	 * own.
	 */
	readonly ino: number;
}

/**
 * A directory entry as `readdir(path, { withFileTypes: true })` answers it.
 * Literal: a symbolic link is a symbolic link, never its target's kind.
 *
 * @public
 */
export interface MemoryFileSystemDirent {
	/** The entry name (not the path). */
	readonly name: string;
	/** Whether the entry is a regular file. */
	isFile(): boolean;
	/** Whether the entry is a directory. */
	isDirectory(): boolean;
	/** Whether the entry is a symbolic link. */
	isSymbolicLink(): boolean;
	/** Whether the entry is a character device. */
	isCharacterDevice(): boolean;
	/** Whether the entry is a block device. */
	isBlockDevice(): boolean;
	/** Whether the entry is a FIFO (named pipe). */
	isFIFO(): boolean;
	/** Whether the entry is a socket. */
	isSocket(): boolean;
}

/**
 * The read-only `node:fs/promises` subset an injected async walker needs, as
 * {@link MemoryFileSystem.promisesFileSystem} exposes it over a volume.
 *
 * @remarks
 * Same semantics and node-shaped rejections as
 * {@link MemoryFileSystemSyncFileSystem}: `stat` and `readFile` follow links,
 * `lstat` and dirents do not. Members are standalone functions, not methods:
 * pass them as callbacks without binding.
 *
 * @public
 */
export interface MemoryFileSystemPromisesFileSystem {
	/** The entry names inside the directory at `path`. */
	readdir(path: string): Promise<ReadonlyArray<string>>;
	/** The entries inside the directory at `path`, with their (literal) kinds. */
	readdir(path: string, options: { readonly withFileTypes: true }): Promise<ReadonlyArray<MemoryFileSystemDirent>>;
	/** `stat`: follows links. */
	stat(path: string): Promise<MemoryFileSystemPortStats>;
	/** `lstat`: does not follow a final link. */
	lstat(path: string): Promise<MemoryFileSystemPortStats>;
	/** The raw contents of the file at `path`, following links — node's Buffer-returning form. */
	readFile(path: string): Promise<Uint8Array>;
	/** The UTF-8 contents of the file at `path`, following links. */
	readFile(path: string, encoding: MemoryFileSystemReadFileEncoding): Promise<string>;
}

/**
 * The encodings `MemoryFileSystemPromisesFileSystem.readFile` accepts:
 * UTF-8, spelled either way, bare or as node's `{ encoding }` options object.
 *
 * @public
 */
export type MemoryFileSystemReadFileEncoding = "utf8" | "utf-8" | { readonly encoding: "utf8" | "utf-8" };

/**
 * Fault handlers for a {@link MemoryFileSystemPromisesFileSystem}: each may
 * return a replacement promise, throw (an errno built with
 * {@link MemoryFileSystem.errno}), or return `undefined` to delegate. A
 * handler that throws synchronously makes the call REJECT, as a real
 * `fs/promises` call does; it never throws at the call site.
 *
 * @public
 */
export type MemoryFileSystemPromisesFaults = {
	readonly [K in Exclude<keyof MemoryFileSystemPromisesFileSystem, "readdir" | "readFile">]?: (
		...args: Parameters<MemoryFileSystemPromisesFileSystem[K]>
	) => ReturnType<MemoryFileSystemPromisesFileSystem[K]> | undefined;
} & {
	/**
	 * Receives `options` as given; a replacement should match them (names
	 * without `withFileTypes`, dirents with it).
	 */
	readonly readdir?: (
		path: string,
		options?: { readonly withFileTypes: true },
	) => Promise<ReadonlyArray<string> | ReadonlyArray<MemoryFileSystemDirent>> | undefined;
	/** Receives `encoding` as given; a replacement should match it (bytes without, a string with). */
	readonly readFile?: (
		path: string,
		encoding?: MemoryFileSystemReadFileEncoding,
	) => Promise<Uint8Array | string> | undefined;
};

/**
 * A synchronously built memory volume with every view over it: the `FileSystem`
 * service, the inspection {@link MemoryFileSystemVolume}, a stable layer, the
 * two read-only ports, and synchronous mutators — for Promise-style suites
 * that never touch `Effect`.
 *
 * @remarks
 * All members share ONE volume. `layer` is a fixed value built over that
 * volume, so every `Effect.provide(handle.layer)` — in one program or many —
 * sees the same state; it is not rebuilt per provide.
 *
 * `sync` and `promises` are read-only views. Mutate through `write`, `mkdir`,
 * `remove` and `symlink`, which throw node-shaped errors (`code`, `syscall`,
 * `path`) on failure, as the `node:fs` calls they stand in for do.
 *
 * `write` and `symlink` create a parent only when it is ABSENT, so their
 * failures match the single node call they stand in for: writing under a
 * parent that is a file fails `ENOTDIR` (as `writeFileSync` does), while
 * `mkdir` — recursive, like `mkdirSync(p, { recursive: true })` — over an
 * existing file fails `EEXIST`. A contradictory seed fails the same way,
 * with node's syscall for the failing step (`mkdir`, `open`, `symlink`,
 * `chmod`, `chown`, `utime`).
 *
 * @public
 */
export interface MemoryFileSystemHandle {
	/** The `FileSystem` service over the volume. */
	readonly fileSystem: FileSystem.FileSystem;
	/** The synchronous inspection view of the same volume. */
	readonly volume: MemoryFileSystemVolume;
	/**
	 * Provides `FileSystem` (this volume, faulted when `options.faults` was
	 * given), {@link MemoryFileSystem.Volume} and `Path`; stable across
	 * provides. Unlike {@link MemoryFileSystem.layer} it includes `Path`, for
	 * Promise-style suites that never compose layers.
	 */
	readonly layer: Layer.Layer<FileSystem.FileSystem | MemoryFileSystemVolume | Path.Path>;
	/** The read-only `node:fs` sync port over the volume. */
	readonly sync: MemoryFileSystemSyncFileSystem;
	/** The read-only `node:fs/promises` port over the volume. */
	readonly promises: MemoryFileSystemPromisesFileSystem;
	/**
	 * The normalized `options.root` the handle was built with, or `undefined`.
	 * The mutators join a relative path to it.
	 *
	 * @remarks
	 * Seed keys and mutator paths join the root differently, on purpose. A
	 * seed key is plain data and joins LEXICALLY (`"../x"` under `/ws/repo` is
	 * `/ws/x`, whatever links exist). A mutator path is a filesystem call and
	 * is handed to the engine unnormalized, so `.` and `..` resolve AFTER
	 * following links, POSIX-style: with `/r/link` pointing at `/elsewhere/dir`,
	 * `write("link/../x")` lands at `/elsewhere/x`, exactly as
	 * `write("/r/link/../x")` and the host's `writeFileSync` do.
	 */
	readonly root: string | undefined;
	/**
	 * Read-only ports over the same volume with faults injected — the same
	 * machinery (and unknown-key `RangeError`) as
	 * {@link MemoryFileSystem.syncFileSystem} and
	 * {@link MemoryFileSystem.promisesFileSystem}. The handle's own `sync` and
	 * `promises` stay unfaulted, and `options.faults` never reaches them: it
	 * faults the `FileSystem` service only.
	 */
	readonly withFaults: (faults: {
		readonly sync?: MemoryFileSystemSyncFaults | undefined;
		readonly promises?: MemoryFileSystemPromisesFaults | undefined;
	}) => {
		readonly sync: MemoryFileSystemSyncFileSystem;
		readonly promises: MemoryFileSystemPromisesFileSystem;
	};
	/**
	 * Delivers one watch event to every live watcher whose watch covers `path`
	 * — the same matching a mutation's own event takes (the path itself, a
	 * direct child of a watched directory, any descendant of a recursive watch,
	 * an ancestor of the watched path).
	 *
	 * @remarks
	 * Synchronous and immediate; a watcher that is registered but not yet
	 * pulling buffers the event, so an event emitted after the watch's
	 * `onReady` is never lost. Nothing on the volume changes: the event is
	 * not checked against what exists. A relative `path` joins
	 * {@link MemoryFileSystemHandle.root} (or `/`), and the result is
	 * normalized lexically, since an event carries a plain path.
	 *
	 * Works under either {@link MemoryFileSystemOptions.watchEvents} mode;
	 * `"manual"` is what makes the emitted events the only ones.
	 */
	readonly emit: (path: string, event: FileSystem.WatchEvent["_tag"]) => void;
	/**
	 * The number of live watch subscriptions on the volume: a watch counts
	 * from the moment it is registered (when its `onReady` fires) until its
	 * stream ends or is interrupted.
	 */
	readonly watcherCount: () => number;
	/**
	 * Writes `content` at `path`, creating a missing parent. A relative `path`
	 * joins {@link MemoryFileSystemHandle.root} (or `/` without one).
	 */
	readonly write: (path: string, content: string | Uint8Array) => void;
	/** Creates the directory at `path` (recursively); a relative `path` joins the root. */
	readonly mkdir: (path: string) => void;
	/** Removes `path` (recursively); a relative `path` joins the root. */
	readonly remove: (path: string) => void;
	/**
	 * Creates a symbolic link at `path` pointing at `target`, creating a missing
	 * parent. A relative `path` joins the root; `target` is stored verbatim.
	 */
	readonly symlink: (target: string, path: string) => void;
}

/**
 * Fault handlers for a {@link MemoryFileSystemSyncFileSystem}: each receives
 * the real call arguments and may throw (an errno built with
 * {@link MemoryFileSystem.errno}), return a replacement, or return `undefined`
 * to delegate to the volume.
 *
 * @public
 */
export type MemoryFileSystemSyncFaults = {
	readonly [K in Exclude<keyof MemoryFileSystemSyncFileSystem, "readDirectory">]?: (
		...args: Parameters<MemoryFileSystemSyncFileSystem[K]>
	) => ReturnType<MemoryFileSystemSyncFileSystem[K]> | undefined;
} & {
	/**
	 * Receives `options` as given; a replacement should match them (names
	 * without `withFileTypes`, dirents with it).
	 */
	readonly readDirectory?: (
		path: string,
		options?: { readonly withFileTypes: true },
	) => ReadonlyArray<string> | ReadonlyArray<MemoryFileSystemDirent> | undefined;
};

/**
 * Options for a synchronous port built over a volume.
 *
 * @public
 */
export interface MemoryFileSystemPortOptions<Faults> {
	/** Handlers that intercept individual port members. */
	readonly faults?: Faults | undefined;
	/**
	 * How the port spells the paths it is given. `"posix"` (the default) hands
	 * them to the volume as they are. `"win32"` accepts Windows spellings for
	 * code driven by a win32 path implementation: backslashes become slashes
	 * and a drive-letter root `C:` maps onto the volume's top-level `/C:`
	 * directory, so `C:\repo\a.json` reads the file seeded at
	 * `/C:/repo/a.json`.
	 *
	 * @remarks
	 * Only the spelling is translated. The volume stays POSIX and
	 * case-sensitive unless built with `caseSensitive: false`; drive letters
	 * are not case-folded, and UNC paths are not modelled. Seed the volume
	 * under `/C:/…`. A thrown error carries the caller's own spelling in its
	 * `path` and message, and fault handlers receive the arguments as the
	 * caller gave them. The `FileSystem` service is unaffected: it stays POSIX.
	 *
	 * The one answer that is itself a path, the sync port's `realPath`, comes
	 * back in win32 spelling too, as node's win32 `realpath` answers:
	 * `C:\repo\link` resolves to `C:\repo\target`, and the drive root to `C:\`.
	 * The drive letter keeps the caller's casing (on a `caseSensitive: false`
	 * volume, `c:\repo` answers `c:\repo`) unless an absolute link target
	 * replaces the prefix, in which case the target's own spelling wins. A
	 * drive-less answer stays drive-less (`\out`): the port models no current
	 * drive. Every other answer (names, dirents, stats, contents) carries no
	 * path. That `realPath` folds `.` and `..` lexically, in the path and in
	 * each link target, as node's win32 `realpath` does, so `C:\repo\link\..`
	 * is `C:\repo` wherever `link` points.
	 *
	 * Edges, by construction of the spelling adapter: a drive-relative path
	 * such as `C:foo` has no root to map and stays the relative volume path
	 * `C:foo`; a UNC path `\\server\share` becomes `//server/share`, a
	 * volume path under `/server`, not a share; and a respelled error is
	 * rebuilt from its `code` and `syscall` alone, so any other field the
	 * original carried is dropped.
	 */
	readonly pathStyle?: "posix" | "win32" | undefined;
}

/**
 * A seed entry describing a file, optionally carrying its initial permission
 * mode, owner and modification time — built with `MemoryFileSystem.file`.
 *
 * @public
 */
export interface MemoryFileSystemSeedFile {
	readonly _tag: "MemoryFileSystemSeedFile";
	/** File contents; strings are UTF-8 encoded, `Uint8Array`s written verbatim. */
	readonly content: string | Uint8Array;
	/** Initial permission bits (defaults to the volume's `0o644`). */
	readonly mode?: number;
	/**
	 * Owning user id, an unsigned 32-bit integer (defaults to `0`). Recorded and
	 * readable through `stat`, never enforced.
	 */
	readonly uid?: number;
	/** Owning group id, as `uid`. */
	readonly gid?: number;
	/**
	 * Initial modification time as epoch milliseconds. Defaults to the volume's
	 * clock at seed time, which makes every seeded entry effectively
	 * simultaneous — set this when a test needs one file to read as older than
	 * another.
	 */
	readonly mtime?: number;
}

/**
 * A seed entry describing a directory — built with
 * `MemoryFileSystem.directory`. The only way a seed can express an *empty*
 * directory, and the way a directory receives an initial permission mode or
 * owner.
 *
 * @public
 */
export interface MemoryFileSystemSeedDirectory {
	readonly _tag: "MemoryFileSystemSeedDirectory";
	/** Initial permission bits (defaults to the volume's `0o755`). */
	readonly mode?: number;
	/**
	 * Owning user id, an unsigned 32-bit integer (defaults to `0`). Recorded and
	 * readable through `stat`, never enforced.
	 */
	readonly uid?: number;
	/** Owning group id, as `uid`. */
	readonly gid?: number;
}

/**
 * A seed entry describing a symbolic link — built with
 * `MemoryFileSystem.symlink`.
 *
 * @public
 */
export interface MemoryFileSystemSeedSymlink {
	readonly _tag: "MemoryFileSystemSeedSymlink";
	/** The link target, stored verbatim; it may dangle. */
	readonly target: string;
}

/**
 * A seed entry describing a character device, block device, FIFO or socket —
 * built with `MemoryFileSystem.special`.
 *
 * @remarks
 * Stat-only: `stat`/`lstat` report its type with size `0`, listings include
 * it, and links resolve to it, but every content operation on it fails with
 * errno `ENXIO` — nothing is ever read from or written to it. An exclusive
 * create (`wx`) onto it fails `EEXIST` first, as on the host.
 *
 * This is a deliberate divergence from a real host for every type but a
 * socket: a host's `/dev/null` opens, reads empty and accepts writes, and
 * opening a FIFO blocks until a peer arrives. Only opening a socket answers
 * `ENXIO`, and only on Linux (macOS answers errno 102). Code under test
 * that reads or writes a seeded device or FIFO fails here where the host
 * succeeds; give it a regular file, or answer it with an `open` fault.
 *
 * @public
 */
export interface MemoryFileSystemSeedSpecial {
	readonly _tag: "MemoryFileSystemSeedSpecial";
	/** Which special entry to create. */
	readonly type: MemoryFileSystemSpecialType;
	/** Initial permission bits (defaults to `0o644`). */
	readonly mode?: number;
	/**
	 * Owning user id, an unsigned 32-bit integer (defaults to `0`). Recorded and
	 * readable through `stat`, never enforced.
	 */
	readonly uid?: number;
	/** Owning group id, as `uid`. */
	readonly gid?: number;
	/** Modification time in epoch milliseconds (defaults to the volume's clock at seed time). */
	readonly mtime?: number;
}

/**
 * One value in a {@link MemoryFileSystemSeed}: plain file contents
 * (`string | Uint8Array`, unchanged from the original seed shape), or a tagged
 * entry describing a file with a mode, a directory, a symbolic link, or a
 * special entry (device, FIFO, socket).
 *
 * @public
 */
export type MemoryFileSystemSeedEntry =
	| string
	| Uint8Array
	| MemoryFileSystemSeedFile
	| MemoryFileSystemSeedDirectory
	| MemoryFileSystemSeedSymlink
	| MemoryFileSystemSeedSpecial;

/**
 * A volume seed: absolute POSIX paths mapped to seed entries.
 *
 * @remarks
 * Plain `string` values are UTF-8 encoded; `Uint8Array` values are written
 * verbatim. Tagged entries built with `MemoryFileSystem.file`,
 * `MemoryFileSystem.directory` and `MemoryFileSystem.symlink` let one
 * seed literal describe a whole tree — empty directories, symbolic links, and
 * initial permission modes included. Parent directories are created
 * recursively before each entry, so a seed never has to list them.
 *
 * Entries are applied in the seed's own key order; a symlink may target a path
 * seeded later (or never — dangling links are legal).
 *
 * @public
 */
export interface MemoryFileSystemSeed {
	readonly [path: string]: MemoryFileSystemSeedEntry;
}

/**
 * Options shared by every seeded constructor.
 *
 * @public
 */
export interface MemoryFileSystemOptions {
	/**
	 * An absolute directory the seed is rooted at. Seed keys are then relative
	 * to it, and the empty key `""` addresses the root itself. The root is
	 * normalized lexically (`//`, `.`, `..`) and is always created, even for an
	 * empty seed.
	 *
	 * @remarks
	 * The root is a join base, not a jail: a key is joined to it lexically, as
	 * `path.posix.join` does, so `"../extra/a.ts"` under `root: "/ws/repo"`
	 * lands at `/ws/extra/a.ts`. A handle's mutators join relative paths to it
	 * too, but UNNORMALIZED, so `.` and `..` resolve after links are followed
	 * (see {@link MemoryFileSystemHandle.root}). A relative root, or an
	 * absolute seed key alongside a root,
	 * is a typed `BadArgument` naming the offending value (`makeSync` throws
	 * `EINVAL` with it in the path slot).
	 */
	readonly root?: string | undefined;
	/**
	 * Whether path lookups are case-sensitive. Defaults to `true`; `false`
	 * models a case-insensitive, case-PRESERVING volume such as default APFS.
	 *
	 * @remarks
	 * Semantics are taken from a real APFS volume: a lookup in any spelling finds the stored entry, and
	 * listings, `paths()` and `snapshot()` keep the stored spelling. `realPath`
	 * keeps the QUERIED spelling (only a link's target text supplies its own),
	 * as the node adapter's `realPath` does. Renaming or `copyFile`-ing onto a
	 * differently-cased existing entry keeps the destination's stored spelling,
	 * while `copy` (unlink-then-create) takes the requested one; a case-only
	 * rename rekeys the entry. Folding is `toLowerCase` per UTF-16 unit, so a
	 * character whose case mapping changes length or is locale-specific (`İ`,
	 * `ß`) does not fold as a regex `i` flag would. Names are not
	 * Unicode-normalized unless `normalizationSensitive` is `false`; set both
	 * to `false` to model default APFS.
	 */
	readonly caseSensitive?: boolean | undefined;
	/**
	 * Whether path lookups tell canonically equivalent Unicode spellings apart.
	 * Defaults to `true`; `false` models a normalization-insensitive,
	 * normalization-PRESERVING volume such as APFS, where `café` composed
	 * (U+00E9) and decomposed (`e` + U+0301) are one name.
	 *
	 * @remarks
	 * Semantics are taken from real APFS volumes, case-insensitive and
	 * case-sensitive. Names compare by canonical decomposition (NFD):
	 * composed and decomposed accents, singletons such as the Angstrom sign,
	 * Hangul syllables and jamo, and combining-mark order all fold, while
	 * compatibility equivalents (a circled digit, a fullwidth letter) stay
	 * distinct. Every other rule is the case fold's: listings and snapshots
	 * keep the stored spelling, `realPath` keeps the queried one, a write,
	 * rename or `copyFile` onto an equivalent entry keeps its stored spelling,
	 * `copy` takes the requested one, a `glob` wildcard segment matches stored
	 * spellings byte for byte while a literal segment folds, and watch
	 * matching compares folded paths. A rename between two spellings of one
	 * entry respells it when `caseSensitive` is `false` and is a no-op when it
	 * is `true`, as on APFS's two variants. It composes with
	 * `caseSensitive: false`, case folded first.
	 */
	readonly normalizationSensitive?: boolean | undefined;
	/**
	 * Faults to inject into the built `FileSystem` — the same registration map
	 * (or factory) {@link MemoryFileSystem.makeFaulty} takes. The seed is
	 * written beneath the faults, and {@link MemoryFileSystem.Volume} inspects
	 * the raw volume, so a test can inject a failure and still assert on what
	 * actually landed.
	 *
	 * @remarks
	 * `FileSystem`-scoped: it does not reach a handle's `sync` or `promises`
	 * ports. Fault those with {@link MemoryFileSystemHandle.withFaults}.
	 */
	readonly faults?: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory | undefined;
	/**
	 * Observers for the built `FileSystem`: each receives the real call
	 * arguments, returns nothing, and the call always proceeds — a spy can
	 * never replace a call, whatever its handler returns.
	 *
	 * @remarks
	 * The intent-revealing form of a declining fault handler. A spy on an
	 * `Effect`-returning member runs at each EXECUTION (a retried effect is
	 * observed once per attempt), never when the effect is built; a spy on
	 * `stream`, `sink` or `watch` runs when the method is called. Spies run
	 * before `faults` on the same member, so a spy observes a call the fault
	 * then fails.
	 *
	 * Spies share the fault wrapper's rebuild through `FileSystem.make`, so
	 * they propagate into derived members exactly as faults do: a `writeFile`
	 * spy also observes every `writeFileString` call, `readFile` sees
	 * `readFileString`, `access` sees `exists`, and `open` sees `stream` and
	 * `sink`. A hand-rolled wrapper that spread the service and overrode one
	 * member only saw direct calls, so a count migrated from one can rise.
	 *
	 * Like `faults`, spies are `FileSystem`-scoped (a handle's ports and
	 * mutators are not observed), the seed is written beneath them, and an
	 * unknown key throws `RangeError` at construction.
	 *
	 * A spy observes; it must not throw. A throw is not swallowed: on an
	 * `Effect`-returning member it becomes a defect and the real call never
	 * runs, and on `stream`, `sink` or `watch` it propagates synchronously out
	 * of the method call.
	 */
	readonly spies?: MemoryFileSystemSpies | undefined;
	/**
	 * Whether the volume's own mutations publish watch events. `"automatic"`
	 * (the default) publishes them as they happen; `"manual"` publishes none,
	 * so a watcher sees only what a test delivers with
	 * {@link MemoryFileSystemHandle.emit}.
	 *
	 * @remarks
	 * For a suite that drives watch events explicitly: under `"automatic"` a
	 * write the code under test makes races the event the test meant to send.
	 * `emit` lives on the handle, so build the volume with
	 * {@link MemoryFileSystem.makeHandle} or {@link MemoryFileSystem.makeSync}
	 * to reach it; a layer built with `"manual"` simply never publishes.
	 */
	readonly watchEvents?: "automatic" | "manual" | undefined;
}

/**
 * Spy handlers for {@link MemoryFileSystemOptions.spies}: per member, an
 * observer receiving the real call arguments. The return value is ignored.
 *
 * @public
 */
export type MemoryFileSystemSpies = {
	readonly [Method in MemoryFileSystemFaultMethod]?: (...args: Parameters<FileSystem.FileSystem[Method]>) => void;
};

/**
 * One `FileSystem` member call as a {@link MemoryFileSystemRecorder} saw it:
 * the member, its real arguments, and the path arguments among them.
 *
 * @remarks
 * A union over every member, so narrowing on `method` types `args` as that
 * member's parameters. `paths` holds the path-valued arguments verbatim, as
 * the caller passed them, never normalized or resolved: one for most
 * members, both for `copy`, `copyFile`, `link`, `rename` and `symlink` (for
 * `symlink`, the target text first, then the link's path), for `glob` its
 * pattern strings (the input itself when it is one, the strings of an array
 * input, none for a `PathFilter`) and then `options.root` when given, and
 * `options.directory` when
 * given (else nothing) for the four `makeTemp*` members.
 *
 * @public
 */
export type MemoryFileSystemCall = {
	readonly [Method in MemoryFileSystemFaultMethod]: {
		readonly method: Method;
		readonly args: Parameters<FileSystem.FileSystem[Method]>;
		readonly paths: ReadonlyArray<string>;
	};
}[MemoryFileSystemFaultMethod];

/**
 * The callback {@link MemoryFileSystem.spiesWith} runs on every
 * `FileSystem` member call, and {@link MemoryFileSystemRecorderOptions.onCall}
 * runs before each call is recorded.
 *
 * @remarks
 * It receives the member's name, the path arguments among the call's
 * arguments — exactly the `paths` a {@link MemoryFileSystemCall} records, as
 * the caller spelled them — and the raw arguments. `args` is untyped per
 * member: a parameter list correlated with `method` would reject a callback
 * taking fewer than all three parameters, so when a test needs a member's
 * typed arguments it reads them from a {@link MemoryFileSystemRecorder}'s
 * `calls`, which narrow on `method`. Like any spy it runs before the
 * member's fault and per execution, and its return is ignored; a throw is
 * not swallowed (see {@link MemoryFileSystemOptions.spies}).
 *
 * @public
 */
export type MemoryFileSystemOnCall = (
	method: MemoryFileSystemFaultMethod,
	paths: ReadonlyArray<string>,
	args: ReadonlyArray<unknown>,
) => void;

/**
 * Options for {@link MemoryFileSystem.recorder}.
 *
 * @public
 */
export interface MemoryFileSystemRecorderOptions {
	/**
	 * Runs on every member call, before the call is appended to the trace —
	 * so a test can change the disk at a chosen call and still read the full
	 * trace afterwards. See {@link MemoryFileSystemOnCall}.
	 */
	readonly onCall?: MemoryFileSystemOnCall | undefined;
}

/**
 * A call trace over a `FileSystem`, built by
 * {@link MemoryFileSystem.recorder}: a spy on every member that appends one
 * {@link MemoryFileSystemCall} per execution.
 *
 * @remarks
 * Pass `spies` wherever memfs takes spies: `options.spies` on a memory
 * volume, or {@link MemoryFileSystem.makeSpied} and
 * {@link MemoryFileSystem.layerSpied} over any other `FileSystem`, the node
 * adapter included. The same assertions then run against either.
 *
 * Recording rides the spy wrapper, so a derived member records itself and
 * then the core members it runs through: `readFileString` is followed by
 * `readFile`, `exists` by `access`, `writeFileString` by `writeFile`, `glob`
 * by a `readDirectoryEntries` per directory it lists and a `stat` per
 * symbolic link it meets, and `stream` or `sink` (recorded when called) by
 * `open` (recorded when run). A core member records itself alone, because
 * what an implementation does beneath it never reaches the wrapper: a
 * `readFile` is one `readFile` entry and never an `open`, a `copy` is one
 * `copy`, and a scoped temp directory's removal at scope close is no
 * `remove`. A trace therefore shows every path the program touched through
 * the service, whichever spelling it used.
 *
 * A recording layer is two calls, and needs no helper of its own: build the
 * recorder, then hang its spies on the filesystem, with
 * `MemoryFileSystem.layerWith(seed, { spies: recorder.spies })` for a memory
 * volume or `MemoryFileSystem.layerSpied(recorder.spies)` over any other.
 * To run code at each call instead of keeping a trace, pass
 * `MemoryFileSystem.spiesWith(onCall)` in the same place. Under a second spy wrapper stacked outside it, the
 * derived member is the outer wrapper's own (rebuilt through
 * `FileSystem.make`), so this trace shows only the core calls: a `glob`
 * above it appears here as its `readDirectoryEntries` calls alone.
 *
 * @public
 */
export interface MemoryFileSystemRecorder {
	/** A spy on every `FileSystem` member, each appending to this trace. */
	readonly spies: MemoryFileSystemSpies;
	/** A copy of the calls recorded so far, oldest first. */
	readonly calls: ReadonlyArray<MemoryFileSystemCall>;
	/**
	 * The path arguments of the recorded calls, oldest first, from every
	 * member or only from the `methods` named.
	 */
	readonly paths: (...methods: ReadonlyArray<MemoryFileSystemFaultMethod>) => ReadonlyArray<string>;
	/** Forgets every call recorded so far. */
	readonly clear: () => void;
}

const engineOptions = (options: MemoryFileSystemOptions | undefined): internal.EngineOptions => ({
	caseSensitive: options?.caseSensitive ?? true,
	normalizationSensitive: options?.normalizationSensitive ?? true,
	automaticWatchEvents: options?.watchEvents !== "manual",
});

/**
 * The members of `FileSystem.FileSystem` that a fault handler can intercept:
 * every function-valued method, the `Stream`/`Sink`-returning trio (`stream`,
 * `sink`, `watch`) included. Only {@link MemoryFileSystem.failTimes} is
 * narrower — a transient fault substitutes a failing `Effect`, so it slots
 * into the `Effect`-returning methods alone.
 *
 * @public
 */
export type MemoryFileSystemFaultMethod = {
	[Method in keyof FileSystem.FileSystem]: FileSystem.FileSystem[Method] extends (...args: never) => unknown
		? Method
		: never;
}[keyof FileSystem.FileSystem];

/**
 * A fault handler for one `FileSystem` method. It receives the real call
 * arguments (path, mode, options…), so a fault can be path- or mode-specific.
 * Returning a value replaces the call — typically
 * `Effect.fail(PlatformError.systemError({...}))`, a `Stream`/`Sink` for the
 * `stream`/`sink`/`watch` members, though a canned success is equally valid;
 * returning `undefined` **declines**, delegating the call to the wrapped
 * filesystem. The return type is the method's own, so an injected failure is
 * constrained to the method's `PlatformError` channel — a bare `new Error`
 * does not typecheck. This delegate-by-default posture is the whole
 * difference from `FileSystem.layerNoop`, which denies unlisted methods.
 *
 * @public
 */
export type MemoryFileSystemFaultHandler<Method extends MemoryFileSystemFaultMethod> = (
	...args: Parameters<FileSystem.FileSystem[Method]>
) => ReturnType<FileSystem.FileSystem[Method]> | undefined;

/**
 * A transient fault built with {@link MemoryFileSystem.failTimes}: usable
 * anywhere a fault handler is, it fails a fixed number of calls with a given
 * `PlatformError` and then delegates forever after.
 *
 * @remarks
 * The countdown state is **armed per volume build** — see
 * {@link MemoryFileSystem.failTimes} for exactly when a counter is shared and
 * when it is re-armed.
 *
 * @public
 */
export interface MemoryFileSystemTransientFault {
	readonly _tag: "MemoryFileSystemTransientFault";
	/** How many calls fail before the fault starts delegating. */
	readonly times: number;
	/** The typed failure each of those calls fails with. */
	readonly error: PlatformError.PlatformError;
}

/**
 * A gated fault built with {@link MemoryFileSystem.gate}: usable as the fault
 * of any `Effect`-returning member, it holds each matching call until the
 * test opens it, then runs the real member.
 *
 * @remarks
 * A held call completes `arrived` and then awaits `release`; once `release`
 * is completed the held calls, and every later one, run the member they
 * intercepted, with its spies, and the faults beneath it, as if no gate were
 * there. Both Deferreds belong to the gate value, so they are shared by
 * every build that uses it and they stay completed. `times` is counted per
 * build, as {@link MemoryFileSystem.failTimes} is.
 *
 * The gate also observes every call to the member it is registered on,
 * whether it holds that call or not (a call outside `path` or `when`, past
 * `times`, or after `release` included): `calls`, `callsTo`, `peak` and
 * `arrivedWhileHolding` answer what an interleaving test asks (did the
 * calls arrive, on which path, how many ran at once, which started while
 * one was held),
 * with no loop of `Effect.yieldNow` turns and no hand-written slow double.
 * Like the
 * Deferreds they belong to the gate value, so they add up over every member
 * and build the gate is registered on, and nothing resets them: build a
 * fresh gate per test.
 *
 * @public
 */
export interface MemoryFileSystemGate {
	readonly _tag: "MemoryFileSystemGate";
	/** Completed by the first call the gate holds; await it to know the call is parked. */
	readonly arrived: Deferred.Deferred<void>;
	/** Complete it to let every held call, and every later one, run the real member. */
	readonly release: Deferred.Deferred<void>;
	/** Only a call with this path among its path arguments is held; every call when absent. */
	readonly path: string | undefined;
	/** Only a call this predicate accepts is held; every call when absent. */
	readonly when: ((paths: ReadonlyArray<string>, args: ReadonlyArray<unknown>) => boolean) | undefined;
	/** How many matching calls are held per build; every matching call before `release` when absent. */
	readonly times: number | undefined;
	/**
	 * How many calls reached the gated member, held or not. Assert a floor on
	 * it beside `peak` and `arrivedWhileHolding`: both also hold when the
	 * later calls never reached the member at all. It counts every call to the
	 * member on any path: {@link MemoryFileSystemGate.callsTo} counts one
	 * path's.
	 */
	readonly calls: number;
	/**
	 * How many calls reached the gated member with `path` among their path
	 * arguments, held or not, matched as the gate's own `path` option is (the
	 * path as the call spelled it). Like `calls` it is live, so read it before
	 * and after an event to show that the event reached the member for that
	 * path.
	 */
	readonly callsTo: (path: string) => number;
	/**
	 * The most calls to the gated member that were in flight at once: each
	 * counts from the moment it reaches the gate until the member it runs
	 * finishes, its time parked included. Read it after the calls settle to
	 * assert a concurrency limit, `1` for calls that must run one at a time.
	 */
	readonly peak: number;
	/**
	 * A copy of every call to the gated member that arrived while the gate held
	 * another one, oldest first: the call held first is never here, and a
	 * later call is, whether the gate then held it too or let it through. Read
	 * it after `release` to prove that a second call did not start while the
	 * first was parked: an empty list, which proves it only when the second
	 * call ran before the release (see {@link MemoryFileSystem.gate}).
	 *
	 * It records calls, not callers: code that calls the gated member several
	 * times adds an entry for each call that arrives while another is held, so
	 * assert an exact length only when each caller calls the member once.
	 */
	readonly arrivedWhileHolding: ReadonlyArray<MemoryFileSystemCall>;
}

/**
 * Options for {@link MemoryFileSystem.gate}. A call is held only when it
 * matches every option given.
 *
 * @public
 */
export interface MemoryFileSystemGateOptions {
	/**
	 * Hold only a call naming this path among its path arguments, compared
	 * verbatim as the caller spelled it: the `paths` a
	 * {@link MemoryFileSystemCall} records.
	 */
	readonly path?: string | undefined;
	/**
	 * Hold only a call this predicate accepts. It receives the call's path
	 * arguments and its raw arguments, at each execution, so it can read a flag
	 * the test flips to arm the gate after its setup has run.
	 */
	readonly when?: ((paths: ReadonlyArray<string>, args: ReadonlyArray<unknown>) => boolean) | undefined;
	/**
	 * Hold at most this many matching calls per build; later ones run at once
	 * even while `release` is pending. `1` parks one call and lets a second,
	 * overlapping one through. Absent, every matching call before `release` is
	 * held.
	 */
	readonly times?: number | undefined;
}

/**
 * An interleaved change: a fault value that never fails or replaces a call, but
 * changes the filesystem right before or right after it, as another process
 * could between two calls of the code under test. Built by
 * {@link MemoryFileSystem.interleave}.
 *
 * @public
 */
export interface MemoryFileSystemInterleave {
	readonly _tag: "MemoryFileSystemInterleave";
	/** The change, given the unfaulted filesystem beneath the faults. */
	readonly run: (fs: FileSystem.FileSystem) => Effect.Effect<unknown, unknown>;
	/** Which side of the call the change runs on. */
	readonly at: "before" | "after";
	/** Only a call with this path among its path arguments is matched; every call when absent. */
	readonly path: string | undefined;
	/** Only a call this predicate accepts is matched; every call when absent. */
	readonly when: ((paths: ReadonlyArray<string>, args: ReadonlyArray<unknown>) => boolean) | undefined;
	/** Which matching call is the first the change runs beside, per build: `1` for the first. */
	readonly nth: number;
	/** How many matching calls the change runs beside, per build. */
	readonly times: number;
	/** The mark that must have been made before a call is matched; none when absent. */
	readonly after?: { readonly marker: MemoryFileSystemMarker; readonly mark: number } | undefined;
	/**
	 * How many times the change has completed, over every build the value is
	 * registered on. Assert it: a change whose call never came leaves the race
	 * unstaged, and the test would pass without it.
	 */
	readonly ran: number;
}

/**
 * Options for {@link MemoryFileSystem.interleave}. The change runs beside a
 * call that matches every option given.
 *
 * @public
 */
export interface MemoryFileSystemInterleaveOptions {
	/**
	 * Match only a call naming this path among its path arguments, compared
	 * verbatim as the caller spelled it: the `paths` a
	 * {@link MemoryFileSystemCall} records.
	 */
	readonly path?: string | undefined;
	/**
	 * Match only a call this predicate accepts. It receives the call's path
	 * arguments and its raw arguments, at each execution, so it can read a flag
	 * the test flips to arm the change after its setup has run.
	 */
	readonly when?: ((paths: ReadonlyArray<string>, args: ReadonlyArray<unknown>) => boolean) | undefined;
	/**
	 * `"before"` (the default) runs the change first, so the call itself meets
	 * it. `"after"` runs it once the call has answered, so the call's answer is
	 * already out of date; it runs after a typed failure too.
	 */
	readonly at?: "before" | "after" | undefined;
	/**
	 * Start at this matching call, counted from `1` (the default) and afresh for
	 * each build. Use it when the code under test makes the same call more than
	 * once and the change belongs beside a later one.
	 */
	readonly nth?: number | undefined;
	/** Run beside at most this many matching calls per build, from `nth` on. Defaults to `1`. */
	readonly times?: number | undefined;
	/**
	 * Match only a call made once `marker` has been marked `mark` times (`1` when
	 * absent): "the first call after this point of the program".
	 *
	 * @remarks
	 * With it, `nth` and `times` count over every member the value is registered
	 * on together, not per member, so one value on several members still runs
	 * once. {@link MemoryFileSystem.onEveryCall} registers it on them all.
	 * Throws a `RangeError` when `mark` is not a positive integer.
	 */
	readonly after?: { readonly marker: MemoryFileSystemMarker; readonly mark?: number | undefined } | undefined;
}

/**
 * A point in a program a test can name, to arm a
 * {@link MemoryFileSystem.interleave} there. Built by
 * {@link MemoryFileSystem.marker}.
 *
 * @public
 */
export interface MemoryFileSystemMarker {
	/** Say that the program has reached the point. Synchronous, so a callback the code under test runs can call it. */
	readonly mark: () => void;
	/** How many times it has been marked. Nothing resets it, so make a fresh marker per test. */
	readonly marks: number;
}

/**
 * The fault registration map for {@link MemoryFileSystem.makeFaulty} and
 * {@link MemoryFileSystem.layerFaulty}: per intercepted method, either a
 * {@link MemoryFileSystemFaultHandler} or — on the `Effect`-returning methods
 * — a {@link MemoryFileSystemTransientFault}, a
 * {@link MemoryFileSystemGate} or a {@link MemoryFileSystemInterleave}. Methods absent from the map are never
 * intercepted.
 *
 * @public
 */
export type MemoryFileSystemFaults = {
	readonly [Method in MemoryFileSystemFaultMethod]?:
		| MemoryFileSystemFaultHandler<Method>
		| (Effect.Effect<never, PlatformError.PlatformError> extends ReturnType<FileSystem.FileSystem[Method]>
				? MemoryFileSystemTransientFault | MemoryFileSystemGate | MemoryFileSystemInterleave
				: never);
};

/**
 * A fault map of handlers only: per intercepted method, a
 * {@link MemoryFileSystemFaultHandler}, never a transient fault, a gate or an
 * interleave.
 * Assignable to {@link MemoryFileSystemFaults}, so it is accepted wherever a
 * fault map is.
 *
 * @remarks
 * Each member is a function, so code that holds such a map can call a member
 * directly and fall back to it from a fault of its own: "my fault for this
 * path, otherwise the rule". A member of a {@link MemoryFileSystemFaults} map
 * cannot be called that way, because it may be one of the other fault values.
 * {@link MemoryFileSystem.directoryWritePermission} answers this type.
 *
 * @public
 */
export type MemoryFileSystemFaultHandlers = {
	readonly [Method in MemoryFileSystemFaultMethod]?: MemoryFileSystemFaultHandler<Method>;
};

/**
 * The factory form of {@link MemoryFileSystemFaults}: called with the
 * filesystem being wrapped, it returns the fault map. Accepted wherever a
 * fault map is.
 *
 * @remarks
 * `base` is the UNFAULTED filesystem, so a handler can rewrite a call's
 * arguments and delegate — `stat: (path) => base.stat(fold(path))` — without
 * re-entering its own fault. A declining handler (`undefined`) still reaches
 * the same `base`. The factory runs once per volume build, so any
 * {@link MemoryFileSystem.failTimes} it creates is armed per build too.
 *
 * @public
 */
export type MemoryFileSystemFaultsFactory = (base: FileSystem.FileSystem) => MemoryFileSystemFaults;

/**
 * The override map for {@link MemoryFileSystem.wrapFile}: per member of a
 * `FileSystem.File`, a handler returning a replacement `Effect` or `undefined`
 * to delegate to the wrapped file, or a {@link MemoryFileSystemTransientFault}.
 *
 * @remarks
 * The methods (`seek`, `read`, `readAlloc`, `truncate`, `write`, `writeAll`)
 * take handlers receiving the real call arguments. `stat` and `sync` are
 * `Effect`-valued members rather than methods, so their handlers are thunks.
 * Every handler is consulted at each execution, never when the member is read.
 *
 * @public
 */
export type MemoryFileSystemFileFaults = {
	readonly [Member in "seek" | "read" | "readAlloc" | "truncate" | "write" | "writeAll"]?:
		| ((...args: Parameters<FileSystem.File[Member]>) => ReturnType<FileSystem.File[Member]> | undefined)
		| MemoryFileSystemTransientFault;
} & {
	readonly [Member in "stat" | "sync"]?: (() => FileSystem.File[Member] | undefined) | MemoryFileSystemTransientFault;
};

const handleContext = ({
	fileSystem,
	volume,
}: Pick<MemoryFileSystemHandle, "fileSystem" | "volume">): Context.Context<
	FileSystem.FileSystem | MemoryFileSystemVolume
> => Context.make(FileSystem.FileSystem, fileSystem).pipe(Context.add(MemoryFileSystem.Volume, volume));

// The one build path behind every seeded constructor: engine, seed (written
// beneath any faults), view, then the optional fault wrapper over the service.
// The mutators and ports use the RAW filesystem and view — they are setup and
// inspection, not the code under test.
const buildHandle = (
	seed: MemoryFileSystemSeed,
	options: MemoryFileSystemOptions | undefined,
): Effect.Effect<MemoryFileSystemHandle, PlatformError.PlatformError> =>
	Effect.gen(function* () {
		const engine = yield* internal.makeInspectableWith(engineOptions(options));
		const raw = engine.fileSystem;
		yield* seedWith(raw, seed, options, engine.makeSpecial);
		const volume = makeVolumeService(engine);
		const fileSystem =
			options?.faults === undefined && options?.spies === undefined
				? raw
				: wrapFaulty(raw, options.faults ?? {}, options.spies);
		// `seedWith` has already rejected a relative root, so this is the normalized join base.
		const root = options?.root === undefined ? undefined : normalizeAbsolute(options.root);
		// A mutator path: absolute as given; relative joined to the root (or to
		// "/" without one). The join is deliberately NOT normalized: the engine
		// resolves "." and ".." AFTER following links, POSIX-style, so
		// "link/../x" lands where the link leads — as the host and the absolute
		// spelling do. (Seed keys, by contrast, join lexically.) Errors still
		// report the caller's own path.
		const at = (path: string) => (path.startsWith("/") ? path : `${root ?? ""}/${path}`);
		const parentOf = (path: string) => path.slice(0, Math.max(1, path.lastIndexOf("/")));
		const sync = makeSyncFileSystem(volume);
		// Only creates a parent that is absent: an existing parent that is a file
		// must reach the write itself, which fails ENOTDIR as `writeFileSync` does
		// (a recursive mkdir over an existing file would say EEXIST instead).
		// Presence is checked with the port's `lstat`: intermediate links and
		// ".." resolve (so it agrees with the engine on an unnormalized path —
		// never the lexical view), but the FINAL component is not followed. A
		// dangling or looping link AS the parent is therefore present, so the
		// write itself fails ENOENT / ELOOP, as `writeFileSync` does — never a
		// mkdir over the link (EEXIST).
		const present = (path: string) => {
			try {
				sync.lstat(path);
				return true;
			} catch {
				return false;
			}
		};
		// errno fidelity: a recursive mkdir fails with an errno only when some component blocks
		// it — a non-directory, or a dangling or looping link HIGHER up (which
		// makes `lstat` of the parent fail too). The call that follows walks
		// the same component, so it is bound to fail on it: swallow the mkdir's
		// errno and let that call report node's own errno and syscall (ENOENT /
		// ELOOP / ENOTDIR on `open` or `symlink`, never the mkdir's).
		const ensureParent = (path: string) => {
			const parent = parentOf(path);
			return present(parent)
				? Effect.void
				: raw
						.makeDirectory(parent, { recursive: true })
						.pipe(
							Effect.catch((error) =>
								error.reason.cause instanceof ErrnoException ? Effect.void : Effect.fail(error),
							),
						);
		};
		// `mkdir` stands in for `mkdirSync(p, { recursive: true })`, whose walk
		// reports a dangling link EARLIER in the path as ENOENT; the engine
		// models the node adapter's callback `fs.mkdir`, which says ENOTDIR
		// there. The first component that does not resolve tells them apart:
		// ENOENT from it can only be a dangling link (mkdir -p creates anything
		// merely missing), while a file or a link through one answers ENOTDIR,
		// as `mkdirSync` does.
		const mkdirSync = (path: string) =>
			raw.makeDirectory(path, { recursive: true }).pipe(
				Effect.mapError((error) => {
					const cause = error.reason.cause;
					if (!(cause instanceof ErrnoException) || cause.code !== "ENOTDIR") return error;
					const pieces = path.split("/");
					for (let index = 1; index < pieces.length; index++) {
						const prefix = pieces.slice(0, index + 1).join("/");
						const resolved = resolvePath(volume, prefix === "" ? "/" : prefix);
						if ("code" in resolved) {
							return resolved.code === "ENOENT" ? errnoError("makeDirectory", path, "ENOENT") : error;
						}
					}
					return error;
				}),
			);
		const handle: MemoryFileSystemHandle = {
			fileSystem,
			volume,
			layer: Layer.merge(Layer.succeedContext(handleContext({ fileSystem, volume })), Path.layer),
			sync,
			promises: makePromisesFileSystem(volume),
			root,
			withFaults: (faults) => ({
				sync: MemoryFileSystem.syncFileSystem(volume, { faults: faults.sync }),
				promises: MemoryFileSystem.promisesFileSystem(volume, { faults: faults.promises }),
			}),
			emit: (path, event) => engine.emit([{ _tag: event, path: normalizeAbsolute(at(path)) }]),
			watcherCount: engine.watcherCount,
			write: (path, content) =>
				runMutation(
					Effect.andThen(
						ensureParent(at(path)),
						typeof content === "string" ? raw.writeFileString(at(path), content) : raw.writeFile(at(path), content),
					),
					"writeFile",
					path,
				),
			mkdir: (path) => runMutation(mkdirSync(at(path)), "makeDirectory", path),
			remove: (path) => runMutation(raw.remove(at(path), { recursive: true }), "remove", path),
			// Only the link's own path resolves against the root; the target text is stored verbatim.
			symlink: (target, path) =>
				runMutation(Effect.andThen(ensureParent(at(path)), raw.symlink(target, at(path))), "symlink", path),
		};
		return handle;
	});

/**
 * An in-memory implementation of core Effect's `FileSystem` service: an
 * isolated virtual POSIX volume — files, directories, symlinks, hard links,
 * open descriptors, temporary resources, globbing, watching — behind the
 * standard `FileSystem.FileSystem` key.
 *
 * @remarks
 * The founding contract is **honest absence**: reading, statting, or opening
 * (without a create flag) a path nothing seeded fails typed with a `NotFound`
 * `SystemError` — the volume never fabricates content for a path nothing
 * arranged.
 *
 * Behavioral notes shared by every constructor:
 *
 * - Each built filesystem is one isolated volume, and layer memoization is
 *   **per-build**: every `Effect.provide` of a layer value — even the same
 *   bound `const` — builds and re-seeds a fresh volume. Sharing one volume
 *   across several effects therefore requires one provide over one composed
 *   layer graph (compose with `Layer.provideMerge`, or a suite-boundary
 *   `layer(...)` block); within that one build, every consumer of the layer
 *   value sees the same volume, and `Layer.fresh` is how a consumer *inside*
 *   the same graph opts back out into its own volume. Across separate builds
 *   `Layer.fresh` has no role — separate provides already build separate
 *   volumes, so there is nothing to isolate.
 * - **Permission modes are metadata, never enforced.** Modes set by seeding,
 *   `chmod`, `makeDirectory` or `writeFile` are recorded faithfully and
 *   readable via `stat`, but no operation checks them: the volume models no
 *   process identity (no current user, no umask), so no read, write, traversal
 *   or removal ever fails `PermissionDenied` on its own. Likewise `access`
 *   checks existence only, deliberately ignoring its
 *   `readable`/`writable`/`ok` options. To exercise a permission-failure code
 *   path, inject the failure with `options.faults` on
 *   {@link MemoryFileSystem.layerWith} instead (or
 *   {@link MemoryFileSystem.layerFaulty} over any other filesystem).
 * - **Every entry has an owner, recorded and never enforced.** `stat` reports
 *   its `uid` and `gid`, both `0` until something sets them: a seed entry's
 *   `uid` and `gid`, or `chown`, which any caller may run. So code that
 *   compares a file's owner with the current user is tested by seeding a file
 *   that belongs to someone else.
 * - Relative paths resolve from the virtual root `/`: the `FileSystem`
 *   contract has no working-directory operation.
 * - Malformed input fails through the typed `PlatformError` channel, never as
 *   a defect; pathological directory or brace-nesting depth fails typed at the
 *   engine's nesting bound.
 * - **Failures take the shape `@effect/platform-node` gives them.** Each
 *   failure the real platform would raise carries the errno node reports as
 *   `reason.cause.code` (`ENOENT`, `EINVAL`, `ENOTEMPTY`, …), and its
 *   `_tag` is derived from that code by the node adapter's own mapping:
 *   `ENOENT` → `NotFound`, `EEXIST` → `AlreadyExists`,
 *   `EACCES`/`EPERM` → `PermissionDenied`, `EISDIR`/`ENOTDIR`/`ELOOP` →
 *   `BadResource`, `EBUSY` → `Busy`, `ENOTEMPTY` → `DirectoryNotEmpty`,
 *   every other code → `Unknown`. So `readLink` on a regular file fails
 *   `Unknown` with `EINVAL`, and renaming onto a non-empty directory, or
 *   removing one without `recursive`, fails `DirectoryNotEmpty` with
 *   `ENOTEMPTY`; an empty directory is removed without `recursive`, as the
 *   node adapter removes it. Match on `_tag` and `cause.code` exactly as you would
 *   against the node adapter. Unlike node's `ErrnoException`, an Effect
 *   failure's `cause` carries only `code` (and `path` for a path operation):
 *   no `errno` number, no `syscall` and no `dest`, and `reason.syscall` is
 *   never set. The thrown errors of the synchronous
 *   {@link MemoryFileSystem.syncFileSystem} port are the exception: they do
 *   carry `syscall`. Where Linux and macOS report different errnos the Linux
 *   one is modelled. Limits of
 *   the in-memory model itself (nesting depth, allocation) fail
 *   `BadResource` with no `cause`.
 *
 * @example
 * ```ts
 * import { MemoryFileSystem } from "@effected/memfs";
 * import { Effect, FileSystem } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const fs = yield* FileSystem.FileSystem;
 *   return yield* fs.readFileString("/repo/package.json");
 * });
 *
 * const SeededFs = MemoryFileSystem.layerWith({
 *   "/repo/package.json": `{ "name": "fixture" }`,
 *   "/repo/tools/build.sh": MemoryFileSystem.file("#!/bin/sh\n", { mode: 0o755 }),
 *   "/repo/.cache": MemoryFileSystem.directory(),
 *   "/repo/latest": MemoryFileSystem.symlink("/repo/package.json"),
 * });
 *
 * program.pipe(Effect.provide(SeededFs));
 * ```
 *
 * @public
 */
export class MemoryFileSystem {
	/**
	 * Builds a `FileSystem` service backed by a fresh, empty in-memory volume.
	 */
	static readonly make: Effect.Effect<FileSystem.FileSystem> = internal.make;

	/**
	 * Builds a `FileSystem` service backed by a fresh volume, optionally
	 * pre-populated from `seed` and configured by `options`.
	 *
	 * @remarks
	 * Fails typed when the seed contradicts itself — for example a file seeded
	 * at a path another entry needs as a directory, or a tagged entry carrying
	 * an invalid mode or owner id. Everything absent from the seed stays absent: reads of
	 * unseeded paths fail `NotFound`.
	 *
	 * With `options.faults`, the returned filesystem is the faulted one; the
	 * seed is written beneath the faults, never through them. Each call arms its
	 * own transient-fault counters.
	 *
	 * @param seed - Absolute POSIX paths mapped to seed entries (relative keys
	 *   when `options.root` is given). Defaults to an empty seed.
	 * @param options - See {@link MemoryFileSystemOptions}.
	 */
	static readonly makeWith = (
		seed: MemoryFileSystemSeed = {},
		options?: MemoryFileSystemOptions,
	): Effect.Effect<FileSystem.FileSystem, PlatformError.PlatformError> =>
		Effect.map(buildHandle(seed, options), (handle) => handle.fileSystem);

	/**
	 * Wraps an existing `FileSystem` so that registered faults can intercept
	 * calls, delegating everything else — and every declined call — to the
	 * wrapped filesystem.
	 *
	 * @remarks
	 * The pure core of {@link MemoryFileSystem.layerFaulty}; see there for the
	 * interception semantics. For a MEMORY volume with faults, pass
	 * `options.faults` to {@link MemoryFileSystem.makeWith} or
	 * {@link MemoryFileSystem.layerWith} instead. Reach for `makeFaulty` to
	 * decorate any other filesystem value by hand. Each call arms its own
	 * transient-fault counters.
	 *
	 * Fault keys are checked against the OWN enumerable function members of
	 * `base` (a `RangeError` names any other key). Every `FileSystem.make`-built
	 * service — memfs, the node adapter — has them; a class instance whose
	 * methods live on its prototype is rejected, so wrap such a value in
	 * `FileSystem.make({ ... })` first.
	 *
	 * @param base - The filesystem to wrap; any implementation works.
	 * @param faults - The fault registration map, or a
	 *   {@link MemoryFileSystemFaultsFactory} that builds it from the wrapped
	 *   filesystem.
	 */
	static readonly makeFaulty = (
		base: FileSystem.FileSystem,
		faults: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory,
	): FileSystem.FileSystem => wrapFaulty(base, faults);

	/**
	 * A layer that wraps whatever `FileSystem` is provided to it with fault
	 * interception: only methods registered in `faults` are intercepted, and a
	 * handler that declines (returns `undefined`) delegates to the wrapped
	 * filesystem — delegate-by-default, the opposite of `layerNoop`'s
	 * deny-by-default.
	 *
	 * @remarks
	 * `layerFaulty` decorates whatever `FileSystem` is provided to it — the
	 * node adapter, a hand-built double — and so leaves `FileSystem` in `R`.
	 * For a memory volume with faults, use
	 * `MemoryFileSystem.layerWith(seed, { faults })`, which is self-contained
	 * and also publishes {@link MemoryFileSystem.Volume} over the raw volume.
	 *
	 * Handlers receive the real call arguments, so a fault can key on the path
	 * or mode of one specific call. Injected failures should be genuine
	 * `PlatformError` values (`PlatformError.systemError` /
	 * `PlatformError.badArgument`) — that is what every real `FileSystem`
	 * implementation fails with, and tests asserting on the error channel
	 * depend on it.
	 *
	 * Delegate-by-default also makes this the supported way to build a **spy**:
	 * push the arguments somewhere, return `undefined`, and the recorded call
	 * still actually happens — assertions can run against both the recording
	 * and the volume's resulting state, and the double keeps working when the
	 * code under test grows a new method call, where a deny-by-default stub
	 * (`FileSystem.layerNoop`) only survives the exact calls its author
	 * anticipated.
	 *
	 * Interception scope: every function-valued method
	 * ({@link MemoryFileSystemFaultMethod}). Handlers on the Effect-returning
	 * methods are consulted at each *execution* — a retried effect re-consults
	 * its handler, which is what lets {@link MemoryFileSystem.failTimes} count
	 * `Effect.retry` attempts; handlers on `stream`, `sink` and `watch` are
	 * consulted when the method is called and return a replacement `Stream` or
	 * `Sink`. The derived members (`exists` from `access`, `readFileString`
	 * from `readFile`, `writeFileString` from `writeFile`, `stream` and `sink`
	 * from `open`) are re-derived over the intercepted core methods, so a
	 * fault on a core method propagates coherently into them — and each
	 * derived member remains directly interceptable in its own right.
	 *
	 * A parameterized layer factory: bind the result to a `const`. Transient
	 * counters ({@link MemoryFileSystem.failTimes}) are armed once per layer
	 * build — consumers within one provided layer graph share them, and a
	 * separate `Effect.provide` re-arms them.
	 *
	 * @example
	 * ```ts
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect, Layer, PlatformError } from "effect";
	 *
	 * const Volume = MemoryFileSystem.layerWith({ "/repo/src/a.ts": "export {}\n" });
	 *
	 * // chmod fails only when relocking (0o555/0o444); the unlock pass (0o755)
	 * // and every other method reach the real volume.
	 * const Faulty = MemoryFileSystem.layerFaulty({
	 *   chmod: (path, mode) =>
	 *     mode === 0o555 || mode === 0o444
	 *       ? Effect.fail(
	 *           PlatformError.systemError({
	 *             _tag: "PermissionDenied",
	 *             module: "FileSystem",
	 *             method: "chmod",
	 *             pathOrDescriptor: path,
	 *           }),
	 *         )
	 *       : undefined,
	 * }).pipe(Layer.provide(Volume));
	 * ```
	 *
	 * @param faults - The fault registration map, or a
	 *   {@link MemoryFileSystemFaultsFactory} that builds it from the wrapped
	 *   filesystem.
	 */
	static readonly layerFaulty = (
		faults: MemoryFileSystemFaults | MemoryFileSystemFaultsFactory,
	): Layer.Layer<FileSystem.FileSystem, never, FileSystem.FileSystem> =>
		Layer.effect(
			FileSystem.FileSystem,
			Effect.gen(function* () {
				const base = yield* FileSystem.FileSystem;
				return wrapFaulty(base, faults);
			}),
		);

	/**
	 * Wraps an existing `FileSystem` so that `spies` observe its calls; every
	 * call still reaches the wrapped filesystem.
	 *
	 * @remarks
	 * The pure core of {@link MemoryFileSystem.layerSpied}, and the same
	 * observers `options.spies` takes on a memory volume
	 * ({@link MemoryFileSystemOptions.spies} has the semantics: per execution,
	 * propagating into derived members, a throw is not swallowed). Use it to
	 * watch a filesystem memfs did not build — the node adapter over a real
	 * temp directory, where symlinks are the host's own. An unknown spy key
	 * throws `RangeError` at the call, checked as {@link MemoryFileSystem.makeFaulty}
	 * checks fault keys.
	 *
	 * Stacked spy wrappers see derived members differently: the outer wrapper
	 * rebuilds `glob`, `exists`, `readFileString`, `writeFileString`, `stream`
	 * and `sink` through `FileSystem.make` over the core members, so an outer
	 * spy sees `glob` while a spy (or recorder) on the filesystem beneath it
	 * sees only the `readDirectoryEntries` calls that `glob` becomes.
	 *
	 * @param base - The filesystem to observe; any implementation works.
	 * @param spies - The observers, typically a
	 *   {@link MemoryFileSystem.recorder}'s `spies`.
	 */
	static readonly makeSpied = (base: FileSystem.FileSystem, spies: MemoryFileSystemSpies): FileSystem.FileSystem =>
		wrapFaulty(base, {}, spies);

	/**
	 * A layer that wraps whatever `FileSystem` is provided to it so that
	 * `spies` observe its calls, leaving `FileSystem` in `R`.
	 *
	 * @remarks
	 * The real-disk counterpart of `MemoryFileSystem.layerWith(seed, { spies })`:
	 * provide the node adapter beneath it and a test proves which paths a
	 * program stat'ed, read or listed against real files and real symlinks.
	 * See {@link MemoryFileSystem.makeSpied}. To fault the same filesystem
	 * too, put {@link MemoryFileSystem.layerFaulty} outside it, so a spy still
	 * observes a call a fault declines; a call the fault replaces never
	 * reaches the spies beneath it. Spies stacked this way also differ on
	 * derived members: an outer `layerSpied` sees `glob`, while spies on the
	 * volume beneath see only the `readDirectoryEntries` calls `glob` becomes
	 * (see {@link MemoryFileSystem.makeSpied}).
	 *
	 * Which entries one call leaves is the same over every filesystem: a
	 * derived member, then the core member it runs through
	 * (`readFileString`, then `readFile`; never `open`, which only `stream`
	 * and `sink` reach). {@link MemoryFileSystemRecorder} lists them.
	 *
	 * A parameterized layer factory: bind the result to a `const`.
	 *
	 * @example
	 * ```ts
	 * import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Layer } from "effect";
	 *
	 * const recorder = MemoryFileSystem.recorder();
	 * const Recorded = MemoryFileSystem.layerSpied(recorder.spies).pipe(Layer.provide(NodeFileSystem.layer));
	 * // after the program runs under Recorded:
	 * // recorder.paths("stat", "lstat", "readFile", "readDirectory") lists what it touched
	 * ```
	 *
	 * @param spies - The observers, typically a
	 *   {@link MemoryFileSystem.recorder}'s `spies`.
	 */
	static readonly layerSpied = (
		spies: MemoryFileSystemSpies,
	): Layer.Layer<FileSystem.FileSystem, never, FileSystem.FileSystem> =>
		Layer.effect(
			FileSystem.FileSystem,
			Effect.gen(function* () {
				const base = yield* FileSystem.FileSystem;
				return wrapFaulty(base, {}, spies);
			}),
		);

	/**
	 * A fresh, empty call trace: a spy on every `FileSystem` member that
	 * records the member, its arguments and its path arguments.
	 *
	 * @remarks
	 * Hand its `spies` to `options.spies` for a memory volume or to
	 * {@link MemoryFileSystem.layerSpied} / {@link MemoryFileSystem.makeSpied}
	 * for any other filesystem; the trace reads the same either way, so a test
	 * can move between the volume and the real disk unchanged. Paths are
	 * recorded as the caller spelled them — on macOS a temp directory's
	 * `/var/...` is not its real `/private/var/...` — so compare against the
	 * spelling the program passes. See {@link MemoryFileSystemRecorder} for
	 * how derived members appear in the trace.
	 *
	 * @example
	 * ```ts
	 * import { assert, it } from "@effect/vitest";
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect, FileSystem } from "effect";
	 *
	 * it.effect("never reads the secret", () => {
	 *   const recorder = MemoryFileSystem.recorder();
	 *   return Effect.gen(function* () {
	 *     const fs = yield* FileSystem.FileSystem;
	 *     yield* fs.readFileString("/repo/a.txt");
	 *     assert.notInclude(recorder.paths(), "/repo/secret.txt");
	 *   }).pipe(
	 *     Effect.provide(
	 *       MemoryFileSystem.layerWith({ "/repo/a.txt": "a", "/repo/secret.txt": "s" }, { spies: recorder.spies }),
	 *     ),
	 *   );
	 * });
	 * ```
	 *
	 * @param options - `onCall` runs on every call before it is recorded; see
	 *   {@link MemoryFileSystemRecorderOptions}.
	 */
	static readonly recorder = (options?: MemoryFileSystemRecorderOptions): MemoryFileSystemRecorder =>
		makeRecorder(options);

	/**
	 * A spy on every `FileSystem` member, each running one `onCall` callback
	 * with the member's name, its path arguments and its raw arguments.
	 *
	 * @remarks
	 * The uniform-hook counterpart of {@link MemoryFileSystem.recorder}: where
	 * the recorder keeps a trace, this runs code at each call — typically to
	 * change the disk at a chosen call. The member list and the path
	 * extraction are the recorder's own, so `paths` is exactly what a
	 * {@link MemoryFileSystemCall} would record and no member is missed. Hand
	 * the result to `options.spies`, {@link MemoryFileSystem.makeSpied} or
	 * {@link MemoryFileSystem.layerSpied}. To both hook and record, pass
	 * `{ onCall }` to {@link MemoryFileSystem.recorder} instead.
	 *
	 * @example
	 * ```ts
	 * import { MemoryFileSystem } from "@effected/memfs";
	 *
	 * let realPaths = 0;
	 * const spies = MemoryFileSystem.spiesWith((method, paths) => {
	 *   if (method === "realPath" && ++realPaths === 3) {
	 *     // swap paths[0] for a link before the third realPath runs
	 *   }
	 * });
	 * const Hooked = MemoryFileSystem.layerSpied(spies);
	 * ```
	 *
	 * @param onCall - Runs on every member call; see {@link MemoryFileSystemOnCall}.
	 */
	static readonly spiesWith = (onCall: MemoryFileSystemOnCall): MemoryFileSystemSpies => makeSpiesWith(onCall);

	/**
	 * Decorates a `FileSystem.File` — typically one an `open` fault receives
	 * from the unfaulted filesystem — so a handler can replace one member and
	 * every other member forwards to the wrapped file.
	 *
	 * @remarks
	 * A memfs `File` is a class instance whose members live on its prototype,
	 * so spreading it copies none of them; this is the forwarder a hand-written
	 * decorator would otherwise spell member by member. Overrides follow the
	 * fault model: a handler receives the real arguments and returns a
	 * replacement `Effect` or `undefined` to delegate, and
	 * {@link MemoryFileSystem.failTimes} works on every member (armed per
	 * `wrapFile` call). Any `File` can be wrapped, not only a memory one.
	 *
	 * Members are intercepted independently: the wrapped file's own `writeAll`
	 * calls its own `write`, so a `write` override does not reach `writeAll` —
	 * override both, or `writeAll`, which is what core's derived `sink` writes
	 * through. To decorate every handle a filesystem opens, return the wrapped
	 * file from an `open` fault, using the factory form so the handler reaches
	 * the unfaulted `open`; the derived `stream` and `sink` then see it too.
	 *
	 * The descriptor an implementation carries as `fd`, which core's `File` does
	 * not declare, is forwarded when the wrapped file has one.
	 *
	 * An unknown override key throws `RangeError` at the call.
	 *
	 * @example
	 * ```ts
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect, PlatformError } from "effect";
	 *
	 * const full = (path: string) =>
	 *   PlatformError.systemError({ _tag: "Unknown", module: "FileSystem", method: "writeAll", pathOrDescriptor: path });
	 *
	 * // Every handle opened under /journal fails its writes; reads still work.
	 * const Volume = MemoryFileSystem.layerWith(
	 *   { "/journal": MemoryFileSystem.directory() },
	 *   {
	 *     faults: (base) => ({
	 *       open: (path, options) =>
	 *         Effect.map(base.open(path, options), (file) =>
	 *           path.startsWith("/journal/")
	 *             ? MemoryFileSystem.wrapFile(file, { writeAll: () => Effect.fail(full(path)) })
	 *             : file,
	 *         ),
	 *     }),
	 *   },
	 * );
	 * ```
	 *
	 * @param file - The file to decorate.
	 * @param overrides - Per-member handlers; see {@link MemoryFileSystemFileFaults}.
	 */
	static readonly wrapFile = (file: FileSystem.File, overrides: MemoryFileSystemFileFaults): FileSystem.File =>
		wrapFile(file, overrides);

	/**
	 * A transient fault: fails the first `times` intercepted calls with `error`,
	 * then delegates to the wrapped filesystem forever after — the shape a
	 * retry-policy test needs.
	 *
	 * @remarks
	 * Usable as any value of the fault registration map. The countdown is
	 * **armed per volume build**: each `makeFaulty` call — and each build of a
	 * `layerFaulty` layer or `options.faults` build — starts a fresh counter from
	 * `times`. Layer memoization is per-build, so consumers within one provided
	 * layer graph share one counter, while a separate `Effect.provide` of the
	 * same layer value re-arms it. In particular, a suite-boundary
	 * `@effect/vitest` `layer(...)` memoizes ONE build for the whole suite, so a
	 * transient fault declared there is consumed by whichever test runs first
	 * and later tests silently see it exhausted — declare the fault in a
	 * `Layer.fresh`-wrapped (or per-test-provided) layer instead.
	 *
	 * Transient faults slot into the `Effect`-returning methods only — the
	 * substitute is a failing `Effect`, which cannot stand in for the
	 * `Stream`/`Sink`-returning members (use a handler returning `Stream.fail`
	 * there instead).
	 *
	 * Throws a `RangeError` at construction when `times` is negative or not an
	 * integer — misuse is a wiring bug, matching `layerWith`'s posture on
	 * contradictory seeds, never runtime input.
	 *
	 * @example
	 * ```ts
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { PlatformError } from "effect";
	 *
	 * const flaky = MemoryFileSystem.layerWith(
	 *   { "/config.json": "{}" },
	 *   {
	 *     faults: {
	 *       readFileString: MemoryFileSystem.failTimes(
	 *         2,
	 *         PlatformError.systemError({
	 *           _tag: "Busy",
	 *           module: "FileSystem",
	 *           method: "readFileString",
	 *           pathOrDescriptor: "/config.json",
	 *         }),
	 *       ),
	 *     },
	 *   },
	 * );
	 * ```
	 *
	 * @param times - How many calls fail before delegation begins.
	 * @param error - The typed failure each of those calls fails with.
	 */
	static readonly failTimes = (times: number, error: PlatformError.PlatformError): MemoryFileSystemTransientFault => {
		if (!Number.isInteger(times) || times < 0) {
			throw new RangeError(`failTimes: times must be a non-negative integer, got ${String(times)}`);
		}
		return { _tag: "MemoryFileSystemTransientFault", times, error };
	};

	/**
	 * A gated fault: holds a matching call until the test opens the gate, then
	 * runs the real member — the latch an interleaving test stages instead of
	 * a count of `Effect.yieldNow` turns or a sleep.
	 *
	 * @remarks
	 * Register it as the fault of the member to hold, in any fault map:
	 * `options.faults` on a memory volume, {@link MemoryFileSystem.layerFaulty}
	 * or {@link MemoryFileSystem.makeFaulty}. A held call completes `arrived`,
	 * then waits for `release`. The test awaits `arrived` (the call is now
	 * parked), does what must happen while it is parked, and completes
	 * `release`; the call then runs the member it intercepted, so it reads and
	 * writes the volume for real. See {@link MemoryFileSystemGate}.
	 *
	 * It composes with the rest of the fault model: a spy on the same member
	 * (`options.spies`, a {@link MemoryFileSystem.recorder}) observes the call
	 * when it arrives, before it is held; a gate on a derived member
	 * (`readFileString`) runs, once released, through the core member and any
	 * fault on it (`readFile`); and a gate on a core member holds its derived
	 * ones too, so gating `readFile` holds `readFileString`. A held call that
	 * is interrupted stops waiting and never runs the member.
	 *
	 * Only the `Effect`-returning members take a gate. On `stream`, `sink` or
	 * `watch` it is rejected at the type level and with a `RangeError` at
	 * construction; gate `open`, which `stream` and `sink` run through.
	 *
	 * `calls`, `callsTo(path)`, `peak` and `arrivedWhileHolding` report what
	 * the gate saw: how many calls reached its member, in all and for one
	 * path, the most in flight at once, and each call that arrived while it
	 * held another. `times: 0` holds nothing, so such a gate only observes. A call
	 * that has not run yet when the test completes `release` is in neither, so
	 * an empty `arrivedWhileHolding` proves "did not start while held" only once
	 * the second call has had its chance: fork it with
	 * `Effect.forkChild(effect, { startImmediately: true })`, which returns only
	 * after the fiber reaches the gate or blocks, as the second example does. A
	 * plain fork may not have started by the release, and the empty record then
	 * passes with the code under test broken.
	 *
	 * Throws a `RangeError` when `times` is negative or not an integer.
	 *
	 * @example
	 * ```ts
	 * import { assert, it } from "@effect/vitest";
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Deferred, Effect, Fiber, FileSystem, Semaphore } from "effect";
	 *
	 * it.effect("a read parked at the gate has not finished", () => {
	 *   const gate = MemoryFileSystem.gate({ path: "/a.txt" });
	 *   return Effect.gen(function* () {
	 *     const fs = yield* FileSystem.FileSystem;
	 *     const read = yield* Effect.forkChild(fs.readFileString("/a.txt"));
	 *     yield* Deferred.await(gate.arrived);
	 *     assert.isUndefined(read.pollUnsafe());
	 *     yield* Deferred.succeed(gate.release, undefined);
	 *     assert.strictEqual(yield* Fiber.join(read), "a");
	 *   }).pipe(Effect.provide(MemoryFileSystem.layerWith({ "/a.txt": "a" }, { faults: { readFile: gate } })));
	 * });
	 *
	 * it.effect("two lookups never overlap", () => {
	 *   const gate = MemoryFileSystem.gate({ times: 1 });
	 *   return Effect.gen(function* () {
	 *     const fs = yield* FileSystem.FileSystem;
	 *     const lock = yield* Semaphore.make(1);
	 *     const lookup = lock.withPermits(1)(fs.realPath("/a.txt"));
	 *     // Each fork runs until it parks at the gate or blocks on the lock.
	 *     const first = yield* Effect.forkChild(lookup, { startImmediately: true });
	 *     const second = yield* Effect.forkChild(lookup, { startImmediately: true });
	 *     yield* Deferred.succeed(gate.release, undefined);
	 *     yield* Fiber.joinAll([first, second]);
	 *     // The second lookup reached realPath only after the first finished.
	 *     assert.deepStrictEqual(gate.arrivedWhileHolding, []);
	 *     assert.strictEqual(gate.peak, 1);
	 *     // Both lookups did reach realPath, so the two checks above mean something.
	 *     assert.strictEqual(gate.calls, 2);
	 *   }).pipe(Effect.provide(MemoryFileSystem.layerWith({ "/a.txt": "a" }, { faults: { realPath: gate } })));
	 * });
	 * ```
	 *
	 * @param options - Which calls to hold; see {@link MemoryFileSystemGateOptions}.
	 */
	static readonly gate = (options?: MemoryFileSystemGateOptions): MemoryFileSystemGate => makeGate(options);

	/**
	 * A change that lands between two filesystem calls: the double for "this
	 * path became a link after it was checked and before it was opened".
	 *
	 * @remarks
	 * Register it as the fault of the member the change must land beside, in any
	 * fault map: `options.faults` on a memory volume, or
	 * {@link MemoryFileSystem.layerFaulty} and {@link MemoryFileSystem.makeFaulty}
	 * over any other `FileSystem`, the node adapter over a real directory
	 * included. The intercepted call always runs for real. `run` gets the
	 * unfaulted filesystem beneath the faults, so nothing it calls is
	 * intercepted; over a real directory it can use that or the host's own `fs`.
	 *
	 * It runs once unless `times` says otherwise, and it needs no second fiber.
	 * Reach for {@link MemoryFileSystem.gate} instead when the code under test
	 * runs concurrently with itself and the test must hold a call open.
	 *
	 * Assert `ran` at the end. Without it, a test whose path or member never
	 * matched passes having staged nothing. A change that fails is a defect, for
	 * the same reason.
	 *
	 * One member takes one fault. To change the filesystem on both sides of a
	 * single call, wrap twice with {@link MemoryFileSystem.makeFaulty}.
	 *
	 * Only the `Effect`-returning members take one. On `stream`, `sink` or
	 * `watch` it is rejected at the type level and with a `RangeError` at
	 * construction; `stream` and `sink` run through `open`. Throws a `RangeError`
	 * when `times` is negative or not an integer, or `nth` is not a positive
	 * integer.
	 *
	 * @example
	 * ```ts
	 * import { assert, it } from "@effect/vitest";
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect, FileSystem } from "effect";
	 *
	 * it.effect("a link swapped in after the check is what gets read", () => {
	 *   const swap = MemoryFileSystem.interleave(
	 *     (fs) => fs.remove("/root/a.md").pipe(Effect.andThen(fs.symlink("/outside/a.md", "/root/a.md"))),
	 *     { path: "/root/a.md" },
	 *   );
	 *   return Effect.gen(function* () {
	 *     const fs = yield* FileSystem.FileSystem;
	 *     assert.strictEqual((yield* fs.lstat("/root/a.md")).type, "File");
	 *     assert.strictEqual(yield* fs.readFileString("/root/a.md"), "OUTSIDE");
	 *     assert.strictEqual(swap.ran, 1);
	 *   }).pipe(
	 *     Effect.provide(
	 *       MemoryFileSystem.layerWith({ "/root/a.md": "a", "/outside/a.md": "OUTSIDE" }, { faults: { readFile: swap } }),
	 *     ),
	 *   );
	 * });
	 * ```
	 *
	 * @param run - The change to make.
	 * @param options - Which call it runs beside, and on which side; see
	 *   {@link MemoryFileSystemInterleaveOptions}.
	 */
	static readonly interleave = (
		run: (fs: FileSystem.FileSystem) => Effect.Effect<unknown, unknown>,
		options?: MemoryFileSystemInterleaveOptions,
	): MemoryFileSystemInterleave => makeInterleave(run, options);

	/**
	 * A marker that arms an {@link MemoryFileSystem.interleave} from a point in the
	 * program, for a change that belongs after a phase and not beside a call the
	 * test can name.
	 *
	 * @remarks
	 * Call `mark()` where the phase ends: in the test between two effects, in a
	 * callback the code under test takes, or as a span of it ends (the `onEnd` of
	 * `SpanCapture`, from `@effected/plugin/testing`). Pass the marker as the
	 * interleave's `after`, and register the interleave on every member with
	 * {@link MemoryFileSystem.onEveryCall}, so the test need not know which
	 * call comes first after it. Assert the interleave's `ran`: it stays `0` when
	 * the mark was never made or no call followed it.
	 *
	 * @example
	 * ```ts
	 * import { assert, it } from "@effect/vitest";
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect, FileSystem } from "effect";
	 *
	 * it.effect("a file removed right after the plan is not found by the first call that acts on it", () => {
	 *   const planned = MemoryFileSystem.marker();
	 *   const gone = MemoryFileSystem.interleave((fs) => fs.remove("/a.md"), { after: { marker: planned } });
	 *   return Effect.gen(function* () {
	 *     const fs = yield* FileSystem.FileSystem;
	 *     assert.isTrue(yield* fs.exists("/a.md")); // the plan
	 *     planned.mark();
	 *     const error = yield* Effect.flip(fs.readFileString("/a.md"));
	 *     assert.strictEqual(error.reason._tag, "NotFound");
	 *     assert.strictEqual(gone.ran, 1);
	 *   }).pipe(
	 *     Effect.provide(
	 *       MemoryFileSystem.layerWith({ "/a.md": "a" }, { faults: MemoryFileSystem.onEveryCall(gone) }),
	 *     ),
	 *   );
	 * });
	 * ```
	 */
	static readonly marker = (): MemoryFileSystemMarker => makeMarker();

	/**
	 * A fault map with one {@link MemoryFileSystem.interleave} on every member
	 * that answers an `Effect`, for a change that must land beside the next call
	 * whatever it is.
	 *
	 * @remarks
	 * A derived member (`exists`, `readFileString`, `glob`, `stream` and the like)
	 * is reached through the call it makes, so it is matched once. `watch` answers
	 * a `Stream` and takes no interleave. The change runs on the side of the call
	 * its own `at` says, which is before it by default.
	 *
	 * Give the interleave an `after`. Without one, `nth` and `times` count per
	 * member, so the change runs once beside each member that is called.
	 *
	 * @param interleave - The change to register.
	 */
	static readonly onEveryCall = (interleave: MemoryFileSystemInterleave): MemoryFileSystemFaults =>
		onEveryCall(interleave);

	/**
	 * A fault handler that fails its member as a DEFECT (`Effect.die`) rather
	 * than a typed `PlatformError`.
	 *
	 * @remarks
	 * The two are not interchangeable to the code under test. A caller's
	 * defensive `Effect.catch` absorbs a typed failure and cannot absorb a
	 * defect, so a suite that injects a typed fault passes while the real code
	 * path dies. Core's `FileSystem.layerNoop` splits its unstubbed members
	 * three ways: typed `NotFound` for most, silent success for `exists`
	 * (`false`) and `remove`, and a defect for the five `make*` members
	 * (`makeDirectory`, `makeTempDirectory`, `makeTempDirectoryScoped`,
	 * `makeTempFile`, `makeTempFileScoped`). `failTimes` or an
	 * `Effect.fail` handler models the first arm, a handler returning
	 * `Effect.succeed(...)` models the second, and `die` models the third.
	 *
	 * Usable on any `Effect`-returning member; it is not assignable to the lazy
	 * members, whose handlers return their own type: `Stream.die` for `stream`
	 * and `watch`, `Sink.die` for `sink`.
	 *
	 * @example
	 * ```ts
	 * import { MemoryFileSystem } from "@effected/memfs";
	 *
	 * const layer = MemoryFileSystem.layerWith(undefined, {
	 *   faults: { makeDirectory: MemoryFileSystem.die(new Error("makeDirectory is not stubbed")) },
	 * });
	 * ```
	 *
	 * @param defect - The defect every intercepted call dies with.
	 */
	static readonly die =
		(defect: unknown): (() => Effect.Effect<never>) =>
		() =>
			Effect.die(defect);

	/**
	 * A fault factory that applies POSIX's directory write rule: an entry is
	 * added to or removed from a directory only when the directory's owner
	 * write bit (`0o200`) is set. Anything else fails `PermissionDenied` with
	 * errno `EACCES`, as the host answers.
	 *
	 * @remarks
	 * The volume itself never enforces a mode (see the class notes), so a
	 * program that must survive a read-only directory, such as a tree a build
	 * left `0o555`, has nothing to fail against. Pass this as `faults` and it
	 * does, with no other change to the volume: a test that leaves it out sees
	 * exactly the volume it saw before. It is a fault factory and not a volume
	 * option because the volume models no process identity: it reads the
	 * owner bit only, as if every entry belonged to the caller, and nothing is
	 * exempt the way root is on a host.
	 *
	 * What it checks, each against the directory that would gain or lose the
	 * entry (the parent, folded lexically from the volume root):
	 *
	 * - `remove`: the parent of an entry that is there. With `recursive`, also
	 *   every directory in the tree that holds an entry (links are not
	 *   followed), naming the first entry it could not unlink. The refusal
	 *   comes before anything is removed, where a host may remove part of the
	 *   tree first. A missing path is not checked, so `force` still succeeds.
	 * - `rename`: both parents, when the source is there.
	 * - `makeDirectory`: the parent, or with `recursive` the deepest directory
	 *   already there, when the path is absent.
	 * - `writeFile` and `open` with a creating flag (any `w` or `a` form),
	 *   `symlink`, `link` and `copyFile`: the parent of the new entry, when the
	 *   path is absent. Writing to a file already there needs no write on its
	 *   directory, so it is not checked.
	 * - `makeTempDirectory`, `makeTempFile` and their `Scoped` forms: the
	 *   `directory` option, `/tmp` by default.
	 *
	 * An entry already there is never refused for the directory's sake, so
	 * `makeDirectory` of an existing path still fails `EEXIST`. Nothing else is
	 * checked: `copy` delegates unchecked, file modes stay metadata, and a
	 * directory's read and search bits are not consulted. A path the volume
	 * must reject (empty, or holding a NUL byte) is passed through, so its own
	 * error wins. Derived members follow their core member, so
	 * `writeFileString` is checked through `writeFile`.
	 *
	 * Every case is run against the real filesystem too, where the kernel
	 * enforces the rule, so the two answer alike. The error names the path the
	 * refusal concerns: for a two-path call, the side whose directory refused.
	 *
	 * To combine it with faults of your own, spread it in a factory:
	 * `(base) => ({ ...MemoryFileSystem.directoryWritePermission(base), readFile: … })`.
	 * A key you set replaces the one it set. It answers
	 * {@link MemoryFileSystemFaultHandlers}, whose members are all functions,
	 * so a fault of your own on a member it also checks can fall back to the
	 * rule by calling it:
	 *
	 * ```ts
	 * const faults = (base: FileSystem.FileSystem): MemoryFileSystemFaultHandlers => {
	 *   const rule = MemoryFileSystem.directoryWritePermission(base);
	 *   return {
	 *     ...rule,
	 *     remove: (path, options) => (path === "/busy" ? Effect.fail(busy) : rule.remove?.(path, options)),
	 *   };
	 * };
	 * ```
	 *
	 * Each of its handlers runs the call on `base` itself once the rule
	 * passes, so it never declines: a fallback to it is the checked call.
	 *
	 * @example
	 * ```ts
	 * import { assert, it } from "@effect/vitest";
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect, FileSystem } from "effect";
	 *
	 * it.effect("a file under a 0555 directory cannot be removed", () =>
	 *   Effect.gen(function* () {
	 *     const fs = yield* FileSystem.FileSystem;
	 *     const error = yield* Effect.flip(fs.remove("/locked/go.mod"));
	 *     assert.strictEqual(error.reason._tag, "PermissionDenied");
	 *     yield* fs.chmod("/locked", 0o755);
	 *     yield* fs.remove("/locked/go.mod");
	 *   }).pipe(
	 *     Effect.provide(
	 *       MemoryFileSystem.layerWith(
	 *         { "/locked/go.mod": "module x", "/locked": MemoryFileSystem.directory({ mode: 0o555 }) },
	 *         { faults: MemoryFileSystem.directoryWritePermission },
	 *       ),
	 *     ),
	 *   ),
	 * );
	 * ```
	 */
	static readonly directoryWritePermission: (base: FileSystem.FileSystem) => MemoryFileSystemFaultHandlers =
		directoryWriteFaults;

	/**
	 * A seed entry for a file, optionally carrying its initial permission mode,
	 * owner and modification time.
	 *
	 * @remarks
	 * `MemoryFileSystem.file(content)` is equivalent to seeding `content`
	 * directly; the tagged form exists for its options. Modes and owners are
	 * recorded and readable via `stat`, never enforced (see the class notes).
	 *
	 * @param content - File contents; strings are UTF-8 encoded.
	 * @param options - `mode`: initial permission bits (default `0o644`);
	 *   `uid`, `gid`: owning user and group ids (default `0`); `mtime`:
	 *   modification time in epoch milliseconds.
	 */
	static readonly file = (
		content: string | Uint8Array,
		options?: {
			readonly mode?: number | undefined;
			readonly uid?: number | undefined;
			readonly gid?: number | undefined;
			readonly mtime?: number | undefined;
		},
	): MemoryFileSystemSeedFile => ({
		_tag: "MemoryFileSystemSeedFile",
		content,
		...(options?.mode !== undefined ? { mode: options.mode } : {}),
		...(options?.uid !== undefined ? { uid: options.uid } : {}),
		...(options?.gid !== undefined ? { gid: options.gid } : {}),
		...(options?.mtime !== undefined ? { mtime: options.mtime } : {}),
	});

	/**
	 * A seed entry for a directory — the way a seed expresses an *empty*
	 * directory, or one with an initial permission mode or owner.
	 *
	 * @remarks
	 * The mode and owner also apply when the directory already exists at seeding
	 * time (for example, created implicitly as an earlier entry's parent). Both
	 * are recorded and readable via `stat`, never enforced (see the class notes).
	 *
	 * @param options - `mode`: initial permission bits (default `0o755`);
	 *   `uid`, `gid`: owning user and group ids (default `0`).
	 */
	static readonly directory = (options?: {
		readonly mode?: number | undefined;
		readonly uid?: number | undefined;
		readonly gid?: number | undefined;
	}): MemoryFileSystemSeedDirectory => ({
		_tag: "MemoryFileSystemSeedDirectory",
		...(options?.mode !== undefined ? { mode: options.mode } : {}),
		...(options?.uid !== undefined ? { uid: options.uid } : {}),
		...(options?.gid !== undefined ? { gid: options.gid } : {}),
	});

	/**
	 * A seed entry for a symbolic link to `target`.
	 *
	 * @remarks
	 * The target is stored verbatim and resolved lazily on traversal, exactly
	 * like `fs.symlink` — it may point at a path seeded later, or dangle.
	 *
	 * @param target - The link target path.
	 */
	static readonly symlink = (target: string): MemoryFileSystemSeedSymlink => ({
		_tag: "MemoryFileSystemSeedSymlink",
		target,
	});

	/**
	 * A seed entry for a character device, block device, FIFO or socket.
	 *
	 * @remarks
	 * Stat-only, so a test can seed what a real tree holds — `/dev/null`, a
	 * named pipe, a socket — without inventing content for it. `stat`/`lstat`
	 * report its `type` with size `0`, `readDirectory` and
	 * `readDirectoryEntries` list it, a symbolic link resolves to it through
	 * `stat` and `realPath`, and it can be renamed, removed or hard-linked like
	 * a file. Every content operation on it fails typed with errno `ENXIO`
	 * (reason `Unknown`, the code on `cause.code`, as the node adapter maps
	 * it): `open` with any flag but an exclusive create, `readFile`,
	 * `writeFile`, `truncate`, `copyFile` from or onto it, and `copy` of it.
	 * An exclusive create (`open` or `writeFile` with flag `wx`) checks
	 * existence first and fails `EEXIST` (reason `AlreadyExists`), as the host
	 * does for any entry, so an exclusive-create lock sees it as taken. The ports report it through
	 * `isCharacterDevice`/`isBlockDevice`/`isFIFO`/`isSocket`, with `isFile`,
	 * `isDirectory` and `isSymbolicLink` all `false`, and their `readFile`
	 * throws `ENXIO` with `syscall: "open"`. The volume view's `lstat` reports
	 * kind `"special"`; `snapshot` and `paths` list regular files only, so they
	 * omit it.
	 *
	 * `ENXIO` is a deliberate divergence from a real host for every type but a
	 * socket: a host's `/dev/null` opens, reads empty and accepts writes, and
	 * opening a FIFO blocks until a peer arrives. Only opening a socket answers
	 * `ENXIO`, and only on Linux (macOS answers errno 102). Code under test that
	 * reads or writes a seeded device or FIFO fails here where the host
	 * succeeds; give it a regular file, or answer it with an `open` fault.
	 *
	 * @param type - Which special entry to create.
	 * @param options - `mode`: initial permission bits (default `0o644`);
	 *   `uid`, `gid`: owning user and group ids (default `0`); `mtime`:
	 *   modification time in epoch milliseconds.
	 */
	static readonly special = (
		type: MemoryFileSystemSpecialType,
		options?: {
			readonly mode?: number | undefined;
			readonly uid?: number | undefined;
			readonly gid?: number | undefined;
			readonly mtime?: number | undefined;
		},
	): MemoryFileSystemSeedSpecial => ({
		_tag: "MemoryFileSystemSeedSpecial",
		type,
		...(options?.mode !== undefined ? { mode: options.mode } : {}),
		...(options?.uid !== undefined ? { uid: options.uid } : {}),
		...(options?.gid !== undefined ? { gid: options.gid } : {}),
		...(options?.mtime !== undefined ? { mtime: options.mtime } : {}),
	});

	/**
	 * Provides `FileSystem.FileSystem` backed by a fresh, empty volume, and
	 * {@link MemoryFileSystem.Volume} inspecting it.
	 *
	 * @remarks
	 * Layer memoization is per-build: consumers within one provided layer graph
	 * share one volume; each separate `Effect.provide` builds a new one. The
	 * extra `Volume` service is harmless where only `FileSystem` is needed — a
	 * layer providing more is assignable to `Layer<FileSystem.FileSystem>`.
	 */
	static readonly layer: Layer.Layer<FileSystem.FileSystem | MemoryFileSystemVolume> = Layer.effectContext(
		Effect.map(Effect.orDie(buildHandle({}, undefined)), handleContext),
	);

	/**
	 * Provides a `FileSystem` whose every member dies, for proving that a
	 * program touches no file at all.
	 *
	 * @remarks
	 * Each member, the derived ones (`exists`, `glob`, `readFileString`,
	 * `writeFileString`, `stream`, `sink`) and `watch` included, dies with an
	 * `Error` whose message names the member and the call's path arguments
	 * (a read of `/a.txt` dies with
	 * `FileSystem.readFileString was called with "/a.txt"` in it). The
	 * `Effect`-returning members die when run; `stream`, `watch` and `sink` die
	 * when their stream or sink runs. A defect is not a typed failure, so a
	 * defensive `Effect.catch` or `Effect.orElse` in the code under test cannot
	 * turn the call into a pass.
	 *
	 * Not `FileSystem.layerNoop({})`: its unstubbed members answer three ways,
	 * and two of them pass silently — `exists` succeeds with `false` and
	 * `remove` succeeds — while the rest fail typed `NotFound`, which the code
	 * under test may catch. A "reads nothing" proof over it stays green while
	 * the program probes and deletes. To allow some members and forbid the
	 * rest, use a memory volume and fault the forbidden ones with
	 * {@link MemoryFileSystem.die}; to see what a program did touch, record it
	 * with {@link MemoryFileSystem.recorder}.
	 *
	 * A plain layer value, not a factory: it holds no state, so one value
	 * serves every test. It provides `FileSystem` alone, no
	 * {@link MemoryFileSystem.Volume}.
	 *
	 * @example
	 * ```ts
	 * import { assert, it } from "@effect/vitest";
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect, Exit } from "effect";
	 *
	 * // The program under test: it must answer without the filesystem.
	 * const loadDefaults = Effect.succeed({ indent: 2 });
	 *
	 * it.effect("resolves the default config without reading a file", () =>
	 *   Effect.gen(function* () {
	 *     const exit = yield* Effect.exit(loadDefaults);
	 *     assert.isTrue(Exit.isSuccess(exit));
	 *   }).pipe(Effect.provide(MemoryFileSystem.layerDying)),
	 * );
	 * ```
	 */
	static readonly layerDying: Layer.Layer<FileSystem.FileSystem> = Layer.succeed(
		FileSystem.FileSystem,
		dyingFileSystem,
	);

	/**
	 * Provides `FileSystem.FileSystem` backed by a fresh volume pre-populated
	 * from `seed`.
	 *
	 * @remarks
	 * A parameterized layer factory mints a fresh reference per call — bind the
	 * result to a `const` and reuse it rather than calling `layerWith(...)` at
	 * each composition site.
	 *
	 * Layer memoization is **per-build**, not per-value: each separate
	 * `Effect.provide` of the bound `const` builds — and re-seeds — its own
	 * volume, so a write in one provide is invisible to the next. To share one
	 * volume across several effects, run them under a single provide of one
	 * composed layer graph; within that build every consumer of the `const`
	 * sees the same volume (and `Layer.fresh` is how a consumer inside that
	 * graph opts back out into its own).
	 *
	 * A contradictory seed is a test-wiring bug and **dies** with the
	 * underlying typed error as its cause; use
	 * {@link MemoryFileSystem.makeWith} to handle seeding failures in the error
	 * channel instead.
	 *
	 * @example
	 * ```ts
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect, FileSystem } from "effect";
	 *
	 * const Volume = MemoryFileSystem.layerWith({ "/a.txt": "seed" });
	 *
	 * const write = Effect.gen(function* () {
	 *   const fs = yield* FileSystem.FileSystem;
	 *   yield* fs.writeFileString("/a.txt", "written");
	 * });
	 * const read = Effect.gen(function* () {
	 *   const fs = yield* FileSystem.FileSystem;
	 *   return yield* fs.readFileString("/a.txt");
	 * });
	 *
	 * // ONE provide, one build, one volume — reads back "written".
	 * const shared = Effect.provide(Effect.andThen(write, read), Volume);
	 *
	 * // TWO provides are two builds: the second is re-seeded — reads back "seed".
	 * const reseeded = Effect.andThen(Effect.provide(write, Volume), Effect.provide(read, Volume));
	 * ```
	 *
	 * @param seed - Absolute POSIX paths mapped to seed entries (relative keys
	 *   when `options.root` is given).
	 * @param options - See {@link MemoryFileSystemOptions}.
	 */
	static readonly layerWith = (
		seed: MemoryFileSystemSeed = {},
		options?: MemoryFileSystemOptions,
	): Layer.Layer<FileSystem.FileSystem | MemoryFileSystemVolume> =>
		Layer.effectContext(Effect.map(Effect.orDie(buildHandle(seed, options)), handleContext));

	/**
	 * {@link MemoryFileSystem.layerWith} with core's `Path.layer` merged in:
	 * provides `FileSystem.FileSystem`, {@link MemoryFileSystem.Volume} and
	 * `Path.Path` from one layer.
	 *
	 * @remarks
	 * The two services are almost always consumed together, and a memory volume
	 * is POSIX, so the POSIX `Path.layer` is the one that matches it. Everything
	 * {@link MemoryFileSystem.layerWith} says holds unchanged: a parameterized
	 * factory (bind the result to a `const`), re-seeded per build, and a
	 * contradictory seed dies.
	 *
	 * @example
	 * ```ts
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect, FileSystem, Path } from "effect";
	 *
	 * const Volume = MemoryFileSystem.layerWithPath({ "/repo/a.txt": "a" });
	 *
	 * const program = Effect.gen(function* () {
	 *   const fs = yield* FileSystem.FileSystem;
	 *   const path = yield* Path.Path;
	 *   return yield* fs.readFileString(path.join("/repo", "a.txt"));
	 * }).pipe(Effect.provide(Volume));
	 * ```
	 *
	 * @param seed - Absolute POSIX paths mapped to seed entries (relative keys
	 *   when `options.root` is given). Defaults to an empty seed.
	 * @param options - See {@link MemoryFileSystemOptions}.
	 */
	static readonly layerWithPath = (
		seed: MemoryFileSystemSeed = {},
		options?: MemoryFileSystemOptions,
	): Layer.Layer<FileSystem.FileSystem | MemoryFileSystemVolume | Path.Path> =>
		Layer.merge(MemoryFileSystem.layerWith(seed, options), Path.layer);

	/**
	 * The context key for {@link MemoryFileSystemVolume}, mirroring the shape
	 * of `FileSystem.FileSystem` itself (the interface is both identifier and
	 * shape).
	 *
	 * @remarks
	 * Published by every memory layer — {@link MemoryFileSystem.layer},
	 * {@link MemoryFileSystem.layerWith} and a handle's `layer` — beside the
	 * `FileSystem` it inspects; under `options.faults` it inspects the raw
	 * volume beneath the faults. Resolve it in a test with
	 * `yield* MemoryFileSystem.Volume`.
	 */
	static readonly Volume: Context.Service<MemoryFileSystemVolume, MemoryFileSystemVolume> = Context.Service(
		"@effected/memfs/MemoryFileSystemVolume",
	);

	/**
	 * Adapts a {@link MemoryFileSystemVolume} to the synchronous `node:fs`
	 * subset — `exists`, `readFile`, `readDirectory`, `isDirectory`, `stat`,
	 * `lstat` — for code
	 * that takes a consumer-supplied sync filesystem port rather than requiring
	 * `FileSystem` from the environment.
	 *
	 * @remarks
	 * A pure adapter over the inspection view: no service, no layer, no
	 * `Effect`. Get a volume from
	 * {@link MemoryFileSystem.makeHandle} (or resolve
	 * {@link MemoryFileSystem.Volume}) and pass the result wherever the port is
	 * expected. The shape is structural, so `@effected/workspaces`'s
	 * `SyncFileSystem` — and anything else asking for a subset of these operations —
	 * is satisfied without either package importing the other.
	 *
	 * This is deliberately NOT a general escape hatch from the `FileSystem`
	 * service. Code that calls `node:fs` directly still does not see the volume;
	 * only code that accepts an injected port does. Reaching for the service
	 * remains the better answer whenever the call site can be changed.
	 *
	 * The port follows symbolic links even though the view underneath is literal,
	 * because the operations it stands in for are `stat`-defined. Absence throws
	 * rather than returning `""` or `[]`, carrying honest absence into a
	 * signature that has no error channel; thrown errors carry
	 * `code`/`syscall`/`path`, matching what the `node:fs` binding would raise.
	 *
	 * @example
	 * ```ts
	 * import { MemoryFileSystem } from "@effected/memfs";
	 * import { Effect } from "effect";
	 *
	 * const program = Effect.gen(function* () {
	 * 	const { volume } = yield* MemoryFileSystem.makeHandle({
	 * 		"/repo/package.json": `{ "name": "root" }`,
	 * 		"/repo/packages": MemoryFileSystem.directory(),
	 * 	});
	 * 	const sync = MemoryFileSystem.syncFileSystem(volume);
	 * 	return sync.readDirectory("/repo"); // => ["package.json", "packages"]
	 * });
	 * ```
	 */
	static readonly syncFileSystem = (
		volume: MemoryFileSystemVolume,
		options?: MemoryFileSystemPortOptions<MemoryFileSystemSyncFaults>,
	): MemoryFileSystemSyncFileSystem =>
		withFaults(
			withPathStyle(makeSyncFileSystem(volume, options?.pathStyle === "win32"), options?.pathStyle),
			options?.faults as
				| Partial<Record<keyof MemoryFileSystemSyncFileSystem, (...args: ReadonlyArray<unknown>) => unknown>>
				| undefined,
			"MemoryFileSystem.syncFileSystem faults",
		);

	/**
	 * Adapts a {@link MemoryFileSystemVolume} to the read-only
	 * `node:fs/promises` subset — `readdir` (with `withFileTypes`), `stat`,
	 * `lstat`, `readFile` — for code that takes an injected async filesystem.
	 *
	 * @remarks
	 * The async twin of {@link MemoryFileSystem.syncFileSystem}: identical
	 * resolution, link-following and node-shaped errors, surfaced as rejected
	 * promises.
	 *
	 * @param volume - The volume to adapt.
	 * @param options - Optional fault handlers.
	 */
	static readonly promisesFileSystem = (
		volume: MemoryFileSystemVolume,
		options?: MemoryFileSystemPortOptions<MemoryFileSystemPromisesFaults>,
	): MemoryFileSystemPromisesFileSystem =>
		withFaults(
			withPathStyle(makePromisesFileSystem(volume), options?.pathStyle, true),
			options?.faults as
				| Partial<Record<keyof MemoryFileSystemPromisesFileSystem, (...args: ReadonlyArray<unknown>) => unknown>>
				| undefined,
			"MemoryFileSystem.promisesFileSystem faults",
			true,
		);

	/**
	 * Builds a volume synchronously and returns every view over it as a
	 * {@link MemoryFileSystemHandle}.
	 *
	 * @remarks
	 * For suites that construct their volume at `describe` scope and never
	 * touch `Effect`. Throws synchronously — a node-shaped error carrying
	 * `code`, `syscall` and `path` — when the seed contradicts itself or the
	 * `root` is invalid (`EINVAL`).
	 *
	 * The handle reads the real clock, so writes do not follow `TestClock`.
	 *
	 * @param seed - Seed entries; relative keys when `options.root` is given.
	 * @param options - See {@link MemoryFileSystemOptions}.
	 */
	static readonly makeSync = (
		seed: MemoryFileSystemSeed = {},
		options?: MemoryFileSystemOptions,
	): MemoryFileSystemHandle => {
		// A bad root or seed key throws node's EINVAL naming the offending value
		// in the path slot (and so in the message), before anything is built.
		// This DUPLICATES the check `seedWith` makes inside `buildHandle` — on
		// purpose: there the failure is a typed BadArgument, which carries no
		// path, so `runNode` could only report `seed ''`. Validating here first is
		// the only way the thrown error can name the key. Do not dedup it away.
		const applied = applyRoot(seed, options?.root);
		if (applied._tag === "Failure") throw nodeErrno("EINVAL", "seed", applied.failure.subject);
		return runNode(buildHandle(seed, options), (error) => ({
			syscall: syscallForMethod(error.reason.method),
			path: "pathOrDescriptor" in error.reason ? String(error.reason.pathOrDescriptor ?? "") : "",
		}));
	};

	/**
	 * Builds a volume and returns every view over it as a
	 * {@link MemoryFileSystemHandle}: the `FileSystem` service, the inspection
	 * {@link MemoryFileSystemVolume}, a layer pinned to this one volume, the two
	 * read-only ports, and synchronous setup mutators.
	 *
	 * @remarks
	 * The `Effect` twin of {@link MemoryFileSystem.makeSync}. Reach for it when
	 * assertions run AFTER the effect under test: the layer forms build (and
	 * re-seed) a fresh volume per provide, so a post-run assertion would read a
	 * different volume than the code under test wrote to. Provide
	 * `handle.layer` — fixed to this volume, stable across provides — and assert
	 * on `handle.volume`.
	 *
	 * With `options.faults`, `handle.fileSystem` (and `handle.layer`) are
	 * faulted; `handle.volume`, the ports and the mutators work beneath the
	 * faults, because they are test setup and inspection, not the code under
	 * test. Fails typed when the seed contradicts itself.
	 *
	 * @param seed - Seed entries; relative keys when `options.root` is given.
	 *   Defaults to an empty seed.
	 * @param options - See {@link MemoryFileSystemOptions}.
	 */
	static readonly makeHandle = (
		seed: MemoryFileSystemSeed = {},
		options?: MemoryFileSystemOptions,
	): Effect.Effect<MemoryFileSystemHandle, PlatformError.PlatformError> => buildHandle(seed, options);

	/**
	 * Builds the error a synchronous `node:fs` call throws: an `Error` carrying
	 * `code`, `syscall` and `path`, for a sync port that has to fail the way the
	 * Node binding does.
	 *
	 * @param code - The errno code, e.g. `"ENOENT"`.
	 * @param syscall - The failing call, e.g. `"open"`.
	 * @param path - The path the call was given; omit it for a
	 *   descriptor-based syscall (`read`), whose node error carries none.
	 */
	static readonly errno = (code: string, syscall: string, path?: string): MemoryFileSystemErrnoError =>
		nodeErrno(code, syscall, path);

	private constructor() {}
}
