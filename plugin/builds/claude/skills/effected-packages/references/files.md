# @effected/files

`AtomicFile.write` refuses a target the caller may not write, then replaces one file through a temp file beside it, a sync and a rename, so a crash leaves the old content or the new content and never a truncated file. A symlinked target is followed by default or replaced on request; when following, a link `realPath` cannot follow is the one exception: it is written through directly. `FileSystem` and `Path` are in `R`, and a failure is a tagged error naming the step, its `cause` the filesystem's own `PlatformError`. `AtomicFile.update` is the locked read-modify-write over `readText` and `write`, with tagged errors of its own.

## Import

```ts
import { AtomicDirectory, AtomicFile, OpenFile } from "@effected/files";
```

Each name is a namespace, and each is also a subpath: `import * as AtomicFile from "@effected/files/AtomicFile"`. Types and error classes are reached through it, as `AtomicFile.WriteOptions` and `AtomicFile.AtomicFileWriteError`. An error's `_tag` is its class name alone, such as `"AtomicFileWriteError"`, and that is how this page names the errors.

Rolldown drops unused members when a module is imported from the package root. Under esbuild, import the module subpath (`@effected/files/AtomicFile`) to get the same.

## Core API

- **`AtomicDirectory.write(root, files, options?)`** → `Effect<void, AtomicDirectoryError, FileSystem | Path>`: replace a directory atomically (a cache's per-package tree, a generated output dir) instead of hand-rolling the staging dance. Stages in the sibling `.<name>.staging` (same parent, so the `rename` is same-filesystem atomic), clears leftover staging first, creates staging even for an empty set, writes files with parents, then removes live and renames staging in. `files` is any iterable of `[relativePath, string | Uint8Array]`; an empty, absolute or escaping path fails `operation: "validate"` before any IO. A brief window exists where `root` is ABSENT (never half-written): treat absence as a miss. One writer per `root` (fixed staging name). Needs no SQLite. Nothing is synced unless `options` is `{ syncDirectory: true }` (see [Durability](#durability-syncdirectory)).
- **`AtomicFile.write(target, content, options?)`**: `content` is a string, written as UTF-8, or a `Uint8Array`, written verbatim. Returns `Effect<void, AtomicFileWriteError, FileSystem.FileSystem | Path.Path>`. `AtomicFile.WriteOptions.links` decides what a symbolic link at `target` itself means, and any other value is a defect:

| `target` is | `links: "follow"` (default) | `links: "replace"` |
| --- | --- | --- |
| a link to an existing file | that file is replaced atomically; the link stays | the link is replaced atomically by a regular file; the file it pointed to is not read, checked or written |
| a dangling link | the file is created where the link points, written directly without atomicity; the link stays | the link is replaced atomically; nothing is created where it pointed |
| a regular file or absent | replaced or created atomically | the same |

`AtomicFile.WriteOptions.mode` sets the written file's permission bits, whether the file is new or exists. Pass `{ mode: 0o600 }` for a file that holds a secret, and never `chmod` after the write: the bits are set before the first byte, so the content is never in a file with looser ones. A failure to set them there leaves the target untouched. A value that is not an integer from `0` to `0o7777` is a defect. On Windows a mode only says whether the file is read-only. For a secret, pass `links: "replace"` too: under `"follow"`, a link that `realPath` cannot follow is written in place, and a process that already had that file open can read the new content.

`AtomicFile.WriteOptions.syncDirectory: true` also syncs the target's directory after the rename (see [Durability](#durability-syncdirectory)).

Pass `{ links: "replace" }` from a tool writing into a checkout nobody has reviewed: under `"follow"`, a committed `config.json -> ~/.ssh/authorized_keys` makes a mutating command overwrite the outside file. Keep `"follow"` for a dotfile a user links in on purpose.

## Read-modify-write: `AtomicFile.update`

A read, a transform and `AtomicFile.write` lose an edit when two runs overlap: both read the same bytes, and the second rename replaces the first writer's result. **`AtomicFile.update(target, transform, options?)`** holds a lock across all three, so cooperating writers run one at a time, each reading what the last one wrote. Reach for it instead of hand-rolling read, edit, write on a file another process (or a second run of your own tool) may also edit.

```ts
import { AtomicFile } from "@effected/files";
import { Effect, Option } from "effect";

// The file must exist: an absent target fails AtomicFileGoneError before the transform runs.
const addBundle = AtomicFile.update("/home/me/.config/okfit/config.json", (text) =>
  Effect.sync(() => {
    const config = JSON.parse(text);
    config.bundles = [...(config.bundles ?? []), "docs"];
    return `${JSON.stringify(config, null, 2)}\n`;
  }),
);

// mayCreate: true hands the transform an Option and creates the file when it is absent.
const ignoreDist = AtomicFile.update(
  "/work/.gitignore",
  (text) => Effect.succeed(`${Option.getOrElse(text, () => "")}dist/\n`),
  { mayCreate: true },
);
```

- **Returns** `Effect<void, E | AtomicFile.UpdateError, R | FileSystem | Path>`, where `E` and `R` are the transform's own and `AtomicFile.UpdateError` is `AtomicFileStepError | AtomicFileLockedError | AtomicFileLockConflictError | AtomicFileChangedError | AtomicFileGoneError`. All are tagged: route them with `catchTag`. A filesystem failure is an `AtomicFileStepError` (`operation: "lock" | "read" | "write"`, `innerOperation?`, `cause` the `PlatformError`); a lock path holding something other than a regular file is `AtomicFileLockConflictError`.
- **`mode`** sets the written file's permission bits, as `AtomicFile.WriteOptions.mode`; unset, an existing file keeps its own. The lock file does not get them.
- **`syncDirectory: true`** syncs the target's directory after the rename, while the lock is held (see [Durability](#durability-syncdirectory)).
- **The lock** is an empty sibling `<target>.lock` created with the exclusive `wx` flag. `lock: { path?, timeout?, retry? }` overrides it: `retry` defaults to every 25 milliseconds (`Schedule.spaced`), `timeout` to five seconds (bounding `retry` with `Schedule.upTo`, so the wait can run one interval past it). Only `AlreadyExists` is retried. A lock held the whole wait fails **`AtomicFileLockedError { path, lock }`** before anything is read. The wait reads `Clock`: drive it with `TestClock` in a test.
- **The lock is always released**: success, any failure (the transform's own included) and interruption all remove it. A lock this update did not create is never removed. **It is not reentrant**: a transform that updates the same file waits on its own lock and fails `AtomicFileLockedError`.
- **A stale lock is never broken.** A process that died holding it leaves the file, and every later update fails `AtomicFileLockedError` until something removes it. `lock` names the file, so report it, or remove it once you know the holder is gone.
- **A writer that skips the lock** (an editor, another tool) is detected, not excluded: just before the rename the target is read again. Changed bytes, or a file created where none was read, fail **`AtomicFileChangedError { path }`**; a file removed since the read fails **`AtomicFileGoneError { path }`**. Nothing is written, and the update can be run again. This narrows the race to a few calls; it cannot close it, because core `FileSystem` has no compare-and-swap.
- **`mayCreate`** defaults to `false`: an absent target fails `AtomicFileGoneError` and the transform takes a `string`, so a file a user deleted is never recreated from nothing. `mayCreate: true` is a separate overload whose transform takes `Option<string>`; the parent must exist, as for `write`.
- **The text** is read as `readText` reads it (a leading BOM kept as `U+FEFF`) and written through `write`, with its temp, rename, permission, link and confinement rules. The transform's result is always written, even when it equals the text read.
- **`confineTo`** confines the read, the write and the lock (the lock path is checked before each attempt to create it and again before it is removed); every refusal is the same `PermissionDenied` `PlatformError` those members fail with.
- **Every writer of one file must name the same lock.** The default is built from the target as passed, not its real path, so two writers reaching one file through a link and its destination take different locks unless both pass the same `lock.path`. The lock name carries the basename (the temp name does not), so a basename within five bytes of the filesystem's name limit fails the lock's `writeFile`; pass a shorter `lock.path` for such a file.

## Create only if absent, a lock file and a bounded read

- **`AtomicFile.create(target, content, { confineTo?, mode?, syncDirectory? })`** writes the file only when nothing is at `target`: `Effect<void, AtomicFileCreateError | AtomicFileExistsError, FileSystem | Path>`. The content is written and synced to a temp sibling and published with a hard link, so the file appears whole or not at all. Any existing entry, a dangling symbolic link included, fails **`AtomicFileExistsError { path }`** and is never followed. The filesystem must support hard links, and the parent must exist.
- **`AtomicFile.withLock(lock, effect, options?)`** runs `effect` while holding the lock file `lock` and removes it on success, failure and interruption: `Effect<A, E | AtomicFile.WithLockError, R | FileSystem | Path>`. A held lock fails **`AtomicFileLockBusyError { lock, holder? }`** at once unless `timeout` is set, which waits on `retry` (every 25 milliseconds by default). A lock is stale, and taken over, when it is older than `staleAfter` (15 minutes by default), dated more than `clockSkew` (60 seconds) in the future, or its recorded pid is not alive. Those rules read the lock's JSON record: this package's own `{ pid, host?, at, token }`, or another tool's `{ pid, host?, at }` with no token, whose `pid` must be a positive safe integer. The age counts from `at`, and `holder` reports the record. Any other lock file is judged by its modification time, is never probed and reports no `holder`. A record naming another host is never probed either. The pid check runs only when you pass `owner: { pid, host?, isAlive }`: `NodeRunOnce.liveness` from `@effected/commands/node`, or the value of `RunOnce.ProcessLiveness`, fits as is. The lock is not refreshed unless `refreshEvery` is set, so without it a holder that outlives `staleAfter` loses the lock. **`refreshEvery`** writes the current time into the lock at that interval while the effect runs, and `holder.at` and the age then count from the last refresh. It must be longer than zero and shorter than `staleAfter` (else a defect); set it well below the shortest `staleAfter` any caller uses, a third of it for example. A refresh needs the event loop, a failed one is ignored, and a holder is never told its lock was taken over. The other choices for long work are a larger `staleAfter` or `Duration.infinity`. The lock is advisory, not reentrant, and for a host-local filesystem. `update` keeps its own lock and its never-break rule.
- **`AtomicFile.readBytes(target, { maxBytes, confineTo?, links? })`** → `Effect<AtomicFile.Bytes, AtomicFileBytesError | AtomicFileNotRegularError, FileSystem | Path>` reads at most `maxBytes` raw bytes of a regular file: `{ bytes, truncated, size }`. A file over the cap is an answer with `truncated: true`, not a failure. A directory, FIFO, device, socket or (when confined without `links: "resolve"`) a symbolic link fails **`AtomicFileNotRegularError { path, entry }`** without being opened. One swapped in between that examination and the `open` is opened, then refused by the open file's own `stat` before a byte is read. Reach for it to scan a file named by untrusted input; `readText` stays the strict UTF-8, unbounded read.
- **`AtomicFile.readPrefix(target, { maxBytes, confineTo?, links? })`** → `Effect<AtomicFile.Prefix, AtomicFileBytesError | AtomicFileNotRegularError, FileSystem | Path>` answers `{ bytes, size }`: at most `maxBytes` of a regular file, and its whole size from the open file's `stat`. It never asks for more than `Math.min(size, maxBytes)` bytes, so it never holds more than the cap. `bytes.length < size` compares against the size reported at open, not the file's current content: it is also true at the end of a file that shrank during the read, and a file that grew holds more than `size` even when the two are equal. A file that grows during the read is answered at the size it had when opened. A regular file that reports size 0 while holding content (a Linux `/proc` file) reads as empty, so use `readBytes` for those. Its confinement, errors and `refusalReason` are `readBytes`' own. Reach for it to index or show a capped prefix and still report the file's size. Do not wrap `readBytes` and a second `stat` for that.

## Durability: `syncDirectory`

By default a written file's content is synced (`write`, `create`, `update`) but the directory is not, so a power loss can bring the old file back, or lose a created name. `syncDirectory: true`, on `AtomicFile.write`, `create` and `update` and on `AtomicDirectory.write`, also syncs the directory.

- **A failure after the target changed says so with `replaced: true`.** `AtomicFileWriteError` and `AtomicFileCreateError` have `operation: "sync"`. `AtomicFileStepError` has `operation: "write"` and `innerOperation: "sync"`. The target already holds the new content, so do not treat it as unwritten; a `create` run again fails `AtomicFileExistsError`.
- **`AtomicDirectory.write`** syncs every file and directory in staging before the first rename, then the parent of `root` after the second, before the old tree is removed. A failure in the first is `operation: "write"` with `root` untouched; a failure of the parent sync is `operation: "promote"` with `replaced: true`, the old tree kept in `.<name>.old` until the next call. `AtomicDirectory` syncs nothing at all without the option, file content included.
- **Only the one directory is synced**, not those above it, so a parent created just before can itself be lost. The directory must be readable. A link written through directly under `links: "follow"` is not synced.
- **Windows cannot sync a directory opened for reading**, so the option fails there.

## Confinement: `confineTo`, the checks and the read

- **`AtomicFile.write(target, content, { confineTo, links? })`** refuses a target outside the root, under a linked directory, whose directory resolves elsewhere, or that is a link (unless `links: "replace"`; `"follow"` with `confineTo` is a defect), re-checking before the temp's `open`, the `chmod` and the `rename`. A refusal is a `PlatformError` tagged `PermissionDenied` with `module: "AtomicFile"`, carried as the step error's `cause`. Ask `error.isConfinementRefusal` on any step error (`AtomicFileWriteError`, `AtomicFileReadError`, `AtomicFileCreateError`, `AtomicFileBytesError`, `AtomicFileLockError`, `AtomicFileStepError`), or `AtomicFile.isConfinementRefusal(platformError)` on a bare `PlatformError` such as `makeParents`' or an unwrapped `cause`. `error.refusalReason`, and `AtomicFile.refusalReason(platformError)`, say which rule refused as an `Option<AtomicFile.ConfinementReason>`: the reasons of `checkReadable`, plus `"opened-outside"` (Linux says the opened file is outside the root) and `"changed"` (the file at the path is not the one that was opened, by device and inode number, or under `links: "resolve"` the target resolved elsewhere after the read). A confined read (`readText`, `readBytes`, `readPrefix`, `update`'s read) whose file is replaced once, by an atomic save for example, reads it again from the first check and answers the new content, so write no retry for that; a file that keeps changing is refused with `"changed"`, one that is gone fails `NotFound`, and no other refusal and no write is tried again. `"changed"` is not proof of an escape. Bound any retry of your own, because a file system with no inode numbers answers `"changed"` every time, with a `description` that says the files cannot be compared. `error.linkLeads`, and `AtomicFile.linkLeads(platformError)`, say where the link behind a refusal leads as an `Option<"inside" | "outside">` (`AtomicFile.LinkLeads`). It is judged on the target's whole real path against the root's real path, with every link followed, and a dangling link counts as `"outside"`. It is present for `linked-target`, `linked-directory`, `resolved-elsewhere` and `opened-outside`, and for a `resolves-outside` whose target lay inside the root as passed. For `changed` it describes what stands at the path now, and is `None` when nothing there is a link. It is `None` for `outside`. Word a refusal from it ("a link inside the root" versus "a link out of it"). Never run your own `checkReadable` or `realPath` after a refusal to classify the link. Never match `operation === "confine"`: that step also names a failed call inside the check, such as a root that does not exist, and `update` reports a refused lock as `operation: "lock"`. **`AtomicFile.makeParents(target, { confineTo })`** creates the missing directories one level at a time under the same rule.
- **`error.danglingLink`** on `AtomicFileReadError` and `AtomicFileBytesError` tells a link to nothing from a missing file. Under `links: "resolve"` both fail `NotFound`; with `danglingLink` set, a dangling link that stays inside the root is on the way, and the field is its path. A refusal carries it too. It is absent when the file is only missing, and always absent on an unconfined read.
- **`AtomicFile.checkConfined(target, { confineTo, links?, missingParents? })`** → `Effect<AtomicFile.Confinement>`: the write's rule as data, writing nothing. A missing directory below the root fails `NotFound`, unless `missingParents: true` judges the target by the nearest directory that exists: `Confined` with `wouldResolve`, or the refusal an existing link gives. Use it before `makeParents`; never walk up to an existing ancestor yourself. `Confined { path, root, wouldResolve? }` or `Refused { reason, description, path, root, target?, resolved?, wouldResolve?, danglingLink?, linkLeads? }`, where `reason` is an `AtomicFile.RefusalReason` (`"outside" | "linked-directory" | "resolved-elsewhere" | "linked-target"`) and `description` equals the write's error text. `root` is the root's real path (`confineTo` after `realPath`) on every answer, so take `path` relative to it, never to your own spelling of the root (a macOS `/var/...` root reads back `/private/var/...`).
- **`AtomicFile.readFileStringOption(path, encoding?)`** → `Effect<Option<string>, PlatformError, FileSystem>` is core `readFileString` with "not found" as a value: `none` for a `PlatformError` whose reason is tagged `NotFound` (an absent file, an absent parent, a dangling link) and nothing else, so `PermissionDenied` or reading a directory still fails. Reach for it instead of `Effect.result` plus a hand-matched `error.reason._tag === "NotFound"`. Text as `readFileString` decodes it (BOM dropped, replacement decoding); for text you will write back, use `readText`. Its span is at `Debug`: recorded at core's default level, `All`, and unsampled once an application sets `Tracer.MinimumTraceLevel` to `Info` or above.
- **`AtomicFile.readText(target, { confineTo?, links? })`** → `Effect<AtomicFile.Text>` (`{ text, bom }`), decoded as fatal UTF-8 that keeps a leading BOM as `U+FEFF`; invalid UTF-8 fails `InvalidData`. Under `confineTo` a link at the target is refused (a read has no link to replace) and the check runs again after the read. `links: "resolve"` (only with `confineTo`) judges by real paths instead: links are followed, and the real target must be strictly inside the real root, checked again after the read.
- **`AtomicFile.checkReadable(target, { confineTo, links? })`** is the read's check, its `reason` an `AtomicFile.ReadRefusalReason` (the four above plus `"resolves-outside"`). Its return type is `AtomicFile.Confinement<AtomicFile.ReadRefusalReason> | AtomicFile.Absent`: match all three tags.

**Absent targets are placed, not guessed** — `wouldResolve` is where a target that does not exist yet would land: the real path of its nearest existing ancestor joined with the missing segments, a dangling link on the way followed by its link text.

| Answer | `wouldResolve` |
| --- | --- |
| `Confined` | present (equal to `path`) exactly when nothing exists at the target; absent when an entry is there, a link under `links: "replace"` included |
| `Refused` | present when `resolved` is absent and the walk succeeds (a link cycle or a file where a directory is expected leaves it absent) |
| `AtomicFile.Absent` `{ _tag: "Absent", wouldResolve, root, danglingLink? }` | `checkReadable` under `links: "resolve"` only: the missing target would land strictly inside the root |

Under `links: "resolve"` a missing target that would land outside the root — a dangling link out, or a missing file under a directory that links out — is the `"resolves-outside"` refusal (`target` and `wouldResolve` both the landing, no `resolved`), and `readText` refuses it as `PermissionDenied`, not `NotFound`. A missing target that lands inside fails `readText` with the resolve's own `NotFound`; only the check answers `Absent`. Compare `wouldResolve` with `root` as you would `resolved` to tell a file you may create from one behind a link out.

**`danglingLink` names the dangling link in the way.** On `Absent` and `Refused` it is present exactly when `wouldResolve` is and the walk to it followed a link `realPath` could not resolve, at the target or any directory above it, wherever that link points: the link's own entry (its nearest resolving ancestor's real path joined with its name, so under `root` for a link inside the root), never its text. A link that resolves is never named, and a chain of dangling links names its first link only. A caller that treats any dangling link as an escape — nothing proves where a later write through it would land — reads this field instead of asking `checkConfined` again.

Every answer is a snapshot: a write still refuses or follows by its own rule.

### What a race can still do, by platform

Core `FileSystem` names files by path and has no `openat`, so a directory above the target can be a link for the `open` and a directory again for the checks around it. An open file is compared with the entry at its path by device and inode number. A read does it after its second check, while the file is still open. A write does it to its temp, after a check of its own and before any content goes in. On a mismatch, or when nothing is at the path, a read starts again once, and a write is refused with the reason `changed`. Linux also says where an open file is, through `/proc/self/fd`, and a file outside the root is refused as `opened-outside`:

| Race, under `confineTo` | Linux with `/proc` | macOS, Windows, a container without `/proc`, a file with no descriptor |
| --- | --- | --- |
| the directory is a link for the `open` alone | refused before a byte is read or written | refused: a read starts again once and never returns the outside content, and a write puts no content outside; an empty temp can stay outside |
| a link for the `open`, a directory for the next check, the same link for the look at the path | refused before a byte is read or written | **open**: a read returns the outside content, and a write puts the content outside |
| a swap between the last check and the `rename` or `link` | open | open |

Nothing reports which column a run is in. A caller that must know asks `OpenFile.truePath`, where `None` means "not known", never "inside". The check compares the kernel's spelling with the root's real path, so a root given in the wrong case on a case-insensitive Linux mount can be refused.

## `OpenFile`: the descriptor, and where an open file is

- **`OpenFile.descriptor(file)`** → `Option<number>`: the descriptor of an open `FileSystem.File`. Core's `File` declares none. Effect's Node file system and `@effected/memfs` carry one, and a hand-written `File` gives `None`. Use it instead of `Reflect.get(file, "fd")`. The number belongs to the file system that opened the file: never hand one from a memory volume to `node:fs`.
- **`OpenFile.truePath(file)`** → `Effect<Option<string>, never, FileSystem>`: the path Linux has on record for the open file, whatever links led to it, and `None` on every other platform. It is the kernel's text, not a path to open: a file replaced since the `open` ends in `(deleted)`.

## Usage

```ts
import { AtomicFile } from "@effected/files";
import { Effect, FileSystem, Path } from "effect";

const save = (file: string, text: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* AtomicFile.write(file, text);
  });
```

## Gotchas

- **Parent directories are not created.** An absent parent fails `NotFound`, so make the directory first.
- **By default a symlink survives.** The write lands on the file behind the link; `{ links: "replace" }` replaces the link instead.
- **Under `"follow"`, a link `realPath` cannot follow (dangling, or with a symlink before `..` in its text where `realPath` applies that text lexically) is written through directly, without atomicity.**
- **`links` governs only the last component of `target`.** A symlinked parent directory is traversed in both modes, so when the parents are not trusted either, check the target with `@effected/walker`'s `Confine.real` first.
- **The kit's writers built on it forward `links` and follow by default**: `PackageJsonFile` (`write`, `writeManifest` and `modify` take `{ links }`), `ConfigFile` (`links` in `ConfigFileOptions`), `ManagedSection` (`links` in `ManagedSection.Options`) and `SchemaFile` (`links` in `SchemaFile.WriteOptions`). `effected schema build` has no option and follows. A tool that must not follow links into an untrusted checkout passes `links: "replace"` to the writer, or confines the path first.
- **`AtomicDirectory.write` never writes through a symlinked `root`.** A link to a directory is renamed aside and removed, leaving the tree it pointed to alone; a dangling link fails with operation `promote`. Symlinked parents of `root` are traversed.
- **An existing file keeps its permission bits**, and a new file gets the platform default, unless `mode` names others, on `write`, `create` or `update`. Under `"replace"` the link's destination contributes no permission bits: the new file is a fresh file.
- **The directory needs write permission.** A read-only directory fails, with no non-atomic fallback.
- **A read-only target file is refused** with `PermissionDenied` before any temp is created, as a plain write would; root bypasses it.
- **Ownership, ACLs and extended attributes are not kept**, because a rename creates a new inode.
- **A hard link is broken.** Other names for the old inode keep the old content.
- **The directory is not synced unless `syncDirectory` is set**, so the rename itself may not survive power loss.
- **A killed process can leave a `.effected-*.tmp`** beside the target. Nothing sweeps it.
- **Windows can refuse the rename** while a reader holds the file.

## Testing

Provide `MemoryFileSystem.layerWithPath` from `@effected/memfs`. Fault `rename` to fail the swap, and wrap the file from an `open` fault with `MemoryFileSystem.wrapFile` to fail `writeAll` or `sync`. `writeFile` faults reach only the write-through path, because the atomic path writes through `open`. Under `confineTo`, `readText` and `readBytes` read through `open` too, so place a race there, and an unconfined `readText` reads through `readFile`. To take the Linux answer on a memory volume, fault `readLink` for paths under `/proc/self/fd/`. A hand-built `AtomicFile.Confinement` (a stubbed check in a consumer's test double) must carry `root` on `Confined` as on `Refused` and `Absent`.
