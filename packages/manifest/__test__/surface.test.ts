import { assert, describe, it } from "@effect/vitest";
import { Effect, Result } from "effect";
import * as BundleManifest from "../src/BundleManifest.js";
import * as Index from "../src/index.js";
import * as ManifestSource from "../src/ManifestSource.js";

describe("the module surfaces", () => {
	it("BundleManifest exports its schemas, constants, boundaries and error", () => {
		assert.deepStrictEqual(
			Object.keys(BundleManifest).sort(),
			[
				"BundleManifest",
				"BundleManifestError",
				"FILENAME",
				"OpenGraphConfig",
				"OpenGraphImage",
				"ProjectIdentity",
				"RegistryRef",
				"SPEC",
				"SbomRef",
				"decode",
				"decodeResult",
				"encode",
				"isKnownRegistryType",
				"knownRegistryTypes",
			].sort(),
		);
	});
	it("ManifestSource exports its schema and boundaries", () => {
		assert.deepStrictEqual(Object.keys(ManifestSource).sort(), ["ManifestSource", "decode", "decodeResult"]);
	});
	it("the index lists the two modules", () => {
		assert.deepStrictEqual(Object.keys(Index).sort(), ["BundleManifest", "ManifestSource"]);
	});
	it("an error has one class whichever way it is reached", () => {
		assert.strictEqual(Index.BundleManifest.BundleManifestError, BundleManifest.BundleManifestError);
	});
	it.effect("a decode failure from either module is an instance of the namespace's class", () =>
		Effect.gen(function* () {
			const manifest = yield* Effect.flip(BundleManifest.decode({ spec: 2 }));
			const source = yield* Effect.flip(ManifestSource.decode({ name: 42 }));
			assert.isTrue(manifest instanceof BundleManifest.BundleManifestError);
			assert.isTrue(source instanceof BundleManifest.BundleManifestError);
			assert.strictEqual(manifest._tag, "BundleManifestError");
		}),
	);
});

describe("the Result forms", () => {
	it("BundleManifest.decodeResult succeeds with what decode yields", () => {
		assert.deepStrictEqual(
			BundleManifest.decodeResult({ spec: 1, name: "N", futureField: 1 }),
			Result.succeed({ spec: 1, name: "N" }),
		);
	});
	it("BundleManifest.decodeResult fails with the error, its path set only when given", () => {
		const given = BundleManifest.decodeResult({ spec: 9 }, "/pkg/meta/bundle.json");
		assert.isTrue(Result.isFailure(given) && given.failure instanceof BundleManifest.BundleManifestError);
		assert.strictEqual(Result.isFailure(given) && given.failure.path, "/pkg/meta/bundle.json");
		const without = BundleManifest.decodeResult({ spec: 9 });
		if (!Result.isFailure(without)) assert.fail("spec 9 decoded");
		assert.notProperty(without.failure, "path");
	});
	it("ManifestSource.decodeResult succeeds and fails as decode does", () => {
		assert.deepStrictEqual(ManifestSource.decodeResult({ spec: 1, name: "Leaf" }), Result.succeed({ name: "Leaf" }));
		const failed = ManifestSource.decodeResult({ name: 42 }, "/pkg/bundle.json");
		assert.strictEqual(Result.isFailure(failed) && failed.failure.path, "/pkg/bundle.json");
		const without = ManifestSource.decodeResult({ name: 42 });
		if (!Result.isFailure(without)) assert.fail("a numeric name decoded");
		assert.notProperty(without.failure, "path");
	});
	for (const [name, module, input] of [
		["BundleManifest", BundleManifest, { spec: 9 }],
		["ManifestSource", ManifestSource, { name: 42 }],
	] as const) {
		for (const path of ["/pkg/bundle.json", undefined]) {
			it.effect(`${name}: decode and decodeResult give one error for one bad input, path ${path ?? "omitted"}`, () =>
				Effect.gen(function* () {
					const failed = yield* Effect.flip(module.decode(input, path));
					const twin = module.decodeResult(input, path);
					if (!Result.isFailure(twin)) return assert.fail("the bad input decoded");
					assert.strictEqual(failed.path, path);
					assert.deepStrictEqual(failed, twin.failure);
					assert.strictEqual(String(failed.cause), String(twin.failure.cause));
				}),
			);
		}
	}
});
