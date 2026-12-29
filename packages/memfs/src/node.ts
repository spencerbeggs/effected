/**
 * The Node-only half of `@effected/memfs`: a read-only, synchronous
 * `FileSystem` over the real disk, and a volume seed read from a real
 * directory. The main entry imports nothing from `node:*`.
 *
 * @packageDocumentation
 */

/**
 * Reads a real directory into a `MemoryFileSystem.Seed`, byte for byte, for
 * `MemoryFileSystem.layerWith` / `makeSync`.
 *
 * @remarks
 * Synchronous and Node-only, for a suite that builds its volume at `describe`
 * scope from a fixture tree checked into the repository. Every file is read as
 * bytes and copied into its own `Uint8Array`, so the seed holds exactly what
 * is on disk — no text decoding, no line-ending translation. Every directory,
 * empty ones included, becomes a directory entry; entries are listed parent
 * first, in code-unit order, so two reads of one tree produce one seed.
 *
 * - **Symlinks are copied as links, never followed.** The target text is
 *   stored verbatim, so a link inside the fixture still points where it did.
 *   A link that would leave the fixture throws `ERR_SEED_SYMLINK_ESCAPE`: an
 *   absolute target, or a target whose resolution on the host, one segment at
 *   a time through every link on the way, steps outside the directory at any
 *   point — even to come back in, since the volume has nothing above the
 *   mount to come back through. A dangling target is followed as far as the
 *   host can, then read lexically; a chain that runs out of link hops without
 *   a cycle is refused. No link is followed to read content. The directory
 *   argument itself may be a link; it is resolved once.
 * - **Modes** are copied only with `modes: true` and owners only with
 *   `owners: true`; mtimes never are (they differ per checkout, and a seed's
 *   times are the volume clock's).
 * - **A file over `maxFileBytes`** (16 MiB by default) throws `EFBIG`, checked
 *   against the open descriptor's size before the read, and the read is
 *   bounded by that size.
 * - **An entry that changes while it is read** throws `ERR_SEED_CHANGED`: a
 *   file is opened without following a link (where the host supports it) and
 *   must still be the regular file the walk saw (same device and inode), so a
 *   link or another file swapped in between the walk and the read is refused.
 *   A directory is checked before and after it is listed: still a directory
 *   (not a link swapped in), with the device and inode the walk saw (not
 *   another directory moved into its place), at the real path the walk
 *   reached it by (not the same directory moved outside behind a linked
 *   parent). Node has no `openat`, so each entry is still reached by path: a
 *   swap made and undone between two checks is not seen. The guarantee is for
 *   a fixture tree, not one an adversary rewrites while it is read.
 * - **A FIFO, socket or device** becomes a stat-only special entry (as
 *   `MemoryFileSystem.special` builds), decided from the walk's `lstat`
 *   alone: it is never opened, so a FIFO cannot block the read. Its mode and
 *   owner are copied as a file's are. Any other type throws
 *   `ERR_SEED_UNSUPPORTED_TYPE`.
 *
 * A read failure is node's own error, rethrown (`ENOENT` for a missing
 * directory, `ENOTDIR` for a file). Every thrown error carries `code` and
 * `path`. The walk is iterative, so depth is bounded by the host, not the
 * call stack.
 *
 * @example
 * ```ts
 * import { MemoryFileSystem } from "@effected/memfs";
 * import { NodeDirectorySeed } from "@effected/memfs/node";
 *
 * const seed = NodeDirectorySeed.read("__test__/fixtures/bundle", { mountAt: "/repo" });
 * const handle = MemoryFileSystem.makeSync(seed);
 * console.log(handle.volume.has("/repo"));
 * // => true
 * ```
 */
export * as NodeDirectorySeed from "./node/NodeDirectorySeed.js";
/**
 * A read-only, synchronous `FileSystem` over `node:fs`.
 *
 * @remarks
 * Every read member (`access`, `exists`, `stat`, `readFile`,
 * `readFileString`, `readDirectory`, `readLink`, `realPath`) calls `node:fs`'s
 * sync API, so a program using only those runs under `Effect.runSync`.
 * Successes and failures match `@effect/platform-node`'s `NodeFileSystem`:
 * the same `File.Info`, the same error tag, method and errno (on `cause`).
 * `realPath` resolves links but keeps the queried case, as the node adapter
 * does. The adapter's quirks are copied too: an invalid path argument (a NUL
 * byte, a non-string) is `BadArgument` for every member EXCEPT
 * `readDirectory`, which reports it as `Unknown` carrying node's
 * `ERR_INVALID_ARG_*` code, because that is what the adapter does. Every
 * other member — writes, `open` and the streams built on it, `glob`, `watch`,
 * temp files — is a defect (`Effect.die`), not a typed failure: this
 * filesystem never writes, and a caller that tries has a wiring bug
 * `Effect.catch` must not absorb.
 *
 * @example
 * ```ts
 * import { NodeSyncFileSystem } from "@effected/memfs/node";
 * import { Effect, FileSystem } from "effect";
 *
 * const program = Effect.gen(function* () {
 *   const fs = yield* FileSystem.FileSystem;
 *   return yield* fs.readFileString("package.json");
 * });
 *
 * const text = Effect.runSync(program.pipe(Effect.provide(NodeSyncFileSystem.layer)));
 * ```
 */
export * as NodeSyncFileSystem from "./node/NodeSyncFileSystem.js";
