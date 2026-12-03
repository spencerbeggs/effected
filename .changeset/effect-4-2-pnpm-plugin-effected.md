---
"@effected/pnpm-plugin-effected": minor
---

## Breaking Changes

The served Effect family moves to Effect 4.2.0. `catalog:effected` and `catalog:effected:exact` serve `effect` and its 31 `@effect/*` satellites at exactly 4.2.0 (was 4.1.7), `catalog:effected:peers` floors them to `~4.2.0` (was `~4.1.0`), and the owner-scoped `@effected/*><member>` overrides pin the kit's own edges to 4.2.0. A repository on Effect 4.1 moves to 4.2 with this release: the kit packages it serves all require `effect` `~4.2.0`.
