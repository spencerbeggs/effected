---
"@effected/pnpm-plugin-effected": minor
---

## Features

* `publicHoistPattern` now also hoists `@effect/tsgo`, so its `effect-tsgo` bin sits at a consumer's workspace root beside `tsc` and a package's `types:check` of `effect-tsgo tsc --noEmit` runs without declaring it (#1484). The catalog already served `@effect/tsgo` and `typescript` exactly; no catalog entry changed.
