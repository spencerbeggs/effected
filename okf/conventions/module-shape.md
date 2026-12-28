---
type: Convention
title: A converted package publishes one namespace per module
description: 'The shape a package takes once its manifest declares "./*": one PascalCase file per module with plain named exports, an index of `export * as X` lines, a subpath per module, and lowercase keys for special entries.'
status: stable
stale_after: "2027-06-28T00:00:00Z"
tags:
  - architecture
  - bundle
  - dx
sources:
  - id: owner-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-27T00:00:00Z"
  - id: module-index
    resource: ../../__test__/module-index.test.ts
  - id: main-entry
    resource: ../../__test__/main-entry-runtime.test.ts
  - id: index-reach
    resource: ../../__test__/index-reach.test.ts
  - id: reach
    resource: ../../__test__/support/reach.ts
  - id: exports-case
    resource: ../../__test__/exports-case.test.ts
  - id: bundle-budgets
    resource: ../../__test__/bundle-budgets.test.ts
  - id: expand-wildcards
    resource: ../../packages/bundler/src/entries/expand-wildcards.ts
  - id: effect-equal
    resource: ../../.repos/effect/packages/effect/src/Equal.ts
  - id: effect-hash
    resource: ../../.repos/effect/packages/effect/src/Hash.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T19:24:10Z
x-okfit-integrity:
  generated:
    body: e971dafbc6b63cea
---

# A converted package publishes one namespace per module

## Rule

A package follows this convention once its source `package.json` declares the
`"./*"` export. Such a package is converted. A package without that key keeps
its present shape until it is converted, and the converted-package gate does
not read it.[^module-index]

The shape is Effect's own: one file per module, `export * as X` in the index,
and a subpath per module.[^owner-ruling] Names inside a module follow the
[naming ruleset](naming-ruleset.md). This page does not repeat them. The ruleset
is a draft awaiting the owner's approval, and no package is converted by it
before then.

### Module files

- Put one module in `src/<Module>.ts`, named in PascalCase. Export its types,
  constructors, combinators, guards, service class, schema classes and errors
  as plain named exports.
- Write free functions. Never write a class that holds only statics, and never
  an object literal that serves as a namespace.
- Declare each function under its public name. Do not define a private local
  and export an alias of it: the declaration then reads
  [`typeof` that local](../gotchas/typeof-local-forgotten-export.md).
- A service is a `Context.Service` class with an empty body. Its layers and
  helpers are exports beside it: `Git.Git`, `Git.layer`, `Git.layerTest`. See
  [services and layers](service-and-layer-standards.md).
- A Schema or Data class stays a class in its module: `SemVer.SemVer`. A
  static that does not need the class becomes a function in the module. A
  static that is bound to the class stays.
- An error lives in the module that raises it and is reached through that
  module's namespace. A name has one home: never export an error both flat and
  through a namespace. The one exception, for an error that `internal/`
  constructs, is in
  [the module layout](module-per-concept-layout.md#the-exception-a-part-that-internal-constructs).
- Put what is not public under `src/internal/`. A public signature never names
  an unexported internal type.

### No computed member keys

A public class has no computed member key, except a property of the global
`Symbol` such as `[Symbol.iterator]`. `Symbol.for(...)` is a call and is not
such a property. esbuild keeps an unused class that has any other computed
key, with everything the class uses. See
[the measurement](../measurements/esbuild-keeps-unused-schema-classes.md).

- Implement `Equal` and `Hash` under their literal keys, `"~effect/Equal"` and
  `"~effect/Hash"`, and declare `implements Equal.Equal` on the class. Those
  strings are the values and the types of `Equal.symbol` and
  `Hash.symbol`.[^effect-equal][^effect-hash] Effect documents the constants,
  not the strings, as the way to write the key. The `implements` clause
  fails the kit's typecheck when it moves to an `effect` that changed the key.
- Attach an inspect method, keyed `Symbol.for("nodejs.util.inspect.custom")`,
  with a mixin applied by a call marked `/* @__PURE__ */`.

### The index and the exports map

`src/index.ts` holds one line per module, sorted by name, and no other export:

```ts
export * as AtomicFile from "./AtomicFile.js";
export * as Walk from "./Walk.js";
```

The manifest declares the wildcard and closes the internals:

```json
{
  "exports": {
    ".": "./src/index.ts",
    "./*": "./src/*.ts",
    "./internal/*": null,
    "./package.json": "./package.json"
  }
}
```

The build writes `"./*"` out as one published key per module
file.[^expand-wildcards]

A module that reaches an optional peer or a heavy dependency is
**subpath-only**. It is published under `./*` and left out of the index, and
nothing the index lists may reach it. `subpathOnlyModules` computes which
modules these are, so there is no list to maintain.[^reach]

### Special entries

A PascalCase key is a module. A lowercase key is a special entry with an
explicit key of its own. If an entry is a module, give it a PascalCase name
under `./*` instead.

- `./testing` holds test doubles, fixtures and test layers that are too heavy
  or too specific to tests for the production module. A small `layerTest`,
  `layerNoop` or `layerMemory` stays on the production module.
- `./node` holds everything that needs the Node runtime: the layers and the
  sync primitives. There is no separate `./node-sync` or `./node-bounded`.
  Modules keep their own names inside it. A module of sync primitives there
  imports no Effect code.
- `./bun` offers everything `./node` does, or does not exist. Code the two
  share is factored inside the package, not into a package of its own.
- `src/index.ts` reaches no Node-only or Bun-only module. The gate's `EXEMPT`
  map names the entries that may, each with its reason.[^main-entry]
- Any other lowercase entry marks a program or asset boundary.

### Spans

A public operation keeps its span, named
`effected.<segment>.<Module>.<operation>`, as the
[observability standards](observability-standards.md) say. The module shape
changes no span name.

## Why

- A consumer that imports one member should ship about that member. A bundler
  drops the unused exports of a module, but keeps every static of a class it
  keeps.
- An unbundled Node consumer has no tree-shaker. A subpath per module lets it
  load one module and not the whole index.
- A reader who knows Effect already knows this shape.

## Not yet decided

Do not settle these in passing. Each needs a decision before the package it
affects is converted.

- **Dotted module file names.** `packages/github-actions/src/BlobStore.s3.ts`
  and `BlobStore.githubCache.ts` cannot be index namespaces, because a
  namespace name holds no dot. The module-list gate does not see them.
- **A guarded lazy `import()`.** Whether it counts as an index reaching a
  dependency. The gate counts it today.[^index-reach]
- **`@effected/config-file`'s codec subpaths.** Whether `./jsonc`, `./yaml` and
  `./toml` stay as special entries or give way to the module subpaths. Either
  way the index never reaches an engine
  ([the codecs decision](../decisions/codecs-are-free-standing-named-exports.md)).
- **A module prefix on types and errors.** The question is open in the
  [naming ruleset](naming-ruleset.md#open-question-module-prefixes-on-types-and-errors).

## Where stated

Root tests, run by `pnpm vitest run --project effected`:

- `__test__/module-index.test.ts`: a converted package's index holds only
  sorted namespace lines, lists every module that is not subpath-only, and its
  manifest closes `./internal/*`.[^module-index]
- `__test__/main-entry-runtime.test.ts`: a main entry reaches no Node-only or
  Bun-only module.[^main-entry]
- `__test__/index-reach.test.ts`: an index reaches no optional peer and no
  heavy dependency.[^index-reach]
- `__test__/exports-case.test.ts`: no two subpaths of a package differ only in
  case.[^exports-case]
- `__test__/effect-subpath-imports.test.ts`: kit source
  [imports Effect modules by subpath](effect-modules-by-subpath.md).

`__test__/bundle-budgets.test.ts` holds four one-member consumers to the sizes
in `lib/configs/bundle-budgets.json`, one per bundler. It measures built
packages, so it runs in the `e2e` tier.[^bundle-budgets]

The main-entry and index-reach gates read every package, converted or not, and
each has a `KNOWN` list of the packages that break it today. Never add to
those lists. No gate checks the rule on computed member keys, or that a module
holds no static-only class. Review holds both.

[^owner-ruling]: conversation with the repository owner, 2026-12-27: the full
    Effect shape, `X.X` names included, with a subpath per module.
[^module-index]: `__test__/module-index.test.ts`: its header and
    `moduleListProblems`.
[^main-entry]: `__test__/main-entry-runtime.test.ts`: its header, `EXEMPT` and
    `KNOWN`.
[^index-reach]: `__test__/index-reach.test.ts`: its header and `KNOWN`.
[^reach]: `__test__/support/reach.ts`: `subpathOnlyModules`, `deniedReach` and
    `HEAVY`.
[^exports-case]: `__test__/exports-case.test.ts`: its header.
[^bundle-budgets]: `__test__/bundle-budgets.test.ts`: its header.
[^expand-wildcards]: `packages/bundler/src/entries/expand-wildcards.ts`:
    `expandWildcardExports`.
[^effect-equal]: `.repos/effect/packages/effect/src/Equal.ts`: `symbol` and the
    `Equal` interface.
[^effect-hash]: `.repos/effect/packages/effect/src/Hash.ts`: `symbol` and the
    `Hash` interface.
