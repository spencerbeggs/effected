import { inspect } from "node:util";
import { assert, describe, it } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { CatalogAssemblyError, DependencyResolutionError } from "@effected/npm";
import { Cause, Effect, Exit, Option, Schema, Tracer } from "effect";
import { Bundler } from "../src/Bundler.js";
import { BundlerError } from "../src/BundlerError.js";
import { PackageBuildConfig } from "../src/config/BuildConfig.js";

/*
 * Manifest resolution runs a config dependency's hook replay, a subprocess, and its `CatalogAssemblyError` carries
 * what the child printed on its cause. An error crosses every span above the one that veiled it, and the build wraps
 * it in a `BundlerError` whose message it reads from the cause chain. Nothing the child printed is in what the
 * `effected.bundler.Bundler.build` span receives, by any rendering of its exit a tracer could make, nor in the
 * `BundlerError`'s message or the `failure` stamped in `issues.json`. The caller still receives it, on the cause, and
 * `messageWithOutput()` renders it on request.
 */

const SPAN = "effected.bundler.Bundler.build";
const MARK = "CHLD-MARK";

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
		if (value instanceof Map) for (const [key, entry] of value) stack.push(key, entry);
		if (value instanceof Set) for (const entry of value) stack.push(entry);
		for (const key of Reflect.ownKeys(value)) {
			const descriptor = Object.getOwnPropertyDescriptor(value, key);
			if (descriptor !== undefined && "value" in descriptor) stack.push(descriptor.value);
		}
	}
	return found;
};

/** The marker anywhere the span holds it: its exit's renderings, its attributes, its events. */
const spanLeaks = (span: Tracer.NativeSpan): ReadonlyArray<string> => {
	const renderings: Array<readonly [string, string]> = [
		["attributes", inspect(span.attributes, { depth: null, showHidden: true })],
		["events", inspect(span.events, { depth: null, showHidden: true })],
	];
	if (span.status._tag === "Ended") {
		const exit = span.status.exit;
		renderings.push(
			["exit-inspect", inspect(exit, { depth: null, showHidden: true })],
			["exit-json", JSON.stringify(exit) ?? ""],
			["exit-walk", ownStrings(exit).join("\n")],
		);
		if (Exit.isFailure(exit)) {
			for (const error of Cause.prettyErrors(exit.cause)) {
				renderings.push(["exit-error-message", error.message], ["exit-error-stack", error.stack ?? ""]);
			}
			renderings.push(["exit-pretty", Cause.pretty(exit.cause)]);
		}
	}
	return renderings.filter(([, text]) => text.includes(MARK)).map(([name]) => name);
};

/** A hook replay's failure as catalog assembly reports it: the cause holds the child's stderr, and quotes it. */
const hookFailure = (): CatalogAssemblyError =>
	CatalogAssemblyError.make({
		source: "hooks",
		path: "@scope/config",
		cause: Object.assign(new Error(`pnpmfile replay failed: ${MARK}`), { stderr: MARK }),
		reason: "fetchFailed",
	});

/** `@effected/commands`' error as it reaches the build: recognised by its tag, its streams the child's output. */
const commandFailure = () =>
	Object.assign(new Error('Command "node replay-pnpmfile.cjs" failed (exit 1)'), {
		_tag: "CommandFailedError",
		kind: "nonZero",
		command: "node",
		args: ["replay-pnpmfile.cjs"],
		exitCode: 1,
		stdout: MARK,
		stderr: MARK,
		messageWithOutput: () => `Command "node replay-pnpmfile.cjs" failed (exit 1):\n${MARK}`,
	});

/**
 * A build whose JS pass fails with `thrown`, as the manifest plugin's resolution does, under a recording tracer, with
 * the `failure` the build stamped in `issues.json`.
 */
const record = (thrown: unknown) =>
	Effect.gen(function* () {
		const written: Array<{ readonly name?: string | undefined; readonly message: string } | undefined> = [];
		const spans: Array<Tracer.NativeSpan> = [];
		const tracer = Tracer.make({
			span: (options) => {
				const span = new Tracer.NativeSpan(options);
				spans.push(span);
				return span;
			},
		});
		const exit = yield* Effect.exit(
			Bundler.build({
				cwd: "/pkg",
				config: Schema.decodeUnknownSync(PackageBuildConfig)({}),
				bundle: undefined,
				noExe: true,
				plugins: [],
				ci: false,
				seams: {
					readPackageJson: () => ({ name: "fixture", version: "1.0.0", exports: { ".": "./src/index.ts" } }),
					readTsconfigJsx: () => ({}),
					writeTsconfig: () => "/fake/tsconfig.json",
					writeTargetsBinding: () => "/pkg/dist/prod/targets.json",
					writeIssues: (input) => {
						written.push(input.failure);
						return undefined;
					},
					buildTargetGroups: () => Promise.reject(thrown),
				},
			}).pipe(Effect.provide(MemoryFileSystem.makeSync().layer), Effect.withTracer(tracer)),
		);
		const span = spans.find((candidate) => candidate.name === SPAN);
		if (span === undefined) return assert.fail(`no ${SPAN} span`);
		if (span.status._tag !== "Ended") return assert.fail(`${SPAN} did not end`);
		const failure = written[0];
		if (failure === undefined) return assert.fail("no failure stamped in issues.json");
		return { exit, span, failure };
	});

const bundlerErrorOf = (exit: Exit.Exit<unknown, unknown>): BundlerError => {
	const error = Exit.isFailure(exit) ? Option.getOrUndefined(Cause.findErrorOption(exit.cause)) : undefined;
	if (!(error instanceof BundlerError)) return assert.fail(`expected a BundlerError: ${inspect(exit)}`);
	return error;
};

describe("the Bundler.build span holds nothing a hook replay's child printed", () => {
	it.effect("a catalog assembly failure: the caller's BundlerError holds it, the span's a stand-in", () =>
		Effect.gen(function* () {
			const { exit, span, failure } = yield* record(hookFailure());
			const error = bundlerErrorOf(exit);
			assert.include(error.messageWithOutput(), MARK, "the control: the caller's error renders it on request");
			assert.strictEqual(error.message, "Failed to assemble catalogs from hooks @scope/config (fetchFailed)");
			assert.deepStrictEqual(failure, { name: "CatalogAssemblyError", message: error.message });
			assert.instanceOf(error.cause, CatalogAssemblyError);
			assert.deepStrictEqual(spanLeaks(span), []);
			if (span.status._tag !== "Ended") return assert.fail("not ended");
			const seen = bundlerErrorOf(span.status.exit);
			assert.strictEqual(seen.phase, error.phase);
			assert.include(seen.message, "Failed to assemble catalogs from hooks @scope/config");
			assert.instanceOf(seen.cause, CatalogAssemblyError);
		}),
	);

	it.effect("a thrown wrapper over a catalog assembly failure: the span's cause and message are withheld", () =>
		Effect.gen(function* () {
			const wrapper = new Error(`[plugin emit-manifest] ${hookFailure().message}`, { cause: hookFailure() });
			const { exit, span, failure } = yield* record(wrapper);
			const error = bundlerErrorOf(exit);
			assert.include(error.messageWithOutput(), MARK, "the control: the caller's error renders it on request");
			assert.strictEqual(
				error.message,
				"[plugin emit-manifest] Failed to assemble catalogs from hooks @scope/config (fetchFailed)",
				"the walk stops at the wrapper, whose own text names the failure without the output",
			);
			assert.notInclude(failure.message, MARK);
			assert.deepStrictEqual(spanLeaks(span), []);
		}),
	);

	it.effect(
		"a command error elected to a defect, with no assembly error around it: message, issues and span hold none",
		() =>
			Effect.gen(function* () {
				const { exit, span, failure } = yield* record(commandFailure());
				const error = bundlerErrorOf(exit);
				assert.include(error.messageWithOutput(), MARK, "the control: the caller's error renders it on request");
				assert.strictEqual(error.message, 'Command "node replay-pnpmfile.cjs" failed (exit 1)');
				assert.notInclude(failure.message, MARK);
				assert.deepStrictEqual(spanLeaks(span), []);
				if (span.status._tag !== "Ended") return assert.fail("not ended");
				assert.deepInclude(bundlerErrorOf(span.status.exit).cause as object, {
					_tag: "CommandFailedError",
					kind: "nonZero",
					exitCode: 1,
				});
			}),
	);

	it.effect("a resolution error whose cause a resolver filled from its child: message, issues and span hold none", () =>
		Effect.gen(function* () {
			const thrown = DependencyResolutionError.make({
				specifier: "catalog:",
				cause: new Error(`resolver child said ${MARK}`),
			});
			const { exit, span, failure } = yield* record(thrown);
			const error = bundlerErrorOf(exit);
			assert.include(error.messageWithOutput(), MARK, "the control: the caller's error renders it on request");
			assert.strictEqual(error.message, 'Failed to resolve dependency specifier "catalog:"');
			assert.notInclude(failure.message, MARK);
			assert.deepStrictEqual(spanLeaks(span), []);
		}),
	);

	it.effect("a failure with no catalog assembly in it reaches the span as it is", () =>
		Effect.gen(function* () {
			const { exit, span } = yield* record(new Error("tsdown blew up"));
			if (span.status._tag !== "Ended") return assert.fail("not ended");
			assert.strictEqual(bundlerErrorOf(span.status.exit).message, "tsdown blew up");
			assert.strictEqual(bundlerErrorOf(exit).message, "tsdown blew up");
			assert.strictEqual(bundlerErrorOf(exit).messageWithOutput(), "tsdown blew up", "nothing is withheld");
		}),
	);
});
