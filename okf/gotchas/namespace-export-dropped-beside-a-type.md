---
type: Gotcha
title: "A namespace export disappears from a rolled-up declaration file when the entry also exports a type of its name"
description: "With declarations = \"rollup\", an entry that holds export * as X beside export type X typechecks from source and builds with no error, but the built .d.ts keeps the type alone, so a consumer's X.member fails with TS2693; export a plain object of the functions instead and compile a consumer against the built file."
status: draft
stale_after: "2027-06-30T00:00:00Z"
tags:
  - bundle
  - dx
  - compat
sources:
  - id: plugin-join
    resource: ../../packages/plugin/src/schemastore.ts
  - id: built-config
    resource: ../../packages/plugin/__test__/built-config.test.ts
  - id: probe
    resource: local run of rolldown 1.6.0 with rolldown-plugin-dts 0.31.3 over two declaration files
    last_modified: "2027-01-01T00:00:00Z"
generated:
  by: okfit/claude-code
  at: 2027-01-02T00:48:45Z
x-okfit-integrity:
  generated:
    body: f8e250ea9ef8c527
---

# A namespace export disappears from a rolled-up declaration file when the entry also exports a type of its name

## What a reader sees

An entry of a package that sets `declarations = "rollup"` holds both of these,
so that `X` is a namespace and a type:

```ts
export * as X from "./X.js";
export type X = Readonly<Record<never, never>>;
```

The source typechecks, the package's tests pass and the build reports nothing. A
consumer of the built package gets
`TS2693: 'X' only refers to a type, but is being used as a value here`.

## What a reader wrongly concludes

That the consumer imported it with `import type`, or that the package is right
because it typechecks and its tests pass. Those read the source, where the
namespace and the type live side by side.

## What is actually true

The declaration bundler, rolldown with `rolldown-plugin-dts`, writes the type and
leaves the namespace out. With the namespace line alone, the same run writes the
namespace.[^probe] It was met in `@effected/plugin`, which keeps flat names over
`@effected/schemastore`'s modules and wanted `DriftPolicy` to stay a type as well.
A package on the kit's default, one declaration file per module, has no rollup and
does not meet it.

## The rule

- In a rolled-up package, never export a namespace beside a type of its name.
  Export a plain object that holds the module's functions, each with its signature
  written out, and the type beside it, as `packages/plugin/src/schemastore.ts`
  does for `DriftPolicy`, `KeywordFamilies` and `SchemaVersioning`.[^plugin-join]
- Pin it with a test that compiles a consumer's file against the **built**
  declarations with `skipLibCheck` off, as the plugin's `built-config.test.ts`
  does.[^built-config] A test over the source cannot see it.

See also [the conversion runbook](../runbooks/convert-a-package.md#what-conversions-found)
for the join itself.

[^probe]: `rolldown` 1.6.0 and `rolldown-plugin-dts` 0.31.3 as `packages/bundler`
    resolves them, with `dts({ dtsInput: true })`, over an entry with the namespace
    line alone and one with both lines, 2027-01-01. The second output was the type
    and nothing else, with no warning about the loss.
[^plugin-join]: `packages/plugin/src/schemastore.ts`: the constants and the types
    of the same names.
[^built-config]: `packages/plugin/__test__/built-config.test.ts`.
