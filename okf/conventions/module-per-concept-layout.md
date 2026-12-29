---
type: Convention
title: Module layout is module-per-concept, not kind-based folders
description: Structure every package's src/ as one file per public concept rather than as errors/, schemas/, services/, layers/ folders.
status: stable
stale_after: "2027-03-13T00:00:00Z"
tags:
  - architecture
  - dx
sources:
  - id: config-file-src
    resource: ../../packages/config-file/src
  - id: memfs-fs
    resource: ../../packages/memfs/src/MemoryFileSystem.ts
  - id: checkout-error
    resource: ../../packages/github-actions/src/CheckoutError.ts
  - id: import-cycles-test
    resource: ../../__test__/import-cycles.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-29T02:59:23Z
x-okfit-integrity:
  generated:
    body: e132993b0654f396
---

# Module layout is module-per-concept, not kind-based folders

Every `@effected/*` package structures `src/` around one file per public
concept, never around a kind of artifact. Kind-based folders — `errors/`,
`schemas/`, `services/`, `layers/`, `utils/` — scatter one concept's parts
across several directories and force verbose disambiguation suffixes to
tell the pieces apart once they are separated.

## The layout

- `src/index.ts` — the public surface, `export * as X` lines only. See
  [no barrel re-exports](no-barrel-re-exports.md) for what may not live
  there.
- `src/<Concept>.ts` — one PascalCase file per public concept (for example
  `SemVer.ts`, `Range.ts`, `ConfigCodec.ts`). The file owns everything that
  concept needs, as plain named exports: its `Schema.Class` domain
  model(s), the functions over them, the `Schema.TaggedError`s that concept
  raises, and, when the concept is a service, the `Context.Service` class
  with its layer(s) beside it.[^config-file-src] What each export looks like
  is in [the module shape](module-shape.md).
- `src/internal/` — private implementation helpers, never exported from
  `index.ts`.

A package whose `package.json` has no `"./*"` export is not converted: it has
the same files, but its index re-exports by name and its functions and layers
are statics of a class until it is.

`@effected/config-file`'s `src/` is a working example of the shape at
scale: `ConfigFile.ts`, `ConfigCodec.ts`, `ConfigResolver.ts`,
`ConfigMigration.ts`, `ConfigEvent.ts` and the four codec files each own
their own errors and, where relevant, their own service and layer,
alongside `internal/` for what none of that is public.

## The exception: a part that `internal/` constructs

A converted package declares such a part under `src/internal/`, and the
concept's module re-exports it by name, as
[the module shape](module-shape.md#module-files) says. It has no part file
beside the concept. The rest of this section applies to a package that is not
converted.

When a module under `src/internal/` builds one of a concept's errors or its
result, and the concept's file imports that module, keeping the class in the
concept's file is an import cycle. The root `__test__/import-cycles.test.ts`
fails on it.[^import-cycles-test] The rule is in
[the testing standards](testing-standards.md#no-packages-modules-import-in-a-cycle).

In that case, and only then, move the parts `internal/` constructs into files of
their own beside the concept:

- `src/<Concept>Error.ts` holds the concept's errors, all of them together.
- `src/<Concept>Result.ts`, or a file named for the model, holds a result or
  model class that `internal/` constructs.

`@effected/github-actions`' `Checkout` is the example: `Checkout.ts` keeps the
service and its layers, `CheckoutError.ts` the errors and `CheckoutResult.ts`
the result, which the modules under `internal/checkout/` import.[^checkout-error]
Each new file still sits directly under `src/`, named for its concept, and
`index.ts` re-exports it. A type that `internal/` only names needs no move:
`import type` is not an edge.

## Why the file name carries the API name

The file name IS the public name it exports, which eliminates the
disambiguation suffixes a kind-based layout forces once the parts of one
concept are separated into different folders — no `SemVerParserLive.ts`,
no one-class `InvalidVersionError.ts` file (the exception above aside), and no
`utils/` folder. A free function belongs in the module of the concept it works
on, not in a folder named for being a helper. `@effected/memfs`'s `MemoryFileSystem.ts` shows the same
discipline for a service: the class, its errors, and its several layer
constructors (`layer`, `layerWith`, `makeHandle`, and others) all live in the one
file the concept is named for.[^memfs-fs]

## Never author a new kind-based folder

Adding an `errors/`, `schemas/`, `services/` or `layers/` folder to a
package's `src/` is a regression to the superseded layout, even if the
new folder holds only one file today. Put the new concept's file directly
under `src/` instead, named for the concept, and let it own its own
errors and layer.

[^config-file-src]: `packages/config-file/src/` — `ConfigCodec.ts`,
    `ConfigEvent.ts`, `ConfigFile.ts`, `ConfigResolver.ts`, the four
    codec modules.
[^memfs-fs]: `packages/memfs/src/MemoryFileSystem.ts` — the module, its
    errors, and its `layer`/`layerWith` family in one module.
[^checkout-error]: `packages/github-actions/src/CheckoutError.ts` and
    `CheckoutResult.ts` — imported by `internal/checkout/source.ts`,
    `settings.ts`, `refs.ts` and others.
[^import-cycles-test]: `__test__/import-cycles.test.ts` — the scan for cycles
    of runtime imports in each `packages/*/src`.
