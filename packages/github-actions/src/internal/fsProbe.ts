// "Is there a file / a directory at this path?" — the probe the installers
// ask before deciding whether to reinstall, skip or fail typed.

import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";

/**
 * The entry's type, or `undefined` when nothing readable is there. Absence
 * and unreadability collapse together on purpose: every caller's next move
 * (reinstall, write the shim, fail `layoutUnexpected`) is the same for both.
 *
 * @internal
 */
export const typeAt = (fs: FileSystem.FileSystem, path: string): Effect.Effect<FileSystem.File.Type | undefined> =>
	Effect.map(Effect.option(fs.stat(path)), (info) => (info._tag === "Some" ? info.value.type : undefined));

/**
 * {@link typeAt} without following a link: the type of what is at `path` itself, so a symbolic link answers
 * `"SymbolicLink"` whatever it points at.
 *
 * @internal
 */
export const ownTypeAt = (fs: FileSystem.FileSystem, path: string): Effect.Effect<FileSystem.File.Type | undefined> =>
	Effect.map(Effect.option(fs.lstat(path)), (info) => (info._tag === "Some" ? info.value.type : undefined));

/**
 * Whether a thrown value is a Node errno error with the given code — the
 * platform's `SystemError` keeps the raw exception as its `cause`, and codes
 * it maps to no named tag (`EXDEV`, `ESRCH`) are only recoverable from there.
 *
 * @internal
 */
export const isErrno = (cause: unknown, code: string): boolean =>
	typeof cause === "object" && cause !== null && (cause as { code?: unknown }).code === code;
