---
type: Gotcha
title: A package that names its own root types once showed one warning or none, until the bundler resolved the self-reference to declarations
description: "Deprecated: @savvy-web/tsdown-plugins 2.10.0 maps a package's own export specifiers to its built declarations in the second API Extractor pass, so images, cli and jsonl no longer hit ae-wrong-input-file-type or a filtered crash; a clean issues.json from that pass is a checked result, and per-module declarations, the kit default, have no second pass at all."
status: deprecated
resource: ../../packages/images/dist/prod/issues.json
stale_after: 2027-04-09T00:00:00Z
tags:
  - dx
  - ci
sources:
  - id: issues
    resource: ../../packages/images/dist/prod/issues.json
    title: "Produced by the bundler build, not a file in version control"
  - id: tsdown-plugins
    resource: "npm:@savvy-web/tsdown-plugins@2.10.0"
    title: "meta/api-extractor.js gives the second pass selfReferencePaths, mapping the package's export specifiers to its declaration files"
  - id: root-build-config
    resource: ../../effected.toml
    title: "The kit's build defaults: declarations = modules"
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T00:36:12Z
x-okfit-integrity:
  generated:
    body: e188437bc5071556
---

# A package that names its own root types once showed one warning or none, until the bundler resolved the self-reference to declarations

## Status

Deprecated: the trap is fixed upstream and the kit carries no workaround for
it. `@savvy-web/tsdown-plugins` 2.10.0 gives the second API Extractor pass a
`paths` mapping from the package's own export specifiers to its built
declaration files, so a type-only self-reference such as
`import type * as Jsonl from "@effected/jsonl"` resolves to declarations, not
to `src`.[^tsdown-plugins] A forced build of `images` reports 0 warnings and no
`ae-wrong-input-file-type`.[^issues]

## What still holds

Only a build with rolled-up declarations has a second pass, and there it still
reports every root type a self-referencing entry names as `ae-forgotten-export`
against that entry, so such a package keeps one narrow suppression scoped to its
non-root entry points. A kit package has neither: under [per-module
declarations](../decisions/per-module-declarations-are-the-kit-default.md) API
Extractor runs once per surface over the published files, and no kit package
carries that suppression.[^root-build-config]

## What to do

Nothing in the kit. For a package that sets `declarations = "rollup"`: if a
second entry point's `issues.json` stays clean while its suppression pattern is
emptied, the pass has stopped running again, so re-check the bundler before
trusting the gate.

[^issues]: `packages/images/dist/prod/issues.json`, produced by the bundler
    build, not a file in version control.
[^tsdown-plugins]: `npm:@savvy-web/tsdown-plugins@2.10.0`, `meta/api-extractor.js`.
[^root-build-config]: `effected.toml`, the workspace root's
    `[package.build]` table.
