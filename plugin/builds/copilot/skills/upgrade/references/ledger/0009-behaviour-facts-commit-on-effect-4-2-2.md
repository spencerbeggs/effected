---
id: "0009"
title: "facts: a commit on Effect 4.2.2 reports what it recomputed again"
kind: behaviour
shows: behavioural
applies:
  "@effected/facts": ">=0.2.2"
detect: ["@effected/facts", "FactGraph\\."]
exclude: ["*.md"]
changesets: ["facts-eager-commit"]
---

Take this version together with Effect 4.2.2. An earlier `@effected/facts` accepts Effect 4.2.2 and misbehaves on it: `commit` answers an empty `recomputed`, `revision` does not move, and a watch reports nothing, all until the fact is next read. Values read with `get` were right, so only code that acts on what a commit reports is affected, such as a language server that republishes the diagnostics of the changed facts.

If you worked around it by reading every fact after a commit, remove that.
