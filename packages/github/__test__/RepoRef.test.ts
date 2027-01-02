import { assert, describe, it } from "@effect/vitest";
import { Effect } from "effect";
import * as Repo from "../src/Repo.js";

describe("Repo.makeRef", () => {
	it.effect("builds the coordinate positionally, slug derived", () =>
		Effect.sync(() => {
			const ref = Repo.makeRef("acme", "widget");
			assert.instanceOf(ref, Repo.RepoRef);
			assert.strictEqual(ref.owner, "acme");
			assert.strictEqual(ref.repo, "widget");
			assert.strictEqual(ref.slug, "acme/widget");
			assert.deepStrictEqual(ref, Repo.RepoRef.make({ owner: "acme", repo: "widget" }));
		}),
	);

	it.effect("validates like make: an empty part throws", () =>
		Effect.sync(() => {
			assert.throws(() => Repo.makeRef("", "widget"));
			assert.throws(() => Repo.makeRef("acme", ""));
		}),
	);

	it.effect("make needs only owner and repo; slug is never a field", () =>
		Effect.sync(() => {
			const ref = Repo.RepoRef.make({ owner: "acme", repo: "widget" });
			assert.strictEqual(ref.slug, "acme/widget");
			assert.isFalse(Object.keys(ref).includes("slug"));
		}),
	);
});
