---
id: "0089"
title: "@effected/git: workTreePatch and apply replay working-tree edits in another checkout, and commit takes a sign option"
kind: adopt
shows: none
applies:
  "@effected/git": ">=0.38.0"
detect: ["diff.*--binary", "intent-to-add|add -N", "apply.*--3way", "--gpg-sign|--no-gpg-sign|commit.*-S"]
closes: ["#1504", "#1505"]
changesets: ["git-patch-apply-signing"]
---

Find code that does this work by hand and replace it.

- `Git.workTreePatch(cwd, ref, { exclude })` answers a working tree's changes against `ref` as a binary-safe patch (`Uint8Array`): tracked changes, deletions and every untracked file git does not ignore, outside root-relative glob `exclude` patterns. It works on a temporary copy of the index, so the checkout's real index stays byte-identical. Replace a `git diff --binary` spawn, and above all an `add --intent-to-add` (`add -N`) step on the real index. It refuses an index with unresolved conflicts as `UnmergedPathsError` with the paths. An untracked nested repository travels as a gitlink, not its files, so exclude one that is not part of the change.
- `Git.apply(cwd, patch, { threeWay, index })` applies such a patch (or any `git diff` output) in another checkout. It fails `PatchDoesNotApplyError` with the paths when git wrote nothing, and with `threeWay`, `ApplyConflictError` with the conflicted paths once markers are written. Replace a `git apply --3way` spawn that parsed stderr for `with conflicts` or `patch does not apply`.
- `Git.commit(cwd, message, { sign })` signs whatever the repository's config says: `true` is `--gpg-sign`, `false` is `--no-gpg-sign`, unset leaves `commit.gpgSign` to decide. Replace a hand-built commit spawn that added `-S`, or a `withRunOptions({ config: { "commit.gpgSign": ... } })` used only to force the choice. See entry 0088 for the typed signing failure.
- All three run under `Git.withRunOptions`, `untrusted: true` included.

Check the members, options and error classes against the installed `.d.ts`.
