/**
 * schema.org as Effect Schema classes: build a JSON-LD graph of typed nodes,
 * and serialize it safely into a `<script>` element.
 *
 * Assemble nodes with `JsonLdDocument`, link them with `NodeRef`,
 * and write the result with `toScriptBody()`, the escaped serializer. Check it
 * offline against schema.org's vocabulary with `Conformance`, and read
 * that vocabulary with `Vocabulary`. A bundler leaves the vocabulary
 * table out of a consumer that uses neither. Code that runs unbundled and only
 * builds graphs imports `@effected/schema-org/JsonLdDocument`, which loads no
 * table.
 *
 * @example
 * ```ts
 * import { JsonLdDocument, NodeRef, SoftwareSourceCode, TechArticle } from "@effected/schema-org";
 * import { Result } from "effect";
 *
 * const built = JsonLdDocument.buildResult([
 * 	SoftwareSourceCode.SoftwareSourceCode.make({ "@id": "https://example.com/pkg#source", name: "example" }),
 * 	TechArticle.TechArticle.make({
 * 		"@id": "https://example.com/pkg/docs#intro",
 * 		headline: "Getting started",
 * 		isPartOf: [NodeRef.to("https://example.com/pkg#source")],
 * 	}),
 * ]);
 *
 * console.log(Result.getOrThrow(built).toScriptBody());
 * ```
 *
 * @packageDocumentation
 */

/** The documentation of an API surface. */
export * as APIReference from "./APIReference.js";
/** The offline check of a document against schema.org's vocabulary, and the issues it reports. */
export * as Conformance from "./Conformance.js";
/** A created work, and the fields every kind of work shares. */
export * as CreativeWork from "./CreativeWork.js";
/** A JSON-LD document of typed nodes: assembled, checked for identity, and written safely into a page. */
export * as JsonLdDocument from "./JsonLdDocument.js";
/** A reference from one node to another, and the rule for a node's identifier. */
export * as NodeRef from "./NodeRef.js";
/** A company, project or team. */
export * as Organization from "./Organization.js";
/** An author, maintainer or contributor. */
export * as Person from "./Person.js";
/** The source of a package. */
export * as SoftwareSourceCode from "./SoftwareSourceCode.js";
/** A piece of technical documentation, and the fields an API reference shares with it. */
export * as TechArticle from "./TechArticle.js";
/** The fields every node carries. */
export * as Thing from "./Thing.js";
/** The schema.org vocabulary: its terms, its hierarchy, and the properties of each type. */
export * as Vocabulary from "./Vocabulary.js";
