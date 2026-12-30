import { layerDirectory } from "@effected/images/ImageBackend";
import { fromParams } from "@effected/images/ImageCacheKey";
import { decode } from "@effected/images/ImageFacts";
import { Schema } from "effect";

declare const bytes: Uint8Array;

export const facts = decode(bytes);
export const key = fromParams(Schema.String, "x", { salt: "s", namespace: "n" });
export const directory = layerDirectory({ directory: "d" });
