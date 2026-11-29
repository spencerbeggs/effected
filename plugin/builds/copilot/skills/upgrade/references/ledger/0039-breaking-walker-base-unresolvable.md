---
id: "0039"
title: "@effected/walker: confineReal reports a broken base as baseUnresolvable, and allowBase accepts the base itself"
kind: breaking
shows: typed
applies:
  "@effected/walker": ">=0.33.0"
detect: ["[\"']unresolvable[\"']", "PathEscapeReason", "confineReal"]
closes: ["#1470"]
changesets: ["brave-walkers-confine", "breaking-floor-effected-app", "breaking-floor-effected-config-file", "breaking-floor-effected-tsconfig-json", "breaking-floor-effected-xdg"]
---

`PathEscapeReason` gains `"baseUnresolvable"`. `confineReal` and `confineRealSync` now refuse with it when the trusted base itself cannot be resolved (a permission error, a link loop, a dangling link), and keep `"unresolvable"` for a candidate that cannot be resolved. Before, both were `"unresolvable"`.

- Find code that matches `reason === "unresolvable"` or switches over `PathEscapeReason`. Decide whether a broken base belongs in that branch and add a `baseUnresolvable` case where it does; an exhaustive `Record<PathEscapeReason, …>` fails to compile until you do. Delete code that resolved the base first only to tell the two apart.
- The confine checks take a trailing `ConfineOptions`: `confineRelativeResult`, `confineRelative`, `confineReal`, and `confineRealSync` after its ops argument. `{ allowBase: true }` accepts a candidate naming the base (`""`, `.`, `og/..`, or a path whose real location is the base) instead of refusing it as `"empty"`. Replace call-site special cases that caught `"empty"` to let the root through. The default still refuses.
- `"unresolvable"` is also a reason in other unions (`@effected/commands`' prebuilt-binary lookup); a match there is not this change.

Check the signatures against the installed `.d.ts`.
