# Testing metrics

Loaded from [effect-testing](../SKILL.md).

A metric's values live in a registry, a `Map` read from the
`Metric.MetricRegistry` reference (`Metric.ts:1666`). The reference's default
is one map for the whole process, and `it.effect` installs no registry of its
own. So a test that reads a metric without isolating it reads every earlier
test's updates too: a counter one test raised to 1 is still 1 in the next.

## Give each test its own registry

`MetricSnapshot` from `@effected/plugin/testing` does this: `MetricSnapshot.isolated(effect)`
is the fresh registry, `MetricSnapshot.series(id)` every series of one
instrument, and `MetricSnapshot.histogram(id)` the state of a histogram's first
series ([plugin](../../effected-packages/references/plugin.md#test-helpers-effectedplugintesting)).
Use it in a project that installs `@effected/plugin`, declared as a devDependency
of the package whose tests import it, never only hoisted from a workspace root.
What it does by hand, and why:

Provide a fresh `Map` around the whole test body, the code under test and the
read together:

```ts
import { assert, it } from "@effect/vitest";
import { Effect, Metric } from "effect";

const isolated = <A, E, R>(self: Effect.Effect<A, E, R>) =>
  Effect.provideService(self, Metric.MetricRegistry, new Map());

const series = (id: string) =>
  Effect.map(Metric.snapshot, (all) =>
    all.filter((entry) => entry.id === id).map((entry) => ({ attributes: entry.attributes, state: entry.state })),
  );

it.effect("counts each outcome as its own series", () =>
  isolated(
    Effect.gen(function* () {
      yield* upload(true);
      yield* upload(true);
      yield* upload(false);
      assert.deepStrictEqual(yield* series("app.uploads"), [
        { attributes: { unit: "{upload}", ok: "true" }, state: { count: 2, incremental: true } },
        { attributes: { unit: "{upload}", ok: "false" }, state: { count: 1, incremental: true } },
      ]);
    }),
  ),
);
```

Here `upload` updates
`Metric.counter("app.uploads", { attributes: { unit: "{upload}" }, incremental: true })`
through `Metric.withAttributes(counter, { ok: String(ok) })`.

- **Read inside the provide.** A `Metric.snapshot` taken outside `isolated`
  reads the default registry, which never saw the isolated updates.

## Read with `Metric.snapshot`

`Metric.snapshot` is an Effect that returns every registered metric as an array
of entries, each with `id`, `type`, `description`, `attributes` and `state`
(`Metric.ts:1443`).

- **It is a copy taken when it runs.** A snapshot read before the code under
  test stays empty afterwards. Take it after.
- **One entry per attribute set, not per metric.** The counter above yields two
  entries with the same `id`, so filter by `id` and compare the whole list. A
  `find` by `id` returns the first series and hides the rest.
- **A metric nothing has updated or read has no entry.** Assert an empty list
  for "never recorded", never a zero count.
- **`state` depends on `type`.** A counter is `{ count, incremental }`, a gauge
  `{ value }`, and a histogram `{ buckets, count, min, max, sum }`. Narrow on
  `entry.type === "Histogram"` before you read histogram fields.
- **`Metric.value(metric)` reads one series' state** without the list. Pass the
  metric with the same attributes it was updated with.

## Attributes are strings, and the unit is one of them

- **Every attribute value is a string.** `Metric.AttributeSet` is
  `Readonly<Record<string, string>>` (`Metric.ts:1146`), so
  `Metric.withAttributes(counter, { ok: true })` does not compile. Assert
  `"true"`, never `true`.
- **`attributes` is the instrument's own attributes merged with the ones added
  per update**, as the example shows. An instrument with neither has
  `attributes: undefined`.
- **The unit is the `unit` attribute.** `Metric` has no unit option. An
  instrument declares `attributes: { unit: "s" }`, the snapshot carries it like
  any other attribute, and core's OTLP exporter reads it as the metric's unit
  (`observability/OtlpMetrics.ts:153`). An expected attribute set that leaves
  `unit` out fails `deepStrictEqual`.

Which metrics a boundary should carry is in the effect skill's
[observability page](../../effect/references/observability.md#metrics).
