# @effected/files

[![npm](https://img.shields.io/npm/v/@effected%2Ffiles?label=npm&color=cb3837)](https://www.npmjs.com/package/@effected/files)
[![License: MIT](https://img.shields.io/badge/License-MIT-4caf50.svg)](https://opensource.org/licenses/MIT)
[![Node.js %3E%3D24.11.0](https://img.shields.io/badge/Node.js-%3E%3D24.11.0-5fa04e.svg)](https://nodejs.org/)
[![TypeScript 7.0](https://img.shields.io/badge/TypeScript-7.0-3178c6.svg)](https://www.typescriptlang.org/)

Atomic file and directory writes for Effect. `AtomicFile.write`: refuse a target the caller may not write, then write a temp file beside it, sync it, and rename it into place, so a crash never leaves a truncated file. A symlinked target is followed by default, or replaced with `{ links: "replace" }`. When following, a link `realPath` cannot follow is the one exception: it is written through directly. `AtomicDirectory.write` replaces a whole directory so a reader sees the old tree or the new one.

> **Pre-`1.0.0`.** This package is part of the `@effected/*` kit, still in `0.x`
> development.
>
> **Stability: unstable.** This package's API surface is not yet considered
> complete and may change across `0.x` releases. Pin an exact version. Full
> policy: [release strategy](https://github.com/spencerbeggs/effected#release-strategy).

## Why @effected/files

A plain write truncates the file first. A crash or a kill during the write leaves the user with a short or empty file. The fix is a temp file and a rename, which looks like three lines, and those three lines replace a symlink with a regular file, reset the file's permissions, and overflow the name limit on a long file name. This package is that write done once.

## Install

```bash
npm install @effected/files effect
```

```bash
pnpm add @effected/files effect
```

Requires Node.js >=24.11.0. `effect` is a peer dependency. ESM-only: import it from an ES module.

## Modules

The root exports three namespaces, `AtomicDirectory`, `AtomicFile` and `OpenFile`, and each is also a subpath:

```ts
import { AtomicFile } from "@effected/files";
// or
import * as AtomicFile from "@effected/files/AtomicFile";
```

Types and error classes are reached through the namespace, as `AtomicFile.WriteOptions` and `AtomicFile.AtomicFileWriteError`. An error's `_tag` is its class name alone, such as `"AtomicFileWriteError"`, and that is how this page names errors. The types of `AtomicDirectory` are `AtomicDirectory.Files` and `AtomicDirectory.Options`.

Rolldown and Rollup drop the members you do not use when you import from the package root. Under esbuild, import the module subpath (`@effected/files/AtomicFile`) to get the same.

## Usage

```ts
import { AtomicFile } from "@effected/files";

// Effect<void, AtomicFile.AtomicFileWriteError, FileSystem.FileSystem | Path.Path>
const save = AtomicFile.write("/home/me/.config/tool/config.json", '{"theme":"dark"}\n');
```

- **A symlink keeps its link by default.** The write lands on the file behind it. Pass `{ links: "replace" }` to replace the link itself instead (see below).
- **An existing file keeps its permission bits**, and one the caller may not write is refused. Pass `{ mode: 0o600 }` to choose the bits instead, for a new or an existing file: they are set before the first byte is written, so a secret is never in a file with looser bits.
- **A failure or an interruption before the rename** removes the temp and leaves the target untouched. The one exception is in Limits.
- **Parent directories are not created**, and there is no option to. An absent parent fails `NotFound` at the `open` step (see below). Create them first with `FileSystem.makeDirectory(dir, { recursive: true })`, or, inside a root you confine to, with `AtomicFile.makeParents(target, { confineTo })`.

## Failures name their step

`AtomicFile.write` fails `AtomicFileWriteError` and `AtomicFile.readText` fails `AtomicFileReadError`. Each carries `operation`, the step that failed, `path`, the target as passed, and `cause`, the step's `PlatformError` unchanged, so `cause.reason._tag` still narrows:

```ts
import { AtomicFile } from "@effected/files";
import { Effect } from "effect";

const save = (target: string, text: string) =>
  AtomicFile.write(target, text).pipe(
    Effect.tapError((error) =>
      error.operation === "open" && error.cause.reason._tag === "NotFound"
        ? Effect.logWarning(`${error.path}: its directory does not exist`)
        : Effect.void,
    ),
  );
```

| Steps of `write` | What fails there |
| --- | --- |
| `confine` | under `confineTo`: the root's `realPath`, every run of the confinement check, and a refusal (`PermissionDenied` with `module: "AtomicFile"`); a missing directory below the root is `NotFound` here |
| `resolve`, `stat` | finding the file a followed link leads to, and reading its permission bits |
| `access` | an existing target the caller may not write (`PermissionDenied`) |
| `open` | creating the temp: a missing parent (`NotFound`), an unwritable directory (`PermissionDenied`), a taken temp name (`AlreadyExists`) |
| `write`, `sync`, `chmod` | writing, syncing and setting the mode of the temp |
| `rename` | the rename into place, including a temp or directory moved away since the `open` |
| `write-through` | the direct, non-atomic write through a link `realPath` cannot follow |

`readText`'s steps are `confine`, `read` (an absent file is `NotFound` here, confined or not) and `decode` (bytes that are not UTF-8, `InvalidData`).

A `NotFound` can also mean a link to nothing. A read with `confineTo` and `links: "resolve"` tells the two apart: `error.danglingLink` is the path of the dangling link on the way, and is absent when the file is only missing. `readBytes` and `readPrefix` set it too.

A confinement refusal is asked about on the error itself, never by matching `operation`. `error.isConfinementRefusal` says whether `confineTo` refused, `error.refusalReason` names the rule (`linked-target`, `linked-directory`, `changed`, ...), and `error.linkLeads` says where the link behind it leads, `Option.some("inside")` or `Option.some("outside")` against the root's real path. A link that stays inside the root is something a user can fix by pointing at the real file. A link that leaves it is an escape. The answer comes from the refusal, so it takes no second look at the disk. `AtomicFile.isConfinementRefusal`, `AtomicFile.refusalReason` and `AtomicFile.linkLeads` answer the same questions for a bare `PlatformError`.

```ts
import { AtomicFile } from "@effected/files";
import { Effect, Option } from "effect";

const read = (target: string) =>
  AtomicFile.readText(target, { confineTo: "/work/repo" }).pipe(
    Effect.catchTag("AtomicFileReadError", (error) =>
      Option.contains(error.linkLeads, "inside")
        ? Effect.succeed(undefined) // a link inside the repo: skip it and say where it points
        : Effect.fail(error),
    ),
  );
```

`linkLeads` is judged on the target's whole real path, with every link followed. A dangling link counts as `"outside"` wherever its text points. For `changed`, it describes what stands at the path now: `None` when nothing there is a link. A target that is outside the root without any link (`reason: "outside"`) answers `None`.

## Creating a file only if it is absent

`AtomicFile.create(target, content, options?)` writes the content to a temp file beside the target and publishes it with a hard link, so the file appears whole or not at all and of concurrent creators exactly one succeeds. An existing entry, a symbolic link included, fails `AtomicFileExistsError`; any other failure is `AtomicFileCreateError` with the step in `operation`.

```ts
import { AtomicFile } from "@effected/files";
import { Effect } from "effect";

const first = AtomicFile.create("/work/run.marker", "started\n").pipe(
  Effect.as(true),
  Effect.catchTag("AtomicFileExistsError", () => Effect.succeed(false)),
);
```

## Holding a lock file

`AtomicFile.withLock(lock, effect, options?)` runs an effect while holding a lock file and removes it when the effect ends, by success, failure or interruption. A lock another holder has fails `AtomicFileLockBusyError` at once, or after `timeout` when one is set.

A lock is stale, and is taken over by exactly one caller, when it is older than `staleAfter` (15 minutes by default), dated further ahead of now than `clockSkew` (60 seconds), or its holder is not running. The last rule needs `owner`: this package reads no `process`, so the caller supplies its process id and a liveness probe. `@effected/commands` ships both for Node:

```ts
import { nodeProcessLiveness } from "@effected/commands/node-sync";
import { AtomicFile } from "@effected/files";
import { Effect } from "effect";

const settle = AtomicFile.withLock("/work/repo/.git/settle.lock", Effect.log("settling"), {
  owner: nodeProcessLiveness,
});
```

Without `owner`, a dead holder's lock is held until it ages out. Time is read from `Clock`.

A lock's age is counted from when it was taken, so a holder still running after `staleAfter` loses it. Set `refreshEvery` when the work can run that long: the lock is dated again at that interval while the effect runs.

```ts
const long = AtomicFile.withLock("/work/repo/.git/settle.lock", Effect.log("settling"), {
  owner: nodeProcessLiveness,
  staleAfter: "15 minutes",
  refreshEvery: "5 minutes",
});
```

It must be shorter than `staleAfter`, and every caller judges the lock by its own `staleAfter`, so keep it well below the shortest one in use. An effect that computes without yielding, or a suspended process, is not refreshed.

## Reading a file untrusted input names

`AtomicFile.readBytes(target, { maxBytes, confineTo? })` reads at most `maxBytes` of a regular file and answers the bytes undecoded, with `truncated: true` when the file holds more. A directory, FIFO, socket or device fails `AtomicFileNotRegularError` without being opened, so a FIFO cannot block the read. One swapped in between that examination and the `open` is opened, then refused by the open file's own `stat` before a byte is read. `confineTo` and `links: "resolve"` confine it as they confine `readText`.

```ts
import { AtomicFile } from "@effected/files";
import { Effect } from "effect";

const scan = Effect.gen(function* () {
  const read = yield* AtomicFile.readBytes("docs/notes.md", { maxBytes: 5 * 1024 * 1024, confineTo: "/work/repo" });
  if (read.truncated) return undefined; // too large to judge
  return new TextDecoder().decode(read.bytes);
});
```

`AtomicFile.readPrefix(target, { maxBytes, confineTo?, links? })` is the same read for a caller that keeps a capped prefix and must still report how large the file is. It answers `{ bytes, size }`: `size` comes from the open file's `stat`, and the read never asks for more than `Math.min(size, maxBytes)` bytes, in pieces of at most 64 KiB, so it never holds more than the cap. `bytes.length < size` compares against the size reported at open, not the file's current content: it is also true at the end of a file that shrank during the read, and a file that grew holds more than `size` even when the two are equal. A file that grows during the read is answered at the size it had when it was opened. Its errors, refusals and `refusalReason` are `readBytes`' own.

```ts
import { AtomicFile } from "@effected/files";
import { Effect } from "effect";

const index = Effect.map(
  AtomicFile.readPrefix("docs/big.md", { maxBytes: 2_000_000, confineTo: "/work/repo" }),
  ({ bytes, size }) => ({ text: new TextDecoder().decode(bytes), size }),
);
```

## What confinement closes on each platform

`confineTo` refuses a link that is there when the call starts, or that appears while it runs and is still there at the next check.

An open file is compared with the entry at its path by device and inode number. A read does it after its second check, while the file is still open. A write does it to its temp, after a check of its own and before any content goes in. On a mismatch, or when nothing is at the path, a read starts again once, and a write is refused with the reason `changed`. So a directory that is a link only while the file is opened is caught on every platform.

One race needs the platform's help: the directory is a link for the `open`, a directory again for the next check, and the same link again for the look at the path. On Linux, where `/proc` is mounted, each confined call asks the file it opened where it is and refuses one outside the root. macOS, Windows and a container without `/proc` cannot answer, and there that race stays open, on a read's second attempt too. A link swapped in between the last check and the `rename` stays open everywhere.

Two consequences to plan for:

- A file that another program replaces once during a confined read, by an atomic save for example, is read again from the first check, and the answer is the new content. `maxBytes` counts afresh. A file that keeps changing is refused as `changed`: there is one second attempt and no third. A file that was removed fails `NotFound`.
- Only a replaced or removed file is read again. A link on the way, a target that resolves elsewhere and a file opened outside the root are refused at once, and a confined write never tries again.
- A file system that gives no inode numbers cannot be compared, so every confined read and write there is refused at once as `changed`, with a description that says why.

`OpenFile.truePath(file)` is that answer as an `Option`, and `OpenFile.descriptor(file)` the descriptor of an open `FileSystem.File`, which core's interface does not declare.

## Following or replacing a symlinked target

`AtomicFile.write(target, content, options?)` takes `links`, which decides what a symbolic link at `target` itself means:

```ts
import { AtomicFile } from "@effected/files";

// The default: write the file the link points to, and keep the link.
yield* AtomicFile.write("/home/me/.zshrc", text);

// Replace the link with a regular file, leaving whatever it pointed to alone.
yield* AtomicFile.write("/repo/.config/tool.json", text, { links: "replace" });
```

| `target` is | `links: "follow"` (default) | `links: "replace"` |
| --- | --- | --- |
| a link to an existing file | that file is replaced atomically; the link stays | the link is replaced atomically by a regular file; the file it pointed to is not read, checked or written |
| a dangling link | the file is created where the link points, written directly without atomicity; the link stays | the link is replaced atomically; nothing is created where it pointed |
| a regular file or absent | replaced or created atomically | the same |

Under `"replace"` the temp file is created in the link's own directory, and the link's destination contributes no permission bits and no `access` check: the new file is a fresh file. `"follow"` is the default because keeping a link is right for a dotfile a user links in on purpose. Any other value of `links` is a defect.

Either way only the last component of `target` is governed. A symlinked parent directory is traversed, as with any path, so `/repo/sub/config.json` with `sub` linked elsewhere lands elsewhere in both modes. When the parents are not trusted either, pass `confineTo` (a check ahead of the write is `AtomicFile.checkConfined`; with `missingParents: true` it also judges a target whose directory you have not created yet).

## Symlinked targets and untrusted checkouts

A tool that writes into a repository can be pointed outside it by a symlink committed to that repository. Under `"follow"`, a committed `config.json -> /home/me/.ssh/authorized_keys` makes a mutating command overwrite the outside file, and a dangling one makes it create a file outside. The random `.effected-*.tmp` temp name, opened with `wx`, closes the related attack of planting a link at a predictable temp name, so a consumer gains nothing by hand-rolling a fixed-name temp and rename.

The severity is low. The attacker needs a committed symlink and someone running a mutating command in that checkout, where `pnpm install` would already run the checkout's own code. It matters most for agent-driven tools and long-running servers acting on a checkout nobody has reviewed. Pass `{ links: "replace" }` to `AtomicFile.write` there, and confine the path when its parent directories are not trusted either.

The kit's own writers built on `AtomicFile.write` **follow** links by default, and all but one forward `links` and `confineTo`:

| Writer | Package | Links |
| --- | --- | --- |
| `PackageJsonFile` writes | `@effected/package-json` | `links` and `confineTo` options; default follow |
| `ConfigFile` writes | `@effected/config-file` | `links` and `confineTo` options; default follow |
| `ManagedSection` writes | `@effected/templates` | `links` and `confineTo` options; default follow |
| `SchemaFile` writes | `@effected/schemastore` | `links` and `confineTo` options; default follow |
| `effected schema build` output | `@effected/engine` | follow, no option |

`AtomicDirectory.write` never writes through a symlinked `root`. A link to a directory is renamed aside and removed, so the new tree takes its place and the tree it pointed to is left alone. A dangling link fails with operation `promote` and creates nothing where it points. Symlinked parent directories of `root` are traversed.

## Replacing a directory atomically

`AtomicDirectory.write(root, files, options?)` replaces the directory at `root` with exactly `files` (any iterable of relative path and content pairs: a `Map`, tuples, `Object.entries(record)`), so a reader sees the old tree or the new one and never a partial write. It needs `FileSystem` and `Path` from your platform layer:

```ts
import { AtomicDirectory } from "@effected/files";

yield* AtomicDirectory.write("/var/cache/app/left-pad", new Map([["package.json", "{}"], ["lib/index.d.ts", "export {};"]]));
```

It stages in the sibling `.<name>.staging` (same parent, so every `rename` stays on one filesystem and is atomic), clears leftover `.<name>.staging` and `.<name>.old` siblings from a crashed run first, creates staging even for an empty set, and writes every file with its parent directories. It then renames the live directory to `.<name>.old`, renames staging into place, and removes `.<name>.old`, so the old tree is only deleted once no reader can reach it. Both siblings belong to the writer and are removed with force. Two things to design around:

- **A brief absence window.** Between the two renames, `root` does not exist. A reader in that window sees a missing directory, never a partial one, so treat absence as a miss. A crash inside the window leaves `root` absent with the old tree whole in `.<name>.old` and the new one whole in staging; the next call recovers.
- **One writer per root.** The sibling names are fixed, which is what lets a later call clean up a crashed one. Serialize writes to the same `root`.

`root` is normalised first, and one whose basename is `.` or `..` is refused, as is a file path that is empty, absolute or climbs out of the directory, all before anything is touched. Failures are `AtomicDirectoryError`, which carries an `operation` of `validate`, `clear`, `stage`, `write`, `promote` or `cleanup`, the `path` it was working on and the structural `cause`. A `write` failure leaves the live tree untouched; a `promote` failure can leave it absent, and the next call recovers; a `cleanup` failure means the new tree is live and only the old one is left over.

## Surviving a power loss

The content of a file is always synced before it is put in place, but by default its directory is not, so a power loss can bring the old file back. `{ syncDirectory: true }` on `AtomicFile.write`, `AtomicFile.create`, `AtomicFile.update` and `AtomicDirectory.write` syncs the directory that holds the target too.

```ts
yield* AtomicFile.write("/home/me/.local/share/app/token.json", text, { mode: 0o600, syncDirectory: true });
```

- **A failure has `replaced: true`** on the error: the target already holds the new content, and only its durability is unknown.
- **`AtomicDirectory.write` syncs nothing by default**, not even the content of its files. With the option it syncs every file and directory of the new tree before the swap, and the directory that holds `root` after it. When that last sync fails, the old tree is kept in `.<name>.old` until the next call.
- **A link that is written through directly** is not synced, with the option or without it.
- **Windows cannot sync a file or a directory this way**, so the option fails there. `AtomicDirectory.write` then fails before `root` changes.
- Only the directory that holds the target is synced. One created just before the write can itself be lost.

## Limits

- The directory needs write permission. A read-only directory fails, with no non-atomic fallback.
- A read-only target is refused with `PermissionDenied` before any temp is created, as a plain write would. The check asks the platform, so root bypasses it, as it does a plain write.
- A hard link is broken: other names for the old inode keep the old content.
- A rename creates a new inode, so ownership, ACLs and extended attributes are not kept.
- The directory is not synced by default, so the rename itself may not survive power loss. Pass `{ syncDirectory: true }` to `AtomicFile.write`, `create`, `update` or `AtomicDirectory.write`; see [Surviving a power loss](#surviving-a-power-loss).
- A killed process can leave a `.effected-*.tmp` file beside the target.
- Under the default `links: "follow"`, a link `realPath` cannot follow (dangling, or with a symlink before `..` in its text where `realPath` applies that text lexically) is written through directly, without atomicity. `links: "replace"` has no such case.
- Windows can refuse the rename while a reader holds the file.

## License

[MIT](LICENSE)
