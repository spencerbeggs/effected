// Filesystem doubles for the region walk: one memfs volume answered through
// both forms, under another rule for spellings and another for identities. A
// volume keeps every name as its rule folds it.

import { posix } from "node:path";
import type * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, FileSystem, Layer, Option, Path } from "effect";
import type { WalkerSyncFileSystem, WalkerSyncOps } from "../src/DescendSync.js";

/** The device and inode a double reports, `undefined` for a platform that has none. */
export interface Identity {
	readonly dev: number | bigint;
	readonly ino: number | bigint;
}

/** What a filesystem says two things are: the real, folded path of an entry to its numbers. */
export type Identify = (entry: string) => Identity | undefined;

/** A number of its own for each entry. */
export const distinct = (): Identify => {
	const seen = new Map<string, number>();
	return (entry) => {
		const ino = seen.get(entry) ?? seen.size + 1;
		seen.set(entry, ino);
		return { dev: 1, ino };
	};
};

/** The `FileSystem` of `base` with some methods replaced. */
export const respelled = (
	base: Layer.Layer<FileSystem.FileSystem>,
	change: (fs: FileSystem.FileSystem) => Partial<FileSystem.FileSystem>,
): Layer.Layer<FileSystem.FileSystem> =>
	Layer.effect(
		FileSystem.FileSystem,
		Effect.map(FileSystem.FileSystem, (fs) => ({ ...fs, ...change(fs) })),
	).pipe(Layer.provide(base));

type Handle = ReturnType<typeof MemoryFileSystem.makeSync>;

/**
 * Both forms over `volume`, a path folded before each lookup. The volume
 * follows its own links without folding, so `texts` gives the text to report
 * for a link stored under a folded one.
 */
export const portsOver = (
	volume: Handle,
	fold: (path: string) => string,
	identify: Identify,
	texts: ReadonlyMap<string, string> = new Map(),
): { readonly layer: Layer.Layer<FileSystem.FileSystem | Path.Path>; readonly ops: WalkerSyncOps } => {
	const entryOf = (path: string): string => {
		const at = fold(path);
		if (at === "/" || posix.basename(at) === "..") return volume.sync.realPath(at);
		return posix.join(volume.sync.realPath(posix.dirname(at)), posix.basename(at));
	};
	const fileSystem: WalkerSyncFileSystem = {
		...volume.sync,
		lstat: (path) => {
			const stats = volume.sync.lstat(fold(path));
			return {
				isFile: () => stats.isFile(),
				isDirectory: () => stats.isDirectory(),
				isSymbolicLink: () => stats.isSymbolicLink(),
				mtimeMs: stats.mtimeMs,
				size: stats.size,
				...identify(entryOf(path)),
			};
		},
		readLink: (path) => texts.get(fold(path)) ?? volume.sync.readLink(fold(path)),
		realPath: (path) => volume.sync.realPath(fold(path)),
	};
	const layer = Layer.mergeAll(
		respelled(volume.layer, (fs) => ({
			lstat: (path) =>
				Effect.map(fs.lstat(fold(path)), (info) => {
					const identity = identify(entryOf(path));
					return {
						...info,
						dev: BigInt(identity?.dev ?? 0),
						ino: identity === undefined ? Option.none() : Option.some(BigInt(identity.ino)),
					};
				}),
			readLink: (path) => Effect.map(fs.readLink(fold(path)), (text) => texts.get(fold(path)) ?? text),
			realPath: (path) => fs.realPath(fold(path)),
		})),
		Path.layer,
	);
	return { layer, ops: { fileSystem, path: posix } };
};
