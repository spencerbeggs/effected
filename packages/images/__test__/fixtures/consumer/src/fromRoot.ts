import { ImageBackend, ImageCache, ImageCacheKey, ImageFacts } from "@effected/images";
import { Effect, Schema } from "effect";

declare const bytes: Uint8Array;

export const facts = ImageFacts.decode(bytes);
export const sync = ImageFacts.decodeResult(bytes);
export const key = ImageCacheKey.fromParams(Schema.String, "x", { salt: "s", namespace: "n" });
export const directory = ImageBackend.layerDirectory({ directory: "d" });
export const cache = ImageCache.layer;
export const cached = Effect.gen(function* () {
	const images = yield* ImageCache.ImageCache;
	return yield* images.getOrGenerate(yield* key, () => Effect.succeed(bytes), { accept: ["png"] });
});
