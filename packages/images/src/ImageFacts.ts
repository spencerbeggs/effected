/**
 * Format, MIME type and pixel dimensions read from an image's bytes. No IO.
 *
 * @packageDocumentation
 */

import * as SpanSeal from "@effected/telemetry/SpanSeal";
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import { ImageFormat } from "./ImageFormat.js";
import { readAvif } from "./internal/avif.js";
import { detectFormat } from "./internal/detect.js";
import { EXTENSIONS, ImageMimeTypeSchema, MIME_TYPES } from "./internal/formats.js";
import { readGif } from "./internal/gif.js";
import { readJpeg } from "./internal/jpeg.js";
import { readPng } from "./internal/png.js";
import type { ReadResult } from "./internal/result.js";
import { readWebp } from "./internal/webp.js";

const READERS: Readonly<Record<ImageFormat, (bytes: Uint8Array) => ReadResult>> = {
	png: readPng,
	jpeg: readJpeg,
	gif: readGif,
	webp: readWebp,
	avif: readAvif,
};

/**
 * Bytes that could not be read as an image header.
 *
 * @remarks
 * `unrecognized`: no known signature. `truncated`: a signature matched but the
 * bytes end before the dimension fields. `malformed`: a header field is
 * impossible (a zero or out-of-range dimension, an inconsistent length, or a
 * walk that exhausted its step budget).
 *
 * @public
 */
export class ImageParseError extends Schema.TaggedError<ImageParseError>()("ImageParseError", {
	/** Why the header could not be read. */
	reason: Schema.Literals(["unrecognized", "truncated", "malformed"]),
	/** The format whose signature matched, when one did. */
	format: Schema.optionalKey(ImageFormat),
	/** What exactly was wrong. */
	detail: Schema.optionalKey(Schema.String),
}) {
	override get message(): string {
		const lead =
			this.reason === "unrecognized"
				? "Unrecognized image signature"
				: `${this.reason === "truncated" ? "Truncated" : "Malformed"} ${this.format ?? "image"} header`;
		return this.detail === undefined ? lead : `${lead}: ${this.detail}`;
	}
}

const Dimension = Schema.Int.check(Schema.isGreaterThan(0));

/**
 * One of the five media types `ImageFacts.mimeType` holds, one per `ImageFormat`.
 *
 * @public
 */
export type MimeType = ImageFacts["mimeType"];

/**
 * The conventional file extension for an image format, without the dot: `jpeg` is written `jpg`, the others keep
 * their format name. The type of `ImageFacts#extension`.
 *
 * @public
 */
export type Extension = ImageFacts["extension"];

/**
 * What an image's header says about it: format, MIME type and stored pixel dimensions.
 *
 * @remarks
 * Dimensions are as stored in the file; EXIF orientation is not applied.
 *
 * @public
 */
export class ImageFacts extends Schema.Class<ImageFacts>("ImageFacts")({
	/** The detected format. */
	format: ImageFormat,
	/** The IANA media type for `format`: one of `image/png`, `image/jpeg`, `image/gif`, `image/webp`, `image/avif`. */
	mimeType: ImageMimeTypeSchema,
	/** Stored pixel width. */
	width: Dimension,
	/** Stored pixel height. */
	height: Dimension,
}) {
	/**
	 * The conventional file extension for `format`, without the dot: `jpg` for `jpeg`, the format name otherwise.
	 *
	 * @remarks
	 * A getter, not a field: it is derived from `format` on read, so it is absent from the encoded form and a decoded
	 * value has it again. Name a written file with it instead of keeping a private format-to-extension table.
	 */
	// The union is written out here, and `Extension` is derived from this getter.
	get extension(): "png" | "jpg" | "gif" | "webp" | "avif" {
		return EXTENSIONS[this.format];
	}
}

/**
 * Read facts from an image's bytes — the synchronous primitive.
 *
 * @remarks
 * Reads only the header. Never throws: unknown bytes are `unrecognized`, a
 * header that ends early is `truncated`, an impossible header is `malformed`.
 *
 * @public
 */
export function decodeResult(bytes: Uint8Array): Result.Result<ImageFacts, ImageParseError> {
	const format = detectFormat(bytes);
	if (format === undefined) return Result.fail(new ImageParseError({ reason: "unrecognized" }));
	const read = READERS[format](bytes);
	if (Result.isFailure(read)) {
		return Result.fail(new ImageParseError({ reason: read.failure.reason, format, detail: read.failure.detail }));
	}
	return Result.succeed(
		ImageFacts.make({ format, mimeType: MIME_TYPES[format], width: read.success.width, height: read.success.height }),
	);
}

/**
 * Read facts from an image's bytes — {@link ImageFacts.decodeResult} with a span.
 *
 * @public
 */
export const decode: (bytes: Uint8Array) => Effect.Effect<ImageFacts, ImageParseError> = Effect.fn(
	"effected.images.ImageFacts.fromBytes",
)((bytes: Uint8Array) => Effect.fromResult(decodeResult(bytes)), SpanSeal.seal);
