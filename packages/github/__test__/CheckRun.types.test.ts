import { assert, describe, it } from "@effect/vitest";
import { assertSame } from "@effected/testing";
import { Effect } from "effect";
import type { CheckRunRef, CheckRunShape, GuardedCheckRunUpdate } from "../src/CheckRun.js";
import { CheckRun, CheckRunAction, CheckRunOutput } from "../src/CheckRun.js";
import type * as GitHubError from "../src/GitHubError.js";
import * as Repo from "../src/Repo.js";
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

const action = CheckRunAction.make({ label: "Re-run", description: "Run this lane again", identifier: "rerun" });
const threeActions = () => checks.complete(4, "failure", undefined, { actions: [action, action, action] });
const conditionalActions = (again: boolean) =>
	checks.complete(4, "failure", undefined, { actions: again ? [action] : [] });
const fourActions = () =>
	// @ts-expect-error GitHub accepts at most three actions
	checks.complete(4, "failure", undefined, { actions: [action, action, action, action] });
const uncountedActions = (actions: ReadonlyArray<CheckRunAction>) =>
	// @ts-expect-error a list of unknown length goes through the CheckRunActions schema
	checks.complete(4, "failure", undefined, { actions });

describe("CheckRun call shapes", () => {
	it("takes at most three actions", () => {
		assertSame<ReturnType<typeof threeActions>, Effect.Effect<CheckRunRef, GitHubError.GitHubError, Repo.Repo>>();
		assertSame<ReturnType<typeof conditionalActions>, Effect.Effect<CheckRunRef, GitHubError.GitHubError, Repo.Repo>>();
		assert.isFunction(fourActions);
		assert.isFunction(uncountedActions);
	});

	it("types each new member's answer", () => {
		assertSame<
			ReturnType<typeof createQueuedWithOutput>,
			Effect.Effect<CheckRunRef, GitHubError.GitHubError, Repo.Repo>
		>();
		assertSame<
			ReturnType<typeof findAll>,
			Effect.Effect<ReadonlyMap<string, CheckRunRef>, GitHubError.GitHubError, Repo.Repo>
		>();
		assertSame<
			ReturnType<typeof inProgressIfOpen>,
			Effect.Effect<GuardedCheckRunUpdate, GitHubError.GitHubError, Repo.Repo>
		>();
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
