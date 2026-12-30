import { assert, describe, it } from "@effect/vitest";
import * as ImageBackend from "../src/ImageBackend.js";
import * as ImageCache from "../src/ImageCache.js";
import * as ImageCacheKey from "../src/ImageCacheKey.js";
import * as ImageFacts from "../src/ImageFacts.js";
import * as ImageFormat from "../src/ImageFormat.js";
import * as Index from "../src/index.js";

const keys = (module: object): ReadonlyArray<string> => Object.keys(module).sort();

describe("the module surfaces", () => {
	it("each module exports its members", () => {
		assert.deepStrictEqual(keys(ImageBackend), [
			"ImageBackend",
			"ImageBackendError",
			"layerDirectory",
			"layerFromService",
			"layerNoop",
		]);
		assert.deepStrictEqual(keys(ImageCache), ["ImageCache", "ImageGenerateError", "layer"]);
		assert.deepStrictEqual(keys(ImageCacheKey), ["ImageCacheKey", "ImageCacheKeyError", "fromParams"]);
		assert.deepStrictEqual(keys(ImageFacts), ["ImageFacts", "ImageParseError", "decode", "decodeResult"]);
		assert.deepStrictEqual(keys(ImageFormat), ["ImageFormat"]);
	});

	it("the index lists the five modules", () => {
		assert.deepStrictEqual(keys(Index), ["ImageBackend", "ImageCache", "ImageCacheKey", "ImageFacts", "ImageFormat"]);
		assert.strictEqual(Index.ImageBackend, ImageBackend);
		assert.strictEqual(Index.ImageCache, ImageCache);
		assert.strictEqual(Index.ImageCacheKey, ImageCacheKey);
		assert.strictEqual(Index.ImageFacts, ImageFacts);
		assert.strictEqual(Index.ImageFormat, ImageFormat);
	});
});

describe("the identifiers a program can have stored or matched", () => {
	it("keeps the service keys", () => {
		assert.strictEqual(ImageBackend.ImageBackend.key, "@effected/images/ImageBackend");
		assert.strictEqual(ImageCache.ImageCache.key, "@effected/images/ImageCache");
	});

	it("keeps the schema identifiers", () => {
		assert.strictEqual(ImageFacts.ImageFacts.identifier, "ImageFacts");
		assert.strictEqual(ImageCacheKey.ImageCacheKey.identifier, "ImageCacheKey");
	});

	it("names every error's identifier and tag after its class", () => {
		const errors = [
			[ImageFacts.ImageParseError, new ImageFacts.ImageParseError({ reason: "unrecognized" }), "ImageParseError"],
			[
				ImageBackend.ImageBackendError,
				new ImageBackend.ImageBackendError({ operation: "get", reason: "backend", key: "k", cause: "c" }),
				"ImageBackendError",
			],
			[
				ImageCacheKey.ImageCacheKeyError,
				new ImageCacheKey.ImageCacheKeyError({ reason: "encode", detail: "d" }),
				"ImageCacheKeyError",
			],
			[ImageCache.ImageGenerateError, new ImageCache.ImageGenerateError({ reason: "empty" }), "ImageGenerateError"],
		] as const;
		for (const [schema, error, name] of errors) {
			assert.strictEqual(schema.identifier, name);
			assert.strictEqual(error._tag, name);
		}
	});
});
