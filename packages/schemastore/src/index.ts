/**
 * Build, version and lint SchemaStore-shaped Draft-07 JSON Schema documents
 * from Effect Schema sources.
 *
 * The pipeline is core's: `Schema.toJsonSchemaDocument` (Draft 2020-12)
 * lowered with `JsonSchema.toDocumentDraft07`. This package owns what core
 * does not: the SchemaStore publication shape (`$schema` + `$id` + root +
 * `$defs`, with the `#/definitions` → `#/$defs` ref rewrite the lowering
 * makes necessary), the gate that holds a document's non-standard surface
 * to the declared language-server keyword families, the catalog-entry
 * vocabulary with both versioning modes, the structural and hygiene lints,
 * canonical JSON text, content-comparing write-if-changed file IO
 * (`SchemaFile`), change classification for the versioning decision
 * (`DocumentDiff`), the validation contracts and their doubles
 * (`SchemaValidator` for documents, `InstanceValidator` for a payload
 * against a published document — the shipped ajv engines are `AjvValidator`
 * and `AjvInstanceValidator` in `@effected/engine/schema`, so this
 * package installs no engine), the
 * hosted identity an application derives its `$schema` from and
 * `SchemastoreConfig.defineConfig` derives `$id` from (`HostedSchema`), the struct whose
 * undeclared keys have a schema (`StructWithAdditional`), the key
 * annotation that reaches the generated document (`EncodedKey.annotate`),
 * and the emit pipeline over all of it (`SchemaPipeline`).
 *
 * @example
 * ```ts
 * import { CatalogEntry, DocumentLint, StoreDocument } from "@effected/schemastore";
 * import { Effect, Schema } from "effect";
 *
 * // The description carries no docs URL, so the lint's advisory fires.
 * const Config = Schema.Struct({ name: Schema.String }).annotate({
 *   description: "Build configuration",
 * });
 *
 * const program = Effect.gen(function* () {
 *   const document = yield* StoreDocument.fromSchema(Config, {
 *     $id: "https://example.com/config.schema.json",
 *   });
 *   const findings = DocumentLint.lint(document);
 *   const text = yield* Effect.fromResult(document.serializeResult());
 *   return [findings.length, text.endsWith("\n")] as const;
 * });
 *
 * console.log(Effect.runSync(program));
 * // => [1, true]
 * ```
 *
 * @see {@link https://www.schemastore.org | SchemaStore}
 * @see {@link https://effect.website | Effect}
 *
 * @packageDocumentation
 */

/** Deterministic canonical JSON text, and content equality under the same rules. */
export * as CanonicalJson from "./CanonicalJson.js";
/** A SchemaStore `catalog.json` entry: its schema, its constructor and the `fileMatch` lint. */
export * as CatalogEntry from "./CatalogEntry.js";
/** What a change between two schema documents means: nothing, documentation only, or the contract. */
export * as DocumentDiff from "./DocumentDiff.js";
/** Structural checks over an assembled document, with findings as values. */
export * as DocumentLint from "./DocumentLint.js";
/** What a build does with a change to a schema document, and the rules that decide it. */
export * as DriftPolicy from "./DriftPolicy.js";
/** Key annotations on the encoded side of a key, which a generated document describes. */
export * as EncodedKey from "./EncodedKey.js";
/** Where a schema document is hosted and which version of it is current. */
export * as HostedSchema from "./HostedSchema.js";
/** The contract that validates a payload against a published document, with its no-op and its test double. */
export * as InstanceValidator from "./InstanceValidator.js";
/** The declared non-standard keyword families, and the predicate that recognises them. */
export * as KeywordFamilies from "./KeywordFamilies.js";
/** The service that reads, compares and writes schema documents on disk. */
export * as SchemaFile from "./SchemaFile.js";
/** Generate, lint, validate, gate and write each target of a manifest. */
export * as SchemaPipeline from "./SchemaPipeline.js";
/** The value of a `schemastore.config.ts`, and the function that builds it. */
export * as SchemastoreConfig from "./SchemastoreConfig.js";
/** Which copy of this package produced a value. */
export * as SchemastoreVersion from "./SchemastoreVersion.js";
/** One schema paired with the identity and the path it is published under. */
export * as SchemaTarget from "./SchemaTarget.js";
/** The contract that validates a schema document, with its no-op and its test double. */
export * as SchemaValidator from "./SchemaValidator.js";
/** Version labels, their order, and the file names and URLs derived from them. */
export * as SchemaVersioning from "./SchemaVersioning.js";
/** A SchemaStore-shaped Draft-07 document, assembled from an Effect Schema. */
export * as StoreDocument from "./StoreDocument.js";
/** A struct whose undeclared keys have a schema of their own. */
export * as StructWithAdditional from "./StructWithAdditional.js";
