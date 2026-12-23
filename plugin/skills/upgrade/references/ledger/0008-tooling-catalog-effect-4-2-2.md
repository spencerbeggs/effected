---
id: "0008"
title: "pnpm-plugin-effected: the effected catalog moves the Effect family to 4.2.2"
kind: tooling
shows: none
applies:
  "@effected/pnpm-plugin-effected": ">=0.32.1"
changesets: ["effect-4-2-2-catalog"]
---

Every Effect package in the catalog is exact at 4.2.2, with `~4.2.0` peers. Move the family through the catalog, never with a range of your own.

`pnpm peers check` can report that `@effect/sql-sqlite-node` 4.2.2 wants `effect` `^4.2.2` and found 4.2.1. It happens where a published tool still brings its own Effect 4.2.1 and an older `@effected/store`: the catalog moves the driver and not the tool's Effect. The driver ran a transaction in that mix, so leave the warning. It goes when the tool releases on 4.2.2. Do not add an override for it.
