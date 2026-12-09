---
id: "0017"
title: "github-actions: Checkout is a service; Checkout.checkout and Checkout.cleanup are not statics"
kind: breaking
shows: typed
applies:
  "@effected/github-actions": ">=0.41.0"
detect: ["Checkout\\.(checkout|cleanup)\\("]
exclude: ["*.md"]
changesets: ["steady-checkout-serves-well"]
closes: [1632]
---

`Checkout` in `@effected/github-actions` is a `Context.Service`. `Checkout.checkout(...)` and `Checkout.cleanup(...)` no longer exist as statics, so every call site fails to compile. Move each one:

- **In a program**, ask for the service first: `const checkout = yield* Checkout`, then `checkout.checkout(options)`. It still needs a `Scope`, so keep the `Effect.scoped` (or the entry's scope) around it.
- **In the `post` entry**, replace `Checkout.cleanup()` with `Checkout.use((checkout) => checkout.cleanup())`. An action that checks out with the `"job"` credential lifetime must keep this call.
- **Provide the layer.** `ActionRuntime.layer` does not include `Checkout`. Pass `Checkout.layer.pipe(Layer.provide(Git.layer))` as `Action.run`'s `layer` in every entry that checks out or cleans up, in place of the bare `Git.layer`. Use `Layer.provideMerge(Git.layer)` when the program also calls `Git` itself.
- **Drop a hand-written wrapper.** If the repository wrapped `Checkout.checkout` in its own one-method service to make it testable, delete the wrapper and its double, and require `Checkout` directly.
- **A per-call service swap no longer reaches the checkout.** `Checkout.layer` resolves `Git`, `FileSystem`, `Path`, `ChildProcessSpawner`, `SecureRandom`, `ActionEnvironment`, `ActionOutputs`, `ActionState` and `ActionLogger` once, when it is built. An `Effect.provideService` of one of those around a `checkout` call compiles and does nothing: build a second `Checkout.layer` over the replacement. An `ActionEnvironment` `withEnv` and `Git.withRunOptions` are still read at each call.

`Checkout.fromInputs`, `Checkout.inputs` and `Checkout.writeOutputs` are unchanged statics.

In tests, provide a double, never real `git`: `Checkout.recording(answer?)` journals each call's options and answers a `CheckoutResult` or an error you supply, and `Checkout.layerTest(overrides?)` dies on a member you did not stub. Check each shape against the installed `.d.ts`.
