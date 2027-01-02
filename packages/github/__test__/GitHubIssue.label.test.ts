import { assert, describe, it } from "@effect/vitest";
import { Effect, Layer, Option } from "effect";
import * as GitHubIssue from "../src/GitHubIssue.js";
import * as Repo from "../src/Repo.js";
import type { Reply } from "./fixtures.js";
import { REPO, defectMessage, harness } from "./harness.js";

const read = (reply: Reply, name: string) => {
	const { script, base } = harness([reply]);
	return Effect.flatMap(GitHubIssue.GitHubIssue, (issues) => issues.label(name)).pipe(
		Effect.provide(GitHubIssue.layer.pipe(Layer.provideMerge(base))),
		Effect.map((label) => ({ label, script })),
	);
};

describe("GitHubIssue.label", () => {
	it.effect("reads a label by its name, spaces and slashes included", () =>
		Effect.gen(function* () {
			const body = { id: 1, name: "area/a b", color: "ff0000", description: "Area", default: false };
			const { label, script } = yield* read({ status: 200, body }, "area/a b");
			assert.deepStrictEqual(
				Option.map(label, (found) => ({ ...found })),
				Option.some({ name: "area/a b", color: "ff0000", description: "Area" }),
			);
			assert.strictEqual(new URL(script.calls[0]?.url ?? "").pathname, "/repos/acme/widget/labels/area%2Fa%20b");
		}),
	);

	it.effect("answers an empty description for a label that has none", () =>
		Effect.gen(function* () {
			const { label } = yield* read({ status: 200, body: { name: "x", color: "0", description: null } }, "x");
			assert.strictEqual(Option.getOrThrow(label).description, "");
		}),
	);

	it.effect("answers none for a missing label, and fails on anything else", () =>
		Effect.gen(function* () {
			assert.isTrue(Option.isNone((yield* read({ status: 404, body: { message: "Not Found" } }, "x")).label));
			const error = yield* Effect.flip(read({ status: 500, body: {} }, "x"));
			assert.strictEqual(error.kind, "transport");
		}),
	);

	it.effect("refuses a name whose URL is another route", () =>
		Effect.gen(function* () {
			for (const name of ["", ".", ".."]) {
				const { script, base } = harness([{ status: 200, body: [] }]);
				const error = yield* Effect.flatMap(GitHubIssue.GitHubIssue, (issues) => issues.label(name)).pipe(
					Effect.provide(GitHubIssue.layer.pipe(Layer.provideMerge(base))),
					Effect.flip,
				);
				assert.deepStrictEqual([error.kind, error.operation], ["refused", "GitHubIssue.label"], name);
				assert.strictEqual(script.count(), 0, name);
			}
		}),
	);

	it.effect("fails typed on an answer that is not a label", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(read({ status: 200, body: { id: 1 } }, "x"));
			assert.strictEqual(error.kind, "decode");
		}),
	);

	it("is the only spelling", () => {
		assert.notProperty(GitHubIssue.makeTest(), "labelOption");
	});

	it.effect("dies unstubbed, naming itself", () =>
		Effect.gen(function* () {
			const exit = yield* Effect.exit(GitHubIssue.makeTest().label("x")).pipe(Effect.provide(Repo.layer(REPO)));
			assert.include(defectMessage(exit) ?? "", "label()");
		}),
	);
});
