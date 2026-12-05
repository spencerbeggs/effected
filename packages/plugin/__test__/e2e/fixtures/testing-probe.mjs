// Run by the packed-install e2e from an installed consumer. Imports `@effected/plugin/testing` and the consumer's own
// `effect`, captures a span and a metric of a program built with that `effect`, and reports which copy of `effect`
// each side resolved. Prints one JSON line; a failed import is a result, not a crash.
import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const packageDir = (file) => realpathSync(file).replace(/(\/node_modules\/effect)\/.*$/, "$1");

const report = async () => {
	const { MetricSnapshot, SpanCapture } = await import("@effected/plugin/testing");
	const { Effect, Metric } = await import("effect");
	const { default: manifest } = await import("effect/package.json", { with: { type: "json" } });
	const jobs = Metric.counter("probe.jobs");
	const { spans } = await Effect.runPromise(
		SpanCapture.run(Effect.fail("boom").pipe(Effect.withSpan("Probe.step"), Effect.withSpan("Probe.run"))),
	);
	const series = await Effect.runPromise(
		MetricSnapshot.isolated(Effect.andThen(Metric.update(jobs, 2), MetricSnapshot.series("probe.jobs"))),
	);
	const helpers = createRequire(fileURLToPath(import.meta.resolve("@effected/plugin/testing")));
	return {
		ok: true,
		spans: spans.map((span) => [span.name, span.outcome]),
		counts: series.map((entry) => entry.state.count),
		effect: manifest.version,
		sameCopy:
			packageDir(fileURLToPath(import.meta.resolve("effect"))) === packageDir(helpers.resolve("effect/package.json")),
	};
};

console.log(
	JSON.stringify(
		await report().catch((error) => ({
			ok: false,
			code: error?.code,
			message: String(error?.message).split("\n")[0],
		})),
	),
);
