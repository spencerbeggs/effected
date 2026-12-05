---
id: "0053"
title: "The subprocess counters gain an exit_class of spawn_failed"
kind: behaviour
shows: behavioural
applies:
  "@effected/commands": ">=0.26.0"
  "@effected/git": ">=0.43.0"
  "@effected/github-actions": ">=0.40.2"
detect:
  - "exit_class"
  - "effected\\.(commands|git|github_actions)\\.spawn\\.(count|duration)"
closes: [1571]
changesets: ["commands-scripted-signal", "git-unknown-ref-conflict-marker", "github-actions-spawn-failed"]
---

The counters `effected.commands.spawn.count`, `effected.git.spawn.count` and `effected.github_actions.spawn.count` carry an `exit_class` tag whose values were `zero`, `nonzero`, `signal` and `cancelled`. A spawn that produced no process (a missing executable, a permission refusal) was not counted at all; it is now counted once as `spawn_failed`.

- A dashboard, an alert or a test that sums the counter over every `exit_class` now includes failed spawns. Where the sum means "processes that ran", exclude `spawn_failed`; where it feeds an error ratio, decide whether a failed spawn is an error and add it on purpose.
- Anything that enumerates the tag's values (a legend, a `switch`, a fixed list in a query) needs the fifth value.
- The matching duration histograms record no sample for a failed spawn, so the counter's total can now exceed the histogram's count by the `spawn_failed` series. A check that the two agree must allow for that.
- An interrupted spawn and a defect are not counted.

In a test on `@effected/commands`, `ScriptedSpawner`'s scripted result also takes a `signal`, for a process a signal ended. Check it against the installed package's `.d.ts`.
