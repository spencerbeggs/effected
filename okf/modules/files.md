---
type: Module
title: "@effected/files"
description: Atomic file and directory replacement over core FileSystem and Path in R, plus a locked read-modify-write, an exclusive create, a lock file with stale takeover and a bounded read of a regular file. AtomicFile writes a temp file beside the target, syncs it and renames it into place, so a crash never leaves a truncated user file. A symlinked target is followed by default (a link realPath cannot follow is then written through directly) or replaced with links "replace".
status: draft
x-okfit-kind: package
resource: ../../packages/files
x-okfit-layer: boundary
tags:
  - architecture
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T00:12:40Z
x-okfit-integrity:
  generated:
    body: 8230aa3f1636b791
---

# `@effected/files`

`@effected/files` holds the one atomic single-file write the kit shares. A plain `writeFile` truncates its target first, so a crash during the write leaves the user with a short or empty file. `AtomicFile.write` refuses a target the caller may not write, then leaves either the old content or the new content, whole. A symlinked target is followed by default or replaced on request. When following, a link `realPath` cannot follow is the one exception: it is written through directly.

## Dependencies and IO

It does IO through core `FileSystem` and `Path`, both in `R`. `effect` is the only peer, and the two dependencies are [`@effected/telemetry`](telemetry.md) (pure, on `effect` alone), for the guarded `CauseMessage.fromUnknown` read, and [`@effected/source`](source.md) (pure, with no dependency), for the byte order mark `readText` reports. [`@effected/memfs`](memfs.md) is a devDependency for tests only. An adopter takes this package as a regular `workspace:^` dependency, because it carries no shared-instance contract.

## Public surface

The root is three namespaces, `AtomicDirectory`, `AtomicFile` and `OpenFile`, and each is also a subpath (`./AtomicDirectory`, `./AtomicFile`, `./OpenFile`), following the [module shape](../conventions/module-shape.md). Inside a namespace a type drops its module prefix and an error class keeps it, with its `_tag`. `AtomicDirectory`'s two types are `Files` and `Options`, beside `write` and `AtomicDirectoryError`; `OpenFile` is `descriptor` and `truePath`. Rolldown drops the members a consumer of the root does not use; esbuild keeps every member of a namespace reached through `export * as`, so an esbuild consumer imports the module subpath.

```ts
// Module AtomicFile. A consumer reaches each type and error class through the namespace, as AtomicFile.WriteOptions.
interface WriteOptions {
  readonly links?: "follow" | "replace"; // default "follow"; unset under confineTo refuses a link
  readonly confineTo?: string; // a root the write must stay inside
  readonly mode?: number; // the written file's bits, new or existing; unset keeps an existing file's
  readonly syncDirectory?: boolean; // true syncs the target's directory after the rename
}

AtomicFile.write(target: string, content: string | Uint8Array, options?: WriteOptions):
  Effect.Effect<void, AtomicFileWriteError, FileSystem.FileSystem | Path.Path>

type WriteStep =
  | "confine" | "resolve" | "stat" | "access" | "open" | "write" | "sync" | "chmod" | "rename" | "write-through";
// AtomicFileWriteError { operation: WriteStep, replaced?: true (only syncing the directory failed), path: string (target as passed), cause: PlatformError }

interface CheckConfinedOptions {
  readonly confineTo: string;
  readonly links?: "replace"; // unset refuses a link at the target; "follow" is a defect
  readonly missingParents?: boolean; // true judges a target whose directory does not exist by the nearest one that does
}
type RefusalReason = "outside" | "linked-directory" | "resolved-elsewhere" | "linked-target";
type Confinement =
  | { readonly _tag: "Confined"; readonly path: string; readonly root: string; readonly wouldResolve?: string } // root: the root's real path; wouldResolve: present (= path) when nothing exists at the target
  | { readonly _tag: "Refused"; readonly reason: RefusalReason; readonly description: string; readonly path: string;
      readonly root: string; readonly target?: string; readonly resolved?: string; readonly wouldResolve?: string; readonly danglingLink?: string }; // generic over the reason: Confinement<Reason>

AtomicFile.checkConfined(target: string, options: CheckConfinedOptions):
  Effect.Effect<Confinement, PlatformError, FileSystem.FileSystem | Path.Path>

interface MakeParentsOptions {
  readonly confineTo: string;
}

AtomicFile.makeParents(target: string, options: MakeParentsOptions):
  Effect.Effect<void, PlatformError, FileSystem.FileSystem | Path.Path>

interface Text {
  readonly text: string; // UTF-8, a leading BOM kept as U+FEFF
  readonly bom: boolean; // the file starts with EF BB BF
}

interface ReadTextOptions {
  readonly confineTo?: string; // a root the read must stay inside; a link at the target always refuses
}

AtomicFile.readText(target: string, options?: ReadTextOptions):
  Effect.Effect<Text, AtomicFileReadError, FileSystem.FileSystem | Path.Path>

AtomicFile.readFileStringOption(path: string, encoding?: string):
  Effect.Effect<Option.Option<string>, PlatformError, FileSystem.FileSystem>

type ReadStep = "confine" | "read" | "decode";
// AtomicFileReadError { operation: ReadStep, path: string (target as passed), cause: PlatformError, danglingLink?: string }

type ReadRefusalReason = RefusalReason | "resolves-outside";
interface CheckReadableOptions {
  readonly confineTo: string;
  readonly links?: "resolve";
}

AtomicFile.checkReadable(target: string, options: CheckReadableOptions):
  Effect.Effect<Confinement<ReadRefusalReason> | Absent, PlatformError, FileSystem.FileSystem | Path.Path>
interface Absent { readonly _tag: "Absent"; readonly wouldResolve: string; readonly root: string; readonly danglingLink?: string } // links "resolve" only

interface LockOptions {
  readonly path?: string; // default `${target}.lock`, named from the target as passed
  readonly timeout?: Duration.Input; // default 5 seconds, bounds retry with Schedule.upTo
  readonly retry?: Schedule.Schedule<unknown>; // default Schedule.spaced(25 millis); only AlreadyExists retries
}
interface UpdateOptions {
  readonly confineTo?: string; // the read, the write and the lock stay inside
  readonly mayCreate?: boolean; // default false: an absent target fails AtomicFileGoneError
  readonly mode?: number; // the written file's bits, as on write
  readonly syncDirectory?: boolean; // as on write
  readonly lock?: LockOptions;
}
type UpdateStep = "lock" | "read" | "write";
type UpdateError =
  | AtomicFileStepError | AtomicFileLockedError | AtomicFileLockConflictError | AtomicFileChangedError | AtomicFileGoneError;
// AtomicFileStepError { operation: UpdateStep, innerOperation?: WriteStep | ReadStep, replaced?: true, path, cause: PlatformError },
// AtomicFileLockedError { path, lock },
// AtomicFileLockConflictError { path, lock, entry: File.Type other than "File" }, AtomicFileChangedError { path },
// AtomicFileGoneError { path }: tagged Schema errors

interface UpdateExistingOptions extends UpdateOptions { readonly mayCreate?: false }
interface UpdateCreateOptions extends UpdateOptions { readonly mayCreate: true }

AtomicFile.update<E, R>(target: string, transform: (text: string) => Effect.Effect<string, E, R>,
  options?: UpdateExistingOptions):
  Effect.Effect<void, E | UpdateError, R | FileSystem.FileSystem | Path.Path>
AtomicFile.update<E, R>(target: string, transform: (text: Option.Option<string>) => Effect.Effect<string, E, R>,
  options: UpdateCreateOptions):
  Effect.Effect<void, E | UpdateError, R | FileSystem.FileSystem | Path.Path>

interface CreateOptions { readonly confineTo?: string; readonly mode?: number; readonly syncDirectory?: boolean }
type CreateStep = "confine" | "open" | "write" | "sync" | "chmod" | "link";
// AtomicFileCreateError { operation: CreateStep, replaced?: true, path, cause: PlatformError }, AtomicFileExistsError { path }

AtomicFile.create(target: string, content: string | Uint8Array, options?: CreateOptions):
  Effect.Effect<void, AtomicFileCreateError | AtomicFileExistsError, FileSystem.FileSystem | Path.Path>

interface ReadBytesOptions { readonly maxBytes: number; readonly confineTo?: string; readonly links?: "resolve" }
interface Bytes { readonly bytes: Uint8Array; readonly truncated: boolean; readonly size: number }
type BytesStep = "confine" | "stat" | "open" | "read";
// AtomicFileBytesError { operation: BytesStep, path, cause: PlatformError },
// AtomicFileNotRegularError { path, entry: File.Type other than "File" }

AtomicFile.readBytes(target: string, options: ReadBytesOptions):
  Effect.Effect<Bytes, AtomicFileBytesError | AtomicFileNotRegularError, FileSystem.FileSystem | Path.Path>

interface Prefix { readonly bytes: Uint8Array; readonly size: number }
AtomicFile.readPrefix(target: string, options: ReadBytesOptions):
  Effect.Effect<Prefix, AtomicFileBytesError | AtomicFileNotRegularError, FileSystem.FileSystem | Path.Path>

type LinkLeads = "inside" | "outside";
// Refused { ..., linkLeads?: LinkLeads } on checkConfined's and checkReadable's answer
AtomicFile.linkLeads(error: PlatformError.PlatformError): Option.Option<LinkLeads>
// get linkLeads(): Option<LinkLeads> on the six step errors that carry refusalReason

interface LockOwner { readonly pid: number; readonly host?: string; readonly isAlive: (pid: number) => boolean }
interface LockHolder { readonly pid: number; readonly host?: string; readonly at: number }
interface WithLockOptions {
  readonly confineTo?: string;
  readonly owner?: LockOwner; // unset: pid 0 recorded, nothing probed
  readonly staleAfter?: Duration.Input; // default 15 minutes
  readonly refreshEvery?: Duration.Input; // unset: the lock is never dated again; shorter than staleAfter
  readonly clockSkew?: Duration.Input; // default 60 seconds
  readonly timeout?: Duration.Input; // unset: no wait
  readonly retry?: Schedule.Schedule<unknown>; // default Schedule.spaced(25 millis), only with timeout
  readonly mode?: number;
}
type LockStep = "confine" | "create" | "inspect" | "takeover";
type WithLockError = AtomicFileLockBusyError | AtomicFileLockConflictError | AtomicFileLockError;
// AtomicFileLockBusyError { lock, holder?: LockHolder },
// AtomicFileLockError { operation: LockStep, lock, cause: PlatformError }

AtomicFile.withLock<A, E, R>(lock: string, effect: Effect.Effect<A, E, R>, options?: WithLockOptions):
  Effect.Effect<A, E | WithLockError, R | FileSystem.FileSystem | Path.Path>
```

## Rulings

- **`write` and `readText` name the step that failed** (#1508). They failed with a bare `PlatformError`, so a caller told a missing parent directory, a permission refusal and a lost rename race apart only by reason text (okfit, `okfit-submit` round 1). `write` now fails `AtomicFileWriteError` and `readText` `AtomicFileReadError`, each `{ operation, path, cause }`: `operation` names the step, `path` is the target as passed, `cause` the step's `PlatformError` unchanged (`Schema.instanceOf`, so `cause.reason._tag`, `module`, `method` and `description` still narrow). The write's steps are `confine` (the root's `realPath`, every run of the check and every refusal), `resolve` (`realPath`/`readLink` under `follow`), `stat` (the mode), `access`, `open`, `write`, `sync`, `chmod`, `rename` and `write-through`; the read's are `confine`, `read` and `decode`. So an unconfined missing parent is `open` + `NotFound` (confined, `confine` + `NotFound`), an unwritable target `access` + `PermissionDenied`, a refusal `confine` + `PermissionDenied` with `module: "AtomicFile"`, a temp or directory moved before the rename `rename`, and an absent file `read` + `NotFound` in every read mode. The error names the step, never a refusal's reason: that stays `checkConfined`'s and `checkReadable`'s data. This replaced the earlier ruling that every entry point keep plain `PlatformError` so adopters' `mapError` survived; the breaking change ships as a `0.x` minor. The kit's callers (`config-file`, `package-json`, `schemastore`, `templates`, `bundler`, `engine`) keep the `AtomicFileWriteError` or `AtomicFileReadError` itself as their own error's `cause` (breaking each: a `cause.reason` read becomes `cause.cause.reason`), so the step reaches their consumers; a parent directory they create first still fails with its bare `PlatformError`. `git` alone unwraps `error.cause`: its `GitCommandError` keeps no cause, only a text `detail`, which reads the `PlatformError`'s message as before. `checkConfined`, `checkReadable` and `makeParents` keep plain `PlatformError`.
- **`AtomicFile.update` has its own tagged errors** (`AtomicFileStepError`, `AtomicFileLockedError`, `AtomicFileLockConflictError`, `AtomicFileChangedError`, `AtomicFileGoneError`), because a held lock, a non-lock entry at the lock path, a file changed underneath and a file that is gone are outcomes a caller recovers from differently, and no other member's channel carries them. Its filesystem failures are wrapped, not bare (#1492), an `AtomicFileReadError` or `AtomicFileWriteError` from its read or write unwrapped to its `PlatformError` cause with the inner step kept as the optional `innerOperation` (#1508): a bare `PlatformError` from the lock, the read or the write looked the same, so `AtomicFileStepError` names the step in `operation` and keeps the `PlatformError` whole as a typed `cause` (`Schema.instanceOf(PlatformError.PlatformError)`, so `cause.reason._tag` still narrows). The transform's own error, a `PlatformError` included, is never wrapped: `inStep` maps only the package's own steps.
- **`AtomicFile.write` does not create parent directories.** An absent parent fails `NotFound`, confined or not. The only directory creation in the package is the opt-in, always-confined `AtomicFile.makeParents` (#1456): an adopter that wrote inside a root and ran its own `mkdir -p` created directories outside the root through a linked parent before the confined write refused. It creates one level at a time with a non-recursive `makeDirectory`, `lstat`s and `realPath`s each level after creating it, and refuses with `checkConfined`'s descriptions (`method: "makeParents"`), so a link swapped in mid-way is refused before anything deeper is created. The root must exist. There is no unconfined form and no flag on `write`: weighed again for #1508 and refused, since unconfined a flag is the `mkdir -p` this package does not own (it follows a linked parent, the #1456 hazard), confined it is `makeParents` then `write`, two calls a caller already composes, and the typed error already tells a missing parent apart. Without `mkdirat`, a parent swapped for a link between the check above a level and that level's `makeDirectory` still creates one empty directory at the link's destination.
- **A failure never falls back to a non-atomic write.** A directory without write permission fails loudly.
- **`links` defaults to `"follow"`.** Keeping a link is right for a dotfile a user links in on purpose. `"replace"` is opt-in, and any other value is a defect, because it is a wiring mistake, not input.
- **`links` governs only the last path component.** Symlinked parent directories are traversed in both modes. A check before the write is `AtomicFile.checkConfined`, with `confineTo`'s exact rule; closing the window between that check and the write is `confineTo`'s job.
- **`confineTo` refuses, never follows.** A refusal is `AtomicFileWriteError { operation: "confine" }` whose `cause` is a `SystemError` tagged `PermissionDenied` with `module: "AtomicFile"` and `method: "write"`, told apart from the filesystem's own by `module`; it has no error class of its own.
- **A refusal is asked for, not matched** (#1544). `AtomicFile.isConfinementRefusal(error: PlatformError): boolean` is that test (`PermissionDenied` with `module: "AtomicFile"`), and each step error answers it for its own `cause` through an `isConfinementRefusal` getter, and `refusalReason` beside each says which rule as an `Option<AtomicFile.ConfinementReason>` (the check's reasons plus `opened-outside` and `changed`, which only a running call meets), carried as data in the refusal's own `cause`: `AtomicFileWriteError`, `AtomicFileReadError`, `AtomicFileCreateError`, `AtomicFileBytesError`, `AtomicFileLockError` and `AtomicFileStepError`. The rule reads the cause and never the step, for two reasons. `operation: "confine"` is wider than a refusal, since it also names a failed call inside the check (the `realPath` of an absent root is `"confine"` with `NotFound`), so a caller matching the string by hand was wrong for those. And `update` reports a refused lock path as `operation: "lock"`, with no `"confine"` anywhere on it. The function form exists because `makeParents` fails a bare `PlatformError`, and a caller that unwraps a step error to its `cause` to keep a published `PlatformError` channel still needs the answer. A distinct error tag was refused: it would break every `catchTag` on the step errors and split one failure channel in two for a question a boolean answers. A link at a `create` target or a lock path is not a refusal: those stay `AtomicFileExistsError` and `AtomicFileLockConflictError`. `refuse` is the only constructor of the error the predicate recognises; the decode failure shares the module but is `InvalidData`. `links: "follow"` with `confineTo` is a defect.
- **A refusal says where its link leads** (okfit A28, #1753). `refusalReason` named the rule, and okfit's users need a different distinction: a link that stays inside the root (`symlinked`, which a user fixes by pointing at the real file) or one that leaves it (`symlink-escape`). Across okfit's suites the kit answered `linked-target` for both, so okfit asked again after every refusal with its own `classifyLink`. `linkLeads: Option<"inside" | "outside">` is carried in the refusal's `cause` beside `refusal` (`{ refusal, linkLeads? }`). `refuse` puts it there and `linkLeadsOf` reads it, through the same six getters and the function `AtomicFile.linkLeads`. It is also an optional field of the `Refused` answer. The verdict is the target's whole real path against the root's real path, strictly inside, with every link followed. A link at the target or a linked directory is judged by where the file really is, never by where the first refusing entry leads, because a directory link inside the root can hold a link out. A target that does not resolve is judged by `landing`. A dangling link anywhere on the way is `"outside"`, whatever its text says, as okfit judges it: nothing proves where a later write through it lands. Per reason: `linked-target`, `linked-directory` and `resolved-elsewhere` always carry it. `resolves-outside` carries `"outside"` only when the target as passed is inside the root, because only a link can take such a target out (a `..` escape or a sibling path carries none). `changed` carries what stands at the path now, from the read's own second resolve: none when that resolve equals the target's lexical place under the real root, otherwise inside or outside. `opened-outside` is always `"outside"`. `outside` never carries it. **The cost** is on the refusal path only. The checks derive it from the `resolved`, `wouldResolve` and `danglingLink` they already compute, with no added call. A running operation's `planConfined` check resolves nothing, so for the three linked reasons `refusing` makes one `realPath` of the target after the verdict, and runs `landing` only when that fails. This cannot come from already-resolved data: the check `lstat`s and never resolves the link. It is never made inside the check the write repeats, and the success path makes no extra call (`AtomicFile.callOrder.test.ts` still pins it). `resolves-outside`, `changed` and `opened-outside` reuse what they resolved and cost nothing. A field on `AtomicFileReadError` was refused for the same reason as #1544's: the answer lives in the cause, so one channel serves every step error and `makeParents`' bare `PlatformError`.
- **`checkConfined` is the write's own check, answered as data** (#1456). The write and `checkConfined` both run one `planConfined`, whose check returns a refusal as data (`reason`, `description`, `path`) and a filesystem failure as the error; the write turns a refusal into its `PermissionDenied` `PlatformError` with the same `description`. So a refusal one reports, the other enforces, and the `AtomicFile.checkConfined` tests run every refusal through both. A filesystem failure (an absent root or directory, `NotFound`) stays in the error channel on both. The answer is a snapshot; the write re-checks. It lives here, not in `@effected/walker`, so the rule has one implementation and this package takes no edge to it.
- **`readText` keeps the byte order mark, so a round trip needs no bookkeeping.** Core `FileSystem.readFileString` is the default `FileSystem.make` member, `new TextDecoder(encoding).decode(bytes)`, which strips a leading `EF BB BF` and substitutes `U+FFFD` for invalid bytes; the node platform and `@effected/memfs` both inherit it (probed 2026-11-28: both read `EF BB BF 61` as `"a"` and `61 FF 62` as `"a\uFFFDb"`). So a read, edit and `AtomicFile.write` loses the mark unless the reader sniffs the bytes itself, as okfit hand-rolled. `readText` decodes with `ignoreBOM: true`, keeping the mark in `text` as a leading `U+FEFF`, which is also what an editor buffer holds, so offsets computed over it match an LSP's; `AtomicFile.write` encodes `U+FEFF` as `EF BB BF`, so the write needs no option. `bom` saves the caller a second sniff; a parser that must not see the mark takes the kit parsers' `bom: "skip"` or `text.slice(1)`. Decoding is `fatal`: invalid UTF-8 fails `InvalidData` (`module: "AtomicFile"`, `method: "readText"`) rather than reading `U+FFFD` that a rewrite would write over the original bytes. A UTF-16 BOM (`FF FE`, `FE FF`) is invalid UTF-8 and fails the same way; UTF-16 is out of scope. Unconfined, the read follows links. `{ confineTo }` runs `planConfined` with a link at the target refused (a read has no link to replace), fails a refusal as `PermissionDenied` with `module: "AtomicFile"`, `method: "readText"` and `checkConfined`'s description, reads the planned real path, and runs the same check again after the read, so content read through a link swapped in between the two is refused rather than returned. The re-check is the whole guard for that window (a read leaks, it does not write, so one check after is enough); the swap tests fail without it. This is what okfit's confined reads adopt. Its consumers: `ManagedSection` reads through it (unconfined), so a file that is not valid UTF-8 now fails its read rather than being rewritten.
- **`readFileStringOption` reads a file that may not exist.** It is core `FileSystem.readFileString` unchanged (a leading BOM dropped, invalid bytes as `U+FFFD`; read with `readText` when the text will be written back), with only a `PlatformError` whose reason is `NotFound` mapped to `Option.none()`. Every other failure, `PermissionDenied` or reading a directory included, fails unchanged, so an unreadable file never reads as absent; a dangling link reads as absent, as `readFileString` reports it. Its one span, `effected.files.AtomicFile.readFileStringOption`, is at `Debug` with no attributes (a config loader may call it on every run), so it is recorded at core's default level, `All`, and unsampled once an application sets `Tracer.MinimumTraceLevel` to `Info` or above.
- **Every answer carries `root`; a refusal also carries `resolved`, and `checkReadable` answers the read's check** (#1472). `root` is the root's real path, on `Confined`, `Refused` and `Absent` alike (on `Confined` since #1479 round 2, so a caller makes `path` root-relative without its own `realPath`), so a caller compares `target` or `resolved` against it without its own `realPath`. `target` for `linked-directory` is the first linked directory's real path only: entries below it can be links too (`root/d1` → `root/X` inside, `root/X/sub` → outside), so appending the remainder lexically misjudges; `resolved`, one `realPath` of the whole target made after the verdict, is where the file really is. `checkReadable` gives `readText`'s refusals a data-level reason without adding one to `AtomicFileReadError` (no reason field, no marker on the `SystemError`): unset `links` it is `checkConfined`'s answer, under `"resolve"` it shares `planResolved` with the read and refuses as `"resolves-outside"`. The read's after-the-read re-resolve (`resolvedAgain`) stays outside it: that race exists only between the read's own two resolves.
- **`missingParents` judges a target whose directory does not exist** (#1758 A33). `checkConfined` failed `NotFound` for one, so a caller checking a destination before making it walked up to an existing ancestor itself. `checkReadable` under `links: "resolve"` already placed such a target, but by real paths, so it accepts the links a write refuses; `landing` follows links and is no help either. With `missingParents: true` the check's own walk stops at the first missing directory, since nothing below it can be a link, and the nearest existing one must `realPath` to itself. The answer is the ordinary `Confined` with `wouldResolve`. It is an option because the default answers what the write does, and the write still fails there. The write's repeated check never takes it.
- **A read says when a `NotFound` is a link to nothing** (#1758 R1). `danglingLink` is an optional field of `AtomicFileReadError` and `AtomicFileBytesError`: the first dangling link the `landing` walk followed, as on `Absent`. It is a field and not part of the `cause`, because the `cause` is the filesystem's own error, unchanged. The step and the `NotFound` stay as they were; making it a refusal would have changed what an existing caller's `NotFound` branch meets. A refusal whose walk met one carries it in its own `cause` beside `linkLeads`, and the field reads it from there. It adds no call.
- **An absent target is placed by the check itself** (#1479). `wouldResolve` is where a target that does not resolve would land: the nearest existing ancestor's real path joined with the missing tail, a dangling link on the way followed by its link text (`readLink` against the real ancestor, then the walk again; a cycle fails `ELOOP`, and a dangling link met a second time ends the walk with its `NotFound`). One internal `landing` walk serves both checks; the write's repeated check never runs it. On `Refused` it is present whenever `resolved` is absent and the walk succeeds; on `Confined` it equals `path` and only signals absence (under `links: "replace"` a link at the target is the entry being replaced, not absence). Under `links: "resolve"`, `checkReadable` answers `Absent` when the landing is inside the real root and refuses `resolves-outside` (with `target` = `wouldResolve`) when it leads out; `Absent` is outside `AtomicFile.Confinement`, so `checkConfined`'s union does not widen. `readText` keeps the invariant that a check's refusal is the read's: a plain missing in-root target still fails `NotFound`, but a dangling link out of the root or a missing file under a directory that links out fails `PermissionDenied`. A dangling link pointing inside reads as `Absent`, and `danglingLink` tells it from a plain missing file: present whenever the walk followed a dangling link, at the target or at any directory above it, wherever it points, naming the first such link's own entry (its nearest resolving ancestor's real path joined with its name, so under the root's real path for a link inside the root), never its text; a chain names its first link only, and a directory link that resolves (`R/indir -> R/real`, then `R/indir/missing.md`) is never named. It rides on every answer `landing` places (`Absent`, and any `Refused` whose `wouldResolve` came from the walk, `resolves-outside` included), so a caller that treats any dangling link as an escape needs no second `checkConfined` call (okfit). This replaced okfit's hand-rolled `relativeWithin`.
- **The kit's writers forward `links` and `confineTo`, and follow by default.** `PackageJsonFile`, `ConfigFile`, `ManagedSection` and `SchemaFile` each accept `links` and `confineTo` and pass them to `AtomicFile.write`; unset, they follow and are not confined. The three that `mkdir -p` the parent (`PackageJsonFile`, `ConfigFile`'s `save`/`update`, `SchemaFile`) call `AtomicFile.makeParents` instead under `confineTo`, mapping its failure into the same write error as their unconfined `mkdir -p`. The `effected schema build` runner still calls it with two arguments.

## Locked read-modify-write

`AtomicFile.update(target, transform, options?)` is the read, transform and `AtomicFile.write` that okfit hand-rolled, with the lost-update race closed between cooperating writers. Two plain read-transform-write runs that overlap both read the same bytes, and the second rename discards the first writer's edit.

- **The lock is an exclusive-create sibling.** `writeFile` of `<target>.lock` (or `lock.path`) with flag `wx` succeeds for exactly one writer. Only `AlreadyExists` is retried, every 25 milliseconds by default (`lock.retry`), bounded to five seconds by `Schedule.upTo` (`lock.timeout`), and the wait reads `Clock`, so tests drive it with `TestClock`. A lock still held fails `AtomicFileLockedError { path, lock }` before anything is read. Under `confineTo` the lock path is checked before each attempt to create it and again before its removal, by the helper `withLock` uses. The lock carries no token, so only that check tells it from another holder's once a directory above it is a link. A refused removal is ignored and leaves the lock where its directory went; `update` never breaks a lock, so a person removes it.
- **Only a regular file is a held lock** (#1492). After each `AlreadyExists` the lock path is `lstat`ed: a regular file is retried, nothing (released in between) is retried, and any other entry (a directory, a symbolic link, dangling or not, a FIFO, a socket, a device) fails `AtomicFileLockConflictError { entry }` at once instead of waiting out the timeout as `AtomicFileLockedError`. Under `confineTo`, the check's `linked-target` refusal of the lock path maps to the same `entry: "SymbolicLink"`, so the answer does not depend on confinement; its other refusals stay `AtomicFileStepError { operation: "lock" }` with the `PermissionDenied` cause.
- **The lock is released on every exit.** A finalizer removes it on success, on any failure (the transform's own included) and on interruption, and the wait is interruptible. A lock this update did not create is never removed. It is not reentrant: a transform that updates the same file waits on its own lock and fails `AtomicFileLockedError`.
- **No stale-lock breaking.** The lock records no holder (an empty file: no pid, host or time), so a process that died holding it leaves a file no later update can tell from a live holder's, and every later update waits out its timeout and fails `AtomicFileLockedError` naming it until someone removes it. Breaking a lock by age or pid would let two writers in at once, the race the lock exists to close; the caller decides, with `lock` in hand.
- **The read and write are the existing entry points.** The text is read as `readText` reads it (BOM kept as `U+FEFF`) and written through `write` with its temp, rename, link and confinement rules. The transform's result is always written, even when it equals the text read.
- **A writer that skips the lock is detected, not excluded.** Immediately before the rename, after the temp is written and synced, the target's bytes are read again and compared with what the transform was given. Different bytes, or a file created where none was read, fail `AtomicFileChangedError`; a file removed since the read fails `AtomicFileGoneError`. The temp is removed and nothing is written. This narrows the window to the calls between that read and the rename; core `FileSystem` has no compare-and-swap, so it cannot close it.
- **`mayCreate` is opt-in.** Unset or `false`, an absent target fails `AtomicFileGoneError` before the transform runs, so a file a user deleted is never recreated from nothing, and the transform takes a `string`. `mayCreate: true` hands it an `Option<string>` (one overload per form) and creates the file, its parent required to exist as for `write`.
- **The default lock name is lexical.** It is built from the target as passed, not its real path, so two writers reaching one file through a link and its destination take different locks unless both name the same `lock.path`. Unlike the temp name it carries the basename, so a basename within five bytes of the name limit fails the lock's `writeFile`.

The `FileSystem` call order is in its TSDoc and pinned in `__test__/AtomicFile.callOrder.test.ts`; behaviour, faults and races are in `__test__/AtomicFile.update.test.ts`.

## Exclusive create

`AtomicFile.create(target, content, options?)` (#1560) creates a file only if nothing is there. The content is written and synced to a `.effected-<random>.tmp` sibling, and a hard link publishes it under the target's name; the temp is then removed, on every exit.

- **The exclusive step is `link`, not an `O_EXCL` open of the target.** `link(2)` fails when the new name exists and never follows a link there, so of any number of creators one wins, and the file appears whole. An `O_EXCL` open followed by a write shows other processes an empty file first and leaves one after a crash, which is what made okfit's lock reader tolerate a file "this run created but could not fill".
- **An existing entry is `AtomicFileExistsError { path }`**, whatever it is: a file, a directory, a symbolic link, dangling or not. Under `confineTo`, the check's `linked-target` refusal maps to the same error, so the answer does not depend on confinement.
- **Every other failure is `AtomicFileCreateError`** with its own step set (`confine`, `open`, `write`, `sync`, `chmod`, `link`). It is not `AtomicFileWriteError` with a new step, because widening `AtomicFile.WriteStep` would break a consumer's exhaustive match.
- **`mode` is given to `open` and set again with `chmod`**, since `open`'s mode is subject to umask. The `chmod` runs only when `mode` is set.
- **There is no fallback.** A filesystem without hard links fails `operation: "link"`, by the package's rule that a failure never falls back to a non-atomic write.

## Lock file with stale takeover

`AtomicFile.withLock(lock, effect, options?)` (#1560) runs an effect while holding a lock file and replaces okfit's `withCheckoutLock`. It is separate from `update`'s lock, which stays an empty file that is never broken.

**Under `confineTo` the lock path is checked again, not once.** The check runs on every pass of the wait and before each refresh, rename, link and remove, on the plan made at the start. A directory above the lock that became a link since is refused: `AtomicFileLockError` with `operation: "confine"` while the lock is being taken. A refused refresh or release is ignored, so the effect's result stands and the lock file stays where its directory went, until it is stale. A swap between a check and the operation it guards stays open, as everywhere in this package.

- **The lock records its holder.** It is created with `create` and holds `{ pid, host?, at, token }` as JSON: the process id and host from `options.owner`, the time from `Clock.currentTimeMillis`, and a random token. Because `create` is atomic, a reader never sees it half written.
- **A lock is stale** when it is older than `staleAfter` (15 minutes), dated further ahead than `clockSkew` (60 seconds), or its holder is known to be gone. The age is counted from the record's `at`.
- **Any lock record is judged by its content, with or without a token** (#1582). A record is a JSON object with a numeric `pid`, a finite numeric `at` and, when present, a string `host`. This package's own carries a string `token`; a record without one, as another tool or an older hand-rolled lock writes it, counts when its `pid` is a positive safe integer. Such a record is aged from `at`, its pid is probed under the same host rule, and it is reported as the busy error's `holder`. Every other file (empty, not JSON, truncated at the 4096-byte read, or a record without a token whose `pid` is `0`, negative, fractional or unsafe) is judged by its modification time under the first two rules, is never probed and reports no holder. The stricter `pid` rule applies only without a token: this package's own record may hold `0`, which means taken without an `owner`, and a foreign `{ pid: 0, at }` names no process and gives no reason to trust its `at`.
- **Age wins over a running holder.** A holder still running after `staleAfter` loses the lock and is not told. A caller sets `refreshEvery`, or sets `staleAfter` above the longest the work can take, or to `Duration.infinity` to rely on the probe alone. This matches okfit's rule.
- **`refreshEvery` dates the lock again while the effect runs** (#1806). It is unset by default, and a value that is not between zero and `staleAfter` is a defect.
  - **It writes through the handle it read the token from.** The lock is opened `r+`, and only a file that carries this call's token is written. A lock taken over in between is the file the taker renamed away, so the new holder's lock is never touched. A write by path, or a temp and a rename, could replace it.
  - **The record is overwritten in one write that never shortens the file**, spaces filling the rest, so a reader never finds the lock empty. A taker that judged the old bytes stale compares bytes under its guard and stops.
  - **The refresh ends before the release.** Its fiber sits in the lock's own scope, taken after the lock, so it is stopped and awaited first on every exit, and a refresh that has started is not interrupted.
  - **A failed refresh is ignored** and the next is made as usual. Lost ownership stays untold, as without the option.
- **The process facts are an option, not a service.** The package reads no `process`. `owner` is `{ pid, host?, isAlive }`, structurally the `RunOnce.ProcessLivenessShape` that [`@effected/commands`](commands.md) already declares, so `NodeRunOnce.liveness` from `@effected/commands/node`, or the value of its `RunOnce.ProcessLiveness` service, is passed as is. Requiring that service in `R` would make `commands` a peer of this package and of every package that depends on it, and declaring a second tag here would re-declare a kit contract. Without `owner` the lock records process id `0` and nothing is probed.
- **A process id is probed only on its own host.** A lock recorded on another host is judged by age alone, as `RunOnce` does. A process id that is not a positive safe integer is never probed, and a probe that throws settles nothing.
- **Takeover lets one taker win.** Takers create a guard, `<lock>.takeover`, with `create`; a guard whose own holder is stale is removed and the pass retried. Under the guard the lock is read again and must hold the judged bytes. It is renamed to `<lock>.<token>.stale`, which the filesystem grants to one caller, and read back: if those are not the judged bytes, a new holder created its lock since the last look, so the file is linked back and the call fails busy. Then the stale file is removed and the lock created, exclusively again.
- **What stays open.** A third caller that creates the lock after a live one was renamed away and before it is linked back holds it alongside its rightful holder. The link back can also be refused under `confineTo`, or fail. The call then fails `AtomicFileLockError` (`"confine"` or `"takeover"`) and the lock's name is free, so another caller can take it while the captured holder runs, and that holder is not told. Core `FileSystem` has no compare-and-swap. okfit's guard had the same window; the single guard name and a guard that records its holder are the improvements.
- **A captured record that could not be put back is never deleted.** The claimed file is removed only when its bytes are the ones judged stale, or once the link back was made. In every other case `<lock>.<token>.stale` stays, and nothing removes it. The link back keeps its confinement check: its two names share a parent, so it could only undo this call's own rename, but in a directory that has left the root that is still a change outside it.
- **Release checks the token.** The finalizer removes the lock only when it still carries this call's token, so a lock taken over in the meantime is left to its new holder. A record with no token is never this call's own: the token compared is always a string, so an absent one cannot match. Takeover never compares tokens: it compares the judged bytes, so a record without a token is guarded exactly as one with. A failed release is ignored.
- **No wait by default.** A held lock fails `AtomicFileLockBusyError { lock, holder? }` at once; `timeout` bounds a retry (`retry`, every 25 milliseconds) with `Schedule.upTo`. The look comes before the create, so a held lock costs an `lstat` and a bounded `open` and writes no temp.
- **The lock has its own scope.** It is held in a `Scope` made for it, so an effect that requires `Scope` keeps its caller's. Each attempt to take the lock is uninterruptible and the wait between attempts is not.
- **Only a regular file is a lock.** Any other entry at the lock path fails `AtomicFileLockConflictError`, reused from `update` with `path` the lock as passed and `lock` the entry found. Filesystem failures are `AtomicFileLockError { operation, lock, cause }`.
- **It is advisory and host-local.** It excludes only callers that take it, it is not reentrant, and it assumes hard links and atomic renames.

## Bounded read of a regular file

`AtomicFile.readBytes(target, { maxBytes, confineTo?, links? })` (#1560) is the read for a path that untrusted input names, which okfit wrote twice.

- **Over the cap is an answer.** The read asks for one byte past `maxBytes` and answers `{ bytes, truncated, size }`. okfit's readers treat an oversized file as unreadable, which is `truncated === true`; a scanner that needs only a prefix uses the bytes. An error would serve the first caller and fail the second.
- **Only a regular file is opened.** The entry is examined with `stat`, or `lstat` when confined without `links`, and anything but a `File` fails `AtomicFileNotRegularError { path, entry }` unopened, so a FIFO cannot block the read. The open handle is then asked the same question before a byte is read.
- **The window that stays open** is a FIFO swapped in between the check and the `open`: core `FileSystem.open` has no non-blocking flag.
- **Confinement is `readText`'s code.** `planConfined` runs before and after the read, or `planResolved` and a re-resolve under `links: "resolve"`. Confined without `links`, the `open` passes `noFollow`. Windows has no such flag and Effect's Node file system answers `BadArgument` there, so the read opens plainly and asks `lstat` for the name again. `withLock`'s read of a lock file takes the same path.
- **Its error has its own step set** (`confine`, `stat`, `open`, `read`), so `AtomicFile.ReadStep` does not widen. An absent target is `stat` with `NotFound`.
- **Bytes are not decoded.** A caller that wants lenient text decodes them itself.
- **`readPrefix` is `readBytes` with a different end** (okfit A29). okfit's `context --index-text` returns at most 2,000,000 bytes and must report the file's real size, so its core grew `readConfinedPrefix` answering `{ bytes, size }`. `AtomicFile.readPrefix(target, options)` takes `readBytes`' options and runs its body, `readBounded`, with the same confinement, the same regular-file examination, the same `AtomicFileBytesError` steps and the same refusals (`method: "readPrefix"`). Only `readCapped`'s last step differs: `fill` reads `Math.min(size, maxBytes)` bytes into one buffer of that length with the handle's `read`, `READ_CHUNK` (64 KiB) at a time, where `drain` asks one byte past the cap. So nothing past the cap is ever asked for or held, and `bytes.length < size` stands in for `truncated`, against the size reported at open and not the file's content now. **`size` is the open handle's `stat` before the first read, and the read never goes past it.** A file that grows during the read is answered at the size it had, and the bytes it gained are not read. One that shrinks answers fewer bytes than `size`. A regular file that reports size 0 while holding content (a Linux `/proc` file) reads as empty, and `readBytes` is the read for those. It reuses `AtomicFile.ReadBytesOptions` and both error classes rather than adding twins, so its only new type is the answer.

## The open file's true path

`OpenFile.descriptor(file): Option<number>` and `OpenFile.truePath(file): Effect<Option<string>, never, FileSystem>` (`src/OpenFile.ts`) replaced okfit's `Reflect.get(file, "fd")` probe, and every confined call that opens a file uses the same internals (`src/internal/openFile.ts`) to refuse one the platform says is outside the root.

- **The gap it closes.** A directory above the target is a link for the `open`, a real directory for every check of the path, and the same link again when the file at the path is looked up. [The comparison by inode](#the-opened-file-and-the-one-at-its-path) then finds the file it opened, and only its true path says otherwise.
- **Linux only, and the docs say so on each member.** `truePath` is `readLink("/proc/self/fd/<fd>")`. macOS, Windows and a Linux container without `/proc` answer nothing, and the call proceeds as if unasked. There is no platform test: the failed `readLink` is the test, so a memory volume can play Linux by answering that path.
- **Where the descriptor comes from.** Core's `FileSystem.File` declares none. The node adapter's file, and memfs's, carry a public `fd` field, read here by a property check and validated as a non-negative integer. `integration/opened-file.int.test.ts` fails if the adapter stops carrying it, which would otherwise turn the check off in silence.
- **The rule is "under the real root", not "equal to the planned path".** The kernel names a file another writer replaced since the `open` as `<path> (deleted)`, which is still inside. Whether it is still the file at the path is the comparison by inode's question. An answer that is no absolute path is refused.
- **A confined `readText` reads through `open`.** It used `readFile`, which leaves no open file to ask. Unconfined it is still `readFile(target)`.
- **The write asks before it writes.** The temp is refused while empty, so no content leaves the root on Linux.
- **Declined: an `O_NOFOLLOW` walk, or a write through `/proc/self/fd/<dirfd>/<name>`.** Node has no `openat`, so either works on Linux alone, where the check above already closes the read. For the write it would close the last window, a swap between the final check and the `rename`. That swap moves nothing unless the temp's random name exists at the link's destination, so only somebody who moved the whole directory gets a rename there. A second write path through procfs was not worth that.
- **Known false refusal.** The comparison uses the kernel's spelling, so a root given in another case than on disk can be refused on a case-insensitive Linux mount.

## The choreography

Under `links: "replace"`, step 1 is a single `lstat(target)`: the final path is `target` itself, with no `realPath`, `readLink` or write-through. Step 2 takes the mode from that `lstat`, and a symbolic link contributes no mode and no `access` check, so the new file is a fresh file and the link's destination is never read, checked or written. The rename then replaces the link entry, live or dangling. `NotFound` means an absent target; any other `lstat` failure propagates. Everything from step 3 on is shared.

Under `links: "follow"`:

1. Resolve the final path. `realPath(target)` if it answers. On `NotFound`, try `readLink(target)`. Success means a link `realPath` cannot follow, so `writeFile(target, bytes)` writes straight through it and the call ends: the filesystem resolves the link, so the data lands in the right place and the link survives. Any `readLink` failure means the target is simply absent, so `target` is used as given. Other `realPath` failures propagate, so a chain too long to follow fails with the filesystem's error.
2. Read the existing mode with `stat(final)`, masked `0o7777`. `NotFound` means no mode. `mode` replaces it, for a new file too.
3. The temp is `.effected-<base36 random>.tmp` in the final path's directory. The name does not contain the target's basename, so a long name cannot overflow the name limit.
4. In a scope, open the temp with flag `wx` and the mode from step 2 if there is one, `chmod` it when `mode` was passed, write all the bytes, and sync. A string is encoded as UTF-8.
5. When a mode exists, `chmod` the temp, because the mode given to `open` is subject to umask.
6. Rename the temp over the final path.
7. Under `syncDirectory`, open the final path's directory for reading and sync it.
8. Once `open` has succeeded, any failure or interruption in steps 4 to 6 removes the temp and keeps the original cause. A failed `open` removes nothing, so a name collision fails `AlreadyExists` and leaves the other writer's file alone. The open and the arming of this cleanup are one uninterruptible step, so an interrupt cannot leak the temp between them.

## A chosen mode

`{ mode: 0o600 }` sets the written file's permission bits, whether the file is new or exists already. It exists for a file that holds a secret, so no byte may ever be in a file with looser bits than asked for. A value that is not an integer from `0` to `0o7777` is a defect, by the same check as `create`'s.

- **The bits are set before the first byte.** The temp's `open` takes them, and a `chmod` follows while the temp is empty. Under `confineTo` it comes straight after the checks of the opened temp. If it fails, no content is written and the temp is removed.
- **They are set again after the sync.** A write by an unprivileged process clears setuid and setgid, so one `chmod` before the write would lose those bits.
- **The write-through keeps the rule.** A link `realPath` cannot follow may lead to a file that exists with looser bits, and neither `open`'s mode nor `writeFile`'s changes those. So with `mode` the file is opened, given the bits, emptied, written, and given them again, all under `operation: "write-through"`. The bits come before the emptying, so a `chmod` that is refused there leaves the old content. The `open` is `r+`, and a second one with `w` where nothing exists: `r+` neither empties the file nor appends, and Windows refuses to truncate a file that was opened to append. The file must therefore be readable too. A process that already had that file open can still read the new content. `links: "replace"` has no such path.
- **The `access` check does not change.** A target the caller may not write is refused whatever `mode` says.

`AtomicFile.update` takes the same `mode` for the file it writes (#1806). It is checked before the lock is taken. The lock file is empty and gets the platform's default bits.

## Syncing the directory

`{ syncDirectory: true }` makes the rename itself survive a power loss (#1806). Core `FileSystem` has no call for it, but an `open` of the directory with `r` and the handle's `sync` do it on a POSIX host, so nothing here imports `node:fs`.

- **A failure is reported, not swallowed.** It comes after the rename, so the error is `operation: "sync"` with `replaced: true`: the target holds the new content and only its durability is unknown. A step of its own would widen `AtomicFile.WriteStep` and break an exhaustive match.
- **Windows** cannot sync a directory opened for reading, so the option fails there and is never skipped in silence. A caller that runs on both decides by platform.
- **The write-through of a link `realPath` cannot follow syncs nothing**, with the option or without it.
- **`create` has no rename**, so the directory is synced after the hard link and the removal of the temp, and that covers both. The error's field is `replaced` there too, so one name means "the target holds the new content" everywhere. A second `create` after such a failure finds the file and fails `AtomicFileExistsError`.
- **`update` passes it to its write.** The sync runs while the lock is held, and a failure is `AtomicFileStepError` at `"write"` with `innerOperation: "sync"` and `replaced: true`.
- **`AtomicDirectory.write` syncs the tree, then the parent of `root`.** Both renames are entries in that parent, so one sync after the second covers them. It runs before `.<name>.old` is removed, so a power loss that undoes the renames still finds a whole tree. Without the option nothing is synced, not even the files' content, so the parent alone would not be enough: a durable name could lead to empty files. Every staged file and directory is therefore synced before the first rename.
  - A failure in the tree is `write`, with `root` untouched. Windows fails here.
  - A failure of the parent is `promote` with `replaced: true`, and `.<name>.old` stays until the next call. It is not `cleanup`, which a caller may treat as success.

## The opened file and the one at its path

A confined call compares the file it opened with the entry at its path, by device and inode number (`replaced`, #1758 R2, #1753). okfit's own reader did this and the kit did not, so okfit kept the reader.

- **What it closes.** A directory that is a link for the length of the `open` alone. That was refused on Linux only, and is now refused on every platform.
- **Reads compare after the read, inside the second check.** That check ends with an `lstat` of the target, so its answer is the entry compared, and the default read gains no path call. Under `links: "resolve"` one `lstat` follows the second `realPath`. The handle is still open, so its inode number cannot have been given to another file. Comparing after a check and not straight after the `open` is what makes one swap not enough: the directory must be a link, a directory and a link again.
- **Writes compare the temp before any content goes in.** After the `open` the whole check runs once more and then the temp's own path is `lstat`ed. A directory that stays a link is refused by the check, with its own reason, before the content is written; it used to receive the content and lose it at the cleanup.
- **"Cannot tell" is refused.** No inode number on either side, or `0`, is not a match. The refusal is `changed` with a description that says the files cannot be compared. So confined calls do not work at all on such a file system, which is loud, where answering would be a check that is off in silence. Node reports both numbers; libuv 1.51, which Node 24.11 carries, gives `stat` and `fstat` the same device number on Windows, where 1.49 and 1.50 did not.
- **The reason is `changed`, not a new one.** A new member of `AtomicFile.ConfinementReason` breaks an exhaustive match. okfit files both under its own `changed` too.
- **A read tries once more when its file was replaced.** An atomic save, `AtomicFile.write` included, during a confined read is honest concurrency, so the read runs whole again from the first check (`twiceIfReplaced`) and answers the new content. The first handle is closed, none of its bytes are answered, and `maxBytes` counts afresh. A second mismatch is refused as `changed`, so a file that keeps changing is refused after two attempts. A file that is gone by the second attempt fails `NotFound`. An edit in place keeps the inode and passes at once, and a hard link is the same file.
- **What counts as a replace.** The entry at the path is another file, or there is none, and no link stands there. Under `links: "resolve"` that needs the second `realPath` to answer the same path, or `NotFound`, which is what a removal looks like there. A target that resolves to another path is refused at once, inside the root or not: a link on the way moved, which is what confinement watches for, even though a release switched by a link looks the same. A missing inode number is refused at once, because every attempt would end the same. `opened-outside` and the check's own refusals are final, and a write never tries again.
- **The price of the second attempt.** Off Linux it meets the open race once more, so a racer gets two chances per call instead of one. It gains no other way in, because the second attempt makes every check of the first.
- **What stays open** off Linux is the race above, which needs three swaps in step with the call. Unconfined reads and `withLock`'s own reads of the lock file compare nothing.

## Confined writes

`{ confineTo: root }` (#1452) lets a tool that writes inside a root rely on one guard instead of a check before the write. Planning:

1. Resolve `root` once with `realPath`. The root is trusted, so a root that is a link, or sits under one, is fine.
2. Resolve the target against the working directory. It must lie strictly below the root as given or below its real path, judged with `Path.relative`, so `..`, an absolute path outside and a sibling sharing the root's name prefix are all refused, and so is the root itself.
3. Rebuild the target under the root's real path. `lstat` every directory from the root down to the target's directory, and refuse a symbolic link. An absent directory fails `NotFound`, as everywhere in this package.
4. Require `realPath(directory)` to equal that rebuilt directory, which also catches a link above the root.
5. `lstat` the target. A link is refused unless `links: "replace"`, which replaces the link entry as it does unconfined.

The mode, the `access` check and the temp then follow the `"replace"` choreography (`lstat`, temp in the real directory). Steps 3 to 5 run again immediately before the temp's `open`, after it and before any content is written, before the `chmod` that restores an existing mode, and immediately before the `rename`. A refusal after the `open` removes the temp by the path it was created by. Its random name was created exclusively (`wx`), so that path reaches our temp or nothing.

What stays open: core `FileSystem` names everything by path and has no directory handle (`openat`/`renameat`), so each path call resolves its parents afresh. Two windows of a few system calls each remain:

- A parent swapped for a link between the pre-open check and the `open` makes the `open` create the temp at the link's destination, outside the root. The temp is then refused while still empty: by [its true path](#the-open-files-true-path) on Linux, and everywhere by the check that follows the `open` and [the comparison with its own path](#the-opened-file-and-the-one-at-its-path). The removal by the same path reaches it unless the link was swapped back. Off Linux, a link that is there for the `open`, gone for that check and back for the comparison passes, and the content goes outside.
- A link swapped in between the last check and the `rename` call still redirects the rename.

When a parent is moved aside after the `open`, the removal path leads through the new link and finds nothing, so a `.effected-*.tmp` remains in the moved directory, still inside the root. A hard link at the target is not a symbolic link and is replaced as usual.

The tests stage each swap from a fault: after the temp's `open` (a parent directory moved aside and replaced by a link, a link put at the target, a directory above the root replaced by a link), after the `chmod`, after the `access` check (caught by the pre-open check, no temp opened), and inside the temp's `open` before it runs (the temp lands outside and is removed).

## Limits

- The directory needs write permission. A read-only directory fails.
- A read-only target is refused: an existing target must pass `access` with `writable` before any temp is created, so a file the caller may not write fails `PermissionDenied` as a plain write would. The platform decides, never the mode bits, and root bypasses it as it does a plain write.
- A hard link to the target is broken: the name gets a new inode and the other names keep the old content.
- A rename creates a new inode, so ownership, ACLs and extended attributes are not kept.
- The directory is not synced without `syncDirectory`, so the rename itself may then not survive power loss.
- A killed process can leave a `.effected-*.tmp` behind. Nothing sweeps it.
- Under `"follow"`, a link `realPath` cannot follow (dangling, or with a symlink before `..` in its text where `realPath` applies that text lexically) is written through directly, without atomicity. Such a `realPath` answers `NotFound` for the second shape even when the destination exists, and that case has old content a crash can truncate. Node 26.15.0 on macOS does not: `realpath`, its sync, promise and native forms all follow `alias/../landing`, so there that link is written atomically.
- Windows can refuse the rename while a reader holds the file.

## Symlinked targets and untrusted checkouts

A tool that writes into a repository can be pointed outside it by a symlink committed to that repository. Under `"follow"`, a committed link to an existing outside file makes a mutating command overwrite that file, and a dangling one makes it create a file outside. The random `.effected-*.tmp` temp name, opened with `wx`, already closes the related attack of planting a link at a predictable temp name, so no consumer should go back to a fixed-name temp.

The severity is low. The attacker needs a committed symlink and someone running a mutating command in that checkout, where `pnpm install` would already run the checkout's own code. It matters most for agent-driven tools and long-running servers acting on a checkout nobody has reviewed: those pass `{ links: "replace" }`, and confine the path first when its parent directories are untrusted too.

Which option each kit writer uses:

| Writer | Package | Links |
| --- | --- | --- |
| `PackageJsonFile` writes | `package-json` | `links` option on `write`, `writeManifest` and `modify`; default follow |
| `ConfigFile` writes | `config-file` | `links` on `ConfigFileOptions`; default follow |
| `ManagedSection` writes | `templates` | `links` on `ManagedSection.Options`; default follow; reads via `AtomicFile.readText` |
| `SchemaFile` writes | `schemastore` | `links` on `SchemaFile.WriteOptions`; default follow |
| `effected schema build` output | `engine` | follow, no option |

Each forwarding writer is pinned on memfs in both modes.

`AtomicDirectory.write` never writes through a symlinked `root`. A link to a directory is renamed to `.<name>.old` and removed (removal does not follow it), so the tree it pointed to is left alone. A dangling link fails `promote`, because a directory cannot be renamed over a non-directory, and nothing is created where it points. Symlinked parent directories are traversed. Both shapes are pinned on memfs and were checked on a real disk.

## AtomicDirectory

`AtomicDirectory.write(root, files, options?)` replaces a directory with exactly a file set, staging in the sibling `.<name>.staging` and swapping it into place with two renames (live to `.<name>.old`, staging to live, then removing `.<name>.old`): the on-disk counterpart for consumers that cache whole trees (a type registry's per-package directory). It requires `FileSystem` and `Path` in `R` and adds no dependency. The siblings are load-bearing (elsewhere, a `rename` crosses filesystems and stops being atomic), as are clearing both leftovers first and creating staging even for an empty set. `root` is normalised and a basename of `.` or `..` is refused; every file path is validated before any IO. The old tree is removed only after it has left `root`, so no reader sees a half-deleted tree. The window between the two renames is documented: a reader sees absence, never a partial tree, and a crash there leaves both trees whole for the next call to clear. The fixed sibling names mean one writer per root. Failures are the tagged `AtomicDirectoryError` with `operation` `validate`, `clear`, `stage`, `write`, `promote` or `cleanup` (new tree live, old one not yet removed). Its `message` reads the cause through `CauseMessage.fromUnknown`, per [error standards](../conventions/error-standards.md).

## Layout

`src/index.ts` is three `export * as` lines over `src/AtomicDirectory.ts`, `src/AtomicFile.ts` and `src/OpenFile.ts`, each a module of plain functions, following the [module shape](../conventions/module-shape.md). `CauseMessage.fromUnknown` from [`@effected/telemetry`](telemetry.md) serves the directory error's and the `AtomicFile` step errors' messages. Each write and read step has a fault-injected case in `__test__/AtomicFile.errors.test.ts`.

`src/AtomicFile.ts` declares the functions with their TSDoc contracts and re-exports the error classes and types by name from `src/internal/atomicFile/parts/`, so `internal/` constructs a class that the namespace publishes:

| Part | Holds |
| --- | --- |
| `parts/confinement.ts` | the vocabulary of `confineTo`: the checks' options and answers, the refusal reasons; types only |
| `parts/write.ts`, `parts/create.ts`, `parts/update.ts` | the options, steps and errors of `write`, `create` and `update` |
| `parts/read.ts` | those of `readText`, `readBytes` and `readPrefix` |
| `parts/lock.ts` | those of `withLock`, and `AtomicFileLockConflictError`, which `update` raises too |

The bodies are in `src/internal/atomicFile/`, split by concern and imported one by one, with no barrel:

| Module | Holds |
| --- | --- |
| `write.ts`, `create.ts`, `update.ts` | the bodies of `write`, `create` and `update` |
| `readText.ts`, `checkConfined.ts` | the bodies and spans of `readText`, which `update` runs too, and `checkConfined` |
| `confinedLock.ts` | the check a confined lock path repeats, for `withLock` and `update` |
| `lock.ts` | `withLock`'s body: the lock record, staleness, takeover and refresh |
| `readBounded.ts` | the one body of `readBytes` and `readPrefix` |
| `cappedRead.ts` | reads of an open file up to a cap, and the open that takes only a regular file |
| `confinement.ts` | the confinement engine: planning, landing, reporting a refusal, creating missing parents |
| `openedFile.ts` | whether an opened file is the one that was checked, and a read's second attempt |
| `refusal.ts` | building a refusal's `PlatformError` and reading its cause back |
| `validate.ts`, `absent.ts`, `sameBytes.ts`, `withCause.ts` | option defects, `NotFound` as absence, byte equality, a step error's message |

In `src`, only `index.ts` imports `AtomicFile.ts`, and the import graph has no cycle, types included.
