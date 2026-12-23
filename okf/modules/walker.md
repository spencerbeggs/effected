---
type: Module
title: walker
description: Path traversal as a small, testable library -- upward ascent to a marker via an absorbing search, and downward glob-file expansion with a fail-typed error posture, sharing no state and no error contract between the two directions.
status: stable
x-okfit-kind: package
resource: ../../packages/walker
x-okfit-layer: L1
tags:
  - architecture
sources:
  - id: walker-package-json
    resource: ../../packages/walker/package.json
  - id: walker-claude-md
    resource: ../../packages/walker/CLAUDE.md
generated:
  by: "okfit/claude-code"
  at: 2026-12-23T19:55:39Z
x-okfit-integrity:
  generated:
    body: ffb8fdaad56312a3
---

# walker

## Scope and tier

`@effected/walker` is path traversal as a small, testable library, in two
directions. **Upward**: ascend a directory chain toward the filesystem
root and return the first candidate satisfying a predicate. **Downward**:
expand a compiled glob pattern under a directory and return the matching
files. A third module, `Expand.ts`, owns the compile-plus-expand recipe
over the downward walk.

The upward walk is the repository's **one absorbing traversal loop** —
[config-file](config-file.md), [xdg](xdg.md) and `@effected/workspaces`
all discover files through it.

**Boundary tier** — see [the library-tier glossary
entry](../glossary/library-tier.md). `peerDependencies` is `effect` and
`@effected/glob`; there are **no runtime dependencies**.[^walker-package-json]
`FileSystem` and `Path` arrive via the `R` channel from the consumer's
platform layer, so a win32-versus-POSIX choice is made exactly once, at
the consumer's edge. The `@effected/glob` edge is asymmetric across the
two modules: `descend` alone is type-and-property only — it imports
`GlobPattern` as a type and reads its metadata getters and `matches()` —
so a consumer importing only `descend` pulls no matching engine.
`compileAndExpand` value-imports glob's compiler, because owning the
compile step is the whole point of that module.

Walker defines no `Context.Service` of its own. Pattern-to-matcher stays
[glob](glob.md)'s job: walker is semantics-free about matching, reading
only the compiled pattern's metadata and calling `matches`. Downward
enumeration lives here because it had nowhere else to live — glob is a
pure matching engine with no walker, and "files matching a glob under a
directory" is the gap `descend` fills.

## Module layout

Two directions, one recipe and one path module: `Walker.ts` (upward), `Descend.ts`
(downward, over core `FileSystem`), `DescendSync.ts` (the same walk over a
caller-supplied synchronous port), `internal/descendMachine.ts` (the one
walk both drive), `Expand.ts` (the recipe) and `PosixPath.ts` (POSIX path
arithmetic with no working directory), plus two entrypoints: the
re-export-only `index.ts` and `node-sync.ts`, the
`@effected/walker/node-sync` subpath.[^walker-claude-md] `descend` and `compileAndExpand` are bare
functions, not statics on the `Walker` class, because they are different
algorithms with a different error posture and folding either in would
imply they share `Walker`'s `never`-channel contract. `Walker` itself is
a static class with a private constructor, not an `as const` object, so
its `static readonly` declarations keep their TSDoc in the built
declaration file. A start directory is always required everywhere in the
package — walker never reads `process.cwd()`, because a traversal
library that silently defaults to the process working directory cannot
be tested or reasoned about.

## firstMatch is the whole algorithm

"Find the first candidate satisfying an absorbing predicate" **is** the
whole algorithm; everything else is candidate generation. `firstMatch` is
the single primitive, and the two named operations layer over it:
`findRoot` is a one-line specialization (candidates are the directories
themselves, the predicate is a marker test), and `findUpward` first
**flattens** each directory's candidates into one directory-major list
before handing that to `firstMatch` — the flattening is the ordering
invariant, since every candidate in the nearest directory is exhausted
before the scan ascends, so a distant ancestor's marker can never beat a
nearer directory's. Per-probe absorption lives in exactly one place,
`firstMatch`, and the scan short-circuits — later candidates are never
probed, which matters because a marker predicate can be expensive (a
workspace-root test reads and parses a `package.json`).

## The ascend ceiling fails closed

A `stopAt` ceiling is compared in **resolved form on both sides** and
stays **inclusive**. Raw string equality was a fail-open bug: an
unnormalized ceiling matched nothing, so the ascent ran to the filesystem
root — the unbounded walk the option exists to prevent — with no error
to notice it by. Both sides go through `resolve`, because normalizing
only the ceiling would desynchronize it from an unnormalized chain
element. Normalization governs the comparison only — the returned chain
stays the lexical one derived from the start.

A relative ceiling is a **defect**, not a typed failure, and is never
resolved against `process.cwd()` — see
[the ascend ceiling fails closed](../decisions/ascend-ceiling-fails-closed.md)
for the full reasoning. Only the ceiling is constrained: a relative start
still ascends to the relative root, and absoluteness is judged by the
injected `Path`, so a win32 layer accepts `C:\repo`. A win32 `\repo` is
absolute to `isAbsolute` but names the root of whichever drive the process
is on, so it dies like a relative ceiling; a UNC `\\server\share` does not.

## A physical ceiling is ascendWithin

`stopAt` is lexical, so it never matches a symlink-resolved ceiling —
`Git.repoRoot`'s answer is one — from a start reached through a symlink
(every macOS tmpdir), and the ascent runs to the filesystem root.
`Walker.ascendWithin(start, ceiling, options?)` is the physical form: the
same lexical chain, stopped at the nearest ancestor whose `realPath`
equals the ceiling's, inclusive. A ceiling the chain already spells costs
no I/O, a failed ancestor probe is absorbed as "not the ceiling", a
relative ceiling dies, and `Option.none()` is exactly `ascend(start)`.
It is a separate static taking an `Option`, not a mode of `stopAt`, so
`ascend`'s `R` stays `Path` alone — see [the physical-ceiling
Decision](../decisions/physical-ceiling-is-a-separate-static.md).

## A marker stop is ascendToMarker

`Walker.ascendToMarker(start, markers, options?)` is the chain up to and
including the nearest directory holding any of the named entries (any
kind, so a worktree's `.git` file counts). It is a separate static for the
reason `ascendWithin` is: a marker probe needs `FileSystem`, and `ascend`'s
`R` stays `Path`. The probes stop at the hit, which is the point — the
consumer's `findRoot` over a full `ascend` statted `.git` to the root first.
A failed probe is absorbed. An empty marker list (an unbounded walk asked
for silently) and an empty marker name (every directory matches) are
defects, on the line `maxDepth` and a relative `stopAt` already draw.

`options.accept` judges each marker found, `(dir, marker) =>
Effect<boolean, E, R>`, or a plain `boolean` in `ascendToMarkerSync`
(#1774). Its rules:

- **A refused marker is as good as an absent one.** The directory's next
  marker is tried, then the next directory up. A directory is refused only
  when every marker it holds is, so a planted `.git` does not hide the
  caller's `.hg` beside it.
- **The chain stays contiguous.** A refused directory is still in it, since
  a refusal says only that the walk does not end there. All refused reads the
  same as none found, a chain to the root, so the last element never proves
  a marker was accepted.
- **The predicate's failure is not absorbed.** `E` and `R` flow into the
  walk's type, as `findUpwardWith`'s do, and both default to `never`, so a
  call without `accept` keeps its type. A failed *probe* is still absorbed.

It is an `Accept` request in the upward machine, which a driver with no
predicate answers `true`, so the rules are written once for both forms.

**A no-spawn, ownership-aware repository root is a composition, not an
export**: `Walker.findRoot` over `ascend`, with a predicate that compares
`FileSystem.stat(dir)`'s and `FileSystem.lstat(marker)`'s `uid` with the
caller's and refuses a link. `lstat` answers the link's own owner, `stat`
its target's. Walker ships no predicate because which owners to trust is
policy: git also honours `safe.directory`, and it stops with an error at a
repository it distrusts where this climbs past. The sync port's
`WalkerSyncStats` has no `uid`, so a sync predicate brings its own
`lstatSync`.

`Walker.findUpwardAll(dirs, candidatesFor)` answers every existing
candidate of the nearest directory with any, as `UpwardMatches { dir,
found }`, for a caller that must report an ambiguity rather than have
`findUpward` choose; it probes that whole directory and nothing above it.

## One upward machine, two drivers

The upward forms and `confineReal` share `internal/upwardMachine.ts`, a
generator yielding `Exists`, `RealPath` and `Present` requests over
caller-supplied path functions, the move the downward walk makes.
`internal/upwardDrivers.ts` answers through core `FileSystem` (`exists`,
`realPath`, `lstat`) or through the sync port (`stat` succeeding is
existence; `realPath` throwing `ENOENT` is not-found; `lstat` succeeding is
presence). Every rule lives in the machine, so `ascendSync`,
`ascendWithinSync`, `ascendToMarkerSync`, `findUpwardSync`,
`findUpwardAllSync` and `confineRealSync` cannot drift from their `Effect`
twins, and `__test__/WalkerSync.test.ts` and `ConfineReal.test.ts` run both
over one memfs volume. `ascend` itself is pure arithmetic and reaches the
machine's `ascendChain` without a driver. The sync forms are `*Sync`, the
walker precedent for IO-performing sync forms; the upward ones return the
Effect forms' own value types (`ReadonlyArray<string>`, `Option`) and throw
a defect. There is no `firstMatchSync`/`findRootSync`: with a synchronous
predicate those are `Array.find`. `WalkerSyncPath` grew from `{ join }` to
`{ sep, join, dirname, resolve, isAbsolute }`, mirroring core `Path`, so a
sync form judges absoluteness and compares ceilings as its twin does.

## A validating upward search is findUpwardSyncWith

`Walker.findUpwardSyncWith(dirs, accept, options?)` answers the nearest
directory in `dirs` whose `accept` returns `Option.some`, with that value,
as `UpwardAccepted { dir, value }`; the scan stops at the hit. `accept` does
the reading, so "the nearest valid `package.json`" is an accept that reads
and parses the candidate and answers `Option.none()` for a missing or
malformed one, and the search keeps climbing. Walker touches no filesystem in
this form, so it runs no machine: the stop rules come from the chain the
caller passes, which is `ascendSync`'s, `ascendWithinSync`'s or
`ascendToMarkerSync`'s. That is why it takes `dirs` and not a start and its
own stop options. `options.cache` is a caller-owned `{ get, set }` (a `Map`
satisfies it) memoizing each directory's answer, `Option.none()` included,
so a hot path such as Vitest's per-module package lookup reads each ancestor
once. The cache is never invalidated by walker, and a throwing `accept`
propagates with nothing cached for that directory: the callback's result is
the answer, so a throw is the caller's defect, not a rejection.

`Walker.findUpwardWith(dirs, accept, options?)` is its Effect twin:
`accept: (dir) => Effect<Option<A>, E, R>`, the same scan, the same
`UpwardAccepted` answer and the same `options.cache` contract (it reuses
`FindUpwardSyncWithOptions`). `accept`'s typed failure `E` is not absorbed:
it fails the search with nothing cached for that directory, so a caller who
wants a read failure to mean "not valid" recovers inside `accept`. Same
tests as the sync form, in `__test__/FindUpwardWith.test.ts`.

The sync port carries `readFile(path): string`, UTF-8 text
(`readFileSync(path, "utf8")`), so an accept function reads through the same
`WalkerSyncOps` the chain came from. It is text, not bytes, because that is
what `@effected/memfs`'s sync port answers. A memfs handle's `sync` port
satisfies the walker port unchanged, and `__test__/FindUpwardSyncWith.test.ts`
pins that at compile time. No walk reads a file.

## The downward walk (descend)

**One walk, two drivers.** The downward walk is one generator,
`internal/descendMachine.ts`, yielding filesystem requests (`Stat`,
`Lstat`, `RealPath`, `ReadDirectory`, and in record mode `ReadLink`); every rule lives in the machine, and
a driver only maps its platform's answers and failures. `descend` and
`descendEntries` answer the requests through core's `FileSystem`;
`descendSync` and `descendEntriesSync` answer them from a
`WalkerSyncFileSystem`, a `node:fs`-shaped port (`readDirectory`, `stat`,
`lstat`, `realPath`, an optional `readLink`; an error with `code: "ENOENT"` is the benign race),
plus a `WalkerSyncPath` (`join`), together the `WalkerSyncOps` a caller
spreads into the options. The sync forms are on the root entry, pure; the
Node binding is `@effected/walker/node-sync` (`nodeWalkerFileSystem`,
`nodeWalkerPath`, `nodeWalkerSyncOps`), the only module that imports
`node:`, with a reachability test pinning that `.` never reaches it (see
[a second published entrypoint is a measured
cost](../decisions/second-published-entrypoint.md)). A memfs handle
satisfies the sync port directly. The sync forms share the Effect forms'
result types (`DescendResult`, `DescendEntry`, `DescendEntriesResult`);
only the record-mode cause differs, `unknown` rather than `PlatformError`,
since the port has none. `__test__/DescendSync.test.ts` is a parity matrix:
sync against Effect over one memfs volume, with faults mirrored on the sync
port and fixtures reaching every driver mapping (a vanished directory, an
unresolvable and a denied link).

**Skipped links (record mode).** Under `onUnreadable: "record"` both
result types also carry `links: ReadonlyArray<SkippedLink>`, each
`{ path, target, kind }`: `path` spelled as `matches` spells it under the
same root, `target` the link's own text verbatim (`readLink`, never
resolved). `kind: "directory"` is a link resolving to a directory the
walk would have entered had it been a plain one and did not: always under
`followSymlinks: false`, and under `followSymlinks: true` only when it
closes a cycle on its branch. A link the walk enters is not reported, nor
one it would have skipped anyway (pruned by name, hidden under
`dot: false`, past the pattern's depth bound, under a pattern that never
descends). `kind: "dangling"` is any link in a directory the walk reads
that `stat` cannot resolve, whatever the pattern. `kind: "special"` is
any link in a directory the walk reads that resolves to neither a regular
file nor a directory (a device, a FIFO, a socket: `notes.md -> /dev/null`),
whatever the pattern, so record mode reports every link it neither enters
nor matches (#1437). It is one kind, not one per file type: the machine's
stat answer is `File | Directory | Other`. A caller that must name the file
type stats the link's own path under `cwd`, which follows it, never the raw
`target` text, which may be relative to the link's directory. Only entries of
directories the walk reads are seen, so nothing under a pruned directory or
a boundary, and nothing for a literal pattern, is reported. A link under
`followSymlinks` whose `realPath` fails stays an `unreadable` entry, not a
link. The machine asks a `ReadLink` request only in record mode, so the
other modes pay no extra syscall; a link whose target text cannot be read
is not reported. The sync port's `readLink` is optional, so an external
port written before it still type-checks, but a port without it reports no
links at all, dangling ones included, while matches and unreadable
directories are unchanged: a success that did nothing, which the TSDoc on
the member and on `links` states and a test pins. memfs's sync port and
`nodeWalkerFileSystem` carry it. `__test__/DescendLinks.test.ts` pins every
case through both drivers over the real memfs port, the special case over
a device, FIFO and socket seeded with `MemoryFileSystem.special` (no
faults), and the node-sync e2e links a real `/dev/null`.

**`descendEntries`** returns each match as `DescendEntry { path, info }`,
`info` being the `stat` the walk already read (links followed), so a
consumer that fingerprints files pays no extra syscall. The kit ships no
fingerprint: which fields to hash is the consumer's policy.

**`boundaries`** takes marker **file** names. A directory strictly below
`cwd` that holds one contributes nothing, neither matches nor descent;
`cwd` itself is never a boundary, and a directory merely named like a
marker does not count. The rule is positional: it applies between `cwd`
and the walk base and to a literal pattern too, so the answer never
depends on whether the pattern has magic. It is not `Walker.ascend`'s
`stopAt`, an inclusive upward ceiling; keep the two names apart.

**Per-root walking.** A magic pattern walks each of `@effected/glob`'s
`enumerationRoots`, one per brace alternative with its own prefix and
depth, so `packages/{a,b}/src/*.ts` reads only those two directories.
Braces count as magic here, though glob's `hasMagic` ignores them. The walk
is canonical inside: each canonical directory is read once and a file is
answered once, in the spelling of the earliest alternative it matches under,
so `{src,./src}/*.ts` reads `src` once and answers `src/index.ts`. A path is
answered in the spelling it matched under (`./src/*.ts` answers
`./src/a.ts`), because consumers re-filter the answer with a
spelling-sensitive `matches`; never canonicalize the output.

A worklist, not a recursion — it cannot overflow the stack — dequeued by
a head index rather than `Array.shift()`, which re-indexes the whole
array on every dequeue. What earns a filesystem read is decided by the
pattern's metadata:

- A literal pattern — no magic, no braces, not negated, and not one glob
  reports `matchesByBasename` — never walks at all: one stat decides. It
  stats, and answers, the row glob compiled, never the source: an escape is
  undone (`src/\x/f.js` is `src/x/f.js`) and at level 1 and up `<p>/..` is
  already popped (`f.js/x/..` answers `f.js`, as minimatch documents). A `.`,
  `..` or empty segment the row keeps (level 0) must follow a real
  directory, checked by `lstat`, because a joined stat path normalizes it
  lexically where the kernel fails ENOTDIR or ENOENT (#1283). Without
  `followSymlinks`, no directory such a path passes through may be a link
  either: `link/e/..` folds to `link` but reaches it through the link, and a
  walk that does not follow links answers nothing there (#1290). Under
  `followSymlinks` a `.` or empty segment after a link names the link's
  target and only needs it to be a directory (`link/./*.js` answers
  `link/./d.js`). A `..` after a link is refused even then, because the
  kernel resolves it from the target rather than lexically.
- A magic pattern's root spellings obey the same rule (#1290). At level 0
  `f.js/../*.js` keeps `f.js/../` as the spelling of the root `""`, and a
  spelling that does not resolve physically, past a file or through an
  unfollowed link, answers nothing. The walk used to answer
  `f.js/../a.js` there, a path a real filesystem fails ENOTDIR.
  `__test__/e2e/dot-segments.e2e.test.ts` holds both shapes against a
  brute-force filter over a real `node:fs` tree and over memfs (which fails
  these paths as node does since #1284).
- A pattern that cannot match below one level never descends, reading a
  single level instead.
- A pattern with no globstar reads no directory deeper than its segments
  can reach, so `packages/*/README.md` reads `packages` and each
  `packages/<name>` and nothing below them. Under `dot: false` the walk never
  enters a hidden directory unless a segment names one. Neither bound holds,
  and nor does the literal fast path, for a pattern glob reports
  `matchesByBasename`: `matchBase` is on and some brace alternative compiles
  to a single path portion, which matches by basename at any depth, so `*.js`
  and `x/../*.js` match `b/d/f/g.js` (#1261) and `**` matches `.a/f.js`. glob
  answers it from the compiled rows, the test matching itself applies, so it
  is exact however the source is spelled: `src/[ab]/*.ts` under `matchBase`
  keeps its depth bound and a tight `maxDepth`. `__test__/PatternBoundsSweep.test.ts`
  pins the hidden-directory class over every pattern of up to three
  segments, and walks each one (braces, classes, extglobs and escapes
  included) under `matchBase`, `dot` and every optimization level against a
  brute-force `matches` filter of a memfs tree, plus every bounded one under
  the tightest `maxDepth` its separators allow: zero differences. The
  filter resolves every spelling physically against the tree, the literal
  fast-path classes' and a magic root's alike. Both bounds live in
  `internal/patternBounds.ts` and only ever skip reads, never a match. They
  are checked before `maxDepth`, which therefore governs only directories the
  walk reads: a bounded pattern does not trip a cap on a deep tree it has no
  reason to enter. `@effected/glob` exposes neither its compiled segments nor
  its `dot` option (it does expose `matchesByBasename`), so the depth bound counts the separators in the source.
  Every separator in an alternative comes from the source, and only a
  globstar crosses one. The dot rule is a differential probe: two candidates
  built from the pattern, identical except for leading wildcards turned into
  hidden names, prove `dot: false` when only the first matches. Syntax the
  probe does not model (classes, braces, extglobs, escapes, a leading `?`, an
  empty segment, a `.`-led segment) is never pruned for dots, and a negated pattern is never bounded at all.
- A negated pattern walks from `cwd` and always deep-walks: the
  enumeration prefix is computed from the inner pattern, but matching
  inverts, so its matches can land arbitrarily deep and outside the
  prefix.
- Patterns never escape `cwd` lexically: a pattern that climbs above the
  root via `..` segments is zero matches, refused before any filesystem
  access. Physically the walk stays under `cwd` only while `followSymlinks`
  is off — under it a link targeting outside `cwd` is descended, as
  `@actions/glob` follows links out of the tree.

Zero matches is a normal glob answer, not an error — including for a
`cwd` that is absent, a file or a dangling link, in every mode and both
drivers (a stated contract, pinned in `__test__/DescendMatch.test.ts`). A
**relative `cwd`, the empty string above all, is a defect**: it would
resolve against the process working directory, and on win32 an empty
`cwd` joined with a pattern spelled `C:/x` is the drive path `C:\x` — the
empty-base class `confineRelative` once had. Absoluteness is judged by the
injected `Path` or the sync port's `isAbsolute` — and on win32 a driveless
`\repo`, which `isAbsolute` accepts, dies too: it is rooted on whichever
drive the process is on, process-dependent exactly as `C:repo` is.

By default only files match — a
symlink counts when it stat-resolves to a file, a dangling symlink does
not, and a symlinked directory is never descended by default (cycle
safety, detected by an `lstat` kind check). Without `followSymlinks` that
covers the walk base and every directory on the way to it: a base reached
through a link is an empty result, and so is a literal pattern reached
through one. `followSymlinks: true` enters links under `@actions/glob`'s
per-branch `traversalChain` guard: each worklist frame carries its
branch's ancestor real paths, a directory whose real path is already an
ancestor of its own branch is a cycle and is skipped, and two sibling
links to one target both enumerate — the guard is never walk-global. Only
the base and each link pay a `realPath` (a plain directory's is its
parent's plus its name); a link whose `realPath` fails is never entered,
and that failure follows `onUnreadable` like a failed `readDirectory`, with
`NotFound` the silent benign race. `CacheKey.matchingFiles` in
`github-actions` opts in for runner `hashFiles()` parity.

`match: "directory" | "any"` (default `"file"`) answers directories too.
The kind is the resolved one, as for files, so a link to a directory
matches even unentered and even pointing outside `cwd`. A directory
matches as an entry of its parent: `prune`, a boundary and an unentered
link withhold only what lies below it, so a clean command finds every
`node_modules` without reading one. A directory is tested bare and with a
trailing `/` (a glob's directory-only form), answered as spelled, once
across brace alternatives; `cwd` never matches.
Output is sorted by cwd-relative POSIX path, since an unsorted
enumeration is a reproducibility hazard for every downstream consumer
that hashes or diffs it.

## compileAndExpand — the recipe seam

`descend` answers "which files match this compiled pattern"; `Expand.ts`
answers "which files match this pattern source" — compile, fold the
compile error, expand, fold the descend error — a seam that was small
enough that every consumer wrote it, and wrote it differently, once
producing a real bug: two divergent dotfile semantics with nothing making
the divergence visible.

Three decisions carry the design: the glob options are **required, not
optional**, so every call site states its dialect in its own source
rather than inheriting a silent default; **one error, both causes
intact** — the expansion error carries the underlying compile or descend
error in `cause` rather than flattening it to a string, with a derived
stage getter; and `FileSystem` and `Path` stay in `R` deliberately, even
though hand-providing them is the friction this recipe otherwise removes
— `FileSystem` cannot be provided internally without breaking testability
against a fixture tree.

## Wiring: services via R, not parameters

`Path` and `FileSystem` arrive via the `R` channel, never as function
parameters, for two reasons: `Path.Path` is branded, so a structural
duck type cannot satisfy it, and `effect` core ships only a POSIX
`Path.layer` — whether traversal uses POSIX or win32 semantics is chosen
exactly once, by the consumer's platform layer at the edge.

## Errors

**The two directions have deliberately opposite error postures.**
Absorption is a claim about what a failed read *means*, and the meaning
inverts with direction.

- **Upward: every channel is `never`.** Probe failures are absorbed per
  candidate inside `firstMatch` — not-found and cannot-look are
  deliberately indistinguishable, since discovery is best-effort.
  Defects propagate (`firstMatch` uses `Effect.catch`, not `catchCause`).
  A non-positive-integer depth cap and a relative ceiling are both
  defects, never typed failures.
- **Downward: `DescendError`.** `descend` fails typed and must not
  inherit the upward absorption posture: a swallowed subtree downward is
  silently missing membership dressed as an empty result, and every
  consumer acting on it — publishing, hashing, change detection — acts
  on a quietly wrong set. Unreadable directories fail by default; a skip
  mode exists for callers who explicitly want best-effort, and a third
  mode, `onUnreadable: "record"`, resolves to `DescendResult { matches,
  unreadable, links }` carrying the absorbed `PlatformError` per unreadable
  directory and every skipped symbolic link. Depth exhaustion is a typed failure, never a silent
  truncation. `NotFound` mid-walk is never recorded — it is the same
  benign vanished-directory race in every mode.

## Confinement (confineRelative)

`confineRelativeResult(base, candidate)` keeps an untrusted relative
path, such as an archive entry or a manifest's asset path, under a base
directory. It is the package's one pure surface: lexical, IO-free and
service-free, so per the [sync-primitive
policy](../conventions/sync-primitive-policy.md) the `Result` form is the
primitive and `confineRelative` is its `Effect` twin, adding only the
span. Both `/` and `\` are separators on every platform, so a backslash
escape is caught on POSIX too. It refuses, typed as `PathEscapeError`
with a `reason`, a NUL character, an absolute form (POSIX, UNC, win32
drive including drive-relative `C:x`), a `..` that climbs above the base
after normalisation, a path that normalises to the base itself, and a
normalised segment win32 reserves (`reservedName`: any `:`, dots and
spaces only, a device name such as `CON` or `nul.txt`). The drive test
runs again on the normalised first segment, so `./C:/x` under an empty
base is absolute rather than `C:/x`. Refusing the base itself is a
ruling: a caller confining a path names an entry under the base. Nothing is percent-decoded, because the filesystem decodes
nothing. The `..` resolution is shared with `descend`'s refusal of a
pattern that climbs above `cwd` (`src/internal/segments.ts`), with the
caller choosing the separator set because a glob's backslash is an
escape. The check is lexical, not physical, and symlinks are out of
scope: a symlink inside the base can still point out of it.

## Physical containment (confineReal)

`confineReal(base, candidate, options?)` and
`confineRealSync(base, candidate, ops, options?)` are the symlink-aware
sibling: the candidate's real path when it lies strictly inside the base's
real path, otherwise `PathEscapeError` with the reasons the lexical form
never produces: `outside`, `unresolvable` (the candidate's resolution
failed, the failure in `cause`) and `baseUnresolvable` (the trusted base's
resolution failed, the failure in `cause`). The two unresolvable reasons
are kept apart so a caller can tell a broken base from a hostile candidate
without resolving the base itself first (#1470); the base is resolved
before the candidate, so `baseUnresolvable` is reported only for a
candidate that passed the no-IO checks. The
candidate is resolved segment by segment, never collapsed lexically first,
because node's JS `fs.realpath` — what the Node `FileSystem` uses off
win32 — runs `path.resolve` before resolving links, so `base/link/../x`
would read as `base/x` while the OS opens the link target's sibling. A
tail that does not exist yet resolves lexically from its real ancestor,
but only once its absence is proved: a real path that is not found is
re-asked without following links (`Present`, an `lstat`), because a
dangling link is not found too and a write through it creates its target
wherever it points. A dangling link is `unresolvable` even when its target
would be inside the base, and a failed `lstat` is `unresolvable` too.
Resolution failures other than absence refuse rather than assume, the base
itself is `empty` (the `confineRelative` ruling) unless the shared
`ConfineOptions.allowBase` opts in — then the base answers its own real
path, for a read boundary that may name its root (both the lexical and the
physical forms take the option, so they stay consistent) — and a relative base is a
defect — on win32 a driveless `\repo` base included. On win32 a
drive-relative `C:x` or a driveless rooted `\x` candidate is `absolute` and
a reserved segment is `reservedName`; the win32 shapes are tested through
memfs's win32 port, and the dangling-link write against a real temporary
directory in `__test__/e2e/node-sync.e2e.test.ts`.

`relativeWithin(base, absolute)` and `relativeWithinSync(base, absolute, ops)`
(same module, same `confineRealMachine` behind a `within` flag) answer the
other question: where under the base does an absolute path sit? They return
`Option<string>` — the posix, base-relative path, `""` for the base itself,
`None` for every refusal (outside, unverifiable, relative or NUL-bearing
candidate). A destination that does not exist yet resolves from its deepest
existing ancestor, exactly as in `confineReal`. A relative base is still a
defect. `options.missing` picks what absence means: `"ancestor"` (default) as above, or `"refuse"`, which answers `None` for any path that does not exist (an existing-and-inside check with no separate stat).

## Containment by region (confineByRegion)

`confineByRegion(target, { regions })` and
`confineByRegionSync(target, { regions }, ops)` answer a question
`confineReal` cannot: does any link on the way to a path lead out of the
directory tree that stores it? A project mounts other repositories inside
itself. The owner's links are trusted, and a mounted repository's link must
not lead out of it, even to a place still inside the project. The final real
path does not say which links led there, so only the walk can tell. The
answer is `RegionPath { real, exists, within }`, and the refusal is
`RegionEscapeError { target, region?, link, reason, cause? }`.

The machine is `internal/regionMachine.ts`, over the upward machine's
requests and drivers, with two more requests, `Entry` and `ReadLink`. The
rules:

- **Every link is followed by its text**, one segment at a time from the
  root, whoever owns it. `realPath` on a link would pass through another
  region's link unseen.
- **A link stored in a region** must END inside the innermost region holding
  it. Its text goes on the step stack above an end marker, so stepping out and
  back in is accepted, and a link met on the way is judged first and is the
  one named: an outer region's link that passes through one leaving an inner
  region is refused against the inner one. A region's link that dangles,
  loops, or meets something unreadable is refused with that region, and so is
  one that uses a file as a directory, `file/`, `file/.` and `file/..`
  included: the operating system answers `ENOTDIR` to those.
- **A link stored in no region** may lead anywhere. A dangling one answers
  the path it names with `exists: false`.
- **A refusal without `region` is the caller's own failure**: a loop, a 41st
  link or an unreadable segment outside every region, reached through no
  region's link. A mounted tree must not be able to look like the caller's
  fault, so a region's link that led there takes the blame.
- **Absence** follows `confineReal`: the tail is appended, and a `..` after a
  missing segment climbs back and the walk resumes, so a region's link after
  it is still seen. A file used as a directory is absence here, though it is
  `unresolvable` in `confineReal`.

An unrecognised region fails open: its links would be read as the caller's.
So **identity decides whether a directory is a region, and spelling never rules
one out**. Node's JS `realpath` answers `/p/SHARED` for `/p/shared` on a
filesystem that ignores case, a case fold in JavaScript is not the
filesystem's, and a region may be given through a link. Each region is
`lstat`ed once at the start, and every directory the walk stands in is compared
by device and inode, or by an equal path. The walk keeps those directories as a
chain, a `..` steps back along it, and "inside a region" means that the
region's directory is in the chain. No path prefix is compared, so regions
whose spellings disagree still nest. The answer keeps the walked spelling.

- **A region that is itself a link is a typed refusal**, `unresolvable` with the
  region's name and path, on every call. An outer repository can commit a link
  where an inner one is mounted, so it must not be able to crash its caller. A
  relative path, a `..`, a NUL or a win32 device path is a defect whose message
  says which: only the caller can write one.
- A region whose `lstat` fails refuses every call as `unreadable`. One that does
  not exist, is a plain file, or whose path runs through a file (`ENOTDIR`)
  holds nothing. Core's `BadResource` covers more than `ENOTDIR`, so the Effect
  driver reads the code off the failure's cause, and without one it refuses.
- **Numbers that mean nothing count as none**: inode `0`, a `number` past the
  safe integer range (a rounded one stands for many inodes), and a number the
  directory shares with its parent, which is how one number for a whole
  filesystem shows. The path then decides, with the region's `realPath` beside
  it, and a path that is only alike under a case fold is refused.
  `nodeWalkerFileSystem` asks again with `bigint` stats when node rounded one.
- **One shared number does not accept a link that leaves.** It may refuse a path
  or widen `within`. A held link's end counts as inside when the walk passes the
  same PATH again. Another path counts only if its number, its parent's number
  and its folded name all agree. Two different directories can agree in all of
  that, for example in a snapshot that reports the device of its origin, and
  then a leaving link is accepted.
- On win32 a device path (`\\?\C:\x`) is refused as a target or a link's text,
  and a substituted drive is walked as the directory it stands for.

What is not recognised, so that its links are followed like the caller's:

- any second view of a region with a device or numbers of its own: a network
  share, an overlay, FUSE, macOS's `/.vol/<device>/<inode>`;
- a directory inside a region that is mounted elsewhere too, because the walk
  there never passes the region's own directory;
- a region bind-mounted into itself and declared by the inner path, because it
  shares its number with its parent;
- on a port without identity, also a firmlink and a bind mount.

All of these, and two directories that agree in everything, take the owner or an
administrator to set up. A mounted repository's content cannot arrange one. The
TSDoc of `confineByRegion` holds the same list; change both together.

A `..` in the target is the caller's own step: `region/dot/../own` with
`dot -> .` leaves the region through no link and is accepted. A caller with an
untrusted target normalizes it or checks `within`. NUL and the segments win32
reserves are `unresolvable`.

**Many paths.** `makeRegionConfiner({ regions, from })` and
`makeRegionConfinerSync` split the machine in two: look the regions up once, then
walk each path. `from` names directories to walk to once, and a path that spells
one is walked from there. okfit asked for it: it resolves many paths against one
list of checkouts, and `confineByRegion` made 10 `lstat` calls where okfit's own
resolver made 1.

- **A start is a path, never a `{ path, real }` pair.** The walk recognises a
  region by standing in it, so with a real path taken from the caller, a region
  above the start would go unrecognised, and that fails open. The confiner walks
  to each start itself and keeps the chain and the count of links followed.
- **A start changes no answer.** One that is refused, missing or no directory is
  dropped, and a path under it is walked from the root.
- **It is a snapshot** of the regions and of the directories down to each start.
  A region mounted later is not seen, so its links are followed like the
  caller's. Hence a value the caller makes for one pass, and not a cache inside
  `confineByRegion`.
- **A region that cannot be used is not a failure to make one**: it refuses each
  path, as `confineByRegion` does, so the two never disagree.

`__test__/RegionConfiner.test.ts` counts what it asks the filesystem, and the
property test compares it with the single call.
`__test__/ConfineByRegion.test.ts` runs both forms over one table and over
ports with true, absent and wrong identities.
`__test__/ConfineByRegion.property.test.ts` compares random trees with a second
resolver that holds them as nodes, and
`__test__/e2e/confine-by-region.e2e.test.ts` runs both forms over real links.

## Paths without a working directory (PosixPath)

`PosixPath` is POSIX path arithmetic as plain synchronous functions, for
pure code that cannot put `Path` in `R`: `join`, `normalize`, `relative`,
`dirname`, `basename`, `extname`, `isAbsolute` and `sep`. They are ported
from the POSIX implementation behind core's `Path.layer`
(`packages/effect/src/Path.ts`, which core adapted from Node), so each answer
is core's and `node:path/posix`'s, and `__test__/PosixPath.test.ts` checks
them against the latter. It is a static class whose methods never read
`this`, so each one passes unbound. Two departures, both forced by the missing
working directory. There is no `resolve`. And `relative` never resolves
against one: two absolute paths answer as core does, and two relative paths
are read against one unnamed directory. They answer when both climb equally
or `to` is an ancestor of `from`, and throw when only a working directory
could answer: a mixed pair, or one whose answer would have to name a directory
above the shared one. The test checks that rule against the oracle rooted at
125 working directories whose names collide with the fixtures. Throwing is
the ruling, because a guessed name is the silent wrong answer. `Path` in `R`
stays the house default wherever the platform should choose POSIX or win32.

**Every member takes POSIX paths only, and a platform path enters through
`PosixPath.fromPlatform(path, sep)`.** A backslash is a filename character on
POSIX, so the module reads a Windows path as one segment:
`relative("C:\\proj", "C:\\proj\\okf")` answered `"../C:\\proj\\okf"`, and
no POSIX test could see it (#1567). Two rules close that.

- `fromPlatform` takes the platform's separator (`Path.sep`) as an argument,
  so its answer depends on its arguments and never on the host. Under `"/"`
  it returns the path unchanged. Under `"\\"` it turns every backslash into
  `/` and changes nothing else: `C:\proj\okf` is `C:/proj/okf`, a UNC
  `\\server\share` is `//server/share`, and nothing is normalized. It throws
  for a drive-relative `C:foo` or a bare `C:`, which only the working
  directory of that drive can resolve, and for any other `sep`. The
  separator is a required argument because guessing it from the path's shape
  would corrupt a POSIX name that holds a backslash.
- `relative` throws when either path is spelled as a Windows absolute path:
  a drive letter, a colon and either separator, or two leading backslashes.
  That includes a converted `C:/proj`, so the relative path between two
  platform paths comes from `Path.relative` and is converted afterwards. A
  backslash anywhere else, and a drive-relative `C:foo`, are legal POSIX
  names and answer as before. A POSIX name that really is spelled like a
  Windows absolute path needs a leading `./`.

`join`, `normalize`, `dirname`, `basename`, `extname` and `isAbsolute` stay
total and keep `node:path/posix`'s answer for every string. Consumers call
them on untrusted text (a link target read from a document), where a throw
would turn input into a defect, and their POSIX answer for such a string is a
path that names nothing rather than a wrong place. Never add the guard to
them. The failure channel is a thrown `Error`, as it already was for
`relative`: the functions are plain and synchronous, with no `Result` or
`Effect` form, and a Windows path here is a caller's mistake rather than
malformed input. The suite holds the conversion to `node:path/win32`: what
win32 answers, converted, is what `node:path/posix` answers for the same
paths.

## Observability

Spans are `effected.walker.Walker.<operation>`. Each top-level `descend`
walk that completes, or fails with its typed error, records how many
directory entries it visited in the `effected.walker.walk.entries`
histogram (`src/internal/metrics.ts`); an interrupted or dying walk records
nothing. The histogram takes no tags: never a path, pattern or directory
name.

## Hardening

Walker parses nothing and has no recursion over untrusted text.
`ascend` is a bounded `for` loop, not recursion, terminating at
`Path.dirname`'s fixpoint at the root, with the depth cap guarding a
pathological `Path` implementation. `ascend` is **lexical, not
physical** — `Path.dirname` does not resolve symlinks, so ascending out
of a symlinked directory follows the given path, which is correct for
config discovery; only `ascendWithin`'s stopping test touches the
filesystem, and never its chain. `firstMatch` stays interruptible, yielding per
candidate. Candidates materialize up front, bounded by the depth cap
times the subpath count.

## Consumer relationship

[config-file](config-file.md)'s walking resolvers and [xdg](xdg.md)'s
config resolver build their candidate lists and hand them to walker's
upward primitives, inheriting the `never` channel and per-candidate
absorption from walker's type rather than from wrapper prose. Marker
predicates `yield*` the `FileSystem`/`Path` services, so their error
channel is typed rather than `unknown`.

## Testing

Suites in `__test__/`, one per concept module, with the descend suite's
in-memory trees factored into `fixtures.ts`. Walker needs no platform
package, even for `descend` — tests provide core's `Path.layer` (POSIX)
plus a real in-memory volume from [`@effected/memfs`](memfs.md), a
devDependency; the volume owns the symlink-follow and readLink semantics
`descend` reads, so nothing is re-derived by hand. The unreadable-ancestor
and vanished-directory cases are injected as `readDirectory` faults that
decline for every other path.

Pinned invariants: per-candidate absorption; the `catch`-not-`catchCause`
defect boundary; that an unreadable ancestor cannot hide a valid root
above it; that the ceiling is inclusive and stops at the ancestor it
*names* rather than the string it is spelled with; that a relative
ceiling dies and survives the absorbing config-file caller reconstructed
in the suite; that `ascendWithin` stops at a physical ceiling reached
through a symlink and matches `ascend` under `Option.none()`; and that
nearer directories win.

## Build

The bundler's default config carries the one narrow `{ messageId:
"ae-forgotten-export", pattern: "_base" }` suppression for the
synthesized base of the `DescendError` class factory. Gate on a
zero-warning `dist/prod/issues.json` via `pnpm build --filter
@effected/walker`.

[^walker-package-json]: `packages/walker/package.json` —
    `peerDependencies` lists `@effected/glob` and `effect`; no
    `dependencies` block.
[^walker-claude-md]: `packages/walker/CLAUDE.md` — the module layout and
    the `firstMatch` absorbing-loop design.
