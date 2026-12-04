import { assert, describe, it } from "@effect/vitest";
import type { ProcessGuardControl, ProcessGuardHost, ProcessGuardOptions } from "../src/guard.js";
import { ProcessGuard } from "../src/guard.js";

class ExitCalled extends Error {
	constructor(readonly code: number | undefined) {
		super(`exit(${code})`);
	}
}

/**
 * A host double with a driven timer: nothing waits on a real clock. `exit` throws, as a real one never returns, and
 * `stdout` is a spy the guard has no business touching.
 */
const fakeHost = () => {
	const listeners: Record<string, (...args: ReadonlyArray<unknown>) => void> = {};
	const stderr: Array<string> = [];
	const stdout: Array<string> = [];
	const events: Array<string> = [];
	const timers: Array<{ readonly ms: number; readonly callback: () => void; cancelled: boolean }> = [];
	const host = {
		on: (event: string, listener: (...args: ReadonlyArray<unknown>) => void) => {
			listeners[event] = listener;
		},
		emit: (event: string, ...args: ReadonlyArray<unknown>) => listeners[event]?.(...args),
		stderr: { write: (chunk: string) => stderr.push(chunk) },
		stdout: { write: (chunk: string) => stdout.push(chunk) },
		exit: (code?: number): never => {
			events.push(`exit(${code})`);
			throw new ExitCalled(code);
		},
		setTimer: (callback: () => void, ms: number) => {
			const timer = { ms, callback, cancelled: false };
			timers.push(timer);
			return () => {
				timer.cancelled = true;
			};
		},
	} as ProcessGuardHost;
	const fire = (event: "uncaughtException" | "unhandledRejection", value: unknown) => {
		try {
			listeners[event]?.(value, "uncaughtException");
		} catch (error) {
			if (!(error instanceof ExitCalled)) throw error;
		}
	};
	/** Run every live timer due within `ms`, as if that much time had passed. */
	const advance = (ms: number) => {
		for (const timer of timers.filter((t) => !t.cancelled && t.ms <= ms)) {
			timer.cancelled = true;
			timer.callback();
		}
	};
	return { host, stderr, stdout, events, timers, fire, advance };
};

/** Let every queued promise reaction run. */
const drain = async () => {
	for (let i = 0; i < 10; i++) await Promise.resolve();
};

/** A promise and the functions that settle it. */
const deferred = () => {
	let resolve: () => void = () => undefined;
	let reject: (error: unknown) => void = () => undefined;
	const promise = new Promise<void>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
};

const guarded = async (
	host: ProcessGuardHost,
	setup: (guard: ProcessGuardControl) => void,
	extra: Partial<ProcessGuardOptions> = {},
): Promise<ProcessGuardControl> => {
	let control: ProcessGuardControl | undefined;
	await ProcessGuard.run({
		label: "srv",
		host,
		...extra,
		load: async (guard) => {
			control = guard;
			setup(guard);
		},
	});
	if (control === undefined) throw new Error("load never ran");
	return control;
};

describe("ProcessGuardControl.useBeforeExit", () => {
	it("a hook that resolves: exit(1) is called after the hook settles, not before", async () => {
		const { host, events, fire, timers } = fakeHost();
		const flush = deferred();
		await guarded(host, (guard) =>
			guard.useBeforeExit(() => {
				events.push("hook");
				return flush.promise.then(() => {
					events.push("flushed");
				});
			}),
		);
		fire("uncaughtException", new Error("boom"));
		await drain();
		assert.deepStrictEqual(events, ["hook"], "no exit while the hook is pending");
		flush.resolve();
		await drain();
		assert.deepStrictEqual(events, ["hook", "flushed", "exit(1)"]);
		assert.strictEqual(timers.length, 1);
		assert.strictEqual(timers[0]?.ms, 2000, "bounded by 2 seconds");
		assert.isTrue(timers[0]?.cancelled, "the bound is cleared once the hook settles");
	});

	it("a hook that never settles: exit(1) is still called once the 2 second bound passes", async () => {
		const { host, events, fire, advance, stderr } = fakeHost();
		await guarded(host, (guard) => guard.useBeforeExit(() => new Promise<void>(() => undefined)));
		fire("unhandledRejection", new Error("nope"));
		await drain();
		advance(1999);
		await drain();
		assert.deepStrictEqual(events, [], "no exit before the bound");
		advance(2000);
		await drain();
		assert.deepStrictEqual(events, ["exit(1)"]);
		assert.match(stderr.at(-1) ?? "", /^srv: beforeExit timed out after 2 seconds\n$/);
	});

	it("a hook that rejects: exit(1) is called, the failure goes to stderr, and nothing reaches stdout", async () => {
		const { host, events, fire, stdout, stderr } = fakeHost();
		await guarded(host, (guard) => guard.useBeforeExit(() => Promise.reject(new Error("exporter down"))));
		fire("uncaughtException", new Error("boom"));
		await drain();
		assert.deepStrictEqual(events, ["exit(1)"]);
		assert.deepStrictEqual(stdout, []);
		assert.strictEqual(stderr.length, 2);
		assert.match(stderr[0] ?? "", /^srv: uncaughtException \(uncaughtException\): Error: boom/);
		assert.match(stderr[1] ?? "", /^srv: beforeExit failed: Error: exporter down/);
	});

	it("a stderr that throws while reporting the hook's failure still exits, raising nothing", async () => {
		const { host, events, fire } = fakeHost();
		const original = host.stderr.write;
		(host.stderr as { write: (chunk: string) => unknown }).write = (chunk: string) => {
			if (chunk.startsWith("srv: beforeExit")) throw new Error("stderr closed");
			return original(chunk);
		};
		const failed = deferred();
		await guarded(host, (guard) => guard.useBeforeExit(() => failed.promise));
		fire("uncaughtException", new Error("boom"));
		failed.reject(new Error("exporter down"));
		await drain();
		assert.deepStrictEqual(events, ["exit(1)"]);
	});

	it("a hook that throws synchronously: exit(1) is still called", async () => {
		const { host, events, fire, stdout } = fakeHost();
		await guarded(host, (guard) =>
			guard.useBeforeExit(() => {
				events.push("hook");
				throw new Error("sync");
			}),
		);
		fire("uncaughtException", new Error("boom"));
		await drain();
		assert.deepStrictEqual(events, ["hook", "exit(1)"]);
		assert.deepStrictEqual(stdout, []);
	});

	it("two crashes in a row: the hook runs once and the second crash exits at once", async () => {
		const { host, events, fire } = fakeHost();
		let runs = 0;
		await guarded(host, (guard) =>
			guard.useBeforeExit(() => {
				runs += 1;
				return new Promise<void>(() => undefined);
			}),
		);
		fire("uncaughtException", new Error("first"));
		await drain();
		assert.deepStrictEqual(events, []);
		fire("uncaughtException", new Error("second"));
		assert.deepStrictEqual(events, ["exit(1)"], "exits on the second crash's own tick");
		assert.strictEqual(runs, 1);
	});

	it("a crash raised by the hook itself exits at once, without running the hook again", async () => {
		const { host, events, fire } = fakeHost();
		let runs = 0;
		await guarded(host, (guard) =>
			guard.useBeforeExit(() => {
				runs += 1;
				// What Node would do with a throw from inside the flush: route it back to the guard.
				fire("unhandledRejection", new Error("flush crashed"));
				return new Promise<void>(() => undefined);
			}),
		);
		fire("uncaughtException", new Error("boom"));
		assert.deepStrictEqual(events, ["exit(1)"]);
		assert.strictEqual(runs, 1);
	});

	it("a second useBeforeExit replaces the first: the last hook wins", async () => {
		const { host, events, fire } = fakeHost();
		const control = await guarded(host, (guard) =>
			guard.useBeforeExit(async () => {
				events.push("first");
			}),
		);
		control.useBeforeExit(async () => {
			events.push("second");
		});
		fire("uncaughtException", new Error("boom"));
		await drain();
		assert.deepStrictEqual(events, ["second", "exit(1)"]);
	});

	it("a hook registered after load resolved still runs", async () => {
		const { host, events, fire } = fakeHost();
		const control = await guarded(host, () => undefined);
		control.useBeforeExit(async () => {
			events.push("hook");
		});
		fire("unhandledRejection", "late");
		await drain();
		assert.deepStrictEqual(events, ["hook", "exit(1)"]);
	});

	it("a startup failure runs the hook before exit(1)", async () => {
		const { host, events } = fakeHost();
		const outcome = await ProcessGuard.run({
			label: "srv",
			host,
			load: async (guard) => {
				guard.useBeforeExit(async () => {
					events.push("hook");
				});
				throw new Error("cannot load");
			},
		}).then(
			() => "resolved",
			(error: unknown) => (error instanceof ExitCalled ? "exited" : Promise.reject(error)),
		);
		assert.strictEqual(outcome, "exited");
		assert.deepStrictEqual(events, ["hook", "exit(1)"]);
	});

	it("a crash the policy only logs never runs the hook", async () => {
		const { host, events, fire, timers } = fakeHost();
		await guarded(
			host,
			(guard) => {
				guard.useBeforeExit(async () => {
					events.push("hook");
				});
				guard.markConnected();
			},
			{ policy: { onUncaught: "exitBeforeConnect", onRejection: "log" } },
		);
		fire("uncaughtException", new Error("served on"));
		fire("unhandledRejection", "logged");
		await drain();
		assert.deepStrictEqual(events, []);
		assert.deepStrictEqual(timers, []);
	});

	it("with no hook, exit(1) is synchronous, as before", async () => {
		const { host, events, fire, timers } = fakeHost();
		await guarded(host, () => undefined);
		fire("uncaughtException", new Error("boom"));
		assert.deepStrictEqual(events, ["exit(1)"]);
		assert.deepStrictEqual(timers, []);
	});
});
