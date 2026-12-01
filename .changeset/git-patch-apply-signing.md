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

### Untrusted mode refuses local include directives

Under `untrusted: true`, every member now fails before it spawns when the repository's own config (local or worktree scope) holds an `include.*` or `includeIf.*` key. The failure is a `GitCommandError` with `kind: "refused"`, `reason: "repository-includes"` and the directives in the new `includes` field, so no member's error union changes. Includes in global or system config are unaffected.

**Migration:** a caller that runs untrusted mode over checkouts with local include directives now gets this refusal. Route on `reason === "repository-includes"` to report the checkout as unsupported, or run a trusted checkout outside the mode.

### `pull` always spells how it integrates

`Git.pull` now passes `--no-rebase` when `rebase` is false or left out, where it passed nothing before, so the repository's `pull.rebase` no longer decides. A pull over divergent histories merges instead of failing git's "need to specify how to reconcile" refusal, and a repository set to `pull.rebase=true` merges unless the call passes `rebase: true`.

**Migration:** pass `rebase: true` where a pull relied on `pull.rebase` to rebase.

### Untrusted mode refuses a push to a local repository the checkout's config chose

Under `untrusted: true`, `Git.push` fails before it spawns, as a `GitCommandError` with `kind: "refused"` and `reason: "repository-local-remote"`, when a destination the repository's own config chose (a remote's `url` or `pushurl`, or an `insteadOf` or `pushInsteadOf` rewrite) is a local path or `file://` URL. A local path passed as `remote` still pushes, and fetches are unaffected.

**Migration:** pass the destination as `remote` yourself, or run the push outside the mode, where the checkout is trusted.

## Bug Fixes

* Untrusted mode no longer runs a merge driver the repository's config defines: `merge.<name>.driver` is pinned to the user's own value for that driver, else to git's text merge, which writes the same conflict markers. This covers `apply` with `threeWay`, `pull`, `stashPop` and `stashApply`
* Untrusted mode pins `gpg.ssh.defaultKeyCommand` with the other signing programs
* Untrusted mode refuses local include directives, whose conditional forms could resolve to config the mode never read
* Untrusted mode disables hooks the repository's config defines (`hook.<name>.command` and `hook.<name>.event`), which `core.hooksPath` does not reach, and keeps the user's hook switches. Hooks in the user's own config still run
* Untrusted mode runs no automatic maintenance (`maintenance.auto=false`, `gc.auto=0`) and pins `core.editor` and `sequence.editor` to a no-op
* Untrusted mode's include refusal is covered for worktree scope as well as local

## Features

* `Git.workTreePatch(cwd, ref, { exclude })` returns a working tree's changes against `ref` as a binary-safe patch, covering tracked edits, deletions and untracked files outside the `exclude` globs. It works on a temporary copy of the index, so the real index is untouched
* `Git.apply(cwd, patch, { threeWay, index })` applies such a patch in another checkout
* `Git.commit(cwd, message, { sign })` takes a `sign` option: `true` signs, `false` does not, and unset leaves `commit.gpgSign` to decide
* New errors: `PatchDoesNotApplyError` when git applied nothing, `ApplyConflictError` when a three-way apply left conflict markers, and `UnmergedPathsError` when `workTreePatch` meets an index with unresolved conflicts
* `GitFixture.git(cwd, args, { env })` from `@effected/git/testing` adds variables to one fixture run, such as a `GIT_INDEX_FILE` that points a step at another index. The fixture's own variables still win, so the identity, config entries and transport allow-list cannot be lifted this way
* `Git.configListWithScope(cwd)` reads the merged configuration with includes followed, each entry a `ScopedConfigEntry` carrying its `scope` (`ConfigEntryScope`: `system`, `global`, `local`, `worktree` or `command`). An entry from an `[include]` or `[includeIf]` file carries the including file's scope, so keeping the `global` and `system` entries answers what the user set. A scoped `configGet` or `configList` cannot, because git turns includes off under a scope flag, and both now say so (#1507)
* `GitFixture.runOptionsWith({ globalConfig })` and `GitFixture.git(cwd, args, { globalConfig })` point the fixture's user-scope config at a file the test writes, in place of `/dev/null`

## Documentation

* `commit`'s `sign` and `GitRunOptions.config` say that pinning signing takes `gpg.program`, `gpg.openpgp.program`, `gpg.x509.program` and `gpg.ssh.program` together: git keeps whichever of the first two it reads last, and untrusted mode pins each key the repository sets
* `SigningFailedError.stderr` may hold no reason from the signing program, only git's own lines
* `WorkTreeState` and `workTreeState` say they report booleans with no paths, and point at `workingChanges`
* Untrusted mode lists every config key git runs as a program with what the mode does with it (pinned, refused, unreachable or left), and the members that can still run a program the repository names: the network members through a credential helper, ssh command or remote helper, and `add` of a gitlink and the recursing writes through a nested repository's programs
