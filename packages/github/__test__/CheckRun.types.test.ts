import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect } from "effect";
import type { CheckRunRef, CheckRunShape, GuardedCheckRunUpdate } from "../src/CheckRun.js";
import { CheckRun, CheckRunOutput } from "../src/CheckRun.js";
import type { GitHubError } from "../src/GitHubError.js";
import { Repo } from "../src/Repo.js";
import { REPO } from "./harness.js";

declare const checks: CheckRunShape;
declare const initial: {
	readonly detailsUrl: string;
	readonly output: { readonly title: string; readonly summary: string };
};
declare const output: { readonly title: string; readonly summary: string } | undefined;

// The call shapes the @savvy-web/api caller intends; compile-time checks over these bindings.
const createQueuedWithOutput = () =>
	checks.create("lint", "abc", {
		status: "queued",
		externalId: "op-1",
		detailsUrl: initial.detailsUrl,
		output: CheckRunOutput.make({ title: initial.output.title, summary: initial.output.summary }),
	});
const findAll = () => checks.findAllByExternalId("abc", ["op-1", "op-2"]);
const inProgressIfOpen = () =>
	checks.updateIfOpen(
		4,
		output === undefined ? undefined : CheckRunOutput.make({ title: output.title, summary: output.summary }),
		{ status: "in_progress", detailsUrl: initial.detailsUrl },
	);

describe("CheckRun call shapes", () => {
	it("types each new member's answer", () => {
		assertSame<ReturnType<typeof createQueuedWithOutput>, Effect.Effect<CheckRunRef, GitHubError, Repo>>();
		assertSame<ReturnType<typeof findAll>, Effect.Effect<ReadonlyMap<string, CheckRunRef>, GitHubError, Repo>>();
		assertSame<ReturnType<typeof inProgressIfOpen>, Effect.Effect<GuardedCheckRunUpdate, GitHubError, Repo>>();
		assert.isFunction(createQueuedWithOutput);
	});

	it.effect("a double stubs the new members with plain values", () =>
		Effect.gen(function* () {
			const double = CheckRun.makeTest({
				findAllByExternalId: () => Effect.succeed(new Map()),
			});
			const found = yield* Effect.provide(double.findAllByExternalId("abc", ["op-1"]), Repo.layer(REPO));
			assert.strictEqual(found.size, 0);
		}),
	);
});
