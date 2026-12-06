---
id: "0007"
title: "pnpm-plugin-effected: the effected catalog moves the Effect family to 4.2.1"
kind: tooling
shows: none
applies:
  "@effected/pnpm-plugin-effected": ">=0.29.6"
changesets: ["effect-4-2-1-catalog"]
---

The `effected` catalog now names `effect` and every `@effect/*` family member at 4.2.1, still exact, with `~4.2.0` peers. A kit release built on 4.2.0 runs on 4.2.1 unchanged: its tilde peer accepts the patch, so nothing is bridged.

After the install, `pnpm why effect` may still list a 4.2.0 copy inside a build tool's own closure (a linter, a bundler, a test plugin that pins its own `effect`). That is the tool owning its closure and is harmless unless the two copies meet at runtime: run each such tool once. Every one of your own importers must resolve 4.2.1.
