---
id: "0251"
title: "walker: Walker.findRoot is gone; Walker.firstMatch takes the same arguments and gives the same answer"
kind: breaking
shows: typed
applies:
  "@effected/walker": ">=0.42.0"
detect: ["(^|[^A-Za-z0-9_])Walker\\.findRoot([^A-Za-z0-9_]|$)", "[{,][[:space:]]*findRoot[^{}]*[}][[:space:]]*=[[:space:]]*Walker([^A-Za-z0-9_]|$)"]
exclude: ["*.md"]
---

- `Walker.findRoot(dirs, isRoot)` no longer exists. Write `Walker.firstMatch(dirs, isRoot)`.
- It was `firstMatch` under a second name, so nothing else changes: the nearest directory the predicate accepts, as an `Option`, each failed probe read as "not a root", and no probe after the match.
- `@effected/walker` is the one entry point that held it. `@effected/cli-kit`, `@effected/config-file`, `@effected/mcp` and `@effected/workspaces` call the new name inside and answer as before.
- No pattern finds a call through an alias (`const W = Walker`, `import { Walker as W }`), a computed key, or a method passed by name to `vi.spyOn(Walker, "findRoot")`. The typecheck reports each. Search for `findRoot` in files the typecheck does not read.
- A `findRoot` of your own, or of another package, is not this one.
