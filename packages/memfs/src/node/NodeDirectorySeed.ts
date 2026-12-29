// A seed read from a real directory on disk. Node-only: reached from the
// `./node` entry and never from `src/index.ts`, so the main entry stays
// free of `node:*` imports.

import * as NFS from "node:fs";
import * as NPath from "node:path";
import type * as MemoryFileSystem from "../MemoryFileSystem.js";
import { readSeedDirectory, readSeedFile, seedError } from "./internal/readSeed.js";

/**
 * Options for {@link NodeDirectorySeed.read}.
 *
 * @public
 */
export interface Options {
	/**
	 * The absolute POSIX path the directory is mounted at in the volume.
	 *
	 * @remarks
	 * With it, every key is absolute (`mountAt` itself for the directory, then
	 * `mountAt/a.txt` and so on), for `layerWith(seed)`. Without it, every key is
	 * relative to the directory (`""` for the directory itself), for
	 * `layerWith(seed, { root })` — pass the root there, or the relative keys
	 * have nothing to join to. A relative `mountAt` throws a `RangeError`.
	 */
	readonly mountAt?: string | undefined;
	/**
	 * Copy each file's and directory's permission bits (`mode & 0o7777`).
	 * Defaults to `false`, which leaves the volume's own `0o644` / `0o755`.
	 *
	 * @remarks
	 * Off by default because the bits on a checkout depend on the host's umask
	 * and filesystem, so a suite asserting on them would pass on one machine and
	 * fail on another. Turn it on when the fixture's modes are the subject.
	 */
	readonly modes?: boolean | undefined;
	/**
	 * Copy each file's, directory's and special file's owner (`uid` and `gid`).
	 * Defaults to `false`, which leaves every entry at `0`.
	 *
	 * @remarks
	 * Off by default because a checkout belongs to whoever made it. A symbolic
	 * link's own owner is never copied: a seed link carries none.
	 */
	readonly owners?: boolean | undefined;
	/**
	 * The largest file read, in bytes. Defaults to 16 MiB. A larger file throws
	 * `EFBIG` naming it, before its contents are read.
	 */
	readonly maxFileBytes?: number | undefined;
}

const DEFAULT_MAX_FILE_BYTES = 16 * 1024 * 1024;

// The ELOOP budget a real filesystem applies, shared by one link's whole
// resolution. Running out without a cycle cannot be proved inside: refused.
const MAX_LINK_HOPS = 40;

/** The separators a link's target text splits on: a backslash too where the host spells paths that way. */
const SEPARATORS = NPath.sep === "\\" ? /[\\/]/ : /\//;

/** How many directories below the root `real` sits; `real` is the root or inside it. */
const depthBelow = (realRoot: string, real: string): number => {
	const relative = NPath.relative(realRoot, real);
	return relative === "" ? 0 : relative.split(NPath.sep).length;
};

/**
 * Whether the segments still to resolve stay inside, read lexically from
 * `depth` — for the part of a path past a component the host cannot resolve,
 * where nothing exists to follow. A `..` above the root at any point escapes.
 */
const lexicallyInside = (depth: number, segments: ReadonlyArray<string>): boolean => {
	let at = depth;
	for (const segment of segments) {
		if (segment === "" || segment === ".") continue;
		if (segment === "..") {
			at -= 1;
			if (at < 0) return false;
		} else {
			at += 1;
		}
	}
	return true;
};

type Resolution = { readonly path: string } | "escapes" | "unresolved";

interface LinkWalk {
	hops: number;
	readonly active: Set<string>;
}

/**
 * Resolves `target` from the real directory `from` one segment at a time on
 * the host, following every link on the way, and answers `"escapes"` the
 * moment any step leaves `realRoot` — even one that comes back in, because the
 * volume mounts the fixture alone and has no host above it to come back
 * through. A path that stops resolving (a missing component, a component under
 * a file, a cycle) has nothing left to follow; its remaining segments are
 * checked lexically, failing closed.
 */
const resolveInside = (realRoot: string, from: string, target: string, walk: LinkWalk): Resolution => {
	if (NPath.isAbsolute(target) || target.startsWith("/")) return "escapes";
	const segments = target.split(SEPARATORS);
	let current = from;
	for (let index = 0; index < segments.length; index++) {
		const segment = segments[index] as string;
		if (segment === "" || segment === ".") continue;
		if (segment === "..") {
			if (current === realRoot) return "escapes";
			current = NPath.dirname(current);
			continue;
		}
		const candidate = NPath.join(current, segment);
		let stat: NFS.Stats | undefined;
		try {
			stat = NFS.lstatSync(candidate);
		} catch {
			// ENOENT, or ENOTDIR under a file: nothing exists here to follow.
			stat = undefined;
		}
		if (stat === undefined) {
			return lexicallyInside(depthBelow(realRoot, current), segments.slice(index)) ? "unresolved" : "escapes";
		}
		if (stat.isSymbolicLink()) {
			// A link already being resolved is a cycle: ELOOP on the host and in
			// the volume alike, and every step so far stayed inside.
			let next: Resolution = "unresolved";
			if (!walk.active.has(candidate)) {
				walk.hops += 1;
				if (walk.hops > MAX_LINK_HOPS) return "escapes";
				walk.active.add(candidate);
				next = resolveInside(realRoot, current, NFS.readlinkSync(candidate), walk);
				walk.active.delete(candidate);
			}
			if (next === "escapes") return "escapes";
			if (next === "unresolved") {
				// Nothing to follow past a link that resolves nowhere, and no place
				// to read the rest from: read it from the root, the strictest base.
				return lexicallyInside(0, segments.slice(index + 1)) ? "unresolved" : "escapes";
			}
			current = next.path;
			continue;
		}
		current = candidate;
	}
	return { path: current };
};

/**
 * Checks a symlink's target text before it is copied into the seed, and
 * returns the text unchanged.
 *
 * @remarks
 * The link is NEVER followed to read content — only its text is copied — so
 * nothing outside the fixture is ever read. What is refused is a link whose
 * target would leave the fixture at any step: an absolute target (a host path
 * the volume would resolve against itself, not the host), or a relative one
 * whose host resolution, segment by segment through every link, steps outside
 * the fixture root. A dangling target is resolved the same way as far as the
 * host can follow it, then lexically. A resolution that runs out of link hops
 * without a cycle is refused.
 */
const checkLink = (realRoot: string, linkPath: string, relativeLink: string, target: string): string => {
	if (NPath.isAbsolute(target) || target.startsWith("/")) {
		throw seedError(
			"ERR_SEED_SYMLINK_ESCAPE",
			linkPath,
			`symlink target "${target}" is absolute; only relative targets inside the fixture can be seeded`,
		);
	}
	// The walk reaches each directory through real directories only (links are
	// never descended), so the link's real parent is a plain join.
	const parent = relativeLink.includes("/") ? relativeLink.slice(0, relativeLink.lastIndexOf("/")) : "";
	const realParent = parent === "" ? realRoot : NPath.join(realRoot, ...parent.split("/"));
	const self = NPath.join(realParent, NPath.basename(linkPath));
	const walk: LinkWalk = { hops: 1, active: new Set([self]) };
	if (resolveInside(realRoot, realParent, target, walk) === "escapes") {
		throw seedError(
			"ERR_SEED_SYMLINK_ESCAPE",
			linkPath,
			`symlink target "${target}" resolves outside the fixture directory`,
		);
	}
	return target;
};

// The trailing slashes of `path`, trimmed with a loop: an end-anchored
// `/\/+$/` is quadratic on a long run of slashes that is not trailing.
const trimTrailingSlashes = (path: string): string => {
	let end = path.length;
	while (end > 0 && path.charCodeAt(end - 1) === 47) end--;
	return path.slice(0, end);
};

/**
 * Reads `directory` into a seed. See {@link NodeDirectorySeed} for what is
 * copied and what throws.
 *
 * @param directory - The real directory to read; relative paths resolve
 * against the process's working directory.
 * @param options - See {@link NodeDirectorySeed.Options}.
 * @returns A seed keyed under `mountAt`, or relative to the directory when
 * `mountAt` is omitted.
 *
 * @public
 */
export const read = (directory: string, options?: Options): MemoryFileSystem.Seed => {
	const mountAt = options?.mountAt;
	if (mountAt !== undefined && !mountAt.startsWith("/")) {
		throw new RangeError(`NodeDirectorySeed.read: mountAt must be an absolute POSIX path, got "${mountAt}"`);
	}
	const maxFileBytes = options?.maxFileBytes ?? DEFAULT_MAX_FILE_BYTES;
	if (!Number.isInteger(maxFileBytes) || maxFileBytes < 0) {
		throw new RangeError(
			`NodeDirectorySeed.read: maxFileBytes must be a non-negative integer, got ${String(maxFileBytes)}`,
		);
	}
	const modes = options?.modes === true;
	const owners = options?.owners === true;

	const rootStat = NFS.statSync(directory);
	if (!rootStat.isDirectory()) throw seedError("ENOTDIR", directory, "not a directory");
	const realRoot = NFS.realpathSync.native(directory);

	const mount = mountAt === undefined ? undefined : trimTrailingSlashes(mountAt);
	const keyFor = (relative: string): string =>
		mount === undefined ? relative : relative === "" ? (mount === "" ? "/" : mount) : `${mount}/${relative}`;

	const seed: Record<string, MemoryFileSystem.SeedEntry> = {};
	// The metadata the options ask for, for every entry kind that carries it.
	const metadata = (stat: NFS.Stats) => ({
		...(modes ? { mode: stat.mode & 0o7777 } : {}),
		...(owners ? { uid: stat.uid, gid: stat.gid } : {}),
	});
	const directoryEntry = (stat: NFS.Stats): MemoryFileSystem.SeedDirectory => ({
		_tag: "MemoryFileSystemSeedDirectory",
		...metadata(stat),
	});

	seed[keyFor("")] = directoryEntry(rootStat);
	// An explicit stack: a deep fixture must not overflow the call stack.
	// Each directory carries the `lstat` the walk took of it (the root's
	// `stat`, its argument resolved once), so it is re-checked when listed.
	const pending: Array<{ readonly relative: string; readonly stat: NFS.Stats }> = [{ relative: "", stat: rootStat }];
	while (pending.length > 0) {
		const { relative: relativeDir, stat: dirStat } = pending.pop() as { relative: string; stat: NFS.Stats };
		// Read through the caller's spelling of the directory, so every error
		// names a path they recognize; only containment compares real paths.
		const realDir = relativeDir === "" ? directory : NPath.join(directory, ...relativeDir.split("/"));
		const realExpected = relativeDir === "" ? realRoot : NPath.join(realRoot, ...relativeDir.split("/"));
		const names = readSeedDirectory(realDir, dirStat, realExpected, relativeDir === "");
		const subdirectories: Array<{ readonly relative: string; readonly stat: NFS.Stats }> = [];
		for (const name of names) {
			const relative = relativeDir === "" ? name : `${relativeDir}/${name}`;
			const realPath = NPath.join(realDir, name);
			const stat = NFS.lstatSync(realPath);
			if (stat.isSymbolicLink()) {
				const target = NFS.readlinkSync(realPath);
				const entry: MemoryFileSystem.SeedSymlink = {
					_tag: "MemoryFileSystemSeedSymlink",
					target: checkLink(realRoot, realPath, relative, target),
				};
				seed[keyFor(relative)] = entry;
			} else if (stat.isDirectory()) {
				seed[keyFor(relative)] = directoryEntry(stat);
				subdirectories.push({ relative, stat });
			} else if (stat.isFile()) {
				if (stat.size > maxFileBytes) {
					throw seedError("EFBIG", realPath, `file is ${stat.size} bytes, over maxFileBytes ${maxFileBytes}`);
				}
				const content = readSeedFile(realPath, stat, maxFileBytes);
				const entry: MemoryFileSystem.SeedFile = {
					_tag: "MemoryFileSystemSeedFile",
					content,
					...metadata(stat),
				};
				seed[keyFor(relative)] = entry;
			} else {
				// A FIFO, socket or device becomes a stat-only special entry,
				// from the walk's `lstat` alone — it is never opened, so a FIFO
				// cannot block the read. Anything else (no such host type
				// today) is still refused.
				const type: MemoryFileSystem.SpecialType | undefined = stat.isFIFO()
					? "FIFO"
					: stat.isSocket()
						? "Socket"
						: stat.isCharacterDevice()
							? "CharacterDevice"
							: stat.isBlockDevice()
								? "BlockDevice"
								: undefined;
				if (type === undefined) {
					throw seedError(
						"ERR_SEED_UNSUPPORTED_TYPE",
						realPath,
						"only files, directories, symlinks and special files can be seeded",
					);
				}
				const entry: MemoryFileSystem.SeedSpecial = {
					_tag: "MemoryFileSystemSeedSpecial",
					type,
					...metadata(stat),
				};
				seed[keyFor(relative)] = entry;
			}
		}
		// Reversed onto the stack so subdirectories are visited in name order.
		for (let index = subdirectories.length - 1; index >= 0; index--) {
			pending.push(subdirectories[index] as { relative: string; stat: NFS.Stats });
		}
	}
	return seed;
};
