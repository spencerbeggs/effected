// The four authoring names whose call sites put a function of a schemastore module on the value itself:
// `HostedSchema.github(...)` beside `HostedSchema` the class. The modules of `@effected/schemastore` hold the class and
// its functions as separate exports, so each is joined here under the one name a config file imports.

import * as CatalogEntries from "@effected/schemastore/CatalogEntry";
import * as HostedSchemas from "@effected/schemastore/HostedSchema";
import * as SchemastoreVersions from "@effected/schemastore/SchemastoreVersion";
import * as SchemaTargets from "@effected/schemastore/SchemaTarget";

// `HostedSchema` and `CatalogEntry` stay the classes themselves, so `instanceof`, a decode and a subclass work. Their
// functions are assigned to the class: a subclass or a wrapper would be another class than the one the functions build.

/**
 * A SchemaStore `catalog.json` entry: the class is the schema, and `assemble` builds one from a catalog identity and
 * its version labels.
 *
 * @public
 */
export const CatalogEntry: typeof CatalogEntries.CatalogEntry & {
	/** Assembles an entry from a catalog identity, deriving `url` and `versions`. */
	readonly assemble: typeof CatalogEntries.make;
	/** The `fileMatch` hygiene lint over a list of patterns, for a caller that has no entry yet. */
	readonly lintFileMatch: typeof CatalogEntries.lintFileMatch;
} = Object.assign(CatalogEntries.CatalogEntry, {
	assemble: CatalogEntries.make,
	lintFileMatch: CatalogEntries.lintFileMatch,
});

/**
 * A decoded or assembled `catalog.json` entry.
 *
 * @public
 */
export type CatalogEntry = CatalogEntries.CatalogEntry;

/**
 * Where a JSON Schema document is hosted and which version of it is current: the one value an application derives its
 * `$schema` URL from and hands to `defineSchemastore`, so the URL the code emits and the `$id` the tool writes cannot
 * disagree.
 *
 * @remarks
 * Build one with `github`, `schemastore` or `custom`. Each validates the identity and throws an `Error` naming what is
 * wrong with it.
 *
 * @example
 * ```ts
 * import { HostedSchema } from "@effected/plugin";
 *
 * const output = HostedSchema.github({ repo: "my-org/my-action", name: "output", versions: ["1.0"] });
 * console.log(output.$id);
 * // => "https://raw.githubusercontent.com/my-org/my-action/main/1.0/output-1.0.json"
 * ```
 *
 * @public
 */
export const HostedSchema: typeof HostedSchemas.HostedSchema & {
	/** A document served raw from a GitHub repository. */
	readonly github: typeof HostedSchemas.github;
	/** A document published to SchemaStore. */
	readonly schemastore: typeof HostedSchemas.schemastore;
	/** A document served from any `https://` directory. */
	readonly custom: typeof HostedSchemas.custom;
} = Object.assign(HostedSchemas.HostedSchema, {
	github: HostedSchemas.github,
	schemastore: HostedSchemas.schemastore,
	custom: HostedSchemas.custom,
});

/**
 * The hosted identity of one schema document.
 *
 * @public
 */
export type HostedSchema = HostedSchemas.HostedSchema;

/**
 * Which copy of `@effected/schemastore` produced a value: this package's own, or a separately installed one.
 *
 * @public
 */
export const SchemastoreVersion: {
	/** The version of the copy this package holds. */
	readonly current: string;
	/** The version stamped on a value, or `Option.none()` when it carries no stamp. */
	readonly of: typeof SchemastoreVersions.get;
} = { current: SchemastoreVersions.current, of: SchemastoreVersions.get };

/**
 * Builds a schema publication target.
 *
 * @public
 */
export const SchemaTarget: {
	/** Builds a target from a schema, its identity and the path it is written to. */
	readonly make: typeof SchemaTargets.make;
} = { make: SchemaTargets.make };

/**
 * One schema publication target: an Effect Schema with the identity and the path its document is written under.
 *
 * @public
 */
export type SchemaTarget = SchemaTargets.SchemaTarget;
