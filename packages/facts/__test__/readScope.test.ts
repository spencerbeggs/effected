import { assert, describe, it } from "@effect/vitest";
import type * as Facts from "../src/FactGraph.js";
import * as FactGraph from "../src/FactGraph.js";
import { FactGraphUsageError } from "../src/FactGraph.js";
import { failed, failureUsageReason, ok, usageReason } from "./utils/factGraph.js";

describe("a compute function's read works only while that function runs", () => {
	it("a read after the function returned throws, and records no dependency", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const late = g.source("late", 1);
		let kept: Facts.Read | undefined;
		const a = g.fact("a", (read) => {
			kept = read;
			return read(s);
		});
		assert.strictEqual(ok(g.get(a)), 1);
		assert.strictEqual(
			usageReason(() => kept?.(late)),
			"read-outside-compute",
		);
		assert.deepStrictEqual(g.commit([FactGraph.set(late, 2)]).recomputed, []);
		// Control: the read it made in time is recorded.
		assert.deepStrictEqual(g.commit([FactGraph.set(s, 2)]).recomputed, [{ name: "a", key: undefined }]);
		g.dispose();
	});

	it("an async function's read after an await rejects its promise", async () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		const a = g.fact("a", async (read) => {
			await Promise.resolve();
			return read(s);
		});
		const outcome = await ok(g.get(a)).then(
			() => "read",
			(error: unknown) => (error instanceof FactGraphUsageError ? error.reason : "another error"),
		);
		assert.strictEqual(outcome, "read-outside-compute");
		g.dispose();
	});

	it("a read borrowed by another fact's compute fails that fact, where its memo would go stale", () => {
		const g = FactGraph.make();
		const s = g.source("s", 1);
		let borrowed: Facts.Read | undefined;
		const borrower = g.fact("borrower", () => borrowed?.(s));
		const owner = g.fact("owner", (read) => {
			borrowed = read;
			return read(borrower);
		});
		const failure = failed(g.get(owner));
		assert.strictEqual(failure.fact, "borrower");
		assert.strictEqual(failureUsageReason(failure), "read-outside-compute");
		g.dispose();
	});
});
