import * as Schema from "effect/Schema";

/**
 * What a successful `put` answers.
 *
 * @public
 */
export class S3PutResult extends Schema.Class<S3PutResult>("S3PutResult")({
	/** The new object's ETag, quotes included, as the store sent it: pass it to `ifMatch` unchanged. */
	etag: Schema.String,
	/** The version id, on a versioned bucket. */
	versionId: Schema.optionalKey(Schema.String),
}) {}

/**
 * An object's metadata, as `head` answers it.
 *
 * @remarks
 * `metadata` holds the `x-amz-meta-*` headers, names lower-cased and the prefix
 * removed. `contentType` and `lastModified` are optional because a proxy can drop
 * either header; S3 and R2 send both.
 *
 * @public
 */
export class S3ObjectHead extends Schema.Class<S3ObjectHead>("S3ObjectHead")({
	/** The object key. */
	key: Schema.String,
	/** The ETag, quotes included, as the store sent it. */
	etag: Schema.String,
	/** The size in bytes, from `Content-Length`. */
	contentLength: Schema.Number,
	/** The `x-amz-meta-*` headers, names lower-cased, without the prefix. */
	metadata: Schema.Record(Schema.String, Schema.String),
	/** The `Content-Type` header. */
	contentType: Schema.optionalKey(Schema.String),
	/** The `Last-Modified` header. */
	lastModified: Schema.optionalKey(Schema.DateTimeUtc),
	/** The `x-amz-version-id` header, on a versioned bucket. */
	versionId: Schema.optionalKey(Schema.String),
}) {}
