import * as Schema from "effect/Schema";

/**
 * Adds key annotations to the **encoded** side of a struct key or tuple element: the side a generated JSON Schema
 * document describes. It is the key-level counterpart of core's `Schema.annotateEncoded`.
 *
 * @remarks
 * Use this for a `description`, `title` or other documentation that has to reach a published document. Core's
 * `annotateKey` annotates the key on the decoded side, so for a schema whose two sides differ (a `Schema.Class`,
 * `Schema.NumberFromString`) the generated document does not carry it. For a schema with one side, such as
 * `Schema.String` or a `Schema.Struct` of strings, the two behave the same.
 *
 * Keep `messageMissingKey` on `annotateKey`: decoding reports the decoded side's message. On a schema whose two sides
 * differ, a `messageMissingKey` given here is reported by encoding only.
 *
 * The annotation sits on the key, so the key's type, optionality and `$defs` entry are unchanged.
 *
 * @param annotations - The key annotations of the encoded side.
 *
 * @example
 * ```ts
 * import { StoreDocument, annotateEncodedKey } from "@effected/schemastore";
 * import { Effect, Schema } from "effect";
 *
 * const Config = Schema.Struct({
 *   retries: Schema.NumberFromString.pipe(annotateEncodedKey({ description: "How many times to retry" })),
 * });
 *
 * const document = Effect.runSync(StoreDocument.fromSchema(Config, { $id: "https://example.com/config.json" }));
 * console.log(document.root.properties);
 * // => { retries: { type: "string", allOf: [{ description: "How many times to retry" }] } }
 * ```
 *
 * @public
 */
export function annotateEncodedKey<S extends Schema.Top>(
	annotations: Schema.Annotations.Key<S["Encoded"]>,
): (self: S) => S["Rebuild"] {
	return (self: S): S["Rebuild"] => Schema.flip(Schema.flip(self).annotateKey(annotations));
}
