// What a `--watch` e2e case does when this machine's file events are late, with the host passed in.

import { assert, describe, it } from "@effect/vitest";
import { lateEventsOutcome } from "./e2e/support/file-events.js";

describe("lateEventsOutcome", () => {
	const cases: ReadonlyArray<readonly [NodeJS.Platform, string | undefined, "fail" | "skip"]> = [
		["linux", "true", "fail"],
		["linux", "1", "fail"],
		["linux", undefined, "skip"],
		["linux", "", "skip"],
		["linux", "false", "skip"],
		["darwin", "true", "skip"],
		["darwin", undefined, "skip"],
		["win32", "true", "skip"],
	];
	for (const [platform, ci, expected] of cases) {
		it(`${expected}s on ${platform} with CI ${ci === undefined ? "unset" : JSON.stringify(ci)}`, () => {
			assert.strictEqual(lateEventsOutcome({ platform, ci }), expected);
		});
	}
});
