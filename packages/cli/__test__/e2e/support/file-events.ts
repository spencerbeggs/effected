// Whether this machine delivers file events soon enough for a `--watch` case to mean anything. A saturated macOS
// `fseventsd` hands a directory watch its events seconds to minutes late: a case's own setup writes then arrive after the
// product's watch has started and count as rebuilds, and the edit a case makes on purpose may never arrive at all.

import { rmSync, watch, writeFileSync } from "node:fs";
import { join } from "node:path";

/** How long the probe's event may take. A working event service delivers it within milliseconds. */
const DELIVERY_BOUND_MS = 1_000;

/** How long the directory may take to go quiet once the probe's event has arrived. */
const QUIET_BOUND_MS = 30_000;

const POLL_MS = 100;

const PROBE = "file-event-probe.txt";

const pause = () => new Promise<void>((wake) => setTimeout(wake, POLL_MS));

/**
 * Watches `directory` recursively, writes a probe file there, and waits for its event, then for `settleMs` without any
 * event. Call it after the last setup write and before the product's watch starts.
 *
 * @returns why the case must be skipped, or `undefined` when events arrive and every earlier write's event is in.
 */
export const lateFileEvents = async (directory: string, settleMs: number): Promise<string | undefined> => {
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
			return `${process.platform} delivered no file event within ${DELIVERY_BOUND_MS} ms of a write, so a --watch case proves nothing here`;
		}
		// Removed before the wait for quiet, so the removal's own event is in before the product's watch starts.
		rmSync(probe);
		// Events can arrive out of order, so the probe's own event does not show that the earlier writes' events are in.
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
