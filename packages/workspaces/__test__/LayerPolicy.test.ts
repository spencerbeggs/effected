import { assert, describe, it, layer } from "@effect/vitest";
import * as MemoryFileSystem from "@effected/memfs/MemoryFileSystem";
import { Effect, Schema } from "effect";
import { LayerPolicy, LayerPolicyError } from "../src/testing.js";

const VALID = { layers: [["app"], ["core"]], tooling: [], unconstrained: ["@e2e/*"] };

describe("LayerPolicy.decode", () => {
	it.effect("defaults fields to all four dependency maps, and honours an explicit list", () =>
		Effect.gen(function* () {
			const all = yield* LayerPolicy.decode(VALID);
			assert.deepStrictEqual(all.effectiveFields, [
				"dependencies",
				"devDependencies",
				"peerDependencies",
				"optionalDependencies",
			]);
			const runtime = yield* LayerPolicy.decode({ ...VALID, fields: ["dependencies", "peerDependencies"] });
			assert.deepStrictEqual(runtime.effectiveFields, ["dependencies", "peerDependencies"]);
		}),
	);

	it.effect("rejects every key it does not model, naming each one, so a typo cannot drop a guard", () =>
		Effect.gen(function* () {
			// requiredEdge (singular) would otherwise vanish, and the non-vacuity guard with it.
			const error = yield* Effect.flip(
				LayerPolicy.decode({ ...VALID, requiredEdge: ["app -> core"], feilds: ["dependencies"] }),
			);
			assert.strictEqual(error.reason, "decode");
			assert.include(error.message, "requiredEdge");
			assert.include(error.message, "feilds");
		}),
	);

	it.effect("accepts $schema, and a foreign key only when the caller allows it (systems' harness)", () =>
		Effect.gen(function* () {
			const withSchema = yield* LayerPolicy.decode({ ...VALID, $schema: "./layers.schema.json" });
			assert.deepStrictEqual(withSchema.layers, [["app"], ["core"]]);
			const allowed = yield* LayerPolicy.decode({ ...VALID, harness: ["@e2e/*"] }, { allowKeys: ["harness"] });
			assert.deepStrictEqual(allowed.unconstrained, ["@e2e/*"]);
			// Control: the same input without the allowance fails.
			const refused = yield* Effect.flip(LayerPolicy.decode({ ...VALID, harness: ["@e2e/*"] }));
			assert.include(refused.message, "harness");
		}),
	);

	it.effect("rejects a required edge not written as 'a -> b'", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(LayerPolicy.decode({ ...VALID, requiredEdges: ["app->core"] }));
			assert.strictEqual(error.reason, "decode");
		}),
	);

	it.effect("rejects an unconstrained glob that cannot compile", () =>
		Effect.gen(function* () {
			const error = yield* Effect.flip(LayerPolicy.decode({ ...VALID, unconstrained: ["a".repeat(65_537)] }));
			assert.strictEqual(error.reason, "decode");
		}),
	);
});

describe("LayerPolicyError.message", () => {
	it("appends a cross-realm-like plain { message } decode cause, which instanceof Error would miss", () => {
		const error = new LayerPolicyError({ reason: "decode", path: "layers.json", cause: { message: "foreign" } });
		assert.strictEqual(error.message, "The layer policy at layers.json does not match the LayerPolicy shape: foreign");
	});

	it("renders the shape sentence alone when the decode cause's message is empty", () => {
		const error = new LayerPolicyError({ reason: "decode", cause: new Error("") });
		assert.strictEqual(error.message, "The layer policy does not match the LayerPolicy shape");
	});
});

describe("LayerPolicy.load", () => {
	layer(
		MemoryFileSystem.layerWith({
			"/repo/layers.json": JSON.stringify(VALID),
			"/repo/broken.json": "{ not json",
			"/repo/foreign.json": JSON.stringify({ ...VALID, harness: ["@e2e/*"] }),
		}),
	)((it) => {
		it.effect("reads and decodes a committed policy", () =>
			Effect.gen(function* () {
				const policy = yield* LayerPolicy.load("/repo/layers.json");
				assert.deepStrictEqual(policy.unconstrained, ["@e2e/*"]);
			}),
		);

		it.effect("names the file and the failure kind", () =>
			Effect.gen(function* () {
				const missing = yield* Effect.flip(LayerPolicy.load("/repo/nope.json"));
				assert.deepStrictEqual([missing.reason, missing.path], ["read", "/repo/nope.json"]);
				const broken = yield* Effect.flip(LayerPolicy.load("/repo/broken.json"));
				assert.deepStrictEqual([broken.reason, broken.path], ["json", "/repo/broken.json"]);
			}),
		);

		it.effect("passes allowKeys through to decode, and names the file when a key is refused", () =>
			Effect.gen(function* () {
				const refused = yield* Effect.flip(LayerPolicy.load("/repo/foreign.json"));
				assert.deepStrictEqual([refused.reason, refused.path], ["decode", "/repo/foreign.json"]);
				const policy = yield* LayerPolicy.load("/repo/foreign.json", { allowKeys: ["harness"] });
				assert.deepStrictEqual(policy.layers, [["app"], ["core"]]);
			}),
		);
	});
});

describe("LayerPolicy JSON Schema export", () => {
	it("each required edge exports its pattern", () => {
		assert.nestedPropertyVal(
			Schema.toJsonSchemaDocument(LayerPolicy),
			"definitions.LayerPolicyEncoded.properties.requiredEdges.items.pattern",
			String.raw`^\S+ -> \S+$`,
		);
	});
});
