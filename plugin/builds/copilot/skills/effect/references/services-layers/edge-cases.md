# Service and layer edge cases

Narrow situations that are dead ends until you have seen them once. None is
day-to-day wiring; each costs a full session the first time.

## Split graphs: two resolved copies of one package are two services

**At the type level** a `Context.Service` tag's identity is the class itself —
the module instance that declared it. When a dependency graph resolves TWO
copies of one `@effected` package — e.g. a consumer's caret range and a
sibling's newer 0.x minor resolving separately (on the 0.x line every minor is
major-like to semver, so `^0.12.0` and `0.13.0` do not unify) — each copy
declares its own tag. A layer built from one copy cannot satisfy a requirement
expressed by the other, even though the source text is byte-identical.

The failure mode is the trap: it surfaces as **"service not provided" in a
graph that visibly provides it** — never as a version error — so the reader
goes hunting a signature change that never happened. Check the resolution
first: `pnpm why @effected/<pkg>` (or `npm ls @effected/<pkg>`) listing the
package twice IS the diagnosis.

**At runtime, identity is the id string, not the class** — `Context` is a map
keyed by `key.key`, and `Context.Service` stores the id you passed verbatim
(`self.key = key`, `Context.ts:262`; lookups go through `lookup(self,
key.key)`, `Context.ts:1033`). Two copies therefore carry the *same* runtime id
and do interoperate if a value ever crosses between them. That is why the split
graph is a compile-time failure and a duplicated bundle can be silently
benign — and it is what makes the bundle probe below work.

### Counting copies in a bundle: grep the tag id, never the class name

`pnpm why` answers what *resolves*; this answers what actually got *inlined*. A
duplicate that resolves does not necessarily reach `dist`, so both checks earn
their place.

Because the id is a string literal the runtime keys on, a minifier cannot mangle
or drop it, and it appears **exactly once per class declaration**. The class
name is an ordinary identifier that also matches method names, log strings and
re-exports. Measured over `@effected/workspaces`' emitted JS:

| service | bare class name | `@effected/workspaces/<Name>` |
| --- | --- | --- |
| `WorkspaceCatalogs` | 58 | **1** |
| `WorkspaceDiscovery` | 71 | **1** |
| `WorkspaceRoot` | 43 | **1** |

All three genuinely have one copy. Read naively the bare column reports three
duplicates that do not exist — and the danger is not the confusing number: a
bare count that happens to *agree* with the truth validates the wrong method,
which then outlives the measurement.

```bash
# One hit per copy. Two hits = two copies inlined.
grep -o "@effected/<pkg>/<Service>" dist/main.js | wc -l
```

**Pair it with a control, or it proves nothing** — a probe returning 1 for
everything is indistinguishable from a broken grep. Use a service you know is
single-copy (`@effected/npm/NpmRegistry`, `@effected/github/GitBranch`), and
confirm the probe can report 2 at all before believing a 1.

Mitigation:

- **Keep ranges converged across the graph** — one resolvable version of each
  `@effected` package per consumer tree.
- **When releasing a breaking 0.x minor, coordinate the dependents' range
  widening in the same wave**, so no window exists in which two copies
  resolve side by side.

## Sync facades: per-call service values, not layers

When a library exposes a synchronous escape hatch over consumer-supplied ops
(build-tool plugin hooks, config-time contexts), build service **values** and
provide them per call — do not reach for a Layer:

- `FileSystem.makeNoop({ exists, readFileString })` overrides only the ops the
  pipeline uses; every non-overridden member fails **typed `NotFound`** (core
  behavior: `makeNoop` at `FileSystem.ts:728`, its `notFound` at `:666`) — document that asymmetry if your hand-rolled
  counterparts throw defects instead.
- Core `Path` has **no `makeNoop`/`layerNoop` analog** (`Path.ts` exports
  `layer` at `:931` and nothing noop-shaped) — hand-roll a
  `Path.Path` value (`Path.Path.of` with `[Path.TypeId]`, `Path.ts:35`), back
  the members you use with the consumer's ops, and throw an informative defect
  from the rest.
- Wire with `Effect.provideService` per call. No Layer means no
  memoize-by-reference trap when consecutive calls carry different ops.
- Run with `Effect.runSyncExit` and unwrap the Exit honestly:
  `Cause.findErrorOption` → throw the typed error as itself;
  `Cause.findDefect` (returns a `Result`) → rethrow the defect. Never leak a
  fiber-failure wrapper to a sync caller.

Worked example: `@effected/tsconfig-json`'s `TsconfigLoaderSync`. The async
pipeline stays the single implementation; the facade only adapts ops and
unwraps.

## Heterogeneous requirement unions: annotate the collection up front

When a wrapper collects several values that are generic in a requirements
union — an array of resolvers, a list of layers feeding one generic
parameter — TypeScript pins the type parameter from the **first** element and
rejects the later, wider elements instead of widening the union:

```ts
import type { ConfigResolver } from "@effected/config-file"
import { AppDirs, Xdg, XdgConfig } from "@effected/xdg"
import type { FileSystem, Path } from "effect"

declare const takeChain: <RR>(rs: ReadonlyArray<ConfigResolver<RR>>) => RR

// WRONG — RR pins from the first element (AppDirs | FileSystem.FileSystem |
// Path.Path); the second, wider element is rejected instead of widening the union.
takeChain([
  XdgConfig.resolver({ filename: "config.json" }),
  // @ts-expect-error — Xdg is not assignable to the pinned AppDirs|FileSystem|Path union
  XdgConfig.nativeResolver({ namespace: "mytool", filename: "config.json" }),
])

// RIGHT — state the full union where the collection is BUILT:
const chain: ReadonlyArray<ConfigResolver<AppDirs | Xdg | FileSystem.FileSystem | Path.Path>> = [
  XdgConfig.resolver({ filename: "config.json" }),
  XdgConfig.nativeResolver({ namespace: "mytool", filename: "config.json" }),
]
takeChain(chain) // compiles
```

The annotation looks redundant — each element is individually assignable to
it — but deleting it re-breaks inference at the call site; leave a comment
saying so. Probed (control `Effect.catchAll` failed to compile; the bare
two-element chain failed on its second element; the annotated chain compiled
clean).

## An option that accepts any layer is `Layer.Layer<never, E, R>`

`Layer` declares its first parameter `in`: `interface Layer<in ROut, out E, out
RIn>` (`Layer.ts:56`). A layer is assignable to a type that names **fewer**
services than it provides, so a layer of `Foo | Bar` is a `Layer.Layer<Foo>`,
and every layer is a `Layer.Layer<never>`. `never` is the widest output type
and `unknown` the narrowest:

```ts
interface Options {
  // any layer whose construction cannot fail and needs nothing
  readonly telemetry?: Layer.Layer<never>
  // any layer at all that needs at most an HttpClient
  readonly extra?: Layer.Layer<never, unknown, HttpClient.HttpClient>
}

const options: Options = { telemetry: Layer.succeed(Foo, impl) } // compiles

// @ts-expect-error a layer of Foo is not a layer of unknown
const wrong: Layer.Layer<unknown> = Layer.succeed(Foo, impl)
```

`E` and `RIn` are covariant, so widen those the usual way: `unknown` for any
error, a union for the requirements you are prepared to supply.

**The widened type discharges nothing.** `Effect.provide(effect, layer)` with
`layer: Layer.Layer<never>` leaves `effect`'s requirements as they were, because
the type no longer says what the layer provides. That fits a layer whose
services are read through a `Context.Reference` or looked up optionally, such
as a tracer, a logger set or a metrics exporter, which is `never` in `R` anyway.
Where the caller's layer must satisfy a requirement, name it instead:
`Layer.Layer<Foo, E, R>` accepts every layer that provides at least `Foo`.

## Context has no "is this key present" check

`Context.getOption(context, key)` answers `Option.none()` for a missing
`Context.Service`, but for a `Context.Reference` it answers
`Option.some(default)` when the key is absent, so it cannot tell "provided"
from "defaulted". Core exports no `Context.has`. When a layer must know whether
a Reference was provided (to wrap only what it added, say), give the Reference
a default that marks absence, such as an `Option.none()` default, and read
it with `Effect.service(Ref)`. A `Context.Reference` has no `.asEffect()`.
`context.mapUnsafe.has(key.key)` answers directly, but it is an unsafe member
over the context's internal map: keep it to one internal helper.

## A "takes your key over shape X" parameter accepts wider shapes

A factory that provides a consumer-defined key — `layerAs(tag, options)`,
`ConfigFile.layer(tag, options)` — usually types the key as
`Context.Key<I, Shape>` or `Context.Service<I, Shape>`. Both accept a key over a
**wider** shape:

```ts
class Wider extends Context.Service<Wider, Store.Shape & { readonly extra: string }>()("app/Wider") {}

declare const layerAs: <I>(tag: Context.Service<I, Store.Shape>) => Layer.Layer<I>
layerAs(Wider) // compiles — and the layer hands `Wider` a value with no `extra`
```

`Context.Key` declares its shape `out` (covariant), and although `Service` is
`in out`, a class key is compared to the parameter **structurally**: its
`of`/`use` members are methods, method parameters are bivariant, so the check
is effectively covariant. A key whose shape adds members passes, and the
consumer's `yield* Wider` then reads members the layer never supplied.

Pin the shape. Infer it as `S`, then refuse any `S` that adds members:

```ts
declare const layerAs: <I, S extends Store.Shape>(
  tag: Context.Key<I, S> & ([Store.Shape] extends [S] ? unknown : never),
) => Layer.Layer<I>
// inside: Layer.effect(tag as Context.Key<I, Store.Shape>, make) — sound up to the limit below
```

An unrelated shape still fails with the usual "missing the following
properties" message. A wider one fails as `Argument of type 'typeof Wider' is
not assignable to parameter of type 'never'` — cryptic, so say so in the
factory's TSDoc. Classes made by `Context.Service<I, Store.Shape>()(id)` and
function-style keys both still infer `I` cleanly. When the parameter list
already has explicit-type-argument callers, add `S` last with a default
(`S extends Shape = Shape`) so those calls keep compiling.

**A generic shape needs the plain key back.** When the shape mentions a type
parameter the factory infers, say `A` in `ConfigFileShape<A>`, the bare pin
removes the key as an inference site for `A`: the key now infers only `S`.
Any argument that relies on `A` coming from the key then breaks. A bare
`MergeStrategy.firstMatch()` in the options is one, because it has no `A` of
its own. `A` falls to `unknown`, and a correctly shaped key fails as "not
assignable to parameter of type `Key<Self, ConfigFileShape<unknown>>`". Put
the plain key back into the intersection so `A` is inferred from it again,
and wrap the conditional's `A` in `NoInfer` so the conditional only checks:

```ts
declare const layer: <Self, A, I, S extends ConfigFileShape<A> = ConfigFileShape<A>>(
  tag: Context.Key<Self, S> &
    Context.Key<Self, ConfigFileShape<A>> &
    ([ConfigFileShape<NoInfer<A>>] extends [S] ? unknown : never),
  options: ConfigFileOptions<A, I>,
) => Layer.Layer<Self>
// inside: Layer.effect(tag, make) — the plain-key member makes the cast unnecessary
```

The plain-key member does the work here. `NoInfer` on its own does not
restore inference, so test the factory with an argument whose type comes only
from the key.

**The limit.** `S extends Shape` plus `[Shape] extends [S]` proves only
mutual assignability, not identity, and assignability between shapes is still
subject to method bivariance. A shape that redeclares a member in **method**
syntax with a wider parameter — `rollback(toId: number | string)` where
`Store.Shape` declares `(toId: number)` — is assignable both ways, so it passes
the pin, and the consumer may call `rollback("x")` on an implementation that
only takes numbers. The pin rejects added members and incompatible shapes; it
cannot see through method-syntax parameter bivariance. Document that limit
next to the pin rather than calling the key "exactly" the shape.
