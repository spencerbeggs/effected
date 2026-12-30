import { assert, describe, it } from "@effect/vitest";
import { Effect, Option, Result, Stream } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlDocument from "../src/YamlDocument.js";
import * as YamlFormat from "../src/YamlFormat.js";
import * as YamlVisitor from "../src/YamlVisitor.js";

describe("YamlVisitor", () => {
	describe("visit", () => {
		it.effect("emits a well-formed event sequence for a mapping", () =>
			Effect.gen(function* () {
				const events = yield* Stream.runCollect(YamlVisitor.visit("a: 1\n"));
				const tags = events.map((e) => e._tag);
				assert.deepStrictEqual(tags, [
					"DocumentStart",
					"MapStart",
					"Pair",
					"Scalar",
					"Scalar",
					"MapEnd",
					"DocumentEnd",
				]);
			}),
		);

		it.effect("carries path context on nested scalar events", () =>
			Effect.gen(function* () {
				const events = yield* Stream.runCollect(YamlVisitor.visit("a:\n  b: 42\n"));
				const scalar = events.find((e) => YamlVisitor.Event.$is("Scalar")(e) && e.value === 42);
				assert.isDefined(scalar);
				assert.deepStrictEqual(scalar && "path" in scalar ? [...scalar.path] : undefined, ["a", "b"]);
			}),
		);

		it.effect("names an entry by the segment find and modify take", () =>
			Effect.gen(function* () {
				const text = 'b: &n x\n90: a\n0x1F: b\n1.0: c\ntrue: d\n~: e\n*n : f\n"7": g\nl:\n  - 8: h\n';
				const document = yield* YamlDocument.parse(text);
				const pairs = (yield* Stream.runCollect(YamlVisitor.visit(text))).filter(YamlVisitor.Event.$is("Pair"));
				assert.deepStrictEqual(
					pairs.map(({ path }) => path),
					[["b"], ["90"], ["31"], ["1"], ["true"], [""], ["x"], ["7"], ["l"], ["l", 0, "8"]],
				);
				for (const { path, value } of pairs) {
					const node = Option.getOrThrow(
						Option.flatMap(Option.fromNullishOr(document.contents), (root) => root.find(path)),
					);
					if (value !== null) assert.strictEqual(node.toValue(), value);
					assert.include(Result.getOrThrow(YamlFormat.modifyToStringResult(text, path, "new")), "new");
				}
				assert.deepStrictEqual(pairs.map(({ key }) => key).slice(1, 6), [90, 31, 1, true, null]);
			}),
		);

		it.effect("gives an entry whose key is a collection an empty segment", () =>
			Effect.gen(function* () {
				const events = yield* Stream.runCollect(YamlVisitor.visit("? [a, b]\n: 1\n? {c: d}\n: 2\n"));
				assert.deepStrictEqual(
					events.filter(YamlVisitor.Event.$is("Pair")).map(({ path }) => path),
					[[""], [""], ["", "c"]],
				);
			}),
		);

		it.effect("emits Pair events with resolved key/value", () =>
			Effect.gen(function* () {
				const events = yield* Stream.runCollect(YamlVisitor.visit("name: Alice\n"));
				const pair = events.find(YamlVisitor.Event.$is("Pair"));
				assert.isDefined(pair);
				assert.strictEqual(pair?.key, "name");
				assert.strictEqual(pair?.value, "Alice");
			}),
		);

		it.effect("filter + take enables early termination", () =>
			Effect.gen(function* () {
				const events = yield* YamlVisitor.visit("a: 1\nb: 2\nc: 3\n").pipe(
					Stream.filter(YamlVisitor.Event.$is("Scalar")),
					Stream.take(1),
					Stream.runCollect,
				);
				assert.strictEqual(events.length, 1);
				assert.strictEqual(events[0]?.value, "a");
			}),
		);

		it.effect("surfaces malformed input as Error events in the union and still completes", () =>
			Effect.gen(function* () {
				const events = yield* Stream.runCollect(YamlVisitor.visit("a: *undefined\n"));
				const errors = events.filter(YamlVisitor.Event.$is("Error"));
				assert.isAbove(errors.length, 0);
				assert.isTrue(errors.some((e) => e.diagnostic.code === "UndefinedAlias"));
				// The stream must still complete normally.
				assert.strictEqual(events[events.length - 1]?._tag, "DocumentEnd");
			}),
		);

		it.effect("the maxAliasCount DoS guard carries over from the engine", () =>
			Effect.gen(function* () {
				const events = yield* Stream.runCollect(
					YamlVisitor.visit("a: &x 1\nb: *x\nc: *x\n", Yaml.ParseOptions.make({ maxAliasCount: 1 })),
				);
				const errors = events.filter(YamlVisitor.Event.$is("Error"));
				assert.isTrue(errors.some((e) => e.diagnostic.code === "AliasCountExceeded"));
			}),
		);

		it.effect("emits per-directive events and DocumentStart directives", () =>
			Effect.gen(function* () {
				const events = yield* Stream.runCollect(YamlVisitor.visit("%YAML 1.2\n---\na: 1\n"));
				const directiveEvent = events.find(YamlVisitor.Event.$is("Directive"));
				assert.isDefined(directiveEvent);
				assert.strictEqual(directiveEvent?.name, "YAML");
				const start = events.find(YamlVisitor.Event.$is("DocumentStart"));
				assert.isDefined(start);
				assert.strictEqual(start?.directives.length, 1);
				assert.strictEqual(start?.directives[0]?.name, "YAML");
			}),
		);

		it.effect("emits a separate DocumentStart/DocumentEnd pair per document in a multi-doc stream", () =>
			Effect.gen(function* () {
				const events = yield* Stream.runCollect(YamlVisitor.visit("a: 1\n---\nb: 2\n"));
				const starts = events.filter(YamlVisitor.Event.$is("DocumentStart"));
				const ends = events.filter(YamlVisitor.Event.$is("DocumentEnd"));
				assert.strictEqual(starts.length, 2);
				assert.strictEqual(ends.length, 2);
			}),
		);
	});

	describe("event constructors", () => {
		it("build tagged, structurally-equal events", () => {
			const event = YamlVisitor.Event.SeqEnd({ path: [], depth: 0 });
			assert.strictEqual(event._tag, "SeqEnd");
			assert.strictEqual(event.depth, 0);
		});
	});

	describe("visitCollect replacement", () => {
		it.effect("Stream.filter + runCollect covers the dropped convenience", () =>
			Effect.gen(function* () {
				const keys = yield* YamlVisitor.visit("name: x\nage: 1\n").pipe(
					Stream.filter(YamlVisitor.Event.$is("Pair")),
					Stream.map((e) => e.key),
					Stream.runCollect,
				);
				assert.deepStrictEqual([...keys], ["name", "age"]);
				// Sanity: parity with a full parse.
				assert.deepStrictEqual(yield* Yaml.parse("name: x\nage: 1\n"), { name: "x", age: 1 });
			}),
		);
	});
});
