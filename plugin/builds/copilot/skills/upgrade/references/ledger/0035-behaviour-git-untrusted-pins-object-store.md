---
id: "0035"
title: "Untrusted mode pins replace objects, grafts and the commit-graph"
kind: behaviour
shows: behavioural
applies:
  "@effected/git": ">=0.42.0"
detect:
  - "GIT_NO_REPLACE_OBJECTS"
  - "GIT_GRAFT_FILE"
  - "core\\.commitGraph"
  - "refs/replace"
  - "info/grafts"
exclude:
  - "*.md"
closes: [1557]
changesets: ["git-objects-apply-untrusted"]
---

Under untrusted mode every git spawn now carries `GIT_NO_REPLACE_OBJECTS=1`, a `GIT_GRAFT_FILE` naming a path that cannot exist, and `-c core.commitGraph=false`. A repository's `refs/replace/*` refs, its `info/grafts` file and a planted `objects/info/commit-graph` no longer change which commit, tree or parents a read answers.

- All three are pins: a value of your own for either variable or for the key, passed through `Git.withRunOptions`, does not survive them under the mode.
- Where the search finds the project setting the same values on a call that already runs in untrusted mode, the hand-set `env` and `config` are redundant and can go. Keep them on any call that runs outside the mode.
- A test that plants a replace ref, a graft or a commit-graph and expects a kit read under the mode to follow it must expect the real objects.
- Calls outside untrusted mode are unchanged.
