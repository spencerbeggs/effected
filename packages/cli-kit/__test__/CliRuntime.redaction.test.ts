import { assert, describe, it } from "@effect/vitest";
import { TelemetryRedaction } from "@effected/kit";
import type { OtlpExportedSpan } from "@effected/testing";
import { OtlpCapture } from "@effected/testing";
import { ConfigProvider, Console, Effect, Exit, Layer, Schema } from "effect";
import { Otlp } from "effect/observability";
import { CliRuntime } from "../src/CliRuntime.js";

const SECRET = "/Users/someone/private/repo";

class RepoError extends Schema.TaggedError<RepoError>()("RepoError", { message: Schema.String }) {}

const program = Effect.fail(RepoError.make({ message: `cannot read ${SECRET}/config.toml` })).pipe(
	Effect.withSpan("Tool.run"),
);

const otlp = (capture: OtlpCapture) =>
	Otlp.layerJson({ baseUrl: "http://collector.test", resource: { serviceName: "redaction" } }).pipe(
		Layer.provide(capture.layer),
	);

const quiet: Console.Console = Object.assign(Object.create(console) as Console.Console, {
	log: () => {},
	error: () => {},
});

/** Runs `main` with `telemetry`; its release is the exporter's final flush. */
const runMain = (telemetry: Layer.Layer<never, unknown>) =>
	CliRuntime.main(program, { platform: Layer.empty, telemetry }).pipe(
		Effect.exit,
		Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
		Effect.provideService(Console.Console, quiet),
	);

const failureText = (exported: OtlpExportedSpan | undefined): string =>
	[
		exported?.status.message ?? "",
		...(exported?.events ?? []).flatMap((event) => [
			String(event.attributes["exception.message"]),
			String(event.attributes["exception.stacktrace"]),
		]),
	].join("\n");

describe("CliRuntime.main with TelemetryRedaction", () => {
	it.effect("the released exporter ships the failed span with its tag, not the path the message names", () =>
		Effect.gen(function* () {
			const control = OtlpCapture.make();
			const plain = yield* runMain(otlp(control));
			assert.isTrue(Exit.isFailure(plain));
			const shipped = control.spans.find((span) => span.name === "Tool.run");
			assert.include(failureText(shipped), SECRET, "control: without redaction the path is exported");

			const capture = OtlpCapture.make();
			const exit = yield* runMain(TelemetryRedaction.layer(otlp(capture)));
			assert.isTrue(Exit.isFailure(exit));
			const span = capture.spans.find((candidate) => candidate.name === "Tool.run");
			assert.strictEqual(span?.status.message, "RepoError");
			assert.strictEqual(span?.events[0]?.attributes["exception.type"], "RepoError");
			assert.notInclude(failureText(span), SECRET);
		}),
	);
});
