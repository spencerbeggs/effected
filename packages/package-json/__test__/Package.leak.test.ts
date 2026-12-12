import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import { CatalogAssemblyError, CatalogResolver, DependencyResolutionError, WorkspaceResolver } from "@effected/npm";
import { Cause, Effect, Exit, Layer, Option, Tracer } from "effect";
import { Package } from "../src/Package.js";

/*
 * A catalog resolver may run a subprocess: a config dependency's hook replay. Its assembly failure carries what the
 * child printed on its `cause`, and an error crosses every span above the one that veiled it, so `@effected/npm`'s
 * veiled `Manifest.resolve` does not cover `Package.resolve`. Nothing the child printed is in what the
 * `effected.package_json.Package.resolve` or `resolveMap` span receives, by any rendering of its exit a tracer could
 * make, nor in its attributes or events. The caller still receives it, on the error's cause.
 */

const SPANS = ["effected.package_json.Package.resolve", "effected.package_json.Package.resolveMap"] as const;
const MARK = "CHLD-MARK";
const decoder = new TextDecoder();

/** Every string reachable through own property values (symbols and non-enumerables included), map and set entries. */
const ownStrings = (root: unknown): ReadonlyArray<string> => {
	const found: Array<string> = [];
	const seen = new WeakSet<object>();
	const stack: Array<unknown> = [root];
	while (stack.length > 0) {
		const value = stack.pop();
		if (typeof value === "string") {
			found.push(value);
			continue;
		}
		if (typeof value !== "object" || value === null || seen.has(value)) continue;
		seen.add(value);
		if (value instanceof Uint8Array) {
			found.push(decoder.decode(value));
			continue;
		}
		if (value instanceof Map) for (const [key, entry] of value) stack.push(key, entry);
		if (value instanceof Set) for (const entry of value) stack.push(entry);
		for (const key of Reflect.ownKeys(value)) {
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			if (descriptor !== undefined && "value" in descriptor) stack.push(descriptor.value);
		}
	}
	return found;
};

/** The renderings of `exit` that hold the marker, by name. */
const exitLeaks = (exit: Exit.Exit<unknown, unknown>): ReadonlyArray<string> => {
	const renderings: Array<readonly [string, string]> = [
		["inspect", inspect(exit, { depth: null, showHidden: true })],
		["json", JSON.stringify(exit) ?? ""],
		["walk", ownStrings(exit).join("\n")],
	];
	if (Exit.isFailure(exit)) {
		for (const error of Cause.prettyErrors(exit.cause)) {
			renderings.push(["error-message", error.message], ["error-stack", error.stack ?? ""]);
		}
		renderings.push(["pretty", Cause.pretty(exit.cause)]);
	}
	return renderings.filter(([, text]) => text.includes(MARK)).map(([name]) => name);
};

/** The marker anywhere a span holds it, as `span: rendering`. */
const spanLeaks = (span: Tracer.NativeSpan): ReadonlyArray<string> => {
	const found: Array<string> = [];
	if (span.status._tag === "Ended") found.push(...exitLeaks(span.status.exit).map((name) => `exit-${name}`));
	if (inspect(span.attributes, { depth: null, showHidden: true }).includes(MARK)) found.push("attributes");
	if (inspect(span.events, { depth: null, showHidden: true }).includes(MARK)) found.push("events");
	return found.map((where) => `${span.name}: ${where}`);
};

/** A hook replay's failure as pnpm's assembly reports it: the cause holds the child's stderr, and quotes it. */
const hookFailure = (): CatalogAssemblyError =>
	CatalogAssemblyError.make({
		source: "hooks",
		path: "@scope/config",
		cause: Object.assign(new Error(`pnpmfile replay failed: ${MARK}`), { stderr: MARK }),
		reason: "fetchFailed",
	});

/** Resolves a package with one `catalog:` dependency under a recording tracer, with `rangeOf` as the catalog. */
const record = (rangeOf: CatalogResolver["Service"]["rangeOf"]) =>
	Effect.gen(function* () {
		const spans: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				spans.push(span);
				return span;
			},
		});
		const pkg = yield* Package.decode({ name: "leak", version: "1.0.0", dependencies: { effect: "catalog:" } });
		const exit = yield* Effect.exit(
			Package.resolve(pkg).pipe(
				Effect.provide(Layer.mergeAll(Layer.succeed(CatalogResolver, { rangeOf }), WorkspaceResolver.noop)),
				Effect.withTracer(tracer),
			),
		);
		const ended = SPANS.map((name) => {
			const span = spans.find((candidate) => candidate.name === name);
			if (span === undefined) return assert.fail(`no ${name} span`);
			if (span.status._tag !== "Ended") return assert.fail(`${name} did not end`);
			return span;
		});
		return { exit, spans: ended };
	});

describe("the Package.resolve spans hold nothing a subprocess catalog resolver's child printed", () => {
	it.effect("a typed hook replay failure reaches the caller whole, and each span a stand-in", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* record(() => Effect.fail(hookFailure()));
			const failure = Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
			if (!(failure instanceof CatalogAssemblyError)) return assert.fail(inspect(exit));
			assert.include(failure.messageWithOutput(), MARK, "the control: the caller's error renders it on request");
			assert.notInclude(failure.message, MARK, "the message names the failure without the output");
			assert.deepStrictEqual(spans.flatMap(spanLeaks), []);
			for (const span of spans) {
				if (span.status._tag !== "Ended" || !Exit.isFailure(span.status.exit)) return assert.fail(`${span.name} ok`);
				const seen = Option.getOrUndefined(Cause.findErrorOption(span.status.exit.cause));
				if (!(seen instanceof CatalogAssemblyError))
					return assert.fail(`${span.name} ended as ${inspect(span.status.exit)}`);
				assert.strictEqual(seen.source, "hooks");
				assert.strictEqual(seen.reason, "fetchFailed");
			}
		}),
	);

	it.effect("a hook replay failure elected to a defect is withheld too", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* record(() => Effect.die(hookFailure()));
			assert.include(ownStrings(exit).join("\n"), MARK, "the control: the caller holds the output");
			assert.deepStrictEqual(spans.flatMap(spanLeaks), []);
		}),
	);

	it.effect("a replay's command error elected to a defect, with no assembly error around it, is withheld too", () =>
		Effect.gen(function* () {
			// `@effected/commands`' error as it reaches the spans: recognised by its tag, its streams the child's output.
			const commandError = Object.assign(new Error('Command "node replay-pnpmfile.cjs" failed (exit 1)'), {
				_tag: "CommandFailedError",
				kind: "nonZero",
				command: "node",
				args: ["replay-pnpmfile.cjs"],
				exitCode: 1,
				stdout: MARK,
				stderr: MARK,
			});
			const { exit, spans } = yield* record(() => Effect.die(commandError));
			assert.include(ownStrings(exit).join("\n"), MARK, "the control: the caller holds the output");
			assert.deepStrictEqual(spans.flatMap(spanLeaks), []);
			for (const span of spans) {
				if (span.status._tag !== "Ended" || !Exit.isFailure(span.status.exit)) return assert.fail(`${span.name} ok`);
				const seen = span.status.exit.cause.reasons.find(Cause.isDieReason)?.defect;
				assert.deepInclude(seen as object, { _tag: "CommandFailedError", kind: "nonZero", exitCode: 1 });
			}
		}),
	);

	it.effect("a resolution error whose cause a third-party resolver filled from its child is withheld too", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* record(() =>
				Effect.fail(
					DependencyResolutionError.make({ specifier: "catalog:", cause: new Error(`resolver child said ${MARK}`) }),
				),
			);
			assert.include(ownStrings(exit).join("\n"), MARK, "the control: the caller holds the output");
			assert.deepStrictEqual(spans.flatMap(spanLeaks), []);
		}),
	);

	it.effect("a resolved range read from a child: the caller's package holds it, the spans a stand-in", () =>
		Effect.gen(function* () {
			const { exit, spans } = yield* record(() => Effect.succeed(Option.some(`^4.0.0-${MARK}`)));
			if (!Exit.isSuccess(exit)) return assert.fail(inspect(exit));
			assert.include(ownStrings(exit).join("\n"), MARK, "the control: the caller holds the range");
			assert.deepStrictEqual(spans.flatMap(spanLeaks), []);
		}),
	);
});
