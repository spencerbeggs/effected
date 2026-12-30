/**
 * The image formats `@effected/images` reads.
 *
 * @packageDocumentation
 */

import * as Schema from "effect/Schema";

/**
 * The image formats `@effected/images` reads.
 *
 * @public
 */
export const ImageFormat = Schema.Literals(["png", "jpeg", "gif", "webp", "avif"]);

/**
 * One of the image formats `@effected/images` reads.
 *
 * @public
 */
export type ImageFormat = typeof ImageFormat.Type;
