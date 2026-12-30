---
id: "0195"
title: "pnpm: PnpmWorkspaceFile writes a Date as its string and refuses an object that is not plain"
kind: breaking
shows: behavioural
applies:
  "@effected/pnpm": ">=0.12.0"
  "@effected/plugin": ">=0.21.0"
detect: ["PnpmWorkspaceFile"]
exclude: ["*.md"]
---

- `PnpmWorkspaceFile.write`, `writeResult`, `render` and `renderResult` write a `Date` as its quoted ISO string, as `Yaml.stringifyResult` does. They wrote `{}`.
- They fail with a `PnpmWorkspaceFileError` whose `reason` is `unrepresentable` for a `Map`, a `Set`, an invalid `Date`, an instance of a class and any other object that inherits a value. They wrote the own keys of such an object, so a `Map` became `{}` and its entries were lost.
- Pass a plain object or an array: `Object.fromEntries(map)`, `[...set]`, `{ ...instance }`. In a file that was written before, look for a `{}` where a value should be.
