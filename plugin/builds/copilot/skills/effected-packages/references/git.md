# @effected/git

Typed git over core's `ChildProcessSpawner`: **one service in two
tiers** — a read tier that reads a repository's state at any ref
without touching the working tree, including the network reads (`lsRemote`,
`remoteHead`), the index reads (`lsFiles`, `ignoredFiles`) and the checkout-state reads
(`workTreeState`, `followState`, `submoduleState`, `aheadBehind`,
`sparseCheckoutList`, `infoExcludeList`), plus a clearly-marked mutating tier (init,
clone, checkout/fetch, the restore trio, stash, branches, tags, remotes,
worktrees, `commit`/`push`/`pull`, the fast-forward-only merge, submodules,
sparse checkout, `info/exclude`, LFS, config writes and staging) that changes it — nothing serializes concurrent access, so a
caller running two mutating calls (or a mutating call alongside a read)
against the same `cwd` owns the race. Alongside the service sits a **pure
git-config document core** (`GitConfig` + `Gitmodules`) with no subprocess
anywhere near it, a remote-address parser (`GitRemote`, pure except
`sameLocal`) and a pure ref-name validator (`GitRef`). Boundary tier: zero
`node:` imports, three kit dependencies (`@effected/files`, for the atomic
`info/exclude` write, `@effected/source` and `@effected/telemetry`) — `Git.layer` requires `ChildProcessSpawner`,
`FileSystem` and `Path`, discharged once by the consumer's platform layer.

## Import

```ts
import { AheadBehind, BranchUpstream, FastForwardRefusedError, FollowStateFetched, FollowStateUnfetched, Git, GitCommand, GitConfig, GitFile, GitRef, GitVersion, Gitmodules, GitRemote, OperationInProgressError, SparseCheckoutSetResult, SparseCheckoutState, SubmoduleState, TreeIdentity, UpstreamBranch, WorkTreeState, WorkTreeUpstream } from "@effected/git";
import type { FollowState, GitConfigScope, GitRemoteCredentials, GitInvocation, GitRecurseSubmodules, GitRefNameOptions, GitRefProblem, GitRunOptions, GitLocateOptions, GitRemoteForm, GitRemoteIdentityOptions, GitRemoteLocalOptions, GitRemoteParseIdentityOptions, GitShape, TreeRelation } from "@effected/git";
// Test tooling only, never from runtime code:
import { GitFixture, GitFixtureError } from "@effected/git/testing";
import type { GitCall, GitFaultHandlers, GitFaults, GitFixtureLayerOptions, GitFixtureOptions, GitRecorder, GitSpawn, GitSpawnConfig, LocalRemote, LocalRemotePushOptions, MakeRemoteOptions, RecordSpawnsOptions } from "@effected/git/testing";
// The conflict-marker scan alone, from an entry that imports nothing (no effect):
import { conflictMarkerKind, scanConflictMarkers } from "@effected/git/conflict-marker";
import type { ConflictMarkerKind, ConflictMarkerLine } from "@effected/git/conflict-marker";
```

The root entrypoint plus `@effected/git/testing` (the `GitFixture` local-remote
fixture), which the root never reaches, so a runtime import graph never loads
test code, and `@effected/git/conflict-marker`, whose module graph imports
nothing at all.

**Platform**: provide `ChildProcessSpawner`, `FileSystem` and `Path` once at
the edge, under `Git.layer` — `@effect/platform-node`'s `NodeServices.layer`
(or `@effect/platform-bun`'s equivalent) provides all three, as in the example
below. A layer graph that provides `Git.layer` with a spawner alone does not
build. `GitConfig`/`Gitmodules`, `GitRef` and `GitRemote` (but for
`sameLocal`, which needs `FileSystem | Path`) need nothing at all.

## Core API

- **`Git`** — `Context.Service`; `Git.layer` resolves `ChildProcessSpawner`,
  `FileSystem` and `Path` at construction, so EVERY method's `R` is `never`.
  The members that read or write a file (`infoExcludeList`, `infoExcludeAdd`,
  `submoduleState`, and `workTreeState` and `mergeFastForward`, which check
  git's in-progress-operation state files) use the services the layer was
  built with. Never provide a platform service to a member call: see
  `withRunOptions` below for what `Effect.provide(context)` of a captured
  context does to a scope's run options. Every method takes `cwd`
  explicitly; every failure is one of the typed errors below or a documented
  non-error degradation (`Option.none()`, `false`, `[]`).

### Is this branch behind its remote

| Question | Member | Answer |
| --- | --- | --- |
| What does the local branch `main` track, and is it behind? | `upstreamOf(cwd, "main")` | `Option<BranchUpstream>`: `{ remote, remoteRef, ref, name, gone, ahead, behind }` |
| The same for the checked-out branch | `upstream(cwd)` | `Option<UpstreamBranch>`: no `remote` or `remoteRef` |
| Is commit `a` contained in `b` (a stale base, a possible fast-forward)? | `isAncestor(cwd, a, b)` | `boolean`; an unknown ref fails `UnknownRefError` with the label `"a...b"` |
| By how many commits do two refs differ? | `aheadBehind(cwd, left, right)` | `AheadBehind`: `{ ahead, behind }` |
| Does a branch, tag or remote-tracking ref exist? | `refExists(cwd, "refs/remotes/origin/main")` | `boolean` |

```ts
// The ref to diff against: the upstream when the local branch is only behind it, else the local branch.
const upstream = yield* git.upstreamOf(cwd, base);
const fresh = Option.match(upstream, {
  onNone: () => base,
  onSome: ({ ref, gone, ahead }) => (!gone && ahead === 0 ? ref : base),
});
```

- Do not assemble `refs/remotes/<remote>/<branch>` from
  `configGet(cwd, "branch.<name>.remote")`: that ignores
  `branch.<name>.merge` and the remote's fetch refspec, which `upstreamOf`
  has git apply.
- `upstreamOf` takes a short branch name, never `refs/heads/main`. It is
  `None` with no upstream configured, with one the remote's fetch refspec does
  not cover (a single-branch clone's other branches), and when there is no such
  local branch. In that last case ask `refExists` for the remote-tracking ref.
- `gone: true` means the tracking ref does not exist; `ahead` and `behind` are
  `0` then, so test `gone` first.
- Nothing here fetches: every answer is against the refs as last fetched.
- In a shallow clone `isAncestor` answers `false` for an ancestor behind the
  shallow boundary.

### Read tier

| Group | Members | Notes |
| --- | --- | --- |
| Content at a ref | `show` (`Option<string>` — absent-at-ref is `None`, never an error), `lsTree` (`LsTreeEntry[]`, optional pathspec) | NUL-safe parsing |
| Index | `lsFiles` (`LsFilesEntry[]` from `ls-files --stage -v -z`), `ignoredFiles(cwd, { relative?, directory? })` (`string[]`) | `lsFiles` is the index-side sibling of `lsTree`, the only read that sees a staged-but-uncommitted `160000` gitlink; each entry carries `skipWorktree` (git's `S` tag: outside the sparse selection, or marked by hand) and `assumeUnchanged` (a lower-case tag), both `false` when built without them. `ignoredFiles` is the ignored twin of `untrackedFiles` (`.gitignore`, `info/exclude`, `core.excludesFile`; same `relative` rule): without `directory` a whole ignored tree is listed file by file, with it a wholly ignored directory appears once as `<dir>/`. Neither names a ref, so `UnknownRefError` is not in either's error channel: a `catchTag("UnknownRefError")` on them is a type error |
| Refs | `refExists` (`false` for an unresolvable OR unknown-syntax ref, never an error), `revParse` (a name git cannot resolve fails `UnknownRefError`: a missing ref, a path missing at a ref, a peel the object cannot satisfy), `mergeBase`, `mergeBaseOption` (`Option<string>`), `isAncestor` (`boolean`), `forEachRef` (`RefEntry[]`), `revList`, `branchList` (`BranchEntry[]`, `current` decodes the `*`), `tagList`, `upstream` (`Option<UpstreamBranch>`), `upstreamOf(cwd, branch)` (`Option<BranchUpstream>`), `log` (`CommitLogEntry[]`; `paths`, `follow`, `limit`) | `mergeBase`'s `UnknownRefError.ref` carries the `"a...b"` range, not one side. `mergeBaseOption` is the PROBE sibling — disjoint histories answer `Option.none` instead of failing; an unknown ref still fails. `mergeBase` itself must never grow an `Option`. `upstream` is `None` on a detached `HEAD`, an unborn branch or no configured upstream; `UpstreamBranch` is `{ ref, name, gone, ahead, behind }`, `name` the string `rev-parse --abbrev-ref @{upstream}` answers, and a deleted-and-pruned upstream is still reported with `gone: true` (where `rev-parse @{upstream}` fails) |
| Diffs | `diffFile` (patch text of one file, working tree vs a ref), `changedFiles`, `nameStatus` (`NameStatusEntry[]`), `workingChanges` (deduplicated union of unstaged + staged + untracked; no ref, so never `UnknownRefError`), `unstagedChanges`, `stagedChanges`, `untrackedFiles`, `status` (`StatusEntry[]`; `untrackedFiles: "all" \| "normal" \| "no"`, default `"all"`) | `relative: false` adds `--full-name` to `untrackedFiles` so `workingChanges` unions one path base; `diffFile(cwd, ref, path, { allowMissing?, ignoreRepositoryEnv? })` pins color, external diff, textconv, `a/` `b/` prefixes, relative paths, context and algorithm by flag, answers `""` for an unchanged file, and fails `FileNotFoundError` for a path found neither at the ref nor in the index (`allowMissing: true` answers `""` instead); `status` always passes `--untracked-files`, and a `??` path ending in `/` is a directory (under `"all"`, only an untracked nested repository) — never build a commit from `"normal"` entries |
| Repo facts | `repoRoot` (PHYSICAL — symlinks resolved), `commonDir` (the absolute, symlink-resolved directory a repo shares with all its linked worktrees; git 2.31+), `gitDir` (the absolute, symlink-resolved repository directory THIS checkout uses: `.git`, `.git/worktrees/<name>` in a linked worktree, `.git/modules/<name>` in a submodule; takes `GitLocateOptions`), `treeIdentity` (`Option<TreeIdentity>` — `{ toplevel, commonDir }` in one spawn; `None` outside a working tree, bare repositories and `.git` included; git 2.31+), `currentBranch` (`None` on detached `HEAD`, never the literal `"HEAD"`), `defaultBranch` (`None` when `origin/HEAD` is unset), `isShallow`, `commitInfo` (`CommitInfo`; raw untrimmed message) | `isShallow` is a dedicated predicate, deliberately not folded into `revParse`. Relate two checkouts with `TreeIdentity.relation(a, b)` (dual) → `"same-tree" \| "sibling-worktree" \| "different-repo"`; `commonDir(a) === commonDir(b)` alone answers "same repository" — `repoRoot` differs per worktree. Both paths are git's physical, true-case answers, so no `realPath` step is needed — but compare them only with other git answers, never with a caller-spelled path. Bound an upward walk by `repoRoot` with `@effected/walker`'s `Walker.ascendWithin`, never `ascend`'s lexical `stopAt`. **Inside a git hook pass `{ ignoreRepositoryEnv: true }`** (`GitLocateOptions`, on `repoRoot`, `commonDir`, `treeIdentity` and `diffFile` only): git exports `GIT_DIR` to a hook, and a child git that inherits it with no `GIT_WORK_TREE` answers `cwd` itself as the toplevel. The option removes the `git rev-parse --local-env-vars` list from the child's environment; it is off by default because staged reads in a hook must keep `GIT_INDEX_FILE` |
| Config reads | `configGet` (`None` when unset), `configGetAll` (`[]` when unset), `configList` (`ConfigListEntry[]`); `configGet` and `configList` take `{ scope?: GitConfigScope }` (`"local"` / `"global"` / `"system"` / `"worktree"`), `configGetAll` does NOT | **Omitted `scope` means the MERGED read** — repository plus global plus system — so a globally set key shadows what this checkout itself declares; pass `{ scope: "local" }` for the precise read. `configList` additionally takes `file`, and `file` + `scope` together fail typed (git accepts only one source). `configList` splits at the first newline so multi-line values survive. `configList(cwd, { scope: "worktree" })` answers `[]` when `extensions.worktreeConfig` is on and no `config.worktree` exists yet (git creates it on the first worktree-scope write), not a failure |
| Remotes / network | `remoteUrl` (`None` when the remote doesn't exist; the URL **after** `url.<base>.insteadOf` rewrites — for the URL as written, persisted or compared across machines, read `configGet(cwd, "remote.<name>.url")`), `lsRemote` (`LsRemoteEntry[]` — the ONE network read, still a read) | `LsRemoteEntry.shortName` and `.nearMatches` are pure decode-side statics; the near-miss suggestion policy lives on the entry VALUE, not the service |
| Versions / default branch | `version` (`GitVersion`: `parse`, `compare`, `atLeast`), `remoteHead` (`Option<string>` — the full ref a remote's `HEAD` points at, via `ls-remote --symref`; none when the remote has no `HEAD` symref) | `remoteHead` is a network read; its silent exit 2 degrades to `None` (`exitTwoAbsent`) |
| Checkout state | `workTreeState` (`WorkTreeState`: one `git status --porcelain=v2 --branch` process plus one `rev-parse --git-path` for the operation state), `followState(cwd, { branch?, offline? })` (`Option<FollowState>`), `aheadBehind(cwd, left, right)` (`AheadBehind`), `submoduleState(cwd, path)` (`Option<SubmoduleState>`), `sparseCheckoutList` (`SparseCheckoutState`), `infoExcludeList` (`string[]`) | **`workTreeState` is the "is it safe to move this checkout" answer**, replacing `currentBranch` + `upstream` + `status` + `aheadBehind` at a decision point: `branch` (absent when detached), `head` (absent on an unborn branch), `upstream?` (`WorkTreeUpstream`: `name`, `gone`, `ahead`, `behind`; a deleted-and-pruned upstream is `gone: true` with zero counts) and the booleans `staged`, `unstaged`, `conflicted`, `untracked`, plus `operation?` (`"merge"`, `"rebase"`, `"cherry-pick"`, `"revert"` or `"bisect"`, the first of git's state files that exists, in `git status`'s order; a `git am` reads `"rebase"`) — a rebase stopped at an `edit` or `break` step is detached and clean, so `operation` is the only field that tells it from a submodule at its pin; `status` is unchanged. **`followState`** answers what the checkout follows on `origin`, no fetch, as a `FollowState` union on its `fetched` tag: `FollowStateFetched` (`fetched: true`, `following` — a branch name, not a ref — `ahead`, `behind`, counted from `HEAD` against `refs/remotes/origin/<following>` as last fetched) or `FollowStateUnfetched` (`fetched: false`, `following`, no counts) when that remote-tracking ref does not exist yet — never invented `0`/`0`; switch on `state.fetched`. The branch comes from `branch`, else `origin/HEAD`, else the checked-out branch, else the remote's own `HEAD` (a network read, the only rung a detached submodule can reach; `offline: true` skips it). It works on a detached `HEAD`; nothing nameable is `None`, and an unborn `HEAD` beside an existing tracking ref still fails `UnknownRefError`. `aheadBehind` counts `ahead` on `left` and `behind` on `right` (`ahead === 0 && behind > 0` is a fast-forward), fails `UnknownRefError` with the `"left...right"` label, and in a shallow clone stops at the shallow boundary — counts taken across a re-fetch with a `depth` are not comparable. `submoduleState` reads the WORKING TREE's `.gitmodules` (`path` relative to the superproject root; `None` when it is not registered there) and answers `entry`, `initialized`, `recorded` (the INDEX gitlink, absent when none), `checkout` (absent when uninitialised), `differs` (git's `+`) and `conflicted` (git's `U`). `sparseCheckoutList` answers sparse checkout off as `{ enabled: false, cone: false, patterns: [] }`, never a failure; in cone mode `patterns` is canonical by **`SparseCheckoutState.canonicalCone(dirs)`** (a public static: trailing `/` stripped, empties and duplicates dropped, every directory inside another listed one dropped — `a/b` under `a`, but not `ab` — sorted by UTF-16 code unit, as git itself reduces the list), so canonicalise the list you are about to set with the same static and compare element by element to skip a reapply that changes nothing, while a non-cone list keeps file order. `infoExcludeList` reads the file `rev-parse --git-path info/exclude` names — the common directory's in a linked worktree, under `.git/modules/` in a submodule — skipping blank lines and `#` comments; a missing file is `[]` |
| Misc | `stashList` (`StashEntry[]` — array position IS the current stash index), `worktreeList` (`WorktreeEntry[]`), `submoduleStatus` (`SubmoduleStatusEntry[]`), `checkIgnore` (`[]` when nothing is ignored), `operationInProgress(cwd)` (`Option<WorkTreeOperation>`), `submoduleUrlBase(cwd)` (`string`), `stamp(cwd, options?)` (`GitStamp`) | `operationInProgress` is `workTreeState`'s `operation` alone, with no `git status`. `submoduleUrlBase` is the address a relative `.gitmodules` URL resolves against, for `Gitmodules.resolveUrl`. `stamp` is a cheap value to compare for "has the index or `HEAD` moved" |

### Mutating tier — nothing serializes concurrent access to the same `cwd`

Every mutating method's TSDoc opens with the literal word `"Mutating:"`; that
marker is the only signal a caller gets in an editor. A program reads the same
classification from **`Git.mutatingMembers`** (`ReadonlySet<keyof GitShape>`,
`Git.mutatingMembers.has("commit")` is `true`, `has("status")` `false`): the
set the service itself acts on (untrusted mode's write set, reuse-scope
invalidation), so a recorder or a read-only policy reads it instead of keeping
its own list. It is a copy; changing it changes nothing the service does.

| Group | Members | Notes |
| --- | --- | --- |
| Clone / merge | `clone(cwd, { url, directory, depth?, branch?, noCheckout?, sparse?, filter? })`, `mergeFastForward(cwd, ref)` | `clone`'s `cwd` need not be a repository; `directory` is relative to it; a `depth` that is not a positive integer or a `branch` beginning with `-` is refused typed pre-spawn, and a `branch` the remote lacks fails `UnknownRefError`. `mergeFastForward` runs `git merge --ff-only` with NO fetch (fetch first, read `aheadBehind` if you want to report it, then merge once); already at or ahead of `ref` it succeeds and moves nothing. A non-fast-forward fails **`FastForwardRefusedError`** (`cwd`, `ref`, `histories: "diverged" \| "unrelated"`); `"unrelated"` is how a shallow checkout fails after a re-fetch with a `depth` rewrote its boundary — fetch without a depth (or `fetchUnshallow`) instead. Local changes the merge would overwrite fail `DirtyWorktreeError` before anything moves, and a checkout stopped mid-merge, -rebase, -cherry-pick, -revert or -bisect fails **`OperationInProgressError`** (`cwd`, `operation`) before git runs — `merge --ff-only` itself would move a rebase's detached `HEAD`. A class of its own, not a third `histories`, because the recovery is to finish or abort the operation |
| Init / checkout / fetch | `init` (`{ objectFormat?: "sha1" \| "sha256", initialBranch? }`), `checkout` (also `force` and `-B <branch> <startPoint>`), `fetch`, `fetchRefspecs` (several refspecs in one call: `depth`, `unshallow`, `filter`, `noTags`, `prune`, `noRecurseSubmodules`, `protocolVersion: 2`; an empty or option-like refspec is refused pre-spawn), `fetchAny`, `fetchUnshallow` | `fetch`, `fetchAny` and `pull` take `recurseSubmodules` (`GitRecurseSubmodules`: `true` is `--recurse-submodules=yes`, `"on-demand"`, `false` is `--no-recurse-submodules`; left out, git's own default applies, except under untrusted mode). `fetchAny` tries the tag form, then the plain form on `UnknownRefError` or a `GitCommandError` — except `kind: "refused"` (a pre-spawn guard rejection), which re-fails at once; if both fail the PLAIN error surfaces. `fetchUnshallow` does NOT tolerate a non-shallow repo — probe with `isShallow` first |
| Restore trio | `reset` (`mode`/`ref`), `clean` (`--force` unconditional), `restore` (paths always behind a literal `--`) | `reset`/`clean` fail LOUDLY on any non-zero exit — a silent no-op would hand a retry the same dirty tree |
| Branches / tags | `branchCreate` (`{ startPoint?, checkout?, force? }` — one member, `branch [-f]` or `checkout -b/-B`), `branchDelete`, `tagCreate`, `tagDelete` | branch creation is a branch member, not a `checkout` option |
| Commit / push / pull | `commit` (`{ all?, allowEmpty?, amend?, author? }`), `push` (`{ remote?, refspec?, force?, forceWithLease?, tags?, setUpstream? }`), `pull` (`{ remote?, ref?, rebase?, ffOnly?, recurseSubmodules? }`) | `push` additionally fails `NonFastForwardError`; `pull` additionally fails `MergeConflictError` / `DirtyWorktreeError` |
| Stash | `stashPush`, `stashPop`, `stashApply`, `stashDrop` | `stashPop`/`stashApply` additionally fail `MergeConflictError` / `DirtyWorktreeError`; a NaN or fractional `index` is refused typed, pre-spawn |
| Remotes | `remoteAdd`, `remoteRemove`, `remoteSetUrl` | the `url` positional rides the redaction mask |
| Worktrees | `worktreeAdd`, `worktreeRemove` | |
| Submodules | `submoduleUpdate`, `submoduleAdd` (`{ url, path, depth?, branch?, name? }`), `submoduleInit`, `submoduleDeinit`, `submoduleSync`, `submoduleSetUrl`, `submoduleSetBranch`, `submoduleAbsorbgitdirs`, `submoduleForeach` | `submoduleAdd`'s `branch` (`-b`) checks out and records the tracked branch; `name` (`--name`) names the `.gitmodules` section and `.git/modules/<name>`, both defaulting to the path; either beginning with `-` is refused typed pre-spawn. `submoduleStatus` and `submoduleState` are the READS; `submoduleForeach` is marked mutating because the shell command it runs can mutate anything |
| History lookup | `commitsThatAdd(cwd, paths, { deepen? })` (`Option<string>[]` aligned with `paths`) | the commit that added each path (`log --diff-filter=AC --follow`, newest add wins); mutating only with `deepen` (`GitDeepenPolicy { by?, maxRounds?, remote? }`, which fetches); in a shallow clone an unresolved hit fails `ShallowHistoryError` rather than crediting the boundary commit |
| Index / config / sparse | `add`, `rm`, `mv`, `configSet`, `configUnset`, `configRemoveSection`, `configRenameSection`, `configAdd` (multi-valued `--add`, optionally into a file), `sparseCheckoutSet` (`cone` or `--no-cone`; answers a `SparseCheckoutSetResult`), `sparseCheckoutDisable`, `infoExcludeAdd(cwd, pattern)` (`boolean`), `lfsInstall` (`local`), `lfsFetch` (network) | **`sparseCheckoutSet` never fails for paths git kept**: a tracked file with local changes outside the new patterns and a directory holding untracked files stay on disk with a warning and exit 0, listed as `leftBehind` and `untrackedDirectories` (each ending `/`) — read the result to tell a clean reapply from one that left paths behind. `infoExcludeAdd` is idempotent (`true` when it wrote the line, `false` when an equal line was already there), keeps a BOM and the file's line breaks, creates `info/`, replaces the file atomically through `AtomicFile` (following a link at the file), and refuses a blank, multi-line or `#`-leading pattern (escape it as `\#`) before any IO; nothing serializes two writers of the file. **`configSet` writes repository-LOCAL, always** — it emits no scope flag and offers no `scope` option, deliberately asymmetric with the merged-by-default reads: a read has a defensible "effective value" default and a write does not, and a global write would leak onto a shared machine or CI runner. `configRemoveSection`/`configRenameSection` fail LOUDLY when the section is absent (git exits 128); both default to the local file, so an enumerate-then-remove flow built on a scope-less `configList` reads more broadly than it writes. `configSet` guards `key`, `value` AND `options.file` against a leading `-` (git config has no `--` separator), so a legitimate value starting with `-` cannot be written through it |

### Objects, patches, the forced-move guard and the raw run

Read tier unless marked.

- **`objectInfo(cwd, object)`** → `Option<GitObjectInfo>` (`oid`, `type`,
  `size`). "Does this object exist, and is it a commit" without reading
  stderr: a missing object, a missing parent (`<id>^2`) and a failed peel
  (`<name>^{commit}`) are all `Option.none()`. Use it where you would have
  run `rev-parse --verify` and caught the failure.
- **`readObject(cwd, oid)`** → `Option<GitObject>`: the raw bytes of a full
  object id, hashed again in the repository's own format. Bytes that do not
  hash to the id fail `ObjectHashMismatchError`, so a `GitObject` proves its
  own content, which no other git read does (git trusts an object's file
  name). Neither read answers a `refs/replace/` stand-in.
- **`hashObject(cwd, content, { type?, write?, path? })`** → the id git
  gives `content`, and **`hashFile(cwd, path, { write? })`** →
  `Option<string>`, the blob id the index would record for a file (`None`
  when nothing is there; a symbolic link is hashed as its target text, never
  followed). Both write nothing unless `write` is set (mutating only then).
- **`workTreePatch(cwd, ref, { include?, exclude? })`** → the working tree
  against `ref` as `Uint8Array` (`git diff --binary --full-index`, untracked
  files included); **`workTreePatchEntries`** answers `{ patch, entries }`
  with one `GitPatchEntry` per file, `postimage` being the id of the blob
  the patch produces. Compare `postimage` with `hashFile` to learn "this
  file already holds what the patch produces" with nothing applied. Both
  fail `UnmergedPathsError` on an index with unmerged stages.
  **`GitPatch.entries(patch)`** is the pure parser behind it, for a patch
  from anywhere: it reads the per-file headers and never a hunk.
- **`apply(cwd, patch, { threeWay?, index?, check?, reverse?, builtinMergeDrivers? })`**
  (mutating) feeds the patch on stdin. It fails `PatchDoesNotApplyError`
  (nothing written) or, under `threeWay`, `ApplyConflictError` with the
  conflicted `paths` (everything written, markers included; `keptOurs`
  names a file git could not merge, such as a binary both sides changed).
  `check` writes nothing and fails with the same two errors; `check` with
  `reverse` answers "is this patch already applied here".
  **`applyReport`** runs the same apply and answers an `ApplyReport` in
  place of those two errors: one `ApplyPathResult` per file, `clean`,
  `conflicted`, `kept-ours`, `rejected` or `not-applied` (refused for
  another file's sake, since git applies all or nothing).
  `builtinMergeDrivers: true` makes a three-way apply use git's own text
  merge for every file: each `merge.<name>.driver` the configuration
  defines, at any scope, is replaced for that one call, so a
  `.gitattributes` line runs no configured program. Untrusted mode already
  does this for a driver the repository defines; the option also covers
  the user's own.
- **`conflictMarkers(cwd, { paths?, untracked? })`** →
  `ConflictMarkerEntry[]`: the files still holding conflict marker lines,
  each line with its `kind`, each file tagged `unmerged` or not. It reads
  the files, where `UnmergedPathsError` and `lsFiles` read the index, so it
  finds a path staged with its markers still in place.
  **`ConflictMarker.scan(text)`** is the same rule over a string, pure.
  **`scanConflictMarkers(text)`** from `@effected/git/conflict-marker` is that
  scan as a plain function answering plain `{ line, kind }` objects
  (`ConflictMarkerLine`), with `conflictMarkerKind(line)` for one line
  (`undefined` for no marker). That entry imports neither `effect` nor a node
  built-in, so a pre-commit hook or bootstrap script can load its built file
  where nothing else is installed. Use the class in an Effect program and the
  function in such a script; both run the one implementation.
- **`push(cwd, { expect: { ref, sha? } })`** is an explicit lease,
  `--force-with-lease=<ref>:<sha>` (`sha` left out requires that the ref not
  exist). Use it for a URL remote: the bare `forceWithLease: true` measures
  against a remote-tracking ref, which a URL remote has none of, so git
  refuses every such push as `stale info`. A lost lease fails
  `NonFastForwardError`.
- **`checkoutExpecting(cwd, ref, expected, { detach?, branch? })`**
  (mutating) is the guarded form of `checkout(cwd, ref, { force: true })`.
  Each `CheckoutExpectation` is `{ path, oid, mode? }`: a root-relative path
  and the blob id you last saw there, which is exactly what `hashFile`
  answers (`Option.none()` for a path that held nothing). Use it instead of
  comparing files yourself and then forcing a checkout: your comparison
  cannot see a write made after it, and this one is made by git inside the
  process that rewrites the files.

  ```ts
  const expected = yield* Effect.forEach(paths, (path) =>
    Effect.map(git.hashFile(cwd, path), (oid) => ({ path, oid })),
  );
  yield* git.checkoutExpecting(cwd, commit, expected, { branch: "work" });
  ```

  - A named path is replaced only while it still holds its blob. Otherwise
    the call fails `CheckoutExpectationError` (`paths` with `expected` and
    `found`: `changed`, `missing` or `present`; `caughtBy` is `compare` or
    `switch`) and nothing moved: files, index, refs and `HEAD` are as they
    were.
  - A path you did not name behaves as in a plain checkout, never as under
    `--force`: carried when the target does not change it, and
    `CheckoutWouldOverwriteError` (`path`, `reason`: `changed`, `staged` or
    `untracked`) when it is in the way. Name every path you mean to
    discard, generated files included.
  - A named untracked file the target does not hold is compared and left
    in place. A staged version of a named path is discarded.
  - Leave `mode` out to hold only the content; pass `"100644"`, `"100755"`
    or `"120000"` to hold the executable bit or the kind too.
  - Three windows remain and the TSDoc states them: inside git's own
    process between its check and its write, a named file deleted after
    the comparison (the target's content is written there), and a
    same-size write that restores an old modification time within one
    second. An untracked file git ignores is overwritten, as in any
    checkout.
  - It holds `index.lock` while it works, so a second git process in the
    checkout fails until it ends. If its last step fails, the files are at
    the target and `HEAD` is not: the `GitCommandError` says so, and a
    plain `checkout` of the same ref completes the move.
  - Both errors carry `display`, a line with no path in it.
- **`wouldOverwrite(cwd, ref, { untrackedParents?, submodules? })`** →
  `OverwriteEntry[]`, sorted: what `checkout -f <ref>` or
  `reset --hard <ref>` would destroy, read without touching anything. Empty
  means safe. Route on `reason`:

  | `reason` | What is at `path` |
  | --- | --- |
  | `modified` | a tracked change, staged or not; a local edit to a file `ref` removes is one |
  | `submodule-modified` | a submodule whose checked-out commit moved or whose work tree holds changes (under untrusted mode, a moved commit only); `submodules: false` leaves it out |
  | `untracked`, `ignored` | a file or link in the way of a path `ref` tracks |
  | `untracked-parent`, `ignored-parent` | a real directory, above a path `ref` adds, that `HEAD` does not track; only the outermost is named. git writes into it without a word, so `untrackedParents: false` leaves it out |
  | `kind-change` | a file or link where a directory goes, a directory with untracked content where a file goes, or a parent of a removed path that is now a link or a file (`found` says which) |
  | `fold-collision` | a name the volume finds only under another spelling (`onDisk`) |
  | `unreadable` | a lookup failed other than by absence; never assumed safe |

  Every lookup is an `lstat` on the host, so no link is followed and the
  volume's own case and Unicode folding decide.
- **`raw(cwd, args, { stdin?, network? })`** (mutating) → `GitRawResult`
  (`stdout`, `stderr`, `exitCode`): one git subcommand this package has no
  member for, run through the same path as every member, so the pins,
  `withRunOptions`, untrusted mode, the timeout and redaction all apply. A
  non-zero exit is an answer, not a failure: read `exitCode`. It fails
  `GitCommandError` only when git could not be run, timed out, or the call
  was refused: `args[0]` must be a subcommand name (lowercase letters,
  digits and `-`), so an option of `git` itself (`-c`, `-C`, `--git-dir`)
  is refused before any spawn. Pass `network: true` for a subcommand that
  talks to a remote. Prefer a typed member when one exists: `raw` parses
  nothing and classifies nothing.

- **`GitShape`** — the exported interface behind `Git`'s tag. Two uses beyond
  the obvious: `Pick<GitShape, "mergeBase" | "nameStatus" | ...>` narrows a
  downstream service's dependency to exactly the methods it reads;
  `Layer.succeed(Git, fake)` accepts any `GitShape`-shaped object as a full
  test double — but a hand-written full `GitShape` stops type-checking each
  time the service grows a member, so build a whole double with
  `Git.makeTest`/`Git.layerTest` (below) and keep hand-written fakes to a
  `Pick`.
- **`Git.withRunOptions(options)(effect)`** — applies `GitRunOptions` to every
  spawn the wrapped effect makes: `env` (merged under the service's own pins, so
  the locale, prompt and askpass pins always win), `config` (entries passed as
  `GIT_CONFIG_COUNT`/`KEY_n`/`VALUE_n`, appended after any inherited
  `GIT_CONFIG_COUNT` entries, which survive) and `timeout` (replaces the 30 s
  per-run ceiling for the scope; a fetch, LFS download or submodule update of a
  real repository needs it), `forceKillAfter` (the grace between the first
  signal and `SIGKILL` for a run stopped by its timeout or an interrupt: every
  spawn carries five seconds, so a git that ignores `SIGTERM` cannot hold the
  call open; the inner scope wins), `unset` (variables removed from each spawn's
  inherited environment, such as a hook's `GIT_DIR` or `GIT_INDEX_FILE`; a key
  the spawn sets itself — a pin, a run option's own `env` entry, a `config`
  entry — is never removed) and `untrusted` (below). Nested calls merge, the
  inner winning; `unset` takes the union and `untrusted` is sticky.
  `Git.layerRunOptions(options)` installs the same options for a whole
  program as a layer. **Never `Effect.provide(context)` a context captured
  outside the scope** (`yield* Effect.context()` at startup, or under
  `layerRunOptions`) inside a `withRunOptions` scope: the run options travel in
  that context, so the captured ones replace the scope's for everything it
  wraps, `untrusted` included — it typechecks, runs, and the mode is silently
  off. No member needs a per-call provide; to provide one service, use
  `Effect.provideService`, which replaces that key alone. A per-call
  `GIT_SSH_COMMAND` outranks the ambient one and is still pinned to batch mode on
  a network member; a per-call `GIT_SSH` or `GIT_SSH_VARIANT` takes its ambient
  counterpart's rung. A locating read with `ignoreRepositoryEnv` drops `config` by
  design. Option forms: `clean` takes a double force (nested repositories),
  `branchDelete` a remote form, `submoduleUpdate` `force`/`depth`/`protocolVersion`.
- **The transcript** — every spawn emits one `Effect.logDebug` entry, invisible at
  the default level: `git <redacted argv>` annotated with the exit code and
  duration under the package's `effected.git.*` keys
  ([spans/git.md](spans/git.md) lists them), then a `stdout:` and a `stderr:`
  line for each non-empty stream giving its size as `<n bytes, m lines>`.
  **It never holds what git printed**: core's default loggers write a log line
  emitted inside a span to that span as an event, so the text would reach your
  trace. Under an `ActionLogger.step` it is the step's detail. For git's text,
  read the error's `stderr` or call `messageWithOutput()`.
- **No `effected.git.*` span holds what git printed.** Every `Git` member's span
  ends with an empty token in place of its value (a `show` or `revParse` answer is
  output) and with `Git.standIn(error)` in place of its error: a
  `GitCommandError` keeping `kind`, argv, `cwd`, `exitCode`, `access`, `reason`
  and `displayDetail`, with `stderr` emptied and no `detail`, `keys` or
  `workTree`, or a `SigningFailedError` with `stderr` emptied. Your caller still
  receives the real value and error. A span of your own that encloses a `Git`
  call ends holding whatever your code made of it, so veil it with
  `@effected/commands`' `OutputVeil` and `Git.standIn`
  ([run-combinators.md](commands/run-combinators.md) has the recipe):

  ```ts
  const readme = OutputVeil.unveiled(
    Effect.fn("Docs.readme")(function* (cwd: string) {
      const git = yield* Git;
      return yield* git.show(cwd, "HEAD", "README.md");
    }, OutputVeil.veil(Git.standIn)),
  );
  ```

- **Transport defaults — `ext::` and `fd::` refused where the caller hands
  in the address.** `clone`, `submoduleAdd`, `submoduleUpdate`, `remoteAdd`,
  `lsRemote`, `remoteHead` and the fetch members (`fetch`, `fetchAny`,
  `fetchRefspecs`, `fetchUnshallow`, the `commitsThatAdd` deepen rounds) pin
  `protocol.ext.allow=never` and `protocol.fd.allow=never` on every spawn,
  untrusted mode or not, as `GIT_CONFIG_COUNT` entries placed BEFORE run-option
  `config`'s. git's own default is already `never`, so this changes nothing
  unless your config allows either transport; then an `ext::` URL, whose text
  git runs as a command, fails `transport 'ext' not allowed`. **Opt back in
  through run-option `config`**: a later entry wins, so
  `Git.withRunOptions({ config: { "protocol.ext.allow": "always" } })` around
  the one call that needs it restores the transport. Under untrusted mode the
  mode's own `-c` pins win over that opt-in. `push`, `pull` and `lfsFetch`
  (configured remotes, or a program of their own) carry no pin.
- **Untrusted-repository mode — `GitRunOptions.untrusted`** neutralises what
  a repository's own configuration can make git run, on EVERY member, for a
  directory whose content (its `.git` included) is not trusted. It is not a
  sandbox. `true` re-reads what it needs before every spawn;
  `{ reuse: "scope" }` reads it once per scope (below); `false` or absent is
  off. Once on, a nested scope cannot switch it off. Before each spawn `Git`
  reads the work tree's root, the merged config with its scopes and the work
  tree's `.gitmodules`, then puts `-c` overrides in front of the argv plus
  `GIT_OPTIONAL_LOCKS=0`.
  Which overrides depends on the member's tier — the members whose TSDoc
  opens `Mutating:` are the writes:
  - **Every member, read or write, gets**: `core.fsmonitor=false`;
    `core.hooksPath=/dev/null` (no hook runs, `reference-transaction` on a
    fetch or merge and `post-merge` included); `protocol.ext.allow=never` and
    `protocol.fd.allow=never`; `log.showSignature=false`;
    `submodule.recurse=false` (a repository-set `true` makes `checkout`,
    `reset`, `restore`, `pull` and `push` recurse into each submodule, where
    the submodule's own config, such as a smudge filter, runs; a
    `recurseSubmodules` you pass still wins); `submodule.<name>.update` for
    every submodule the config or `.gitmodules` names, pinned to a mode (the
    value git would use when it is `checkout`, `rebase`, `merge` or `none`,
    else yours when that is a mode, else `checkout`), because git refuses the
    `!command` form only from `.gitmodules` and `submoduleUpdate` runs one set
    in the repository's own config; for each filter
    driver the repository's own (`local`/`worktree`, includes counted) config
    defines, its `clean`/`smudge`/`process` put back to YOUR config's value
    or emptied and `required` to yours or `false`; a repository-set
    `gpg.program` / `gpg.<format>.program` back to yours or git's default; a
    repository-set `remote.<name>.uploadpack` / `receivepack` that your
    config does not set replaced by git's default program (as the
    subcommand's own `--upload-pack` / `--receive-pack` flag, since git keeps
    the first value it reads and no `-c` can replace it); and a
    repository-set `core.gitProxy` neutralised with an empty
    `GIT_PROXY_COMMAND` (which skips your own `core.gitProxy` in that
    repository too; set `GIT_PROXY_COMMAND` in `env` and it is kept); a
    repository-set `core.alternateRefsCommand` (run through the shell on a
    fetch when the repository has `objects/info/alternates`) put back to
    yours or `true`, which only stops the fetch using the alternate's objects
    as a starting point; and `--no-recurse-submodules` on every `fetch` or
    `pull` spawn with no recursion flag of its own (`fetch`, `fetchAny`,
    `fetchRefspecs`, `fetchUnshallow`, `pull`, the `commitsThatAdd` deepen
    rounds), because a recursing fetch runs git inside each submodule under
    that submodule's own config. Pass `recurseSubmodules` (or
    `noRecurseSubmodules` to `fetchRefspecs`) and your choice stands.
  - **Reads additionally get** `diff.ignoreSubmodules=dirty` plus
    `submodule.<name>.ignore=dirty` for every submodule the config or
    `.gitmodules` names (`all` is kept), so `status` and the diffs never run
    git inside a submodule's checkout — a moved submodule checkout is still
    reported, changes inside its working tree are not. The read set covers
    the local reads (`status`, `workTreeState`, the diffs, `show`, `lsTree`,
    `lsFiles`, `ignoredFiles`, `log`, `commitInfo`, the ref reads, `aheadBehind`,
    `followState`, `repoRoot`, `commonDir`, `gitDir`, `treeIdentity`, `isShallow`,
    `submoduleStatus`, `submoduleState`, the config reads, `stashList`,
    `worktreeList`, `checkIgnore`, `sparseCheckoutList`, `defaultBranch`,
    `remoteUrl`, `version`) and the network reads `lsRemote` and
    `remoteHead`.
  - **Writes get the write-safe subset**: every override above except the
    submodule `ignore` pins, because a commit or a stash must see a submodule's
    changes. A driver YOUR global or system config defines (git-lfs
    installed globally) keeps your commands, so `add`, `commit`, `checkout`
    and a fast-forward still filter. **A driver only the repository's config
    defines is emptied on writes too** (git-lfs set up with
    `git lfs install --local` and not globally): `add`/`commit` stage raw
    working-tree content and `checkout`/`mergeFastForward` write blobs
    unsmudged — define the driver in your own config, or run those members
    outside the mode in a repository you trust.
  - **Neither covers**: `credential.helper`, `url.<base>.insteadOf` and
    `pushInsteadOf`, `remote.<name>.url`/`pushurl`, `http.*`,
    `remote.<name>.vcs`; `core.sshCommand` and `ssh.variant` (the service
    reads both to build its `GIT_SSH_COMMAND` pin, so a repository-set ssh
    command runs, in batch mode, on an ssh remote; a `GIT_SSH_COMMAND` you
    set wins); merge drivers, `core.editor`/`sequence.editor`, `diff.external`
    and textconv on a write that diffs; the configuration of a submodule a
    write recurses into because you asked it to (`submoduleUpdate`,
    `submoduleForeach`, a `fetch` or `pull` you passed a recursing
    `recurseSubmodules` — only the
    superproject's config is read, though the fixed pins reach every child
    git); the address `submoduleUpdate` with `init` clones a submodule from
    (`submodule.<name>.url` in the superproject's config, which the
    repository can rewrite after `submoduleInit` copied it from
    `.gitmodules`; only the `ext::`/`fd::` pins vet it, so compare it with
    `.gitmodules` before an update you do not trust); `submoduleForeach`'s own command and
    `lfsInstall`/`lfsFetch`'s git-lfs; an inherited `GIT_ALLOW_PROTOCOL` or
    `GIT_CONFIG_PARAMETERS`; a config changed between its read and the
    command; and `safe.directory` and system config, left alone.
  - **The object store answers for itself**: the mode sets
    `GIT_NO_REPLACE_OBJECTS=1`, points `GIT_GRAFT_FILE` at a path that
    cannot exist and pins `core.commitGraph=false`, on every member. A
    `refs/replace/` ref, an `info/grafts` line or a forged `commit-graph`
    file in the repository can otherwise make `revList`, `log`,
    `mergeBase` and `aheadBehind` answer a history the commits do not
    hold. A `GIT_GRAFT_FILE` or replace setting of your own is overridden
    under the mode.
  - **A moved work tree is refused**: a repository's own `core.worktree`
    moves its work tree anywhere, and git reads it before any `-c` pin
    applies, so a checkout or reset would write outside the directory you
    named. Every member fails with a `GitCommandError` of `kind: "refused"`
    and `reason: "work-tree-moved"` (route on that field; the work tree git
    found is the error's `workTree`, never part of its message), running nothing, when the work tree git found is not the directory
    holding the `.git` it discovered: outside the member's directory
    (`--is-inside-work-tree` answers `false`), or an ancestor of it
    (`core.worktree = ../..`, which a containment check alone admits). The
    root passes only when its `.git` is git's `--absolute-git-dir`, or a
    gitfile pointing at it, so a subdirectory, a submodule's checkout and a
    linked worktree still run; a directory with no work tree is not refused.
    A member run inside a gitdir (`.git/modules/<name>`) is. A `GIT_WORK_TREE`
    of yours in `env` names the work tree instead (refused unless it holds the
    member's directory), and a `GIT_DIR` of yours alone also admits the
    member's directory itself as the root. Both count the same whether set in
    run-option `env` or inherited from the process (a bare dotfiles repository,
    a hook's exported pair), since they are yours, not the repository's.

  A filter driver or submodule whose key holds `=` (`[filter "a=b"]`) is
  covered too: `-c` splits at the first `=`, so the mode writes that key as a
  `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_<n>` / `GIT_CONFIG_VALUE_<n>` entry
  appended after the entries already in force, so it wins and yours survive;
  both routes reach the git processes git starts itself. **Cost:** with
  `true`, up to three local discovery reads (`rev-parse --show-toplevel
  --absolute-git-dir --is-inside-work-tree`, the
  config with its scopes, the root's `.gitmodules`) precede every spawn,
  re-read each time so a changed config is never trusted; a failed discovery
  read fails the spawn it guards, closed. Measured on okfit's
  `sync --staged` over five files: 10 spawns became 40, the median run 0.76 s
  to 0.86 s.
- **Discovery reuse — `untrusted: { reuse: "scope" }`** turns the mode on
  exactly as `true` does and reads discovery once per `Git.withRunOptions`
  scope and repository root (okfit's 40 spawns back to about 13). Each new
  working directory still costs one `rev-parse --show-toplevel`; directories
  in one repository share an entry, two repositories never do. It is opt-in
  because the cache trusts the config read at the scope's first spawn until
  the scope ends — keep the scope as short as one command.
  - **Nesting only narrows.** A nested `{ reuse: "scope" }` starts its own
    empty cache; a nested `true` re-reads before every spawn; a nested scope
    that passes `false` or leaves `untrusted` out shares the enclosing cache.
  - **Any of the 50 mutating members** run in the scope clears the cache of
    its own scope AND every enclosing scope, after each of its own spawns and
    again when it ends, whether it succeeded or not. A failed discovery read
    caches nothing. Fibers in one scope share the cache; fills and clears run
    one at a time.
  - **`Git.layerRunOptions` refuses reuse at the type level** (its parameter
    takes a boolean `untrusted`), and a cast reuse value dies when the layer
    is built: a program-wide cache would trust a startup config for the life
    of a long-lived process such as a language server. Install `true` in the
    layer and wrap each command in `withRunOptions` with reuse.
  - **Not covered:** a config or `.gitmodules` changed during the scope by
    anything other than a `Git` member.

  `GitFixture.recordSpawns` (below) is how a test shows the mode is on.

```ts
import { Git } from "@effected/git";
import { Effect } from "effect";

const inspect = (checkout: string) =>
 Effect.gen(function* () {
  const git = yield* Git;
  return yield* git.workTreeState(checkout);
 }).pipe(Git.withRunOptions({ untrusted: true, unset: ["GIT_DIR", "GIT_INDEX_FILE"] }));
```

- **`GitCommand`** — pure, `cwd`-less constructors returning `GitInvocation`
  values (a core `ChildProcess.StandardCommand`, `redactedArgs`, and `scrub`,
  a closure masking the argv's exact secrets in any text — a closure so the raw
  secrets are no enumerable field a serializer could surface), inspectable
  without spawning. `GitCommand.headRef()` (`symbolic-ref --quiet HEAD`, the
  full refname, an unborn branch included) has no service member; `upstream`
  composes it. Nor does `GitCommand.gitPaths(paths)` (`rev-parse --git-path a
  --git-path b …`, one answer line per path), which `workTreeState` uses to
  locate git's state files. (`workingChanges` and `fetchAny` are `Git`
  methods with no matching constructor — each composes others.)
- **Errors** — `GitCommandError` (`args` are the REDACTED argv; plus
  `cwd`/`exitCode`/`stderr`/optional `detail` for an absorbed spawn failure or
  timeout, and optional `access`, below), `NotARepositoryError` (`cwd`),
  `UnknownRefError` (`ref`, `cwd`), `FileNotFoundError` (`path`, `ref`, `cwd`;
  `diffFile` only), `NonFastForwardError` (`push`), `MergeConflictError` /
  `DirtyWorktreeError` (`pull`, `stashPop`, `stashApply`; `DirtyWorktreeError`
  also `mergeFastForward`), `FastForwardRefusedError` and
  `OperationInProgressError` (`cwd`, `operation`; both `mergeFastForward`) and
  `ShallowHistoryError` (`commitsThatAdd`).
- **`GitCommandError.refusal`** — a getter: the `stderr` line that says why
  git refused, prefix kept, or `undefined` when none does (a timeout, a spawn
  failure, a pre-spawn refusal). With `access` set it is the line that reading
  came from: the first `fatal:`, `error:` or `ssh:` line that reads as it, else
  the first line of any shape that does (OpenSSH's unprefixed
  `git@host: Permission denied (publickey).`, GitHub's
  `ERROR: Repository not found.`, a `remote:` line). Otherwise it is the last
  `fatal:`, `error:` or `ssh:` line, passing over the trailers git prints after
  the cause when an earlier line qualifies (`fatal: Could not read from remote
  repository.`, `fatal: the remote end hung up unexpectedly`, and a submodule
  clone's `fatal: clone of '<url>' into submodule path '<path>' failed`); a
  `remote:` line is never picked under this rule. It reads the already-masked
  `stderr`. Use it for a one-line message instead of splitting `stderr`
  yourself.
- **`GitCommandError.access`** — why a remote refused access, read from git's
  `LC_ALL=C` stderr: `"authentication"` (credentials were demanded and none
  were usable, or an HTTP 401 or 403 — access denied reads like a missing
  credential; a 500 carries no `access`), `"not-found"` (the remote says the repository does not exist)
  or `"unreachable"` (the host could not be resolved or connected to). Set only
  on `clone`, the fetch members, `lsRemote`, `submoduleAdd` and
  `submoduleUpdate`, and absent for every other failure — a timeout, a spawn
  failure, and a **TLS failure** (a certificate git cannot verify, an
  intercepting proxy, a failed handshake: the host answered, and it is a
  configuration fault to fix, not a remote to report unavailable). It is a
  field, not a new error class, so an existing `catchTag("GitCommandError")`
  still sees every failure. It is as good as git's wording: a host that hides
  a private repository behind an authentication challenge (GitHub, for an
  anonymous `https` request) reads `"authentication"`, and an unknown remote
  NAME reads `"not-found"`. Every stderr line is read on its own, so a cause
  anywhere in the stream counts whatever git prints last; when lines
  disagree, `"authentication"` beats `"unreachable"` beats `"not-found"`. **No `Git` spawn ever prompts**: credentials,
  askpass and ssh `BatchMode` are pinned off, so a missing credential fails at
  once instead of waiting out the timeout.
- **`GitCommandError.display`** — a getter: the one line that is safe to
  show a person or return from a tool. It is built from the structured
  fields alone (the subcommand word, `exitCode`, `access`, `reason`) or is
  the member's own fixed sentence, and never holds `stderr`, `cwd`, a path
  or an argument. `stderr`, `detail` and `refusal` carry git's text, and
  `message` names the working directory and the redacted arguments: log
  them, do not print them to a caller you do not trust with them.
  `SigningFailedError.display` is the same for a signing failure. A checkout
  in an action prints `@effected/github-actions`' `Checkout.show(error)`
  instead, which is `display` for a `GitCommandError` and a safe line for
  every other checkout failure.
- **`message` never carries what git printed.** `GitCommandError.message` is
  `git <redacted argv> in <cwd> failed (exit N)`, with the `access` reading
  when set, or `git <argv> in <cwd>: <display>` when git did not run or its
  answer could not be used; an untrusted-mode refusal is its `display` alone.
  `SigningFailedError.message` is `could not sign the commit in <cwd>`.
  `messageWithOutput()`, on both, is the `message`, then `:` and a newline and
  the last 2000 characters of `stderr` (for `GitCommandError`, of `detail`
  when stderr holds no text): the same shape as `@effected/commands`'
  `CommandFailedError.messageWithOutput()`. Call it where you want git's text
  in a channel that is not a span event (a `Console` write, a report file),
  never in an `Effect.log*` line inside a span, which becomes a span event.

  ```ts
  // Log the failure; hand the caller the display line. An Effect log line inside a span
  // becomes a span event, so it carries `message`, never `messageWithOutput()`.
  Effect.catchTag("GitCommandError", (error) =>
    Effect.logError(error.message).pipe(Effect.andThen(Effect.fail(error.display))),
  );
  ```

## The pure git-config core

`GitConfig` and `Gitmodules` are a **format package living inside a host
package** — no subprocess, no `R`, usable from any pure context.

- **`GitConfig`** — a lossless git-config document model (text + structural
  index; `stringify` is byte-for-byte identity on an unmodified document), with
  `GitConfigSection` / `GitConfigEntry` / `GitConfigInclude` /
  `GitConfigDiagnostic` and the typed `GitConfigParseError` /
  `GitConfigEditError`. Semantics are **git-config, not generic INI**:
  case-insensitive section/key names, case-SENSITIVE quoted subsections, the
  deprecated `[a.b]` dotted form, multi-valued keys (`getAll`/`append`), the
  bare-`key` boolean shorthand, quoting/escapes/continuations, and
  `include`/`includeIf` surfaced by `includes()` but never resolved. Edits
  (`set`/`append`/`unset`/`unsetAll`/`addSection`/`removeSection`/
  `renameSection`) are text splices + re-parse, so git's own formatting
  survives. Malformed INPUT fails typed; a hand-built `GitConfig.make` over
  unparseable text dies as a defect.
- **`Gitmodules`** — the typed `.gitmodules` view over it: `GitmodulesEntry`
  (`name`/`path`/`url` plus optional `branch`/`shallow`/`update`/`ignore`/
  `fetchRecurseSubmodules`), `fromConfigResult`/`parseResult`/`parse`, the
  `FromString` codec, canonical `stringify`, and entry-level mutation statics
  (`setUrl`/`setPath`/`setBranch`/`setShallow`/`add`/`remove`/`rename`) that
  compile into `GitConfig`'s surgical edits, so a mutated `.gitmodules` keeps
  its formatting. `update` stays a raw string deliberately (git accepts
  `!command` values).

## `GitRemote` — remote addresses, parsed verbatim

`GitRemote.parse(raw)` → `Option<GitRemoteForm>` (`None` only for a blank
string; total and linear) classifies an address the way git does: a
`<transport>::<address>` first (`GitRemoteTransport`, its `address` parsed
once more, never as a second transport), then any `://` (`GitRemoteUrl`:
`scheme`, `user?`, `host`, `port?`, `path`), then a `:` before any `/`
(`GitRemoteScp`: `user?`, `host`, `path` — so `github:o/n` is scp with host
`github`, and a Windows `C:/repo` is scp with host `C`, exactly as git reads
them), else `GitRemotePath`. Parts are **verbatim** — no lowercasing, no
`.git` stripping, no shorthand expansion — and `GitRemote.format` inverts
`parse`, with one exception: **a URL's password is never retained**. A URL's
userinfo ends at the LAST `@`, stricter than git's own credential parser, so a
password holding `@`, `/`, `?` or `#` is consumed whole; the accepted cost is
that an `@` in a URL path is read as userinfo and the host is lost.
`GitRemote.repositoryPath(remote)` is the display path (`o/n` for both
`https://github.com/o/n.git/` and `git@host:o/n.git`) — not a canonical key:
case is untouched and the host is dropped.

**`GitRemote.identity(remote, { foldCase?, minSegments?, strict? })`** →
`Option<GitRemoteIdentity>` is the canonical key for "same repository"
(`host/path`: host lowercased, `www.` dropped before a known forge, user and
port dropped, leading and trailing `/`s and `.git` suffixes stripped; `None`
for a path form, a non-network scheme, or a host that cannot make a clean key —
empty, holding `/`, an unbracketed `:` or a stray bracket, or an unbracketed
host with an empty dot-separated label such as `.`, `a..b`, `.x.com` or
`x.com.`, so every key a URL gives feeds back into `parseIdentity` as the same
key). `minSegments` gives `None` for a path with fewer `/`-separated segments
(with `2`, `https://host/a` has no identity) and throws a `RangeError` for a
value that is not a non-negative integer — bad wiring, not input. `strict:
true` refuses decorated text instead of normalising it: an empty path segment
(`host//a/b`, or more than one trailing `/`), a name that is only `.git`, a
name ending in more than one `.git`; one trailing `.git` is still stripped.
One trailing `/` on a URL or scp form (`https://github.com/a/b/`,
`git@host:a/b/`) is accepted, as git accepts it, and so is one on scheme-less
`host/path` text (`github.com/o/n/`, `[::1]/a/b/`); `parseIdentity` still
refuses one on shorthand (`owner/name/`). Without either
option the result is the default normalisation. `foldCase` is `"known-hosts"` (default: the path is
lowercased only on `github.com`, `gitlab.com` and `bitbucket.org`) or
`"always"` (lowercased on every host, for a key such as a config key that
must not differ by case). `GitRemote.equals(a, b)` (dual) asks whether two
remotes have one key, under the default `foldCase`. `identity` takes an
optional second parameter, so wrap it in a lambda rather than passing it
point-free: `remotes.map(GitRemote.identity)` hands `map`'s index in as
`options` and is a type error — write `remotes.map((r) => GitRemote.identity(r))`.

**`GitRemote.sameRepository(self, that, options?)`** (dual, over text) is
`equals` for two addresses held as strings: both have a `parseIdentity` under
the same `GitRemoteParseIdentityOptions` and the keys are equal, so with
`defaultHost: "github.com"` the shorthand `o/n` matches
`git@github.com:o/n.git`. Use it for "origin must be the configured
repository" when the configured value is text and may be shorthand, instead
of parsing both sides and comparing by hand. A local remote has no identity
and matches nothing, itself included; ask `sameLocal` instead.

**`GitRemote.credentials(text)`** → `GitRemoteCredentials { user?,
userIsSecret, hasPassword, query?, fragment?, strayUserinfo, hasCredential }`:
every place an address held as text can carry a credential, read before
`parse` drops the password. `userIsSecret` is `false` only for the ssh family
(`ssh://`, `git+ssh://`, `ssh+git://`, the scp form `git@host:o/n`), where the
user is a login name; on any other scheme a user is how a token is written
(`https://ghp_x@github.com/...`). `hasPassword` is any `:` in a URL's userinfo.
`query`/`fragment` are a URL form's only (git reads `?` and `#` literally in
scp and path forms). `strayUserinfo` is userinfo-shaped text git does not read
as userinfo but `redact` masks anyway (`u:s3cret@host:repo`,
`https:/u:tok@h/r`). **Check `hasCredential` before committing a remote to a
file** (a config, a lockfile, a manifest): comparing `format(parse(text))` with
the text catches a password only, and misses a token in the user, a query
token and stray userinfo. Pure and total; blank text carries nothing.

```ts
import { GitRemote } from "@effected/git";

GitRemote.credentials("git@github.com:o/n.git").hasCredential; // false
GitRemote.credentials("https://ghp_x@github.com/o/n").userIsSecret; // true
GitRemote.sameRepository("https://github.com/o/n", "git@github.com:O/N.git"); // true
GitRemote.sameRepository("o/n", "https://github.com/o/n.git", { defaultHost: "github.com" }); // true
```

**`GitRemote.parseIdentity(text, { defaultHost?, foldCase?, minSegments?, strict? })`** →
`Option<GitRemoteIdentity>` is the key of text written in a config file,
where repositories appear in forms git does not accept as a network remote:
a remote (exactly `identity`'s answer for what `parse` reads), a bracketed
`[::1]/a/b`, scheme-less `host/path` (`github.com/o/n`, recognised by a `.`,
`:` or bracket in the first segment), or shorthand on `defaultHost` (`None`
without one). **A shorthand is exactly `owner/name`**: two segments once
stripped, so `a`, `a/b/c` and `localhost/o/n` give `None`. A host-looking first
segment that is not a clean host (`.`, `a..b`) gives `None` and never falls
back to shorthand. Every `identity` rule, `minSegments` and `strict` included,
applies to every reading. A key round-trips:
`parseIdentity(key, options)` gives the key back when its host holds a `.` or
is bracketed. Blind spot: a dotless host written scheme-less (`localhost/o/n`)
reads as a shorthand owner, so write such a host as a URL. Text starting `/`
is a local path and gives `None`; the input is not trimmed.

**Local remotes.** `GitRemote.equals` answers `false` for every local remote,
because spelling says nothing about which directory a path names.
`GitRemote.localPath(remote)` → `Option<string>` is the path git reads: a path
form verbatim, or a lowercase `file://` URL's path percent-decoded (the host
ignored), `None` for anything else; it touches nothing and resolves nothing.
**`GitRemote.sameLocal(self, that, { base? })`** →
`Effect<boolean, PlatformError, FileSystem | Path>` asks whether two local
remotes name one directory: each path is made absolute against `base`
(default the process working directory; pass the repository's working
directory for a remote read from its config) and resolved with
`FileSystem.realPath`, so `../r.git`, `/srv/r.git/`, `file:///srv/r.git` and a
symlinked spelling compare equal. A path that does not exist falls back to its
nearest existing ancestor's real path plus the rest; a non-local remote is
`false` with no IO. It compares directories, not repositories (`/srv/r` and
`/srv/r.git` differ) and case exactly; it fails only on a resolution failure
other than `NotFound`.

**`GitRemote.redactText(text)`** masks every credential in free text that
holds remote addresses — a log line, an error message, git's stderr — token
by token (split on whitespace and quotes, delimiters kept): a URL carrying
userinfo or a query goes through `redact`, everything else through the
form-independent backstop, so a mistyped credential URL is masked too. It is
the same scrub every `GitCommandError.stderr` gets. A password holding a space
or quote is only partly masked; a well-formed URL percent-encodes those.

**`parse` does not trim; trim first unless the value came through git.**
Whitespace is part of the address to git too (`" https://h"` fails with
`protocol ' https' is not supported`), so `" https://h/o/n.git "` parses as
scheme `" https"` with `repositoryPath` `"o/n.git "`. `Git.remoteUrl`,
`configGet`, `GitConfig` and `Gitmodules` already hand over trimmed values.

## `GitRef` — ref names, validated without git

`GitRef` checks branch names, tag names and full refnames by git's own
`refs.c` rules, with no spawn: `GitRef.isBranchName` / `branchNameProblem`
(the answer `git check-ref-format --branch` gives: a leading `-` and `HEAD`
refused, then checked under `refs/heads/`, so `main` and `@` are valid),
`isTagName` / `tagNameProblem` (the same rules under `refs/tags/`), and
`isRefName` / `refNameProblem(name, { allowOneLevel? })` (a full refname: `@`
alone and, without `allowOneLevel`, a one-component name are refused). Each
`*Problem` answers `Option<GitRefProblem>`, the first rule git would hit — a
closed union (`"empty"`, `"whitespace-or-control"`, `"double-dot"`,
`"forbidden-char"`, `"at-brace"`, `"empty-component"`,
`"component-leading-dot"`, `"component-lock-suffix"`, `"trailing-dot"`,
`"leading-dash"`, `"head"`, `"lone-at"`, `"one-level"`) to switch over;
`GitRef.describe(problem)` is a clause to follow the name in a message.
`GitRef.BranchName` and `GitRef.TagName` are checked `Schema.String`s, not
brands, for a config field. Validate a branch from config with these before
handing it to `clone` or `submoduleAdd` rather than waiting for git's refusal.

The same rules ship as reusable filters, **`GitRef.branchNameCheck`** and
**`GitRef.tagNameCheck`** (`SchemaAST.Filter<string>`), to `.check()` onto a
string schema of your own when the field needs other checks or annotations
first: `Schema.String.annotate({ title, description, examples }).check(GitRef.branchNameCheck)`.
Annotations survive into `Schema.toJsonSchemaDocument` output both ways — on
your string before the check, or with `.annotate` on `GitRef.BranchName` /
`TagName` (or on any schema checked with the filter) after it. That works
because each filter declares the "constraint omitted" JSON Schema fragment,
`toJsonSchema: () => [{}, true]`: git's rules have no JSON Schema form, and a
filter with no `toJsonSchema` is dropped from the document together with every
annotation placed on it — `.annotate` on a checked schema writes to its LAST
check. The filters carry no `title` of their own, so they never collide with
yours; the failure message names the rule broken.

## `GitFile` — the `.git` pointer file, parsed without git

`GitFile.parseResult(text)` → `Result<GitFile, GitFileParseError>` (and
`GitFile.parse`, the spanned `Effect` form) reads the `gitdir: <path>` file a
linked worktree or a submodule has in place of a `.git` directory, by git's
own rules: the text must begin with exactly `gitdir:` and one space, only trailing `\n`/`\r`
are removed (spaces belong to the path), a NUL ends the path, and
`GitFileParseError.code` is `"InvalidFormat"` or `"NoPath"`, git's two
refusals. `gitdir` is the pointer as written, relative or absolute; resolving
it against the file's directory, and any confinement check, is the caller's.
No spawn, no filesystem — the fit for a code path that must not run git.

**Credentials elsewhere are kept**: a token used as the URL user, a token in a
query, whatever git reads as an scp path. `GitRemote.redact(remote)` masks
every such position as `<redacted>` — the user, a URL query, an invalid scheme,
anything that could be userinfo before the last `@` in an scp or path form, and
a transport's unknown scheme — and re-parses, so the redacted form can come
back as a different form. **Anything that logs or annotates a remote URL —
`remoteUrl` and `configGet` answers included, which carry it raw — passes it
through `GitRemote.redact` first.**

## The redaction policy — argv and stderr

Every `GitCommand` constructor returns a `GitInvocation`: the spawnable command
**plus `redactedArgs`**, the same argv with every sensitive positional masked.
The mask lives on the pure constructor because that is the one place that knows
which positionals are sensitive:

- `configSet`'s value is masked wholesale as `<redacted>` (a config value can
  be a secret).
- URL positionals (`fetch`, `fetchUnshallow`, `lsRemote`, `push`, `pull`,
  `submoduleAdd`, `submoduleSetUrl`, `remoteAdd`, `remoteSetUrl`) go through
  `GitRemote.redact` when they parse as a URL (transport-prefixed included);
  every other form goes through a form-independent backstop that masks
  whatever could be userinfo before the last `@`, so a typo'd credential URL
  (`https:://u:tok@h/r`) is masked too. A plain remote name, a credential-free
  URL and `git@host:path` pass through untouched; an `@` in a URL path
  over-masks, by design.

Only `redactedArgs` is persisted into `GitCommandError.args`, and `message`
renders that redacted vector, a pre-spawn guard refusal included. The stored
`GitCommandError.stderr` (and `detail`) is masked too: first the invocation's
`scrub` (each exact secret of three characters or more), then the same backstop
token by token; classification reads the raw stream. These masks are a
backstop, not a licence to log raw URLs yourself — use `GitRemote.redact`. The second half of the policy: span
annotations carry stable identifiers only (`cwd`, refs, keys, paths, remote
names), never config values and never URLs. A constructor with no sensitive
positional produces element-wise identical raw and redacted argvs.

## Usage

Composing several read methods into a domain diff, mapping the typed errors
onto a caller's own error type:

```ts
import type { GitCommandError, GitShape, NotARepositoryError, UnknownRefError } from "@effected/git";
import { Git } from "@effected/git";
import { Effect, Option } from "effect";

type GitFailure = GitCommandError | NotARepositoryError | UnknownRefError;
const toDiffError =
 (command: string, cwd: string) =>
 (e: GitFailure): DiffError =>
  new DiffError({ command, cwd, reason: e.message });

// Narrow the dependency to exactly the reads this function needs.
type GitReads = Pick<GitShape, "defaultBranch" | "mergeBase" | "nameStatus" | "untrackedFiles">;

const diffAgainstBase = (git: GitReads, cwd: string, explicitBase?: string) =>
 Effect.gen(function* () {
  const base = explicitBase ?? (yield* git.defaultBranch(cwd)).pipe(Option.getOrElse(() => "main"));
  const mergeBaseSha = yield* git.mergeBase(cwd, base, "HEAD").pipe(Effect.mapError(toDiffError("merge-base", cwd)));
  const changed = yield* git
   .nameStatus(cwd, { base: mergeBaseSha })
   .pipe(Effect.mapError(toDiffError("diff --name-status", cwd)));
  const untracked = yield* git.untrackedFiles(cwd).pipe(Effect.mapError(toDiffError("ls-files", cwd)));
  return { mergeBaseSha, changed, untracked };
 });
```

Branching on the new typed errors — the whole reason they exist is that a
consumer branches on them, so publish-with-retry reads as a `catchTag`:

```ts
import { Git } from "@effected/git";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Effect } from "effect";

const publish = (cwd: string) =>
 Effect.gen(function* () {
  const git = yield* Git;
  yield* git.commit(cwd, "chore: release", { all: true });
  yield* git.push(cwd, { forceWithLease: true }).pipe(
   // A moved remote (or a failed --force-with-lease lease) is typed, not stringly.
   Effect.catchTag("NonFastForwardError", () =>
    Effect.gen(function* () {
     yield* git.pull(cwd, { rebase: true });
     yield* git.push(cwd, { forceWithLease: true });
    }),
   ),
  );
 }).pipe(Effect.provide(Git.layer), Effect.provide(NodeServices.layer));
```

Mounting a checkout and refreshing it only when that is safe — an
unavailable remote is a warning, not a crash, and a checkout with local work or
a diverged branch is left alone:

```ts
import { Git } from "@effected/git";
import { Effect } from "effect";

const refresh = (cwd: string) =>
 Effect.gen(function* () {
  const git = yield* Git;
  yield* git.fetch(cwd, { ref: "main" });
  const state = yield* git.workTreeState(cwd);
  const clean = !state.staged && !state.unstaged && !state.conflicted;
  if (!clean || state.upstream === undefined || state.upstream.ahead > 0) return "left alone";
  yield* git.mergeFastForward(cwd, state.upstream.name);
  return "fast-forwarded";
 }).pipe(
  Effect.catchTag("FastForwardRefusedError", (error) => Effect.succeed(`left alone: ${error.histories}`)),
  Effect.catchTag("GitCommandError", (error) =>
   error.access !== undefined ? Effect.succeed(`remote unavailable: ${error.access}`) : Effect.fail(error),
  ),
 );
```

Resolving `Git` once and re-injecting it as a fixed value keeps the platform
requirement in one place — the dependent service's layer carries `Git.layer`'s
`ChildProcessSpawner | FileSystem | Path`, discharged exactly once, at the
outermost edge:

```ts
import { Git } from "@effected/git";
import type { FileSystem, Path } from "effect";
import { Context, Effect, Layer } from "effect";
import type { ChildProcessSpawner } from "effect/process";

class Diff extends Context.Service<Diff, { readonly run: (cwd: string) => Effect.Effect<string> }>()("Diff") {}

const DiffLive: Layer.Layer<
 Diff,
 never,
 ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Path.Path
> = Layer.effect(
 Diff,
 Effect.gen(function* () {
  const git = yield* Git;
  return { run: (cwd: string) => git.revParse(cwd, "HEAD").pipe(Effect.orElseSucceed(() => "unknown")) };
 }),
).pipe(Layer.provide(Git.layer));
```

## Testing machinery

**`Git.makeTest(overrides?)` / `Git.layerTest(overrides?)` are shipped.** Every
member a test did not stub **dies** naming itself (`Git.makeTest: show() was
called but not stubbed`) — no member here has an honest default, and a
fabricated answer would leak into consumer logic as fact. Stub only what the
test exercises; hand-enumerating the whole `GitShape` breaks on every growth of
the service.

```ts
const TestGit = Git.layerTest({ revParse: () => Effect.succeed("abc123") });
```

**`Git.makeNotARepository(overrides?)` / `Git.layerNotARepository(overrides?)`
are the service as `Git.layer` behaves in a directory that is not inside a
repository**, for a test of code that must cope there. An unstubbed member
does not die by default; it fails as live git does, with the same error class
and fields, and every error carries the `cwd` the call was given:

- **`NotARepositoryError`** from every member that needs a repository and is
  not listed below: `repoRoot`, `status`, `revParse`, `log`, fetch, push, pull
  and the whole mutating tier, the diff reads (`changedFiles`, `nameStatus`,
  `unstagedChanges`, `stagedChanges`, `workingChanges`), the config writes,
  unset and section edits with no `file`, `configGet` / `configList` with
  `scope` `"local"` or `"worktree"`, and `hashObject` with `write: true`.
  One `Effect.catchTag("NotARepositoryError", ...)` covers all of them.
- **`treeIdentity` answers `Option.none()`.**
- **Dies, naming the member,** where the live answer depends on more than the
  directory: `version`, `raw`, `init`, `clone`, `lsRemote`, `remoteHead`,
  `lfsInstall`, `lfsFetch`, `apply`, `applyReport`, `diffFile`, `hashFile`,
  `hashObject` without `write`, `configGetAll`, `configListWithScope`,
  `configGet` / `configList` at any other scope, and the config writes given a
  `file`.

`overrides` replace members by name, so stub the ones that die:

```ts
const OutsideGit = Git.layerNotARepository({ configGet: () => Effect.succeed(Option.none()) });
```

**A scripted `ChildProcessSpawner` under the live `Git.layer` must answer
with git's real stderr, not a bare exit code.** The package classifies a
failure once, by matching stderr text, so the exit code alone does not
pick the typed error. `refExists(cwd, "HEAD")` on an unborn branch answers
`false` only when the script returns `fatal: Not a valid object name HEAD`
with exit 128. A bare `{ exit: 128 }` reads as an unclassified
`GitCommandError` and fails the member. Copy the stderr from a real run of
the same command (`git -C <repo> <args>; echo $?`) into the script.

**`GitFixture` (from `@effected/git/testing`) is the real-git counterpart** for
code that clones, fetches, pushes or mounts a checkout. Everything spawns a
real `git` (2.32 or later) on a POSIX host.

- `GitFixture.env` — the isolated environment as plain variables: global and
  system config ignored, a fixed author, committer and date (so a commit's SHA
  depends only on its content), prompts off, `LC_ALL=C`, proxies cleared, an
  ssh that reads no host config, and `GIT_CONFIG_COUNT` entries
  (`protocol.file.allow=always` — in the environment so it reaches a
  submodule add's internal clone — no signing, `main` as the initial branch).
  **Only the `file` transport is allowed** (`GIT_ALLOW_PROTOCOL=file`, which
  git reads before any `protocol.<name>.allow`), so a probe never reaches the
  network: a remote the code under test derives by mistake (a bare
  `owner/name` expanded to `https://github.com/owner/name`) fails
  `transport 'https' not allowed` instead of cloning from GitHub. A suite
  that must talk `http` or `ssh` to a loopback server widens it with
  **`GitFixture.runOptionsWith({ allowProtocol })`** (`GitFixtureOptions`):
  a list (`["file", "http"]`), or `"any"` to set none and unset an inherited
  one so git's own `protocol.<name>.allow` rules apply. An empty entry, or
  one holding `:` or whitespace, throws a `RangeError`. Bind the resulting
  layer to a `const` once:
  `Layer.mergeAll(Git.layer, GitFixture.layerWith({ allowProtocol: ["file", "http"] }))`.
  **`env` is the fixture's variables alone: it fixes identity and date as
  well as isolating, and it removes nothing**, so `{ ...process.env,
  ...GitFixture.env }` inside a git hook still carries the hook's `GIT_DIR`
  and `GIT_INDEX_FILE`, and the setup git answers for the hook's repository.
- `GitFixture.envOver(base)` — a whole environment for a git process the test
  starts itself: `base` (usually `process.env`, `undefined` entries dropped)
  with git's repository variables and the host's ssh, transport, editor,
  pager, template and exec-path overrides removed, then `GitFixture.env` over
  it: the same removal `runOptions`, `layer` and `layerIsolated` apply to
  `Git`'s own spawns. `envOver(base, { strict: true })` also drops every
  other inherited `GIT_*` variable (`GIT_TRACE`, `GIT_CURL_VERBOSE`) and
  every proxy variable in any case, keeping only what `GitFixture.env` sets.
- `GitFixture.runOptions` (for `Git.withRunOptions` around one effect) and
  `GitFixture.layer` (`Git.layerRunOptions(GitFixture.runOptions)`, composed
  beside `Git.layer`) hand that environment to `Git`, with git's repository
  variables unset, so a suite run from inside a git hook still answers for
  the fixture's repositories. `Git`'s own pins still win.
- **The real `Git` layer's processes inherit the test process's environment.**
  Under `Git.layer` alone they read the developer's global and system config
  and the default excludes and attributes files, so an `untracked` or
  `checkIgnore` answer, and a report stored from it, changes from machine to
  machine. `GitFixture.layer` turns all of them off. `GitFixture.layerIsolated`
  is the same environment with `HOME` and `XDG_CONFIG_HOME` at a scratch
  directory it creates and removes with its scope (needs `FileSystem`, and
  fails with `PlatformError` when the directory cannot be made):
  `Layer.mergeAll(Git.layer, GitFixture.layerIsolated).pipe(Layer.provideMerge(NodeServices.layer))`.
  It carries the whole fixture environment: the fixed identity and date, and
  the `file` transport alone, so code that clones over `https` is refused.
  **Never `Layer.mergeAll(GitFixture.layerIsolated, Git.layerRunOptions({ env }))`
  to add run options of your own**: both are built from the same ambient run
  options and provide one value for one key, so one silently replaces the other
  (the extra `env` is lost, or the isolation is) and nothing fails.
  `GitFixture.layerIsolatedWith({ env, config, timeout, forceKillAfter, untrusted, allowProtocol, globalConfig, unset })`
  installs both in one layer and keeps the isolation: a key `GitFixture.env`
  sets keeps the fixture's value over an `env` entry of the same name, `unset`
  joins the fixture's, `config` is appended after the fixture's own, and
  `untrusted` takes no `reuse`. Each call builds a layer with its own scratch
  home, so bind it to a `const` once per suite. The other composition is
  `Git.layerRunOptions({ env }).pipe(Layer.provide(GitFixture.layerIsolated))`,
  which merges.
- `GitFixture.outsideRepository` is a scoped directory outside any repository,
  for a test of what code does where git finds none (needs `FileSystem` and
  `Path`): `{ root, cwd, runOptions }`, an empty `cwd` inside a temporary `root`
  and `runOptions` with `GIT_CEILING_DIRECTORIES` set to `root` (and `HOME` and
  `XDG_CONFIG_HOME` there too), so git started in `cwd` never walks up into a
  repository holding the temporary directory. `root` is a physical path. Hand
  `runOptions` to `Git.withRunOptions`; it is a value, not a layer, because the
  directory exists only inside the scope that made it.
- **Strict untrusted mode refuses every fixture remote.** Under
  `untrusted: true` (`repositoryConfig: "refuse"`, the default) a
  repository's own `remote.<name>.url` must be a network address (`https`,
  `http`, `ssh`, `git` or scp-like), so a clone of a `LocalRemote`, whose
  origin is a `file://` URL, is refused: `kind: "refused"`,
  `reason: "repository-config"`, with `remote.origin.url` in `keys`.
  `repositoryConfig: "pin"` does not apply that rule. The mode also spawns
  with `GIT_PROTOCOL_FROM_USER=0`, which refuses a `file` fetch unless
  config allows it outright. Ask the fixture for a network-looking remote
  instead of writing the rewrite yourself:
  `GitFixture.makeRemote(dir, files, { network: true })` also answers
  `networkUrl` (`https://example.invalid/<name>.git`) and `globalConfig`, a
  fixture-owned user-scope file holding only
  `url."<remote.url>".insteadOf = <networkUrl>` and
  `protocol.file.allow = always`. Clone `networkUrl` under
  `GitFixture.layerWith({ globalConfig })`, which points `GIT_CONFIG_GLOBAL`
  at the file; `GitFixture.layer` keeps it at `/dev/null`, so the same clone
  fails there with `transport 'https' not allowed`. The file is removed with
  the remote's scope, so provide the layer to the test's program after the
  remote exists:

  ```ts
  const remote = yield* GitFixture.makeRemote(dir, files, { network: true });
  yield* Git.withRunOptions(git.clone(dir, { url: remote.networkUrl, directory: "checkout" }), {
    untrusted: true,
  }).pipe(Effect.provide(GitFixture.layerWith({ globalConfig: remote.globalConfig })));
  ```

  A CLI the test spawns needs only `GIT_CONFIG_GLOBAL=<remote.globalConfig>`:
  the file's own `protocol.file.allow` line carries it past
  `GIT_PROTOCOL_FROM_USER=0`.
  In a test of a refusal, route on its `reason` and `keys`, never its
  message.
- `GitFixture.makeRemote(dir, files, { name? })` → `LocalRemote` (scoped):
  a bare `<dir>/<name>.git` on `main` seeded with `files`, reached by its
  `file://` `url`; `seedHead`, `head(branch?)`, and `push(files, message,
  { branch?, remove? })`, which commits and pushes and answers the new SHA
  (concurrent pushes run one at a time). `push` commits on the fixture's own
  copy of the branch, so it is refused once anything else has pushed there.
  For "the remote moved under us" (a person pushed to the pull request's
  branch, the base advanced) use `advance(branch, files, message,
  { remove? })`: it commits on top of whatever the branch holds in the bare
  repository now and answers the new SHA, failing `"git-failed"` for a
  branch the remote lacks. Both the bare repository and its
  seed work tree are removed when the scope closes. A file key that is
  absolute or climbs out dies as a defect.
- `GitFixture.git(cwd, args)` runs fixture setup git under the same
  environment — never for the code under test. It answers stdout trimmed
  at the end; `GitFixture.gitBytes(cwd, args)` answers it as the bytes git
  wrote, for a byte-exact comparison (`cat-file blob`, a binary patch). Setup failures are typed
  `GitFixtureError` (`code`: `"git-failed"`, `"io-failed"`,
  `"empty-commit"` for a push that would change nothing — its message and its
  `branch` field name the branch pushed to — or `"trace-unreadable"` from
  `recordSpawns`). Its `message` names the step and directory, never what git
  printed: a `"git-failed"` step's `stderr` and a `"trace-unreadable"` step's
  decode failure come through `messageWithOutput()`. The `GitFixture` and
  `LocalRemote` spans end with stand-ins as `Git`'s do.
- `GitFixture.recordSpawns(effect, { config? })` → `[result, spawns]`: runs
  `effect` and records every git process its `Git` members spawn, git's own
  children included, from git's trace2 event stream (`GIT_TRACE2_EVENT` into a
  temporary file, set as a run option, so it composes with `GitFixture.layer`
  and with `untrusted`). Each `GitSpawn` is `{ argv, child, config, cwd,
  command }`. `cwd` is the directory the process started in: exact for a
  `Git` member's own spawn (the `cwd` it was called with, as passed), derived
  best-effort for a child (the parent's worktree as git reports it, a real
  path, so `/var/...` reads `/private/var/...` on macOS, joined textually with
  the `cd` git started the child with; a child started through a shell or a
  non-git program is reported where that program started). `command` is the
  executable trace2's `cmd_path` reports where the build reports one, else
  `argv[0]` as run, so on a host whose git reports no path a member's own
  spawn reads `git`. `child`
  is true for a process git started itself (whose argv carries no `-c` pair —
  git hands those down in `GIT_CONFIG_PARAMETERS`), and `config` lists the
  effective entries (`{ scope, key, value }`, last one in force) of the keys
  `options.config` names as trace2 `configParams` patterns (`core.fsmonitor`,
  `submodule.*.ignore`). Assert untrusted mode on a member that never reaches
  a vector (`lsFiles`, `show`, `log`) by finding `core.fsmonitor=false` in
  each non-child spawn's argv, with an unwrapped call as the control; a `=` key
  the mode writes through `GIT_CONFIG_COUNT` shows in no argv, so name it in
  `config`. Only `Git` members' spawns are seen (`GitFixture.git` is not), and
  a failure of `effect` loses them — record `Effect.exit(effect)` to keep
  them. Requires `FileSystem`.
- `GitFixture.recorder()` → `GitRecorder`, a recording `Git` double for "member
  X was not called" assertions: `wrap(git)` wraps every function-valued member
  of a shape (`Layer.succeed(Git, recorder.wrap(Git.makeTest({ ... })))`, so a
  member added to `GitShape` later is recorded with no edit), and `layer`
  (`Layer<Git, never, Git>`) wraps the `Git` it is given
  (`recorder.layer.pipe(Layer.provide(Git.layer))`). Each call appends a
  `GitCall` (`{ member, args }`) when its effect RUNS, not when the member is
  called, so an effect built and never run leaves no trace; read `calls`,
  `callsTo(member)` and `called(member)`, and `clear()` to forget. Each
  `recorder()` is fresh. **Provide the layer at the OUTERMOST composition**,
  over the `Git` layer itself: layers memoize, so a nested `Effect.provide` of
  a layer that depends on `Git` (the code under test's own service layer)
  reuses the outer, already-built instance that captured the unwrapped `Git`,
  and the recorder stays empty while an absence assertion passes for the wrong
  reason. Pair every `called(...) === false` with a positive `called` on a
  member the program must reach, so an unwired recorder fails the test.
- `GitFixture.recorder({ members })` (`GitRecorderOptions`) records only the
  members named; every other member runs unwrapped and leaves no trace, so a
  program's incidental `remoteUrl` reads need no filtering before an
  assertion on `calls`. An empty list throws a `RangeError`, and so do
  `called` and `callsTo` on a member outside it, which would otherwise answer
  "not called" for a member never watched.
- `recorder.layerTest(overrides)` is `Git.layerTest(overrides)` with every call
  recorded: a counting double in one line. Each stub keeps its member's type,
  so `lsFiles: () => Effect.succeed([])` needs no cast and no stub pushes into
  an array itself; build a non-empty answer with `LsFilesEntry.make`. An
  unstubbed member still dies naming itself, after its call is recorded.
- `GitFixture.layerWith({ beforeSpawn })` (`GitFixtureLayerOptions`) is the
  spawn seam: `beforeSpawn(argv)` is an `Effect<void>` run just before each git
  process a `Git` member starts, for testing compare-then-act code with no
  timing (write a file or move a ref after the member compared, before it
  acts). `argv` is what the process starts with after `git`, unredacted, with
  the `-c` pairs the service adds first, so match `argv.includes("commit")`,
  never `argv[0]`. It needs no wrapped spawner: compose it beside `Git.layer`,
  or provide it to one test's program over a `Git` built once. It is called for
  untrusted mode's discovery reads too and never for `GitFixture.git`. A
  failing step is a defect of the member's call, so `Effect.orDie` a
  `FileSystem` write inside it. Count the calls that matched and assert the
  count, so a step that never ran fails the test. `runOptionsWith` does not
  take it, and a nested `layerWith` replaces the outer step.

  ```ts
  let moved = 0;
  const beforeSpawn = (argv: ReadonlyArray<string>) =>
    argv.includes("commit")
      ? Effect.orDie(fs.writeFileString(path.join(dir, "late.txt"), "late\n")).pipe(
          Effect.andThen(Effect.sync(() => { moved += 1; })),
        )
      : Effect.void;
  yield* commitIfClean(dir).pipe(Effect.provide(GitFixture.layerWith({ beforeSpawn })));
  assert.strictEqual(moved, 1);
  ```

- `GitFixture.faults(handlers)` → `GitFaults` (`{ wrap, layer }`): a `Git`
  with chosen members replaced, for making one member slow, racy or failing
  while every other member runs for real. Each handler (`GitFaultHandlers`,
  keyed by `GitShape` member) receives the `original` member and the call's
  arguments and returns the member's own type, so a fault fails only with an
  error the member already declares; it runs when the call's effect runs.
  `wrap(inner)` throws for a handler naming a member `inner` lacks; `layer`
  (`Layer<Git, never, Git>`) faults the `Git` it is given. The recorder's
  outermost-provide rule applies, and a recorder composes over it:
  `recorder.layer.pipe(Layer.provide(faults.layer), Layer.provide(Git.layer))`.
  Pair a fault test with an assertion that the fault ran (a counter in the
  handler), so an unwired fault fails the test.

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Effect, FileSystem, Layer } from "effect";

const TestLayer = Layer.mergeAll(Git.layer, GitFixture.layer).pipe(Layer.provideMerge(NodeServices.layer));

const program = Effect.gen(function* () {
 const fs = yield* FileSystem.FileSystem;
 const dir = yield* fs.makeTempDirectoryScoped();
 const remote = yield* GitFixture.makeRemote(dir, { "README.md": "hello\n" });
 const git = yield* Git;
 yield* git.clone(dir, { url: remote.url, directory: "checkout" });
}).pipe(Effect.scoped, Effect.provide(TestLayer));
```

```ts
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Layer } from "effect";

const recorder = GitFixture.recorder();
// Outermost: the recorder wraps the Git the whole program sees.
const RecordedGit = recorder.layer.pipe(Layer.provide(Git.layer));
// after the program runs under RecordedGit:
recorder.called("workTreeState"); // true: the positive control
recorder.called("sparseCheckoutSet"); // false when the selection was unchanged
```

```ts
import * as NodeServices from "@effect/platform-node/NodeServices";
import { Git } from "@effected/git";
import { GitFixture } from "@effected/git/testing";
import { Effect, Layer } from "effect";

let checked = 0;
const faults = GitFixture.faults({
 // The ref vanishes between the program's check and its use.
 refExists: () =>
  Effect.sync(() => {
   checked++;
   return false;
  }),
 // Delegate, after a yield, to race the real member.
 currentBranch: (original, cwd) => Effect.andThen(Effect.yieldNow, original(cwd)),
});
const TestLayer = Layer.mergeAll(faults.layer.pipe(Layer.provide(Git.layer)), GitFixture.layer).pipe(
 Layer.provideMerge(NodeServices.layer),
);
// run the program under TestLayer, then assert checked > 0 beside its outcome.
```

Mock the spawner instead only when the thing under test is the argv or the
classification: `Layer.succeed(ChildProcessSpawner.ChildProcessSpawner,
ChildProcessSpawner.make(mockSpawn))` with `ChildProcessSpawner.makeHandle({...})`
over in-memory streams (`effect/process`). For a consumer service that
reads only a few methods, faking the narrowed `Pick<GitShape, ...>` type via
`Layer.succeed` is less surface still.

## Gotchas

- Every ref/range argument is validated before any spawn — a value starting
  with `-` fails typed rather than being parsed as a git flag. The `GitCommand`
  constructors do NOT validate; only the `Git` service does.
- Every mutating method is unsafe to run concurrently with other work in the
  same `cwd`; nothing serializes it.
- stderr classification is unanchored substring matching over `LC_ALL=C`
  phrases — a path containing such a phrase could misclassify; accepted
  trade-off, do not "fix" it.
- `mergeBase`/`changedFiles` report `UnknownRefError.ref` as the `"a...b"`
  range label, not an individual ref.
- `NameStatusEntry.status`/`StatusEntry` use this package's own decoded
  vocabulary (`"typeChanged"`, `"broken"`), not git porcelain's spelling
  (`"typechange"`).
- `StatusEntry.toLine()` renders a rename/copy entry's NEW path only (a
  deliberate divergence from git's `orig -> new`); opt into git's form with
  `{ renames: "arrow" }`. No C-quoting of special-character paths — machine
  parsers should consume the decoded entries.
- `remoteUrl` is the rewritten URL, not the configured one: a remote added as
  `gh:me/repo` under an `insteadOf = gh:` rule reads
  `https://github.com/me/repo`. Read `configGet(cwd, "remote.<name>.url")`
  for the raw value.
- `fetchAny` discards the tag attempt's failure when both attempts fail — only
  the plain fetch's error surfaces.
- `submoduleStatus` is the one path-emitting parser with no `-z` mode to lean
  on (git offers none), so a path containing a newline corrupts it — a recorded
  git-imposed limitation.

## Git behavior these members were probed against (git 2.54)

Facts that decide what a classifier or a test must match. All four cost a probe
to establish; do not re-derive them from git's documentation, which does not say
any of them plainly.

- **A modern push rejection says `fetch first`, NOT `non-fast-forward`.** git's
  remote-moved wording changed; a classifier matching only the classic phrase
  silently misses the common case. Match `[rejected]` plus any of
  `non-fast-forward` / `fetch first` / `stale info` (the last is
  `--force-with-lease`'s lease failure).
- **Merge-conflict text lands on STDOUT** for a merge-mode `pull` and for
  `stash pop`/`stash apply` (`CONFLICT (`, `Automatic merge failed`). Only a
  **rebase**-mode pull's `could not apply` goes to stderr. A classifier reading
  stderr alone sees a bare non-zero exit and reports nothing useful.
- **`git check-ignore -z` requires `--stdin`** — git rejects `-z` without it,
  and the non-`-z` output C-quotes special-character paths. The NUL form is
  therefore the only fully robust shape, and it takes its paths on stdin.
- **`git check-ignore` exits 1 silently when NO path is ignored.** That is an
  empty answer, not a failure — the same shape `git config --get` uses for an
  unset key, so both classify as absence rather than error.
