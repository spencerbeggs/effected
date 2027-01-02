/**
 * The effected carrier. Installing it provides the `effected` command and the
 * `effected-mcp` server, each reporting that it came through this package, and
 * the authoring surface of a `schemastore.config.ts`.
 *
 * @remarks
 * The published package carries its own copy of `@effected/schemastore`, inside
 * the same files the bins run. Every value a config builds from here, the
 * `defineSchemastore` result and each `HostedSchema`, `SchemaTarget` or version
 * it holds, is stamped with the version the tool was built against, so the
 * tool's version check always passes for it. A value built from a separately
 * installed `@effected/schemastore` passes only when that copy is at the same
 * version.
 *
 * A config file imports this entry, so it stays cheap: it reaches neither front
 * end, nor the engine, nor the bundler, nor `ajv`, nor Ink.
 *
 * @packageDocumentation
 */

export { CatalogLintFinding } from "@effected/schemastore/CatalogEntry";
export type { SchemaChange } from "@effected/schemastore/DocumentDiff";
/** Decides what a build does with a change to a schema document, under the drift rules the schema is held to. */
export * as DriftPolicy from "@effected/schemastore/DriftPolicy";
export {
	type AnnotationEdit,
	type ChangeAction,
	type ChangeDecision,
	ChangeRules,
	type ChangeRulesInput,
	type DriftOptions,
	type DriftPreset,
	type DriftTolerance,
	type DriftVerdict,
	type OnDrift,
} from "@effected/schemastore/DriftPolicy";
export {
	CATALOG_BASE as SCHEMASTORE_CATALOG_BASE,
	type CustomHostedSchemaInput,
	type GitHubHostedSchemaInput,
	ID_BASE as SCHEMASTORE_ID_BASE,
	type VersionsInput as HostedSchemaVersionsInput,
} from "@effected/schemastore/HostedSchema";
export type { Family as KeywordFamily } from "@effected/schemastore/KeywordFamilies";
/** The declared non-standard keyword families, and the predicate that recognises them. */
export * as KeywordFamilies from "@effected/schemastore/KeywordFamilies";
export type { WriteChange } from "@effected/schemastore/SchemaFile";
export {
	type CatalogInput,
	type FrozenVersion,
	type Input as SchemastoreConfigInput,
	type ResolvedSchema,
	type SchemaEntryInput,
	type SchemastoreConfig,
	defineConfig as defineSchemastore,
} from "@effected/schemastore/SchemastoreConfig";
/** Version labels, their order, and the file names and URLs derived from them. */
export * as SchemaVersioning from "@effected/schemastore/SchemaVersioning";
export {
	type CatalogUrls,
	InvalidSchemaVersionError,
	type SchemaLayout,
	SchemaVersion,
} from "@effected/schemastore/SchemaVersioning";
export { CatalogEntry, HostedSchema, SchemaTarget, SchemastoreVersion } from "./schemastore.js";
export { PLUGIN_VERSION } from "./version.js";
