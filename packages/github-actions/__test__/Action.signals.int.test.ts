// @module-tag int
// `Action.run` under a real `SIGINT` and `SIGTERM`, delivered by the kernel to a
// real `node` process running `fixtures/signal-entry.ts`. What is pinned: the
// program is interrupted, its finalizers run, a child process spawned under its
// scope is terminated, a second signal does not restart the interruption, and
// the process exits by itself with `128 + n` rather than dying of the signal.
//
// Every wait is on a condition (a file appears, a line is printed, the process
// exits), bounded by a count of polls, never by reading a clock.

import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { afterEach, assert, describe, it } from "@effect/vitest";

// Signals cannot be delivered to a Windows process the way the runner delivers
// them on Linux and macOS: `process.kill(pid, "SIGINT")` there terminates the
// target outright, so there is no handler to test.
const WINDOWS = process.platform === "win32";

const FIXTURES = join(import.meta.dirname, "fixtures");
const HOOK = pathToFileURL(join(FIXTURES, "ts-resolve.mjs")).href;
const ENTRY = join(FIXTURES, "signal-entry.ts");

/** Polls of {@link waitFor} before it gives up: a bound on attempts, not on time. */
const POLLS = 1_000;

interface Entry {
	readonly child: ChildProcess;
	readonly dir: string;
	/** Everything the child has printed so far, stdout and stderr together. */
	readonly output: () => string;
	readonly exited: Promise<{ readonly code: number | null; readonly signal: NodeJS.Signals | null }>;
}

const children: Array<ChildProcess> = [];
const dirs: Array<string> = [];

afterEach(async () => {
	// Only a failed test leaves a child running; kill it so it cannot outlive the suite.
	for (const child of children.splice(0))
		if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
	for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true });
});

const start = async (mode: string, env: Readonly<Record<string, string>> = {}): Promise<Entry> => {
	const dir = await mkdtemp(join(tmpdir(), "action-signals-"));
	dirs.push(dir);
	const child = spawn(process.execPath, ["--import", HOOK, ENTRY, dir, mode], {
		env: { PATH: process.env.PATH ?? "", ...env },
		stdio: ["ignore", "pipe", "pipe"],
	});
	children.push(child);
	let output = "";
	child.stdout?.on("data", (chunk: Buffer) => {
		output += chunk.toString();
	});
	child.stderr?.on("data", (chunk: Buffer) => {
		output += chunk.toString();
	});
	const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) => {
		child.once("exit", (code, signal) => resolve({ code, signal }));
	});
	const entry: Entry = { child, dir, output: () => output, exited };
	await waitFor(entry, "the program to hold its resource", () => existsSync(join(dir, "ready")));
	return entry;
};

/** Poll `check` until it holds. Fails early, with the child's output, if the child exits first. */
const waitFor = async (entry: Entry, what: string, check: () => boolean): Promise<void> => {
	for (let poll = 0; poll < POLLS; poll++) {
		if (check()) return;
		if (entry.child.exitCode !== null || entry.child.signalCode !== null) break;
		await pause(10);
	}
	if (check()) return;
	assert.fail(`gave up waiting for ${what}; the child printed:\n${entry.output()}`);
};

/** Whether a process with `pid` still exists, by the signal-0 probe. */
const alive = (pid: number): boolean => {
	try {
		process.kill(pid, 0);
		return true;
	} catch (error) {
		return (error as NodeJS.ErrnoException).code === "EPERM";
	}
};

describe.skipIf(WINDOWS)("Action.run under a real signal", () => {
	for (const [signal, code] of [
		["SIGINT", 130],
		["SIGTERM", 143],
	] as const) {
		it(`${signal} runs the program's finalizer and the process exits by itself with ${code}`, async () => {
			const entry = await start("scoped");
			assert.isFalse(existsSync(join(entry.dir, "marker")), "the finalizer must not have run before the signal");
			entry.child.kill(signal);
			const exit = await entry.exited;
			// Exited, not killed: a process that died of the signal's default
			// disposition reports the signal here and a null code.
			assert.deepStrictEqual(exit, { code, signal: null }, entry.output());
			assert.strictEqual(readFileSync(join(entry.dir, "marker"), "utf8"), "finalized");
			const output = entry.output();
			assert.include(output, `Received ${signal}; interrupting the action so its finalizers run.`);
			assert.include(output, `Action interrupted by ${signal}; its finalizers have run.`);
			// A cancellation is not reported as a failure annotation.
			assert.notInclude(output, "::error::");
		});
	}

	it("a child process spawned under the program's scope is gone after SIGINT", async () => {
		const entry = await start("spawn");
		await waitFor(entry, "the child's pid", () => existsSync(join(entry.dir, "child.pid")));
		const pid = Number(readFileSync(join(entry.dir, "child.pid"), "utf8"));
		assert.isTrue(alive(pid), "the control: the spawned child is running before the signal");
		entry.child.kill("SIGINT");
		assert.deepStrictEqual(await entry.exited, { code: 130, signal: null }, entry.output());
		await waitFor(entry, `the spawned child ${pid} to be gone`, () => !alive(pid));
	});

	it("SIGTERM during a slow finalizer neither restarts nor abandons the interruption SIGINT began", async () => {
		const entry = await start("slow");
		entry.child.kill("SIGINT");
		await waitFor(entry, "the finalizer to start", () => existsSync(join(entry.dir, "finalizing")));
		entry.child.kill("SIGTERM");
		await waitFor(entry, "the second signal to be acknowledged", () =>
			entry.output().includes("Received SIGTERM while the action is still interrupting; waiting for its finalizers."),
		);
		await writeFile(join(entry.dir, "release"), "");
		// The first signal's code: the second did not take over the interruption.
		assert.deepStrictEqual(await entry.exited, { code: 130, signal: null }, entry.output());
		assert.strictEqual(readFileSync(join(entry.dir, "finalizer.log"), "utf8"), "start\nend\n");
		assert.strictEqual(readFileSync(join(entry.dir, "marker"), "utf8"), "finalized");
	});

	it("a post entry is treated like main: SIGTERM runs its finalizers and exits 143 with no error annotation", async () => {
		const entry = await start("post", { "STATE_saved-by-main": JSON.stringify("from-main") });
		assert.strictEqual(readFileSync(join(entry.dir, "state"), "utf8"), "from-main");
		entry.child.kill("SIGTERM");
		assert.deepStrictEqual(await entry.exited, { code: 143, signal: null }, entry.output());
		assert.strictEqual(readFileSync(join(entry.dir, "marker"), "utf8"), "finalized");
		assert.notInclude(entry.output(), "::error::");
	});

	it("the control: with interruptOnSignal false, SIGINT kills the process and no finalizer runs", async () => {
		const entry = await start("opt-out");
		entry.child.kill("SIGINT");
		assert.deepStrictEqual(await entry.exited, { code: null, signal: "SIGINT" }, entry.output());
		assert.isFalse(existsSync(join(entry.dir, "marker")));
	});
});
