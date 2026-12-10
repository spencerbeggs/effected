---
id: "0046"
title: "github-actions: an unstubbed restore on the ActionCache test double answers a miss instead of dying"
kind: behaviour
shows: behavioural
applies:
  "@effected/github-actions": ">=0.43.0"
detect: ["ActionCache\\.(layerTest|makeTest)\\("]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["bright-installers-split-errors"]
closes: []
---

`ActionCache.makeTest` and `ActionCache.layerTest` in `@effected/github-actions` no longer die when a test calls a `restore` it did not stub. They answer `Option.none()`, a miss, as a cold cache does. An unstubbed `save` still dies.

Check each match:

- **A test that relied on the defect** to prove `restore` was never called (a double built with `{}` or with only `save`) now passes silently when it is called. Stub `restore` with a recording function and assert on it instead.
- **A `restore: () => Effect.succeedNone` stub** written only to satisfy the double can go.

Nothing fails to compile. Check the double's TSDoc in the installed `.d.ts`.
