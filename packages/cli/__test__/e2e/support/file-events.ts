// Whether this machine delivers file events soon enough for a `--watch` case to mean anything. A saturated macOS
// `fseventsd` hands a directory watch its events seconds to minutes late: a case's own setup writes then arrive after the
// product's watch has started and count as rebuilds, and the edit a case makes on purpose may never arrive at all.

import { rmSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { TestContext } from "@effect/vitest";
import { assert } from "@effect/vitest";

/** How long the probe's event may take. A working event service delivers it within milliseconds. */
const DELIVERY_BOUND_MS = 1_000;

/** How long the directory may take to go quiet once the probe's event has arrived. */
const QUIET_BOUND_MS = 30_000;

const POLL_MS = 100;

const PROBE = "file-event-probe.txt";

const pause = () => new Promise<void>((wake) => setTimeout(wake, POLL_MS));

/**
 * Watches `directory` recursively, writes a probe file there, and waits for its event, then for `settleMs` without any
 * event.
 *
 * @returns why a `--watch` case proves nothing here, or `undefined` when the probe's event arrived and `settleMs` then
 * passed without an event. An event later than that is not ruled out.
 */
const lateFileEvents = async (directory: string, settleMs: number): Promise<string | undefined> => {
	const probe = join(directory, PROBE);
	let delivered = false;
	let seen = 0;
	let failure: Error | undefined;
	const watcher = watch(directory, { recursive: true }, (_event, filename) => {
		seen += 1;
		if (filename === PROBE) delivered = true;
	});
	watcher.on("error", (error: Error) => {
		failure = error;
	});
	try {
		for (let waited = 0; waited < DELIVERY_BOUND_MS && !delivered && failure === undefined; waited += POLL_MS) {
			// Written again on every poll: a directory watch can start a moment after `watch` returns and miss the first write.
			writeFileSync(probe, `${waited}\n`);
			await pause();
		}
		if (failure !== undefined) throw failure;
		if (!delivered) {
			return `${process.platform} delivered no event for a probe write within ${DELIVERY_BOUND_MS} ms, so a --watch case proves nothing here`;
		}
		// Removed before the wait for quiet, so that wait covers the removal's own event too.
		rmSync(probe);
		// Events can arrive out of order, so the probe's own event says nothing about the earlier writes'. This observes only
		// that no event came for `settleMs`.
		let last = seen;
		let quiet = 0;
		for (let waited = 0; waited < QUIET_BOUND_MS && quiet < settleMs && failure === undefined; waited += POLL_MS) {
			await pause();
			quiet = seen === last ? quiet + POLL_MS : 0;
			last = seen;
		}
		if (failure !== undefined) throw failure;
		return quiet >= settleMs
			? undefined
			: `${process.platform} was still delivering file events ${QUIET_BOUND_MS} ms after the last write, so a --watch case proves nothing here`;
	} finally {
		watcher.close();
		rmSync(probe, { force: true });
	}
};

/** Where a case runs, as {@link lateEventsOutcome} reads it. */
interface Host {
	readonly platform: NodeJS.Platform;
	/** The `CI` variable's value. */
	readonly ci: string | undefined;
}

/**
 * What a case does when file events are late: it fails on Linux CI, where a skip would hide a broken runner from every
 * run, and skips anywhere else. `CI=false` is not CI, as in `@effected/env`.
 */
export const lateEventsOutcome = ({ platform, ci }: Host): "fail" | "skip" =>
	platform === "linux" && ci !== undefined && ci !== "" && ci !== "false" ? "fail" : "skip";

/**
 * Lets a `--watch` case go on only when `directory`'s file events arrive in time; otherwise skips or fails it with the
 * reason, by {@link lateEventsOutcome}. Call it after the last setup write and before the product's watch starts.
 */
export const requireFileEvents = async (ctx: TestContext, directory: string, settleMs: number): Promise<void> => {
	const late = await lateFileEvents(directory, settleMs);
	if (late === undefined) return;
	if (lateEventsOutcome({ platform: process.platform, ci: process.env.CI }) === "fail") assert.fail(late);
	ctx.skip(late);
};
