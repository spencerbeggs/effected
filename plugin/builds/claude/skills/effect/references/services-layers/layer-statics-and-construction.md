# Layer construction — declaration order, import-time reads, and naming

`Layer.succeed` and `Layer.effect` are **dual**: the curried
`Layer.effect(Service)(effect)` is primary, but the data-first
`Layer.effect(Service, effect)` overload also works (handy for
`Layer.effect(Users, Users.make)`). Both compile.

## Declare a layer after everything it reads

A layer is a module export beside its service class, and it names the class:
`export const layer = Layer.effect(Repo, ...)`. A module's `const` and `class`
declarations are unreadable until the line that declares them has run (the
temporal dead zone), so put the layer below the class and below any `const` it
reads while it is built.

The typecheck catches the direct mistake: reading a later class is TS2449, a
later `const` is TS2448. **It does not follow a call.** A layer built by a
function that reads a later `const` typechecks clean and throws on import:

```ts
function build() {
 return Layer.effect(Repo, Effect.map(Dep, make));
}
export const layer = build();               // runs now
const make = (dep: Dep["Service"]) => ({ … }); // not yet declared
// THROWS at import: "Cannot access 'make' before initialization"

// Fine — the arrow defers the read to layer-BUILD time:
 return Layer.effect(Repo, Effect.map(Dep, (dep) => make(dep)));
```

`Effect.map(Dep, make)` reads `make` while the layer value is being made, which
is import time; `(dep) => make(dep)` reads it when the layer is built. The
failure it prevents is a false green:

> The module throws **at import time** while **typechecking completely clean**.
> The only signal is vitest reporting **`0 tests passed` with exit 0** for every
> file that imports it. A suite that collects zero tests is not a passing suite.
> The [effect-testing](../../../effect-testing/SKILL.md) skill covers reading that signal.

## Resolve a dependency once at construction — only when it is stable

A service built with `Effect.gen` resolves whatever it `yield*`s **when the layer
is built**. Right for a pool, a client, a decoded config; wrong for anything a
caller is meant to vary. **Stable ⇒ resolve in `make`** and every call shares the
instance. **Varying it is the point ⇒ read it per call**, keeping it in the
method's `R`, so a caller's `Effect.provideService(op, Dep, other)` reaches the
code that uses it.

Getting this backwards is **silent**. A `Repo` resolved at construction made
`Repo.provide(…)` decorative: the wrapper compiled, ran, and changed nothing,
because the service had already captured the ambient instance. Nothing in the
types distinguishes the two — only a test that provides a *different* instance
and asserts the difference does.

Name the primary layer **`layer`** (e.g. `Database.layer`), never `Default` or
`Live`. Use suffixes for variants (`layerTest`, `layerWith`).

## Where a composite layer lives

Put a composite layer that merges two concept modules — e.g.
`export const layer = Layer.mergeAll(A.layer, B.layer)` — in a module of its
own, not in one of the concept modules. If it lived in module `A`, and `B`
imports `A`, the merge would pull `A → B → A` into a cycle (an error under a
`noImportCycles` lint). A module that imports both keeps the concept modules
import-cycle-free, and `index.ts` stays namespace lines only.

## Type helpers are top-level

`Layer.Success<typeof L>` and `Layer.Error<typeof L>` are module-level type
exports (`Layer.ts:189` / `:173` — resolve the tree via
[source lookup](../source-lookup.md)). There is no nested `Layer.Layer.Success` spelling to
reach for.
