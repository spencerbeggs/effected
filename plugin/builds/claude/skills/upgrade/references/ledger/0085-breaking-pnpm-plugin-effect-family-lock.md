---
id: "0085"
title: "@effected/pnpm-plugin-effected: Effect overrides pin only the kit's own edges, the family is served exact, and the release-candidate pairings are gone"
kind: breaking
shows: behavioural
applies:
  "@effected/pnpm-plugin-effected": ">=0.28.0"
detect: ["effect@\\^4\\.0\\.0", "platform-node@4\\.0\\.0-rc\\.11[78]", "@effected/pnpm-plugin-effected"]
closes: ["#1497"]
changesets: ["pnpm-plugin-effected-families"]
---

The catalog plugin no longer pins the Effect family across your whole graph. The `effect@^4.0.0` and `@effect/<name>@^4.0.0` overrides (and the `@effect/tsgo` one) are replaced by one `@effected/*><member>` override per family member, which pins only the kit's own dependency edges. `catalog:effected` serves `effect`, every satellite and `@effect/tsgo` at one exact version, and `catalog:effected:peers` still floors them to the minor. The two `@effect/platform-node@4.0.0-rc.117>@effect/platform-node-shared` and `…rc.118…` overrides are no longer served.

- After the plugin bump and install, count the resolved `effect` copies in the lockfile's `packages:` section. A dependency that brings its own `effect` now keeps it. If that copy meets the kit at runtime (a shared `Context.Service`, a Schema passed across), collapse it with your own `overrides` entry in `pnpm-workspace.yaml`; if it stays private to that dependency, leave it.
- If `pnpm-workspace.yaml` carries an `overrides` block an earlier `rolldown-pnpm-config export` wrote (an `effect@^4.0.0` key, or the two rc pairings), those entries still apply until you delete them or re-export. Delete the ones you no longer need; keep an `effect@^4.0.0` pin only when you want the graph-wide hold back.
- If you still run a tool built on an Effect release candidate, add its pairing yourself (`"@effect/platform-node@4.0.0-rc.<n>>@effect/platform-node-shared": "4.0.0-rc.<n>"`), or the tool can pair with a newer shared package and crash at startup.
- The plugin serves no per-satellite `allowedVersions` rules, only `tsdown>typescript`. Run `pnpm peers check` after the install; a warning pairing an `@effect/*` satellite with another `effect` release names a second copy to collapse.

Check the served overrides and rules against the installed plugin's `pnpmfile.mjs`.
