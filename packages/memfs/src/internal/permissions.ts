// KIT EXTENSION (directory write permission). A ready-made fault factory that
// applies POSIX's directory rule over any `FileSystem`: an entry is added to or
// removed from a directory only when the directory's owner write bit (0o200)
// is set. It is a fault factory and not an engine mode because the engine
// models no process identity, and mode enforcement was declined in favour of
// fault injection (okf/modules/memfs.md, "Modes are metadata, never enforced"):
// this is that injection, written once, so a test does not hand-walk the tree.

import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import type * as PlatformError from "effect/PlatformError";
import type { MemoryFileSystemFaultHandlers } from "../MemoryFileSystem.js";
import { errnoError } from "./errno.js";
import { lexicallyNormalized } from "./lexical.js";

/** The engine's default temp directory, which `makeTemp*` uses when no `directory` is given. */
const TEMP_DIR = "/tmp";

/** The directory holding `path`, folded lexically from the virtual root. */
const parentOf = (path: string): string => {
	const normalized = lexicallyNormalized(path);
	return normalized.slice(0, normalized.lastIndexOf("/")) || "/";
};

/** `name` under `directory`, in the caller's spelling of `directory`. */
const childOf = (directory: string, name: string): string =>
	directory.endsWith("/") ? `${directory}${name}` : `${directory}/${name}`;

/** A path the engine itself must refuse (empty, or holding a NUL byte): never checked, so its own error wins. */
const malformed = (path: string): boolean => path.length === 0 || path.includes("\0");

/** Whether a flag opens with create: every `w` and `a` form does, `r` and `r+` never. */
const creates = (flag: string): boolean => /[wa]/.test(flag);

/**
 * The fault map {@link MemoryFileSystem.directoryWritePermission} builds over `base`.
 *
 * @internal
 */
export const directoryWriteFaults = (base: FileSystem.FileSystem): MemoryFileSystemFaultHandlers => {
	/** Whether an entry is at `path`, a link counting as one: any failure is "no", and the real call answers it. */
	const present = (path: string): Effect.Effect<boolean> => Effect.map(Effect.option(base.lstat(path)), Option.isSome);

	/**
	 * Fail `EACCES` naming `named` when `directory` is a directory without its owner write bit. Anything else (absent,
	 * not a directory, unreadable) passes, so the real call reports it as it would have.
	 */
	const writable = (
		method: string,
		directory: string,
		named: string,
	): Effect.Effect<void, PlatformError.PlatformError> =>
		base.stat(directory).pipe(
			Effect.map((info) => info.type !== "Directory" || (info.mode & 0o200) !== 0),
			Effect.orElseSucceed(() => true),
			Effect.flatMap((ok) => (ok ? Effect.void : Effect.fail(errnoError(method, named, "EACCES")))),
		);

	/** Creating `path`: checked only when nothing is there, so an existing entry still answers `EEXIST` first. */
	const creating = (method: string, path: string): Effect.Effect<void, PlatformError.PlatformError> =>
		malformed(path)
			? Effect.void
			: Effect.flatMap(present(path), (exists) => (exists ? Effect.void : writable(method, parentOf(path), path)));

	/** A temporary entry is made in its `directory` option, the engine's `/tmp` when there is none. */
	const temporary = (method: string, options: { readonly directory?: string | undefined } | undefined) => {
		const directory = options?.directory ?? TEMP_DIR;
		return writable(method, directory, directory);
	};

	/**
	 * Every directory in the tree at `target` that holds an entry must be writable for a recursive removal to unlink
	 * it. Links are not followed: a link in the tree is removed as itself. Fails naming the first entry that could
	 * not be unlinked.
	 */
	const removableTree = (target: string): Effect.Effect<void, PlatformError.PlatformError> =>
		Effect.gen(function* () {
			const info = yield* Effect.option(base.lstat(target));
			if (Option.isNone(info) || info.value.type !== "Directory") {
				return;
			}
			const names = yield* Effect.orElseSucceed(base.readDirectory(target), () => []);
			if (names.length > 0 && (info.value.mode & 0o200) === 0) {
				return yield* Effect.fail(errnoError("remove", childOf(target, names[0] as string), "EACCES"));
			}
			for (const name of names) {
				yield* removableTree(childOf(target, name));
			}
		});

	return {
		remove: (path, options) =>
			Effect.gen(function* () {
				if (!malformed(path) && (yield* present(path))) {
					yield* writable("remove", parentOf(path), path);
					if (options?.recursive === true) {
						yield* removableTree(path);
					}
				}
				return yield* base.remove(path, options);
			}),
		rename: (oldPath, newPath) =>
			Effect.gen(function* () {
				if (!malformed(oldPath) && !malformed(newPath) && (yield* present(oldPath))) {
					yield* writable("rename", parentOf(oldPath), oldPath);
					yield* writable("rename", parentOf(newPath), newPath);
				}
				return yield* base.rename(oldPath, newPath);
			}),
		makeDirectory: (path, options) =>
			Effect.gen(function* () {
				if (!malformed(path) && !(yield* present(path))) {
					// A recursive create adds its first entry under the deepest directory already there.
					let parent = parentOf(path);
					while (options?.recursive === true && parent !== "/" && !(yield* present(parent))) {
						parent = parentOf(parent);
					}
					yield* writable("makeDirectory", parent, path);
				}
				return yield* base.makeDirectory(path, options);
			}),
		writeFile: (path, data, options) =>
			Effect.andThen(
				creates(options?.flag ?? "w") ? creating("writeFile", path) : Effect.void,
				base.writeFile(path, data, options),
			),
		open: (path, options) =>
			Effect.andThen(creates(options?.flag ?? "r") ? creating("open", path) : Effect.void, base.open(path, options)),
		symlink: (target, path) => Effect.andThen(creating("symlink", path), base.symlink(target, path)),
		link: (existingPath, newPath) => Effect.andThen(creating("link", newPath), base.link(existingPath, newPath)),
		copyFile: (fromPath, toPath) => Effect.andThen(creating("copyFile", toPath), base.copyFile(fromPath, toPath)),
		makeTempDirectory: (options) =>
			Effect.andThen(temporary("makeTempDirectory", options), base.makeTempDirectory(options)),
		makeTempDirectoryScoped: (options) =>
			Effect.andThen(temporary("makeTempDirectoryScoped", options), base.makeTempDirectoryScoped(options)),
		makeTempFile: (options) => Effect.andThen(temporary("makeTempFile", options), base.makeTempFile(options)),
		makeTempFileScoped: (options) =>
			Effect.andThen(temporary("makeTempFileScoped", options), base.makeTempFileScoped(options)),
	};
};
