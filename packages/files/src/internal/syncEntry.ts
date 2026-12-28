import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as PlatformError from "effect/PlatformError";

/**
 * Syncs what is at `entry`, a file or a directory, through a handle opened for reading. Core `FileSystem` has no sync by
 * path, and a POSIX host syncs a directory this way too, which is what makes a rename or a link in it durable. Windows
 * refuses both.
 */
export const syncEntry = (fs: FileSystem.FileSystem, entry: string): Effect.Effect<void, PlatformError.PlatformError> =>
	Effect.scoped(Effect.flatMap(fs.open(entry, { flag: "r" }), (handle) => handle.sync));
