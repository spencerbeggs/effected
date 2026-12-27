---
id: "0056"
title: "telemetry: a new package holds the span seal, the veil and the subprocess recording rule"
kind: adopt
shows: behavioural
applies:
  "@effected/telemetry": ">=0.1.0"
detect: ["Effect[.]fn[(][\"'`]", "Effect[.]withSpan[(]", "Effect[.]useSpan[(]"]
exclude: ["**/__test__/**", "*.md"]
closes: ["#1818"]
changesets: ["telemetry-new-package", "telemetry-catalog-entry"]
---

- `@effected/telemetry` is a new package, in the `effected` catalog, with `effect` as its only dependency. Add it as a regular dependency where you adopt it.
- A span ends with the exit of the effect it wraps, so a tracer can read whatever the effect succeeded with. `sealSpan` keeps that value out of the span while the caller still receives it. Apply it inside the span: as the last argument of `Effect.fn("name")(body, sealSpan)`, or piped immediately before `Effect.withSpan("name")`. It does not hide failures.
- Where an error or a defect can hold a secret or a child's output, use `veil(standIn)` inside the span and `unveil` or `unveiled` outside it instead. `@effected/commands`' `OutputVeil` is unchanged.
- Adopt it at each span of yours whose success value is data a tracer should not hold. Check the signature against the installed `.d.ts`.
- A package that records subprocess metrics by hand can take `observeSpawn`, `observeExit` and `observeExitStatus` with a `SpawnInstruments` pair it declares itself.
- If your tracer's span objects are frozen or keep a read-only `end`, `sealSpan` cannot seal them: it logs one warning for each such kind of span. Veil those sites or strip exits in the tracer.
- Tracking issue: #1818.
