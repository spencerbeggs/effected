---
type: Convention
title: Build through turbo
description: "Build with `pnpm build --filter <pkg>`, which runs `effected package build` through turbo after the typecheck; a direct run is allowed but skips the typecheck gate and the cache."
status: stable
stale_after: 2027-03-13T00:00:00Z
tags:
  - dx
  - ci
sources:
  - id: turbo-json
    resource: ../../turbo.json
  - id: root-package-json
    resource: ../../package.json
generated:
  by: "okfit/claude-code"
  at: 2026-12-05T23:09:08Z
x-okfit-integrity:
  generated:
    body: fcbe0994a5605e5c
---

# Build through turbo

Build a package with `pnpm build --filter <pkg>`. Turbo runs the package's `types:check:src`, chained over its workspace dependencies' own, and then `effected package build`.[^turbo-json][^root-package-json] `types:check:src` is the typecheck of the package's program without `__test__`, so a type error in a test file blocks no build; `pnpm typecheck` runs the full `types:check`, which reads the tests too.

Running `effected package build` directly in a package directory is allowed, and it produces the same artifacts. It skips the typecheck gate and turbo's cache, so a type error goes unreported and the result is not a gate.

`build` has no `^build`: workspace links resolve to each sibling's source, so no sibling is built first.

`@effected/plugin` is a root devDependency and must never be a package's dependency. It carries the `effected` bin, and a package dependency would ship a build tool inside the published package.

A turbo cache hit replays the previous run's output and log verbatim. See [the matching gotcha](../gotchas/turbo-cache-hit-replays-clean-log.md) for the two checks that tell a genuine build from a replay.

[^turbo-json]: `turbo.json`: `build` has `dependsOn: ["types:check:src"]`, `types:check:src` has `dependsOn: ["^types:check:src"]`, and `types:check` has `dependsOn: ["types:check:src", "^types:check:src"]`.
[^root-package-json]: `package.json`: `"build": "turbo run build --filter=!docs --log-order=grouped --log-prefix=none"`.
