---
id: "0227"
title: "app: @effect/sql-sqlite-node is a required peer, so an install that adds no peers by itself must list it"
kind: breaking
shows: behavioural
applies:
  "@effected/app": ">=0.54.0"
detect: ["\"@effected/app\"[[:space:]]*:[[:space:]]*\"", "(from|import)[[:space:]]*[(]?[[:space:]]*[\"']@effected/app(/testing)?[\"']"]
exclude: ["*.md"]
---

- `@effected/app` opens SQLite through `@effect/sql-sqlite-node`. That package came with `@effected/store` as a regular dependency; it is now a required peer of `@effected/app`. The exports, options and database files of `@effected/app` are unchanged.
- **In each `package.json` the first pattern finds, look for `@effect/sql-sqlite-node` beside `@effected/app`.** npm, and pnpm unless `autoInstallPeers` is off, install it by themselves. Otherwise add it as `catalog:effected`, in the field that lists `@effected/app`. A library that lists `@effected/app` as a peer lists the driver as a required peer too.
- Without it the install only warns about a missing peer, the typecheck may still pass, and the program fails when it loads: `Cannot find package '@effect/sql-sqlite-node'`. This happens on any import of `@effected/app` or `@effected/app/testing` that is not type-only, one that uses `AppConfig` or `App.layerDirs` alone included, unless a bundler dropped the unused modules.
- Prove it by a run, not by the typecheck: install, then start the program or run one test that imports `@effected/app`.
- Both patterns find where the package is used and match before and after the change. A manifest that lists the driver, or whose install adds peers, needs no edit, and an import needs none in any case.
- No pattern finds a catalog entry or an override that names the package in YAML.
