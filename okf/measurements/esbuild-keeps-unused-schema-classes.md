---
type: Measurement
title: esbuild keeps an unused class when a member's key is computed, and the wrap rule set for the pure-call pass does not free semver's classes
description: "Measured 2026-12-28 on the built @effected/semver: esbuild 0.28.2 keeps the unused InvalidVersionError only because SemVer and Comparator, which it cannot drop, still use it; what holds them is a computed member key such as [Equal.symbol], not the extends call. The unused classes cost one consumer 33 KB minified under esbuild and nothing under rolldown."
status: stable
stale_after: 2027-06-28T00:00:00Z
tags:
  - bundle
sources:
  - id: local-probe
    resource: local esbuild and rolldown bundles of the built semver package, of hand-edited copies of it and of one-class modules, one machine
    last_modified: 2026-12-28T00:00:00Z
  - id: esbuild-source
    resource: https://github.com/evanw/esbuild/blob/v0.28.2/internal/js_ast/js_ast_helpers.go
  - id: esbuild-globals
    resource: https://github.com/evanw/esbuild/blob/v0.28.2/internal/config/globals.go
  - id: esbuild-docs
    resource: https://esbuild.github.io/api/#tree-shaking-and-side-effects
  - id: pure-calls
    resource: ../../packages/bundler/src/passes/pure-calls-plugin.ts
generated:
  by: "okfit/claude-code"
  at: 2026-12-28T19:24:10Z
x-okfit-integrity:
  generated:
    body: 2aef14641c8f3af7
---

# esbuild keeps an unused class when a member's key is computed, and the wrap rule set for the pure-call pass does not free semver's classes

## Inputs

The built `@effected/semver` (`dist/prod/npm/pkg`), whose source imports Effect by subpath and whose calls carry [the pure marks](../modules/bundler.md#pure-marks-on-the-published-javascript).[^pure-calls] Effect 4.2.2, esbuild 0.28.2, rolldown 1.6.0, measured 2026-12-28.[^local-probe]

## Method

- **The package.** Four consumers, each importing one member, were bundled as ESM for Node with Effect included, minified and not.
- **Each statement alone.** Every top-level statement of the built modules went through esbuild on its own, with everything it reads imported. Each member of a kept class was then tried in a class of its own.
- **Each form alone.** One unused class per emitted form, in a module that another export keeps in the bundle, with Effect external.
- **Edited copies.** The built modules were changed by hand and the four consumers bundled again: once with the computed members deleted, as the control, and once per candidate form.

## Results

### The cause

A consumer of `InvalidComparatorError` still holds `InvalidVersionError` under esbuild, minified or not, and does not under rolldown. **`InvalidVersionError` itself is not the problem.** Alone, esbuild drops it. It stays because `SemVer` and `Comparator` stay and their methods use it.

esbuild keeps `SemVer`, `Comparator`, `Range` and `VersionSpecifier` for their computed member keys: `[Equal.symbol]`, `[Hash.symbol]` and `[Symbol.for("nodejs.util.inspect.custom")]`. Deleting those six members is enough for the consumer to lose `InvalidVersionError`.

The rule is in esbuild's `ClassCanBeRemovedIfUnused`. A class with a computed key is kept unless the key is a primitive literal or a property of the global `Symbol`, such as `Symbol.iterator`.[^esbuild-source] The function never asks whether the key expression is itself removable, so a pure mark on `Symbol.for(...)` or a `const` holding the symbol changes nothing. The documentation lists `{ [x]: x }` among the things it does not consider free of side effects.[^esbuild-docs]

### What each form keeps

`@` stands for `/* @__PURE__ */`. Each class is unused.

| Emitted form | esbuild | esbuild minified | rolldown | rolldown minified |
| --- | --- | --- | --- | --- |
| `var X = class extends @f() {}` | dropped | dropped | dropped | dropped |
| `class X extends @f() {}` | dropped | dropped | dropped | dropped |
| the same with a getter | dropped | dropped | dropped | dropped |
| the same with a static field `static a = @s()` | dropped | dropped | dropped | dropped |
| the same with a static block that calls `s()` | kept | kept | kept | kept |
| `extends f()` with no mark | kept | kept | kept | dropped |
| `@(() => class extends f() {})()` | dropped | dropped | dropped | dropped |
| fields read `Schema.String`, `Schema` imported by subpath | dropped | dropped | kept | dropped |
| fields read `Schema.String`, `Schema` from the `effect` root | kept | kept | kept | dropped |
| method key `[Symbol.iterator]` | dropped | dropped | dropped | dropped |
| method key `[Equal.symbol]` | kept | kept | kept | dropped |
| method key `[@Symbol.for("k")]` | kept | kept | dropped | dropped |
| method key `[k]`, with `const k = @Symbol.for("k")` | kept | kept | dropped | dropped |
| method key `"literal"` | dropped | dropped | dropped | dropped |
| `@(() => class extends f() { [Equal.symbol]() {} })()` | dropped | dropped | dropped | dropped |
| `class extends @withKeys(@f()) {}`, keys in the mixin's class | dropped | dropped | dropped | dropped |

Two more rules show up beside the computed key:

- **A property read as an argument keeps a marked call,** because a mark covers the call and not its arguments. `Schema.String` is such a read when `Schema` comes from the `effect` root, and is not when it is a namespace import. So [the subpath rule](../conventions/effect-modules-by-subpath.md) already freed `InvalidVersionError` itself.
- **`Number.MAX_SAFE_INTEGER` is such a read too,** since esbuild's list of known globals does not hold it, while it holds `Math.PI`.[^esbuild-globals] It keeps semver's `nonNegativeInteger`, which is small.

### The candidates on semver

Minified bytes. "Deleted" is the control and is no candidate, since it removes behaviour.

| Consumer | Bundler | As built | Deleted | Class in a pure function | Literal keys and a mixin |
| --- | --- | --- | --- | --- | --- |
| `InvalidComparatorError` | esbuild | 106,845 | 73,700 | 73,700 | 73,700 |
| `InvalidComparatorError` | rolldown | 64,115 | 64,115 | 64,115 | 64,115 |
| `SemVerBump` | rolldown | 99,834 | 99,449 | 99,835 | 99,901 |
| `SemVer` | rolldown | 99,834 | 99,449 | 99,835 | 99,900 |
| `VersionDiff` | rolldown | 100,807 | 100,422 | 100,808 | 100,873 |

The last three consumers use `SemVer`, so they hold `InvalidVersionError` in every form and under both bundlers.

### Why the wrap rule does not free semver's classes

The one form the pass could emit is the class in a marked, immediately invoked function. It may wrap only a class with no static block and no static initializer that calls something, because the mark would hide that call's effect. All four semver classes have such initializers, `static FromString` among them. Under that rule none is wrapped, the output is as built, and the consumer still holds `InvalidVersionError`. Wrapping them anyway frees it, and costs rolldown one byte in three of the four consumers. Those initializers' calls already carry marks of their own, so a rule that let a marked call through would reach these classes. That rule was not built or audited.

### How far it reaches

Of 1,372 top-level classes in the kit's source, 11 have a computed key that esbuild keeps: four in `semver`, three in `cli-kit`, and one each in `glob`, `lsp`, `mcp-kit` and `memfs`.

The seven outside `semver` have no static block and no static initializer that calls something, so the rule would allow wrapping them. Each was wrapped by hand in its own built module, with that module's imports external. Minified bytes of a consumer that uses the class, and of one that uses only another export of the module:

| Class | Package | esbuild, used: as built / wrapped | rolldown, used: as built / wrapped | esbuild, unused: as built / wrapped | rolldown, unused: as built / wrapped |
| --- | --- | --- | --- | --- | --- |
| `Cancelled` | `cli-kit` | 301 / 301 | 324 / 324 | 301 / 42 | 114 / 43 |
| `NotInteractive` | `cli-kit` | 289 / 289 | 296 / 296 | 289 / 42 | 114 / 43 |
| `ExitRequested` | `cli-kit` | 226 / 226 | 215 / 215 | 226 / 42 | 108 / 43 |
| `AST` | `glob` | 9,288 / 9,288 | 9,442 / 9,442 | 9,288 / 77 | 43 / 43 |
| `LaunchFailed` | `lsp` | 274 / 274 | 263 / 263 | 274 / 42 | 108 / 43 |
| `LaunchFailed` | `mcp-kit` | 279 / 279 | 268 / 268 | 279 / 42 | 108 / 43 |
| `MemoryFile` | `memfs` | 5,314 / 5,314 | 5,321 / 5,321 | 5,314 / 116 | 321 / 113 |

Wrapped and unused, all seven are dropped by esbuild. Used, wrapping moves no size under either bundler.

The pass does not do this. It would leave `semver` as it is, and it needs one more step: `var X = class {}` takes its name from the variable and loses it inside a function, so the pass would have to name the class. When the class is unused, wrapping saves an esbuild consumer 9,211 bytes for `AST`, 5,198 for `MemoryFile` and 184 to 259 for each of the others. It saves a rolldown consumer nothing for `AST`, 208 bytes for `MemoryFile` and 65 to 71 for each of the others. These figures leave out what the modules import, and whole consumers of those packages were not bundled, so any saving in dependencies is unmeasured.

## What it rules in or out

- **The limit stands for the kit as built.** esbuild keeps an unused class that has a computed member key other than a `Symbol` property, along with all that the class uses.
- **It rules out the `extends` call as the cause.** A marked `extends` call is dropped, as an expression or a declaration, with a getter or without. Writing the class as a declaration or an expression makes no difference, and neither does hoisting the key. Putting the class in a marked function does.
- **What a consumer can do:** bundle with rolldown, or pass esbuild's unminified output through rolldown with `minify` on. The second gave 63,568 bytes for the `InvalidComparatorError` consumer, without `InvalidVersionError`. esbuild's own `minify` does not help, and it removes the marks that a later tool would need.
- **The source could avoid it,** which is a choice about how the kit writes classes and not a build pass. String-literal keys for `Equal` and `Hash`, and the inspect method in a mixin applied by a marked call, free all four classes. They cost a consumer that uses `SemVer` 55 bytes under esbuild and 66 or 67 under rolldown. [The module shape](../conventions/module-shape.md#no-computed-member-keys) makes this the rule for the public classes of a converted package. No package is converted yet, so all 11 classes still have their computed keys.

[^local-probe]: Local scripts that bundled each consumer, statement and form with both bundlers and searched and counted the output, 2026-12-28.
[^esbuild-source]: `internal/js_ast/js_ast_helpers.go` at v0.28.2: `ClassCanBeRemovedIfUnused` for the class, `ExprCanBeRemovedIfUnused` for a call's arguments and a property read, `IsPrimitiveLiteral` and `IsSymbolInstance` for the key.
[^esbuild-globals]: `internal/config/globals.go` at v0.28.2: `knownGlobals`, whose `Symbol` entries are the only symbol instances.
[^esbuild-docs]: esbuild's API documentation, "Tree shaking and side effects".
[^pure-calls]: `packages/bundler/src/passes/pure-calls-plugin.ts`: the pass that writes the marks.
