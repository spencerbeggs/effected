---
id: "0033"
title: "Git.wouldOverwrite also reports untracked or ignored parents and modified submodules"
kind: breaking
shows: behavioural
applies:
  "@effected/git": ">=0.42.0"
detect:
  - "wouldOverwrite"
  - "OverwriteEntry"
closes: [1543]
changesets: ["git-objects-apply-untrusted"]
---

`Git.wouldOverwrite` reports two more cases by default, so a caller that treats any entry as "do not proceed" now stops where it used to continue. `OverwriteEntry.reason` gains three literals for them: `"submodule-modified"`, `"untracked-parent"` and `"ignored-parent"`.

- An exhaustive `switch` or a `Record` keyed on `reason` needs the three new cases; the compiler finds that one. Everything else here only a test or a run finds.
- A test that expects an empty or an exact report over a work tree with a changed submodule, or with an untracked or ignored directory above a path the target adds, must expect the new entries.
- To keep the narrower report, pass `{ untrackedParents: false }`, `{ submodules: false }` or both as the third argument.
- Check `OverwriteEntry` in the installed `.d.ts` for which fields each reason carries.
