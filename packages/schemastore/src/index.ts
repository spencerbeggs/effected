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
 * `defineConfig` derives `$id` from (`HostedSchema`), the struct whose
 * undeclared keys have a schema (`StructWithAdditional`), the key
 * annotation that reaches the generated document (`annotateEncodedKey`),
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

export { annotateEncodedKey } from "./AnnotateEncodedKey.js";
export {
	CanonicalJson,
	type CanonicalJsonError,
	type CanonicalJsonOptions,
	JsonDepthExceededError,
	NonJsonValueError,
} from "./CanonicalJson.js";
export { CatalogEntry, CatalogLintFinding } from "./CatalogEntry.js";
export { DocumentDiff, KeywordChange, KeywordChanges, type SchemaChange } from "./DocumentDiff.js";
export { DocumentLint, DocumentLintFinding } from "./DocumentLint.js";
export {
	type AnnotationEdit,
	type ChangeAction,
	type ChangeDecision,
	ChangeRules,
	type ChangeRulesInput,
	type DriftOptions,
	DriftPolicy,
	type DriftPreset,
	type DriftTolerance,
	type DriftVerdict,
	type OnDrift,
} from "./DriftPolicy.js";
export {
	type CustomHostedSchemaInput,
	type GitHubHostedSchemaInput,
	HostedSchema,
	type HostedSchemaVersionsInput,
	SCHEMASTORE_CATALOG_BASE,
	SCHEMASTORE_ID_BASE,
} from "./HostedSchema.js";
export {
	InstanceFinding,
	InstanceValidator,
	InstanceValidatorError,
	type InstanceValidatorOptions,
	type InstanceValidatorShape,
} from "./InstanceValidator.js";
export { KeywordFamilies, type KeywordFamily } from "./KeywordFamilies.js";
export {
	type CheckResult,
	SchemaFile,
	SchemaFileNotFoundError,
	SchemaFileReadError,
	type SchemaFileShape,
	SchemaFileWriteError,
	type SchemaWriteOptions,
	type WriteChange,
	type WriteOutcome,
	type WriteResult,
} from "./SchemaFile.js";
export {
	type DriftEnforcement,
	type PipelineCheckResult,
	PipelineFinding,
	type PipelineResult,
	RefusedSchemaChange,
	SchemaChangeRefusedError,
	SchemaGateError,
	SchemaPipeline,
	type SchemaPipelineOptions,
} from "./SchemaPipeline.js";
export {
	type CatalogInput,
	type FrozenVersion,
	type ResolvedSchema,
	type SchemaEntryInput,
	type SchemastoreConfig,
	type SchemastoreConfigInput,
	defineConfig,
	isSchemastoreConfig,
} from "./SchemastoreConfig.js";
export { SchemastoreVersion } from "./SchemastoreVersion.js";
export { SchemaTarget } from "./SchemaTarget.js";
export {
	SchemaValidator,
	SchemaValidatorError,
	type SchemaValidatorOptions,
	type SchemaValidatorShape,
	ValidationFinding,
} from "./SchemaValidator.js";
export {
	type CatalogUrls,
	type FileNameOptions,
	InvalidSchemaVersionError,
	type SchemaLayout,
	SchemaVersion,
	SchemaVersioning,
} from "./SchemaVersioning.js";
export {
	DRAFT_07_META_SCHEMA,
	SchemaConversionError,
	StoreDocument,
	type StoreDocumentOptions,
	UndeclaredAnnotationKeyError,
} from "./StoreDocument.js";
export { StructWithAdditional, type WithAdditional } from "./StructWithAdditional.js";
