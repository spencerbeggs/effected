---
type: Module
title: git
description: Typed git for the kit — a read tier over a repository's state and a clearly-marked mutating tier, plus a pure git-config document model.
status: stable
x-okfit-kind: package
resource: ../../packages/git
tags:
  - architecture
  - security
generated:
  by: "okfit/claude-code"
  at: 2026-12-27T04:40:19Z
x-okfit-integrity:
  generated:
    body: 70f17fa122951979
---

# git

## Purpose

`@effected/git` is typed git for the kit, one service in two tiers: a
**read tier** that reads a repository's state without touching the
working tree, and a clearly-marked **mutating tier** that changes it (see
`packages/git/src/Git.ts` for the surface). It programs against core's
subprocess contract (`ChildProcessSpawner` and `ChildProcess.Command`
values from `effect/process`), requiring the spawner in its `R`
channel exactly as the kit's boundary packages require core
`FileSystem`; the consumer's platform layer discharges it once at the
edge.

Scope is closed by its consumers, not by git's porcelain — there is no
ambition toward a general git client, and an operation earns a method
here when a consumer needs it typed. Mutating operations live on `Git`
itself, one service, two tiers, never a second service or package. The
tier marker is documentary and absolute: every mutating method's TSDoc
opens with the literal word `"Mutating:"`, and that is the only signal —
nothing in this package serializes concurrent access, so a caller running
a mutating call alongside anything else against the same `cwd` owns the
race, per `cwd`.
A method that mutates only under an option opens with the option-gated
form instead, naming the option, what it changes and that it is read-only
otherwise: `Mutating: only with deepen — fetches from the remote and
deepens the clone; read-only otherwise.` (`commitsThatAdd`).
The same classification is published as `Git.mutatingMembers`
(`ReadonlySet<keyof GitShape>`), for a tool that records, replays or gates
git calls by tier; it is a copy of the private `MUTATING_MEMBERS` tuple the
service wraps from, so changing the published set changes nothing the
service does.

## Why it owns git interpretation

Interpreting git — the exit-code and stderr taxonomy, the
absent-vs-error distinction, tree-entry parsing — is a concern that
should exist once, typed, in a package named for it. The consumers would
otherwise interpret git output and exit codes themselves:
[`workspaces`](workspaces.md)' snapshot reader needs "file at ref, or
none," and multiple consumer packages spawn `git` from many call sites.
Those responsibilities live here instead, behind a small typed surface.
`workspaces`' `ChangeDetector` and `WorkspaceSnapshots` service stand on
this package.

## Tier and dependencies

Boundary tier. `effect` is the only peer, the `@effected` edges are
regular dependencies on [`files`](files.md) (itself boundary, peering on
`effect` alone, so R3 keeps this package boundary), [`source`](source.md) and
[`telemetry`](telemetry.md) (both pure), and there are no
external runtime dependencies and no `node:` built-ins anywhere in
`src/` — spawning is entirely behind core's `ChildProcessSpawner`
contract, required in `R`. The `files` edge serves the two `info/exclude`
members alone: `infoExcludeAdd` replaces the file through
`AtomicFile.write` and both read it through `AtomicFile.readText`, which
keeps a byte order mark and fails invalid UTF-8 rather than rewriting it.
`Git.layer`'s `R` is `ChildProcessSpawner | FileSystem | Path`: the layer
resolves all three once, at construction, and the members that read or
write a file (`Git.layer`'s TSDoc names them, held to the source by
`__test__/docMemberLists.test.ts`) use those services through an internal
`withPlatform` wrapper that provides exactly the two keys, so every member's
`R` is `never`. A per-call `R` was the earlier shape, and it was a trap: a
consumer discharged it with `Effect.provide(context)` of a context captured
at startup, which also put the captured run options back over a
`withRunOptions({ untrusted: true })` scope and silently turned the mode off
(okfit saw a repository's `core.fsmonitor` run). `withRunOptions` and
`layerRunOptions` now warn against re-providing a captured context; a single
service goes through `Effect.provideService`. `GitRemote.sameLocal` is the
one export outside the service with IO, and it carries `FileSystem | Path` in
its own `R` (see `GitRemote` below). Requiring a core-declared service in `R`
costs the consumer nothing: the IO is discharged by the platform layer
provided once at the edge, the same argument that keeps
[`walker`](walker.md), [`xdg`](xdg.md) and [`config-file`](config-file.md)
at boundary tier over core `FileSystem`. `@effect/platform-node` appears
only in `devDependencies`, for the integration suites — devDependencies
never count toward tier.

## Public surface

See `src/GitCommand.ts` and `src/Git.ts`; the index re-exports only.

### `GitCommand` — pure, inspectable invocations

One git-flavored constructor per operation, producing core
`ChildProcess.StandardCommand` values wrapped in `GitInvocation` (see
[the redaction policy](../conventions/git-redaction-policy.md)), covering
both tiers. `GitCommand` and `Git` are static classes with private
constructors, not `as const` namespace objects, per [the grouped-statics
rule](../conventions/no-barrel-re-exports.md). Constructors know the `git`
executable and each operation's argument conventions; they do **not**
know the environment — a constructor sets `extendEnv: true` and nothing
else, returning a value with neither `cwd` nor `env`, so a test can
assert the exact `command`/`args`/`options` an operation runs without
spawning ([the invariant](../invariants/git-command-constructors-carry-no-cwd-or-env.md)
pins this for every constructor). `Git` applies both `cwd` and `env` per
call via `ChildProcess.setCwd` and `ChildProcess.setEnv` at its single
spawn choke point. The environment pins live on the `Git` **service**
because they serve `classify` and the timeout, which live there, and the
ambient environment is read once in `Git.layer` through `ConfigProvider`,
never `process.env`. Each pin exists for a named failure:

- `LC_ALL=C` — classification depends on untranslated stderr text; a
  localized message silently misclassifies a typed domain error into
  `GitCommandError`.
- `GIT_TERMINAL_PROMPT=0` — git's own credential prompt, which otherwise
  blocks until the timeout.
- `GIT_ASKPASS=""` — the askpass chain, which `GIT_TERMINAL_PROMPT=0` does
  not close; an empty value is a hard stop (probed against git 2.55) that
  also suppresses a configured `core.askPass` and `SSH_ASKPASS`.
- `SSH_ASKPASS_REQUIRE=never` — defense in depth for a caller-supplied ssh
  wrapper that swallows the appended `BatchMode` option.
- `GIT_SSH_COMMAND` — the one conditional pin, scoped to the eleven
  network-touching members (`clone`, `lsRemote`, `remoteHead`, `fetch`,
  `fetchRefspecs`, `fetchUnshallow`, `push`, `pull`, `submoduleAdd`,
  `submoduleUpdate`, `lfsFetch`), plus each deepen
  round of `commitsThatAdd`, whose lookups stay local. `ssh` reads from
  `/dev/tty` directly, so `-o BatchMode=yes` is the only lever that makes
  it fail instead of hang; it is appended to what git would have used and
  declines rather than substitutes — see [the ssh pin
  decision](../decisions/git-ssh-pin-appends-and-declines.md), and [the
  latency limitation](../limitations/git-network-member-latency-multiple-of-timeout.md)
  it implies.

Three invariants ride on the argv: **the `-z` rule** — every
path-emitting constructor emits NUL-terminated output and splits on
`"\0"`, never `"\n"`, because git paths may themselves contain newlines,
while ref-emitting constructors split on newlines safely, since refname
grammar forbids one (two parsers, `lsRemote` and `submoduleStatus`, are
line-based with no choice at all because git offers no `-z` mode for
them; only `submoduleStatus` is unsafe, a recorded git-imposed
limitation). `log`'s `-z` does double duty — NUL-terminating the
`--format` output and disabling git's C-style path quoting — which is why
no `core.quotePath` handling exists anywhere in the package.
**`checkIgnore` bakes stdin into the pure command value** (`check-ignore
-z --stdin`), the only constructor that does, because git rejects `-z`
without `--stdin`. And **an explicit relative flag** — `changedFiles`,
`nameStatus` and the working-tree diff constructors pass `--relative` or
`--no-relative` explicitly, never omitted, because git honors a configured
`diff.relative=true` on an omitted flag; `untrackedFiles` inverts it,
adding `--full-name` when `relative` is false, so its `ls-files` output
shares the `--no-relative` diffs' repo-root base and `workingChanges`'
`Set` actually dedups from a nested `cwd`.

Two argv decisions ride on the service's pre-spawn guards. **Every
ref/range positional beginning with `-` is refused typed** as a
`GitCommandError` of `kind: "refused"` — git would parse it as a flag, and
`checkout("-b")` would create a branch. A blanket `--` separator is
deliberately not used because it flips `checkout` into pathspec mode;
`restore` puts its paths behind a literal `--` and guards only its
`source` ref, which is why it is a separate member. **The stash index
constructors render `stash@{n}` from an integer the service validates**
through `rejectNonNaturalNumber`, because every relational guard admits
`NaN`. `GitCommand`'s pure constructors never validate; the `Git` service
is the guards' home, pinned with never-spawn mocks.

### `Git` — the read tier

A `Context.Service` whose layer resolves `ChildProcessSpawner` once at
construction, so every method's `R` is `never`. The service's shape is
the exported `GitShape` interface, not an inferred object type, so a
consumer can write a function accepting any `GitShape` — a test double, a
decorated instance — without naming the service class. Every method
takes `cwd` explicitly. The default per-operation ceiling is git's own policy (30
seconds via `Effect.timeoutOrElse`, owned here), and a scope replaces it
(see run options below).

**Run options.** `Git.withRunOptions(options)(effect)` applies a
`GitRunOptions` to every spawn the wrapped effect makes: `env` (merged under
the service's own pins, so the locale, prompt and askpass pins always win),
`config` (entries passed as `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_n` /
`GIT_CONFIG_VALUE_n`, in insertion order, appended after any
`GIT_CONFIG_COUNT` entries already in force, the run options' own `env` or
else the inherited environment, so an inherited runtime config such as an
auth header survives), `timeout` (replaces the
per-run ceiling for the scope) and `forceKillAfter` (replaces the grace
below). Every git spawn carries a five-second forced-kill grace: a run stopped
by its timeout or an interrupt is sent `SIGTERM`, then `SIGKILL` five seconds
later if it has not exited, because core's spawner otherwise waits for the exit
with no limit and a git (or a credential helper or hook under it) that ignores
`SIGTERM` would hold the call open past its deadline. The runner sets it on a
command that carries none of its own, so the test fixture's spawns get it too.
Nested calls merge key by key with the inner call winning. `Git.layerRunOptions(options)` is the layer form, for options that
hold across a whole program or test suite: a `Layer<never>` that merges its
options over those in force where it is built, so a `withRunOptions` inside
the program still overrides it key by key. A locating read that opts into `ignoreRepositoryEnv` drops
`config` on purpose, since `GIT_CONFIG_COUNT` is part of the repository
environment it unsets. A per-call `GIT_SSH_COMMAND` is the first rung of
the ssh pin's walk and is still pinned to batch mode on a network member; a
per-call `GIT_SSH` and `GIT_SSH_VARIANT` take their ambient counterparts'
rungs, above them. `unset` removes variables from each spawn's inherited
environment (a hook's `GIT_DIR`), merged as the union of nested scopes; a key
the spawn sets itself (a pin, a run option's `env` or `config` entry) is never
removed, while a locating read's own `ignoreRepositoryEnv` removal keeps its
reach over run-option `config`.

**Transport defaults.** The members that take a remote address from their
caller (`clone`, `submoduleAdd`, `submoduleUpdate`, `remoteAdd`, `lsRemote`,
`remoteHead`, `raw`, and the fetch family: `fetch`, `fetchAny` through it,
`fetchRefspecs`, `fetchUnshallow`, the deepen rounds) pin
`protocol.ext.allow=never` and `protocol.fd.allow=never` by default, mode or
not. git's own default for both is already `never`; the pins close the gap a
user config setting either to `always` opens (okfit's control: a kit `clone`
ran an `ext::` URL's command under such a config). The runner writes them as
`GIT_CONFIG_COUNT` entries BEFORE run-option `config`'s (`TRANSPORT_DEFAULTS`
merged under `config`, so a caller's entry for the same key replaces the pin
in place, and a differently cased one lands after it), so a caller opts back
in with `config: { "protocol.ext.allow": "always" }`. `fetch` gets the pin
whatever its remote argument, because git reads an unconfigured name as a URL.
`remoteAdd` carries it although `git remote add` never connects, so it is
inert there. `push`, `pull` and `lfsFetch` (configured remotes, or a program of
their own) do not. Under untrusted mode the mode's own `-c` pins win over the
opt-in. Pinned in `__test__/GitCheckoutState.test.ts` (each member's entries,
the ordering, a control member with none) and against real git in
`__test__/integration/GitWriteSafety.int.test.ts` (a global config allowing
`ext`: `clone` and `lsRemote` refuse an `ext::` URL whose command writes a
marker, and run it with the opt-in) and `GitUntrusted.int.test.ts`.

**Untrusted-repository mode.** `untrusted: true` in the run options (per
scope through `withRunOptions`, program-wide through `layerRunOptions`,
sticky: a nested scope cannot switch it off) neutralises what a
repository's own configuration can make git run, for directories whose
content, `.git` included, is not trusted. It covers every member: read-only
members get the full set, mutating members a write-safe subset (below). Before each spawn the runner reads
the merged config with scopes (`config --list --show-scope -z`), the work
tree root and its `.gitmodules` (`config --file <root>/.gitmodules --null
--get-regexp ^submodule\.`), each read through the same `classify` path and
under the fixed overrides, then places `-c` pairs in FRONT of the member's
argv and adds `GIT_OPTIONAL_LOCKS=0` as a pin. The constructors stay pure:
the `-c` prefix is the runner's, never in `redactedArgs`, so an error and the
transcript show the member's own argv. A key whose name holds `=` (a filter
driver or submodule named `a=b`) cannot be a `-c` pair: git splits `-c` at
the first `=`, so `-c filter.a=b.clean=` sets `filter.a` (probed, git 2.56).
The runner writes those keys as `GIT_CONFIG_COUNT` / `GIT_CONFIG_KEY_<n>` /
`GIT_CONFIG_VALUE_<n>` entries instead, where the key is its own variable,
appended after every entry in force (an inherited count, run-option `env`
and `config`) so the mode wins and the caller's survive. `-c` stays the route
for every other key, for three probed reasons: argv `-c` beats every other
command-scope source, an inherited `GIT_CONFIG_PARAMETERS` included, which
itself beats `GIT_CONFIG_COUNT`; the locating reads' `ignoreRepositoryEnv`
unsets `GIT_CONFIG_COUNT` and `GIT_CONFIG_PARAMETERS` but not argv; and the
pairs stay visible in argv for `GitFixture.recordSpawns`. Both routes reach
git's own child processes (a submodule's status included). When a spawn drops
the inherited entries (a locating read, or a run option's `unset` of
`GIT_CONFIG_COUNT` that nothing in the spawn sets back), the mode's entries
start at index 0 and are kept out of the removal, so the mode applies while
the caller's config stays dropped. No key is left uncovered: a config file
cannot hold a newline in a name (`\n` reads as `n`), and git refuses a
newline key on both routes (`unable to parse command-line config`). Any
discovery read that fails fails the call closed with a `GitCommandError`.
The root read is `rev-parse --show-toplevel --absolute-git-dir
--is-inside-work-tree` (`GitCommand.workTreeRoot`), one spawn: a repository's
own `core.worktree` moves the work tree before any `-c` pin applies, so the
call fails closed, `kind: "refused"` with `reason: "work-tree-moved"`, when git answers that `cwd` is not
inside the work tree, and also when it is inside one the config moved to an
ancestor (`core.worktree = ../..` makes the toplevel a parent of `cwd`, and a
forced checkout writes the parent's files). The root is accepted only when
`<root>/.git`, read through the `FileSystem` and `Path` `Git.layer` resolved,
is git's `--absolute-git-dir` itself, or a gitfile (`GitFile.parseResult`)
whose `gitdir:` line, resolved against the root, names it; both sides are
compared physically (`realPath`, as git's own answer is). So a subdirectory,
a submodule checkout (its gitfile points at `.git/modules/<name>`, whose
`core.worktree` points back) and a linked worktree (its gitfile points at
`.git/worktrees/<name>`) still pass. A root or gitdir holding a newline is
split at every candidate line break, and only a split the filesystem
confirms is taken. A caller's own `GIT_WORK_TREE` in the run options keeps
the earlier rule (git prefers it to `core.worktree`, so the root must be that
directory, physically); a caller's `GIT_DIR` alone also admits `cwd` itself
as the root, where git puts it when no `core.worktree` moved it. Either
variable counts only when the spawn's own `unset` does not drop it, and
counts the same inherited from the process environment (read once by
`Git.layer`, a run option over it) as set in run options: both are the
caller's, never the repository's, and a bare dotfiles repository or a hook's
exported `GIT_DIR` + `GIT_WORK_TREE` pair has no `.git` on disk.
The coverage, each vector pinned by
`__test__/integration/GitUntrusted.int.test.ts` with a marker-writing command
that is absent under the mode and present without it:

| vector | what runs it | the override | pinned on |
| --- | --- | --- | --- |
| `core.fsmonitor` | every index refresh (fsmonitor.c) | `core.fsmonitor=false` | `status`, `workTreeState` |
| `filter.<d>.clean`/`process` | hashing a stat-dirty file (convert.c) | the driver's commands put back to the trusted-scope value or emptied, `required` to trusted or `false` | `status`, `workTreeState`, `unstagedChanges`; via `include.path` too |
| a submodule's own filter | status/diff recursing into the checkout | `diff.ignoreSubmodules=dirty`, `submodule.<name>.ignore=dirty` per name in config or `.gitmodules` (`all` kept) | `status`, `workTreeState` |
| a driver or submodule named with `=` | as the two rows above | the same overrides, as `GIT_CONFIG_COUNT` entries | `status`, `unstagedChanges`, `workTreeState`; `diffFile` under `ignoreRepositoryEnv` |
| `gpg.program`, `gpg.<fmt>.program` | `%G?` in `commitInfo`, `--show-signature` | trusted value or git's default | `commitInfo` |
| `log.showSignature` | every `git log` (log-tree.c) | `log.showSignature=false` | `log` |
| hooks, `core.hooksPath` | commands that change the repository | `core.hooksPath=/dev/null` | `commit` (no read runs a hook) |
| `protocol.ext.allow` + `ext::` URL | any transport (git-remote-ext) | `protocol.ext.allow=never`, and `protocol.fd.allow=never` beside it | `lsRemote` |
| `diff.external`, `diff.<d>.textconv`/`command` | patch output only | none needed: `diffFile` passes `--no-ext-diff --no-textconv`, the other diffs print no patch | `diffFile`, with a raw `git diff` control |
| `core.pager`, `pager.<cmd>` | stdout a terminal (pager.c) | none needed: every spawn's stdout is a pipe | not testable: no positive control exists |
| a submodule's or nested repository's own programs | in a repository that holds submodules or nested repositories, `workTreeState`, `unstagedChanges` and `add` run their programs; the mode on the superproject does not read their config | reads: the `diff.ignoreSubmodules=dirty` pin keeps git out, and `ignoreSubmodules` is raised to `dirty`; `add`: the fixed pins reach the nested git, its own filters still run | `GitSubmoduleDescent.int.test.ts` |

More vectors, beyond the read table, close for both classes and are
spelled without `-c`, because git keeps the FIRST value it reads for each and
reads command-line config last (both probed, git 2.56):

- `remote.<name>.uploadpack` / `receivepack` that the repository sets and no
  user scope sets: the runner places the subcommand's own
  `--upload-pack=git-upload-pack` (`fetch`, `pull`, `ls-remote`) or
  `--receive-pack=git-receive-pack` (`push`) right after it (past any leading
  `-c` the constructor wrote; `withProgramFlag`, `PROGRAM_FLAGS`), outside
  `redactedArgs`. A `-c remote.origin.uploadpack=…` only prints "more than one
  uploadpack given, using the first". A key a user scope also sets already
  runs the user's program and gets no flag. The flag replaces the program for
  whichever remote the command talks to, so in a repository that sets one
  remote's program, a user-set program on another remote is replaced by
  git's default under the mode.
- `core.alternateRefsCommand` that the repository sets: put back to the
  user's value, or `true`. git runs it through the shell on a fetch whenever
  the repository has an alternates file (`objects/info/alternates`, which the
  repository also writes) to list the alternate's tips; `true` lists none, so
  the fetch only stops using the alternate's objects as a starting point (an
  empty command fails with `cannot run`; both probed, git 2.56). Pinned in
  `__test__/GitCheckoutState.test.ts`.
- submodule recursion on a fetch: a `fetch` or `pull` spawn that carries no
  recursion flag of its own gets `--no-recurse-submodules` right after the
  subcommand (`withoutRecursion`, over `fetch`, `fetchAny`, `fetchRefspecs`,
  `fetchUnshallow`, `pull` and `commitsThatAdd`'s deepen rounds), because git's
  default (`fetch.recurseSubmodules`, then `submodule.recurse`, then
  `on-demand`) runs git inside each submodule under that submodule's own
  configuration, which the mode does not read. A caller's explicit
  `recurseSubmodules` (a `GitRecurseSubmodules`: `true`, `"on-demand"` or
  `false`, on `fetch`, `fetchAny` and `pull`) or `noRecurseSubmodules` on
  `fetchRefspecs` stands. Pinned in `__test__/GitCheckoutState.test.ts`, with
  an unwrapped call as the control.
- `core.gitProxy` that the repository sets: an empty `GIT_PROXY_COMMAND` in
  the spawn's environment, which makes git skip the key (connect.c
  `git_use_proxy`; `-c core.gitProxy=none` loses to a local entry, first match
  wins). A `GIT_PROXY_COMMAND` the ambient environment (read once by
  `Git.layer`) or the run options set is kept, which already makes git ignore
  the key. The user's own `core.gitProxy` is skipped too in that repository.
- `submodule.<name>.update = !cmd` that the repository's config sets (git
  refuses the `!` form only from `.gitmodules`): every named submodule gets
  `submodule.<name>.update` pinned to a mode, the value git would use when it
  is one, then the user's, then `.gitmodules`', else `checkout`. Pinned in
  `__test__/integration/GitWriteSafety.int.test.ts`.
- `submodule.recurse=true` that the repository sets, which makes `checkout`,
  `reset` and the merge members recurse into submodules under their own
  config: `submodule.recurse=false` among the fixed pins; a caller's explicit
  recursion flag still wins.

**Read set and write set.** Discovery computes both from one read
(`UntrustedSets { read, write }`, cached together under reuse); the runner
picks by the `mutating` flag in `CurrentDiscovery`, which the shape's
`mutating(...)` wrapper now sets for every mutating member, inside a reuse
scope or not. The wrapper is the code-level mutating classification; the
structural test in `__test__/GitUntrustedReuse.test.ts` holds it to the
`Mutating:` TSDoc. The write set is the read set without
`diff.ignoreSubmodules` and `submodule.<name>.ignore` (a commit or a stash
must see a submodule's changes): the fixed pins (fsmonitor, hooks, `ext`,
`fd`, `log.showSignature`), the repository-defined filters put back to the
user's commands or emptied, the gpg programs, the program flags and the proxy.
A driver the user's global or system config defines keeps the user's
commands, so writes still filter (git-lfs installed globally). Reads a
mutating member makes internally (the state-path read before a fast-forward)
get the write set too. Pinned against real git in
`__test__/integration/GitWriteSafety.int.test.ts`, each vector a marker absent
under the mode and present without it: `core.fsmonitor` on `fetch` and
`mergeFastForward`; `post-merge` on the fast-forward and
`reference-transaction` on both (hooks off already covered them; okfit
observed both firing); `remote.origin.uploadpack` on a fetch over the local
transport, which still succeeds under the mode; `core.gitProxy` on a fetch
from a `git://` origin at a closed loopback port; a repository-defined smudge
filter that the INCOMING commit's `.gitattributes` names, on the
fast-forward's checkout; and a repository-defined clean filter named `a=b` on
`add` (the `GIT_CONFIG_COUNT` route on a write). The positive check: a clean
filter the user's global config defines still applies on `add` under the
mode, while a repository-only one in the same `add` is emptied (and runs
without the mode). In `__test__/GitCheckoutState.test.ts`: a read and a write
in one repository differ exactly by the submodule pins, one reuse scope
serves a read and then a write from one discovery with each its own set, the
program flag and its user-scope exception, and the proxy variable with a
caller's own kept.

Not covered, and said so in the TSDoc: it is not a sandbox; a driver the
caller's own config defines (git-lfs) still runs on files the repository's
attributes assign to it; `credential.helper`, `url.<base>.insteadOf` and
`pushInsteadOf`, `remote.<name>.url`/`pushurl`, `http.*`, `remote.<name>.vcs`,
and `core.editor`/`sequence.editor` are left alone; `core.sshCommand` and `ssh.variant` are read by the service itself to
build its `GIT_SSH_COMMAND` pin, so a repository-set ssh command runs (in batch
mode) on an ssh remote unless the caller sets `GIT_SSH_COMMAND`; the
configuration of a submodule a write recurses into (`submoduleUpdate`,
`submoduleForeach`, a fetch or pull passed a recursing `recurseSubmodules`)
is never read, so its filters, programs and remotes apply (the fixed pins
still reach it through git's children); the address `submoduleUpdate` with
`init` clones a submodule from is `submodule.<name>.url` in the
superproject's config, which `submoduleInit` copies from `.gitmodules` and
the repository can rewrite afterwards, and the mode vets it no further than
the `ext::` and `fd::` pins, so compare it with `.gitmodules` before an update
you do not trust; `submoduleForeach`'s command and git-lfs's own programs
(`lfsInstall`, `lfsFetch`) run as asked; an inherited `GIT_ALLOW_PROTOCOL`
overrides every `protocol.<name>.allow` and an inherited
`GIT_CONFIG_PARAMETERS` beats the `=`-named keys' `GIT_CONFIG_COUNT` route; a
config that changes between the read and the command is not covered;
`safe.directory` and system config are left alone (`GIT_CONFIG_NOSYSTEM` is not
set: system config is not the repository's). Submodule working-tree changes go
unreported to a read under the mode; a moved submodule checkout is still
reported. A filter only the repository defines is emptied on writes too: in a
repository whose clean/smudge filter lives only in its own config (git-lfs
installed with `--local`), `add`/`commit` stage raw content and a checkout or
fast-forward writes blobs unsmudged, so define the driver in the user's config
or run those members outside the mode. Cost: up to three local
discovery reads (`rev-parse --show-toplevel`, then config with scopes and the
root `.gitmodules` concurrently) before every spawn, re-read each time by
default so a config changed since the last call is never trusted, failing
closed when one fails (okfit `sync --staged`: 10 spawns became 40, median
0.76 s to 0.86 s).

**Discovery reuse, opt-in.** `untrusted: { reuse: "scope" }` turns the mode
on and reads discovery once per `withRunOptions` scope and repository root
(okfit's 40 back to about 13). The cache is a `SynchronizedRef` the scope
makes fresh on each run, carried in an internal `Context.Reference` beside
`CurrentRunOptions` (whose merge normalises `untrusted` to `true`). It maps
each cwd to its root (one `rev-parse` per new cwd) and each root, or a
no-work-tree cwd keyed by itself, to its overrides, so directories in one
repository share an entry and two repositories never do. A fill runs under
the ref's lock with a second lookup inside it, so concurrent fibers fill
once; a clear takes the same lock, so it never interleaves with a fill. A
failed read stores nothing, not even the root. A hit holds only while the
root's `.gitmodules` still holds what it held when the entry was read
(`gitmodulesFingerprint`, the file's content read through the layer's
`FileSystem` on every hit, no spawn; absent and no work tree are their own
values; a file that is not regular or cannot be read matches nothing, so it
is read again through git): the file is tracked, a checkout outside the kit
rewrites it mid-scope, and its submodule names feed the `submodule.<name>.ignore`
pins, so a stale entry let a read descend into a submodule a later branch
added and run that repository's own programs, under both first layers.
Content, not a stat: a checkout can rewrite it with the same size within the
clock's resolution; a file over 1 MiB is not compared and is read again each
spawn. The settings themselves come from where git takes them
(submodule-config.c `config_from_gitmodules`): the work-tree file when it
exists (git tests it with `lstat`; a dangling symlink here falls back, which
only adds pins), else the index entry, else `HEAD`'s, found with one
`GitCommand.gitmodulesObjects` (`cat-file --batch-check` of `:.gitmodules`
and `HEAD:.gitmodules`; the first name that resolves wins, a non-blob holds
nothing) and read with `GitCommand.submoduleEntriesInBlob` by object id.
Reading only the file missed every submodule of a work tree whose
`.gitmodules` was deleted but still indexed, under both first layers and
without reuse. An entry whose settings came from a blob is never reused
(no file stat can vouch for the index); with no `.gitmodules` anywhere the
fingerprint is `absent`. The fingerprint is taken before the reads, so a change
during them shows as a mismatch, never a match
(`GitUntrustedReuseGitmodules.int.test.ts`). Invalidation reuses the
`Mutating:` TSDoc classification through one private tuple,
`MUTATING_MEMBERS`: `make` builds the shape unwrapped and `wrapMutating`
wraps each member the tuple names in `mutating(...)`, and `Git.mutatingMembers`
is a `Set` copied from the same tuple. The unit test
`__test__/GitUntrustedReuse.test.ts` holds the tuple and the published set
equal to the `GitShape` members whose TSDoc opens `Mutating:`, and that the
shape lists every member once, unwrapped. Inside a reuse scope a
wrapped member clears every enclosing scope's cache after each of its own
spawns and again when it ends, however it ends. Nested scopes never widen
reuse: a nested reuse starts its own cache, a nested `true` re-reads before
every spawn, and `false` or an option without `untrusted` shares the
enclosing cache. `layerRunOptions` refuses reuse: its parameter type takes a
boolean `untrusted`, and a cast reuse value dies at layer build, because a
program-wide cache would trust a startup config for the life of a language
server. Not covered: a config changed during the scope by anything but a
`Git` member. Pinned by `__test__/integration/GitUntrustedReuse.int.test.ts`
(spawn counts through `GitFixture.recordSpawns`, plus a repository filter
writing a marker that stays blocked on cached spawns and a filter added by
`configSet` mid-scope, which is blocked only because the mutation cleared
the cache).

**The Debug transcript.** Every spawn emits one `Effect.logDebug` entry,
invisible at the default log level. The message is `git <redacted argv>`,
annotated with `effected.git.exit_code` (a number, `"spawn-failed"` or
`"timeout"`) and `effected.git.duration_ms` (from the package's `Attr`
registry), followed by a `stdout:` and a `stderr:` line for each non-empty
stream stating its size as `<n bytes, m lines>` (a bytes run's stdout as
`<n bytes>`), never its text. A spawn failure adds the platform's account of
the spawn, scrubbed, since no process ran. What git printed is never logged:
core's `tracerLogger` writes a log line emitted inside a span to that span
as an event, so a transcript that held git's output would put it in the
trace that the member's veiled span exit keeps it out of (the next
paragraph). Putting it in `Git` rather than in a
consumer's wrapper is what lets an author who rebuilds a checkout from the
parts get the same transcript.

**Output and spans.** No `effected.git.Git.*` span exit holds what git
printed, under the kit rule in
[observability standards](../conventions/observability-standards.md#data-safety).
`GitCommandError.message` names the redacted argv, the working directory and
the exit code (with the `access` reading when set) when git ran and failed,
or `` `<argv> in <cwd>: <display>` `` when it did not run or its answer
could not be used, and an untrusted-mode refusal (`reason` set) is its
`display` sentence alone. It never renders `stderr` or `detail`, which can
quote git's own answer; both stay on their fields, and `keys` and `workTree`
too. `messageWithOutput()` is the opt-in: the `message`, then `:\n` and the
last 2000 characters of `stderr`, or of `detail` when stderr holds no text,
the same shape as `commands`' `CommandFailedError.messageWithOutput`.
`SigningFailedError.message` is `could not sign the commit in <cwd>`, with
the signing program's stderr only through its own `messageWithOutput()`.
Every member wraps its `Effect.fn` with `veil` from
[`@effected/telemetry`](telemetry.md): inside the span the success value becomes an empty
`Withheld` token and each error a stand-in, swapped back outside the span so
the caller receives the real value and error. `Git.standIn` is that stand-in
made public: a `GitCommandError` keeping `kind`, argv, `cwd`, `exitCode`,
`access`, `reason` and `displayDetail` with `stderr` emptied and no
`detail`, `keys` or `workTree`; a `SigningFailedError` with `stderr`
emptied; any other value as it is (the other errors carry structured fields
only). A consumer span that encloses a `Git` call veils it with
`OutputVeil.veil(Git.standIn)` from `@effected/commands`, or falls back to
`Git.standIn` from its own stand-in. `GitFixture`'s and `LocalRemote`'s
spans veil the same way (see [Testing](#testing)). Pinned by
`__test__/Git.leak.test.ts`, a recording tracer over the members' span
exits, attributes and events, with a case at a Debug minimum level.

**Member lists in the TSDoc are tested.** A TSDoc sentence that enumerates
members is held to the surface, so a new member cannot be left off:
`__test__/GitRunOptions.readMembers.test.ts` for untrusted mode's read set,
`__test__/docMemberLists.test.ts` for the rest. A list that follows from a
signature (an error class, an option) is compared with the members whose
signature names it. A list that follows from behaviour
(`GitCommandError.access`, the `ext::` and `fd::` pins) is compared with
what each member does over a scripted spawner, called through the shared
table in `__test__/memberCalls.ts`. Any other mention states a rule or an
example, or points at a tested list (#1725).

**Checkout's operations.** The members a repository checkout needs are
typed here: `init` (with `objectFormat` and `initialBranch`), `version`
(a `GitVersion` with `parse`, `compare` and `atLeast`), `configAdd` (the
multi-valued `--add`, optionally into a file), `fetchRefspecs` (several
refspecs in one invocation, with `depth`, `unshallow`, `filter`, `noTags`,
`prune`, `noRecurseSubmodules` and `protocolVersion`), `sparseCheckoutDisable`,
`lfsInstall`, `lfsFetch`, `remoteHead` (the full ref a remote's `HEAD`
points at, as an `Option`), plus option forms on `checkout` (`force`,
`-B` from a start point), `clean` (double force for nested repositories),
`branchDelete` (the remote form) and `submoduleUpdate` (`force`, `depth`,
`protocolVersion`). Two `ClassifyKind`s serve them: `exitTwoAbsent`
degrades a silent exit 2 (`ls-remote --exit-code` found no match) to
absent, and `unsetAbsent` degrades a silent exit 5 (`config --unset` of a
key never set). The service that composes them into a checkout is
`Checkout` in [`github-actions`](github-actions.md).

The core read contracts: `show(cwd, ref, path)` returns `Option<string>` —
absent-at-ref degrades to `Option.none`, never an error, the invariant
`WorkspaceSnapshots.at` depends on; `lsTree`, optionally
pathspec-filtered, returns the entries a compiled
[`glob`](glob.md) set filters; `refExists` answers a non-resolving ref as
`false`, never an error; `mergeBase` and `changedFiles` are the
committed-range primitives `ChangeDetector` runs on; `revParse`
normalizes refs for snapshot cache keys, and fails `UnknownRefError` for a
name git cannot resolve to exactly one object (#1581): `rev-parse --verify`
answers a missing ref, `<ref>^{commit}` of one, a path missing at a ref and
a peel the object cannot satisfy alike with `fatal: Needed a single
revision` (probed, git 2.56), none of the shared unknown-ref phrases, so the
member runs on its own `"verify"` classify kind. The phrase stays out of
the shared list because git's script commands run `rev-parse --verify`
themselves: on a member with no unknown-ref arm it would die as an
unexpected classification instead of failing `GitCommandError`. `revParse`
is the only member that runs `rev-parse --verify`; `checkoutExpecting`
resolves `<ref>^{commit}` through `objectInfo` (`cat-file --batch-check`),
which answers a missing name on stdout. Working-tree primitives
(`unstagedChanges`, `stagedChanges`, `untrackedFiles`) are public service
methods in their own right, with `workingChanges` composing them as a
deduplicated union that takes no ref, so `UnknownRefError` cannot arise
from it. `nameStatus` is the semantically-typed diff, with a typed status
vocabulary and `oldPath` on renames/copies. Every one of these diff reads
(`changedFiles`, `nameStatus`, `unstagedChanges`, `stagedChanges`, and
`workingChanges`, which passes it to both diffs) takes `renames`: left out
passes no flag and `diff.renames` decides; `false` is git's own
`--no-renames`, never `-c diff.renames=false`, so a `git mv` reads as a
delete plus an add; `true` is `--find-renames`. The flag matters most on the
`--name-only` reads, where a detected rename names only its new path and
the deletion is invisible to any path filter. `log` takes it too, for each
commit's `--name-only` listing, and refuses `renames: false` with
`follow: true` before it spawns. git 2.56 accepts `--follow --no-renames`,
exits 0 and keeps detecting renames, so a move still lists only its new
path. That was probed, and the integration suite pins the raw behaviour. `diffFile(cwd, ref, path, options?)` returns one file's patch text (working tree against `ref`) with color, external diff, textconv, prefixes, relative paths, context and algorithm pinned by flag so the diff keys in user config cannot change the bytes; an unchanged file is `""`, a path found neither at the ref nor in the index fails `FileNotFoundError` unless `allowMissing` is set, and `ignoreRepositoryEnv` makes it hook-safe. `lsRemote` reads over the
network and `lsFiles` reads the index — the only read that sees a
staged-but-uncommitted `160000` gitlink — and both are still reads.
`lsRemote`'s `symref` option adds `--symref`: a listed symbolic ref (`HEAD`)
carries its target in `LsRemoteEntry.symref`, so one spawn of
`lsRemote(cwd, url, { symref: true, patterns: ["HEAD"] })` answers a remote's
default branch and, by the listed id's length (40 or 64), its object format.
A remote with no commits, or a `HEAD` naming a missing branch, lists nothing.
`lsFiles` always runs `ls-files --stage -v -z`: `-v` prefixes each entry with
git's one-letter tag, read into `LsFilesEntry.skipWorktree` (`S`) and
`assumeUnchanged` (a lower-case tag); both fields default to `false` in the
constructor. `ignoredFiles(cwd, { relative?, directory? })` is the ignored
twin of `untrackedFiles` (`ls-files --others --ignored --exclude-standard
-z`, with the same `relative` rule); `directory` lists a wholly ignored
directory once as `<dir>/` instead of file by file. Both `ls-files` listings
name no ref, so they classify as `"refFree"`, the one `ClassifyKind` that
skips the unknown-ref row: `UnknownRefError` is not in their error channel,
and a stderr that happens to carry an unknown-ref phrase (a path in a
message) is a `GitCommandError`. `unstagedChanges` and `stagedChanges` keep
`UnknownRefError` defensively, since `git diff --cached` compares against
`HEAD`.
`configList(cwd, { scope: "worktree" })` answers `[]` when
`extensions.worktreeConfig` is on and no `config.worktree` exists yet: git
exits 128 with `unable to read config file '<gitdir>/config.worktree': No
such file or directory`, which the `"worktreeConfig"` classify kind reads as
the empty scope only when both halves of that message are present.
`log` is the history walk, the one member whose parser can fail typed
(see [classification](../decisions/git-classification-happens-once.md)).
Introspection probes degrade "not there" to `Option.none`:
`defaultBranch`, `currentBranch` (git's literal `"HEAD"` for detached HEAD
maps to none — a fake branch name would be worse than an honest absence),
`configGet`, `remoteUrl` and `mergeBaseOption`. `remoteUrl` answers the
URL as git would fetch from it: `git remote get-url` applies the
`url.<base>.insteadOf` rewrites in effect, so a global rewrite (an ssh route,
a CI token route) changes every remote's answer. `remoteUrl(cwd, { asWritten:
true })` is the URL as written in the configuration — the right source for
anything persisted or compared with a declared URL (okfit compared the
rewritten one and read every checkout as wired to the wrong remote): the
first `remote.<remote>.url` value after the last empty one, from
`config --get-all`: git (remote.c) treats an empty `url =` as clearing every URL
before it, so `get-url` starts there (probed: `first`, `""`, `second` answers
`second`). With no URL left (none set, or an empty value last) it is none,
where `get-url` falls back to printing the remote's own name. `configGetAll`
keeps an empty value as `""` for this (`parseNulTerminated`; it used to drop it). It reads the configuration only, so a legacy
`.git/remotes/` remote reads none.

**`upstream(cwd)`** is the current branch's upstream with its tracking
state, as `Option<UpstreamBranch>`: `ref` (the full refname,
`refs/remotes/origin/main`, or `refs/heads/<b>` when tracking a local
branch), `name` (the same string `git rev-parse --abbrev-ref @{upstream}`
answers), `gone`, `ahead` and `behind`. Two spawns: `GitCommand.headRef()`
(`symbolic-ref --quiet HEAD`) and `GitCommand.upstream(branchRef)`
(`for-each-ref` with a NUL-separated format), keeping only the exact
record. `Option.none()` covers a detached `HEAD`, an unborn branch and no
configured upstream. **A deleted upstream is still reported**, with
`gone: true` and both counts 0, where `rev-parse @{upstream}` would fail as
an unknown revision. A tracking field the C locale does not write fails as
a `GitCommandError` with `detail`.

**`upstreamOf(cwd, branch)`** is the same answer for any local branch by
short name, as `Option<BranchUpstream>` (`UpstreamBranch` extended with
`remote` and `remoteRef`), in one spawn: `GitCommand.upstreamOf(branchRef)`
adds `%(upstream:remotename)` and `%(upstream:remoteref)` to `upstream`'s
format, and both members read the record through one `readUpstream`. git
applies `branch.<name>.merge` and the remote's fetch refspec, so the kit
assembles nothing from config. A remote whose refspec does not cover the
configured branch reads `Option.none()`, as git itself says there is no
upstream (a single-branch clone's other branches), and so does a branch
that does not exist locally (#1772). `upstream` keeps its own class and
format because a field added to `UpstreamBranch` would break a consumer
that builds one in a test.

**`isAncestor(cwd, a, b)`** is `merge-base --is-ancestor`. It runs on its
own `"isAncestor"` classify kind rather than `"quiet"`: git documents exit
1 as the negative answer and every other non-zero code as an error, and it
can print a warning beside exit 1 (a branch and a tag of one name:
`refname 'x' is ambiguous`), which `"quiet"` would read as a failure. An
unknown ref is `UnknownRefError` with the `"a...b"` label, as for
`mergeBase`.

Two probes locate a repository, and both answer **physical** paths.
`repoRoot` (`rev-parse --show-toplevel`) is git's symlink-resolved
toplevel, so it need not match the spelling a caller reached the checkout
by — every macOS tmpdir is `/var` reached as `/private/var` — and an
upward walk bounded by it uses [walker](walker.md)'s
`Walker.ascendWithin`, never `ascend`'s lexical `stopAt`. `commonDir`
(`rev-parse --path-format=absolute --git-common-dir`) is repository
**identity**: git answers the same absolute, symlink-resolved directory
from the main checkout, any subdirectory, any linked worktree and any
symlinked path (probed on git 2.55), so two answers compare with `===`,
where `repoRoot` cannot serve because each worktree has its own toplevel.
A bare repository answers its own directory. `--path-format=absolute` is
load-bearing and needs git 2.31 or later: without it git prints `.git`
relative in a plain checkout but absolute inside a linked worktree. An
older git does not refuse the flag: `rev-parse` echoes it to stdout,
answers the relative form and exits 0, so `commonDir` rejects an answer
that starts with `-` or spans lines as a `GitCommandError` rather than
letting it pass as an identity. Only git's terminating newline is
stripped, never `trim`, because a directory name may end in whitespace.
The canonicalization is git's, deliberately: `Git.layer` holds a
`FileSystem` for the state-file members, but `commonDir` answers what git
resolved and never adds a `realPath` of its own.

**`gitDir(cwd, options?)`** is `rev-parse --absolute-git-dir`
(`GitCommand.gitDir()`): the absolute, symlink-resolved repository directory
this checkout uses, `.git` in a main worktree, `.git/worktrees/<name>` in a
linked one and `.git/modules/<name>` in a submodule. It takes the same
`GitLocateOptions` as the other locating reads, strips only git's
terminating newline, and fails an empty or multi-line answer as a
`GitCommandError`.

**`stamp(cwd, options?)`** (#1696) is a cheap cache key for "has `HEAD` or the
index moved": one `rev-parse --path-format=absolute --git-path index
--revs-only HEAD --symbolic-full-name HEAD` (`GitCommand.stamp()`, kind
`"refFree"`) answers the checkout's own index path (a linked worktree's,
or `GIT_INDEX_FILE`'s), `HEAD`'s commit and its refname, then one
`FileSystem.stat` of the index through `withPlatform`. On an unborn branch
`--revs-only` drops `HEAD` silently, so the answer is one line and a
`symbolic-ref --quiet HEAD` follows for the branch name. It answers
`GitStamp { head?, ref?, index?: GitIndexStamp { mtime?, size, ino? } }`:
`head` absent when unborn, `ref` absent when detached, `index` absent when
none exists (a stat `NotFound`). Compare with `Equal.equals` or key a `Map`
by `GitStamp.key`. It does not see an unstaged edit, an untracked file,
config or any ref but `HEAD`'s, and a refreshing `git status` moves it
spuriously; the index part is stat data, so a same-size rewrite in the same
millisecond on a reused inode reads unchanged (git's racy case). Read-only:
not in `MUTATING_MEMBERS`. `integration/GitStamp.int.test.ts` holds it to
real git (commit, staging, same-commit branch switch, detached, unborn,
linked worktree, outside a repository). It takes the same
`GitLocateOptions` as the locating reads (#1729), and both of its
processes, the unborn branch's `symbolic-ref` included, run with the
repository variables removed under `ignoreRepositoryEnv`, so a caller that
located a repository with the option stamps that same repository rather
than the one an inherited `GIT_DIR` names (and reads the checkout's own
index, not `GIT_INDEX_FILE`'s). `GitCommand.stamp()` takes no option: the
removal travels as `runFor`'s `unset`, never on the invocation.

**`treeIdentity(cwd)`** answers both in one spawn
(`GitCommand.treeIdentity()`: `rev-parse --show-toplevel
--path-format=absolute --git-common-dir`; the toplevel comes first because
`--path-format` applies only to the options after it) as
`Option<TreeIdentity { toplevel, commonDir }>`. `Option.none()` covers a
directory outside any repository and one in a repository with no working
tree (a bare repository, or inside `.git`), the latter through the `"tree"`
classify kind. **`TreeIdentity.relation(self, that)`** (dual) answers
`"same-tree"`, `"sibling-worktree"` (one `commonDir`, two toplevels) or
`"different-repo"`. Both paths are git's physical, true-case answers, so
two identities compare as strings with **no realpath step**; compare git
output only with git output, never with a path the caller spelled. The
answer must be exactly two non-empty lines, so an older git that echoes the
flag fails as a `GitCommandError`.

**Inside a git hook the locating reads (`repoRoot`, `commonDir`, `gitDir`,
`treeIdentity`), `stamp` and `diffFile` take `{ ignoreRepositoryEnv:
true }`** (`GitLocateOptions`). git exports `GIT_DIR`, `GIT_INDEX_FILE` and
`GIT_PREFIX` to a hook, and a child git that inherits `GIT_DIR` with no
`GIT_WORK_TREE` takes its `cwd` as the top of the working tree: probed in a
linked worktree's `pre-commit` on git 2.56, `rev-parse --show-toplevel` from
`<worktree>/sub` answered `<worktree>/sub`, and from another repository's
directory it answered that directory. okfit walked the filesystem for `.git`
and then realpath'd the result to survive it (#1123). The option removes
git's own `rev-parse --local-env-vars` list from the child's environment —
the variables git clears before it runs a command in another repository —
as `undefined` values in the command's `env`, which the platform spawner
leaves out of the child; the list lives in `internal/repositoryEnv.ts`, and
the integration suite compares it with the installed git's answer. It is an
option on these reads rather than a `Git.layer` variant, and off by
default, for two reasons: a caller who sets `GIT_DIR` and `GIT_WORK_TREE` on
purpose (a bare dotfiles repository) wants them honoured, and a hook's staged
reads must keep `GIT_INDEX_FILE`, which under `git commit <paths>` names the
temporary index holding what is being committed.

Config reads are
scopeable and config writes are not; [the merged-read
gotcha](../gotchas/git-config-read-without-scope-is-merged.md) explains
the asymmetry.

### `Git` — the mutating tier

Covers checkout, the fetch family, the working-tree restore trio
(`reset`, `clean`, `restore`), branches, tags, stashes, remotes,
worktrees, `commit`/`push`/`pull`, config writes, staging and the
submodule and sparse-checkout operations. `reset` and `clean` fail
loudly on any non-zero exit, so a consumer can restore a tree before
retrying a non-idempotent operation; `clean` passes `--force`
unconditionally, since under git's default `clean.requireForce` a
forceless clean is a guaranteed no-op. `restore` is a separate member
from `checkout`, so `checkout`'s option-like-ref refusal is never
weakened to admit pathspecs. `branchCreate` is one member with two argvs
(`branch [-f]` or `checkout (-b|-B)`), because the delete-then-create
longhand swallows a real edge: `branch -D` refuses the currently
checked-out branch while `checkout -B` resets it fine. `isShallow` is a
dedicated predicate rather than a `revParse` mode, so that member's
contract stays "resolve this ref". `fetchUnshallow` is a distinct mode
and **the caller guards**: git rejects `--unshallow` in a non-shallow
repository and the method does not tolerate that (tolerating would
swallow every other fetch failure shape), so probe with `isShallow`
first; `fetch`'s `unshallow: true` follows the same rule and is refused
typed pre-spawn when combined with `depth`, exactly as git rejects the
pair. `fetch`'s `ref` accepts a full refspec passed through verbatim
(`src:dst`, optionally `+`-prefixed; the guard refuses only a leading
`-`) — never guess-transform a bare ref into a refspec, because under a
single-branch clone a bare-ref fetch updates only `FETCH_HEAD`, and the
`+refs/heads/<b>:refs/remotes/origin/<b>` form is the caller's own
decision. `fetchAny` composes a tag-then-branch fallback as a method,
routing on the caught error's `kind` rather than its stderr text — every
consumer of "fetch this ref, I don't know which kind it is" would
otherwise rebuild the same fallback on stderr strings; a
`kind: "refused"` error re-fails immediately since the plain form would
reject it identically, `NotARepositoryError` propagates from the tag
attempt, and when both attempts fail the plain fetch's error surfaces.
`configSet` writes repository-local, always, and offers no scope; its
guard on `key`, `value` and `file` is [a recorded
limitation](../limitations/git-config-set-refuses-dash-leading-values.md).

`configListWithScope(cwd)` is the read for the user's own settings: `git
config --list --includes --show-scope -z` (the `GitCommand` static
untrusted-mode discovery already ran, `--includes` now pinned), answered as
`ScopedConfigEntry` values whose `scope` is the `ConfigEntryScope` literal
union (`system`, `global`, `local`, `worktree`, `command`; any other token
fails typed rather than being guessed). It carries no origin. A scoped
`configGet`/`configList` cannot replace it: git turns includes off under a
scope flag, so a key in a file the global config `[include]`s or
`[includeIf]`s is missing there, while here an included entry reports the
including file's scope (probed, git 2.56). `-c` pairs and `GIT_CONFIG_COUNT`
entries, run-option `config` and untrusted mode's own pins among them, read
`command`; `includeIf "gitdir:"` is false when `cwd` is in no repository
(config.c `include_by_path` returns 0 with no gitdir). Tests point the user
scope at a file with `GitFixture.runOptionsWith({ globalConfig })` and
`GitFixture.git(cwd, args, { globalConfig })`, the one fixture pin a test may
replace.

Pinning a signing program under untrusted mode takes every program key:
gpg-interface.c treats `gpg.program` and `gpg.openpgp.program` as one
setting, last read wins, and the mode's `-c` pins (read after run-option
`GIT_CONFIG_COUNT` entries) put each key the repository sets back to the
caller's value for that same key, else git's default. Passing only
`gpg.program` against a repository's `gpg.openpgp.program` signs with the
default `gpg` (probed; pinned in `GitPatch.int.test.ts`).

**Untrusted mode is deny-by-default.** Its first layer holds the
repository's own config (local and worktree scope) to an allow-list,
`ALLOWED_KEYS` in `src/internal/allowList.ts`, before any spawn: what `git
init`, `clone`, `clone --sparse`, `sparse-checkout`, `submodule add`/`init`
and a branch's upstream write (`core.repositoryformatversion`, `filemode`,
`bare`, `logallrefupdates`, `ignorecase`, `precomposeunicode`, `symlinks`;
`core.worktree`, vetted by the work-tree check; `core.sparseCheckout` and
`sparseCheckoutCone`; `extensions.objectFormat`, `refStorage`,
`worktreeConfig`, never `partialClone`; `remote.<n>.url`/`pushurl`/`fetch`;
`branch.<b>.remote`/`merge`/`rebase`; `submodule.active` and
`submodule.<n>.url`/`active`/`update`/`branch`; `user.name`/`email`), and
the keys the owner admitted for ordinary checkouts: `core.autocrlf`, `core.eol`, `core.safecrlf`;
`index.sparse` (written by `sparse-checkout disable` into `config.worktree`, so without it an
un-sparsed checkout was refused for good) and `index.version`; `init.defaultBranch`, `pull.ff`,
`commit.gpgSign`, `tag.gpgSign` (okfit round 4); `branch.<b>.github-pr-owner-number`;
`core.hooksPath`, which the mode pins to `/dev/null` on every spawn;
`remote.<n>.tagOpt` (only `--no-tags`/`--tags`), `prune`, `pruneTags`;
`pull.rebase` (not interactive); `branch.<b>.vscode-merge-base`;
`lfs.repositoryformatversion`; and `filter.lfs.clean`/`smudge`/`process`/`required`
with exactly git-lfs's own values (`git-lfs clean -- %f`,
`git-lfs smudge -- %f`, `git-lfs filter-process`, `true`). `REFUSED_VALUES`
refuses an allowed key for a value that names a program, a local repository
or a helper: a repository remote or submodule address must be a NETWORK one
(`https`/`http`/`ssh`/`git` or scp-like; a local path or `file://` is
refused, the owner's ruling, since a push there runs that repository's
hooks), an `update = !cmd`, an interactive `rebase` or `pull.rebase`, a
`tagOpt` git does not read, an lfs filter value that is not git-lfs's own.
Anything else fails `GitCommandError` `kind: "refused"`,
`reason: "repository-config"`, the keys sorted in `keys`, never a value. It
subsumes the earlier include refusal (an include directive is off the list).
A checkout cloned from a local path names a local `remote.origin.url` and is
refused: the documented migration is a network `remote.origin.url` for a
fixture, pins alone (below) for a repository that is the caller's to read,
or no untrusted mode for a checkout that is yours. No hidden switch turns the
first layer off (an earlier
`Context.Reference` switch was removed: a string key is forgeable). The
suites that show the second layer against real git replace
`src/internal/allowList.ts` through `vi.mock`
(`__test__/allowListSeam.ts`); a module mock applies only in a fresh
process, so `@effected/git` joined `NEEDS_FRESH_PROCESS` in
`lib/scripts/test-tiers.ts`. The second layer gained
`GIT_NO_LAZY_FETCH=1` and `GIT_PROTOCOL_FROM_USER=0` (a local remote under
the mode needs the user's `protocol.file.allow=always` or
`GIT_ALLOW_PROTOCOL`), every repository `alias.<name>` emptied, protocol
policies put back to the user's or git's defaults, the credential helper
list reset to the user's own helpers, and `core.alternateRefsCommand`
pinned on every spawn. Each of those is shown against real git with the
first layer mocked out and a positive control. The push check always asks
git first (`GitCommand.remotePushUrls`, `remote get-url --push --all`), so a
remote named `host:repo.git` resolves as that remote; only when git knows
no such remote is a bare name (no `/`, no `:`) refused and anything else
treated as the caller's address.

**`repositoryConfig: "pin"` relaxes only the first layer.** okfit reads its
consumer's own repository under the mode, and ordinary checkouts fail the
allow-list (`commit.template`, a VS Code `branch.<b>.github-pr-owner-number`,
a tool's own section), so `untrusted: { repositoryConfig: "pin" }`
(`GitUntrustedOptions`, combinable with `reuse: "scope"`, accepted by
`layerRunOptions`) swaps `refusedRepositoryKeys` for
`pinRefusedRepositoryKeys`: it refuses only `core.sshCommand` in local or
worktree scope, and in any file that scope includes, plus `core.worktree` in
an included file, with the same `repository-config` error. Everything else of
the mode stays. Unknown
keys pass, so a program key git adds later is uncovered until the inventory
names it: that is why `"refuse"` stays the default and okfit keeps it for
mounted checkouts. `mergeRunOptions` keeps `pin` only while every scope that
turns the mode on asks for it, so a nested scope never relaxes the first layer
(`GitUntrustedPin.int.test.ts` carries okfit's fixture and the controls).

**Pin mode follows includes rather than refusing them (#1518).** The
overrides are computed from what git lists for `cwd`, and a conditional
include can resolve differently in another context (a `gitdir:` that matches
only in the worktree `worktreeAdd` creates, an `onbranch:` that matches after
a checkout, which a `reuse: "scope"` cache then outlives), so a listing alone
cannot be trusted to hold. Under `"refuse"` any local or worktree
`include.*`/`includeif.*` stays refused outright. Under `"pin"`,
`followIncludes` (`Git.ts`) reads every file a directive in the repository's
own files names, whatever the condition, nested includes too, and appends
their entries to the listing in the root file's scope, so
`untrustedOverridesFor` pins their programs exactly as if the repository had
listed them: a `-c` pin outranks every file in every context. It runs only
when the listing holds a repository-scope directive, so a checkout without
one costs no extra spawn. The chains start at `<GitCommand.commonDir>/config`
(local) and `<GitCommand.gitDir>/config.worktree` (worktree), never at the
listing's `--show-origin` paths, which git prints relative to the directory
it moved to (the work tree's top), not `cwd`. Every file is read through git
as a discovery read, `GitCommand.configEntriesIn` (`--file <path>
--no-includes --list -z`, parse only); a directive whose value git would
expand (`~/`, `~<user>/`, `%(prefix)/`) takes its path from
`GitCommand.includePathsIn` (`--type=path`), matched by position and refused
when git drops one (a `:(optional)` value, which an include itself reads
literally). git's path rules (config.c `handle_path_include`): a relative
path is joined, unnormalised, to the directory of the path the including file
was opened by, not its real path; a missing target is ignored. The target is
stat'ed through the layer's `FileSystem` before git opens it, so a FIFO, a
device or a directory is refused rather than read; `ENOTDIR`, which git
ignores as missing, maps to `BadResource` there and is refused too. A file
is followed once per (real path, real path of the directory it was opened
in): git resolves a nested relative include against the opened path's
directory, so one file reached through a symbolic link and directly can
include two different files, and both must be read. Its content is read
through git once by real path; each pair keeps the height of its chain, so a
pair reached again is still held to the depth limit. A target in any work
tree of the repository (the current root and every non-bare entry of
`GitCommand.worktreeList`, so the main tree is covered from a linked
worktree) is refused, existing or not: a checkout, even one outside the kit
inside a `reuse: "scope"` block, changes its content under the cached
overrides. The path is walked one component at a time as the OS resolves it:
each entry is placed by its physical parent (a tracked symbolic link counts
as in the tree wherever it points), each resolved real path is placed too,
and a missing component by its nearest existing ancestor. Placement compares
identity (`stat` device and inode, the real path where a platform reports no
inode), never spelling, so a case-folding or normalising filesystem cannot
respell a path out of the tree. Exempt: a tree's own `.git` directory, and a
git or common dir that lies in no work tree; a repository directory anywhere
else inside a tree is not exempt. Mutating members clear the cache, and an
outside checkout does not rewrite config in an exempt directory; what stays
open is the [reuse-scope
limitation](../limitations/git-pin-reuse-assumes-included-files-hold.md). The cached `.gitmodules`, the other
branch-dependent input, is re-checked on every hit (see discovery reuse). Refused, naming the
directive's key: an empty or unexpandable path, a work-tree target, a cycle
(a pair already on the chain), a target deeper than git's `MAX_INCLUDE_DEPTH` (10: a chain of
ten included files reads, an eleventh fails, as git's own read does), or a
target that exists but git cannot read or parse. An ACTIVE cycle or
over-deep chain fails git's own listing first, as a `kind: "failed"` error
rather than a refusal. `core.worktree` in an included file is refused
because git reads it during setup, before any `-c` pin, and the work-tree
check vets only the context it runs in. Includes in global or system config
and a caller's own `-c include.path` stay allowed and are not followed by
this step. Fixtures: `GitUntrustedPinIncludes.int.test.ts`.

Config-defined hooks (`hook.<name>.command` + `hook.<name>.event`) run
whatever `core.hooksPath` says (hook.c), so the mode pins
`hook.<name>.enabled=false` for every friendly name the repository's config
gives a command or an event, and puts a repository's `hook.<name>.enabled`
or event-wide `hook.<event>.enabled` back to the user's value when the user
set one. A user hook the repository does not touch still runs; one it
extends (a command or event added to the user's name) is disabled. The
fixed pins gained `maintenance.auto=false` and `gc.auto=0` (auto maintenance
after `commit`, `fetch` or `pull` ran `gc --auto`, whose cruft repack runs
`gc.recentObjectsHook`), and `core.editor=:` and `sequence.editor=:`.
`GitCommand.pull` now always spells how a pull integrates, `--rebase` or
`-c pull.rebase=false`, so `pull.rebase` (`interactive` included) never
decides, mode or not. The merge is command-line config, not `--no-rebase`,
because git downgrades a configured `pull.ff=only` to `--ff` whenever
`--rebase` or `--no-rebase` is on the command line (builtin/pull.c). Under the mode, `push` reads the scoped listing
and refuses (`reason: "repository-local-remote"`) a destination the
repository chose that is a local path or `file://` URL, worked out as
remote.c does (`pushurl` else `url`, `pushInsteadOf` then `insteadOf`,
longest prefix): git clears the command-line config for a local
transport's child, so no pin reaches the receiving repository's hooks. A
caller-passed local path still pushes, and fetch, ls-remote and clone from
a hostile local repository were probed to run nothing of it, so they are
not refused (the kit's own fixtures clone from local remotes). Chosen over
pinning `protocol.file.allow=never` because an inherited
`GIT_ALLOW_PROTOCOL` beats every `protocol.<name>.allow`, and because that
pin would also break the safe local fetches.

The inventory of every key git runs as a program (from git-config(1),
`Documentation/config/*.adoc` at git 2.56) lives in
`packages/git/__test__/untrustedInventory.ts` with a disposition each:
pinned (fixed: `core.fsmonitor`, `core.hooksPath`, `core.editor`,
`sequence.editor`, `maintenance.auto`, `gc.auto`, `log.showSignature`,
`protocol.ext/fd.allow`, `submodule.recurse`; when set: `hook.<name>.*`,
`filter.<d>.clean/smudge/process`, `merge.<d>.driver`, the five gpg keys,
`core.alternateRefsCommand`, `submodule.<n>.update`; by environment:
`core.gitProxy`, `core.askPass`; by flag: `remote.<n>.uploadpack` and
`receivepack`), refused (`include.*`, `includeIf.*`; the push-target keys),
unreachable (`gc.recentObjectsHook`, `maintenance.*`, `core.pager`,
`pager.*`, `diff.external`, diff drivers' `command`/`textconv`, `alias.*`,
`interactive.diffFilter`, `trailer.*.cmd`, `difftool.*`, `mergetool.*`,
`man.*`, `browser.*`, `guitool.*`, `uploadpack.packObjectsHook`) or left
(`credential.helper`, `core.sshCommand`, `remote.<n>.vcs`).
`__test__/GitUntrustedInventory.test.ts` fails when a documented program key
has no disposition, or when an inventoried argv or fixed pin is missing from
a member's spawn over a hostile listing.

A repository-defined `merge.<name>.driver` is pinned under the mode (both
sets) to the user's value for that key, else to `MERGE_DRIVER_NEUTRAL`,
`git merge-file --marker-size=%L -L %X -L %S -L %Y %A %O %B`. A driver name
the repository defines shadows git's built-in drivers (merge-ll.c
`find_ll_merge_driver` searches user drivers first) and no config removes
one, so the command is replaced: git's own text merge, with the built-in
driver's labels and marker size, exiting non-zero on a conflict as an
external driver must. `gpg.ssh.defaultKeyCommand` joined the signing pins,
neutral `false`. Pinned in `GitUntrustedConfig.int.test.ts` with controls:
the include refusals (unconditional, worktree `gitdir:`, `onbranch:`, a
worktree-scope `includeIf`), configured hooks, maintenance, the editor and
the pull flag, the push refusal, the
merge pin under `apply --3way`, `pull` and `stashPop`, a clean merge staying
clean, a user-scope driver still running, and the key command. The untrusted
TSDoc lists the overridden program families and the members that can still
run a repository-named program: the network members through
`credential.helper`, `core.sshCommand` or a `remote.<name>.vcs` helper, and
`add` of a gitlink and the recursing writes through a nested repository's
own programs.

The mode also makes the object store answer for itself (#1557). Three
things in a repository change what a commit's history *is* without
touching the commit, and none is a program, so the inventory above does
not reach them: a `refs/replace/` ref (an object answered in place of
another), `info/grafts` (parents rewritten) and a `commit-graph` file
(parents and generation numbers git reads instead of the commits, with no
check that they match). The mode sets `GIT_NO_REPLACE_OBJECTS=1` and
`GIT_GRAFT_FILE=/dev/null/effected-git-no-grafts` as pins, and
`core.commitGraph=false` among the fixed `-c` pairs of both sets. The
graft path is one that cannot exist (a path under a device node), which
git reads as no grafts and without a warning (probed, git 2.56); an empty
value would mean the default file. Being pins, they beat a
`GIT_GRAFT_FILE` or a replace setting of the caller's own under the mode.
The package declares no git floor, and none of the three raises one:
`GIT_NO_REPLACE_OBJECTS` and `GIT_GRAFT_FILE` predate every member here,
`core.commitGraph` is git 2.18, and an older git ignores a config key it
does not know. `GitHardenedPath.int.test.ts` builds each of the three in
a fixture (a replace ref, a graft line, a forged commit-graph whose
parent index names no commit) and shows `revList` answering the lie
without the mode and the true history under it.

`apply` and `applyReport` take `builtinMergeDrivers: true`, a per-call
"git's own merge only" for a three-way apply, whatever the mode. The
mode's pin covers a driver the *repository* defines and leaves the
user's alone; this option replaces every `merge.<name>.driver` the merged
configuration holds, at any scope, with `MERGE_DRIVER_NEUTRAL`, so a
`.gitattributes` line can route a file to no configured program. It costs
one `config --list --show-scope` and applies only with `threeWay` (a
plain apply merges nothing). The pins ride the apply's own spawn after
the mode's overrides, as `-c` pairs or as `GIT_CONFIG_COUNT` entries for
a name holding `=`. The fixture test sets a user-scope driver that writes
a marker file and shows it run without the option and not with it.

`raw(cwd, args, { stdin, network })` is the typed escape hatch (#1557):
one git subcommand the package has no member for, run through the same
path as every member (the pins, `withRunOptions`, untrusted mode's write
set, the timeout, redaction of URL-shaped arguments) and answered as a
`GitRawResult` (`stdout`, `stderr`, `exitCode`) whatever git's exit code
was. Only a spawn failure, a timeout or a refusal fails, as
`GitCommandError`. It is in the mutating tier because nothing can say an
arbitrary subcommand is a read. The first argument must be a subcommand
name (`/^[a-z][a-z0-9-]*$/`): an option there is git's own (`-c`, `-C`,
`--git-dir`, `--exec-path`, `--config-env`) and would be read after the
pins, so it is refused before any spawn, as is an argument holding a NUL;
the refusal carries `args: []`, since nothing has classified those
arguments as safe to store. `network: true` routes through
`runForNetwork`, and the `ext::` and `fd::` transport defaults apply
either way. `classify` has a `"raw"` kind that answers the collected run
as it is, so the "no other path reads stderr or the exit code" rule
holds: `raw` reads neither, it hands them over. The README's
`Run.collect` recipe stays for a caller that wants none of the hardening.

`commit`'s `sign` option decides signing over the repository's config:
`true` is `--gpg-sign`, `false` is `--no-gpg-sign`, left out passes
neither. A signature git could not make fails `SigningFailedError` (no
commit written), apart from every other commit failure; see the
`"commit"` and `"commitSigned"` rows of [the classification
decision](../decisions/git-classification-happens-once.md) for why an
ssh-keygen failure is only read as one under `sign: true`.

`wouldOverwrite(cwd, ref, { untrackedParents, submodules })` is the
read-tier guard before a forced move
(`checkout -f`, `reset --hard`), ported from okfit's `wouldLose` (#1530).
It answers sorted `OverwriteEntry` values (empty = safe) and composes
existing members from the repository root: `ls-tree` of `HEAD` (skipped
on an unborn `HEAD`) and of `ref`, both name-only diffs with
`renames: false`, the untracked listing and the
ignored listing with `directory`. Every tracked change is `modified`.

Three gaps against the consumer's own check were closed (#1543), and the
answer is the union of both (nothing the member reported before was dropped). A
path is named once, under the first of these that finds it:

- **A changed submodule** is `submodule-modified`. The unstaged diff runs
  twice, with `ignoreSubmodules: "all"` and with `"none"`, and a path only
  the second names is a gitlink whose checked-out commit moved or whose
  work tree holds changes or untracked files. The move writes nothing
  inside a submodule, but it moves the gitlink those changes were made
  against, which is why it is its own reason and not `modified`. Under
  untrusted mode `none` is raised to `dirty` (the mode never lets git
  descend with the repository's settings), so only a moved commit is
  named there. `submodules: false` drops the second diff, for a caller
  that counts only what the move writes.
- **A path `ref` removes** (`HEAD` tracks it, the target does not). A
  local edit to it was already `modified`. Its parents are now walked
  like a written path's: a parent that is no longer a directory (a
  symbolic link where the tracked directory was, never followed, or a
  file) is a `kind-change` on the parent, and the path itself can be a
  `fold-collision` or `unreadable`. There is no opt-out: no caller wants
  a removal through a link left unreported.
- **A parent directory `HEAD` does not track** above a path `ref` writes
  is `untracked-parent`, or `ignored-parent` when git ignores it, with
  `found: "directory"`. `HEAD` tracks a directory when it tracks a path
  under exactly that spelling, so a directory holding only untracked or
  ignored content, or nothing git lists, is the user's own. Only the
  outermost such directory of a path is named, and the walk goes on
  below it, so a file in the way deeper is still found. git itself
  checks out into such a directory without a word, so this is the one
  case reported where git loses nothing byte for byte;
  `untrackedParents: false` leaves it out for a caller that means to
  write beside the user's files.

This is a behaviour change for a caller that read an empty answer as
"safe": a dirty submodule and a write into an untracked or ignored
directory now make the answer non-empty, and an ignored file inside an
ignored directory is reported with its directory beside it.

For each path `ref` writes, its parents and then the path itself are
looked at on the host with `lstat`, never followed, plus the parent's
directory listing: `lstat` decides whether the volume finds a name, and
the listing decides whether it holds that exact spelling. A found-but-not-listed
name is a `fold-collision`, so the volume's real folding decides
rather than `core.ignorecase`. A repository copied between volumes can
carry the wrong value, so it is deliberately not consulted.
`core.precomposeunicode` is read so a decomposed spelling git reads as
the precomposed one is not reported. It is read through
`GitCommand.configGetBool` (`config --type=bool --get`), never a plain
`--get` compared with `"true"`. git canonicalizes `yes`, `on` and `1`, and
a plain read prints a bare key (true) and `key =` (false) both as an empty
line (probed, git 2.56; the #1536 review). Unset is false, and a
non-boolean value fails as git does. A failed lookup other than absence
is `unreadable`, so the answer fails closed. A tracked directory becoming a file is
no loss unless the untracked or ignored listings hold something under
it, and a new submodule over a directory is no loss (git leaves the
content). The unit suite runs the fold and unreadable cases on memfs
(`caseSensitive: false`, an `lstat` fault); the integration suite runs
each reason on the real disk, its fold test skipped where the temp
volume is case-sensitive, and shows `checkout -f` really replacing an
untracked file.

Replaying working-tree edits into another checkout is two members. The
read-tier `workTreePatch(cwd, ref, { exclude })` answers `git diff
--binary --full-index` of the whole work tree against `ref` as a
`Uint8Array`, untracked non-ignored files included, every format flag
pinned against `diff.*` config, excludes rendered as
`:(exclude,top,glob)<pattern>`. `include` roots replace the `:/` positive
pathspec with one `:(top,literal)<root>` each, so a root is matched
literally from the work tree's root and a caller can carry only named
roots and fail closed: include narrows first, exclude subtracts from what
it kept. An empty `include` is refused typed (exclude-only pathspecs would
read as the whole tree), and so is a root git would match against nothing
(absolute, or with an empty, `.` or `..` segment; probed, git 2.56). The
intent-to-add step keeps `:/` even under `include`, because `git add`
fails fatally on a root that matches nothing and that step writes only the
discarded index copy. With `--find-renames` and the narrowed pathspec, a
move into a root is the new file alone and the deletion outside it stays
out of the patch (integration-tested). An untracked file enters a diff only
through an intent-to-add entry, which writes the index, so the member
copies the index (`--git-path index`) into a scoped temporary directory
and points `GIT_INDEX_FILE` at the copy for its `add --intent-to-add`
and `diff` spawns: the real index is only read and stays byte-identical
(an integration test compares its bytes, with a control that runs the
intent-to-add step on the real index and sees them change). The copy
keeps the real index's mtime: git compares the content of a "racily
clean" entry (one as new as the index file) instead of trusting its stat
data, and a copy stamped at copy time would hide a same-size edit made in
the second the index was written. Two writes
were probed and closed or accepted: a split index makes git write a new
`sharedindex.<oid>` into the repository directory, closed by `-c
core.splitIndex=false` on both spawns; and git writes the empty blob
(`e69de29b…`) that every intent-to-add entry names, once, when it is
missing, which is accepted and documented. Collecting a patch as text
would replace a non-UTF-8 file's bytes, so `runCollected` has a bytes
mode (`Collected.bytes`) the member alone uses. An index with unmerged
stages (read from the copy with `ls-files --unmerged -z`, so a conflict
from `stash pop` or `apply --3way` counts, not only an operation's
markers) fails `UnmergedPathsError` with the paths, since the conflict
markers would ship as hunks; an untracked nested repository travels as a
gitlink, a documented caveat a test pins. The mutating `apply(cwd,
patch, { threeWay, index })` feeds the patch on stdin with
`--whitespace=nowarn` pinned, and fails `PatchDoesNotApplyError`
(nothing written) or, under `threeWay`, `ApplyConflictError` with the
conflicted paths (everything written, markers included).

`apply` also takes `check` (`--check`: nothing is written, the same two
errors say why the patch would not apply) and `reverse` (`-R`); the two
together answer "is this patch already applied here". `git apply --3way
--check` exits 0 for a patch that would merge with conflicts and says so
on stderr alone, with no `U <path>` report, so the `"apply"` row reads
`Applied patch to '<path>' with conflicts.` whatever the exit code and
`ApplyConflictError` is raised under `check` too (probed, git 2.56). A
file git cannot merge three-way (a binary file both sides changed,
`warning: Cannot merge binary files: <path> (ours vs. theirs)`) is
reported conflicted with no marker and the checkout's side left in the
working copy; `ApplyConflictError.keptOurs` (an optional key, so an error
built without it still decodes) names those paths. `applyReport` runs the
same apply and answers an `ApplyReport` value in place of the two errors:
one `git apply --numstat -z` first lists the files the patch covers
(NUL-terminated, so exact), then each is `clean`, `conflicted`,
`kept-ours`, `rejected` (git named it as a reason for refusing) or
`not-applied` (refused for another file's sake: git applies all or
nothing, so the issue's four-value union needed a fifth). The outcome
strings come from `classify` like every other reading of stderr.

`workTreePatchEntries` is `workTreePatch` answered as `{ patch, entries }`,
one `GitPatchEntry` per file with the id of the blob the patch produces
(`postimage`). The entries come from the pure `GitPatch.entries`
(`GitPatch.ts`), which reads the per-file headers of any git patch in one
pass over its bytes and never a hunk: `diff --git`, the extended headers,
`index <pre>..<post>`, C-quoted names with octal escapes. A line beginning
`diff --git` and a space is always a header, because every hunk line begins with a
space, `+`, `-` or `\` and a binary patch's lines hold no space. git
writes no `index` line for a file whose content is unchanged (a mode-only
change, a rename with no edit), so the member fills those two ids from
one `ls-tree` of `ref`. Returning the ids from `workTreePatch` itself
would have changed its `Uint8Array` answer, so the member is separate and
the old one is untouched.

`hashObject(cwd, content, { type, write, path })` is `git hash-object
--stdin`, and `hashFile(cwd, path, { write })` the blob id the index
would record for a file, `Option.none()` when nothing is there. Both
write nothing unless `write` is set, which makes them option-gated
mutating members. `hashFile` never follows a symbolic link: it `lstat`s
first and hashes a link's target text, as the index records a link, where
`git hash-object <path>` would open the file it points at. A patch's
`postimage` compared with `hashFile` of a working file is how a caller
tells "this file already holds exactly what the patch produces" with
nothing applied.

`checkoutExpecting(cwd, ref, expected, { detach, branch })` is the guarded
form of a forced checkout (#1578): each `CheckoutExpectation` names a
root-relative path and the blob id the caller last saw there (`hashFile`'s
answer, `Option.none()` for nothing), and a named path is replaced only
while it still holds that blob. It exists because a caller's own
compare-then-`checkout --force` loses whatever is written between its last
read and git's write, and no comparison made outside the switching process
can close that. The check is git's own, made by the process that rewrites
the files:

1. The member creates `index.lock` exclusively (git's own lock, so no
   other git process writes the index) and uses that file as a private
   copy of the index (`copyIndex`, mtime kept, as `workTreePatch` copies).
2. `update-index --index-info` sets each named path's entry to the
   expected mode and blob, or removes it for a path expected to hold
   nothing. The same entries go into a second index read from `HEAD`,
   whose `write-tree --missing-ok` is the *expected tree*: `HEAD` with
   each named path as the caller described it. The blob need not exist.
3. `update-index -q --really-refresh` has git compare every entry with its
   file. git hashes the file as `git add` would (filters and end-of-line
   conversion applied) and records stat data only on a match, so
   `ls-files --modified --deleted -t` then lists exactly the named paths
   that differ: `CheckoutExpectationError` with `caughtBy: "compare"`.
4. `read-tree -m -u --index-output=<real index> <expected tree> <commit>`
   is the switch. unpack-trees `lstat`s every path it is about to replace
   and refuses when one no longer matches the stat data step 3 recorded
   (`verify_uptodate`), or when an untracked file stands where the target
   adds a path (`verify_absent`); only then does it write, and only on
   success is the real index replaced, by rename. The `"readTree"` kind
   reads its one `error:` line into a `treeRefusal`: a named path is
   `CheckoutExpectationError` with `caughtBy: "switch"` (a second
   comparison fills in the other paths, since git names the first only),
   any other path is `CheckoutWouldOverwriteError`.
5. The lock is released and an ordinary `checkout`, which finds nothing to
   write, moves `HEAD` and the branch. With `detach` or `branch` it is given
   the commit resolved in step 1. Without them it is given `ref`, so `HEAD`
   attaches to a branch, and `ref` is resolved again first: when it no
   longer names that commit the call fails with the files switched and
   `HEAD` not moved, rather than following the name.

Merging from the expected tree rather than forcing is what decides the
paths the caller did not name: they behave as in a plain checkout (carried
when the target does not change them, a refusal when it does), never as
under `--force`. A named path that neither the index nor the target holds
is left in place and compared with `hashFile`, since nothing would replace
it. A symbolic link is the one entry git compares against a stored blob
(`ce_compare_link`), so the member writes the blob of the link's current
target first; that decides nothing, because a differing id still differs.

Steps 3 and 4 pin `core.trustctime=true`, `core.checkStat=default`,
`core.ignoreStat=false` and `core.fsmonitor=false` (`EXPECT_PINS`): probed,
a repository with `trustctime=false` let a same-size write with a restored
mtime through, and a file-system monitor would answer in place of the
`lstat`. What remains, probed against git 2.56 and stated in the TSDoc:
the time inside the switching process between its `lstat` of a path and
its write of that path; a named file deleted after step 3 (unpack-trees
treats `ENOENT` as safe to write); a same-size, same-inode write that
restores an old mtime within the same wall-clock second as the file's last
change time; and an ignored untracked file, which every checkout
overwrites. A failure before step 4 leaves the index byte-identical; a
failure of step 5 leaves the files and index at the target with `HEAD`
where it was, and the `GitCommandError` says so.

`objectInfo(cwd, object)` answers `Option<GitObjectInfo>` (id, type,
size) through `cat-file --batch-check`, the name on stdin: a missing
object, a missing parent (`<id>^2`) and a failed peel (`<name>^{commit}`)
are all `Option.none()`, never a failure, which is what a caller reading
`rev-parse --verify`'s stderr was working around. `readObject(cwd, oid)`
answers `Option<GitObject>`: the raw bytes of a full object id from
`cat-file --batch`, then hashed again by `git hash-object -t <type>
--stdin` in the repository's own object format, failing
`ObjectHashMismatchError` when the bytes do not hash to the id. git
trusts an object's name on every read (`cat-file`, `log` and `rev-parse`
answer a loose object file planted under another id; an integration test
plants one), so this is the one read whose answer proves its own content.
The hash is git's rather than core's `Digest`, because a `Digest`
requirement would have to enter `Git.layer`'s `R`, and git already knows
the repository's format. Both reads pass `--no-replace-objects`, so a
`refs/replace/` stand-in is never answered. `hash-object` refuses a
malformed commit, tree or tag, so such an object fails as a
`GitCommandError` instead of being answered.

`conflictMarkers(cwd, { paths, untracked })` reads the files, where
`UnmergedPathsError` and `lsFiles` read the index: one `git grep` for
git's own marker rule (`<`, `=`, `>` or `|` seven times, then whitespace
or the line's end), every `grep.*` setting pinned, then
`ls-files --unmerged` to tag each file `unmerged`. A path staged with its
markers still in place is the case no index read shows. Each line carries
its `kind`, since seven `=` is also a Markdown heading underline. The
pure `ConflictMarker.scan` (`ConflictMarker.ts`) reads the same rule from
a text, and the member classifies grep's lines with the same function.

**`@effected/git/conflict-marker` is that scan with no dependency (#1581).**
`src/conflict-marker.ts` is a third entry point whose module graph imports
nothing, neither `effect` nor a node built-in, so a script that runs before
anything is installed (okfit's pre-commit hook kept its own copy) can load
the built file. It exports `scanConflictMarkers(text)`, answering plain
`ConflictMarkerLine { line, kind }` objects, `conflictMarkerKind(line)` for
a caller already reading line by line (`undefined` for no marker: the entry
cannot name `Option`), and the `ConflictMarkerKind` union. There is one
implementation: `ConflictMarker.scan` maps the plain objects through
`ConflictMarker.make`, and `Git.conflictMarkers` classifies grep's lines
with `conflictMarkerKind` from the same module. The function names avoid the
`ConflictMarker` class's own, and the entry is not re-exported from the
root. Never add an import to that file: `__test__/conflict-marker.test.ts`
walks the built entry's graph and expects no specifier at all (control: the
class module's two), and loads it under `node` in a directory where
`effect` does not resolve (control: the class module fails there). The
published manifest still declares the `effect` peer, so the promise is about
what the entry loads, not about what a package manager installs beside it.

**`@effected/git/commit` is commit-message plumbing with no IO.**
`src/commit.ts` is a fourth entry point over `CommitMessage.ts` and
`CommitRules.ts`; it replaces commitlint for a consumer that validates a
pull request's proposed squash commit inside a Cloudflare Worker, so its
module graph reaches `effect` and `@effected/source` (for
`EditDistance.suggest`, a zero-dependency pure package) and nothing else:
no `node:` module and no module of the root. `__test__/commit-entry.test.ts`
walks the source and the built graph with `ModuleGraph` (control: an
in-memory graph reaching `node:child_process` through a relative module),
and checks `@effected/source` for `node:` imports too. It is not
re-exported from the root.

`CommitMessage.parse(text, { commentPrefix })` is total: every string
parses, and what a message gets wrong is a rule's to report. That is why
it is a sync `parse` with no `parseResult` / `Effect` twin (the
`GitRemote.parse` precedent; nothing can fail, so there is no span
either). Cleanup is `git commit`'s default for an edited message: cut at
the exact scissors line, drop comment lines, strip trailing whitespace
(git's isspace, so a CRLF break reads as one), drop leading and trailing
blank lines and collapse blank runs. Every line number is the 1-based
raw line, so a diagnostic points at the editor's line. A header that is
not conventional parses with `type`, `scope` and `subject` absent rather
than failing, so `type-empty` and `subject-empty` report it, which is
commitlint's own behaviour. The trailer block is git's
`find_trailer_block_start` (last paragraph after the title, all trailers,
or a quarter with a `Signed-off-by:` / `(cherry picked from commit`
line), with `:` and `#` as separators (`trailer.separators=":#"`) and
`BREAKING CHANGE` as the one spaced token. Lines of the block before its
first trailer end the body; a non-trailer line inside it belongs to
neither but stays in `lines`.

A rule is a plain `{ name, severity, check }` object, `check` returning
any iterable of `{ message, line?, suggestion? }`, so a house rule is a
literal. `CommitRules.run` returns a `CommitReport` (`valid` counts
errors only, `format` renders plain text or paints through a caller's
`paint`, escaping control and bidirectional characters from the
untrusted message). `CommitRules.configure` re-grades or drops rules by
name and throws a `RangeError` on a name no rule has.
`CommitRules.conventional` is config-conventional's set at its
severities, every length 100 in code points, with `signed-off-by`
opt-in. The body and footer line rules skip a line holding an `http://` or
`https://` URL and a `Token: Name <email>` trailer line, as
`@commitlint/ensure`'s `max-line-length` does (#1823; read at 21.3.0);
`header-max-length` exempts nothing. Not ported: `subject-case`, `type-case`,
`header-trim` and commitlint's default ignores. `__test__/CommitMessage.hostile.test.ts`
holds parse plus the conventional run linear on seven shapes (control:
a per-footer line scan in `footer-max-line-length` measures about 10x).

`push` takes `expect: { ref, sha }`, an explicit lease spelled
`--force-with-lease=<ref>:<sha>` in place of the bare flag (`sha` left
out requires that the ref not exist). The bare lease measures against a
remote-tracking ref, which a URL remote has none of, so git refuses every
such push as `stale info`; the explicit form needs none. A `ref` holding
a colon, a space or a control character, or a `sha` that is no full
lowercase hex id, is refused before any spawn: git splits the token at
its first colon and resolves anything else as a local name.

`commitsThatAdd(cwd, paths, options?)` is the option-gated member: a read
by default, mutating only with `deepen`. It answers, per path and aligned
with `paths`, `Option` of the sha of the commit that added it (`git log
--diff-filter=AC --follow --max-count=1 -- <path>`, the lookup
`@changesets/git`'s `getCommitsThatAddFiles` runs, which its integration
suite uses as an oracle). A hit with no parents is a root commit only in a
complete repository. In a shallow clone it is the boundary commit, which
git reports as adding every file it holds, so it is never credited: the
member fails `ShallowHistoryError` (`cwd`, the unresolved `paths`, the
`rounds` spent) unless the caller passed a `GitDeepenPolicy` (`by`
default 50, `maxRounds` default 20, `remote` default `origin`). Deepening
is opt-in because it fetches and grows the clone; each round runs `git
fetch --deepen=<by>` and retries only the unresolved paths. The literal
`--` before the path is a deliberate divergence from upstream, which
omits it and so answers `undefined` for a path no longer in the working
tree.

### Mounting a checkout

okfit's `bundles mount` asked for the members that make a declared
checkout present, and they are typed here rather than in a consumer.
`clone(cwd, { url, directory, depth?, branch?, noCheckout?, sparse?,
filter? })` runs `git clone … -- <url> <directory>` through
`runForNetwork`; `cwd` need not be a repository, so its `"clone"` kind
skips the not-a-repository row, and a `--branch` the remote lacks
(`Remote branch <b> not found in upstream origin`) is `UnknownRefError`.
`aheadBehind(cwd, left, right)` is `rev-list --left-right --count
<left>...<right> --` as an `AheadBehind { ahead, behind }`; it works in a
shallow clone, counting to the boundary, but a later `fetch --depth`
rewrites the boundary. `sparseCheckoutList(cwd)` answers a
`SparseCheckoutState { enabled, cone, patterns }`, reading git's exit 128
`this worktree is not sparse` as `enabled: false` through the
`"sparseList"` kind, and `core.sparseCheckoutCone` (unset is cone) for
`cone`. The key is read through `configGetBool` as git reads a boolean: a
bare key is cone mode, and a plain `--get` would print it as an empty line,
which `gitBoolean` reads as false. Every boolean config read in `src/` goes
through `configGetBool`. In cone mode `patterns` is canonical, by the public
`SparseCheckoutState.canonicalCone(dirs)`: each directory normalized as git's
`strbuf_to_cone_pattern` normalizes it (builtin/sparse-checkout.c: git's
spaces trimmed, then `strbuf_normalize_path`, so leading, trailing and doubled
`/` collapse, `.` goes and `..` removes the segment before it; an entry whose
`..` climbs above the root is dropped, since git refuses the list with "could
not normalize path"; probed: `set --cone b//c`, `./b/c`, ` b/x/../c ` and
`--skip-checks /b/c` all list `b/c`), empty entries dropped, deduplicated, every directory inside
another listed one dropped (`a/b` under `a`, while `ab` is not inside `a`), and
sorted by UTF-16 code unit. git applies the same reduction (`set --cone a/b a
c/ d/e ab` lists `a`, `ab`, `c`, `d/e`), so a caller canonicalises the list it
is about to set with the same static and compares element by element to tell
a reapply that changes nothing, whatever order `sparseCheckoutSet` was given; a non-cone list stays in file order, where order is meaning. Right after `clone --sparse` it answers `{ enabled: true, cone: true,
patterns: [] }`: cone mode with no directory, the root files only. `sparseCheckoutSet` answers a `SparseCheckoutSetResult {
leftBehind, untrackedDirectories }`, read off the exit-0 warnings git
prints instead of refusing (the `"sparseSet"` kind, the one place a
success reads stderr); git warns about an untracked directory only when
the narrowing would otherwise remove it. `submoduleAdd` takes `branch`
(`-b`) and `name` (`--name`), and `submoduleUpdate`'s TSDoc records that
`--init` detaches an ahead submodule back to its pin and restores no
sparse selection.

`infoExcludeList(cwd)` and `infoExcludeAdd(cwd, pattern)` resolve the
file with `git rev-parse --git-path info/exclude` against `cwd`, which is
the common directory's file in a linked worktree and
`.git/modules/<name>/info/exclude` in a submodule (both pinned by the
integration suite). The list drops blank lines and `#` comments; the add
appends the exact line only when absent (answering whether it wrote),
keeps the content, a byte order mark and the file's line breaks, creates
`info/` when absent and writes atomically. A pattern that is blank, spans
lines or starts with `#` is refused typed. An IO failure is a
`GitCommandError` with `detail`, so the error channel stays this
package's own. The parsing and the append are pure functions beside the
service; only the read, `makeDirectory` and the write are IO.

**One-call state.** `workTreeState(cwd)` is one `status --porcelain=v2
--branch -z --untracked-files=normal --ahead-behind --no-renames`, parsed into
`WorkTreeState`: `branch` (absent when detached), `head` (absent on an unborn
branch, git's `# branch.oid (initial)`), `upstream` as `WorkTreeUpstream`
(short name, ahead, behind, and `gone` when `# branch.upstream` has no
`# branch.ab` line, the same answer `upstream` gives), and `staged`,
`unstaged`, `conflicted`, `untracked` from the records' XY. Every
output-shaping flag is explicit, so `status.aheadBehind`, `status.renames`
and `status.showUntrackedFiles` change nothing; `-z` keeps a path holding a
newline from reading as a header, and a rename record's second path field is
skipped rather than read. The existing `status` member and its porcelain v1
argv are untouched. The header grammar, `(initial)`, `(detached)` and the
gone upstream are pinned against real git in
`__test__/integration/GitCheckoutState.int.test.ts`.

`submoduleState(cwd, path)` answers `Option.none()` for a path the working
tree's `.gitmodules` does not register, else a `SubmoduleState`: the
`GitmodulesEntry` (read with the pure `Gitmodules` model from the WORKING
TREE file, the one git's submodule commands read and `submoduleAdd` /
`set-url` / `set-branch` write before any commit; git's own fallback to the
index and `HEAD` when the file is absent is not followed), `recorded` (the
index's stage-0 gitlink from `ls-files --stage`, the commit `submodule
status` compares), `initialized`, `checkout` and `differs` from `submodule
status`'s ` `/`+`/`-` prefixes, and `conflicted` (an unmerged gitlink or the
`U` prefix). `path` is root-relative and the reads run at the work tree root.
It reads the working tree's `.gitmodules` through the layer's `FileSystem`, like `infoExcludeList`. A path with no
stage-0 gitlink skips `submodule status`, which refuses one.

**The in-progress operation.** `WorkTreeState.operation` is `"merge"`,
`"rebase"`, `"cherry-pick"`, `"revert"` or `"bisect"` when the checkout is
stopped in one: the first of `MERGE_HEAD`, `rebase-apply`, `rebase-merge`,
`CHERRY_PICK_HEAD`, `REVERT_HEAD`, `sequencer/todo`, `BISECT_LOG` that
exists, in `git status`'s own order (wt-status.c `wt_status_get_state`), each
located with one
`rev-parse --git-path a --git-path b …` (`GitCommand.gitPaths`, so a
submodule's `.git/modules/<name>` and a linked worktree resolve as git does)
run concurrently with the status, then a `FileSystem.exists` of each answer.
The existence check is a `FileSystem.exists` through the services
`Git.layer` resolved (as for `infoExcludeList` and `submoduleState`), not a
git call, because no git command reports the
state in a parseable form: porcelain v2 leaves it out and the long status
says it in prose; a stat spawns nothing, so the member costs two processes.
A `git am` in progress reads as `"rebase"` (git keeps both in
`rebase-apply`). A multi-commit cherry-pick or revert whose stopped step was
resolved and committed leaves only `sequencer/` (no `CHERRY_PICK_HEAD` or
`REVERT_HEAD`; probed, and `git status` still says "Cherry-pick currently in
progress"), which the bare file list missed (okfit #1490). The todo list's
first command names it, as git's `sequencer_get_last_command` reads it:
`pick`/`p` is `"cherry-pick"`, `revert` is `"revert"`, anything else is no
operation, and a missing or non-directory parent is absence. Under the `reftable` ref format git keeps `CHERRY_PICK_HEAD`
and `REVERT_HEAD` in the ref table, not as files (probed with `git init
--ref-format=reftable`: a conflicted pick or revert leaves no file, while
`MERGE_HEAD`, a special ref like `FETCH_HEAD`, stays one), so the stat alone
read both as absent. The state-path read now ends with `--show-ref-format`
(`GitCommand.statePaths`; a git before 2.45 echoes the unknown flag, which
means `files`), and outside `files` the two pseudoref rows come from one
`for-each-ref --include-root-refs --format=%(refname) CHERRY_PICK_HEAD
REVERT_HEAD` (`GitCommand.rootRefs`, exact names, per worktree), spawned only
when the walk reaches them: one process for `files`, two at most for
`reftable` (pinned with `GitFixture.recordSpawns`). `--include-root-refs` is
git 2.46, so a 2.45 reftable repository fails typed; the reftable rows skip
when the installed git cannot init one or list root refs.
`operationInProgress(cwd)` answers the same question alone as
`Option<WorkTreeOperation>`, with no `git status`: it refreshes no index and
enters no submodule, so it runs no fsmonitor, hook or nested repository's
program, which is why okfit wanted it. Both read through the one private
`operationOf`, so they cannot disagree. `mergeFastForward` checks the same state first and fails
`OperationInProgressError { cwd, operation }` without running the merge: a
rebase stopped at an `edit` or `break` step is detached and clean, and git's
own `merge --ff-only` moves its `HEAD` (okfit hit it; the integration control
shows git doing it). A class of its own rather than a third
`FastForwardRefusedError.histories`, because the recovery differs (finish or
abort the operation, not fetch or give up on a diverged branch) and a handler
written for diverged histories would swallow it. Pinned in
`__test__/integration/GitWriteSafety.int.test.ts`: a submodule stopped in
`rebase -i` at a `break` (detached, clean) reads `operation: "rebase"`, and the
fast-forward refuses with `HEAD` unmoved, with a control at the pin;
`__test__/integration/GitOperationInProgress.int.test.ts` pins a linked
worktree, a repository that is itself a submodule, both sequencer-only states
(git's prose as the control) and agreement with `workTreeState`.

**Descending into submodules.** `workTreeState`, `unstagedChanges` and `add`
run the programs of a submodule or nested repository the index records as a
gitlink: git runs itself there to read the working tree, under that
repository's own config, so its `core.fsmonitor`, clean filters and
`post-index-change` hook run (probed; an untracked nested repository is never
entered). `workTreeState(cwd, { ignoreSubmodules })` and `unstagedChanges(cwd,
{ relative, ignoreSubmodules })` take a `GitIgnoreSubmodules` (`"none"`,
`"untracked"`, `"dirty"`, `"all"`) passed as `--ignore-submodules=<when>`;
`"dirty"` and `"all"` start nothing inside, `"none"` and `"untracked"` do. The
flag beats the untrusted read set's `-c diff.ignoreSubmodules=dirty`, so under
the mode the member raises `"none"` and `"untracked"` to `"dirty"`
(`ignoreSubmodulesFor`, reading `CurrentRunOptions`). `add` takes no option:
under the mode its fixed pins reach the nested git (no fsmonitor, no hook) but
the nested repository's own filter runs. Pinned in
`__test__/integration/GitSubmoduleDescent.int.test.ts` with a marker for each
of the three programs and a raw-git control showing the flag reopening the
descent under the mode's pins.

**Populated submodule paths.** `submoduleUpdate({ init: true })` over a path
git reports uninitialised where a repository already sits registers it and
runs `checkout` inside that repository, under its config and hooks (a
`post-checkout` there ran; probed); `submoduleAdd` over an existing repository
prints "Adding existing repo", clones nothing and stages a gitlink at its
`HEAD`, which can be unpublished. Both say so in their TSDoc; okfit refuses
the state before calling either.

**What a checkout follows.** `followState(cwd, { branch?, offline? })`
answers `Option<FollowState>`, matching okfit's
mount plumbing: the followed branch is `branch`, else `defaultBranch`
(`origin/HEAD`), else the checked-out branch, else (online) `remoteHead(cwd,
"origin")` with `refs/heads/` stripped, the only rung a detached submodule
with no `origin/HEAD` can reach; `offline: true` skips that network rung, as
okfit's offline state read does. The counts are `aheadBehind(HEAD,
refs/remotes/origin/<following>)` (the full refname, so a local branch named
`origin/main` cannot shadow it). Nothing nameable is `Option.none()`: an
ordinary state (no origin, a remote with no `HEAD`, an offline read of a
detached checkout), per the lookups-return-option convention. `FollowState`
is a union on a `fetched` tag: `FollowStateFetched { fetched: true,
following, ahead, behind }` when `refs/remotes/origin/<following>` exists,
and `FollowStateUnfetched { fetched: false, following }` when it does not (a
branch never fetched). The unfetched case is a state, not an error, and it
carries no counts, because counts that cannot be given must not read as "up
to date". Only the `UnknownRefError` path of `aheadBehind` is caught, and only
when `refExists` confirms the tracking ref is absent: an unborn `HEAD` beside
an existing tracking ref stays `UnknownRefError`. Pinned in
`GitWriteSafety.int.test.ts` on a detached submodule at its pin, and in
`GitCheckoutState.test.ts` (unfetched, then fetched once the ref exists, and
the unborn-`HEAD` control).

`mergeFastForward(cwd, ref)` is Mutating: `merge --ff-only --no-edit <ref>
--`, no fetch, rides the `"ffOnly"` classify kind: the dirty-worktree row
(`DirtyWorktreeError`), then `Not possible to fast-forward` and `refusing to
merge unrelated histories` as `FastForwardRefusedError` with `histories:
"diverged"` / `"unrelated"`, and `not something we can merge` as
`UnknownRefError`. The rows are kind-gated (a `pull` fed the same stderr
stays a `GitCommandError`, pinned). The unrelated case is the shallow one:
a clone fetched again with `--depth` has its boundary rewritten and cannot
fast-forward, while the same fetch without a depth can (both pinned).

**Access refusals are a field, not an error class.** `GitCommandError.access`
is `"authentication"`, `"not-found"` or `"unreachable"` when git's stderr
says a remote refused, read by rows in `classify` that only `clone`,
`fetch`, `fetchAny` (through `fetch`), `fetchRefspecs`, `fetchUnshallow`,
`lsRemote`, `submoduleAdd` and `submoduleUpdate` turn on, after every
shared row (so `NotARepositoryError` and `UnknownRefError` still win).
`push`, `pull`, `lfsFetch`, `remoteHead` and the deepen rounds leave it
off. A field keeps every existing `catchTag("GitCommandError")` seeing
what it saw; a new tag on these members would have moved those failures
out from under it. The rows, in order, each citing the git or ssh source
that prints it: authentication (`terminal prompts disabled`,
`Authentication failed for`, `Permission denied (`, and an http 403's
`The requested URL returned error: 403`, access denied read like a 401; the
status code is load-bearing, a 500 reads the same with another number and
carries no `access`), unreachable (curl's
`Could not resolve host`/`proxy`, `Failed to connect to`, `Connection
timed out`; OpenSSH's `Could not resolve hostname` and
`connect to host` strerrors; git://'s `unable to connect to`/`look up`),
not-found (`does not appear to be a git repository`, `Repository not
found`, `repository '…' not found` / `does not exist`). Four are
reproduced offline in the integration suite (a missing file:// path, a
closed loopback port over http and over ssh, a loopback 401 under the
prompt pin, a loopback 403, with a loopback 500 as the control); the GitHub and DNS rows are mock-spawner tests only. A
timeout and a spawn failure carry no `access`, and an unknown remote name
reads as `"not-found"` because git prints the same text. A TLS failure
(`SSL certificate problem`, `SSL_connect`, gnutls's `server certificate
verification failed`, `schannel:`) carries no `access` either, deliberately:
the host answered, and a broken certificate or an intercepting proxy is a
configuration fault the caller must see, where a consumer reading
`"unreachable"` as "unavailable, carry on" would hide it (pinned per phrase
in the mock-spawner suite).

The rows read **every line of stderr on its own**, not the stream as a whole
nor its last line: git prints its generic trailers last (`Could not read from
remote repository` after an ssh failure, `fatal: clone of '<url>' into
submodule path '<path>' failed` after a submodule clone), which no row matches.
When lines read differently, the most specific cause wins: authentication,
then unreachable, then not-found.

**`GitCommandError.refusal`** is a getter, not a field: git's own refusal
line, read from the stored (already masked) `stderr` at read time, so it adds
nothing to the encoded error. With `access` set it is the line that drove that
reading: the first `fatal:`, `error:` or `ssh:` line that reads as it, else the
first line of any shape that does (OpenSSH's unprefixed `git@host: Permission
denied (publickey).`, GitHub's `ERROR: Repository not found.`, a `remote:`
line), so it always names the access cause. Otherwise it is the last line that
begins `fatal:`, `error:` or `ssh:`, prefix kept, passing over the trailers
when an earlier line qualifies: the two transport trailers (`fatal: Could not
read from remote repository.`, `fatal: the remote end hung up unexpectedly`)
and the submodule clone's `fatal: clone of '<url>' into submodule path
'<path>' failed`; a trailer alone is still the answer, and under this rule a
`remote:` line is never picked. It is `undefined` when no line qualifies (a
timeout, a spawn failure, a pre-spawn refusal).

**`GitCommandError.display`** is the line that is safe to show (#1557):
a getter answering the optional `displayDetail` field, else a sentence
built from the structured fields alone (`kind`, the subcommand word of
`args`, `exitCode`, `access`, `reason`). It never holds `stderr`,
`detail`, `cwd`, a path or an argument past the subcommand, where
`message` names the working directory and the redacted argv and `detail`
can quote git's answer. Every construction site in `Git.ts` sets
`displayDetail` (the pre-spawn refusals and `unparseableOutput` with a
sentence of their own, `classify` from `displayOf`), so the getter's
fallback is for an error built elsewhere or decoded from an older
encoding. An untrusted-mode refusal's `message` carries no repository
path: it is the `display` sentence alone when `reason` is set, and a
moved work tree is named in the optional `workTree` field, beside `cwd`,
for a caller that wants it. Of the sibling errors only
`SigningFailedError` held the signing program's stderr, so it alone has a
`display` getter, a fixed sentence; the others carry structured fields
(`ref`, `path`, `paths`, `operation`) and no stderr-derived text of their
own making.

### The parsed models

`Git.ts` defines its parsed results as `Schema.Class` models, one per
list parser. Three carry rules a refactor would silently break.
`NameStatusEntry` (`diff --name-status -z`) and `StatusEntry` (`status
--porcelain -z`) order their rename token **opposite** each other — git
emits old-path-then-new-path for the former and new-path-then-old-path
for the latter — so `parseNameStatus` and `parseStatus` must never be
conflated into one implementation. `CommitInfo.message` is the raw `%B`,
deliberately untrimmed including git's trailing format newline, because
this package does not decide what "the message" means for a consumer that
cares about trailing whitespace. `StashEntry`'s array position is the
current stash index. `LsRemoteEntry` carries the near-miss suggestion
policy (`shortName`, `nearMatches`) on the entry value, not in the
service. `ConfigListEntry` splits `--list -z` output on the first newline
so multi-line values survive, and a valueless boolean-shorthand key
surfaces as `""`.

`Git.status` always passes an explicit `--untracked-files=<mode>`
(`GitUntrackedFilesMode`), defaulting to `"all"`, so the listing names one
`??` entry per untracked file and a caller's `status.showUntrackedFiles`
config cannot hide or reshape the untracked axis. Other config, such as
`status.renames`, still applies. A `??` path ending in `/` is a directory,
never a file: under `"normal"` it is a collapsed directory of untracked
files, and under `"all"` only an untracked nested repository still appears
that way (`vendor/inner/`). The default is `"all"` rather than git's
`"normal"` because every consumer that turns entries into file changes
needs files, and silk-release-action's release commit failed reading a
collapsed `.changeset/pre/` entry.

### `GitRemote` — remote-address parsing

`GitRemote.ts` is a pure module inside the boundary package, with one
exception: no spawn, no `Git` service, no regex, no recursion, total and
linear, except `GitRemote.sameLocal`, which resolves paths through
`FileSystem | Path` in its own `R` (below).
`GitRemote.parse(raw)` returns `Option<GitRemoteForm>`, `none` only for a
blank string, splitting an address into **verbatim** parts: nothing is
lowercased, no `.git` is stripped, no trailing slash trimmed, nothing
percent-decoded, no shorthand expanded. Four forms, classified in git's own
order (probed against git 2.56 with a recording `GIT_SSH_COMMAND` and a stub
remote helper):

1. **`GitRemoteTransport`** — `<transport>::<address>`, a run of scheme
   characters then `::` (transport.c `transport_get`); the address is parsed
   once more as one of the other three forms, never as a second transport.
2. **`GitRemoteUrl`** — any `://` makes a URL (connect.c
   `parse_connect_url`), with `scheme` (unvalidated), `user`, `host`
   (brackets and case kept, empty for `file:///`), `port` and `path`
   (everything from the first `/`, `?` or `#`).
3. **`GitRemotePath`** — no `:`, or a `/` before the first `:`
   (`url_is_local_not_ssh`, a plain `strchr` with no bracket skipping).
4. **`GitRemoteScp`** — otherwise `[<user>@]<host>:<path>`, the host ending
   at the first `:` after git's bracket rule, `user` split at the last `@`.
   The rule is git's POSIX one, applied on every platform, so a Windows
   drive path `C:/repo` is scp with host `C`, and `github:o/n` is scp with
   host `github`.

**The credential contract** is exact: a URL's password is **never
retained**, in any form, a transport's address included. Credentials in
other positions are retained, because the parts are verbatim: a token used
as the URL user, a token in a query string, and anything git itself reads as
an scp path (git reads `u:s3cret@host:repo` as host `u`, path
`s3cret@host:repo`). `GitRemote.format(remote)` renders it back, so for any
input whose URL userinfo has no password, `format(parse(raw))` is `raw`.
The URL userinfo ends at the **last** `@` after `://`, which is stricter
than git's credential parser (it splits at the first `@` inside the first
`/?#`-bounded span), so an unencoded password holding `@`, `/`, `?` or `#`
is consumed whole instead of leaking part of itself into the host or path.
The accepted cost: an `@` in a URL path is read as the end of userinfo and
the host is lost (`https://h/pkg@1.0/r.git` parses as user `h/pkg`, host
`1.0`).

**`GitRemote.redact(remote)`** is for logging. It masks with `<redacted>`
a URL's or scp form's `user`; a URL's query (from `?` to the end, fragment
included); a URL scheme outside RFC 3986's grammar; in an scp or path form,
whatever could be userinfo before the last `@`, wherever the parse put it,
by string-level masking of the formatted text, which is then re-parsed — so
**a redacted form can come back as a different form**; a transport's URL
scheme unless well-known; and a transport's non-URL address the same
way. Valid schemes, hosts and ports are kept, so the redacted form still
says where the remote is. Log a parsed remote only through `redact`; the
argv redaction rides the same function (see [the redaction
policy](../conventions/git-redaction-policy.md)).
**`GitRemote.redactText(text)`** masks credentials in free text that holds
remote addresses (a log line, an error message, git's stderr). It splits on
whitespace and quotes, keeps the delimiters, renders a token that parses as a
URL (bare or behind `<transport>::`) carrying userinfo or a query back through
`redact`, and runs every other token through the form-independent userinfo
backstop, the same tokenizer and backstop that scrub every
`GitCommandError`'s stderr (`mapTextTokens` in `internal/redact.ts`). Text
with no `@` and no `?` is returned as is. A password holding a space or a
quote splits across tokens and only its first part is masked; text glued to a
URL's front is over-masked, never leaked.
**`GitRemote.localPath(remote)`** is the filesystem path a local remote
names, as git reads it: a path form's path verbatim, or a lowercase `file://`
URL's path percent-decoded (git's url_decode; the host is ignored), `none` for
every other form and for a `file://` with no path. It touches nothing.
**`GitRemote.resolveLocalPath(remote, { base, home? })`** is the directory a
local remote names, made absolute as git opens it (okfit's hand-rolled
`mountUrl` resolution): `localPath`, then `~` or `~/...` expanded against
`home` (git expands it through `HOME`; probed, `git ls-remote '~/repo'`), a
relative path joined under `base` textually with every `..` kept, an absolute
one kept. `none` for a remote that is not local, for `~user/...` (git reads the
user database) and for `~` with no `home`. Pure; `GitRemoteResolveOptions` is
its options type.
**`GitRemote.sameLocal(self, that, { base?, home? })`** answers whether two local
remotes name one directory: both need a `localPath`, each is made absolute
by `resolveLocalPath` against `base` (default the process working directory)
and `home` (a `~` path with no `home` answers `false`, never `base/~/...`), not with
`path.join`, so `link/..` reaches `FileSystem.realPath` and resolves
physically, then compared by real path. A missing path falls back to its
nearest existing ancestor's real path with the rest joined lexically, so a
remote not created yet still compares. A non-local remote answers `false`
without touching the filesystem; it compares directories, not repositories
(`/srv/r` and `/srv/r.git` differ), and case exactly. It fails with the
`PlatformError` of a resolution that fails for any reason but `NotFound`.
`GitRemote.equals` answers `false` for every local remote, and points at
`sameLocal`; `GitRemoteLocalOptions` is its options type.
**`GitRemote.sameRepository(self, that, options?)`** (dual) is the text
counterpart of `equals`: both sides have a `parseIdentity` under the same
`GitRemoteParseIdentityOptions` and the keys are equal, so `o/n` with
`defaultHost: "github.com"` matches `git@github.com:o/n`. It serves rules such
as "origin must be the configured repository", where the configured value is
text and may be shorthand. A local remote has no identity and matches nothing,
itself included; that question is `sameLocal`'s.
**`GitRemote.credentials(text)`** answers a `GitRemoteCredentials { user?,
userIsSecret, hasPassword, query?, fragment?, strayUserinfo, hasCredential }`
read from the text before any of it is dropped, since a parsed form has
already lost the password. `userIsSecret` is false only on the ssh family
(`ssh`, `git+ssh`, `ssh+git`, and the scp form), where the user is a login
name; every other scheme writes a token as the user. `hasPassword` is a `:` in
a URL's userinfo, however short. `query` and `fragment` are a URL form's
(git reads `?` and `#` literally in scp and path forms). `strayUserinfo` is
userinfo-shaped text git does not read as userinfo but `redact` masks anyway
(`u:s3cret@host:repo`, `https:/u:tok@h/r`, text before a late `://`).
`hasCredential` is any of them, and is the check a tool runs before committing
a remote to a file: comparing `format(parse(text))` with the text catches a
password only. Pure and total; a transport form answers for its address.
**`GitRemote.repositoryPath(remote)`** strips a URL's leading `/`, one
trailing `/` and one trailing `.git` (`o/n` for both
`https://github.com/o/n.git/` and `git@host:o/n.git`); it is a display and
matching convenience, not a canonical key, since case is untouched and the
host is not included.

**`GitRemote.identity(remote)`** is the canonical key (#1469): an
`Option<GitRemoteIdentity>`, a branded `<host>/<path>` string, so the HTTPS,
ssh-URL, scp and transport forms of one repository give one value usable as a
`Map` key or with `===`. The host is always lowercased; the path is lowercased
only on github.com, gitlab.com and bitbucket.org (the owner's ruling: other
hosts may be case-sensitive), where `www.` is dropped too. Port and userinfo
are dropped, so a token never reaches the key and ssh on 2222 matches HTTPS on
443. Leading `/`s and repeated trailing `/` and `.git` are stripped, which makes
the key a fixed point (`identity(parse("https://" + key))` is the key). A path
remote, `file://`, an unknown scheme, a query, fragment, `@`, whitespace or a
`.`/`..`/empty segment gives `none`. Accepted cost: `host:/srv/r` and
`host:srv/r` share a key. **`GitRemote.equals`** (dual) is `===` on two
identities, and a remote with no identity equals nothing, itself included, so
it is deliberately not an equivalence; compare local repositories with
`Git.treeIdentity`.

`GitRemoteIdentityOptions` takes three fields, shared by `identity` and
`parseIdentity`, and with none set `identity` answers exactly as it always has.
`foldCase: "always"` lowercases the path on every host; the default
`"known-hosts"` is the rule above. `minSegments` gives `none` for a canonical
path with fewer segments (okfit passes 2, so `host/a` has no identity); a value
that is not a non-negative integer throws a `RangeError` as bad wiring.
`strict: true` refuses instead of normalising: an empty segment (`//`
anywhere, more than one trailing `/`), a trailing `/` on shorthand text
(`owner/name/`), a name that is only `.git`, and a name ending in more than
one `.git`; one trailing `.git` is still stripped, ONE trailing `/` on a URL
or scp form (`https://github.com/a/b/`, `git@github.com:a/b/`, which git
accepts and a browser copy carries; okfit round 2) and on scheme-less
`host/path` text (`example.com/a/b/`, `[::1]/a/b/`, the key's own spelling
plus that slash; okfit round 4) is stripped before it, and the `/` between host and path is a
separator, not an empty segment, so `host:/srv/r` stays clean.
Without `strict`, stripping every trailing `.git` is deliberate: it keeps a key
a fixed point (a key `h/b.git` fed back would strip again).

**`GitRemote.parseIdentity(text, { defaultHost?, ...identity options })`** is the
text entry for config values that are not git remotes (#1480): a URL, scp or
transport form gives exactly `identity`'s answer; `[host]/path` and a
scheme-less `host/path` whose first segment holds a `.`, `:` or bracket read as
host plus path, so a key fed back in gives the same key; anything else is
shorthand on `defaultHost`, and `none` without one. Shorthand means exactly
`owner/name`: two segments once stripped, so `a`, `a/b/c` and `localhost/o/n`
give `none` (the owner's ruling, with no option to widen it). A host with an
empty dot label (`.`, `a..b`, `x.com.`) gives `none` from every form, URL
included, so every key round-trips; a scheme-less one never falls back to
shorthand. Accepted limit: a dotless host written without a scheme and with one
path segment (`localhost/o`) still reads as shorthand, so such keys do not
round-trip through text. Under okfit's options (`defaultHost: "github.com"`,
`foldCase: "always"`, `minSegments: 2`, `strict: true`) every row of its round-1
probe table gives `none`, pinned in `GitRemote.test.ts`.

**`parse` does not trim, and that is the contract, not an oversight.** A
consumer asked for trimming (#1137): a padded `" https://h/o/n.git "` gives
`repositoryPath` `"o/n.git "`. git keeps the whitespace too (probed against
git 2.56: `git clone " https://h/o/n"` fails with `protocol ' https' is not
supported`, and a trailing space is part of a path), so trimming would report
a remote git cannot reach, or a different repository, as valid. The TSDoc now
says so plainly: trim first unless the value came through git, whose own
readers (`Git.remoteUrl`, `configGet`, `GitConfig`, `Gitmodules`) already hand
over trimmed values.

### `GitFile` — the gitfile pointer, parsed without git

`GitFile.ts` is a second pure module beside `GitRemote`.
`GitFile.parseResult(text)` returns `Result<GitFile, GitFileParseError>` and
`GitFile.parse` is its spanned `Effect` form. It reads the `.git` file a
linked worktree or a submodule has in place of a directory, by git's own rules
(`setup.c` `read_gitfile_gently`, probed against git 2.56): the text must
begin with exactly `gitdir:` and one space, every trailing `\n` and `\r` is removed and
nothing else (spaces belong to the path), and a NUL ends the path because git
reads it as a C string. `GitFileParseError.code` is `"InvalidFormat"` or
`"NoPath"`, git's two refusals. `gitdir` is the pointer as written, relative or
absolute; resolving it against the file's directory and any confinement check
stay with the caller. It exists for code that must not spawn git (a lockdown
check in `@savvy-web/silk-effects` hand-rolled it twice), which is why
`commonDir` and `treeIdentity` do not serve.

### `GitRef` — ref names, validated without git

`GitRef.ts` is a third pure module beside `GitRemote` and `GitFile`: no spawn,
no service, no regex. It answers whether a name is one git accepts, and if not
which rule it breaks, as a closed `GitRefProblem` literal union (`empty`,
`whitespace-or-control`, `double-dot`, `forbidden-char`, `at-brace`,
`empty-component`, `component-leading-dot`, `component-lock-suffix`,
`trailing-dot`, `leading-dash`, `head`, `lone-at`, `one-level`). Three forms
share one rule table, git's refs.c: `branchNameProblem`/`isBranchName` (the
answer of `git check-ref-format --branch`, refs.c `check_branch_ref`),
`tagNameProblem`/`isTagName` (refs.c `check_tag_ref`, behind `git tag`), and
`refNameProblem`/`isRefName` with `{ allowOneLevel }` (`git check-ref-format
[--allow-onelevel]`, refs.c `check_or_sanitize_refname`); the per-component
rules are `check_refname_component` over the `refname_disposition` table.
Each reports the FIRST problem in git's scan order. `GitRef.BranchName` and
`GitRef.TagName` are checked `Schema.String`s, not brands, for a config field,
and `GitRef.describe` turns a problem into a message clause.
`GitRef.branchNameCheck` and `tagNameCheck` are the same rules as reusable
`SchemaAST.Filter<string>`s, to `.check()` onto a consumer's own annotated
string. Both forms keep a consumer's `title`/`description`/`examples` in
`Schema.toJsonSchemaDocument` output (okfit round 2): `.annotate` on a checked
schema writes to its last check (SchemaAST `annotate`), and core's JSON Schema
compiler drops a `Filter` with no `toJsonSchema` callback together with its
annotations (`compileCheck` in `internal/schema/toJsonSchemaDocument.ts`), so
the filter declares core's documented "constraint omitted" fragment `[{}, true]`
and carries no title of its own. Two edges are
git's, not choices: only the LAST component may not end in `.` (`a./b` is
valid), and non-ASCII whitespace is accepted because git judges bytes. It does
not interpret a shorthand: inside a repository `--branch @{-1}` expands to the
previous branch first, so `GitRef` answers git's no-repository question. It
exists for okfit's `@okfit/core`, which validates a configured `branch` with no
Node built-ins. `__test__/integration/GitRef.parity.test.ts` holds all three
validity answers to the installed `git check-ref-format`, run outside any
repository, over a refusal-dense and a nearly-valid generator; the second is
the one that catches a dropped edge rule.

## Rendering status back to text

`StatusEntry.toLine()` and `StatusEntry.format(entries)` take the whole
round trip from `git status --porcelain -z` back to line-oriented text
through this package instead of through each consumer's ad-hoc string
building. The rename convention is decided once, here: the default
renders a rename/copy entry's new path only, a recorded divergence from
git's own non-`-z` `orig -> new` rendering, available opt-in via
`StatusRenderOptions`. Paths are emitted raw, never C-quoted, since the
rendering targets whitespace-insensitive text consumers.

## Errors: classification happens once

See [classification happens once](../decisions/git-classification-happens-once.md).

## The pure git-config core

A pure git-config parser/serializer lives inside this package, not as an
INI codec in `config-file` or as shell-out-only access — git-config is
not INI. `GitConfig` is text-first and lossless: the document holds its
source text plus a structural index, `stringify` returns byte-for-byte
identity on unmodified documents, and every edit compiles to a minimal
text splice and re-parses, so comments, ordering and whitespace outside
the edited span survive. The semantics are git-config's, not generic INI:
case-insensitive section and key names, case-sensitive quoted
subsections, the deprecated `[a.b]` dotted form (whose subsection compares
case-insensitively), multi-valued keys, the bare-`key` boolean shorthand,
quoting, escapes and continuations, and `include`/`includeIf` surfaced by
`includes()` but never resolved. Malformed input fails typed
(`GitConfigParseError`), while a hand-built `GitConfig.make` over
unparseable text dies as a defect — bad wiring, not bad input. `Gitmodules` is the typed view on top: a
`GitmodulesEntry` per submodule section, with entry-level mutations
(`setUrl`/`setPath`/`setBranch`/`setShallow`/`add`/`remove`/`rename`)
compiling into `GitConfig`'s surgical editor so git's own formatting
survives. Its `update` field stays a raw string deliberately, since git
accepts `!command` values there. **`Gitmodules.resolveUrl(base, url)`** resolves a
relative submodule URL as `git submodule init` does before writing
`submodule.<name>.url`: a port of git's `relative_url` (remote.c, read at
v2.56.0) with no `up_path`, so only `./`/`../` URLs change, one trailing `/`
goes from the base and from the result when `url` ends in one, and the base's
form is kept (`host:r` + `../s` is `host:s`). Where git dies or writes a URL
the `..` steps do not mean, it is `Option.none()` (okfit's "unresolvable"): a
chop into a URL's `scheme://authority` (git writes `https://s`), past a rooted
or scp path's root, past a relative base's leading `..`/`.`, or across an empty
segment; and a URL starting `.\` or `..\`, which `submodule init` counts relative
while `relative_url` consumes only `/` on POSIX, so git writes `<base>/..\x`
(probed). The base is git's: the raw `remote.<default>.url` (last value, no
`insteadOf`; an empty value before it changes nothing, an empty last value
makes git abort with `BUG: invalid empty remote_url`), the default remote being the branch's `branch.<name>.remote`, else
the only remote, else `origin`; with none, the work tree. **`Git.submoduleUrlBase(cwd)`** answers that base so a caller
does not rebuild it (okfit did it in three calls and missed the only-remote rule): one
`config --list -z` and one `symbolic-ref --quiet HEAD` run concurrently, then the
pure `submoduleBaseFrom` picks the remote (`branch.<name>.remote`'s last value,
an unborn branch included and a detached `HEAD` excluded; else the only remote,
any `remote.<name>.*` key making one; else `origin`, case-sensitive) and returns
its last raw `url`; a `rev-parse --show-toplevel` runs only when there is none,
since git then uses the work tree root from any subdirectory. It returns `""`
for an empty last value (where git aborts), which `resolveUrl` answers none for.
It is a member, not a `SubmoduleState` field, because the base is one per
repository and a field would repeat the reads per submodule. Pinned against
real `git submodule init` (one remote, branch remote with its last value,
origin, detached, unborn, no remote from a subdirectory, fetch-only remote,
`Origin`, the last raw value past an empty reset with an `insteadOf` in force). Pinned against real
`git submodule init` over a table of URL, scp and local pairs, the
unresolvable rows with what git wrote instead, and the base selection, in
`__test__/integration/GitmodulesResolveUrl.int.test.ts`.

## The redaction policy

See [the git redaction policy](../conventions/git-redaction-policy.md).

## Module layout

Seventeen source modules, per the module-per-concept standard: `GitCommand.ts`
(pure invocation constructors, both tiers), `Git.ts` (the service, its
live layer and test double, the error taxonomy, `classify`/`runClassified`
and the parsed-result models, `TreeIdentity` and `UpstreamBranch`
included), `GitRemote.ts` (the pure remote-address parser, a pure module
inside the boundary package), `GitFile.ts` (the pure gitfile parser,
likewise), `GitRef.ts` (the pure ref-name validator, likewise),
`GitPatch.ts` (the pure patch-header reader, likewise), `CommitMessage.ts`
and `CommitRules.ts` (the commit-message parse and rule runner behind the
`./commit` entry, `commit.ts`), `conflict-marker.ts`
(the conflict-marker scan as plain functions, the dependency-free
`./conflict-marker` entry), `ConflictMarker.ts` (the schema class over that
scan), `GitConfig.ts` (the lossless document
model and surgical editor), `Gitmodules.ts` (the typed `.gitmodules`
view), `internal/redact.ts` (the form-independent credential backstop and
the exact-secret maskers), `internal/redactRemote.ts` (the one
string-to-string remote redaction entry point, apart from `redact.ts`
because `GitRemote` imports that module and folding it in would be a
cycle), `internal/run.ts` (the collected-run and `available` helpers over
`ChildProcessSpawner`, not exported — `available` has no production
consumer and is kept deliberately with its tests), `internal/repositoryEnv.ts`
(git's `--local-env-vars` list, the variables `ignoreRepositoryEnv` removes)
and `internal/config.ts`
(the git-config engine: raw scanner records and splice/serialize
primitives behind the cycle firewall; it never imports the public
classes, and it recurses nowhere, so no depth cap is needed).

## Observability

Named spans on each `Git` method, annotated with stable identifiers under
`effected.git.*` keys from the `Attr` registry in `src/internal/telemetry.ts`
(`effected.git.ref`, a repository-relative `effected.git.path`), never file
contents and never a filesystem location: the working directory, a clone
target, a worktree path and a `file` config path are not recorded (#1612). A config key
or section is recorded with any embedded credential masked. The only log is
the Debug transcript above, which states each stream's size and never its
text, and every span's exit is veiled: a withheld success value and an
output-free stand-in error (`Git.standIn`). Every spawn that exits or is cancelled counts in
`effected.git.spawn.count` (tagged `exit_class`) and
`effected.git.spawn.duration`, from `src/internal/metrics.ts`; a spawn that
produces no process (git missing from `PATH`, the availability probe
included) counts as `spawn_failed` and records no duration. The
[observability standards](../conventions/observability-standards.md) give
the rules. The stable-identifiers-only rule is half of [the redaction
policy](../conventions/git-redaction-policy.md).

## Testing

`@effect/vitest`, `it.effect`, `assert.*` — never `expect`; tests in
`__test__/`. Unit tests over a mocked `ChildProcessSpawner` pin the
classification boundary — the full matrix across every `ClassifyKind`,
the absence-family degrades, the option-injection and natural-number
guards rejecting pre-spawn, the parsers with their opposed rename token
orders, and redaction surviving through `classify`. Unit tests over
`GitCommand` constructors assert exact argv and env plus the redaction
mask, with no spawning. `GitConfig`'s conformance corpus is count-guarded
and asserts both lookups and byte-for-byte round-trip. Integration tests
drive fixture repositories through `@effect/platform-node`'s real
`ChildProcessSpawner` layer, using the shared-fixture `beforeAll`/`afterAll`
lifecycle [testing standards](../conventions/testing-standards.md)
sanction for expensive real-world fixtures. Every integration test is
independent of its siblings' run order, and the surface suite is checked
under `vitest --sequence.shuffle`: a shared fixture is read-only to the
tests that share it, a write a test must make to one is scoped or lands
outside the working tree, and the mutating tier builds a fresh
superproject per test from one read-only library repository rather than
walking a staircase of stages over a shared one. Two traps in those
suites are recorded: [`protocol.file.allow` does not reach a submodule
clone](../gotchas/git-protocol-file-allow-does-not-reach-submodule-clone.md),
and [`--follow` drops merge
commits](../gotchas/git-log-follow-drops-merge-commits.md), which is why
`log` has its own history fixture. A new typed error ships with a control: a test asserts
the error fires on its own members, and a control asserts another member
fed the same stderr still fails as the generic `GitCommandError`, so kind
gating is a guarantee rather than an intention. The dual-stream
backpressure integration test is the only thing that exercises
`runCollected`'s `{ concurrency: "unbounded" }` collection and must not
be deleted — a mock spawner over in-memory streams cannot deadlock the
way a real OS pipe can.

Consumers get the local-remote fixture from `@effected/git/testing`
(`src/testing.ts`, `src/testing/GitFixture.ts`), a separate entry point so
no runtime import graph loads it. `GitFixture.env` is the isolated git
environment as plain variables: global and system config ignored, a fixed
identity and date (so equal seeds give equal SHAs), prompts off, `LC_ALL=C`,
proxies cleared, an ssh with `-F /dev/null` in batch mode, and
`protocol.file.allow=always` with the other fixture config carried as
`GIT_CONFIG_COUNT` entries, the route that reaches a submodule add's
internal clone where a superproject's own config does not (the gotcha
above), and `GIT_ALLOW_PROTOCOL=file`, which git reads before any
`protocol.<name>.allow`: a remote a test derives by mistake (a bare
`owner/name` the code under test expands to `https://github.com/...`) fails
`transport 'https' not allowed` instead of reaching a real host.
`GitFixture.runOptionsWith({ allowProtocol })` (`GitFixtureOptions`) widens it
for the one suite that speaks to a loopback server: a list of transports
(`["file", "http"]`), or `"any"`, which sets none and unsets an inherited one,
so git's own `protocol.<name>.allow` rules apply; an empty entry or one holding
`:` or whitespace throws a `RangeError`, a wiring mistake. `GitFixture.layer` is `Git.layerRunOptions` over that environment,
the way a test hands it to `Git.layer`. `GitFixture.layerIsolated` adds a scratch `HOME` and `XDG_CONFIG_HOME`
(a scoped temporary directory, so it needs `FileSystem`), for a test of code that runs the real `Git` service and must
not read the machine's config or excludes file (#1617); it applies the whole fixture environment, the `file`-only
transport included. Never merge it with another run-options layer: `Layer.mergeAll(GitFixture.layerIsolated, Git.layerRunOptions(...))` builds both from the same ambient options and provides two values for one key, so one silently replaces the other (see [the gotcha](../gotchas/merged-run-options-layers.md)). `GitFixture.layerIsolatedWith(options)` is the spelling for an isolated layer that also carries run options of the test's own (`GitFixtureIsolatedOptions`: `env`, `config`, `timeout`, `forceKillAfter`, `unset`, `untrusted`, plus the fixture's `allowProtocol` and `globalConfig`); a key the fixture sets itself (`HOME`, `GIT_CONFIG_GLOBAL`, `GIT_ALLOW_PROTOCOL` and the rest of `GitFixture.env`) keeps the fixture's value over an `env` entry of the same name, so extra variables cannot undo the isolation. Each call builds its own scratch home, so bind it once per suite. `GitFixture.outsideRepository` is a scoped effect answering `{ root, cwd, runOptions }`: an empty directory outside any repository, with run options (the fixture's, `HOME` and `XDG_CONFIG_HOME` at `root`) that set `GIT_CEILING_DIRECTORIES` to the physical `root`, so a not-a-repository test holds wherever the machine's temporary directory lives. The run options are a value for `Git.withRunOptions`, not a layer, because the directory exists only inside the scope that made it. `GitFixture.envOver(base, { strict? })` is a whole environment for a git process the test starts
itself: `base` (usually `process.env`, `undefined` values dropped) with the host variables the fixture's own spawns
remove taken out (a hook's `GIT_DIR`, `GIT_INDEX_FILE`, `GIT_PREFIX` and the rest, and the ssh, transport, editor,
pager, template and exec-path variables), then `GitFixture.env` over it, so a setup git run inside a commit hook is not
redirected; `strict: true` also drops every inherited `GIT_*` and proxy variable. `GitFixture.env` alone removes
nothing. `GitFixture.recorder().layerTest(overrides)` is `Git.layerTest` with every
call recorded, so a counting double needs no hand-written recorder and no cast. `GitFixture.makeRemote(dir, files,
{ name })` seeds `<dir>/<name>.git` over `file://` and returns its `url`,
`path`, `seedHead`, `head(branch)` and a serialized `push(files, message,
{ branch, remove })`; both of its directories are removed when the scope
closes. `push` commits on the fixture's own copy of a branch, so
once the code under test (or a second clone) has pushed to that branch it
is refused as a non-fast-forward, and a branch it has not seen is cut
from `main`. `advance(branch, files, message, { remove })` (#1561) is the
"remote moved under us" step: it fetches the branch's tip from the bare
repository, commits on top of it and answers the new SHA, failing
`git-failed` for a branch the remote lacks and `empty-commit` for no
change, in `push`'s lane. `GitFixture.gitBytes(cwd, args, options)` is
`GitFixture.git` answering stdout as the bytes git wrote, for a
byte-exact comparison that `git`'s trimmed text cannot make. With `network: true` (#1515, "opt-in, pin kept") it answers a
`NetworkRemote`, typed by `makeRemote`'s overloads. That adds `networkUrl`
(`https://example.invalid/<name>.git`) and `globalConfig`, a fixture-owned
`<dir>/<name>.gitconfig`, written by `git config --file` so git quotes the
subsection, holding only `url."<url>".insteadOf = <networkUrl>` and
`protocol.file.allow = always`. It is removed with the scope.
`GitFixture.layerWith({ globalConfig?, allowProtocol? })` is
`Git.layerRunOptions(runOptionsWith(options))`, so a suite no longer builds
that layer by hand. `GitFixture.layer` keeps `GIT_CONFIG_GLOBAL=/dev/null`.
`layerWith` alone also takes `beforeSpawn` (`GitFixtureLayerOptions`, the
spawn seam below).
Strict untrusted mode then clones `networkUrl`, and the transport is still
`file`. Without the layer the same clone fails `transport 'https' not
allowed`. The file's `protocol.file.allow` line is redundant under the
fixture's own `GIT_CONFIG_COUNT` entries. It is there for a child given only
`GIT_CONFIG_GLOBAL` under `GIT_PROTOCOL_FROM_USER=0`, such as a consumer's
spawned CLI. The integration suite proves it with a bare spawn and a
control file that lacks the line. The fixture's own spawns go through `internal/run.ts` rather than
`Git`, so a broken `Git` member cannot break the fixtures that test it, and
they remove git's repository variables from the inherited environment.
`GitFixture.runOptions` carries the same removal for `Git`'s own spawns as
run-option `unset` (git's repository variables minus the keys its `env`
sets), so a hook's `GIT_DIR` no longer reaches a `Git` member under
`GitFixture.layer`; `GitFixture.int.test.ts` pins it, with a control that
fails without the removal.

`GitFixture.recordSpawns(effect, { config })` records every git process the
effect's `Git` members spawn by setting `GIT_TRACE2_EVENT` to a temporary
file through `Git.withRunOptions` (so it composes with `GitFixture.layer`
and any inner run options, `untrusted` included), then parses the trace2
`start` events into `{ argv, child, config, cwd, command }` in start order.
`cwd` is exact for a `Git` member's own spawn: under the recorder each spawn
carries its `cwd` in a private variable (`internal/spawnTrace.ts`, turned on
only by a `Context.Reference` the recorder sets) that `GIT_TRACE2_ENV_VARS`
writes into its trace. A child's `cwd` is derived best-effort: the parent's
worktree from `def_repo` (git moves there and reports a real path, so `/var`
reads `/private/var` on macOS), else the parent's own directory, joined
textually with the `cd` of the matching `child_start`; a child started through
a shell or a non-git program is reported where that program started. `command`
is `cmd_path`'s executable where the build reports one, else `argv[0]`, never
looked up on `PATH` by the recorder: the spawn found it there (Node's
`child_process.spawn` without a shell searches the spawn env's `PATH`), but a
lookup redone afterwards could name a different binary, so `GitSpawn.command`'s
TSDoc says so and points at `ToolDiscovery` (okfit #1493; macOS Homebrew git
reports no `cmd_path`, so a member's own spawn reads `git` there). `child` is a
sid holding `/` (git's own children, which get `-c` through
`GIT_CONFIG_PARAMETERS` and show none in argv); the recorder unsets an
inherited `GIT_TRACE2_PARENT_SID` so a suite run from a hook does not mark
every spawn a child. `config` is the `def_param` events for the
`trace2.configParams` patterns passed (`GIT_TRACE2_CONFIG_PARAMS`), one per
scope a key is set in, the last in force: the only way to see the mode's
`GIT_CONFIG_COUNT` entries, which no argv shows. A run option rather than a
recording spawner layer because `Git.layer` captures its spawner at
construction, so a spawner wrapper cannot be scoped to one effect, and it
would never see git's own children. A trace line that does not decode
fails `GitFixtureError` code `"trace-unreadable"`. `GitFixtureError.message`
names the step, the directory and what went wrong, never what git printed:
a `"git-failed"` step's `stderr` and a `"trace-unreadable"` step's decode
failure (which quotes the trace line) render only through
`messageWithOutput()`, the message followed by the last 2000 characters of
that text. Any other code's `cause` is rendered without throwing (a string
`message`, else `String`, else JSON, else the object tag): `String` alone
threw "Cannot convert object to primitive value" for a Schema issue object.
The `GitFixture` and `LocalRemote` spans are veiled like `Git`'s: the
stand-in drops a `GitFixtureError`'s `stderr` and a `"trace-unreadable"`
`cause`, and falls back to `Git.standIn`, since `recordSpawns` encloses the
`Git` calls it records.

`GitFixture.recorder()` is the recording `Git` double: `wrap(git)` wraps every
function-valued member of a shape (iterating the live shape's own keys, so a
member added to `GitShape` is recorded with no edit, pinned against
`Git.makeTest`'s 99), and `layer` is `Layer<Git, never, Git>` over the `Git` it
is given. Each call appends `{ member, args }` when its effect RUNS (inside
`Effect.suspend`), never when the member is called, so an effect built and
not run leaves no trace; `calls`, `callsTo(member)`, `called(member)` and
`clear()` read it, and `called` is false is the "member X was not called"
assertion. `GitFixture.recorder({ members })` records only the named members, so a program's incidental reads (a
`remoteUrl` lookup) leave no trace to filter; an empty list, and `callsTo` or `called` on a member outside it, throw a
`RangeError` rather than answer "not called" for a member never watched. **Provide it at the outermost composition**, over the `Git` layer
itself (`recorder.layer.pipe(Layer.provide(Git.layer))`): layers memoize, so a
nested `Effect.provide` of a layer that depends on `Git` reuses the outer,
already-built instance that captured the unwrapped `Git`, and the recorder
stays empty while an absence assertion passes for the wrong reason (okfit's
hand-written wrapper did exactly that; the trap is pinned as a test). Pair an
absence assertion with a positive `called`. The `./testing` entry names `Git`
and `GitShape` through the package's own name (`dtsExternals = ["@effected/git"]`
in `packages/git/effected.toml`, the `@effected/npm` `./node` precedent), with
an `ae-forgotten-export` suppression scoped to `entry point testing\.d\.ts$`
and the `_base` rule restated; `__test__/testing-declarations.test.ts` pins what
that suppression could hide. `GitFixture.layer`'s TSDoc shows
`Git.layerRunOptions(GitFixture.runOptions)` as the intended spelling when the
options are merged with a suite's own.

**The spawn seam (#1581).** `GitFixture.layerWith({ beforeSpawn })` runs
`beforeSpawn(argv)`, an `Effect<void>`, just before each git process a
`Git` member starts, for a test of compare-then-act code: a file written or
a ref moved after the member compared and before it acts, with no timing.
It travels as an internal `Context.Reference` (`CurrentBeforeSpawn` in
`internal/spawnTrace.ts`, unset by default, the `CurrentSpawnTrace`
precedent) that `spawnClassified` reads at the one spawn choke point, so it
needs no wrapped `ChildProcessSpawner`: it works beside any `Git.layer`,
and provided to one test's program over a `Git` built once for the suite,
where a spawner wrapper has to sit under `Git.layer` at construction. It
runs before the run's clock starts, so the transcript's duration and the
timeout measure git alone. `argv` is what the process is started with
after `git`, unredacted, the runner's `-c` pairs first (match with
`includes`, not `argv[0]`); untrusted mode's discovery reads are called
too, `GitFixture.git`'s own spawns never. The option returns an Effect
rather than `void`: a returned Effect cannot be dropped unrun, the step can
use a `FileSystem` already in hand or wait on a latch, and a synchronous
step is one `Effect.sync`. Its error channel is `never`, so a failing step
is a defect of the member's call. It is on `GitFixtureLayerOptions`, which
extends `GitFixtureOptions`, and not on `runOptionsWith`'s options, since
plain run options cannot carry it; a nested `layerWith` replaces the outer
effect. `GitCheckoutExpecting.int.test.ts` runs on it (its armed write
before `read-tree -m -u`), and `GitFixture.int.test.ts` pins the order, the
argv and the defect.

`GitFixture.faults(handlers)` answers a `GitFaults { wrap, layer }`: a `Git`
with chosen members replaced by fault handlers (`GitFaultHandlers`, keyed by
`GitShape` member), each receiving the `original` member and the call's
arguments and returning the member's own type, so a fault can fail only with
an error the member already declares. A handler runs inside `Effect.suspend`,
when the call's effect runs. `wrap(inner)` throws a `TypeError` for a handler
naming a member `inner` lacks; `layer` is `Layer<Git, never, Git>`, bound once
per `faults(...)` call. The outermost-provide rule is the recorder's, and it
composes under one: `recorder.layer.pipe(Layer.provide(faults.layer),
Layer.provide(Git.layer))`. Pinned in `__test__/GitFaults.test.ts`.

**The outside-a-repository double.** `Git.makeNotARepository(overrides?)` and
`Git.layerNotARepository(overrides?)` (the same shape behind `Layer.succeed`;
bind it to a `const`, since each call is a new layer) are on `Git` itself, in
the main entry, beside `makeTest` and `layerTest`. They are the service as
`Git.layer` behaves in a directory that is not inside a repository, so a test
of code that must cope there takes the error path the live layer takes. Unlike
`makeTest`, an unstubbed member does not die by default; each one does one of
three things, and every error names the `cwd` the call was given:

- **Fails `NotARepositoryError`**: every member that needs a repository and is
  not listed below, the locating reads (`repoRoot`, `commonDir`, `gitDir`),
  `status`, `revParse`, `log`, the fetch, push and pull members and the whole
  mutating tier included, the diff reads (`changedFiles`, `nameStatus`,
  `unstagedChanges`, `stagedChanges`, `workingChanges`), the config writes
  with no `file`, `configGet` and `configList` at scope `"local"` or
  `"worktree"`, and `hashObject` with `write: true`.
- **Answers**: `treeIdentity` answers `Option.none()`.
- **Dies, naming the member and what its answer depends on**, where the live
  answer depends on something besides the directory: `version`, `raw`, `init`,
  `clone`, `lsRemote`, `remoteHead`, `lfsInstall`, `lfsFetch`, `apply`,
  `applyReport`, `diffFile`, `hashFile`, `hashObject` without `write`,
  `configGetAll`, `configListWithScope`, `configGet` and `configList` at any
  other scope, and a config write given a `file`.

It models a call that reaches git: a call the live layer refuses before
spawning, or answers without spawning, still gets the answer above. No answer
depends on the run options in force. `overrides` replace members by name.

**How the live layer knows it is outside a repository.** `classify`'s
not-a-repository row reads git's own sentences for it: the unanchored
`not a git repository` (any repository-bound command), and three line-start
phrases compared case-insensitively (`warning: Not a git repository. Use
--no-index ...` from `git diff`, `fatal: not in a git directory` from a
`git config` write, and `fatal: --local` or `--worktree can only be used
inside a git repository` from a repository-scoped config read). Line-start
matching keeps a remote's message that quotes one of them, `fatal:
'<url>' does not appear to be a git repository` say, the access-classified
`GitCommandError` it is. A `--cached` diff says none of these: git falls into
its no-index mode and refuses `--cached` as an unknown option (exit 129). So
`stagedChanges`, and only on an exit-129 failure, asks git once more with
`rev-parse --absolute-git-dir` under the same run options, and fails
`NotARepositoryError` only when that read is classified as outside a
repository; a usage failure inside one stays the diff's own
`GitCommandError`, and a success spawns nothing more.
`__test__/GitOutsideRepository.test.ts` pins each phrase against the stderr
real git prints, and the failures that must not match.

The double is held to real git by a parity suite,
`__test__/integration/GitNotARepository.int.test.ts`: every member the double
fails or answers is run through `Git.layer` in a scratch directory under a
ceiling, and through the double, with the same arguments, plain and under
untrusted mode, and the two exits must be the same error class with the same
fields, or the same value. A third test fails when any
member of the shape is neither covered by a case nor on the suite's list of
members that die for every argument, or is both, so a new `GitShape` member
cannot land without choosing. `__test__/GitNotARepository.test.ts` pins the
double alone.

## Consumers

[`workspaces`](workspaces.md)' `ChangeDetector` runs on `Git`
(`changedFiles(relative: true)` for the committed range,
`workingChanges(relative: true)` for `includeUncommitted`), and its
`WorkspaceSnapshots` service reads refs through `show`/`lsTree`. A
non-repository surfaces as this package's typed `NotARepositoryError` from
the ref reads and the two diff reads alike.
Other consumers use the introspection tier in place of hand-rolled
subprocess helpers, and the mutating tier backs release-automation flows
such as the restore trio for pre-retry cleanup, `branchCreate`/`push`/`commit`
for a release branch, the stash family and porcelain rendering for job
summaries.

A consumer needing a git read `Git` does not have is pointed at
[`commands`](commands.md)' `Run.collect`, never at the private
`internal/run.ts`: `Run.collect` is the public, bounded (16 MiB per
stream), redaction-capable version of the identical discipline, and the
package README's "Need a git command this package does not have?" section
is the sanctioned recipe, including the pins the caller re-applies by
hand. `Git` itself does not take that edge — its one `@effected` edge that does IO is
`files` for the `info/exclude` write, and consolidating would swap unbounded
capture for a ceiling and add a child span under every member — so the
parallel implementations are deliberate; amend this concept before
changing that.
