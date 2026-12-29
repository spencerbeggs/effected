import { assert, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { SpanCapture } from "@effected/testing";
import { Effect, Layer, Path, Tracer } from "effect";
import { SourceBoundary } from "../src/testing.js";

const BOUNDARY = "effected.workspaces.SourceBoundary.scan";
const DETAIL = "effected.workspaces.sourceWalk.walkSources";

const Volume = Layer.mergeAll(MemoryFileSystem.layerWith({ "/repo/src/a.ts": "export const a = 1;\n" }), Path.layer);

const scan = SourceBoundary.scan({ root: "/repo/src", rules: ["process"] });

const sampledOf = (spans: ReadonlyArray<{ readonly name: string; readonly sampled: boolean }>, name: string) =>
	spans.find((span) => span.name === name)?.sampled;

it.effect("a detail span is sampled by default, with its boundary parent", () =>
	Effect.gen(function* () {
		const { exit, spans } = yield* SpanCapture.run(scan).pipe(Effect.provide(Volume));
		assert.strictEqual(exit._tag, "Success");
		assert.strictEqual(sampledOf(spans, BOUNDARY), true);
		assert.strictEqual(sampledOf(spans, DETAIL), true);
		assert.strictEqual(spans.find((span) => span.name === DETAIL)?.parent._tag, "Some");
	}),
);

it.effect("an Info minimum trace level drops the detail span and keeps the boundary span", () =>
	Effect.gen(function* () {
		const { exit, spans } = yield* SpanCapture.run(scan).pipe(
			Effect.provideService(Tracer.MinimumTraceLevel, "Info"),
			Effect.provide(Volume),
		);
		assert.strictEqual(exit._tag, "Success");
		assert.strictEqual(sampledOf(spans, BOUNDARY), true);
		assert.strictEqual(sampledOf(spans, DETAIL), false);
	}),
);
