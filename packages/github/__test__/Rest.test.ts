import { assert, describe, it } from "@effect/vitest";
import { Effect, Schema, pipe } from "effect";
import * as PageOptions from "../src/PageOptions.js";

describe("PageOptions", () => {
	it("accepts a page size inside GitHub's range", () => {
		assert.strictEqual(PageOptions.PageOptions.make({ perPage: 1 }).perPage, 1);
		assert.strictEqual(PageOptions.PageOptions.make({ perPage: 100 }).perPage, 100);
	});

	it("refuses a page size above GitHub's ceiling", () => {
		// GitHub silently caps at 100, so a caller asking for 250 already has
		// arithmetic that is wrong. Failing here is cheaper than in production.
		assert.throws(() => PageOptions.PageOptions.make({ perPage: 250 }));
	});

	it("refuses a zero or negative page size", () => {
		assert.throws(() => PageOptions.PageOptions.make({ perPage: 0 }));
		assert.throws(() => PageOptions.PageOptions.make({ perPage: -1 }));
	});

	it("refuses a fractional page size", () => {
		assert.throws(() => PageOptions.PageOptions.make({ perPage: 2.5 }));
	});

	it("refuses a zero page budget", () => {
		assert.throws(() => PageOptions.PageOptions.make({ maxPages: 0 }));
	});

	it("takes what a first-page conflict means, and only the two answers", () => {
		assert.strictEqual(PageOptions.PageOptions.make({ firstPageConflict: "empty" }).firstPageConflict, "empty");
		assert.strictEqual(PageOptions.PageOptions.make({ firstPageConflict: "fail" }).firstPageConflict, "fail");
		assert.throws(() => PageOptions.PageOptions.make({ firstPageConflict: "none" as never }));
	});

	it("allows every field to be absent", () => {
		const options = PageOptions.PageOptions.make({});
		assert.strictEqual(options.firstPageConflict, undefined);
		assert.strictEqual(options.perPage, undefined);
		assert.strictEqual(options.maxPages, undefined);
	});

	it.effect("surfaces an out-of-range page size as a SchemaError when decoded", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(Schema.decodeUnknownEffect(PageOptions.PageOptions)({ perPage: 101 }));
			assert.strictEqual(error._tag, "SchemaError");
		}),
	);

	it("all reads full pages with no page bound", () => {
		assert.strictEqual(PageOptions.all.perPage, 100);
		assert.strictEqual(PageOptions.all.maxPages, undefined);
	});

	it("first bounds the walk to a single page", () => {
		const options = PageOptions.first(5);
		assert.strictEqual(options.perPage, 5);
		assert.strictEqual(options.maxPages, 1);
	});

	it("failOnConflict asks for the failure and keeps every other field", () => {
		assert.deepStrictEqual(
			PageOptions.failOnConflict(PageOptions.all),
			PageOptions.PageOptions.make({ perPage: 100, firstPageConflict: "fail" }),
		);
		assert.deepStrictEqual(
			pipe(PageOptions.first(5), PageOptions.failOnConflict),
			PageOptions.PageOptions.make({ perPage: 5, maxPages: 1, firstPageConflict: "fail" }),
		);
		const empty = PageOptions.PageOptions.make({ firstPageConflict: "empty" });
		assert.strictEqual(PageOptions.failOnConflict(empty).firstPageConflict, "fail");
		assert.strictEqual(empty.firstPageConflict, "empty");
		assert.isFalse("firstPageConflict" in PageOptions.all, "the shared constant is not changed");
	});
});
