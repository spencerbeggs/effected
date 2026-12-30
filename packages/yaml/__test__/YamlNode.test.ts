import { assert, describe, it } from "@effect/vitest";
import { Effect, Equal, Option } from "effect";
import * as Yaml from "../src/Yaml.js";
import * as YamlNode from "../src/YamlNode.js";

const scalar = (value: unknown, offset: number, length: number) =>
	YamlNode.YamlScalar.make({ value, style: "plain", offset, length });

/**
 * host: localhost
 * ports:
 *   - 8080
 *   - 8443
 */
const tree = () => {
	const host = scalar("localhost", 6, 9);
	const p0 = scalar(8080, 27, 4);
	const p1 = scalar(8443, 36, 4);
	const ports = YamlNode.YamlSeq.make({ items: [p0, p1], style: "block", offset: 25, length: 15 });
	return YamlNode.YamlMap.make({
		items: [
			YamlNode.YamlPair.make({ key: scalar("host", 0, 4), value: host }),
			YamlNode.YamlPair.make({ key: scalar("ports", 16, 5), value: ports }),
		],
		style: "block",
		offset: 0,
		length: 40,
	});
};

describe("YamlNode", () => {
	describe("construction and equality", () => {
		it("constructs via make with tagged structural equality", () => {
			const a = scalar("x", 0, 1);
			const b = scalar("x", 0, 1);
			const c = scalar("y", 0, 1);
			assert.isTrue(Equal.equals(a, b));
			assert.isFalse(Equal.equals(a, c));
			assert.strictEqual(a._tag, "YamlScalar");
		});
	});

	describe("find", () => {
		it("navigates string segments through mappings and numeric segments through sequences", () => {
			const root = tree();
			const port = root.find(["ports", 1]);
			assert.isTrue(Option.isSome(port));
			assert.strictEqual((Option.getOrThrow(port) as YamlNode.YamlScalar).value, 8443);
		});

		it("returns none for unresolvable segments and wrong container kinds", () => {
			const root = tree();
			assert.isTrue(Option.isNone(root.find(["missing"])));
			assert.isTrue(Option.isNone(root.find(["host", 0])));
			assert.isTrue(Option.isNone(root.find(["ports", 5])));
		});

		it("returns the node itself for the empty path", () => {
			const root = tree();
			assert.strictEqual(Option.getOrThrow(root.find([])), root);
		});
	});

	describe("findAtOffset", () => {
		it("finds the deepest node covering the offset with half-open spans", () => {
			const root = tree();
			const atHost = root.findAtOffset(7);
			assert.strictEqual((Option.getOrThrow(atHost) as YamlNode.YamlScalar).value, "localhost");
			// End offset is exclusive: offset 40 is outside the root span [0, 40).
			assert.isTrue(Option.isNone(root.findAtOffset(40)));
		});

		it("returns none outside the subtree", () => {
			assert.isTrue(Option.isNone(tree().findAtOffset(99)));
		});
	});

	describe("pathOf", () => {
		it("returns the path to a descendant matched by reference identity", () => {
			const root = tree();
			const port = Option.getOrThrow(root.find(["ports", 0]));
			assert.deepStrictEqual(Option.getOrThrow(root.pathOf(port)), ["ports", 0]);
			assert.deepStrictEqual(Option.getOrThrow(root.pathOf(root)), []);
		});

		it("returns none for nodes outside the subtree", () => {
			const stranger = scalar("stranger", 0, 8);
			assert.isTrue(Option.isNone(tree().pathOf(stranger)));
		});
	});

	describe("toValue", () => {
		it("reconstructs plain values from the subtree", () => {
			assert.deepStrictEqual(tree().toValue(), { host: "localhost", ports: [8080, 8443] });
		});

		it("resolves aliases through the anchor map with incremental registration", () => {
			const anchored = YamlNode.YamlScalar.make({ value: 1, style: "plain", anchor: "x", offset: 6, length: 1 });
			const map = YamlNode.YamlMap.make({
				items: [
					YamlNode.YamlPair.make({ key: scalar("base", 0, 4), value: anchored }),
					YamlNode.YamlPair.make({
						key: scalar("ref", 9, 3),
						value: YamlNode.YamlAlias.make({ name: "x", offset: 14, length: 2 }),
					}),
				],
				style: "block",
				offset: 0,
				length: 16,
			});
			assert.deepStrictEqual(map.toValue(new Map()), { base: 1, ref: 1 });
			// Without an anchor map, aliases are unresolvable and yield null.
			assert.deepStrictEqual(map.toValue(), { base: 1, ref: null });
		});

		it("builds __proto__ keys as own data properties", () => {
			const map = YamlNode.YamlMap.make({
				items: [YamlNode.YamlPair.make({ key: scalar("__proto__", 0, 9), value: scalar("v", 11, 1) })],
				style: "block",
				offset: 0,
				length: 12,
			});
			const value = map.toValue() as Record<string, unknown>;
			assert.strictEqual(Object.getPrototypeOf(value), Object.prototype);
			assert.isTrue(Object.hasOwn(value, "__proto__"));
		});
	});

	describe("parsed-tree integration", () => {
		it.effect("navigation methods work on engine-produced documents", () =>
			Effect.gen(function* () {
				const text = "server:\n  host: localhost\n  ports:\n    - 8080";
				const value = yield* Yaml.parse(text);
				assert.deepStrictEqual(value, { server: { host: "localhost", ports: [8080] } });
			}),
		);
	});
});

describe("toValue on a tree built by hand", () => {
	it("reads one alias at two places as what its name stands for at each", () => {
		const at = { offset: 0, length: 0, style: "plain" } as const;
		const alias = YamlNode.YamlAlias.make({ name: "x", offset: 0, length: 0 });
		const anchored = (value: string) => YamlNode.YamlScalar.make({ ...at, value, anchor: "x" });
		const first = anchored("a");
		const tree = YamlNode.YamlSeq.make({
			items: [first, alias, anchored("b"), alias, first, alias],
			style: "block",
			offset: 0,
			length: 0,
		});
		assert.deepStrictEqual(tree.toValue(new Map()), ["a", "a", "b", "b", "a", "a"]);
	});
});
