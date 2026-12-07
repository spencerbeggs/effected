import { assert, describe, it, vi } from "@effect/vitest";
import { Cause, Console, Context, Effect, Exit, Layer, Scope } from "effect";
import type { ProcessGuardHost } from "../src/guard.js";
import { ProcessGuard } from "../src/guard.js";
import { ProcessTelemetry } from "../src/index.js";

/** Stands in for an exporter: what the application's `flush` drains. */
class Exporter extends Context.Service<Exporter, { readonly flush: Effect.Effect<void> }>()(
	"test/ProcessTelemetry/Exporter",
) {}

/** A telemetry layer double that counts its builds, flushes and releases, and warns from each when asked. */
const makeDouble = (options: { readonly warn?: boolean; readonly failFlush?: boolean } = {}) => {
	const state = { builds: 0, releases: 0, flushes: 0 };
	const warn = (what: string) => (options.warn === true ? Effect.logWarning(`telemetry double: ${what}`) : Effect.void);
	const layer = Layer.effect(
		Exporter,
		Effect.gen(function* () {
			state.builds++;
			yield* warn("building");
			yield* Effect.addFinalizer(() =>
				Effect.sync(() => void state.releases++).pipe(Effect.andThen(warn("releasing"))),
			);
			return {
				flush: Effect.sync(() => void state.flushes++).pipe(
					Effect.andThen(warn("flushing")),
					Effect.andThen(options.failFlush === true ? Effect.die(new Error("collector gone")) : Effect.void),
				),
			};
		}),
	);
	return { state, layer };
};

const flushExporter = Exporter.use((exporter) => exporter.flush);

/** Spies on the default console for the length of `use`: `log` is stdout, `error` is stderr. */
const withConsoleSpies = <A, E, R>(
	use: (spies: { readonly stdout: Array<string>; readonly stderr: Array<string> }) => Effect.Effect<A, E, R>,
) =>
	Effect.acquireUseRelease(
		Effect.sync(() => {
			const stdout: Array<string> = [];
			const stderr: Array<string> = [];
			const log = vi.spyOn(globalThis.console, "log").mockImplementation((...args) => {
				stdout.push(args.map(String).join(" "));
			});
			const error = vi.spyOn(globalThis.console, "error").mockImplementation((...args) => {
				stderr.push(args.map(String).join(" "));
			});
			return { stdout, stderr, log, error };
		}),
		(spies) => use(spies).pipe(Effect.provideService(Console.Console, globalThis.console)),
		(spies) =>
			Effect.sync(() => {
				spies.log.mockRestore();
				spies.error.mockRestore();
			}),
	);

describe("ProcessTelemetry", () => {
	it.effect("the program's layer builds once, beforeExit flushes that build, and the scope's close releases it", () =>
		Effect.gen(function* () {
			const double = makeDouble();
			const telemetry = ProcessTelemetry.make({ layer: double.layer, flush: flushExporter });
			const scope = yield* Scope.make();
			const context = yield* Layer.buildWithScope(telemetry.layer, scope);
			yield* Effect.promise(() => telemetry.beforeExit());
			assert.deepStrictEqual(double.state, { builds: 1, releases: 0, flushes: 1 });
			yield* flushExporter.pipe(Effect.provideContext(context));
			assert.strictEqual(double.state.flushes, 2, "the program's Exporter is the build beforeExit flushed");
			yield* Scope.close(scope, Exit.void);
			assert.deepStrictEqual(double.state, { builds: 1, releases: 1, flushes: 2 });
			yield* Effect.promise(() => telemetry.beforeExit());
			assert.strictEqual(double.state.flushes, 2, "beforeExit after the release flushes nothing");
		}),
	);

	it.effect("beforeExit before the layer was built builds nothing and flushes nothing", () =>
		Effect.gen(function* () {
			const double = makeDouble();
			const telemetry = ProcessTelemetry.make({ layer: double.layer, flush: flushExporter });
			yield* Effect.promise(() => telemetry.beforeExit());
			assert.deepStrictEqual(double.state, { builds: 0, releases: 0, flushes: 0 });
		}),
	);

	it.effect("a second build dies, naming make, and the first build is kept", () =>
		Effect.gen(function* () {
			const double = makeDouble();
			const telemetry = ProcessTelemetry.make({ layer: double.layer, flush: flushExporter });
			const scope = yield* Scope.make();
			yield* Layer.buildWithScope(telemetry.layer, scope);
			const second = yield* Effect.exit(Effect.scoped(Layer.build(Layer.fresh(telemetry.layer))));
			assert.isTrue(Exit.isFailure(second));
			if (Exit.isFailure(second)) {
				assert.isTrue(Cause.hasDies(second.cause));
				assert.include(String(Cause.squash(second.cause)), "ProcessTelemetry.make");
			}
			assert.deepStrictEqual(double.state, { builds: 1, releases: 0, flushes: 0 });
			yield* Scope.close(scope, Exit.void);
		}),
	);

	it.effect("logs from building, flushing and releasing go to stderr, never stdout", () =>
		withConsoleSpies((spies) =>
			Effect.gen(function* () {
				const double = makeDouble({ warn: true });
				const telemetry = ProcessTelemetry.make({ layer: double.layer, flush: flushExporter });
				const scope = yield* Scope.make();
				yield* Layer.buildWithScope(telemetry.layer, scope);
				yield* Effect.promise(() => telemetry.beforeExit());
				yield* Scope.close(scope, Exit.void);
				assert.deepStrictEqual(spies.stdout, []);
				for (const what of ["building", "flushing", "releasing"]) {
					assert.isTrue(
						spies.stderr.some((line) => line.includes(`telemetry double: ${what}`)),
						`${what} reached stderr`,
					);
				}
			}),
		),
	);

	it.effect("a dying flush resolves beforeExit and is reported once, on stderr", () =>
		withConsoleSpies((spies) =>
			Effect.gen(function* () {
				const double = makeDouble({ failFlush: true });
				const telemetry = ProcessTelemetry.make({ layer: double.layer, flush: flushExporter });
				const scope = yield* Scope.make();
				yield* Layer.buildWithScope(telemetry.layer, scope);
				yield* Effect.promise(() => telemetry.beforeExit());
				assert.deepStrictEqual(spies.stdout, []);
				assert.strictEqual(
					spies.stderr.filter((line) => line.includes("flushing telemetry before exit failed")).length,
					1,
				);
				yield* Scope.close(scope, Exit.void);
			}),
		),
	);

	it.effect("under ProcessGuard: a crash after connecting flushes the program's build before exit(1)", () =>
		Effect.gen(function* () {
			const double = makeDouble();
			const telemetry = ProcessTelemetry.make({ layer: double.layer, flush: flushExporter });
			const listeners: Record<string, (...args: ReadonlyArray<unknown>) => void> = {};
			const stderr: Array<string> = [];
			const order: Array<string> = [];
			let exited: () => void = () => {};
			const exit = new Promise<void>((resolve) => {
				exited = resolve;
			});
			const host = {
				on: (event: string, listener: (...args: ReadonlyArray<unknown>) => void) => {
					listeners[event] = listener;
				},
				emit: (event: string, ...args: ReadonlyArray<unknown>) => listeners[event]?.(...args),
				stderr: { write: (chunk: string) => stderr.push(chunk) },
				exit: (code?: number) => {
					order.push(`exit(${code}) after ${double.state.flushes} flush`);
					exited();
				},
			} as ProcessGuardHost;
			const scope = yield* Scope.make();
			yield* Effect.promise(() =>
				ProcessGuard.run({
					label: "test-server",
					host,
					policy: { onUncaught: "exit", onRejection: "exit" },
					load: async (guard) => {
						guard.useBeforeExit(telemetry.beforeExit);
						await Effect.runPromise(Layer.buildWithScope(telemetry.layer, scope));
						guard.markConnected();
					},
				}),
			);
			listeners.uncaughtException?.(new Error("boom"), "uncaughtException");
			yield* Effect.promise(() => exit);
			assert.deepStrictEqual(order, ["exit(1) after 1 flush"]);
			assert.deepStrictEqual(double.state, { builds: 1, releases: 0, flushes: 1 });
			yield* Scope.close(scope, Exit.void);
		}),
	);
});
