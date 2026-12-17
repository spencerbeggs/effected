---
id: "0121"
title: "effect: HttpRouter.toWebHandler and HttpEffect.toWebHandlerLayer return a ready member, so a hand-built fake of the result needs it"
kind: breaking
shows: typed
applies:
  "effect": ">=4.2.0"
detect: ["toWebHandler"]
exclude: ["*.md", "**/dist/**", "dist/**"]
closes: [1735]
---

`HttpRouter.toWebHandler`, `HttpEffect.toWebHandlerLayer` and `HttpEffect.toWebHandlerLayerWith` now return `ready` beside `handler` and `dispose` (Effect-TS/effect#11177). `ready()` returns a promise that resolves once the handler is installed, or rejects with the layer's build error. Code that only calls the function compiles unchanged. A value built by hand in the result's shape, such as a test fake of `{ handler, dispose }` typed as the function's return, no longer typechecks.

- **Where a test double builds the web handler result by hand**, add `ready: async () => {}`, or a promise that rejects when the fake simulates a failed build.
- **Where a server awaits its first request to learn whether the layer built**, you can `await app.ready()` before it accepts traffic instead.

The search lists every use of `toWebHandler`, so its hits are candidates: the build names the fakes that need the member. Check the shape against the installed `.d.ts`.
