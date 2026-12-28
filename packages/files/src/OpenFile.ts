// The typed accessors for what an open `FileSystem.File` knows about itself
// beyond core's interface. `AtomicFile`'s confined calls use the same internals
// to check the file they opened.

import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import type * as Option from "effect/Option";
import { descriptorOf, truePathOf } from "./internal/openFile.js";

/**
 * What an open `FileSystem.File` can say about itself beyond core's interface: its descriptor, and where the operating
 * system says it is.
 *
 * @public
 */
export class OpenFile {
	/**
	 * The file descriptor of an open file, or `None` when the file carries none.
	 *
	 * @remarks
	 * Core's `FileSystem.File` declares no descriptor. Effect's Node file system, and `@effected/memfs`, put one on the
	 * file they open as a property named `fd`, and this reads that property: a non-negative integer is the descriptor,
	 * and anything else is `None`. A `File` written by hand, or a wrapper that does not forward the property, has none.
	 *
	 * The number means something only to the file system that opened the file. One from `@effected/memfs` indexes its
	 * own volume, so never pass it to `node:fs`. It is valid until the scope that opened the file closes, after which
	 * the operating system may give the same number to another file.
	 *
	 * @param file - The open file to ask.
	 */
	static readonly descriptor = (file: FileSystem.File): Option.Option<number> => descriptorOf(file);

	/**
	 * Where the operating system says an open file is, whatever path and whatever links it was opened through, or
	 * `None` when the platform does not say.
	 *
	 * @remarks
	 * **Only Linux answers**, where `/proc` is mounted: this is `readLink` of `/proc/self/fd/<descriptor>` on the
	 * provided `FileSystem`, so provide the one that opened the file. On macOS, on Windows, in a Linux container
	 * without `/proc`, on a memory volume and for a file with no descriptor the answer is `None`. `None` means "not
	 * known", never "inside" or "unchanged", so a check built on this protects Linux only.
	 *
	 * It is the kernel's text, not a path to open:
	 *
	 * - A file removed or replaced since it was opened reads as its old path followed by ` (deleted)`.
	 * - A file renamed, or under a directory that was renamed, reads as its path at the time of the call.
	 * - A descriptor that is no file on disk, such as a pipe, reads as text that is not a path (`pipe:[1234]`).
	 * - The spelling is the kernel's, so on a case-insensitive mount it can differ in case from the path that was
	 *   opened.
	 *
	 * @example
	 * ```ts
	 * import { OpenFile } from "@effected/files";
	 * import { Effect, FileSystem } from "effect";
	 *
	 * const whereOpened = Effect.fnUntraced(function* (path: string) {
	 *   const fs = yield* FileSystem.FileSystem;
	 *   const file = yield* fs.open(path);
	 *   return yield* OpenFile.truePath(file);
	 * }, Effect.scoped);
	 * ```
	 *
	 * @param file - The open file to locate.
	 */
	static readonly truePath = (
		file: FileSystem.File,
	): Effect.Effect<Option.Option<string>, never, FileSystem.FileSystem> =>
		Effect.flatMap(FileSystem.FileSystem, (fs) => truePathOf(fs, file));

	private constructor() {}
}
