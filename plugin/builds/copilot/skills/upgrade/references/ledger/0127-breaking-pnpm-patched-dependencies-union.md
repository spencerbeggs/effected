---
id: "0127"
title: "pnpm: the settings catalog decodes patchedDependencies to a union, and describes pnpm 13 and deprecations"
kind: breaking
shows: typed
applies:
  "@effected/pnpm": ">=0.8.0"
detect: ["@effected/pnpm/settings"]
exclude: ["*.md", "**/dist/**", "dist/**"]
changesets: ["pnpm-settings-13"]
---

`PnpmSettingsCatalog.entries.patchedDependencies` in `@effected/pnpm/settings` follows pnpm 12.30: the value is the map, or a section holding it under `rules` beside `unused`, and a patch is a path or an object with a `path`.

- **Where you read a decoded `patchedDependencies` as a map of strings**, narrow it first: take `rules` when it holds a mapping, and `path` when a patch is an object. No other setting's decoded type narrowed.
- **Where you keep your own table of deprecated pnpm settings**, read `deprecation` from the entry instead. `successorBehavior` says whether the value can move; `convertDeprecated` moves the ones that can and lists the rest.
- **Where you return settings from an `updateConfig` hook**, check the entry's `hook`: its shape is not always the file's.
- **Where you support pnpm 13**, read `byMajor[13]`. `entries` still describes pnpm 12.

The search lists every import of the subpath, so its hits are candidates. Check each shape against the installed `.d.ts`.
