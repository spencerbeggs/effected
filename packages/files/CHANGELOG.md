# @effected/files

## 0.18.2

### Performance

- The package imports Effect's modules by subpath, so a bundler that does not tree-shake the `effect` root entry, such as esbuild, includes only the Effect modules in use. No API change [#1877][#1877]

### Refactoring

- `AtomicFile` detects a byte order mark with `ByteOrderMark` from `@effected/source`, with no change in behaviour [#1862][#1862]

### Build System

- The package now publishes one `.d.ts` per source module instead of one per entry, and its JavaScript marks top-level calls pure so your bundler can drop what you do not use. Exports, types and runtime behaviour are unchanged [#1861][#1861]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.1 | 0.1.2 |
| @effected/source | dependency | added | — | 0.7.0 |

[#1862][#1862]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1861]: https://github.com/effected-dev/effected/pull/1861

[#1862]: https://github.com/effected-dev/effected/pull/1862

[#1877]: https://github.com/effected-dev/effected/pull/1877

## 0.18.1

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | updated | 0.1.0 | 0.1.1 |

### Maintenance

- The package metadata names the repository's new address, [effected-dev/effected](https://github.com/effected-dev/effected). No code changes. [#1854][#1854]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1854]: https://github.com/effected-dev/effected/pull/1854

## 0.18.0

### Breaking Changes

#### Spans end without their success value

- Every span this package opens now ends with no success value. Failures, attributes, events and timing on the span are unchanged, and so is the value your call returns.

- **Migration:** a tracer or exporter that read a result from a span's exit now sees an empty success. Take the value from the call that returns it, and record what you need on a span of your own. [#1842][#1842]

### Features

#### Durable writes with `syncDirectory`

- `AtomicFile.write`, `AtomicFile.create`, `AtomicFile.update` and `AtomicDirectory.write` take `syncDirectory`, so that a successful write also survives a power loss. It is off by default. `AtomicDirectory.write` takes it in a new third argument, typed by the new `AtomicDirectoryOptions`, and syncs the new tree as well as the directory that holds it.

```ts
import { AtomicDirectory, AtomicFile } from "@effected/files";
import { Effect } from "effect";

const save = Effect.gen(function* () {
  yield* AtomicFile.write("/var/app/state.json", "{}", { syncDirectory: true });
  yield* AtomicDirectory.write("/var/app/cache", [["index.txt", "a"]], { syncDirectory: true });
});
```

- When only the sync of the directory fails after the target is already in place, the error carries `replaced: true`: the new content is there, but it may not survive a power loss. Windows cannot sync a directory opened for reading, so the option fails there.

#### Lock refresh

- `AtomicFile.withLock` takes `refreshEvery`, which writes the current time into the lock at that interval while the effect runs, so a holder that runs longer than `staleAfter` keeps it. It must be longer than zero and shorter than `staleAfter`.

#### `mode` on `AtomicFile.update`

- `AtomicFile.update` takes `mode`, the written file's permission bits, as `AtomicFile.write` does. [#1819][#1819]

### Bug Fixes

- `AtomicFile.withLock` under `confineTo` no longer changes a file outside the root when a directory above the lock becomes a link after the lock path was checked. The check now runs again on each look at a held lock and before each refresh, rename, link and remove. While the lock is being taken a refusal fails `AtomicFileLockError` with `operation: "confine"`. A refused refresh or release does nothing: the effect's result stands, and the lock file stays where its directory went until it is stale
- `AtomicFile.update` under `confineTo` no longer deletes another holder's lock, or creates its own, outside the root when a directory above the lock becomes a link during the update. The lock path is checked again before each attempt to create the lock and before its removal. A refused attempt fails `AtomicFileStepError` with `operation: "lock"`; a refused removal leaves the lock file where its directory went. An `update` trace no longer holds an `effected.files.AtomicFile.checkConfined` child span
- `AtomicFile.withLock` no longer deletes a running holder's lock record when it captured that lock during a stale takeover and could not link it back. The call fails `AtomicFileLockError` and keeps the record as `<lock>.<token>.stale`. It used to remove the record, and could then take the lock while that holder ran
- `AtomicFile.withLock` rejects a `mode` that is not permission bits as a defect whether or not the lock is held. A held lock used to hide it behind `AtomicFileLockBusyError` [#1826][#1826]

### Dependencies

| Dependency | Type | Action | From | To |
| --- | --- | --- | --- | --- |
| @effected/telemetry | dependency | added | — | 0.1.0 |

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1819]: https://github.com/spencerbeggs/effected/pull/1819

[#1826]: https://github.com/spencerbeggs/effected/pull/1826

[#1842]: https://github.com/spencerbeggs/effected/pull/1842

## 0.17.0

### Features

- `AtomicFile.write` takes `mode`, the permission bits of the written file, whether it is new or exists already. They are set before the first byte is written, so a secret is never in a file with looser bits.

```ts
import { AtomicFile } from "@effected/files";

const save = (path: string, secret: string) => AtomicFile.write(path, secret, { mode: 0o600, links: "replace" });
```

- Without `mode` nothing changes: an existing file keeps its bits, and a new one gets the platform's default. [#1797][#1797]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1797]: https://github.com/spencerbeggs/effected/pull/1797

## 0.16.0

### Features

- `AtomicFileReadError` and `AtomicFileBytesError` have `danglingLink`, which tells a link to nothing from a missing file
- `AtomicFile.checkConfined` accepts `missingParents: true` to judge a target whose directory does not exist yet

### Bug Fixes

- Confined reads and writes now check, by device and inode number, that the file they opened is the one at its path. A read whose file is replaced once during the read tries again and answers the new content. A file that keeps changing is refused with the reason `changed`
- A filesystem that reports no inode numbers now refuses every confined read and write, because the check cannot be made there [#1789][#1789]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1789]: https://github.com/spencerbeggs/effected/pull/1789

## 0.15.1

### Documentation

- `AtomicFile.linkLeads` says it reports which side of the root a link leads to, not where, and points at `resolved` (or `wouldResolve`) on the `Refused` answer of `checkReadable` and `checkConfined` for the real path.
- `AtomicFile.readBytes` says it reads through the handle's `readAlloc`, up to `maxBytes + 1` bytes, where `readPrefix` reads through `read` and never asks past the cap, so a test that counts bytes wraps the method the call under test uses. [#1767][#1767]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1767]: https://github.com/spencerbeggs/effected/pull/1767

## 0.15.0

### Features

#### `linkLeads` says where a refusing link goes

- A confinement refusal caused by a link now says whether that link leads inside or outside the confinement root, so a caller can word the refusal ("a link inside the repo, point at the real file" against "a link that leaves it") without a second look at the disk. The answer is an `Option<AtomicFileLinkLeads>`, where `AtomicFileLinkLeads` is `"inside" | "outside"`, judged on the target's whole real path against the root's real path:

- every `AtomicFile` step error has a `linkLeads` getter beside `refusalReason`, and `AtomicFile.linkLeads(cause)` answers it for a bare `PlatformError`

- the `Refused` answer of `checkConfined` and `checkReadable` gains an optional `linkLeads` field, derived from what the check already resolved

- a dangling link counts as `"outside"`, wherever its text points

- for a `changed` refusal it says what stands at the path now, and is `None` when nothing there is a link

- it is `None` for a refusal no link caused, such as a target that is outside the root as passed

```ts
const read = (target: string) =>
  AtomicFile.readText(target, { confineTo: "/work/repo" }).pipe(
    Effect.catchTag("AtomicFileReadError", (error) =>
      Option.contains(error.linkLeads, "inside")
        ? Effect.succeed(undefined) // a link inside the repo: skip it
        : Effect.fail(error),
    ),
  );
```

- A success path makes no filesystem call for it. A running operation that is refused for a linked target or a linked directory now makes one `realPath` of the target to learn the answer, where before a refused write did not resolve the target.

- The `AtomicFileLinkLeads` type is exported from the root.

#### `AtomicFile.readPrefix(target, options)`

- A confined read of at most `maxBytes` that also reports the file's whole size, for a caller that indexes or shows a capped prefix and must still say how large the file is. It answers `AtomicFilePrefix { bytes, size }`: `size` comes from the open file's `stat`, and the read never asks for more than `Math.min(size, maxBytes)` bytes, in pieces of at most 64 KiB. `bytes.length < size` compares against the size reported at open, not the file's current content: it is also true at the end of a file that shrank during the read. The options, errors and refusal reasons are `readBytes`' own, and its span is `effected.files.AtomicFile.readPrefix`.

```ts
const index = Effect.map(
  AtomicFile.readPrefix("docs/big.md", { maxBytes: 2_000_000, confineTo: "/work/repo" }),
  ({ bytes, size }) => ({ text: new TextDecoder().decode(bytes), size }),
);
```

- A file that grows during the read is answered at the size it had when it was opened. A regular file that reports size `0` while holding content, such as a Linux `/proc` file, reads as empty: read those with `readBytes`.

- The `AtomicFilePrefix` type is exported from the root.

- Closes okfit asks A28 and A29. Refs #1753. [#1759][#1759]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1759]: https://github.com/spencerbeggs/effected/pull/1759

## 0.14.0

### Features

#### Confined calls check the file they opened, on Linux

- A directory above the target can be swapped for a link just before a file is opened and swapped back just after, so that every check by path still passes. Under `confineTo`, `AtomicFile` now asks the open file where it is and refuses one outside the root:

- `readText`, `readBytes` and the read of `update` refuse before a byte is read

- `write`, `create` and the write of `update` refuse while the temp file is still empty, so no content leaves the root

- Only Linux with `/proc` mounted can answer that question. On macOS, on Windows and in a container without `/proc` the race stays open, as the documentation of each member says. Calls without `confineTo` are unchanged.

- A confined `readText` opens the file where it called `readFile` before. A test that places a fault or a race on `readFile` for a confined read moves it to `open`, and a test that counts `readFile` calls counts `open`. A failed open or read is still `operation: "read"`.

#### Ask an open file for its descriptor with `OpenFile`

- `OpenFile.descriptor(file)` is the descriptor of an open `FileSystem.File` as an `Option`, in place of a probe of the undeclared `fd` property. `OpenFile.truePath(file)` is the path Linux has on record for it, whatever links led there, and `None` on every other platform.

#### Read which confinement rule refused with `refusalReason`

- `error.refusalReason` on every step error, and `AtomicFile.refusalReason(platformError)` for a bare `PlatformError`, answer the rule as an `Option<AtomicFileConfinementReason>`, with no second look at the disk. The reasons are those of `checkReadable` and two that only a running call meets:

- `"opened-outside"`: the opened file is outside the root

- `"changed"`: under `links: "resolve"`, the target resolved elsewhere after the read, which is worth a retry

### Bug Fixes

- On Windows, a confined `AtomicFile.readBytes` without `links` always failed, and so did `AtomicFile.withLock` when a lock file was already there: both opened the file in a way Effect's Node file system refuses on that platform. [#1750][#1750]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1750]: https://github.com/spencerbeggs/effected/pull/1750

## 0.13.0

### Features

#### `AtomicFile.readFileStringOption`

- Reads a file that may not exist: its text, or `Option.none()` when nothing is there. Only a `PlatformError` whose reason is `NotFound` becomes `none`, whatever path component was missing. Every other failure, `PermissionDenied` or reading a directory included, fails unchanged, so an unreadable file is never mistaken for an absent one. A dangling symbolic link reads as absent, as `readFileString` reports it.

- The read is core `FileSystem.readFileString`, unchanged: a leading byte order mark is dropped and invalid bytes decode as `U+FFFD`. Read with `AtomicFile.readText` instead when the text will be written back.

```ts
import { AtomicFile } from "@effected/files";
import { Effect, Option } from "effect";

const local = Effect.map(AtomicFile.readFileStringOption("app.local.toml"), Option.getOrElse(() => ""));
```

- The read opens one span, `effected.files.AtomicFile.readFileStringOption`, at `Debug` with no attributes: it is a single call a config loader may make on every run. An application that sets core's `Tracer.MinimumTraceLevel` to `Info` or above leaves it unsampled. [#1620][#1620]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1620]: https://github.com/spencerbeggs/effected/pull/1620

## 0.12.0

### Features

#### `isConfinementRefusal`

- `AtomicFile.isConfinementRefusal(error)` answers whether a `PlatformError` is a `confineTo` refusal, and each of the six step errors (`AtomicFileWriteError`, `AtomicFileReadError`, `AtomicFileCreateError`, `AtomicFileBytesError`, `AtomicFileLockError` and `AtomicFileStepError`) carries an `isConfinementRefusal` getter that answers it for its own `cause`. A caller no longer matches `operation` or `module` text by hand.

### Bug Fixes

- `AtomicFile.withLock` judges a lock file holding a `{ pid, at }` record with no `token`, as another tool writes it, by its process id and age instead of its modification time. A dead holder's lock is taken over, and a live one is respected. An `at` written in seconds is read as seconds. A record with no `host` is probed on this host, so a holder on another host that shares the directory must record its `host`. [#1591][#1591]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1591]: https://github.com/spencerbeggs/effected/pull/1591

## 0.11.0

### Features

#### `AtomicFile.create`

- Creates a file only if it does not exist, failing with `AtomicFileExistsError` when it does and `AtomicFileCreateError` for any other failure.

#### `AtomicFile.withLock`

- Runs an effect while holding a lock file, taking over a stale lock. It fails with `AtomicFileLockBusyError` when a live holder keeps the lock and `AtomicFileLockError` otherwise, and takes an `owner` option that identifies the holder.

#### `AtomicFile.readBytes`

- Reads a bounded number of bytes from a regular file. It fails with `AtomicFileBytesError`, or `AtomicFileNotRegularError` for a path that is not a regular file.

- Closes #1560. [#1579][#1579]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1579]: https://github.com/spencerbeggs/effected/pull/1579

## 0.10.0

### Breaking Changes

#### Span names carry the `effected.files` prefix

- Every span this package emits is renamed from `Module.operation` to `effected.files.Module.operation`: `AtomicFile.write` is now `effected.files.AtomicFile.write`. The new names are unique across the kit, so a trace shows which package a span came from.

- **Migration:** dashboards, alerts, sampling rules and tests that match a span by name must use the new name. Prefix each old name with `effected.files.`; nothing else in the name changed. [#1569][#1569]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1569]: https://github.com/spencerbeggs/effected/pull/1569

## 0.9.0

### Breaking Changes

- `AtomicFile.write` now fails with `AtomicFileWriteError` and `AtomicFile.readText` with `AtomicFileReadError`, in place of a bare `PlatformError` (#1508). Each names the step that failed (`operation`: `"confine"`, `"open"`, `"rename"` and the rest), the target path, and keeps the original `PlatformError` as `cause`. A caller that read `error.reason` reads `error.cause.reason`, and can now tell a missing parent (`open` with `NotFound`) from a refused confinement (`confine`) or a moved temp file (`rename`).
- Rebuilt on Effect 4.2.0. The `effect` peer dependency (and any `@effect/*` peer) is now `~4.2.0`, so an Effect 4.1.x install no longer satisfies it. Upgrade `effect` to 4.2 alongside this release; mixing this package with a copy built on 4.1.x is unsupported.

### Features

- `AtomicFileStepError` carries an optional `innerOperation` naming the inner read or write step when an `update` failed inside `readText` or `write`.

## 0.8.1

### Documentation

- `AtomicFile.write` states up front that parent directories are not created, and that every failure is a `PlatformError` to branch on by `reason._tag`
- `AtomicFile.readText` states that every failure is a `PlatformError`: `NotFound`, `InvalidData` or a confined read's `PermissionDenied`

## 0.8.0

### Breaking Changes

- `AtomicFile.update` now fails with `AtomicFileStepError` instead of a bare `PlatformError`. The error carries an `operation` of `lock`, `read` or `write`, so a handler can tell which step failed. A non-lock entry sitting at the lock path now fails at once with `AtomicFileLockConflictError` rather than being waited on.

- To migrate, catch `AtomicFileStepError` where you caught `PlatformError` from `update`, and handle `AtomicFileLockConflictError` for the lock-path case.

### Features

- New `AtomicFileUpdateExistingOptions` and `AtomicFileUpdateCreateOptions` types describe the two shapes of `update` options

### Documentation

- The TSDoc now states that `AtomicFile` never breaks a stale lock

## 0.7.0

### Breaking Changes

#### `checkReadable` answers `Absent` for a missing target

- Under `links: "resolve"`, `AtomicFile.checkReadable` no longer fails `NotFound` when the target does not exist but would resolve inside the root. It succeeds with a third answer, `{ _tag: "Absent", wouldResolve, root }` (type `AtomicFileAbsent`). A missing target that would land outside the root is now a `"resolves-outside"` refusal.

- Migration: handle the `Absent` tag wherever you match the answer, and move any `NotFound` recovery for a missing target there.

```ts
import { AtomicFile } from "@effected/files";
import { Effect } from "effect";

const program = Effect.gen(function* () {
  const answer = yield* AtomicFile.checkReadable("/repo/docs/a.md", {
    confineTo: "/repo",
    links: "resolve",
  });
  switch (answer._tag) {
    case "Confined":
      return `read ${answer.path}`;
    case "Absent":
      return `missing, would be ${answer.wouldResolve}`;
    case "Refused":
      return answer.description;
  }
});
```

#### `readText` refuses a missing target that leads out of the root

- Under `links: "resolve"`, `AtomicFile.readText` now fails `PermissionDenied`, not `NotFound`, for a dangling link that points out of the root and for a missing file under a directory that links out. A missing target that would land inside the root still fails `NotFound`.

#### `Confined` carries its root

- The `Confined` answer of `checkConfined` and `checkReadable` has a required `root`: the root's real path (`confineTo` after `realPath`), as `Refused` and `Absent` already carry. Code that builds a `Confined` answer by hand, in a test double for example, must supply it.

### Features

#### See where a missing target would land

- The `Confined` and `Refused` answers of `checkConfined` and `checkReadable` carry an optional `wouldResolve`. On `Confined` it is present when nothing exists at the target yet (a `checkReadable` under `links: "resolve"` answers `Absent` instead). On `Refused` it says where a target that does not resolve would land.

#### Spot a dangling link in the way

- When a target does not exist, the `Absent` answer and the `Refused` answers of `checkConfined` and `checkReadable` carry an optional `danglingLink`: the first link the walk followed that `realPath` could not resolve, named by its entry under the real directories above it. It is present exactly when `wouldResolve` is, and the walk followed such a link. A caller that treats any dangling link as an escape, since nothing proves where a later write through it would land, reads this field instead of asking again. A chain of dangling links names its first link only.

#### Update a file without losing another writer's edit

- `AtomicFile.update(target, transform, options?)` reads a file, hands its text to `transform` and writes the result back, holding a lock so two cooperating writers never lose each other's edits. A plain read, transform and `AtomicFile.write` loses one when two runs overlap. The lock is an exclusive-create sibling, `<target>.lock` by default; `lock: { path?, timeout?, retry? }` changes it, and the wait retries every 25 milliseconds for up to five seconds by default. The lock is removed on success, on failure and on interruption.

- `AtomicFileLockedError` (`path`, `lock`): the lock was held for the whole wait. A lock left by a process that died is never broken, so this names the file to remove.

- `AtomicFileChangedError` (`path`): a writer that does not take the lock changed or created the file while the transform ran. Nothing was written. The bytes are compared again just before the rename, which narrows this race but cannot close it, since `FileSystem` has no compare-and-swap.

- `AtomicFileGoneError` (`path`): the file is absent, or was removed before the rename. A deleted file is never recreated.

- These three join `PlatformError` as `AtomicFileUpdateError`. The other `AtomicFile` members keep their plain `PlatformError` channel. An absent target fails `AtomicFileGoneError` unless you pass `mayCreate: true`, which hands the transform an `Option<string>`. `confineTo` confines the read, the write and the lock. The result is always written, and the lock is not reentrant.

```ts
import { AtomicFile } from "@effected/files";
import { Effect } from "effect";

const addBundle = AtomicFile.update("/home/me/.config/okfit/config.json", (text) =>
  Effect.sync(() => {
    const config = JSON.parse(text);
    config.bundles = [...(config.bundles ?? []), "docs"];
    return `${JSON.stringify(config, null, 2)}\n`;
  }),
).pipe(Effect.catchTag("AtomicFileLockedError", (error) => Effect.logWarning(`locked: ${error.lock}`)));
```

## 0.6.0

### Breaking Changes

- The `Refused` answer of `AtomicFile.checkConfined` gains a required `root` field: the root's real path, which every inside-the-root judgement is made against. Code that builds a `Refused` value by hand (a test double, for example) must now supply `root`. Reading an answer is unaffected.

### Features

#### Where a refusal leads

- `Refused` also gains an optional `resolved`: the real path of the whole target, every link followed, so a caller can word a refusal without resolving the target itself. It is absent when the target does not resolve. The documentation of `target` now states that for a linked directory it is only the first link on the way, never the whole target.

#### Check a read as data

- New `AtomicFile.checkReadable(target, { confineTo, links? })` answers, without reading, whether `AtomicFile.readText` would pass its confinement check. It runs the same code as the read, so a refusal there is a refusal here with the same `description`. Under `links: "resolve"` it adds the reason `"resolves-outside"`. New exported types `AtomicFileReadRefusalReason` and `AtomicFileReadableOptions` describe it, and `AtomicFileConfinement` is now generic over its refusal reason.

## 0.5.0

### Features

- Three additions to `AtomicFile` for tools that read and write inside a root. Each follows the confinement rule of `AtomicFile.write`'s `confineTo`.

- `AtomicFile.checkConfined` answers the write's confinement check as data, without writing: `Confined` with the real path the write would replace, or `Refused` with a `reason`, the `description` the write would fail with, the `path` that refused it, and, for a link or a directory resolving elsewhere, the `target` it leads to.

- `AtomicFile.makeParents` creates a target's missing parent directories one level at a time and refuses a linked one, where `mkdir -p` would follow it out of the root. The root must exist.

- `AtomicFile.readText` reads a file as strict UTF-8 and keeps a leading byte order mark, so writing the text back reproduces the same bytes. Pass `confineTo` to confine the read; add `links: "resolve"` to follow links and require only that the file's real path stays inside the root's.

- Each entry point's documentation lists the filesystem calls it makes, in order, so a test can place a race between two of them.

```ts
const { text, bom } = yield* AtomicFile.readText(target, { confineTo: root });

const verdict = yield* AtomicFile.checkConfined(target, { confineTo: root });
if (verdict._tag === "Confined") {
  yield* AtomicFile.write(target, text, { confineTo: root });
}
```

## 0.4.0

### Features

- `AtomicFile.write` takes a `confineTo` option: a root directory the write must stay inside (#1452).

- The target must lie strictly below the root. A `..` escape, an absolute path outside the root, a sibling that shares the root's name prefix and the root itself are all refused.

- Every directory from the root down to the target's directory must be a real directory, not a symbolic link. The directory's real path must match the planned path under the root's real path.

- A symbolic link at the target is refused, unless `links: "replace"`, which replaces the link entry. `links: "follow"` combined with `confineTo` is a defect.

- The temp file is written in the target's real directory. The same checks run again immediately before the temp is opened, before the `chmod` that restores the mode, and immediately before the rename.

- A refusal is a `PlatformError` whose `SystemError` is tagged `PermissionDenied`, with `module: "AtomicFile"`. The error channel does not change.

- Some exposure remains, and the TSDoc says so. Core `FileSystem` has no directory handles, so each path call resolves its parents afresh:

- A parent swapped for a link between the last check and the temp's open makes the open create the temp, with the content, at the link's destination outside the root. The next check refuses and removes that temp.

- A link swapped in between the last check and the `rename` call can still redirect the rename.

- A parent moved aside after the temp is opened leaves the temp in the moved directory, still inside the root.

## 0.3.0

### Maintenance

- Force release all packages to pin new effect versions.

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

## 0.2.0

### Features

#### `AtomicFile.write` can replace a symlinked target

- `AtomicFile.write` takes a new optional `links` option, for a tool writing into a checkout nobody has reviewed, where a committed symlink could point a write outside the workspace. The default stays `"follow"`, so existing calls behave as before.

```ts
import { AtomicFile } from "@effected/files";

// The default: write the file the link points to, and keep the link.
yield* AtomicFile.write("/home/me/.zshrc", text);

// Replace the link with a regular file, leaving whatever it pointed to alone.
yield* AtomicFile.write("/repo/.config/tool.json", text, { links: "replace" });
```

- With `"replace"`, nothing is read, checked or created at the link's destination, whether the link is live or dangling, and the new file takes no mode from it
- It covers the target only: a symlink in a parent directory still resolves, so confine the path as well when the parents are not trusted
- The kit's writers built on `AtomicFile.write` (`PackageJsonFile`, `ConfigFile`, `ManagedSection`, `SchemaFile` and `effected schema build`) still follow links

### Documentation

- `AtomicDirectory.write` now documents its existing symlink behaviour: a symlinked root is replaced and the tree behind it is untouched, and a dangling-link root fails [#1250][#1250]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1250]: https://github.com/spencerbeggs/effected/pull/1250

## 0.1.0

### Features

#### `@effected/files`

- A new package for crash-safe writes over core `FileSystem` and `Path`, both required in `R` (#1234).

- `AtomicFile.write(target, content)` replaces a file through a synced temp file in the target's directory and a rename, so a crash leaves the old content or the new content and never a truncated file. A symlinked target keeps its link, an existing file keeps its permission bits, and a target the caller may not write is refused before any temp is created.

- `AtomicDirectory`, `AtomicDirectoryError` and `AtomicDirectoryFiles` live here now, moved from `@effected/store` with no shim. `AtomicDirectory.write` replaces a whole directory by staging it in a sibling and renaming it into place.

- The directory holding the target needs write permission: a read-only directory fails loudly, with no non-atomic fallback. A hard link is broken (the name gets a new inode), and ownership, ACLs and extended attributes of the old file are not kept. [#1237][#1237]

### Thanks

Thanks to [@spencerbeggs](https://github.com/spencerbeggs) for their contributions!

[#1237]: https://github.com/spencerbeggs/effected/pull/1237
