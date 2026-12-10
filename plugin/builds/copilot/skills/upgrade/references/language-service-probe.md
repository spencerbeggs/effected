# Language service probe

Step 6 proves the Effect language service runs by typechecking one scratch file that must trip two rules. Use this file exactly. A probe built on placeholder layers, such as `Effect.provide({} as never)` twice, trips `floatingEffect` but not `multipleEffectProvide`, so it makes a working profile look broken. The rule needs real layers.

## The file

Save it as `src/zz-effected-probe.ts` in one package that depends on `effect` and whose `tsconfig.json` extends the kit's rule profile. The profile turns these rules off under `__test__/`, so the file must sit under `src/`.

```ts
import { Context, Effect, Layer } from "effect"

class A extends Context.Service<A, { readonly a: number }>()("Probe/A") {}
class B extends Context.Service<B, { readonly b: number }>()("Probe/B") {}

// Two provides in a row: effect(multipleEffectProvide)
export const provided = Effect.gen(function* () {
  const a = yield* A
  const b = yield* B
  return a.a + b.b
}).pipe(Effect.provide(Layer.succeed(A, { a: 1 })), Effect.provide(Layer.succeed(B, { b: 1 })))

// An Effect statement that is neither yielded nor assigned: effect(floatingEffect)
export const floating = Effect.gen(function* () {
  Effect.log("x")
  return 1
})
```

## Run it

From that package's directory:

```bash
effect-tsgo tsc --noEmit --incremental false --pretty false | grep zz-effected-probe
```

Two lines must print:

```text
src/zz-effected-probe.ts(11,9): warning TS377033: This expression chains multiple `Effect.provide` calls. … effect(multipleEffectProvide)
src/zz-effected-probe.ts(15,3): error TS377001: This Effect value is neither yielded nor used in an assignment. effect(floatingEffect)
```

If either rule is missing, the profile is missing from that `tsconfig.json`'s `extends`, or a `plugins` entry replaced it. Delete the file afterwards.
