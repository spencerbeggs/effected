import { assert, describe, it } from "@effect/vitest";
import { TelemetryRedaction } from "@effected/kit";
import type { OtlpExportedSpan } from "@effected/testing";
import { OtlpCapture } from "@effected/testing";
import { Cause, Effect, Exit, Layer, Schema, Scope } from "effect";
import { Tool, Toolkit } from "effect/ai";
import { Otlp, OtlpExporter } from "effect/observability";
import { McpStdio, McpTelemetry, McpToolkit } from "../src/index.js";
import { McpHarness } from "../src/testing.js";

const SECRET = "/Users/someone/private/repo";

const Read = Tool.make("read", {
	description: "Read the config.",
	parameters: Tool.EmptyParams,
	success: Schema.String,
});
const Log = Tool.make("log", {
	description: "Log a failed read and succeed.",
	parameters: Tool.EmptyParams,
	success: Schema.String,
});
const ReadKit = Toolkit.make(Read, Log);
const ReadTools = McpToolkit.layer(ReadKit).pipe(
	Layer.provide(
		ReadKit.toLayer({
			read: () => Effect.die(new Error(`cannot read ${SECRET}/config.toml`)).pipe(Effect.withSpan("test.Read.handle")),
			log: () =>
				Effect.logError("read failed", Cause.fail(new Error(`cannot read ${SECRET}/config.toml`))).pipe(
					Effect.as("logged"),
					Effect.withSpan("test.Log.handle"),
				),
		}),
	),
);
const server = () => McpStdio.layer({ name: "redaction", version: "0.0.0", registrations: ReadTools });

const otlp = (capture: OtlpCapture) =>
	Otlp.layerJson({ baseUrl: "http://collector.test", resource: { serviceName: "redaction" } }).pipe(
		Layer.provide(capture.layer),
	);

/** Serves one failing tool call under `layer` through `McpTelemetry.make`, then flushes as the crash guard would. */
const serveOnce = (layer: Layer.Layer<OtlpExporter.Flusher>, tool: "read" | "log" = "read") =>
	Effect.gen(function* () {
		const telemetry = McpTelemetry.make({ layer, flush: OtlpExporter.Flusher.use((flusher) => flusher.flush) });
		const scope = yield* Scope.make();
		const harness = yield* McpHarness.make(server().pipe(Layer.provide(telemetry.layer))).pipe(Scope.provide(scope));
		yield* harness.initialize;
		yield* Effect.exit(harness.callTool(tool, {}));
		yield* Effect.promise(telemetry.beforeExit);
		yield* Scope.close(scope, Exit.void);
	});

const failureText = (exported: OtlpExportedSpan | undefined): string =>
	[
		exported?.status.message ?? "",
		...(exported?.events ?? []).flatMap((event) => [
			String(event.attributes["exception.message"]),
			String(event.attributes["exception.stacktrace"]),
		]),
	].join("\n");

describe("McpTelemetry with TelemetryRedaction", () => {
	it.effect("the flush exports the handler's failed span without the path its defect names", () =>
		Effect.gen(function* () {
			const control = OtlpCapture.make();
			yield* serveOnce(otlp(control));
			const shipped = control.spans.find((span) => span.name === "test.Read.handle");
			assert.include(failureText(shipped), SECRET, "control: without redaction the path is exported");

			const capture = OtlpCapture.make();
			yield* serveOnce(TelemetryRedaction.layer(otlp(capture)));
			const span = capture.spans.find((candidate) => candidate.name === "test.Read.handle");
			assert.strictEqual(span?.status.message, "Error");
			assert.notInclude(failureText(span), SECRET);
		}),
	);

	it.effect("a cause logged inside a tool span reaches the span's event redacted, with no loggers option", () =>
		Effect.gen(function* () {
			const eventText = (capture: OtlpCapture) =>
				(capture.spans.find((span) => span.name === "test.Log.handle")?.events ?? [])
					.flatMap((event) => Object.values(event.attributes).map(String))
					.join("\n");
			const control = OtlpCapture.make();
			yield* serveOnce(otlp(control), "log");
			assert.include(eventText(control), SECRET, "control: without redaction the event carries the cause");

			const capture = OtlpCapture.make();
			yield* serveOnce(TelemetryRedaction.layer(otlp(capture)), "log");
			const text = eventText(capture);
			assert.include(text, "Error", "the event is still exported, with the error's name");
			assert.notInclude(text, SECRET);
		}),
	);
});
