import { assert, describe, it } from "@effect/vitest";
import { TelemetryRedaction } from "@effected/kit";
import type { OtlpExportedSpan } from "@effected/testing";
import { OtlpCapture } from "@effected/testing";
import { ConfigProvider, Console, Effect, Exit, Layer, Logger, Schema } from "effect";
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

/** Runs `main` with `telemetry`, whose release is the exporter's final flush; the exit and what the CLI wrote to stderr. */
const runMain = (telemetry: Layer.Layer<never, unknown>) =>
	Effect.gen(function* () {
		const stderr: Array<string> = [];
		const console_: Console.Console = Object.assign(Object.create(console) as Console.Console, {
			log: () => {},
			error: (...args: ReadonlyArray<unknown>) => stderr.push(args.map(String).join(" ")),
		});
		const exit = yield* CliRuntime.main(program, { platform: Layer.empty, telemetry }).pipe(
			Effect.exit,
			Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromUnknown({})),
			Effect.provideService(Console.Console, console_),
		);
		return { exit, stderr };
	});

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
			assert.isTrue(Exit.isFailure(plain.exit));
			const shipped = control.spans.find((span) => span.name === "Tool.run");
			assert.include(failureText(shipped), SECRET, "control: without redaction the path is exported");

			const capture = OtlpCapture.make();
			const { exit } = yield* runMain(TelemetryRedaction.layer(otlp(capture)));
			assert.isTrue(Exit.isFailure(exit));
			const span = capture.spans.find((candidate) => candidate.name === "Tool.run");
			assert.strictEqual(span?.status.message, "RepoError");
			assert.strictEqual(span?.events[0]?.attributes["exception.type"], "RepoError");
			assert.notInclude(failureText(span), SECRET);
		}),
	);

	it.effect("the exported failure report is rebuilt from the redacted cause, and the CLI's stderr keeps it whole", () =>
		Effect.gen(function* () {
			const control = OtlpCapture.make();
			const plain = yield* runMain(otlp(control));
			const plainBodies = control.logs.map((record) => String(record.body));
			assert.isTrue(
				plainBodies.some((body) => body.includes(SECRET)),
				"control: without redaction the exported report names the path",
			);

			const capture = OtlpCapture.make();
			const { stderr } = yield* runMain(TelemetryRedaction.layer(otlp(capture)));
			const bodies = capture.logs.map((record) => String(record.body));
			assert.deepStrictEqual(bodies, ["[FAIL] RepoError"]);
			assert.strictEqual(capture.logs[0]?.severityText, "Error");
			// The CLI's own report is the same with redaction as without, path included.
			assert.deepStrictEqual(stderr, plain.stderr);
			assert.isTrue(stderr.some((line) => line.includes(SECRET)));
		}),
	);

	it.effect("a logger the redacted layer adds gets the one redacted line, and a logger beside it the full report", () =>
		Effect.gen(function* () {
			const added: Array<string> = [];
			const extra = Logger.make((options) => {
				added.push(String(options.message));
			});
			const { stderr } = yield* runMain(TelemetryRedaction.layer(Logger.layer([extra], { mergeWithExisting: true })));
			assert.deepStrictEqual(added, ["[FAIL] RepoError"]);
			assert.isTrue(stderr.some((line) => line.includes(SECRET)));
		}),
	);
});
