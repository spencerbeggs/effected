import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Metric from "effect/Metric";
import * as Option from "effect/Option";
import type { BuildRunResult } from "../build/BuildRunResult.js";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument and every value comes from a closed set; never tag a package name, a path or
 * a diagnostic's text or code. The engine owns the build metrics: `@effected/bundler` emits none, because the engine
 * wraps it and both would count one build.
 */

/** Duration histogram boundaries, in seconds. */
const DURATION_BOUNDARIES = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60];

/** The tag keys of the build instruments. */
const Tag = { outcome: "outcome", severity: "severity" } as const;

/** One build run, by how it ended. */
export const buildDuration = Metric.histogram("effected.engine.build.duration", {
	description: "Duration of one build run, by outcome",
	attributes: { unit: "s" },
	boundaries: DURATION_BOUNDARIES,
});

/** The issues one build run's final report holds, by severity. */
export const buildIssues = Metric.counter("effected.engine.build.issues", {
	description: "Issues in a build run's final report, by severity",
	attributes: { unit: "{issue}" },
	incremental: true,
});

/**
 * How a build run ended: `ok` is a verdict of ok, `failed` a verdict of failed, a run that could not finish or a
 * defect, and `cancelled` an interruption.
 */
export type BuildOutcome = "ok" | "failed" | "cancelled";

/**
 * Times a build run and counts the issues of its final report.
 *
 * @remarks
 * One duration observation per run, tagged by outcome. The issues counter adds the report's count per severity
 * (`error`, `warning` and `suppressed`, the three buckets of `issues.json`), once per run and never per issue event,
 * and only when the run produced a report. An interrupted run is `cancelled` with its elapsed duration. `Effect.onExit`
 * runs the handler uninterruptibly and the updates are `Effect<void>`, so recording cannot fail, delay an interrupt, or
 * change the run's error and requirement types. Duration comes from `Clock`.
 */
export const observeBuild = <E, R>(self: Effect.Effect<BuildRunResult, E, R>): Effect.Effect<BuildRunResult, E, R> =>
	Effect.flatMap(Clock.currentTimeNanos, (start) =>
		Effect.onExit(self, (exit) => {
			const outcome: BuildOutcome = Exit.isSuccess(exit)
				? exit.value.verdict
				: Exit.hasInterrupts(exit) && Option.isNone(Cause.findErrorOption(exit.cause))
					? "cancelled"
					: "failed";
			const issues = Exit.isSuccess(exit)
				? Effect.all(
						[
							countIssues("error", exit.value.issues.errors.length),
							countIssues("warning", exit.value.issues.warnings.length),
							countIssues("suppressed", exit.value.issues.suppressed.length),
						],
						{ discard: true },
					)
				: Effect.void;
			return Effect.flatMap(Clock.currentTimeNanos, (end) =>
				Effect.andThen(
					Metric.update(Metric.withAttributes(buildDuration, { [Tag.outcome]: outcome }), Number(end - start) / 1e9),
					issues,
				),
			);
		}),
	);

/** Adds `count` issues of one severity; a zero count leaves no series behind. */
const countIssues = (severity: "error" | "warning" | "suppressed", count: number): Effect.Effect<void> =>
	count === 0 ? Effect.void : Metric.update(Metric.withAttributes(buildIssues, { [Tag.severity]: severity }), count);
