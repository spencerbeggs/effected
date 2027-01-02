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
  - id: owner-layout-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-28T00:00:00Z"
  - id: owner-internal-ruling
    resource: conversation with the repository owner
    author: human:spencer
    last_modified: "2026-12-30T00:00:00Z"
  - id: module-index
    resource: ../../__test__/module-index.test.ts
  - id: main-entry
    resource: ../../__test__/main-entry-runtime.test.ts
  - id: index-reach
    resource: ../../__test__/index-reach.test.ts
  - id: reach
    resource: ../../__test__/support/reach.ts
  - id: special-entries
    resource: ../../__test__/special-entries.test.ts
  - id: module-re-exports
    resource: ../../__test__/module-re-exports.test.ts
  - id: kit-specifiers
    resource: ../../__test__/kit-specifiers.test.ts
  - id: files-pilot
    resource: ../measurements/files-pilot-conversion.md
  - id: exports-case
    resource: ../../__test__/exports-case.test.ts
  - id: bundle-budgets
    resource: ../../__test__/bundle-budgets.test.ts
  - id: span-scanner
    resource: ../../lib/scripts/span-index.ts
  - id: expand-wildcards
    resource: ../../packages/bundler/src/entries/expand-wildcards.ts
  - id: oauth-consumer
    resource: ../../packages/oauth/__test__/integration/built-package.int.test.ts
  - id: effect-equal
    resource: ../../.repos/effect/packages/effect/src/Equal.ts
  - id: effect-hash
    resource: ../../.repos/effect/packages/effect/src/Hash.ts
generated:
  by: "okfit/claude-code"
  at: 2027-01-02T19:52:28Z
x-okfit-integrity:
  generated:
    body: 93870aba66f90aac
  verified:
    by: human:spencer
    at: 2027-01-02T20:43:35Z
    content: 59788c6ccfa8557a
    resources:
      '../../__test__/module-index.test.ts': 86f485f1ae06eebd
      '../../__test__/main-entry-runtime.test.ts': d7e95bcaca8f2d61
      '../../__test__/index-reach.test.ts': 8f4c97c07ea439aa
      '../../__test__/support/reach.ts': b96af8dd81b44c2e
      '../../__test__/special-entries.test.ts': e378d483a0c7c9b6
      '../../__test__/module-re-exports.test.ts': 93c84b9c029c052a
      '../../__test__/kit-specifiers.test.ts': 38b1bffec9c28f61
      '../../__test__/exports-case.test.ts': 0772f486d78cd021
      '../../__test__/bundle-budgets.test.ts': 0909b2705572a37b
      '../../lib/scripts/span-index.ts': 590fc64bafe327fa
      '../../packages/bundler/src/entries/expand-wildcards.ts': d8fe065fbc63a9e7
      '../../packages/oauth/__test__/integration/built-package.int.test.ts': 1db89b58c89c3f2a
verified:
  - by: human:spencer
    at: 2026-12-31T02:18:15Z
  - by: human:spencer
    at: 2027-01-01T21:06:05Z
  - by: human:spencer
    at: 2027-01-02T01:23:24Z
  - by: human:spencer
    at: 2027-01-02T20:43:35Z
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
is stable and conversions follow it.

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
  static that only names the class (`parseResult`, `FromString`, `Order`) becomes
  an export of the module. A static that reads `this` stays, and so do those
  `Schema.Class` supplies, such as `make`: they are reached as
  `SemVer.SemVer.make`.
- An error lives in the module that raises it, or in the package's error module
  when it has one: such a package may keep all its error classes there, as
  `jsonl` does. A caller reaches an error through its module's namespace. A name
  has one home: never export an error both flat and through a namespace.
- A class several modules raise stays where it is declared, in a domain module,
  or in an error module of its own when the package has one. So an error that
  several modules raise may be a module of its own, as `JwtError` and
  `WebhookVerificationError` are. Where `internal/` constructs it, its class is
  declared under `src/internal/` and the module that publishes it re-exports it
  by name.
- Declare a part that `internal/` constructs, such as an error class or a
  result class, under `src/internal/`. The concept's module re-exports it by
  name, so a caller reaches it through that module's
  namespace.[^owner-layout-ruling] A type that `internal/` names may be declared
  there too, and is re-exported the same way.
- A file under `src/internal/` may call a public module's function or yield its
  service key, provided no import cycle results: `jsonl`'s engine calls
  `Envelope` and `Line`, and `spdx`'s parser calls `License`
  predicates.[^owner-internal-ruling] A part that `internal/` constructs is
  still declared under `src/internal/`, as the bullet above says.
- Declare a class that two modules reach into, or build through a function that is
  not public, under `src/internal/`, beside that function. When the
  function needs a `#private` field, a `static {}` block in the class hands it
  over, as in `glob`'s `internal/pattern.ts`. When it only skips validation, no
  such block is needed, as in `jsonc`'s `internal/node.ts`.
- A namespace publishes every export of its module, one tagged `@internal`
  included. Keep such a function under `src/internal/`.
- A module makes no other re-export, and a name has one home: one module
  re-exports it. A file that is neither a module nor an entry file, in any
  folder of `src/`, re-exports nothing.[^module-re-exports]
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

`src/index.ts` holds one line per module and no other export. The lines are in
the order the formatter gives, and no gate checks it:

```ts
export * as AtomicFile from "./AtomicFile.js";
export * as Walk from "./Walk.js";
```

The manifest declares the wildcard and closes the internals:

```json
{
  "exports": {
    ".": "./src/index.ts",
    "./node": "./src/node.ts",
    "./*": "./src/*.ts",
    "./internal/*": null,
    "./package.json": "./package.json"
  }
}
```

The build writes `"./*"` out as one published key per module file: each file
directly in `src/` that starts with an uppercase letter.[^expand-wildcards]
Name such a file with letters and digits only, so that its name can be a
namespace. A path with a folder in it, such as `@effected/x/sub/Foo`, resolves
in the workspace and is never published, so do not import one.

No key publishes a file of `src/internal/`. A key more specific than
`"./internal/*": null` wins over it, so an added `"./internal/parts"` or
`"./parts"` would reopen what the null key closes.[^module-index] When a
consumer cannot name an internal type, re-export the type from its concept's
module instead.

Give a module file no explicit key but its own name. The build publishes a file
an explicit key names under that key alone, so `"./foo": "./src/Foo.ts"` takes
`./Foo` away.

A module that reaches an optional peer or a heavy dependency is
**subpath-only**. It is published under `./*` and left out of the index, and
nothing the index lists may reach it. `subpathOnlyModules` computes which
modules these are, so there is no list to maintain.[^reach] A guarded lazy
`import()` counts as reach, so a module that lazy-loads an optional peer or a
heavy dependency is subpath-only.[^owner-layout-ruling][^index-reach]
A large module of the package's own is not: `schema-org`'s `Conformance` and
`Vocabulary` reach a generated table and are index modules, and a consumer that
must not load the table imports `@effected/schema-org/JsonLdDocument`.

Kit source imports a converted kit package by module subpath, never through its
index:[^owner-layout-ruling]

```ts
import * as AtomicFile from "@effected/files/AtomicFile";
```

A module behind a special entry has no subpath. Import its namespace from the
entry: `import { NodeJournalWatcher } from "@effected/jsonl/node"`. The
workspace link resolves `@effected/jsonl/node/NodeJournalWatcher` too, and an
installed copy does not.[^kit-specifiers]

### Special entries

A PascalCase key is a module. A lowercase key is a special entry with an
explicit key of its own. If an entry is a module, give it a PascalCase name
under `./*` instead.

The files behind `./node`, `./bun` and `./testing` sit in a folder of the same
name, `src/node/<Module>.ts`, and the entry file, `src/node.ts`, lists each one
with a namespace line:[^owner-layout-ruling][^special-entries]

```ts
export * as NodeGit from "./node/NodeGit.js";
```

A module in `src/node/` that binds a main-entry module to Node takes the prefix.
It may supply the runtime layer of a service, as `NodeGit` does beside `Git`
(and `BunGit` in `src/bun/`), or the port or host a main module's sync functions
take, as `walker`'s `NodeSyncPort` does beside `SyncPort` and `commands`'
`NodeRunOnce` beside `RunOnce`. A module that exists only there keeps its own
name, as `commands`' `ModuleResolver` does. No module in `src/node/` or
`src/bun/` shares a name with a module in `src/`.[^owner-layout-ruling]

Such a folder holds its modules, each named in PascalCase, and an `internal/`
folder for what they share. It holds no other source file and no other
folder.[^special-entries]

Nothing else in `src/`, in any folder, imports a special entry file or anything
behind one, by path or by the package's own name. A type-only import is erased
and does not count.[^special-entries]

- `./testing` holds test doubles, fixtures and test layers that are too heavy
  or too specific to tests for the production module. A small `layerTest`,
  `layerNoop` or `layerMemory` stays on the production module.
- A type that only a special entry names can stop a consumer that emits
  declarations. This holds for a class and for an interface. When the consumer
  exports a value whose inferred type names it, in a file that does not import
  its namespace, TypeScript fails with TS2883. The cause is that a special entry exports namespaces only and its
  per-module files have no key in the export map, so the compiler has no path to
  write. There are two remedies:[^oauth-consumer]
  - Import the entry as one namespace and use it:
    `import * as OAuthNode from "@effected/oauth/node"`, then
    `OAuthNode.Session.make(...)`. Every type then has a name in the file, and
    the export needs no annotation.
  - Annotate the export with the type, its namespace imported from that entry. A
    namespace that is imported and not used is no fix, because `noUnusedLocals`
    rejects it.

  `lsp`'s `LspTestError.LspTestError` from `./testing` is such a type, and so
  is every type behind `oauth`'s `./node`. The package's skill page and its
  ledger entry say so.
- `./node` holds everything that needs the Node runtime: the layers and the
  sync primitives. There is no separate `./node-sync`. The one
  exception is `@effected/commands`' `./node-bounded`, a flat entry with one
  function, `runBounded`. It must load without importing Effect, for a plain
  Node program, and `./node` cannot promise that: an import of `./node` loads
  every module behind it, and some of them are Effect code. So the entry stays
  on its own and imports nothing from `src/node/`
  ([the decision](../decisions/commands-node-bounded-entry.md)). A module of sync
  primitives in `./node` loads Effect code only where it also exports a layer,
  or uses a main module that needs it, as `commands`' `NodeRunOnce` does.
- `./bun` offers everything `./node` does, or does not exist. Code the two
  share is factored inside the package, not into a package of its own.
- `src/index.ts` reaches no Node-only or Bun-only module. The gate's `EXEMPT`
  map names the main entries that may, each with its reason. A third-party
  package known to load Node modules is denied by name, in
  `NODE_ONLY_PACKAGES`, because the walk does not enter a third-party
  package.[^main-entry]
- No source file imports a module a sibling keeps unpublished, such as one
  closed by `"./internal/*": null`, not even for its types. The workspace link
  resolves it, and an installed copy does not.[^kit-specifiers]
- Any other lowercase entry marks a program or asset boundary.

### Spans

A public operation keeps its span, named
`effected.<segment>.<Module>.<operation>`, as the
[observability standards](observability-standards.md) say. `<Module>` and
`<operation>` are the names in the code when the span was added. A conversion
changes no span name, even when the module that emits the span moves or is
renamed, or the function is: `ImageFacts.decode` in `@effected/images` keeps
`effected.images.ImageFacts.fromBytes`. Dashboards and alerts query the name. Renaming a span is a separate,
deliberate change with its own ledger entry.

## Why

- A consumer that imports one member should ship about that member. A bundler
  drops the unused exports of a module, but keeps every static of a class it
  keeps. Rolldown drops them through the index too. esbuild does so only when
  the consumer imports the module subpath.[^files-pilot]
- An unbundled Node consumer has no tree-shaker. A subpath per module lets it
  load one module and not the whole index.
- A reader who knows Effect already knows this shape.

## Decided for a later conversion

Each of these is decided and applies when the package it names is
converted.[^owner-layout-ruling]

- **`@effected/github-actions`.** `BlobStore.s3.ts` and
  `BlobStore.githubCache.ts` become `BlobStoreS3` and `BlobStoreGithubCache`,
  both subpath-only. A namespace name holds no dot.
- **`@effected/config-file`.** The `./jsonc`, `./yaml` and `./toml` entries
  retire. The codecs become the subpath-only modules `JsoncCodec`, `YamlCodec`
  and `TomlCodec`, so the index still never reaches an engine
  ([the codecs decision](../decisions/codecs-are-free-standing-named-exports.md)).

## Where stated

Root tests, run by `pnpm vitest run --project effected`:

- `__test__/module-index.test.ts`: a converted package's `src/index.ts` holds
  only namespace lines and lists every module that is not subpath-only, each
  published file has a name a namespace can have, the manifest closes
  `./internal/*`, no other key publishes a file of `src/internal/`, and the
  `"./*"` value is `./src/*.ts` or `./src/*.tsx`.[^module-index]
- `__test__/special-entries.test.ts`: in a converted package, each of `./node`,
  `./bun` and `./testing` is the file `src/<entry>.ts`, holds only
  `export * as` lines and lists exactly the modules of its folder. No module in
  `src/node/` or `src/bun/` has the name of a module in `src/`. Where both
  entries exist, each module `./node` lists has a twin in `./bun`, under the
  same name or with `Bun` for `Node`. An entry's folder holds nothing but module
  files and `internal/`. No other file under `src/` imports an entry file or a
  path behind one, type-only imports aside, whether or not the manifest has the
  entry's key. No export key but an entry's own publishes the entry's file or a
  file of its folder, whether or not the manifest has the entry's key. No
  `./node-*` or `./bun-*` key publishes anything unless the gate's
  `KEPT_ENTRIES` map names it with a reason. The map holds `@effected/commands`'
  `./node-bounded` alone, and an exception no converted package uses
  fails.[^special-entries]
- `__test__/module-re-exports.test.ts`: in a converted package, a module file
  re-exports only named parts of its own `src/internal/`, with no star
  re-export. Every other file under `src/` re-exports nothing, `internal/`
  included, and a declaration is re-exported by one module. Besides
  `export … from` and an exported import, a re-export is an `export default` of
  an imported name or namespace, an `export import` alias of one, and an
  `export const { … }` that takes a namespace import apart. The only files not
  read are the entry files: the one the `"."` key names, and each special
  entry's file that its own key names. A file another lowercase key names is
  held like any other.[^module-re-exports]
- `__test__/kit-specifiers.test.ts`: in every package, converted or not, an
  `@effected/` specifier in any file under `src/` names something the target
  package publishes, type-only imports included. A target in the `exports` map
  may be a conditions object, read through `import`, then `default`. No package
  names another that is never published, one that is `private` without public
  `publishConfig.access`. The one exception is `@effected/plugin` naming
  `@effected/testing`, which it inlines into its own build.[^kit-specifiers]
- `__test__/main-entry-runtime.test.ts`: a main entry reaches no Node-only or
  Bun-only module, and no sibling module that its package does not
  publish.[^main-entry]
- `__test__/index-reach.test.ts`: an index reaches no optional peer and no
  heavy dependency.[^index-reach]
- `__test__/exports-case.test.ts`: no two subpaths of a package differ only in
  case, and a converted package gives a module file no explicit key but its own
  name.[^exports-case]
- `__test__/effect-subpath-imports.test.ts`: kit source
  [imports Effect modules by subpath](effect-modules-by-subpath.md).

`pnpm spans:check` holds one form of the subpath rule: the type of an instrument
family is written through a namespace import of its kit module's subpath, as in
`satisfies HttpMetrics.Instruments`. A bare imported type is a
violation.[^span-scanner]

`__test__/bundle-budgets.test.ts` holds a set of one-member consumers to the
sizes in `lib/configs/bundle-budgets.json`, one per bundler. An entry's `absent`
lists strings of code the member does not use, which the bundle must not hold
and the built package must. It measures built packages, so it runs in the `e2e`
tier.[^bundle-budgets]

The re-export gate reads tokens, not types, and these spellings pass it today.
None is allowed, and review looks for them:[^module-re-exports]

- An imported name in parentheses: `export default (Walk)` and
  `export const { walk } = (Walk)`.
- A pattern after the first declarator: `export const a = 1, { walk } = Walk`.
- A default export of a member or of a spread: `export default Walk.walk` and
  `export default { ...Walk }`.
- A constant that holds an import: `export const walk = Walk.walk`,
  `export const All = Walk` and `export const All = { ...Walk }`.
- `export declare const { walk }: typeof Walk`, and
  `export declare const walk: typeof Walk.walk`.
- An alias exported on its own line: `import All = Walk; export { All }`.
- A bare `require`: `export const All = require("./Walk.js")`.
- An awaited import: `export const { walk } = await import("./Walk.js")`.

The kit-specifier gate does not read a bare `require("@effected/x/Y")` or a
`declare module "@effected/x/Y"`.[^kit-specifiers]

The main-entry and index-reach gates read every package, converted or not, and
each has a `KNOWN` list of the packages that break it today. Never add to
those lists. The gates call a package converted when its manifest has the
`"./*"` key.

No gate checks these rules. Review holds them:

- A public class has no computed member key.
- A module holds no static-only class and no namespace object.
- A module does not pass on another module's member in one of the spellings the
  re-export gate does not read, listed above. A name has one home. A type
  alias such as `export type W = Walk.W` is not checked either: it is how a
  module names a part's type.
- What a subpath-only module or a special entry reaches in Node or Bun. The
  runtime gate walks main entries only, so a green run says nothing of the
  others.
- Each function is declared under its public name.
- Names follow the [naming ruleset](naming-ruleset.md).
- Kit source imports a converted kit package by module subpath. The span
  scanner checks the type of an instrument family and nothing else.
- A module behind `./node` or `./bun` that binds a main-entry module to its
  runtime takes the prefix.
- A module file name does not collide with an export of Effect's root, unless
  the naming ruleset exempts it.
- `./bun` offers every member `./node` does. The special-entry gate compares
  module names only.

[^owner-ruling]: conversation with the repository owner, 2026-12-27: the full
    Effect shape, `X.X` names included, with a subpath per module.
[^owner-layout-ruling]: conversation with the repository owner, 2026-12-28: the
    layout of special entries, the parts `internal/` constructs, reach through a
    lazy import, imports between kit packages, and the two later conversions.
[^owner-internal-ruling]: conversation with the repository owner, 2026-12-30:
    what a file under `src/internal/` may use of a public module, and where an
    error raised by several modules lives.
[^special-entries]: `__test__/special-entries.test.ts` and
    `__test__/support/special-entries.ts`: `specialEntryProblems`,
    `KEPT_ENTRIES` and `staleKeptEntries`.
[^module-re-exports]: `__test__/module-re-exports.test.ts` and
    `__test__/support/re-exports.ts`: `reExportProblems`.
[^kit-specifiers]: `__test__/kit-specifiers.test.ts` and
    `__test__/support/reach.ts`: `kitSpecifierProblems`.
[^files-pilot]: [The pilot's measurement](../measurements/files-pilot-conversion.md):
    its results and the esbuild reproduction.
[^module-index]: `__test__/module-index.test.ts`: its header and
    `moduleListProblems`.
[^main-entry]: `__test__/main-entry-runtime.test.ts`: its header, `EXEMPT` and
    `KNOWN`.
[^index-reach]: `__test__/index-reach.test.ts`: its header and `KNOWN`.
[^reach]: `__test__/support/reach.ts`: `subpathOnlyModules`, `deniedReach` and
    `HEAVY`.
[^exports-case]: `__test__/exports-case.test.ts`: its header.
[^bundle-budgets]: `__test__/bundle-budgets.test.ts`: its header.
[^span-scanner]: `lib/scripts/span-index.ts`: `resolveFamilies`.
[^expand-wildcards]: `packages/bundler/src/entries/expand-wildcards.ts`:
    `expandWildcardExports`.
[^oauth-consumer]: `packages/oauth/__test__/integration/built-package.int.test.ts`
    and its fixture `consumer`: `fromNodeNamespace.ts` has no annotation,
    `fromNode.ts` has one, and the files of `unannotated/` fail with TS2883.
[^effect-equal]: `.repos/effect/packages/effect/src/Equal.ts`: `symbol` and the
    `Equal` interface.
[^effect-hash]: `.repos/effect/packages/effect/src/Hash.ts`: `symbol` and the
    `Hash` interface.
