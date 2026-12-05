---
id: "0061"
title: "@effected/plugin/testing ships SpanCapture and MetricSnapshot for telemetry tests"
kind: adopt
shows: none
applies:
  "@effected/plugin": ">=0.9.0"
detect:
  - "Tracer\\.make\\(|InMemorySpanExporter|getFinishedSpans"
  - "Metric\\.snapshot"
exclude:
  - "*.md"
closes: [1573]
changesets: ["plugin-testing-entry"]
---

Consider these where the search finds a test that installs its own capturing tracer or reads the metric registry by hand to assert what a program emits. Check each against the installed package's `.d.ts`.

- `SpanCapture.run(effect)` runs an effect under a capturing tracer and answers its exit and the spans it produced: each span's name, parent, attributes, whether it was sampled and how it ended. `SpanCapture.layer` gives the same capture as a service, with `spans` and `find(name)`, for a test that asserts midway.
- `MetricSnapshot.isolated(effect)` runs an effect against a metric registry of its own, so counts from other tests do not leak in, and `MetricSnapshot.series(id)` and `MetricSnapshot.histogram(id)` read one metric's series or histogram state.
- **Declare `effect` in the same `package.json` that declares `@effected/plugin`**, wherever the tests import this entry. The entry imports the project's own `effect`, never the copy the `effected` command runs on, because a capturing tracer and a metric registry see only the copy of `effect` that created them. `effect` is an optional peer of `@effected/plugin`, so no install warning tells you it is missing: a capture that comes back empty for a program that plainly emits is the sign of two copies.
- Nothing else about `@effected/plugin` changes: its published manifest already carried `effect` as an optional peer and never as a dependency.
