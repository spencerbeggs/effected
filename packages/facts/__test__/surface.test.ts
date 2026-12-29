import { assert, describe, it } from "@effect/vitest";
import * as FactGraph from "../src/FactGraph.js";
import * as Index from "../src/index.js";
import { cyclePath, failed } from "./utils/factGraph.js";

describe("the module surfaces", () => {
	it("FactGraph exports its functions and the three errors the graph raises", () => {
		assert.deepStrictEqual(Object.keys(FactGraph).sort(), [
			"FactCycleError",
			"FactError",
			"FactGraphUsageError",
			"label",
			"make",
			"nodeId",
			"set",
		]);
	});
	it("a graph throws a failed fact from getUnsafe, not getOrThrow", () => {
		const graph = FactGraph.make();
		assert.property(graph, "getUnsafe");
		assert.notProperty(graph, "getOrThrow");
		graph.dispose();
	});
	it("the index lists the one module", () => {
		assert.deepStrictEqual(Object.keys(Index).sort(), ["FactGraph"]);
	});
	it("an error has one class whichever way it is reached", () => {
		assert.strictEqual(Index.FactGraph.FactError, FactGraph.FactError);
		assert.strictEqual(Index.FactGraph.FactCycleError, FactGraph.FactCycleError);
		assert.strictEqual(Index.FactGraph.FactGraphUsageError, FactGraph.FactGraphUsageError);
	});
	it("the graph raises the classes the modules export, each tagged with its own name", () => {
		const graph = FactGraph.make();
		const loop: ReturnType<typeof graph.fact<number>> = graph.fact("loop", (read) => read(loop));
		const failure = failed(graph.get(loop));
		assert.instanceOf(failure, FactGraph.FactError);
		assert.strictEqual(failure._tag, "FactError");
		assert.instanceOf(failure.cause, FactGraph.FactCycleError);
		assert.strictEqual((failure.cause as FactGraph.FactCycleError)._tag, "FactCycleError");
		assert.deepStrictEqual(cyclePath(graph.get(loop)), ["loop", "loop"]);
		graph.dispose();
		assert.throws(() => graph.get(loop), FactGraph.FactGraphUsageError);
	});
});
