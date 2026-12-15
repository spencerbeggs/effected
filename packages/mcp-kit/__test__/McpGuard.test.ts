import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as NodeHttpServer from "@effect/platform-node/NodeHttpServer";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, describe, it } from "@effect/vitest";
import { OtlpCollector } from "@effected/testing";
import { Effect, Fiber, Layer } from "effect";
import { ChildProcess } from "effect/process";
import type { InjectCrash, McpGuardHost, McpGuardPolicy, McpGuardRunOptions } from "../src/guard.js";
import { McpGuard } from "../src/guard.js";
import { McpProcess } from "../src/testing.js";

// Compile-time: Node's own `process` and `NodeRuntime.runMain` satisfy the guard's structural types.
export const nodeFits = (): McpGuardRunOptions<never, never> => ({
	label: "types",
	host: process,
	load: async () => ({ layer: Layer.empty, runMain: NodeRuntime.runMain }),
});

class ExitCalled extends Error {
	constructor(readonly code: number | undefined) {
		super(`exit(${code})`);
	}
}

/** A host double: listeners are called by the test, exit throws so nothing after it runs. */
const fakeHost = () => {
	const listeners: Record<string, (...args: ReadonlyArray<unknown>) => void> = {};
	const stderr: Array<string> = [];
	const exits: Array<number | undefined> = [];
	const host: McpGuardHost = {
		on: (event: string, listener: (...args: ReadonlyArray<unknown>) => void) => {
			listeners[event] = listener;
		},
		emit: (event: string, ...args: ReadonlyArray<unknown>) => listeners[event]?.(...args),
		stderr: { write: (chunk: string) => stderr.push(chunk) },
		exit: (code?: number): never => {
			exits.push(code);
			throw new ExitCalled(code);
		},
	} as McpGuardHost;
	const fire = (event: "uncaughtException" | "unhandledRejection", value: unknown) => {
		try {
			listeners[event]?.(value, "uncaughtException");
		} catch (error) {
			if (!(error instanceof ExitCalled)) throw error;
		}
	};
	return { host, stderr, exits, fire, listeners };
};

/** A runMain double that forks the launch and keeps the fiber for interruption. */
const forkingRunMain = () => {
	const fibers: Array<Fiber.Fiber<never, Error>> = [];
	return {
		fibers,
		runMain: (effect: Effect.Effect<never, Error>) => {
			fibers.push(Effect.runFork(effect));
		},
	};
};

const stop = (fibers: ReadonlyArray<Fiber.Fiber<never, Error>>) =>
	Effect.runPromise(Effect.forEach(fibers, Fiber.interrupt, { discard: true }));

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

describe("McpGuard.parseInjectCrash", () => {
	it("is ProcessGuard's parser: one grammar for every launcher", () => {
		assert.deepStrictEqual(McpGuard.parseInjectCrash("connected:unhandledRejection"), {
			at: "connected",
			kind: "unhandledRejection",
		});
		for (const value of [undefined, "", "load:boom", "later:uncaughtException", "load:uncaughtException:x"])
			assert.isUndefined(McpGuard.parseInjectCrash(value), String(value));
	});

	it("returns the named InjectCrash, which is what injectCrash takes", () => {
		const parsed: InjectCrash | undefined = McpGuard.parseInjectCrash("load:uncaughtException");
		const option: McpGuardRunOptions<unknown, unknown>["injectCrash"] = parsed;
		// Compile-time both ways: the option's type is exactly the named one.
		const back: InjectCrash | undefined = option;
		assert.deepStrictEqual(back, { at: "load", kind: "uncaughtException" });
	});
});

describe("McpGuard.run with a host double", () => {
	it("installs both listeners before load runs", async () => {
		const { host, listeners } = fakeHost();
		let seen: ReadonlyArray<string> = [];
		const { runMain, fibers } = forkingRunMain();
		await McpGuard.run({
			label: "t",
			host,
			load: async () => {
				seen = Object.keys(listeners);
				return { layer: Layer.empty, runMain };
			},
		});
		assert.sameMembers([...seen], ["uncaughtException", "unhandledRejection"]);
		await stop(fibers);
	});

	it("default policy: both exit 1, after connect too, and report on stderr", async () => {
		const { host, stderr, exits, fire } = fakeHost();
		const { runMain, fibers } = forkingRunMain();
		await McpGuard.run({ label: "srv", host, load: async () => ({ layer: Layer.empty, runMain }) });
		await settle();
		fire("uncaughtException", new Error("boom"));
		fire("unhandledRejection", new Error("nope"));
		assert.deepStrictEqual(exits, [1, 1]);
		assert.match(stderr[0] ?? "", /^srv: uncaughtException \(uncaughtException\): Error: boom/);
		assert.match(stderr[1] ?? "", /^srv: unhandledRejection: Error: nope/);
		await stop(fibers);
	});

	it("exitBeforeConnect: exits while loading, logs and keeps going once serving", async () => {
		const { host, stderr, exits, fire } = fakeHost();
		const { runMain, fibers } = forkingRunMain();
		await McpGuard.run({
			label: "srv",
			host,
			policy: { onUncaught: "exitBeforeConnect", onRejection: "exitBeforeConnect" },
			load: async () => {
				fire("uncaughtException", new Error("early"));
				return { layer: Layer.empty, runMain };
			},
		});
		assert.deepStrictEqual(exits, [1]);
		await settle();
		fire("uncaughtException", new Error("late"));
		fire("unhandledRejection", new Error("late rejection"));
		assert.deepStrictEqual(exits, [1], "no exit once the server is serving");
		assert.strictEqual(stderr.length, 3);
		await stop(fibers);
	});

	it("a server that never finishes building never counts as connected (negative control)", async () => {
		const { host, exits, fire } = fakeHost();
		const { runMain, fibers } = forkingRunMain();
		await McpGuard.run({
			label: "srv",
			host,
			policy: { onUncaught: "exitBeforeConnect" },
			load: async () => ({ layer: Layer.effectDiscard(Effect.never), runMain }),
		});
		await settle();
		fire("uncaughtException", new Error("still building"));
		assert.deepStrictEqual(exits, [1]);
		await stop(fibers);
	});

	it("onRejection log never exits", async () => {
		const { host, exits, fire } = fakeHost();
		const { runMain, fibers } = forkingRunMain();
		await McpGuard.run({
			label: "srv",
			host,
			policy: { onUncaught: "exit", onRejection: "log" },
			load: async () => ({ layer: Layer.empty, runMain }),
		});
		fire("unhandledRejection", "a string reason");
		assert.deepStrictEqual(exits, []);
		await stop(fibers);
	});

	it("a load rejection is reported as startup failed and exits 1, whatever the policy", async () => {
		const { host, stderr, exits } = fakeHost();
		await McpGuard.run({
			label: "srv",
			host,
			policy: { onUncaught: "exitBeforeConnect", onRejection: "log" },
			load: async () => {
				throw new Error("cannot load");
			},
		}).catch((error: unknown) => {
			if (!(error instanceof ExitCalled)) throw error;
		});
		assert.deepStrictEqual(exits, [1]);
		assert.match(stderr[0] ?? "", /^srv: startup failed: Error: cannot load/);
	});

	it("an injectCrash with an unknown kind or phase raises nothing and still loads", async () => {
		const { host, exits, stderr } = fakeHost();
		const { runMain, fibers } = forkingRunMain();
		let loads = 0;
		for (const injectCrash of [
			{ at: "load", kind: "bogus" },
			{ at: "later", kind: "uncaughtException" },
		] as unknown as ReadonlyArray<McpGuardRunOptions<never, never>["injectCrash"]>) {
			await McpGuard.run({
				label: "srv",
				host,
				injectCrash,
				load: async () => {
					loads += 1;
					return { layer: Layer.empty, runMain };
				},
			});
		}
		await settle();
		assert.strictEqual(loads, 2);
		assert.deepStrictEqual(exits, []);
		assert.deepStrictEqual(stderr, []);
		await stop(fibers);
	});

	// injectCrash through a host double: raised via host.emit, so it reaches the double's listeners and never hangs.
	const injected = [
		{ kind: "uncaughtException", policy: { onUncaught: "exit" } },
		{ kind: "uncaughtException", policy: { onUncaught: "exitBeforeConnect" } },
		{ kind: "unhandledRejection", policy: { onUncaught: "exit", onRejection: "exit" } },
		{ kind: "unhandledRejection", policy: { onUncaught: "exit", onRejection: "exitBeforeConnect" } },
		{ kind: "unhandledRejection", policy: { onUncaught: "exit", onRejection: "log" } },
	] as const;
	for (const { kind, policy } of injected) {
		const mode = kind === "uncaughtException" ? policy.onUncaught : (policy as McpGuardPolicy).onRejection;
		const exitsAtLoad = mode !== "log";
		const exitsConnected = mode === "exit";

		it(`injectCrash at load, ${kind} under ${mode}: ${exitsAtLoad ? "exits 1 and never loads" : "logs, then loads"}`, async () => {
			const { host, stderr, exits } = fakeHost();
			const { runMain, fibers } = forkingRunMain();
			const order: Array<string> = [];
			const outcome = await McpGuard.run({
				label: "srv",
				host,
				policy,
				injectCrash: { at: "load", kind },
				load: async () => {
					order.push("load");
					return { layer: Layer.empty, runMain };
				},
			}).then(
				() => "resolved",
				(error: unknown) => (error instanceof ExitCalled ? "exited" : Promise.reject(error)),
			);
			assert.strictEqual(outcome, exitsAtLoad ? "exited" : "resolved");
			assert.deepStrictEqual(exits, exitsAtLoad ? [1] : []);
			assert.deepStrictEqual(order, exitsAtLoad ? [] : ["load"]);
			assert.strictEqual(stderr.length, 1);
			assert.include(stderr[0] ?? "", `srv: ${kind}`);
			assert.include(stderr[0] ?? "", `Error: [injected] ${kind}`);
			await stop(fibers);
		});

		it(`injectCrash at connected, ${kind} under ${mode}: ${exitsConnected ? "exits 1" : "logs and keeps serving"}`, async () => {
			const { host, stderr, exits } = fakeHost();
			const { runMain, fibers } = forkingRunMain();
			await McpGuard.run({
				label: "srv",
				host,
				policy,
				injectCrash: { at: "connected", kind },
				load: async () => ({ layer: Layer.empty, runMain }),
			});
			while (stderr.length === 0) await settle();
			assert.deepStrictEqual(exits, exitsConnected ? [1] : []);
			assert.strictEqual(stderr.length, 1);
			assert.include(stderr[0] ?? "", `srv: ${kind}`);
			await stop(fibers);
		});
	}

	it("injectCrash at connected is never raised while the server is still building", async () => {
		const { host, stderr, exits } = fakeHost();
		const { runMain, fibers } = forkingRunMain();
		await McpGuard.run({
			label: "srv",
			host,
			injectCrash: { at: "connected", kind: "uncaughtException" },
			load: async () => ({ layer: Layer.effectDiscard(Effect.never), runMain }),
		});
		await settle();
		assert.deepStrictEqual(exits, []);
		assert.deepStrictEqual(stderr, []);
		await stop(fibers);
	});

	it("beforeExit runs before a guard exit, and exit(1) waits for it", async () => {
		const { host, exits, fire } = fakeHost();
		const { runMain, fibers } = forkingRunMain();
		const order: Array<string> = [];
		let flushed: () => void = () => undefined;
		await McpGuard.run({
			label: "srv",
			host,
			load: async () => ({
				layer: Layer.empty,
				runMain,
				beforeExit: () => {
					order.push("flush");
					return new Promise<void>((resolve) => {
						flushed = resolve;
					});
				},
			}),
		});
		await settle();
		fire("uncaughtException", new Error("boom"));
		await settle();
		assert.deepStrictEqual(order, ["flush"]);
		assert.deepStrictEqual(exits, [], "no exit while the flush is pending");
		flushed();
		await settle();
		assert.deepStrictEqual(exits, [1]);
		await stop(fibers);
	});

	it("without beforeExit a guard exit is immediate (control)", async () => {
		const { host, exits, fire } = fakeHost();
		const { runMain, fibers } = forkingRunMain();
		await McpGuard.run({ label: "srv", host, load: async () => ({ layer: Layer.empty, runMain }) });
		await settle();
		fire("uncaughtException", new Error("boom"));
		assert.deepStrictEqual(exits, [1]);
		await stop(fibers);
	});

	it("uses the server's formatter once loaded, and falls back if it throws", async () => {
		const { host, stderr, fire } = fakeHost();
		const { runMain, fibers } = forkingRunMain();
		let throwing = false;
		await McpGuard.run({
			label: "srv",
			host,
			policy: { onUncaught: "exit", onRejection: "log" },
			load: async () => ({
				layer: Layer.empty,
				runMain,
				format: (error) => {
					if (throwing) throw new Error("formatter broke");
					return `fmt:${String(error)}`;
				},
			}),
		});
		fire("unhandledRejection", "x");
		throwing = true;
		fire("unhandledRejection", "y");
		assert.deepStrictEqual(stderr, ["srv: unhandledRejection: fmt:x\n", "srv: unhandledRejection: y\n"]);
		await stop(fibers);
	});
});

const guardMainWith = (env: Readonly<Record<string, string>>, ...flags: ReadonlyArray<string>) =>
	ChildProcess.make(
		process.execPath,
		[
			"--import",
			pathToFileURL(join(import.meta.dirname, "fixtures", "ts-resolve.mjs")).href,
			join(import.meta.dirname, "fixtures", "guard-main.ts"),
			...flags,
		],
		{ env: { PATH: process.env.PATH ?? "", ...env } },
	);
const guardMain = (...flags: ReadonlyArray<string>) => guardMainWith({}, ...flags);

/** Wait until the child's stderr contains `text`: the "connected" report lands on a later tick than the first responses. */
const stderrShows = (server: McpProcess, text: string) =>
	server.stderrUntil((stderr) => stderr.includes(text), { timeout: "8 seconds" });

describe("McpGuard.run in a real process", () => {
	it.live("exitBeforeConnect: an uncaught exception after connect is logged and the server keeps serving", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(
				guardMain("--policy=exitBeforeConnect", "--inject=connected:uncaughtException"),
			);
			yield* stderrShows(server, "uncaughtException");
			const response = yield* server.handshake();
			assert.isDefined(response.result);
			yield* server.closeStdin;
			assert.strictEqual(yield* server.exitCode, 0);
			assert.include(
				yield* server.stderrFinal,
				"guard-fixture: uncaughtException (uncaughtException): formatted([injected] uncaughtException)",
			);
		}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("exit: the same injected exception ends the process with 1 (control)", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(guardMain("--policy=exit", "--inject=connected:uncaughtException"));
			assert.strictEqual(yield* server.exitCode, 1);
			assert.include(yield* server.stderrFinal, "guard-fixture: uncaughtException");
		}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("onRejection log: an injected rejection is logged and the server keeps serving", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(guardMain("--rejection=log", "--inject=connected:unhandledRejection"));
			yield* stderrShows(server, "unhandledRejection");
			assert.isDefined((yield* server.handshake()).result);
			yield* server.closeStdin;
			assert.strictEqual(yield* server.exitCode, 0);
		}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("onRejection default: an injected rejection exits 1", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(guardMain("--inject=connected:unhandledRejection"));
			assert.strictEqual(yield* server.exitCode, 1);
			assert.include(
				yield* server.stderrFinal,
				"guard-fixture: unhandledRejection: formatted([injected] unhandledRejection)",
			);
		}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("exitBeforeConnect: an injected rejection once connected is logged and the server keeps serving", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(
				guardMain("--rejection=exitBeforeConnect", "--inject=connected:unhandledRejection"),
			);
			yield* stderrShows(server, "unhandledRejection");
			assert.isDefined((yield* server.handshake()).result);
			yield* server.closeStdin;
			assert.strictEqual(yield* server.exitCode, 0);
		}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
	);

	// --genuine-crash: a REAL crash once connected (a timer throw, or a rejection nothing handles), routed by Node.
	const genuine = [
		{ kind: "uncaughtException", flags: ["--policy=exitBeforeConnect"], serves: true },
		{ kind: "uncaughtException", flags: ["--policy=exit"], serves: false },
		{ kind: "unhandledRejection", flags: ["--rejection=log"], serves: true },
		{ kind: "unhandledRejection", flags: ["--rejection=exitBeforeConnect"], serves: true },
		{ kind: "unhandledRejection", flags: ["--rejection=exit"], serves: false },
	] as const;
	for (const { kind, flags, serves } of genuine) {
		it.live(
			`${flags.join(" ")}: a genuine ${kind} once connected ${serves ? "is logged and the server keeps serving" : "exits 1"}`,
			() =>
				Effect.gen(function* () {
					const server = yield* McpProcess.spawn(guardMain(...flags, `--genuine-crash=${kind}`));
					const report =
						kind === "uncaughtException"
							? "guard-fixture: uncaughtException (uncaughtException): formatted([genuine] uncaughtException)"
							: "guard-fixture: unhandledRejection: formatted([genuine] unhandledRejection)";
					if (serves) {
						yield* stderrShows(server, report);
						assert.isDefined((yield* server.handshake()).result);
						yield* server.closeStdin;
						assert.strictEqual(yield* server.exitCode, 0);
					} else {
						assert.strictEqual(yield* server.exitCode, 1);
					}
					const stderr = yield* server.stderrFinal;
					assert.include(stderr, report);
					assert.notInclude(stderr, "[injected]");
				}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
		);
	}

	// injectCrash at "load": raised before load() is called, so the pre-connect half of every policy applies.
	const atLoad = [
		{ kind: "uncaughtException", flags: ["--policy=exitBeforeConnect"] },
		{ kind: "uncaughtException", flags: ["--policy=exit"] },
		{ kind: "unhandledRejection", flags: ["--rejection=exitBeforeConnect"] },
		{ kind: "unhandledRejection", flags: ["--rejection=exit"] },
	] as const;
	for (const { kind, flags } of atLoad) {
		it.live(`${flags.join(" ")}: an injected ${kind} at load exits 1 before load() runs`, () =>
			Effect.gen(function* () {
				const server = yield* McpProcess.spawn(guardMain(...flags, `--inject=load:${kind}`, "--trace-load"));
				assert.strictEqual(yield* server.exitCode, 1);
				const stderr = yield* server.stderrFinal;
				// Reported by the guard's own formatter: no server `format` is loaded yet.
				assert.include(stderr, `guard-fixture: ${kind}`);
				assert.include(stderr, `Error: [injected] ${kind}`);
				assert.notInclude(stderr, "formatted(");
				assert.notInclude(stderr, "load ran");
			}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
		);
	}

	it.live("onRejection log: an injected rejection at load is logged, then the server loads and serves", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(
				guardMain("--policy=exitBeforeConnect", "--rejection=log", "--inject=load:unhandledRejection", "--trace-load"),
			);
			yield* stderrShows(server, "load ran");
			assert.isDefined((yield* server.handshake()).result);
			yield* server.closeStdin;
			assert.strictEqual(yield* server.exitCode, 0);
			const stderr = yield* server.stderrFinal;
			const report = stderr.indexOf("guard-fixture: unhandledRejection: Error: [injected] unhandledRejection");
			assert.isAtLeast(report, 0);
			assert.isBelow(report, stderr.indexOf("guard-fixture: load ran"), "the crash is handled before load() is called");
		}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("exitBeforeConnect: a crash while loading exits 1", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(guardMain("--policy=exitBeforeConnect", "--crash-in-load"));
			assert.strictEqual(yield* server.exitCode, 1);
			assert.include(yield* server.stderrFinal, "crashed while loading");
		}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("a failing load is startup failed, exit 1, even under a log-only policy", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(guardMain("--policy=exitBeforeConnect", "--rejection=log", "--fail-load"));
			assert.strictEqual(yield* server.exitCode, 1);
			assert.include(yield* server.stderrFinal, "guard-fixture: startup failed: Error: no server here");
		}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
	);

	it.live("with no crash injected, the guarded server serves and exits 0 on stdin close", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(guardMain("--policy=exitBeforeConnect"));
			assert.isDefined((yield* server.handshake()).result);
			yield* server.closeStdin;
			assert.strictEqual(yield* server.exitCode, 0);
			assert.strictEqual(yield* server.stderrFinal, "");
		}).pipe(Effect.scoped, Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer)),
	);
});

const ECHO_CALL = { jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: "echo", arguments: { text: "hi" } } };
const ECHO_SPAN = "tools/call echo";

// A guard exit skips every finalizer, so only the beforeExit flush can ship what the exporter holds. `--otlp` exports
// to the collector with no interval export, and `signal:` lets the test crash the server after the call's span ended.
describe("McpGuard.run: a guard exit flushes a serving server's telemetry", () => {
	// layerTest declares no ChildProcessSpawner, so the spawner comes from NodeServices.layer; layerTest is built from that
	// same layer, which is memoized by reference, so the merge builds the platform services once.
	const Live = Layer.merge(NodeHttpServer.layerTest, NodeServices.layer);

	it.live("an injected crash on SIGUSR2 after a tool call exits 1 and ships the call's span", () =>
		Effect.gen(function* () {
			const collector = yield* OtlpCollector.make;
			const server = yield* McpProcess.spawn(
				guardMainWith(
					{ OTEL_EXPORTER_OTLP_ENDPOINT: collector.endpoint },
					"--policy=exitBeforeConnect",
					"--otlp",
					"--inject=signal:unhandledRejection",
				),
			);
			yield* server.handshake();
			yield* server.send(ECHO_CALL);
			yield* server.readUntilResponse(2);
			yield* server.kill("SIGUSR2");
			assert.strictEqual(yield* server.exitCode, 1);
			assert.include(
				yield* server.stderrFinal,
				"guard-fixture: unhandledRejection: formatted([injected] unhandledRejection)",
			);
			const spans = yield* collector.spansUntil((spans) => spans.some((span) => span.name === ECHO_SPAN), {
				timeout: "5 seconds",
			});
			assert.isDefined(spans.find((span) => span.name === ECHO_SPAN));
		}).pipe(Effect.scoped, Effect.timeout("20 seconds"), Effect.provide(Live)),
	);

	it.live("control: the same server ended by SIGKILL after the same call ships nothing", () =>
		Effect.gen(function* () {
			const collector = yield* OtlpCollector.make;
			const server = yield* McpProcess.spawn(
				guardMainWith(
					{ OTEL_EXPORTER_OTLP_ENDPOINT: collector.endpoint },
					"--policy=exitBeforeConnect",
					"--otlp",
					"--inject=signal:unhandledRejection",
				),
			);
			yield* server.handshake();
			yield* server.send(ECHO_CALL);
			yield* server.readUntilResponse(2);
			process.kill(server.pid, "SIGKILL");
			yield* server.stderrFinal;
			assert.deepStrictEqual(yield* collector.spans, []);
		}).pipe(Effect.scoped, Effect.timeout("20 seconds"), Effect.provide(Live)),
	);

	it.live("under a policy that only logs it, SIGUSR2 is reported and the server keeps serving", () =>
		Effect.gen(function* () {
			const server = yield* McpProcess.spawn(guardMain("--rejection=log", "--inject=signal:unhandledRejection"));
			yield* server.handshake();
			assert.notInclude(yield* server.stderrSoFar, "[injected]", "nothing is raised before the signal");
			process.kill(server.pid, "SIGUSR2");
			yield* stderrShows(server, "unhandledRejection");
			yield* server.send(ECHO_CALL);
			assert.isDefined((yield* server.readUntilResponse(2)).response.result);
			yield* server.closeStdin;
			assert.strictEqual(yield* server.exitCode, 0);
		}).pipe(Effect.scoped, Effect.timeout("20 seconds"), Effect.provide(NodeServices.layer)),
	);
});
