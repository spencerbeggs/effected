---
id: "0061"
title: "github-actions: a runner file named in ChildSpawn's share is the step's own whatever set says"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["ChildSpawn\\.(options|isolateRunnerFiles)\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
---

`ChildSpawn.options` in `@effected/github-actions` now applies the shared runner files over `set`. The order is the removal, `prependBasePath`, `set`, `share`, then `prependPath`, so a name in `share` always reaches the child with the step's own value, whatever `set` says for it. Before, a `set` entry for the same name silently replaced the shared value, so a child handed the overlay `ChildSpawn.isolateRunnerFiles` made without the same `share` list wrote to a stand-in while the caller believed it shared the step's file. Names other than runner files are still ignored in `share`, so `share` never re-grants a credential or an input.

Check each match that passes `share`:

- **A call that passes `share` and a `set` holding one of the same names** now gives the child the step's own file. If that was not the intent, leave the name out of `share` and set it.
- **A call that passes `share` to `ChildSpawn.options` and `isolateRunnerFiles`' overlay as `set`, made without the same list,** now gives the child the step's own value where it used to get the stand-in. A name shared on `isolateRunnerFiles` alone is unchanged: no stand-in is made, and the child gets no value for it. Give both the same list, or make both with `ChildSpawn.isolated`.
- **A `set` entry for a runner file that is not in `share`** is unchanged, and still replaces a throwaway file from `isolated`.

A match with no `share` is not this. Check each shape against the installed `.d.ts`.
