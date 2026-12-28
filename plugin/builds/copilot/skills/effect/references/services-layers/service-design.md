# Service-design rules that decide module shape

The rules that settle what a service shape may hold and where a symbol lives.
Each is a *design* decision — it settles where a symbol lives, not how a call is
spelled.

## `Layer.mock`'s optionality is earned, not given — and one plain member revokes it

`Layer.mock(Service, impl)` takes `PartialEffectful<S>`, not `Partial<S>`
(`Layer.ts:2378`). That type is not "everything optional" — it splits the shape
on one predicate:

```ts
// Layer.ts:2303 — a member is OPTIONAL iff it matches AnyEffectOrStream; else REQUIRED
export type PartialEffectful<A extends object> = Types.Simplify<
  & { [K in keyof A as A[K] extends AnyEffectOrStream ? K : never]?: A[K] }
  & { [K in keyof A as A[K] extends AnyEffectOrStream ? never : K]: A[K] }
>
// Layer.ts:2312 — AnyEffectOrStream = Effect | Stream | Channel, or a function returning one
```

So **any non-effectful member is required in every single mock**: a sync
function, a plain data property, a generic passthrough whose return type does
not resolve to `Effect`/`Stream`/`Channel`. Add one and every existing
`Layer.mock` call site must now spell out that member — the partial mock has
silently degraded to `Layer.succeed` with extra ceremony. The type system
reports it as "missing property" errors scattered across the test suite, far
from the service shape that caused them.

**House rule: no non-effectful members on a service shape.** A service is an IO
contract. A pure helper belongs in a plain exported function, beside the class
that owns the algorithm — never inside the `Context.Service` shape. That keeps every member effect-valued, which keeps
every member optional, which keeps `Layer.mock` doing the one job it exists for.

> **The wrong fix: wrapping the pure helper in `Effect.succeed` to satisfy the
> rule.** It does buy back optionality — and it is the anti-pattern, not the
> remedy. It makes every caller pay a `yield*` for a computation that cannot
> fail, cannot suspend and needs no runtime; it hides a pure function inside an
> IO contract where nobody will find it; and it makes the thing untestable
> without a layer, which is exactly the cost the pure-core/effectful-edge split
> (see [planning](../planning.md), pillar 1) exists to avoid. **Move the member off
> the shape. Do not decorate it into compliance.**

## `dual` belongs on exported functions, never on a service shape

`Function.dual` (the kit imports it as `Fn`) gives a combinator both the
data-first and data-last spelling — `addDependency(pkg, name, spec)`
*and* `pkg.pipe(addDependency(name, spec))`. That is the right shape for an
exported function over a **pure** value, as `@effected/package-json`'s
`Package.addDependency` shows: no layer is anywhere near it.

Putting a dual member on a `Context.Service` shape costs more than it looks:

- A dual member's declared type is an **overload pair**. Any override — in a
  `Layer.mock` implementation, in a `Partial<Shape>` test-stub argument, in a
  hand-written fake — must satisfy **both** overloads, not just the one the test
  calls. The one-line stub that works for every other member
  (`layerTest({ read: () => Effect.succeed(x) })`) stops compiling, and the fix
  is to hand-write the full overloaded signature in the test.
- It is also a non-effectful member by the rule above whenever the data-last
  branch returns a function rather than an `Effect`, so it is `Layer.mock`-
  required on top of being overload-shaped.

The two rules compose into one design instruction: **service shapes carry plain,
single-signature, effect-returning methods. Everything cleverer lives in an
exported function over pure values.**

## The value-only service: the bounded exception to "no non-effectful members"

The house rule is **no non-effectful members on a service shape**, because
`Layer.mock` takes `PartialEffectful<S>` and one plain member makes *every*
member required (`Layer.ts:2305`). That rule targets **mixed**
shapes: methods plus a stray pure helper, where the helper revokes the
optionality the methods were relying on.

A shape that is **entirely one immutable value** is not that case. Consider a
service whose whole contract is a resolved record — the runner's environment,
a set of discovered paths, a decoded config:

```ts
class ActionEnvironment extends Context.Service<ActionEnvironment, {
 readonly workspace: string;
 readonly runnerOs: "Linux" | "Windows" | "macOS";
}>()("@effected/github-actions/ActionEnvironment") {}
```

There is no behaviour here to mock, so nothing degrades. `Layer.succeed` is not
a fallback for it — it is the correct and complete double, in tests and in
production. `Layer.mock` was never the tool for this shape, so losing its
optionality costs nothing.

**The criterion, stated so it can be applied rather than pattern-matched:** *the
entire shape is one immutable value with no mockable behaviour.* Not "mostly
data". Not "the methods are trivial". Entirely.

**And the boundary is sharp: the moment a method appears, it is a service
again.** One effect-returning member and the shape is mixed — the pure fields
now revoke that member's `Layer.mock` optionality, and the original rule
reapplies to the whole shape, retroactively. So a value-only service is a
standing invitation to a future defect: whoever adds the first method must also
move the data off, or accept `Layer.mock` degrading everywhere. Say so in the
service's TSDoc when you declare one.

## A layer variant belongs to the module that owns the dependency

The reflex is that every layer of a service lives beside its class. That is
right when the layer's dependencies are already the service module's
dependencies. It is **wrong** the moment a layer variant needs something the
service's own module must not reach — because **a module's imports serve all of
its exports**. An unbundled consumer loads them all, and an absent optional peer
fails the import.

> A layer variant belongs to the module that **owns the dependency it needs**,
> not to the module that **declares the service**.

Three uses in the kit, each with the confinement it buys:

| Layer | Declared in | Confines |
| --- | --- | --- |
| `GitHubApp.clientLayer` | `@effected/github`'s `GitHubApp.ts` | the JWT signer. Declared beside `GitHubClient`, it would make every token-only consumer link it. |
| `Workspaces.localExecLayer` | `@effected/workspaces` | builds `@effected/commands`' `LocalExec` service, so `commands` takes no edge to `@effected/workspaces`; `@effected/source` is its one `@effected` dependency. |
| `GitHubCacheBlobStore.layer` | `@effected/github-actions`'s `BlobStore.githubCache.ts` | The Twirp cache protocol and blob transport. Declared beside `BlobStore`, it would make them reachable from every module that reads a blob. |

The naming follows the same logic: name the layer for the **variant** it builds
(`layerClient`), because it is no longer *the* layer of the service module.

The test for whether you are in this case: *would declaring this layer in the
service's module make a dependency reachable from a consumer that does not use
it?* If yes, move the layer — the invariant then holds structurally rather than
by convention, which is the only way it survives a refactor.

## Swappable contracts: no ambient default, and ship values as well as layers

A **swappable contract** is a service whose implementation is a *policy choice* —
the consumer is meant to pick, and picking wrong is a correctness failure, not a
performance one. Two rules, both shown by `@effected/workspaces`'
`PublishabilityDetector` (the service that decides whether a package publishes,
and to which registry).

### No ambient default in a composite

Do **not** merge a default implementation into the package's composite layer.
Leave the requirement in `R` and make the consumer provide it.

The safety argument is that `Layer.mergeAll` is **last-wins**, so the natural
spelling of an override loses to a default in complete silence:

```ts
// With PublishabilityDetector merged into Workspaces.layer():
Layer.mergeAll(myDetector, Workspaces.layer())   // ← the DEFAULT wins. Compiles. Runs. Wrong.
```

No type error, no warning; the consumer's explicit policy is discarded by merge
order. For a service whose default answer is "publishes to the public registry",
that silent revert is the worst failure available.

The ergonomic argument points the same way: with the requirement in `R`, wiring
that forgets to choose **does not compile**, and consumers who never call the
operation never have to supply a policy at all — the requirement surfaces in the
consuming operation's `R`, not in the package's.

`@effected/workspaces` ships exactly this: `PublishabilityDetector` is
deliberately absent from `Workspaces.layer`, and the common case is one explicit
`Layer.provide(PublishabilityDetector.layerNpm)`.

### Ship every implementation as a VALUE, not only as a layer

For each implementation, export the **shape value** and derive the layer from
it:

```ts
export class Detector extends Context.Service<Detector, DetectorShape>()("app/Detector") {}

export const npm: DetectorShape = { detect: (name) => … };
export const none: DetectorShape = { detect: () => Effect.succeed([]) };

export const layerNpm: Layer.Layer<Detector> = Layer.succeed(Detector, npm);
export const layerNone: Layer.Layer<Detector> = Layer.succeed(Detector, none);
```

The layer-only form quietly forbids the most common real composition: a consumer
who wants to *wrap* or *extend* the default — "npm semantics, except this one
package is internal" — cannot use a layer without re-entering the tag it is
trying to replace. Given the value, that consumer writes

```ts
// `Publishability` is the namespace of the module above
Layer.succeed(Publishability.Detector, {
 detect: (name) => isInternal(name) ? Effect.succeed([]) : Publishability.npm.detect(name),
});
```

with no wrapping ceremony. Naming convention: the value carries the policy name
(`npm`, `none`), the layer is `layer<PolicyName>` — never a bare `layer`, which
would imply a default the contract deliberately does not have.

## A literal option that narrows the error channel: overloaded call signatures

When one member takes an opt-in option and the option decides what can fail
(or what comes back), type the member as **overloaded call signatures keyed on
the option's literal**, so a caller who leaves the option off never sees the
error it opts into. `ActionLogger.command` in `@effected/github-actions` drops
`CommandOutputLimitError` for `collect: false`, and
`ToolInstallerShape.provisionArchive` answers `binary` typed present only when
the call names one. The shape has three parts.

The member is an object type holding call signatures, narrowest first, with a
last signature for an option known only at run time:

```ts
interface RunnerShape {
  readonly run: {
    (options?: RunOptions & { readonly strict?: false }): Effect.Effect<Report, RunError>;
    (options: RunOptions & { readonly strict: true }): Effect.Effect<Report, RunError | StrictError>;
    // `strict: boolean` from a flag: the union, so a run-time choice still compiles.
    (options: RunOptions): Effect.Effect<Report, RunError | StrictError>;
  };
}
```

The implementation is a `function` declaration with the same overloads and one
implementation signature, which returns the widest type. The body can still be
an `Effect.fn` for its span. The overload declarations are what the compiler
checks against the interface:

```ts
const body = Effect.fn("Runner.run")(function* (options?: RunOptions) { /* ... */ });

function run(options?: RunOptions & { readonly strict?: false }): Effect.Effect<Report, RunError>;
function run(options: RunOptions & { readonly strict: true }): Effect.Effect<Report, RunError | StrictError>;
function run(options: RunOptions): Effect.Effect<Report, RunError | StrictError>;
function run(options?: RunOptions): Effect.Effect<Report, RunError | StrictError> {
  return body(options);
}

const runner: RunnerShape = { run };
```

**`Effect.fn` cannot produce the overloads.** It infers one signature from one
generator body, and that signature's error is the union of every branch. A
single signature is assignable to an overloaded type only when it fits every
overload. `Effect<Report, RunError | StrictError>` does not fit the narrow
overload's `Effect<Report, RunError>`, so `run: Effect.fn("Runner.run")(...)`
fails with TS2322. A cast to the overloaded type compiles, but then nothing
checks that the body keeps its promise. Declaring the overloads on a `function`
keeps the one cast-free check TypeScript has: each overload must be compatible
with the implementation signature.

Pin each overload's channels in a type test with `assertSame` from
`@effected/testing` (a consumer imports it from `@effected/plugin/testing`):
`assertSame<Effect.Error<ReturnType<typeof narrow>>, RunError>()`, one line per
overload and one for the run-time `boolean`. A test double has to match every
signature too. A double's override written as a plain function hits the same
TS2322, so take the plain function in the double's options and wrap it in the
overloaded form inside the double, as `ToolInstaller.makeTest` does.
