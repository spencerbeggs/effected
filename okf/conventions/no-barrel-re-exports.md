---
type: Convention
title: Only entry files re-export; never a barrel or a namespace object literal
description: 'Restrict re-exports to src/index.ts and published subpath entries, which re-export modules as `export * as X` lines, plus a converted module''s named re-export of its own internal parts; implementations are never collected into one object literal.'
status: stable
stale_after: "2027-03-13T00:00:00Z"
tags:
  - architecture
  - bundle
sources:
  - id: config-file-index
    resource: ../../packages/config-file/src/index.ts
  - id: config-file-codec
    resource: ../../packages/config-file/src/ConfigCodec.ts
  - id: module-index
    resource: ../../__test__/module-index.test.ts
  - id: index-reach
    resource: ../../__test__/index-reach.test.ts
  - id: special-entries
    resource: ../../__test__/special-entries.test.ts
  - id: files-pilot
    resource: ../measurements/files-pilot-conversion.md
  - id: module-re-exports
    resource: ../../__test__/module-re-exports.test.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T23:24:56Z
x-okfit-integrity:
  generated:
    body: 3cb5e1f6188b10c1
---

# Only entry files re-export; never a barrel or a namespace object literal

## Rule

Only an entry file may re-export: `src/index.ts` and any published subpath entry. It
holds `export * as X from "./X.js"` lines, one per module, and no other
re-export. Every other module imports the values and types it uses from the
module that defines them. Never write an intermediate barrel file, an
`export * from` facade, or a re-export of a dependency's surface.

A converted package has one other case. A module file re-exports, by name, a
part of its own package's `src/internal/` that `internal/` constructs, so the
part is reached through the module's namespace. A declaration is re-exported by
one module, and any other file re-exports nothing, in `internal/` or in a folder
of its own.

Three root tests hold this in a converted package:

- `__test__/module-index.test.ts`: `src/index.ts` holds only namespace
  lines.[^module-index]
- `__test__/special-entries.test.ts`: `src/node.ts`, `src/bun.ts` and
  `src/testing.ts` hold only `export * as` lines.[^special-entries]
- `__test__/module-re-exports.test.ts`: a module file re-exports only named
  parts of its own `src/internal/`, with no star re-export, and a file that is
  neither a module nor an entry file re-exports nothing.[^module-re-exports]

Review holds any other entry file, and what a re-exported part may be. The rest
of the shape is in [the module shape](module-shape.md).

A package whose `package.json` has no `"./*"` export is not converted: its
entry files still re-export by name, and it keeps its static-class and
`as const` containers until it is.

## `export * as X` is not a namespace object

`export * as X from "./X.js"` names a module, and it is the form an entry file
uses. Rolldown sees through it and keeps only the members a consumer uses.
esbuild keeps every member of a namespace it reaches this way, and drops the
unused ones only when the consumer imports the module by its
subpath.[^files-pilot]

`export const Codecs = { json, jsonc, yaml, toml }` is an object literal. It is
a **single live binding**: a consumer that names it at all can reach every
member, so every member's whole module graph stays in the bundle. Nothing
reports this. There is no error and no warning, only a bundle that carries
engines the consumer never named.

Never collect implementations into an object literal, a record, a map or a
class of statics. A value that implements an interface, such as a codec or a
port, is not a namespace and may be an object.

## The worked example: config-file's four codecs

`@effected/config-file` holds every config codec, but the `jsonc`, `yaml`
and `toml` format packages stay independent, and the four codecs
(`JsonCodec`, `JsoncCodec`, `YamlCodec`, `TomlCodec`) are separate exports,
one per module, never collected into an object.[^config-file-index] The root
`src/index.ts` exports `JsonCodec`. `JsoncCodec`, `YamlCodec` and `TomlCodec`
each sit behind a subpath of their own, so a consumer installs only the engine
it names. `ConfigCodec` is the interface only; no runtime value groups the four
implementations.[^config-file-codec]

The index never names the three engine codecs, as a namespace or otherwise.
Their engines are optional peers, and an index that reaches an optional peer
breaks every consumer that did not install it.
`__test__/index-reach.test.ts` fails on it.[^index-reach]

## An index costs an unbundled consumer the whole package

An unbundled Node consumer has no tree-shaker. Importing one binding from
`src/index.ts` evaluates every module the index names, and `"sideEffects":
false` does not change that. The answer is the subpath each module has under
`"./*"`: import the module by its subpath and only its own graph loads.

## Why

A blanket re-export facade creates a phantom dependency that nothing in `src/`
uses. Wiring modules through the entry file ties module load order to it, which
forces `sideEffects` declarations and deep imports on consumers. The object
literal fails without a message, so it is found only when someone measures a
bundle.

[^config-file-index]: `packages/config-file/src/index.ts` exports
    `JsonCodec`; `src/jsonc.ts`, `src/yaml.ts` and `src/toml.ts` each
    export one of the other three, a separate named binding per entry.
[^config-file-codec]: `packages/config-file/src/ConfigCodec.ts`: the four
    codecs "are free-standing named exports, one per module."
[^module-index]: `__test__/module-index.test.ts`: its header and
    `moduleListProblems`.
[^files-pilot]: [The pilot's measurement](../measurements/files-pilot-conversion.md):
    its results and the esbuild reproduction.
[^index-reach]: `__test__/index-reach.test.ts`: its header.
[^special-entries]: `__test__/special-entries.test.ts`: its header, and
    `specialEntryProblems` in `__test__/support/special-entries.ts`.
[^module-re-exports]: `__test__/module-re-exports.test.ts`: its header, and
    `reExportProblems` in `__test__/support/re-exports.ts`.
