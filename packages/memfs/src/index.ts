/**
 * In-memory implementation of Effect's `FileSystem` service: an isolated
 * virtual POSIX filesystem for tests and programs that need filesystem
 * behavior without host filesystem IO.
 *
 * Provide `MemoryFileSystem.layer` — or `MemoryFileSystem.layerWith` with a
 * seed describing files, directories, symlinks and initial modes — in place of
 * a host-backed filesystem, and any program requiring `FileSystem.FileSystem`
 * runs against it unchanged. Reads of paths nothing seeded fail typed with
 * `NotFound`; the volume never fabricates content. Permission modes are
 * recorded and readable via `stat` but never enforced on any operation — to
 * exercise permission-failure paths, inject faults with
 * `MemoryFileSystem.layerWith(seed, { faults })` — or `layerFaulty`, a
 * delegate-by-default wrapper over any `FileSystem` implementation.
 * `MemoryFileSystem.directoryWritePermission` is a ready-made fault factory
 * for one such path: a directory without its owner write bit takes no new
 * entry and loses none.
 *
 * For write-path assertions, every memory layer also publishes
 * `MemoryFileSystem.Volume` — a
 * synchronous, read-only view (`snapshot`/`text`/`bytes`/`has`/`paths`) of the
 * same volume backing the `FileSystem`, so what a program wrote can be read
 * back without an `Effect`. `MemoryFileSystem.makeHandle` (inside `Effect`)
 * and `makeSync` (at describe scope) return every view over one volume at
 * once, plus a layer pinned to it.
 *
 * The `@effected/memfs/node` entry is the one that touches the real disk: a
 * read-only, synchronous `FileSystem` over `node:fs`, and a seed read from a
 * real directory. This main entry imports nothing from `node:*`.
 *
 * The engine is a vendored port, with attribution, of the `MemoryFileSystem`
 * proposed in Effect-TS/effect PR #6573. The seeding, fault-injection and
 * volume-inspection APIs are extensions beyond it.
 *
 * @packageDocumentation
 */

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
 */
export * as MemoryFileSystem from "./MemoryFileSystem.js";
