---
id: "0070"
title: "@effected/config-file: merges keep own __proto__, constructor and prototype keys as data instead of dropping them"
kind: breaking
shows: behavioural
applies:
  "@effected/config-file": ">=0.34.0"
detect: ["ConfigMerge\\.deep", "layeredMerge", "MergeStrategy\\.overlay", "ConfigMerge\\.originOf", "__proto__"]
changesets: ["local-overlays-merge"]
---

`ConfigMerge.deep`, `MergeStrategy.layeredMerge` and `MergeStrategy.overlay` now keep an own key named `__proto__`, `constructor` or `prototype` like any other key. They used to drop it wherever two documents merged, so a `[checkouts.constructor]` table vanished the moment a second file merged over it. Every key is still written as an own data property, so the merge cannot reach `Object.prototype` or replace the result's prototype. `ConfigMerge.originOf` now answers `Some` for a path through such a key, and an overlay `save` writes it back to the file it came from. The compiler sees nothing.

- Find code that relied on the merge to strip those keys from untrusted input. Strip them yourself, or validate with a schema that refuses unknown keys (`parseOptions: { onExcessProperty: "error" }`).
- Find code that tests for such a key with `in` or truthiness (`if (merged.constructor)`), which finds the inherited member when the key is absent, and use `Object.hasOwn` instead.
- Find code that copies a merge result with `Object.assign`, spread into a class instance, or `target[key] = value` over its keys. On an ordinary target an own `__proto__` key runs the `__proto__` setter there; copy with `Object.defineProperty` or a schema decode.
- Delete workarounds that renamed a real `constructor` or `prototype` key before merging so it survived; it survives now.

Check the merge rules against the installed `ConfigMerge.deep` TSDoc.
