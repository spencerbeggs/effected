import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import { FactCycle, FactGraph } from "../src/index.js";

/** The README's and the TSDoc's examples, with the output they print asserted. */
describe("the documented examples", () => {
	it("README: titles of files", () => {
		const graph = FactGraph.make();
		const files = graph.sourceFamily("file", () => "");
		const paths = graph.source<ReadonlyArray<string>>("paths", ["a.md", "b.md"]);
		const title = graph.family("title", (path) => {
			const file = files.get(path);
			return (read) => read(file).split("\n")[0] ?? "";
		});
		const contents = graph.fact("contents", (read) => read(paths).map((path) => read(title.get(path))));
		graph.commit([FactGraph.set(files.get("a.md"), "Alpha\nFirst body"), FactGraph.set(files.get("b.md"), "Beta")]);
		assert.deepStrictEqual(Result.getOrThrow(graph.get(contents)), ["Alpha", "Beta"]);
		assert.deepStrictEqual(graph.commit([FactGraph.set(files.get("a.md"), "Alpha\nSecond body")]).recomputed, [
			{ name: "title", key: "a.md" },
		]);
		graph.dispose();
	});

	it("README: failures", () => {
		const graph = FactGraph.make();
		const json = graph.source("json", "{");
		const parsed = graph.fact("parsed", (read) => JSON.parse(read(json)) as unknown);
		const size = graph.fact("size", (read) => Object.keys(read(parsed) as object).length);
		const result = graph.get(size);
		if (!Result.isFailure(result)) return assert.fail("expected a failure");
		assert.strictEqual(result.failure.fact, "parsed");
		assert.instanceOf(result.failure.cause, SyntaxError);
		assert.isFalse(result.failure.cause instanceof FactCycle);
		graph.commit([FactGraph.set(json, '{"a":1}')]);
		assert.strictEqual(Result.getOrThrow(graph.get(size)), 1);
		graph.dispose();
	});

	it("TSDoc: the title and its slug", () => {
		const graph = FactGraph.make();
		const text = graph.source("text", "# Title");
		const title = graph.fact("title", (read) => read(text).split("\n")[0]);
		const slug = graph.fact("slug", (read) => read(title)?.slice(2).toLowerCase());
		assert.strictEqual(Result.getOrThrow(graph.get(slug)), "title");
		assert.deepStrictEqual(graph.commit([FactGraph.set(text, "# Title\nA body.")]).recomputed, [
			{ name: "title", key: undefined },
		]);
		graph.dispose();
	});
});
