# @effected/git

Typed git over core's `ChildProcessSpawner`: **84 service members in two
tiers** — a read tier (38 members) that reads a repository's state at any ref
without touching the working tree, including the one network read (`lsRemote`)
and the index read (`lsFiles`), plus a clearly-marked mutating tier (46
members: init, checkout/fetch, the restore trio, stash, branches, tags, remotes,
worktrees, `commit`/`push`/`pull`, submodules, sparse checkout, LFS, config writes
and staging) that changes it — nothing serializes concurrent access, so a
caller running two mutating calls (or a mutating call alongside a read)
against the same `cwd` owns the race. Alongside the service sits a **pure
git-config document core** (`GitConfig` + `Gitmodules`) with no subprocess
anywhere near it, and a pure remote-address parser (`GitRemote`). Boundary tier: peers only on `effect`, zero runtime deps,
zero `node:` imports — the spawner is required in `R` and discharged once by
the consumer's platform layer.

## Import

```ts
import { Git, GitCommand, GitConfig, GitFile, GitVersion, Gitmodules, GitRemote, TreeIdentity, UpstreamBranch } from "@effected/git";
import type { GitConfigScope, GitInvocation, GitRunOptions, GitLocateOptions, GitRemoteForm, GitRemoteIdentityOptions, GitRemoteParseIdentityOptions, GitShape, TreeRelation } from "@effected/git";
```

Single entrypoint; no subpaths.

**Platform**: provide `ChildProcessSpawner` once at the edge —
`@effect/platform-node`'s `NodeServices.layer` (or `@effect/platform-bun`'s
equivalent), as in the example below. `GitConfig`/`Gitmodules` and `GitRemote`
need nothing at all; they are pure.

## Core API

- **`Git`** — `Context.Service`; `Git.layer` resolves `ChildProcessSpawner` at
  construction so every method's `R` is `never`. Every method takes `cwd`
  explicitly; every failure is one of the typed errors below or a documented
  non-error degradation (`Option.none()`, `false`, `[]`).

### Read tier (38 members; `R = never`)

| Group | Members | Notes |
| --- | --- | --- |
| Content at a ref | `show` (`Option<string>` — absent-at-ref is `None`, never an error), `lsTree` (`LsTreeEntry[]`, optional pathspec) | NUL-safe parsing |
| Index | `lsFiles` (`LsFilesEntry[]` from `ls-files --stage -z`) | the index-side sibling of `lsTree`; the only read that sees a staged-but-uncommitted `160000` gitlink |
| Refs | `refExists` (`false` for an unresolvable OR unknown-syntax ref, never an error), `revParse`, `mergeBase`, `mergeBaseOption` (`Option<string>`), `forEachRef` (`RefEntry[]`), `revList`, `branchList` (`BranchEntry[]`, `current` decodes the `*`), `tagList`, `upstream` (`Option<UpstreamBranch>`), `log` (`CommitLogEntry[]`; `paths`, `follow`, `limit`) | `mergeBase`'s `UnknownRefError.ref` carries the `"a...b"` range, not one side. `mergeBaseOption` is the PROBE sibling — disjoint histories answer `Option.none` instead of failing; an unknown ref still fails. `mergeBase` itself must never grow an `Option`. `upstream` is `None` on a detached `HEAD`, an unborn branch or no configured upstream; `UpstreamBranch` is `{ ref, name, gone, ahead, behind }`, `name` the string `rev-parse --abbrev-ref @{upstream}` answers, and a deleted-and-pruned upstream is still reported with `gone: true` (where `rev-parse @{upstream}` fails) |
| Diffs | `diffFile` (patch text of one file, working tree vs a ref), `changedFiles`, `nameStatus` (`NameStatusEntry[]`), `workingChanges` (deduplicated union of unstaged + staged + untracked; no ref, so never `UnknownRefError`), `unstagedChanges`, `stagedChanges`, `untrackedFiles`, `status` (`StatusEntry[]`; `untrackedFiles: "all" \| "normal" \| "no"`, default `"all"`) | `relative: false` adds `--full-name` to `untrackedFiles` so `workingChanges` unions one path base; `diffFile(cwd, ref, path, { allowMissing?, ignoreRepositoryEnv? })` pins color, external diff, textconv, `a/` `b/` prefixes, relative paths, context and algorithm by flag, answers `""` for an unchanged file, and fails `FileNotFoundError` for a path found neither at the ref nor in the index (`allowMissing: true` answers `""` instead); `status` always passes `--untracked-files`, and a `??` path ending in `/` is a directory (under `"all"`, only an untracked nested repository) — never build a commit from `"normal"` entries |
| Repo facts | `repoRoot` (PHYSICAL — symlinks resolved), `commonDir` (the absolute, symlink-resolved directory a repo shares with all its linked worktrees; git 2.31+), `treeIdentity` (`Option<TreeIdentity>` — `{ toplevel, commonDir }` in one spawn; `None` outside a working tree, bare repositories and `.git` included; git 2.31+), `currentBranch` (`None` on detached `HEAD`, never the literal `"HEAD"`), `defaultBranch` (`None` when `origin/HEAD` is unset), `isShallow`, `commitInfo` (`CommitInfo`; raw untrimmed message) | `isShallow` is a dedicated predicate, deliberately not folded into `revParse`. Relate two checkouts with `TreeIdentity.relation(a, b)` (dual) → `"same-tree" \| "sibling-worktree" \| "different-repo"`; `commonDir(a) === commonDir(b)` alone answers "same repository" — `repoRoot` differs per worktree. Both paths are git's physical, true-case answers, so no `realPath` step is needed — but compare them only with other git answers, never with a caller-spelled path. Bound an upward walk by `repoRoot` with `@effected/walker`'s `Walker.ascendWithin`, never `ascend`'s lexical `stopAt`. **Inside a git hook pass `{ ignoreRepositoryEnv: true }`** (`GitLocateOptions`, on `repoRoot`, `commonDir`, `treeIdentity` and `diffFile` only): git exports `GIT_DIR` to a hook, and a child git that inherits it with no `GIT_WORK_TREE` answers `cwd` itself as the toplevel. The option removes the `git rev-parse --local-env-vars` list from the child's environment; it is off by default because staged reads in a hook must keep `GIT_INDEX_FILE` |
| Config reads | `configGet` (`None` when unset), `configGetAll` (`[]` when unset), `configList` (`ConfigListEntry[]`); `configGet` and `configList` take `{ scope?: GitConfigScope }` (`"local"` / `"global"` / `"system"` / `"worktree"`), `configGetAll` does NOT | **Omitted `scope` means the MERGED read** — repository plus global plus system — so a globally set key shadows what this checkout itself declares; pass `{ scope: "local" }` for the precise read. `configList` additionally takes `file`, and `file` + `scope` together fail typed (git accepts only one source). `configList` splits at the first newline so multi-line values survive |
| Remotes / network | `remoteUrl` (`None` when the remote doesn't exist; the URL **after** `url.<base>.insteadOf` rewrites — for the URL as written, persisted or compared across machines, read `configGet(cwd, "remote.<name>.url")`), `lsRemote` (`LsRemoteEntry[]` — the ONE network read, still a read) | `LsRemoteEntry.shortName` and `.nearMatches` are pure decode-side statics; the near-miss suggestion policy lives on the entry VALUE, not the service |
| Versions / default branch | `version` (`GitVersion`: `parse`, `compare`, `atLeast`), `remoteHead` (`Option<string>` — the full ref a remote's `HEAD` points at, via `ls-remote --symref`; none when the remote has no `HEAD` symref) | `remoteHead` is a network read; its silent exit 2 degrades to `None` (`exitTwoAbsent`) |
| Misc | `stashList` (`StashEntry[]` — array position IS the current stash index), `worktreeList` (`WorktreeEntry[]`), `submoduleStatus` (`SubmoduleStatusEntry[]`), `checkIgnore` (`[]` when nothing is ignored) | |

### Mutating tier (46 members) — nothing serializes concurrent access to the same `cwd`

Every mutating method's TSDoc opens with the literal word `"Mutating:"`; that
marker is the only signal a caller gets.

| Group | Members | Notes |
| --- | --- | --- |
| Init / checkout / fetch | `init` (`{ objectFormat?: "sha1" \| "sha256", initialBranch? }`), `checkout` (also `force` and `-B <branch> <startPoint>`), `fetch`, `fetchRefspecs` (several refspecs in one call: `depth`, `unshallow`, `filter`, `noTags`, `prune`, `noRecurseSubmodules`, `protocolVersion: 2`; an empty or option-like refspec is refused pre-spawn), `fetchAny`, `fetchUnshallow` | `fetchAny` tries the tag form, then the plain form on `UnknownRefError` or a `GitCommandError` — except `kind: "refused"` (a pre-spawn guard rejection), which re-fails at once; if both fail the PLAIN error surfaces. `fetchUnshallow` does NOT tolerate a non-shallow repo — probe with `isShallow` first |
| Restore trio | `reset` (`mode`/`ref`), `clean` (`--force` unconditional), `restore` (paths always behind a literal `--`) | `reset`/`clean` fail LOUDLY on any non-zero exit — a silent no-op would hand a retry the same dirty tree |
| Branches / tags | `branchCreate` (`{ startPoint?, checkout?, force? }` — one member, `branch [-f]` or `checkout -b/-B`), `branchDelete`, `tagCreate`, `tagDelete` | branch creation is a branch member, not a `checkout` option |
| Commit / push / pull | `commit` (`{ all?, allowEmpty?, amend?, author? }`), `push` (`{ remote?, refspec?, force?, forceWithLease?, tags?, setUpstream? }`), `pull` (`{ remote?, ref?, rebase?, ffOnly? }`) | `push` additionally fails `NonFastForwardError`; `pull` additionally fails `MergeConflictError` / `DirtyWorktreeError` |
| Stash | `stashPush`, `stashPop`, `stashApply`, `stashDrop` | `stashPop`/`stashApply` additionally fail `MergeConflictError` / `DirtyWorktreeError`; a NaN or fractional `index` is refused typed, pre-spawn |
| Remotes | `remoteAdd`, `remoteRemove`, `remoteSetUrl` | the `url` positional rides the redaction mask |
| Worktrees | `worktreeAdd`, `worktreeRemove` | |
| Submodules | `submoduleUpdate`, `submoduleAdd`, `submoduleInit`, `submoduleDeinit`, `submoduleSync`, `submoduleSetUrl`, `submoduleSetBranch`, `submoduleAbsorbgitdirs`, `submoduleForeach` | `submoduleStatus` is the tier's one READ; `submoduleForeach` is marked mutating because the shell command it runs can mutate anything |
| Index / config / sparse | `add`, `rm`, `mv`, `configSet`, `configUnset`, `configRemoveSection`, `configRenameSection`, `configAdd` (multi-valued `--add`, optionally into a file), `sparseCheckoutSet` (`cone` or `--no-cone`), `sparseCheckoutDisable`, `lfsInstall` (`local`), `lfsFetch` (network) | **`configSet` writes repository-LOCAL, always** — it emits no scope flag and offers no `scope` option, deliberately asymmetric with the merged-by-default reads: a read has a defensible "effective value" default and a write does not, and a global write would leak onto a shared machine or CI runner. `configRemoveSection`/`configRenameSection` fail LOUDLY when the section is absent (git exits 128); both default to the local file, so an enumerate-then-remove flow built on a scope-less `configList` reads more broadly than it writes. `configSet` guards `key`, `value` AND `options.file` against a leading `-` (git config has no `--` separator), so a legitimate value starting with `-` cannot be written through it |

- **`GitShape`** — the exported interface behind `Git`'s tag. Two uses beyond
  the obvious: `Pick<GitShape, "mergeBase" | "nameStatus" | ...>` narrows a
  downstream service's dependency to exactly the methods it reads;
  `Layer.succeed(Git, fake)` accepts any `GitShape`-shaped object as a full
  test double.
- **`Git.withRunOptions(options)(effect)`** — applies `GitRunOptions` to every
  spawn the wrapped effect makes: `env` (merged under the service's own pins, so
  the locale, prompt and askpass pins always win), `config` (entries passed as
  `GIT_CONFIG_COUNT`/`KEY_n`/`VALUE_n`, appended after any inherited
  `GIT_CONFIG_COUNT` entries, which survive) and `timeout` (replaces the 30 s
  per-run ceiling for the scope; a fetch, LFS download or submodule update of a
  real repository needs it). Nested calls merge, the inner winning. A per-call
  `GIT_SSH_COMMAND` outranks the ambient one and is still pinned to batch mode on
  a network member; a per-call `GIT_SSH` or `GIT_SSH_VARIANT` takes its ambient
  counterpart's rung. A locating read with `ignoreRepositoryEnv` drops `config` by
  design. Option forms: `clean` takes a double force (nested repositories),
  `branchDelete` a remote form, `submoduleUpdate` `force`/`depth`/`protocolVersion`.
- **The transcript** — every spawn emits one `Effect.logDebug` entry, invisible at
  the default level: `git <redacted argv>` annotated with `git.cwd`,
  `git.exitCode` and `git.durationMs`, then `stdout:`/`stderr:` sections cut at
  4000 characters and scrubbed of secrets and credential-shaped text. A
  `git config` invocation's stdout is never logged, only its size. Under an
  `ActionLogger.step` it is the step's detail.
- **`GitCommand`** — 82 pure, `cwd`-less constructors returning `GitInvocation`
  values (a core `ChildProcess.StandardCommand`, `redactedArgs`, and `scrub`,
  a closure masking the argv's exact secrets in any text — a closure so the raw
  secrets are no enumerable field a serializer could surface), inspectable
  without spawning. `GitCommand.headRef()` (`symbolic-ref --quiet HEAD`, the
  full refname, an unborn branch included) has no service member; `upstream`
  composes it. (`workingChanges` and `fetchAny` are `Git`
  methods with no matching constructor — each composes others.)
- **Errors** — `GitCommandError` (`args` are the REDACTED argv; plus
  `cwd`/`exitCode`/`stderr`/optional `detail` for an absorbed spawn failure or
  timeout), `NotARepositoryError` (`cwd`), `UnknownRefError` (`ref`, `cwd`),
  `FileNotFoundError` (`path`, `ref`, `cwd`; `diffFile` only),
  and three that appear on **new members only**, so no pre-existing member's
  error union changed: `NonFastForwardError` (`push`),
  `MergeConflictError` / `DirtyWorktreeError` (`pull`, `stashPop`,
  `stashApply`).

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

**`GitRemote.identity(remote, { foldCase? })`** → `Option<GitRemoteIdentity>`
is the canonical key for "same repository" (`host/path`: host lowercased,
`www.` dropped before a known forge, user and port dropped, leading and
trailing `/`s and `.git` suffixes stripped; `None` for a path form or a
non-network scheme). `foldCase` is `"known-hosts"` (default: the path is
lowercased only on `github.com`, `gitlab.com` and `bitbucket.org`) or
`"always"` (lowercased on every host, for a key such as a config key that
must not differ by case). `GitRemote.equals(a, b)` (dual) asks whether two
remotes have one key, under the default `foldCase`. `identity` takes an
optional second parameter, so wrap it in a lambda rather than passing it
point-free: `remotes.map(GitRemote.identity)` hands `map`'s index in as
`options` and is a type error — write `remotes.map((r) => GitRemote.identity(r))`.

**`GitRemote.parseIdentity(text, { defaultHost?, foldCase? })`** →
`Option<GitRemoteIdentity>` is the key of text written in a config file,
where repositories appear in forms git does not accept as a network remote:
a remote (exactly `identity`'s answer for what `parse` reads), a bracketed
`[::1]/a/b`, scheme-less `host/path` (`github.com/o/n`, recognised by a `.`,
`:` or bracket in the first segment), or shorthand `owner/name` on
`defaultHost` (`None` without one). A key round-trips:
`parseIdentity(key, options)` gives the key back when its host holds a `.` or
is bracketed. Blind spot: a dotless host written scheme-less (`localhost/o/n`)
reads as a shorthand owner, so write such a host as a URL. Text starting `/`
is a local path and gives `None`; the input is not trimmed.

**`parse` does not trim; trim first unless the value came through git.**
Whitespace is part of the address to git too (`" https://h"` fails with
`protocol ' https' is not supported`), so `" https://h/o/n.git "` parses as
scheme `" https"` with `repositoryPath` `"o/n.git "`. `Git.remoteUrl`,
`configGet`, `GitConfig` and `Gitmodules` already hand over trimmed values.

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

Resolving `Git` once and re-injecting it as a fixed value keeps a dependent
service's own layer's `R` free of `ChildProcessSpawner` — the platform
requirement stays discharged exactly once, at the outermost edge:

```ts
import { Git } from "@effected/git";
import { Context, Effect, Layer } from "effect";
import type { ChildProcessSpawner } from "effect/process";

class Diff extends Context.Service<Diff, { readonly run: (cwd: string) => Effect.Effect<string> }>()("Diff") {}

const DiffLive: Layer.Layer<Diff, never, ChildProcessSpawner.ChildProcessSpawner> = Layer.effect(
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
