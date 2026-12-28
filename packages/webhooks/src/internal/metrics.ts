import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Metric from "effect/Metric";
import * as Option from "effect/Option";
import { WebhookVerificationError } from "../WebhookVerificationError.js";

/**
 * Metric instruments this package emits, and the tag keys and values each takes.
 *
 * @remarks
 * Internal: the package index does not re-export it. `pnpm spans:check` rejects an instrument declared anywhere else.
 * Effect's `Metric` has no unit option; the unit rides the static `unit` attribute, where core's OTLP exporter reads it.
 * Tag keys are a fixed set per instrument and every value comes from a closed set; never tag the preset's secret, a
 * signature, a header, an event name or a delivery id.
 */

/** The tag keys of the verification instrument. */
const Tag = { outcome: "outcome" } as const;

/** One verification that reached an answer, by outcome. */
export const verifyOutcomes = Metric.counter("effected.webhooks.verify.outcomes", {
	description: "Webhook verifications, by outcome",
	attributes: { unit: "{verification}" },
	incremental: true,
});

/**
 * How a verification ended: `valid`, one of the typed failure reasons, or `other` for a failure that is none of them.
 */
export type VerifyOutcome = "valid" | WebhookVerificationError["reason"] | "other";

/**
 * Counts one verification by its outcome.
 *
 * @remarks
 * A success is `valid`, a typed `WebhookVerificationError` is its reason, and a defect or any other failure is `other`.
 * An interrupted verification has no outcome and is not counted. `Effect.onExit` runs the handler uninterruptibly and
 * the update is `Effect<void>`, so recording cannot fail, delay an interrupt, or change the error and requirement
 * types.
 */
export const observeVerification = <A, E, R>(self: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
	Effect.onExit(self, (exit) => {
		const outcome: Option.Option<VerifyOutcome> = Exit.isSuccess(exit)
			? Option.some("valid")
			: Option.match(Cause.findErrorOption(exit.cause), {
					onSome: (error) => Option.some(error instanceof WebhookVerificationError ? error.reason : "other"),
					onNone: () => (Exit.hasInterrupts(exit) ? Option.none() : Option.some("other")),
				});
		return Option.isNone(outcome)
			? Effect.void
			: Metric.update(Metric.withAttributes(verifyOutcomes, { [Tag.outcome]: outcome.value }), 1);
	});
