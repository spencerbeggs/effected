/**
 * A piece of technical documentation, and the fields an API reference shares with it.
 *
 * @packageDocumentation
 */

import * as Schema from "effect/Schema";
import { Fields as CreativeWorkFields } from "./CreativeWork.js";

/**
 * The fields shared by `TechArticle` and its descendant `APIReference`.
 *
 * `APIReference` is `rdfs:subClassOf TechArticle` in the vocabulary, so it
 * carries every one of these. They are spread rather than inherited.
 *
 * @public
 */
export const Fields = {
	...CreativeWorkFields,
	/** The article's headline. Single-valued. */
	headline: Schema.optional(Schema.String),
	/** Sections the article belongs to. Repeatable. */
	articleSection: Schema.optional(Schema.Array(Schema.String)),
	/** Prior knowledge the article assumes. Single-valued. */
	proficiencyLevel: Schema.optional(Schema.String),
	/** Prerequisites the article depends on. Single-valued. */
	dependencies: Schema.optional(Schema.String),
} as const;

/**
 * A schema.org `TechArticle` — a piece of technical documentation.
 *
 * @example
 * ```ts
 * import { NodeRef, TechArticle } from "@effected/schema-org";
 *
 * const doc = TechArticle.TechArticle.make({
 * 	"@id": "https://example.com/docs#intro",
 * 	headline: "Getting started",
 * 	isPartOf: [NodeRef.to("https://example.com/pkg#source")],
 * 	inLanguage: "en",
 * });
 * ```
 *
 * @public
 */
export class TechArticle extends Schema.Class<TechArticle>("TechArticle")({
	...Fields,
	/** The JSON-LD type discriminator, populated automatically. */
	"@type": Schema.tag("TechArticle"),
}) {}
