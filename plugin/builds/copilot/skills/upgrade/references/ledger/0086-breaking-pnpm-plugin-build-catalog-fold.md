---
id: "0086"
title: "@effected/pnpm-plugin-effected: the effected:build catalog is folded into effected; rewrite catalog:effected:build specifiers"
kind: breaking
shows: behavioural
applies:
  "@effected/pnpm-plugin-effected": ">=0.28.0"
detect: ["catalog:effected:build"]
closes: ["#1497"]
changesets: ["pnpm-plugin-effected-families"]
---

The catalog plugin no longer serves `effected:build` or `effected:build:peers`. The build chain and toolchain they held (tsdown, rolldown, rolldown-plugin-dts, API Extractor, TSDoc, typescript, `@types/node`, tsx, React and its types, ink, `@rsbuild/core`) are served in `effected`, `effected:peers` and `effected:exact` at the same versions. A manifest still naming `catalog:effected:build` fails the install with a catalog-entry-not-found error.

- In every `package.json`, rewrite `catalog:effected:build:peers` to `catalog:effected:peers` first, then `catalog:effected:build` to `catalog:effected`. Rewrite docs and agent context files that tell readers to write the old specifier too.
- If this repository runs `rolldown-pnpm-config export` (its `pnpm-workspace.yaml` carries exported `effected:build` and `effected:build:peers` blocks), re-export first, then delete those two blocks by hand: an export never deletes a catalog the plugin stopped serving.
- After the reinstall, the lockfile's resolved build-chain versions should not move; only the `specifier:` lines change. Check the lockfile diff.
- Code that read `catalogs.get("effected:build")` from the package's `catalogs` export now gets `undefined`; read the build chain from `catalogs.get("effected")`.

Check the served catalog names against the installed plugin's `pnpmfile.mjs`.
