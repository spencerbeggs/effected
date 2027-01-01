import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as Run from "@effected/commands/Run";
import { ScriptedSpawner } from "@effected/commands/testing";
import { Cause, Effect, Exit, Layer, Option, Tracer } from "effect";
import { ChildProcess } from "effect/process";
import { CatalogAssemblyError } from "../src/CatalogAssemblyError.js";
import { CatalogResolver } from "../src/CatalogResolver.js";
import { Manifest } from "../src/Manifest.js";
import { DependencyResolutionError, WorkspaceResolver } from "../src/WorkspaceResolver.js";

/*
 * A catalog resolver may run a subprocess: a config dependency's hook replay. Its assembly failure carries what the
 * child printed on its `cause`, and an error crosses every span above the one that veiled it. Nothing the child
 * printed is in what the `effected.npm.Manifest.resolve` span receives, by any rendering of its exit a tracer could
 * make, nor in its attributes or events. The caller still receives it, on the error's cause.
 */

const SPAN = "effected.npm.Manifest.resolve";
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

/** The marker anywhere a span holds it: its exit's renderings, its attributes, its events. */
const spanLeaks = (span: Tracer.NativeSpan): ReadonlyArray<string> => {
	const found: Array<string> = [];
	if (span.status._tag === "Ended") found.push(...exitLeaks(span.status.exit).map((name) => `exit-${name}`));
	if (inspect(span.attributes, { depth: null, showHidden: true }).includes(MARK)) found.push("attributes");
	if (inspect(span.events, { depth: null, showHidden: true }).includes(MARK)) found.push("events");
	return found;
};

/** A hook replay: a real `Run` over a scripted child, its stdout the range and its failure wrapped as pnpm's is. */
const replay = (result: ScriptedSpawner.ScriptResult) =>
	Run.text(ChildProcess.make("node", ["replay-pnpmfile.cjs"])).pipe(
		Effect.provide(ScriptedSpawner.make(() => result).layer),
		Effect.map(Option.some),
		Effect.mapError((cause) =>
			CatalogAssemblyError.make({ source: "hooks", path: "@scope/config", cause, reason: "fetchFailed" }),
		),
	);

/** Resolves `{ dependencies: { effect: "catalog:" } }` with `rangeOf` under a recording tracer. */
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
		const manifest = Manifest.make({ dependencies: { effect: "catalog:" } });
		const exit = yield* Effect.exit(
			manifest
				.resolve()
				.pipe(
					Effect.provide(Layer.mergeAll(Layer.succeed(CatalogResolver, { rangeOf }), WorkspaceResolver.noop)),
					Effect.withTracer(tracer),
				),
		);
		const span = spans.find((candidate) => candidate.name === SPAN);
		if (span === undefined) return assert.fail(`no ${SPAN} span`);
		if (span.status._tag !== "Ended") return assert.fail(`${SPAN} did not end`);
		return { exit, span };
	});

/** The caller's assembly failure, typed or elected to a defect. */
const assemblyFailureOf = (exit: Exit.Exit<unknown, unknown>): CatalogAssemblyError => {
	if (Exit.isSuccess(exit)) return assert.fail("the resolve succeeded");
	const failure =
		Option.getOrUndefined(Cause.findErrorOption(exit.cause)) ?? exit.cause.reasons.find(Cause.isDieReason)?.defect;
	if (!(failure instanceof CatalogAssemblyError))
		return assert.fail(`expected a CatalogAssemblyError: ${inspect(exit)}`);
	return failure;
};

describe("the Manifest.resolve span holds nothing a subprocess catalog resolver's child printed", () => {
	it.effect("a hook replay whose command failed: the command error, streams and all, reaches the caller only", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* record(() => replay({ stdout: MARK, stderr: MARK, exit: 1 }));
			const failure = assemblyFailureOf(exit);
			assert.include(ownStrings(failure.cause).join("\n"), MARK, "the control: the caller holds the output");
			assert.deepStrictEqual(spanLeaks(span), []);
			// The span still ends as an assembly failure from the same source, path and reason.
			if (span.status._tag !== "Ended") return assert.fail("not ended");
			const seen = assemblyFailureOf(span.status.exit);
			assert.strictEqual(seen.source, "hooks");
			assert.strictEqual(seen.path, "@scope/config");
			assert.strictEqual(seen.reason, "fetchFailed");
		}),
	);

	it.effect("a pnpmfile whose thrown error quotes the child: its message reaches the caller only", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* record(() =>
				Effect.fail(
					CatalogAssemblyError.make({
						source: "hooks",
						path: "@scope/config",
						cause: new Error(`pnpmfile threw: ${MARK}`),
					}),
				),
			);
			const failure = assemblyFailureOf(exit);
			assert.include(failure.messageWithOutput(), MARK, "the control: the caller's error renders it on request");
			assert.notInclude(failure.message, MARK, "the message names the failure without the output");
			assert.deepStrictEqual(spanLeaks(span), []);
		}),
	);

	it.effect("a nested assembly error over a hook replay is withheld too", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* record(() =>
				replay({ stderr: MARK, exit: 2 }).pipe(
					Effect.mapError((inner) =>
						CatalogAssemblyError.make({ source: "catalog", path: "pnpm-workspace.yaml", cause: inner }),
					),
				),
			);
			assert.include(ownStrings(assemblyFailureOf(exit)).join("\n"), MARK);
			assert.deepStrictEqual(spanLeaks(span), []);
		}),
	);

	it.effect("an assembly failure elected to a defect is withheld too", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* record(() =>
				replay({ stderr: MARK, exit: 1 }).pipe(Effect.catch((error) => Effect.die(error))),
			);
			assert.include(ownStrings(assemblyFailureOf(exit)).join("\n"), MARK);
			assert.deepStrictEqual(spanLeaks(span), []);
		}),
	);

	it.effect("a replay's command error elected to a defect, with no assembly error around it, is withheld too", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* record(() =>
				Run.text(ChildProcess.make("node", ["replay-pnpmfile.cjs"])).pipe(
					Effect.provide(ScriptedSpawner.make(() => ({ stdout: MARK, stderr: MARK, exit: 1 })).layer),
					Effect.map(Option.some),
					Effect.orDie,
				),
			);
			const defect = Exit.isFailure(exit) ? exit.cause.reasons.find(Cause.isDieReason)?.defect : undefined;
			assert.include(ownStrings(defect).join("\n"), MARK, "the control: the caller's defect holds the output");
			assert.deepStrictEqual(spanLeaks(span), []);
			// The span still ends as the same command failure, by tag, kind, command and exit code.
			if (span.status._tag !== "Ended" || !Exit.isFailure(span.status.exit)) return assert.fail("not a failure");
			const seen = span.status.exit.cause.reasons.find(Cause.isDieReason)?.defect;
			assert.deepInclude(seen as object, {
				_tag: "CommandFailedError",
				kind: "nonZero",
				command: "node",
				exitCode: 1,
			});
		}),
	);

	it.effect("a resolution error whose cause a third-party resolver filled from its child is withheld too", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* record(() =>
				Effect.fail(
					DependencyResolutionError.make({ specifier: "catalog:", cause: new Error(`resolver child said ${MARK}`) }),
				),
			);
			const failure = Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
			if (!(failure instanceof DependencyResolutionError)) return assert.fail(inspect(exit));
			assert.include(ownStrings(failure).join("\n"), MARK, "the control: the caller's error holds it");
			assert.deepStrictEqual(spanLeaks(span), []);
			if (span.status._tag !== "Ended" || !Exit.isFailure(span.status.exit)) return assert.fail("not a failure");
			const seen = Option.getOrUndefined(Cause.findErrorOption(span.status.exit.cause));
			if (!(seen instanceof DependencyResolutionError)) return assert.fail(inspect(span.status.exit));
			assert.strictEqual(seen.specifier, "catalog:");
		}),
	);

	it.effect("a resolved range read from a child: the caller's manifest holds it, the span a stand-in", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* record(() => replay({ stdout: `^4.0.0-${MARK}`, exit: 0 }));
			if (!Exit.isSuccess(exit)) return assert.fail(inspect(exit));
			assert.strictEqual(exit.value.dependencies?.effect, `^4.0.0-${MARK}`);
			assert.deepStrictEqual(spanLeaks(span), []);
		}),
	);
});

describe("CatalogAssemblyError.standIn", () => {
	it("returns a failure with nothing to withhold as it is", () => {
		const error = CatalogAssemblyError.make({ source: "manifest", path: "pnpm-workspace.yaml", cause: "bad yaml" });
		assert.strictEqual(CatalogAssemblyError.standIn(error), error);
	});

	it("withholds a hooks cause, keeping source, path and reason, and leaves the original whole", () => {
		const cause = new Error(MARK);
		const error = CatalogAssemblyError.make({ source: "hooks", path: "cfg", cause, reason: "notInstalled" });
		const standIn = CatalogAssemblyError.standIn(error);
		assert.notStrictEqual(standIn, error);
		assert.strictEqual(standIn.source, "hooks");
		assert.strictEqual(standIn.path, "cfg");
		assert.strictEqual(standIn.reason, "notInstalled");
		assert.notInclude(standIn.message, MARK);
		assert.strictEqual(error.cause, cause);
	});
});
