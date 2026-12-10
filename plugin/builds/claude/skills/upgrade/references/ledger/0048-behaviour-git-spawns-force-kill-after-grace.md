---
id: "0048"
title: "git: every git spawn is force-killed five seconds after SIGTERM, and GitRunOptions.forceKillAfter sets the grace"
kind: behaviour
shows: behavioural
applies:
  "@effected/git": ">=0.46.0"
detect: ["Git\\.(withRunOptions|layerRunOptions)\\(", "spawns\\[[0-9]+\\]\\??\\.options"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["firm-spawns-force-kill-sooner"]
closes: [1662]
---

Every process `@effected/git` spawns now carries a five-second `forceKillAfter`: when a call is stopped (its run timeout fires, or the calling fiber is interrupted), the spawner sends `SIGTERM` and then `SIGKILL` five seconds later. A `git`, credential helper or hook that ignores `SIGTERM` no longer holds the call open without limit. A command that already sets its own `forceKillAfter` keeps it. `GitRunOptions.forceKillAfter` replaces the five seconds for the calls under a `Git.layerRunOptions` or `Git.withRunOptions` scope, and the inner scope's value wins.

Nothing fails to compile. Check each match:

- **A run-options scope**: if the caller wrapped git calls in its own kill or outer deadline because a stopped git hung, remove it, or set `forceKillAfter` here where five seconds does not fit.
- **A test that reads a recorded spawn's `options`** (a scripted or recording spawner under `Git.layer`): the options of every git command now hold `forceKillAfter`. A deep equality must add it.

Check `GitRunOptions` against the installed `.d.ts`.
