---
type: Gotcha
title: A new path into the stringifier that skips the shared adapter silently drops options
description: "@effected/yaml maps its stringify options onto the engine's record in one function; a call that builds the record by hand compiles clean and drops what it leaves out."
resource: ../../packages/yaml/src/internal/yamlOptions.ts
status: stable
stale_after: 2027-03-13T00:00:00Z
tags: [architecture, dx]
generated:
  by: "okfit/claude-code"
  at: 2026-12-30T14:09:37Z
x-okfit-integrity:
  generated:
    body: ef114d8439179a5c
---

# A new path into the stringifier that skips the shared adapter silently drops options

## What a reader sees

A contributor adds a call to `stringifyValue` or `stringifyDocument` and
builds its options record by hand, with the fields that call needs. It
compiles, because every field of `StringifyOptionsInput` is optional, and
the tests of that call pass.

## What they would wrongly conclude

That every option a caller sets reaches the engine from there. A field left
out of the hand-built record is dropped with no error and no warning: the
document path once dropped `quoteStyle` this way, and wrote single quotes
whatever the caller asked for.

## What is actually true

`toStringifyInput` in `src/internal/yamlOptions.ts` is the one adapter from
`Yaml.StringifyOptions` to the engine's record. `Yaml.ts`,
`internal/yamlDocument.ts` and `YamlFormat.ts` all call it. Its record
satisfies `Record<keyof StringifyOptions, unknown>`, so an option added to
the class and not forwarded there does not compile.

The compiler does not check a record built past it. A path that needs
an engine-only field, as `modify` needs `inFlow`, spreads the adapter's result
and adds the field.

## The check

`grep` for `stringifyValue(` and `stringifyDocument(` across `src/`: each call
takes `toStringifyInput(options)`, or a spread of it. The node-path test under
`quoteStyle: "double"` pins the case that went wrong.
