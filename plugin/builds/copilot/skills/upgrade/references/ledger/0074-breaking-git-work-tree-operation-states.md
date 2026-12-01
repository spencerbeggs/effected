---
id: "0074"
title: "@effected/git: WorkTreeState.operation reports a sequencer-only cherry-pick or revert and reads reftable pseudorefs, so an idle-looking work tree can report an operation"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.37.0"
detect: ["workTreeState", "WorkTreeState"]
closes: ["#1490", "#1491"]
changesets: ["git-ignore-submodules-operation"]
---

`Git.workTreeState(cwd).operation` reads more of the state git itself reads. The type is unchanged, so the compiler sees nothing.

- A cherry-pick or revert of several commits that has stopped with only `sequencer/todo` left (no `CHERRY_PICK_HEAD` or `REVERT_HEAD`) now reports `"cherry-pick"` or `"revert"`, taken from the todo list's first command, as git's `sequencer_get_last_command` does. It used to report no operation.
- In a repository on the reftable ref format, `CHERRY_PICK_HEAD` and `REVERT_HEAD` are refs, not files. They are now read with `for-each-ref --include-root-refs`, so a cherry-pick or revert there reports its operation instead of none.

Find code that treated an absent `operation` as "safe to mutate" (a checkout, a reset, a branch switch) and re-run its tests with a stopped multi-commit cherry-pick: it now refuses where it used to proceed, which is the intended answer. Find a test double or snapshot that pinned `operation: undefined` for such a repository and update it. To read only the operation, adopt `Git.operationInProgress` (entry 0077).

Check the `operation` TSDoc against the installed `.d.ts`.
