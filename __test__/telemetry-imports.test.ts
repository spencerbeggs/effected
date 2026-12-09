import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { SyntaxKind, computeLineStarts } from "typescript/ast";
import { assert, describe, it } from "vitest";
import { sourceFiles } from "../lib/scripts/span-index.js";
import type { Token } from "./support/tokenize.js";
import { tokenize } from "./support/tokenize.js";

/**
 * A kit library emits spans and metrics through Effect's own services and never picks where they go. Importing an
 * exporter, or installing a tracer, is the application's decision, so library source does neither. Only the carriers
 * that own an entry point (`cli-kit`, `mcp-kit`, `github-actions`) may install a tracer.
 */

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

/** A telemetry exporter named as a module specifier, after `from`, `import(` or `require(`. */
const EXPORTER_IMPORT =
	/(?:from|import\(|require\()\s*["'](?:effect\/observability(?:\/[^"']*)?|@effect\/opentelemetry(?:\/[^"']*)?|@opentelemetry\/[^"']*)["']/;

/** The modules that hold core's tracer and trace-level references, and the namespace each is under on `effect`. */
const REFERENCE_MODULES: ReadonlyMap<string, string> = new Map([
	["effect/Tracer", "Tracer"],
	["effect/References", "References"],
]);

const NAMESPACES: ReadonlySet<string> = new Set(REFERENCE_MODULES.values());

/**
 * The references a library may not provide. `effect/Tracer` declares both, and `effect/References` re-exports both
 * under the same names, so `References.Tracer` and `References.MinimumTraceLevel` are the same two values.
 */
const TRACE_REFERENCES: ReadonlySet<string> = new Set(["MinimumTraceLevel", "Tracer"]);

/** A named import that is itself an install: the combinator, taken from its module with no namespace in front. */
const INSTALL_IMPORTS: ReadonlyMap<string, string> = new Map([
	["effect/Layer", "setTracer"],
	["effect/Effect", "withTracer"],
]);

/** A token before a name that makes it a type: an annotation, a type argument, a union or intersection member. */
const TYPE_LEADERS: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.ColonToken,
	SyntaxKind.LessThanToken,
	SyntaxKind.BarToken,
	SyntaxKind.AmpersandToken,
	SyntaxKind.ExtendsKeyword,
	SyntaxKind.ImplementsKeyword,
	SyntaxKind.AsKeyword,
	SyntaxKind.SatisfiesKeyword,
]);

const OPENERS: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.OpenParenToken,
	SyntaxKind.OpenBracketToken,
	SyntaxKind.OpenBraceToken,
]);

const CLOSERS: ReadonlySet<SyntaxKind> = new Set([
	SyntaxKind.CloseParenToken,
	SyntaxKind.CloseBracketToken,
	SyntaxKind.CloseBraceToken,
]);

/**
 * The bracket that encloses the token at `from`, looking `step` tokens at a time: the first opener (backward) or
 * closer (forward) with no partner in between. A `<` or `>` counts only outside a nested `()`, `[]` or `{}`, which
 * balances as a whole, so a comparison inside a call argument does not unbalance the scan.
 */
const enclosing = (tokens: ReadonlyArray<Token>, from: number, step: -1 | 1): SyntaxKind | undefined => {
	const [enter, leave, angleEnter, angleLeave] =
		step === -1
			? [OPENERS, CLOSERS, SyntaxKind.LessThanToken, SyntaxKind.GreaterThanToken]
			: [CLOSERS, OPENERS, SyntaxKind.GreaterThanToken, SyntaxKind.LessThanToken];
	let depth = 0;
	let angles = 0;
	for (let i = from + step; i >= 0 && i < tokens.length; i += step) {
		const kind = tokens[i]?.kind;
		if (kind === undefined) break;
		if (leave.has(kind)) depth += 1;
		else if (enter.has(kind)) {
			if (depth === 0) return kind;
			depth -= 1;
		} else if (depth === 0 && kind === angleLeave) angles += 1;
		else if (depth === 0 && kind === angleEnter) {
			if (angles === 0) return kind;
			angles -= 1;
		}
	}
	return undefined;
};

/**
 * The lines of `text` that install a tracer, set its level or override sampling, read from tokens, so a comment or
 * a string that names these APIs does not count.
 *
 * @remarks
 * A hit is any of:
 *
 * - `<anything>.setTracer`, and `withTracer` called or reached as a member. `withTracerEnabled` and
 *   `withTracerTiming` are other identifiers.
 * - A value use of `Tracer.Tracer`, `Tracer.MinimumTraceLevel`, `References.Tracer` or
 *   `References.MinimumTraceLevel`: the provide in every form (pipeable, data-first, `Layer.succeed`, split across
 *   lines). The namespace may be renamed on import (`import * as T from "effect/Tracer"`,
 *   `import { References as R } from "effect"`).
 * - A named import of `MinimumTraceLevel` or `Tracer` from `effect/Tracer` or `effect/References`, or of `setTracer`
 *   from `effect/Layer` or `withTracer` from `effect/Effect`, unless the import or the specifier is `type`. The
 *   import line is the hit, since the bare name that follows cannot be told from a local of the same name.
 * - A `sampled:` key in span options.
 *
 * A reference in a type position is not a hit: after `:`, `<`, `|`, `&`, `extends`, `implements`, `as` or
 * `satisfies`, or anywhere in a type argument list (`Effect.Effect<void, never, Tracer.Tracer>`, on one line or
 * several). Nor is a member read off the reference (`Tracer.Tracer.key`).
 *
 * Known limits: a reference after `:` is read as an annotation, so a value in an object literal or a ternary's
 * else branch is missed; a re-export (`export { Tracer } from "effect/Tracer"`) and a dynamic `import()` are not
 * read.
 */
function tracerInstallLines(text: string): readonly number[] {
	const tokens = tokenize(text);
	const lineStarts = computeLineStarts(text);
	const lineOf = (index: number): number => {
		const position = tokens[index]?.start ?? 0;
		let line = 0;
		while (line + 1 < lineStarts.length && (lineStarts[line + 1] ?? Number.POSITIVE_INFINITY) <= position) line += 1;
		return line + 1;
	};
	const is = (index: number, kind: SyntaxKind, value?: string): boolean =>
		tokens[index]?.kind === kind && (value === undefined || tokens[index]?.value === value);
	const hits = new Set<number>();
	const namespaces = new Set(NAMESPACES);

	// Imports first: they name the hits that need no use site, and the local names a namespace goes by.
	for (let i = 0; i < tokens.length; i += 1) {
		if (!is(i, SyntaxKind.ImportKeyword) || is(i - 1, SyntaxKind.DotToken) || is(i + 1, SyntaxKind.OpenParenToken)) {
			continue;
		}
		let from = i + 1;
		while (from < tokens.length && !is(from, SyntaxKind.FromKeyword) && !is(from, SyntaxKind.SemicolonToken)) from += 1;
		if (!is(from, SyntaxKind.FromKeyword) || !is(from + 1, SyntaxKind.StringLiteral)) continue;
		const module = tokens[from + 1]?.value ?? "";
		// `import type { … }` and `import type * as …` bind types only; `import type from "…"` binds a default
		// named `type`.
		if (is(i + 1, SyntaxKind.TypeKeyword) && !is(i + 2, SyntaxKind.FromKeyword) && !is(i + 2, SyntaxKind.CommaToken)) {
			continue;
		}
		const namespace = REFERENCE_MODULES.get(module);
		for (let j = i + 1; j < from; j += 1) {
			// `* as Local`
			if (is(j, SyntaxKind.AsteriskToken) && is(j + 1, SyntaxKind.AsKeyword)) {
				if (namespace !== undefined) namespaces.add(tokens[j + 2]?.value ?? "");
				continue;
			}
			// A specifier starts after `{` or `,`: `name`, `name as local`, `type name`.
			if (!is(j - 1, SyntaxKind.OpenBraceToken) && !is(j - 1, SyntaxKind.CommaToken)) continue;
			const typeOnly =
				is(j, SyntaxKind.TypeKeyword) && !is(j + 1, SyntaxKind.CommaToken) && !is(j + 1, SyntaxKind.CloseBraceToken);
			if (typeOnly) continue;
			const name = tokens[j]?.value ?? "";
			const local = is(j + 1, SyntaxKind.AsKeyword) ? (tokens[j + 2]?.value ?? name) : name;
			if (namespace !== undefined && TRACE_REFERENCES.has(name)) hits.add(lineOf(j));
			if (INSTALL_IMPORTS.get(module) === name) hits.add(lineOf(j));
			if (module === "effect" && NAMESPACES.has(name)) namespaces.add(local);
		}
	}

	for (let i = 0; i < tokens.length; i += 1) {
		if (!is(i, SyntaxKind.Identifier)) continue;
		const value = tokens[i]?.value ?? "";
		const member = is(i - 1, SyntaxKind.DotToken);
		if (value === "setTracer" && member) {
			hits.add(lineOf(i));
			continue;
		}
		if (value === "withTracer" && (member || is(i + 1, SyntaxKind.OpenParenToken))) {
			hits.add(lineOf(i));
			continue;
		}
		// `sampled: …`, but not the `sampled` of `a ? sampled : b`.
		if (value === "sampled" && is(i + 1, SyntaxKind.ColonToken) && !is(i - 1, SyntaxKind.QuestionToken)) {
			hits.add(lineOf(i));
			continue;
		}
		if (
			!namespaces.has(value) ||
			!is(i + 1, SyntaxKind.DotToken) ||
			!is(i + 2, SyntaxKind.Identifier) ||
			!TRACE_REFERENCES.has(tokens[i + 2]?.value ?? "") ||
			is(i + 3, SyntaxKind.DotToken)
		) {
			continue;
		}
		const before = tokens[i - 1]?.kind;
		if (before !== undefined && TYPE_LEADERS.has(before)) continue;
		if (
			enclosing(tokens, i, -1) === SyntaxKind.LessThanToken &&
			enclosing(tokens, i + 2, 1) === SyntaxKind.GreaterThanToken
		) {
			continue;
		}
		hits.add(lineOf(i));
	}
	return [...hits].sort((a, b) => a - b);
}

/** A fixture string of source text for a scanner test, not an import itself. */
const FIXTURE_LINE = /^\s*(?:source:\s*)?["'`]/;

/**
 * Packages that may install a tracer: the carriers that own an entry point, and the private test kit, which is not a
 * library and whose `SpanCapture` exists to install a capturing tracer. The test kit stays under the exporter rule.
 * One file is exempt on its own: `kit`'s `TraceLevel.ts`, whose `layerFromEnv` sets `MinimumTraceLevel` only in a
 * layer the application provides to its own entry point, so the application still makes the decision.
 */
const TRACER_OWNERS = [
	"packages/cli-kit/src/",
	"packages/mcp-kit/src/",
	"packages/github-actions/src/",
	"packages/testing/src/",
	"packages/kit/src/TelemetryRedaction.ts",
	"packages/kit/src/TraceLevel.ts",
];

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

/** Library source files on disk, tracked or untracked and not ignored: the files the span scanner reads. */
function libraryFiles(): readonly string[] {
	return sourceFiles(ROOT).filter((file) => /\.(?:ts|tsx|mts)$/.test(file));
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
		assert.deepEqual(tracerInstallLines("/**\n * Do not call Layer.setTracer or withTracer( here.\n */"), []);
		assert.deepEqual(tracerInstallLines("\t// Effect.withTracer(tracer)"), []);
		assert.deepEqual(tracerInstallLines("/* Layer.setTracer */"), []);
		assert.deepEqual(tracerInstallLines("const text = 'Layer.setTracer(Tracer.Tracer)';"), []);
	});

	it("flags core's References aliases of the tracer and the trace level", () => {
		assert.deepEqual(tracerInstallLines("Effect.provideService(effect, References.MinimumTraceLevel, 'Info')"), [1]);
		assert.deepEqual(
			tracerInstallLines("effect.pipe(Effect.provideService(References.MinimumTraceLevel, 'Info'))"),
			[1],
		);
		assert.deepEqual(tracerInstallLines("const quiet = Layer.succeed(References.MinimumTraceLevel, 'Info');"), [1]);
		assert.deepEqual(tracerInstallLines("Effect.provideService(effect, References.Tracer, tracer)"), [1]);
		assert.deepEqual(tracerInstallLines("const traced = Layer.succeed(References.Tracer)(tracer);"), [1]);
		assert.deepEqual(tracerInstallLines("Effect.provideService(\n\teffect,\n\tReferences.Tracer,\n\ttracer,\n)"), [3]);
		// The same module's other references are not the tracer's.
		assert.deepEqual(tracerInstallLines("Effect.provideService(effect, References.CurrentLogLevel, 'Debug')"), []);
		assert.deepEqual(tracerInstallLines("const on = yield* References.TracerEnabled;"), []);
		assert.deepEqual(tracerInstallLines("const make = (tracer: References.Tracer) => tracer;"), []);
	});

	it("flags a named import of either reference, and of a combinator that installs a tracer", () => {
		assert.deepEqual(tracerInstallLines('import { MinimumTraceLevel } from "effect/Tracer";'), [1]);
		assert.deepEqual(tracerInstallLines('import { MinimumTraceLevel } from "effect/References";'), [1]);
		assert.deepEqual(tracerInstallLines('import { Tracer } from "effect/Tracer";'), [1]);
		assert.deepEqual(tracerInstallLines('import { Tracer } from "effect/References";'), [1]);
		assert.deepEqual(tracerInstallLines('import { MinimumTraceLevel as Level } from "effect/Tracer";'), [1]);
		assert.deepEqual(tracerInstallLines('import { type Span, MinimumTraceLevel } from "effect/Tracer";'), [1]);
		assert.deepEqual(tracerInstallLines('import {\n\ttype Span,\n\tMinimumTraceLevel,\n} from "effect/Tracer";'), [3]);
		assert.deepEqual(tracerInstallLines('import { setTracer } from "effect/Layer";'), [1]);
		assert.deepEqual(tracerInstallLines('import { withTracer } from "effect/Effect";'), [1]);
		// A type-only import cannot provide anything, and the namespace on `effect` is how the allowed types are reached.
		assert.deepEqual(tracerInstallLines('import type { Tracer } from "effect/Tracer";'), []);
		assert.deepEqual(tracerInstallLines('import { type Tracer, type Span } from "effect/Tracer";'), []);
		assert.deepEqual(tracerInstallLines('import type { MinimumTraceLevel } from "effect/References";'), []);
		assert.deepEqual(tracerInstallLines('import { Tracer, References } from "effect";'), []);
		assert.deepEqual(tracerInstallLines('import { CurrentTraceLevel, type Span } from "effect/Tracer";'), []);
		assert.deepEqual(tracerInstallLines('import { MinimumTraceLevel } from "./levels.js";'), []);
		assert.deepEqual(tracerInstallLines('import { succeed } from "effect/Layer";'), []);
		assert.deepEqual(tracerInstallLines("const text = 'import { MinimumTraceLevel } from \"effect/Tracer\";';"), []);
	});

	it("follows a namespace renamed on import", () => {
		assert.deepEqual(
			tracerInstallLines('import * as T from "effect/Tracer";\nEffect.provideService(e, T.MinimumTraceLevel, "Info")'),
			[2],
		);
		assert.deepEqual(
			tracerInstallLines('import * as Refs from "effect/References";\nLayer.succeed(Refs.Tracer, tracer)'),
			[2],
		);
		assert.deepEqual(
			tracerInstallLines('import { References as R } from "effect";\nLayer.succeed(R.MinimumTraceLevel, "Info")'),
			[2],
		);
		assert.deepEqual(
			tracerInstallLines('import { Tracer as T } from "effect";\nEffect.provideService(effect, T.Tracer, tracer)'),
			[2],
		);
		// A rename of another module's namespace is not the tracer's.
		assert.deepEqual(
			tracerInstallLines('import * as T from "effect/Layer";\nEffect.provideService(effect, T.Tracer, tracer)'),
			[],
		);
		assert.deepEqual(tracerInstallLines('import type * as T from "effect/Tracer";\nconst f = (t: T.Tracer) => t;'), []);
	});

	it("passes a reference in a type position, and still flags the value beside it", () => {
		assert.deepEqual(tracerInstallLines("const run: Effect.Effect<void, never, Tracer.Tracer> = program;"), []);
		assert.deepEqual(tracerInstallLines("const run: Effect.Effect<void, never, References.Tracer> = program;"), []);
		assert.deepEqual(tracerInstallLines("type R = Layer.Layer<Tracer.Tracer, never, Scope.Scope>;"), []);
		assert.deepEqual(tracerInstallLines("type R = Effect.Effect<\n\tvoid,\n\tnever,\n\tTracer.Tracer\n>;"), []);
		assert.deepEqual(tracerInstallLines("type R = Effect.Effect<void, never, Scope.Scope | Tracer.Tracer>;"), []);
		assert.deepEqual(tracerInstallLines("type R = Scope.Scope & Tracer.Tracer;"), []);
		assert.deepEqual(tracerInstallLines("type R = Map<(a: number) => string, Tracer.Tracer>;"), []);
		assert.deepEqual(tracerInstallLines("interface Mine extends Tracer.Tracer {}"), []);
		assert.deepEqual(tracerInstallLines("const t = value as Tracer.Tracer;"), []);
		assert.deepEqual(tracerInstallLines("const key = Tracer.Tracer.key;"), []);
		// A value argument after a comma is a provide, with or without type arguments or a comparison around it.
		assert.deepEqual(tracerInstallLines("Effect.provideService(effect, Tracer.Tracer, tracer)"), [1]);
		assert.deepEqual(tracerInstallLines("provide<A, E>(effect, Tracer.Tracer, tracer)"), [1]);
		assert.deepEqual(tracerInstallLines("provide(a < b, Tracer.Tracer, tracer)"), [1]);
		assert.deepEqual(tracerInstallLines("provide(a > b, Tracer.Tracer, tracer)"), [1]);
		assert.deepEqual(tracerInstallLines("const pair = [level, Tracer.MinimumTraceLevel];"), [1]);
		assert.deepEqual(
			tracerInstallLines("const run: Effect.Effect<void, never, Tracer.Tracer> = provide(e, Tracer.Tracer, t);"),
			[1],
		);
		assert.deepEqual(
			tracerInstallLines("type R = Effect.Effect<void, never, Tracer.Tracer>;\nLayer.succeed(Tracer.Tracer, t);"),
			[2],
		);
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
