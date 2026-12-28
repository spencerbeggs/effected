---
type: Decision
title: The ui declarations reference the root's types by the package's own name
description: "The ./ui and ./ui/testing sources name the root's types through a type-only import of @effected/cli-kit, never a value import, and tests over the built declarations pin that no entry carries a copy; per-module declarations are what keep the copies out."
status: stable
tags: [architecture, bundle, dx]
sources:
  - id: root-build-config
    resource: ../../effected.toml
    title: "The kit's build defaults: declarations = modules"
  - id: cli-declarations-test
    resource: ../../packages/cli-kit/__test__/declarations.test.ts
    title: The gates over the built declarations
  - id: cli-boundary-test
    resource: ../../packages/cli-kit/__test__/boundary.test.ts
    title: The self-name rules
  - id: split-declarations-probe
    resource: "Consumer probe over the built dist/prod/npm/pkg/index.d.ts and ui.d.ts, run 2026-10-01 during P4 review"
    title: The probe that found the split declarations
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T00:36:12Z
x-okfit-integrity:
  generated:
    body: af60c773556d8013
  verified:
    by: human:spencer
    at: 2026-12-28T16:40:19Z
    content: b2fe53715ebabcff
verified:
  - by: human:spencer
    at: 2026-10-23T01:00:25Z
  - by: human:spencer
    at: 2026-11-02T17:04:46Z
  - by: human:spencer
    at: 2026-11-08T18:25:54Z
  - by: human:spencer
    at: 2026-12-28T16:40:19Z
---

# The ui declarations reference the root's types by the package's own name

## Context

`CliUi.run`, in `./ui`, names root types in its signature: it fails with
`Cancelled` or `NotInteractive` and requires `CliTheme`.

When this was decided, the build rolled each entrypoint up into one `.d.ts`, and
`./ui` imported those types relatively. The rollup put **copies** of them into
`ui.d.ts`. `Status` has a private member, so a copy is nominally distinct
from the original. A consumer providing the root's `CliTheme` layer could not
then satisfy `CliUi.run`'s requirement: the probe failed with "Types have
separate declarations of a private property 'defs'".[^split-declarations-probe]

Re-exporting the root types from `./ui` did not help, because the copies remained.

## Decision

- **`./ui` names root types through the package's own name**, with
  `import type * as Cli from "@effected/cli-kit"`. `./ui/testing` does the same,
  and also names `./ui`'s types through `@effected/cli-kit/ui`. Values stay
  relative imports, so the runtime graph is unchanged.
- **The build publishes one declaration file per module,** so no entry can hold a
  copy: `CliTheme` is declared in `CliTheme.d.ts` alone. The package takes this
  from [the kit default](per-module-declarations-are-the-kit-default.md) and has
  no `effected.toml` of its own.[^root-build-config] The emitted `ui/CliUi.d.ts`
  imports `../CliTheme.js`: the build follows the package's own name to the
  root's module, so `dtsExternals` has no part in it.
- **No suppression is written for it.** API Extractor still calls a root type
  forgotten when `./ui` names it and does not export it. The build puts that
  message in `issues.json`'s `suppressed` bucket itself, and a type that no
  entry exports still fails under CI.
- **Tests pin the published declarations:**[^cli-declarations-test]
  - a consumer compiled against the built declarations must discharge
    `CliUi.run`'s requirement with the root's `CliTheme` layer, with an
    unprovided control;
  - each type the entries share is declared in one file;
  - the ui entries name no type a consumer cannot import, and every export
    carries a release tag;
  - each built entry must export exactly what its source entrypoint does. This
    is a content check, so a turbo cache replay of the build report cannot turn
    it red.
- **The boundary test holds the self-name rules:**[^cli-boundary-test]
  - ui files name `@effected/cli-kit` through `import type` only;
  - a root module must not import the package's own name at all, which would
    make the root declarations import themselves;
  - the root must never reach `@effected/cli-kit/ui`.

## What the self-name import is still for

With one file per module a relative `import type` would publish the same
declarations. The self-name stays because the boundary test reads it: a ui file
that needs a root type says so in one form, and that form is type-only. Under
`declarations = "rollup"` it would be load-bearing again, together with
`dtsExternals = ["@effected/cli-kit", "@effected/cli-kit/ui"]` and a suppression
scoped to the ui entries, which is how the package was built before.

## Alternatives rejected

- **Type-only re-exports of the root types from `./ui`.** Rejected: the copies
  stay nominally distinct, which is the defect itself.
- **The self-reference in a rollup without `dtsExternals`.** Rejected: the
  rollup inlined the whole root into `ui.d.ts`.
- **Making the root types structurally interchangeable** by dropping private
  members. Rejected: the next private member would split them again.
- **Changing `CliUi.run` to name no root class.** Rejected: it changes the
  specified API.

[^split-declarations-probe]: Consumer probe over the built `index.d.ts` and `ui.d.ts`, 2026-10-01.
[^root-build-config]: `../../effected.toml`
[^cli-declarations-test]: `../../packages/cli-kit/__test__/declarations.test.ts`
[^cli-boundary-test]: `../../packages/cli-kit/__test__/boundary.test.ts`
