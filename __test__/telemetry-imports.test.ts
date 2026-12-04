import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assert, describe, it } from "vitest";

/**
 * A kit library emits spans and metrics through Effect's own services and never picks where they go. Importing an
 * exporter, or installing a tracer, is the application's decision, so library source does neither. Only the carriers
 * that own an entry point (`cli-kit`, `mcp-kit`, `github-actions`) may install a tracer.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A telemetry exporter named as a module specifier, after `from`, `import(` or `require(`. */
const EXPORTER_IMPORT =
	/(?:from|import\(|require\()\s*["'](?:effect\/observability(?:\/[^"']*)?|@effect\/opentelemetry(?:\/[^"']*)?|@opentelemetry\/[^"']*)["']/;

/**
 * Ways to install a tracer, set its level or override sampling: `Layer.setTracer`, `withTracer(`, any value use of
 * `Tracer.Tracer` or `Tracer.MinimumTraceLevel` (the provide in every form: pipeable, data-first, `Layer.succeed`, or
 * split across lines), and a `sampled:` key in span options. A type annotation (`: Tracer.Tracer`, `<Tracer.Tracer>`,
 * `| Tracer.Tracer`) does not match, and neither do `withTracerEnabled(` and `withTracerTiming(`.
 */
const TRACER_INSTALL =
	/Layer\.setTracer|withTracer\(|(?<![:<|]\s*)\bTracer\.(?:MinimumTraceLevel|Tracer)\b(?!\.)|\bsampled\s*:/;

/** A fixture string of source text for a scanner test, not an import itself. */
const FIXTURE_LINE = /^\s*(?:source:\s*)?["'`]/;

/**
 * Packages that may install a tracer: the carriers that own an entry point, and the private test kit, which is not a
 * library and whose `SpanCapture` exists to install a capturing tracer. The test kit stays under the exporter rule.
 */
const TRACER_OWNERS = [
	"packages/cli-kit/src/",
	"packages/mcp-kit/src/",
	"packages/github-actions/src/",
	"packages/testing/src/",
];

/** A line that is a comment, so TSDoc naming these APIs does not count. */
function isCommentLine(line: string): boolean {
	const trimmed = line.trim();
	return trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*");
}

/** The lines of `text` that import a telemetry exporter. */
function exporterImportLines(text: string): readonly number[] {
	const hits: number[] = [];
	text.split("\n").forEach((line, index) => {
		if (EXPORTER_IMPORT.test(line) && !FIXTURE_LINE.test(line)) {
			hits.push(index + 1);
		}
	});
	return hits;
}

/** The lines of `text` that install a tracer or set its minimum level, comments skipped. */
function tracerInstallLines(text: string): readonly number[] {
	const hits: number[] = [];
	text.split("\n").forEach((line, index) => {
		if (TRACER_INSTALL.test(line) && !isCommentLine(line)) {
			hits.push(index + 1);
		}
	});
	return hits;
}

/** Tracked library source files. */
function libraryFiles(): readonly string[] {
	const out = execFileSync("git", ["ls-files", "-z", "--", ":(glob)packages/*/src/**"], {
		cwd: ROOT,
		encoding: "utf8",
		maxBuffer: 64 * 1024 * 1024,
	});
	return out
		.split("\0")
		.filter(Boolean)
		.filter((file) => /\.(?:ts|tsx|mts)$/.test(file));
}

describe("library source stays out of telemetry wiring", () => {
	it("flags an exporter import in every spelling (positive control)", () => {
		assert.deepEqual(exporterImportLines('import { Otlp } from "effect/observability";'), [1]);
		assert.deepEqual(exporterImportLines('import * as Otlp from "effect/observability/Otlp";'), [1]);
		assert.deepEqual(exporterImportLines('import { NodeSdk } from "@effect/opentelemetry";'), [1]);
		assert.deepEqual(exporterImportLines('const m = await import("@opentelemetry/api");'), [1]);
	});

	it("accepts an unrelated import and a fixture string", () => {
		assert.deepEqual(exporterImportLines('import { Effect } from "effect";'), []);
		assert.deepEqual(exporterImportLines("\t\tsource: 'import { A } from \"effect/observability\";',"), []);
		assert.deepEqual(exporterImportLines("'import { A } from \"@effect/opentelemetry\";',"), []);
	});

	it("flags tracer installs and skips comments and the other tracer combinators", () => {
		assert.deepEqual(tracerInstallLines("const l = Layer.setTracer(tracer);"), [1]);
		assert.deepEqual(tracerInstallLines("effect.pipe(Effect.withTracer(tracer))"), [1]);
		assert.deepEqual(tracerInstallLines("Effect.provideService(Tracer.MinimumTraceLevel, 'Info')"), [1]);
		assert.deepEqual(tracerInstallLines("Effect.provideService(effect, Tracer.MinimumTraceLevel, 'Info')"), [1]);
		assert.deepEqual(tracerInstallLines("const quiet = Layer.succeed(Tracer.MinimumTraceLevel, 'Info');"), [1]);
		assert.deepEqual(tracerInstallLines("const quiet = Layer.succeed(Tracer.MinimumTraceLevel)('Info');"), [1]);
		assert.deepEqual(tracerInstallLines("Effect.provideService(effect, Tracer.Tracer, tracer)"), [1]);
		assert.deepEqual(tracerInstallLines("const traced = Layer.succeed(Tracer.Tracer, tracer);"), [1]);
		assert.deepEqual(
			tracerInstallLines("Effect.provideService(\n\teffect,\n\tTracer.MinimumTraceLevel,\n\t'Info',\n)"),
			[3],
		);
		assert.deepEqual(tracerInstallLines('Effect.withSpan("effected.x.Y.z", { sampled: false })'), [1]);
		assert.deepEqual(tracerInstallLines("const make = (tracer: Tracer.Tracer) => tracer;"), []);
		assert.deepEqual(tracerInstallLines("type T = Context.Context<Tracer.Tracer>;"), []);
		assert.deepEqual(tracerInstallLines("const span: Tracer.Span = parent;"), []);
		assert.deepEqual(tracerInstallLines("effect.pipe(Effect.withTracerEnabled(false))"), []);
		assert.deepEqual(tracerInstallLines("effect.pipe(Effect.withTracerTiming(true))"), []);
		assert.deepEqual(tracerInstallLines(" * Do not call Layer.setTracer or withTracer( here."), []);
		assert.deepEqual(tracerInstallLines("\t// Effect.withTracer(tracer)"), []);
		assert.deepEqual(tracerInstallLines("/* Layer.setTracer */"), []);
	});

	it("finds no exporter import in library source", () => {
		const files = libraryFiles();
		assert.isAbove(files.length, 500, "the scan must reach the tree it guards");
		const offences = files.flatMap((file) =>
			exporterImportLines(readFileSync(join(ROOT, file), "utf8")).map((line) => `${file}:${line}`),
		);
		assert.deepEqual(offences, []);
	});

	it("installs a tracer only in the carriers that own an entry point", () => {
		const offences = libraryFiles()
			.filter((file) => !TRACER_OWNERS.some((owner) => file.startsWith(owner)))
			.flatMap((file) => tracerInstallLines(readFileSync(join(ROOT, file), "utf8")).map((line) => `${file}:${line}`));
		assert.deepEqual(offences, []);
	});
});
