import { assert, describe, it } from "@effect/vitest";
import { Result } from "effect";
import { FactCycleError } from "../src/FactError.js";
import * as FactGraph from "../src/FactGraph.js";
import { FactGraphUsageError } from "../src/FactGraph.js";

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
		assert.isFalse(result.failure.cause instanceof FactCycleError);
		graph.commit([FactGraph.set(json, '{"a":1}')]);
		assert.strictEqual(Result.getOrThrow(graph.get(size)), 1);
		graph.dispose();
	});

	it("README: a family's get inside a compute fails when its build creates a missing source member", () => {
		const setup = () => {
			const graph = FactGraph.make();
			const files = graph.sourceFamily("file", () => "text");
			const title = graph.family("title", (path) => {
				const file = files.get(path);
				return (read) => read(file).toUpperCase();
			});
			return { graph, files, title, all: graph.fact("all", (read) => read(title.get("a.md"))) };
		};
		// The control: the member is there first.
		const seeded = setup();
		seeded.files.get("a.md");
		assert.strictEqual(Result.getOrThrow(seeded.graph.get(seeded.all)), "TEXT");
		seeded.graph.dispose();

		const { graph, files, title, all } = setup();
		const reason = (result: Result.Result<string, { readonly cause: unknown }>) =>
			Result.isFailure(result) && result.failure.cause instanceof FactGraphUsageError
				? result.failure.cause.reason
				: assert.fail("expected a usage failure");
		assert.strictEqual(reason(graph.get(all)), "get-inside-compute");
		assert.deepStrictEqual(files.keys(), []);
		// The member keeps the failure once the source exists, until it is removed.
		files.get("a.md");
		assert.strictEqual(reason(graph.get(title.get("a.md"))), "get-inside-compute");
		assert.isTrue(title.remove("a.md"));
		assert.strictEqual(Result.getOrThrow(graph.get(title.get("a.md"))), "TEXT");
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

	/** One source per file, a member that reads only it, a member that reads the config too, and a fact over all of them. */
	const project = () => {
		const graph = FactGraph.make();
		const config = graph.source("config", "strict");
		const strict = graph.fact("strict", (read) => read(config) === "strict");
		const paths = graph.source<ReadonlyArray<string>>("paths", ["a.md", "b.md"]);
		const files = graph.sourceFamily("file", (path) => path);
		for (const path of ["a.md", "b.md"]) files.get(path);
		const title = graph.family("title", (path) => {
			const file = files.get(path);
			return (read) => read(file).toUpperCase();
		});
		const problems = graph.family("problems", (path) => {
			const file = files.get(path);
			return (read) => (read(strict) ? read(file).length : 0);
		});
		const report = graph.fact("report", (read) =>
			read(paths).map((path) => `${read(title.get(path))} ${read(problems.get(path))}`),
		);
		assert.deepStrictEqual(Result.getOrThrow(graph.get(report)), ["A.MD 4", "B.MD 4"]);
		return { graph, paths, files, title, problems, report };
	};
	const refusal = (run: () => unknown): string => {
		try {
			run();
		} catch (error) {
			if (error instanceof FactGraphUsageError) return error.message;
			throw error;
		}
		return assert.fail("expected a refusal");
	};

	it("README: releasing one file, readers first", () => {
		const { graph, paths, files, title, problems, report } = project();
		graph.commit([FactGraph.set(paths, ["b.md"])]);
		problems.remove("a.md");
		files.remove("a.md");
		assert.deepStrictEqual([files.keys(), title.keys(), problems.keys()], [["b.md"], ["b.md"], ["b.md"]]);
		assert.deepStrictEqual(Result.getOrThrow(graph.get(report)), ["B.MD 4"]);
		graph.dispose();
	});

	it("README: a step left out refuses the source, names the reader and removes nothing", () => {
		const listed = project();
		listed.problems.remove("a.md");
		assert.match(
			refusal(() => listed.files.remove("a.md")),
			/^source-in-use: .*"report"/,
		);
		listed.graph.dispose();

		const held = project();
		held.graph.commit([FactGraph.set(held.paths, ["b.md"])]);
		assert.match(
			refusal(() => held.files.remove("a.md")),
			/^source-in-use: .*"problems\[a\.md\]"/,
		);
		assert.deepStrictEqual(held.title.keys(), ["a.md", "b.md"]);
		// The refusal removed nothing, so the call works once the step is made.
		held.problems.remove("a.md");
		assert.isTrue(held.files.remove("a.md"));
		assert.deepStrictEqual(held.title.keys(), ["b.md"]);
		held.graph.dispose();
	});
});
