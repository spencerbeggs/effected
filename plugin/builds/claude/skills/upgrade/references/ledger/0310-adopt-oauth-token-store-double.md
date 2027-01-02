---
id: "0310"
title: "oauth: TokenStore.makeTest and TokenStore.layerTest are a store that fails as a test asks"
kind: adopt
shows: none
applies:
  "@effected/oauth": ">=0.4.0"
detect: ["(^|[^A-Za-z0-9_$])TokenStoreShape([^A-Za-z0-9_$]|$)", "(^|[^A-Za-z0-9_$])(succeed|sync|effect|mock|make|provideService|provideServiceEffect)[(][[:space:]]*([A-Za-z0-9_$]+[.])*TokenStore[[:space:]]*[,)]", "(^|[^A-Za-z0-9_$])TokenStore[.]of[(]"]
exclude: ["*.md"]
---

In a test, replace a store that is built by hand with the members that matter:

```ts
// before
const Locked = Layer.succeed(TokenStore, {
  read: Effect.fail(locked),
  write: () => Effect.void,
  clear: Effect.void,
  withLock: (effect) => effect,
  protection: Effect.succeed("keychain"),
});

// after
const Locked = TokenStore.layerTest({ read: Effect.fail(locked) });
```

- `layerTest` is the layer and `makeTest` the bare value. Both come from `@effected/oauth/node`.
- `read`, `write`, `clear` and `protection` die when they are run without an override, and the defect names the member. `withLock` without one runs its effect and keeps nobody out.
- Keep `TokenStore.layerMemory` where the store only has to work, or where two callers meet at the lock.
- `Session.make` takes the double with any client.
- This is for tests. Keep a store of your own that a program uses, and give it the type `TokenStore.Shape`, which was `TokenStoreShape`.
- The search finds the old type name and each `TokenStore` that is given to a layer, a context or `provideService` on one line. It does not find a call whose `TokenStore` stands on the next line, and it finds a `TokenStore` of another package: skip that.
