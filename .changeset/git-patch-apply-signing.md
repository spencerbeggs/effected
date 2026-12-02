---
"@effected/git": minor
---

## Breaking Changes

### `GitShape` gains `workTreePatch`, `apply` and `configListWithScope`

`GitShape` requires three new members, so a hand-written full `GitShape` (an object typed `GitShape`, or one passed to `Layer.succeed(Git, ...)`) no longer compiles until it supplies them.

**Migration:** replace the hand-written shape with `Git.layerTest({ ...only the members the test uses })` or `Git.makeTest(...)`, or narrow the dependency to a `Pick<GitShape, ...>`. A `Pick` and a `makeTest` double are unaffected. (#1504, #1507)

### `Git.commit` can fail with `SigningFailedError`

`Git.commit`'s error union gains `SigningFailedError`. A commit git could not sign (a missing or failing signer, no signing key, a refusing agent) used to fail as `GitCommandError` and now fails as `SigningFailedError`, carrying `cwd` and the signer's own `stderr`. No commit is written in either case.

**Migration:** a `catchTag("GitCommandError", ...)` no longer sees a signing failure, so add a `SigningFailedError` arm wherever a commit can be signed. An explicit error-type annotation over a `commit` call must name the new error. (#1505)

### Untrusted mode holds the repository's own config to an allow-list

Under `untrusted: true`, every member now fails before it spawns when the repository's own config (local or worktree scope) holds a key outside a short allow-list, or an allowed key with a refused value. The list is what git writes for an ordinary checkout plus a few common settings (`core.autocrlf`, `core.eol`, `core.safecrlf`, `core.hooksPath`, `index.sparse`, `index.version`, `init.defaultBranch`, `pull.rebase`, `pull.ff`, `commit.gpgSign`, `tag.gpgSign`, `remote.<name>.tagOpt`, `prune` and `pruneTags`, `branch.<name>.vscode-merge-base` and `github-pr-owner-number`, git-lfs's own format version and filter commands). A repository remote or submodule address must be a network one: a local path or `file://` URL is refused. The failure is a `GitCommandError` with `kind: "refused"`, `reason: "repository-config"` and the offending keys in the new `keys` field, never a value. Global and system config are unaffected.

**Migration:** a caller that runs untrusted mode over checkouts with other local settings, or over a clone of a local path, now gets this refusal. Read the refused keys from `error.keys` to report them; for a repository that is yours to read but not to trust, such as the one a tool runs in, pass `untrusted: { repositoryConfig: "pin" }`, which keeps every pin and refuses only include directives and `core.sshCommand`; run the member without untrusted mode where the checkout is yours and trusted; in a test fixture cloned from a local path, set `remote.origin.url` to a network address before a call under the mode. A local remote under the mode also needs `protocol.file.allow=always` in your own config or run-option `config`, or `GIT_ALLOW_PROTOCOL`, because the mode now sets `GIT_PROTOCOL_FROM_USER=0`.

### `pull` always spells how it integrates

`Git.pull` now sets `pull.rebase=false` on the command line when `rebase` is false or left out, where it passed nothing before, so the repository's `pull.rebase` no longer decides. A pull over divergent histories merges instead of failing git's "need to specify how to reconcile" refusal, and a repository set to `pull.rebase=true` merges unless the call passes `rebase: true`. A configured `pull.ff=only` still refuses a divergent pull, and the current branch's `branch.<name>.rebase` is pinned to `false` too, since git reads it first.

**Migration:** pass `rebase: true` where a pull relied on `pull.rebase` to rebase.

### Untrusted mode refuses a push to a local repository the checkout's config chose

Under `untrusted: true`, `Git.push` first asks git whether its `remote` names a remote and where it pushes, and fails before it spawns, as a `GitCommandError` with `kind: "refused"` and `reason: "repository-local-remote"`, when a destination is a local path or `file://` URL, or when git knows no remote by a bare name. An address passed as `remote` still pushes unless a repository rewrite redirects it to a local repository, and fetches are unaffected.

**Migration:** pass the destination as `remote` yourself, or run the push outside the mode, where the checkout is trusted.

## Bug Fixes

* Untrusted mode no longer runs a merge driver the repository's config defines: `merge.<name>.driver` is pinned to the user's own value for that driver, else to git's text merge, which writes the same conflict markers. This covers `apply` with `threeWay`, `pull`, `stashPop` and `stashApply`
* Untrusted mode pins `gpg.ssh.defaultKeyCommand` with the other signing programs
* Untrusted mode's include refusal is now part of the allow-list, so a conditional include that would resolve to config the mode never read is refused while it is still inert
* Untrusted mode sets `GIT_NO_LAZY_FETCH=1` and `GIT_PROTOCOL_FROM_USER=0`, empties every repository alias, puts a repository's protocol policies back to the user's or git's defaults, and resets the credential helper list to the user's own helpers
* Untrusted mode's push check reads destinations from git itself, legacy remote files and a work-tree path that shadows a missing remote included, and resolves a remote whose name looks like an scp address as that remote
* Untrusted mode pins `core.alternateRefsCommand` on every spawn, whether or not the repository sets it
* Untrusted mode disables hooks the repository's config defines (`hook.<name>.command` and `hook.<name>.event`), which `core.hooksPath` does not reach, and keeps the user's hook switches. Hooks in the user's own config still run
* Untrusted mode runs no automatic maintenance (`maintenance.auto=false`, `gc.auto=0`) and pins `core.editor` and `sequence.editor` to a no-op
* Untrusted mode's include refusal is covered for worktree scope as well as local
* Untrusted mode refuses a push to the checkout itself (`.`, its own path or its `.git`, or any worktree of the same repository), treats a drive-letter address (`C:/r.git`) as local, and matches a remote URL's scheme case-sensitively, as git does
* The push check's `remote get-url` probe masks a credential in a URL remote, like the push itself
* A repository-config refusal masks a credential git kept in a key's subsection (`url.https://user:token@host/.insteadOf`) in `keys` and the message, and its message names the directory rather than the discovery read
* `workTreePatch` finds unmerged paths anywhere in the index from a subdirectory, and pins three lines of context so `diff.context=0` cannot make an unappliable patch
* `GitFixture.git`'s `env` option can no longer pass `GIT_CONFIG_PARAMETERS`, which would override the fixture's own config

## Features

* `Git.workTreePatch(cwd, ref, { exclude })` returns a working tree's changes against `ref` as a binary-safe patch, covering tracked edits, deletions and untracked files outside the `exclude` globs. It works on a temporary copy of the index, so the real index is untouched
* `Git.apply(cwd, patch, { threeWay, index })` applies such a patch in another checkout
* `Git.commit(cwd, message, { sign })` takes a `sign` option: `true` signs, `false` does not, and unset leaves `commit.gpgSign` to decide
* New errors: `PatchDoesNotApplyError` when git applied nothing, `ApplyConflictError` when a three-way apply left conflict markers, and `UnmergedPathsError` when `workTreePatch` meets an index with unresolved conflicts
* `GitFixture.git(cwd, args, { env })` from `@effected/git/testing` adds variables to one fixture run, such as a `GIT_INDEX_FILE` that points a step at another index. The fixture's own variables still win, so the identity, config entries and transport allow-list cannot be lifted this way
* `Git.configListWithScope(cwd)` reads the merged configuration with includes followed, each entry a `ScopedConfigEntry` carrying its `scope` (`ConfigEntryScope`: `system`, `global`, `local`, `worktree` or `command`). An entry from an `[include]` or `[includeIf]` file carries the including file's scope, so keeping the `global` and `system` entries answers what the user set. A scoped `configGet` or `configList` cannot, because git turns includes off under a scope flag, and both now say so (#1507)
* `untrusted: { repositoryConfig: "pin" }` (new `GitUntrustedOptions` type, with or without `reuse: "scope"`, also accepted by `Git.layerRunOptions`) drops the allow-list and keeps the work-tree check, the environment, every pin and the push refusal. It refuses, as `reason: "repository-config"`, only what no pin reaches: an `include.path` or `includeIf.<condition>.path` in local or worktree scope, and `core.sshCommand`. A nested scope never relaxes it: a nested `true` restores the allow-list
* `GitFixture.runOptionsWith({ globalConfig })` and `GitFixture.git(cwd, args, { globalConfig })` point the fixture's user-scope config at a file the test writes, in place of `/dev/null`

## Documentation

* `commit`'s `sign` and `GitRunOptions.config` say that pinning signing takes `gpg.program`, `gpg.openpgp.program`, `gpg.x509.program` and `gpg.ssh.program` together: git keeps whichever of the first two it reads last, and untrusted mode pins each key the repository sets
* `SigningFailedError.stderr` may hold no reason from the signing program, only git's own lines
* `WorkTreeState` and `workTreeState` say they report booleans with no paths, and point at `workingChanges`
* Untrusted mode lists every config key git runs as a program with what the mode does with it (pinned, refused, unreachable or left), and the members that can still run a program the repository names: the network members through a credential helper, ssh command or remote helper, and `add` of a gitlink and the recursing writes through a nested repository's programs
