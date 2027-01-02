import { assert, describe, it } from "@effect/vitest";
import * as GitHubClient from "../src/GitHubClient.js";

describe("RateLimitSnapshot", () => {
	it("computes the milliseconds left in the window", () => {
		const snapshot = GitHubClient.RateLimitSnapshot.make({ remaining: 10, limit: 5000, resetEpochSeconds: 1_000 });
		assert.strictEqual(snapshot.millisUntilReset(900_000), 100_000);
	});

	it("floors a window that has already reset at zero", () => {
		const snapshot = GitHubClient.RateLimitSnapshot.make({ remaining: 0, limit: 5000, resetEpochSeconds: 1_000 });
		assert.strictEqual(snapshot.millisUntilReset(2_000_000), 0);
	});

	it("reports exhaustion on a zero or negative remaining count", () => {
		assert.isTrue(GitHubClient.RateLimitSnapshot.make({ remaining: 0, limit: 60, resetEpochSeconds: 1 }).isExhausted);
		assert.isFalse(GitHubClient.RateLimitSnapshot.make({ remaining: 1, limit: 60, resetEpochSeconds: 1 }).isExhausted);
	});
});
