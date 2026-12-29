import { assert, describe, it } from "@effect/vitest";
import * as FactError from "../src/FactError.js";
import * as FactGraph from "../src/FactGraph.js";
import * as Index from "../src/index.js";
import { cyclePath, failed } from "./utils/factGraph.js";

describe("the module surfaces", () => {
	it("FactGraph exports its functions and its usage error", () => {
		assert.deepStrictEqual(Object.keys(FactGraph).sort(), ["FactGraphUsageError", "label", "make", "nodeId", "set"]);
	});
	it("FactError exports the failure and the cycle error", () => {
		assert.deepStrictEqual(Object.keys(FactError).sort(), ["FactCycleError", "FactError"]);
	});
	it("the index lists the two modules", () => {
		assert.deepStrictEqual(Object.keys(Index).sort(), ["FactError", "FactGraph"]);
	});
	it("an error has one class whichever way it is reached", () => {
		assert.strictEqual(Index.FactError.FactError, FactError.FactError);
		assert.strictEqual(Index.FactError.FactCycleError, FactError.FactCycleError);
		assert.strictEqual(Index.FactGraph.FactGraphUsageError, FactGraph.FactGraphUsageError);
	});
	it("the graph raises the classes the modules export, each tagged with its own name", () => {
		const graph = FactGraph.make();
		const loop: ReturnType<typeof graph.fact<number>> = graph.fact("loop", (read) => read(loop));
		const failure = failed(graph.get(loop));
		assert.instanceOf(failure, FactError.FactError);
		assert.strictEqual(failure._tag, "FactError");
		assert.instanceOf(failure.cause, FactError.FactCycleError);
		assert.strictEqual((failure.cause as FactError.FactCycleError)._tag, "FactCycleError");
		assert.deepStrictEqual(cyclePath(graph.get(loop)), ["loop", "loop"]);
		graph.dispose();
		assert.throws(() => graph.get(loop), FactGraph.FactGraphUsageError);
	});
});
