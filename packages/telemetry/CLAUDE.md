# CLAUDE.md — @effected/telemetry

The telemetry helpers kit packages share, as free-standing functions: `sealSpan` (a span ends without the success value), `veil` / `unveil` / `unveiled` with `mapCauseValues` and `catchCauseAlways` (a span ends with neither value nor error), `observeSpawn` / `observeExit` / `observeExitStatus` over a caller's `SpawnInstruments`, `causeMessage` and `errorTypeOf`. Why the package exists and what it may not become: `@../../okf/decisions/shared-telemetry-package.md`.

**Design doc:** `@../../okf/modules/telemetry.md` — load before changing behavior; it is the contract this package implements.

## Dependencies and IO

`effect` is the only peer. **No runtime dependency, no `@effected/*` edge, no `node:` import and no `process` read under `src/`**: `http`, `jwt` and `s3` run on Cloudflare workerd through it, and it sits in the lowest layer, so any kit edge would be a cycle in waiting. `__test__/entrypoints.test.ts` enforces all of it. Consumers take it as a regular `workspace:^` dependency.

## Rules

- **Never open or name a span, and never wrap `Effect.fn` or `Effect.withSpan`.** Every span site keeps its literal name; this package ships pipeables that go inside or outside one.
- **`sealSpan` rewrites what the span's `end` receives. It must never call `end`.** A site cannot tell whether the current span is its own, so a helper that ends spans ends the caller's when a site opened none (`SpanSeal.test.ts`, "never ends a span", fails on that change).
- `veil` maps in an uninterruptible region and `unveil` does not, on purpose: read the comment at the top of `SpanVeil.ts` before touching either.
- Declare no metric instrument. Record through `Metric.withAttributes(instruments.<role>, ...)` with a literal tag value or one typed as `SpawnExitClass`, the shape `pnpm spans:check` reads as the shared family's tag rule.
- One concern per module, no module importing another, and exports are functions, never grouped into a class or an object: a consumer of `causeMessage` must not carry the veil.
- Keep the surface small. A helper belongs here when two packages need it and it is telemetry; HTTP goes to `@effected/http`.

```bash
pnpm vitest run packages/telemetry        # from the repo root
pnpm build --filter @effected/telemetry
```

Tests live in `__test__/`, use `@effect/vitest` with `assert.*` (never `expect`), and read span exits through `SpanCapture` from `@effected/testing`.
