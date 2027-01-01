/**
 * The platform a synchronous walk or check runs on: the file and path operations every `*Sync` form of this package
 * takes from its caller.
 *
 * @remarks
 * `NodeSyncPort.ops` from `@effected/walker/node` binds it to `node:fs` and `node:path`, and a memfs handle's `sync`
 * port satisfies it too.
 *
 * @packageDocumentation
 */

/**
 * The stats {@link FileSystem} answers — a structural subset of
 * `node:fs` `Stats`, so `statSync` / `lstatSync` satisfy it verbatim.
 *
 * @public
 */
export interface Stats {
	/** Whether the entry is a regular file. */
	isFile(): boolean;
	/** Whether the entry is a directory. */
	isDirectory(): boolean;
	/** Whether the entry is a symbolic link (only ever true for `lstat`). */
	isSymbolicLink(): boolean;
	/** Modification time, epoch milliseconds. */
	readonly mtimeMs: number;
	/** Size in bytes. */
	readonly size: number;
	/**
	 * The device the entry lives on. Only `ConfineByRegion.confineByRegionSync` reads it, with
	 * `ino`, to tell whether two paths name one directory; without both it goes
	 * by the paths. A `number` past the safe integer range is rounded, so it
	 * counts as absent: answer a `bigint` there.
	 */
	readonly dev?: number | bigint;
	/** The entry's inode number on `dev`; `0` counts as absent. */
	readonly ino?: number | bigint;
}

/**
 * The synchronous file operations the sync walk needs, supplied by the
 * consumer — `node:fs` satisfies it (`NodeSyncPort.fileSystem` from
 * `@effected/walker/node`).
 *
 * @remarks
 * Every member reports failure by throwing a node-shaped error. A `code` of
 * `"ENOENT"` is the benign vanished-path race (empty, never recorded); any
 * other throw from `readDirectory` or `realPath` is an unreadable directory,
 * handled per `onUnreadable`. A throwing `stat` or `lstat` reads as "no
 * entry", exactly as the `Effect` walk reads its failed `stat` and `lstat`.
 *
 * @public
 */
export interface FileSystem {
	/** The entry names inside the directory at `path` (`readdirSync`). */
	readonly readDirectory: (path: string) => ReadonlyArray<string>;
	/** Stats of `path`, following links (`statSync`). */
	readonly stat: (path: string) => Stats;
	/** Stats of `path` itself, not following a final link (`lstatSync`). */
	readonly lstat: (path: string) => Stats;
	/** The real path of `path`, links resolved (`realpathSync`). */
	readonly realPath: (path: string) => string;
	/**
	 * The contents of the file at `path`, links followed, decoded as UTF-8
	 * (`readFileSync(path, "utf8")`).
	 *
	 * @remarks
	 * No walk reads a file: this member is for the caller's own reads beside
	 * the walk — the accept callback of `Walker.findUpwardSyncWith` reading
	 * each candidate `package.json`, say — so code that walks and then reads
	 * what it found needs one port, not two. UTF-8 text rather than bytes
	 * because that is what `@effected/memfs`'s sync port answers, so a memfs
	 * handle's `sync` port keeps satisfying this interface as it is. Failure
	 * throws a node-shaped error like every other member: `ENOENT` for an
	 * absent path, `EISDIR` for a directory.
	 */
	readonly readFile: (path: string) => string;
	/**
	 * The target text of the symbolic link at `path`, verbatim (`readlinkSync`).
	 *
	 * @remarks
	 * Optional: only a record-mode walk, to fill each `SkippedLink`'s `target`,
	 * and `ConfineByRegion.confineByRegionSync`, which throws on a port without it, call it. For
	 * the record-mode walk, **a port without it reports NO links**: the
	 * record result's `links` is always empty, dangling links included, while
	 * matches and unreadable directories are unchanged — so supply it whenever
	 * `links` matters. A throw reads as a link that vanished, and that link is
	 * not reported. `NodeSyncPort.fileSystem` and `@effected/memfs`'s sync port
	 * both carry it.
	 */
	readonly readLink?: (path: string) => string;
}

/**
 * The synchronous path operations the sync forms need — a structural subset
 * of `node:path`, so the module itself (or its `win32` / `posix` variant)
 * satisfies it. It shapes only the absolute paths handed to the
 * {@link FileSystem}; matching is POSIX-relative by the glob
 * contract.
 *
 * @remarks
 * The members mirror core's `Path` service, so a sync form judges
 * absoluteness, ascends and compares ceilings exactly as its `Effect` twin
 * does under the `Path` layer of the same platform.
 *
 * @public
 */
export interface Path {
	/** The implementation's separator (`path.sep`). */
	readonly sep: string;
	/** Join segments with the implementation's separator (like `path.join`). */
	readonly join: (...segments: ReadonlyArray<string>) => string;
	/** The parent directory of a path (like `path.dirname`); a fixpoint at the root. */
	readonly dirname: (path: string) => string;
	/** Resolve segments to a normalized path (like `path.resolve`). */
	readonly resolve: (...segments: ReadonlyArray<string>) => string;
	/** Whether a path is absolute under this implementation (like `path.isAbsolute`). */
	readonly isAbsolute: (path: string) => boolean;
}

/**
 * The platform half of every sync walk.
 *
 * @public
 */
export interface Ops {
	/** File operations. */
	readonly fileSystem: FileSystem;
	/** Path joining. */
	readonly path: Path;
}
