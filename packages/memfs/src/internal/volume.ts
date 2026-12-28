// Ported from Effect-TS/effect PR #6573 "feat: add MemoryFileSystem module"
// (https://github.com/Effect-TS/effect/pull/6573), pinned head
// c0528bd5cf12154aa95a7ceec243fd2045876853, by lloydrichards, built on fubhy's
// design in effect-smol PR #456 (https://github.com/Effect-TS/effect-smol/pull/456).
// Upstream source: packages/effect/src/internal/memoryFileSystem.ts.
// Copyright: Effectful Technologies Inc.
// License: MIT (https://github.com/Effect-TS/effect/blob/main/LICENSE)
//
// Port notes, the deliberate changes from the pinned upstream (anything else
// diverging from the pinned head is drift, not design):
// - Imports come from the installed `effect` package instead of sibling source
//   files; `badArgument`/`systemError` and the PlatformError types are reached
//   through the root `PlatformError` namespace via local aliases so the ported
//   body reads as upstream wrote it.
// - `watch` honors core's `WatchOptions.recursive` instead of inferring
//   recursion from the target being a directory: a non-recursive directory
//   watch reports the path itself and its DIRECT children (node `fs.watch`
//   semantics); `recursive: true` reports all descendants.
// - Recursion surfaces are bounded. Upstream recursed unbounded over directory
//   trees (`containsDirectory`, `collectInodePaths`, `collectDirectoryEntries`
//   are now iterative worklists) and over Effect-returning tree walks
//   (`detachEntry`, `cloneInode`, `validateCopyDirectoryContents`,
//   `copyDirectoryContents` carry a depth counter failing typed at
//   MAX_NESTING_DEPTH). A pathological tree fails through the typed channel,
//   never as a stack-overflow defect.
// - `access` deliberately ignores its options (upstream posture: no virtual
//   process identity, permission bits are metadata only); the facade TSDoc
//   states it.
// - Upstream bug fixed (worth reporting upstream): `copy` with
//   `overwrite: false` onto an existing destination reported the SOURCE path
//   on its AlreadyExists error while every sibling conflict arm reports the
//   destination; the port reports the destination.
// - Errno fidelity: errors are built from the errno node raises (`errnoError`),
//   the `_tag` derived by @effect/platform-node's own errno mapping and the
//   code carried as `cause.code`; sites whose upstream tag or success/failure
//   disagreed with node were corrected (readLink EINVAL, non-recursive remove
//   of any directory, ENOTEMPTY, EBADF, fs.cp codes, trailing slashes, NUL
//   bytes, negative truncate).
// - `glob` is core's, derived by `FileSystem.make` from `readDirectoryEntries`,
//   which upstream's pinned head predates: the port's own glob is gone, so the
//   volume answers exactly what the node adapter's derived glob answers.
// - Case folding: State.caseSensitive, lookupEntry, case-only rename.
// - Normalization folding: State.normalizationSensitive, the same lookupEntry
//   key (canonical decomposition, composed with the case fold), and the
//   spelling-only rename, which respells only on a case-insensitive volume.
// - Watch injection: `EngineOptions.automaticWatchEvents: false` stops
//   transitions from publishing watch events, and `emit`/`watcherCount` let a
//   test deliver events itself through the same path matching.
// - Newer `FileSystem` options the pinned upstream predates: `open` honors
//   `noFollow` (ELOOP on a final-component symlink, as O_NOFOLLOW does) and
//   the handle's `read`/`readAlloc` honor `File.ReadOptions.position` (read at
//   the offset, cursor untouched, negative is BadArgument).
// - Special entries: a `Special` inode (character device, block device, FIFO,
//   socket), created only by the seed through `makeSpecial`. `stat`/`lstat`
//   and `readDirectoryEntries` report its kind; every content operation on it
//   fails ENXIO (open with any flag, readFile, writeFile, truncate, copyFile
//   from or onto it, `copy` of it); namespace operations treat it as any
//   non-directory.
// - File identity: `VolumeEntrySnapshot.ino` and `VOLUME_DEVICE` give the
//   inspection view and the ports the `dev` and `ino` that `stat` reports.
// - Directory descriptors: a directory opens with flag `r`, as on the host, so
//   `stat` and `sync` work on its handle. Upstream refused it at `open`.

import * as Brand from "effect/Brand";
import * as ByteSize from "effect/ByteSize";
import type * as Cause from "effect/Cause";
import * as Data from "effect/Data";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as HashMap from "effect/HashMap";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PlatformErrorNs from "effect/PlatformError";
import * as Queue from "effect/Queue";
import * as Semaphore from "effect/Semaphore";
import * as Stream from "effect/Stream";

import type { ErrnoCode } from "./errno.js";
import { ErrnoException, errnoError } from "./errno.js";
import { realPathOf } from "./resolve.js";

const { badArgument, systemError } = PlatformErrorNs;
type PlatformError = PlatformErrorNs.PlatformError;
type SystemErrorTag = PlatformErrorNs.SystemErrorTag;

const MAX_LINK_TRAVERSAL = 40;
const MAX_NESTING_DEPTH = 256;
const DEFAULT_UID = 0;
const DEFAULT_GID = 0;
const FILE_MODE = 0o100644;
const FILE_TYPE_MODE = 0o100000;
const DIR_MODE = 0o40755;
const DIR_TYPE_MODE = 0o040000;
const LINK_MODE = 0o120777;
const PERMISSION_MODE = 0o7777;
const DIR_SELF_LINK_COUNT = 1;
const DIR_LINK_COUNT = 2;
const FIRST_INODE = 2;
const FIRST_DESCRIPTOR = 3;
const FIRST_TEMP = 1;
const TEMP_DIR = "/tmp";

// =============================================================================
// models
// =============================================================================

type Inode = Brand.Branded<number, "MemoryFileSystemInode">;

const Inode: Brand.Constructor<Inode> = Brand.nominal<Inode>();

const RootInode = Inode(1);

type FileDescriptor = Brand.Branded<number, "MemoryFileSystemFileDescriptor">;

const FileDescriptor: Brand.Constructor<FileDescriptor> = Brand.nominal<FileDescriptor>();

interface InodeMetadata {
	readonly ino: Inode;
	readonly mode: number;
	readonly uid: number;
	readonly gid: number;
	readonly nlink: number;
	readonly openCount: number;
	readonly atime: DateTime.Utc;
	readonly mtime: DateTime.Utc;
	readonly ctime: DateTime.Utc;
	readonly birthtime: DateTime.Utc;
}

interface FileInode extends InodeMetadata {
	readonly _tag: "File";
	readonly data: Uint8Array;
}

interface DirectoryInode extends InodeMetadata {
	readonly _tag: "Directory";
	readonly entries: HashMap.HashMap<string, Inode>;
}

interface SymbolicLinkInode extends InodeMetadata {
	readonly _tag: "SymbolicLink";
	readonly target: string;
}

// KIT EXTENSION (special entries): a character device, block device, FIFO or
// socket. Stat-only: it has a kind and metadata but no content, so every
// content operation on it (open, readFile, writeFile, truncate, copyFile, and
// the copy of it by `copy`) fails ENXIO — nothing is ever read from or written
// to it, and nothing fabricates bytes for it. Namespace operations (rename,
// remove, link, chmod, utimes) treat it like any non-directory.
/** @internal */
export type SpecialKind = "CharacterDevice" | "BlockDevice" | "FIFO" | "Socket";

interface SpecialInode extends InodeMetadata {
	readonly _tag: "Special";
	readonly kind: SpecialKind;
}

// The `S_IF*` type bits `stat` reports in `mode` for each kind.
const SPECIAL_TYPE_MODE: { readonly [Kind in SpecialKind]: number } = {
	CharacterDevice: 0o020000,
	BlockDevice: 0o060000,
	FIFO: 0o010000,
	Socket: 0o140000,
};
const SPECIAL_PERMISSIONS = 0o644;
// END KIT EXTENSION (special entries)

type InodeEntry = FileInode | DirectoryInode | SymbolicLinkInode | SpecialInode;

// The `FileSystem.File.Type` of an entry: its tag, or a special entry's kind.
const entryType = (entry: InodeEntry): Exclude<InodeEntry["_tag"], "Special"> | SpecialKind =>
	entry._tag === "Special" ? entry.kind : entry._tag;

// The literal kind the shared resolver (./resolve.js) walks by.
const literalKind = (entry: InodeEntry): "file" | "directory" | "symlink" | "special" =>
	entry._tag === "File"
		? "file"
		: entry._tag === "Directory"
			? "directory"
			: entry._tag === "SymbolicLink"
				? "symlink"
				: "special";

// KIT EXTENSION (special entries): content operations refuse a special entry.
const noDevice = (method: string, path: string): PlatformError => errnoError(method, path, "ENXIO");

const InodeEntry = Data.taggedEnum<InodeEntry>();

interface WatchSubscription {
	readonly path: string;
	readonly directory: boolean;
	readonly recursive: boolean;
	queue: Queue.Enqueue<FileSystem.WatchEvent, PlatformError | Cause.Done> | undefined;
	readonly pending: Array<FileSystem.WatchEvent>;
}

interface TransitionResult<A> {
	readonly state: State;
	readonly value: A;
	readonly events: ReadonlyArray<FileSystem.WatchEvent>;
}

const transitionResult = <A>(
	state: State,
	value: A,
	events: ReadonlyArray<FileSystem.WatchEvent> = [],
): TransitionResult<A> => ({ state, value, events });

interface State {
	readonly inodes: HashMap.HashMap<Inode, InodeEntry>;
	readonly nextInode: number;
	readonly descriptors: HashMap.HashMap<FileDescriptor, OpenFileDescriptor>;
	readonly nextDescriptor: number;
	readonly nextTemporary: number;
	// KIT EXTENSION (case folding): fixed at build, never changed afterwards.
	readonly caseSensitive: boolean;
	// KIT EXTENSION (normalization folding): fixed at build, never changed afterwards.
	readonly normalizationSensitive: boolean;
}

interface Volume {
	readonly watchers: Set<WatchSubscription>;
	readonly withState: <A, E, R>(use: (state: State) => Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
	readonly mutate: <A, E, R>(use: (state: State) => Effect.Effect<TransitionResult<A>, E, R>) => Effect.Effect<A, E, R>;
	readonly mutateInterruptibly: <A, E, R>(
		use: (state: State) => Effect.Effect<TransitionResult<A>, E, R>,
	) => Effect.Effect<A, E, R>;
	// Kit extension (volume inspection): the current committed state, readable
	// synchronously. State values are immutable — each transition replaces the
	// reference under the volume lock — so a sync read observes one consistent
	// snapshot and can never see a half-applied transition.
	readonly currentState: () => State;
	// KIT EXTENSION (watch injection): delivers `events` to every matching
	// watcher now, outside any transition.
	readonly emit: (events: ReadonlyArray<FileSystem.WatchEvent>) => void;
}

interface OpenFileDescriptor {
	readonly fd: FileDescriptor;
	readonly inode: Inode;
	readonly readable: boolean;
	readonly writable: boolean;
	readonly append: boolean;
	readonly position: bigint;
}

interface ResolveOptions {
	readonly followFinalSymbolicLink?: boolean | undefined;
	readonly method?: string | undefined;
}

interface ResolvedInode {
	readonly inode: Inode;
	readonly entry: InodeEntry;
	readonly path: string;
}

interface ResolvedEntry {
	readonly parent: DirectoryInode;
	readonly name: string;
	readonly entry: InodeEntry;
	readonly path: string;
}

interface CloneContext {
	readonly method: string;
	readonly sourcePath: string;
	readonly preserveTimestamps: boolean;
}

// =============================================================================
// state
// =============================================================================

const fileSystemError = (options: {
	readonly _tag: SystemErrorTag;
	readonly method: string;
	readonly pathOrDescriptor?: string | number | undefined;
	readonly description?: string | undefined;
	readonly syscall?: string | undefined;
	readonly cause?: unknown;
}): PlatformError => systemError({ module: "FileSystem", ...options });

const invalidData = (method: string, path: string, description: string): PlatformError =>
	fileSystemError({ _tag: "InvalidData", method, pathOrDescriptor: path, description });

// Errno fidelity: the errno → tag mapping lives in ./errno.js.

const alreadyExists = (method: string, path: string): PlatformError => errnoError(method, path, "EEXIST");

const permissionDenied = (method: string, path: string, description: string): PlatformError =>
	fileSystemError({ _tag: "PermissionDenied", method, pathOrDescriptor: path, description });

const badResource = (
	method: string,
	pathOrDescriptor: string | number,
	code: "EISDIR" | "ELOOP" | "ENOTDIR",
	description?: string,
): PlatformError => errnoError(method, pathOrDescriptor, code, description);

// A limit of the in-memory model itself (nesting depth, allocation, position
// range), with no errno the real platform would raise: BadResource, no cause.
const volumeLimit = (method: string, pathOrDescriptor: string | number, description: string): PlatformError =>
	fileSystemError({ _tag: "BadResource", method, pathOrDescriptor, description });

const notFound = (method: string, path: string): PlatformError => errnoError(method, path, "ENOENT");

const argumentError = (method: string, description: string): PlatformError =>
	badArgument({ module: "FileSystem", method, description });

// node rejects a NUL byte in any path argument before touching the filesystem,
// as a BadArgument (ERR_INVALID_ARG_VALUE), not a system error.
const nullBytePath = (method: string): PlatformError => argumentError(method, "path must not contain null bytes");

const findInode = (state: State, inode: Inode): InodeEntry | undefined =>
	Option.getOrUndefined(HashMap.get(state.inodes, inode));

// KIT EXTENSION (case folding): a case-insensitive,
// case-preserving volume looks a name up exactly first, then by folded
// comparison, and answers the STORED key alongside the inode. Every mutation of
// an existing entry keys on that stored name, so removal and rekeying hit the
// real entry; path spellings a caller sees keep the queried component.
// KIT EXTENSION (normalization folding): a normalization-insensitive volume
// compares the canonical decomposition (NFD) of each name, as APFS does:
// canonical equivalents (composed and decomposed accents, singletons such as
// the Angstrom sign, Hangul syllables and jamo, combining-mark order) are one
// name, compatibility equivalents (a circled digit, a fullwidth letter) are
// not. Composed with the case fold, the case fold runs first.
const foldCase = (name: string): string => name.toLowerCase();
const foldNormalization = (name: string): string => name.normalize("NFD");
const foldBoth = (name: string): string => name.toLowerCase().normalize("NFD");

/** The key a name compares by, or `undefined` when names compare exactly. One of three module constants, never a fresh closure per lookup. */
const foldKey = (caseSensitive: boolean, normalizationSensitive: boolean): ((name: string) => string) | undefined => {
	if (caseSensitive && normalizationSensitive) return undefined;
	if (normalizationSensitive) return foldCase;
	return caseSensitive ? foldNormalization : foldBoth;
};

const lookupEntry = (state: State, directory: DirectoryInode, name: string): readonly [string, Inode] | undefined => {
	const exact = Option.getOrUndefined(HashMap.get(directory.entries, name));
	if (exact !== undefined) return [name, exact];
	const fold = foldKey(state.caseSensitive, state.normalizationSensitive);
	if (fold === undefined) return undefined;
	const folded = fold(name);
	for (const [key, inode] of directory.entries) {
		if (fold(key) === folded) return [key, inode];
	}
	return undefined;
};

const findEntry = (state: State, directory: DirectoryInode, name: string): Inode | undefined =>
	lookupEntry(state, directory, name)?.[1];
// END KIT EXTENSION (case folding)

const setInode = (state: State, entry: InodeEntry): State => ({
	...state,
	inodes: HashMap.set(state.inodes, entry.ino, entry),
});

const getInode = Effect.fnUntraced(function* (state: State, inode: Inode, method: string, path: string) {
	const entry = findInode(state, inode);
	if (entry === undefined) {
		return yield* notFound(method, path);
	}
	return entry;
});

const validateEntryName = Effect.fnUntraced(function* (method: string, name: string, pathOrDescriptor: string = name) {
	const invalidName = name.length === 0 || name === "." || name === ".." || name.includes("/") || name.includes("\0");
	if (invalidName) {
		return yield* invalidData(method, pathOrDescriptor, "Invalid directory entry name");
	}
	return;
});

const getDirectory = Effect.fnUntraced(function* (state: State, inode: Inode, method: string, path: string) {
	const entry = yield* getInode(state, inode, method, path);
	if (entry._tag !== "Directory") {
		return yield* badResource(method, path, "ENOTDIR");
	}
	return entry;
});

const touchNamespaceMutation = (
	state: State,
	directory: DirectoryInode,
	target: InodeEntry,
	now: DateTime.Utc,
): State => ({
	...state,
	inodes: HashMap.set(HashMap.set(state.inodes, directory.ino, { ...directory, mtime: now, ctime: now }), target.ino, {
		...target,
		ctime: now,
	}),
});

const childPath = (parent: string, name: string): string => (parent === "/" ? `/${name}` : `${parent}/${name}`);

const parentOfPath = (path: string): string => {
	const separator = path.lastIndexOf("/");
	return separator <= 0 ? "/" : path.slice(0, separator);
};

// PORT NOTE: upstream ignored `WatchOptions` and made every directory watch
// recursive. Here a non-recursive directory watch reports the path itself and
// its DIRECT children (node `fs.watch` semantics); `recursive: true` reports
// all descendants; events on an ancestor of the watched path are always
// reported (upstream behavior, kept).
const includesWatchPath = (watchedPath: string, directory: boolean, recursive: boolean, eventPath: string): boolean =>
	eventPath === watchedPath ||
	(directory && recursive && (watchedPath === "/" || eventPath.startsWith(`${watchedPath}/`))) ||
	(directory && !recursive && eventPath !== "/" && parentOfPath(eventPath) === watchedPath) ||
	(eventPath !== "/" && watchedPath.startsWith(`${eventPath}/`));

// KIT EXTENSION (case folding): on a
// case-insensitive volume a subscription and an event name one entry in any
// spelling, so matching compares FOLDED paths; the delivered event keeps its own.
// KIT EXTENSION (watch injection): the delivery loop is a plain function so a
// handle's `emit` can deliver synchronously through the same matching.
const deliverWatchEvents = (
	watchers: Set<WatchSubscription>,
	events: ReadonlyArray<FileSystem.WatchEvent>,
	options: EngineOptions,
): void => {
	const fold = foldKey(options.caseSensitive, options.normalizationSensitive) ?? ((path: string) => path);
	for (const watcher of watchers) {
		for (const event of events) {
			if (includesWatchPath(fold(watcher.path), watcher.directory, watcher.recursive, fold(event.path))) {
				if (watcher.queue === undefined) {
					watcher.pending.push(event);
				} else {
					Queue.offerUnsafe(watcher.queue, event);
				}
			}
		}
	}
};

const publishWatchEvents = (
	watchers: Set<WatchSubscription>,
	events: ReadonlyArray<FileSystem.WatchEvent>,
	options: EngineOptions,
) => Effect.sync(() => deliverWatchEvents(watchers, events, options));

// PORT NOTE: iterative worklist where upstream recursed. Callers sort the
// result, so traversal order is not part of the contract.
const collectInodePaths = (state: State, inode: Inode, directory: DirectoryInode, parent = "/"): Array<string> => {
	const paths: Array<string> = [];
	const pending: Array<readonly [DirectoryInode, string]> = [[directory, parent]];
	while (pending.length > 0) {
		const next = pending.pop();
		if (next === undefined) break;
		const [current, currentPath] = next;
		for (const [name, childInode] of current.entries) {
			const path = childPath(currentPath, name);
			if (childInode === inode) paths.push(path);
			const child = findInode(state, childInode);
			if (child?._tag === "Directory") {
				pending.push([child, path]);
			}
		}
	}
	return paths;
};

const inodeUpdateEvents = (state: State, inode: Inode): ReadonlyArray<FileSystem.WatchEvent.Update> => {
	const root = findInode(state, RootInode);
	if (root?._tag !== "Directory") return [];
	if (inode === RootInode) return [{ _tag: "Update", path: "/" }];
	// NOTE: An inode may be reachable through multiple hard-link aliases, each of
	// which must receive an update event.
	return collectInodePaths(state, inode, root)
		.sort()
		.map((path) => ({ _tag: "Update", path }));
};

const reclaimInode = (state: State, entry: InodeEntry): State =>
	entry.nlink === 0 && entry.openCount === 0 ? { ...state, inodes: HashMap.remove(state.inodes, entry.ino) } : state;

// =============================================================================
// inode creation and linking
// =============================================================================

const createFile = Effect.fnUntraced(function* (state: State, data: Uint8Array = new Uint8Array()) {
	const now = yield* DateTime.now;
	const ino = Inode(state.nextInode);
	return [
		{
			...state,
			nextInode: state.nextInode + 1,
			inodes: HashMap.set(
				state.inodes,
				ino,
				InodeEntry.File({
					ino,
					mode: FILE_MODE,
					uid: DEFAULT_UID,
					gid: DEFAULT_GID,
					nlink: 0,
					openCount: 0,
					atime: now,
					mtime: now,
					ctime: now,
					birthtime: now,
					data: data.slice(),
				}),
			),
		},
		ino,
	] as const;
});

const createDirectory = Effect.fnUntraced(function* (state: State) {
	const now = yield* DateTime.now;
	const ino = Inode(state.nextInode);
	return [
		{
			...state,
			nextInode: state.nextInode + 1,
			inodes: HashMap.set(
				state.inodes,
				ino,
				InodeEntry.Directory({
					ino,
					mode: DIR_MODE,
					uid: DEFAULT_UID,
					gid: DEFAULT_GID,
					nlink: DIR_SELF_LINK_COUNT,
					openCount: 0,
					atime: now,
					mtime: now,
					ctime: now,
					birthtime: now,
					entries: HashMap.empty(),
				}),
			),
		},
		ino,
	] as const;
});

const createSymbolicLink = Effect.fnUntraced(function* (state: State, target: string) {
	const now = yield* DateTime.now;
	const ino = Inode(state.nextInode);
	return [
		{
			...state,
			nextInode: state.nextInode + 1,
			inodes: HashMap.set(
				state.inodes,
				ino,
				InodeEntry.SymbolicLink({
					ino,
					mode: LINK_MODE,
					uid: DEFAULT_UID,
					gid: DEFAULT_GID,
					nlink: 0,
					openCount: 0,
					atime: now,
					mtime: now,
					ctime: now,
					birthtime: now,
					target,
				}),
			),
		},
		ino,
	] as const;
});

// KIT EXTENSION (special entries): an unlinked special inode, `mode`'s
// permission bits over the kind's type bits.
const createSpecial = Effect.fnUntraced(function* (state: State, kind: SpecialKind, mode = SPECIAL_PERMISSIONS) {
	const now = yield* DateTime.now;
	const ino = Inode(state.nextInode);
	return [
		{
			...state,
			nextInode: state.nextInode + 1,
			inodes: HashMap.set(
				state.inodes,
				ino,
				InodeEntry.Special({
					ino,
					mode: SPECIAL_TYPE_MODE[kind] | (mode & PERMISSION_MODE),
					uid: DEFAULT_UID,
					gid: DEFAULT_GID,
					nlink: 0,
					openCount: 0,
					atime: now,
					mtime: now,
					ctime: now,
					birthtime: now,
					kind,
				}),
			),
		},
		ino,
	] as const;
});

const attachDirectory = Effect.fnUntraced(function* (
	state: State,
	parent: Inode,
	name: string,
	inode: Inode,
	method = "makeDirectory",
) {
	yield* validateEntryName(method, name);
	const parentEntry = yield* getDirectory(state, parent, method, name);
	// KIT EXTENSION (case folding): a folded match exists.
	if (findEntry(state, parentEntry, name) !== undefined) {
		return yield* alreadyExists(method, name);
	}
	const entry = yield* getInode(state, inode, method, name);
	const expectedUnlinkedLinks =
		entry._tag === "Directory"
			? DIR_SELF_LINK_COUNT +
				[...HashMap.values(entry.entries)].filter((child) => findInode(state, child)?._tag === "Directory").length
			: 0;
	if (entry._tag !== "Directory" || parent === inode || entry.nlink !== expectedUnlinkedLinks) {
		return yield* permissionDenied(method, name, "Cannot attach this directory");
	}
	const now = yield* DateTime.now;
	const nextParent = {
		...parentEntry,
		entries: HashMap.set(parentEntry.entries, name, inode),
		nlink: parentEntry.nlink + 1,
	};
	const nextEntry = { ...entry, nlink: entry.nlink + 1 };
	return touchNamespaceMutation(state, nextParent, nextEntry, now);
});

const linkInode = Effect.fnUntraced(function* (
	state: State,
	parent: Inode,
	name: string,
	inode: Inode,
	method = "link",
) {
	yield* validateEntryName(method, name);
	const parentEntry = yield* getDirectory(state, parent, method, name);
	// KIT EXTENSION (case folding): a folded match exists.
	if (findEntry(state, parentEntry, name) !== undefined) {
		return yield* alreadyExists(method, name);
	}
	const entry = yield* getInode(state, inode, method, name);
	if (entry._tag === "Directory") {
		return yield* errnoError(method, name, "EPERM", "Cannot create a hard link to a directory");
	}
	const now = yield* DateTime.now;
	const nextParent = { ...parentEntry, entries: HashMap.set(parentEntry.entries, name, inode) };
	const nextEntry = { ...entry, nlink: entry.nlink + 1 };
	return touchNamespaceMutation(state, nextParent, nextEntry, now);
});

// =============================================================================
// path resolution
// =============================================================================

// NOTE: Relative paths resolve from the virtual POSIX root because `FileSystem` has
// no `chdir` operation or mutable working-directory state.
const resolve = Effect.fnUntraced(function* (state: State, path: string, options?: ResolveOptions) {
	const method = options?.method ?? "resolve";
	const originalPath = path;
	if (path.includes("\0")) {
		return yield* nullBytePath(method);
	}
	if (path.length === 0) {
		return yield* notFound(method, path);
	}
	let components = path.split("/");
	const stack: Array<Inode> = [RootInode];
	const names: Array<string> = [];
	let symbolicLinkTraversals = 0;

	while (components.length > 0) {
		const component = components.shift();
		if (component === undefined) {
			continue;
		}
		if (component.length === 0) {
			if (components.length === 0) {
				yield* getDirectory(state, stack[stack.length - 1], method, originalPath);
			}
			continue;
		}
		if (component === ".") {
			yield* getDirectory(state, stack[stack.length - 1], method, originalPath);
			continue;
		}
		if (component === "..") {
			yield* getDirectory(state, stack[stack.length - 1], method, originalPath);
			if (stack.length > 1) {
				stack.pop();
				names.pop();
			}
			continue;
		}

		const parent = yield* getDirectory(state, stack[stack.length - 1], method, originalPath);
		// KIT EXTENSION (case folding): the lookup
		// folds, but `names` keeps the queried component — node's realpath never
		// canonicalizes case; only a link's target text supplies its own spelling.
		const inode = findEntry(state, parent, component);
		if (inode === undefined) {
			return yield* notFound(method, originalPath);
		}
		const entry = yield* getInode(state, inode, method, originalPath);
		const shouldFollow =
			entry._tag === "SymbolicLink" && (components.length > 0 || options?.followFinalSymbolicLink !== false);
		if (shouldFollow) {
			symbolicLinkTraversals += 1;
			if (symbolicLinkTraversals > MAX_LINK_TRAVERSAL) {
				return yield* badResource(method, originalPath, "ELOOP", "Too many symbolic links");
			}
			if (entry.target.length === 0) {
				return yield* notFound(method, originalPath);
			}
			if (entry.target.startsWith("/")) {
				stack.splice(1);
				names.splice(0);
			}
			components = entry.target.split("/").concat(components);
			continue;
		}

		stack.push(inode);
		names.push(component);
	}

	const inode = stack[stack.length - 1];
	const entry = yield* getInode(state, inode, method, originalPath);
	return { inode, entry, path: names.length === 0 ? "/" : `/${names.join("/")}` } satisfies ResolvedInode;
});

interface OpenMode {
	readonly readable: boolean;
	readonly writable: boolean;
	readonly append: boolean;
	readonly create: boolean;
	readonly exclusive: boolean;
	readonly truncate: boolean;
}

interface OpenOptions {
	readonly flag?: FileSystem.OpenFlag | undefined;
	readonly mode?: number | undefined;
	readonly noFollow?: boolean | undefined;
}

// =============================================================================
// descriptors
// =============================================================================

const isOpenFlag = (flag: unknown): flag is FileSystem.OpenFlag =>
	flag === "r" ||
	flag === "r+" ||
	flag === "w" ||
	flag === "wx" ||
	flag === "w+" ||
	flag === "wx+" ||
	flag === "a" ||
	flag === "ax" ||
	flag === "a+" ||
	flag === "ax+";

const openMode = (flag: FileSystem.OpenFlag): OpenMode => ({
	readable: flag === "r" || flag.endsWith("+"),
	writable: flag !== "r",
	append: flag.startsWith("a"),
	create: flag.startsWith("w") || flag.startsWith("a"),
	exclusive: flag.includes("x"),
	truncate: flag.startsWith("w"),
});

// node reports a closed descriptor, or one lacking the access an operation
// needs, as EBADF — except `ftruncate` on a descriptor not open for writing,
// which is EINVAL on both Linux and macOS.
const descriptorError = (
	fd: FileDescriptor,
	method: string,
	code: "EBADF" | "EINVAL" | "EISDIR",
	description: string,
): PlatformError => errnoError(method, fd, code, description);

const allocateBytes = (length: number, fd: FileDescriptor, method: string) =>
	Effect.try({
		try: () => new Uint8Array(length),
		catch: () => volumeLimit(method, fd, "Unable to allocate file bytes"),
	});

// KIT EXTENSION (directory descriptors): the entry behind a descriptor, a file
// or a directory. `stat` and `sync` answer for either.
const getOpenEntry = (
	state: State,
	fd: FileDescriptor,
	method: string,
	access?: "readable" | "writable",
): Effect.Effect<readonly [OpenFileDescriptor, FileInode | DirectoryInode], PlatformError> =>
	Effect.suspend(() => {
		const descriptor = Option.getOrUndefined(HashMap.get(state.descriptors, fd));
		if (descriptor === undefined) {
			return Effect.fail(descriptorError(fd, method, "EBADF", "File descriptor is closed"));
		}
		if (access !== undefined && !descriptor[access]) {
			const code = method === "truncate" ? "EINVAL" : "EBADF";
			return Effect.fail(descriptorError(fd, method, code, `File descriptor is not ${access}`));
		}
		const entry = findInode(state, descriptor.inode);
		if (entry === undefined || (entry._tag !== "File" && entry._tag !== "Directory")) {
			return Effect.die(new Error("MemoryFileSystem: an open descriptor refers to no file or directory"));
		}
		return Effect.succeed([descriptor, entry]);
	});

// The access check above runs first, so a directory, only ever open for
// reading, answers EBADF to a write and EINVAL to a truncate as node does.
const getOpenFile = (
	state: State,
	fd: FileDescriptor,
	method: string,
	access: "readable" | "writable",
): Effect.Effect<readonly [OpenFileDescriptor, FileInode], PlatformError> =>
	Effect.flatMap(getOpenEntry(state, fd, method, access), ([descriptor, entry]) =>
		entry._tag === "File"
			? Effect.succeed([descriptor, entry] as const)
			: Effect.fail(descriptorError(fd, method, "EISDIR", "File descriptor refers to a directory")),
	);

const withSystemErrorPath = (error: PlatformError, method: string, path: string): PlatformError =>
	error.reason._tag === "BadArgument"
		? error
		: fileSystemError({
				_tag: error.reason._tag,
				method,
				pathOrDescriptor: path,
				description: error.reason.description,
				syscall: error.reason.syscall,
				cause:
					error.reason.cause instanceof ErrnoException
						? new ErrnoException(error.reason.cause.code, path)
						: error.reason.cause,
			});

const withOperationError = (error: PlatformError, method: string, path: string): PlatformError =>
	error.reason._tag === "BadArgument"
		? badArgument({
				module: error.reason.module,
				method,
				description: error.reason.description,
				cause: error.reason.cause,
			})
		: withSystemErrorPath(error, method, path);

const symbolicLinkTargetPath = (linkPath: string, target: string): string => {
	if (target.startsWith("/")) {
		return target;
	}
	const separator = linkPath.lastIndexOf("/");
	const directory = separator <= 0 ? "/" : linkPath.slice(0, separator);
	return `${directory}/${target}`;
};

// =============================================================================
// entry resolution and removal
// =============================================================================

// KIT EXTENSION (errno fidelity): a trailing slash asserts "this is a
// directory". On an existing directory it is harmless and the entry is
// addressed without it; on an existing non-directory it is ENOTDIR; on a
// missing entry it is ENOENT, except where Linux reports otherwise for the
// calling operation (EISDIR when creating a file, ENOTDIR when renaming a
// non-directory onto it) — the caller passes that code.
//
// KIT EXTENSION (errno fidelity, #1327): a `.` or `..` leaf under a directory
// names that directory (or its parent), never a new entry, so each operation
// refuses it with its own errno — the caller passes it as `dotLeaf`, or
// `"defer"` to receive the leaf and decide later (rename, which must resolve
// its other path first). Without `dotLeaf` the leaf is an invalid entry name.
const resolveParent = Effect.fnUntraced(function* (
	state: State,
	path: string,
	method: string,
	errorPath: string = path,
	missingWithTrailingSlash: ErrnoCode = "ENOENT",
	dotLeaf?: ErrnoCode | "defer",
) {
	if (path.includes("\0")) {
		return yield* nullBytePath(method);
	}
	if (path.length === 0) {
		return yield* notFound(method, errorPath);
	}
	let entryPath = path;
	if (path.endsWith("/")) {
		const trimmed = path.replace(/\/+$/, "");
		if (trimmed.length === 0) {
			return yield* badResource(method, errorPath, "EISDIR");
		}
		const existing = yield* Effect.result(resolve(state, trimmed, { method }));
		if (existing._tag === "Failure") {
			return yield* existing.failure.reason._tag === "NotFound"
				? errnoError(method, errorPath, missingWithTrailingSlash)
				: withSystemErrorPath(existing.failure, method, errorPath);
		}
		if (existing.success.entry._tag !== "Directory") {
			return yield* badResource(method, errorPath, "ENOTDIR");
		}
		entryPath = trimmed;
	}
	const components = entryPath.split("/").filter((component) => component.length > 0);
	const name = components.pop();
	if (name === undefined) {
		return yield* badResource(method, errorPath, "EISDIR");
	}
	const parentPath = components.length === 0 ? "/" : `${path.startsWith("/") ? "/" : ""}${components.join("/")}`;
	const parent = yield* resolve(state, parentPath, { method }).pipe(
		Effect.mapError((error) => withSystemErrorPath(error, method, errorPath)),
	);
	if (parent.entry._tag !== "Directory") {
		return yield* badResource(method, errorPath, "ENOTDIR");
	}
	// KIT EXTENSION (errno fidelity, #1284): the name is validated only once the
	// parent is known to be a directory. A `.` or `..` leaf under a file walks
	// THROUGH a non-directory, which the kernel reports as ENOTDIR (and a
	// missing parent as ENOENT) before it ever judges the leaf.
	if (dotLeaf !== undefined && isDotLeaf(name)) {
		if (dotLeaf !== "defer") {
			return yield* errnoError(method, errorPath, dotLeaf);
		}
	} else {
		yield* validateEntryName(method, name, errorPath);
	}
	return { inode: parent.inode, entry: parent.entry, name, path: parent.path };
});

const isDotLeaf = (name: string | undefined): boolean => name === "." || name === "..";

const isRootPath = (path: string): boolean => path.length > 0 && /^\/+$/.test(path);

const resolveEntry = Effect.fnUntraced(function* (state: State, path: string, method: string, dotLeaf?: ErrnoCode) {
	const parent = yield* resolveParent(state, path, method, path, "ENOENT", dotLeaf);
	// KIT EXTENSION (case folding): the entry is
	// addressed by its STORED key, so `detachEntry` and `rename` mutate the real
	// map entry rather than a folded spelling of it; `requestedName` keeps the
	// queried leaf for rename's byte-identical no-op guard.
	const found = lookupEntry(state, parent.entry, parent.name);
	if (found === undefined) {
		return yield* notFound(method, path);
	}
	const [name, inode] = found;
	return {
		parent: parent.entry,
		name,
		entry: yield* getInode(state, inode, method, path),
		path: childPath(parent.path, name),
		requestedName: parent.name,
	} satisfies ResolvedEntry & { readonly requestedName: string };
});

const validateMode = (method: string, mode: number | undefined) =>
	mode === undefined || (Number.isInteger(mode) && mode >= 0 && mode <= 0xffff_ffff)
		? Effect.void
		: Effect.fail(argumentError(method, "mode must be an unsigned 32-bit integer"));

// PORT NOTE: `depth` bounds the recursion at MAX_NESTING_DEPTH, failing typed —
// upstream recursed unbounded.
const detachEntry: (
	state: State,
	target: ResolvedEntry,
	now: DateTime.Utc,
	recursive: boolean,
	method: string,
	path: string,
	depth?: number,
) => Effect.Effect<State, PlatformError> = Effect.fnUntraced(function* (
	state,
	target,
	now,
	recursive,
	method,
	path,
	depth = 0,
) {
	if (depth > MAX_NESTING_DEPTH) {
		return yield* volumeLimit(method, path, "Directory tree exceeds the maximum nesting depth");
	}
	if (target.entry._tag === "Directory" && HashMap.size(target.entry.entries) > 0 && !recursive) {
		return yield* errnoError(method, path, "ENOTEMPTY", "Directory is not empty");
	}
	let nextState = state;
	if (target.entry._tag === "Directory") {
		const children = [...target.entry.entries].sort(([left], [right]) => left.localeCompare(right));
		for (const [childName, childInode] of children) {
			const directory = yield* getDirectory(nextState, target.entry.ino, method, path);
			const child = yield* getInode(nextState, childInode, method, path);
			nextState = yield* detachEntry(
				nextState,
				{
					parent: directory,
					name: childName,
					entry: child,
					path: childPath(target.path, childName),
				},
				now,
				true,
				method,
				path,
				depth + 1,
			);
		}
	}
	const parent = yield* getDirectory(nextState, target.parent.ino, method, path);
	const entry = yield* getInode(nextState, target.entry.ino, method, path);
	const nextParent = {
		...parent,
		entries: HashMap.remove(parent.entries, target.name),
		nlink: entry._tag === "Directory" ? parent.nlink - 1 : parent.nlink,
	};
	const nextEntry = {
		...entry,
		nlink: entry.nlink - (entry._tag === "Directory" ? DIR_LINK_COUNT : 1),
	};
	return reclaimInode(touchNamespaceMutation(nextState, nextParent, nextEntry, now), nextEntry);
});

// =============================================================================
// directory operations
// =============================================================================

const makeDirectory = (volume: Volume) =>
	Effect.fnUntraced(function* (
		path: string,
		options?: { readonly recursive?: boolean | undefined; readonly mode?: number | undefined },
	) {
		const method = "makeDirectory";
		yield* validateMode(method, options?.mode);
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				let nextState = state;
				const recursive = options?.recursive === true;
				const pieces = path.split("/").filter((piece) => piece.length > 0);
				if (path.includes("\0")) {
					return yield* nullBytePath(method);
				}
				if (path.length === 0) {
					return yield* notFound(method, path);
				}
				if (pieces.length === 0) {
					// The root always exists: node answers `mkdir("/")` EEXIST, and a
					// recursive `mkdir -p /` succeeds as a no-op.
					return recursive ? transitionResult(nextState, undefined) : yield* alreadyExists(method, path);
				}
				const prefix = path.startsWith("/") ? "/" : "";
				const createdPaths: Array<string> = [];
				for (let index = 0; index < pieces.length; index++) {
					const candidate = `${prefix}${pieces.slice(0, index + 1).join("/")}`;
					const existing = yield* Effect.result(resolve(nextState, candidate, { method }));
					if (existing._tag === "Success") {
						if (existing.success.entry._tag !== "Directory") {
							// A non-directory as the FINAL component is EEXIST; one
							// earlier in the path cannot hold children — ENOTDIR.
							return yield* index === pieces.length - 1
								? alreadyExists(method, path)
								: badResource(method, path, "ENOTDIR");
						}
						if (index === pieces.length - 1) {
							return recursive ? transitionResult(nextState, undefined) : yield* alreadyExists(method, path);
						}
						continue;
					}
					if (!recursive && index !== pieces.length - 1) {
						return yield* withSystemErrorPath(existing.failure, method, path);
					}
					const parent = yield* resolveParent(nextState, candidate, method, path);
					// KIT EXTENSION (case folding)
					if (findEntry(nextState, parent.entry, parent.name) !== undefined) {
						// KIT EXTENSION (errno fidelity): the
						// entry exists but does not resolve, so it is a dangling or looping
						// symbolic link. A recursive mkdir follows it and reports why it
						// failed (node's EEXIST → stat fallback): the final component
						// answers the resolution errno; earlier in the path the node
						// adapter's callback `fs.mkdir` turns a dangling ENOENT into
						// ENOTDIR, while any other code (ELOOP) is what the deeper mkdir
						// syscall raised itself.
						if (recursive) {
							const cause = existing.failure.reason.cause;
							if (!(cause instanceof ErrnoException)) {
								return yield* withSystemErrorPath(existing.failure, method, path);
							}
							const final = index === pieces.length - 1;
							return yield* errnoError(method, path, !final && cause.code === "ENOENT" ? "ENOTDIR" : cause.code);
						}
						// END KIT EXTENSION (errno fidelity)
						return yield* alreadyExists(method, path);
					}
					const [createdState, inode] = yield* createDirectory(nextState);
					nextState = createdState;
					let entry = yield* getDirectory(nextState, inode, method, path);
					if (options?.mode !== undefined) {
						entry = {
							...entry,
							mode: DIR_TYPE_MODE | (options.mode & PERMISSION_MODE),
						};
						nextState = setInode(nextState, entry);
					}
					nextState = yield* attachDirectory(nextState, parent.inode, parent.name, inode, method).pipe(
						Effect.mapError((error) => withSystemErrorPath(error, method, path)),
					);
					createdPaths.push(childPath(parent.path, parent.name));
				}
				return transitionResult(
					nextState,
					undefined,
					createdPaths.map((path) => ({ _tag: "Create", path })),
				);
			}),
		);
	});

const link = (volume: Volume) =>
	Effect.fnUntraced(function* (fromPath: string, toPath: string) {
		const method = "link";
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const source = yield* resolve(state, fromPath, { method }).pipe(
					Effect.mapError((error) => withSystemErrorPath(error, method, fromPath)),
				);
				// A `.` or `..` leaf names an existing directory: EEXIST (#1327).
				const destination = yield* resolveParent(state, toPath, method, toPath, "ENOENT", "EEXIST");
				const nextState = yield* linkInode(state, destination.inode, destination.name, source.inode, method).pipe(
					Effect.mapError((error) => withSystemErrorPath(error, method, toPath)),
				);
				return transitionResult(nextState, undefined, [
					{
						_tag: "Create",
						path: childPath(destination.path, destination.name),
					},
				]);
			}),
		);
	});

const symlink = (volume: Volume) =>
	Effect.fnUntraced(function* (target: string, path: string) {
		const method = "symlink";
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				// A `.` or `..` leaf names an existing directory: EEXIST (#1327).
				const parent = yield* resolveParent(state, path, method, path, "ENOENT", "EEXIST");
				if (target.includes("\0")) {
					return yield* argumentError(method, "target must not contain a null byte");
				}
				const [createdState, inode] = yield* createSymbolicLink(state, target);
				const nextState = yield* linkInode(createdState, parent.inode, parent.name, inode, method).pipe(
					Effect.mapError((error) => withSystemErrorPath(error, method, path)),
				);
				return transitionResult(nextState, undefined, [
					{
						_tag: "Create",
						path: childPath(parent.path, parent.name),
					},
				]);
			}),
		);
	});

// KIT EXTENSION (special entries): `mknod`/`mkfifo`/`bind` for the seed. Not a
// `FileSystem` member — core has no such operation — so only the seed reaches
// it. Errors follow `symlink`'s, the other entry-creating call without content.
const makeSpecial = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string, kind: SpecialKind, mode?: number) {
		const method = "makeSpecial";
		yield* validateMode(method, mode);
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const parent = yield* resolveParent(state, path, method, path, "ENOENT", "EEXIST");
				const [createdState, inode] = yield* createSpecial(state, kind, mode);
				const nextState = yield* linkInode(createdState, parent.inode, parent.name, inode, method).pipe(
					Effect.mapError((error) => withSystemErrorPath(error, method, path)),
				);
				return transitionResult(nextState, undefined, [{ _tag: "Create", path: childPath(parent.path, parent.name) }]);
			}),
		);
	});
// END KIT EXTENSION (special entries)

const readLink = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string) {
		return yield* volume.withState((state) =>
			Effect.gen(function* () {
				const resolved = yield* resolve(state, path, { followFinalSymbolicLink: false, method: "readLink" });
				if (resolved.entry._tag !== "SymbolicLink") {
					return yield* errnoError("readLink", path, "EINVAL", "Not a symbolic link");
				}
				return resolved.entry.target;
			}),
		);
	});

// KIT EXTENSION (errno fidelity, #1284, #1339): node's POSIX `fs.realpath`,
// which the platform adapter wraps: a component-at-a-time walk that applies
// `..` to the prefix resolved so far, `lstat`s each other component, and
// restarts over a link's target after a physical `stat` of the link (node
// 26.14.0's `lib/fs.js`). It is the ports' walk (./resolve.js), run here over
// this state, so the engine and the ports cannot disagree. A path the walk
// cannot take (empty, or holding a NUL byte) fails in `resolve` as every other
// method's does.
const realPath = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string) {
		return yield* volume.withState((state) => {
			if (path.length === 0 || path.includes("\0")) {
				return Effect.map(resolve(state, path, { method: "realPath" }), (_) => _.path);
			}
			const literal = (at: string) => lookupLiteral(state, splitComponents(at));
			const r = realPathOf(
				{
					lstat: (at) => {
						const entry = literal(at);
						if (entry === undefined) return undefined;
						return { kind: literalKind(entry) };
					},
					readLink: (at) => {
						const entry = literal(at);
						return entry?._tag === "SymbolicLink" ? entry.target : undefined;
					},
				},
				path,
			);
			return "code" in r ? Effect.fail(errnoError("realPath", path, r.code)) : Effect.succeed(r.path);
		});
	});

const remove = (volume: Volume) =>
	Effect.fnUntraced(function* (
		path: string,
		options?: { readonly recursive?: boolean | undefined; readonly force?: boolean | undefined },
	) {
		const method = "remove";
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				// KIT EXTENSION (errno fidelity, #1327): a `.` or `..` leaf names a
				// directory. Without `recursive` the node adapter's `fs.rm` refuses
				// every directory (ERR_FS_EISDIR) and it retries with `rmdir`, whose
				// answer for a dot leaf is EINVAL for `.` and, on Linux, ENOTEMPTY for
				// `..` (macOS says EINVAL for both). With `recursive`, `fs.rm`'s own
				// `rmdir` of a dot path is EINVAL before anything is removed on macOS,
				// and for `.` on Linux. (Linux `rm -r dir/..` first empties `dir`'s
				// parent, then answers success once its own path stops resolving;
				// memfs keeps macOS's refusal.)
				const recursive = options?.recursive === true;
				const leaf = path.replace(/\/+$/, "").split("/").at(-1);
				const dotLeaf: ErrnoCode = !recursive && leaf === ".." ? "ENOTEMPTY" : "EINVAL";
				const target = yield* Effect.result(resolveEntry(state, path, method, dotLeaf));
				if (target._tag === "Failure") {
					if (options?.force && target.failure.reason._tag === "NotFound") {
						return transitionResult(state, undefined);
					}
					return yield* target.failure;
				}
				// KIT EXTENSION (errno fidelity): without `recursive`, the node
				// adapter answers `fs.rm`'s ERR_FS_EISDIR for a directory with
				// `rmdir`, which removes an empty directory (`force` or not) and
				// refuses a non-empty one with ENOTEMPTY: `detachEntry` does both.
				const now = yield* DateTime.now;
				const nextState = yield* detachEntry(state, target.success, now, recursive, method, path);
				return transitionResult(nextState, undefined, [{ _tag: "Remove", path: target.success.path }]);
			}),
		);
	});

// PORT NOTE: iterative worklist where upstream recursed — a pathological tree
// depth must never become a stack-overflow defect.
const containsDirectory = (state: State, ancestor: Inode, candidate: Inode): boolean => {
	const pending: Array<Inode> = [ancestor];
	while (pending.length > 0) {
		const current = pending.pop();
		if (current === undefined) break;
		if (current === candidate) return true;
		const entry = findInode(state, current);
		if (entry === undefined || entry._tag !== "Directory") continue;
		for (const inode of HashMap.values(entry.entries)) {
			if (findInode(state, inode)?._tag === "Directory") {
				pending.push(inode);
			}
		}
	}
	return false;
};

const rename = (volume: Volume) =>
	Effect.fnUntraced(function* (oldPath: string, newPath: string) {
		const method = "rename";
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				// KIT EXTENSION (errno fidelity, #1327): Linux `renameat2` resolves
				// BOTH parents, then refuses a `.` or `..` leaf on either side with
				// EBUSY before it looks the source up — so a missing source is EBUSY
				// too. (macOS answers EINVAL, or ENOENT for a missing source.)
				// The root has no leaf at all and is refused the same way (#1339) — EBUSY
				// on Linux, EISDIR on macOS. Linux checks EXDEV first, so the host only
				// says EBUSY when both paths share a mount; the volume is one mount.
				const sourceIsRoot = isRootPath(oldPath);
				const sourceLeaf = sourceIsRoot
					? undefined
					: yield* resolveParent(state, oldPath, method, oldPath, "ENOENT", "defer");
				const newLeaf = newPath
					.split("/")
					.filter((segment) => segment.length > 0)
					.pop();
				const refuseSource = sourceLeaf === undefined || isDotLeaf(sourceLeaf.name);
				if (refuseSource || isRootPath(newPath) || isDotLeaf(newLeaf)) {
					if (!isRootPath(newPath)) {
						const trimmed = newPath.replace(/\/+$/, "");
						yield* resolveParent(state, trimmed, method, newPath, "ENOENT", "defer");
					}
					return yield* errnoError(method, refuseSource ? oldPath : newPath, "EBUSY");
				}
				const source = yield* resolveEntry(state, oldPath, method);
				// A directory may be renamed onto a trailing-slash path that does not
				// exist yet; a non-directory cannot (ENOTDIR on Linux).
				const destinationParent =
					source.entry._tag === "Directory" && /[^/]\/+$/.test(newPath)
						? yield* resolveParent(state, newPath.replace(/\/+$/, ""), method, newPath)
						: yield* resolveParent(state, newPath, method, newPath, "ENOTDIR");
				// KIT EXTENSION (case folding): the no-op
				// guard compares the QUERIED source leaf — XNU skips a byte-identical
				// rename, so `rename("dir", "dir")` over a stored `Dir` keeps `Dir`.
				if (source.parent.ino === destinationParent.inode && source.requestedName === destinationParent.name) {
					return transitionResult(state, undefined);
				}
				if (source.entry._tag === "Directory" && containsDirectory(state, source.entry.ino, destinationParent.inode)) {
					return yield* errnoError(method, newPath, "EINVAL", "Cannot move a directory into itself");
				}
				// KIT EXTENSION (case folding): one folded
				// lookup gives the destination's stored key and inode. A hit on the source
				// entry ITSELF (same directory, same stored key) is a case-only rename: it
				// rekeys the entry under the requested spelling, children attached, and
				// detaches nothing. Any other hit is replaced under its STORED spelling
				// (host-proven on APFS); a miss takes the requested spelling.
				const found = lookupEntry(state, destinationParent.entry, destinationParent.name);
				// KIT EXTENSION (normalization folding): a spelling-only rename respells
				// only on a case-insensitive volume; APFS's case-sensitive variant treats
				// a normalization-only rename as a no-op (host-proven on both).
				const caseOnly =
					!state.caseSensitive &&
					found !== undefined &&
					found[1] === source.entry.ino &&
					found[0] === source.name &&
					source.parent.ino === destinationParent.inode;
				if (found !== undefined && found[1] === source.entry.ino && !caseOnly) {
					return transitionResult(state, undefined);
				}
				const destinationName = found === undefined || caseOnly ? destinationParent.name : found[0];
				const destinationInode = caseOnly ? undefined : found?.[1];
				// END KIT EXTENSION (case folding)
				let destination: ResolvedEntry | undefined;
				if (destinationInode !== undefined) {
					destination = {
						parent: destinationParent.entry,
						name: destinationName,
						entry: yield* getInode(state, destinationInode, method, newPath),
						path: childPath(destinationParent.path, destinationName),
					};
					if (source.entry._tag === "Directory" && destination.entry._tag !== "Directory") {
						return yield* badResource(method, newPath, "ENOTDIR", "Cannot replace a non-directory with a directory");
					}
					if (source.entry._tag !== "Directory" && destination.entry._tag === "Directory") {
						return yield* badResource(method, newPath, "EISDIR", "Cannot replace a directory with a non-directory");
					}
					if (destination.entry._tag === "Directory" && HashMap.size(destination.entry.entries) > 0) {
						return yield* errnoError(method, newPath, "ENOTEMPTY", "Directory is not empty");
					}
				}
				const now = yield* DateTime.now;
				let nextState = state;
				if (destination !== undefined) {
					nextState = yield* detachEntry(nextState, destination, now, false, method, newPath);
				}

				const sourceParent = yield* getDirectory(nextState, source.parent.ino, method, oldPath);
				const moved = yield* getInode(nextState, source.entry.ino, method, oldPath);
				if (sourceParent.ino === destinationParent.inode) {
					nextState = setInode(nextState, {
						...sourceParent,
						entries: HashMap.set(HashMap.remove(sourceParent.entries, source.name), destinationName, moved.ino),
						mtime: now,
						ctime: now,
					});
				} else {
					const nextDestinationParent = yield* getDirectory(nextState, destinationParent.inode, method, newPath);
					nextState = setInode(nextState, {
						...sourceParent,
						entries: HashMap.remove(sourceParent.entries, source.name),
						nlink: moved._tag === "Directory" ? sourceParent.nlink - 1 : sourceParent.nlink,
						mtime: now,
						ctime: now,
					});
					nextState = setInode(nextState, {
						...nextDestinationParent,
						entries: HashMap.set(nextDestinationParent.entries, destinationName, moved.ino),
						nlink: moved._tag === "Directory" ? nextDestinationParent.nlink + 1 : nextDestinationParent.nlink,
						mtime: now,
						ctime: now,
					});
				}
				nextState = setInode(nextState, { ...moved, ctime: now });
				return transitionResult(nextState, undefined, [
					{ _tag: "Remove", path: source.path },
					{ _tag: "Create", path: childPath(destinationParent.path, destinationName) },
				]);
			}),
		);
	});

// =============================================================================
// copy operations
// =============================================================================

// PORT NOTE: `depth` bounds the recursion at MAX_NESTING_DEPTH, failing typed —
// upstream recursed unbounded.
const cloneInode: (
	state: State,
	source: InodeEntry,
	context: CloneContext,
	depth?: number,
) => Effect.Effect<readonly [State, Inode], PlatformError> = Effect.fnUntraced(function* (
	state,
	source,
	context,
	depth = 0,
) {
	const { method, sourcePath: path, preserveTimestamps } = context;
	if (depth > MAX_NESTING_DEPTH) {
		return yield* volumeLimit(method, path, "Directory tree exceeds the maximum nesting depth");
	}
	const applyMetadata = (state: State, entry: InodeEntry): State =>
		setInode(state, {
			...entry,
			mode: source.mode,
			mtime: preserveTimestamps ? source.mtime : entry.mtime,
		});
	return yield* InodeEntry.$match(source, {
		File: (source) =>
			Effect.gen(function* () {
				const [createdState, inode] = yield* createFile(state, source.data);
				const nextState = applyMetadata(createdState, yield* getInode(createdState, inode, method, path));
				return [nextState, inode] as const;
			}),
		SymbolicLink: (source) =>
			Effect.gen(function* () {
				const [createdState, inode] = yield* createSymbolicLink(state, source.target);
				const nextState = applyMetadata(createdState, yield* getInode(createdState, inode, method, path));
				return [nextState, inode] as const;
			}),
		Directory: (source) =>
			Effect.gen(function* () {
				let [nextState, inode] = yield* createDirectory(state);
				const children = [...source.entries].sort(([left], [right]) => left.localeCompare(right));
				for (const [name, childInode] of children) {
					const child = yield* getInode(nextState, childInode, method, path);
					const [clonedState, clone] = yield* cloneInode(nextState, child, context, depth + 1);
					nextState = clonedState;
					if (child._tag === "Directory") {
						nextState = yield* attachDirectory(nextState, inode, name, clone, method);
					} else {
						nextState = yield* linkInode(nextState, inode, name, clone, method);
					}
				}
				nextState = applyMetadata(nextState, yield* getDirectory(nextState, inode, method, path));
				return [nextState, inode] as const;
			}),
		// KIT EXTENSION (special entries): `copy` (and a directory copy reaching
		// one) refuses a special entry rather than inventing one — the transition
		// is atomic, so nothing is committed.
		Special: () => Effect.fail(noDevice(method, path)),
	});
});

// PORT NOTE: `depth` bounds the recursion at MAX_NESTING_DEPTH, failing typed —
// upstream recursed unbounded.
const validateCopyDirectoryContents: (
	state: State,
	source: DirectoryInode,
	destination: DirectoryInode,
	overwrite: boolean,
	method: string,
	path: string,
	depth?: number,
) => Effect.Effect<void, PlatformError> = Effect.fnUntraced(function* (
	state,
	source,
	destination,
	overwrite,
	method,
	path,
	depth = 0,
) {
	if (depth > MAX_NESTING_DEPTH) {
		return yield* volumeLimit(method, path, "Directory tree exceeds the maximum nesting depth");
	}
	for (const [name, sourceInode] of source.entries) {
		const sourceEntry = yield* getInode(state, sourceInode, method, path);
		// KIT EXTENSION (case folding): folded lookup.
		const destinationInode = findEntry(state, destination, name);
		if (destinationInode === undefined) continue;
		const destinationEntry = yield* getInode(state, destinationInode, method, path);
		if (sourceEntry._tag === "Directory" && destinationEntry._tag === "Directory") {
			yield* validateCopyDirectoryContents(state, sourceEntry, destinationEntry, overwrite, method, path, depth + 1);
			continue;
		}
		// KIT EXTENSION (errno fidelity): node's `fs.cp` checks entry kinds before
		// it consults `force`, so a kind mismatch fails even without overwrite.
		if (sourceEntry._tag === "Directory") {
			return yield* errnoError(
				method,
				path,
				"ERR_FS_CP_DIR_TO_NON_DIR",
				"Cannot replace a non-directory with a directory",
			);
		}
		if (destinationEntry._tag === "Directory") {
			return yield* errnoError(
				method,
				path,
				"ERR_FS_CP_NON_DIR_TO_DIR",
				"Cannot replace a directory with a non-directory",
			);
		}
		// A file-onto-file conflict without overwrite is left to the caller's
		// top-level AlreadyExists, so a kind mismatch anywhere in the tree wins.
	}
});

// PORT NOTE: `depth` bounds the recursion at MAX_NESTING_DEPTH, failing typed —
// upstream recursed unbounded.
const copyDirectoryContents: (
	state: State,
	source: DirectoryInode,
	destination: DirectoryInode,
	method: string,
	path: string,
	preserveTimestamps: boolean,
	depth?: number,
) => Effect.Effect<State, PlatformError> = Effect.fnUntraced(function* (
	state,
	source,
	destination,
	method,
	path,
	preserveTimestamps,
	depth = 0,
) {
	if (depth > MAX_NESTING_DEPTH) {
		return yield* volumeLimit(method, path, "Directory tree exceeds the maximum nesting depth");
	}
	let nextState = state;
	const cloneContext = { method, sourcePath: path, preserveTimestamps } satisfies CloneContext;
	const children = [...source.entries].sort(([left], [right]) => left.localeCompare(right));
	for (const [name, sourceInode] of children) {
		const sourceEntry = yield* getInode(nextState, sourceInode, method, path);
		const currentDestination = yield* getDirectory(nextState, destination.ino, method, path);
		// KIT EXTENSION (case folding): a folded-equal
		// destination child is detached by its STORED key and the copy linked under
		// the SOURCE spelling — node's async `fs.cp` unlinks then recreates
		// (host-proven: `x.txt` replaced from `X.txt` lists as `X.txt`).
		const found = lookupEntry(nextState, currentDestination, name);
		const destinationName = found?.[0] ?? name;
		const destinationInode = found?.[1];
		if (sourceEntry._tag === "Directory" && destinationInode !== undefined) {
			const destinationEntry = yield* getInode(nextState, destinationInode, method, path);
			if (destinationEntry._tag === "Directory") {
				nextState = yield* copyDirectoryContents(
					nextState,
					sourceEntry,
					destinationEntry,
					method,
					path,
					preserveTimestamps,
					depth + 1,
				);
				continue;
			}
		}
		if (destinationInode !== undefined) {
			const destinationEntry = yield* getInode(nextState, destinationInode, method, path);
			const now = yield* DateTime.now;
			nextState = yield* detachEntry(
				nextState,
				{
					parent: currentDestination,
					name: destinationName,
					entry: destinationEntry,
					path: childPath(path, destinationName),
				},
				now,
				false,
				method,
				path,
			);
		}
		const [clonedState, clone] = yield* cloneInode(nextState, sourceEntry, cloneContext);
		nextState = clonedState;
		if (sourceEntry._tag === "Directory") {
			nextState = yield* attachDirectory(nextState, destination.ino, name, clone, method);
		} else {
			nextState = yield* linkInode(nextState, destination.ino, name, clone, method);
		}
	}
	return nextState;
});

const resolveCopyFileDestination = Effect.fnUntraced(function* (state: State, path: string, method: string) {
	let candidate = path;
	while (true) {
		const unresolved = yield* Effect.result(
			resolve(state, candidate, {
				followFinalSymbolicLink: false,
				method,
			}),
		);
		if (unresolved._tag === "Failure") {
			if (unresolved.failure.reason._tag === "NotFound") {
				return yield* resolveParent(state, candidate, method, path, "EISDIR");
			}
			return yield* withSystemErrorPath(unresolved.failure, method, path);
		}
		if (unresolved.success.entry._tag !== "SymbolicLink") {
			return yield* resolveParent(state, unresolved.success.path, method, path);
		}
		const resolved = yield* Effect.result(resolve(state, candidate, { method }));
		if (resolved._tag === "Success") {
			return yield* resolveParent(state, resolved.success.path, method, path);
		}
		if (resolved.failure.reason._tag !== "NotFound" || unresolved.success.entry.target.length === 0) {
			return yield* withSystemErrorPath(resolved.failure, method, path);
		}
		candidate = symbolicLinkTargetPath(unresolved.success.path, unresolved.success.entry.target);
	}
});

const copyFileUnlocked = Effect.fnUntraced(function* (state: State, fromPath: string, toPath: string) {
	const method = "copyFile";
	const source = yield* resolve(state, fromPath, { method }).pipe(
		Effect.mapError((error) => withSystemErrorPath(error, method, fromPath)),
	);
	// KIT EXTENSION (special entries): a special source has no content to copy.
	if (source.entry._tag === "Special") {
		return yield* noDevice(method, fromPath);
	}
	if (source.entry._tag !== "File") {
		return yield* badResource(method, fromPath, "EISDIR", "Source is not a file");
	}
	const sourceFile = source.entry;
	const destination = yield* resolveCopyFileDestination(state, toPath, method);
	// KIT EXTENSION (case folding): folded lookup.
	const existingInode = findEntry(state, destination.entry, destination.name);
	if (existingInode === source.inode) return [state, false] as const;

	if (existingInode !== undefined) {
		const existing = yield* getInode(state, existingInode, method, toPath);
		// KIT EXTENSION (special entries): nor does a special destination take any.
		if (existing._tag === "Special") {
			return yield* noDevice(method, toPath);
		}
		if (existing._tag !== "File") {
			return yield* badResource(method, toPath, "EISDIR", "Destination is a directory");
		}
		const data = yield* Effect.try({
			try: () => sourceFile.data.slice(),
			catch: () => volumeLimit(method, toPath, "Unable to allocate file bytes"),
		});
		const now = yield* DateTime.now;
		return [
			setInode(state, {
				...existing,
				data,
				mode: sourceFile.mode,
				mtime: now,
				ctime: now,
			}),
			true,
		] as const;
	}

	const [clonedState, inode] = yield* cloneInode(state, sourceFile, {
		method,
		sourcePath: fromPath,
		preserveTimestamps: false,
	});
	const nextState = yield* linkInode(clonedState, destination.inode, destination.name, inode, method);
	return [nextState, true] as const;
});

const copyEntryUnlocked = Effect.fnUntraced(function* (
	state: State,
	fromPath: string,
	toPath: string,
	overwrite: boolean,
	preserveTimestamps: boolean,
) {
	const method = "copy";
	const source = yield* resolve(state, fromPath, {
		followFinalSymbolicLink: false,
		method,
	}).pipe(Effect.mapError((error) => withSystemErrorPath(error, method, fromPath)));
	// KIT EXTENSION (errno fidelity, #1339): a `.` or `..` leaf names an
	// existing directory — `fs.cp` stats the destination, so `dir/.` IS `dir`
	// and `dir/..` the directory holding it — never a new entry. The ancestor
	// check below still runs against the directory HOLDING the leaf, because
	// node walks the destination's lexical `dirname` for the source, and the
	// dirname of `dir/..` is `dir` (host-probed on macOS and Linux).
	const destination = yield* resolveParent(state, toPath, method, toPath, "ENOENT", "defer");
	if (source.entry._tag === "Directory" && containsDirectory(state, source.inode, destination.inode)) {
		return yield* errnoError(method, toPath, "ERR_FS_CP_EINVAL", "Cannot copy a directory into itself");
	}

	// KIT EXTENSION (case folding): an existing
	// folded-equal destination is detached by its STORED key and the copy linked
	// under the REQUESTED spelling — node's async `fs.cp` unlinks then recreates
	// (host-proven: `a.txt` copied onto `B.TXT` over `b.txt` lists as `B.TXT`).
	const found: readonly [string, Inode] | undefined = isDotLeaf(destination.name)
		? [
				destination.name,
				(yield* resolve(state, toPath, { method }).pipe(
					Effect.mapError((error) => withSystemErrorPath(error, method, toPath)),
				)).inode,
			]
		: lookupEntry(state, destination.entry, destination.name);
	const destinationName = found?.[0] ?? destination.name;
	const existingInode = found?.[1];
	let existing: InodeEntry | undefined;
	if (existingInode !== undefined) {
		existing = yield* getInode(state, existingInode, method, toPath);
		// KIT EXTENSION (errno fidelity): node's `fs.cp` rejects a source and
		// destination that are one inode (the same path, or two hard links) and
		// a directory/non-directory mismatch BEFORE it consults `force`, with its
		// own ERR_FS_CP_* codes (tag Unknown).
		if (existingInode === source.inode) {
			return yield* errnoError(method, toPath, "ERR_FS_CP_EINVAL", "Source and destination are the same entry");
		}
		if (source.entry._tag === "Directory" && existing._tag !== "Directory") {
			return yield* errnoError(method, toPath, "ERR_FS_CP_DIR_TO_NON_DIR", "Destination is not a directory");
		}
		if (source.entry._tag !== "Directory" && existing._tag === "Directory") {
			return yield* errnoError(method, toPath, "ERR_FS_CP_NON_DIR_TO_DIR", "Destination is a directory");
		}
		if (source.entry._tag === "Directory" && existing._tag === "Directory") {
			yield* validateCopyDirectoryContents(state, source.entry, existing, overwrite, method, toPath);
		}
		// PORT NOTE: upstream reported `fromPath` here — the one conflict arm in
		// this function blaming the SOURCE while every sibling arm reports the
		// destination. The conflict is the existing DESTINATION entry, so the
		// error names `toPath` (upstream 6573 bug, fixed in this port).
		// Known divergence, kept: node's `fs.cp` without `force` silently keeps
		// an existing destination instead of failing.
		if (!overwrite) return yield* alreadyExists(method, toPath);
	}

	if (source.entry._tag === "Directory" && existing?._tag === "Directory") {
		const nextState = yield* copyDirectoryContents(state, source.entry, existing, method, toPath, preserveTimestamps);
		return [nextState, true] as const;
	}

	let [nextState, inode] = yield* cloneInode(state, source.entry, {
		method,
		sourcePath: fromPath,
		preserveTimestamps,
	});
	const entry = yield* getInode(nextState, inode, method, toPath);
	const now = yield* DateTime.now;
	if (existing !== undefined) {
		nextState = yield* detachEntry(
			nextState,
			{
				parent: destination.entry,
				name: destinationName,
				entry: existing,
				path: childPath(destination.path, destinationName),
			},
			now,
			true,
			method,
			toPath,
		);
	}
	if (entry._tag === "Directory") {
		nextState = yield* attachDirectory(nextState, destination.inode, destination.name, inode, method);
	} else {
		nextState = yield* linkInode(nextState, destination.inode, destination.name, inode, method);
	}
	return [nextState, true] as const;
});

const copyFile = (volume: Volume) =>
	Effect.fnUntraced(function* (fromPath: string, toPath: string) {
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const existing = yield* Effect.result(resolve(state, toPath, { method: "copyFile" }));
				const [nextState, changed] = yield* copyFileUnlocked(state, fromPath, toPath);
				if (!changed) return transitionResult(nextState, undefined);
				const destination = yield* resolve(nextState, toPath, { method: "copyFile" });
				return transitionResult(
					nextState,
					undefined,
					existing._tag === "Success"
						? inodeUpdateEvents(nextState, destination.inode)
						: [{ _tag: "Create", path: destination.path }],
				);
			}),
		);
	});

const copy = (volume: Volume) =>
	Effect.fnUntraced(function* (
		fromPath: string,
		toPath: string,
		options?: { readonly overwrite?: boolean | undefined; readonly preserveTimestamps?: boolean | undefined },
	) {
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const existing = yield* Effect.result(
					resolve(state, toPath, {
						followFinalSymbolicLink: false,
						method: "copy",
					}),
				);
				const [nextState, changed] = yield* copyEntryUnlocked(
					state,
					fromPath,
					toPath,
					options?.overwrite === true,
					options?.preserveTimestamps === true,
				);
				if (!changed) return transitionResult(nextState, undefined);
				const destination = yield* resolve(nextState, toPath, {
					followFinalSymbolicLink: false,
					method: "copy",
				});
				return transitionResult(nextState, undefined, [
					{
						_tag: existing._tag === "Success" ? "Update" : "Create",
						path: destination.path,
					},
				]);
			}),
		);
	});

// =============================================================================
// open file descriptors
// =============================================================================

const openDescriptorUnlocked: (
	state: State,
	path: string,
	options?: OpenOptions,
) => Effect.Effect<readonly [State, OpenFileDescriptor], PlatformError> = Effect.fnUntraced(
	function* (state, path, options) {
		const flag = options?.flag ?? "r";
		if (!isOpenFlag(flag)) {
			return yield* argumentError("open", "flag must be a supported file-open flag");
		}
		const mode = openMode(flag);
		yield* validateMode("open", options?.mode);
		let entry: FileInode | DirectoryInode | undefined;
		let candidatePath = path;
		let nextState = state;

		while (entry === undefined) {
			const unresolved = yield* Effect.result(
				resolve(nextState, candidatePath, {
					followFinalSymbolicLink: false,
					method: "open",
				}),
			);

			if (unresolved._tag === "Success") {
				if (mode.exclusive) {
					return yield* alreadyExists("open", path);
				}
				// KIT EXTENSION (FileSystem.open noFollow): O_NOFOLLOW refuses a
				// symbolic link as the final component with ELOOP, dangling or not,
				// with or without O_CREAT; O_EXCL is checked first (EEXIST above),
				// and a link earlier in the path is still followed.
				if (options?.noFollow === true && unresolved.success.entry._tag === "SymbolicLink") {
					return yield* badResource("open", path, "ELOOP", "Too many symbolic links");
				}
				const resolved = yield* Effect.result(resolve(nextState, candidatePath, { method: "open" }));
				if (resolved._tag === "Failure") {
					if (
						unresolved.success.entry._tag === "SymbolicLink" &&
						unresolved.success.entry.target.length > 0 &&
						resolved.failure.reason._tag === "NotFound" &&
						mode.create
					) {
						candidatePath = symbolicLinkTargetPath(unresolved.success.path, unresolved.success.entry.target);
						continue;
					}
					return yield* withSystemErrorPath(resolved.failure, "open", path);
				}
				// KIT EXTENSION (special entries): no descriptor on a special entry,
				// whatever the flag — so `writeFile` onto one fails here too.
				if (resolved.success.entry._tag === "Special") {
					return yield* noDevice("open", path);
				}
				// KIT EXTENSION (directory descriptors): a directory opens for reading
				// only. A flag that asks to write is EISDIR.
				if (
					resolved.success.entry._tag === "SymbolicLink" ||
					(resolved.success.entry._tag === "Directory" && mode.writable)
				) {
					return yield* badResource("open", path, "EISDIR");
				}
				entry = resolved.success.entry;
				if (entry._tag === "File" && mode.truncate) {
					const now = yield* DateTime.now;
					entry = {
						...entry,
						data: new Uint8Array(),
						mtime: now,
						ctime: now,
					};
					nextState = setInode(nextState, entry);
				}
				continue;
			}

			if (unresolved.failure.reason._tag !== "NotFound" || !mode.create) {
				return yield* withSystemErrorPath(unresolved.failure, "open", path);
			}
			const parent = yield* resolveParent(nextState, candidatePath, "open", path, "EISDIR");
			// KIT EXTENSION (case folding)
			if (findEntry(nextState, parent.entry, parent.name) !== undefined) {
				continue;
			}
			const [createdState, inode] = yield* createFile(nextState);
			nextState = createdState;
			let created = yield* getInode(nextState, inode, "open", path);
			if (created._tag !== "File") {
				return yield* Effect.die(new Error("MemoryFileSystem.createFile produced a non-file inode"));
			}
			if (options?.mode !== undefined) {
				created = {
					...created,
					mode: FILE_TYPE_MODE | (options.mode & PERMISSION_MODE),
				};
				nextState = setInode(nextState, created);
			}
			const linked = yield* Effect.result(linkInode(nextState, parent.inode, parent.name, inode, "open"));
			if (linked._tag === "Failure") {
				nextState = reclaimInode(nextState, created);
				if (linked.failure.reason._tag === "AlreadyExists" && !mode.exclusive) {
					continue;
				}
				return yield* linked.failure;
			}
			nextState = linked.success;
			const linkedEntry = yield* getInode(nextState, inode, "open", path);
			if (linkedEntry._tag !== "File") {
				return yield* Effect.die(new Error("MemoryFileSystem.linkInode produced a non-file inode"));
			}
			entry = linkedEntry;
		}

		const fd = FileDescriptor(nextState.nextDescriptor);
		const descriptor: OpenFileDescriptor = {
			fd,
			inode: entry.ino,
			readable: mode.readable,
			writable: mode.writable,
			append: mode.append,
			position: BigInt(0),
		};
		return [
			{
				...nextState,
				nextDescriptor: nextState.nextDescriptor + 1,
				descriptors: HashMap.set(nextState.descriptors, fd, descriptor),
				inodes: HashMap.set(nextState.inodes, entry.ino, {
					...entry,
					openCount: entry.openCount + 1,
				}),
			},
			descriptor,
		] as const;
	},
);

const openDescriptor: (
	volume: Volume,
	path: string,
	options?: OpenOptions,
) => Effect.Effect<FileDescriptor, PlatformError> = Effect.fnUntraced(function* (volume, path, options) {
	return yield* volume.mutate((state) =>
		Effect.gen(function* () {
			const existing = yield* Effect.result(resolve(state, path, { method: "open" }));
			const [nextState, descriptor] = yield* openDescriptorUnlocked(state, path, options);
			const mode = openMode(options?.flag ?? "r");
			const tag = existing._tag === "Failure" ? "Create" : mode.truncate ? "Update" : undefined;
			if (tag === undefined) return transitionResult(nextState, descriptor.fd);
			const resolved = yield* resolve(nextState, path, { method: "open" });
			return transitionResult(
				nextState,
				descriptor.fd,
				tag === "Update" ? inodeUpdateEvents(nextState, descriptor.inode) : [{ _tag: "Create", path: resolved.path }],
			);
		}),
	);
});

const closeDescriptorUnlocked = (state: State, fd: FileDescriptor): State => {
	const descriptor = Option.getOrUndefined(HashMap.get(state.descriptors, fd));
	if (descriptor === undefined) return state;
	let nextState = {
		...state,
		descriptors: HashMap.remove(state.descriptors, fd),
	};
	const entry = findInode(nextState, descriptor.inode);
	if (entry === undefined) return nextState;
	const nextEntry = { ...entry, openCount: entry.openCount - 1 };
	nextState = setInode(nextState, nextEntry);
	return reclaimInode(nextState, nextEntry);
};

// NOTE: Closing is idempotent so a scope finalizer cannot decrement an inode's
// open-reference count more than once.
const closeDescriptor = Effect.fnUntraced(function* (volume: Volume, fd: FileDescriptor) {
	return yield* volume.mutate((state) =>
		Effect.succeed(transitionResult(closeDescriptorUnlocked(state, fd), undefined)),
	);
});

// KIT EXTENSION (file identity): the one device number of every entry, shared
// by `stat` and the inspection view so the two cannot disagree.
/** @internal */
export const VOLUME_DEVICE = 0;

const fileInfo = (entry: InodeEntry): FileSystem.File.Info => ({
	// KIT EXTENSION (special entries): a special entry reports its kind.
	type: entryType(entry),
	mtime: Option.some(DateTime.toDateUtc(entry.mtime)),
	atime: Option.some(DateTime.toDateUtc(entry.atime)),
	birthtime: Option.some(DateTime.toDateUtc(entry.birthtime)),
	dev: BigInt(VOLUME_DEVICE),
	ino: Option.some(BigInt(entry.ino)),
	mode: entry.mode,
	nlink: Option.some(BigInt(entry.nlink)),
	uid: Option.some(entry.uid),
	gid: Option.some(entry.gid),
	rdev: Option.some(0n),
	size: ByteSize.bytes(
		entry._tag === "File"
			? entry.data.length
			: entry._tag === "SymbolicLink"
				? new TextEncoder().encode(entry.target).length
				: 0,
	),
	blksize: Option.none(),
	blocks: Option.none(),
});

// `explicit` is `File.ReadOptions.position`: the read happens at that offset
// and the cursor is left where it was (node reads the descriptor with a
// position and skips the cursor update); without it the read happens at the
// cursor and advances it.
const readDescriptorUnlocked = Effect.fnUntraced(function* (
	state: State,
	fd: FileDescriptor,
	length: number,
	method: string,
	explicit?: bigint | undefined,
) {
	// KIT EXTENSION (directory descriptors): node answers an empty read without
	// a syscall, so it succeeds on a directory too.
	if (length === 0) {
		yield* getOpenEntry(state, fd, method, "readable");
		return { state, bytes: new Uint8Array(0), size: 0 };
	}
	const [descriptor, entry] = yield* getOpenFile(state, fd, method, "readable");
	const position = Number(explicit ?? descriptor.position);
	if (!Number.isSafeInteger(position) || position < 0) {
		return yield* volumeLimit(method, fd, "Invalid file position");
	}
	const now = yield* DateTime.now;
	const bytesRead = Math.min(length, Math.max(0, entry.data.length - position));
	return {
		state: {
			...state,
			descriptors:
				explicit === undefined
					? HashMap.set(state.descriptors, fd, {
							...descriptor,
							position: BigInt(position + bytesRead),
						})
					: state.descriptors,
			inodes: HashMap.set(state.inodes, entry.ino, { ...entry, atime: now }),
		},
		bytes: entry.data.subarray(position, position + bytesRead),
		size: bytesRead,
	};
});

// node validates a negative position before touching the descriptor, as a
// BadArgument with the node adapter's own description.
const negativePosition = (method: string): PlatformError =>
	argumentError(method, "Cannot read before the start of the file");

const readDescriptor = (
	volume: Volume,
	fd: FileDescriptor,
	buffer: Uint8Array,
	method: string,
	options?: FileSystem.File.ReadOptions,
) => {
	const explicit = options?.position;
	if (explicit !== undefined && explicit < BigInt(0)) {
		return Effect.fail(negativePosition(method));
	}
	return volume.mutate((state) =>
		Effect.map(readDescriptorUnlocked(state, fd, buffer.length, method, explicit), (result) => {
			buffer.set(result.bytes);
			return transitionResult(result.state, result.size);
		}),
	);
};

const writeDescriptorUnlocked = Effect.fnUntraced(function* (
	state: State,
	fd: FileDescriptor,
	buffer: Uint8Array,
	method: string,
) {
	const [descriptor, entry] = yield* getOpenFile(state, fd, method, "writable");
	if (buffer.length === 0) {
		return [state, 0] as const;
	}
	const position = descriptor.append ? entry.data.length : Number(descriptor.position);
	if (!Number.isSafeInteger(position) || position < 0) {
		return yield* volumeLimit(method, fd, "Invalid file position");
	}
	const length = position + buffer.length;
	if (!Number.isSafeInteger(length)) {
		return yield* volumeLimit(method, fd, "File is too large");
	}
	const now = yield* DateTime.now;
	const data = length > entry.data.length ? yield* allocateBytes(length, fd, method) : entry.data;
	const descriptors = descriptor.append
		? state.descriptors
		: HashMap.set(state.descriptors, fd, {
				...descriptor,
				position: BigInt(length),
			});
	const nextState = {
		...state,
		descriptors,
		inodes: HashMap.set(state.inodes, entry.ino, {
			...entry,
			data,
			mtime: now,
			ctime: now,
		}),
	};
	if (data !== entry.data) {
		data.set(entry.data);
	}
	// NOTE: This is the only mutation of committed file bytes. All typed failure and
	// allocation points have completed, and the volume permit excludes readers.
	data.set(buffer, position);
	return [nextState, buffer.length] as const;
});

const writeDescriptor = (volume: Volume, fd: FileDescriptor, buffer: Uint8Array, method: string) =>
	volume.mutate((state) =>
		Effect.gen(function* () {
			const [nextState, written] = yield* writeDescriptorUnlocked(state, fd, buffer, method);
			if (written === 0) return transitionResult(nextState, written);
			const descriptor = Option.getOrUndefined(HashMap.get(nextState.descriptors, fd));
			return transitionResult(
				nextState,
				written,
				descriptor === undefined ? [] : inodeUpdateEvents(nextState, descriptor.inode),
			);
		}),
	);

// =============================================================================
// file handles
// =============================================================================

class MemoryFile implements FileSystem.File {
	readonly [FileSystem.FileTypeId]: typeof FileSystem.FileTypeId = FileSystem.FileTypeId;
	readonly fd: FileDescriptor;
	private readonly volume: Volume;

	constructor(volume: Volume, fd: FileDescriptor) {
		this.volume = volume;
		this.fd = fd;
	}

	get stat(): Effect.Effect<FileSystem.File.Info, PlatformError> {
		return this.volume.withState((state) =>
			Effect.map(getOpenEntry(state, this.fd, "stat"), ([, entry]) => fileInfo(entry)),
		);
	}

	get sync(): Effect.Effect<void, PlatformError> {
		return this.volume.withState((state) => Effect.asVoid(getOpenEntry(state, this.fd, "sync")));
	}

	seek(offset: bigint, from: FileSystem.SeekMode): Effect.Effect<bigint, PlatformError> {
		return this.volume.mutate((state) =>
			Effect.suspend(() => {
				const descriptor = Option.getOrUndefined(HashMap.get(state.descriptors, this.fd));
				if (descriptor === undefined) return Effect.succeed(transitionResult(state, BigInt(0)));
				const position = from === "start" ? offset : descriptor.position + offset;
				if (position < BigInt(0)) {
					return Effect.fail(argumentError("seek", "Cannot seek before the start of the file"));
				}
				return Effect.succeed(
					transitionResult(
						{
							...state,
							descriptors: HashMap.set(state.descriptors, this.fd, {
								...descriptor,
								position,
							}),
						},
						position,
					),
				);
			}),
		);
	}

	read(buffer: Uint8Array, options?: FileSystem.File.ReadOptions): Effect.Effect<number, PlatformError> {
		return readDescriptor(this.volume, this.fd, buffer, "read", options);
	}

	readAlloc(
		size: number,
		options?: FileSystem.File.ReadOptions,
	): Effect.Effect<Option.Option<Uint8Array>, PlatformError> {
		if (!Number.isSafeInteger(size) || size < 0) {
			return Effect.fail(argumentError("readAlloc", "size must be a non-negative safe integer"));
		}
		return Effect.flatMap(allocateBytes(size, this.fd, "readAlloc"), (buffer) =>
			Effect.map(readDescriptor(this.volume, this.fd, buffer, "readAlloc", options), (bytesRead) =>
				bytesRead === 0 ? Option.none() : Option.some(bytesRead === size ? buffer : buffer.slice(0, bytesRead)),
			),
		);
	}

	truncate(length = 0): Effect.Effect<void, PlatformError> {
		const volume = this.volume;
		const fd = this.fd;
		return Effect.flatMap(validateSize("truncate", length), (size) =>
			volume.mutate((state) =>
				Effect.gen(function* () {
					const [descriptor, entry] = yield* getOpenFile(state, fd, "truncate", "writable");
					const now = yield* DateTime.now;
					const data = yield* allocateBytes(size, fd, "truncate");
					data.set(entry.data.subarray(0, size));
					const nextState = {
						...state,
						descriptors:
							!descriptor.append && descriptor.position > BigInt(size)
								? HashMap.set(state.descriptors, fd, { ...descriptor, position: BigInt(size) })
								: state.descriptors,
						inodes: HashMap.set(state.inodes, entry.ino, {
							...entry,
							data,
							mtime: now,
							ctime: now,
						}),
					};
					return transitionResult(nextState, undefined, inodeUpdateEvents(nextState, descriptor.inode));
				}),
			),
		);
	}

	write(buffer: Uint8Array): Effect.Effect<number, PlatformError> {
		return writeDescriptor(this.volume, this.fd, buffer, "write");
	}

	writeAll(buffer: Uint8Array): Effect.Effect<void, PlatformError> {
		return Effect.asVoid(writeDescriptor(this.volume, this.fd, buffer, "writeAll"));
	}
}

const open = (volume: Volume) => (path: string, options?: OpenOptions) =>
	Effect.acquireRelease(openDescriptor(volume, path, options), (fd) => closeDescriptor(volume, fd)).pipe(
		Effect.map((fd) => new MemoryFile(volume, fd)),
	);

// =============================================================================
// filesystem operations
// =============================================================================

// NOTE: Permission bits are metadata only until the adapter models a virtual process
// identity, so `access` deliberately checks existence rather than permissions.
const access = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string) {
		yield* volume.withState((state) => Effect.asVoid(resolve(state, path, { method: "access" })));
	});

// PORT NOTE: iterative frame stack where upstream recursed, preserving the
// pre-order, per-directory-sorted output order exactly.
const collectDirectoryEntries = (
	state: State,
	directory: DirectoryInode,
	recursive: boolean,
	prefix = "",
): Array<string> => {
	const output: Array<string> = [];
	interface Frame {
		readonly names: Array<string>;
		readonly directory: DirectoryInode;
		readonly prefix: string;
		index: number;
	}
	const frames: Array<Frame> = [{ names: [...HashMap.keys(directory.entries)].sort(), directory, prefix, index: 0 }];
	while (frames.length > 0) {
		const frame = frames[frames.length - 1];
		if (frame.index >= frame.names.length) {
			frames.pop();
			continue;
		}
		const name = frame.names[frame.index];
		frame.index += 1;
		const relativePath = frame.prefix.length === 0 ? name : `${frame.prefix}/${name}`;
		output.push(relativePath);
		if (!recursive) continue;
		// KIT EXTENSION (case folding): `name` is a stored key; exact hit.
		const inode = findEntry(state, frame.directory, name);
		const child = inode === undefined ? undefined : findInode(state, inode);
		if (child?._tag === "Directory") {
			frames.push({
				names: [...HashMap.keys(child.entries)].sort(),
				directory: child,
				prefix: relativePath,
				index: 0,
			});
		}
	}
	return output;
};

const readDirectory = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string, options?: { readonly recursive?: boolean | undefined }) {
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const resolved = yield* resolve(state, path, { method: "readDirectory" });
				if (resolved.entry._tag !== "Directory") {
					return yield* badResource("readDirectory", path, "ENOTDIR");
				}
				const nextState = setInode(state, { ...resolved.entry, atime: yield* DateTime.now });
				return transitionResult(
					nextState,
					collectDirectoryEntries(nextState, resolved.entry, options?.recursive === true),
				);
			}),
		);
	});

// The volume knows every entry's kind, so no entry is ever "Unknown" and core's
// derived glob never falls back to `stat`. A link reports itself, not its target.
const readDirectoryEntries = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string) {
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const resolved = yield* resolve(state, path, { method: "readDirectoryEntries" });
				if (resolved.entry._tag !== "Directory") {
					return yield* badResource("readDirectoryEntries", path, "ENOTDIR");
				}
				const directory = resolved.entry;
				const nextState = setInode(state, { ...directory, atime: yield* DateTime.now });
				const entries: Array<FileSystem.DirectoryEntry> = [];
				for (const name of [...HashMap.keys(directory.entries)].sort()) {
					// KIT EXTENSION (case folding): `name` is a stored key; exact hit.
					const inode = findEntry(nextState, directory, name);
					const child = inode === undefined ? undefined : findInode(nextState, inode);
					entries.push({ name, type: child === undefined ? "Unknown" : entryType(child) });
				}
				return transitionResult(nextState, entries);
			}),
		);
	});

const readFile = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string) {
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const resolved = yield* resolve(state, path, { method: "readFile" });
				// KIT EXTENSION (special entries)
				if (resolved.entry._tag === "Special") {
					return yield* noDevice("readFile", path);
				}
				if (resolved.entry._tag !== "File") {
					return yield* badResource("readFile", path, "EISDIR");
				}
				const nextState = setInode(state, { ...resolved.entry, atime: yield* DateTime.now });
				return transitionResult(nextState, resolved.entry.data.slice());
			}),
		);
	});

const writeFile =
	(volume: Volume) =>
	(
		path: string,
		data: Uint8Array,
		options?: { readonly flag?: FileSystem.OpenFlag | undefined; readonly mode?: number | undefined },
	): Effect.Effect<void, PlatformError> =>
		volume
			.mutate((state) =>
				Effect.gen(function* () {
					const existing = yield* Effect.result(resolve(state, path, { method: "writeFile" }));
					let [nextState, descriptor] = yield* openDescriptorUnlocked(state, path, {
						flag: options?.flag ?? "w",
						mode: options?.mode,
					});
					const [writtenState] = yield* writeDescriptorUnlocked(nextState, descriptor.fd, data, "writeAll");
					nextState = writtenState;
					nextState = closeDescriptorUnlocked(nextState, descriptor.fd);
					const mode = openMode(options?.flag ?? "w");
					const tag = existing._tag === "Failure" ? "Create" : mode.truncate || data.length > 0 ? "Update" : undefined;
					if (tag === undefined) return transitionResult(nextState, undefined);
					const resolved = yield* resolve(nextState, path, { method: "writeFile" });
					return transitionResult(
						nextState,
						undefined,
						tag === "Update" ? inodeUpdateEvents(nextState, resolved.inode) : [{ _tag: "Create", path: resolved.path }],
					);
				}),
			)
			.pipe(Effect.mapError((error) => withOperationError(error, "writeFile", path)));

// node validates the length as an integer, then clamps a negative one to 0
// (`truncate(path, -1)` empties the file rather than failing).
const validateSize = (method: string, size: number | undefined) => {
	const value = size ?? 0;
	return Number.isSafeInteger(value)
		? Effect.succeed(Math.max(0, value))
		: Effect.fail(argumentError(method, "size must be a safe integer"));
};

const allocatePathBytes = (length: number, method: string, path: string) =>
	Effect.try({
		try: () => new Uint8Array(length),
		catch: () => volumeLimit(method, path, "Unable to allocate file bytes"),
	});

const truncate = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string, length?: number) {
		const size = yield* validateSize("truncate", length);
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const resolved = yield* resolve(state, path, { method: "truncate" });
				// KIT EXTENSION (special entries)
				if (resolved.entry._tag === "Special") {
					return yield* noDevice("truncate", path);
				}
				if (resolved.entry._tag !== "File") {
					return yield* badResource("truncate", path, "EISDIR");
				}
				const data = yield* allocatePathBytes(size, "truncate", path);
				const now = yield* DateTime.now;
				data.set(resolved.entry.data.subarray(0, size));
				const nextState = setInode(state, {
					...resolved.entry,
					data,
					mtime: now,
					ctime: now,
				});
				return transitionResult(nextState, undefined, inodeUpdateEvents(nextState, resolved.inode));
			}),
		);
	});

const stat = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string) {
		return yield* volume.withState((state) =>
			Effect.map(resolve(state, path, { method: "stat" }), ({ entry }) => fileInfo(entry)),
		);
	});

// lstat reports a final symbolic link itself; links earlier in the path are
// still followed, as with node's `lstat`.
const lstat = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string) {
		return yield* volume.withState((state) =>
			Effect.map(resolve(state, path, { followFinalSymbolicLink: false, method: "lstat" }), ({ entry }) =>
				fileInfo(entry),
			),
		);
	});

const chmod = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string, mode: number) {
		yield* validateMode("chmod", mode);
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const resolved = yield* resolve(state, path, { method: "chmod" });
				const now = yield* DateTime.now;
				const nextState = setInode(state, {
					...resolved.entry,
					mode: (resolved.entry.mode & ~PERMISSION_MODE) | (mode & PERMISSION_MODE),
					ctime: now,
				});
				return transitionResult(nextState, undefined, inodeUpdateEvents(nextState, resolved.inode));
			}),
		);
	});

const validateOwner = (method: string, name: string, value: number) =>
	Number.isInteger(value) && value >= 0 && value <= 0xffff_ffff
		? Effect.void
		: Effect.fail(argumentError(method, `${name} must be an unsigned 32-bit integer`));

const chown = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string, uid: number, gid: number) {
		yield* validateOwner("chown", "uid", uid);
		yield* validateOwner("chown", "gid", gid);
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const resolved = yield* resolve(state, path, { method: "chown" });
				const now = yield* DateTime.now;
				const nextState = setInode(state, {
					...resolved.entry,
					uid,
					gid,
					ctime: now,
				});
				return transitionResult(nextState, undefined, inodeUpdateEvents(nextState, resolved.inode));
			}),
		);
	});

const dateTimeInput = (method: string, name: string, value: Date | number) => {
	const milliseconds = typeof value === "number" ? value * 1000 : value.getTime();
	if (!Number.isFinite(milliseconds)) {
		return Effect.fail(argumentError(method, `${name} must be a valid Date or epoch-seconds number`));
	}
	const parsed = DateTime.make(milliseconds);
	return Option.isSome(parsed)
		? Effect.succeed(parsed.value)
		: Effect.fail(argumentError(method, `${name} is outside the supported date range`));
};

const utimes = (volume: Volume) =>
	Effect.fnUntraced(function* (path: string, atime: Date | number, mtime: Date | number) {
		const accessTime = yield* dateTimeInput("utime", "atime", atime);
		const modificationTime = yield* dateTimeInput("utime", "mtime", mtime);
		return yield* volume.mutate((state) =>
			Effect.gen(function* () {
				const resolved = yield* resolve(state, path, { method: "utime" });
				const now = yield* DateTime.now;
				const nextState = setInode(state, {
					...resolved.entry,
					atime: accessTime,
					mtime: modificationTime,
					ctime: now,
				});
				return transitionResult(nextState, undefined, inodeUpdateEvents(nextState, resolved.inode));
			}),
		);
	});

// =============================================================================
// temporary resources
// =============================================================================

const validateTemporaryFragment = (method: string, name: string, value: string) =>
	value.includes("/") || value.includes("\0")
		? Effect.fail(argumentError(method, `${name} must be a file-name fragment`))
		: Effect.void;

const allocateTemporaryToken = (state: State): readonly [State, string] => [
	{ ...state, nextTemporary: state.nextTemporary + 1 },
	state.nextTemporary.toString(36).padStart(8, "0"),
];

const allocateTempDirectory = Effect.fnUntraced(function* (
	state: State,
	method: string,
	parentPath: string,
	prefix: string,
) {
	const parent = yield* resolve(state, parentPath, { method });
	if (parent.entry._tag !== "Directory") {
		return yield* badResource(method, parentPath, "ENOTDIR");
	}
	let nextState = state;
	while (true) {
		const [allocatedState, token] = allocateTemporaryToken(nextState);
		nextState = allocatedState;
		const name = `${prefix}${token}`;
		const currentParent = yield* getDirectory(nextState, parent.inode, method, parentPath);
		// KIT EXTENSION (case folding)
		if (findEntry(nextState, currentParent, name) !== undefined) continue;
		const [createdState, inode] = yield* createDirectory(nextState);
		nextState = createdState;
		nextState = yield* attachDirectory(nextState, parent.inode, name, inode, method);
		return [
			nextState,
			{
				inode,
				path: childPath(parent.path, name),
			},
		] as const;
	}
});

const makeTempDirectoryWithMethod = Effect.fnUntraced(function* (
	volume: Volume,
	method: string,
	options?: { readonly directory?: string | undefined; readonly prefix?: string | undefined },
) {
	const prefix = options?.prefix ?? "";
	yield* validateTemporaryFragment(method, "prefix", prefix);
	return yield* volume.mutate((state) =>
		Effect.map(allocateTempDirectory(state, method, options?.directory ?? TEMP_DIR, prefix), ([nextState, directory]) =>
			transitionResult(nextState, directory.path, [{ _tag: "Create", path: directory.path }]),
		),
	);
});

const makeTempDirectory =
	(volume: Volume) => (options?: { readonly directory?: string | undefined; readonly prefix?: string | undefined }) =>
		makeTempDirectoryWithMethod(volume, "makeTempDirectory", options);

const makeTempDirectoryScoped =
	(volume: Volume) => (options?: { readonly directory?: string | undefined; readonly prefix?: string | undefined }) =>
		Effect.acquireRelease(makeTempDirectoryWithMethod(volume, "makeTempDirectoryScoped", options), (path) =>
			Effect.orDie(remove(volume)(path, { recursive: true, force: true })),
		);

const makeTempFileWithMethod = Effect.fnUntraced(function* (
	volume: Volume,
	method: string,
	options?: {
		readonly directory?: string | undefined;
		readonly prefix?: string | undefined;
		readonly suffix?: string | undefined;
	},
) {
	const prefix = options?.prefix ?? "";
	const suffix = options?.suffix ?? "";
	yield* validateTemporaryFragment(method, "prefix", prefix);
	yield* validateTemporaryFragment(method, "suffix", suffix);
	return yield* volume.mutateInterruptibly((state) =>
		Effect.gen(function* () {
			let [nextState, directory] = yield* allocateTempDirectory(state, method, options?.directory ?? TEMP_DIR, prefix);
			const [allocatedState, token] = allocateTemporaryToken(nextState);
			nextState = allocatedState;
			const name = `${token}${suffix}`;
			const [createdState, inode] = yield* createFile(nextState);
			nextState = createdState;
			nextState = yield* linkInode(nextState, directory.inode, name, inode, method);
			const path = childPath(directory.path, name);
			return transitionResult(nextState, path, [{ _tag: "Create", path }]);
		}).pipe(Effect.mapError((error) => withOperationError(error, method, options?.directory ?? TEMP_DIR))),
	);
});

const makeTempFile =
	(volume: Volume) =>
	(options?: {
		readonly directory?: string | undefined;
		readonly prefix?: string | undefined;
		readonly suffix?: string | undefined;
	}) =>
		makeTempFileWithMethod(volume, "makeTempFile", options);

const makeTempFileScoped =
	(volume: Volume) =>
	(options?: {
		readonly directory?: string | undefined;
		readonly prefix?: string | undefined;
		readonly suffix?: string | undefined;
	}) =>
		Effect.acquireRelease(makeTempFileWithMethod(volume, "makeTempFileScoped", options), (path) => {
			const separator = path.lastIndexOf("/");
			const directory = separator <= 0 ? "/" : path.slice(0, separator);
			return Effect.orDie(remove(volume)(directory, { recursive: true, force: true }));
		});

// =============================================================================
// volume
// =============================================================================

// KIT EXTENSION (case folding): the engine's build-time options.
/** @internal */
export interface EngineOptions {
	readonly caseSensitive: boolean;
	// KIT EXTENSION (normalization folding)
	readonly normalizationSensitive: boolean;
	// KIT EXTENSION (watch injection): `false` stops transitions from
	// publishing watch events; only `InspectableFileSystem.emit` delivers.
	readonly automaticWatchEvents: boolean;
}
const defaultEngineOptions: EngineOptions = {
	caseSensitive: true,
	normalizationSensitive: true,
	automaticWatchEvents: true,
};

const makeVolume = (options: EngineOptions) =>
	Effect.gen(function* () {
		const now = yield* DateTime.now;
		// NOTE: One permit covers a transition, its state assignment, and event publication;
		// acquiring that permit remains interruptible.
		const lock = yield* Semaphore.make(1);
		const watchers = new Set<WatchSubscription>();

		let state: State = {
			inodes: HashMap.make([
				RootInode,
				{
					_tag: "Directory",
					ino: RootInode,
					mode: DIR_MODE,
					uid: DEFAULT_UID,
					gid: DEFAULT_GID,
					nlink: DIR_LINK_COUNT,
					openCount: 0,
					atime: now,
					mtime: now,
					ctime: now,
					birthtime: now,
					entries: HashMap.empty(),
				} satisfies DirectoryInode,
			]),
			nextInode: FIRST_INODE,
			descriptors: HashMap.empty(),
			nextDescriptor: FIRST_DESCRIPTOR,
			nextTemporary: FIRST_TEMP,
			caseSensitive: options.caseSensitive,
			normalizationSensitive: options.normalizationSensitive,
		};

		const commitResult = <A>(result: TransitionResult<A>): Effect.Effect<A> =>
			Effect.sync(() => {
				state = result.state;
			}).pipe(
				Effect.andThen(
					options.automaticWatchEvents ? publishWatchEvents(watchers, result.events, options) : Effect.void,
				),
				Effect.as(result.value),
			);

		const commit = <A, E, R>(use: (state: State) => Effect.Effect<TransitionResult<A>, E, R>): Effect.Effect<A, E, R> =>
			Effect.flatMap(
				Effect.suspend(() => use(state)),
				commitResult,
			);

		const withState: Volume["withState"] = (use) => lock.withPermit(Effect.suspend(() => use(state)));
		const mutate: Volume["mutate"] = (use) => lock.withPermit(Effect.uninterruptible(commit(use)));
		const mutateInterruptibly: Volume["mutateInterruptibly"] = (use) =>
			lock.withPermit(
				Effect.uninterruptibleMask((restore) =>
					Effect.flatMap(restore(Effect.suspend(() => use(state))), commitResult),
				),
			);

		return {
			currentState: () => state,
			emit: (events) => deliverWatchEvents(watchers, events, options),
			mutate,
			mutateInterruptibly,
			watchers,
			withState,
		} satisfies Volume;
	});

// =============================================================================
// watching
// =============================================================================

const watch = (volume: Volume) => (path: string, options?: FileSystem.WatchOptions) =>
	Stream.unwrap(
		Effect.map(
			Effect.acquireRelease(
				volume.withState((state) =>
					Effect.gen(function* () {
						const resolved = yield* resolve(state, path, { method: "stat" });
						const subscription: WatchSubscription = {
							path: resolved.path,
							directory: resolved.entry._tag === "Directory",
							recursive: options?.recursive === true,
							queue: undefined,
							// NOTE: `Stream.callback` attaches its queue after subscription
							// registration, so retain matching events across that handoff.
							pending: [],
						};
						volume.watchers.add(subscription);
						return subscription;
					}),
				),
				(subscription) =>
					volume.withState(() =>
						Effect.sync(() => {
							volume.watchers.delete(subscription);
						}),
					),
				// KIT EXTENSION (watch onReady): registered means buffering — `pending`
				// holds matching events until the stream's queue attaches — which is
				// core's contract for calling `onReady`.
			).pipe(Effect.tap(() => Effect.sync(() => options?.onReady?.()))),
			(subscription) =>
				Stream.callback<FileSystem.WatchEvent, PlatformError>((queue) =>
					Effect.sync(() => {
						subscription.queue = queue;
						for (const event of subscription.pending) {
							Queue.offerUnsafe(queue, event);
						}
						subscription.pending.length = 0;
					}),
				),
		),
	);

// =============================================================================
// exports
// =============================================================================

const toFileSystem = (volume: Volume): FileSystem.FileSystem =>
	FileSystem.make({
		access: access(volume),
		copy: copy(volume),
		copyFile: copyFile(volume),
		chmod: chmod(volume),
		chown: chown(volume),
		link: link(volume),
		lstat: lstat(volume),
		makeDirectory: makeDirectory(volume),
		makeTempDirectory: makeTempDirectory(volume),
		makeTempDirectoryScoped: makeTempDirectoryScoped(volume),
		makeTempFile: makeTempFile(volume),
		makeTempFileScoped: makeTempFileScoped(volume),
		open: open(volume),
		readDirectory: readDirectory(volume),
		readDirectoryEntries: readDirectoryEntries(volume),
		readFile: readFile(volume),
		readLink: readLink(volume),
		realPath: realPath(volume),
		remove: remove(volume),
		rename: rename(volume),
		stat: stat(volume),
		symlink: symlink(volume),
		truncate: truncate(volume),
		utimes: utimes(volume),
		watch: watch(volume),
		writeFile: writeFile(volume),
	});

const makeReadyVolume = (options: EngineOptions): Effect.Effect<Volume> =>
	Effect.gen(function* () {
		const volume = yield* makeVolume(options);
		yield* Effect.orDie(makeDirectory(volume)(TEMP_DIR, { recursive: true }));
		return volume;
	});

/** @internal */
export const make: Effect.Effect<FileSystem.FileSystem> = Effect.map(
	makeReadyVolume(defaultEngineOptions),
	toFileSystem,
);

// Kit extension (volume inspection): a literal, synchronous walk of the tree
// for test assertions. Symbolic links are reported as themselves (never
// followed); hard links surface once per directory entry, each path carrying
// the same underlying data reference.

/** @internal */
export interface VolumeEntrySnapshot {
	readonly path: string;
	// KIT EXTENSION (special entries): a special entry reports its kind.
	readonly type: "File" | "Directory" | "SymbolicLink" | SpecialKind;
	/** The live data reference for a `File` entry (callers must copy), `undefined` otherwise. */
	readonly data: Uint8Array | undefined;
	/** The entry's modification time as epoch milliseconds — the same clock `stat` reports. */
	readonly mtime: number;
	/** The stored target of a `SymbolicLink` entry (never resolved), `undefined` otherwise. */
	readonly target: string | undefined;
	// KIT EXTENSION (entry size): file byte length, symlink target UTF-8 length, 0 for a directory.
	readonly size: number;
	// KIT EXTENSION (file identity): the inode number `stat` reports. `nextInode` only grows, so a removed entry's is never reused.
	readonly ino: number;
}

const encoder = new TextEncoder();

const snapshotOf = (path: string, entry: InodeEntry): VolumeEntrySnapshot => ({
	path,
	type: entryType(entry),
	data: entry._tag === "File" ? entry.data : undefined,
	mtime: DateTime.toEpochMillis(entry.mtime),
	target: entry._tag === "SymbolicLink" ? entry.target : undefined,
	size:
		entry._tag === "File" ? entry.data.length : entry._tag === "SymbolicLink" ? encoder.encode(entry.target).length : 0,
	ino: entry.ino,
});

const collectEntrySnapshots = (state: State): Array<VolumeEntrySnapshot> => {
	const output: Array<VolumeEntrySnapshot> = [];
	const root = findInode(state, RootInode);
	if (root === undefined || root._tag !== "Directory") {
		return output;
	}
	// The root itself, which the walk below never reaches — it starts FROM the
	// root and reports descendants. Emitting it lets the inspection view answer
	// `has`/`isDirectory`/`mtime` for "/" from real state rather than a
	// synthesized stand-in. `snapshot`/`paths` filter on `data`, so a directory
	// entry does not disturb them.
	output.push(snapshotOf("/", root));
	interface Frame {
		readonly names: Array<string>;
		readonly directory: DirectoryInode;
		readonly prefix: string;
		index: number;
	}
	const frames: Array<Frame> = [
		{ names: [...HashMap.keys(root.entries)].sort(), directory: root, prefix: "", index: 0 },
	];
	while (frames.length > 0) {
		const frame = frames[frames.length - 1];
		if (frame.index >= frame.names.length) {
			frames.pop();
			continue;
		}
		const name = frame.names[frame.index];
		frame.index += 1;
		// KIT EXTENSION (case folding): `name` is a stored key; exact hit.
		const inode = findEntry(state, frame.directory, name);
		const entry = inode === undefined ? undefined : findInode(state, inode);
		if (entry === undefined) {
			continue;
		}
		const path = `${frame.prefix}/${name}`;
		output.push(snapshotOf(path, entry));
		if (entry._tag === "Directory") {
			frames.push({ names: [...HashMap.keys(entry.entries)].sort(), directory: entry, prefix: path, index: 0 });
		}
	}
	return output;
};

// KIT EXTENSION (inspection lookup): a literal, O(depth) lookup for the
// inspection view, so a point query never walks the whole tree. Components
// resolve through `lookupEntry` (so a case-insensitive volume folds for free)
// and a symbolic link is NEVER followed — not even an
// intermediate one: a component under a link is absent, which is the view's
// literal contract. `components` is the already-normalized path split on "/",
// "" segments removed.
const lookupLiteral = (state: State, components: ReadonlyArray<string>): InodeEntry | undefined => {
	let entry = findInode(state, RootInode);
	for (const component of components) {
		if (entry === undefined || entry._tag !== "Directory") return undefined;
		const found = lookupEntry(state, entry, component);
		if (found === undefined) return undefined;
		entry = findInode(state, found[1]);
	}
	return entry;
};

const splitComponents = (path: string): ReadonlyArray<string> => path.split("/").filter((part) => part.length > 0);
// END KIT EXTENSION (inspection lookup)

/** @internal */
export interface InspectableFileSystem {
	readonly fileSystem: FileSystem.FileSystem;
	/** Walks the volume's live state at call time — never a copy taken at build. */
	readonly entries: () => Array<VolumeEntrySnapshot>;
	/**
	 * The literal entry at a lexically normalized absolute path, or `undefined`.
	 * O(depth). The snapshot's `path` is the query as given, not the stored
	 * spelling — point queries never expose it.
	 */
	readonly lookup: (path: string) => VolumeEntrySnapshot | undefined;
	/** The stored names inside the directory at `path`, sorted; `undefined` when it is not one. */
	readonly list: (path: string) => ReadonlyArray<string> | undefined;
	/** Delivers `events` to every matching watcher now (KIT EXTENSION: watch injection). */
	readonly emit: (events: ReadonlyArray<FileSystem.WatchEvent>) => void;
	/** The number of live watch subscriptions (KIT EXTENSION: watch injection). */
	readonly watcherCount: () => number;
	/** Creates a special entry at `path` — the seed's only route to one (KIT EXTENSION: special entries). */
	readonly makeSpecial: (path: string, kind: SpecialKind, mode?: number) => Effect.Effect<void, PlatformError>;
}

/** @internal */
export const makeInspectableWith = (options: EngineOptions): Effect.Effect<InspectableFileSystem> =>
	Effect.map(makeReadyVolume(options), (volume) => ({
		fileSystem: toFileSystem(volume),
		entries: () => collectEntrySnapshots(volume.currentState()),
		lookup: (path) => {
			const entry = lookupLiteral(volume.currentState(), splitComponents(path));
			return entry === undefined ? undefined : snapshotOf(path, entry);
		},
		list: (path) => {
			const entry = lookupLiteral(volume.currentState(), splitComponents(path));
			return entry?._tag === "Directory" ? [...HashMap.keys(entry.entries)].sort() : undefined;
		},
		emit: volume.emit,
		watcherCount: () => volume.watchers.size,
		makeSpecial: makeSpecial(volume),
	}));

/** @internal */
export const layer = Layer.effect(FileSystem.FileSystem, make);
