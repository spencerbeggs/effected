/**
 * Image facts (format, MIME type and pixel dimensions) read from bytes, and a generated-image cache.
 *
 * @packageDocumentation
 */

/** The storage port behind the image cache, with its directory, no-store and adapter layers. */
export * as ImageBackend from "./ImageBackend.js";
/** A cache for generated images, stored through an `ImageBackend`. */
export * as ImageCache from "./ImageCache.js";
/** The identity of one generated image, derived from the parameters that produce it. */
export * as ImageCacheKey from "./ImageCacheKey.js";
/** Format, MIME type and pixel dimensions read from an image's bytes. */
export * as ImageFacts from "./ImageFacts.js";
/** The image formats the package reads. */
export * as ImageFormat from "./ImageFormat.js";
