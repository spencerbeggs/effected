// `runBounded` is plain Node, so these tests run real `node -e` children and
// await promises directly: there is no Effect to run. No test reads a clock.
// A deadline is either tiny (a child that dies of the first signal) or a
// manual timer the test fires once the child reports it is ready, so the
// escalation order is driven, never raced.

import { EventEmitter } from "node:events";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assert, describe, it } from "@effect/vitest";
import type { BoundedHost, BoundedResult } from "../src/node-bounded.js";
import { runBounded } from "../src/node-bounded.js";

const node = process.execPath;
/** Far past any test: a grace period or deadline that must never be the thing that ends the run. */
const NEVER = 600_000;
const posix = process.platform !== "win32";

/** A host double: an emitter for the parent's signals, a log of re-raised signals, and timers the test fires. */
const makeHost = (options: { readonly manualTimers?: boolean } = {}) => {
	const emitter = new EventEmitter();
	const raised: Array<readonly [number, NodeJS.Signals]> = [];
	const timers: Array<{ readonly ms: number; readonly fire: () => void; cancelled: boolean }> = [];
	const host: BoundedHost = {
		pid: 4242,
		on: (signal, listener) => emitter.on(signal, listener),
		off: (signal, listener) => emitter.off(signal, listener),
		listenerCount: (signal) => emitter.listenerCount(signal),
		kill: (pid, signal) => raised.push([pid, signal]),
		...(options.manualTimers === true
			? {
					setTimer: (fire: () => void, ms: number) => {
						const timer = { ms, fire, cancelled: false };
						timers.push(timer);
						return () => {
							timer.cancelled = true;
						};
					},
				}
			: {}),
	};
	return { host, emitter, raised, timers };
};

/** Resolves once `path` exists: how a child says it has reached a known point. */
const appears = (path: string): Promise<void> =>
	new Promise((resolve) => {
		const poll = (): void => {
			if (existsSync(path)) resolve();
			else setTimeout(poll, 5);
		};
		poll();
	});

const withTemp = async <A>(use: (dir: string) => Promise<A>): Promise<A> => {
	const dir = mkdtempSync(join(tmpdir(), "effected-bounded-"));
	try {
		return await use(dir);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
};

/** Narrows a result to one variant, failing with the whole result when it is another. */
const expectTag = <T extends BoundedResult["_tag"]>(
	result: BoundedResult,
	tag: T,
): Extract<BoundedResult, { readonly _tag: T }> => {
	if (result._tag !== tag) throw new Error(`expected ${tag}, got ${JSON.stringify(result)}`);
	return result as Extract<BoundedResult, { readonly _tag: T }>;
};

/** A child that outlives every test but not the run: a test that fails must not leave it behind for good. */
const SLEEP = "setTimeout(() => {}, 120000)";

describe("runBounded: a child that ends on its own", () => {
	it("exit 0 is Exited with the captured stdout and stderr", async () => {
		const result = expectTag(
			await runBounded(node, ["-e", 'console.log("out"); console.error("err")'], { timeoutMs: NEVER }),
			"Exited",
		);
		assert.deepStrictEqual(result, {
			_tag: "Exited",
			code: 0,
			stdout: "out\n",
			stderr: "err\n",
			stdoutTruncated: false,
			stderrTruncated: false,
		});
	});

	it("a non-zero exit is Exited with that code, not a failure", async () => {
		const result = expectTag(
			await runBounded(node, ["-e", 'process.stderr.write("bad"); process.exit(3)'], { timeoutMs: NEVER }),
			"Exited",
		);
		assert.strictEqual(result.code, 3);
		assert.strictEqual(result.stderr, "bad");
	});

	it("arguments are passed as argv, never through a shell", async () => {
		const tricky = "$(echo pwned); `x` && 'q' \"d\"";
		const result = expectTag(
			await runBounded(node, ["-e", "process.stdout.write(process.argv[1])", tricky], { timeoutMs: NEVER }),
			"Exited",
		);
		assert.strictEqual(result.stdout, tricky);
	});

	it("cwd and env reach the child", async () => {
		await withTemp(async (dir) => {
			const result = expectTag(
				await runBounded(node, ["-e", "process.stdout.write(process.cwd() + '|' + process.env.BOUNDED_PROBE)"], {
					timeoutMs: NEVER,
					cwd: dir,
					env: { ...process.env, BOUNDED_PROBE: "yes" },
				}),
				"Exited",
			);
			assert.isTrue(result.stdout.endsWith("|yes"), result.stdout);
			assert.include(result.stdout, "effected-bounded-");
		});
	});

	it("stderr: 'ignore' captures none of it", async () => {
		const result = expectTag(
			await runBounded(node, ["-e", 'console.error("err"); console.log("out")'], {
				timeoutMs: NEVER,
				stderr: "ignore",
			}),
			"Exited",
		);
		assert.strictEqual(result.stderr, "");
		assert.strictEqual(result.stdout, "out\n");
	});

	it("a child ended by a signal the helper did not send is Killed", async () => {
		const result = expectTag(
			await runBounded(node, ["-e", 'process.kill(process.pid, "SIGKILL")'], { timeoutMs: NEVER }),
			"Killed",
		);
		assert.strictEqual(result.signal, "SIGKILL");
	});
});

describe("runBounded: the deadline", () => {
	it("a child past the deadline is sent SIGTERM and reported TimedOut", async () => {
		const result = expectTag(await runBounded(node, ["-e", SLEEP], { timeoutMs: 20, graceMs: NEVER }), "TimedOut");
		assert.strictEqual(result.escalated, false);
		if (posix) assert.strictEqual(result.signal, "SIGTERM");
	});

	it.skipIf(!posix)("a child that ignores SIGTERM is sent SIGKILL after the grace period", async () => {
		await withTemp(async (dir) => {
			const ready = join(dir, "ready");
			const { host, timers } = makeHost({ manualTimers: true });
			const script = `process.on("SIGTERM", () => { require("node:fs").writeFileSync(${JSON.stringify(`${ready}.term`)}, ""); }); require("node:fs").writeFileSync(${JSON.stringify(ready)}, ""); ${SLEEP}`;
			const running = runBounded(node, ["-e", script], { timeoutMs: 5000, graceMs: 700, host });
			assert.deepStrictEqual(
				timers.map((timer) => timer.ms),
				[5000],
				"only the deadline is armed at the start",
			);
			await appears(ready);
			timers[0]?.fire();
			// The child received SIGTERM and lived: only now is the grace timer the thing that ends it.
			await appears(`${ready}.term`);
			assert.deepStrictEqual(
				timers.map((timer) => timer.ms),
				[5000, 700],
				"the grace timer is armed by the deadline",
			);
			timers[1]?.fire();
			const result = expectTag(await running, "TimedOut");
			assert.strictEqual(result.escalated, true);
			assert.strictEqual(result.signal, "SIGKILL");
			assert.isTrue(
				timers.every((timer) => timer.cancelled),
				"every timer is cancelled once the run resolves",
			);
		});
	});

	it("a child that handles SIGTERM and exits cleanly is still TimedOut, with its code", async () => {
		await withTemp(async (dir) => {
			const ready = join(dir, "ready");
			const { host, timers } = makeHost({ manualTimers: true });
			const script = `process.on("SIGTERM", () => process.exit(7)); require("node:fs").writeFileSync(${JSON.stringify(ready)}, ""); ${SLEEP}`;
			const running = runBounded(node, ["-e", script], { timeoutMs: 5000, host });
			await appears(ready);
			timers[0]?.fire();
			const result = expectTag(await running, "TimedOut");
			assert.strictEqual(result.escalated, false);
			if (posix) {
				assert.strictEqual(result.code, 7);
				assert.strictEqual(result.signal, null);
			}
		});
	});

	it.skipIf(!posix)("the signal reaches the child's whole process group", async () => {
		await withTemp(async (dir) => {
			const ready = join(dir, "ready");
			const { host, timers } = makeHost({ manualTimers: true });
			// The grandchild inherits the stdout pipe, so the run closes only when BOTH are gone. The child ignores
			// nothing; were the signal sent to it alone, the grandchild would hold the pipe and this test would hang.
			const script = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(SLEEP)}], { stdio: "inherit" }); require("node:fs").writeFileSync(${JSON.stringify(ready)}, ""); ${SLEEP}`;
			const running = runBounded(node, ["-e", script], { timeoutMs: 5000, graceMs: NEVER, host });
			await appears(ready);
			timers[0]?.fire();
			const result = expectTag(await running, "TimedOut");
			assert.strictEqual(result.escalated, false);
			assert.strictEqual(result.signal, "SIGTERM");
		});
	});

	it.skipIf(!posix)("a grandchild outside the group holding the pipe cannot keep the call waiting", async () => {
		await withTemp(async (dir) => {
			const ready = join(dir, "ready");
			const { host, timers } = makeHost({ manualTimers: true });
			// The grandchild leaves the group (detached) and keeps the pipe; it ends itself once the pipe is destroyed.
			const grandchild = `process.stdout.on("error", () => process.exit(0)); setInterval(() => process.stdout.write("."), 20); setTimeout(() => process.exit(0), 120000)`;
			const script = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(grandchild)}], { stdio: "inherit", detached: true }).unref(); require("node:fs").writeFileSync(${JSON.stringify(ready)}, ""); ${SLEEP}`;
			const running = runBounded(node, ["-e", script], { timeoutMs: 5000, graceMs: 700, host });
			await appears(ready);
			timers[0]?.fire();
			timers[1]?.fire();
			assert.strictEqual(timers.length, 3, "SIGKILL arms the reap timer");
			timers[2]?.fire();
			const result = expectTag(await running, "TimedOut");
			assert.strictEqual(result.escalated, true);
		});
	});
});

describe("runBounded: the output cap", () => {
	it("stdout over the cap keeps exactly the cap and flags the truncation; the child still finishes", async () => {
		const result = expectTag(
			await runBounded(node, ["-e", 'process.stdout.write("x".repeat(300000)); process.stderr.write("small")'], {
				timeoutMs: NEVER,
				maxOutputBytes: 1000,
			}),
			"Exited",
		);
		assert.strictEqual(result.code, 0);
		assert.strictEqual(result.stdout, "x".repeat(1000));
		assert.strictEqual(result.stdoutTruncated, true);
		assert.strictEqual(result.stderr, "small");
		assert.strictEqual(result.stderrTruncated, false);
	});

	it("stderr has its own cap and flag", async () => {
		const result = expectTag(
			await runBounded(node, ["-e", 'process.stderr.write("e".repeat(5000)); process.stdout.write("ok")'], {
				timeoutMs: NEVER,
				maxOutputBytes: 10,
			}),
			"Exited",
		);
		assert.strictEqual(result.stderr, "e".repeat(10));
		assert.strictEqual(result.stderrTruncated, true);
		assert.strictEqual(result.stdout, "ok");
		assert.strictEqual(result.stdoutTruncated, false);
	});

	it("output of exactly the cap is not truncated", async () => {
		const result = expectTag(
			await runBounded(node, ["-e", 'process.stdout.write("x".repeat(1000))'], {
				timeoutMs: NEVER,
				maxOutputBytes: 1000,
			}),
			"Exited",
		);
		assert.strictEqual(result.stdout.length, 1000);
		assert.strictEqual(result.stdoutTruncated, false);
	});

	it("onOverflow: 'terminate' stops a child that will not stop writing", async () => {
		const result = expectTag(
			await runBounded(
				node,
				[
					"-e",
					'setInterval(() => process.stdout.write("x".repeat(4096)), 1); setTimeout(() => process.exit(0), 120000)',
				],
				{
					timeoutMs: NEVER,
					graceMs: NEVER,
					maxOutputBytes: 1000,
					onOverflow: "terminate",
				},
			),
			"Stopped",
		);
		assert.strictEqual(result.reason, "output-limit");
		assert.strictEqual(result.parentSignal, null);
		assert.strictEqual(result.stdoutTruncated, true);
		assert.strictEqual(result.stdout.length, 1000);
	});
});

describe("runBounded: a child that never ran", () => {
	it("a missing executable is SpawnFailed with ENOENT", async () => {
		const { host, emitter } = makeHost();
		const result = expectTag(
			await runBounded("effected-no-such-executable-7f3a", [], { timeoutMs: NEVER, host }),
			"SpawnFailed",
		);
		assert.strictEqual(result.code, "ENOENT");
		assert.instanceOf(result.error, Error);
		assert.strictEqual(emitter.listenerCount("SIGTERM") + emitter.listenerCount("SIGINT"), 0);
	});

	it("an argument Node refuses outright is SpawnFailed, not a thrown error", async () => {
		const result = expectTag(await runBounded(node, ["a\0b"], { timeoutMs: NEVER }), "SpawnFailed");
		assert.strictEqual(result.code, "ERR_INVALID_ARG_VALUE");
	});

	it("an option out of range is SpawnFailed with ERR_OUT_OF_RANGE, and nothing is spawned", async () => {
		for (const options of [
			{ timeoutMs: Number.NaN },
			{ timeoutMs: -1 },
			{ timeoutMs: Number.POSITIVE_INFINITY },
			{ timeoutMs: undefined as unknown as number },
			{ timeoutMs: 10, graceMs: -5 },
			{ timeoutMs: 10, maxOutputBytes: Number.NaN },
		]) {
			const result = expectTag(await runBounded("effected-no-such-executable-7f3a", [], options), "SpawnFailed");
			assert.strictEqual(result.code, "ERR_OUT_OF_RANGE", JSON.stringify(options));
			assert.instanceOf(result.error, RangeError);
		}
	});

	it("a deadline past the longest timer is clamped, never the one-millisecond overflow", async () => {
		const { host, timers } = makeHost({ manualTimers: true });
		const result = await runBounded(node, ["-e", ""], { timeoutMs: 2 ** 40, host });
		expectTag(result, "Exited");
		assert.deepStrictEqual(
			timers.map((timer) => timer.ms),
			[2_147_483_647],
		);
	});
});

describe("runBounded: the caller's AbortSignal", () => {
	it("already aborted: nothing is spawned", async () => {
		const result = expectTag(
			await runBounded("effected-no-such-executable-7f3a", [], { timeoutMs: NEVER, signal: AbortSignal.abort() }),
			"Stopped",
		);
		// A spawn would have answered SpawnFailed for this executable.
		assert.strictEqual(result.reason, "aborted");
		assert.strictEqual(result.code, null);
		assert.strictEqual(result.signal, null);
	});

	it("aborting mid-run stops the child", async () => {
		const controller = new AbortController();
		const running = runBounded(node, ["-e", SLEEP], { timeoutMs: NEVER, graceMs: NEVER, signal: controller.signal });
		controller.abort();
		const result = expectTag(await running, "Stopped");
		assert.strictEqual(result.reason, "aborted");
		assert.strictEqual(result.escalated, false);
		if (posix) assert.strictEqual(result.signal, "SIGTERM");
	});
});

describe("runBounded: the parent's own signals", () => {
	it("listens for SIGTERM and SIGINT while the child runs, and for nothing afterwards", async () => {
		const { host, emitter, raised } = makeHost();
		const running = runBounded(node, ["-e", ""], { timeoutMs: NEVER, host });
		assert.strictEqual(emitter.listenerCount("SIGTERM"), 1);
		assert.strictEqual(emitter.listenerCount("SIGINT"), 1);
		expectTag(await running, "Exited");
		assert.strictEqual(emitter.listenerCount("SIGTERM"), 0);
		assert.strictEqual(emitter.listenerCount("SIGINT"), 0);
		assert.deepStrictEqual(raised, [], "no signal arrived, so none is handed back");
	});

	it("a parent signal stops the child, and is handed back when no other listener remains", async () => {
		const { host, emitter, raised } = makeHost();
		const running = runBounded(node, ["-e", SLEEP], { timeoutMs: NEVER, graceMs: NEVER, host });
		emitter.emit("SIGINT");
		assert.deepStrictEqual(raised, [], "not before the child is gone");
		const result = expectTag(await running, "Stopped");
		assert.strictEqual(result.reason, "parent-signal");
		assert.strictEqual(result.parentSignal, "SIGINT");
		assert.strictEqual(result.escalated, false);
		assert.strictEqual(emitter.listenerCount("SIGINT"), 0);
		assert.strictEqual(emitter.listenerCount("SIGTERM"), 0);
		assert.deepStrictEqual(raised, [[4242, "SIGINT"]]);
	});

	it("a parent signal is not handed back when the program has its own listener", async () => {
		const { host, emitter, raised } = makeHost();
		let own = 0;
		emitter.on("SIGTERM", () => {
			own++;
		});
		const running = runBounded(node, ["-e", SLEEP], { timeoutMs: NEVER, graceMs: NEVER, host });
		emitter.emit("SIGTERM");
		const result = expectTag(await running, "Stopped");
		assert.strictEqual(result.parentSignal, "SIGTERM");
		assert.strictEqual(own, 1, "the program's own listener still ran");
		assert.strictEqual(emitter.listenerCount("SIGTERM"), 1, "and is the only one left");
		assert.deepStrictEqual(raised, []);
	});

	it.skipIf(!posix)("a second parent signal sends SIGKILL without waiting out the grace period", async () => {
		await withTemp(async (dir) => {
			const ready = join(dir, "ready");
			const { host, emitter, raised } = makeHost();
			const script = `process.on("SIGTERM", () => { require("node:fs").writeFileSync(${JSON.stringify(`${ready}.term`)}, ""); }); require("node:fs").writeFileSync(${JSON.stringify(ready)}, ""); ${SLEEP}`;
			const running = runBounded(node, ["-e", script], { timeoutMs: NEVER, graceMs: NEVER, host });
			await appears(ready);
			emitter.emit("SIGINT");
			await appears(`${ready}.term`);
			emitter.emit("SIGINT");
			const result = expectTag(await running, "Stopped");
			assert.strictEqual(result.escalated, true);
			assert.strictEqual(result.signal, "SIGKILL");
			assert.deepStrictEqual(raised, [[4242, "SIGINT"]]);
		});
	});

	it("parentSignals: [] registers no listener", async () => {
		const { host, emitter } = makeHost();
		const running = runBounded(node, ["-e", ""], { timeoutMs: NEVER, parentSignals: [], host });
		assert.strictEqual(emitter.eventNames().length, 0);
		expectTag(await running, "Exited");
	});

	it("the default host is the running process, and its listeners are removed too", async () => {
		const before = { term: process.listenerCount("SIGTERM"), int: process.listenerCount("SIGINT") };
		const running = runBounded(node, ["-e", ""], { timeoutMs: NEVER });
		assert.strictEqual(process.listenerCount("SIGTERM"), before.term + 1);
		assert.strictEqual(process.listenerCount("SIGINT"), before.int + 1);
		expectTag(await running, "Exited");
		assert.strictEqual(process.listenerCount("SIGTERM"), before.term);
		assert.strictEqual(process.listenerCount("SIGINT"), before.int);
	});
});
