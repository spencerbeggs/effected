import { assert, describe, it, vi } from "@effect/vitest";
import type { Layer } from "effect";
import { ConfigProvider, Console, Effect, Option, Tracer } from "effect";
import { TraceLevel } from "../src/index.js";

const withEnv = (env: Record<string, string>) => Effect.provide(ConfigProvider.layer(ConfigProvider.fromUnknown(env)));

const currentLevel = Effect.gen(function* () {
	return yield* Tracer.MinimumTraceLevel;
});

/** The `Tracer.MinimumTraceLevel` a program sees under the layer. */
const levelUnder = (layer: Layer.Layer<never>) => Effect.provide(currentLevel, layer);

describe("TraceLevel", () => {
	it("parses every spelling in any case, and nothing else", () => {
		assert.deepStrictEqual(TraceLevel.parse("DEBUG"), Option.some("Debug"));
		assert.deepStrictEqual(TraceLevel.parse("Warning"), Option.some("Warn"));
		assert.deepStrictEqual(TraceLevel.parse("none"), Option.some("None"));
		assert.deepStrictEqual(TraceLevel.parse("verbose"), Option.none());
		assert.deepStrictEqual(TraceLevel.parse("constructor"), Option.none(), "no inherited key matches");
		assert.deepStrictEqual(
			[...TraceLevel.spellings.keys()],
			["all", "trace", "debug", "info", "warn", "warning", "error", "fatal", "none"],
		);
	});

	it.effect("read: unset and empty set nothing and warn nothing", () =>
		Effect.gen(function* () {
			const unset = yield* TraceLevel.read("APP_TRACE_LEVEL").pipe(withEnv({}));
			assert.deepStrictEqual(unset, { level: Option.none(), invalid: Option.none() });
			const empty = yield* TraceLevel.read("APP_TRACE_LEVEL").pipe(withEnv({ APP_TRACE_LEVEL: "" }));
			assert.deepStrictEqual(empty, { level: Option.none(), invalid: Option.none() });
		}),
	);

	it.effect(
		"read: a bad value sets nothing and carries one warning naming the variable, the value and the spellings",
		() =>
			Effect.gen(function* () {
				const reading = yield* TraceLevel.read("APP_TRACE_LEVEL").pipe(withEnv({ APP_TRACE_LEVEL: "loud" }));
				assert.deepStrictEqual(reading.level, Option.none());
				assert.deepStrictEqual(
					reading.invalid,
					Option.some(
						"APP_TRACE_LEVEL=loud is not a trace level (all|trace|debug|info|warn|warning|error|fatal|none); ignoring it",
					),
				);
			}),
	);

	it.effect("layerFromEnv sets Tracer.MinimumTraceLevel from the variable", () =>
		Effect.gen(function* () {
			const level = yield* levelUnder(TraceLevel.layerFromEnv("APP_TRACE_LEVEL")).pipe(
				withEnv({ APP_TRACE_LEVEL: "debug" }),
			);
			assert.strictEqual(level, "Debug");
		}),
	);

	it.effect("layerFromEnv leaves the ambient level when the variable is unset", () =>
		Effect.gen(function* () {
			const ambient = yield* currentLevel;
			const level = yield* levelUnder(TraceLevel.layerFromEnv("APP_TRACE_LEVEL")).pipe(withEnv({}));
			assert.strictEqual(level, ambient);
		}),
	);

	it.effect("layerFromEnv warns once, on stderr, for a bad value, and leaves the ambient level", () =>
		Effect.acquireUseRelease(
			Effect.sync(() => ({
				log: vi.spyOn(globalThis.console, "log").mockImplementation(() => {}),
				error: vi.spyOn(globalThis.console, "error").mockImplementation(() => {}),
			})),
			(spies) =>
				Effect.gen(function* () {
					const ambient = yield* currentLevel;
					const level = yield* levelUnder(TraceLevel.layerFromEnv("APP_TRACE_LEVEL")).pipe(
						withEnv({ APP_TRACE_LEVEL: "loud" }),
						Effect.provideService(Console.Console, globalThis.console),
					);
					assert.strictEqual(level, ambient);
					assert.strictEqual(spies.log.mock.calls.length, 0, "nothing on stdout");
					const warnings = spies.error.mock.calls.filter((call) =>
						call.map(String).join(" ").includes("APP_TRACE_LEVEL=loud"),
					);
					assert.strictEqual(warnings.length, 1);
				}),
			(spies) =>
				Effect.sync(() => {
					spies.log.mockRestore();
					spies.error.mockRestore();
				}),
		),
	);
});
