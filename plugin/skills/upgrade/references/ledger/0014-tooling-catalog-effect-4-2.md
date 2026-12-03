---
id: "0014"
title: "@effected/pnpm-plugin-effected: the served Effect family is 4.2.0, and a published tool on the 4.1 kit keeps its own effect"
kind: tooling
shows: none
applies:
  "@effected/pnpm-plugin-effected": ">=0.29.0"
changesets: ["effect-4-2-pnpm-plugin-effected", "catalog-sync"]
---

The catalog plugin serves `effect` and its 31 satellites at exactly 4.2.0 (`catalog:effected`, `catalog:effected:exact`), floors them to `~4.2.0` (`catalog:effected:peers`), and pins the kit's own edges to 4.2.0 through the owner-scoped `@effected/*><member>` overrides.

- A published tool built on the previous kit release (an okfit, vitest-agent, silk or tsdoctor version that has not republished) keeps its own `effect` 4.1 closure beside your 4.2. `pnpm peers check` then reports the `@effected/*` packages inside that closure as wanting `effect` 4.2. When those packages are reached only through the tool, leave the warning: it clears when the tool republishes.
- The owner-scoped overrides can move a satellite inside such a closure onto 4.2.0 while its `effect` stays 4.1 (for example `@effect/sql-sqlite-node` 4.2.0 beside `effect` 4.1.7 under a published `@effected/store`). Run each tool once after the install: a pairing that loads is fine, and one that dies at import needs the bridge that `/effected:upgrade` step 3's `stale-edges.mjs` prints.
- If `pnpm-workspace.yaml` carries exported catalogs, re-export after the plugin bump.

Check the served versions against the installed plugin's `pnpmfile.mjs`.
